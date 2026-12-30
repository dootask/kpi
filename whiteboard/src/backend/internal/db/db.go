package db

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/whiteboard/internal/model"
	"github.com/google/uuid"
	_ "modernc.org/sqlite"
)

type Store struct {
	db           *sql.DB
	ticketSecret []byte
}

type OpenOptions struct {
	Path         string
	SkipSeed     bool
	TicketSecret string
}

func Open(opts OpenOptions) (*Store, error) {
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
	}
	for _, p := range pragmas {
		if _, err := database.Exec(p); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}

	if _, err := database.Exec(schemaSQL); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("apply schema: %w", err)
	}

	if err := runMigrations(database); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("run migrations: %w", err)
	}

	secret := strings.TrimSpace(opts.TicketSecret)
	if secret == "" {
		secret = NewToken(32)
	}

	s := &Store{
		db:           database,
		ticketSecret: []byte(secret),
	}
	if !opts.SkipSeed {
		if err := s.seedDemoData(); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("seed demo data: %w", err)
		}
	}
	return s, nil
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

type colMigration struct {
	column string
	sql    string
}

func runMigrations(database *sql.DB) error {
	cols, err := getColumnNames(database, "boards")
	if err != nil {
		return err
	}
	migrations := []colMigration{
		{"access_mode", "ALTER TABLE boards ADD COLUMN access_mode TEXT NOT NULL DEFAULT 'all_edit'"},
		{"editor_ids_json", "ALTER TABLE boards ADD COLUMN editor_ids_json TEXT NOT NULL DEFAULT '[]'"},
		{"share_mode", "ALTER TABLE boards ADD COLUMN share_mode TEXT NOT NULL DEFAULT 'view'"},
		{"share_password_hash", "ALTER TABLE boards ADD COLUMN share_password_hash TEXT NOT NULL DEFAULT ''"},
		{"deleted_at", "ALTER TABLE boards ADD COLUMN deleted_at TEXT NOT NULL DEFAULT ''"},
		{"deleted_by", "ALTER TABLE boards ADD COLUMN deleted_by INTEGER NOT NULL DEFAULT 0"},
		{"deleted_by_name", "ALTER TABLE boards ADD COLUMN deleted_by_name TEXT NOT NULL DEFAULT ''"},
	}
	for _, m := range migrations {
		if cols[m.column] {
			continue
		}
		if _, err := database.Exec(m.sql); err != nil {
			return fmt.Errorf("migrate boards.%s: %w", m.column, err)
		}
	}
	if _, err := database.Exec(`CREATE INDEX IF NOT EXISTS idx_boards_deleted_at ON boards(deleted_at)`); err != nil {
		return fmt.Errorf("create idx_boards_deleted_at: %w", err)
	}
	return nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) JournalMode() string {
	var mode string
	_ = s.db.QueryRow("PRAGMA journal_mode;").Scan(&mode)
	return mode
}

func nowISO() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func NewToken(nBytes int) string {
	buf := make([]byte, nBytes)
	if _, err := rand.Read(buf); err != nil {
		return strings.ReplaceAll(uuid.NewString(), "-", "")
	}
	return hex.EncodeToString(buf)
}

// ---- Passcode Hashing & Signed Guest Tickets ----

func HashPasscode(passcode string) string {
	p := strings.TrimSpace(passcode)
	if p == "" {
		return ""
	}
	salt := NewToken(16)
	sum := sha256.Sum256([]byte(salt + ":" + p))
	return salt + ":" + hex.EncodeToString(sum[:])
}

func VerifyPasscode(storedHash, candidate string) bool {
	if storedHash == "" {
		return true
	}
	parts := strings.SplitN(storedHash, ":", 2)
	if len(parts) != 2 {
		return false
	}
	salt, expectedHex := parts[0], parts[1]
	sum := sha256.Sum256([]byte(salt + ":" + strings.TrimSpace(candidate)))
	gotHex := hex.EncodeToString(sum[:])
	return subtle.ConstantTimeCompare([]byte(expectedHex), []byte(gotHex)) == 1
}

// SignGuestTicket creates a 24h HMAC ticket bound to the board's share token and password hash.
// Rotating the share token or changing the password immediately invalidates old tickets.
func (s *Store) SignGuestTicket(board *model.BoardDetail) string {
	exp := time.Now().UTC().Add(24 * time.Hour).Unix()
	payload := fmt.Sprintf("%s|%d", board.ID, exp)
	mac := hmac.New(sha256.New, s.ticketSecret)
	mac.Write([]byte(payload + "|" + board.ShareToken + "|" + board.SharePasswordHash))
	sig := hex.EncodeToString(mac.Sum(nil))
	return base64.RawURLEncoding.EncodeToString([]byte(payload + "|" + sig))
}

func (s *Store) VerifyGuestTicket(board *model.BoardDetail, ticket string) bool {
	if strings.TrimSpace(ticket) == "" || board == nil {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(ticket))
	if err != nil {
		return false
	}
	parts := strings.Split(string(raw), "|")
	if len(parts) != 3 {
		return false
	}
	bid, expStr, gotSig := parts[0], parts[1], parts[2]
	if bid != board.ID {
		return false
	}
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil || time.Now().UTC().Unix() > exp {
		return false
	}
	mac := hmac.New(sha256.New, s.ticketSecret)
	mac.Write([]byte(bid + "|" + expStr + "|" + board.ShareToken + "|" + board.SharePasswordHash))
	wantSig := hex.EncodeToString(mac.Sum(nil))
	return subtle.ConstantTimeCompare([]byte(wantSig), []byte(gotSig)) == 1
}

// ---- Permission Helpers ----

func NormalizeAccessMode(raw string) string {
	if strings.TrimSpace(raw) == "readonly" {
		return "readonly"
	}
	return "all_edit"
}

func NormalizeShareMode(raw string) string {
	switch strings.TrimSpace(raw) {
	case "comment":
		return "comment"
	case "edit":
		return "edit"
	default:
		return "view"
	}
}

func parseEditorIDs(raw string) []int64 {
	var ids []int64
	if err := json.Unmarshal([]byte(raw), &ids); err != nil || ids == nil {
		return []int64{}
	}
	out := make([]int64, 0, len(ids))
	for _, id := range ids {
		if id > 0 && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

func marshalEditorIDs(ids []int64) string {
	clean := make([]int64, 0, len(ids))
	for _, id := range ids {
		if id > 0 && !slices.Contains(clean, id) {
			clean = append(clean, id)
		}
	}
	b, err := json.Marshal(clean)
	if err != nil {
		return "[]"
	}
	return string(b)
}

func CanEditBoard(b *model.BoardSummary, user *model.User) bool {
	if b == nil || user == nil {
		return false
	}
	if user.IsAdmin || b.CreatedBy == user.ID {
		return true
	}
	if NormalizeAccessMode(b.AccessMode) == "all_edit" {
		return true
	}
	return slices.Contains(b.EditorIDs, user.ID)
}

func CanManageBoard(b *model.BoardSummary, user *model.User) bool {
	if b == nil || user == nil {
		return false
	}
	if user.IsAdmin || b.CreatedBy == 0 || b.CreatedBy == user.ID {
		return true
	}
	return false
}

func applyUserPermissions(b *model.BoardSummary, user *model.User) {
	b.CanEdit = CanEditBoard(b, user)
	b.CanManage = CanManageBoard(b, user)
}

// ---- Spaces ----

func (s *Store) ListSpaces() ([]model.Space, error) {
	rows, err := s.db.Query(`
		SELECT s.id, s.name, s.description, s.color,
		       (SELECT COUNT(*) FROM boards b WHERE b.space_id = s.id AND b.deleted_at = '') AS board_count,
		       s.created_by, s.created_by_name, s.created_at, s.updated_at
		FROM spaces s
		ORDER BY s.created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Space, 0)
	for rows.Next() {
		var item model.Space
		if err := rows.Scan(
			&item.ID, &item.Name, &item.Description, &item.Color,
			&item.BoardCount, &item.CreatedBy, &item.CreatedByName,
			&item.CreatedAt, &item.UpdatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, item)
	}
	return list, rows.Err()
}

func (s *Store) CreateSpace(name, description, color string, user *model.User) (*model.Space, error) {
	now := nowISO()
	if strings.TrimSpace(color) == "" {
		color = "#5B6EF5"
	}
	sp := &model.Space{
		ID:            "sp_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12],
		Name:          strings.TrimSpace(name),
		Description:   strings.TrimSpace(description),
		Color:         strings.TrimSpace(color),
		CreatedBy:     user.ID,
		CreatedByName: user.Nickname,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	_, err := s.db.Exec(`
		INSERT INTO spaces (id, name, description, color, created_by, created_by_name, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, sp.ID, sp.Name, sp.Description, sp.Color, sp.CreatedBy, sp.CreatedByName, sp.CreatedAt, sp.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return sp, nil
}

func (s *Store) UpdateSpace(id string, name, description, color *string) (*model.Space, error) {
	var cur model.Space
	err := s.db.QueryRow(`
		SELECT id, name, description, color, created_by, created_by_name, created_at, updated_at
		FROM spaces WHERE id = ?
	`, id).Scan(&cur.ID, &cur.Name, &cur.Description, &cur.Color, &cur.CreatedBy, &cur.CreatedByName, &cur.CreatedAt, &cur.UpdatedAt)
	if err != nil {
		return nil, err
	}
	if name != nil && strings.TrimSpace(*name) != "" {
		cur.Name = strings.TrimSpace(*name)
	}
	if description != nil {
		cur.Description = strings.TrimSpace(*description)
	}
	if color != nil && strings.TrimSpace(*color) != "" {
		cur.Color = strings.TrimSpace(*color)
	}
	cur.UpdatedAt = nowISO()
	_, err = s.db.Exec(`
		UPDATE spaces SET name = ?, description = ?, color = ?, updated_at = ? WHERE id = ?
	`, cur.Name, cur.Description, cur.Color, cur.UpdatedAt, cur.ID)
	if err != nil {
		return nil, err
	}
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM boards WHERE space_id = ? AND deleted_at = ''`, cur.ID).Scan(&cur.BoardCount)
	return &cur, nil
}

func (s *Store) DeleteSpace(id string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(`UPDATE boards SET space_id = '' WHERE space_id = ?`, id); err != nil {
		return err
	}
	res, err := tx.Exec(`DELETE FROM spaces WHERE id = ?`, id)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return sql.ErrNoRows
	}
	return tx.Commit()
}

// ---- Boards ----

func ExtractPreviewShapes(raw json.RawMessage) []model.PreviewShape {
	if len(raw) == 0 {
		return nil
	}
	var elems []struct {
		Type            string  `json:"type"`
		X               float64 `json:"x"`
		Y               float64 `json:"y"`
		Width           float64 `json:"width"`
		Height          float64 `json:"height"`
		StrokeColor     string  `json:"strokeColor"`
		BackgroundColor string  `json:"backgroundColor"`
		IsDeleted       bool    `json:"isDeleted"`
	}
	if err := json.Unmarshal(raw, &elems); err != nil {
		return nil
	}
	shapes := make([]model.PreviewShape, 0, 24)
	for _, e := range elems {
		if e.IsDeleted {
			continue
		}
		if e.Type == "" || (e.Width == 0 && e.Height == 0 && e.Type != "arrow" && e.Type != "line") {
			continue
		}
		shapes = append(shapes, model.PreviewShape{
			Type:            e.Type,
			X:               e.X,
			Y:               e.Y,
			Width:           e.Width,
			Height:          e.Height,
			StrokeColor:     e.StrokeColor,
			BackgroundColor: e.BackgroundColor,
		})
		if len(shapes) >= 42 {
			break
		}
	}
	return shapes
}

func CountActiveElements(raw json.RawMessage) int {
	if len(raw) == 0 {
		return 0
	}
	var elems []struct {
		IsDeleted bool `json:"isDeleted"`
	}
	if err := json.Unmarshal(raw, &elems); err != nil {
		return 0
	}
	count := 0
	for _, e := range elems {
		if !e.IsDeleted {
			count++
		}
	}
	return count
}

func (s *Store) CountTrash() int {
	var count int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM boards WHERE deleted_at <> ''`).Scan(&count)
	return count
}

func (s *Store) ListBoards(spaceID, search string, starredOnly, trashOnly bool, user *model.User) ([]model.BoardSummary, error) {
	query := `
		SELECT id, space_id, title, description, elements_json, element_count, version,
		       starred, access_mode, editor_ids_json,
		       share_enabled, share_token, share_mode, share_password_hash,
		       created_by, created_by_name, updated_by, updated_by_name,
		       created_at, updated_at, deleted_at, deleted_by, deleted_by_name
		FROM boards
		WHERE 1=1
	`
	args := make([]any, 0, 4)
	if trashOnly {
		query += ` AND deleted_at <> ''`
	} else {
		query += ` AND deleted_at = ''`
		if spaceID != "" && spaceID != "all" {
			if spaceID == "uncategorized" {
				query += ` AND space_id = ''`
			} else {
				query += ` AND space_id = ?`
				args = append(args, spaceID)
			}
		}
		if starredOnly {
			query += ` AND starred = 1`
		}
	}
	if q := strings.TrimSpace(search); q != "" {
		like := "%" + q + "%"
		query += ` AND (title LIKE ? OR description LIKE ?)`
		args = append(args, like, like)
	}
	if trashOnly {
		query += ` ORDER BY deleted_at DESC`
	} else {
		query += ` ORDER BY starred DESC, updated_at DESC`
	}

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.BoardSummary, 0)
	for rows.Next() {
		var b model.BoardSummary
		var elementsStr, editorIDsStr, sharePassHash string
		var starredInt, shareInt int
		if err := rows.Scan(
			&b.ID, &b.SpaceID, &b.Title, &b.Description, &elementsStr,
			&b.ElementCount, &b.Version, &starredInt, &b.AccessMode, &editorIDsStr,
			&shareInt, &b.ShareToken, &b.ShareMode, &sharePassHash,
			&b.CreatedBy, &b.CreatedByName, &b.UpdatedBy, &b.UpdatedByName,
			&b.CreatedAt, &b.UpdatedAt, &b.DeletedAt, &b.DeletedBy, &b.DeletedByName,
		); err != nil {
			return nil, err
		}
		b.Starred = starredInt == 1
		b.AccessMode = NormalizeAccessMode(b.AccessMode)
		b.EditorIDs = parseEditorIDs(editorIDsStr)
		b.ShareEnabled = shareInt == 1
		b.ShareMode = NormalizeShareMode(b.ShareMode)
		b.ShareHasPassword = sharePassHash != ""
		b.PreviewShapes = ExtractPreviewShapes(json.RawMessage(elementsStr))
		applyUserPermissions(&b, user)
		list = append(list, b)
	}
	return list, rows.Err()
}

func (s *Store) getBoardRaw(id string, includeDeleted bool) (*model.BoardDetail, error) {
	query := `
		SELECT id, space_id, title, description, elements_json, app_state_json, files_json,
		       element_count, version, starred, access_mode, editor_ids_json,
		       share_enabled, share_token, share_mode, share_password_hash,
		       created_by, created_by_name, updated_by, updated_by_name,
		       created_at, updated_at, deleted_at, deleted_by, deleted_by_name
		FROM boards WHERE id = ?
	`
	if !includeDeleted {
		query += ` AND deleted_at = ''`
	}
	var b model.BoardDetail
	var elemStr, stateStr, filesStr, editorIDsStr string
	var starredInt, shareInt int
	err := s.db.QueryRow(query, id).Scan(
		&b.ID, &b.SpaceID, &b.Title, &b.Description, &elemStr, &stateStr, &filesStr,
		&b.ElementCount, &b.Version, &starredInt, &b.AccessMode, &editorIDsStr,
		&shareInt, &b.ShareToken, &b.ShareMode, &b.SharePasswordHash,
		&b.CreatedBy, &b.CreatedByName, &b.UpdatedBy, &b.UpdatedByName,
		&b.CreatedAt, &b.UpdatedAt, &b.DeletedAt, &b.DeletedBy, &b.DeletedByName,
	)
	if err != nil {
		return nil, err
	}
	b.Starred = starredInt == 1
	b.AccessMode = NormalizeAccessMode(b.AccessMode)
	b.EditorIDs = parseEditorIDs(editorIDsStr)
	b.ShareEnabled = shareInt == 1
	b.ShareMode = NormalizeShareMode(b.ShareMode)
	b.ShareHasPassword = b.SharePasswordHash != ""
	b.Elements = json.RawMessage(elemStr)
	b.AppState = json.RawMessage(stateStr)
	b.Files = json.RawMessage(filesStr)
	b.PreviewShapes = ExtractPreviewShapes(b.Elements)
	return &b, nil
}

func (s *Store) GetBoard(id string, user *model.User) (*model.BoardDetail, error) {
	b, err := s.getBoardRaw(id, false)
	if err != nil {
		return nil, err
	}
	applyUserPermissions(&b.BoardSummary, user)
	return b, nil
}

func (s *Store) GetBoardIncludingDeleted(id string, user *model.User) (*model.BoardDetail, error) {
	b, err := s.getBoardRaw(id, true)
	if err != nil {
		return nil, err
	}
	applyUserPermissions(&b.BoardSummary, user)
	return b, nil
}

func (s *Store) GetPublicBoardRecordByToken(token string) (*model.BoardDetail, error) {
	var b model.BoardDetail
	var elemStr, stateStr, filesStr, editorIDsStr string
	var starredInt, shareInt int
	err := s.db.QueryRow(`
		SELECT id, space_id, title, description, elements_json, app_state_json, files_json,
		       element_count, version, starred, access_mode, editor_ids_json,
		       share_enabled, share_token, share_mode, share_password_hash,
		       created_by, created_by_name, updated_by, updated_by_name,
		       created_at, updated_at, deleted_at, deleted_by, deleted_by_name
		FROM boards
		WHERE share_token = ? AND share_enabled = 1 AND deleted_at = ''
	`, strings.TrimSpace(token)).Scan(
		&b.ID, &b.SpaceID, &b.Title, &b.Description, &elemStr, &stateStr, &filesStr,
		&b.ElementCount, &b.Version, &starredInt, &b.AccessMode, &editorIDsStr,
		&shareInt, &b.ShareToken, &b.ShareMode, &b.SharePasswordHash,
		&b.CreatedBy, &b.CreatedByName, &b.UpdatedBy, &b.UpdatedByName,
		&b.CreatedAt, &b.UpdatedAt, &b.DeletedAt, &b.DeletedBy, &b.DeletedByName,
	)
	if err != nil {
		return nil, err
	}
	b.Starred = starredInt == 1
	b.AccessMode = NormalizeAccessMode(b.AccessMode)
	b.EditorIDs = parseEditorIDs(editorIDsStr)
	b.ShareEnabled = shareInt == 1
	b.ShareMode = NormalizeShareMode(b.ShareMode)
	b.ShareHasPassword = b.SharePasswordHash != ""
	b.Elements = json.RawMessage(elemStr)
	b.AppState = json.RawMessage(stateStr)
	b.Files = json.RawMessage(filesStr)
	return &b, nil
}

func (s *Store) CreateBoard(title, description, spaceID, template, customTemplateID, accessMode string, editorIDs []int64, user *model.User) (*model.BoardDetail, error) {
	now := nowISO()
	id := "wb_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
	shareToken := NewToken(16)

	var elementsJSON string
	if strings.TrimSpace(customTemplateID) != "" {
		raw, err := s.GetCustomTemplateElements(strings.TrimSpace(customTemplateID))
		if err != nil {
			return nil, err
		}
		elementsJSON = raw
	} else {
		elementsJSON = BuildTemplateElements(template)
	}
	elemCount := CountActiveElements(json.RawMessage(elementsJSON))
	mode := NormalizeAccessMode(accessMode)
	editorsJSON := marshalEditorIDs(editorIDs)

	_, err := s.db.Exec(`
		INSERT INTO boards (
			id, space_id, title, description, elements_json, app_state_json, files_json,
			element_count, version, starred, access_mode, editor_ids_json,
			share_enabled, share_token, share_mode, share_password_hash,
			created_by, created_by_name, updated_by, updated_by_name,
			created_at, updated_at, deleted_at, deleted_by, deleted_by_name
		) VALUES (?, ?, ?, ?, ?, '{}', '{}', ?, 1, 0, ?, ?, 0, ?, 'view', '', ?, ?, ?, ?, ?, ?, '', 0, '')
	`, id, strings.TrimSpace(spaceID), strings.TrimSpace(title), strings.TrimSpace(description),
		elementsJSON, elemCount, mode, editorsJSON, shareToken,
		user.ID, user.Nickname, user.ID, user.Nickname, now, now)
	if err != nil {
		return nil, err
	}

	if elemCount > 0 {
		_, _ = s.createSnapshotInternal(id, "Initial version", true, elementsJSON, "{}", "{}", elemCount, user)
	}
	return s.GetBoard(id, user)
}

func (s *Store) DuplicateBoard(sourceID, customTitle string, user *model.User) (*model.BoardDetail, error) {
	src, err := s.getBoardRaw(sourceID, false)
	if err != nil {
		return nil, err
	}
	title := strings.TrimSpace(customTitle)
	if title == "" {
		title = src.Title + " (Copy)"
	}
	now := nowISO()
	id := "wb_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
	shareToken := NewToken(16)

	_, err = s.db.Exec(`
		INSERT INTO boards (
			id, space_id, title, description, elements_json, app_state_json, files_json,
			element_count, version, starred, access_mode, editor_ids_json,
			share_enabled, share_token, share_mode, share_password_hash,
			created_by, created_by_name, updated_by, updated_by_name,
			created_at, updated_at, deleted_at, deleted_by, deleted_by_name
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 'all_edit', '[]', 0, ?, 'view', '', ?, ?, ?, ?, ?, ?, '', 0, '')
	`, id, src.SpaceID, title, src.Description,
		string(src.Elements), string(src.AppState), string(src.Files), src.ElementCount,
		shareToken, user.ID, user.Nickname, user.ID, user.Nickname, now, now)
	if err != nil {
		return nil, err
	}
	if src.ElementCount > 0 {
		_, _ = s.createSnapshotInternal(id, "Duplicated from "+src.Title, true, string(src.Elements), string(src.AppState), string(src.Files), src.ElementCount, user)
	}
	return s.GetBoard(id, user)
}

func (s *Store) UpdateBoardMeta(id string, title, description, spaceID *string, starred *bool, accessMode *string, editorIDs *[]int64, user *model.User) (*model.BoardDetail, error) {
	cur, err := s.GetBoard(id, user)
	if err != nil {
		return nil, err
	}
	if title != nil && strings.TrimSpace(*title) != "" {
		cur.Title = strings.TrimSpace(*title)
	}
	if description != nil {
		cur.Description = strings.TrimSpace(*description)
	}
	if spaceID != nil {
		cur.SpaceID = strings.TrimSpace(*spaceID)
	}
	if starred != nil {
		cur.Starred = *starred
	}
	if accessMode != nil {
		cur.AccessMode = NormalizeAccessMode(*accessMode)
	}
	if editorIDs != nil {
		cur.EditorIDs = *editorIDs
	}

	starredInt := 0
	if cur.Starred {
		starredInt = 1
	}
	now := nowISO()
	_, err = s.db.Exec(`
		UPDATE boards
		SET title = ?, description = ?, space_id = ?, starred = ?,
		    access_mode = ?, editor_ids_json = ?,
		    updated_by = ?, updated_by_name = ?, updated_at = ?
		WHERE id = ? AND deleted_at = ''
	`, cur.Title, cur.Description, cur.SpaceID, starredInt,
		cur.AccessMode, marshalEditorIDs(cur.EditorIDs),
		user.ID, user.Nickname, now, cur.ID)
	if err != nil {
		return nil, err
	}
	return s.GetBoard(id, user)
}

func (s *Store) SaveBoardScene(id string, elements, appState, files json.RawMessage, user *model.User) (*model.BoardDetail, error) {
	if len(elements) == 0 {
		elements = json.RawMessage("[]")
	}
	if len(appState) == 0 {
		appState = json.RawMessage("{}")
	}
	if len(files) == 0 {
		files = json.RawMessage("{}")
	}
	elemCount := CountActiveElements(elements)
	now := nowISO()

	res, err := s.db.Exec(`
		UPDATE boards
		SET elements_json = ?, app_state_json = ?, files_json = ?,
		    element_count = ?, version = version + 1,
		    updated_by = ?, updated_by_name = ?, updated_at = ?
		WHERE id = ? AND deleted_at = ''
	`, string(elements), string(appState), string(files), elemCount, user.ID, user.Nickname, now, id)
	if err != nil {
		return nil, err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return nil, sql.ErrNoRows
	}

	if elemCount > 0 && s.shouldCreateAutoSnapshot(id, 5*time.Minute) {
		_, _ = s.createSnapshotInternal(id, "", true, string(elements), string(appState), string(files), elemCount, user)
		s.pruneAutoSnapshots(id, 30)
	}

	return s.GetBoard(id, user)
}

func (s *Store) shouldCreateAutoSnapshot(boardID string, interval time.Duration) bool {
	var lastCreated string
	err := s.db.QueryRow(`
		SELECT created_at FROM snapshots WHERE board_id = ? ORDER BY created_at DESC LIMIT 1
	`, boardID).Scan(&lastCreated)
	if err == sql.ErrNoRows {
		return true
	}
	if err != nil {
		return false
	}
	t, err := time.Parse(time.RFC3339, lastCreated)
	if err != nil {
		return true
	}
	return time.Since(t) >= interval
}

func (s *Store) pruneAutoSnapshots(boardID string, keep int) {
	_, _ = s.db.Exec(`
		DELETE FROM snapshots
		WHERE board_id = ? AND is_auto = 1 AND id NOT IN (
			SELECT id FROM snapshots
			WHERE board_id = ? AND is_auto = 1
			ORDER BY created_at DESC
			LIMIT ?
		)
	`, boardID, boardID, keep)
}

func (s *Store) UpdateBoardShare(id string, enabled *bool, mode *string, password *string, resetToken bool, user *model.User) (*model.BoardDetail, error) {
	cur, err := s.getBoardRaw(id, false)
	if err != nil {
		return nil, err
	}
	if enabled != nil {
		cur.ShareEnabled = *enabled
	}
	if mode != nil {
		cur.ShareMode = NormalizeShareMode(*mode)
	}
	if password != nil {
		if strings.TrimSpace(*password) == "" {
			cur.SharePasswordHash = ""
		} else {
			cur.SharePasswordHash = HashPasscode(*password)
		}
	}
	if resetToken {
		cur.ShareToken = NewToken(16)
	}
	shareInt := 0
	if cur.ShareEnabled {
		shareInt = 1
	}
	now := nowISO()
	_, err = s.db.Exec(`
		UPDATE boards
		SET share_enabled = ?, share_token = ?, share_mode = ?, share_password_hash = ?,
		    updated_by = ?, updated_by_name = ?, updated_at = ?
		WHERE id = ? AND deleted_at = ''
	`, shareInt, cur.ShareToken, cur.ShareMode, cur.SharePasswordHash, user.ID, user.Nickname, now, cur.ID)
	if err != nil {
		return nil, err
	}
	return s.GetBoard(id, user)
}

func (s *Store) SoftDeleteBoard(id string, user *model.User) error {
	now := nowISO()
	res, err := s.db.Exec(`
		UPDATE boards
		SET deleted_at = ?, deleted_by = ?, deleted_by_name = ?, updated_at = ?
		WHERE id = ? AND deleted_at = ''
	`, now, user.ID, user.Nickname, now, id)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return sql.ErrNoRows
	}
	return nil
}

func (s *Store) RestoreBoard(id string, user *model.User) (*model.BoardDetail, error) {
	cur, err := s.getBoardRaw(id, true)
	if err != nil {
		return nil, err
	}
	if cur.DeletedAt == "" {
		applyUserPermissions(&cur.BoardSummary, user)
		return cur, nil
	}
	// If the space no longer exists, move board to uncategorized
	spaceID := cur.SpaceID
	if spaceID != "" {
		var exists int
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM spaces WHERE id = ?`, spaceID).Scan(&exists)
		if exists == 0 {
			spaceID = ""
		}
	}
	now := nowISO()
	_, err = s.db.Exec(`
		UPDATE boards
		SET space_id = ?, deleted_at = '', deleted_by = 0, deleted_by_name = '', updated_at = ?
		WHERE id = ?
	`, spaceID, now, id)
	if err != nil {
		return nil, err
	}
	return s.GetBoard(id, user)
}

func (s *Store) PermanentDeleteBoard(id string) error {
	res, err := s.db.Exec(`DELETE FROM boards WHERE id = ?`, id)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// ---- Snapshots ----

func (s *Store) createSnapshotInternal(boardID, label string, auto bool, elementsJSON, appStateJSON, filesJSON string, elementCount int, user *model.User) (*model.Snapshot, error) {
	now := nowISO()
	autoInt := 0
	if auto {
		autoInt = 1
	}
	snap := &model.Snapshot{
		ID:            "sn_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12],
		BoardID:       boardID,
		Label:         strings.TrimSpace(label),
		Auto:          auto,
		ElementCount:  elementCount,
		CreatedBy:     user.ID,
		CreatedByName: user.Nickname,
		CreatedAt:     now,
	}
	_, err := s.db.Exec(`
		INSERT INTO snapshots (
			id, board_id, label, is_auto, elements_json, app_state_json, files_json,
			element_count, created_by, created_by_name, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, snap.ID, snap.BoardID, snap.Label, autoInt, elementsJSON, appStateJSON, filesJSON,
		snap.ElementCount, snap.CreatedBy, snap.CreatedByName, snap.CreatedAt)
	if err != nil {
		return nil, err
	}
	return snap, nil
}

func (s *Store) ListSnapshots(boardID string) ([]model.Snapshot, error) {
	rows, err := s.db.Query(`
		SELECT id, board_id, label, is_auto, element_count, created_by, created_by_name, created_at
		FROM snapshots
		WHERE board_id = ?
		ORDER BY created_at DESC
		LIMIT 60
	`, boardID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Snapshot, 0)
	for rows.Next() {
		var sn model.Snapshot
		var autoInt int
		if err := rows.Scan(
			&sn.ID, &sn.BoardID, &sn.Label, &autoInt, &sn.ElementCount,
			&sn.CreatedBy, &sn.CreatedByName, &sn.CreatedAt,
		); err != nil {
			return nil, err
		}
		sn.Auto = autoInt == 1
		list = append(list, sn)
	}
	return list, rows.Err()
}

func (s *Store) CreateManualSnapshot(boardID, label string, user *model.User) (*model.Snapshot, error) {
	b, err := s.getBoardRaw(boardID, false)
	if err != nil {
		return nil, err
	}
	return s.createSnapshotInternal(
		boardID,
		label,
		false,
		string(b.Elements),
		string(b.AppState),
		string(b.Files),
		b.ElementCount,
		user,
	)
}

func (s *Store) RestoreSnapshot(boardID, snapshotID string, user *model.User) (*model.BoardDetail, error) {
	var elemStr, stateStr, filesStr string
	var elemCount int
	err := s.db.QueryRow(`
		SELECT elements_json, app_state_json, files_json, element_count
		FROM snapshots
		WHERE id = ? AND board_id = ?
	`, snapshotID, boardID).Scan(&elemStr, &stateStr, &filesStr, &elemCount)
	if err != nil {
		return nil, err
	}

	if cur, curErr := s.getBoardRaw(boardID, false); curErr == nil && cur.ElementCount > 0 {
		_, _ = s.createSnapshotInternal(
			boardID,
			"Pre-restore backup",
			true,
			string(cur.Elements),
			string(cur.AppState),
			string(cur.Files),
			cur.ElementCount,
			user,
		)
	}

	now := nowISO()
	_, err = s.db.Exec(`
		UPDATE boards
		SET elements_json = ?, app_state_json = ?, files_json = ?,
		    element_count = ?, version = version + 1,
		    updated_by = ?, updated_by_name = ?, updated_at = ?
		WHERE id = ? AND deleted_at = ''
	`, elemStr, stateStr, filesStr, elemCount, user.ID, user.Nickname, now, boardID)
	if err != nil {
		return nil, err
	}
	return s.GetBoard(boardID, user)
}

// ---- Comments ----

func (s *Store) ListComments(boardID string) ([]model.Comment, error) {
	rows, err := s.db.Query(`
		SELECT id, board_id, user_id, user_name, user_avatar, content, created_at
		FROM comments
		WHERE board_id = ?
		ORDER BY created_at ASC
	`, boardID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.Comment, 0)
	for rows.Next() {
		var c model.Comment
		if err := rows.Scan(
			&c.ID, &c.BoardID, &c.UserID, &c.UserName, &c.UserAvatar, &c.Content, &c.CreatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, c)
	}
	return list, rows.Err()
}

func (s *Store) CreateComment(boardID, content string, user *model.User) (*model.Comment, error) {
	if _, err := s.getBoardRaw(boardID, false); err != nil {
		return nil, err
	}
	c := &model.Comment{
		ID:         "cm_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12],
		BoardID:    boardID,
		UserID:     user.ID,
		UserName:   user.Nickname,
		UserAvatar: user.Avatar,
		Content:    strings.TrimSpace(content),
		CreatedAt:  nowISO(),
	}
	_, err := s.db.Exec(`
		INSERT INTO comments (id, board_id, user_id, user_name, user_avatar, content, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, c.ID, c.BoardID, c.UserID, c.UserName, c.UserAvatar, c.Content, c.CreatedAt)
	if err != nil {
		return nil, err
	}
	return c, nil
}

func (s *Store) GetComment(boardID, commentID string) (*model.Comment, error) {
	var c model.Comment
	err := s.db.QueryRow(`
		SELECT id, board_id, user_id, user_name, user_avatar, content, created_at
		FROM comments WHERE id = ? AND board_id = ?
	`, commentID, boardID).Scan(
		&c.ID, &c.BoardID, &c.UserID, &c.UserName, &c.UserAvatar, &c.Content, &c.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &c, nil
}

func (s *Store) DeleteComment(boardID, commentID string) error {
	res, err := s.db.Exec(`DELETE FROM comments WHERE id = ? AND board_id = ?`, commentID, boardID)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// ---- Custom Templates ----

func (s *Store) ListCustomTemplates(user *model.User) ([]model.TemplateItem, error) {
	rows, err := s.db.Query(`
		SELECT id, name, description, category, scope, elements_json, element_count,
		       created_by, created_by_name, created_at
		FROM templates
		WHERE scope = 'team' OR created_by = ?
		ORDER BY created_at DESC
	`, user.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]model.TemplateItem, 0)
	for rows.Next() {
		var item model.TemplateItem
		var elemStr string
		if err := rows.Scan(
			&item.ID, &item.Name, &item.Description, &item.Category, &item.Scope,
			&elemStr, &item.ElementCount, &item.CreatedBy, &item.CreatedByName, &item.CreatedAt,
		); err != nil {
			return nil, err
		}
		item.BuiltIn = false
		item.PreviewShapes = ExtractPreviewShapes(json.RawMessage(elemStr))
		list = append(list, item)
	}
	return list, rows.Err()
}

func (s *Store) GetCustomTemplateElements(id string) (string, error) {
	var elemStr string
	err := s.db.QueryRow(`SELECT elements_json FROM templates WHERE id = ?`, id).Scan(&elemStr)
	if err != nil {
		return "", err
	}
	return elemStr, nil
}

func (s *Store) GetCustomTemplate(id string) (*model.TemplateItem, error) {
	var item model.TemplateItem
	var elemStr string
	err := s.db.QueryRow(`
		SELECT id, name, description, category, scope, elements_json, element_count,
		       created_by, created_by_name, created_at
		FROM templates WHERE id = ?
	`, id).Scan(
		&item.ID, &item.Name, &item.Description, &item.Category, &item.Scope,
		&elemStr, &item.ElementCount, &item.CreatedBy, &item.CreatedByName, &item.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	item.BuiltIn = false
	item.PreviewShapes = ExtractPreviewShapes(json.RawMessage(elemStr))
	return &item, nil
}

func (s *Store) CreateCustomTemplate(name, description, category, scope, sourceBoardID string, elements json.RawMessage, user *model.User) (*model.TemplateItem, error) {
	elemStr := "[]"
	if strings.TrimSpace(sourceBoardID) != "" {
		b, err := s.getBoardRaw(strings.TrimSpace(sourceBoardID), false)
		if err != nil {
			return nil, err
		}
		elemStr = string(b.Elements)
	} else if len(elements) > 0 {
		elemStr = string(elements)
	}

	sc := strings.TrimSpace(scope)
	if sc != "personal" {
		sc = "team"
	}
	cat := strings.TrimSpace(category)
	if cat == "" {
		cat = "custom"
	}
	elemCount := CountActiveElements(json.RawMessage(elemStr))
	item := &model.TemplateItem{
		ID:            "tpl_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12],
		Name:          strings.TrimSpace(name),
		Description:   strings.TrimSpace(description),
		Category:      cat,
		Scope:         sc,
		BuiltIn:       false,
		ElementCount:  elemCount,
		CreatedBy:     user.ID,
		CreatedByName: user.Nickname,
		CreatedAt:     nowISO(),
		PreviewShapes: ExtractPreviewShapes(json.RawMessage(elemStr)),
	}
	_, err := s.db.Exec(`
		INSERT INTO templates (
			id, name, description, category, scope, elements_json, element_count,
			created_by, created_by_name, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, item.ID, item.Name, item.Description, item.Category, item.Scope,
		elemStr, item.ElementCount, item.CreatedBy, item.CreatedByName, item.CreatedAt)
	if err != nil {
		return nil, err
	}
	return item, nil
}

func (s *Store) DeleteCustomTemplate(id string) error {
	res, err := s.db.Exec(`DELETE FROM templates WHERE id = ?`, id)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return sql.ErrNoRows
	}
	return nil
}
