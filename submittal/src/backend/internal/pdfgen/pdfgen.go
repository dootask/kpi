package pdfgen

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
)

// BuildWatermarkedPackagePDF generates a deterministic, self-contained PDF 1.4
// distribution package with a diagonal watermark and structured technical
// submittal approval metadata. Returns raw PDF bytes and hex SHA-256 digest.
func BuildWatermarkedPackagePDF(title string, watermark string, lines []string) ([]byte, string) {
	var stream bytes.Buffer

	// Subtle diagonal watermark rendered behind body text
	wm := escapePDFText(watermark)
	if wm == "" {
		wm = "CONTROLLED ISSUE"
	}
	stream.WriteString("q\n")
	stream.WriteString("0.86 0.88 0.90 rg\n")
	stream.WriteString("BT\n")
	stream.WriteString("/F1 26 Tf\n")
	// 35-degree rotation matrix centered across A4 page
	stream.WriteString("0.82 0.57 -0.57 0.82 95 280 Tm\n")
	stream.WriteString(fmt.Sprintf("(%s) Tj\n", wm))
	stream.WriteString("ET\n")
	stream.WriteString("Q\n")

	// Top controlled banner strip
	stream.WriteString("q\n")
	stream.WriteString("0.93 0.96 0.91 rg\n")
	stream.WriteString("36 780 523 36 re f\n")
	stream.WriteString("Q\n")

	// Title and structured metadata lines
	stream.WriteString("0.12 0.14 0.16 rg\n")
	stream.WriteString("BT\n")
	stream.WriteString("/F1 13 Tf\n")
	stream.WriteString("48 794 Td\n")
	stream.WriteString(fmt.Sprintf("(%s) Tj\n", escapePDFText(title)))
	stream.WriteString("/F1 9 Tf\n")
	stream.WriteString("0 -32 Td\n")

	y := 762
	for _, line := range lines {
		if y < 56 {
			break
		}
		cleaned := escapePDFText(line)
		stream.WriteString(fmt.Sprintf("(%s) Tj\n0 -15 Td\n", cleaned))
		y -= 15
	}

	// Footer watermark stamp
	stream.WriteString("ET\n")
	stream.WriteString("0.45 0.48 0.52 rg\n")
	stream.WriteString("BT\n")
	stream.WriteString("/F1 8 Tf\n")
	stream.WriteString("48 30 Td\n")
	stream.WriteString(fmt.Sprintf("(WATERMARK: %s) Tj\n", wm))
	stream.WriteString("ET\n")

	content := stream.Bytes()

	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n")

	offsets := make([]int, 6)
	writeObj := func(id int, body string) {
		offsets[id] = buf.Len()
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", id, body)
	}

	writeObj(1, "<< /Type /Catalog /Pages 2 0 R >>")
	writeObj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
	writeObj(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>")
	writeObj(4, fmt.Sprintf("<< /Length %d >>\nstream\n%sendstream", len(content), string(content)))
	writeObj(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

	xrefPos := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 6\n0000000000 65535 f \n")
	for i := 1; i <= 5; i++ {
		fmt.Fprintf(&buf, "%010d 00000 n \n", offsets[i])
	}
	fmt.Fprintf(&buf, "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", xrefPos)

	pdfBytes := buf.Bytes()
	sum := sha256.Sum256(pdfBytes)
	return pdfBytes, hex.EncodeToString(sum[:])
}

func escapePDFText(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r == '\\' {
			b.WriteString("\\\\")
		} else if r == '(' {
			b.WriteString("\\(")
		} else if r == ')' {
			b.WriteString("\\)")
		} else if r >= 32 && r <= 126 {
			b.WriteRune(r)
		} else if r == '\t' || r == '\n' || r == '\r' {
			b.WriteByte(' ')
		} else {
			fmt.Fprintf(&b, "U+%04X", r)
		}
	}
	out := b.String()
	if len(out) > 105 {
		out = out[:102] + "..."
	}
	return out
}
