package db

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

type Options struct {
	Path     string
	SkipSeed bool
}

func Open(opts Options) (*sql.DB, error) {
	if opts.Path != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(opts.Path), 0o755); err != nil {
			return nil, fmt.Errorf("create db dir: %w", err)
		}
	}

	database, err := sql.Open("sqlite", opts.Path)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	database.SetMaxOpenConns(1)
	database.SetMaxIdleConns(1)

	pragmas := []string{
		"PRAGMA journal_mode = WAL;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA foreign_keys = ON;",
		"PRAGMA synchronous = NORMAL;",
	}
	for _, p := range pragmas {
		if _, err := database.Exec(p); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}

	for _, stmt := range schemaStatements {
		if _, err := database.Exec(stmt); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("init schema: %w", err)
		}
	}

	if err := ensureSLAPolicies(database); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("init sla policies: %w", err)
	}

	if !opts.SkipSeed {
		if err := seedSampleData(database); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("seed sample data: %w", err)
		}
	}

	return database, nil
}

func CheckWAL(database *sql.DB) bool {
	var mode string
	if err := database.QueryRow("PRAGMA journal_mode;").Scan(&mode); err != nil {
		return false
	}
	return mode == "wal" || mode == "WAL"
}

var schemaStatements = []string{
	`CREATE TABLE IF NOT EXISTS q_cases (
		id TEXT PRIMARY KEY,
		case_no TEXT NOT NULL UNIQUE,
		title TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		status TEXT NOT NULL DEFAULT 'new',
		severity TEXT NOT NULL DEFAULT 'S3',
		initial_severity TEXT NOT NULL DEFAULT 'S3',
		source_type TEXT NOT NULL DEFAULT 'manual',
		product_code TEXT NOT NULL DEFAULT '',
		product_name TEXT NOT NULL DEFAULT '',
		lot_no TEXT NOT NULL DEFAULT '',
		factory_name TEXT NOT NULL DEFAULT '',
		location_found TEXT NOT NULL DEFAULT '',
		supplier_name TEXT NOT NULL DEFAULT '',
		customer_name TEXT NOT NULL DEFAULT '',
		defect_qty INTEGER NOT NULL DEFAULT 0,
		unit TEXT NOT NULL DEFAULT '件',
		containment_scope TEXT NOT NULL DEFAULT '',
		reporter_id INTEGER NOT NULL DEFAULT 0,
		reporter_name TEXT NOT NULL DEFAULT '',
		owner_id INTEGER NOT NULL DEFAULT 0,
		owner_name TEXT NOT NULL DEFAULT '',
		owner_avatar TEXT NOT NULL DEFAULT '',
		reviewer_id INTEGER NOT NULL DEFAULT 0,
		reviewer_name TEXT NOT NULL DEFAULT '',
		department_id INTEGER NOT NULL DEFAULT 0,
		department_name TEXT NOT NULL DEFAULT '',
		due_date TEXT NOT NULL DEFAULT '',
		sla_containment_due_at TEXT NOT NULL DEFAULT '',
		sla_capa_due_at TEXT NOT NULL DEFAULT '',
		sla_escalated INTEGER NOT NULL DEFAULT 0,
		sla_escalation_level INTEGER NOT NULL DEFAULT 0,
		urgent_fast_track INTEGER NOT NULL DEFAULT 0,
		close_reason TEXT NOT NULL DEFAULT '',
		closed_by INTEGER NOT NULL DEFAULT 0,
		closed_by_name TEXT NOT NULL DEFAULT '',
		closed_at TEXT NOT NULL DEFAULT '',
		reopen_count INTEGER NOT NULL DEFAULT 0,
		reopen_reason TEXT NOT NULL DEFAULT '',
		reject_reason TEXT NOT NULL DEFAULT '',
		external_source_key TEXT NOT NULL DEFAULT '',
		version INTEGER NOT NULL DEFAULT 1,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	`CREATE INDEX IF NOT EXISTS idx_q_cases_status_sev ON q_cases(status, severity);`,
	`CREATE INDEX IF NOT EXISTS idx_q_cases_owner ON q_cases(owner_id, status);`,
	`CREATE INDEX IF NOT EXISTS idx_q_cases_prod_lot ON q_cases(product_code, lot_no);`,
	`CREATE UNIQUE INDEX IF NOT EXISTS idx_q_cases_ext_key ON q_cases(external_source_key) WHERE external_source_key != '';`,

	`CREATE TABLE IF NOT EXISTS case_sources (
		id TEXT PRIMARY KEY,
		case_id TEXT NOT NULL,
		source_system TEXT NOT NULL,
		external_id TEXT NOT NULL,
		external_version TEXT NOT NULL DEFAULT '1',
		summary TEXT NOT NULL DEFAULT '',
		payload_json TEXT NOT NULL DEFAULT '{}',
		created_at TEXT NOT NULL,
		UNIQUE(source_system, external_id, external_version),
		FOREIGN KEY (case_id) REFERENCES q_cases(id) ON DELETE CASCADE
	);`,
	`CREATE INDEX IF NOT EXISTS idx_case_sources_case ON case_sources(case_id);`,

	`CREATE TABLE IF NOT EXISTS containments (
		id TEXT PRIMARY KEY,
		case_id TEXT NOT NULL,
		action_type TEXT NOT NULL DEFAULT 'freeze_lot',
		scope_object TEXT NOT NULL,
		scope_detail TEXT NOT NULL DEFAULT '',
		quarantined_qty INTEGER NOT NULL CHECK(quarantined_qty > 0),
		released_qty INTEGER NOT NULL DEFAULT 0 CHECK(released_qty >= 0),
		scrapped_qty INTEGER NOT NULL DEFAULT 0 CHECK(scrapped_qty >= 0),
		remaining_qty INTEGER NOT NULL CHECK(remaining_qty >= 0 AND released_qty + scrapped_qty + remaining_qty = quarantined_qty),
		unit TEXT NOT NULL DEFAULT '件',
		owner_id INTEGER NOT NULL DEFAULT 0,
		owner_name TEXT NOT NULL DEFAULT '',
		status TEXT NOT NULL DEFAULT 'active',
		evidence_note TEXT NOT NULL DEFAULT '',
		due_at TEXT NOT NULL DEFAULT '',
		version INTEGER NOT NULL DEFAULT 1,
		created_by INTEGER NOT NULL DEFAULT 0,
		created_by_name TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		FOREIGN KEY (case_id) REFERENCES q_cases(id) ON DELETE RESTRICT
	);`,
	`CREATE INDEX IF NOT EXISTS idx_containments_case ON containments(case_id, status);`,

	`CREATE TABLE IF NOT EXISTS containment_releases (
		id TEXT PRIMARY KEY,
		containment_id TEXT NOT NULL,
		case_id TEXT NOT NULL,
		release_qty INTEGER NOT NULL DEFAULT 0 CHECK(release_qty >= 0),
		scrap_qty INTEGER NOT NULL DEFAULT 0 CHECK(scrap_qty >= 0),
		reason TEXT NOT NULL DEFAULT '',
		actor_id INTEGER NOT NULL DEFAULT 0,
		actor_name TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		FOREIGN KEY (containment_id) REFERENCES containments(id) ON DELETE RESTRICT,
		FOREIGN KEY (case_id) REFERENCES q_cases(id) ON DELETE RESTRICT
	);`,
	`CREATE INDEX IF NOT EXISTS idx_containment_releases_cid ON containment_releases(containment_id);`,

	`CREATE TABLE IF NOT EXISTS root_cause_findings (
		id TEXT PRIMARY KEY,
		case_id TEXT NOT NULL,
		method TEXT NOT NULL DEFAULT 'five_why',
		category TEXT NOT NULL DEFAULT 'material',
		summary TEXT NOT NULL,
		whys_json TEXT NOT NULL DEFAULT '[]',
		measurements_json TEXT NOT NULL DEFAULT '[]',
		interviews_json TEXT NOT NULL DEFAULT '[]',
		evidence_refs_json TEXT NOT NULL DEFAULT '[]',
		revision INTEGER NOT NULL DEFAULT 1,
		is_confirmed INTEGER NOT NULL DEFAULT 0,
		created_by INTEGER NOT NULL DEFAULT 0,
		created_by_name TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		FOREIGN KEY (case_id) REFERENCES q_cases(id) ON DELETE RESTRICT
	);`,
	`CREATE INDEX IF NOT EXISTS idx_root_causes_case ON root_cause_findings(case_id);`,

	`CREATE TABLE IF NOT EXISTS capa_actions (
		id TEXT PRIMARY KEY,
		case_id TEXT NOT NULL,
		action_no TEXT NOT NULL,
		action_type TEXT NOT NULL DEFAULT 'corrective',
		title TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		depends_on_ids_json TEXT NOT NULL DEFAULT '[]',
		owner_id INTEGER NOT NULL DEFAULT 0,
		owner_name TEXT NOT NULL DEFAULT '',
		due_date TEXT NOT NULL DEFAULT '',
		status TEXT NOT NULL DEFAULT 'open',
		completion_note TEXT NOT NULL DEFAULT '',
		evidence_note TEXT NOT NULL DEFAULT '',
		completed_by INTEGER NOT NULL DEFAULT 0,
		completed_by_name TEXT NOT NULL DEFAULT '',
		completed_at TEXT NOT NULL DEFAULT '',
		version INTEGER NOT NULL DEFAULT 1,
		created_by INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		FOREIGN KEY (case_id) REFERENCES q_cases(id) ON DELETE RESTRICT
	);`,
	`CREATE INDEX IF NOT EXISTS idx_capa_case ON capa_actions(case_id, status);`,

	`CREATE TABLE IF NOT EXISTS verifications (
		id TEXT PRIMARY KEY,
		case_id TEXT NOT NULL,
		round_no INTEGER NOT NULL DEFAULT 1,
		plan_sample_size INTEGER NOT NULL CHECK(plan_sample_size > 0),
		observation_window_days INTEGER NOT NULL DEFAULT 7,
		pass_threshold_bps INTEGER NOT NULL DEFAULT 10000 CHECK(pass_threshold_bps > 0 AND pass_threshold_bps <= 10000),
		sampling_method TEXT NOT NULL DEFAULT '',
		criteria_note TEXT NOT NULL DEFAULT '',
		status TEXT NOT NULL DEFAULT 'planned',
		observed_qty INTEGER NOT NULL DEFAULT 0,
		pass_qty INTEGER NOT NULL DEFAULT 0,
		fail_qty INTEGER NOT NULL DEFAULT 0,
		invalid_qty INTEGER NOT NULL DEFAULT 0,
		pass_rate_bps INTEGER NOT NULL DEFAULT 0,
		result_note TEXT NOT NULL DEFAULT '',
		verifier_id INTEGER NOT NULL DEFAULT 0,
		verifier_name TEXT NOT NULL DEFAULT '',
		planned_by INTEGER NOT NULL DEFAULT 0,
		planned_at TEXT NOT NULL,
		verified_at TEXT NOT NULL DEFAULT '',
		FOREIGN KEY (case_id) REFERENCES q_cases(id) ON DELETE RESTRICT
	);`,
	`CREATE INDEX IF NOT EXISTS idx_verifications_case ON verifications(case_id, round_no DESC);`,

	`CREATE TABLE IF NOT EXISTS case_links (
		id TEXT PRIMARY KEY,
		case_id TEXT NOT NULL,
		linked_case_id TEXT NOT NULL,
		link_type TEXT NOT NULL DEFAULT 'related',
		reason TEXT NOT NULL DEFAULT '',
		confirmed INTEGER NOT NULL DEFAULT 0,
		created_by INTEGER NOT NULL DEFAULT 0,
		created_by_name TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		UNIQUE(case_id, linked_case_id, link_type),
		FOREIGN KEY (case_id) REFERENCES q_cases(id) ON DELETE CASCADE,
		FOREIGN KEY (linked_case_id) REFERENCES q_cases(id) ON DELETE CASCADE
	);`,
	`CREATE INDEX IF NOT EXISTS idx_case_links_case ON case_links(case_id);`,

	`CREATE TABLE IF NOT EXISTS case_comments (
		id TEXT PRIMARY KEY,
		case_id TEXT NOT NULL,
		content TEXT NOT NULL,
		author_id INTEGER NOT NULL DEFAULT 0,
		author_name TEXT NOT NULL DEFAULT '',
		author_avatar TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		FOREIGN KEY (case_id) REFERENCES q_cases(id) ON DELETE CASCADE
	);`,
	`CREATE INDEX IF NOT EXISTS idx_case_comments_case ON case_comments(case_id, created_at ASC);`,

	`CREATE TABLE IF NOT EXISTS case_events (
		id TEXT PRIMARY KEY,
		case_id TEXT NOT NULL DEFAULT '',
		event_type TEXT NOT NULL,
		actor_id INTEGER NOT NULL DEFAULT 0,
		actor_name TEXT NOT NULL DEFAULT '',
		before_json TEXT NOT NULL DEFAULT '',
		after_json TEXT NOT NULL DEFAULT '',
		reason TEXT NOT NULL DEFAULT '',
		request_id TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL
	);`,
	`CREATE INDEX IF NOT EXISTS idx_case_events_case ON case_events(case_id, created_at DESC);`,

	`CREATE TABLE IF NOT EXISTS sla_policies (
		id TEXT PRIMARY KEY,
		severity TEXT NOT NULL UNIQUE,
		containment_hours INTEGER NOT NULL,
		root_cause_hours INTEGER NOT NULL,
		capa_days INTEGER NOT NULL,
		verification_days INTEGER NOT NULL,
		escalation_role TEXT NOT NULL DEFAULT 'admin',
		auto_containment_task INTEGER NOT NULL DEFAULT 0,
		description TEXT NOT NULL DEFAULT '',
		version INTEGER NOT NULL DEFAULT 1,
		updated_at TEXT NOT NULL
	);`,

	`CREATE TABLE IF NOT EXISTS attachments (
		id TEXT PRIMARY KEY,
		case_id TEXT NOT NULL,
		entity_type TEXT NOT NULL DEFAULT 'case',
		entity_id TEXT NOT NULL DEFAULT '',
		file_name TEXT NOT NULL,
		stored_name TEXT NOT NULL,
		mime_type TEXT NOT NULL,
		size_bytes INTEGER NOT NULL,
		sha256 TEXT NOT NULL,
		uploaded_by INTEGER NOT NULL DEFAULT 0,
		uploaded_by_name TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		FOREIGN KEY (case_id) REFERENCES q_cases(id) ON DELETE RESTRICT
	);`,
	`CREATE INDEX IF NOT EXISTS idx_attachments_case ON attachments(case_id, created_at DESC);`,

	`CREATE TABLE IF NOT EXISTS idempotency_keys (
		key TEXT PRIMARY KEY,
		user_id INTEGER NOT NULL,
		method TEXT NOT NULL,
		path TEXT NOT NULL,
		payload_hash TEXT NOT NULL,
		status_code INTEGER NOT NULL,
		response_json TEXT NOT NULL,
		created_at TEXT NOT NULL
	);`,

	`CREATE TABLE IF NOT EXISTS outbox_events (
		id TEXT PRIMARY KEY,
		topic TEXT NOT NULL,
		entity_type TEXT NOT NULL,
		entity_id TEXT NOT NULL,
		payload_json TEXT NOT NULL DEFAULT '{}',
		status TEXT NOT NULL DEFAULT 'pending',
		attempts INTEGER NOT NULL DEFAULT 0,
		last_error TEXT NOT NULL DEFAULT '',
		next_retry_at TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	`CREATE INDEX IF NOT EXISTS idx_outbox_status ON outbox_events(status, created_at DESC);`,

	`CREATE TABLE IF NOT EXISTS role_bindings (
		user_id INTEGER PRIMARY KEY,
		user_name TEXT NOT NULL DEFAULT '',
		roles_json TEXT NOT NULL DEFAULT '[]',
		supplier_scope TEXT NOT NULL DEFAULT '',
		updated_at TEXT NOT NULL
	);`,
}

func ensureSLAPolicies(database *sql.DB) error {
	var cnt int
	if err := database.QueryRow(`SELECT COUNT(*) FROM sla_policies`).Scan(&cnt); err != nil {
		return err
	}
	if cnt > 0 {
		return nil
	}
	now := time.Now().UTC().Format(time.RFC3339)
	policies := []struct {
		id, sev, role, desc               string
		contH, rcaH, capaD, verD, autoCon int
	}{
		{"sla-s1", "S1", "admin", "严重安全/停线/批量召回风险：2小时内完成遏制，自动触发遏制任务并升级管理层", 2, 24, 5, 7, 1},
		{"sla-s2", "S2", "quality", "关键功能失效/批次不合格：8小时内遏制隔离，自动生成遏制任务，15天内完成 CAPA", 8, 72, 15, 14, 1},
		{"sla-s3", "S3", "quality", "一般制程偏差/内审不符合项：24小时内确认遏制，30天内关闭 CAPA", 24, 120, 30, 21, 0},
		{"sla-s4", "S4", "engineer", "轻微外观/包装标签观察项：48小时内分诊响应，45天内闭环", 48, 168, 45, 30, 0},
	}
	for _, p := range policies {
		if _, err := database.Exec(
			`INSERT INTO sla_policies (id, severity, containment_hours, root_cause_hours, capa_days, verification_days, escalation_role, auto_containment_task, description, version, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
			p.id, p.sev, p.contH, p.rcaH, p.capaD, p.verD, p.role, p.autoCon, p.desc, now,
		); err != nil {
			return err
		}
	}
	return nil
}

func seedSampleData(database *sql.DB) error {
	var count int
	if err := database.QueryRow(`SELECT COUNT(*) FROM q_cases`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC()
	ts := func(daysAgo int) string {
		return now.AddDate(0, 0, -daysAgo).Format(time.RFC3339)
	}
	tsHours := func(hoursAgo int) string {
		return now.Add(-time.Duration(hoursAgo) * time.Hour).Format(time.RFC3339)
	}

	tx, err := database.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// 1. Core Seed Cases (including PRD showcase Q-2026-0017)
	cases := []struct {
		id, caseNo, title, desc, status, severity, initSev, src          string
		prodCode, prodName, lot, factory, loc, supplier, customer        string
		defectQty                                                        int
		unit, scope                                                      string
		repID                                                            int64
		repName                                                          string
		ownID                                                            int64
		ownName                                                          string
		revID                                                            int64
		revName, deptName, dueDate, slaCont, slaCapa                     string
		slaEsc, slaEscLvl, fastTrack                                     int
		closeReason                                                      string
		closedBy                                                         int64
		closedByName, closedAt                                           string
		reopenCount                                                      int
		reopenReason, createdAt, updatedAt                               string
	}{
		{
			id: "case-q-2026-0017", caseNo: "Q-2026-0017",
			title: "来料 M3 螺钉扭矩不足导致机臂松动",
			desc: "深圳一厂总装二线装配 P-DRONE-01 机架时，抽检批次 LOT-SZ-260412 来料 M3 紧固螺钉实测破坏扭矩 0.62 N·m（标准 0.85±0.05 N·m），存在飞行振动松脱风险，需立即隔离批次并追溯来料检验规范。",
			status: "actioning", severity: "S2", initSev: "S2", src: "inspect",
			prodCode: "P-DRONE-01", prodName: "工业巡检无人机机架", lot: "LOT-SZ-260412",
			factory: "深圳一厂", loc: "总装二线 · 机臂紧固工位", supplier: "精工紧固件科技（苏州）有限公司", customer: "",
			defectQty: 480, unit: "件", scope: "批次 LOT-SZ-260412 在制机架与线边仓全部 480 件",
			repID: 101, repName: "陈明", ownID: 102, ownName: "林敏", revID: 103, revName: "周远",
			deptName: "制造质量部", dueDate: "2026-05-10",
			slaCont: tsHours(120), slaCapa: "2026-05-10T16:00:00Z",
			slaEsc: 0, slaEscLvl: 0, fastTrack: 0,
			createdAt: ts(6), updatedAt: ts(1),
		},
		{
			id: "case-q-2026-0018", caseNo: "Q-2026-0018",
			title: "客户现场低温续航骤降与电调过热报警",
			desc: "外部客户反馈 -5°C 巡检环境下连续作业 18 分钟触发电调温控限功率，已开启紧急「先遏制后补证据」通道暂停成品出货放行并组织失效分析。",
			status: "contained", severity: "S1", initSev: "S1", src: "complaint",
			prodCode: "P-DRONE-01", prodName: "工业巡检无人机机架", lot: "LOT-SZ-260415",
			factory: "深圳一厂", loc: "客户现场 · 华南巡检基地", supplier: "芯动力微电子有限公司", customer: "华南电网巡检中心",
			defectQty: 120, unit: "台", scope: "成品仓待发运批次 LOT-SZ-260415 共 120 台",
			repID: 104, repName: "赵晴", ownID: 102, ownName: "林敏", revID: 103, revName: "周远",
			deptName: "客户质量组", dueDate: now.AddDate(0, 0, 4).Format("2006-01-02"),
			slaCont: tsHours(30), slaCapa: tsHours(4),
			slaEsc: 1, slaEscLvl: 1, fastTrack: 1,
			createdAt: ts(3), updatedAt: tsHours(3),
		},
		{
			id: "case-q-2026-0016", caseNo: "Q-2026-0016",
			title: "云台底座 CNC 孔位同轴度超差 +0.06mm",
			desc: "供应商来料 CNC 加工云台底座装配时出现偏心卡滞，三坐标测量同轴度偏离公差上限。首轮验证 30 件通过 28 件未达 100% 门槛已退回整改，现已完成二次修模并排定第 2 轮抽样验证。",
			status: "verifying", severity: "S2", initSev: "S2", src: "supplier",
			prodCode: "P-GIMBAL-02", prodName: "三轴增稳云台模块", lot: "LOT-DG-260405",
			factory: "深圳一厂", loc: "IQC 三坐标检测室", supplier: "东莞恒精密压铸厂", customer: "",
			defectQty: 300, unit: "件", scope: "批次 LOT-DG-260405 来料 300 件全检筛选",
			repID: 101, repName: "陈明", ownID: 105, ownName: "吴涛", revID: 103, revName: "周远",
			deptName: "供应商质量部", dueDate: now.AddDate(0, 0, 6).Format("2006-01-02"),
			slaCont: ts(10), slaCapa: now.AddDate(0, 0, 6).Format(time.RFC3339),
			slaEsc: 0, slaEscLvl: 0, fastTrack: 0,
			createdAt: ts(12), updatedAt: ts(1),
		},
		{
			id: "case-q-2026-0015", caseNo: "Q-2026-0015",
			title: "SMT 贴片锡膏回温记录缺失两班次",
			desc: "季度体系内审抽查 SMT 产线时发现夜班两班次锡膏解冻回温电子台账漏签，已完成在制品排查、补录防呆扫码校验并由独立质量复核人关闭。",
			status: "closed", severity: "S3", initSev: "S3", src: "audit",
			prodCode: "P-CTRL-05", prodName: "飞控主板 V3.2", lot: "LOT-SZ-260328",
			factory: "深圳一厂", loc: "SMT 贴片车间 3 号线", supplier: "", customer: "",
			defectQty: 40, unit: "片", scope: "3 号线夜班两班次 40 片 PCBA X-Ray 复核",
			repID: 102, repName: "林敏", ownID: 105, ownName: "吴涛", revID: 103, revName: "周远",
			deptName: "体系审核组", dueDate: now.AddDate(0, 0, -2).Format("2006-01-02"),
			slaCont: ts(18), slaCapa: ts(5),
			slaEsc: 0, slaEscLvl: 0, fastTrack: 0,
			closeReason: "连续 20 批次回温扫码拦截 100% 达标，X-Ray 焊接无虚焊气泡，独立复核通过关闭。",
			closedBy: 103, closedByName: "周远", closedAt: ts(4),
			createdAt: ts(20), updatedAt: ts(4),
		},
		{
			id: "case-q-2026-0019", caseNo: "Q-2026-0019",
			title: "总装二线巡检发现 M3 机臂螺钉滑丝异常",
			desc: "巡检员抽查同批次 LOT-SZ-260412 机臂装配位时再次发现 3 颗螺钉打滑，系统已提示与 Q-2026-0017 疑似重复并建立关联建议，保留独立原始记录待分诊。",
			status: "new", severity: "S3", initSev: "S3", src: "manual",
			prodCode: "P-DRONE-01", prodName: "工业巡检无人机机架", lot: "LOT-SZ-260412",
			factory: "深圳一厂", loc: "总装二线巡检点", supplier: "精工紧固件科技（苏州）有限公司", customer: "",
			defectQty: 12, unit: "件", scope: "总装二线工位料盒待确认",
			repID: 106, repName: "许航", ownID: 102, ownName: "林敏", revID: 103, revName: "周远",
			deptName: "制造质量部", dueDate: now.AddDate(0, 0, 20).Format("2006-01-02"),
			slaCont: now.Add(24 * time.Hour).Format(time.RFC3339), slaCapa: now.AddDate(0, 0, 20).Format(time.RFC3339),
			slaEsc: 0, slaEscLvl: 0, fastTrack: 0,
			createdAt: tsHours(5), updatedAt: tsHours(5),
		},
		{
			id: "case-q-2026-0014", caseNo: "Q-2026-0014",
			title: "外箱防潮警示标签批次印刷偏移",
			desc: "惠州二厂出货外箱防潮标签印刷偏移超过 3mm，首版关闭后 4 月复检再次复发，已执行重开事件进入二次 CAPA 改进。",
			status: "reopened", severity: "S4", initSev: "S4", src: "inspect",
			prodCode: "P-PACK-03", prodName: "航运防震包装箱", lot: "LOT-HZ-260319",
			factory: "惠州二厂", loc: "包装发货区", supplier: "华彩印刷包装有限公司", customer: "",
			defectQty: 85, unit: "箱", scope: "惠州二厂成品包装库 LOT-HZ-260319",
			repID: 101, repName: "陈明", ownID: 106, ownName: "许航", revID: 103, revName: "周远",
			deptName: "包装工程部", dueDate: now.AddDate(0, 0, 15).Format("2006-01-02"),
			slaCont: ts(22), slaCapa: now.AddDate(0, 0, 15).Format(time.RFC3339),
			slaEsc: 0, slaEscLvl: 0, fastTrack: 0,
			reopenCount: 1, reopenReason: "惠州二厂 4 月抽检再次发现外箱警示标签偏移 > 3mm，需重开固化印刷定位治具。",
			createdAt: ts(26), updatedAt: ts(2),
		},
	}

	for _, c := range cases {
		if _, err := tx.Exec(
			`INSERT INTO q_cases (
				id, case_no, title, description, status, severity, initial_severity, source_type,
				product_code, product_name, lot_no, factory_name, location_found, supplier_name, customer_name,
				defect_qty, unit, containment_scope, reporter_id, reporter_name, owner_id, owner_name, owner_avatar,
				reviewer_id, reviewer_name, department_id, department_name, due_date, sla_containment_due_at, sla_capa_due_at,
				sla_escalated, sla_escalation_level, urgent_fast_track, close_reason, closed_by, closed_by_name, closed_at,
				reopen_count, reopen_reason, reject_reason, external_source_key, version, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 1, ?, ?)`,
			c.id, c.caseNo, c.title, c.desc, c.status, c.severity, c.initSev, c.src,
			c.prodCode, c.prodName, c.lot, c.factory, c.loc, c.supplier, c.customer,
			c.defectQty, c.unit, c.scope, c.repID, c.repName, c.ownID, c.ownName,
			c.revID, c.revName, c.deptName, c.dueDate, c.slaCont, c.slaCapa,
			c.slaEsc, c.slaEscLvl, c.fastTrack, c.closeReason, c.closedBy, c.closedByName, c.closedAt,
			c.reopenCount, c.reopenReason, c.createdAt, c.updatedAt,
		); err != nil {
			return err
		}
	}

	// 2. Case Sources (external references without direct cross-DB coupling)
	sources := []struct {
		id, caseID, sys, extID, extVer, summary string
	}{
		{"src-0017", "case-q-2026-0017", "inspect", "INS-2026-0412-09", "v1", "来料检验报告：M3 螺钉破坏扭矩均值 0.62 N·m，判定 NG"},
		{"src-0018", "case-q-2026-0018", "helpdesk", "HD-2026-8821", "v1", "客户现场低温告警反馈工单引用"},
		{"src-0016", "case-q-2026-0016", "inspect", "INS-2026-0405-03", "v2", "IQC 三坐标测量报告：同轴度 0.08mm > 0.02mm 上限"},
	}
	for _, s := range sources {
		if _, err := tx.Exec(
			`INSERT INTO case_sources (id, case_id, source_system, external_id, external_version, summary, payload_json, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, '{}', ?)`,
			s.id, s.caseID, s.sys, s.extID, s.extVer, s.summary, ts(5),
		); err != nil {
			return err
		}
	}

	// 3. Containments (Q-2026-0017 has exact 480 quarantined -> ready to release 470 leaving 10!)
	containments := []struct {
		id, caseID, aType, scopeObj, scopeDetail            string
		quarantined, released, scrapped, remaining          int
		unit                                                string
		ownID                                               int64
		ownName, status, note, dueAt, createdAt, updatedAt  string
	}{
		{
			id: "cont-0017-1", caseID: "case-q-2026-0017", aType: "freeze_lot",
			scopeObj: "批次 LOT-SZ-260412 · 深圳一厂总装二线与线边仓",
			scopeDetail: "冻结全部 M3 来料紧固件及已装配机架半成品，禁止转序放行，待全检筛选与复紧。",
			quarantined: 480, released: 0, scrapped: 0, remaining: 480,
			unit: "件", ownID: 102, ownName: "林敏", status: "active",
			note: "已贴红色隔离标签并锁定 MES 流转条码，WMS 状态同步标记待检。",
			dueAt: ts(5), createdAt: ts(6), updatedAt: ts(5),
		},
		{
			id: "cont-0018-1", caseID: "case-q-2026-0018", aType: "hold_release",
			scopeObj: "成品仓批次 LOT-SZ-260415 待出货整机",
			scopeDetail: "紧急先遏制后补证据：暂停发运 120 台同批次整机，待低温老化室复测电调 MOS 温升。",
			quarantined: 120, released: 0, scrapped: 0, remaining: 120,
			unit: "台", ownID: 102, ownName: "林敏", status: "active",
			note: "S1 严重度自动生成遏制任务，发货单已拦截。",
			dueAt: tsHours(30), createdAt: ts(3), updatedAt: ts(3),
		},
		{
			id: "cont-0016-1", caseID: "case-q-2026-0016", aType: "sort_inspect",
			scopeObj: "来料批次 LOT-DG-260405 云台底座",
			scopeDetail: "全检 300 件：240 件在公差带内放行装配，60 件孔位超差报废退供应商。",
			quarantined: 300, released: 240, scrapped: 60, remaining: 0,
			unit: "件", ownID: 105, ownName: "吴涛", status: "released",
			note: "全部 300 件分选完毕（240 放行 + 60 报废 = 300 守恒）。",
			dueAt: ts(11), createdAt: ts(12), updatedAt: ts(9),
		},
	}
	for _, ct := range containments {
		if _, err := tx.Exec(
			`INSERT INTO containments (
				id, case_id, action_type, scope_object, scope_detail,
				quarantined_qty, released_qty, scrapped_qty, remaining_qty, unit,
				owner_id, owner_name, status, evidence_note, due_at, version,
				created_by, created_by_name, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 101, '陈明', ?, ?)`,
			ct.id, ct.caseID, ct.aType, ct.scopeObj, ct.scopeDetail,
			ct.quarantined, ct.released, ct.scrapped, ct.remaining, ct.unit,
			ct.ownID, ct.ownName, ct.status, ct.note, ct.dueAt, ct.createdAt, ct.updatedAt,
		); err != nil {
			return err
		}
	}

	// 4. Root Cause Findings (5 Why for Q-2026-0017 & Fishbone for Q-2026-0016)
	if _, err := tx.Exec(
		`INSERT INTO root_cause_findings (
			id, case_id, method, category, summary, whys_json, measurements_json, interviews_json, evidence_refs_json,
			revision, is_confirmed, created_by, created_by_name, created_at, updated_at
		) VALUES (?, ?, 'five_why', 'material', ?, ?, ?, ?, ?, 2, 1, 102, '林敏', ?, ?)`,
		"rca-0017-1", "case-q-2026-0017",
		"供应商电镀槽液参数漂移导致摩擦系数偏高，且来料 IQC 检验规范缺少破坏扭矩抽检项",
		`["Why 1: 机臂紧固后出现松动，抽测锁付残余扭矩仅 0.62 N·m（标准 0.85±0.05 N·m）","Why 2: M3 螺钉表面镀锌钝化层过厚且润滑剂不足，导致扭矩-轴力转化率下降","Why 3: 供应商热处理后电镀线槽温偏高 6°C 未触发报警，批次工艺漂移","Why 4: 深圳一厂 IQC 仅检验螺纹通止规与长度，未对紧固件抽测破坏扭矩","Why 5: 《紧固件来料检验规范 WI-IQC-018》R2 版未将关键承力螺钉纳入扭矩必检项"]`,
		`["批次 LOT-SZ-260412 抽测 10 颗扭矩：0.59~0.65 N·m（标准 0.85±0.05 N·m）","金相切片测得镀层厚度 14.2 μm（要求 6~10 μm）"]`,
		`["访谈供应商工艺主管王工：确认 4 月 10 日夜班电镀线温控探头漂移","访谈总装二线班长：电动批头校准证书有效（CAL-SZ-0142）"]`,
		`["WI-IQC-018-R2","Torque-Lab-Report-260413.pdf"]`,
		ts(5), ts(4),
	); err != nil {
		return err
	}

	if _, err := tx.Exec(
		`INSERT INTO root_cause_findings (
			id, case_id, method, category, summary, whys_json, measurements_json, interviews_json, evidence_refs_json,
			revision, is_confirmed, created_by, created_by_name, created_at, updated_at
		) VALUES (?, ?, 'fishbone', 'machine', ?, ?, ?, ?, ?, 1, 1, 105, '吴涛', ?, ?)`,
		"rca-0016-1", "case-q-2026-0016",
		"外协 CNC 加工中心 2 号治具定位销累计磨损 0.045mm，且缺少每 200 件强制首末件三坐标巡检",
		`["定位销材质硬度不足，连续加工 4,000 件后产生偏磨","首检合格后中途未执行过程抽检"]`,
		`["三坐标实测 15 件底座孔位同轴度：0.055~0.082mm（公差 <= 0.02mm）"]`,
		`["供应商工艺确认已订购 HRC62 硬质合金定位销替换"]`,
		`["CMM-Report-DG-260406.pdf"]`,
		ts(10), ts(10),
	); err != nil {
		return err
	}

	// 5. CAPA Actions (with prerequisite dependency chain on Q-2026-0017!)
	capas := []struct {
		id, caseID, no, aType, title, desc, depsJSON string
		ownID                                        int64
		ownName, dueDate, status, compNote, evNote   string
		compBy                                       int64
		compByName, compAt, createdAt, updatedAt     string
	}{
		{
			id: "capa-0017-1", caseID: "case-q-2026-0017", no: "CAPA-0017-1", aType: "corrective",
			title: "更换合格批次 M3-SS304 螺钉并对在制机架全检复紧",
			desc: "供应商重新电镀并出具全检扭矩报告后补发合格料，对已隔离批次机架按 0.85 N·m 复紧并打防松漆点。",
			depsJSON: "[]", ownID: 102, ownName: "林敏", dueDate: "2026-04-28",
			status: "completed", compNote: "补发批次实测扭矩 0.86 N·m，在制机架复紧完成率 100%。",
			evNote: "复紧记录表 + 扭矩枪点检日志已归档", compBy: 102, compByName: "林敏", compAt: ts(3),
			createdAt: ts(5), updatedAt: ts(3),
		},
		{
			id: "capa-0017-2", caseID: "case-q-2026-0017", no: "CAPA-0017-2", aType: "doc_change",
			title: "修订《紧固件来料检验规范 WI-IQC-018》新增扭矩抽检项",
			desc: "将 P-DRONE-01 承力类紧固件纳入每批 5 件破坏扭矩与镀层厚度必检项，更新至 R3 受控版本。",
			depsJSON: `["capa-0017-1"]`, ownID: 105, ownName: "吴涛", dueDate: "2026-05-04",
			status: "completed", compNote: "WI-IQC-018 R3 已签核受控发布并下发 IQC 工位。",
			evNote: "文件受控单 ECN-2026-089", compBy: 105, compByName: "吴涛", compAt: ts(2),
			createdAt: ts(5), updatedAt: ts(2),
		},
		{
			id: "capa-0017-3", caseID: "case-q-2026-0017", no: "CAPA-0017-3", aType: "training",
			title: "开展深圳一厂 IQC 与总装班组扭矩控制与新规范培训考核",
			desc: "依据修订后的 WI-IQC-018 R3 对全体检验员及班组长进行实操培训，考核 90 分以上方能上岗。",
			depsJSON: `["capa-0017-2"]`, ownID: 102, ownName: "林敏", dueDate: "2026-05-10",
			status: "in_progress", compNote: "", evNote: "已完成首场宣贯，待夜班人员实操签核",
			compBy: 0, compByName: "", compAt: "",
			createdAt: ts(4), updatedAt: ts(1),
		},
		{
			id: "capa-0016-1", caseID: "case-q-2026-0016", no: "CAPA-0016-1", aType: "corrective",
			title: "更换 CNC 夹具硬质合金定位销并重新标定零点",
			desc: "供应商更换全部 4 套夹具定位销并出具激光干涉仪校准单。",
			depsJSON: "[]", ownID: 105, ownName: "吴涛", dueDate: now.AddDate(0, 0, -3).Format("2006-01-02"),
			status: "completed", compNote: "4 套夹具定位销更换完毕，同轴度恢复至 0.008mm。",
			evNote: "夹具验收单 FIX-260410", compBy: 105, compByName: "吴涛", compAt: ts(5),
			createdAt: ts(10), updatedAt: ts(5),
		},
		{
			id: "capa-0016-2", caseID: "case-q-2026-0016", no: "CAPA-0016-2", aType: "preventive",
			title: "建立每 200 件强制三坐标首末件巡检与 SPC 预警",
			desc: "在供应商控制计划中增加 CPK >= 1.67 监控门限，偏离即停机换销。",
			depsJSON: `["capa-0016-1"]`, ownID: 105, ownName: "吴涛", dueDate: now.AddDate(0, 0, -1).Format("2006-01-02"),
			status: "completed", compNote: "SPC 巡检表已上线执行。",
			evNote: "供应商控制计划 CP-DG-09", compBy: 105, compByName: "吴涛", compAt: ts(2),
			createdAt: ts(10), updatedAt: ts(2),
		},
	}
	for _, a := range capas {
		if _, err := tx.Exec(
			`INSERT INTO capa_actions (
				id, case_id, action_no, action_type, title, description, depends_on_ids_json,
				owner_id, owner_name, due_date, status, completion_note, evidence_note,
				completed_by, completed_by_name, completed_at, version, created_by, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 102, ?, ?)`,
			a.id, a.caseID, a.no, a.aType, a.title, a.desc, a.depsJSON,
			a.ownID, a.ownName, a.dueDate, a.status, a.compNote, a.evNote,
			a.compBy, a.compByName, a.compAt, a.createdAt, a.updatedAt,
		); err != nil {
			return err
		}
	}

	// 6. Verifications (Q-2026-0016 has failed Round 1 + planned Round 2; Q-2026-0015 has passed Round 1)
	if _, err := tx.Exec(
		`INSERT INTO verifications (
			id, case_id, round_no, plan_sample_size, observation_window_days, pass_threshold_bps,
			sampling_method, criteria_note, status, observed_qty, pass_qty, fail_qty, invalid_qty,
			pass_rate_bps, result_note, verifier_id, verifier_name, planned_by, planned_at, verified_at
		) VALUES
		('ver-0016-1', 'case-q-2026-0016', 1, 30, 7, 10000, '连续3批每批随机抽检10件', '同轴度 <= 0.02mm，零缺陷通过（100%）', 'failed', 30, 28, 2, 0, 9333, '第 2 批发现 2 件同轴度 0.026mm，自动判失败并退回 CAPA 追加夹具锁紧力点检。', 103, '周远', 103, ?, ?),
		('ver-0016-2', 'case-q-2026-0016', 2, 30, 7, 10000, '整改后连续3批每批随机抽检10件', '同轴度 <= 0.02mm，要求 30/30 全部通过', 'planned', 0, 0, 0, 0, 0, '', 0, '', 103, ?, ''),
		('ver-0015-1', 'case-q-2026-0015', 1, 20, 14, 10000, '连续20班次SMT产线抽查', '回温扫码防呆拦截记录 100% 完整且 X-Ray 无异常', 'passed', 20, 20, 0, 0, 10000, '连续 20 班次全检合格，无漏签现象。', 103, '周远', 103, ?, ?)`,
		ts(6), ts(4), ts(1), ts(10), ts(5),
	); err != nil {
		return err
	}

	// 7. Duplicate suggestion link (Q-2026-0019 -> Q-2026-0017)
	if _, err := tx.Exec(
		`INSERT INTO case_links (id, case_id, linked_case_id, link_type, reason, confirmed, created_by, created_by_name, created_at)
		 VALUES ('lnk-0019-0017', 'case-q-2026-0019', 'case-q-2026-0017', 'duplicate_suggestion', '同产品 P-DRONE-01 且同批次 LOT-SZ-260412，系统建议核对是否同一质量事件（不自动合并）', 0, 0, 'System', ?)`,
		tsHours(5),
	); err != nil {
		return err
	}

	// 8. Comments
	if _, err := tx.Exec(
		`INSERT INTO case_comments (id, case_id, content, author_id, author_name, author_avatar, created_at)
		 VALUES
		 ('cmt-0017-1', 'case-q-2026-0017', '已完成批次 LOT-SZ-260412 共 480 件物料与半成品隔离，供应商承诺 48 小时内空运补发复检合格螺钉。', 102, '林敏', '', ?),
		 ('cmt-0017-2', 'case-q-2026-0017', 'WI-IQC-018 R3 规范已发布，待培训 CAPA-0017-3 完成后立即排定 30 件扭矩效果验证。', 103, '周远', '', ?)`,
		ts(5), ts(1),
	); err != nil {
		return err
	}

	// 9. Audit Events
	if _, err := tx.Exec(
		`INSERT INTO case_events (id, case_id, event_type, actor_id, actor_name, before_json, after_json, reason, request_id, created_at)
		 VALUES
		 ('evt-0017-1', 'case-q-2026-0017', 'case.created', 101, '陈明', '', '{"status":"new","severity":"S2"}', '来料检验异常转入 QMS 闭环，S2 自动触发遏制任务', 'seed-1', ?),
		 ('evt-0017-2', 'case-q-2026-0017', 'containment.created', 102, '林敏', '', '{"quarantined_qty":480,"scope":"批次 LOT-SZ-260412"}', '冻结隔离 480 件', 'seed-2', ?),
		 ('evt-0017-3', 'case-q-2026-0017', 'root_cause.recorded', 102, '林敏', '', '{"method":"five_why","revision":2}', '确认供应商电镀漂移与来料扭矩漏检根因', 'seed-3', ?),
		 ('evt-0018-1', 'case-q-2026-0018', 'sla.escalated', 0, 'System', '{"sla_escalated":0}', '{"sla_escalated":1,"level":1}', 'S1 遏制/CAPA 超期自动升级至质量管理员', 'seed-4', ?),
		 ('evt-0016-1', 'case-q-2026-0016', 'verification.failed', 103, '周远', '{"status":"verifying"}', '{"status":"actioning","pass_qty":28,"plan_sample_size":30}', '首轮抽样 28/30 (93.33%) 未达 100% 门槛，自动退回行动中', 'seed-5', ?)`,
		ts(6), ts(5), ts(4), tsHours(3), ts(4),
	); err != nil {
		return err
	}

	// 10. Outbox Sample Events (showing delivered + failed retryable event)
	if _, err := tx.Exec(
		`INSERT INTO outbox_events (id, topic, entity_type, entity_id, payload_json, status, attempts, last_error, next_retry_at, created_at, updated_at)
		 VALUES
		 ('out-0017-1', 'qms.containment.auto_created', 'case', 'case-q-2026-0017', '{"case_no":"Q-2026-0017","severity":"S2","owner":"林敏"}', 'delivered', 1, '', '', ?, ?),
		 ('out-0018-1', 'qms.sla.escalated', 'case', 'case-q-2026-0018', '{"case_no":"Q-2026-0018","severity":"S1","level":1}', 'failed', 2, 'webhook endpoint timeout (demo retryable event)', ?, ?, ?)`,
		ts(6), ts(6), now.Add(15*time.Minute).Format(time.RFC3339), tsHours(3), tsHours(2),
	); err != nil {
		return err
	}

	return tx.Commit()
}
