package pdfgen

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
)

// BuildReportPDF generates a valid, self-contained, deterministic PDF 1.4 snapshot
// for a field service report and returns the raw PDF bytes and its hex SHA-256 digest.
func BuildReportPDF(title string, lines []string) ([]byte, string) {
	var stream bytes.Buffer
	stream.WriteString("BT\n")
	stream.WriteString("/F1 14 Tf\n")
	stream.WriteString("48 790 Td\n")
	stream.WriteString(fmt.Sprintf("(%s) Tj\n", escapePDFText(title)))
	stream.WriteString("/F1 10 Tf\n")
	stream.WriteString("0 -24 Td\n")

	y := 766
	for _, line := range lines {
		if y < 56 {
			break
		}
		cleaned := escapePDFText(line)
		stream.WriteString(fmt.Sprintf("(%s) Tj\n0 -15 Td\n", cleaned))
		y -= 15
	}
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
			// Represent non-ASCII deterministically in ASCII-safe UTF-8 tag so Type1 Helvetica never corrupts PDF syntax
			fmt.Fprintf(&b, "U+%04X", r)
		}
	}
	out := b.String()
	if len(out) > 105 {
		out = out[:102] + "..."
	}
	return out
}
