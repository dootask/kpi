package service

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/dootask/queue/internal/config"
	"github.com/dootask/queue/internal/model"
	"github.com/dootask/queue/internal/sse"
	"github.com/google/uuid"
)

var (
	ErrNotFound         = errors.New("not found")
	ErrForbidden        = errors.New("forbidden")
	ErrInvalidInput     = errors.New("invalid input")
	ErrInvalidState     = errors.New("invalid state transition")
	ErrConflict         = errors.New("conflict")
	ErrNoWaitingTicket  = errors.New("no waiting ticket")
	ErrRateLimited      = errors.New("rate limited")
	ErrRemoteDisabled   = errors.New("remote ticketing disabled")
	ErrPasscodeRequired = errors.New("passcode invalid or required")
	ErrQueueFull        = errors.New("queue waiting limit reached")
	ErrGraceExpired     = errors.New("missed ticket grace period expired")
)

type Service struct {
	db    *sql.DB
	cfg   *config.Config
	hub   *sse.Hub
	nowFn func() time.Time

	mu        sync.Mutex
	rateMu    sync.Mutex
	rateHits  map[string][]time.Time
}

func New(sqlDB *sql.DB, cfg *config.Config, hub *sse.Hub) *Service {
	if hub == nil {
		hub = sse.NewHub()
	}
	return &Service{
		db:       sqlDB,
		cfg:      cfg,
		hub:      hub,
		nowFn:    func() time.Time { return time.Now().UTC() },
		rateHits: make(map[string][]time.Time),
	}
}

// SetNowFunc overrides the internal clock (used in tests for cross-midnight & grace-period verification).
func (s *Service) SetNowFunc(fn func() time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if fn == nil {
		s.nowFn = func() time.Time { return time.Now().UTC() }
	} else {
		s.nowFn = fn
	}
}

func (s *Service) Now() time.Time {
	return s.nowFn().UTC()
}

func (s *Service) Hub() *sse.Hub {
	return s.hub
}

func (s *Service) CheckRateLimit(bucket string, maxPerMin int) bool {
	if maxPerMin <= 0 {
		return true
	}
	now := s.Now()
	cutoff := now.Add(-1 * time.Minute)
	s.rateMu.Lock()
	defer s.rateMu.Unlock()
	hits := s.rateHits[bucket]
	kept := hits[:0]
	for _, ts := range hits {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}
	if len(kept) >= maxPerMin {
		s.rateHits[bucket] = kept
		return false
	}
	kept = append(kept, now)
	s.rateHits[bucket] = kept
	return true
}

func randomToken(prefix string, numBytes int) string {
	b := make([]byte, numBytes)
	_, _ = rand.Read(b)
	return prefix + hex.EncodeToString(b)
}

func sha256Hex(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func loadLocationOrUTC(tz string) *time.Location {
	tz = strings.TrimSpace(tz)
	if tz == "" {
		tz = "Asia/Shanghai"
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		return time.UTC
	}
	return loc
}

func localServiceDate(tz string, now time.Time) string {
	return now.In(loadLocationOrUTC(tz)).Format("2006-01-02")
}

func (s *Service) ComputeUserSiteRole(user *model.User, site *model.Site) string {
	if user == nil {
		return "viewer"
	}
	if user.IsAdmin || user.IsSystemAdmin {
		return "admin"
	}
	if slices.Contains(site.ManagerIDs, user.ID) {
		return "site_manager"
	}
	if slices.Contains(site.LobbyManagerIDs, user.ID) {
		return "lobby_manager"
	}
	// Check if user is bound as clerk on any window in this site
	var cnt int
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM windows WHERE site_id = ? AND clerk_user_id = ?`, site.ID, user.ID).Scan(&cnt)
	if cnt > 0 {
		return "clerk"
	}
	// Department membership grants viewer / operator visibility
	if site.DepartmentID == 0 || slices.Contains(user.DepartmentIDs, site.DepartmentID) {
		return "clerk"
	}
	return "none"
}

func (s *Service) CanManageSite(user *model.User, site *model.Site) bool {
	role := s.ComputeUserSiteRole(user, site)
	return role == "admin" || role == "site_manager"
}

func (s *Service) CanDispatchSite(user *model.User, site *model.Site) bool {
	role := s.ComputeUserSiteRole(user, site)
	return role == "admin" || role == "site_manager" || role == "lobby_manager"
}

func (s *Service) CanAccessSite(user *model.User, site *model.Site) bool {
	role := s.ComputeUserSiteRole(user, site)
	return role != "none" && role != ""
}

func (s *Service) CanOperateWindow(user *model.User, site *model.Site, win *model.Window) bool {
	if s.CanDispatchSite(user, site) {
		return true
	}
	if win.ClerkUserID > 0 {
		return user != nil && win.ClerkUserID == user.ID
	}
	return s.CanAccessSite(user, site)
}

func (s *Service) writeAuditTx(tx *sql.Tx, siteID, entityType, entityID, action string, actor *model.User, beforeObj, afterObj any, reason, source, reqID string) error {
	var actorID int64
	actorName := "System"
	if actor != nil {
		actorID = actor.ID
		actorName = actor.Nickname
	}
	beforeJSON := ""
	if beforeObj != nil {
		if b, err := json.Marshal(beforeObj); err == nil {
			beforeJSON = string(b)
		}
	}
	afterJSON := ""
	if afterObj != nil {
		if b, err := json.Marshal(afterObj); err == nil {
			afterJSON = string(b)
		}
	}
	if source == "" {
		source = "ui"
	}
	_, err := tx.Exec(`INSERT INTO audit_events(id, site_id, entity_type, entity_id, action, actor_id, actor_name, before_json, after_json, reason, source, request_id, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		uuid.NewString(), siteID, entityType, entityID, action, actorID, actorName, beforeJSON, afterJSON, reason, source, reqID, s.Now().Format(time.RFC3339Nano),
	)
	return err
}

func (s *Service) ensureServiceDayTx(tx *sql.Tx, site *model.Site, now time.Time) (*model.ServiceDay, error) {
	dateStr := localServiceDate(site.Timezone, now)
	var day model.ServiceDay
	err := tx.QueryRow(`SELECT id, site_id, service_date, status, opened_at, closed_at, handover_note, handover_by, version
		FROM service_days WHERE site_id = ? AND service_date = ?`, site.ID, dateStr).Scan(
		&day.ID, &day.SiteID, &day.ServiceDate, &day.Status, &day.OpenedAt, &day.ClosedAt, &day.HandoverNote, &day.HandoverBy, &day.Version,
	)
	if err == nil {
		return &day, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	day = model.ServiceDay{
		ID:          uuid.NewString(),
		SiteID:      site.ID,
		ServiceDate: dateStr,
		Status:      "open",
		OpenedAt:    now.Format(time.RFC3339),
		Version:     1,
	}
	_, err = tx.Exec(`INSERT INTO service_days(id, site_id, service_date, status, opened_at, closed_at, handover_note, handover_by, version)
		VALUES (?, ?, ?, ?, ?, '', '', '', 1)`,
		day.ID, day.SiteID, day.ServiceDate, day.Status, day.OpenedAt,
	)
	if err != nil {
		return nil, err
	}
	return &day, nil
}

// --- Sites CRUD & Cloning ---

func scanSiteRow(scanner interface{ Scan(...any) error }) (*model.Site, error) {
	var st model.Site
	var holidaysJSON, mgrJSON, lobbyJSON string
	var allowRemote, dynPass, isTpl int
	err := scanner.Scan(
		&st.ID, &st.Code, &st.Name, &st.DepartmentID, &st.DepartmentName,
		&st.Timezone, &st.OpenTime, &st.CloseTime, &st.LunchStart, &st.LunchEnd,
		&holidaysJSON, &allowRemote, &st.MaxWaitingTotal, &st.PriorityRatioNormal,
		&st.PriorityRatioVIP, &st.MaxPriorityPerDay, &st.LongWaitBoostMin, &st.MissedGraceMin,
		&st.TakeRateLimitPerMin, &st.TakeDailyLimit, &dynPass, &st.DynamicPasscode,
		&st.SupportGroupID, &st.SupportGroupName, &mgrJSON, &lobbyJSON,
		&isTpl, &st.Status, &st.Version, &st.CreatedAt, &st.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	st.AllowRemoteTake = allowRemote != 0
	st.DynamicPasscodeEnabled = dynPass != 0
	st.IsTemplate = isTpl != 0
	_ = json.Unmarshal([]byte(holidaysJSON), &st.Holidays)
	_ = json.Unmarshal([]byte(mgrJSON), &st.ManagerIDs)
	_ = json.Unmarshal([]byte(lobbyJSON), &st.LobbyManagerIDs)
	if st.Holidays == nil {
		st.Holidays = []string{}
	}
	if st.ManagerIDs == nil {
		st.ManagerIDs = []int64{}
	}
	if st.LobbyManagerIDs == nil {
		st.LobbyManagerIDs = []int64{}
	}
	return &st, nil
}

const siteSelectCols = `id, code, name, department_id, department_name, timezone, open_time, close_time, lunch_start, lunch_end,
	holidays_json, allow_remote_take, max_waiting_total, priority_ratio_normal, priority_ratio_vip, max_priority_per_day,
	long_wait_boost_min, missed_grace_min, take_rate_limit_per_min, take_daily_limit, dynamic_passcode_enabled,
	dynamic_passcode, support_group_id, support_group_name, manager_ids_json, lobby_manager_ids_json, is_template,
	status, version, created_at, updated_at`

func (s *Service) GetSiteByID(siteID string) (*model.Site, error) {
	row := s.db.QueryRow(`SELECT `+siteSelectCols+` FROM sites WHERE id = ?`, siteID)
	st, err := scanSiteRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	s.enrichSiteStats(st)
	return st, nil
}

func (s *Service) enrichSiteStats(st *model.Site) {
	st.ServiceDate = localServiceDate(st.Timezone, s.Now())
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM tickets WHERE site_id = ? AND status = 'waiting'`, st.ID).Scan(&st.WaitingCount)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM windows WHERE site_id = ? AND status = 'open'`, st.ID).Scan(&st.OpenWindows)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM windows WHERE site_id = ?`, st.ID).Scan(&st.TotalWindows)
}

func (s *Service) ListSites(user *model.User) ([]model.Site, error) {
	rows, err := s.db.Query(`SELECT ` + siteSelectCols + ` FROM sites WHERE status != 'archived' ORDER BY is_template ASC, created_at ASC`)
	if err != nil {
		return nil, err
	}
	var all []model.Site
	for rows.Next() {
		st, err := scanSiteRow(rows)
		if err != nil {
			_ = rows.Close()
			return nil, err
		}
		all = append(all, *st)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	_ = rows.Close()

	out := make([]model.Site, 0, len(all))
	for i := range all {
		st := &all[i]
		if user != nil && !s.CanAccessSite(user, st) {
			continue
		}
		s.enrichSiteStats(st)
		if user != nil {
			st.MyRole = s.ComputeUserSiteRole(user, st)
		}
		out = append(out, *st)
	}
	return out, nil
}

type SiteInput struct {
	Code                   string   `json:"code"`
	Name                   string   `json:"name"`
	DepartmentID           int      `json:"department_id"`
	DepartmentName         string   `json:"department_name"`
	Timezone               string   `json:"timezone"`
	OpenTime               string   `json:"open_time"`
	CloseTime              string   `json:"close_time"`
	LunchStart             string   `json:"lunch_start"`
	LunchEnd               string   `json:"lunch_end"`
	Holidays               []string `json:"holidays"`
	AllowRemoteTake        *bool    `json:"allow_remote_take"`
	MaxWaitingTotal        int      `json:"max_waiting_total"`
	PriorityRatioNormal    int      `json:"priority_ratio_normal"`
	PriorityRatioVIP       int      `json:"priority_ratio_vip"`
	MaxPriorityPerDay      int      `json:"max_priority_per_day"`
	LongWaitBoostMin       int      `json:"long_wait_boost_min"`
	MissedGraceMin         int      `json:"missed_grace_min"`
	TakeRateLimitPerMin    int      `json:"take_rate_limit_per_min"`
	TakeDailyLimit         int      `json:"take_daily_limit"`
	DynamicPasscodeEnabled bool     `json:"dynamic_passcode_enabled"`
	DynamicPasscode        string   `json:"dynamic_passcode"`
	SupportGroupID         int64    `json:"support_group_id"`
	SupportGroupName       string   `json:"support_group_name"`
	ManagerIDs             []int64  `json:"manager_ids"`
	LobbyManagerIDs        []int64  `json:"lobby_manager_ids"`
	IsTemplate             bool     `json:"is_template"`
	Status                 string   `json:"status"`
}

func (s *Service) CreateSite(user *model.User, in SiteInput) (*model.Site, error) {
	if user != nil && !user.IsAdmin && !user.IsSystemAdmin {
		return nil, ErrForbidden
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, fmt.Errorf("%w: site name is required", ErrInvalidInput)
	}
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	if code == "" {
		code = "SITE-" + strings.ToUpper(uuid.NewString()[:6])
	}
	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = "Asia/Shanghai"
	}
	if _, err := time.LoadLocation(tz); err != nil {
		return nil, fmt.Errorf("%w: invalid timezone %q", ErrInvalidInput, tz)
	}
	openTime := defaultStr(in.OpenTime, "09:00")
	closeTime := defaultStr(in.CloseTime, "18:00")
	lunchStart := strings.TrimSpace(in.LunchStart)
	lunchEnd := strings.TrimSpace(in.LunchEnd)
	allowRemote := s.cfg.AllowRemoteTake
	if in.AllowRemoteTake != nil {
		allowRemote = *in.AllowRemoteTake
	}
	ratioN := in.PriorityRatioNormal
	if ratioN <= 0 {
		ratioN = s.cfg.DefaultPriorityRatio
		if ratioN <= 0 {
			ratioN = 3
		}
	}
	ratioV := in.PriorityRatioVIP
	if ratioV <= 0 {
		ratioV = 1
	}
	maxWait := defaultInt(in.MaxWaitingTotal, 200)
	maxPrio := defaultInt(in.MaxPriorityPerDay, 40)
	longBoost := defaultInt(in.LongWaitBoostMin, 30)
	graceMin := defaultInt(in.MissedGraceMin, 15)
	rateLim := defaultInt(in.TakeRateLimitPerMin, 20)
	dailyLim := defaultInt(in.TakeDailyLimit, 1000)
	status := defaultStr(in.Status, "active")

	holidaysJSON, _ := json.Marshal(nonNilSlice(in.Holidays))
	mgrJSON, _ := json.Marshal(nonNilSlice(in.ManagerIDs))
	lobbyJSON, _ := json.Marshal(nonNilSlice(in.LobbyManagerIDs))

	now := s.Now().Format(time.RFC3339)
	id := uuid.NewString()

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`INSERT INTO sites(id, code, name, department_id, department_name, timezone, open_time, close_time, lunch_start, lunch_end,
		holidays_json, allow_remote_take, max_waiting_total, priority_ratio_normal, priority_ratio_vip, max_priority_per_day,
		long_wait_boost_min, missed_grace_min, take_rate_limit_per_min, take_daily_limit, dynamic_passcode_enabled,
		dynamic_passcode, support_group_id, support_group_name, manager_ids_json, lobby_manager_ids_json, is_template,
		status, version, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
		id, code, name, in.DepartmentID, strings.TrimSpace(in.DepartmentName), tz, openTime, closeTime, lunchStart, lunchEnd,
		string(holidaysJSON), boolToInt(allowRemote), maxWait, ratioN, ratioV, maxPrio,
		longBoost, graceMin, rateLim, dailyLim, boolToInt(in.DynamicPasscodeEnabled),
		strings.TrimSpace(in.DynamicPasscode), in.SupportGroupID, strings.TrimSpace(in.SupportGroupName),
		string(mgrJSON), string(lobbyJSON), boolToInt(in.IsTemplate), status, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, fmt.Errorf("%w: site code already exists", ErrConflict)
		}
		return nil, err
	}
	_ = s.writeAuditTx(tx, id, "site", id, "create", user, nil, map[string]any{"code": code, "name": name}, "", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSiteByID(id)
}

func (s *Service) UpdateSite(user *model.User, siteID string, in SiteInput) (*model.Site, error) {
	existing, err := s.GetSiteByID(siteID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageSite(user, existing) {
		return nil, ErrForbidden
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = existing.Name
	}
	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = existing.Timezone
	}
	if _, err := time.LoadLocation(tz); err != nil {
		return nil, fmt.Errorf("%w: invalid timezone %q", ErrInvalidInput, tz)
	}
	allowRemote := existing.AllowRemoteTake
	if in.AllowRemoteTake != nil {
		allowRemote = *in.AllowRemoteTake
	}
	holidays := existing.Holidays
	if in.Holidays != nil {
		holidays = in.Holidays
	}
	mgrs := existing.ManagerIDs
	if in.ManagerIDs != nil {
		mgrs = in.ManagerIDs
	}
	lobbies := existing.LobbyManagerIDs
	if in.LobbyManagerIDs != nil {
		lobbies = in.LobbyManagerIDs
	}
	holidaysJSON, _ := json.Marshal(nonNilSlice(holidays))
	mgrJSON, _ := json.Marshal(nonNilSlice(mgrs))
	lobbyJSON, _ := json.Marshal(nonNilSlice(lobbies))

	status := defaultStr(in.Status, existing.Status)
	now := s.Now().Format(time.RFC3339)

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`UPDATE sites SET name=?, department_id=?, department_name=?, timezone=?, open_time=?, close_time=?,
		lunch_start=?, lunch_end=?, holidays_json=?, allow_remote_take=?, max_waiting_total=?, priority_ratio_normal=?,
		priority_ratio_vip=?, max_priority_per_day=?, long_wait_boost_min=?, missed_grace_min=?, take_rate_limit_per_min=?,
		take_daily_limit=?, dynamic_passcode_enabled=?, dynamic_passcode=?, support_group_id=?, support_group_name=?,
		manager_ids_json=?, lobby_manager_ids_json=?, is_template=?, status=?, version=version+1, updated_at=?
		WHERE id=?`,
		name, in.DepartmentID, strings.TrimSpace(in.DepartmentName), tz,
		defaultStr(in.OpenTime, existing.OpenTime), defaultStr(in.CloseTime, existing.CloseTime),
		strings.TrimSpace(in.LunchStart), strings.TrimSpace(in.LunchEnd),
		string(holidaysJSON), boolToInt(allowRemote),
		defaultInt(in.MaxWaitingTotal, existing.MaxWaitingTotal),
		defaultInt(in.PriorityRatioNormal, existing.PriorityRatioNormal),
		defaultInt(in.PriorityRatioVIP, existing.PriorityRatioVIP),
		defaultInt(in.MaxPriorityPerDay, existing.MaxPriorityPerDay),
		defaultInt(in.LongWaitBoostMin, existing.LongWaitBoostMin),
		defaultInt(in.MissedGraceMin, existing.MissedGraceMin),
		defaultInt(in.TakeRateLimitPerMin, existing.TakeRateLimitPerMin),
		defaultInt(in.TakeDailyLimit, existing.TakeDailyLimit),
		boolToInt(in.DynamicPasscodeEnabled), strings.TrimSpace(in.DynamicPasscode),
		in.SupportGroupID, strings.TrimSpace(in.SupportGroupName),
		string(mgrJSON), string(lobbyJSON), boolToInt(in.IsTemplate),
		status, now, siteID,
	)
	if err != nil {
		return nil, err
	}
	_ = s.writeAuditTx(tx, siteID, "site", siteID, "update", user, existing, in, "", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSiteByID(siteID)
}

func (s *Service) CloneSiteTemplate(user *model.User, sourceSiteID, newName, newCode string) (*model.Site, error) {
	src, err := s.GetSiteByID(sourceSiteID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageSite(user, src) {
		return nil, ErrForbidden
	}
	if strings.TrimSpace(newName) == "" {
		newName = src.Name + " (副本)"
	}
	if strings.TrimSpace(newCode) == "" {
		newCode = "SITE-" + strings.ToUpper(uuid.NewString()[:6])
	}
	allowRemote := src.AllowRemoteTake
	created, err := s.CreateSite(user, SiteInput{
		Code:                   newCode,
		Name:                   newName,
		DepartmentID:           src.DepartmentID,
		DepartmentName:         src.DepartmentName,
		Timezone:               src.Timezone,
		OpenTime:               src.OpenTime,
		CloseTime:              src.CloseTime,
		LunchStart:             src.LunchStart,
		LunchEnd:               src.LunchEnd,
		Holidays:               src.Holidays,
		AllowRemoteTake:        &allowRemote,
		MaxWaitingTotal:        src.MaxWaitingTotal,
		PriorityRatioNormal:    src.PriorityRatioNormal,
		PriorityRatioVIP:       src.PriorityRatioVIP,
		MaxPriorityPerDay:      src.MaxPriorityPerDay,
		LongWaitBoostMin:       src.LongWaitBoostMin,
		MissedGraceMin:         src.MissedGraceMin,
		TakeRateLimitPerMin:    src.TakeRateLimitPerMin,
		TakeDailyLimit:         src.TakeDailyLimit,
		DynamicPasscodeEnabled: src.DynamicPasscodeEnabled,
		DynamicPasscode:        src.DynamicPasscode,
		SupportGroupID:         src.SupportGroupID,
		SupportGroupName:       src.SupportGroupName,
		ManagerIDs:             src.ManagerIDs,
		LobbyManagerIDs:        src.LobbyManagerIDs,
		IsTemplate:             false,
		Status:                 "active",
	})
	if err != nil {
		return nil, err
	}
	// Clone queues & windows mapping old queue IDs -> new queue IDs
	queues, err := s.ListQueues(sourceSiteID)
	if err == nil {
		qMap := make(map[string]string)
		for _, q := range queues {
			nq, err := s.CreateQueue(user, created.ID, QueueInput{
				Code:                 q.Code,
				Name:                 q.Name,
				Prefix:               q.Prefix,
				Description:          q.Description,
				StopIssueTime:        q.StopIssueTime,
				MaxWaiting:           q.MaxWaiting,
				PriorityEnabled:      &q.PriorityEnabled,
				PriorityRatioNormal:  q.PriorityRatioNormal,
				PriorityRatioVIP:     q.PriorityRatioVIP,
				MaxPriorityDaily:     q.MaxPriorityDaily,
				AvgServiceSecDefault: q.AvgServiceSecDefault,
				IsActive:             &q.IsActive,
				SortOrder:            q.SortOrder,
			})
			if err == nil {
				qMap[q.ID] = nq.ID
			}
		}
		wins, err := s.ListWindows(sourceSiteID)
		if err == nil {
			for _, w := range wins {
				mapped := make([]string, 0, len(w.SkillQueueIDs))
				for _, oldQ := range w.SkillQueueIDs {
					if newQ, ok := qMap[oldQ]; ok {
						mapped = append(mapped, newQ)
					}
				}
				_, _ = s.CreateWindow(user, created.ID, WindowInput{
					Code:          w.Code,
					Name:          w.Name,
					Zone:          w.Zone,
					SkillQueueIDs: mapped,
					Status:        "open",
				})
			}
		}
	}
	return s.GetSiteByID(created.ID)
}

// --- Queues CRUD ---

type QueueInput struct {
	Code                 string `json:"code"`
	Name                 string `json:"name"`
	Prefix               string `json:"prefix"`
	Description          string `json:"description"`
	StopIssueTime        string `json:"stop_issue_time"`
	MaxWaiting           int    `json:"max_waiting"`
	PriorityEnabled      *bool  `json:"priority_enabled"`
	PriorityRatioNormal  int    `json:"priority_ratio_normal"`
	PriorityRatioVIP     int    `json:"priority_ratio_vip"`
	MaxPriorityDaily     int    `json:"max_priority_daily"`
	AvgServiceSecDefault int    `json:"avg_service_sec_default"`
	IsActive             *bool  `json:"is_active"`
	SortOrder            int    `json:"sort_order"`
}

func (s *Service) ListQueues(siteID string) ([]model.Queue, error) {
	rows, err := s.db.Query(`SELECT id, site_id, code, name, prefix, description, stop_issue_time, max_waiting,
		priority_enabled, priority_ratio_normal, priority_ratio_vip, max_priority_daily, avg_service_sec_default,
		is_active, sort_order, version, created_at, updated_at
		FROM queues WHERE site_id = ? ORDER BY sort_order ASC, prefix ASC, code ASC`, siteID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.Queue, 0)
	for rows.Next() {
		var q model.Queue
		var pe, ia int
		if err := rows.Scan(&q.ID, &q.SiteID, &q.Code, &q.Name, &q.Prefix, &q.Description,
			&q.StopIssueTime, &q.MaxWaiting, &pe, &q.PriorityRatioNormal, &q.PriorityRatioVIP,
			&q.MaxPriorityDaily, &q.AvgServiceSecDefault, &ia, &q.SortOrder, &q.Version, &q.CreatedAt, &q.UpdatedAt); err != nil {
			return nil, err
		}
		q.PriorityEnabled = pe != 0
		q.IsActive = ia != 0
		out = append(out, q)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	_ = rows.Close()
	for i := range out {
		s.enrichQueueLive(&out[i])
	}
	return out, nil
}

func (s *Service) GetQueueByID(queueID string) (*model.Queue, error) {
	var q model.Queue
	var pe, ia int
	err := s.db.QueryRow(`SELECT id, site_id, code, name, prefix, description, stop_issue_time, max_waiting,
		priority_enabled, priority_ratio_normal, priority_ratio_vip, max_priority_daily, avg_service_sec_default,
		is_active, sort_order, version, created_at, updated_at
		FROM queues WHERE id = ?`, queueID).Scan(
		&q.ID, &q.SiteID, &q.Code, &q.Name, &q.Prefix, &q.Description,
		&q.StopIssueTime, &q.MaxWaiting, &pe, &q.PriorityRatioNormal, &q.PriorityRatioVIP,
		&q.MaxPriorityDaily, &q.AvgServiceSecDefault, &ia, &q.SortOrder, &q.Version, &q.CreatedAt, &q.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	q.PriorityEnabled = pe != 0
	q.IsActive = ia != 0
	s.enrichQueueLive(&q)
	return &q, nil
}

func (s *Service) enrichQueueLive(q *model.Queue) {
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM tickets WHERE queue_id = ? AND status = 'waiting'`, q.ID).Scan(&q.WaitingCount)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM tickets WHERE queue_id = ? AND status = 'waiting' AND priority != 'normal'`, q.ID).Scan(&q.PriorityWaiting)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM tickets WHERE queue_id = ? AND status = 'serving'`, q.ID).Scan(&q.ServingCount)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM tickets WHERE queue_id = ? AND status = 'called'`, q.ID).Scan(&q.CalledCount)

	openW, pausedW := s.countQueueWindows(q.SiteID, q.ID)
	q.OpenWindows = openW
	q.PausedWindows = pausedW

	est := s.computeWaitEstimate(q, q.WaitingCount, openW)
	q.EstimateStatus = est.EstimateStatus
	q.EstimatedMinMinutes = est.EstimatedMinMinutes
	q.EstimatedMaxMinutes = est.EstimatedMaxMinutes
	q.MedianServiceSec = est.MedianServiceSec
	q.SampleCount = est.SampleCount
}

func (s *Service) CreateQueue(user *model.User, siteID string, in QueueInput) (*model.Queue, error) {
	site, err := s.GetSiteByID(siteID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageSite(user, site) {
		return nil, ErrForbidden
	}
	name := strings.TrimSpace(in.Name)
	prefix := strings.ToUpper(strings.TrimSpace(in.Prefix))
	if name == "" || prefix == "" || len(prefix) > 4 {
		return nil, fmt.Errorf("%w: queue name and 1-4 char prefix are required", ErrInvalidInput)
	}
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	if code == "" {
		code = "Q-" + prefix
	}
	prioEnabled := true
	if in.PriorityEnabled != nil {
		prioEnabled = *in.PriorityEnabled
	}
	isActive := true
	if in.IsActive != nil {
		isActive = *in.IsActive
	}
	id := uuid.NewString()
	now := s.Now().Format(time.RFC3339)

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`INSERT INTO queues(id, site_id, code, name, prefix, description, stop_issue_time, max_waiting,
		priority_enabled, priority_ratio_normal, priority_ratio_vip, max_priority_daily, avg_service_sec_default,
		is_active, sort_order, version, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
		id, siteID, code, name, prefix, strings.TrimSpace(in.Description),
		defaultStr(in.StopIssueTime, "17:30"), defaultInt(in.MaxWaiting, 100),
		boolToInt(prioEnabled), defaultInt(in.PriorityRatioNormal, site.PriorityRatioNormal),
		defaultInt(in.PriorityRatioVIP, site.PriorityRatioVIP), defaultInt(in.MaxPriorityDaily, 30),
		defaultInt(in.AvgServiceSecDefault, 300), boolToInt(isActive), in.SortOrder, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, fmt.Errorf("%w: queue code or prefix already exists at this site", ErrConflict)
		}
		return nil, err
	}
	_ = s.writeAuditTx(tx, siteID, "queue", id, "create", user, nil, map[string]any{"code": code, "prefix": prefix, "name": name}, "", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetQueueByID(id)
}

func (s *Service) UpdateQueue(user *model.User, queueID string, in QueueInput) (*model.Queue, error) {
	existing, err := s.GetQueueByID(queueID)
	if err != nil {
		return nil, err
	}
	site, err := s.GetSiteByID(existing.SiteID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageSite(user, site) {
		return nil, ErrForbidden
	}
	prioEnabled := existing.PriorityEnabled
	if in.PriorityEnabled != nil {
		prioEnabled = *in.PriorityEnabled
	}
	isActive := existing.IsActive
	if in.IsActive != nil {
		isActive = *in.IsActive
	}
	now := s.Now().Format(time.RFC3339)

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`UPDATE queues SET name=?, description=?, stop_issue_time=?, max_waiting=?, priority_enabled=?,
		priority_ratio_normal=?, priority_ratio_vip=?, max_priority_daily=?, avg_service_sec_default=?, is_active=?,
		sort_order=?, version=version+1, updated_at=? WHERE id=?`,
		defaultStr(in.Name, existing.Name), strings.TrimSpace(in.Description),
		defaultStr(in.StopIssueTime, existing.StopIssueTime), defaultInt(in.MaxWaiting, existing.MaxWaiting),
		boolToInt(prioEnabled), defaultInt(in.PriorityRatioNormal, existing.PriorityRatioNormal),
		defaultInt(in.PriorityRatioVIP, existing.PriorityRatioVIP), defaultInt(in.MaxPriorityDaily, existing.MaxPriorityDaily),
		defaultInt(in.AvgServiceSecDefault, existing.AvgServiceSecDefault), boolToInt(isActive),
		in.SortOrder, now, queueID,
	)
	if err != nil {
		return nil, err
	}
	_ = s.writeAuditTx(tx, existing.SiteID, "queue", queueID, "update", user, existing, in, "", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetQueueByID(queueID)
}

// --- Windows CRUD ---

type WindowInput struct {
	Code          string   `json:"code"`
	Name          string   `json:"name"`
	Zone          string   `json:"zone"`
	SkillQueueIDs []string `json:"skill_queue_ids"`
	ClerkUserID   int64    `json:"clerk_user_id"`
	ClerkName     string   `json:"clerk_name"`
	ClerkAvatar   string   `json:"clerk_avatar"`
	Status        string   `json:"status"`
}

func (s *Service) ListWindows(siteID string) ([]model.Window, error) {
	rows, err := s.db.Query(`SELECT id, site_id, code, name, zone, skill_queue_ids_json, clerk_user_id, clerk_name, clerk_avatar,
		status, pause_reason, current_ticket_id, version, created_at, updated_at
		FROM windows WHERE site_id = ? ORDER BY code ASC`, siteID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.Window, 0)
	for rows.Next() {
		var w model.Window
		var skillsJSON string
		if err := rows.Scan(&w.ID, &w.SiteID, &w.Code, &w.Name, &w.Zone, &skillsJSON,
			&w.ClerkUserID, &w.ClerkName, &w.ClerkAvatar, &w.Status, &w.PauseReason,
			&w.CurrentTicketID, &w.Version, &w.CreatedAt, &w.UpdatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(skillsJSON), &w.SkillQueueIDs)
		if w.SkillQueueIDs == nil {
			w.SkillQueueIDs = []string{}
		}
		out = append(out, w)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	_ = rows.Close()
	for i := range out {
		if out[i].CurrentTicketID != "" {
			if t, err := s.GetTicketByID(out[i].CurrentTicketID); err == nil {
				out[i].CurrentTicket = t
				out[i].CurrentTicketNo = t.TicketNo
			}
		}
	}
	return out, nil
}

func (s *Service) GetWindowByID(windowID string) (*model.Window, error) {
	var w model.Window
	var skillsJSON string
	err := s.db.QueryRow(`SELECT id, site_id, code, name, zone, skill_queue_ids_json, clerk_user_id, clerk_name, clerk_avatar,
		status, pause_reason, current_ticket_id, version, created_at, updated_at
		FROM windows WHERE id = ?`, windowID).Scan(
		&w.ID, &w.SiteID, &w.Code, &w.Name, &w.Zone, &skillsJSON,
		&w.ClerkUserID, &w.ClerkName, &w.ClerkAvatar, &w.Status, &w.PauseReason,
		&w.CurrentTicketID, &w.Version, &w.CreatedAt, &w.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(skillsJSON), &w.SkillQueueIDs)
	if w.SkillQueueIDs == nil {
		w.SkillQueueIDs = []string{}
	}
	if w.CurrentTicketID != "" {
		if t, err := s.GetTicketByID(w.CurrentTicketID); err == nil {
			w.CurrentTicket = t
			w.CurrentTicketNo = t.TicketNo
		}
	}
	return &w, nil
}

func (s *Service) CreateWindow(user *model.User, siteID string, in WindowInput) (*model.Window, error) {
	site, err := s.GetSiteByID(siteID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageSite(user, site) {
		return nil, ErrForbidden
	}
	name := strings.TrimSpace(in.Name)
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	if name == "" || code == "" {
		return nil, fmt.Errorf("%w: window code and name are required", ErrInvalidInput)
	}
	skillsJSON, _ := json.Marshal(nonNilSlice(in.SkillQueueIDs))
	status := defaultStr(in.Status, "open")
	if status != "open" && status != "paused" && status != "closed" {
		status = "open"
	}
	id := uuid.NewString()
	now := s.Now().Format(time.RFC3339)

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`INSERT INTO windows(id, site_id, code, name, zone, skill_queue_ids_json, clerk_user_id, clerk_name, clerk_avatar,
		status, pause_reason, current_ticket_id, version, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 1, ?, ?)`,
		id, siteID, code, name, defaultStr(in.Zone, "大厅主区"), string(skillsJSON),
		in.ClerkUserID, strings.TrimSpace(in.ClerkName), strings.TrimSpace(in.ClerkAvatar),
		status, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, fmt.Errorf("%w: window code already exists at this site", ErrConflict)
		}
		return nil, err
	}
	_ = s.writeAuditTx(tx, siteID, "window", id, "create", user, nil, map[string]any{"code": code, "name": name}, "", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetWindowByID(id)
}

func (s *Service) UpdateWindow(user *model.User, windowID string, in WindowInput) (*model.Window, error) {
	existing, err := s.GetWindowByID(windowID)
	if err != nil {
		return nil, err
	}
	site, err := s.GetSiteByID(existing.SiteID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageSite(user, site) && !s.CanDispatchSite(user, site) {
		return nil, ErrForbidden
	}
	skills := existing.SkillQueueIDs
	if in.SkillQueueIDs != nil {
		skills = in.SkillQueueIDs
	}
	skillsJSON, _ := json.Marshal(nonNilSlice(skills))
	now := s.Now().Format(time.RFC3339)

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`UPDATE windows SET name=?, zone=?, skill_queue_ids_json=?, clerk_user_id=?, clerk_name=?, clerk_avatar=?,
		version=version+1, updated_at=? WHERE id=?`,
		defaultStr(in.Name, existing.Name), defaultStr(in.Zone, existing.Zone), string(skillsJSON),
		in.ClerkUserID, strings.TrimSpace(in.ClerkName), strings.TrimSpace(in.ClerkAvatar), now, windowID,
	)
	if err != nil {
		return nil, err
	}
	_ = s.writeAuditTx(tx, existing.SiteID, "window", windowID, "update", user, existing, in, "", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetWindowByID(windowID)
}

func defaultStr(val, fallback string) string {
	val = strings.TrimSpace(val)
	if val == "" {
		return fallback
	}
	return val
}

func defaultInt(val, fallback int) int {
	if val <= 0 {
		return fallback
	}
	return val
}

func nonNilSlice[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}
