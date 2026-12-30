package repo

import (
	"database/sql"
	"errors"
	"regexp"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

var (
	ErrCategoryCodeExists       = errors.New("CATEGORY_CODE_EXISTS")
	ErrCategoryLabelRequired    = errors.New("CATEGORY_LABEL_REQUIRED")
	ErrCategoryPrefixInvalid    = errors.New("CATEGORY_ASSET_NO_PREFIX_INVALID")
	ErrCategoryNotFound         = errors.New("CATEGORY_NOT_FOUND")
	ErrCategoryInUse            = errors.New("CATEGORY_IN_USE")
	nonAlnumSlug                = regexp.MustCompile(`[^a-z0-9]+`)
)

type AssetCategoryInput struct {
	Code             string
	LabelZh          string
	LabelEn          string
	AssetNoPrefix    *string
	HasAssetNoPrefix bool
	Description      *string
	HasDescription   bool
	Color            *string
	HasColor         bool
}

func slugify(v string) string {
	s := strings.ToLower(strings.TrimSpace(v))
	s = nonAlnumSlug.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if len(s) > 32 {
		s = s[:32]
	}
	return s
}

func normalizeOptionalPrefix(v *string, errInvalid error) (*string, error) {
	if v == nil {
		return nil, nil
	}
	norm := strings.ToUpper(strings.TrimSpace(*v))
	if norm == "" {
		return nil, nil
	}
	if !prefixPattern.MatchString(norm) {
		return nil, errInvalid
	}
	return &norm, nil
}

func scanAssetCategory(scanner interface{ Scan(dest ...any) error }) (*model.AssetCategory, error) {
	var c model.AssetCategory
	var prefix, desc, color sql.NullString
	if err := scanner.Scan(&c.ID, &c.Code, &c.LabelZh, &c.LabelEn, &prefix, &desc, &color, &c.CreatedAt, &c.UpdatedAt); err != nil {
		return nil, err
	}
	c.AssetNoPrefix = nullStrPtr(prefix)
	c.Description = nullStrPtr(desc)
	c.Color = nullStrPtr(color)
	return &c, nil
}

func (s *Store) ListAssetCategories() ([]model.AssetCategory, error) {
	rows, err := s.DB.Query(`SELECT id, code, label_zh, label_en, asset_no_prefix, description, color, created_at, updated_at FROM asset_categories ORDER BY label_en COLLATE NOCASE`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.AssetCategory{}
	for rows.Next() {
		c, err := scanAssetCategory(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *c)
	}
	return out, rows.Err()
}

func (s *Store) GetAssetCategoryByID(id string) (*model.AssetCategory, error) {
	row := s.DB.QueryRow(`SELECT id, code, label_zh, label_en, asset_no_prefix, description, color, created_at, updated_at FROM asset_categories WHERE id = ?`, id)
	c, err := scanAssetCategory(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return c, err
}

func (s *Store) GetAssetCategoryByCode(code string) (*model.AssetCategory, error) {
	row := s.DB.QueryRow(`SELECT id, code, label_zh, label_en, asset_no_prefix, description, color, created_at, updated_at FROM asset_categories WHERE code = ?`, code)
	c, err := scanAssetCategory(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return c, err
}

func (s *Store) CreateAssetCategory(input AssetCategoryInput) (*model.AssetCategory, error) {
	code := strings.TrimSpace(input.Code)
	if code == "" {
		base := strings.TrimSpace(input.LabelEn)
		if base == "" {
			base = strings.TrimSpace(input.LabelZh)
		}
		code = slugify(base)
		if code == "" {
			code = "cat-" + shortUUID(6)
		}
	}
	existing, err := s.GetAssetCategoryByCode(code)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, ErrCategoryCodeExists
	}
	labelZh := strings.TrimSpace(input.LabelZh)
	labelEn := strings.TrimSpace(input.LabelEn)
	if labelZh == "" || labelEn == "" {
		return nil, ErrCategoryLabelRequired
	}
	prefix, err := normalizeOptionalPrefix(input.AssetNoPrefix, ErrCategoryPrefixInvalid)
	if err != nil {
		return nil, err
	}
	id := "CAT-" + strings.ToUpper(shortUUID(8))
	var descVal, colorVal, prefixVal any
	if prefix != nil {
		prefixVal = *prefix
	}
	if input.Description != nil && strings.TrimSpace(*input.Description) != "" {
		descVal = strings.TrimSpace(*input.Description)
	}
	if input.Color != nil && strings.TrimSpace(*input.Color) != "" {
		colorVal = strings.TrimSpace(*input.Color)
	}
	if _, err := s.DB.Exec(
		`INSERT INTO asset_categories (id, code, label_zh, label_en, asset_no_prefix, description, color, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, code, labelZh, labelEn, prefixVal, descVal, colorVal,
	); err != nil {
		return nil, err
	}
	return s.GetAssetCategoryByID(id)
}

func (s *Store) UpdateAssetCategory(id string, input AssetCategoryInput) (*model.AssetCategory, error) {
	existing, err := s.GetAssetCategoryByID(id)
	if err != nil {
		return nil, err
	}
	if existing == nil {
		return nil, ErrCategoryNotFound
	}
	prefix := existing.AssetNoPrefix
	if input.HasAssetNoPrefix {
		p, err := normalizeOptionalPrefix(input.AssetNoPrefix, ErrCategoryPrefixInvalid)
		if err != nil {
			return nil, err
		}
		prefix = p
	}
	labelZh := existing.LabelZh
	if strings.TrimSpace(input.LabelZh) != "" {
		labelZh = strings.TrimSpace(input.LabelZh)
	}
	labelEn := existing.LabelEn
	if strings.TrimSpace(input.LabelEn) != "" {
		labelEn = strings.TrimSpace(input.LabelEn)
	}
	desc := existing.Description
	if input.HasDescription {
		if input.Description != nil && strings.TrimSpace(*input.Description) != "" {
			v := strings.TrimSpace(*input.Description)
			desc = &v
		} else {
			desc = nil
		}
	}
	color := existing.Color
	if input.HasColor {
		if input.Color != nil && strings.TrimSpace(*input.Color) != "" {
			v := strings.TrimSpace(*input.Color)
			color = &v
		} else {
			color = nil
		}
	}

	var prefixVal, descVal, colorVal any
	if prefix != nil {
		prefixVal = *prefix
	}
	if desc != nil {
		descVal = *desc
	}
	if color != nil {
		colorVal = *color
	}
	if _, err := s.DB.Exec(
		`UPDATE asset_categories
		 SET label_zh = ?, label_en = ?, asset_no_prefix = ?, description = ?, color = ?, updated_at = datetime('now')
		 WHERE id = ?`,
		labelZh, labelEn, prefixVal, descVal, colorVal, id,
	); err != nil {
		return nil, err
	}
	return s.GetAssetCategoryByID(id)
}

func (s *Store) DeleteAssetCategory(id string) error {
	existing, err := s.GetAssetCategoryByID(id)
	if err != nil {
		return err
	}
	if existing == nil {
		return ErrCategoryNotFound
	}
	var count int
	if err := s.DB.QueryRow(`SELECT COUNT(1) FROM assets WHERE category = ? AND deleted_at IS NULL`, existing.Code).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return ErrCategoryInUse
	}
	_, err = s.DB.Exec(`DELETE FROM asset_categories WHERE id = ?`, id)
	return err
}
