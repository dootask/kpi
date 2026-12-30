package eval

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

// StableBucket computes a deterministic bucket in [0, 9999] using SHA-256 first 4 bytes (big-endian uint32) % 10000.
// Canonical input: normalize(envKey) + ":" + normalize(flagKey) + ":" + normalize(subjectKey) + suffix.
func StableBucket(envKey, flagKey, subjectKey, suffix string) int {
	input := strings.TrimSpace(envKey) + ":" + strings.TrimSpace(flagKey) + ":" + strings.TrimSpace(subjectKey) + suffix
	sum := sha256.Sum256([]byte(input))
	num := binary.BigEndian.Uint32(sum[:4])
	return int(num % 10000)
}

// Evaluate evaluates flagKey against snapshot and subject context using strict priority:
// 1. Kill Switch
// 2. Flag Disabled
// 3. Prerequisites (recursive with cycle protection)
// 4. Explicit Exclusion
// 5. Ordered Rules (whitelist / segment / conditions / time window / stable percentage / variant weights)
// 6. Default Value
func Evaluate(snap *EnvironmentSnapshot, flagKey string, ctx SubjectContext, opts ...EvalOptions) EvaluationResult {
	now := time.Now().UTC()
	if len(opts) > 0 && !opts[0].Now.IsZero() {
		now = opts[0].Now.UTC()
	}
	visited := make(map[string]bool)
	return evaluateInternal(snap, flagKey, ctx, now, visited)
}

func evaluateInternal(snap *EnvironmentSnapshot, flagKey string, ctx SubjectContext, now time.Time, visited map[string]bool) EvaluationResult {
	res := EvaluationResult{
		FlagKey: flagKey,
		Trace:   []RuleTrace{},
	}
	if snap == nil {
		res.Reason = "snapshot_missing"
		return res
	}
	res.EnvKey = snap.EnvKey

	flag, ok := snap.Flags[flagKey]
	if !ok {
		res.Reason = "flag_not_found"
		return res
	}
	res.Revision = flag.Revision

	offKey := effectiveOffVariant(flag)
	defKey := effectiveDefaultVariant(flag)

	// Guard against cyclic prerequisites at runtime as well
	if visited[flagKey] {
		res.VariantKey = offKey
		res.Value = resolveVariantValue(flag, offKey)
		res.Reason = "prerequisite_cycle"
		res.FailedPrereq = flagKey
		return res
	}
	visited[flagKey] = true
	defer delete(visited, flagKey)

	// Priority 1: Emergency Kill Switch
	if flag.KillSwitch {
		res.VariantKey = offKey
		res.Value = resolveVariantValue(flag, offKey)
		res.Reason = "kill_switch"
		return res
	}

	// Priority 2: Flag Disabled
	if !flag.Enabled {
		res.VariantKey = offKey
		res.Value = resolveVariantValue(flag, offKey)
		res.Reason = "flag_disabled"
		return res
	}

	// Priority 3: Prerequisites
	for _, pre := range flag.Prerequisites {
		preRes := evaluateInternal(snap, pre.FlagKey, ctx, now, visited)
		if preRes.Reason == "flag_not_found" || preRes.Reason == "prerequisite_cycle" || preRes.VariantKey != pre.RequiredVariant {
			res.VariantKey = offKey
			res.Value = resolveVariantValue(flag, offKey)
			res.Reason = "prerequisite_failed"
			res.FailedPrereq = pre.FlagKey
			return res
		}
	}

	// Priority 4: Explicit Exclusion
	trimmedSubj := strings.TrimSpace(ctx.SubjectKey)
	if trimmedSubj != "" && containsString(flag.ExcludedSubjects, trimmedSubj) {
		res.VariantKey = offKey
		res.Value = resolveVariantValue(flag, offKey)
		res.Reason = "explicit_exclude"
		return res
	}

	// Priority 5: Ordered Rules
	for _, rule := range flag.Rules {
		if !rule.Enabled {
			res.Trace = append(res.Trace, RuleTrace{
				RuleID:   rule.ID,
				RuleName: rule.Name,
				Matched:  false,
				Reason:   "rule_disabled",
			})
			continue
		}

		// Time window check
		if !inTimeWindow(rule.StartAt, rule.EndAt, now) {
			res.Trace = append(res.Trace, RuleTrace{
				RuleID:   rule.ID,
				RuleName: rule.Name,
				Matched:  false,
				Reason:   "outside_window",
			})
			continue
		}

		// Whitelist check
		if len(rule.WhitelistSubjects) > 0 {
			if trimmedSubj == "" || !containsString(rule.WhitelistSubjects, trimmedSubj) {
				res.Trace = append(res.Trace, RuleTrace{
					RuleID:   rule.ID,
					RuleName: rule.Name,
					Matched:  false,
					Reason:   "whitelist_miss",
				})
				continue
			}
		}

		// Segment check (OR across listed segmentKeys)
		if len(rule.SegmentKeys) > 0 {
			segMatched := false
			for _, segKey := range rule.SegmentKeys {
				if seg, exists := snap.Segments[segKey]; exists {
					if matchSegment(seg, ctx) {
						segMatched = true
						break
					}
				}
			}
			if !segMatched {
				res.Trace = append(res.Trace, RuleTrace{
					RuleID:   rule.ID,
					RuleName: rule.Name,
					Matched:  false,
					Reason:   "segment_miss",
				})
				continue
			}
		}

		// Inline conditions check (AND across conditions)
		if len(rule.Conditions) > 0 {
			allMatch := true
			for _, cond := range rule.Conditions {
				if !matchCondition(cond, ctx.Attributes) {
					allMatch = false
					break
				}
			}
			if !allMatch {
				res.Trace = append(res.Trace, RuleTrace{
					RuleID:   rule.ID,
					RuleName: rule.Name,
					Matched:  false,
					Reason:   "condition_miss",
				})
				continue
			}
		}

		// Percentage rollout check (strictly less than: bucket < percentage * 100)
		var ruleBucket *int
		if rule.Percentage != nil && *rule.Percentage < 100 {
			pct := *rule.Percentage
			if pct <= 0 {
				res.Trace = append(res.Trace, RuleTrace{
					RuleID:   rule.ID,
					RuleName: rule.Name,
					Matched:  false,
					Reason:   "percentage_zero",
				})
				continue
			}
			if trimmedSubj == "" {
				res.Trace = append(res.Trace, RuleTrace{
					RuleID:   rule.ID,
					RuleName: rule.Name,
					Matched:  false,
					Reason:   "missing_subject_key",
				})
				continue
			}
			b := StableBucket(snap.EnvKey, flag.Key, trimmedSubj, "")
			ruleBucket = &b
			threshold := int(math.Round(pct * 100))
			if !(b < threshold) {
				res.Trace = append(res.Trace, RuleTrace{
					RuleID:   rule.ID,
					RuleName: rule.Name,
					Matched:  false,
					Reason:   "bucket_miss",
					Bucket:   ruleBucket,
				})
				continue
			}
		}

		// Determine served variant (fixed or weighted multivariate)
		servedKey := ""
		var varBucket *int
		if len(rule.VariantWeights) > 0 {
			if len(rule.VariantWeights) == 1 {
				servedKey = rule.VariantWeights[0].VariantKey
			} else {
				if trimmedSubj == "" {
					res.Trace = append(res.Trace, RuleTrace{
						RuleID:   rule.ID,
						RuleName: rule.Name,
						Matched:  false,
						Reason:   "missing_subject_key",
						Bucket:   ruleBucket,
					})
					continue
				}
				vb := StableBucket(snap.EnvKey, flag.Key, trimmedSubj, ":variant")
				varBucket = &vb
				servedKey = pickWeightedVariant(rule.VariantWeights, vb, defKey)
			}
		} else if rule.ServeVariant != "" {
			servedKey = rule.ServeVariant
		} else if flag.Type == "boolean" {
			servedKey = "true"
		} else {
			servedKey = defKey
		}

		res.Trace = append(res.Trace, RuleTrace{
			RuleID:        rule.ID,
			RuleName:      rule.Name,
			Matched:       true,
			Reason:        "rule_match",
			Bucket:        ruleBucket,
			VariantBucket: varBucket,
		})
		res.VariantKey = servedKey
		res.Value = resolveVariantValue(flag, servedKey)
		res.Reason = "rule_match"
		res.MatchedRuleID = rule.ID
		res.Bucket = ruleBucket
		res.VariantBucket = varBucket
		return res
	}

	// Priority 6: Default Value
	res.VariantKey = defKey
	res.Value = resolveVariantValue(flag, defKey)
	res.Reason = "default_value"
	return res
}

func pickWeightedVariant(weights []VariantWeight, variantBucket int, fallback string) string {
	total := 0
	for _, w := range weights {
		if w.Weight > 0 {
			total += w.Weight
		}
	}
	if total <= 0 {
		return fallback
	}
	cum := 0
	lastValid := fallback
	for _, w := range weights {
		if w.Weight <= 0 {
			continue
		}
		lastValid = w.VariantKey
		cum += w.Weight
		var threshold int
		if total == 100 {
			threshold = cum * 100
		} else {
			threshold = int(math.Floor(float64(cum) / float64(total) * 10000.0))
		}
		if variantBucket < threshold {
			return w.VariantKey
		}
	}
	return lastValid
}

func matchSegment(seg Segment, ctx SubjectContext) bool {
	subj := strings.TrimSpace(ctx.SubjectKey)
	if subj != "" && containsString(seg.ExcludedSubjects, subj) {
		return false
	}
	if subj != "" && containsString(seg.IncludedSubjects, subj) {
		return true
	}
	if len(seg.Conditions) == 0 {
		return false
	}
	if seg.MatchMode == "any" {
		for _, c := range seg.Conditions {
			if matchCondition(c, ctx.Attributes) {
				return true
			}
		}
		return false
	}
	for _, c := range seg.Conditions {
		if !matchCondition(c, ctx.Attributes) {
			return false
		}
	}
	return true
}

func matchCondition(cond Condition, attrs map[string]any) bool {
	rawVal, exists := attrs[cond.Attribute]
	if cond.Operator == "exists" {
		if !exists || rawVal == nil {
			return false
		}
		s := stringifyAttr(rawVal)
		return s != ""
	}
	// Missing attribute -> safe fallback false
	if !exists || rawVal == nil {
		return false
	}

	valStr := stringifyAttr(rawVal)
	switch cond.Operator {
	case "eq":
		return len(cond.Values) > 0 && valStr == cond.Values[0]
	case "neq":
		return len(cond.Values) > 0 && valStr != cond.Values[0]
	case "in":
		return containsString(cond.Values, valStr)
	case "not_in":
		return !containsString(cond.Values, valStr)
	case "contains":
		return len(cond.Values) > 0 && strings.Contains(valStr, cond.Values[0])
	case "starts_with":
		return len(cond.Values) > 0 && strings.HasPrefix(valStr, cond.Values[0])
	case "ends_with":
		return len(cond.Values) > 0 && strings.HasSuffix(valStr, cond.Values[0])
	case "gt", "gte", "lt", "lte":
		if len(cond.Values) == 0 {
			return false
		}
		a, okA := toFloat64(rawVal)
		b, errB := strconv.ParseFloat(strings.TrimSpace(cond.Values[0]), 64)
		if !okA || errB != nil || math.IsNaN(a) || math.IsNaN(b) {
			return false
		}
		switch cond.Operator {
		case "gt":
			return a > b
		case "gte":
			return a >= b
		case "lt":
			return a < b
		case "lte":
			return a <= b
		}
	}
	return false
}

func stringifyAttr(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case bool:
		if t {
			return "true"
		}
		return "false"
	case int:
		return strconv.Itoa(t)
	case int64:
		return strconv.FormatInt(t, 10)
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64)
	default:
		return fmt.Sprintf("%v", v)
	}
}

func toFloat64(v any) (float64, bool) {
	switch t := v.(type) {
	case float64:
		return t, true
	case float32:
		return float64(t), true
	case int:
		return float64(t), true
	case int64:
		return float64(t), true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(t), 64)
		return f, err == nil
	default:
		return 0, false
	}
}

func inTimeWindow(startAt, endAt string, now time.Time) bool {
	if s := strings.TrimSpace(startAt); s != "" {
		t, err := time.Parse(time.RFC3339, s)
		if err != nil {
			return false
		}
		if now.Before(t) {
			return false
		}
	}
	if e := strings.TrimSpace(endAt); e != "" {
		t, err := time.Parse(time.RFC3339, e)
		if err != nil {
			return false
		}
		if now.After(t) {
			return false
		}
	}
	return true
}

func containsString(list []string, target string) bool {
	for _, s := range list {
		if strings.TrimSpace(s) == target {
			return true
		}
	}
	return false
}

func effectiveOffVariant(flag FlagConfig) string {
	if flag.OffVariant != "" {
		return flag.OffVariant
	}
	if flag.Type == "boolean" {
		return "false"
	}
	return flag.DefaultVariant
}

func effectiveDefaultVariant(flag FlagConfig) string {
	if flag.DefaultVariant != "" {
		return flag.DefaultVariant
	}
	if flag.Type == "boolean" {
		return "false"
	}
	if len(flag.Variants) > 0 {
		return flag.Variants[0].Key
	}
	return ""
}

func resolveVariantValue(flag FlagConfig, key string) any {
	for _, v := range flag.Variants {
		if v.Key == key {
			return v.Value
		}
	}
	if flag.Type == "boolean" {
		return key == "true"
	}
	return key
}

// DetectCycle inspects a flag dependency graph (flagKey -> []prerequisiteFlagKeys)
// and returns the cycle path (e.g. ["a", "b", "a"]) if a cycle exists, or nil if acyclic.
func DetectCycle(deps map[string][]string) []string {
	const (
		unvisited = 0
		visiting  = 1
		visited   = 2
	)
	state := make(map[string]int, len(deps))
	var path []string

	var dfs func(node string) []string
	dfs = func(node string) []string {
		state[node] = visiting
		path = append(path, node)
		for _, next := range deps[node] {
			if state[next] == visiting {
				// Extract cycle slice
				for i, p := range path {
					if p == next {
						cycle := make([]string, len(path[i:])+1)
						copy(cycle, path[i:])
						cycle[len(cycle)-1] = next
						return cycle
					}
				}
				return []string{node, next}
			}
			if state[next] == unvisited {
				if cycle := dfs(next); cycle != nil {
					return cycle
				}
			}
		}
		path = path[:len(path)-1]
		state[node] = visited
		return nil
	}

	for node := range deps {
		if state[node] == unvisited {
			if cycle := dfs(node); cycle != nil {
				return cycle
			}
		}
	}
	return nil
}
