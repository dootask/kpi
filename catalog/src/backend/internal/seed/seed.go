package seed

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"time"
)

func generateSwatchPNG(w, h int, bg, accent color.RGBA) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, bg)
		}
	}
	// Draw clean minimalist bottle/product silhouette in center
	cx, cy := w/2, h/2
	rw, rh := w/4, h/2
	for y := cy - rh/2; y < cy+rh/2; y++ {
		for x := cx - rw/2; x < cx+rw/2; x++ {
			img.SetRGBA(x, y, accent)
		}
	}
	// Cap
	capW, capH := rw*3/4, rh/8
	for y := cy - rh/2 - capH; y < cy-rh/2; y++ {
		for x := cx - capW/2; x < cx+capW/2; x++ {
			img.SetRGBA(x, y, color.RGBA{R: 50, G: 60, B: 65, A: 255})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func saveSeedImage(sqlDB *sql.DB, dataDir, fileID, storageKey, origName string, bg, accent color.RGBA, now string) (string, error) {
	raw := generateSwatchPNG(800, 800, bg, accent)
	sum := sha256.Sum256(raw)
	digest := hex.EncodeToString(sum[:])
	dest := filepath.Join(dataDir, "files", storageKey)
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return "", err
	}
	if err := os.WriteFile(dest, raw, 0o600); err != nil {
		return "", err
	}
	_, err := sqlDB.Exec(
		`INSERT OR IGNORE INTO files(id, workspace_id, domain_id, storage_key, orig_name, mime_type, size_bytes, sha256, width, height, uploaded_by, uploaded_by_name, created_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		fileID, "default", "default", storageKey, origName, "image/png", int64(len(raw)), digest, 800, 800, 9001, "林悦", now,
	)
	return digest, err
}

func EnsureSeed(sqlDB *sql.DB, dataDir string, skipSeed bool) error {
	if skipSeed {
		return nil
	}
	var cnt int
	if err := sqlDB.QueryRow(`SELECT COUNT(1) FROM categories`).Scan(&cnt); err != nil {
		return err
	}
	if cnt > 0 {
		return nil
	}

	now := time.Now().UTC().Format(time.RFC3339)
	expFuture := time.Now().UTC().Add(365 * 24 * time.Hour).Format(time.RFC3339)
	expPast := time.Now().UTC().Add(-15 * 24 * time.Hour).Format(time.RFC3339)

	// 1. Seed demo roles (栖物家居: 林悦=运营/编辑, 宋乔=翻译, 叶岑=独立审核)
	roles := [][4]any{
		{"rb_linyue", 9001, "林悦", "editor"},
		{"rb_linyue_exp", 9001, "林悦", "exporter"},
		{"rb_songqiao", 9002, "宋乔", "translator"},
		{"rb_yecen", 9003, "叶岑", "reviewer"},
		{"rb_yecen_adm", 9003, "叶岑", "admin"},
	}
	for _, r := range roles {
		_, _ = sqlDB.Exec(
			`INSERT OR IGNORE INTO role_bindings(id, workspace_id, domain_id, user_id, user_name, role, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)`,
			r[0], "default", "default", r[1], r[2], r[3], now, now,
		)
	}

	// 2. Categories
	cats := [][5]string{
		{"cat_drinkware", "CAT-DRINKWARE", "饮具杯壶", "Drinkware", ""},
		{"cat_thermos", "CAT-THERMOS", "保温杯", "Insulated Tumblers", "cat_drinkware"},
		{"cat_tableware", "CAT-TABLEWARE", "餐厨器皿", "Tableware & Storage", ""},
	}
	for _, c := range cats {
		_, _ = sqlDB.Exec(
			`INSERT INTO categories(id, workspace_id, domain_id, code, name, name_en, parent_id, status, row_version, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
			c[0], "default", "default", c[1], c[2], c[3], c[4], "active", 1, now, now,
		)
	}

	// 3. Attribute definitions
	attrs := []struct {
		id, code, name, nameEN, typ, unit, enumJSON string
		scale, loc, internal                        int
	}{
		{"attr_title_en", "title_en", "英文标题", "English Title", "text", "", "[]", 0, 1, 0},
		{"attr_material", "material", "杯身材质", "Material", "text", "", "[]", 0, 1, 0},
		{"attr_color", "color", "颜色", "Color", "enum", "", `["砂白","松绿","曜黑","象牙白","陶灰"]`, 0, 0, 0},
		{"attr_capacity", "capacity", "容量", "Capacity", "text", "ml", "[]", 0, 0, 0},
		{"attr_weight_g", "weight_g", "净重", "Net Weight", "number", "g", "[]", 0, 0, 0},
		{"attr_insulation", "insulation_hours", "保温时长", "Thermal Retention", "number", "h", "[]", 0, 0, 0},
		{"attr_ref_price", "ref_price", "资料参考价", "Reference Price", "decimal", "CNY", "[]", 2, 0, 0},
		{"attr_origin", "origin_country", "产地", "Country of Origin", "text", "", "[]", 0, 1, 0},
	}
	for _, a := range attrs {
		_, _ = sqlDB.Exec(
			`INSERT INTO attribute_defs(id, workspace_id, domain_id, code, name, name_en, type, unit, enum_json, scale, is_localizable, is_internal, constraint_version, status, row_version, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			a.id, "default", "default", a.code, a.name, a.nameEN, a.typ, a.unit, a.enumJSON, a.scale, a.loc, a.internal, 1, "active", 1, now, now,
		)
	}
	// Link attributes to cat_thermos
	catAttrs := [][4]any{
		{"ca_1", "cat_thermos", "attr_title_en", "sku"},
		{"ca_2", "cat_thermos", "attr_material", "sku"},
		{"ca_3", "cat_thermos", "attr_color", "sku"},
		{"ca_4", "cat_thermos", "attr_capacity", "sku"},
		{"ca_5", "cat_thermos", "attr_weight_g", "sku"},
		{"ca_6", "cat_thermos", "attr_insulation", "spu"},
		{"ca_7", "cat_thermos", "attr_ref_price", "sku"},
	}
	for idx, ca := range catAttrs {
		_, _ = sqlDB.Exec(
			`INSERT INTO category_attributes(id, workspace_id, domain_id, category_id, attribute_id, required_rule, applies_to, sort_order, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?)`,
			ca[0], "default", "default", ca[1], ca[2], `{"required":true}`, ca[3], idx+1, now, now,
		)
	}

	// 4. Channel Rules (自营商城 SELF_MALL & 外贸目录 EXPORT_CATALOG)
	selfMallSchema := `{"required_locales":["zh-CN"],"required_sku_fields":["zh_material","barcode"],"required_spu_fields":["title_zh"],"require_primary_image":true,"min_image_width":600,"min_image_height":600,"max_title_length":60,"require_valid_barcode":true,"require_valid_license":true,"forbidden_fields":["internal_cost_cents","procurement_note"]}`
	// 外贸目录: 固定要求每 SKU 英文标题(en_title)、英文材质(en_material)、主图(primary_image) 共 3 项 -> 4 SKU = 12 项！
	exportCatalogSchema := `{"required_locales":["en-US"],"required_sku_fields":["en_title","en_material"],"required_spu_fields":[],"require_primary_image":true,"min_image_width":600,"min_image_height":600,"max_title_length":80,"require_valid_barcode":true,"require_valid_license":true,"forbidden_fields":["internal_cost_cents","procurement_note"]}`

	_, _ = sqlDB.Exec(
		`INSERT INTO channel_rule_versions(id, workspace_id, domain_id, channel_code, channel_name, version_no, schema_json, status, published_by, published_at, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"crv_self_mall_v1", "default", "default", "SELF_MALL", "自营商城", 1, selfMallSchema, "published", 9003, now, 1, now, now,
	)
	_, _ = sqlDB.Exec(
		`INSERT INTO channel_rule_versions(id, workspace_id, domain_id, channel_code, channel_name, version_no, schema_json, status, published_by, published_at, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"crv_export_cat_v1", "default", "default", "EXPORT_CATALOG", "外贸目录", 1, exportCatalogSchema, "published", 9003, now, 1, now, now,
	)

	// Channel mappings
	mappings := [][5]string{
		{"cmp_1", "crv_self_mall_v1", "sku_code", "mall_sku_id", "upper"},
		{"cmp_2", "crv_self_mall_v1", "barcode", "ean_code", "prefix_zero_text"},
		{"cmp_3", "crv_self_mall_v1", "title_zh", "goods_title", "truncate_80"},
		{"cmp_4", "crv_export_cat_v1", "sku_code", "item_no", "upper"},
		{"cmp_5", "crv_export_cat_v1", "style_code", "factory_style", "prefix_zero_text"},
		{"cmp_6", "crv_export_cat_v1", "title_en", "product_name_en", "trim"},
		{"cmp_7", "crv_export_cat_v1", "material_en", "composition_en", "trim"},
	}
	for idx, mp := range mappings {
		_, _ = sqlDB.Exec(
			`INSERT INTO channel_mappings(id, workspace_id, domain_id, rule_version_id, source_field, target_field, transform_rule, sort_order, created_at)
			 VALUES(?,?,?,?,?,?,?,?,?)`,
			mp[0], "default", "default", mp[1], mp[2], mp[3], mp[4], idx+1, now,
		)
	}

	// 5. Generate real 800x800 PNG product images in data/files/
	shaSpuCup, _ := saveSeedImage(sqlDB, dataDir, "fil_cup_spu", "seed_cup_spu.png", "SPU-CUP-001-main.png", color.RGBA{244, 246, 244, 255}, color.RGBA{132, 169, 140, 255}, now)
	shaCupW350, _ := saveSeedImage(sqlDB, dataDir, "fil_cup_w350", "seed_cup_w350.png", "CUP-W-350-main.png", color.RGBA{245, 244, 240, 255}, color.RGBA{225, 221, 212, 255}, now)
	shaCupW500, _ := saveSeedImage(sqlDB, dataDir, "fil_cup_w500", "seed_cup_w500.png", "CUP-W-500-main.png", color.RGBA{245, 244, 240, 255}, color.RGBA{214, 208, 198, 255}, now)
	shaCupG350, _ := saveSeedImage(sqlDB, dataDir, "fil_cup_g350", "seed_cup_g350.png", "CUP-G-350-main.png", color.RGBA{236, 243, 238, 255}, color.RGBA{74, 124, 89, 255}, now)
	shaMug1, _ := saveSeedImage(sqlDB, dataDir, "fil_mug_iv", "seed_mug_iv.png", "MUG-IV-320-main.png", color.RGBA{247, 245, 240, 255}, color.RGBA{217, 207, 189, 255}, now)
	shaMug2, _ := saveSeedImage(sqlDB, dataDir, "fil_mug_cl", "seed_mug_cl.png", "MUG-CL-320-main.png", color.RGBA{240, 241, 243, 255}, color.RGBA{154, 160, 166, 255}, now)
	shaBox1, _ := saveSeedImage(sqlDB, dataDir, "fil_box_01", "seed_box_01.png", "BOX-640-main.png", color.RGBA{243, 247, 244, 255}, color.RGBA{186, 152, 108, 255}, now)

	// 6. Product 1: SPU-CUP-001 轻旅保温杯 (栖物家居, style_code=000012, 4 SKUs, CUP-G-500 missing primary image -> 11/12 = 91.67%!)
	axesCup := `[{"code":"color","name":"颜色","values":["砂白","松绿"]},{"code":"capacity","name":"容量","values":["350ml","500ml"]}]`
	_, _ = sqlDB.Exec(
		`INSERT INTO products(id, workspace_id, domain_id, code, style_code, title, brand, category_id, owner_id, owner_name, status, current_revision_id, current_revision_no, internal_cost_cents, procurement_note, spec_axes_json, row_version, created_by, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"prd_cup_001", "default", "default", "SPU-CUP-001", "000012", "轻旅保温杯", "栖物家居", "cat_thermos",
		9001, "林悦", "active", "", 0, 3850, "内部采购底价 38.50 元（含杯底激光打标），严禁外发至公开商品页或外贸目录。",
		axesCup, 1, 9001, now, now,
	)

	// Locales for SPU-CUP-001
	_, _ = sqlDB.Exec(
		`INSERT INTO product_locales(id, workspace_id, domain_id, product_id, locale, title, subtitle, description_html, description_text, translation_status, source_revision, updated_by, updated_by_name, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"ploc_cup_zh", "default", "default", "prd_cup_001", "zh-CN", "轻旅保温杯", "316不锈钢真空双层锁温",
		"<p>专为日常通勤与短途差旅打造，食品级 316 不锈钢内胆，真空双层锁温 12 小时，轻量杯身易握持。</p>",
		"专为日常通勤与短途差旅打造，食品级 316 不锈钢内胆，真空双层锁温 12 小时，轻量杯身易握持。",
		"approved", 1, 9001, "林悦", 1, now, now,
	)
	_, _ = sqlDB.Exec(
		`INSERT INTO product_locales(id, workspace_id, domain_id, product_id, locale, title, subtitle, description_html, description_text, translation_status, source_revision, updated_by, updated_by_name, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"ploc_cup_en", "default", "default", "prd_cup_001", "en-US", "Light Travel Insulated Tumbler", "316 Stainless Vacuum Double-Wall",
		"<p>Crafted for daily commute and short travel. Food-grade 316 stainless steel interior with 12-hour vacuum thermal retention.</p>",
		"Crafted for daily commute and short travel. Food-grade 316 stainless steel interior with 12-hour vacuum thermal retention.",
		"approved", 1, 9002, "宋乔", 1, now, now,
	)

	// 4 SKUs for SPU-CUP-001
	cupSKUs := []struct {
		id, code, vkey, vattrs, barcode string
		price                           int64
		titleEN, matZH, matEN           string
	}{
		{"sku_cup_w350", "CUP-W-350", "capacity=350ml|color=砂白", `{"color":"砂白","capacity":"350ml"}`, "0691234567898", 12900, "Light Travel Insulated Tumbler - Sand White 350ml", "316食品级不锈钢", "316 Food-Grade Stainless Steel"},
		{"sku_cup_w500", "CUP-W-500", "capacity=500ml|color=砂白", `{"color":"砂白","capacity":"500ml"}`, "0691234567904", 14900, "Light Travel Insulated Tumbler - Sand White 500ml", "316食品级不锈钢", "316 Food-Grade Stainless Steel"},
		{"sku_cup_g350", "CUP-G-350", "capacity=350ml|color=松绿", `{"color":"松绿","capacity":"350ml"}`, "0691234567911", 12900, "Light Travel Insulated Tumbler - Pine Green 350ml", "316食品级不锈钢", "316 Food-Grade Stainless Steel"},
		{"sku_cup_g500", "CUP-G-500", "capacity=500ml|color=松绿", `{"color":"松绿","capacity":"500ml"}`, "0691234567928", 14900, "Light Travel Insulated Tumbler - Pine Green 500ml", "316食品级不锈钢", "316 Food-Grade Stainless Steel"},
	}
	for _, sk := range cupSKUs {
		_, _ = sqlDB.Exec(
			`INSERT INTO skus(id, workspace_id, domain_id, product_id, sku_code, variant_key, variant_attrs_json, barcode, status, ref_price_cents, currency, row_version, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			sk.id, "default", "default", "prd_cup_001", sk.code, sk.vkey, sk.vattrs, sk.barcode, "active", sk.price, "CNY", 1, now, now,
		)
		teJSON, _ := json.Marshal(sk.titleEN)
		mzJSON, _ := json.Marshal(sk.matZH)
		meJSON, _ := json.Marshal(sk.matEN)
		_, _ = sqlDB.Exec(
			`INSERT INTO sku_values(id, workspace_id, domain_id, sku_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
			"skv_"+sk.id+"_ten", "default", "default", sk.id, "attr_title_en", "en-US", string(teJSON), "approved", 1, 9002, now, now,
		)
		_, _ = sqlDB.Exec(
			`INSERT INTO sku_values(id, workspace_id, domain_id, sku_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
			"skv_"+sk.id+"_mzh", "default", "default", sk.id, "attr_material", "zh-CN", string(mzJSON), "approved", 1, 9001, now, now,
		)
		_, _ = sqlDB.Exec(
			`INSERT INTO sku_values(id, workspace_id, domain_id, sku_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
			"skv_"+sk.id+"_men", "default", "default", sk.id, "attr_material", "en-US", string(meJSON), "approved", 1, 9002, now, now,
		)
	}

	// Media for SPU-CUP-001 (NOTE: sku_cup_g500 intentionally has NO primary image!)
	cupMedia := [][9]any{
		{"med_cup_spu", "prd_cup_001", "", "fil_cup_spu", "primary", 1, "轻旅保温杯系列主图", shaSpuCup, expFuture},
		{"med_cup_w350", "prd_cup_001", "sku_cup_w350", "fil_cup_w350", "primary", 2, "轻旅保温杯 砂白 350ml 主图", shaCupW350, expFuture},
		{"med_cup_w500", "prd_cup_001", "sku_cup_w500", "fil_cup_w500", "primary", 3, "轻旅保温杯 砂白 500ml 主图", shaCupW500, expFuture},
		{"med_cup_g350", "prd_cup_001", "sku_cup_g350", "fil_cup_g350", "primary", 4, "轻旅保温杯 松绿 350ml 主图", shaCupG350, expFuture},
	}
	for _, m := range cupMedia {
		_, _ = sqlDB.Exec(
			`INSERT INTO product_media(id, workspace_id, domain_id, product_id, sku_id, file_id, external_asset_ref, asset_version, usage, locale, position, alt_text, license_status, license_expires_at, license_holder, width, height, sha256, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			m[0], "default", "default", m[1], m[2], m[3], "", "", m[4], "all", m[5], m[6], "valid", m[8], "栖物家居视觉组", 800, 800, m[7], now, now,
		)
	}

	// 7. Product 2: SPU-MUG-002 晨雾陶瓷马克杯 (Published v1, exported to SELF_MALL with receipt, active public share!)
	axesMug := `[{"code":"color","name":"颜色","values":["象牙白","陶灰"]},{"code":"capacity","name":"容量","values":["320ml"]}]`
	_, _ = sqlDB.Exec(
		`INSERT INTO products(id, workspace_id, domain_id, code, style_code, title, brand, category_id, owner_id, owner_name, status, current_revision_id, current_revision_no, internal_cost_cents, procurement_note, spec_axes_json, row_version, created_by, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"prd_mug_002", "default", "default", "SPU-MUG-002", "000025", "晨雾陶瓷马克杯", "栖物家居", "cat_drinkware",
		9001, "林悦", "active", "rev_mug_v1", 1, 1920, "景德镇合作窑口批次成本 19.20 元，仅内部核算使用。",
		axesMug, 2, 9001, now, now,
	)
	_, _ = sqlDB.Exec(
		`INSERT INTO product_locales(id, workspace_id, domain_id, product_id, locale, title, subtitle, description_html, description_text, translation_status, source_revision, updated_by, updated_by_name, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"ploc_mug_zh", "default", "default", "prd_mug_002", "zh-CN", "晨雾陶瓷马克杯", "哑光窑变釉面 320ml",
		"<p>高温烧制细腻陶土，温润哑光釉面防烫手感，适配咖啡与花茶。</p>",
		"高温烧制细腻陶土，温润哑光釉面防烫手感，适配咖啡与花茶。",
		"approved", 1, 9001, "林悦", 1, now, now,
	)
	_, _ = sqlDB.Exec(
		`INSERT INTO product_locales(id, workspace_id, domain_id, product_id, locale, title, subtitle, description_html, description_text, translation_status, source_revision, updated_by, updated_by_name, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"ploc_mug_en", "default", "default", "prd_mug_002", "en-US", "Morning Mist Ceramic Mug", "Matte Kiln-Glazed 320ml",
		"<p>High-fired stoneware ceramic with soft matte glaze for daily coffee and tea rituals.</p>",
		"High-fired stoneware ceramic with soft matte glaze for daily coffee and tea rituals.",
		"approved", 1, 9002, "宋乔", 1, now, now,
	)

	mugSKUs := []struct {
		id, code, vkey, vattrs, barcode, titleEN, fileID, sha string
	}{
		{"sku_mug_iv", "MUG-IV-320", "capacity=320ml|color=象牙白", `{"color":"象牙白","capacity":"320ml"}`, "0692234567895", "Morning Mist Ceramic Mug - Ivory 320ml", "fil_mug_iv", shaMug1},
		{"sku_mug_cl", "MUG-CL-320", "capacity=320ml|color=陶灰", `{"color":"陶灰","capacity":"320ml"}`, "0692234567901", "Morning Mist Ceramic Mug - Clay Gray 320ml", "fil_mug_cl", shaMug2},
	}
	for idx, sk := range mugSKUs {
		_, _ = sqlDB.Exec(
			`INSERT INTO skus(id, workspace_id, domain_id, product_id, sku_code, variant_key, variant_attrs_json, barcode, status, ref_price_cents, currency, row_version, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			sk.id, "default", "default", "prd_mug_002", sk.code, sk.vkey, sk.vattrs, sk.barcode, "active", 8900, "CNY", 1, now, now,
		)
		teJSON, _ := json.Marshal(sk.titleEN)
		_, _ = sqlDB.Exec(
			`INSERT INTO sku_values(id, workspace_id, domain_id, sku_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
			"skv_"+sk.id+"_ten", "default", "default", sk.id, "attr_title_en", "en-US", string(teJSON), "approved", 1, 9002, now, now,
		)
		_, _ = sqlDB.Exec(
			`INSERT INTO sku_values(id, workspace_id, domain_id, sku_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
			"skv_"+sk.id+"_mzh", "default", "default", sk.id, "attr_material", "zh-CN", `"高温釉面陶土"`, "approved", 1, 9001, now, now,
		)
		_, _ = sqlDB.Exec(
			`INSERT INTO sku_values(id, workspace_id, domain_id, sku_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
			"skv_"+sk.id+"_men", "default", "default", sk.id, "attr_material", "en-US", `"High-Fired Matte Stoneware"`, "approved", 1, 9002, now, now,
		)
		_, _ = sqlDB.Exec(
			`INSERT INTO product_media(id, workspace_id, domain_id, product_id, sku_id, file_id, external_asset_ref, asset_version, usage, locale, position, alt_text, license_status, license_expires_at, license_holder, width, height, sha256, created_at, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			"med_"+sk.id, "default", "default", "prd_mug_002", sk.id, sk.fileID, "", "", "primary", "all", idx+1, sk.titleEN, "valid", expFuture, "栖物家居视觉组", 800, 800, sk.sha, now, now,
		)
	}

	// Frozen Published Revision v1 for SPU-MUG-002 (authored by 林悦 9001, approved by 叶岑 9003)
	mugSnap := map[string]any{
		"product": map[string]any{
			"id": "prd_mug_002", "code": "SPU-MUG-002", "style_code": "000025", "title": "晨雾陶瓷马克杯", "brand": "栖物家居", "category_id": "cat_drinkware", "status": "active",
		},
		"skus": []map[string]any{
			{
				"id": "sku_mug_iv", "product_id": "prd_mug_002", "sku_code": "MUG-IV-320", "variant_key": "capacity=320ml|color=象牙白",
				"variant_attrs": map[string]string{"color": "象牙白", "capacity": "320ml"}, "barcode": "0692234567895", "status": "active", "ref_price_cents": 8900, "currency": "CNY",
				"values": []map[string]any{
					{"attr_code": "title_en", "locale": "en-US", "value": "Morning Mist Ceramic Mug - Ivory 320ml"},
					{"attr_code": "material", "locale": "zh-CN", "value": "高温釉面陶土"},
					{"attr_code": "material", "locale": "en-US", "value": "High-Fired Matte Stoneware"},
				},
			},
			{
				"id": "sku_mug_cl", "product_id": "prd_mug_002", "sku_code": "MUG-CL-320", "variant_key": "capacity=320ml|color=陶灰",
				"variant_attrs": map[string]string{"color": "陶灰", "capacity": "320ml"}, "barcode": "0692234567901", "status": "active", "ref_price_cents": 8900, "currency": "CNY",
				"values": []map[string]any{
					{"attr_code": "title_en", "locale": "en-US", "value": "Morning Mist Ceramic Mug - Clay Gray 320ml"},
					{"attr_code": "material", "locale": "zh-CN", "value": "高温釉面陶土"},
					{"attr_code": "material", "locale": "en-US", "value": "High-Fired Matte Stoneware"},
				},
			},
		},
		"locales": []map[string]any{
			{"locale": "zh-CN", "title": "晨雾陶瓷马克杯", "subtitle": "哑光窑变釉面 320ml", "description_html": "<p>高温烧制细腻陶土，温润哑光釉面防烫手感，适配咖啡与花茶。</p>", "description_text": "高温烧制细腻陶土，温润哑光釉面防烫手感，适配咖啡与花茶。", "translation_status": "approved"},
			{"locale": "en-US", "title": "Morning Mist Ceramic Mug", "subtitle": "Matte Kiln-Glazed 320ml", "description_html": "<p>High-fired stoneware ceramic with soft matte glaze for daily coffee and tea rituals.</p>", "description_text": "High-fired stoneware ceramic with soft matte glaze for daily coffee and tea rituals.", "translation_status": "approved"},
		},
	}
	mugManifest := []map[string]any{
		{"media_id": "med_sku_mug_iv", "sku_id": "sku_mug_iv", "sku_code": "MUG-IV-320", "file_id": "fil_mug_iv", "usage": "primary", "locale": "all", "position": 1, "alt_text": "Morning Mist Ceramic Mug - Ivory 320ml", "width": 800, "height": 800, "sha256": shaMug1, "license_status": "valid", "license_expires_at": expFuture},
		{"media_id": "med_sku_mug_cl", "sku_id": "sku_mug_cl", "sku_code": "MUG-CL-320", "file_id": "fil_mug_cl", "usage": "primary", "locale": "all", "position": 2, "alt_text": "Morning Mist Ceramic Mug - Clay Gray 320ml", "width": 800, "height": 800, "sha256": shaMug2, "license_status": "valid", "license_expires_at": expFuture},
	}
	mugSnapJSON, _ := json.Marshal(mugSnap)
	mugManJSON, _ := json.Marshal(mugManifest)
	_, _ = sqlDB.Exec(
		`INSERT INTO product_revisions(id, workspace_id, domain_id, product_id, revision_no, content_json, media_manifest_json, status, author_id, author_name, reviewer_id, reviewer_name, review_note, submitted_at, reviewed_at, published_at, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"rev_mug_v1", "default", "default", "prd_mug_002", 1, string(mugSnapJSON), string(mugManJSON), "published",
		9001, "林悦", 9003, "叶岑", "图文与中英规格核验通过，同意发布 v1。", now, now, now, 1, now, now,
	)

	// Active public share for SPU-MUG-002
	seedShareToken := "qiwu-mug-002-public-demo-token"
	tokSum := sha256.Sum256([]byte(seedShareToken))
	_, _ = sqlDB.Exec(
		`INSERT INTO product_shares(id, workspace_id, domain_id, product_id, revision_id, title, projection_json, token_digest, token_preview, raw_token, passcode_digest, expires_at, revoked_at, view_count, created_by, created_by_name, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"shr_mug_demo", "default", "default", "prd_mug_002", "rev_mug_v1", "晨雾陶瓷马克杯 · 2027 经销商商品卡",
		`{"include_ref_price":true,"include_style_code":false,"include_barcode":false,"include_media":true,"locales":["zh-CN","en-US"]}`,
		hex.EncodeToString(tokSum[:]), "qiwu-m...oken", seedShareToken, "", expFuture, "", 3, 9001, "林悦", now, now,
	)

	// 8. Product 3: SPU-BOX-003 竹盖玻璃保鲜盒 (Has an EXPIRED external media license to demonstrate CA-04 in UI!)
	_, _ = sqlDB.Exec(
		`INSERT INTO products(id, workspace_id, domain_id, code, style_code, title, brand, category_id, owner_id, owner_name, status, current_revision_id, current_revision_no, internal_cost_cents, procurement_note, spec_axes_json, row_version, created_by, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"prd_box_003", "default", "default", "SPU-BOX-003", "000038", "竹盖玻璃保鲜盒", "栖物家居", "cat_tableware",
		9001, "林悦", "active", "", 0, 2480, "高硼硅玻璃盒体，需在换新外部摄影素材授权后再外发渠道。",
		`[{"code":"capacity","name":"容量","values":["640ml","1040ml"]}]`, 1, 9001, now, now,
	)
	_, _ = sqlDB.Exec(
		`INSERT INTO product_locales(id, workspace_id, domain_id, product_id, locale, title, subtitle, description_html, description_text, translation_status, source_revision, updated_by, updated_by_name, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"ploc_box_zh", "default", "default", "prd_box_003", "zh-CN", "竹盖玻璃保鲜盒", "耐热高硼硅 + 天然竹盖",
		"<p>可入微波炉与烤箱的高硼硅玻璃盒身，搭配硅胶密封天然竹盖。</p>",
		"可入微波炉与烤箱的高硼硅玻璃盒身，搭配硅胶密封天然竹盖。",
		"draft", 1, 9001, "林悦", 1, now, now,
	)
	_, _ = sqlDB.Exec(
		`INSERT INTO skus(id, workspace_id, domain_id, product_id, sku_code, variant_key, variant_attrs_json, barcode, status, ref_price_cents, currency, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"sku_box_640", "default", "default", "prd_box_003", "BOX-GL-640", "capacity=640ml", `{"capacity":"640ml"}`, "0693234567892", "active", 6900, "CNY", 1, now, now,
	)
	_, _ = sqlDB.Exec(
		`INSERT INTO sku_values(id, workspace_id, domain_id, sku_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
		"skv_box_640_mzh", "default", "default", "sku_box_640", "attr_material", "zh-CN", `"高硼硅玻璃 + 天然竹盖"`, "draft", 1, 9001, now, now,
	)
	// Local valid image + expired external licensed asset (CA-04 demo)
	_, _ = sqlDB.Exec(
		`INSERT INTO product_media(id, workspace_id, domain_id, product_id, sku_id, file_id, external_asset_ref, asset_version, usage, locale, position, alt_text, license_status, license_expires_at, license_holder, width, height, sha256, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"med_box_640_exp", "default", "default", "prd_box_003", "sku_box_640", "", "brand://ASSET-BOX-2025/v1", "v1", "primary", "all", 1, "竹盖玻璃保鲜盒场景主图（旧授权）", "expired", expPast, "第三方视觉图库", 1200, 1200, shaBox1, now, now,
	)

	// 9. Seed CSV Import Template
	_, _ = sqlDB.Exec(
		`INSERT INTO templates(id, workspace_id, domain_id, code, name, kind, current_version, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		"tpl_sku_import", "default", "default", "TPL-SKU-CSV", "标准商品与 SKU 批量导入模板", "import_csv", 1, now, now,
	)
	_, _ = sqlDB.Exec(
		`INSERT INTO template_versions(id, template_id, version_no, schema_json, created_by, created_at) VALUES(?,?,?,?,?,?)`,
		"tpv_sku_import_1", "tpl_sku_import", 1,
		`{"columns":["source_key","product_code","style_code","title","brand","category_code","sku_code","color","capacity","barcode","title_en","material_zh","material_en","ref_price"],"leading_zero_columns":["style_code","barcode"]}`,
		9001, now,
	)

	return nil
}
