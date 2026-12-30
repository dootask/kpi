package importer

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"io"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/transform"
)

type LotImportRow struct {
	RowNum           int     `json:"row_num"`
	LotNo            string  `json:"lot_no"`
	LotType          string  `json:"lot_type"`
	ItemCode         string  `json:"item_code"`
	ItemName         string  `json:"item_name"`
	Spec             string  `json:"spec"`
	SupplierName     string  `json:"supplier_name"`
	FactoryName      string  `json:"factory_name"`
	MfgDate          string  `json:"mfg_date"`
	UOM              string  `json:"uom"`
	Precision        int     `json:"precision"`
	Qty              float64 `json:"qty"`
	SourceSystem     string  `json:"source_system"`
	ExternalID       string  `json:"external_id"`
	SourceVersion    string  `json:"source_version"`
	DataQuality      string  `json:"data_quality"`
	IncompleteReason string  `json:"incomplete_reason"`
	Status           string  `json:"status"` // valid | duplicate | error
	Error            string  `json:"error,omitempty"`
}

type ImportPreviewResult struct {
	TotalRows    int            `json:"total_rows"`
	ValidCount   int            `json:"valid_count"`
	DupCount     int            `json:"duplicate_count"`
	ErrorCount   int            `json:"error_count"`
	Rows         []LotImportRow `json:"rows"`
	ErrorCSVText string         `json:"error_csv_text,omitempty"`
}

func decodeText(raw []byte) string {
	raw = bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF})
	if utf8.Valid(raw) {
		return string(raw)
	}
	decoded, err := io.ReadAll(transform.NewReader(bytes.NewReader(raw), simplifiedchinese.GBK.NewDecoder()))
	if err == nil && utf8.Valid(decoded) {
		return string(decoded)
	}
	return string(raw)
}

func ParseLotsCSV(raw []byte) (*ImportPreviewResult, error) {
	text := decodeText(raw)
	r := csv.NewReader(strings.NewReader(text))
	r.FieldsPerRecord = -1
	r.TrimLeadingSpace = true

	records, err := r.ReadAll()
	if err != nil {
		return nil, fmt.Errorf("CSV 解析失败: %w", err)
	}
	if len(records) < 2 {
		return nil, fmt.Errorf("CSV 至少需要表头与一行数据")
	}

	colIdx := map[string]int{}
	for i, h := range records[0] {
		k := strings.ToLower(strings.TrimSpace(strings.TrimPrefix(h, "\uFEFF")))
		switch k {
		case "lot_no", "批次号", "批号":
			colIdx["lot_no"] = i
		case "lot_type", "批次类型", "类型":
			colIdx["lot_type"] = i
		case "item_code", "物料编码":
			colIdx["item_code"] = i
		case "item_name", "物料名称":
			colIdx["item_name"] = i
		case "spec", "规格", "规格型号":
			colIdx["spec"] = i
		case "supplier_name", "supplier", "供应商", "外协厂":
			colIdx["supplier_name"] = i
		case "factory_name", "factory", "工厂":
			colIdx["factory_name"] = i
		case "mfg_date", "制造日期", "生产日期":
			colIdx["mfg_date"] = i
		case "uom", "单位":
			colIdx["uom"] = i
		case "precision", "精度":
			colIdx["precision"] = i
		case "qty", "quantity", "数量":
			colIdx["qty"] = i
		case "source_system", "来源系统":
			colIdx["source_system"] = i
		case "external_id", "外部单号", "来源单号":
			colIdx["external_id"] = i
		case "source_version", "来源版本", "版本":
			colIdx["source_version"] = i
		case "incomplete_reason", "不完整原因":
			colIdx["incomplete_reason"] = i
		}
	}

	getCol := func(rec []string, name string) string {
		idx, ok := colIdx[name]
		if !ok || idx < 0 || idx >= len(rec) {
			return ""
		}
		return strings.TrimSpace(rec[idx])
	}

	res := &ImportPreviewResult{
		Rows: make([]LotImportRow, 0, len(records)-1),
	}
	seenLots := map[string]bool{}
	seenSources := map[string]bool{}

	var errBuf bytes.Buffer
	errBuf.Write([]byte{0xEF, 0xBB, 0xBF})
	errWriter := csv.NewWriter(&errBuf)
	_ = errWriter.Write([]string{"行号", "批次号", "物料编码", "数量", "错误原因"})

	for i := 1; i < len(records); i++ {
		rec := records[i]
		// Skip completely blank lines
		allEmpty := true
		for _, cell := range rec {
			if strings.TrimSpace(cell) != "" {
				allEmpty = false
				break
			}
		}
		if allEmpty {
			continue
		}

		res.TotalRows++
		row := LotImportRow{
			RowNum:           i + 1,
			LotNo:            getCol(rec, "lot_no"),
			LotType:          strings.ToLower(getCol(rec, "lot_type")),
			ItemCode:         getCol(rec, "item_code"),
			ItemName:         getCol(rec, "item_name"),
			Spec:             getCol(rec, "spec"),
			SupplierName:     getCol(rec, "supplier_name"),
			FactoryName:      getCol(rec, "factory_name"),
			MfgDate:          getCol(rec, "mfg_date"),
			UOM:              getCol(rec, "uom"),
			SourceSystem:     strings.ToLower(getCol(rec, "source_system")),
			ExternalID:       getCol(rec, "external_id"),
			SourceVersion:    getCol(rec, "source_version"),
			IncompleteReason: getCol(rec, "incomplete_reason"),
			DataQuality:      "complete",
		}
		if row.LotType == "" {
			row.LotType = "incoming"
		}
		if row.FactoryName == "" {
			row.FactoryName = "深圳一厂"
		}
		if row.SourceSystem == "" {
			row.SourceSystem = "csv"
		}
		if row.SourceVersion == "" {
			row.SourceVersion = "1"
		}
		if row.IncompleteReason != "" {
			row.DataQuality = "incomplete"
		}

		precStr := getCol(rec, "precision")
		if precStr != "" {
			if p, err := strconv.Atoi(precStr); err == nil && p >= 0 && p <= 4 {
				row.Precision = p
			}
		} else {
			row.Precision = 2
		}

		qtyStr := getCol(rec, "qty")
		var errs []string
		if row.LotNo == "" {
			errs = append(errs, "批次号不能为空")
		}
		if row.ItemCode == "" {
			errs = append(errs, "物料编码不能为空")
		}
		if row.ItemName == "" {
			errs = append(errs, "物料名称不能为空")
		}
		if row.UOM == "" {
			errs = append(errs, "单位不能为空")
		}
		qty, err := strconv.ParseFloat(qtyStr, 64)
		if err != nil || qty <= 0 {
			errs = append(errs, "数量必须为大于 0 的数值")
		} else {
			row.Qty = qty
		}
		switch row.LotType {
		case "incoming", "subcontract", "wip", "finished", "rework", "split", "merged":
		default:
			errs = append(errs, "不支持的批次类型: "+row.LotType)
		}

		if len(errs) > 0 {
			row.Status = "error"
			row.Error = strings.Join(errs, "；")
			res.ErrorCount++
			_ = errWriter.Write([]string{strconv.Itoa(row.RowNum), row.LotNo, row.ItemCode, qtyStr, row.Error})
		} else {
			srcKey := ""
			if row.ExternalID != "" {
				srcKey = row.SourceSystem + "|" + row.ExternalID + "|" + row.SourceVersion
			}
			if seenLots[row.LotNo] || (srcKey != "" && seenSources[srcKey]) {
				row.Status = "duplicate"
				row.Error = "CSV 内部存在重复批次号或重复来源键"
				res.DupCount++
			} else {
				seenLots[row.LotNo] = true
				if srcKey != "" {
					seenSources[srcKey] = true
				}
				row.Status = "valid"
				res.ValidCount++
			}
		}
		res.Rows = append(res.Rows, row)
	}

	errWriter.Flush()
	if res.ErrorCount > 0 {
		res.ErrorCSVText = errBuf.String()
	}
	return res, nil
}
