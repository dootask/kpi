package service

import (
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/catalog/internal/model"
)

type searchCandidate struct {
	rank      int
	entityOrd int // 0=product, 1=sku, 2=category
	updatedAt string
	entry     model.UnifiedSearchEntry
}

func escapeLikePattern(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `%`, `\%`)
	s = strings.ReplaceAll(s, `_`, `\_`)
	return "%" + s + "%"
}

func formatActivityTimestamp(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02 15:04:05"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC().Format("2006-01-02 15:04:05")
		}
	}
	return s
}

func cleanPlainSnippet(raw string, maxRunes int) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if strings.ContainsAny(s, "<>") {
		_, s = SanitizeHTML(s)
	}
	s = strings.Join(strings.Fields(s), " ")
	if maxRunes > 0 {
		r := []rune(s)
		if len(r) > maxRunes {
			return strings.TrimSpace(string(r[:maxRunes-1])) + "…"
		}
	}
	return s
}

func matchRank(termLower string, fields ...string) int {
	best := 3
	for _, f := range fields {
		v := strings.ToLower(strings.TrimSpace(f))
		if v == "" {
			continue
		}
		if v == termLower {
			return 0
		}
		if strings.HasPrefix(v, termLower) && best > 1 {
			best = 1
		} else if strings.Contains(v, termLower) && best > 2 {
			best = 2
		}
	}
	return best
}

func appendTagCapped(tags []model.UnifiedSearchTag, name, tone string) []model.UnifiedSearchTag {
	if len(tags) >= 3 {
		return tags
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return tags
	}
	switch tone {
	case "success", "danger", "warning", "info", "muted":
	default:
		tone = "muted"
	}
	return append(tags, model.UnifiedSearchTag{Name: name, Tone: tone})
}

func (s *Service) UnifiedSearch(u *model.User, term string, limit, offset int, isEN bool) (*model.UnifiedSearchResponse, error) {
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	resp := &model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	term = strings.TrimSpace(term)
	if term == "" || u == nil {
		return resp, nil
	}

	ws, dom := wsDom(u)
	canViewUnpublished := u.CanViewUnpublished()
	likePat := escapeLikePattern(term)
	termLower := strings.ToLower(term)

	candidates := make([]searchCandidate, 0, 32)

	// 1. Search Products (SPU)
	prodCands, err := s.searchProductsForUnified(ws, dom, canViewUnpublished, likePat, termLower, isEN)
	if err != nil {
		return nil, err
	}
	candidates = append(candidates, prodCands...)

	// 2. Search SKUs (variants)
	skuCands, err := s.searchSKUsForUnified(ws, dom, canViewUnpublished, likePat, termLower, isEN)
	if err != nil {
		return nil, err
	}
	candidates = append(candidates, skuCands...)

	// 3. Search Categories (collections / taxonomy)
	catCands, err := s.searchCategoriesForUnified(ws, dom, canViewUnpublished, likePat, termLower, isEN)
	if err != nil {
		return nil, err
	}
	candidates = append(candidates, catCands...)

	// Deterministic sort: match quality -> entity priority -> updated_at DESC -> id ASC
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].rank != candidates[j].rank {
			return candidates[i].rank < candidates[j].rank
		}
		if candidates[i].entityOrd != candidates[j].entityOrd {
			return candidates[i].entityOrd < candidates[j].entityOrd
		}
		if candidates[i].updatedAt != candidates[j].updatedAt {
			return candidates[i].updatedAt > candidates[j].updatedAt
		}
		return candidates[i].entry.ID < candidates[j].entry.ID
	})

	if offset >= len(candidates) {
		return resp, nil
	}
	end := offset + limit
	if end < len(candidates) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(candidates)
	}

	resp.Entries = make([]model.UnifiedSearchEntry, 0, end-offset)
	for _, c := range candidates[offset:end] {
		resp.Entries = append(resp.Entries, c.entry)
	}
	return resp, nil
}

func (s *Service) searchProductsForUnified(ws, dom string, canViewUnpublished bool, likePat, termLower string, isEN bool) ([]searchCandidate, error) {
	visClause := ""
	if !canViewUnpublished {
		visClause = " AND p.current_revision_id != ''"
	}
	query := fmt.Sprintf(
		`SELECT p.id, p.code, p.style_code, p.title, p.brand, p.category_id,
		        COALESCE(c.name, ''), COALESCE(c.name_en, ''),
		        p.status, p.current_revision_no, p.spec_axes_json, p.updated_at,
		        (SELECT COUNT(1) FROM skus sk WHERE sk.product_id = p.id) AS sku_count
		 FROM products p
		 LEFT JOIN categories c ON c.id = p.category_id
		 WHERE p.workspace_id = ? AND p.domain_id = ?%s
		   AND (
		     LOWER(p.code) LIKE ? ESCAPE '\'
		     OR LOWER(p.style_code) LIKE ? ESCAPE '\'
		     OR LOWER(p.title) LIKE ? ESCAPE '\'
		     OR LOWER(p.brand) LIKE ? ESCAPE '\'
		     OR LOWER(p.status) LIKE ? ESCAPE '\'
		     OR LOWER(p.spec_axes_json) LIKE ? ESCAPE '\'
		     OR LOWER(COALESCE(c.name, '')) LIKE ? ESCAPE '\'
		     OR LOWER(COALESCE(c.name_en, '')) LIKE ? ESCAPE '\'
		     OR EXISTS (
		       SELECT 1 FROM product_locales pl
		       WHERE pl.product_id = p.id
		         AND (LOWER(pl.title) LIKE ? ESCAPE '\'
		           OR LOWER(pl.subtitle) LIKE ? ESCAPE '\'
		           OR LOWER(pl.description_text) LIKE ? ESCAPE '\')
		     )
		     OR EXISTS (
		       SELECT 1 FROM product_values pv
		       JOIN attribute_defs ad ON ad.id = pv.attribute_id
		       WHERE pv.product_id = p.id AND ad.is_internal = 0
		         AND LOWER(pv.value_json) LIKE ? ESCAPE '\'
		     )
		   )
		 ORDER BY p.updated_at DESC, p.code ASC`,
		visClause,
	)
	args := []any{
		ws, dom,
		likePat, likePat, likePat, likePat, likePat, likePat,
		likePat, likePat,
		likePat, likePat, likePat,
		likePat,
	}
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}

	type prodRow struct {
		id, code, styleCode, title, brand, categoryID string
		catName, catNameEN, status, axesJSON          string
		updatedAt                                     string
		revNo, skuCount                               int
	}
	var list []prodRow
	for rows.Next() {
		var r prodRow
		if err := rows.Scan(
			&r.id, &r.code, &r.styleCode, &r.title, &r.brand, &r.categoryID,
			&r.catName, &r.catNameEN,
			&r.status, &r.revNo, &r.axesJSON, &r.updatedAt, &r.skuCount,
		); err != nil {
			rows.Close()
			return nil, err
		}
		list = append(list, r)
	}
	rows.Close()

	cands := make([]searchCandidate, 0, len(list))
	for _, r := range list {
		locTitle, locSubtitle, locDesc := s.loadBestProductLocaleSnippet(r.id, isEN)
		displayTitle := r.title
		if isEN && locTitle != "" {
			displayTitle = locTitle
		}

		// Build clean plain-text description
		descParts := make([]string, 0, 5)
		if r.code != "" {
			descParts = append(descParts, r.code)
		}
		if r.styleCode != "" {
			descParts = append(descParts, "#"+r.styleCode)
		}
		if r.brand != "" {
			descParts = append(descParts, r.brand)
		}
		summary := locSubtitle
		if summary == "" {
			summary = locDesc
		}
		if summary != "" {
			descParts = append(descParts, summary)
		}
		desc := cleanPlainSnippet(strings.Join(descParts, " · "), 160)

		// Tags (<= 3, valid tones)
		tags := make([]model.UnifiedSearchTag, 0, 3)
		catLabel := r.catName
		if isEN && r.catNameEN != "" {
			catLabel = r.catNameEN
		}
		if catLabel == "" {
			if isEN {
				catLabel = "Product"
			} else {
				catLabel = "商品"
			}
		}
		tags = appendTagCapped(tags, catLabel, "info")

		switch {
		case r.status == "archived":
			if isEN {
				tags = appendTagCapped(tags, "Archived", "muted")
			} else {
				tags = appendTagCapped(tags, "已归档", "muted")
			}
		case r.status == "discontinued":
			if isEN {
				tags = appendTagCapped(tags, "Discontinued", "warning")
			} else {
				tags = appendTagCapped(tags, "已停售", "warning")
			}
		case r.revNo > 0:
			if isEN {
				tags = appendTagCapped(tags, "Published", "success")
			} else {
				tags = appendTagCapped(tags, "已发布", "success")
			}
		default:
			if isEN {
				tags = appendTagCapped(tags, "Draft", "warning")
			} else {
				tags = appendTagCapped(tags, "草稿", "warning")
			}
		}

		if r.skuCount > 0 {
			tags = appendTagCapped(tags, fmt.Sprintf("%d SKU", r.skuCount), "muted")
		}

		cands = append(cands, searchCandidate{
			rank:      matchRank(termLower, r.code, r.styleCode, r.title, locTitle, r.brand),
			entityOrd: 0,
			updatedAt: r.updatedAt,
			entry: model.UnifiedSearchEntry{
				ID:       r.id,
				Title:    displayTitle,
				Desc:     desc,
				Activity: formatActivityTimestamp(r.updatedAt),
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key:   "home",
					Query: map[string]any{"product_id": r.id},
				},
			},
		})
	}
	return cands, nil
}

func (s *Service) loadBestProductLocaleSnippet(productID string, isEN bool) (title, subtitle, desc string) {
	rows, err := s.db.Query(
		`SELECT locale, title, subtitle, description_text, description_html FROM product_locales WHERE product_id = ?`,
		productID,
	)
	if err != nil {
		return "", "", ""
	}
	defer rows.Close()

	type locRec struct {
		locale, title, subtitle, descText, descHTML string
	}
	var all []locRec
	for rows.Next() {
		var rec locRec
		if err := rows.Scan(&rec.locale, &rec.title, &rec.subtitle, &rec.descText, &rec.descHTML); err == nil {
			all = append(all, rec)
		}
	}
	if len(all) == 0 {
		return "", "", ""
	}

	pick := all[0]
	for _, rec := range all {
		locLower := strings.ToLower(rec.locale)
		if isEN && strings.HasPrefix(locLower, "en") {
			pick = rec
			break
		}
		if !isEN && strings.HasPrefix(locLower, "zh") {
			pick = rec
			break
		}
	}
	plain := strings.TrimSpace(pick.descText)
	if plain == "" && strings.TrimSpace(pick.descHTML) != "" {
		_, plain = SanitizeHTML(pick.descHTML)
	}
	return strings.TrimSpace(pick.title), strings.TrimSpace(pick.subtitle), cleanPlainSnippet(plain, 120)
}

func (s *Service) searchSKUsForUnified(ws, dom string, canViewUnpublished bool, likePat, termLower string, isEN bool) ([]searchCandidate, error) {
	visClause := ""
	if !canViewUnpublished {
		visClause = " AND p.current_revision_id != ''"
	}
	query := fmt.Sprintf(
		`SELECT sk.id, sk.product_id, sk.sku_code, sk.variant_key, sk.variant_attrs_json,
		        sk.barcode, sk.status, sk.ref_price_cents, sk.currency, sk.updated_at,
		        p.code, p.title, p.brand, COALESCE(c.name, ''), COALESCE(c.name_en, '')
		 FROM skus sk
		 JOIN products p ON p.id = sk.product_id
		 LEFT JOIN categories c ON c.id = p.category_id
		 WHERE sk.workspace_id = ? AND sk.domain_id = ?
		   AND p.workspace_id = ? AND p.domain_id = ?%s
		   AND (
		     LOWER(sk.sku_code) LIKE ? ESCAPE '\'
		     OR LOWER(sk.variant_key) LIKE ? ESCAPE '\'
		     OR LOWER(sk.variant_attrs_json) LIKE ? ESCAPE '\'
		     OR LOWER(sk.barcode) LIKE ? ESCAPE '\'
		     OR LOWER(sk.status) LIKE ? ESCAPE '\'
		     OR EXISTS (
		       SELECT 1 FROM sku_values sv
		       JOIN attribute_defs ad ON ad.id = sv.attribute_id
		       WHERE sv.sku_id = sk.id AND ad.is_internal = 0
		         AND LOWER(sv.value_json) LIKE ? ESCAPE '\'
		     )
		   )
		 ORDER BY sk.updated_at DESC, sk.sku_code ASC`,
		visClause,
	)
	args := []any{
		ws, dom, ws, dom,
		likePat, likePat, likePat, likePat, likePat, likePat,
	}
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}

	type skuRow struct {
		id, productID, skuCode, variantKey, variantAttrsJSON string
		barcode, status, currency, updatedAt                 string
		prodCode, prodTitle, brand, catName, catNameEN       string
		refPriceCents                                        int64
	}
	var list []skuRow
	for rows.Next() {
		var r skuRow
		if err := rows.Scan(
			&r.id, &r.productID, &r.skuCode, &r.variantKey, &r.variantAttrsJSON,
			&r.barcode, &r.status, &r.refPriceCents, &r.currency, &r.updatedAt,
			&r.prodCode, &r.prodTitle, &r.brand, &r.catName, &r.catNameEN,
		); err != nil {
			rows.Close()
			return nil, err
		}
		list = append(list, r)
	}
	rows.Close()

	cands := make([]searchCandidate, 0, len(list))
	for _, r := range list {
		titleEN, material := s.loadSKUUnifiedAttrs(r.id, isEN)
		displayName := r.prodTitle
		if isEN && titleEN != "" {
			displayName = titleEN
		}
		title := r.skuCode
		if displayName != "" {
			title = r.skuCode + " · " + displayName
		}

		// Parse variant attributes deterministically
		var variantAttrs map[string]string
		_ = json.Unmarshal([]byte(r.variantAttrsJSON), &variantAttrs)
		var specParts []string
		if len(variantAttrs) > 0 {
			keys := make([]string, 0, len(variantAttrs))
			for k := range variantAttrs {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			for _, k := range keys {
				v := strings.TrimSpace(variantAttrs[k])
				if v != "" {
					specParts = append(specParts, v)
				}
			}
		}

		descParts := make([]string, 0, 6)
		if len(specParts) > 0 {
			descParts = append(descParts, strings.Join(specParts, " / "))
		}
		if r.prodCode != "" {
			descParts = append(descParts, r.prodCode)
		}
		if r.brand != "" {
			descParts = append(descParts, r.brand)
		}
		if r.barcode != "" {
			descParts = append(descParts, r.barcode)
		}
		if material != "" {
			descParts = append(descParts, material)
		}
		if r.refPriceCents > 0 {
			curr := r.currency
			if curr == "" {
				curr = "CNY"
			}
			descParts = append(descParts, fmt.Sprintf("%s %.2f", curr, float64(r.refPriceCents)/100.0))
		}
		desc := cleanPlainSnippet(strings.Join(descParts, " · "), 160)

		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = appendTagCapped(tags, "SKU", "info")
		switch r.status {
		case "active":
			if isEN {
				tags = appendTagCapped(tags, "Active", "success")
			} else {
				tags = appendTagCapped(tags, "在售", "success")
			}
		case "discontinued":
			if isEN {
				tags = appendTagCapped(tags, "Discontinued", "warning")
			} else {
				tags = appendTagCapped(tags, "已停售", "warning")
			}
		case "archived":
			if isEN {
				tags = appendTagCapped(tags, "Archived", "muted")
			} else {
				tags = appendTagCapped(tags, "已归档", "muted")
			}
		}
		catLabel := r.catName
		if isEN && r.catNameEN != "" {
			catLabel = r.catNameEN
		}
		if catLabel != "" {
			tags = appendTagCapped(tags, catLabel, "muted")
		} else if r.brand != "" {
			tags = appendTagCapped(tags, r.brand, "muted")
		}

		cands = append(cands, searchCandidate{
			rank:      matchRank(termLower, r.skuCode, r.barcode, titleEN, r.variantKey),
			entityOrd: 1,
			updatedAt: r.updatedAt,
			entry: model.UnifiedSearchEntry{
				ID:       r.id,
				Title:    title,
				Desc:     desc,
				Activity: formatActivityTimestamp(r.updatedAt),
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"product_id": r.productID,
						"sku_id":     r.id,
					},
				},
			},
		})
	}
	return cands, nil
}

func (s *Service) loadSKUUnifiedAttrs(skuID string, isEN bool) (titleEN, material string) {
	rows, err := s.db.Query(
		`SELECT ad.code, sv.locale, sv.value_json
		 FROM sku_values sv
		 JOIN attribute_defs ad ON ad.id = sv.attribute_id
		 WHERE sv.sku_id = ? AND ad.is_internal = 0 AND ad.code IN ('title_en', 'material')`,
		skuID,
	)
	if err != nil {
		return "", ""
	}
	defer rows.Close()

	var matEN, matZH, matAny string
	for rows.Next() {
		var code, loc, valJSON string
		if err := rows.Scan(&code, &loc, &valJSON); err != nil {
			continue
		}
		var strVal string
		if err := json.Unmarshal([]byte(valJSON), &strVal); err != nil {
			continue
		}
		strVal = strings.TrimSpace(strVal)
		if strVal == "" {
			continue
		}
		if code == "title_en" {
			titleEN = strVal
		} else if code == "material" {
			locLower := strings.ToLower(loc)
			if strings.HasPrefix(locLower, "en") {
				matEN = strVal
			} else if strings.HasPrefix(locLower, "zh") {
				matZH = strVal
			} else if matAny == "" {
				matAny = strVal
			}
		}
	}
	if isEN {
		if matEN != "" {
			material = matEN
		} else if matAny != "" {
			material = matAny
		} else {
			material = matZH
		}
	} else {
		if matZH != "" {
			material = matZH
		} else if matAny != "" {
			material = matAny
		} else {
			material = matEN
		}
	}
	return titleEN, material
}

func (s *Service) searchCategoriesForUnified(ws, dom string, canViewUnpublished bool, likePat, termLower string, isEN bool) ([]searchCandidate, error) {
	rows, err := s.db.Query(
		`SELECT c.id, c.code, c.name, c.name_en, c.parent_id, c.status, c.updated_at,
		        COALESCE(pc.name, ''), COALESCE(pc.name_en, '')
		 FROM categories c
		 LEFT JOIN categories pc ON pc.id = c.parent_id
		 WHERE c.workspace_id = ? AND c.domain_id = ?
		   AND (
		     LOWER(c.code) LIKE ? ESCAPE '\'
		     OR LOWER(c.name) LIKE ? ESCAPE '\'
		     OR LOWER(c.name_en) LIKE ? ESCAPE '\'
		     OR LOWER(c.status) LIKE ? ESCAPE '\'
		   )
		 ORDER BY c.updated_at DESC, c.code ASC`,
		ws, dom, likePat, likePat, likePat, likePat,
	)
	if err != nil {
		return nil, err
	}

	type catRow struct {
		id, code, name, nameEN, parentID, status, updatedAt string
		parentName, parentNameEN                            string
	}
	var list []catRow
	for rows.Next() {
		var r catRow
		if err := rows.Scan(
			&r.id, &r.code, &r.name, &r.nameEN, &r.parentID, &r.status, &r.updatedAt,
			&r.parentName, &r.parentNameEN,
		); err != nil {
			rows.Close()
			return nil, err
		}
		list = append(list, r)
	}
	rows.Close()

	cands := make([]searchCandidate, 0, len(list))
	for _, r := range list {
		var prodCount int
		if canViewUnpublished {
			_ = s.db.QueryRow(
				`SELECT COUNT(1) FROM products WHERE workspace_id = ? AND domain_id = ? AND category_id = ?`,
				ws, dom, r.id,
			).Scan(&prodCount)
		} else {
			_ = s.db.QueryRow(
				`SELECT COUNT(1) FROM products WHERE workspace_id = ? AND domain_id = ? AND category_id = ? AND current_revision_id != ''`,
				ws, dom, r.id,
			).Scan(&prodCount)
		}

		title := r.name
		altName := r.nameEN
		parentLabel := r.parentName
		if isEN && r.nameEN != "" {
			title = r.nameEN
			altName = r.name
			if r.parentNameEN != "" {
				parentLabel = r.parentNameEN
			}
		}

		descParts := make([]string, 0, 4)
		if r.code != "" {
			descParts = append(descParts, r.code)
		}
		if altName != "" && altName != title {
			descParts = append(descParts, altName)
		}
		if parentLabel != "" {
			if isEN {
				descParts = append(descParts, "Parent: "+parentLabel)
			} else {
				descParts = append(descParts, "上级类目："+parentLabel)
			}
		}
		if prodCount > 0 {
			if isEN {
				descParts = append(descParts, fmt.Sprintf("%d products", prodCount))
			} else {
				descParts = append(descParts, fmt.Sprintf("%d 款商品", prodCount))
			}
		}
		desc := cleanPlainSnippet(strings.Join(descParts, " · "), 160)

		tags := make([]model.UnifiedSearchTag, 0, 3)
		if isEN {
			tags = appendTagCapped(tags, "Category", "info")
		} else {
			tags = appendTagCapped(tags, "类目", "info")
		}
		if r.status == "archived" {
			if isEN {
				tags = appendTagCapped(tags, "Archived", "muted")
			} else {
				tags = appendTagCapped(tags, "已归档", "muted")
			}
		} else {
			if isEN {
				tags = appendTagCapped(tags, "Active", "success")
			} else {
				tags = appendTagCapped(tags, "启用", "success")
			}
		}
		if prodCount > 0 {
			if isEN {
				tags = appendTagCapped(tags, fmt.Sprintf("%d Products", prodCount), "muted")
			} else {
				tags = appendTagCapped(tags, fmt.Sprintf("%d 款商品", prodCount), "muted")
			}
		}

		cands = append(cands, searchCandidate{
			rank:      matchRank(termLower, r.code, r.name, r.nameEN),
			entityOrd: 2,
			updatedAt: r.updatedAt,
			entry: model.UnifiedSearchEntry{
				ID:       r.id,
				Title:    title,
				Desc:     desc,
				Activity: formatActivityTimestamp(r.updatedAt),
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key:   "home",
					Query: map[string]any{"category_id": r.id},
				},
			},
		})
	}
	return cands, nil
}
