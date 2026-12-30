package seed

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"time"

	"github.com/dootask/feeds/internal/model"
	"github.com/dootask/feeds/internal/parser"
)

func sha256Hex(raw string) string {
	s := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(s[:])
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func EnsureSeed(sqlDB *sql.DB, skip bool) error {
	if skip {
		return nil
	}
	var count int
	if err := sqlDB.QueryRow(`SELECT COUNT(*) FROM channels`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC()
	ts := func(d time.Duration) string {
		return now.Add(d).Format(time.RFC3339)
	}

	// 1. Channels
	channels := []struct {
		id, code, name, desc, vis string
		ownerID                   int64
		deptID                    int
		deptName                  string
		groupID                   int64
		groupName                 string
	}{
		{
			id: "ch_ai_cloud", code: "RADAR-CLOUD", name: "AI 与云原生前沿",
			desc: "追踪云原生基础设施、推理引擎、开源发布与工程实践，支持跨源同文聚类与每日简报。",
			vis: "team", groupID: 101, groupName: "研发技术情报群",
		},
		{
			id: "ch_sec_comp", code: "RADAR-SEC", name: "安全漏洞与合规预警",
			desc: "监控高危 CVE 公告、供应链安全通报与行业合规动态，命中高危规则即时告警。",
			vis: "team", groupID: 102, groupName: "安全应急响应群",
		},
		{
			id: "ch_personal_demo", code: "MY-PRIVATE", name: "我的私人关注",
			desc: "个人私有订阅分组，仅本人可见，不随频道复制且禁止进入任何公开精选页面。",
			vis: "personal", ownerID: 1,
		},
	}

	for _, c := range channels {
		_, err := sqlDB.Exec(
			`INSERT INTO channels(id, code, name, description, visibility, owner_user_id, department_id, department_name,
			   editor_ids_json, target_group_id, target_group_name, quiet_start, quiet_end, timezone, max_pushes_per_day,
			   is_template, status, version, created_by, created_at, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, '22:00', '08:00', 'Asia/Shanghai', 20, 0, 'active', 1, 1, ?, ?)`,
			c.id, c.code, c.name, c.desc, c.vis, c.ownerID, c.deptID, c.deptName, c.groupID, c.groupName, ts(-72*time.Hour), ts(-2*time.Hour),
		)
		if err != nil {
			return err
		}
	}

	// 2. Sources (covering active, backoff yellow, paused red, and private_personal)
	sources := []struct {
		id, chID, scope string
		ownerID         int64
		title, feedURL, siteURL, feedType, lang string
		tags            []string
		interval        int
		status          string
		enabled         int
		etag            string
		failures        int
		backoffUntil    string
		nextFetch       string
		lastFetched     string
		lastSuccess     string
		lastErr         string
		httpStatus      int
	}{
		{
			id: "src_cn_weekly", chID: "ch_ai_cloud", scope: "public_team",
			title: "Cloud Native Weekly", feedURL: "https://feeds.example.org/cloud-native/rss.xml",
			siteURL: "https://cloudnative.example.org", feedType: "rss", lang: "zh",
			tags: []string{"Kubernetes", "云原生"}, interval: 30, status: "active", enabled: 1,
			etag: `"cnw-v482"`, nextFetch: ts(25 * time.Minute), lastFetched: ts(-5 * time.Minute), lastSuccess: ts(-5 * time.Minute), httpStatus: 200,
		},
		{
			id: "src_devops_radar", chID: "ch_ai_cloud", scope: "public_team",
			title: "DevOps Radar", feedURL: "https://feeds.example.org/devops-radar/atom.xml",
			siteURL: "https://devopsradar.example.org", feedType: "atom", lang: "zh",
			tags: []string{"DevOps", "SRE"}, interval: 30, status: "active", enabled: 1,
			etag: `"dor-910"`, nextFetch: ts(18 * time.Minute), lastFetched: ts(-12 * time.Minute), lastSuccess: ts(-12 * time.Minute), httpStatus: 304,
		},
		{
			id: "src_ai_infra", chID: "ch_ai_cloud", scope: "public_team",
			title: "AI Infrastructure Digest", feedURL: "https://feeds.example.org/ai-infra/feed.json",
			siteURL: "https://aiinfra.example.org", feedType: "json", lang: "en",
			tags: []string{"AI", "LLM", "GPU"}, interval: 30, status: "backoff", enabled: 1,
			failures: 2, backoffUntil: ts(22 * time.Minute), nextFetch: ts(22 * time.Minute),
			lastFetched: ts(-8 * time.Minute), lastSuccess: ts(-4 * time.Hour),
			lastErr: "HTTP 429 Too Many Requests (Retry-After honored)", httpStatus: 429,
		},
		{
			id: "src_dist_archive", chID: "ch_ai_cloud", scope: "public_team",
			title: "Distributed Systems Archive", feedURL: "https://feeds.example.org/dist-archive/rss.xml",
			siteURL: "https://distarchive.example.org", feedType: "rss", lang: "en",
			tags: []string{"Storage", "Consensus"}, interval: 60, status: "paused", enabled: 0,
			failures: 5, backoffUntil: ts(4 * time.Hour), nextFetch: ts(4 * time.Hour),
			lastFetched: ts(-90 * time.Minute), lastSuccess: ts(-36 * time.Hour),
			lastErr: "HTTP 503 Service Unavailable (auto-paused after 5 consecutive failures)", httpStatus: 503,
		},
		{
			id: "src_cve_feed", chID: "ch_sec_comp", scope: "public_team",
			title: "Global CVE & Cloud Security", feedURL: "https://security.example.org/advisories/atom.xml",
			siteURL: "https://security.example.org", feedType: "atom", lang: "zh",
			tags: []string{"CVE", "安全漏洞"}, interval: 15, status: "active", enabled: 1,
			etag: `"cve-2026-12"`, nextFetch: ts(10 * time.Minute), lastFetched: ts(-5 * time.Minute), lastSuccess: ts(-5 * time.Minute), httpStatus: 200,
		},
		{
			id: "src_reg_watch", chID: "ch_sec_comp", scope: "public_team",
			title: "数据合规与监管周报", feedURL: "https://compliance.example.org/weekly/rss.xml",
			siteURL: "https://compliance.example.org", feedType: "rss", lang: "zh",
			tags: []string{"合规", "隐私保护"}, interval: 60, status: "active", enabled: 1,
			etag: `"reg-104"`, nextFetch: ts(40 * time.Minute), lastFetched: ts(-20 * time.Minute), lastSuccess: ts(-20 * time.Minute), httpStatus: 200,
		},
		{
			id: "src_private_notes", chID: "ch_personal_demo", scope: "private_personal", ownerID: 1,
			title: "个人技术深潜笔记 Feed", feedURL: "https://notes.example.org/personal/rss.xml",
			siteURL: "https://notes.example.org", feedType: "rss", lang: "zh",
			tags: []string{"私有笔记", "架构"}, interval: 60, status: "active", enabled: 1,
			nextFetch: ts(50 * time.Minute), lastFetched: ts(-10 * time.Minute), lastSuccess: ts(-10 * time.Minute), httpStatus: 200,
		},
	}

	for _, s := range sources {
		_, err := sqlDB.Exec(
			`INSERT INTO sources(id, channel_id, scope, owner_user_id, title, feed_url, site_url, feed_type, language,
			   tags_json, poll_interval_min, status, enabled, etag, consecutive_failures, backoff_until, next_fetch_at,
			   last_fetched_at, last_success_at, last_error, last_http_status, version, created_by, created_at, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
			s.id, s.chID, s.scope, s.ownerID, s.title, s.feedURL, s.siteURL, s.feedType, s.lang,
			mustJSON(s.tags), s.interval, s.status, s.enabled, s.etag, s.failures, s.backoffUntil, s.nextFetch,
			s.lastFetched, s.lastSuccess, s.lastErr, s.httpStatus, ts(-72*time.Hour), ts(-5*time.Minute),
		)
		if err != nil {
			return err
		}
	}

	// 3. Clusters & Entries (including a 2-source cluster & a revised entry!)
	type seedEntry struct {
		id, srcID, chID, clusterID, guid, url, title, author, summary, html, lang string
		pubDelta                                                                  time.Duration
		revCount                                                                  int
		revDiff                                                                   *model.RevisionDiff
		triageStatus, priority, assigneeName, triageNote                          string
		assigneeID, linkedTaskID                                                  int64
		linkedTaskName                                                            string
		approvedPublic                                                            int
		approvedTitle                                                             string
		groupPushed                                                               bool
	}

	k8sClusterFP := parser.ComputeClusterFingerprint(
		"Kubernetes 1.33 正式发布：原生 Sidecar 容器全面稳定，调度器吞吐提升 40%",
		"https://cloudnative.example.org/posts/k8s-1-33-release",
	)

	entries := []seedEntry{
		// Two sources reporting the SAME story -> clustered together into cls_k8s_133!
		{
			id: "ent_k8s_src1", srcID: "src_cn_weekly", chID: "ch_ai_cloud", clusterID: "cls_k8s_133",
			guid: "cnw-k8s-133", url: "https://cloudnative.example.org/posts/k8s-1-33-release",
			title: "Kubernetes 1.33 正式发布：原生 Sidecar 容器全面稳定，调度器吞吐提升 40%",
			author: "林致远", lang: "zh",
			summary: "Kubernetes 1.33 带来原生 Sidecar 容器 GA、原地垂直扩缩容 Beta 以及改进后的 Pod 调度队列，在大规模集群中将调度吞吐提升 40% 并显著降低内存占用。",
			html: "<p>Kubernetes 1.33 正式版本现已发布，核心亮点包括：</p><ul><li><strong>原生 Sidecar 容器进入 GA</strong>：日志采集、服务网格代理在 Job 与主容器退出阶段不再阻塞终止。</li><li><strong>原地垂直扩缩容（In-Place Pod Resize）升级至 Beta</strong>：调整 CPU/内存限额无需重启容器。</li><li><strong>调度器性能优化</strong>：在万节点压测中，吞吐量提升 40%，尾延迟下降 31%。</li></ul><p>建议基础设施团队评估现有集群的升级窗口并复核 CRD 兼容性。</p>",
			pubDelta: -2 * time.Hour, triageStatus: "claimed", priority: "high",
			assigneeID: 1, assigneeName: "平台负责人", triageNote: "已纳入 Q2 集群升级评估清单，待核验网格组件兼容性。",
			approvedPublic: 1, approvedTitle: "Kubernetes 1.33 正式发布：原生 Sidecar GA 与调度器性能跃升",
			groupPushed: true,
		},
		{
			id: "ent_k8s_src2", srcID: "src_devops_radar", chID: "ch_ai_cloud", clusterID: "cls_k8s_133",
			guid: "dor-k8s-133", url: "https://devopsradar.example.org/articles/k8s-1-33-highlights",
			title: "Kubernetes 1.33 正式发布：原生 Sidecar 容器全面稳定，调度器吞吐提升 40%",
			author: "DevOps Radar 编辑部", lang: "zh",
			summary: "来自 DevOps Radar 的同题深度报道：重点剖析 Kubernetes 1.33 原地扩缩容对有状态服务的收益、镜像卷挂载机制以及升级前需要检查的弃用 API 列表。",
			html: "<p>DevOps Radar 对 1.33 版本的生产落地视角补充：</p><ul><li><strong>弃用 API 检查</strong>：部分旧版 FlowSchema 与 EndpointSlice 字段将在后续版本移除。</li><li><strong>有状态服务受益明显</strong>：原地调整内存上限后，JVM 与数据库缓存无需触发冷启动。</li></ul>",
			pubDelta: -95 * time.Minute, triageStatus: "pending", priority: "normal",
		},
		// Revised article showing revision diff highlight!
		{
			id: "ent_wasm_rev", srcID: "src_cn_weekly", chID: "ch_ai_cloud", clusterID: "cls_wasm_10",
			guid: "cnw-wasm-comp-10", url: "https://cloudnative.example.org/posts/wasm-component-model-rc",
			title: "WebAssembly 组件模型 1.0 候选规范定稿（修订：补充 WASI 0.2 兼容性说明）",
			author: "周明远", lang: "zh",
			summary: "字节码联盟正式冻结 Wasm Component Model 1.0 候选规范，新增跨语言 WIT 接口稳定承诺，并补充了与 WASI 0.2 运行时的向后兼容迁移指引。",
			html: "<p>字节码联盟今日发布 WebAssembly 组件模型 1.0 候选规范，明确了跨 Rust、Go、Python 与 TypeScript 的二进制接口契约。</p><p><strong>修订补充</strong>：官方新增了 WASI 0.2 到 0.3 异步流接口的平滑兼容层说明，现有插件运行时无需重写宿主绑定。</p>",
			pubDelta: -5 * time.Hour, revCount: 1,
			revDiff: &model.RevisionDiff{
				PreviousTitle:   "WebAssembly 组件模型 1.0 候选规范定稿",
				NewTitle:        "WebAssembly 组件模型 1.0 候选规范定稿（修订：补充 WASI 0.2 兼容性说明）",
				PreviousSummary: "字节码联盟正式冻结 Wasm Component Model 1.0 候选规范，明确跨语言 WIT 接口稳定承诺。",
				NewSummary:      "字节码联盟正式冻结 Wasm Component Model 1.0 候选规范，新增跨语言 WIT 接口稳定承诺，并补充了与 WASI 0.2 运行时的向后兼容迁移指引。",
				ChangedAt:       ts(-3 * time.Hour),
			},
			triageStatus: "pending", priority: "normal",
			approvedPublic: 1, approvedTitle: "WebAssembly 组件模型 1.0 候选规范定稿（含 WASI 0.2 兼容说明）",
		},
		// AI Infrastructure English entry
		{
			id: "ent_vllm_kv", srcID: "src_ai_infra", chID: "ch_ai_cloud", clusterID: "cls_vllm_kv",
			guid: "ai-vllm-kv-2026", url: "https://aiinfra.example.org/reports/disaggregated-kv-cache-serving",
			title: "Disaggregated Prefill-Decode Serving Cuts P99 LLM Latency by 52% on Multi-Node Clusters",
			author: "Maya Chen", lang: "en",
			summary: "Benchmark analysis across 64-GPU inference clusters shows separating prefill and decode pools with RDMA KV-cache transfer halves tail latency under bursty enterprise traffic.",
			html: "<p>A new multi-node inference study benchmarks disaggregated prefill-decode scheduling across mixed long-context and chat workloads.</p><ul><li><strong>Tail Latency</strong>: P99 time-to-first-token improved by 52% under 3x burst traffic.</li><li><strong>Cost Efficiency</strong>: Compute-bound prefill nodes paired with bandwidth-optimized decode nodes increased tokens/dollar by 27%.</li></ul>",
			pubDelta: -7 * time.Hour, triageStatus: "followed", priority: "high",
			assigneeID: 1, assigneeName: "平台负责人", triageNote: "已整理 benchmark 结论并建任务推进推理网关压测。",
			linkedTaskID: 8042, linkedTaskName: "[资讯雷达] 评估分离式 Prefill-Decode 推理架构压测方案",
			approvedPublic: 1, approvedTitle: "分离式 Prefill-Decode 推理集群实测：P99 延迟降低 52%",
		},
		// SRE entry
		{
			id: "ent_otel_prof", srcID: "src_devops_radar", chID: "ch_ai_cloud", clusterID: "cls_otel_prof",
			guid: "dor-otel-profiling", url: "https://devopsradar.example.org/articles/otel-continuous-profiling",
			title: "OpenTelemetry 持续性能剖析信号进入稳定阶段，eBPF 采集开销低于 1%",
			author: "陈思涵", lang: "zh",
			summary: "OpenTelemetry Profiling 信号规范完成冻结，结合 eBPF 无侵入采集可直接将火焰图与分布式链路 TraceID 关联，便于定位跨微服务尾延迟抖动。",
			html: "<p>OpenTelemetry 正式将持续性能剖析（Continuous Profiling）纳入稳定信号族，与 Logs、Metrics、Traces 实现统一关联。</p><p>实测表明，在 Go 与 Rust 微服务中开启 19Hz eBPF 采样后 CPU 开销低于 0.8%。</p>",
			pubDelta: -14 * time.Hour, triageStatus: "pending", priority: "normal",
		},
		// Security CVE urgent entry
		{
			id: "ent_cve_4102", srcID: "src_cve_feed", chID: "ch_sec_comp", clusterID: "cls_cve_4102",
			guid: "cve-2026-4102", url: "https://security.example.org/advisories/CVE-2026-4102",
			title: "高危漏洞预警 CVE-2026-4102：主流 Ingress 控制器路径规范化绕过（CVSS 9.1）",
			author: "安全应急中心", lang: "zh",
			summary: "CVE-2026-4102 影响 1.10.x–1.12.2 版本 Ingress 控制器，特制编码路径可绕过前置鉴权注解。官方已发布 1.12.3 修复版本，建议 24 小时内完成排查与升级。",
			html: "<p><strong>影响范围</strong>：Ingress 控制器 1.10.0 至 1.12.2，启用外部认证回调且包含前缀重写规则的路由。</p><p><strong>缓解与修复</strong>：</p><ol><li>立即升级至 1.12.3 或应用官方补丁。</li><li>临时在边界网关拦截含双重 URL 编码的异常路径请求。</li></ol>",
			pubDelta: -45 * time.Minute, triageStatus: "pending", priority: "urgent",
			approvedPublic: 1, approvedTitle: "高危漏洞预警 CVE-2026-4102：Ingress 控制器路径规范化绕过修复公告",
			groupPushed: true,
		},
		// Security TLS entry
		{
			id: "ent_tls_47d", srcID: "src_cve_feed", chID: "ch_sec_comp", clusterID: "cls_tls_47d",
			guid: "sec-tls-47-days", url: "https://security.example.org/advisories/tls-47-day-roadmap",
			title: "CA/B 论坛确认公共 TLS 证书有效期逐步缩短至 47 天，自动化 ACME 续签成为刚需",
			author: "安全应急中心", lang: "zh",
			summary: "公共信任 TLS 证书最长有效期将分阶段缩减至 200 天、100 天与 47 天。建议全面淘汰手工换证流程，在所有边缘节点与负载均衡启用 ACME 自动轮换与到期告警。",
			html: "<p>CA/B 论坛已正式通过公共 TLS 证书有效期缩短路线图，手工维护证书的组织将面临显著中断风险。</p><p>建议运维团队统一清点外部域名证书并接入自动化续签流水线。</p>",
			pubDelta: -11 * time.Hour, triageStatus: "claimed", priority: "high",
			assigneeID: 1, assigneeName: "平台负责人", triageNote: "核查现有全部外部域名 ACME 自动续签覆盖率。",
		},
		// Compliance entry
		{
			id: "ent_reg_ai", srcID: "src_reg_watch", chID: "ch_sec_comp", clusterID: "cls_reg_ai",
			guid: "reg-ai-checklist-2026", url: "https://compliance.example.org/weekly/enterprise-ai-governance-2026",
			title: "企业级生成式 AI 数据出境与日志留存合规自查清单（2026 修订版）",
			author: "合规研究组", lang: "zh",
			summary: "梳理企业内部署智能助手与知识检索时的数据分类分级、脱敏审计日志保存期限、第三方模型调用协议及用户知情同意要点，附可直接落地的内审核对表。",
			html: "<p>2026 修订版自查清单重点强调以下三项控制点：</p><ul><li>明确区分内部敏感文档与公开可引用素材，禁止未经审批自动外发。</li><li>审计事件须记录操作者、前后差异与时间戳，且不得留存明文凭据。</li><li>定期开展备份恢复与权限撤销演练。</li></ul>",
			pubDelta: -22 * time.Hour, triageStatus: "ignored", priority: "normal",
			triageNote: "已完成季度合规评审，本条归档忽略。",
		},
		// Private personal source entries (strictly isolated, NEVER allowed in public share!)
		{
			id: "ent_priv_sqlite", srcID: "src_private_notes", chID: "ch_personal_demo", clusterID: "cls_priv_sqlite",
			guid: "priv-sqlite-wal", url: "https://notes.example.org/personal/sqlite-wal-tuning",
			title: "个人架构备忘：SQLite WAL 模式下单连接串行写与读并发实测笔记",
			author: "本人笔记", lang: "zh",
			summary: "记录在嵌入式单二进制服务中使用 modernc.org/sqlite 开启 WAL、busy_timeout 与短事务提交时的吞吐基准和锁争用观察。",
			html: "<p>私人笔记：将 <code>SetMaxOpenConns(1)</code> 与 <code>_pragma=journal_mode(WAL)</code> 结合后，Go 服务下零 <code>SQLITE_BUSY</code> 报错，单核 TPS 稳定在 4200+。</p>",
			pubDelta: -3 * time.Hour, triageStatus: "pending", priority: "normal",
		},
		{
			id: "ent_priv_go125", srcID: "src_private_notes", chID: "ch_personal_demo", clusterID: "cls_priv_go125",
			guid: "priv-go125-gc", url: "https://notes.example.org/personal/go-125-runtime-notes",
			title: "Go 1.25 容器 CPU 配额感知与静态镜像体积裁剪清单",
			author: "本人笔记", lang: "zh",
			summary: "汇总 CGO_ENABLED=0 静态构建、-trimpath -ldflags='-s -w' 与前端 Brotli/Gzip 预压缩将全栈容器控制在 30MB 左右的实践步骤。",
			html: "<p>私人笔记：结合 Alpine 3.20 + ca-certificates + tzdata，静态单二进制镜像体积稳定在 25–35 MB 区间。</p>",
			pubDelta: -18 * time.Hour, triageStatus: "pending", priority: "normal",
		},
	}

	insertedClusters := make(map[string]bool)
	for _, e := range entries {
		fp := parser.ComputeClusterFingerprint(e.title, e.url)
		if e.clusterID == "cls_k8s_133" {
			fp = k8sClusterFP
		}
		if !insertedClusters[e.clusterID] {
			insertedClusters[e.clusterID] = true
			srcCount := 1
			if e.clusterID == "cls_k8s_133" {
				srcCount = 2
			}
			pushedAt := ""
			pushCnt := 0
			if e.groupPushed {
				pushedAt = ts(e.pubDelta + 2*time.Minute)
				pushCnt = 1
			}
			_, err := sqlDB.Exec(
				`INSERT INTO clusters(id, channel_id, fingerprint, canonical_title, canonical_url, primary_entry_id,
				   source_count, first_seen_at, last_seen_at, group_pushed_at, group_push_count, created_at, updated_at)
				 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				e.clusterID, e.chID, fp, e.title, e.url, e.id, srcCount,
				ts(e.pubDelta), ts(e.pubDelta), pushedAt, pushCnt, ts(e.pubDelta), ts(e.pubDelta),
			)
			if err != nil {
				return err
			}
		}

		revJSON := ""
		if e.revDiff != nil {
			revJSON = mustJSON(e.revDiff)
		}
		pubTime := ts(e.pubDelta)
		_, err := sqlDB.Exec(
			`INSERT INTO entries(id, source_id, channel_id, cluster_id, guid, canonical_url, content_hash,
			   title, author, summary_text, sanitized_html, language, published_at, fetched_at, updated_at,
			   revision_count, revision_diff_json, is_historical_recovery, created_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
			e.id, e.srcID, e.chID, e.clusterID, e.guid, e.url, parser.ComputeContentHash(e.title, e.summary, e.url),
			e.title, e.author, e.summary, e.html, e.lang, pubTime, pubTime, pubTime, e.revCount, revJSON, pubTime,
		)
		if err != nil {
			return err
		}

		approvedBy := int64(0)
		approvedByName := ""
		approvedAt := ""
		if e.approvedPublic == 1 {
			approvedBy = 1
			approvedByName = "频道编辑"
			approvedAt = ts(e.pubDelta + 20*time.Minute)
		}
		_, err = sqlDB.Exec(
			`INSERT INTO triage(id, entry_id, cluster_id, channel_id, status, assignee_id, assignee_name, priority, note,
			   linked_task_id, linked_task_name, approved_for_public, approved_title, approved_by, approved_by_name,
			   approved_at, version, updated_by, updated_by_name, updated_at, created_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, '频道编辑', ?, ?)`,
			"trg_"+e.id, e.id, e.clusterID, e.chID, e.triageStatus, e.assigneeID, e.assigneeName, e.priority, e.triageNote,
			e.linkedTaskID, e.linkedTaskName, e.approvedPublic, e.approvedTitle, approvedBy, approvedByName, approvedAt, pubTime, pubTime,
		)
		if err != nil {
			return err
		}
	}

	// Update source entry counts
	_, _ = sqlDB.Exec(`UPDATE sources SET total_entries = (SELECT COUNT(*) FROM entries WHERE entries.source_id = sources.id)`)

	// 4. Filter Rules
	rules := []struct {
		id, chID, name, prio, action string
		kw, ph, ex, langs            []string
		groupID                      int64
		groupName                    string
	}{
		{
			id: "rul_cve_urgent", chID: "ch_sec_comp", name: "高危 CVE / 零日漏洞即时告警",
			prio: "high", action: "push_now",
			kw: []string{"CVE", "高危漏洞", "绕过", "零日"}, ph: []string{}, ex: []string{"演练", "误报"}, langs: []string{},
			groupID: 102, groupName: "安全应急响应群",
		},
		{
			id: "rul_k8s_ai_digest", chID: "ch_ai_cloud", name: "云原生与推理加速日报精选",
			prio: "normal", action: "digest",
			kw: []string{"Kubernetes", "WebAssembly", "LLM", "OpenTelemetry", "Prefill"}, ph: []string{}, ex: []string{"赞助商", "广告"}, langs: []string{},
			groupID: 101, groupName: "研发技术情报群",
		},
		{
			id: "rul_noise_ignore", chID: "ch_ai_cloud", name: "过滤营销软文与会议广告",
			prio: "normal", action: "ignore",
			kw: []string{"限时折扣", "大会门票", "赞助推广"}, ph: []string{}, ex: []string{}, langs: []string{},
		},
	}
	for _, r := range rules {
		_, err := sqlDB.Exec(
			`INSERT INTO filter_rules(id, channel_id, name, enabled, priority, action, keywords_json, phrases_json,
			   exclude_words_json, languages_json, source_ids_json, target_group_id, target_group_name,
			   quiet_start, quiet_end, max_daily_pushes, version, created_by, created_at, updated_at)
			 VALUES(?, ?, ?, 1, ?, ?, ?, ?, ?, ?, '[]', ?, ?, '22:00', '08:00', 20, 1, 1, ?, ?)`,
			r.id, r.chID, r.name, r.prio, r.action, mustJSON(r.kw), mustJSON(r.ph), mustJSON(r.ex), mustJSON(r.langs),
			r.groupID, r.groupName, ts(-48*time.Hour), ts(-4*time.Hour),
		)
		if err != nil {
			return err
		}
	}

	// 5. Digest Runs (1 sent + 1 editable draft)
	_, err := sqlDB.Exec(
		`INSERT INTO digest_runs(id, channel_id, title, mode, status, summary_markdown, entry_ids_json, cluster_ids_json,
		   target_group_id, target_group_name, pushed_count, created_by, created_by_name, sent_at, created_at, updated_at)
		 VALUES(?, 'ch_ai_cloud', 'AI 与云原生前沿 · 每日情报简报', 'daily', 'sent', ?, ?, ?, 101, '研发技术情报群', 2, 1, '频道编辑', ?, ?, ?)`,
		"dig_daily_sent",
		"# AI 与云原生前沿 · 每日情报简报\n\n1. **Kubernetes 1.33 正式发布：原生 Sidecar 容器全面稳定，调度器吞吐提升 40%**（2 源同文已合并推送）\n   核心亮点：原生 Sidecar 进入 GA、原地垂直扩缩容 Beta、万节点调度吞吐提升 40%。\n   原文链接：https://cloudnative.example.org/posts/k8s-1-33-release\n\n2. **分离式 Prefill-Decode 推理集群实测：P99 延迟降低 52%**\n   多节点 RDMA KV-Cache 传输在高并发流量下将尾延迟减半。\n   原文链接：https://aiinfra.example.org/reports/disaggregated-kv-cache-serving",
		mustJSON([]string{"ent_k8s_src1", "ent_vllm_kv"}),
		mustJSON([]string{"cls_k8s_133", "cls_vllm_kv"}),
		ts(-90*time.Minute), ts(-2*time.Hour), ts(-90*time.Minute),
	)
	if err != nil {
		return err
	}

	_, err = sqlDB.Exec(
		`INSERT INTO digest_runs(id, channel_id, title, mode, status, summary_markdown, entry_ids_json, cluster_ids_json,
		   target_group_id, target_group_name, pushed_count, created_by, created_by_name, sent_at, created_at, updated_at)
		 VALUES(?, 'ch_sec_comp', '安全漏洞与合规周报（待审核草稿）', 'weekly', 'draft', ?, ?, ?, 102, '安全应急响应群', 0, 1, '频道编辑', '', ?, ?)`,
		"dig_sec_draft",
		"# 安全漏洞与合规周报（草稿）\n\n1. **高危漏洞预警 CVE-2026-4102：Ingress 控制器路径规范化绕过（CVSS 9.1）**\n   请基础设施团队在 24 小时内排查并升级至 1.12.3。\n   原文链接：https://security.example.org/advisories/CVE-2026-4102\n\n2. **CA/B 论坛确认公共 TLS 证书有效期逐步缩短至 47 天**\n   建议全面核查 ACME 自动续签覆盖率。\n   原文链接：https://security.example.org/advisories/tls-47-day-roadmap",
		mustJSON([]string{"ent_cve_4102", "ent_tls_47d"}),
		mustJSON([]string{"cls_cve_4102", "cls_tls_47d"}),
		ts(-30*time.Minute), ts(-30*time.Minute),
	)
	if err != nil {
		return err
	}

	// 6. Public Curated Share Grant (strictly link-only approved items)
	demoToken := "fdpub_demo_cloud_radar_2026"
	_, err = sqlDB.Exec(
		`INSERT INTO share_grants(id, channel_id, name, token_hash, token_preview, raw_token, passcode_hash,
		   allowed_origins, max_uses, use_count, expires_at, revoked_at, created_by, created_by_name, created_at)
		 VALUES('shr_demo_cloud', 'ch_ai_cloud', '云原生与 AI 每周公开精选（仅标题与原链）', ?, 'fdpub_demo…2026', ?, '', '', 0, 0, '', '', 1, '频道编辑', ?)`,
		sha256Hex(demoToken), demoToken, ts(-24*time.Hour),
	)
	if err != nil {
		return err
	}

	return nil
}
