package service

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/dootask/catalog/internal/config"
	"github.com/dootask/catalog/internal/model"
)

type Service struct {
	db  *sql.DB
	cfg *config.Config
	mu  sync.Mutex
}

func New(sqlDB *sql.DB, cfg *config.Config) *Service {
	return &Service{db: sqlDB, cfg: cfg}
}

func wsDom(u *model.User) (string, string) {
	if u == nil {
		return "default", "default"
	}
	ws := u.WorkspaceID
	if ws == "" {
		ws = "default"
	}
	dom := u.DomainID
	if dom == "" {
		dom = "default"
	}
	return ws, dom
}

// ---------- Categories ----------

func (s *Service) ListCategories(u *model.User) ([]model.Category, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT id, workspace_id, domain_id, code, name, name_en, parent_id, status, row_version, created_at, updated_at
		 FROM categories WHERE workspace_id = ? AND domain_id = ? ORDER BY parent_id ASC, code ASC`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Category{}
	for rows.Next() {
		var c model.Category
		if err := rows.Scan(&c.ID, &c.WorkspaceID, &c.DomainID, &c.Code, &c.Name, &c.NameEN, &c.ParentID, &c.Status, &c.RowVersion, &c.CreatedAt, &c.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

type CreateCategoryInput struct {
	Code     string `json:"code"`
	Name     string `json:"name"`
	NameEN   string `json:"name_en"`
	ParentID string `json:"parent_id"`
}

func (s *Service) CreateCategory(u *model.User, in CreateCategoryInput, reqID string) (*model.Category, error) {
	if !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Only catalog administrators can create categories")
	}
	ws, dom := wsDom(u)
	code := strings.TrimSpace(in.Code)
	name := strings.TrimSpace(in.Name)
	if code == "" || name == "" {
		return nil, NewFieldError(http.StatusBadRequest, "invalid_request", "Category code and name are required", map[string]string{
			"code": "required", "name": "required",
		})
	}
	parentID := strings.TrimSpace(in.ParentID)
	if parentID != "" {
		var exists int
		if err := s.db.QueryRow(`SELECT COUNT(1) FROM categories WHERE id = ? AND workspace_id = ? AND domain_id = ?`, parentID, ws, dom).Scan(&exists); err != nil || exists == 0 {
			return nil, NewError(http.StatusNotFound, "parent_not_found", "Parent category not found")
		}
	}
	now := nowUTC()
	c := &model.Category{
		ID:          newID("cat"),
		WorkspaceID: ws,
		DomainID:    dom,
		Code:        code,
		Name:        name,
		NameEN:      strings.TrimSpace(in.NameEN),
		ParentID:    parentID,
		Status:      "active",
		RowVersion:  1,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	_, err := s.db.Exec(
		`INSERT INTO categories(id, workspace_id, domain_id, code, name, name_en, parent_id, status, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
		c.ID, c.WorkspaceID, c.DomainID, c.Code, c.Name, c.NameEN, c.ParentID, c.Status, c.RowVersion, c.CreatedAt, c.UpdatedAt,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, NewError(http.StatusConflict, "duplicate_category_code", "Category code already exists")
		}
		return nil, err
	}
	s.recordAudit(s.db, ws, dom, "category", c.ID, "create", u, nil, c, "", "ui", reqID)
	return c, nil
}

func (s *Service) UpdateCategoryParent(u *model.User, catID, newParentID string, expectedVersion int, reqID string) (*model.Category, error) {
	if !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Admin required")
	}
	ws, dom := wsDom(u)
	if catID == newParentID {
		return nil, NewError(http.StatusUnprocessableEntity, "category_cycle", "Category cannot be its own parent")
	}
	// Cycle detection: walk ancestors of newParentID
	cur := strings.TrimSpace(newParentID)
	for cur != "" {
		if cur == catID {
			return nil, NewError(http.StatusUnprocessableEntity, "category_cycle", "Cycle detected in category hierarchy")
		}
		var nextParent string
		err := s.db.QueryRow(`SELECT parent_id FROM categories WHERE id = ? AND workspace_id = ? AND domain_id = ?`, cur, ws, dom).Scan(&nextParent)
		if err != nil {
			return nil, NewError(http.StatusNotFound, "parent_not_found", "Parent category not found")
		}
		cur = nextParent
	}
	now := nowUTC()
	res, err := s.db.Exec(
		`UPDATE categories SET parent_id = ?, row_version = row_version + 1, updated_at = ?
		 WHERE id = ? AND workspace_id = ? AND domain_id = ? AND (? = 0 OR row_version = ?)`,
		newParentID, now, catID, ws, dom, expectedVersion, expectedVersion,
	)
	if err != nil {
		return nil, err
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return nil, NewError(http.StatusConflict, "version_conflict", "Category not found or version mismatch")
	}
	var c model.Category
	_ = s.db.QueryRow(
		`SELECT id, workspace_id, domain_id, code, name, name_en, parent_id, status, row_version, created_at, updated_at FROM categories WHERE id = ?`, catID,
	).Scan(&c.ID, &c.WorkspaceID, &c.DomainID, &c.Code, &c.Name, &c.NameEN, &c.ParentID, &c.Status, &c.RowVersion, &c.CreatedAt, &c.UpdatedAt)
	s.recordAudit(s.db, ws, dom, "category", c.ID, "update_parent", u, nil, c, "", "ui", reqID)
	return &c, nil
}

// ---------- Attributes ----------

func (s *Service) ListAttributes(u *model.User) ([]model.AttributeDef, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT id, workspace_id, domain_id, code, name, name_en, type, unit, enum_json, scale, is_localizable, is_internal, constraint_version, status, row_version, created_at, updated_at
		 FROM attribute_defs WHERE workspace_id = ? AND domain_id = ? ORDER BY code ASC, constraint_version DESC`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.AttributeDef{}
	for rows.Next() {
		var a model.AttributeDef
		var enumJSON string
		var locInt, intInt int
		if err := rows.Scan(&a.ID, &a.WorkspaceID, &a.DomainID, &a.Code, &a.Name, &a.NameEN, &a.Type, &a.Unit, &enumJSON, &a.Scale, &locInt, &intInt, &a.ConstraintVersion, &a.Status, &a.RowVersion, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(enumJSON), &a.EnumOptions)
		if a.EnumOptions == nil {
			a.EnumOptions = []string{}
		}
		a.IsLocalizable = locInt == 1
		a.IsInternal = intInt == 1
		out = append(out, a)
	}
	return out, nil
}

type CreateAttributeInput struct {
	Code             string   `json:"code"`
	Name             string   `json:"name"`
	NameEN           string   `json:"name_en"`
	Type             string   `json:"type"`
	Unit             string   `json:"unit"`
	EnumOptions      []string `json:"enum_options"`
	Scale            int      `json:"scale"`
	IsLocalizable    bool     `json:"is_localizable"`
	IsInternal       bool     `json:"is_internal"`
	MigrationConfirm bool     `json:"migration_confirm"`
}

func (s *Service) CreateAttribute(u *model.User, in CreateAttributeInput, reqID string) (*model.AttributeDef, error) {
	if !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Only catalog administrators can create attribute definitions")
	}
	ws, dom := wsDom(u)
	code := strings.TrimSpace(in.Code)
	name := strings.TrimSpace(in.Name)
	attrType := strings.TrimSpace(in.Type)
	validTypes := []string{"text", "number", "decimal", "boolean", "date", "enum", "reference", "richtext"}
	if code == "" || name == "" || !slices.Contains(validTypes, attrType) {
		return nil, NewError(http.StatusBadRequest, "invalid_attribute", "Valid code, name, and type are required")
	}

	// Check existing definition version for type-change governance
	var maxVer int
	var prevType string
	_ = s.db.QueryRow(
		`SELECT COALESCE(MAX(constraint_version), 0) FROM attribute_defs WHERE workspace_id = ? AND domain_id = ? AND code = ?`,
		ws, dom, code,
	).Scan(&maxVer)
	if maxVer > 0 {
		_ = s.db.QueryRow(
			`SELECT type FROM attribute_defs WHERE workspace_id = ? AND domain_id = ? AND code = ? AND constraint_version = ?`,
			ws, dom, code, maxVer,
		).Scan(&prevType)
		if prevType != attrType && !in.MigrationConfirm {
			return nil, NewDetailsError(http.StatusUnprocessableEntity, "type_migration_required",
				fmt.Sprintf("Changing attribute %s from %s to %s requires creating constraint version %d with migration_confirm=true", code, prevType, attrType, maxVer+1),
				map[string]any{"previous_type": prevType, "requested_type": attrType, "next_version": maxVer + 1})
		}
	}

	enumOpts := in.EnumOptions
	if enumOpts == nil {
		enumOpts = []string{}
	}
	enumBytes, _ := json.Marshal(enumOpts)
	now := nowUTC()
	nextVer := maxVer + 1
	a := &model.AttributeDef{
		ID:                newID("attr"),
		WorkspaceID:       ws,
		DomainID:          dom,
		Code:              code,
		Name:              name,
		NameEN:            strings.TrimSpace(in.NameEN),
		Type:              attrType,
		Unit:              strings.TrimSpace(in.Unit),
		EnumOptions:       enumOpts,
		Scale:             in.Scale,
		IsLocalizable:     in.IsLocalizable,
		IsInternal:        in.IsInternal,
		ConstraintVersion: nextVer,
		Status:            "active",
		RowVersion:        1,
		CreatedAt:         now,
		UpdatedAt:         now,
	}
	locInt, intInt := 0, 0
	if a.IsLocalizable {
		locInt = 1
	}
	if a.IsInternal {
		intInt = 1
	}
	_, err := s.db.Exec(
		`INSERT INTO attribute_defs(id, workspace_id, domain_id, code, name, name_en, type, unit, enum_json, scale, is_localizable, is_internal, constraint_version, status, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		a.ID, ws, dom, a.Code, a.Name, a.NameEN, a.Type, a.Unit, string(enumBytes), a.Scale, locInt, intInt, a.ConstraintVersion, a.Status, a.RowVersion, now, now,
	)
	if err != nil {
		return nil, err
	}
	s.recordAudit(s.db, ws, dom, "attribute_def", a.ID, "create", u, nil, a, "", "ui", reqID)
	return a, nil
}

type CategoryAttrInput struct {
	AttributeID  string         `json:"attribute_id"`
	RequiredRule map[string]any `json:"required_rule"`
	AppliesTo    string         `json:"applies_to"`
	SortOrder    int            `json:"sort_order"`
}

func (s *Service) ListCategoryAttributes(u *model.User, categoryID string) ([]model.CategoryAttribute, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT ca.id, ca.category_id, ca.attribute_id, ad.code, ad.name, ad.name_en, ad.type, ad.unit, ca.required_rule, ca.applies_to, ca.sort_order
		 FROM category_attributes ca
		 JOIN attribute_defs ad ON ad.id = ca.attribute_id
		 WHERE ca.workspace_id = ? AND ca.domain_id = ? AND ca.category_id = ?
		 ORDER BY ca.sort_order ASC, ad.code ASC`,
		ws, dom, categoryID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.CategoryAttribute{}
	for rows.Next() {
		var item model.CategoryAttribute
		var ruleJSON string
		if err := rows.Scan(&item.ID, &item.CategoryID, &item.AttributeID, &item.AttrCode, &item.AttrName, &item.AttrNameEN, &item.AttrType, &item.Unit, &ruleJSON, &item.AppliesTo, &item.SortOrder); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(ruleJSON), &item.RequiredRule)
		if item.RequiredRule == nil {
			item.RequiredRule = map[string]any{}
		}
		out = append(out, item)
	}
	return out, nil
}

func (s *Service) ConfigureCategoryAttributes(u *model.User, categoryID string, items []CategoryAttrInput, reqID string) ([]model.CategoryAttribute, error) {
	if !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Admin role required to configure category attributes")
	}
	ws, dom := wsDom(u)
	var exists int
	if err := s.db.QueryRow(`SELECT COUNT(1) FROM categories WHERE id = ? AND workspace_id = ? AND domain_id = ?`, categoryID, ws, dom).Scan(&exists); err != nil || exists == 0 {
		return nil, NewError(http.StatusNotFound, "not_found", "Category not found")
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`DELETE FROM category_attributes WHERE category_id = ? AND workspace_id = ? AND domain_id = ?`, categoryID, ws, dom); err != nil {
		return nil, err
	}
	now := nowUTC()
	for idx, it := range items {
		applies := it.AppliesTo
		if applies == "" {
			applies = "both"
		}
		if applies != "spu" && applies != "sku" && applies != "both" {
			return nil, NewError(http.StatusBadRequest, "invalid_applies_to", "applies_to must be spu, sku, or both")
		}
		ruleBytes, _ := json.Marshal(it.RequiredRule)
		if len(ruleBytes) == 0 || string(ruleBytes) == "null" {
			ruleBytes = []byte("{}")
		}
		sortOrd := it.SortOrder
		if sortOrd == 0 {
			sortOrd = idx + 1
		}
		if _, err := tx.Exec(
			`INSERT INTO category_attributes(id, workspace_id, domain_id, category_id, attribute_id, required_rule, applies_to, sort_order, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?)`,
			newID("ca"), ws, dom, categoryID, it.AttributeID, string(ruleBytes), applies, sortOrd, now, now,
		); err != nil {
			return nil, err
		}
	}
	s.recordAudit(tx, ws, dom, "category_attributes", categoryID, "configure", u, nil, items, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.ListCategoryAttributes(u, categoryID)
}

// ---------- Products ----------

type ProductListFilter struct {
	CategoryID string
	Status     string
	Locale     string
	MissingOnly bool
	Query      string
	Limit      int
	Cursor     string
}

func (s *Service) ListProducts(u *model.User, f ProductListFilter) ([]model.Product, error) {
	ws, dom := wsDom(u)
	if f.Limit <= 0 || f.Limit > 100 {
		f.Limit = 50
	}
	args := []any{ws, dom}
	where := []string{"p.workspace_id = ?", "p.domain_id = ?"}
	if !u.CanViewUnpublished() {
		// Restricted viewers can only see products with a published revision
		where = append(where, "p.current_revision_id != ''")
	}
	if f.CategoryID != "" && f.CategoryID != "all" {
		where = append(where, "p.category_id = ?")
		args = append(args, f.CategoryID)
	}
	if f.Status != "" && f.Status != "all" {
		where = append(where, "p.status = ?")
		args = append(args, f.Status)
	}
	if strings.TrimSpace(f.Query) != "" {
		q := "%" + strings.ToLower(strings.TrimSpace(f.Query)) + "%"
		where = append(where, `(LOWER(p.code) LIKE ? OR LOWER(p.style_code) LIKE ? OR LOWER(p.title) LIKE ? OR LOWER(p.brand) LIKE ? OR EXISTS(SELECT 1 FROM skus sk WHERE sk.product_id = p.id AND (LOWER(sk.sku_code) LIKE ? OR LOWER(sk.barcode) LIKE ?)))`)
		args = append(args, q, q, q, q, q, q)
	}
	args = append(args, f.Limit)

	query := fmt.Sprintf(
		`SELECT p.id, p.workspace_id, p.domain_id, p.code, p.style_code, p.title, p.brand, p.category_id,
		        COALESCE(c.name,''), COALESCE(c.name_en,''),
		        p.owner_id, p.owner_name, p.status, p.current_revision_id, p.current_revision_no,
		        p.internal_cost_cents, p.procurement_note, p.spec_axes_json, p.row_version, p.created_by, p.created_at, p.updated_at
		 FROM products p
		 LEFT JOIN categories c ON c.id = p.category_id
		 WHERE %s
		 ORDER BY p.updated_at DESC, p.code ASC
		 LIMIT ?`, strings.Join(where, " AND "),
	)
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	var products []model.Product
	for rows.Next() {
		var p model.Product
		var axesJSON string
		if err := rows.Scan(
			&p.ID, &p.WorkspaceID, &p.DomainID, &p.Code, &p.StyleCode, &p.Title, &p.Brand, &p.CategoryID,
			&p.CategoryName, &p.CategoryNameEN,
			&p.OwnerID, &p.OwnerName, &p.Status, &p.CurrentRevisionID, &p.CurrentRevisionNo,
			&p.InternalCostCents, &p.ProcurementNote, &axesJSON, &p.RowVersion, &p.CreatedBy, &p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			rows.Close()
			return nil, err
		}
		_ = json.Unmarshal([]byte(axesJSON), &p.SpecAxes)
		if p.SpecAxes == nil {
			p.SpecAxes = []model.SpecAxis{}
		}
		if !u.CanViewUnpublished() || u.IsAI {
			p.InternalCostCents = 0
			p.ProcurementNote = ""
		}
		products = append(products, p)
	}
	rows.Close()

	// Enrich metrics
	out := make([]model.Product, 0, len(products))
	for i := range products {
		p := &products[i]
		_ = s.db.QueryRow(`SELECT COUNT(1), COALESCE(SUM(CASE WHEN status='active' THEN 1 ELSE 0 END), 0) FROM skus WHERE product_id = ?`, p.ID).Scan(&p.SKUCount, &p.ActiveSKUCount)
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM product_media WHERE product_id = ?`, p.ID).Scan(&p.MediaCount)
		_ = s.db.QueryRow(`SELECT status FROM product_revisions WHERE product_id = ? ORDER BY revision_no DESC LIMIT 1`, p.ID).Scan(&p.LatestRevisionStatus)

		// Compute worst-case completeness across published channel rules
		rules, _ := s.listPublishedChannelRulesInternal(ws, dom)
		minComp := 10000
		totalMissing := 0
		licIssues := 0
		now := time.Now().UTC()
		mRows, _ := s.db.Query(`SELECT license_status, license_expires_at FROM product_media WHERE product_id = ?`, p.ID)
		if mRows != nil {
			for mRows.Next() {
				var ls, le string
				if err := mRows.Scan(&ls, &le); err == nil {
					if !isLicenseActive(ls, le, now) {
						licIssues++
					}
				}
			}
			mRows.Close()
		}
		p.LicenseIssues = licIssues
		if len(rules) > 0 {
			for _, rv := range rules {
				vr, err := s.evaluateValidationInternal(ws, dom, p.ID, "", &rv, nil)
				if err == nil && vr != nil {
					if vr.CompletenessScaled < minComp {
						minComp = vr.CompletenessScaled
					}
					if vr.BlockingCount > totalMissing {
						totalMissing = vr.BlockingCount
					}
				}
			}
		} else {
			minComp = 10000
		}
		p.CompletenessScaled = minComp
		p.CompletenessPct = float64(minComp) / 100.0
		p.MissingCount = totalMissing
		p.AllowedActions = s.computeProductAllowedActions(u, p)

		if f.MissingOnly && p.MissingCount == 0 && p.LicenseIssues == 0 {
			continue
		}
		if f.Locale != "" && f.Locale != "all" {
			var hasLoc int
			_ = s.db.QueryRow(`SELECT COUNT(1) FROM product_locales WHERE product_id = ? AND locale = ? AND title != ''`, p.ID, f.Locale).Scan(&hasLoc)
			if hasLoc == 0 {
				continue
			}
		}
		out = append(out, *p)
	}
	return out, nil
}

func (s *Service) computeProductAllowedActions(u *model.User, p *model.Product) []string {
	actions := []string{"view"}
	if u == nil || u.IsAI {
		if u != nil && u.IsAI {
			actions = append(actions, "validate", "preview_variants", "preview_export")
		}
		return actions
	}
	if p.Status != "archived" && (u.HasRole("editor") || u.HasRole("admin")) {
		actions = append(actions, "edit_draft", "manage_variants", "manage_media", "submit_revision")
	}
	if p.Status != "archived" && (u.HasRole("translator") || u.HasRole("editor") || u.HasRole("admin")) {
		actions = append(actions, "edit_locale")
	}
	if u.HasRole("reviewer") || u.HasRole("admin") {
		actions = append(actions, "review_revision")
	}
	if u.HasRole("exporter") || u.HasRole("admin") {
		actions = append(actions, "export_channel", "create_share")
	}
	if p.Status != "archived" && u.HasRole("admin") {
		actions = append(actions, "archive")
	}
	return actions
}

type CreateProductInput struct {
	Code              string           `json:"code"`
	StyleCode         string           `json:"style_code"`
	Title             string           `json:"title"`
	Brand             string           `json:"brand"`
	CategoryID        string           `json:"category_id"`
	OwnerID           int64            `json:"owner_id"`
	OwnerName         string           `json:"owner_name"`
	InternalCostCents int64            `json:"internal_cost_cents"`
	ProcurementNote   string           `json:"procurement_note"`
	SpecAxes          []model.SpecAxis `json:"spec_axes"`
}

func (s *Service) CreateProductDraft(u *model.User, in CreateProductInput, reqID string) (*model.Product, error) {
	if !u.HasRole("editor") && !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Editor role required to create products")
	}
	ws, dom := wsDom(u)
	code := strings.TrimSpace(in.Code)
	title := strings.TrimSpace(in.Title)
	catID := strings.TrimSpace(in.CategoryID)
	if code == "" || title == "" || catID == "" {
		return nil, NewFieldError(http.StatusBadRequest, "invalid_request", "code, title, and category_id are required", map[string]string{
			"code": "required", "title": "required", "category_id": "required",
		})
	}
	var catExists int
	if err := s.db.QueryRow(`SELECT COUNT(1) FROM categories WHERE id = ? AND workspace_id = ? AND domain_id = ?`, catID, ws, dom).Scan(&catExists); err != nil || catExists == 0 {
		return nil, NewError(http.StatusNotFound, "category_not_found", "Category not found")
	}
	ownerID := in.OwnerID
	ownerName := strings.TrimSpace(in.OwnerName)
	if ownerID <= 0 {
		ownerID = u.ID
		ownerName = u.Nickname
	}
	if in.SpecAxes == nil {
		in.SpecAxes = []model.SpecAxis{}
	}
	axesBytes, _ := json.Marshal(in.SpecAxes)
	now := nowUTC()
	p := &model.Product{
		ID:                newID("prd"),
		WorkspaceID:       ws,
		DomainID:          dom,
		Code:              code,
		StyleCode:         strings.TrimSpace(in.StyleCode), // preserves leading zeros!
		Title:             title,
		Brand:             strings.TrimSpace(in.Brand),
		CategoryID:        catID,
		OwnerID:           ownerID,
		OwnerName:         ownerName,
		Status:            "active",
		InternalCostCents: in.InternalCostCents,
		ProcurementNote:   strings.TrimSpace(in.ProcurementNote),
		SpecAxes:          in.SpecAxes,
		RowVersion:        1,
		CreatedBy:         u.ID,
		CreatedAt:         now,
		UpdatedAt:         now,
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO products(id, workspace_id, domain_id, code, style_code, title, brand, category_id, owner_id, owner_name, status, current_revision_id, current_revision_no, internal_cost_cents, procurement_note, spec_axes_json, row_version, created_by, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		p.ID, ws, dom, p.Code, p.StyleCode, p.Title, p.Brand, p.CategoryID, p.OwnerID, p.OwnerName, p.Status, "", 0, p.InternalCostCents, p.ProcurementNote, string(axesBytes), 1, u.ID, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, NewError(http.StatusConflict, "duplicate_product_code", "Product code already exists")
		}
		return nil, err
	}
	// Seed default baseline locale entry
	baseLocale := s.cfg.DefaultLocale
	if baseLocale == "" {
		baseLocale = "zh-CN"
	}
	_, _ = tx.Exec(
		`INSERT INTO product_locales(id, workspace_id, domain_id, product_id, locale, title, subtitle, description_html, description_text, translation_status, source_revision, updated_by, updated_by_name, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		newID("ploc"), ws, dom, p.ID, baseLocale, p.Title, "", "", "", "draft", 0, u.ID, u.Nickname, 1, now, now,
	)
	s.recordAudit(tx, ws, dom, "product", p.ID, "create_draft", u, nil, p, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	p.AllowedActions = s.computeProductAllowedActions(u, p)
	return p, nil
}

type UpdateProductInput struct {
	ExpectedVersion   int              `json:"expected_version"`
	Title             *string          `json:"title"`
	StyleCode         *string          `json:"style_code"`
	Brand             *string          `json:"brand"`
	CategoryID        *string          `json:"category_id"`
	OwnerID           *int64           `json:"owner_id"`
	OwnerName         *string          `json:"owner_name"`
	InternalCostCents *int64           `json:"internal_cost_cents"`
	ProcurementNote   *string          `json:"procurement_note"`
	SpecAxes          []model.SpecAxis `json:"spec_axes"`
	Values            []struct {
		AttributeID string `json:"attribute_id"`
		AttrCode    string `json:"attr_code"`
		Locale      string `json:"locale"`
		Value       any    `json:"value"`
		SKUID       string `json:"sku_id"`
	} `json:"values"`
}

func (s *Service) UpdateProductDraft(u *model.User, productID string, in UpdateProductInput, reqID string) (*model.ProductDetail, error) {
	if !u.HasRole("editor") && !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Editor role required to update product drafts")
	}
	ws, dom := wsDom(u)
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var cur model.Product
	var axesJSON string
	err = tx.QueryRow(
		`SELECT id, code, style_code, title, brand, category_id, owner_id, owner_name, status, internal_cost_cents, procurement_note, spec_axes_json, row_version
		 FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		productID, ws, dom,
	).Scan(&cur.ID, &cur.Code, &cur.StyleCode, &cur.Title, &cur.Brand, &cur.CategoryID, &cur.OwnerID, &cur.OwnerName, &cur.Status, &cur.InternalCostCents, &cur.ProcurementNote, &axesJSON, &cur.RowVersion)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "not_found", "Product not found")
	}
	if err != nil {
		return nil, err
	}
	if cur.Status == "archived" {
		return nil, NewError(http.StatusConflict, "product_archived", "Archived products cannot be edited")
	}
	if in.ExpectedVersion > 0 && cur.RowVersion != in.ExpectedVersion {
		return nil, NewError(http.StatusConflict, "version_conflict", fmt.Sprintf("Expected version %d but current version is %d", in.ExpectedVersion, cur.RowVersion))
	}

	nextTitle := cur.Title
	if in.Title != nil && strings.TrimSpace(*in.Title) != "" {
		nextTitle = strings.TrimSpace(*in.Title)
	}
	nextStyle := cur.StyleCode
	if in.StyleCode != nil {
		nextStyle = strings.TrimSpace(*in.StyleCode)
	}
	nextBrand := cur.Brand
	if in.Brand != nil {
		nextBrand = strings.TrimSpace(*in.Brand)
	}
	nextCat := cur.CategoryID
	if in.CategoryID != nil && strings.TrimSpace(*in.CategoryID) != "" {
		nextCat = strings.TrimSpace(*in.CategoryID)
	}
	nextOwnerID := cur.OwnerID
	nextOwnerName := cur.OwnerName
	if in.OwnerID != nil && *in.OwnerID > 0 {
		nextOwnerID = *in.OwnerID
	}
	if in.OwnerName != nil && strings.TrimSpace(*in.OwnerName) != "" {
		nextOwnerName = strings.TrimSpace(*in.OwnerName)
	}
	nextCost := cur.InternalCostCents
	if in.InternalCostCents != nil && !u.IsAI {
		nextCost = *in.InternalCostCents
	}
	nextNote := cur.ProcurementNote
	if in.ProcurementNote != nil && !u.IsAI {
		nextNote = strings.TrimSpace(*in.ProcurementNote)
	}
	nextAxesJSON := axesJSON
	if in.SpecAxes != nil {
		b, _ := json.Marshal(in.SpecAxes)
		nextAxesJSON = string(b)
	}
	now := nowUTC()
	res, err := tx.Exec(
		`UPDATE products SET title=?, style_code=?, brand=?, category_id=?, owner_id=?, owner_name=?, internal_cost_cents=?, procurement_note=?, spec_axes_json=?, row_version=row_version+1, updated_at=?
		 WHERE id=? AND workspace_id=? AND domain_id=? AND row_version=?`,
		nextTitle, nextStyle, nextBrand, nextCat, nextOwnerID, nextOwnerName, nextCost, nextNote, nextAxesJSON, now, productID, ws, dom, cur.RowVersion,
	)
	if err != nil {
		return nil, err
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		return nil, NewError(http.StatusConflict, "version_conflict", "Concurrent modification detected")
	}

	// Upsert attribute values if supplied
	if len(in.Values) > 0 {
		attrDefs, err := s.loadAttrDefMap(tx, ws, dom)
		if err != nil {
			return nil, err
		}
		for _, v := range in.Values {
			def, ok := attrDefs[v.AttributeID]
			if !ok && v.AttrCode != "" {
				def, ok = attrDefs["code:"+v.AttrCode]
			}
			if !ok {
				return nil, NewError(http.StatusBadRequest, "attribute_not_found", "Unknown attribute: "+v.AttributeID+v.AttrCode)
			}
			validated, err := validateAttributeValue(def, v.Value)
			if err != nil {
				return nil, NewError(http.StatusUnprocessableEntity, "invalid_attribute_value", err.Error())
			}
			valBytes, _ := json.Marshal(validated)
			loc := strings.TrimSpace(v.Locale)
			if loc == "" {
				loc = "zh-CN"
			}
			if strings.TrimSpace(v.SKUID) != "" {
				_, err = tx.Exec(
					`INSERT INTO sku_values(id, workspace_id, domain_id, sku_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at)
					 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
					 ON CONFLICT(sku_id, attribute_id, locale) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
					newID("skv"), ws, dom, v.SKUID, def.ID, loc, string(valBytes), "draft", cur.RowVersion+1, u.ID, now, now,
				)
			} else {
				_, err = tx.Exec(
					`INSERT INTO product_values(id, workspace_id, domain_id, product_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at)
					 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
					 ON CONFLICT(product_id, attribute_id, locale) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
					newID("pv"), ws, dom, productID, def.ID, loc, string(valBytes), "draft", cur.RowVersion+1, u.ID, now, now,
				)
			}
			if err != nil {
				return nil, err
			}
		}
	}

	s.recordAudit(tx, ws, dom, "product", productID, "update_draft", u, cur, in, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetProductDetail(u, productID, "")
}

func (s *Service) loadAttrDefMap(q interface {
	Query(query string, args ...any) (*sql.Rows, error)
}, ws, dom string) (map[string]model.AttributeDef, error) {
	rows, err := q.Query(
		`SELECT id, code, name, name_en, type, unit, enum_json, scale, is_localizable, is_internal, constraint_version
		 FROM attribute_defs WHERE workspace_id = ? AND domain_id = ? ORDER BY constraint_version ASC`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	m := make(map[string]model.AttributeDef)
	for rows.Next() {
		var a model.AttributeDef
		var ej string
		var li, ii int
		if err := rows.Scan(&a.ID, &a.Code, &a.Name, &a.NameEN, &a.Type, &a.Unit, &ej, &a.Scale, &li, &ii, &a.ConstraintVersion); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(ej), &a.EnumOptions)
		a.IsLocalizable = li == 1
		a.IsInternal = ii == 1
		m[a.ID] = a
		m["code:"+a.Code] = a // latest constraint_version wins
	}
	return m, nil
}

func (s *Service) GetProductDetail(u *model.User, productID string, previewLocale string) (*model.ProductDetail, error) {
	ws, dom := wsDom(u)
	var p model.Product
	var axesJSON string
	err := s.db.QueryRow(
		`SELECT p.id, p.workspace_id, p.domain_id, p.code, p.style_code, p.title, p.brand, p.category_id,
		        COALESCE(c.name,''), COALESCE(c.name_en,''),
		        p.owner_id, p.owner_name, p.status, p.current_revision_id, p.current_revision_no,
		        p.internal_cost_cents, p.procurement_note, p.spec_axes_json, p.row_version, p.created_by, p.created_at, p.updated_at
		 FROM products p
		 LEFT JOIN categories c ON c.id = p.category_id
		 WHERE p.id = ? AND p.workspace_id = ? AND p.domain_id = ?`,
		productID, ws, dom,
	).Scan(
		&p.ID, &p.WorkspaceID, &p.DomainID, &p.Code, &p.StyleCode, &p.Title, &p.Brand, &p.CategoryID,
		&p.CategoryName, &p.CategoryNameEN,
		&p.OwnerID, &p.OwnerName, &p.Status, &p.CurrentRevisionID, &p.CurrentRevisionNo,
		&p.InternalCostCents, &p.ProcurementNote, &axesJSON, &p.RowVersion, &p.CreatedBy, &p.CreatedAt, &p.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "not_found", "Product not found")
	}
	if err != nil {
		return nil, err
	}
	// Unauthorized viewer cannot probe unpublished product (neutral 404)
	if !u.CanViewUnpublished() && p.CurrentRevisionID == "" {
		return nil, NewError(http.StatusNotFound, "not_found", "Product not found")
	}
	_ = json.Unmarshal([]byte(axesJSON), &p.SpecAxes)
	if p.SpecAxes == nil {
		p.SpecAxes = []model.SpecAxis{}
	}
	if !u.CanViewUnpublished() || u.IsAI {
		p.InternalCostCents = 0
		p.ProcurementNote = ""
	}

	// Load SKUs
	skus, err := s.loadSKUsInternal(ws, dom, p.ID)
	if err != nil {
		return nil, err
	}
	// Load SPU values
	values, err := s.loadProductValuesInternal(ws, dom, p.ID, previewLocale)
	if err != nil {
		return nil, err
	}
	// Load SKU values with optional honest fallback preview
	for i := range skus {
		sv, _ := s.loadSKUValuesInternal(ws, dom, skus[i].ID, previewLocale)
		skus[i].Values = sv
	}
	// Load locales
	locales, err := s.loadProductLocalesInternal(ws, dom, p.ID, previewLocale)
	if err != nil {
		return nil, err
	}
	// Load media
	media, err := s.loadProductMediaInternal(ws, dom, p.ID)
	if err != nil {
		return nil, err
	}
	// Attach primary media to SKUs
	skuCodeMap := map[string]string{}
	for i := range skus {
		skuCodeMap[skus[i].ID] = skus[i].SKUCode
	}
	for i := range media {
		if media[i].SKUID != "" {
			media[i].SKUCode = skuCodeMap[media[i].SKUID]
			if media[i].Usage == "primary" {
				for j := range skus {
					if skus[j].ID == media[i].SKUID && skus[j].PrimaryMedia == nil {
						mCopy := media[i]
						skus[j].PrimaryMedia = &mCopy
					}
				}
			}
		}
	}

	// Load revisions
	revs, _ := s.ListProductRevisions(u, p.ID)
	// Evaluate current validations across published channel rules
	rules, _ := s.listPublishedChannelRulesInternal(ws, dom)
	vals := make([]model.ValidationResult, 0, len(rules))
	minComp := 10000
	maxMissing := 0
	for _, rv := range rules {
		if vr, err := s.evaluateValidationInternal(ws, dom, p.ID, "", &rv, nil); err == nil && vr != nil {
			vals = append(vals, *vr)
			if vr.CompletenessScaled < minComp {
				minComp = vr.CompletenessScaled
			}
			if vr.BlockingCount > maxMissing {
				maxMissing = vr.BlockingCount
			}
		}
	}
	if len(rules) == 0 {
		minComp = 10000
	}
	p.SKUCount = len(skus)
	for _, sk := range skus {
		if sk.Status == "active" {
			p.ActiveSKUCount++
		}
	}
	p.MediaCount = len(media)
	p.CompletenessScaled = minComp
	p.CompletenessPct = float64(minComp) / 100.0
	p.MissingCount = maxMissing
	if len(revs) > 0 {
		p.LatestRevisionStatus = revs[0].Status
	}
	p.AllowedActions = s.computeProductAllowedActions(u, &p)

	shares, _ := s.ListProductShares(u, p.ID)
	tasks, _ := s.ListTaskLinks(u, "product", p.ID)

	return &model.ProductDetail{
		Product:     p,
		SKUs:        skus,
		Values:      values,
		Locales:     locales,
		Media:       media,
		Revisions:   revs,
		Validations: vals,
		Shares:      shares,
		TaskLinks:   tasks,
	}, nil
}

func (s *Service) loadSKUsInternal(ws, dom, productID string) ([]model.SKU, error) {
	rows, err := s.db.Query(
		`SELECT id, product_id, sku_code, variant_key, variant_attrs_json, barcode, status, ref_price_cents, currency, row_version, created_at, updated_at
		 FROM skus WHERE workspace_id = ? AND domain_id = ? AND product_id = ? ORDER BY sku_code ASC`,
		ws, dom, productID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.SKU{}
	for rows.Next() {
		var sk model.SKU
		var vaJSON string
		if err := rows.Scan(&sk.ID, &sk.ProductID, &sk.SKUCode, &sk.VariantKey, &vaJSON, &sk.Barcode, &sk.Status, &sk.RefPriceCents, &sk.Currency, &sk.RowVersion, &sk.CreatedAt, &sk.UpdatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(vaJSON), &sk.VariantAttrs)
		if sk.VariantAttrs == nil {
			sk.VariantAttrs = map[string]string{}
		}
		out = append(out, sk)
	}
	return out, nil
}

func (s *Service) loadProductValuesInternal(ws, dom, productID, previewLocale string) ([]model.AttributeValue, error) {
	rows, err := s.db.Query(
		`SELECT pv.id, pv.attribute_id, ad.code, ad.name, ad.type, pv.locale, pv.value_json, pv.translation_status, pv.source_version
		 FROM product_values pv
		 JOIN attribute_defs ad ON ad.id = pv.attribute_id
		 WHERE pv.workspace_id = ? AND pv.domain_id = ? AND pv.product_id = ?
		 ORDER BY ad.code ASC, pv.locale ASC`,
		ws, dom, productID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	raw := []model.AttributeValue{}
	for rows.Next() {
		var av model.AttributeValue
		var vj string
		if err := rows.Scan(&av.ID, &av.AttributeID, &av.AttrCode, &av.AttrName, &av.AttrType, &av.Locale, &vj, &av.TranslationStatus, &av.SourceVersion); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(vj), &av.Value)
		raw = append(raw, av)
	}
	if previewLocale != "" && previewLocale != "zh-CN" {
		hasTarget := map[string]bool{}
		for _, av := range raw {
			if av.Locale == previewLocale && valueNonEmpty(av.Value) {
				hasTarget[av.AttrCode] = true
			}
		}
		for _, av := range raw {
			if av.Locale == "zh-CN" && !hasTarget[av.AttrCode] && valueNonEmpty(av.Value) {
				fb := av
				fb.Locale = previewLocale
				fb.IsFallback = true
				fb.FallbackLocale = "zh-CN"
				raw = append(raw, fb)
			}
		}
	}
	return raw, nil
}

func (s *Service) loadSKUValuesInternal(ws, dom, skuID, previewLocale string) ([]model.AttributeValue, error) {
	rows, err := s.db.Query(
		`SELECT sv.id, sv.attribute_id, ad.code, ad.name, ad.type, sv.locale, sv.value_json, sv.translation_status, sv.source_version
		 FROM sku_values sv
		 JOIN attribute_defs ad ON ad.id = sv.attribute_id
		 WHERE sv.workspace_id = ? AND sv.domain_id = ? AND sv.sku_id = ?
		 ORDER BY ad.code ASC, sv.locale ASC`,
		ws, dom, skuID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	raw := []model.AttributeValue{}
	for rows.Next() {
		var av model.AttributeValue
		var vj string
		if err := rows.Scan(&av.ID, &av.AttributeID, &av.AttrCode, &av.AttrName, &av.AttrType, &av.Locale, &vj, &av.TranslationStatus, &av.SourceVersion); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(vj), &av.Value)
		raw = append(raw, av)
	}
	// Honest fallback for previewLocale without modifying stored values or completeness
	if previewLocale != "" && previewLocale != "zh-CN" {
		hasTarget := map[string]bool{}
		for _, av := range raw {
			if av.Locale == previewLocale && valueNonEmpty(av.Value) {
				hasTarget[av.AttrCode] = true
			}
		}
		for _, av := range raw {
			if av.Locale == "zh-CN" && !hasTarget[av.AttrCode] && valueNonEmpty(av.Value) {
				fb := av
				fb.Locale = previewLocale
				fb.IsFallback = true
				fb.FallbackLocale = "zh-CN"
				raw = append(raw, fb)
			}
		}
	}
	return raw, nil
}

func (s *Service) loadProductLocalesInternal(ws, dom, productID, previewLocale string) ([]model.ProductLocale, error) {
	rows, err := s.db.Query(
		`SELECT id, product_id, locale, title, subtitle, description_html, description_text, translation_status, source_revision, updated_by, updated_by_name, row_version, updated_at
		 FROM product_locales WHERE workspace_id = ? AND domain_id = ? AND product_id = ? ORDER BY locale ASC`,
		ws, dom, productID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.ProductLocale{}
	var zhBase *model.ProductLocale
	hasPreview := false
	for rows.Next() {
		var pl model.ProductLocale
		if err := rows.Scan(&pl.ID, &pl.ProductID, &pl.Locale, &pl.Title, &pl.Subtitle, &pl.DescriptionHTML, &pl.DescriptionText, &pl.TranslationStatus, &pl.SourceRevision, &pl.UpdatedBy, &pl.UpdatedByName, &pl.RowVersion, &pl.UpdatedAt); err != nil {
			return nil, err
		}
		if pl.Locale == "zh-CN" {
			cp := pl
			zhBase = &cp
		}
		if previewLocale != "" && pl.Locale == previewLocale && strings.TrimSpace(pl.Title) != "" {
			hasPreview = true
		}
		out = append(out, pl)
	}
	if previewLocale != "" && !hasPreview && zhBase != nil {
		fb := *zhBase
		fb.Locale = previewLocale
		fb.IsFallback = true
		fb.FallbackLocale = "zh-CN"
		out = append(out, fb)
	}
	return out, nil
}

func (s *Service) loadProductMediaInternal(ws, dom, productID string) ([]model.ProductMedia, error) {
	rows, err := s.db.Query(
		`SELECT id, product_id, sku_id, file_id, external_asset_ref, asset_version, usage, locale, position, alt_text, license_status, license_expires_at, license_holder, width, height, sha256, created_at, updated_at
		 FROM product_media WHERE workspace_id = ? AND domain_id = ? AND product_id = ? ORDER BY position ASC, created_at ASC`,
		ws, dom, productID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.ProductMedia{}
	for rows.Next() {
		var pm model.ProductMedia
		if err := rows.Scan(&pm.ID, &pm.ProductID, &pm.SKUID, &pm.FileID, &pm.ExternalAssetRef, &pm.AssetVersion, &pm.Usage, &pm.Locale, &pm.Position, &pm.AltText, &pm.LicenseStatus, &pm.LicenseExpiresAt, &pm.LicenseHolder, &pm.Width, &pm.Height, &pm.SHA256, &pm.CreatedAt, &pm.UpdatedAt); err != nil {
			return nil, err
		}
		if pm.FileID != "" {
			pm.DownloadURL = "/apps/catalog/api/files/" + pm.FileID + "/download"
		}
		out = append(out, pm)
	}
	return out, nil
}

// ---------- Variants (Cartesian preview & atomic commit) ----------

type VariantSpecInput struct {
	Axes        []model.SpecAxis  `json:"axes"`
	SKUCodeBase string            `json:"sku_code_base"`
	ExcludeKeys []string          `json:"exclude_keys"`
	Overrides   map[string]struct {
		SKUCode       string `json:"sku_code"`
		Barcode       string `json:"barcode"`
		RefPriceCents int64  `json:"ref_price_cents"`
	} `json:"overrides"`
}

func cartesianAxes(axes []model.SpecAxis) []map[string]string {
	if len(axes) == 0 {
		return nil
	}
	combos := []map[string]string{{}}
	for _, axis := range axes {
		if len(axis.Values) == 0 {
			continue
		}
		var next []map[string]string
		for _, base := range combos {
			for _, val := range axis.Values {
				v := strings.TrimSpace(val)
				if v == "" {
					continue
				}
				cp := make(map[string]string, len(base)+1)
				for k, bv := range base {
					cp[k] = bv
				}
				cp[axis.Code] = v
				next = append(next, cp)
			}
		}
		combos = next
	}
	return combos
}

func suggestSKUCode(base string, attrs map[string]string) string {
	if base == "" {
		base = "SKU"
	}
	keys := make([]string, 0, len(attrs))
	for k := range attrs {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := []string{strings.ToUpper(base)}
	for _, k := range keys {
		v := strings.TrimSpace(attrs[k])
		switch v {
		case "砂白", "Sand White":
			v = "W"
		case "松绿", "Pine Green":
			v = "G"
		case "曜黑", "Obsidian Black":
			v = "B"
		default:
			v = strings.ToUpper(strings.ReplaceAll(strings.TrimSuffix(v, "ml"), " ", ""))
		}
		parts = append(parts, v)
	}
	return strings.Join(parts, "-")
}

func (s *Service) PreviewProductVariants(u *model.User, productID string, in VariantSpecInput) (*model.VariantPreviewResponse, error) {
	ws, dom := wsDom(u)
	var prodCode string
	err := s.db.QueryRow(`SELECT code FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`, productID, ws, dom).Scan(&prodCode)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "not_found", "Product not found")
	}
	if err != nil {
		return nil, err
	}
	existingSKUs, err := s.loadSKUsInternal(ws, dom, productID)
	if err != nil {
		return nil, err
	}
	existingByKey := map[string]model.SKU{}
	for _, sk := range existingSKUs {
		existingByKey[sk.VariantKey] = sk
	}
	excludeSet := map[string]bool{}
	for _, ek := range in.ExcludeKeys {
		excludeSet[strings.TrimSpace(ek)] = true
	}

	combos := cartesianAxes(in.Axes)
	resp := &model.VariantPreviewResponse{
		ProductID:   productID,
		TotalCombos: len(combos),
		Items:       make([]model.VariantPreviewItem, 0, len(combos)),
	}
	base := strings.TrimSpace(in.SKUCodeBase)
	if base == "" {
		base = strings.TrimPrefix(prodCode, "SPU-")
	}
	seenBarcodes := map[string]bool{}
	seenCodes := map[string]bool{}

	for _, attrs := range combos {
		vk := canonicalVariantKey(attrs)
		if ex, ok := existingByKey[vk]; ok {
			// Extending variants NEVER modifies existing SKU codes
			resp.ExistingCount++
			resp.Items = append(resp.Items, model.VariantPreviewItem{
				SKUCode:      ex.SKUCode,
				VariantKey:   vk,
				VariantAttrs: attrs,
				Barcode:      ex.Barcode,
				Status:       "existing",
			})
			continue
		}
		if excludeSet[vk] {
			resp.ExcludedCount++
			resp.Items = append(resp.Items, model.VariantPreviewItem{
				SKUCode:      suggestSKUCode(base, attrs),
				VariantKey:   vk,
				VariantAttrs: attrs,
				Status:       "excluded",
			})
			continue
		}
		skuCode := suggestSKUCode(base, attrs)
		barcode := ""
		if ov, ok := in.Overrides[vk]; ok {
			if strings.TrimSpace(ov.SKUCode) != "" {
				skuCode = strings.TrimSpace(ov.SKUCode)
			}
			barcode = strings.TrimSpace(ov.Barcode)
		}
		item := model.VariantPreviewItem{
			SKUCode:      skuCode,
			VariantKey:   vk,
			VariantAttrs: attrs,
			Barcode:      barcode,
			Status:       "new",
		}
		// Check conflicts: sku_code globally in domain (including archived SKUs!)
		var dupCode int
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM skus WHERE workspace_id = ? AND domain_id = ? AND sku_code = ?`, ws, dom, skuCode).Scan(&dupCode)
		if dupCode > 0 || seenCodes[skuCode] {
			item.Status = "conflict"
			item.ConflictReason = "SKU code already exists or is reserved by an archived product"
		}
		if item.Status == "new" && barcode != "" {
			if err := ValidateBarcode(barcode); err != nil {
				item.Status = "conflict"
				item.ConflictReason = err.Error()
			} else {
				var dupBC int
				_ = s.db.QueryRow(`SELECT COUNT(1) FROM skus WHERE workspace_id = ? AND domain_id = ? AND barcode = ? AND status = 'active'`, ws, dom, barcode).Scan(&dupBC)
				if dupBC > 0 || seenBarcodes[barcode] {
					item.Status = "conflict"
					item.ConflictReason = "Barcode already assigned to another active SKU"
				}
			}
		}
		if item.Status == "conflict" {
			resp.ConflictCount++
		} else {
			resp.NewCount++
			seenCodes[skuCode] = true
			if barcode != "" {
				seenBarcodes[barcode] = true
			}
		}
		resp.Items = append(resp.Items, item)
	}
	return resp, nil
}

func (s *Service) CommitProductVariants(u *model.User, productID string, in VariantSpecInput, reqID string) ([]model.SKU, error) {
	if u.IsAI || (!u.HasRole("editor") && !u.HasRole("admin")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Editor role required to commit SKU variants")
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	ws, dom := wsDom(u)
	preview, err := s.PreviewProductVariants(u, productID, in)
	if err != nil {
		return nil, err
	}
	if preview.ConflictCount > 0 {
		return nil, NewDetailsError(http.StatusConflict, "variant_conflict", "One or more SKU combinations have conflicts", preview)
	}
	// If all requested combos already exist and none are new, check if caller explicitly tried to re-create same combo concurrently
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var prodStatus string
	if err := tx.QueryRow(`SELECT status FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`, productID, ws, dom).Scan(&prodStatus); err != nil {
		return nil, NewError(http.StatusNotFound, "not_found", "Product not found")
	}
	if prodStatus == "archived" {
		return nil, NewError(http.StatusConflict, "product_archived", "Cannot add variants to archived product")
	}

	now := nowUTC()
	created := 0
	for _, item := range preview.Items {
		if item.Status != "new" {
			continue
		}
		vaBytes, _ := json.Marshal(item.VariantAttrs)
		var refPrice int64
		if ov, ok := in.Overrides[item.VariantKey]; ok {
			refPrice = ov.RefPriceCents
		}
		_, err := tx.Exec(
			`INSERT INTO skus(id, workspace_id, domain_id, product_id, sku_code, variant_key, variant_attrs_json, barcode, status, ref_price_cents, currency, row_version, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			newID("sku"), ws, dom, productID, item.SKUCode, item.VariantKey, string(vaBytes), item.Barcode, "active", refPrice, "CNY", 1, now, now,
		)
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unique") {
				return nil, NewError(http.StatusConflict, "duplicate_variant", "Duplicate SKU code, variant combination, or active barcode")
			}
			return nil, err
		}
		created++
	}
	if len(in.Axes) > 0 {
		axesBytes, _ := json.Marshal(in.Axes)
		_, _ = tx.Exec(`UPDATE products SET spec_axes_json = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?`, string(axesBytes), now, productID)
	}
	s.recordAudit(tx, ws, dom, "product_variants", productID, "commit_variants", u, nil, map[string]any{"created": created, "total_combos": preview.TotalCombos}, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.loadSKUsInternal(ws, dom, productID)
}

// CreateSingleSKU explicitly attempts to create a single SKU (used for direct addition and concurrency/archive tests).
type CreateSKUInput struct {
	SKUCode       string            `json:"sku_code"`
	VariantAttrs  map[string]string `json:"variant_attrs"`
	Barcode       string            `json:"barcode"`
	RefPriceCents int64             `json:"ref_price_cents"`
	Currency      string            `json:"currency"`
}

func (s *Service) CreateSingleSKU(u *model.User, productID string, in CreateSKUInput, reqID string) (*model.SKU, error) {
	if u.IsAI || (!u.HasRole("editor") && !u.HasRole("admin")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Editor role required")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	ws, dom := wsDom(u)
	skuCode := strings.TrimSpace(in.SKUCode)
	barcode := strings.TrimSpace(in.Barcode)
	if skuCode == "" {
		return nil, NewError(http.StatusBadRequest, "invalid_request", "sku_code is required")
	}
	if err := ValidateBarcode(barcode); err != nil {
		return nil, NewFieldError(http.StatusUnprocessableEntity, "invalid_barcode", err.Error(), map[string]string{"barcode": err.Error()})
	}
	vk := canonicalVariantKey(in.VariantAttrs)
	vaBytes, _ := json.Marshal(in.VariantAttrs)
	cur := in.Currency
	if cur == "" {
		cur = "CNY"
	}
	now := nowUTC()
	sk := &model.SKU{
		ID:            newID("sku"),
		ProductID:     productID,
		SKUCode:       skuCode,
		VariantKey:    vk,
		VariantAttrs:  in.VariantAttrs,
		Barcode:       barcode,
		Status:        "active",
		RefPriceCents: in.RefPriceCents,
		Currency:      cur,
		RowVersion:    1,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	_, err := s.db.Exec(
		`INSERT INTO skus(id, workspace_id, domain_id, product_id, sku_code, variant_key, variant_attrs_json, barcode, status, ref_price_cents, currency, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		sk.ID, ws, dom, productID, sk.SKUCode, sk.VariantKey, string(vaBytes), sk.Barcode, sk.Status, sk.RefPriceCents, sk.Currency, 1, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, NewError(http.StatusConflict, "duplicate_sku", "SKU code, variant combination, or active barcode already exists")
		}
		return nil, err
	}
	s.recordAudit(s.db, ws, dom, "sku", sk.ID, "create", u, nil, sk, "", "ui", reqID)
	return sk, nil
}

// ---------- Locales ----------

type SaveLocaleInput struct {
	Title             string `json:"title"`
	Subtitle          string `json:"subtitle"`
	DescriptionHTML   string `json:"description_html"`
	TranslationStatus string `json:"translation_status"`
	SourceRevision    int    `json:"source_revision"`
	SKUValues         []struct {
		SKUID    string `json:"sku_id"`
		AttrCode string `json:"attr_code"`
		Value    any    `json:"value"`
	} `json:"sku_values"`
}

func (s *Service) SaveProductLocaleDraft(u *model.User, productID, locale string, in SaveLocaleInput, reqID string) (*model.ProductLocale, error) {
	if !u.HasRole("translator") && !u.HasRole("editor") && !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Translator or editor role required")
	}
	ws, dom := wsDom(u)
	locale = strings.TrimSpace(locale)
	if locale == "" {
		return nil, NewError(http.StatusBadRequest, "invalid_locale", "locale is required")
	}
	var status string
	if err := s.db.QueryRow(`SELECT status FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`, productID, ws, dom).Scan(&status); err != nil {
		return nil, NewError(http.StatusNotFound, "not_found", "Product not found")
	}
	if status == "archived" {
		return nil, NewError(http.StatusConflict, "product_archived", "Archived product cannot be modified")
	}

	cleanHTML, cleanText := SanitizeHTML(in.DescriptionHTML)
	tStatus := strings.TrimSpace(in.TranslationStatus)
	if tStatus == "" {
		tStatus = "draft"
	}
	if tStatus != "draft" && tStatus != "in_review" && tStatus != "approved" {
		return nil, NewError(http.StatusBadRequest, "invalid_translation_status", "translation_status must be draft, in_review, or approved")
	}
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	plID := newID("ploc")
	_, err = tx.Exec(
		`INSERT INTO product_locales(id, workspace_id, domain_id, product_id, locale, title, subtitle, description_html, description_text, translation_status, source_revision, updated_by, updated_by_name, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
		 ON CONFLICT(product_id, locale) DO UPDATE SET
		   title=excluded.title, subtitle=excluded.subtitle, description_html=excluded.description_html, description_text=excluded.description_text,
		   translation_status=excluded.translation_status, source_revision=excluded.source_revision, updated_by=excluded.updated_by, updated_by_name=excluded.updated_by_name,
		   row_version=product_locales.row_version+1, updated_at=excluded.updated_at`,
		plID, ws, dom, productID, locale, strings.TrimSpace(in.Title), strings.TrimSpace(in.Subtitle), cleanHTML, cleanText, tStatus, in.SourceRevision, u.ID, u.Nickname, 1, now, now,
	)
	if err != nil {
		return nil, err
	}

	if len(in.SKUValues) > 0 {
		attrDefs, err := s.loadAttrDefMap(tx, ws, dom)
		if err != nil {
			return nil, err
		}
		for _, sv := range in.SKUValues {
			def, ok := attrDefs["code:"+sv.AttrCode]
			if !ok {
				return nil, NewError(http.StatusBadRequest, "attribute_not_found", "Unknown attribute code: "+sv.AttrCode)
			}
			validated, err := validateAttributeValue(def, sv.Value)
			if err != nil {
				return nil, NewError(http.StatusUnprocessableEntity, "invalid_attribute_value", err.Error())
			}
			valBytes, _ := json.Marshal(validated)
			if _, err := tx.Exec(
				`INSERT INTO sku_values(id, workspace_id, domain_id, sku_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at)
				 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
				 ON CONFLICT(sku_id, attribute_id, locale) DO UPDATE SET value_json=excluded.value_json, translation_status=excluded.translation_status, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
				newID("skv"), ws, dom, sv.SKUID, def.ID, locale, string(valBytes), tStatus, in.SourceRevision, u.ID, now, now,
			); err != nil {
				return nil, err
			}
		}
	}

	_, _ = tx.Exec(`UPDATE products SET updated_at = ? WHERE id = ?`, now, productID)
	s.recordAudit(tx, ws, dom, "product_locale", productID+":"+locale, "save_locale", u, nil, map[string]any{"locale": locale, "title": in.Title, "status": tStatus}, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	var pl model.ProductLocale
	_ = s.db.QueryRow(
		`SELECT id, product_id, locale, title, subtitle, description_html, description_text, translation_status, source_revision, updated_by, updated_by_name, row_version, updated_at
		 FROM product_locales WHERE product_id = ? AND locale = ?`,
		productID, locale,
	).Scan(&pl.ID, &pl.ProductID, &pl.Locale, &pl.Title, &pl.Subtitle, &pl.DescriptionHTML, &pl.DescriptionText, &pl.TranslationStatus, &pl.SourceRevision, &pl.UpdatedBy, &pl.UpdatedByName, &pl.RowVersion, &pl.UpdatedAt)
	return &pl, nil
}

// ---------- Files & Media ----------

func (s *Service) UploadFile(u *model.User, origName string, data []byte, reqID string) (*model.FileMeta, error) {
	if u.IsAI || (!u.HasRole("editor") && !u.HasRole("admin")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Editor role required to upload files")
	}
	ws, dom := wsDom(u)
	if int64(len(data)) > s.cfg.MaxUploadBytes {
		return nil, NewError(http.StatusRequestEntityTooLarge, "file_too_large", fmt.Sprintf("File exceeds single upload limit (%d MB)", s.cfg.MaxUploadBytes/(1024*1024)))
	}
	var usedBytes int64
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(size_bytes), 0) FROM files WHERE workspace_id = ? AND domain_id = ?`, ws, dom).Scan(&usedBytes)
	if usedBytes+int64(len(data)) > s.cfg.WorkspaceQuota {
		return nil, NewError(http.StatusRequestEntityTooLarge, "quota_exceeded", "Workspace storage quota exceeded")
	}
	mimeType, width, height, err := InspectImage(data, origName)
	if err != nil {
		return nil, err
	}
	digest := sha256Hex(data)
	randKey, err := randomHexToken(16)
	if err != nil {
		return nil, err
	}
	ext := strings.ToLower(filepath.Ext(origName))
	if len(ext) > 10 {
		ext = ""
	}
	storageKey := randKey + ext
	destPath := filepath.Join(s.cfg.DataDir, "files", storageKey)
	if err := os.MkdirAll(filepath.Dir(destPath), 0o755); err != nil {
		return nil, err
	}
	if err := os.WriteFile(destPath, data, 0o600); err != nil {
		return nil, err
	}
	now := nowUTC()
	fm := &model.FileMeta{
		ID:             newID("fil"),
		OrigName:       filepath.Base(origName),
		MimeType:       mimeType,
		SizeBytes:      int64(len(data)),
		SHA256:         digest,
		Width:          width,
		Height:         height,
		UploadedBy:     u.ID,
		UploadedByName: u.Nickname,
		CreatedAt:      now,
	}
	_, err = s.db.Exec(
		`INSERT INTO files(id, workspace_id, domain_id, storage_key, orig_name, mime_type, size_bytes, sha256, width, height, uploaded_by, uploaded_by_name, created_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		fm.ID, ws, dom, storageKey, fm.OrigName, fm.MimeType, fm.SizeBytes, fm.SHA256, fm.Width, fm.Height, u.ID, u.Nickname, now,
	)
	if err != nil {
		_ = os.Remove(destPath)
		return nil, err
	}
	s.recordAudit(s.db, ws, dom, "file", fm.ID, "upload", u, nil, fm, "", "ui", reqID)
	return fm, nil
}

func (s *Service) GetFileForDownload(u *model.User, fileID string) (filePath string, meta *model.FileMeta, err error) {
	if u == nil || u.IsAI {
		return "", nil, NewError(http.StatusForbidden, "forbidden", "Human authorization required to download files")
	}
	ws, dom := wsDom(u)
	var storageKey string
	fm := &model.FileMeta{}
	qErr := s.db.QueryRow(
		`SELECT id, storage_key, orig_name, mime_type, size_bytes, sha256, width, height, uploaded_by, uploaded_by_name, created_at
		 FROM files WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		fileID, ws, dom,
	).Scan(&fm.ID, &storageKey, &fm.OrigName, &fm.MimeType, &fm.SizeBytes, &fm.SHA256, &fm.Width, &fm.Height, &fm.UploadedBy, &fm.UploadedByName, &fm.CreatedAt)
	if errors.Is(qErr, sql.ErrNoRows) {
		return "", nil, NewError(http.StatusNotFound, "not_found", "File not found")
	}
	if qErr != nil {
		return "", nil, qErr
	}
	// Check unpublished product scoping for restricted viewers (CA-04)
	if !u.CanViewUnpublished() {
		var attachedPublished int
		_ = s.db.QueryRow(
			`SELECT COUNT(1) FROM product_media pm
			 JOIN products p ON p.id = pm.product_id
			 WHERE pm.file_id = ? AND p.current_revision_id != ''`,
			fileID,
		).Scan(&attachedPublished)
		if attachedPublished == 0 {
			return "", nil, NewError(http.StatusNotFound, "not_found", "File not found")
		}
	}
	p := filepath.Join(s.cfg.DataDir, "files", storageKey)
	if _, stErr := os.Stat(p); stErr != nil {
		p2 := filepath.Join(s.cfg.DataDir, "exports", storageKey)
		if _, stErr2 := os.Stat(p2); stErr2 == nil {
			p = p2
		} else {
			return "", nil, NewError(http.StatusNotFound, "file_missing", "File content not found on disk")
		}
	}
	return p, fm, nil
}

type AssignMediaItem struct {
	SKUID            string `json:"sku_id"`
	FileID           string `json:"file_id"`
	ExternalAssetRef string `json:"external_asset_ref"`
	AssetVersion     string `json:"asset_version"`
	Usage            string `json:"usage"`
	Locale           string `json:"locale"`
	Position         int    `json:"position"`
	AltText          string `json:"alt_text"`
	LicenseStatus    string `json:"license_status"`
	LicenseExpiresAt string `json:"license_expires_at"`
	LicenseHolder    string `json:"license_holder"`
	Width            int    `json:"width"`
	Height           int    `json:"height"`
}

func (s *Service) AssignProductMedia(u *model.User, productID string, items []AssignMediaItem, replace bool, reqID string) ([]model.ProductMedia, error) {
	if u.IsAI || (!u.HasRole("editor") && !u.HasRole("admin")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Editor role required to assign product media")
	}
	ws, dom := wsDom(u)
	var pStatus string
	if err := s.db.QueryRow(`SELECT status FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`, productID, ws, dom).Scan(&pStatus); err != nil {
		return nil, NewError(http.StatusNotFound, "not_found", "Product not found")
	}
	if pStatus == "archived" {
		return nil, NewError(http.StatusConflict, "product_archived", "Archived product cannot be modified")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if replace {
		if _, err := tx.Exec(`DELETE FROM product_media WHERE product_id = ? AND workspace_id = ? AND domain_id = ?`, productID, ws, dom); err != nil {
			return nil, err
		}
	}
	now := nowUTC()
	for idx, it := range items {
		fid := strings.TrimSpace(it.FileID)
		extRef := strings.TrimSpace(it.ExternalAssetRef)
		if (fid == "" && extRef == "") || (fid != "" && extRef != "") {
			return nil, NewError(http.StatusBadRequest, "invalid_media_source", "Specify exactly one of file_id or external_asset_ref")
		}
		usage := strings.TrimSpace(it.Usage)
		if usage == "" {
			usage = "primary"
		}
		if usage != "primary" && usage != "detail" && usage != "manual" {
			return nil, NewError(http.StatusBadRequest, "invalid_usage", "usage must be primary, detail, or manual")
		}
		loc := strings.TrimSpace(it.Locale)
		if loc == "" {
			loc = "all"
		}
		licStatus := strings.TrimSpace(it.LicenseStatus)
		if licStatus == "" {
			licStatus = "valid"
		}
		width, height := it.Width, it.Height
		digest := ""
		if fid != "" {
			var fw, fh int
			var fsha string
			if err := tx.QueryRow(`SELECT width, height, sha256 FROM files WHERE id = ? AND workspace_id = ? AND domain_id = ?`, fid, ws, dom).Scan(&fw, &fh, &fsha); err != nil {
				return nil, NewError(http.StatusNotFound, "file_not_found", "Referenced file not found: "+fid)
			}
			if width == 0 {
				width = fw
			}
			if height == 0 {
				height = fh
			}
			digest = fsha
		} else {
			digest = sha256String(extRef + "@" + it.AssetVersion)
		}
		pos := it.Position
		if pos == 0 {
			pos = idx + 1
		}
		pmID := newID("med")
		if _, err := tx.Exec(
			`INSERT INTO product_media(id, workspace_id, domain_id, product_id, sku_id, file_id, external_asset_ref, asset_version, usage, locale, position, alt_text, license_status, license_expires_at, license_holder, width, height, sha256, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			pmID, ws, dom, productID, strings.TrimSpace(it.SKUID), fid, extRef, strings.TrimSpace(it.AssetVersion), usage, loc, pos, strings.TrimSpace(it.AltText), licStatus, strings.TrimSpace(it.LicenseExpiresAt), strings.TrimSpace(it.LicenseHolder), width, height, digest, now, now,
		); err != nil {
			return nil, err
		}
		if fid != "" {
			_, _ = tx.Exec(`INSERT INTO file_refs(id, workspace_id, domain_id, file_id, entity_type, entity_id, created_at) VALUES(?,?,?,?,?,?,?)`,
				newID("fref"), ws, dom, fid, "product_media", pmID, now)
		}
	}
	_, _ = tx.Exec(`UPDATE products SET updated_at = ? WHERE id = ?`, now, productID)
	s.recordAudit(tx, ws, dom, "product_media", productID, "assign_media", u, nil, map[string]any{"count": len(items), "replace": replace}, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.loadProductMediaInternal(ws, dom, productID)
}

func (s *Service) ArchiveProduct(u *model.User, productID, reason string, reqID string) (*model.Product, error) {
	if u.IsAI || !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Admin role required to archive products")
	}
	ws, dom := wsDom(u)
	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var curStatus string
	if err := tx.QueryRow(`SELECT status FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`, productID, ws, dom).Scan(&curStatus); err != nil {
		return nil, NewError(http.StatusNotFound, "not_found", "Product not found")
	}
	// Archiving product sets product & SKUs to archived, NEVER deletes SKUs or releases sku_code
	_, err = tx.Exec(`UPDATE products SET status = 'archived', row_version = row_version + 1, updated_at = ? WHERE id = ?`, now, productID)
	if err != nil {
		return nil, err
	}
	_, _ = tx.Exec(`UPDATE skus SET status = 'archived', row_version = row_version + 1, updated_at = ? WHERE product_id = ?`, now, productID)
	// Also revoke active shares when archived
	_, _ = tx.Exec(`UPDATE product_shares SET revoked_at = ?, updated_at = ? WHERE product_id = ? AND revoked_at = ''`, now, now, productID)
	s.recordAudit(tx, ws, dom, "product", productID, "archive", u, map[string]any{"status": curStatus}, map[string]any{"status": "archived"}, reason, "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	detail, err := s.GetProductDetail(u, productID, "")
	if err != nil {
		return nil, err
	}
	return &detail.Product, nil
}

func (s *Service) DeleteDraft(u *model.User, kind, id, reqID string) error {
	if u.IsAI || (!u.HasRole("editor") && !u.HasRole("admin")) {
		return NewError(http.StatusForbidden, "forbidden", "Editor role required to delete drafts")
	}
	ws, dom := wsDom(u)
	switch kind {
	case "product":
		var revCount, expCount int
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM product_revisions WHERE product_id = ? AND status != 'draft'`, id).Scan(&revCount)
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM channel_exports WHERE product_id = ?`, id).Scan(&expCount)
		if revCount > 0 || expCount > 0 {
			return NewError(http.StatusConflict, "referenced_product", "Published or exported products cannot be deleted; use archive instead")
		}
		res, err := s.db.Exec(`DELETE FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`, id, ws, dom)
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return NewError(http.StatusNotFound, "not_found", "Draft product not found")
		}
		s.recordAudit(s.db, ws, dom, "product", id, "delete_draft", u, nil, nil, "", "ui", reqID)
		return nil
	case "channel_rule":
		res, err := s.db.Exec(`DELETE FROM channel_rule_versions WHERE id = ? AND workspace_id = ? AND domain_id = ? AND status = 'draft'`, id, ws, dom)
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return NewError(http.StatusConflict, "cannot_delete", "Only draft channel rules can be deleted")
		}
		s.recordAudit(s.db, ws, dom, "channel_rule", id, "delete_draft", u, nil, nil, "", "ui", reqID)
		return nil
	default:
		return NewError(http.StatusBadRequest, "unsupported_draft_kind", "Allowed draft kinds: product, channel_rule")
	}
}
