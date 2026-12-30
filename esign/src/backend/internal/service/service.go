package service

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/dootask/esign/internal/auth"
	"github.com/dootask/esign/internal/config"
	ecrypto "github.com/dootask/esign/internal/crypto"
	"github.com/google/uuid"
)

type Service struct {
	db  *sql.DB
	cfg *config.Config

	synthMu    sync.Mutex
	synthLocks map[string]*sync.Mutex
}

func New(database *sql.DB, cfg *config.Config) (*Service, error) {
	if err := os.MkdirAll(cfg.StorageDir, 0o750); err != nil {
		return nil, fmt.Errorf("create storage dir: %w", err)
	}
	for _, sub := range []string{"templates", "envelopes", "signatures", "seals", "finals", "certs"} {
		if err := os.MkdirAll(filepath.Join(cfg.StorageDir, sub), 0o750); err != nil {
			return nil, fmt.Errorf("create storage subdir %s: %w", sub, err)
		}
	}

	s := &Service{
		db:         database,
		cfg:        cfg,
		synthLocks: make(map[string]*sync.Mutex),
	}

	if cfg.KeyEnabled {
		if err := s.ensureInitialSigningKey(); err != nil {
			return nil, fmt.Errorf("ensure signing key: %w", err)
		}
	}

	return s, nil
}

func (s *Service) DB() *sql.DB { return s.db }

func (s *Service) envelopeLock(envelopeID string) *sync.Mutex {
	s.synthMu.Lock()
	defer s.synthMu.Unlock()
	m, ok := s.synthLocks[envelopeID]
	if !ok {
		m = &sync.Mutex{}
		s.synthLocks[envelopeID] = m
	}
	return m
}

func (s *Service) writeStorageFile(subdir, name string, data []byte) (string, error) {
	rel := filepath.Join(subdir, name)
	full := filepath.Join(s.cfg.StorageDir, rel)
	tmp := full + ".tmp-" + uuid.NewString()[:8]
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, full); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return rel, nil
}

func (s *Service) readStorageFile(rel string) ([]byte, error) {
	if strings.TrimSpace(rel) == "" || strings.Contains(rel, "..") {
		return nil, ErrNotFound
	}
	full := filepath.Join(s.cfg.StorageDir, filepath.Clean(rel))
	data, err := os.ReadFile(full)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return data, nil
}

func (s *Service) ensureInitialSigningKey() error {
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM signing_keys`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	kp, err := ecrypto.GenerateEd25519KeyPair()
	if err != nil {
		return err
	}
	now := nowUTC()
	_, err = s.db.Exec(`
		INSERT INTO signing_keys (id, key_id, algorithm, public_key_b64, private_key_b64, enabled, status, created_at, rotated_at)
		VALUES (?, ?, 'Ed25519', ?, ?, 1, 'active', ?, '')
	`, uuid.NewString(), kp.KeyID, kp.PublicKeyB64, kp.PrivateKeyB64, now)
	return err
}

func (s *Service) ResolveUserContext(u *auth.User) (*UserContext, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	roles := []string{"sender"}
	roleSet := map[string]bool{"sender": true}
	if u.IsAdmin {
		roles = append(roles, "admin", "template_admin", "seal_custodian", "auditor")
		for _, r := range roles {
			roleSet[r] = true
		}
	}

	rows, err := s.db.Query(`SELECT role FROM role_bindings WHERE user_id = ?`, u.UserID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var r string
			if err := rows.Scan(&r); err == nil && !roleSet[r] {
				roleSet[r] = true
				roles = append(roles, r)
			}
		}
	}
	// Check if user is custodian of any active seal
	var sealCnt int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM seals WHERE custodian_user_id = ? AND active = 1`, u.UserID).Scan(&sealCnt); err == nil && sealCnt > 0 {
		if !roleSet["seal_custodian"] {
			roleSet["seal_custodian"] = true
			roles = append(roles, "seal_custodian")
		}
	}

	return &UserContext{
		UserID:   u.UserID,
		Nickname: u.Nickname,
		Email:    u.Email,
		Avatar:   u.Avatar,
		IsAdmin:  u.IsAdmin || roleSet["admin"],
		Roles:    roles,
	}, nil
}

func (u *UserContext) HasRole(role string) bool {
	if u == nil {
		return false
	}
	if u.IsAdmin {
		return true
	}
	for _, r := range u.Roles {
		if r == role || r == "admin" {
			return true
		}
	}
	return false
}

// --- Signing Key Management ---

type activeKeyRecord struct {
	KeyID         string
	PublicKeyB64  string
	PrivateKeyB64 string
	PublicKeyPEM  string
	Fingerprint   string
}

func (s *Service) getActiveSigningKey() (*activeKeyRecord, error) {
	var rec activeKeyRecord
	err := s.db.QueryRow(`
		SELECT key_id, public_key_b64, private_key_b64
		FROM signing_keys
		WHERE status = 'active' AND enabled = 1
		ORDER BY created_at DESC LIMIT 1
	`).Scan(&rec.KeyID, &rec.PublicKeyB64, &rec.PrivateKeyB64)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrSigningKeyUnavailable
		}
		return nil, err
	}
	pemStr, fp, err := ecrypto.PublicKeyB64ToPEM(rec.PublicKeyB64)
	if err != nil {
		return nil, ErrSigningKeyUnavailable
	}
	rec.PublicKeyPEM = pemStr
	rec.Fingerprint = fp
	return &rec, nil
}

func (s *Service) getSigningKeyByKeyID(keyID string) (*activeKeyRecord, error) {
	var rec activeKeyRecord
	err := s.db.QueryRow(`
		SELECT key_id, public_key_b64, ''
		FROM signing_keys
		WHERE key_id = ?
	`, keyID).Scan(&rec.KeyID, &rec.PublicKeyB64, &rec.PrivateKeyB64)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	pemStr, fp, err := ecrypto.PublicKeyB64ToPEM(rec.PublicKeyB64)
	if err != nil {
		return nil, err
	}
	rec.PublicKeyPEM = pemStr
	rec.Fingerprint = fp
	return &rec, nil
}

func (s *Service) ListSigningKeys() ([]SigningKeyInfo, error) {
	rows, err := s.db.Query(`
		SELECT id, key_id, algorithm, public_key_b64, enabled, status, created_at, rotated_at
		FROM signing_keys
		ORDER BY created_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]SigningKeyInfo, 0)
	for rows.Next() {
		var item SigningKeyInfo
		var enabledInt int
		if err := rows.Scan(&item.ID, &item.KeyID, &item.Algorithm, &item.PublicKeyB64, &enabledInt, &item.Status, &item.CreatedAt, &item.RotatedAt); err != nil {
			return nil, err
		}
		item.Enabled = enabledInt == 1
		if pemStr, fp, err := ecrypto.PublicKeyB64ToPEM(item.PublicKeyB64); err == nil {
			item.PublicKeyPEM = pemStr
			item.Fingerprint = fp
		}
		out = append(out, item)
	}
	return out, nil
}

func (s *Service) RotateSigningKey(u *UserContext) (*SigningKeyInfo, error) {
	if !u.HasRole("admin") {
		return nil, ErrForbidden
	}
	kp, err := ecrypto.GenerateEd25519KeyPair()
	if err != nil {
		return nil, err
	}
	now := nowUTC()
	id := uuid.NewString()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`UPDATE signing_keys SET status = 'rotated', rotated_at = ? WHERE status = 'active'`, now); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(`
		INSERT INTO signing_keys (id, key_id, algorithm, public_key_b64, private_key_b64, enabled, status, created_at, rotated_at)
		VALUES (?, ?, 'Ed25519', ?, ?, 1, 'active', ?, '')
	`, id, kp.KeyID, kp.PublicKeyB64, kp.PrivateKeyB64, now); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &SigningKeyInfo{
		ID:           id,
		KeyID:        kp.KeyID,
		Algorithm:    "Ed25519",
		PublicKeyB64: kp.PublicKeyB64,
		PublicKeyPEM: kp.PublicKeyPEM,
		Fingerprint:  kp.Fingerprint,
		Enabled:      true,
		Status:       "active",
		CreatedAt:    now,
	}, nil
}

func (s *Service) SetSigningKeyEnabled(u *UserContext, keyID string, enabled bool) error {
	if !u.HasRole("admin") {
		return ErrForbidden
	}
	enInt := 0
	status := "disabled"
	if enabled {
		enInt = 1
		status = "active"
	}
	res, err := s.db.Exec(`UPDATE signing_keys SET enabled = ?, status = ? WHERE key_id = ?`, enInt, status, keyID)
	if err != nil {
		return err
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return ErrNotFound
	}
	return nil
}

// DisableAllSigningKeys disables all org signing keys (used by admin or tests).
func (s *Service) DisableAllSigningKeys() error {
	_, err := s.db.Exec(`UPDATE signing_keys SET enabled = 0, status = 'disabled'`)
	return err
}

// --- Role Bindings ---

func (s *Service) ListRoles(u *UserContext) ([]RoleBinding, error) {
	if !u.HasRole("admin") && !u.HasRole("auditor") {
		return nil, ErrForbidden
	}
	rows, err := s.db.Query(`SELECT id, user_id, user_name, role, department_id, created_by, created_at FROM role_bindings ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]RoleBinding, 0)
	for rows.Next() {
		var r RoleBinding
		if err := rows.Scan(&r.ID, &r.UserID, &r.UserName, &r.Role, &r.DepartmentID, &r.CreatedBy, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, nil
}

func (s *Service) UpsertRole(u *UserContext, userID int64, userName, role, departmentID string) (*RoleBinding, error) {
	if !u.HasRole("admin") {
		return nil, ErrForbidden
	}
	if userID <= 0 {
		return nil, fmt.Errorf("%w: userId is required", ErrValidation)
	}
	switch role {
	case "admin", "template_admin", "seal_custodian", "sender", "auditor":
	default:
		return nil, fmt.Errorf("%w: invalid role", ErrValidation)
	}
	now := nowUTC()
	id := uuid.NewString()
	_, err := s.db.Exec(`
		INSERT INTO role_bindings (id, user_id, user_name, role, department_id, created_by, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id, role, department_id) DO UPDATE SET user_name = excluded.user_name
	`, id, userID, strings.TrimSpace(userName), role, strings.TrimSpace(departmentID), u.UserID, now)
	if err != nil {
		return nil, err
	}
	return &RoleBinding{
		ID:           id,
		UserID:       userID,
		UserName:     strings.TrimSpace(userName),
		Role:         role,
		DepartmentID: strings.TrimSpace(departmentID),
		CreatedBy:    u.UserID,
		CreatedAt:    now,
	}, nil
}

func (s *Service) DeleteRole(u *UserContext, id string) error {
	if !u.HasRole("admin") {
		return ErrForbidden
	}
	_, err := s.db.Exec(`DELETE FROM role_bindings WHERE id = ?`, id)
	return err
}

// --- Seals & Custodian Digest-Bound Grants ---

func (s *Service) CreateSeal(u *UserContext, name, departmentID string, custodianUserID int64, custodianName, imageDataURL string) (*Seal, error) {
	if !u.HasRole("admin") && !u.HasRole("seal_custodian") {
		return nil, ErrForbidden
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, fmt.Errorf("%w: seal name is required", ErrValidation)
	}
	if custodianUserID <= 0 {
		custodianUserID = u.UserID
		custodianName = u.Nickname
	}
	pngBytes, err := decodePNGDataURL(imageDataURL)
	if err != nil {
		return nil, fmt.Errorf("%w: valid PNG seal image required: %v", ErrValidation, err)
	}

	id := uuid.NewString()
	relPath, err := s.writeStorageFile("seals", id+".png", pngBytes)
	if err != nil {
		return nil, err
	}
	sha := ecrypto.SHA256Hex(pngBytes)
	now := nowUTC()

	_, err = s.db.Exec(`
		INSERT INTO seals (id, name, department_id, custodian_user_id, custodian_name, image_path, image_sha256, active, created_by, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
	`, id, name, strings.TrimSpace(departmentID), custodianUserID, strings.TrimSpace(custodianName), relPath, sha, u.UserID, now, now)
	if err != nil {
		return nil, err
	}

	return &Seal{
		ID:              id,
		Name:            name,
		DepartmentID:    strings.TrimSpace(departmentID),
		CustodianUserID: custodianUserID,
		CustodianName:   strings.TrimSpace(custodianName),
		ImageSHA256:     sha,
		Active:          true,
		CreatedBy:       u.UserID,
		CreatedAt:       now,
		UpdatedAt:       now,
	}, nil
}

func (s *Service) ListSeals(u *UserContext) ([]Seal, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	rows, err := s.db.Query(`
		SELECT id, name, department_id, custodian_user_id, custodian_name, image_sha256, active, created_by, created_at, updated_at
		FROM seals
		WHERE active = 1
		ORDER BY created_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Seal, 0)
	for rows.Next() {
		var item Seal
		var activeInt int
		if err := rows.Scan(&item.ID, &item.Name, &item.DepartmentID, &item.CustodianUserID, &item.CustodianName, &item.ImageSHA256, &activeInt, &item.CreatedBy, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		item.Active = activeInt == 1
		out = append(out, item)
	}
	return out, nil
}

func (s *Service) RequestSealGrant(u *UserContext, envelopeID, sealID, recipientID, note string) (*SealGrant, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	var sourceSHA string
	var envStatus string
	var senderID int64
	if err := s.db.QueryRow(`SELECT source_sha256, status, sender_user_id FROM envelopes WHERE id = ?`, envelopeID).Scan(&sourceSHA, &envStatus, &senderID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if envStatus == "completed" || envStatus == "declined" || envStatus == "voided" || envStatus == "expired" {
		return nil, fmt.Errorf("%w: cannot request seal on %s envelope", ErrConflict, envStatus)
	}

	var custodianID int64
	var custodianName, sealName string
	if err := s.db.QueryRow(`SELECT custodian_user_id, custodian_name, name FROM seals WHERE id = ? AND active = 1`, sealID).Scan(&custodianID, &custodianName, &sealName); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	var recUserID int64
	var recName string
	if err := s.db.QueryRow(`SELECT user_id, name FROM recipients WHERE id = ? AND envelope_id = ?`, recipientID, envelopeID).Scan(&recUserID, &recName); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	if !u.IsAdmin && u.UserID != senderID && u.UserID != recUserID && u.UserID != custodianID {
		return nil, ErrForbidden
	}

	id := uuid.NewString()
	now := nowUTC()
	status := "pending"
	decidedAt := ""
	if u.UserID == custodianID {
		// Custodian self-authorizing directly for this exact document digest
		status = "approved"
		decidedAt = now
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(`
		INSERT INTO seal_grants (id, envelope_id, seal_id, source_sha256, recipient_id, custodian_user_id, custodian_name, status, note, decided_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, id, envelopeID, sealID, sourceSHA, recipientID, custodianID, custodianName, status, strings.TrimSpace(note), decidedAt, now)
	if err != nil {
		return nil, err
	}

	if err := s.appendAuditTx(tx, envelopeID, "user", fmt.Sprintf("%d", u.UserID), u.Nickname, "seal.grant."+status, "", status, map[string]any{
		"sealGrantId":  id,
		"sealId":       sealID,
		"sealName":     sealName,
		"sourceSha256": sourceSHA,
		"recipientId":  recipientID,
	}, ""); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &SealGrant{
		ID:              id,
		EnvelopeID:      envelopeID,
		SealID:          sealID,
		SealName:        sealName,
		SourceSHA256:    sourceSHA,
		RecipientID:     recipientID,
		RecipientName:   recName,
		CustodianUserID: custodianID,
		CustodianName:   custodianName,
		Status:          status,
		Note:            strings.TrimSpace(note),
		DecidedAt:       decidedAt,
		CreatedAt:       now,
	}, nil
}

func (s *Service) DecideSealGrant(u *UserContext, grantID, decision, note string) (*SealGrant, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	if decision != "approved" && decision != "rejected" && decision != "revoked" {
		return nil, fmt.Errorf("%w: decision must be approved, rejected, or revoked", ErrValidation)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var g SealGrant
	err = tx.QueryRow(`
		SELECT g.id, g.envelope_id, g.seal_id, s.name, g.source_sha256, g.recipient_id, g.custodian_user_id, g.custodian_name, g.status, g.note, g.decided_at, g.created_at
		FROM seal_grants g
		JOIN seals s ON s.id = g.seal_id
		WHERE g.id = ?
	`, grantID).Scan(&g.ID, &g.EnvelopeID, &g.SealID, &g.SealName, &g.SourceSHA256, &g.RecipientID, &g.CustodianUserID, &g.CustodianName, &g.Status, &g.Note, &g.DecidedAt, &g.CreatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	if !u.HasRole("admin") && u.UserID != g.CustodianUserID {
		return nil, ErrForbidden
	}

	prev := g.Status
	now := nowUTC()
	if _, err := tx.Exec(`UPDATE seal_grants SET status = ?, note = ?, decided_at = ? WHERE id = ?`, decision, strings.TrimSpace(note), now, grantID); err != nil {
		return nil, err
	}
	g.Status = decision
	g.Note = strings.TrimSpace(note)
	g.DecidedAt = now

	if err := s.appendAuditTx(tx, g.EnvelopeID, "user", fmt.Sprintf("%d", u.UserID), u.Nickname, "seal.grant."+decision, prev, decision, map[string]any{
		"sealGrantId":  g.ID,
		"sealId":       g.SealID,
		"sourceSha256": g.SourceSHA256,
		"note":         g.Note,
	}, ""); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &g, nil
}

func (s *Service) ListSealGrants(u *UserContext, envelopeID string) ([]SealGrant, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	var rows *sql.Rows
	var err error
	if envelopeID != "" {
		rows, err = s.db.Query(`
			SELECT g.id, g.envelope_id, e.envelope_no, e.title, g.seal_id, s.name, g.source_sha256, g.recipient_id, r.name, g.custodian_user_id, g.custodian_name, g.status, g.note, g.decided_at, g.created_at
			FROM seal_grants g
			JOIN envelopes e ON e.id = g.envelope_id
			JOIN seals s ON s.id = g.seal_id
			LEFT JOIN recipients r ON r.id = g.recipient_id
			WHERE g.envelope_id = ?
			ORDER BY g.created_at DESC
		`, envelopeID)
	} else if u.HasRole("admin") {
		rows, err = s.db.Query(`
			SELECT g.id, g.envelope_id, e.envelope_no, e.title, g.seal_id, s.name, g.source_sha256, g.recipient_id, r.name, g.custodian_user_id, g.custodian_name, g.status, g.note, g.decided_at, g.created_at
			FROM seal_grants g
			JOIN envelopes e ON e.id = g.envelope_id
			JOIN seals s ON s.id = g.seal_id
			LEFT JOIN recipients r ON r.id = g.recipient_id
			ORDER BY g.created_at DESC LIMIT 100
		`)
	} else {
		rows, err = s.db.Query(`
			SELECT g.id, g.envelope_id, e.envelope_no, e.title, g.seal_id, s.name, g.source_sha256, g.recipient_id, r.name, g.custodian_user_id, g.custodian_name, g.status, g.note, g.decided_at, g.created_at
			FROM seal_grants g
			JOIN envelopes e ON e.id = g.envelope_id
			JOIN seals s ON s.id = g.seal_id
			LEFT JOIN recipients r ON r.id = g.recipient_id
			WHERE g.custodian_user_id = ? OR e.sender_user_id = ?
			ORDER BY g.created_at DESC LIMIT 100
		`, u.UserID, u.UserID)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]SealGrant, 0)
	for rows.Next() {
		var g SealGrant
		var recName sql.NullString
		if err := rows.Scan(&g.ID, &g.EnvelopeID, &g.EnvelopeNo, &g.EnvelopeTitle, &g.SealID, &g.SealName, &g.SourceSHA256, &g.RecipientID, &recName, &g.CustodianUserID, &g.CustodianName, &g.Status, &g.Note, &g.DecidedAt, &g.CreatedAt); err != nil {
			return nil, err
		}
		g.RecipientName = recName.String
		out = append(out, g)
	}
	return out, nil
}

// --- Audit Hash Chain ---

func (s *Service) appendAuditTx(tx *sql.Tx, envelopeID, actorType, actorID, actorName, action, prevState, nextState string, detail any, ip string) error {
	var prevHash string
	err := tx.QueryRow(`SELECT entry_hash FROM audit_chain WHERE envelope_id = ? ORDER BY seq DESC LIMIT 1`, envelopeID).Scan(&prevHash)
	if errors.Is(err, sql.ErrNoRows) {
		prevHash = strings.Repeat("0", 64)
	} else if err != nil {
		return err
	}

	detailBytes, _ := json.Marshal(detail)
	if len(detailBytes) == 0 || string(detailBytes) == "null" {
		detailBytes = []byte("{}")
	}
	now := nowUTC()
	entryHash := ecrypto.ComputeAuditHash(prevHash, envelopeID, actorType, actorID, action, prevState, nextState, string(detailBytes), now)

	_, err = tx.Exec(`
		INSERT INTO audit_chain (id, envelope_id, actor_type, actor_id, actor_name, action, prev_state, next_state, detail_json, ip, prev_hash, entry_hash, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, uuid.NewString(), envelopeID, actorType, actorID, actorName, action, prevState, nextState, string(detailBytes), ip, prevHash, entryHash, now)
	return err
}

func (s *Service) listAuditEvents(envelopeID string) ([]AuditEvent, bool, error) {
	rows, err := s.db.Query(`
		SELECT seq, id, envelope_id, actor_type, actor_id, actor_name, action, prev_state, next_state, detail_json, ip, prev_hash, entry_hash, created_at
		FROM audit_chain
		WHERE envelope_id = ?
		ORDER BY seq ASC
	`, envelopeID)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()

	events := make([]AuditEvent, 0)
	expectedPrev := strings.Repeat("0", 64)
	valid := true
	for rows.Next() {
		var ev AuditEvent
		if err := rows.Scan(&ev.Seq, &ev.ID, &ev.EnvelopeID, &ev.ActorType, &ev.ActorID, &ev.ActorName, &ev.Action, &ev.PrevState, &ev.NextState, &ev.DetailJSON, &ev.IP, &ev.PrevHash, &ev.EntryHash, &ev.CreatedAt); err != nil {
			return nil, false, err
		}
		recomputed := ecrypto.ComputeAuditHash(ev.PrevHash, ev.EnvelopeID, ev.ActorType, ev.ActorID, ev.Action, ev.PrevState, ev.NextState, ev.DetailJSON, ev.CreatedAt)
		if ev.PrevHash != expectedPrev || ev.EntryHash != recomputed {
			valid = false
		}
		expectedPrev = ev.EntryHash
		events = append(events, ev)
	}
	return events, valid, nil
}

// RecoverStuckSynthesizing resumes any envelopes left in synthesizing state after restart.
func (s *Service) RecoverStuckSynthesizing(ctx context.Context) int {
	rows, err := s.db.QueryContext(ctx, `SELECT id FROM envelopes WHERE status = 'synthesizing'`)
	if err != nil {
		return 0
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	recovered := 0
	for _, id := range ids {
		if _, err := s.FinalizeEnvelope(ctx, id); err == nil {
			recovered++
		}
	}
	return recovered
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func decodePNGDataURL(raw string) ([]byte, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("empty image")
	}
	if idx := strings.Index(raw, ","); idx >= 0 && strings.HasPrefix(strings.ToLower(raw[:idx]), "data:image/png") {
		raw = raw[idx+1:]
	} else if strings.HasPrefix(strings.ToLower(raw), "data:") {
		return nil, errors.New("only PNG data URLs are accepted")
	}
	b, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		return nil, err
	}
	if len(b) > 5*1024*1024 {
		return nil, errors.New("image exceeds 5MB limit")
	}
	if _, err := png.DecodeConfig(bytes.NewReader(b)); err != nil {
		return nil, errors.New("invalid PNG bytes")
	}
	return b, nil
}
