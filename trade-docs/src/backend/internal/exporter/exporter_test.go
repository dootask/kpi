package exporter

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"

	"github.com/dootask/trade-docs/internal/model"
	"github.com/xuri/excelize/v2"
)

func TestExportSnapshotXLSXAndZIP(t *testing.T) {
	snap := &model.DocSnapshot{
		ShipmentNo:      "SHP-TEST-01",
		InvoiceNo:       "CI-TEST-01",
		PackingListNo:   "PL-TEST-01",
		SINo:            "SI-TEST-01",
		RevisionNo:      1,
		IsDraft:         false,
		InvoiceDate:     "2026-12-29",
		Incoterm:        "FOB",
		IncotermVersion: "Incoterms 2020",
		IncotermPlace:   "Shanghai",
		Currency:        "USD",
		Shipper:         &model.SnapshotParty{NameEN: "ORIGINAL SHIPPER CO., LTD.", AddressEN: "SHANGHAI"},
		Consignee:       &model.SnapshotParty{NameEN: "BUYER AB", AddressEN: "GOTHENBURG"},
		Lines: []model.SnapshotLine{
			{OrderNo: "ORD-1", SKU: "SKU-1", NameEN: "LED LAMP", HSCode: "0805100010", OriginCountry: "CN", Unit: "PCS", Qty: "60", UnitPrice: "10.00", LineAmount: "600.00", Currency: "USD"},
		},
		Packages: []model.SnapshotPackage{
			{
				CartonNoFrom: 1, CartonNoTo: 1, PackageCount: 1, PackageType: "CTN",
				LengthCm: "100", WidthCm: "100", HeightCm: "100", NetWeightKg: "50.000", GrossWeightKg: "54.500", CBM: "1.000", IsMixed: true,
				Lines: []model.SnapshotPackageLine{{SKU: "SKU-1", NameEN: "LED LAMP", HSCode: "0805100010", Qty: "60", Unit: "PCS", NetWeightKg: "50.000"}},
			},
		},
		Totals: model.ShipmentTotals{
			Currency: "USD", TotalAmount: "600.00", AmountInWords: "SAY TOTAL US DOLLARS SIX HUNDRED ONLY",
			TotalInvoicedQty: "60", TotalPackedQty: "60", TotalPackages: 1, TotalNetWeightKg: "50.000", TotalGrossWeightKg: "54.500", TotalCBM: "1.000",
		},
		SnapshotHash: "abc123",
	}

	xlsxBytes, err := ExportSnapshotXLSX(snap, model.AllDocTypes)
	if err != nil {
		t.Fatalf("export xlsx failed: %v", err)
	}
	f, err := excelize.OpenReader(bytes.NewReader(xlsxBytes))
	if err != nil {
		t.Fatalf("reopen xlsx failed: %v", err)
	}
	defer f.Close()
	if len(f.GetSheetList()) != 4 {
		t.Fatalf("expected 4 sheets, got %v", f.GetSheetList())
	}
	hsVal, _ := f.GetCellValue("Commercial Invoice", "D7")
	if hsVal != "0805100010" {
		t.Fatalf("expected leading-zero HS code preserved in XLSX, got %q", hsVal)
	}

	zipBytes, err := ExportSnapshotZIP(snap, model.AllDocTypes)
	if err != nil {
		t.Fatalf("export zip failed: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(zipBytes), int64(len(zipBytes)))
	if err != nil {
		t.Fatalf("open zip failed: %v", err)
	}
	if len(zr.File) != 6 { // 1 xlsx + 4 html + 1 manifest.json
		t.Fatalf("expected 6 files in zip, got %d", len(zr.File))
	}

	if SafeExcelText("=SUM(A1)") != "'=SUM(A1)" {
		t.Fatalf("expected formula cell neutralized")
	}
	if !strings.Contains(RenderPrintableHTML(snap, model.DocTypeCI), "ORIGINAL SHIPPER CO., LTD.") {
		t.Fatalf("expected shipper header in printable HTML")
	}
}
