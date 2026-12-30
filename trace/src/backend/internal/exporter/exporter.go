package exporter

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/trace/internal/model"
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

func MaskName(s string) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) == 0 {
		return ""
	}
	if len(r) <= 2 {
		return string(r[0]) + "*"
	}
	if len(r) <= 4 {
		return string(r[0]) + "**" + string(r[len(r)-1])
	}
	return string(r[:2]) + "***" + string(r[len(r)-2:])
}

func writeSafeRow(w *csv.Writer, cols []string) error {
	safe := make([]string, len(cols))
	for i, c := range cols {
		safe[i] = SanitizeCSVCell(c)
	}
	return w.Write(safe)
}

func fmtQty(v float64, prec int) string {
	if prec < 0 {
		prec = 0
	}
	if prec > 4 {
		prec = 4
	}
	return strconv.FormatFloat(model.RoundPrecision(v, prec), 'f', prec, 64)
}

type ExportMeta struct {
	Timezone      string
	FilterCaliber string
	ExportedBy    string
	Masked        bool
}

func ExportLotsCSV(lots []model.Lot, meta ExportMeta) ([]byte, error) {
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF})

	w := csv.NewWriter(&buf)
	tz := meta.Timezone
	if tz == "" {
		tz = "UTC"
	}
	_ = writeSafeRow(w, []string{
		"# Batch Traceability Lots Export",
		"Timezone: " + tz,
		"ExportedAt(UTC): " + time.Now().UTC().Format(time.RFC3339),
		"Caliber: " + meta.FilterCaliber,
		"Operator: " + meta.ExportedBy,
	})
	_ = writeSafeRow(w, []string{
		"批次号", "类型", "物料编码", "物料名称", "规格", "供应商/车间", "工厂",
		"制造日期", "状态", "数据完整性", "单位", "期初", "来料", "产出", "退回",
		"消耗", "出货", "报废", "结存", "守恒校验", "来源系统", "外部单号", "版本",
	})

	for _, l := range lots {
		conserved := "通过"
		if !l.CheckConservation() {
			conserved = "异常"
		}
		sup := l.SupplierName
		if meta.Masked {
			sup = MaskName(sup)
		}
		if err := writeSafeRow(w, []string{
			l.LotNo, l.LotType, l.ItemCode, l.ItemName, l.Spec, sup, l.FactoryName,
			l.MfgDate, l.Status, l.DataQuality, l.UOM,
			fmtQty(l.OpeningQty, l.Precision), fmtQty(l.ReceivedQty, l.Precision),
			fmtQty(l.ProducedQty, l.Precision), fmtQty(l.ReturnedQty, l.Precision),
			fmtQty(l.ConsumedQty, l.Precision), fmtQty(l.ShippedQty, l.Precision),
			fmtQty(l.ScrappedQty, l.Precision), fmtQty(l.ClosingQty, l.Precision),
			conserved, l.SourceSystem, l.ExternalID, l.SourceVersion,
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

func ExportRecallImpactCSV(rc model.RecallCase, impact model.RecallImpact, meta ExportMeta) ([]byte, error) {
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF})

	w := csv.NewWriter(&buf)
	tz := meta.Timezone
	if tz == "" {
		tz = "UTC"
	}
	maskLabel := "明文"
	if meta.Masked {
		maskLabel = "客户已脱敏"
	}
	_ = writeSafeRow(w, []string{
		"# Recall Impact Evidence Export",
		"RecallNo: " + rc.RecallNo,
		"Mode: " + rc.Mode,
		"AsOf(UTC): " + rc.AsOf,
		"Timezone: " + tz,
		"Desensitized: " + maskLabel,
		"Operator: " + meta.ExportedBy,
	})
	_ = writeSafeRow(w, []string{
		"召回单号", "证据类型", "单据号", "销售订单号", "客户名称", "关联批次",
		"影响数量", "单位", "发生时间(UTC)", "序列范围", "谱系路径", "证据摘要",
	})

	for _, ev := range impact.EvidenceChain {
		cust := ev.CustomerName
		if meta.Masked && cust != "" {
			cust = MaskName(cust)
		}
		if err := writeSafeRow(w, []string{
			rc.RecallNo, ev.EvidenceType, ev.RefNo, ev.SalesOrderNo, cust, ev.LotNo,
			fmt.Sprintf("%.2f", ev.Qty), ev.UOM, ev.OccurredAt, ev.SerialRange,
			strings.Join(ev.PathLotNos, " -> "), ev.Summary,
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

func ExportAuditCSV(events []model.LotEvent, meta ExportMeta) ([]byte, error) {
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF})

	w := csv.NewWriter(&buf)
	tz := meta.Timezone
	if tz == "" {
		tz = "UTC"
	}
	_ = writeSafeRow(w, []string{
		"# Batch Traceability Immutable Audit Ledger",
		"Timezone: " + tz,
		"ExportedAt(UTC): " + time.Now().UTC().Format(time.RFC3339),
		"Caliber: " + meta.FilterCaliber,
		"Operator: " + meta.ExportedBy,
	})
	_ = writeSafeRow(w, []string{
		"事件编号", "批次号", "事件类型", "方向", "数量变动", "单位", "是否返工",
		"操作人", "业务时间(UTC)", "原因说明", "变更前", "变更后", "请求ID",
	})

	for _, e := range events {
		rwk := "否"
		if e.IsRework {
			rwk = "是"
		}
		if err := writeSafeRow(w, []string{
			e.EventNo, e.LotNo, e.EventType, e.Direction,
			fmt.Sprintf("%.2f", e.QtyDelta), e.UOM, rwk,
			e.ActorName, e.OccurredAt, e.Reason, e.BeforeJSON, e.AfterJSON, e.RequestID,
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
