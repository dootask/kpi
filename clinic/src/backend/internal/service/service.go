package service

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/dootask/clinic/internal/config"
	"github.com/dootask/clinic/internal/model"
	"github.com/google/uuid"
)

var (
	ErrNotFound       = errors.New("not_found")
	ErrBadRequest     = errors.New("bad_request")
	ErrConflict       = errors.New("conflict")
	ErrForbidden      = errors.New("forbidden")
	ErrConsentRevoked = errors.New("consent_revoked")
)

type ServiceError struct {
	Kind    error
	Code    string
	Message string
}

func (e *ServiceError) Error() string { return e.Message }
func (e *ServiceError) Unwrap() error { return e.Kind }

func errBad(code, msg string) error {
	return &ServiceError{Kind: ErrBadRequest, Code: code, Message: msg}
}
func errNotFound(code, msg string) error {
	return &ServiceError{Kind: ErrNotFound, Code: code, Message: msg}
}
func errConflict(code, msg string) error {
	return &ServiceError{Kind: ErrConflict, Code: code, Message: msg}
}
func errForbidden(code, msg string) error {
	return &ServiceError{Kind: ErrForbidden, Code: code, Message: msg}
}
func errConsent(code, msg string) error {
	return &ServiceError{Kind: ErrConsentRevoked, Code: code, Message: msg}
}

type Service struct {
	db      *sql.DB
	cfg     *config.Config
	loc     *time.Location
	writeMu sync.Mutex // serializes critical SQLite transactions in-process for deterministic concurrency
}

func New(sqlDB *sql.DB, cfg *config.Config) *Service {
	loc, err := time.LoadLocation(cfg.Timezone)
	if err != nil {
		loc = time.FixedZone("CST", 8*3600)
	}
	return &Service{
		db:  sqlDB,
		cfg: cfg,
		loc: loc,
	}
}

func (s *Service) NowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func (s *Service) TodayLocal() string {
	return time.Now().In(s.loc).Format("2006-01-02")
}

func (s *Service) Location() *time.Location {
	return s.loc
}

func (s *Service) ResolveStaffRole(userID int64) (string, bool, string, bool) {
	var role string
	var canExport int
	var providerID string
	err := s.db.QueryRow(
		`SELECT role, can_export_clinical, provider_id FROM staff_roles WHERE user_id = ?`,
		userID,
	).Scan(&role, &canExport, &providerID)
	if err != nil {
		return "", false, "", false
	}
	return role, canExport == 1, providerID, true
}

func MaskName(name string) string {
	s := strings.TrimSpace(name)
	if s == "" {
		return "***"
	}
	runes := []rune(s)
	if len(runes) == 1 {
		return string(runes[0]) + "*"
	}
	if len(runes) == 2 {
		return string(runes[0]) + "*"
	}
	return string(runes[0]) + strings.Repeat("*", len(runes)-1)
}

func MaskPhone(phone string) (last4 string, masked string) {
	var digits []rune
	for _, r := range phone {
		if r >= '0' && r <= '9' {
			digits = append(digits, r)
		}
	}
	d := string(digits)
	if len(d) >= 4 {
		last4 = d[len(d)-4:]
	} else {
		last4 = d
	}
	if len(d) >= 7 {
		masked = d[:3] + "****" + last4
	} else if last4 != "" {
		masked = "****" + last4
	} else {
		masked = "****"
	}
	return last4, masked
}

func SafeCSVCell(val string) string {
	trimmed := strings.TrimLeft(val, " \t\r\n")
	if trimmed != "" {
		first := trimmed[0]
		if first == '=' || first == '+' || first == '-' || first == '@' {
			return "'" + val
		}
	}
	return val
}

func RandomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func HashString(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func Round1(v float64) float64 {
	return math.Round(v*10) / 10
}

func truncStr(s string, maxRunes int) string {
	if utf8.RuneCountInString(s) <= maxRunes {
		return s
	}
	r := []rune(s)
	return string(r[:maxRunes])
}

func (s *Service) writeAuditTx(tx *sql.Tx, entityType, entityID, action string, u *model.User, beforeObj, afterObj any, reason, reqID string) {
	var beforeJSON, afterJSON string
	if beforeObj != nil {
		if b, err := json.Marshal(beforeObj); err == nil {
			beforeJSON = string(b)
		}
	}
	if afterObj != nil {
		if b, err := json.Marshal(afterObj); err == nil {
			afterJSON = string(b)
		}
	}
	var actorID int64
	actorName := "system"
	actorRole := "system"
	if u != nil {
		actorID = u.ID
		actorName = u.Nickname
		actorRole = u.Role
	}
	_, _ = tx.Exec(
		`INSERT INTO audit_events(id, entity_type, entity_id, action, actor_id, actor_name, actor_role, before_json, after_json, reason, request_id, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		"aud_"+uuid.NewString()[:12], entityType, entityID, action,
		actorID, actorName, actorRole, beforeJSON, afterJSON, reason, reqID, s.NowUTC(),
	)
}

func (s *Service) WriteAudit(entityType, entityID, action string, u *model.User, beforeObj, afterObj any, reason, reqID string) {
	var beforeJSON, afterJSON string
	if beforeObj != nil {
		if b, err := json.Marshal(beforeObj); err == nil {
			beforeJSON = string(b)
		}
	}
	if afterObj != nil {
		if b, err := json.Marshal(afterObj); err == nil {
			afterJSON = string(b)
		}
	}
	var actorID int64
	actorName := "system"
	actorRole := "system"
	if u != nil {
		actorID = u.ID
		actorName = u.Nickname
		actorRole = u.Role
	}
	_, _ = s.db.Exec(
		`INSERT INTO audit_events(id, entity_type, entity_id, action, actor_id, actor_name, actor_role, before_json, after_json, reason, request_id, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		"aud_"+uuid.NewString()[:12], entityType, entityID, action,
		actorID, actorName, actorRole, beforeJSON, afterJSON, reason, reqID, s.NowUTC(),
	)
}

// CheckIdempotency returns (found, status, body, error).
// If same key + different payload hash -> returns ErrConflict (409).
func (s *Service) CheckIdempotency(key, scope, reqHash string) (bool, int, string, error) {
	if strings.TrimSpace(key) == "" {
		return false, 0, "", nil
	}
	var storedHash string
	var status int
	var body string
	err := s.db.QueryRow(
		`SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE key = ? AND scope = ?`,
		key, scope,
	).Scan(&storedHash, &status, &body)
	if errors.Is(err, sql.ErrNoRows) {
		return false, 0, "", nil
	}
	if err != nil {
		return false, 0, "", err
	}
	if storedHash != reqHash {
		return false, 0, "", errConflict("idempotency_mismatch", "Idempotency-Key already used with a different request payload")
	}
	return true, status, body, nil
}

func (s *Service) SaveIdempotency(key, scope, reqHash string, status int, body string) {
	if strings.TrimSpace(key) == "" {
		return
	}
	_, _ = s.db.Exec(
		`INSERT OR IGNORE INTO idempotency_keys(key, scope, request_hash, response_status, response_body, created_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		key, scope, reqHash, status, body, s.NowUTC(),
	)
}

func computeWaitMinutes(checkedInAt, endAt string) int {
	start, err := time.Parse(time.RFC3339, checkedInAt)
	if err != nil {
		return 0
	}
	end := time.Now().UTC()
	if strings.TrimSpace(endAt) != "" {
		if parsed, err2 := time.Parse(time.RFC3339, endAt); err2 == nil {
			end = parsed
		}
	}
	diff := end.Sub(start)
	if diff < 0 {
		return 0
	}
	return int(diff.Minutes())
}

func computeWaitSeconds(checkedInAt string) int {
	start, err := time.Parse(time.RFC3339, checkedInAt)
	if err != nil {
		return 0
	}
	diff := time.Since(start)
	if diff < 0 {
		return 0
	}
	return int(diff.Seconds())
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func validTimeHHMM(v string) bool {
	if len(v) != 5 || v[2] != ':' {
		return false
	}
	_, err := time.Parse("15:04", v)
	return err == nil
}

func validDateYMD(v string) bool {
	if len(v) != 10 {
		return false
	}
	_, err := time.Parse("2006-01-02", v)
	return err == nil
}

func timesOverlap(s1, e1, s2, e2 string) bool {
	return s1 < e2 && s2 < e1
}

func formatAuditDetail(msg string) string {
	return fmt.Sprintf("%s", strings.TrimSpace(msg))
}
