package importer

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"io"
	"strings"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/transform"
)

type RowResult struct {
	RowNo   int               `json:"row_no"`
	Action  string            `json:"action"` // create | update | error
	Key     string            `json:"key"`
	Fields  map[string]string `json:"fields"`
	Error   string            `json:"error,omitempty"`
}

type PreviewResult struct {
	TargetType   string      `json:"target_type"`
	Filename     string      `json:"filename"`
	Headers      []string    `json:"headers"`
	TotalRows    int         `json:"total_rows"`
	ValidRows    int         `json:"valid_rows"`
	ErrorRows    int         `json:"error_rows"`
	FormulaFixed int         `json:"formula_fixed"`
	Rows         []RowResult `json:"rows"`
}

// SanitizeCell neutralizes spreadsheet formula injection (=, +, -, @, \t, \r) while preserving long numeric identifiers.
func SanitizeCell(raw string) (string, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", false
	}
	// If already prefixed with a single leading apostrophe, leave intact
	if strings.HasPrefix(s, "'") && len(s) > 1 {
		return s, false
	}
	first := s[0]
	if first == '=' || first == '@' || first == '\t' || first == '\r' {
		return "'" + s, true
	}
	// Allow valid negative/positive numbers like -12.50 or +86-21-5888 for phone/numbers; block formula-like expressions
	if (first == '+' || first == '-') && len(s) > 1 {
		lower := strings.ToLower(s)
		if strings.Contains(lower, "cmd") || strings.Contains(lower, "(") || strings.Contains(lower, "hyperlink") {
			return "'" + s, true
		}
	}
	return s, false
}

// PreserveLongIdentifier ensures HS codes, SKUs, tax IDs, and order numbers are kept as exact text with leading zeros.
func PreserveLongIdentifier(raw string) string {
	s := strings.TrimSpace(raw)
	s = strings.TrimPrefix(s, "'")
	return s
}

func decodeText(data []byte) string {
	// Strip UTF-8 BOM if present
	data = bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})
	if utf8.Valid(data) {
		return string(data)
	}
	reader := transform.NewReader(bytes.NewReader(data), simplifiedchinese.GB18030.NewDecoder())
	decoded, err := io.ReadAll(reader)
	if err != nil {
		return string(data)
	}
	return string(decoded)
}

// ParseTable reads CSV or XLSX bytes into raw string rows without converting long codes into scientific notation.
func ParseTable(filename string, data []byte) ([][]string, error) {
	lower := strings.ToLower(strings.TrimSpace(filename))
	if strings.HasSuffix(lower, ".xlsx") || (len(data) >= 4 && data[0] == 'P' && data[1] == 'K' && data[2] == 0x03 && data[3] == 0x04) {
		f, err := excelize.OpenReader(bytes.NewReader(data))
		if err != nil {
			return nil, fmt.Errorf("open xlsx: %w", err)
		}
		defer f.Close()
		sheets := f.GetSheetList()
		if len(sheets) == 0 {
			return nil, fmt.Errorf("xlsx workbook has no sheets")
		}
		// Read using RawCellValue=false so text formatted cells & string HS codes keep exact leading zeros!
		rows, err := f.GetRows(sheets[0])
		if err != nil {
			return nil, fmt.Errorf("read xlsx rows: %w", err)
		}
		return rows, nil
	}

	text := decodeText(data)
	r := csv.NewReader(strings.NewReader(text))
	r.FieldsPerRecord = -1
	r.LazyQuotes = true
	rows, err := r.ReadAll()
	if err != nil {
		return nil, fmt.Errorf("parse csv: %w", err)
	}
	return rows, nil
}

func normalizeHeader(h string) string {
	s := strings.ToLower(strings.TrimSpace(h))
	s = strings.ReplaceAll(s, " ", "_")
	s = strings.ReplaceAll(s, "-", "_")
	aliases := map[string]string{
		"商品编码":   "sku",
		"货号":     "sku",
		"英文名称":   "name_en",
		"英文品名":   "name_en",
		"中文名称":   "name_zh",
		"中文品名":   "name_zh",
		"海关编码":   "hs_code",
		"hs":     "hs_code",
		"hscode": "hs_code",
		"原产地":    "origin_country",
		"单位":     "unit",
		"币种":     "default_currency",
		"单价":     "default_unit_price",
		"内部成本":   "internal_cost",
		"净重":     "unit_net_weight_kg",
		"毛重":     "unit_gross_weight_kg",
		"代码":     "code",
		"类型":     "party_type",
		"英文地址":   "address_en",
		"中文地址":   "address_zh",
		"国家":     "country_name",
		"国家代码":   "country_code",
		"联系人":    "contact_name",
		"电话":     "phone",
		"邮箱":     "email",
		"税号":     "tax_id",
		"银行信息":   "bank_info",
	}
	if mapped, ok := aliases[s]; ok {
		return mapped
	}
	return s
}

func PreviewImport(targetType, filename string, data []byte) (*PreviewResult, error) {
	rawRows, err := ParseTable(filename, data)
	if err != nil {
		return nil, err
	}
	if len(rawRows) < 2 {
		return nil, fmt.Errorf("file must contain a header row and at least one data row")
	}
	if len(rawRows) > 10001 {
		return nil, fmt.Errorf("file exceeds 10,000 row limit; please split into smaller batches")
	}

	headers := make([]string, len(rawRows[0]))
	for i, h := range rawRows[0] {
		headers[i] = normalizeHeader(h)
	}

	res := &PreviewResult{
		TargetType: targetType,
		Filename:   filename,
		Headers:    headers,
		Rows:       make([]RowResult, 0, len(rawRows)-1),
	}

	for idx := 1; idx < len(rawRows); idx++ {
		rawRow := rawRows[idx]
		allEmpty := true
		fields := make(map[string]string, len(headers))
		for c, h := range headers {
			if h == "" {
				continue
			}
			val := ""
			if c < len(rawRow) {
				val = rawRow[c]
			}
			if strings.TrimSpace(val) != "" {
				allEmpty = false
			}
			clean, fixed := SanitizeCell(val)
			if fixed {
				res.FormulaFixed++
			}
			if h == "hs_code" || h == "sku" || h == "code" || h == "tax_id" || h == "order_no" {
				clean = PreserveLongIdentifier(clean)
			}
			fields[h] = clean
		}
		if allEmpty {
			continue
		}
		res.TotalRows++

		rowRes := RowResult{
			RowNo:  idx + 1,
			Action: "create",
			Fields: fields,
		}

		switch targetType {
		case "goods":
			sku := strings.TrimSpace(fields["sku"])
			nameEN := strings.TrimSpace(fields["name_en"])
			rowRes.Key = sku
			if sku == "" {
				rowRes.Action = "error"
				rowRes.Error = "missing required sku"
			} else if nameEN == "" {
				rowRes.Action = "error"
				rowRes.Error = "missing required name_en"
			} else if strings.ContainsAny(strings.ToUpper(fields["hs_code"]), "E+") && strings.Contains(fields["hs_code"], ".") {
				rowRes.Action = "error"
				rowRes.Error = "hs_code appears corrupted by scientific notation; format column as Text"
			}
		case "parties":
			code := strings.TrimSpace(fields["code"])
			nameEN := strings.TrimSpace(fields["name_en"])
			pType := strings.ToLower(strings.TrimSpace(fields["party_type"]))
			if pType == "" {
				pType = "consignee"
				fields["party_type"] = pType
			}
			rowRes.Key = code
			if code == "" {
				rowRes.Action = "error"
				rowRes.Error = "missing required code"
			} else if nameEN == "" {
				rowRes.Action = "error"
				rowRes.Error = "missing required name_en"
			} else if pType != "shipper" && pType != "consignee" && pType != "notify" && pType != "forwarder" {
				rowRes.Action = "error"
				rowRes.Error = "invalid party_type (expected shipper|consignee|notify|forwarder)"
			}
		default:
			return nil, fmt.Errorf("unsupported import target_type: %s", targetType)
		}

		if rowRes.Action == "error" {
			res.ErrorRows++
		} else {
			res.ValidRows++
		}
		res.Rows = append(res.Rows, rowRes)
	}

	return res, nil
}
