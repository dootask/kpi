package pdfops

import (
	"bytes"
	"fmt"
	"strings"
	"testing"
)

// buildSamplePDF constructs a real, ISO-32000 compliant multi-page PDF document
// with metadata and uncompressed repetitive content streams suitable for testing
// pdfcpu Encrypt, Decrypt, Optimize, Inspect, Merge, and Split operations.
func buildSamplePDF(pages int, title, author string, repetitivePadding int) []byte {
	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")

	offsets := make([]int, 0, pages*2+6)
	addObj := func(body string) int {
		id := len(offsets) + 1
		offsets = append(offsets, buf.Len())
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", id, body)
		return id
	}

	// Reserve IDs: 1=Catalog, 2=Pages, 3=Font, 4=Info, then page+content pairs.
	pageIDs := make([]int, 0, pages)
	firstPageObjID := 5

	kids := make([]string, 0, pages)
	for i := 0; i < pages; i++ {
		pid := firstPageObjID + i*2
		pageIDs = append(pageIDs, pid)
		kids = append(kids, fmt.Sprintf("%d 0 R", pid))
	}

	addObj("<< /Type /Catalog /Pages 2 0 R >>")
	addObj(fmt.Sprintf("<< /Type /Pages /Kids [ %s ] /Count %d >>", strings.Join(kids, " "), pages))
	addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
	addObj(fmt.Sprintf("<< /Title (%s) /Author (%s) /Creator (PDF Tools Test) /Producer (Go Unit Test) >>", title, author))

	padText := strings.Repeat("BT /F1 12 Tf 72 700 Td (Sample content line for PDF compression test) Tj ET\n", repetitivePadding)
	for i := 0; i < pages; i++ {
		contentID := pageIDs[i] + 1
		// A4 dimensions: 595.28 x 841.89 pt
		addObj(fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>", contentID))
		stream := fmt.Sprintf("BT /F1 18 Tf 72 760 Td (Page %d of %d - %s) Tj ET\n%s", i+1, pages, title, padText)
		addObj(fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(stream), stream))
	}

	xrefPos := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 %d\n0000000000 65535 f \n", len(offsets)+1)
	for _, off := range offsets {
		fmt.Fprintf(&buf, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&buf, "trailer\n<< /Size %d /Root 1 0 R /Info 4 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets)+1, xrefPos)
	return buf.Bytes()
}

func TestInspectRealPDF(t *testing.T) {
	pdf := buildSamplePDF(3, "Quarterly Report", "Alice", 2)

	res, err := Inspect(pdf, "report.pdf", "")
	if err != nil {
		t.Fatalf("Inspect failed: %v", err)
	}
	if !res.ValidRelaxed {
		t.Fatalf("expected ValidRelaxed=true, got err=%q", res.RelaxedError)
	}
	if res.PageCount != 3 {
		t.Fatalf("expected 3 pages, got %d", res.PageCount)
	}
	if res.Title != "Quarterly Report" || res.Author != "Alice" {
		t.Fatalf("unexpected metadata: title=%q author=%q", res.Title, res.Author)
	}
	if res.Encrypted {
		t.Fatalf("expected unencrypted PDF")
	}
	if len(res.PageSizes) == 0 || !strings.Contains(res.PageSizes[0].Label, "A4") {
		t.Fatalf("expected A4 page size, got %+v", res.PageSizes)
	}
}

func TestEncryptAndDecryptRoundTrip(t *testing.T) {
	pdf := buildSamplePDF(2, "Secret Contract", "Bob", 1)

	enc, err := Encrypt(pdf, EncryptOptions{
		UserPassword:  "open-123",
		OwnerPassword: "owner-456",
		AllowPrint:    true,
		AllowCopy:     false,
		AllowModify:   false,
		AllowAnnotate: true,
	})
	if err != nil {
		t.Fatalf("Encrypt failed: %v", err)
	}
	if len(enc.Data) == 0 || !IsPDFBytes(enc.Data) {
		t.Fatalf("encrypted output is not valid PDF bytes")
	}
	if enc.PageCount != 2 {
		t.Fatalf("expected PageCount=2, got %d", enc.PageCount)
	}

	// Inspecting encrypted PDF without password should detect encryption
	encInfoNoPW, err := Inspect(enc.Data, "secret.pdf", "")
	if err != nil {
		t.Fatalf("Inspect encrypted without pw returned unexpected error: %v", err)
	}
	if !encInfoNoPW.Encrypted {
		t.Fatalf("expected Encrypted=true when inspecting without password")
	}

	// Inspecting with correct user password should succeed and report Encrypted=true + 2 pages
	encInfoWithPW, err := Inspect(enc.Data, "secret.pdf", "open-123")
	if err != nil {
		t.Fatalf("Inspect encrypted with pw failed: %v", err)
	}
	if !encInfoWithPW.Encrypted || encInfoWithPW.PageCount != 2 {
		t.Fatalf("expected Encrypted=true & PageCount=2, got %+v", encInfoWithPW)
	}

	// Decrypt with wrong password must fail
	if _, err := Decrypt(enc.Data, "wrong-password"); err == nil {
		t.Fatalf("expected Decrypt with wrong password to fail")
	}

	// Decrypt with owner password must succeed and produce an unencrypted 2-page PDF
	dec, err := Decrypt(enc.Data, "owner-456")
	if err != nil {
		t.Fatalf("Decrypt failed: %v", err)
	}
	if dec.PageCount != 2 {
		t.Fatalf("expected decrypted PageCount=2, got %d", dec.PageCount)
	}

	decInfo, err := Inspect(dec.Data, "unlocked.pdf", "")
	if err != nil {
		t.Fatalf("Inspect decrypted PDF failed: %v", err)
	}
	if decInfo.Encrypted {
		t.Fatalf("expected Encrypted=false after Decrypt")
	}
	if decInfo.PageCount != 2 {
		t.Fatalf("expected 2 pages after Decrypt, got %d", decInfo.PageCount)
	}
}

func TestOptimizeCompressesRepetitiveStreams(t *testing.T) {
	// Heavy repetitive uncompressed stream should compress noticeably with pdfcpu Optimize
	pdf := buildSamplePDF(3, "Large Uncompressed Doc", "Carol", 80)

	opt, err := Optimize(pdf)
	if err != nil {
		t.Fatalf("Optimize failed: %v", err)
	}
	if opt.PageCount != 3 {
		t.Fatalf("expected 3 pages after Optimize, got %d", opt.PageCount)
	}
	if opt.OutputSize >= opt.OriginalSize {
		t.Fatalf("expected optimized size (%d) < original size (%d)", opt.OutputSize, opt.OriginalSize)
	}
	if opt.SavedBytes <= 0 || opt.SavedPercent <= 0 {
		t.Fatalf("expected positive savings, got bytes=%d pct=%.1f%%", opt.SavedBytes, opt.SavedPercent)
	}
}

func TestMergeAndSplitExtract(t *testing.T) {
	pdf1 := buildSamplePDF(2, "Part One", "Dan", 1)
	pdf2 := buildSamplePDF(3, "Part Two", "Dan", 1)

	merged, err := Merge([][]byte{pdf1, pdf2})
	if err != nil {
		t.Fatalf("Merge failed: %v", err)
	}
	if merged.PageCount != 5 {
		t.Fatalf("expected merged PageCount=5, got %d", merged.PageCount)
	}

	split, err := SplitExtract(merged.Data, "1,3-4")
	if err != nil {
		t.Fatalf("SplitExtract failed: %v", err)
	}
	if split.PageCount != 3 {
		t.Fatalf("expected extracted PageCount=3, got %d", split.PageCount)
	}
}

func TestRejectInvalidPDF(t *testing.T) {
	if _, err := Optimize([]byte("not a pdf file")); err == nil {
		t.Fatalf("expected error for non-PDF input")
	}
	if _, err := Encrypt([]byte("hello"), EncryptOptions{UserPassword: "123"}); err == nil {
		t.Fatalf("expected error for non-PDF input in Encrypt")
	}
}
