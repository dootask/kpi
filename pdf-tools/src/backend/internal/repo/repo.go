package repo

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
)

var (
	ErrNotFound  = errors.New("not found")
	ErrForbidden = errors.New("forbidden")
	ErrInvalid   = errors.New("invalid input")
)

const (
	MaxPresetImageDataURLBytes    = 512 * 1024 // 512 KB cap for watermark stamp image
	MaxSignatureImageDataURLBytes = 512 * 1024 // 512 KB cap for signature PNG data URL
	MaxSignaturesPerUser          = 30
	MaxHistoryPerUser             = 100
)

type SignaturePreset struct {
	ID           string `json:"id"`
	UserID       int64  `json:"userId"`
	Name         string `json:"name"`
	Kind         string `json:"kind"` // draw | image
	ImageDataURL string `json:"imageDataUrl"`
	CreatedAt    string `json:"createdAt"`
	UpdatedAt    string `json:"updatedAt"`
}

type SignaturePresetInput struct {
	Name         string `json:"name"`
	Kind         string `json:"kind"`
	ImageDataURL string `json:"imageDataUrl"`
}

type WatermarkPreset struct {
	ID           string  `json:"id"`
	Scope        string  `json:"scope"` // team | personal
	OwnerUserID  int64   `json:"ownerUserId"`
	OwnerName    string  `json:"ownerName"`
	Name         string  `json:"name"`
	Kind         string  `json:"kind"` // text | image
	TextContent  string  `json:"textContent"`
	ImageDataURL string  `json:"imageDataUrl"`
	FontSize     int     `json:"fontSize"`
	Color        string  `json:"color"`
	Opacity      float64 `json:"opacity"`
	Rotation     int     `json:"rotation"`
	Layout       string  `json:"layout"`
	Scale        float64 `json:"scale"`
	TileGap      int     `json:"tileGap"`
	CreatedAt    string  `json:"createdAt"`
	UpdatedAt    string  `json:"updatedAt"`
}

type PresetInput struct {
	Scope        string  `json:"scope"`
	Name         string  `json:"name"`
	Kind         string  `json:"kind"`
	TextContent  string  `json:"textContent"`
	ImageDataURL string  `json:"imageDataUrl"`
	FontSize     int     `json:"fontSize"`
	Color        string  `json:"color"`
	Opacity      float64 `json:"opacity"`
	Rotation     int     `json:"rotation"`
	Layout       string  `json:"layout"`
	Scale        float64 `json:"scale"`
	TileGap      int     `json:"tileGap"`
}

type OperationRecord struct {
	ID            string `json:"id"`
	UserID        int64  `json:"userId"`
	Operation     string `json:"operation"`
	ExecutionMode string `json:"executionMode"` // local | server
	FileName      string `json:"fileName"`
	FileSize      int64  `json:"fileSize"`
	OutputSize    int64  `json:"outputSize"`
	PageCount     int    `json:"pageCount"`
	DurationMs    int64  `json:"durationMs"`
	Status        string `json:"status"` // success | failed
	Summary       string `json:"summary"`
	CreatedAt     string `json:"createdAt"`
}

type Store struct {
	db *sql.DB
}

func NewStore(database *sql.DB) *Store {
	return &Store{db: database}
}

var validLayouts = map[string]bool{
	"tile":          true,
	"center":        true,
	"top-left":      true,
	"top-center":    true,
	"top-right":     true,
	"middle-left":   true,
	"middle-right":  true,
	"bottom-left":   true,
	"bottom-center": true,
	"bottom-right":  true,
}

var validOperations = map[string]bool{
	"organize":        true,
	"merge":           true,
	"split":           true,
	"watermark":       true,
	"sign":            true,
	"header_footer":   true,
	"extract_text":    true,
	"redact":          true,
	"pdf_to_img":      true,
	"img_to_pdf":      true,
	"batch_watermark": true,
	"batch_optimize":  true,
	"encrypt":         true,
	"decrypt":         true,
	"optimize":        true,
	"inspect":         true,
	"metadata":        true,
}

func normalizePresetInput(in PresetInput) (PresetInput, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || len([]rune(in.Name)) > 60 {
		return in, ErrInvalid
	}
	in.Scope = strings.TrimSpace(strings.ToLower(in.Scope))
	if in.Scope == "" {
		in.Scope = "personal"
	}
	if in.Scope != "team" && in.Scope != "personal" {
		return in, ErrInvalid
	}

	in.Kind = strings.TrimSpace(strings.ToLower(in.Kind))
	if in.Kind != "text" && in.Kind != "image" {
		return in, ErrInvalid
	}

	in.TextContent = strings.TrimSpace(in.TextContent)
	in.ImageDataURL = strings.TrimSpace(in.ImageDataURL)

	if in.Kind == "text" {
		if in.TextContent == "" || len([]rune(in.TextContent)) > 120 {
			return in, ErrInvalid
		}
		in.ImageDataURL = ""
	} else {
		if !strings.HasPrefix(in.ImageDataURL, "data:image/") || len(in.ImageDataURL) > MaxPresetImageDataURLBytes {
			return in, ErrInvalid
		}
	}

	if in.FontSize < 10 || in.FontSize > 120 {
		in.FontSize = 32
	}
	in.Color = strings.TrimSpace(in.Color)
	if in.Color == "" || len(in.Color) > 32 {
		in.Color = "#646A73"
	}
	if in.Opacity < 0.05 || in.Opacity > 1.0 {
		in.Opacity = 0.2
	}
	if in.Rotation < -180 || in.Rotation > 180 {
		in.Rotation = -30
	}
	if !validLayouts[in.Layout] {
		in.Layout = "tile"
	}
	if in.Scale < 0.05 || in.Scale > 0.9 {
		in.Scale = 0.25
	}
	if in.TileGap < 60 || in.TileGap > 400 {
		in.TileGap = 150
	}
	return in, nil
}

func (s *Store) ListPresets(userID int64, scopeFilter string) ([]WatermarkPreset, error) {
	var (
		rows *sql.Rows
		err  error
	)
	switch scopeFilter {
	case "team":
		rows, err = s.db.Query(`
			SELECT id, scope, owner_user_id, owner_name, name, kind, text_content, image_data_url,
			       font_size, color, opacity, rotation, layout, scale, tile_gap, created_at, updated_at
			FROM watermark_presets
			WHERE scope = 'team'
			ORDER BY updated_at DESC, created_at DESC
		`)
	case "personal":
		rows, err = s.db.Query(`
			SELECT id, scope, owner_user_id, owner_name, name, kind, text_content, image_data_url,
			       font_size, color, opacity, rotation, layout, scale, tile_gap, created_at, updated_at
			FROM watermark_presets
			WHERE scope = 'personal' AND owner_user_id = ?
			ORDER BY updated_at DESC, created_at DESC
		`, userID)
	default:
		rows, err = s.db.Query(`
			SELECT id, scope, owner_user_id, owner_name, name, kind, text_content, image_data_url,
			       font_size, color, opacity, rotation, layout, scale, tile_gap, created_at, updated_at
			FROM watermark_presets
			WHERE scope = 'team' OR (scope = 'personal' AND owner_user_id = ?)
			ORDER BY CASE WHEN scope = 'team' THEN 0 ELSE 1 END, updated_at DESC
		`, userID)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]WatermarkPreset, 0)
	for rows.Next() {
		var p WatermarkPreset
		if err := rows.Scan(
			&p.ID, &p.Scope, &p.OwnerUserID, &p.OwnerName, &p.Name, &p.Kind,
			&p.TextContent, &p.ImageDataURL, &p.FontSize, &p.Color,
			&p.Opacity, &p.Rotation, &p.Layout, &p.Scale, &p.TileGap,
			&p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, p)
	}
	return list, rows.Err()
}

func (s *Store) GetPreset(id string) (*WatermarkPreset, error) {
	var p WatermarkPreset
	err := s.db.QueryRow(`
		SELECT id, scope, owner_user_id, owner_name, name, kind, text_content, image_data_url,
		       font_size, color, opacity, rotation, layout, scale, tile_gap, created_at, updated_at
		FROM watermark_presets
		WHERE id = ?
	`, id).Scan(
		&p.ID, &p.Scope, &p.OwnerUserID, &p.OwnerName, &p.Name, &p.Kind,
		&p.TextContent, &p.ImageDataURL, &p.FontSize, &p.Color,
		&p.Opacity, &p.Rotation, &p.Layout, &p.Scale, &p.TileGap,
		&p.CreatedAt, &p.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

func (s *Store) CreatePreset(userID int64, userName string, isAdmin bool, raw PresetInput) (*WatermarkPreset, error) {
	in, err := normalizePresetInput(raw)
	if err != nil {
		return nil, err
	}
	if in.Scope == "team" && !isAdmin {
		return nil, ErrForbidden
	}

	now := time.Now().UTC().Format(time.RFC3339)
	p := &WatermarkPreset{
		ID:           "wm-" + uuid.NewString(),
		Scope:        in.Scope,
		OwnerUserID:  userID,
		OwnerName:    strings.TrimSpace(userName),
		Name:         in.Name,
		Kind:         in.Kind,
		TextContent:  in.TextContent,
		ImageDataURL: in.ImageDataURL,
		FontSize:     in.FontSize,
		Color:        in.Color,
		Opacity:      in.Opacity,
		Rotation:     in.Rotation,
		Layout:       in.Layout,
		Scale:        in.Scale,
		TileGap:      in.TileGap,
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	_, err = s.db.Exec(`
		INSERT INTO watermark_presets (
			id, scope, owner_user_id, owner_name, name, kind,
			text_content, image_data_url, font_size, color,
			opacity, rotation, layout, scale, tile_gap,
			created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		p.ID, p.Scope, p.OwnerUserID, p.OwnerName, p.Name, p.Kind,
		p.TextContent, p.ImageDataURL, p.FontSize, p.Color,
		p.Opacity, p.Rotation, p.Layout, p.Scale, p.TileGap,
		p.CreatedAt, p.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return p, nil
}

func (s *Store) UpdatePreset(id string, userID int64, isAdmin bool, raw PresetInput) (*WatermarkPreset, error) {
	existing, err := s.GetPreset(id)
	if err != nil {
		return nil, err
	}
	if existing.Scope == "team" {
		if !isAdmin {
			return nil, ErrForbidden
		}
	} else if existing.OwnerUserID != userID {
		return nil, ErrForbidden
	}

	if raw.Scope == "" {
		raw.Scope = existing.Scope
	}
	in, err := normalizePresetInput(raw)
	if err != nil {
		return nil, err
	}
	if in.Scope == "team" && !isAdmin {
		return nil, ErrForbidden
	}

	now := time.Now().UTC().Format(time.RFC3339)
	_, err = s.db.Exec(`
		UPDATE watermark_presets
		SET scope = ?, name = ?, kind = ?, text_content = ?, image_data_url = ?,
		    font_size = ?, color = ?, opacity = ?, rotation = ?, layout = ?,
		    scale = ?, tile_gap = ?, updated_at = ?
		WHERE id = ?
	`,
		in.Scope, in.Name, in.Kind, in.TextContent, in.ImageDataURL,
		in.FontSize, in.Color, in.Opacity, in.Rotation, in.Layout,
		in.Scale, in.TileGap, now, id,
	)
	if err != nil {
		return nil, err
	}

	existing.Scope = in.Scope
	existing.Name = in.Name
	existing.Kind = in.Kind
	existing.TextContent = in.TextContent
	existing.ImageDataURL = in.ImageDataURL
	existing.FontSize = in.FontSize
	existing.Color = in.Color
	existing.Opacity = in.Opacity
	existing.Rotation = in.Rotation
	existing.Layout = in.Layout
	existing.Scale = in.Scale
	existing.TileGap = in.TileGap
	existing.UpdatedAt = now
	return existing, nil
}

func (s *Store) DeletePreset(id string, userID int64, isAdmin bool) error {
	existing, err := s.GetPreset(id)
	if err != nil {
		return err
	}
	if existing.Scope == "team" {
		if !isAdmin {
			return ErrForbidden
		}
	} else if existing.OwnerUserID != userID {
		return ErrForbidden
	}

	_, err = s.db.Exec(`DELETE FROM watermark_presets WHERE id = ?`, id)
	return err
}

func (s *Store) AddHistory(rec OperationRecord) (*OperationRecord, error) {
	rec.Operation = strings.TrimSpace(strings.ToLower(rec.Operation))
	if !validOperations[rec.Operation] {
		return nil, ErrInvalid
	}
	rec.ExecutionMode = strings.TrimSpace(strings.ToLower(rec.ExecutionMode))
	if rec.ExecutionMode != "local" && rec.ExecutionMode != "server" {
		rec.ExecutionMode = "local"
	}
	rec.FileName = strings.TrimSpace(rec.FileName)
	if rec.FileName == "" {
		rec.FileName = "document.pdf"
	}
	if len([]rune(rec.FileName)) > 160 {
		rec.FileName = string([]rune(rec.FileName)[:160])
	}
	rec.Status = strings.TrimSpace(strings.ToLower(rec.Status))
	if rec.Status != "success" && rec.Status != "failed" {
		rec.Status = "success"
	}
	rec.Summary = strings.TrimSpace(rec.Summary)
	if len([]rune(rec.Summary)) > 200 {
		rec.Summary = string([]rune(rec.Summary)[:200])
	}
	if rec.FileSize < 0 {
		rec.FileSize = 0
	}
	if rec.OutputSize < 0 {
		rec.OutputSize = 0
	}
	if rec.PageCount < 0 {
		rec.PageCount = 0
	}
	if rec.DurationMs < 0 {
		rec.DurationMs = 0
	}

	rec.ID = "op-" + uuid.NewString()
	rec.CreatedAt = time.Now().UTC().Format(time.RFC3339Nano)

	_, err := s.db.Exec(`
		INSERT INTO operation_history (
			id, user_id, operation, execution_mode, file_name,
			file_size, output_size, page_count, duration_ms,
			status, summary, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		rec.ID, rec.UserID, rec.Operation, rec.ExecutionMode, rec.FileName,
		rec.FileSize, rec.OutputSize, rec.PageCount, rec.DurationMs,
		rec.Status, rec.Summary, rec.CreatedAt,
	)
	if err != nil {
		return nil, err
	}

	// Retain only the most recent MaxHistoryPerUser records per user.
	_, _ = s.db.Exec(`
		DELETE FROM operation_history
		WHERE user_id = ? AND id NOT IN (
			SELECT id FROM operation_history
			WHERE user_id = ?
			ORDER BY created_at DESC
			LIMIT ?
		)
	`, rec.UserID, rec.UserID, MaxHistoryPerUser)

	return &rec, nil
}

func (s *Store) ListHistory(userID int64, limit int) ([]OperationRecord, error) {
	if limit <= 0 || limit > MaxHistoryPerUser {
		limit = 50
	}
	rows, err := s.db.Query(`
		SELECT id, user_id, operation, execution_mode, file_name,
		       file_size, output_size, page_count, duration_ms,
		       status, summary, created_at
		FROM operation_history
		WHERE user_id = ?
		ORDER BY created_at DESC
		LIMIT ?
	`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]OperationRecord, 0)
	for rows.Next() {
		var r OperationRecord
		if err := rows.Scan(
			&r.ID, &r.UserID, &r.Operation, &r.ExecutionMode, &r.FileName,
			&r.FileSize, &r.OutputSize, &r.PageCount, &r.DurationMs,
			&r.Status, &r.Summary, &r.CreatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, r)
	}
	return list, rows.Err()
}

func (s *Store) DeleteHistoryItem(id string, userID int64) error {
	res, err := s.db.Exec(`DELETE FROM operation_history WHERE id = ? AND user_id = ?`, id, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) ClearHistory(userID int64) (int64, error) {
	res, err := s.db.Exec(`DELETE FROM operation_history WHERE user_id = ?`, userID)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}

func (s *Store) CountsForUser(userID int64) (presets int, history int, signatures int) {
	_ = s.db.QueryRow(`
		SELECT COUNT(*) FROM watermark_presets
		WHERE scope = 'team' OR (scope = 'personal' AND owner_user_id = ?)
	`, userID).Scan(&presets)
	_ = s.db.QueryRow(`
		SELECT COUNT(*) FROM operation_history WHERE user_id = ?
	`, userID).Scan(&history)
	_ = s.db.QueryRow(`
		SELECT COUNT(*) FROM signature_presets WHERE user_id = ?
	`, userID).Scan(&signatures)
	return presets, history, signatures
}

func (s *Store) ListSignatures(userID int64) ([]SignaturePreset, error) {
	rows, err := s.db.Query(`
		SELECT id, user_id, name, kind, image_data_url, created_at, updated_at
		FROM signature_presets
		WHERE user_id = ?
		ORDER BY updated_at DESC, created_at DESC
		LIMIT ?
	`, userID, MaxSignaturesPerUser)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]SignaturePreset, 0)
	for rows.Next() {
		var sp SignaturePreset
		if err := rows.Scan(
			&sp.ID, &sp.UserID, &sp.Name, &sp.Kind, &sp.ImageDataURL, &sp.CreatedAt, &sp.UpdatedAt,
		); err != nil {
			return nil, err
		}
		items = append(items, sp)
	}
	return items, rows.Err()
}

func (s *Store) CreateSignature(userID int64, in SignaturePresetInput) (*SignaturePreset, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" || len([]rune(name)) > 60 {
		return nil, ErrInvalid
	}
	kind := strings.TrimSpace(strings.ToLower(in.Kind))
	if kind != "draw" && kind != "image" {
		kind = "draw"
	}
	img := strings.TrimSpace(in.ImageDataURL)
	if !strings.HasPrefix(img, "data:image/") || len(img) > MaxSignatureImageDataURLBytes {
		return nil, ErrInvalid
	}

	now := time.Now().UTC().Format(time.RFC3339)
	sp := &SignaturePreset{
		ID:           "sig-" + uuid.NewString(),
		UserID:       userID,
		Name:         name,
		Kind:         kind,
		ImageDataURL: img,
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	_, err := s.db.Exec(`
		INSERT INTO signature_presets (id, user_id, name, kind, image_data_url, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, sp.ID, sp.UserID, sp.Name, sp.Kind, sp.ImageDataURL, sp.CreatedAt, sp.UpdatedAt)
	if err != nil {
		return nil, err
	}

	// Keep up to MaxSignaturesPerUser per user
	_, _ = s.db.Exec(`
		DELETE FROM signature_presets
		WHERE user_id = ? AND id NOT IN (
			SELECT id FROM signature_presets
			WHERE user_id = ?
			ORDER BY updated_at DESC
			LIMIT ?
		)
	`, userID, userID, MaxSignaturesPerUser)

	return sp, nil
}

func (s *Store) DeleteSignature(id string, userID int64) error {
	res, err := s.db.Exec(`DELETE FROM signature_presets WHERE id = ? AND user_id = ?`, id, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}
