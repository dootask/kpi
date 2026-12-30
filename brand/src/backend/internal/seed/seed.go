package seed

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/dootask/brand/internal/imgproc"
	"github.com/dootask/brand/internal/model"
)

const DemoShareToken = "heguang-spring-2027-dealer-portal-demo"

func shaHex(b []byte) string {
	s := sha256.Sum256(b)
	return hex.EncodeToString(s[:])
}

func writeSeedFile(sqlDB *sql.DB, dataDir, id, origName, mimeType, kind, category string, w, h int, data []byte, now string) (string, error) {
	ext := filepath.Ext(origName)
	storageKey := id + ext
	full := filepath.Join(dataDir, "files", storageKey)
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		return "", err
	}
	if err := os.WriteFile(full, data, 0o600); err != nil {
		return "", err
	}
	digest := shaHex(data)
	_, err := sqlDB.Exec(`
		INSERT OR IGNORE INTO files (id, workspace_id, domain_id, original_name, mime_type, detected_kind, byte_size, sha256, width, height, storage_key, category, uploaded_by, created_at, updated_at, row_version)
		VALUES (?, 'default', 'default', ?, ?, ?, ?, ?, ?, ?, ?, ?, 9001, ?, ?, 1)
	`, id, origName, mimeType, kind, len(data), digest, w, h, storageKey, category, now, now)
	return digest, err
}

func EnsureSeed(sqlDB *sql.DB, dataDir string, skipSeed bool) error {
	if skipSeed {
		return nil
	}
	var cnt int
	if err := sqlDB.QueryRow(`SELECT COUNT(*) FROM brands WHERE workspace_id = 'default' AND domain_id = 'default'`).Scan(&cnt); err == nil && cnt > 0 {
		return nil
	}

	now := time.Now().UTC().Format(time.RFC3339)

	// 1. Seed role bindings for demo personas (顾禾/沈清/唐璇)
	roles := []struct {
		id   string
		uid  int64
		role string
	}{
		{"rb_guhe_des", 9001, "designer"},
		{"rb_shenqing_rev", 9002, "brand_reviewer"},
		{"rb_tangxuan_leg", 9003, "copyright_reviewer"},
	}
	for _, r := range roles {
		_, _ = sqlDB.Exec(`
			INSERT OR IGNORE INTO role_bindings (id, workspace_id, domain_id, user_id, role, created_at, updated_at, row_version)
			VALUES (?, 'default', 'default', ?, ?, ?, ?, 1)
		`, r.id, r.uid, r.role, now, now)
	}

	// 2. Seed Brand: 禾光生活
	_, err := sqlDB.Exec(`
		INSERT INTO brands (id, workspace_id, domain_id, code, title, description, owner_id, owner_name, status, created_at, updated_at, row_version)
		VALUES ('brd_heguang', 'default', 'default', 'HEGUANG', '禾光生活', '东方自然美学日用生活方式品牌，聚焦器物、家居与轻旅单品视觉资产治理。', 9002, '沈清', 'active', ?, ?, 1)
	`, now, now)
	if err != nil {
		return fmt.Errorf("seed brand: %w", err)
	}

	// 3. Seed demo files (safe SVGs, real 4000x3000 cup PNG, PSD master + preview PNG, font binary, license PDF)
	logoV1SVG := []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 100" width="360" height="100">
  <rect width="360" height="100" rx="16" fill="#F4F6F2"/>
  <rect x="20" y="20" width="60" height="60" rx="14" fill="#3B7A57"/>
  <circle cx="50" cy="50" r="16" fill="#EBE7DC"/>
  <text x="98" y="54" font-family="Helvetica Neue, Arial, sans-serif" font-size="26" font-weight="700" fill="#1F2329">HEGUANG v1</text>
  <text x="98" y="76" font-family="Helvetica Neue, Arial, sans-serif" font-size="13" fill="#646A73">禾光生活 · 2026 旧版横标</text>
</svg>`)

	logoV2SVG := []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 100" width="360" height="100">
  <rect width="360" height="100" rx="16" fill="#2E6B4E"/>
  <rect x="20" y="20" width="60" height="60" rx="14" fill="#84C56A"/>
  <path d="M50 32 L64 50 L50 68 L36 50 Z" fill="#FFFFFF"/>
  <text x="98" y="54" font-family="Helvetica Neue, Arial, sans-serif" font-size="26" font-weight="700" fill="#FFFFFF">HEGUANG</text>
  <text x="98" y="76" font-family="Helvetica Neue, Arial, sans-serif" font-size="13" fill="#D7EED0">禾光生活 · 2027 推荐横版 Logo v2</text>
</svg>`)

	cupPNG, err := imgproc.GenerateDemoPNG(4000, 3000, "cup")
	if err != nil {
		return fmt.Errorf("generate cup 4000x3000 png: %w", err)
	}
	posterPreviewPNG, err := imgproc.GenerateDemoPNG(900, 1200, "poster")
	if err != nil {
		return fmt.Errorf("generate poster preview png: %w", err)
	}
	winterScenePNG, err := imgproc.GenerateDemoPNG(1600, 1200, "winter")
	if err != nil {
		return fmt.Errorf("generate winter scene png: %w", err)
	}

	// Valid PSD header magic "8BPS" + version 1 + 2400x3200 dimensions
	psdBytes := make([]byte, 64)
	copy(psdBytes[0:4], []byte("8BPS"))
	psdBytes[5] = 1
	psdBytes[13] = 3
	// height = 3200 (0x00000C80), width = 2400 (0x00000960)
	psdBytes[16], psdBytes[17] = 0x0C, 0x80
	psdBytes[20], psdBytes[21] = 0x09, 0x60
	copy(psdBytes[26:], []byte("HEGUANG_SPRING_POSTER_2027_PSD"))

	// Valid OTF header magic "OTTO"
	fontBytes := append([]byte("OTTO\x00\x08\x00\x80\x00\x03\x00\x00"), []byte("DEMO_HEITI_INTERNAL_5_SEATS_ONLY_PACKAGE")...)

	// Simple PDF placeholder for VI 2027 and license certificates
	pdfBytes := []byte("%PDF-1.4\n% HeGuang Living Brand VI 2027 & Copyright Evidence Package\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n")

	dLogoV1, err := writeSeedFile(sqlDB, dataDir, "fil_logo_v1", "heguang-logo-horizontal-v1.svg", "image/svg+xml", "svg", "original", 360, 100, logoV1SVG, now)
	if err != nil {
		return err
	}
	dLogoV2, err := writeSeedFile(sqlDB, dataDir, "fil_logo_v2", "heguang-logo-horizontal-v2.svg", "image/svg+xml", "svg", "original", 360, 100, logoV2SVG, now)
	if err != nil {
		return err
	}
	dCup, err := writeSeedFile(sqlDB, dataDir, "fil_cup_main", "heguang-cup-main-4000x3000.png", "image/png", "png", "original", 4000, 3000, cupPNG, now)
	if err != nil {
		return err
	}
	dPosterPSD, err := writeSeedFile(sqlDB, dataDir, "fil_poster_psd", "heguang-spring-poster-2027.psd", "image/vnd.adobe.photoshop", "psd", "original", 2400, 3200, psdBytes, now)
	if err != nil {
		return err
	}
	_, err = writeSeedFile(sqlDB, dataDir, "fil_poster_prev", "heguang-spring-poster-preview.png", "image/png", "png", "preview", 900, 1200, posterPreviewPNG, now)
	if err != nil {
		return err
	}
	dFont, err := writeSeedFile(sqlDB, dataDir, "fil_font_demo", "DemoHeiti-Regular.otf", "font/otf", "font", "original", 0, 0, fontBytes, now)
	if err != nil {
		return err
	}
	dWinter, err := writeSeedFile(sqlDB, dataDir, "fil_winter_png", "heguang-winter-tea-scene.png", "image/png", "png", "original", 1600, 1200, winterScenePNG, now)
	if err != nil {
		return err
	}
	_, err = writeSeedFile(sqlDB, dataDir, "fil_vi_2027", "heguang-vi-guideline-2027.pdf", "application/pdf", "pdf", "guideline", 0, 0, pdfBytes, now)
	if err != nil {
		return err
	}
	_, err = writeSeedFile(sqlDB, dataDir, "fil_lic_img", "license-img-2027-03-31.pdf", "application/pdf", "pdf", "license", 0, 0, pdfBytes, now)
	if err != nil {
		return err
	}
	_, err = writeSeedFile(sqlDB, dataDir, "fil_lic_font", "license-demo-heiti-5seats.pdf", "application/pdf", "pdf", "license", 0, 0, pdfBytes, now)
	if err != nil {
		return err
	}

	// 4. Seed VI 2027 Guideline
	rules := model.GuidelineRules{
		Colors: []model.ColorSwatch{
			{Name: "禾光松绿", Role: "品牌主色", Hex: "#2E6B4E", RGB: "46, 107, 78", CMYK: "78, 30, 68, 22", Usage: "Logo 反白底色、包装主面、门店导视"},
			{Name: "晨光嫩绿", Role: "辅助点缀色", Hex: "#84C56A", RGB: "132, 197, 106", CMYK: "48, 4, 68, 0", Usage: "图标徽章、环保标示与数字端强调"},
			{Name: "暖砂米白", Role: "画布辅助底", Hex: "#EBE7DC", RGB: "235, 231, 220", CMYK: "7, 7, 13, 0", Usage: "产品摄影静物背景、折页留白"},
			{Name: "墨岩深灰", Role: "正文主文字", Hex: "#1F2329", RGB: "31, 35, 41", CMYK: "75, 65, 58, 72", Usage: "标题与说明书正文，禁用纯黑 #000000"},
		},
		ClearSpace:   "Logo 四周最小安全留白不得小于图形高度的 1/2（即 2x 网格单位），严禁与文字或裁切线贴边。",
		MinSize:      "印刷最小宽度 24mm；数字端最小宽度 96px（移动端图标简化态最小 28px）。",
		LogoVariants: []string{"横版标准色（浅底专用）", "横版反白色（松绿/深色底专用）", "竖版组合标（包装与展板）", "纯图形印章（28px 极小尺寸）"},
		DoRules: []string{
			"优先从素材库下载 v2 矢量 SVG 原件用于印刷与高分屏展示",
			"在深色背景或摄影图暗区使用反白 Logo 保持对比度 >= 4.5:1",
			"向外发合作伙伴提供 Logo 时须通过品牌精选集外链并附带 VI 2027 规范摘要",
		},
		DontRules: []string{
			"禁止非等比拉伸、倾斜或旋转 Logo 图形",
			"禁止将位图 PNG 强行放大冒充矢量源文件用于喷绘",
			"禁止擅自更改品牌松绿色值、叠加霓虹渐变或外发光特效",
			"禁止在未经授权的第三方字体中替换品牌标准字",
			"禁止向外部供应商直接发送受席位限制的“演示黑体”字体安装文件",
		},
		TypographyNote: "中文标准字体为“演示黑体”（仅限内部 5 席位设计师使用，对外交付稿件须转曲或由供应商自行采购授权）。",
	}
	rulesJSON, _ := json.Marshal(rules)
	_, err = sqlDB.Exec(`
		INSERT INTO guideline_versions (id, workspace_id, domain_id, brand_id, version_no, title, rules_json, file_id, author_id, author_name, publisher_id, publisher_name, status, created_at, updated_at, row_version)
		VALUES ('gdl_vi_2027', 'default', 'default', 'brd_heguang', 2, '禾光生活 VI 规范 2027 版', ?, 'fil_vi_2027', 9001, '顾禾', 9002, '沈清', 'published', ?, ?, 1)
	`, string(rulesJSON), now, now)
	if err != nil {
		return err
	}

	// 5. Seed Licenses
	_, err = sqlDB.Exec(`
		INSERT INTO licenses (id, workspace_id, domain_id, code, title, holder, valid_from, valid_to, territory_json, media_json, project_scope,
			commercial_allowed, redistribution_allowed, embedding_allowed, seat_limit, renewal_owner_id, renewal_owner_name,
			created_by, created_by_name, verified_by, verified_by_name, status, created_at, updated_at, row_version)
		VALUES
		('lic_own_2027', 'default', 'default', 'LIC-OWN-2027', '禾光生活自有品牌标识版权', '禾光生活品牌部', '2025-01-01', '2030-12-31', '["GLOBAL"]', '["all"]', '全渠道品牌传播与经销商授权', 1, 1, 1, 0, 9002, '沈清', 9001, '顾禾', 9003, '唐璇', 'verified', ?, ?, 1),
		('lic_img_2027', 'default', 'default', 'LIC-IMG-2027', '2027 春季产品摄影与海报商用许可', '青石商业摄影工作室', '2026-04-01', '2027-03-31', '["CN","APAC"]', '["digital","ecommerce","print","social"]', '春季经销商包与电商主图', 1, 1, 0, 0, 9003, '唐璇', 9001, '顾禾', 9003, '唐璇', 'verified', ?, ?, 1),
		('lic_font_001', 'default', 'default', 'LIC-FONT-001', '演示黑体企业内部设计席位授权（5席）', '字构数字字库', '2026-01-01', '2028-12-31', '["CN"]', '["digital","print"]', '仅限内部 5 位具名设计师工作站安装，严禁对外分发字体原件', 1, 0, 0, 5, 9003, '唐璇', 9001, '顾禾', 9003, '唐璇', 'verified', ?, ?, 1),
		('lic_pending_01', 'default', 'default', 'LIC-PENDING-001', '冬季暖饮外拍版权待复核草稿', '南枝影像事务所', '2026-11-01', '2027-02-28', '["CN"]', '["digital"]', '待法务核验模特肖像授权原件', 1, 0, 0, 0, 9003, '唐璇', 9001, '顾禾', 0, '', 'unverified', ?, ?, 1)
	`, now, now, now, now, now, now, now, now)
	if err != nil {
		return fmt.Errorf("seed licenses: %w", err)
	}
	_, _ = sqlDB.Exec(`INSERT OR IGNORE INTO license_files (id, workspace_id, domain_id, license_id, file_id, created_at) VALUES ('lfl_1', 'default', 'default', 'lic_img_2027', 'fil_lic_img', ?), ('lfl_2', 'default', 'default', 'lic_font_001', 'fil_lic_font', ?)`, now, now)

	// 6. Seed Assets & Immutable Versions
	_, err = sqlDB.Exec(`
		INSERT INTO assets (id, workspace_id, domain_id, brand_id, code, type, title, series, campaign_tag, tags_json, locale, color_mode, author_name, source_origin, owner_id, owner_name, status, current_version_id, created_at, updated_at, row_version)
		VALUES
		('ast_logo_h', 'default', 'default', 'brd_heguang', 'BR-LOGO-H', 'logo', '禾光生活 Logo 横版', '核心标识', 'VI-2027', '["Logo","横版","矢量","推荐版"]', 'zh-CN', 'RGB/CMYK', '顾禾', '内部设计', 9001, '顾禾', 'active', 'asv_logo_v2', ?, ?, 1),
		('ast_cup_main', 'default', 'default', 'brd_heguang', 'BR-CUP-MAIN', 'photo', '轻旅保温杯主图 4000×3000', '轻旅系列', '2027春季焕新', '["保温杯","主图","高清","电商"]', 'zh-CN', 'RGB', '顾禾', '青石商业摄影', 9001, '顾禾', 'active', 'asv_cup_v1', ?, ?, 1),
		('ast_poster_sp', 'default', 'default', 'brd_heguang', 'BR-POSTER-SP', 'poster', '2027 春季主题海报源文件', '春季大促', '2027春季焕新', '["海报","PSD","源文件","印刷"]', 'zh-CN', 'CMYK', '顾禾', '内部设计', 9001, '顾禾', 'active', 'asv_poster_v1', ?, ?, 1),
		('ast_font_demo', 'default', 'default', 'brd_heguang', 'BR-FONT-DEMO', 'font', '演示黑体字体包（5 内部席位）', '品牌字体', 'VI-2027', '["字体","演示黑体","禁外发","5席位"]', 'zh-CN', 'N/A', '唐璇', '字构数字字库', 9003, '唐璇', 'active', 'asv_font_v1', ?, ?, 1),
		('ast_winter_sc', 'default', 'default', 'brd_heguang', 'BR-SCENE-WIN', 'photo', '冬季暖饮静物场景图（待复核）', '暖饮系列', '2026冬季', '["场景图","待版权复核"]', 'zh-CN', 'RGB', '顾禾', '南枝影像事务所', 9001, '顾禾', 'active', 'asv_winter_v1', ?, ?, 1)
	`, now, now, now, now, now, now, now, now, now, now)
	if err != nil {
		return fmt.Errorf("seed assets: %w", err)
	}

	_, err = sqlDB.Exec(`
		INSERT INTO asset_versions (id, workspace_id, domain_id, asset_id, version_no, file_id, preview_file_id, author_id, author_name, reviewer_id, reviewer_name, digest, width, height, color_mode, notes, status, created_at, updated_at, row_version)
		VALUES
		('asv_logo_v1', 'default', 'default', 'ast_logo_h', 1, 'fil_logo_v1', NULL, 9001, '顾禾', 9002, '沈清', ?, 360, 100, 'RGB', '2026 初始横版 Logo，已被 v2 替代', 'superseded', ?, ?, 1),
		('asv_logo_v2', 'default', 'default', 'ast_logo_h', 2, 'fil_logo_v2', NULL, 9001, '顾禾', 9002, '沈清', ?, 360, 100, 'RGB', '2027 VI 升级推荐版横标，增强反白对比度', 'active', ?, ?, 1),
		('asv_cup_v1', 'default', 'default', 'ast_cup_main', 1, 'fil_cup_main', NULL, 9001, '顾禾', 9002, '沈清', ?, 4000, 3000, 'RGB', '4000x3000 高清精修原图，适配商城与媒体衍生', 'active', ?, ?, 1),
		('asv_poster_v1', 'default', 'default', 'ast_poster_sp', 1, 'fil_poster_psd', 'fil_poster_prev', 9001, '顾禾', 9002, '沈清', ?, 2400, 3200, 'CMYK', '春季大促分层 PSD 原件，附独立 PNG 预览图', 'active', ?, ?, 1),
		('asv_font_v1', 'default', 'default', 'ast_font_demo', 1, 'fil_font_demo', NULL, 9001, '顾禾', 9002, '沈清', ?, 0, 0, 'N/A', '演示黑体 Regular 字体原件，严格限制 5 位内部具名席位，禁止匿名外发', 'active', ?, ?, 1),
		('asv_winter_v1', 'default', 'default', 'ast_winter_sc', 1, 'fil_winter_png', NULL, 9001, '顾禾', 9002, '沈清', ?, 1600, 1200, 'RGB', '关联待复核许可，用于演示未知授权阻断与告警', 'active', ?, ?, 1)
	`, dLogoV1, now, now, dLogoV2, now, now, dCup, now, now, dPosterPSD, now, now, dFont, now, now, dWinter, now, now)
	if err != nil {
		return fmt.Errorf("seed asset_versions: %w", err)
	}

	// Bind product external reference without duplicating SKU attributes
	_, _ = sqlDB.Exec(`
		INSERT OR IGNORE INTO asset_relations (id, workspace_id, domain_id, asset_id, source, external_key, relation, created_at)
		VALUES ('rel_cup_spu', 'default', 'default', 'ast_cup_main', 'catalog', 'SPU-CUP-001', 'product_main_image', ?)
	`, now)

	// Bind asset guidelines
	_, _ = sqlDB.Exec(`
		INSERT OR IGNORE INTO asset_guidelines (id, workspace_id, domain_id, asset_version_id, guideline_version_id, variant_key, created_at)
		VALUES ('agl_logo_v2', 'default', 'default', 'asv_logo_v2', 'gdl_vi_2027', 'horizontal_primary', ?)
	`, now)

	// Bind licenses to asset versions
	_, _ = sqlDB.Exec(`
		INSERT OR IGNORE INTO asset_licenses (id, workspace_id, domain_id, asset_version_id, license_id, scope_note, created_at)
		VALUES
		('alc_1', 'default', 'default', 'asv_logo_v1', 'lic_own_2027', '历史版本自有版权', ?),
		('alc_2', 'default', 'default', 'asv_logo_v2', 'lic_own_2027', '2027 推荐版自有版权', ?),
		('alc_3', 'default', 'default', 'asv_cup_v1', 'lic_img_2027', '春季主图商用与经销商再分发（至 2027-03-31）', ?),
		('alc_4', 'default', 'default', 'asv_poster_v1', 'lic_img_2027', '春季海报商用许可（至 2027-03-31）', ?),
		('alc_5', 'default', 'default', 'asv_font_v1', 'lic_font_001', '5 内部设计席位，严禁对外发送字体原件', ?),
		('alc_6', 'default', 'default', 'asv_winter_v1', 'lic_pending_01', '待法务独立复核', ?)
	`, now, now, now, now, now, now)

	// Font policy & 2 initial named internal seats (out of 5)
	_, _ = sqlDB.Exec(`
		INSERT OR IGNORE INTO font_packages (id, workspace_id, domain_id, asset_version_id, family, style, license_id, internal_use_allowed, embedding_allowed, external_file_allowed, created_at, updated_at, row_version)
		VALUES ('fnt_demo_heiti', 'default', 'default', 'asv_font_v1', '演示黑体', 'Regular', 'lic_font_001', 1, 0, 0, ?, ?, 1)
	`, now, now)
	_, _ = sqlDB.Exec(`
		INSERT OR IGNORE INTO font_seat_assignments (id, workspace_id, domain_id, asset_version_id, license_id, user_id, user_name, assigned_at, revoked_at)
		VALUES
		('fst_1', 'default', 'default', 'asv_font_v1', 'lic_font_001', 9001, '顾禾', ?, ''),
		('fst_2', 'default', 'default', 'asv_font_v1', 'lic_font_001', 9004, '林夏', ?, '')
	`, now, now)

	// Historical download trail pointing to Logo v1 (BR-05 immutable history)
	_, _ = sqlDB.Exec(`
		INSERT OR IGNORE INTO download_grants (id, workspace_id, domain_id, asset_id, asset_version_id, preset_id, user_id, user_name, purpose, territory, media_channel, license_id, granted, block_reason, created_at)
		VALUES ('dlg_hist_v1', 'default', 'default', 'ast_logo_h', 'asv_logo_v1', '', 9001, '顾禾', 'print_collateral', 'CN', 'print', 'lic_own_2027', 1, '', '2026-10-15T09:30:00Z')
	`)

	// 7. Seed Rendition Presets: 商城主图 800x800 中心裁切 & 媒体图 1200x900 适配
	_, err = sqlDB.Exec(`
		INSERT INTO rendition_presets (id, workspace_id, domain_id, code, version_no, title, width, height, fit, focal_x, focal_y, format, background, quality, watermark_policy, status, created_at, updated_at, row_version)
		VALUES
		('prs_ecom_800', 'default', 'default', 'ECOM-800', 1, '商城主图 800×800（中心裁切）', 800, 800, 'crop', 0.5, 0.5, 'jpeg', '#FFFFFF', 90, 'none', 'active', ?, ?, 1),
		('prs_media_1200', 'default', 'default', 'MEDIA-1200', 1, '媒体图 1200×900（等比适配）', 1200, 900, 'contain', 0.5, 0.5, 'png', '#FFFFFF', 92, 'none', 'active', ?, ?, 1)
	`, now, now, now, now)
	if err != nil {
		return fmt.Errorf("seed presets: %w", err)
	}

	// Pre-render the 2 official renditions of BR-CUP-MAIN v1
	ctx := context.Background()
	p1 := imgproc.RenditionParams{Width: 800, Height: 800, Fit: "crop", FocalX: 0.5, FocalY: 0.5, Format: "jpeg", Background: "#FFFFFF", Quality: 90, WatermarkPolicy: "none"}
	if out1, w1, h1, err := imgproc.RenderRaster(ctx, cupPNG, 25_000_000, 10000, p1); err == nil {
		_, _ = writeSeedFile(sqlDB, dataDir, "fil_rnd_ecom", "heguang-cup-main_ecom-800_800x800.jpg", "image/jpeg", "jpeg", "rendition", w1, h1, out1, now)
		pd1 := imgproc.ComputeParamsDigest(dCup, p1)
		_, _ = sqlDB.Exec(`
			INSERT OR IGNORE INTO renditions (id, workspace_id, domain_id, asset_version_id, preset_id, params_digest, file_id, width, height, byte_size, status, created_at, updated_at, row_version)
			VALUES ('rnd_cup_800', 'default', 'default', 'asv_cup_v1', 'prs_ecom_800', ?, 'fil_rnd_ecom', ?, ?, ?, 'ready', ?, ?, 1)
		`, pd1, w1, h1, len(out1), now, now)
	}
	p2 := imgproc.RenditionParams{Width: 1200, Height: 900, Fit: "contain", FocalX: 0.5, FocalY: 0.5, Format: "png", Background: "#FFFFFF", Quality: 92, WatermarkPolicy: "none"}
	if out2, w2, h2, err := imgproc.RenderRaster(ctx, cupPNG, 25_000_000, 10000, p2); err == nil {
		_, _ = writeSeedFile(sqlDB, dataDir, "fil_rnd_media", "heguang-cup-main_media-1200_1200x900.png", "image/png", "png", "rendition", w2, h2, out2, now)
		pd2 := imgproc.ComputeParamsDigest(dCup, p2)
		_, _ = sqlDB.Exec(`
			INSERT OR IGNORE INTO renditions (id, workspace_id, domain_id, asset_version_id, preset_id, params_digest, file_id, width, height, byte_size, status, created_at, updated_at, row_version)
			VALUES ('rnd_cup_1200', 'default', 'default', 'asv_cup_v1', 'prs_media_1200', ?, 'fil_rnd_media', ?, ?, ?, 'ready', ?, ?, 1)
		`, pd2, w2, h2, len(out2), now, now)
	}

	// 8. Seed Collection BR-SPRING-001 春季经销商包 & Demo External Portal Grant
	_, err = sqlDB.Exec(`
		INSERT INTO collections (id, workspace_id, domain_id, code, title, description, campaign_name, owner_id, owner_name, status, created_at, updated_at, row_version)
		VALUES ('col_spring_001', 'default', 'default', 'BR-SPRING-001', '春季经销商包', '2027 春季渠道与经销商统一分发素材包，含推荐版横标 v2、保温杯商城主图 800×800 及春季海报原件。', '2027 春季焕新', 9002, '沈清', 'active', ?, ?, 1)
	`, now, now)
	if err != nil {
		return fmt.Errorf("seed collection: %w", err)
	}

	_, _ = sqlDB.Exec(`
		INSERT OR IGNORE INTO collection_items (id, workspace_id, domain_id, collection_id, asset_version_id, preset_id, include_original, position, created_at)
		VALUES
		('cli_sp_1', 'default', 'default', 'col_spring_001', 'asv_logo_v2', NULL, 1, 0, ?),
		('cli_sp_2', 'default', 'default', 'col_spring_001', 'asv_cup_v1', 'prs_ecom_800', 0, 1, ?),
		('cli_sp_3', 'default', 'default', 'col_spring_001', 'asv_poster_v1', NULL, 1, 2, ?)
	`, now, now, now)

	_, _ = sqlDB.Exec(`
		INSERT OR IGNORE INTO share_grants (id, workspace_id, domain_id, collection_id, title, purpose, territory, media_channel, allow_original, projection_json, token_digest, demo_token, password_digest, expires_at, max_downloads, created_by, created_by_name, created_at, updated_at, row_version)
		VALUES ('shr_spring_demo', 'default', 'default', 'col_spring_001', '春季经销商外发门户（示范）', 'partner_distribution', 'CN', 'digital', 1, '[]', ?, ?, '', '2027-03-31T23:59:59Z', 10, 9002, '沈清', ?, ?, 1)
	`, shaHex([]byte(DemoShareToken)), DemoShareToken, now, now)

	// 9. Seed CSV import template & initial audit event
	tplSchema := `{"columns":["code","title","type","brand_code","series","campaign_tag","tags","locale","color_mode","author_name","source_origin","external_key"],"required":["code","title","type"]}`
	_, _ = sqlDB.Exec(`
		INSERT OR IGNORE INTO templates (id, workspace_id, domain_id, code, title, kind, current_version, schema_json, created_at, updated_at, row_version)
		VALUES ('tpl_asset_csv', 'default', 'default', 'ASSET_CSV_V1', '品牌素材批量建档 CSV 模板', 'asset_import', 1, ?, ?, ?, 1)
	`, tplSchema, now, now)
	_, _ = sqlDB.Exec(`
		INSERT OR IGNORE INTO audit_events (id, workspace_id, domain_id, actor_id, actor_name, action, entity_kind, entity_id, before_version, after_version, reason, source, request_id, detail_json, created_at)
		VALUES ('aud_seed_init', 'default', 'default', 9002, '沈清', 'workspace.seed', 'brand', 'brd_heguang', 0, 1, '初始化禾光生活示范素材库、VI 2027 与春季经销商包', 'system', 'seed', '{}', ?)
	`, now)

	return nil
}
