package seed

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"image"
	"image/color"
	"image/jpeg"
	"os"
	"path/filepath"
	"time"
)

func generateDemoShelfJPEG(bg color.RGBA, accent color.RGBA) []byte {
	w, h := 640, 420
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, bg)
		}
	}
	// Draw 3 clean shelf bars and bottle silhouettes
	shelfColor := color.RGBA{R: 55, G: 65, B: 81, A: 255}
	for _, sy := range []int{130, 260, 390} {
		for y := sy; y < sy+10 && y < h; y++ {
			for x := 24; x < w-24; x++ {
				img.SetRGBA(x, y, shelfColor)
			}
		}
	}
	// Draw bottles on shelves
	for rowIdx, sy := range []int{130, 260, 390} {
		for col := 0; col < 10; col++ {
			bx := 44 + col*56
			by := sy - 82
			c := accent
			if (rowIdx+col)%2 == 1 {
				c = color.RGBA{R: uint8(min(255, int(accent.R)+30)), G: uint8(min(255, int(accent.G)+25)), B: uint8(min(255, int(accent.B)+15)), A: 255}
			}
			for y := by; y < sy; y++ {
				for x := bx; x < bx+36; x++ {
					img.SetRGBA(x, y, c)
				}
			}
		}
	}
	var buf bytes.Buffer
	_ = jpeg.Encode(&buf, img, &jpeg.Options{Quality: 84})
	return buf.Bytes()
}

func saveDemoPhoto(sqlDB *sql.DB, dataDir, id, regionID, storeID, origName string, bg, accent color.RGBA, capturedAt, now string) error {
	raw := generateDemoShelfJPEG(bg, accent)
	origKey := id + "_orig.jpg"
	derivKey := id + "_deriv.jpg"
	if err := os.WriteFile(filepath.Join(dataDir, "files", origKey), raw, 0o600); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dataDir, "derivatives", derivKey), raw, 0o600); err != nil {
		return err
	}
	sum := sha256.Sum256(raw)
	_, err := sqlDB.Exec(
		`INSERT OR IGNORE INTO files(id, workspace_id, domain_id, region_id, store_id, storage_key, derivative_storage_key, orig_name, mime_type, size_bytes, derivative_size_bytes, sha256, width, height, exif_policy, had_gps_exif, captured_at, captured_source, uploaded_by, uploaded_by_name, created_at)
		 VALUES(?, 'default', 'default', ?, ?, ?, ?, ?, 'image/jpeg', ?, ?, ?, 640, 420, 'stripped_on_derivative', 1, ?, 'camera_exif', 9004, '蒋宁', ?)`,
		id, regionID, storeID, origKey, derivKey, origName, int64(len(raw)), int64(len(raw)), hex.EncodeToString(sum[:]), capturedAt, now,
	)
	return err
}

func EnsureSeed(sqlDB *sql.DB, dataDir string, skipSeed bool) error {
	if skipSeed {
		return nil
	}
	var storeCnt int
	if err := sqlDB.QueryRow(`SELECT COUNT(1) FROM stores WHERE workspace_id = 'default' AND domain_id = 'default'`).Scan(&storeCnt); err != nil {
		return err
	}
	if storeCnt > 0 {
		return nil
	}

	now := time.Now().UTC().Format(time.RFC3339)
	twoDaysAgo := time.Now().UTC().Add(-48 * time.Hour).Format(time.RFC3339)
	yesterday := time.Now().UTC().Add(-24 * time.Hour).Format(time.RFC3339)
	tomorrow := time.Now().UTC().Add(24 * time.Hour).Format(time.RFC3339)
	inThreeDays := time.Now().UTC().Add(72 * time.Hour).Format(time.RFC3339)

	// 1. Seed demo role bindings (fictional personas from PRD §2.6)
	roleStmts := []struct {
		id, name, role, regs string
		uid                  int64
	}{
		{"rb-baizhi", "白芷（总部陈列师）", "merchandiser", `["*"]`, 9001},
		{"rb-zhaohang", "赵航（华东区督导）", "supervisor", `["east-china"]`, 9002},
		{"rb-qianyue", "钱悦（长宁店长）", "store_manager", `["east-china"]`, 9003},
		{"rb-jiangning", "蒋宁（门店执行员）", "executor", `["east-china"]`, 9004},
		{"rb-linzhi", "林致（华南区督导）", "supervisor", `["south-china"]`, 9005},
	}
	for _, rb := range roleStmts {
		_, _ = sqlDB.Exec(
			`INSERT OR IGNORE INTO role_bindings(id, workspace_id, domain_id, user_id, user_name, role, region_ids_json, store_ids_json, row_version, created_at, updated_at)
			 VALUES(?, 'default', 'default', ?, ?, ?, ?, '[]', 1, ?, ?)`,
			rb.id, rb.uid, rb.name, rb.role, rb.regs, now, now,
		)
	}

	// 2. Seed stores: 优邻便利 · 华东区 (上海长宁店 / 苏州园区店) + 华南区 (广州天河店)
	stores := []struct {
		id, code, name, stype, regID, regName, addr, mgrName string
		mgrID                                                int64
	}{
		{"store-sh-cn", "SH-CN-01", "优邻便利·上海长宁店", "standard_cvs", "east-china", "华东区", "上海市长宁区愚园路 1188 号", "钱悦", 9003},
		{"store-sz-ip", "SZ-IP-01", "优邻便利·苏州园区店", "premium_cvs", "east-china", "华东区", "苏州市工业园区星湖街 218 号", "周明", 9006},
		{"store-gz-th", "GZ-TH-01", "优邻便利·广州天河店", "standard_cvs", "south-china", "华南区", "广州市天河区体育西路 66 号", "林致", 9005},
	}
	for _, st := range stores {
		_, err := sqlDB.Exec(
			`INSERT INTO stores(id, workspace_id, domain_id, code, name, store_type, region_id, region_name, timezone, manager_id, manager_name, address, status, row_version, created_at, updated_at)
			 VALUES(?, 'default', 'default', ?, ?, ?, ?, ?, 'Asia/Shanghai', ?, ?, ?, 'active', 1, ?, ?)`,
			st.id, st.code, st.name, st.stype, st.regID, st.regName, st.mgrID, st.mgrName, st.addr, now, now,
		)
		if err != nil {
			return err
		}
	}

	// 3. Seed fixtures, shelves, slots
	// 长宁店 A01 饮料架: 宽 900mm, 3层, 每层可用宽 900mm, 净高 300mm, 每层 2 槽 (各宽 450mm) = 6 槽
	type fxSeed struct {
		id, storeID, code, name string
		w, h, d                 int
		levels                  int
		clearH                  int
	}
	fixtures := []fxSeed{
		{"fix-sh-a01", "store-sh-cn", "A01", "A01 饮料架", 900, 1800, 450, 3, 300},
		{"fix-sh-b01", "store-sh-cn", "B01", "B01 零食端架", 800, 1600, 400, 2, 320},
		{"fix-sz-a01", "store-sz-ip", "A01", "A01 饮料架", 900, 1800, 450, 3, 300},
		{"fix-gz-a01", "store-gz-th", "A01", "A01 饮料架", 900, 1800, 450, 3, 300},
	}
	for _, fx := range fixtures {
		_, err := sqlDB.Exec(
			`INSERT INTO fixtures(id, workspace_id, domain_id, store_id, code, name, width_mm, height_mm, depth_mm, schematic_file_id, row_version, created_at, updated_at)
			 VALUES(?, 'default', 'default', ?, ?, ?, ?, ?, ?, '', 1, ?, ?)`,
			fx.id, fx.storeID, fx.code, fx.name, fx.w, fx.h, fx.d, now, now,
		)
		if err != nil {
			return err
		}
		halfW := fx.w / 2
		for lvl := 1; lvl <= fx.levels; lvl++ {
			shID := fx.id + "-L" + string(rune('0'+lvl))
			_, err = sqlDB.Exec(
				`INSERT INTO shelves(id, workspace_id, domain_id, fixture_id, level, usable_width_mm, clear_height_mm, row_version, created_at, updated_at)
				 VALUES(?, 'default', 'default', ?, ?, ?, ?, 1, ?, ?)`,
				shID, fx.id, lvl, fx.w, fx.clearH, now, now,
			)
			if err != nil {
				return err
			}
			for sIdx := 1; sIdx <= 2; sIdx++ {
				slotKey := "L" + string(rune('0'+lvl)) + "-S" + string(rune('0'+sIdx))
				xmm := (sIdx - 1) * halfW
				_, err = sqlDB.Exec(
					`INSERT INTO slots(id, workspace_id, domain_id, shelf_id, slot_key, x_mm, width_mm, height_mm, row_version, created_at, updated_at)
					 VALUES(?, 'default', 'default', ?, ?, ?, ?, ?, 1, ?, ?)`,
					shID+"-S"+string(rune('0'+sIdx)), shID, slotKey, xmm, halfW, fx.clearH, now, now,
				)
				if err != nil {
					return err
				}
			}
		}
	}

	// 4. Seed display items (60mm x 220mm x 60mm beverage bottles + 1 unverified seasonal SKU)
	items := []struct {
		id, key, name, brand, cat, status, tags, color string
		w, h, d                                        int
	}{
		{"item-sparkling", "SKU-DRK-001", "冰爽白桃气泡水 500ml", "优邻精选", "碳酸气泡", "verified", `["beverage","sparkling","chilled"]`, "#0F766E", 60, 220, 60},
		{"item-oolong", "SKU-DRK-002", "冷萃无糖乌龙茶 500ml", "山涧茶语", "无糖茶饮", "verified", `["beverage","tea","sugar_free"]`, "#15803D", 60, 220, 60},
		{"item-orange", "SKU-DRK-003", "NFC 鲜榨橙汁 350ml", "果园直采", "低温果汁", "verified", `["beverage","juice"]`, "#D97706", 60, 195, 60},
		{"item-latte", "SKU-DRK-004", "生椰拿铁咖啡 280ml", "早安烘焙", "即饮咖啡", "verified", `["beverage","coffee"]`, "#92400E", 60, 175, 60},
		{"item-electrolyte", "SKU-DRK-005", "青柠电解质水 550ml", "动感补给", "功能饮品", "verified", `["beverage","sports"]`, "#2563EB", 60, 220, 60},
		{"item-plumtea", "SKU-DRK-006", "冰酿青梅绿茶 500ml", "山涧茶语", "果味茶饮", "verified", `["beverage","tea"]`, "#059669", 60, 220, 60},
		{"item-unverified", "SKU-DRK-NEW", "限定桂花米露（待测尺寸）", "季节新品", "新品待测", "unverified", `["beverage","seasonal"]`, "#64748B", 0, 0, 0},
	}
	for _, it := range items {
		_, err := sqlDB.Exec(
			`INSERT INTO display_items(id, workspace_id, domain_id, source, external_key, name, brand, category, width_mm, height_mm, depth_mm, dimension_status, tags_json, color, row_version, created_at, updated_at)
			 VALUES(?, 'default', 'default', 'catalog', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
			it.id, it.key, it.name, it.brand, it.cat, it.w, it.h, it.d, it.status, it.tags, it.color, now, now,
		)
		if err != nil {
			return err
		}
	}

	// 5. Seed Planogram PL-SUMMER-01 v1 (active, 6 required slots) + v2 (draft)
	_, err := sqlDB.Exec(
		`INSERT INTO plan_versions(id, workspace_id, domain_id, code, name, version_no, store_type, fixture_template_id, effective_from, effective_to, status, dimension_verified, author_id, author_name, reviewer_id, reviewer_name, review_note, row_version, created_at, updated_at)
		 VALUES('pv-summer-v1', 'default', 'default', 'PL-SUMMER-01', '夏季饮品标准陈列', 1, 'standard_cvs', 'fix-sh-a01', '2027-03-01T00:00:00Z', '2027-06-30T23:59:59Z', 'active', 1, 9001, '白芷', 9002, '赵航', '三层 900mm 饮料架尺寸与必陈核验通过', 1, ?, ?)`,
		twoDaysAgo, twoDaysAgo,
	)
	if err != nil {
		return err
	}

	placements := []struct {
		slotKey, itemID string
		level, facings  int
	}{
		{"L1-S1", "item-sparkling", 1, 7},   // 7*60 = 420mm <= 450mm
		{"L1-S2", "item-oolong", 1, 7},      // 7*60 = 420mm <= 450mm (layer sum 840mm <= 900mm)
		{"L2-S1", "item-orange", 2, 6},      // 360mm
		{"L2-S2", "item-latte", 2, 6},       // 360mm
		{"L3-S1", "item-electrolyte", 3, 7}, // 420mm
		{"L3-S2", "item-plumtea", 3, 7},     // 420mm
	}
	for _, p := range placements {
		_, err = sqlDB.Exec(
			`INSERT INTO plan_placements(id, workspace_id, domain_id, version_id, slot_key, shelf_level, item_id, orientation, facings, gap_mm, target_quantity, required, forbidden_adjacent_tags_json, row_version, created_at, updated_at)
			 VALUES(?, 'default', 'default', 'pv-summer-v1', ?, ?, ?, 'front', ?, 0, ?, 1, '[]', 1, ?, ?)`,
			"pl-v1-"+p.slotKey, p.slotKey, p.level, p.itemID, p.facings, p.facings*4, twoDaysAgo, twoDaysAgo,
		)
		if err != nil {
			return err
		}
	}

	// Draft v2 for quick workflow demo
	_, _ = sqlDB.Exec(
		`INSERT INTO plan_versions(id, workspace_id, domain_id, code, name, version_no, store_type, fixture_template_id, effective_from, effective_to, status, dimension_verified, author_id, author_name, row_version, created_at, updated_at)
		 VALUES('pv-summer-v2', 'default', 'default', 'PL-SUMMER-01', '夏季饮品标准陈列（清凉季迭代）', 2, 'standard_cvs', 'fix-sh-a01', '2027-07-01T00:00:00Z', '2027-09-30T23:59:59Z', 'draft', 1, 9001, '白芷', 1, ?, ?)`,
		yesterday, yesterday,
	)
	for _, p := range placements {
		_, _ = sqlDB.Exec(
			`INSERT INTO plan_placements(id, workspace_id, domain_id, version_id, slot_key, shelf_level, item_id, orientation, facings, gap_mm, target_quantity, required, forbidden_adjacent_tags_json, row_version, created_at, updated_at)
			 VALUES(?, 'default', 'default', 'pv-summer-v2', ?, ?, ?, 'front', ?, 0, ?, 1, '[]', 1, ?, ?)`,
			"pl-v2-"+p.slotKey, p.slotKey, p.level, p.itemID, p.facings, p.facings*4, yesterday, yesterday,
		)
	}

	// 6. Seed Assignments + Visit Schedule
	_, _ = sqlDB.Exec(
		`INSERT INTO plan_assignments(id, workspace_id, domain_id, version_id, store_id, fixture_id, from_at, to_at, exception_ref, status, row_version, created_at, updated_at)
		 VALUES('asg-sh-a01', 'default', 'default', 'pv-summer-v1', 'store-sh-cn', 'fix-sh-a01', '2027-03-01T00:00:00Z', '2027-06-30T23:59:59Z', '', 'active', 1, ?, ?)`,
		twoDaysAgo, twoDaysAgo,
	)
	_, _ = sqlDB.Exec(
		`INSERT INTO plan_assignments(id, workspace_id, domain_id, version_id, store_id, fixture_id, from_at, to_at, exception_ref, status, row_version, created_at, updated_at)
		 VALUES('asg-sz-a01', 'default', 'default', 'pv-summer-v1', 'store-sz-ip', 'fix-sz-a01', '2027-03-01T00:00:00Z', '2027-06-30T23:59:59Z', 'EXC-SZ-PREM-01', 'active', 1, ?, ?)`,
		yesterday, yesterday,
	)
	_, _ = sqlDB.Exec(
		`INSERT INTO visit_schedules(id, workspace_id, domain_id, store_id, recurrence, timezone, next_at, executor_id, reviewer_id, status, row_version, created_at, updated_at)
		 VALUES('sch-sh-weekly', 'default', 'default', 'store-sh-cn', 'weekly', 'Asia/Shanghai', ?, 9004, 9002, 'active', 1, ?, ?)`,
		inThreeDays, twoDaysAgo, twoDaysAgo,
	)

	// 7. Seed demo photos (clean EXIF-stripped derivatives generated locally)
	_ = saveDemoPhoto(sqlDB, dataDir, "fil-demo-ovw", "east-china", "store-sh-cn", "changning_a01_overview.jpg", color.RGBA{242, 245, 248, 255}, color.RGBA{15, 118, 110, 255}, yesterday, yesterday)
	_ = saveDemoPhoto(sqlDB, dataDir, "fil-demo-err", "east-china", "store-sh-cn", "changning_l2s2_misplaced.jpg", color.RGBA{254, 243, 199, 255}, color.RGBA{217, 119, 6, 255}, yesterday, yesterday)
	_ = saveDemoPhoto(sqlDB, dataDir, "fil-demo-fix", "east-china", "store-sh-cn", "changning_l2s2_fixed.jpg", color.RGBA{236, 253, 245, 255}, color.RGBA{22, 163, 74, 255}, now, now)

	// 8. Seed completed demo Visit #1 at 上海长宁店:
	// 6 required slots: 4 pass (L1-S1, L1-S2, L2-S1, L3-S1), 1 fail/misplaced (L2-S2), 1 unverified/missing photo (L3-S2)
	// Raw compliance = 4 / 6 = 66.67% (6667 bp)
	_, err = sqlDB.Exec(
		`INSERT INTO visits(id, workspace_id, domain_id, assignment_id, plan_version_id, store_id, fixture_id, occurrence, executor_id, executor_name, reviewer_id, reviewer_name, due_at, status, submitted_at, reviewed_at, review_note, raw_applicable_slots, raw_passed_slots, raw_unverified_slots, raw_compliance_bp, pre_exemption_applicable_slots, pre_exemption_compliance_bp, post_fix_passed_slots, post_fix_compliance_bp, row_version, created_at, updated_at)
		 VALUES('visit-sh-001', 'default', 'default', 'asg-sh-a01', 'pv-summer-v1', 'store-sh-cn', 'fix-sh-a01', '2027-03-10', 9004, '蒋宁', 9002, '赵航', ?, 'completed', ?, ?, '已确认 L2-S2 摆错与 L3-S2 缺图，已生成整改单跟进', 6, 4, 1, 6667, 6, 6667, 4, 6667, 1, ?, ?)`,
		tomorrow, yesterday, yesterday, twoDaysAgo, yesterday,
	)
	if err != nil {
		return err
	}

	type chkSeed struct {
		id, slotKey, itemID, result, reason string
		target, actual                      int
		photoID                             string
	}
	checks := []chkSeed{
		{"chk-sh-1", "L1-S1", "item-sparkling", "pass", "", 7, 7, "fil-demo-ovw"},
		{"chk-sh-2", "L1-S2", "item-oolong", "pass", "", 7, 7, "fil-demo-ovw"},
		{"chk-sh-3", "L2-S1", "item-orange", "pass", "", 6, 6, "fil-demo-ovw"},
		{"chk-sh-4", "L2-S2", "item-latte", "fail", "misplaced", 6, 4, "fil-demo-err"},
		{"chk-sh-5", "L3-S1", "item-electrolyte", "pass", "", 7, 7, "fil-demo-ovw"},
		{"chk-sh-6", "L3-S2", "item-plumtea", "unverified", "missing_photo", 7, 7, ""},
	}
	for _, c := range checks {
		_, err = sqlDB.Exec(
			`INSERT INTO visit_checks(id, workspace_id, domain_id, visit_id, slot_key, item_id, target_facings, required, result, actual_facings, reason, status, row_version, created_at, updated_at)
			 VALUES(?, 'default', 'default', 'visit-sh-001', ?, ?, ?, 1, ?, ?, ?, 'verified', 1, ?, ?)`,
			c.id, c.slotKey, c.itemID, c.target, c.result, c.actual, c.reason, yesterday, yesterday,
		)
		if err != nil {
			return err
		}
		if c.photoID != "" {
			anns := `[]`
			if c.slotKey == "L2-S2" {
				anns = `[{"x":0.18,"y":0.32,"w":0.42,"h":0.36,"label":"生椰拿铁位置误摆了旧款咖啡"}]`
			}
			_, _ = sqlDB.Exec(
				`INSERT INTO photo_evidence(id, workspace_id, domain_id, check_id, file_id, kind, captured_at, captured_source, uploaded_at, exif_policy, annotations_json, row_version, created_at, updated_at)
				 VALUES(?, 'default', 'default', ?, ?, 'detail', ?, 'camera_exif', ?, 'stripped_on_derivative', ?, 1, ?, ?)`,
				"pho-"+c.id, c.id, c.photoID, yesterday, yesterday, anns, yesterday, yesterday,
			)
		}
	}

	// Issue #1 (L2-S2 misplaced): fix already submitted by 蒋宁 (9004), waiting for independent supervisor verification!
	_, _ = sqlDB.Exec(
		`INSERT INTO display_issues(id, workspace_id, domain_id, check_id, visit_id, store_id, owner_id, owner_name, due_at, reason, detail_note, status, fix_submitter_id, fix_submitter_name, fix_note, fix_evidence_file_id, replenishment_ref, row_version, created_at, updated_at)
		 VALUES('iss-sh-001', 'default', 'default', 'chk-sh-4', 'visit-sh-001', 'store-sh-cn', 9004, '蒋宁', ?, 'misplaced', 'L2-S2 生椰拿铁误摆其他饮品，仅 4 排面', 'pending_verify', 9004, '蒋宁', '已按标准图重置生椰拿铁 6 排面并补拍正面局部图', 'fil-demo-fix', '', 1, ?, ?)`,
		tomorrow, yesterday, now,
	)
	// Issue #2 (L3-S2 missing_photo): still open
	_, _ = sqlDB.Exec(
		`INSERT INTO display_issues(id, workspace_id, domain_id, check_id, visit_id, store_id, owner_id, owner_name, due_at, reason, detail_note, status, row_version, created_at, updated_at)
		 VALUES('iss-sh-002', 'default', 'default', 'chk-sh-6', 'visit-sh-001', 'store-sh-cn', 9004, '蒋宁', ?, 'missing_photo', '必查槽位 L3-S2 未上传现场照片，需补拍或提交豁免', 'open', 1, ?, ?)`,
		tomorrow, yesterday, yesterday,
	)

	// Pending HQ exemption demo on L3-S2
	_, _ = sqlDB.Exec(
		`INSERT INTO visit_exemptions(id, workspace_id, domain_id, check_id, visit_id, requester_id, requester_name, reason, status, row_version, created_at, updated_at)
		 VALUES('exm-sh-001', 'default', 'default', 'chk-sh-6', 'visit-sh-001', 9003, '钱悦', '该门店冷柜右侧立柱遮挡 L3-S2 局部，申请本期不适用豁免', 'pending', 1, ?, ?)`,
		yesterday, yesterday,
	)

	// 9. Seed active in-progress visit #2 at 苏州园区店 (for live photo capture demo)
	_, _ = sqlDB.Exec(
		`INSERT INTO visits(id, workspace_id, domain_id, assignment_id, plan_version_id, store_id, fixture_id, occurrence, executor_id, executor_name, reviewer_id, reviewer_name, due_at, status, row_version, created_at, updated_at)
		 VALUES('visit-sz-001', 'default', 'default', 'asg-sz-a01', 'pv-summer-v1', 'store-sz-ip', 'fix-sz-a01', '2027-03-12', 9006, '周明', 9002, '赵航', ?, 'in_progress', 1, ?, ?)`,
		inThreeDays, yesterday, now,
	)
	for _, p := range placements {
		_, _ = sqlDB.Exec(
			`INSERT INTO visit_checks(id, workspace_id, domain_id, visit_id, slot_key, item_id, target_facings, required, result, actual_facings, reason, status, row_version, created_at, updated_at)
			 VALUES(?, 'default', 'default', 'visit-sz-001', ?, ?, ?, 1, 'pending', ?, '', 'draft', 1, ?, ?)`,
			"chk-sz-"+p.slotKey, p.slotKey, p.itemID, p.facings, p.facings, yesterday, now,
		)
	}

	// 10. Seed CSV import templates
	_, _ = sqlDB.Exec(
		`INSERT OR IGNORE INTO templates(id, workspace_id, domain_id, code, name, kind, current_version, created_at, updated_at)
		 VALUES('tpl-stores-csv', 'default', 'default', 'TPL-STORES-CSV', '门店基础档案导入模板', 'import_csv', 1, ?, ?)`,
		now, now,
	)
	_, _ = sqlDB.Exec(
		`INSERT OR IGNORE INTO template_versions(id, template_id, version_no, schema_json, created_by, created_at)
		 VALUES('tpv-stores-1', 'tpl-stores-csv', 1, '{"columns":["code","name","store_type","region_id","region_name","timezone"]}', 9001, ?)`,
		now,
	)
	_, _ = sqlDB.Exec(
		`INSERT OR IGNORE INTO templates(id, workspace_id, domain_id, code, name, kind, current_version, created_at, updated_at)
		 VALUES('tpl-items-csv', 'default', 'default', 'TPL-ITEMS-CSV', '陈列商品尺寸导入模板', 'import_csv', 1, ?, ?)`,
		now, now,
	)
	_, _ = sqlDB.Exec(
		`INSERT OR IGNORE INTO template_versions(id, template_id, version_no, schema_json, created_by, created_at)
		 VALUES('tpv-items-1', 'tpl-items-csv', 1, '{"columns":["external_key","name","brand","category","width_mm","height_mm","depth_mm"]}', 9001, ?)`,
		now,
	)

	// 11. Seed initial audit event
	_, _ = sqlDB.Exec(
		`INSERT INTO audit_events(id, workspace_id, domain_id, entity_type, entity_id, action, actor_id, actor_name, after_json, reason, source, request_id, created_at)
		 VALUES('aud-seed-001', 'default', 'default', 'plan_version', 'pv-summer-v1', 'publish_plan', 9001, '白芷', '{"code":"PL-SUMMER-01","version":1,"status":"active"}', '演示数据初始化', 'seed', 'seed-init', ?)`,
		twoDaysAgo,
	)

	return nil
}
