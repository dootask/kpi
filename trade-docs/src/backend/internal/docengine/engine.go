package docengine

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/trade-docs/internal/model"
)

var (
	ratZero    = big.NewRat(0, 1)
	ratHundred = big.NewRat(100, 1)
	varRe      = regexp.MustCompile(`\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}`)
)

// WhitelistedTemplateVars defines the ONLY template placeholders permitted in document templates.
var WhitelistedTemplateVars = map[string]bool{
	"shipper_name_en":     true,
	"shipper_name_zh":     true,
	"consignee_name_en":   true,
	"notify_party_en":     true,
	"invoice_no":          true,
	"packing_list_no":     true,
	"si_no":               true,
	"shipment_no":         true,
	"invoice_date":        true,
	"etd":                 true,
	"incoterm_full":       true,
	"port_of_loading":     true,
	"port_of_discharge":   true,
	"currency":            true,
	"total_amount":        true,
	"amount_in_words":     true,
	"total_packages":      true,
	"total_net_weight":    true,
	"total_gross_weight":  true,
	"total_cbm":           true,
	"shipping_marks":      true,
	"payment_terms":       true,
	"revision_no":         true,
}

// ParseRat parses a decimal string into an exact *big.Rat without float rounding drift.
func ParseRat(raw string) (*big.Rat, error) {
	s := strings.TrimSpace(strings.ReplaceAll(raw, ",", ""))
	if s == "" {
		return new(big.Rat), nil
	}
	r, ok := new(big.Rat).SetString(s)
	if !ok {
		return nil, fmt.Errorf("invalid decimal value: %q", raw)
	}
	return r, nil
}

// MustRat parses raw or returns zero on invalid input.
func MustRat(raw string) *big.Rat {
	r, err := ParseRat(raw)
	if err != nil {
		return new(big.Rat)
	}
	return r
}

// FormatRat formats a *big.Rat using standard HALF_UP rounding to `decimals` fractional digits.
func FormatRat(r *big.Rat, decimals int) string {
	if r == nil {
		r = ratZero
	}
	if decimals < 0 {
		decimals = 0
	}
	neg := r.Sign() < 0
	absR := new(big.Rat).Abs(r)

	scale := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(decimals)), nil)
	scaled := new(big.Rat).Mul(absR, new(big.Rat).SetInt(scale))

	// HALF_UP: floor(scaled + 1/2)
	half := big.NewRat(1, 2)
	roundedRat := new(big.Rat).Add(scaled, half)
	intVal := new(big.Int).Quo(roundedRat.Num(), roundedRat.Denom())

	signStr := ""
	if neg && intVal.Sign() > 0 {
		signStr = "-"
	}
	if decimals == 0 {
		return signStr + intVal.String()
	}

	digits := intVal.String()
	if len(digits) <= decimals {
		digits = strings.Repeat("0", decimals-len(digits)+1) + digits
	}
	split := len(digits) - decimals
	return signStr + digits[:split] + "." + digits[split:]
}

// FormatQty trims trailing zeros cleanly for display while keeping exact decimal digits.
func FormatQty(r *big.Rat) string {
	if r == nil || r.Sign() == 0 {
		return "0"
	}
	s := FormatRat(r, 4)
	if strings.Contains(s, ".") {
		s = strings.TrimRight(s, "0")
		s = strings.TrimRight(s, ".")
	}
	return s
}

// PackageHeaderCBM converts L, W, H from centimeters to meters FIRST, then computes (L/100)*(W/100)*(H/100)*count.
// Mixed cartons strictly use this header-level volume and NEVER multiply by SKU count inside the carton.
func PackageHeaderCBM(lengthCm, widthCm, heightCm string, count int) *big.Rat {
	if count <= 0 {
		return new(big.Rat)
	}
	l := MustRat(lengthCm)
	w := MustRat(widthCm)
	h := MustRat(heightCm)
	if l.Sign() <= 0 || w.Sign() <= 0 || h.Sign() <= 0 {
		return new(big.Rat)
	}
	lm := new(big.Rat).Quo(l, ratHundred)
	wm := new(big.Rat).Quo(w, ratHundred)
	hm := new(big.Rat).Quo(h, ratHundred)
	unitVol := new(big.Rat).Mul(new(big.Rat).Mul(lm, wm), hm)
	return new(big.Rat).Mul(unitVol, big.NewRat(int64(count), 1))
}

// CalculateTotals computes exact shipment totals and enriches allocation line amounts & package CBM/mixed flags.
func CalculateTotals(ship *model.Shipment, allocations []model.SourceAllocation, packages []model.Package) model.ShipmentTotals {
	decimals := ship.RoundingDecimals
	if decimals < 0 || decimals > 4 {
		decimals = 2
	}
	currency := strings.ToUpper(strings.TrimSpace(ship.Currency))
	if currency == "" {
		currency = "USD"
	}

	totalAmount := new(big.Rat)
	totalInvoicedQty := new(big.Rat)
	orderSet := make(map[string]bool)
	skuSet := make(map[string]bool)

	for i := range allocations {
		qty := MustRat(allocations[i].AllocatedQty)
		price := MustRat(allocations[i].UnitPrice)
		lineAmt := new(big.Rat).Mul(qty, price)
		allocations[i].LineAmount = FormatRat(lineAmt, decimals)
		totalAmount.Add(totalAmount, lineAmt)
		totalInvoicedQty.Add(totalInvoicedQty, qty)
		if allocations[i].OrderNo != "" {
			orderSet[allocations[i].OrderNo] = true
		}
		if allocations[i].SKU != "" {
			skuSet[allocations[i].SKU] = true
		}
	}

	totalPackedQty := new(big.Rat)
	totalNet := new(big.Rat)
	totalGross := new(big.Rat)
	totalCBM := new(big.Rat)
	totalPackages := 0
	mixedCartons := 0

	for i := range packages {
		pkg := &packages[i]
		pkgCount := pkg.PackageCount
		if pkgCount <= 0 && pkg.CartonNoTo >= pkg.CartonNoFrom && pkg.CartonNoFrom > 0 {
			pkgCount = pkg.CartonNoTo - pkg.CartonNoFrom + 1
			pkg.PackageCount = pkgCount
		}
		totalPackages += pkgCount

		// STRICT MIXED-CARTON RULE: compute CBM once at the package header level!
		pkgVol := PackageHeaderCBM(pkg.LengthCm, pkg.WidthCm, pkg.HeightCm, pkgCount)
		pkg.CBM = FormatRat(pkgVol, 3)
		totalCBM.Add(totalCBM, pkgVol)

		pkgSKUs := make(map[string]bool)
		linesNet := new(big.Rat)
		for _, ln := range pkg.Lines {
			totalPackedQty.Add(totalPackedQty, MustRat(ln.Qty))
			linesNet.Add(linesNet, MustRat(ln.NetWeightKg))
			if ln.SKU != "" {
				pkgSKUs[ln.SKU] = true
			}
		}
		pkg.IsMixed = len(pkgSKUs) > 1 || len(pkg.Lines) > 1
		if pkg.IsMixed {
			mixedCartons += pkgCount
		}

		// Use explicit package net weight if set, otherwise sum of package lines
		pkgNet := MustRat(pkg.NetWeightKg)
		if pkgNet.Sign() == 0 && linesNet.Sign() > 0 {
			pkgNet = linesNet
			pkg.NetWeightKg = FormatRat(pkgNet, 3)
		}
		pkgGross := MustRat(pkg.GrossWeightKg)
		totalNet.Add(totalNet, pkgNet)
		totalGross.Add(totalGross, pkgGross)
	}

	roundedAmount := FormatRat(totalAmount, decimals)
	return model.ShipmentTotals{
		Currency:           currency,
		RoundingDecimals:   decimals,
		TotalAmount:        roundedAmount,
		AmountInWords:      AmountToWords(roundedAmount, currency),
		TotalInvoicedQty:   FormatQty(totalInvoicedQty),
		TotalPackedQty:     FormatQty(totalPackedQty),
		TotalPackages:      totalPackages,
		MixedCartonCount:   mixedCartons,
		TotalNetWeightKg:   FormatRat(totalNet, 3),
		TotalGrossWeightKg: FormatRat(totalGross, 3),
		TotalCBM:           FormatRat(totalCBM, 3),
		TotalCBMExact4:     FormatRat(totalCBM, 4),
		OrderCount:         len(orderSet),
		SKUCount:           len(skuSet),
	}
}

// AmountToWords converts a formatted decimal amount string into standard English Commercial Invoice wording.
func AmountToWords(amountStr, currency string) string {
	cur := strings.ToUpper(strings.TrimSpace(currency))
	type curMeta struct {
		major   string
		subunit string
	}
	metaMap := map[string]curMeta{
		"USD": {"US DOLLARS", "CENTS"},
		"EUR": {"EUROS", "CENTS"},
		"CNY": {"CHINESE YUAN", "FEN"},
		"RMB": {"CHINESE YUAN", "FEN"},
		"GBP": {"POUNDS STERLING", "PENCE"},
		"HKD": {"HONG KONG DOLLARS", "CENTS"},
		"AUD": {"AUSTRALIAN DOLLARS", "CENTS"},
		"CAD": {"CANADIAN DOLLARS", "CENTS"},
		"SGD": {"SINGAPORE DOLLARS", "CENTS"},
		"JPY": {"JAPANESE YEN", ""},
	}
	meta, ok := metaMap[cur]
	if !ok {
		meta = curMeta{major: cur, subunit: "CENTS"}
	}

	cleaned := strings.TrimSpace(strings.ReplaceAll(amountStr, ",", ""))
	if cleaned == "" {
		return fmt.Sprintf("SAY TOTAL %s ZERO ONLY", meta.major)
	}
	parts := strings.SplitN(cleaned, ".", 2)
	whole, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || whole < 0 {
		return fmt.Sprintf("SAY TOTAL %s ZERO ONLY", meta.major)
	}
	frac := int64(0)
	if len(parts) == 2 && meta.subunit != "" {
		fStr := parts[1]
		if len(fStr) == 1 {
			fStr += "0"
		} else if len(fStr) > 2 {
			fStr = fStr[:2]
		}
		if parsed, err := strconv.ParseInt(fStr, 10, 64); err == nil && parsed > 0 {
			frac = parsed
		}
	}

	wholeWords := intToEnglish(whole)
	if frac > 0 && meta.subunit != "" {
		return fmt.Sprintf("SAY TOTAL %s %s AND %s %s ONLY", meta.major, wholeWords, meta.subunit, intToEnglish(frac))
	}
	return fmt.Sprintf("SAY TOTAL %s %s ONLY", meta.major, wholeWords)
}

var (
	ones = []string{"ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE",
		"TEN", "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN", "EIGHTEEN", "NINETEEN"}
	tens = []string{"", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"}
)

func intToEnglish(n int64) string {
	if n == 0 {
		return "ZERO"
	}
	scales := []struct {
		val  int64
		name string
	}{
		{1_000_000_000, "BILLION"},
		{1_000_000, "MILLION"},
		{1_000, "THOUSAND"},
	}
	var parts []string
	rem := n
	for _, sc := range scales {
		if rem >= sc.val {
			chunk := rem / sc.val
			rem %= sc.val
			parts = append(parts, chunkToEnglish(chunk)+" "+sc.name)
		}
	}
	if rem > 0 {
		parts = append(parts, chunkToEnglish(rem))
	}
	return strings.Join(parts, " ")
}

func chunkToEnglish(n int64) string {
	var parts []string
	if n >= 100 {
		parts = append(parts, ones[n/100]+" HUNDRED")
		n %= 100
	}
	if n >= 20 {
		w := tens[n/10]
		if n%10 > 0 {
			w += "-" + ones[n%10]
		}
		parts = append(parts, w)
	} else if n > 0 {
		parts = append(parts, ones[n])
	}
	return strings.Join(parts, " ")
}

// ValidateTemplateSecurity checks that template headers/footers/labels contain only whitelisted variables
// and reject macros, HTML scripts, formula prefixes, or external URLs.
func ValidateTemplateSecurity(tpl *model.DocTemplate) []string {
	if tpl == nil {
		return nil
	}
	var errs []string
	fields := map[string]string{
		"name":         tpl.Name,
		"header_title": tpl.HeaderTitle,
		"footer_note":  tpl.FooterNote,
	}
	for k, v := range tpl.CustomLabels {
		fields["label."+k] = v
	}
	for fieldName, val := range fields {
		lower := strings.ToLower(val)
		if strings.Contains(lower, "<script") || strings.Contains(lower, "javascript:") || strings.Contains(lower, "onerror=") || strings.Contains(lower, "onload=") {
			errs = append(errs, fmt.Sprintf("%s contains disallowed script markup", fieldName))
		}
		if strings.Contains(lower, "http://") || strings.Contains(lower, "https://") {
			errs = append(errs, fmt.Sprintf("%s contains disallowed external URL", fieldName))
		}
		trimmed := strings.TrimSpace(val)
		if trimmed != "" && strings.ContainsAny(trimmed[:1], "=+@") {
			errs = append(errs, fmt.Sprintf("%s starts with disallowed formula/macro character", fieldName))
		}
		matches := varRe.FindAllStringSubmatch(val, -1)
		for _, m := range matches {
			if len(m) >= 2 && !WhitelistedTemplateVars[m[1]] {
				errs = append(errs, fmt.Sprintf("%s references non-whitelisted variable {{%s}}", fieldName, m[1]))
			}
		}
	}
	return errs
}

// ValidateDocumentSet runs full cross-document validation across CI, PL, SI, and PD.
func ValidateDocumentSet(detail *model.ShipmentDetail) model.ValidationReport {
	var issues []model.ValidationIssue
	affectedSet := make(map[string]bool)

	addIssue := func(issue model.ValidationIssue) {
		issues = append(issues, issue)
		for _, d := range issue.AffectedDocs {
			affectedSet[d] = true
		}
	}

	ship := &detail.Shipment

	// 1. Required Parties
	if detail.Shipper == nil || strings.TrimSpace(detail.Shipper.NameEN) == "" {
		addIssue(model.ValidationIssue{
			Code:         "MISSING_SHIPPER",
			Severity:     "error",
			Field:        "shipper_id",
			AffectedDocs: model.AllDocTypes,
			MessageEN:    "Shipper/Exporter with English legal name is required across all documents.",
			MessageZH:    "缺少发货人（Shipper）英文抬头，商业发票、装箱单与托书均需填写。",
		})
	}
	if detail.Consignee == nil || strings.TrimSpace(detail.Consignee.NameEN) == "" {
		addIssue(model.ValidationIssue{
			Code:         "MISSING_CONSIGNEE",
			Severity:     "error",
			Field:        "consignee_id",
			AffectedDocs: model.AllDocTypes,
			MessageEN:    "Consignee with English name is required across all documents.",
			MessageZH:    "缺少收货人（Consignee）英文名称，四单均需填写。",
		})
	}

	// 2. Incoterms (term + version + place) & Ports & Dates
	if strings.TrimSpace(ship.Incoterm) == "" || strings.TrimSpace(ship.IncotermVersion) == "" || strings.TrimSpace(ship.IncotermPlace) == "" {
		addIssue(model.ValidationIssue{
			Code:         "INCOMPLETE_INCOTERM",
			Severity:     "error",
			Field:        "incoterm",
			AffectedDocs: []string{model.DocTypeCI, model.DocTypeSI},
			MessageEN:    "Incoterm must specify term, version (e.g. Incoterms 2020), and named place.",
			MessageZH:    "贸易术语不完整，必须包含术语代码、规则版本（如 Incoterms 2020）及指定地点。",
		})
	}
	if strings.TrimSpace(ship.PortOfLoading) == "" || strings.TrimSpace(ship.PortOfDischarge) == "" {
		addIssue(model.ValidationIssue{
			Code:         "MISSING_PORTS",
			Severity:     "error",
			Field:        "ports",
			AffectedDocs: []string{model.DocTypeCI, model.DocTypePL, model.DocTypeSI},
			MessageEN:    "Port of Loading and Port of Discharge are required.",
			MessageZH:    "起运港与目的港不能为空。",
		})
	}
	if strings.TrimSpace(ship.Currency) == "" {
		addIssue(model.ValidationIssue{
			Code:         "MISSING_CURRENCY",
			Severity:     "error",
			Field:        "currency",
			AffectedDocs: []string{model.DocTypeCI},
			MessageEN:    "Invoice currency is required.",
			MessageZH:    "结算币种不能为空。",
		})
	}
	if strings.TrimSpace(ship.InvoiceDate) == "" {
		addIssue(model.ValidationIssue{
			Code:         "MISSING_INVOICE_DATE",
			Severity:     "error",
			Field:        "invoice_date",
			AffectedDocs: []string{model.DocTypeCI, model.DocTypePL},
			MessageEN:    "Invoice date is required.",
			MessageZH:    "发票日期不能为空。",
		})
	}

	// 3. Allocations (Commercial Invoice lines)
	invoicedBySKU := make(map[string]*big.Rat)
	if len(detail.Allocations) == 0 {
		addIssue(model.ValidationIssue{
			Code:         "NO_ALLOCATIONS",
			Severity:     "error",
			Field:        "allocations",
			AffectedDocs: []string{model.DocTypeCI, model.DocTypePL, model.DocTypePD},
			MessageEN:    "At least one order allocation line is required.",
			MessageZH:    "尚未分配任何来源订单商品明细。",
		})
	}
	for _, a := range detail.Allocations {
		q, err := ParseRat(a.AllocatedQty)
		if err != nil || q.Sign() <= 0 {
			addIssue(model.ValidationIssue{
				Code:         "INVALID_ALLOC_QTY",
				Severity:     "error",
				Field:        "allocations.allocated_qty",
				AffectedDocs: []string{model.DocTypeCI},
				MessageEN:    fmt.Sprintf("SKU %s has invalid allocated quantity (%s).", a.SKU, a.AllocatedQty),
				MessageZH:    fmt.Sprintf("商品 %s 的分配数量无效（%s）。", a.SKU, a.AllocatedQty),
				TargetID:     a.ID,
			})
			continue
		}
		p, err := ParseRat(a.UnitPrice)
		if err != nil || p.Sign() <= 0 {
			addIssue(model.ValidationIssue{
				Code:         "INVALID_UNIT_PRICE",
				Severity:     "error",
				Field:        "allocations.unit_price",
				AffectedDocs: []string{model.DocTypeCI},
				MessageEN:    fmt.Sprintf("SKU %s must have a positive unit price.", a.SKU),
				MessageZH:    fmt.Sprintf("商品 %s 单价必须大于 0。", a.SKU),
				TargetID:     a.ID,
			})
		}
		if a.Currency != "" && !strings.EqualFold(a.Currency, ship.Currency) {
			addIssue(model.ValidationIssue{
				Code:         "CURRENCY_MISMATCH",
				Severity:     "error",
				Field:        "currency",
				AffectedDocs: []string{model.DocTypeCI},
				MessageEN:    fmt.Sprintf("SKU %s currency (%s) conflicts with shipment currency (%s).", a.SKU, a.Currency, ship.Currency),
				MessageZH:    fmt.Sprintf("商品 %s 币种（%s）与批次结算币种（%s）冲突。", a.SKU, a.Currency, ship.Currency),
				Expected:     ship.Currency,
				Actual:       a.Currency,
				TargetID:     a.ID,
			})
		}
		if invoicedBySKU[a.SKU] == nil {
			invoicedBySKU[a.SKU] = new(big.Rat)
		}
		invoicedBySKU[a.SKU].Add(invoicedBySKU[a.SKU], q)
	}

	// 4. Packages: unique carton ranges, positive dimensions, net <= gross, packed qty
	if len(detail.Packages) == 0 {
		addIssue(model.ValidationIssue{
			Code:         "NO_PACKAGES",
			Severity:     "error",
			Field:        "packages",
			AffectedDocs: []string{model.DocTypePL, model.DocTypeSI, model.DocTypePD},
			MessageEN:    "At least one carton/package is required.",
			MessageZH:    "尚未录入任何装箱/托盘箱规信息。",
		})
	}

	type cartonSpan struct {
		from int
		to   int
		id   string
	}
	var spans []cartonSpan
	packedBySKU := make(map[string]*big.Rat)
	totalNet := new(big.Rat)
	totalGross := new(big.Rat)

	for _, pkg := range detail.Packages {
		if pkg.CartonNoFrom <= 0 || pkg.CartonNoTo < pkg.CartonNoFrom {
			addIssue(model.ValidationIssue{
				Code:         "INVALID_CARTON_RANGE",
				Severity:     "error",
				Field:        "packages.carton_range",
				AffectedDocs: []string{model.DocTypePL, model.DocTypePD},
				MessageEN:    fmt.Sprintf("Invalid carton range %d-%d.", pkg.CartonNoFrom, pkg.CartonNoTo),
				MessageZH:    fmt.Sprintf("箱号范围 %d-%d 无效（起始箱号需 ≥ 1 且结束箱号 ≥ 起始箱号）。", pkg.CartonNoFrom, pkg.CartonNoTo),
				TargetID:     pkg.ID,
			})
		} else {
			spans = append(spans, cartonSpan{from: pkg.CartonNoFrom, to: pkg.CartonNoTo, id: pkg.ID})
		}

		// Dimension check
		l, _ := ParseRat(pkg.LengthCm)
		w, _ := ParseRat(pkg.WidthCm)
		h, _ := ParseRat(pkg.HeightCm)
		if l == nil || w == nil || h == nil || l.Sign() <= 0 || w.Sign() <= 0 || h.Sign() <= 0 {
			addIssue(model.ValidationIssue{
				Code:         "INVALID_DIMENSIONS",
				Severity:     "error",
				Field:        "packages.dimensions",
				AffectedDocs: []string{model.DocTypePL, model.DocTypeSI, model.DocTypePD},
				MessageEN:    fmt.Sprintf("Carton #%d-%d must have positive L/W/H dimensions (cm).", pkg.CartonNoFrom, pkg.CartonNoTo),
				MessageZH:    fmt.Sprintf("箱号 #%d-%d 的长宽高（cm）必须均大于 0。", pkg.CartonNoFrom, pkg.CartonNoTo),
				TargetID:     pkg.ID,
			})
		}

		// Net vs Gross weight check (STRICT BLOCKING RULE)
		linesNet := new(big.Rat)
		for _, ln := range pkg.Lines {
			lq := MustRat(ln.Qty)
			if packedBySKU[ln.SKU] == nil {
				packedBySKU[ln.SKU] = new(big.Rat)
			}
			packedBySKU[ln.SKU].Add(packedBySKU[ln.SKU], lq)
			linesNet.Add(linesNet, MustRat(ln.NetWeightKg))
		}
		netW := MustRat(pkg.NetWeightKg)
		if netW.Sign() == 0 && linesNet.Sign() > 0 {
			netW = linesNet
		}
		grossW := MustRat(pkg.GrossWeightKg)
		totalNet.Add(totalNet, netW)
		totalGross.Add(totalGross, grossW)

		if grossW.Sign() <= 0 {
			addIssue(model.ValidationIssue{
				Code:         "INVALID_GROSS_WEIGHT",
				Severity:     "error",
				Field:        "packages.gross_weight_kg",
				AffectedDocs: []string{model.DocTypePL, model.DocTypeSI, model.DocTypePD},
				MessageEN:    fmt.Sprintf("Carton #%d-%d must have a positive gross weight.", pkg.CartonNoFrom, pkg.CartonNoTo),
				MessageZH:    fmt.Sprintf("箱号 #%d-%d 毛重必须大于 0。", pkg.CartonNoFrom, pkg.CartonNoTo),
				TargetID:     pkg.ID,
			})
		} else if grossW.Cmp(netW) < 0 {
			addIssue(model.ValidationIssue{
				Code:         "GROSS_LT_NET",
				Severity:     "error",
				Field:        "packages.weight",
				AffectedDocs: []string{model.DocTypePL, model.DocTypeSI, model.DocTypePD},
				MessageEN:    fmt.Sprintf("Carton #%d-%d gross weight (%s kg) is less than net weight (%s kg).", pkg.CartonNoFrom, pkg.CartonNoTo, FormatRat(grossW, 3), FormatRat(netW, 3)),
				MessageZH:    fmt.Sprintf("箱号 #%d-%d 毛重（%s kg）低于净重（%s kg），禁止发放。", pkg.CartonNoFrom, pkg.CartonNoTo, FormatRat(grossW, 3), FormatRat(netW, 3)),
				Expected:     ">= " + FormatRat(netW, 3) + " kg",
				Actual:       FormatRat(grossW, 3) + " kg",
				TargetID:     pkg.ID,
			})
		}

		if len(pkg.Lines) == 0 {
			addIssue(model.ValidationIssue{
				Code:         "EMPTY_PACKAGE",
				Severity:     "error",
				Field:        "packages.lines",
				AffectedDocs: []string{model.DocTypePL, model.DocTypePD},
				MessageEN:    fmt.Sprintf("Carton #%d-%d contains no SKU lines.", pkg.CartonNoFrom, pkg.CartonNoTo),
				MessageZH:    fmt.Sprintf("箱号 #%d-%d 未关联任何商品明细。", pkg.CartonNoFrom, pkg.CartonNoTo),
				TargetID:     pkg.ID,
			})
		}
	}

	// Overlapping carton number check
	sort.Slice(spans, func(i, j int) bool {
		if spans[i].from != spans[j].from {
			return spans[i].from < spans[j].from
		}
		return spans[i].to < spans[j].to
	})
	for i := 1; i < len(spans); i++ {
		if spans[i].from <= spans[i-1].to {
			addIssue(model.ValidationIssue{
				Code:         "DUPLICATE_CARTON_NO",
				Severity:     "error",
				Field:        "packages.carton_range",
				AffectedDocs: []string{model.DocTypePL, model.DocTypePD},
				MessageEN:    fmt.Sprintf("Carton ranges %d-%d and %d-%d overlap; carton numbers must be unique within a shipment.", spans[i-1].from, spans[i-1].to, spans[i].from, spans[i].to),
				MessageZH:    fmt.Sprintf("箱号范围 %d-%d 与 %d-%d 存在重叠，同票箱号必须唯一。", spans[i-1].from, spans[i-1].to, spans[i].from, spans[i].to),
				TargetID:     spans[i].id,
			})
		}
	}

	if totalGross.Cmp(totalNet) < 0 {
		addIssue(model.ValidationIssue{
			Code:         "TOTAL_GROSS_LT_NET",
			Severity:     "error",
			Field:        "totals.weight",
			AffectedDocs: []string{model.DocTypePL, model.DocTypeSI, model.DocTypePD},
			MessageEN:    fmt.Sprintf("Total gross weight (%s kg) is less than total net weight (%s kg).", FormatRat(totalGross, 3), FormatRat(totalNet, 3)),
			MessageZH:    fmt.Sprintf("整票总毛重（%s kg）低于总净重（%s kg），禁止发放。", FormatRat(totalGross, 3), FormatRat(totalNet, 3)),
			Expected:     ">= " + FormatRat(totalNet, 3),
			Actual:       FormatRat(totalGross, 3),
		})
	}

	// 5. Cross-document SKU Quantity reconciliation (Commercial Invoice vs Packing List / Packing Details)
	allSKUs := make([]string, 0, len(invoicedBySKU)+len(packedBySKU))
	skuSeen := make(map[string]bool)
	for sku := range invoicedBySKU {
		skuSeen[sku] = true
		allSKUs = append(allSKUs, sku)
	}
	for sku := range packedBySKU {
		if !skuSeen[sku] {
			skuSeen[sku] = true
			allSKUs = append(allSKUs, sku)
		}
	}
	sort.Strings(allSKUs)
	for _, sku := range allSKUs {
		invQ := invoicedBySKU[sku]
		if invQ == nil {
			invQ = ratZero
		}
		packQ := packedBySKU[sku]
		if packQ == nil {
			packQ = ratZero
		}
		if invQ.Cmp(packQ) != 0 {
			addIssue(model.ValidationIssue{
				Code:         "CROSS_DOC_QTY_CONFLICT",
				Severity:     "error",
				Field:        "qty." + sku,
				AffectedDocs: []string{model.DocTypeCI, model.DocTypePL, model.DocTypePD},
				MessageEN:    fmt.Sprintf("Cross-doc quantity mismatch for SKU %s: Commercial Invoice = %s, Packing List = %s.", sku, FormatQty(invQ), FormatQty(packQ)),
				MessageZH:    fmt.Sprintf("商品 %s 跨单数量冲突：商业发票 %s ≠ 装箱单 %s。", sku, FormatQty(invQ), FormatQty(packQ)),
				Expected:     FormatQty(invQ),
				Actual:       FormatQty(packQ),
			})
		}
	}

	// 6. Cross-document override conflicts (Currency / Incoterm / Consignee across CI / PL / SI)
	ov := ship.DocOverrides
	if ov.CICurrency != "" && !strings.EqualFold(ov.CICurrency, ship.Currency) {
		addIssue(model.ValidationIssue{
			Code:         "CROSS_DOC_CURRENCY_CONFLICT",
			Severity:     "error",
			Field:        "doc_overrides.ci_currency",
			AffectedDocs: []string{model.DocTypeCI, model.DocTypeSI},
			MessageEN:    fmt.Sprintf("Commercial Invoice currency override (%s) conflicts with shipment currency (%s).", ov.CICurrency, ship.Currency),
			MessageZH:    fmt.Sprintf("商业发票覆盖币种（%s）与批次币种（%s）不一致。", ov.CICurrency, ship.Currency),
			Expected:     ship.Currency,
			Actual:       ov.CICurrency,
		})
	}
	fullIncoterm := strings.TrimSpace(ship.Incoterm + " " + ship.IncotermPlace)
	if ov.CIIncoterm != "" && !strings.EqualFold(strings.TrimSpace(ov.CIIncoterm), fullIncoterm) {
		addIssue(model.ValidationIssue{
			Code:         "CROSS_DOC_INCOTERM_CONFLICT",
			Severity:     "error",
			Field:        "doc_overrides.ci_incoterm",
			AffectedDocs: []string{model.DocTypeCI, model.DocTypeSI},
			MessageEN:    fmt.Sprintf("Commercial Invoice Incoterm (%s) conflicts with Shipment/SI Incoterm (%s).", ov.CIIncoterm, fullIncoterm),
			MessageZH:    fmt.Sprintf("商业发票贸易条款（%s）与托书条款（%s）冲突。", ov.CIIncoterm, fullIncoterm),
			Expected:     fullIncoterm,
			Actual:       ov.CIIncoterm,
		})
	}
	if ov.SIIncoterm != "" && !strings.EqualFold(strings.TrimSpace(ov.SIIncoterm), fullIncoterm) {
		addIssue(model.ValidationIssue{
			Code:         "CROSS_DOC_INCOTERM_CONFLICT",
			Severity:     "error",
			Field:        "doc_overrides.si_incoterm",
			AffectedDocs: []string{model.DocTypeCI, model.DocTypeSI},
			MessageEN:    fmt.Sprintf("Shipping Instruction Incoterm (%s) conflicts with Commercial Invoice Incoterm (%s).", ov.SIIncoterm, fullIncoterm),
			MessageZH:    fmt.Sprintf("托书贸易条款（%s）与商业发票条款（%s）冲突。", ov.SIIncoterm, fullIncoterm),
			Expected:     fullIncoterm,
			Actual:       ov.SIIncoterm,
		})
	}
	consigneeName := ""
	if detail.Consignee != nil {
		consigneeName = strings.TrimSpace(detail.Consignee.NameEN)
	}
	for docCode, ovName := range map[string]string{
		model.DocTypeCI: ov.CIConsigneeName,
		model.DocTypePL: ov.PLConsigneeName,
		model.DocTypeSI: ov.SIConsigneeName,
	} {
		if strings.TrimSpace(ovName) != "" && !strings.EqualFold(strings.TrimSpace(ovName), consigneeName) {
			addIssue(model.ValidationIssue{
				Code:         "CROSS_DOC_CONSIGNEE_CONFLICT",
				Severity:     "error",
				Field:        "doc_overrides.consignee",
				AffectedDocs: []string{docCode, model.DocTypeCI, model.DocTypePL, model.DocTypeSI},
				MessageEN:    fmt.Sprintf("%s consignee (%s) conflicts with master consignee (%s).", docCode, ovName, consigneeName),
				MessageZH:    fmt.Sprintf("%s 收货人（%s）与批次收货人（%s）不一致。", docCode, ovName, consigneeName),
				Expected:     consigneeName,
				Actual:       ovName,
			})
		}
	}

	// 7. Template security validation
	if detail.Template != nil {
		for _, tErr := range ValidateTemplateSecurity(detail.Template) {
			addIssue(model.ValidationIssue{
				Code:         "TEMPLATE_SECURITY_VIOLATION",
				Severity:     "error",
				Field:        "template_id",
				AffectedDocs: model.AllDocTypes,
				MessageEN:    "Template security check failed: " + tErr,
				MessageZH:    "单证模板安全校验失败：" + tErr,
			})
		}
	}

	// 8. Soft warnings (do not block issuance)
	if strings.TrimSpace(ship.ETD) == "" {
		addIssue(model.ValidationIssue{
			Code:         "MISSING_ETD",
			Severity:     "warning",
			Field:        "etd",
			AffectedDocs: []string{model.DocTypeSI},
			MessageEN:    "ETD (Estimated Time of Departure) is recommended for Shipping Instruction.",
			MessageZH:    "建议补充预计出运日期（ETD），以便托书与截单提醒生效。",
		})
	}
	if strings.TrimSpace(ship.ShippingMarks) == "" {
		addIssue(model.ValidationIssue{
			Code:         "MISSING_MARKS",
			Severity:     "warning",
			Field:        "shipping_marks",
			AffectedDocs: []string{model.DocTypeCI, model.DocTypePL, model.DocTypeSI},
			MessageEN:    "Shipping marks are empty; documents will render 'N/M'.",
			MessageZH:    "未填写唛头，导出单证将默认显示 N/M。",
		})
	}

	errCount := 0
	warnCount := 0
	for _, iss := range issues {
		if iss.Severity == "error" {
			errCount++
		} else {
			warnCount++
		}
	}
	affected := make([]string, 0, len(affectedSet))
	for _, dt := range model.AllDocTypes {
		if affectedSet[dt] {
			affected = append(affected, dt)
		}
	}
	if issues == nil {
		issues = []model.ValidationIssue{}
	}
	return model.ValidationReport{
		Valid:        errCount == 0,
		ErrorCount:   errCount,
		WarningCount: warnCount,
		Issues:       issues,
		AffectedDocs: affected,
		CheckedAt:    time.Now().UTC().Format(time.RFC3339),
	}
}

func partyToSnapshot(p *model.Party) *model.SnapshotParty {
	if p == nil {
		return nil
	}
	return &model.SnapshotParty{
		ID:          p.ID,
		Code:        p.Code,
		NameEN:      p.NameEN,
		NameZH:      p.NameZH,
		AddressEN:   p.AddressEN,
		AddressZH:   p.AddressZH,
		CountryCode: p.CountryCode,
		CountryName: p.CountryName,
		ContactName: p.ContactName,
		Phone:       p.Phone,
		Email:       p.Email,
		TaxID:       p.TaxID,
		BankInfo:    p.BankInfo,
	}
}

// BuildSnapshot constructs a self-contained immutable snapshot from a ShipmentDetail.
// Strictly strips internal_cost and internal_notes so snapshots can safely drive Print, XLSX, ZIP, and Forwarder Shares.
func BuildSnapshot(detail *model.ShipmentDetail, revisionNo int, isDraft bool, issuedByName, issuedAt string) (model.DocSnapshot, string, error) {
	ship := detail.Shipment
	marks := strings.TrimSpace(ship.ShippingMarks)
	if marks == "" {
		marks = "N/M"
	}

	lines := make([]model.SnapshotLine, 0, len(detail.Allocations))
	for _, a := range detail.Allocations {
		lines = append(lines, model.SnapshotLine{
			OrderNo:       a.OrderNo,
			SKU:           a.SKU,
			NameEN:        a.NameEN,
			NameZH:        a.NameZH,
			HSCode:        a.HSCode,
			OriginCountry: a.OriginCountry,
			Unit:          a.Unit,
			Qty:           a.AllocatedQty,
			UnitPrice:     a.UnitPrice,
			LineAmount:    a.LineAmount,
			Currency:      ship.Currency,
		})
	}

	pkgs := make([]model.SnapshotPackage, 0, len(detail.Packages))
	for _, p := range detail.Packages {
		pLines := make([]model.SnapshotPackageLine, 0, len(p.Lines))
		for _, pl := range p.Lines {
			pLines = append(pLines, model.SnapshotPackageLine{
				SKU:         pl.SKU,
				NameEN:      pl.NameEN,
				NameZH:      pl.NameZH,
				HSCode:      pl.HSCode,
				Qty:         pl.Qty,
				Unit:        pl.Unit,
				NetWeightKg: pl.NetWeightKg,
			})
		}
		pkgs = append(pkgs, model.SnapshotPackage{
			CartonNoFrom:  p.CartonNoFrom,
			CartonNoTo:    p.CartonNoTo,
			PackageCount:  p.PackageCount,
			PackageType:   p.PackageType,
			PalletNo:      p.PalletNo,
			ContainerNo:   p.ContainerNo,
			SealNo:        p.SealNo,
			LengthCm:      p.LengthCm,
			WidthCm:       p.WidthCm,
			HeightCm:      p.HeightCm,
			TareWeightKg:  p.TareWeightKg,
			NetWeightKg:   p.NetWeightKg,
			GrossWeightKg: p.GrossWeightKg,
			CBM:           p.CBM,
			IsMixed:       p.IsMixed,
			ShippingMarks: p.ShippingMarks,
			Remarks:       p.Remarks,
			Lines:         pLines,
		})
	}

	tplName := "Standard Bilingual Export Set"
	tplLang := "bilingual"
	tplHeader := ""
	tplFooter := "Certified true and correct."
	if detail.Template != nil {
		tplName = detail.Template.Name
		tplLang = detail.Template.Lang
		tplHeader = detail.Template.HeaderTitle
		tplFooter = detail.Template.FooterNote
	}

	snap := model.DocSnapshot{
		ShipmentID:         ship.ID,
		ShipmentNo:         ship.ShipmentNo,
		InvoiceNo:          ship.InvoiceNo,
		PackingListNo:      ship.PackingListNo,
		SINo:               ship.SINo,
		RevisionNo:         revisionNo,
		IsDraft:            isDraft,
		IssuedAt:           issuedAt,
		IssuedByName:       issuedByName,
		InvoiceDate:        ship.InvoiceDate,
		ETD:                ship.ETD,
		ETA:                ship.ETA,
		CutoffDate:         ship.CutoffDate,
		Incoterm:           ship.Incoterm,
		IncotermVersion:    ship.IncotermVersion,
		IncotermPlace:      ship.IncotermPlace,
		PortOfLoading:      ship.PortOfLoading,
		PortOfDischarge:    ship.PortOfDischarge,
		FinalDestination:   ship.FinalDestination,
		DestinationCountry: ship.DestinationCountry,
		TransportMode:      ship.TransportMode,
		VesselVoyage:       ship.VesselVoyage,
		ContainerNo:        ship.ContainerNo,
		SealNo:             ship.SealNo,
		Currency:           ship.Currency,
		RoundingDecimals:   ship.RoundingDecimals,
		PaymentTerms:       ship.PaymentTerms,
		ShippingMarks:      marks,
		SignatureLabel:     ship.SignatureLabel,
		Shipper:            partyToSnapshot(detail.Shipper),
		Consignee:          partyToSnapshot(detail.Consignee),
		NotifyParty:        partyToSnapshot(detail.NotifyParty),
		TemplateName:       tplName,
		TemplateLang:       tplLang,
		TemplateHeader:     tplHeader,
		TemplateFooter:     tplFooter,
		Lines:              lines,
		Packages:           pkgs,
		Totals:             detail.Totals,
	}

	rawBytes, err := json.Marshal(snap)
	if err != nil {
		return snap, "", err
	}
	sum := sha256.Sum256(rawBytes)
	hashHex := hex.EncodeToString(sum[:])
	snap.SnapshotHash = hashHex
	return snap, hashHex, nil
}

// DiffSnapshots computes structured field-level differences between two snapshots.
func DiffSnapshots(shipmentID string, fromSnap, toSnap *model.DocSnapshot, fromRev, toRev int, fromLabel, toLabel string) model.RevisionDiff {
	var changes []model.DiffEntry
	cmp := func(section, field, before, after string) {
		if strings.TrimSpace(before) != strings.TrimSpace(after) {
			changes = append(changes, model.DiffEntry{
				Section: section,
				Field:   field,
				Before:  before,
				After:   after,
			})
		}
	}

	partyName := func(p *model.SnapshotParty) string {
		if p == nil {
			return ""
		}
		return p.NameEN
	}
	partyAddr := func(p *model.SnapshotParty) string {
		if p == nil {
			return ""
		}
		return p.AddressEN
	}

	cmp("header", "shipper_name_en", partyName(fromSnap.Shipper), partyName(toSnap.Shipper))
	cmp("header", "shipper_address_en", partyAddr(fromSnap.Shipper), partyAddr(toSnap.Shipper))
	cmp("header", "consignee_name_en", partyName(fromSnap.Consignee), partyName(toSnap.Consignee))
	cmp("header", "notify_party_en", partyName(fromSnap.NotifyParty), partyName(toSnap.NotifyParty))
	cmp("header", "incoterm", fmt.Sprintf("%s %s (%s)", fromSnap.Incoterm, fromSnap.IncotermPlace, fromSnap.IncotermVersion), fmt.Sprintf("%s %s (%s)", toSnap.Incoterm, toSnap.IncotermPlace, toSnap.IncotermVersion))
	cmp("header", "port_of_loading", fromSnap.PortOfLoading, toSnap.PortOfLoading)
	cmp("header", "port_of_discharge", fromSnap.PortOfDischarge, toSnap.PortOfDischarge)
	cmp("header", "vessel_voyage", fromSnap.VesselVoyage, toSnap.VesselVoyage)
	cmp("header", "container_no", fromSnap.ContainerNo, toSnap.ContainerNo)
	cmp("header", "seal_no", fromSnap.SealNo, toSnap.SealNo)
	cmp("header", "currency", fromSnap.Currency, toSnap.Currency)
	cmp("header", "payment_terms", fromSnap.PaymentTerms, toSnap.PaymentTerms)
	cmp("header", "shipping_marks", fromSnap.ShippingMarks, toSnap.ShippingMarks)
	cmp("header", "etd", fromSnap.ETD, toSnap.ETD)
	cmp("header", "invoice_date", fromSnap.InvoiceDate, toSnap.InvoiceDate)

	cmp("totals", "total_amount", fromSnap.Totals.TotalAmount+" "+fromSnap.Totals.Currency, toSnap.Totals.TotalAmount+" "+toSnap.Totals.Currency)
	cmp("totals", "amount_in_words", fromSnap.Totals.AmountInWords, toSnap.Totals.AmountInWords)
	cmp("totals", "total_invoiced_qty", fromSnap.Totals.TotalInvoicedQty, toSnap.Totals.TotalInvoicedQty)
	cmp("totals", "total_packages", strconv.Itoa(fromSnap.Totals.TotalPackages), strconv.Itoa(toSnap.Totals.TotalPackages))
	cmp("totals", "total_net_weight_kg", fromSnap.Totals.TotalNetWeightKg, toSnap.Totals.TotalNetWeightKg)
	cmp("totals", "total_gross_weight_kg", fromSnap.Totals.TotalGrossWeightKg, toSnap.Totals.TotalGrossWeightKg)
	cmp("totals", "total_cbm", fromSnap.Totals.TotalCBM, toSnap.Totals.TotalCBM)

	// Compare lines by key OrderNo|SKU
	fromLines := make(map[string]model.SnapshotLine)
	toLines := make(map[string]model.SnapshotLine)
	var lineKeys []string
	for _, l := range fromSnap.Lines {
		k := l.OrderNo + "|" + l.SKU
		fromLines[k] = l
		if !slices.Contains(lineKeys, k) {
			lineKeys = append(lineKeys, k)
		}
	}
	for _, l := range toSnap.Lines {
		k := l.OrderNo + "|" + l.SKU
		toLines[k] = l
		if !slices.Contains(lineKeys, k) {
			lineKeys = append(lineKeys, k)
		}
	}
	sort.Strings(lineKeys)
	for _, k := range lineKeys {
		fl, fOk := fromLines[k]
		tl, tOk := toLines[k]
		if !fOk {
			cmp("lines", k, "(none)", fmt.Sprintf("%s %s @ %s = %s", tl.Qty, tl.Unit, tl.UnitPrice, tl.LineAmount))
		} else if !tOk {
			cmp("lines", k, fmt.Sprintf("%s %s @ %s = %s", fl.Qty, fl.Unit, fl.UnitPrice, fl.LineAmount), "(removed)")
		} else {
			before := fmt.Sprintf("%s %s @ %s = %s (HS %s)", fl.Qty, fl.Unit, fl.UnitPrice, fl.LineAmount, fl.HSCode)
			after := fmt.Sprintf("%s %s @ %s = %s (HS %s)", tl.Qty, tl.Unit, tl.UnitPrice, tl.LineAmount, tl.HSCode)
			cmp("lines", k, before, after)
		}
	}

	// Compare packages by carton range
	fromPkgs := make(map[string]model.SnapshotPackage)
	toPkgs := make(map[string]model.SnapshotPackage)
	var pkgKeys []string
	for _, p := range fromSnap.Packages {
		k := fmt.Sprintf("CTN %d-%d", p.CartonNoFrom, p.CartonNoTo)
		fromPkgs[k] = p
		if !slices.Contains(pkgKeys, k) {
			pkgKeys = append(pkgKeys, k)
		}
	}
	for _, p := range toSnap.Packages {
		k := fmt.Sprintf("CTN %d-%d", p.CartonNoFrom, p.CartonNoTo)
		toPkgs[k] = p
		if !slices.Contains(pkgKeys, k) {
			pkgKeys = append(pkgKeys, k)
		}
	}
	sort.Strings(pkgKeys)
	for _, k := range pkgKeys {
		fp, fOk := fromPkgs[k]
		tp, tOk := toPkgs[k]
		fmtPkg := func(p model.SnapshotPackage) string {
			return fmt.Sprintf("%s×%s×%scm | %s m³ | N.W %skg / G.W %skg (%d SKUs)", p.LengthCm, p.WidthCm, p.HeightCm, p.CBM, p.NetWeightKg, p.GrossWeightKg, len(p.Lines))
		}
		if !fOk {
			cmp("packages", k, "(none)", fmtPkg(tp))
		} else if !tOk {
			cmp("packages", k, fmtPkg(fp), "(removed)")
		} else {
			cmp("packages", k, fmtPkg(fp), fmtPkg(tp))
		}
	}

	if changes == nil {
		changes = []model.DiffEntry{}
	}
	return model.RevisionDiff{
		ShipmentID: shipmentID,
		FromLabel:  fromLabel,
		ToLabel:    toLabel,
		FromRev:    fromRev,
		ToRev:      toRev,
		Changed:    len(changes) > 0,
		Changes:    changes,
	}
}
