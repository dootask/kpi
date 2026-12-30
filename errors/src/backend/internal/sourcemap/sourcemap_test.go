package sourcemap

import "testing"

func TestOfflineSourceMapV3Resolve(t *testing.T) {
	raw := []byte(`{
		"version": 3,
		"file": "checkout.min.js",
		"sources": ["src/checkout/orderSubmit.ts"],
		"sourcesContent": ["line1\nline2\nline3\nline4\nline5\nexport function submitOrder() { throw new Error('ERR_ORDER_409'); }\nexport function lockInventory() {}"],
		"names": ["submitOrder", "lockInventory"],
		"mappings": "AAKMA,8BAAIC"
	}`)
	c, err := Parse(raw)
	if err != nil {
		t.Fatalf("Parse failed: %v", err)
	}
	loc, ok := c.Resolve(1, 1)
	if !ok {
		t.Fatalf("expected resolution for (1,1)")
	}
	if loc.Source != "src/checkout/orderSubmit.ts" || loc.Name != "submitOrder" || loc.Line != 6 {
		t.Fatalf("unexpected resolved location: %+v", loc)
	}
	if loc.ContextLine == "" {
		t.Fatalf("expected source context snippet from sourcesContent")
	}
}
