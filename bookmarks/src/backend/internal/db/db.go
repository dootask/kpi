package db

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/dootask/bookmarks/internal/urlnorm"
	_ "modernc.org/sqlite"
)

type Options struct {
	Path     string
	SkipSeed bool
}

func Open(opts Options) (*sql.DB, error) {
	if opts.Path != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(opts.Path), 0o755); err != nil {
			return nil, fmt.Errorf("create db dir: %w", err)
		}
	}

	database, err := sql.Open("sqlite", opts.Path)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	database.SetMaxOpenConns(1)
	database.SetMaxIdleConns(1)

	pragmas := []string{
		"PRAGMA journal_mode = WAL;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA foreign_keys = ON;",
		"PRAGMA synchronous = NORMAL;",
	}
	for _, p := range pragmas {
		if _, err := database.Exec(p); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}

	for _, stmt := range schemaStatements {
		if _, err := database.Exec(stmt); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("init schema: %w", err)
		}
	}

	if err := runMigrations(database); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("run migrations: %w", err)
	}

	if !opts.SkipSeed {
		if err := seedSampleData(database); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("seed sample data: %w", err)
		}
		if err := seedDefaultCollection(database); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("seed default collection: %w", err)
		}
	}

	return database, nil
}

func CheckWAL(database *sql.DB) bool {
	var mode string
	if err := database.QueryRow("PRAGMA journal_mode;").Scan(&mode); err != nil {
		return false
	}
	return mode == "wal" || mode == "WAL"
}

var schemaStatements = []string{
	`CREATE TABLE IF NOT EXISTS folders (
		id TEXT PRIMARY KEY,
		parent_id TEXT NOT NULL DEFAULT '',
		name TEXT NOT NULL,
		icon TEXT NOT NULL DEFAULT 'folder',
		color TEXT NOT NULL DEFAULT 'brand',
		sort_order INTEGER NOT NULL DEFAULT 0,
		created_by INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	`CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_id, sort_order);`,

	`CREATE TABLE IF NOT EXISTS tags (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL COLLATE NOCASE UNIQUE,
		color TEXT NOT NULL DEFAULT 'info',
		created_at TEXT NOT NULL
	);`,

	`CREATE TABLE IF NOT EXISTS bookmarks (
		id TEXT PRIMARY KEY,
		title TEXT NOT NULL,
		url TEXT NOT NULL,
		normalized_url TEXT NOT NULL DEFAULT '',
		shortcut TEXT NOT NULL DEFAULT '',
		description TEXT NOT NULL DEFAULT '',
		og_image TEXT NOT NULL DEFAULT '',
		favicon TEXT NOT NULL DEFAULT '',
		folder_id TEXT NOT NULL DEFAULT '',
		visibility TEXT NOT NULL DEFAULT 'all',
		department_ids TEXT NOT NULL DEFAULT '[]',
		is_pinned INTEGER NOT NULL DEFAULT 0,
		pin_order INTEGER NOT NULL DEFAULT 0,
		click_count INTEGER NOT NULL DEFAULT 0,
		last_clicked_at TEXT NOT NULL DEFAULT '',
		health_status TEXT NOT NULL DEFAULT 'unknown',
		http_status INTEGER NOT NULL DEFAULT 0,
		health_error TEXT NOT NULL DEFAULT '',
		consecutive_failures INTEGER NOT NULL DEFAULT 0,
		last_checked_at TEXT NOT NULL DEFAULT '',
		is_archived INTEGER NOT NULL DEFAULT 0,
		creator_id INTEGER NOT NULL DEFAULT 0,
		creator_name TEXT NOT NULL DEFAULT '',
		creator_avatar TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	`CREATE INDEX IF NOT EXISTS idx_bookmarks_folder ON bookmarks(folder_id);`,
	`CREATE INDEX IF NOT EXISTS idx_bookmarks_visibility ON bookmarks(visibility, creator_id);`,
	`CREATE INDEX IF NOT EXISTS idx_bookmarks_health ON bookmarks(is_archived, health_status);`,
	`CREATE INDEX IF NOT EXISTS idx_bookmarks_pinned ON bookmarks(is_archived, is_pinned, pin_order);`,

	`CREATE TABLE IF NOT EXISTS bookmark_tags (
		bookmark_id TEXT NOT NULL,
		tag_id TEXT NOT NULL,
		PRIMARY KEY (bookmark_id, tag_id),
		FOREIGN KEY (bookmark_id) REFERENCES bookmarks(id) ON DELETE CASCADE,
		FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
	);`,
	`CREATE INDEX IF NOT EXISTS idx_bookmark_tags_tag ON bookmark_tags(tag_id);`,

	`CREATE TABLE IF NOT EXISTS collections (
		id TEXT PRIMARY KEY,
		title TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		icon TEXT NOT NULL DEFAULT 'sparkles',
		color TEXT NOT NULL DEFAULT 'brand',
		is_pinned INTEGER NOT NULL DEFAULT 0,
		is_public INTEGER NOT NULL DEFAULT 0,
		share_token TEXT NOT NULL DEFAULT '',
		sort_order INTEGER NOT NULL DEFAULT 0,
		creator_id INTEGER NOT NULL DEFAULT 0,
		creator_name TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	`CREATE INDEX IF NOT EXISTS idx_collections_pinned ON collections(is_pinned, sort_order);`,
	`CREATE INDEX IF NOT EXISTS idx_collections_share ON collections(share_token);`,

	`CREATE TABLE IF NOT EXISTS collection_bookmarks (
		collection_id TEXT NOT NULL,
		bookmark_id TEXT NOT NULL,
		sort_order INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (collection_id, bookmark_id),
		FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
		FOREIGN KEY (bookmark_id) REFERENCES bookmarks(id) ON DELETE CASCADE
	);`,
	`CREATE INDEX IF NOT EXISTS idx_collection_bookmarks_bm ON collection_bookmarks(bookmark_id);`,

	`CREATE TABLE IF NOT EXISTS health_check_runs (
		id TEXT PRIMARY KEY,
		trigger_type TEXT NOT NULL DEFAULT 'scheduled',
		started_at TEXT NOT NULL,
		finished_at TEXT NOT NULL DEFAULT '',
		total_checked INTEGER NOT NULL DEFAULT 0,
		healthy_count INTEGER NOT NULL DEFAULT 0,
		warning_count INTEGER NOT NULL DEFAULT 0,
		broken_count INTEGER NOT NULL DEFAULT 0,
		status TEXT NOT NULL DEFAULT 'running'
	);`,
	`CREATE INDEX IF NOT EXISTS idx_health_runs_started ON health_check_runs(started_at DESC);`,
}

func getColumnNames(database *sql.DB, table string) (map[string]bool, error) {
	rows, err := database.Query(fmt.Sprintf("PRAGMA table_info(%s)", table))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	cols := make(map[string]bool)
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull, pk int
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			return nil, err
		}
		cols[name] = true
	}
	return cols, rows.Err()
}

// runMigrations safely upgrades existing SQLite databases in-place without losing data.
func runMigrations(database *sql.DB) error {
	cols, err := getColumnNames(database, "bookmarks")
	if err != nil {
		return err
	}
	if !cols["normalized_url"] {
		if _, err := database.Exec(`ALTER TABLE bookmarks ADD COLUMN normalized_url TEXT NOT NULL DEFAULT ''`); err != nil {
			return err
		}
	}
	if !cols["shortcut"] {
		if _, err := database.Exec(`ALTER TABLE bookmarks ADD COLUMN shortcut TEXT NOT NULL DEFAULT ''`); err != nil {
			return err
		}
	}
	if _, err := database.Exec(`CREATE INDEX IF NOT EXISTS idx_bookmarks_norm_url ON bookmarks(is_archived, normalized_url)`); err != nil {
		return err
	}
	if _, err := database.Exec(`CREATE INDEX IF NOT EXISTS idx_bookmarks_shortcut ON bookmarks(shortcut)`); err != nil {
		return err
	}

	// Backfill normalized_url for existing rows created before this migration
	type rowItem struct {
		id  string
		url string
	}
	rows, err := database.Query(`SELECT id, url FROM bookmarks WHERE normalized_url = ''`)
	if err != nil {
		return err
	}
	var toBackfill []rowItem
	for rows.Next() {
		var it rowItem
		if scanErr := rows.Scan(&it.id, &it.url); scanErr == nil {
			toBackfill = append(toBackfill, it)
		}
	}
	rows.Close()
	for _, it := range toBackfill {
		norm := urlnorm.Normalize(it.url)
		if _, err := database.Exec(`UPDATE bookmarks SET normalized_url = ? WHERE id = ?`, norm, it.id); err != nil {
			return err
		}
	}

	// Backfill helpful default shortcuts on initial seed items if still blank
	seedShortcuts := map[string]string{
		"bm-github":         "git",
		"bm-mdn":            "mdn",
		"bm-figma":          "figma",
		"bm-tailwind":       "tw",
		"bm-golang":         "go",
		"bm-docker":         "docker",
		"bm-sqlite":         "sqlite",
		"bm-status":         "status",
		"bm-security-guide": "owasp",
	}
	for id, sc := range seedShortcuts {
		_, _ = database.Exec(`UPDATE bookmarks SET shortcut = ? WHERE id = ? AND shortcut = ''`, sc, id)
	}
	return nil
}

func randomHexToken(nBytes int) string {
	buf := make([]byte, nBytes)
	if _, err := rand.Read(buf); err != nil {
		return fmt.Sprintf("%x", time.Now().UnixNano())
	}
	return hex.EncodeToString(buf)
}

func seedSampleData(database *sql.DB) error {
	var folderCount, bookmarkCount int
	if err := database.QueryRow(`SELECT COUNT(*) FROM folders`).Scan(&folderCount); err != nil {
		return err
	}
	if err := database.QueryRow(`SELECT COUNT(*) FROM bookmarks`).Scan(&bookmarkCount); err != nil {
		return err
	}
	if folderCount > 0 || bookmarkCount > 0 {
		return nil
	}

	now := time.Now().UTC().Format(time.RFC3339)

	tx, err := database.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	type seedFolder struct {
		id, parentID, name, icon, color string
		order                           int
	}
	folders := []seedFolder{
		{"fld-portal", "", "常用内部系统", "globe", "brand", 10},
		{"fld-eng", "", "研发与工程", "code", "info", 20},
		{"fld-eng-docs", "fld-eng", "API 与开发文档", "book-open", "cyan", 21},
		{"fld-eng-ops", "fld-eng", "云服务与运维", "server", "violet", 22},
		{"fld-design", "", "产品与设计", "palette", "warning", 30},
		{"fld-admin", "", "行政与规范", "briefcase", "brand", 40},
	}
	for _, f := range folders {
		if _, err := tx.Exec(
			`INSERT INTO folders (id, parent_id, name, icon, color, sort_order, created_by, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
			f.id, f.parentID, f.name, f.icon, f.color, f.order, now, now,
		); err != nil {
			return err
		}
	}

	type seedTag struct {
		id, name, color string
	}
	tags := []seedTag{
		{"tag-portal", "常用入口", "brand"},
		{"tag-docs", "开发文档", "info"},
		{"tag-design", "设计规范", "warning"},
		{"tag-devops", "运维监控", "violet"},
		{"tag-oss", "开源生态", "cyan"},
		{"tag-policy", "团队规范", "brand"},
	}
	for _, t := range tags {
		if _, err := tx.Exec(
			`INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)`,
			t.id, t.name, t.color, now,
		); err != nil {
			return err
		}
	}

	type seedBookmark struct {
		id, title, url, shortcut, desc, ogImage, favicon, folderID, visibility string
		isPinned, pinOrder                                                     int
		clicks                                                                 int64
		healthStatus                                                           string
		httpStatus, failures                                                   int
		healthError                                                            string
		tags                                                                   []string
	}
	bookmarks := []seedBookmark{
		{
			id: "bm-github", title: "GitHub 代码托管与协作平台", shortcut: "git",
			url: "https://github.com", desc: "团队源代码仓库、Pull Request 评审、Issue 跟踪与 CI/CD 工作流入口。",
			favicon: "https://github.com/favicon.ico", folderID: "fld-eng", visibility: "all",
			isPinned: 1, pinOrder: 1, clicks: 128, healthStatus: "healthy", httpStatus: 200,
			tags: []string{"tag-portal", "tag-oss"},
		},
		{
			id: "bm-mdn", title: "MDN Web Docs 前端权威文档", shortcut: "mdn",
			url: "https://developer.mozilla.org", desc: "HTML、CSS、JavaScript 与 Web API 标准参考文档及浏览器兼容性速查表。",
			favicon: "https://developer.mozilla.org/favicon-48x48.png", folderID: "fld-eng-docs", visibility: "all",
			isPinned: 1, pinOrder: 2, clicks: 94, healthStatus: "healthy", httpStatus: 200,
			tags: []string{"tag-docs"},
		},
		{
			id: "bm-figma", title: "Figma 团队设计系统与原型库", shortcut: "figma",
			url: "https://www.figma.com", desc: "产品交互原型、UI 组件库、设计 Token 与切图标注协作空间。",
			favicon: "https://static.figma.com/app/icon/1/favicon.png", folderID: "fld-design", visibility: "all",
			isPinned: 1, pinOrder: 3, clicks: 76, healthStatus: "healthy", httpStatus: 200,
			tags: []string{"tag-portal", "tag-design"},
		},
		{
			id: "bm-tailwind", title: "Tailwind CSS v4 样式规范手册", shortcut: "tw",
			url: "https://tailwindcss.com/docs", desc: "原子化 CSS 工具类、响应式断点、深浅双主题变量与设计系统配置文档。",
			favicon: "https://tailwindcss.com/favicons/favicon.ico", folderID: "fld-design", visibility: "all",
			isPinned: 1, pinOrder: 4, clicks: 63, healthStatus: "healthy", httpStatus: 200,
			tags: []string{"tag-docs", "tag-design"},
		},
		{
			id: "bm-golang", title: "Go 官方标准库与语言规范", shortcut: "go",
			url: "https://go.dev/doc/", desc: "Go 后端工程规范、标准库文档、性能剖析与并发编程最佳实践。",
			favicon: "https://go.dev/favicon.ico", folderID: "fld-eng-docs", visibility: "all",
			isPinned: 0, pinOrder: 0, clicks: 52, healthStatus: "healthy", httpStatus: 200,
			tags: []string{"tag-docs", "tag-oss"},
		},
		{
			id: "bm-docker", title: "Docker Compose 容器编排参考", shortcut: "docker",
			url: "https://docs.docker.com/compose/", desc: "容器镜像构建、多阶段打包、网络隔离与生产环境 Compose 编排规范。",
			favicon: "https://docs.docker.com/favicon.ico", folderID: "fld-eng-ops", visibility: "all",
			isPinned: 0, pinOrder: 0, clicks: 41, healthStatus: "healthy", httpStatus: 200,
			tags: []string{"tag-devops", "tag-docs"},
		},
		{
			id: "bm-sqlite", title: "SQLite WAL 性能调优与语法指南", shortcut: "sqlite",
			url: "https://www.sqlite.org/wal.html", desc: "SQLite Write-Ahead Logging 并发读写原理、事务隔离及备份策略说明。",
			favicon: "https://www.sqlite.org/favicon.ico", folderID: "fld-eng-ops", visibility: "all",
			isPinned: 0, pinOrder: 0, clicks: 35, healthStatus: "healthy", httpStatus: 200,
			tags: []string{"tag-devops", "tag-oss"},
		},
		{
			id: "bm-status", title: "公共云服务与基础设施状态页", shortcut: "status",
			url: "https://www.githubstatus.com", desc: "实时查看核心代码托管与 CI/CD 构建基础设施的运行状态与故障公告。",
			favicon: "https://www.githubstatus.com/favicon.ico", folderID: "fld-portal", visibility: "all",
			isPinned: 0, pinOrder: 0, clicks: 29, healthStatus: "healthy", httpStatus: 200,
			tags: []string{"tag-portal", "tag-devops"},
		},
		{
			id: "bm-security-guide", title: "OWASP Web 安全与防 SSRF 指南", shortcut: "owasp",
			url: "https://owasp.org/www-community/attacks/Server_Side_Request_Forgery", desc: "企业应用研发安全自查清单，涵盖 SSRF 防护、输入校验与权限最小化原则。",
			favicon: "https://owasp.org/favicon.ico", folderID: "fld-admin", visibility: "all",
			isPinned: 0, pinOrder: 0, clicks: 24, healthStatus: "healthy", httpStatus: 200,
			tags: []string{"tag-policy", "tag-docs"},
		},
		{
			id: "bm-legacy-demo", title: "旧版报销审批入口（失效巡检示例）", shortcut: "",
			url: "https://legacy-portal.example.invalid/finance", desc: "用于演示死链定时巡检与失效预警横幅的示例书签；可直接点击编辑修复新地址或一键归档。",
			favicon: "", folderID: "fld-portal", visibility: "all",
			isPinned: 0, pinOrder: 0, clicks: 12, healthStatus: "broken", httpStatus: 0, failures: 3,
			healthError: "DNS lookup failed: host does not exist",
			tags: []string{"tag-policy"},
		},
	}

	for _, b := range bookmarks {
		if _, err := tx.Exec(
			`INSERT INTO bookmarks (
				id, title, url, normalized_url, shortcut, description, og_image, favicon, folder_id,
				visibility, department_ids, is_pinned, pin_order, click_count, last_clicked_at,
				health_status, http_status, health_error, consecutive_failures, last_checked_at,
				is_archived, creator_id, creator_name, creator_avatar, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'System', '', ?, ?)`,
			b.id, b.title, b.url, urlnorm.Normalize(b.url), b.shortcut, b.desc, b.ogImage, b.favicon, b.folderID,
			b.visibility, b.isPinned, b.pinOrder, b.clicks, now,
			b.healthStatus, b.httpStatus, b.healthError, b.failures, now,
			now, now,
		); err != nil {
			return err
		}
		for _, tid := range b.tags {
			if _, err := tx.Exec(
				`INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)`,
				b.id, tid,
			); err != nil {
				return err
			}
		}
	}

	if _, err := tx.Exec(
		`INSERT INTO health_check_runs (id, trigger_type, started_at, finished_at, total_checked, healthy_count, warning_count, broken_count, status)
		 VALUES ('seed-initial-run', 'scheduled', ?, ?, 10, 9, 0, 1, 'completed')`,
		now, now,
	); err != nil {
		return err
	}

	return tx.Commit()
}

// seedDefaultCollection seeds 1 onboarding collection on first migration when collections is empty.
func seedDefaultCollection(database *sql.DB) error {
	var colCount int
	if err := database.QueryRow(`SELECT COUNT(*) FROM collections`).Scan(&colCount); err != nil {
		return err
	}
	if colCount > 0 {
		return nil
	}

	// Pick top healthy non-archived "all" bookmarks (prefer pinned ones)
	rows, err := database.Query(`
		SELECT id FROM bookmarks
		WHERE is_archived = 0 AND visibility = 'all' AND health_status != 'broken'
		ORDER BY is_pinned DESC, click_count DESC
		LIMIT 6
	`)
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if scanErr := rows.Scan(&id); scanErr == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	if len(ids) == 0 {
		return nil
	}

	now := time.Now().UTC().Format(time.RFC3339)
	token := randomHexToken(12)

	tx, err := database.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(
		`INSERT INTO collections (id, title, description, icon, color, is_pinned, is_public, share_token, sort_order, creator_id, creator_name, created_at, updated_at)
		 VALUES ('col-onboarding', '新人入职必备导航包', '新成员入职第一周高频使用的研发、设计与团队协作核心入口合集，支持一键公开分享或嵌入入职手册。', 'sparkles', 'brand', 1, 1, ?, 10, 0, 'System', ?, ?)`,
		token, now, now,
	); err != nil {
		return err
	}
	for idx, bid := range ids {
		if _, err := tx.Exec(
			`INSERT OR IGNORE INTO collection_bookmarks (collection_id, bookmark_id, sort_order) VALUES ('col-onboarding', ?, ?)`,
			bid, idx+1,
		); err != nil {
			return err
		}
	}
	return tx.Commit()
}
