package service

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/dootask/queue/internal/model"
	"github.com/google/uuid"
)

type IssueTicketInput struct {
	SiteID      string `json:"site_id"`
	QueueID     string `json:"queue_id"`
	Source      string `json:"source"` // qr | kiosk | desk | transfer
	Priority    string `json:"priority"` // normal | priority | vip
	Reason      string `json:"priority_reason"`
	DeviceKey   string `json:"device_key"`
	CustomerTag string `json:"customer_tag"`
	Notes       string `json:"notes"`
	Passcode    string `json:"passcode"`
}

type IssueTicketResult struct {
	Ticket       *model.Ticket `json:"ticket"`
	Deduplicated bool          `json:"deduplicated"`
}

func (s *Service) IssueTicket(user *model.User, in IssueTicketInput) (*IssueTicketResult, error) {
	site, err := s.GetSiteByID(in.SiteID)
	if err != nil {
		return nil, err
	}
	if site.Status != "active" {
		return nil, fmt.Errorf("%w: site is not active", ErrInvalidState)
	}
	q, err := s.GetQueueByID(in.QueueID)
	if err != nil || q.SiteID != site.ID {
		return nil, ErrNotFound
	}
	if !q.IsActive {
		return nil, fmt.Errorf("%w: queue is inactive", ErrInvalidState)
	}

	source := defaultStr(in.Source, "desk")
	if source == "desk" {
		if user == nil || !s.CanAccessSite(user, site) {
			return nil, ErrForbidden
		}
	} else {
		// Public/external take
		if source == "qr" && !site.AllowRemoteTake {
			return nil, ErrRemoteDisabled
		}
		if site.DynamicPasscodeEnabled && strings.TrimSpace(site.DynamicPasscode) != "" {
			if strings.TrimSpace(in.Passcode) != strings.TrimSpace(site.DynamicPasscode) {
				return nil, ErrPasscodeRequired
			}
		}
		// Rate limit per site + device
		bucket := site.ID + ":" + defaultStr(in.DeviceKey, "anon")
		if !s.CheckRateLimit(bucket, site.TakeRateLimitPerMin) {
			return nil, ErrRateLimited
		}
	}

	priority := defaultStr(in.Priority, model.PriorityNormal)
	if priority != model.PriorityNormal && priority != model.PriorityPriority && priority != model.PriorityVIP {
		priority = model.PriorityNormal
	}
	if priority != model.PriorityNormal {
		if !q.PriorityEnabled {
			return nil, fmt.Errorf("%w: priority is disabled for this queue", ErrInvalidInput)
		}
		if source != "desk" && source != "transfer" {
			// Public/anonymous callers cannot self-assign priority
			priority = model.PriorityNormal
		}
	}

	s.mu.Lock()
	var createdEv *model.CallEvent
	var result *IssueTicketResult
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		now := s.Now()
		day, err := s.ensureServiceDayTx(tx, site, now)
		if err != nil {
			return err
		}
		if day.Status != "open" {
			return fmt.Errorf("%w: service day is closed", ErrInvalidState)
		}

		// Duplicate take-ticket idempotency: same device_key + active ticket returns existing ticket
		deviceKey := strings.TrimSpace(in.DeviceKey)
		if deviceKey != "" {
			var existingID string
			err := tx.QueryRow(`SELECT id FROM tickets
				WHERE site_id = ? AND service_day_id = ? AND queue_id = ? AND device_key = ?
				  AND status IN ('waiting', 'called', 'serving')
				ORDER BY created_at DESC LIMIT 1`,
				site.ID, day.ID, q.ID, deviceKey,
			).Scan(&existingID)
			if err == nil && existingID != "" {
				t, err := s.loadTicketTx(tx, existingID)
				if err != nil {
					return err
				}
				result = &IssueTicketResult{Ticket: t, Deduplicated: true}
				return nil
			}
		}

		// Enforce waiting & daily limits
		var queueWaiting, siteWaiting, siteIssuedToday int
		_ = tx.QueryRow(`SELECT COUNT(1) FROM tickets WHERE queue_id = ? AND status = 'waiting'`, q.ID).Scan(&queueWaiting)
		if q.MaxWaiting > 0 && queueWaiting >= q.MaxWaiting {
			return ErrQueueFull
		}
		_ = tx.QueryRow(`SELECT COUNT(1) FROM tickets WHERE site_id = ? AND status = 'waiting'`, site.ID).Scan(&siteWaiting)
		if site.MaxWaitingTotal > 0 && siteWaiting >= site.MaxWaitingTotal {
			return ErrQueueFull
		}
		_ = tx.QueryRow(`SELECT COUNT(1) FROM tickets WHERE site_id = ? AND service_day_id = ?`, site.ID, day.ID).Scan(&siteIssuedToday)
		if site.TakeDailyLimit > 0 && siteIssuedToday >= site.TakeDailyLimit {
			return ErrQueueFull
		}

		// Ensure sequence row exists
		_, err = tx.Exec(`INSERT OR IGNORE INTO queue_sequences(site_id, service_day_id, queue_id, next_seq, normal_since_priority, priority_used_today)
			VALUES (?, ?, ?, 1, 0, 0)`, site.ID, day.ID, q.ID)
		if err != nil {
			return err
		}

		var seqNum, prioUsed int
		if err := tx.QueryRow(`SELECT next_seq, priority_used_today FROM queue_sequences
			WHERE site_id = ? AND service_day_id = ? AND queue_id = ?`, site.ID, day.ID, q.ID).Scan(&seqNum, &prioUsed); err != nil {
			return err
		}
		if priority != model.PriorityNormal && q.MaxPriorityDaily > 0 && prioUsed >= q.MaxPriorityDaily {
			return fmt.Errorf("%w: daily priority quota reached for queue %s", ErrConflict, q.Name)
		}

		prioInc := 0
		if priority != model.PriorityNormal {
			prioInc = 1
		}
		_, err = tx.Exec(`UPDATE queue_sequences SET next_seq = next_seq + 1, priority_used_today = priority_used_today + ?
			WHERE site_id = ? AND service_day_id = ? AND queue_id = ?`, prioInc, site.ID, day.ID, q.ID)
		if err != nil {
			return err
		}

		ticketID := uuid.NewString()
		ticketNo := fmt.Sprintf("%s%03d", q.Prefix, seqNum)
		pubToken := randomToken("qtk_", 18)
		pubHash := sha256Hex(pubToken)
		nowStr := now.Format(time.RFC3339Nano)

		_, err = tx.Exec(`INSERT INTO tickets(id, site_id, service_day_id, service_date, queue_id, ticket_no, seq_num, source,
			priority, priority_reason, status, device_key, customer_tag, notes, called_window_id, called_by, call_count,
			parent_ticket_id, public_token, public_token_hash, created_at, updated_at, version)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?, ?, ?, '', 0, 0, '', ?, ?, ?, ?, 1)`,
			ticketID, site.ID, day.ID, day.ServiceDate, q.ID, ticketNo, seqNum, source,
			priority, strings.TrimSpace(in.Reason), deviceKey, strings.TrimSpace(in.CustomerTag),
			strings.TrimSpace(in.Notes), pubToken, pubHash, nowStr, nowStr,
		)
		if err != nil {
			return err
		}

		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: day.ID,
			TicketID:     ticketID,
			TicketNo:     ticketNo,
			QueueID:      q.ID,
			QueueName:    q.Name,
			EventType:    "issued",
			ActorID:      actorID(user),
			ActorName:    actorName(user, source),
			Reason:       strings.TrimSpace(in.Reason),
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		_ = s.writeAuditTx(tx, site.ID, "ticket", ticketID, "issue", user, nil, map[string]any{
			"ticket_no": ticketNo, "queue": q.Name, "priority": priority, "source": source,
		}, strings.TrimSpace(in.Reason), source, "")

		t, err := s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		createdEv = ev
		result = &IssueTicketResult{Ticket: t, Deduplicated: false}
		return nil
	}()
	if err != nil {
		return nil, err
	}
	if createdEv != nil {
		s.hub.Publish(*createdEv)
	}
	return result, nil
}

// CallNext atomically claims the next eligible waiting ticket for windowID.
// Enforces:
// 1. Concurrency safety: two windows racing for the last waiting ticket -> strictly one succeeds.
// 2. One active ticket per window.
// 3. Fair 3:1 priority interleaving + long-wait anti-starvation.
func (s *Service) CallNext(user *model.User, windowID string, preferredQueueID string) (*model.Ticket, *model.CallEvent, error) {
	win, err := s.GetWindowByID(windowID)
	if err != nil {
		return nil, nil, err
	}
	site, err := s.GetSiteByID(win.SiteID)
	if err != nil {
		return nil, nil, err
	}
	if !s.CanOperateWindow(user, site, win) {
		return nil, nil, ErrForbidden
	}

	s.mu.Lock()
	var calledTicket *model.Ticket
	var emittedEv *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		// Reload live window state inside transaction
		var winStatus, curTicketID, skillsJSON, winName, winZone string
		if err := tx.QueryRow(`SELECT status, current_ticket_id, skill_queue_ids_json, name, zone FROM windows WHERE id = ?`, windowID).
			Scan(&winStatus, &curTicketID, &skillsJSON, &winName, &winZone); err != nil {
			return err
		}
		if winStatus != "open" {
			return fmt.Errorf("%w: window is currently %s", ErrInvalidState, winStatus)
		}
		if curTicketID != "" {
			// Verify the ticket is truly still active
			var st string
			if err := tx.QueryRow(`SELECT status FROM tickets WHERE id = ?`, curTicketID).Scan(&st); err == nil && (st == model.TicketStatusCalled || st == model.TicketStatusServing) {
				return fmt.Errorf("%w: window already has an active ticket", ErrConflict)
			}
		}

		var skillIDs []string
		_ = json.Unmarshal([]byte(skillsJSON), &skillIDs)
		if preferredQueueID != "" {
			if len(skillIDs) > 0 && !slices.Contains(skillIDs, preferredQueueID) {
				return fmt.Errorf("%w: queue not bound to this window", ErrForbidden)
			}
			skillIDs = []string{preferredQueueID}
		}
		if len(skillIDs) == 0 {
			return fmt.Errorf("%w: window has no bound queues", ErrInvalidState)
		}

		// Load all waiting tickets in bound queues
		placeholders := strings.Repeat("?,", len(skillIDs))
		placeholders = placeholders[:len(placeholders)-1]
		args := make([]any, 0, len(skillIDs)+1)
		args = append(args, site.ID)
		for _, qid := range skillIDs {
			args = append(args, qid)
		}

		rows, err := tx.Query(`SELECT id, service_day_id, queue_id, ticket_no, priority, created_at
			FROM tickets
			WHERE site_id = ? AND status = 'waiting' AND queue_id IN (`+placeholders+`)
			ORDER BY created_at ASC, seq_num ASC`, args...)
		if err != nil {
			return err
		}
		type cand struct {
			ID           string
			ServiceDayID string
			QueueID      string
			TicketNo     string
			Priority     string
			CreatedAt    time.Time
		}
		var normals, prios []cand
		for rows.Next() {
			var c cand
			var createdRaw string
			if err := rows.Scan(&c.ID, &c.ServiceDayID, &c.QueueID, &c.TicketNo, &c.Priority, &createdRaw); err != nil {
				_ = rows.Close()
				return err
			}
			c.CreatedAt, _ = parseTime(createdRaw)
			if c.Priority == model.PriorityNormal {
				normals = append(normals, c)
			} else {
				prios = append(prios, c)
			}
		}
		_ = rows.Close()

		if len(normals) == 0 && len(prios) == 0 {
			return ErrNoWaitingTicket
		}

		now := s.Now()
		var chosen cand
		chosePriority := false

		// Sort priority candidates: VIP before priority, then oldest first
		sort.SliceStable(prios, func(i, j int) bool {
			if prios[i].Priority != prios[j].Priority {
				return prios[i].Priority == model.PriorityVIP
			}
			return prios[i].CreatedAt.Before(prios[j].CreatedAt)
		})

		if len(prios) == 0 {
			chosen = normals[0]
		} else if len(normals) == 0 {
			chosen = prios[0]
			chosePriority = true
		} else {
			// Both normal and priority waiting exist!
			// Step 1: Long-wait protection for oldest normal ticket
			longWaitThreshold := time.Duration(defaultInt(site.LongWaitBoostMin, 30)) * time.Minute
			if now.Sub(normals[0].CreatedAt) >= longWaitThreshold {
				chosen = normals[0]
			} else {
				// Step 2: Check 3:1 ratio streak on priority candidate's queue
				pCand := prios[0]
				var ratioNormal int
				_ = tx.QueryRow(`SELECT priority_ratio_normal FROM queues WHERE id = ?`, pCand.QueueID).Scan(&ratioNormal)
				if ratioNormal <= 0 {
					ratioNormal = defaultInt(site.PriorityRatioNormal, 3)
				}
				var normalSincePrio int
				_ = tx.QueryRow(`SELECT normal_since_priority FROM queue_sequences WHERE site_id = ? AND service_day_id = ? AND queue_id = ?`,
					site.ID, pCand.ServiceDayID, pCand.QueueID).Scan(&normalSincePrio)

				if normalSincePrio >= ratioNormal {
					chosen = pCand
					chosePriority = true
				} else {
					chosen = normals[0]
				}
			}
		}

		nowStr := now.Format(time.RFC3339Nano)
		// Atomic conditional claim
		res, err := tx.Exec(`UPDATE tickets
			SET status = 'called', called_window_id = ?, called_by = ?, call_count = call_count + 1,
				called_at = ?, updated_at = ?, version = version + 1
			WHERE id = ? AND status = 'waiting'`,
			windowID, actorID(user), nowStr, nowStr, chosen.ID,
		)
		if err != nil {
			return err
		}
		affected, _ := res.RowsAffected()
		if affected != 1 {
			return ErrConflict
		}

		// Update fairness counter on the queue sequence
		_, _ = tx.Exec(`INSERT OR IGNORE INTO queue_sequences(site_id, service_day_id, queue_id, next_seq, normal_since_priority, priority_used_today)
			VALUES (?, ?, ?, 1, 0, 0)`, site.ID, chosen.ServiceDayID, chosen.QueueID)
		if chosePriority {
			_, _ = tx.Exec(`UPDATE queue_sequences SET normal_since_priority = 0 WHERE site_id = ? AND service_day_id = ? AND queue_id = ?`,
				site.ID, chosen.ServiceDayID, chosen.QueueID)
		} else {
			_, _ = tx.Exec(`UPDATE queue_sequences SET normal_since_priority = normal_since_priority + 1 WHERE site_id = ? AND service_day_id = ? AND queue_id = ?`,
				site.ID, chosen.ServiceDayID, chosen.QueueID)
		}

		_, err = tx.Exec(`UPDATE windows SET current_ticket_id = ?, updated_at = ?, version = version + 1 WHERE id = ?`,
			chosen.ID, nowStr, windowID)
		if err != nil {
			return err
		}

		var qName string
		_ = tx.QueryRow(`SELECT name FROM queues WHERE id = ?`, chosen.QueueID).Scan(&qName)

		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: chosen.ServiceDayID,
			TicketID:     chosen.ID,
			TicketNo:     chosen.TicketNo,
			QueueID:      chosen.QueueID,
			QueueName:    qName,
			WindowID:     windowID,
			WindowName:   winName,
			Zone:         winZone,
			EventType:    "called",
			ActorID:      actorID(user),
			ActorName:    actorName(user, "desk"),
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		_ = s.writeAuditTx(tx, site.ID, "ticket", chosen.ID, "call_next", user, map[string]any{"status": "waiting"}, map[string]any{
			"status": "called", "window_id": windowID, "window_name": winName, "priority": chosen.Priority,
		}, "", "ui", "")

		t, err := s.loadTicketTx(tx, chosen.ID)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		calledTicket = t
		emittedEv = ev
		return nil
	}()
	if err != nil {
		return nil, nil, err
	}
	if emittedEv != nil {
		s.hub.Publish(*emittedEv)
	}
	return calledTicket, emittedEv, nil
}

func (s *Service) RecallTicket(user *model.User, windowID, ticketID string) (*model.Ticket, *model.CallEvent, error) {
	win, err := s.GetWindowByID(windowID)
	if err != nil {
		return nil, nil, err
	}
	site, err := s.GetSiteByID(win.SiteID)
	if err != nil {
		return nil, nil, err
	}
	if !s.CanOperateWindow(user, site, win) {
		return nil, nil, ErrForbidden
	}

	s.mu.Lock()
	var ticket *model.Ticket
	var emitted *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		t, err := s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if t.Status != model.TicketStatusCalled || t.CalledWindowID != windowID {
			return fmt.Errorf("%w: only currently called ticket at this window can be recalled", ErrInvalidState)
		}
		nowStr := s.Now().Format(time.RFC3339Nano)
		res, err := tx.Exec(`UPDATE tickets SET call_count = call_count + 1, called_at = ?, updated_at = ?, version = version + 1
			WHERE id = ? AND status = 'called' AND called_window_id = ?`, nowStr, nowStr, ticketID, windowID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}
		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: t.ServiceDayID,
			TicketID:     t.ID,
			TicketNo:     t.TicketNo,
			QueueID:      t.QueueID,
			QueueName:    t.QueueName,
			WindowID:     win.ID,
			WindowName:   win.Name,
			Zone:         win.Zone,
			EventType:    "recalled",
			ActorID:      actorID(user),
			ActorName:    actorName(user, "desk"),
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		t, err = s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		ticket = t
		emitted = ev
		return nil
	}()
	if err != nil {
		return nil, nil, err
	}
	if emitted != nil {
		s.hub.Publish(*emitted)
	}
	return ticket, emitted, nil
}

func (s *Service) StartServing(user *model.User, windowID, ticketID string) (*model.Ticket, error) {
	win, err := s.GetWindowByID(windowID)
	if err != nil {
		return nil, err
	}
	site, err := s.GetSiteByID(win.SiteID)
	if err != nil {
		return nil, err
	}
	if !s.CanOperateWindow(user, site, win) {
		return nil, ErrForbidden
	}

	s.mu.Lock()
	var ticket *model.Ticket
	var emitted *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		t, err := s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if t.Status != model.TicketStatusCalled || t.CalledWindowID != windowID {
			return fmt.Errorf("%w: ticket must be in called state at this window", ErrInvalidState)
		}
		nowStr := s.Now().Format(time.RFC3339Nano)
		res, err := tx.Exec(`UPDATE tickets SET status = 'serving', serving_at = ?, updated_at = ?, version = version + 1
			WHERE id = ? AND status = 'called' AND called_window_id = ?`, nowStr, nowStr, ticketID, windowID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}
		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: t.ServiceDayID,
			TicketID:     t.ID,
			TicketNo:     t.TicketNo,
			QueueID:      t.QueueID,
			QueueName:    t.QueueName,
			WindowID:     win.ID,
			WindowName:   win.Name,
			Zone:         win.Zone,
			EventType:    "serving",
			ActorID:      actorID(user),
			ActorName:    actorName(user, "desk"),
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		_ = s.writeAuditTx(tx, site.ID, "ticket", t.ID, "start_serving", user, map[string]any{"status": "called"}, map[string]any{"status": "serving"}, "", "ui", "")
		t, err = s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		ticket = t
		emitted = ev
		return nil
	}()
	if err != nil {
		return nil, err
	}
	if emitted != nil {
		s.hub.Publish(*emitted)
	}
	return ticket, nil
}

func (s *Service) CompleteTicket(user *model.User, windowID, ticketID string) (*model.Ticket, error) {
	win, err := s.GetWindowByID(windowID)
	if err != nil {
		return nil, err
	}
	site, err := s.GetSiteByID(win.SiteID)
	if err != nil {
		return nil, err
	}
	if !s.CanOperateWindow(user, site, win) {
		return nil, ErrForbidden
	}

	s.mu.Lock()
	var ticket *model.Ticket
	var emitted *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		t, err := s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if t.Status != model.TicketStatusServing || t.CalledWindowID != windowID {
			return fmt.Errorf("%w: only serving tickets at this window can be completed", ErrInvalidState)
		}
		nowStr := s.Now().Format(time.RFC3339Nano)
		res, err := tx.Exec(`UPDATE tickets SET status = 'completed', completed_at = ?, updated_at = ?, version = version + 1
			WHERE id = ? AND status = 'serving' AND called_window_id = ?`, nowStr, nowStr, ticketID, windowID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}
		_, err = tx.Exec(`UPDATE windows SET current_ticket_id = '', updated_at = ?, version = version + 1 WHERE id = ? AND current_ticket_id = ?`,
			nowStr, windowID, ticketID)
		if err != nil {
			return err
		}
		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: t.ServiceDayID,
			TicketID:     t.ID,
			TicketNo:     t.TicketNo,
			QueueID:      t.QueueID,
			QueueName:    t.QueueName,
			WindowID:     win.ID,
			WindowName:   win.Name,
			Zone:         win.Zone,
			EventType:    "completed",
			ActorID:      actorID(user),
			ActorName:    actorName(user, "desk"),
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		_ = s.writeAuditTx(tx, site.ID, "ticket", t.ID, "complete", user, map[string]any{"status": "serving"}, map[string]any{"status": "completed"}, "", "ui", "")
		t, err = s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		ticket = t
		emitted = ev
		return nil
	}()
	if err != nil {
		return nil, err
	}
	if emitted != nil {
		s.hub.Publish(*emitted)
	}
	return ticket, nil
}

func (s *Service) MarkMissed(user *model.User, windowID, ticketID, reason string) (*model.Ticket, error) {
	win, err := s.GetWindowByID(windowID)
	if err != nil {
		return nil, err
	}
	site, err := s.GetSiteByID(win.SiteID)
	if err != nil {
		return nil, err
	}
	if !s.CanOperateWindow(user, site, win) {
		return nil, ErrForbidden
	}

	s.mu.Lock()
	var ticket *model.Ticket
	var emitted *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		t, err := s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if t.Status != model.TicketStatusCalled || t.CalledWindowID != windowID {
			return fmt.Errorf("%w: only called ticket at this window can be marked missed", ErrInvalidState)
		}
		nowStr := s.Now().Format(time.RFC3339Nano)
		res, err := tx.Exec(`UPDATE tickets SET status = 'missed', missed_at = ?, updated_at = ?, version = version + 1
			WHERE id = ? AND status = 'called' AND called_window_id = ?`, nowStr, nowStr, ticketID, windowID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}
		_, err = tx.Exec(`UPDATE windows SET current_ticket_id = '', updated_at = ?, version = version + 1 WHERE id = ? AND current_ticket_id = ?`,
			nowStr, windowID, ticketID)
		if err != nil {
			return err
		}
		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: t.ServiceDayID,
			TicketID:     t.ID,
			TicketNo:     t.TicketNo,
			QueueID:      t.QueueID,
			QueueName:    t.QueueName,
			WindowID:     win.ID,
			WindowName:   win.Name,
			Zone:         win.Zone,
			EventType:    "missed",
			ActorID:      actorID(user),
			ActorName:    actorName(user, "desk"),
			Reason:       strings.TrimSpace(reason),
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		_ = s.writeAuditTx(tx, site.ID, "ticket", t.ID, "mark_missed", user, map[string]any{"status": "called"}, map[string]any{"status": "missed"}, reason, "ui", "")
		t, err = s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		ticket = t
		emitted = ev
		return nil
	}()
	if err != nil {
		return nil, err
	}
	if emitted != nil {
		s.hub.Publish(*emitted)
	}
	return ticket, nil
}

// RecallMissed recalls a missed ticket to an idle open window within the grace window.
// Strictly rejects cancelled/completed/expired/other statuses!
func (s *Service) RecallMissed(user *model.User, windowID, ticketID string) (*model.Ticket, *model.CallEvent, error) {
	win, err := s.GetWindowByID(windowID)
	if err != nil {
		return nil, nil, err
	}
	site, err := s.GetSiteByID(win.SiteID)
	if err != nil {
		return nil, nil, err
	}
	if !s.CanOperateWindow(user, site, win) {
		return nil, nil, ErrForbidden
	}

	s.mu.Lock()
	var ticket *model.Ticket
	var emitted *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		t, err := s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if t.Status != model.TicketStatusMissed {
			return fmt.Errorf("%w: ticket in status %q cannot be recalled", ErrInvalidState, t.Status)
		}
		now := s.Now()
		if t.MissedAt != "" && site.MissedGraceMin > 0 {
			if missedTs, err := parseTime(t.MissedAt); err == nil {
				if now.Sub(missedTs) > time.Duration(site.MissedGraceMin)*time.Minute {
					_, _ = tx.Exec(`UPDATE tickets SET status = 'expired', updated_at = ?, version = version + 1 WHERE id = ?`, now.Format(time.RFC3339Nano), ticketID)
					_ = tx.Commit()
					return ErrGraceExpired
				}
			}
		}

		var winStatus, curTicketID string
		if err := tx.QueryRow(`SELECT status, current_ticket_id FROM windows WHERE id = ?`, windowID).Scan(&winStatus, &curTicketID); err != nil {
			return err
		}
		if winStatus != "open" {
			return fmt.Errorf("%w: window is %s", ErrInvalidState, winStatus)
		}
		if curTicketID != "" {
			return fmt.Errorf("%w: window already has an active ticket", ErrConflict)
		}

		nowStr := now.Format(time.RFC3339Nano)
		res, err := tx.Exec(`UPDATE tickets SET status = 'called', called_window_id = ?, called_by = ?, call_count = call_count + 1,
			called_at = ?, updated_at = ?, version = version + 1
			WHERE id = ? AND status = 'missed'`, windowID, actorID(user), nowStr, nowStr, ticketID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}
		_, err = tx.Exec(`UPDATE windows SET current_ticket_id = ?, updated_at = ?, version = version + 1 WHERE id = ?`, ticketID, nowStr, windowID)
		if err != nil {
			return err
		}
		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: t.ServiceDayID,
			TicketID:     t.ID,
			TicketNo:     t.TicketNo,
			QueueID:      t.QueueID,
			QueueName:    t.QueueName,
			WindowID:     win.ID,
			WindowName:   win.Name,
			Zone:         win.Zone,
			EventType:    "recalled_missed",
			ActorID:      actorID(user),
			ActorName:    actorName(user, "desk"),
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		_ = s.writeAuditTx(tx, site.ID, "ticket", t.ID, "recall_missed", user, map[string]any{"status": "missed"}, map[string]any{"status": "called", "window_id": windowID}, "", "ui", "")
		t, err = s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		ticket = t
		emitted = ev
		return nil
	}()
	if err != nil {
		return nil, nil, err
	}
	if emitted != nil {
		s.hub.Publish(*emitted)
	}
	return ticket, emitted, nil
}

func (s *Service) RequeueMissed(user *model.User, ticketID, reason string) (*model.Ticket, error) {
	existing, err := s.GetTicketByID(ticketID)
	if err != nil {
		return nil, err
	}
	site, err := s.GetSiteByID(existing.SiteID)
	if err != nil {
		return nil, err
	}
	if !s.CanAccessSite(user, site) {
		return nil, ErrForbidden
	}

	s.mu.Lock()
	var ticket *model.Ticket
	var emitted *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		t, err := s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if t.Status != model.TicketStatusMissed {
			return fmt.Errorf("%w: only missed tickets can be requeued", ErrInvalidState)
		}
		now := s.Now()
		if t.MissedAt != "" && site.MissedGraceMin > 0 {
			if missedTs, err := parseTime(t.MissedAt); err == nil {
				if now.Sub(missedTs) > time.Duration(site.MissedGraceMin)*time.Minute {
					_, _ = tx.Exec(`UPDATE tickets SET status = 'expired', updated_at = ?, version = version + 1 WHERE id = ?`, now.Format(time.RFC3339Nano), ticketID)
					_ = tx.Commit()
					return ErrGraceExpired
				}
			}
		}
		nowStr := now.Format(time.RFC3339Nano)
		res, err := tx.Exec(`UPDATE tickets SET status = 'waiting', called_window_id = '', updated_at = ?, version = version + 1
			WHERE id = ? AND status = 'missed'`, nowStr, ticketID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}
		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: t.ServiceDayID,
			TicketID:     t.ID,
			TicketNo:     t.TicketNo,
			QueueID:      t.QueueID,
			QueueName:    t.QueueName,
			EventType:    "requeued",
			ActorID:      actorID(user),
			ActorName:    actorName(user, "desk"),
			Reason:       strings.TrimSpace(reason),
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		_ = s.writeAuditTx(tx, site.ID, "ticket", t.ID, "requeue_missed", user, map[string]any{"status": "missed"}, map[string]any{"status": "waiting"}, reason, "ui", "")
		t, err = s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		ticket = t
		emitted = ev
		return nil
	}()
	if err != nil {
		return nil, err
	}
	if emitted != nil {
		s.hub.Publish(*emitted)
	}
	return ticket, nil
}

// CancelTicket transitions a waiting (or desk-cancelled missed) ticket into terminal cancelled state.
func (s *Service) CancelTicket(user *model.User, ticketID, reason, source string) (*model.Ticket, error) {
	existing, err := s.GetTicketByID(ticketID)
	if err != nil {
		return nil, err
	}
	site, err := s.GetSiteByID(existing.SiteID)
	if err != nil {
		return nil, err
	}
	if source != "guest" && !s.CanAccessSite(user, site) {
		return nil, ErrForbidden
	}

	s.mu.Lock()
	var ticket *model.Ticket
	var emitted *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		t, err := s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if t.Status != model.TicketStatusWaiting && !(source != "guest" && t.Status == model.TicketStatusMissed) {
			return fmt.Errorf("%w: ticket in status %q cannot be cancelled", ErrInvalidState, t.Status)
		}
		nowStr := s.Now().Format(time.RFC3339Nano)
		res, err := tx.Exec(`UPDATE tickets SET status = 'cancelled', cancelled_at = ?, updated_at = ?, version = version + 1
			WHERE id = ? AND status = ?`, nowStr, nowStr, ticketID, t.Status)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}
		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: t.ServiceDayID,
			TicketID:     t.ID,
			TicketNo:     t.TicketNo,
			QueueID:      t.QueueID,
			QueueName:    t.QueueName,
			EventType:    "cancelled",
			ActorID:      actorID(user),
			ActorName:    actorName(user, source),
			Reason:       strings.TrimSpace(reason),
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		_ = s.writeAuditTx(tx, site.ID, "ticket", t.ID, "cancel", user, map[string]any{"status": t.Status}, map[string]any{"status": "cancelled"}, reason, source, "")
		t, err = s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		ticket = t
		emitted = ev
		return nil
	}()
	if err != nil {
		return nil, err
	}
	if emitted != nil {
		s.hub.Publish(*emitted)
	}
	return ticket, nil
}

type TransferInput struct {
	TargetQueueID  string `json:"target_queue_id"`
	TargetWindowID string `json:"target_window_id"`
	Reason         string `json:"reason"`
}

func (s *Service) TransferTicket(user *model.User, ticketID string, in TransferInput) (*model.Ticket, error) {
	existing, err := s.GetTicketByID(ticketID)
	if err != nil {
		return nil, err
	}
	site, err := s.GetSiteByID(existing.SiteID)
	if err != nil {
		return nil, err
	}
	if !s.CanAccessSite(user, site) {
		return nil, ErrForbidden
	}

	s.mu.Lock()
	var resultTicket *model.Ticket
	var emitted *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		t, err := s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if t.Status != model.TicketStatusWaiting && t.Status != model.TicketStatusCalled && t.Status != model.TicketStatusServing {
			return fmt.Errorf("%w: ticket in status %q cannot be transferred", ErrInvalidState, t.Status)
		}
		now := s.Now()
		nowStr := now.Format(time.RFC3339Nano)

		// Case 1: Cross-queue transfer (origin terminates as 'transferred', new linked ticket issued in target queue)
		if in.TargetQueueID != "" && in.TargetQueueID != t.QueueID {
			var targetPrefix, targetName, targetSiteID string
			if err := tx.QueryRow(`SELECT site_id, prefix, name FROM queues WHERE id = ?`, in.TargetQueueID).Scan(&targetSiteID, &targetPrefix, &targetName); err != nil {
				return ErrNotFound
			}
			if targetSiteID != site.ID {
				return ErrInvalidInput
			}

			// Free old window if active
			if t.CalledWindowID != "" {
				_, _ = tx.Exec(`UPDATE windows SET current_ticket_id = '', updated_at = ?, version = version + 1 WHERE id = ? AND current_ticket_id = ?`,
					nowStr, t.CalledWindowID, t.ID)
			}
			_, err = tx.Exec(`UPDATE tickets SET status = 'transferred', updated_at = ?, version = version + 1 WHERE id = ?`, nowStr, t.ID)
			if err != nil {
				return err
			}

			day, err := s.ensureServiceDayTx(tx, site, now)
			if err != nil {
				return err
			}
			_, _ = tx.Exec(`INSERT OR IGNORE INTO queue_sequences(site_id, service_day_id, queue_id, next_seq, normal_since_priority, priority_used_today)
				VALUES (?, ?, ?, 1, 0, 0)`, site.ID, day.ID, in.TargetQueueID)
			var seqNum int
			if err := tx.QueryRow(`SELECT next_seq FROM queue_sequences WHERE site_id = ? AND service_day_id = ? AND queue_id = ?`,
				site.ID, day.ID, in.TargetQueueID).Scan(&seqNum); err != nil {
				return err
			}
			_, _ = tx.Exec(`UPDATE queue_sequences SET next_seq = next_seq + 1 WHERE site_id = ? AND service_day_id = ? AND queue_id = ?`,
				site.ID, day.ID, in.TargetQueueID)

			newID := uuid.NewString()
			newNo := fmt.Sprintf("%s%03d", targetPrefix, seqNum)
			pubToken := randomToken("qtk_", 18)
			pubHash := sha256Hex(pubToken)

			_, err = tx.Exec(`INSERT INTO tickets(id, site_id, service_day_id, service_date, queue_id, ticket_no, seq_num, source,
				priority, priority_reason, status, device_key, customer_tag, notes, called_window_id, called_by, call_count,
				parent_ticket_id, public_token, public_token_hash, created_at, updated_at, version)
				VALUES (?, ?, ?, ?, ?, ?, ?, 'transfer', ?, ?, 'waiting', ?, ?, ?, '', 0, 0, ?, ?, ?, ?, ?, 1)`,
				newID, site.ID, day.ID, day.ServiceDate, in.TargetQueueID, newNo, seqNum,
				t.Priority, strings.TrimSpace(in.Reason), t.DeviceKey, t.CustomerTag, t.Notes,
				t.ID, pubToken, pubHash, nowStr, nowStr,
			)
			if err != nil {
				return err
			}

			ev, err := s.insertCallEventTx(tx, model.CallEvent{
				SiteID:       site.ID,
				ServiceDayID: day.ID,
				TicketID:     newID,
				TicketNo:     newNo,
				QueueID:      in.TargetQueueID,
				QueueName:    targetName,
				EventType:    "transferred",
				ActorID:      actorID(user),
				ActorName:    actorName(user, "desk"),
				Reason:       fmt.Sprintf("%s -> %s (%s)", t.TicketNo, newNo, strings.TrimSpace(in.Reason)),
				CreatedAt:    nowStr,
			})
			if err != nil {
				return err
			}
			_ = s.writeAuditTx(tx, site.ID, "ticket", t.ID, "transfer_queue", user,
				map[string]any{"ticket_no": t.TicketNo, "queue_id": t.QueueID},
				map[string]any{"new_ticket_id": newID, "new_ticket_no": newNo, "target_queue_id": in.TargetQueueID},
				in.Reason, "ui", "")
			nt, err := s.loadTicketTx(tx, newID)
			if err != nil {
				return err
			}
			if err := tx.Commit(); err != nil {
				return err
			}
			resultTicket = nt
			emitted = ev
			return nil
		}

		// Case 2: Transfer to another idle open window
		if in.TargetWindowID != "" {
			var twStatus, twCur, twName, twZone, twSite string
			if err := tx.QueryRow(`SELECT site_id, status, current_ticket_id, name, zone FROM windows WHERE id = ?`, in.TargetWindowID).
				Scan(&twSite, &twStatus, &twCur, &twName, &twZone); err != nil {
				return ErrNotFound
			}
			if twSite != site.ID || twStatus != "open" {
				return fmt.Errorf("%w: target window is not open", ErrInvalidState)
			}
			if twCur != "" {
				return fmt.Errorf("%w: target window already has an active ticket", ErrConflict)
			}
			if t.CalledWindowID != "" {
				_, _ = tx.Exec(`UPDATE windows SET current_ticket_id = '', updated_at = ?, version = version + 1 WHERE id = ? AND current_ticket_id = ?`,
					nowStr, t.CalledWindowID, t.ID)
			}
			_, err = tx.Exec(`UPDATE tickets SET status = 'called', called_window_id = ?, called_by = ?, call_count = call_count + 1,
				called_at = ?, updated_at = ?, version = version + 1 WHERE id = ?`,
				in.TargetWindowID, actorID(user), nowStr, nowStr, t.ID)
			if err != nil {
				return err
			}
			_, err = tx.Exec(`UPDATE windows SET current_ticket_id = ?, updated_at = ?, version = version + 1 WHERE id = ?`,
				t.ID, nowStr, in.TargetWindowID)
			if err != nil {
				return err
			}
			ev, err := s.insertCallEventTx(tx, model.CallEvent{
				SiteID:       site.ID,
				ServiceDayID: t.ServiceDayID,
				TicketID:     t.ID,
				TicketNo:     t.TicketNo,
				QueueID:      t.QueueID,
				QueueName:    t.QueueName,
				WindowID:     in.TargetWindowID,
				WindowName:   twName,
				Zone:         twZone,
				EventType:    "transferred",
				ActorID:      actorID(user),
				ActorName:    actorName(user, "desk"),
				Reason:       strings.TrimSpace(in.Reason),
				CreatedAt:    nowStr,
			})
			if err != nil {
				return err
			}
			_ = s.writeAuditTx(tx, site.ID, "ticket", t.ID, "transfer_window", user,
				map[string]any{"window_id": t.CalledWindowID}, map[string]any{"window_id": in.TargetWindowID}, in.Reason, "ui", "")
			nt, err := s.loadTicketTx(tx, t.ID)
			if err != nil {
				return err
			}
			if err := tx.Commit(); err != nil {
				return err
			}
			resultTicket = nt
			emitted = ev
			return nil
		}

		return fmt.Errorf("%w: target_queue_id or target_window_id is required", ErrInvalidInput)
	}()
	if err != nil {
		return nil, err
	}
	if emitted != nil {
		s.hub.Publish(*emitted)
	}
	return resultTicket, nil
}

func (s *Service) AdjustPriority(user *model.User, ticketID, priority, reason string) (*model.Ticket, error) {
	existing, err := s.GetTicketByID(ticketID)
	if err != nil {
		return nil, err
	}
	site, err := s.GetSiteByID(existing.SiteID)
	if err != nil {
		return nil, err
	}
	if !s.CanDispatchSite(user, site) {
		return nil, ErrForbidden
	}
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return nil, fmt.Errorf("%w: reason is required for priority adjustment", ErrInvalidInput)
	}
	if priority != model.PriorityNormal && priority != model.PriorityPriority && priority != model.PriorityVIP {
		return nil, fmt.Errorf("%w: invalid priority", ErrInvalidInput)
	}

	s.mu.Lock()
	var ticket *model.Ticket
	var emitted *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		t, err := s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if t.Status != model.TicketStatusWaiting {
			return fmt.Errorf("%w: only waiting tickets can adjust priority", ErrInvalidState)
		}
		nowStr := s.Now().Format(time.RFC3339Nano)
		_, err = tx.Exec(`UPDATE tickets SET priority = ?, priority_reason = ?, updated_at = ?, version = version + 1 WHERE id = ?`,
			priority, reason, nowStr, ticketID)
		if err != nil {
			return err
		}
		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: t.ServiceDayID,
			TicketID:     t.ID,
			TicketNo:     t.TicketNo,
			QueueID:      t.QueueID,
			QueueName:    t.QueueName,
			EventType:    "priority_adjusted",
			ActorID:      actorID(user),
			ActorName:    actorName(user, "desk"),
			Reason:       reason,
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		_ = s.writeAuditTx(tx, site.ID, "ticket", t.ID, "adjust_priority", user,
			map[string]any{"priority": t.Priority}, map[string]any{"priority": priority}, reason, "ui", "")
		t, err = s.loadTicketTx(tx, ticketID)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		ticket = t
		emitted = ev
		return nil
	}()
	if err != nil {
		return nil, err
	}
	if emitted != nil {
		s.hub.Publish(*emitted)
	}
	return ticket, nil
}

func (s *Service) SetWindowStatus(user *model.User, windowID, status, reason string) (*model.Window, error) {
	win, err := s.GetWindowByID(windowID)
	if err != nil {
		return nil, err
	}
	site, err := s.GetSiteByID(win.SiteID)
	if err != nil {
		return nil, err
	}
	if !s.CanOperateWindow(user, site, win) {
		return nil, ErrForbidden
	}
	if status != "open" && status != "paused" && status != "closed" {
		return nil, fmt.Errorf("%w: invalid window status", ErrInvalidInput)
	}

	s.mu.Lock()
	var updated *model.Window
	var emitted *model.CallEvent
	err = func() error {
		defer s.mu.Unlock()
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()

		var curTicket string
		if err := tx.QueryRow(`SELECT current_ticket_id FROM windows WHERE id = ?`, windowID).Scan(&curTicket); err != nil {
			return err
		}
		if status != "open" && curTicket != "" {
			var tStatus string
			if err := tx.QueryRow(`SELECT status FROM tickets WHERE id = ?`, curTicket).Scan(&tStatus); err == nil && (tStatus == model.TicketStatusCalled || tStatus == model.TicketStatusServing) {
				return fmt.Errorf("%w: complete or transfer the active ticket before pausing/closing window", ErrConflict)
			}
		}

		now := s.Now()
		nowStr := now.Format(time.RFC3339Nano)
		pauseReason := ""
		if status != "open" {
			pauseReason = strings.TrimSpace(reason)
		}
		_, err = tx.Exec(`UPDATE windows SET status = ?, pause_reason = ?, updated_at = ?, version = version + 1 WHERE id = ?`,
			status, pauseReason, nowStr, windowID)
		if err != nil {
			return err
		}

		day, _ := s.ensureServiceDayTx(tx, site, now)
		dayID := ""
		if day != nil {
			dayID = day.ID
		}
		evType := "window_resumed"
		if status != "open" {
			evType = "window_paused"
		}
		ev, err := s.insertCallEventTx(tx, model.CallEvent{
			SiteID:       site.ID,
			ServiceDayID: dayID,
			WindowID:     win.ID,
			WindowName:   win.Name,
			Zone:         win.Zone,
			EventType:    evType,
			ActorID:      actorID(user),
			ActorName:    actorName(user, "desk"),
			Reason:       pauseReason,
			CreatedAt:    nowStr,
		})
		if err != nil {
			return err
		}
		_ = s.writeAuditTx(tx, site.ID, "window", windowID, evType, user,
			map[string]any{"status": win.Status}, map[string]any{"status": status}, pauseReason, "ui", "")
		if err := tx.Commit(); err != nil {
			return err
		}
		emitted = ev
		return nil
	}()
	if err != nil {
		return nil, err
	}
	if emitted != nil {
		s.hub.Publish(*emitted)
	}
	updated, err = s.GetWindowByID(windowID)
	return updated, err
}

// --- Wait Time Estimation & Helpers ---

func (s *Service) countQueueWindows(siteID, queueID string) (openCount int, pausedCount int) {
	rows, err := s.db.Query(`SELECT status, skill_queue_ids_json FROM windows WHERE site_id = ?`, siteID)
	if err != nil {
		return 0, 0
	}
	defer rows.Close()
	for rows.Next() {
		var status, skillsJSON string
		if err := rows.Scan(&status, &skillsJSON); err != nil {
			continue
		}
		var skills []string
		_ = json.Unmarshal([]byte(skillsJSON), &skills)
		if !slices.Contains(skills, queueID) {
			continue
		}
		switch status {
		case "open":
			openCount++
		case "paused", "closed":
			pausedCount++
		}
	}
	return openCount, pausedCount
}

func (s *Service) EstimateWait(queueID string, aheadOverride *int) (*model.WaitEstimate, error) {
	q, err := s.GetQueueByID(queueID)
	if err != nil {
		return nil, err
	}
	ahead := q.WaitingCount
	if aheadOverride != nil && *aheadOverride >= 0 {
		ahead = *aheadOverride
	}
	openW, _ := s.countQueueWindows(q.SiteID, q.ID)
	est := s.computeWaitEstimate(q, ahead, openW)
	return &est, nil
}

func (s *Service) computeWaitEstimate(q *model.Queue, ahead int, openWindows int) model.WaitEstimate {
	est := model.WaitEstimate{
		QueueID:     q.ID,
		QueueName:   q.Name,
		AheadCount:  ahead,
		OpenWindows: openWindows,
	}
	// Rule: When all bound windows are paused/closed (0 open), immediately stop estimating!
	if openWindows <= 0 {
		est.EstimateStatus = "paused"
		est.Note = "All windows paused — wait time estimation stopped"
		return est
	}

	// Fetch recent 20 completed tickets for the same queue
	rows, err := s.db.Query(`SELECT serving_at, completed_at FROM tickets
		WHERE queue_id = ? AND status = 'completed' AND serving_at != '' AND completed_at != ''
		ORDER BY completed_at DESC LIMIT 20`, q.ID)
	if err != nil {
		est.EstimateStatus = "unknown"
		est.Note = "Unable to compute service duration samples"
		return est
	}
	defer rows.Close()
	durations := make([]int, 0, 20)
	for rows.Next() {
		var sAt, cAt string
		if err := rows.Scan(&sAt, &cAt); err != nil {
			continue
		}
		t1, err1 := parseTime(sAt)
		t2, err2 := parseTime(cAt)
		if err1 == nil && err2 == nil && t2.After(t1) {
			sec := int(t2.Sub(t1).Seconds())
			if sec < 15 {
				sec = 15
			}
			durations = append(durations, sec)
		}
	}
	est.SampleCount = len(durations)
	// Rule: Insufficient samples (< 3) -> explicitly mark unknown!
	if len(durations) < 3 {
		est.EstimateStatus = "unknown"
		est.Note = "Insufficient recent completed samples (< 3)"
		return est
	}

	med := percentileInt(durations, 50)
	est.MedianServiceSec = &med
	est.EstimateStatus = "ok"

	units := ahead + 1
	estSec := float64(med) * float64(units) / float64(openWindows)
	minMin := int(math.Floor(estSec * 0.80 / 60.0))
	if minMin < 1 {
		minMin = 1
	}
	maxMin := int(math.Ceil(estSec * 1.25 / 60.0))
	if maxMin <= minMin {
		maxMin = minMin + 1
	}
	est.EstimatedMinMinutes = &minMin
	est.EstimatedMaxMinutes = &maxMin
	est.Note = fmt.Sprintf("Based on median of recent %d completed tickets across %d open window(s)", len(durations), openWindows)
	return est
}

// --- Ticket Queries ---

func (s *Service) GetTicketByID(ticketID string) (*model.Ticket, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	return s.loadTicketTx(tx, ticketID)
}

func (s *Service) loadTicketTx(tx *sql.Tx, ticketID string) (*model.Ticket, error) {
	var t model.Ticket
	err := tx.QueryRow(`SELECT t.id, t.site_id, t.service_day_id, t.service_date, t.queue_id, q.name, q.prefix,
		t.ticket_no, t.seq_num, t.source, t.priority, t.priority_reason, t.status, t.device_key,
		t.customer_tag, t.notes, t.called_window_id, COALESCE(w.name, ''), t.called_by, t.call_count,
		t.parent_ticket_id, COALESCE(pt.ticket_no, ''), t.public_token,
		t.created_at, t.called_at, t.serving_at, t.completed_at, t.missed_at, t.cancelled_at, t.updated_at, t.version
		FROM tickets t
		JOIN queues q ON q.id = t.queue_id
		LEFT JOIN windows w ON w.id = t.called_window_id
		LEFT JOIN tickets pt ON pt.id = t.parent_ticket_id
		WHERE t.id = ?`, ticketID).Scan(
		&t.ID, &t.SiteID, &t.ServiceDayID, &t.ServiceDate, &t.QueueID, &t.QueueName, &t.QueuePrefix,
		&t.TicketNo, &t.SeqNum, &t.Source, &t.Priority, &t.PriorityReason, &t.Status, &t.DeviceKey,
		&t.CustomerTag, &t.Notes, &t.CalledWindowID, &t.CalledWindow, &t.CalledBy, &t.CallCount,
		&t.ParentTicketID, &t.ParentTicketNo, &t.PublicToken,
		&t.CreatedAt, &t.CalledAt, &t.ServingAt, &t.CompletedAt, &t.MissedAt, &t.CancelledAt, &t.UpdatedAt, &t.Version,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if t.Status == model.TicketStatusWaiting {
		_ = tx.QueryRow(`SELECT COUNT(1) FROM tickets
			WHERE queue_id = ? AND status = 'waiting' AND created_at < ?`, t.QueueID, t.CreatedAt).Scan(&t.AheadCount)
	}
	computeTicketDurations(&t, s.Now())
	return &t, nil
}

type TicketFilter struct {
	SiteID      string
	QueueID     string
	Status      string
	Priority    string
	ServiceDate string
	Query       string
	Limit       int
	Offset      int
}

func (s *Service) ListTickets(f TicketFilter) ([]model.Ticket, int, error) {
	where := []string{"t.site_id = ?"}
	args := []any{f.SiteID}
	if f.QueueID != "" && f.QueueID != "all" {
		where = append(where, "t.queue_id = ?")
		args = append(args, f.QueueID)
	}
	if f.Status != "" && f.Status != "all" {
		if f.Status == "active" {
			where = append(where, "t.status IN ('waiting', 'called', 'serving', 'missed')")
		} else {
			where = append(where, "t.status = ?")
			args = append(args, f.Status)
		}
	}
	if f.Priority != "" && f.Priority != "all" {
		where = append(where, "t.priority = ?")
		args = append(args, f.Priority)
	}
	if f.ServiceDate != "" {
		where = append(where, "t.service_date = ?")
		args = append(args, f.ServiceDate)
	}
	if strings.TrimSpace(f.Query) != "" {
		qLike := "%" + strings.TrimSpace(f.Query) + "%"
		where = append(where, "(t.ticket_no LIKE ? OR t.customer_tag LIKE ? OR t.notes LIKE ? OR q.name LIKE ?)")
		args = append(args, qLike, qLike, qLike, qLike)
	}

	clause := strings.Join(where, " AND ")
	var total int
	if err := s.db.QueryRow(`SELECT COUNT(1) FROM tickets t JOIN queues q ON q.id = t.queue_id WHERE `+clause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	limit := f.Limit
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	offset := f.Offset
	if offset < 0 {
		offset = 0
	}
	args = append(args, limit, offset)

	rows, err := s.db.Query(`SELECT t.id, t.site_id, t.service_day_id, t.service_date, t.queue_id, q.name, q.prefix,
		t.ticket_no, t.seq_num, t.source, t.priority, t.priority_reason, t.status, t.device_key,
		t.customer_tag, t.notes, t.called_window_id, COALESCE(w.name, ''), t.called_by, t.call_count,
		t.parent_ticket_id, COALESCE(pt.ticket_no, ''), t.public_token,
		t.created_at, t.called_at, t.serving_at, t.completed_at, t.missed_at, t.cancelled_at, t.updated_at, t.version
		FROM tickets t
		JOIN queues q ON q.id = t.queue_id
		LEFT JOIN windows w ON w.id = t.called_window_id
		LEFT JOIN tickets pt ON pt.id = t.parent_ticket_id
		WHERE `+clause+`
		ORDER BY
			CASE t.status
				WHEN 'called' THEN 1
				WHEN 'serving' THEN 2
				WHEN 'waiting' THEN 3
				WHEN 'missed' THEN 4
				ELSE 5
			END ASC,
			CASE WHEN t.status = 'waiting' THEN t.created_at ELSE '' END ASC,
			t.updated_at DESC
		LIMIT ? OFFSET ?`, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := make([]model.Ticket, 0)
	now := s.Now()
	for rows.Next() {
		var t model.Ticket
		if err := rows.Scan(
			&t.ID, &t.SiteID, &t.ServiceDayID, &t.ServiceDate, &t.QueueID, &t.QueueName, &t.QueuePrefix,
			&t.TicketNo, &t.SeqNum, &t.Source, &t.Priority, &t.PriorityReason, &t.Status, &t.DeviceKey,
			&t.CustomerTag, &t.Notes, &t.CalledWindowID, &t.CalledWindow, &t.CalledBy, &t.CallCount,
			&t.ParentTicketID, &t.ParentTicketNo, &t.PublicToken,
			&t.CreatedAt, &t.CalledAt, &t.ServingAt, &t.CompletedAt, &t.MissedAt, &t.CancelledAt, &t.UpdatedAt, &t.Version,
		); err != nil {
			return nil, 0, err
		}
		computeTicketDurations(&t, now)
		out = append(out, t)
	}
	return out, total, rows.Err()
}

func (s *Service) ListCallEventsSince(siteID, zone string, sinceSeq int64, limit int) ([]model.CallEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	var rows *sql.Rows
	var err error
	if zone != "" {
		rows, err = s.db.Query(`SELECT seq, site_id, service_day_id, ticket_id, ticket_no, queue_id, queue_name,
			window_id, window_name, zone, event_type, actor_id, actor_name, reason, created_at
			FROM call_events
			WHERE site_id = ? AND seq > ? AND (zone = '' OR zone = ?)
			ORDER BY seq ASC LIMIT ?`, siteID, sinceSeq, zone, limit)
	} else {
		rows, err = s.db.Query(`SELECT seq, site_id, service_day_id, ticket_id, ticket_no, queue_id, queue_name,
			window_id, window_name, zone, event_type, actor_id, actor_name, reason, created_at
			FROM call_events
			WHERE site_id = ? AND seq > ?
			ORDER BY seq ASC LIMIT ?`, siteID, sinceSeq, limit)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.CallEvent, 0)
	for rows.Next() {
		var ev model.CallEvent
		if err := rows.Scan(&ev.Seq, &ev.SiteID, &ev.ServiceDayID, &ev.TicketID, &ev.TicketNo,
			&ev.QueueID, &ev.QueueName, &ev.WindowID, &ev.WindowName, &ev.Zone,
			&ev.EventType, &ev.ActorID, &ev.ActorName, &ev.Reason, &ev.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, ev)
	}
	return out, rows.Err()
}

func (s *Service) insertCallEventTx(tx *sql.Tx, ev model.CallEvent) (*model.CallEvent, error) {
	res, err := tx.Exec(`INSERT INTO call_events(site_id, service_day_id, ticket_id, ticket_no, queue_id, queue_name,
		window_id, window_name, zone, event_type, actor_id, actor_name, reason, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		ev.SiteID, ev.ServiceDayID, ev.TicketID, ev.TicketNo, ev.QueueID, ev.QueueName,
		ev.WindowID, ev.WindowName, ev.Zone, ev.EventType, ev.ActorID, ev.ActorName, ev.Reason, ev.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	seq, _ := res.LastInsertId()
	ev.Seq = seq
	return &ev, nil
}

func computeTicketDurations(t *model.Ticket, now time.Time) {
	created, errC := parseTime(t.CreatedAt)
	if errC != nil {
		return
	}
	if t.CalledAt != "" {
		if called, err := parseTime(t.CalledAt); err == nil && called.After(created) {
			t.WaitSeconds = int(called.Sub(created).Seconds())
		}
	} else if t.Status == model.TicketStatusWaiting && now.After(created) {
		t.WaitSeconds = int(now.Sub(created).Seconds())
	}
	if t.ServingAt != "" {
		if serving, err := parseTime(t.ServingAt); err == nil {
			if t.CompletedAt != "" {
				if comp, err2 := parseTime(t.CompletedAt); err2 == nil && comp.After(serving) {
					t.ServiceSeconds = int(comp.Sub(serving).Seconds())
				}
			} else if t.Status == model.TicketStatusServing && now.After(serving) {
				t.ServiceSeconds = int(now.Sub(serving).Seconds())
			}
		}
	}
}

func parseTime(raw string) (time.Time, error) {
	if raw == "" {
		return time.Time{}, errors.New("empty time")
	}
	if ts, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return ts, nil
	}
	return time.Parse(time.RFC3339, raw)
}

func actorID(u *model.User) int64 {
	if u == nil {
		return 0
	}
	return u.ID
}

func actorName(u *model.User, fallback string) string {
	if u != nil && u.Nickname != "" {
		return u.Nickname
	}
	if fallback != "" {
		return fallback
	}
	return "System"
}

func percentileInt(values []int, p int) int {
	if len(values) == 0 {
		return 0
	}
	cp := make([]int, len(values))
	copy(cp, values)
	sort.Ints(cp)
	if len(cp) == 1 {
		return cp[0]
	}
	idx := int(math.Ceil(float64(p)/100.0*float64(len(cp)))) - 1
	if idx < 0 {
		idx = 0
	}
	if idx >= len(cp) {
		idx = len(cp) - 1
	}
	return cp[idx]
}
