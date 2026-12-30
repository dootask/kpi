package format

import (
	"bytes"
	"errors"
	"strings"
	"testing"
)

func TestJSONLiteralDotKeyVsNestedPath(t *testing.T) {
	raw := []byte("{\n  \"a.b\": \"literal dot value\",\n  \"a\": {\n    \"b\": \"nested path value\"\n  }\n}\n")
	pf, err := ParseJSON(raw)
	if err != nil {
		t.Fatalf("ParseJSON failed: %v", err)
	}
	if len(pf.Entries) != 2 {
		t.Fatalf("expected 2 entries, got %d", len(pf.Entries))
	}
	if pf.Entries[0].KeyPath != "a.b" || pf.Entries[1].KeyPath != "a/b" {
		t.Fatalf("expected key paths a.b and a/b, got %q and %q", pf.Entries[0].KeyPath, pf.Entries[1].KeyPath)
	}
	if len(pf.SameLeafCollisions) == 0 {
		t.Fatalf("expected dot/nested collision warning to be reported")
	}

	// Unmodified round-trip must be byte-for-byte identical
	outSame, err := ExportJSON(raw, map[string]string{
		"a.b": "literal dot value",
		"a/b": "nested path value",
	})
	if err != nil {
		t.Fatalf("ExportJSON same failed: %v", err)
	}
	if !bytes.Equal(outSame, raw) {
		t.Fatalf("unmodified JSON export differed:\ngot:  %q\nwant: %q", outSame, raw)
	}

	// Translate ONLY literal "a.b", verify nested "a/b" stays untouched and structure is not flattened
	outMod, err := ExportJSON(raw, map[string]string{
		"a.b": "字面键译文",
	})
	if err != nil {
		t.Fatalf("ExportJSON modified failed: %v", err)
	}
	pf2, err := ParseJSON(outMod)
	if err != nil {
		t.Fatalf("re-parse modified JSON failed: %v", err)
	}
	if pf2.Entries[0].KeyPath != "a.b" || pf2.Entries[0].Source != "字面键译文" {
		t.Fatalf("literal key translation lost: %+v", pf2.Entries[0])
	}
	if pf2.Entries[1].KeyPath != "a/b" || pf2.Entries[1].Source != "nested path value" {
		t.Fatalf("nested key was altered: %+v", pf2.Entries[1])
	}
}

func TestJSONLosslessRoundTripBOMAndCRLFAndEscapes(t *testing.T) {
	raw := append([]byte{0xEF, 0xBB, 0xBF}, []byte("{\r\n  \"hello\": \"\\u4f60\\u597d {name}\",\r\n  \"meta_num\": 42,\r\n  \"tags\": [\"a\", \"b\"]\r\n}\r\n")...)
	pf, err := ParseJSON(raw)
	if err != nil {
		t.Fatalf("ParseJSON failed: %v", err)
	}
	if !pf.HasBOM || pf.LineEnding != "\r\n" {
		t.Fatalf("expected BOM=true and CRLF, got BOM=%v EOL=%q", pf.HasBOM, pf.LineEnding)
	}
	if len(pf.UnknownNodes) != 2 {
		t.Fatalf("expected 2 read-only unknown nodes, got %v", pf.UnknownNodes)
	}
	out, err := ExportJSON(raw, map[string]string{"hello": "你好 {name}"})
	if err != nil {
		t.Fatalf("ExportJSON failed: %v", err)
	}
	if !bytes.Equal(out, raw) {
		t.Fatalf("byte-for-byte JSON round-trip failed:\ngot:  %q\nwant: %q", out, raw)
	}
}

func TestYAMLLosslessRoundTripCommentsAndFormatting(t *testing.T) {
	raw := append([]byte{0xEF, 0xBB, 0xBF}, []byte("# File header comment\r\ncheckout:\r\n  # Greeting shown at top\r\n  greeting: \"你好 {name}\" # inline note\r\n  retries: 3\r\n")...)
	pf, err := ParseYAML(raw)
	if err != nil {
		t.Fatalf("ParseYAML failed: %v", err)
	}
	if len(pf.Entries) != 1 || pf.Entries[0].KeyPath != "checkout/greeting" {
		t.Fatalf("unexpected YAML entries: %+v", pf.Entries)
	}

	// Unmodified round-trip must be byte-for-byte identical
	outSame, err := ExportYAML(raw, map[string]string{"checkout/greeting": "你好 {name}"})
	if err != nil {
		t.Fatalf("ExportYAML same failed: %v", err)
	}
	if !bytes.Equal(outSame, raw) {
		t.Fatalf("byte-for-byte YAML round-trip failed:\ngot:  %q\nwant: %q", outSame, raw)
	}

	// Modified export must preserve comments, BOM, CRLF, and non-string nodes
	outMod, err := ExportYAML(raw, map[string]string{"checkout/greeting": "Hello {name}"})
	if err != nil {
		t.Fatalf("ExportYAML mod failed: %v", err)
	}
	if !bytes.HasPrefix(outMod, utf8BOM) {
		t.Fatalf("expected UTF-8 BOM preserved in modified YAML")
	}
	s := string(outMod)
	if !strings.Contains(s, "# File header comment") || !strings.Contains(s, "# Greeting shown at top") || !strings.Contains(s, "Hello {name}") || !strings.Contains(s, "retries: 3") {
		t.Fatalf("YAML comments or nodes lost on export:\n%s", s)
	}
}

func TestPOLosslessRoundTripCommentsAndPlurals(t *testing.T) {
	raw := []byte("# Translator header\nmsgid \"\"\nmsgstr \"\"\n\"Content-Type: text/plain; charset=UTF-8\\n\"\n\n#. Cart item count\n#: cart.go:42\nmsgid \"%d item\"\nmsgid_plural \"%d items\"\nmsgstr[0] \"%d 件商品\"\nmsgstr[1] \"%d 件商品\"\n\nmsgctxt \"btn\"\nmsgid \"Pay\"\nmsgstr \"立即支付\"\n")
	pf, err := ParsePO(raw)
	if err != nil {
		t.Fatalf("ParsePO failed: %v", err)
	}
	if len(pf.Entries) != 2 {
		t.Fatalf("expected 2 PO entries, got %d", len(pf.Entries))
	}

	// Unmodified round-trip must be byte-for-byte identical
	outSame, err := ExportPO(raw,
		map[string]string{"btn::Pay": "立即支付"},
		map[string]map[string]string{"%d item": {"0": "%d 件商品", "1": "%d 件商品"}},
	)
	if err != nil {
		t.Fatalf("ExportPO same failed: %v", err)
	}
	if !bytes.Equal(outSame, raw) {
		t.Fatalf("byte-for-byte PO round-trip failed:\ngot:  %q\nwant: %q", outSame, raw)
	}

	// Modified export updates only target msgstr while preserving comments and other entries
	outMod, err := ExportPO(raw, map[string]string{"btn::Pay": "Pay Now"}, nil)
	if err != nil {
		t.Fatalf("ExportPO mod failed: %v", err)
	}
	if !strings.Contains(string(outMod), "#. Cart item count") || !strings.Contains(string(outMod), `msgstr "Pay Now"`) {
		t.Fatalf("PO export lost comments or translation:\n%s", string(outMod))
	}
}

func TestXLIFFLosslessRoundTripAndXXEAndDepthRejection(t *testing.T) {
	raw := []byte("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\r\n<xliff version=\"1.2\">\r\n  <file original=\"app.strings\" source-language=\"zh-CN\" target-language=\"en-US\" datatype=\"plaintext\">\r\n    <body>\r\n      <trans-unit id=\"u1\" resname=\"greeting\">\r\n        <source>你好 {name}</source>\r\n        <target state=\"translated\">Hello {name}</target>\r\n        <note>Top banner</note>\r\n      </trans-unit>\r\n    </body>\r\n  </file>\r\n</xliff>\r\n")
	pf, err := ParseXLIFF(raw)
	if err != nil {
		t.Fatalf("ParseXLIFF failed: %v", err)
	}
	if len(pf.Entries) != 1 || pf.Entries[0].KeyPath != "u1" {
		t.Fatalf("unexpected XLIFF entries: %+v", pf.Entries)
	}

	// Unmodified round-trip must be byte-for-byte identical
	outSame, err := ExportXLIFF(raw, map[string]string{"u1": "Hello {name}"})
	if err != nil {
		t.Fatalf("ExportXLIFF same failed: %v", err)
	}
	if !bytes.Equal(outSame, raw) {
		t.Fatalf("byte-for-byte XLIFF round-trip failed:\ngot:  %q\nwant: %q", outSame, raw)
	}

	// XXE rejection
	xxe := []byte(`<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><xliff version="1.2"><file><body><trans-unit id="1"><source>&xxe;</source></trans-unit></body></file></xliff>`)
	if _, err := ParseXLIFF(xxe); !errors.Is(err, ErrXXEDetected) {
		t.Fatalf("expected ErrXXEDetected for XXE payload, got %v", err)
	}

	// Deep nesting rejection for JSON, YAML, and XLIFF (> 64 levels)
	deepJSON := []byte(strings.Repeat(`{"a":`, 70) + `"x"` + strings.Repeat(`}`, 70))
	if _, err := ParseJSON(deepJSON); !errors.Is(err, ErrNestingTooDeep) {
		t.Fatalf("expected ErrNestingTooDeep for deep JSON, got %v", err)
	}

	var deepYAMLBuf strings.Builder
	for i := 0; i < 70; i++ {
		deepYAMLBuf.WriteString(strings.Repeat("  ", i) + "a:\n")
	}
	deepYAMLBuf.WriteString(strings.Repeat("  ", 70) + "leaf: \"x\"\n")
	if _, err := ParseYAML([]byte(deepYAMLBuf.String())); !errors.Is(err, ErrNestingTooDeep) {
		t.Fatalf("expected ErrNestingTooDeep for deep YAML, got %v", err)
	}

	deepXML := []byte(`<xliff>` + strings.Repeat(`<g>`, 70) + `x` + strings.Repeat(`</g>`, 70) + `</xliff>`)
	if _, err := ParseXLIFF(deepXML); !errors.Is(err, ErrNestingTooDeep) {
		t.Fatalf("expected ErrNestingTooDeep for deep XLIFF, got %v", err)
	}
}
