package importer

import (
	"bytes"
	"encoding/base64"
	"encoding/csv"
	"fmt"
	"io"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/dootask/qms/internal/exporter"
	"github.com/dootask/qms/internal/model"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/transform"
)

type ImportRow struct {
	RowNo             int    `json:"row_no"`
	ExternalSourceKey string `json:"external_source_key"`
	Title             string `json:"title"`
	Severity          string `json:"severity"`
	SourceType        string `json:"source_type"`
	ProductCode       string `json:"product_code"`
	ProductName       string `json:"product_name"`
	LotNo             string `json:"lot_no"`
	FactoryName       string `json:"factory_name"`
	LocationFound     string `json:"location_found"`
	SupplierName      string `json:"supplier_name"`
	DefectQty         int    `json:"defect_qty"`
	Unit              string `json:"unit"`
	OwnerName         string `json:"owner_name"`
	DueDate           string `json:"due_date"`
	Description       string `json:"description"`
}

type RowError struct {
	RowNo   int      `json:"row_no"`
	Reason  string   `json:"reason"`
	RawCols []string `json:"raw_cols"`
}

type PreviewResult struct {
	TotalRows      int         `json:"total_rows"`
	ValidRows      []ImportRow `json:"valid_rows"`
	ErrorRows      []RowError  `json:"error_rows"`
	DuplicateKeys  []string    `json:"duplicate_keys"`
	ErrorCSVBase64 string      `json:"error_csv_base64,omitempty"`
}

func decodeCSVBytes(raw []byte) string {
	// Strip UTF-8 BOM if present
	raw = bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF})
	if utf8.Valid(raw) {
		return string(raw)
	}
	decoded, err := io.ReadAll(transform.NewReader(bytes.NewReader(raw), simplifiedchinese.GB18030.NewDecoder()))
	if err == nil && utf8.Valid(decoded) {
		return string(decoded)
	}
	return string(raw)
}

func normalizeHeader(h string) string {
	h = strings.ToLower(strings.TrimSpace(strings.TrimPrefix(h, "\uFEFF")))
	switch h {
	case "source_key", "external_source_key", "来源键", "外部单号":
		return "external_source_key"
	case "title", "标题", "问题描述":
		return "title"
	case "severity", "严重度", "等级":
		return "severity"
	case "source_type", "source", "来源", "问题来源":
		return "source_type"
	case "product_code", "产品编码", "料号":
		return "product_code"
	case "product_name", "产品名称":
		return "product_name"
	case "lot_no", "批次", "批次号":
		return "lot_no"
	case "factory_name", "factory", "工厂":
		return "factory_name"
	case "location_found", "location", "发现地点", "工位":
		return "location_found"
	case "supplier_name", "supplier", "供应商":
		return "supplier_name"
	case "defect_qty", "qty", "数量", "不良数量":
		return "defect_qty"
	case "unit", "单位":
		return "unit"
	case "owner_name", "owner", "责任人":
		return "owner_name"
	case "due_date", "截止日期", "capa截止日":
		return "due_date"
	case "description", "详情", "备注":
		return "description"
	default:
		return h
	}
}

func ParsePreview(raw []byte, existingKeys map[string]bool) (*PreviewResult, error) {
	text := decodeCSVBytes(raw)
	r := csv.NewReader(strings.NewReader(text))
	r.FieldsPerRecord = -1
	r.LazyQuotes = true

	records, err := r.ReadAll()
	if err != nil {
		return nil, fmt.Errorf("parse csv: %w", err)
	}
	if len(records) < 2 {
		return nil, fmt.Errorf("csv requires a header row and at least one data row")
	}

	colIndex := make(map[string]int)
	rawHeader := records[0]
	for idx, h := range rawHeader {
		colIndex[normalizeHeader(h)] = idx
	}

	get := func(rec []string, key string) string {
		idx, ok := colIndex[key]
		if !ok || idx >= len(rec) {
			return ""
		}
		return strings.TrimSpace(rec[idx])
	}

	res := &PreviewResult{
		TotalRows:     len(records) - 1,
		ValidRows:     []ImportRow{},
		ErrorRows:     []RowError{},
		DuplicateKeys: []string{},
	}
	seenInFile := make(map[string]bool)

	for i := 1; i < len(records); i++ {
		rec := records[i]
		rowNo := i + 1
		// Skip completely empty rows
		allEmpty := true
		for _, c := range rec {
			if strings.TrimSpace(c) != "" {
				allEmpty = false
				break
			}
		}
		if allEmpty {
			res.TotalRows--
			continue
		}

		var errs []string
		title := get(rec, "title")
		if title == "" {
			errs = append(errs, "缺少标题(title)")
		}
		sev := strings.ToUpper(get(rec, "severity"))
		if sev == "" {
			sev = model.SeverityS3
		}
		if !model.ValidSeverity(sev) {
			errs = append(errs, fmt.Sprintf("严重度无效(%s)，仅支持 S1/S2/S3/S4", sev))
		}
		src := strings.ToLower(get(rec, "source_type"))
		if src == "" {
			src = model.SourceManual
		}
		if !model.ValidSourceType(src) {
			errs = append(errs, fmt.Sprintf("来源类型无效(%s)", src))
		}

		qty := 0
		if qStr := get(rec, "defect_qty"); qStr != "" {
			parsed, convErr := strconv.Atoi(qStr)
			if convErr != nil || parsed < 0 {
				errs = append(errs, fmt.Sprintf("不良数量须为非负整数(%s)", qStr))
			} else {
				qty = parsed
			}
		}

		dueDate := get(rec, "due_date")
		if dueDate != "" && len(dueDate) != 10 {
			errs = append(errs, fmt.Sprintf("截止日期格式应为 YYYY-MM-DD(%s)", dueDate))
		}

		srcKey := get(rec, "external_source_key")
		if srcKey != "" {
			if existingKeys[srcKey] {
				res.DuplicateKeys = append(res.DuplicateKeys, srcKey)
				errs = append(errs, fmt.Sprintf("来源键已存在(%s)，跳过重复导入", srcKey))
			} else if seenInFile[srcKey] {
				res.DuplicateKeys = append(res.DuplicateKeys, srcKey)
				errs = append(errs, fmt.Sprintf("文件内来源键重复(%s)", srcKey))
			}
			seenInFile[srcKey] = true
		}

		if len(errs) > 0 {
			res.ErrorRows = append(res.ErrorRows, RowError{
				RowNo:   rowNo,
				Reason:  strings.Join(errs, "; "),
				RawCols: rec,
			})
			continue
		}

		unit := get(rec, "unit")
		if unit == "" {
			unit = "件"
		}
		res.ValidRows = append(res.ValidRows, ImportRow{
			RowNo:             rowNo,
			ExternalSourceKey: srcKey,
			Title:             title,
			Severity:          sev,
			SourceType:        src,
			ProductCode:       get(rec, "product_code"),
			ProductName:       get(rec, "product_name"),
			LotNo:             get(rec, "lot_no"),
			FactoryName:       get(rec, "factory_name"),
			LocationFound:     get(rec, "location_found"),
			SupplierName:      get(rec, "supplier_name"),
			DefectQty:         qty,
			Unit:              unit,
			OwnerName:         get(rec, "owner_name"),
			DueDate:           dueDate,
			Description:       get(rec, "description"),
		})
	}

	if len(res.ErrorRows) > 0 {
		var buf bytes.Buffer
		buf.Write([]byte{0xEF, 0xBB, 0xBF})
		w := csv.NewWriter(&buf)
		hdr := append([]string{"行号", "错误原因"}, rawHeader...)
		safeHdr := make([]string, len(hdr))
		for i, c := range hdr {
			safeHdr[i] = exporter.SanitizeCSVCell(c)
		}
		_ = w.Write(safeHdr)
		for _, er := range res.ErrorRows {
			row := append([]string{strconv.Itoa(er.RowNo), er.Reason}, er.RawCols...)
			safeRow := make([]string, len(row))
			for i, c := range row {
				safeRow[i] = exporter.SanitizeCSVCell(c)
			}
			_ = w.Write(safeRow)
		}
		w.Flush()
		res.ErrorCSVBase64 = base64.StdEncoding.EncodeToString(buf.Bytes())
	}

	return res, nil
}
