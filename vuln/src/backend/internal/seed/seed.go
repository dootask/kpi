package seed

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"time"

	"github.com/dootask/vuln/internal/model"
	"github.com/dootask/vuln/internal/parser"
)

const (
	// Deterministic synthetic demo user IDs (never real credentials)
	DemoSecurityID = 9001 // 魏澜 · 安全运营
	DemoFixerID    = 9002 // 程宇 · 修复工程师
	DemoVerifierID = 9003 // 唐宁 · 独立复测人
	DemoAuditorID  = 9004 // 沈青 · 合规观察员
)

func EnsureSeed(sqlDB *sql.DB, skipSeed bool) error {
	if skipSeed {
		return nil
	}
	var count int
	if err := sqlDB.QueryRow(`SELECT COUNT(*) FROM systems WHERE workspace_id = ?`, model.DefaultWorkspaceID).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC()
	iso := func(offsetDays int) string {
		return now.AddDate(0, 0, offsetDays).Format(time.RFC3339)
	}
	day := func(offsetDays int) string {
		loc := time.FixedZone("CST", 8*3600)
		return now.In(loc).AddDate(0, 0, offsetDays).Format("2006-01-02")
	}

	tx, err := sqlDB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// 1. Systems (云帆电商)
	sysOMS := "sys-oms-01"
	sysPAY := "sys-pay-02"
	sysERP := "sys-erp-03"

	systems := []struct {
		id, code, name, desc, crit, exp, ownerName string
		ownerID                                    int64
	}{
		{sysOMS, "OMS-01", "订单服务", "云帆电商核心订单撮合与履约编排系统", "critical", "internet_facing", "魏澜", DemoSecurityID},
		{sysPAY, "PAY-02", "清结算网关", "云帆电商支付回调与对账清分网关", "high", "internal_dmz", "程宇", DemoFixerID},
		{sysERP, "ERP-03", "仓储协同服务", "供应链仓配库存同步与发运调度服务", "medium", "internal", "唐宁", DemoVerifierID},
	}
	for _, s := range systems {
		if _, err := tx.Exec(
			`INSERT INTO systems(id, workspace_id, domain_id, code, name, description, owner_id, owner_name, criticality, exposure, status, row_version, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
			s.id, model.DefaultWorkspaceID, model.DefaultDomainID, s.code, s.name, s.desc, s.ownerID, s.ownerName, s.crit, s.exp, iso(-30), iso(-1),
		); err != nil {
			return fmt.Errorf("seed system %s: %w", s.code, err)
		}
	}

	// 2. Role bindings for demo personas
	bindings := []struct {
		id, name, role string
		uid            int64
		sysIDs         []string
	}{
		{"rb-weilan", "魏澜", "security_ops", DemoSecurityID, []string{sysOMS, sysPAY, sysERP}},
		{"rb-chengyu", "程宇", "fixer", DemoFixerID, []string{sysOMS, sysPAY}},
		{"rb-tangning", "唐宁", "verifier", DemoVerifierID, []string{sysOMS, sysPAY, sysERP}},
		{"rb-shenqing", "沈青", "auditor", DemoAuditorID, []string{sysOMS}},
	}
	for _, b := range bindings {
		sj, _ := json.Marshal(b.sysIDs)
		if _, err := tx.Exec(
			`INSERT OR IGNORE INTO role_bindings(id, workspace_id, domain_id, user_id, display_name, role, system_ids_json, status, updated_by, row_version, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, 1, ?, ?)`,
			b.id, model.DefaultWorkspaceID, model.DefaultDomainID, b.uid, b.name, b.role, string(sj), DemoSecurityID, iso(-30), iso(-1),
		); err != nil {
			return fmt.Errorf("seed role %s: %w", b.name, err)
		}
	}

	// 3. Assets (strictly non-routable RFC 2606 .invalid hostnames)
	assetOMS := "asset-oms-demo"
	assetOMSApi := "asset-oms-api-demo"
	assetPAY := "asset-pay-gw-demo"
	assetERP := "asset-erp-worker-demo"
	assets := []struct {
		id, sysID, key, loc, comp string
	}{
		{assetOMS, sysOMS, "oms-demo.invalid", "oms-demo.invalid (order-core-svc)", "pom.xml:jackson-databind"},
		{assetOMSApi, sysOMS, "oms-api-demo.invalid", "oms-api-demo.invalid (edge-gateway)", "nginx/edge-tls.conf"},
		{assetPAY, sysPAY, "pay-gw-demo.invalid", "pay-gw-demo.invalid (settle-api)", "auth/token_policy.go"},
		{assetERP, sysERP, "erp-worker-demo.invalid", "erp-worker-demo.invalid (dispatch-worker)", "logging/audit_formatter.go"},
	}
	for _, a := range assets {
		if _, err := tx.Exec(
			`INSERT INTO asset_refs(id, workspace_id, domain_id, system_id, source, external_key, locator_redacted, component_name, environment, row_version, created_at, updated_at)
			 VALUES (?, ?, ?, ?, 'asset_key', ?, ?, ?, 'production', 1, ?, ?)`,
			a.id, model.DefaultWorkspaceID, model.DefaultDomainID, a.sysID, a.key, a.loc, a.comp, iso(-25), iso(-1),
		); err != nil {
			return fmt.Errorf("seed asset %s: %w", a.key, err)
		}
	}

	// 4. Defensive Synthetic Vulnerability Definitions (zero exploits or real secrets)
	defDep := "def-demo-dep-001"
	defCfg := "def-demo-cfg-002"
	defHdr := "def-demo-hdr-003"
	defAuth := "def-demo-auth-004"
	defLog := "def-demo-log-005"

	defs := []struct {
		id, ns, key, title, desc, cve, cwe, ver, vec, kevDate, adv, patch string
		score                                                             int
		kev                                                               int
	}{
		{
			defDep, "synthetic", "DEMO-DEP-001", "依赖版本待升级 · 序列化组件安全补丁基线",
			"演示用合成规则：订单服务核心依赖库版本低于组织安全基线，存在已知反序列化边界缺陷，需按官方发布说明升级至已修复小版本。",
			"CVE-2027-0001-DEMO", "CWE-1104", "3.1", "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N",
			day(-14), "请参照组件官方安全通告升级至 2.18.3+ 并执行单元测试与回归验证。", "yes", 81, 1,
		},
		{
			defCfg, "synthetic", "DEMO-CFG-002", "TLS 弱密码套件配置收敛",
			"演示用合成规则：网关配置允许旧版 CBC 密码套件，需按安全基线收敛至 TLS 1.2+/AEAD 套件。",
			"", "CWE-327", "3.1", "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N",
			"", "更新边缘网关加密套件列表，仅保留 AEAD（GCM/CHACHA20）算法。", "yes", 65, 0,
		},
		{
			defHdr, "synthetic", "DEMO-HDR-003", "API 响应缺少安全头部策略",
			"演示用合成规则：对外响应未统一配置 X-Content-Type-Options 与严格的 Referrer-Policy。",
			"", "CWE-693", "3.1", "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:N/A:N",
			"", "在统一网关响应头模板中启用标准防御性安全头部。", "yes", 43, 0,
		},
		{
			defAuth, "synthetic", "DEMO-AUTH-004", "内部服务访问令牌有效期超过基线",
			"演示用合成规则：清结算内部服务令牌 TTL 配置超出 24 小时安全基线，需缩短有效期并启用轮换。",
			"", "CWE-613", "3.1", "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:L/A:N",
			"", "将令牌 TTL 收敛至 1 小时以内并开启自动刷新与撤销检查。", "yes", 74, 0,
		},
		{
			defLog, "synthetic", "DEMO-LOG-005", "调试日志模板存在未脱敏字段占位",
			"演示用合成规则：仓储调度日志格式化器缺少字段掩码规则，需统一接入日志脱敏拦截器。",
			"", "CWE-532", "3.1", "CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:M/I:N/A:N",
			"", "启用标准日志字段脱敏过滤器并清理调试级别冗余输出。", "yes", 53, 0,
		},
	}
	for _, d := range defs {
		if _, err := tx.Exec(
			`INSERT INTO vulnerability_defs(id, workspace_id, domain_id, namespace, rule_key, title, description, cve, cwe, cvss_version, cvss_vector, cvss_score_scaled, kev_flag, kev_source_date, advisory_summary, patch_available, row_version, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
			d.id, model.DefaultWorkspaceID, model.DefaultDomainID, d.ns, d.key, d.title, d.desc, d.cve, d.cwe,
			d.ver, d.vec, d.score, d.kev, d.kevDate, d.adv, d.patch, iso(-25), iso(-1),
		); err != nil {
			return fmt.Errorf("seed def %s: %w", d.key, err)
		}
	}

	// 5. Scan Runs (Scan A full multi-source, Scan B partial, Scan C complete with coverage proof)
	scanA := "scan-oms-a-full"
	scanB := "scan-oms-b-partial"
	scanC := "scan-oms-c-retest"

	if _, err := tx.Exec(
		`INSERT INTO scan_runs(id, workspace_id, domain_id, source, format, external_run_key, system_id, started_at, completed_at, scope_manifest, is_complete_scope, coverage_proof, status, total_rows, imported_rows, merged_count, new_instances, reopened_count, suggested_retest_count, error_rows, uncovered_count, redacted_count, remote_url_blocked, created_by, created_by_name, row_version, created_at, updated_at)
		 VALUES
		 (?, ?, ?, 'sca-bom-scanner', 'sarif', 'SCAN-A-20270201-FULL', ?, ?, ?, 'OMS-01 全量依赖+镜像+静态规则扫描 (oms-demo.invalid)', 1, 'manifest:oms-01-full-sha256-a1b2c3', 'committed', 5, 5, 2, 3, 0, 0, 0, 0, 1, 1, ?, '魏澜', 1, ?, ?),
		 (?, ?, ?, 'gateway-config-audit', 'json', 'SCAN-B-20270206-PARTIAL', ?, ?, ?, 'OMS-01 边缘网关配置局部扫描（仅覆盖 TLS 配置，不含依赖清单）', 0, '', 'committed', 1, 1, 1, 0, 0, 0, 0, 2, 0, 0, ?, '魏澜', 1, ?, ?),
		 (?, ?, ?, 'ci-full-verify-scanner', 'csv', 'SCAN-C-20270208-RETEST', ?, ?, ?, 'OMS-01 全量构建复核扫描（覆盖 oms-demo.invalid 与 oms-api-demo.invalid）', 1, 'manifest:oms-01-ci-build-8842-complete', 'committed', 2, 2, 2, 0, 0, 1, 0, 0, 0, 0, ?, '魏澜', 1, ?, ?)`,
		scanA, model.DefaultWorkspaceID, model.DefaultDomainID, sysOMS, iso(-14), iso(-14), DemoSecurityID, iso(-14), iso(-14),
		scanB, model.DefaultWorkspaceID, model.DefaultDomainID, sysOMS, iso(-6), iso(-6), DemoSecurityID, iso(-6), iso(-6),
		scanC, model.DefaultWorkspaceID, model.DefaultDomainID, sysOMS, iso(-2), iso(-2), DemoSecurityID, iso(-2), iso(-2),
	); err != nil {
		return fmt.Errorf("seed scans: %w", err)
	}

	// 6. Vulnerability Instances across complete lifecycle
	locDep := "pom.xml:jackson-databind@2.15.2"
	hashDep := parser.ComputeLocationHash("OMS-01", "oms-demo.invalid", "synthetic", "DEMO-DEP-001", locDep)

	locCfg := "nginx/edge-tls.conf:42"
	hashCfg := parser.ComputeLocationHash("OMS-01", "oms-api-demo.invalid", "synthetic", "DEMO-CFG-002", locCfg)

	locHdr := "gateway/headers.conf:18"
	hashHdr := parser.ComputeLocationHash("OMS-01", "oms-api-demo.invalid", "synthetic", "DEMO-HDR-003", locHdr)

	locAuth := "auth/token_policy.go:88"
	hashAuth := parser.ComputeLocationHash("PAY-02", "pay-gw-demo.invalid", "synthetic", "DEMO-AUTH-004", locAuth)

	locLog := "logging/audit_formatter.go:54"
	hashLog := parser.ComputeLocationHash("ERP-03", "erp-worker-demo.invalid", "synthetic", "DEMO-LOG-005", locLog)

	locDepPay := "go.mod:serializer-compat@1.4.0"
	hashDepPay := parser.ComputeLocationHash("PAY-02", "pay-gw-demo.invalid", "synthetic", "DEMO-DEP-001", locDepPay)

	inst1 := "inst-oms-dep-001"  // remediating, overdue (high), 3 merged observations from Scan A, untouched by partial Scan B
	inst2 := "inst-oms-cfg-002"  // pending_retest (fix submitted by 程宇, Scan C suggested retest, awaiting 唐宁 verification)
	inst3 := "inst-oms-hdr-003"  // accepted_risk (approved, expiring in 10 days)
	inst4 := "inst-pay-auth-004" // reopened (cycle_no = 2, Cycle 1 resolved with preserved duration)
	inst5 := "inst-pay-dep-005"  // resolved (verified by 唐宁 within original SLA)
	inst6 := "inst-erp-log-006"  // exception_pending (false_positive / risk acceptance review pending)

	if _, err := tx.Exec(
		`INSERT INTO instances(
			id, workspace_id, domain_id, instance_code, system_id, asset_id, definition_id,
			location_hash, component_location, first_seen, last_seen, status, priority, original_priority,
			sla_due, original_sla_due, is_overdue, cycle_no, owner_id, owner_name,
			fix_submitter_id, fix_submitter_name, fix_change_ref, fix_evidence, blocked_reason,
			last_retest_suggestion, resolved_at, resolved_duration_sec, row_version, created_at, updated_at
		) VALUES
		(?, ?, ?, 'VULN-OMS-001', ?, ?, ?, ?, ?, ?, ?, 'remediating', 'high', 'high', ?, ?, 1, 1, ?, '程宇', 0, '', '', '', '等待下游支付联调窗口确认升级兼容性', '', '', 0, 3, ?, ?),
		(?, ?, ?, 'VULN-OMS-002', ?, ?, ?, ?, ?, ?, ?, 'pending_retest', 'medium', 'medium', ?, ?, 0, 1, ?, '程宇', ?, '程宇', 'CHG-2027-0207-TLS', '已更新边缘网关 TLS 密码套件基线并完成灰度切换，附配置校验摘要', '', 'Absent in complete scan SCAN-C-20270208-RETEST (coverage: manifest:oms-01-ci-build-8842-complete); pending independent verification', '', 0, 4, ?, ?),
		(?, ?, ?, 'VULN-OMS-003', ?, ?, ?, ?, ?, ?, ?, 'accepted_risk', 'low', 'low', ?, ?, 0, 1, ?, '魏澜', 0, '', '', '', '', '', '', 0, 2, ?, ?),
		(?, ?, ?, 'VULN-PAY-004', ?, ?, ?, ?, ?, ?, ?, 'reopened', 'critical', 'critical', ?, ?, 0, 2, ?, '程宇', 0, '', '', '', '', '', '', 0, 5, ?, ?),
		(?, ?, ?, 'VULN-PAY-005', ?, ?, ?, ?, ?, ?, ?, 'resolved', 'high', 'high', ?, ?, 0, 1, ?, '程宇', ?, '程宇', 'CHG-2027-0203-DEP', '已升级依赖至安全基线 2.18.3 并通过全量单测', '', '', ?, 172800, 4, ?, ?),
		(?, ?, ?, 'VULN-ERP-006', ?, ?, ?, ?, ?, ?, ?, 'exception_pending', 'medium', 'medium', ?, ?, 0, 1, ?, '唐宁', 0, '', '', '', '', '', '', 0, 2, ?, ?)`,
		inst1, model.DefaultWorkspaceID, model.DefaultDomainID, sysOMS, assetOMS, defDep, hashDep, locDep, iso(-14), iso(-2), day(-3), day(-3), DemoFixerID, iso(-14), iso(-1),
		inst2, model.DefaultWorkspaceID, model.DefaultDomainID, sysOMS, assetOMSApi, defCfg, hashCfg, locCfg, iso(-14), iso(-6), day(8), day(8), DemoFixerID, DemoFixerID, iso(-14), iso(-2),
		inst3, model.DefaultWorkspaceID, model.DefaultDomainID, sysOMS, assetOMSApi, defHdr, hashHdr, locHdr, iso(-14), iso(-14), day(45), day(45), DemoSecurityID, iso(-14), iso(-5),
		inst4, model.DefaultWorkspaceID, model.DefaultDomainID, sysPAY, assetPAY, defAuth, hashAuth, locAuth, iso(-22), iso(-1), day(3), day(3), DemoFixerID, iso(-22), iso(-1),
		inst5, model.DefaultWorkspaceID, model.DefaultDomainID, sysPAY, assetPAY, defDep, hashDepPay, locDepPay, iso(-18), iso(-16), day(-10), day(-10), DemoFixerID, DemoFixerID, iso(-16), iso(-18), iso(-16),
		inst6, model.DefaultWorkspaceID, model.DefaultDomainID, sysERP, assetERP, defLog, hashLog, locLog, iso(-10), iso(-10), day(15), day(15), DemoVerifierID, iso(-10), iso(-3),
	); err != nil {
		return fmt.Errorf("seed instances: %w", err)
	}

	// 7. Instance Cycles (preserving Cycle 1 duration on reopened inst4, plus resolved inst5)
	if _, err := tx.Exec(
		`INSERT INTO instance_cycles(id, workspace_id, domain_id, instance_id, cycle_no, opened_at, resolved_at, duration_sec, original_sla_due, effective_sla_due, outcome, reopen_reason, created_at)
		 VALUES
		 ('cyc-1-1', ?, ?, ?, 1, ?, '', 0, ?, ?, 'open', '', ?),
		 ('cyc-2-1', ?, ?, ?, 1, ?, '', 0, ?, ?, 'open', '', ?),
		 ('cyc-3-1', ?, ?, ?, 1, ?, '', 0, ?, ?, 'accepted_risk', '', ?),
		 ('cyc-4-1', ?, ?, ?, 1, ?, ?, 259200, ?, ?, 'resolved', '', ?),
		 ('cyc-4-2', ?, ?, ?, 2, ?, '', 0, ?, ?, 'open', '新发布分支回滚导致令牌 TTL 配置重新超过基线', ?),
		 ('cyc-5-1', ?, ?, ?, 1, ?, ?, 172800, ?, ?, 'resolved', '', ?),
		 ('cyc-6-1', ?, ?, ?, 1, ?, '', 0, ?, ?, 'open', '', ?)`,
		model.DefaultWorkspaceID, model.DefaultDomainID, inst1, iso(-14), day(-3), day(-3), iso(-14),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst2, iso(-14), day(8), day(8), iso(-14),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst3, iso(-14), day(45), day(45), iso(-14),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst4, iso(-22), iso(-19), day(-15), day(-15), iso(-22),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst4, iso(-1), day(3), day(3), iso(-1),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst5, iso(-18), iso(-16), day(-10), day(-10), iso(-18),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst6, iso(-10), day(15), day(15), iso(-10),
	); err != nil {
		return fmt.Errorf("seed cycles: %w", err)
	}

	// 8. Observations (3 multi-source observations merged into inst1 from Scan A!)
	obsRows := []struct {
		id, scanID, assetID, defID, hash, loc, sfk, ev, fixVer, sev, at, instID string
	}{
		{"obs-a-1", scanA, assetOMS, defDep, hashDep, locDep, "sca-oms-dep-001", "SCA 清单检出 jackson-databind 2.15.2 低于组织补丁基线 [REDACTED_SECRET]", "2.18.3", "high", iso(-14), inst1},
		{"obs-a-2", scanA, assetOMS, defDep, hashDep, locDep, "img-oms-dep-001", "容器镜像 SBOM 层 /app/libs 检出相同依赖坐标 jackson-databind 2.15.2", "2.18.3", "high", iso(-14), inst1},
		{"obs-a-3", scanA, assetOMS, defDep, hashDep, locDep, "sast-oms-dep-001", "静态依赖策略扫描命中 DEMO-DEP-001（外部参考链接已拦截 [EXTERNAL_URL_NOT_FETCHED]）", "2.18.3", "high", iso(-14), inst1},
		{"obs-a-4", scanA, assetOMSApi, defCfg, hashCfg, locCfg, "cfg-oms-tls-002", "边缘配置检测到 legacy CBC 套件条目", "TLS1.2-AEAD-ONLY", "medium", iso(-14), inst2},
		{"obs-a-5", scanA, assetOMSApi, defHdr, hashHdr, locHdr, "hdr-oms-003", "响应头模板缺少 X-Content-Type-Options: nosniff", "header-policy-v2", "low", iso(-14), inst3},
		{"obs-b-1", scanB, assetOMSApi, defCfg, hashCfg, locCfg, "cfg-oms-tls-002-b", "局部配置复查仍存在待收敛套件（本扫描不含依赖清单范围）", "TLS1.2-AEAD-ONLY", "medium", iso(-6), inst2},
		{"obs-c-1", scanC, assetOMS, defDep, hashDep, locDep, "ci-oms-dep-001-c", "全量复核扫描仍检出 pom.xml:jackson-databind@2.15.2 未升级", "2.18.3", "high", iso(-2), inst1},
		{"obs-c-2", scanC, assetPAY, defAuth, hashAuth, locAuth, "ci-pay-auth-004-c", "令牌 TTL 检测值 72h 超出 24h 基线（复发周期 2）", "TTL<=1h", "critical", iso(-1), inst4},
		{"obs-p-5", scanA, assetPAY, defDep, hashDepPay, locDepPay, "sca-pay-dep-005", "清结算网关序列化依赖需升级至 2.18.3", "2.18.3", "high", iso(-18), inst5},
		{"obs-e-6", scanA, assetERP, defLog, hashLog, locLog, "sast-erp-log-006", "调试日志格式化规则未绑定掩码过滤器", "mask-filter-v1", "medium", iso(-10), inst6},
	}
	for _, o := range obsRows {
		if _, err := tx.Exec(
			`INSERT INTO observations(id, workspace_id, domain_id, scan_id, asset_id, definition_id, location_hash, component_location, source_finding_key, evidence_redacted, fixed_version, raw_severity, observed_at, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			o.id, model.DefaultWorkspaceID, model.DefaultDomainID, o.scanID, o.assetID, o.defID,
			o.hash, o.loc, o.sfk, o.ev, o.fixVer, o.sev, o.at, o.at,
		); err != nil {
			return fmt.Errorf("seed obs %s: %w", o.id, err)
		}
		if _, err := tx.Exec(
			`INSERT INTO instance_observations(instance_id, observation_id, created_at) VALUES (?, ?, ?)`,
			o.instID, o.id, o.at,
		); err != nil {
			return fmt.Errorf("seed inst_obs %s: %w", o.id, err)
		}
	}

	// 9. Remediation Plans
	if _, err := tx.Exec(
		`INSERT INTO remediation_plans(id, workspace_id, domain_id, plan_code, title, owner_id, owner_name, target_date, change_ref, notes, status, row_version, created_at, updated_at)
		 VALUES
		 ('plan-oms-q1', ?, ?, 'PLAN-OMS-Q1', 'OMS-01 核心依赖与网关基线联合加固计划', ?, '程宇', ?, 'CHG-2027-0210-OMS', '统一升级序列化依赖并收敛边缘 TLS 套件，分批次回归验证，按实例独立复测关闭。', 'active', 2, ?, ?),
		 ('plan-pay-ttl', ?, ?, 'PLAN-PAY-TTL', 'PAY-02 令牌有效期回滚复发专项治理', ?, '程宇', ?, 'CHG-2027-0215-PAY', '排查发布流水线配置漂移并固化令牌 TTL 单元测试门禁。', 'draft', 1, ?, ?)`,
		model.DefaultWorkspaceID, model.DefaultDomainID, DemoFixerID, day(5), iso(-10), iso(-2),
		model.DefaultWorkspaceID, model.DefaultDomainID, DemoFixerID, day(3), iso(-1), iso(-1),
	); err != nil {
		return fmt.Errorf("seed plans: %w", err)
	}
	if _, err := tx.Exec(
		`INSERT INTO plan_instances(plan_id, instance_id, created_at) VALUES
		 ('plan-oms-q1', ?, ?), ('plan-oms-q1', ?, ?), ('plan-pay-ttl', ?, ?)`,
		inst1, iso(-10), inst2, iso(-10), inst4, iso(-1),
	); err != nil {
		return fmt.Errorf("seed plan_instances: %w", err)
	}

	// 10. Retests (independent verification by 唐宁 on inst5 and Cycle 1 of inst4)
	if _, err := tx.Exec(
		`INSERT INTO retests(id, workspace_id, domain_id, instance_id, cycle_no, scan_run_id, verifier_id, verifier_name, coverage_manifest, result, notes, evidence_file_id, verified_at, created_at)
		 VALUES
		 ('rt-pay-5', ?, ?, ?, 1, ?, ?, '唐宁', 'manifest:pay-02-ci-full-verify', 'passed', '独立复核依赖锁定清单与全量构建产物，确认升级至 2.18.3 且无残留旧包。', '', ?, ?),
		 ('rt-pay-4-c1', ?, ?, ?, 1, ?, ?, '唐宁', 'manifest:pay-02-auth-policy-check', 'passed', '第 1 周期配置核验通过，令牌 TTL 已调整为 3600s。', '', ?, ?)`,
		model.DefaultWorkspaceID, model.DefaultDomainID, inst5, scanC, DemoVerifierID, iso(-16), iso(-16),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst4, scanA, DemoVerifierID, iso(-19), iso(-19),
	); err != nil {
		return fmt.Errorf("seed retests: %w", err)
	}

	// 11. Exceptions (1 approved accepted_risk expiring in 10d, 1 pending review)
	if _, err := tx.Exec(
		`INSERT INTO exceptions(id, workspace_id, domain_id, instance_id, type, reason, compensating_control, evidence_file_id, requester_id, requester_name, approver_id, approver_name, expires_at, previous_status, status, review_note, revoke_reason, row_version, created_at, updated_at)
		 VALUES
		 ('exc-oms-hdr', ?, ?, ?, 'accepted_risk', '旧版合作伙伴回调网关正在灰度迁移，统一安全头策略将于下月切换后生效。', 'WAF 边缘策略已统一注入基础安全头并限制仅受控白名单调用。', '', ?, '程宇', ?, '魏澜', ?, 'triaged', 'approved', '核验补偿控制有效，批准限期风险接受，到期前须完成复评。', '', 2, ?, ?),
		 ('exc-erp-log', ?, ?, ?, 'accepted_risk', '仓储调度日志脱敏过滤器需与下一版本消息中间件升级合并发布。', '生产环境已关闭 DEBUG 日志级别并将日志存储限制在受控内网审计集群。', '', ?, '程宇', 0, '', ?, 'triaged', 'pending', '', '', 1, ?, ?)`,
		model.DefaultWorkspaceID, model.DefaultDomainID, inst3, DemoFixerID, DemoSecurityID, day(10), iso(-8), iso(-5),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst6, DemoFixerID, day(30), iso(-3), iso(-3),
	); err != nil {
		return fmt.Errorf("seed exceptions: %w", err)
	}

	// 12. Instance Timeline Events
	if _, err := tx.Exec(
		`INSERT INTO instance_events(id, workspace_id, domain_id, instance_id, cycle_no, from_state, to_state, action, reason, actor_id, actor_name, created_at)
		 VALUES
		 ('ev-1', ?, ?, ?, 1, '', 'new', 'discovered', 'Scan SCAN-A-20270201-FULL 合并 3 条多源观察（SCA/容器镜像/SAST）', ?, '魏澜', ?),
		 ('ev-2', ?, ?, ?, 1, 'new', 'triaged', 'triage', '高危依赖 + 离线 KEV 标签，冻结原始 SLA 期限', ?, '魏澜', ?),
		 ('ev-3', ?, ?, ?, 1, 'remediating', 'remediating', 'partial_scan_absent', 'Scan SCAN-B-20270206-PARTIAL 为部分范围扫描，不改变修复状态', ?, '魏澜', ?),
		 ('ev-4', ?, ?, ?, 1, 'remediating', 'pending_retest', 'complete_scan_retest_suggested', '全量扫描 SCAN-C-20270208-RETEST 未再检出，生成待独立复测建议', ?, '魏澜', ?),
		 ('ev-5', ?, ?, ?, 2, 'resolved', 'reopened', 'recurrence_detected', '周期 1 已验证关闭，新扫描再次检出，开启第 2 修复周期并保留原耗时', ?, '魏澜', ?)`,
		model.DefaultWorkspaceID, model.DefaultDomainID, inst1, DemoSecurityID, iso(-14),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst1, DemoSecurityID, iso(-13),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst1, DemoSecurityID, iso(-6),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst2, DemoSecurityID, iso(-2),
		model.DefaultWorkspaceID, model.DefaultDomainID, inst4, DemoSecurityID, iso(-1),
	); err != nil {
		return fmt.Errorf("seed events: %w", err)
	}

	// 13. Versioned Import Templates (CSV + SARIF 2.1.0 defensive samples)
	csvSample := "system_code,asset_external_key,locator_redacted,rule_namespace,rule_key,title,cve,cwe,cvss_version,cvss_vector,cvss_score,component_location,source_finding_key,evidence_redacted,fixed_version,severity\nOMS-01,oms-demo.invalid,oms-demo.invalid (order-core-svc),synthetic,DEMO-DEP-001,依赖版本待升级,CVE-2027-0001-DEMO,CWE-1104,3.1,CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N,8.1,pom.xml:jackson-databind@2.15.2,demo-csv-001,SCA 清单检测到低于基线版本,2.18.3,high\n"
	sarifSample := `{"version":"2.1.0","runs":[{"tool":{"driver":{"name":"demo-sast","rules":[{"id":"DEMO-DEP-001","shortDescription":{"text":"依赖版本待升级 · 防御性示例"},"properties":{"cwe":"CWE-1104","security-severity":"8.1"}}]}},"properties":{"system_code":"OMS-01","asset_external_key":"oms-demo.invalid"},"results":[{"ruleId":"DEMO-DEP-001","level":"error","message":{"text":"静态依赖检查命中低于安全基线的序列化库版本"},"locations":[{"physicalLocation":{"artifactLocation":{"uri":"pom.xml"},"region":{"startLine":42}}}],"properties":{"component_location":"pom.xml:jackson-databind@2.15.2","fixed_version":"2.18.3"}}]}]}`

	if _, err := tx.Exec(
		`INSERT INTO templates(id, workspace_id, domain_id, code, name, format, latest_version, status, row_version, created_at, updated_at)
		 VALUES
		 ('tpl-csv-std', ?, ?, 'STD-CSV-V1', '通用漏洞扫描 CSV 映射模板', 'csv', 1, 'active', 1, ?, ?),
		 ('tpl-sarif-210', ?, ?, 'SARIF-210-V1', 'SARIF 2.1.0 静态分析子集模板', 'sarif', 1, 'active', 1, ?, ?)`,
		model.DefaultWorkspaceID, model.DefaultDomainID, iso(-30), iso(-30),
		model.DefaultWorkspaceID, model.DefaultDomainID, iso(-30), iso(-30),
	); err != nil {
		return fmt.Errorf("seed templates: %w", err)
	}
	if _, err := tx.Exec(
		`INSERT INTO template_versions(id, template_id, version_no, mapping_json, sample_content, created_by, created_at)
		 VALUES
		 ('tv-csv-1', 'tpl-csv-std', 1, '{"required":["system_code","asset_external_key","rule_key","component_location"]}', ?, ?, ?),
		 ('tv-sarif-1', 'tpl-sarif-210', 1, '{"sarif_version":"2.1.0","remote_url_fetch":false}', ?, ?, ?)`,
		csvSample, DemoSecurityID, iso(-30),
		sarifSample, DemoSecurityID, iso(-30),
	); err != nil {
		return fmt.Errorf("seed template_versions: %w", err)
	}

	// 14. Seed Audit Log
	if _, err := tx.Exec(
		`INSERT INTO audit_events(id, workspace_id, domain_id, entity_type, entity_id, action, actor_id, actor_name, actor_role, before_json, after_json, reason, source, request_id, created_at)
		 VALUES
		 ('aud-seed-1', ?, ?, 'scan_run', ?, 'commit', ?, '魏澜', 'security_ops', '', '{"imported_rows":5,"merged_count":2,"new_instances":3}', '初始化示范多源扫描导入', 'seed', 'seed-init', ?)`,
		model.DefaultWorkspaceID, model.DefaultDomainID, scanA, DemoSecurityID, iso(-14),
	); err != nil {
		return fmt.Errorf("seed audit: %w", err)
	}

	return tx.Commit()
}
