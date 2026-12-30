package service

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/dootask/submittal/internal/pdfgen"
)

func (s *Service) SeedIfEmpty() error {
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM submittals`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	writeDummyPDF := func(fileName, title, watermark string, pages int, lines []string) (string, int64, string) {
		raw, sha := pdfgen.BuildWatermarkedPackagePDF(title, watermark, lines)
		full := filepath.Join(s.cfg.FilesDir, fileName)
		_ = os.WriteFile(full, raw, 0o644)
		return fileName, int64(len(raw)), sha
	}
	writePkgPDF := func(fileName, title, watermark string, lines []string) (string, string) {
		raw, sha := pdfgen.BuildWatermarkedPackagePDF(title, watermark, lines)
		full := filepath.Join(s.cfg.PackagesDir, fileName)
		_ = os.WriteFile(full, raw, 0o644)
		return fileName, sha
	}

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	tBase := time.Now().UTC().AddDate(0, 0, -10)
	ts := func(daysOffset int) string {
		return tBase.AddDate(0, 0, daysOffset).Format(time.RFC3339)
	}
	dayStr := func(daysFromNow int) string {
		return time.Now().UTC().AddDate(0, 0, daysFromNow).Format("2006-01-02")
	}

	// =========================================================================
	// 1. Mandatory PRD Seed: SUB-TH-260501-022
	// 防火门样品，专业建筑，版本 R2，适用 A1/A2 楼，审查人王工，条件“补充耐火检测报告”
	// =========================================================================
	res1, err := tx.Exec(`
INSERT INTO submittals(
	submittal_no, source_key, title, project_code, project_name, project_timezone,
	submittal_type, discipline, spec_section, specification, supplier,
	drawing_ref, drawing_status, applicable_zones, planned_use_date, deviation_notes,
	current_revision_id, current_revision_no, current_revision_code, status, formal_round_count,
	due_date, workday_clock_days, clock_started_at, clock_paused_at, clock_pause_reason, clock_paused_days,
	submitter_id, submitter_name, document_controller_id, document_controller_name,
	external_ref_system, external_ref_no, external_ref_version, version, created_at, updated_at
) VALUES(
	'SUB-TH-260501-022', 'SEED-SUB-022', '甲级钢质防火门样品报审', 'TH-2026', '天河智谷二期', 'Asia/Shanghai',
	'sample', 'architecture', 'GB 12955-2008 §5.3 / 建筑防火规范 6.5.1', 'GFM-1521-b5A1.50(甲级)-1（门扇厚55mm，镀锌钢板1.2mm）', '华安消防门业有限公司',
	'A-104 Rev.B', 'active', 'A1/A2 楼', ?, '五金闭门器改用国标一级液压闭门器，耐火极限维持1.5h',
	0, 2, 'R2', 'approved_with_conditions', 2,
	?, 4.5, ?, '', '', 1.0,
	101, '周明（总包技术员）', 102, '林雪（资料员）',
	'qms', 'QMS-INSP-2605-014', 'v2', 3, ?, ?
)`, dayStr(12), dayStr(3), ts(1), ts(0), ts(8))
	if err != nil {
		return err
	}
	sub1ID, _ := res1.LastInsertId()

	// R1 (revise_required)
	r1Res, _ := tx.Exec(`
INSERT INTO submittal_revisions(
	submittal_id, revision_no, revision_code, status, summary, deviation_notes,
	drawing_ref, drawing_status, applicable_zones, precheck_passed, precheck_notes,
	precheck_by, precheck_by_name, precheck_at, submitted_at, created_by, created_by_name, created_at, updated_at
) VALUES(?,1,'R1','revise_required','初版防火门样品报审','门框填充珍珠岩密度参数待补充','A-104 Rev.A','active','A1/A2 楼',1,'资料完整，通过预检',102,'林雪（资料员）',?,?,101,'周明（总包技术员）',?,?)`,
		sub1ID, ts(1), ts(1), ts(0), ts(3))
	r1ID, _ := r1Res.LastInsertId()

	// R2 (approved_with_conditions)
	r2Res, _ := tx.Exec(`
INSERT INTO submittal_revisions(
	submittal_id, revision_no, revision_code, status, summary, deviation_notes,
	drawing_ref, drawing_status, applicable_zones, precheck_passed, precheck_notes,
	precheck_by, precheck_by_name, precheck_at, submitted_at, approved_at, created_by, created_by_name, created_at, updated_at
) VALUES(?,2,'R2','approved_with_conditions','按R1意见更新闭门器选型及门框节点详图','五金闭门器改用国标一级液压闭门器，耐火极限维持1.5h','A-104 Rev.B','active','A1/A2 楼',1,'图纸版本A-104 Rev.B核验有效，页数与清单一致',102,'林雪（资料员）',?,?,?,101,'周明（总包技术员）',?,?)`,
		sub1ID, ts(4), ts(5), ts(8), ts(4), ts(8))
	r2ID, _ := r2Res.LastInsertId()
	_, _ = tx.Exec(`UPDATE submittals SET current_revision_id = ? WHERE id = ?`, r2ID, sub1ID)

	fn1, sz1, sha1 := writeDummyPDF("seed_sub022_r2_spec.pdf", "SUB-TH-260501-022 R2 Fire Door Sample Spec", "SAMPLE SUBMITTAL R2", 18, []string{
		"Submittal: SUB-TH-260501-022 (R2)",
		"Item: Class A Steel Fire Door Sample",
		"Zones: A1 / A2 Building",
		"Drawing Ref: A-104 Rev.B",
		"Spec: GB 12955-2008 5.3",
	})
	f1Res, _ := tx.Exec(`
INSERT INTO document_files(submittal_id, revision_id, file_category, original_name, stored_path, mime_type, size_bytes, page_count, sha256, is_superseded, uploaded_by, uploaded_by_name, created_at)
VALUES(?,?,'submittal_doc','防火门样品技术说明书_R2.pdf',?,'application/pdf',?,18,?,0,101,'周明（总包技术员）',?)`,
		sub1ID, r2ID, fn1, sz1, sha1, ts(4))
	f1ID, _ := f1Res.LastInsertId()

	fn2, sz2, sha2 := writeDummyPDF("seed_sub022_r2_detail.pdf", "SUB-TH-260501-022 R2 Door Schedule Detail", "SHOP DETAIL R2", 6, []string{
		"A1/A2 Door Frame Anchor Details",
		"Firestop Sealant & Hardware List",
	})
	_, _ = tx.Exec(`
INSERT INTO document_files(submittal_id, revision_id, file_category, original_name, stored_path, mime_type, size_bytes, page_count, sha256, is_superseded, uploaded_by, uploaded_by_name, created_at)
VALUES(?,?,'drawing','A1-A2防火门节点深化图_R2.pdf',?,'application/pdf',?,6,?,0,101,'周明（总包技术员）',?)`,
		sub1ID, r2ID, fn2, sz2, sha2, ts(4))

	// R2 Review Route & Steps (王工 + 设计院并行 -> 业主确认)
	rt1Res, _ := tx.Exec(`
INSERT INTO review_routes(submittal_id, revision_id, name, mode, parallel_threshold, status, started_at, completed_at, created_at)
VALUES(?,?,'建筑专业样品双审会签','hybrid',0,'approved_with_conditions',?,?,?)`, sub1ID, r2ID, ts(5), ts(8), ts(5))
	rt1ID, _ := rt1Res.LastInsertId()

	st1Res, _ := tx.Exec(`
INSERT INTO review_steps(route_id, submittal_id, revision_id, step_order, step_mode, role_name, reviewer_id, reviewer_name, status, decision, decision_notes, decided_at, due_date, created_at)
VALUES(?,?,?,1,'parallel','supervisor',201,'王工','approved_with_conditions','approved_with_conditions','样品工艺与五金安装满足A1/A2防火分区要求，须补充最新第三方耐火检测报告后方可发行',?,?,?)`,
		rt1ID, sub1ID, r2ID, ts(7), dayStr(2), ts(5))
	st1ID, _ := st1Res.LastInsertId()

	_, _ = tx.Exec(`
INSERT INTO review_steps(route_id, submittal_id, revision_id, step_order, step_mode, role_name, reviewer_id, reviewer_name, status, decision, decision_notes, decided_at, due_date, created_at)
VALUES(?,?,?,1,'parallel','designer',202,'陈建华（建筑设计）','approved','approved','门扇尺寸与A-104 Rev.B洞口一致，同意选用',?,?,?)`,
		rt1ID, sub1ID, r2ID, ts(7), dayStr(2), ts(5))

	_, _ = tx.Exec(`
INSERT INTO review_steps(route_id, submittal_id, revision_id, step_order, step_mode, role_name, reviewer_id, reviewer_name, status, decision, decision_notes, decided_at, due_date, created_at)
VALUES(?,?,?,2,'serial','owner',203,'刘海涛（业主代表）','approved_with_conditions','approved_with_conditions','同意按监理意见有条件批准，闭环耐火报告后正式分发现场',?,?,?)`,
		rt1ID, sub1ID, r2ID, ts(8), dayStr(3), ts(5))

	// Page comment on R2
	_, _ = tx.Exec(`
INSERT INTO comments(submittal_id, revision_id, review_step_id, document_file_id, page_number, category, content, author_id, author_name, resolved, created_at)
VALUES(?,?,?,?,12,'compliance','第12页耐火性能汇总表所引检测报告有效期已临近，请随条件项补交2026年度型式检验原件扫描件',201,'王工',0,?)`,
		sub1ID, r2ID, st1ID, f1ID, ts(7))

	// Open condition: 补充耐火检测报告
	_, _ = tx.Exec(`
INSERT INTO conditions(submittal_id, revision_id, review_step_id, title, description, owner_id, owner_name, due_date, status, created_at)
VALUES(?,?,?,'补充耐火检测报告','须上传国家防火建筑材料质量检验检测中心出具的甲级钢质防火门1.5h耐火型式检测报告，或填写现场见证取样复检记录编号。',101,'周明（总包技术员）',?,'open',?)`,
		sub1ID, r2ID, st1ID, dayStr(3), ts(7))

	// Events for SUB-TH-260501-022
	_, _ = tx.Exec(`INSERT INTO review_events(submittal_id, revision_id, event_type, actor_id, actor_name, summary, payload_json, created_at) VALUES(?,?,'revision_created',101,'周明（总包技术员）','创建 R2 修订版：更新闭门器选型与门框详图','{}',?)`, sub1ID, r2ID, ts(4))
	_, _ = tx.Exec(`INSERT INTO review_events(submittal_id, revision_id, event_type, actor_id, actor_name, summary, payload_json, created_at) VALUES(?,?,'precheck_passed',102,'林雪（资料员）','资料完整性预检通过（A-104 Rev.B 有效，附件2份共24页）','{}',?)`, sub1ID, r2ID, ts(4))
	_, _ = tx.Exec(`INSERT INTO review_events(submittal_id, revision_id, event_type, actor_id, actor_name, summary, payload_json, created_at) VALUES(?,?,'review_decision',201,'王工','建筑专业审查结论：有条件批准，新增条件“补充耐火检测报告”','{}',?)`, sub1ID, r2ID, ts(7))
	_ = r1ID

	// =========================================================================
	// 2. SUB-TH-260422-015: 单元式玻璃幕墙材料报审 (R3 distributed + R2 superseded!)
	// =========================================================================
	res2, err := tx.Exec(`
INSERT INTO submittals(
	submittal_no, source_key, title, project_code, project_name, project_timezone,
	submittal_type, discipline, spec_section, specification, supplier,
	drawing_ref, drawing_status, applicable_zones, planned_use_date, deviation_notes,
	current_revision_id, current_revision_no, current_revision_code, status, formal_round_count,
	due_date, workday_clock_days, clock_started_at, submitter_id, submitter_name,
	document_controller_id, document_controller_name, version, created_at, updated_at
) VALUES(
	'SUB-TH-260422-015', 'SEED-SUB-015', '单元式玻璃幕墙铝型材及中空Low-E玻璃报审', 'TH-2026', '天河智谷二期', 'Asia/Shanghai',
	'material', 'facade', 'JGJ 102-2003 / 幕墙规范 §4.2', '6063-T6阳极氧化铝型材 + 8+12A+8双银Low-E钢化中空玻璃', '南玻幕墙工程有限公司',
	'FA-201 Rev.C', 'active', 'A1 塔楼 5-28 层外立面', ?, '无实质偏离，热工K值由1.8优化至1.65 W/(m²·K)',
	0, 3, 'R3', 'distributed', 2,
	?, 5.0, ?, 103, '孙浩（幕墙分包）', 102, '林雪（资料员）', 4, ?, ?
)`, dayStr(5), dayStr(-2), ts(0), ts(0), ts(9))
	if err != nil {
		return err
	}
	sub2ID, _ := res2.LastInsertId()

	pkg2R2Name, pkg2R2SHA := writePkgPDF("seed_sub015_r2_pkg.pdf", "SUB-TH-260422-015 R2 Facade Material", "SUPERSEDED | SUB-TH-260422-015 R2", []string{"Superseded revision R2"})
	pkg2R3Name, pkg2R3SHA := writePkgPDF("seed_sub015_r3_pkg.pdf", "SUB-TH-260422-015 R3 Facade Material", "CONTROLLED ISSUE | SUB-TH-260422-015 R3 | TH-2026", []string{
		"Submittal: SUB-TH-260422-015 Revision R3",
		"Project: TH-2026",
		"Zones: A1 Tower L5-L28 Facade",
		"Drawing Ref: FA-201 Rev.C",
		"Status: DISTRIBUTED (ACTIVE)",
	})

	s2r2Res, _ := tx.Exec(`
INSERT INTO submittal_revisions(
	submittal_id, revision_no, revision_code, status, summary, drawing_ref, drawing_status, applicable_zones,
	package_sha256, package_file_path, precheck_passed, precheck_by, precheck_by_name, precheck_at,
	submitted_at, approved_at, distributed_at, superseded_at, created_by, created_by_name, created_at, updated_at
) VALUES(?,2,'R2','superseded','R2 已分发版本（已被 R3 替代失效）','FA-201 Rev.B','active','A1 塔楼 5-28 层外立面',?,?,1,102,'林雪（资料员）',?,?,?,?,?,103,'孙浩（幕墙分包）',?,?)`,
		sub2ID, pkg2R2SHA, pkg2R2Name, ts(1), ts(2), ts(4), ts(5), ts(9), ts(1), ts(9))
	s2r2ID, _ := s2r2Res.LastInsertId()

	s2r3Res, _ := tx.Exec(`
INSERT INTO submittal_revisions(
	submittal_id, revision_no, revision_code, status, summary, drawing_ref, drawing_status, applicable_zones,
	package_sha256, package_file_path, precheck_passed, precheck_by, precheck_by_name, precheck_at,
	submitted_at, approved_at, distributed_at, created_by, created_by_name, created_at, updated_at
) VALUES(?,3,'R3','distributed','更新热工复核报告并升版至 FA-201 Rev.C，正式受控发行','FA-201 Rev.C','active','A1 塔楼 5-28 层外立面',?,?,1,102,'林雪（资料员）',?,?,?,?,103,'孙浩（幕墙分包）',?,?)`,
		sub2ID, pkg2R3SHA, pkg2R3Name, ts(6), ts(7), ts(8), ts(9), ts(6), ts(9))
	s2r3ID, _ := s2r3Res.LastInsertId()

	_, _ = tx.Exec(`UPDATE submittal_revisions SET superseded_by_revision_id = ? WHERE id = ?`, s2r3ID, s2r2ID)
	_, _ = tx.Exec(`UPDATE submittals SET current_revision_id = ? WHERE id = ?`, s2r3ID, sub2ID)

	fn2a, sz2a, sha2a := writeDummyPDF("seed_sub015_r2_doc.pdf", "SUB-TH-260422-015 R2 Glass Report", "SUPERSEDED R2", 12, []string{"Old R2 facade material submittal"})
	_, _ = tx.Exec(`INSERT INTO document_files(submittal_id, revision_id, file_category, original_name, stored_path, mime_type, size_bytes, page_count, sha256, is_superseded, uploaded_by, uploaded_by_name, created_at) VALUES(?,?,'submittal_doc','幕墙玻璃型材报审册_R2.pdf',?,'application/pdf',?,12,?,1,103,'孙浩（幕墙分包）',?)`,
		sub2ID, s2r2ID, fn2a, sz2a, sha2a, ts(1))
	fn2b, sz2b, sha2b := writeDummyPDF("seed_sub015_r3_doc.pdf", "SUB-TH-260422-015 R3 Glass Report", "CONTROLLED R3", 22, []string{"Active R3 facade material submittal", "Thermal K=1.65"})
	_, _ = tx.Exec(`INSERT INTO document_files(submittal_id, revision_id, file_category, original_name, stored_path, mime_type, size_bytes, page_count, sha256, is_superseded, uploaded_by, uploaded_by_name, created_at) VALUES(?,?,'test_report','幕墙型材及热工复核报告_R3.pdf',?,'application/pdf',?,22,?,0,103,'孙浩（幕墙分包）',?)`,
		sub2ID, s2r3ID, fn2b, sz2b, sha2b, ts(6))

	// Superseded distribution set R2 + Active distribution set R3
	_, _ = tx.Exec(`INSERT INTO distribution_sets(submittal_id, revision_id, revision_code, watermark_text, package_sha256, package_path, recipient_scope, recipients_json, distributed_by, distributed_by_name, distributed_at, is_active) VALUES(?,?,'R2','CONTROLLED ISSUE | SUB-TH-260422-015 R2',?,?,'TH-2026','[{"userId":103,"name":"孙浩（幕墙分包）","org":"南玻幕墙","role":"分包技术"}]',102,'林雪（资料员）',?,0)`,
		sub2ID, s2r2ID, pkg2R2SHA, pkg2R2Name, ts(5))
	ds2Res, _ := tx.Exec(`INSERT INTO distribution_sets(submittal_id, revision_id, revision_code, watermark_text, package_sha256, package_path, recipient_scope, recipients_json, distributed_by, distributed_by_name, distributed_at, is_active) VALUES(?,?,'R3','CONTROLLED ISSUE | SUB-TH-260422-015 R3 | TH-2026',?,?,'TH-2026','[{"userId":103,"name":"孙浩（幕墙分包）","org":"南玻幕墙","role":"分包技术"},{"userId":104,"name":"赵磊（现场施工员）","org":"中建总包","role":"现场执行"}]',102,'林雪（资料员）',?,1)`,
		sub2ID, s2r3ID, pkg2R3SHA, pkg2R3Name, ts(9))
	ds2ID, _ := ds2Res.LastInsertId()
	_, _ = tx.Exec(`INSERT INTO acknowledgements(distribution_set_id, submittal_id, revision_id, recipient_id, recipient_name, recipient_org, project_code, acknowledged_at, notes) VALUES(?,?,?,?,?,?,?,?,?)`,
		ds2ID, sub2ID, s2r3ID, 103, "孙浩（幕墙分包）", "南玻幕墙工程有限公司", "TH-2026", ts(9), "已签收R3受控版本，现场已撤回R2旧图")
	_, _ = tx.Exec(`INSERT INTO review_events(submittal_id, revision_id, event_type, actor_id, actor_name, summary, payload_json, created_at) VALUES(?,?,'distributed',102,'林雪（资料员）','发行 R3 带水印受控包，R2 自动标记失效','{}',?)`, sub2ID, s2r3ID, ts(9))

	// =========================================================================
	// 3. SUB-TH-260428-019: 屋面变频冷水机组设备选型 (under_review, parallel review)
	// =========================================================================
	res3, err := tx.Exec(`
INSERT INTO submittals(
	submittal_no, source_key, title, project_code, project_name, project_timezone,
	submittal_type, discipline, spec_section, specification, supplier,
	drawing_ref, drawing_status, applicable_zones, planned_use_date, deviation_notes,
	current_revision_id, current_revision_no, current_revision_code, status, formal_round_count,
	due_date, workday_clock_days, clock_started_at, submitter_id, submitter_name,
	document_controller_id, document_controller_name, version, created_at, updated_at
) VALUES(
	'SUB-TH-260428-019', 'SEED-SUB-019', '屋面磁悬浮变频冷水机组设备选型报审', 'TH-2026', '天河智谷二期', 'Asia/Shanghai',
	'equipment', 'mep', 'GB 50736-2012 暖通规范 §8.2', '制冷量 1758kW / COP 6.35 / IPLV 9.82，配减振基座', '江森暖通设备有限公司',
	'M-302 Rev.A', 'active', 'A2 屋面制冷机房', ?, '机组外形长度缩短120mm，检修通道满足≥1.2m',
	0, 1, 'R1', 'under_review', 1,
	?, 2.5, ?, 105, '马涛（机电工程师）', 102, '林雪（资料员）', 2, ?, ?
)`, dayStr(18), dayStr(1), ts(6), ts(5), ts(7))
	if err != nil {
		return err
	}
	sub3ID, _ := res3.LastInsertId()
	s3r1Res, _ := tx.Exec(`
INSERT INTO submittal_revisions(submittal_id, revision_no, revision_code, status, summary, drawing_ref, drawing_status, applicable_zones, precheck_passed, precheck_by, precheck_by_name, precheck_at, submitted_at, created_by, created_by_name, created_at, updated_at)
VALUES(?,1,'R1','under_review','屋面冷机首版选型及能效曲线报审','M-302 Rev.A','active','A2 屋面制冷机房',1,102,'林雪（资料员）',?,?,105,'马涛（机电工程师）',?,?)`,
		sub3ID, ts(6), ts(6), ts(5), ts(7))
	s3r1ID, _ := s3r1Res.LastInsertId()
	_, _ = tx.Exec(`UPDATE submittals SET current_revision_id = ? WHERE id = ?`, s3r1ID, sub3ID)

	fn3, sz3, sha3 := writeDummyPDF("seed_sub019_r1_chiller.pdf", "SUB-TH-260428-019 R1 Chiller Selection", "UNDER REVIEW R1", 14, []string{"Magnetic Bearing Chiller 1758kW", "AHRI Certified Performance Curve"})
	_, _ = tx.Exec(`INSERT INTO document_files(submittal_id, revision_id, file_category, original_name, stored_path, mime_type, size_bytes, page_count, sha256, is_superseded, uploaded_by, uploaded_by_name, created_at) VALUES(?,?,'submittal_doc','磁悬浮冷水机组选型计算书_R1.pdf',?,'application/pdf',?,14,?,0,105,'马涛（机电工程师）',?)`,
		sub3ID, s3r1ID, fn3, sz3, sha3, ts(5))

	rt3Res, _ := tx.Exec(`INSERT INTO review_routes(submittal_id, revision_id, name, mode, parallel_threshold, status, started_at, created_at) VALUES(?,?,'机电设备串并行审查路线','hybrid',0,'in_progress',?,?)`, sub3ID, s3r1ID, ts(6), ts(6))
	rt3ID, _ := rt3Res.LastInsertId()
	_, _ = tx.Exec(`INSERT INTO review_steps(route_id, submittal_id, revision_id, step_order, step_mode, role_name, reviewer_id, reviewer_name, status, due_date, created_at) VALUES(?,?,?,1,'parallel','supervisor',201,'王工','active',?,?)`, rt3ID, sub3ID, s3r1ID, dayStr(1), ts(6))
	_, _ = tx.Exec(`INSERT INTO review_steps(route_id, submittal_id, revision_id, step_order, step_mode, role_name, reviewer_id, reviewer_name, status, due_date, created_at) VALUES(?,?,?,1,'parallel','designer',204,'吴敏（暖通设计）','active',?,?)`, rt3ID, sub3ID, s3r1ID, dayStr(1), ts(6))
	_, _ = tx.Exec(`INSERT INTO review_steps(route_id, submittal_id, revision_id, step_order, step_mode, role_name, reviewer_id, reviewer_name, status, due_date, created_at) VALUES(?,?,?,2,'serial','owner',203,'刘海涛（业主代表）','pending',?,?)`, rt3ID, sub3ID, s3r1ID, dayStr(3), ts(6))
	_, _ = tx.Exec(`INSERT INTO review_events(submittal_id, revision_id, event_type, actor_id, actor_name, summary, payload_json, created_at) VALUES(?,?,'submitted_for_review',105,'马涛（机电工程师）','已进入第1轮正式审查（第1步：监理与设计并行会签）','{}',?)`, sub3ID, s3r1ID, ts(6))

	// =========================================================================
	// 4. SUB-TH-260502-025: B1 机房高压细水雾管网深化图 (precheck - missing hydraulic calc)
	// =========================================================================
	res4, err := tx.Exec(`
INSERT INTO submittals(
	submittal_no, source_key, title, project_code, project_name, project_timezone,
	submittal_type, discipline, spec_section, specification, supplier,
	drawing_ref, drawing_status, applicable_zones, planned_use_date, deviation_notes,
	current_revision_id, current_revision_no, current_revision_code, status, formal_round_count,
	due_date, workday_clock_days, submitter_id, submitter_name,
	document_controller_id, document_controller_name, version, created_at, updated_at
) VALUES(
	'SUB-TH-260502-025', 'SEED-SUB-025', 'B1 变配电室高压细水雾管网深化图报审', 'TH-2026', '天河智谷二期', 'Asia/Shanghai',
	'shop_drawing', 'fire', 'GB 50898-2013 细水雾灭火规范 §3.4', '316L 不锈钢无缝管 DN25-DN50，工作压力 10MPa', '鼎安消防工程公司',
	'FP-B1-08 Rev.A', 'active', 'B1 地下室变配电室', ?, '局部避让电缆桥架标高上调150mm',
	0, 1, 'R1', 'precheck', 0,
	?, 0, 106, '许强（消防深化）', 102, '林雪（资料员）', 1, ?, ?
)`, dayStr(10), dayStr(4), ts(8), ts(9))
	if err != nil {
		return err
	}
	sub4ID, _ := res4.LastInsertId()
	s4r1Res, _ := tx.Exec(`
INSERT INTO submittal_revisions(submittal_id, revision_no, revision_code, status, summary, drawing_ref, drawing_status, applicable_zones, precheck_passed, precheck_notes, precheck_by, precheck_by_name, precheck_at, created_by, created_by_name, created_at, updated_at)
VALUES(?,1,'R1','precheck','待补齐水力计算复核表后重新预检','FP-B1-08 Rev.A','active','B1 地下室变配电室',0,'缺少第三方水力计算复核报告（退回预检，不计入正式审查轮次）',102,'林雪（资料员）',?,106,'许强（消防深化）',?,?)`,
		sub4ID, ts(9), ts(8), ts(9))
	s4r1ID, _ := s4r1Res.LastInsertId()
	_, _ = tx.Exec(`UPDATE submittals SET current_revision_id = ? WHERE id = ?`, s4r1ID, sub4ID)
	fn4, sz4, sha4 := writeDummyPDF("seed_sub025_r1_mist.pdf", "SUB-TH-260502-025 R1 Water Mist Shop Drawing", "PRECHECK R1", 8, []string{"B1 Transformer Room High-Pressure Water Mist Piping"})
	_, _ = tx.Exec(`INSERT INTO document_files(submittal_id, revision_id, file_category, original_name, stored_path, mime_type, size_bytes, page_count, sha256, is_superseded, uploaded_by, uploaded_by_name, created_at) VALUES(?,?,'drawing','B1细水雾管网深化图_R1.pdf',?,'application/pdf',?,8,?,0,106,'许强（消防深化）',?)`,
		sub4ID, s4r1ID, fn4, sz4, sha4, ts(8))
	_, _ = tx.Exec(`INSERT INTO review_events(submittal_id, revision_id, event_type, actor_id, actor_name, summary, payload_json, created_at) VALUES(?,?,'precheck_rejected',102,'林雪（资料员）','资料预检缺项退回：缺少水力计算复核报告（未占用正式审查轮次）','{}',?)`, sub4ID, s4r1ID, ts(9))

	// =========================================================================
	// 5. SUB-TH-260418-011: 地下室抗浮锚杆施工方案 (distributed, first-pass approved)
	// =========================================================================
	res5, err := tx.Exec(`
INSERT INTO submittals(
	submittal_no, source_key, title, project_code, project_name, project_timezone,
	submittal_type, discipline, spec_section, specification, supplier,
	drawing_ref, drawing_status, applicable_zones, planned_use_date, deviation_notes,
	current_revision_id, current_revision_no, current_revision_code, status, formal_round_count,
	due_date, workday_clock_days, clock_started_at, submitter_id, submitter_name,
	document_controller_id, document_controller_name, version, created_at, updated_at
) VALUES(
	'SUB-TH-260418-011', 'SEED-SUB-011', 'A1/A2 地下室抗浮锚杆专项施工方案', 'TH-2026', '天河智谷二期', 'Asia/Shanghai',
	'plan', 'structure', 'GB 50007-2011 地基基础规范 §6.8', 'HRB400 3Φ28 精轧螺纹钢，抗拔承载力特征值 320kN', '中建岩土工程分公司',
	'S-009 Rev.B', 'active', 'A1/A2 地下室底板区', ?, '无偏离，采用全套管跟进成孔工艺',
	0, 1, 'R1', 'distributed', 1,
	?, 3.0, ?, 107, '高翔（总工办）', 102, '林雪（资料员）', 3, ?, ?
)`, dayStr(-3), dayStr(-4), ts(0), ts(0), ts(4))
	if err != nil {
		return err
	}
	sub5ID, _ := res5.LastInsertId()
	pkg5Name, pkg5SHA := writePkgPDF("seed_sub011_r1_pkg.pdf", "SUB-TH-260418-011 R1 Anchor Plan", "CONTROLLED ISSUE | SUB-TH-260418-011 R1 | TH-2026", []string{
		"Submittal: SUB-TH-260418-011 R1",
		"Approved first-pass without conditions",
	})
	s5r1Res, _ := tx.Exec(`
INSERT INTO submittal_revisions(submittal_id, revision_no, revision_code, status, summary, drawing_ref, drawing_status, applicable_zones, package_sha256, package_file_path, precheck_passed, precheck_by, precheck_by_name, precheck_at, submitted_at, approved_at, distributed_at, created_by, created_by_name, created_at, updated_at)
VALUES(?,1,'R1','distributed','首次审查一次通过并受控发行','S-009 Rev.B','active','A1/A2 地下室底板区',?,?,1,102,'林雪（资料员）',?,?,?,?,107,'高翔（总工办）',?,?)`,
		sub5ID, pkg5SHA, pkg5Name, ts(1), ts(1), ts(3), ts(4), ts(0), ts(4))
	s5r1ID, _ := s5r1Res.LastInsertId()
	_, _ = tx.Exec(`UPDATE submittals SET current_revision_id = ? WHERE id = ?`, s5r1ID, sub5ID)
	ds5Res, _ := tx.Exec(`INSERT INTO distribution_sets(submittal_id, revision_id, revision_code, watermark_text, package_sha256, package_path, recipient_scope, recipients_json, distributed_by, distributed_by_name, distributed_at, is_active) VALUES(?,?,'R1','CONTROLLED ISSUE | SUB-TH-260418-011 R1 | TH-2026',?,?,'TH-2026','[{"userId":107,"name":"高翔（总工办）","org":"总包项目部","role":"方案编制"}]',102,'林雪（资料员）',?,1)`,
		sub5ID, s5r1ID, pkg5SHA, pkg5Name, ts(4))
	ds5ID, _ := ds5Res.LastInsertId()
	_, _ = tx.Exec(`INSERT INTO acknowledgements(distribution_set_id, submittal_id, revision_id, recipient_id, recipient_name, recipient_org, project_code, acknowledged_at, notes) VALUES(?,?,?,?,?,?,?,?,?)`,
		ds5ID, sub5ID, s5r1ID, 107, "高翔（总工办）", "总包项目部", "TH-2026", ts(4), "已交底至岩土施工班组")

	// =========================================================================
	// 6. SUB-BY-260504-028: 白云枢纽站大体积混凝土温控方法声明 (revise_required + clock paused)
	// =========================================================================
	res6, err := tx.Exec(`
INSERT INTO submittals(
	submittal_no, source_key, title, project_code, project_name, project_timezone,
	submittal_type, discipline, spec_section, specification, supplier,
	drawing_ref, drawing_status, applicable_zones, planned_use_date, deviation_notes,
	current_revision_id, current_revision_no, current_revision_code, status, formal_round_count,
	due_date, workday_clock_days, clock_started_at, clock_paused_at, clock_pause_reason, clock_paused_days,
	submitter_id, submitter_name, document_controller_id, document_controller_name, version, created_at, updated_at
) VALUES(
	'SUB-BY-260504-028', 'SEED-SUB-028', '核心筒筏板大体积混凝土温控监测方法声明', 'BY-2026', '白云综合枢纽工程', 'Asia/Shanghai',
	'method_statement', 'civil', 'GB 50496-2018 大体积混凝土规范 §5.4', 'C45P8 低热矿渣水泥，冷却水管间距 1.2m，无线测温传感器 48 点', '广建混凝土材料中心',
	'ST-112 Rev.A', 'active', '核心筒基础筏板（厚3.2m）', ?, '内表温差控制目标 ≤22℃（严于国标25℃）',
	0, 2, 'R2', 'revise_required', 2,
	?, 3.5, ?, ?, '等待第三方试验室60d绝热温升配合比复测报告', 1.5,
	108, '郑伟（土建总工）', 102, '林雪（资料员）', 2, ?, ?
)`, dayStr(6), dayStr(-1), ts(3), ts(8), ts(3), ts(8))
	if err != nil {
		return err
	}
	sub6ID, _ := res6.LastInsertId()
	s6r2Res, _ := tx.Exec(`
INSERT INTO submittal_revisions(submittal_id, revision_no, revision_code, status, summary, drawing_ref, drawing_status, applicable_zones, precheck_passed, precheck_by, precheck_by_name, precheck_at, submitted_at, created_by, created_by_name, created_at, updated_at)
VALUES(?,2,'R2','revise_required','并行审查中结构监理提出补充降温应急预案，退回修订','ST-112 Rev.A','active','核心筒基础筏板（厚3.2m）',1,102,'林雪（资料员）',?,?,108,'郑伟（土建总工）',?,?)`,
		sub6ID, ts(4), ts(5), ts(4), ts(8))
	s6r2ID, _ := s6r2Res.LastInsertId()
	_, _ = tx.Exec(`UPDATE submittals SET current_revision_id = ? WHERE id = ?`, s6r2ID, sub6ID)

	// Add a closed condition on SUB-TH-260418-011 so AvgConditionClosureHours metric is populated realistically
	sumHash := sha256.Sum256([]byte("seed-closed-cond"))
	_ = hex.EncodeToString(sumHash[:])
	_, _ = tx.Exec(`
INSERT INTO conditions(submittal_id, revision_id, review_step_id, title, description, owner_id, owner_name, due_date, status, field_record_ref, closure_notes, closed_by, closed_by_name, closed_at, created_at)
VALUES(?,?,0,'补充抗浮锚杆拉拔试验见证记录','首排3根试验锚杆须由监理旁站并留存现场拉拔记录编号',107,'高翔（总工办）',?,'closed','FIELD-ANCHOR-260420-03','已完成3根抗拔试验，峰值荷载640kN无位移突变',201,'王工',?,?)`,
		sub5ID, s5r1ID, dayStr(-5), ts(3), ts(1))

	_, _ = tx.Exec(`INSERT INTO review_events(submittal_id, revision_id, event_type, actor_id, actor_name, summary, payload_json, created_at) VALUES(?,?,'clock_paused',201,'王工','工作日时钟已暂停：等待第三方试验室60d绝热温升配合比复测报告','{}',?)`, sub6ID, s6r2ID, ts(8))

	_ = fmt.Sprintf("seeded %d records", 6)
	return tx.Commit()
}
