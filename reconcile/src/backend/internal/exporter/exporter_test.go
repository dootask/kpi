package exporter

import (
	"strings"
	"testing"

	"github.com/dootask/reconcile/internal/model"
)

func TestFormulaInjectionDefenseAndMasking(t *testing.T) {
	lines := []model.BankLine{
		{
			ID:              "bl-1",
			PeriodKey:       "2026-12",
			TxDate:          "2026-12-20",
			AccountName:     "工行基本户",
			AccountNoMasked: model.MaskAccountNo("6222021001123458821"),
			BankTxNo:        "=CMD|' /C calc'!A0",
			Direction:       "in",
			Currency:        "CNY",
			AmountCents:     99700,
			RemainingCents:  99700,
			Status:          "pending",
			Counterparty:    "+HYPERLINK(\"http://evil\")",
			Memo:            "@SUM(1+1)",
		},
	}

	csvBytes, err := ExportLinesCSV(lines, "UTC")
	if err != nil {
		t.Fatalf("ExportLinesCSV: %v", err)
	}
	csvStr := string(csvBytes)
	if !strings.HasPrefix(csvStr, "\xEF\xBB\xBF") {
		t.Fatal("expected UTF-8 BOM prefix on CSV export")
	}
	if !strings.Contains(csvStr, "'=CMD") || !strings.Contains(csvStr, "'+HYPERLINK") || !strings.Contains(csvStr, "'@SUM") {
		t.Fatalf("formula injection sanitization failed: %s", csvStr)
	}
	if strings.Contains(csvStr, "6222021001123458821") || !strings.Contains(csvStr, "6222 **** **** 8821") {
		t.Fatalf("account number must be masked in export: %s", csvStr)
	}

	xlsxBytes, err := ExportLinesXLSX(lines, "UTC")
	if err != nil || len(xlsxBytes) == 0 {
		t.Fatalf("ExportLinesXLSX failed: %v", err)
	}
}
