package service

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/dootask/vuln/internal/model"
	"github.com/dootask/vuln/internal/parser"
	"github.com/google/uuid"
)

func (s *Service) GetDashboard(user *model.User) (*model.DashboardSummary, error) {
	m, err := s.GetMetrics(user)
	if err != nil {
		return nil, err
	}
	systems, _ := s.ListSystems(user)
	scans, _ := s.ListScanRuns(user, 100)
	plans, _ := s.ListRemediationPlans(user)
	exceptions, _ := s.ListExceptions(user, "pending")

	activePlans := 0
	for _, p := range plans {
		if p.Status == "active" {
			activePlans++
		}
	}

	return &model.DashboardSummary{
		AsOf:               m.AsOf,
		Timezone:           m.Timezone,
		TotalActive:        m.UnresolvedCount,
		NewCount:           m.ByStatus["new"],
		TriagedCount:       m.ByStatus["triaged"],
		RemediatingCount:   m.ByStatus["assigned"] + m.ByStatus["remediating"],
		PendingRetestCount: m.ByStatus["pending_retest"],
		ResolvedCount:      m.ByStatus["resolved"],
		ReopenedCount:      m.ByStatus["reopened"],
		AcceptedRiskCount:  m.AcceptedRiskCount,
		FalsePositiveCount: m.FalsePositiveCount,
		OverdueCount:       m.OverdueCount,
		ExpiringSoonCount:  m.ExpiringExceptions14d,
		ByPriority:         m.ByPriority,
		SystemCount:        len(systems),
		ScanRunCount:       len(scans),
		ActivePlanCount:    activePlans,
		PendingExceptions:  len(exceptions),
		MTTRHours:          m.MTTRHours,
		OnTimeRatePct:      m.OnTimeRatePct,
	}, nil
}

// GetMetrics computes governance metrics strictly respecting:
// - System-scoped authorization (zero leakage of unauthorized hosts/systems)
// - MTTR only over verified resolved cycles (accepted_risk & false_positive NEVER enter numerator/denominator)
// - On-time rate strictly evaluated against original_sla_due (approved extensions do not inflate original SLA on-time rate)
func (s *Service) GetMetrics(user *model.User) (*model.VulnMetrics, error) {
	_, _ = s.SweepExpiredExceptions()
	all, allowedIDs := s.AuthorizedSystemIDs(user)

	nowISO := s.NowISO()
	today := s.TodayInTZ(s.cfg.Timezone)
	loc, err := time.LoadLocation(s.cfg.Timezone)
	if err != nil {
		loc = time.FixedZone("CST", 8*3600)
	}
	in14Days := s.Now().In(loc).AddDate(0, 0, 14).Format("2006-01-02")

	m := &model.VulnMetrics{
		AsOf:          nowISO,
		Timezone:      s.cfg.Timezone,
		ScopeNote:     "Scoped strictly to systems authorized for current identity",
		MTTRCaliber:   "Verified resolved cycles only; accepted_risk and false_positive excluded from numerator and denominator",
		OnTimeCaliber: "Resolved within original frozen SLA deadline / cycles due on or before as_of or already resolved (extensions preserved separately)",
		ByPriority: map[string]int{
			"critical": 0, "high": 0, "medium": 0, "low": 0, "unknown": 0,
		},
		ByStatus: map[string]int{
			"new": 0, "triaged": 0, "assigned": 0, "remediating": 0, "pending_retest": 0,
			"resolved": 0, "reopened": 0, "false_positive_pending": 0, "false_positive": 0,
			"exception_pending": 0, "accepted_risk": 0,
		},
		BySystem: []model.SystemMetricBucket{},
	}

	if !all && len(allowedIDs) == 0 {
		return m, nil
	}

	// Build system buckets
	sysFilter := ""
	sysArgs := []any{model.DefaultWorkspaceID}
	if !all {
		ph := strings.TrimRight(strings.Repeat("?,", len(allowedIDs)), ",")
		sysFilter = ` AND id IN (` + ph + `)`
		for _, id := range allowedIDs {
			sysArgs = append(sysArgs, id)
		}
	}

	bucketMap := map[string]*model.SystemMetricBucket{}
	sRows, err := s.db.Query(
		`SELECT id, code, name, criticality FROM systems WHERE workspace_id = ? AND status = 'active'`+sysFilter+` ORDER BY code ASC`,
		sysArgs...,
	)
	if err != nil {
		return nil, err
	}
	for sRows.Next() {
		var b model.SystemMetricBucket
		if sRows.Scan(&b.SystemID, &b.SystemCode, &b.SystemName, &b.Criticality) == nil {
			m.BySystem = append(m.BySystem, b)
			bucketMap[b.SystemID] = &m.BySystem[len(m.BySystem)-1]
		}
	}
	sRows.Close()

	// Scan instances within scope
	instFilter := ""
	instArgs := []any{model.DefaultWorkspaceID}
	if !all {
		ph := strings.TrimRight(strings.Repeat("?,", len(allowedIDs)), ",")
		instFilter = ` AND system_id IN (` + ph + `)`
		for _, id := range allowedIDs {
			instArgs = append(instArgs, id)
		}
	}

	iRows, err := s.db.Query(
		`SELECT id, system_id, status, priority, sla_due, original_sla_due, cycle_no FROM instances WHERE workspace_id = ? AND status != 'merged'`+instFilter,
		instArgs...,
	)
	if err != nil {
		return nil, err
	}
	for iRows.Next() {
		var id, sysID, st, prio, slaDue, origSLA string
		var cycleNo int
		if iRows.Scan(&id, &sysID, &st, &prio, &slaDue, &origSLA, &cycleNo) != nil {
			continue
		}
		m.ByStatus[st]++
		b := bucketMap[sysID]

		if isActiveStatus(st) {
			m.UnresolvedCount++
			m.ByPriority[prio]++
			if st == "new" {
				m.NewCount++
			}
			overdue, _ := s.computeOverdue(st, slaDue)
			if overdue {
				m.OverdueCount++
				if b != nil {
					b.OverdueCount++
				}
			}
			if b != nil {
				b.ActiveCount++
			}
		} else if st == "resolved" {
			if b != nil {
				b.ResolvedCount++
			}
		} else if st == "accepted_risk" {
			m.AcceptedRiskCount++
			if b != nil {
				b.AcceptedRiskCount++
			}
		} else if st == "false_positive" {
			m.FalsePositiveCount++
			if b != nil {
				b.FalsePositiveCount++
			}
		}

		if cycleNo > 1 {
			m.RecurrenceCount++
			if b != nil {
				b.RecurrenceCount++
			}
		}
	}
	iRows.Close()

	// MTTR & Original-SLA On-Time Rate strictly over instance_cycles
	cycQuery := `SELECT c.outcome, c.duration_sec, c.original_sla_due, c.resolved_at
	             FROM instance_cycles c JOIN instances i ON i.id = c.instance_id
	             WHERE c.workspace_id = ? AND i.status != 'merged'`
	cycArgs := []any{model.DefaultWorkspaceID}
	if !all {
		ph := strings.TrimRight(strings.Repeat("?,", len(allowedIDs)), ",")
		cycQuery += ` AND i.system_id IN (` + ph + `)`
		for _, id := range allowedIDs {
			cycArgs = append(cycArgs, id)
		}
	}

	cRows, err := s.db.Query(cycQuery, cycArgs...)
	if err == nil {
		var totalDurSec int64
		for cRows.Next() {
			var outcome, origSLA, resolvedAt string
			var durSec int64
			if cRows.Scan(&outcome, &durSec, &origSLA, &resolvedAt) != nil {
				continue
			}
			// Accepted risk and false positive NEVER enter MTTR or on-time denominator/numerator
			if outcome == "accepted_risk" || outcome == "false_positive" || outcome == "merged" {
				continue
			}
			if outcome == "resolved" {
				m.ResolvedCyclesCount++
				totalDurSec += durSec
				if origSLA != "" {
					m.OriginalDueTotalCount++
					resolvedDate := ""
					if tRes, err := time.Parse(time.RFC3339, resolvedAt); err == nil {
						resolvedDate = tRes.In(loc).Format("2006-01-02")
					} else if len(resolvedAt) >= 10 {
						resolvedDate = resolvedAt[:10]
					}
					if resolvedDate != "" && resolvedDate <= origSLA[:min(10, len(origSLA))] {
						m.OnTimeResolvedCount++
					}
				}
			} else if outcome == "open" && origSLA != "" && origSLA[:min(10, len(origSLA))] < today {
				// Past original SLA baseline (even if extended!) counts in denominator as missed original SLA
				m.OriginalDueTotalCount++
			}
		}
		cRows.Close()

		if m.ResolvedCyclesCount > 0 {
			hrs := float64(totalDurSec) / 3600.0 / float64(m.ResolvedCyclesCount)
			m.MTTRHours = math.Round(hrs*10) / 10
		}
		if m.OriginalDueTotalCount > 0 {
			pct := float64(m.OnTimeResolvedCount) * 100.0 / float64(m.OriginalDueTotalCount)
			m.OnTimeRatePct = math.Round(pct*10) / 10
		}
	}

	// Expiring accepted_risk exceptions within 14 days
	expQ := `SELECT COUNT(*) FROM exceptions e JOIN instances i ON i.id = e.instance_id
	         WHERE e.workspace_id = ? AND e.type = 'accepted_risk' AND e.status = 'approved'
	           AND e.expires_at != '' AND substr(e.expires_at,1,10) >= ? AND substr(e.expires_at,1,10) <= ?`
	expArgs := []any{model.DefaultWorkspaceID, today, in14Days}
	if !all {
		ph := strings.TrimRight(strings.Repeat("?,", len(allowedIDs)), ",")
		expQ += ` AND i.system_id IN (` + ph + `)`
		for _, id := range allowedIDs {
			expArgs = append(expArgs, id)
		}
	}
	_ = s.db.QueryRow(expQ, expArgs...).Scan(&m.ExpiringExceptions14d)

	return m, nil
}

// --- Desensitized CSV Export (C4 + VU-02 formula & secret safe) ---

type CreateExportInput struct {
	Kind     string         `json:"kind"` // instances_csv
	SystemID string         `json:"system_id"`
	Status   string         `json:"status"`
	Priority string         `json:"priority"`
	Overdue  string         `json:"overdue"`
}

func (s *Service) CreateExport(user *model.User, in CreateExportInput, reqID string) (*model.ExportRun, error) {
	if user == nil || !user.Permissions.CanExport {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to export vulnerability reports")
	}
	kind := strings.TrimSpace(in.Kind)
	if kind == "" {
		kind = "instances_csv"
	}
	items, _, err := s.ListInstances(user, InstanceFilter{
		SystemID: in.SystemID,
		Status:   in.Status,
		Priority: in.Priority,
		Overdue:  in.Overdue,
		Limit:    100,
	})
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	// UTF-8 BOM for clean spreadsheet compatibility
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{
		"instance_code", "system_code", "system_name", "rule_key", "title", "cve", "cwe",
		"cvss_score", "priority", "status", "cycle_no", "original_sla_due", "effective_sla_due",
		"is_overdue", "locator_redacted", "owner_name", "first_seen", "last_seen", "resolved_at",
	})
	for _, it := range items {
		_ = w.Write([]string{
			parser.SanitizeCSVCell(it.InstanceCode),
			parser.SanitizeCSVCell(it.SystemCode),
			parser.SanitizeCSVCell(it.SystemName),
			parser.SanitizeCSVCell(it.RuleKey),
			parser.SanitizeCSVCell(it.Title),
			parser.SanitizeCSVCell(it.CVE),
			parser.SanitizeCSVCell(it.CWE),
			parser.SanitizeCSVCell(it.CVSSScoreText),
			parser.SanitizeCSVCell(it.Priority),
			parser.SanitizeCSVCell(it.Status),
			fmt.Sprintf("%d", it.CycleNo),
			parser.SanitizeCSVCell(it.OriginalSLADue),
			parser.SanitizeCSVCell(it.SLADue),
			fmt.Sprintf("%t", it.IsOverdue),
			parser.SanitizeCSVCell(it.LocatorRedacted),
			parser.SanitizeCSVCell(it.OwnerName),
			parser.SanitizeCSVCell(it.FirstSeen),
			parser.SanitizeCSVCell(it.LastSeen),
			parser.SanitizeCSVCell(it.ResolvedAt),
		})
	}
	w.Flush()

	expID := uuid.NewString()
	filePath := filepath.Join(s.cfg.DataDir, "exports", expID+".csv")
	if err := os.WriteFile(filePath, buf.Bytes(), 0o600); err != nil {
		return nil, err
	}

	now := s.Now()
	nowISO := now.Format(time.RFC3339)
	expiresAt := now.Add(24 * time.Hour).Format(time.RFC3339)
	filterSnap, _ := json.Marshal(in)

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO export_runs(id, workspace_id, domain_id, kind, filter_snapshot, timezone, row_count, status, file_path, expires_at, created_by, created_by_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?)`,
		expID, model.DefaultWorkspaceID, model.DefaultDomainID, kind, string(filterSnap),
		s.cfg.Timezone, len(items), filePath, expiresAt, user.ID, user.Nickname, nowISO,
	)
	if err != nil {
		return nil, err
	}
	_ = s.recordAuditTx(tx, user, "export", expID, "create", nil,
		map[string]any{"kind": kind, "row_count": len(items), "timezone": s.cfg.Timezone}, "desensitized export generated", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &model.ExportRun{
		ID: expID, Kind: kind, FilterSnapshot: string(filterSnap), Timezone: s.cfg.Timezone,
		RowCount: len(items), Status: "completed", FilePath: filePath, ExpiresAt: expiresAt,
		CreatedBy: user.ID, CreatedByName: user.Nickname, CreatedAt: nowISO,
	}, nil
}

func (s *Service) DownloadExport(user *model.User, exportID string) ([]byte, string, error) {
	if user == nil || !user.Permissions.CanExport {
		return nil, "", model.NewError(403, "forbidden", "insufficient permissions to download exports")
	}
	var filePath, status string
	var createdBy int64
	err := s.db.QueryRow(
		`SELECT file_path, status, created_by FROM export_runs WHERE id = ? AND workspace_id = ?`,
		exportID, model.DefaultWorkspaceID,
	).Scan(&filePath, &status, &createdBy)
	if err != nil {
		return nil, "", model.NewError(404, "not_found", "export not found")
	}
	if createdBy != user.ID && !user.Permissions.CanReadAllSystems {
		return nil, "", model.NewError(404, "not_found", "export not found")
	}
	if status != "completed" {
		return nil, "", model.NewError(410, "export_expired", "export file has expired")
	}
	data, err := os.ReadFile(filePath)
	if err != nil {
		return nil, "", model.NewError(404, "file_missing", "export file unavailable")
	}
	return data, "vuln-report-" + exportID[:8] + ".csv", nil
}

func (s *Service) ListAuditEvents(user *model.User, limit int) ([]model.AuditEvent, error) {
	if user == nil || !user.Permissions.CanViewAudit {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to view audit events")
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.db.Query(
		`SELECT id, entity_type, entity_id, action, actor_id, actor_name, actor_role, before_json, after_json, reason, source, request_id, created_at
		 FROM audit_events WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?`,
		model.DefaultWorkspaceID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.AuditEvent{}
	for rows.Next() {
		var ev model.AuditEvent
		if err := rows.Scan(&ev.ID, &ev.EntityType, &ev.EntityID, &ev.Action, &ev.ActorID, &ev.ActorName,
			&ev.ActorRole, &ev.BeforeJSON, &ev.AfterJSON, &ev.Reason, &ev.Source, &ev.RequestID, &ev.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, ev)
	}
	return out, nil
}

func IsAPIError(err error) (*model.APIError, bool) {
	var ae *model.APIError
	if errors.As(err, &ae) {
		return ae, true
	}
	return nil, false
}
