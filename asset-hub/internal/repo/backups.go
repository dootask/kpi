package repo

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/dootask/asset-hub/internal/model"
)

const backupExtension = ".db"

type backupMetadata struct {
	CreatedAt string `json:"createdAt"`
	Note      string `json:"note,omitempty"`
	CreatedBy string `json:"createdBy,omitempty"`
}

func (s *Store) ensureBackupDir() (string, error) {
	if err := os.MkdirAll(s.Cfg.BackupDir, 0o755); err != nil {
		return "", err
	}
	return s.Cfg.BackupDir, nil
}

func sanitizeBackupID(id string) (string, error) {
	clean := filepath.Base(strings.TrimSpace(id))
	if clean == "" || clean == "." || clean == ".." || strings.ContainsAny(clean, `/\`) {
		return "", errors.New("非法的备份标识。")
	}
	clean = strings.TrimSuffix(clean, backupExtension)
	if clean == "" {
		return "", errors.New("非法的备份标识。")
	}
	return clean, nil
}

func (s *Store) backupPaths(id string) (string, string, string, error) {
	dir, err := s.ensureBackupDir()
	if err != nil {
		return "", "", "", err
	}
	cleanID, err := sanitizeBackupID(id)
	if err != nil {
		return "", "", "", err
	}
	return cleanID, filepath.Join(dir, cleanID+backupExtension), filepath.Join(dir, cleanID+".json"), nil
}

func (s *Store) ListBackups() ([]model.BackupRecord, error) {
	dir, err := s.ensureBackupDir()
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	out := []model.BackupRecord{}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), backupExtension) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		id := strings.TrimSuffix(entry.Name(), backupExtension)
		rec := model.BackupRecord{
			ID:        id,
			Filename:  entry.Name(),
			Size:      info.Size(),
			CreatedAt: info.ModTime().UTC().Format("2006-01-02T15:04:05.000Z"),
		}
		metaBytes, err := os.ReadFile(filepath.Join(dir, id+".json"))
		if err == nil {
			var meta backupMetadata
			if json.Unmarshal(metaBytes, &meta) == nil {
				if meta.CreatedAt != "" {
					rec.CreatedAt = meta.CreatedAt
				}
				if meta.Note != "" {
					n := meta.Note
					rec.Note = &n
				}
				if meta.CreatedBy != "" {
					cb := meta.CreatedBy
					rec.CreatedBy = &cb
				}
			}
		}
		out = append(out, rec)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].CreatedAt > out[j].CreatedAt
	})
	return out, nil
}

func (s *Store) CreateBackup(note, createdBy string) (*model.BackupRecord, error) {
	dir, err := s.ensureBackupDir()
	if err != nil {
		return nil, err
	}
	now := time.Now()
	id := "asset-hub-backup-" + now.Format("20060102-150405")
	targetPath := filepath.Join(dir, id+backupExtension)
	// Avoid same-second collision
	if _, err := os.Stat(targetPath); err == nil {
		id = fmt.Sprintf("%s-%s", id, shortUUID(4))
		targetPath = filepath.Join(dir, id+backupExtension)
	}

	if _, err := s.DB.Exec("VACUUM main INTO ?", targetPath); err != nil {
		return nil, err
	}
	info, err := os.Stat(targetPath)
	if err != nil {
		return nil, err
	}
	meta := backupMetadata{
		CreatedAt: now.UTC().Format("2006-01-02T15:04:05.000Z"),
		Note:      strings.TrimSpace(note),
		CreatedBy: strings.TrimSpace(createdBy),
	}
	if b, err := json.MarshalIndent(meta, "", "  "); err == nil {
		_ = os.WriteFile(filepath.Join(dir, id+".json"), b, 0o644)
	}

	rec := &model.BackupRecord{
		ID:        id,
		Filename:  id + backupExtension,
		Size:      info.Size(),
		CreatedAt: meta.CreatedAt,
	}
	if meta.Note != "" {
		rec.Note = &meta.Note
	}
	if meta.CreatedBy != "" {
		rec.CreatedBy = &meta.CreatedBy
	}
	return rec, nil
}

func (s *Store) DeleteBackup(id string) error {
	_, dbPath, metaPath, err := s.backupPaths(id)
	if err != nil {
		return err
	}
	_ = os.Remove(dbPath)
	_ = os.Remove(metaPath)
	return nil
}

func (s *Store) GetBackupFilePath(id string) (string, string, error) {
	cleanID, dbPath, _, err := s.backupPaths(id)
	if err != nil {
		return "", "", err
	}
	if _, err := os.Stat(dbPath); err != nil {
		return "", "", errors.New("指定的备份不存在。")
	}
	return cleanID + backupExtension, dbPath, nil
}

func (s *Store) RestoreBackup(id, actor string) error {
	s.restoreMu.Lock()
	defer s.restoreMu.Unlock()

	cleanID, backupPath, _, err := s.backupPaths(id)
	if err != nil {
		return err
	}
	if _, err := os.Stat(backupPath); err != nil {
		return errors.New("指定的备份不存在。")
	}

	// Safety snapshot before restore (uses s.DB before acquiring dedicated conn)
	_, _ = s.CreateBackup("Auto backup before restoring from "+cleanID, actor)

	ctx := context.Background()
	conn, err := s.DB.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()

	escapedPath := strings.ReplaceAll(backupPath, "'", "''")
	if _, err := conn.ExecContext(ctx, "PRAGMA foreign_keys = OFF;"); err != nil {
		return err
	}
	defer func() {
		_, _ = conn.ExecContext(ctx, "PRAGMA foreign_keys = ON;")
	}()

	if _, err := conn.ExecContext(ctx, fmt.Sprintf("ATTACH DATABASE '%s' AS backup_db;", escapedPath)); err != nil {
		return err
	}
	defer func() {
		_, _ = conn.ExecContext(ctx, "DETACH DATABASE backup_db;")
	}()

	rows, err := conn.QueryContext(ctx, `SELECT name FROM backup_db.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
	if err != nil {
		return err
	}
	var tables []string
	for rows.Next() {
		var name string
		if rows.Scan(&name) == nil {
			tables = append(tables, name)
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE;"); err != nil {
		return err
	}
	for _, tbl := range tables {
		quoted := `"` + strings.ReplaceAll(tbl, `"`, `""`) + `"`
		if _, err := conn.ExecContext(ctx, "DELETE FROM "+quoted); err != nil {
			_, _ = conn.ExecContext(ctx, "ROLLBACK;")
			return err
		}
		if _, err := conn.ExecContext(ctx, "INSERT INTO "+quoted+" SELECT * FROM backup_db."+quoted); err != nil {
			_, _ = conn.ExecContext(ctx, "ROLLBACK;")
			return err
		}
	}
	if _, err := conn.ExecContext(ctx, "COMMIT;"); err != nil {
		_, _ = conn.ExecContext(ctx, "ROLLBACK;")
		return err
	}
	return nil
}
