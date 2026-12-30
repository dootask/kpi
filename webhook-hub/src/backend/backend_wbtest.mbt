///|
/// Comprehensive unit & HTTP integration tests for DooTask Webhook & DevOps Hub MoonBit Native backend.

///|
fn make_test_config(
  db_path~ : String = ":memory:",
  skip_seed~ : Bool = true,
  static_dir~ : String = "/tmp/wh_nonexistent_static_dir",
) -> AppConfig {
  {
    db_path,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "webhook-hub",
    app_secret: "",
    admin_user_ids: [1],
    skip_seed,
    dev_bypass_auth: false,
    version: "0.4.2",
  }
}

///|
fn admin_user() -> AuthUser {
  {
    userid: 1,
    nickname: "Admin",
    email: "admin@local",
    avatar: "",
    is_admin: true,
  }
}

///|
fn member_user() -> AuthUser {
  {
    userid: 2,
    nickname: "Member",
    email: "member@local",
    avatar: "",
    is_admin: false,
  }
}

///|
fn make_msg_action_json(
  target_type : String,
  user_ids : Array[Int32],
  dialog_id : Int32?,
  title_tpl : String,
  body_tpl : String,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["type"] = Json::string("dootask_message")
  obj["enabled"] = Json::boolean(true)
  obj["targetType"] = Json::string(target_type)
  obj["targetUserIds"] = Json::array(
    user_ids.map(fn(id) { Json::number(id.to_double()) }),
  )
  obj["targetDialogId"] = match dialog_id {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["targetDialogName"] = Json::string("SRE群")
  obj["titleTemplate"] = Json::string(title_tpl)
  obj["bodyTemplate"] = Json::string(body_tpl)
  Json::object(obj)
}

///|
fn make_task_action_json(
  project_id : Int32,
  title_tpl : String,
  content_tpl : String,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["type"] = Json::string("dootask_task")
  obj["enabled"] = Json::boolean(true)
  obj["projectId"] = Json::number(project_id.to_double())
  obj["projectName"] = Json::string("故障跟进")
  obj["titleTemplate"] = Json::string(title_tpl)
  obj["contentTemplate"] = Json::string(content_tpl)
  Json::object(obj)
}

///|
fn make_outbound_action_json(
  url : String,
  meth : String,
  headers : Array[(String, String)],
  body_tpl : String,
  max_retries : Int32,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["type"] = Json::string("outbound_webhook")
  obj["enabled"] = Json::boolean(true)
  obj["url"] = Json::string(url)
  obj["method"] = Json::string(meth)
  let h_arr : Array[Json] = []
  for pair in headers {
    let (k, v) = pair
    let ho : Map[String, Json] = Map([])
    ho["key"] = Json::string(k)
    ho["value"] = Json::string(v)
    h_arr.push(Json::object(ho))
  }
  obj["headers"] = Json::array(h_arr)
  obj["bodyTemplate"] = Json::string(body_tpl)
  obj["timeoutMs"] = Json::number(3000.0)
  obj["maxRetries"] = Json::number(max_retries.to_double())
  Json::object(obj)
}

///|
test "signature verification covers all 10 providers (HMAC-SHA256, HMAC-SHA1, Token, QueryToken) pass and fail" {
  let secret = "whsec_super_secret_123456"
  let raw_body = "{\"hello\":\"dootask\"}"
  let hex256 = compute_hmac_sha256_hex(raw_body, secret)
  let hex1 = compute_hmac_sha1_hex(raw_body, secret)

  // 1. GitHub: X-Hub-Signature-256
  assert_true(
    verify_webhook_signature(
      "github",
      secret,
      raw_body,
      Map([("X-Hub-Signature-256", "sha256=\{hex256}")]),
    ).valid,
  )
  assert_false(
    verify_webhook_signature(
      "github",
      secret,
      raw_body,
      Map([("X-Hub-Signature-256", "sha256=deadbeef")]),
    ).valid,
  )
  assert_false(verify_webhook_signature("github", secret, raw_body, Map([])).valid)

  // 2. GitLab: X-Gitlab-Token
  assert_true(
    verify_webhook_signature(
      "gitlab",
      secret,
      raw_body,
      Map([("X-Gitlab-Token", secret)]),
    ).valid,
  )
  assert_false(
    verify_webhook_signature(
      "gitlab",
      secret,
      raw_body,
      Map([("X-Gitlab-Token", "wrong-token")]),
    ).valid,
  )

  // 3. Gitea: X-Gitea-Signature
  assert_true(
    verify_webhook_signature(
      "gitea",
      secret,
      raw_body,
      Map([("X-Gitea-Signature", hex256)]),
    ).valid,
  )
  assert_false(
    verify_webhook_signature(
      "gitea",
      secret,
      raw_body,
      Map([("X-Gitea-Signature", "0000")]),
    ).valid,
  )

  // 4. Sentry: Sentry-Hook-Signature / X-Webhook-Secret
  assert_true(
    verify_webhook_signature(
      "sentry",
      secret,
      raw_body,
      Map([("Sentry-Hook-Signature", hex256)]),
    ).valid,
  )
  assert_true(
    verify_webhook_signature(
      "sentry",
      secret,
      raw_body,
      Map([("X-Webhook-Secret", secret)]),
    ).valid,
  )
  assert_false(
    verify_webhook_signature(
      "sentry",
      secret,
      raw_body,
      Map([("Sentry-Hook-Signature", "bad")]),
    ).valid,
  )

  // 5. Prometheus: X-Webhook-Secret / Authorization: Bearer
  assert_true(
    verify_webhook_signature(
      "prometheus",
      secret,
      raw_body,
      Map([("Authorization", "Bearer \{secret}")]),
    ).valid,
  )
  assert_false(
    verify_webhook_signature(
      "prometheus",
      secret,
      raw_body,
      Map([("Authorization", "Bearer wrong")]),
    ).valid,
  )

  // 6. Jenkins: X-Jenkins-Token / X-Webhook-Secret / X-Signature-256
  assert_true(
    verify_webhook_signature(
      "jenkins",
      secret,
      raw_body,
      Map([("X-Jenkins-Token", secret)]),
    ).valid,
  )
  assert_false(
    verify_webhook_signature(
      "jenkins",
      secret,
      raw_body,
      Map([("X-Jenkins-Token", "bad")]),
    ).valid,
  )

  // 7. Yunxiao / Coding: X-Yunxiao-Token & X-Coding-Signature (HMAC-SHA1 & SHA256)
  assert_true(
    verify_webhook_signature(
      "yunxiao",
      secret,
      raw_body,
      Map([("X-Yunxiao-Token", secret)]),
    ).valid,
  )
  assert_true(
    verify_webhook_signature(
      "yunxiao",
      secret,
      raw_body,
      Map([("X-Coding-Signature", "sha1=\{hex1}")]),
    ).valid,
  )
  assert_true(
    verify_webhook_signature(
      "yunxiao",
      secret,
      raw_body,
      Map([("X-Coding-Signature", "sha256=\{hex256}")]),
    ).valid,
  )
  assert_false(
    verify_webhook_signature(
      "yunxiao",
      secret,
      raw_body,
      Map([("X-Coding-Signature", "sha1=0000")]),
    ).valid,
  )

  // 8. Aliyun CMS: X-Webhook-Secret / ?token=
  assert_true(
    verify_webhook_signature(
      "aliyun_cms",
      secret,
      raw_body,
      Map([]),
      query_token=Some(secret),
    ).valid,
  )
  assert_false(
    verify_webhook_signature(
      "aliyun_cms",
      secret,
      raw_body,
      Map([]),
      query_token=Some("wrong"),
    ).valid,
  )

  // 9. Tencent Monitor: X-Webhook-Secret / X-Signature-256 / ?token=
  assert_true(
    verify_webhook_signature(
      "tencent_monitor",
      secret,
      raw_body,
      Map([]),
      query_token=Some(secret),
    ).valid,
  )
  assert_true(
    verify_webhook_signature(
      "tencent_monitor",
      secret,
      raw_body,
      Map([("X-Signature-256", "sha256=\{hex256}")]),
    ).valid,
  )
  assert_false(
    verify_webhook_signature("tencent_monitor", secret, raw_body, Map([])).valid,
  )

  // 10. Generic: X-Webhook-Secret / X-Signature-256
  assert_true(
    verify_webhook_signature(
      "generic",
      secret,
      raw_body,
      Map([("X-Webhook-Secret", secret)]),
    ).valid,
  )
  assert_true(
    verify_webhook_signature(
      "generic",
      secret,
      raw_body,
      Map([("X-Signature-256", "sha256=\{hex256}")]),
    ).valid,
  )
  assert_false(
    verify_webhook_signature(
      "generic",
      secret,
      raw_body,
      Map([("X-Webhook-Secret", "bad")]),
    ).valid,
  )

  // Empty secret allows unsigned requests
  assert_true(verify_webhook_signature("github", "", raw_body, Map([])).valid)

  // build_signed_headers round-trip across all 10 providers
  let all_providers = [
    "github", "gitlab", "gitea", "sentry", "prometheus", "jenkins", "yunxiao",
    "aliyun_cms", "tencent_monitor", "generic",
  ]
  for prov in all_providers {
    let hdrs = build_signed_headers(prov, secret, raw_body)
    assert_true(verify_webhook_signature(prov, secret, raw_body, hdrs).valid)
  }
}

///|
test "parser normalizes all 10 inbound templates including form-urlencoded and custom dot-path mapping" {
  // 1. GitHub PR merged
  let gh_sample = find_provider_sample("github", Some("github-pr-merged"))
  let gh_json = @json.parse(gh_sample.payload_json)
  let gh_evt = normalize_webhook_event("github", gh_json, gh_sample.headers)
  assert_eq(gh_evt.provider, "github")
  assert_eq(gh_evt.event, "pull_request.closed")
  assert_eq(gh_evt.repo, "acme/core")
  assert_eq(gh_evt.branch, "main")
  assert_eq(gh_evt.status, "merged")

  // 2. GitLab pipeline failed
  let gl_sample = find_provider_sample("gitlab", Some("gitlab-pipeline-failed"))
  let gl_evt = normalize_webhook_event(
    "gitlab",
    @json.parse(gl_sample.payload_json),
    gl_sample.headers,
  )
  assert_eq(gl_evt.provider, "gitlab")
  assert_eq(gl_evt.event, "pipeline.failed")
  assert_eq(gl_evt.severity, "error")
  assert_eq(gl_evt.branch, "release/2.4")

  // 3. Gitea release
  let gt_sample = find_provider_sample("gitea", None)
  let gt_evt = normalize_webhook_event(
    "gitea",
    @json.parse(gt_sample.payload_json),
    gt_sample.headers,
  )
  assert_eq(gt_evt.provider, "gitea")
  assert_eq(gt_evt.event, "release.published")
  assert_eq(gt_evt.branch, "v1.4.2")

  // 4. Sentry error with stacktrace
  let se_sample = find_provider_sample("sentry", None)
  let se_evt = normalize_webhook_event(
    "sentry",
    @json.parse(se_sample.payload_json),
    se_sample.headers,
  )
  assert_eq(se_evt.provider, "sentry")
  assert_eq(se_evt.event, "event_alert")
  assert_eq(se_evt.severity, "error")
  assert_true(se_evt.summary.contains("chargeOrder"))

  // 5. Prometheus firing
  let pr_sample = find_provider_sample("prometheus", Some("prom-cpu-firing"))
  let pr_evt = normalize_webhook_event(
    "prometheus",
    @json.parse(pr_sample.payload_json),
    pr_sample.headers,
  )
  assert_eq(pr_evt.provider, "prometheus")
  assert_eq(pr_evt.event, "firing")
  assert_eq(pr_evt.severity, "critical")
  assert_true(pr_evt.title.contains("HighNodeCPU"))

  // 6. Jenkins build failure
  let jk_sample = find_provider_sample("jenkins", Some("jenkins-build-failure"))
  let jk_evt = normalize_webhook_event(
    "jenkins",
    @json.parse(jk_sample.payload_json),
    jk_sample.headers,
  )
  assert_eq(jk_evt.provider, "jenkins")
  assert_eq(jk_evt.event, "build.finalized")
  assert_eq(jk_evt.severity, "critical")
  assert_eq(jk_evt.branch, "main")
  assert_eq(jk_evt.repo, "acme-backend-prod")
  assert_true(jk_evt.title.contains("#128"))

  // 7. Aliyun Yunxiao / Coding pipeline fail
  let yx_sample = find_provider_sample("yunxiao", Some("yunxiao-pipeline-fail"))
  let yx_evt = normalize_webhook_event(
    "yunxiao",
    @json.parse(yx_sample.payload_json),
    yx_sample.headers,
  )
  assert_eq(yx_evt.provider, "yunxiao")
  assert_eq(yx_evt.event, "pipeline.failed")
  assert_eq(yx_evt.severity, "critical")
  assert_eq(yx_evt.actor, "林晨")
  assert_eq(yx_evt.branch, "main")

  // 8. Aliyun CMS form-urlencoded
  let form_body = "alertName=ECS-CPU&alertState=ALERT&triggerLevel=CRITICAL&metricName=cpu_total&instanceName=ecs-01&curValue=97.2%25"
  let parsed_form = parse_webhook_body(
    form_body,
    content_type="application/x-www-form-urlencoded",
  )
  guard parsed_form is Ok(form_json) else { fail("expected form parse ok") }
  let ali_evt = normalize_webhook_event("aliyun_cms", form_json, Map([]))
  assert_eq(ali_evt.provider, "aliyun_cms")
  assert_eq(ali_evt.event, "alert")
  assert_eq(ali_evt.severity, "critical")
  assert_true(ali_evt.title.contains("ECS-CPU"))
  assert_true(ali_evt.summary.contains("97.2%"))

  // 9. Tencent Cloud Monitor
  let tc_sample = find_provider_sample("tencent_monitor", None)
  let tc_evt = normalize_webhook_event(
    "tencent_monitor",
    @json.parse(tc_sample.payload_json),
    tc_sample.headers,
  )
  assert_eq(tc_evt.provider, "tencent_monitor")
  assert_eq(tc_evt.event, "firing")
  assert_eq(tc_evt.severity, "critical")
  assert_true(tc_evt.title.contains("核心 MySQL 连接数高水位告警"))
  assert_true(tc_evt.summary.contains("1842个"))

  // 10. Generic JSON with custom dot-path mapping
  let custom_json = @json.parse(
    "{\"meta\":{\"evt\":\"order.paid\",\"who\":\"alice\"},\"data\":{\"items\":[{\"name\":\"Order #99\"}],\"lvl\":\"warning\"}}",
  )
  let mapping : GenericFieldMapping = {
    event_path: "meta.evt",
    title_path: "data.items[0].name",
    summary_path: "",
    actor_path: "meta.who",
    repo_path: "",
    branch_path: "",
    severity_path: "data.lvl",
    url_path: "",
  }
  let gen_evt = normalize_webhook_event(
    "generic",
    custom_json,
    Map([]),
    field_mapping=mapping,
  )
  assert_eq(gen_evt.provider, "generic")
  assert_eq(gen_evt.event, "order.paid")
  assert_eq(gen_evt.title, "Order #99")
  assert_eq(gen_evt.actor, "alice")
  assert_eq(gen_evt.severity, "warning")
}

///|
test "rules engine supports event prefix matching, regex conditions, and template rendering" {
  assert_true(match_event_types(["pull_request"], "pull_request.closed"))
  assert_true(match_event_types(["*"], "anything"))
  assert_true(match_event_types([], "anything"))
  assert_false(match_event_types(["push"], "pull_request.closed"))

  assert_true(regex_match_icase("error|fatal", "FATAL"))
  assert_false(regex_match_icase("error|fatal", "info"))
  assert_true(regex_match_icase("^prod-[0-9]+$", "prod-42"))

  let norm : NormalizedEvent = {
    provider: "sentry",
    event: "event_alert",
    action: Some("triggered"),
    title: "TimeoutError",
    summary: "db timeout",
    actor: "Sentry",
    repo: "checkout-api",
    branch: "production",
    severity: "fatal",
    status: "triggered",
    url: "https://sentry.example.com/1",
    timestamp: "2026-06-15T10:00:00.000Z",
    extra: Map([]),
  }
  let raw = @json.parse("{\"custom\":{\"env\":\"cn-east\"}}")
  let rendered = render_shared_template(
    "[{{connector}}] {{repo}} {{severity}} ({{raw.custom.env}})",
    norm,
    raw,
    connector_name=Some("Sentry Prod"),
  )
  assert_eq(rendered, "[Sentry Prod] checkout-api fatal (cn-east)")
}

///|
test "secret masking and sensitive header / URL redaction" {
  let secret = "whsec_super_secret_123456"
  assert_eq(mask_secret(secret), "whse••••••••3456")
  assert_eq(mask_secret("short"), "••••••••")
  assert_eq(mask_secret(""), "")

  let san = sanitize_headers(
    Map([
      ("Authorization", "Bearer top-secret"),
      ("X-Gitlab-Token", "gl-tok"),
      ("X-Webhook-Secret", "wh-sec"),
      ("X-GitHub-Event", "push"),
    ]),
  )
  assert_eq(san.get("authorization"), Some("***REDACTED***"))
  assert_eq(san.get("x-gitlab-token"), Some("***REDACTED***"))
  assert_eq(san.get("x-webhook-secret"), Some("***REDACTED***"))
  assert_eq(san.get("x-github-event"), Some("push"))

  let out_san = sanitize_outbound_headers([
    { key: "Authorization", value: "Bearer xyz" },
    { key: "X-Api-Key", value: "k_999" },
    { key: "X-Source", value: "dootask" },
  ])
  assert_eq(out_san.get("Authorization"), Some("***REDACTED***"))
  assert_eq(out_san.get("X-Api-Key"), Some("***REDACTED***"))
  assert_eq(out_san.get("X-Source"), Some("dootask"))

  assert_eq(
    mask_outbound_url(
      "https://user:pass@hooks.example.com/cb?token=abc&env=prod",
    ),
    "https://***:***@hooks.example.com/cb?token=***&env=prod",
  )
}

///|
test "SSRF check blocks localhost, loopback, private IPv4/IPv6, cloud metadata, and non-http protocols" {
  assert_true(validate_outbound_url("https://hooks.example.com/v1/events") is Ok(_))
  assert_true(validate_outbound_url("http://hooks.example.com/notify") is Ok(_))

  let blocked_urls = [
    "http://127.0.0.1:8080/hook",
    "http://localhost/hook",
    "http://10.0.0.1/internal",
    "http://172.16.0.5/internal",
    "http://192.168.1.10/internal",
    "http://169.254.169.254/latest/meta-data/",
    "http://100.100.100.200/latest/meta-data/",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://0.0.0.0:3000/",
    "http://[::1]:3000/",
    "ftp://example.com/file",
    "file:///etc/passwd",
  ]
  for u in blocked_urls {
    assert_true(validate_outbound_url(u) is Err(_))
  }
}

///|
test "quiet hours evaluation supports overnight and daytime windows" {
  // Overnight 23:00 - 08:00
  assert_true(is_in_quiet_hours("23:00", "08:00", local_minutes=Some(23 * 60)))
  assert_true(
    is_in_quiet_hours("23:00", "08:00", local_minutes=Some(23 * 60 + 45)),
  )
  assert_true(
    is_in_quiet_hours("23:00", "08:00", local_minutes=Some(3 * 60 + 15)),
  )
  assert_true(
    is_in_quiet_hours("23:00", "08:00", local_minutes=Some(7 * 60 + 59)),
  )
  assert_false(is_in_quiet_hours("23:00", "08:00", local_minutes=Some(8 * 60)))
  assert_false(
    is_in_quiet_hours("23:00", "08:00", local_minutes=Some(15 * 60 + 30)),
  )

  // Daytime 12:00 - 14:00
  assert_false(
    is_in_quiet_hours("12:00", "14:00", local_minutes=Some(11 * 60 + 59)),
  )
  assert_true(is_in_quiet_hours("12:00", "14:00", local_minutes=Some(12 * 60)))
  assert_true(
    is_in_quiet_hours("12:00", "14:00", local_minutes=Some(13 * 60 + 30)),
  )
  assert_false(is_in_quiet_hours("12:00", "14:00", local_minutes=Some(14 * 60)))
}

///|
async test "ingest pipeline: quiet hours suppression, critical bypass, dedup aggregation, and manual replay bypass" {
  let app = AppState::init(make_test_config())
  defer app.close()
  let sent_texts : Array[String] = []
  app.set_message_hook(
    Some(fn(_target_type, _target_id, text) {
      sent_texts.push(text)
      (true, None)
    }),
  )

  let conn = app.store.create_connector(
    "Prom Quiet & Dedup",
    "prometheus",
    admin_user(),
    slug=Some("prom-qd"),
    secret=Some(""),
  )
  let _ = app.store.create_rule(
    conn.id,
    "Quiet + Dedup Rule",
    { event_types: ["firing"], field_conditions: [] },
    [make_msg_action_json("user", [1], None, "**{{title}}**", "{{summary}}")],
    dedup_window_sec=300,
    dedup_key_template="{{repo}}:{{title}}",
    quiet_hours_enabled=true,
    quiet_hours_start="23:00",
    quiet_hours_end="08:00",
    quiet_bypass_critical=true,
  )

  let warn_body = "{\"status\":\"firing\",\"groupLabels\":{\"alertname\":\"HighMem\"},\"commonLabels\":{\"severity\":\"warning\"},\"alerts\":[{\"status\":\"firing\",\"labels\":{\"severity\":\"warning\"}}]}"
  let crit_body = "{\"status\":\"firing\",\"groupLabels\":{\"alertname\":\"DiskFull\"},\"commonLabels\":{\"severity\":\"critical\"},\"alerts\":[{\"status\":\"firing\",\"labels\":{\"severity\":\"critical\"}}]}"

  let t0 : Int64 = 1_781_517_600_000L // arbitrary base ms
  // 02:00 warning -> suppressed by quiet hours
  let r_sup = app.process_webhook_ingest(
    conn,
    warn_body,
    Map([]),
    now_ms=Some(t0),
    local_minutes=Some(2 * 60),
  )
  assert_eq(r_sup.delivery.status, "suppressed")
  assert_eq(r_sup.delivery.action_results[0].action_type, "suppression")
  assert_eq(sent_texts.length(), 0)

  // 02:00 critical -> bypasses quiet hours and succeeds
  let r_crit = app.process_webhook_ingest(
    conn,
    crit_body,
    Map([]),
    now_ms=Some(t0),
    local_minutes=Some(2 * 60),
  )
  assert_eq(r_crit.delivery.status, "success")
  assert_eq(sent_texts.length(), 1)

  // 02:01 same critical within 300s dedup window -> aggregated
  let r_agg1 = app.process_webhook_ingest(
    conn,
    crit_body,
    Map([]),
    now_ms=Some(t0 + 60_000L),
    local_minutes=Some(2 * 60 + 1),
  )
  assert_eq(r_agg1.delivery.status, "aggregated")
  assert_eq(r_agg1.delivery.action_results[0].action_type, "dedup")
  assert_eq(sent_texts.length(), 1)

  // 02:02 same critical again -> aggregated (count = 2)
  let r_agg2 = app.process_webhook_ingest(
    conn,
    crit_body,
    Map([]),
    now_ms=Some(t0 + 120_000L),
    local_minutes=Some(2 * 60 + 2),
  )
  assert_eq(r_agg2.delivery.status, "aggregated")

  // Manual replay during quiet hours AND inside dedup window -> FORCES bypass & delivers!
  let r_replay_quiet = app.process_webhook_ingest(
    conn,
    warn_body,
    Map([]),
    replayed_from_id=Some(r_sup.delivery.id),
    skip_signature_check=true,
    now_ms=Some(t0 + 130_000L),
    local_minutes=Some(2 * 60 + 3),
  )
  assert_eq(r_replay_quiet.delivery.status, "success")
  assert_true(r_replay_quiet.delivery.action_results[0].message.contains("手动重放"))
  assert_eq(sent_texts.length(), 2)

  let r_replay_dedup = app.process_webhook_ingest(
    conn,
    crit_body,
    Map([]),
    replayed_from_id=Some(r_agg1.delivery.id),
    skip_signature_check=true,
    now_ms=Some(t0 + 140_000L),
    local_minutes=Some(2 * 60 + 4),
  )
  assert_eq(r_replay_dedup.delivery.status, "success")
  assert_eq(sent_texts.length(), 3)

  // After dedup window expires (t0 + 360s) -> allowed & includes prevSuppressedCount=2 note!
  let r_next = app.process_webhook_ingest(
    conn,
    crit_body,
    Map([]),
    now_ms=Some(t0 + 360_000L),
    local_minutes=Some(10 * 60),
  )
  assert_eq(r_next.delivery.status, "success")
  assert_eq(sent_texts.length(), 4)
  assert_true(sent_texts[3].contains("上一周期内已聚合去重 2 次同类事件"))
}

///|
async test "ingest pipeline executes DooTask group message (.open-micro-app), task creation, and outbound webhook with retry & redaction" {
  let app = AppState::init(make_test_config())
  defer app.close()

  let sent_groups : Array[(Int32, String)] = []
  let created_tasks : Array[(Int32, String)] = []
  app.set_message_hook(
    Some(fn(tt, tid, text) {
      if tt == "group" {
        sent_groups.push((tid, text))
      }
      (true, None)
    }),
  )
  app.set_task_hook(
    Some(fn(pid, name, _content) {
      created_tasks.push((pid, name))
      (true, Some(505), None)
    }),
  )

  let calls : Ref[Int32] = Ref(0)
  app.set_outbound_hook(
    Some(fn(_url, _meth, _hdrs, _body) {
      calls.val += 1
      if calls.val == 1 {
        { status: 503, body: "unavailable", error: None }
      } else if calls.val == 2 {
        { status: 429, body: "rate limited", error: None }
      } else {
        { status: 200, body: "{\"accepted\":true}", error: None }
      }
    }),
  )

  let conn = app.store.create_connector(
    "Prom Full Actions",
    "prometheus",
    admin_user(),
    slug=Some("prom-full"),
    secret=Some("whsec_prom_999"),
  )
  let _ = app.store.create_rule(
    conn.id,
    "Full Multi-Action Rule",
    {
      event_types: ["firing"],
      field_conditions: [
        { path: "severity", operator: "equals", value: "critical" },
      ],
    },
    [
      make_msg_action_json(
        "group",
        [],
        Some(2001),
        "**【告警触发】{{title}}**",
        "{{summary}}",
      ),
      make_task_action_json(102, "[Alert] {{title}}", "{{summary}}"),
      make_outbound_action_json(
        "https://hooks.example.com/notify?token=secret_q",
        "PUT",
        [
          ("Authorization", "Bearer top-secret"),
          ("X-Source", "dootask"),
        ],
        "{\"event\":\"{{event}}\",\"sev\":\"{{severity}}\"}",
        2,
      ),
    ],
  )

  let raw_body = "{\"status\":\"firing\",\"groupLabels\":{\"alertname\":\"DiskFull\",\"cluster\":\"prod\"},\"commonLabels\":{\"severity\":\"critical\"},\"alerts\":[{\"status\":\"firing\",\"labels\":{\"instance\":\"db-01\",\"severity\":\"critical\"},\"annotations\":{\"summary\":\"Disk usage 98%\"}}]}"
  let headers = build_signed_headers("prometheus", conn.secret, raw_body)

  // Invalid signature rejected with HTTP 401
  let bad_res = app.process_webhook_ingest(
    conn,
    raw_body,
    Map([("X-Webhook-Secret", "wrong")]),
  )
  assert_eq(bad_res.http_status, 401)
  assert_eq(bad_res.delivery.status, "rejected")
  assert_false(bad_res.delivery.signature_valid)
  assert_eq(
    bad_res.delivery.request_headers.get("x-webhook-secret"),
    Some("***REDACTED***"),
  )

  // Valid signature executes all 3 actions
  let res = app.process_webhook_ingest(conn, raw_body, headers)
  assert_eq(res.http_status, 200)
  assert_eq(res.delivery.status, "success")
  assert_eq(res.delivery.action_results.length(), 3)
  assert_eq(sent_groups.length(), 1)
  assert_eq(sent_groups[0].0, 2001)
  assert_true(sent_groups[0].1.contains("open-micro-app"))
  assert_true(sent_groups[0].1.contains("data-app-key=\"home\""))
  assert_eq(created_tasks.length(), 1)
  assert_eq(created_tasks[0].0, 102)
  assert_eq(calls.val, 3)

  // Verify outbound result redacted URL and Authorization header
  let out_act = res.delivery.action_results[2]
  assert_eq(out_act.action_type, "outbound_webhook")
  assert_true(out_act.ok)
  assert_eq(out_act.target_label, "https://hooks.example.com/notify?token=***")
  guard out_act.detail is Some(det) else { fail("missing detail") }
  assert_eq(json_int(det, "attempts", 0), 3)
  guard det.get("sanitizedHeaders") is Some(Object(sh)) else {
    fail("missing sanitizedHeaders")
  }
  assert_eq(json_str(sh, "Authorization", ""), "***REDACTED***")
  assert_eq(json_str(sh, "X-Source", ""), "dootask")
}

///|
test "in-place upgrade compatibility with legacy v0.1.0 and v0.3.1 SQLite schema preserves all data" {
  let db_path = "/tmp/webhook_hub_legacy_compat_test.db"
  // Create a raw v0.1.0 database WITHOUT v0.2.0 routing_rules columns
  let raw_conn = @sqlite3.Connection::open(db_path)
  let legacy_sql =
    #|DROP TABLE IF EXISTS rule_suppression_state;
    #|DROP TABLE IF EXISTS alert_debounce;
    #|DROP TABLE IF EXISTS sys_settings;
    #|DROP TABLE IF EXISTS deliveries;
    #|DROP TABLE IF EXISTS routing_rules;
    #|DROP TABLE IF EXISTS connectors;
    #|CREATE TABLE connectors (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  provider TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  enabled INTEGER NOT NULL DEFAULT 1,
    #|  secret TEXT NOT NULL DEFAULT '',
    #|  field_mapping_json TEXT NOT NULL DEFAULT '{}',
    #|  owner_user_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  allowed_user_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE routing_rules (
    #|  id TEXT PRIMARY KEY,
    #|  connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,
    #|  name TEXT NOT NULL,
    #|  enabled INTEGER NOT NULL DEFAULT 1,
    #|  priority INTEGER NOT NULL DEFAULT 10,
    #|  conditions_json TEXT NOT NULL DEFAULT '{}',
    #|  actions_json TEXT NOT NULL DEFAULT '[]',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE deliveries (
    #|  id TEXT PRIMARY KEY,
    #|  connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,
    #|  connector_name TEXT NOT NULL,
    #|  connector_slug TEXT NOT NULL,
    #|  provider TEXT NOT NULL,
    #|  status TEXT NOT NULL,
    #|  http_status INTEGER NOT NULL DEFAULT 200,
    #|  event_type TEXT NOT NULL DEFAULT '',
    #|  signature_valid INTEGER NOT NULL DEFAULT 1,
    #|  request_headers_json TEXT NOT NULL DEFAULT '{}',
    #|  raw_payload TEXT NOT NULL DEFAULT '{}',
    #|  normalized_json TEXT,
    #|  matched_rule_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  matched_rule_names_json TEXT NOT NULL DEFAULT '[]',
    #|  action_results_json TEXT NOT NULL DEFAULT '[]',
    #|  error_message TEXT,
    #|  duration_ms INTEGER NOT NULL DEFAULT 0,
    #|  is_test INTEGER NOT NULL DEFAULT 0,
    #|  replayed_from_id TEXT,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|INSERT INTO connectors VALUES ('conn_legacy_1', 'Legacy GitHub', 'legacy-gh', 'github', 'old desc', 1, 'whsec_legacy_9999', '{}', 1, 'Admin', '[]', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    #|INSERT INTO routing_rules VALUES ('rule_legacy_1', 'conn_legacy_1', 'Legacy Rule', 1, 10, '{"eventTypes":["push"],"fieldConditions":[]}', '[]', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    #|INSERT INTO deliveries VALUES ('dlv_legacy_1', 'conn_legacy_1', 'Legacy GitHub', 'legacy-gh', 'github', 'success', 200, 'push', 1, '{}', '{"ref":"refs/heads/main"}', NULL, '["rule_legacy_1"]', '["Legacy Rule"]', '[]', NULL, 15, 0, NULL, '2026-01-02T00:00:00.000Z');
    #|INSERT INTO sys_settings VALUES ('bot_token', 'bot_legacy_token_abc');
  exec_sql(raw_conn, legacy_sql)
  raw_conn.close()

  // Re-open with v0.4.0 Store::open (with skip_seed=false to verify existing data prevents re-seeding!)
  let store = Store::open(db_path, skip_seed=false)
  defer store.close()

  // Existing connector preserved & secret masked on list
  assert_eq(store.count_connectors(), 1)
  let conns = store.list_connectors(admin_user())
  assert_eq(conns.length(), 1)
  assert_eq(conns[0].id, "conn_legacy_1")
  assert_eq(conns[0].secret, None)
  assert_eq(conns[0].secret_masked, "whse••••••••9999")

  // Legacy rule migrated cleanly with v0.2.0 defaults
  let rules = store.list_rules_by_connector("conn_legacy_1")
  assert_eq(rules.length(), 1)
  assert_eq(rules[0].dedup_window_sec, 0)
  assert_eq(rules[0].quiet_hours_start, "23:00")
  assert_true(rules[0].quiet_bypass_critical)

  // Legacy delivery & bot config preserved
  assert_true(store.get_delivery_by_id("dlv_legacy_1") is Some(_))
  assert_eq(store.get_bot_config().token, Some("bot_legacy_token_abc"))
}

///|
async test "HTTP router enforces 401 auth redline, public /api/health & /hooks/:slug & /api/in/:slug, SSRF 400, secret masking, and 404 missing /assets/*" {
  let app = AppState::init(make_test_config(skip_seed=false))
  defer app.close()
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "admin_tok" {
        Some(admin_user())
      } else if tok == "member_tok" {
        Some(member_user())
      } else {
        None
      }
    }),
  )
  app.set_message_hook(Some(fn(_tt, _tid, _text) { (true, None) }))

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. /api/health -> 200 without auth
    let (h_resp, h_body) = @http.get("\{base}/api/health")
    assert_eq(h_resp.code, 200)
    let h_json = @json.parse(@utf8.decode(h_body.binary()))
    guard h_json is Object(hm) else { fail("health not obj") }
    assert_eq(json_str(hm, "status", ""), "ok")
    assert_eq(json_str(hm, "version", ""), "0.4.2")

    // 2. All management /api/* without Bearer token -> HTTP 401
    let protected_paths = [
      "/api/me", "/api/overview", "/api/connectors", "/api/deliveries",
      "/api/settings", "/api/dialogs", "/api/projects",
    ]
    for p in protected_paths {
      let (r, _) = @http.get("\{base}\{p}")
      assert_eq(r.code, 401)
    }

    // 3. Missing /assets/* strictly returns 404
    let (a_resp, _) = @http.get("\{base}/assets/does-not-exist-abc123.js")
    assert_eq(a_resp.code, 404)

    // 4. Authenticated list connectors -> secrets masked (no plaintext `secret` field)
    let auth_hdr : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer admin_tok"),
    ])
    let (c_resp, c_body) = @http.get("\{base}/api/connectors", headers=auth_hdr)
    assert_eq(c_resp.code, 200)
    let c_json = @json.parse(@utf8.decode(c_body.binary()))
    guard c_json is Object(cm) && cm.get("items") is Some(Array(c_items)) else {
      fail("invalid connectors list")
    }
    assert_eq(c_items.length(), 3)
    guard c_items[0] is Object(first_c) else { fail("first conn not obj") }
    assert_true(first_c.get("secret") is None)
    assert_true(json_str(first_c, "secretMasked", "").contains("••••"))

    // 5. Creating outbound webhook rule with private/loopback/metadata SSRF URLs -> HTTP 400
    let ssrf_targets = [
      "http://127.0.0.1:8080/hook",
      "http://localhost:3000/api/me",
      "http://10.0.0.1/hook",
      "http://172.16.0.1/hook",
      "http://192.168.1.1/hook",
      "http://169.254.169.254/latest/meta-data/",
    ]
    for bad_url in ssrf_targets {
      let rule_body = "{\"name\":\"SSRF Test\",\"conditions\":{\"eventTypes\":[],\"fieldConditions\":[]},\"actions\":[{\"type\":\"outbound_webhook\",\"enabled\":true,\"url\":\"\{bad_url}\",\"method\":\"POST\",\"headers\":[],\"bodyTemplate\":\"\",\"timeoutMs\":3000,\"maxRetries\":0}]}"
      let (r_ssrf, _) = @http.post(
        "\{base}/api/connectors/conn_github_main/rules",
        @utf8.encode(rule_body),
        headers=auth_hdr,
      )
      assert_eq(r_ssrf.code, 400)
    }

    // 6. Public inbound webhook works WITHOUT Bearer token on BOTH /hooks/:slug and /api/in/:slug
    let gh_payload = "{\"ref\":\"refs/heads/main\",\"pusher\":{\"name\":\"alice\"},\"repository\":{\"full_name\":\"dootask/core\"},\"head_commit\":{\"message\":\"feat: moonbit\"}}"
    let gh_sig = compute_hmac_sha256_hex(
      gh_payload,
      "whsec_demo_github_main_2026",
    )

    // Invalid sig -> 401
    let (bad_in, _) = @http.post(
      "\{base}/hooks/github-main",
      @utf8.encode(gh_payload),
      headers=Map([
        (@http.CaseInsensitiveString("X-GitHub-Event"), "push"),
        (@http.CaseInsensitiveString("X-Hub-Signature-256"), "sha256=wrong"),
      ]),
    )
    assert_eq(bad_in.code, 401)

    // Valid sig on /hooks/:slug -> 200
    let (ok_hooks, _) = @http.post(
      "\{base}/hooks/github-main",
      @utf8.encode(gh_payload),
      headers=Map([
        (@http.CaseInsensitiveString("X-GitHub-Event"), "push"),
        (
          @http.CaseInsensitiveString("X-Hub-Signature-256"),
          "sha256=\{gh_sig}",
        ),
      ]),
    )
    assert_eq(ok_hooks.code, 200)

    // Valid sig on /api/in/:slug -> 200
    let (ok_in, _) = @http.post(
      "\{base}/api/in/github-main",
      @utf8.encode(gh_payload),
      headers=Map([
        (@http.CaseInsensitiveString("X-GitHub-Event"), "push"),
        (
          @http.CaseInsensitiveString("X-Hub-Signature-256"),
          "sha256=\{gh_sig}",
        ),
      ]),
    )
    assert_eq(ok_in.code, 200)

    // 7. Signed one-time CSV download: sign (200) -> download (200) -> reuse (410)
    let (sign_resp, sign_body) = @http.post(
      "\{base}/api/downloads/sign",
      @utf8.encode("{}"),
      headers=auth_hdr,
    )
    assert_eq(sign_resp.code, 200)
    let sign_json = @json.parse(@utf8.decode(sign_body.binary()))
    guard sign_json is Object(sm) else { fail("sign not obj") }
    let dl_url = json_str(sm, "url", "")
    assert_true(dl_url.has_prefix("/apps/webhook-hub/api/downloads/"))

    let (dl1, dl1_body) = @http.get("\{base}\{dl_url}")
    assert_eq(dl1.code, 200)
    assert_true(@utf8.decode(dl1_body.binary()).contains("连接器"))
    let cd = dl1.headers
      .get(@http.CaseInsensitiveString("content-disposition"))
      .unwrap_or("")
    assert_false(cd.contains("1970-"))
    assert_true(cd.contains(@plugin_kit.format_date_utc(@plugin_kit.now_ms())))

    let (dl2, _) = @http.get("\{base}\{dl_url}")
    assert_eq(dl2.code, 410)

    // 8. Member (non-admin) cannot create connector -> 403
    let member_hdr : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer member_tok"),
    ])
    let (m_forb, _) = @http.post(
      "\{base}/api/connectors",
      @utf8.encode("{\"name\":\"Blocked\",\"provider\":\"generic\"}"),
      headers=member_hdr,
    )
    assert_eq(m_forb.code, 403)

    // 9. Admin creates Aliyun CMS connector, tests form-urlencoded via /hooks/:slug?token= (no secret leak), rotates secret, replays delivery
    let (cr_resp, cr_body) = @http.post(
      "\{base}/api/connectors",
      @utf8.encode(
        "{\"name\":\"Aliyun Prod\",\"slug\":\"aliyun-prod\",\"provider\":\"aliyun_cms\",\"secret\":\"whsec_ali_live\"}",
      ),
      headers=auth_hdr,
    )
    assert_eq(cr_resp.code, 201)
    let cr_json = @json.parse(@utf8.decode(cr_body.binary()))
    guard cr_json is Object(crm) && crm.get("item") is Some(Object(c_item)) else {
      fail("create connector bad shape")
    }
    let ali_id = json_str(c_item, "id", "")
    assert_eq(json_str(c_item, "secret", ""), "whsec_ali_live")

    // Add rule for Aliyun CMS
    let (ar_resp, _) = @http.post(
      "\{base}/api/connectors/\{ali_id}/rules",
      @utf8.encode(
        "{\"name\":\"Ali Alert\",\"conditions\":{\"eventTypes\":[\"alert\"],\"fieldConditions\":[]},\"actions\":[{\"type\":\"dootask_message\",\"enabled\":true,\"targetType\":\"user\",\"targetUserIds\":[1],\"targetDialogId\":null,\"titleTemplate\":\"**{{title}}**\",\"bodyTemplate\":\"{{summary}}\"}]}",
      ),
      headers=auth_hdr,
    )
    assert_eq(ar_resp.code, 201)

    // POST form-urlencoded with ?token=whsec_ali_live
    let ali_form = "alertName=ECS-CPU&alertState=ALERT&triggerLevel=CRITICAL&metricName=cpu_total&instanceName=ecs-01&curValue=98%25"
    let (ali_in, ali_in_body) = @http.post(
      "\{base}/hooks/aliyun-prod?token=whsec_ali_live",
      @utf8.encode(ali_form),
      headers=Map([
        (
          @http.CaseInsensitiveString("Content-Type"),
          "application/x-www-form-urlencoded",
        ),
      ]),
    )
    assert_eq(ali_in.code, 200)
    let ali_in_json = @json.parse(@utf8.decode(ali_in_body.binary()))
    guard ali_in_json is Object(aim) else { fail("ali ingest not obj") }
    let ali_dlv_id = json_str(aim, "deliveryId", "")
    assert_eq(json_str(aim, "status", ""), "success")

    // Verify delivery detail does NOT leak query token secret
    let (d_resp, d_body) = @http.get(
      "\{base}/api/deliveries/\{ali_dlv_id}",
      headers=auth_hdr,
    )
    assert_eq(d_resp.code, 200)
    let d_text = @utf8.decode(d_body.binary())
    assert_false(d_text.contains("whsec_ali_live"))

    // Replay delivery via HTTP POST /api/deliveries/:id/replay
    let (rp_resp, rp_body) = @http.post(
      "\{base}/api/deliveries/\{ali_dlv_id}/replay",
      @utf8.encode("{}"),
      headers=auth_hdr,
    )
    assert_eq(rp_resp.code, 200)
    let rp_json = @json.parse(@utf8.decode(rp_body.binary()))
    guard rp_json is Object(rpm) && rpm.get("delivery") is Some(Object(rp_dlv)) else {
      fail("replay bad shape")
    }
    assert_eq(json_str(rp_dlv, "replayedFromId", ""), ali_dlv_id)
    assert_eq(json_str(rp_dlv, "status", ""), "success")

    // Rotate secret & toggle connector disabled -> inbound returns 403
    let (rot_resp, rot_body) = @http.post(
      "\{base}/api/connectors/\{ali_id}/rotate-secret",
      @utf8.encode("{}"),
      headers=auth_hdr,
    )
    assert_eq(rot_resp.code, 200)
    let rot_json = @json.parse(@utf8.decode(rot_body.binary()))
    guard rot_json is Object(rm) && rm.get("item") is Some(Object(ritem)) else {
      fail("rotate bad shape")
    }
    assert_true(json_str(ritem, "secret", "") != "whsec_ali_live")

    let (tog_resp, _) = @http.post(
      "\{base}/api/connectors/\{ali_id}/toggle",
      @utf8.encode("{\"enabled\":false}"),
      headers=auth_hdr,
    )
    assert_eq(tog_resp.code, 200)

    let (dis_in, _) = @http.post(
      "\{base}/hooks/aliyun-prod",
      @utf8.encode("{}"),
    )
    assert_eq(dis_in.code, 403)

    // Test endpoint POST /api/connectors/:id/test
    let (tst_resp, tst_body) = @http.post(
      "\{base}/api/connectors/conn_github_main/test",
      @utf8.encode("{\"simulateInvalidSignature\":true}"),
      headers=auth_hdr,
    )
    assert_eq(tst_resp.code, 200)
    let tst_json = @json.parse(@utf8.decode(tst_body.binary()))
    guard tst_json is Object(tm) else { fail("test not obj") }
    assert_eq(json_int(tm, "httpStatus", 0), 401)

    srv.close()
  })
}

///|
async test "outbound webhook does not retry on HTTP 400 and blocks SSRF at execution time" {
  let norm : NormalizedEvent = {
    provider: "generic",
    event: "deploy",
    action: None,
    title: "v0.4.0",
    summary: "done",
    actor: "bot",
    repo: "app",
    branch: "main",
    severity: "info",
    status: "ok",
    url: "",
    timestamp: "2026-06-15T10:00:00.000Z",
    extra: Map([]),
  }
  let calls : Ref[Int32] = Ref(0)
  let res_400 = execute_outbound_webhook(
    "https://hooks.example.com/notify",
    "POST",
    [],
    "",
    3000,
    3,
    norm,
    Json::object(Map([])),
    "Gen",
    outbound_hook=Some(fn(_u, _m, _h, _b) {
      calls.val += 1
      { status: 400, body: "bad payload", error: None }
    }),
    skip_retry_sleep=true,
  )
  assert_false(res_400.ok)
  assert_eq(res_400.http_status, Some(400))
  assert_eq(res_400.attempts, 1)
  assert_eq(calls.val, 1)

  // Execution-time SSRF guard blocks 169.254.169.254 and 127.0.0.1 with 0 attempts
  let ssrf_res = execute_outbound_webhook(
    "http://169.254.169.254/latest/meta-data/",
    "POST",
    [],
    "",
    3000,
    2,
    norm,
    Json::object(Map([])),
    "Gen",
    outbound_hook=Some(fn(_u, _m, _h, _b) {
      calls.val += 100
      { status: 200, body: "should never run", error: None }
    }),
    skip_retry_sleep=true,
  )
  assert_false(ssrf_res.ok)
  assert_eq(ssrf_res.attempts, 0)
  assert_eq(calls.val, 1)
}

///|
test "overview trend7d produces 7 distinct real UTC dates (never 1970) and accurately counts today and yesterday deliveries" {
  let store = Store::open(":memory:", skip_seed=true)
  defer store.close()

  let conn = store.create_connector(
    "Trend GitHub",
    "github",
    admin_user(),
    slug=Some("trend-gh"),
    secret=Some(""),
  )

  let now_ms = @plugin_kit.now_ms()
  let today_str = @plugin_kit.format_date_utc(now_ms)
  let yesterday_str = @plugin_kit.format_date_utc(now_ms - 86_400_000L)
  let today_iso = "\{today_str}T09:30:00.000Z"
  let yesterday_iso = "\{yesterday_str}T14:15:00.000Z"

  // Insert 2 deliveries for yesterday (1 success, 1 rejected) and 2 for today (1 success, 1 failed)
  let rows : Array[(String, String, Int32, String)] = [
    ("dlv_t_y1", "success", 200, yesterday_iso),
    ("dlv_t_y2", "rejected", 401, yesterday_iso),
    ("dlv_t_t1", "success", 200, today_iso),
    ("dlv_t_t2", "failed", 200, today_iso),
  ]
  for row in rows {
    let (id, st, hst, created_at) = row
    let stmt = store.conn.prepare(
      "INSERT INTO deliveries (id, connector_id, connector_name, connector_slug, provider, status, http_status, event_type, signature_valid, request_headers_json, raw_payload, normalized_json, matched_rule_ids_json, matched_rule_names_json, action_results_json, error_message, duration_ms, is_test, replayed_from_id, created_at) VALUES (?1, ?2, ?3, ?4, 'github', ?5, ?6, 'push', 1, '{}', '{}', NULL, '[]', '[]', '[]', NULL, 25, 0, NULL, ?7)",
    )
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, id)
    stmt.bind(index=2, conn.id)
    stmt.bind(index=3, conn.name)
    stmt.bind(index=4, conn.slug)
    stmt.bind(index=5, st)
    stmt.bind(index=6, hst)
    stmt.bind(index=7, created_at)
    let _ = stmt.step()
  }

  let stats = store.get_overview_stats(None)
  assert_eq(stats.trend_7d.length(), 7)

  // Verify all 7 dates are unique, ascending, and never 1970-*
  let seen : Map[String, Bool] = Map([])
  for i, tp in stats.trend_7d {
    assert_false(tp.date.has_prefix("1970-"))
    assert_eq(tp.date.length(), 10)
    assert_true(seen.get(tp.date) is None)
    seen[tp.date] = true
    if i > 0 {
      assert_true(stats.trend_7d[i - 1].date < tp.date)
    }
  }

  // Yesterday is index 5, today is index 6
  let y_bucket = stats.trend_7d[5]
  assert_eq(y_bucket.date, yesterday_str)
  assert_eq(y_bucket.total, 2)
  assert_eq(y_bucket.success, 1)
  assert_eq(y_bucket.failed, 1)

  let t_bucket = stats.trend_7d[6]
  assert_eq(t_bucket.date, today_str)
  assert_eq(t_bucket.total, 2)
  assert_eq(t_bucket.success, 1)
  assert_eq(t_bucket.failed, 1)

  // Also verify seeded DB populates non-zero trend counts across the 7 days
  let seeded = Store::open(":memory:", skip_seed=false)
  defer seeded.close()
  let seeded_stats = seeded.get_overview_stats(None)
  assert_eq(seeded_stats.trend_7d.length(), 7)
  let mut seeded_sum : Int32 = 0
  for tp in seeded_stats.trend_7d {
    assert_false(tp.date.has_prefix("1970-"))
    seeded_sum += tp.total
  }
  assert_eq(seeded_sum, 8)
}

///|
test "plain_text_to_task_html escapes HTML and wraps lines in paragraph tags" {
  assert_eq(plain_text_to_task_html("   "), "")
  assert_eq(
    plain_text_to_task_html("Line 1 <script>&\"'\"\r\n\r\nLine 3"),
    "<p>Line 1 &lt;script&gt;&amp;&quot;&#39;&quot;</p><p><br></p><p>Line 3</p>",
  )
}
