package matcher

import (
	"database/sql"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/reconcile/internal/model"
)

const (
	MaxComboCandidates = 20
	MaxComboItems      = 4
	ComboTimeBudget    = 150 * time.Millisecond
	DefaultDateWindow  = 14
)

var feeHintRegex = regexp.MustCompile(`(?:手续费|费|fee)[:：\s]*([0-9]+(?:\.[0-9]{1,2})?)`)

type ScoreReason struct {
	Factor string `json:"factor"`
	Points int    `json:"points"`
	Detail string `json:"detail"`
}

type MatchCandidate struct {
	OpenItemIDs         []string      `json:"open_item_ids"`
	OpenItems           []model.OpenItem `json:"open_items"`
	MatchType           string        `json:"match_type"` // 1:1 | 1:N | partial | fee_adjusted
	Score               int           `json:"score"`
	Reasons             []ScoreReason `json:"reasons"`
	SumOpenItemsCents   int64         `json:"sum_open_items_cents"`
	LineRemainingCents  int64         `json:"line_remaining_cents"`
	VarianceCents       int64         `json:"variance_cents"` // LineRemaining - SumOpenItems (e.g., 997 - 1000 = -300 -> fee adjustment -300)
	SuggestedAdjCat     string        `json:"suggested_adjustment_category,omitempty"`
	SuggestedAdjCents   int64         `json:"suggested_adjustment_cents,omitempty"`
	SameCurrency        bool          `json:"same_currency"`
}

type InternalTransferCandidate struct {
	PairLineID      string `json:"pair_line_id"`
	PairAccountID   string `json:"pair_account_id"`
	PairAccountName string `json:"pair_account_name"`
	PairTxDate      string `json:"pair_tx_date"`
	AmountCents     int64  `json:"amount_cents"`
	Currency        string `json:"currency"`
	Memo            string `json:"memo"`
	Score           int    `json:"score"`
}

type LineSuggestion struct {
	BankLineID         string                      `json:"bank_line_id"`
	BankLine           *model.BankLine             `json:"bank_line,omitempty"`
	Candidates         []MatchCandidate            `json:"candidates"`
	TransferCandidates []InternalTransferCandidate `json:"transfer_candidates,omitempty"`
	AutoConfirmable    bool                        `json:"auto_confirmable"`
	Ambiguous          bool                        `json:"ambiguous"`
	NonZeroVariance    bool                        `json:"non_zero_variance"`
	ComboLimitReached  bool                        `json:"combo_limit_reached"`
	BlockReason        string                      `json:"block_reason,omitempty"`
}

type SuggestOptions struct {
	DateWindowDays int
	MaxResults     int
}

func absInt64(v int64) int64 {
	if v < 0 {
		return -v
	}
	return v
}

func parseDateSafe(s string) (time.Time, bool) {
	t, err := time.Parse("2006-01-02", strings.TrimSpace(s))
	return t, err == nil
}

func daysBetween(a, b string) (int, bool) {
	ta, okA := parseDateSafe(a)
	tb, okB := parseDateSafe(b)
	if !okA || !okB {
		return 0, false
	}
	diff := int(ta.Sub(tb).Hours() / 24)
	if diff < 0 {
		diff = -diff
	}
	return diff, true
}

func extractFeeHintCents(memo string, minorUnit int) int64 {
	m := feeHintRegex.FindStringSubmatch(strings.ToLower(memo))
	if len(m) < 2 {
		return 0
	}
	val, err := strconv.ParseFloat(m[1], 64)
	if err != nil || val <= 0 {
		return 0
	}
	scale := 1.0
	for i := 0; i < minorUnit; i++ {
		scale *= 10
	}
	return int64(val*scale + 0.5)
}

func applyAlias(cp string, aliases map[string]string) string {
	key := strings.ToLower(strings.TrimSpace(cp))
	if mapped, ok := aliases[key]; ok {
		return mapped
	}
	return strings.TrimSpace(cp)
}

func counterpartyMatches(a, b string) bool {
	na := strings.ToLower(strings.TrimSpace(a))
	nb := strings.ToLower(strings.TrimSpace(b))
	if na == "" || nb == "" {
		return false
	}
	return na == nb || strings.Contains(na, nb) || strings.Contains(nb, na)
}

func refMatches(line *model.BankLine, item *model.OpenItem) (bool, string) {
	memoUpper := strings.ToUpper(line.Memo + " " + line.MemoClean + " " + line.BankTxNo + " " + line.BusinessRef)
	if item.DocNo != "" && strings.Contains(memoUpper, strings.ToUpper(item.DocNo)) {
		return true, item.DocNo
	}
	if item.OrderNo != "" && strings.Contains(memoUpper, strings.ToUpper(item.OrderNo)) {
		return true, item.OrderNo
	}
	if item.ExternalRef != "" && strings.Contains(memoUpper, strings.ToUpper(item.ExternalRef)) {
		return true, item.ExternalRef
	}
	return false, ""
}

// SuggestForLine runs the explainable bounded matching engine for a single bank line.
func SuggestForLine(
	line *model.BankLine,
	allOpenItems []model.OpenItem,
	rules []model.Rule,
	otherLines []model.BankLine,
	accountNames map[string]string,
	opts SuggestOptions,
) LineSuggestion {
	res := LineSuggestion{
		BankLineID: line.ID,
		BankLine:   line,
		Candidates: []MatchCandidate{},
	}
	if line.RemainingCents <= 0 || line.Status == model.LineStatusReconciled || line.Status == model.LineStatusLocked {
		res.BlockReason = "already_reconciled"
		return res
	}

	windowDays := opts.DateWindowDays
	if windowDays <= 0 {
		windowDays = DefaultDateWindow
	}
	aliases := make(map[string]string)
	var feeMaxCents int64 = 50000 // default 500.00 cap for fee detection
	for _, r := range rules {
		if !r.Enabled {
			continue
		}
		switch r.RuleType {
		case "alias":
			if r.Pattern != "" && r.TargetValue != "" {
				aliases[strings.ToLower(strings.TrimSpace(r.Pattern))] = strings.TrimSpace(r.TargetValue)
			}
		case "date_window":
			if opts.DateWindowDays <= 0 && r.DateWindowDays > 0 {
				windowDays = r.DateWindowDays
			}
		case "fee_extract":
			if r.FeeMaxCents > 0 {
				feeMaxCents = r.FeeMaxCents
			}
		}
	}

	lineCP := applyAlias(line.CounterpartyClean, aliases)
	if lineCP == "" {
		lineCP = applyAlias(line.Counterparty, aliases)
	}
	feeHint := extractFeeHintCents(line.Memo, model.CurrencyMinorUnit(line.Currency))

	// Step 1: Filter candidate pool strictly by same currency + same direction + remaining > 0 + date window
	type scoredItem struct {
		item       model.OpenItem
		baseScore  int
		reasons    []ScoreReason
		refMatched bool
	}
	var pool []scoredItem

	for _, oi := range allOpenItems {
		if oi.Status != model.ItemStatusOpen && oi.Status != model.ItemStatusPartial {
			continue
		}
		if oi.RemainingCents <= 0 {
			continue
		}
		// Strict v1 invariant: NO automatic cross-currency matching!
		if !strings.EqualFold(oi.Currency, line.Currency) {
			continue
		}
		if oi.Direction != line.Direction {
			continue
		}
		days, okDays := daysBetween(line.TxDate, oi.TxDate)
		if okDays && days > windowDays {
			// Still allow if explicit doc/order reference matches inside memo
			if okRef, _ := refMatches(line, &oi); !okRef {
				continue
			}
		}

		var reasons []ScoreReason
		score := 0
		refOK, refStr := refMatches(line, &oi)
		if refOK {
			score += 50
			reasons = append(reasons, ScoreReason{Factor: "business_ref", Points: 50, Detail: "Ref " + refStr})
		}
		oiCP := applyAlias(oi.CounterpartyClean, aliases)
		if oiCP == "" {
			oiCP = applyAlias(oi.Counterparty, aliases)
		}
		if counterpartyMatches(lineCP, oiCP) {
			score += 20
			reasons = append(reasons, ScoreReason{Factor: "counterparty", Points: 20, Detail: oiCP})
		}
		if okDays {
			if days <= 3 {
				score += 10
				reasons = append(reasons, ScoreReason{Factor: "date_window", Points: 10, Detail: fmt.Sprintf("±%dd", days)})
			} else if days <= 7 {
				score += 5
				reasons = append(reasons, ScoreReason{Factor: "date_window", Points: 5, Detail: fmt.Sprintf("±%dd", days)})
			}
		}
		pool = append(pool, scoredItem{
			item:       oi,
			baseScore:  score,
			reasons:    reasons,
			refMatched: refOK,
		})
	}

	// Step 2: Score 1:1 candidates
	var candidates []MatchCandidate
	for _, si := range pool {
		diff := line.RemainingCents - si.item.RemainingCents
		absDiff := absInt64(diff)
		candScore := si.baseScore
		reasons := append([]ScoreReason{}, si.reasons...)
		matchType := "1:1"
		adjCat := ""
		var adjCents int64

		if diff == 0 {
			candScore += 30
			reasons = append(reasons, ScoreReason{Factor: "exact_amount", Points: 30, Detail: "Exact match"})
		} else if line.Direction == model.DirectionIn && diff < 0 && absDiff <= feeMaxCents && (feeHint > 0 && absDiff == feeHint || absDiff*100 <= si.item.RemainingCents*5) {
			candScore += 22
			matchType = "fee_adjusted"
			adjCat = "bank_fee"
			adjCents = diff // negative adjustment, e.g. -300
			reasons = append(reasons, ScoreReason{Factor: "fee_variance", Points: 22, Detail: fmt.Sprintf("Fee %s", model.FormatMinorUnits(absDiff, model.CurrencyMinorUnit(line.Currency)))})
		} else if absDiff <= 10 { // tiny rounding <= 0.10
			candScore += 18
			matchType = "fee_adjusted"
			adjCat = "rounding"
			adjCents = diff
			reasons = append(reasons, ScoreReason{Factor: "rounding", Points: 18, Detail: fmt.Sprintf("Diff %d", diff)})
		} else if si.refMatched || si.baseScore >= 25 {
			matchType = "partial"
			candScore += 5
			reasons = append(reasons, ScoreReason{Factor: "partial_candidate", Points: 5, Detail: "Partial settlement option"})
		} else {
			continue
		}

		if candScore < 25 {
			continue
		}
		candidates = append(candidates, MatchCandidate{
			OpenItemIDs:        []string{si.item.ID},
			OpenItems:          []model.OpenItem{si.item},
			MatchType:          matchType,
			Score:              candScore,
			Reasons:            reasons,
			SumOpenItemsCents:  si.item.RemainingCents,
			LineRemainingCents: line.RemainingCents,
			VarianceCents:      diff,
			SuggestedAdjCat:    adjCat,
			SuggestedAdjCents:  adjCents,
			SameCurrency:       true,
		})
	}

	// Step 3: Bounded 1:N combination search (max 20 candidates, max 4 items, 150ms time budget)
	if len(pool) >= 2 {
		sort.SliceStable(pool, func(i, j int) bool {
			if pool[i].baseScore != pool[j].baseScore {
				return pool[i].baseScore > pool[j].baseScore
			}
			return pool[i].item.RemainingCents > pool[j].item.RemainingCents
		})
		comboPool := pool
		if len(comboPool) > MaxComboCandidates {
			comboPool = comboPool[:MaxComboCandidates]
			res.ComboLimitReached = true
		}

		deadline := time.Now().Add(ComboTimeBudget)
		var picked []int
		var dfs func(start int, sum int64, baseScoreSum int, refAny bool)
		dfs = func(start int, sum int64, baseScoreSum int, refAny bool) {
			if time.Now().After(deadline) {
				res.ComboLimitReached = true
				return
			}
			if len(picked) >= 2 {
				diff := line.RemainingCents - sum
				absDiff := absInt64(diff)
				matched := false
				adjCat := ""
				var adjCents int64
				matchType := "1:N"
				bonus := 0

				if diff == 0 {
					matched = true
					bonus = 30
				} else if line.Direction == model.DirectionIn && diff < 0 && absDiff <= feeMaxCents &&
					((feeHint > 0 && absDiff == feeHint) || (refAny && absDiff*100 <= sum*5)) {
					matched = true
					matchType = "fee_adjusted"
					adjCat = "bank_fee"
					adjCents = diff // e.g., 99700 - 100000 = -300
					bonus = 24
					if feeHint > 0 && absDiff == feeHint {
						bonus += 6
					}
				} else if absDiff <= 10 && refAny {
					matched = true
					matchType = "fee_adjusted"
					adjCat = "rounding"
					adjCents = diff
					bonus = 18
				}

				if matched {
					avgBase := baseScoreSum / len(picked)
					score := avgBase + bonus
					ids := make([]string, len(picked))
					items := make([]model.OpenItem, len(picked))
					for k, idx := range picked {
						ids[k] = comboPool[idx].item.ID
						items[k] = comboPool[idx].item
					}
					reasons := []ScoreReason{
						{Factor: "combo_match", Points: bonus, Detail: fmt.Sprintf("%d items sum %s", len(picked), model.FormatMinorUnits(sum, model.CurrencyMinorUnit(line.Currency)))},
					}
					if refAny {
						reasons = append(reasons, ScoreReason{Factor: "business_ref", Points: 50, Detail: "Shared order/doc ref"})
					}
					if adjCat != "" {
						reasons = append(reasons, ScoreReason{Factor: adjCat, Points: 0, Detail: fmt.Sprintf("Suggested %s %s", adjCat, model.FormatMinorUnits(adjCents, model.CurrencyMinorUnit(line.Currency)))})
					}
					candidates = append(candidates, MatchCandidate{
						OpenItemIDs:        ids,
						OpenItems:          items,
						MatchType:          matchType,
						Score:              score,
						Reasons:            reasons,
						SumOpenItemsCents:  sum,
						LineRemainingCents: line.RemainingCents,
						VarianceCents:      diff,
						SuggestedAdjCat:    adjCat,
						SuggestedAdjCents:  adjCents,
						SameCurrency:       true,
					})
				}
			}

			if len(picked) >= MaxComboItems {
				return
			}
			for idx := start; idx < len(comboPool); idx++ {
				if time.Now().After(deadline) {
					res.ComboLimitReached = true
					return
				}
				nextSum := sum + comboPool[idx].item.RemainingCents
				// Prune sums far beyond target + fee tolerance
				if nextSum > line.RemainingCents+feeMaxCents+1000 {
					continue
				}
				picked = append(picked, idx)
				dfs(idx+1, nextSum, baseScoreSum+comboPool[idx].baseScore, refAny || comboPool[idx].refMatched)
				picked = picked[:len(picked)-1]
			}
		}
		dfs(0, 0, 0, false)
	}

	// Step 4: Sort candidates deterministically
	sort.SliceStable(candidates, func(i, j int) bool {
		if candidates[i].Score != candidates[j].Score {
			return candidates[i].Score > candidates[j].Score
		}
		ai := absInt64(candidates[i].VarianceCents)
		aj := absInt64(candidates[j].VarianceCents)
		if ai != aj {
			return ai < aj
		}
		if len(candidates[i].OpenItemIDs) != len(candidates[j].OpenItemIDs) {
			return len(candidates[i].OpenItemIDs) < len(candidates[j].OpenItemIDs)
		}
		return strings.Join(candidates[i].OpenItemIDs, ",") < strings.Join(candidates[j].OpenItemIDs, ",")
	})

	maxRes := opts.MaxResults
	if maxRes <= 0 {
		maxRes = 8
	}
	if len(candidates) > maxRes {
		candidates = candidates[:maxRes]
	}
	res.Candidates = candidates

	// Step 5: Strict Auto-Confirm Guard (No ties, Zero variance, Same currency, High score)
	if len(candidates) > 0 {
		top := candidates[0]
		if len(candidates) >= 2 && candidates[1].Score == top.Score {
			res.Ambiguous = true
			res.BlockReason = "tied_top_candidates"
		}
		if top.VarianceCents != 0 {
			res.NonZeroVariance = true
			if res.BlockReason == "" {
				res.BlockReason = "non_zero_variance"
			}
		}
		if !res.Ambiguous && !res.NonZeroVariance && top.SameCurrency && top.Score >= 60 {
			res.AutoConfirmable = true
		} else if res.BlockReason == "" && top.Score < 60 {
			res.BlockReason = "below_confidence_threshold"
		}
	}

	// Step 6: Suggest Internal Transfer pairs (different account, opposite direction, same currency & exact amount, within ±3 days)
	for _, other := range otherLines {
		if other.ID == line.ID || other.AccountID == line.AccountID {
			continue
		}
		if other.RemainingCents != line.RemainingCents || !strings.EqualFold(other.Currency, line.Currency) {
			continue
		}
		if other.Direction == line.Direction {
			continue
		}
		if other.Status == model.LineStatusReconciled || other.Status == model.LineStatusLocked {
			continue
		}
		days, ok := daysBetween(line.TxDate, other.TxDate)
		if ok && days <= 3 {
			score := 85 - days*5
			res.TransferCandidates = append(res.TransferCandidates, InternalTransferCandidate{
				PairLineID:      other.ID,
				PairAccountID:   other.AccountID,
				PairAccountName: accountNames[other.AccountID],
				PairTxDate:      other.TxDate,
				AmountCents:     other.AmountCents,
				Currency:        other.Currency,
				Memo:            other.Memo,
				Score:           score,
			})
		}
	}

	return res
}

type AllocationPreviewItem struct {
	OpenItemID  string `json:"open_item_id"`
	AmountCents int64  `json:"amount_cents"`
}

type AdjustmentPreviewItem struct {
	Category          string `json:"category"`
	SignedAmountCents int64  `json:"signed_amount_cents"`
	Reason            string `json:"reason"`
}

type AllocationPreviewRequest struct {
	BankLineID  string                  `json:"bank_line_id"`
	Items       []AllocationPreviewItem `json:"items"`
	Adjustments []AdjustmentPreviewItem `json:"adjustments"`
	FXRateNum   int64                   `json:"fx_rate_num,omitempty"`
	FXRateDen   int64                   `json:"fx_rate_den,omitempty"`
}

type AllocationPreviewResult struct {
	Valid                   bool     `json:"valid"`
	Errors                  []string `json:"errors"`
	BankLineID              string   `json:"bank_line_id"`
	Currency                string   `json:"currency"`
	LineAmountCents         int64    `json:"line_amount_cents"`
	ExistingAllocatedCents  int64    `json:"existing_allocated_cents"`
	ExistingAdjustedCents   int64    `json:"existing_adjusted_cents"`
	ProposedAllocatedCents  int64    `json:"proposed_allocated_cents"`
	ProposedAdjustedCents   int64    `json:"proposed_adjusted_cents"`
	ResultingRemainingCents int64    `json:"resulting_remaining_cents"`
	ResultingStatus         string   `json:"resulting_status"`
}

// PreviewAllocation computes exact balance math without mutating SQLite.
func PreviewAllocation(database *sql.DB, req AllocationPreviewRequest) (*AllocationPreviewResult, error) {
	var line model.BankLine
	err := database.QueryRow(
		`SELECT id, account_id, direction, amount_cents, currency, status, allocated_cents, adjusted_cents, remaining_cents
		 FROM bank_lines WHERE id = ?`, req.BankLineID,
	).Scan(&line.ID, &line.AccountID, &line.Direction, &line.AmountCents, &line.Currency, &line.Status, &line.AllocatedCents, &line.AdjustedCents, &line.RemainingCents)
	if err != nil {
		return nil, err
	}

	res := &AllocationPreviewResult{
		Valid:                  true,
		Errors:                 []string{},
		BankLineID:             line.ID,
		Currency:               line.Currency,
		LineAmountCents:        line.AmountCents,
		ExistingAllocatedCents: line.AllocatedCents,
		ExistingAdjustedCents:  line.AdjustedCents,
	}

	if line.Status == model.LineStatusLocked {
		res.Valid = false
		res.Errors = append(res.Errors, "bank line belongs to a locked period")
	}

	var propAlloc int64
	for _, it := range req.Items {
		if it.AmountCents <= 0 {
			res.Valid = false
			res.Errors = append(res.Errors, fmt.Sprintf("item %s allocation must be positive", it.OpenItemID))
			continue
		}
		var oiDir, oiCur, oiStatus string
		var oiRem int64
		err := database.QueryRow(`SELECT direction, currency, status, remaining_cents FROM open_items WHERE id = ?`, it.OpenItemID).
			Scan(&oiDir, &oiCur, &oiStatus, &oiRem)
		if err != nil {
			res.Valid = false
			res.Errors = append(res.Errors, fmt.Sprintf("open item %s not found", it.OpenItemID))
			continue
		}
		if oiStatus == model.ItemStatusVoid {
			res.Valid = false
			res.Errors = append(res.Errors, fmt.Sprintf("open item %s is void", it.OpenItemID))
		}
		if oiDir != line.Direction {
			res.Valid = false
			res.Errors = append(res.Errors, fmt.Sprintf("open item %s direction mismatch", it.OpenItemID))
		}
		effectiveAlloc := it.AmountCents
		if !strings.EqualFold(oiCur, line.Currency) {
			if req.FXRateNum <= 0 || req.FXRateDen <= 0 {
				res.Valid = false
				res.Errors = append(res.Errors, fmt.Sprintf("cross-currency match (%s vs %s) requires explicit FX rate", oiCur, line.Currency))
			} else {
				conv, err := model.ApplyExactRatio(it.AmountCents, req.FXRateNum, req.FXRateDen)
				if err != nil {
					res.Valid = false
					res.Errors = append(res.Errors, err.Error())
				} else {
					effectiveAlloc = conv
				}
			}
		}
		if it.AmountCents > oiRem {
			res.Valid = false
			res.Errors = append(res.Errors, fmt.Sprintf("open item %s exceeds remaining amount (%d > %d)", it.OpenItemID, it.AmountCents, oiRem))
		}
		propAlloc += effectiveAlloc
	}

	var propAdj int64
	for _, adj := range req.Adjustments {
		if adj.SignedAmountCents == 0 {
			res.Valid = false
			res.Errors = append(res.Errors, "adjustment amount cannot be zero")
		}
		propAdj += adj.SignedAmountCents
	}

	if propAlloc == 0 && propAdj == 0 {
		res.Valid = false
		res.Errors = append(res.Errors, "at least one allocation or adjustment is required")
	}

	// Balance invariant: Original = Allocated + Adjusted + Remaining
	totalAlloc := line.AllocatedCents + propAlloc
	totalAdj := line.AdjustedCents + propAdj
	resultingRem := line.AmountCents - totalAlloc - totalAdj

	res.ProposedAllocatedCents = propAlloc
	res.ProposedAdjustedCents = propAdj
	res.ResultingRemainingCents = resultingRem

	if resultingRem < 0 {
		res.Valid = false
		res.Errors = append(res.Errors, fmt.Sprintf("allocation + adjustments exceed bank line amount by %d minor units", -resultingRem))
	}
	if resultingRem == 0 {
		res.ResultingStatus = model.LineStatusReconciled
	} else {
		res.ResultingStatus = model.LineStatusPartial
	}
	return res, nil
}
