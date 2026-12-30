package repo

import (
	"database/sql"
	"errors"
	"sort"
	"strings"

	"github.com/dootask/asset-hub/internal/db"
	"github.com/dootask/asset-hub/internal/model"
)

var ErrTemplateNotFound = errors.New("TEMPLATE_NOT_FOUND")

func scanOperationTemplate(scanner interface{ Scan(dest ...any) error }) (*model.OperationTemplate, error) {
	var t model.OperationTemplate
	var descZh, descEn, meta sql.NullString
	var reqAtt int
	if err := scanner.Scan(&t.ID, &t.Type, &t.LabelZh, &t.LabelEn, &descZh, &descEn, &reqAtt, &meta, &t.CreatedAt, &t.UpdatedAt); err != nil {
		return nil, err
	}
	t.DescriptionZh = nullStrPtr(descZh)
	t.DescriptionEn = nullStrPtr(descEn)
	t.RequireAttachment = reqAtt != 0
	t.Metadata = parseJSONMap(meta)
	return &t, nil
}

func (s *Store) ListOperationTemplates() ([]model.OperationTemplate, error) {
	rows, err := s.DB.Query(`SELECT id, type, label_zh, label_en, description_zh, description_en, require_attachment, metadata, created_at, updated_at FROM asset_operation_templates`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.OperationTemplate{}
	for rows.Next() {
		t, err := scanOperationTemplate(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	orderIdx := make(map[string]int, len(db.SeedOperationTemplatesOrder))
	for i, k := range db.SeedOperationTemplatesOrder {
		orderIdx[k] = i
	}
	sort.Slice(out, func(i, j int) bool {
		oi, oki := orderIdx[out[i].Type]
		oj, okj := orderIdx[out[j].Type]
		if !oki {
			oi = 9999
		}
		if !okj {
			oj = 9999
		}
		if oi != oj {
			return oi < oj
		}
		return out[i].Type < out[j].Type
	})
	return out, nil
}

func (s *Store) GetOperationTemplateByType(opType string) (*model.OperationTemplate, error) {
	row := s.DB.QueryRow(`SELECT id, type, label_zh, label_en, description_zh, description_en, require_attachment, metadata, created_at, updated_at FROM asset_operation_templates WHERE type = ?`, opType)
	t, err := scanOperationTemplate(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return t, err
}

type OperationTemplateInput struct {
	HasDescriptionZh     bool
	DescriptionZh        *string
	HasDescriptionEn     bool
	DescriptionEn        *string
	HasRequireAttachment bool
	RequireAttachment    bool
	HasMetadata          bool
	Metadata             map[string]any
}

func (s *Store) UpdateOperationTemplate(opType string, input OperationTemplateInput) (*model.OperationTemplate, error) {
	existing, err := s.GetOperationTemplateByType(opType)
	if err != nil {
		return nil, err
	}
	if existing == nil {
		return nil, ErrTemplateNotFound
	}
	descZh := existing.DescriptionZh
	if input.HasDescriptionZh {
		if input.DescriptionZh != nil && strings.TrimSpace(*input.DescriptionZh) != "" {
			v := strings.TrimSpace(*input.DescriptionZh)
			descZh = &v
		} else {
			descZh = nil
		}
	}
	descEn := existing.DescriptionEn
	if input.HasDescriptionEn {
		if input.DescriptionEn != nil && strings.TrimSpace(*input.DescriptionEn) != "" {
			v := strings.TrimSpace(*input.DescriptionEn)
			descEn = &v
		} else {
			descEn = nil
		}
	}
	reqAtt := existing.RequireAttachment
	if input.HasRequireAttachment {
		reqAtt = input.RequireAttachment
	}
	meta := existing.Metadata
	if input.HasMetadata {
		meta = input.Metadata
	}

	var dzVal, deVal any
	if descZh != nil {
		dzVal = *descZh
	}
	if descEn != nil {
		deVal = *descEn
	}
	reqInt := 0
	if reqAtt {
		reqInt = 1
	}
	if _, err := s.DB.Exec(
		`UPDATE asset_operation_templates
		 SET description_zh = ?, description_en = ?, require_attachment = ?, metadata = ?, updated_at = datetime('now')
		 WHERE type = ?`,
		dzVal, deVal, reqInt, marshalJSONNullable(meta), opType,
	); err != nil {
		return nil, err
	}
	return s.GetOperationTemplateByType(opType)
}
