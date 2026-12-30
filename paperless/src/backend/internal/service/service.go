package service

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/dootask/paperless/internal/config"
	"github.com/dootask/paperless/internal/db"
	"github.com/dootask/paperless/internal/model"
	"github.com/google/uuid"
)

var (
	ErrUnauthorized  = errors.New("unauthorized")
	ErrForbidden     = errors.New("forbidden")
	ErrNotFound      = errors.New("not_found")
	ErrConflict      = errors.New("conflict")
	ErrBadRequest    = errors.New("invalid_request")
	ErrQuotaExceeded = errors.New("quota_exceeded")
)

type AppError struct {
	Code    string `json:"error"`
	Message string `json:"message"`
	Status  int    `json:"-"`
	Data    any    `json:"data,omitempty"`
}

func (e *AppError) Error() string { return e.Message }

func NewAppError(status int, code, msg string, data ...any) *AppError {
	var d any
	if len(data) > 0 {
		d = data[0]
	}
	return &AppError{Status: status, Code: code, Message: msg, Data: d}
}

type Service struct {
	Store *db.Store
	Cfg   *config.Config
}

func New(store *db.Store, cfg *config.Config) *Service {
	return &Service{Store: store, Cfg: cfg}
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func newID(prefix string) string {
	return prefix + "-" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

type EffectiveScope struct {
	IsAdmin       bool
	IsArchivist   bool
	IsExporter    bool
	IsAuditorOnly bool
	Roles         []string
	MaxClearance  int // 1=public, 2=internal, 3=confidential, 4=secret
	GlobalScope   bool
	FondClearance map[string]int // fond_id -> max security rank
	FondRoles     map[string][]string
}

func (s *Service) ResolveScope(user *model.User) EffectiveScope {
	sc := EffectiveScope{
		FondClearance: make(map[string]int),
		FondRoles:     make(map[string][]string),
	}
	if user == nil {
		return sc
	}
	roleSet := make(map[string]bool)
	addRole := func(r string) {
		if r == "" {
			return
		}
		roleSet[r] = true
		switch r {
		case model.RoleAdmin:
			sc.IsAdmin = true
			sc.IsArchivist = true
			sc.IsExporter = true
			sc.GlobalScope = true
			sc.MaxClearance = 4
		case model.RoleArchivist:
			sc.IsArchivist = true
			sc.IsExporter = true
			if sc.MaxClearance < 4 {
				sc.MaxClearance = 4
			}
		case model.RoleExporter:
			sc.IsExporter = true
		}
	}

	if user.IsAdmin {
		addRole(model.RoleAdmin)
	}

	// Load explicit role_bindings from DB
	rows, err := s.Store.DB.Query(
		`SELECT role, fond_id, max_security_level, department_id FROM role_bindings WHERE user_id = ?`,
		user.ID,
	)
	hasExplicit := false
	if err == nil {
		for rows.Next() {
			var role, fondID, maxSec string
			var deptID int
			if rows.Scan(&role, &fondID, &maxSec, &deptID) == nil {
				hasExplicit = true
				addRole(role)
				rank := model.SecurityRank(maxSec)
				if role == model.RoleAdmin || role == model.RoleArchivist {
					rank = 4
				}
				if fondID == "" {
					sc.GlobalScope = true
					if rank > sc.MaxClearance {
						sc.MaxClearance = rank
					}
				} else {
					if rank > sc.FondClearance[fondID] {
						sc.FondClearance[fondID] = rank
					}
					sc.FondRoles[fondID] = append(sc.FondRoles[fondID], role)
				}
			}
		}
		rows.Close()
	}

	// Department-mapped fonds grant default 'internal' (rank 2) viewer clearance unless user is auditor-only
	if !sc.IsAdmin && !(hasExplicit && len(roleSet) == 1 && roleSet[model.RoleAuditor]) {
		if len(user.DepartmentIDs) > 0 {
			fRows, err := s.Store.DB.Query(`SELECT id, department_id FROM fonds WHERE is_active = 1`)
			if err == nil {
				defer fRows.Close()
				for fRows.Next() {
					var fid string
					var fDept int
					if fRows.Scan(&fid, &fDept) == nil && fDept > 0 && slices.Contains(user.DepartmentIDs, fDept) {
						if sc.FondClearance[fid] < 2 {
							sc.FondClearance[fid] = 2
						}
					}
				}
			}
		}
		// Any authenticated workspace member may view public documents (rank 1) unless explicitly auditor-only
		if sc.MaxClearance < 1 {
			sc.MaxClearance = 1
		}
	}

	if hasExplicit && len(roleSet) == 1 && roleSet[model.RoleAuditor] && !sc.IsAdmin {
		sc.IsAuditorOnly = true
		sc.MaxClearance = 0
	}

	if len(roleSet) == 0 {
		roleSet[model.RoleViewer] = true
	}
	for r := range roleSet {
		sc.Roles = append(sc.Roles, r)
	}
	slices.Sort(sc.Roles)
	return sc
}

func (s *Service) EnrichUser(user *model.User) {
	if user == nil {
		return
	}
	sc := s.ResolveScope(user)
	user.Roles = sc.Roles
	maxRank := sc.MaxClearance
	for _, r := range sc.FondClearance {
		if r > maxRank {
			maxRank = r
		}
	}
	switch maxRank {
	case 4:
		user.MaxClearance = model.SecuritySecret
	case 3:
		user.MaxClearance = model.SecurityConfidential
	case 2:
		user.MaxClearance = model.SecurityInternal
	case 1:
		user.MaxClearance = model.SecurityPublic
	default:
		user.MaxClearance = "none"
	}
}

func (s *Service) activeAccessGrant(userID int64, docID string, requireDownload bool) (bool, string) {
	if userID <= 0 || docID == "" {
		return false, ""
	}
	now := nowUTC()
	var id string
	var allowDL int
	err := s.Store.DB.QueryRow(
		`SELECT id, allow_download FROM access_grants
		 WHERE grantee_id = ? AND document_id = ? AND revoked_at = '' AND expires_at > ?
		 ORDER BY allow_download DESC, expires_at DESC LIMIT 1`,
		userID, docID, now,
	).Scan(&id, &allowDL)
	if err != nil {
		return false, ""
	}
	if requireDownload && allowDL == 0 {
		return false, id
	}
	return true, id
}

// CanViewDoc checks whether user can see the existence & metadata/preview of a document.
// Strictly enforces scope + security level + active access_grants.
func (s *Service) CanViewDoc(user *model.User, sc EffectiveScope, fondID, secLevel string, ownerID int64, docID string) bool {
	if user == nil {
		return false
	}
	if sc.IsAdmin || (sc.IsArchivist && sc.GlobalScope) {
		return true
	}
	if sc.IsAuditorOnly {
		return false
	}
	if ownerID > 0 && ownerID == user.ID {
		return true
	}
	reqRank := model.SecurityRank(secLevel)
	// Global public read
	if reqRank == 1 && sc.MaxClearance >= 1 {
		return true
	}
	// Global clearance
	if sc.GlobalScope && sc.MaxClearance >= reqRank {
		return true
	}
	// Fond-level clearance
	if fc, ok := sc.FondClearance[fondID]; ok && fc >= reqRank {
		return true
	}
	// Active electronic access_grant
	if ok, _ := s.activeAccessGrant(user.ID, docID, false); ok {
		return true
	}
	return false
}

// CanDownloadDoc performs live authorization for file or bundle download.
// If an electronic access_grant is the sole source of access, allow_download must be true AND unrevoked/unexpired.
func (s *Service) CanDownloadDoc(user *model.User, sc EffectiveScope, fondID, secLevel string, ownerID int64, docID string) bool {
	if user == nil || sc.IsAuditorOnly {
		return false
	}
	if sc.IsAdmin || (sc.IsArchivist && sc.GlobalScope) {
		return true
	}
	if ownerID > 0 && ownerID == user.ID {
		return true
	}
	reqRank := model.SecurityRank(secLevel)
	// Check if user has exporter/archivist/owner role on this fond (or globally) with sufficient clearance
	if sc.IsExporter || sc.IsArchivist {
		if sc.GlobalScope && sc.MaxClearance >= reqRank {
			return true
		}
		if fc, ok := sc.FondClearance[fondID]; ok && fc >= reqRank {
			return true
		}
	}
	// Public documents can be downloaded by workspace viewers
	if reqRank == 1 && sc.MaxClearance >= 1 {
		return true
	}
	// Otherwise require an active, unrevoked access_grant with allow_download = 1
	if ok, _ := s.activeAccessGrant(user.ID, docID, true); ok {
		return true
	}
	return false
}

func (s *Service) CanEditDoc(user *model.User, sc EffectiveScope, fondID string, ownerID int64) bool {
	if user == nil || sc.IsAuditorOnly {
		return false
	}
	if sc.IsAdmin || (sc.IsArchivist && sc.GlobalScope) {
		return true
	}
	if ownerID > 0 && ownerID == user.ID {
		return true
	}
	if roles, ok := sc.FondRoles[fondID]; ok {
		if slices.Contains(roles, model.RoleArchivist) || slices.Contains(roles, model.RoleAdmin) {
			return true
		}
	}
	return false
}

func (s *Service) CanManageFond(user *model.User, sc EffectiveScope, fondID string) bool {
	if user == nil || sc.IsAuditorOnly {
		return false
	}
	if sc.IsAdmin || (sc.IsArchivist && sc.GlobalScope) {
		return true
	}
	if roles, ok := sc.FondRoles[fondID]; ok {
		if slices.Contains(roles, model.RoleArchivist) || slices.Contains(roles, model.RoleAdmin) {
			return true
		}
	}
	return false
}

func (s *Service) RecordAudit(tx *sql.Tx, actor *model.User, action, objType, objID, objLabel, beforeState, afterState, reason, source, reqID string) {
	actorID := int64(0)
	actorName := "System"
	if actor != nil {
		actorID = actor.ID
		actorName = actor.Nickname
	}
	if source == "" {
		source = "ui"
	}
	query := `INSERT INTO audit_events(id, actor_id, actor_name, action, object_type, object_id, object_label, before_state, after_state, reason, source, request_id, created_at)
	          VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	args := []any{newID("aud"), actorID, actorName, action, objType, objID, objLabel, beforeState, afterState, reason, source, reqID, nowUTC()}
	if tx != nil {
		_, _ = tx.Exec(query, args...)
	} else {
		_, _ = s.Store.DB.Exec(query, args...)
	}
}

func (s *Service) CheckIdempotency(key string, actorID int64, payload []byte) (found bool, statusCode int, body string, err error) {
	if strings.TrimSpace(key) == "" {
		return false, 0, "", nil
	}
	pHash := sha256Hex(payload)
	var savedActor int64
	var savedHash string
	var code int
	var resp string
	qErr := s.Store.DB.QueryRow(
		`SELECT actor_id, payload_hash, status_code, response_body FROM idempotency_keys WHERE key = ?`,
		key,
	).Scan(&savedActor, &savedHash, &code, &resp)
	if errors.Is(qErr, sql.ErrNoRows) {
		return false, 0, "", nil
	}
	if qErr != nil {
		return false, 0, "", qErr
	}
	if savedActor != actorID || savedHash != pHash {
		return false, 0, "", NewAppError(409, "idempotency_conflict", "Idempotency key was reused with a different payload")
	}
	return true, code, resp, nil
}

func (s *Service) SaveIdempotency(key string, actorID int64, payload []byte, statusCode int, responseObj any) {
	if strings.TrimSpace(key) == "" {
		return
	}
	raw, err := json.Marshal(responseObj)
	if err != nil {
		return
	}
	_, _ = s.Store.DB.Exec(
		`INSERT OR IGNORE INTO idempotency_keys(key, actor_id, payload_hash, status_code, response_body, created_at)
		 VALUES(?, ?, ?, ?, ?, ?)`,
		key, actorID, sha256Hex(payload), statusCode, string(raw), nowUTC(),
	)
}

func (s *Service) GetStorageStatus() model.StorageStatus {
	var used int64
	var cnt int
	_ = s.Store.DB.QueryRow(`SELECT COALESCE(SUM(size_bytes), 0), COUNT(*) FROM files`).Scan(&used, &cnt)
	quota := s.Cfg.QuotaBytes
	if quota <= 0 {
		quota = 2048 * 1024 * 1024
	}
	pct := float64(used) / float64(quota) * 100.0
	if pct > 100 {
		pct = 100
	}
	var lastClean string
	var lastOrphans int
	_ = s.Store.DB.QueryRow(`SELECT value FROM kv_meta WHERE key = 'last_cleanup_at'`).Scan(&lastClean)
	var orphansStr string
	if s.Store.DB.QueryRow(`SELECT value FROM kv_meta WHERE key = 'last_orphans_deleted'`).Scan(&orphansStr) == nil {
		fmt.Sscanf(orphansStr, "%d", &lastOrphans)
	}
	return model.StorageStatus{
		UsedBytes:      used,
		QuotaBytes:     quota,
		UsagePercent:   float64(int(pct*10)) / 10.0,
		WarnThreshold:  pct >= 80.0,
		QuotaExceeded:  used >= quota,
		FileCount:      cnt,
		LastCleanupAt:  lastClean,
		LastOrphansDel: lastOrphans,
	}
}

func (s *Service) RunStorageCleanup(actor *model.User) (int, error) {
	// Collect referenced storage keys
	refs := make(map[string]bool)
	rows, err := s.Store.DB.Query(`SELECT storage_key FROM files`)
	if err != nil {
		return 0, err
	}
	for rows.Next() {
		var k string
		if rows.Scan(&k) == nil {
			refs[k] = true
		}
	}
	rows.Close()

	deleted := 0
	if entries, err := os.ReadDir(s.Cfg.FilesDir); err == nil {
		cutoff := time.Now().Add(-10 * time.Minute)
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			if !refs[e.Name()] {
				if info, statErr := e.Info(); statErr == nil && info.ModTime().Before(cutoff) {
					if os.Remove(filepath.Join(s.Cfg.FilesDir, e.Name())) == nil {
						deleted++
					}
				}
			}
		}
	}

	// Clean expired temp files (>24h)
	if entries, err := os.ReadDir(s.Cfg.TempDir); err == nil {
		cutoff := time.Now().Add(-24 * time.Hour)
		for _, e := range entries {
			if info, statErr := e.Info(); statErr == nil && info.ModTime().Before(cutoff) {
				_ = os.RemoveAll(filepath.Join(s.Cfg.TempDir, e.Name()))
			}
		}
	}

	now := nowUTC()
	_, _ = s.Store.DB.Exec(`INSERT OR REPLACE INTO kv_meta(key, value, updated_at) VALUES('last_cleanup_at', ?, ?)`, now, now)
	_, _ = s.Store.DB.Exec(`INSERT OR REPLACE INTO kv_meta(key, value, updated_at) VALUES('last_orphans_deleted', ?, ?)`, fmt.Sprintf("%d", deleted), now)
	s.RecordAudit(nil, actor, "storage.cleanup", "storage", "workspace", "Workspace Storage", "", fmt.Sprintf("orphans_deleted=%d", deleted), "scheduled/manual orphan check", "ui", "")
	return deleted, nil
}
