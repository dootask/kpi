///|
/// DooTask main-server bridge for Project Gantt:
/// - Live project list sync (`api/project/lists`)
/// - Live column & task sync (`api/project/column/lists`, `api/project/task/lists`)
/// - Batch schedule write-back (`api/project/task/update` with `{ task_id, times: ["YYYY-MM-DD HH:mm", "YYYY-MM-DD HH:mm"] }`)
/// - Zero fabricated projects; graceful fallback to SQLite cache when upstream is unreachable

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
/// Sync the current user's accessible projects from DooTask (`api/project/lists`).
pub async fn AppState::sync_user_projects(
  self : AppState,
  user : AuthUser,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Array[ProjectRecord], String) {
  if self.projects_raw_hook is Some(hook) {
    let raw_list = hook(user.token, user.is_admin)
    let out : Array[ProjectRecord] = []
    let pids : Array[Int32] = []
    for item in raw_list {
      if parse_dootask_project_json(item, now_ms) is Some(p) && !p.archived {
        self.store.upsert_project(p) catch { _ => () }
        if !p.member_ids.is_empty() {
          self.store.grant_project_member_access(p.project_id, p.member_ids, now_ms)
        }
        pids.push(p.project_id)
        out.push(p)
      }
    }
    if user.userid > 0 {
      if user.is_admin {
        for pid in pids {
          self.store.grant_project_member_access(pid, [user.userid], now_ms)
        }
      } else {
        self.store.replace_user_project_access(user.userid, pids, now_ms) catch {
          _ => ()
        }
      }
    }
    return (out, "")
  }

  if user.token == "" {
    let cached = self.store.list_visible_projects(user.userid, user.is_admin) catch {
      _ => []
    }
    return (cached, "")
  }

  let client = self.make_client(user.token)
  let out : Array[ProjectRecord] = []
  let seen : Map[Int32, Bool] = Map([])
  let max_pages : Int32 = 5
  let mut page : Int32 = 1
  let mut last_err = ""

  while page <= max_pages {
    let q : Map[String, String] = Map([])
    q["archived"] = "no"
    q["getuserid"] = "yes"
    q["getstatistics"] = "yes"
    q["pagesize"] = "100"
    q["page"] = page.to_string()
    let res = client.get("/api/project/lists", query=q) catch {
      err => {
        last_err = @debug.to_string(err)
        break
      }
    }
    let (items, last_page) = extract_paginated_items(res)
    for item in items {
      if parse_dootask_project_json(item, now_ms) is Some(p) && !p.archived {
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
    @async.sleep(20)
  }

  if out.is_empty() && last_err != "" {
    let cached = self.store.list_visible_projects(user.userid, user.is_admin) catch {
      _ => []
    }
    return (cached, last_err)
  }

  let pids : Array[Int32] = []
  for p in out {
    self.store.upsert_project(p) catch { _ => () }
    if !p.member_ids.is_empty() {
      self.store.grant_project_member_access(p.project_id, p.member_ids, now_ms)
    }
    pids.push(p.project_id)
  }
  if user.userid > 0 {
    if user.is_admin {
      for pid in pids {
        self.store.grant_project_member_access(pid, [user.userid], now_ms)
      }
    } else {
      self.store.replace_user_project_access(user.userid, pids, now_ms) catch {
        _ => ()
      }
    }
  }
  (out, "")
}

///|
/// Sync columns (`api/project/column/lists`) and tasks (`api/project/task/lists`) for selected projects.
pub async fn AppState::sync_projects_details(
  self : AppState,
  user : AuthUser,
  project_ids : Array[Int32],
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> String {
  if project_ids.is_empty() {
    return ""
  }
  let mut last_err = ""
  let client = self.make_client(user.token)

  for pid in project_ids {
    // 1. Columns
    let cols : Array[ColumnRecord] = []
    let mut cols_ok = false
    if self.columns_raw_hook is Some(hook) {
      let raw_cols = hook(user.token, pid)
      for item in raw_cols {
        if parse_dootask_column_json(item, pid, now_ms) is Some(c) {
          cols.push(c)
        }
      }
      cols_ok = true
    } else if user.token != "" {
      let cq : Map[String, String] = Map([])
      cq["project_id"] = pid.to_string()
      let cres = client.get("/api/project/column/lists", query=cq) catch {
        err => {
          last_err = @debug.to_string(err)
          Json::null()
        }
      }
      if cres != Json::null() {
        let (items, _) = extract_paginated_items(cres)
        for item in items {
          if parse_dootask_column_json(item, pid, now_ms) is Some(c) {
            cols.push(c)
          }
        }
        cols_ok = true
      }
    }
    if cols_ok {
      self.store.replace_project_columns(pid, cols) catch { _ => () }
    }

    // 2. Tasks
    let tasks : Array[TaskRecord] = []
    let seen : Map[Int32, Bool] = Map([])
    let mut tasks_ok = false
    if self.tasks_raw_hook is Some(hook) {
      let raw_tasks = hook(user.token, pid)
      for item in raw_tasks {
        if parse_dootask_task_json(item, pid, now_ms) is Some(t) {
          if !seen.contains(t.task_id) {
            seen[t.task_id] = true
            tasks.push(t)
          }
        }
      }
      tasks_ok = true
    } else if user.token != "" {
      let max_pages : Int32 = 5
      let mut page : Int32 = 1
      while page <= max_pages {
        let tq : Map[String, String] = Map([])
        tq["project_id"] = pid.to_string()
        tq["archived"] = "no"
        tq["deleted"] = "no"
        tq["with_extend"] = "column_name"
        tq["pagesize"] = "200"
        tq["page"] = page.to_string()
        let tres = client.get("/api/project/task/lists", query=tq) catch {
          err => {
            last_err = @debug.to_string(err)
            break
          }
        }
        let (items, last_page) = extract_paginated_items(tres)
        tasks_ok = true
        for item in items {
          if parse_dootask_task_json(item, pid, now_ms) is Some(t) {
            if !seen.contains(t.task_id) {
              seen[t.task_id] = true
              tasks.push(t)
            }
          }
        }
        if page >= last_page || items.is_empty() {
          break
        }
        page += 1
        @async.sleep(20)
      }
    }
    if tasks_ok {
      for t in tasks {
        self.store.upsert_task(t) catch { _ => () }
      }
      self.store.prune_stale_project_tasks(pid, now_ms) catch { _ => () }
    }
  }
  last_err
}

///|
/// Batch write task schedule updates back to DooTask via `POST /api/project/task/update`
/// with `{ task_id, times: ["YYYY-MM-DD HH:mm", "YYYY-MM-DD HH:mm"] }`.
pub async fn AppState::batch_update_task_schedules(
  self : AppState,
  user : AuthUser,
  updates : Array[BatchScheduleInput],
  allowed_project_ids : Map[Int32, Bool],
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Array[BatchScheduleItemResult] {
  let client = self.make_client(user.token)
  let results : Array[BatchScheduleItemResult] = []

  for u in updates {
    if u.task_id <= 0 || u.start_at_ms <= 0L || u.end_at_ms <= 0L {
      results.push({
        task_id: u.task_id,
        ok: false,
        start_at_ms: u.start_at_ms,
        end_at_ms: u.end_at_ms,
        error_msg: "任务 ID 或起止时间无效",
      })
      continue
    }
    if u.end_at_ms < u.start_at_ms {
      results.push({
        task_id: u.task_id,
        ok: false,
        start_at_ms: u.start_at_ms,
        end_at_ms: u.end_at_ms,
        error_msg: "结束时间不能早于开始时间",
      })
      continue
    }
    let existing = self.store.get_task(u.task_id) catch { _ => None }
    match existing {
      Some(task) =>
        if !user.is_admin && !allowed_project_ids.contains(task.project_id) {
          results.push({
            task_id: u.task_id,
            ok: false,
            start_at_ms: u.start_at_ms,
            end_at_ms: u.end_at_ms,
            error_msg: "无权修改该项目任务排期",
          })
          continue
        }
      None => ()
    }

    let start_str = if u.start_str.trim().to_owned() != "" {
      u.start_str.trim().to_owned()
    } else {
      format_dootask_times_str(u.start_at_ms)
    }
    let end_str = if u.end_str.trim().to_owned() != "" {
      u.end_str.trim().to_owned()
    } else {
      format_dootask_times_str(u.end_at_ms)
    }

    let (ok, err_msg) = if self.task_update_hook is Some(hook) {
      hook(user.token, u.task_id, start_str, end_str)
    } else if user.token == "" {
      (false, "缺少身份认证令牌，无法写回主服务")
    } else {
      let body_map : Map[String, Json] = Map([])
      body_map["task_id"] = Json::number(u.task_id.to_double())
      body_map["times"] = Json::array([
        Json::string(start_str),
        Json::string(end_str),
      ])
      try {
        let _ = client.post(
          "/api/project/task/update",
          body=Json::object(body_map),
        )
        (true, "")
      } catch {
        err => (false, @debug.to_string(err))
      }
    }

    if ok {
      self.store.update_task_schedule_local(
        u.task_id,
        u.start_at_ms,
        u.end_at_ms,
        now_ms,
      ) catch {
        _ => ()
      }
    }
    results.push({
      task_id: u.task_id,
      ok,
      start_at_ms: u.start_at_ms,
      end_at_ms: u.end_at_ms,
      error_msg: err_msg,
    })
  }
  results
}
