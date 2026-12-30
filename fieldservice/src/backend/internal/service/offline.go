package service

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"github.com/dootask/fieldservice/internal/auth"
)

type OfflineEvent struct {
	DeviceSeq  int             `json:"deviceSeq"`
	TaskID     string          `json:"taskId"`
	EventType  string          `json:"eventType"`
	OccurredAt string          `json:"occurredAt"`
	Payload    json.RawMessage `json:"payload"`
}

type OfflineSyncInput struct {
	DeviceID string         `json:"deviceId"`
	Events   []OfflineEvent `json:"events"`
}

type OfflineSyncItemResult struct {
	DeviceSeq int    `json:"deviceSeq"`
	TaskID    string `json:"taskId"`
	EventType string `json:"eventType"`
	Status    string `json:"status"` // applied | deduplicated | conflict | error
	Message   string `json:"message,omitempty"`
}

type OfflineSyncResult struct {
	DeviceID     string                  `json:"deviceId"`
	Applied      int                     `json:"applied"`
	Deduplicated int                     `json:"deduplicated"`
	Conflicts    int                     `json:"conflicts"`
	Results      []OfflineSyncItemResult `json:"results"`
}

// SyncOfflineEvents sorts incoming offline events by (deviceSeq ASC, occurredAt ASC),
// deduplicates already processed (deviceId, deviceSeq) pairs, rejects high-risk online-only
// actions (signoff, complete, approve_extra, revise_report, cancel), and replays safe offline
// actions in chronological device sequence order.
func (s *Service) SyncOfflineEvents(ctx context.Context, user *auth.User, in OfflineSyncInput) (*OfflineSyncResult, error) {
	deviceID := strings.TrimSpace(in.DeviceID)
	if deviceID == "" {
		return nil, fmt.Errorf("%w: deviceId is required", ErrValidation)
	}
	if len(in.Events) == 0 {
		return &OfflineSyncResult{DeviceID: deviceID, Results: []OfflineSyncItemResult{}}, nil
	}

	sorted := make([]OfflineEvent, len(in.Events))
	copy(sorted, in.Events)
	sort.SliceStable(sorted, func(i, j int) bool {
		if sorted[i].DeviceSeq != sorted[j].DeviceSeq {
			return sorted[i].DeviceSeq < sorted[j].DeviceSeq
		}
		return sorted[i].OccurredAt < sorted[j].OccurredAt
	})

	res := &OfflineSyncResult{
		DeviceID: deviceID,
		Results:  make([]OfflineSyncItemResult, 0, len(sorted)),
	}

	for _, ev := range sorted {
		if ev.DeviceSeq <= 0 || strings.TrimSpace(ev.TaskID) == "" {
			res.Conflicts++
			res.Results = append(res.Results, OfflineSyncItemResult{
				DeviceSeq: ev.DeviceSeq,
				TaskID:    ev.TaskID,
				EventType: ev.EventType,
				Status:    "conflict",
				Message:   "invalid deviceSeq or taskId",
			})
			continue
		}

		// High-risk actions MUST be verified online — never executed via offline replay
		switch ev.EventType {
		case "signoff", "complete", "approve_extra", "revise_report", "cancel":
			res.Conflicts++
			res.Results = append(res.Results, OfflineSyncItemResult{
				DeviceSeq: ev.DeviceSeq,
				TaskID:    ev.TaskID,
				EventType: ev.EventType,
				Status:    "conflict",
				Message:   "online_verification_required: high-risk signoff/completion/approval actions must be executed online",
			})
			continue
		}

		// Deduplicate by (device_id, device_seq)
		var existingStatus string
		err := s.db.QueryRowContext(ctx, `SELECT status FROM offline_receipts WHERE device_id = ? AND device_seq = ?`, deviceID, ev.DeviceSeq).Scan(&existingStatus)
		if err == nil && existingStatus != "" {
			res.Deduplicated++
			res.Results = append(res.Results, OfflineSyncItemResult{
				DeviceSeq: ev.DeviceSeq,
				TaskID:    ev.TaskID,
				EventType: ev.EventType,
				Status:    "deduplicated",
				Message:   "already processed",
			})
			continue
		}

		var applyErr error
		switch ev.EventType {
		case "depart":
			var p CheckinInput
			_ = json.Unmarshal(ev.Payload, &p)
			if p.OccurredAt == "" {
				p.OccurredAt = ev.OccurredAt
			}
			p.DeviceID = deviceID
			p.DeviceSeq = ev.DeviceSeq
			_, applyErr = s.DepartTask(ctx, user, ev.TaskID, p)

		case "arrive":
			var p CheckinInput
			_ = json.Unmarshal(ev.Payload, &p)
			if p.OccurredAt == "" {
				p.OccurredAt = ev.OccurredAt
			}
			p.DeviceID = deviceID
			p.DeviceSeq = ev.DeviceSeq
			_, _, applyErr = s.ArriveTask(ctx, user, ev.TaskID, p)

		case "checklist":
			var p SubmitChecklistInput
			_ = json.Unmarshal(ev.Payload, &p)
			if p.OccurredAt == "" {
				p.OccurredAt = ev.OccurredAt
			}
			p.DeviceID = deviceID
			p.DeviceSeq = ev.DeviceSeq
			_, applyErr = s.SubmitChecklist(ctx, user, ev.TaskID, p)

		case "material_draft":
			var p RecordMaterialsInput
			_ = json.Unmarshal(ev.Payload, &p)
			_, applyErr = s.RecordMaterials(ctx, user, ev.TaskID, p)

		case "note":
			var orderID string
			if err := s.db.QueryRowContext(ctx, `SELECT order_id FROM order_tasks WHERE id = ?`, ev.TaskID).Scan(&orderID); err != nil {
				applyErr = ErrNotFound
			} else {
				allowed, err := s.CanAccessOrder(ctx, user, orderID)
				if err != nil {
					applyErr = err
				} else if !allowed {
					applyErr = ErrForbidden
				} else {
					ts, err := parseTimeFlexible(ev.OccurredAt)
					if err != nil {
						applyErr = err
					} else {
						_, applyErr = s.db.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, device_id, device_seq, occurred_at, created_at)
							VALUES(?,?,?,'task.offline_note',?,?,?,?,?,?,?)`,
							newID("evt"), orderID, ev.TaskID, user.UserID, user.Nickname, string(ev.Payload), deviceID, ev.DeviceSeq, ts.Format("2006-01-02T15:04:05Z07:00"), nowUTC())
					}
				}
			}
		default:
			applyErr = fmt.Errorf("%w: unsupported offline eventType %q", ErrValidation, ev.EventType)
		}

		if applyErr != nil {
			res.Conflicts++
			res.Results = append(res.Results, OfflineSyncItemResult{
				DeviceSeq: ev.DeviceSeq,
				TaskID:    ev.TaskID,
				EventType: ev.EventType,
				Status:    "conflict",
				Message:   applyErr.Error(),
			})
			continue
		}

		_, _ = s.db.ExecContext(ctx, `INSERT OR IGNORE INTO offline_receipts(device_id, device_seq, task_id, event_type, status, result_json, processed_at) VALUES(?,?,?,?,'applied','{}',?)`,
			deviceID, ev.DeviceSeq, ev.TaskID, ev.EventType, nowUTC())
		res.Applied++
		res.Results = append(res.Results, OfflineSyncItemResult{
			DeviceSeq: ev.DeviceSeq,
			TaskID:    ev.TaskID,
			EventType: ev.EventType,
			Status:    "applied",
		})
	}

	return res, nil
}
