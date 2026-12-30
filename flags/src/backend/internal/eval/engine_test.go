package eval

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

type goldenFile struct {
	Version  string              `json:"version"`
	Now      string              `json:"now"`
	Snapshot EnvironmentSnapshot `json:"snapshot"`
	Cases    []goldenCase        `json:"cases"`
}

type goldenCase struct {
	Name     string         `json:"name"`
	FlagKey  string         `json:"flagKey"`
	Subject  SubjectContext `json:"subject"`
	Expected struct {
		VariantKey    string `json:"variantKey"`
		Value         any    `json:"value"`
		Reason        string `json:"reason"`
		MatchedRuleID string `json:"matchedRuleId"`
		FailedPrereq  string `json:"failedPrereq"`
		Bucket        *int   `json:"bucket"`
		VariantBucket *int   `json:"variantBucket"`
	} `json:"expected"`
}

func TestGoldenCases(t *testing.T) {
	path := filepath.Join("..", "..", "..", "shared", "golden_cases.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read golden_cases.json: %v", err)
	}
	var gf goldenFile
	if err := json.Unmarshal(raw, &gf); err != nil {
		t.Fatalf("unmarshal golden_cases.json: %v", err)
	}
	now, err := time.Parse(time.RFC3339, gf.Now)
	if err != nil {
		t.Fatalf("parse now: %v", err)
	}

	for _, tc := range gf.Cases {
		t.Run(tc.Name, func(t *testing.T) {
			res := Evaluate(&gf.Snapshot, tc.FlagKey, tc.Subject, EvalOptions{Now: now})
			if res.VariantKey != tc.Expected.VariantKey {
				t.Errorf("variantKey: got %q, want %q (full=%+v)", res.VariantKey, tc.Expected.VariantKey, res)
			}
			if !reflect.DeepEqual(res.Value, tc.Expected.Value) {
				t.Errorf("value: got %#v, want %#v", res.Value, tc.Expected.Value)
			}
			if res.Reason != tc.Expected.Reason {
				t.Errorf("reason: got %q, want %q", res.Reason, tc.Expected.Reason)
			}
			if tc.Expected.MatchedRuleID != "" && res.MatchedRuleID != tc.Expected.MatchedRuleID {
				t.Errorf("matchedRuleId: got %q, want %q", res.MatchedRuleID, tc.Expected.MatchedRuleID)
			}
			if tc.Expected.FailedPrereq != "" && res.FailedPrereq != tc.Expected.FailedPrereq {
				t.Errorf("failedPrereq: got %q, want %q", res.FailedPrereq, tc.Expected.FailedPrereq)
			}
			if tc.Expected.Bucket != nil {
				if res.Bucket == nil || *res.Bucket != *tc.Expected.Bucket {
					t.Errorf("bucket: got %v, want %d", res.Bucket, *tc.Expected.Bucket)
				}
			}
			if tc.Expected.VariantBucket != nil {
				if res.VariantBucket == nil || *res.VariantBucket != *tc.Expected.VariantBucket {
					t.Errorf("variantBucket: got %v, want %d", res.VariantBucket, *tc.Expected.VariantBucket)
				}
			}
		})
	}
}

// Blocking case 1: Expanding 5% -> 20% preserves 100% of original 5% matched subjects.
func TestMonotonicRollout5To20Percent(t *testing.T) {
	pct5 := 5.0
	pct20 := 20.0

	makeSnap := func(pct float64) *EnvironmentSnapshot {
		return &EnvironmentSnapshot{
			EnvKey: "prod",
			Flags: map[string]FlagConfig{
				"checkout_new_ui": {
					Key:            "checkout_new_ui",
					Type:           "boolean",
					Enabled:        true,
					DefaultVariant: "false",
					OffVariant:     "false",
					Variants:       []Variant{{Key: "true", Value: true}, {Key: "false", Value: false}},
					Rules: []Rule{
						{ID: "r1", Name: "Rollout", Enabled: true, Percentage: &pct, ServeVariant: "true"},
					},
				},
			},
		}
	}

	snap5 := makeSnap(pct5)
	snap20 := makeSnap(pct20)

	matched5 := 0
	matched20 := 0
	for i := 0; i < 2000; i++ {
		subj := SubjectContext{SubjectKey: fmt.Sprintf("order-user-%04d", i)}
		r5 := Evaluate(snap5, "checkout_new_ui", subj)
		r20 := Evaluate(snap20, "checkout_new_ui", subj)
		if r5.VariantKey == "true" {
			matched5++
			if r20.VariantKey != "true" {
				t.Fatalf("subject %s matched at 5%% (bucket=%d) but dropped at 20%%!", subj.SubjectKey, *r5.Bucket)
			}
		}
		if r20.VariantKey == "true" {
			matched20++
		}
	}
	if matched5 == 0 || matched20 <= matched5 {
		t.Fatalf("unexpected rollout counts: 5%%=%d, 20%%=%d", matched5, matched20)
	}
}

// Blocking case 2: Cyclic prerequisite detection (A->B->A and A->B->C->A).
func TestDetectCycle(t *testing.T) {
	// Direct 2-node cycle A -> B -> A
	c2 := DetectCycle(map[string][]string{
		"flag_a": {"flag_b"},
		"flag_b": {"flag_a"},
	})
	if len(c2) < 3 {
		t.Fatalf("expected 2-node cycle, got %v", c2)
	}

	// 3-node cycle A -> B -> C -> A
	c3 := DetectCycle(map[string][]string{
		"flag_a": {"flag_b"},
		"flag_b": {"flag_c"},
		"flag_c": {"flag_a"},
		"flag_d": {"flag_a"},
	})
	if len(c3) < 4 {
		t.Fatalf("expected 3-node cycle, got %v", c3)
	}

	// Self cycle A -> A
	c1 := DetectCycle(map[string][]string{
		"flag_a": {"flag_a"},
	})
	if len(c1) < 2 {
		t.Fatalf("expected self cycle, got %v", c1)
	}

	// Acyclic DAG A -> B, A -> C, B -> D, C -> D
	ok := DetectCycle(map[string][]string{
		"flag_a": {"flag_b", "flag_c"},
		"flag_b": {"flag_d"},
		"flag_c": {"flag_d"},
		"flag_d": {},
	})
	if ok != nil {
		t.Fatalf("expected no cycle for valid DAG, got %v", ok)
	}
}
