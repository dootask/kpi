package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/dootask/brand/internal/model"
)

type AssetFilter struct {
	BrandID       string
	Type          string
	Status        string
	LicenseStatus string
	Query         string
	Limit         int
}

type CreateBrandInput struct {
	Code        string `json:"code"`
	Title       string `json:"title"`
	Description string `json:"description"`
}

type CreateAssetDraftInput struct {
	BrandID        string   `json:"brand_id"`
	Code           string   `json:"code"`
	Type           string   `json:"type"`
	Title          string   `json:"title"`
	Series         string   `json:"series"`
	CampaignTag    string   `json:"campaign_tag"`
	Tags           []string `json:"tags"`
	Locale         string   `json:"locale"`
	ColorMode      string   `json:"color_mode"`
	AuthorName     string   `json:"author_name"`
	SourceOrigin   string   `json:"source_origin"`
	FileID         string   `json:"file_id"`
	PreviewFileID  string   `json:"preview_file_id"`
	Notes          string   `json:"notes"`
	ExternalSource string   `json:"external_source"`
	ExternalKey    string   `json:"external_key"`
}

type CreateAssetVersionInput struct {
	FileID        string `json:"file_id"`
	PreviewFileID string `json:"preview_file_id"`
	ColorMode     string `json:"color_mode"`
	Notes         string `json:"notes"`
}

type ReviewVersionInput struct {
	Decision string `json:"decision"` // approve | return
	Reason   string `json:"reason"`
}

type WithdrawVersionInput struct {
	Reason               string `json:"reason"`
	ReplacementVersionID string `json:"replacement_version_id"`
}

type CreateGuidelineInput struct {
	BrandID string               `json:"brand_id"`
	Title   string               `json:"title"`
	Rules   model.GuidelineRules `json:"rules"`
	FileID  string               `json:"file_id"`
}

func (s *Service) ListBrands(ctx context.Context, u *model.User) ([]model.Brand, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, workspace_id, domain_id, code, title, description, owner_id, owner_name, status, row_version, created_at, updated_at
		FROM brands WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at ASC
	`, ws, dom)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Brand{}
	for rows.Next() {
		var b model.Brand
		if err := rows.Scan(&b.ID, &b.WorkspaceID, &b.DomainID, &b.Code, &b.Title, &b.Description, &b.OwnerID, &b.OwnerName, &b.Status, &b.RowVersion, &b.CreatedAt, &b.UpdatedAt); err == nil {
			out = append(out, b)
		}
	}
	return out, nil
}

func (s *Service) CreateBrand(ctx context.Context, u *model.User, in CreateBrandInput, requestID string) (*model.Brand, error) {
	if !u.HasRole("admin") && !u.HasRole("brand_reviewer") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Brand administrator role required")
	}
	ws, dom := wsDom(u)
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	title := strings.TrimSpace(in.Title)
	if code == "" || title == "" {
		return nil, apiErr(http.StatusBadRequest, "VALIDATION_ERROR", "code and title are required")
	}
	now := s.NowISO()
	b := &model.Brand{
		ID:          newID("brd"),
		WorkspaceID: ws,
		DomainID:    dom,
		Code:        code,
		Title:       title,
		Description: strings.TrimSpace(in.Description),
		OwnerID:     u.ID,
		OwnerName:   u.Nickname,
		Status:      "active",
		RowVersion:  1,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO brands (id, workspace_id, domain_id, code, title, description, owner_id, owner_name, status, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 1)
	`, b.ID, ws, dom, b.Code, b.Title, b.Description, b.OwnerID, b.OwnerName, now, now)
	if err != nil {
		return nil, apiErr(http.StatusConflict, "BRAND_EXISTS", "Brand code already exists")
	}
	s.RecordAudit(ctx, s.db, u, "brand.create", "brand", b.ID, 0, 1, "", requestID, map[string]any{"code": b.Code})
	return b, nil
}

func (s *Service) ListAssets(ctx context.Context, u *model.User, f AssetFilter) ([]model.BrandAsset, error) {
	ws, dom := wsDom(u)
	if f.Limit <= 0 || f.Limit > 100 {
		f.Limit = 50
	}
	q := `
		SELECT a.id, a.workspace_id, a.domain_id, a.brand_id, b.code, b.title, a.code, a.type, a.title,
		       a.series, a.campaign_tag, a.tags_json, a.locale, a.color_mode, a.author_name, a.source_origin,
		       a.owner_id, a.owner_name, a.status, a.current_version_id, a.row_version, a.created_at, a.updated_at
		FROM assets a
		JOIN brands b ON b.id = a.brand_id
		WHERE a.workspace_id = ? AND a.domain_id = ?
	`
	args := []any{ws, dom}
	if f.BrandID != "" {
		q += ` AND a.brand_id = ?`
		args = append(args, f.BrandID)
	}
	if f.Type != "" && f.Type != "all" {
		q += ` AND a.type = ?`
		args = append(args, f.Type)
	}
	if f.Status != "" && f.Status != "all" {
		q += ` AND a.status = ?`
		args = append(args, f.Status)
	}
	if strings.TrimSpace(f.Query) != "" {
		like := "%" + strings.TrimSpace(f.Query) + "%"
		q += ` AND (a.code LIKE ? OR a.title LIKE ? OR a.series LIKE ? OR a.campaign_tag LIKE ? OR a.tags_json LIKE ?)`
		args = append(args, like, like, like, like, like)
	}
	q += ` ORDER BY a.updated_at DESC, a.code ASC LIMIT ?`
	args = append(args, f.Limit)

	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.BrandAsset{}
	for rows.Next() {
		var a model.BrandAsset
		var tagsJSON string
		if err := rows.Scan(
			&a.ID, &a.WorkspaceID, &a.DomainID, &a.BrandID, &a.BrandCode, &a.BrandTitle, &a.Code, &a.Type, &a.Title,
			&a.Series, &a.CampaignTag, &tagsJSON, &a.Locale, &a.ColorMode, &a.AuthorName, &a.SourceOrigin,
			&a.OwnerID, &a.OwnerName, &a.Status, &a.CurrentVersionID, &a.RowVersion, &a.CreatedAt, &a.UpdatedAt,
		); err != nil {
			continue
		}
		a.Tags = parseStringSliceJSON(tagsJSON)
		out = append(out, a)
	}
	rows.Close()

	filtered := make([]model.BrandAsset, 0, len(out))
	for i := range out {
		s.enrichAssetSummary(ctx, &out[i], u)
		if f.LicenseStatus != "" && f.LicenseStatus != "all" && out[i].LicenseStatus != f.LicenseStatus {
			continue
		}
		filtered = append(filtered, out[i])
	}
	return filtered, nil
}

func (s *Service) enrichAssetSummary(ctx context.Context, a *model.BrandAsset, u *model.User) {
	ws, dom := a.WorkspaceID, a.DomainID
	// Pick current_version_id or latest version
	verID := a.CurrentVersionID
	if verID == "" {
		_ = s.db.QueryRowContext(ctx, `SELECT id FROM asset_versions WHERE asset_id = ? ORDER BY version_no DESC LIMIT 1`, a.ID).Scan(&verID)
	}
	if verID != "" {
		var fileID, mime, kind string
		var previewID sql.NullString
		var vno, w, h int
		var sz int64
		err := s.db.QueryRowContext(ctx, `
			SELECT av.version_no, av.file_id, av.preview_file_id, f.mime_type, f.detected_kind, av.width, av.height, f.byte_size
			FROM asset_versions av
			JOIN files f ON f.id = av.file_id
			WHERE av.id = ?
		`, verID).Scan(&vno, &fileID, &previewID, &mime, &kind, &w, &h, &sz)
		if err == nil {
			a.CurrentVersionID = verID
			a.CurrentVersionNo = vno
			a.CurrentFileID = fileID
			a.MimeType = mime
			a.DetectedKind = kind
			a.Width = w
			a.Height = h
			a.ByteSize = sz
			if previewID.Valid && previewID.String != "" {
				a.PreviewFileID = previewID.String
			} else if kind == "png" || kind == "jpeg" || kind == "svg" {
				a.PreviewFileID = fileID
			}
		}
		a.LicenseStatus, a.LicenseSummary, a.ExternalAllowed = s.summarizeVersionRights(ctx, ws, dom, verID, a.Type)
	} else {
		a.LicenseStatus = "unverified"
		a.LicenseSummary = "未上传版本与授权"
		a.ExternalAllowed = false
	}

	actions := []string{"view"}
	if u != nil && (u.HasRole("designer") || u.HasRole("admin")) {
		actions = append(actions, "create_version")
	}
	if a.Status == "draft" {
		actions = append(actions, "delete_draft")
	}
	if a.CurrentVersionID != "" {
		actions = append(actions, "request_download")
	}
	a.AllowedActions = actions
}

func (s *Service) GetAsset(ctx context.Context, u *model.User, assetID string) (*model.BrandAsset, error) {
	ws, dom := wsDom(u)
	var a model.BrandAsset
	var tagsJSON string
	err := s.db.QueryRowContext(ctx, `
		SELECT a.id, a.workspace_id, a.domain_id, a.brand_id, b.code, b.title, a.code, a.type, a.title,
		       a.series, a.campaign_tag, a.tags_json, a.locale, a.color_mode, a.author_name, a.source_origin,
		       a.owner_id, a.owner_name, a.status, a.current_version_id, a.row_version, a.created_at, a.updated_at
		FROM assets a
		JOIN brands b ON b.id = a.brand_id
		WHERE a.id = ? AND a.workspace_id = ? AND a.domain_id = ?
	`, assetID, ws, dom).Scan(
		&a.ID, &a.WorkspaceID, &a.DomainID, &a.BrandID, &a.BrandCode, &a.BrandTitle, &a.Code, &a.Type, &a.Title,
		&a.Series, &a.CampaignTag, &tagsJSON, &a.Locale, &a.ColorMode, &a.AuthorName, &a.SourceOrigin,
		&a.OwnerID, &a.OwnerName, &a.Status, &a.CurrentVersionID, &a.RowVersion, &a.CreatedAt, &a.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "ASSET_NOT_FOUND", "Brand asset not found")
	}
	if err != nil {
		return nil, err
	}
	a.Tags = parseStringSliceJSON(tagsJSON)
	s.enrichAssetSummary(ctx, &a, u)

	// Load versions
	vrows, err := s.db.QueryContext(ctx, `
		SELECT av.id, av.asset_id, av.version_no, av.file_id, f.original_name, f.mime_type, f.detected_kind, f.byte_size,
		       COALESCE(av.preview_file_id,''), av.author_id, av.author_name, av.reviewer_id, av.reviewer_name,
		       av.digest, av.width, av.height, av.color_mode, av.notes, av.status, av.withdrawn_reason, av.replacement_version_id,
		       av.row_version, av.created_at, av.updated_at
		FROM asset_versions av
		JOIN files f ON f.id = av.file_id
		WHERE av.asset_id = ? AND av.workspace_id = ? AND av.domain_id = ?
		ORDER BY av.version_no DESC
	`, a.ID, ws, dom)
	if err == nil {
		defer vrows.Close()
		for vrows.Next() {
			var v model.AssetVersion
			if err := vrows.Scan(
				&v.ID, &v.AssetID, &v.VersionNo, &v.FileID, &v.FileName, &v.MimeType, &v.DetectedKind, &v.ByteSize,
				&v.PreviewFileID, &v.AuthorID, &v.AuthorName, &v.ReviewerID, &v.ReviewerName,
				&v.Digest, &v.Width, &v.Height, &v.ColorMode, &v.Notes, &v.Status, &v.WithdrawnReason, &v.ReplacementVersionID,
				&v.RowVersion, &v.CreatedAt, &v.UpdatedAt,
			); err == nil {
				v.Licenses = s.listVersionLicenses(ctx, ws, dom, v.ID)
				v.FontPolicy = s.getVersionFontPolicy(ctx, ws, dom, v.ID)
				v.Renditions = s.listVersionRenditions(ctx, ws, dom, v.ID)
				v.AllowedActions = s.computeVersionActions(u, &v)
				a.Versions = append(a.Versions, v)
			}
		}
	}
	if a.Versions == nil {
		a.Versions = []model.AssetVersion{}
	}

	// Load relations
	rrows, err := s.db.QueryContext(ctx, `SELECT id, asset_id, source, external_key, relation, created_at FROM asset_relations WHERE asset_id = ? ORDER BY created_at DESC`, a.ID)
	if err == nil {
		defer rrows.Close()
		for rrows.Next() {
			var rel model.AssetRelation
			if err := rrows.Scan(&rel.ID, &rel.AssetID, &rel.Source, &rel.ExternalKey, &rel.Relation, &rel.CreatedAt); err == nil {
				a.Relations = append(a.Relations, rel)
			}
		}
	}
	if a.Relations == nil {
		a.Relations = []model.AssetRelation{}
	}
	return &a, nil
}

func (s *Service) computeVersionActions(u *model.User, v *model.AssetVersion) []string {
	acts := []string{}
	if u == nil {
		return acts
	}
	switch v.Status {
	case "draft":
		acts = append(acts, "submit")
	case "reviewing":
		if (u.HasRole("brand_reviewer") || u.HasRole("admin")) && u.ID != v.AuthorID {
			acts = append(acts, "review")
		}
	case "approved":
		if u.HasRole("brand_reviewer") || u.HasRole("admin") {
			acts = append(acts, "activate")
		}
	case "active", "superseded":
		if u.HasRole("brand_reviewer") || u.HasRole("admin") {
			acts = append(acts, "withdraw")
		}
	}
	if u.HasRole("copyright_reviewer") || u.HasRole("admin") {
		acts = append(acts, "assign_licenses")
	}
	if v.DetectedKind == "png" || v.DetectedKind == "jpeg" {
		acts = append(acts, "create_rendition")
	}
	return acts
}

func (s *Service) CreateAssetDraft(ctx context.Context, u *model.User, in CreateAssetDraftInput, requestID string) (*model.BrandAsset, error) {
	ws, dom := wsDom(u)
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	title := strings.TrimSpace(in.Title)
	atype := strings.ToLower(strings.TrimSpace(in.Type))
	if code == "" || title == "" {
		return nil, apiErr(http.StatusBadRequest, "VALIDATION_ERROR", "code and title are required")
	}
	if atype == "" {
		atype = "photo"
	}
	brandID := strings.TrimSpace(in.BrandID)
	if brandID == "" {
		_ = s.db.QueryRowContext(ctx, `SELECT id FROM brands WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at ASC LIMIT 1`, ws, dom).Scan(&brandID)
	}
	if brandID == "" {
		return nil, apiErr(http.StatusUnprocessableEntity, "BRAND_REQUIRED", "Brand is required")
	}

	var fileRec *model.FileRecord
	if strings.TrimSpace(in.FileID) != "" {
		var err error
		fileRec, err = s.GetFileRecord(ctx, ws, dom, in.FileID)
		if err != nil {
			return nil, err
		}
	}
	var previewID sql.NullString
	if strings.TrimSpace(in.PreviewFileID) != "" {
		if _, err := s.GetFileRecord(ctx, ws, dom, in.PreviewFileID); err != nil {
			return nil, err
		}
		previewID = sql.NullString{String: in.PreviewFileID, Valid: true}
	}

	// Same-domain digest deduplication check
	var dupCode string
	if fileRec != nil {
		_ = s.db.QueryRowContext(ctx, `
			SELECT a.code FROM asset_versions av JOIN assets a ON a.id = av.asset_id
			WHERE av.workspace_id = ? AND av.domain_id = ? AND av.digest = ? LIMIT 1
		`, ws, dom, fileRec.SHA256).Scan(&dupCode)
	}

	tags := in.Tags
	if tags == nil {
		tags = []string{}
	}
	tagsJSON, _ := json.Marshal(tags)
	now := s.NowISO()
	aid := newID("ast")

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO assets (id, workspace_id, domain_id, brand_id, code, type, title, series, campaign_tag, tags_json, locale, color_mode, author_name, source_origin, owner_id, owner_name, status, current_version_id, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', '', ?, ?, 1)
	`, aid, ws, dom, brandID, code, atype, title, strings.TrimSpace(in.Series), strings.TrimSpace(in.CampaignTag), string(tagsJSON),
		fallbackStr(in.Locale, "zh-CN"), fallbackStr(in.ColorMode, "RGB"), fallbackStr(in.AuthorName, u.Nickname),
		fallbackStr(in.SourceOrigin, "manual"), u.ID, u.Nickname, now, now)
	if err != nil {
		return nil, apiErr(http.StatusConflict, "ASSET_CODE_EXISTS", "Asset code already exists in this domain")
	}

	if fileRec != nil {
		vid := newID("asv")
		_, err = tx.ExecContext(ctx, `
			INSERT INTO asset_versions (id, workspace_id, domain_id, asset_id, version_no, file_id, preview_file_id, author_id, author_name, digest, width, height, color_mode, notes, status, created_at, updated_at, row_version)
			VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, 1)
		`, vid, ws, dom, aid, fileRec.ID, previewID, u.ID, fallbackStr(in.AuthorName, u.Nickname), fileRec.SHA256, fileRec.Width, fileRec.Height, fallbackStr(in.ColorMode, "RGB"), strings.TrimSpace(in.Notes), now, now)
		if err != nil {
			return nil, err
		}
	}

	if strings.TrimSpace(in.ExternalKey) != "" {
		_, _ = tx.ExecContext(ctx, `
			INSERT OR IGNORE INTO asset_relations (id, workspace_id, domain_id, asset_id, source, external_key, relation, created_at)
			VALUES (?, ?, ?, ?, ?, ?, 'product_media', ?)
		`, newID("rel"), ws, dom, aid, fallbackStr(in.ExternalSource, "catalog"), strings.TrimSpace(in.ExternalKey), now)
	}

	s.RecordAudit(ctx, tx, u, "asset.create_draft", "asset", aid, 0, 1, "", requestID, map[string]any{"code": code, "type": atype, "dup_code": dupCode})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	asset, err := s.GetAsset(ctx, u, aid)
	if err == nil && dupCode != "" {
		asset.DuplicateDigest = true
		asset.DuplicateAssetCode = dupCode
	}
	return asset, err
}

func (s *Service) CreateAssetVersion(ctx context.Context, u *model.User, assetID string, in CreateAssetVersionInput, requestID string) (*model.AssetVersion, error) {
	if !u.HasRole("designer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Designer role required to upload new version")
	}
	ws, dom := wsDom(u)
	var exists int
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE id = ? AND workspace_id = ? AND domain_id = ?`, assetID, ws, dom).Scan(&exists)
	if exists == 0 {
		return nil, apiErr(http.StatusNotFound, "ASSET_NOT_FOUND", "Asset not found")
	}
	fileRec, err := s.GetFileRecord(ctx, ws, dom, in.FileID)
	if err != nil {
		return nil, err
	}
	var previewID sql.NullString
	if strings.TrimSpace(in.PreviewFileID) != "" {
		if _, err := s.GetFileRecord(ctx, ws, dom, in.PreviewFileID); err != nil {
			return nil, err
		}
		previewID = sql.NullString{String: in.PreviewFileID, Valid: true}
	}

	var maxVer int
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(MAX(version_no), 0) FROM asset_versions WHERE asset_id = ?`, assetID).Scan(&maxVer)
	nextVer := maxVer + 1
	vid := newID("asv")
	now := s.NowISO()

	_, err = s.db.ExecContext(ctx, `
		INSERT INTO asset_versions (id, workspace_id, domain_id, asset_id, version_no, file_id, preview_file_id, author_id, author_name, digest, width, height, color_mode, notes, status, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, 1)
	`, vid, ws, dom, assetID, nextVer, fileRec.ID, previewID, u.ID, u.Nickname, fileRec.SHA256, fileRec.Width, fileRec.Height, fallbackStr(in.ColorMode, "RGB"), strings.TrimSpace(in.Notes), now, now)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(ctx, s.db, u, "asset_version.create", "asset_version", vid, maxVer, nextVer, "", requestID, map[string]any{"asset_id": assetID, "file_id": fileRec.ID})
	return s.GetAssetVersion(ctx, u, vid)
}

func (s *Service) GetAssetVersion(ctx context.Context, u *model.User, versionID string) (*model.AssetVersion, error) {
	ws, dom := wsDom(u)
	var v model.AssetVersion
	err := s.db.QueryRowContext(ctx, `
		SELECT av.id, av.asset_id, av.version_no, av.file_id, f.original_name, f.mime_type, f.detected_kind, f.byte_size,
		       COALESCE(av.preview_file_id,''), av.author_id, av.author_name, av.reviewer_id, av.reviewer_name,
		       av.digest, av.width, av.height, av.color_mode, av.notes, av.status, av.withdrawn_reason, av.replacement_version_id,
		       av.row_version, av.created_at, av.updated_at
		FROM asset_versions av
		JOIN files f ON f.id = av.file_id
		WHERE av.id = ? AND av.workspace_id = ? AND av.domain_id = ?
	`, versionID, ws, dom).Scan(
		&v.ID, &v.AssetID, &v.VersionNo, &v.FileID, &v.FileName, &v.MimeType, &v.DetectedKind, &v.ByteSize,
		&v.PreviewFileID, &v.AuthorID, &v.AuthorName, &v.ReviewerID, &v.ReviewerName,
		&v.Digest, &v.Width, &v.Height, &v.ColorMode, &v.Notes, &v.Status, &v.WithdrawnReason, &v.ReplacementVersionID,
		&v.RowVersion, &v.CreatedAt, &v.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "VERSION_NOT_FOUND", "Asset version not found")
	}
	if err != nil {
		return nil, err
	}
	v.Licenses = s.listVersionLicenses(ctx, ws, dom, v.ID)
	v.FontPolicy = s.getVersionFontPolicy(ctx, ws, dom, v.ID)
	v.Renditions = s.listVersionRenditions(ctx, ws, dom, v.ID)
	v.AllowedActions = s.computeVersionActions(u, &v)
	return &v, nil
}

func (s *Service) SubmitAssetVersion(ctx context.Context, u *model.User, versionID string, expectedVersion int, requestID string) (*model.AssetVersion, error) {
	ws, dom := wsDom(u)
	v, err := s.GetAssetVersion(ctx, u, versionID)
	if err != nil {
		return nil, err
	}
	if expectedVersion > 0 && v.RowVersion != expectedVersion {
		return nil, apiErr(http.StatusConflict, "VERSION_CONFLICT", "Concurrent modification detected")
	}
	if v.Status != "draft" {
		return nil, apiErr(http.StatusConflict, "INVALID_TRANSITION", fmt.Sprintf("Cannot submit version in status %s", v.Status))
	}
	now := s.NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE asset_versions SET status = 'reviewing', updated_at = ?, row_version = row_version + 1
		WHERE id = ? AND workspace_id = ? AND domain_id = ? AND row_version = ?
	`, now, versionID, ws, dom, v.RowVersion)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, apiErr(http.StatusConflict, "VERSION_CONFLICT", "Concurrent modification detected")
	}
	s.RecordAudit(ctx, s.db, u, "asset_version.submit", "asset_version", versionID, v.RowVersion, v.RowVersion+1, "", requestID, nil)
	return s.GetAssetVersion(ctx, u, versionID)
}

func (s *Service) ReviewAssetVersion(ctx context.Context, u *model.User, versionID string, in ReviewVersionInput, expectedVersion int, requestID string) (*model.AssetVersion, error) {
	if !u.HasRole("brand_reviewer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Independent brand reviewer role required")
	}
	ws, dom := wsDom(u)
	v, err := s.GetAssetVersion(ctx, u, versionID)
	if err != nil {
		return nil, err
	}
	if expectedVersion > 0 && v.RowVersion != expectedVersion {
		return nil, apiErr(http.StatusConflict, "VERSION_CONFLICT", "Concurrent modification detected")
	}
	if v.Status != "reviewing" {
		return nil, apiErr(http.StatusConflict, "INVALID_TRANSITION", "Only reviewing versions can be reviewed")
	}
	if v.AuthorID == u.ID {
		return nil, apiErr(http.StatusForbidden, "SELF_REVIEW_FORBIDDEN", "Author cannot review their own asset version; independent reviewer required")
	}
	decision := strings.ToLower(strings.TrimSpace(in.Decision))
	var nextStatus string
	switch decision {
	case "approve":
		nextStatus = "approved"
	case "return":
		nextStatus = "returned"
	default:
		return nil, apiErr(http.StatusBadRequest, "INVALID_DECISION", "decision must be approve or return")
	}

	now := s.NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE asset_versions SET status = ?, reviewer_id = ?, reviewer_name = ?, updated_at = ?, row_version = row_version + 1
		WHERE id = ? AND workspace_id = ? AND domain_id = ? AND row_version = ?
	`, nextStatus, u.ID, u.Nickname, now, versionID, ws, dom, v.RowVersion)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, apiErr(http.StatusConflict, "VERSION_CONFLICT", "Concurrent modification detected")
	}
	s.RecordAudit(ctx, s.db, u, "asset_version.review", "asset_version", versionID, v.RowVersion, v.RowVersion+1, in.Reason, requestID, map[string]any{"decision": decision})
	return s.GetAssetVersion(ctx, u, versionID)
}

func (s *Service) ActivateAssetVersion(ctx context.Context, u *model.User, versionID string, expectedVersion int, requestID string) (*model.AssetVersion, error) {
	if !u.HasRole("brand_reviewer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Brand reviewer or admin role required to activate version")
	}
	ws, dom := wsDom(u)
	v, err := s.GetAssetVersion(ctx, u, versionID)
	if err != nil {
		return nil, err
	}
	if expectedVersion > 0 && v.RowVersion != expectedVersion {
		return nil, apiErr(http.StatusConflict, "VERSION_CONFLICT", "Concurrent modification detected")
	}
	if v.Status != "approved" {
		return nil, apiErr(http.StatusConflict, "INVALID_TRANSITION", "Version must be approved before activation")
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := s.NowISO()
	// Mark previous active version(s) of the same asset as superseded (history immutable!)
	_, err = tx.ExecContext(ctx, `
		UPDATE asset_versions SET status = 'superseded', updated_at = ?, row_version = row_version + 1
		WHERE asset_id = ? AND workspace_id = ? AND domain_id = ? AND status = 'active' AND id != ?
	`, now, v.AssetID, ws, dom, versionID)
	if err != nil {
		return nil, err
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE asset_versions SET status = 'active', updated_at = ?, row_version = row_version + 1
		WHERE id = ? AND workspace_id = ? AND domain_id = ? AND row_version = ?
	`, now, versionID, ws, dom, v.RowVersion)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, apiErr(http.StatusConflict, "VERSION_CONFLICT", "Concurrent modification detected")
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE assets SET status = 'active', current_version_id = ?, updated_at = ?, row_version = row_version + 1
		WHERE id = ? AND workspace_id = ? AND domain_id = ?
	`, versionID, now, v.AssetID, ws, dom)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(ctx, tx, u, "asset_version.activate", "asset_version", versionID, v.RowVersion, v.RowVersion+1, "", requestID, map[string]any{"asset_id": v.AssetID, "version_no": v.VersionNo})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetAssetVersion(ctx, u, versionID)
}

type WithdrawResult struct {
	Version             *model.AssetVersion `json:"version"`
	AffectedShares      []string            `json:"affected_shares"`
	AffectedCollections []string            `json:"affected_collections"`
	OfflineNotice       string              `json:"offline_notice"`
}

func (s *Service) WithdrawAssetVersion(ctx context.Context, u *model.User, versionID string, in WithdrawVersionInput, requestID string) (*WithdrawResult, error) {
	if !u.HasRole("brand_reviewer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Brand reviewer or admin role required to withdraw version")
	}
	ws, dom := wsDom(u)
	v, err := s.GetAssetVersion(ctx, u, versionID)
	if err != nil {
		return nil, err
	}
	if v.Status == "withdrawn" {
		return nil, apiErr(http.StatusConflict, "ALREADY_WITHDRAWN", "Version is already withdrawn")
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		reason = "品牌规范或版权变更撤回"
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := s.NowISO()
	_, err = tx.ExecContext(ctx, `
		UPDATE asset_versions
		SET status = 'withdrawn', withdrawn_reason = ?, replacement_version_id = ?, updated_at = ?, row_version = row_version + 1
		WHERE id = ? AND workspace_id = ? AND domain_id = ?
	`, reason, strings.TrimSpace(in.ReplacementVersionID), now, versionID, ws, dom)
	if err != nil {
		return nil, err
	}

	// If this was the current version on asset, update asset status or switch to replacement if active
	var curVer string
	_ = tx.QueryRowContext(ctx, `SELECT current_version_id FROM assets WHERE id = ?`, v.AssetID).Scan(&curVer)
	if curVer == versionID {
		if in.ReplacementVersionID != "" {
			_, _ = tx.ExecContext(ctx, `UPDATE assets SET current_version_id = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?`, in.ReplacementVersionID, now, v.AssetID)
		} else {
			_, _ = tx.ExecContext(ctx, `UPDATE assets SET status = 'withdrawn', updated_at = ?, row_version = row_version + 1 WHERE id = ?`, now, v.AssetID)
		}
	}

	// Find affected collections & active share grants (never silently swap v1 -> v2 in shares!)
	affectedColls := []string{}
	crows, _ := tx.QueryContext(ctx, `
		SELECT DISTINCT c.code || ' ' || c.title
		FROM collection_items ci JOIN collections c ON c.id = ci.collection_id
		WHERE ci.asset_version_id = ? AND ci.workspace_id = ? AND ci.domain_id = ?
	`, versionID, ws, dom)
	if crows != nil {
		for crows.Next() {
			var label string
			if err := crows.Scan(&label); err == nil {
				affectedColls = append(affectedColls, label)
			}
		}
		crows.Close()
	}

	affectedShares := []string{}
	srows, _ := tx.QueryContext(ctx, `
		SELECT DISTINCT sg.id || ' (' || sg.title || ')'
		FROM share_grants sg
		JOIN collection_items ci ON ci.collection_id = sg.collection_id
		WHERE ci.asset_version_id = ? AND sg.workspace_id = ? AND sg.domain_id = ? AND sg.revoked_at = ''
	`, versionID, ws, dom)
	if srows != nil {
		for srows.Next() {
			var label string
			if err := srows.Scan(&label); err == nil {
				affectedShares = append(affectedShares, label)
			}
		}
		srows.Close()
	}

	s.RecordAudit(ctx, tx, u, "asset_version.withdraw", "asset_version", versionID, v.RowVersion, v.RowVersion+1, reason, requestID, map[string]any{
		"replacement_version_id": in.ReplacementVersionID,
		"affected_shares":        affectedShares,
	})
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	updated, err := s.GetAssetVersion(ctx, u, versionID)
	if err != nil {
		return nil, err
	}
	return &WithdrawResult{
		Version:             updated,
		AffectedShares:      affectedShares,
		AffectedCollections: affectedColls,
		OfflineNotice:       OfflineCopyNotice,
	}, nil
}

// === VI Guidelines ===

func (s *Service) ListGuidelines(ctx context.Context, u *model.User, brandID string) ([]model.GuidelineVersion, error) {
	ws, dom := wsDom(u)
	q := `
		SELECT g.id, g.brand_id, b.title, g.version_no, g.title, g.rules_json, COALESCE(g.file_id,''),
		       g.author_id, g.author_name, g.publisher_id, g.publisher_name, g.status, g.row_version, g.created_at, g.updated_at
		FROM guideline_versions g
		JOIN brands b ON b.id = g.brand_id
		WHERE g.workspace_id = ? AND g.domain_id = ?
	`
	args := []any{ws, dom}
	if brandID != "" {
		q += ` AND g.brand_id = ?`
		args = append(args, brandID)
	}
	q += ` ORDER BY g.version_no DESC, g.created_at DESC`

	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.GuidelineVersion{}
	for rows.Next() {
		var g model.GuidelineVersion
		var raw string
		if err := rows.Scan(&g.ID, &g.BrandID, &g.BrandTitle, &g.VersionNo, &g.Title, &raw, &g.FileID,
			&g.AuthorID, &g.AuthorName, &g.PublisherID, &g.PublisherName, &g.Status, &g.RowVersion, &g.CreatedAt, &g.UpdatedAt); err == nil {
			_ = json.Unmarshal([]byte(raw), &g.Rules)
			if g.Status == "draft" && u != nil && (u.HasRole("brand_reviewer") || u.HasRole("admin")) {
				g.AllowedActions = []string{"publish", "delete_draft"}
			}
			out = append(out, g)
		}
	}
	return out, nil
}

func (s *Service) CreateGuidelineDraft(ctx context.Context, u *model.User, in CreateGuidelineInput, requestID string) (*model.GuidelineVersion, error) {
	ws, dom := wsDom(u)
	brandID := strings.TrimSpace(in.BrandID)
	if brandID == "" {
		_ = s.db.QueryRowContext(ctx, `SELECT id FROM brands WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at ASC LIMIT 1`, ws, dom).Scan(&brandID)
	}
	if brandID == "" || strings.TrimSpace(in.Title) == "" {
		return nil, apiErr(http.StatusBadRequest, "VALIDATION_ERROR", "brand_id and title are required")
	}
	var maxVer int
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(MAX(version_no), 0) FROM guideline_versions WHERE brand_id = ?`, brandID).Scan(&maxVer)
	nextVer := maxVer + 1
	gid := newID("gdl")
	now := s.NowISO()
	rulesBytes, _ := json.Marshal(in.Rules)
	var fileID sql.NullString
	if strings.TrimSpace(in.FileID) != "" {
		fileID = sql.NullString{String: in.FileID, Valid: true}
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO guideline_versions (id, workspace_id, domain_id, brand_id, version_no, title, rules_json, file_id, author_id, author_name, status, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, 1)
	`, gid, ws, dom, brandID, nextVer, strings.TrimSpace(in.Title), string(rulesBytes), fileID, u.ID, u.Nickname, now, now)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(ctx, s.db, u, "guideline.create_draft", "guideline", gid, 0, 1, "", requestID, map[string]any{"version_no": nextVer})
	list, _ := s.ListGuidelines(ctx, u, brandID)
	for i := range list {
		if list[i].ID == gid {
			return &list[i], nil
		}
	}
	return nil, apiErr(http.StatusInternalServerError, "INTERNAL", "Failed to reload guideline")
}

func (s *Service) PublishGuideline(ctx context.Context, u *model.User, guidelineID, requestID string) (*model.GuidelineVersion, error) {
	if !u.HasRole("brand_reviewer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Brand owner/reviewer role required to publish guideline")
	}
	ws, dom := wsDom(u)
	var brandID, status string
	var rowVer int
	err := s.db.QueryRowContext(ctx, `SELECT brand_id, status, row_version FROM guideline_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?`, guidelineID, ws, dom).
		Scan(&brandID, &status, &rowVer)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "GUIDELINE_NOT_FOUND", "Guideline version not found")
	}
	if status != "draft" {
		return nil, apiErr(http.StatusConflict, "INVALID_TRANSITION", "Only draft guideline can be published")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := s.NowISO()
	_, _ = tx.ExecContext(ctx, `UPDATE guideline_versions SET status = 'superseded', updated_at = ?, row_version = row_version + 1 WHERE brand_id = ? AND status = 'published' AND id != ?`, now, brandID, guidelineID)
	_, err = tx.ExecContext(ctx, `UPDATE guideline_versions SET status = 'published', publisher_id = ?, publisher_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?`, u.ID, u.Nickname, now, guidelineID)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(ctx, tx, u, "guideline.publish", "guideline", guidelineID, rowVer, rowVer+1, "", requestID, nil)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	list, _ := s.ListGuidelines(ctx, u, brandID)
	for i := range list {
		if list[i].ID == guidelineID {
			return &list[i], nil
		}
	}
	return nil, apiErr(http.StatusInternalServerError, "INTERNAL", "Failed to reload guideline")
}
