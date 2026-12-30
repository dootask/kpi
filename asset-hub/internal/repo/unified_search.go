package repo

import (
	"strings"
)

type UnifiedAssetHit struct {
	ID              string
	AssetNo         string
	Name            string
	SpecModel       string
	Category        string
	CategoryLabelZh string
	CategoryLabelEn string
	Status          string
	CompanyCode     string
	CompanyName     string
	Owner           string
	Location        string
	Note            string
	UpdatedAt       string
}

type UnifiedConsumableHit struct {
	ID              string
	ConsumableNo    string
	Name            string
	SpecModel       string
	Category        string
	CategoryLabelZh string
	CategoryLabelEn string
	Status          string
	CompanyCode     string
	CompanyName     string
	Quantity        int
	Unit            string
	Keeper          string
	Location        string
	Description     string
	UpdatedAt       string
}

type UnifiedApprovalHit struct {
	ID             string
	AssetID        string
	ConsumableID   string
	Type           string
	TypeLabelZh    string
	TypeLabelEn    string
	Status         string
	Title          string
	Reason         string
	ApplicantID    string
	ApplicantName  string
	ApproverID     string
	ApproverName   string
	Result         string
	AssetNo        string
	AssetName      string
	ConsumableNo   string
	ConsumableName string
	UpdatedAt      string
}

func buildUnifiedLikePattern(term string) string {
	lower := strings.ToLower(strings.TrimSpace(term))
	replacer := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return "%" + replacer.Replace(lower) + "%"
}

func (s *Store) SearchAssetsForUnified(term string) ([]UnifiedAssetHit, error) {
	like := buildUnifiedLikePattern(term)
	rows, err := s.DB.Query(`
		SELECT a.id, COALESCE(a.asset_no, ''), a.name, COALESCE(a.spec_model, ''),
		       a.category, COALESCE(ac.label_zh, ''), COALESCE(ac.label_en, ''),
		       a.status, COALESCE(a.company_code, ''), COALESCE(c.name, ''),
		       a.owner, a.location, COALESCE(a.note, ''), a.updated_at
		FROM assets a
		LEFT JOIN asset_categories ac ON ac.code = a.category
		LEFT JOIN companies c ON c.code = a.company_code
		WHERE a.deleted_at IS NULL
		  AND (
		    LOWER(a.id) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(a.asset_no, '')) LIKE ? ESCAPE '\'
		    OR LOWER(a.name) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(a.spec_model, '')) LIKE ? ESCAPE '\'
		    OR LOWER(a.category) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(ac.label_zh, '')) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(ac.label_en, '')) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(a.company_code, '')) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(c.name, '')) LIKE ? ESCAPE '\'
		    OR LOWER(a.owner) LIKE ? ESCAPE '\'
		    OR LOWER(a.location) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(a.note, '')) LIKE ? ESCAPE '\'
		    OR EXISTS (
		      SELECT 1 FROM asset_operations op
		      WHERE op.asset_id = a.id AND op.deleted_at IS NULL
		        AND (LOWER(COALESCE(op.description, '')) LIKE ? ESCAPE '\'
		             OR LOWER(COALESCE(op.actor, '')) LIKE ? ESCAPE '\')
		    )
		    OR EXISTS (
		      SELECT 1 FROM asset_borrow_records br
		      WHERE br.asset_id = a.id
		        AND LOWER(COALESCE(br.borrower, '')) LIKE ? ESCAPE '\'
		    )
		  )
		ORDER BY a.updated_at DESC, a.id ASC`,
		like, like, like, like, like, like, like, like, like, like, like, like, like, like, like,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []UnifiedAssetHit{}
	for rows.Next() {
		var h UnifiedAssetHit
		if err := rows.Scan(
			&h.ID, &h.AssetNo, &h.Name, &h.SpecModel,
			&h.Category, &h.CategoryLabelZh, &h.CategoryLabelEn,
			&h.Status, &h.CompanyCode, &h.CompanyName,
			&h.Owner, &h.Location, &h.Note, &h.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

func (s *Store) SearchConsumablesForUnified(term string) ([]UnifiedConsumableHit, error) {
	like := buildUnifiedLikePattern(term)
	rows, err := s.DB.Query(`
		SELECT co.id, COALESCE(co.consumable_no, ''), co.name, COALESCE(co.spec_model, ''),
		       co.category, COALESCE(cc.label_zh, ''), COALESCE(cc.label_en, ''),
		       co.status, COALESCE(co.company_code, ''), COALESCE(c.name, ''),
		       co.quantity, co.unit, co.keeper, co.location, COALESCE(co.description, ''), co.updated_at
		FROM consumables co
		LEFT JOIN consumable_categories cc ON cc.code = co.category
		LEFT JOIN companies c ON c.code = co.company_code
		WHERE co.deleted_at IS NULL
		  AND (
		    LOWER(co.id) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(co.consumable_no, '')) LIKE ? ESCAPE '\'
		    OR LOWER(co.name) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(co.spec_model, '')) LIKE ? ESCAPE '\'
		    OR LOWER(co.category) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(cc.label_zh, '')) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(cc.label_en, '')) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(co.company_code, '')) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(c.name, '')) LIKE ? ESCAPE '\'
		    OR LOWER(co.keeper) LIKE ? ESCAPE '\'
		    OR LOWER(co.location) LIKE ? ESCAPE '\'
		    OR LOWER(COALESCE(co.description, '')) LIKE ? ESCAPE '\'
		  )
		ORDER BY co.updated_at DESC, co.id ASC`,
		like, like, like, like, like, like, like, like, like, like, like, like,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []UnifiedConsumableHit{}
	for rows.Next() {
		var h UnifiedConsumableHit
		if err := rows.Scan(
			&h.ID, &h.ConsumableNo, &h.Name, &h.SpecModel,
			&h.Category, &h.CategoryLabelZh, &h.CategoryLabelEn,
			&h.Status, &h.CompanyCode, &h.CompanyName,
			&h.Quantity, &h.Unit, &h.Keeper, &h.Location, &h.Description, &h.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

func (s *Store) SearchApprovalsForUnified(term, userID string, isAdmin bool) ([]UnifiedApprovalHit, error) {
	like := buildUnifiedLikePattern(term)
	where := []string{"ap.deleted_at IS NULL"}
	args := []any{}

	if !isAdmin {
		where = append(where, `(ap.applicant_id = ? OR ap.approver_id = ? OR EXISTS (SELECT 1 FROM asset_approval_cc_recipients cc WHERE cc.approval_id = ap.id AND cc.user_id = ?))`)
		args = append(args, userID, userID, userID)
	}

	where = append(where, `(
		LOWER(ap.id) LIKE ? ESCAPE '\'
		OR LOWER(ap.title) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(ap.reason, '')) LIKE ? ESCAPE '\'
		OR LOWER(ap.type) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(cfg.label_zh, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(cfg.label_en, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(ap.applicant_name, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(ap.approver_name, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(ap.result, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(ap.asset_id, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(ap.consumable_id, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(a.asset_no, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(a.name, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(a.spec_model, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(co.consumable_no, '')) LIKE ? ESCAPE '\'
		OR LOWER(COALESCE(co.name, '')) LIKE ? ESCAPE '\'
	)`)
	for i := 0; i < 16; i++ {
		args = append(args, like)
	}

	query := `
		SELECT ap.id, COALESCE(ap.asset_id, ''), COALESCE(ap.consumable_id, ''),
		       ap.type, COALESCE(cfg.label_zh, ''), COALESCE(cfg.label_en, ''),
		       ap.status, ap.title, COALESCE(ap.reason, ''),
		       ap.applicant_id, COALESCE(ap.applicant_name, ''),
		       COALESCE(ap.approver_id, ''), COALESCE(ap.approver_name, ''),
		       COALESCE(ap.result, ''),
		       COALESCE(a.asset_no, ''), COALESCE(a.name, ''),
		       COALESCE(co.consumable_no, ''), COALESCE(co.name, ''),
		       ap.updated_at
		FROM asset_approval_requests ap
		LEFT JOIN asset_action_configs cfg ON cfg.id = CASE WHEN ap.type = 'generic' THEN 'other' ELSE ap.type END
		LEFT JOIN assets a ON a.id = ap.asset_id AND a.deleted_at IS NULL
		LEFT JOIN consumables co ON co.id = ap.consumable_id AND co.deleted_at IS NULL
		WHERE ` + strings.Join(where, " AND ") + `
		ORDER BY ap.updated_at DESC, ap.id ASC`

	rows, err := s.DB.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []UnifiedApprovalHit{}
	for rows.Next() {
		var h UnifiedApprovalHit
		if err := rows.Scan(
			&h.ID, &h.AssetID, &h.ConsumableID,
			&h.Type, &h.TypeLabelZh, &h.TypeLabelEn,
			&h.Status, &h.Title, &h.Reason,
			&h.ApplicantID, &h.ApplicantName,
			&h.ApproverID, &h.ApproverName,
			&h.Result,
			&h.AssetNo, &h.AssetName,
			&h.ConsumableNo, &h.ConsumableName,
			&h.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, rows.Err()
}
