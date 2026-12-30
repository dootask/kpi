package xlsx

import (
	"bytes"
	"fmt"
	"io"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/xuri/excelize/v2"

	"github.com/dootask/asset-hub/internal/model"
	"github.com/dootask/asset-hub/internal/repo"
)

func BuildWorkbookFromAoA(sheetName string, rows [][]any) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()

	defaultSheet := f.GetSheetName(0)
	if sheetName == "" {
		sheetName = "Sheet1"
	}
	if defaultSheet != sheetName {
		if err := f.SetSheetName(defaultSheet, sheetName); err != nil {
			return nil, err
		}
	}

	for rIdx, row := range rows {
		for cIdx, val := range row {
			cell, err := excelize.CoordinatesToCellName(cIdx+1, rIdx+1)
			if err != nil {
				return nil, err
			}
			if val == nil {
				val = ""
			}
			if err := f.SetCellValue(sheetName, cell, val); err != nil {
				return nil, err
			}
		}
	}

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func ReadFirstSheetRows(r io.Reader) ([][]string, error) {
	f, err := excelize.OpenReader(r)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	sheets := f.GetSheetList()
	if len(sheets) == 0 {
		return nil, fmt.Errorf("empty workbook")
	}
	return f.GetRows(sheets[0])
}

var headerStripRe = regexp.MustCompile(`[\s_-]+`)

func normalizeHeaderName(value string) string {
	return headerStripRe.ReplaceAllString(strings.ToLower(strings.TrimSpace(value)), "")
}

var assetHeaderMap = map[string]string{
	"name":             "name",
	"assetname":        "name",
	"assetsname":       "name",
	"资产名称":             "name",
	"名称":               "name",
	"assetno":          "assetNo",
	"资产编号":             "assetNo",
	"编号":               "assetNo",
	"specmodel":        "specModel",
	"规格型号":             "specModel",
	"companycode":      "companyCode",
	"公司编码":             "companyCode",
	"category":         "category",
	"资产类别":             "category",
	"类别":               "category",
	"status":           "status",
	"状态":               "status",
	"owner":            "owner",
	"使用人":              "owner",
	"负责人":              "owner",
	"location":         "location",
	"存放位置":             "location",
	"位置":               "location",
	"purchasedate":     "purchaseDate",
	"购买日期":             "purchaseDate",
	"采购日期":             "purchaseDate",
	"expiresat":        "expiresAt",
	"过期时间":             "expiresAt",
	"purchaseprice":    "purchasePrice",
	"采购价格":             "purchasePrice",
	"purchasecurrency": "purchaseCurrency",
	"采购币种":             "purchaseCurrency",
	"note":             "note",
	"备注":               "note",
}

var assetRequiredHeaders = []string{"name", "category", "status", "companyCode", "owner", "location"}

var dateYMDRe = regexp.MustCompile(`^(\d{4})-(\d{1,2})-(\d{1,2})$`)

func normalizeDateCell(raw string) (string, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", true
	}
	// Try Excel serial date number
	if f, err := strconv.ParseFloat(trimmed, 64); err == nil && f > 1 && f < 2958465 {
		if t, err := excelize.ExcelDateToTime(f, false); err == nil {
			return t.Format("2006-01-02"), true
		}
	}
	// Try MM-DD-YY or YYYY/MM/DD or YYYY-MM-DD
	norm := strings.ReplaceAll(trimmed, "/", "-")
	if m := dateYMDRe.FindStringSubmatch(norm); m != nil {
		y, _ := strconv.Atoi(m[1])
		mo, _ := strconv.Atoi(m[2])
		d, _ := strconv.Atoi(m[3])
		formatted := fmt.Sprintf("%04d-%02d-%02d", y, mo, d)
		if t, err := time.Parse("2006-01-02", formatted); err == nil && t.Year() == y && int(t.Month()) == mo && t.Day() == d {
			return formatted, true
		}
		return "", false
	}
	// Excelize sometimes formats default date cells as "01-15-24" (MM-DD-YY)
	if t, err := time.Parse("01-02-06", norm); err == nil {
		return t.Format("2006-01-02"), true
	}
	if t, err := time.Parse("1-2-06", norm); err == nil {
		return t.Format("2006-01-02"), true
	}
	return "", false
}

func normalizeAssetStatus(val string) string {
	trimmed := strings.TrimSpace(val)
	if trimmed == "" {
		return ""
	}
	slug := strings.ReplaceAll(strings.ReplaceAll(strings.ToLower(trimmed), " ", "-"), "_", "-")
	if model.IsValidAssetStatus(slug) {
		return slug
	}
	lower := strings.ToLower(trimmed)
	for st, labels := range model.AssetStatusLabels {
		if strings.ToLower(labels[0]) == lower || strings.ToLower(labels[1]) == lower {
			return st
		}
	}
	return ""
}

type ParsedAssetRow struct {
	RowNum  int
	Payload repo.AssetPayload
}

func ParseAssetImportRows(rows [][]string) ([]ParsedAssetRow, int, []string) {
	if len(rows) == 0 {
		return nil, 0, []string{"文件内容为空"}
	}
	resolved := make([]string, len(rows[0]))
	present := map[string]bool{}
	for i, h := range rows[0] {
		if k, ok := assetHeaderMap[normalizeHeaderName(h)]; ok {
			resolved[i] = k
			present[k] = true
		}
	}
	var missing []string
	for _, req := range assetRequiredHeaders {
		if !present[req] {
			missing = append(missing, req)
		}
	}
	if len(missing) > 0 {
		return nil, 0, []string{"缺少字段: " + strings.Join(missing, ", ")}
	}

	hasData := false
	for _, r := range rows[1:] {
		for _, c := range r {
			if strings.TrimSpace(c) != "" {
				hasData = true
				break
			}
		}
		if hasData {
			break
		}
	}
	if !hasData {
		return nil, 0, []string{"缺少数据行"}
	}

	var parsed []ParsedAssetRow
	var errs []string
	totalDataRows := 0
	for lineIdx, cells := range rows[1:] {
		nonEmpty := false
		for _, c := range cells {
			if strings.TrimSpace(c) != "" {
				nonEmpty = true
				break
			}
		}
		if !nonEmpty {
			continue
		}
		totalDataRows++
		rec := map[string]string{}
		for idx, key := range resolved {
			if key == "" || idx >= len(cells) {
				continue
			}
			rec[key] = strings.TrimSpace(cells[idx])
		}
		rowNum := lineIdx + 2
		var rowMissing []string
		for _, req := range assetRequiredHeaders {
			if rec[req] == "" {
				rowMissing = append(rowMissing, req)
			}
		}
		if len(rowMissing) > 0 {
			errs = append(errs, fmt.Sprintf("第 %d 行：缺少字段: %s", rowNum, strings.Join(rowMissing, ", ")))
			continue
		}
		status := normalizeAssetStatus(rec["status"])
		if status == "" {
			errs = append(errs, fmt.Sprintf("第 %d 行：状态值无效: %s", rowNum, rec["status"]))
			continue
		}
		compCode := strings.ToUpper(rec["companyCode"])
		if compCode == "" {
			errs = append(errs, fmt.Sprintf("第 %d 行：缺少字段: companyCode", rowNum))
			continue
		}
		pDate, ok := normalizeDateCell(rec["purchaseDate"])
		if !ok {
			errs = append(errs, fmt.Sprintf("第 %d 行：购买日期格式无效: %s", rowNum, rec["purchaseDate"]))
			continue
		}
		var priceCents *int64
		if rec["purchasePrice"] != "" {
			priceCents = model.CoerceMoneyToCents(rec["purchasePrice"])
			if priceCents == nil {
				errs = append(errs, fmt.Sprintf("第 %d 行：采购价格无效: %s", rowNum, rec["purchasePrice"]))
				continue
			}
		}
		currency := "CNY"
		if rec["purchaseCurrency"] != "" {
			currency = strings.ToUpper(rec["purchaseCurrency"])
		}
		if len(currency) > 10 {
			errs = append(errs, fmt.Sprintf("第 %d 行：币种不合法: %s", rowNum, rec["purchaseCurrency"]))
			continue
		}
		expAt, ok := normalizeDateCell(rec["expiresAt"])
		if !ok {
			errs = append(errs, fmt.Sprintf("第 %d 行：过期时间格式无效: %s", rowNum, rec["expiresAt"]))
			continue
		}

		assetNo := rec["assetNo"]
		specModel := rec["specModel"]
		note := rec["note"]
		p := repo.AssetPayload{
			Name:               rec["name"],
			Category:           rec["category"],
			Status:             status,
			CompanyCode:        compCode,
			Owner:              rec["owner"],
			Location:           rec["location"],
			PurchaseDate:       pDate,
			PurchasePriceCents: priceCents,
			PurchaseCurrency:   &currency,
		}
		if assetNo != "" {
			p.AssetNo = &assetNo
		}
		if specModel != "" {
			p.SpecModel = &specModel
		}
		if expAt != "" {
			p.ExpiresAt = &expAt
		}
		if note != "" {
			p.Note = &note
		}
		parsed = append(parsed, ParsedAssetRow{RowNum: rowNum, Payload: p})
	}
	return parsed, totalDataRows, errs
}

var consumableHeaderMap = map[string]string{
	"consumableno":     "consumableNo",
	"耗材编号":             "consumableNo",
	"编号":               "consumableNo",
	"name":             "name",
	"consumablename":   "name",
	"耗材名称":             "name",
	"名称":               "name",
	"specmodel":        "specModel",
	"规格型号":             "specModel",
	"companycode":      "companyCode",
	"公司编码":             "companyCode",
	"category":         "category",
	"耗材类别":             "category",
	"类别":               "category",
	"quantity":         "quantity",
	"数量":               "quantity",
	"unit":             "unit",
	"单位":               "unit",
	"keeper":           "keeper",
	"保管人":              "keeper",
	"location":         "location",
	"存放位置":             "location",
	"位置":               "location",
	"safetystock":      "safetyStock",
	"安全库存":             "safetyStock",
	"status":           "status",
	"状态":               "status",
	"purchaseprice":    "purchasePrice",
	"采购价格":             "purchasePrice",
	"purchasecurrency": "purchaseCurrency",
	"采购币种":             "purchaseCurrency",
	"description":      "description",
	"备注":               "description",
	"说明":               "description",
}

var consumableRequiredHeaders = []string{"name", "category", "companyCode", "quantity", "unit", "keeper", "location", "safetyStock"}

type ParsedConsumableRow struct {
	RowNum             int
	ConsumableNo       string
	Name               string
	SpecModel          string
	Category           string
	CompanyCode        string
	Quantity           int
	Unit               string
	Keeper             string
	Location           string
	SafetyStock        int
	PurchasePriceCents *int64
	PurchaseCurrency   string
	Description        string
	Status             string
}

func ParseConsumableImportRows(rows [][]string) ([]ParsedConsumableRow, int, []string) {
	if len(rows) == 0 {
		return nil, 0, []string{"文件内容为空"}
	}
	resolved := make([]string, len(rows[0]))
	present := map[string]bool{}
	for i, h := range rows[0] {
		if k, ok := consumableHeaderMap[normalizeHeaderName(h)]; ok {
			resolved[i] = k
			present[k] = true
		}
	}
	var missing []string
	for _, req := range consumableRequiredHeaders {
		if !present[req] {
			missing = append(missing, req)
		}
	}
	if len(missing) > 0 {
		return nil, 0, []string{"缺少字段: " + strings.Join(missing, ", ")}
	}
	hasData := false
	for _, r := range rows[1:] {
		for _, c := range r {
			if strings.TrimSpace(c) != "" {
				hasData = true
				break
			}
		}
		if hasData {
			break
		}
	}
	if !hasData {
		return nil, 0, []string{"缺少数据行"}
	}

	var parsed []ParsedConsumableRow
	var errs []string
	totalDataRows := 0
	for idx, cells := range rows[1:] {
		nonEmpty := false
		for _, c := range cells {
			if strings.TrimSpace(c) != "" {
				nonEmpty = true
				break
			}
		}
		if !nonEmpty {
			continue
		}
		totalDataRows++
		rowNum := idx + 2
		rec := map[string]string{}
		for ci, key := range resolved {
			if key == "" || ci >= len(cells) {
				continue
			}
			rec[key] = strings.TrimSpace(cells[ci])
		}
		var rowMissing []string
		for _, req := range consumableRequiredHeaders {
			if rec[req] == "" {
				rowMissing = append(rowMissing, req)
			}
		}
		if len(rowMissing) > 0 {
			errs = append(errs, fmt.Sprintf("第 %d 行：缺少字段: %s", rowNum, strings.Join(rowMissing, ", ")))
			continue
		}
		compCode := strings.ToUpper(rec["companyCode"])
		if compCode == "" {
			errs = append(errs, fmt.Sprintf("第 %d 行：缺少字段: companyCode", rowNum))
			continue
		}
		qtyF, err := strconv.ParseFloat(rec["quantity"], 64)
		if err != nil || qtyF < 0 {
			errs = append(errs, fmt.Sprintf("第 %d 行：quantity 无效", rowNum))
			continue
		}
		safeF, err := strconv.ParseFloat(rec["safetyStock"], 64)
		if err != nil || safeF < 0 {
			errs = append(errs, fmt.Sprintf("第 %d 行：safetyStock 无效", rowNum))
			continue
		}
		var priceCents *int64
		if rec["purchasePrice"] != "" {
			priceCents = model.CoerceMoneyToCents(rec["purchasePrice"])
			if priceCents == nil {
				errs = append(errs, fmt.Sprintf("第 %d 行：采购价格无效: %s", rowNum, rec["purchasePrice"]))
				continue
			}
		}
		currency := "CNY"
		if rec["purchaseCurrency"] != "" {
			currency = strings.ToUpper(rec["purchaseCurrency"])
		}
		if len(currency) > 10 {
			errs = append(errs, fmt.Sprintf("第 %d 行：币种不合法: %s", rowNum, rec["purchaseCurrency"]))
			continue
		}
		statusInput := ""
		normSt := normalizeHeaderName(rec["status"])
		if normSt == "archived" || normSt == "归档" {
			statusInput = "archived"
		}
		parsed = append(parsed, ParsedConsumableRow{
			RowNum:             rowNum,
			ConsumableNo:       rec["consumableNo"],
			Name:               rec["name"],
			SpecModel:          rec["specModel"],
			Category:           rec["category"],
			CompanyCode:        compCode,
			Quantity:           int(qtyF),
			Unit:               rec["unit"],
			Keeper:             rec["keeper"],
			Location:           rec["location"],
			SafetyStock:        int(safeF),
			PurchasePriceCents: priceCents,
			PurchaseCurrency:   currency,
			Description:        rec["description"],
			Status:             statusInput,
		})
	}
	return parsed, totalDataRows, errs
}

func BuildAssetTemplateXlsx(lang string) ([]byte, error) {
	isZh := strings.ToLower(lang) == "zh"
	if isZh {
		return BuildWorkbookFromAoA("资产模板", [][]any{{
			"资产名称", "资产编号", "规格型号", "公司编码", "资产类别", "状态", "使用人", "存放位置",
			"购买日期", "过期时间", "采购价格", "采购币种", "备注",
		}})
	}
	return BuildWorkbookFromAoA("Assets", [][]any{{
		"name", "assetNo", "specModel", "companyCode", "category", "status", "owner", "location",
		"purchaseDate", "expiresAt", "purchasePrice", "purchaseCurrency", "note",
	}})
}

func BuildAssetsExportXlsx(items []model.Asset, lang string) ([]byte, error) {
	isZh := strings.ToLower(lang) == "zh"
	var headers []any
	if isZh {
		headers = []any{"资产名称", "资产编号", "规格型号", "公司编码", "资产类别", "状态", "使用人", "存放位置", "购买日期", "过期时间", "采购价格", "采购币种", "备注"}
	} else {
		headers = []any{"name", "assetNo", "specModel", "companyCode", "category", "status", "owner", "location", "purchaseDate", "expiresAt", "purchasePrice", "purchaseCurrency", "note"}
	}
	rows := make([][]any, 0, len(items)+1)
	rows = append(rows, headers)
	for _, a := range items {
		no := a.ID
		if a.AssetNo != nil && *a.AssetNo != "" {
			no = *a.AssetNo
		}
		spec := derefStr(a.SpecModel)
		comp := derefStr(a.CompanyCode)
		exp := derefStr(a.ExpiresAt)
		cur := derefStr(a.PurchaseCurrency)
		if cur == "" {
			cur = "CNY"
		}
		note := derefStr(a.Note)
		st := a.Status
		if isZh {
			if lbl, ok := model.AssetStatusLabels[a.Status]; ok {
				st = lbl[1]
			}
		}
		rows = append(rows, []any{
			a.Name, no, spec, comp, a.Category, st, a.Owner, a.Location,
			a.PurchaseDate, exp, model.FormatCentsToMoney(a.PurchasePriceCents), cur, note,
		})
	}
	sheet := "Assets"
	if isZh {
		sheet = "资产导出"
	}
	return BuildWorkbookFromAoA(sheet, rows)
}

func BuildConsumableTemplateXlsx(lang string) ([]byte, error) {
	isZh := strings.ToLower(lang) == "zh"
	if isZh {
		return BuildWorkbookFromAoA("耗材模板", [][]any{{
			"耗材名称", "耗材编号", "规格型号", "公司编码", "耗材类别", "数量", "单位", "保管人",
			"存放位置", "安全库存", "状态", "采购价格", "采购币种", "备注",
		}})
	}
	return BuildWorkbookFromAoA("Consumables", [][]any{{
		"name", "consumableNo", "specModel", "companyCode", "category", "quantity", "unit", "keeper",
		"location", "safetyStock", "status", "purchasePrice", "purchaseCurrency", "description",
	}})
}

func BuildConsumablesExportXlsx(items []model.Consumable, lang string) ([]byte, error) {
	isZh := strings.ToLower(lang) == "zh"
	var headers []any
	if isZh {
		headers = []any{"耗材名称", "耗材编号", "规格型号", "公司编码", "耗材类别", "数量", "单位", "保管人", "存放位置", "安全库存", "状态", "采购价格", "采购币种", "备注"}
	} else {
		headers = []any{"name", "consumableNo", "specModel", "companyCode", "category", "quantity", "unit", "keeper", "location", "safetyStock", "status", "purchasePrice", "purchaseCurrency", "description"}
	}
	rows := make([][]any, 0, len(items)+1)
	rows = append(rows, headers)
	for _, c := range items {
		no := c.ID
		if c.ConsumableNo != nil && *c.ConsumableNo != "" {
			no = *c.ConsumableNo
		}
		cur := derefStr(c.PurchaseCurrency)
		if cur == "" {
			cur = "CNY"
		}
		st := c.Status
		if isZh {
			if lbl, ok := model.ConsumableStatusLabels[c.Status]; ok {
				st = lbl[1]
			}
		}
		rows = append(rows, []any{
			c.Name, no, derefStr(c.SpecModel), derefStr(c.CompanyCode), c.Category,
			c.Quantity, c.Unit, c.Keeper, c.Location, c.SafetyStock, st,
			model.FormatCentsToMoney(c.PurchasePriceCents), cur, derefStr(c.Description),
		})
	}
	sheet := "Consumables"
	if isZh {
		sheet = "耗材导出"
	}
	return BuildWorkbookFromAoA(sheet, rows)
}

func BuildApprovalsExportXlsx(items []model.ApprovalRequest, lang string) ([]byte, error) {
	isZh := strings.ToLower(lang) == "zh"
	type fieldInfo struct {
		widget, labelZh, labelEn string
	}
	tplFields := map[string]fieldInfo{}
	for _, ap := range items {
		tpl := model.ExtractOperationTemplateMetadata(ap.Metadata)
		if tpl == nil {
			continue
		}
		if tpl.Snapshot != nil {
			for _, f := range tpl.Snapshot.Fields {
				if _, ok := tplFields[f.Key]; !ok {
					tplFields[f.Key] = fieldInfo{widget: f.Widget, labelZh: f.LabelZh, labelEn: f.LabelEn}
				}
			}
		}
		for k := range tpl.Values {
			if _, ok := tplFields[k]; !ok {
				tplFields[k] = fieldInfo{labelZh: k, labelEn: k}
			}
		}
	}
	tplKeys := make([]string, 0, len(tplFields))
	for k := range tplFields {
		tplKeys = append(tplKeys, k)
	}
	sort.Strings(tplKeys)

	var baseHeaders []string
	if isZh {
		baseHeaders = []string{"审批ID", "标题", "类型", "状态", "申请人", "审批人", "创建时间", "更新时间", "结果"}
	} else {
		baseHeaders = []string{"id", "title", "type", "status", "applicant", "approver", "createdAt", "updatedAt", "result"}
	}
	used := map[string]bool{}
	for _, h := range baseHeaders {
		used[h] = true
	}
	headerRow := make([]any, 0, len(baseHeaders)+len(tplKeys))
	for _, h := range baseHeaders {
		headerRow = append(headerRow, h)
	}
	for _, k := range tplKeys {
		info := tplFields[k]
		label := "operation_" + k
		if isZh {
			if strings.TrimSpace(info.labelZh) != "" {
				label = strings.TrimSpace(info.labelZh)
			} else {
				label = k
			}
		}
		if used[label] {
			label = fmt.Sprintf("%s (%s)", label, k)
		}
		suffix := 1
		for used[label] {
			label = fmt.Sprintf("%s (%d)", label, suffix)
			suffix++
		}
		used[label] = true
		headerRow = append(headerRow, label)
	}

	rows := make([][]any, 0, len(items)+1)
	rows = append(rows, headerRow)
	for _, ap := range items {
		applicant := ap.ApplicantID
		if ap.ApplicantName != nil && *ap.ApplicantName != "" {
			applicant = *ap.ApplicantName
		}
		approver := derefStr(ap.ApproverID)
		if ap.ApproverName != nil && *ap.ApproverName != "" {
			approver = *ap.ApproverName
		}
		row := []any{
			ap.ID, ap.Title, ap.Type, ap.Status, applicant, approver,
			ap.CreatedAt, ap.UpdatedAt, derefStr(ap.Result),
		}
		tpl := model.ExtractOperationTemplateMetadata(ap.Metadata)
		for _, k := range tplKeys {
			var v any
			if tpl != nil && tpl.Values != nil {
				v = tpl.Values[k]
			}
			row = append(row, formatTemplateVal(v))
		}
		rows = append(rows, row)
	}
	sheet := "Approvals"
	if isZh {
		sheet = "审批导出"
	}
	return BuildWorkbookFromAoA(sheet, rows)
}

func formatTemplateVal(v any) string {
	if v == nil {
		return ""
	}
	switch val := v.(type) {
	case string:
		return val
	case []string:
		return strings.Join(val, " | ")
	case []any:
		parts := make([]string, 0, len(val))
		for _, item := range val {
			parts = append(parts, fmt.Sprint(item))
		}
		return strings.Join(parts, " | ")
	default:
		return fmt.Sprint(val)
	}
}

func BuildInventoryExportXlsx(items []model.Asset, lang string) ([]byte, error) {
	isZh := strings.ToLower(lang) == "zh"
	var headers []any
	if isZh {
		headers = []any{"资产编号", "资产名称", "类别", "状态", "使用人", "存放位置", "购买日期"}
	} else {
		headers = []any{"assetNo", "name", "category", "status", "owner", "location", "purchaseDate"}
	}
	rows := make([][]any, 0, len(items)+1)
	rows = append(rows, headers)
	for _, a := range items {
		no := a.ID
		if a.AssetNo != nil && *a.AssetNo != "" {
			no = *a.AssetNo
		}
		rows = append(rows, []any{no, a.Name, a.Category, a.Status, a.Owner, a.Location, a.PurchaseDate})
	}
	sheet := "Inventory"
	if isZh {
		sheet = "盘点清单"
	}
	return BuildWorkbookFromAoA(sheet, rows)
}

func BuildAssetOperationsExportXlsx(items []repo.AssetOperationExportRow, lang string) ([]byte, error) {
	isZh := strings.ToLower(lang) == "zh"
	var headers []any
	if isZh {
		headers = []any{"操作ID", "类型", "状态", "资产ID", "资产编号", "资产名称", "类别", "资产状态", "公司", "使用人", "存放位置", "操作人", "说明", "创建时间"}
	} else {
		headers = []any{"Operation ID", "Type", "Status", "Asset ID", "Asset No", "Asset Name", "Category", "Asset Status", "Company", "Owner", "Location", "Actor", "Description", "Created At"}
	}
	rows := make([][]any, 0, len(items)+10)
	rows = append(rows, headers)
	statusCounts := map[string]int{}
	typeCounts := map[string]int{}
	for _, r := range items {
		rows = append(rows, []any{
			r.ID, r.Type, r.Status, r.AssetID, r.AssetNo, r.AssetName, r.AssetCategory,
			r.AssetStatus, r.CompanyCode, r.Owner, r.Location, r.Actor, r.Description, r.CreatedAt,
		})
		statusCounts[r.Status]++
		typeCounts[r.Type]++
	}
	rows = append(rows, []any{})
	if isZh {
		rows = append(rows, []any{"汇总"}, []any{"操作总数", len(items)})
	} else {
		rows = append(rows, []any{"Summary"}, []any{"Total Operations", len(items)})
	}
	for _, k := range sortedKeys(statusCounts) {
		prefix := "Status"
		if isZh {
			prefix = "状态"
		}
		rows = append(rows, []any{fmt.Sprintf("%s:%s", prefix, k), statusCounts[k]})
	}
	for _, k := range sortedKeys(typeCounts) {
		prefix := "Type"
		if isZh {
			prefix = "类型"
		}
		rows = append(rows, []any{fmt.Sprintf("%s:%s", prefix, k), typeCounts[k]})
	}
	sheet := "Asset Operations"
	if isZh {
		sheet = "资产操作"
	}
	return BuildWorkbookFromAoA(sheet, rows)
}

func BuildConsumableOperationsExportXlsx(res *repo.ConsumableOperationAuditResult, lang string) ([]byte, error) {
	isZh := strings.ToLower(lang) == "zh"
	var headers []any
	if isZh {
		headers = []any{"操作ID", "类型", "状态", "耗材", "类别", "保管人", "操作人", "数量变化", "预留变化", "说明", "创建时间"}
	} else {
		headers = []any{"Operation ID", "Type", "Status", "Consumable", "Category", "Keeper", "Actor", "Quantity Delta", "Reserved Delta", "Description", "Created At"}
	}
	rows := make([][]any, 0, len(res.Items)+10)
	rows = append(rows, headers)
	for _, r := range res.Items {
		rows = append(rows, []any{
			r.ID, r.Type, r.Status, r.ConsumableName, r.ConsumableCategory,
			derefStr(r.Keeper), r.Actor, r.QuantityDelta, r.ReservedDelta, r.Description, r.CreatedAt,
		})
	}
	rows = append(rows, []any{})
	if isZh {
		rows = append(rows,
			[]any{"汇总"},
			[]any{"操作总数", res.Summary.TotalOperations},
			[]any{"待处理操作", res.Summary.PendingOperations},
			[]any{"入库数量", res.Summary.InboundQuantity},
			[]any{"出库数量", res.Summary.OutboundQuantity},
			[]any{"净变化", res.Summary.NetQuantity},
		)
	} else {
		rows = append(rows,
			[]any{"Summary"},
			[]any{"Total Operations", res.Summary.TotalOperations},
			[]any{"Pending Operations", res.Summary.PendingOperations},
			[]any{"Inbound Quantity", res.Summary.InboundQuantity},
			[]any{"Outbound Quantity", res.Summary.OutboundQuantity},
			[]any{"Net Quantity", res.Summary.NetQuantity},
		)
	}
	sheet := "Consumable Operations"
	if isZh {
		sheet = "耗材操作"
	}
	return BuildWorkbookFromAoA(sheet, rows)
}

func derefStr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func sortedKeys(m map[string]int) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}
