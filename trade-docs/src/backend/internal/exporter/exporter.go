package exporter

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"html"
	"slices"
	"strings"

	"github.com/dootask/trade-docs/internal/model"
	"github.com/xuri/excelize/v2"
)

// SafeExcelText prevents spreadsheet formula injection when exporting strings to XLSX.
func SafeExcelText(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	switch s[0] {
	case '=', '+', '-', '@', '\t', '\r':
		return "'" + s
	}
	return s
}

func wantDoc(docTypes []string, code string) bool {
	if len(docTypes) == 0 {
		return true
	}
	return slices.Contains(docTypes, code)
}

func partyBlock(p *model.SnapshotParty) string {
	if p == nil {
		return ""
	}
	parts := []string{p.NameEN}
	if p.AddressEN != "" {
		parts = append(parts, p.AddressEN)
	}
	if p.ContactName != "" || p.Phone != "" {
		parts = append(parts, strings.TrimSpace("ATTN: "+p.ContactName+" "+p.Phone))
	}
	return strings.Join(parts, "\n")
}

// ExportSnapshotXLSX generates a multi-sheet XLSX workbook strictly from the immutable DocSnapshot.
func ExportSnapshotXLSX(snap *model.DocSnapshot, docTypes []string) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()

	titleStyle, _ := f.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Size: 15},
		Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center"},
	})
	bannerStyle, _ := f.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Size: 11, Color: "B91C1C"},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"FEE2E2"}, Pattern: 1},
		Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center"},
	})
	hdrStyle, _ := f.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Size: 10},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"E5E7EB"}, Pattern: 1},
		Alignment: &excelize.Alignment{Horizontal: "left", Vertical: "center", WrapText: true},
		Border: []excelize.Border{
			{Type: "top", Color: "9CA3AF", Style: 1},
			{Type: "bottom", Color: "9CA3AF", Style: 1},
			{Type: "left", Color: "9CA3AF", Style: 1},
			{Type: "right", Color: "9CA3AF", Style: 1},
		},
	})
	cellStyle, _ := f.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Size: 10},
		Alignment: &excelize.Alignment{Vertical: "top", WrapText: true},
		Border: []excelize.Border{
			{Type: "top", Color: "D1D5DB", Style: 1},
			{Type: "bottom", Color: "D1D5DB", Style: 1},
			{Type: "left", Color: "D1D5DB", Style: 1},
			{Type: "right", Color: "D1D5DB", Style: 1},
		},
	})
	totalStyle, _ := f.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Size: 10},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"F3F4F6"}, Pattern: 1},
		Alignment: &excelize.Alignment{Vertical: "center", WrapText: true},
		Border: []excelize.Border{
			{Type: "top", Color: "374151", Style: 2},
			{Type: "bottom", Color: "374151", Style: 2},
		},
	})

	createdSheets := []string{}
	createSheet := func(name string) {
		if len(createdSheets) == 0 {
			_ = f.SetSheetName("Sheet1", name)
		} else {
			_, _ = f.NewSheet(name)
		}
		createdSheets = append(createdSheets, name)
	}

	writeBanner := func(sheet, title, docNo, docDate string, maxCol string) int {
		row := 1
		if snap.IsDraft {
			_ = f.MergeCell(sheet, "A1", maxCol+"1")
			_ = f.SetCellValue(sheet, "A1", "DRAFT — FOR INTERNAL REVIEW ONLY / 草稿水印（未正式发放）")
			_ = f.SetCellStyle(sheet, "A1", maxCol+"1", bannerStyle)
			_ = f.SetRowHeight(sheet, 1, 22)
			row = 2
		}
		_ = f.MergeCell(sheet, fmt.Sprintf("A%d", row), fmt.Sprintf("%s%d", maxCol, row))
		_ = f.SetCellValue(sheet, fmt.Sprintf("A%d", row), title)
		_ = f.SetCellStyle(sheet, fmt.Sprintf("A%d", row), fmt.Sprintf("%s%d", maxCol, row), titleStyle)
		_ = f.SetRowHeight(sheet, row, 26)
		row++

		_ = f.SetCellStr(sheet, fmt.Sprintf("A%d", row), "Shipper / Exporter:")
		_ = f.MergeCell(sheet, fmt.Sprintf("B%d", row), fmt.Sprintf("D%d", row))
		_ = f.SetCellStr(sheet, fmt.Sprintf("B%d", row), SafeExcelText(partyBlock(snap.Shipper)))
		_ = f.SetCellStr(sheet, fmt.Sprintf("E%d", row), "Document No:")
		_ = f.SetCellStr(sheet, fmt.Sprintf("F%d", row), SafeExcelText(docNo))
		_ = f.SetRowHeight(sheet, row, 44)
		row++

		_ = f.SetCellStr(sheet, fmt.Sprintf("A%d", row), "Consignee:")
		_ = f.MergeCell(sheet, fmt.Sprintf("B%d", row), fmt.Sprintf("D%d", row))
		_ = f.SetCellStr(sheet, fmt.Sprintf("B%d", row), SafeExcelText(partyBlock(snap.Consignee)))
		_ = f.SetCellStr(sheet, fmt.Sprintf("E%d", row), "Date / Rev:")
		revLabel := "DRAFT"
		if !snap.IsDraft {
			revLabel = fmt.Sprintf("REV #%d", snap.RevisionNo)
		}
		_ = f.SetCellStr(sheet, fmt.Sprintf("F%d", row), SafeExcelText(docDate+" ("+revLabel+")"))
		_ = f.SetRowHeight(sheet, row, 44)
		row++

		_ = f.SetCellStr(sheet, fmt.Sprintf("A%d", row), "Incoterms:")
		_ = f.SetCellStr(sheet, fmt.Sprintf("B%d", row), SafeExcelText(strings.TrimSpace(snap.Incoterm+" "+snap.IncotermPlace+" ("+snap.IncotermVersion+")")))
		_ = f.SetCellStr(sheet, fmt.Sprintf("C%d", row), "Port of Loading:")
		_ = f.SetCellStr(sheet, fmt.Sprintf("D%d", row), SafeExcelText(snap.PortOfLoading))
		_ = f.SetCellStr(sheet, fmt.Sprintf("E%d", row), "Port of Discharge:")
		_ = f.SetCellStr(sheet, fmt.Sprintf("F%d", row), SafeExcelText(snap.PortOfDischarge))
		row += 2
		return row
	}

	// 1. Commercial Invoice
	if wantDoc(docTypes, model.DocTypeCI) {
		sh := "Commercial Invoice"
		createSheet(sh)
		_ = f.SetColWidth(sh, "A", "H", 16)
		_ = f.SetColWidth(sh, "C", "C", 34)
		row := writeBanner(sh, "COMMERCIAL INVOICE / 商业发票", snap.InvoiceNo, snap.InvoiceDate, "H")
		headers := []string{"Order No", "SKU", "Description of Goods", "HS Code", "Origin", "Qty / Unit", "Unit Price (" + snap.Currency + ")", "Amount (" + snap.Currency + ")"}
		for i, h := range headers {
			cell, _ := excelize.CoordinatesToCellName(i+1, row)
			_ = f.SetCellStr(sh, cell, h)
		}
		_ = f.SetCellStyle(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("H%d", row), hdrStyle)
		row++

		for _, ln := range snap.Lines {
			vals := []string{
				SafeExcelText(ln.OrderNo),
				SafeExcelText(ln.SKU),
				SafeExcelText(ln.NameEN),
				SafeExcelText(ln.HSCode), // String preserves leading zeros!
				SafeExcelText(ln.OriginCountry),
				SafeExcelText(ln.Qty + " " + ln.Unit),
				ln.UnitPrice,
				ln.LineAmount,
			}
			for i, v := range vals {
				cell, _ := excelize.CoordinatesToCellName(i+1, row)
				_ = f.SetCellStr(sh, cell, v)
			}
			_ = f.SetCellStyle(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("H%d", row), cellStyle)
			row++
		}
		_ = f.SetCellStr(sh, fmt.Sprintf("A%d", row), "TOTAL")
		_ = f.SetCellStr(sh, fmt.Sprintf("F%d", row), snap.Totals.TotalInvoicedQty)
		_ = f.SetCellStr(sh, fmt.Sprintf("H%d", row), snap.Totals.TotalAmount+" "+snap.Currency)
		_ = f.SetCellStyle(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("H%d", row), totalStyle)
		row += 2
		_ = f.MergeCell(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("H%d", row))
		_ = f.SetCellStr(sh, fmt.Sprintf("A%d", row), SafeExcelText(snap.Totals.AmountInWords))
	}

	// 2. Packing List
	if wantDoc(docTypes, model.DocTypePL) {
		sh := "Packing List"
		createSheet(sh)
		_ = f.SetColWidth(sh, "A", "H", 16)
		_ = f.SetColWidth(sh, "C", "C", 32)
		row := writeBanner(sh, "PACKING LIST / 装箱单", snap.PackingListNo, snap.InvoiceDate, "H")
		headers := []string{"Carton No", "Pkg Count / Type", "Goods & SKU", "Qty", "Dims (cm)", "Net Wt (kg)", "Gross Wt (kg)", "Volume (m³)"}
		for i, h := range headers {
			cell, _ := excelize.CoordinatesToCellName(i+1, row)
			_ = f.SetCellStr(sh, cell, h)
		}
		_ = f.SetCellStyle(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("H%d", row), hdrStyle)
		row++

		for _, p := range snap.Packages {
			var descParts []string
			var qtyParts []string
			for _, pl := range p.Lines {
				descParts = append(descParts, fmt.Sprintf("%s - %s (HS %s)", pl.SKU, pl.NameEN, pl.HSCode))
				qtyParts = append(qtyParts, fmt.Sprintf("%s %s", pl.Qty, pl.Unit))
			}
			cartonLabel := fmt.Sprintf("#%d", p.CartonNoFrom)
			if p.CartonNoTo > p.CartonNoFrom {
				cartonLabel = fmt.Sprintf("#%d-%d", p.CartonNoFrom, p.CartonNoTo)
			}
			vals := []string{
				cartonLabel,
				fmt.Sprintf("%d %s", p.PackageCount, p.PackageType),
				SafeExcelText(strings.Join(descParts, "\n")),
				SafeExcelText(strings.Join(qtyParts, "\n")),
				fmt.Sprintf("%s×%s×%s", p.LengthCm, p.WidthCm, p.HeightCm),
				p.NetWeightKg,
				p.GrossWeightKg,
				p.CBM,
			}
			for i, v := range vals {
				cell, _ := excelize.CoordinatesToCellName(i+1, row)
				_ = f.SetCellStr(sh, cell, v)
			}
			_ = f.SetCellStyle(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("H%d", row), cellStyle)
			row++
		}
		_ = f.SetCellStr(sh, fmt.Sprintf("A%d", row), "TOTAL")
		_ = f.SetCellStr(sh, fmt.Sprintf("B%d", row), fmt.Sprintf("%d PKGS", snap.Totals.TotalPackages))
		_ = f.SetCellStr(sh, fmt.Sprintf("D%d", row), snap.Totals.TotalPackedQty)
		_ = f.SetCellStr(sh, fmt.Sprintf("F%d", row), snap.Totals.TotalNetWeightKg)
		_ = f.SetCellStr(sh, fmt.Sprintf("G%d", row), snap.Totals.TotalGrossWeightKg)
		_ = f.SetCellStr(sh, fmt.Sprintf("H%d", row), snap.Totals.TotalCBM)
		_ = f.SetCellStyle(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("H%d", row), totalStyle)
	}

	// 3. Shipping Instruction (SI)
	if wantDoc(docTypes, model.DocTypeSI) {
		sh := "Shipping Instruction"
		createSheet(sh)
		_ = f.SetColWidth(sh, "A", "F", 22)
		row := writeBanner(sh, "SHIPPING INSTRUCTION / 托运委托书 (SI)", snap.SINo, snap.InvoiceDate, "F")
		pairs := [][2]string{
			{"Notify Party", partyBlock(snap.NotifyParty)},
			{"Transport Mode", snap.TransportMode},
			{"Vessel / Voyage", snap.VesselVoyage},
			{"Container No / Seal No", strings.TrimSpace(snap.ContainerNo + " / " + snap.SealNo)},
			{"ETD / ETA / Cutoff", fmt.Sprintf("ETD: %s | ETA: %s | Cutoff: %s", snap.ETD, snap.ETA, snap.CutoffDate)},
			{"Final Destination", snap.FinalDestination},
			{"Shipping Marks", snap.ShippingMarks},
			{"Total Packages", fmt.Sprintf("%d PKGS (Mixed: %d)", snap.Totals.TotalPackages, snap.Totals.MixedCartonCount)},
			{"Total Gross / Net Weight", fmt.Sprintf("G.W. %s kg / N.W. %s kg", snap.Totals.TotalGrossWeightKg, snap.Totals.TotalNetWeightKg)},
			{"Total Measurement (CBM)", snap.Totals.TotalCBM + " m³"},
			{"Payment Terms", snap.PaymentTerms},
		}
		for _, kv := range pairs {
			_ = f.SetCellStr(sh, fmt.Sprintf("A%d", row), kv[0])
			_ = f.MergeCell(sh, fmt.Sprintf("B%d", row), fmt.Sprintf("F%d", row))
			_ = f.SetCellStr(sh, fmt.Sprintf("B%d", row), SafeExcelText(kv[1]))
			_ = f.SetCellStyle(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("A%d", row), hdrStyle)
			_ = f.SetCellStyle(sh, fmt.Sprintf("B%d", row), fmt.Sprintf("F%d", row), cellStyle)
			row++
		}
	}

	// 4. Packing Details (SKU-by-Carton Matrix)
	if wantDoc(docTypes, model.DocTypePD) {
		sh := "Packing Details"
		createSheet(sh)
		_ = f.SetColWidth(sh, "A", "I", 15)
		_ = f.SetColWidth(sh, "E", "E", 30)
		row := writeBanner(sh, "PACKING DETAILS / 装箱明细", snap.PackingListNo, snap.InvoiceDate, "I")
		headers := []string{"Carton Range", "Pallet / Container", "Mixed?", "SKU", "Goods Description", "HS Code", "Qty", "Line Net Wt (kg)", "Carton CBM (Header)"}
		for i, h := range headers {
			cell, _ := excelize.CoordinatesToCellName(i+1, row)
			_ = f.SetCellStr(sh, cell, h)
		}
		_ = f.SetCellStyle(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("I%d", row), hdrStyle)
		row++

		for _, p := range snap.Packages {
			cartonLabel := fmt.Sprintf("#%d-%d (%d %s)", p.CartonNoFrom, p.CartonNoTo, p.PackageCount, p.PackageType)
			mixedLabel := "No"
			if p.IsMixed {
				mixedLabel = "MIXED"
			}
			for li, pl := range p.Lines {
				cbmDisplay := p.CBM
				if li > 0 {
					cbmDisplay = "(incl. above)"
				}
				vals := []string{
					cartonLabel,
					SafeExcelText(strings.TrimSpace(p.PalletNo + " " + p.ContainerNo)),
					mixedLabel,
					SafeExcelText(pl.SKU),
					SafeExcelText(pl.NameEN),
					SafeExcelText(pl.HSCode),
					fmt.Sprintf("%s %s", pl.Qty, pl.Unit),
					pl.NetWeightKg,
					cbmDisplay,
				}
				for i, v := range vals {
					cell, _ := excelize.CoordinatesToCellName(i+1, row)
					_ = f.SetCellStr(sh, cell, v)
				}
				_ = f.SetCellStyle(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("I%d", row), cellStyle)
				row++
			}
		}
		_ = f.SetCellStr(sh, fmt.Sprintf("A%d", row), "TOTAL")
		_ = f.SetCellStr(sh, fmt.Sprintf("G%d", row), snap.Totals.TotalPackedQty)
		_ = f.SetCellStr(sh, fmt.Sprintf("H%d", row), snap.Totals.TotalNetWeightKg)
		_ = f.SetCellStr(sh, fmt.Sprintf("I%d", row), snap.Totals.TotalCBM+" m³")
		_ = f.SetCellStyle(sh, fmt.Sprintf("A%d", row), fmt.Sprintf("I%d", row), totalStyle)
	}

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// RenderPrintableHTML renders a clean standalone A4 HTML document for a given docType strictly from the frozen snapshot.
func RenderPrintableHTML(snap *model.DocSnapshot, docType string) string {
	esc := html.EscapeString
	watermark := ""
	if snap.IsDraft {
		watermark = `<div class="watermark">DRAFT</div>`
	}
	revText := "DRAFT"
	if !snap.IsDraft {
		revText = fmt.Sprintf("REV #%d", snap.RevisionNo)
	}
	var docTitle, docNo string
	switch docType {
	case model.DocTypeCI:
		docTitle, docNo = "COMMERCIAL INVOICE", snap.InvoiceNo
	case model.DocTypePL:
		docTitle, docNo = "PACKING LIST", snap.PackingListNo
	case model.DocTypeSI:
		docTitle, docNo = "SHIPPING INSTRUCTION (SI)", snap.SINo
	default:
		docTitle, docNo = "PACKING DETAILS", snap.PackingListNo
	}

	var body strings.Builder
	switch docType {
	case model.DocTypeCI:
		body.WriteString(`<table><thead><tr><th>Order</th><th>SKU</th><th>Description of Goods</th><th>HS Code</th><th>Origin</th><th class="num">Qty</th><th class="num">Unit Price</th><th class="num">Amount (` + esc(snap.Currency) + `)</th></tr></thead><tbody>`)
		for _, ln := range snap.Lines {
			body.WriteString(fmt.Sprintf(`<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td class="num">%s %s</td><td class="num">%s</td><td class="num">%s</td></tr>`,
				esc(ln.OrderNo), esc(ln.SKU), esc(ln.NameEN), esc(ln.HSCode), esc(ln.OriginCountry), esc(ln.Qty), esc(ln.Unit), esc(ln.UnitPrice), esc(ln.LineAmount)))
		}
		body.WriteString(fmt.Sprintf(`<tr class="total"><td colspan="5">TOTAL</td><td class="num">%s</td><td></td><td class="num">%s %s</td></tr></tbody></table>`,
			esc(snap.Totals.TotalInvoicedQty), esc(snap.Totals.TotalAmount), esc(snap.Currency)))
		body.WriteString(fmt.Sprintf(`<p class="words"><strong>%s</strong></p>`, esc(snap.Totals.AmountInWords)))
	case model.DocTypePL:
		body.WriteString(`<table><thead><tr><th>Carton</th><th>Pkgs</th><th>Description & SKU</th><th>Qty</th><th>Dims (cm)</th><th class="num">N.W.(kg)</th><th class="num">G.W.(kg)</th><th class="num">CBM(m³)</th></tr></thead><tbody>`)
		for _, p := range snap.Packages {
			var ds, qs []string
			for _, pl := range p.Lines {
				ds = append(ds, fmt.Sprintf("%s: %s", pl.SKU, pl.NameEN))
				qs = append(qs, fmt.Sprintf("%s %s", pl.Qty, pl.Unit))
			}
			body.WriteString(fmt.Sprintf(`<tr><td>#%d-%d</td><td>%d %s</td><td>%s</td><td>%s</td><td>%s×%s×%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td></tr>`,
				p.CartonNoFrom, p.CartonNoTo, p.PackageCount, esc(p.PackageType), esc(strings.Join(ds, "; ")), esc(strings.Join(qs, "; ")),
				esc(p.LengthCm), esc(p.WidthCm), esc(p.HeightCm), esc(p.NetWeightKg), esc(p.GrossWeightKg), esc(p.CBM)))
		}
		body.WriteString(fmt.Sprintf(`<tr class="total"><td>TOTAL</td><td>%d PKGS</td><td colspan="2">Qty: %s</td><td></td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td></tr></tbody></table>`,
			snap.Totals.TotalPackages, esc(snap.Totals.TotalPackedQty), esc(snap.Totals.TotalNetWeightKg), esc(snap.Totals.TotalGrossWeightKg), esc(snap.Totals.TotalCBM)))
	case model.DocTypeSI:
		body.WriteString(fmt.Sprintf(`<table><tbody>
			<tr><th>Notify Party</th><td>%s</td></tr>
			<tr><th>Transport / Vessel</th><td>%s / %s</td></tr>
			<tr><th>Container / Seal</th><td>%s / %s</td></tr>
			<tr><th>POL / POD / Final</th><td>%s → %s (%s)</td></tr>
			<tr><th>ETD / ETA / Cutoff</th><td>%s / %s / %s</td></tr>
			<tr><th>Shipping Marks</th><td>%s</td></tr>
			<tr><th>Cargo Summary</th><td>%d PKGS · N.W. %s kg · G.W. %s kg · %s m³</td></tr>
		</tbody></table>`,
			esc(partyBlock(snap.NotifyParty)), esc(snap.TransportMode), esc(snap.VesselVoyage),
			esc(snap.ContainerNo), esc(snap.SealNo), esc(snap.PortOfLoading), esc(snap.PortOfDischarge), esc(snap.FinalDestination),
			esc(snap.ETD), esc(snap.ETA), esc(snap.CutoffDate), esc(snap.ShippingMarks),
			snap.Totals.TotalPackages, esc(snap.Totals.TotalNetWeightKg), esc(snap.Totals.TotalGrossWeightKg), esc(snap.Totals.TotalCBM)))
	default:
		body.WriteString(`<table><thead><tr><th>Carton</th><th>Mixed</th><th>SKU</th><th>Description</th><th>HS Code</th><th class="num">Qty</th><th class="num">Line N.W.(kg)</th><th class="num">Carton CBM</th></tr></thead><tbody>`)
		for _, p := range snap.Packages {
			for li, pl := range p.Lines {
				cbm := p.CBM
				if li > 0 {
					cbm = "(header)"
				}
				m := "No"
				if p.IsMixed {
					m = "MIXED"
				}
				body.WriteString(fmt.Sprintf(`<tr><td>#%d-%d</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td class="num">%s %s</td><td class="num">%s</td><td class="num">%s</td></tr>`,
					p.CartonNoFrom, p.CartonNoTo, m, esc(pl.SKU), esc(pl.NameEN), esc(pl.HSCode), esc(pl.Qty), esc(pl.Unit), esc(pl.NetWeightKg), esc(cbm)))
			}
		}
		body.WriteString(fmt.Sprintf(`<tr class="total"><td colspan="5">TOTAL (%d PKGS)</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s m³</td></tr></tbody></table>`,
			snap.Totals.TotalPackages, esc(snap.Totals.TotalPackedQty), esc(snap.Totals.TotalNetWeightKg), esc(snap.Totals.TotalCBM)))
	}

	return fmt.Sprintf(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>%s - %s</title>
<style>
@page { size: A4 portrait; margin: 14mm; }
body { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; font-size: 12px; color: #111; margin: 0; padding: 16px; position: relative; }
.watermark { position: fixed; top: 42%%; left: 22%%; font-size: 96px; font-weight: 700; color: rgba(220,38,38,0.12); transform: rotate(-28deg); pointer-events: none; }
h1 { font-size: 18px; margin: 0 0 8px; letter-spacing: 0.04em; }
.meta { display: flex; justify-content: space-between; gap: 16px; border: 1px solid #cbd5e1; padding: 10px; margin-bottom: 12px; }
.meta div { flex: 1; white-space: pre-line; }
table { width: 100%%; border-collapse: collapse; margin-top: 8px; }
th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
th { background: #f1f5f9; font-weight: 600; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.total td { font-weight: 700; background: #f8fafc; }
.words { margin-top: 10px; font-size: 12px; }
.footer { margin-top: 18px; font-size: 11px; color: #475569; border-top: 1px solid #e2e8f0; padding-top: 8px; }
</style></head><body>
%s
<h1>%s</h1>
<div class="meta">
  <div><strong>Shipper / Exporter</strong><br>%s</div>
  <div><strong>Consignee</strong><br>%s</div>
  <div><strong>Doc No:</strong> %s<br><strong>Date:</strong> %s<br><strong>Version:</strong> %s<br><strong>Incoterms:</strong> %s %s (%s)</div>
</div>
%s
<div class="footer">%s | Snapshot: %s</div>
</body></html>`,
		esc(docTitle), esc(docNo), watermark, esc(docTitle),
		esc(partyBlock(snap.Shipper)), esc(partyBlock(snap.Consignee)),
		esc(docNo), esc(snap.InvoiceDate), esc(revText),
		esc(snap.Incoterm), esc(snap.IncotermPlace), esc(snap.IncotermVersion),
		body.String(), esc(snap.TemplateFooter), esc(snap.SnapshotHash),
	)
}

// ExportSnapshotZIP creates a ZIP bundle containing the XLSX workbook, printable HTML sheets, and manifest.json.
func ExportSnapshotZIP(snap *model.DocSnapshot, docTypes []string) ([]byte, error) {
	if len(docTypes) == 0 {
		docTypes = model.AllDocTypes
	}
	xlsxBytes, err := ExportSnapshotXLSX(snap, docTypes)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	revTag := "DRAFT"
	if !snap.IsDraft {
		revTag = fmt.Sprintf("rev%d", snap.RevisionNo)
	}
	prefix := fmt.Sprintf("%s_%s", snap.ShipmentNo, revTag)

	w1, err := zw.Create(prefix + "_all_docs.xlsx")
	if err != nil {
		return nil, err
	}
	if _, err := w1.Write(xlsxBytes); err != nil {
		return nil, err
	}

	for _, dt := range docTypes {
		hw, err := zw.Create(fmt.Sprintf("%s_%s.html", prefix, dt))
		if err != nil {
			return nil, err
		}
		if _, err := hw.Write([]byte(RenderPrintableHTML(snap, dt))); err != nil {
			return nil, err
		}
	}

	manifest := map[string]any{
		"shipment_no":   snap.ShipmentNo,
		"invoice_no":    snap.InvoiceNo,
		"revision_no":   snap.RevisionNo,
		"is_draft":      snap.IsDraft,
		"issued_at":     snap.IssuedAt,
		"snapshot_hash": snap.SnapshotHash,
		"doc_types":     docTypes,
		"totals":        snap.Totals,
	}
	mb, _ := json.MarshalIndent(manifest, "", "  ")
	mw, err := zw.Create("manifest.json")
	if err != nil {
		return nil, err
	}
	if _, err := mw.Write(mb); err != nil {
		return nil, err
	}

	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
