package repo

import (
	"database/sql"
	"encoding/json"

	"github.com/dootask/asset-hub/internal/model"
)

var defaultActionConfigs = map[string]model.ActionConfig{
	"purchase":    {ID: "purchase", LabelZh: "采购", LabelEn: "Purchase", RequiresApproval: true, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"inbound":     {ID: "inbound", LabelZh: "入库", LabelEn: "Inbound", RequiresApproval: true, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"receive":     {ID: "receive", LabelZh: "领用", LabelEn: "Receive", RequiresApproval: true, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"borrow":      {ID: "borrow", LabelZh: "借用", LabelEn: "Borrow", RequiresApproval: true, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"return":      {ID: "return", LabelZh: "归还", LabelEn: "Return", RequiresApproval: true, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"maintenance": {ID: "maintenance", LabelZh: "维护", LabelEn: "Maintenance", RequiresApproval: true, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"dispose":     {ID: "dispose", LabelZh: "报废", LabelEn: "Dispose", RequiresApproval: true, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"outbound":    {ID: "outbound", LabelZh: "出库", LabelEn: "Outbound", RequiresApproval: true, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"reserve":     {ID: "reserve", LabelZh: "预留", LabelEn: "Reserve", RequiresApproval: false, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"release":     {ID: "release", LabelZh: "释放预留", LabelEn: "Release", RequiresApproval: false, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"adjust":      {ID: "adjust", LabelZh: "库存调整", LabelEn: "Adjust", RequiresApproval: true, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
	"other":       {ID: "other", LabelZh: "其他", LabelEn: "Other", RequiresApproval: true, DefaultApproverType: "none", DefaultApproverRefs: []string{}, AllowOverride: true},
}

func scanActionConfig(scanner interface{ Scan(dest ...any) error }) (*model.ActionConfig, error) {
	var c model.ActionConfig
	var reqApp, allowOv int
	var refs, meta sql.NullString
	if err := scanner.Scan(&c.ID, &c.LabelZh, &c.LabelEn, &reqApp, &c.DefaultApproverType, &refs, &allowOv, &meta, &c.CreatedAt, &c.UpdatedAt); err != nil {
		return nil, err
	}
	c.RequiresApproval = reqApp != 0
	c.AllowOverride = allowOv != 0
	if c.DefaultApproverType == "" {
		c.DefaultApproverType = "none"
	}
	c.DefaultApproverRefs = []string{}
	if refs.Valid && refs.String != "" {
		_ = json.Unmarshal([]byte(refs.String), &c.DefaultApproverRefs)
		if c.DefaultApproverRefs == nil {
			c.DefaultApproverRefs = []string{}
		}
	}
	c.Metadata = parseJSONMap(meta)
	return &c, nil
}

func (s *Store) ListActionConfigs() ([]model.ActionConfig, error) {
	rows, err := s.DB.Query(`SELECT id, label_zh, label_en, requires_approval, default_approver_type, default_approver_refs, allow_override, metadata, created_at, updated_at FROM asset_action_configs`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	byID := make(map[string]model.ActionConfig)
	for rows.Next() {
		c, err := scanActionConfig(rows)
		if err != nil {
			return nil, err
		}
		byID[c.ID] = *c
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	out := make([]model.ActionConfig, 0, len(model.ActionConfigIDs))
	for _, id := range model.ActionConfigIDs {
		if item, ok := byID[id]; ok {
			out = append(out, item)
		} else if def, ok := defaultActionConfigs[id]; ok {
			out = append(out, def)
		}
	}
	return out, nil
}

func (s *Store) GetActionConfig(id string) model.ActionConfig {
	row := s.DB.QueryRow(`SELECT id, label_zh, label_en, requires_approval, default_approver_type, default_approver_refs, allow_override, metadata, created_at, updated_at FROM asset_action_configs WHERE id = ? LIMIT 1`, id)
	c, err := scanActionConfig(row)
	if err == nil && c != nil {
		return *c
	}
	if def, ok := defaultActionConfigs[id]; ok {
		return def
	}
	return defaultActionConfigs["other"]
}

type ActionConfigInput struct {
	RequiresApproval    bool
	DefaultApproverType string
	DefaultApproverRefs []string
	AllowOverride       bool
	Metadata            map[string]any
}

func (s *Store) UpsertActionConfig(id string, payload ActionConfigInput) (*model.ActionConfig, error) {
	def, ok := defaultActionConfigs[id]
	if !ok {
		def = defaultActionConfigs["other"]
	}
	reqApp := 0
	if payload.RequiresApproval {
		reqApp = 1
	}
	allowOv := 0
	if payload.AllowOverride {
		allowOv = 1
	}
	refs := payload.DefaultApproverRefs
	if refs == nil {
		refs = []string{}
	}
	refsJSON, _ := json.Marshal(refs)
	if _, err := s.DB.Exec(
		`INSERT INTO asset_action_configs (
		   id, label_zh, label_en, requires_approval, default_approver_type, default_approver_refs, allow_override, metadata, created_at, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
		 ON CONFLICT(id) DO UPDATE SET
		   requires_approval = excluded.requires_approval,
		   default_approver_type = excluded.default_approver_type,
		   default_approver_refs = excluded.default_approver_refs,
		   allow_override = excluded.allow_override,
		   metadata = excluded.metadata,
		   label_zh = excluded.label_zh,
		   label_en = excluded.label_en,
		   updated_at = datetime('now')`,
		id, def.LabelZh, def.LabelEn, reqApp, payload.DefaultApproverType, string(refsJSON), allowOv, marshalJSONNullable(payload.Metadata),
	); err != nil {
		return nil, err
	}
	cfg := s.GetActionConfig(id)
	return &cfg, nil
}
