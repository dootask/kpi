///|
/// DooTask main-server integration:
/// - Incremental project & task sync engine (paginated, rate-limited, resilient)
/// - Background service-token (`dts_`) sync & weekly management report dispatcher
/// - One-click task nudge messages & real-time menu risk badge synchronization

///|
fn AppState::make_client(self : AppState, token : String) -> @server.DooTaskClient {
  @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
}

///|
fn extract_paginated_items(raw : Json) -> (Array[Json], Int32) {
  match raw {
    Array(arr) => (arr, 1)
    Object(m) => {
      let last_page = json_int(m, "last_page", 1)
      let items : Array[Json] = match m.get("data") {
        Some(Array(arr)) => arr
        _ =>
          match m.get("list") {
            Some(Array(arr)) => arr
            _ => []
          }
      }
      (items, if last_page < 1 { 1 } else { last_page })
    }
    _ => ([], 1)
  }
}

///|
/// Fetch active DooTask projects with safe pagination and gentle pacing.
async fn AppState::fetch_remote_projects(
  self : AppState,
  client : @server.DooTaskClient,
  token : String,
  is_admin : Bool,
  synced_at_ms : Int64,
) -> (Array[ProjectRecord], String) {
  if self.projects_raw_hook is Some(hook) {
    let raw_list = hook(token, is_admin)
    let out : Array[ProjectRecord] = []
    for item in raw_list {
      if parse_dootask_project_json(item, synced_at_ms) is Some(p) && !p.personal {
        out.push(p)
      }
    }
    return (out, "")
  }

  let out : Array[ProjectRecord] = []
  let seen : Map[Int32, Bool] = Map([])
  let max_pages : Int32 = 5
  let mut page : Int32 = 1
  let mut last_err = ""

  while page <= max_pages {
    let q : Map[String, String] = Map([])
    q["type"] = "team"
    q["archived"] = "no"
    q["getuserid"] = "yes"
    q["getstatistics"] = "yes"
    q["pagesize"] = "100"
    q["page"] = page.to_string()
    if is_admin {
      q["all"] = "1"
    }
    let res = client.get("/api/project/lists", query=q) catch {
      err => {
        // If admin `all=1` failed (e.g. service token or non-system admin), retry once without `all=1`
        if is_admin && page == 1 {
          q.remove("all")
          let fallback = client.get("/api/project/lists", query=q) catch {
            err2 => {
              last_err = @debug.to_string(err2)
              break
            }
          }
          fallback
        } else {
          last_err = @debug.to_string(err)
          break
        }
      }
    }
    let (items, last_page) = extract_paginated_items(res)
    for item in items {
      if parse_dootask_project_json(item, synced_at_ms) is Some(p) && !p.personal {
        if !seen.contains(p.project_id) {
          seen[p.project_id] = true
          out.push(p)
        }
      }
    }
    if page >= last_page || items.is_empty() {
      break
    }
    page += 1
    @async.sleep(30)
  }
  (out, last_err)
}

///|
/// Fetch active tasks for a single DooTask project with safe pagination and rate limiting.
async fn AppState::fetch_remote_project_tasks(
  self : AppState,
  client : @server.DooTaskClient,
  token : String,
  project_id : Int32,
  synced_at_ms : Int64,
) -> (Array[TaskRecord], Bool) {
  if self.tasks_raw_hook is Some(hook) {
    let raw_list = hook(token, project_id)
    let out : Array[TaskRecord] = []
    for item in raw_list {
      if parse_dootask_task_json(item, project_id, synced_at_ms) is Some(t) {
        out.push(t)
      }
    }
    return (out, true)
  }

  let out : Array[TaskRecord] = []
  let seen : Map[Int32, Bool] = Map([])
  let max_pages : Int32 = 5
  let mut page : Int32 = 1

  while page <= max_pages {
    let q : Map[String, String] = Map([])
    q["project_id"] = project_id.to_string()
    q["archived"] = "no"
    q["deleted"] = "no"
    q["with_extend"] = "column_name"
    q["pagesize"] = "200"
    q["page"] = page.to_string()
    let res = client.get("/api/project/task/lists", query=q) catch {
      _ => return (out, page > 1)
    }
    let (items, last_page) = extract_paginated_items(res)
    for item in items {
      if parse_dootask_task_json(item, project_id, synced_at_ms) is Some(t) {
        if !seen.contains(t.task_id) {
          seen[t.task_id] = true
          out.push(t)
        }
      }
    }
    if page >= last_page || items.is_empty() {
      break
    }
    page += 1
    @async.sleep(30)
  }
  (out, true)
}

///|
/// Record today's daily snapshot for each synced project into `daily_snapshots`.
fn AppState::record_project_snapshot(
  self : AppState,
  project : ProjectRecord,
  tasks : Array[TaskRecord],
  now_ms : Int64,
) -> Unit {
  let health = compute_project_health(
    project,
    tasks,
    now_ms,
    self.config.stale_days,
  )
  let mut on_time_completed : Int32 = 0
  let mut completed_with_due : Int32 = 0
  for t in tasks {
    if is_task_completed(t) && t.end_at_ms > 0L {
      completed_with_due += 1
      if t.complete_at_ms <= t.end_at_ms {
        on_time_completed += 1
      }
    }
  }
  let snap : DailySnapshotRecord = {
    snap_date: utc_ymd_from_ms(now_ms),
    project_id: project.project_id,
    total_tasks: health.total_tasks,
    completed_tasks: health.completed_tasks,
    in_progress_tasks: health.in_progress_tasks,
    overdue_tasks: health.overdue_tasks,
    stale_tasks: health.stale_tasks,
    on_time_completed,
    completed_with_due,
    health_score: health.health_score,
    health_status: health.health_status,
    recorded_at_ms: now_ms,
  }
  self.store.upsert_daily_snapshot(snap) catch { _ => () }
}

///|
/// Execute an incremental sync from DooTask into local SQLite cache.
/// Gracefully degrades on upstream connectivity failure (preserves previous cache, never fabricates data).
pub async fn AppState::sync_from_dootask(
  self : AppState,
  token : String,
  trigger_type~ : String = "manual",
  triggered_by~ : Int32 = 0,
  is_admin~ : Bool = false,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> SyncRunRecord {
  let run_id = "sync_\{now_ms}"
  if token == "" && self.projects_raw_hook is None {
    let run : SyncRunRecord = {
      id: run_id,
      trigger_type,
      triggered_by,
      status: "skipped",
      projects_synced: 0,
      tasks_synced: 0,
      error_message: "缺少有效的认证令牌，已保留本地缓存",
      started_at_ms: now_ms,
      finished_at_ms: @plugin_kit.now_ms(),
    }
    self.store.insert_sync_run(run) catch { _ => () }
    return run
  }

  let client = self.make_client(token)
  let (projects, proj_err) = self.fetch_remote_projects(
    client,
    token,
    is_admin,
    now_ms,
  )

  if projects.is_empty() && proj_err != "" {
    let run : SyncRunRecord = {
      id: run_id,
      trigger_type,
      triggered_by,
      status: "failed",
      projects_synced: 0,
      tasks_synced: 0,
      error_message: "无法连接主服务拉取项目列表，已降级展示上次缓存：\{proj_err}",
      started_at_ms: now_ms,
      finished_at_ms: @plugin_kit.now_ms(),
    }
    self.store.insert_sync_run(run) catch { _ => () }
    return run
  }

  let synced_project_ids : Array[Int32] = []
  let mut total_tasks_synced : Int32 = 0
  let mut failed_projects : Int32 = 0

  for p in projects {
    self.store.upsert_project(p) catch { _ => () }
    synced_project_ids.push(p.project_id)
    if !p.member_ids.is_empty() {
      self.store.grant_project_member_access(p.project_id, p.member_ids, now_ms) catch {
        _ => ()
      }
    }

    let (tasks, ok) = self.fetch_remote_project_tasks(
      client,
      token,
      p.project_id,
      now_ms,
    )
    if ok {
      for t in tasks {
        self.store.upsert_task(t) catch { _ => () }
        total_tasks_synced += 1
      }
      self.store.prune_stale_project_tasks(p.project_id, now_ms) catch { _ => () }
      self.record_project_snapshot(p, tasks, now_ms)
    } else {
      failed_projects += 1
    }
    // Gentle pacing when not using test hooks
    if self.tasks_raw_hook is None {
      @async.sleep(25)
    }
  }

  if triggered_by > 0 && !is_admin {
    self.store.replace_user_project_access(
      triggered_by,
      synced_project_ids,
      now_ms,
    ) catch {
      _ => ()
    }
  } else if triggered_by > 0 {
    // Also record admin's own access list for completeness
    self.store.grant_project_member_access(0, [], now_ms) catch { _ => () }
    for pid in synced_project_ids {
      self.store.grant_project_member_access(pid, [triggered_by], now_ms) catch {
        _ => ()
      }
    }
  }

  let status = if failed_projects > 0 && failed_projects == projects.length() {
    "partial"
  } else if failed_projects > 0 {
    "partial"
  } else {
    "success"
  }
  let err_msg = if failed_projects > 0 {
    "\{failed_projects} 个项目任务拉取失败，其余已同步"
  } else {
    ""
  }
  let run : SyncRunRecord = {
    id: run_id,
    trigger_type,
    triggered_by,
    status,
    projects_synced: projects.length(),
    tasks_synced: total_tasks_synced,
    error_message: err_msg,
    started_at_ms: now_ms,
    finished_at_ms: @plugin_kit.now_ms(),
  }
  self.store.purge_personal_projects() catch { _ => () }
  self.store.insert_sync_run(run) catch { _ => () }
  self.sync_risk_badges(now_ms~)
  run
}

///|
/// Background periodic sync using DooTask `dts_` service token.
pub async fn AppState::run_background_sync(self : AppState) -> Unit {
  if self.config.app_secret == "" && self.projects_raw_hook is None {
    return
  }
  let token = if self.projects_raw_hook is Some(_) {
    "service_hook_token"
  } else {
    self.service_tokens.get_token() catch { _ => return }
  }
  let run = self.sync_from_dootask(
    token,
    trigger_type="scheduled",
    triggered_by=0,
    is_admin=true,
  )
  if run.status == "success" || run.status == "partial" {
    println(
      "[bi-insights] scheduled sync: projects=\{run.projects_synced}, tasks=\{run.tasks_synced}, status=\{run.status}",
    )
  }
}

///|
pub fn AppState::resolve_admin_user_ids(self : AppState) -> Array[Int32] {
  if !self.config.admin_user_ids.is_empty() {
    return self.config.admin_user_ids
  }
  self.store.get_known_admin_ids() catch { _ => [] }
}

///|
/// Compute real-time badge risk count for a user: red projects + critical overdue tasks (capped at 99).
pub fn AppState::compute_user_risk_badge(
  self : AppState,
  userid : Int32,
  is_admin : Bool,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Int32, Int32, Int32, Int32) {
  let projects = self.store.list_visible_projects(userid, is_admin) catch {
    _ => return (0, 0, 0, 0)
  }
  if projects.is_empty() {
    return (0, 0, 0, 0)
  }
  let pids = projects.map(p => p.project_id)
  let tasks = self.store.list_tasks_for_projects(pids) catch {
    _ => return (0, 0, 0, 0)
  }
  let tasks_by_proj : Map[Int32, Array[TaskRecord]] = Map([])
  for pid in pids {
    tasks_by_proj[pid] = []
  }
  for t in tasks {
    if tasks_by_proj.get(t.project_id) is Some(arr) {
      arr.push(t)
    }
  }
  let mut red_projects : Int32 = 0
  let mut overdue_tasks : Int32 = 0
  let mut stale_tasks : Int32 = 0
  for p in projects {
    let ptasks = tasks_by_proj.get(p.project_id).unwrap_or([])
    let h = compute_project_health(p, ptasks, now_ms, self.config.stale_days)
    if h.health_status == "red" {
      red_projects += 1
    }
    overdue_tasks += h.overdue_tasks
    stale_tasks += h.stale_tasks
  }
  let workload = compute_member_workload(
    tasks,
    now_ms,
    self.config.overload_threshold,
    self.config.stale_days,
  )
  let mut overloaded : Int32 = 0
  for m in workload {
    if m.is_overloaded {
      overloaded += 1
    }
  }
  (red_projects, overdue_tasks, stale_tasks, overloaded)
}

///|
/// Clear menu badge for a user when they open BI Insights (`badge_clear_on_open: true`).
pub async fn AppState::clear_user_badge(
  self : AppState,
  userid : Int32,
) -> Unit {
  if userid <= 0 {
    return
  }
  if self.badge_hook is Some(hook) {
    hook(userid, 0)
    return
  }
  if self.config.app_secret == "" {
    return
  }
  let client = self.make_client("")
  let _ = client.set_app_badge(
    userid,
    count=0,
    dot=false,
    menu_key="home",
  ) catch {
    _ => Json::null()
  }
}

///|
/// Push lightweight dot menu badges (`count=0, dot=true`) when new risk or a fresh weekly report appears.
/// Never pushes large numeric counts (e.g. 99) since BI is a read-only analytics dashboard.
pub async fn AppState::sync_risk_badges(
  self : AppState,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
  force_dot~ : Bool = false,
) -> Unit {
  let admin_ids = self.resolve_admin_user_ids()
  let admin_set : Map[Int32, Bool] = Map([])
  for aid in admin_ids {
    admin_set[aid] = true
  }
  let normal_users : Array[Int32] = []
  let all_users = self.store.list_distinct_access_users() catch { _ => [] }
  for uid in all_users {
    if !admin_set.contains(uid) && !normal_users.contains(uid) {
      normal_users.push(uid)
    }
  }
  if admin_ids.is_empty() && normal_users.is_empty() {
    return
  }

  let (admin_red, admin_overdue, _, _) = self.compute_user_risk_badge(
    0,
    true,
    now_ms~,
  )
  let admin_risk = admin_red + admin_overdue

  let client_opt = if self.badge_hook is None && self.config.app_secret != "" {
    Some(self.make_client(""))
  } else {
    None
  }

  let push_dot = async fn(uid : Int32, risk : Int32) {
    if uid <= 0 {
      return
    }
    let prev = self.seen_risk_counts.get(uid)
    if risk <= 0 {
      self.seen_risk_counts[uid] = 0
      if self.badge_hook is Some(hook) {
        hook(uid, 0)
      } else if client_opt is Some(client) {
        let _ = client.set_app_badge(
          uid,
          count=0,
          dot=false,
          menu_key="home",
        ) catch {
          _ => Json::null()
        }
      }
      return
    }
    let should_notify = match prev {
      None => true
      Some(p) => force_dot || risk > p
    }
    if !should_notify {
      return
    }
    self.seen_risk_counts[uid] = risk
    if self.badge_hook is Some(hook) {
      hook(uid, 1)
    } else if client_opt is Some(client) {
      let _ = client.set_app_badge(
        uid,
        count=0,
        dot=true,
        menu_key="home",
      ) catch {
        _ => Json::null()
      }
    }
  }

  for aid in admin_ids {
    push_dot(aid, admin_risk)
  }
  let limit = if normal_users.length() > 30 { 30 } else { normal_users.length() }
  for i in 0..<limit {
    let uid = normal_users[i]
    let (r, ov, _, _) = self.compute_user_risk_badge(uid, false, now_ms~)
    push_dot(uid, r + ov)
  }
}

///|
/// List DooTask chat groups via `/api/dialog/lists` (fallback helper).
pub async fn AppState::list_dootask_groups(
  self : AppState,
  token : String,
  query~ : String = "",
) -> Array[DooTaskDialogLite] {
  if token == "" {
    return []
  }
  let client = self.make_client(token)
  let q : Map[String, String] = Map([])
  q["type"] = "group"
  q["pagesize"] = "50"
  let kw = query.trim().to_owned()
  let path = if kw != "" {
    q["key"] = kw
    "/api/dialog/search"
  } else {
    "/api/dialog/lists"
  }
  let res = client.get(path, query=q) catch { _ => return [] }
  let (items, _) = extract_paginated_items(res)
  let out : Array[DooTaskDialogLite] = []
  for item in items {
    if item is Object(m) {
      let id = json_int(m, "id", 0)
      let name = json_str(m, "name", "").trim().to_owned()
      let dtype = json_str(m, "type", "group")
      if id > 0 && name != "" && dtype == "group" {
        out.push({
          id,
          name,
          dialog_type: dtype,
          people_count: json_int(m, "people", 0),
        })
      }
    }
  }
  out
}

///|
/// Send a Markdown message to a DooTask group dialog (`dialog_id`).
async fn AppState::send_group_markdown(
  self : AppState,
  dialog_id : Int32,
  markdown : String,
  operator_token~ : String? = None,
) -> (Bool, String) {
  if dialog_id <= 0 {
    return (false, "无效的群聊 ID")
  }
  if self.message_hook is Some(hook) {
    return hook("group", dialog_id, markdown)
  }
  if operator_token is Some(otok) && otok != "" {
    let client = self.make_client(otok)
    let ok = try {
      let _ = client.send_text_message(dialog_id, markdown, text_type="md")
      true
    } catch {
      _ => false
    }
    if ok {
      return (true, "")
    }
  }
  if self.config.app_secret != "" {
    let ok = try {
      let svc = self.service_tokens.get_client()
      let _ = svc.send_text_message(dialog_id, markdown, text_type="md")
      true
    } catch {
      _ => false
    }
    if ok {
      return (true, "")
    }
  }
  (false, "发送群消息失败（请确认机器人/应用已在目标群聊中且权限已授权）")
}

///|
/// Send a Markdown message to a DooTask user (`userid`).
async fn AppState::send_user_markdown(
  self : AppState,
  userid : Int32,
  markdown : String,
  operator_token~ : String? = None,
) -> (Bool, String) {
  if userid <= 0 {
    return (false, "无效的用户 ID")
  }
  if self.message_hook is Some(hook) {
    return hook("user", userid, markdown)
  }
  if operator_token is Some(otok) && otok != "" {
    let client = self.make_client(otok)
    // Try opening direct dialog and sending markdown, fallback to send_bot_message
    let open_body : Map[String, Json] = Map([])
    open_body["userid"] = Json::number(userid.to_double())
    let dlg = client.post("/api/dialog/open/user", body=Json::object(open_body)) catch {
      _ => Json::null()
    }
    let dialog_id = match dlg {
      Object(m) => json_int(m, "id", 0)
      _ => 0
    }
    if dialog_id > 0 {
      let sent = try {
        let _ = client.send_text_message(dialog_id, markdown, text_type="md")
        true
      } catch {
        _ => false
      }
      if sent {
        return (true, "")
      }
    }
    let bot_ok = try {
      let _ = client.send_bot_message(
        userid,
        markdown,
        bot_name=DEFAULT_BOT_NAME,
      )
      true
    } catch {
      _ => false
    }
    if bot_ok {
      return (true, "")
    }
  }
  if self.config.app_secret != "" {
    let ok = try {
      let svc = self.service_tokens.get_client()
      let _ = svc.send_bot_message(userid, markdown, bot_name=DEFAULT_BOT_NAME)
      true
    } catch {
      _ => false
    }
    if ok {
      return (true, "")
    }
  }
  (false, "发送私信失败（请检查主程序消息权限或连接状态）")
}

///|
/// Send one-click task nudge reminder to task assignee(s).
pub async fn AppState::send_task_nudge(
  self : AppState,
  operator : AuthUser,
  task : TaskRecord,
  project_name : String,
  note : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Int32, Array[String]) {
  let targets : Array[Int32] = []
  for uid in task.assignee_ids {
    if uid > 0 && !targets.contains(uid) {
      targets.push(uid)
    }
  }
  if targets.is_empty() && task.owner_userid > 0 {
    targets.push(task.owner_userid)
  }
  if targets.is_empty() {
    return (0, ["该任务未设置负责人，无法发送催办消息"])
  }

  let ov = is_task_overdue(task, now_ms)
  let risk_tag = if ov { "【逾期催办】" } else { "【停滞跟进】" }
  let lines : Array[String] = [
    "**\{risk_tag}\{task.name}**",
    "- **所属项目**：\{project_name}",
    "- **发起人**：\{operator.nickname}",
  ]
  if task.end_at_ms > 0L {
    lines.push("- **计划截止**：\{format_opt_date_ms(task.end_at_ms)}")
  }
  if task.updated_at_ms > 0L {
    lines.push("- **最近更新**：\{format_opt_date_ms(task.updated_at_ms)}")
  }
  let clean_note = note.trim().to_owned()
  if clean_note != "" {
    lines.push("- **催办留言**：\{clean_note}")
  }
  let q : Map[String, String] = Map([])
  q["tab"] = "risks"
  lines.push("")
  lines.push(
    @plugin_kit.build_open_micro_app_link(
      self.config.app_id,
      "在 BI 驾驶舱查看风险清单",
      query=q,
      app_key="home",
    ),
  )
  let md = lines.join("\n")

  let mut sent : Int32 = 0
  let errors : Array[String] = []
  for uid in targets {
    let (ok, err) = self.send_user_markdown(
      uid,
      md,
      operator_token=Some(operator.token),
    )
    if ok {
      sent += 1
    } else if err != "" {
      errors.push("成员#\{uid}: \{err}")
    }
  }
  (sent, errors)
}

///|
/// Generate and push a weekly management BI report for a schedule.
pub async fn AppState::dispatch_weekly_report(
  self : AppState,
  schedule : WeeklyReportSchedule,
  operator_token~ : String? = None,
  is_admin~ : Bool = true,
  viewer_userid~ : Int32 = 0,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Int32, Int32, String, Array[String]) {
  let projects = self.store.list_visible_projects(
    viewer_userid,
    is_admin,
    filter_project_ids=schedule.project_ids,
  ) catch {
    _ => []
  }
  let pids = projects.map(p => p.project_id)
  let tasks = self.store.list_tasks_for_projects(pids) catch { _ => [] }
  let (start_ms, end_ms, _) = resolve_date_window(now_ms, "7d", "", "")
  let snaps = self.store.list_snapshots(
    pids,
    utc_ymd_from_ms(start_ms),
    utc_ymd_from_ms(end_ms),
  ) catch {
    _ => []
  }
  let project_names : Map[Int32, String] = Map([])
  let tasks_by_proj : Map[Int32, Array[TaskRecord]] = Map([])
  for p in projects {
    project_names[p.project_id] = p.name
    tasks_by_proj[p.project_id] = []
  }
  for t in tasks {
    if tasks_by_proj.get(t.project_id) is Some(arr) {
      arr.push(t)
    }
  }
  let health_list : Array[ProjectHealthItem] = []
  for p in projects {
    health_list.push(
      compute_project_health(
        p,
        tasks_by_proj.get(p.project_id).unwrap_or([]),
        now_ms,
        self.config.stale_days,
      ),
    )
  }
  health_list.sort_by(fn(a, b) { a.health_score - b.health_score })

  let trend = compute_delivery_trend(tasks, snaps, now_ms, "7d", "", "")
  let workload = compute_member_workload(
    tasks,
    now_ms,
    self.config.overload_threshold,
    self.config.stale_days,
  )
  let risks = compute_risk_tasks(
    tasks,
    project_names,
    now_ms,
    self.config.stale_days,
  )
  let kpi = compute_portfolio_kpi(health_list, trend, workload)
  let markdown = format_weekly_report_markdown(
    schedule.name,
    self.config.app_id,
    now_ms,
    kpi,
    health_list,
    workload,
    risks,
    include_overload=schedule.include_overload,
    include_risks=schedule.include_risks,
  )

  let mut sent_groups : Int32 = 0
  let mut sent_users : Int32 = 0
  let errors : Array[String] = []
  for gid in schedule.target_dialog_ids {
    let (ok, err) = self.send_group_markdown(gid, markdown, operator_token~)
    if ok {
      sent_groups += 1
    } else if err != "" {
      errors.push("群聊#\{gid}: \{err}")
    }
  }
  for uid in schedule.target_user_ids {
    let (ok, err) = self.send_user_markdown(uid, markdown, operator_token~)
    if ok {
      sent_users += 1
    } else if err != "" {
      errors.push("成员#\{uid}: \{err}")
    }
  }
  (sent_groups, sent_users, markdown, errors)
}

///|
/// Per-minute scheduler tick checking enabled weekly report schedules.
pub async fn AppState::run_weekly_report_tick(
  self : AppState,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Int32 {
  let (iso_wd, hm, week_key) = get_schedule_clock(now_ms)
  let schedules = self.store.list_weekly_schedules() catch { _ => return 0 }
  let mut dispatched : Int32 = 0
  for s in schedules {
    if !s.enabled {
      continue
    }
    if s.last_sent_week == week_key {
      continue
    }
    if s.day_of_week != iso_wd || s.send_time != hm {
      continue
    }
    if s.target_dialog_ids.is_empty() && s.target_user_ids.is_empty() {
      continue
    }
    let (sg, su, _, _) = self.dispatch_weekly_report(
      s,
      is_admin=true,
      viewer_userid=s.created_by,
      now_ms~,
    )
    if sg > 0 || su > 0 {
      self.store.mark_weekly_schedule_sent(s.id, week_key, now_ms) catch {
        _ => ()
      }
      dispatched += 1
    }
  }
  if dispatched > 0 {
    self.sync_risk_badges(now_ms~, force_dot=true)
  }
  dispatched
}
