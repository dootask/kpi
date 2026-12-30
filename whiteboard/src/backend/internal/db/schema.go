package db

const schemaSQL = `
CREATE TABLE IF NOT EXISTS spaces (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	color TEXT NOT NULL DEFAULT '#5B6EF5',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS boards (
	id TEXT PRIMARY KEY,
	space_id TEXT NOT NULL DEFAULT '',
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	elements_json TEXT NOT NULL DEFAULT '[]',
	app_state_json TEXT NOT NULL DEFAULT '{}',
	files_json TEXT NOT NULL DEFAULT '{}',
	element_count INTEGER NOT NULL DEFAULT 0,
	version INTEGER NOT NULL DEFAULT 1,
	starred INTEGER NOT NULL DEFAULT 0,
	access_mode TEXT NOT NULL DEFAULT 'all_edit',
	editor_ids_json TEXT NOT NULL DEFAULT '[]',
	share_enabled INTEGER NOT NULL DEFAULT 0,
	share_token TEXT NOT NULL UNIQUE,
	share_mode TEXT NOT NULL DEFAULT 'view',
	share_password_hash TEXT NOT NULL DEFAULT '',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	updated_by INTEGER NOT NULL DEFAULT 0,
	updated_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	deleted_at TEXT NOT NULL DEFAULT '',
	deleted_by INTEGER NOT NULL DEFAULT 0,
	deleted_by_name TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_boards_space_id ON boards(space_id);
CREATE INDEX IF NOT EXISTS idx_boards_updated_at ON boards(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_boards_share_token ON boards(share_token);

CREATE TABLE IF NOT EXISTS snapshots (
	id TEXT PRIMARY KEY,
	board_id TEXT NOT NULL,
	label TEXT NOT NULL DEFAULT '',
	is_auto INTEGER NOT NULL DEFAULT 0,
	elements_json TEXT NOT NULL DEFAULT '[]',
	app_state_json TEXT NOT NULL DEFAULT '{}',
	files_json TEXT NOT NULL DEFAULT '{}',
	element_count INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_snapshots_board_id ON snapshots(board_id, created_at DESC);

CREATE TABLE IF NOT EXISTS comments (
	id TEXT PRIMARY KEY,
	board_id TEXT NOT NULL,
	user_id INTEGER NOT NULL,
	user_name TEXT NOT NULL DEFAULT '',
	user_avatar TEXT NOT NULL DEFAULT '',
	content TEXT NOT NULL,
	created_at TEXT NOT NULL,
	FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_comments_board_id ON comments(board_id, created_at ASC);

CREATE TABLE IF NOT EXISTS templates (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	category TEXT NOT NULL DEFAULT 'custom',
	scope TEXT NOT NULL DEFAULT 'team',
	elements_json TEXT NOT NULL DEFAULT '[]',
	element_count INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_templates_scope ON templates(scope, created_at DESC);
`
