package media

import "testing"

func TestRejectActiveContentAndNormalizeName(t *testing.T) {
	if _, err := ValidateDeclaredUpload("evil.html", "text/html"); err == nil {
		t.Fatalf("expected html upload rejected")
	}
	if _, err := ValidateDeclaredUpload("vector.svg", "image/svg+xml"); err == nil {
		t.Fatalf("expected svg upload rejected")
	}
	if _, _, err := SniffBytes([]byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`)); err == nil {
		t.Fatalf("expected disguised svg magic bytes rejected")
	}
	if _, _, err := SniffBytes([]byte(`<!DOCTYPE html><html><body>hi</body></html>`)); err == nil {
		t.Fatalf("expected disguised html magic bytes rejected")
	}

	got := NormalizeAssetBaseName("Hero_Launch_Banner_v3_final.png")
	if got != "hero launch banner" {
		t.Fatalf("unexpected normalized name: %q", got)
	}
	if SanitizeCSVCell("=SUM(A1:A2)") != "'=SUM(A1:A2)" {
		t.Fatalf("expected CSV formula injection neutralized")
	}
}
