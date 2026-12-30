package service

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dootask/queue/internal/model"
	"github.com/google/uuid"
)

type CreateGrantInput struct {
	GrantType      string `json:"grant_type"` // screen | kiosk
	Name           string `json:"name"`
	Zone           string `json:"zone"`
	Passcode       string `json:"passcode"`
	AllowedOrigins string `json:"allowed_origins"`
	ExpiresHours   int    `json:"expires_hours"`
}

func (s *Service) ListScreenGrants(user *model.User, siteID string) ([]model.ScreenGrant, error) {
	site, err := s.GetSiteByID(siteID)
	if err != nil {
		return nil, err
	}
	if !s.CanAccessSite(user, site) {
		return nil, ErrForbidden
	}
	canManage := s.CanManageSite(user, site)
	rows, err := s.db.Query(`SELECT id, site_id, grant_type, name, zone, token_preview, raw_token, passcode_hash,
		allowed_origins, expires_at, revoked_at, created_by, created_by_name, created_at, last_used_at
		FROM screen_grants WHERE site_id = ? ORDER BY created_at DESC`, siteID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	now := s.Now()
	out := make([]model.ScreenGrant, 0)
	for rows.Next() {
		var g model.ScreenGrant
		var rawTok, passHash string
		if err := rows.Scan(&g.ID, &g.SiteID, &g.GrantType, &g.Name, &g.Zone, &g.TokenPreview,
			&rawTok, &passHash, &g.AllowedOrigins, &g.ExpiresAt, &g.RevokedAt,
			&g.CreatedBy, &g.CreatedByName, &g.CreatedAt, &g.LastUsedAt); err != nil {
			return nil, err
		}
		g.HasPasscode = passHash != ""
		g.IsActive = g.RevokedAt == ""
		if g.IsActive && g.ExpiresAt != "" {
			if exp, err := parseTime(g.ExpiresAt); err == nil && now.After(exp) {
				g.IsActive = false
			}
		}
		if canManage && g.IsActive {
			g.RawToken = rawTok
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

func (s *Service) CreateScreenGrant(user *model.User, siteID string, in CreateGrantInput) (*model.ScreenGrant, error) {
	site, err := s.GetSiteByID(siteID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageSite(user, site) {
		return nil, ErrForbidden
	}
	gType := strings.TrimSpace(in.GrantType)
	if gType != "screen" && gType != "kiosk" {
		return nil, fmt.Errorf("%w: grant_type must be screen or kiosk", ErrInvalidInput)
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		if gType == "screen" {
			name = "大厅投屏"
		} else {
			name = "现场取号终端"
		}
	}
	prefix := "qsc_"
	if gType == "kiosk" {
		prefix = "qks_"
	}
	rawTok := randomToken(prefix, 18)
	tokHash := sha256Hex(rawTok)
	preview := rawTok[:10] + "..." + rawTok[len(rawTok)-4:]
	passHash := ""
	if strings.TrimSpace(in.Passcode) != "" {
		passHash = sha256Hex(strings.TrimSpace(in.Passcode))
	}
	now := s.Now()
	expiresAt := ""
	if in.ExpiresHours > 0 {
		expiresAt = now.Add(time.Duration(in.ExpiresHours) * time.Hour).Format(time.RFC3339)
	}
	id := uuid.NewString()
	nowStr := now.Format(time.RFC3339)

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`INSERT INTO screen_grants(id, site_id, grant_type, name, zone, token_hash, token_preview, raw_token,
		passcode_hash, allowed_origins, expires_at, revoked_at, created_by, created_by_name, created_at, last_used_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, '')`,
		id, siteID, gType, name, strings.TrimSpace(in.Zone), tokHash, preview, rawTok,
		passHash, strings.TrimSpace(in.AllowedOrigins), expiresAt,
		actorID(user), actorName(user, "Admin"), nowStr,
	)
	if err != nil {
		return nil, err
	}
	_ = s.writeAuditTx(tx, siteID, "screen_grant", id, "create", user, nil, map[string]any{"grant_type": gType, "name": name, "zone": in.Zone}, "", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &model.ScreenGrant{
		ID:             id,
		SiteID:         siteID,
		GrantType:      gType,
		Name:           name,
		Zone:           strings.TrimSpace(in.Zone),
		TokenPreview:   preview,
		RawToken:       rawTok,
		HasPasscode:    passHash != "",
		AllowedOrigins: strings.TrimSpace(in.AllowedOrigins),
		ExpiresAt:      expiresAt,
		IsActive:       true,
		CreatedBy:      actorID(user),
		CreatedByName:  actorName(user, "Admin"),
		CreatedAt:      nowStr,
	}, nil
}

func (s *Service) RevokeScreenGrant(user *model.User, grantID string) error {
	var siteID string
	if err := s.db.QueryRow(`SELECT site_id FROM screen_grants WHERE id = ?`, grantID).Scan(&siteID); err != nil {
		return ErrNotFound
	}
	site, err := s.GetSiteByID(siteID)
	if err != nil {
		return err
	}
	if !s.CanManageSite(user, site) {
		return ErrForbidden
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	nowStr := s.Now().Format(time.RFC3339)
	_, err = tx.Exec(`UPDATE screen_grants SET revoked_at = ?, raw_token = '' WHERE id = ?`, nowStr, grantID)
	if err != nil {
		return err
	}
	_ = s.writeAuditTx(tx, siteID, "screen_grant", grantID, "revoke", user, nil, map[string]any{"revoked_at": nowStr}, "", "ui", "")
	return tx.Commit()
}

func (s *Service) ResolveGrant(rawToken, expectedType, passcode string) (*model.ScreenGrant, *model.Site, error) {
	if strings.TrimSpace(rawToken) == "" {
		return nil, nil, ErrNotFound
	}
	hash := sha256Hex(strings.TrimSpace(rawToken))
	var g model.ScreenGrant
	var passHash string
	err := s.db.QueryRow(`SELECT id, site_id, grant_type, name, zone, token_preview, passcode_hash, allowed_origins, expires_at, revoked_at
		FROM screen_grants WHERE token_hash = ?`, hash).Scan(
		&g.ID, &g.SiteID, &g.GrantType, &g.Name, &g.Zone, &g.TokenPreview,
		&passHash, &g.AllowedOrigins, &g.ExpiresAt, &g.RevokedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	if expectedType != "" && g.GrantType != expectedType {
		return nil, nil, ErrNotFound
	}
	if g.RevokedAt != "" {
		return nil, nil, ErrNotFound
	}
	if g.ExpiresAt != "" {
		if exp, err := parseTime(g.ExpiresAt); err == nil && s.Now().After(exp) {
			return nil, nil, ErrNotFound
		}
	}
	if passHash != "" && sha256Hex(strings.TrimSpace(passcode)) != passHash {
		return nil, nil, ErrPasscodeRequired
	}
	site, err := s.GetSiteByID(g.SiteID)
	if err != nil {
		return nil, nil, ErrNotFound
	}
	_, _ = s.db.Exec(`UPDATE screen_grants SET last_used_at = ? WHERE id = ?`, s.Now().Format(time.RFC3339), g.ID)
	g.IsActive = true
	return &g, site, nil
}

// GetPublicScreenSnapshot builds a strictly read-only projection for lobby display screens.
// Contains ONLY ticket numbers, queue names, window names, zones, and wait counts — never customer notes/contacts.
func (s *Service) GetPublicScreenSnapshot(site *model.Site, zone string) (*model.PublicScreenSnapshot, error) {
	now := s.Now()
	serviceDate := localServiceDate(site.Timezone, now)
	var lastSeq int64
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(seq), 0) FROM call_events WHERE site_id = ?`, site.ID).Scan(&lastSeq)

	snap := &model.PublicScreenSnapshot{
		SiteName:       site.Name,
		Zone:           zone,
		ServiceDate:    serviceDate,
		Timezone:       site.Timezone,
		LastEventSeq:   lastSeq,
		SyncedAt:       now.Format(time.RFC3339),
		ActiveCalls:    []model.PublicCallCard{},
		RecentCalls:    []model.PublicCallCard{},
		QueueSummaries: []model.PublicQueueStatus{},
	}

	// Currently called & serving tickets
	var winRows *sql.Rows
	var err error
	if zone != "" {
		winRows, err = s.db.Query(`SELECT t.ticket_no, q.name, w.name, w.zone, t.status, t.called_at
			FROM tickets t
			JOIN queues q ON q.id = t.queue_id
			JOIN windows w ON w.id = t.called_window_id
			WHERE t.site_id = ? AND t.status IN ('called', 'serving') AND w.zone = ?
			ORDER BY t.called_at DESC LIMIT 12`, site.ID, zone)
	} else {
		winRows, err = s.db.Query(`SELECT t.ticket_no, q.name, w.name, w.zone, t.status, t.called_at
			FROM tickets t
			JOIN queues q ON q.id = t.queue_id
			JOIN windows w ON w.id = t.called_window_id
			WHERE t.site_id = ? AND t.status IN ('called', 'serving')
			ORDER BY t.called_at DESC LIMIT 12`, site.ID)
	}
	if err == nil {
		for winRows.Next() {
			var c model.PublicCallCard
			if err := winRows.Scan(&c.TicketNo, &c.QueueName, &c.WindowName, &c.Zone, &c.Status, &c.CalledAt); err == nil {
				c.EventSeq = lastSeq
				snap.ActiveCalls = append(snap.ActiveCalls, c)
			}
		}
		_ = winRows.Close()
	}

	// Recent call/recall events (for history ticker)
	var evRows *sql.Rows
	if zone != "" {
		evRows, err = s.db.Query(`SELECT seq, ticket_no, queue_name, window_name, zone, event_type, created_at
			FROM call_events
			WHERE site_id = ? AND event_type IN ('called', 'recalled', 'recalled_missed') AND (zone = '' OR zone = ?)
			ORDER BY seq DESC LIMIT 10`, site.ID, zone)
	} else {
		evRows, err = s.db.Query(`SELECT seq, ticket_no, queue_name, window_name, zone, event_type, created_at
			FROM call_events
			WHERE site_id = ? AND event_type IN ('called', 'recalled', 'recalled_missed')
			ORDER BY seq DESC LIMIT 10`, site.ID)
	}
	if err == nil {
		for evRows.Next() {
			var c model.PublicCallCard
			if err := evRows.Scan(&c.EventSeq, &c.TicketNo, &c.QueueName, &c.WindowName, &c.Zone, &c.EventType, &c.CalledAt); err == nil {
				c.Status = "called"
				snap.RecentCalls = append(snap.RecentCalls, c)
			}
		}
		_ = evRows.Close()
	}

	queues, err := s.ListQueues(site.ID)
	if err == nil {
		for _, q := range queues {
			if !q.IsActive {
				continue
			}
			nextNos := make([]string, 0, 4)
			nRows, err := s.db.Query(`SELECT ticket_no FROM tickets WHERE queue_id = ? AND status = 'waiting' ORDER BY created_at ASC LIMIT 4`, q.ID)
			if err == nil {
				for nRows.Next() {
					var no string
					if nRows.Scan(&no) == nil {
						nextNos = append(nextNos, no)
					}
				}
				_ = nRows.Close()
			}
			snap.QueueSummaries = append(snap.QueueSummaries, model.PublicQueueStatus{
				QueueID:             q.ID,
				Name:                q.Name,
				Prefix:              q.Prefix,
				WaitingCount:        q.WaitingCount,
				OpenWindows:         q.OpenWindows,
				EstimateStatus:      q.EstimateStatus,
				EstimatedMinMinutes: q.EstimatedMinMinutes,
				EstimatedMaxMinutes: q.EstimatedMaxMinutes,
				NextTicketNos:       nextNos,
			})
		}
	}
	return snap, nil
}

func (s *Service) GetPublicKioskInfo(site *model.Site) (*model.PublicKioskInfo, error) {
	now := s.Now()
	serviceDate := localServiceDate(site.Timezone, now)
	info := &model.PublicKioskInfo{
		SiteName:               site.Name,
		ServiceDate:            serviceDate,
		Timezone:               site.Timezone,
		OpenTime:               site.OpenTime,
		CloseTime:              site.CloseTime,
		LunchStart:             site.LunchStart,
		LunchEnd:               site.LunchEnd,
		AllowRemoteTake:        site.AllowRemoteTake,
		DynamicPasscodeEnabled: site.DynamicPasscodeEnabled,
		IsOpenNow:              site.Status == "active",
		Queues:                 []model.PublicQueueStatus{},
		SyncedAt:               now.Format(time.RFC3339),
	}
	if site.Status != "active" {
		info.ClosedReason = "site_paused"
	}
	queues, err := s.ListQueues(site.ID)
	if err == nil {
		for _, q := range queues {
			if !q.IsActive {
				continue
			}
			info.Queues = append(info.Queues, model.PublicQueueStatus{
				QueueID:             q.ID,
				Name:                q.Name,
				Prefix:              q.Prefix,
				WaitingCount:        q.WaitingCount,
				OpenWindows:         q.OpenWindows,
				EstimateStatus:      q.EstimateStatus,
				EstimatedMinMinutes: q.EstimatedMinMinutes,
				EstimatedMaxMinutes: q.EstimatedMaxMinutes,
				NextTicketNos:       []string{},
			})
		}
	}
	return info, nil
}

func (s *Service) GetPublicTicketByToken(rawToken string) (*model.PublicTicketStatus, *model.Ticket, error) {
	if strings.TrimSpace(rawToken) == "" {
		return nil, nil, ErrNotFound
	}
	hash := sha256Hex(strings.TrimSpace(rawToken))
	var ticketID string
	err := s.db.QueryRow(`SELECT id FROM tickets WHERE public_token_hash = ?`, hash).Scan(&ticketID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	t, err := s.GetTicketByID(ticketID)
	if err != nil {
		return nil, nil, err
	}
	site, err := s.GetSiteByID(t.SiteID)
	if err != nil {
		return nil, nil, err
	}
	ahead := t.AheadCount
	est, _ := s.EstimateWait(t.QueueID, &ahead)
	var lastSeq int64
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(seq), 0) FROM call_events WHERE site_id = ?`, site.ID).Scan(&lastSeq)

	status := &model.PublicTicketStatus{
		TicketNo:         t.TicketNo,
		SiteName:         site.Name,
		QueueName:        t.QueueName,
		ServiceDate:      t.ServiceDate,
		Priority:         t.Priority,
		Status:           t.Status,
		CalledWindowName: t.CalledWindow,
		AheadCount:       t.AheadCount,
		CanCancel:        t.Status == model.TicketStatusWaiting,
		CreatedAt:        t.CreatedAt,
		CalledAt:         t.CalledAt,
		SyncedAt:         s.Now().Format(time.RFC3339),
		LastEventSeq:     lastSeq,
	}
	if est != nil {
		status.OpenWindows = est.OpenWindows
		status.EstimateStatus = est.EstimateStatus
		status.EstimatedMinMinutes = est.EstimatedMinMinutes
		status.EstimatedMaxMinutes = est.EstimatedMaxMinutes
	}
	return status, t, nil
}
