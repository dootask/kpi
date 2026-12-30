package qa

import "testing"

func TestQABlockingCases(t *testing.T) {
	rules := DefaultRuleConfig()

	// 1. Source "你好 {name}" missing {name} -> hard error
	res := Evaluate(CheckInput{
		Source: "你好 {name}",
		Target: "Hello",
		Locale: "en-US",
		Rules:  rules,
	})
	if res.Passed || res.HardErrors == 0 {
		t.Fatalf("expected missing {name} to fail with hard error, got %+v", res)
	}

	// 2. Printf mismatch
	resPrintf := Evaluate(CheckInput{
		Source: "订单 %1$s 共 %2$d 件",
		Target: "Order %1$s total %2$s items",
		Locale: "en-US",
		Rules:  rules,
	})
	if resPrintf.Passed || resPrintf.HardErrors == 0 {
		t.Fatalf("expected printf type mismatch hard error, got %+v", resPrintf)
	}

	// 3. Unpaired HTML tag
	resHTML := Evaluate(CheckInput{
		Source: "标准运费：<b>{amount}</b>",
		Target: "Shipping: <b>{amount}",
		Locale: "en-US",
		Rules:  rules,
	})
	if resHTML.Passed || resHTML.HardErrors == 0 {
		t.Fatalf("expected HTML tag error, got %+v", resHTML)
	}

	// 4. Required plural form missing for en-US (needs one & other)
	resPlural := Evaluate(CheckInput{
		Source:        "%d item",
		PluralSource:  "%d items",
		PluralTargets: map[string]string{"one": "%d item"},
		Locale:        "en-US",
		Rules:         rules,
	})
	if resPlural.Passed || resPlural.HardErrors == 0 {
		t.Fatalf("expected missing plural form hard error, got %+v", resPlural)
	}

	// 5. Soft warning (trailing whitespace) passes hard gate but emits soft warning
	resWarn := Evaluate(CheckInput{
		Source: "你好 {name}",
		Target: "Hello {name} ",
		Locale: "en-US",
		Rules:  rules,
	})
	if !resWarn.Passed || resWarn.HardErrors != 0 || resWarn.SoftWarnings == 0 {
		t.Fatalf("expected soft warning only, got %+v", resWarn)
	}
}
