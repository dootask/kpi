///|
/// Flattened DooTask organization department entry returned by `get_departments`.
#derive(Eq, @debug.Debug)
pub(all) struct DepartmentInfo {
  id : Int32
  name : String
  parent_id : Int32
  owner_userid : Int32
  level : Int32
  member_count : Int32
  total_count : Int32
}

///|
pub fn DepartmentInfo::to_json(self : DepartmentInfo) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parent_id"] = Json::number(self.parent_id.to_double())
  obj["owner_userid"] = Json::number(self.owner_userid.to_double())
  obj["level"] = Json::number(self.level.to_double())
  obj["member_count"] = Json::number(self.member_count.to_double())
  obj["total_count"] = Json::number(self.total_count.to_double())
  Json::object(obj)
}

///|
/// User item returned by `search_users` (`/api/users/search`).
#derive(Eq, @debug.Debug)
pub(all) struct UserSearchItem {
  userid : Int32
  nickname : String
  email : String
  userimg : String
  profession : String
  department : Array[Int32]
  department_name : String
  bot : Bool
}

///|
pub fn UserSearchItem::to_json(self : UserSearchItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["userimg"] = Json::string(self.userimg)
  obj["profession"] = Json::string(self.profession)
  obj["department"] = Json::array(
    self.department.map(id => Json::number(id.to_double())),
  )
  obj["department_name"] = Json::string(self.department_name)
  obj["bot"] = Json::boolean(self.bot)
  Json::object(obj)
}

///|
/// Result returned by `create_task` (`POST /api/project/task/add`).
#derive(Eq, @debug.Debug)
pub(all) struct CreatedTask {
  id : Int32
  name : String
  project_id : Int32
  raw : Json
}

///|
pub fn CreatedTask::to_json(self : CreatedTask) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["project_id"] = Json::number(self.project_id.to_double())
  Json::object(obj)
}

///|
fn json_int_or(m : Map[String, Json], key : String, default_val : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch {
      _ => default_val
    }
    _ => default_val
  }
}

///|
fn json_str_or(m : Map[String, Json], key : String, default_val : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => default_val
  }
}

///|
fn json_bool_or(m : Map[String, Json], key : String, default_val : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String("1")) | Some(String("true")) => true
    Some(String("0")) | Some(String("false")) => false
    _ => default_val
  }
}

///|
fn append_parsed_dept_ids(raw : String, out : Array[Int32]) -> Unit {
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
fn json_int_array_or(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(items)) =>
      for item in items {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          String(s) => append_parsed_dept_ids(s, out)
          Object(dm) => {
            let id = {
              let a = json_int_or(dm, "id", 0)
              if a > 0 { a } else { json_int_or(dm, "department_id", 0) }
            }
            if id > 0 && !out.contains(id) {
              out.push(id)
            }
          }
          _ => ()
        }
      }
    Some(String(s)) => append_parsed_dept_ids(s, out)
    Some(Number(n, ..)) => {
      let v = n.to_int()
      if v > 0 && !out.contains(v) {
        out.push(v)
      }
    }
    Some(Object(dm)) => {
      let id = {
        let a = json_int_or(dm, "id", 0)
        if a > 0 { a } else { json_int_or(dm, "department_id", 0) }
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
fn walk_departments(
  nodes : Array[Json],
  depth : Int32,
  out : Array[DepartmentInfo],
) -> Unit {
  for node in nodes {
    match node {
      Object(m) => {
        let id = {
          let a = json_int_or(m, "id", 0)
          if a > 0 { a } else { json_int_or(m, "department_id", 0) }
        }
        if id > 0 {
          let level = match m.get("level") {
            Some(Number(n, ..)) => n.to_int()
            _ => depth
          }
          let name = {
            let a = json_str_or(m, "name", "").trim().to_owned()
            if a != "" { a } else { json_str_or(m, "title", "").trim().to_owned() }
          }
          out.push({
            id,
            name,
            parent_id: json_int_or(m, "parent_id", 0),
            owner_userid: json_int_or(m, "owner_userid", 0),
            level,
            member_count: json_int_or(m, "member_count", 0),
            total_count: json_int_or(m, "total_count", 0),
          })
        }
        if m.get("children") is Some(Array(children)) && !children.is_empty() {
          walk_departments(children, depth + 1, out)
        }
        if m.get("sub") is Some(Array(sub_nodes)) && !sub_nodes.is_empty() {
          walk_departments(sub_nodes, depth + 1, out)
        }
      }
      _ => ()
    }
  }
}

///|
/// Fetch and flatten the organization's department tree (`GET /api/contacts/departments`).
pub async fn get_departments(
  client : @server.DooTaskClient,
) -> Array[DepartmentInfo] raise @server.ClientError {
  let raw = client.get("/api/contacts/departments")
  let roots : Array[Json] = match raw {
    Array(arr) => arr
    Object(m) =>
      match m.get("departments") {
        Some(Array(arr)) => arr
        _ =>
          match m.get("data") {
            Some(Array(arr)) => arr
            Some(Object(inner)) =>
              match inner.get("departments") {
                Some(Array(arr)) => arr
                _ => []
              }
            _ => []
          }
      }
    _ => []
  }
  let out : Array[DepartmentInfo] = []
  walk_departments(roots, 0, out)
  out
}

///|
/// Search DooTask users (`GET /api/users/search`) with optional keyword, department filter, and pagination.
pub async fn search_users(
  client : @server.DooTaskClient,
  keyword~ : String = "",
  departments~ : Array[Int32] = [],
  page~ : Int32 = 1,
  pagesize~ : Int32 = 50,
  include_bots~ : Bool = false,
  include_disabled~ : Bool = false,
) -> Array[UserSearchItem] raise @server.ClientError {
  let query : Map[String, String] = Map([])
  query["page"] = page.to_string()
  query["pagesize"] = pagesize.to_string()
  query["with_department"] = "1"
  if !include_bots {
    query["keys[bot]"] = "0"
  }
  if !include_disabled {
    query["keys[disable]"] = "0"
  }
  let kw = keyword.trim().to_owned()
  if kw != "" {
    query["keys[key]"] = kw
  }
  if !departments.is_empty() {
    let buf = StringBuilder()
    for i, did in departments {
      if i > 0 {
        buf.write_char(',')
      }
      buf.write_string(did.to_string())
    }
    query["keys[departments]"] = buf.to_string()
  }
  let raw = client.get("/api/users/search", query~)
  let items : Array[Json] = match raw {
    Array(arr) => arr
    Object(m) =>
      match m.get("data") {
        Some(Array(arr)) => arr
        _ =>
          match m.get("list") {
            Some(Array(arr)) => arr
            _ => []
          }
      }
    _ => []
  }
  let out : Array[UserSearchItem] = []
  for item in items {
    match item {
      Object(m) => {
        let uid = json_int_or(m, "userid", 0)
        if uid <= 0 {
          continue
        }
        let raw_name = json_str_or(m, "nickname", "").trim().to_owned()
        let dept_ids = json_int_array_or(m, "department")
        let mut dept_name = json_str_or(m, "department_name", "").trim().to_owned()
        let info_arr : Array[Json] = match m.get("department_info") {
          Some(Array(arr)) => arr
          _ =>
            match m.get("departments") {
              Some(Array(arr)) => arr
              _ => []
            }
        }
        for dnode in info_arr {
          if dnode is Object(dm) {
            let did = {
              let a = json_int_or(dm, "id", 0)
              if a > 0 { a } else { json_int_or(dm, "department_id", 0) }
            }
            if did > 0 && !dept_ids.contains(did) {
              dept_ids.push(did)
            }
            if dept_name == "" {
              let nm = json_str_or(dm, "name", "").trim().to_owned()
              if nm != "" {
                dept_name = nm
              }
            }
          }
        }
        let raw_prof = json_str_or(m, "profession", "").trim().to_owned()
        let profession = if raw_prof == "null" || raw_prof == "undefined" {
          ""
        } else {
          raw_prof
        }
        out.push({
          userid: uid,
          nickname: if raw_name == "" { "User#\{uid}" } else { raw_name },
          email: json_str_or(m, "email", ""),
          userimg: client.normalize_avatar(json_str_or(m, "userimg", "")),
          profession,
          department: dept_ids,
          department_name: dept_name,
          bot: json_bool_or(m, "bot", false),
        })
      }
      _ => ()
    }
  }
  out
}

///|
/// Create a task in a DooTask project (`POST /api/project/task/add`).
pub async fn create_task(
  client : @server.DooTaskClient,
  project_id : Int32,
  name : String,
  content~ : String = "",
  owner~ : Array[Int32] = [],
  column_id? : Int32,
  times? : (String, String),
) -> CreatedTask raise @server.ClientError {
  let body : Map[String, Json] = Map([])
  body["project_id"] = Json::number(project_id.to_double())
  body["name"] = Json::string(name)
  if content != "" {
    body["content"] = Json::string(content)
  }
  if !owner.is_empty() {
    body["owner"] = Json::array(
      owner.map(uid => Json::number(uid.to_double())),
    )
  }
  if column_id is Some(cid) {
    body["column_id"] = Json::number(cid.to_double())
  }
  if times is Some((start_at, end_at)) {
    body["times"] = Json::array([Json::string(start_at), Json::string(end_at)])
  }
  let raw = client.post("/api/project/task/add", body=Json::object(body))
  let (task_id, task_name, resp_project_id) = match raw {
    Object(m) => {
      let id = json_int_or(m, "id", 0)
      let tname = json_str_or(m, "name", name)
      let pid = json_int_or(m, "project_id", project_id)
      (id, tname, pid)
    }
    _ => (0, name, project_id)
  }
  if task_id <= 0 {
    raise @server.DecodeError("DooTask /api/project/task/add did not return a valid task id")
  }
  { id: task_id, name: task_name, project_id: resp_project_id, raw }
}

///|
fn escape_html_attr(s : String) -> String {
  let buf = StringBuilder()
  for ch in s {
    match ch {
      '&' => buf.write_string("&amp;")
      '"' => buf.write_string("&quot;")
      '\'' => buf.write_string("&#39;")
      '<' => buf.write_string("&lt;")
      '>' => buf.write_string("&gt;")
      _ => buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
/// Build a DooTask `.open-micro-app` Markdown blockquote deep link button.
pub fn build_open_micro_app_link(
  app_id : String,
  label : String,
  query~ : Map[String, String] = Map([]),
  app_key~ : String = "home",
) -> String {
  let q_obj : Map[String, Json] = Map([])
  for k, v in query {
    q_obj[k] = Json::string(v)
  }
  let raw_json = Json::object(q_obj).stringify()
  // Escape single quotes inside single-quoted HTML attribute
  let safe_json = raw_json.replace_all(old="'", new="&#39;")
  let safe_id = escape_html_attr(app_id)
  let safe_key = escape_html_attr(app_key)
  let safe_label = escape_html_attr(label)
  "> <div class=\"open-micro-app\" data-app-id=\"\{safe_id}\" data-app-key=\"\{safe_key}\" data-app-query='\{safe_json}'>\{safe_label}</div>"
}

///|
/// Send a DooTask bot notification containing a structured Markdown summary
/// and a clickable `.open-micro-app` deep link card (`POST /api/dialog/msg/sendbot`).
pub async fn send_bot_card_link(
  client : @server.DooTaskClient,
  dialog_id : Int32,
  title : String,
  lines : Array[String],
  app_id : String,
  link_label : String,
  query~ : Map[String, String] = Map([]),
  app_key~ : String = "home",
  bot_type~ : String = "system-msg",
  bot_name? : String,
  silence? : Bool,
) -> Json raise @server.ClientError {
  let buf = StringBuilder()
  buf.write_string("**")
  buf.write_string(title)
  buf.write_string("**")
  for line in lines {
    buf.write_char('\n')
    buf.write_string(line)
  }
  buf.write_string("\n\n")
  buf.write_string(build_open_micro_app_link(app_id, link_label, query~, app_key~))
  client.send_bot_message(
    dialog_id,
    buf.to_string(),
    bot_type~,
    bot_name?,
    silence?,
  )
}

///|
/// Execute an async background `task` periodically every `interval_ms` milliseconds.
/// Any error raised by `task` is caught and logged so it never crashes the server process.
/// Exits cleanly if the surrounding task group cancels this task or `max_iterations` is reached.
pub async fn run_periodic(
  interval_ms : Int32,
  task : async () -> Unit,
  label~ : String = "periodic",
  run_immediately~ : Bool = false,
  max_iterations? : Int32,
) -> Unit {
  let safe_interval = if interval_ms <= 0 { 1 } else { interval_ms }
  let mut count = 0
  while true {
    if max_iterations is Some(limit) && count >= limit {
      break
    }
    if @async.is_being_cancelled() {
      break
    }
    if count > 0 || !run_immediately {
      @async.sleep(safe_interval)
      if @async.is_being_cancelled() {
        break
      }
    }
    try {
      task()
    } catch {
      err => {
        if @async.is_being_cancelled() {
          break
        }
        println("[\{label}] periodic task error: \{@debug.to_string(err)}")
      }
    }
    count += 1
  }
}
