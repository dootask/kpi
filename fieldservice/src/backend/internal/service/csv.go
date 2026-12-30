package service

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/fieldservice/internal/auth"
)

// sanitizeCSVCell mitigates spreadsheet formula injection (=, +, -, @, tab, CR).
func sanitizeCSVCell(s string) string {
	trimmed := strings.TrimLeft(s, " ")
	if trimmed == "" {
		return s
	}
	switch trimmed[0] {
	case '=', '+', '-', '@', '\t', '\r':
		return "'" + s
	}
	return s
}

func formatInTimezone(isoUTC, tzName string) string {
	if strings.TrimSpace(isoUTC) == "" {
		return ""
	}
	t, err := time.Parse(time.RFC3339, isoUTC)
	if err != nil {
		return isoUTC
	}
	loc, err := time.LoadLocation(tzName)
	if err != nil {
		loc = time.UTC
	}
	return t.In(loc).Format("2006-01-02 15:04:05 MST (-07:00)")
}

// ExportOrdersCSV exports currently filtered orders with UTF-8 BOM, project timezone timestamps,
// and CSV formula injection protection.
func (s *Service) ExportOrdersCSV(ctx context.Context, user *auth.User, f OrderFilter) ([]byte, error) {
	f.Page = 1
	f.PageSize = 500
	list, err := s.ListOrders(ctx, user, f)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	// UTF-8 BOM for Excel compatibility
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	w := csv.NewWriter(&buf)

	headers := []string{
		"工单编号", "标题", "客户名称", "联系人", "站点", "设备编码", "服务类型",
		"优先级", "状态", "主执行技师", "SLA(小时)", "项目时区", "创建时间(含时区)", "SLA截止(含时区)", "到场时间(含时区)", "签到可信度",
	}
	_ = w.Write(headers)

	for _, o := range list.Items {
		techName := ""
		arrAt := ""
		trust := ""
		if o.PrimaryTask != nil {
			techName = o.PrimaryTask.PrimaryTechName
			arrAt = formatInTimezone(o.PrimaryTask.ArrivalAt, o.Timezone)
			trust = o.PrimaryTask.CheckinTrust
		}
		row := []string{
			sanitizeCSVCell(o.OrderNo),
			sanitizeCSVCell(o.Title),
			sanitizeCSVCell(o.CustomerName),
			sanitizeCSVCell(o.CustomerContact),
			sanitizeCSVCell(o.SiteName),
			sanitizeCSVCell(o.EquipmentCode),
			sanitizeCSVCell(o.ServiceType),
			sanitizeCSVCell(o.Priority),
			sanitizeCSVCell(o.Status),
			sanitizeCSVCell(techName),
			fmt.Sprintf("%.1f", o.SLAHours),
			sanitizeCSVCell(o.Timezone),
			sanitizeCSVCell(formatInTimezone(o.CreatedAt, o.Timezone)),
			sanitizeCSVCell(formatInTimezone(o.SLADueAt, o.Timezone)),
			sanitizeCSVCell(arrAt),
			sanitizeCSVCell(trust),
		}
		_ = w.Write(row)
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

type CSVImportRowPreview struct {
	RowNumber     int     `json:"rowNumber"`
	SourceKey     string  `json:"sourceKey"`
	Title         string  `json:"title"`
	CustomerName  string  `json:"customerName"`
	SiteName      string  `json:"siteName"`
	EquipmentCode string  `json:"equipmentCode"`
	ServiceType   string  `json:"serviceType"`
	SLAHours      float64 `json:"slaHours"`
	Status        string  `json:"status"` // valid | duplicate | error | imported
	Error         string  `json:"error,omitempty"`
	OrderNo       string  `json:"orderNo,omitempty"`
}

type CSVImportResult struct {
	DryRun       bool                  `json:"dryRun"`
	TotalRows    int                   `json:"totalRows"`
	ValidRows    int                   `json:"validRows"`
	DuplicateCnt int                   `json:"duplicateCount"`
	ErrorCnt     int                   `json:"errorCount"`
	ImportedCnt  int                   `json:"importedCount"`
	Rows         []CSVImportRowPreview `json:"rows"`
}

// ImportOrdersCSV supports UTF-8 BOM CSV with preview (dryRun=true), error rows, and source_key dedup.
// Expected columns: source_key, title, customer_name, customer_contact, site_name, equipment_code, service_type, priority, sla_hours, timezone
func (s *Service) ImportOrdersCSV(ctx context.Context, user *auth.User, rawCSV []byte, dryRun bool) (*CSVImportResult, error) {
	// Strip UTF-8 BOM if present
	rawCSV = bytes.TrimPrefix(rawCSV, []byte{0xEF, 0xBB, 0xBF})
	r := csv.NewReader(bytes.NewReader(rawCSV))
	r.FieldsPerRecord = -1

	header, err := r.Read()
	if err == io.EOF {
		return nil, fmt.Errorf("%w: empty CSV", ErrValidation)
	}
	if err != nil {
		return nil, fmt.Errorf("%w: invalid CSV header: %v", ErrValidation, err)
	}

	colIdx := map[string]int{}
	for i, h := range header {
		colIdx[strings.ToLower(strings.TrimSpace(h))] = i
	}
	getCol := func(rec []string, names ...string) string {
		for _, n := range names {
			if idx, ok := colIdx[strings.ToLower(n)]; ok && idx < len(rec) {
				return strings.TrimSpace(rec[idx])
			}
		}
		return ""
	}

	res := &CSVImportResult{DryRun: dryRun, Rows: []CSVImportRowPreview{}}
	seenSource := map[string]bool{}
	rowNum := 1
	for {
		rec, err := r.Read()
		if err == io.EOF {
			break
		}
		rowNum++
		if err != nil {
			res.TotalRows++
			res.ErrorCnt++
			res.Rows = append(res.Rows, CSVImportRowPreview{RowNumber: rowNum, Status: "error", Error: err.Error()})
			continue
		}
		if len(rec) == 0 || (len(rec) == 1 && strings.TrimSpace(rec[0]) == "") {
			continue
		}
		res.TotalRows++

		sourceKey := getCol(rec, "source_key", "sourcekey", "来源键")
		title := getCol(rec, "title", "标题")
		customer := getCol(rec, "customer_name", "customer", "客户名称", "客户")
		contact := getCol(rec, "customer_contact", "contact", "联系人")
		site := getCol(rec, "site_name", "site", "站点")
		eq := getCol(rec, "equipment_code", "equipment", "设备编码", "设备")
		svcType := getCol(rec, "service_type", "type", "服务类型")
		if svcType == "" {
			svcType = "repair"
		}
		priority := getCol(rec, "priority", "优先级")
		if priority == "" {
			priority = "normal"
		}
		tz := getCol(rec, "timezone", "时区")
		if tz == "" {
			tz = s.cfg.DefaultTimezone
		}
		slaHours := 4.0
		if rawSLA := getCol(rec, "sla_hours", "sla", "sla(小时)"); rawSLA != "" {
			if v, pErr := strconv.ParseFloat(rawSLA, 64); pErr == nil && v > 0 {
				slaHours = v
			}
		}

		preview := CSVImportRowPreview{
			RowNumber:     rowNum,
			SourceKey:     sourceKey,
			Title:         title,
			CustomerName:  customer,
			SiteName:      site,
			EquipmentCode: eq,
			ServiceType:   svcType,
			SLAHours:      slaHours,
		}

		if title == "" || customer == "" || site == "" || eq == "" {
			preview.Status = "error"
			preview.Error = "缺少必填字段（标题/客户/站点/设备编码）"
			res.ErrorCnt++
			res.Rows = append(res.Rows, preview)
			continue
		}
		if svcType != "install" && svcType != "inspect" && svcType != "repair" && svcType != "followup" {
			preview.Status = "error"
			preview.Error = "服务类型必须为 install/inspect/repair/followup"
			res.ErrorCnt++
			res.Rows = append(res.Rows, preview)
			continue
		}

		if sourceKey != "" {
			if seenSource[sourceKey] {
				preview.Status = "duplicate"
				preview.Error = "CSV 内部来源键重复"
				res.DuplicateCnt++
				res.Rows = append(res.Rows, preview)
				continue
			}
			var existingNo string
			if err := s.db.QueryRowContext(ctx, `SELECT order_no FROM service_orders WHERE source_key = ?`, sourceKey).Scan(&existingNo); err == nil && existingNo != "" {
				preview.Status = "duplicate"
				preview.OrderNo = existingNo
				preview.Error = "来源键已存在（已去重）"
				res.DuplicateCnt++
				res.Rows = append(res.Rows, preview)
				continue
			}
			seenSource[sourceKey] = true
		}

		res.ValidRows++
		if dryRun {
			preview.Status = "valid"
			res.Rows = append(res.Rows, preview)
			continue
		}

		detail, cErr := s.CreateOrder(ctx, user, CreateOrderInput{
			SourceKey:       sourceKey,
			Title:           title,
			CustomerName:    customer,
			CustomerContact: contact,
			SiteName:        site,
			EquipmentCode:   eq,
			ServiceType:     svcType,
			Priority:        priority,
			SLAHours:        slaHours,
			Timezone:        tz,
		})
		if cErr != nil {
			preview.Status = "error"
			preview.Error = cErr.Error()
			res.ErrorCnt++
		} else {
			preview.Status = "imported"
			preview.OrderNo = detail.Order.OrderNo
			res.ImportedCnt++
		}
		res.Rows = append(res.Rows, preview)
	}
	return res, nil
}
