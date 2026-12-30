///|
/// Host platform integration layer for Roster:
/// - Organization directory sync (`contacts/departments`, `users/search`, `users/basic`)
/// - Bot / group messaging for contract expiry warnings & birthday/anniversary blessings
/// - Menu badge sync for HR administrators
/// - Background periodic alert & greeting scanner

///|
pub fn normalize_avatar(raw : String, dootask_server~ : String = "") -> String {
  let srv = dootask_server.trim().to_owned()
  @server.normalize_avatar(
    raw,
    server=if srv == "" { "http://nginx" } else { srv },
  )
}

///|
pub fn build_open_roster_card(
  employee_id : String?,
  label : String,
  app_id~ : String = "roster",
  tab~ : String = "",
) -> String {
  let q : Map[String, String] = Map([])
  match employee_id {
    Some(eid) if eid.trim().to_owned() != "" =>
      q["employeeId"] = eid.trim().to_owned()
    _ => ()
  }
  if tab != "" {
    q["tab"] = tab
  }
  @plugin_kit.build_open_micro_app_link(app_id, label, query=q, app_key="home")
}

///|
async fn fetch_bot_token(
  client : @server.DooTaskClient,
  bot_user_id : Int32,
) -> String? {
  let open_body : Map[String, Json] = Map([])
  open_body["userid"] = Json::number(bot_user_id.to_double())
  let dlg = client.post("/api/dialog/open/user", body=Json::object(open_body)) catch {
    _ => return None
  }
  let dialog_id = match dlg {
    Object(m) => json_int(m, "id", 0)
    _ => 0
  }
  if dialog_id <= 0 {
    return None
  }
  let _ = client.send_text_message(dialog_id, "/token", text_type="text") catch {
    _ => return None
  }
  for _ in 0..<6 {
    @async.sleep(1500)
    let q : Map[String, String] = Map([])
    q["dialog_id"] = dialog_id.to_string()
    q["take"] = "10"
    let res = client.get("/api/dialog/msg/list", query=q) catch {
      _ => continue
    }
    if res is Object(m) && m.get("list") is Some(Array(items)) {
      for item in items {
        if item is Object(im) && json_str(im, "type", "") == "template" {
          if im.get("msg") is Some(Object(mm)) &&
            json_str(mm, "type", "") == "/token" {
            if mm.get("data") is Some(Object(dm)) {
              let tok = json_str(dm, "token", "").trim().to_owned()
              if tok != "" {
                return Some(tok)
              }
            }
          }
        }
      }
    }
  }
  None
}

///|
pub async fn AppState::ensure_bot(
  self : AppState,
  operator_token : String?,
) -> BotConfig? {
  let cached = self.store.get_bot_config() catch { _ => return None }
  if cached.token != "" {
    return Some(cached)
  }
  let tok = match operator_token {
    Some(t) if t != "" => t
    _ => return None
  }
  let client = @server.DooTaskClient::new(
    tok,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let name = if cached.name == "" { DEFAULT_BOT_NAME } else { cached.name }
  let mut bot_id : Int32 = 0
  try {
    let list_raw = client.get("/api/users/bot/list")
    if list_raw is Object(m) && m.get("list") is Some(Array(items)) {
      for item in items {
        if item is Object(im) && json_str(im, "name", "") == name {
          bot_id = json_int(im, "id", 0)
          if bot_id > 0 {
            break
          }
        }
      }
    }
  } catch {
    _ => ()
  }
  if bot_id <= 0 {
    let body : Map[String, Json] = Map([])
    body["name"] = Json::string(name)
    let created = client.post("/api/users/bot/edit", body=Json::object(body)) catch {
      _ => return None
    }
    if created is Object(m) {
      bot_id = json_int(m, "id", 0)
    }
  }
  if bot_id <= 0 {
    return None
  }
  match fetch_bot_token(client, bot_id) {
    None => None
    Some(bot_token) => {
      let cfg : BotConfig = { userid: Some(bot_id), token: bot_token, name }
      self.store.set_bot_config(cfg) catch { _ => () }
      Some(cfg)
    }
  }
}

///|
pub async fn AppState::notify_user(
  self : AppState,
  userid : Int32,
  text : String,
  operator_token~ : String? = None,
) -> Bool {
  if userid <= 0 || text == "" {
    return false
  }
  if self.notify_hook is Some(hook) {
    return hook(userid, text)
  }
  match self.ensure_bot(operator_token) {
    Some(bot) if bot.token != "" => {
      let client = @server.DooTaskClient::new(
        bot.token,
        server=self.config.dootask_server,
        appid=self.config.app_id,
        secret=self.config.app_secret,
        user_cache_ttl_ms=0L,
      )
      let open_body : Map[String, Json] = Map([])
      open_body["userid"] = Json::number(userid.to_double())
      let dlg = client.post(
        "/api/dialog/open/user",
        body=Json::object(open_body),
      ) catch {
        _ => Json::null()
      }
      let dialog_id = match dlg {
        Object(m) => json_int(m, "id", 0)
        _ => 0
      }
      if dialog_id > 0 {
        let sent = try {
          let _ = client.send_text_message(dialog_id, text, text_type="md")
          true
        } catch {
          _ => false
        }
        if sent {
          return true
        }
      }
    }
    _ => ()
  }
  if operator_token is Some(otok) && otok != "" {
    let client = @server.DooTaskClient::new(
      otok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let ok = try {
      let _ = client.send_bot_message(userid, text, bot_name=DEFAULT_BOT_NAME)
      true
    } catch {
      _ => false
    }
    if ok {
      return true
    }
  }
  if self.config.app_secret != "" {
    let ok = try {
      let svc_client = self.service_tokens.get_client()
      let _ = svc_client.send_bot_message(
        userid,
        text,
        bot_name=DEFAULT_BOT_NAME,
      )
      true
    } catch {
      _ => false
    }
    if ok {
      return true
    }
  }
  false
}

///|
pub async fn AppState::notify_group(
  self : AppState,
  dialog_id : Int32,
  text : String,
  operator_token~ : String? = None,
) -> Bool {
  if dialog_id <= 0 || text == "" {
    return false
  }
  if self.notify_hook is Some(hook) {
    return hook(-dialog_id, text)
  }
  if operator_token is Some(otok) && otok != "" {
    let client = @server.DooTaskClient::new(
      otok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let ok = try {
      let _ = client.send_text_message(dialog_id, text, text_type="md")
      true
    } catch {
      _ => false
    }
    if ok {
      return true
    }
  }
  if self.config.app_secret != "" {
    let ok = try {
      let svc_client = self.service_tokens.get_client()
      let _ = svc_client.send_text_message(dialog_id, text, text_type="md")
      true
    } catch {
      _ => false
    }
    if ok {
      return true
    }
  }
  false
}

///|
pub async fn AppState::sync_user_badge(
  self : AppState,
  userid : Int32,
  count : Int32,
) -> Unit {
  if userid <= 0 {
    return
  }
  if self.badge_hook is Some(hook) {
    hook(userid, count)
    return
  }
  if self.config.app_secret == "" {
    return
  }
  let client = @server.DooTaskClient::new(
    "",
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let _ = client.set_app_badge(
    userid,
    count=if count > 0 { count } else { 0 },
    dot=false,
    menu_key="home",
  ) catch {
    _ => Json::null()
  }
}

///|
pub async fn AppState::notify_all_admins(
  self : AppState,
  text : String,
  operator_token~ : String? = None,
) -> Unit {
  let admins : Array[Int32] = []
  for id in self.config.admin_user_ids {
    if id > 0 && !admins.contains(id) {
      admins.push(id)
    }
  }
  let known = self.store.get_known_admin_ids() catch { _ => [] }
  for id in known {
    if id > 0 && !admins.contains(id) {
      admins.push(id)
    }
  }
  for uid in admins {
    let _ = self.notify_user(uid, text, operator_token~)
  }
}

///|
pub async fn AppState::refresh_admin_badges(
  self : AppState,
  today~ : String = "",
) -> Unit {
  let t = if today == "" { today_iso_date() } else { today }
  let employees = self.store.list_employees() catch { _ => return }
  let mut urgent_count : Int32 = 0
  for e in employees {
    let (_, tier) = calc_contract_alert(
      e.contract_end_date,
      e.contract_type,
      e.status,
      t,
    )
    if tier == "expired" || tier == "urgent_15" || tier == "soon_30" {
      urgent_count += 1
    }
    let (_, ptier) = calc_probation_alert(
      e.probation_end_date,
      e.regular_date,
      e.status,
      t,
    )
    if ptier == "overdue" || ptier == "urgent_7" || ptier == "soon_15" {
      urgent_count += 1
    }
  }
  let creds = self.store.list_credentials() catch { _ => [] }
  for c in creds {
    let (_, ctier) = calc_credential_alert(c.expiry_date, t)
    if ctier == "expired" || ctier == "urgent_15" || ctier == "soon_30" {
      urgent_count += 1
    }
  }
  let pending_reviews = self.store.count_pending_profile_change_requests() catch {
    _ => 0
  }
  urgent_count += pending_reviews
  let admins : Array[Int32] = []
  for id in self.config.admin_user_ids {
    if id > 0 && !admins.contains(id) {
      admins.push(id)
    }
  }
  let known = self.store.get_known_admin_ids() catch { _ => [] }
  for id in known {
    if id > 0 && !admins.contains(id) {
      admins.push(id)
    }
  }
  for uid in admins {
    self.sync_user_badge(uid, urgent_count)
  }
}

///|
pub async fn AppState::resolve_users(
  self : AppState,
  user_ids : Array[Int32],
  operator_token : String?,
) -> Map[Int32, UserLite] {
  let result : Map[Int32, UserLite] = Map([])
  let missing : Array[Int32] = []
  for uid in user_ids {
    if uid <= 0 {
      continue
    }
    match self.user_cache.get(uid) {
      Some(u) => result[uid] = u
      None => if !missing.contains(uid) { missing.push(uid) }
    }
  }
  let bot_tok = (self.store.get_bot_config() catch {
    _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }).token
  let eff_tok = match operator_token {
    Some(t) if t != "" => t
    _ => bot_tok
  }
  if !missing.is_empty() && eff_tok != "" {
    let client = @server.DooTaskClient::new(
      eff_tok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let fetched = client.get_users_basic(missing) catch { _ => [] }
    for u in fetched {
      let nick = u.nickname.trim().to_owned()
      let lite : UserLite = {
        userid: u.userid,
        nickname: if nick == "" { "成员#\{u.userid}" } else { nick },
        email: u.email,
        avatar: normalize_avatar(
          u.userimg,
          dootask_server=self.config.dootask_server,
        ),
      }
      self.user_cache[u.userid] = lite
      result[u.userid] = lite
    }
  }
  for uid in missing {
    if !result.contains(uid) {
      result[uid] = {
        userid: uid,
        nickname: "成员#\{uid}",
        email: "",
        avatar: "",
      }
    }
  }
  result
}

///|
pub async fn AppState::list_host_departments(
  self : AppState,
  token : String,
) -> Array[DepartmentLite] {
  if self.departments_hook is Some(hook) {
    return hook(token)
  }
  if token == "" {
    return []
  }
  let client = @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let raw = @plugin_kit.get_departments(client) catch { _ => return [] }
  raw.map(d => {
    id: d.id,
    name: d.name,
    parent_id: d.parent_id,
    level: d.level,
    member_count: d.member_count,
  })
}

///|
pub fn is_placeholder_department(name : String) -> Bool {
  let s = name.trim().to_owned()
  let lower = s.to_lower()
  s == "" ||
  s == "-" ||
  s == "—" ||
  s == "未分配部门" ||
  s == "暂无" ||
  s == "无" ||
  lower == "null" ||
  lower == "undefined" ||
  lower == "unassigned"
}

///|
pub fn clean_profession(raw : String) -> String {
  let s = raw.trim().to_owned()
  let lower = s.to_lower()
  if s == "" || lower == "null" || lower == "undefined" {
    ""
  } else {
    s
  }
}

///|
/// Strip DooTask manager suffix `(M)` and normalize a single department name segment.
pub fn clean_department_name_segment(raw : String) -> String {
  let mut s = raw.trim().to_owned()
  if s.has_suffix("(M)") {
    s = s[:s.length() - 3].to_owned().trim().to_owned()
  }
  if is_placeholder_department(s) {
    ""
  } else {
    s
  }
}

///|
fn append_dept_ids_from_str(raw : String, out : Array[Int32]) -> Unit {
  let normalized = raw
    .replace_all(old="，", new=",")
    .replace_all(old=";", new=",")
    .replace_all(old="、", new=",")
    .replace_all(old=" ", new=",")
  for part in normalized.split(",") {
    let s = part.trim().to_owned()
    if s == "" {
      continue
    }
    let parsed = @string.parse_int(s) catch { _ => continue }
    if parsed > 0 && !out.contains(parsed) {
      out.push(parsed)
    }
  }
}

///|
/// Parse department IDs from any DooTask host format:
/// `[1, 2]`, `["1", "2"]`, `"1,2"`, `",1,2,"`, `5`, `[{"id": 1, "name": "..."}]`, or `{"id": 1}`.
pub fn parse_dept_ids_from_json(val : Json?) -> Array[Int32] {
  let out : Array[Int32] = []
  match val {
    Some(Array(items)) =>
      for item in items {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          String(s) => append_dept_ids_from_str(s, out)
          Object(dm) => {
            let id = {
              let a = json_int(dm, "id", 0)
              if a > 0 { a } else { json_int(dm, "department_id", 0) }
            }
            if id > 0 && !out.contains(id) {
              out.push(id)
            }
          }
          _ => ()
        }
      }
    Some(String(s)) => append_dept_ids_from_str(s, out)
    Some(Number(n, ..)) => {
      let v = n.to_int()
      if v > 0 && !out.contains(v) {
        out.push(v)
      }
    }
    Some(Object(dm)) => {
      let id = {
        let a = json_int(dm, "id", 0)
        if a > 0 { a } else { json_int(dm, "department_id", 0) }
      }
      if id > 0 && !out.contains(id) {
        out.push(id)
      }
    }
    _ => ()
  }
  out
}

///|
fn record_tree_member_dept(
  user_depts : Map[Int32, Array[Int32]],
  userid : Int32,
  dept_id : Int32,
) -> Unit {
  if userid <= 0 || dept_id <= 0 {
    return
  }
  match user_depts.get(userid) {
    Some(arr) => if !arr.contains(dept_id) { arr.push(dept_id) }
    None => user_depts[userid] = [dept_id]
  }
}

///|
fn walk_departments_payload(
  nodes : Array[Json],
  depth : Int32,
  out : Array[@plugin_kit.DepartmentInfo],
  user_depts : Map[Int32, Array[Int32]],
) -> Unit {
  for node in nodes {
    if node is Object(m) {
      let id = {
        let a = json_int(m, "id", 0)
        if a > 0 { a } else { json_int(m, "department_id", 0) }
      }
      if id > 0 {
        let level = match m.get("level") {
          Some(Number(n, ..)) => n.to_int()
          _ => depth
        }
        let name = {
          let a = json_str(m, "name", "").trim().to_owned()
          if a != "" { a } else { json_str(m, "title", "").trim().to_owned() }
        }
        let owner_userid = json_int(m, "owner_userid", 0)
        out.push({
          id,
          name,
          parent_id: json_int(m, "parent_id", 0),
          owner_userid,
          level,
          member_count: json_int(m, "member_count", 0),
          total_count: json_int(m, "total_count", 0),
        })
        // Collect optional direct member lists (`members`, `userids`, `users`) if present
        let member_keys = ["members", "userids", "users"]
        for mk in member_keys {
          if m.get(mk) is Some(Array(members)) {
            for mem in members {
              match mem {
                Number(n, ..) => record_tree_member_dept(user_depts, n.to_int(), id)
                String(s) => {
                  let uid = @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
                  record_tree_member_dept(user_depts, uid, id)
                }
                Object(mm) => {
                  let uid = {
                    let a = json_int(mm, "userid", 0)
                    if a > 0 { a } else { json_int(mm, "id", 0) }
                  }
                  record_tree_member_dept(user_depts, uid, id)
                }
                _ => ()
              }
            }
          }
        }
      }
      if m.get("children") is Some(Array(children)) && !children.is_empty() {
        walk_departments_payload(children, depth + 1, out, user_depts)
      }
      if m.get("sub") is Some(Array(sub_nodes)) && !sub_nodes.is_empty() {
        walk_departments_payload(sub_nodes, depth + 1, out, user_depts)
      }
    }
  }
}

///|
/// Parse `GET /api/contacts/departments` (flat DFS list or nested `children`/`sub` tree)
/// into flattened `DepartmentInfo` records and optional `userid -> dept_ids` reverse map.
pub fn parse_departments_payload(
  raw : Json,
) -> (Array[@plugin_kit.DepartmentInfo], Map[Int32, Array[Int32]]) {
  let roots : Array[Json] = match raw {
    Array(arr) => arr
    Object(m) =>
      match m.get("departments") {
        Some(Array(arr)) => arr
        _ =>
          match m.get("list") {
            Some(Array(arr)) => arr
            _ =>
              match m.get("data") {
                Some(Array(arr)) => arr
                Some(Object(inner)) =>
                  match inner.get("departments") {
                    Some(Array(arr)) => arr
                    _ =>
                      match inner.get("list") {
                        Some(Array(arr)) => arr
                        _ => []
                      }
                  }
                _ => []
              }
          }
      }
    _ => []
  }
  let out : Array[@plugin_kit.DepartmentInfo] = []
  let user_depts : Map[Int32, Array[Int32]] = Map([])
  walk_departments_payload(roots, 0, out, user_depts)
  (out, user_depts)
}

///|
/// Parse one page of `GET /api/users/search` (with `with_department=1`) supporting
/// Laravel paginator `{ data, last_page }`, `{ list }`, or raw `Array`.
/// Extracts multi-format `department`, `department_info`, `departments`, and `department_name`.
pub fn parse_users_search_page(
  raw : Json,
  dootask_server~ : String = "",
) -> (
  Array[@plugin_kit.UserSearchItem],
  Map[Int32, @plugin_kit.DepartmentInfo],
  Int32,
) {
  let mut last_page : Int32 = 1
  let items : Array[Json] = match raw {
    Array(arr) => arr
    Object(m) => {
      let lp = json_int(m, "last_page", 0)
      if lp > 0 {
        last_page = lp
      }
      match m.get("data") {
        Some(Array(arr)) => arr
        Some(Object(inner)) => {
          let ilp = json_int(inner, "last_page", 0)
          if ilp > 0 {
            last_page = ilp
          }
          match inner.get("data") {
            Some(Array(arr)) => arr
            _ =>
              match inner.get("list") {
                Some(Array(arr)) => arr
                _ => []
              }
          }
        }
        _ =>
          match m.get("list") {
            Some(Array(arr)) => arr
            _ => []
          }
      }
    }
    _ => []
  }
  let users : Array[@plugin_kit.UserSearchItem] = []
  let discovered_depts : Map[Int32, @plugin_kit.DepartmentInfo] = Map([])
  for item in items {
    if item is Object(m) {
      let uid = json_int(m, "userid", 0)
      if uid <= 0 {
        continue
      }
      let dept_ids = parse_dept_ids_from_json(m.get("department"))
      let info_sources : Array[Json?] = [
        m.get("department_info"),
        m.get("departments"),
        m.get("department"),
      ]
      for src in info_sources {
        if src is Some(Array(arr)) {
          for dnode in arr {
            if dnode is Object(dm) {
              let did = {
                let a = json_int(dm, "id", 0)
                if a > 0 { a } else { json_int(dm, "department_id", 0) }
              }
              let dname = {
                let a = json_str(dm, "name", "").trim().to_owned()
                if a != "" { a } else { json_str(dm, "title", "").trim().to_owned() }
              }
              if did > 0 {
                if !dept_ids.contains(did) {
                  dept_ids.push(did)
                }
                if dname != "" && !discovered_depts.contains(did) {
                  discovered_depts[did] = {
                    id: did,
                    name: dname,
                    parent_id: json_int(dm, "parent_id", 0),
                    owner_userid: json_int(dm, "owner_userid", 0),
                    level: json_int(dm, "level", 0),
                    member_count: 0,
                    total_count: 0,
                  }
                }
              }
            }
          }
        }
      }
      let raw_name = json_str(m, "nickname", "").trim().to_owned()
      let dept_name = json_str(m, "department_name", "").trim().to_owned()
      users.push({
        userid: uid,
        nickname: if raw_name == "" { "成员#\{uid}" } else { raw_name },
        email: json_str(m, "email", "").trim().to_owned(),
        userimg: normalize_avatar(json_str(m, "userimg", ""), dootask_server~),
        profession: clean_profession(json_str(m, "profession", "")),
        department: dept_ids,
        department_name: dept_name,
        bot: json_bool(m, "bot", false),
      })
    }
  }
  (users, discovered_depts, last_page)
}

///|
/// Recompute missing hierarchy `level` values from `parent_id` links when a department
/// came from `department_info` (which omits `level`).
fn fill_missing_dept_levels(
  dept_by_id : Map[Int32, @plugin_kit.DepartmentInfo],
) -> Unit {
  let ids : Array[Int32] = []
  for id, _ in dept_by_id {
    ids.push(id)
  }
  for id in ids {
    if dept_by_id.get(id) is Some(d) && d.level == 0 && d.parent_id > 0 {
      let mut depth : Int32 = 0
      let mut cur = d.parent_id
      let visited : Map[Int32, Bool] = Map([(id, true)])
      while cur > 0 && depth < 16 {
        if visited.contains(cur) {
          break
        }
        visited[cur] = true
        match dept_by_id.get(cur) {
          Some(parent) => {
            depth += 1
            cur = parent.parent_id
          }
          None => break
        }
      }
      if depth > 0 {
        dept_by_id[id] = { ..d, level: depth }
      }
    }
  }
}

///|
/// Choose the most accurate primary `(department_id, department_name)` for a user:
/// - In DooTask, members of a child department belong to all ancestor departments too,
///   with `department` IDs sorted ascending (`[5:开发, 6:前端组, 23:研发部]`).
/// - If the user is `owner_userid` of one or more of their departments, pick the highest-level
///   (smallest `level`) department they lead (e.g. 研发部 owner -> 研发部; 运维部 owner -> 运维部).
/// - Otherwise pick the most specific leaf (largest `level`) department (e.g. 前端组 / 后端组).
/// - Fall back cleanly to `raw_dept_name` (stripping `(M)` markers) if IDs aren't in the map.
pub fn resolve_primary_department(
  userid : Int32,
  dept_ids : Array[Int32],
  raw_dept_name : String,
  dept_by_id : Map[Int32, @plugin_kit.DepartmentInfo],
) -> (Int32, String) {
  let candidates : Array[@plugin_kit.DepartmentInfo] = []
  for did in dept_ids {
    if did <= 0 {
      continue
    }
    if dept_by_id.get(did) is Some(info) {
      let nm = clean_department_name_segment(info.name)
      if nm != "" {
        candidates.push({ ..info, name: nm })
      }
    }
  }
  if !candidates.is_empty() {
    let owned : Array[@plugin_kit.DepartmentInfo] = []
    for c in candidates {
      if userid > 0 && c.owner_userid == userid {
        owned.push(c)
      }
    }
    if !owned.is_empty() {
      let mut best = owned[0]
      for c in owned {
        if c.level < best.level {
          best = c
        }
      }
      return (best.id, best.name)
    }
    let mut deepest = candidates[0]
    for c in candidates {
      if c.level > deepest.level {
        deepest = c
      }
    }
    return (deepest.id, deepest.name)
  }

  // Fallback: parse `department_name` string (e.g. "研发部 (M), 前端组")
  let normalized = raw_dept_name
    .replace_all(old="，", new=",")
    .replace_all(old=";", new=",")
  for seg in normalized.split(",") {
    let cleaned = clean_department_name_segment(seg.to_owned())
    if cleaned != "" {
      let fallback_id = if dept_ids.is_empty() { 0 } else { dept_ids[0] }
      return (fallback_id, cleaned)
    }
  }
  (0, "")
}

///|
/// Walk up from `primary_dept_id` via `parent_id` to find the nearest department
/// `owner_userid` that is not the employee themselves.
pub fn resolve_department_manager_userid(
  userid : Int32,
  primary_dept_id : Int32,
  dept_by_id : Map[Int32, @plugin_kit.DepartmentInfo],
) -> Int32 {
  if primary_dept_id <= 0 {
    return 0
  }
  let visited : Map[Int32, Bool] = Map([])
  let mut cur_id = primary_dept_id
  for _ in 0..<16 {
    if cur_id <= 0 || visited.contains(cur_id) {
      break
    }
    visited[cur_id] = true
    match dept_by_id.get(cur_id) {
      Some(d) => {
        if d.owner_userid > 0 && d.owner_userid != userid {
          return d.owner_userid
        }
        cur_id = d.parent_id
      }
      None => break
    }
  }
  0
}

///|
/// Sync departments and members from host organization directory
/// (`contacts/departments`, `users/search`, `users/basic`).
/// Preserves all HR-extended fields when updating existing employees, while
/// backfilling empty/placeholder departments and syncing org reporting relationships.
pub async fn AppState::sync_organization(
  self : AppState,
  operator : AuthUser,
) -> OrgSyncResult raise @plugin_kit.ApiFail {
  let dept_by_id : Map[Int32, @plugin_kit.DepartmentInfo] = Map([])
  let (depts, users) = match self.org_sync_hook {
    Some(hook) => {
      let (d_list, u_list) = hook(operator.token)
      for d in d_list {
        if d.id > 0 {
          dept_by_id[d.id] = d
        }
      }
      (d_list, u_list)
    }
    None => {
      if operator.token == "" {
        raise @plugin_kit.BadRequest(
          "MISSING_TOKEN",
          "当前环境缺少有效身份令牌，无法同步组织架构",
        )
      }
      let client = @server.DooTaskClient::new(
        operator.token,
        server=self.config.dootask_server,
        appid=self.config.app_id,
        secret=self.config.app_secret,
        user_cache_ttl_ms=0L,
      )
      // 1. Fetch department tree (`GET /api/contacts/departments`)
      let (dept_list, tree_user_depts) = try {
        let raw_depts = client.get("/api/contacts/departments")
        parse_departments_payload(raw_depts)
      } catch {
        _ => ([], Map([]))
      }
      for d in dept_list {
        if d.id > 0 {
          dept_by_id[d.id] = d
        }
      }

      // 2. Fetch all active non-bot members via paginated `GET /api/users/search?with_department=1`
      let all_users : Array[@plugin_kit.UserSearchItem] = []
      let seen_ids : Map[Int32, Bool] = Map([])
      for page in 1..<=50 {
        let query : Map[String, String] = Map([])
        query["page"] = page.to_string()
        query["pagesize"] = "100"
        query["with_department"] = "1"
        query["keys[bot]"] = "0"
        query["keys[disable]"] = "0"
        let raw_page = client.get("/api/users/search", query~) catch {
          _ => break
        }
        let (batch, discovered_depts, last_page) = parse_users_search_page(
          raw_page,
          dootask_server=self.config.dootask_server,
        )
        for did, dinfo in discovered_depts {
          if !dept_by_id.contains(did) {
            dept_by_id[did] = dinfo
          }
        }
        if batch.is_empty() {
          break
        }
        for u in batch {
          if u.userid > 0 && !u.bot && !seen_ids.contains(u.userid) {
            seen_ids[u.userid] = true
            // Merge any direct member-to-department mapping from tree payload
            let merged_depts = u.department.copy()
            if tree_user_depts.get(u.userid) is Some(extra_depts) {
              for did in extra_depts {
                if did > 0 && !merged_depts.contains(did) {
                  merged_depts.push(did)
                }
              }
            }
            all_users.push({ ..u, department: merged_depts })
          }
        }
        if page >= last_page || batch.length() < 100 {
          break
        }
      }

      // 3. Enrich missing avatars, emails, or departments via `GET /api/users/basic` in chunks <= 50
      let ids_to_enrich : Array[Int32] = []
      for u in all_users {
        if u.userimg == "" ||
          u.email == "" ||
          (u.department.is_empty() && u.department_name == "") {
          ids_to_enrich.push(u.userid)
        }
      }
      let enriched_map : Map[Int32, @plugin_kit.UserSearchItem] = Map([])
      if !ids_to_enrich.is_empty() {
        let mut idx = 0
        while idx < ids_to_enrich.length() {
          let chunk : Array[Int32] = []
          let end_idx = if idx + 50 < ids_to_enrich.length() {
            idx + 50
          } else {
            ids_to_enrich.length()
          }
          for i in idx..<end_idx {
            chunk.push(ids_to_enrich[i])
          }
          let basics = client.get_users_basic(chunk) catch { _ => [] }
          for b in basics {
            enriched_map[b.userid] = {
              userid: b.userid,
              nickname: b.nickname,
              email: b.email,
              userimg: b.userimg,
              profession: b.profession,
              department: b.department,
              department_name: b.department_name,
              bot: b.bot,
            }
          }
          idx = end_idx
        }
      }
      let final_users = all_users.map(u => {
        match enriched_map.get(u.userid) {
          Some(b) => {
            let next_depts = if u.department.is_empty() &&
              !b.department.is_empty() {
              b.department
            } else {
              u.department
            }
            let next_dept_name = if u.department_name == "" &&
              b.department_name != "" {
              b.department_name
            } else {
              u.department_name
            }
            let b_prof = clean_profession(b.profession)
            {
              ..u,
              nickname: if u.nickname == "" { b.nickname } else { u.nickname },
              email: if u.email == "" { b.email } else { u.email },
              userimg: if u.userimg == "" { b.userimg } else { u.userimg },
              profession: if u.profession == "" { b_prof } else { u.profession },
              department: next_depts,
              department_name: next_dept_name,
            }
          }
          None => u
        }
      })
      let merged_depts : Array[@plugin_kit.DepartmentInfo] = []
      for _, d in dept_by_id {
        merged_depts.push(d)
      }
      (merged_depts, final_users)
    }
  }

  fill_missing_dept_levels(dept_by_id)

  let now = @plugin_kit.now_iso()
  let today = today_iso_date()
  let mut created : Int32 = 0
  let mut updated : Int32 = 0
  let mut skipped : Int32 = 0
  let synced_primary_dept : Map[Int32, Int32] = Map([])

  // Pass 1: Upsert employee records and resolve primary departments
  for u in users {
    if u.userid <= 0 || u.bot {
      skipped += 1
      continue
    }
    let nick = {
      let s = u.nickname.trim().to_owned()
      if s == "" { "成员#\{u.userid}" } else { s }
    }
    let avatar = normalize_avatar(
      u.userimg,
      dootask_server=self.config.dootask_server,
    )
    let prof = clean_profession(u.profession)
    let (primary_dept_id, resolved_dept_name) = resolve_primary_department(
      u.userid,
      u.department,
      u.department_name,
      dept_by_id,
    )
    if primary_dept_id > 0 {
      synced_primary_dept[u.userid] = primary_dept_id
    }
    self.user_cache[u.userid] = {
      userid: u.userid,
      nickname: nick,
      email: u.email,
      avatar,
    }

    let existing_opt = match self.store.get_employee_by_userid(u.userid) {
      Some(e) => Some(e)
      None => self.store.get_employee_by_email_unlinked(u.email)
    }

    match existing_opt {
      Some(existing) => {
        let next_dept_id = if primary_dept_id > 0 {
          primary_dept_id
        } else {
          existing.department_id
        }
        let next_dept_name = if resolved_dept_name != "" {
          resolved_dept_name
        } else if is_placeholder_department(existing.department_name) {
          if existing.department_id > 0 &&
            dept_by_id.get(existing.department_id) is Some(dinfo) &&
            !is_placeholder_department(dinfo.name) {
            dinfo.name
          } else {
            "未分配部门"
          }
        } else {
          existing.department_name
        }
        let existing_pos = clean_profession(existing.position)
        let next_pos = if existing_pos == "" && prof != "" {
          prof
        } else {
          existing_pos
        }
        let next : EmployeeRecord = {
          ..existing,
          userid: u.userid,
          name: nick,
          avatar: if avatar != "" { avatar } else { existing.avatar },
          email: if u.email != "" { u.email } else { existing.email },
          department_id: next_dept_id,
          department_name: next_dept_name,
          position: next_pos,
          updated_at: now,
        }
        self.store.update_employee(next)
        updated += 1
      }
      None => {
        let emp_no = self.store.next_employee_no()
        let id = "emp_" + @plugin_kit.random_hex(6)
        let rec : EmployeeRecord = {
          id,
          userid: u.userid,
          employee_no: emp_no,
          name: nick,
          english_name: "",
          avatar,
          gender: "unknown",
          phone: "",
          email: u.email,
          department_id: primary_dept_id,
          department_name: if resolved_dept_name != "" {
            resolved_dept_name
          } else {
            "未分配部门"
          },
          position: prof,
          job_level: "",
          manager_id: "",
          manager_userid: 0,
          manager_name: "",
          employment_type: "full_time",
          status: "active",
          hire_date: today,
          probation_end_date: "",
          regular_date: "",
          resign_date: "",
          contract_start_date: today,
          contract_end_date: add_days_ymd(today, 1095),
          contract_type: "fixed_term",
          contract_count: 1,
          birthday: "",
          education: "",
          school: "",
          major: "",
          id_card_type: "id_card",
          id_card_no: "",
          emergency_contact_name: "",
          emergency_contact_relation: "",
          emergency_contact_phone: "",
          work_location: "",
          monthly_salary: 0.0,
          custom_fields_json: "{}",
          notes: "由组织架构自动同步导入",
          created_by: operator.userid,
          created_at: now,
          updated_at: now,
        }
        self.store.insert_employee(rec)
        created += 1
      }
    }
  }

  // Pass 2: Backfill / sync reporting relationships from department owners
  let all_emps = self.store.list_employees()
  let emp_by_userid : Map[Int32, EmployeeRecord] = Map([])
  for e in all_emps {
    if e.userid > 0 {
      emp_by_userid[e.userid] = e
    }
  }
  for uid, primary_dept_id in synced_primary_dept {
    let mgr_uid = resolve_department_manager_userid(
      uid,
      primary_dept_id,
      dept_by_id,
    )
    if mgr_uid <= 0 {
      continue
    }
    if emp_by_userid.get(uid) is Some(emp) &&
      emp_by_userid.get(mgr_uid) is Some(mgr) &&
      mgr.id != emp.id {
      let should_sync_mgr = emp.manager_id == "" ||
        emp.manager_userid == 0 ||
        emp.notes == "由组织架构自动同步导入"
      if should_sync_mgr &&
        (emp.manager_id != mgr.id ||
        emp.manager_userid != mgr.userid ||
        emp.manager_name != mgr.name) {
        self.store.update_employee({
          ..emp,
          manager_id: mgr.id,
          manager_userid: mgr.userid,
          manager_name: mgr.name,
          updated_at: now,
        })
      }
    }
  }

  {
    departments: depts.length(),
    fetched_users: users.length(),
    created,
    updated,
    skipped,
  }
}

///|
/// Match contract expiry alert tier based on configured threshold days (e.g., [60, 30, 15]).
fn match_contract_threshold(days_left : Int32, thresholds : Array[Int32]) -> Int32? {
  if days_left < 0 {
    return Some(-1)
  }
  let mut best : Int32? = None
  for th in thresholds {
    if th > 0 && days_left <= th {
      match best {
        None => best = Some(th)
        Some(prev) => if th < prev { best = Some(th) }
      }
    }
  }
  best
}

///|
/// Background & manual scan for:
/// 1. Labor contract expiry warnings (60/30/15 days & expired) -> HR / recipients
/// 2. Today's employee birthdays -> configured group chat
/// 3. Today's employee work anniversaries -> configured group chat
pub async fn AppState::run_alert_scan(
  self : AppState,
  today~ : String = "",
  operator_token~ : String? = None,
) -> AlertScanResult {
  let t = if today == "" { today_iso_date() } else { today }
  let now = @plugin_kit.now_iso()
  let cfg = self.store.get_celebration_config() catch {
    _ =>
      return {
        scanned_employees: 0,
        contract_alerts: 0,
        probation_alerts: 0,
        credential_alerts: 0,
        birthday_greetings: 0,
        anniversary_greetings: 0,
      }
  }
  let employees = self.store.list_employees() catch {
    _ =>
      return {
        scanned_employees: 0,
        contract_alerts: 0,
        probation_alerts: 0,
        credential_alerts: 0,
        birthday_greetings: 0,
        anniversary_greetings: 0,
      }
  }

  let recipients : Array[Int32] = []
  for uid in cfg.contract_alert_recipients {
    if uid > 0 && !recipients.contains(uid) {
      recipients.push(uid)
    }
  }
  if recipients.is_empty() {
    for uid in self.config.admin_user_ids {
      if uid > 0 && !recipients.contains(uid) {
        recipients.push(uid)
      }
    }
    let known = self.store.get_known_admin_ids() catch { _ => [] }
    for uid in known {
      if uid > 0 && !recipients.contains(uid) {
        recipients.push(uid)
      }
    }
  }

  let mut scanned : Int32 = 0
  let mut contract_alerts : Int32 = 0
  let mut probation_alerts : Int32 = 0
  let mut credential_alerts : Int32 = 0
  let mut birthday_greetings : Int32 = 0
  let mut anniversary_greetings : Int32 = 0

  let emp_by_id : Map[String, EmployeeRecord] = Map([])
  for e in employees {
    emp_by_id[e.id] = e
  }

  for emp in employees {
    if emp.status == "resigned" {
      continue
    }
    scanned += 1

    // 1. Contract expiry alert
    if cfg.contract_alert_enabled {
      let (days_opt, _) = calc_contract_alert(
        emp.contract_end_date,
        emp.contract_type,
        emp.status,
        t,
      )
      if days_opt is Some(days_left) {
        if match_contract_threshold(days_left, cfg.contract_alert_days)
          is Some(tier_th) {
          let dedup_key = "contract:\{emp.id}:\{emp.contract_end_date}:\{tier_th}"
          let already = self.store.has_reminder_dedup(dedup_key) catch {
            _ => true
          }
          if !already {
            let desc = if days_left < 0 {
              "已超期 \{-days_left} 天（原到期日 \{emp.contract_end_date}）"
            } else if days_left == 0 {
              "今日到期（\{emp.contract_end_date}）"
            } else {
              "剩余 \{days_left} 天到期（\{emp.contract_end_date}）"
            }
            let md = [
              "**【劳动合同到期预警】\{emp.name}（\{emp.employee_no}）**",
              "- **部门岗位**：\{emp.department_name} · \{emp.position}",
              "- **合同状态**：\{desc}",
              "",
              build_open_roster_card(
                Some(emp.id),
                "查看档案并办理续签",
                app_id=self.config.app_id,
              ),
            ].join("\n")
            let mut any_sent = false
            for uid in recipients {
              if self.notify_user(uid, md, operator_token~) {
                any_sent = true
              }
            }
            let log : ReminderLog = {
              id: "log_" + @plugin_kit.random_hex(6),
              dedup_key,
              kind: "contract_expiry",
              employee_id: emp.id,
              employee_name: emp.name,
              target_type: "user",
              target_id: if recipients.is_empty() { 0 } else { recipients[0] },
              target_name: if recipients.is_empty() {
                "HR 管理员"
              } else {
                "共 \{recipients.length()} 位负责人"
              },
              message: "【劳动合同到期预警】\{emp.name}（\{emp.department_name}）\{desc}",
              status: if any_sent || recipients.is_empty() {
                "sent"
              } else {
                "failed"
              },
              sent_at: now,
            }
            self.store.insert_reminder_log(log) catch { _ => () }
            contract_alerts += 1
          }
        }
      }
    }

    // 1b. Probation regularization alert (overdue or <= 15 days)
    if cfg.contract_alert_enabled && emp.status == "probation" {
      let (p_days_opt, p_tier) = calc_probation_alert(
        emp.probation_end_date,
        emp.regular_date,
        emp.status,
        t,
      )
      if p_days_opt is Some(p_days) &&
        (p_tier == "overdue" || p_tier == "urgent_7" || p_tier == "soon_15") {
        let eff_end = if emp.probation_end_date != "" {
          emp.probation_end_date
        } else {
          emp.regular_date
        }
        let dedup_key = "probation:\{emp.id}:\{eff_end}:\{p_tier}"
        let already = self.store.has_reminder_dedup(dedup_key) catch {
          _ => true
        }
        if !already {
          let desc = if p_days < 0 {
            "试用期已超期 \{-p_days} 天（原定 \{eff_end}）"
          } else if p_days == 0 {
            "试用期今日到期（\{eff_end}）"
          } else {
            "距试用期转正还剩 \{p_days} 天（\{eff_end}）"
          }
          let md = [
            "**【试用期转正预警】\{emp.name}（\{emp.employee_no}）**",
            "- **部门岗位**：\{emp.department_name} · \{emp.position}",
            "- **转正提醒**：\{desc}",
            "",
            build_open_roster_card(
              Some(emp.id),
              "查看档案并办理转正",
              app_id=self.config.app_id,
            ),
          ].join("\n")
          let mut any_sent = false
          for uid in recipients {
            if self.notify_user(uid, md, operator_token~) {
              any_sent = true
            }
          }
          let log : ReminderLog = {
            id: "log_" + @plugin_kit.random_hex(6),
            dedup_key,
            kind: "probation_alert",
            employee_id: emp.id,
            employee_name: emp.name,
            target_type: "user",
            target_id: if recipients.is_empty() { 0 } else { recipients[0] },
            target_name: if recipients.is_empty() {
              "HR 管理员"
            } else {
              "共 \{recipients.length()} 位负责人"
            },
            message: "【试用期转正预警】\{emp.name}（\{emp.department_name}）\{desc}",
            status: if any_sent || recipients.is_empty() {
              "sent"
            } else {
              "failed"
            },
            sent_at: now,
          }
          self.store.insert_reminder_log(log) catch { _ => () }
          probation_alerts += 1
        }
      }
    }

    // 2. Birthday greeting (when birthday is today: days_left == 0)
    if cfg.birthday_enabled && cfg.group_dialog_id > 0 {
      if days_until_month_day(emp.birthday, t) is Some(0) {
        let dedup_key = "birthday:\{emp.id}:\{t}"
        let already = self.store.has_reminder_dedup(dedup_key) catch {
          _ => true
        }
        if !already {
          let msg = render_celebration_message(
            cfg.birthday_template,
            emp,
            company_name=cfg.company_name,
          )
          let sent = self.notify_group(
            cfg.group_dialog_id,
            msg,
            operator_token~,
          )
          let log : ReminderLog = {
            id: "log_" + @plugin_kit.random_hex(6),
            dedup_key,
            kind: "birthday",
            employee_id: emp.id,
            employee_name: emp.name,
            target_type: "group",
            target_id: cfg.group_dialog_id,
            target_name: if cfg.group_name == "" {
              "群聊#\{cfg.group_dialog_id}"
            } else {
              cfg.group_name
            },
            message: msg,
            status: if sent { "sent" } else { "failed" },
            sent_at: now,
          }
          self.store.insert_reminder_log(log) catch { _ => () }
          birthday_greetings += 1
        }
      }
    }

    // 3. Work anniversary greeting (when anniversary is today: days_left == 0)
    if cfg.anniversary_enabled && cfg.group_dialog_id > 0 {
      let (anniv_days, anniv_years) = calc_next_anniversary(
        emp.hire_date,
        emp.status,
        t,
      )
      if anniv_days is Some(0) && anniv_years > 0 {
        let dedup_key = "anniversary:\{emp.id}:\{t}"
        let already = self.store.has_reminder_dedup(dedup_key) catch {
          _ => true
        }
        if !already {
          let msg = render_celebration_message(
            cfg.anniversary_template,
            emp,
            years=anniv_years,
            company_name=cfg.company_name,
          )
          let sent = self.notify_group(
            cfg.group_dialog_id,
            msg,
            operator_token~,
          )
          let log : ReminderLog = {
            id: "log_" + @plugin_kit.random_hex(6),
            dedup_key,
            kind: "anniversary",
            employee_id: emp.id,
            employee_name: emp.name,
            target_type: "group",
            target_id: cfg.group_dialog_id,
            target_name: if cfg.group_name == "" {
              "群聊#\{cfg.group_dialog_id}"
            } else {
              cfg.group_name
            },
            message: msg,
            status: if sent { "sent" } else { "failed" },
            sent_at: now,
          }
          self.store.insert_reminder_log(log) catch { _ => () }
          anniversary_greetings += 1
        }
      }
    }
  }

  // 4. Credential / Qualification expiry alerts (expired or <= 30 days)
  if cfg.contract_alert_enabled {
    let creds = self.store.list_credentials() catch { _ => [] }
    for cred in creds {
      match emp_by_id.get(cred.employee_id) {
        Some(emp) if emp.status != "resigned" => {
          let (c_days_opt, c_tier) = calc_credential_alert(cred.expiry_date, t)
          if c_days_opt is Some(c_days) &&
            (c_tier == "expired" || c_tier == "urgent_15" || c_tier == "soon_30") {
            let dedup_key = "credential:\{cred.id}:\{cred.expiry_date}:\{c_tier}"
            let already = self.store.has_reminder_dedup(dedup_key) catch {
              _ => true
            }
            if !already {
              let desc = if c_days < 0 {
                "已逾期 \{-c_days} 天（到期日 \{cred.expiry_date}）"
              } else if c_days == 0 {
                "今日到期（\{cred.expiry_date}）"
              } else {
                "剩余 \{c_days} 天到期（\{cred.expiry_date}）"
              }
              let md = [
                "**【证件资质到期预警】\{emp.name} · \{cred.credential_name}**",
                "- **部门岗位**：\{emp.department_name} · \{emp.position}",
                "- **证件状态**：\{desc}",
                "",
                build_open_roster_card(
                  Some(emp.id),
                  "查看员工证件档案",
                  app_id=self.config.app_id,
                ),
              ].join("\n")
              let mut any_sent = false
              for uid in recipients {
                if self.notify_user(uid, md, operator_token~) {
                  any_sent = true
                }
              }
              let log : ReminderLog = {
                id: "log_" + @plugin_kit.random_hex(6),
                dedup_key,
                kind: "credential_expiry",
                employee_id: emp.id,
                employee_name: emp.name,
                target_type: "user",
                target_id: if recipients.is_empty() { 0 } else { recipients[0] },
                target_name: if recipients.is_empty() {
                  "HR 管理员"
                } else {
                  "共 \{recipients.length()} 位负责人"
                },
                message: "【证件到期预警】\{emp.name} 的「\{cred.credential_name}」\{desc}",
                status: if any_sent || recipients.is_empty() {
                  "sent"
                } else {
                  "failed"
                },
                sent_at: now,
              }
              self.store.insert_reminder_log(log) catch { _ => () }
              credential_alerts += 1
            }
          }
        }
        _ => ()
      }
    }
  }

  self.refresh_admin_badges(today=t)

  {
    scanned_employees: scanned,
    contract_alerts,
    probation_alerts,
    credential_alerts,
    birthday_greetings,
    anniversary_greetings,
  }
}
