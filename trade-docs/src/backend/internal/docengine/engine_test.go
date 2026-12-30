package docengine

import (
	"testing"

	"github.com/dootask/trade-docs/internal/model"
)

func TestMixedCartonHeaderVolumeNotDoubleCounted(t *testing.T) {
	ship := &model.Shipment{
		ID:               "shp-test-mixed",
		Currency:         "USD",
		RoundingDecimals: 2,
	}
	allocs := []model.SourceAllocation{
		{ID: "a1", OrderNo: "ORD-1", SKU: "SKU-A", AllocatedQty: "60", UnitPrice: "10.00", Currency: "USD"},
		{ID: "a2", OrderNo: "ORD-2", SKU: "SKU-B", AllocatedQty: "200", UnitPrice: "2.50", Currency: "USD"},
	}
	// Single 100x100x100 cm (= 1.000 m³) carton containing TWO distinct SKUs
	pkgs := []model.Package{
		{
			ID:            "pkg-1",
			CartonNoFrom:  1,
			CartonNoTo:    1,
			PackageCount:  1,
			PackageType:   "CTN",
			LengthCm:      "100",
			WidthCm:       "100",
			HeightCm:      "100",
			NetWeightKg:   "50.000",
			GrossWeightKg: "54.500",
			Lines: []model.PackageLine{
				{ID: "pl1", SKU: "SKU-A", Qty: "60", NetWeightKg: "36.000"},
				{ID: "pl2", SKU: "SKU-B", Qty: "200", NetWeightKg: "14.000"},
			},
		},
	}

	totals := CalculateTotals(ship, allocs, pkgs)
	if totals.TotalCBM != "1.000" {
		t.Fatalf("expected mixed carton total CBM = 1.000, got %s", totals.TotalCBM)
	}
	if totals.TotalCBMExact4 != "1.0000" {
		t.Fatalf("expected mixed carton total CBM 4dp = 1.0000, got %s", totals.TotalCBMExact4)
	}
	if !pkgs[0].IsMixed {
		t.Fatalf("expected carton to be marked as mixed")
	}
	if totals.TotalPackages != 1 || totals.MixedCartonCount != 1 {
		t.Fatalf("expected 1 total package and 1 mixed carton, got %d / %d", totals.TotalPackages, totals.MixedCartonCount)
	}
	if totals.TotalAmount != "1100.00" {
		t.Fatalf("expected total amount 1100.00, got %s", totals.TotalAmount)
	}
	expectedWords := "SAY TOTAL US DOLLARS ONE THOUSAND ONE HUNDRED ONLY"
	if totals.AmountInWords != expectedWords {
		t.Fatalf("expected %q, got %q", expectedWords, totals.AmountInWords)
	}
}

func TestGrossWeightLessThanNetWeightBlocked(t *testing.T) {
	detail := &model.ShipmentDetail{
		Shipment: model.Shipment{
			ID:               "shp-bad-weight",
			Currency:         "USD",
			RoundingDecimals: 2,
			Incoterm:         "FOB",
			IncotermVersion:  "Incoterms 2020",
			IncotermPlace:    "Shanghai",
			PortOfLoading:    "Shanghai",
			PortOfDischarge:  "Hamburg",
			InvoiceDate:      "2026-12-29",
		},
		Shipper:   &model.Party{NameEN: "ACME EXPORTS LTD"},
		Consignee: &model.Party{NameEN: "EURO IMPORTS GMBH"},
		Allocations: []model.SourceAllocation{
			{ID: "a1", OrderNo: "ORD-1", SKU: "SKU-A", AllocatedQty: "10", UnitPrice: "50.00", Currency: "USD"},
		},
		Packages: []model.Package{
			{
				ID:            "pkg-1",
				CartonNoFrom:  1,
				CartonNoTo:    1,
				PackageCount:  1,
				LengthCm:      "50",
				WidthCm:       "40",
				HeightCm:      "30",
				NetWeightKg:   "25.000",
				GrossWeightKg: "24.500", // Gross < Net!
				Lines: []model.PackageLine{
					{ID: "pl1", SKU: "SKU-A", Qty: "10", NetWeightKg: "25.000"},
				},
			},
		},
	}

	detail.Totals = CalculateTotals(&detail.Shipment, detail.Allocations, detail.Packages)
	report := ValidateDocumentSet(detail)
	if report.Valid {
		t.Fatalf("expected validation to fail when gross weight < net weight")
	}
	foundGrossLtNet := false
	for _, iss := range report.Issues {
		if iss.Code == "GROSS_LT_NET" {
			foundGrossLtNet = true
			break
		}
	}
	if !foundGrossLtNet {
		t.Fatalf("expected GROSS_LT_NET issue, got %+v", report.Issues)
	}
}

func TestAmountToWordsCents(t *testing.T) {
	got := AmountToWords("1234.56", "USD")
	want := "SAY TOTAL US DOLLARS ONE THOUSAND TWO HUNDRED THIRTY-FOUR AND CENTS FIFTY-SIX ONLY"
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestTemplateSecurityWhitelist(t *testing.T) {
	bad := &model.DocTemplate{
		Name:        "Bad",
		HeaderTitle: "{{shipper_name_en}} <script>alert(1)</script> {{unknown_var}}",
		FooterNote:  "https://evil.example/logo.png",
	}
	errs := ValidateTemplateSecurity(bad)
	if len(errs) < 3 {
		t.Fatalf("expected >= 3 template security violations, got %v", errs)
	}

	good := &model.DocTemplate{
		Name:        "Standard Export",
		HeaderTitle: "{{shipper_name_en}} - {{invoice_no}}",
		FooterNote:  "Certified true and correct. {{amount_in_words}}",
	}
	if errs := ValidateTemplateSecurity(good); len(errs) != 0 {
		t.Fatalf("expected valid template, got %v", errs)
	}
}
