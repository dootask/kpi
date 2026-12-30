package matcher

import (
	"fmt"
	"testing"

	"github.com/dootask/reconcile/internal/model"
)

func TestBoundedComboLimitAndExactFXRatio(t *testing.T) {
	line := &model.BankLine{
		ID:             "bl-cap",
		TxDate:         "2026-12-20",
		Direction:      model.DirectionIn,
		AmountCents:    100000,
		RemainingCents: 100000,
		Currency:       "CNY",
		Counterparty:   "测试客户",
		Status:         model.LineStatusPending,
	}
	items := make([]model.OpenItem, 25)
	for i := range items {
		items[i] = model.OpenItem{
			ID:             fmt.Sprintf("oi-%02d", i),
			DocNo:          fmt.Sprintf("DOC-%02d", i),
			TxDate:         "2026-12-20",
			Direction:      model.DirectionIn,
			AmountCents:    30000 + int64(i)*100,
			RemainingCents: 30000 + int64(i)*100,
			Currency:       "CNY",
			Counterparty:   "测试客户",
			Status:         model.ItemStatusOpen,
		}
	}
	sug := SuggestForLine(line, items, nil, nil, nil, SuggestOptions{})
	if !sug.ComboLimitReached {
		t.Fatal("expected ComboLimitReached=true when pool exceeds 20 candidates")
	}

	// Exact math/big ratio check: 10000 cents * 72345 / 10000 = 72345 cents
	conv, err := model.ApplyExactRatio(10000, 72345, 10000)
	if err != nil || conv != 72345 {
		t.Fatalf("ApplyExactRatio got %d, err=%v; want 72345", conv, err)
	}
}
