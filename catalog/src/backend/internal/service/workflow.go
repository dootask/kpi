package service

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/dootask/catalog/internal/model"
)

// ---------- Channel Rules ----------

func (s *Service) ListChannelRules(u *model.User) ([]model.ChannelRuleVersion, error) {
	ws, dom := wsDom(u)
	return s.listChannelRulesInternal(ws, dom, false)
}

func (s *Service) listPublishedChannelRulesInternal(ws, dom string) ([]model.ChannelRuleVersion, error) {
	return s.listChannelRulesInternal(ws, dom, true)
}

func (s *Service) listChannelRulesInternal(ws, dom string, publishedOnly bool) ([]model.ChannelRuleVersion, error) {
	q := `SELECT id, workspace_id, domain_id, channel_code, channel_name, version_no, schema_json, status, published_by, published_at, row_version, created_at, updated_at
	      FROM channel_rule_versions WHERE workspace_id = ? AND domain_id = ?`
	if publishedOnly {
		q += ` AND status = 'published'`
	}
	q += ` ORDER BY channel_code ASC, version_no DESC`
	rows, err := s.db.Query(q, ws, dom)
	if err != nil {
		return nil, err
	}
	out := []model.ChannelRuleVersion{}
	for rows.Next() {
		var rv model.ChannelRuleVersion
		var sj string
		if err := rows.Scan(&rv.ID, &rv.WorkspaceID, &rv.DomainID, &rv.ChannelCode, &rv.ChannelName, &rv.VersionNo, &sj, &rv.Status, &rv.PublishedBy, &rv.PublishedAt, &rv.RowVersion, &rv.CreatedAt, &rv.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		_ = json.Unmarshal([]byte(sj), &rv.Schema)
		out = append(out, rv)
	}
	rows.Close()
	for i := range out {
		out[i].Mappings = s.loadChannelMappingsInternal(out[i].ID)
	}
	return out, nil
}

func (s *Service) loadChannelMappingsInternal(ruleVersionID string) []model.ChannelMapping {
	rows, err := s.db.Query(
		`SELECT id, rule_version_id, source_field, target_field, transform_rule, sort_order
		 FROM channel_mappings WHERE rule_version_id = ? ORDER BY sort_order ASC`,
		ruleVersionID,
	)
	if err != nil {
		return []model.ChannelMapping{}
	}
	defer rows.Close()
	out := []model.ChannelMapping{}
	for rows.Next() {
		var m model.ChannelMapping
		if err := rows.Scan(&m.ID, &m.RuleVersionID, &m.SourceField, &m.TargetField, &m.TransformRule, &m.SortOrder); err == nil {
			out = append(out, m)
		}
	}
	return out
}

func (s *Service) getChannelRuleByIDOrCode(ws, dom, ruleVersionID, channelCode string) (*model.ChannelRuleVersion, error) {
	var q string
	var args []any
	if strings.TrimSpace(ruleVersionID) != "" {
		q = `SELECT id, workspace_id, domain_id, channel_code, channel_name, version_no, schema_json, status, published_by, published_at, row_version, created_at, updated_at
		     FROM channel_rule_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?`
		args = []any{ruleVersionID, ws, dom}
	} else {
		q = `SELECT id, workspace_id, domain_id, channel_code, channel_name, version_no, schema_json, status, published_by, published_at, row_version, created_at, updated_at
		     FROM channel_rule_versions WHERE workspace_id = ? AND domain_id = ? AND channel_code = ? AND status = 'published'
		     ORDER BY version_no DESC LIMIT 1`
		args = []any{ws, dom, channelCode}
	}
	var rv model.ChannelRuleVersion
	var sj string
	err := s.db.QueryRow(q, args...).Scan(&rv.ID, &rv.WorkspaceID, &rv.DomainID, &rv.ChannelCode, &rv.ChannelName, &rv.VersionNo, &sj, &rv.Status, &rv.PublishedBy, &rv.PublishedAt, &rv.RowVersion, &rv.CreatedAt, &rv.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "channel_rule_not_found", "Channel rule version not found")
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(sj), &rv.Schema)
	rv.Mappings = s.loadChannelMappingsInternal(rv.ID)
	return &rv, nil
}

type CreateChannelRuleInput struct {
	ChannelCode string                  `json:"channel_code"`
	ChannelName string                  `json:"channel_name"`
	Schema      model.ChannelRuleSchema `json:"schema"`
	Mappings    []struct {
		SourceField   string `json:"source_field"`
		TargetField   string `json:"target_field"`
		TransformRule string `json:"transform_rule"`
	} `json:"mappings"`
}

func (s *Service) CreateChannelRuleDraft(u *model.User, in CreateChannelRuleInput, reqID string) (*model.ChannelRuleVersion, error) {
	if !u.HasRole("editor") && !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Editor or admin role required")
	}
	ws, dom := wsDom(u)
	code := strings.TrimSpace(in.ChannelCode)
	name := strings.TrimSpace(in.ChannelName)
	if code == "" || name == "" {
		return nil, NewError(http.StatusBadRequest, "invalid_request", "channel_code and channel_name are required")
	}
	var maxVer int
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(version_no), 0) FROM channel_rule_versions WHERE workspace_id = ? AND domain_id = ? AND channel_code = ?`, ws, dom, code).Scan(&maxVer)

	schemaBytes, _ := json.Marshal(in.Schema)
	now := nowUTC()
	rv := &model.ChannelRuleVersion{
		ID:          newID("crv"),
		WorkspaceID: ws,
		DomainID:    dom,
		ChannelCode: code,
		ChannelName: name,
		VersionNo:   maxVer + 1,
		Schema:      in.Schema,
		Status:      "draft",
		RowVersion:  1,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO channel_rule_versions(id, workspace_id, domain_id, channel_code, channel_name, version_no, schema_json, status, published_by, published_at, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		rv.ID, ws, dom, rv.ChannelCode, rv.ChannelName, rv.VersionNo, string(schemaBytes), rv.Status, 0, "", 1, now, now,
	)
	if err != nil {
		return nil, err
	}
	allowedTransforms := []string{"none", "trim", "upper", "lower", "prefix_zero_text", "strip_html", "truncate_80", "decimal_2"}
	for idx, mp := range in.Mappings {
		tr := strings.TrimSpace(mp.TransformRule)
		if tr == "" {
			tr = "none"
		}
		if !slices.Contains(allowedTransforms, tr) {
			return nil, NewError(http.StatusBadRequest, "invalid_transform", "Unsupported transform_rule: "+tr)
		}
		mID := newID("cmp")
		if _, err := tx.Exec(
			`INSERT INTO channel_mappings(id, workspace_id, domain_id, rule_version_id, source_field, target_field, transform_rule, sort_order, created_at)
			 VALUES(?,?,?,?,?,?,?,?,?)`,
			mID, ws, dom, rv.ID, strings.TrimSpace(mp.SourceField), strings.TrimSpace(mp.TargetField), tr, idx+1, now,
		); err != nil {
			return nil, err
		}
	}
	s.recordAudit(tx, ws, dom, "channel_rule", rv.ID, "create_draft", u, nil, rv, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	rv.Mappings = s.loadChannelMappingsInternal(rv.ID)
	return rv, nil
}

func (s *Service) PublishChannelRule(u *model.User, ruleID string, reqID string) (*model.ChannelRuleVersion, error) {
	if u.IsAI || !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Admin role required to publish channel rules")
	}
	ws, dom := wsDom(u)
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var chCode, status string
	if err := tx.QueryRow(`SELECT channel_code, status FROM channel_rule_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?`, ruleID, ws, dom).Scan(&chCode, &status); err != nil {
		return nil, NewError(http.StatusNotFound, "not_found", "Channel rule not found")
	}
	if status != "draft" {
		return nil, NewError(http.StatusConflict, "invalid_state", "Only draft channel rules can be published")
	}
	now := nowUTC()
	_, _ = tx.Exec(`UPDATE channel_rule_versions SET status = 'superseded', updated_at = ? WHERE workspace_id = ? AND domain_id = ? AND channel_code = ? AND status = 'published'`, now, ws, dom, chCode)
	_, err = tx.Exec(`UPDATE channel_rule_versions SET status = 'published', published_by = ?, published_at = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?`, u.ID, now, now, ruleID)
	if err != nil {
		return nil, err
	}
	s.recordAudit(tx, ws, dom, "channel_rule", ruleID, "publish", u, map[string]any{"status": status}, map[string]any{"status": "published"}, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.getChannelRuleByIDOrCode(ws, dom, ruleID, "")
}

// ---------- Validation & Exact Completeness Engine ----------

type ValidateProductInput struct {
	ChannelCode   string   `json:"channel_code"`
	RuleVersionID string   `json:"rule_version_id"`
	RevisionID    string   `json:"revision_id"`
	SKUFilter     []string `json:"sku_filter"`
}

func (s *Service) ValidateProduct(u *model.User, productID string, in ValidateProductInput) (*model.ValidationResult, error) {
	ws, dom := wsDom(u)
	var exists int
	if err := s.db.QueryRow(`SELECT COUNT(1) FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`, productID, ws, dom).Scan(&exists); err != nil || exists == 0 {
		return nil, NewError(http.StatusNotFound, "not_found", "Product not found")
	}
	rv, err := s.getChannelRuleByIDOrCode(ws, dom, in.RuleVersionID, in.ChannelCode)
	if err != nil {
		return nil, err
	}
	vr, err := s.evaluateValidationInternal(ws, dom, productID, in.RevisionID, rv, in.SKUFilter)
	if err != nil {
		return nil, err
	}
	// Persist validation audit snapshot
	resBytes, _ := json.Marshal(vr.Issues)
	_, _ = s.db.Exec(
		`INSERT INTO validations(id, workspace_id, domain_id, product_id, revision_id, rule_version_id, result_json, completeness_scaled, satisfied_count, total_count, blocking_count, created_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
		vr.ID, ws, dom, productID, vr.RevisionID, rv.ID, string(resBytes), vr.CompletenessScaled, vr.SatisfiedCount, vr.TotalCount, vr.BlockingCount, vr.CreatedAt,
	)
	return vr, nil
}

// evaluateValidationInternal computes exact numerator/denominator completeness and hard blocking issues.
// Critical invariant (CA-02): Fallback values NEVER count toward target locale completeness!
// Critical invariant (CA-04): Expired/revoked media licenses produce a blocking issue pinpointing the media/asset!
func (s *Service) evaluateValidationInternal(ws, dom, productID, revisionID string, rv *model.ChannelRuleVersion, skuFilter []string) (*model.ValidationResult, error) {
	var prodTitle, prodCode, prodStyle, prodStatus string
	var skus []model.SKU
	var locales []model.ProductLocale
	var media []model.ProductMedia
	skuValsBySKU := map[string][]model.AttributeValue{}

	if strings.TrimSpace(revisionID) != "" {
		// Validate against frozen revision snapshot
		var contentJSON, mediaJSON string
		err := s.db.QueryRow(
			`SELECT content_json, media_manifest_json FROM product_revisions WHERE id = ? AND product_id = ? AND workspace_id = ? AND domain_id = ?`,
			revisionID, productID, ws, dom,
		).Scan(&contentJSON, &mediaJSON)
		if err != nil {
			return nil, NewError(http.StatusNotFound, "revision_not_found", "Revision not found")
		}
		var snap struct {
			Product model.Product         `json:"product"`
			SKUs    []model.SKU           `json:"skus"`
			Locales []model.ProductLocale `json:"locales"`
		}
		_ = json.Unmarshal([]byte(contentJSON), &snap)
		prodTitle = snap.Product.Title
		prodCode = snap.Product.Code
		prodStyle = snap.Product.StyleCode
		prodStatus = snap.Product.Status
		skus = snap.SKUs
		for _, sk := range skus {
			skuValsBySKU[sk.ID] = sk.Values
		}
		locales = snap.Locales

		var manifest []model.MediaManifestItem
		_ = json.Unmarshal([]byte(mediaJSON), &manifest)
		// IMPORTANT (CA-04): Re-check current live license status in product_media if still present, so revoked/expired licenses block re-distribution!
		liveMedia, _ := s.loadProductMediaInternal(ws, dom, productID)
		liveByID := map[string]model.ProductMedia{}
		for _, lm := range liveMedia {
			liveByID[lm.ID] = lm
		}
		for _, mi := range manifest {
			pm := model.ProductMedia{
				ID:               mi.MediaID,
				ProductID:        productID,
				SKUID:            mi.SKUID,
				SKUCode:          mi.SKUCode,
				FileID:           mi.FileID,
				ExternalAssetRef: mi.ExternalAssetRef,
				AssetVersion:     mi.AssetVersion,
				Usage:            mi.Usage,
				Locale:           mi.Locale,
				Position:         mi.Position,
				AltText:          mi.AltText,
				Width:            mi.Width,
				Height:           mi.Height,
				SHA256:           mi.SHA256,
				LicenseStatus:    mi.LicenseStatus,
				LicenseExpiresAt: mi.LicenseExpiresAt,
			}
			if lm, ok := liveByID[mi.MediaID]; ok {
				pm.LicenseStatus = lm.LicenseStatus
				pm.LicenseExpiresAt = lm.LicenseExpiresAt
			}
			media = append(media, pm)
		}
	} else {
		err := s.db.QueryRow(
			`SELECT code, style_code, title, status FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
			productID, ws, dom,
		).Scan(&prodCode, &prodStyle, &prodTitle, &prodStatus)
		if err != nil {
			return nil, err
		}
		skus, _ = s.loadSKUsInternal(ws, dom, productID)
		for i := range skus {
			// Load WITHOUT fallback (previewLocale == "") so fallback NEVER inflates completeness!
			vals, _ := s.loadSKUValuesInternal(ws, dom, skus[i].ID, "")
			skus[i].Values = vals
			skuValsBySKU[skus[i].ID] = vals
		}
		locales, _ = s.loadProductLocalesInternal(ws, dom, productID, "")
		media, _ = s.loadProductMediaInternal(ws, dom, productID)
	}

	_ = prodCode
	_ = prodStyle
	_ = prodStatus

	// Filter active SKUs (and optional skuFilter for targeted re-export)
	filterSet := map[string]bool{}
	for _, code := range skuFilter {
		c := strings.TrimSpace(code)
		if c != "" {
			filterSet[c] = true
		}
	}
	activeSKUs := make([]model.SKU, 0, len(skus))
	for _, sk := range skus {
		if sk.Status != "active" {
			continue
		}
		if len(filterSet) > 0 && !filterSet[sk.SKUCode] {
			continue
		}
		activeSKUs = append(activeSKUs, sk)
	}

	localeByCode := map[string]model.ProductLocale{}
	for _, pl := range locales {
		if !pl.IsFallback {
			localeByCode[pl.Locale] = pl
		}
	}

	// Build media index by SKU ID (empty SKUID = SPU-level media)
	skuPrimaryMedia := map[string][]model.ProductMedia{}
	spuPrimaryMedia := []model.ProductMedia{}
	for _, m := range media {
		if m.Usage == "primary" {
			if m.SKUID != "" {
				skuPrimaryMedia[m.SKUID] = append(skuPrimaryMedia[m.SKUID], m)
			} else {
				spuPrimaryMedia = append(spuPrimaryMedia, m)
			}
		}
	}

	issues := []model.ValidationIssue{}
	total := 0
	satisfied := 0
	blocking := 0
	now := time.Now().UTC()

	// 1. SPU-level required checks (if schema specifies required_spu_fields)
	for _, field := range rv.Schema.RequiredSPUFields {
		total++
		ok := false
		switch field {
		case "title_zh":
			if pl, exists := localeByCode["zh-CN"]; exists && strings.TrimSpace(pl.Title) != "" {
				ok = true
			} else if strings.TrimSpace(prodTitle) != "" {
				ok = true
			}
		case "title_en":
			if pl, exists := localeByCode["en-US"]; exists && strings.TrimSpace(pl.Title) != "" {
				ok = true
			}
		case "description_zh":
			if pl, exists := localeByCode["zh-CN"]; exists && strings.TrimSpace(pl.DescriptionText) != "" {
				ok = true
			}
		case "description_en":
			if pl, exists := localeByCode["en-US"]; exists && strings.TrimSpace(pl.DescriptionText) != "" {
				ok = true
			}
		}
		if ok {
			satisfied++
		} else {
			blocking++
			issues = append(issues, model.ValidationIssue{
				Severity: "blocking",
				Code:     "missing_spu_field",
				Target:   "spu",
				Field:    field,
				Message:  fmt.Sprintf("SPU 缺少渠道必填字段: %s", field),
			})
		}
	}

	// Title length structural check (does not change denominator unless failed)
	if rv.Schema.MaxTitleLength > 0 {
		for _, loc := range rv.Schema.RequiredLocales {
			if pl, exists := localeByCode[loc]; exists && len([]rune(pl.Title)) > rv.Schema.MaxTitleLength {
				blocking++
				issues = append(issues, model.ValidationIssue{
					Severity: "blocking",
					Code:     "title_too_long",
					Target:   "locale",
					Locale:   loc,
					Field:    "title",
					Message:  fmt.Sprintf("语言 %s 标题超出渠道限制 %d 字符", loc, rv.Schema.MaxTitleLength),
				})
			}
		}
	}

	// 2. SKU-level required checks (exact applicable required items per active SKU!)
	// Note: For EXPORT_CATALOG, RequiredSKUFields = ["en_title", "en_material"] and RequirePrimaryImage = true -> 3 items * 4 SKUs = 12 total!
	for _, sk := range activeSKUs {
		vals := skuValsBySKU[sk.ID]
		findVal := func(attrCode, loc string) (any, bool) {
			for _, v := range vals {
				if v.IsFallback {
					continue // NEVER accept fallback as satisfied!
				}
				if v.AttrCode == attrCode && (loc == "" || v.Locale == loc) && valueNonEmpty(v.Value) {
					return v.Value, true
				}
			}
			return nil, false
		}

		for _, rf := range rv.Schema.RequiredSKUFields {
			total++
			ok := false
			targetLocale := ""
			switch rf {
			case "en_title", "title_en":
				targetLocale = "en-US"
				_, ok = findVal("title_en", "en-US")
				if !ok {
					_, ok = findVal("title_en", "zh-CN") // if stored under default locale with attr code title_en
				}
			case "zh_title", "title_zh":
				targetLocale = "zh-CN"
				_, ok = findVal("title_zh", "zh-CN")
				if !ok && strings.TrimSpace(prodTitle) != "" {
					ok = true
				}
			case "en_material":
				targetLocale = "en-US"
				_, ok = findVal("material", "en-US")
			case "zh_material":
				targetLocale = "zh-CN"
				_, ok = findVal("material", "zh-CN")
			case "barcode":
				if strings.TrimSpace(sk.Barcode) != "" && ValidateBarcode(sk.Barcode) == nil {
					ok = true
				}
			default:
				_, ok = findVal(rf, "")
			}

			if ok {
				satisfied++
			} else {
				blocking++
				issues = append(issues, model.ValidationIssue{
					Severity: "blocking",
					Code:     "missing_sku_field",
					Target:   "sku",
					SKUCode:  sk.SKUCode,
					Locale:   targetLocale,
					Field:    rf,
					Message:  fmt.Sprintf("SKU %s 缺少必填项 %s", sk.SKUCode, rf),
				})
			}
		}

		if rv.Schema.RequirePrimaryImage {
			total++
			primList := skuPrimaryMedia[sk.ID]
			if len(primList) == 0 {
				blocking++
				issues = append(issues, model.ValidationIssue{
					Severity: "blocking",
					Code:     "missing_primary_image",
					Target:   "media",
					SKUCode:  sk.SKUCode,
					Field:    "primary_image",
					Message:  fmt.Sprintf("SKU %s 缺少主图", sk.SKUCode),
				})
			} else {
				// Check dimensions & license on primary image
				pm := primList[0]
				imgOK := true
				if rv.Schema.MinImageWidth > 0 && pm.Width > 0 && pm.Width < rv.Schema.MinImageWidth {
					imgOK = false
					blocking++
					issues = append(issues, model.ValidationIssue{
						Severity: "blocking",
						Code:     "image_too_small",
						Target:   "media",
						SKUCode:  sk.SKUCode,
						MediaID:  pm.ID,
						Field:    "primary_image",
						Message:  fmt.Sprintf("SKU %s 主图宽度 %dpx 小于渠道要求 %dpx", sk.SKUCode, pm.Width, rv.Schema.MinImageWidth),
					})
				}
				if rv.Schema.RequireValidLicense && !isLicenseActive(pm.LicenseStatus, pm.LicenseExpiresAt, now) {
					imgOK = false
					blocking++
					issues = append(issues, model.ValidationIssue{
						Severity: "blocking",
						Code:     "media_license_invalid",
						Target:   "media",
						SKUCode:  sk.SKUCode,
						MediaID:  pm.ID,
						AssetRef: pm.ExternalAssetRef,
						Field:    "primary_image",
						Message:  fmt.Sprintf("SKU %s 主图授权已过期或已撤销 (%s)", sk.SKUCode, pm.LicenseStatus),
					})
				}
				if imgOK {
					satisfied++
				}
			}
		}

		if rv.Schema.RequireValidBarcode && strings.TrimSpace(sk.Barcode) != "" {
			if err := ValidateBarcode(sk.Barcode); err != nil {
				blocking++
				issues = append(issues, model.ValidationIssue{
					Severity: "blocking",
					Code:     "invalid_barcode",
					Target:   "sku",
					SKUCode:  sk.SKUCode,
					Field:    "barcode",
					Message:  fmt.Sprintf("SKU %s 条码校验失败: %s", sk.SKUCode, err.Error()),
				})
			}
		}
	}

	// 3. Check SPU-level media license issues (CA-04: even if SKU images exist, expired SPU primary/detail media blocks external distribution!)
	if rv.Schema.RequireValidLicense {
		for _, m := range media {
			if !isLicenseActive(m.LicenseStatus, m.LicenseExpiresAt, now) {
				alreadyReported := false
				for _, iss := range issues {
					if iss.MediaID == m.ID && iss.Code == "media_license_invalid" {
						alreadyReported = true
						break
					}
				}
				if !alreadyReported {
					blocking++
					ref := m.ExternalAssetRef
					if ref == "" {
						ref = m.FileID
					}
					issues = append(issues, model.ValidationIssue{
						Severity: "blocking",
						Code:     "media_license_invalid",
						Target:   "media",
						SKUCode:  m.SKUCode,
						MediaID:  m.ID,
						AssetRef: ref,
						Field:    "media_license",
						Message:  fmt.Sprintf("媒体素材 %s 许可状态异常 (%s)，已阻断渠道分发", ref, m.LicenseStatus),
					})
				}
			}
		}
	}

	_ = spuPrimaryMedia
	scaled := 10000
	if total > 0 {
		scaled = int(math.Round(float64(satisfied) * 10000.0 / float64(total)))
	}
	return &model.ValidationResult{
		ID:                 newID("val"),
		ProductID:          productID,
		RevisionID:         revisionID,
		RuleVersionID:      rv.ID,
		ChannelCode:        rv.ChannelCode,
		ChannelName:        rv.ChannelName,
		RuleVersionNo:      rv.VersionNo,
		SatisfiedCount:     satisfied,
		TotalCount:         total,
		CompletenessScaled: scaled,
		CompletenessPct:    float64(scaled) / 100.0,
		BlockingCount:      blocking,
		Pass:               blocking == 0,
		Issues:             issues,
		CreatedAt:          nowUTC(),
	}, nil
}

func (s *Service) ListGaps(u *model.User, channelCode string) ([]model.GapItem, error) {
	ws, dom := wsDom(u)
	products, err := s.ListProducts(u, ProductListFilter{Status: "active", Limit: 100})
	if err != nil {
		return nil, err
	}
	rules, err := s.listPublishedChannelRulesInternal(ws, dom)
	if err != nil {
		return nil, err
	}
	out := []model.GapItem{}
	for _, p := range products {
		for _, rv := range rules {
			if channelCode != "" && channelCode != "all" && rv.ChannelCode != channelCode {
				continue
			}
			vr, err := s.evaluateValidationInternal(ws, dom, p.ID, "", &rv, nil)
			if err != nil || vr == nil {
				continue
			}
			if vr.BlockingCount > 0 || vr.CompletenessScaled < 10000 {
				out = append(out, model.GapItem{
					ProductID:          p.ID,
					ProductCode:        p.Code,
					StyleCode:          p.StyleCode,
					ProductTitle:       p.Title,
					OwnerName:          p.OwnerName,
					ChannelCode:        rv.ChannelCode,
					ChannelName:        rv.ChannelName,
					SatisfiedCount:     vr.SatisfiedCount,
					TotalCount:         vr.TotalCount,
					CompletenessScaled: vr.CompletenessScaled,
					CompletenessPct:    vr.CompletenessPct,
					BlockingCount:      vr.BlockingCount,
					Issues:             vr.Issues,
				})
			}
		}
	}
	return out, nil
}

// ---------- Revisions (Submit -> Independent Review -> Freeze & Publish) ----------

func (s *Service) ListProductRevisions(u *model.User, productID string) ([]model.ProductRevision, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT id, product_id, revision_no, content_json, media_manifest_json, status, author_id, author_name, reviewer_id, reviewer_name, review_note, submitted_at, reviewed_at, published_at, row_version, created_at, updated_at
		 FROM product_revisions WHERE workspace_id = ? AND domain_id = ? AND product_id = ? ORDER BY revision_no DESC`,
		ws, dom, productID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.ProductRevision{}
	for rows.Next() {
		var r model.ProductRevision
		var cj, mj string
		if err := rows.Scan(&r.ID, &r.ProductID, &r.RevisionNo, &cj, &mj, &r.Status, &r.AuthorID, &r.AuthorName, &r.ReviewerID, &r.ReviewerName, &r.ReviewNote, &r.SubmittedAt, &r.ReviewedAt, &r.PublishedAt, &r.RowVersion, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(cj), &r.Content)
		_ = json.Unmarshal([]byte(mj), &r.MediaManifest)
		if r.MediaManifest == nil {
			r.MediaManifest = []model.MediaManifestItem{}
		}
		// Hide internal fields from AI or viewers
		if u == nil || u.IsAI || !u.CanViewUnpublished() {
			if pMap, ok := r.Content["product"].(map[string]any); ok {
				delete(pMap, "internal_cost_cents")
				delete(pMap, "procurement_note")
			}
		}
		r.AllowedActions = s.computeRevisionAllowedActions(u, &r)
		out = append(out, r)
	}
	return out, nil
}

func (s *Service) computeRevisionAllowedActions(u *model.User, r *model.ProductRevision) []string {
	actions := []string{"view"}
	if u == nil || u.IsAI {
		return actions
	}
	if r.Status == "in_review" && (u.HasRole("reviewer") || u.HasRole("admin")) && u.ID != r.AuthorID {
		actions = append(actions, "approve", "return")
	}
	if r.Status == "approved" && (u.HasRole("reviewer") || u.HasRole("admin") || u.HasRole("editor")) {
		actions = append(actions, "publish")
	}
	if r.Status == "published" && (u.HasRole("exporter") || u.HasRole("admin")) {
		actions = append(actions, "export", "share")
	}
	return actions
}

func (s *Service) buildSnapshot(ws, dom, productID string) (string, string, error) {
	var p model.Product
	var axesJSON string
	err := s.db.QueryRow(
		`SELECT p.id, p.workspace_id, p.domain_id, p.code, p.style_code, p.title, p.brand, p.category_id,
		        COALESCE(c.name,''), COALESCE(c.name_en,''), p.owner_id, p.owner_name, p.status,
		        p.spec_axes_json, p.row_version, p.created_by, p.created_at, p.updated_at
		 FROM products p LEFT JOIN categories c ON c.id = p.category_id
		 WHERE p.id = ? AND p.workspace_id = ? AND p.domain_id = ?`,
		productID, ws, dom,
	).Scan(&p.ID, &p.WorkspaceID, &p.DomainID, &p.Code, &p.StyleCode, &p.Title, &p.Brand, &p.CategoryID,
		&p.CategoryName, &p.CategoryNameEN, &p.OwnerID, &p.OwnerName, &p.Status, &axesJSON, &p.RowVersion, &p.CreatedBy, &p.CreatedAt, &p.UpdatedAt)
	if err != nil {
		return "", "", err
	}
	_ = json.Unmarshal([]byte(axesJSON), &p.SpecAxes)
	skus, _ := s.loadSKUsInternal(ws, dom, productID)
	skuCodeMap := map[string]string{}
	for i := range skus {
		skuCodeMap[skus[i].ID] = skus[i].SKUCode
		vals, _ := s.loadSKUValuesInternal(ws, dom, skus[i].ID, "")
		skus[i].Values = vals
	}
	values, _ := s.loadProductValuesInternal(ws, dom, productID, "")
	locales, _ := s.loadProductLocalesInternal(ws, dom, productID, "")
	media, _ := s.loadProductMediaInternal(ws, dom, productID)

	manifest := make([]model.MediaManifestItem, 0, len(media))
	for _, m := range media {
		manifest = append(manifest, model.MediaManifestItem{
			MediaID:          m.ID,
			SKUID:            m.SKUID,
			SKUCode:          skuCodeMap[m.SKUID],
			FileID:           m.FileID,
			ExternalAssetRef: m.ExternalAssetRef,
			AssetVersion:     m.AssetVersion,
			Usage:            m.Usage,
			Locale:           m.Locale,
			Position:         m.Position,
			AltText:          m.AltText,
			Width:            m.Width,
			Height:           m.Height,
			SHA256:           m.SHA256,
			LicenseStatus:    m.LicenseStatus,
			LicenseExpiresAt: m.LicenseExpiresAt,
		})
	}
	snap := map[string]any{
		"product": p,
		"skus":    skus,
		"values":  values,
		"locales": locales,
	}
	cb, _ := json.Marshal(snap)
	mb, _ := json.Marshal(manifest)
	return string(cb), string(mb), nil
}

func (s *Service) SubmitProductRevision(u *model.User, productID, note, reqID string) (*model.ProductRevision, error) {
	if u.IsAI || (!u.HasRole("editor") && !u.HasRole("admin")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Human editor role required to submit product revisions")
	}
	ws, dom := wsDom(u)
	var title, code, status string
	if err := s.db.QueryRow(`SELECT title, code, status FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`, productID, ws, dom).Scan(&title, &code, &status); err != nil {
		return nil, NewError(http.StatusNotFound, "not_found", "Product not found")
	}
	if status == "archived" {
		return nil, NewError(http.StatusConflict, "product_archived", "Archived product cannot be submitted")
	}
	if strings.TrimSpace(title) == "" || strings.TrimSpace(code) == "" {
		return nil, NewError(http.StatusUnprocessableEntity, "basic_required_missing", "Product code and title are required before submission")
	}
	var activeSKUCount int
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM skus WHERE product_id = ? AND status = 'active'`, productID).Scan(&activeSKUCount)
	if activeSKUCount == 0 {
		return nil, NewError(http.StatusUnprocessableEntity, "no_active_skus", "At least one active SKU is required before submission")
	}

	contentJSON, manifestJSON, err := s.buildSnapshot(ws, dom, productID)
	if err != nil {
		return nil, err
	}
	var maxRev int
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(revision_no), 0) FROM product_revisions WHERE product_id = ?`, productID).Scan(&maxRev)

	now := nowUTC()
	revID := newID("rev")
	_, err = s.db.Exec(
		`INSERT INTO product_revisions(id, workspace_id, domain_id, product_id, revision_no, content_json, media_manifest_json, status, author_id, author_name, reviewer_id, reviewer_name, review_note, submitted_at, reviewed_at, published_at, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		revID, ws, dom, productID, maxRev+1, contentJSON, manifestJSON, "in_review", u.ID, u.Nickname, 0, "", strings.TrimSpace(note), now, "", "", 1, now, now,
	)
	if err != nil {
		return nil, err
	}
	s.recordAudit(s.db, ws, dom, "product_revision", revID, "submit", u, nil, map[string]any{"revision_no": maxRev + 1, "status": "in_review"}, note, "ui", reqID)
	return s.getRevisionByID(u, revID)
}

type ReviewRevisionInput struct {
	Decision        string `json:"decision"` // "approve" | "return"
	Note            string `json:"note"`
	ExpectedVersion int    `json:"expected_version"`
}

func (s *Service) ReviewProductRevision(u *model.User, revID string, in ReviewRevisionInput, reqID string) (*model.ProductRevision, error) {
	if u.IsAI || (!u.HasRole("reviewer") && !u.HasRole("admin")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Human reviewer role required")
	}
	ws, dom := wsDom(u)
	decision := strings.TrimSpace(in.Decision)
	if decision != "approve" && decision != "return" {
		return nil, NewError(http.StatusBadRequest, "invalid_decision", "decision must be 'approve' or 'return'")
	}

	var status string
	var authorID int64
	var rowVer int
	err := s.db.QueryRow(
		`SELECT status, author_id, row_version FROM product_revisions WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		revID, ws, dom,
	).Scan(&status, &authorID, &rowVer)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "not_found", "Revision not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "in_review" {
		return nil, NewError(http.StatusConflict, "invalid_state", fmt.Sprintf("Revision is %s, expected in_review", status))
	}
	// CA-03: Strict separation of duties — author cannot review their own revision!
	if authorID == u.ID {
		return nil, NewError(http.StatusForbidden, "self_review_forbidden", "Author cannot review or approve their own submission; an independent reviewer is required")
	}
	if in.ExpectedVersion > 0 && rowVer != in.ExpectedVersion {
		return nil, NewError(http.StatusConflict, "version_conflict", "Revision version conflict")
	}

	nextStatus := "approved"
	if decision == "return" {
		nextStatus = "returned"
	}
	now := nowUTC()
	res, err := s.db.Exec(
		`UPDATE product_revisions SET status=?, reviewer_id=?, reviewer_name=?, review_note=?, reviewed_at=?, row_version=row_version+1, updated_at=?
		 WHERE id=? AND row_version=?`,
		nextStatus, u.ID, u.Nickname, strings.TrimSpace(in.Note), now, now, revID, rowVer,
	)
	if err != nil {
		return nil, err
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		return nil, NewError(http.StatusConflict, "version_conflict", "Concurrent review update")
	}
	s.recordAudit(s.db, ws, dom, "product_revision", revID, "review_"+decision, u, map[string]any{"status": status}, map[string]any{"status": nextStatus}, in.Note, "ui", reqID)
	return s.getRevisionByID(u, revID)
}

func (s *Service) PublishProductRevision(u *model.User, revID string, expectedVersion int, reqID string) (*model.ProductRevision, error) {
	if u.IsAI || (!u.HasRole("reviewer") && !u.HasRole("admin") && !u.HasRole("editor")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Human authorization required to publish revisions")
	}
	ws, dom := wsDom(u)
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var prodID, status string
	var revNo, rowVer int
	var authorID, reviewerID int64
	err = tx.QueryRow(
		`SELECT product_id, revision_no, status, author_id, reviewer_id, row_version FROM product_revisions WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		revID, ws, dom,
	).Scan(&prodID, &revNo, &status, &authorID, &reviewerID, &rowVer)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "not_found", "Revision not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "approved" {
		return nil, NewError(http.StatusConflict, "invalid_state", "Only approved revisions can be published")
	}
	if reviewerID == 0 || reviewerID == authorID {
		return nil, NewError(http.StatusForbidden, "independent_review_required", "Publishing requires independent review approval")
	}
	if expectedVersion > 0 && rowVer != expectedVersion {
		return nil, NewError(http.StatusConflict, "version_conflict", "Revision version conflict")
	}

	now := nowUTC()
	// Supersede prior published revision(s) without mutating their frozen content
	_, _ = tx.Exec(`UPDATE product_revisions SET status = 'superseded', updated_at = ? WHERE product_id = ? AND status = 'published'`, now, prodID)
	res, err := tx.Exec(
		`UPDATE product_revisions SET status = 'published', published_at = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?`,
		now, now, revID, rowVer,
	)
	if err != nil {
		return nil, err
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		return nil, NewError(http.StatusConflict, "version_conflict", "Concurrent publish conflict")
	}
	_, err = tx.Exec(`UPDATE products SET current_revision_id = ?, current_revision_no = ?, updated_at = ? WHERE id = ?`, revID, revNo, now, prodID)
	if err != nil {
		return nil, err
	}
	s.recordAudit(tx, ws, dom, "product_revision", revID, "publish", u, map[string]any{"status": status}, map[string]any{"status": "published", "revision_no": revNo}, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.getRevisionByID(u, revID)
}

func (s *Service) getRevisionByID(u *model.User, revID string) (*model.ProductRevision, error) {
	ws, dom := wsDom(u)
	var r model.ProductRevision
	var cj, mj string
	err := s.db.QueryRow(
		`SELECT id, product_id, revision_no, content_json, media_manifest_json, status, author_id, author_name, reviewer_id, reviewer_name, review_note, submitted_at, reviewed_at, published_at, row_version, created_at, updated_at
		 FROM product_revisions WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		revID, ws, dom,
	).Scan(&r.ID, &r.ProductID, &r.RevisionNo, &cj, &mj, &r.Status, &r.AuthorID, &r.AuthorName, &r.ReviewerID, &r.ReviewerName, &r.ReviewNote, &r.SubmittedAt, &r.ReviewedAt, &r.PublishedAt, &r.RowVersion, &r.CreatedAt, &r.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "not_found", "Revision not found")
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(cj), &r.Content)
	_ = json.Unmarshal([]byte(mj), &r.MediaManifest)
	if r.MediaManifest == nil {
		r.MediaManifest = []model.MediaManifestItem{}
	}
	r.AllowedActions = s.computeRevisionAllowedActions(u, &r)
	return &r, nil
}
