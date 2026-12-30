package model

import (
	"fmt"
	"math/big"
	"slices"
	"strings"
)

const (
	RoleAdmin      = "admin"
	RoleSupervisor = "supervisor"
	RoleAccountant = "accountant"
	RoleCashier    = "cashier"
	RoleSales      = "sales"
)

const (
	LineStatusPending    = "pending"
	LineStatusSuggested  = "suggested"
	LineStatusClaiming   = "claiming"
	LineStatusPartial    = "partial"
	LineStatusReconciled = "reconciled"
	LineStatusLocked     = "locked"
)

const (
	ItemStatusOpen    = "open"
	ItemStatusPartial = "partial"
	ItemStatusSettled = "settled"
	ItemStatusVoid    = "void"
)

const (
	DirectionIn  = "in"
	DirectionOut = "out"
)

const (
	PeriodStatusOpen          = "open"
	PeriodStatusPendingReview = "pending_review"
	PeriodStatusClosed        = "closed"
)

type User struct {
	ID             int64    `json:"id"`
	Nickname       string   `json:"nickname"`
	Email          string   `json:"email"`
	Avatar         string   `json:"avatar"`
	Profession     string   `json:"profession"`
	DepartmentIDs  []int    `json:"department_ids"`
	DepartmentName string   `json:"department_name"`
	IsSystemAdmin  bool     `json:"is_system_admin"`
	Roles          []string `json:"roles"`
	Token          string   `json:"-"`
}

func (u *User) HasRole(role string) bool {
	if u == nil {
		return false
	}
	return slices.Contains(u.Roles, role)
}

func (u *User) HasAnyRole(roles ...string) bool {
	if u == nil {
		return false
	}
	if u.HasRole(RoleAdmin) {
		return true
	}
	for _, r := range roles {
		if u.HasRole(r) {
			return true
		}
	}
	return false
}

func (u *User) CanImport() bool    { return u.HasAnyRole(RoleCashier, RoleAccountant, RoleSupervisor) }
func (u *User) CanReconcile() bool { return u.HasAnyRole(RoleAccountant, RoleSupervisor) }
func (u *User) CanClose() bool     { return u.HasAnyRole(RoleSupervisor) }
func (u *User) CanManage() bool    { return u.HasAnyRole(RoleAdmin, RoleSupervisor) }

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id"`
	Level       int    `json:"level"`
	MemberCount int    `json:"member_count"`
}

type RoleBinding struct {
	UserID    int64    `json:"user_id"`
	UserName  string   `json:"user_name"`
	Roles     []string `json:"roles"`
	UpdatedAt string   `json:"updated_at"`
}

type Account struct {
	ID                  string `json:"id"`
	EntityName          string `json:"entity_name"`
	Name                string `json:"name"`
	BankName            string `json:"bank_name"`
	AccountNo           string `json:"account_no,omitempty"`
	AccountNoMasked     string `json:"account_no_masked"`
	AccountType         string `json:"account_type"` // bank | payment | cash
	Currency            string `json:"currency"`
	MinorUnit           int    `json:"minor_unit"`
	OpeningBalanceCents int64  `json:"opening_balance_cents"`
	Status              string `json:"status"` // active | archived
	DepartmentID        int    `json:"department_id"`
	Version             int64  `json:"version"`
	CreatedAt           string `json:"created_at"`
	UpdatedAt           string `json:"updated_at"`
}

type MappingTemplate struct {
	ID              string            `json:"id"`
	Name            string            `json:"name"`
	SourceType      string            `json:"source_type"` // bank | payment | open_items
	SkipRows        int               `json:"skip_rows"`
	Encoding        string            `json:"encoding"` // auto | utf8 | gb18030
	AmountMode      string            `json:"amount_mode"` // dual_dc | signed
	DateFormat      string            `json:"date_format"`
	ColumnMap       map[string]string `json:"column_map"`
	CleanPatterns   []string          `json:"clean_patterns"`
	IsSystem        bool              `json:"is_system"`
	Version         int64             `json:"version"`
	CreatedAt       string            `json:"created_at"`
	UpdatedAt       string            `json:"updated_at"`
}

type StatementRun struct {
	ID                  string `json:"id"`
	AccountID           string `json:"account_id"`
	AccountName         string `json:"account_name,omitempty"`
	SourceType          string `json:"source_type"`
	FileName            string `json:"file_name"`
	FileHash            string `json:"file_hash"`
	PeriodKey           string `json:"period_key"`
	Encoding            string `json:"encoding"`
	OpeningBalanceCents int64  `json:"opening_balance_cents"`
	ClosingBalanceCents int64  `json:"closing_balance_cents"`
	NetInflowCents      int64  `json:"net_inflow_cents"`
	BalanceCheckOK      bool   `json:"balance_check_ok"`
	BalanceDiffCents    int64  `json:"balance_diff_cents"`
	TotalRows           int    `json:"total_rows"`
	InsertedRows        int    `json:"inserted_rows"`
	SkippedRows         int    `json:"skipped_rows"`
	ErrorRows           int    `json:"error_rows"`
	SuspectedDupRows    int    `json:"suspected_dup_rows"`
	Status              string `json:"status"`
	CreatedBy           int64  `json:"created_by"`
	CreatedByName       string `json:"created_by_name"`
	CreatedAt           string `json:"created_at"`
}

type BankLine struct {
	ID                   string `json:"id"`
	AccountID            string `json:"account_id"`
	AccountName          string `json:"account_name,omitempty"`
	AccountNoMasked      string `json:"account_no_masked,omitempty"`
	StatementRunID       string `json:"statement_run_id"`
	PeriodKey            string `json:"period_key"`
	TxDate               string `json:"tx_date"`
	ValueDate            string `json:"value_date"`
	BankTxNo             string `json:"bank_tx_no"`
	Direction            string `json:"direction"` // in | out
	AmountCents          int64  `json:"amount_cents"`
	Currency             string `json:"currency"`
	Counterparty         string `json:"counterparty"`
	CounterpartyClean    string `json:"counterparty_clean"`
	Memo                 string `json:"memo"`
	MemoClean            string `json:"memo_clean"`
	BusinessRef          string `json:"business_ref"`
	Status               string `json:"status"`
	AllocatedCents       int64  `json:"allocated_cents"`
	AdjustedCents        int64  `json:"adjusted_cents"`
	RemainingCents       int64  `json:"remaining_cents"`
	SuspectedDuplicate   bool   `json:"suspected_duplicate"`
	SuspectedDupOf       string `json:"suspected_dup_of"`
	IsInternalTransfer   bool   `json:"is_internal_transfer"`
	TransferPairLineID   string `json:"transfer_pair_line_id"`
	AssigneeID           int64  `json:"assignee_id"`
	AssigneeName         string `json:"assignee_name"`
	AssigneeAvatar       string `json:"assignee_avatar"`
	ClaimNote            string `json:"claim_note"`
	ClaimedAt            string `json:"claimed_at"`
	ClaimDueDate         string `json:"claim_due_date"`
	TaskID               int64  `json:"task_id"`
	DepartmentID         int    `json:"department_id"`
	CarryOverFromPeriod  string `json:"carry_over_from_period"`
	AgingDays            int    `json:"aging_days,omitempty"`
	Version              int64  `json:"version"`
	CreatedAt            string `json:"created_at"`
	UpdatedAt            string `json:"updated_at"`
}

type OpenItem struct {
	ID                string `json:"id"`
	EntityName        string `json:"entity_name"`
	ItemType          string `json:"item_type"` // receivable | payable | refund | expense
	DocNo             string `json:"doc_no"`
	OrderNo           string `json:"order_no"`
	SourceSystem      string `json:"source_system"`
	ExternalRef       string `json:"external_ref"`
	Counterparty      string `json:"counterparty"`
	CounterpartyClean string `json:"counterparty_clean"`
	TxDate            string `json:"tx_date"`
	DueDate           string `json:"due_date"`
	Direction         string `json:"direction"` // in | out
	AmountCents       int64  `json:"amount_cents"`
	Currency          string `json:"currency"`
	AllocatedCents    int64  `json:"allocated_cents"`
	RemainingCents    int64  `json:"remaining_cents"`
	Status            string `json:"status"`
	Memo              string `json:"memo"`
	OwnerID           int64  `json:"owner_id"`
	OwnerName         string `json:"owner_name"`
	DepartmentID      int    `json:"department_id"`
	Version           int64  `json:"version"`
	CreatedAt         string `json:"created_at"`
	UpdatedAt         string `json:"updated_at"`
}

type Allocation struct {
	ID                 string `json:"id"`
	BankLineID         string `json:"bank_line_id"`
	OpenItemID         string `json:"open_item_id"`
	OpenItemDocNo      string `json:"open_item_doc_no,omitempty"`
	TransferBankLineID string `json:"transfer_bank_line_id"`
	AllocationType     string `json:"allocation_type"` // match | internal_transfer | reversal
	SignedAmountCents  int64  `json:"signed_amount_cents"`
	Currency           string `json:"currency"`
	FXRateNum          int64  `json:"fx_rate_num"`
	FXRateDen          int64  `json:"fx_rate_den"`
	FXDiffCents        int64  `json:"fx_diff_cents"`
	ParentAllocationID string `json:"parent_allocation_id"`
	IsReversed         bool   `json:"is_reversed"`
	PeriodKey          string `json:"period_key"`
	Note               string `json:"note"`
	CreatedBy          int64  `json:"created_by"`
	CreatedByName      string `json:"created_by_name"`
	CreatedAt          string `json:"created_at"`
}

type Adjustment struct {
	ID                 string `json:"id"`
	BankLineID         string `json:"bank_line_id"`
	Category           string `json:"category"` // bank_fee | refund | rounding | fx_diff | interest | other
	SignedAmountCents  int64  `json:"signed_amount_cents"`
	Currency           string `json:"currency"`
	Reason             string `json:"reason"`
	Status             string `json:"status"` // confirmed | reversed
	ParentAdjustmentID string `json:"parent_adjustment_id"`
	PeriodKey          string `json:"period_key"`
	CreatedBy          int64  `json:"created_by"`
	CreatedByName      string `json:"created_by_name"`
	CreatedAt          string `json:"created_at"`
}

type Rule struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Priority       int    `json:"priority"`
	Enabled        bool   `json:"enabled"`
	RuleType       string `json:"rule_type"` // alias | fee_extract | ignore_noise | internal_transfer | date_window
	MatchField     string `json:"match_field"` // counterparty | memo | bank_tx_no | account
	Pattern        string `json:"pattern"`
	TargetValue    string `json:"target_value"`
	DateWindowDays int    `json:"date_window_days"`
	FeeMaxCents    int64  `json:"fee_max_cents"`
	CreatedBy      int64  `json:"created_by"`
	CreatedAt      string `json:"created_at"`
	UpdatedAt      string `json:"updated_at"`
}

type Period struct {
	ID                    string `json:"id"`
	AccountID             string `json:"account_id"`
	AccountName           string `json:"account_name,omitempty"`
	AccountNoMasked       string `json:"account_no_masked,omitempty"`
	Currency              string `json:"currency,omitempty"`
	PeriodKey             string `json:"period_key"`
	Status                string `json:"status"`
	OpeningBalanceCents   int64  `json:"opening_balance_cents"`
	ExpectedOpeningCents  int64  `json:"expected_opening_cents"`
	StatementClosingCents int64  `json:"statement_closing_cents"`
	BookClosingCents      int64  `json:"book_closing_cents"`
	BankInTransitCents    int64  `json:"bank_in_transit_cents"`
	BookInTransitCents    int64  `json:"book_in_transit_cents"`
	VarianceCents         int64  `json:"variance_cents"`
	VarianceNote          string `json:"variance_note"`
	UnmatchedSnapshotJSON string `json:"unmatched_snapshot_json,omitempty"`
	ClosedBy              int64  `json:"closed_by"`
	ClosedByName          string `json:"closed_by_name"`
	ClosedAt              string `json:"closed_at"`
	ReviewedBy            int64  `json:"reviewed_by"`
	ReviewedByName        string `json:"reviewed_by_name"`
	ReviewedAt            string `json:"reviewed_at"`
	LastAdjustedBy        int64  `json:"last_adjusted_by"`
	ReopenReason          string `json:"reopen_reason"`
	ReopenedBy            int64  `json:"reopened_by"`
	ReopenedAt            string `json:"reopened_at"`
	Version               int64  `json:"version"`
	UpdatedAt             string `json:"updated_at"`
}

type AuditLog struct {
	ID         string `json:"id"`
	RequestID  string `json:"request_id"`
	UserID     int64  `json:"user_id"`
	UserName   string `json:"user_name"`
	Action     string `json:"action"`
	EntityType string `json:"entity_type"`
	EntityID   string `json:"entity_id"`
	BeforeJSON string `json:"before_json,omitempty"`
	AfterJSON  string `json:"after_json,omitempty"`
	Reason     string `json:"reason"`
	Source     string `json:"source"`
	CreatedAt  string `json:"created_at"`
}

// MaskAccountNo masks the middle segment of a bank account number for display and printing.
func MaskAccountNo(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	runes := []rune(s)
	n := len(runes)
	if n <= 4 {
		return strings.Repeat("*", n)
	}
	if n <= 8 {
		return string(runes[:2]) + " **** " + string(runes[n-2:])
	}
	return string(runes[:4]) + " **** **** " + string(runes[n-4:])
}

// CurrencyMinorUnit returns minor unit digits for common ISO currencies.
func CurrencyMinorUnit(currency string) int {
	switch strings.ToUpper(strings.TrimSpace(currency)) {
	case "JPY", "KRW":
		return 0
	default:
		return 2
	}
}

// FormatMinorUnits formats integer minor units accurately without floating point drift.
func FormatMinorUnits(cents int64, minorUnit int) string {
	sign := ""
	v := cents
	if v < 0 {
		sign = "-"
		v = -v
	}
	if minorUnit <= 0 {
		return fmt.Sprintf("%s%d", sign, v)
	}
	scale := int64(1)
	for i := 0; i < minorUnit; i++ {
		scale *= 10
	}
	whole := v / scale
	frac := v % scale
	return fmt.Sprintf("%s%d.%0*d", sign, whole, minorUnit, frac)
}

// ApplyExactRatio multiplies an integer minor-unit amount by num/den using math/big.Rat
// with half-away-from-zero rounding.
func ApplyExactRatio(amount int64, num, den int64) (int64, error) {
	if den <= 0 || num <= 0 {
		return 0, fmt.Errorf("invalid FX ratio %d/%d", num, den)
	}
	r := new(big.Rat).SetFrac64(num, den)
	prod := new(big.Rat).Mul(big.NewRat(amount, 1), r)
	// Half-away-from-zero rounding
	half := big.NewRat(1, 2)
	if prod.Sign() >= 0 {
		prod.Add(prod, half)
	} else {
		prod.Sub(prod, half)
	}
	q := new(big.Int).Quo(prod.Num(), prod.Denom())
	if !q.IsInt64() {
		return 0, fmt.Errorf("FX conversion overflow")
	}
	return q.Int64(), nil
}
