package exporter

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"strings"

	"github.com/dootask/reconcile/internal/model"
	"github.com/xuri/excelize/v2"
)

// SanitizeCell neutralizes spreadsheet formula injection (CSV/XLSX) for untrusted strings.
func SanitizeCell(s string) string {
	trimmed := strings.TrimLeft(s, " ")
	if trimmed == "" {
		return s
	}
	switch trimmed[0] {
	case '=', '+', '-', '@', '\t', '\r':
		return "'" + s
	default:
		return s
	}
}

func ExportLinesCSV(lines []model.BankLine, scopeNote string) ([]byte, error) {
	var buf bytes.Buffer
	// UTF-8 BOM for seamless Excel opening
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	w := csv.NewWriter(&buf)

	headers := []string{
		"ID", "账期", "交易日期", "账户名称", "脱敏账号", "银行流水号",
		"方向", "币种", "原始金额", "已分摊金额", "已确认差异", "未分配余额",
		"状态", "对方户名", "摘要", "业务单号", "内部划转", "认领人", "导出说明",
	}
	if err := w.Write(headers); err != nil {
		return nil, err
	}
	for i, l := range lines {
		minor := model.CurrencyMinorUnit(l.Currency)
		note := ""
		if i == 0 {
			note = scopeNote
		}
		transfer := "否"
		if l.IsInternalTransfer {
			transfer = "是"
		}
		row := []string{
			SanitizeCell(l.ID),
			SanitizeCell(l.PeriodKey),
			SanitizeCell(l.TxDate),
			SanitizeCell(l.AccountName),
			SanitizeCell(l.AccountNoMasked),
			SanitizeCell(l.BankTxNo),
			SanitizeCell(l.Direction),
			SanitizeCell(l.Currency),
			model.FormatMinorUnits(l.AmountCents, minor),
			model.FormatMinorUnits(l.AllocatedCents, minor),
			model.FormatMinorUnits(l.AdjustedCents, minor),
			model.FormatMinorUnits(l.RemainingCents, minor),
			SanitizeCell(l.Status),
			SanitizeCell(l.Counterparty),
			SanitizeCell(l.Memo),
			SanitizeCell(l.BusinessRef),
			transfer,
			SanitizeCell(l.AssigneeName),
			SanitizeCell(note),
		}
		if err := w.Write(row); err != nil {
			return nil, err
		}
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

func ExportLinesXLSX(lines []model.BankLine, scopeNote string) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()
	sheet := "BankLines"
	f.SetSheetName("Sheet1", sheet)

	headers := []string{
		"ID", "账期", "交易日期", "账户名称", "脱敏账号", "银行流水号",
		"方向", "币种", "原始金额", "已分摊金额", "已确认差异", "未分配余额",
		"状态", "对方户名", "摘要", "业务单号", "内部划转", "认领人",
	}
	for c, h := range headers {
		cell, _ := excelize.CoordinatesToCellName(c+1, 1)
		_ = f.SetCellValue(sheet, cell, h)
	}
	for r, l := range lines {
		minor := model.CurrencyMinorUnit(l.Currency)
		transfer := "No"
		if l.IsInternalTransfer {
			transfer = "Yes"
		}
		vals := []any{
			SanitizeCell(l.ID),
			SanitizeCell(l.PeriodKey),
			SanitizeCell(l.TxDate),
			SanitizeCell(l.AccountName),
			SanitizeCell(l.AccountNoMasked),
			SanitizeCell(l.BankTxNo),
			SanitizeCell(l.Direction),
			SanitizeCell(l.Currency),
			model.FormatMinorUnits(l.AmountCents, minor),
			model.FormatMinorUnits(l.AllocatedCents, minor),
			model.FormatMinorUnits(l.AdjustedCents, minor),
			model.FormatMinorUnits(l.RemainingCents, minor),
			SanitizeCell(l.Status),
			SanitizeCell(l.Counterparty),
			SanitizeCell(l.Memo),
			SanitizeCell(l.BusinessRef),
			transfer,
			SanitizeCell(l.AssigneeName),
		}
		for c, v := range vals {
			cell, _ := excelize.CoordinatesToCellName(c+1, r+2)
			_ = f.SetCellValue(sheet, cell, v)
		}
	}
	if scopeNote != "" {
		metaSheet := "Meta"
		_, _ = f.NewSheet(metaSheet)
		_ = f.SetCellValue(metaSheet, "A1", "Scope & Timezone")
		_ = f.SetCellValue(metaSheet, "B1", SanitizeCell(scopeNote))
	}

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

type PeriodReportData struct {
	Period                model.Period
	Account               model.Account
	OpeningDiffCents      int64
	PeriodNetInflowCents  int64
	ComputedClosingCents  int64
	StatementDiffCents    int64
	AdjustedBankCents     int64
	AdjustedBookCents     int64
	UnmatchedLines        []model.BankLine
}

func ExportPeriodCSV(rep PeriodReportData) ([]byte, error) {
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	w := csv.NewWriter(&buf)
	minor := rep.Account.MinorUnit

	summary := [][]string{
		{"银行余额调节表 / Bank Balance Reconciliation Statement"},
		{"法人主体", SanitizeCell(rep.Account.EntityName), "账户", SanitizeCell(rep.Account.Name)},
		{"脱敏账号", SanitizeCell(model.MaskAccountNo(rep.Account.AccountNo)), "币种 / 账期", fmt.Sprintf("%s / %s", rep.Account.Currency, rep.Period.PeriodKey)},
		{"状态", SanitizeCell(rep.Period.Status), "差异说明", SanitizeCell(rep.Period.VarianceNote)},
		{},
		{"项目", "金额"},
		{"期初余额", model.FormatMinorUnits(rep.Period.OpeningBalanceCents, minor)},
		{"上期结转应有期初", model.FormatMinorUnits(rep.Period.ExpectedOpeningCents, minor)},
		{"期初差异", model.FormatMinorUnits(rep.OpeningDiffCents, minor)},
		{"本期净流入", model.FormatMinorUnits(rep.PeriodNetInflowCents, minor)},
		{"银行对账单期末余额", model.FormatMinorUnits(rep.Period.StatementClosingCents, minor)},
		{"企业账面期末余额", model.FormatMinorUnits(rep.Period.BookClosingCents, minor)},
		{"银行已收付企业未入账（未达）", model.FormatMinorUnits(rep.Period.BankInTransitCents, minor)},
		{"企业已入账银行未达", model.FormatMinorUnits(rep.Period.BookInTransitCents, minor)},
		{"调节后银行余额", model.FormatMinorUnits(rep.AdjustedBankCents, minor)},
		{"调节后企业余额", model.FormatMinorUnits(rep.AdjustedBookCents, minor)},
		{"调节差异", model.FormatMinorUnits(rep.Period.VarianceCents, minor)},
		{},
		{"未平流水明细"},
		{"交易日期", "方向", "原始金额", "未分配余额", "对方户名", "摘要", "状态"},
	}
	for _, row := range summary {
		if err := w.Write(row); err != nil {
			return nil, err
		}
	}
	for _, l := range rep.UnmatchedLines {
		if err := w.Write([]string{
			SanitizeCell(l.TxDate),
			SanitizeCell(l.Direction),
			model.FormatMinorUnits(l.AmountCents, minor),
			model.FormatMinorUnits(l.RemainingCents, minor),
			SanitizeCell(l.Counterparty),
			SanitizeCell(l.Memo),
			SanitizeCell(l.Status),
		}); err != nil {
			return nil, err
		}
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

func ExportPeriodXLSX(rep PeriodReportData) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()
	sheet := "BalanceStatement"
	f.SetSheetName("Sheet1", sheet)
	minor := rep.Account.MinorUnit

	rows := [][]any{
		{"银行余额调节表 / Bank Balance Reconciliation Statement"},
		{"法人主体", SanitizeCell(rep.Account.EntityName), "账户", SanitizeCell(rep.Account.Name)},
		{"脱敏账号", SanitizeCell(model.MaskAccountNo(rep.Account.AccountNo)), "币种 / 账期", fmt.Sprintf("%s / %s", rep.Account.Currency, rep.Period.PeriodKey)},
		{"状态", SanitizeCell(rep.Period.Status), "差异说明", SanitizeCell(rep.Period.VarianceNote)},
		{},
		{"项目", "金额"},
		{"期初余额", model.FormatMinorUnits(rep.Period.OpeningBalanceCents, minor)},
		{"上期结转应有期初", model.FormatMinorUnits(rep.Period.ExpectedOpeningCents, minor)},
		{"期初差异", model.FormatMinorUnits(rep.OpeningDiffCents, minor)},
		{"本期净流入", model.FormatMinorUnits(rep.PeriodNetInflowCents, minor)},
		{"银行对账单期末余额", model.FormatMinorUnits(rep.Period.StatementClosingCents, minor)},
		{"企业账面期末余额", model.FormatMinorUnits(rep.Period.BookClosingCents, minor)},
		{"银行已收付企业未入账（未达）", model.FormatMinorUnits(rep.Period.BankInTransitCents, minor)},
		{"企业已入账银行未达", model.FormatMinorUnits(rep.Period.BookInTransitCents, minor)},
		{"调节后银行余额", model.FormatMinorUnits(rep.AdjustedBankCents, minor)},
		{"调节后企业余额", model.FormatMinorUnits(rep.AdjustedBookCents, minor)},
		{"调节差异", model.FormatMinorUnits(rep.Period.VarianceCents, minor)},
	}
	for r, vals := range rows {
		for c, v := range vals {
			cell, _ := excelize.CoordinatesToCellName(c+1, r+1)
			_ = f.SetCellValue(sheet, cell, v)
		}
	}

	unmSheet := "UnmatchedSnapshot"
	_, _ = f.NewSheet(unmSheet)
	uHeaders := []string{"交易日期", "方向", "原始金额", "未分配余额", "对方户名", "摘要", "状态"}
	for c, h := range uHeaders {
		cell, _ := excelize.CoordinatesToCellName(c+1, 1)
		_ = f.SetCellValue(unmSheet, cell, h)
	}
	for r, l := range rep.UnmatchedLines {
		vals := []any{
			SanitizeCell(l.TxDate),
			SanitizeCell(l.Direction),
			model.FormatMinorUnits(l.AmountCents, minor),
			model.FormatMinorUnits(l.RemainingCents, minor),
			SanitizeCell(l.Counterparty),
			SanitizeCell(l.Memo),
			SanitizeCell(l.Status),
		}
		for c, v := range vals {
			cell, _ := excelize.CoordinatesToCellName(c+1, r+2)
			_ = f.SetCellValue(unmSheet, cell, v)
		}
	}

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
