package repo

import (
	"database/sql"
	"fmt"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

const assetNoMaxLength = 64

type AssetQuery struct {
	Search      string
	Status      []string
	Category    string
	CompanyCode string
	Page        int
	PageSize    int
	MaxPageSize int
}

type AssetListResult struct {
	Items    []model.Asset
	Total    int
	Page     int
	PageSize int
}

type AssetPayload struct {
	AssetNo               *string
	HasAssetNo            bool
	Name                  string
	SpecModel             *string
	HasSpecModel          bool
	Category              string
	Status                string
	CompanyCode           string
	Owner                 string
	Location              string
	PurchaseDate          string
	ExpiresAt             *string
	HasExpiresAt          bool
	Note                  *string
	HasNote               bool
	PurchasePriceCents    *int64
	HasPurchasePriceCents bool
	PurchaseCurrency      *string
	HasPurchaseCurrency   bool
}

const assetSelectCols = `id, asset_no, name, spec_model, category, status, company_code, owner, location, purchase_date, expires_at, note, purchase_price_cents, purchase_currency, deleted_at, deleted_by, delete_reason, restored_at, restored_by`

func scanAsset(scanner interface{ Scan(dest ...any) error }) (*model.Asset, error) {
	var a model.Asset
	var assetNo, specModel, companyCode, expiresAt, note, currency sql.NullString
	var priceCents sql.NullInt64
	var deletedAt, deletedBy, deleteReason, restoredAt, restoredBy sql.NullString
	if err := scanner.Scan(
		&a.ID, &assetNo, &a.Name, &specModel, &a.Category, &a.Status,
		&companyCode, &a.Owner, &a.Location, &a.PurchaseDate,
		&expiresAt, &note, &priceCents, &currency,
		&deletedAt, &deletedBy, &deleteReason, &restoredAt, &restoredBy,
	); err != nil {
		return nil, err
	}
	a.AssetNo = nullStrPtr(assetNo)
	a.SpecModel = nullStrPtr(specModel)
	a.CompanyCode = nullStrPtr(companyCode)
	a.ExpiresAt = nullStrPtr(expiresAt)
	a.Note = nullStrPtr(note)
	a.PurchasePriceCents = nullInt64Ptr(priceCents)
	a.PurchaseCurrency = nullStrPtr(currency)
	a.DeletedAt = nullStrPtr(deletedAt)
	a.DeletedBy = nullStrPtr(deletedBy)
	a.DeleteReason = nullStrPtr(deleteReason)
	a.RestoredAt = nullStrPtr(restoredAt)
	a.RestoredBy = nullStrPtr(restoredBy)
	return &a, nil
}

func (s *Store) listAssetsInternal(query AssetQuery, deleted bool) (*AssetListResult, error) {
	page := query.Page
	if page < 1 {
		page = 1
	}
	maxSize := query.MaxPageSize
	if maxSize <= 0 {
		maxSize = 100
	}
	pageSize := query.PageSize
	if pageSize <= 0 {
		pageSize = 10
	}
	if pageSize > maxSize {
		pageSize = maxSize
	}
	offset := (page - 1) * pageSize

	where := []string{}
	args := []any{}
	if deleted {
		where = append(where, "deleted_at IS NOT NULL")
	} else {
		where = append(where, "deleted_at IS NULL")
	}

	if q := strings.TrimSpace(query.Search); q != "" {
		like := "%" + q + "%"
		where = append(where, "(name LIKE ? OR owner LIKE ? OR id LIKE ? OR location LIKE ? OR asset_no LIKE ? OR spec_model LIKE ?)")
		args = append(args, like, like, like, like, like, like)
	}
	if cat := strings.TrimSpace(query.Category); cat != "" {
		where = append(where, "category = ?")
		args = append(args, cat)
	}
	if comp := strings.TrimSpace(query.CompanyCode); comp != "" {
		where = append(where, "company_code = ?")
		args = append(args, comp)
	}
	if len(query.Status) > 0 {
		statuses := query.Status
		if len(statuses) > 5 {
			statuses = statuses[:5]
		}
		ph := make([]string, len(statuses))
		for i, st := range statuses {
			ph[i] = "?"
			args = append(args, st)
		}
		where = append(where, "status IN ("+strings.Join(ph, ",")+")")
	}

	whereClause := "WHERE " + strings.Join(where, " AND ")
	var total int
	if err := s.DB.QueryRow("SELECT COUNT(1) FROM assets "+whereClause, args...).Scan(&total); err != nil {
		return nil, err
	}

	orderBy := "updated_at DESC"
	if deleted {
		orderBy = "deleted_at DESC"
	}
	queryArgs := append(append([]any{}, args...), pageSize, offset)
	rows, err := s.DB.Query(
		fmt.Sprintf("SELECT %s FROM assets %s ORDER BY %s LIMIT ? OFFSET ?", assetSelectCols, whereClause, orderBy),
		queryArgs...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []model.Asset{}
	for rows.Next() {
		a, err := scanAsset(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, *a)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return &AssetListResult{
		Items:    items,
		Total:    total,
		Page:     page,
		PageSize: pageSize,
	}, nil
}

func (s *Store) ListAssets(query AssetQuery) (*AssetListResult, error) {
	return s.listAssetsInternal(query, false)
}

func (s *Store) ListDeletedAssets(query AssetQuery) (*AssetListResult, error) {
	return s.listAssetsInternal(query, true)
}

func (s *Store) GetAssetByID(id string, includeDeleted bool) (*model.Asset, error) {
	q := "SELECT " + assetSelectCols + " FROM assets WHERE id = ?"
	if !includeDeleted {
		q += " AND deleted_at IS NULL"
	}
	a, err := scanAsset(s.DB.QueryRow(q, id))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return a, err
}

func (s *Store) IsAssetNoInUse(assetNo, excludeID string) (bool, error) {
	norm := strings.TrimSpace(assetNo)
	if norm == "" {
		return false, nil
	}
	var id string
	var err error
	if excludeID != "" {
		err = s.DB.QueryRow(`SELECT id FROM assets WHERE asset_no = ? AND deleted_at IS NULL AND id <> ? LIMIT 1`, norm, excludeID).Scan(&id)
	} else {
		err = s.DB.QueryRow(`SELECT id FROM assets WHERE asset_no = ? AND deleted_at IS NULL LIMIT 1`, norm).Scan(&id)
	}
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return id != "", nil
}

func (s *Store) nextAssetNoSeq(prefix string) (int, error) {
	tx, err := s.DB.Begin()
	if err != nil {
		return 0, err
	}
	defer func() {
		if tx != nil {
			_ = tx.Rollback()
		}
	}()

	if _, err := tx.Exec(`INSERT INTO asset_no_counters(prefix, next_seq) VALUES (?, 1) ON CONFLICT(prefix) DO NOTHING`, prefix); err != nil {
		return 0, err
	}
	likePattern := prefix + "-%"
	start := len(prefix) + 2
	var maxSeq sql.NullInt64
	if err := tx.QueryRow(
		`SELECT MAX(CAST(SUBSTR(asset_no, ?) AS INTEGER))
		 FROM assets
		 WHERE asset_no LIKE ? AND SUBSTR(asset_no, ?) GLOB '[0-9]*' AND deleted_at IS NULL`,
		start, likePattern, start,
	).Scan(&maxSeq); err != nil {
		return 0, err
	}
	minNext := int(maxSeq.Int64) + 1
	if !maxSeq.Valid {
		minNext = 1
	}
	if _, err := tx.Exec(
		`UPDATE asset_no_counters SET next_seq = CASE WHEN next_seq < ? THEN ? ELSE next_seq END WHERE prefix = ?`,
		minNext, minNext, prefix,
	); err != nil {
		return 0, err
	}
	var current int
	if err := tx.QueryRow(`SELECT next_seq FROM asset_no_counters WHERE prefix = ?`, prefix).Scan(&current); err != nil {
		current = minNext
	}
	if _, err := tx.Exec(`UPDATE asset_no_counters SET next_seq = next_seq + 1 WHERE prefix = ?`, prefix); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	tx = nil
	return current, nil
}

func (s *Store) resolveAssetNoForCreate(payload AssetPayload, fallbackID string) (string, error) {
	if payload.AssetNo != nil && strings.TrimSpace(*payload.AssetNo) != "" {
		return strings.TrimSpace(*payload.AssetNo), nil
	}
	cat, err := s.GetAssetCategoryByCode(payload.Category)
	if err != nil {
		return "", err
	}
	if cat == nil || cat.AssetNoPrefix == nil {
		return fallbackID, nil
	}
	prefix := strings.ToUpper(strings.TrimSpace(*cat.AssetNoPrefix))
	if !prefixPattern.MatchString(prefix) {
		return fallbackID, nil
	}
	seq, err := s.nextAssetNoSeq(prefix)
	if err != nil {
		return "", err
	}
	if seq < 0 {
		seq = 0
	}
	return fmt.Sprintf("%s-%06d", prefix, seq), nil
}

func (s *Store) CreateAsset(payload AssetPayload) (*model.Asset, error) {
	id := "AST-" + strings.ToUpper(shortUUID(8))
	assetNo, err := s.resolveAssetNoForCreate(payload, id)
	if err != nil {
		return nil, err
	}

	var specModel, expiresAt, note, priceCents any
	if payload.SpecModel != nil && strings.TrimSpace(*payload.SpecModel) != "" {
		specModel = strings.TrimSpace(*payload.SpecModel)
	}
	if payload.ExpiresAt != nil && strings.TrimSpace(*payload.ExpiresAt) != "" {
		expiresAt = strings.TrimSpace(*payload.ExpiresAt)
	}
	if payload.Note != nil && strings.TrimSpace(*payload.Note) != "" {
		note = *payload.Note
	}
	if payload.PurchasePriceCents != nil {
		priceCents = *payload.PurchasePriceCents
	}
	currency := "CNY"
	if payload.PurchaseCurrency != nil && strings.TrimSpace(*payload.PurchaseCurrency) != "" {
		currency = strings.TrimSpace(*payload.PurchaseCurrency)
	}

	if _, err := s.DB.Exec(
		`INSERT INTO assets (
		   id, asset_no, name, category, spec_model, status, company_code, owner, location,
		   purchase_date, expires_at, note, purchase_price_cents, purchase_currency, created_at, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, assetNo, payload.Name, payload.Category, specModel, payload.Status,
		payload.CompanyCode, payload.Owner, payload.Location, payload.PurchaseDate,
		expiresAt, note, priceCents, currency,
	); err != nil {
		return nil, err
	}
	return s.GetAssetByID(id, false)
}

func (s *Store) UpdateAsset(id string, payload AssetPayload) (*model.Asset, error) {
	existing, err := s.GetAssetByID(id, false)
	if err != nil || existing == nil {
		return nil, err
	}

	assetNo := existing.AssetNo
	if payload.HasAssetNo {
		if payload.AssetNo != nil && strings.TrimSpace(*payload.AssetNo) != "" {
			v := strings.TrimSpace(*payload.AssetNo)
			assetNo = &v
		} else {
			assetNo = nil
		}
	}
	specModel := existing.SpecModel
	if payload.HasSpecModel {
		if payload.SpecModel != nil && strings.TrimSpace(*payload.SpecModel) != "" {
			v := strings.TrimSpace(*payload.SpecModel)
			specModel = &v
		} else {
			specModel = nil
		}
	}
	expiresAt := existing.ExpiresAt
	if payload.HasExpiresAt {
		if payload.ExpiresAt != nil && strings.TrimSpace(*payload.ExpiresAt) != "" {
			v := strings.TrimSpace(*payload.ExpiresAt)
			expiresAt = &v
		} else {
			expiresAt = nil
		}
	}
	note := existing.Note
	if payload.HasNote {
		if payload.Note != nil && strings.TrimSpace(*payload.Note) != "" {
			v := *payload.Note
			note = &v
		} else {
			note = nil
		}
	}
	priceCents := existing.PurchasePriceCents
	if payload.HasPurchasePriceCents {
		priceCents = payload.PurchasePriceCents
	}
	currency := "CNY"
	if existing.PurchaseCurrency != nil && *existing.PurchaseCurrency != "" {
		currency = *existing.PurchaseCurrency
	}
	if payload.HasPurchaseCurrency && payload.PurchaseCurrency != nil && strings.TrimSpace(*payload.PurchaseCurrency) != "" {
		currency = strings.TrimSpace(*payload.PurchaseCurrency)
	}

	var assetNoVal, specVal, expiresVal, noteVal, priceVal any
	if assetNo != nil {
		assetNoVal = *assetNo
	}
	if specModel != nil {
		specVal = *specModel
	}
	if expiresAt != nil {
		expiresVal = *expiresAt
	}
	if note != nil {
		noteVal = *note
	}
	if priceCents != nil {
		priceVal = *priceCents
	}

	if _, err := s.DB.Exec(
		`UPDATE assets
		 SET asset_no = ?, name = ?, category = ?, spec_model = ?, status = ?, company_code = ?,
		     owner = ?, location = ?, purchase_date = ?, expires_at = ?, note = ?,
		     purchase_price_cents = ?, purchase_currency = ?, updated_at = datetime('now')
		 WHERE id = ? AND deleted_at IS NULL`,
		assetNoVal, payload.Name, payload.Category, specVal, payload.Status, payload.CompanyCode,
		payload.Owner, payload.Location, payload.PurchaseDate, expiresVal, noteVal,
		priceVal, currency, id,
	); err != nil {
		return nil, err
	}
	return s.GetAssetByID(id, false)
}

func (s *Store) SoftDeleteAsset(id, deletedBy, deleteReason string) (bool, error) {
	existing, err := s.GetAssetByID(id, false)
	if err != nil || existing == nil {
		return false, err
	}
	var assetNoVal any
	if existing.AssetNo != nil && strings.TrimSpace(*existing.AssetNo) != "" {
		assetNoVal = appendDeleteSuffix(strings.TrimSpace(*existing.AssetNo), assetNoMaxLength)
	}

	tx, err := s.DB.Begin()
	if err != nil {
		return false, err
	}
	res, err := tx.Exec(
		`UPDATE assets
		 SET asset_no = ?, deleted_at = datetime('now'), deleted_by = ?, delete_reason = ?,
		     restored_at = NULL, restored_by = NULL, updated_at = datetime('now')
		 WHERE id = ? AND deleted_at IS NULL`,
		assetNoVal, deletedBy, deleteReason, id,
	)
	if err != nil {
		_ = tx.Rollback()
		return false, err
	}
	if _, err := tx.Exec(
		`UPDATE asset_operations
		 SET deleted_at = datetime('now'), deleted_by = ?, delete_reason = ?,
		     restored_at = NULL, restored_by = NULL, updated_at = datetime('now')
		 WHERE asset_id = ? AND deleted_at IS NULL`,
		deletedBy, deleteReason, id,
	); err != nil {
		_ = tx.Rollback()
		return false, err
	}
	if _, err := tx.Exec(
		`UPDATE asset_approval_requests
		 SET deleted_at = datetime('now'), deleted_by = ?, delete_reason = ?,
		     restored_at = NULL, restored_by = NULL, updated_at = datetime('now')
		 WHERE asset_id = ? AND deleted_at IS NULL`,
		deletedBy, deleteReason, id,
	); err != nil {
		_ = tx.Rollback()
		return false, err
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (s *Store) RestoreAsset(id, restoredBy string) (*model.Asset, error) {
	existing, err := s.GetAssetByID(id, true)
	if err != nil || existing == nil || existing.DeletedAt == nil {
		return nil, err
	}

	var restoredNoVal any
	if existing.AssetNo != nil && strings.TrimSpace(*existing.AssetNo) != "" {
		cand := stripDeleteSuffix(strings.TrimSpace(*existing.AssetNo))
		inUse, err := s.IsAssetNoInUse(cand, id)
		if err != nil {
			return nil, err
		}
		if inUse {
			cand = appendRestoreSuffix(cand, assetNoMaxLength)
		}
		restoredNoVal = cand
	}

	tx, err := s.DB.Begin()
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(
		`UPDATE assets
		 SET asset_no = ?, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL,
		     restored_at = datetime('now'), restored_by = ?, updated_at = datetime('now')
		 WHERE id = ?`,
		restoredNoVal, restoredBy, id,
	); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if _, err := tx.Exec(
		`UPDATE asset_operations
		 SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL,
		     restored_at = datetime('now'), restored_by = ?, updated_at = datetime('now')
		 WHERE asset_id = ? AND deleted_at IS NOT NULL`,
		restoredBy, id,
	); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if _, err := tx.Exec(
		`UPDATE asset_approval_requests
		 SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL,
		     restored_at = datetime('now'), restored_by = ?, updated_at = datetime('now')
		 WHERE asset_id = ? AND deleted_at IS NOT NULL`,
		restoredBy, id,
	); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetAssetByID(id, false)
}

func (s *Store) PermanentlyDeleteAsset(id string) (bool, error) {
	res, err := s.DB.Exec(`DELETE FROM assets WHERE id = ? AND deleted_at IS NOT NULL`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (s *Store) UpdateAssetPurchasePrice(id string, cents int64, currency string) (*model.Asset, error) {
	existing, err := s.GetAssetByID(id, false)
	if err != nil || existing == nil {
		return nil, err
	}
	cur := strings.TrimSpace(currency)
	if cur == "" {
		if existing.PurchaseCurrency != nil && *existing.PurchaseCurrency != "" {
			cur = *existing.PurchaseCurrency
		} else {
			cur = "CNY"
		}
	}
	if _, err := s.DB.Exec(
		`UPDATE assets SET purchase_price_cents = ?, purchase_currency = ?, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL`,
		cents, cur, id,
	); err != nil {
		return nil, err
	}
	return s.GetAssetByID(id, false)
}
