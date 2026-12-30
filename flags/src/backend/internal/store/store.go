package store

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"time"

	"dootask-flags/internal/eval"

	_ "modernc.org/sqlite"
)

var (
	ErrNotFound          = errors.New("not found")
	ErrAlreadyExists     = errors.New("already exists")
	ErrCycleDetected     = errors.New("prerequisite cycle detected")
	ErrSelfApproval      = errors.New("author cannot self-approve production change")
	ErrOverlapSchedule   = errors.New("rollout schedule overlaps existing window")
	ErrInvalidState      = errors.New("invalid state transition")
	ErrValidation        = errors.New("validation error")
)

type Store struct {
	db *sql.DB
}

func Open(dataDir string) (*Store, error) {
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, fmt.Errorf("mkdir data dir: %w", err)
	}
	dbPath := filepath.Join(dataDir, "flags.db")
	dsn := fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)", dbPath)
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	db.SetMaxOpenConns(4)
	db.SetMaxIdleConns(4)
	if err := db.Ping(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}
	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return s, nil
}

func (s *Store) Close() error {
	if s.db != nil {
		return s.db.Close()
	}
	return nil
}

func (s *Store) migrate() error {
	schema := `
CREATE TABLE IF NOT EXISTS environments (
	key TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	require_review INTEGER NOT NULL DEFAULT 0,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flags (
	id TEXT PRIMARY KEY,
	key TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	type TEXT NOT NULL DEFAULT 'boolean',
	variants_json TEXT NOT NULL DEFAULT '[]',
	default_variant TEXT NOT NULL DEFAULT 'false',
	off_variant TEXT NOT NULL DEFAULT 'false',
	owner_userid INTEGER NOT NULL DEFAULT 0,
	owner_name TEXT NOT NULL DEFAULT '',
	purpose TEXT NOT NULL DEFAULT '',
	cleanup_date TEXT NOT NULL DEFAULT '',
	tags_json TEXT NOT NULL DEFAULT '[]',
	archived INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flag_env_states (
	flag_key TEXT NOT NULL,
	env_key TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'draft',
	enabled INTEGER NOT NULL DEFAULT 0,
	kill_switch INTEGER NOT NULL DEFAULT 0,
	default_variant TEXT NOT NULL DEFAULT 'false',
	off_variant TEXT NOT NULL DEFAULT 'false',
	prerequisites_json TEXT NOT NULL DEFAULT '[]',
	excluded_subjects_json TEXT NOT NULL DEFAULT '[]',
	rules_json TEXT NOT NULL DEFAULT '[]',
	current_revision INTEGER NOT NULL DEFAULT 1,
	updated_by INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	PRIMARY KEY (flag_key, env_key),
	FOREIGN KEY (flag_key) REFERENCES flags(key) ON DELETE CASCADE,
	FOREIGN KEY (env_key) REFERENCES environments(key) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_flag_env_status ON flag_env_states(env_key, status, updated_at);

CREATE TABLE IF NOT EXISTS segments (
	key TEXT NOT NULL,
	env_key TEXT NOT NULL,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	match_mode TEXT NOT NULL DEFAULT 'all',
	conditions_json TEXT NOT NULL DEFAULT '[]',
	included_subjects_json TEXT NOT NULL DEFAULT '[]',
	excluded_subjects_json TEXT NOT NULL DEFAULT '[]',
	version INTEGER NOT NULL DEFAULT 1,
	updated_by INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	PRIMARY KEY (key, env_key),
	FOREIGN KEY (env_key) REFERENCES environments(key) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS revisions (
	id TEXT PRIMARY KEY,
	env_key TEXT NOT NULL,
	flag_key TEXT NOT NULL,
	revision INTEGER NOT NULL,
	status TEXT NOT NULL,
	change_type TEXT NOT NULL DEFAULT 'publish',
	summary TEXT NOT NULL DEFAULT '',
	snapshot_json TEXT NOT NULL,
	diff_json TEXT NOT NULL DEFAULT '[]',
	impact_preview_json TEXT NOT NULL DEFAULT '[]',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	reviewed_by INTEGER NOT NULL DEFAULT 0,
	reviewed_by_name TEXT NOT NULL DEFAULT '',
	review_comment TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	reviewed_at TEXT NOT NULL DEFAULT '',
	published_at TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_revisions_env_flag ON revisions(env_key, flag_key, revision DESC);
CREATE INDEX IF NOT EXISTS idx_revisions_status ON revisions(env_key, status, created_at DESC);

CREATE TABLE IF NOT EXISTS rollout_steps (
	id TEXT PRIMARY KEY,
	env_key TEXT NOT NULL,
	flag_key TEXT NOT NULL,
	target_revision INTEGER NOT NULL,
	rule_id TEXT NOT NULL,
	target_percentage REAL NOT NULL,
	scheduled_at TEXT NOT NULL,
	window_end_at TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'pending',
	cancel_reason TEXT NOT NULL DEFAULT '',
	created_by INTEGER NOT NULL DEFAULT 0,
	executed_at TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rollout_due ON rollout_steps(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_rollout_env_flag ON rollout_steps(env_key, flag_key, scheduled_at);

CREATE TABLE IF NOT EXISTS client_tokens (
	id TEXT PRIMARY KEY,
	env_key TEXT NOT NULL,
	name TEXT NOT NULL,
	token_prefix TEXT NOT NULL,
	token_hash TEXT NOT NULL UNIQUE,
	scope TEXT NOT NULL DEFAULT 'server_snapshot',
	allowed_flags_json TEXT NOT NULL DEFAULT '[]',
	last_used_at TEXT NOT NULL DEFAULT '',
	last_etag TEXT NOT NULL DEFAULT '',
	revoked_at TEXT NOT NULL DEFAULT '',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_client_tokens_env ON client_tokens(env_key, revoked_at);

CREATE TABLE IF NOT EXISTS pull_stats (
	id TEXT PRIMARY KEY,
	env_key TEXT NOT NULL,
	token_id TEXT NOT NULL,
	client_name TEXT NOT NULL DEFAULT '',
	etag TEXT NOT NULL DEFAULT '',
	not_modified INTEGER NOT NULL DEFAULT 0,
	pulled_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pull_stats_env_time ON pull_stats(env_key, pulled_at DESC);

CREATE TABLE IF NOT EXISTS eval_stats (
	env_key TEXT NOT NULL,
	flag_key TEXT NOT NULL,
	variant_key TEXT NOT NULL,
	bucket_date TEXT NOT NULL,
	hit_count INTEGER NOT NULL DEFAULT 0,
	last_hit_at TEXT NOT NULL,
	PRIMARY KEY (env_key, flag_key, variant_key, bucket_date)
);

CREATE TABLE IF NOT EXISTS audit_events (
	id TEXT PRIMARY KEY,
	env_key TEXT NOT NULL,
	entity_type TEXT NOT NULL,
	entity_key TEXT NOT NULL,
	action TEXT NOT NULL,
	actor_userid INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	before_json TEXT NOT NULL DEFAULT '',
	after_json TEXT NOT NULL DEFAULT '',
	reason TEXT NOT NULL DEFAULT '',
	request_id TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_env_time ON audit_events(env_key, created_at DESC);

CREATE TABLE IF NOT EXISTS templates (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	type TEXT NOT NULL DEFAULT 'boolean',
	variants_json TEXT NOT NULL DEFAULT '[]',
	default_variant TEXT NOT NULL DEFAULT 'false',
	off_variant TEXT NOT NULL DEFAULT 'false',
	rules_json TEXT NOT NULL DEFAULT '[]',
	tags_json TEXT NOT NULL DEFAULT '[]',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
	key TEXT PRIMARY KEY,
	payload_hash TEXT NOT NULL,
	status_code INTEGER NOT NULL,
	response_json TEXT NOT NULL,
	created_at TEXT NOT NULL
);
`
	if _, err := s.db.Exec(schema); err != nil {
		return err
	}

	// Ensure built-in environments exist
	now := NowUTC()
	envs := []Environment{
		{Key: "dev", Name: "Development", Description: "Local and integration testing environment", RequireReview: false, SortOrder: 1, CreatedAt: now},
		{Key: "staging", Name: "Staging", Description: "Pre-production verification environment", RequireReview: false, SortOrder: 2, CreatedAt: now},
		{Key: "prod", Name: "Production", Description: "Live production environment (dual-person review enforced)", RequireReview: true, SortOrder: 3, CreatedAt: now},
	}
	for _, e := range envs {
		_, err := s.db.Exec(`INSERT OR IGNORE INTO environments(key, name, description, require_review, sort_order, created_at) VALUES(?, ?, ?, ?, ?, ?)`,
			e.Key, e.Name, e.Description, boolToInt(e.RequireReview), e.SortOrder, e.CreatedAt)
		if err != nil {
			return err
		}
	}
	return nil
}

func NowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func NewID(prefix string) string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return prefix + "_" + hex.EncodeToString(b)
}

func HashToken(plain string) string {
	sum := sha256.Sum256([]byte(plain))
	return hex.EncodeToString(sum[:])
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func (s *Store) ListEnvironments() ([]Environment, error) {
	rows, err := s.db.Query(`SELECT key, name, description, require_review, sort_order, created_at FROM environments ORDER BY sort_order ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Environment
	for rows.Next() {
		var e Environment
		var req int
		if err := rows.Scan(&e.Key, &e.Name, &e.Description, &req, &e.SortOrder, &e.CreatedAt); err != nil {
			return nil, err
		}
		e.RequireReview = req != 0
		out = append(out, e)
	}
	return out, rows.Err()
}

func (s *Store) GetEnvironment(envKey string) (*Environment, error) {
	var e Environment
	var req int
	err := s.db.QueryRow(`SELECT key, name, description, require_review, sort_order, created_at FROM environments WHERE key = ?`, envKey).
		Scan(&e.Key, &e.Name, &e.Description, &req, &e.SortOrder, &e.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	e.RequireReview = req != 0
	return &e, nil
}

// BuildEnvironmentSnapshot builds a complete immutable snapshot for an environment.
func (s *Store) BuildEnvironmentSnapshot(envKey string) (*eval.EnvironmentSnapshot, error) {
	snap := &eval.EnvironmentSnapshot{
		EnvKey:      envKey,
		GeneratedAt: NowUTC(),
		Flags:       make(map[string]eval.FlagConfig),
		Segments:    make(map[string]eval.Segment),
	}

	// Load segments
	segRows, err := s.db.Query(`SELECT key, name, match_mode, conditions_json, included_subjects_json, excluded_subjects_json, version FROM segments WHERE env_key = ?`, envKey)
	if err != nil {
		return nil, err
	}
	var maxVer int64
	for segRows.Next() {
		var seg eval.Segment
		var condJ, incJ, excJ string
		var ver int64
		if err := segRows.Scan(&seg.Key, &seg.Name, &seg.MatchMode, &condJ, &incJ, &excJ, &ver); err != nil {
			segRows.Close()
			return nil, err
		}
		_ = json.Unmarshal([]byte(condJ), &seg.Conditions)
		_ = json.Unmarshal([]byte(incJ), &seg.IncludedSubjects)
		_ = json.Unmarshal([]byte(excJ), &seg.ExcludedSubjects)
		snap.Segments[seg.Key] = seg
		maxVer += ver
	}
	segRows.Close()

	// Load flags + env states
	rows, err := s.db.Query(`
		SELECT f.key, f.type, f.variants_json, f.archived,
		       e.status, e.enabled, e.kill_switch, e.default_variant, e.off_variant,
		       e.prerequisites_json, e.excluded_subjects_json, e.rules_json, e.current_revision
		FROM flags f
		JOIN flag_env_states e ON f.key = e.flag_key
		WHERE e.env_key = ? AND f.archived = 0
	`, envKey)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var fc eval.FlagConfig
		var varJ, preJ, excJ, rulesJ string
		var archived, enabled, killSwitch int
		if err := rows.Scan(&fc.Key, &fc.Type, &varJ, &archived, &fc.Status, &enabled, &killSwitch,
			&fc.DefaultVariant, &fc.OffVariant, &preJ, &excJ, &rulesJ, &fc.Revision); err != nil {
			return nil, err
		}
		fc.Enabled = enabled != 0
		fc.KillSwitch = killSwitch != 0
		_ = json.Unmarshal([]byte(varJ), &fc.Variants)
		_ = json.Unmarshal([]byte(preJ), &fc.Prerequisites)
		_ = json.Unmarshal([]byte(excJ), &fc.ExcludedSubjects)
		_ = json.Unmarshal([]byte(rulesJ), &fc.Rules)
		snap.Flags[fc.Key] = fc
		maxVer += int64(fc.Revision)
	}
	snap.Version = maxVer
	return snap, rows.Err()
}

// ValidatePrerequisites checks that setting flagKey's prerequisites in envKey does not create a cycle.
func (s *Store) ValidatePrerequisites(envKey, flagKey string, newPrereqs []eval.Prerequisite) error {
	rows, err := s.db.Query(`SELECT flag_key, prerequisites_json FROM flag_env_states WHERE env_key = ?`, envKey)
	if err != nil {
		return err
	}
	defer rows.Close()

	graph := make(map[string][]string)
	known := make(map[string]bool)
	for rows.Next() {
		var fk, preJ string
		if err := rows.Scan(&fk, &preJ); err != nil {
			return err
		}
		known[fk] = true
		var pres []eval.Prerequisite
		_ = json.Unmarshal([]byte(preJ), &pres)
		deps := make([]string, 0, len(pres))
		for _, p := range pres {
			deps = append(deps, p.FlagKey)
		}
		graph[fk] = deps
	}
	if err := rows.Err(); err != nil {
		return err
	}

	known[flagKey] = true
	nextDeps := make([]string, 0, len(newPrereqs))
	for _, p := range newPrereqs {
		pk := strings.TrimSpace(p.FlagKey)
		if pk == "" {
			continue
		}
		if pk == flagKey {
			return fmt.Errorf("%w: %s -> %s", ErrCycleDetected, flagKey, pk)
		}
		if !known[pk] {
			return fmt.Errorf("%w: prerequisite flag %q does not exist", ErrValidation, pk)
		}
		nextDeps = append(nextDeps, pk)
	}
	graph[flagKey] = nextDeps

	if cycle := eval.DetectCycle(graph); cycle != nil {
		return fmt.Errorf("%w: %s", ErrCycleDetected, strings.Join(cycle, " -> "))
	}
	return nil
}

type CreateFlagInput struct {
	Key            string
	Name           string
	Description    string
	Type           string
	Variants       []eval.Variant
	DefaultVariant string
	OffVariant     string
	OwnerUserID    int
	OwnerName      string
	Purpose        string
	CleanupDate    string
	Tags           []string
	Prerequisites  []eval.Prerequisite
	Rules          []eval.Rule
	CreatedBy      int
	CreatedByName  string
}

func (s *Store) CreateFlag(in CreateFlagInput) (*FlagRecord, error) {
	in.Key = strings.TrimSpace(in.Key)
	in.Name = strings.TrimSpace(in.Name)
	if in.Key == "" || in.Name == "" {
		return nil, fmt.Errorf("%w: key and name are required", ErrValidation)
	}
	if in.Type != "multivariate" {
		in.Type = "boolean"
	}
	if in.Type == "boolean" && len(in.Variants) == 0 {
		in.Variants = []eval.Variant{
			{Key: "true", Value: true, Description: "Enabled"},
			{Key: "false", Value: false, Description: "Disabled"},
		}
		if in.DefaultVariant == "" {
			in.DefaultVariant = "false"
		}
		if in.OffVariant == "" {
			in.OffVariant = "false"
		}
	} else if len(in.Variants) > 0 {
		if in.DefaultVariant == "" {
			in.DefaultVariant = in.Variants[0].Key
		}
		if in.OffVariant == "" {
			in.OffVariant = in.DefaultVariant
		}
	}
	if in.Tags == nil {
		in.Tags = []string{}
	}
	if in.Prerequisites == nil {
		in.Prerequisites = []eval.Prerequisite{}
	}
	if in.Rules == nil {
		in.Rules = []eval.Rule{}
	}

	// Validate prerequisites against dev env (initial creation)
	if len(in.Prerequisites) > 0 {
		if err := s.ValidatePrerequisites("dev", in.Key, in.Prerequisites); err != nil {
			return nil, err
		}
	}

	now := NowUTC()
	id := NewID("flg")

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`
		INSERT INTO flags(id, key, name, description, type, variants_json, default_variant, off_variant,
		                  owner_userid, owner_name, purpose, cleanup_date, tags_json, archived, created_by, created_at, updated_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
	`, id, in.Key, in.Name, in.Description, in.Type, mustJSON(in.Variants), in.DefaultVariant, in.OffVariant,
		in.OwnerUserID, in.OwnerName, in.Purpose, in.CleanupDate, mustJSON(in.Tags), in.CreatedBy, now, now)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return nil, ErrAlreadyExists
		}
		return nil, err
	}

	// Create env states for dev, staging, prod
	for _, envKey := range []string{"dev", "staging", "prod"} {
		rules := in.Rules
		prereqs := in.Prerequisites
		if envKey == "prod" {
			// Prod starts clean draft disabled until explicitly published & reviewed
			rules = []eval.Rule{}
		}
		_, err = tx.Exec(`
			INSERT INTO flag_env_states(flag_key, env_key, status, enabled, kill_switch, default_variant, off_variant,
			                            prerequisites_json, excluded_subjects_json, rules_json, current_revision, updated_by, updated_at)
			VALUES(?, ?, 'draft', 0, 0, ?, ?, ?, '[]', ?, 1, ?, ?)
		`, in.Key, envKey, in.DefaultVariant, in.OffVariant, mustJSON(prereqs), mustJSON(rules), in.CreatedBy, now)
		if err != nil {
			return nil, err
		}
	}

	s.insertAuditTx(tx, "dev", "flag", in.Key, "create", in.CreatedBy, in.CreatedByName, "", mustJSON(in), "Created feature flag", "")

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetFlag(in.Key, "dev")
}

func (s *Store) UpdateFlagMeta(key string, name, description string, ownerUserID int, ownerName, purpose, cleanupDate string, tags []string, variants []eval.Variant, actorID int, actorName string) (*FlagRecord, error) {
	now := NowUTC()
	if tags == nil {
		tags = []string{}
	}
	res, err := s.db.Exec(`
		UPDATE flags SET name = ?, description = ?, owner_userid = ?, owner_name = ?, purpose = ?, cleanup_date = ?, tags_json = ?,
		                 variants_json = CASE WHEN ? != '[]' THEN ? ELSE variants_json END, updated_at = ?
		WHERE key = ?
	`, strings.TrimSpace(name), description, ownerUserID, ownerName, purpose, cleanupDate, mustJSON(tags), mustJSON(variants), mustJSON(variants), now, key)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, ErrNotFound
	}
	_ = s.RecordAudit("all", "flag", key, "update_meta", actorID, actorName, "", mustJSON(map[string]any{
		"name": name, "ownerUserid": ownerUserID, "cleanupDate": cleanupDate,
	}), "Updated flag metadata", "")
	return s.GetFlag(key, "prod")
}

func (s *Store) ListFlags(envKey, query, status, flagType string, cleanupSoonOnly, includeArchived bool) ([]FlagRecord, error) {
	sqlStr := `
		SELECT f.id, f.key, f.name, f.description, f.type, f.variants_json, f.default_variant, f.off_variant,
		       f.owner_userid, f.owner_name, f.purpose, f.cleanup_date, f.tags_json, f.archived, f.created_by, f.created_at, f.updated_at,
		       e.status, e.enabled, e.kill_switch, e.default_variant, e.off_variant,
		       e.prerequisites_json, e.excluded_subjects_json, e.rules_json, e.current_revision, e.updated_by, e.updated_at
		FROM flags f
		JOIN flag_env_states e ON f.key = e.flag_key
		WHERE e.env_key = ?
	`
	args := []any{envKey}
	if !includeArchived {
		sqlStr += ` AND f.archived = 0`
	}
	if status != "" && status != "all" {
		sqlStr += ` AND e.status = ?`
		args = append(args, status)
	}
	if flagType != "" && flagType != "all" {
		sqlStr += ` AND f.type = ?`
		args = append(args, flagType)
	}
	if q := strings.TrimSpace(query); q != "" {
		like := "%" + strings.ToLower(q) + "%"
		sqlStr += ` AND (LOWER(f.key) LIKE ? OR LOWER(f.name) LIKE ? OR LOWER(f.purpose) LIKE ? OR LOWER(f.tags_json) LIKE ?)`
		args = append(args, like, like, like, like)
	}
	sqlStr += ` ORDER BY e.kill_switch DESC, f.updated_at DESC, f.key ASC`

	rows, err := s.db.Query(sqlStr, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	cutoffCleanup := time.Now().UTC().AddDate(0, 0, 14).Format("2006-01-02")
	out := make([]FlagRecord, 0)
	for rows.Next() {
		f, err := scanFlagWithEnv(rows, envKey)
		if err != nil {
			rows.Close()
			return nil, err
		}
		if cleanupSoonOnly {
			if f.CleanupDate == "" || f.CleanupDate > cutoffCleanup {
				continue
			}
		}
		out = append(out, f)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	// Enrich after closing primary rows cursor
	pendingMap := s.loadPendingRevisionMap(envKey)
	stepCountMap := s.loadPendingStepCountMap(envKey)
	hitMap := s.loadFlagHitTotals(envKey, 7)
	for i := range out {
		out[i].PendingRevID = pendingMap[out[i].Key]
		out[i].ActiveSteps = stepCountMap[out[i].Key]
		if st, ok := hitMap[out[i].Key]; ok {
			out[i].TotalHits7d = st.total
			out[i].LastHitAt = st.lastAt
		}
	}
	return out, nil
}

func (s *Store) GetFlag(flagKey, envKey string) (*FlagRecord, error) {
	rows, err := s.db.Query(`
		SELECT f.id, f.key, f.name, f.description, f.type, f.variants_json, f.default_variant, f.off_variant,
		       f.owner_userid, f.owner_name, f.purpose, f.cleanup_date, f.tags_json, f.archived, f.created_by, f.created_at, f.updated_at,
		       e.status, e.enabled, e.kill_switch, e.default_variant, e.off_variant,
		       e.prerequisites_json, e.excluded_subjects_json, e.rules_json, e.current_revision, e.updated_by, e.updated_at
		FROM flags f
		JOIN flag_env_states e ON f.key = e.flag_key
		WHERE f.key = ? AND e.env_key = ?
	`, flagKey, envKey)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		return nil, ErrNotFound
	}
	f, err := scanFlagWithEnv(rows, envKey)
	rows.Close()
	if err != nil {
		return nil, err
	}
	f.PendingRevID = s.loadPendingRevisionMap(envKey)[f.Key]
	f.ActiveSteps = s.loadPendingStepCountMap(envKey)[f.Key]
	if st, ok := s.loadFlagHitTotals(envKey, 7)[f.Key]; ok {
		f.TotalHits7d = st.total
		f.LastHitAt = st.lastAt
	}
	return &f, nil
}

func scanFlagWithEnv(rows *sql.Rows, envKey string) (FlagRecord, error) {
	var f FlagRecord
	var es FlagEnvState
	es.EnvKey = envKey
	var varJ, tagsJ, preJ, excJ, rulesJ string
	var archived, enabled, killSwitch int
	err := rows.Scan(
		&f.ID, &f.Key, &f.Name, &f.Description, &f.Type, &varJ, &f.DefaultVariant, &f.OffVariant,
		&f.OwnerUserID, &f.OwnerName, &f.Purpose, &f.CleanupDate, &tagsJ, &archived, &f.CreatedBy, &f.CreatedAt, &f.UpdatedAt,
		&es.Status, &enabled, &killSwitch, &es.DefaultVariant, &es.OffVariant,
		&preJ, &excJ, &rulesJ, &es.CurrentRevision, &es.UpdatedBy, &es.UpdatedAt,
	)
	if err != nil {
		return f, err
	}
	f.Archived = archived != 0
	es.FlagKey = f.Key
	es.Enabled = enabled != 0
	es.KillSwitch = killSwitch != 0
	_ = json.Unmarshal([]byte(varJ), &f.Variants)
	_ = json.Unmarshal([]byte(tagsJ), &f.Tags)
	_ = json.Unmarshal([]byte(preJ), &es.Prerequisites)
	_ = json.Unmarshal([]byte(excJ), &es.ExcludedSubjects)
	_ = json.Unmarshal([]byte(rulesJ), &es.Rules)
	if f.Variants == nil {
		f.Variants = []eval.Variant{}
	}
	if f.Tags == nil {
		f.Tags = []string{}
	}
	if es.Prerequisites == nil {
		es.Prerequisites = []eval.Prerequisite{}
	}
	if es.ExcludedSubjects == nil {
		es.ExcludedSubjects = []string{}
	}
	if es.Rules == nil {
		es.Rules = []eval.Rule{}
	}
	f.EnvState = &es
	return f, nil
}

type hitTotal struct {
	total  int64
	lastAt string
}

func (s *Store) loadPendingRevisionMap(envKey string) map[string]string {
	m := make(map[string]string)
	rows, err := s.db.Query(`SELECT flag_key, id FROM revisions WHERE env_key = ? AND status = 'pending_review' ORDER BY created_at DESC`, envKey)
	if err != nil {
		return m
	}
	defer rows.Close()
	for rows.Next() {
		var fk, id string
		if rows.Scan(&fk, &id) == nil {
			if _, ok := m[fk]; !ok {
				m[fk] = id
			}
		}
	}
	return m
}

func (s *Store) loadPendingStepCountMap(envKey string) map[string]int {
	m := make(map[string]int)
	rows, err := s.db.Query(`SELECT flag_key, COUNT(*) FROM rollout_steps WHERE env_key = ? AND status = 'pending' GROUP BY flag_key`, envKey)
	if err != nil {
		return m
	}
	defer rows.Close()
	for rows.Next() {
		var fk string
		var cnt int
		if rows.Scan(&fk, &cnt) == nil {
			m[fk] = cnt
		}
	}
	return m
}

func (s *Store) loadFlagHitTotals(envKey string, days int) map[string]hitTotal {
	m := make(map[string]hitTotal)
	since := time.Now().UTC().AddDate(0, 0, -days).Format("2006-01-02")
	rows, err := s.db.Query(`SELECT flag_key, SUM(hit_count), MAX(last_hit_at) FROM eval_stats WHERE env_key = ? AND bucket_date >= ? GROUP BY flag_key`, envKey, since)
	if err != nil {
		return m
	}
	defer rows.Close()
	for rows.Next() {
		var fk, lastAt string
		var sum int64
		if rows.Scan(&fk, &sum, &lastAt) == nil {
			m[fk] = hitTotal{total: sum, lastAt: lastAt}
		}
	}
	return m
}

// ComputeDiff calculates field-level differences between two FlagEnvStates.
func ComputeDiff(before, after FlagEnvState) []DiffEntry {
	var diffs []DiffEntry
	if before.Enabled != after.Enabled {
		diffs = append(diffs, DiffEntry{Field: "enabled", Before: before.Enabled, After: after.Enabled})
	}
	if before.KillSwitch != after.KillSwitch {
		diffs = append(diffs, DiffEntry{Field: "killSwitch", Before: before.KillSwitch, After: after.KillSwitch})
	}
	if before.DefaultVariant != after.DefaultVariant {
		diffs = append(diffs, DiffEntry{Field: "defaultVariant", Before: before.DefaultVariant, After: after.DefaultVariant})
	}
	if before.OffVariant != after.OffVariant {
		diffs = append(diffs, DiffEntry{Field: "offVariant", Before: before.OffVariant, After: after.OffVariant})
	}
	if !reflect.DeepEqual(before.Prerequisites, after.Prerequisites) {
		diffs = append(diffs, DiffEntry{Field: "prerequisites", Before: before.Prerequisites, After: after.Prerequisites})
	}
	if !reflect.DeepEqual(before.ExcludedSubjects, after.ExcludedSubjects) {
		diffs = append(diffs, DiffEntry{Field: "excludedSubjects", Before: before.ExcludedSubjects, After: after.ExcludedSubjects})
	}
	if !reflect.DeepEqual(before.Rules, after.Rules) {
		diffs = append(diffs, DiffEntry{Field: "rules", Before: before.Rules, After: after.Rules})
	}
	return diffs
}

// ComputeImpactPreview evaluates representative sample subjects against before vs after states.
func (s *Store) ComputeImpactPreview(envKey, flagKey string, proposed FlagEnvState) []ImpactSample {
	snapBefore, err := s.BuildEnvironmentSnapshot(envKey)
	if err != nil {
		return nil
	}
	snapAfter := &eval.EnvironmentSnapshot{
		EnvKey:      snapBefore.EnvKey,
		Version:     snapBefore.Version + 1,
		GeneratedAt: NowUTC(),
		Segments:    snapBefore.Segments,
		Flags:       make(map[string]eval.FlagConfig, len(snapBefore.Flags)),
	}
	for k, v := range snapBefore.Flags {
		snapAfter.Flags[k] = v
	}
	if cur, ok := snapAfter.Flags[flagKey]; ok {
		cur.Enabled = proposed.Enabled
		cur.KillSwitch = proposed.KillSwitch
		cur.DefaultVariant = proposed.DefaultVariant
		cur.OffVariant = proposed.OffVariant
		cur.Prerequisites = proposed.Prerequisites
		cur.ExcludedSubjects = proposed.ExcludedSubjects
		cur.Rules = proposed.Rules
		snapAfter.Flags[flagKey] = cur
	}

	samples := []eval.SubjectContext{
		{SubjectKey: "user-alpha-01", Attributes: map[string]any{"region": "cn", "plan": "pro", "orders_count": 25}},
		{SubjectKey: "user-beta-02", Attributes: map[string]any{"region": "us", "plan": "free", "orders_count": 2}},
		{SubjectKey: "user-epsilon-05", Attributes: map[string]any{"region": "eu", "plan": "enterprise", "orders_count": 80}},
		{SubjectKey: "merchant-101", Attributes: map[string]any{"region": "cn", "plan": "pro", "orders_count": 15}},
		{SubjectKey: "merchant-202", Attributes: map[string]any{"region": "us", "plan": "starter", "orders_count": 4}},
		{SubjectKey: "", Attributes: map[string]any{"region": "cn"}},
	}

	out := make([]ImpactSample, 0, len(samples))
	for _, sc := range samples {
		rb := eval.Evaluate(snapBefore, flagKey, sc)
		ra := eval.Evaluate(snapAfter, flagKey, sc)
		label := sc.SubjectKey
		if label == "" {
			label = "(anonymous)"
		}
		out = append(out, ImpactSample{
			SubjectKey:    label,
			BeforeVariant: rb.VariantKey,
			AfterVariant:  ra.VariantKey,
			Changed:       rb.VariantKey != ra.VariantKey,
		})
	}
	return out
}

type SubmitChangeInput struct {
	EnvKey        string
	FlagKey       string
	Proposed      FlagEnvState
	Summary       string
	ActorID       int
	ActorName     string
	ForceDraft    bool
}

// SubmitFlagChange validates prerequisites, computes diff & impact preview.
// If env requires review (e.g. prod) OR flag is currently killed (re-enabling after kill switch MUST go through review!),
// creates a pending_review revision; otherwise publishes immediately with incremented revision.
func (s *Store) SubmitFlagChange(in SubmitChangeInput) (*RevisionRecord, bool, error) {
	env, err := s.GetEnvironment(in.EnvKey)
	if err != nil {
		return nil, false, err
	}
	flag, err := s.GetFlag(in.FlagKey, in.EnvKey)
	if err != nil {
		return nil, false, err
	}
	if err := s.ValidatePrerequisites(in.EnvKey, in.FlagKey, in.Proposed.Prerequisites); err != nil {
		return nil, false, err
	}

	cur := *flag.EnvState
	proposed := in.Proposed
	proposed.FlagKey = in.FlagKey
	proposed.EnvKey = in.EnvKey
	if proposed.Prerequisites == nil {
		proposed.Prerequisites = []eval.Prerequisite{}
	}
	if proposed.ExcludedSubjects == nil {
		proposed.ExcludedSubjects = []string{}
	}
	if proposed.Rules == nil {
		proposed.Rules = []eval.Rule{}
	}
	if proposed.DefaultVariant == "" {
		proposed.DefaultVariant = cur.DefaultVariant
	}
	if proposed.OffVariant == "" {
		proposed.OffVariant = cur.OffVariant
	}

	diff := ComputeDiff(cur, proposed)
	impact := s.ComputeImpactPreview(in.EnvKey, in.FlagKey, proposed)
	now := NowUTC()

	// Draft save (only updates non-active draft or saves as pending draft without activating)
	if in.ForceDraft {
		if cur.Status == "draft" {
			_, err := s.db.Exec(`
				UPDATE flag_env_states
				SET enabled=?, default_variant=?, off_variant=?, prerequisites_json=?, excluded_subjects_json=?, rules_json=?, updated_by=?, updated_at=?
				WHERE flag_key=? AND env_key=?
			`, boolToInt(proposed.Enabled), proposed.DefaultVariant, proposed.OffVariant,
				mustJSON(proposed.Prerequisites), mustJSON(proposed.ExcludedSubjects), mustJSON(proposed.Rules),
				in.ActorID, now, in.FlagKey, in.EnvKey)
			if err != nil {
				return nil, false, err
			}
			_ = s.RecordAudit(in.EnvKey, "flag", in.FlagKey, "save_draft", in.ActorID, in.ActorName, mustJSON(cur), mustJSON(proposed), in.Summary, "")
			return nil, false, nil
		}
	}

	// Re-enabling after kill switch ALWAYS requires review in prod (and explicit recovery review)
	needsReview := env.RequireReview || (cur.KillSwitch && !proposed.KillSwitch)

	nextRev := s.nextRevisionNumber(in.EnvKey, in.FlagKey)
	revID := NewID("rev")

	tx, err := s.db.Begin()
	if err != nil {
		return nil, false, err
	}
	defer func() { _ = tx.Rollback() }()

	if needsReview {
		proposed.Status = "pending_review"
		proposed.CurrentRevision = nextRev
		proposed.UpdatedBy = in.ActorID
		proposed.UpdatedAt = now
		changeType := "publish_review"
		if cur.KillSwitch && !proposed.KillSwitch {
			changeType = "kill_recovery_review"
		}
		_, err = tx.Exec(`
			INSERT INTO revisions(id, env_key, flag_key, revision, status, change_type, summary, snapshot_json, diff_json, impact_preview_json,
			                      created_by, created_by_name, created_at)
			VALUES(?, ?, ?, ?, 'pending_review', ?, ?, ?, ?, ?, ?, ?, ?)
		`, revID, in.EnvKey, in.FlagKey, nextRev, changeType, in.Summary, mustJSON(proposed), mustJSON(diff), mustJSON(impact),
			in.ActorID, in.ActorName, now)
		if err != nil {
			return nil, false, err
		}
		s.insertAuditTx(tx, in.EnvKey, "flag", in.FlagKey, "submit_review", in.ActorID, in.ActorName, mustJSON(cur), mustJSON(proposed), in.Summary, revID)
		if err := tx.Commit(); err != nil {
			return nil, false, err
		}
		rev, err := s.GetRevision(revID)
		return rev, false, err
	}

	// Direct publish for non-review envs (dev / staging)
	newStatus := "active"
	if !proposed.Enabled {
		newStatus = "paused"
	}
	proposed.Status = newStatus
	proposed.KillSwitch = false
	proposed.CurrentRevision = nextRev
	proposed.UpdatedBy = in.ActorID
	proposed.UpdatedAt = now

	_, err = tx.Exec(`UPDATE revisions SET status = 'superseded' WHERE env_key = ? AND flag_key = ? AND status = 'active'`, in.EnvKey, in.FlagKey)
	if err != nil {
		return nil, false, err
	}
	_, err = tx.Exec(`
		INSERT INTO revisions(id, env_key, flag_key, revision, status, change_type, summary, snapshot_json, diff_json, impact_preview_json,
		                      created_by, created_by_name, reviewed_by, reviewed_by_name, created_at, reviewed_at, published_at)
		VALUES(?, ?, ?, ?, 'active', 'publish', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, revID, in.EnvKey, in.FlagKey, nextRev, in.Summary, mustJSON(proposed), mustJSON(diff), mustJSON(impact),
		in.ActorID, in.ActorName, in.ActorID, in.ActorName, now, now, now)
	if err != nil {
		return nil, false, err
	}
	_, err = tx.Exec(`
		UPDATE flag_env_states
		SET status=?, enabled=?, kill_switch=0, default_variant=?, off_variant=?,
		    prerequisites_json=?, excluded_subjects_json=?, rules_json=?, current_revision=?, updated_by=?, updated_at=?
		WHERE flag_key=? AND env_key=?
	`, newStatus, boolToInt(proposed.Enabled), proposed.DefaultVariant, proposed.OffVariant,
		mustJSON(proposed.Prerequisites), mustJSON(proposed.ExcludedSubjects), mustJSON(proposed.Rules),
		nextRev, in.ActorID, now, in.FlagKey, in.EnvKey)
	if err != nil {
		return nil, false, err
	}
	_, _ = tx.Exec(`UPDATE flags SET updated_at=? WHERE key=?`, now, in.FlagKey)
	s.insertAuditTx(tx, in.EnvKey, "flag", in.FlagKey, "publish", in.ActorID, in.ActorName, mustJSON(cur), mustJSON(proposed), in.Summary, revID)

	if err := tx.Commit(); err != nil {
		return nil, false, err
	}
	rev, err := s.GetRevision(revID)
	return rev, true, err
}

// ApproveRevision enforces dual-person review (author != reviewer in prod / kill recovery),
// validates prerequisites again before publish, and atomically applies the revision.
func (s *Store) ApproveRevision(revID string, reviewerID int, reviewerName, comment string) (*RevisionRecord, error) {
	rev, err := s.GetRevision(revID)
	if err != nil {
		return nil, err
	}
	if rev.Status != "pending_review" {
		return nil, fmt.Errorf("%w: revision is %s", ErrInvalidState, rev.Status)
	}
	// STRICT: Author cannot self-approve!
	if rev.CreatedBy == reviewerID {
		return nil, ErrSelfApproval
	}
	if err := s.ValidatePrerequisites(rev.EnvKey, rev.FlagKey, rev.Snapshot.Prerequisites); err != nil {
		return nil, err
	}

	now := NowUTC()
	nextRev := s.nextRevisionNumber(rev.EnvKey, rev.FlagKey)
	if nextRev < rev.Revision {
		nextRev = rev.Revision
	}

	proposed := rev.Snapshot
	newStatus := "active"
	if !proposed.Enabled {
		newStatus = "paused"
	}
	proposed.Status = newStatus
	proposed.KillSwitch = false
	proposed.CurrentRevision = nextRev
	proposed.UpdatedBy = reviewerID
	proposed.UpdatedAt = now

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`UPDATE revisions SET status = 'superseded' WHERE env_key = ? AND flag_key = ? AND status = 'active'`, rev.EnvKey, rev.FlagKey)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(`
		UPDATE revisions
		SET revision=?, status='active', snapshot_json=?, reviewed_by=?, reviewed_by_name=?, review_comment=?, reviewed_at=?, published_at=?
		WHERE id=?
	`, nextRev, mustJSON(proposed), reviewerID, reviewerName, comment, now, now, revID)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(`
		UPDATE flag_env_states
		SET status=?, enabled=?, kill_switch=0, default_variant=?, off_variant=?,
		    prerequisites_json=?, excluded_subjects_json=?, rules_json=?, current_revision=?, updated_by=?, updated_at=?
		WHERE flag_key=? AND env_key=?
	`, newStatus, boolToInt(proposed.Enabled), proposed.DefaultVariant, proposed.OffVariant,
		mustJSON(proposed.Prerequisites), mustJSON(proposed.ExcludedSubjects), mustJSON(proposed.Rules),
		nextRev, reviewerID, now, rev.FlagKey, rev.EnvKey)
	if err != nil {
		return nil, err
	}
	_, _ = tx.Exec(`UPDATE flags SET updated_at=? WHERE key=?`, now, rev.FlagKey)
	s.insertAuditTx(tx, rev.EnvKey, "revision", revID, "approve_publish", reviewerID, reviewerName, "", mustJSON(proposed), comment, revID)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetRevision(revID)
}

func (s *Store) RejectRevision(revID string, reviewerID int, reviewerName, comment string) (*RevisionRecord, error) {
	rev, err := s.GetRevision(revID)
	if err != nil {
		return nil, err
	}
	if rev.Status != "pending_review" {
		return nil, fmt.Errorf("%w: revision is %s", ErrInvalidState, rev.Status)
	}
	now := NowUTC()
	_, err = s.db.Exec(`UPDATE revisions SET status='rejected', reviewed_by=?, reviewed_by_name=?, review_comment=?, reviewed_at=? WHERE id=?`,
		reviewerID, reviewerName, comment, now, revID)
	if err != nil {
		return nil, err
	}
	_ = s.RecordAudit(rev.EnvKey, "revision", revID, "reject", reviewerID, reviewerName, "", "", comment, revID)
	return s.GetRevision(revID)
}

// EmergencyKillSwitch immediately disables a flag, cancels all pending rollout steps,
// increments revision, and records a killed revision. Re-enabling requires review.
func (s *Store) EmergencyKillSwitch(envKey, flagKey string, actorID int, actorName, reason string) (*RevisionRecord, int64, error) {
	flag, err := s.GetFlag(flagKey, envKey)
	if err != nil {
		return nil, 0, err
	}
	cur := *flag.EnvState
	now := NowUTC()
	nextRev := s.nextRevisionNumber(envKey, flagKey)
	revID := NewID("rev")

	killed := cur
	killed.Status = "killed"
	killed.Enabled = false
	killed.KillSwitch = true
	killed.CurrentRevision = nextRev
	killed.UpdatedBy = actorID
	killed.UpdatedAt = now
	diff := ComputeDiff(cur, killed)

	tx, err := s.db.Begin()
	if err != nil {
		return nil, 0, err
	}
	defer func() { _ = tx.Rollback() }()

	// Cancel ALL pending rollout steps immediately
	cancelRes, err := tx.Exec(`
		UPDATE rollout_steps
		SET status = 'cancelled', cancel_reason = 'emergency_kill_switch'
		WHERE env_key = ? AND flag_key = ? AND status = 'pending'
	`, envKey, flagKey)
	if err != nil {
		return nil, 0, err
	}
	cancelledSteps, _ := cancelRes.RowsAffected()

	// Cancel any pending review revisions so nothing old can sneak through
	_, _ = tx.Exec(`UPDATE revisions SET status = 'superseded' WHERE env_key = ? AND flag_key = ? AND status IN ('active', 'pending_review')`, envKey, flagKey)

	_, err = tx.Exec(`
		INSERT INTO revisions(id, env_key, flag_key, revision, status, change_type, summary, snapshot_json, diff_json, impact_preview_json,
		                      created_by, created_by_name, reviewed_by, reviewed_by_name, created_at, reviewed_at, published_at)
		VALUES(?, ?, ?, ?, 'killed', 'kill_switch', ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?)
	`, revID, envKey, flagKey, nextRev, reason, mustJSON(killed), mustJSON(diff),
		actorID, actorName, actorID, actorName, now, now, now)
	if err != nil {
		return nil, 0, err
	}

	_, err = tx.Exec(`
		UPDATE flag_env_states
		SET status='killed', enabled=0, kill_switch=1, current_revision=?, updated_by=?, updated_at=?
		WHERE flag_key=? AND env_key=?
	`, nextRev, actorID, now, flagKey, envKey)
	if err != nil {
		return nil, 0, err
	}
	_, _ = tx.Exec(`UPDATE flags SET updated_at=? WHERE key=?`, now, flagKey)
	s.insertAuditTx(tx, envKey, "flag", flagKey, "kill_switch", actorID, actorName, mustJSON(cur), mustJSON(killed), reason, revID)

	if err := tx.Commit(); err != nil {
		return nil, 0, err
	}
	rev, err := s.GetRevision(revID)
	return rev, cancelledSteps, err
}

// PauseFlag pauses an active flag and cancels pending rollouts without triggering full kill-switch lockout.
func (s *Store) PauseFlag(envKey, flagKey string, actorID int, actorName, reason string) error {
	flag, err := s.GetFlag(flagKey, envKey)
	if err != nil {
		return err
	}
	cur := *flag.EnvState
	now := NowUTC()
	nextRev := s.nextRevisionNumber(envKey, flagKey)
	paused := cur
	paused.Status = "paused"
	paused.Enabled = false
	paused.CurrentRevision = nextRev
	paused.UpdatedBy = actorID
	paused.UpdatedAt = now

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	_, _ = tx.Exec(`UPDATE rollout_steps SET status='cancelled', cancel_reason='flag_paused' WHERE env_key=? AND flag_key=? AND status='pending'`, envKey, flagKey)
	_, err = tx.Exec(`UPDATE flag_env_states SET status='paused', enabled=0, current_revision=?, updated_by=?, updated_at=? WHERE flag_key=? AND env_key=?`,
		nextRev, actorID, now, flagKey, envKey)
	if err != nil {
		return err
	}
	revID := NewID("rev")
	_, _ = tx.Exec(`UPDATE revisions SET status='superseded' WHERE env_key=? AND flag_key=? AND status='active'`, envKey, flagKey)
	_, err = tx.Exec(`
		INSERT INTO revisions(id, env_key, flag_key, revision, status, change_type, summary, snapshot_json, diff_json, impact_preview_json,
		                      created_by, created_by_name, reviewed_by, reviewed_by_name, created_at, reviewed_at, published_at)
		VALUES(?, ?, ?, ?, 'active', 'pause', ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?)
	`, revID, envKey, flagKey, nextRev, reason, mustJSON(paused), mustJSON(ComputeDiff(cur, paused)),
		actorID, actorName, actorID, actorName, now, now, now)
	if err != nil {
		return err
	}
	s.insertAuditTx(tx, envKey, "flag", flagKey, "pause", actorID, actorName, mustJSON(cur), mustJSON(paused), reason, revID)
	return tx.Commit()
}

// RollbackToRevision restores a historical revision's snapshot by creating a NEW incrementing revision.
func (s *Store) RollbackToRevision(envKey, flagKey string, targetRev int, actorID int, actorName, reason string) (*RevisionRecord, error) {
	target, err := s.GetRevisionByNumber(envKey, flagKey, targetRev)
	if err != nil {
		return nil, err
	}
	flag, err := s.GetFlag(flagKey, envKey)
	if err != nil {
		return nil, err
	}
	if err := s.ValidatePrerequisites(envKey, flagKey, target.Snapshot.Prerequisites); err != nil {
		return nil, err
	}

	cur := *flag.EnvState
	now := NowUTC()
	nextRev := s.nextRevisionNumber(envKey, flagKey)
	revID := NewID("rev")

	restored := target.Snapshot
	restored.CurrentRevision = nextRev
	restored.KillSwitch = false
	if restored.Enabled {
		restored.Status = "active"
	} else {
		restored.Status = "paused"
	}
	restored.UpdatedBy = actorID
	restored.UpdatedAt = now
	if reason == "" {
		reason = fmt.Sprintf("Rollback to revision #%d", targetRev)
	}
	diff := ComputeDiff(cur, restored)

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, _ = tx.Exec(`UPDATE rollout_steps SET status='cancelled', cancel_reason='rollback' WHERE env_key=? AND flag_key=? AND status='pending'`, envKey, flagKey)
	_, _ = tx.Exec(`UPDATE revisions SET status='superseded' WHERE env_key=? AND flag_key=? AND status='active'`, envKey, flagKey)
	_, err = tx.Exec(`
		INSERT INTO revisions(id, env_key, flag_key, revision, status, change_type, summary, snapshot_json, diff_json, impact_preview_json,
		                      created_by, created_by_name, reviewed_by, reviewed_by_name, created_at, reviewed_at, published_at)
		VALUES(?, ?, ?, ?, 'active', 'rollback', ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?)
	`, revID, envKey, flagKey, nextRev, reason, mustJSON(restored), mustJSON(diff),
		actorID, actorName, actorID, actorName, now, now, now)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(`
		UPDATE flag_env_states
		SET status=?, enabled=?, kill_switch=0, default_variant=?, off_variant=?,
		    prerequisites_json=?, excluded_subjects_json=?, rules_json=?, current_revision=?, updated_by=?, updated_at=?
		WHERE flag_key=? AND env_key=?
	`, restored.Status, boolToInt(restored.Enabled), restored.DefaultVariant, restored.OffVariant,
		mustJSON(restored.Prerequisites), mustJSON(restored.ExcludedSubjects), mustJSON(restored.Rules),
		nextRev, actorID, now, flagKey, envKey)
	if err != nil {
		return nil, err
	}
	s.insertAuditTx(tx, envKey, "flag", flagKey, "rollback", actorID, actorName, mustJSON(cur), mustJSON(restored), reason, revID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetRevision(revID)
}

func (s *Store) ArchiveFlag(flagKey string, actorID int, actorName string) error {
	now := NowUTC()
	res, err := s.db.Exec(`UPDATE flags SET archived = 1, updated_at = ? WHERE key = ?`, now, flagKey)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	_, _ = s.db.Exec(`UPDATE flag_env_states SET status = 'archived', enabled = 0, updated_at = ? WHERE flag_key = ?`, now, flagKey)
	_, _ = s.db.Exec(`UPDATE rollout_steps SET status = 'cancelled', cancel_reason = 'archived' WHERE flag_key = ? AND status = 'pending'`, flagKey)
	_ = s.RecordAudit("all", "flag", flagKey, "archive", actorID, actorName, "", "", "Archived flag", "")
	return nil
}

// CopyFlagRules copies rules, prerequisites, exclusions, and default/off variants between environments.
// NEVER copies tokens or environment credentials!
func (s *Store) CopyFlagRules(flagKey, sourceEnv, targetEnv string, actorID int, actorName string) (*RevisionRecord, bool, error) {
	if sourceEnv == targetEnv {
		return nil, false, fmt.Errorf("%w: source and target environment must differ", ErrValidation)
	}
	srcFlag, err := s.GetFlag(flagKey, sourceEnv)
	if err != nil {
		return nil, false, err
	}
	proposed := *srcFlag.EnvState
	proposed.EnvKey = targetEnv
	proposed.KillSwitch = false
	return s.SubmitFlagChange(SubmitChangeInput{
		EnvKey:    targetEnv,
		FlagKey:   flagKey,
		Proposed:  proposed,
		Summary:   fmt.Sprintf("Copied rules from %s to %s", sourceEnv, targetEnv),
		ActorID:   actorID,
		ActorName: actorName,
	})
}

func (s *Store) nextRevisionNumber(envKey, flagKey string) int {
	var maxRev int
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(revision), 0) FROM revisions WHERE env_key = ? AND flag_key = ?`, envKey, flagKey).Scan(&maxRev)
	var curRev int
	_ = s.db.QueryRow(`SELECT COALESCE(current_revision, 0) FROM flag_env_states WHERE env_key = ? AND flag_key = ?`, envKey, flagKey).Scan(&curRev)
	if curRev > maxRev {
		maxRev = curRev
	}
	return maxRev + 1
}

func (s *Store) GetRevision(id string) (*RevisionRecord, error) {
	row := s.db.QueryRow(`
		SELECT id, env_key, flag_key, revision, status, change_type, summary, snapshot_json, diff_json, impact_preview_json,
		       created_by, created_by_name, reviewed_by, reviewed_by_name, review_comment, created_at, reviewed_at, published_at
		FROM revisions WHERE id = ?
	`, id)
	return scanRevisionRow(row)
}

func (s *Store) GetRevisionByNumber(envKey, flagKey string, revNum int) (*RevisionRecord, error) {
	row := s.db.QueryRow(`
		SELECT id, env_key, flag_key, revision, status, change_type, summary, snapshot_json, diff_json, impact_preview_json,
		       created_by, created_by_name, reviewed_by, reviewed_by_name, review_comment, created_at, reviewed_at, published_at
		FROM revisions WHERE env_key = ? AND flag_key = ? AND revision = ?
		ORDER BY created_at DESC LIMIT 1
	`, envKey, flagKey, revNum)
	return scanRevisionRow(row)
}

func (s *Store) ListRevisions(envKey, flagKey, status string, limit int) ([]RevisionRecord, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	sqlStr := `
		SELECT id, env_key, flag_key, revision, status, change_type, summary, snapshot_json, diff_json, impact_preview_json,
		       created_by, created_by_name, reviewed_by, reviewed_by_name, review_comment, created_at, reviewed_at, published_at
		FROM revisions WHERE env_key = ?
	`
	args := []any{envKey}
	if flagKey != "" {
		sqlStr += ` AND flag_key = ?`
		args = append(args, flagKey)
	}
	if status != "" && status != "all" {
		sqlStr += ` AND status = ?`
		args = append(args, status)
	}
	sqlStr += ` ORDER BY created_at DESC, revision DESC LIMIT ?`
	args = append(args, limit)

	rows, err := s.db.Query(sqlStr, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]RevisionRecord, 0)
	for rows.Next() {
		r, err := scanRevisionRows(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *r)
	}
	return out, rows.Err()
}

type scanner interface {
	Scan(dest ...any) error
}

func scanRevisionRow(row *sql.Row) (*RevisionRecord, error) {
	r, err := scanRevisionGeneric(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return r, err
}

func scanRevisionRows(rows *sql.Rows) (*RevisionRecord, error) {
	return scanRevisionGeneric(rows)
}

func scanRevisionGeneric(sc scanner) (*RevisionRecord, error) {
	var r RevisionRecord
	var snapJ, diffJ, impJ string
	err := sc.Scan(&r.ID, &r.EnvKey, &r.FlagKey, &r.Revision, &r.Status, &r.ChangeType, &r.Summary,
		&snapJ, &diffJ, &impJ, &r.CreatedBy, &r.CreatedByName, &r.ReviewedBy, &r.ReviewedByName,
		&r.ReviewComment, &r.CreatedAt, &r.ReviewedAt, &r.PublishedAt)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(snapJ), &r.Snapshot)
	_ = json.Unmarshal([]byte(diffJ), &r.Diff)
	_ = json.Unmarshal([]byte(impJ), &r.ImpactPreview)
	if r.Diff == nil {
		r.Diff = []DiffEntry{}
	}
	if r.ImpactPreview == nil {
		r.ImpactPreview = []ImpactSample{}
	}
	return &r, nil
}

// Rollout Steps
type CreateRolloutStepInput struct {
	RuleID           string  `json:"ruleId"`
	TargetPercentage float64 `json:"targetPercentage"`
	ScheduledAt      string  `json:"scheduledAt"`
	WindowEndAt      string  `json:"windowEndAt"`
}

func (s *Store) ScheduleRolloutSteps(envKey, flagKey string, steps []CreateRolloutStepInput, actorID int, actorName string) ([]RolloutStep, error) {
	if len(steps) == 0 {
		return nil, fmt.Errorf("%w: at least one rollout step is required", ErrValidation)
	}
	flag, err := s.GetFlag(flagKey, envKey)
	if err != nil {
		return nil, err
	}
	if flag.EnvState.KillSwitch || flag.EnvState.Status == "killed" {
		return nil, fmt.Errorf("%w: cannot schedule rollout while kill switch is active", ErrInvalidState)
	}

	type parsedStep struct {
		in    CreateRolloutStepInput
		start time.Time
		end   time.Time
	}
	parsed := make([]parsedStep, 0, len(steps))
	for _, st := range steps {
		if st.TargetPercentage < 0 || st.TargetPercentage > 100 {
			return nil, fmt.Errorf("%w: percentage must be between 0 and 100", ErrValidation)
		}
		tStart, err := time.Parse(time.RFC3339, strings.TrimSpace(st.ScheduledAt))
		if err != nil {
			return nil, fmt.Errorf("%w: invalid scheduledAt RFC3339 timestamp", ErrValidation)
		}
		tEnd := tStart
		if strings.TrimSpace(st.WindowEndAt) != "" {
			tEnd, err = time.Parse(time.RFC3339, strings.TrimSpace(st.WindowEndAt))
			if err != nil || tEnd.Before(tStart) {
				return nil, fmt.Errorf("%w: windowEndAt must be >= scheduledAt", ErrValidation)
			}
		}
		parsed = append(parsed, parsedStep{in: st, start: tStart, end: tEnd})
	}
	sort.Slice(parsed, func(i, j int) bool { return parsed[i].start.Before(parsed[j].start) })

	// Reject overlapping windows within the submitted plan
	for i := 1; i < len(parsed); i++ {
		prev := parsed[i-1]
		curr := parsed[i]
		if !curr.start.After(prev.end) {
			return nil, fmt.Errorf("%w: step %d overlaps previous window", ErrOverlapSchedule, i+1)
		}
	}

	// Reject overlaps with existing pending steps for same env/flag
	existing, err := s.ListRolloutSteps(envKey, flagKey)
	if err != nil {
		return nil, err
	}
	for _, ex := range existing {
		if ex.Status != "pending" {
			continue
		}
		exStart, err1 := time.Parse(time.RFC3339, ex.ScheduledAt)
		exEnd := exStart
		if ex.WindowEndAt != "" {
			if t, err2 := time.Parse(time.RFC3339, ex.WindowEndAt); err2 == nil {
				exEnd = t
			}
		}
		if err1 != nil {
			continue
		}
		for _, p := range parsed {
			// Overlap check: [p.start, p.end] intersects [exStart, exEnd]
			if !p.end.Before(exStart) && !p.start.After(exEnd) {
				return nil, fmt.Errorf("%w: conflicts with existing step %s", ErrOverlapSchedule, ex.ID)
			}
		}
	}

	now := NowUTC()
	curRev := flag.EnvState.CurrentRevision

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	created := make([]RolloutStep, 0, len(parsed))
	for _, p := range parsed {
		ruleID := strings.TrimSpace(p.in.RuleID)
		if ruleID == "" && len(flag.EnvState.Rules) > 0 {
			ruleID = flag.EnvState.Rules[len(flag.EnvState.Rules)-1].ID
		}
		if ruleID == "" {
			ruleID = "rollout_default"
		}
		id := NewID("stp")
		winEnd := p.end.UTC().Format(time.RFC3339)
		schedAt := p.start.UTC().Format(time.RFC3339)
		_, err = tx.Exec(`
			INSERT INTO rollout_steps(id, env_key, flag_key, target_revision, rule_id, target_percentage, scheduled_at, window_end_at, status, created_by, created_at)
			VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
		`, id, envKey, flagKey, curRev, ruleID, p.in.TargetPercentage, schedAt, winEnd, actorID, now)
		if err != nil {
			return nil, err
		}
		created = append(created, RolloutStep{
			ID: id, EnvKey: envKey, FlagKey: flagKey, TargetRevision: curRev,
			RuleID: ruleID, TargetPercentage: p.in.TargetPercentage,
			ScheduledAt: schedAt, WindowEndAt: winEnd, Status: "pending",
			CreatedBy: actorID, CreatedAt: now,
		})
	}
	if flag.EnvState.Status == "draft" {
		_, _ = tx.Exec(`UPDATE flag_env_states SET status='scheduled', updated_at=? WHERE flag_key=? AND env_key=?`, now, flagKey, envKey)
	}
	s.insertAuditTx(tx, envKey, "rollout", flagKey, "schedule_rollout", actorID, actorName, "", mustJSON(created), "Scheduled progressive rollout", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return created, nil
}

func (s *Store) ListRolloutSteps(envKey, flagKey string) ([]RolloutStep, error) {
	sqlStr := `SELECT id, env_key, flag_key, target_revision, rule_id, target_percentage, scheduled_at, window_end_at, status, cancel_reason, created_by, executed_at, created_at FROM rollout_steps WHERE env_key = ?`
	args := []any{envKey}
	if flagKey != "" {
		sqlStr += ` AND flag_key = ?`
		args = append(args, flagKey)
	}
	sqlStr += ` ORDER BY scheduled_at ASC`
	rows, err := s.db.Query(sqlStr, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]RolloutStep, 0)
	for rows.Next() {
		var st RolloutStep
		if err := rows.Scan(&st.ID, &st.EnvKey, &st.FlagKey, &st.TargetRevision, &st.RuleID,
			&st.TargetPercentage, &st.ScheduledAt, &st.WindowEndAt, &st.Status, &st.CancelReason,
			&st.CreatedBy, &st.ExecutedAt, &st.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, st)
	}
	return out, rows.Err()
}

func (s *Store) CancelRolloutStep(id string, actorID int, actorName string) error {
	res, err := s.db.Exec(`UPDATE rollout_steps SET status='cancelled', cancel_reason='manual_cancel' WHERE id=? AND status='pending'`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	_ = s.RecordAudit("all", "rollout", id, "cancel_step", actorID, actorName, "", "", "Cancelled rollout step", id)
	return nil
}

// ExecuteRolloutStep attempts to execute a single due rollout step.
// CRITICAL SAFETY GUARD: Verifies current_revision == step.TargetRevision AND kill_switch == false AND status != 'killed'/'paused'.
// Even if a stale worker holds an old step ID after a kill switch, it can NEVER override the kill switch!
func (s *Store) ExecuteRolloutStep(stepID string, now time.Time) (executed bool, affectedEnv string, err error) {
	tx, err := s.db.Begin()
	if err != nil {
		return false, "", err
	}
	defer func() { _ = tx.Rollback() }()

	var st RolloutStep
	err = tx.QueryRow(`
		SELECT id, env_key, flag_key, target_revision, rule_id, target_percentage, scheduled_at, window_end_at, status
		FROM rollout_steps WHERE id = ?
	`, stepID).Scan(&st.ID, &st.EnvKey, &st.FlagKey, &st.TargetRevision, &st.RuleID, &st.TargetPercentage, &st.ScheduledAt, &st.WindowEndAt, &st.Status)
	if errors.Is(err, sql.ErrNoRows) {
		return false, "", nil
	}
	if err != nil {
		return false, "", err
	}
	if st.Status != "pending" {
		return false, "", nil
	}

	var curStatus, defVar, offVar, preJ, excJ, rulesJ string
	var enabled, killSwitch, curRev int
	err = tx.QueryRow(`
		SELECT status, enabled, kill_switch, default_variant, off_variant, prerequisites_json, excluded_subjects_json, rules_json, current_revision
		FROM flag_env_states WHERE flag_key = ? AND env_key = ?
	`, st.FlagKey, st.EnvKey).Scan(&curStatus, &enabled, &killSwitch, &defVar, &offVar, &preJ, &excJ, &rulesJ, &curRev)
	if err != nil {
		return false, "", err
	}

	// Guard: Kill switch or paused or superseded revision -> refuse and cancel!
	if killSwitch != 0 || curStatus == "killed" || curStatus == "paused" || curStatus == "archived" {
		_, _ = tx.Exec(`UPDATE rollout_steps SET status='cancelled', cancel_reason='blocked_by_kill_switch_or_pause' WHERE id=?`, st.ID)
		_ = tx.Commit()
		return false, "", nil
	}
	if curRev != st.TargetRevision {
		_, _ = tx.Exec(`UPDATE rollout_steps SET status='cancelled', cancel_reason='stale_revision_superseded' WHERE id=?`, st.ID)
		_ = tx.Commit()
		return false, "", nil
	}

	var rules []eval.Rule
	_ = json.Unmarshal([]byte(rulesJ), &rules)
	pct := st.TargetPercentage
	updatedRule := false
	for i := range rules {
		if rules[i].ID == st.RuleID {
			rules[i].Enabled = true
			rules[i].Percentage = &pct
			updatedRule = true
			break
		}
	}
	if !updatedRule {
		rules = append(rules, eval.Rule{
			ID:           st.RuleID,
			Name:         fmt.Sprintf("Progressive Rollout %.0f%%", pct),
			Enabled:      true,
			Percentage:   &pct,
			ServeVariant: "true",
		})
	}

	nowStr := now.UTC().Format(time.RFC3339)
	nextRev := curRev + 1

	var pres []eval.Prerequisite
	var excs []string
	_ = json.Unmarshal([]byte(preJ), &pres)
	_ = json.Unmarshal([]byte(excJ), &excs)
	nextState := FlagEnvState{
		FlagKey:          st.FlagKey,
		EnvKey:           st.EnvKey,
		Status:           "active",
		Enabled:          true,
		KillSwitch:       false,
		DefaultVariant:   defVar,
		OffVariant:       offVar,
		Prerequisites:    pres,
		ExcludedSubjects: excs,
		Rules:            rules,
		CurrentRevision:  nextRev,
		UpdatedBy:        0,
		UpdatedAt:        nowStr,
	}

	_, err = tx.Exec(`
		UPDATE flag_env_states
		SET status='active', enabled=1, rules_json=?, current_revision=?, updated_at=?
		WHERE flag_key=? AND env_key=?
	`, mustJSON(rules), nextRev, nowStr, st.FlagKey, st.EnvKey)
	if err != nil {
		return false, "", err
	}
	_, err = tx.Exec(`UPDATE rollout_steps SET status='executed', executed_at=? WHERE id=?`, nowStr, st.ID)
	if err != nil {
		return false, "", err
	}
	// Advance target_revision for remaining pending steps in this chain
	_, _ = tx.Exec(`UPDATE rollout_steps SET target_revision=? WHERE env_key=? AND flag_key=? AND status='pending' AND target_revision=?`,
		nextRev, st.EnvKey, st.FlagKey, curRev)

	revID := NewID("rev")
	_, _ = tx.Exec(`UPDATE revisions SET status='superseded' WHERE env_key=? AND flag_key=? AND status='active'`, st.EnvKey, st.FlagKey)
	_, err = tx.Exec(`
		INSERT INTO revisions(id, env_key, flag_key, revision, status, change_type, summary, snapshot_json, diff_json, impact_preview_json,
		                      created_by, created_by_name, reviewed_by, reviewed_by_name, created_at, reviewed_at, published_at)
		VALUES(?, ?, ?, ?, 'active', 'rollout_step', ?, ?, '[]', '[]', 0, 'Scheduler', 0, 'Scheduler', ?, ?, ?)
	`, revID, st.EnvKey, st.FlagKey, nextRev, fmt.Sprintf("Progressive rollout step to %.0f%%", pct), mustJSON(nextState), nowStr, nowStr, nowStr)
	if err != nil {
		return false, "", err
	}
	s.insertAuditTx(tx, st.EnvKey, "rollout", st.FlagKey, "execute_rollout_step", 0, "Scheduler", "", mustJSON(nextState), fmt.Sprintf("Rolled out to %.0f%%", pct), revID)

	if err := tx.Commit(); err != nil {
		return false, "", err
	}
	return true, st.EnvKey, nil
}

func (s *Store) FindDueRolloutStepIDs(now time.Time) ([]string, error) {
	rows, err := s.db.Query(`SELECT id FROM rollout_steps WHERE status = 'pending' AND scheduled_at <= ? ORDER BY scheduled_at ASC`, now.UTC().Format(time.RFC3339))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// Segments CRUD
func (s *Store) ListSegments(envKey string) ([]SegmentRecord, error) {
	rows, err := s.db.Query(`SELECT key, env_key, name, description, match_mode, conditions_json, included_subjects_json, excluded_subjects_json, version, updated_by, updated_at FROM segments WHERE env_key = ? ORDER BY updated_at DESC, key ASC`, envKey)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]SegmentRecord, 0)
	for rows.Next() {
		var seg SegmentRecord
		var cJ, iJ, eJ string
		if err := rows.Scan(&seg.Key, &seg.EnvKey, &seg.Name, &seg.Description, &seg.MatchMode, &cJ, &iJ, &eJ, &seg.Version, &seg.UpdatedBy, &seg.UpdatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(cJ), &seg.Conditions)
		_ = json.Unmarshal([]byte(iJ), &seg.IncludedSubjects)
		_ = json.Unmarshal([]byte(eJ), &seg.ExcludedSubjects)
		if seg.Conditions == nil {
			seg.Conditions = []eval.Condition{}
		}
		if seg.IncludedSubjects == nil {
			seg.IncludedSubjects = []string{}
		}
		if seg.ExcludedSubjects == nil {
			seg.ExcludedSubjects = []string{}
		}
		out = append(out, seg)
	}
	return out, rows.Err()
}

func (s *Store) UpsertSegment(seg SegmentRecord, actorID int, actorName string) (*SegmentRecord, error) {
	seg.Key = strings.TrimSpace(seg.Key)
	seg.Name = strings.TrimSpace(seg.Name)
	if seg.Key == "" || seg.Name == "" || seg.EnvKey == "" {
		return nil, fmt.Errorf("%w: key, envKey, and name are required", ErrValidation)
	}
	if seg.MatchMode != "any" {
		seg.MatchMode = "all"
	}
	if seg.Conditions == nil {
		seg.Conditions = []eval.Condition{}
	}
	if seg.IncludedSubjects == nil {
		seg.IncludedSubjects = []string{}
	}
	if seg.ExcludedSubjects == nil {
		seg.ExcludedSubjects = []string{}
	}
	now := NowUTC()
	var ver int
	_ = s.db.QueryRow(`SELECT version FROM segments WHERE key=? AND env_key=?`, seg.Key, seg.EnvKey).Scan(&ver)
	seg.Version = ver + 1
	seg.UpdatedBy = actorID
	seg.UpdatedAt = now

	_, err := s.db.Exec(`
		INSERT INTO segments(key, env_key, name, description, match_mode, conditions_json, included_subjects_json, excluded_subjects_json, version, updated_by, updated_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(key, env_key) DO UPDATE SET
			name=excluded.name, description=excluded.description, match_mode=excluded.match_mode,
			conditions_json=excluded.conditions_json, included_subjects_json=excluded.included_subjects_json,
			excluded_subjects_json=excluded.excluded_subjects_json, version=excluded.version,
			updated_by=excluded.updated_by, updated_at=excluded.updated_at
	`, seg.Key, seg.EnvKey, seg.Name, seg.Description, seg.MatchMode, mustJSON(seg.Conditions),
		mustJSON(seg.IncludedSubjects), mustJSON(seg.ExcludedSubjects), seg.Version, actorID, now)
	if err != nil {
		return nil, err
	}
	_ = s.RecordAudit(seg.EnvKey, "segment", seg.Key, "upsert_segment", actorID, actorName, "", mustJSON(seg), "Saved segment", "")
	return &seg, nil
}

func (s *Store) DeleteSegment(envKey, key string, actorID int, actorName string) error {
	res, err := s.db.Exec(`DELETE FROM segments WHERE env_key=? AND key=?`, envKey, key)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	_ = s.RecordAudit(envKey, "segment", key, "delete_segment", actorID, actorName, "", "", "Deleted segment", "")
	return nil
}

// Client Tokens (hash-only storage, shown once at creation)
func (s *Store) CreateClientToken(envKey, name, scope string, allowedFlags []string, actorID int, actorName string) (*ClientToken, error) {
	name = strings.TrimSpace(name)
	if name == "" || envKey == "" {
		return nil, fmt.Errorf("%w: envKey and name are required", ErrValidation)
	}
	if scope != "client_eval" {
		scope = "server_snapshot"
	}
	if allowedFlags == nil {
		allowedFlags = []string{}
	}
	rawBytes := make([]byte, 24)
	_, _ = rand.Read(rawBytes)
	plain := fmt.Sprintf("flg_%s_%s", envKey, hex.EncodeToString(rawBytes))
	prefix := plain[:14] + "..."
	hash := HashToken(plain)
	id := NewID("tok")
	now := NowUTC()

	_, err := s.db.Exec(`
		INSERT INTO client_tokens(id, env_key, name, token_prefix, token_hash, scope, allowed_flags_json, created_by, created_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, id, envKey, name, prefix, hash, scope, mustJSON(allowedFlags), actorID, now)
	if err != nil {
		return nil, err
	}
	_ = s.RecordAudit(envKey, "client_token", id, "create_token", actorID, actorName, "", mustJSON(map[string]any{
		"name": name, "scope": scope, "prefix": prefix,
	}), "Created SDK access token (secret never logged)", "")
	return &ClientToken{
		ID: id, EnvKey: envKey, Name: name, TokenPrefix: prefix, Scope: scope,
		AllowedFlags: allowedFlags, CreatedBy: actorID, CreatedAt: now, PlainToken: plain,
	}, nil
}

func (s *Store) ListClientTokens(envKey string) ([]ClientToken, error) {
	rows, err := s.db.Query(`
		SELECT id, env_key, name, token_prefix, scope, allowed_flags_json, last_used_at, last_etag, revoked_at, created_by, created_at
		FROM client_tokens WHERE env_key = ? ORDER BY created_at DESC
	`, envKey)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]ClientToken, 0)
	for rows.Next() {
		var t ClientToken
		var afJ string
		if err := rows.Scan(&t.ID, &t.EnvKey, &t.Name, &t.TokenPrefix, &t.Scope, &afJ, &t.LastUsedAt, &t.LastETag, &t.RevokedAt, &t.CreatedBy, &t.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(afJ), &t.AllowedFlags)
		if t.AllowedFlags == nil {
			t.AllowedFlags = []string{}
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Store) VerifyClientToken(plain string) (*ClientToken, error) {
	hash := HashToken(strings.TrimSpace(plain))
	var t ClientToken
	var afJ string
	err := s.db.QueryRow(`
		SELECT id, env_key, name, token_prefix, scope, allowed_flags_json, last_used_at, last_etag, revoked_at, created_by, created_at
		FROM client_tokens WHERE token_hash = ? AND revoked_at = ''
	`, hash).Scan(&t.ID, &t.EnvKey, &t.Name, &t.TokenPrefix, &t.Scope, &afJ, &t.LastUsedAt, &t.LastETag, &t.RevokedAt, &t.CreatedBy, &t.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(afJ), &t.AllowedFlags)
	return &t, nil
}

func (s *Store) RevokeClientToken(id string, actorID int, actorName string) error {
	now := NowUTC()
	res, err := s.db.Exec(`UPDATE client_tokens SET revoked_at=? WHERE id=? AND revoked_at=''`, now, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	_ = s.RecordAudit("all", "client_token", id, "revoke_token", actorID, actorName, "", "", "Revoked SDK token", id)
	return nil
}

func (s *Store) RecordPullStat(envKey, tokenID, clientName, etag string, notModified bool) {
	now := NowUTC()
	_, _ = s.db.Exec(`INSERT INTO pull_stats(id, env_key, token_id, client_name, etag, not_modified, pulled_at) VALUES(?, ?, ?, ?, ?, ?, ?)`,
		NewID("pul"), envKey, tokenID, clientName, etag, boolToInt(notModified), now)
	_, _ = s.db.Exec(`UPDATE client_tokens SET last_used_at=?, last_etag=? WHERE id=?`, now, etag, tokenID)
}

func (s *Store) RecordAnonymousEvalHit(envKey, flagKey, variantKey string) {
	now := NowUTC()
	date := time.Now().UTC().Format("2006-01-02")
	_, _ = s.db.Exec(`
		INSERT INTO eval_stats(env_key, flag_key, variant_key, bucket_date, hit_count, last_hit_at)
		VALUES(?, ?, ?, ?, 1, ?)
		ON CONFLICT(env_key, flag_key, variant_key, bucket_date) DO UPDATE SET
			hit_count = eval_stats.hit_count + 1,
			last_hit_at = excluded.last_hit_at
	`, envKey, flagKey, variantKey, date, now)
}

func (s *Store) GetClientFreshness(envKey string) ([]ClientFreshness, []FlagHitStat, error) {
	tokens, err := s.ListClientTokens(envKey)
	if err != nil {
		return nil, nil, err
	}
	since24h := time.Now().UTC().Add(-24 * time.Hour).Format(time.RFC3339)
	now := time.Now().UTC()

	freshness := make([]ClientFreshness, 0, len(tokens))
	for _, tk := range tokens {
		if tk.RevokedAt != "" {
			continue
		}
		cf := ClientFreshness{
			TokenID:      tk.ID,
			EnvKey:       tk.EnvKey,
			Name:         tk.Name,
			Scope:        tk.Scope,
			LastPulledAt: tk.LastUsedAt,
			LastETag:     tk.LastETag,
			AgeSeconds:   -1,
			Health:       "never",
		}
		_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(not_modified), 0) FROM pull_stats WHERE token_id=? AND pulled_at >= ?`, tk.ID, since24h).
			Scan(&cf.TotalPulls24h, &cf.NotModified24h)
		if tk.LastUsedAt != "" {
			if t, err := time.Parse(time.RFC3339, tk.LastUsedAt); err == nil {
				age := int64(now.Sub(t).Seconds())
				if age < 0 {
					age = 0
				}
				cf.AgeSeconds = age
				switch {
				case age <= 90:
					cf.Health = "healthy"
				case age <= 300:
					cf.Health = "stale"
				default:
					cf.Health = "offline"
				}
			}
		}
		freshness = append(freshness, cf)
	}

	// Flag hit distribution over last 30 days
	flags, err := s.ListFlags(envKey, "", "all", "all", false, false)
	if err != nil {
		return freshness, nil, err
	}
	since30d := now.AddDate(0, 0, -30).Format("2006-01-02")
	staleCutoff := now.AddDate(0, 0, -14).Format(time.RFC3339)

	hitStats := make([]FlagHitStat, 0, len(flags))
	for _, f := range flags {
		hs := FlagHitStat{
			FlagKey:  f.Key,
			FlagName: f.Name,
			Variants: make(map[string]int64),
		}
		rows, err := s.db.Query(`SELECT variant_key, SUM(hit_count), MAX(last_hit_at) FROM eval_stats WHERE env_key=? AND flag_key=? AND bucket_date >= ? GROUP BY variant_key`, envKey, f.Key, since30d)
		if err == nil {
			for rows.Next() {
				var vk, lastAt string
				var cnt int64
				if rows.Scan(&vk, &cnt, &lastAt) == nil {
					hs.Variants[vk] = cnt
					hs.TotalHits += cnt
					if lastAt > hs.LastHitAt {
						hs.LastHitAt = lastAt
					}
				}
			}
			rows.Close()
		}
		if hs.TotalHits == 0 || (hs.LastHitAt != "" && hs.LastHitAt < staleCutoff) {
			hs.StaleAlert = true
		}
		hitStats = append(hitStats, hs)
	}
	return freshness, hitStats, nil
}

func (s *Store) GetDashboard(envKey string) (*DashboardSummary, error) {
	flags, err := s.ListFlags(envKey, "", "all", "all", false, false)
	if err != nil {
		return nil, err
	}
	segs, _ := s.ListSegments(envKey)
	freshness, hitStats, _ := s.GetClientFreshness(envKey)

	sum := &DashboardSummary{
		EnvKey:        envKey,
		TotalFlags:    len(flags),
		SegmentsCount: len(segs),
		TotalClients:  len(freshness),
	}
	cutoffCleanup := time.Now().UTC().AddDate(0, 0, 14).Format("2006-01-02")
	for _, f := range flags {
		if f.EnvState != nil {
			if f.EnvState.KillSwitch || f.EnvState.Status == "killed" {
				sum.KilledFlags++
			} else if f.EnvState.Enabled && f.EnvState.Status == "active" {
				sum.ActiveFlags++
			}
		}
		if f.CleanupDate != "" && f.CleanupDate <= cutoffCleanup {
			sum.CleanupDueCount++
		}
		sum.ScheduledRollouts += f.ActiveSteps
	}
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM revisions WHERE env_key=? AND status='pending_review'`, envKey).Scan(&sum.PendingReviews)
	for _, c := range freshness {
		if c.Health == "healthy" {
			sum.HealthyClients++
		}
	}
	for _, hs := range hitStats {
		if hs.StaleAlert {
			sum.StaleFlagsCount++
		}
	}
	return sum, nil
}

// Templates CRUD
func (s *Store) ListTemplates() ([]FlagTemplate, error) {
	rows, err := s.db.Query(`SELECT id, name, description, type, variants_json, default_variant, off_variant, rules_json, tags_json, created_by, created_at FROM templates ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]FlagTemplate, 0)
	for rows.Next() {
		var t FlagTemplate
		var vJ, rJ, tgJ string
		if err := rows.Scan(&t.ID, &t.Name, &t.Description, &t.Type, &vJ, &t.DefaultVariant, &t.OffVariant, &rJ, &tgJ, &t.CreatedBy, &t.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(vJ), &t.Variants)
		_ = json.Unmarshal([]byte(rJ), &t.Rules)
		_ = json.Unmarshal([]byte(tgJ), &t.Tags)
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Store) CreateTemplate(t FlagTemplate, actorID int) (*FlagTemplate, error) {
	t.Name = strings.TrimSpace(t.Name)
	if t.Name == "" {
		return nil, fmt.Errorf("%w: template name required", ErrValidation)
	}
	if t.ID == "" {
		t.ID = NewID("tpl")
	}
	t.CreatedBy = actorID
	t.CreatedAt = NowUTC()
	if t.Type != "multivariate" {
		t.Type = "boolean"
	}
	_, err := s.db.Exec(`
		INSERT INTO templates(id, name, description, type, variants_json, default_variant, off_variant, rules_json, tags_json, created_by, created_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, t.ID, t.Name, t.Description, t.Type, mustJSON(t.Variants), t.DefaultVariant, t.OffVariant, mustJSON(t.Rules), mustJSON(t.Tags), t.CreatedBy, t.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &t, nil
}

func (s *Store) DeleteTemplate(id string) error {
	res, err := s.db.Exec(`DELETE FROM templates WHERE id=?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// Audit Events
func (s *Store) insertAuditTx(tx *sql.Tx, envKey, entityType, entityKey, action string, actorID int, actorName, beforeJSON, afterJSON, reason, reqID string) {
	_, _ = tx.Exec(`
		INSERT INTO audit_events(id, env_key, entity_type, entity_key, action, actor_userid, actor_name, before_json, after_json, reason, request_id, created_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, NewID("aud"), envKey, entityType, entityKey, action, actorID, actorName, beforeJSON, afterJSON, reason, reqID, NowUTC())
}

func (s *Store) RecordAudit(envKey, entityType, entityKey, action string, actorID int, actorName, beforeJSON, afterJSON, reason, reqID string) error {
	_, err := s.db.Exec(`
		INSERT INTO audit_events(id, env_key, entity_type, entity_key, action, actor_userid, actor_name, before_json, after_json, reason, request_id, created_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, NewID("aud"), envKey, entityType, entityKey, action, actorID, actorName, beforeJSON, afterJSON, reason, reqID, NowUTC())
	return err
}

func (s *Store) ListAuditEvents(envKey string, limit int) ([]AuditEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	sqlStr := `SELECT id, env_key, entity_type, entity_key, action, actor_userid, actor_name, before_json, after_json, reason, request_id, created_at FROM audit_events`
	var args []any
	if envKey != "" && envKey != "all" {
		sqlStr += ` WHERE env_key = ? OR env_key = 'all'`
		args = append(args, envKey)
	}
	sqlStr += ` ORDER BY created_at DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.db.Query(sqlStr, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AuditEvent, 0)
	for rows.Next() {
		var a AuditEvent
		if err := rows.Scan(&a.ID, &a.EnvKey, &a.EntityType, &a.EntityKey, &a.Action, &a.ActorUserID, &a.ActorName,
			&a.BeforeJSON, &a.AfterJSON, &a.Reason, &a.RequestID, &a.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}
