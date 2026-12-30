package engine

import (
	"crypto/sha256"
	"encoding/hex"
	"sort"
	"time"

	"github.com/dootask/analytics/internal/model"
)

const (
	SessionIdleTimeout       = 30 * time.Minute
	LateEventRecomputeWindow = 48 * time.Hour
)

// ClassifyLateEvent determines whether an incoming event is within the 48h recompute window
// or beyond it (must be isolated from active sessionization).
func ClassifyLateEvent(occurredAt, receivedAt time.Time) (isLateRecompute bool, isLateIsolated bool) {
	if receivedAt.Before(occurredAt) {
		return false, false
	}
	lag := receivedAt.Sub(occurredAt)
	if lag > LateEventRecomputeWindow {
		return false, true
	}
	if lag > 5*time.Minute {
		return true, false
	}
	return false, false
}

// BuildVisitorSessions splits a single visitor's consented live events into sessions
// using the strict 30-minute idle timeout rule (> 30m between adjacent events starts a new session).
// Returns computed SessionRecords and a map of event.ID -> session.ID.
func BuildVisitorSessions(
	siteID string,
	visitorID string,
	timezone string,
	events []model.EventRecord,
	goalEvents map[string]bool,
) ([]model.SessionRecord, map[string]string) {
	sessions := make([]model.SessionRecord, 0)
	eventSessionMap := make(map[string]string)
	if visitorID == "" || len(events) == 0 {
		return sessions, eventSessionMap
	}

	type parsedEvent struct {
		ev model.EventRecord
		ts time.Time
	}

	valid := make([]parsedEvent, 0, len(events))
	for _, ev := range events {
		if !ev.Consent || ev.VisitorID == "" || ev.LateIsolated {
			continue
		}
		ts, err := time.Parse(time.RFC3339, ev.OccurredAt)
		if err != nil {
			continue
		}
		valid = append(valid, parsedEvent{ev: ev, ts: ts.UTC()})
	}
	if len(valid) == 0 {
		return sessions, eventSessionMap
	}

	sort.Slice(valid, func(i, j int) bool {
		if !valid[i].ts.Equal(valid[j].ts) {
			return valid[i].ts.Before(valid[j].ts)
		}
		if valid[i].ev.EventID != valid[j].ev.EventID {
			return valid[i].ev.EventID < valid[j].ev.EventID
		}
		return valid[i].ev.ID < valid[j].ev.ID
	})

	var curGroup []parsedEvent
	flush := func() {
		if len(curGroup) == 0 {
			return
		}
		first := curGroup[0]
		last := curGroup[len(curGroup)-1]
		sessID := deterministicSessionID(siteID, visitorID, first.ts)

		pvCount := 0
		hasGoal := false
		entryPath := first.ev.PathTemplate
		exitPath := last.ev.PathTemplate
		for _, item := range curGroup {
			eventSessionMap[item.ev.ID] = sessID
			if item.ev.EventName == "page_view" {
				pvCount++
				exitPath = item.ev.PathTemplate
			}
			if goalEvents != nil && goalEvents[item.ev.EventName] {
				hasGoal = true
			}
		}

		dur := int(last.ts.Sub(first.ts).Seconds())
		if dur < 0 {
			dur = 0
		}

		sessions = append(sessions, model.SessionRecord{
			ID:            sessID,
			SiteID:        siteID,
			VisitorID:     visitorID,
			StartedAt:     first.ts.Format(time.RFC3339),
			EndedAt:       last.ts.Format(time.RFC3339),
			StartedDay:    DayInTimezone(first.ts, timezone),
			EntryPath:     entryPath,
			ExitPath:      exitPath,
			ReferrerHost:  first.ev.ReferrerHost,
			UTMSource:     first.ev.UTMSource,
			UTMMedium:     first.ev.UTMMedium,
			UTMCampaign:   first.ev.UTMCampaign,
			DeviceType:    first.ev.DeviceType,
			PageviewCount: pvCount,
			EventCount:    len(curGroup),
			HasGoal:       hasGoal,
			DurationSec:   dur,
		})
	}

	for _, item := range valid {
		if len(curGroup) > 0 {
			prev := curGroup[len(curGroup)-1]
			if item.ts.Sub(prev.ts) > SessionIdleTimeout {
				flush()
				curGroup = curGroup[:0]
			}
		}
		curGroup = append(curGroup, item)
	}
	flush()

	return sessions, eventSessionMap
}

func deterministicSessionID(siteID, visitorID string, startedAt time.Time) string {
	sum := sha256.Sum256([]byte(siteID + "|" + visitorID + "|" + startedAt.UTC().Format(time.RFC3339Nano)))
	return "s_" + hex.EncodeToString(sum[:8])
}
