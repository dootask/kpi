package repo

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/dootask/l10n/internal/format"
	"github.com/dootask/l10n/internal/model"
	"github.com/dootask/l10n/internal/qa"
	"github.com/google/uuid"
)

var (
	ErrNotFound          = errors.New("not found")
	ErrForbidden         = errors.New("forbidden")
	ErrValidation        = errors.New("validation failed")
	ErrReleaseFrozen     = errors.New("release is frozen and immutable")
	ErrInvalidTransition = errors.New("invalid workflow state transition")
)

type ConflictError struct {
	Diff model.ConflictDiff
}

func (e *ConflictError) Error() string {
	return e.Diff.Message
}

type QABlockedError struct {
	Message string     `json:"message"`
	Issues  []qa.Issue `json:"issues"`
}

func (e *QABlockedError) Error() string {
	return e.Message
}

type ReleaseBlockedError struct {
	Message  string                 `json:"message"`
	Blockers []model.ReleaseBlocker `json:"blockers"`
}

func (e *ReleaseBlockedError) Error() string {
	return e.Message
}

type Store struct {
	db *sql.DB
}

func New(conn *sql.DB) *Store {
	return &Store{db: conn}
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func newID(prefix string) string {
	return prefix + "_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:16]
}

// --- Permissions ---

type ProjectAccess struct {
	Allowed        bool
	Role           model.Role
	AllowedLocales []string // nil/empty with AllLocales=true means unrestricted
	AllLocales     bool
}

func (s *Store) ResolveAccess(user *model.User, projectID string) (ProjectAccess, error) {
	if user == nil {
		return ProjectAccess{}, nil
	}
	if user.IsAdmin {
		return ProjectAccess{Allowed: true, Role: model.RoleAdmin, AllLocales: true}, nil
	}
	var roleStr, localesJSON string
	err := s.db.QueryRow(
		`SELECT role, allowed_locales_json FROM project_members WHERE project_id = ? AND user_id = ?`,
		projectID, user.ID,
	).Scan(&roleStr, &localesJSON)
	if errors.Is(err, sql.ErrNoRows) {
		return ProjectAccess{Allowed: false}, nil
	}
	if err != nil {
		return ProjectAccess{}, err
	}
	locales := make([]string, 0)
	_ = json.Unmarshal([]byte(localesJSON), &locales)
	if locales == nil {
		locales = []string{}
	}
	role := model.Role(roleStr)
	allLoc := role == model.RoleAdmin || role == model.RoleDeveloper
	return ProjectAccess{
		Allowed:        true,
		Role:           role,
		AllowedLocales: locales,
		AllLocales:     allLoc,
	}, nil
}

func (a ProjectAccess) CanManageProject() bool {
	return a.Allowed && a.Role == model.RoleAdmin
}

func (a ProjectAccess) CanImportSource() bool {
	return a.Allowed && (a.Role == model.RoleAdmin || a.Role == model.RoleDeveloper)
}

func (a ProjectAccess) CanAccessLocale(locale string) bool {
	if !a.Allowed {
		return false
	}
	if a.AllLocales {
		return true
	}
	return slices.Contains(a.AllowedLocales, locale)
}

func (a ProjectAccess) CanEditLocale(locale string) bool {
	if !a.Allowed {
		return false
	}
	if a.Role == model.RoleAdmin || a.Role == model.RoleDeveloper {
		return true
	}
	if a.Role == model.RoleTranslator || a.Role == model.RoleReviewer {
		return slices.Contains(a.AllowedLocales, locale)
	}
	return false
}

func (a ProjectAccess) CanReviewLocale(locale string) bool {
	if !a.Allowed {
		return false
	}
	if a.Role == model.RoleAdmin {
		return true
	}
	if a.Role == model.RoleReviewer {
		return slices.Contains(a.AllowedLocales, locale)
	}
	return false
}

func (a ProjectAccess) CanExportLocale(locale string) bool {
	return a.CanAccessLocale(locale)
}

// --- Projects ---

func (s *Store) ListProjects(user *model.User) ([]model.Project, error) {
	var rows *sql.Rows
	var err error
	if user.IsAdmin {
		rows, err = s.db.Query(`
			SELECT id, slug, name, description, branch, source_locale, target_locales_json,
			       fallback_policy, department_id, notify_dialog_id, due_date, qa_rules_json,
			       created_by, created_at, updated_at
			FROM projects ORDER BY created_at DESC`)
	} else {
		rows, err = s.db.Query(`
			SELECT p.id, p.slug, p.name, p.description, p.branch, p.source_locale, p.target_locales_json,
			       p.fallback_policy, p.department_id, p.notify_dialog_id, p.due_date, p.qa_rules_json,
			       p.created_by, p.created_at, p.updated_at
			FROM projects p
			JOIN project_members m ON m.project_id = p.id AND m.user_id = ?
			ORDER BY p.created_at DESC`, user.ID)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	projects := []model.Project{}
	for rows.Next() {
		p, err := scanProject(rows)
		if err != nil {
			return nil, err
		}
		projects = append(projects, p)
	}
	for i := range projects {
		acc, _ := s.ResolveAccess(user, projects[i].ID)
		projects[i].MyRole = string(acc.Role)
		if acc.AllLocales {
			projects[i].MyLocales = projects[i].TargetLocales
		} else {
			projects[i].MyLocales = nonNilSlice(acc.AllowedLocales)
		}
		s.enrichProjectStats(&projects[i])
	}
	return projects, nil
}

func (s *Store) GetProject(id string) (*model.Project, error) {
	row := s.db.QueryRow(`
		SELECT id, slug, name, description, branch, source_locale, target_locales_json,
		       fallback_policy, department_id, notify_dialog_id, due_date, qa_rules_json,
		       created_by, created_at, updated_at
		FROM projects WHERE id = ? OR slug = ?`, id, id)
	p, err := scanProjectRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	s.enrichProjectStats(&p)
	return &p, nil
}

func (s *Store) enrichProjectStats(p *model.Project) {
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM components WHERE project_id = ?`, p.ID).Scan(&p.ComponentCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM units WHERE project_id = ? AND status = 'active'`, p.ID).Scan(&p.UnitCount)
	if p.UnitCount == 0 || len(p.TargetLocales) == 0 {
		p.CoveragePercent = 0
		p.BlockingCount = 0
		return
	}
	var approved, hardErrors int
	_ = s.db.QueryRow(`
		SELECT
			COALESCE(SUM(CASE WHEN t.status = 'approved' AND t.hard_error_count = 0 THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN t.hard_error_count > 0 THEN 1 ELSE 0 END), 0)
		FROM translations t
		JOIN units u ON u.id = t.unit_id AND u.status = 'active'
		WHERE t.project_id = ?`, p.ID).Scan(&approved, &hardErrors)
	totalSlots := p.UnitCount * len(p.TargetLocales)
	if totalSlots > 0 {
		p.CoveragePercent = round1(float64(approved) * 100.0 / float64(totalSlots))
	}
	p.BlockingCount = hardErrors
}

type CreateProjectInput struct {
	Slug           string        `json:"slug"`
	Name           string        `json:"name"`
	Description    string        `json:"description"`
	Branch         string        `json:"branch"`
	SourceLocale   string        `json:"sourceLocale"`
	TargetLocales  []string      `json:"targetLocales"`
	FallbackPolicy string        `json:"fallbackPolicy"`
	DepartmentID   int           `json:"departmentId"`
	NotifyDialogID int           `json:"notifyDialogId"`
	DueDate        string        `json:"dueDate"`
	QARules        *qa.RuleConfig `json:"qaRules"`
}

func (s *Store) CreateProject(user *model.User, in CreateProjectInput) (*model.Project, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, fmt.Errorf("%w: project name is required", ErrValidation)
	}
	slug := normalizeSlug(in.Slug)
	if slug == "" {
		slug = normalizeSlug(name)
	}
	if slug == "" {
		slug = "proj-" + uuid.NewString()[:6]
	}
	branch := strings.TrimSpace(in.Branch)
	if branch == "" {
		branch = "main"
	}
	srcLoc := strings.TrimSpace(in.SourceLocale)
	if srcLoc == "" {
		srcLoc = "zh-CN"
	}
	targets := cleanLocales(in.TargetLocales, srcLoc)
	if len(targets) == 0 {
		targets = []string{"en-US"}
	}
	fb := in.FallbackPolicy
	if fb != "source" {
		fb = "block"
	}
	rules := qa.DefaultRuleConfig()
	if in.QARules != nil {
		rules = *in.QARules
	}

	tJSON, _ := json.Marshal(targets)
	rJSON, _ := json.Marshal(rules)
	now := nowUTC()
	id := newID("prj")

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`
		INSERT INTO projects (
			id, slug, name, description, branch, source_locale, target_locales_json,
			fallback_policy, department_id, notify_dialog_id, due_date, qa_rules_json,
			created_by, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, slug, name, strings.TrimSpace(in.Description), branch, srcLoc, string(tJSON),
		fb, in.DepartmentID, in.NotifyDialogID, strings.TrimSpace(in.DueDate), string(rJSON),
		user.ID, now, now,
	)
	if err != nil {
		return nil, err
	}
	// Creator becomes project admin
	_, err = tx.Exec(`
		INSERT INTO project_members (id, project_id, user_id, user_name, role, allowed_locales_json, created_at)
		VALUES (?, ?, ?, ?, ?, '[]', ?)`,
		newID("mem"), id, user.ID, user.Nickname, string(model.RoleAdmin), now,
	)
	if err != nil {
		return nil, err
	}
	s.logAuditTx(tx, id, "project", id, "create", user, fmt.Sprintf("Created project %s (%s)", name, slug))
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetProject(id)
}

func (s *Store) UpdateProject(user *model.User, id string, in CreateProjectInput) (*model.Project, error) {
	p, err := s.GetProject(id)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = p.Name
	}
	branch := strings.TrimSpace(in.Branch)
	if branch == "" {
		branch = p.Branch
	}
	targets := p.TargetLocales
	if len(in.TargetLocales) > 0 {
		targets = cleanLocales(in.TargetLocales, p.SourceLocale)
	}
	fb := p.FallbackPolicy
	if in.FallbackPolicy == "block" || in.FallbackPolicy == "source" {
		fb = in.FallbackPolicy
	}
	rules := p.QARules
	if in.QARules != nil {
		rules = *in.QARules
	}
	tJSON, _ := json.Marshal(targets)
	rJSON, _ := json.Marshal(rules)
	now := nowUTC()

	_, err = s.db.Exec(`
		UPDATE projects
		SET name = ?, description = ?, branch = ?, target_locales_json = ?,
		    fallback_policy = ?, department_id = ?, notify_dialog_id = ?,
		    due_date = ?, qa_rules_json = ?, updated_at = ?
		WHERE id = ?`,
		name, strings.TrimSpace(in.Description), branch, string(tJSON),
		fb, in.DepartmentID, in.NotifyDialogID, strings.TrimSpace(in.DueDate),
		string(rJSON), now, p.ID,
	)
	if err != nil {
		return nil, err
	}
	s.logAudit(p.ID, "project", p.ID, "update", user, "Updated project configuration")
	return s.GetProject(p.ID)
}

// --- Members ---

func (s *Store) ListProjectMembers(projectID string) ([]model.ProjectMember, error) {
	rows, err := s.db.Query(`
		SELECT id, project_id, user_id, user_name, role, allowed_locales_json, created_at
		FROM project_members WHERE project_id = ? ORDER BY created_at ASC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.ProjectMember{}
	for rows.Next() {
		var m model.ProjectMember
		var locJSON string
		if err := rows.Scan(&m.ID, &m.ProjectID, &m.UserID, &m.UserName, &m.Role, &locJSON, &m.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(locJSON), &m.AllowedLocales)
		m.AllowedLocales = nonNilSlice(m.AllowedLocales)
		out = append(out, m)
	}
	return out, nil
}

type UpsertMemberInput struct {
	UserID         int64      `json:"userId"`
	UserName       string     `json:"userName"`
	Role           model.Role `json:"role"`
	AllowedLocales []string   `json:"allowedLocales"`
}

func (s *Store) UpsertProjectMember(actor *model.User, projectID string, in UpsertMemberInput) (*model.ProjectMember, error) {
	if in.UserID <= 0 {
		return nil, fmt.Errorf("%w: userId is required", ErrValidation)
	}
	switch in.Role {
	case model.RoleAdmin, model.RoleDeveloper, model.RoleTranslator, model.RoleReviewer:
	default:
		return nil, fmt.Errorf("%w: invalid role %q", ErrValidation, in.Role)
	}
	locs := cleanLocales(in.AllowedLocales, "")
	locJSON, _ := json.Marshal(locs)
	now := nowUTC()
	id := newID("mem")
	_, err := s.db.Exec(`
		INSERT INTO project_members (id, project_id, user_id, user_name, role, allowed_locales_json, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(project_id, user_id) DO UPDATE SET
			user_name = excluded.user_name,
			role = excluded.role,
			allowed_locales_json = excluded.allowed_locales_json`,
		id, projectID, in.UserID, strings.TrimSpace(in.UserName), string(in.Role), string(locJSON), now,
	)
	if err != nil {
		return nil, err
	}
	s.logAudit(projectID, "member", fmt.Sprintf("%d", in.UserID), "upsert", actor,
		fmt.Sprintf("Assigned %s (%s) locales=%v", in.UserName, in.Role, locs))

	var m model.ProjectMember
	var outLocJSON string
	err = s.db.QueryRow(`
		SELECT id, project_id, user_id, user_name, role, allowed_locales_json, created_at
		FROM project_members WHERE project_id = ? AND user_id = ?`, projectID, in.UserID).
		Scan(&m.ID, &m.ProjectID, &m.UserID, &m.UserName, &m.Role, &outLocJSON, &m.CreatedAt)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(outLocJSON), &m.AllowedLocales)
	m.AllowedLocales = nonNilSlice(m.AllowedLocales)
	return &m, nil
}

func (s *Store) DeleteProjectMember(actor *model.User, projectID string, userID int64) error {
	res, err := s.db.Exec(`DELETE FROM project_members WHERE project_id = ? AND user_id = ?`, projectID, userID)
	if err != nil {
		return err
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return ErrNotFound
	}
	s.logAudit(projectID, "member", fmt.Sprintf("%d", userID), "remove", actor, "Removed project member")
	return nil
}

// --- Components & Lossless Import ---

func (s *Store) ListComponents(projectID string) ([]model.Component, error) {
	rows, err := s.db.Query(`
		SELECT c.id, c.project_id, c.name, c.slug, c.format, c.file_template, c.current_rev,
		       c.created_at, c.updated_at,
		       (SELECT COUNT(*) FROM units u WHERE u.component_id = c.id AND u.status = 'active')
		FROM components c WHERE c.project_id = ? ORDER BY c.created_at ASC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Component{}
	for rows.Next() {
		var c model.Component
		var fmtStr string
		if err := rows.Scan(&c.ID, &c.ProjectID, &c.Name, &c.Slug, &fmtStr, &c.FileTemplate,
			&c.CurrentRev, &c.CreatedAt, &c.UpdatedAt, &c.UnitCount); err != nil {
			return nil, err
		}
		c.Format = format.Format(fmtStr)
		out = append(out, c)
	}
	return out, nil
}

func (s *Store) GetComponent(id string) (*model.Component, error) {
	var c model.Component
	var fmtStr string
	err := s.db.QueryRow(`
		SELECT c.id, c.project_id, c.name, c.slug, c.format, c.file_template, c.current_rev,
		       c.created_at, c.updated_at,
		       (SELECT COUNT(*) FROM units u WHERE u.component_id = c.id AND u.status = 'active')
		FROM components c WHERE c.id = ?`, id).
		Scan(&c.ID, &c.ProjectID, &c.Name, &c.Slug, &fmtStr, &c.FileTemplate,
			&c.CurrentRev, &c.CreatedAt, &c.UpdatedAt, &c.UnitCount)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	c.Format = format.Format(fmtStr)
	return &c, nil
}

type CreateComponentInput struct {
	Name         string        `json:"name"`
	Slug         string        `json:"slug"`
	Format       format.Format `json:"format"`
	FileTemplate string        `json:"fileTemplate"`
}

func (s *Store) CreateComponent(actor *model.User, projectID string, in CreateComponentInput) (*model.Component, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, fmt.Errorf("%w: component name is required", ErrValidation)
	}
	f, err := format.DetectFormat(in.FileTemplate, string(in.Format))
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrValidation, err)
	}
	slug := normalizeSlug(in.Slug)
	if slug == "" {
		slug = normalizeSlug(name)
	}
	tpl := strings.TrimSpace(in.FileTemplate)
	if tpl == "" {
		ext := string(f)
		if f == format.FormatXLIFF {
			ext = "xlf"
		}
		tpl = fmt.Sprintf("locales/{locale}/%s.%s", slug, ext)
	}
	now := nowUTC()
	id := newID("cmp")
	_, err = s.db.Exec(`
		INSERT INTO components (id, project_id, name, slug, format, file_template, current_rev, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
		id, projectID, name, slug, string(f), tpl, now, now,
	)
	if err != nil {
		return nil, err
	}
	s.logAudit(projectID, "component", id, "create", actor, fmt.Sprintf("Created component %s (%s)", name, f))
	return s.GetComponent(id)
}

func (s *Store) loadExistingUnitsMap(componentID string) (map[string]format.ExistingUnit, error) {
	rows, err := s.db.Query(`
		SELECT key_path, source_text, plural_source, status
		FROM units WHERE component_id = ?`, componentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	m := make(map[string]format.ExistingUnit)
	for rows.Next() {
		var u format.ExistingUnit
		if err := rows.Scan(&u.KeyPath, &u.Source, &u.PluralSource, &u.Status); err != nil {
			return nil, err
		}
		m[u.KeyPath] = u
	}
	return m, nil
}

func (s *Store) PreviewSourceImport(componentID string, filename string, formatHint string, raw []byte) (*format.ImportDiff, error) {
	comp, err := s.GetComponent(componentID)
	if err != nil {
		return nil, err
	}
	f := comp.Format
	if formatHint != "" {
		if detected, derr := format.DetectFormat(filename, formatHint); derr == nil {
			f = detected
		}
	}
	parsed, err := format.Parse(f, raw)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrValidation, err)
	}
	existing, err := s.loadExistingUnitsMap(componentID)
	if err != nil {
		return nil, err
	}
	diff := format.ComputeImportDiff(existing, parsed)
	return &diff, nil
}

type ConfirmImportInput struct {
	Filename   string            `json:"filename"`
	FormatHint string            `json:"format"`
	Raw        []byte            `json:"-"`
	RenameMap  map[string]string `json:"renameMap"` // oldKeyPath -> newKeyPath
}

type ImportResult struct {
	RevisionID string            `json:"revisionId"`
	RevNumber  int               `json:"revNumber"`
	Diff       format.ImportDiff `json:"diff"`
}

func (s *Store) ConfirmSourceImport(actor *model.User, componentID string, in ConfirmImportInput) (*ImportResult, error) {
	comp, err := s.GetComponent(componentID)
	if err != nil {
		return nil, err
	}
	f := comp.Format
	if in.FormatHint != "" {
		if detected, derr := format.DetectFormat(in.Filename, in.FormatHint); derr == nil {
			f = detected
		}
	}
	parsed, err := format.Parse(f, in.Raw)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrValidation, err)
	}
	existing, err := s.loadExistingUnitsMap(componentID)
	if err != nil {
		return nil, err
	}
	diff := format.ComputeImportDiff(existing, parsed)

	now := nowUTC()
	nextRev := comp.CurrentRev + 1
	revID := newID("rev")
	sum := sha256.Sum256(in.Raw)
	checksum := hex.EncodeToString(sum[:])
	summaryJSON, _ := json.Marshal(map[string]any{
		"added":   len(diff.Added),
		"updated": len(diff.Updated),
		"removed": len(diff.Removed),
	})

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	// Save raw revision verbatim for lossless round-trip export
	hasBOMInt := 0
	if parsed.HasBOM {
		hasBOMInt = 1
	}
	fname := strings.TrimSpace(in.Filename)
	if fname == "" {
		fname = comp.FileTemplate
	}
	_, err = tx.Exec(`
		INSERT INTO file_revisions (
			id, component_id, rev_number, format, filename, checksum, has_bom,
			line_ending, raw_content, summary_json, created_by, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		revID, comp.ID, nextRev, string(f), fname, checksum, hasBOMInt,
		parsed.LineEnding, in.Raw, string(summaryJSON), actor.ID, now,
	)
	if err != nil {
		return nil, err
	}

	// Apply explicit rename mappings before merging entries
	renamedTo := make(map[string]bool)
	for oldKey, newKey := range in.RenameMap {
		if oldKey == "" || newKey == "" || oldKey == newKey {
			continue
		}
		_, err := tx.Exec(`
			UPDATE units SET key_path = ?, status = 'active', updated_at = ?
			WHERE component_id = ? AND key_path = ?`,
			newKey, now, comp.ID, oldKey,
		)
		if err == nil {
			renamedTo[newKey] = true
		}
	}

	seenKeys := make(map[string]struct{}, len(parsed.Entries))
	for _, entry := range parsed.Entries {
		seenKeys[entry.KeyPath] = struct{}{}

		var unitID, prevSource, prevPlural, prevStatus string
		var prevRev, prevVer int
		err := tx.QueryRow(`
			SELECT id, source_text, plural_source, source_rev, status, version
			FROM units WHERE component_id = ? AND key_path = ?`, comp.ID, entry.KeyPath).
			Scan(&unitID, &prevSource, &prevPlural, &prevRev, &prevStatus, &prevVer)

		if errors.Is(err, sql.ErrNoRows) {
			unitID = newID("unt")
			_, err = tx.Exec(`
				INSERT INTO units (
					id, project_id, component_id, key_path, context, source_text,
					plural_source, source_rev, max_length, screenshot_url, status, version,
					created_at, updated_at
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', 'active', 1, ?, ?)`,
				unitID, comp.ProjectID, comp.ID, entry.KeyPath, entry.Context,
				entry.Source, entry.PluralSource, nextRev, now, now,
			)
			if err != nil {
				return nil, err
			}
			continue
		}
		if err != nil {
			return nil, err
		}

		sourceChanged := prevSource != entry.Source || prevPlural != entry.PluralSource
		newSourceRev := prevRev
		if sourceChanged {
			newSourceRev = nextRev
		}
		ctxText := entry.Context
		if ctxText == "" {
			// preserve existing manual context if source file had none
			var existingCtx string
			_ = tx.QueryRow(`SELECT context FROM units WHERE id = ?`, unitID).Scan(&existingCtx)
			ctxText = existingCtx
		}
		_, err = tx.Exec(`
			UPDATE units
			SET context = ?, source_text = ?, plural_source = ?, source_rev = ?,
			    status = 'active', version = version + 1, updated_at = ?
			WHERE id = ?`,
			ctxText, entry.Source, entry.PluralSource, newSourceRev, now, unitID,
		)
		if err != nil {
			return nil, err
		}

		// Source text changed: keep existing translations, clear approval, mark needs_update!
		if sourceChanged {
			_, err = tx.Exec(`
				UPDATE translations
				SET status = CASE WHEN text != '' OR plural_forms_json != '{}' THEN 'needs_update' ELSE 'untranslated' END,
				    base_source_text = CASE WHEN base_source_text = '' THEN ? ELSE base_source_text END,
				    reviewed_by = 0,
				    reviewed_by_name = '',
				    version = version + 1,
				    updated_at = ?
				WHERE unit_id = ?`,
				prevSource, now, unitID,
			)
			if err != nil {
				return nil, err
			}
		}
	}

	// Mark removed active units as deprecated (recoverable!)
	for keyPath, ex := range existing {
		if ex.Status == "deprecated" {
			continue
		}
		if _, exists := seenKeys[keyPath]; !exists {
			if _, wasRenamed := in.RenameMap[keyPath]; wasRenamed {
				continue
			}
			_, err = tx.Exec(`
				UPDATE units SET status = 'deprecated', version = version + 1, updated_at = ?
				WHERE component_id = ? AND key_path = ?`,
				now, comp.ID, keyPath,
			)
			if err != nil {
				return nil, err
			}
		}
	}

	_, err = tx.Exec(`UPDATE components SET current_rev = ?, updated_at = ? WHERE id = ?`, nextRev, now, comp.ID)
	if err != nil {
		return nil, err
	}

	s.logAuditTx(tx, comp.ProjectID, "component", comp.ID, "import_source", actor,
		fmt.Sprintf("Imported rev #%d (%s): +%d ~%d -%d", nextRev, fname, len(diff.Added), len(diff.Updated), len(diff.Removed)))

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &ImportResult{
		RevisionID: revID,
		RevNumber:  nextRev,
		Diff:       diff,
	}, nil
}

// --- Units & Translations ---

type ListUnitsFilter struct {
	ProjectID   string
	ComponentID string
	Locale      string
	Status      string // all | untranslated | draft | pending_review | approved | rejected | needs_update | blocking | deprecated
	Query       string
	Limit       int
	Offset      int
}

func (s *Store) ListUnits(f ListUnitsFilter) ([]model.Unit, int, error) {
	if f.Limit <= 0 || f.Limit > 500 {
		f.Limit = 200
	}
	if f.Offset < 0 {
		f.Offset = 0
	}

	where := []string{"u.project_id = ?"}
	args := []any{f.ProjectID}

	if f.ComponentID != "" && f.ComponentID != "all" {
		where = append(where, "u.component_id = ?")
		args = append(args, f.ComponentID)
	}
	if f.Status == "deprecated" {
		where = append(where, "u.status = 'deprecated'")
	} else {
		where = append(where, "u.status = 'active'")
	}
	if q := strings.TrimSpace(f.Query); q != "" {
		like := "%" + q + "%"
		where = append(where, "(u.key_path LIKE ? OR u.source_text LIKE ? OR u.context LIKE ? OR COALESCE(t.text, '') LIKE ?)")
		args = append(args, like, like, like, like)
	}

	switch f.Status {
	case "untranslated":
		where = append(where, "(t.id IS NULL OR t.status = 'untranslated')")
	case "draft", "pending_review", "approved", "rejected", "needs_update":
		where = append(where, "t.status = ?")
		args = append(args, f.Status)
	case "blocking":
		where = append(where, "(t.hard_error_count > 0 OR t.id IS NULL OR t.status != 'approved')")
	case "qa_error":
		where = append(where, "t.hard_error_count > 0")
	}

	whereSQL := strings.Join(where, " AND ")

	var total int
	countArgs := append([]any{f.Locale}, args...)
	err := s.db.QueryRow(fmt.Sprintf(`
		SELECT COUNT(*)
		FROM units u
		LEFT JOIN translations t ON t.unit_id = u.id AND t.locale = ?
		WHERE %s`, whereSQL), countArgs...).Scan(&total)
	if err != nil {
		return nil, 0, err
	}

	queryArgs := append([]any{f.Locale}, args...)
	queryArgs = append(queryArgs, f.Limit, f.Offset)

	rows, err := s.db.Query(fmt.Sprintf(`
		SELECT
			u.id, u.project_id, u.component_id, c.name, c.format, u.key_path, u.context,
			u.source_text, u.plural_source, u.source_rev, u.max_length, u.screenshot_url,
			u.status, u.version, u.created_at, u.updated_at,
			(SELECT COUNT(*) FROM unit_comments uc WHERE uc.unit_id = u.id),
			COALESCE(t.id, ''), COALESCE(t.text, ''), COALESCE(t.plural_forms_json, '{}'),
			COALESCE(t.status, 'untranslated'), COALESCE(t.source_rev_at_edit, 0),
			COALESCE(t.base_source_text, ''), COALESCE(t.version, 0),
			COALESCE(t.qa_issues_json, '[]'), COALESCE(t.hard_error_count, 0),
			COALESCE(t.soft_warning_count, 0), COALESCE(t.waiver_reason, ''),
			COALESCE(t.assignee_id, 0), COALESCE(t.assignee_name, ''),
			COALESCE(t.updated_by, 0), COALESCE(t.updated_by_name, ''),
			COALESCE(t.reviewed_by, 0), COALESCE(t.reviewed_by_name, ''),
			COALESCE(t.review_comment, ''), COALESCE(t.updated_at, '')
		FROM units u
		JOIN components c ON c.id = u.component_id
		LEFT JOIN translations t ON t.unit_id = u.id AND t.locale = ?
		WHERE %s
		ORDER BY c.name ASC, u.key_path ASC
		LIMIT ? OFFSET ?`, whereSQL), queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	units := []model.Unit{}
	for rows.Next() {
		var u model.Unit
		var t model.Translation
		var pJSON, qaJSON string
		if err := rows.Scan(
			&u.ID, &u.ProjectID, &u.ComponentID, &u.ComponentName, &u.Format,
			&u.KeyPath, &u.Context, &u.SourceText, &u.PluralSource, &u.SourceRev,
			&u.MaxLength, &u.ScreenshotURL, &u.Status, &u.Version, &u.CreatedAt, &u.UpdatedAt,
			&u.CommentCount,
			&t.ID, &t.Text, &pJSON, &t.Status, &t.SourceRevAtEdit, &t.BaseSourceText,
			&t.Version, &qaJSON, &t.HardErrorCount, &t.SoftWarningCount, &t.WaiverReason,
			&t.AssigneeID, &t.AssigneeName, &t.UpdatedBy, &t.UpdatedByName,
			&t.ReviewedBy, &t.ReviewedByName, &t.ReviewComment, &t.UpdatedAt,
		); err != nil {
			return nil, 0, err
		}
		t.UnitID = u.ID
		t.ProjectID = u.ProjectID
		t.Locale = f.Locale
		_ = json.Unmarshal([]byte(pJSON), &t.PluralForms)
		_ = json.Unmarshal([]byte(qaJSON), &t.QAIssues)
		if t.QAIssues == nil {
			t.QAIssues = []qa.Issue{}
		}
		u.Translation = &t
		units = append(units, u)
	}
	return units, total, nil
}

func (s *Store) GetUnit(unitID string) (*model.Unit, error) {
	var u model.Unit
	err := s.db.QueryRow(`
		SELECT u.id, u.project_id, u.component_id, c.name, c.format, u.key_path, u.context,
		       u.source_text, u.plural_source, u.source_rev, u.max_length, u.screenshot_url,
		       u.status, u.version, u.created_at, u.updated_at
		FROM units u JOIN components c ON c.id = u.component_id
		WHERE u.id = ?`, unitID).
		Scan(&u.ID, &u.ProjectID, &u.ComponentID, &u.ComponentName, &u.Format,
			&u.KeyPath, &u.Context, &u.SourceText, &u.PluralSource, &u.SourceRev,
			&u.MaxLength, &u.ScreenshotURL, &u.Status, &u.Version, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &u, err
}

type UpdateUnitMetaInput struct {
	Context       *string `json:"context"`
	MaxLength     *int    `json:"maxLength"`
	ScreenshotURL *string `json:"screenshotUrl"`
	Status        *string `json:"status"` // "active" | "deprecated"
}

func (s *Store) UpdateUnitMeta(actor *model.User, unitID string, in UpdateUnitMetaInput) (*model.Unit, error) {
	u, err := s.GetUnit(unitID)
	if err != nil {
		return nil, err
	}
	ctx := u.Context
	if in.Context != nil {
		ctx = strings.TrimSpace(*in.Context)
	}
	maxLen := u.MaxLength
	if in.MaxLength != nil && *in.MaxLength >= 0 {
		maxLen = *in.MaxLength
	}
	shot := u.ScreenshotURL
	if in.ScreenshotURL != nil {
		shot = strings.TrimSpace(*in.ScreenshotURL)
	}
	status := u.Status
	if in.Status != nil && (*in.Status == "active" || *in.Status == "deprecated") {
		status = *in.Status
	}
	now := nowUTC()
	_, err = s.db.Exec(`
		UPDATE units SET context = ?, max_length = ?, screenshot_url = ?, status = ?, version = version + 1, updated_at = ?
		WHERE id = ?`, ctx, maxLen, shot, status, now, unitID)
	if err != nil {
		return nil, err
	}
	s.logAudit(u.ProjectID, "unit", unitID, "update_meta", actor, fmt.Sprintf("Updated unit %s (status=%s)", u.KeyPath, status))
	return s.GetUnit(unitID)
}

func (s *Store) loadGlossaryRules(projectID, locale string) ([]qa.GlossaryRule, error) {
	rows, err := s.db.Query(`
		SELECT term, translation, do_not_translate, forbidden
		FROM glossary_terms
		WHERE project_id = ? AND (target_locale = '*' OR target_locale = '') OR (project_id = ? AND target_locale = ?)`,
		projectID, projectID, locale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var rules []qa.GlossaryRule
	for rows.Next() {
		var r qa.GlossaryRule
		var dnt, forb int
		if err := rows.Scan(&r.Term, &r.Target, &dnt, &forb); err != nil {
			return nil, err
		}
		r.DoNotTranslate = dnt != 0
		r.Forbidden = forb != 0
		rules = append(rules, r)
	}
	return rules, nil
}

type SaveTranslationInput struct {
	Locale            string            `json:"locale"`
	Text              string            `json:"text"`
	PluralForms       map[string]string `json:"pluralForms"`
	Action            string            `json:"action"` // save_draft | submit_review | approve | reject
	ExpectedVersion   *int              `json:"expectedVersion"`
	ExpectedSourceRev *int              `json:"expectedSourceRev"`
	WaiverReason      string            `json:"waiverReason"`
	ReviewComment     string            `json:"reviewComment"`
}

func (s *Store) SaveTranslation(actor *model.User, access ProjectAccess, unitID string, in SaveTranslationInput) (*model.Translation, error) {
	u, err := s.GetUnit(unitID)
	if err != nil {
		return nil, err
	}
	proj, err := s.GetProject(u.ProjectID)
	if err != nil {
		return nil, err
	}
	locale := strings.TrimSpace(in.Locale)
	if locale == "" {
		return nil, fmt.Errorf("%w: locale is required", ErrValidation)
	}
	action := strings.TrimSpace(in.Action)
	if action == "" {
		action = "save_draft"
	}

	switch action {
	case "save_draft", "submit_review":
		if !access.CanEditLocale(locale) {
			return nil, ErrForbidden
		}
	case "approve", "reject":
		if !access.CanReviewLocale(locale) {
			return nil, ErrForbidden
		}
	default:
		return nil, fmt.Errorf("%w: unsupported action %q", ErrValidation, action)
	}

	// Load current translation if exists
	var cur model.Translation
	var pJSON, qaJSON string
	exists := true
	err = s.db.QueryRow(`
		SELECT id, unit_id, project_id, locale, text, plural_forms_json, status,
		       source_rev_at_edit, base_source_text, version, qa_issues_json,
		       hard_error_count, soft_warning_count, waiver_reason,
		       assignee_id, assignee_name, updated_by, updated_by_name,
		       reviewed_by, reviewed_by_name, review_comment, updated_at
		FROM translations WHERE unit_id = ? AND locale = ?`, unitID, locale).
		Scan(&cur.ID, &cur.UnitID, &cur.ProjectID, &cur.Locale, &cur.Text, &pJSON,
			&cur.Status, &cur.SourceRevAtEdit, &cur.BaseSourceText, &cur.Version, &qaJSON,
			&cur.HardErrorCount, &cur.SoftWarningCount, &cur.WaiverReason,
			&cur.AssigneeID, &cur.AssigneeName, &cur.UpdatedBy, &cur.UpdatedByName,
			&cur.ReviewedBy, &cur.ReviewedByName, &cur.ReviewComment, &cur.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		exists = false
		cur = model.Translation{
			UnitID:    unitID,
			ProjectID: u.ProjectID,
			Locale:    locale,
			Status:    "untranslated",
			Version:   0,
		}
	} else if err != nil {
		return nil, err
	} else {
		_ = json.Unmarshal([]byte(pJSON), &cur.PluralForms)
		_ = json.Unmarshal([]byte(qaJSON), &cur.QAIssues)
	}

	// 1. Optimistic version & source_rev conflict detection (HTTP 409 with three-way diff)
	baseSource := cur.BaseSourceText
	if baseSource == "" {
		baseSource = u.SourceText
	}
	if in.ExpectedVersion != nil && *in.ExpectedVersion != cur.Version {
		return nil, &ConflictError{
			Diff: model.ConflictDiff{
				Code:               "version_conflict",
				Message:            "Translation was modified by another user or source revision changed. Please review the three-way diff.",
				BaseSource:         baseSource,
				CurrentSource:      u.SourceText,
				CurrentTranslation: cur.Text,
				YourTranslation:    in.Text,
				ServerVersion:      cur.Version,
				CurrentSourceRev:   u.SourceRev,
				ServerStatus:       cur.Status,
			},
		}
	}
	if in.ExpectedSourceRev != nil && *in.ExpectedSourceRev != u.SourceRev {
		return nil, &ConflictError{
			Diff: model.ConflictDiff{
				Code:               "source_changed_conflict",
				Message:            "Source text changed since you opened this entry. Review cannot proceed against an outdated source revision.",
				BaseSource:         baseSource,
				CurrentSource:      u.SourceText,
				CurrentTranslation: cur.Text,
				YourTranslation:    in.Text,
				ServerVersion:      cur.Version,
				CurrentSourceRev:   u.SourceRev,
				ServerStatus:       cur.Status,
			},
		}
	}
	// Extra guard: approving/rejecting a translation whose source_rev_at_edit < unit.SourceRev is ALWAYS a 409 stale review conflict!
	if (action == "approve" || action == "reject") && exists && cur.SourceRevAtEdit > 0 && cur.SourceRevAtEdit != u.SourceRev {
		return nil, &ConflictError{
			Diff: model.ConflictDiff{
				Code:               "stale_source_review_conflict",
				Message:            "Source text was updated after this translation was written. Translator must update before approval.",
				BaseSource:         baseSource,
				CurrentSource:      u.SourceText,
				CurrentTranslation: cur.Text,
				YourTranslation:    cur.Text,
				ServerVersion:      cur.Version,
				CurrentSourceRev:   u.SourceRev,
				ServerStatus:       cur.Status,
			},
		}
	}

	// Determine effective text and plural forms
	nextText := in.Text
	nextPlurals := in.PluralForms
	if (action == "approve" || action == "reject") && nextText == "" && exists {
		nextText = cur.Text
	}
	if (action == "approve" || action == "reject") && len(nextPlurals) == 0 && exists {
		nextPlurals = cur.PluralForms
	}
	if nextPlurals == nil {
		nextPlurals = map[string]string{}
	}

	// Validate state machine transitions
	var nextStatus string
	switch action {
	case "save_draft":
		if strings.TrimSpace(nextText) == "" && len(nextPlurals) == 0 {
			nextStatus = "untranslated"
		} else {
			nextStatus = "draft"
		}
	case "submit_review":
		if strings.TrimSpace(nextText) == "" && len(nextPlurals) == 0 {
			return nil, fmt.Errorf("%w: cannot submit empty translation for review", ErrValidation)
		}
		nextStatus = "pending_review"
	case "approve":
		if cur.Status != "pending_review" && cur.Status != "draft" && cur.Status != "rejected" && cur.Status != "approved" {
			return nil, fmt.Errorf("%w: cannot approve from status %q", ErrInvalidTransition, cur.Status)
		}
		if strings.TrimSpace(nextText) == "" && len(nextPlurals) == 0 {
			return nil, fmt.Errorf("%w: cannot approve an empty translation", ErrValidation)
		}
		nextStatus = "approved"
	case "reject":
		if cur.Status != "pending_review" && cur.Status != "approved" && cur.Status != "draft" {
			return nil, fmt.Errorf("%w: cannot reject from status %q", ErrInvalidTransition, cur.Status)
		}
		nextStatus = "rejected"
	}

	// Evaluate QA rules
	glossaryRules, err := s.loadGlossaryRules(u.ProjectID, locale)
	if err != nil {
		return nil, err
	}
	qaRes := qa.Evaluate(qa.CheckInput{
		Source:        u.SourceText,
		PluralSource:  u.PluralSource,
		Target:        nextText,
		PluralTargets: nextPlurals,
		Locale:        locale,
		MaxLength:     u.MaxLength,
		Rules:         proj.QARules,
		Glossary:      glossaryRules,
	})

	waiver := strings.TrimSpace(in.WaiverReason)
	if waiver == "" && exists {
		waiver = cur.WaiverReason
	}
	// Hard errors block approval; soft warnings require a waiver reason to approve
	if action == "approve" {
		if qaRes.HardErrors > 0 {
			return nil, &QABlockedError{
				Message: fmt.Sprintf("Blocked by %d hard QA error(s). Fix placeholder/HTML/glossary issues before approving.", qaRes.HardErrors),
				Issues:  qaRes.Issues,
			}
		}
		if qaRes.SoftWarnings > 0 && waiver == "" {
			return nil, &QABlockedError{
				Message: "Soft QA warning(s) require a waiver reason before approving.",
				Issues:  qaRes.Issues,
			}
		}
	}

	now := nowUTC()
	nextVer := cur.Version + 1
	pOutJSON, _ := json.Marshal(nextPlurals)
	qaOutJSON, _ := json.Marshal(qaRes.Issues)

	reviewedBy := cur.ReviewedBy
	reviewedByName := cur.ReviewedByName
	reviewComment := strings.TrimSpace(in.ReviewComment)
	if action == "approve" || action == "reject" {
		reviewedBy = actor.ID
		reviewedByName = actor.Nickname
	} else {
		reviewedBy = 0
		reviewedByName = ""
	}
	updatedBy := cur.UpdatedBy
	updatedByName := cur.UpdatedByName
	if action == "save_draft" || action == "submit_review" || !exists {
		updatedBy = actor.ID
		updatedByName = actor.Nickname
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	trID := cur.ID
	if !exists {
		trID = newID("trn")
		_, err = tx.Exec(`
			INSERT INTO translations (
				id, unit_id, project_id, locale, text, plural_forms_json, status,
				source_rev_at_edit, base_source_text, version, qa_issues_json,
				hard_error_count, soft_warning_count, waiver_reason,
				assignee_id, assignee_name, updated_by, updated_by_name,
				reviewed_by, reviewed_by_name, review_comment, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?, ?, ?, ?)`,
			trID, unitID, u.ProjectID, locale, nextText, string(pOutJSON), nextStatus,
			u.SourceRev, u.SourceText, nextVer, string(qaOutJSON),
			qaRes.HardErrors, qaRes.SoftWarnings, waiver,
			updatedBy, updatedByName, reviewedBy, reviewedByName, reviewComment, now,
		)
	} else {
		_, err = tx.Exec(`
			UPDATE translations
			SET text = ?, plural_forms_json = ?, status = ?, source_rev_at_edit = ?,
			    base_source_text = ?, version = ?, qa_issues_json = ?,
			    hard_error_count = ?, soft_warning_count = ?, waiver_reason = ?,
			    updated_by = ?, updated_by_name = ?, reviewed_by = ?, reviewed_by_name = ?,
			    review_comment = ?, updated_at = ?
			WHERE id = ?`,
			nextText, string(pOutJSON), nextStatus, u.SourceRev, u.SourceText, nextVer,
			string(qaOutJSON), qaRes.HardErrors, qaRes.SoftWarnings, waiver,
			updatedBy, updatedByName, reviewedBy, reviewedByName, reviewComment, now, trID,
		)
	}
	if err != nil {
		return nil, err
	}

	// Write translation history
	note := reviewComment
	if note == "" && waiver != "" {
		note = "Waiver: " + waiver
	}
	_, err = tx.Exec(`
		INSERT INTO translation_history (
			id, translation_id, unit_id, locale, prev_status, next_status,
			prev_text, next_text, note, actor_id, actor_name, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		newID("his"), trID, unitID, locale, cur.Status, nextStatus,
		cur.Text, nextText, note, actor.ID, actor.Nickname, now,
	)
	if err != nil {
		return nil, err
	}

	// Approved translations feed strictly project-scoped Translation Memory!
	if nextStatus == "approved" && strings.TrimSpace(nextText) != "" && strings.TrimSpace(u.SourceText) != "" {
		_, err = tx.Exec(`
			INSERT INTO tm_entries (
				id, project_id, source_locale, target_locale, source_text, target_text,
				origin_key_path, origin_component, usage_count, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
			ON CONFLICT(project_id, source_locale, target_locale, source_text) DO UPDATE SET
				target_text = excluded.target_text,
				origin_key_path = excluded.origin_key_path,
				origin_component = excluded.origin_component,
				usage_count = tm_entries.usage_count + 1,
				updated_at = excluded.updated_at`,
			newID("tme"), u.ProjectID, proj.SourceLocale, locale, u.SourceText, nextText,
			u.KeyPath, u.ComponentName, now,
		)
		if err != nil {
			return nil, err
		}
	}

	s.logAuditTx(tx, u.ProjectID, "translation", trID, action, actor,
		fmt.Sprintf("%s [%s] %s -> %s", u.KeyPath, locale, cur.Status, nextStatus))

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &model.Translation{
		ID:               trID,
		UnitID:           unitID,
		ProjectID:        u.ProjectID,
		Locale:           locale,
		Text:             nextText,
		PluralForms:      nextPlurals,
		Status:           nextStatus,
		SourceRevAtEdit:  u.SourceRev,
		BaseSourceText:   u.SourceText,
		Version:          nextVer,
		QAIssues:         qaRes.Issues,
		HardErrorCount:   qaRes.HardErrors,
		SoftWarningCount: qaRes.SoftWarnings,
		WaiverReason:     waiver,
		AssigneeID:       cur.AssigneeID,
		AssigneeName:     cur.AssigneeName,
		UpdatedBy:        updatedBy,
		UpdatedByName:    updatedByName,
		ReviewedBy:       reviewedBy,
		ReviewedByName:   reviewedByName,
		ReviewComment:    reviewComment,
		UpdatedAt:        now,
	}, nil
}

// BatchClaim assigns a list of unit IDs for a locale to a target assignee (or self).
func (s *Store) BatchClaim(actor *model.User, projectID, locale string, unitIDs []string, assigneeID int64, assigneeName string) (int, error) {
	if len(unitIDs) == 0 || locale == "" {
		return 0, fmt.Errorf("%w: unitIds and locale are required", ErrValidation)
	}
	if assigneeID <= 0 {
		assigneeID = actor.ID
		assigneeName = actor.Nickname
	}
	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	count := 0
	for _, uid := range unitIDs {
		var uProj string
		if err := tx.QueryRow(`SELECT project_id FROM units WHERE id = ?`, uid).Scan(&uProj); err != nil || uProj != projectID {
			continue
		}
		_, err := tx.Exec(`
			INSERT INTO translations (
				id, unit_id, project_id, locale, text, plural_forms_json, status,
				source_rev_at_edit, base_source_text, version, qa_issues_json,
				hard_error_count, soft_warning_count, waiver_reason,
				assignee_id, assignee_name, updated_at
			) VALUES (?, ?, ?, ?, '', '{}', 'untranslated', 0, '', 1, '[]', 0, 0, '', ?, ?, ?)
			ON CONFLICT(unit_id, locale) DO UPDATE SET
				assignee_id = excluded.assignee_id,
				assignee_name = excluded.assignee_name,
				updated_at = excluded.updated_at`,
			newID("trn"), uid, projectID, locale, assigneeID, assigneeName, now,
		)
		if err != nil {
			return 0, err
		}
		count++
	}
	s.logAuditTx(tx, projectID, "translation", locale, "batch_claim", actor,
		fmt.Sprintf("Assigned %d units in %s to %s", count, locale, assigneeName))
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return count, nil
}

// --- History & Comments ---

func (s *Store) ListTranslationHistory(unitID, locale string) ([]model.TranslationHistory, error) {
	rows, err := s.db.Query(`
		SELECT id, translation_id, unit_id, locale, prev_status, next_status,
		       prev_text, next_text, note, actor_id, actor_name, created_at
		FROM translation_history
		WHERE unit_id = ? AND (? = '' OR locale = ?)
		ORDER BY created_at DESC LIMIT 50`, unitID, locale, locale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.TranslationHistory{}
	for rows.Next() {
		var h model.TranslationHistory
		if err := rows.Scan(&h.ID, &h.TranslationID, &h.UnitID, &h.Locale, &h.PrevStatus,
			&h.NextStatus, &h.PrevText, &h.NextText, &h.Note, &h.ActorID, &h.ActorName, &h.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, nil
}

func (s *Store) ListUnitComments(unitID string) ([]model.UnitComment, error) {
	rows, err := s.db.Query(`
		SELECT id, unit_id, locale, author_id, author_name, body, created_at
		FROM unit_comments WHERE unit_id = ? ORDER BY created_at ASC`, unitID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.UnitComment{}
	for rows.Next() {
		var c model.UnitComment
		if err := rows.Scan(&c.ID, &c.UnitID, &c.Locale, &c.AuthorID, &c.AuthorName, &c.Body, &c.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

func (s *Store) AddUnitComment(actor *model.User, unitID, locale, body string) (*model.UnitComment, error) {
	body = strings.TrimSpace(body)
	if body == "" {
		return nil, fmt.Errorf("%w: comment body is required", ErrValidation)
	}
	u, err := s.GetUnit(unitID)
	if err != nil {
		return nil, err
	}
	now := nowUTC()
	id := newID("cmt")
	_, err = s.db.Exec(`
		INSERT INTO unit_comments (id, unit_id, locale, author_id, author_name, body, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		id, unitID, strings.TrimSpace(locale), actor.ID, actor.Nickname, body, now,
	)
	if err != nil {
		return nil, err
	}
	s.logAudit(u.ProjectID, "comment", id, "create", actor, fmt.Sprintf("Commented on %s", u.KeyPath))
	return &model.UnitComment{
		ID:         id,
		UnitID:     unitID,
		Locale:     strings.TrimSpace(locale),
		AuthorID:   actor.ID,
		AuthorName: actor.Nickname,
		Body:       body,
		CreatedAt:  now,
	}, nil
}

// --- Glossary ---

func (s *Store) ListGlossary(projectID, locale, q string) ([]model.GlossaryTerm, error) {
	where := []string{"project_id = ?"}
	args := []any{projectID}
	if locale != "" && locale != "all" {
		where = append(where, "(target_locale = '*' OR target_locale = ?)")
		args = append(args, locale)
	}
	if qq := strings.TrimSpace(q); qq != "" {
		like := "%" + qq + "%"
		where = append(where, "(term LIKE ? OR translation LIKE ? OR description LIKE ?)")
		args = append(args, like, like, like)
	}
	rows, err := s.db.Query(fmt.Sprintf(`
		SELECT id, project_id, term, target_locale, translation, description,
		       do_not_translate, forbidden, created_by, created_at, updated_at
		FROM glossary_terms WHERE %s ORDER BY term ASC`, strings.Join(where, " AND ")), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.GlossaryTerm{}
	for rows.Next() {
		var g model.GlossaryTerm
		var dnt, forb int
		if err := rows.Scan(&g.ID, &g.ProjectID, &g.Term, &g.TargetLocale, &g.Translation,
			&g.Description, &dnt, &forb, &g.CreatedBy, &g.CreatedAt, &g.UpdatedAt); err != nil {
			return nil, err
		}
		g.DoNotTranslate = dnt != 0
		g.Forbidden = forb != 0
		out = append(out, g)
	}
	return out, nil
}

type GlossaryInput struct {
	Term           string `json:"term"`
	TargetLocale   string `json:"targetLocale"`
	Translation    string `json:"translation"`
	Description    string `json:"description"`
	DoNotTranslate bool   `json:"doNotTranslate"`
	Forbidden      bool   `json:"forbidden"`
}

func (s *Store) CreateGlossaryTerm(actor *model.User, projectID string, in GlossaryInput) (*model.GlossaryTerm, error) {
	term := strings.TrimSpace(in.Term)
	if term == "" {
		return nil, fmt.Errorf("%w: glossary term is required", ErrValidation)
	}
	loc := strings.TrimSpace(in.TargetLocale)
	if loc == "" {
		loc = "*"
	}
	now := nowUTC()
	id := newID("gls")
	_, err := s.db.Exec(`
		INSERT INTO glossary_terms (
			id, project_id, term, target_locale, translation, description,
			do_not_translate, forbidden, created_by, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, projectID, term, loc, strings.TrimSpace(in.Translation), strings.TrimSpace(in.Description),
		boolInt(in.DoNotTranslate), boolInt(in.Forbidden), actor.ID, now, now,
	)
	if err != nil {
		return nil, err
	}
	s.logAudit(projectID, "glossary", id, "create", actor, fmt.Sprintf("Added term %q (%s)", term, loc))
	return &model.GlossaryTerm{
		ID:             id,
		ProjectID:      projectID,
		Term:           term,
		TargetLocale:   loc,
		Translation:    strings.TrimSpace(in.Translation),
		Description:    strings.TrimSpace(in.Description),
		DoNotTranslate: in.DoNotTranslate,
		Forbidden:      in.Forbidden,
		CreatedBy:      actor.ID,
		CreatedAt:      now,
		UpdatedAt:      now,
	}, nil
}

func (s *Store) UpdateGlossaryTerm(actor *model.User, projectID, id string, in GlossaryInput) (*model.GlossaryTerm, error) {
	term := strings.TrimSpace(in.Term)
	if term == "" {
		return nil, fmt.Errorf("%w: glossary term is required", ErrValidation)
	}
	loc := strings.TrimSpace(in.TargetLocale)
	if loc == "" {
		loc = "*"
	}
	now := nowUTC()
	res, err := s.db.Exec(`
		UPDATE glossary_terms
		SET term = ?, target_locale = ?, translation = ?, description = ?,
		    do_not_translate = ?, forbidden = ?, updated_at = ?
		WHERE id = ? AND project_id = ?`,
		term, loc, strings.TrimSpace(in.Translation), strings.TrimSpace(in.Description),
		boolInt(in.DoNotTranslate), boolInt(in.Forbidden), now, id, projectID,
	)
	if err != nil {
		return nil, err
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return nil, ErrNotFound
	}
	s.logAudit(projectID, "glossary", id, "update", actor, fmt.Sprintf("Updated term %q", term))
	return &model.GlossaryTerm{
		ID:             id,
		ProjectID:      projectID,
		Term:           term,
		TargetLocale:   loc,
		Translation:    strings.TrimSpace(in.Translation),
		Description:    strings.TrimSpace(in.Description),
		DoNotTranslate: in.DoNotTranslate,
		Forbidden:      in.Forbidden,
		UpdatedAt:      now,
	}, nil
}

func (s *Store) DeleteGlossaryTerm(actor *model.User, projectID, id string) error {
	res, err := s.db.Exec(`DELETE FROM glossary_terms WHERE id = ? AND project_id = ?`, id, projectID)
	if err != nil {
		return err
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return ErrNotFound
	}
	s.logAudit(projectID, "glossary", id, "delete", actor, "Deleted glossary term")
	return nil
}

// --- Project-Isolated Translation Memory ---

func (s *Store) ListTMEntries(projectID, locale, q string) ([]model.TMEntry, error) {
	where := []string{"project_id = ?"}
	args := []any{projectID}
	if locale != "" && locale != "all" {
		where = append(where, "target_locale = ?")
		args = append(args, locale)
	}
	if qq := strings.TrimSpace(q); qq != "" {
		like := "%" + qq + "%"
		where = append(where, "(source_text LIKE ? OR target_text LIKE ? OR origin_key_path LIKE ?)")
		args = append(args, like, like, like)
	}
	rows, err := s.db.Query(fmt.Sprintf(`
		SELECT id, project_id, source_locale, target_locale, source_text, target_text,
		       origin_key_path, origin_component, usage_count, updated_at
		FROM tm_entries WHERE %s ORDER BY updated_at DESC LIMIT 200`, strings.Join(where, " AND ")), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.TMEntry{}
	for rows.Next() {
		var e model.TMEntry
		if err := rows.Scan(&e.ID, &e.ProjectID, &e.SourceLocale, &e.TargetLocale, &e.SourceText,
			&e.TargetText, &e.OriginKeyPath, &e.OriginComp, &e.UsageCount, &e.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, nil
}

// SuggestMemory searches ONLY within the given projectID & targetLocale (zero cross-project leakage!).
func (s *Store) SuggestMemory(projectID, targetLocale, sourceText string, limit int) ([]model.TMSuggestion, error) {
	sourceText = strings.TrimSpace(sourceText)
	if sourceText == "" || projectID == "" || targetLocale == "" {
		return []model.TMSuggestion{}, nil
	}
	if limit <= 0 || limit > 20 {
		limit = 5
	}
	// STRICT project isolation: WHERE project_id = ? AND target_locale = ?
	rows, err := s.db.Query(`
		SELECT id, project_id, source_text, target_text, origin_key_path, origin_component, updated_at
		FROM tm_entries
		WHERE project_id = ? AND target_locale = ?`, projectID, targetLocale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	suggestions := make([]model.TMSuggestion, 0)
	for rows.Next() {
		var id, pid, src, tgt, keyPath, compName, updatedAt string
		if err := rows.Scan(&id, &pid, &src, &tgt, &keyPath, &compName, &updatedAt); err != nil {
			return nil, err
		}
		if strings.TrimSpace(src) == sourceText {
			suggestions = append(suggestions, model.TMSuggestion{
				ID:                 id,
				ProjectID:          pid,
				SourceText:         src,
				TargetText:         tgt,
				OriginKeyPath:      keyPath,
				OriginComponent:    compName,
				Score:              1.0,
				MatchType:          "exact",
				AutoApproveAllowed: false,
				UpdatedAt:          updatedAt,
			})
			continue
		}
		score := diceSimilarity(sourceText, src)
		if score >= 0.45 {
			suggestions = append(suggestions, model.TMSuggestion{
				ID:                 id,
				ProjectID:          pid,
				SourceText:         src,
				TargetText:         tgt,
				OriginKeyPath:      keyPath,
				OriginComponent:    compName,
				Score:              math.Round(score*100) / 100,
				MatchType:          "fuzzy",
				AutoApproveAllowed: false, // Fuzzy suggestions NEVER auto-approve
				UpdatedAt:          updatedAt,
			})
		}
	}
	sort.Slice(suggestions, func(i, j int) bool {
		if suggestions[i].Score != suggestions[j].Score {
			return suggestions[i].Score > suggestions[j].Score
		}
		return suggestions[i].UpdatedAt > suggestions[j].UpdatedAt
	})
	if len(suggestions) > limit {
		suggestions = suggestions[:limit]
	}
	return suggestions, nil
}

func diceSimilarity(a, b string) float64 {
	ra := []rune(strings.ToLower(strings.TrimSpace(a)))
	rb := []rune(strings.ToLower(strings.TrimSpace(b)))
	if len(ra) == 0 || len(rb) == 0 {
		return 0
	}
	if len(ra) == 1 || len(rb) == 1 {
		if string(ra) == string(rb) {
			return 1
		}
		return 0
	}
	bigramsA := make(map[string]int, len(ra)-1)
	for i := 0; i < len(ra)-1; i++ {
		bg := string(ra[i : i+2])
		bigramsA[bg]++
	}
	overlap := 0
	for i := 0; i < len(rb)-1; i++ {
		bg := string(rb[i : i+2])
		if bigramsA[bg] > 0 {
			overlap++
			bigramsA[bg]--
		}
	}
	return (2.0 * float64(overlap)) / float64((len(ra)-1)+(len(rb)-1))
}

// --- Coverage & Releases ---

func (s *Store) GetReleaseCoverage(projectID string, filterLocales []string) (*model.ReleaseCoverageReport, error) {
	proj, err := s.GetProject(projectID)
	if err != nil {
		return nil, err
	}
	locales := proj.TargetLocales
	if len(filterLocales) > 0 {
		var kept []string
		for _, loc := range proj.TargetLocales {
			if slices.Contains(filterLocales, loc) {
				kept = append(kept, loc)
			}
		}
		locales = kept
	}

	// Load all active units
	type unitInfo struct {
		id           string
		compName     string
		keyPath      string
		sourceText   string
		pluralSource string
		maxLength    int
	}
	uRows, err := s.db.Query(`
		SELECT u.id, c.name, u.key_path, u.source_text, u.plural_source, u.max_length
		FROM units u JOIN components c ON c.id = u.component_id
		WHERE u.project_id = ? AND u.status = 'active'
		ORDER BY c.name, u.key_path`, projectID)
	if err != nil {
		return nil, err
	}
	defer uRows.Close()

	var units []unitInfo
	for uRows.Next() {
		var ui unitInfo
		if err := uRows.Scan(&ui.id, &ui.compName, &ui.keyPath, &ui.sourceText, &ui.pluralSource, &ui.maxLength); err != nil {
			return nil, err
		}
		units = append(units, ui)
	}

	// Load all translations for active units in project
	type trState struct {
		status       string
		text         string
		pluralForms  map[string]string
		hardErrors   int
		softWarnings int
	}
	trMap := make(map[string]trState) // unitID + "|" + locale
	tRows, err := s.db.Query(`
		SELECT unit_id, locale, status, text, plural_forms_json, hard_error_count, soft_warning_count
		FROM translations WHERE project_id = ?`, projectID)
	if err != nil {
		return nil, err
	}
	defer tRows.Close()
	for tRows.Next() {
		var uid, loc, st, txt, pJSON string
		var he, sw int
		if err := tRows.Scan(&uid, &loc, &st, &txt, &pJSON, &he, &sw); err != nil {
			return nil, err
		}
		var pf map[string]string
		_ = json.Unmarshal([]byte(pJSON), &pf)
		trMap[uid+"|"+loc] = trState{status: st, text: txt, pluralForms: pf, hardErrors: he, softWarnings: sw}
	}

	report := &model.ReleaseCoverageReport{
		ProjectID:        proj.ID,
		ProjectName:      proj.Name,
		SourceLocale:     proj.SourceLocale,
		FallbackPolicy:   proj.FallbackPolicy,
		TotalActiveUnits: len(units),
		Locales:          make([]model.LocaleCoverage, 0, len(locales)),
		Blockers:         []model.ReleaseBlocker{},
		CanFreezeStrict:  true,
		CanFreezeWithFB:  true,
	}

	totalApproved := 0
	totalSlots := len(units) * len(locales)

	for _, loc := range locales {
		lc := model.LocaleCoverage{
			Locale:      loc,
			TotalActive: len(units),
		}
		glossaryRules, _ := s.loadGlossaryRules(projectID, loc)

		for _, ui := range units {
			ts, ok := trMap[ui.id+"|"+loc]
			if !ok || ts.status == "untranslated" {
				lc.Untranslated++
				report.Blockers = append(report.Blockers, model.ReleaseBlocker{
					UnitID:        ui.id,
					ComponentName: ui.compName,
					KeyPath:       ui.keyPath,
					Locale:        loc,
					Status:        "untranslated",
					Reason:        "Missing translation",
				})
				report.CanFreezeStrict = false
				continue
			}

			// Re-verify live QA against current rules to guarantee no stale bypass
			qaRes := qa.Evaluate(qa.CheckInput{
				Source:        ui.sourceText,
				PluralSource:  ui.pluralSource,
				Target:        ts.text,
				PluralTargets: ts.pluralForms,
				Locale:        loc,
				MaxLength:     ui.maxLength,
				Rules:         proj.QARules,
				Glossary:      glossaryRules,
			})
			hardErrs := qaRes.HardErrors
			if ts.hardErrors > hardErrs {
				hardErrs = ts.hardErrors
			}
			lc.HardErrors += hardErrs
			lc.SoftWarnings += qaRes.SoftWarnings

			switch ts.status {
			case "approved":
				if hardErrs == 0 {
					lc.Approved++
					totalApproved++
				} else {
					lc.PendingReview++
				}
			case "pending_review":
				lc.PendingReview++
			case "draft":
				lc.Draft++
			case "needs_update":
				lc.NeedsUpdate++
			case "rejected":
				lc.Rejected++
			}

			if hardErrs > 0 {
				msg := "Hard QA error"
				if len(qaRes.Issues) > 0 {
					msg = qaRes.Issues[0].Message
				}
				report.Blockers = append(report.Blockers, model.ReleaseBlocker{
					UnitID:        ui.id,
					ComponentName: ui.compName,
					KeyPath:       ui.keyPath,
					Locale:        loc,
					Status:        ts.status,
					Reason:        msg,
					HardErrors:    hardErrs,
				})
				report.CanFreezeStrict = false
				report.CanFreezeWithFB = false
			} else if ts.status != "approved" {
				report.Blockers = append(report.Blockers, model.ReleaseBlocker{
					UnitID:        ui.id,
					ComponentName: ui.compName,
					KeyPath:       ui.keyPath,
					Locale:        loc,
					Status:        ts.status,
					Reason:        fmt.Sprintf("Translation status is '%s' (not approved)", ts.status),
				})
				report.CanFreezeStrict = false
			}
		}

		if lc.TotalActive > 0 {
			lc.CoveragePercent = round1(float64(lc.Approved) * 100.0 / float64(lc.TotalActive))
		}
		lc.ReadyForRelease = lc.HardErrors == 0 && lc.Approved == lc.TotalActive
		report.Locales = append(report.Locales, lc)
	}

	if totalSlots > 0 {
		report.OverallCoverage = round1(float64(totalApproved) * 100.0 / float64(totalSlots))
	}
	return report, nil
}

type CreateReleaseInput struct {
	VersionTag     string `json:"versionTag"`
	Notes          string `json:"notes"`
	FallbackPolicy string `json:"fallbackPolicy"` // "block" (default) | "source"
}

func (s *Store) CreateAndFreezeRelease(actor *model.User, projectID string, in CreateReleaseInput) (*model.Release, error) {
	tag := strings.TrimSpace(in.VersionTag)
	if tag == "" {
		return nil, fmt.Errorf("%w: versionTag is required", ErrValidation)
	}
	proj, err := s.GetProject(projectID)
	if err != nil {
		return nil, err
	}
	fb := strings.TrimSpace(in.FallbackPolicy)
	if fb == "" {
		fb = proj.FallbackPolicy
	}
	if fb != "block" && fb != "source" {
		fb = "block"
	}

	cov, err := s.GetReleaseCoverage(projectID, nil)
	if err != nil {
		return nil, err
	}

	// Hard QA errors ALWAYS block release regardless of fallback policy
	var hardBlockers []model.ReleaseBlocker
	for _, b := range cov.Blockers {
		if b.HardErrors > 0 {
			hardBlockers = append(hardBlockers, b)
		}
	}
	if len(hardBlockers) > 0 {
		return nil, &ReleaseBlockedError{
			Message:  fmt.Sprintf("Release blocked by %d hard QA error(s) across translations.", len(hardBlockers)),
			Blockers: hardBlockers,
		}
	}
	if fb == "block" && !cov.CanFreezeStrict {
		return nil, &ReleaseBlockedError{
			Message:  fmt.Sprintf("Release blocked by %d untranslated or unapproved item(s). Complete reviews or explicitly select source fallback.", len(cov.Blockers)),
			Blockers: cov.Blockers,
		}
	}

	// Snapshot all approved translations (and source fallback if configured; NEVER empty strings)
	snap, err := s.buildReleaseSnapshot(projectID, proj.TargetLocales, fb)
	if err != nil {
		return nil, err
	}
	snapJSON, _ := json.Marshal(snap)
	statsJSON, _ := json.Marshal(cov.Locales)
	now := nowUTC()
	id := newID("rel")

	_, err = s.db.Exec(`
		INSERT INTO releases (
			id, project_id, version_tag, notes, fallback_policy, frozen,
			overall_coverage, locale_stats_json, snapshot_json,
			created_by, created_by_name, created_at
		) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
		id, projectID, tag, strings.TrimSpace(in.Notes), fb,
		cov.OverallCoverage, string(statsJSON), string(snapJSON),
		actor.ID, actor.Nickname, now,
	)
	if err != nil {
		return nil, err
	}
	s.logAudit(projectID, "release", id, "freeze", actor,
		fmt.Sprintf("Froze release %s (coverage=%.1f%%, policy=%s)", tag, cov.OverallCoverage, fb))

	return s.GetRelease(id)
}

func (s *Store) ListReleases(projectID string) ([]model.Release, error) {
	rows, err := s.db.Query(`
		SELECT id, project_id, version_tag, notes, fallback_policy, frozen,
		       overall_coverage, locale_stats_json, created_by, created_by_name, created_at
		FROM releases WHERE project_id = ? ORDER BY created_at DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Release{}
	for rows.Next() {
		var r model.Release
		var frozenInt int
		var statsJSON string
		if err := rows.Scan(&r.ID, &r.ProjectID, &r.VersionTag, &r.Notes, &r.FallbackPolicy,
			&frozenInt, &r.OverallCoverage, &statsJSON, &r.CreatedBy, &r.CreatedByName, &r.CreatedAt); err != nil {
			return nil, err
		}
		r.Frozen = frozenInt != 0
		_ = json.Unmarshal([]byte(statsJSON), &r.LocaleStats)
		out = append(out, r)
	}
	return out, nil
}

func (s *Store) GetRelease(releaseID string) (*model.Release, error) {
	var r model.Release
	var frozenInt int
	var statsJSON string
	err := s.db.QueryRow(`
		SELECT id, project_id, version_tag, notes, fallback_policy, frozen,
		       overall_coverage, locale_stats_json, snapshot_json, created_by, created_by_name, created_at
		FROM releases WHERE id = ?`, releaseID).
		Scan(&r.ID, &r.ProjectID, &r.VersionTag, &r.Notes, &r.FallbackPolicy,
			&frozenInt, &r.OverallCoverage, &statsJSON, &r.SnapshotJSON,
			&r.CreatedBy, &r.CreatedByName, &r.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	r.Frozen = frozenInt != 0
	_ = json.Unmarshal([]byte(statsJSON), &r.LocaleStats)
	return &r, nil
}

// UpdateRelease refuses mutations on frozen releases.
func (s *Store) UpdateRelease(releaseID string) error {
	r, err := s.GetRelease(releaseID)
	if err != nil {
		return err
	}
	if r.Frozen {
		return ErrReleaseFrozen
	}
	return nil
}

// --- Dashboard & Audit ---

func (s *Store) GetDashboard(user *model.User) (*model.DashboardStats, error) {
	projects, err := s.ListProjects(user)
	if err != nil {
		return nil, err
	}
	st := &model.DashboardStats{
		ProjectCount: len(projects),
	}
	if len(projects) == 0 {
		return st, nil
	}
	var totalSlots int
	for _, p := range projects {
		st.TotalActiveUnits += p.UnitCount
		totalSlots += p.UnitCount * len(p.TargetLocales)

		var app, pend, need, hard, rels int
		_ = s.db.QueryRow(`
			SELECT
				COALESCE(SUM(CASE WHEN t.status = 'approved' AND t.hard_error_count = 0 THEN 1 ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN t.status = 'pending_review' THEN 1 ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN t.status = 'needs_update' THEN 1 ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN t.hard_error_count > 0 THEN 1 ELSE 0 END), 0)
			FROM translations t
			JOIN units u ON u.id = t.unit_id AND u.status = 'active'
			WHERE t.project_id = ?`, p.ID).Scan(&app, &pend, &need, &hard)
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM releases WHERE project_id = ? AND frozen = 1`, p.ID).Scan(&rels)
		st.ApprovedCount += app
		st.PendingReview += pend
		st.NeedsUpdate += need
		st.HardErrorCount += hard
		st.FrozenReleases += rels
	}
	if totalSlots > 0 {
		st.OverallCoverage = round1(float64(st.ApprovedCount) * 100.0 / float64(totalSlots))
	}
	return st, nil
}

func (s *Store) ListAuditEvents(projectID string, limit int) ([]model.AuditEvent, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	rows, err := s.db.Query(`
		SELECT id, project_id, entity_type, entity_id, action, actor_id, actor_name, detail, created_at
		FROM audit_events WHERE project_id = ? ORDER BY created_at DESC LIMIT ?`, projectID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.AuditEvent{}
	for rows.Next() {
		var e model.AuditEvent
		if err := rows.Scan(&e.ID, &e.ProjectID, &e.EntityType, &e.EntityID, &e.Action,
			&e.ActorID, &e.ActorName, &e.Detail, &e.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, nil
}

// --- Internal helpers ---

func (s *Store) logAudit(projectID, entityType, entityID, action string, actor *model.User, detail string) {
	var aid int64
	var aname string
	if actor != nil {
		aid = actor.ID
		aname = actor.Nickname
	}
	_, _ = s.db.Exec(`
		INSERT INTO audit_events (id, project_id, entity_type, entity_id, action, actor_id, actor_name, detail, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		newID("aud"), projectID, entityType, entityID, action, aid, aname, detail, nowUTC(),
	)
}

func (s *Store) logAuditTx(tx *sql.Tx, projectID, entityType, entityID, action string, actor *model.User, detail string) {
	var aid int64
	var aname string
	if actor != nil {
		aid = actor.ID
		aname = actor.Nickname
	}
	_, _ = tx.Exec(`
		INSERT INTO audit_events (id, project_id, entity_type, entity_id, action, actor_id, actor_name, detail, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		newID("aud"), projectID, entityType, entityID, action, aid, aname, detail, nowUTC(),
	)
}

func scanProject(rows *sql.Rows) (model.Project, error) {
	var p model.Project
	var tJSON, rJSON string
	err := rows.Scan(&p.ID, &p.Slug, &p.Name, &p.Description, &p.Branch, &p.SourceLocale,
		&tJSON, &p.FallbackPolicy, &p.DepartmentID, &p.NotifyDialogID, &p.DueDate,
		&rJSON, &p.CreatedBy, &p.CreatedAt, &p.UpdatedAt)
	if err != nil {
		return p, err
	}
	_ = json.Unmarshal([]byte(tJSON), &p.TargetLocales)
	p.TargetLocales = nonNilSlice(p.TargetLocales)
	p.QARules = qa.DefaultRuleConfig()
	_ = json.Unmarshal([]byte(rJSON), &p.QARules)
	return p, nil
}

func scanProjectRow(row *sql.Row) (model.Project, error) {
	var p model.Project
	var tJSON, rJSON string
	err := row.Scan(&p.ID, &p.Slug, &p.Name, &p.Description, &p.Branch, &p.SourceLocale,
		&tJSON, &p.FallbackPolicy, &p.DepartmentID, &p.NotifyDialogID, &p.DueDate,
		&rJSON, &p.CreatedBy, &p.CreatedAt, &p.UpdatedAt)
	if err != nil {
		return p, err
	}
	_ = json.Unmarshal([]byte(tJSON), &p.TargetLocales)
	p.TargetLocales = nonNilSlice(p.TargetLocales)
	p.QARules = qa.DefaultRuleConfig()
	_ = json.Unmarshal([]byte(rJSON), &p.QARules)
	return p, nil
}

func normalizeSlug(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	var b strings.Builder
	prevDash := false
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if (r == '-' || r == '_' || r == ' ') && !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	return strings.Trim(b.String(), "-")
}

func cleanLocales(in []string, exclude string) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0, len(in))
	for _, loc := range in {
		loc = strings.TrimSpace(loc)
		if loc == "" || loc == exclude {
			continue
		}
		if _, ok := seen[loc]; ok {
			continue
		}
		seen[loc] = struct{}{}
		out = append(out, loc)
	}
	return out
}

func nonNilSlice(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}
