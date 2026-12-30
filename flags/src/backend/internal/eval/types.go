package eval

import "time"

// Variant defines a selectable flag outcome.
type Variant struct {
	Key         string `json:"key"`
	Value       any    `json:"value"`
	Description string `json:"description,omitempty"`
}

// Condition matches a single subject attribute against an operator and target values.
type Condition struct {
	Attribute string   `json:"attribute"`
	Operator  string   `json:"operator"` // eq, neq, in, not_in, contains, starts_with, ends_with, gt, gte, lt, lte, exists
	Values    []string `json:"values"`
}

// Segment is a reusable group of subjects defined by attributes and explicit overrides.
type Segment struct {
	Key              string      `json:"key"`
	Name             string      `json:"name"`
	MatchMode        string      `json:"matchMode"` // "all" | "any"
	Conditions       []Condition `json:"conditions"`
	IncludedSubjects []string    `json:"includedSubjects,omitempty"`
	ExcludedSubjects []string    `json:"excludedSubjects,omitempty"`
}

// Prerequisite requires another flag in the same environment to evaluate to RequiredVariant.
type Prerequisite struct {
	FlagKey         string `json:"flagKey"`
	RequiredVariant string `json:"requiredVariant"`
}

// VariantWeight defines a weighted distribution entry (weights sum to 100).
type VariantWeight struct {
	VariantKey string `json:"variantKey"`
	Weight     int    `json:"weight"` // 0..100
}

// Rule is an ordered targeting and rollout rule within a flag.
type Rule struct {
	ID                string          `json:"id"`
	Name              string          `json:"name"`
	Enabled           bool            `json:"enabled"`
	WhitelistSubjects []string        `json:"whitelistSubjects,omitempty"`
	SegmentKeys       []string        `json:"segmentKeys,omitempty"`
	Conditions        []Condition     `json:"conditions,omitempty"`
	StartAt           string          `json:"startAt,omitempty"` // RFC3339 UTC
	EndAt             string          `json:"endAt,omitempty"`   // RFC3339 UTC
	Percentage        *float64        `json:"percentage,omitempty"`
	ServeVariant      string          `json:"serveVariant,omitempty"`
	VariantWeights    []VariantWeight `json:"variantWeights,omitempty"`
}

// FlagConfig represents a flag's active configuration in a single environment snapshot.
type FlagConfig struct {
	Key              string         `json:"key"`
	Type             string         `json:"type"` // "boolean" | "multivariate"
	Enabled          bool           `json:"enabled"`
	KillSwitch       bool           `json:"killSwitch"`
	DefaultVariant   string         `json:"defaultVariant"`
	OffVariant       string         `json:"offVariant"`
	Variants         []Variant      `json:"variants"`
	Prerequisites    []Prerequisite `json:"prerequisites,omitempty"`
	ExcludedSubjects []string       `json:"excludedSubjects,omitempty"`
	Rules            []Rule         `json:"rules,omitempty"`
	Revision         int            `json:"revision"`
	Status           string         `json:"status"`
}

// EnvironmentSnapshot is the immutable, versioned snapshot served to SDKs and evaluators.
type EnvironmentSnapshot struct {
	EnvKey      string                `json:"envKey"`
	Version     int64                 `json:"version"`
	GeneratedAt string                `json:"generatedAt"`
	Flags       map[string]FlagConfig `json:"flags"`
	Segments    map[string]Segment    `json:"segments"`
}

// SubjectContext carries the caller's anonymous stable subject key and attributes.
type SubjectContext struct {
	SubjectKey string         `json:"subjectKey"`
	Attributes map[string]any `json:"attributes,omitempty"`
}

// RuleTrace records why each rule matched or missed during evaluation.
type RuleTrace struct {
	RuleID        string `json:"ruleId"`
	RuleName      string `json:"ruleName"`
	Matched       bool   `json:"matched"`
	Reason        string `json:"reason"`
	Bucket        *int   `json:"bucket,omitempty"`
	VariantBucket *int   `json:"variantBucket,omitempty"`
}

// EvaluationResult is the full deterministic output of evaluating a flag.
type EvaluationResult struct {
	FlagKey       string      `json:"flagKey"`
	EnvKey        string      `json:"envKey"`
	VariantKey    string      `json:"variantKey"`
	Value         any         `json:"value"`
	Reason        string      `json:"reason"`
	MatchedRuleID string      `json:"matchedRuleId,omitempty"`
	Revision      int         `json:"revision"`
	Bucket        *int        `json:"bucket,omitempty"`
	VariantBucket *int        `json:"variantBucket,omitempty"`
	FailedPrereq  string      `json:"failedPrereq,omitempty"`
	Trace         []RuleTrace `json:"trace,omitempty"`
}

// EvalOptions allows overriding evaluation timestamp for deterministic simulation and tests.
type EvalOptions struct {
	Now time.Time
}
