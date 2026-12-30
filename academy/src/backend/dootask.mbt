///|
/// DooTask host API integration: bot reminders, grading result notifications,
/// department & user lookup, and live menu badge synchronization.

///|
fn AppState::make_dootask_client(
  self : AppState,
  token : String,
) -> @server.DooTaskClient {
  @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
}

///|
pub async fn AppState::list_dootask_departments(
  self : AppState,
  token : String,
) -> Array[@plugin_kit.DepartmentInfo] {
  if token == "" {
    return []
  }
  let client = self.make_dootask_client(token)
  @plugin_kit.get_departments(client) catch { _ => [] }
}

///|
pub async fn AppState::search_dootask_users(
  self : AppState,
  token : String,
  keyword~ : String = "",
  departments~ : Array[Int32] = [],
) -> Array[@plugin_kit.UserSearchItem] {
  if token == "" {
    return []
  }
  let client = self.make_dootask_client(token)
  @plugin_kit.search_users(
    client,
    keyword~,
    departments~,
    page=1,
    pagesize=50,
    include_bots=false,
    include_disabled=false,
  ) catch {
    _ => []
  }
}

///|
/// Ensure a dedicated Academy notification bot exists (or fall back gracefully).
async fn AppState::ensure_bot(
  self : AppState,
  operator_token : String,
) -> BotConfig? {
  let cached_uid = self.store.get_meta("bot_userid") catch { _ => None }
  let cached_tok = self.store.get_meta("bot_token") catch { _ => None }
  if cached_uid is Some(u_str) && cached_tok is Some(tok) && tok != "" {
    let uid = @string.parse_int(u_str) catch { _ => 0 }
    if uid > 0 {
      return Some({ userid: Some(uid), token: Some(tok), name: DEFAULT_BOT_NAME })
    }
  }
  if operator_token == "" {
    return None
  }
  let client = self.make_dootask_client(operator_token)
  let raw = client.get("/api/users/bot/list") catch { _ => Json::null() }
  let items : Array[Json] = match raw {
    Array(arr) => arr
    Object(m) =>
      match m.get("data") {
        Some(Array(arr)) => arr
        _ => []
      }
    _ => []
  }
  for item in items {
    if item is Object(m) {
      let name = json_str(m, "nickname", json_str(m, "name", ""))
      let uid = json_int(m, "userid", json_int(m, "id", 0))
      let tok = json_str(m, "token", "")
      if uid > 0 && (name == DEFAULT_BOT_NAME || name.contains("培训")) {
        if tok != "" {
          self.store.set_meta("bot_userid", uid.to_string()) catch { _ => () }
          self.store.set_meta("bot_token", tok) catch { _ => () }
          return Some({ userid: Some(uid), token: Some(tok), name })
        }
      }
    }
  }
  // Try creating bot via /api/users/bot/edit
  let body : Map[String, Json] = Map([])
  body["id"] = Json::number(0.0)
  body["nickname"] = Json::string(DEFAULT_BOT_NAME)
  body["avatar"] = Json::string("")
  body["clear_day"] = Json::number(0.0)
  let created = client.post("/api/users/bot/edit", body=Json::object(body)) catch {
    _ => Json::null()
  }
  if created is Object(m) {
    let inner = match m.get("data") {
      Some(Object(d)) => d
      _ => m
    }
    let uid = json_int(inner, "userid", json_int(inner, "id", 0))
    let tok = json_str(inner, "token", "")
    if uid > 0 && tok != "" {
      self.store.set_meta("bot_userid", uid.to_string()) catch { _ => () }
      self.store.set_meta("bot_token", tok) catch { _ => () }
      return Some({ userid: Some(uid), token: Some(tok), name: DEFAULT_BOT_NAME })
    }
  }
  None
}

///|
/// Send a Markdown notification card to a specific DooTask user.
pub async fn AppState::notify_user_markdown(
  self : AppState,
  target_userid : Int32,
  markdown : String,
  operator_token : String,
) -> (Bool, String) {
  if target_userid <= 0 {
    return (false, "无效的目标用户 ID")
  }
  if self.message_hook is Some(hook) {
    return hook("user", target_userid, markdown)
  }
  // 1. Try dedicated bot channel via /api/dialog/msg/sendbot
  match self.ensure_bot(operator_token) {
    Some(bot) if bot.token is Some(btok) => {
      let bot_client = self.make_dootask_client(btok)
      let ok = try {
        let b : Map[String, Json] = Map([])
        b["userid"] = Json::number(target_userid.to_double())
        b["text"] = Json::string(markdown)
        b["text_type"] = Json::string("md")
        let _ = bot_client.post("/api/dialog/msg/sendbot", body=Json::object(b))
        true
      } catch {
        _ => false
      }
      if ok {
        return (true, "")
      }
    }
    _ => ()
  }
  // 2. Fallback: open direct dialog & send text as operator
  if operator_token != "" {
    let op_client = self.make_dootask_client(operator_token)
    let ok = try {
      let q : Map[String, String] = Map([])
      q["userid"] = target_userid.to_string()
      let dlg = op_client.get("/api/dialog/open/user", query=q)
      let dialog_id = match dlg {
        Object(m) => {
          let inner = match m.get("data") {
            Some(Object(d)) => d
            _ => m
          }
          match inner.get("dialog_info") {
            Some(Object(di)) => json_int(di, "id", 0)
            _ => json_int(inner, "dialog_id", json_int(inner, "id", 0))
          }
        }
        _ => 0
      }
      if dialog_id > 0 {
        let _ = op_client.send_text_message(dialog_id, markdown, text_type="md")
        true
      } else {
        false
      }
    } catch {
      _ => false
    }
    if ok {
      return (true, "")
    }
  }
  (false, "消息通知通道暂未就绪")
}

///|
pub fn build_course_reminder_md(
  course : CourseSummary,
  extra_note : String,
  app_id : String,
) -> String {
  let kind_label = if course.required { "必修课程" } else { "选修课程" }
  let lines : Array[String] = [
    "**📚【企业培训催学提醒】\{course.title}**",
    "- **课程类型**：\{kind_label}（\{course.category}）",
    "- **预计时长**：约 \{course.estimated_minutes} 分钟（共 \{course.total_chapters} 章节）",
  ]
  if course.linked_exam_title != "" {
    lines.push("- **关联考核**：学完必修章节后解锁《\{course.linked_exam_title}》")
  }
  let note = extra_note.trim().to_owned()
  if note != "" {
    lines.push("- **管理员留言**：\{note}")
  }
  let q : Map[String, String] = Map([])
  q["tab"] = "courses"
  q["courseId"] = course.id
  lines.push("")
  lines.push(
    @plugin_kit.build_open_micro_app_link(
      app_id,
      "立即进入课程学习",
      query=q,
      app_key="home",
    ),
  )
  lines.join("\n")
}

///|
pub fn build_grading_done_md(
  exam : ExamRecord,
  attempt : AttemptRecord,
  cert_code : String,
  app_id : String,
) -> String {
  let status_icon = if attempt.passed { "🎉" } else { "📝" }
  let result_label = if attempt.passed { "考核通过" } else { "暂未通过" }
  let lines : Array[String] = [
    "**\{status_icon}【考试阅卷完成通知】\{exam.title}**",
    "- **最终成绩**：**\{attempt.total_score} / \{attempt.max_score} 分**（\{result_label}）",
    "- **分数构成**：客观题 \{attempt.objective_score} 分 + 主观题 \{attempt.subjective_score} 分",
  ]
  if cert_code != "" {
    lines.push("- **电子证书**：已自动颁发防伪证书 `\{cert_code}`")
  }
  let q : Map[String, String] = Map([])
  q["tab"] = if cert_code != "" { "insights" } else { "exams" }
  q["attemptId"] = attempt.id
  lines.push("")
  lines.push(
    @plugin_kit.build_open_micro_app_link(
      app_id,
      if cert_code != "" { "查看成绩与电子证书" } else { "查看答题解析" },
      query=q,
      app_key="home",
    ),
  )
  lines.join("\n")
}

///|
/// Sync menu badge count = pending required courses + pending exams + admin pending grading count.
pub async fn AppState::sync_menu_badge(
  self : AppState,
  user_id : Int32,
  is_admin : Bool,
) -> (Int32, Int32, Int32, Int32) {
  let (pc, pe, pr) = self.store.get_user_badge_counts(user_id, is_admin) catch {
    _ => (0, 0, 0)
  }
  let total = pc + pe + pr
  if self.badge_hook is Some(hook) {
    hook(user_id, total)
    return (pc, pe, pr, total)
  }
  if self.config.app_secret == "" || user_id <= 0 {
    return (pc, pe, pr, total)
  }
  let client = @server.DooTaskClient::new(
    "",
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let _ = client.set_app_badge(
    user_id,
    count=total,
    dot=false,
    menu_key="home",
  ) catch {
    _ => Json::null()
  }
  (pc, pe, pr, total)
}
