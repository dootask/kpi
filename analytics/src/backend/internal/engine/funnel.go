package engine

import (
	"math"
	"sort"
	"strings"
	"time"

	"github.com/dootask/analytics/internal/model"
)

// EvaluateOrderedFunnel evaluates an ordered, non-consecutive, per-session funnel.
// Hard rules:
// 1. Only consented live events with a valid SessionID and !LateIsolated participate.
//    (Historical rollups and anonymous unconsented PVs NEVER participate.)
// 2. Within each session, events are ordered chronologically.
// 3. A session can enter each step at most once, strictly in sequence (S0 -> S1 -> ... -> Sk-1).
//    - A -> A -> B -> C in one session counts as 1 complete conversion.
//    - B -> A -> C does not complete (enters A, never sees B after A).
//    - A (session 1) and B -> C (>30m later, session 2) cannot chain across sessions.
// 4. Denominator is the number of sessions entering step 0.
func EvaluateOrderedFunnel(
	spec model.FunnelSpec,
	events []model.EventRecord,
	dateFrom string,
	dateTo string,
	suppressSmallSamples bool,
) model.FunnelRunResult {
	res := model.FunnelRunResult{
		FunnelID:            spec.ID,
		FunnelName:          spec.Name,
		SiteID:              spec.SiteID,
		DateFrom:            dateFrom,
		DateTo:              dateTo,
		SessionIdleMinutes:  int(SessionIdleTimeout.Minutes()),
		OrderMode:           "ordered_non_consecutive_in_session",
		KAnonymityApplied:   suppressSmallSamples,
		SuppressedThreshold: KAnonymityMinSessions,
		ExcludesHistorical:  true,
		Steps:               make([]model.FunnelStepResult, 0, len(spec.Steps)),
	}
	if len(spec.Steps) == 0 {
		zero := 0
		res.EnteredSessions = &zero
		res.CompletedSessions = &zero
		return res
	}

	type timedEvent struct {
		ev model.EventRecord
		ts time.Time
	}

	bySession := make(map[string][]timedEvent)
	for _, ev := range events {
		if !ev.Consent || ev.SessionID == "" || ev.LateIsolated {
			continue
		}
		if dateFrom != "" && ev.OccurredDay < dateFrom {
			continue
		}
		if dateTo != "" && ev.OccurredDay > dateTo {
			continue
		}
		ts, err := time.Parse(time.RFC3339, ev.OccurredAt)
		if err != nil {
			continue
		}
		bySession[ev.SessionID] = append(bySession[ev.SessionID], timedEvent{ev: ev, ts: ts.UTC()})
	}

	stepCount := len(spec.Steps)
	counts := make([]int, stepCount)
	stepDurations := make([][]int, stepCount)
	for i := range stepDurations {
		stepDurations[i] = make([]int, 0)
	}

	for _, evs := range bySession {
		sort.Slice(evs, func(i, j int) bool {
			if !evs[i].ts.Equal(evs[j].ts) {
				return evs[i].ts.Before(evs[j].ts)
			}
			if evs[i].ev.EventID != evs[j].ev.EventID {
				return evs[i].ev.EventID < evs[j].ev.EventID
			}
			return evs[i].ev.ID < evs[j].ev.ID
		})

		stepIdx := 0
		var prevTs time.Time
		for _, item := range evs {
			if stepIdx >= stepCount {
				break
			}
			step := spec.Steps[stepIdx]
			if !matchesFunnelStep(item.ev, step) {
				continue
			}
			counts[stepIdx]++
			if stepIdx > 0 {
				delta := int(item.ts.Sub(prevTs).Seconds())
				if delta < 0 {
					delta = 0
				}
				stepDurations[stepIdx] = append(stepDurations[stepIdx], delta)
			}
			prevTs = item.ts
			stepIdx++
		}
	}

	entered := counts[0]
	completed := counts[stepCount-1]

	topSuppressed := suppressSmallSamples && entered > 0 && entered < KAnonymityMinSessions
	if topSuppressed {
		res.Suppressed = true
	} else {
		e := entered
		res.EnteredSessions = &e
		if suppressSmallSamples && completed > 0 && completed < KAnonymityMinSessions {
			res.Suppressed = true
		} else {
			c := completed
			res.CompletedSessions = &c
			if entered > 0 {
				rate := round1(float64(completed) * 100.0 / float64(entered))
				res.OverallConversion = &rate
			}
		}
	}

	for i, step := range spec.Steps {
		cnt := counts[i]
		label := strings.TrimSpace(step.Label)
		if label == "" {
			label = step.EventName
		}
		sr := model.FunnelStepResult{
			StepIndex: i,
			EventName: step.EventName,
			Label:     label,
			PathMatch: step.PathMatch,
		}

		// Suppress any step with 0 < count < 10 or when top entered < 10 in k-anonymity mode.
		if suppressSmallSamples && (topSuppressed || (cnt > 0 && cnt < KAnonymityMinSessions)) {
			sr.Suppressed = true
			res.Steps = append(res.Steps, sr)
			continue
		}

		cVal := cnt
		sr.Sessions = &cVal

		if entered > 0 {
			r := round1(float64(cnt) * 100.0 / float64(entered))
			sr.ConversionFromTop = &r
		}
		if i == 0 {
			if entered > 0 {
				hundred := 100.0
				sr.StepConversionPct = &hundred
			}
			zero := 0
			sr.DropoffCount = &zero
			zeroF := 0.0
			sr.DropoffRate = &zeroF
		} else {
			prevCnt := counts[i-1]
			if suppressSmallSamples && prevCnt > 0 && prevCnt < KAnonymityMinSessions {
				sr.Suppressed = true
				sr.Sessions = nil
				sr.ConversionFromTop = nil
			} else if prevCnt > 0 {
				stepRate := round1(float64(cnt) * 100.0 / float64(prevCnt))
				sr.StepConversionPct = &stepRate
				drop := prevCnt - cnt
				if drop < 0 {
					drop = 0
				}
				sr.DropoffCount = &drop
				dropRate := round1(float64(drop) * 100.0 / float64(prevCnt))
				sr.DropoffRate = &dropRate
			}
			if med, ok := medianInt(stepDurations[i]); ok {
				sr.MedianSecFromPrev = &med
			}
		}
		res.Steps = append(res.Steps, sr)
	}

	return res
}

func matchesFunnelStep(ev model.EventRecord, step model.FunnelStepSpec) bool {
	if ev.EventName != strings.TrimSpace(step.EventName) {
		return false
	}
	pm := strings.TrimSpace(step.PathMatch)
	if pm == "" {
		return true
	}
	if strings.HasSuffix(pm, "*") {
		return strings.HasPrefix(ev.PathTemplate, strings.TrimSuffix(pm, "*"))
	}
	return ev.PathTemplate == pm
}

func medianInt(vals []int) (int, bool) {
	if len(vals) == 0 {
		return 0, false
	}
	cp := make([]int, len(vals))
	copy(cp, vals)
	sort.Ints(cp)
	n := len(cp)
	if n%2 == 1 {
		return cp[n/2], true
	}
	return (cp[n/2-1] + cp[n/2]) / 2, true
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}
