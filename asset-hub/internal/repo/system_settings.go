package repo

import (
	"database/sql"
	"strconv"

	"github.com/dootask/asset-hub/internal/db"
	"github.com/dootask/asset-hub/internal/model"
)

func (s *Store) GetSystemSetting(key string) string {
	var val sql.NullString
	err := s.DB.QueryRow(`SELECT value FROM system_settings WHERE key = ? LIMIT 1`, key).Scan(&val)
	if err == nil && val.Valid {
		return val.String
	}
	if def, ok := db.DefaultSystemSettings[key]; ok {
		return def
	}
	return ""
}

func (s *Store) GetSystemBooleanSetting(key string, fallback bool) bool {
	val := s.GetSystemSetting(key)
	if val == "" {
		return fallback
	}
	return val == "true" || val == "1"
}

func (s *Store) UpsertSystemSettings(settings map[string]string) error {
	tx, err := s.DB.Begin()
	if err != nil {
		return err
	}
	for k, v := range settings {
		if _, ok := db.DefaultSystemSettings[k]; !ok {
			continue
		}
		if _, err := tx.Exec(
			`INSERT INTO system_settings (key, value, updated_at)
			 VALUES (?, ?, datetime('now'))
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
			k, v,
		); err != nil {
			_ = tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) GetAlertSettings() model.AlertSettings {
	return model.AlertSettings{
		AlertsEnabled: s.GetSystemBooleanSetting("consumableAlertsEnabled", true),
		PushEnabled:   s.GetSystemBooleanSetting("consumableAlertsPushEnabled", true),
	}
}

func (s *Store) UpdateAlertSettings(settings model.AlertSettings) error {
	return s.UpsertSystemSettings(map[string]string{
		"consumableAlertsEnabled":     strconv.FormatBool(settings.AlertsEnabled),
		"consumableAlertsPushEnabled": strconv.FormatBool(settings.PushEnabled),
	})
}

func (s *Store) GetSystemVersionInfo() model.SystemVersionInfo {
	rel := s.Cfg.ReleasedAt
	var relPtr *string
	if rel != "" {
		relPtr = &rel
	}
	cl := s.Cfg.ChangelogURL
	var clPtr *string
	if cl != "" {
		clPtr = &cl
	}
	return model.SystemVersionInfo{
		Version:      s.Cfg.Version,
		ReleaseDate:  relPtr,
		Edition:      s.Cfg.Edition,
		Plan:         s.Cfg.Plan,
		ChangelogURL: clPtr,
		License: model.SystemLicenseInfo{
			MaxUsers:  s.Cfg.MaxUsers,
			ExpiresAt: s.Cfg.ExpiresAt,
		},
	}
}
