package service

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/dootask/vuln/internal/model"
	"github.com/dootask/vuln/internal/parser"
	"github.com/google/uuid"
)

type PreviewImportInput struct {
	Format          string `json:"format"` // csv, json, sarif
	Source          string `json:"source"`
	SystemID        string `json:"system_id"`
	SystemCode      string `json:"system_code"`
	ExternalRunKey  string `json:"external_run_key"`
	ScopeManifest   string `json:"scope_manifest"`
	IsCompleteScope bool   `json:"is_complete_scope"`
	CoverageProof   string `json:"coverage_proof"`
	FileID          string `json:"file_id"`
	Content         string `json:"content"`
}

type CommitScanInput struct {
	ImportID        string `json:"import_id"`
	ExternalRunKey  string `json:"external_run_key"`
	ScopeManifest   string `json:"scope_manifest"`
	IsCompleteScope *bool  `json:"is_complete_scope,omitempty"`
	CoverageProof   string `json:"coverage_proof"`
}

func (s *Service) PreviewScanImport(user *model.User, in PreviewImportInput, reqID string) (*model.ImportRun, error) {
	if user == nil {
		return nil, model.NewError(401, "unauthorized", "authentication required")
	}
	// D-tier preview allowed for security_admin, security_ops, system_owner
	if !user.Permissions.CanImportScans && user.Role != "system_owner" {
		return nil, model.NewError(403, "forbidden", "insufficient permissions to preview scan imports")
	}

	var payload []byte
	if strings.TrimSpace(in.FileID) != "" {
		_, data, err := s.DownloadFile(user, in.FileID)
		if err != nil {
			return nil, err
		}
		payload = data
	} else {
		payload = []byte(in.Content)
	}

	defaultSysCode := strings.TrimSpace(in.SystemCode)
	systemID := strings.TrimSpace(in.SystemID)
	if systemID != "" {
		var code string
		err := s.db.QueryRow(`SELECT code FROM systems WHERE id = ? AND workspace_id = ?`, systemID, model.DefaultWorkspaceID).Scan(&code)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, model.NewError(404, "not_found", "system not found")
		}
		if err != nil {
			return nil, err
		}
		if !s.CanAccessSystem(user, systemID) {
			return nil, model.NewError(404, "not_found", "system not found")
		}
		if defaultSysCode == "" {
			defaultSysCode = code
		}
	} else if defaultSysCode != "" {
		var sid string
		if err := s.db.QueryRow(`SELECT id FROM systems WHERE code = ? AND workspace_id = ?`, defaultSysCode, model.DefaultWorkspaceID).Scan(&sid); err == nil {
			if !s.CanAccessSystem(user, sid) {
				return nil, model.NewError(404, "not_found", "system not found")
			}
			systemID = sid
		}
	}

	source := strings.TrimSpace(in.Source)
	if source == "" {
		source = "manual-" + strings.ToLower(strings.TrimSpace(in.Format))
	}

	parsed, err := parser.ParseScanPayload(in.Format, source, defaultSysCode, payload, s.cfg.MaxImportBytes, s.cfg.MaxImportRows)
	if err != nil {
		return nil, err
	}

	// Validate system existence & scope authorization per row
	sysCache := map[string]string{}
	sysRows, _ := s.db.Query(`SELECT id, code FROM systems WHERE workspace_id = ?`, model.DefaultWorkspaceID)
	if sysRows != nil {
		for sysRows.Next() {
			var sid, code string
			if sysRows.Scan(&sid, &code) == nil {
				sysCache[strings.ToUpper(code)] = sid
			}
		}
		sysRows.Close()
	}

	validCount := 0
	errCount := 0
	for i := range parsed.Rows {
		r := &parsed.Rows[i]
		if !r.Valid {
			errCount++
			continue
		}
		sid, ok := sysCache[strings.ToUpper(r.SystemCode)]
		if !ok {
			r.Valid = false
			r.Error = "unknown system_code: " + r.SystemCode
			errCount++
			continue
		}
		if !s.CanAccessSystem(user, sid) {
			r.Valid = false
			r.Error = "unauthorized system scope: " + r.SystemCode
			errCount++
			continue
		}
		validCount++
	}
	parsed.ValidRows = validCount
	parsed.ErrorRows = errCount

	extRunKey := strings.TrimSpace(in.ExternalRunKey)
	if extRunKey == "" {
		extRunKey = fmt.Sprintf("RUN-%s-%s", s.Now().Format("20060102-150405"), uuid.NewString()[:6])
	}
	cleanScope, _, _ := parser.RedactSensitive(in.ScopeManifest)
	cleanProof, _, _ := parser.RedactSensitive(in.CoverageProof)
	warnJSON, _ := json.Marshal(parsed.Warnings)
	now := s.NowISO()
	impID := uuid.NewString()

	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO import_runs(
			id, workspace_id, domain_id, kind, format, source, system_id, external_run_key,
			scope_manifest, is_complete_scope, coverage_proof, file_id, status,
			total_rows, valid_rows, error_rows, redacted_count, remote_url_blocked, warnings_json,
			created_by, row_version, created_at, updated_at
		) VALUES (?, ?, ?, 'scan_import', ?, ?, ?, ?, ?, ?, ?, ?, 'previewed', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
		impID, model.DefaultWorkspaceID, model.DefaultDomainID,
		strings.ToLower(strings.TrimSpace(in.Format)), source, systemID, extRunKey,
		cleanScope, boolToInt(in.IsCompleteScope), cleanProof, in.FileID,
		parsed.TotalRows, parsed.ValidRows, parsed.ErrorRows, parsed.RedactedCount, parsed.RemoteURLBlocked, string(warnJSON),
		user.ID, now, now,
	)
	if err != nil {
		return nil, err
	}

	for _, r := range parsed.Rows {
		rowJSON, _ := json.Marshal(r)
		_, err = tx.Exec(
			`INSERT INTO import_rows(id, import_id, row_no, valid, error_text, payload_json) VALUES (?, ?, ?, ?, ?, ?)`,
			uuid.NewString(), impID, r.RowNo, boolToInt(r.Valid), r.Error, string(rowJSON),
		)
		if err != nil {
			return nil, err
		}
	}

	_ = s.recordAuditTx(tx, user, "import_run", impID, "preview", nil, map[string]any{
		"format": in.Format, "source": source, "total_rows": parsed.TotalRows,
		"valid_rows": parsed.ValidRows, "error_rows": parsed.ErrorRows,
		"redacted_count": parsed.RedactedCount, "remote_url_blocked": parsed.RemoteURLBlocked,
	}, "scan import previewed", reqID)

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	previewLimit := len(parsed.Rows)
	if previewLimit > 100 {
		previewLimit = 100
	}
	return &model.ImportRun{
		ID: impID, Kind: "scan_import", Format: strings.ToLower(strings.TrimSpace(in.Format)),
		Source: source, SystemID: systemID, ExternalRunKey: extRunKey,
		ScopeManifest: cleanScope, IsCompleteScope: in.IsCompleteScope, CoverageProof: cleanProof,
		FileID: in.FileID, Status: "previewed", TotalRows: parsed.TotalRows, ValidRows: parsed.ValidRows,
		ErrorRows: parsed.ErrorRows, RedactedCount: parsed.RedactedCount, RemoteURLBlocked: parsed.RemoteURLBlocked,
		Warnings: parsed.Warnings, PreviewRows: parsed.Rows[:previewLimit],
		CreatedBy: user.ID, CreatedAt: now, UpdatedAt: now,
	}, nil
}

func (s *Service) GetImportRun(user *model.User, importID string) (*model.ImportRun, error) {
	if user == nil {
		return nil, model.NewError(401, "unauthorized", "authentication required")
	}
	var ir model.ImportRun
	var isComplete int
	var warnJSON string
	err := s.db.QueryRow(
		`SELECT id, kind, format, source, system_id, external_run_key, scope_manifest, is_complete_scope, coverage_proof,
		        file_id, status, total_rows, valid_rows, error_rows, redacted_count, remote_url_blocked, warnings_json,
		        scan_run_id, created_by, created_at, updated_at
		 FROM import_runs WHERE id = ? AND workspace_id = ?`,
		importID, model.DefaultWorkspaceID,
	).Scan(
		&ir.ID, &ir.Kind, &ir.Format, &ir.Source, &ir.SystemID, &ir.ExternalRunKey,
		&ir.ScopeManifest, &isComplete, &ir.CoverageProof, &ir.FileID, &ir.Status,
		&ir.TotalRows, &ir.ValidRows, &ir.ErrorRows, &ir.RedactedCount, &ir.RemoteURLBlocked,
		&warnJSON, &ir.ScanRunID, &ir.CreatedBy, &ir.CreatedAt, &ir.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, model.NewError(404, "not_found", "import run not found")
	}
	if err != nil {
		return nil, err
	}
	if ir.SystemID != "" && !s.CanAccessSystem(user, ir.SystemID) {
		return nil, model.NewError(404, "not_found", "import run not found")
	}
	ir.IsCompleteScope = isComplete == 1
	_ = json.Unmarshal([]byte(warnJSON), &ir.Warnings)
	if ir.Warnings == nil {
		ir.Warnings = []string{}
	}

	rows, err := s.db.Query(`SELECT payload_json FROM import_rows WHERE import_id = ? ORDER BY row_no ASC LIMIT 200`, importID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var pj string
			if rows.Scan(&pj) == nil {
				var pr model.ImportPreviewRow
				if json.Unmarshal([]byte(pj), &pr) == nil {
					ir.PreviewRows = append(ir.PreviewRows, pr)
				}
			}
		}
	}
	return &ir, nil
}

// CommitScanImport commits a previewed import run atomically into scan_runs, asset_refs,
// vulnerability_defs, observations, and deduplicated instances.
// - Duplicate (source, external_run_key) returns existing ScanRun without creating duplicate observations.
// - Partial scans (is_complete_scope=false) NEVER alter status of unobserved active instances.
// - Complete scans (is_complete_scope=true with coverage_proof) set last_retest_suggestion on unobserved active instances,
//   never auto-closing them to resolved.
// - Re-observing a previously resolved instance transitions it to reopened, increments cycle_no,
//   preserves first_seen and historical instance_cycles.
func (s *Service) CommitScanImport(user *model.User, in CommitScanInput, reqID string) (*model.ScanRun, error) {
	if user == nil || !user.Permissions.CanImportScans {
		return nil, model.NewError(403, "forbidden", "only authorized security personnel can commit scan runs")
	}
	if strings.TrimSpace(in.ImportID) == "" {
		return nil, model.NewError(422, "missing_import_id", "import_id is required")
	}

	var scanID string
	var commitErr error
	func() {
		s.mu.Lock()
		defer s.mu.Unlock()

		tx, err := s.db.Begin()
		if err != nil {
			commitErr = err
			return
		}
		defer tx.Rollback()

		var ir model.ImportRun
		var isComplete int
		err = tx.QueryRow(
			`SELECT id, format, source, system_id, external_run_key, scope_manifest, is_complete_scope, coverage_proof,
			        file_id, status, total_rows, valid_rows, error_rows, redacted_count, remote_url_blocked, scan_run_id
			 FROM import_runs WHERE id = ? AND workspace_id = ?`,
			in.ImportID, model.DefaultWorkspaceID,
		).Scan(
			&ir.ID, &ir.Format, &ir.Source, &ir.SystemID, &ir.ExternalRunKey, &ir.ScopeManifest,
			&isComplete, &ir.CoverageProof, &ir.FileID, &ir.Status, &ir.TotalRows, &ir.ValidRows,
			&ir.ErrorRows, &ir.RedactedCount, &ir.RemoteURLBlocked, &ir.ScanRunID,
		)
		if errors.Is(err, sql.ErrNoRows) {
			commitErr = model.NewError(404, "not_found", "import run not found")
			return
		}
		if err != nil {
			commitErr = err
			return
		}
		ir.IsCompleteScope = isComplete == 1
		if strings.TrimSpace(in.ExternalRunKey) != "" {
			ir.ExternalRunKey = strings.TrimSpace(in.ExternalRunKey)
		}
		if strings.TrimSpace(in.ScopeManifest) != "" {
			ir.ScopeManifest, _, _ = parser.RedactSensitive(in.ScopeManifest)
		}
		if in.IsCompleteScope != nil {
			ir.IsCompleteScope = *in.IsCompleteScope
		}
		if strings.TrimSpace(in.CoverageProof) != "" {
			ir.CoverageProof, _, _ = parser.RedactSensitive(in.CoverageProof)
		}

		// Idempotent duplicate scan check by (workspace_id, domain_id, source, external_run_key)
		var existingScanID string
		err = tx.QueryRow(
			`SELECT id FROM scan_runs WHERE workspace_id = ? AND domain_id = ? AND source = ? AND external_run_key = ?`,
			model.DefaultWorkspaceID, model.DefaultDomainID, ir.Source, ir.ExternalRunKey,
		).Scan(&existingScanID)
		if err == nil && existingScanID != "" {
			if ir.Status != "committed" {
				_, _ = tx.Exec(`UPDATE import_runs SET status = 'committed', scan_run_id = ?, updated_at = ? WHERE id = ?`, existingScanID, s.NowISO(), ir.ID)
				_ = tx.Commit()
			}
			scanID = existingScanID
			return
		}

		rowCursor, err := tx.Query(`SELECT payload_json FROM import_rows WHERE import_id = ? AND valid = 1 ORDER BY row_no ASC`, ir.ID)
		if err != nil {
			commitErr = err
			return
		}
		var validRows []model.ImportPreviewRow
		for rowCursor.Next() {
			var pj string
			if rowCursor.Scan(&pj) == nil {
				var pr model.ImportPreviewRow
				if json.Unmarshal([]byte(pj), &pr) == nil {
					validRows = append(validRows, pr)
				}
			}
		}
		rowCursor.Close()

		if len(validRows) == 0 && !ir.IsCompleteScope {
			commitErr = model.NewError(422, "no_valid_rows", "no valid finding rows to commit")
			return
		}

		sysMap := map[string]struct {
			id          string
			code        string
			criticality string
			ownerID     int64
			ownerName   string
		}{}
		sRows, err := tx.Query(`SELECT id, code, criticality, owner_id, owner_name FROM systems WHERE workspace_id = ?`, model.DefaultWorkspaceID)
		if err != nil {
			commitErr = err
			return
		}
		for sRows.Next() {
			var id, code, crit, ownerName string
			var ownerID int64
			if sRows.Scan(&id, &code, &crit, &ownerID, &ownerName) == nil {
				sysMap[strings.ToUpper(code)] = struct {
					id          string
					code        string
					criticality string
					ownerID     int64
					ownerName   string
				}{id, code, crit, ownerID, ownerName}
			}
		}
		sRows.Close()

		scanSystemID := ir.SystemID
		if scanSystemID == "" && len(validRows) > 0 {
			if sm, ok := sysMap[strings.ToUpper(validRows[0].SystemCode)]; ok {
				scanSystemID = sm.id
			}
		}

		now := s.NowISO()
		scanID = uuid.NewString()
		_, err = tx.Exec(
			`INSERT INTO scan_runs(
				id, workspace_id, domain_id, source, format, external_run_key, file_id, system_id,
				started_at, completed_at, scope_manifest, is_complete_scope, coverage_proof, status,
				total_rows, imported_rows, error_rows, redacted_count, remote_url_blocked,
				created_by, created_by_name, row_version, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, 0, ?, ?, ?, ?, ?, 1, ?, ?)`,
			scanID, model.DefaultWorkspaceID, model.DefaultDomainID, ir.Source, ir.Format, ir.ExternalRunKey,
			ir.FileID, scanSystemID, now, now, ir.ScopeManifest, boolToInt(ir.IsCompleteScope), ir.CoverageProof,
			ir.TotalRows, ir.ErrorRows, ir.RedactedCount, ir.RemoteURLBlocked,
			user.ID, user.Nickname, now, now,
		)
		if err != nil {
			commitErr = err
			return
		}

		seenInstanceIDs := make(map[string]struct{})
		touchedSystems := make(map[string]struct{})
		if scanSystemID != "" {
			touchedSystems[scanSystemID] = struct{}{}
		}

		importedCount := 0
		mergedCount := 0
		newInstCount := 0
		reopenedCount := 0

		for _, r := range validRows {
			sm, ok := sysMap[strings.ToUpper(r.SystemCode)]
			if !ok {
				continue
			}
			if !s.canAccessSystemQ(tx, user, sm.id) {
				commitErr = model.NewError(403, "forbidden", "row references unauthorized system: "+r.SystemCode)
				return
			}
			touchedSystems[sm.id] = struct{}{}

			assetSource := "asset_key"
			var assetID string
			err := tx.QueryRow(
				`SELECT id FROM asset_refs WHERE workspace_id = ? AND domain_id = ? AND source = ? AND external_key = ?`,
				model.DefaultWorkspaceID, model.DefaultDomainID, assetSource, r.AssetExternalKey,
			).Scan(&assetID)
			if errors.Is(err, sql.ErrNoRows) {
				assetID = uuid.NewString()
				_, err = tx.Exec(
					`INSERT INTO asset_refs(id, workspace_id, domain_id, system_id, source, external_key, locator_redacted, component_name, environment, row_version, created_at, updated_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'production', 1, ?, ?)`,
					assetID, model.DefaultWorkspaceID, model.DefaultDomainID, sm.id, assetSource, r.AssetExternalKey, r.LocatorRedacted, r.ComponentLocation, now, now,
				)
				if err != nil {
					commitErr = err
					return
				}
			} else if err != nil {
				commitErr = err
				return
			}

			var defID string
			err = tx.QueryRow(
				`SELECT id FROM vulnerability_defs WHERE workspace_id = ? AND domain_id = ? AND namespace = ? AND rule_key = ?`,
				model.DefaultWorkspaceID, model.DefaultDomainID, r.RuleNamespace, r.RuleKey,
			).Scan(&defID)
			if errors.Is(err, sql.ErrNoRows) {
				defID = uuid.NewString()
				patchAvail := "unknown"
				if r.FixedVersion != "" {
					patchAvail = "yes"
				}
				_, err = tx.Exec(
					`INSERT INTO vulnerability_defs(id, workspace_id, domain_id, namespace, rule_key, title, description, cve, cwe, cvss_version, cvss_vector, cvss_score_scaled, kev_flag, kev_source_date, advisory_summary, patch_available, row_version, created_at, updated_at)
					 VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 0, '', '', ?, 1, ?, ?)`,
					defID, model.DefaultWorkspaceID, model.DefaultDomainID, r.RuleNamespace, r.RuleKey, r.Title,
					r.CVE, r.CWE, r.CVSSVersion, r.CVSSVector, r.CVSSScoreScaled, patchAvail, now, now,
				)
				if err != nil {
					commitErr = err
					return
				}
			} else if err != nil {
				commitErr = err
				return
			} else {
				_, _ = tx.Exec(
					`UPDATE vulnerability_defs SET
					   cve = CASE WHEN cve = '' THEN ? ELSE cve END,
					   cwe = CASE WHEN cwe = '' THEN ? ELSE cwe END,
					   cvss_version = CASE WHEN cvss_version = '' THEN ? ELSE cvss_version END,
					   cvss_vector = CASE WHEN cvss_vector = '' THEN ? ELSE cvss_vector END,
					   cvss_score_scaled = CASE WHEN cvss_score_scaled < 0 THEN ? ELSE cvss_score_scaled END,
					   patch_available = CASE WHEN patch_available = 'unknown' AND ? != '' THEN 'yes' ELSE patch_available END,
					   updated_at = ?
					 WHERE id = ?`,
					r.CVE, r.CWE, r.CVSSVersion, r.CVSSVector, r.CVSSScoreScaled, r.FixedVersion, now, defID,
				)
			}

			obsID := uuid.NewString()
			obsRes, err := tx.Exec(
				`INSERT OR IGNORE INTO observations(
					id, workspace_id, domain_id, scan_id, asset_id, definition_id, location_hash, component_location,
					source_finding_key, evidence_redacted, fixed_version, raw_severity, observed_at, created_at
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				obsID, model.DefaultWorkspaceID, model.DefaultDomainID, scanID, assetID, defID,
				r.LocationHash, r.ComponentLocation, r.SourceFindingKey, r.EvidenceRedacted,
				r.FixedVersion, r.RawSeverity, now, now,
			)
			if err != nil {
				commitErr = err
				return
			}
			if affected, _ := obsRes.RowsAffected(); affected == 0 {
				continue
			}
			importedCount++

			var instID, instStatus, instFirstSeen string
			var cycleNo int
			err = tx.QueryRow(
				`SELECT id, status, first_seen, cycle_no FROM instances
				 WHERE workspace_id = ? AND domain_id = ? AND asset_id = ? AND definition_id = ? AND location_hash = ?`,
				model.DefaultWorkspaceID, model.DefaultDomainID, assetID, defID, r.LocationHash,
			).Scan(&instID, &instStatus, &instFirstSeen, &cycleNo)

			if errors.Is(err, sql.ErrNoRows) {
				instID = uuid.NewString()
				instCode := fmt.Sprintf("VULN-%s-%s", strings.ToUpper(sm.code), strings.ToUpper(uuid.NewString()[:6]))
				priority := r.RawSeverity
				if !slices.Contains([]string{"critical", "high", "medium", "low"}, priority) {
					priority = "unknown"
				}
				slaDue := s.computeDefaultSLADue(priority)
				_, err = tx.Exec(
					`INSERT INTO instances(
						id, workspace_id, domain_id, instance_code, system_id, asset_id, definition_id,
						location_hash, component_location, first_seen, last_seen, status, priority, original_priority,
						sla_due, original_sla_due, is_overdue, cycle_no, owner_id, owner_name,
						row_version, created_at, updated_at
					) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, 0, 1, ?, ?, 1, ?, ?)`,
					instID, model.DefaultWorkspaceID, model.DefaultDomainID, instCode, sm.id, assetID, defID,
					r.LocationHash, r.ComponentLocation, now, now, priority, priority,
					slaDue, slaDue, sm.ownerID, sm.ownerName, now, now,
				)
				if err != nil {
					commitErr = err
					return
				}
				_, err = tx.Exec(
					`INSERT INTO instance_cycles(id, workspace_id, domain_id, instance_id, cycle_no, opened_at, original_sla_due, effective_sla_due, outcome, created_at)
					 VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'open', ?)`,
					uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instID, now, slaDue, slaDue, now,
				)
				if err != nil {
					commitErr = err
					return
				}
				_, _ = tx.Exec(
					`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
					 VALUES (?, ?, ?, ?, 1, '', 'new', 'discovered', ?, ?, ?, ?)`,
					uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instID,
					"Observed in scan "+ir.ExternalRunKey, user.ID, user.Nickname, now,
				)
				newInstCount++
			} else if err != nil {
				commitErr = err
				return
			} else {
				mergedCount++
				if instStatus == "resolved" {
					nextCycle := cycleNo + 1
					var curPriority string
					_ = tx.QueryRow(`SELECT priority FROM instances WHERE id = ?`, instID).Scan(&curPriority)
					newSLA := s.computeDefaultSLADue(curPriority)
					_, err = tx.Exec(
						`UPDATE instances SET status = 'reopened', cycle_no = ?, last_seen = ?,
						   sla_due = ?, original_sla_due = ?, is_overdue = 0, last_retest_suggestion = '',
						   row_version = row_version + 1, updated_at = ?
						 WHERE id = ?`,
						nextCycle, now, newSLA, newSLA, now, instID,
					)
					if err != nil {
						commitErr = err
						return
					}
					_, err = tx.Exec(
						`INSERT INTO instance_cycles(id, workspace_id, domain_id, instance_id, cycle_no, opened_at, original_sla_due, effective_sla_due, outcome, reopen_reason, created_at)
						 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
						uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instID, nextCycle,
						now, newSLA, newSLA, "Re-observed in scan "+ir.ExternalRunKey, now,
					)
					if err != nil {
						commitErr = err
						return
					}
					_, _ = tx.Exec(
						`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
						 VALUES (?, ?, ?, ?, ?, 'resolved', 'reopened', 'recurrence_detected', ?, ?, ?, ?)`,
						uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, instID, nextCycle,
						"Re-observed in scan "+ir.ExternalRunKey, user.ID, user.Nickname, now,
					)
					reopenedCount++
				} else {
					_, err = tx.Exec(
						`UPDATE instances SET last_seen = ?, last_retest_suggestion = '', row_version = row_version + 1, updated_at = ? WHERE id = ?`,
						now, now, instID,
					)
					if err != nil {
						commitErr = err
						return
					}
				}
			}

			_, err = tx.Exec(
				`INSERT OR IGNORE INTO instance_observations(instance_id, observation_id, created_at) VALUES (?, ?, ?)`,
				instID, obsID, now,
			)
			if err != nil {
				commitErr = err
				return
			}
			seenInstanceIDs[instID] = struct{}{}
		}

		suggestedRetest := 0
		uncoveredCount := 0
		for sysID := range touchedSystems {
			iRows, err := tx.Query(
				`SELECT id, status, cycle_no FROM instances
				 WHERE workspace_id = ? AND system_id = ? AND status IN ('remediating','pending_retest','assigned','triaged')`,
				model.DefaultWorkspaceID, sysID,
			)
			if err != nil {
				commitErr = err
				return
			}
			type activeInst struct {
				id      string
				status  string
				cycleNo int
			}
			var missing []activeInst
			for iRows.Next() {
				var ai activeInst
				if iRows.Scan(&ai.id, &ai.status, &ai.cycleNo) == nil {
					if _, seen := seenInstanceIDs[ai.id]; !seen {
						missing = append(missing, ai)
					}
				}
			}
			iRows.Close()

			for _, ai := range missing {
				if !ir.IsCompleteScope {
					uncoveredCount++
					_, _ = tx.Exec(
						`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
						 VALUES (?, ?, ?, ?, ?, ?, ?, 'partial_scan_absent', ?, ?, ?, ?)`,
						uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, ai.id, ai.cycleNo,
						ai.status, ai.status,
						"Not observed in partial scan "+ir.ExternalRunKey+" (status unchanged; partial scope cannot prove fix)",
						user.ID, user.Nickname, now,
					)
				} else if strings.TrimSpace(ir.CoverageProof) != "" {
					suggestion := fmt.Sprintf("Absent in complete scan %s (coverage: %s); pending independent verification", ir.ExternalRunKey, ir.CoverageProof)
					nextStatus := ai.status
					if ai.status == "remediating" {
						nextStatus = "pending_retest"
					}
					_, err = tx.Exec(
						`UPDATE instances SET status = ?, last_retest_suggestion = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?`,
						nextStatus, suggestion, now, ai.id,
					)
					if err != nil {
						commitErr = err
						return
					}
					_, _ = tx.Exec(
						`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
						 VALUES (?, ?, ?, ?, ?, ?, ?, 'complete_scan_retest_suggested', ?, ?, ?, ?)`,
						uuid.NewString(), model.DefaultWorkspaceID, model.DefaultDomainID, ai.id, ai.cycleNo,
						ai.status, nextStatus, suggestion, user.ID, user.Nickname, now,
					)
					suggestedRetest++
				} else {
					uncoveredCount++
				}
			}
		}

		_, err = tx.Exec(
			`UPDATE scan_runs SET
				status = 'committed', imported_rows = ?, merged_count = ?, new_instances = ?,
				reopened_count = ?, suggested_retest_count = ?, uncovered_count = ?, updated_at = ?
			 WHERE id = ?`,
			importedCount, mergedCount, newInstCount, reopenedCount, suggestedRetest, uncoveredCount, now, scanID,
		)
		if err != nil {
			commitErr = err
			return
		}
		_, err = tx.Exec(
			`UPDATE import_runs SET status = 'committed', scan_run_id = ?, updated_at = ? WHERE id = ?`,
			scanID, now, ir.ID,
		)
		if err != nil {
			commitErr = err
			return
		}

		_ = s.recordAuditTx(tx, user, "scan_run", scanID, "commit", nil, map[string]any{
			"external_run_key": ir.ExternalRunKey, "imported_rows": importedCount,
			"new_instances": newInstCount, "merged_count": mergedCount,
			"reopened_count": reopenedCount, "suggested_retest_count": suggestedRetest,
			"is_complete_scope": ir.IsCompleteScope,
		}, "scan committed", reqID)

		commitErr = tx.Commit()
	}()
	if commitErr != nil {
		return nil, commitErr
	}
	return s.getScanRunByID(scanID)
}

func (s *Service) getScanRunByID(scanID string) (*model.ScanRun, error) {
	var sr model.ScanRun
	var isComplete int
	err := s.db.QueryRow(
		`SELECT r.id, r.workspace_id, r.domain_id, r.source, r.format, r.external_run_key, r.file_id, r.system_id,
		        COALESCE(s.code, ''), COALESCE(s.name, ''), r.started_at, r.completed_at, r.scope_manifest,
		        r.is_complete_scope, r.coverage_proof, r.status, r.total_rows, r.imported_rows, r.merged_count,
		        r.new_instances, r.reopened_count, r.suggested_retest_count, r.error_rows, r.uncovered_count,
		        r.redacted_count, r.remote_url_blocked, r.created_by, r.created_by_name, r.row_version, r.created_at, r.updated_at
		 FROM scan_runs r
		 LEFT JOIN systems s ON s.id = r.system_id
		 WHERE r.id = ? AND r.workspace_id = ?`,
		scanID, model.DefaultWorkspaceID,
	).Scan(
		&sr.ID, &sr.WorkspaceID, &sr.DomainID, &sr.Source, &sr.Format, &sr.ExternalRunKey, &sr.FileID, &sr.SystemID,
		&sr.SystemCode, &sr.SystemName, &sr.StartedAt, &sr.CompletedAt, &sr.ScopeManifest,
		&isComplete, &sr.CoverageProof, &sr.Status, &sr.TotalRows, &sr.ImportedRows, &sr.MergedCount,
		&sr.NewInstances, &sr.ReopenedCount, &sr.SuggestedRetest, &sr.ErrorRows, &sr.UncoveredCount,
		&sr.RedactedCount, &sr.RemoteURLBlocked, &sr.CreatedBy, &sr.CreatedByName, &sr.RowVersion, &sr.CreatedAt, &sr.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, model.NewError(404, "not_found", "scan run not found")
	}
	if err != nil {
		return nil, err
	}
	sr.IsCompleteScope = isComplete == 1
	return &sr, nil
}

func (s *Service) GetScanRun(user *model.User, scanID string) (*model.ScanRun, error) {
	sr, err := s.getScanRunByID(scanID)
	if err != nil {
		return nil, err
	}
	if sr.SystemID != "" && !s.CanAccessSystem(user, sr.SystemID) {
		return nil, model.NewError(404, "not_found", "scan run not found")
	}
	return sr, nil
}

func (s *Service) ListScanRuns(user *model.User, limit int) ([]model.ScanRun, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	all, allowedIDs := s.AuthorizedSystemIDs(user)
	if !all && len(allowedIDs) == 0 {
		return []model.ScanRun{}, nil
	}

	q := `SELECT r.id, r.workspace_id, r.domain_id, r.source, r.format, r.external_run_key, r.file_id, r.system_id,
		         COALESCE(s.code, ''), COALESCE(s.name, ''), r.started_at, r.completed_at, r.scope_manifest,
		         r.is_complete_scope, r.coverage_proof, r.status, r.total_rows, r.imported_rows, r.merged_count,
		         r.new_instances, r.reopened_count, r.suggested_retest_count, r.error_rows, r.uncovered_count,
		         r.redacted_count, r.remote_url_blocked, r.created_by, r.created_by_name, r.row_version, r.created_at, r.updated_at
		  FROM scan_runs r
		  LEFT JOIN systems s ON s.id = r.system_id
		  WHERE r.workspace_id = ?`
	args := []any{model.DefaultWorkspaceID}
	if !all {
		placeholders := strings.Repeat("?,", len(allowedIDs))
		placeholders = strings.TrimRight(placeholders, ",")
		q += ` AND r.system_id IN (` + placeholders + `)`
		for _, id := range allowedIDs {
			args = append(args, id)
		}
	}
	q += ` ORDER BY r.created_at DESC LIMIT ?`
	args = append(args, limit)

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.ScanRun{}
	for rows.Next() {
		var sr model.ScanRun
		var isComplete int
		if err := rows.Scan(
			&sr.ID, &sr.WorkspaceID, &sr.DomainID, &sr.Source, &sr.Format, &sr.ExternalRunKey, &sr.FileID, &sr.SystemID,
			&sr.SystemCode, &sr.SystemName, &sr.StartedAt, &sr.CompletedAt, &sr.ScopeManifest,
			&isComplete, &sr.CoverageProof, &sr.Status, &sr.TotalRows, &sr.ImportedRows, &sr.MergedCount,
			&sr.NewInstances, &sr.ReopenedCount, &sr.SuggestedRetest, &sr.ErrorRows, &sr.UncoveredCount,
			&sr.RedactedCount, &sr.RemoteURLBlocked, &sr.CreatedBy, &sr.CreatedByName, &sr.RowVersion, &sr.CreatedAt, &sr.UpdatedAt,
		); err != nil {
			return nil, err
		}
		sr.IsCompleteScope = isComplete == 1
		out = append(out, sr)
	}
	return out, nil
}

func (s *Service) computeDefaultSLADue(priority string) string {
	days := 30
	switch priority {
	case "critical":
		days = 3
	case "high":
		days = 7
	case "medium":
		days = 30
	case "low":
		days = 90
	}
	loc, err := time.LoadLocation(s.cfg.Timezone)
	if err != nil {
		loc = time.FixedZone("CST", 8*3600)
	}
	return s.Now().In(loc).AddDate(0, 0, days).Format("2006-01-02")
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
