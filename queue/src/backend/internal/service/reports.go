package service

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"io"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/queue/internal/model"
	"github.com/google/uuid"
)

func (s *Service) GetWindowStats(siteID string) ([]model.WindowStat, string, error) {
	site, err := s.GetSiteByID(siteID)
	if err != nil {
		return nil, "", err
	}
	serviceDate := localServiceDate(site.Timezone, s.Now())
	wins, err := s.ListWindows(siteID)
	if err != nil {
		return nil, "", err
	}
	stats := make([]model.WindowStat, 0, len(wins))
	for _, w := range wins {
		st := model.WindowStat{
			WindowID:        w.ID,
			Code:            w.Code,
			Name:            w.Name,
			Zone:            w.Zone,
			Status:          w.Status,
			PauseReason:     w.PauseReason,
			ClerkUserID:     w.ClerkUserID,
			ClerkName:       w.ClerkName,
			ClerkAvatar:     w.ClerkAvatar,
			CurrentTicketNo: w.CurrentTicketNo,
		}
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM tickets WHERE site_id = ? AND service_date = ? AND called_window_id = ? AND status = 'completed'`,
			siteID, serviceDate, w.ID).Scan(&st.CompletedToday)
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM tickets WHERE site_id = ? AND service_date = ? AND called_window_id = ? AND status IN ('missed', 'expired')`,
			siteID, serviceDate, w.ID).Scan(&st.MissedToday)

		rows, err := s.db.Query(`SELECT serving_at, completed_at FROM tickets
			WHERE site_id = ? AND service_date = ? AND called_window_id = ? AND status = 'completed' AND serving_at != '' AND completed_at != ''`,
			siteID, serviceDate, w.ID)
		if err == nil {
			var totalSec, cnt int
			for rows.Next() {
				var sAt, cAt string
				if err := rows.Scan(&sAt, &cAt); err == nil {
					t1, e1 := parseTime(sAt)
					t2, e2 := parseTime(cAt)
					if e1 == nil && e2 == nil && t2.After(t1) {
						totalSec += int(t2.Sub(t1).Seconds())
						cnt++
					}
				}
			}
			_ = rows.Close()
			if cnt > 0 {
				avg := totalSec / cnt
				st.AvgServiceSec = &avg
			}
		}
		stats = append(stats, st)
	}
	return stats, serviceDate, nil
}

func (s *Service) GetDaySummary(siteID, serviceDate string) (*model.DaySummary, error) {
	site, err := s.GetSiteByID(siteID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(serviceDate) == "" {
		serviceDate = localServiceDate(site.Timezone, s.Now())
	}
	loc := loadLocationOrUTC(site.Timezone)

	summary := &model.DaySummary{
		SiteID:      site.ID,
		SiteName:    site.Name,
		ServiceDate: serviceDate,
		Timezone:    site.Timezone,
		DayStatus:   "open",
		SampleScope: fmt.Sprintf("Service date %s (%s); wait times measured from issuance to first call; no-show rate = (missed + expired) / called tickets", serviceDate, site.Timezone),
		ByQueue:     []model.QueueSummaryBreakdown{},
		ByHour:      []model.HourlyBucket{},
	}

	_ = s.db.QueryRow(`SELECT status, handover_note, handover_by FROM service_days WHERE site_id = ? AND service_date = ?`,
		siteID, serviceDate).Scan(&summary.DayStatus, &summary.HandoverNote, &summary.HandoverBy)

	queues, err := s.ListQueues(siteID)
	if err != nil {
		return nil, err
	}
	qMap := make(map[string]model.Queue, len(queues))
	qStats := make(map[string]*model.QueueSummaryBreakdown, len(queues))
	qWaits := make(map[string][]int)
	qServs := make(map[string][]int)
	qCalledDenom := make(map[string]int)
	for _, q := range queues {
		qMap[q.ID] = q
		qStats[q.ID] = &model.QueueSummaryBreakdown{
			QueueID:   q.ID,
			QueueName: q.Name,
			Prefix:    q.Prefix,
		}
	}

	rows, err := s.db.Query(`SELECT queue_id, status, created_at, called_at, serving_at, completed_at
		FROM tickets WHERE site_id = ? AND service_date = ?`, siteID, serviceDate)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var allWaits, allServs []int
	var allCalledDenom, allNoShows int
	hourMap := make(map[string]*model.HourlyBucket)

	for rows.Next() {
		var qID, status, cAt, callAt, servAt, compAt string
		if err := rows.Scan(&qID, &status, &cAt, &callAt, &servAt, &compAt); err != nil {
			return nil, err
		}
		summary.TotalIssued++
		qb := qStats[qID]
		if qb != nil {
			qb.TotalIssued++
		}
		if ts, err := parseTime(cAt); err == nil {
			hKey := ts.In(loc).Format("15:00")
			hb := hourMap[hKey]
			if hb == nil {
				hb = &model.HourlyBucket{Hour: hKey}
				hourMap[hKey] = hb
			}
			hb.Issued++
			if status == model.TicketStatusCompleted {
				hb.Completed++
			} else if status == model.TicketStatusMissed || status == model.TicketStatusExpired {
				hb.Missed++
			}
		}

		switch status {
		case model.TicketStatusCompleted:
			summary.CompletedCount++
			if qb != nil {
				qb.CompletedCount++
			}
		case model.TicketStatusWaiting:
			summary.WaitingCount++
			summary.UnresolvedCount++
			if qb != nil {
				qb.WaitingCount++
			}
		case model.TicketStatusCalled:
			summary.CalledCount++
			summary.UnresolvedCount++
		case model.TicketStatusServing:
			summary.ServingCount++
			summary.UnresolvedCount++
		case model.TicketStatusMissed:
			summary.MissedCount++
			allNoShows++
			if qb != nil {
				qb.MissedCount++
			}
		case model.TicketStatusExpired:
			summary.ExpiredCount++
			allNoShows++
			if qb != nil {
				qb.MissedCount++
			}
		case model.TicketStatusCancelled:
			summary.CancelledCount++
			if qb != nil {
				qb.CancelledCount++
			}
		case model.TicketStatusTransferred:
			summary.TransferredCount++
		}

		if callAt != "" {
			allCalledDenom++
			qCalledDenom[qID]++
			tC, e1 := parseTime(cAt)
			tCall, e2 := parseTime(callAt)
			if e1 == nil && e2 == nil && tCall.After(tC) {
				sec := int(tCall.Sub(tC).Seconds())
				allWaits = append(allWaits, sec)
				qWaits[qID] = append(qWaits[qID], sec)
			}
		}
		if servAt != "" && compAt != "" {
			tS, e1 := parseTime(servAt)
			tComp, e2 := parseTime(compAt)
			if e1 == nil && e2 == nil && tComp.After(tS) {
				sec := int(tComp.Sub(tS).Seconds())
				allServs = append(allServs, sec)
				qServs[qID] = append(qServs[qID], sec)
			}
		}
	}

	if len(allWaits) > 0 {
		m := percentileInt(allWaits, 50)
		p90 := percentileInt(allWaits, 90)
		summary.MedianWaitSec = &m
		summary.P90WaitSec = &p90
	}
	if len(allServs) > 0 {
		m := percentileInt(allServs, 50)
		summary.MedianServiceSec = &m
	}
	if allCalledDenom > 0 {
		rate := math.Round(float64(allNoShows)/float64(allCalledDenom)*1000) / 10.0
		summary.NoShowRate = &rate
	}

	for _, q := range queues {
		qb := qStats[q.ID]
		if len(qWaits[q.ID]) > 0 {
			m := percentileInt(qWaits[q.ID], 50)
			p90 := percentileInt(qWaits[q.ID], 90)
			qb.MedianWaitSec = &m
			qb.P90WaitSec = &p90
		}
		if len(qServs[q.ID]) > 0 {
			m := percentileInt(qServs[q.ID], 50)
			qb.MedianServiceSec = &m
		}
		if qCalledDenom[q.ID] > 0 {
			r := math.Round(float64(qb.MissedCount)/float64(qCalledDenom[q.ID])*1000) / 10.0
			qb.NoShowRate = &r
		}
		summary.ByQueue = append(summary.ByQueue, *qb)
	}

	hours := make([]string, 0, len(hourMap))
	for h := range hourMap {
		hours = append(hours, h)
	}
	sort.Strings(hours)
	for _, h := range hours {
		summary.ByHour = append(summary.ByHour, *hourMap[h])
	}
	return summary, nil
}

func (s *Service) HandoverServiceDay(user *model.User, siteID, serviceDate, note string) (*model.ServiceDay, error) {
	site, err := s.GetSiteByID(siteID)
	if err != nil {
		return nil, err
	}
	if !s.CanDispatchSite(user, site) {
		return nil, ErrForbidden
	}
	if strings.TrimSpace(serviceDate) == "" {
		serviceDate = localServiceDate(site.Timezone, s.Now())
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	now := s.Now()
	nowStr := now.Format(time.RFC3339)
	var dayID string
	err = tx.QueryRow(`SELECT id FROM service_days WHERE site_id = ? AND service_date = ?`, siteID, serviceDate).Scan(&dayID)
	if err != nil {
		dayID = uuid.NewString()
		_, err = tx.Exec(`INSERT INTO service_days(id, site_id, service_date, status, opened_at, closed_at, handover_note, handover_by, version)
			VALUES (?, ?, ?, 'closed', ?, ?, ?, ?, 1)`,
			dayID, siteID, serviceDate, nowStr, nowStr, strings.TrimSpace(note), actorName(user, "Manager"),
		)
	} else {
		_, err = tx.Exec(`UPDATE service_days SET status = 'closed', closed_at = ?, handover_note = ?, handover_by = ?, version = version + 1 WHERE id = ?`,
			nowStr, strings.TrimSpace(note), actorName(user, "Manager"), dayID)
	}
	if err != nil {
		return nil, err
	}
	_ = s.writeAuditTx(tx, siteID, "service_day", dayID, "handover", user, nil, map[string]any{
		"service_date": serviceDate, "handover_note": strings.TrimSpace(note),
	}, note, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	var day model.ServiceDay
	_ = s.db.QueryRow(`SELECT id, site_id, service_date, status, opened_at, closed_at, handover_note, handover_by, version FROM service_days WHERE id = ?`, dayID).
		Scan(&day.ID, &day.SiteID, &day.ServiceDate, &day.Status, &day.OpenedAt, &day.ClosedAt, &day.HandoverNote, &day.HandoverBy, &day.Version)
	return &day, nil
}

func (s *Service) ListAuditEvents(siteID string, limit int) ([]model.AuditEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 60
	}
	rows, err := s.db.Query(`SELECT id, site_id, entity_type, entity_id, action, actor_id, actor_name,
		before_json, after_json, reason, source, request_id, created_at
		FROM audit_events WHERE site_id = ? ORDER BY created_at DESC LIMIT ?`, siteID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.AuditEvent, 0)
	for rows.Next() {
		var a model.AuditEvent
		if err := rows.Scan(&a.ID, &a.SiteID, &a.EntityType, &a.EntityID, &a.Action, &a.ActorID,
			&a.ActorName, &a.BeforeJSON, &a.AfterJSON, &a.Reason, &a.Source, &a.RequestID, &a.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// --- Saved Views ---

func (s *Service) ListSavedViews(userID int64, siteID, tab string) ([]model.SavedView, error) {
	rows, err := s.db.Query(`SELECT id, user_id, site_id, tab, name, filter_json, created_at
		FROM saved_views WHERE user_id = ? AND site_id = ? AND tab = ? ORDER BY created_at DESC`, userID, siteID, tab)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.SavedView, 0)
	for rows.Next() {
		var v model.SavedView
		if err := rows.Scan(&v.ID, &v.UserID, &v.SiteID, &v.Tab, &v.Name, &v.FilterJSON, &v.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s *Service) CreateSavedView(userID int64, siteID, tab, name, filterJSON string) (*model.SavedView, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, ErrInvalidInput
	}
	v := model.SavedView{
		ID:         uuid.NewString(),
		UserID:     userID,
		SiteID:     siteID,
		Tab:        defaultStr(tab, "tickets"),
		Name:       name,
		FilterJSON: defaultStr(filterJSON, "{}"),
		CreatedAt:  s.Now().Format(time.RFC3339),
	}
	_, err := s.db.Exec(`INSERT INTO saved_views(id, user_id, site_id, tab, name, filter_json, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`, v.ID, v.UserID, v.SiteID, v.Tab, v.Name, v.FilterJSON, v.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &v, nil
}

func (s *Service) DeleteSavedView(userID int64, viewID string) error {
	_, err := s.db.Exec(`DELETE FROM saved_views WHERE id = ? AND user_id = ?`, viewID, userID)
	return err
}

// --- CSV Import & Export (UTF-8 BOM, Formula Injection Protected) ---

func SanitizeCSVCell(raw string) string {
	trimmed := strings.TrimLeft(raw, " \t\r\n")
	if trimmed != "" {
		switch trimmed[0] {
		case '=', '+', '-', '@':
			return "'" + raw
		}
	}
	return raw
}

func (s *Service) ExportShiftCSV(siteID, serviceDate string) ([]byte, error) {
	site, err := s.GetSiteByID(siteID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(serviceDate) == "" {
		serviceDate = localServiceDate(site.Timezone, s.Now())
	}
	tickets, _, err := s.ListTickets(TicketFilter{
		SiteID:      siteID,
		ServiceDate: serviceDate,
		Limit:       500,
	})
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF}) // UTF-8 BOM
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{
		"Service Date", "Timezone", "Ticket No", "Queue", "Priority", "Status",
		"Source", "Window", "Customer Tag", "Wait (sec)", "Service (sec)",
		"Issued At", "Called At", "Serving At", "Completed At",
	})
	for _, t := range tickets {
		_ = w.Write([]string{
			SanitizeCSVCell(t.ServiceDate),
			SanitizeCSVCell(site.Timezone),
			SanitizeCSVCell(t.TicketNo),
			SanitizeCSVCell(t.QueueName),
			SanitizeCSVCell(t.Priority),
			SanitizeCSVCell(t.Status),
			SanitizeCSVCell(t.Source),
			SanitizeCSVCell(t.CalledWindow),
			SanitizeCSVCell(t.CustomerTag),
			strconv.Itoa(t.WaitSeconds),
			strconv.Itoa(t.ServiceSeconds),
			SanitizeCSVCell(t.CreatedAt),
			SanitizeCSVCell(t.CalledAt),
			SanitizeCSVCell(t.ServingAt),
			SanitizeCSVCell(t.CompletedAt),
		})
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

func (s *Service) ExportConfigCSV(siteID string) ([]byte, error) {
	queues, err := s.ListQueues(siteID)
	if err != nil {
		return nil, err
	}
	windows, err := s.ListWindows(siteID)
	if err != nil {
		return nil, err
	}
	qPrefixByID := make(map[string]string, len(queues))
	for _, q := range queues {
		qPrefixByID[q.ID] = q.Prefix
	}
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{"kind", "code", "name", "prefix_or_zone", "stop_or_skills", "max_waiting", "priority_enabled"})
	for _, q := range queues {
		_ = w.Write([]string{
			"queue",
			SanitizeCSVCell(q.Code),
			SanitizeCSVCell(q.Name),
			SanitizeCSVCell(q.Prefix),
			SanitizeCSVCell(q.StopIssueTime),
			strconv.Itoa(q.MaxWaiting),
			strconv.FormatBool(q.PriorityEnabled),
		})
	}
	for _, win := range windows {
		prefixes := make([]string, 0, len(win.SkillQueueIDs))
		for _, qid := range win.SkillQueueIDs {
			if p, ok := qPrefixByID[qid]; ok {
				prefixes = append(prefixes, p)
			}
		}
		_ = w.Write([]string{
			"window",
			SanitizeCSVCell(win.Code),
			SanitizeCSVCell(win.Name),
			SanitizeCSVCell(win.Zone),
			SanitizeCSVCell(strings.Join(prefixes, "|")),
			"",
			"",
		})
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

// ImportConfigCSV parses and optionally commits queue & window rows from CSV.
// Expected columns: kind,code,name,prefix_or_zone,stop_or_skills,max_waiting,priority_enabled
func (s *Service) ImportConfigCSV(user *model.User, siteID string, csvContent string, dryRun bool) (*model.CSVImportResult, error) {
	site, err := s.GetSiteByID(siteID)
	if err != nil {
		return nil, err
	}
	if !s.CanManageSite(user, site) {
		return nil, ErrForbidden
	}
	cleaned := strings.TrimPrefix(csvContent, "\uFEFF")
	r := csv.NewReader(strings.NewReader(cleaned))
	r.FieldsPerRecord = -1

	existingQueues, _ := s.ListQueues(siteID)
	queueByCode := make(map[string]model.Queue)
	queueByPrefix := make(map[string]model.Queue)
	for _, q := range existingQueues {
		queueByCode[strings.ToUpper(q.Code)] = q
		queueByPrefix[strings.ToUpper(q.Prefix)] = q
	}
	existingWindows, _ := s.ListWindows(siteID)
	winByCode := make(map[string]model.Window)
	for _, w := range existingWindows {
		winByCode[strings.ToUpper(w.Code)] = w
	}

	res := &model.CSVImportResult{
		DryRun: dryRun,
		Rows:   []model.CSVImportRowResult{},
	}

	rowNum := 0
	for {
		rec, err := r.Read()
		if err == io.EOF {
			break
		}
		rowNum++
		if err != nil {
			res.ErrorCount++
			res.Rows = append(res.Rows, model.CSVImportRowResult{Row: rowNum, Action: "error", Error: err.Error()})
			continue
		}
		if rowNum == 1 && len(rec) > 0 && strings.EqualFold(strings.TrimSpace(rec[0]), "kind") {
			continue
		}
		if len(rec) < 4 {
			res.ErrorCount++
			res.TotalRows++
			res.Rows = append(res.Rows, model.CSVImportRowResult{Row: rowNum, Action: "error", Error: "need at least 4 columns: kind,code,name,prefix_or_zone"})
			continue
		}
		res.TotalRows++
		kind := strings.ToLower(strings.TrimSpace(rec[0]))
		code := strings.ToUpper(strings.TrimSpace(rec[1]))
		name := strings.TrimSpace(rec[2])
		col4 := strings.TrimSpace(rec[3])
		col5 := ""
		if len(rec) > 4 {
			col5 = strings.TrimSpace(rec[4])
		}
		col6 := ""
		if len(rec) > 5 {
			col6 = strings.TrimSpace(rec[5])
		}
		col7 := ""
		if len(rec) > 6 {
			col7 = strings.TrimSpace(rec[6])
		}

		if code == "" || name == "" {
			res.ErrorCount++
			res.Rows = append(res.Rows, model.CSVImportRowResult{Row: rowNum, Kind: kind, Code: code, Name: name, Action: "error", Error: "code and name are required"})
			continue
		}

		switch kind {
		case "queue":
			prefix := strings.ToUpper(col4)
			if prefix == "" || len(prefix) > 4 {
				res.ErrorCount++
				res.Rows = append(res.Rows, model.CSVImportRowResult{Row: rowNum, Kind: kind, Code: code, Name: name, Action: "error", Error: "prefix must be 1-4 chars"})
				continue
			}
			maxW, _ := strconv.Atoi(col6)
			if maxW <= 0 {
				maxW = 100
			}
			prio := true
			if strings.EqualFold(col7, "false") || col7 == "0" {
				prio = false
			}
			if existQ, ok := queueByCode[code]; ok {
				res.UpdateCount++
				if !dryRun {
					_, _ = s.UpdateQueue(user, existQ.ID, QueueInput{
						Name:            name,
						StopIssueTime:   defaultStr(col5, existQ.StopIssueTime),
						MaxWaiting:      maxW,
						PriorityEnabled: &prio,
					})
				}
				res.Rows = append(res.Rows, model.CSVImportRowResult{Row: rowNum, Kind: kind, Code: code, Name: name, Action: "update"})
			} else if _, dupPrefix := queueByPrefix[prefix]; dupPrefix {
				res.SkipCount++
				res.Rows = append(res.Rows, model.CSVImportRowResult{Row: rowNum, Kind: kind, Code: code, Name: name, Action: "duplicate", Error: "prefix already used"})
			} else {
				res.InsertCount++
				if !dryRun {
					if created, err := s.CreateQueue(user, siteID, QueueInput{
						Code:            code,
						Name:            name,
						Prefix:          prefix,
						StopIssueTime:   defaultStr(col5, "17:30"),
						MaxWaiting:      maxW,
						PriorityEnabled: &prio,
					}); err == nil {
						queueByCode[code] = *created
						queueByPrefix[prefix] = *created
					}
				}
				res.Rows = append(res.Rows, model.CSVImportRowResult{Row: rowNum, Kind: kind, Code: code, Name: name, Action: "insert"})
			}
		case "window":
			zone := defaultStr(col4, "大厅主区")
			skillIDs := make([]string, 0)
			if col5 != "" {
				for _, p := range strings.Split(col5, "|") {
					p = strings.ToUpper(strings.TrimSpace(p))
					if q, ok := queueByPrefix[p]; ok {
						skillIDs = append(skillIDs, q.ID)
					}
				}
			}
			if existW, ok := winByCode[code]; ok {
				res.UpdateCount++
				if !dryRun {
					_, _ = s.UpdateWindow(user, existW.ID, WindowInput{
						Name:          name,
						Zone:          zone,
						SkillQueueIDs: skillIDs,
					})
				}
				res.Rows = append(res.Rows, model.CSVImportRowResult{Row: rowNum, Kind: kind, Code: code, Name: name, Action: "update"})
			} else {
				res.InsertCount++
				if !dryRun {
					if created, err := s.CreateWindow(user, siteID, WindowInput{
						Code:          code,
						Name:          name,
						Zone:          zone,
						SkillQueueIDs: skillIDs,
						Status:        "open",
					}); err == nil {
						winByCode[code] = *created
					}
				}
				res.Rows = append(res.Rows, model.CSVImportRowResult{Row: rowNum, Kind: kind, Code: code, Name: name, Action: "insert"})
			}
		default:
			res.ErrorCount++
			res.Rows = append(res.Rows, model.CSVImportRowResult{Row: rowNum, Kind: kind, Code: code, Name: name, Action: "error", Error: "kind must be queue or window"})
		}
	}

	return res, nil
}
