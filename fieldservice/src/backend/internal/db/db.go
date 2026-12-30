package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

func Open(dbPath string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create db dir: %w", err)
	}
	dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)", dbPath)
	database, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	database.SetMaxOpenConns(1)
	database.SetMaxIdleConns(1)

	if _, err := database.Exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;`); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("apply pragmas: %w", err)
	}

	if err := migrate(database); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return database, nil
}

func JournalMode(database *sql.DB) string {
	var mode string
	_ = database.QueryRow(`PRAGMA journal_mode;`).Scan(&mode)
	return mode
}

func migrate(database *sql.DB) error {
	schema := `
CREATE TABLE IF NOT EXISTS service_orders (
	id TEXT PRIMARY KEY,
	order_no TEXT NOT NULL UNIQUE,
	source_key TEXT DEFAULT '',
	template_code TEXT DEFAULT '',
	title TEXT NOT NULL,
	customer_name TEXT NOT NULL,
	customer_contact TEXT NOT NULL DEFAULT '',
	customer_phone TEXT NOT NULL DEFAULT '',
	site_name TEXT NOT NULL,
	site_address TEXT NOT NULL DEFAULT '',
	equipment_code TEXT NOT NULL,
	equipment_name TEXT NOT NULL DEFAULT '',
	service_type TEXT NOT NULL CHECK(service_type IN ('install','inspect','repair','followup')),
	priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
	sla_hours REAL NOT NULL DEFAULT 4,
	sla_due_at TEXT NOT NULL,
	timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
	required_skills_json TEXT NOT NULL DEFAULT '[]',
	safety_prereqs_json TEXT NOT NULL DEFAULT '[]',
	status TEXT NOT NULL DEFAULT 'draft',
	version INTEGER NOT NULL DEFAULT 1,
	project_owner_id INTEGER NOT NULL DEFAULT 0,
	project_owner_name TEXT NOT NULL DEFAULT '',
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_tasks (
	id TEXT PRIMARY KEY,
	order_id TEXT NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
	task_no TEXT NOT NULL UNIQUE,
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN (
		'draft','assigned','en_route','on_site','working','pending_customer','completed','cancelled','revisit_required'
	)),
	version INTEGER NOT NULL DEFAULT 1,
	primary_tech_id INTEGER NOT NULL DEFAULT 0,
	primary_tech_name TEXT NOT NULL DEFAULT '',
	scheduled_start_at TEXT NOT NULL DEFAULT '',
	scheduled_end_at TEXT NOT NULL DEFAULT '',
	depart_at TEXT NOT NULL DEFAULT '',
	arrival_at TEXT NOT NULL DEFAULT '',
	leave_at TEXT NOT NULL DEFAULT '',
	checkin_trust TEXT NOT NULL DEFAULT 'none' CHECK(checkin_trust IN ('none','high','low')),
	low_trust_reason TEXT NOT NULL DEFAULT '',
	fallback_method TEXT NOT NULL DEFAULT 'none' CHECK(fallback_method IN ('none','photo','customer_otp')),
	extra_work_suggestion TEXT NOT NULL DEFAULT '',
	parent_task_id TEXT NOT NULL DEFAULT '',
	is_revisit INTEGER NOT NULL DEFAULT 0,
	cancel_reason TEXT NOT NULL DEFAULT '',
	sla_escalated_at TEXT NOT NULL DEFAULT '',
	sla_muted_until TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assignments (
	id TEXT PRIMARY KEY,
	task_id TEXT NOT NULL REFERENCES order_tasks(id) ON DELETE CASCADE,
	order_id TEXT NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
	tech_id INTEGER NOT NULL,
	tech_name TEXT NOT NULL,
	role TEXT NOT NULL DEFAULT 'primary' CHECK(role IN ('primary','assistant')),
	active INTEGER NOT NULL DEFAULT 1,
	assigned_by INTEGER NOT NULL DEFAULT 0,
	assigned_by_name TEXT NOT NULL DEFAULT '',
	reassign_reason TEXT NOT NULL DEFAULT '',
	assigned_at TEXT NOT NULL,
	ended_at TEXT NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_assignments_one_active_primary
	ON assignments(task_id) WHERE role = 'primary' AND active = 1;

CREATE TABLE IF NOT EXISTS checklists (
	id TEXT PRIMARY KEY,
	task_id TEXT NOT NULL REFERENCES order_tasks(id) ON DELETE CASCADE,
	code TEXT NOT NULL,
	label TEXT NOT NULL,
	item_type TEXT NOT NULL DEFAULT 'reading' CHECK(item_type IN ('reading','boolean','fault_code','photo_compare','note')),
	unit TEXT NOT NULL DEFAULT '',
	required INTEGER NOT NULL DEFAULT 1,
	sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS checklist_answers (
	id TEXT PRIMARY KEY,
	checklist_id TEXT NOT NULL UNIQUE REFERENCES checklists(id) ON DELETE CASCADE,
	task_id TEXT NOT NULL REFERENCES order_tasks(id) ON DELETE CASCADE,
	value_text TEXT NOT NULL DEFAULT '',
	reading_value REAL,
	fault_code TEXT NOT NULL DEFAULT '',
	passed INTEGER NOT NULL DEFAULT 1,
	before_attachment_id TEXT NOT NULL DEFAULT '',
	after_attachment_id TEXT NOT NULL DEFAULT '',
	notes TEXT NOT NULL DEFAULT '',
	answered_by INTEGER NOT NULL DEFAULT 0,
	answered_by_name TEXT NOT NULL DEFAULT '',
	answered_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS time_logs (
	id TEXT PRIMARY KEY,
	task_id TEXT NOT NULL REFERENCES order_tasks(id) ON DELETE CASCADE,
	log_type TEXT NOT NULL CHECK(log_type IN ('depart','arrive','work_start','work_end','leave')),
	logged_at TEXT NOT NULL,
	is_manual INTEGER NOT NULL DEFAULT 0,
	manual_reason TEXT NOT NULL DEFAULT '',
	trust_level TEXT NOT NULL DEFAULT 'high' CHECK(trust_level IN ('high','low')),
	low_trust_reason TEXT NOT NULL DEFAULT '',
	fallback_method TEXT NOT NULL DEFAULT 'none' CHECK(fallback_method IN ('none','photo','customer_otp')),
	lat REAL,
	lng REAL,
	accuracy_m REAL,
	device_id TEXT NOT NULL DEFAULT '',
	device_seq INTEGER NOT NULL DEFAULT 0,
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_time_logs_device_seq
	ON time_logs(device_id, device_seq) WHERE device_id != '' AND device_seq > 0;

CREATE TABLE IF NOT EXISTS material_usages (
	id TEXT PRIMARY KEY,
	task_id TEXT NOT NULL REFERENCES order_tasks(id) ON DELETE CASCADE,
	part_code TEXT NOT NULL,
	part_name TEXT NOT NULL,
	unit TEXT NOT NULL DEFAULT '件',
	authorized_qty REAL NOT NULL DEFAULT 0,
	approved_extra_qty REAL NOT NULL DEFAULT 0,
	pending_extra_qty REAL NOT NULL DEFAULT 0,
	used_qty REAL NOT NULL DEFAULT 0,
	returned_qty REAL NOT NULL DEFAULT 0,
	remaining_qty REAL NOT NULL DEFAULT 0,
	approval_status TEXT NOT NULL DEFAULT 'within_quota' CHECK(approval_status IN ('within_quota','pending_approval','approved','rejected')),
	requested_by INTEGER NOT NULL DEFAULT 0,
	requested_by_name TEXT NOT NULL DEFAULT '',
	approved_by INTEGER NOT NULL DEFAULT 0,
	approved_by_name TEXT NOT NULL DEFAULT '',
	notes TEXT NOT NULL DEFAULT '',
	version INTEGER NOT NULL DEFAULT 1,
	updated_at TEXT NOT NULL,
	UNIQUE(task_id, part_code)
);

CREATE TABLE IF NOT EXISTS customer_signoffs (
	id TEXT PRIMARY KEY,
	task_id TEXT NOT NULL REFERENCES order_tasks(id) ON DELETE CASCADE,
	report_id TEXT NOT NULL,
	report_version INTEGER NOT NULL,
	decision TEXT NOT NULL CHECK(decision IN ('signed','rejected')),
	signer_name TEXT NOT NULL,
	signer_role TEXT NOT NULL DEFAULT '',
	signer_contact TEXT NOT NULL DEFAULT '',
	method TEXT NOT NULL DEFAULT 'signature_pad' CHECK(method IN ('signature_pad','otp')),
	signature_data TEXT NOT NULL DEFAULT '',
	otp_code_masked TEXT NOT NULL DEFAULT '',
	reject_reason TEXT NOT NULL DEFAULT '',
	snapshot_json TEXT NOT NULL DEFAULT '{}',
	signed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_reports (
	id TEXT PRIMARY KEY,
	task_id TEXT NOT NULL REFERENCES order_tasks(id) ON DELETE CASCADE,
	order_id TEXT NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
	version INTEGER NOT NULL DEFAULT 1,
	parent_report_id TEXT NOT NULL DEFAULT '',
	revision_reason TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','signed','superseded')),
	snapshot_json TEXT NOT NULL DEFAULT '{}',
	pdf_path TEXT NOT NULL DEFAULT '',
	sha256 TEXT NOT NULL DEFAULT '',
	generated_by INTEGER NOT NULL DEFAULT 0,
	generated_by_name TEXT NOT NULL DEFAULT '',
	generated_at TEXT NOT NULL,
	UNIQUE(task_id, version)
);

CREATE TABLE IF NOT EXISTS geo_points (
	id TEXT PRIMARY KEY,
	task_id TEXT NOT NULL REFERENCES order_tasks(id) ON DELETE CASCADE,
	event_type TEXT NOT NULL,
	lat REAL,
	lng REAL,
	accuracy_m REAL,
	trust_level TEXT NOT NULL DEFAULT 'high',
	fallback_method TEXT NOT NULL DEFAULT 'none',
	low_trust_reason TEXT NOT NULL DEFAULT '',
	captured_at TEXT NOT NULL,
	device_id TEXT NOT NULL DEFAULT '',
	device_seq INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS order_events (
	id TEXT PRIMARY KEY,
	order_id TEXT NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
	task_id TEXT NOT NULL DEFAULT '',
	event_type TEXT NOT NULL,
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	payload_json TEXT NOT NULL DEFAULT '{}',
	device_id TEXT NOT NULL DEFAULT '',
	device_seq INTEGER NOT NULL DEFAULT 0,
	occurred_at TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id, occurred_at);

CREATE TABLE IF NOT EXISTS offline_receipts (
	device_id TEXT NOT NULL,
	device_seq INTEGER NOT NULL,
	task_id TEXT NOT NULL,
	event_type TEXT NOT NULL,
	status TEXT NOT NULL,
	result_json TEXT NOT NULL DEFAULT '{}',
	processed_at TEXT NOT NULL,
	PRIMARY KEY (device_id, device_seq)
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
	key TEXT PRIMARY KEY,
	scope TEXT NOT NULL,
	response_status INTEGER NOT NULL,
	response_body TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
	id TEXT PRIMARY KEY,
	order_id TEXT NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
	task_id TEXT NOT NULL REFERENCES order_tasks(id) ON DELETE CASCADE,
	category TEXT NOT NULL DEFAULT 'evidence' CHECK(category IN ('before_photo','after_photo','checkin_fallback','evidence','document')),
	filename TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	size_bytes INTEGER NOT NULL,
	sha256 TEXT NOT NULL,
	storage_path TEXT NOT NULL,
	uploaded_by INTEGER NOT NULL DEFAULT 0,
	uploaded_by_name TEXT NOT NULL DEFAULT '',
	uploaded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS share_links (
	token TEXT PRIMARY KEY,
	order_id TEXT NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
	task_id TEXT NOT NULL REFERENCES order_tasks(id) ON DELETE CASCADE,
	enabled INTEGER NOT NULL DEFAULT 0,
	expires_at TEXT NOT NULL,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outbox_events (
	id TEXT PRIMARY KEY,
	topic TEXT NOT NULL,
	dedup_key TEXT NOT NULL DEFAULT '',
	recipient_ids_json TEXT NOT NULL DEFAULT '[]',
	title TEXT NOT NULL,
	body TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'pending',
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_service_orders_filters ON service_orders(status, service_type, created_at);
CREATE INDEX IF NOT EXISTS idx_order_tasks_order ON order_tasks(order_id, status);
`
	if _, err := database.Exec(schema); err != nil {
		return err
	}
	return seedIfEmpty(database)
}

func seedIfEmpty(database *sql.DB) error {
	var count int
	if err := database.QueryRow(`SELECT COUNT(1) FROM service_orders`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC()
	iso := func(d time.Duration) string {
		return now.Add(d).Format(time.RFC3339)
	}

	tx, err := database.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// 1. PRD Core Seed: FS-260429-018 (海棠商厦, AHU-03, 陈杰, SLA 4h, 皮带 1 条, 客户联系人 李娜)
	_, err = tx.Exec(`INSERT INTO service_orders (
		id, order_no, source_key, template_code, title, customer_name, customer_contact, customer_phone,
		site_name, site_address, equipment_code, equipment_name, service_type, priority, sla_hours, sla_due_at,
		timezone, required_skills_json, safety_prereqs_json, status, version, project_owner_id, project_owner_name,
		created_by, created_by_name, created_at, updated_at
	) VALUES
	('ord-fs-018', 'FS-260429-018', 'seed:FS-260429-018', 'hvac-repair', 'AHU-03 空气处理机组传动皮带异响维修',
	 '海棠商厦', '李娜', '138-0012-8421', '海棠商厦 B1 空调机房', '上海市静安区南京西路 1188 号 B1 机房',
	 'AHU-03', '3 号组合式空气处理机组', 'repair', 'high', 4, ?, 'Asia/Shanghai',
	 '["HVAC","皮带传动","电气检测"]', '["切断主电源并挂牌上锁 (LOTO)","佩戴绝缘手套与护目镜","机房通风确认"]',
	 'working', 2, 101, '张维（调度主管）', 101, '张维（调度主管）', ?, ?),

	('ord-fs-019', 'FS-260429-019', 'seed:FS-260429-019', 'chiller-inspect', 'CHILLER-02 离心冷水机组季度例行巡检',
	 '星澜科技园', '王磊', '139-1120-5582', '星澜科技园 A 栋制冷站', '杭州市滨江区江南大道 688 号',
	 'CHILLER-02', '2 号离心式冷水机组', 'inspect', 'normal', 6, ?, 'Asia/Shanghai',
	 '["HVAC","制冷系统"]', '["核查冷却水阀位","佩戴降噪耳塞"]',
	 'assigned', 1, 101, '张维（调度主管）', 101, '张维（调度主管）', ?, ?),

	('ord-fs-015', 'FS-260429-015', 'seed:FS-260429-015', 'hydraulic-repair', 'DOCK-07 液压登车桥油缸渗漏应急修复',
	 '云帆物流中心', '周强', '137-6421-9033', '云帆物流 3 号冷链月台', '苏州市昆山经济开发区物流园 3 号门',
	 'DOCK-07', '7 号液压登车桥', 'repair', 'urgent', 4, ?, 'Asia/Shanghai',
	 '["液压机械","电气控制"]', '["放置月台防撞警示锥","支起机械安全撑杆"]',
	 'pending_customer', 3, 101, '张维（调度主管）', 101, '张维（调度主管）', ?, ?),

	('ord-fs-011', 'FS-260428-011', 'seed:FS-260428-011', 'ups-install', 'UPS-A2 精密配电柜安装调试与负载验收',
	 '锦程数据中心', '沈明远', '136-8188-4410', '锦程三号机楼 2F 电力室', '深圳市南山区高新南九道 98 号',
	 'UPS-A2', 'A2 机柜 120kVA 模块化 UPS', 'install', 'high', 8, ?, 'Asia/Shanghai',
	 '["高压电工","UPS调试"]', '["双人监护倒闸","穿戴防电弧护具","核验接地电阻"]',
	 'completed', 4, 101, '张维（调度主管）', 101, '张维（调度主管）', ?, ?),

	('ord-fs-006', 'FS-260427-006', 'seed:FS-260427-006', 'hvac-followup', 'PAU-05 新风机组轴承高频振动返工处理',
	 '明珠医院门诊楼', '何晓芳', '135-0912-3319', '明珠医院门诊楼 5F 设备夹层', '北京市海淀区学院路 38 号',
	 'PAU-05', '5 号医用净化新风机组', 'followup', 'urgent', 3, ?, 'Asia/Shanghai',
	 '["HVAC","振动分析"]', '["穿戴医用防尘服","停机确认叶轮静止"]',
	 'revisit_required', 3, 101, '张维（调度主管）', 101, '张维（调度主管）', ?, ?),

	('ord-fs-021', 'FS-260429-021', 'seed:FS-260429-021', 'elev-inspect', 'ELEV-12 扶梯驱动主机润滑与制动间隙检测',
	 '悦港商业广场', '林珊', '138-5519-7720', '悦港商业广场中庭北侧', '广州市天河区天河路 228 号',
	 'ELEV-12', '12 号重载公共交通型扶梯', 'inspect', 'normal', 12, ?, 'Asia/Shanghai',
	 '["特种设备","机械传动"]', '["上下梯口架设围栏","挂停运检修牌"]',
	 'draft', 1, 101, '张维（调度主管）', 101, '张维（调度主管）', ?, ?)`,
		// FS-018: created 95m ago, SLA 4h -> due in 145m
		iso(145*time.Minute), iso(-95*time.Minute), iso(-12*time.Minute),
		// FS-019: created 40m ago, SLA 6h -> due in 320m
		iso(320*time.Minute), iso(-40*time.Minute), iso(-25*time.Minute),
		// FS-015: created 5h ago, SLA 4h -> overdue by 1h!
		iso(-60*time.Minute), iso(-300*time.Minute), iso(-20*time.Minute),
		// FS-011: created 28h ago, completed 22h ago
		iso(-20*time.Hour), iso(-28*time.Hour), iso(-22*time.Hour),
		// FS-006: created 36h ago, SLA 3h -> overdue revisit
		iso(-33*time.Hour), iso(-36*time.Hour), iso(-18*time.Hour),
		// FS-021: draft created 15m ago
		iso(11*time.Hour+45*time.Minute), iso(-15*time.Minute), iso(-15*time.Minute),
	)
	if err != nil {
		return err
	}

	// Order Tasks
	_, err = tx.Exec(`INSERT INTO order_tasks (
		id, order_id, task_no, title, description, status, version,
		primary_tech_id, primary_tech_name, scheduled_start_at, scheduled_end_at,
		depart_at, arrival_at, leave_at, checkin_trust, low_trust_reason, fallback_method,
		extra_work_suggestion, parent_task_id, is_revisit, sla_escalated_at, created_at, updated_at
	) VALUES
	('task-fs-018-1', 'ord-fs-018', 'TSK-260429-018-1', 'AHU-03 皮带更换与风机对中校准',
	 '检查 AHU-03 风机皮带磨损与皮带轮同轴度，更换 B-1450 皮带 1 条并测试运行电流。',
	 'working', 2, 201, '陈杰', ?, ?, ?, ?, '', 'high', '', 'none',
	 '建议下次保养时一并清洗初效过滤网并复紧底座减震垫。', '', 0, '', ?, ?),

	('task-fs-019-1', 'ord-fs-019', 'TSK-260429-019-1', 'CHILLER-02 季度巡检与油压冷媒检测',
	 '采集蒸发器/冷凝器趋近温差、压缩机运行电流与润滑油液位。',
	 'assigned', 1, 202, '林涛', ?, ?, '', '', '', 'none', '', 'none',
	 '', '', 0, '', ?, ?),

	('task-fs-015-1', 'ord-fs-015', 'TSK-260429-015-1', 'DOCK-07 油封更换与保压测试',
	 '更换主升降油缸高压油封并补加抗磨液压油，完成 15 分钟满载保压测试。',
	 'pending_customer', 3, 203, '周明', ?, ?, ?, ?, '', 'low', '地下冷链月台无 GPS 卫星信号，已拍摄设备铭牌现场照并核验客户值班码。', 'photo',
	 '建议 30 天内复查月台防撞胶块老化情况。', '', 0, ?, ?, ?),

	('task-fs-011-1', 'ord-fs-011', 'TSK-260428-011-1', 'UPS-A2 并机调试与市电切换验收',
	 '完成电池组内阻测试、满载切换与告警干接点联动验收。',
	 'completed', 4, 201, '陈杰', ?, ?, ?, ?, ?, 'high', '', 'none',
	 '运行平稳，三季度安排蓄电池均衡充电。', '', 0, '', ?, ?),

	('task-fs-006-1', 'ord-fs-006', 'TSK-260427-006-1', 'PAU-05 轴承更换首次上门',
	 '更换风机端深沟球轴承并重新做动平衡测试。',
	 'revisit_required', 3, 204, '赵敏', ?, ?, ?, ?, ?, 'high', '', 'none',
	 '客户验收时中高速段仍有轻微共振，需携激光对中仪二次返工。', '', 0, ?, ?, ?),

	('task-fs-006-2', 'ord-fs-006', 'TSK-260427-006-R1', 'PAU-05 激光对中返工复查',
	 '针对首次拒签原因（中高速段共振异响）携激光对中仪与备用减震器二次上门闭环。',
	 'assigned', 1, 201, '陈杰', ?, ?, '', '', '', 'none', '', 'none',
	 '', 'task-fs-006-1', 1, '', ?, ?),

	('task-fs-021-1', 'ord-fs-021', 'TSK-260429-021-1', 'ELEV-12 扶梯主机例检草稿',
	 '待调度分派持证电梯维保技师并确认停梯时间窗。',
	 'draft', 1, 0, '', ?, ?, '', '', '', 'none', '', 'none',
	 '', '', 0, '', ?, ?)`,
		// task-018
		iso(-80*time.Minute), iso(120*time.Minute), iso(-70*time.Minute), iso(-42*time.Minute), iso(-95*time.Minute), iso(-12*time.Minute),
		// task-019
		iso(30*time.Minute), iso(210*time.Minute), iso(-40*time.Minute), iso(-25*time.Minute),
		// task-015
		iso(-270*time.Minute), iso(-90*time.Minute), iso(-260*time.Minute), iso(-220*time.Minute), iso(-45*time.Minute), iso(-300*time.Minute), iso(-20*time.Minute),
		// task-011
		iso(-27*time.Hour), iso(-22*time.Hour), iso(-26*time.Hour-40*time.Minute), iso(-26*time.Hour), iso(-22*time.Hour-10*time.Minute), iso(-28*time.Hour), iso(-22*time.Hour),
		// task-006-1
		iso(-35*time.Hour), iso(-32*time.Hour), iso(-35*time.Hour), iso(-34*time.Hour-30*time.Minute), iso(-32*time.Hour-15*time.Minute), iso(-32*time.Hour), iso(-36*time.Hour), iso(-32*time.Hour),
		// task-006-2 (revisit)
		iso(60*time.Minute), iso(180*time.Minute), iso(-18*time.Hour), iso(-18*time.Hour),
		// task-021
		iso(180*time.Minute), iso(360*time.Minute), iso(-15*time.Minute), iso(-15*time.Minute),
	)
	if err != nil {
		return err
	}

	// Assignments (one active primary per assigned task)
	_, err = tx.Exec(`INSERT INTO assignments (
		id, task_id, order_id, tech_id, tech_name, role, active, assigned_by, assigned_by_name, reassign_reason, assigned_at, ended_at
	) VALUES
	('asg-018-1', 'task-fs-018-1', 'ord-fs-018', 201, '陈杰', 'primary', 1, 101, '张维（调度主管）', '', ?, ''),
	('asg-019-1', 'task-fs-019-1', 'ord-fs-019', 202, '林涛', 'primary', 1, 101, '张维（调度主管）', '', ?, ''),
	('asg-015-1', 'task-fs-015-1', 'ord-fs-015', 203, '周明', 'primary', 1, 101, '张维（调度主管）', '', ?, ''),
	('asg-011-1', 'task-fs-011-1', 'ord-fs-011', 201, '陈杰', 'primary', 1, 101, '张维（调度主管）', '', ?, ''),
	('asg-006-1', 'task-fs-006-1', 'ord-fs-006', 204, '赵敏', 'primary', 1, 101, '张维（调度主管）', '', ?, ''),
	('asg-006-2', 'task-fs-006-2', 'ord-fs-006', 201, '陈杰', 'primary', 1, 101, '张维（调度主管）', '首次上门未消除高频共振，改派高级振动诊断技师复查', ?, '')`,
		iso(-90*time.Minute), iso(-35*time.Minute), iso(-290*time.Minute), iso(-27*time.Hour-30*time.Minute), iso(-35*time.Hour-30*time.Minute), iso(-18*time.Hour),
	)
	if err != nil {
		return err
	}

	// Checklists
	_, err = tx.Exec(`INSERT INTO checklists (id, task_id, code, label, item_type, unit, required, sort_order) VALUES
	('chk-018-1', 'task-fs-018-1', 'LOTO', '断电挂牌上锁 (LOTO) 安全复核', 'boolean', '', 1, 1),
	('chk-018-2', 'task-fs-018-1', 'AMP', '风机电机运行电流读数', 'reading', 'A', 1, 2),
	('chk-018-3', 'task-fs-018-1', 'DELTA_T', '出风口与回风口温差读数', 'reading', '℃', 1, 3),
	('chk-018-4', 'task-fs-018-1', 'FAULT', '故障码与异常原因记录', 'fault_code', '', 1, 4),
	('chk-018-5', 'task-fs-018-1', 'PHOTO', '传动皮带更换前后对比照', 'photo_compare', '', 0, 5),

	('chk-019-1', 'task-fs-019-1', 'APPROACH', '蒸发器趋近温差', 'reading', '℃', 1, 1),
	('chk-019-2', 'task-fs-019-1', 'OIL_PRESS', '压缩机润滑油压差', 'reading', 'kPa', 1, 2),
	('chk-019-3', 'task-fs-019-1', 'LEAK', '冷媒管路检漏复核', 'boolean', '', 1, 3),

	('chk-015-1', 'task-fs-015-1', 'PRESSURE', '满载保压 15 分钟压降读数', 'reading', 'MPa', 1, 1),
	('chk-015-2', 'task-fs-015-1', 'SEAL', '油缸油封更换无渗漏确认', 'boolean', '', 1, 2),

	('chk-011-1', 'task-fs-011-1', 'LOAD', '满载切换输出电压稳定度', 'reading', 'V', 1, 1),
	('chk-011-2', 'task-fs-011-1', 'GROUND', '接地电阻测量值', 'reading', 'Ω', 1, 2)`)
	if err != nil {
		return err
	}

	// Checklist answers for FS-018 (partially answered in working state) and FS-015 / FS-011
	_, err = tx.Exec(`INSERT INTO checklist_answers (
		id, checklist_id, task_id, value_text, reading_value, fault_code, passed, notes, answered_by, answered_by_name, answered_at, updated_at
	) VALUES
	('ans-018-1', 'chk-018-1', 'task-fs-018-1', '已断电并挂牌上锁', NULL, '', 1, '配电柜 B1-03 断路器已锁定', 201, '陈杰', ?, ?),
	('ans-018-2', 'chk-018-2', 'task-fs-018-1', '14.2 A', 14.2, '', 1, '额定 16A，更换前轻载波动', 201, '陈杰', ?, ?),
	('ans-018-4', 'chk-018-4', 'task-fs-018-1', 'BELT-SLIP-02', NULL, 'BELT-SLIP-02', 1, '原 B-1450 皮带内侧开裂打滑', 201, '陈杰', ?, ?),

	('ans-015-1', 'chk-015-1', 'task-fs-015-1', '0.02 MPa', 0.02, '', 1, '15 分钟压降在允许范围内', 203, '周明', ?, ?),
	('ans-015-2', 'chk-015-2', 'task-fs-015-1', '已确认无渗漏', NULL, '', 1, '更换聚氨酯高压油封', 203, '周明', ?, ?),

	('ans-011-1', 'chk-011-1', 'task-fs-011-1', '220.4 V', 220.4, '', 1, '切换时间 0ms，波形平稳', 201, '陈杰', ?, ?),
	('ans-011-2', 'chk-011-2', 'task-fs-011-1', '0.68 Ω', 0.68, '', 1, '满足 <1Ω 机房规范', 201, '陈杰', ?, ?)`,
		iso(-35*time.Minute), iso(-35*time.Minute),
		iso(-25*time.Minute), iso(-25*time.Minute),
		iso(-18*time.Minute), iso(-18*time.Minute),
		iso(-55*time.Minute), iso(-55*time.Minute),
		iso(-48*time.Minute), iso(-48*time.Minute),
		iso(-23*time.Hour), iso(-23*time.Hour),
		iso(-22*time.Hour-30*time.Minute), iso(-22*time.Hour-30*time.Minute),
	)
	if err != nil {
		return err
	}

	// Materials (strictly satisfying authorized + approved_extra = used + returned + remaining)
	_, err = tx.Exec(`INSERT INTO material_usages (
		id, task_id, part_code, part_name, unit, authorized_qty, approved_extra_qty, pending_extra_qty,
		used_qty, returned_qty, remaining_qty, approval_status, notes, version, updated_at
	) VALUES
	('mat-018-1', 'task-fs-018-1', 'BELT-B1450', 'V 型传动皮带 B-1450', '条', 1, 0, 0, 0, 0, 1, 'within_quota', '标准授权更换 1 条；若需额外消耗将自动转待审草稿', 1, ?),
	('mat-018-2', 'task-fs-018-1', 'GREASE-HT2', '耐高温轴承润滑脂', '支', 2, 0, 0, 1, 0, 1, 'within_quota', '已用于风机端轴承补脂', 1, ?),
	('mat-015-1', 'task-fs-015-1', 'SEAL-HYD-80', '高压油缸聚氨酯油封 DN80', '套', 1, 0, 0, 1, 0, 0, 'within_quota', '已更换完毕', 1, ?),
	('mat-015-2', 'task-fs-015-1', 'OIL-HM46', '抗磨液压油 HM46', '升', 4, 0, 2, 4, 0, 0, 'pending_approval', '油箱补液实际多消耗 2 升，待调度审批追加额度', 2, ?),
	('mat-011-1', 'task-fs-011-1', 'CABLE-16MM', '阻燃接地铜缆 16mm²', '米', 10, 0, 0, 8, 2, 0, 'within_quota', '退回余料 2 米入库', 1, ?)`,
		iso(-95*time.Minute), iso(-20*time.Minute), iso(-60*time.Minute), iso(-30*time.Minute), iso(-22*time.Hour),
	)
	if err != nil {
		return err
	}

	// Time Logs & Geo Points
	_, err = tx.Exec(`INSERT INTO time_logs (
		id, task_id, log_type, logged_at, is_manual, manual_reason, trust_level, low_trust_reason, fallback_method,
		lat, lng, accuracy_m, device_id, device_seq, actor_id, actor_name, created_at
	) VALUES
	('tl-018-1', 'task-fs-018-1', 'depart', ?, 0, '', 'high', '', 'none', 31.2241, 121.4482, 12.5, 'dev-cj-01', 1, 201, '陈杰', ?),
	('tl-018-2', 'task-fs-018-1', 'arrive', ?, 0, '', 'high', '', 'none', 31.2298, 121.4566, 9.2, 'dev-cj-01', 2, 201, '陈杰', ?),
	('tl-015-1', 'task-fs-015-1', 'depart', ?, 0, '', 'high', '', 'none', 31.3752, 120.9801, 18.0, 'dev-zm-01', 1, 203, '周明', ?),
	('tl-015-2', 'task-fs-015-1', 'arrive', ?, 0, '', 'low', '地下冷链月台无 GPS 卫星信号，已拍摄设备铭牌现场照并核验客户值班码。', 'photo', NULL, NULL, NULL, 'dev-zm-01', 2, 203, '周明', ?),
	('tl-011-1', 'task-fs-011-1', 'depart', ?, 0, '', 'high', '', 'none', 22.5321, 113.9412, 11.0, 'dev-cj-01', 10, 201, '陈杰', ?),
	('tl-011-2', 'task-fs-011-1', 'arrive', ?, 0, '', 'high', '', 'none', 22.5359, 113.9522, 8.5, 'dev-cj-01', 11, 201, '陈杰', ?),
	('tl-011-3', 'task-fs-011-1', 'leave',  ?, 0, '', 'high', '', 'none', 22.5359, 113.9522, 10.0, 'dev-cj-01', 12, 201, '陈杰', ?)`,
		iso(-70*time.Minute), iso(-70*time.Minute),
		iso(-42*time.Minute), iso(-42*time.Minute),
		iso(-260*time.Minute), iso(-260*time.Minute),
		iso(-220*time.Minute), iso(-220*time.Minute),
		iso(-26*time.Hour-40*time.Minute), iso(-26*time.Hour-40*time.Minute),
		iso(-26*time.Hour), iso(-26*time.Hour),
		iso(-22*time.Hour-10*time.Minute), iso(-22*time.Hour-10*time.Minute),
	)
	if err != nil {
		return err
	}

	_, err = tx.Exec(`INSERT INTO geo_points (
		id, task_id, event_type, lat, lng, accuracy_m, trust_level, fallback_method, low_trust_reason, captured_at, device_id, device_seq
	) VALUES
	('gp-018-1', 'task-fs-018-1', 'depart', 31.2241, 121.4482, 12.5, 'high', 'none', '', ?, 'dev-cj-01', 1),
	('gp-018-2', 'task-fs-018-1', 'arrive', 31.2298, 121.4566, 9.2, 'high', 'none', '', ?, 'dev-cj-01', 2),
	('gp-015-2', 'task-fs-015-1', 'arrive', NULL, NULL, NULL, 'low', 'photo', '地下冷链月台无 GPS 卫星信号，已拍摄设备铭牌现场照并核验客户值班码。', ?, 'dev-zm-01', 2)`,
		iso(-70*time.Minute), iso(-42*time.Minute), iso(-220*time.Minute),
	)
	if err != nil {
		return err
	}

	// Completed Report + Signoff for FS-260428-011, and Rejected Signoff for FS-260427-006
	_, err = tx.Exec(`INSERT INTO service_reports (
		id, task_id, order_id, version, parent_report_id, revision_reason, status, snapshot_json, pdf_path, sha256, generated_by, generated_by_name, generated_at
	) VALUES
	('rep-011-v1', 'task-fs-011-1', 'ord-fs-011', 1, '', '', 'signed',
	 '{"orderNo":"FS-260428-011","customerName":"锦程数据中心","siteName":"锦程三号机楼 2F 电力室","equipmentCode":"UPS-A2","technician":"陈杰","summary":"完成 120kVA UPS 并机调试、市电无缝切换与接地电阻验收（0.68Ω），运行正常。"}',
	 '', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 201, '陈杰', ?),
	('rep-006-v1', 'task-fs-006-1', 'ord-fs-006', 1, '', '', 'draft',
	 '{"orderNo":"FS-260427-006","customerName":"明珠医院门诊楼","siteName":"明珠医院门诊楼 5F 设备夹层","equipmentCode":"PAU-05","technician":"赵敏","summary":"更换深沟球轴承，待客户验收。"}',
	 '', 'a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0', 204, '赵敏', ?)`,
		iso(-22*time.Hour), iso(-32*time.Hour-10*time.Minute),
	)
	if err != nil {
		return err
	}

	_, err = tx.Exec(`INSERT INTO customer_signoffs (
		id, task_id, report_id, report_version, decision, signer_name, signer_role, signer_contact, method, signature_data, otp_code_masked, reject_reason, snapshot_json, signed_at
	) VALUES
	('sig-011-1', 'task-fs-011-1', 'rep-011-v1', 1, 'signed', '沈明远', '机房电力主管', '136-8188-4410', 'otp', '', '88**42', '', '{"reportVersion":1,"orderNo":"FS-260428-011"}', ?),
	('sig-006-1', 'task-fs-006-1', 'rep-006-v1', 1, 'rejected', '何晓芳', '医院后勤保障主任', '135-0912-3319', 'signature_pad', '', '', '中高速运行仍有明显振动与高频异响，要求带激光对中仪二次返工', '{"reportVersion":1,"orderNo":"FS-260427-006"}', ?)`,
		iso(-22*time.Hour-5*time.Minute), iso(-32*time.Hour-5*time.Minute),
	)
	if err != nil {
		return err
	}

	// Audit events
	_, err = tx.Exec(`INSERT INTO order_events (
		id, order_id, task_id, event_type, actor_id, actor_name, payload_json, device_id, device_seq, occurred_at, created_at
	) VALUES
	('evt-018-1', 'ord-fs-018', 'task-fs-018-1', 'order.created', 101, '张维（调度主管）', '{"orderNo":"FS-260429-018","slaHours":4}', '', 0, ?, ?),
	('evt-018-2', 'ord-fs-018', 'task-fs-018-1', 'task.assigned', 101, '张维（调度主管）', '{"techId":201,"techName":"陈杰"}', '', 0, ?, ?),
	('evt-018-3', 'ord-fs-018', 'task-fs-018-1', 'task.departed', 201, '陈杰', '{"accuracyM":12.5,"trust":"high"}', 'dev-cj-01', 1, ?, ?),
	('evt-018-4', 'ord-fs-018', 'task-fs-018-1', 'task.arrived', 201, '陈杰', '{"accuracyM":9.2,"trust":"high"}', 'dev-cj-01', 2, ?, ?),
	('evt-015-1', 'ord-fs-015', 'task-fs-015-1', 'sla.escalated', 0, '系统 SLA 监控', '{"reason":"超出 4 小时 SLA 窗口，已合并通知项目负责人"}', '', 0, ?, ?),
	('evt-006-1', 'ord-fs-006', 'task-fs-006-1', 'customer.rejected', 0, '何晓芳', '{"reason":"中高速运行仍有明显振动与高频异响，要求带激光对中仪二次返工","revisitTaskId":"task-fs-006-2"}', '', 0, ?, ?)`,
		iso(-95*time.Minute), iso(-95*time.Minute),
		iso(-90*time.Minute), iso(-90*time.Minute),
		iso(-70*time.Minute), iso(-70*time.Minute),
		iso(-42*time.Minute), iso(-42*time.Minute),
		iso(-45*time.Minute), iso(-45*time.Minute),
		iso(-32*time.Hour-5*time.Minute), iso(-32*time.Hour-5*time.Minute),
	)
	if err != nil {
		return err
	}

	return tx.Commit()
}
