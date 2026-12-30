package pdfengine

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
)

// buildTestPDF builds a valid ISO-32000 PDF with explicit MediaBox, optional CropBox, and Rotate angle.
func buildTestPDF(mediaBox, cropBox [4]float64, rotate int, extraCatalog string) []byte {
	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")

	offsets := make([]int, 0, 6)
	addObj := func(body string) int {
		id := len(offsets) + 1
		offsets = append(offsets, buf.Len())
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", id, body)
		return id
	}

	addObj(fmt.Sprintf("<< /Type /Catalog /Pages 2 0 R %s >>", extraCatalog))
	addObj("<< /Type /Pages /Kids [ 4 0 R ] /Count 1 >>")
	addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

	cropPart := ""
	if cropBox != [4]float64{} {
		cropPart = fmt.Sprintf("/CropBox [%.2f %.2f %.2f %.2f]", cropBox[0], cropBox[1], cropBox[2], cropBox[3])
	}
	rotPart := ""
	if rotate != 0 {
		rotPart = fmt.Sprintf("/Rotate %d", rotate)
	}
	addObj(fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [%.2f %.2f %.2f %.2f] %s %s /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
		mediaBox[0], mediaBox[1], mediaBox[2], mediaBox[3], cropPart, rotPart))

	stream := "BT /F1 14 Tf 72 740 Td (E-Sign Rotation Test Page) Tj ET\n"
	addObj(fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(stream), stream))

	xrefPos := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 %d\n0000000000 65535 f \n", len(offsets)+1)
	for _, off := range offsets {
		fmt.Fprintf(&buf, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&buf, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets)+1, xrefPos)
	return buf.Bytes()
}

func makeSampleStampPNG(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	red := color.RGBA{R: 210, G: 40, B: 40, A: 255}
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			if x < 4 || x >= w-4 || y < 4 || y >= h-4 {
				img.Set(x, y, red)
			}
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

var cmRegex = regexp.MustCompile(`q\s+([-0-9.]+)\s+([-0-9.]+)\s+([-0-9.]+)\s+([-0-9.]+)\s+([-0-9.]+)\s+([-0-9.]+)\s+cm\s+/ESignIm1_1\s+Do\s+Q`)

// Blocking Case ④: Rotated 0°/90°/180°/270° PDF pages with non-zero CropBox must stamp fields
// at exact normalized coordinates without misalignment or inversion.
func TestRotatedAndCroppedPDFStampCoordinates(t *testing.T) {
	// Square PNG so aspect-ratio fitting equals target box when target box matches visual aspect,
	// or test a checkbox/text or matching aspect PNG.
	const targetNX = 0.62
	const targetNY = 0.71
	const targetNW = 0.24
	const targetNH = 0.12

	mediaBox := [4]float64{0, 0, 700, 920}
	cropBox := [4]float64{50, 40, 645, 882} // width=595, height=842, non-zero LLX=50, LLY=40

	for _, rot := range []int{0, 90, 180, 270} {
		t.Run(fmt.Sprintf("rotate_%d_cropbox", rot), func(t *testing.T) {
			src := buildTestPDF(mediaBox, cropBox, rot, "")
			report, err := ValidateAndInspectPDF(src)
			if err != nil {
				t.Fatalf("ValidateAndInspectPDF failed: %v", err)
			}
			if report.PageCount != 1 {
				t.Fatalf("expected 1 page, got %d", report.PageCount)
			}
			pm := report.Pages[0]
			if pm.Rotation != rot {
				t.Fatalf("expected rotation %d, got %d", rot, pm.Rotation)
			}

			// Create a PNG matching exact visual aspect ratio of target box so box fills 100%
			pngW := int(math.Round(targetNW * pm.VisualWidth * 2))
			pngH := int(math.Round(targetNH * pm.VisualHeight * 2))
			stampPNG := makeSampleStampPNG(pngW, pngH)

			stamped, err := SynthesizeSignedPDF(src, []StampItem{
				{
					Page:      1,
					FieldType: "seal",
					X:         targetNX,
					Y:         targetNY,
					W:         targetNW,
					H:         targetNH,
					ImagePNG:  stampPNG,
				},
			})
			if err != nil {
				t.Fatalf("SynthesizeSignedPDF failed for rot=%d: %v", rot, err)
			}

			// Re-validate stamped PDF with pdfcpu
			conf := model.NewDefaultConfiguration()
			conf.ValidationMode = model.ValidationRelaxed
			if err := api.Validate(bytes.NewReader(stamped), conf); err != nil {
				t.Fatalf("stamped PDF failed pdfcpu validation for rot=%d: %v", rot, err)
			}

			// Extract actual stamped CTM matrix from page 1 content streams
			ctx, err := api.ReadContext(bytes.NewReader(stamped), conf)
			if err != nil {
				t.Fatalf("ReadContext stamped failed: %v", err)
			}
			if err := ctx.EnsurePageCount(); err != nil {
				t.Fatalf("EnsurePageCount failed: %v", err)
			}
			pageDict, _, _, err := ctx.XRefTable.PageDict(1, false)
			if err != nil {
				t.Fatalf("PageDict failed: %v", err)
			}
			contentBytes, err := ctx.PageContent(pageDict, 1)
			if err != nil {
				t.Fatalf("PageContent failed: %v", err)
			}

			m := cmRegex.FindStringSubmatch(string(contentBytes))
			if len(m) != 7 {
				t.Fatalf("expected stamped CTM in content stream for rot=%d, got:\n%s", rot, string(contentBytes))
			}

			a, _ := strconv.ParseFloat(m[1], 64)
			b, _ := strconv.ParseFloat(m[2], 64)
			c, _ := strconv.ParseFloat(m[3], 64)
			d, _ := strconv.ParseFloat(m[4], 64)
			e, _ := strconv.ParseFloat(m[5], 64)
			f, _ := strconv.ParseFloat(m[6], 64)

			// Verify orientation-preserving determinant > 0
			det := a*d - b*c
			if det <= 0 {
				t.Fatalf("expected positive determinant for rot=%d, got %.4f", rot, det)
			}

			// Transform all 4 corners of unit image (0,0), (1,0), (0,1), (1,1) into PDF space,
			// then map back into visual normalized coordinates and assert exact match!
			transform := func(lx, ly float64) (float64, float64) {
				px := a*lx + c*ly + e
				py := b*lx + d*ly + f
				return MapPDFPointToVisualNormalized(pm, px, py)
			}

			blX, blY := transform(0, 0) // visual bottom-left -> (targetNX, targetNY+targetNH)
			brX, brY := transform(1, 0) // visual bottom-right -> (targetNX+targetNW, targetNY+targetNH)
			tlX, tlY := transform(0, 1) // visual top-left -> (targetNX, targetNY)
			trX, trY := transform(1, 1) // visual top-right -> (targetNX+targetNW, targetNY)

			const eps = 0.003
			assertNear := func(label string, got, want float64) {
				if math.Abs(got-want) > eps {
					t.Errorf("rot=%d %s: got %.4f, want %.4f (diff=%.4f)", rot, label, got, want, math.Abs(got-want))
				}
			}

			assertNear("top-left X", tlX, targetNX)
			assertNear("top-left Y", tlY, targetNY)
			assertNear("top-right X", trX, targetNX+targetNW)
			assertNear("top-right Y", trY, targetNY)
			assertNear("bottom-left X", blX, targetNX)
			assertNear("bottom-left Y", blY, targetNY+targetNH)
			assertNear("bottom-right X", brX, targetNX+targetNW)
			assertNear("bottom-right Y", brY, targetNY+targetNH)
		})
	}
}

// Blocking Case ⑥ (PDF security part): Reject JavaScript, OpenAction, and corrupt PDFs.
func TestRejectJavaScriptAndCorruptPDFs(t *testing.T) {
	jsPDF := buildTestPDF([4]float64{0, 0, 595, 842}, [4]float64{}, 0,
		"/OpenAction << /S /JavaScript /JS (app.alert('xss')) >>")
	if _, err := ValidateAndInspectPDF(jsPDF); !errors.Is(err, ErrActiveContentPDF) {
		t.Fatalf("expected ErrActiveContentPDF for JS/OpenAction PDF, got %v", err)
	}

	if _, err := ValidateAndInspectPDF([]byte("%PDF-1.4\nthis is truncated corrupt garbage")); err == nil {
		t.Fatalf("expected error for corrupt PDF")
	}

	if _, err := ValidateAndInspectPDF([]byte("plain text not a pdf")); !errors.Is(err, ErrInvalidPDF) {
		t.Fatalf("expected ErrInvalidPDF for non-PDF bytes, got %v", err)
	}

	// Test encrypted PDF rejection
	clean := buildTestPDF([4]float64{0, 0, 595, 842}, [4]float64{}, 0, "")
	encConf := model.NewAESConfiguration("user123", "owner456", 256)
	var encBuf bytes.Buffer
	if err := api.Encrypt(bytes.NewReader(clean), &encBuf, encConf); err != nil {
		t.Fatalf("failed to create encrypted test pdf: %v", err)
	}
	if _, err := ValidateAndInspectPDF(encBuf.Bytes()); !errors.Is(err, ErrEncryptedPDF) {
		t.Fatalf("expected ErrEncryptedPDF for encrypted PDF, got %v", err)
	}
}

func TestAuditCertificateAndEvidenceZIP(t *testing.T) {
	certPDF := GenerateAuditCertificatePDF(AuditCertificateData{
		OrgName:      "Acme Corp",
		EnvelopeNo:   "ENV-2026-0001",
		Title:        "NDA Agreement",
		Status:       "completed",
		VerifyCode:   "ES-ABCD-1234-EFGH",
		SourceSHA256: strings.Repeat("a", 64),
		FinalSHA256:  strings.Repeat("b", 64),
		SigningKeyID: "org-ed25519-1234567890ab",
		PublicKeyFP:  strings.Repeat("c", 64),
		SignatureB64: "dGVzdHNpZ25hdHVyZQ==",
		CompletedAt:  "2026-12-29T12:00:00Z",
		GeneratedAt:  "2026-12-29T12:00:01Z",
		Recipients: []CertificateRecipient{
			{Name: "Alice", Email: "alice@example.com", RoleType: "signer", StepOrder: 1, AuthLevel: "internal_host", Status: "signed", SignedAt: "2026-12-29T11:59:00Z"},
		},
		Events: []CertificateEvent{
			{Seq: 1, CreatedAt: "2026-12-29T11:55:00Z", ActorName: "Sender", Action: "envelope.sent", PrevState: "draft", NextState: "sent", EntryHash: strings.Repeat("d", 64)},
		},
	})

	conf := model.NewDefaultConfiguration()
	conf.ValidationMode = model.ValidationRelaxed
	if err := api.Validate(bytes.NewReader(certPDF), conf); err != nil {
		t.Fatalf("generated audit certificate PDF failed validation: %v", err)
	}

	zipBytes, err := BuildEvidenceZIP(EvidenceBundleInput{
		EnvelopeNo:   "ENV-2026-0001",
		VerifyCode:   "ES-ABCD-1234-EFGH",
		SignedPDF:    buildTestPDF([4]float64{0, 0, 595, 842}, [4]float64{}, 0, ""),
		CertPDF:      certPDF,
		ManifestJSON: []byte(`{"envelopeNo":"ENV-2026-0001"}`),
		SignatureB64: "dGVzdA==",
		PublicKeyPEM: "-----BEGIN PUBLIC KEY-----\ntest\n-----END PUBLIC KEY-----\n",
		SigningKeyID: "org-ed25519-1234567890ab",
	})
	if err != nil {
		t.Fatalf("BuildEvidenceZIP failed: %v", err)
	}

	zr, err := zip.NewReader(bytes.NewReader(zipBytes), int64(len(zipBytes)))
	if err != nil {
		t.Fatalf("open zip failed: %v", err)
	}
	names := make(map[string]bool)
	for _, f := range zr.File {
		names[f.Name] = true
	}
	for _, required := range []string{"signed.pdf", "audit-certificate.pdf", "manifest.json", "manifest.sig.b64", "public-key.pem", "VERIFY_README.txt"} {
		if !names[required] {
			t.Fatalf("missing %s in evidence ZIP", required)
		}
	}
}
