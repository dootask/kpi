package importer

import (
	"bytes"
	"testing"

	"github.com/xuri/excelize/v2"
	"golang.org/x/text/encoding/simplifiedchinese"
)

func TestDetectAndDecodeGB18030AndBOM(t *testing.T) {
	utf8Text := "交易日期,流水号,对方户名,摘要,支出金额,收入金额\n2026-12-20,TX01,宏达商贸有限公司,测试收款,,100.50\n"
	// UTF-8 BOM
	bomBytes := append([]byte{0xEF, 0xBB, 0xBF}, []byte(utf8Text)...)
	dec, enc, err := DetectAndDecode(bomBytes, "auto")
	if err != nil {
		t.Fatalf("bom decode failed: %v", err)
	}
	if enc != "utf-8-bom" || dec != utf8Text {
		t.Fatalf("unexpected bom result: enc=%s", enc)
	}

	// GB18030
	gbBytes, err := simplifiedchinese.GB18030.NewEncoder().Bytes([]byte(utf8Text))
	if err != nil {
		t.Fatalf("gb18030 encode failed: %v", err)
	}
	decGB, encGB, err := DetectAndDecode(gbBytes, "auto")
	if err != nil {
		t.Fatalf("gb18030 decode failed: %v", err)
	}
	if encGB != "gb18030" || decGB != utf8Text {
		t.Fatalf("unexpected gb18030 result: enc=%s text=%q", encGB, decGB)
	}
}

func TestParseMinorUnitsPrecision(t *testing.T) {
	cases := []struct {
		in    string
		minor int
		want  int64
	}{
		{"997.00", 2, 99700},
		{"1,234.56", 2, 123456},
		{"-3.00", 2, -300},
		{"(45.67)", 2, -4567},
		{"¥1000", 2, 100000},
		{"500", 0, 500},
	}
	for _, tc := range cases {
		got, err := ParseMinorUnits(tc.in, tc.minor)
		if err != nil {
			t.Fatalf("ParseMinorUnits(%q) err: %v", tc.in, err)
		}
		if got != tc.want {
			t.Fatalf("ParseMinorUnits(%q) = %d, want %d", tc.in, got, tc.want)
		}
	}
}

func TestPreviewXLSXStreaming(t *testing.T) {
	f := excelize.NewFile()
	defer f.Close()
	sheet := "Sheet1"
	_ = f.SetSheetRow(sheet, "A1", &[]any{"银行对账单表头说明"})
	_ = f.SetSheetRow(sheet, "A2", &[]any{"交易日期", "流水号", "对方户名", "摘要", "支出金额", "收入金额"})
	_ = f.SetSheetRow(sheet, "A3", &[]any{"2026-12-20", "XLSX001", "宏达商贸有限公司", "订单ORD-202612-8888", "", "997.00"})
	_ = f.SetSheetRow(sheet, "A4", &[]any{"2026-12-21", "XLSX002", "顺丰速运", "快递费", "120.50", ""})
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("write xlsx: %v", err)
	}

	openBal := int64(100000)
	closeBal := int64(100000 + 99700 - 12050)
	prev, err := Preview(nil, buf.Bytes(), ImportOptions{
		FileName:            "bank.xlsx",
		SourceType:          "bank",
		SkipRows:            1,
		OpeningBalanceCents: &openBal,
		ClosingBalanceCents: &closeBal,
	})
	if err != nil {
		t.Fatalf("preview xlsx: %v", err)
	}
	if prev.DetectedFormat != "xlsx" || prev.ValidRows != 2 || !prev.BalanceCheckOK || prev.BalanceDiffCents != 0 {
		t.Fatalf("unexpected xlsx preview: %+v", prev)
	}
	if prev.BankRows[0].BusinessRef != "ORD-202612-8888" {
		t.Fatalf("expected extracted business ref ORD-202612-8888, got %q", prev.BankRows[0].BusinessRef)
	}
}
