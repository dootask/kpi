package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/dootask/brand/internal/imgproc"
	"github.com/dootask/brand/internal/model"
)

type CreatePresetInput struct {
	Code            string  `json:"code"`
	Title           string  `json:"title"`
	Width           int     `json:"width"`
	Height          int     `json:"height"`
	Fit             string  `json:"fit"`
	FocalX          float64 `json:"focal_x"`
	FocalY          float64 `json:"focal_y"`
	Format          string  `json:"format"`
	Background      string  `json:"background"`
	Quality         int     `json:"quality"`
	WatermarkPolicy string  `json:"watermark_policy"`
}

type RenditionRequestInput struct {
	PresetID string `json:"preset_id"`
}

type CollectionItemInput struct {
	AssetVersionID  string `json:"asset_version_id"`
	PresetID        string `json:"preset_id"`
	IncludeOriginal bool   `json:"include_original"`
}

type CreateCollectionInput struct {
	Code         string                `json:"code"`
	Title        string                `json:"title"`
	Description  string                `json:"description"`
	CampaignName string                `json:"campaign_name"`
	Items        []CollectionItemInput `json:"items"`
}

type SharePreviewInput struct {
	Purpose       string `json:"purpose"`
	Territory     string `json:"territory"`
	MediaChannel  string `json:"media_channel"`
	AllowOriginal bool   `json:"allow_original"`
}

type CreateShareInput struct {
	Title         string `json:"title"`
	Purpose       string `json:"purpose"`
	Territory     string `json:"territory"`
	MediaChannel  string `json:"media_channel"`
	AllowOriginal bool   `json:"allow_original"`
	Password      string `json:"password"`
	ExpiresAt     string `json:"expires_at"`
	MaxDownloads  int    `json:"max_downloads"`
}

type PublicDownloadInput struct {
	Password       string `json:"password"`
	SessionToken   string `json:"session_token"`
	RequestKey     string `json:"request_key"`
	AssetVersionID string `json:"asset_version_id"`
	PresetID       string `json:"preset_id"`
	Purpose        string `json:"purpose"`
}

// === Rendition Presets & Local Safe Image Processing (BR-01, BR-06) ===

func (s *Service) ListRenditionPresets(ctx context.Context, u *model.User) ([]model.RenditionPreset, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, code, version_no, title, width, height, fit, focal_x, focal_y, format, background, quality, watermark_policy, status, row_version, created_at, updated_at
		FROM rendition_presets WHERE workspace_id = ? AND domain_id = ? ORDER BY code ASC, version_no DESC
	`, ws, dom)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.RenditionPreset{}
	for rows.Next() {
		var p model.RenditionPreset
		if err := rows.Scan(&p.ID, &p.Code, &p.VersionNo, &p.Title, &p.Width, &p.Height, &p.Fit, &p.FocalX, &p.FocalY, &p.Format, &p.Background, &p.Quality, &p.WatermarkPolicy, &p.Status, &p.RowVersion, &p.CreatedAt, &p.UpdatedAt); err == nil {
			out = append(out, p)
		}
	}
	return out, nil
}

func (s *Service) GetRenditionPreset(ctx context.Context, ws, dom, presetID string) (*model.RenditionPreset, error) {
	var p model.RenditionPreset
	err := s.db.QueryRowContext(ctx, `
		SELECT id, code, version_no, title, width, height, fit, focal_x, focal_y, format, background, quality, watermark_policy, status, row_version, created_at, updated_at
		FROM rendition_presets WHERE id = ? AND workspace_id = ? AND domain_id = ?
	`, presetID, ws, dom).Scan(&p.ID, &p.Code, &p.VersionNo, &p.Title, &p.Width, &p.Height, &p.Fit, &p.FocalX, &p.FocalY, &p.Format, &p.Background, &p.Quality, &p.WatermarkPolicy, &p.Status, &p.RowVersion, &p.CreatedAt, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "PRESET_NOT_FOUND", "Rendition preset not found")
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

func (s *Service) CreateRenditionPreset(ctx context.Context, u *model.User, in CreatePresetInput, requestID string) (*model.RenditionPreset, error) {
	if !u.HasRole("brand_reviewer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Brand reviewer or admin role required to create rendition presets")
	}
	ws, dom := wsDom(u)
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	title := strings.TrimSpace(in.Title)
	if code == "" || title == "" || in.Width <= 0 || in.Height <= 0 || in.Width > 4096 || in.Height > 4096 {
		return nil, apiErr(http.StatusBadRequest, "VALIDATION_ERROR", "code, title, and valid width/height (1..4096) are required")
	}
	fit := strings.ToLower(fallbackStr(in.Fit, "crop"))
	if fit != "crop" && fit != "cover" && fit != "contain" {
		return nil, apiErr(http.StatusBadRequest, "INVALID_FIT", "fit must be crop, cover, or contain")
	}
	format := strings.ToLower(fallbackStr(in.Format, "jpeg"))
	if format != "png" && format != "jpeg" {
		return nil, apiErr(http.StatusBadRequest, "INVALID_FORMAT", "format must be png or jpeg")
	}
	fx := in.FocalX
	fy := in.FocalY
	if fx <= 0 && fy <= 0 {
		fx, fy = 0.5, 0.5
	}
	quality := in.Quality
	if quality < 10 || quality > 100 {
		quality = 90
	}
	wm := strings.ToLower(fallbackStr(in.WatermarkPolicy, "none"))
	if wm != "none" && wm != "subtle_text" && wm != "corner_tag" {
		wm = "none"
	}

	var maxVer int
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(MAX(version_no), 0) FROM rendition_presets WHERE workspace_id = ? AND domain_id = ? AND code = ?`, ws, dom, code).Scan(&maxVer)
	nextVer := maxVer + 1
	pid := newID("prs")
	now := s.NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO rendition_presets (id, workspace_id, domain_id, code, version_no, title, width, height, fit, focal_x, focal_y, format, background, quality, watermark_policy, status, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 1)
	`, pid, ws, dom, code, nextVer, title, in.Width, in.Height, fit, fx, fy, format, fallbackStr(in.Background, "#FFFFFF"), quality, wm, now, now)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(ctx, s.db, u, "preset.create", "rendition_preset", pid, 0, nextVer, "", requestID, map[string]any{"code": code, "width": in.Width, "height": in.Height})
	return s.GetRenditionPreset(ctx, ws, dom, pid)
}

func (s *Service) listVersionRenditions(ctx context.Context, ws, dom, versionID string) []model.Rendition {
	rows, err := s.db.QueryContext(ctx, `
		SELECT r.id, r.asset_version_id, a.code, a.title, av.version_no, r.preset_id, p.code, p.title, p.format,
		       r.params_digest, COALESCE(r.file_id,''), r.width, r.height, r.byte_size, r.error_message, r.status, r.row_version, r.created_at, r.updated_at
		FROM renditions r
		JOIN asset_versions av ON av.id = r.asset_version_id
		JOIN assets a ON a.id = av.asset_id
		JOIN rendition_presets p ON p.id = r.preset_id
		WHERE r.asset_version_id = ? AND r.workspace_id = ? AND r.domain_id = ?
		ORDER BY r.created_at DESC
	`, versionID, ws, dom)
	if err != nil {
		return []model.Rendition{}
	}
	defer rows.Close()
	out := []model.Rendition{}
	for rows.Next() {
		var r model.Rendition
		if err := rows.Scan(&r.ID, &r.AssetVersionID, &r.AssetCode, &r.AssetTitle, &r.VersionNo, &r.PresetID, &r.PresetCode, &r.PresetTitle, &r.Format,
			&r.ParamsDigest, &r.FileID, &r.Width, &r.Height, &r.ByteSize, &r.ErrorMessage, &r.Status, &r.RowVersion, &r.CreatedAt, &r.UpdatedAt); err == nil {
			out = append(out, r)
		}
	}
	return out
}

func (s *Service) ListRenditions(ctx context.Context, u *model.User, limit int) ([]model.Rendition, error) {
	ws, dom := wsDom(u)
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT r.id, r.asset_version_id, a.code, a.title, av.version_no, r.preset_id, p.code, p.title, p.format,
		       r.params_digest, COALESCE(r.file_id,''), r.width, r.height, r.byte_size, r.error_message, r.status, r.row_version, r.created_at, r.updated_at
		FROM renditions r
		JOIN asset_versions av ON av.id = r.asset_version_id
		JOIN assets a ON a.id = av.asset_id
		JOIN rendition_presets p ON p.id = r.preset_id
		WHERE r.workspace_id = ? AND r.domain_id = ?
		ORDER BY r.updated_at DESC LIMIT ?
	`, ws, dom, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Rendition{}
	for rows.Next() {
		var r model.Rendition
		if err := rows.Scan(&r.ID, &r.AssetVersionID, &r.AssetCode, &r.AssetTitle, &r.VersionNo, &r.PresetID, &r.PresetCode, &r.PresetTitle, &r.Format,
			&r.ParamsDigest, &r.FileID, &r.Width, &r.Height, &r.ByteSize, &r.ErrorMessage, &r.Status, &r.RowVersion, &r.CreatedAt, &r.UpdatedAt); err == nil {
			out = append(out, r)
		}
	}
	return out, nil
}

func (s *Service) PreviewRendition(ctx context.Context, u *model.User, versionID, presetID string) (*model.RenditionPreviewResult, error) {
	ws, dom := wsDom(u)
	ver, err := s.GetAssetVersion(ctx, u, versionID)
	if err != nil {
		return nil, err
	}
	preset, err := s.GetRenditionPreset(ctx, ws, dom, presetID)
	if err != nil {
		return nil, err
	}

	params := imgproc.RenditionParams{
		Width:           preset.Width,
		Height:          preset.Height,
		Fit:             preset.Fit,
		FocalX:          preset.FocalX,
		FocalY:          preset.FocalY,
		Format:          preset.Format,
		Background:      preset.Background,
		Quality:         preset.Quality,
		WatermarkPolicy: preset.WatermarkPolicy,
	}
	paramsDigest := imgproc.ComputeParamsDigest(ver.Digest, params)

	res := &model.RenditionPreviewResult{
		Eligible:     true,
		SourceKind:   ver.DetectedKind,
		SourceWidth:  ver.Width,
		SourceHeight: ver.Height,
		SourcePixels: int64(ver.Width) * int64(ver.Height),
		PixelBudget:  s.cfg.MaxPixels,
		TargetWidth:  preset.Width,
		TargetHeight: preset.Height,
		ParamsDigest: paramsDigest,
		BlockReasons: []string{},
		Warnings:     []string{},
	}

	if ver.Status == "withdrawn" {
		res.Eligible = false
		res.BlockReasons = append(res.BlockReasons, "该版本已撤回，不可生成新衍生图")
	}

	// Only PNG/JPEG support local raster rendition (BR-06: no fake PSD/AI/font/SVG raster conversion)
	if ver.DetectedKind != "png" && ver.DetectedKind != "jpeg" {
		res.Eligible = false
		switch ver.DetectedKind {
		case "svg":
			res.BlockReasons = append(res.BlockReasons, "矢量 Logo 原件请直接按受控原件下载，不以位图放大冒充矢量")
		case "psd", "ai", "pdf":
			res.BlockReasons = append(res.BlockReasons, fmt.Sprintf("%s 源文件不支持本地自动栅格转换，请下载原件或上传独立配套预览图", strings.ToUpper(ver.DetectedKind)))
		case "font":
			res.BlockReasons = append(res.BlockReasons, "字体包不支持图像衍生处理，仅保留元数据与受控原件下载")
		default:
			res.BlockReasons = append(res.BlockReasons, fmt.Sprintf("格式 %s 不在本地衍生白名单（PNG/JPEG）内", ver.DetectedKind))
		}
	}

	// Pixel and dimension safety budget check (BR-01)
	if res.SourcePixels > s.cfg.MaxPixels || ver.Width > s.cfg.MaxDimension || ver.Height > s.cfg.MaxDimension {
		res.Eligible = false
		res.BlockReasons = append(res.BlockReasons, fmt.Sprintf("源图尺寸 %dx%d（%d 像素）超出本地安全像素预算（上限 %d 像素 / 单边 %dpx），已拒绝处理防内存失控",
			ver.Width, ver.Height, res.SourcePixels, s.cfg.MaxPixels, s.cfg.MaxDimension))
	}

	if ver.Width > 0 && ver.Height > 0 && (preset.Width > ver.Width || preset.Height > ver.Height) {
		res.Warnings = append(res.Warnings, "目标衍生尺寸大于源图尺寸，将会进行插值放大")
	}

	var existingID string
	_ = s.db.QueryRowContext(ctx, `
		SELECT id FROM renditions WHERE workspace_id = ? AND domain_id = ? AND asset_version_id = ? AND params_digest = ? AND status = 'ready'
	`, ws, dom, versionID, paramsDigest).Scan(&existingID)
	if existingID != "" {
		res.ExistingReadyID = existingID
		res.Warnings = append(res.Warnings, "同源版与参数摘要已存在有效衍生图，提交将直接复用而不重复生成")
	}

	return res, nil
}

func (s *Service) CreateRendition(ctx context.Context, u *model.User, versionID, presetID, requestID string) (*model.Rendition, *model.Job, bool, error) {
	if !u.HasRole("designer") && !u.HasRole("brand_reviewer") && !u.HasRole("admin") {
		return nil, nil, false, apiErr(http.StatusForbidden, "FORBIDDEN", "Designer or admin role required to render presets")
	}
	ws, dom := wsDom(u)
	preview, err := s.PreviewRendition(ctx, u, versionID, presetID)
	if err != nil {
		return nil, nil, false, err
	}
	if !preview.Eligible {
		return nil, nil, false, apiErr(http.StatusUnprocessableEntity, "RENDITION_BLOCKED", strings.Join(preview.BlockReasons, "；"))
	}

	// Deduplicate by (asset_version_id, params_digest) (BR-01)
	if preview.ExistingReadyID != "" {
		existing := s.getRenditionByID(ctx, ws, dom, preview.ExistingReadyID)
		if existing != nil {
			return existing, nil, true, nil
		}
	}

	now := s.NowISO()
	rendID := newID("rnd")
	jobID := newID("job")

	// Upsert queued rendition (if a previous failed rendition has same params_digest, reset it for retry)
	var existingFailedID string
	_ = s.db.QueryRowContext(ctx, `
		SELECT id FROM renditions WHERE workspace_id = ? AND domain_id = ? AND asset_version_id = ? AND params_digest = ?
	`, ws, dom, versionID, preview.ParamsDigest).Scan(&existingFailedID)

	if existingFailedID != "" {
		rendID = existingFailedID
		_, err = s.db.ExecContext(ctx, `
			UPDATE renditions SET status = 'queued', error_message = '', updated_at = ?, row_version = row_version + 1 WHERE id = ?
		`, now, rendID)
		if err != nil {
			return nil, nil, false, err
		}
	} else {
		_, err = s.db.ExecContext(ctx, `
			INSERT INTO renditions (id, workspace_id, domain_id, asset_version_id, preset_id, params_digest, status, created_at, updated_at, row_version)
			VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, 1)
		`, rendID, ws, dom, versionID, presetID, preview.ParamsDigest, now, now)
		if err != nil {
			return nil, nil, false, err
		}
	}

	payloadJSON, _ := json.Marshal(map[string]any{"asset_version_id": versionID, "preset_id": presetID, "params_digest": preview.ParamsDigest})
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO jobs (id, workspace_id, domain_id, kind, ref_id, dedupe_key, status, attempts, payload_json, created_by, created_at, updated_at, row_version)
		VALUES (?, ?, ?, 'rendition', ?, ?, 'queued', 0, ?, ?, ?, ?, 1)
	`, jobID, ws, dom, rendID, preview.ParamsDigest, string(payloadJSON), u.ID, now, now)
	if err != nil {
		return nil, nil, false, err
	}

	// Execute synchronously inside bounded timeout so result is deterministic and durable (and restarts resume any queued jobs)
	if err := s.executeRenditionJob(ctx, ws, dom, jobID, rendID); err != nil {
		rend := s.getRenditionByID(ctx, ws, dom, rendID)
		job, _ := s.GetJob(ctx, u, jobID)
		return rend, job, false, apiErr(http.StatusUnprocessableEntity, "RENDITION_FAILED", err.Error())
	}

	s.RecordAudit(ctx, s.db, u, "rendition.create", "rendition", rendID, 0, 1, "", requestID, map[string]any{"version_id": versionID, "preset_id": presetID, "params_digest": preview.ParamsDigest})
	rend := s.getRenditionByID(ctx, ws, dom, rendID)
	job, _ := s.GetJob(ctx, u, jobID)
	return rend, job, false, nil
}

func (s *Service) executeRenditionJob(ctx context.Context, ws, dom, jobID, rendID string) error {
	now := s.NowISO()
	leaseUntil := s.Now().Add(60 * time.Second).Format(time.RFC3339)
	_, _ = s.db.ExecContext(ctx, `UPDATE jobs SET status = 'processing', attempts = attempts + 1, lease_until = ?, updated_at = ? WHERE id = ?`, leaseUntil, now, jobID)
	_, _ = s.db.ExecContext(ctx, `UPDATE renditions SET status = 'processing', updated_at = ? WHERE id = ?`, now, rendID)

	failJob := func(err error) error {
		ts := s.NowISO()
		_, _ = s.db.ExecContext(ctx, `UPDATE renditions SET status = 'failed', file_id = NULL, error_message = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?`, err.Error(), ts, rendID)
		_, _ = s.db.ExecContext(ctx, `UPDATE jobs SET status = 'failed', error_message = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?`, err.Error(), ts, jobID)
		return err
	}

	var versionID, presetID string
	if err := s.db.QueryRowContext(ctx, `SELECT asset_version_id, preset_id FROM renditions WHERE id = ?`, rendID).Scan(&versionID, &presetID); err != nil {
		return failJob(err)
	}
	var fileID string
	var authorID int64
	if err := s.db.QueryRowContext(ctx, `SELECT file_id, author_id FROM asset_versions WHERE id = ?`, versionID).Scan(&fileID, &authorID); err != nil {
		return failJob(err)
	}
	srcFile, err := s.GetFileRecord(ctx, ws, dom, fileID)
	if err != nil {
		return failJob(err)
	}
	srcBytes, err := s.ReadFileBytes(srcFile)
	if err != nil {
		return failJob(err)
	}
	preset, err := s.GetRenditionPreset(ctx, ws, dom, presetID)
	if err != nil {
		return failJob(err)
	}

	renderCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	outBytes, outW, outH, err := imgproc.RenderRaster(renderCtx, srcBytes, s.cfg.MaxPixels, s.cfg.MaxDimension, imgproc.RenditionParams{
		Width:           preset.Width,
		Height:          preset.Height,
		Fit:             preset.Fit,
		FocalX:          preset.FocalX,
		FocalY:          preset.FocalY,
		Format:          preset.Format,
		Background:      preset.Background,
		Quality:         preset.Quality,
		WatermarkPolicy: preset.WatermarkPolicy,
	})
	if err != nil {
		return failJob(err)
	}

	ext := ".jpg"
	mimeType := "image/jpeg"
	kind := "jpeg"
	if preset.Format == "png" {
		ext = ".png"
		mimeType = "image/png"
		kind = "png"
	}
	baseName := strings.TrimSuffix(srcFile.OriginalName, filepath.Ext(srcFile.OriginalName))
	outName := fmt.Sprintf("%s_%s_%dx%d%s", baseName, strings.ToLower(preset.Code), outW, outH, ext)

	outFile, err := s.SaveGeneratedFile(ctx, ws, dom, authorID, outName, mimeType, kind, "rendition", outW, outH, outBytes)
	if err != nil {
		return failJob(err)
	}

	doneAt := s.NowISO()
	resJSON, _ := json.Marshal(map[string]any{"file_id": outFile.ID, "width": outW, "height": outH, "byte_size": outFile.ByteSize})
	_, err = s.db.ExecContext(ctx, `
		UPDATE renditions SET status = 'ready', file_id = ?, width = ?, height = ?, byte_size = ?, error_message = '', updated_at = ?, row_version = row_version + 1
		WHERE id = ?
	`, outFile.ID, outW, outH, outFile.ByteSize, doneAt, rendID)
	if err != nil {
		return failJob(err)
	}
	_, _ = s.db.ExecContext(ctx, `UPDATE jobs SET status = 'ready', result_json = ?, error_message = '', updated_at = ?, row_version = row_version + 1 WHERE id = ?`, string(resJSON), doneAt, jobID)
	return nil
}

func (s *Service) getRenditionByID(ctx context.Context, ws, dom, rendID string) *model.Rendition {
	var r model.Rendition
	err := s.db.QueryRowContext(ctx, `
		SELECT r.id, r.asset_version_id, a.code, a.title, av.version_no, r.preset_id, p.code, p.title, p.format,
		       r.params_digest, COALESCE(r.file_id,''), r.width, r.height, r.byte_size, r.error_message, r.status, r.row_version, r.created_at, r.updated_at
		FROM renditions r
		JOIN asset_versions av ON av.id = r.asset_version_id
		JOIN assets a ON a.id = av.asset_id
		JOIN rendition_presets p ON p.id = r.preset_id
		WHERE r.id = ? AND r.workspace_id = ? AND r.domain_id = ?
	`, rendID, ws, dom).Scan(&r.ID, &r.AssetVersionID, &r.AssetCode, &r.AssetTitle, &r.VersionNo, &r.PresetID, &r.PresetCode, &r.PresetTitle, &r.Format,
		&r.ParamsDigest, &r.FileID, &r.Width, &r.Height, &r.ByteSize, &r.ErrorMessage, &r.Status, &r.RowVersion, &r.CreatedAt, &r.UpdatedAt)
	if err != nil {
		return nil
	}
	return &r
}

// === Collections & Controlled External Brand Portals (BR-02, BR-03, BR-04, BR-05) ===

func (s *Service) ListCollections(ctx context.Context, u *model.User) ([]model.Collection, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, code, title, description, campaign_name, owner_id, owner_name, status, row_version, created_at, updated_at
		FROM collections WHERE workspace_id = ? AND domain_id = ? ORDER BY updated_at DESC
	`, ws, dom)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Collection{}
	for rows.Next() {
		var c model.Collection
		if err := rows.Scan(&c.ID, &c.Code, &c.Title, &c.Description, &c.CampaignName, &c.OwnerID, &c.OwnerName, &c.Status, &c.RowVersion, &c.CreatedAt, &c.UpdatedAt); err == nil {
			c.Items = s.listCollectionItems(ctx, ws, dom, c.ID)
			_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM share_grants WHERE collection_id = ? AND revoked_at = '' AND expires_at >= ?`, c.ID, s.NowISO()).Scan(&c.ActiveShares)
			out = append(out, c)
		}
	}
	return out, nil
}

func (s *Service) GetCollection(ctx context.Context, u *model.User, collID string) (*model.Collection, error) {
	list, err := s.ListCollections(ctx, u)
	if err != nil {
		return nil, err
	}
	for i := range list {
		if list[i].ID == collID {
			return &list[i], nil
		}
	}
	return nil, apiErr(http.StatusNotFound, "COLLECTION_NOT_FOUND", "Collection not found")
}

func (s *Service) listCollectionItems(ctx context.Context, ws, dom, collID string) []model.CollectionItem {
	rows, err := s.db.QueryContext(ctx, `
		SELECT ci.id, ci.collection_id, a.id, a.code, a.title, a.type, ci.asset_version_id, av.version_no, av.status,
		       COALESCE(ci.preset_id,''), COALESCE(p.title,''), ci.include_original, ci.position,
		       COALESCE(av.preview_file_id, CASE WHEN f.detected_kind IN ('png','jpeg','svg') THEN av.file_id ELSE '' END)
		FROM collection_items ci
		JOIN asset_versions av ON av.id = ci.asset_version_id
		JOIN assets a ON a.id = av.asset_id
		JOIN files f ON f.id = av.file_id
		LEFT JOIN rendition_presets p ON p.id = ci.preset_id
		WHERE ci.collection_id = ? AND ci.workspace_id = ? AND ci.domain_id = ?
		ORDER BY ci.position ASC, ci.created_at ASC
	`, collID, ws, dom)
	if err != nil {
		return []model.CollectionItem{}
	}
	defer rows.Close()
	out := []model.CollectionItem{}
	for rows.Next() {
		var it model.CollectionItem
		var incOrig int
		if err := rows.Scan(&it.ID, &it.CollectionID, &it.AssetID, &it.AssetCode, &it.AssetTitle, &it.AssetType,
			&it.AssetVersionID, &it.VersionNo, &it.VersionStatus, &it.PresetID, &it.PresetTitle, &incOrig, &it.Position, &it.PreviewFileID); err == nil {
			it.IncludeOriginal = incOrig == 1
			it.LicenseStatus, _, _ = s.summarizeVersionRights(ctx, ws, dom, it.AssetVersionID, it.AssetType)
			out = append(out, it)
		}
	}
	return out
}

func (s *Service) CreateCollectionDraft(ctx context.Context, u *model.User, in CreateCollectionInput, requestID string) (*model.Collection, error) {
	ws, dom := wsDom(u)
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	title := strings.TrimSpace(in.Title)
	if code == "" || title == "" {
		return nil, apiErr(http.StatusBadRequest, "VALIDATION_ERROR", "code and title are required")
	}
	now := s.NowISO()
	cid := newID("col")

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO collections (id, workspace_id, domain_id, code, title, description, campaign_name, owner_id, owner_name, status, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 1)
	`, cid, ws, dom, code, title, strings.TrimSpace(in.Description), strings.TrimSpace(in.CampaignName), u.ID, u.Nickname, now, now)
	if err != nil {
		return nil, apiErr(http.StatusConflict, "COLLECTION_EXISTS", "Collection code already exists")
	}
	for idx, item := range in.Items {
		var presetVal sql.NullString
		if strings.TrimSpace(item.PresetID) != "" {
			presetVal = sql.NullString{String: item.PresetID, Valid: true}
		}
		_, err = tx.ExecContext(ctx, `
			INSERT INTO collection_items (id, workspace_id, domain_id, collection_id, asset_version_id, preset_id, include_original, position, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, newID("cli"), ws, dom, cid, item.AssetVersionID, presetVal, boolToInt(item.IncludeOriginal), idx, now)
		if err != nil {
			return nil, apiErr(http.StatusBadRequest, "INVALID_COLLECTION_ITEM", fmt.Sprintf("Invalid item at index %d: %v", idx, err))
		}
	}
	s.RecordAudit(ctx, tx, u, "collection.create", "collection", cid, 0, 1, "", requestID, map[string]any{"code": code, "items": len(in.Items)})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetCollection(ctx, u, cid)
}

func (s *Service) UpdateCollectionItems(ctx context.Context, u *model.User, collID string, items []CollectionItemInput, requestID string) (*model.Collection, error) {
	ws, dom := wsDom(u)
	if _, err := s.GetCollection(ctx, u, collID); err != nil {
		return nil, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	now := s.NowISO()
	_, _ = tx.ExecContext(ctx, `DELETE FROM collection_items WHERE collection_id = ? AND workspace_id = ? AND domain_id = ?`, collID, ws, dom)
	for idx, item := range items {
		var presetVal sql.NullString
		if strings.TrimSpace(item.PresetID) != "" {
			presetVal = sql.NullString{String: item.PresetID, Valid: true}
		}
		_, err = tx.ExecContext(ctx, `
			INSERT INTO collection_items (id, workspace_id, domain_id, collection_id, asset_version_id, preset_id, include_original, position, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, newID("cli"), ws, dom, collID, item.AssetVersionID, presetVal, boolToInt(item.IncludeOriginal), idx, now)
		if err != nil {
			return nil, apiErr(http.StatusBadRequest, "INVALID_COLLECTION_ITEM", err.Error())
		}
	}
	_, _ = tx.ExecContext(ctx, `UPDATE collections SET updated_at = ?, row_version = row_version + 1 WHERE id = ?`, now, collID)
	s.RecordAudit(ctx, tx, u, "collection.update_items", "collection", collID, 0, 0, "", requestID, map[string]any{"items": len(items)})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetCollection(ctx, u, collID)
}

func (s *Service) PreviewShare(ctx context.Context, u *model.User, collID string, in SharePreviewInput) (*model.SharePreviewResult, error) {
	ws, dom := wsDom(u)
	coll, err := s.GetCollection(ctx, u, collID)
	if err != nil {
		return nil, err
	}
	purpose := fallbackStr(in.Purpose, "partner_distribution")
	terr := fallbackStr(in.Territory, "CN")
	media := fallbackStr(in.MediaChannel, "digital")
	today := s.TodayDate()

	res := &model.SharePreviewResult{
		CollectionID:    coll.ID,
		CollectionTitle: coll.Title,
		CanShare:        len(coll.Items) > 0,
		Items:           make([]model.ShareItemEligibility, 0, len(coll.Items)),
		Notice:          OfflineCopyNotice,
	}

	for _, it := range coll.Items {
		ok, lic, reasons := s.evaluateSingleLicensePath(ctx, ws, dom, it.AssetVersionID, it.AssetType, purpose, terr, media, true, today)
		el := model.ShareItemEligibility{
			AssetVersionID: it.AssetVersionID,
			AssetCode:      it.AssetCode,
			AssetTitle:     it.AssetTitle,
			AssetType:      it.AssetType,
			VersionNo:      it.VersionNo,
			PresetID:       it.PresetID,
			PresetTitle:    it.PresetTitle,
			Eligible:       ok,
			BlockReasons:   reasons,
		}
		if lic != nil {
			el.MatchedLicense = lic.LicenseCode
		}
		if ok {
			res.EligibleCount++
		} else {
			res.BlockedCount++
			res.CanShare = false
		}
		res.Items = append(res.Items, el)
	}
	return res, nil
}

func (s *Service) ListShares(ctx context.Context, u *model.User) ([]model.ShareGrant, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.QueryContext(ctx, `
		SELECT sg.id, sg.collection_id, c.code, c.title, sg.title, sg.purpose, sg.territory, sg.media_channel,
		       sg.allow_original, sg.password_digest, sg.demo_token, sg.expires_at, sg.max_downloads,
		       sg.revoked_at, sg.created_by, sg.created_by_name, sg.created_at
		FROM share_grants sg
		JOIN collections c ON c.id = sg.collection_id
		WHERE sg.workspace_id = ? AND sg.domain_id = ?
		ORDER BY sg.created_at DESC
	`, ws, dom)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	nowISO := s.NowISO()
	out := []model.ShareGrant{}
	for rows.Next() {
		var sg model.ShareGrant
		var allowOrig int
		var pwDigest, demoToken string
		if err := rows.Scan(&sg.ID, &sg.CollectionID, &sg.CollectionCode, &sg.CollectionTitle, &sg.Title,
			&sg.Purpose, &sg.Territory, &sg.MediaChannel, &allowOrig, &pwDigest, &demoToken, &sg.ExpiresAt,
			&sg.MaxDownloads, &sg.RevokedAt, &sg.CreatedBy, &sg.CreatedByName, &sg.CreatedAt); err == nil {
			sg.AllowOriginal = allowOrig == 1
			sg.HasPassword = pwDigest != ""
			sg.OfflineNotice = OfflineCopyNotice
			_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM share_downloads WHERE grant_id = ? AND state = 'completed'`, sg.ID).Scan(&sg.CompletedDownloads)
			_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM share_downloads WHERE grant_id = ? AND state = 'reserved' AND reserved_until >= ?`, sg.ID, nowISO).Scan(&sg.ReservedDownloads)
			switch {
			case sg.RevokedAt != "":
				sg.Status = "revoked"
			case sg.ExpiresAt < nowISO:
				sg.Status = "expired"
			case sg.MaxDownloads > 0 && sg.CompletedDownloads+sg.ReservedDownloads >= sg.MaxDownloads:
				sg.Status = "exhausted"
			default:
				sg.Status = "active"
			}
			if demoToken != "" {
				sg.PublicPath = "/apps/brand/public/brand/" + demoToken
			}
			out = append(out, sg)
		}
	}
	return out, nil
}

func (s *Service) CreateShare(ctx context.Context, u *model.User, collID string, in CreateShareInput, requestID string) (*model.ShareGrant, error) {
	if !u.HasRole("brand_reviewer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Brand administrator or reviewer role required to create external share portal")
	}
	ws, dom := wsDom(u)

	// Strictly block creation if any item in the collection fails external rights verification (BR-02)
	preview, err := s.PreviewShare(ctx, u, collID, SharePreviewInput{
		Purpose:       in.Purpose,
		Territory:     in.Territory,
		MediaChannel:  in.MediaChannel,
		AllowOriginal: in.AllowOriginal,
	})
	if err != nil {
		return nil, err
	}
	if !preview.CanShare || preview.BlockedCount > 0 {
		blocked := []string{}
		for _, it := range preview.Items {
			if !it.Eligible {
				blocked = append(blocked, fmt.Sprintf("%s v%d: %s", it.AssetCode, it.VersionNo, strings.Join(it.BlockReasons, "、")))
			}
		}
		return nil, apiErr(http.StatusUnprocessableEntity, "SHARE_RIGHTS_BLOCKED", "精选集包含不符合外发版权条件的素材，已阻断创建外链："+strings.Join(blocked, "；"))
	}

	expiresAt := strings.TrimSpace(in.ExpiresAt)
	if expiresAt == "" {
		expiresAt = s.Now().AddDate(0, 0, 30).Format(time.RFC3339)
	} else if len(expiresAt) == 10 {
		expiresAt = expiresAt + "T23:59:59Z"
	}

	rawToken := randomToken(24)
	tokenDigest := sha256Hex([]byte(rawToken))
	pwDigest := ""
	if strings.TrimSpace(in.Password) != "" {
		pwDigest = sha256Hex([]byte("brand-pw-v1:" + strings.TrimSpace(in.Password)))
	}

	projBytes, _ := json.Marshal(preview.Items)
	now := s.NowISO()
	gid := newID("shr")
	title := fallbackStr(in.Title, preview.CollectionTitle+" 外发门户")
	purpose := fallbackStr(in.Purpose, "partner_distribution")
	terr := fallbackStr(in.Territory, "CN")
	media := fallbackStr(in.MediaChannel, "digital")

	_, err = s.db.ExecContext(ctx, `
		INSERT INTO share_grants (id, workspace_id, domain_id, collection_id, title, purpose, territory, media_channel, allow_original, projection_json, token_digest, demo_token, password_digest, expires_at, max_downloads, created_by, created_by_name, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, 1)
	`, gid, ws, dom, collID, title, purpose, terr, media, boolToInt(in.AllowOriginal), string(projBytes), tokenDigest, pwDigest, expiresAt, max(0, in.MaxDownloads), u.ID, u.Nickname, now, now)
	if err != nil {
		return nil, err
	}

	// Audit log NEVER records plaintext token or password (C2, C7)
	s.RecordAudit(ctx, s.db, u, "share.create", "share_grant", gid, 0, 1, "", requestID, map[string]any{
		"collection_id": collID,
		"expires_at":    expiresAt,
		"max_downloads": max(0, in.MaxDownloads),
		"has_password":  pwDigest != "",
	})

	return &model.ShareGrant{
		ID:            gid,
		CollectionID:  collID,
		Title:         title,
		Purpose:       purpose,
		Territory:     terr,
		MediaChannel:  media,
		AllowOriginal: in.AllowOriginal,
		HasPassword:   pwDigest != "",
		ExpiresAt:     expiresAt,
		MaxDownloads:  max(0, in.MaxDownloads),
		Status:        "active",
		CreatedBy:     u.ID,
		CreatedByName: u.Nickname,
		CreatedAt:     now,
		ShareToken:    rawToken,
		PublicPath:    "/apps/brand/public/brand/" + rawToken,
		OfflineNotice: OfflineCopyNotice,
	}, nil
}

func (s *Service) RevokeShare(ctx context.Context, u *model.User, shareID, reason, requestID string) error {
	if !u.HasRole("brand_reviewer") && !u.HasRole("admin") {
		return apiErr(http.StatusForbidden, "FORBIDDEN", "Brand administrator or reviewer role required to revoke share")
	}
	ws, dom := wsDom(u)
	now := s.NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE share_grants SET revoked_at = ?, updated_at = ?, row_version = row_version + 1
		WHERE id = ? AND workspace_id = ? AND domain_id = ? AND revoked_at = ''
	`, now, shareID, ws, dom)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return apiErr(http.StatusNotFound, "SHARE_NOT_FOUND", "Active share grant not found")
	}
	// Invalidate all short sessions immediately
	_, _ = s.db.ExecContext(ctx, `DELETE FROM share_sessions WHERE grant_id = ?`, shareID)
	s.RecordAudit(ctx, s.db, u, "share.revoke", "share_grant", shareID, 1, 2, reason, requestID, nil)
	return nil
}

// === Public Brand Portal (GET projection without consuming quota, POST transactional download) ===

type shareGrantRow struct {
	id, ws, dom, collID, collCode, collTitle, title, purpose, territory, media string
	allowOrig                                                                  bool
	pwDigest, expiresAt, revokedAt, lockedUntil                                string
	maxDownloads, failedPw                                                     int
}

func (s *Service) lookupShareByToken(ctx context.Context, rawToken string) (*shareGrantRow, error) {
	if strings.TrimSpace(rawToken) == "" {
		return nil, apiErr(http.StatusNotFound, "SHARE_UNAVAILABLE", "该品牌外链无效、已过期或已被撤销")
	}
	digest := sha256Hex([]byte(strings.TrimSpace(rawToken)))
	var g shareGrantRow
	var allowOrig int
	err := s.db.QueryRowContext(ctx, `
		SELECT sg.id, sg.workspace_id, sg.domain_id, sg.collection_id, c.code, c.title, sg.title, sg.purpose, sg.territory, sg.media_channel,
		       sg.allow_original, sg.password_digest, sg.expires_at, sg.revoked_at, sg.locked_until, sg.max_downloads, sg.failed_password_attempts
		FROM share_grants sg
		JOIN collections c ON c.id = sg.collection_id
		WHERE sg.token_digest = ?
	`, digest).Scan(&g.id, &g.ws, &g.dom, &g.collID, &g.collCode, &g.collTitle, &g.title, &g.purpose, &g.territory, &g.media,
		&allowOrig, &g.pwDigest, &g.expiresAt, &g.revokedAt, &g.lockedUntil, &g.maxDownloads, &g.failedPw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "SHARE_UNAVAILABLE", "该品牌外链无效、已过期或已被撤销")
	}
	if err != nil {
		return nil, err
	}
	g.allowOrig = allowOrig == 1
	// Neutral 404 for revoked or expired grants (C7)
	if g.revokedAt != "" || g.expiresAt < s.NowISO() {
		return nil, apiErr(http.StatusNotFound, "SHARE_UNAVAILABLE", "该品牌外链无效、已过期或已被撤销")
	}
	return &g, nil
}

func (s *Service) verifyShareSession(ctx context.Context, grantID, sessionToken string) bool {
	if strings.TrimSpace(sessionToken) == "" {
		return false
	}
	digest := sha256Hex([]byte(strings.TrimSpace(sessionToken)))
	var exp string
	err := s.db.QueryRowContext(ctx, `SELECT expires_at FROM share_sessions WHERE grant_id = ? AND session_digest = ?`, grantID, digest).Scan(&exp)
	if err != nil {
		return false
	}
	return exp >= s.NowISO()
}

// GetSharedBrandCollection serves GET /public/brand/{token}.
// NEVER consumes download quota (satisfies BR-03: GET prefetch does not consume count).
func (s *Service) GetSharedBrandCollection(ctx context.Context, rawToken, sessionToken string) (*model.PublicBrandPortal, error) {
	g, err := s.lookupShareByToken(ctx, rawToken)
	if err != nil {
		return nil, err
	}
	nowISO := s.NowISO()
	var used int
	_ = s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM share_downloads
		WHERE grant_id = ? AND (state = 'completed' OR (state = 'reserved' AND reserved_until >= ?))
	`, g.id, nowISO).Scan(&used)
	remaining := -1
	if g.maxDownloads > 0 {
		remaining = max(0, g.maxDownloads-used)
	}

	unlocked := g.pwDigest == "" || s.verifyShareSession(ctx, g.id, sessionToken)

	var brandTitle string
	_ = s.db.QueryRowContext(ctx, `SELECT title FROM brands WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at ASC LIMIT 1`, g.ws, g.dom).Scan(&brandTitle)

	portal := &model.PublicBrandPortal{
		GrantID:            g.id,
		Title:              g.title,
		CollectionCode:     g.collCode,
		CollectionTitle:    g.collTitle,
		BrandTitle:         brandTitle,
		Purpose:            g.purpose,
		Territory:          g.territory,
		MediaChannel:       g.media,
		AllowOriginal:      g.allowOrig,
		RequiresPassword:   g.pwDigest != "",
		Unlocked:           unlocked,
		ExpiresAt:          g.expiresAt,
		MaxDownloads:       g.maxDownloads,
		RemainingDownloads: remaining,
		OfflineNotice:      OfflineCopyNotice,
		Items:              []model.PublicPortalItem{},
	}

	if !unlocked {
		return portal, nil
	}

	items := s.listCollectionItems(ctx, g.ws, g.dom, g.collID)
	today := s.TodayDate()
	for _, it := range items {
		ok, _, reasons := s.evaluateSingleLicensePath(ctx, g.ws, g.dom, it.AssetVersionID, it.AssetType, g.purpose, g.territory, g.media, true, today)
		var w, h int
		var kind, replID string
		_ = s.db.QueryRowContext(ctx, `
			SELECT av.width, av.height, f.detected_kind, av.replacement_version_id
			FROM asset_versions av JOIN files f ON f.id = av.file_id WHERE av.id = ?
		`, it.AssetVersionID).Scan(&w, &h, &kind, &replID)

		replHint := ""
		if it.VersionStatus == "withdrawn" {
			if replID != "" {
				var replNo int
				_ = s.db.QueryRowContext(ctx, `SELECT version_no FROM asset_versions WHERE id = ?`, replID).Scan(&replNo)
				replHint = fmt.Sprintf("该版本已撤回，请联系品牌管理员获取替代版本（v%d）", replNo)
			} else {
				replHint = "该版本已撤回，请联系品牌管理员获取最新替代版本"
			}
		}

		portal.Items = append(portal.Items, model.PublicPortalItem{
			AssetVersionID:  it.AssetVersionID,
			AssetCode:       it.AssetCode,
			AssetTitle:      it.AssetTitle,
			AssetType:       it.AssetType,
			VersionNo:       it.VersionNo,
			PresetID:        it.PresetID,
			PresetTitle:     it.PresetTitle,
			IncludeOriginal: it.IncludeOriginal && g.allowOrig,
			Width:           w,
			Height:          h,
			FileFormat:      kind,
			Downloadable:    ok,
			BlockReasons:    reasons,
			ReplacementHint: replHint,
		})
	}
	return portal, nil
}

type PublicDownloadArtifact struct {
	SessionToken string
	FileName     string
	MimeType     string
	Data         []byte
	RequestKey   string
	Reused       bool
	Remaining    int
}

// DownloadSharedBrandAsset handles POST /public/brand/{token}/download.
// Enforces:
// 1. Password cooldown & short session verification;
// 2. Real-time re-verification of grant revocation, expiry, asset version withdrawal (BR-05), and live license expiry (BR-04);
// 3. Transactional quota reservation with concurrency protection and request_key idempotency (BR-03).
func (s *Service) DownloadSharedBrandAsset(ctx context.Context, rawToken string, in PublicDownloadInput) (*PublicDownloadArtifact, error) {
	g, err := s.lookupShareByToken(ctx, rawToken)
	if err != nil {
		return nil, err
	}
	now := s.Now()
	nowISO := now.Format(time.RFC3339)

	// 1. Password / short session verification with cooldown
	sessionToken := strings.TrimSpace(in.SessionToken)
	if g.pwDigest != "" {
		if !s.verifyShareSession(ctx, g.id, sessionToken) {
			if g.lockedUntil != "" && g.lockedUntil > nowISO {
				return nil, apiErr(http.StatusTooManyRequests, "PASSWORD_LOCKED", "口令连续输错次数过多，请稍后再试")
			}
			cand := sha256Hex([]byte("brand-pw-v1:" + strings.TrimSpace(in.Password)))
			if strings.TrimSpace(in.Password) == "" || cand != g.pwDigest {
				nextFails := g.failedPw + 1
				lockUntil := ""
				if nextFails >= 5 {
					lockUntil = now.Add(5 * time.Minute).Format(time.RFC3339)
					nextFails = 0
				}
				_, _ = s.db.ExecContext(ctx, `UPDATE share_grants SET failed_password_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`, nextFails, lockUntil, nowISO, g.id)
				return nil, apiErr(http.StatusUnauthorized, "INVALID_PASSWORD", "访问口令不正确")
			}
			// Reset failed count and issue short 30-min session
			sessionToken = randomToken(20)
			sessExp := now.Add(30 * time.Minute).Format(time.RFC3339)
			_, _ = s.db.ExecContext(ctx, `UPDATE share_grants SET failed_password_attempts = 0, locked_until = '', updated_at = ? WHERE id = ?`, nowISO, g.id)
			_, _ = s.db.ExecContext(ctx, `
				INSERT INTO share_sessions (id, workspace_id, domain_id, grant_id, session_digest, expires_at, created_at)
				VALUES (?, ?, ?, ?, ?, ?, ?)
			`, newID("shs"), g.ws, g.dom, g.id, sha256Hex([]byte(sessionToken)), sessExp, nowISO)
		}
	}

	// If only unlocking portal (no asset_version_id specified), return empty artifact with session token (does NOT consume quota!)
	if strings.TrimSpace(in.AssetVersionID) == "" {
		return &PublicDownloadArtifact{SessionToken: sessionToken}, nil
	}

	// 2. Validate requested item belongs to this collection (exact fixed version, never silently swap v1 -> v2)
	items := s.listCollectionItems(ctx, g.ws, g.dom, g.collID)
	var targetItem *model.CollectionItem
	for i := range items {
		if items[i].AssetVersionID == in.AssetVersionID {
			targetItem = &items[i]
			break
		}
	}
	if targetItem == nil {
		return nil, apiErr(http.StatusNotFound, "ITEM_NOT_IN_SHARE", "该素材版本不在当前外链分发范围内")
	}

	// 3. Real-time re-verification of version withdrawal (BR-05) and live license expiry/redistribution (BR-04)
	purpose := fallbackStr(in.Purpose, g.purpose)
	ok, _, reasons := s.evaluateSingleLicensePath(ctx, g.ws, g.dom, targetItem.AssetVersionID, targetItem.AssetType, purpose, g.territory, g.media, true, s.TodayDate())
	if !ok {
		return nil, apiErr(http.StatusForbidden, "RIGHTS_REVERIFY_FAILED", strings.Join(reasons, "；"))
	}

	// 4. Resolve target file (rendition preset or original)
	var targetFile *model.FileRecord
	presetID := strings.TrimSpace(in.PresetID)
	if presetID == "" {
		presetID = targetItem.PresetID
	}
	if presetID != "" {
		var rFileID string
		_ = s.db.QueryRowContext(ctx, `
			SELECT COALESCE(file_id,'') FROM renditions
			WHERE asset_version_id = ? AND preset_id = ? AND status = 'ready'
			ORDER BY updated_at DESC LIMIT 1
		`, targetItem.AssetVersionID, presetID).Scan(&rFileID)
		if rFileID != "" {
			targetFile, _ = s.GetFileRecord(ctx, g.ws, g.dom, rFileID)
		}
	}
	if targetFile == nil {
		if presetID != "" && !g.allowOrig && !targetItem.IncludeOriginal {
			return nil, apiErr(http.StatusUnprocessableEntity, "RENDITION_NOT_READY", "该预设衍生图尚未就绪且外链未授权原件下载")
		}
		var origFileID string
		_ = s.db.QueryRowContext(ctx, `SELECT file_id FROM asset_versions WHERE id = ?`, targetItem.AssetVersionID).Scan(&origFileID)
		targetFile, err = s.GetFileRecord(ctx, g.ws, g.dom, origFileID)
		if err != nil {
			return nil, err
		}
	}

	fileBytes, err := s.ReadFileBytes(targetFile)
	if err != nil {
		return nil, apiErr(http.StatusInternalServerError, "FILE_UNAVAILABLE", "无法读取受控素材文件")
	}

	reqKey := strings.TrimSpace(in.RequestKey)
	if reqKey == "" {
		reqKey = newID("req")
	}

	// 5. Transactional quota reservation + idempotent request_key deduplication (BR-03)
	// Serialize quota write reservations cleanly across concurrent goroutines.
	s.quotaMu.Lock()
	defer s.quotaMu.Unlock()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Release stale reservations
	_, _ = tx.ExecContext(ctx, `
		UPDATE share_downloads SET state = 'released', updated_at = ?
		WHERE grant_id = ? AND state = 'reserved' AND reserved_until < ?
	`, nowISO, g.id, nowISO)

	var existingID, existingState string
	err = tx.QueryRowContext(ctx, `
		SELECT id, state FROM share_downloads
		WHERE workspace_id = ? AND domain_id = ? AND grant_id = ? AND request_key = ?
	`, g.ws, g.dom, g.id, reqKey).Scan(&existingID, &existingState)

	reused := false
	dlID := existingID
	if err == nil && (existingState == "reserved" || existingState == "completed") {
		// Same request_key retry: idempotent reuse, NEVER double-charge quota!
		reused = true
	} else {
		// Re-check grant active inside write transaction
		var revAt, expAt string
		_ = tx.QueryRowContext(ctx, `SELECT revoked_at, expires_at FROM share_grants WHERE id = ?`, g.id).Scan(&revAt, &expAt)
		if revAt != "" || expAt < nowISO {
			return nil, apiErr(http.StatusNotFound, "SHARE_UNAVAILABLE", "该品牌外链无效、已过期或已被撤销")
		}
		var used int
		_ = tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM share_downloads
			WHERE grant_id = ? AND state IN ('reserved','completed')
		`, g.id).Scan(&used)
		if g.maxDownloads > 0 && used >= g.maxDownloads {
			return nil, apiErr(http.StatusTooManyRequests, "DOWNLOAD_QUOTA_EXCEEDED", fmt.Sprintf("该外链下载次数已达上限（%d 次）", g.maxDownloads))
		}
		dlID = newID("sdl")
		resUntil := now.Add(2 * time.Minute).Format(time.RFC3339)
		_, err = tx.ExecContext(ctx, `
			INSERT INTO share_downloads (id, workspace_id, domain_id, grant_id, request_key, asset_version_id, preset_id, manifest_digest, state, reserved_until, completed_at, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?, '', ?, ?)
		`, dlID, g.ws, g.dom, g.id, reqKey, targetItem.AssetVersionID, presetID, targetFile.SHA256, resUntil, nowISO, nowISO)
		if err != nil {
			return nil, apiErr(http.StatusConflict, "RESERVATION_CONFLICT", "并发下载预留冲突，请重试")
		}
	}

	// Mark completed (atomic confirmation before returning controlled bytes)
	_, err = tx.ExecContext(ctx, `
		UPDATE share_downloads SET state = 'completed', completed_at = ?, updated_at = ?
		WHERE id = ?
	`, nowISO, nowISO, dlID)
	if err != nil {
		return nil, err
	}

	var usedAfter int
	_ = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM share_downloads WHERE grant_id = ? AND state IN ('reserved','completed')`, g.id).Scan(&usedAfter)
	remaining := -1
	if g.maxDownloads > 0 {
		remaining = max(0, g.maxDownloads-usedAfter)
	}

	// Audit external download without logging plaintext token or password
	_, _ = tx.ExecContext(ctx, `
		INSERT INTO audit_events (id, workspace_id, domain_id, actor_id, actor_name, action, entity_kind, entity_id, before_version, after_version, reason, source, request_id, detail_json, created_at)
		VALUES (?, ?, ?, 0, 'external_partner', 'share.download', 'share_grant', ?, 0, 0, ?, 'public_portal', ?, ?, ?)
	`, newID("aud"), g.ws, g.dom, g.id, purpose, reqKey,
		fmt.Sprintf(`{"asset_version_id":"%s","preset_id":"%s","reused":%t,"remaining":%d}`, targetItem.AssetVersionID, presetID, reused, remaining), nowISO)

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &PublicDownloadArtifact{
		SessionToken: sessionToken,
		FileName:     targetFile.OriginalName,
		MimeType:     targetFile.MimeType,
		Data:         fileBytes,
		RequestKey:   reqKey,
		Reused:       reused,
		Remaining:    remaining,
	}, nil
}
