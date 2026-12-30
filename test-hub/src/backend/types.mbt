///|
pub const APP_VERSION : String = "0.1.2"

///|
pub const DEMO_PROJECT_ID : Int32 = 90001

///|
pub const DEMO_PROJECT_NAME : String = "企业协作平台 v2.5（演示项目）"

///|
pub const DEFAULT_BOT_NAME : String = "发版质检助手"

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  version : String
  admin_user_ids : Array[Int32]
  skip_seed : Bool
  dev_bypass_auth : Bool
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String
  avatar : String
}

///|
pub fn UserLite::to_json(self : UserLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BotConfig {
  userid : Int32?
  token : String?
  name : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DooTaskProjectLite {
  id : Int32
  name : String
  desc : String
  is_demo : Bool
}

///|
pub fn DooTaskProjectLite::to_json(self : DooTaskProjectLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  if self.desc != "" {
    obj["desc"] = Json::string(self.desc)
  }
  if self.is_demo {
    obj["isDemo"] = Json::boolean(true)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DooTaskTaskLite {
  id : Int32
  project_id : Int32
  name : String
  complete_at : String?
  completed : Bool
}

///|
pub fn DooTaskTaskLite::to_json(self : DooTaskTaskLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["name"] = Json::string(self.name)
  obj["completeAt"] = match self.complete_at {
    Some(s) if s != "" => Json::string(s)
    _ => Json::null()
  }
  obj["completed"] = Json::boolean(self.completed)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DooTaskDialogLite {
  id : Int32
  name : String
  avatar : String
  people : Int32?
}

///|
pub fn DooTaskDialogLite::to_json(self : DooTaskDialogLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["type"] = Json::string("group")
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  if self.people is Some(p) {
    obj["people"] = Json::number(p.to_double())
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TestStep {
  id : String
  action : String
  expected : String
}

///|
pub fn TestStep::to_json(self : TestStep) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["action"] = Json::string(self.action)
  obj["expected"] = Json::string(self.expected)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct StepResult {
  step_id : String
  status : String
  actual : String
}

///|
pub fn StepResult::to_json(self : StepResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["stepId"] = Json::string(self.step_id)
  obj["status"] = Json::string(self.status)
  obj["actual"] = Json::string(self.actual)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct LinkedBug {
  task_id : Int32
  title : String
  completed : Bool
  project_id : Int32?
  linked_at : String
  synced_at : String?
}

///|
pub fn LinkedBug::to_json(self : LinkedBug) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["title"] = Json::string(self.title)
  obj["completed"] = Json::boolean(self.completed)
  obj["projectId"] = match self.project_id {
    Some(pid) if pid > 0 => Json::number(pid.to_double())
    _ => Json::null()
  }
  obj["linkedAt"] = Json::string(self.linked_at)
  obj["syncedAt"] = match self.synced_at {
    Some(s) if s != "" => Json::string(s)
    _ => Json::null()
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TestModule {
  id : String
  project_id : Int32
  parent_id : String?
  name : String
  sort_order : Int32
  case_count : Int32
  created_at : String
  updated_at : String
}

///|
pub fn TestModule::to_json(self : TestModule) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["parentId"] = match self.parent_id {
    Some(pid) if pid != "" => Json::string(pid)
    _ => Json::null()
  }
  obj["name"] = Json::string(self.name)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["caseCount"] = Json::number(self.case_count.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TestCase {
  id : String
  project_id : Int32
  case_code : String
  title : String
  module_id : String?
  module_name : String
  module_path : String
  priority : String
  case_type : String
  preconditions : String
  steps : Array[TestStep]
  owner_id : Int32
  owner_name : String
  owner_avatar : String
  tags : Array[String]
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn TestCase::to_json(self : TestCase) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["caseCode"] = Json::string(self.case_code)
  obj["title"] = Json::string(self.title)
  obj["moduleId"] = match self.module_id {
    Some(mid) if mid != "" => Json::string(mid)
    _ => Json::null()
  }
  obj["moduleName"] = Json::string(self.module_name)
  obj["modulePath"] = Json::string(self.module_path)
  obj["priority"] = Json::string(self.priority)
  obj["caseType"] = Json::string(self.case_type)
  obj["preconditions"] = Json::string(self.preconditions)
  obj["steps"] = Json::array(self.steps.map(s => s.to_json()))
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["ownerAvatar"] = Json::string(self.owner_avatar)
  obj["tags"] = Json::array(self.tags.map(Json::string))
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PlanStats {
  total : Int32
  untested : Int32
  passed : Int32
  failed : Int32
  blocked : Int32
  skipped : Int32
  executed : Int32
  pass_rate : Double
  execution_rate : Double
  linked_bug_count : Int32
  unresolved_bug_count : Int32
  p0_failed_count : Int32
  p0_blocked_count : Int32
  verdict : String // "pass" | "risk" | "block"
  release_gate : String // "ready" | "blocked"
  verdict_reason : String
}

///|
pub fn PlanStats::to_json(self : PlanStats) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["total"] = Json::number(self.total.to_double())
  obj["untested"] = Json::number(self.untested.to_double())
  obj["passed"] = Json::number(self.passed.to_double())
  obj["failed"] = Json::number(self.failed.to_double())
  obj["blocked"] = Json::number(self.blocked.to_double())
  obj["skipped"] = Json::number(self.skipped.to_double())
  obj["executed"] = Json::number(self.executed.to_double())
  obj["passRate"] = Json::number(self.pass_rate)
  obj["executionRate"] = Json::number(self.execution_rate)
  obj["linkedBugCount"] = Json::number(self.linked_bug_count.to_double())
  obj["unresolvedBugCount"] = Json::number(
    self.unresolved_bug_count.to_double(),
  )
  obj["p0FailedCount"] = Json::number(self.p0_failed_count.to_double())
  obj["p0BlockedCount"] = Json::number(self.p0_blocked_count.to_double())
  obj["verdict"] = Json::string(self.verdict)
  obj["releaseGate"] = Json::string(self.release_gate)
  obj["verdictReason"] = Json::string(self.verdict_reason)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TestPlanItem {
  id : String
  plan_id : String
  source_case_id : String?
  case_code : String
  title : String
  module_name : String
  module_path : String
  priority : String
  case_type : String
  preconditions : String
  steps : Array[TestStep]
  tags : Array[String]
  status : String
  actual_result : String
  step_results : Array[StepResult]
  linked_bugs : Array[LinkedBug]
  executed_by : Int32?
  executed_by_name : String
  executed_at : String?
  sort_order : Int32
  updated_at : String
}

///|
pub fn TestPlanItem::to_json(self : TestPlanItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["planId"] = Json::string(self.plan_id)
  obj["sourceCaseId"] = match self.source_case_id {
    Some(s) if s != "" => Json::string(s)
    _ => Json::null()
  }
  obj["caseCode"] = Json::string(self.case_code)
  obj["title"] = Json::string(self.title)
  obj["moduleName"] = Json::string(self.module_name)
  obj["modulePath"] = Json::string(self.module_path)
  obj["priority"] = Json::string(self.priority)
  obj["caseType"] = Json::string(self.case_type)
  obj["preconditions"] = Json::string(self.preconditions)
  obj["steps"] = Json::array(self.steps.map(s => s.to_json()))
  obj["tags"] = Json::array(self.tags.map(Json::string))
  obj["status"] = Json::string(self.status)
  obj["actualResult"] = Json::string(self.actual_result)
  obj["stepResults"] = Json::array(self.step_results.map(r => r.to_json()))
  obj["linkedBugs"] = Json::array(self.linked_bugs.map(b => b.to_json()))
  obj["executedBy"] = match self.executed_by {
    Some(uid) if uid > 0 => Json::number(uid.to_double())
    _ => Json::null()
  }
  obj["executedByName"] = Json::string(self.executed_by_name)
  obj["executedAt"] = match self.executed_at {
    Some(s) if s != "" => Json::string(s)
    _ => Json::null()
  }
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TestPlan {
  id : String
  project_id : Int32
  project_name : String
  title : String
  version : String
  description : String
  status : String
  owner_id : Int32
  owner_name : String
  owner_avatar : String
  due_date : String?
  public_token : String?
  created_by : Int32
  created_at : String
  updated_at : String
  stats : PlanStats
  items : Array[TestPlanItem]?
}

///|
pub fn TestPlan::to_json(self : TestPlan) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["title"] = Json::string(self.title)
  obj["version"] = Json::string(self.version)
  obj["description"] = Json::string(self.description)
  obj["status"] = Json::string(self.status)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["ownerAvatar"] = Json::string(self.owner_avatar)
  obj["dueDate"] = match self.due_date {
    Some(s) if s != "" => Json::string(s)
    _ => Json::null()
  }
  obj["publicToken"] = match self.public_token {
    Some(s) if s != "" => Json::string(s)
    _ => Json::null()
  }
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["stats"] = self.stats.to_json()
  if self.items is Some(list) {
    obj["items"] = Json::array(list.map(i => i.to_json()))
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ModuleHealthItem {
  module_path : String
  total : Int32
  passed : Int32
  failed : Int32
  blocked : Int32
  skipped : Int32
  untested : Int32
  pass_rate : Double
  bug_count : Int32
}

///|
pub fn ModuleHealthItem::to_json(self : ModuleHealthItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["modulePath"] = Json::string(self.module_path)
  obj["total"] = Json::number(self.total.to_double())
  obj["passed"] = Json::number(self.passed.to_double())
  obj["failed"] = Json::number(self.failed.to_double())
  obj["blocked"] = Json::number(self.blocked.to_double())
  obj["skipped"] = Json::number(self.skipped.to_double())
  obj["untested"] = Json::number(self.untested.to_double())
  obj["passRate"] = Json::number(self.pass_rate)
  obj["bugCount"] = Json::number(self.bug_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BlockerIssueItem {
  plan_id : String
  plan_title : String
  version : String
  item_id : String
  case_code : String
  title : String
  module_path : String
  priority : String
  status : String
  actual_result : String
  linked_bugs : Array[LinkedBug]
}

///|
pub fn BlockerIssueItem::to_json(self : BlockerIssueItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["planId"] = Json::string(self.plan_id)
  obj["planTitle"] = Json::string(self.plan_title)
  obj["version"] = Json::string(self.version)
  obj["itemId"] = Json::string(self.item_id)
  obj["caseCode"] = Json::string(self.case_code)
  obj["title"] = Json::string(self.title)
  obj["modulePath"] = Json::string(self.module_path)
  obj["priority"] = Json::string(self.priority)
  obj["status"] = Json::string(self.status)
  obj["actualResult"] = Json::string(self.actual_result)
  obj["linkedBugs"] = Json::array(self.linked_bugs.map(b => b.to_json()))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PublicQualityReport {
  title : String
  version : String
  project_name : String
  status : String
  due_date : String?
  updated_at : String
  stats : PlanStats
  module_health : Array[ModuleHealthItem]
}

///|
pub fn PublicQualityReport::to_json(self : PublicQualityReport) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["title"] = Json::string(self.title)
  obj["version"] = Json::string(self.version)
  obj["projectName"] = Json::string(self.project_name)
  obj["status"] = Json::string(self.status)
  obj["dueDate"] = match self.due_date {
    Some(s) if s != "" => Json::string(s)
    _ => Json::null()
  }
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["stats"] = self.stats.to_json()
  obj["moduleHealth"] = Json::array(self.module_health.map(m => m.to_json()))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ImportCaseRow {
  module_path : String
  title : String
  priority : String
  case_type : String
  preconditions : String
  steps : Array[TestStep]
  tags : Array[String]
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ParsedImportRow {
  row_number : Int32
  module_path : String
  title : String
  priority : String
  case_type : String
  preconditions : String
  steps : Array[TestStep]
  tags : Array[String]
  valid : Bool
  errors : Array[String]
}

///|
pub fn ParsedImportRow::to_json(self : ParsedImportRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["rowNumber"] = Json::number(self.row_number.to_double())
  obj["modulePath"] = Json::string(self.module_path)
  obj["title"] = Json::string(self.title)
  obj["priority"] = Json::string(self.priority)
  obj["caseType"] = Json::string(self.case_type)
  obj["preconditions"] = Json::string(self.preconditions)
  obj["steps"] = Json::array(self.steps.map(s => s.to_json()))
  obj["tags"] = Json::array(self.tags.map(Json::string))
  obj["valid"] = Json::boolean(self.valid)
  obj["errors"] = Json::array(self.errors.map(Json::string))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ImportPreviewResult {
  filename : String
  total_rows : Int32
  valid_rows : Int32
  invalid_rows : Int32
  rows : Array[ParsedImportRow]
}

///|
pub fn ImportPreviewResult::to_json(self : ImportPreviewResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["filename"] = Json::string(self.filename)
  obj["totalRows"] = Json::number(self.total_rows.to_double())
  obj["validRows"] = Json::number(self.valid_rows.to_double())
  obj["invalidRows"] = Json::number(self.invalid_rows.to_double())
  obj["rows"] = Json::array(self.rows.map(r => r.to_json()))
  Json::object(obj)
}

///|
// ---- JSON extraction helpers ----

pub fn json_str(
  m : Map[String, Json],
  key : String,
  default_val : String,
) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => default_val
  }
}

///|
pub fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s)
    _ => None
  }
}

///|
pub fn json_int(
  m : Map[String, Json],
  key : String,
  default_val : Int32,
) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch {
        _ => default_val
      }
    _ => default_val
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let trimmed = s.trim().to_owned()
      if trimmed == "" {
        None
      } else {
        let parsed = @string.parse_int(trimmed) catch { _ => return None }
        Some(parsed)
      }
    }
    _ => None
  }
}

///|
pub fn json_bool(
  m : Map[String, Json],
  key : String,
  default_val : Bool,
) -> Bool {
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
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for item in items {
        if item is String(s) {
          out.push(s)
        }
      }
    _ => ()
  }
  out
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(items)) =>
      for item in items {
        match item {
          Number(n, ..) => out.push(n.to_int())
          String(s) => {
            let parsed = @string.parse_int(s.trim().to_owned()) catch {
              _ => continue
            }
            out.push(parsed)
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_steps_from_json(j : Json) -> Array[TestStep] {
  let out : Array[TestStep] = []
  match j {
    Array(items) => {
      let mut idx : Int32 = 1
      for item in items {
        match item {
          Object(m) => {
            let raw_id = json_str(m, "id", "").trim().to_owned()
            let action = json_str(m, "action", "").trim().to_owned()
            let expected = json_str(m, "expected", "").trim().to_owned()
            if action != "" || expected != "" {
              out.push({
                id: if raw_id == "" { "s\{idx}" } else { raw_id },
                action,
                expected,
              })
              idx += 1
            }
          }
          _ => ()
        }
      }
    }
    _ => ()
  }
  out
}

///|
pub fn parse_steps_str(raw : String) -> Array[TestStep] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_steps_from_json(parsed)
}

///|
pub fn parse_step_results_from_json(j : Json) -> Array[StepResult] {
  let out : Array[StepResult] = []
  match j {
    Array(items) =>
      for item in items {
        match item {
          Object(m) => {
            let step_id = json_str(m, "stepId", "").trim().to_owned()
            if step_id == "" {
              continue
            }
            let status = normalize_exec_status(
              json_str(m, "status", "untested"),
            )
            let actual = json_str(m, "actual", "")
            out.push({ step_id, status, actual })
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_step_results_str(raw : String) -> Array[StepResult] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_step_results_from_json(parsed)
}

///|
pub fn parse_linked_bugs_from_json(
  j : Json,
  now_iso~ : String = "",
) -> Array[LinkedBug] {
  let out : Array[LinkedBug] = []
  let seen : Map[Int32, Bool] = Map([])
  match j {
    Array(items) =>
      for item in items {
        match item {
          Object(m) => {
            let task_id = json_int(m, "taskId", 0)
            if task_id <= 0 || seen.contains(task_id) {
              continue
            }
            seen[task_id] = true
            let raw_title = json_str(m, "title", "").trim().to_owned()
            let title = if raw_title == "" {
              "任务 #\{task_id}"
            } else if raw_title.length() > 200 {
              raw_title[:200].to_owned()
            } else {
              raw_title
            }
            let pid = json_opt_int(m, "projectId")
            let raw_linked = json_str(m, "linkedAt", "").trim().to_owned()
            let linked_at = if raw_linked == "" { now_iso } else { raw_linked }
            let synced_at = match json_opt_str(m, "syncedAt") {
              Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
              _ => if now_iso != "" { Some(now_iso) } else { None }
            }
            out.push({
              task_id,
              title,
              completed: json_bool(m, "completed", false),
              project_id: pid,
              linked_at,
              synced_at,
            })
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_linked_bugs_str(raw : String) -> Array[LinkedBug] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_linked_bugs_from_json(parsed)
}

///|
pub fn parse_string_array_str(raw : String) -> Array[String] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  let out : Array[String] = []
  if parsed is Array(items) {
    for item in items {
      if item is String(s) && s != "" {
        out.push(s)
      }
    }
  }
  out
}
