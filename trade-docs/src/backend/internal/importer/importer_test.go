package importer

import "testing"

func TestPreviewImportPreservesLeadingZerosAndNeutralizesFormula(t *testing.T) {
	csvData := "\xef\xbb\xbfsku,name_en,hs_code,origin_country,unit,default_unit_price\n" +
		"SKU-0001,PRECISION SENSOR,0805100010,CN,PCS,12.50\n" +
		"SKU-0002,=CMD|' /C calc'!A0,0101210000,CN,PCS,8.00\n"

	res, err := PreviewImport("goods", "goods.csv", []byte(csvData))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.ValidRows != 2 || res.ErrorRows != 0 {
		t.Fatalf("expected 2 valid rows, got valid=%d err=%d", res.ValidRows, res.ErrorRows)
	}
	if res.Rows[0].Fields["hs_code"] != "0805100010" {
		t.Fatalf("expected leading-zero HS code 0805100010 preserved, got %q", res.Rows[0].Fields["hs_code"])
	}
	if res.FormulaFixed < 1 {
		t.Fatalf("expected formula injection neutralization count >= 1")
	}
	if res.Rows[1].Fields["name_en"][0] != '\'' {
		t.Fatalf("expected formula cell prefixed with apostrophe, got %q", res.Rows[1].Fields["name_en"])
	}
}
