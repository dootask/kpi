package service

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/dootask/planogram/internal/model"
)

type CreateDisplayItemInput struct {
	Source      string   `json:"source"`
	ExternalKey string   `json:"external_key"`
	Name        string   `json:"name"`
	Brand       string   `json:"brand"`
	Category    string   `json:"category"`
	WidthMM     int      `json:"width_mm"`
	HeightMM    int      `json:"height_mm"`
	DepthMM     int      `json:"depth_mm"`
	Tags        []string `json:"tags"`
	Color       string   `json:"color"`
}

type CreatePlanDraftInput struct {
	Code              string `json:"code"`
	Name              string `json:"name"`
	StoreType         string `json:"store_type"`
	FixtureTemplateID string `json:"fixture_template_id"`
	BaseVersionID     string `json:"base_version_id"`
	EffectiveFrom     string `json:"effective_from"`
	EffectiveTo       string `json:"effective_to"`
}

type PlacementInput struct {
	SlotKey               string   `json:"slot_key"`
	ItemID                string   `json:"item_id"`
	Orientation           string   `json:"orientation"`
	Facings               int      `json:"facings"`
	GapMM                 int      `json:"gap_mm"`
	TargetQuantity        int      `json:"target_quantity"`
	Required              bool     `json:"required"`
	ForbiddenAdjacentTags []string `json:"forbidden_adjacent_tags"`
}

type SavePlacementsInput struct {
	ExpectedVersion int              `json:"expected_version"`
	Placements      []PlacementInput `json:"placements"`
}

type VersionActionInput struct {
	ExpectedVersion int    `json:"expected_version"`
	Decision        string `json:"decision"`
	Note            string `json:"note"`
	Reason          string `json:"reason"`
}

type AssignmentTargetInput struct {
	StoreID      string `json:"store_id"`
	FixtureID    string `json:"fixture_id"`
	ExceptionRef string `json:"exception_ref"`
	ExecutorID   int64  `json:"executor_id"`
	ExecutorName string `json:"executor_name"`
	ReviewerID   int64  `json:"reviewer_id"`
	ReviewerName string `json:"reviewer_name"`
}

type AssignStoresInput struct {
	PlanVersionID string                  `json:"plan_version_id"`
	FromAt        string                  `json:"from_at"`
	ToAt          string                  `json:"to_at"`
	CreateVisits  bool                    `json:"create_visits"`
	DueAt         string                  `json:"due_at"`
	Targets       []AssignmentTargetInput `json:"targets"`
}

func orientedDims(item *model.DisplayItem, orientation string) (w, h, d int) {
	if item == nil {
		return 0, 0, 0
	}
	switch orientation {
	case "side":
		return item.DepthMM, item.HeightMM, item.WidthMM
	case "rotated":
		return item.HeightMM, item.WidthMM, item.DepthMM
	default:
		return item.WidthMM, item.HeightMM, item.DepthMM
	}
}

func (s *Service) ListDisplayItems(u *model.User, query string) ([]model.DisplayItem, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT id, source, external_key, name, brand, category, width_mm, height_mm, depth_mm, dimension_status, tags_json, color, row_version, created_at, updated_at
		 FROM display_items WHERE workspace_id = ? AND domain_id = ? ORDER BY external_key ASC`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	q := strings.ToLower(strings.TrimSpace(query))
	out := make([]model.DisplayItem, 0)
	for rows.Next() {
		var it model.DisplayItem
		var tagsJSON string
		if err := rows.Scan(&it.ID, &it.Source, &it.ExternalKey, &it.Name, &it.Brand, &it.Category, &it.WidthMM, &it.HeightMM, &it.DepthMM, &it.DimensionStatus, &tagsJSON, &it.Color, &it.RowVersion, &it.CreatedAt, &it.UpdatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(tagsJSON), &it.Tags)
		if it.Tags == nil {
			it.Tags = []string{}
		}
		if q != "" && !strings.Contains(strings.ToLower(it.ExternalKey+" "+it.Name+" "+it.Brand+" "+it.Category), q) {
			continue
		}
		out = append(out, it)
	}
	return out, nil
}

func (s *Service) CreateDisplayItem(u *model.User, in CreateDisplayItemInput, reqID string) (*model.DisplayItem, error) {
	if !u.HasRole("admin") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Merchandiser or administrator role required")
	}
	in.Source = strings.TrimSpace(in.Source)
	if in.Source == "" {
		in.Source = "manual"
	}
	in.ExternalKey = strings.TrimSpace(in.ExternalKey)
	in.Name = strings.TrimSpace(in.Name)
	if in.ExternalKey == "" || in.Name == "" {
		return nil, errUnprocessable("validation_error", "external_key and name are required")
	}
	if in.WidthMM < 0 || in.HeightMM < 0 || in.DepthMM < 0 {
		return nil, errUnprocessable("invalid_dimensions", "Dimensions cannot be negative")
	}
	dimStatus := "unverified"
	if in.WidthMM > 0 && in.HeightMM > 0 && in.DepthMM > 0 {
		dimStatus = "verified"
	}
	color := strings.TrimSpace(in.Color)
	if color == "" {
		color = "#0F766E"
	}
	if in.Tags == nil {
		in.Tags = []string{}
	}
	ws, dom := wsDom(u)
	now := nowUTC()
	id := newID("item")

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO display_items(id, workspace_id, domain_id, source, external_key, name, brand, category, width_mm, height_mm, depth_mm, dimension_status, tags_json, color, row_version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
		id, ws, dom, in.Source, in.ExternalKey, in.Name, strings.TrimSpace(in.Brand), strings.TrimSpace(in.Category), in.WidthMM, in.HeightMM, in.DepthMM, dimStatus, marshalJSON(in.Tags), color, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, errConflict("duplicate_item_key", "Display item external_key already exists")
		}
		return nil, err
	}
	it := &model.DisplayItem{
		ID:              id,
		Source:          in.Source,
		ExternalKey:     in.ExternalKey,
		Name:            in.Name,
		Brand:           strings.TrimSpace(in.Brand),
		Category:        strings.TrimSpace(in.Category),
		WidthMM:         in.WidthMM,
		HeightMM:        in.HeightMM,
		DepthMM:         in.DepthMM,
		DimensionStatus: dimStatus,
		Tags:            in.Tags,
		Color:           color,
		RowVersion:      1,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	if err := s.recordAuditTx(tx, u, "display_item", id, "create_item", nil, it, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return it, nil
}

func planAllowedActions(u *model.User, pv *model.PlanVersion) []string {
	actions := make([]string, 0, 5)
	if u == nil {
		return actions
	}
	switch pv.Status {
	case "draft":
		if u.HasRole("admin") || u.HasRole("merchandiser") {
			actions = append(actions, "edit_placements", "validate", "submit", "delete_draft")
		}
	case "in_review":
		if (u.HasRole("admin") || u.HasRole("supervisor")) && pv.AuthorID != u.ID {
			actions = append(actions, "approve", "return")
		}
	case "approved":
		if u.HasRole("admin") || u.HasRole("merchandiser") {
			actions = append(actions, "publish")
		}
	case "active":
		if u.HasRole("admin") || u.HasRole("merchandiser") {
			actions = append(actions, "assign", "clone_version", "withdraw")
		}
	case "superseded", "withdrawn":
		if u.HasRole("admin") || u.HasRole("merchandiser") {
			actions = append(actions, "clone_version")
		}
	}
	return actions
}

func (s *Service) ListPlanVersions(u *model.User, storeType, statusFilter string) ([]model.PlanVersion, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT id, code, name, version_no, store_type, fixture_template_id, effective_from, effective_to, status, dimension_verified, author_id, author_name, reviewer_id, reviewer_name, review_note, withdraw_reason, row_version, created_at, updated_at
		 FROM plan_versions WHERE workspace_id = ? AND domain_id = ? ORDER BY code ASC, version_no DESC`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.PlanVersion, 0)
	for rows.Next() {
		var pv model.PlanVersion
		var dimVer int
		if err := rows.Scan(&pv.ID, &pv.Code, &pv.Name, &pv.VersionNo, &pv.StoreType, &pv.FixtureTemplateID, &pv.EffectiveFrom, &pv.EffectiveTo, &pv.Status, &dimVer, &pv.AuthorID, &pv.AuthorName, &pv.ReviewerID, &pv.ReviewerName, &pv.ReviewNote, &pv.WithdrawReason, &pv.RowVersion, &pv.CreatedAt, &pv.UpdatedAt); err != nil {
			return nil, err
		}
		if storeType != "" && pv.StoreType != storeType {
			continue
		}
		if statusFilter != "" && pv.Status != statusFilter {
			continue
		}
		pv.DimensionVerified = dimVer == 1
		pv.AllowedActions = planAllowedActions(u, &pv)
		out = append(out, pv)
	}
	rows.Close()
	for i := range out {
		_ = s.db.QueryRow(`SELECT COUNT(1), COALESCE(SUM(CASE WHEN required=1 THEN 1 ELSE 0 END),0) FROM plan_placements WHERE version_id = ?`, out[i].ID).Scan(&out[i].PlacementCount, &out[i].RequiredCount)
	}
	return out, nil
}

func (s *Service) GetPlanVersion(u *model.User, versionID string) (*model.PlanVersion, error) {
	ws, dom := wsDom(u)
	var pv model.PlanVersion
	var dimVer int
	err := s.db.QueryRow(
		`SELECT id, code, name, version_no, store_type, fixture_template_id, effective_from, effective_to, status, dimension_verified, author_id, author_name, reviewer_id, reviewer_name, review_note, withdraw_reason, row_version, created_at, updated_at
		 FROM plan_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		versionID, ws, dom,
	).Scan(&pv.ID, &pv.Code, &pv.Name, &pv.VersionNo, &pv.StoreType, &pv.FixtureTemplateID, &pv.EffectiveFrom, &pv.EffectiveTo, &pv.Status, &dimVer, &pv.AuthorID, &pv.AuthorName, &pv.ReviewerID, &pv.ReviewerName, &pv.ReviewNote, &pv.WithdrawReason, &pv.RowVersion, &pv.CreatedAt, &pv.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("Planogram version not found")
	}
	if err != nil {
		return nil, err
	}
	pv.DimensionVerified = dimVer == 1

	fixture, err := s.loadFixtureByID(ws, dom, pv.FixtureTemplateID)
	if err == nil {
		pv.Fixture = fixture
	}
	placements, err := s.loadPlacements(ws, dom, pv.ID)
	if err != nil {
		return nil, err
	}
	pv.Placements = placements
	pv.PlacementCount = len(placements)
	for _, p := range placements {
		if p.Required {
			pv.RequiredCount++
		}
	}
	val := s.computePlanValidation(fixture, placements)
	pv.Validation = val
	pv.DimensionVerified = val.DimensionVerified
	pv.AllowedActions = planAllowedActions(u, &pv)
	return &pv, nil
}

func (s *Service) loadPlacements(ws, dom, versionID string) ([]model.PlanPlacement, error) {
	rows, err := s.db.Query(
		`SELECT p.id, p.version_id, p.slot_key, p.shelf_level, p.item_id, p.orientation, p.facings, p.gap_mm, p.target_quantity, p.required, p.forbidden_adjacent_tags_json,
		        i.source, i.external_key, i.name, i.brand, i.category, i.width_mm, i.height_mm, i.depth_mm, i.dimension_status, i.tags_json, i.color
		 FROM plan_placements p
		 JOIN display_items i ON i.id = p.item_id
		 WHERE p.workspace_id = ? AND p.domain_id = ? AND p.version_id = ?
		 ORDER BY p.shelf_level ASC, p.slot_key ASC`,
		ws, dom, versionID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.PlanPlacement, 0)
	for rows.Next() {
		var p model.PlanPlacement
		var req int
		var forbJSON, tagsJSON string
		var it model.DisplayItem
		if err := rows.Scan(
			&p.ID, &p.VersionID, &p.SlotKey, &p.ShelfLevel, &p.ItemID, &p.Orientation, &p.Facings, &p.GapMM, &p.TargetQuantity, &req, &forbJSON,
			&it.Source, &it.ExternalKey, &it.Name, &it.Brand, &it.Category, &it.WidthMM, &it.HeightMM, &it.DepthMM, &it.DimensionStatus, &tagsJSON, &it.Color,
		); err != nil {
			return nil, err
		}
		it.ID = p.ItemID
		_ = json.Unmarshal([]byte(tagsJSON), &it.Tags)
		if it.Tags == nil {
			it.Tags = []string{}
		}
		_ = json.Unmarshal([]byte(forbJSON), &p.ForbiddenAdjacentTags)
		if p.ForbiddenAdjacentTags == nil {
			p.ForbiddenAdjacentTags = []string{}
		}
		p.Required = req == 1
		p.Item = &it
		ow, oh, od := orientedDims(&it, p.Orientation)
		p.OrientedWidthMM = ow
		p.OrientedHeightMM = oh
		p.OrientedDepthMM = od
		p.TotalWidthMM = p.Facings*ow + max(0, p.Facings-1)*p.GapMM
		out = append(out, p)
	}
	return out, nil
}

func (s *Service) CreatePlanDraft(u *model.User, in CreatePlanDraftInput, reqID string) (*model.PlanVersion, error) {
	if !u.HasRole("admin") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Merchandiser or administrator role required")
	}
	ws, dom := wsDom(u)
	code := strings.TrimSpace(in.Code)
	name := strings.TrimSpace(in.Name)
	storeType := strings.TrimSpace(in.StoreType)
	fixtureID := strings.TrimSpace(in.FixtureTemplateID)

	// If base_version_id is given, inherit missing metadata
	if strings.TrimSpace(in.BaseVersionID) != "" {
		base, err := s.GetPlanVersion(u, strings.TrimSpace(in.BaseVersionID))
		if err != nil {
			return nil, err
		}
		if code == "" {
			code = base.Code
		}
		if name == "" {
			name = base.Name
		}
		if storeType == "" {
			storeType = base.StoreType
		}
		if fixtureID == "" {
			fixtureID = base.FixtureTemplateID
		}
	}
	if code == "" || name == "" || storeType == "" || fixtureID == "" {
		return nil, errUnprocessable("validation_error", "code, name, store_type, and fixture_template_id are required")
	}
	if _, err := s.loadFixtureByID(ws, dom, fixtureID); err != nil {
		return nil, errUnprocessable("invalid_fixture", "Referenced fixture template does not exist")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var maxVer int
	_ = tx.QueryRow(`SELECT COALESCE(MAX(version_no), 0) FROM plan_versions WHERE workspace_id = ? AND domain_id = ? AND code = ?`, ws, dom, code).Scan(&maxVer)
	nextVer := maxVer + 1
	id := newID("pv")
	now := nowUTC()

	_, err = tx.Exec(
		`INSERT INTO plan_versions(id, workspace_id, domain_id, code, name, version_no, store_type, fixture_template_id, effective_from, effective_to, status, dimension_verified, author_id, author_name, row_version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 0, ?, ?, 1, ?, ?)`,
		id, ws, dom, code, name, nextVer, storeType, fixtureID, strings.TrimSpace(in.EffectiveFrom), strings.TrimSpace(in.EffectiveTo), u.ID, u.Nickname, now, now,
	)
	if err != nil {
		return nil, err
	}

	// Copy placements if cloned from base_version_id
	if strings.TrimSpace(in.BaseVersionID) != "" {
		rows, qerr := tx.Query(
			`SELECT slot_key, shelf_level, item_id, orientation, facings, gap_mm, target_quantity, required, forbidden_adjacent_tags_json
			 FROM plan_placements WHERE version_id = ? AND workspace_id = ? AND domain_id = ?`,
			strings.TrimSpace(in.BaseVersionID), ws, dom,
		)
		if qerr == nil {
			type cpRow struct {
				slotKey, itemID, orient, forb string
				level, facings, gap, qty, req int
			}
			var copies []cpRow
			for rows.Next() {
				var r cpRow
				if rows.Scan(&r.slotKey, &r.level, &r.itemID, &r.orient, &r.facings, &r.gap, &r.qty, &r.req, &r.forb) == nil {
					copies = append(copies, r)
				}
			}
			rows.Close()
			for _, r := range copies {
				_, err = tx.Exec(
					`INSERT INTO plan_placements(id, workspace_id, domain_id, version_id, slot_key, shelf_level, item_id, orientation, facings, gap_mm, target_quantity, required, forbidden_adjacent_tags_json, row_version, created_at, updated_at)
					 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
					newID("pl"), ws, dom, id, r.slotKey, r.level, r.itemID, r.orient, r.facings, r.gap, r.qty, r.req, r.forb, now, now,
				)
				if err != nil {
					return nil, err
				}
			}
		}
	}

	if err := s.recordAuditTx(tx, u, "plan_version", id, "create_draft", nil, map[string]any{"code": code, "version_no": nextVer}, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetPlanVersion(u, id)
}

func (s *Service) SavePlanPlacements(u *model.User, versionID string, in SavePlacementsInput, reqID string) (*model.PlanVersion, error) {
	if !u.HasRole("admin") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Merchandiser or administrator role required")
	}
	ws, dom := wsDom(u)
	pv, err := s.GetPlanVersion(u, versionID)
	if err != nil {
		return nil, err
	}
	if pv.Status != "draft" {
		return nil, errConflict("plan_not_editable", "Only draft planogram versions can be edited")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != pv.RowVersion {
		return nil, errConflict("version_conflict", "Planogram version has changed; reload and retry")
	}

	// Build slot->level lookup from fixture
	slotLevel := make(map[string]int)
	if pv.Fixture != nil {
		for _, sh := range pv.Fixture.Shelves {
			for _, sl := range sh.Slots {
				slotLevel[sl.SlotKey] = sh.Level
			}
		}
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`DELETE FROM plan_placements WHERE version_id = ?`, versionID); err != nil {
		return nil, err
	}
	now := nowUTC()
	seenSlots := make(map[string]bool)
	for _, p := range in.Placements {
		sk := strings.TrimSpace(p.SlotKey)
		if sk == "" || strings.TrimSpace(p.ItemID) == "" {
			return nil, errUnprocessable("validation_error", "slot_key and item_id are required for each placement")
		}
		if seenSlots[sk] {
			return nil, errUnprocessable("duplicate_slot", "Duplicate slot_key in placements: "+sk)
		}
		seenSlots[sk] = true
		lvl, ok := slotLevel[sk]
		if !ok {
			return nil, errUnprocessable("unknown_slot", "Slot key does not exist on fixture template: "+sk)
		}
		orient := strings.TrimSpace(p.Orientation)
		if orient == "" {
			orient = "front"
		}
		if orient != "front" && orient != "side" && orient != "rotated" {
			return nil, errUnprocessable("invalid_orientation", "Orientation must be front, side, or rotated")
		}
		if p.Facings < 1 {
			return nil, errUnprocessable("invalid_facings", "Facings must be >= 1 for slot "+sk)
		}
		if p.GapMM < 0 {
			return nil, errUnprocessable("invalid_gap", "gap_mm cannot be negative for slot "+sk)
		}
		qty := p.TargetQuantity
		if qty < 1 {
			qty = p.Facings * 3
		}
		reqInt := 0
		if p.Required {
			reqInt = 1
		}
		forb := p.ForbiddenAdjacentTags
		if forb == nil {
			forb = []string{}
		}
		_, err = tx.Exec(
			`INSERT INTO plan_placements(id, workspace_id, domain_id, version_id, slot_key, shelf_level, item_id, orientation, facings, gap_mm, target_quantity, required, forbidden_adjacent_tags_json, row_version, created_at, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
			newID("pl"), ws, dom, versionID, sk, lvl, strings.TrimSpace(p.ItemID), orient, p.Facings, p.GapMM, qty, reqInt, marshalJSON(forb), now, now,
		)
		if err != nil {
			return nil, err
		}
	}

	res, err := tx.Exec(
		`UPDATE plan_versions SET row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?`,
		now, versionID, pv.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Concurrent edit conflict on planogram version")
	}
	if err := s.recordAuditTx(tx, u, "plan_version", versionID, "save_placements", nil, map[string]int{"placement_count": len(in.Placements)}, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	updated, err := s.GetPlanVersion(u, versionID)
	if err != nil {
		return nil, err
	}
	// Persist updated dimension_verified flag
	dimInt := 0
	if updated.Validation != nil && updated.Validation.DimensionVerified {
		dimInt = 1
	}
	_, _ = s.db.Exec(`UPDATE plan_versions SET dimension_verified = ? WHERE id = ?`, dimInt, versionID)
	updated.DimensionVerified = dimInt == 1
	return updated, nil
}

func (s *Service) computePlanValidation(fixture *model.Fixture, placements []model.PlanPlacement) *model.PlanValidationResult {
	res := &model.PlanValidationResult{
		Valid:             true,
		DimensionVerified: true,
		ShelfSummary:      make([]model.ShelfUtilization, 0),
		Issues:            make([]model.ValidationIssue, 0),
	}
	if fixture == nil {
		res.Valid = false
		res.DimensionVerified = false
		res.BlockingCount = 1
		res.Issues = append(res.Issues, model.ValidationIssue{
			Severity: "error",
			Code:     "missing_fixture",
			Message:  "Fixture template not found",
		})
		return res
	}
	if len(placements) == 0 {
		res.Valid = false
		res.DimensionVerified = false
		res.BlockingCount = 1
		res.Issues = append(res.Issues, model.ValidationIssue{
			Severity: "error",
			Code:     "empty_planogram",
			Message:  "Planogram has no slot placements configured",
		})
		return res
	}

	slotMap := make(map[string]model.Slot)
	shelfMap := make(map[int]model.Shelf)
	slotToLevel := make(map[string]int)
	for _, sh := range fixture.Shelves {
		shelfMap[sh.Level] = sh
		for _, sl := range sh.Slots {
			slotMap[sl.SlotKey] = sl
			slotToLevel[sl.SlotKey] = sh.Level
		}
	}

	byLevel := make(map[int][]model.PlanPlacement)
	for _, p := range placements {
		sl, exists := slotMap[p.SlotKey]
		if !exists {
			res.Issues = append(res.Issues, model.ValidationIssue{
				Severity: "error",
				Code:     "unknown_slot",
				SlotKey:  p.SlotKey,
				Message:  fmt.Sprintf("Slot %s does not exist on fixture %s", p.SlotKey, fixture.Code),
			})
			continue
		}
		lvl := slotToLevel[p.SlotKey]
		sh := shelfMap[lvl]
		byLevel[lvl] = append(byLevel[lvl], p)

		if p.Item == nil || p.Item.DimensionStatus != "verified" || p.Item.WidthMM <= 0 || p.Item.HeightMM <= 0 || p.Item.DepthMM <= 0 {
			res.DimensionVerified = false
			res.Issues = append(res.Issues, model.ValidationIssue{
				Severity: "error",
				Code:     "unverified_dimensions",
				SlotKey:  p.SlotKey,
				Level:    lvl,
				Message:  fmt.Sprintf("Slot %s item has unverified dimensions; cannot pass size check", p.SlotKey),
			})
			continue
		}

		ow, oh, od := orientedDims(p.Item, p.Orientation)
		slotUsed := p.Facings*ow + max(0, p.Facings-1)*p.GapMM
		if slotUsed > sl.WidthMM {
			res.Issues = append(res.Issues, model.ValidationIssue{
				Severity: "error",
				Code:     "slot_width_overflow",
				SlotKey:  p.SlotKey,
				Level:    lvl,
				Message:  fmt.Sprintf("Slot %s facings width %dmm exceeds slot width %dmm", p.SlotKey, slotUsed, sl.WidthMM),
			})
		}
		if oh > sh.ClearHeightMM || oh > sl.HeightMM {
			res.Issues = append(res.Issues, model.ValidationIssue{
				Severity: "error",
				Code:     "height_overflow",
				SlotKey:  p.SlotKey,
				Level:    lvl,
				Message:  fmt.Sprintf("Slot %s item height %dmm exceeds shelf clear height %dmm", p.SlotKey, oh, min(sh.ClearHeightMM, sl.HeightMM)),
			})
		}
		if od > fixture.DepthMM {
			res.Issues = append(res.Issues, model.ValidationIssue{
				Severity: "error",
				Code:     "depth_overflow",
				SlotKey:  p.SlotKey,
				Level:    lvl,
				Message:  fmt.Sprintf("Slot %s item depth %dmm exceeds fixture depth %dmm", p.SlotKey, od, fixture.DepthMM),
			})
		}
	}

	// Shelf-level total width capacity & adjacent forbidden tag checks
	for _, sh := range fixture.Shelves {
		ps := byLevel[sh.Level]
		// Order by slot X coordinate
		sort.Slice(ps, func(i, j int) bool {
			return slotMap[ps[i].SlotKey].XMM < slotMap[ps[j].SlotKey].XMM
		})
		usedWidth := 0
		for idx, p := range ps {
			if p.Item != nil && p.Item.DimensionStatus == "verified" {
				ow, _, _ := orientedDims(p.Item, p.Orientation)
				usedWidth += p.Facings*ow + max(0, p.Facings-1)*p.GapMM
			}
			// Check adjacent forbidden tags
			if idx > 0 {
				prev := ps[idx-1]
				if hasForbiddenAdjacency(prev, p) || hasForbiddenAdjacency(p, prev) {
					res.Issues = append(res.Issues, model.ValidationIssue{
						Severity: "error",
						Code:     "forbidden_adjacency",
						SlotKey:  p.SlotKey,
						Level:    sh.Level,
						Message:  fmt.Sprintf("Adjacent slots %s and %s violate forbidden adjacency rule on shelf L%d", prev.SlotKey, p.SlotKey, sh.Level),
					})
				}
			}
		}
		overflow := usedWidth > sh.UsableWidthMM
		if overflow {
			res.Issues = append(res.Issues, model.ValidationIssue{
				Severity: "error",
				Code:     "shelf_width_overflow",
				Level:    sh.Level,
				Message:  fmt.Sprintf("Shelf L%d total facing width %dmm exceeds usable width %dmm", sh.Level, usedWidth, sh.UsableWidthMM),
			})
		}
		util := 0.0
		if sh.UsableWidthMM > 0 {
			util = math.Round(float64(usedWidth)*10000.0/float64(sh.UsableWidthMM)) / 100.0
		}
		res.ShelfSummary = append(res.ShelfSummary, model.ShelfUtilization{
			Level:         sh.Level,
			UsableWidthMM: sh.UsableWidthMM,
			UsedWidthMM:   usedWidth,
			ClearHeightMM: sh.ClearHeightMM,
			Utilization:   util,
			Overflow:      overflow,
		})
	}

	for _, iss := range res.Issues {
		if iss.Severity == "error" {
			res.BlockingCount++
		} else {
			res.WarningCount++
		}
	}
	res.Valid = res.BlockingCount == 0 && res.DimensionVerified
	return res
}

func hasForbiddenAdjacency(a, b model.PlanPlacement) bool {
	if b.Item == nil || len(a.ForbiddenAdjacentTags) == 0 {
		return false
	}
	for _, ftag := range a.ForbiddenAdjacentTags {
		for _, btag := range b.Item.Tags {
			if strings.EqualFold(strings.TrimSpace(ftag), strings.TrimSpace(btag)) {
				return true
			}
		}
	}
	return false
}

func (s *Service) ValidatePlanVersion(u *model.User, versionID string) (*model.PlanValidationResult, error) {
	pv, err := s.GetPlanVersion(u, versionID)
	if err != nil {
		return nil, err
	}
	dimInt := 0
	if pv.Validation.DimensionVerified {
		dimInt = 1
	}
	_, _ = s.db.Exec(`UPDATE plan_versions SET dimension_verified = ? WHERE id = ?`, dimInt, versionID)
	return pv.Validation, nil
}

func (s *Service) SubmitPlanVersion(u *model.User, versionID string, in VersionActionInput, reqID string) (*model.PlanVersion, error) {
	if !u.HasRole("admin") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Merchandiser or administrator role required")
	}
	pv, err := s.GetPlanVersion(u, versionID)
	if err != nil {
		return nil, err
	}
	if pv.Status != "draft" {
		return nil, errConflict("invalid_transition", "Only draft planograms can be submitted")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != pv.RowVersion {
		return nil, errConflict("version_conflict", "Planogram version changed concurrently")
	}
	if pv.Validation == nil || !pv.Validation.Valid || !pv.Validation.DimensionVerified {
		return nil, errUnprocessable("plan_validation_failed", "Planogram failed capacity or dimension verification and cannot be submitted")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	res, err := tx.Exec(
		`UPDATE plan_versions SET status = 'in_review', dimension_verified = 1, row_version = row_version + 1, updated_at = ?
		 WHERE id = ? AND status = 'draft' AND row_version = ?`,
		nowUTC(), versionID, pv.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Planogram state changed concurrently")
	}
	if err := s.recordAuditTx(tx, u, "plan_version", versionID, "submit_plan", map[string]string{"status": "draft"}, map[string]string{"status": "in_review"}, in.Note, reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetPlanVersion(u, versionID)
}

func (s *Service) ReviewPlanVersion(u *model.User, versionID string, in VersionActionInput, reqID string) (*model.PlanVersion, error) {
	if !u.HasRole("admin") && !u.HasRole("supervisor") {
		return nil, errForbidden("forbidden", "Supervisor or administrator role required to review planogram")
	}
	pv, err := s.GetPlanVersion(u, versionID)
	if err != nil {
		return nil, err
	}
	if pv.Status != "in_review" {
		return nil, errConflict("invalid_transition", "Only in_review planograms can be reviewed")
	}
	if pv.AuthorID == u.ID {
		return nil, errForbidden("self_review_forbidden", "Planogram author cannot review their own submission")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != pv.RowVersion {
		return nil, errConflict("version_conflict", "Planogram version changed concurrently")
	}
	nextStatus := ""
	switch strings.ToLower(strings.TrimSpace(in.Decision)) {
	case "approve":
		nextStatus = "approved"
	case "return":
		nextStatus = "draft"
	default:
		return nil, errBadRequest("invalid_decision", "decision must be approve or return")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	res, err := tx.Exec(
		`UPDATE plan_versions SET status = ?, reviewer_id = ?, reviewer_name = ?, review_note = ?, row_version = row_version + 1, updated_at = ?
		 WHERE id = ? AND status = 'in_review' AND row_version = ?`,
		nextStatus, u.ID, u.Nickname, strings.TrimSpace(in.Note), nowUTC(), versionID, pv.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Planogram state changed concurrently")
	}
	if err := s.recordAuditTx(tx, u, "plan_version", versionID, "review_plan_"+in.Decision, map[string]string{"status": "in_review"}, map[string]string{"status": nextStatus}, in.Note, reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetPlanVersion(u, versionID)
}

func (s *Service) PublishPlanVersion(u *model.User, versionID string, in VersionActionInput, reqID string) (*model.PlanVersion, error) {
	if !u.HasRole("admin") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Merchandiser or administrator role required to publish planogram")
	}
	pv, err := s.GetPlanVersion(u, versionID)
	if err != nil {
		return nil, err
	}
	if pv.Status != "approved" {
		return nil, errConflict("invalid_transition", "Only approved planograms can be published")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != pv.RowVersion {
		return nil, errConflict("version_conflict", "Planogram version changed concurrently")
	}
	if pv.Validation == nil || !pv.Validation.Valid || !pv.Validation.DimensionVerified {
		return nil, errUnprocessable("plan_validation_failed", "Planogram failed capacity or dimension check; publishing blocked")
	}

	ws, dom := wsDom(u)
	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Routine new version supersedes previous active version with the same code,
	// WITHOUT modifying any running visits (PL-02 invariant).
	_, err = tx.Exec(
		`UPDATE plan_versions SET status = 'superseded', row_version = row_version + 1, updated_at = ?
		 WHERE workspace_id = ? AND domain_id = ? AND code = ? AND status = 'active' AND id != ?`,
		now, ws, dom, pv.Code, versionID,
	)
	if err != nil {
		return nil, err
	}

	res, err := tx.Exec(
		`UPDATE plan_versions SET status = 'active', dimension_verified = 1, row_version = row_version + 1, updated_at = ?
		 WHERE id = ? AND status = 'approved' AND row_version = ?`,
		now, versionID, pv.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Planogram state changed concurrently")
	}
	if err := s.recordAuditTx(tx, u, "plan_version", versionID, "publish_plan", map[string]string{"status": "approved"}, map[string]string{"status": "active"}, in.Note, reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetPlanVersion(u, versionID)
}

func (s *Service) WithdrawPlanVersion(u *model.User, versionID string, in VersionActionInput, reqID string) (map[string]any, error) {
	if !u.HasRole("admin") {
		return nil, errForbidden("forbidden", "Headquarters administrator role required to emergency withdraw a planogram")
	}
	pv, err := s.GetPlanVersion(u, versionID)
	if err != nil {
		return nil, err
	}
	if pv.Status != "active" && pv.Status != "approved" {
		return nil, errConflict("invalid_transition", "Only active or approved planograms can be withdrawn")
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != pv.RowVersion {
		return nil, errConflict("version_conflict", "Planogram version changed concurrently")
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		reason = strings.TrimSpace(in.Note)
	}
	if reason == "" {
		return nil, errUnprocessable("reason_required", "Withdrawal reason is required")
	}

	ws, dom := wsDom(u)
	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(
		`UPDATE plan_versions SET status = 'withdrawn', withdraw_reason = ?, row_version = row_version + 1, updated_at = ?
		 WHERE id = ? AND row_version = ?`,
		reason, now, versionID, pv.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, errConflict("version_conflict", "Planogram state changed concurrently")
	}

	_, err = tx.Exec(
		`UPDATE plan_assignments SET status = 'withdrawn', row_version = row_version + 1, updated_at = ?
		 WHERE workspace_id = ? AND domain_id = ? AND version_id = ? AND status = 'active'`,
		now, ws, dom, versionID,
	)
	if err != nil {
		return nil, err
	}

	// Pause running visits while preserving drafts (PL-05)
	pauseRes, err := tx.Exec(
		`UPDATE visits SET status = 'paused', pause_reason = ?, row_version = row_version + 1, updated_at = ?
		 WHERE workspace_id = ? AND domain_id = ? AND plan_version_id = ? AND status IN ('assigned','in_progress')`,
		"Planogram withdrawn: "+reason, now, ws, dom, versionID,
	)
	if err != nil {
		return nil, err
	}
	pausedCount, _ := pauseRes.RowsAffected()

	if err := s.recordAuditTx(tx, u, "plan_version", versionID, "withdraw_plan", map[string]string{"status": pv.Status}, map[string]any{"status": "withdrawn", "paused_visits": pausedCount}, reason, reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	updated, err := s.GetPlanVersion(u, versionID)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"plan_version":  updated,
		"paused_visits": pausedCount,
	}, nil
}

func windowsOverlap(aFrom, aTo, bFrom, bTo string) bool {
	af, err1 := time.Parse(time.RFC3339, aFrom)
	at, err2 := time.Parse(time.RFC3339, aTo)
	bf, err3 := time.Parse(time.RFC3339, bFrom)
	bt, err4 := time.Parse(time.RFC3339, bTo)
	if err1 == nil && err2 == nil && err3 == nil && err4 == nil {
		return af.Before(bt) && bf.Before(at)
	}
	return aFrom < bTo && bFrom < aTo
}

func (s *Service) PreviewAssignments(u *model.User, in AssignStoresInput) (*model.AssignmentPreviewResult, error) {
	ws, dom := wsDom(u)
	pv, err := s.GetPlanVersion(u, strings.TrimSpace(in.PlanVersionID))
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.FromAt) == "" || strings.TrimSpace(in.ToAt) == "" || in.FromAt >= in.ToAt {
		return nil, errUnprocessable("invalid_window", "from_at must be earlier than to_at")
	}

	out := &model.AssignmentPreviewResult{
		CanAssign: true,
		Items:     make([]model.AssignmentPreviewItem, 0, len(in.Targets)),
	}
	if pv.Status != "active" && pv.Status != "approved" {
		out.CanAssign = false
	}

	for _, t := range in.Targets {
		item := model.AssignmentPreviewItem{
			StoreID:   t.StoreID,
			FixtureID: t.FixtureID,
			OK:        true,
		}
		var storeName, storeType, regionID string
		err := s.db.QueryRow(`SELECT name, store_type, region_id FROM stores WHERE id = ? AND workspace_id = ? AND domain_id = ?`, t.StoreID, ws, dom).Scan(&storeName, &storeType, &regionID)
		if err != nil || !u.CanAccessRegion(regionID) {
			item.OK = false
			item.Conflict = "Store not found or out of authorized region"
			out.ConflictCount++
			out.CanAssign = false
			out.Items = append(out.Items, item)
			continue
		}
		item.StoreName = storeName
		if storeType != pv.StoreType && strings.TrimSpace(t.ExceptionRef) == "" {
			item.Warning = fmt.Sprintf("Store type %s differs from plan store_type %s; consider exception_ref", storeType, pv.StoreType)
		}

		var fixCode string
		err = s.db.QueryRow(`SELECT code FROM fixtures WHERE id = ? AND store_id = ? AND workspace_id = ? AND domain_id = ?`, t.FixtureID, t.StoreID, ws, dom).Scan(&fixCode)
		if err != nil {
			item.OK = false
			item.Conflict = "Fixture not found on target store"
			out.ConflictCount++
			out.CanAssign = false
			out.Items = append(out.Items, item)
			continue
		}
		item.FixtureCode = fixCode

		// Check overlapping active assignments on the same store + fixture
		rows, qerr := s.db.Query(
			`SELECT a.id, a.from_at, a.to_at, p.code, p.version_no
			 FROM plan_assignments a
			 JOIN plan_versions p ON p.id = a.version_id
			 WHERE a.workspace_id = ? AND a.domain_id = ? AND a.store_id = ? AND a.fixture_id = ? AND a.status = 'active'`,
			ws, dom, t.StoreID, t.FixtureID,
		)
		if qerr != nil {
			return nil, qerr
		}
		for rows.Next() {
			var aid, af, at, pc string
			var pver int
			if rows.Scan(&aid, &af, &at, &pc, &pver) == nil {
				if windowsOverlap(af, at, in.FromAt, in.ToAt) {
					item.OK = false
					item.ConflictID = aid
					item.Conflict = fmt.Sprintf("Overlaps with active assignment %s v%d (%s ~ %s)", pc, pver, af, at)
					out.ConflictCount++
					out.CanAssign = false
					break
				}
			}
		}
		rows.Close()
		out.Items = append(out.Items, item)
	}
	return out, nil
}

func (s *Service) AssignPlanogramStores(u *model.User, in AssignStoresInput, reqID string) (map[string]any, error) {
	if !u.HasRole("admin") && !u.HasRole("merchandiser") && !u.HasRole("supervisor") {
		return nil, errForbidden("forbidden", "Authorized role required to assign planograms")
	}
	ws, dom := wsDom(u)
	pv, err := s.GetPlanVersion(u, strings.TrimSpace(in.PlanVersionID))
	if err != nil {
		return nil, err
	}
	if pv.Status != "active" {
		return nil, errConflict("plan_not_active", "Only active planogram versions can be assigned to stores")
	}
	if strings.TrimSpace(in.FromAt) == "" || strings.TrimSpace(in.ToAt) == "" || in.FromAt >= in.ToAt {
		return nil, errUnprocessable("invalid_window", "from_at must be earlier than to_at")
	}
	if len(in.Targets) == 0 {
		return nil, errUnprocessable("empty_targets", "At least one store-fixture target is required")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := nowUTC()
	createdAssignments := make([]model.PlanAssignment, 0, len(in.Targets))
	createdVisits := make([]string, 0)

	for _, t := range in.Targets {
		var storeCode, storeName, regionID string
		var managerID int64
		var managerName string
		err := tx.QueryRow(
			`SELECT code, name, region_id, manager_id, manager_name FROM stores WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
			t.StoreID, ws, dom,
		).Scan(&storeCode, &storeName, &regionID, &managerID, &managerName)
		if err != nil || !u.CanAccessRegion(regionID) {
			return nil, errNotFound("Target store not found or unauthorized")
		}
		var fixCode, fixName string
		err = tx.QueryRow(
			`SELECT code, name FROM fixtures WHERE id = ? AND store_id = ? AND workspace_id = ? AND domain_id = ?`,
			t.FixtureID, t.StoreID, ws, dom,
		).Scan(&fixCode, &fixName)
		if err != nil {
			return nil, errUnprocessable("invalid_fixture", "Fixture not found on store "+storeCode)
		}

		// Transactional overlap check (PL-02)
		rows, err := tx.Query(
			`SELECT id, from_at, to_at FROM plan_assignments
			 WHERE workspace_id = ? AND domain_id = ? AND store_id = ? AND fixture_id = ? AND status = 'active'`,
			ws, dom, t.StoreID, t.FixtureID,
		)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var eid, ef, et string
			if rows.Scan(&eid, &ef, &et) == nil {
				if windowsOverlap(ef, et, in.FromAt, in.ToAt) {
					rows.Close()
					return nil, errConflict("assignment_window_overlap", fmt.Sprintf("Store %s fixture %s already has an overlapping active assignment (%s ~ %s)", storeCode, fixCode, ef, et))
				}
			}
		}
		rows.Close()

		aid := newID("asg")
		_, err = tx.Exec(
			`INSERT INTO plan_assignments(id, workspace_id, domain_id, version_id, store_id, fixture_id, from_at, to_at, exception_ref, status, row_version, created_at, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
			aid, ws, dom, pv.ID, t.StoreID, t.FixtureID, in.FromAt, in.ToAt, strings.TrimSpace(t.ExceptionRef), now, now,
		)
		if err != nil {
			return nil, err
		}
		createdAssignments = append(createdAssignments, model.PlanAssignment{
			ID:            aid,
			VersionID:     pv.ID,
			PlanCode:      pv.Code,
			PlanName:      pv.Name,
			PlanVersionNo: pv.VersionNo,
			PlanStatus:    pv.Status,
			StoreID:       t.StoreID,
			StoreCode:     storeCode,
			StoreName:     storeName,
			RegionID:      regionID,
			FixtureID:     t.FixtureID,
			FixtureCode:   fixCode,
			FixtureName:   fixName,
			FromAt:        in.FromAt,
			ToAt:          in.ToAt,
			ExceptionRef:  strings.TrimSpace(t.ExceptionRef),
			Status:        "active",
			RowVersion:    1,
			CreatedAt:     now,
			UpdatedAt:     now,
		})

		if in.CreateVisits {
			execID := t.ExecutorID
			execName := strings.TrimSpace(t.ExecutorName)
			if execID <= 0 {
				execID = managerID
				execName = managerName
			}
			if execID <= 0 {
				execID = u.ID
				execName = u.Nickname
			}
			revID := t.ReviewerID
			revName := strings.TrimSpace(t.ReviewerName)
			if revID <= 0 {
				revID = u.ID
				revName = u.Nickname
			}
			dueAt := strings.TrimSpace(in.DueAt)
			if dueAt == "" {
				dueAt = time.Now().UTC().Add(72 * time.Hour).Format(time.RFC3339)
			}
			vid, err := s.createVisitInTx(tx, ws, dom, aid, pv.ID, t.StoreID, t.FixtureID, time.Now().UTC().Format("2006-01-02"), execID, execName, revID, revName, dueAt, pv.Placements)
			if err != nil {
				return nil, err
			}
			createdVisits = append(createdVisits, vid)
		}
	}

	if err := s.recordAuditTx(tx, u, "plan_version", pv.ID, "assign_stores", nil, map[string]any{"assignments": len(createdAssignments), "visits": len(createdVisits)}, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]any{
		"assignments": createdAssignments,
		"visit_ids":   createdVisits,
	}, nil
}

func (s *Service) ListAssignments(u *model.User, storeID string) ([]model.PlanAssignment, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT a.id, a.version_id, p.code, p.name, p.version_no, p.status, a.store_id, st.code, st.name, st.region_id, a.fixture_id, f.code, f.name, a.from_at, a.to_at, a.exception_ref, a.status, a.row_version, a.created_at, a.updated_at
		 FROM plan_assignments a
		 JOIN plan_versions p ON p.id = a.version_id
		 JOIN stores st ON st.id = a.store_id
		 JOIN fixtures f ON f.id = a.fixture_id
		 WHERE a.workspace_id = ? AND a.domain_id = ?
		 ORDER BY a.created_at DESC`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.PlanAssignment, 0)
	for rows.Next() {
		var a model.PlanAssignment
		if err := rows.Scan(&a.ID, &a.VersionID, &a.PlanCode, &a.PlanName, &a.PlanVersionNo, &a.PlanStatus, &a.StoreID, &a.StoreCode, &a.StoreName, &a.RegionID, &a.FixtureID, &a.FixtureCode, &a.FixtureName, &a.FromAt, &a.ToAt, &a.ExceptionRef, &a.Status, &a.RowVersion, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, err
		}
		if !u.CanAccessRegion(a.RegionID) {
			continue
		}
		if storeID != "" && a.StoreID != storeID {
			continue
		}
		out = append(out, a)
	}
	return out, nil
}
