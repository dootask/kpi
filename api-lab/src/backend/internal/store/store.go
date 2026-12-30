package store

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"dootask-api-lab/internal/importer"
	"dootask-api-lab/internal/mockengine"
	"dootask-api-lab/internal/redact"
	"github.com/google/uuid"
	_ "modernc.org/sqlite"
)

type Store struct {
	db *sql.DB
}

func Open(dataDir string) (*Store, error) {
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, err
	}
	dbPath := filepath.Join(dataDir, "api-lab.db")
	dsn := fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(ON)", dbPath)
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) DB() *sql.DB {
	return s.db
}

func (s *Store) migrate() error {
	// NOTE: Intentionally NO personal secrets table anywhere in the schema!
	ddl := `
CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  owner_id INTEGER NOT NULL DEFAULT 0,
  owner_name TEXT NOT NULL DEFAULT '',
  shared_user_ids_json TEXT NOT NULL DEFAULT '[]',
  shared_dept_ids_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  parent_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_folders_collection ON folders(collection_id, sort_order);

CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  query_json TEXT NOT NULL DEFAULT '[]',
  headers_json TEXT NOT NULL DEFAULT '[]',
  body_type TEXT NOT NULL DEFAULT 'none',
  body_content TEXT NOT NULL DEFAULT '',
  auth_type TEXT NOT NULL DEFAULT 'none',
  auth_config_json TEXT NOT NULL DEFAULT '{}',
  timeout_ms INTEGER NOT NULL DEFAULT 15000,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by INTEGER NOT NULL DEFAULT 0,
  updated_by_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_requests_collection ON requests(collection_id, folder_id, sort_order);

CREATE TABLE IF NOT EXISTS request_revisions (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  actor_id INTEGER NOT NULL DEFAULT 0,
  actor_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revisions_req ON request_revisions(request_id, version DESC);

CREATE TABLE IF NOT EXISTS examples (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 200,
  content_type TEXT NOT NULL DEFAULT 'application/json',
  headers_json TEXT NOT NULL DEFAULT '[]',
  body TEXT NOT NULL DEFAULT '',
  redacted_fields_json TEXT NOT NULL DEFAULT '[]',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER NOT NULL DEFAULT 0,
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_examples_req ON examples(request_id, is_default DESC);

CREATE TABLE IF NOT EXISTS env_schemas (
  id TEXT PRIMARY KEY,
  env_key TEXT NOT NULL,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  is_production INTEGER NOT NULL DEFAULT 0,
  server_forward_enabled INTEGER NOT NULL DEFAULT 0,
  forward_timeout_ms INTEGER NOT NULL DEFAULT 15000,
  variables_json TEXT NOT NULL DEFAULT '[]',
  description TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_by INTEGER NOT NULL DEFAULT 0,
  updated_by_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mock_routes (
  id TEXT PRIMARY KEY,
  namespace TEXT NOT NULL,
  request_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  method TEXT NOT NULL,
  path_template TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  default_scenario_id TEXT NOT NULL DEFAULT '',
  access_key_hash TEXT NOT NULL DEFAULT '',
  rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
  max_body_bytes INTEGER NOT NULL DEFAULT 65536,
  quota_daily INTEGER NOT NULL DEFAULT 1000,
  expires_at TEXT NOT NULL DEFAULT '',
  owner_id INTEGER NOT NULL DEFAULT 0,
  owner_name TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mocks_ns_method ON mock_routes(namespace, method, status);

CREATE TABLE IF NOT EXISTS mock_scenarios (
  id TEXT PRIMARY KEY,
  route_id TEXT NOT NULL REFERENCES mock_routes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  scenario_key TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 200,
  content_type TEXT NOT NULL DEFAULT 'application/json',
  headers_json TEXT NOT NULL DEFAULT '[]',
  body TEXT NOT NULL DEFAULT '{}',
  delay_ms INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scenarios_route ON mock_scenarios(route_id, is_default DESC);

CREATE TABLE IF NOT EXISTS usage_counts (
  route_id TEXT NOT NULL REFERENCES mock_routes(id) ON DELETE CASCADE,
  day_key TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0,
  quota_warned INTEGER NOT NULL DEFAULT 0,
  last_hit_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (route_id, day_key)
);

CREATE TABLE IF NOT EXISTS request_history (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  request_id TEXT NOT NULL DEFAULT '',
  env_id TEXT NOT NULL DEFAULT '',
  env_name TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL,
  path_template TEXT NOT NULL,
  execution_mode TEXT NOT NULL DEFAULT 'browser_direct',
  status_code INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL DEFAULT 'success',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  response_size INTEGER NOT NULL DEFAULT 0,
  redacted_summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_user_time ON request_history(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  actor_id INTEGER NOT NULL DEFAULT 0,
  actor_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  diff_summary TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'ui',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_events(created_at DESC);

CREATE TABLE IF NOT EXISTS import_runs (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  source_format TEXT NOT NULL,
  filename TEXT NOT NULL DEFAULT '',
  created_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  skipped_scripts_json TEXT NOT NULL DEFAULT '[]',
  unsupported_items_json TEXT NOT NULL DEFAULT '[]',
  actor_id INTEGER NOT NULL DEFAULT 0,
  actor_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
`
	_, err := s.db.Exec(ddl)
	return err
}

func newID(prefix string) string {
	return prefix + "_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
}

func mustJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "[]"
	}
	return string(b)
}

func (s *Store) LogAudit(actorID int, actorName, action, resType, resID, summary, source string) {
	if source == "" {
		source = "ui"
	}
	safeSummary := redact.ScrubFreeText(summary)
	_, _ = s.db.Exec(`
		INSERT INTO audit_events (id, actor_id, actor_name, action, resource_type, resource_id, diff_summary, source, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		newID("aud"), actorID, actorName, action, resType, resID, safeSummary, source, NowUTC(),
	)
}

// --- Dashboard ---

func (s *Store) GetDashboard() (*DashboardKPI, error) {
	k := &DashboardKPI{}
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM collections WHERE status != 'archived'`).Scan(&k.CollectionCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM requests`).Scan(&k.RequestCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM examples`).Scan(&k.ExampleCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM mock_routes`).Scan(&k.TotalMockCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM mock_routes WHERE status = 'active' AND (expires_at = '' OR expires_at > ?)`, NowUTC()).Scan(&k.ActiveMockCount)
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(hit_count), 0) FROM usage_counts`).Scan(&k.TotalMockHits)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM env_schemas WHERE server_forward_enabled = 1`).Scan(&k.ForwardEnabledEnv)

	var coveredReqs int
	_ = s.db.QueryRow(`SELECT COUNT(DISTINCT request_id) FROM mock_routes WHERE request_id != '' AND status = 'active' AND (expires_at = '' OR expires_at > ?)`, NowUTC()).Scan(&coveredReqs)
	if k.RequestCount > 0 {
		k.MockCoverageRatio = float64(coveredReqs) / float64(k.RequestCount)
	}
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM requests r WHERE NOT EXISTS (SELECT 1 FROM examples e WHERE e.request_id = r.id)`).Scan(&k.UncoveredExamples)
	return k, nil
}

// --- Collections ---

func (s *Store) ListCollections(status, q string) ([]Collection, error) {
	query := `
		SELECT c.id, c.name, c.description, c.status, c.owner_id, c.owner_name,
		       c.shared_user_ids_json, c.shared_dept_ids_json, c.sort_order, c.version, c.created_at, c.updated_at,
		       (SELECT COUNT(*) FROM folders f WHERE f.collection_id = c.id),
		       (SELECT COUNT(*) FROM requests r WHERE r.collection_id = c.id)
		FROM collections c
		WHERE 1=1`
	args := make([]any, 0)
	if status != "" && status != "all" {
		query += ` AND c.status = ?`
		args = append(args, status)
	}
	if strings.TrimSpace(q) != "" {
		like := "%" + strings.TrimSpace(q) + "%"
		query += ` AND (c.name LIKE ? OR c.description LIKE ?)`
		args = append(args, like, like)
	}
	query += ` ORDER BY c.sort_order ASC, c.updated_at DESC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]Collection, 0)
	for rows.Next() {
		var c Collection
		var usersJSON, deptsJSON string
		if err := rows.Scan(
			&c.ID, &c.Name, &c.Description, &c.Status, &c.OwnerID, &c.OwnerName,
			&usersJSON, &deptsJSON, &c.SortOrder, &c.Version, &c.CreatedAt, &c.UpdatedAt,
			&c.FolderCount, &c.RequestCount,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(usersJSON), &c.SharedUserIDs)
		_ = json.Unmarshal([]byte(deptsJSON), &c.SharedDeptIDs)
		if c.SharedUserIDs == nil {
			c.SharedUserIDs = make([]int, 0)
		}
		if c.SharedDeptIDs == nil {
			c.SharedDeptIDs = make([]string, 0)
		}
		list = append(list, c)
	}
	return list, nil
}

func (s *Store) GetCollection(id string) (*Collection, error) {
	var c Collection
	var usersJSON, deptsJSON string
	err := s.db.QueryRow(`
		SELECT c.id, c.name, c.description, c.status, c.owner_id, c.owner_name,
		       c.shared_user_ids_json, c.shared_dept_ids_json, c.sort_order, c.version, c.created_at, c.updated_at,
		       (SELECT COUNT(*) FROM folders f WHERE f.collection_id = c.id),
		       (SELECT COUNT(*) FROM requests r WHERE r.collection_id = c.id)
		FROM collections c WHERE c.id = ?`, id,
	).Scan(
		&c.ID, &c.Name, &c.Description, &c.Status, &c.OwnerID, &c.OwnerName,
		&usersJSON, &deptsJSON, &c.SortOrder, &c.Version, &c.CreatedAt, &c.UpdatedAt,
		&c.FolderCount, &c.RequestCount,
	)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(usersJSON), &c.SharedUserIDs)
	_ = json.Unmarshal([]byte(deptsJSON), &c.SharedDeptIDs)
	if c.SharedUserIDs == nil {
		c.SharedUserIDs = make([]int, 0)
	}
	if c.SharedDeptIDs == nil {
		c.SharedDeptIDs = make([]string, 0)
	}
	return &c, nil
}

func (s *Store) CreateCollection(c Collection) (*Collection, error) {
	name := strings.TrimSpace(c.Name)
	if name == "" {
		return nil, fmt.Errorf("%w: collection name is required", ErrValidation)
	}
	if c.ID == "" {
		c.ID = newID("col")
	}
	if c.Status == "" {
		c.Status = "draft"
	}
	if c.SharedUserIDs == nil {
		c.SharedUserIDs = make([]int, 0)
	}
	if c.SharedDeptIDs == nil {
		c.SharedDeptIDs = make([]string, 0)
	}
	now := NowUTC()
	c.Version = 1
	c.CreatedAt = now
	c.UpdatedAt = now
	_, err := s.db.Exec(`
		INSERT INTO collections (id, name, description, status, owner_id, owner_name, shared_user_ids_json, shared_dept_ids_json, sort_order, version, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		c.ID, name, redact.ScrubFreeText(c.Description), c.Status, c.OwnerID, c.OwnerName,
		mustJSON(c.SharedUserIDs), mustJSON(c.SharedDeptIDs), c.SortOrder, c.Version, c.CreatedAt, c.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	s.LogAudit(c.OwnerID, c.OwnerName, "collection.create", "collection", c.ID, "Created collection "+name, "ui")
	return s.GetCollection(c.ID)
}

func (s *Store) UpdateCollection(id string, name, description string, sharedUsers []int, sharedDepts []string, actorID int, actorName string) (*Collection, error) {
	cur, err := s.GetCollection(id)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(name) == "" {
		name = cur.Name
	}
	if sharedUsers == nil {
		sharedUsers = cur.SharedUserIDs
	}
	if sharedDepts == nil {
		sharedDepts = cur.SharedDeptIDs
	}
	now := NowUTC()
	_, err = s.db.Exec(`
		UPDATE collections SET name = ?, description = ?, shared_user_ids_json = ?, shared_dept_ids_json = ?, version = version + 1, updated_at = ?
		WHERE id = ?`,
		strings.TrimSpace(name), redact.ScrubFreeText(description), mustJSON(sharedUsers), mustJSON(sharedDepts), now, id,
	)
	if err != nil {
		return nil, err
	}
	s.LogAudit(actorID, actorName, "collection.update", "collection", id, "Updated collection "+name, "ui")
	return s.GetCollection(id)
}

func (s *Store) TransitionCollectionStatus(id, nextStatus string, actorID int, actorName string) (*Collection, error) {
	cur, err := s.GetCollection(id)
	if err != nil {
		return nil, err
	}
	valid := map[string]map[string]bool{
		"draft":    {"shared": true, "archived": true},
		"shared":   {"draft": true, "archived": true},
		"archived": {"draft": true, "shared": true},
	}
	if cur.Status != nextStatus && !valid[cur.Status][nextStatus] {
		return nil, fmt.Errorf("%w: cannot transition collection from %s to %s", ErrInvalidState, cur.Status, nextStatus)
	}
	_, err = s.db.Exec(`UPDATE collections SET status = ?, version = version + 1, updated_at = ? WHERE id = ?`, nextStatus, NowUTC(), id)
	if err != nil {
		return nil, err
	}
	s.LogAudit(actorID, actorName, "collection.status", "collection", id, fmt.Sprintf("%s -> %s", cur.Status, nextStatus), "ui")
	return s.GetCollection(id)
}

func (s *Store) DeleteCollection(id string, actorID int, actorName string) error {
	cur, err := s.GetCollection(id)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`DELETE FROM collections WHERE id = ?`, id)
	if err != nil {
		return err
	}
	s.LogAudit(actorID, actorName, "collection.delete", "collection", id, "Deleted collection "+cur.Name, "ui")
	return nil
}

func (s *Store) GetCollectionTree(id string) (*CollectionTree, error) {
	col, err := s.GetCollection(id)
	if err != nil {
		return nil, err
	}
	folders, err := s.ListFolders(id)
	if err != nil {
		return nil, err
	}
	reqs, err := s.ListRequests(id, "", "")
	if err != nil {
		return nil, err
	}
	return &CollectionTree{
		Collection: *col,
		Folders:    folders,
		Requests:   reqs,
	}, nil
}

// --- Folders ---

func (s *Store) ListFolders(collectionID string) ([]Folder, error) {
	rows, err := s.db.Query(`
		SELECT id, collection_id, parent_id, name, sort_order, created_at, updated_at
		FROM folders WHERE collection_id = ? ORDER BY sort_order ASC, name ASC`, collectionID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Folder, 0)
	for rows.Next() {
		var f Folder
		if err := rows.Scan(&f.ID, &f.CollectionID, &f.ParentID, &f.Name, &f.SortOrder, &f.CreatedAt, &f.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, nil
}

func (s *Store) CreateFolder(collectionID, parentID, name string, sortOrder int) (*Folder, error) {
	if strings.TrimSpace(name) == "" {
		return nil, fmt.Errorf("%w: folder name is required", ErrValidation)
	}
	if _, err := s.GetCollection(collectionID); err != nil {
		return nil, err
	}
	f := Folder{
		ID:           newID("fld"),
		CollectionID: collectionID,
		ParentID:     parentID,
		Name:         strings.TrimSpace(name),
		SortOrder:    sortOrder,
		CreatedAt:    NowUTC(),
		UpdatedAt:    NowUTC(),
	}
	_, err := s.db.Exec(`
		INSERT INTO folders (id, collection_id, parent_id, name, sort_order, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		f.ID, f.CollectionID, f.ParentID, f.Name, f.SortOrder, f.CreatedAt, f.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &f, nil
}

func (s *Store) UpdateFolder(id, name string, sortOrder int) error {
	res, err := s.db.Exec(`UPDATE folders SET name = ?, sort_order = ?, updated_at = ? WHERE id = ?`, strings.TrimSpace(name), sortOrder, NowUTC(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) DeleteFolder(id string) error {
	_, _ = s.db.Exec(`UPDATE requests SET folder_id = '' WHERE folder_id = ?`, id)
	res, err := s.db.Exec(`DELETE FROM folders WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// --- Requests, Revisions & Examples ---

func sanitizeRequestForStorage(req *APIRequest) []string {
	req.Method = strings.ToUpper(strings.TrimSpace(req.Method))
	if req.Method == "" {
		req.Method = "GET"
	}
	req.Path = strings.TrimSpace(req.Path)
	if req.Path == "" {
		req.Path = "/"
	}
	if !strings.HasPrefix(req.Path, "/") {
		req.Path = "/" + req.Path
	}
	if req.BodyType == "" {
		req.BodyType = "none"
	}
	if req.AuthType == "" {
		req.AuthType = "none"
	}
	if req.TimeoutMS <= 0 {
		req.TimeoutMS = 15000
	}
	if req.AuthConfig == nil {
		req.AuthConfig = make(map[string]string)
	}
	// Strip any accidentally submitted secret fields from AuthConfig (declaration ONLY!)
	safeAuthCfg := make(map[string]string)
	for k, v := range req.AuthConfig {
		lk := strings.ToLower(k)
		if lk == "headername" || lk == "prefix" || lk == "in" || lk == "paramName" || lk == "paramname" || lk == "scheme" {
			safeAuthCfg[k] = v
		}
	}
	req.AuthConfig = safeAuthCfg

	redacted := make([]string, 0)
	var r1, r2, r3 []string
	req.Headers, r1 = redact.ScrubHeadersForRequestTemplate(req.Headers)
	req.Query, r2 = redact.ScrubKeyValues(req.Query, "query.")
	req.BodyContent, r3 = redact.ScrubJSONOrText(req.BodyContent)
	req.Description = redact.ScrubFreeText(req.Description)
	redacted = append(redacted, r1...)
	redacted = append(redacted, r2...)
	redacted = append(redacted, r3...)
	return redacted
}

func (s *Store) ListRequests(collectionID, folderID, q string) ([]APIRequest, error) {
	query := `
		SELECT r.id, r.collection_id, r.folder_id, r.name, r.description, r.method, r.path,
		       r.query_json, r.headers_json, r.body_type, r.body_content, r.auth_type, r.auth_config_json,
		       r.timeout_ms, r.is_favorite, r.sort_order, r.version, r.updated_by, r.updated_by_name,
		       r.created_at, r.updated_at,
		       (SELECT COUNT(*) FROM examples e WHERE e.request_id = r.id),
		       (SELECT COUNT(*) FROM mock_routes m WHERE m.request_id = r.id)
		FROM requests r WHERE 1=1`
	args := make([]any, 0)
	if collectionID != "" {
		query += ` AND r.collection_id = ?`
		args = append(args, collectionID)
	}
	if folderID != "" {
		query += ` AND r.folder_id = ?`
		args = append(args, folderID)
	}
	if strings.TrimSpace(q) != "" {
		like := "%" + strings.TrimSpace(q) + "%"
		query += ` AND (r.name LIKE ? OR r.path LIKE ? OR r.method LIKE ?)`
		args = append(args, like, like, like)
	}
	query += ` ORDER BY r.is_favorite DESC, r.sort_order ASC, r.updated_at DESC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]APIRequest, 0)
	for rows.Next() {
		req, err := scanRequest(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *req)
	}
	return out, nil
}

func (s *Store) GetRequest(id string) (*APIRequest, error) {
	row := s.db.QueryRow(`
		SELECT r.id, r.collection_id, r.folder_id, r.name, r.description, r.method, r.path,
		       r.query_json, r.headers_json, r.body_type, r.body_content, r.auth_type, r.auth_config_json,
		       r.timeout_ms, r.is_favorite, r.sort_order, r.version, r.updated_by, r.updated_by_name,
		       r.created_at, r.updated_at,
		       (SELECT COUNT(*) FROM examples e WHERE e.request_id = r.id),
		       (SELECT COUNT(*) FROM mock_routes m WHERE m.request_id = r.id)
		FROM requests r WHERE r.id = ?`, id)
	req, err := scanRequest(row)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	return req, err
}

type scanner interface {
	Scan(dest ...any) error
}

func scanRequest(sc scanner) (*APIRequest, error) {
	var r APIRequest
	var qJSON, hJSON, aJSON string
	var fav int
	if err := sc.Scan(
		&r.ID, &r.CollectionID, &r.FolderID, &r.Name, &r.Description, &r.Method, &r.Path,
		&qJSON, &hJSON, &r.BodyType, &r.BodyContent, &r.AuthType, &aJSON,
		&r.TimeoutMS, &fav, &r.SortOrder, &r.Version, &r.UpdatedBy, &r.UpdatedByName,
		&r.CreatedAt, &r.UpdatedAt, &r.ExampleCount, &r.MockCount,
	); err != nil {
		return nil, err
	}
	r.IsFavorite = fav == 1
	_ = json.Unmarshal([]byte(qJSON), &r.Query)
	_ = json.Unmarshal([]byte(hJSON), &r.Headers)
	_ = json.Unmarshal([]byte(aJSON), &r.AuthConfig)
	if r.Query == nil {
		r.Query = make([]redact.KeyValue, 0)
	}
	if r.Headers == nil {
		r.Headers = make([]redact.KeyValue, 0)
	}
	if r.AuthConfig == nil {
		r.AuthConfig = make(map[string]string)
	}
	return &r, nil
}

func (s *Store) CreateRequest(req APIRequest, summary string) (*APIRequest, []string, error) {
	if strings.TrimSpace(req.Name) == "" {
		return nil, nil, fmt.Errorf("%w: request name is required", ErrValidation)
	}
	if _, err := s.GetCollection(req.CollectionID); err != nil {
		return nil, nil, err
	}
	if req.ID == "" {
		req.ID = newID("req")
	}
	redacted := sanitizeRequestForStorage(&req)
	now := NowUTC()
	req.Version = 1
	req.CreatedAt = now
	req.UpdatedAt = now
	fav := 0
	if req.IsFavorite {
		fav = 1
	}

	_, err := s.db.Exec(`
		INSERT INTO requests (id, collection_id, folder_id, name, description, method, path, query_json, headers_json,
		                      body_type, body_content, auth_type, auth_config_json, timeout_ms, is_favorite, sort_order,
		                      version, updated_by, updated_by_name, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		req.ID, req.CollectionID, req.FolderID, strings.TrimSpace(req.Name), req.Description, req.Method, req.Path,
		mustJSON(req.Query), mustJSON(req.Headers), req.BodyType, req.BodyContent, req.AuthType, mustJSON(req.AuthConfig),
		req.TimeoutMS, fav, req.SortOrder, req.Version, req.UpdatedBy, req.UpdatedByName, req.CreatedAt, req.UpdatedAt,
	)
	if err != nil {
		return nil, nil, err
	}

	if summary == "" {
		summary = "Initial version"
	}
	s.saveRevision(req, summary, req.UpdatedBy, req.UpdatedByName)
	s.LogAudit(req.UpdatedBy, req.UpdatedByName, "request.create", "request", req.ID, req.Method+" "+req.Path, "ui")
	created, err := s.GetRequest(req.ID)
	return created, redacted, err
}

func (s *Store) UpdateRequest(id string, req APIRequest, summary string) (*APIRequest, []string, error) {
	cur, err := s.GetRequest(id)
	if err != nil {
		return nil, nil, err
	}
	req.ID = id
	req.CollectionID = cur.CollectionID
	if strings.TrimSpace(req.Name) == "" {
		req.Name = cur.Name
	}
	redacted := sanitizeRequestForStorage(&req)
	req.Version = cur.Version + 1
	req.CreatedAt = cur.CreatedAt
	req.UpdatedAt = NowUTC()
	fav := 0
	if req.IsFavorite {
		fav = 1
	}

	_, err = s.db.Exec(`
		UPDATE requests SET folder_id = ?, name = ?, description = ?, method = ?, path = ?,
		                    query_json = ?, headers_json = ?, body_type = ?, body_content = ?,
		                    auth_type = ?, auth_config_json = ?, timeout_ms = ?, is_favorite = ?,
		                    sort_order = ?, version = ?, updated_by = ?, updated_by_name = ?, updated_at = ?
		WHERE id = ?`,
		req.FolderID, strings.TrimSpace(req.Name), req.Description, req.Method, req.Path,
		mustJSON(req.Query), mustJSON(req.Headers), req.BodyType, req.BodyContent,
		req.AuthType, mustJSON(req.AuthConfig), req.TimeoutMS, fav,
		req.SortOrder, req.Version, req.UpdatedBy, req.UpdatedByName, req.UpdatedAt, id,
	)
	if err != nil {
		return nil, nil, err
	}
	if summary == "" {
		summary = fmt.Sprintf("Updated v%d", req.Version)
	}
	s.saveRevision(req, summary, req.UpdatedBy, req.UpdatedByName)
	s.LogAudit(req.UpdatedBy, req.UpdatedByName, "request.update", "request", id, fmt.Sprintf("%s %s (v%d)", req.Method, req.Path, req.Version), "ui")
	updated, err := s.GetRequest(id)
	return updated, redacted, err
}

func (s *Store) DuplicateRequest(id string, actorID int, actorName string) (*APIRequest, error) {
	cur, err := s.GetRequest(id)
	if err != nil {
		return nil, err
	}
	dup := *cur
	dup.ID = ""
	dup.Name = cur.Name + " (Copy)"
	dup.IsFavorite = false
	dup.UpdatedBy = actorID
	dup.UpdatedByName = actorName
	created, _, err := s.CreateRequest(dup, "Duplicated from "+cur.Name)
	return created, err
}

func (s *Store) ToggleFavorite(id string, fav bool) (*APIRequest, error) {
	v := 0
	if fav {
		v = 1
	}
	res, err := s.db.Exec(`UPDATE requests SET is_favorite = ?, updated_at = ? WHERE id = ?`, v, NowUTC(), id)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, ErrNotFound
	}
	return s.GetRequest(id)
}

func (s *Store) DeleteRequest(id string, actorID int, actorName string) error {
	cur, err := s.GetRequest(id)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`DELETE FROM requests WHERE id = ?`, id)
	if err != nil {
		return err
	}
	s.LogAudit(actorID, actorName, "request.delete", "request", id, cur.Method+" "+cur.Path, "ui")
	return nil
}

func (s *Store) saveRevision(req APIRequest, summary string, actorID int, actorName string) {
	_, _ = s.db.Exec(`
		INSERT INTO request_revisions (id, request_id, version, snapshot_json, summary, actor_id, actor_name, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		newID("rev"), req.ID, req.Version, mustJSON(req), redact.ScrubFreeText(summary), actorID, actorName, NowUTC(),
	)
}

func (s *Store) ListRevisions(requestID string) ([]RequestRevision, error) {
	rows, err := s.db.Query(`
		SELECT id, request_id, version, snapshot_json, summary, actor_id, actor_name, created_at
		FROM request_revisions WHERE request_id = ? ORDER BY version DESC LIMIT 50`, requestID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]RequestRevision, 0)
	for rows.Next() {
		var rev RequestRevision
		var snap string
		if err := rows.Scan(&rev.ID, &rev.RequestID, &rev.Version, &snap, &rev.Summary, &rev.ActorID, &rev.ActorName, &rev.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(snap), &rev.Snapshot)
		if rev.Snapshot.Query == nil {
			rev.Snapshot.Query = make([]redact.KeyValue, 0)
		}
		if rev.Snapshot.Headers == nil {
			rev.Snapshot.Headers = make([]redact.KeyValue, 0)
		}
		if rev.Snapshot.AuthConfig == nil {
			rev.Snapshot.AuthConfig = make(map[string]string)
		}
		out = append(out, rev)
	}
	return out, nil
}

func (s *Store) RestoreRevision(requestID, revID string, actorID int, actorName string) (*APIRequest, error) {
	var snap string
	var ver int
	err := s.db.QueryRow(`SELECT snapshot_json, version FROM request_revisions WHERE id = ? AND request_id = ?`, revID, requestID).Scan(&snap, &ver)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var target APIRequest
	if err := json.Unmarshal([]byte(snap), &target); err != nil {
		return nil, err
	}
	target.UpdatedBy = actorID
	target.UpdatedByName = actorName
	updated, _, err := s.UpdateRequest(requestID, target, fmt.Sprintf("Restored from v%d", ver))
	return updated, err
}

// --- Batch Operations ---

func (s *Store) BatchMoveFolder(collectionID string, requestIDs []string, targetFolderID string, actorID int, actorName string) (int, error) {
	if len(requestIDs) == 0 {
		return 0, nil
	}
	moved := 0
	now := NowUTC()
	for _, rid := range requestIDs {
		res, err := s.db.Exec(`UPDATE requests SET folder_id = ?, updated_at = ? WHERE id = ? AND collection_id = ?`, targetFolderID, now, rid, collectionID)
		if err == nil {
			if n, _ := res.RowsAffected(); n > 0 {
				moved++
			}
		}
	}
	s.LogAudit(actorID, actorName, "request.batch_move", "collection", collectionID, fmt.Sprintf("Moved %d requests to folder %q", moved, targetFolderID), "ui")
	return moved, nil
}

func (s *Store) BatchRenameVariable(collectionID, oldName, newName string, actorID int, actorName string) (int, error) {
	oldName = strings.TrimSpace(oldName)
	newName = strings.TrimSpace(newName)
	if oldName == "" || newName == "" || oldName == newName {
		return 0, fmt.Errorf("%w: valid oldName and newName are required", ErrValidation)
	}
	oldToken := "{{" + oldName + "}}"
	newToken := "{{" + newName + "}}"
	reqs, err := s.ListRequests(collectionID, "", "")
	if err != nil {
		return 0, err
	}
	updatedCount := 0
	for _, r := range reqs {
		changed := false
		if strings.Contains(r.Path, oldToken) {
			r.Path = strings.ReplaceAll(r.Path, oldToken, newToken)
			changed = true
		}
		if strings.Contains(r.BodyContent, oldToken) {
			r.BodyContent = strings.ReplaceAll(r.BodyContent, oldToken, newToken)
			changed = true
		}
		for i := range r.Query {
			if strings.Contains(r.Query[i].Value, oldToken) {
				r.Query[i].Value = strings.ReplaceAll(r.Query[i].Value, oldToken, newToken)
				changed = true
			}
		}
		for i := range r.Headers {
			if strings.Contains(r.Headers[i].Value, oldToken) {
				r.Headers[i].Value = strings.ReplaceAll(r.Headers[i].Value, oldToken, newToken)
				changed = true
			}
		}
		if changed {
			r.UpdatedBy = actorID
			r.UpdatedByName = actorName
			_, _, err := s.UpdateRequest(r.ID, r, fmt.Sprintf("Migrated variable %s -> %s", oldToken, newToken))
			if err == nil {
				updatedCount++
			}
		}
	}
	s.LogAudit(actorID, actorName, "collection.batch_rename_var", "collection", collectionID, fmt.Sprintf("Migrated %s -> %s across %d requests", oldToken, newToken, updatedCount), "ui")
	return updatedCount, nil
}

// --- Examples (Always Redacted Before Persistence!) ---

func (s *Store) ListExamples(requestID string) ([]ResponseExample, error) {
	rows, err := s.db.Query(`
		SELECT id, request_id, name, status_code, content_type, headers_json, body, redacted_fields_json,
		       is_default, created_by, created_by_name, created_at, updated_at
		FROM examples WHERE request_id = ? ORDER BY is_default DESC, created_at DESC`, requestID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]ResponseExample, 0)
	for rows.Next() {
		var e ResponseExample
		var hJSON, rJSON string
		var isDef int
		if err := rows.Scan(
			&e.ID, &e.RequestID, &e.Name, &e.StatusCode, &e.ContentType, &hJSON, &e.Body, &rJSON,
			&isDef, &e.CreatedBy, &e.CreatedByName, &e.CreatedAt, &e.UpdatedAt,
		); err != nil {
			return nil, err
		}
		e.IsDefault = isDef == 1
		_ = json.Unmarshal([]byte(hJSON), &e.Headers)
		_ = json.Unmarshal([]byte(rJSON), &e.RedactedFields)
		if e.Headers == nil {
			e.Headers = make([]redact.KeyValue, 0)
		}
		if e.RedactedFields == nil {
			e.RedactedFields = make([]string, 0)
		}
		out = append(out, e)
	}
	return out, nil
}

func (s *Store) GetExample(id string) (*ResponseExample, error) {
	var e ResponseExample
	var hJSON, rJSON string
	var isDef int
	err := s.db.QueryRow(`
		SELECT id, request_id, name, status_code, content_type, headers_json, body, redacted_fields_json,
		       is_default, created_by, created_by_name, created_at, updated_at
		FROM examples WHERE id = ?`, id,
	).Scan(
		&e.ID, &e.RequestID, &e.Name, &e.StatusCode, &e.ContentType, &hJSON, &e.Body, &rJSON,
		&isDef, &e.CreatedBy, &e.CreatedByName, &e.CreatedAt, &e.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	e.IsDefault = isDef == 1
	_ = json.Unmarshal([]byte(hJSON), &e.Headers)
	_ = json.Unmarshal([]byte(rJSON), &e.RedactedFields)
	if e.Headers == nil {
		e.Headers = make([]redact.KeyValue, 0)
	}
	if e.RedactedFields == nil {
		e.RedactedFields = make([]string, 0)
	}
	return &e, nil
}

func (s *Store) CreateExample(ex ResponseExample) (*ResponseExample, error) {
	if _, err := s.GetRequest(ex.RequestID); err != nil {
		return nil, err
	}
	if strings.TrimSpace(ex.Name) == "" {
		ex.Name = fmt.Sprintf("HTTP %d Example", ex.StatusCode)
	}
	if ex.StatusCode <= 0 {
		ex.StatusCode = 200
	}
	if ex.ContentType == "" {
		ex.ContentType = "application/json"
	}
	if ex.ID == "" {
		ex.ID = newID("ex")
	}

	// Mandatory redaction before persistence!
	cleanHeaders, rh := redact.ScrubKeyValues(ex.Headers, "header.")
	cleanBody, rb := redact.ScrubJSONOrText(ex.Body)
	ex.Headers = cleanHeaders
	ex.Body = cleanBody
	ex.RedactedFields = append(rh, rb...)
	if ex.RedactedFields == nil {
		ex.RedactedFields = make([]string, 0)
	}

	now := NowUTC()
	ex.CreatedAt = now
	ex.UpdatedAt = now
	isDef := 0
	if ex.IsDefault {
		isDef = 1
		_, _ = s.db.Exec(`UPDATE examples SET is_default = 0 WHERE request_id = ?`, ex.RequestID)
	}

	_, err := s.db.Exec(`
		INSERT INTO examples (id, request_id, name, status_code, content_type, headers_json, body, redacted_fields_json, is_default, created_by, created_by_name, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		ex.ID, ex.RequestID, strings.TrimSpace(ex.Name), ex.StatusCode, ex.ContentType,
		mustJSON(ex.Headers), ex.Body, mustJSON(ex.RedactedFields), isDef, ex.CreatedBy, ex.CreatedByName, ex.CreatedAt, ex.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	s.LogAudit(ex.CreatedBy, ex.CreatedByName, "example.create", "example", ex.ID, fmt.Sprintf("Saved redacted example %q (%d fields scrubbed)", ex.Name, len(ex.RedactedFields)), "ui")
	return s.GetExample(ex.ID)
}

func (s *Store) DeleteExample(id string, actorID int, actorName string) error {
	res, err := s.db.Exec(`DELETE FROM examples WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	s.LogAudit(actorID, actorName, "example.delete", "example", id, "Deleted example", "ui")
	return nil
}

// --- Export (Guaranteed Redacted) ---

func (s *Store) ExportCollection(collectionID string) (*ExportBundle, error) {
	tree, err := s.GetCollectionTree(collectionID)
	if err != nil {
		return nil, err
	}
	exportedReqs := make([]ExportedRequest, 0, len(tree.Requests))
	for _, r := range tree.Requests {
		// Re-scrub on export as defense in depth
		sanitizeRequestForStorage(&r)
		exs, err := s.ListExamples(r.ID)
		if err != nil {
			return nil, err
		}
		for i := range exs {
			exs[i].Headers, _ = redact.ScrubKeyValues(exs[i].Headers, "header.")
			exs[i].Body, _ = redact.ScrubJSONOrText(exs[i].Body)
		}
		exportedReqs = append(exportedReqs, ExportedRequest{
			Request:  r,
			Examples: exs,
		})
	}
	return &ExportBundle{
		FormatVersion:  "api-lab-export/1.0",
		ExportedAt:     NowUTC(),
		RedactedNotice: "All personal secrets, authorization headers, cookies, tokens, and API keys are stripped prior to export.",
		Collection:     tree.Collection,
		Folders:        tree.Folders,
		Requests:       exportedReqs,
	}, nil
}

// --- Environments (env_schemas: ZERO Secret Values Persisted!) ---

func (s *Store) ListEnvironments() ([]EnvSchema, error) {
	rows, err := s.db.Query(`
		SELECT id, env_key, name, base_url, is_production, server_forward_enabled, forward_timeout_ms,
		       variables_json, description, version, updated_by, updated_by_name, created_at, updated_at
		FROM env_schemas ORDER BY CASE env_key WHEN 'dev' THEN 1 WHEN 'staging' THEN 2 WHEN 'prod' THEN 3 ELSE 4 END, name ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]EnvSchema, 0)
	for rows.Next() {
		env, err := scanEnv(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *env)
	}
	return out, nil
}

func (s *Store) GetEnvironment(id string) (*EnvSchema, error) {
	row := s.db.QueryRow(`
		SELECT id, env_key, name, base_url, is_production, server_forward_enabled, forward_timeout_ms,
		       variables_json, description, version, updated_by, updated_by_name, created_at, updated_at
		FROM env_schemas WHERE id = ?`, id,
	)
	env, err := scanEnv(row)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	return env, err
}

func scanEnv(sc scanner) (*EnvSchema, error) {
	var e EnvSchema
	var isProd, fwd int
	var varsJSON string
	if err := sc.Scan(
		&e.ID, &e.EnvKey, &e.Name, &e.BaseURL, &isProd, &fwd, &e.ForwardTimeoutMS,
		&varsJSON, &e.Description, &e.Version, &e.UpdatedBy, &e.UpdatedByName, &e.CreatedAt, &e.UpdatedAt,
	); err != nil {
		return nil, err
	}
	e.IsProduction = isProd == 1
	e.ServerForwardEnabled = fwd == 1
	_ = json.Unmarshal([]byte(varsJSON), &e.Variables)
	if e.Variables == nil {
		e.Variables = make([]redact.EnvVarDef, 0)
	}
	return &e, nil
}

func (s *Store) UpsertEnvironment(env EnvSchema) (*EnvSchema, []string, error) {
	if strings.TrimSpace(env.Name) == "" {
		return nil, nil, fmt.Errorf("%w: environment name is required", ErrValidation)
	}
	if strings.TrimSpace(env.BaseURL) == "" {
		return nil, nil, fmt.Errorf("%w: baseUrl is required", ErrValidation)
	}
	if env.EnvKey == "" {
		env.EnvKey = "custom"
	}
	if env.ForwardTimeoutMS <= 0 {
		env.ForwardTimeoutMS = 15000
	}
	if env.ForwardTimeoutMS > 30000 {
		env.ForwardTimeoutMS = 30000
	}
	// Enforce zero secret values in env_schemas!
	cleanVars, stripped := redact.ScrubEnvVariables(env.Variables)
	env.Variables = cleanVars

	isProd := 0
	if env.IsProduction || env.EnvKey == "prod" {
		isProd = 1
		env.IsProduction = true
	}
	fwd := 0
	if env.ServerForwardEnabled {
		fwd = 1
	}
	now := NowUTC()

	exists := false
	if env.ID != "" {
		if _, err := s.GetEnvironment(env.ID); err == nil {
			exists = true
		} else if err != ErrNotFound {
			return nil, nil, err
		}
	}

	if !exists {
		if env.ID == "" {
			env.ID = newID("env")
		}
		env.Version = 1
		env.CreatedAt = now
		env.UpdatedAt = now
		_, err := s.db.Exec(`
			INSERT INTO env_schemas (id, env_key, name, base_url, is_production, server_forward_enabled, forward_timeout_ms,
			                         variables_json, description, version, updated_by, updated_by_name, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			env.ID, env.EnvKey, strings.TrimSpace(env.Name), strings.TrimRight(strings.TrimSpace(env.BaseURL), "/"),
			isProd, fwd, env.ForwardTimeoutMS, mustJSON(env.Variables), redact.ScrubFreeText(env.Description),
			env.Version, env.UpdatedBy, env.UpdatedByName, env.CreatedAt, env.UpdatedAt,
		)
		if err != nil {
			return nil, nil, err
		}
		s.LogAudit(env.UpdatedBy, env.UpdatedByName, "env.create", "environment", env.ID, fmt.Sprintf("Created env %s (%s, forward=%v)", env.Name, env.BaseURL, env.ServerForwardEnabled), "ui")
	} else {
		_, err := s.db.Exec(`
			UPDATE env_schemas SET env_key = ?, name = ?, base_url = ?, is_production = ?, server_forward_enabled = ?,
			                       forward_timeout_ms = ?, variables_json = ?, description = ?, version = version + 1,
			                       updated_by = ?, updated_by_name = ?, updated_at = ?
			WHERE id = ?`,
			env.EnvKey, strings.TrimSpace(env.Name), strings.TrimRight(strings.TrimSpace(env.BaseURL), "/"),
			isProd, fwd, env.ForwardTimeoutMS, mustJSON(env.Variables), redact.ScrubFreeText(env.Description),
			env.UpdatedBy, env.UpdatedByName, now, env.ID,
		)
		if err != nil {
			return nil, nil, err
		}
		s.LogAudit(env.UpdatedBy, env.UpdatedByName, "env.update", "environment", env.ID, fmt.Sprintf("Updated env %s (forward=%v)", env.Name, env.ServerForwardEnabled), "ui")
	}
	saved, err := s.GetEnvironment(env.ID)
	return saved, stripped, err
}

func (s *Store) DeleteEnvironment(id string, actorID int, actorName string) error {
	cur, err := s.GetEnvironment(id)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`DELETE FROM env_schemas WHERE id = ?`, id)
	if err != nil {
		return err
	}
	s.LogAudit(actorID, actorName, "env.delete", "environment", id, "Deleted env "+cur.Name, "ui")
	return nil
}

// --- Static Mock Routes & Scenarios ---

func (s *Store) ListMockRoutes(namespace, status string) ([]MockRoute, error) {
	query := `
		SELECT id, namespace, request_id, name, method, path_template, status, default_scenario_id,
		       access_key_hash, rate_limit_per_min, max_body_bytes, quota_daily, expires_at,
		       owner_id, owner_name, version, created_at, updated_at
		FROM mock_routes WHERE 1=1`
	args := make([]any, 0)
	if strings.TrimSpace(namespace) != "" && namespace != "all" {
		query += ` AND namespace = ?`
		args = append(args, strings.TrimSpace(namespace))
	}
	if strings.TrimSpace(status) != "" && status != "all" {
		query += ` AND status = ?`
		args = append(args, strings.TrimSpace(status))
	}
	query += ` ORDER BY namespace ASC, method ASC, path_template ASC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]MockRoute, 0)
	for rows.Next() {
		r, err := s.scanMockRoute(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *r)
	}
	for i := range out {
		s.hydrateMockRoute(&out[i])
	}
	return out, nil
}

func (s *Store) GetMockRoute(id string) (*MockRoute, error) {
	row := s.db.QueryRow(`
		SELECT id, namespace, request_id, name, method, path_template, status, default_scenario_id,
		       access_key_hash, rate_limit_per_min, max_body_bytes, quota_daily, expires_at,
		       owner_id, owner_name, version, created_at, updated_at
		FROM mock_routes WHERE id = ?`, id,
	)
	r, err := s.scanMockRoute(row)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	s.hydrateMockRoute(r)
	return r, nil
}

func (s *Store) scanMockRoute(sc scanner) (*MockRoute, error) {
	var r MockRoute
	if err := sc.Scan(
		&r.ID, &r.Namespace, &r.RequestID, &r.Name, &r.Method, &r.PathTemplate, &r.Status,
		&r.DefaultScenarioID, &r.AccessKeyHash, &r.RateLimitPerMin, &r.MaxBodyBytes, &r.QuotaDaily,
		&r.ExpiresAt, &r.OwnerID, &r.OwnerName, &r.Version, &r.CreatedAt, &r.UpdatedAt,
	); err != nil {
		return nil, err
	}
	r.HasAccessKey = r.AccessKeyHash != ""
	if mockengine.IsExactStaticPath(r.PathTemplate) {
		r.MatchPriority = "exact_static"
	} else {
		r.MatchPriority = "parameterized"
	}
	if r.Status == "active" && mockengine.IsExpired(r.Status, r.ExpiresAt, time.Now().UTC()) {
		r.Status = "expired"
	}
	return &r, nil
}

func (s *Store) hydrateMockRoute(r *MockRoute) {
	r.Scenarios = s.ListMockScenarios(r.ID)
	todayKey := time.Now().UTC().Format("2006-01-02")
	_ = s.db.QueryRow(`SELECT COALESCE(hit_count, 0) FROM usage_counts WHERE route_id = ? AND day_key = ?`, r.ID, todayKey).Scan(&r.TodayHits)
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(hit_count), 0) FROM usage_counts WHERE route_id = ?`, r.ID).Scan(&r.TotalHits)
	if r.QuotaDaily > 0 && float64(r.TodayHits) >= float64(r.QuotaDaily)*0.8 {
		r.QuotaAlert = true
	}
}

func (s *Store) ListMockScenarios(routeID string) []MockScenario {
	rows, err := s.db.Query(`
		SELECT id, route_id, name, scenario_key, status_code, content_type, headers_json, body, delay_ms, is_default, created_at, updated_at
		FROM mock_scenarios WHERE route_id = ? ORDER BY is_default DESC, created_at ASC`, routeID,
	)
	if err != nil {
		return make([]MockScenario, 0)
	}
	defer rows.Close()
	out := make([]MockScenario, 0)
	for rows.Next() {
		var sc MockScenario
		var hJSON string
		var isDef int
		if err := rows.Scan(&sc.ID, &sc.RouteID, &sc.Name, &sc.ScenarioKey, &sc.StatusCode, &sc.ContentType, &hJSON, &sc.Body, &sc.DelayMS, &isDef, &sc.CreatedAt, &sc.UpdatedAt); err != nil {
			continue
		}
		sc.IsDefault = isDef == 1
		_ = json.Unmarshal([]byte(hJSON), &sc.Headers)
		if sc.Headers == nil {
			sc.Headers = make([]redact.KeyValue, 0)
		}
		out = append(out, sc)
	}
	return out
}

func (s *Store) RouteCandidates(namespace string) ([]mockengine.RouteCandidate, error) {
	rows, err := s.db.Query(`SELECT id, namespace, method, path_template, status, expires_at FROM mock_routes WHERE namespace = ?`, strings.ToLower(strings.TrimSpace(namespace)))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]mockengine.RouteCandidate, 0)
	for rows.Next() {
		var c mockengine.RouteCandidate
		if err := rows.Scan(&c.ID, &c.Namespace, &c.Method, &c.PathTemplate, &c.Status, &c.ExpiresAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

func (s *Store) CreateMockRoute(r MockRoute, initialScenario *MockScenario, rawAccessKey string) (*MockRoute, error) {
	r.Namespace = strings.ToLower(strings.TrimSpace(r.Namespace))
	if !mockengine.IsValidNamespace(r.Namespace) {
		return nil, fmt.Errorf("%w: namespace must be 2-48 lowercase alphanumeric characters or hyphens", ErrValidation)
	}
	r.Method = strings.ToUpper(strings.TrimSpace(r.Method))
	if r.Method == "" {
		r.Method = "GET"
	}
	r.PathTemplate = mockengine.NormalizePath(r.PathTemplate)
	if strings.TrimSpace(r.Name) == "" {
		r.Name = r.Method + " " + r.PathTemplate
	}
	if r.Status == "" {
		r.Status = "draft"
	}
	if r.RateLimitPerMin <= 0 {
		r.RateLimitPerMin = mockengine.DefaultRatePerMin
	}
	if r.MaxBodyBytes <= 0 {
		r.MaxBodyBytes = mockengine.DefaultMaxBody
	}
	if r.QuotaDaily <= 0 {
		r.QuotaDaily = 1000
	}

	// Conflict pre-check
	existing, _ := s.RouteCandidates(r.Namespace)
	conflict := mockengine.CheckConflict(existing, "", r.Namespace, r.Method, r.PathTemplate)
	if conflict.HasExactConflict {
		return nil, fmt.Errorf("%w: duplicate mock route %s %s in namespace %s", ErrConflict, r.Method, r.PathTemplate, r.Namespace)
	}

	if r.ID == "" {
		r.ID = newID("mck")
	}
	if rawAccessKey != "" {
		r.AccessKeyHash = mockengine.HashAccessKey(rawAccessKey)
	}
	now := NowUTC()
	r.Version = 1
	r.CreatedAt = now
	r.UpdatedAt = now

	_, err := s.db.Exec(`
		INSERT INTO mock_routes (id, namespace, request_id, name, method, path_template, status, default_scenario_id,
		                         access_key_hash, rate_limit_per_min, max_body_bytes, quota_daily, expires_at,
		                         owner_id, owner_name, version, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		r.ID, r.Namespace, r.RequestID, strings.TrimSpace(r.Name), r.Method, r.PathTemplate, r.Status,
		r.DefaultScenarioID, r.AccessKeyHash, r.RateLimitPerMin, r.MaxBodyBytes, r.QuotaDaily, r.ExpiresAt,
		r.OwnerID, r.OwnerName, r.Version, r.CreatedAt, r.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	if initialScenario != nil {
		initialScenario.RouteID = r.ID
		initialScenario.IsDefault = true
		if _, err := s.UpsertMockScenario(*initialScenario); err != nil {
			return nil, err
		}
	}

	s.LogAudit(r.OwnerID, r.OwnerName, "mock.create", "mock_route", r.ID, fmt.Sprintf("/mock/%s%s (%s)", r.Namespace, r.PathTemplate, r.Status), "ui")
	return s.GetMockRoute(r.ID)
}

func (s *Store) UpdateMockRoute(id string, upd MockRoute, rawAccessKey string, clearAccessKey bool, actorID int, actorName string) (*MockRoute, error) {
	cur, err := s.GetMockRoute(id)
	if err != nil {
		return nil, err
	}
	ns := strings.ToLower(strings.TrimSpace(upd.Namespace))
	if ns == "" {
		ns = cur.Namespace
	}
	if !mockengine.IsValidNamespace(ns) {
		return nil, fmt.Errorf("%w: invalid namespace", ErrValidation)
	}
	method := strings.ToUpper(strings.TrimSpace(upd.Method))
	if method == "" {
		method = cur.Method
	}
	pathTpl := mockengine.NormalizePath(upd.PathTemplate)
	if upd.PathTemplate == "" {
		pathTpl = cur.PathTemplate
	}
	existing, _ := s.RouteCandidates(ns)
	conflict := mockengine.CheckConflict(existing, id, ns, method, pathTpl)
	if conflict.HasExactConflict {
		return nil, fmt.Errorf("%w: duplicate mock route %s %s in namespace %s", ErrConflict, method, pathTpl, ns)
	}

	keyHash := cur.AccessKeyHash
	if clearAccessKey {
		keyHash = ""
	} else if strings.TrimSpace(rawAccessKey) != "" {
		keyHash = mockengine.HashAccessKey(rawAccessKey)
	}
	if upd.RateLimitPerMin <= 0 {
		upd.RateLimitPerMin = cur.RateLimitPerMin
	}
	if upd.MaxBodyBytes <= 0 {
		upd.MaxBodyBytes = cur.MaxBodyBytes
	}
	if upd.QuotaDaily <= 0 {
		upd.QuotaDaily = cur.QuotaDaily
	}
	name := strings.TrimSpace(upd.Name)
	if name == "" {
		name = cur.Name
	}

	_, err = s.db.Exec(`
		UPDATE mock_routes SET namespace = ?, name = ?, method = ?, path_template = ?, access_key_hash = ?,
		                       rate_limit_per_min = ?, max_body_bytes = ?, quota_daily = ?, expires_at = ?,
		                       version = version + 1, updated_at = ?
		WHERE id = ?`,
		ns, name, method, pathTpl, keyHash, upd.RateLimitPerMin, upd.MaxBodyBytes, upd.QuotaDaily, upd.ExpiresAt, NowUTC(), id,
	)
	if err != nil {
		return nil, err
	}
	s.LogAudit(actorID, actorName, "mock.update", "mock_route", id, fmt.Sprintf("Updated /mock/%s%s", ns, pathTpl), "ui")
	return s.GetMockRoute(id)
}

func (s *Store) TransitionMockStatus(id, nextStatus string, actorID int, actorName string) (*MockRoute, error) {
	cur, err := s.GetMockRoute(id)
	if err != nil {
		return nil, err
	}
	allowed := map[string]bool{"draft": true, "active": true, "paused": true, "expired": true}
	if !allowed[nextStatus] {
		return nil, fmt.Errorf("%w: invalid mock status %q", ErrInvalidState, nextStatus)
	}
	// If reactivating an expired route whose expiresAt is in the past, clear expiresAt so it can serve
	expiresAt := cur.ExpiresAt
	if nextStatus == "active" && mockengine.IsExpired("active", expiresAt, time.Now().UTC()) {
		expiresAt = ""
	}
	_, err = s.db.Exec(`UPDATE mock_routes SET status = ?, expires_at = ?, version = version + 1, updated_at = ? WHERE id = ?`, nextStatus, expiresAt, NowUTC(), id)
	if err != nil {
		return nil, err
	}
	s.LogAudit(actorID, actorName, "mock.status", "mock_route", id, fmt.Sprintf("%s -> %s", cur.Status, nextStatus), "ui")
	return s.GetMockRoute(id)
}

func (s *Store) DeleteMockRoute(id string, actorID int, actorName string) error {
	cur, err := s.GetMockRoute(id)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`DELETE FROM mock_routes WHERE id = ?`, id)
	if err != nil {
		return err
	}
	s.LogAudit(actorID, actorName, "mock.delete", "mock_route", id, fmt.Sprintf("Deleted /mock/%s%s", cur.Namespace, cur.PathTemplate), "ui")
	return nil
}

func (s *Store) UpsertMockScenario(sc MockScenario) (*MockScenario, error) {
	if strings.TrimSpace(sc.RouteID) == "" {
		return nil, fmt.Errorf("%w: routeId is required", ErrValidation)
	}
	if strings.TrimSpace(sc.Name) == "" {
		sc.Name = "Default"
	}
	if strings.TrimSpace(sc.ScenarioKey) == "" {
		sc.ScenarioKey = "default"
	}
	if sc.StatusCode < 100 || sc.StatusCode > 599 {
		sc.StatusCode = 200
	}
	if sc.DelayMS < 0 {
		sc.DelayMS = 0
	}
	if sc.DelayMS > mockengine.MaxDelayMS {
		sc.DelayMS = mockengine.MaxDelayMS
	}
	// Restrict to safe content types and scrub any secret values
	sc.ContentType = mockengine.SanitizeContentType(sc.ContentType)
	sc.Headers, _ = redact.ScrubKeyValues(sc.Headers, "mock.header.")
	sc.Body, _ = redact.ScrubJSONOrText(sc.Body)

	now := NowUTC()
	isDef := 0
	if sc.IsDefault {
		isDef = 1
		_, _ = s.db.Exec(`UPDATE mock_scenarios SET is_default = 0 WHERE route_id = ?`, sc.RouteID)
	}

	if sc.ID == "" {
		sc.ID = newID("scn")
		sc.CreatedAt = now
		sc.UpdatedAt = now
		_, err := s.db.Exec(`
			INSERT INTO mock_scenarios (id, route_id, name, scenario_key, status_code, content_type, headers_json, body, delay_ms, is_default, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			sc.ID, sc.RouteID, strings.TrimSpace(sc.Name), strings.TrimSpace(sc.ScenarioKey), sc.StatusCode,
			sc.ContentType, mustJSON(sc.Headers), sc.Body, sc.DelayMS, isDef, sc.CreatedAt, sc.UpdatedAt,
		)
		if err != nil {
			return nil, err
		}
	} else {
		sc.UpdatedAt = now
		_, err := s.db.Exec(`
			UPDATE mock_scenarios SET name = ?, scenario_key = ?, status_code = ?, content_type = ?, headers_json = ?, body = ?, delay_ms = ?, is_default = ?, updated_at = ?
			WHERE id = ? AND route_id = ?`,
			strings.TrimSpace(sc.Name), strings.TrimSpace(sc.ScenarioKey), sc.StatusCode,
			sc.ContentType, mustJSON(sc.Headers), sc.Body, sc.DelayMS, isDef, sc.UpdatedAt, sc.ID, sc.RouteID,
		)
		if err != nil {
			return nil, err
		}
	}

	if sc.IsDefault {
		_, _ = s.db.Exec(`UPDATE mock_routes SET default_scenario_id = ?, updated_at = ? WHERE id = ?`, sc.ID, now, sc.RouteID)
	}
	return &sc, nil
}

func (s *Store) DeleteMockScenario(scenarioID string) error {
	res, err := s.db.Exec(`DELETE FROM mock_scenarios WHERE id = ?`, scenarioID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) IncrementMockUsage(routeID string, quotaDaily int) (todayHits int, quotaAlert bool) {
	dayKey := time.Now().UTC().Format("2006-01-02")
	now := NowUTC()
	_, _ = s.db.Exec(`
		INSERT INTO usage_counts (route_id, day_key, hit_count, quota_warned, last_hit_at)
		VALUES (?, ?, 1, 0, ?)
		ON CONFLICT(route_id, day_key) DO UPDATE SET hit_count = hit_count + 1, last_hit_at = excluded.last_hit_at`,
		routeID, dayKey, now,
	)
	_ = s.db.QueryRow(`SELECT hit_count FROM usage_counts WHERE route_id = ? AND day_key = ?`, routeID, dayKey).Scan(&todayHits)
	if quotaDaily > 0 && float64(todayHits) >= float64(quotaDaily)*0.8 {
		quotaAlert = true
		_, _ = s.db.Exec(`UPDATE usage_counts SET quota_warned = 1 WHERE route_id = ? AND day_key = ?`, routeID, dayKey)
	}
	return todayHits, quotaAlert
}

// --- Coverage Report ---

func (s *Store) GetMockCoverage(collectionID string) (*MockCoverageReport, error) {
	reqs, err := s.ListRequests(collectionID, "", "")
	if err != nil {
		return nil, err
	}
	routes, err := s.ListMockRoutes("", "")
	if err != nil {
		return nil, err
	}

	activeReqIDs := make(map[string]bool)
	for _, rt := range routes {
		if rt.RequestID != "" && rt.Status == "active" {
			activeReqIDs[rt.RequestID] = true
		}
	}

	report := &MockCoverageReport{
		TotalRequests:     len(reqs),
		Routes:            routes,
		UncoveredRequests: make([]APIRequest, 0),
	}
	for _, r := range reqs {
		if r.ExampleCount > 0 {
			report.CoveredByExample++
		}
		if activeReqIDs[r.ID] {
			report.CoveredByActiveMock++
		} else {
			report.UncoveredRequests = append(report.UncoveredRequests, r)
		}
	}
	if report.TotalRequests > 0 {
		report.MockCoverageRatio = float64(report.CoveredByActiveMock) / float64(report.TotalRequests)
	}
	return report, nil
}

// --- Personal Execution History (7 days / max 200 items, strictly redacted template only) ---

func (s *Store) RecordHistory(entry HistoryEntry) (*HistoryEntry, error) {
	if entry.ID == "" {
		entry.ID = newID("his")
	}
	entry.Method = strings.ToUpper(strings.TrimSpace(entry.Method))
	// Strip any query string from path_template to ensure no query secrets ever enter history
	if idx := strings.IndexByte(entry.PathTemplate, '?'); idx >= 0 {
		entry.PathTemplate = entry.PathTemplate[:idx]
	}
	entry.RedactedSummary = redact.ScrubFreeText(entry.RedactedSummary)
	if entry.ExecutionMode == "" {
		entry.ExecutionMode = "browser_direct"
	}
	if entry.Outcome == "" {
		entry.Outcome = "success"
	}
	entry.CreatedAt = NowUTC()

	_, err := s.db.Exec(`
		INSERT INTO request_history (id, user_id, request_id, env_id, env_name, method, path_template, execution_mode, status_code, outcome, duration_ms, response_size, redacted_summary, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		entry.ID, entry.UserID, entry.RequestID, entry.EnvID, entry.EnvName, entry.Method, entry.PathTemplate,
		entry.ExecutionMode, entry.StatusCode, entry.Outcome, entry.DurationMS, entry.ResponseSize, entry.RedactedSummary, entry.CreatedAt,
	)
	if err != nil {
		return nil, err
	}

	// Enforce 7-day retention and max 200 records per user
	cutoff := time.Now().UTC().Add(-7 * 24 * time.Hour).Format(time.RFC3339)
	_, _ = s.db.Exec(`DELETE FROM request_history WHERE user_id = ? AND created_at < ?`, entry.UserID, cutoff)
	_, _ = s.db.Exec(`
		DELETE FROM request_history
		WHERE user_id = ? AND id NOT IN (
			SELECT id FROM request_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 200
		)`, entry.UserID, entry.UserID,
	)
	return &entry, nil
}

func (s *Store) ListHistory(userID int) ([]HistoryEntry, error) {
	cutoff := time.Now().UTC().Add(-7 * 24 * time.Hour).Format(time.RFC3339)
	rows, err := s.db.Query(`
		SELECT id, user_id, request_id, env_id, env_name, method, path_template, execution_mode, status_code, outcome, duration_ms, response_size, redacted_summary, created_at
		FROM request_history WHERE user_id = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 200`, userID, cutoff,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]HistoryEntry, 0)
	for rows.Next() {
		var h HistoryEntry
		if err := rows.Scan(&h.ID, &h.UserID, &h.RequestID, &h.EnvID, &h.EnvName, &h.Method, &h.PathTemplate, &h.ExecutionMode, &h.StatusCode, &h.Outcome, &h.DurationMS, &h.ResponseSize, &h.RedactedSummary, &h.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, nil
}

func (s *Store) ClearHistory(userID int, actorName string) (int64, error) {
	res, err := s.db.Exec(`DELETE FROM request_history WHERE user_id = ?`, userID)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	s.LogAudit(userID, actorName, "history.clear", "history", fmt.Sprintf("user:%d", userID), fmt.Sprintf("Cleared %d personal history items", n), "ui")
	return n, nil
}

// --- Audit & Import Runs ---

func (s *Store) ListAuditEvents(limit int) ([]AuditEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	rows, err := s.db.Query(`
		SELECT id, actor_id, actor_name, action, resource_type, resource_id, diff_summary, source, created_at
		FROM audit_events ORDER BY created_at DESC LIMIT ?`, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AuditEvent, 0)
	for rows.Next() {
		var a AuditEvent
		if err := rows.Scan(&a.ID, &a.ActorID, &a.ActorName, &a.Action, &a.ResourceType, &a.ResourceID, &a.DiffSummary, &a.Source, &a.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, nil
}

func (s *Store) RecordImportRun(run ImportRun) (*ImportRun, error) {
	if run.ID == "" {
		run.ID = newID("imp")
	}
	if run.SkippedScripts == nil {
		run.SkippedScripts = make([]importer.SkippedScript, 0)
	}
	if run.UnsupportedItems == nil {
		run.UnsupportedItems = make([]importer.UnsupportedItem, 0)
	}
	run.CreatedAt = NowUTC()
	_, err := s.db.Exec(`
		INSERT INTO import_runs (id, collection_id, source_format, filename, created_count, updated_count, skipped_scripts_json, unsupported_items_json, actor_id, actor_name, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		run.ID, run.CollectionID, run.SourceFormat, run.Filename, run.CreatedCount, run.UpdatedCount,
		mustJSON(run.SkippedScripts), mustJSON(run.UnsupportedItems), run.ActorID, run.ActorName, run.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	s.LogAudit(run.ActorID, run.ActorName, "spec.import", "collection", run.CollectionID,
		fmt.Sprintf("Imported %s (%d created, %d updated, %d skipped scripts)", run.SourceFormat, run.CreatedCount, run.UpdatedCount, len(run.SkippedScripts)), "ui")
	return &run, nil
}

func (s *Store) ListImportRuns(collectionID string) ([]ImportRun, error) {
	query := `
		SELECT id, collection_id, source_format, filename, created_count, updated_count, skipped_scripts_json, unsupported_items_json, actor_id, actor_name, created_at
		FROM import_runs`
	args := make([]any, 0)
	if collectionID != "" {
		query += ` WHERE collection_id = ?`
		args = append(args, collectionID)
	}
	query += ` ORDER BY created_at DESC LIMIT 30`
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]ImportRun, 0)
	for rows.Next() {
		var r ImportRun
		var skJSON, unJSON string
		if err := rows.Scan(&r.ID, &r.CollectionID, &r.SourceFormat, &r.Filename, &r.CreatedCount, &r.UpdatedCount, &skJSON, &unJSON, &r.ActorID, &r.ActorName, &r.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(skJSON), &r.SkippedScripts)
		_ = json.Unmarshal([]byte(unJSON), &r.UnsupportedItems)
		if r.SkippedScripts == nil {
			r.SkippedScripts = make([]importer.SkippedScript, 0)
		}
		if r.UnsupportedItems == nil {
			r.UnsupportedItems = make([]importer.UnsupportedItem, 0)
		}
		out = append(out, r)
	}
	return out, nil
}

// ApplyImport merges a parsed OpenAPI or Postman specification into an existing or newly created collection.
func (s *Store) ApplyImport(collectionID, newCollectionName, filename string, parsed *importer.ParseResult, actorID int, actorName string) (*Collection, *ImportRun, error) {
	var col *Collection
	var err error
	if collectionID != "" {
		col, err = s.GetCollection(collectionID)
		if err != nil {
			return nil, nil, err
		}
	} else {
		name := strings.TrimSpace(newCollectionName)
		if name == "" {
			name = parsed.Title
		}
		col, err = s.CreateCollection(Collection{
			Name:        name,
			Description: parsed.Description,
			Status:      "draft",
			OwnerID:     actorID,
			OwnerName:   actorName,
		})
		if err != nil {
			return nil, nil, err
		}
	}

	// Map existing folders by name
	folders, _ := s.ListFolders(col.ID)
	folderByName := make(map[string]string, len(folders))
	for _, f := range folders {
		folderByName[f.Name] = f.ID
	}

	// Map existing requests by METHOD + path
	existingReqs, _ := s.ListRequests(col.ID, "", "")
	reqByKey := make(map[string]APIRequest, len(existingReqs))
	for _, r := range existingReqs {
		reqByKey[strings.ToUpper(r.Method)+" "+r.Path] = r
	}

	createdCount := 0
	updatedCount := 0

	for idx, ir := range parsed.Requests {
		folderID := ""
		if strings.TrimSpace(ir.FolderName) != "" {
			if fid, ok := folderByName[ir.FolderName]; ok {
				folderID = fid
			} else if nf, err := s.CreateFolder(col.ID, "", ir.FolderName, len(folderByName)); err == nil {
				folderByName[ir.FolderName] = nf.ID
				folderID = nf.ID
			}
		}

		key := strings.ToUpper(ir.Method) + " " + ir.Path
		var savedReq *APIRequest
		if ex, ok := reqByKey[key]; ok {
			ex.FolderID = folderID
			ex.Name = ir.Name
			ex.Description = ir.Description
			ex.Query = ir.Query
			ex.Headers = ir.Headers
			ex.BodyType = ir.BodyType
			ex.BodyContent = ir.BodyContent
			ex.AuthType = ir.AuthType
			ex.AuthConfig = ir.AuthConfig
			ex.UpdatedBy = actorID
			ex.UpdatedByName = actorName
			savedReq, _, err = s.UpdateRequest(ex.ID, ex, "Imported update from "+parsed.Format)
			if err != nil {
				return nil, nil, err
			}
			updatedCount++
		} else {
			savedReq, _, err = s.CreateRequest(APIRequest{
				CollectionID:  col.ID,
				FolderID:      folderID,
				Name:          ir.Name,
				Description:   ir.Description,
				Method:        ir.Method,
				Path:          ir.Path,
				Query:         ir.Query,
				Headers:       ir.Headers,
				BodyType:      ir.BodyType,
				BodyContent:   ir.BodyContent,
				AuthType:      ir.AuthType,
				AuthConfig:    ir.AuthConfig,
				TimeoutMS:     15000,
				SortOrder:     idx,
				UpdatedBy:     actorID,
				UpdatedByName: actorName,
			}, "Imported from "+parsed.Format)
			if err != nil {
				return nil, nil, err
			}
			createdCount++
		}

		for exIdx, exItem := range ir.Examples {
			_, _ = s.CreateExample(ResponseExample{
				RequestID:     savedReq.ID,
				Name:          exItem.Name,
				StatusCode:    exItem.StatusCode,
				ContentType:   exItem.ContentType,
				Headers:       exItem.Headers,
				Body:          exItem.Body,
				IsDefault:     exIdx == 0,
				CreatedBy:     actorID,
				CreatedByName: actorName,
			})
		}
	}

	run, err := s.RecordImportRun(ImportRun{
		CollectionID:     col.ID,
		SourceFormat:     parsed.Format,
		Filename:         filename,
		CreatedCount:     createdCount,
		UpdatedCount:     updatedCount,
		SkippedScripts:   parsed.SkippedScripts,
		UnsupportedItems: parsed.UnsupportedItems,
		ActorID:          actorID,
		ActorName:        actorName,
	})
	if err != nil {
		return nil, nil, err
	}
	col, _ = s.GetCollection(col.ID)
	return col, run, nil
}
