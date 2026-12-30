package fingerprint

import (
	"strings"
	"testing"

	"github.com/dootask/errors/internal/model"
)

func TestNormalizePreservesBusinessErrorCode(t *testing.T) {
	a := NormalizeText("ERR_ORDER_409: conflict on order ord-90821455 trace 550e8400-e29b-41d4-a716-446655440000 addr 0x7ffee4b2")
	b := NormalizeText("ERR_ORDER_409: conflict on order ord-11223344 trace 6ba7b810-9dad-11d1-80b4-00c04fd430c8 addr 0x1a2b3c4d")

	if a != b {
		t.Fatalf("expected identical normalized text:\n  a=%s\n  b=%s", a, b)
	}
	if !strings.Contains(a, "ERR_ORDER_409") {
		t.Fatalf("business error code ERR_ORDER_409 was stripped: %s", a)
	}
	if strings.Contains(a, "90821455") || strings.Contains(a, "550e8400") || strings.Contains(a, "0x7ffee4b2") {
		t.Fatalf("noise tokens were not stripped: %s", a)
	}
}

func TestComputeStableFingerprintIgnoresFrameworkFrames(t *testing.T) {
	frames1 := []model.StackFrame{
		{Filename: "src/checkout/orderSubmit.ts", Function: "submitOrder", Line: 42, InApp: true},
		{Filename: "src/checkout/lock.ts", Function: "lockInventory", Line: 19, InApp: true},
		{Filename: "node_modules/react-dom/index.js", Function: "invokeA", Line: 100, InApp: false},
	}
	frames2 := []model.StackFrame{
		{Filename: "src/checkout/orderSubmit.ts", Function: "submitOrder", Line: 42, InApp: true},
		{Filename: "src/checkout/lock.ts", Function: "lockInventory", Line: 19, InApp: true},
		{Filename: "node_modules/react-dom/index.js", Function: "invokeB", Line: 250, InApp: false},
	}

	r1 := Compute("OrderConflictError", "", "ERR_ORDER_409 order 10001", frames1)
	r2 := Compute("OrderConflictError", "", "ERR_ORDER_409 order 99999", frames2)
	if r1.Fingerprint != r2.Fingerprint {
		t.Fatalf("expected same fingerprint for identical in-app frames, got %s vs %s", r1.Fingerprint, r2.Fingerprint)
	}
	if r1.ErrorCode != "ERR_ORDER_409" {
		t.Fatalf("expected extracted code ERR_ORDER_409, got %q", r1.ErrorCode)
	}
}
