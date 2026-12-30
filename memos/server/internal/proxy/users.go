package proxy

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"slices"
	"strings"
)

// DooTask system_theme -> Memos theme (CSS in web/public/themes).
var themeMap = map[string]string{
	"light": "default",
	"dark":  "default-dark",
}

// Memos theme -> background color (from web/src/utils/theme.ts), for the splash.
var themeBG = map[string]string{
	"default":      "#faf9f5",
	"default-dark": "#1d1f23",
	"paper":        "#f5ede4",
}

// DooTask system_lang -> Memos locale code.
var localeMap = map[string]string{
	"zh":     "zh-Hans",
	"zh-cht": "zh-Hant",
	"en":     "en",
	"ko":     "ko",
	"ja":     "ja",
	"de":     "de",
	"fr":     "fr",
	"id":     "id",
	"ru":     "ru",
}

// MappedPreferences holds mapped theme, locale, and splash background color.
type MappedPreferences struct {
	Theme  string
	Locale string
	BG     string
}

// UserManager maps DooTask identities onto Memos accounts, lazily creating users,
// keeping admin roles and profiles in sync, and signing users in deterministically.
type UserManager struct {
	memos  *MemosClient
	cfg    Config
	logger *slog.Logger
}

// NewUserManager creates a new UserManager.
func NewUserManager(memos *MemosClient, cfg Config, logger *slog.Logger) *UserManager {
	if logger == nil {
		logger = slog.New(slog.NewJSONHandler(io.Discard, nil))
	}
	return &UserManager{
		memos:  memos,
		cfg:    cfg,
		logger: logger,
	}
}

func (m *UserManager) serviceAdminUsername() string {
	return m.cfg.UsernamePrefix + "admin"
}

// UsernameFor returns the Memos username corresponding to a DooTask user ID.
func (m *UserManager) UsernameFor(dootaskUserID int) string {
	return fmt.Sprintf("%s%d", m.cfg.UsernamePrefix, dootaskUserID)
}

// PasswordFor returns the deterministic Memos password for a DooTask user ID.
func (m *UserManager) PasswordFor(dootaskUserID int) string {
	return DerivePassword(dootaskUserID, m.cfg.InternalSecret)
}

func (m *UserManager) serviceAdminPassword() string {
	return DerivePasswordKey("service-admin", m.cfg.InternalSecret)
}

// IsAdmin determines whether the DooTask user should have ADMIN privileges in Memos.
func (m *UserManager) IsAdmin(user DooTaskUser) bool {
	if len(m.cfg.AdminUserIDs) > 0 {
		return slices.Contains(m.cfg.AdminUserIDs, user.UserID)
	}
	return user.IsSystemAdmin
}

// EnsureSignedIn signs the user in (creating or resetting the account if needed)
// and reconciles role and profile fields.
func (m *UserManager) EnsureSignedIn(ctx context.Context, user DooTaskUser) (*SignInResult, error) {
	username := m.UsernameFor(user.UserID)
	password := m.PasswordFor(user.UserID)

	result, err := m.memos.SignIn(ctx, username, password)
	if err != nil {
		return nil, err
	}
	if result == nil {
		// First time we see this user (or password drift) — create then retry.
		if _, err := m.memos.CreateUser(ctx, CreateUserInput{
			Username:    username,
			Password:    password,
			DisplayName: user.Nickname,
			Email:       user.Email,
		}); err != nil {
			return nil, err
		}
		result, err = m.memos.SignIn(ctx, username, password)
		if err != nil {
			return nil, err
		}
	}
	if result == nil {
		// Account exists with a different password (e.g. created out-of-band).
		// Reset it via admin and retry once.
		adminToken, err := m.getAdminToken(ctx)
		if err != nil {
			return nil, err
		}
		if adminToken != "" {
			if _, err := m.memos.UpdateUser(ctx, username, UpdateUserFields{Password: &password}, adminToken); err != nil {
				return nil, err
			}
			result, err = m.memos.SignIn(ctx, username, password)
			if err != nil {
				return nil, err
			}
		}
	}
	if result == nil {
		return nil, fmt.Errorf("unable to sign in memos user %s", username)
	}

	if err := m.reconcile(ctx, user, result); err != nil {
		return nil, err
	}
	return result, nil
}

// ApplyPreferences pushes DooTask's current theme & language onto the Memos account.
func (m *UserManager) ApplyPreferences(ctx context.Context, username, token, themeRaw, langRaw string) error {
	prefs := m.MapPreferences(themeRaw, langRaw)
	if prefs.Theme == "" && prefs.Locale == "" {
		return nil
	}
	_, err := m.memos.UpdateGeneralSetting(ctx, username, GeneralSettingFields{
		Locale: prefs.Locale,
		Theme:  prefs.Theme,
	}, token)
	return err
}

// MapPreferences maps DooTask theme/language values to Memos theme, locale, and splash background.
func (m *UserManager) MapPreferences(themeRaw, langRaw string) MappedPreferences {
	theme := themeMap[strings.ToLower(themeRaw)]
	locale := localeMap[strings.ToLower(langRaw)]
	bgKey := theme
	if bgKey == "" {
		bgKey = "default"
	}
	bg := themeBG[bgKey]
	if bg == "" {
		bg = "#faf9f5"
	}
	return MappedPreferences{
		Theme:  theme,
		Locale: locale,
		BG:     bg,
	}
}

func (m *UserManager) reconcile(ctx context.Context, user DooTaskUser, result *SignInResult) error {
	username := m.UsernameFor(user.UserID)
	wantAdmin := m.IsAdmin(user)
	isAdmin := result.User.Role == "ADMIN" || result.User.Role == "HOST"

	var patch UpdateUserFields
	hasPatch := false
	if wantAdmin && !isAdmin {
		role := "ADMIN"
		patch.Role = &role
		hasPatch = true
	}
	if !wantAdmin && result.User.Role == "ADMIN" {
		role := "USER"
		patch.Role = &role
		hasPatch = true
	}
	if user.Nickname != "" && user.Nickname != result.User.DisplayName {
		dn := user.Nickname
		patch.DisplayName = &dn
		hasPatch = true
	}
	if user.Email != "" && user.Email != result.User.Email {
		em := user.Email
		patch.Email = &em
		hasPatch = true
	}
	if !hasPatch {
		return nil
	}

	adminToken, err := m.getAdminToken(ctx)
	if err != nil {
		return err
	}
	if adminToken == "" {
		m.logger.Warn("no admin token available to reconcile user", "username", username)
		return nil
	}
	_, err = m.memos.UpdateUser(ctx, username, patch, adminToken)
	return err
}

// SetAvatar updates the Memos user's avatar to a data URI.
func (m *UserManager) SetAvatar(ctx context.Context, username, dataURI string) error {
	adminToken, err := m.getAdminToken(ctx)
	if err != nil || adminToken == "" {
		return err
	}
	_, err = m.memos.UpdateUser(ctx, username, UpdateUserFields{AvatarURL: &dataURI}, adminToken)
	return err
}

func (m *UserManager) getAdminToken(ctx context.Context) (string, error) {
	svc, err := m.memos.SignIn(ctx, m.serviceAdminUsername(), m.serviceAdminPassword())
	if err != nil {
		return "", err
	}
	if svc != nil && (svc.User.Role == "ADMIN" || svc.User.Role == "HOST") {
		return svc.AccessToken, nil
	}
	for _, adminID := range m.cfg.AdminUserIDs {
		r, err := m.memos.SignIn(ctx, m.UsernameFor(adminID), m.PasswordFor(adminID))
		if err != nil {
			return "", err
		}
		if r != nil && (r.User.Role == "ADMIN" || r.User.Role == "HOST") {
			return r.AccessToken, nil
		}
	}
	return "", nil
}

func (m *UserManager) ensureServiceAdmin(ctx context.Context) (string, error) {
	username := m.serviceAdminUsername()
	password := m.serviceAdminPassword()

	profile, err := m.memos.GetInstanceProfile(ctx)
	if err != nil {
		return "", err
	}
	if !profile.HasAdmin() {
		// First user on a fresh instance automatically becomes ADMIN.
		if _, err := m.memos.CreateUser(ctx, CreateUserInput{
			Username:    username,
			Password:    password,
			DisplayName: "Service Admin",
		}); err != nil {
			return "", err
		}
	}

	token, err := m.getAdminToken(ctx)
	if err != nil || token == "" {
		return "", err
	}

	// On a pre-existing instance the service admin may not exist / not be admin.
	memUser, err := m.memos.GetUser(ctx, username, token)
	if err != nil {
		return "", err
	}
	if memUser == nil {
		if _, err := m.memos.CreateUser(ctx, CreateUserInput{
			Username:    username,
			Password:    password,
			DisplayName: "Service Admin",
		}); err != nil {
			return "", err
		}
		memUser, err = m.memos.GetUser(ctx, username, token)
		if err != nil {
			return "", err
		}
	}
	if memUser != nil && memUser.Role != "ADMIN" && memUser.Role != "HOST" {
		role := "ADMIN"
		if _, err := m.memos.UpdateUser(ctx, username, UpdateUserFields{Role: &role}, token); err != nil {
			return "", err
		}
	}
	return m.getAdminToken(ctx)
}

// SeedAdmins establishes the service admin and ensures every configured DooTask admin
// exists and holds the ADMIN role. Returns an error if Memos is not reachable yet so
// callers can retry while Memos finishes booting.
func (m *UserManager) SeedAdmins(ctx context.Context) error {
	adminToken, err := m.ensureServiceAdmin(ctx)
	if err != nil {
		m.logger.Warn("memos not reachable yet; deferring seeding", "err", err.Error())
		return err
	}
	if adminToken == "" {
		m.logger.Warn("could not establish a service admin token during seeding")
		return nil
	}

	for _, adminID := range m.cfg.AdminUserIDs {
		username := m.UsernameFor(adminID)
		password := m.PasswordFor(adminID)
		memUser, err := m.memos.GetUser(ctx, username, adminToken)
		if err != nil {
			return err
		}
		if memUser == nil {
			if _, err := m.memos.CreateUser(ctx, CreateUserInput{
				Username:    username,
				Password:    password,
				DisplayName: fmt.Sprintf("Workspace Admin %d", adminID),
			}); err != nil {
				return err
			}
			memUser, err = m.memos.GetUser(ctx, username, adminToken)
			if err != nil {
				return err
			}
		}
		if memUser != nil && memUser.Role != "ADMIN" && memUser.Role != "HOST" {
			role := "ADMIN"
			if _, err := m.memos.UpdateUser(ctx, username, UpdateUserFields{Role: &role}, adminToken); err != nil {
				return err
			}
		}
	}
	m.logger.Info("admin seeding complete", "admins", m.cfg.AdminUserIDs)
	return nil
}
