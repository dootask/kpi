package repo

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/dootask/proof/internal/config"
	"github.com/dootask/proof/internal/coords"
	"github.com/dootask/proof/internal/media"
	"github.com/dootask/proof/internal/model"
	"github.com/google/uuid"
)

var (
	ErrNotFound          = errors.New("not found")
	ErrForbidden         = errors.New("forbidden")
	ErrConflict          = errors.New("conflict")
	ErrBadRequest        = errors.New("bad request")
	ErrQuotaExceeded     = errors.New("storage quota exceeded")
	ErrFileTooLarge      = errors.New("file exceeds maximum allowed size")
	ErrShareRevoked      = errors.New("share link revoked or expired")
	ErrVersionLocked     = errors.New("version is locked")
	ErrStaleVersion      = errors.New("decision targets an outdated version")
	ErrLockGateFailed    = errors.New("cannot lock version: required approvals pending or blocking annotations open")
	ErrPasscodeRequired  = errors.New("passcode required or invalid")
)

type Repo struct {
	db  *sql.DB
	cfg *config.Config

	completeMu     sync.Mutex
	cleanupMu      sync.RWMutex
	lastCleanupAt  string
	lastCleanupMsg string
}

func New(sqlDB *sql.DB, cfg *config.Config) *Repo {
	return &Repo{db: sqlDB, cfg: cfg}
}

func nowISO() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func hashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func randomToken(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (r *Repo) BlobPath(fileKey string) string {
	return filepath.Join(r.cfg.DataDir, "blobs", filepath.Base(fileKey))
}

func (r *Repo) WriteAudit(projectID string, actorID int64, actorName, actorType, action, entityType, entityID string, beforeObj, afterObj any, reason, requestID string) {
	var bJSON, aJSON string
	if beforeObj != nil {
		if raw, err := json.Marshal(beforeObj); err == nil {
			bJSON = string(raw)
		}
	}
	if afterObj != nil {
		if raw, err := json.Marshal(afterObj); err == nil {
			aJSON = string(raw)
		}
	}
	_, _ = r.db.Exec(
		`INSERT INTO audit_logs (id, project_id, actor_id, actor_name, actor_type, action, entity_type, entity_id, before_json, after_json, reason, request_id, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		uuid.NewString(), projectID, actorID, actorName, actorType, action, entityType, entityID, bJSON, aJSON, reason, requestID, nowISO(),
	)
}

// --- Storage & Quota ---

func (r *Repo) GetStorageStatus() (*model.StorageStatus, error) {
	var used sql.NullInt64
	if err := r.db.QueryRow(`SELECT COALESCE(SUM(size_bytes), 0) FROM versions`).Scan(&used); err != nil {
		return nil, err
	}
	quota := r.cfg.WorkspaceQuotaBytes()
	pct := 0.0
	if quota > 0 {
		pct = float64(used.Int64) * 100.0 / float64(quota)
	}
	r.cleanupMu.RLock()
	lastAt := r.lastCleanupAt
	lastMsg := r.lastCleanupMsg
	r.cleanupMu.RUnlock()
	return &model.StorageStatus{
		UsedBytes:      used.Int64,
		QuotaBytes:     quota,
		UsagePercent:   pct,
		Warning80:      pct >= 80.0,
		QuotaExceeded:  quota > 0 && used.Int64 >= quota,
		MaxFileBytes:   r.cfg.MaxFileBytes(model.MediaImage),
		MaxVideoBytes:  r.cfg.MaxFileBytes(model.MediaVideo),
		LastCleanupAt:  lastAt,
		LastCleanupMsg: lastMsg,
	}, nil
}

func (r *Repo) CleanupExpiredUploadsAndOrphans() (int, int) {
	now := nowISO()
	rows, err := r.db.Query(`SELECT id, temp_path FROM upload_sessions WHERE status = 'open' AND expires_at < ?`, now)
	expiredCount := 0
	if err == nil {
		type expiredRow struct{ id, path string }
		var list []expiredRow
		for rows.Next() {
			var er expiredRow
			if rows.Scan(&er.id, &er.path) == nil {
				list = append(list, er)
			}
		}
		_ = rows.Close()
		for _, er := range list {
			_ = os.Remove(er.path)
			_, _ = r.db.Exec(`UPDATE upload_sessions SET status = 'aborted' WHERE id = ?`, er.id)
			expiredCount++
		}
	}

	// Check orphan blobs
	referenced := map[string]bool{}
	bRows, err := r.db.Query(`SELECT file_key FROM versions`)
	if err == nil {
		for bRows.Next() {
			var k string
			if bRows.Scan(&k) == nil && k != "" {
				referenced[filepath.Base(k)] = true
			}
		}
		_ = bRows.Close()
	}
	orphanCount := 0
	blobDir := filepath.Join(r.cfg.DataDir, "blobs")
	if entries, err := os.ReadDir(blobDir); err == nil {
		cutoff := time.Now().Add(-1 * time.Hour)
		for _, e := range entries {
			if e.IsDir() || referenced[e.Name()] {
				continue
			}
			if info, iErr := e.Info(); iErr == nil && info.ModTime().Before(cutoff) {
				if os.Remove(filepath.Join(blobDir, e.Name())) == nil {
					orphanCount++
				}
			}
		}
	}

	r.cleanupMu.Lock()
	r.lastCleanupAt = nowISO()
	r.lastCleanupMsg = fmt.Sprintf("expired_sessions=%d orphan_blobs=%d", expiredCount, orphanCount)
	r.cleanupMu.Unlock()
	return expiredCount, orphanCount
}

// --- Projects & Permissions ---

func (r *Repo) HasProjectAccess(user *model.User, projectID string) (bool, string) {
	if user == nil {
		return false, ""
	}
	if user.IsAdmin {
		return true, model.RoleAdmin
	}
	var ownerID int64
	var deptJSON string
	err := r.db.QueryRow(`SELECT owner_id, department_ids_json FROM projects WHERE id = ?`, projectID).Scan(&ownerID, &deptJSON)
	if err != nil {
		return false, ""
	}
	if ownerID == user.ID {
		return true, model.RoleProjectLead
	}
	var role string
	if err := r.db.QueryRow(`SELECT role FROM project_members WHERE project_id = ? AND user_id = ?`, projectID, user.ID).Scan(&role); err == nil && role != "" {
		return true, role
	}
	// Check if user is a reviewer in any round of this project
	var cnt int
	if err := r.db.QueryRow(`SELECT COUNT(1) FROM reviewers rv JOIN review_rounds rr ON rv.round_id = rr.id WHERE rr.project_id = ? AND rv.user_id = ?`, projectID, user.ID).Scan(&cnt); err == nil && cnt > 0 {
		return true, model.RoleInternalReviewer
	}
	var deptIDs []int
	_ = json.Unmarshal([]byte(deptJSON), &deptIDs)
	if len(deptIDs) == 0 {
		// Workspace-open project when no department restriction is set
		return true, model.RoleInternalReviewer
	}
	for _, ud := range user.DepartmentIDs {
		if slices.Contains(deptIDs, ud) {
			return true, model.RoleInternalReviewer
		}
	}
	return false, ""
}

func (r *Repo) CanManageProject(user *model.User, projectID string) bool {
	ok, role := r.HasProjectAccess(user, projectID)
	if !ok {
		return false
	}
	return role == model.RoleAdmin || role == model.RoleProjectLead
}

func (r *Repo) ListProjects(user *model.User, statusFilter string) ([]model.Project, error) {
	q := `SELECT id, code, name, description, owner_id, owner_name, department_ids_json,
	      watermark_enabled, watermark_text, download_policy, storage_quota_mb, status, created_at, updated_at
	      FROM projects`
	var args []any
	if statusFilter != "" && statusFilter != "all" {
		q += ` WHERE status = ?`
		args = append(args, statusFilter)
	}
	q += ` ORDER BY updated_at DESC`
	rows, err := r.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var all []model.Project
	for rows.Next() {
		var p model.Project
		var deptJSON string
		var wm int
		if err := rows.Scan(&p.ID, &p.Code, &p.Name, &p.Description, &p.OwnerID, &p.OwnerName, &deptJSON,
			&wm, &p.WatermarkText, &p.DownloadPolicy, &p.StorageQuotaMB, &p.Status, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		p.WatermarkEnabled = wm != 0
		_ = json.Unmarshal([]byte(deptJSON), &p.DepartmentIDs)
		if p.DepartmentIDs == nil {
			p.DepartmentIDs = []int{}
		}
		all = append(all, p)
	}
	_ = rows.Close()

	out := make([]model.Project, 0, len(all))
	for _, p := range all {
		if ok, _ := r.HasProjectAccess(user, p.ID); !ok {
			continue
		}
		_ = r.db.QueryRow(`SELECT COUNT(1) FROM assets WHERE project_id = ? AND status != 'archived'`, p.ID).Scan(&p.AssetCount)
		_ = r.db.QueryRow(`SELECT COUNT(1) FROM review_rounds WHERE project_id = ? AND status IN ('in_review','changes_requested')`, p.ID).Scan(&p.OpenRoundCount)
		var used sql.NullInt64
		_ = r.db.QueryRow(`SELECT COALESCE(SUM(v.size_bytes), 0) FROM versions v JOIN assets a ON v.asset_id = a.id WHERE a.project_id = ?`, p.ID).Scan(&used)
		p.UsedBytes = used.Int64
		p.Members = r.listProjectMembers(p.ID)
		out = append(out, p)
	}
	return out, nil
}

func (r *Repo) listProjectMembers(projectID string) []model.ProjectMember {
	rows, err := r.db.Query(`SELECT project_id, user_id, role, nickname, avatar, created_at FROM project_members WHERE project_id = ? ORDER BY created_at ASC`, projectID)
	if err != nil {
		return []model.ProjectMember{}
	}
	defer rows.Close()
	out := []model.ProjectMember{}
	for rows.Next() {
		var m model.ProjectMember
		if rows.Scan(&m.ProjectID, &m.UserID, &m.Role, &m.Nickname, &m.Avatar, &m.CreatedAt) == nil {
			out = append(out, m)
		}
	}
	return out
}

func (r *Repo) GetProject(user *model.User, projectID string) (*model.Project, error) {
	if ok, _ := r.HasProjectAccess(user, projectID); !ok {
		return nil, ErrForbidden
	}
	var p model.Project
	var deptJSON string
	var wm int
	err := r.db.QueryRow(
		`SELECT id, code, name, description, owner_id, owner_name, department_ids_json,
		 watermark_enabled, watermark_text, download_policy, storage_quota_mb, status, created_at, updated_at
		 FROM projects WHERE id = ?`, projectID,
	).Scan(&p.ID, &p.Code, &p.Name, &p.Description, &p.OwnerID, &p.OwnerName, &deptJSON,
		&wm, &p.WatermarkText, &p.DownloadPolicy, &p.StorageQuotaMB, &p.Status, &p.CreatedAt, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	p.WatermarkEnabled = wm != 0
	_ = json.Unmarshal([]byte(deptJSON), &p.DepartmentIDs)
	if p.DepartmentIDs == nil {
		p.DepartmentIDs = []int{}
	}
	_ = r.db.QueryRow(`SELECT COUNT(1) FROM assets WHERE project_id = ? AND status != 'archived'`, p.ID).Scan(&p.AssetCount)
	_ = r.db.QueryRow(`SELECT COUNT(1) FROM review_rounds WHERE project_id = ? AND status IN ('in_review','changes_requested')`, p.ID).Scan(&p.OpenRoundCount)
	var used sql.NullInt64
	_ = r.db.QueryRow(`SELECT COALESCE(SUM(v.size_bytes), 0) FROM versions v JOIN assets a ON v.asset_id = a.id WHERE a.project_id = ?`, p.ID).Scan(&used)
	p.UsedBytes = used.Int64
	p.Members = r.listProjectMembers(p.ID)
	return &p, nil
}

type CreateProjectInput struct {
	Name             string
	Description      string
	DepartmentIDs    []int
	WatermarkEnabled bool
	WatermarkText    string
	DownloadPolicy   string
	StorageQuotaMB   int64
	Members          []model.ProjectMember
}

func (r *Repo) CreateProject(user *model.User, in CreateProjectInput) (*model.Project, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, fmt.Errorf("%w: project name is required", ErrBadRequest)
	}
	policy := in.DownloadPolicy
	if policy != model.DownloadInternalOnly && policy != model.DownloadAllReviewers && policy != model.DownloadDisabled {
		policy = model.DownloadInternalOnly
	}
	quotaMB := in.StorageQuotaMB
	if quotaMB <= 0 {
		quotaMB = r.cfg.WorkspaceQuotaMB
	}
	depts := in.DepartmentIDs
	if depts == nil {
		depts = []int{}
	}
	deptBytes, _ := json.Marshal(depts)
	now := nowISO()
	id := uuid.NewString()
	var seq int
	_ = r.db.QueryRow(`SELECT COUNT(1) FROM projects`).Scan(&seq)
	code := fmt.Sprintf("PRF-%d-%03d", time.Now().UTC().Year(), seq+1)
	wm := 0
	if in.WatermarkEnabled {
		wm = 1
	}

	tx, err := r.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(
		`INSERT INTO projects (id, code, name, description, owner_id, owner_name, department_ids_json,
		 watermark_enabled, watermark_text, download_policy, storage_quota_mb, status, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
		id, code, name, strings.TrimSpace(in.Description), user.ID, user.Nickname, string(deptBytes),
		wm, strings.TrimSpace(in.WatermarkText), policy, quotaMB, now, now,
	)
	if err != nil {
		return nil, err
	}
	_, _ = tx.Exec(
		`INSERT OR REPLACE INTO project_members (project_id, user_id, role, nickname, avatar, created_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		id, user.ID, model.RoleProjectLead, user.Nickname, user.Avatar, now,
	)
	for _, m := range in.Members {
		if m.UserID <= 0 || m.UserID == user.ID {
			continue
		}
		role := m.Role
		if role == "" {
			role = model.RoleInternalReviewer
		}
		_, _ = tx.Exec(
			`INSERT OR REPLACE INTO project_members (project_id, user_id, role, nickname, avatar, created_at)
			 VALUES (?, ?, ?, ?, ?, ?)`,
			id, m.UserID, role, m.Nickname, m.Avatar, now,
		)
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	r.WriteAudit(id, user.ID, user.Nickname, "user", "project.create", "project", id, nil, map[string]any{"name": name, "code": code}, "", "")
	return r.GetProject(user, id)
}

type UpdateProjectInput struct {
	Name             *string
	Description      *string
	DepartmentIDs    *[]int
	WatermarkEnabled *bool
	WatermarkText    *string
	DownloadPolicy   *string
	StorageQuotaMB   *int64
	Status           *string
	Members          *[]model.ProjectMember
}

func (r *Repo) UpdateProject(user *model.User, projectID string, in UpdateProjectInput) (*model.Project, error) {
	if !r.CanManageProject(user, projectID) {
		return nil, ErrForbidden
	}
	prev, err := r.GetProject(user, projectID)
	if err != nil {
		return nil, err
	}
	name := prev.Name
	if in.Name != nil && strings.TrimSpace(*in.Name) != "" {
		name = strings.TrimSpace(*in.Name)
	}
	desc := prev.Description
	if in.Description != nil {
		desc = strings.TrimSpace(*in.Description)
	}
	depts := prev.DepartmentIDs
	if in.DepartmentIDs != nil {
		depts = *in.DepartmentIDs
	}
	wm := prev.WatermarkEnabled
	if in.WatermarkEnabled != nil {
		wm = *in.WatermarkEnabled
	}
	wmText := prev.WatermarkText
	if in.WatermarkText != nil {
		wmText = strings.TrimSpace(*in.WatermarkText)
	}
	policy := prev.DownloadPolicy
	if in.DownloadPolicy != nil && (*in.DownloadPolicy == model.DownloadInternalOnly || *in.DownloadPolicy == model.DownloadAllReviewers || *in.DownloadPolicy == model.DownloadDisabled) {
		policy = *in.DownloadPolicy
	}
	quota := prev.StorageQuotaMB
	if in.StorageQuotaMB != nil && *in.StorageQuotaMB > 0 {
		quota = *in.StorageQuotaMB
	}
	status := prev.Status
	if in.Status != nil && (*in.Status == "active" || *in.Status == "archived") {
		status = *in.Status
	}
	deptBytes, _ := json.Marshal(depts)
	wmInt := 0
	if wm {
		wmInt = 1
	}
	now := nowISO()
	tx, err := r.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	_, err = tx.Exec(
		`UPDATE projects SET name=?, description=?, department_ids_json=?, watermark_enabled=?, watermark_text=?,
		 download_policy=?, storage_quota_mb=?, status=?, updated_at=? WHERE id=?`,
		name, desc, string(deptBytes), wmInt, wmText, policy, quota, status, now, projectID,
	)
	if err != nil {
		return nil, err
	}
	if in.Members != nil {
		_, _ = tx.Exec(`DELETE FROM project_members WHERE project_id = ? AND user_id != ?`, projectID, prev.OwnerID)
		for _, m := range *in.Members {
			if m.UserID <= 0 || m.UserID == prev.OwnerID {
				continue
			}
			role := m.Role
			if role == "" {
				role = model.RoleInternalReviewer
			}
			_, _ = tx.Exec(
				`INSERT OR REPLACE INTO project_members (project_id, user_id, role, nickname, avatar, created_at)
				 VALUES (?, ?, ?, ?, ?, ?)`,
				projectID, m.UserID, role, m.Nickname, m.Avatar, now,
			)
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	updated, err := r.GetProject(user, projectID)
	if err == nil {
		r.WriteAudit(projectID, user.ID, user.Nickname, "user", "project.update", "project", projectID, prev, updated, "", "")
	}
	return updated, err
}

// --- Folders ---

func (r *Repo) ListFolders(user *model.User, projectID string) ([]model.Folder, error) {
	if ok, _ := r.HasProjectAccess(user, projectID); !ok {
		return nil, ErrForbidden
	}
	rows, err := r.db.Query(`SELECT id, project_id, parent_id, name, sort_order, created_at FROM folders WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Folder{}
	for rows.Next() {
		var f model.Folder
		if rows.Scan(&f.ID, &f.ProjectID, &f.ParentID, &f.Name, &f.SortOrder, &f.CreatedAt) == nil {
			out = append(out, f)
		}
	}
	return out, nil
}

func (r *Repo) CreateFolder(user *model.User, projectID, parentID, name string) (*model.Folder, error) {
	if ok, _ := r.HasProjectAccess(user, projectID); !ok {
		return nil, ErrForbidden
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, fmt.Errorf("%w: folder name is required", ErrBadRequest)
	}
	f := &model.Folder{
		ID:        uuid.NewString(),
		ProjectID: projectID,
		ParentID:  strings.TrimSpace(parentID),
		Name:      name,
		CreatedAt: nowISO(),
	}
	_, err := r.db.Exec(`INSERT INTO folders (id, project_id, parent_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, 0, ?)`,
		f.ID, f.ProjectID, f.ParentID, f.Name, f.CreatedAt)
	if err != nil {
		return nil, err
	}
	return f, nil
}

// --- Assets & Versions ---

func (r *Repo) ListAssets(user *model.User, projectID, folderID, mediaKind, status, search string) ([]model.Asset, error) {
	q := `SELECT a.id, a.code, a.project_id, p.name, a.folder_id, a.name, a.media_kind,
	      a.latest_version_num, a.status, a.created_by, a.created_by_name, a.created_at, a.updated_at
	      FROM assets a JOIN projects p ON a.project_id = p.id WHERE 1=1`
	var args []any
	if projectID != "" && projectID != "all" {
		q += ` AND a.project_id = ?`
		args = append(args, projectID)
	}
	if folderID != "" && folderID != "all" {
		q += ` AND a.folder_id = ?`
		args = append(args, folderID)
	}
	if mediaKind != "" && mediaKind != "all" {
		q += ` AND a.media_kind = ?`
		args = append(args, mediaKind)
	}
	if status != "" && status != "all" {
		q += ` AND a.status = ?`
		args = append(args, status)
	} else {
		q += ` AND a.status != 'archived'`
	}
	if strings.TrimSpace(search) != "" {
		like := "%" + strings.TrimSpace(search) + "%"
		q += ` AND (a.name LIKE ? OR a.code LIKE ?)`
		args = append(args, like, like)
	}
	q += ` ORDER BY a.updated_at DESC`
	rows, err := r.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var all []model.Asset
	for rows.Next() {
		var a model.Asset
		if err := rows.Scan(&a.ID, &a.Code, &a.ProjectID, &a.ProjectName, &a.FolderID, &a.Name, &a.MediaKind,
			&a.LatestVersionNum, &a.Status, &a.CreatedBy, &a.CreatedByName, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, err
		}
		all = append(all, a)
	}
	_ = rows.Close()

	out := make([]model.Asset, 0, len(all))
	for _, a := range all {
		if ok, _ := r.HasProjectAccess(user, a.ProjectID); !ok {
			continue
		}
		_ = r.db.QueryRow(`SELECT id FROM versions WHERE asset_id = ? ORDER BY version_num DESC LIMIT 1`, a.ID).Scan(&a.LatestVersionID)
		_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE asset_id = ? AND status = 'open'`, a.ID).Scan(&a.OpenAnnotations)
		out = append(out, a)
	}
	return out, nil
}

func (r *Repo) GetAsset(user *model.User, assetID string) (*model.Asset, error) {
	var a model.Asset
	err := r.db.QueryRow(
		`SELECT a.id, a.code, a.project_id, p.name, a.folder_id, a.name, a.media_kind,
		 a.latest_version_num, a.status, a.created_by, a.created_by_name, a.created_at, a.updated_at
		 FROM assets a JOIN projects p ON a.project_id = p.id WHERE a.id = ?`, assetID,
	).Scan(&a.ID, &a.Code, &a.ProjectID, &a.ProjectName, &a.FolderID, &a.Name, &a.MediaKind,
		&a.LatestVersionNum, &a.Status, &a.CreatedBy, &a.CreatedByName, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if ok, _ := r.HasProjectAccess(user, a.ProjectID); !ok {
		return nil, ErrForbidden
	}
	versions, err := r.ListVersions(assetID)
	if err != nil {
		return nil, err
	}
	a.Versions = versions
	if len(versions) > 0 {
		a.LatestVersionID = versions[0].ID
	}
	_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE asset_id = ? AND status = 'open'`, a.ID).Scan(&a.OpenAnnotations)
	return &a, nil
}

func (r *Repo) ListVersions(assetID string) ([]model.Version, error) {
	rows, err := r.db.Query(
		`SELECT id, asset_id, version_num, COALESCE(upload_session_id,''), file_key, original_filename,
		 mime_type, media_kind, size_bytes, sha256, width, height, duration_ms, page_count, pdf_meta_json,
		 status, uploaded_by, uploaded_by_name, notes, created_at
		 FROM versions WHERE asset_id = ? ORDER BY version_num DESC`, assetID,
	)
	if err != nil {
		return nil, err
	}
	out := []model.Version{}
	for rows.Next() {
		var v model.Version
		var pdfJSON string
		if err := rows.Scan(&v.ID, &v.AssetID, &v.VersionNum, &v.UploadSessionID, &v.FileKey, &v.OriginalFilename,
			&v.MimeType, &v.MediaKind, &v.SizeBytes, &v.SHA256, &v.Width, &v.Height, &v.DurationMS, &v.PageCount, &pdfJSON,
			&v.Status, &v.UploadedBy, &v.UploadedByName, &v.Notes, &v.CreatedAt); err != nil {
			_ = rows.Close()
			return nil, err
		}
		_ = json.Unmarshal([]byte(pdfJSON), &v.PDFMeta)
		out = append(out, v)
	}
	_ = rows.Close()

	for i := range out {
		_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE version_id = ? AND status = 'open'`, out[i].ID).Scan(&out[i].OpenAnnotations)
		_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE version_id = ? AND status = 'open' AND is_blocking = 1`, out[i].ID).Scan(&out[i].BlockingCount)
	}
	return out, nil
}

func (r *Repo) GetVersionByID(versionID string) (*model.Version, string, error) {
	var v model.Version
	var pdfJSON, projectID string
	err := r.db.QueryRow(
		`SELECT v.id, v.asset_id, a.project_id, v.version_num, COALESCE(v.upload_session_id,''), v.file_key, v.original_filename,
		 v.mime_type, v.media_kind, v.size_bytes, v.sha256, v.width, v.height, v.duration_ms, v.page_count, v.pdf_meta_json,
		 v.status, v.uploaded_by, v.uploaded_by_name, v.notes, v.created_at
		 FROM versions v JOIN assets a ON v.asset_id = a.id WHERE v.id = ?`, versionID,
	).Scan(&v.ID, &v.AssetID, &projectID, &v.VersionNum, &v.UploadSessionID, &v.FileKey, &v.OriginalFilename,
		&v.MimeType, &v.MediaKind, &v.SizeBytes, &v.SHA256, &v.Width, &v.Height, &v.DurationMS, &v.PageCount, &pdfJSON,
		&v.Status, &v.UploadedBy, &v.UploadedByName, &v.Notes, &v.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", ErrNotFound
	}
	if err != nil {
		return nil, "", err
	}
	_ = json.Unmarshal([]byte(pdfJSON), &v.PDFMeta)
	_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE version_id = ? AND status = 'open'`, v.ID).Scan(&v.OpenAnnotations)
	_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE version_id = ? AND status = 'open' AND is_blocking = 1`, v.ID).Scan(&v.BlockingCount)
	return &v, projectID, nil
}

func (r *Repo) ArchiveAssetsBatch(user *model.User, assetIDs []string) (int, error) {
	now := nowISO()
	archived := 0
	for _, id := range assetIDs {
		var projectID string
		if err := r.db.QueryRow(`SELECT project_id FROM assets WHERE id = ?`, id).Scan(&projectID); err != nil {
			continue
		}
		if !r.CanManageProject(user, projectID) {
			continue
		}
		res, err := r.db.Exec(`UPDATE assets SET status = 'archived', updated_at = ? WHERE id = ?`, now, id)
		if err == nil {
			if n, _ := res.RowsAffected(); n > 0 {
				archived++
				_, _ = r.db.Exec(`UPDATE versions SET status = 'archived' WHERE asset_id = ?`, id)
				_, _ = r.db.Exec(`UPDATE review_rounds SET status = 'archived', updated_at = ? WHERE asset_id = ?`, now, id)
				r.WriteAudit(projectID, user.ID, user.Nickname, "user", "asset.archive", "asset", id, nil, map[string]any{"status": "archived"}, "", "")
			}
		}
	}
	return archived, nil
}

// --- Chunked Resumable Upload & Idempotent Completion ---

type InitUploadInput struct {
	ProjectID      string
	FolderID       string
	AssetID        string
	Filename       string
	MimeType       string
	TotalSize      int64
	ChunkSize      int64
	ExpectedSHA256 string
}

func (r *Repo) InitUploadSession(user *model.User, in InitUploadInput) (*model.UploadSession, error) {
	if ok, _ := r.HasProjectAccess(user, in.ProjectID); !ok {
		return nil, ErrForbidden
	}
	filename := strings.TrimSpace(filepath.Base(in.Filename))
	if filename == "" || filename == "." || filename == "/" {
		return nil, fmt.Errorf("%w: filename is required", ErrBadRequest)
	}
	mediaKind, err := media.ValidateDeclaredUpload(filename, in.MimeType)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrBadRequest, err)
	}
	if in.TotalSize <= 0 {
		return nil, fmt.Errorf("%w: total_size must be positive", ErrBadRequest)
	}
	maxBytes := r.cfg.MaxFileBytes(mediaKind)
	if in.TotalSize > maxBytes {
		return nil, fmt.Errorf("%w: max %d bytes for %s", ErrFileTooLarge, maxBytes, mediaKind)
	}
	st, err := r.GetStorageStatus()
	if err != nil {
		return nil, err
	}
	if st.QuotaBytes > 0 && st.UsedBytes+in.TotalSize > st.QuotaBytes {
		return nil, ErrQuotaExceeded
	}
	// Also check project-level quota
	var projQuotaMB int64
	if err := r.db.QueryRow(`SELECT storage_quota_mb FROM projects WHERE id = ?`, in.ProjectID).Scan(&projQuotaMB); err == nil && projQuotaMB > 0 {
		var projUsed sql.NullInt64
		_ = r.db.QueryRow(`SELECT COALESCE(SUM(v.size_bytes), 0) FROM versions v JOIN assets a ON v.asset_id = a.id WHERE a.project_id = ?`, in.ProjectID).Scan(&projUsed)
		if projUsed.Int64+in.TotalSize > projQuotaMB*1024*1024 {
			return nil, ErrQuotaExceeded
		}
	}

	chunkSize := in.ChunkSize
	if chunkSize <= 0 || chunkSize > 10*1024*1024 {
		chunkSize = 2 * 1024 * 1024 // 2 MB default
	}
	totalChunks := int((in.TotalSize + chunkSize - 1) / chunkSize)
	if totalChunks < 1 {
		totalChunks = 1
	}

	// Suggest attaching to an existing asset by normalized filename if no explicit asset_id given
	var suggestedID, suggestedName string
	var suggestedNextVer int
	if in.AssetID == "" {
		norm := media.NormalizeAssetBaseName(filename)
		if norm != "" {
			var latestNum int
			err := r.db.QueryRow(
				`SELECT id, name, latest_version_num FROM assets
				 WHERE project_id = ? AND normalized_name = ? AND media_kind = ? AND status != 'archived'
				 ORDER BY updated_at DESC LIMIT 1`,
				in.ProjectID, norm, mediaKind,
			).Scan(&suggestedID, &suggestedName, &latestNum)
			if err == nil && suggestedID != "" {
				suggestedNextVer = latestNum + 1
			}
		}
	}

	sessionID := uuid.NewString()
	tempPath := filepath.Join(r.cfg.DataDir, "uploads", sessionID+".part")
	f, err := os.Create(tempPath)
	if err != nil {
		return nil, err
	}
	_ = f.Close()

	now := time.Now().UTC()
	sess := &model.UploadSession{
		ID:                 sessionID,
		ProjectID:          in.ProjectID,
		FolderID:           strings.TrimSpace(in.FolderID),
		AssetID:            strings.TrimSpace(in.AssetID),
		SuggestedAssetID:   suggestedID,
		SuggestedAssetName: suggestedName,
		SuggestedNextVer:   suggestedNextVer,
		Filename:           filename,
		MimeType:           strings.TrimSpace(in.MimeType),
		MediaKind:          mediaKind,
		TotalSize:          in.TotalSize,
		ChunkSize:          chunkSize,
		TotalChunks:        totalChunks,
		ReceivedChunks:     []int{},
		ExpectedSHA256:     strings.ToLower(strings.TrimSpace(in.ExpectedSHA256)),
		TempPath:           tempPath,
		Status:             "open",
		CreatedBy:          user.ID,
		CreatedAt:          now.Format(time.RFC3339),
		ExpiresAt:          now.Add(24 * time.Hour).Format(time.RFC3339),
	}

	_, err = r.db.Exec(
		`INSERT INTO upload_sessions (id, project_id, folder_id, asset_id, suggested_asset_id, filename, mime_type, media_kind,
		 total_size, chunk_size, total_chunks, received_chunks_json, expected_sha256, temp_path, status, created_by, created_at, expires_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, 'open', ?, ?, ?)`,
		sess.ID, sess.ProjectID, sess.FolderID, sess.AssetID, sess.SuggestedAssetID, sess.Filename, sess.MimeType, sess.MediaKind,
		sess.TotalSize, sess.ChunkSize, sess.TotalChunks, sess.ExpectedSHA256, sess.TempPath, sess.CreatedBy, sess.CreatedAt, sess.ExpiresAt,
	)
	if err != nil {
		_ = os.Remove(tempPath)
		return nil, err
	}
	return sess, nil
}

func (r *Repo) GetUploadSession(user *model.User, sessionID string) (*model.UploadSession, error) {
	var s model.UploadSession
	var chunksJSON string
	err := r.db.QueryRow(
		`SELECT id, project_id, folder_id, asset_id, suggested_asset_id, filename, mime_type, media_kind,
		 total_size, chunk_size, total_chunks, received_chunks_json, expected_sha256, temp_path, status,
		 completed_version_id, created_by, created_at, expires_at
		 FROM upload_sessions WHERE id = ?`, sessionID,
	).Scan(&s.ID, &s.ProjectID, &s.FolderID, &s.AssetID, &s.SuggestedAssetID, &s.Filename, &s.MimeType, &s.MediaKind,
		&s.TotalSize, &s.ChunkSize, &s.TotalChunks, &chunksJSON, &s.ExpectedSHA256, &s.TempPath, &s.Status,
		&s.CompletedVersionID, &s.CreatedBy, &s.CreatedAt, &s.ExpiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if ok, _ := r.HasProjectAccess(user, s.ProjectID); !ok {
		return nil, ErrForbidden
	}
	_ = json.Unmarshal([]byte(chunksJSON), &s.ReceivedChunks)
	if s.ReceivedChunks == nil {
		s.ReceivedChunks = []int{}
	}
	return &s, nil
}

func (r *Repo) UploadChunk(user *model.User, sessionID string, chunkIndex int, data []byte) (*model.UploadSession, error) {
	sess, err := r.GetUploadSession(user, sessionID)
	if err != nil {
		return nil, err
	}
	if sess.Status == "completed" {
		return sess, nil
	}
	if sess.Status != "open" {
		return nil, fmt.Errorf("%w: upload session is %s", ErrConflict, sess.Status)
	}
	if chunkIndex < 0 || chunkIndex >= sess.TotalChunks {
		return nil, fmt.Errorf("%w: invalid chunk index %d", ErrBadRequest, chunkIndex)
	}
	if int64(len(data)) > sess.ChunkSize {
		return nil, fmt.Errorf("%w: chunk exceeds configured chunk_size", ErrBadRequest)
	}
	// Early magic-byte check on chunk 0 to reject disguised HTML/SVG immediately
	if chunkIndex == 0 {
		if _, _, err := media.SniffBytes(data); err != nil {
			_ = os.Remove(sess.TempPath)
			_, _ = r.db.Exec(`UPDATE upload_sessions SET status = 'aborted' WHERE id = ?`, sess.ID)
			return nil, fmt.Errorf("%w: %v", ErrBadRequest, err)
		}
	}

	offset := int64(chunkIndex) * sess.ChunkSize
	if offset+int64(len(data)) > sess.TotalSize {
		return nil, fmt.Errorf("%w: chunk exceeds declared total_size", ErrBadRequest)
	}

	f, err := os.OpenFile(sess.TempPath, os.O_WRONLY|os.O_CREATE, 0o644)
	if err != nil {
		return nil, err
	}
	_, wErr := f.WriteAt(data, offset)
	_ = f.Close()
	if wErr != nil {
		return nil, wErr
	}

	if !slices.Contains(sess.ReceivedChunks, chunkIndex) {
		sess.ReceivedChunks = append(sess.ReceivedChunks, chunkIndex)
		slices.Sort(sess.ReceivedChunks)
		b, _ := json.Marshal(sess.ReceivedChunks)
		_, err = r.db.Exec(`UPDATE upload_sessions SET received_chunks_json = ? WHERE id = ? AND status = 'open'`, string(b), sess.ID)
		if err != nil {
			return nil, err
		}
	}
	return sess, nil
}

type CompleteUploadInput struct {
	AttachAssetID       string
	AssetName           string
	FolderID            string
	Notes               string
	DurationMS          int64
	Width               int
	Height              int
	PDFMeta             []model.PDFPageMeta
	CarryOverOpen       bool
}

// CompleteUploadSession verifies total size, SHA-256, and magic bytes, and idempotently commits a single version.
// Calling CompleteUploadSession multiple times or concurrently on the same session NEVER creates duplicate versions.
func (r *Repo) CompleteUploadSession(user *model.User, sessionID string, in CompleteUploadInput) (*model.Asset, *model.Version, error) {
	// Serialize completion attempts so concurrent callers on the same session cleanly hit the idempotent completed state
	// without racing on the temporary upload file or SQLite single-connection pool.
	r.completeMu.Lock()
	defer r.completeMu.Unlock()

	sess, err := r.GetUploadSession(user, sessionID)
	if err != nil {
		return nil, nil, err
	}
	// Fast idempotent return if already completed
	if sess.Status == "completed" && sess.CompletedVersionID != "" {
		v, _, err := r.GetVersionByID(sess.CompletedVersionID)
		if err != nil {
			return nil, nil, err
		}
		a, err := r.GetAsset(user, v.AssetID)
		return a, v, err
	}
	if sess.Status != "open" {
		return nil, nil, fmt.Errorf("%w: upload session is %s", ErrConflict, sess.Status)
	}
	if len(sess.ReceivedChunks) < sess.TotalChunks {
		return nil, nil, fmt.Errorf("%w: missing chunks (%d/%d received)", ErrBadRequest, len(sess.ReceivedChunks), sess.TotalChunks)
	}

	info, err := os.Stat(sess.TempPath)
	if err != nil {
		return nil, nil, fmt.Errorf("temp upload file missing: %w", err)
	}
	if info.Size() != sess.TotalSize {
		return nil, nil, fmt.Errorf("%w: size mismatch (got %d, expected %d)", ErrBadRequest, info.Size(), sess.TotalSize)
	}

	// Verify magic bytes & probe dimensions/PDF meta
	mimeType, mediaKind, width, height, pageCount, pdfMeta, err := media.ProbeFile(sess.TempPath)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %v", ErrBadRequest, err)
	}
	if in.Width > 0 && width == 0 {
		width = in.Width
	}
	if in.Height > 0 && height == 0 {
		height = in.Height
	}
	if len(in.PDFMeta) > 0 {
		pdfMeta = in.PDFMeta
		pageCount = len(in.PDFMeta)
		if in.PDFMeta[0].Width > 0 {
			width = int(in.PDFMeta[0].Width)
			height = int(in.PDFMeta[0].Height)
		}
	}

	// Compute SHA-256
	tf, err := os.Open(sess.TempPath)
	if err != nil {
		return nil, nil, err
	}
	h := sha256.New()
	if _, err := io.Copy(h, tf); err != nil {
		_ = tf.Close()
		return nil, nil, err
	}
	_ = tf.Close()
	actualSHA := hex.EncodeToString(h.Sum(nil))
	if sess.ExpectedSHA256 != "" && !strings.EqualFold(actualSHA, sess.ExpectedSHA256) {
		return nil, nil, fmt.Errorf("%w: sha256 mismatch", ErrBadRequest)
	}

	// Move blob into isolated blob directory with random file key
	fileKey := uuid.NewString() + filepath.Ext(strings.ToLower(sess.Filename))
	destPath := r.BlobPath(fileKey)
	if err := moveFile(sess.TempPath, destPath); err != nil {
		return nil, nil, err
	}

	pdfMetaBytes, _ := json.Marshal(pdfMeta)
	if len(pdfMeta) == 0 {
		pdfMetaBytes = []byte("[]")
	}

	// Short SQLite write transaction with UNIQUE(upload_session_id) idempotency guard
	tx, err := r.db.Begin()
	if err != nil {
		_ = os.Remove(destPath)
		return nil, nil, err
	}
	defer func() { _ = tx.Rollback() }()

	// Re-check inside transaction in case of concurrent complete call
	var curStatus, curVerID string
	if err := tx.QueryRow(`SELECT status, completed_version_id FROM upload_sessions WHERE id = ?`, sess.ID).Scan(&curStatus, &curVerID); err != nil {
		_ = os.Remove(destPath)
		return nil, nil, err
	}
	if curStatus == "completed" && curVerID != "" {
		_ = os.Remove(destPath)
		_ = tx.Rollback()
		v, _, err := r.GetVersionByID(curVerID)
		if err != nil {
			return nil, nil, err
		}
		a, err := r.GetAsset(user, v.AssetID)
		return a, v, err
	}

	now := nowISO()
	assetID := strings.TrimSpace(in.AttachAssetID)
	if assetID == "" {
		assetID = sess.AssetID
	}
	var prevVersionID string
	var prevW, prevH, prevPages int
	var prevDurationMS int64
	versionNum := 1

	if assetID != "" {
		var existingProjID string
		var latestNum int
		err := tx.QueryRow(`SELECT project_id, latest_version_num FROM assets WHERE id = ?`, assetID).Scan(&existingProjID, &latestNum)
		if err != nil || existingProjID != sess.ProjectID {
			_ = os.Remove(destPath)
			return nil, nil, fmt.Errorf("%w: target asset not found in project", ErrBadRequest)
		}
		_ = tx.QueryRow(
			`SELECT id, width, height, page_count, duration_ms FROM versions WHERE asset_id = ? ORDER BY version_num DESC LIMIT 1`,
			assetID,
		).Scan(&prevVersionID, &prevW, &prevH, &prevPages, &prevDurationMS)
		versionNum = latestNum + 1
		_, err = tx.Exec(`UPDATE assets SET latest_version_num = ?, status = 'ready', updated_at = ? WHERE id = ?`, versionNum, now, assetID)
		if err != nil {
			_ = os.Remove(destPath)
			return nil, nil, err
		}
	} else {
		assetID = uuid.NewString()
		assetName := strings.TrimSpace(in.AssetName)
		if assetName == "" {
			assetName = strings.TrimSuffix(sess.Filename, filepath.Ext(sess.Filename))
		}
		folderID := strings.TrimSpace(in.FolderID)
		if folderID == "" {
			folderID = sess.FolderID
		}
		var cnt int
		_ = tx.QueryRow(`SELECT COUNT(1) FROM assets`).Scan(&cnt)
		code := fmt.Sprintf("AST-%04d", cnt+1)
		norm := media.NormalizeAssetBaseName(sess.Filename)
		_, err = tx.Exec(
			`INSERT INTO assets (id, code, project_id, folder_id, name, normalized_name, media_kind, latest_version_num, status, created_by, created_by_name, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'ready', ?, ?, ?, ?)`,
			assetID, code, sess.ProjectID, folderID, assetName, norm, mediaKind, user.ID, user.Nickname, now, now,
		)
		if err != nil {
			_ = os.Remove(destPath)
			return nil, nil, err
		}
	}

	versionID := uuid.NewString()
	_, err = tx.Exec(
		`INSERT INTO versions (id, asset_id, version_num, upload_session_id, file_key, original_filename, mime_type, media_kind,
		 size_bytes, sha256, width, height, duration_ms, page_count, pdf_meta_json, status, uploaded_by, uploaded_by_name, notes, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, ?, ?)`,
		versionID, assetID, versionNum, sess.ID, fileKey, sess.Filename, mimeType, mediaKind,
		sess.TotalSize, actualSHA, width, height, in.DurationMS, pageCount, string(pdfMetaBytes),
		user.ID, user.Nickname, strings.TrimSpace(in.Notes), now,
	)
	if err != nil {
		_ = tx.Rollback()
		_ = os.Remove(destPath)
		// If unique constraint on upload_session_id tripped, return existing version
		var existingVID string
		if qErr := r.db.QueryRow(`SELECT id FROM versions WHERE upload_session_id = ?`, sess.ID).Scan(&existingVID); qErr == nil && existingVID != "" {
			v, _, _ := r.GetVersionByID(existingVID)
			a, _ := r.GetAsset(user, v.AssetID)
			return a, v, nil
		}
		return nil, nil, err
	}

	_, err = tx.Exec(`UPDATE upload_sessions SET status = 'completed', completed_version_id = ? WHERE id = ?`, versionID, sess.ID)
	if err != nil {
		_ = os.Remove(destPath)
		return nil, nil, err
	}

	// Optionally carry over unresolved annotations from previous version, flagging mismatch as needs_reposition
	if in.CarryOverOpen && prevVersionID != "" {
		if err := r.carryOverTx(tx, assetID, prevVersionID, versionID, mediaKind, prevW, prevH, prevPages, prevDurationMS, width, height, pageCount, in.DurationMS, now); err != nil {
			return nil, nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		_ = os.Remove(destPath)
		return nil, nil, err
	}

	r.WriteAudit(sess.ProjectID, user.ID, user.Nickname, "user", "version.upload", "version", versionID, nil, map[string]any{
		"asset_id":    assetID,
		"version_num": versionNum,
		"sha256":      actualSHA,
		"size_bytes":  sess.TotalSize,
	}, in.Notes, "")

	v, _, err := r.GetVersionByID(versionID)
	if err != nil {
		return nil, nil, err
	}
	a, err := r.GetAsset(user, assetID)
	return a, v, err
}

func (r *Repo) carryOverTx(
	tx *sql.Tx,
	assetID, fromVersionID, toVersionID, mediaKind string,
	prevW, prevH, prevPages int, prevDurationMS int64,
	newW, newH, newPages int, newDurationMS int64,
	now string,
) error {
	rows, err := tx.Query(
		`SELECT id, author_id, author_name, author_avatar, is_guest_author, visibility, shape_type, page_num,
		 x, y, w, h, points_json, pdf_rotation, pdf_crop_box_json, time_start_ms, time_end_ms, body,
		 is_blocking, assignee_id, assignee_name, linked_task_id
		 FROM annotations WHERE version_id = ? AND status = 'open' ORDER BY number ASC`,
		fromVersionID,
	)
	if err != nil {
		return err
	}
	type carried struct {
		origID, authorName, authorAvatar, visibility, shapeType, pointsJSON, cropJSON, body, assigneeName string
		authorID, assigneeID, linkedTaskID                                                                int64
		isGuest, pageNum, pdfRot, isBlocking                                                              int
		x, y, w, h                                                                                        float64
		t0, t1                                                                                            sql.NullInt64
	}
	var list []carried
	for rows.Next() {
		var c carried
		if err := rows.Scan(&c.origID, &c.authorID, &c.authorName, &c.authorAvatar, &c.isGuest, &c.visibility, &c.shapeType, &c.pageNum,
			&c.x, &c.y, &c.w, &c.h, &c.pointsJSON, &c.pdfRot, &c.cropJSON, &c.t0, &c.t1, &c.body,
			&c.isBlocking, &c.assigneeID, &c.assigneeName, &c.linkedTaskID); err != nil {
			_ = rows.Close()
			return err
		}
		list = append(list, c)
	}
	_ = rows.Close()

	var maxNum int
	_ = tx.QueryRow(`SELECT COALESCE(MAX(number), 0) FROM annotations WHERE version_id = ?`, toVersionID).Scan(&maxNum)

	for _, c := range list {
		// Prevent carrying over the same original annotation twice
		var exists int
		_ = tx.QueryRow(`SELECT COUNT(1) FROM annotations WHERE version_id = ? AND carried_from_annotation_id = ?`, toVersionID, c.origID).Scan(&exists)
		if exists > 0 {
			continue
		}
		var t0Ptr, t1Ptr *int64
		if c.t0.Valid {
			v := c.t0.Int64
			t0Ptr = &v
		}
		if c.t1.Valid {
			v := c.t1.Int64
			t1Ptr = &v
		}
		needsRep, reason := coords.EvaluateCarryOver(mediaKind, prevW, prevH, prevPages, prevDurationMS, newW, newH, newPages, newDurationMS, c.pageNum, t0Ptr, t1Ptr)
		repInt := 0
		if needsRep {
			repInt = 1
		}
		maxNum++
		_, err := tx.Exec(
			`INSERT INTO annotations (id, asset_id, version_id, round_id, number, author_id, author_name, author_avatar, is_guest_author,
			 visibility, shape_type, page_num, x, y, w, h, points_json, pdf_rotation, pdf_crop_box_json, time_start_ms, time_end_ms,
			 body, status, is_blocking, assignee_id, assignee_name, linked_task_id, carried_from_annotation_id, needs_reposition, reposition_reason,
			 created_at, updated_at)
			 VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			uuid.NewString(), assetID, toVersionID, maxNum, c.authorID, c.authorName, c.authorAvatar, c.isGuest,
			c.visibility, c.shapeType, c.pageNum, c.x, c.y, c.w, c.h, c.pointsJSON, c.pdfRot, c.cropJSON, c.t0, c.t1,
			c.body, c.isBlocking, c.assigneeID, c.assigneeName, c.linkedTaskID, c.origID, repInt, reason,
			now, now,
		)
		if err != nil {
			return err
		}
	}
	return nil
}

// CarryOverAnnotations allows explicit carry-over from an older version to a target version.
func (r *Repo) CarryOverAnnotations(user *model.User, targetVersionID, sourceVersionID string) ([]model.Annotation, error) {
	dst, projectID, err := r.GetVersionByID(targetVersionID)
	if err != nil {
		return nil, err
	}
	if ok, _ := r.HasProjectAccess(user, projectID); !ok {
		return nil, ErrForbidden
	}
	if dst.Status == model.StatusLocked {
		return nil, ErrVersionLocked
	}
	src, _, err := r.GetVersionByID(sourceVersionID)
	if err != nil {
		return nil, err
	}
	if src.AssetID != dst.AssetID {
		return nil, fmt.Errorf("%w: versions belong to different assets", ErrBadRequest)
	}
	tx, err := r.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	if err := r.carryOverTx(tx, dst.AssetID, src.ID, dst.ID, dst.MediaKind,
		src.Width, src.Height, src.PageCount, src.DurationMS,
		dst.Width, dst.Height, dst.PageCount, dst.DurationMS, nowISO()); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	r.WriteAudit(projectID, user.ID, user.Nickname, "user", "annotations.carry_over", "version", dst.ID, map[string]any{"from_version": src.ID}, map[string]any{"to_version": dst.ID}, "", "")
	return r.ListAnnotations(dst.ID, true, "", "", 0)
}

func moveFile(src, dst string) error {
	if err := os.Rename(src, dst); err == nil {
		return nil
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		_ = os.Remove(dst)
		return err
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(dst)
		return err
	}
	_ = os.Remove(src)
	return nil
}

// --- Annotations & Replies ---

// ListAnnotations lists annotations for a version.
// CRITICAL SECURITY INVARIANT: when includeInternal == false (external guest / share export),
// SQL strictly enforces `AND visibility = 'external'` so internal notes can NEVER leak.
func (r *Repo) ListAnnotations(versionID string, includeInternal bool, statusFilter, visibilityFilter string, assigneeID int64) ([]model.Annotation, error) {
	q := `SELECT id, asset_id, version_id, round_id, number, author_id, author_name, author_avatar, is_guest_author,
	      visibility, shape_type, page_num, x, y, w, h, points_json, pdf_rotation, pdf_crop_box_json,
	      time_start_ms, time_end_ms, body, status, is_blocking, assignee_id, assignee_name, linked_task_id,
	      carried_from_annotation_id, needs_reposition, reposition_reason, attachment_name, created_at, updated_at
	      FROM annotations WHERE version_id = ?`
	args := []any{versionID}
	if !includeInternal {
		q += ` AND visibility = 'external'`
	} else if visibilityFilter == model.VisibilityInternal || visibilityFilter == model.VisibilityExternal {
		q += ` AND visibility = ?`
		args = append(args, visibilityFilter)
	}
	if statusFilter == "open" || statusFilter == "resolved" {
		q += ` AND status = ?`
		args = append(args, statusFilter)
	}
	if assigneeID > 0 {
		q += ` AND assignee_id = ?`
		args = append(args, assigneeID)
	}
	q += ` ORDER BY number ASC`

	rows, err := r.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.Annotation{}
	for rows.Next() {
		var a model.Annotation
		var isGuest, isBlocking, needsRep int
		var ptsJSON, cropJSON string
		var t0, t1 sql.NullInt64
		if err := rows.Scan(&a.ID, &a.AssetID, &a.VersionID, &a.RoundID, &a.Number, &a.AuthorID, &a.AuthorName, &a.AuthorAvatar, &isGuest,
			&a.Visibility, &a.ShapeType, &a.PageNum, &a.X, &a.Y, &a.W, &a.H, &ptsJSON, &a.PDFRotation, &cropJSON,
			&t0, &t1, &a.Body, &a.Status, &isBlocking, &a.AssigneeID, &a.AssigneeName, &a.LinkedTaskID,
			&a.CarriedFromAnnotationID, &needsRep, &a.RepositionReason, &a.AttachmentName, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, err
		}
		a.IsGuestAuthor = isGuest != 0
		a.IsBlocking = isBlocking != 0
		a.NeedsReposition = needsRep != 0
		_ = json.Unmarshal([]byte(ptsJSON), &a.Points)
		_ = json.Unmarshal([]byte(cropJSON), &a.PDFCropBox)
		if t0.Valid {
			v := t0.Int64
			a.TimeStartMS = &v
		}
		if t1.Valid {
			v := t1.Int64
			a.TimeEndMS = &v
		}
		a.Replies = []model.AnnotationReply{}
		out = append(out, a)
	}
	_ = rows.Close()

	for i := range out {
		out[i].Replies = r.listReplies(out[i].ID)
	}
	return out, nil
}

func (r *Repo) listReplies(annotationID string) []model.AnnotationReply {
	rows, err := r.db.Query(
		`SELECT id, annotation_id, author_id, author_name, author_avatar, is_guest_author, body, mentions_json, created_at
		 FROM annotation_replies WHERE annotation_id = ? ORDER BY created_at ASC`, annotationID,
	)
	if err != nil {
		return []model.AnnotationReply{}
	}
	defer rows.Close()
	out := []model.AnnotationReply{}
	for rows.Next() {
		var rep model.AnnotationReply
		var isGuest int
		var mJSON string
		if rows.Scan(&rep.ID, &rep.AnnotationID, &rep.AuthorID, &rep.AuthorName, &rep.AuthorAvatar, &isGuest, &rep.Body, &mJSON, &rep.CreatedAt) == nil {
			rep.IsGuestAuthor = isGuest != 0
			_ = json.Unmarshal([]byte(mJSON), &rep.Mentions)
			out = append(out, rep)
		}
	}
	return out
}

type CreateAnnotationInput struct {
	VersionID      string
	RoundID        string
	Visibility     string
	ShapeType      string
	PageNum        int
	X              float64
	Y              float64
	W              float64
	H              float64
	Points         []model.Point
	PDFRotation    int
	PDFCropBox     []float64
	TimeStartMS    *int64
	TimeEndMS      *int64
	Body           string
	IsBlocking     bool
	AssigneeID     int64
	AssigneeName   string
	AttachmentName string
}

func (r *Repo) CreateAnnotation(actorID int64, actorName, actorAvatar string, isGuest bool, in CreateAnnotationInput) (*model.Annotation, error) {
	v, projectID, err := r.GetVersionByID(in.VersionID)
	if err != nil {
		return nil, err
	}
	if v.Status == model.StatusLocked || v.Status == model.StatusArchived {
		return nil, ErrVersionLocked
	}
	body := strings.TrimSpace(in.Body)
	if body == "" {
		return nil, fmt.Errorf("%w: annotation body is required", ErrBadRequest)
	}
	vis := in.Visibility
	if isGuest {
		// External guests can ONLY create external annotations
		vis = model.VisibilityExternal
	} else if vis != model.VisibilityInternal && vis != model.VisibilityExternal {
		vis = model.VisibilityExternal
	}
	shape := in.ShapeType
	if shape != model.ShapePoint && shape != model.ShapeRect && shape != model.ShapeArrow && shape != model.ShapeFreehand {
		shape = model.ShapePoint
	}
	pageNum := in.PageNum
	if pageNum < 1 {
		pageNum = 1
	}
	ptsBytes, _ := json.Marshal(in.Points)
	if len(in.Points) == 0 {
		ptsBytes = []byte("[]")
	}
	cropBytes, _ := json.Marshal(in.PDFCropBox)
	if len(in.PDFCropBox) == 0 {
		cropBytes = []byte("[]")
	}

	tx, err := r.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	var maxNum int
	_ = tx.QueryRow(`SELECT COALESCE(MAX(number), 0) FROM annotations WHERE version_id = ?`, v.ID).Scan(&maxNum)
	num := maxNum + 1
	id := uuid.NewString()
	now := nowISO()
	guestInt := 0
	if isGuest {
		guestInt = 1
	}
	blockInt := 0
	if in.IsBlocking {
		blockInt = 1
	}

	var t0, t1 sql.NullInt64
	if in.TimeStartMS != nil {
		t0 = sql.NullInt64{Int64: *in.TimeStartMS, Valid: true}
	}
	if in.TimeEndMS != nil {
		t1 = sql.NullInt64{Int64: *in.TimeEndMS, Valid: true}
	}

	_, err = tx.Exec(
		`INSERT INTO annotations (id, asset_id, version_id, round_id, number, author_id, author_name, author_avatar, is_guest_author,
		 visibility, shape_type, page_num, x, y, w, h, points_json, pdf_rotation, pdf_crop_box_json, time_start_ms, time_end_ms,
		 body, status, is_blocking, assignee_id, assignee_name, attachment_name, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`,
		id, v.AssetID, v.ID, in.RoundID, num, actorID, actorName, actorAvatar, guestInt,
		vis, shape, pageNum, in.X, in.Y, in.W, in.H, string(ptsBytes), coords.NormalizeRotation(in.PDFRotation), string(cropBytes),
		t0, t1, body, blockInt, in.AssigneeID, strings.TrimSpace(in.AssigneeName), strings.TrimSpace(in.AttachmentName), now, now,
	)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	actorType := "user"
	if isGuest {
		actorType = "guest"
	}
	r.WriteAudit(projectID, actorID, actorName, actorType, "annotation.create", "annotation", id, nil, map[string]any{
		"version_id": v.ID, "number": num, "visibility": vis, "shape_type": shape, "is_blocking": in.IsBlocking,
	}, "", "")

	return r.GetAnnotationByID(id)
}

func (r *Repo) GetAnnotationByID(id string) (*model.Annotation, error) {
	var a model.Annotation
	var isGuest, isBlocking, needsRep int
	var ptsJSON, cropJSON string
	var t0, t1 sql.NullInt64
	err := r.db.QueryRow(
		`SELECT id, asset_id, version_id, round_id, number, author_id, author_name, author_avatar, is_guest_author,
		 visibility, shape_type, page_num, x, y, w, h, points_json, pdf_rotation, pdf_crop_box_json,
		 time_start_ms, time_end_ms, body, status, is_blocking, assignee_id, assignee_name, linked_task_id,
		 carried_from_annotation_id, needs_reposition, reposition_reason, attachment_name, created_at, updated_at
		 FROM annotations WHERE id = ?`, id,
	).Scan(&a.ID, &a.AssetID, &a.VersionID, &a.RoundID, &a.Number, &a.AuthorID, &a.AuthorName, &a.AuthorAvatar, &isGuest,
		&a.Visibility, &a.ShapeType, &a.PageNum, &a.X, &a.Y, &a.W, &a.H, &ptsJSON, &a.PDFRotation, &cropJSON,
		&t0, &t1, &a.Body, &a.Status, &isBlocking, &a.AssigneeID, &a.AssigneeName, &a.LinkedTaskID,
		&a.CarriedFromAnnotationID, &needsRep, &a.RepositionReason, &a.AttachmentName, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	a.IsGuestAuthor = isGuest != 0
	a.IsBlocking = isBlocking != 0
	a.NeedsReposition = needsRep != 0
	_ = json.Unmarshal([]byte(ptsJSON), &a.Points)
	_ = json.Unmarshal([]byte(cropJSON), &a.PDFCropBox)
	if t0.Valid {
		v := t0.Int64
		a.TimeStartMS = &v
	}
	if t1.Valid {
		v := t1.Int64
		a.TimeEndMS = &v
	}
	a.Replies = r.listReplies(a.ID)
	return &a, nil
}

type UpdateAnnotationInput struct {
	Body            *string
	Status          *string
	Visibility      *string
	IsBlocking      *bool
	AssigneeID      *int64
	AssigneeName    *string
	LinkedTaskID    *int64
	X               *float64
	Y               *float64
	W               *float64
	H               *float64
	TimeStartMS     *int64
	TimeEndMS       *int64
	NeedsReposition *bool
}

func (r *Repo) UpdateAnnotation(user *model.User, annotationID string, in UpdateAnnotationInput) (*model.Annotation, error) {
	prev, err := r.GetAnnotationByID(annotationID)
	if err != nil {
		return nil, err
	}
	v, projectID, err := r.GetVersionByID(prev.VersionID)
	if err != nil {
		return nil, err
	}
	if ok, _ := r.HasProjectAccess(user, projectID); !ok {
		return nil, ErrForbidden
	}
	if v.Status == model.StatusLocked {
		return nil, ErrVersionLocked
	}
	body := prev.Body
	if in.Body != nil && strings.TrimSpace(*in.Body) != "" {
		body = strings.TrimSpace(*in.Body)
	}
	status := prev.Status
	if in.Status != nil && (*in.Status == "open" || *in.Status == "resolved") {
		status = *in.Status
	}
	vis := prev.Visibility
	if in.Visibility != nil && (*in.Visibility == model.VisibilityInternal || *in.Visibility == model.VisibilityExternal) {
		vis = *in.Visibility
	}
	blocking := prev.IsBlocking
	if in.IsBlocking != nil {
		blocking = *in.IsBlocking
	}
	assigneeID := prev.AssigneeID
	assigneeName := prev.AssigneeName
	if in.AssigneeID != nil {
		assigneeID = *in.AssigneeID
	}
	if in.AssigneeName != nil {
		assigneeName = strings.TrimSpace(*in.AssigneeName)
	}
	linkedTaskID := prev.LinkedTaskID
	if in.LinkedTaskID != nil {
		linkedTaskID = *in.LinkedTaskID
	}
	x, y, w, h := prev.X, prev.Y, prev.W, prev.H
	if in.X != nil {
		x = *in.X
	}
	if in.Y != nil {
		y = *in.Y
	}
	if in.W != nil {
		w = *in.W
	}
	if in.H != nil {
		h = *in.H
	}
	needsRep := prev.NeedsReposition
	repReason := prev.RepositionReason
	if in.NeedsReposition != nil {
		needsRep = *in.NeedsReposition
		if !needsRep {
			repReason = ""
		}
	}
	var t0, t1 sql.NullInt64
	if in.TimeStartMS != nil {
		t0 = sql.NullInt64{Int64: *in.TimeStartMS, Valid: true}
	} else if prev.TimeStartMS != nil {
		t0 = sql.NullInt64{Int64: *prev.TimeStartMS, Valid: true}
	}
	if in.TimeEndMS != nil {
		t1 = sql.NullInt64{Int64: *in.TimeEndMS, Valid: true}
	} else if prev.TimeEndMS != nil {
		t1 = sql.NullInt64{Int64: *prev.TimeEndMS, Valid: true}
	}

	bInt, rInt := 0, 0
	if blocking {
		bInt = 1
	}
	if needsRep {
		rInt = 1
	}
	_, err = r.db.Exec(
		`UPDATE annotations SET body=?, status=?, visibility=?, is_blocking=?, assignee_id=?, assignee_name=?,
		 linked_task_id=?, x=?, y=?, w=?, h=?, time_start_ms=?, time_end_ms=?, needs_reposition=?, reposition_reason=?, updated_at=?
		 WHERE id=?`,
		body, status, vis, bInt, assigneeID, assigneeName, linkedTaskID, x, y, w, h, t0, t1, rInt, repReason, nowISO(), annotationID,
	)
	if err != nil {
		return nil, err
	}
	updated, err := r.GetAnnotationByID(annotationID)
	if err == nil {
		r.WriteAudit(projectID, user.ID, user.Nickname, "user", "annotation.update", "annotation", annotationID,
			map[string]any{"status": prev.Status, "assignee_id": prev.AssigneeID},
			map[string]any{"status": updated.Status, "assignee_id": updated.AssigneeID, "needs_reposition": updated.NeedsReposition}, "", "")
	}
	return updated, err
}

func (r *Repo) BatchAssignAnnotations(user *model.User, annotationIDs []string, assigneeID int64, assigneeName string) (int, error) {
	updated := 0
	now := nowISO()
	for _, id := range annotationIDs {
		a, err := r.GetAnnotationByID(id)
		if err != nil {
			continue
		}
		v, projectID, err := r.GetVersionByID(a.VersionID)
		if err != nil || v.Status == model.StatusLocked {
			continue
		}
		if ok, _ := r.HasProjectAccess(user, projectID); !ok {
			continue
		}
		if _, err := r.db.Exec(`UPDATE annotations SET assignee_id=?, assignee_name=?, updated_at=? WHERE id=?`,
			assigneeID, strings.TrimSpace(assigneeName), now, id); err == nil {
			updated++
		}
	}
	return updated, nil
}

func (r *Repo) AddAnnotationReply(actorID int64, actorName, actorAvatar string, isGuest bool, annotationID, body string, mentions []int64) (*model.AnnotationReply, error) {
	a, err := r.GetAnnotationByID(annotationID)
	if err != nil {
		return nil, err
	}
	if isGuest && a.Visibility != model.VisibilityExternal {
		return nil, ErrForbidden
	}
	body = strings.TrimSpace(body)
	if body == "" {
		return nil, fmt.Errorf("%w: reply body is required", ErrBadRequest)
	}
	mBytes, _ := json.Marshal(mentions)
	if len(mentions) == 0 {
		mBytes = []byte("[]")
	}
	guestInt := 0
	if isGuest {
		guestInt = 1
	}
	rep := &model.AnnotationReply{
		ID:            uuid.NewString(),
		AnnotationID:  annotationID,
		AuthorID:      actorID,
		AuthorName:    actorName,
		AuthorAvatar:  actorAvatar,
		IsGuestAuthor: isGuest,
		Body:          body,
		Mentions:      mentions,
		CreatedAt:     nowISO(),
	}
	_, err = r.db.Exec(
		`INSERT INTO annotation_replies (id, annotation_id, author_id, author_name, author_avatar, is_guest_author, body, mentions_json, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		rep.ID, rep.AnnotationID, rep.AuthorID, rep.AuthorName, rep.AuthorAvatar, guestInt, rep.Body, string(mBytes), rep.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return rep, nil
}

// --- Round Templates & Review Rounds ---

func (r *Repo) ListRoundTemplates() ([]model.RoundTemplate, error) {
	rows, err := r.db.Query(`SELECT id, name, description, stages_json, is_active, version, created_by, created_at FROM round_templates WHERE is_active = 1 ORDER BY created_at ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.RoundTemplate{}
	for rows.Next() {
		var t model.RoundTemplate
		var sJSON string
		var active int
		if rows.Scan(&t.ID, &t.Name, &t.Description, &sJSON, &active, &t.Version, &t.CreatedBy, &t.CreatedAt) == nil {
			t.IsActive = active != 0
			_ = json.Unmarshal([]byte(sJSON), &t.Stages)
			out = append(out, t)
		}
	}
	return out, nil
}

type ReviewerInput struct {
	UserID     int64  `json:"user_id"`
	Nickname   string `json:"nickname"`
	Avatar     string `json:"avatar"`
	GuestName  string `json:"guest_name"`
	GuestEmail string `json:"guest_email"`
	Role       string `json:"role"`
	IsRequired bool   `json:"is_required"`
}

type CreateRoundInput struct {
	ProjectID       string
	AssetID         string
	VersionID       string
	Name            string
	Stage           string
	StageOrder      int
	DueAt           string
	Status          string // "draft" or "in_review"
	ExternalSummary string
	Reviewers       []ReviewerInput
}

func (r *Repo) CreateReviewRound(user *model.User, in CreateRoundInput) (*model.ReviewRound, error) {
	v, projectID, err := r.GetVersionByID(in.VersionID)
	if err != nil {
		return nil, err
	}
	if ok, _ := r.HasProjectAccess(user, projectID); !ok {
		return nil, ErrForbidden
	}
	stage := in.Stage
	if stage != "internal" && stage != "external" {
		stage = "internal"
	}
	stageOrder := in.StageOrder
	if stageOrder <= 0 {
		if stage == "external" {
			stageOrder = 2
		} else {
			stageOrder = 1
		}
	}
	status := in.Status
	if status != "draft" && status != model.StatusInReview {
		status = model.StatusInReview
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		if stage == "external" {
			name = fmt.Sprintf("External Review v%d", v.VersionNum)
		} else {
			name = fmt.Sprintf("Internal Review v%d", v.VersionNum)
		}
	}
	var cnt int
	_ = r.db.QueryRow(`SELECT COUNT(1) FROM review_rounds`).Scan(&cnt)
	code := fmt.Sprintf("RND-%04d", cnt+1)
	id := uuid.NewString()
	now := nowISO()

	tx, err := r.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(
		`INSERT INTO review_rounds (id, code, project_id, asset_id, version_id, version_num, name, stage, stage_order, due_at, status, external_summary, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, code, projectID, v.AssetID, v.ID, v.VersionNum, name, stage, stageOrder, strings.TrimSpace(in.DueAt),
		status, strings.TrimSpace(in.ExternalSummary), user.ID, now, now,
	)
	if err != nil {
		return nil, err
	}
	for _, rv := range in.Reviewers {
		role := rv.Role
		if role == "" {
			if rv.UserID > 0 {
				role = model.RoleInternalReviewer
			} else {
				role = model.RoleExternalGuest
			}
		}
		reqInt := 0
		if rv.IsRequired {
			reqInt = 1
		}
		_, err = tx.Exec(
			`INSERT INTO reviewers (id, round_id, user_id, nickname, avatar, guest_name, guest_email, role, is_required, decision, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
			uuid.NewString(), id, rv.UserID, strings.TrimSpace(rv.Nickname), strings.TrimSpace(rv.Avatar),
			strings.TrimSpace(rv.GuestName), strings.TrimSpace(rv.GuestEmail), role, reqInt, now,
		)
		if err != nil {
			return nil, err
		}
	}
	if status == model.StatusInReview {
		_, _ = tx.Exec(`UPDATE versions SET status = 'in_review' WHERE id = ? AND status = 'ready'`, v.ID)
		_, _ = tx.Exec(`UPDATE assets SET status = 'in_review', updated_at = ? WHERE id = ? AND status IN ('ready','changes_requested')`, now, v.AssetID)
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	r.WriteAudit(projectID, user.ID, user.Nickname, "user", "round.create", "review_round", id, nil, map[string]any{
		"code": code, "stage": stage, "version_id": v.ID, "status": status,
	}, "", "")
	return r.GetReviewRound(user, id)
}

func (r *Repo) ListReviewRounds(user *model.User, projectID, assetID, statusFilter, stageFilter string, pendingForUserID int64) ([]model.ReviewRound, error) {
	q := `SELECT rr.id, rr.code, rr.project_id, p.name, rr.asset_id, a.name, a.code, a.media_kind,
	      rr.version_id, rr.version_num, rr.name, rr.stage, rr.stage_order, rr.due_at, rr.status,
	      rr.external_summary, rr.created_by, rr.created_at, rr.updated_at
	      FROM review_rounds rr
	      JOIN projects p ON rr.project_id = p.id
	      JOIN assets a ON rr.asset_id = a.id
	      WHERE 1=1`
	var args []any
	if projectID != "" && projectID != "all" {
		q += ` AND rr.project_id = ?`
		args = append(args, projectID)
	}
	if assetID != "" {
		q += ` AND rr.asset_id = ?`
		args = append(args, assetID)
	}
	if statusFilter != "" && statusFilter != "all" {
		q += ` AND rr.status = ?`
		args = append(args, statusFilter)
	} else {
		q += ` AND rr.status != 'archived'`
	}
	if stageFilter != "" && stageFilter != "all" {
		q += ` AND rr.stage = ?`
		args = append(args, stageFilter)
	}
	if pendingForUserID > 0 {
		q += ` AND EXISTS (SELECT 1 FROM reviewers rv WHERE rv.round_id = rr.id AND rv.user_id = ? AND rv.decision = 'pending') AND rr.status IN ('in_review','changes_requested')`
		args = append(args, pendingForUserID)
	}
	q += ` ORDER BY rr.updated_at DESC`

	rows, err := r.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var all []model.ReviewRound
	for rows.Next() {
		var rr model.ReviewRound
		if err := rows.Scan(&rr.ID, &rr.Code, &rr.ProjectID, &rr.ProjectName, &rr.AssetID, &rr.AssetName, &rr.AssetCode, &rr.MediaKind,
			&rr.VersionID, &rr.VersionNum, &rr.Name, &rr.Stage, &rr.StageOrder, &rr.DueAt, &rr.Status,
			&rr.ExternalSummary, &rr.CreatedBy, &rr.CreatedAt, &rr.UpdatedAt); err != nil {
			return nil, err
		}
		all = append(all, rr)
	}
	_ = rows.Close()

	out := make([]model.ReviewRound, 0, len(all))
	for _, rr := range all {
		if ok, _ := r.HasProjectAccess(user, rr.ProjectID); !ok {
			continue
		}
		r.hydrateRound(&rr)
		out = append(out, rr)
	}
	return out, nil
}

func (r *Repo) hydrateRound(rr *model.ReviewRound) {
	rows, err := r.db.Query(
		`SELECT id, round_id, user_id, nickname, avatar, guest_name, guest_email, role, is_required,
		 decision, decision_note, decided_at, version_id_decided, created_at
		 FROM reviewers WHERE round_id = ? ORDER BY is_required DESC, created_at ASC`, rr.ID,
	)
	revs := []model.Reviewer{}
	reqTotal, reqApproved := 0, 0
	if err == nil {
		for rows.Next() {
			var rv model.Reviewer
			var req int
			if rows.Scan(&rv.ID, &rv.RoundID, &rv.UserID, &rv.Nickname, &rv.Avatar, &rv.GuestName, &rv.GuestEmail,
				&rv.Role, &req, &rv.Decision, &rv.DecisionNote, &rv.DecidedAt, &rv.VersionIDDecided, &rv.CreatedAt) == nil {
				rv.IsRequired = req != 0
				if rv.IsRequired {
					reqTotal++
					if rv.Decision == "approved" && rv.VersionIDDecided == rr.VersionID {
						reqApproved++
					}
				}
				revs = append(revs, rv)
			}
		}
		_ = rows.Close()
	}
	rr.Reviewers = revs
	rr.RequiredTotal = reqTotal
	rr.RequiredApproved = reqApproved
	_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE version_id = ? AND status = 'open'`, rr.VersionID).Scan(&rr.OpenCount)
	_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE version_id = ? AND status = 'open' AND is_blocking = 1`, rr.VersionID).Scan(&rr.BlockingCount)
	rr.CanLock = rr.Status != model.StatusLocked && rr.Status != model.StatusArchived && reqTotal > 0 && reqApproved == reqTotal && rr.BlockingCount == 0
}

func (r *Repo) GetReviewRound(user *model.User, roundID string) (*model.ReviewRound, error) {
	rr, err := r.getReviewRoundRaw(roundID)
	if err != nil {
		return nil, err
	}
	if ok, _ := r.HasProjectAccess(user, rr.ProjectID); !ok {
		return nil, ErrForbidden
	}
	return rr, nil
}

func (r *Repo) getReviewRoundRaw(roundID string) (*model.ReviewRound, error) {
	var rr model.ReviewRound
	err := r.db.QueryRow(
		`SELECT rr.id, rr.code, rr.project_id, p.name, rr.asset_id, a.name, a.code, a.media_kind,
		 rr.version_id, rr.version_num, rr.name, rr.stage, rr.stage_order, rr.due_at, rr.status,
		 rr.external_summary, rr.created_by, rr.created_at, rr.updated_at
		 FROM review_rounds rr
		 JOIN projects p ON rr.project_id = p.id
		 JOIN assets a ON rr.asset_id = a.id
		 WHERE rr.id = ?`, roundID,
	).Scan(&rr.ID, &rr.Code, &rr.ProjectID, &rr.ProjectName, &rr.AssetID, &rr.AssetName, &rr.AssetCode, &rr.MediaKind,
		&rr.VersionID, &rr.VersionNum, &rr.Name, &rr.Stage, &rr.StageOrder, &rr.DueAt, &rr.Status,
		&rr.ExternalSummary, &rr.CreatedBy, &rr.CreatedAt, &rr.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	r.hydrateRound(&rr)
	return &rr, nil
}

// SubmitDecision records an approve, request_changes, or revoke decision with full audit logging.
// Enforces stale-version guard: if expectedVersionID is provided and != round.VersionID or older than asset's latest version when round moved on, returns ErrStaleVersion.
func (r *Repo) SubmitDecision(user *model.User, roundID, expectedVersionID, action, note string) (*model.ReviewRound, error) {
	rr, err := r.GetReviewRound(user, roundID)
	if err != nil {
		return nil, err
	}
	if rr.Status == model.StatusLocked || rr.Status == model.StatusArchived {
		return nil, ErrVersionLocked
	}
	if expectedVersionID != "" && expectedVersionID != rr.VersionID {
		return nil, ErrStaleVersion
	}
	// Check if a newer version of this asset already exists while trying to approve an older version round
	var latestVerNum int
	if err := r.db.QueryRow(`SELECT latest_version_num FROM assets WHERE id = ?`, rr.AssetID).Scan(&latestVerNum); err == nil {
		if latestVerNum > rr.VersionNum && action == "approved" {
			return nil, ErrStaleVersion
		}
	}

	if action != "approved" && action != "changes_requested" && action != "revoked" {
		return nil, fmt.Errorf("%w: action must be approved, changes_requested, or revoked", ErrBadRequest)
	}
	canManage := r.CanManageProject(user, rr.ProjectID)

	now := nowISO()
	tx, err := r.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	var reviewerID string
	err = tx.QueryRow(`SELECT id FROM reviewers WHERE round_id = ? AND user_id = ?`, roundID, user.ID).Scan(&reviewerID)
	if errors.Is(err, sql.ErrNoRows) {
		if !canManage {
			return nil, fmt.Errorf("%w: you are not assigned as a reviewer in this round", ErrForbidden)
		}
		// Project lead / admin can register themselves as a reviewer when submitting decision
		reviewerID = uuid.NewString()
		_, err = tx.Exec(
			`INSERT INTO reviewers (id, round_id, user_id, nickname, avatar, role, is_required, decision, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, 0, 'pending', ?)`,
			reviewerID, roundID, user.ID, user.Nickname, user.Avatar, model.RoleProjectLead, now,
		)
		if err != nil {
			return nil, err
		}
	} else if err != nil {
		return nil, err
	}

	newDecision := action
	decidedVer := rr.VersionID
	decidedAt := now
	if action == "revoked" {
		newDecision = "pending"
		decidedVer = ""
		decidedAt = ""
	}
	_, err = tx.Exec(
		`UPDATE reviewers SET decision = ?, decision_note = ?, decided_at = ?, version_id_decided = ? WHERE id = ?`,
		newDecision, strings.TrimSpace(note), decidedAt, decidedVer, reviewerID,
	)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(
		`INSERT INTO decisions_log (id, round_id, version_id, reviewer_id, actor_id, actor_name, action, note, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		uuid.NewString(), roundID, rr.VersionID, reviewerID, user.ID, user.Nickname, action, strings.TrimSpace(note), now,
	)
	if err != nil {
		return nil, err
	}

	// Recompute round status
	var reqTotal, reqApproved, anyChanges int
	_ = tx.QueryRow(`SELECT COUNT(1) FROM reviewers WHERE round_id = ? AND is_required = 1`, roundID).Scan(&reqTotal)
	_ = tx.QueryRow(`SELECT COUNT(1) FROM reviewers WHERE round_id = ? AND is_required = 1 AND decision = 'approved' AND version_id_decided = ?`, roundID, rr.VersionID).Scan(&reqApproved)
	_ = tx.QueryRow(`SELECT COUNT(1) FROM reviewers WHERE round_id = ? AND decision = 'changes_requested'`, roundID).Scan(&anyChanges)

	nextRoundStatus := model.StatusInReview
	if anyChanges > 0 {
		nextRoundStatus = model.StatusChangesRequested
	} else if reqTotal > 0 && reqApproved == reqTotal {
		nextRoundStatus = model.StatusApproved
	}
	_, _ = tx.Exec(`UPDATE review_rounds SET status = ?, updated_at = ? WHERE id = ?`, nextRoundStatus, now, roundID)
	_, _ = tx.Exec(`UPDATE versions SET status = ? WHERE id = ? AND status != 'locked'`, nextRoundStatus, rr.VersionID)
	_, _ = tx.Exec(`UPDATE assets SET status = ?, updated_at = ? WHERE id = ? AND latest_version_num = ? AND status != 'locked'`, nextRoundStatus, now, rr.AssetID, rr.VersionNum)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	r.WriteAudit(rr.ProjectID, user.ID, user.Nickname, "user", "round.decision."+action, "review_round", roundID,
		map[string]any{"status": rr.Status}, map[string]any{"status": nextRoundStatus, "version_id": rr.VersionID}, note, "")
	return r.GetReviewRound(user, roundID)
}

// LockReviewRound locks the round and version strictly when ALL required reviewers approved the current version AND 0 blocking annotations remain open.
func (r *Repo) LockReviewRound(user *model.User, roundID, note string) (*model.ReviewRound, error) {
	rr, err := r.GetReviewRound(user, roundID)
	if err != nil {
		return nil, err
	}
	if !r.CanManageProject(user, rr.ProjectID) {
		return nil, ErrForbidden
	}
	if rr.Status == model.StatusLocked {
		return rr, nil
	}
	if !rr.CanLock {
		return nil, ErrLockGateFailed
	}
	now := nowISO()
	tx, err := r.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`UPDATE review_rounds SET status = 'locked', updated_at = ? WHERE id = ?`, now, roundID)
	if err != nil {
		return nil, err
	}
	_, _ = tx.Exec(`UPDATE versions SET status = 'locked' WHERE id = ?`, rr.VersionID)
	_, _ = tx.Exec(`UPDATE assets SET status = 'locked', updated_at = ? WHERE id = ? AND latest_version_num = ?`, now, rr.AssetID, rr.VersionNum)
	_, _ = tx.Exec(
		`INSERT INTO decisions_log (id, round_id, version_id, reviewer_id, actor_id, actor_name, action, note, created_at)
		 VALUES (?, ?, ?, '', ?, ?, 'locked', ?, ?)`,
		uuid.NewString(), roundID, rr.VersionID, user.ID, user.Nickname, strings.TrimSpace(note), now,
	)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	r.WriteAudit(rr.ProjectID, user.ID, user.Nickname, "user", "round.lock", "review_round", roundID,
		map[string]any{"status": rr.Status}, map[string]any{"status": model.StatusLocked}, note, "")
	return r.GetReviewRound(user, roundID)
}

func (r *Repo) ListDecisionLogs(versionID string) ([]model.DecisionLog, error) {
	rows, err := r.db.Query(
		`SELECT id, round_id, version_id, reviewer_id, actor_id, actor_name, action, note, created_at
		 FROM decisions_log WHERE version_id = ? ORDER BY created_at DESC`, versionID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.DecisionLog{}
	for rows.Next() {
		var d model.DecisionLog
		if rows.Scan(&d.ID, &d.RoundID, &d.VersionID, &d.ReviewerID, &d.ActorID, &d.ActorName, &d.Action, &d.Note, &d.CreatedAt) == nil {
			out = append(out, d)
		}
	}
	return out, nil
}

// --- Share Links & External Governance ---

type CreateShareLinkInput struct {
	RoundID        string
	Label          string
	AllowComment   bool
	AllowDownload  bool
	SingleUse      bool
	Passcode       string
	ExpiresInHours int
	AllowedOrigins string
}

func (r *Repo) CreateShareLink(user *model.User, in CreateShareLinkInput) (*model.ShareLink, error) {
	rr, err := r.GetReviewRound(user, in.RoundID)
	if err != nil {
		return nil, err
	}
	if !r.CanManageProject(user, rr.ProjectID) {
		return nil, ErrForbidden
	}
	proj, err := r.GetProject(user, rr.ProjectID)
	if err != nil {
		return nil, err
	}
	allowDL := in.AllowDownload
	// Respect project download policy: external download disabled if policy != all_reviewers
	if proj.DownloadPolicy != model.DownloadAllReviewers {
		allowDL = false
	}
	rawToken := "prf_" + randomToken(24)
	tHash := hashToken(rawToken)
	prefix := rawToken[:12]
	var passHash string
	if strings.TrimSpace(in.Passcode) != "" {
		passHash = hashToken("pass:" + strings.TrimSpace(in.Passcode))
	}
	expiresAt := ""
	if in.ExpiresInHours > 0 {
		expiresAt = time.Now().UTC().Add(time.Duration(in.ExpiresInHours) * time.Hour).Format(time.RFC3339)
	}
	acInt, adInt, suInt := 0, 0, 0
	if in.AllowComment {
		acInt = 1
	}
	if allowDL {
		adInt = 1
	}
	if in.SingleUse {
		suInt = 1
	}
	now := nowISO()
	id := uuid.NewString()
	_, err = r.db.Exec(
		`INSERT INTO share_links (id, project_id, round_id, version_id, token_hash, token_prefix, label,
		 allow_comment, allow_download, single_use, use_count, passcode_hash, expires_at, allowed_origins, created_by, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
		id, rr.ProjectID, rr.ID, rr.VersionID, tHash, prefix, strings.TrimSpace(in.Label),
		acInt, adInt, suInt, passHash, expiresAt, strings.TrimSpace(in.AllowedOrigins), user.ID, now,
	)
	if err != nil {
		return nil, err
	}
	r.WriteAudit(rr.ProjectID, user.ID, user.Nickname, "user", "share.create", "share_link", id, nil, map[string]any{
		"round_id": rr.ID, "allow_comment": in.AllowComment, "allow_download": allowDL, "single_use": in.SingleUse, "expires_at": expiresAt,
	}, "", "")
	return &model.ShareLink{
		ID:             id,
		ProjectID:      rr.ProjectID,
		RoundID:        rr.ID,
		VersionID:      rr.VersionID,
		TokenPrefix:    prefix,
		RawToken:       rawToken,
		SharePath:      "/apps/proof/share/" + rawToken,
		Label:          strings.TrimSpace(in.Label),
		AllowComment:   in.AllowComment,
		AllowDownload:  allowDL,
		SingleUse:      in.SingleUse,
		HasPasscode:    passHash != "",
		ExpiresAt:      expiresAt,
		AllowedOrigins: strings.TrimSpace(in.AllowedOrigins),
		CreatedBy:      user.ID,
		CreatedAt:      now,
	}, nil
}

func (r *Repo) ListShareLinks(user *model.User, projectID, roundID string) ([]model.ShareLink, error) {
	if projectID != "" {
		if ok, _ := r.HasProjectAccess(user, projectID); !ok {
			return nil, ErrForbidden
		}
	}
	q := `SELECT id, project_id, round_id, version_id, token_prefix, label, allow_comment, allow_download,
	      single_use, use_count, passcode_hash, expires_at, revoked_at, revoked_by, allowed_origins, created_by, created_at
	      FROM share_links WHERE 1=1`
	var args []any
	if projectID != "" {
		q += ` AND project_id = ?`
		args = append(args, projectID)
	}
	if roundID != "" {
		q += ` AND round_id = ?`
		args = append(args, roundID)
	}
	q += ` ORDER BY created_at DESC`
	rows, err := r.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	rawLinks := []model.ShareLink{}
	for rows.Next() {
		var s model.ShareLink
		var ac, ad, su int
		var passHash string
		if rows.Scan(&s.ID, &s.ProjectID, &s.RoundID, &s.VersionID, &s.TokenPrefix, &s.Label, &ac, &ad,
			&su, &s.UseCount, &passHash, &s.ExpiresAt, &s.RevokedAt, &s.RevokedBy, &s.AllowedOrigins, &s.CreatedBy, &s.CreatedAt) == nil {
			s.AllowComment = ac != 0
			s.AllowDownload = ad != 0
			s.SingleUse = su != 0
			s.HasPasscode = passHash != ""
			rawLinks = append(rawLinks, s)
		}
	}
	_ = rows.Close()

	out := make([]model.ShareLink, 0, len(rawLinks))
	for _, s := range rawLinks {
		if ok, _ := r.HasProjectAccess(user, s.ProjectID); !ok {
			continue
		}
		out = append(out, s)
	}
	return out, nil
}

func (r *Repo) RevokeShareLink(user *model.User, shareID string) error {
	var projectID string
	err := r.db.QueryRow(`SELECT project_id FROM share_links WHERE id = ?`, shareID).Scan(&projectID)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if !r.CanManageProject(user, projectID) {
		return ErrForbidden
	}
	now := nowISO()
	_, err = r.db.Exec(`UPDATE share_links SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at = ''`, now, user.ID, shareID)
	if err != nil {
		return err
	}
	r.WriteAudit(projectID, user.ID, user.Nickname, "user", "share.revoke", "share_link", shareID, nil, map[string]any{"revoked_at": now}, "", "")
	return nil
}

// ValidateShareToken validates an external share token on EVERY request (including Range media requests).
// Immediately rejects revoked, expired, or exhausted single-use links.
func (r *Repo) ValidateShareToken(rawToken, passcode string, countUse bool) (*model.ShareLink, *model.ReviewRound, *model.Version, *model.Project, error) {
	if strings.TrimSpace(rawToken) == "" {
		return nil, nil, nil, nil, ErrShareRevoked
	}
	tHash := hashToken(strings.TrimSpace(rawToken))
	var s model.ShareLink
	var ac, ad, su int
	err := r.db.QueryRow(
		`SELECT id, project_id, round_id, version_id, token_hash, token_prefix, label, allow_comment, allow_download,
		 single_use, use_count, passcode_hash, expires_at, revoked_at, revoked_by, allowed_origins, created_by, created_at
		 FROM share_links WHERE token_hash = ?`, tHash,
	).Scan(&s.ID, &s.ProjectID, &s.RoundID, &s.VersionID, &s.TokenHash, &s.TokenPrefix, &s.Label, &ac, &ad,
		&su, &s.UseCount, &s.PasscodeHash, &s.ExpiresAt, &s.RevokedAt, &s.RevokedBy, &s.AllowedOrigins, &s.CreatedBy, &s.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, nil, nil, ErrShareRevoked
	}
	if err != nil {
		return nil, nil, nil, nil, err
	}
	s.AllowComment = ac != 0
	s.AllowDownload = ad != 0
	s.SingleUse = su != 0
	s.HasPasscode = s.PasscodeHash != ""

	if s.RevokedAt != "" {
		return nil, nil, nil, nil, ErrShareRevoked
	}
	if s.ExpiresAt != "" {
		if exp, err := time.Parse(time.RFC3339, s.ExpiresAt); err == nil && time.Now().UTC().After(exp) {
			return nil, nil, nil, nil, ErrShareRevoked
		}
	}
	if s.SingleUse && countUse && s.UseCount >= 1 {
		return nil, nil, nil, nil, ErrShareRevoked
	}
	if s.PasscodeHash != "" {
		if hashToken("pass:"+strings.TrimSpace(passcode)) != s.PasscodeHash {
			return nil, nil, nil, nil, ErrPasscodeRequired
		}
	}
	if countUse {
		_, _ = r.db.Exec(`UPDATE share_links SET use_count = use_count + 1 WHERE id = ?`, s.ID)
		s.UseCount++
	}

	rr, err := r.getReviewRoundRaw(s.RoundID)
	if err != nil {
		return nil, nil, nil, nil, ErrShareRevoked
	}
	v, _, err := r.GetVersionByID(s.VersionID)
	if err != nil {
		return nil, nil, nil, nil, ErrShareRevoked
	}
	// Load minimal project projection for watermark / policy
	var p model.Project
	var wm int
	_ = r.db.QueryRow(`SELECT id, code, name, watermark_enabled, watermark_text, download_policy FROM projects WHERE id = ?`, s.ProjectID).
		Scan(&p.ID, &p.Code, &p.Name, &wm, &p.WatermarkText, &p.DownloadPolicy)
	p.WatermarkEnabled = wm != 0
	// Enforce project download policy even if link had allow_download
	if p.DownloadPolicy != model.DownloadAllReviewers {
		s.AllowDownload = false
	}
	return &s, rr, v, &p, nil
}

// --- Dashboard & Stats ---

func (r *Repo) GetDashboard(user *model.User) (*model.DashboardStats, error) {
	projects, err := r.ListProjects(user, "active")
	if err != nil {
		return nil, err
	}
	projIDs := make(map[string]string, len(projects))
	for _, p := range projects {
		projIDs[p.ID] = p.Name
	}

	rounds, err := r.ListReviewRounds(user, "", "", "", "", 0)
	if err != nil {
		return nil, err
	}
	pendingMine, activeRounds, openAnns, lockedVers := 0, 0, 0, 0
	for _, rr := range rounds {
		if rr.Status == model.StatusInReview || rr.Status == model.StatusChangesRequested {
			activeRounds++
			for _, rv := range rr.Reviewers {
				if rv.UserID == user.ID && rv.Decision == "pending" {
					pendingMine++
				}
			}
		}
		if rr.Status == model.StatusLocked {
			lockedVers++
		}
	}

	// Build per-version metrics (collect first, close rows, then aggregate to avoid nested query on single-conn SQLite pool)
	rows, err := r.db.Query(
		`SELECT a.project_id, p.name, a.id, a.code, a.name, v.id, v.version_num, v.status, v.created_at
		 FROM versions v
		 JOIN assets a ON v.asset_id = a.id
		 JOIN projects p ON a.project_id = p.id
		 WHERE a.status != 'archived'
		 ORDER BY v.created_at DESC LIMIT 50`,
	)
	type verRow struct {
		pid, pname, aid, acode, aname, vid, vstatus, vcreated string
		vnum                                                  int
	}
	var vRows []verRow
	if err == nil {
		for rows.Next() {
			var vr verRow
			if rows.Scan(&vr.pid, &vr.pname, &vr.aid, &vr.acode, &vr.aname, &vr.vid, &vr.vnum, &vr.vstatus, &vr.vcreated) == nil {
				if _, ok := projIDs[vr.pid]; ok {
					vRows = append(vRows, vr)
				}
			}
		}
		_ = rows.Close()
	}

	metrics := []model.VersionStat{}
	totalHrs := 0.0
	turnaroundSamples := 0
	for _, vr := range vRows {
		var oCnt, rCnt int
		_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE version_id = ? AND status = 'open'`, vr.vid).Scan(&oCnt)
		_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE version_id = ? AND status = 'resolved'`, vr.vid).Scan(&rCnt)
		openAnns += oCnt
		var lastDecAt string
		_ = r.db.QueryRow(`SELECT COALESCE(MAX(created_at), '') FROM decisions_log WHERE version_id = ?`, vr.vid).Scan(&lastDecAt)
		hrs := 0.0
		if lastDecAt != "" {
			if t0, err1 := time.Parse(time.RFC3339, vr.vcreated); err1 == nil {
				if t1, err2 := time.Parse(time.RFC3339, lastDecAt); err2 == nil && t1.After(t0) {
					hrs = t1.Sub(t0).Hours()
					totalHrs += hrs
					turnaroundSamples++
				}
			}
		}
		metrics = append(metrics, model.VersionStat{
			ProjectName:   vr.pname,
			AssetID:       vr.aid,
			AssetCode:     vr.acode,
			AssetName:     vr.aname,
			VersionNum:    vr.vnum,
			Status:        vr.vstatus,
			OpenCount:     oCnt,
			ResolvedCount: rCnt,
			TurnaroundHrs: float64(int(hrs*10)) / 10.0,
			CreatedAt:     vr.vcreated,
		})
	}

	avgHrs := 0.0
	if turnaroundSamples > 0 {
		avgHrs = float64(int((totalHrs/float64(turnaroundSamples))*10)) / 10.0
	}
	st, err := r.GetStorageStatus()
	if err != nil {
		return nil, err
	}
	return &model.DashboardStats{
		PendingMyReviews: pendingMine,
		ActiveProjects:   len(projects),
		ActiveRounds:     activeRounds,
		OpenAnnotations:  openAnns,
		LockedVersions:   lockedVers,
		AvgTurnaroundHrs: avgHrs,
		Storage:          *st,
		VersionMetrics:   metrics,
	}, nil
}

func (r *Repo) ListAuditLogs(user *model.User, projectID string, limit int) ([]model.AuditLog, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if projectID != "" {
		if ok, _ := r.HasProjectAccess(user, projectID); !ok {
			return nil, ErrForbidden
		}
	}
	q := `SELECT id, project_id, actor_id, actor_name, actor_type, action, entity_type, entity_id, before_json, after_json, reason, request_id, created_at FROM audit_logs`
	var args []any
	if projectID != "" {
		q += ` WHERE project_id = ?`
		args = append(args, projectID)
	}
	q += ` ORDER BY created_at DESC LIMIT ?`
	args = append(args, limit)
	rows, err := r.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	rawLogs := []model.AuditLog{}
	for rows.Next() {
		var a model.AuditLog
		if rows.Scan(&a.ID, &a.ProjectID, &a.ActorID, &a.ActorName, &a.ActorType, &a.Action, &a.EntityType, &a.EntityID, &a.BeforeJSON, &a.AfterJSON, &a.Reason, &a.RequestID, &a.CreatedAt) == nil {
			rawLogs = append(rawLogs, a)
		}
	}
	_ = rows.Close()

	out := make([]model.AuditLog, 0, len(rawLogs))
	for _, a := range rawLogs {
		if a.ProjectID == "" || user.IsAdmin {
			out = append(out, a)
		} else if ok, _ := r.HasProjectAccess(user, a.ProjectID); ok {
			out = append(out, a)
		}
	}
	return out, nil
}
