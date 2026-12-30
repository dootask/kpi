package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/dootask/trade-docs/internal/auth"
	"github.com/dootask/trade-docs/internal/db"
	"github.com/dootask/trade-docs/internal/exporter"
	"github.com/dootask/trade-docs/internal/model"
	"github.com/google/uuid"
)

const neutralShareUnavailableMsg = "This document share link is no longer available or has expired."

func hashShareToken(raw string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(raw)))
	return hex.EncodeToString(sum[:])
}

func generateHighEntropyToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return "td_" + base64.RawURLEncoding.EncodeToString(buf), nil
}

// ==================== VERSIONS & DISPATCHES LEDGER ====================

func (s *Server) handleListVersions(w http.ResponseWriter, r *http.Request) {
	shipmentID := strings.TrimSpace(r.URL.Query().Get("shipment_id"))
	query := `
		SELECT v.id, v.shipment_id, v.revision_no, v.status, v.reason, v.issued_by, v.issued_by_name, v.issued_at, v.voided_at, v.void_reason, v.snapshot_hash, v.snapshot_json
		FROM doc_versions v`
	var args []any
	if shipmentID != "" {
		query += ` WHERE v.shipment_id = ?`
		args = append(args, shipmentID)
	}
	query += ` ORDER BY v.issued_at DESC, v.revision_no DESC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()

	items := []model.DocVersionMeta{}
	for rows.Next() {
		var vm model.DocVersionMeta
		var snapJSON string
		if rows.Scan(&vm.ID, &vm.ShipmentID, &vm.RevisionNo, &vm.Status, &vm.Reason, &vm.IssuedBy, &vm.IssuedByName, &vm.IssuedAt, &vm.VoidedAt, &vm.VoidReason, &vm.SnapshotHash, &snapJSON) == nil {
			var snap model.DocSnapshot
			if json.Unmarshal([]byte(snapJSON), &snap) == nil {
				vm.ShipmentNo = snap.ShipmentNo
				vm.InvoiceNo = snap.InvoiceNo
				vm.TotalAmount = snap.Totals.TotalAmount
				vm.Currency = snap.Totals.Currency
				vm.TotalCBM = snap.Totals.TotalCBM
			}
			items = append(items, vm)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleListDispatches(w http.ResponseWriter, r *http.Request) {
	shipmentID := strings.TrimSpace(r.URL.Query().Get("shipment_id"))
	query := `
		SELECT d.id, d.shipment_id, COALESCE(sh.shipment_no,''), d.doc_version_id, d.revision_no, d.channel,
		       d.recipient_name, d.recipient_email, d.doc_types_json, d.notes, d.dispatched_by, d.dispatched_by_name, d.dispatched_at
		FROM dispatches d
		LEFT JOIN shipments sh ON sh.id = d.shipment_id`
	var args []any
	if shipmentID != "" {
		query += ` WHERE d.shipment_id = ?`
		args = append(args, shipmentID)
	}
	query += ` ORDER BY d.dispatched_at DESC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	items := []model.DispatchRecord{}
	for rows.Next() {
		var d model.DispatchRecord
		var dtJSON string
		if rows.Scan(&d.ID, &d.ShipmentID, &d.ShipmentNo, &d.DocVersionID, &d.RevisionNo, &d.Channel,
			&d.RecipientName, &d.RecipientEmail, &dtJSON, &d.Notes, &d.DispatchedBy, &d.DispatchedByName, &d.DispatchedAt) == nil {
			_ = json.Unmarshal([]byte(dtJSON), &d.DocTypes)
			items = append(items, d)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateDispatch(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanDraftShipment() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions")
		return
	}
	var req model.DispatchRecord
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if req.ShipmentID == "" || strings.TrimSpace(req.RecipientName) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "shipment_id and recipient_name are required")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	req.ID = "dsp-" + uuid.NewString()[:8]
	req.Channel = defaultStr(req.Channel, "email_record")
	req.DocTypes = defaultDocTypes(req.DocTypes)
	req.DispatchedBy = user.ID
	req.DispatchedByName = user.Nickname
	req.DispatchedAt = now
	dtJSON, _ := json.Marshal(req.DocTypes)

	_, err := s.db.Exec(`
		INSERT INTO dispatches (id, shipment_id, doc_version_id, revision_no, channel, recipient_name, recipient_email, doc_types_json, notes, dispatched_by, dispatched_by_name, dispatched_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		req.ID, req.ShipmentID, req.DocVersionID, req.RevisionNo, req.Channel,
		strings.TrimSpace(req.RecipientName), strings.TrimSpace(req.RecipientEmail), string(dtJSON), strings.TrimSpace(req.Notes),
		user.ID, user.Nickname, now,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "dispatch_logged", "dispatch", req.ID,
		"Logged dispatch to "+req.RecipientName, "", "")
	writeJSON(w, http.StatusCreated, req)
}

// ==================== FORWARDER SHARE GRANTS ====================

func (s *Server) handleListShares(w http.ResponseWriter, r *http.Request) {
	shipmentID := strings.TrimSpace(r.URL.Query().Get("shipment_id"))
	query := `
		SELECT g.id, g.shipment_id, COALESCE(sh.shipment_no,''), g.doc_version_id, g.revision_no, g.token_prefix,
		       g.label, g.doc_types_json, g.lang, g.expires_at, g.max_views, g.view_count, g.revoked_at,
		       g.created_by, g.created_by_name, g.created_at
		FROM share_grants g
		LEFT JOIN shipments sh ON sh.id = g.shipment_id`
	var args []any
	if shipmentID != "" {
		query += ` WHERE g.shipment_id = ?`
		args = append(args, shipmentID)
	}
	query += ` ORDER BY g.created_at DESC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	now := time.Now().UTC().Format(time.RFC3339)
	items := []model.ShareGrant{}
	for rows.Next() {
		var g model.ShareGrant
		var dtJSON string
		if rows.Scan(&g.ID, &g.ShipmentID, &g.ShipmentNo, &g.DocVersionID, &g.RevisionNo, &g.TokenPrefix,
			&g.Label, &dtJSON, &g.Lang, &g.ExpiresAt, &g.MaxViews, &g.ViewCount, &g.RevokedAt,
			&g.CreatedBy, &g.CreatedByName, &g.CreatedAt) == nil {
			_ = json.Unmarshal([]byte(dtJSON), &g.DocTypes)
			g.IsActive = g.RevokedAt == "" && g.ExpiresAt > now && (g.MaxViews == 0 || g.ViewCount < g.MaxViews)
			items = append(items, g)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleCreateShare(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanIssueOrShare() {
		writeError(w, http.StatusForbidden, "forbidden", "Only Document Supervisors or Admins can create external forwarder shares")
		return
	}
	var req struct {
		ShipmentID   string   `json:"shipment_id"`
		RevisionNo   int      `json:"revision_no"`
		Label        string   `json:"label"`
		DocTypes     []string `json:"doc_types"`
		Lang         string   `json:"lang"`
		ExpiresHours int      `json:"expires_hours"`
		MaxViews     int      `json:"max_views"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", err.Error())
		return
	}
	if req.ShipmentID == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "shipment_id is required")
		return
	}
	if req.RevisionNo <= 0 {
		_ = s.db.QueryRow(`SELECT COALESCE(MAX(revision_no), 0) FROM doc_versions WHERE shipment_id = ? AND status = 'issued'`, req.ShipmentID).Scan(&req.RevisionNo)
	}
	if req.RevisionNo <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "no_issued_version", "Only issued document revisions can be shared externally")
		return
	}

	ver, err := s.loadVersionSnapshot(req.ShipmentID, req.RevisionNo)
	if err != nil {
		writeError(w, http.StatusNotFound, "version_not_found", "Issued revision not found")
		return
	}
	if ver.Status == "voided" {
		writeError(w, http.StatusUnprocessableEntity, "version_voided", "Cannot share a voided revision")
		return
	}

	rawToken, err := generateHighEntropyToken()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "crypto_error", err.Error())
		return
	}
	tokenHash := hashShareToken(rawToken)
	tokenPrefix := rawToken[:10]

	hours := req.ExpiresHours
	if hours <= 0 {
		hours = 168 // default 7 days
	}
	if hours > 24*90 {
		hours = 24 * 90
	}
	now := time.Now().UTC()
	expiresAt := now.Add(time.Duration(hours) * time.Hour).Format(time.RFC3339)

	// Filter requested doc types to valid set
	validDocs := []string{}
	for _, dt := range req.DocTypes {
		dt = strings.ToUpper(strings.TrimSpace(dt))
		if slices.Contains(model.AllDocTypes, dt) && !slices.Contains(validDocs, dt) {
			validDocs = append(validDocs, dt)
		}
	}
	if len(validDocs) == 0 {
		validDocs = model.AllDocTypes
	}
	dtJSON, _ := json.Marshal(validDocs)

	lang := strings.ToLower(strings.TrimSpace(req.Lang))
	if lang != "zh" && lang != "en" {
		lang = "en"
	}

	grant := model.ShareGrant{
		ID:            "shr-" + uuid.NewString()[:8],
		ShipmentID:    req.ShipmentID,
		ShipmentNo:    ver.ShipmentNo,
		DocVersionID:  ver.ID,
		RevisionNo:    ver.RevisionNo,
		TokenPrefix:   tokenPrefix,
		RawToken:      rawToken, // returned ONCE!
		Label:         defaultStr(req.Label, fmt.Sprintf("%s Rev #%d Forwarder Pack", ver.ShipmentNo, ver.RevisionNo)),
		DocTypes:      validDocs,
		Lang:          lang,
		ExpiresAt:     expiresAt,
		MaxViews:      req.MaxViews,
		ViewCount:     0,
		IsActive:      true,
		CreatedBy:     user.ID,
		CreatedByName: user.Nickname,
		CreatedAt:     now.Format(time.RFC3339),
	}

	_, err = s.db.Exec(`
		INSERT INTO share_grants (id, shipment_id, doc_version_id, revision_no, token_hash, token_prefix, label, doc_types_json, lang, expires_at, max_views, view_count, created_by, created_by_name, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
		grant.ID, grant.ShipmentID, grant.DocVersionID, grant.RevisionNo, tokenHash, grant.TokenPrefix,
		grant.Label, string(dtJSON), grant.Lang, grant.ExpiresAt, grant.MaxViews, user.ID, user.Nickname, grant.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	// Automatically record dispatch entry
	_, _ = s.db.Exec(`
		INSERT INTO dispatches (id, shipment_id, doc_version_id, revision_no, channel, recipient_name, recipient_email, doc_types_json, notes, dispatched_by, dispatched_by_name, dispatched_at)
		VALUES (?, ?, ?, ?, 'share_link', ?, '', ?, ?, ?, ?, ?)`,
		"dsp-"+uuid.NewString()[:8], grant.ShipmentID, grant.DocVersionID, grant.RevisionNo,
		grant.Label, string(dtJSON), "Created time-limited read-only share link (prefix "+grant.TokenPrefix+")", user.ID, user.Nickname, grant.CreatedAt,
	)

	db.InsertAuditLog(s.db, user.ID, user.Nickname, "share_created", "share_grant", grant.ID,
		fmt.Sprintf("Created forwarder share for %s Rev #%d (expires %s)", ver.ShipmentNo, ver.RevisionNo, grant.ExpiresAt), "", "")
	writeJSON(w, http.StatusCreated, grant)
}

func (s *Server) handleRevokeShare(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanIssueOrShare() {
		writeError(w, http.StatusForbidden, "forbidden", "Insufficient permissions to revoke shares")
		return
	}
	id := r.PathValue("id")
	now := time.Now().UTC().Format(time.RFC3339)
	res, err := s.db.Exec(`UPDATE share_grants SET revoked_at = ?, revoked_by = ? WHERE id = ?`, now, user.ID, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Share grant not found")
		return
	}
	db.InsertAuditLog(s.db, user.ID, user.Nickname, "share_revoked", "share_grant", id, "Revoked forwarder share grant "+id, "active", "revoked")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": id, "revoked_at": now})
}

// ==================== PUBLIC FORWARDER READ-ONLY ENDPOINTS ====================

type resolvedShare struct {
	GrantID    string
	Label      string
	DocTypes   []string
	Lang       string
	ExpiresAt  string
	RevisionNo int
	Snapshot   model.DocSnapshot
}

func (s *Server) resolvePublicShare(rawToken string, countView bool) (*resolvedShare, bool) {
	if strings.TrimSpace(rawToken) == "" {
		return nil, false
	}
	tokenHash := hashShareToken(rawToken)
	var grantID, docVersionID, label, dtJSON, lang, expiresAt, revokedAt, verStatus, snapJSON string
	var revNo, maxViews, viewCount int
	err := s.db.QueryRow(`
		SELECT g.id, g.doc_version_id, g.revision_no, g.label, g.doc_types_json, g.lang, g.expires_at, g.max_views, g.view_count, g.revoked_at,
		       v.status, v.snapshot_json
		FROM share_grants g
		JOIN doc_versions v ON v.id = g.doc_version_id
		WHERE g.token_hash = ?`, tokenHash).Scan(
		&grantID, &docVersionID, &revNo, &label, &dtJSON, &lang, &expiresAt, &maxViews, &viewCount, &revokedAt, &verStatus, &snapJSON,
	)
	if err == sql.ErrNoRows || err != nil {
		return nil, false
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if revokedAt != "" || expiresAt <= now || verStatus == "voided" {
		return nil, false
	}
	if maxViews > 0 && viewCount >= maxViews {
		return nil, false
	}

	var snap model.DocSnapshot
	if err := json.Unmarshal([]byte(snapJSON), &snap); err != nil {
		return nil, false
	}
	var docTypes []string
	_ = json.Unmarshal([]byte(dtJSON), &docTypes)
	docTypes = defaultDocTypes(docTypes)

	if countView {
		_, _ = s.db.Exec(`UPDATE share_grants SET view_count = view_count + 1 WHERE id = ?`, grantID)
	}

	return &resolvedShare{
		GrantID:    grantID,
		Label:      label,
		DocTypes:   docTypes,
		Lang:       lang,
		ExpiresAt:  expiresAt,
		RevisionNo: revNo,
		Snapshot:   snap,
	}, true
}

func writeNeutralShareUnavailable(w http.ResponseWriter) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusGone, map[string]any{
		"error": map[string]string{
			"code":    "share_unavailable",
			"message": neutralShareUnavailableMsg,
		},
	})
}

func (s *Server) handlePublicShareGet(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	token := r.PathValue("token")
	resolved, ok := s.resolvePublicShare(token, true)
	if !ok {
		writeNeutralShareUnavailable(w)
		return
	}

	// Public projection strictly contains ONLY the immutable snapshot (which omits internal_cost & internal_notes)
	writeJSON(w, http.StatusOK, map[string]any{
		"label":       resolved.Label,
		"doc_types":   resolved.DocTypes,
		"lang":        resolved.Lang,
		"expires_at":  resolved.ExpiresAt,
		"revision_no": resolved.RevisionNo,
		"snapshot":    resolved.Snapshot,
	})
}

func (s *Server) handlePublicShareExport(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	token := r.PathValue("token")
	resolved, ok := s.resolvePublicShare(token, false)
	if !ok {
		writeNeutralShareUnavailable(w)
		return
	}
	format := strings.ToLower(defaultStr(r.URL.Query().Get("format"), "xlsx"))
	revTag := fmt.Sprintf("rev%d", resolved.RevisionNo)

	if format == "zip" {
		data, err := exporter.ExportSnapshotZIP(&resolved.Snapshot, resolved.DocTypes)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "export_error", err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s_%s_forwarder_pack.zip"`, resolved.Snapshot.ShipmentNo, revTag))
		_, _ = w.Write(data)
		return
	}

	data, err := exporter.ExportSnapshotXLSX(&resolved.Snapshot, resolved.DocTypes)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "export_error", err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s_%s_forwarder_docs.xlsx"`, resolved.Snapshot.ShipmentNo, revTag))
	_, _ = w.Write(data)
}
