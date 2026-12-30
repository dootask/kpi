package exporter

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"strings"
	"time"

	"github.com/dootask/qms/internal/model"
)

// SanitizeCSVCell defends against spreadsheet formula injection (=, +, -, @, tab, CR).
func SanitizeCSVCell(s string) string {
	if s == "" {
		return ""
	}
	trimmed := strings.TrimLeft(s, " ")
	if len(trimmed) > 0 {
		switch trimmed[0] {
		case '=', '+', '-', '@', '\t', '\r':
			return "'" + s
		}
	}
	return s
}

func writeSafeRow(w *csv.Writer, cols []string) error {
	safe := make([]string, len(cols))
	for i, c := range cols {
		safe[i] = SanitizeCSVCell(c)
	}
	return w.Write(safe)
}

type ExportMeta struct {
	Timezone     string
	FilterCaliber string
	ExportedBy   string
}

func ExportCAPACSV(cases []model.QCase, actionsByCase map[string][]model.CAPAAction, meta ExportMeta) ([]byte, error) {
	var buf bytes.Buffer
	// UTF-8 BOM for Excel compatibility
	buf.Write([]byte{0xEF, 0xBB, 0xBF})

	w := csv.NewWriter(&buf)
	tz := meta.Timezone
	if tz == "" {
		tz = "UTC"
	}
	nowStr := time.Now().UTC().Format(time.RFC3339)

	// Metadata header lines (per PRD §0: export includes statistical caliber & timezone)
	_ = writeSafeRow(w, []string{"# QMS CAPA Export", "Timezone: " + tz, "ExportedAt(UTC): " + nowStr, "Caliber: " + meta.FilterCaliber, "Operator: " + meta.ExportedBy})
	_ = writeSafeRow(w, []string{
		"问题单号", "标题", "状态", "严重度", "来源", "工厂", "产品编码", "批次号", "供应商",
		"责任人", "CAPA截止日", "SLA升级", "行动编号", "行动类型", "行动标题", "前置依赖",
		"行动状态", "行动责任人", "行动截止日", "完成时间", "完成说明",
	})

	for _, c := range cases {
		acts := actionsByCase[c.ID]
		slaFlag := "否"
		if c.SLAEscalated {
			slaFlag = fmt.Sprintf("是(L%d)", c.SLAEscalationLevel)
		}
		if len(acts) == 0 {
			if err := writeSafeRow(w, []string{
				c.CaseNo, c.Title, c.Status, c.Severity, c.SourceType, c.FactoryName, c.ProductCode, c.LotNo, c.SupplierName,
				c.OwnerName, c.DueDate, slaFlag, "", "", "", "", "", "", "", "", "",
			}); err != nil {
				return nil, err
			}
			continue
		}
		for _, a := range acts {
			if err := writeSafeRow(w, []string{
				c.CaseNo, c.Title, c.Status, c.Severity, c.SourceType, c.FactoryName, c.ProductCode, c.LotNo, c.SupplierName,
				c.OwnerName, c.DueDate, slaFlag, a.ActionNo, a.ActionType, a.Title, strings.Join(a.DependsOnIDs, ";"),
				a.Status, a.OwnerName, a.DueDate, a.CompletedAt, a.CompletionNote,
			}); err != nil {
				return nil, err
			}
		}
	}

	w.Flush()
	if err := w.Error(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func ExportAuditPackCSV(cases []model.QCase, events []model.CaseEvent, meta ExportMeta) ([]byte, error) {
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF})

	w := csv.NewWriter(&buf)
	tz := meta.Timezone
	if tz == "" {
		tz = "UTC"
	}
	_ = writeSafeRow(w, []string{"# QMS Audit Evidence Pack", "Timezone: " + tz, "ExportedAt(UTC): " + time.Now().UTC().Format(time.RFC3339), "Caliber: " + meta.FilterCaliber, "Operator: " + meta.ExportedBy})
	_ = writeSafeRow(w, []string{"事件ID", "问题单号", "事件类型", "操作人", "时间(UTC)", "原因/证据摘要", "变更前", "变更后", "请求ID"})

	caseNoMap := make(map[string]string, len(cases))
	for _, c := range cases {
		caseNoMap[c.ID] = c.CaseNo
	}

	for _, e := range events {
		cno := caseNoMap[e.CaseID]
		if cno == "" {
			cno = e.CaseID
		}
		if err := writeSafeRow(w, []string{
			e.ID, cno, e.EventType, e.ActorName, e.CreatedAt, e.Reason, e.BeforeJSON, e.AfterJSON, e.RequestID,
		}); err != nil {
			return nil, err
		}
	}

	w.Flush()
	if err := w.Error(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
