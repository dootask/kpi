package repo

import (
	"database/sql"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

type CreateAssetOperationPayload struct {
	Type        string
	Description string
	Actor       string
	Status      string
	Metadata    map[string]any
}

func scanAssetOperation(scanner interface{ Scan(dest ...any) error }) (*model.AssetOperation, error) {
	var op model.AssetOperation
	var desc, meta sql.NullString
	if err := scanner.Scan(&op.ID, &op.AssetID, &op.Type, &desc, &op.Actor, &op.Status, &meta, &op.CreatedAt); err != nil {
		return nil, err
	}
	if desc.Valid {
		op.Description = desc.String
	}
	op.Metadata = parseJSONMap(meta)
	return &op, nil
}

func (s *Store) ListOperationsForAsset(assetID string) ([]model.AssetOperation, error) {
	rows, err := s.DB.Query(
		`SELECT id, asset_id, type, description, actor, status, metadata, created_at
		 FROM asset_operations
		 WHERE asset_id = ? AND deleted_at IS NULL
		 ORDER BY created_at DESC`,
		assetID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.AssetOperation{}
	for rows.Next() {
		op, err := scanAssetOperation(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *op)
	}
	return out, rows.Err()
}

func (s *Store) GetAssetOperationByID(operationID string) (*model.AssetOperation, error) {
	row := s.DB.QueryRow(
		`SELECT id, asset_id, type, description, actor, status, metadata, created_at
		 FROM asset_operations
		 WHERE id = ? AND deleted_at IS NULL`,
		operationID,
	)
	op, err := scanAssetOperation(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return op, err
}

func (s *Store) UpdateAssetOperationStatus(operationID, status string) error {
	_, err := s.DB.Exec(
		`UPDATE asset_operations SET status = ?, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL`,
		status, operationID,
	)
	return err
}

func (s *Store) CreateAssetOperation(assetID string, payload CreateAssetOperationPayload) (*model.AssetOperation, error) {
	id := "OP-" + strings.ToUpper(shortUUID(8))
	status := payload.Status
	if status == "" {
		status = "done"
	}
	if _, err := s.DB.Exec(
		`INSERT INTO asset_operations (id, asset_id, type, description, actor, status, metadata, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, assetID, payload.Type, payload.Description, payload.Actor, status, marshalJSONNullable(payload.Metadata),
	); err != nil {
		return nil, err
	}
	return s.GetAssetOperationByID(id)
}

func (s *Store) GetOperationStats() ([]model.OperationStats, error) {
	rows, err := s.DB.Query(
		`SELECT type, COUNT(1) as total, SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending
		 FROM asset_operations
		 WHERE deleted_at IS NULL
		 GROUP BY type`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.OperationStats{}
	for rows.Next() {
		var st model.OperationStats
		if err := rows.Scan(&st.Type, &st.Total, &st.Pending); err != nil {
			return nil, err
		}
		out = append(out, st)
	}
	return out, rows.Err()
}

type AssetOperationExportRow struct {
	ID            string
	Type          string
	Status        string
	AssetID       string
	AssetNo       string
	AssetName     string
	AssetCategory string
	AssetStatus   string
	CompanyCode   string
	Owner         string
	Location      string
	Actor         string
	Description   string
	CreatedAt     string
}

func (s *Store) ListAssetOperationsForExport() ([]AssetOperationExportRow, error) {
	rows, err := s.DB.Query(
		`SELECT ao.id, ao.type, ao.status, ao.actor, ao.description, ao.created_at,
		        a.id, a.asset_no, a.name, a.category, a.status, a.company_code, a.owner, a.location
		 FROM asset_operations ao
		 JOIN assets a ON a.id = ao.asset_id
		 WHERE ao.deleted_at IS NULL AND a.deleted_at IS NULL
		 ORDER BY ao.created_at DESC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []AssetOperationExportRow{}
	for rows.Next() {
		var r AssetOperationExportRow
		var desc, assetNo, comp, owner, loc sql.NullString
		if err := rows.Scan(
			&r.ID, &r.Type, &r.Status, &r.Actor, &desc, &r.CreatedAt,
			&r.AssetID, &assetNo, &r.AssetName, &r.AssetCategory, &r.AssetStatus, &comp, &owner, &loc,
		); err != nil {
			return nil, err
		}
		r.Description = desc.String
		r.AssetNo = assetNo.String
		r.CompanyCode = comp.String
		r.Owner = owner.String
		r.Location = loc.String
		out = append(out, r)
	}
	return out, rows.Err()
}
