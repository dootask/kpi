package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/dootask/brand/internal/model"
)

type CreateLicenseInput struct {
	Code                  string   `json:"code"`
	Title                 string   `json:"title"`
	Holder                string   `json:"holder"`
	ValidFrom             string   `json:"valid_from"`
	ValidTo               string   `json:"valid_to"`
	Territory             []string `json:"territory"`
	Media                 []string `json:"media"`
	ProjectScope          string   `json:"project_scope"`
	CommercialAllowed     bool     `json:"commercial_allowed"`
	RedistributionAllowed bool     `json:"redistribution_allowed"`
	EmbeddingAllowed      bool     `json:"embedding_allowed"`
	SeatLimit             int      `json:"seat_limit"`
	RenewalOwnerID        int64    `json:"renewal_owner_id"`
	RenewalOwnerName      string   `json:"renewal_owner_name"`
	FileIDs               []string `json:"file_ids"`
}

type AssignAssetLicensesInput struct {
	Licenses []struct {
		LicenseID string `json:"license_id"`
		ScopeNote string `json:"scope_note"`
	} `json:"licenses"`
}

type ConfigureFontPolicyInput struct {
	Family              string `json:"family"`
	Style               string `json:"style"`
	LicenseID           string `json:"license_id"`
	InternalUseAllowed  bool   `json:"internal_use_allowed"`
	EmbeddingAllowed    bool   `json:"embedding_allowed"`
	ExternalFileAllowed bool   `json:"external_file_allowed"`
}

type RequestDownloadInput struct {
	AssetVersionID string `json:"asset_version_id"`
	PresetID       string `json:"preset_id"`
	Purpose        string `json:"purpose"`       // internal_design | marketing_digital | print_collateral | partner_distribution
	Territory      string `json:"territory"`     // CN | GLOBAL | EU | US
	MediaChannel   string `json:"media_channel"` // digital | print | ecommerce | social | internal
}

func (s *Service) ListLicenses(ctx context.Context, u *model.User, statusFilter string) ([]model.License, error) {
	ws, dom := wsDom(u)
	q := `
		SELECT id, code, title, holder, valid_from, valid_to, territory_json, media_json, project_scope,
		       commercial_allowed, redistribution_allowed, embedding_allowed, seat_limit,
		       renewal_owner_id, renewal_owner_name, created_by, created_by_name, verified_by, verified_by_name,
		       revoked_by, revoke_reason, status, row_version, created_at, updated_at
		FROM licenses WHERE workspace_id = ? AND domain_id = ?
	`
	args := []any{ws, dom}
	if statusFilter != "" && statusFilter != "all" {
		q += ` AND status = ?`
		args = append(args, statusFilter)
	}
	q += ` ORDER BY valid_to ASC, created_at DESC`

	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	today := s.TodayDate()
	out := []model.License{}
	for rows.Next() {
		var l model.License
		var terrJSON, mediaJSON string
		var comm, redist, embed int
		if err := rows.Scan(
			&l.ID, &l.Code, &l.Title, &l.Holder, &l.ValidFrom, &l.ValidTo, &terrJSON, &mediaJSON, &l.ProjectScope,
			&comm, &redist, &embed, &l.SeatLimit,
			&l.RenewalOwnerID, &l.RenewalOwnerName, &l.CreatedBy, &l.CreatedByName, &l.VerifiedBy, &l.VerifiedByName,
			&l.RevokedBy, &l.RevokeReason, &l.Status, &l.RowVersion, &l.CreatedAt, &l.UpdatedAt,
		); err == nil {
			l.Territory = parseStringSliceJSON(terrJSON)
			l.Media = parseStringSliceJSON(mediaJSON)
			l.CommercialAllowed = comm == 1
			l.RedistributionAllowed = redist == 1
			l.EmbeddingAllowed = embed == 1
			if l.Status == "verified" && l.ValidTo != "" && l.ValidTo < today {
				l.Status = "expired"
			}
			_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM asset_licenses WHERE license_id = ?`, l.ID).Scan(&l.LinkedAssetCount)
			_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM font_seat_assignments WHERE license_id = ? AND revoked_at = ''`, l.ID).Scan(&l.SeatsUsed)
			frows, _ := s.db.QueryContext(ctx, `SELECT file_id FROM license_files WHERE license_id = ?`, l.ID)
			if frows != nil {
				for frows.Next() {
					var fid string
					if err := frows.Scan(&fid); err == nil {
						l.FileIDs = append(l.FileIDs, fid)
					}
				}
				frows.Close()
			}
			if u != nil && (u.HasRole("copyright_reviewer") || u.HasRole("admin")) {
				if l.Status == "unverified" && l.CreatedBy != u.ID {
					l.AllowedActions = append(l.AllowedActions, "verify")
				}
				if l.Status == "verified" || l.Status == "unverified" {
					l.AllowedActions = append(l.AllowedActions, "revoke")
				}
			}
			out = append(out, l)
		}
	}
	return out, nil
}

func (s *Service) GetLicense(ctx context.Context, u *model.User, licenseID string) (*model.License, error) {
	list, err := s.ListLicenses(ctx, u, "")
	if err != nil {
		return nil, err
	}
	for i := range list {
		if list[i].ID == licenseID {
			return &list[i], nil
		}
	}
	return nil, apiErr(http.StatusNotFound, "LICENSE_NOT_FOUND", "License not found")
}

func (s *Service) CreateLicenseDraft(ctx context.Context, u *model.User, in CreateLicenseInput, requestID string) (*model.License, error) {
	ws, dom := wsDom(u)
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	title := strings.TrimSpace(in.Title)
	holder := strings.TrimSpace(in.Holder)
	if code == "" || title == "" || holder == "" || strings.TrimSpace(in.ValidFrom) == "" || strings.TrimSpace(in.ValidTo) == "" {
		return nil, apiErr(http.StatusBadRequest, "VALIDATION_ERROR", "code, title, holder, valid_from, and valid_to are required")
	}
	if in.ValidTo < in.ValidFrom {
		return nil, apiErr(http.StatusUnprocessableEntity, "INVALID_DATE_RANGE", "valid_to cannot precede valid_from")
	}
	if len(in.Territory) == 0 {
		in.Territory = []string{"CN"}
	}
	if len(in.Media) == 0 {
		in.Media = []string{"digital"}
	}
	terrJSON, _ := json.Marshal(in.Territory)
	mediaJSON, _ := json.Marshal(in.Media)
	now := s.NowISO()
	lid := newID("lic")

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	renewalID := in.RenewalOwnerID
	renewalName := strings.TrimSpace(in.RenewalOwnerName)
	if renewalID == 0 {
		renewalID = u.ID
		renewalName = u.Nickname
	}

	// New licenses ALWAYS start as 'unverified' (unknown authorization cannot be externally distributed!)
	_, err = tx.ExecContext(ctx, `
		INSERT INTO licenses (id, workspace_id, domain_id, code, title, holder, valid_from, valid_to, territory_json, media_json, project_scope,
			commercial_allowed, redistribution_allowed, embedding_allowed, seat_limit, renewal_owner_id, renewal_owner_name,
			created_by, created_by_name, status, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unverified', ?, ?, 1)
	`, lid, ws, dom, code, title, holder, in.ValidFrom, in.ValidTo, string(terrJSON), string(mediaJSON), strings.TrimSpace(in.ProjectScope),
		boolToInt(in.CommercialAllowed), boolToInt(in.RedistributionAllowed), boolToInt(in.EmbeddingAllowed), max(0, in.SeatLimit),
		renewalID, renewalName, u.ID, u.Nickname, now, now)
	if err != nil {
		return nil, apiErr(http.StatusConflict, "LICENSE_EXISTS", "License code already exists")
	}
	for _, fid := range in.FileIDs {
		if strings.TrimSpace(fid) != "" {
			_, _ = tx.ExecContext(ctx, `INSERT OR IGNORE INTO license_files (id, workspace_id, domain_id, license_id, file_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
				newID("lfl"), ws, dom, lid, fid, now)
		}
	}
	s.RecordAudit(ctx, tx, u, "license.create_draft", "license", lid, 0, 1, "", requestID, map[string]any{"code": code})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetLicense(ctx, u, lid)
}

func (s *Service) VerifyLicense(ctx context.Context, u *model.User, licenseID, reason, requestID string) (*model.License, error) {
	if !u.HasRole("copyright_reviewer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Copyright reviewer role required to verify license")
	}
	ws, dom := wsDom(u)
	var status string
	var createdBy int64
	var rowVer int
	err := s.db.QueryRowContext(ctx, `SELECT status, created_by, row_version FROM licenses WHERE id = ? AND workspace_id = ? AND domain_id = ?`, licenseID, ws, dom).
		Scan(&status, &createdBy, &rowVer)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "LICENSE_NOT_FOUND", "License not found")
	}
	if status != "unverified" {
		return nil, apiErr(http.StatusConflict, "INVALID_TRANSITION", fmt.Sprintf("Cannot verify license in status %s", status))
	}
	if createdBy == u.ID {
		return nil, apiErr(http.StatusForbidden, "SELF_VERIFY_FORBIDDEN", "Creator cannot self-verify a copyright license; independent copyright reviewer required")
	}
	now := s.NowISO()
	_, err = s.db.ExecContext(ctx, `
		UPDATE licenses SET status = 'verified', verified_by = ?, verified_by_name = ?, updated_at = ?, row_version = row_version + 1
		WHERE id = ? AND workspace_id = ? AND domain_id = ?
	`, u.ID, u.Nickname, now, licenseID, ws, dom)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(ctx, s.db, u, "license.verify", "license", licenseID, rowVer, rowVer+1, reason, requestID, nil)
	return s.GetLicense(ctx, u, licenseID)
}

func (s *Service) RevokeLicense(ctx context.Context, u *model.User, licenseID, reason, requestID string) (*model.License, []string, error) {
	if !u.HasRole("copyright_reviewer") && !u.HasRole("admin") {
		return nil, nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Copyright reviewer role required to revoke license")
	}
	ws, dom := wsDom(u)
	var status string
	var rowVer int
	err := s.db.QueryRowContext(ctx, `SELECT status, row_version FROM licenses WHERE id = ? AND workspace_id = ? AND domain_id = ?`, licenseID, ws, dom).
		Scan(&status, &rowVer)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, apiErr(http.StatusNotFound, "LICENSE_NOT_FOUND", "License not found")
	}
	if status == "revoked" {
		return nil, nil, apiErr(http.StatusConflict, "ALREADY_REVOKED", "License already revoked")
	}
	if strings.TrimSpace(reason) == "" {
		reason = "版权复核撤销"
	}
	now := s.NowISO()
	_, err = s.db.ExecContext(ctx, `
		UPDATE licenses SET status = 'revoked', revoked_by = ?, revoke_reason = ?, updated_at = ?, row_version = row_version + 1
		WHERE id = ? AND workspace_id = ? AND domain_id = ?
	`, u.ID, reason, now, licenseID, ws, dom)
	if err != nil {
		return nil, nil, err
	}
	affected := []string{}
	rows, _ := s.db.QueryContext(ctx, `
		SELECT DISTINCT a.code || ' v' || av.version_no
		FROM asset_licenses al
		JOIN asset_versions av ON av.id = al.asset_version_id
		JOIN assets a ON a.id = av.asset_id
		WHERE al.license_id = ?
	`, licenseID)
	if rows != nil {
		for rows.Next() {
			var label string
			if err := rows.Scan(&label); err == nil {
				affected = append(affected, label)
			}
		}
		rows.Close()
	}
	s.RecordAudit(ctx, s.db, u, "license.revoke", "license", licenseID, rowVer, rowVer+1, reason, requestID, map[string]any{"affected_assets": affected})
	lic, err := s.GetLicense(ctx, u, licenseID)
	return lic, affected, err
}

func (s *Service) AssignAssetLicenses(ctx context.Context, u *model.User, versionID string, in AssignAssetLicensesInput, requestID string) (*model.AssetVersion, error) {
	if !u.HasRole("copyright_reviewer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Copyright reviewer role required to assign licenses")
	}
	ws, dom := wsDom(u)
	if _, err := s.GetAssetVersion(ctx, u, versionID); err != nil {
		return nil, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, _ = tx.ExecContext(ctx, `DELETE FROM asset_licenses WHERE asset_version_id = ? AND workspace_id = ? AND domain_id = ?`, versionID, ws, dom)
	now := s.NowISO()
	for _, item := range in.Licenses {
		var exists int
		_ = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM licenses WHERE id = ? AND workspace_id = ? AND domain_id = ?`, item.LicenseID, ws, dom).Scan(&exists)
		if exists == 0 {
			return nil, apiErr(http.StatusNotFound, "LICENSE_NOT_FOUND", fmt.Sprintf("License %s not found", item.LicenseID))
		}
		_, err = tx.ExecContext(ctx, `
			INSERT INTO asset_licenses (id, workspace_id, domain_id, asset_version_id, license_id, scope_note, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?)
		`, newID("alc"), ws, dom, versionID, item.LicenseID, strings.TrimSpace(item.ScopeNote), now)
		if err != nil {
			return nil, err
		}
	}
	s.RecordAudit(ctx, tx, u, "asset_version.assign_licenses", "asset_version", versionID, 0, 0, "", requestID, map[string]any{"count": len(in.Licenses)})
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetAssetVersion(ctx, u, versionID)
}

func (s *Service) ConfigureFontUsagePolicy(ctx context.Context, u *model.User, versionID string, in ConfigureFontPolicyInput, requestID string) (*model.FontPackage, error) {
	if !u.HasRole("copyright_reviewer") && !u.HasRole("admin") {
		return nil, apiErr(http.StatusForbidden, "FORBIDDEN", "Copyright reviewer or admin role required to configure font policy")
	}
	ws, dom := wsDom(u)
	if _, err := s.GetAssetVersion(ctx, u, versionID); err != nil {
		return nil, err
	}
	var licRedist int
	err := s.db.QueryRowContext(ctx, `SELECT redistribution_allowed FROM licenses WHERE id = ? AND workspace_id = ? AND domain_id = ?`, in.LicenseID, ws, dom).Scan(&licRedist)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apiErr(http.StatusNotFound, "LICENSE_NOT_FOUND", "Bound font license not found")
	}
	// Safety invariant (BR-02): cannot enable external_file_allowed if underlying license prohibits redistribution
	if in.ExternalFileAllowed && licRedist == 0 {
		return nil, apiErr(http.StatusUnprocessableEntity, "FONT_REDISTRIBUTION_FORBIDDEN", "Underlying font license does not permit external file redistribution")
	}
	now := s.NowISO()
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO font_packages (id, workspace_id, domain_id, asset_version_id, family, style, license_id, internal_use_allowed, embedding_allowed, external_file_allowed, created_at, updated_at, row_version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
		ON CONFLICT(workspace_id, domain_id, asset_version_id) DO UPDATE SET
			family = excluded.family,
			style = excluded.style,
			license_id = excluded.license_id,
			internal_use_allowed = excluded.internal_use_allowed,
			embedding_allowed = excluded.embedding_allowed,
			external_file_allowed = excluded.external_file_allowed,
			updated_at = excluded.updated_at,
			row_version = row_version + 1
	`, newID("fnt"), ws, dom, versionID, fallbackStr(in.Family, "Demo Font"), fallbackStr(in.Style, "Regular"), in.LicenseID,
		boolToInt(in.InternalUseAllowed), boolToInt(in.EmbeddingAllowed), boolToInt(in.ExternalFileAllowed), now, now)
	if err != nil {
		return nil, err
	}
	// Also ensure license is linked in asset_licenses
	_, _ = s.db.ExecContext(ctx, `
		INSERT OR IGNORE INTO asset_licenses (id, workspace_id, domain_id, asset_version_id, license_id, scope_note, created_at)
		VALUES (?, ?, ?, ?, ?, '字体策略绑定许可', ?)
	`, newID("alc"), ws, dom, versionID, in.LicenseID, now)

	s.RecordAudit(ctx, s.db, u, "font.configure_policy", "asset_version", versionID, 0, 1, "", requestID, in)
	return s.getVersionFontPolicy(ctx, ws, dom, versionID), nil
}

func (s *Service) listVersionLicenses(ctx context.Context, ws, dom, versionID string) []model.AssetLicenseLink {
	rows, err := s.db.QueryContext(ctx, `
		SELECT l.id, l.code, l.title, l.holder, l.valid_from, l.valid_to, l.territory_json, l.media_json,
		       l.commercial_allowed, l.redistribution_allowed, l.embedding_allowed, l.seat_limit, l.status, al.scope_note
		FROM asset_licenses al
		JOIN licenses l ON l.id = al.license_id
		WHERE al.asset_version_id = ? AND al.workspace_id = ? AND al.domain_id = ?
		ORDER BY l.valid_to ASC
	`, versionID, ws, dom)
	if err != nil {
		return []model.AssetLicenseLink{}
	}
	defer rows.Close()
	today := s.TodayDate()
	out := []model.AssetLicenseLink{}
	for rows.Next() {
		var link model.AssetLicenseLink
		var terrJSON, mediaJSON string
		var comm, redist, embed int
		if err := rows.Scan(&link.LicenseID, &link.LicenseCode, &link.LicenseTitle, &link.Holder, &link.ValidFrom, &link.ValidTo,
			&terrJSON, &mediaJSON, &comm, &redist, &embed, &link.SeatLimit, &link.Status, &link.ScopeNote); err == nil {
			link.Territory = parseStringSliceJSON(terrJSON)
			link.Media = parseStringSliceJSON(mediaJSON)
			link.CommercialAllowed = comm == 1
			link.RedistributionAllowed = redist == 1
			link.EmbeddingAllowed = embed == 1
			if link.Status == "verified" && link.ValidTo != "" && link.ValidTo < today {
				link.Status = "expired"
			}
			out = append(out, link)
		}
	}
	return out
}

func (s *Service) getVersionFontPolicy(ctx context.Context, ws, dom, versionID string) *model.FontPackage {
	var fp model.FontPackage
	var intUse, embed, extFile int
	err := s.db.QueryRowContext(ctx, `
		SELECT fp.id, fp.asset_version_id, fp.family, fp.style, fp.license_id,
		       fp.internal_use_allowed, fp.embedding_allowed, fp.external_file_allowed, l.seat_limit, fp.row_version
		FROM font_packages fp
		JOIN licenses l ON l.id = fp.license_id
		WHERE fp.asset_version_id = ? AND fp.workspace_id = ? AND fp.domain_id = ?
	`, versionID, ws, dom).Scan(&fp.ID, &fp.AssetVersionID, &fp.Family, &fp.Style, &fp.LicenseID, &intUse, &embed, &extFile, &fp.SeatLimit, &fp.RowVersion)
	if err != nil {
		return nil
	}
	fp.InternalUseAllowed = intUse == 1
	fp.EmbeddingAllowed = embed == 1
	fp.ExternalFileAllowed = extFile == 1
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, asset_version_id, license_id, user_id, user_name, assigned_at, revoked_at
		FROM font_seat_assignments
		WHERE asset_version_id = ? AND workspace_id = ? AND domain_id = ? AND revoked_at = ''
		ORDER BY assigned_at ASC
	`, versionID, ws, dom)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var seat model.FontSeatAssignment
			if err := rows.Scan(&seat.ID, &seat.AssetVersionID, &seat.LicenseID, &seat.UserID, &seat.UserName, &seat.AssignedAt, &seat.RevokedAt); err == nil {
				fp.Seats = append(fp.Seats, seat)
			}
		}
	}
	fp.SeatsUsed = len(fp.Seats)
	return &fp
}

// summarizeVersionRights computes the badge status & short license restriction label shown next to download buttons.
func (s *Service) summarizeVersionRights(ctx context.Context, ws, dom, versionID, assetType string) (string, string, bool) {
	links := s.listVersionLicenses(ctx, ws, dom, versionID)
	fp := s.getVersionFontPolicy(ctx, ws, dom, versionID)
	if len(links) == 0 {
		return "unverified", "未绑定版权许可（禁止外发）", false
	}

	today := s.TodayDate()
	warnDate := s.Now().AddDate(0, 0, 90).Format("2006-01-02")

	if assetType == "font" || fp != nil {
		seatInfo := ""
		if fp != nil && fp.SeatLimit > 0 {
			seatInfo = fmt.Sprintf("内部席位 %d/%d", fp.SeatsUsed, fp.SeatLimit)
		}
		if fp != nil && !fp.ExternalFileAllowed {
			return "font_internal_only", strings.TrimSpace("仅限内部使用 · 禁止外发字体原件 " + seatInfo), false
		}
	}

	hasVerified := false
	hasExpiring := false
	hasExpired := false
	hasRevoked := false
	extAllowed := false
	var bestValidTo string

	for _, l := range links {
		switch l.Status {
		case "verified":
			if l.ValidFrom <= today && l.ValidTo >= today {
				hasVerified = true
				if bestValidTo == "" || l.ValidTo > bestValidTo {
					bestValidTo = l.ValidTo
				}
				if l.ValidTo <= warnDate {
					hasExpiring = true
				}
				if l.RedistributionAllowed {
					extAllowed = true
				}
			} else if l.ValidTo < today {
				hasExpired = true
			}
		case "expired":
			hasExpired = true
		case "revoked":
			hasRevoked = true
		}
	}
	if assetType == "font" || fp != nil {
		if fp == nil || !fp.ExternalFileAllowed {
			extAllowed = false
		}
	}

	if hasVerified {
		if hasExpiring {
			return "expiring_soon", fmt.Sprintf("已核验 · 有效期至 %s（临期）", bestValidTo), extAllowed
		}
		if extAllowed {
			return "verified", fmt.Sprintf("已核验 · 可外发（至 %s）", bestValidTo), true
		}
		return "verified", fmt.Sprintf("已核验 · 仅内部可用（至 %s）", bestValidTo), false
	}
	if hasRevoked {
		return "revoked", "许可已撤销（禁止分发）", false
	}
	if hasExpired {
		return "expired", "许可已过期（禁止分发）", false
	}
	return "unverified", "待版权复核（未知授权禁外发）", false
}

// evaluateSingleLicensePath checks whether there exists ONE single verified license attached to versionID
// that satisfies ALL requested criteria (valid date, territory, media, redistribution if external).
// Multi-license combinations are NEVER stitched together to synthesize broader rights!
func (s *Service) evaluateSingleLicensePath(ctx context.Context, ws, dom, versionID, assetType, purpose, territory, media string, isExternal bool, asOfDate string) (bool, *model.AssetLicenseLink, []string) {
	reasons := []string{}
	// Check version status first
	var vStatus, withdrawnReason, replacementID string
	err := s.db.QueryRowContext(ctx, `SELECT status, withdrawn_reason, replacement_version_id FROM asset_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?`, versionID, ws, dom).
		Scan(&vStatus, &withdrawnReason, &replacementID)
	if err != nil {
		return false, nil, []string{"素材版本不存在"}
	}
	if vStatus == "withdrawn" {
		msg := "该素材版本已撤回，禁止继续下载"
		if withdrawnReason != "" {
			msg += "（原因：" + withdrawnReason + "）"
		}
		return false, nil, []string{msg}
	}
	if isExternal && vStatus != "active" && vStatus != "approved" && vStatus != "superseded" {
		return false, nil, []string{fmt.Sprintf("版本状态为 %s，未通过审核不可对外分发", vStatus)}
	}

	// Font policy guard (BR-02): unknown or forbidden external font distribution is strictly blocked
	fp := s.getVersionFontPolicy(ctx, ws, dom, versionID)
	if assetType == "font" || fp != nil {
		if isExternal {
			if fp == nil || !fp.ExternalFileAllowed {
				return false, nil, []string{"字体原件禁止对外匿名分发或打包给外部供应商（需外部伙伴自行获取字体授权）"}
			}
		} else {
			if fp != nil && !fp.InternalUseAllowed {
				return false, nil, []string{"当前字体策略已禁止内部使用"}
			}
		}
	}

	links := s.listVersionLicenses(ctx, ws, dom, versionID)
	if len(links) == 0 {
		return false, nil, []string{"素材未关联任何已复核版权许可，未知授权默认禁止分发"}
	}

	terr := strings.ToUpper(strings.TrimSpace(territory))
	med := strings.ToLower(strings.TrimSpace(media))

	for i := range links {
		l := links[i]
		if l.Status == "revoked" {
			reasons = append(reasons, fmt.Sprintf("许可 %s 已撤销", l.LicenseCode))
			continue
		}
		if l.Status == "unverified" {
			reasons = append(reasons, fmt.Sprintf("许可 %s 尚未通过版权复核", l.LicenseCode))
			continue
		}
		if l.ValidFrom > asOfDate || l.ValidTo < asOfDate {
			reasons = append(reasons, fmt.Sprintf("许可 %s 已过有效期（截止 %s，当前 %s）", l.LicenseCode, l.ValidTo, asOfDate))
			continue
		}
		if isExternal && !l.RedistributionAllowed {
			reasons = append(reasons, fmt.Sprintf("许可 %s 不包含对外再分发权", l.LicenseCode))
			continue
		}
		if terr != "" && terr != "ALL" {
			matchedTerr := false
			for _, t := range l.Territory {
				tu := strings.ToUpper(strings.TrimSpace(t))
				if tu == "GLOBAL" || tu == terr {
					matchedTerr = true
					break
				}
			}
			if !matchedTerr {
				reasons = append(reasons, fmt.Sprintf("许可 %s 不覆盖目标地域 %s", l.LicenseCode, terr))
				continue
			}
		}
		if med != "" && med != "all" && med != "internal" {
			matchedMed := false
			for _, m := range l.Media {
				ml := strings.ToLower(strings.TrimSpace(m))
				if ml == "all" || ml == med {
					matchedMed = true
					break
				}
			}
			if !matchedMed {
				reasons = append(reasons, fmt.Sprintf("许可 %s 不覆盖目标媒介 %s", l.LicenseCode, med))
				continue
			}
		}
		// Found ONE single valid license path satisfying all requirements!
		return true, &l, nil
	}

	if len(reasons) == 0 {
		reasons = append(reasons, "未找到满足当前用途、地域与媒介的单一有效许可路径")
	}
	return false, nil, reasons
}

// RequestInternalDownload evaluates internal download eligibility, enforces named font seat quota (BR-02),
// and records an auditable download grant tied to the exact asset version (BR-05).
func (s *Service) RequestInternalDownload(ctx context.Context, u *model.User, assetID string, in RequestDownloadInput, requestID string) (*model.DownloadGrant, error) {
	ws, dom := wsDom(u)
	if strings.TrimSpace(in.Purpose) == "" {
		return nil, apiErr(http.StatusBadRequest, "PURPOSE_REQUIRED", "必须先选择使用用途（purpose）才能核验下载资格")
	}
	asset, err := s.GetAsset(ctx, u, assetID)
	if err != nil {
		return nil, err
	}
	verID := strings.TrimSpace(in.AssetVersionID)
	if verID == "" {
		verID = asset.CurrentVersionID
	}
	if verID == "" {
		return nil, apiErr(http.StatusUnprocessableEntity, "NO_VERSION", "该素材尚无可下载版本")
	}
	ver, err := s.GetAssetVersion(ctx, u, verID)
	if err != nil || ver.AssetID != asset.ID {
		return nil, apiErr(http.StatusNotFound, "VERSION_NOT_FOUND", "Asset version not found for this asset")
	}

	terr := fallbackStr(in.Territory, "CN")
	media := fallbackStr(in.MediaChannel, "digital")
	isExternalPurpose := strings.EqualFold(in.Purpose, "partner_distribution")

	ok, matchedLic, reasons := s.evaluateSingleLicensePath(ctx, ws, dom, ver.ID, asset.Type, in.Purpose, terr, media, isExternalPurpose, s.TodayDate())
	now := s.NowISO()
	grant := &model.DownloadGrant{
		ID:             newID("dlg"),
		AssetID:        asset.ID,
		AssetCode:      asset.Code,
		AssetTitle:     asset.Title,
		AssetVersionID: ver.ID,
		VersionNo:      ver.VersionNo,
		PresetID:       in.PresetID,
		UserID:         u.ID,
		UserName:       u.Nickname,
		Purpose:        in.Purpose,
		Territory:      terr,
		MediaChannel:   media,
		Granted:        ok,
		CreatedAt:      now,
	}

	if !ok {
		grant.BlockReason = strings.Join(reasons, "；")
		_, _ = s.db.ExecContext(ctx, `
			INSERT INTO download_grants (id, workspace_id, domain_id, asset_id, asset_version_id, preset_id, user_id, user_name, purpose, territory, media_channel, license_id, granted, block_reason, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?, ?)
		`, grant.ID, ws, dom, asset.ID, ver.ID, in.PresetID, u.ID, u.Nickname, in.Purpose, terr, media, grant.BlockReason, now)
		s.RecordAudit(ctx, s.db, u, "asset.download_blocked", "asset_version", ver.ID, ver.RowVersion, ver.RowVersion, grant.BlockReason, requestID, grant)
		return grant, apiErr(http.StatusForbidden, "LICENSE_BLOCKED", grant.BlockReason)
	}

	grant.LicenseID = matchedLic.LicenseID

	// Enforce named internal font seat limit atomically (BR-02)
	fp := s.getVersionFontPolicy(ctx, ws, dom, ver.ID)
	if asset.Type == "font" || fp != nil {
		seatLimit := matchedLic.SeatLimit
		if fp != nil && fp.SeatLimit > 0 {
			seatLimit = fp.SeatLimit
		}
		if seatLimit > 0 {
			tx, err := s.db.BeginTx(ctx, nil)
			if err != nil {
				return nil, err
			}
			var existingSeat string
			_ = tx.QueryRowContext(ctx, `
				SELECT id FROM font_seat_assignments
				WHERE workspace_id = ? AND domain_id = ? AND asset_version_id = ? AND user_id = ? AND revoked_at = ''
			`, ws, dom, ver.ID, u.ID).Scan(&existingSeat)

			if existingSeat == "" {
				var usedSeats int
				_ = tx.QueryRowContext(ctx, `
					SELECT COUNT(*) FROM font_seat_assignments
					WHERE workspace_id = ? AND domain_id = ? AND asset_version_id = ? AND revoked_at = ''
				`, ws, dom, ver.ID).Scan(&usedSeats)
				if usedSeats >= seatLimit {
					_ = tx.Rollback()
					reason := fmt.Sprintf("字体内部授权席位已满（%d/%d），无法向新成员 %s 发放字体原件", usedSeats, seatLimit, u.Nickname)
					grant.Granted = false
					grant.BlockReason = reason
					_, _ = s.db.ExecContext(ctx, `
						INSERT INTO download_grants (id, workspace_id, domain_id, asset_id, asset_version_id, preset_id, user_id, user_name, purpose, territory, media_channel, license_id, granted, block_reason, created_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
					`, grant.ID, ws, dom, asset.ID, ver.ID, in.PresetID, u.ID, u.Nickname, in.Purpose, terr, media, grant.LicenseID, reason, now)
					s.RecordAudit(ctx, s.db, u, "font.seat_exhausted", "asset_version", ver.ID, ver.RowVersion, ver.RowVersion, reason, requestID, nil)
					return grant, apiErr(http.StatusForbidden, "FONT_SEAT_LIMIT_REACHED", reason)
				}
				_, err = tx.ExecContext(ctx, `
					INSERT INTO font_seat_assignments (id, workspace_id, domain_id, asset_version_id, license_id, user_id, user_name, assigned_at, revoked_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, '')
				`, newID("fst"), ws, dom, ver.ID, grant.LicenseID, u.ID, u.Nickname, now)
				if err != nil {
					_ = tx.Rollback()
					return nil, err
				}
			}
			if err := tx.Commit(); err != nil {
				return nil, err
			}
		}
	}

	targetFileID := ver.FileID
	if strings.TrimSpace(in.PresetID) != "" {
		var rFileID string
		err := s.db.QueryRowContext(ctx, `
			SELECT COALESCE(file_id,'') FROM renditions
			WHERE asset_version_id = ? AND preset_id = ? AND status = 'ready'
			ORDER BY updated_at DESC LIMIT 1
		`, ver.ID, in.PresetID).Scan(&rFileID)
		if err == nil && rFileID != "" {
			targetFileID = rFileID
		}
	}
	grant.FileID = targetFileID
	grant.DownloadURL = "/api/files/" + targetFileID + "/download"

	_, err = s.db.ExecContext(ctx, `
		INSERT INTO download_grants (id, workspace_id, domain_id, asset_id, asset_version_id, preset_id, user_id, user_name, purpose, territory, media_channel, license_id, granted, block_reason, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '', ?)
	`, grant.ID, ws, dom, asset.ID, ver.ID, in.PresetID, u.ID, u.Nickname, in.Purpose, terr, media, grant.LicenseID, now)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(ctx, s.db, u, "asset.download_granted", "asset_version", ver.ID, ver.RowVersion, ver.RowVersion, in.Purpose, requestID, map[string]any{
		"grant_id":   grant.ID,
		"version_no": ver.VersionNo,
		"license_id": grant.LicenseID,
		"file_id":    targetFileID,
	})
	return grant, nil
}

func (s *Service) ListDownloadHistory(ctx context.Context, u *model.User, assetID string) ([]model.DownloadGrant, error) {
	ws, dom := wsDom(u)
	q := `
		SELECT dg.id, dg.asset_id, a.code, a.title, dg.asset_version_id, av.version_no, dg.preset_id,
		       dg.user_id, dg.user_name, dg.purpose, dg.territory, dg.media_channel, dg.license_id, dg.granted, dg.block_reason, dg.created_at
		FROM download_grants dg
		JOIN assets a ON a.id = dg.asset_id
		JOIN asset_versions av ON av.id = dg.asset_version_id
		WHERE dg.workspace_id = ? AND dg.domain_id = ?
	`
	args := []any{ws, dom}
	if assetID != "" {
		q += ` AND dg.asset_id = ?`
		args = append(args, assetID)
	}
	q += ` ORDER BY dg.created_at DESC LIMIT 50`

	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.DownloadGrant{}
	for rows.Next() {
		var dg model.DownloadGrant
		var gInt int
		if err := rows.Scan(&dg.ID, &dg.AssetID, &dg.AssetCode, &dg.AssetTitle, &dg.AssetVersionID, &dg.VersionNo, &dg.PresetID,
			&dg.UserID, &dg.UserName, &dg.Purpose, &dg.Territory, &dg.MediaChannel, &dg.LicenseID, &gInt, &dg.BlockReason, &dg.CreatedAt); err == nil {
			dg.Granted = gInt == 1
			out = append(out, dg)
		}
	}
	return out, nil
}

// ListLicenseAlerts gathers expiring/expired/unverified licenses, withdrawn versions still referenced in active shares,
// low font seats, and failed rendition tasks.
func (s *Service) ListLicenseAlerts(ctx context.Context, u *model.User) ([]model.LicenseAlert, error) {
	ws, dom := wsDom(u)
	settings, _ := s.GetSettings(ctx, u)
	warnDays := 90
	if settings != nil && settings.ExpiryWarningDays > 0 {
		warnDays = settings.ExpiryWarningDays
	}
	today := s.TodayDate()
	warnCutoff := s.Now().AddDate(0, 0, warnDays).Format("2006-01-02")

	alerts := []model.LicenseAlert{}

	// 1. Expiring / expired / unverified licenses
	licenses, _ := s.ListLicenses(ctx, u, "")
	for _, l := range licenses {
		if l.Status == "expired" || (l.Status == "verified" && l.ValidTo < today) {
			alerts = append(alerts, model.LicenseAlert{
				ID:              "alt_exp_" + l.ID,
				Severity:        "high",
				Kind:            "expired",
				Title:           fmt.Sprintf("许可 %s 已过期", l.Code),
				Detail:          fmt.Sprintf("%s（权利方：%s）已于 %s 到期，关联 %d 个素材版本已自动阻断外发。", l.Title, l.Holder, l.ValidTo, l.LinkedAssetCount),
				EntityKind:      "license",
				EntityID:        l.ID,
				EntityCode:      l.Code,
				ExpiresAt:       l.ValidTo,
				RenewalOwner:    l.RenewalOwnerName,
				RecommendedHint: "请续签并上传新许可证原件后走独立版权复核",
			})
		} else if l.Status == "verified" && l.ValidTo <= warnCutoff {
			daysLeft := 0
			if t, err := time.Parse("2006-01-02", l.ValidTo); err == nil {
				daysLeft = int(t.Sub(s.Now()).Hours() / 24)
			}
			alerts = append(alerts, model.LicenseAlert{
				ID:              "alt_soon_" + l.ID,
				Severity:        "medium",
				Kind:            "expiring_soon",
				Title:           fmt.Sprintf("许可 %s 即将到期（剩 %d 天）", l.Code, max(0, daysLeft)),
				Detail:          fmt.Sprintf("%s 将于 %s 到期，关联 %d 个素材版本，续期责任人：%s。", l.Title, l.ValidTo, l.LinkedAssetCount, l.RenewalOwnerName),
				EntityKind:      "license",
				EntityID:        l.ID,
				EntityCode:      l.Code,
				ExpiresAt:       l.ValidTo,
				RenewalOwner:    l.RenewalOwnerName,
				RecommendedHint: "提前联系权利方续期，避免活动外链到期自动阻断",
			})
		} else if l.Status == "unverified" {
			alerts = append(alerts, model.LicenseAlert{
				ID:              "alt_unv_" + l.ID,
				Severity:        "medium",
				Kind:            "unverified",
				Title:           fmt.Sprintf("许可 %s 待版权复核", l.Code),
				Detail:          fmt.Sprintf("%s 尚未通过独立法务/版权复核，未知授权默认禁止外发。", l.Title),
				EntityKind:      "license",
				EntityID:        l.ID,
				EntityCode:      l.Code,
				RenewalOwner:    l.RenewalOwnerName,
				RecommendedHint: "由非创建人的版权复核人核对原件后点击复核通过",
			})
		}
		if l.SeatLimit > 0 && l.SeatsUsed >= l.SeatLimit {
			alerts = append(alerts, model.LicenseAlert{
				ID:              "alt_seat_" + l.ID,
				Severity:        "high",
				Kind:            "font_seats_low",
				Title:           fmt.Sprintf("字体许可 %s 内部席位已满（%d/%d）", l.Code, l.SeatsUsed, l.SeatLimit),
				Detail:          fmt.Sprintf("%s 已无剩余内部具名席位，新设计师下载将被自动拒绝。", l.Title),
				EntityKind:      "license",
				EntityID:        l.ID,
				EntityCode:      l.Code,
				RenewalOwner:    l.RenewalOwnerName,
				RecommendedHint: "增购字体席位或回收离职人员已占席位",
			})
		}
	}

	// 2. Active assets missing any license
	rows, _ := s.db.QueryContext(ctx, `
		SELECT a.id, a.code, a.title
		FROM assets a
		WHERE a.workspace_id = ? AND a.domain_id = ? AND a.current_version_id != ''
		  AND NOT EXISTS (SELECT 1 FROM asset_licenses al WHERE al.asset_version_id = a.current_version_id)
	`, ws, dom)
	if rows != nil {
		for rows.Next() {
			var aid, code, title string
			if err := rows.Scan(&aid, &code, &title); err == nil {
				alerts = append(alerts, model.LicenseAlert{
					ID:              "alt_nolic_" + aid,
					Severity:        "high",
					Kind:            "unverified",
					Title:           fmt.Sprintf("素材 %s 缺失版权许可", code),
					Detail:          fmt.Sprintf("「%s」未关联任何已复核许可，已禁止对外分发。", title),
					EntityKind:      "asset",
					EntityID:        aid,
					EntityCode:      code,
					RecommendedHint: "请在素材详情中关联已复核许可证",
				})
			}
		}
		rows.Close()
	}

	// 3. Withdrawn or superseded versions referenced by active shares
	srows, _ := s.db.QueryContext(ctx, `
		SELECT sg.id, sg.title, a.code, av.version_no, av.status
		FROM share_grants sg
		JOIN collection_items ci ON ci.collection_id = sg.collection_id
		JOIN asset_versions av ON av.id = ci.asset_version_id
		JOIN assets a ON a.id = av.asset_id
		WHERE sg.workspace_id = ? AND sg.domain_id = ? AND sg.revoked_at = '' AND av.status IN ('withdrawn','superseded')
	`, ws, dom)
	if srows != nil {
		for srows.Next() {
			var sgID, sgTitle, aCode, vStatus string
			var vno int
			if err := srows.Scan(&sgID, &sgTitle, &aCode, &vno, &vStatus); err == nil {
				sev := "medium"
				if vStatus == "withdrawn" {
					sev = "high"
				}
				alerts = append(alerts, model.LicenseAlert{
					ID:              "alt_shr_" + sgID + "_" + aCode,
					Severity:        sev,
					Kind:            "withdrawn_in_share",
					Title:           fmt.Sprintf("外链「%s」引用了%s版本 %s v%d", sgTitle, map[string]string{"withdrawn": "已撤回", "superseded": "旧"}[vStatus], aCode, vno),
					Detail:          "外链不会静默替换版本；已撤回版本将直接拒绝下载，请由管理员更新精选集或重新发布替代版外链。",
					EntityKind:      "share_grant",
					EntityID:        sgID,
					EntityCode:      aCode,
					RecommendedHint: "检查替代版本并发布新的活动分发包",
				})
			}
		}
		srows.Close()
	}

	// 4. Failed renditions
	frows, _ := s.db.QueryContext(ctx, `
		SELECT r.id, a.code, r.error_message
		FROM renditions r
		JOIN asset_versions av ON av.id = r.asset_version_id
		JOIN assets a ON a.id = av.asset_id
		WHERE r.workspace_id = ? AND r.domain_id = ? AND r.status = 'failed'
		LIMIT 10
	`, ws, dom)
	if frows != nil {
		for frows.Next() {
			var rid, code, errMsg string
			if err := frows.Scan(&rid, &code, &errMsg); err == nil {
				alerts = append(alerts, model.LicenseAlert{
					ID:              "alt_rnd_" + rid,
					Severity:        "low",
					Kind:            "rendition_failed",
					Title:           fmt.Sprintf("素材 %s 衍生渲染失败", code),
					Detail:          errMsg,
					EntityKind:      "rendition",
					EntityID:        rid,
					EntityCode:      code,
					RecommendedHint: "核查原图格式或像素预算后重试",
				})
			}
		}
		frows.Close()
	}

	sevRank := map[string]int{"high": 0, "medium": 1, "low": 2}
	slices.SortFunc(alerts, func(a, b model.LicenseAlert) int {
		if sevRank[a.Severity] != sevRank[b.Severity] {
			return sevRank[a.Severity] - sevRank[b.Severity]
		}
		return strings.Compare(a.ID, b.ID)
	})
	return alerts, nil
}
