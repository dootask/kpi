package repo

import (
	"database/sql"
	"errors"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

var ErrConsumablePrefixInvalid = errors.New("CONSUMABLE_CATEGORY_NO_PREFIX_INVALID")

type ConsumableCategoryPayload struct {
	Code                  string
	LabelZh               string
	LabelEn               string
	ConsumableNoPrefix    *string
	HasConsumableNoPrefix bool
	Description           *string
	Unit                  *string
}

func scanConsumableCategory(scanner interface{ Scan(dest ...any) error }) (*model.ConsumableCategory, error) {
	var c model.ConsumableCategory
	var prefix, desc, unit sql.NullString
	if err := scanner.Scan(&c.ID, &c.Code, &c.LabelZh, &c.LabelEn, &prefix, &desc, &unit); err != nil {
		return nil, err
	}
	c.ConsumableNoPrefix = nullStrPtr(prefix)
	c.Description = nullStrPtr(desc)
	c.Unit = nullStrPtr(unit)
	return &c, nil
}

func (s *Store) ListConsumableCategories() ([]model.ConsumableCategory, error) {
	rows, err := s.DB.Query(`SELECT id, code, label_zh, label_en, consumable_no_prefix, description, unit FROM consumable_categories ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.ConsumableCategory{}
	for rows.Next() {
		c, err := scanConsumableCategory(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *c)
	}
	return out, rows.Err()
}

func (s *Store) GetConsumableCategoryByCode(code string) (*model.ConsumableCategory, error) {
	c, err := scanConsumableCategory(s.DB.QueryRow(`SELECT id, code, label_zh, label_en, consumable_no_prefix, description, unit FROM consumable_categories WHERE code = ? LIMIT 1`, code))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return c, err
}

func (s *Store) GetConsumableCategoryByID(id string) (*model.ConsumableCategory, error) {
	c, err := scanConsumableCategory(s.DB.QueryRow(`SELECT id, code, label_zh, label_en, consumable_no_prefix, description, unit FROM consumable_categories WHERE id = ? LIMIT 1`, id))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return c, err
}

func (s *Store) CreateConsumableCategory(payload ConsumableCategoryPayload) (*model.ConsumableCategory, error) {
	prefix, err := normalizeOptionalPrefix(payload.ConsumableNoPrefix, ErrConsumablePrefixInvalid)
	if err != nil {
		return nil, err
	}
	id := "CC-" + strings.ToUpper(shortUUID(6))
	var prefixVal, descVal, unitVal any
	if prefix != nil {
		prefixVal = *prefix
	}
	if payload.Description != nil && strings.TrimSpace(*payload.Description) != "" {
		descVal = strings.TrimSpace(*payload.Description)
	}
	if payload.Unit != nil && strings.TrimSpace(*payload.Unit) != "" {
		unitVal = strings.TrimSpace(*payload.Unit)
	}
	if _, err := s.DB.Exec(
		`INSERT INTO consumable_categories (id, code, label_zh, label_en, consumable_no_prefix, description, unit, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, payload.Code, payload.LabelZh, payload.LabelEn, prefixVal, descVal, unitVal,
	); err != nil {
		return nil, err
	}
	return s.GetConsumableCategoryByID(id)
}

func (s *Store) UpdateConsumableCategory(id string, payload ConsumableCategoryPayload) (*model.ConsumableCategory, error) {
	existing, err := s.GetConsumableCategoryByID(id)
	if err != nil || existing == nil {
		return nil, err
	}
	prefix := existing.ConsumableNoPrefix
	if payload.HasConsumableNoPrefix {
		p, err := normalizeOptionalPrefix(payload.ConsumableNoPrefix, ErrConsumablePrefixInvalid)
		if err != nil {
			return nil, err
		}
		prefix = p
	}
	var prefixVal, descVal, unitVal any
	if prefix != nil {
		prefixVal = *prefix
	}
	if payload.Description != nil && strings.TrimSpace(*payload.Description) != "" {
		descVal = strings.TrimSpace(*payload.Description)
	}
	if payload.Unit != nil && strings.TrimSpace(*payload.Unit) != "" {
		unitVal = strings.TrimSpace(*payload.Unit)
	}
	if _, err := s.DB.Exec(
		`UPDATE consumable_categories
		 SET label_zh = ?, label_en = ?, consumable_no_prefix = ?, description = ?, unit = ?, updated_at = datetime('now')
		 WHERE id = ?`,
		payload.LabelZh, payload.LabelEn, prefixVal, descVal, unitVal, id,
	); err != nil {
		return nil, err
	}
	return s.GetConsumableCategoryByID(id)
}

func (s *Store) DeleteConsumableCategory(id string) (bool, error) {
	res, err := s.DB.Exec(`DELETE FROM consumable_categories WHERE id = ?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}
