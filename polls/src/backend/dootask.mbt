///|
/// Host platform integration for Polls & Scheduling:
/// - List group dialogs via `/api/dialog/lists`
/// - Push structured Markdown invitation & final result announcement cards via `/api/dialog/msg/sendtext`
/// - Remind non-voters via direct chat (`/api/dialog/open/user` + `/api/dialog/msg/sendtext`) or group chat
/// - Resolve voter department snapshot via `/api/users/search` with in-memory caching

///|
fn AppState::make_client(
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
fn poll_type_label_zh(poll_type : String) -> String {
  match poll_type {
    "schedule" => "多日期时间矩阵约时"
    "single" => "单选投票"
    "multiple" => "多选投票"
    "ranked" => "排序投票（Borda 计分）"
    _ => "投票"
  }
}

///|
fn format_deadline_local(iso : String) -> String {
  if iso == "" {
    return "不限截止时间"
  }
  match @plugin_kit.parse_iso_to_ms(iso) {
    Some(ms) => {
      let dt = @plugin_kit.unix_ms_to_datetime(ms + 8L * 3600L * 1000L)
      "\{dt.year}-\{pad2(dt.month)}-\{pad2(dt.day)} \{pad2(dt.hour)}:\{pad2(dt.minute)}"
    }
    None => iso
  }
}

///|
/// Resolve voter's department name (for department cross-tab statistics).
pub async fn AppState::resolve_user_department(
  self : AppState,
  user : AuthUser,
) -> String {
  if self.dept_hook is Some(hook) {
    return hook(user.userid)
  }
  match self.user_dept_cache.get(user.userid) {
    Some(cached) => return cached
    None => ()
  }
  if user.token == "" || user.userid <= 0 {
    return ""
  }
  let client = self.make_client(user.token)
  let found = try {
    let items = @plugin_kit.search_users(
      client,
      keyword=user.nickname,
      page=1,
      pagesize=20,
      include_bots=false,
      include_disabled=false,
    )
    let mut dept = ""
    for item in items {
      if item.userid == user.userid {
        dept = item.department_name.trim().to_owned()
        break
      }
    }
    dept
  } catch {
    _ => ""
  }
  if found != "" {
    self.user_dept_cache[user.userid] = found
  }
  found
}

///|
/// Build an OEM-neutral structured Markdown invitation card for group chat push.
pub fn build_poll_group_card_md(
  poll : PollRecord,
  options : Array[PollOption],
  total_voters : Int32,
  note : String,
  app_id : String,
) -> String {
  let type_label = poll_type_label_zh(poll.poll_type)
  let anon_tag = if poll.anonymous { "匿名" } else { "实名" }
  let lines : Array[String] = [
    "**【投票约时邀请】\{poll.title}**",
    "- **类型**：\{type_label}（\{anon_tag}）",
    "- **截止时间**：\{format_deadline_local(poll.deadline_at)}",
    "- **当前参与**：\{total_voters} 人 · 共 \{options.length()} 个候选项",
  ]
  if poll.description != "" {
    let short_desc = if poll.description.length() > 120 {
      poll.description[:120].to_owned() + "…"
    } else {
      poll.description
    }
    lines.push("- **说明**：\{short_desc}")
  }
  let preview_limit = if options.length() > 4 { 4 } else { options.length() }
  if preview_limit > 0 {
    let preview_items : Array[String] = []
    for i = 0; i < preview_limit; i = i + 1 {
      preview_items.push(options[i].label)
    }
    let suffix = if options.length() > preview_limit {
      " 等 \{options.length()} 项"
    } else {
      ""
    }
    lines.push("- **候选项**：" + preview_items.join(" / ") + suffix)
  }
  let clean_note = note.trim().to_owned()
  if clean_note != "" {
    lines.push("- **发起人留言**：\{clean_note}")
  }
  let q : Map[String, String] = Map([])
  q["pollId"] = poll.id
  lines.push("")
  lines.push(
    @plugin_kit.build_open_micro_app_link(
      app_id,
      if poll.poll_type == "schedule" {
        "立即参与约时选空档"
      } else {
        "立即前往参与投票"
      },
      query=q,
      app_key="home",
    ),
  )
  lines.join("\n")
}

///|
/// Build an OEM-neutral structured Markdown final result announcement card.
pub fn build_poll_result_announcement_md(
  poll : PollRecord,
  options : Array[PollOption],
  stats : PollStats,
  note : String,
  app_id : String,
) -> String {
  let opt_map : Map[String, PollOption] = Map([])
  for o in options {
    opt_map[o.id] = o
  }
  let stat_map : Map[String, OptionStat] = Map([])
  for s in stats.option_stats {
    stat_map[s.option_id] = s
  }
  let lines : Array[String] = [
    "**【投票结果公布】\{poll.title}**",
    "- **参与人数**：共 \{stats.total_voters} 人",
  ]
  if poll.poll_type == "schedule" {
    if poll.confirmed_option_id != "" {
      match opt_map.get(poll.confirmed_option_id) {
        Some(opt) => {
          lines.push("- **最终定档时间**：**\{opt.label}**")
          if opt.description != "" {
            lines.push("- **会议地点/备注**：\{opt.description}")
          }
          if stat_map.get(opt.id) is Some(st) {
            lines.push(
              "- **时段匹配度**：有空 \{st.available_count} 人 · 勉强 \{st.maybe_count} 人（综合分 \{st.schedule_score}）",
            )
          }
        }
        None => ()
      }
    } else if !stats.recommended_option_ids.is_empty() {
      let rec_id = stats.recommended_option_ids[0]
      if opt_map.get(rec_id) is Some(opt) {
        lines.push("- **当前推荐最佳时段**：**\{opt.label}**")
      }
    }
  } else if poll.poll_type == "ranked" && stats.results_visible {
    // List top 3 by Borda score
    let sorted = options.copy()
    sorted.sort_by((a, b) => {
      let sa = match stat_map.get(a.id) { Some(s) => s.borda_score; None => 0 }
      let sb = match stat_map.get(b.id) { Some(s) => s.borda_score; None => 0 }
      sb - sa
    })
    let limit = if sorted.length() > 3 { 3 } else { sorted.length() }
    for i = 0; i < limit; i = i + 1 {
      let opt = sorted[i]
      let st = stat_map.get(opt.id)
      let score = match st { Some(s) => s.borda_score; None => 0 }
      let fc = match st { Some(s) => s.first_choice_count; None => 0 }
      lines.push(
        "- **第 \{i + 1} 名**：\{opt.label}（Borda \{score} 分 · 首选 \{fc} 票）",
      )
    }
  } else if stats.results_visible {
    // Single / multiple top options
    let sorted = options.copy()
    sorted.sort_by((a, b) => {
      let va = match stat_map.get(a.id) { Some(s) => s.vote_count; None => 0 }
      let vb = match stat_map.get(b.id) { Some(s) => s.vote_count; None => 0 }
      vb - va
    })
    let limit = if sorted.length() > 4 { 4 } else { sorted.length() }
    for i = 0; i < limit; i = i + 1 {
      let opt = sorted[i]
      let st = stat_map.get(opt.id)
      let vc = match st { Some(s) => s.vote_count; None => 0 }
      let pct = match st { Some(s) => s.percentage; None => 0.0 }
      lines.push("- **TOP \{i + 1}**：\{opt.label}（\{vc} 票，\{pct}%）")
    }
  }

  let clean_note = note.trim().to_owned()
  if clean_note != "" {
    lines.push("- **补充说明**：\{clean_note}")
  }
  let q : Map[String, String] = Map([])
  q["pollId"] = poll.id
  lines.push("")
  lines.push(
    @plugin_kit.build_open_micro_app_link(
      app_id,
      "查看完整统计与详情",
      query=q,
      app_key="home",
    ),
  )
  lines.join("\n")
}

///|
/// Build an OEM-neutral non-voter reminder Markdown message.
pub fn build_non_voter_reminder_md(
  poll : PollRecord,
  note : String,
  app_id : String,
) -> String {
  let type_label = poll_type_label_zh(poll.poll_type)
  let lines : Array[String] = [
    "**【投票约时催办提醒】\{poll.title}**",
    "- **类型**：\{type_label}",
    "- **截止时间**：\{format_deadline_local(poll.deadline_at)}",
    "- 您尚未完成本次参与，请尽快抽空提交您的选择。",
  ]
  let clean_note = note.trim().to_owned()
  if clean_note != "" {
    lines.push("- **发起人留言**：\{clean_note}")
  }
  let q : Map[String, String] = Map([])
  q["pollId"] = poll.id
  lines.push("")
  lines.push(
    @plugin_kit.build_open_micro_app_link(
      app_id,
      "立即前往完成投票",
      query=q,
      app_key="home",
    ),
  )
  lines.join("\n")
}

///|
/// List group dialogs accessible to the current user.
pub async fn AppState::list_group_dialogs(
  self : AppState,
  user : AuthUser,
) -> Array[DialogLite] raise @plugin_kit.ApiFail {
  if self.auth_hook is Some(_) {
    return [
      { id: 301, name: "产品研发核心群", dtype: "group", people: 14 },
      { id: 302, name: "全员公告与活动群", dtype: "group", people: 42 },
    ]
  }
  if user.token == "" {
    if self.config.dev_bypass_auth {
      return [
        { id: 301, name: "产品研发核心群（演示）", dtype: "group", people: 14 },
        { id: 302, name: "项目协作讨论群（演示）", dtype: "group", people: 8 },
      ]
    }
    return []
  }
  let client = self.make_client(user.token)
  let raw = client.get_dialog_list(page=1, pagesize=100) catch {
    e => raise @plugin_kit.Internal("获取群聊列表失败: \{@debug.to_string(e)}")
  }
  let arr : Array[Json] = match raw {
    Array(a) => a
    Object(m) =>
      match m.get("data") {
        Some(Array(a)) => a
        _ =>
          match m.get("list") {
            Some(Array(a)) => a
            _ => []
          }
      }
    _ => []
  }
  let out : Array[DialogLite] = []
  for item in arr {
    if item is Object(m) {
      let id = json_int(m, "id", 0)
      let name = json_str(m, "name", "").trim().to_owned()
      let dtype = json_str(m, "type", "group")
      let people = json_int(m, "people", 0)
      if id > 0 && name != "" && dtype == "group" {
        out.push({ id, name, dtype, people })
      }
    }
  }
  out
}

///|
/// Push poll invitation OR final result announcement card to selected group chats.
pub async fn AppState::push_poll_to_groups(
  self : AppState,
  poll : PollRecord,
  options : Array[PollOption],
  stats : PollStats,
  dialog_ids : Array[Int32],
  note : String,
  kind : String,
  user : AuthUser,
) -> (Int32, Int32, Array[Json]) raise @plugin_kit.ApiFail {
  let markdown = if kind == "result" {
    build_poll_result_announcement_md(
      poll,
      options,
      stats,
      note,
      self.config.app_id,
    )
  } else {
    build_poll_group_card_md(
      poll,
      options,
      stats.total_voters,
      note,
      self.config.app_id,
    )
  }
  let mut sent_count : Int32 = 0
  let mut failed_count : Int32 = 0
  let details : Array[Json] = []

  let unique_ids : Array[Int32] = []
  for did in dialog_ids {
    if did > 0 && !unique_ids.contains(did) {
      unique_ids.push(did)
    }
  }
  if unique_ids.is_empty() {
    raise @plugin_kit.BadRequest("MISSING_DIALOG_IDS", "请至少选择 1 个目标群聊")
  }
  if unique_ids.length() > 20 {
    raise @plugin_kit.BadRequest("TOO_MANY_DIALOGS", "单次最多同时推送到 20 个群聊")
  }

  for did in unique_ids {
    let mut ok = false
    let mut err_msg = ""
    if self.group_push_hook is Some(hook) {
      let (h_ok, h_err) = hook(did, markdown)
      ok = h_ok
      err_msg = h_err
    } else if user.token != "" {
      let client = self.make_client(user.token)
      try {
        let _ = client.send_text_message(did, markdown, text_type="md")
        ok = true
      } catch {
        e => {
          ok = false
          err_msg = @debug.to_string(e)
        }
      }
    } else {
      ok = false
      err_msg = "当前环境缺少有效会话令牌，无法发送到群聊"
    }

    self.store.record_push_log(
      poll.id,
      did,
      user.userid,
      user.nickname,
      note,
      ok,
    ) catch {
      _ => ()
    }
    if ok {
      sent_count += 1
    } else {
      failed_count += 1
    }
    let item : Map[String, Json] = Map([])
    item["dialogId"] = Json::number(did.to_double())
    item["ok"] = Json::boolean(ok)
    if err_msg != "" {
      item["error"] = Json::string(err_msg)
    }
    details.push(Json::object(item))
  }

  (sent_count, failed_count, details)
}

///|
/// Send direct chat reminders to pending non-voters using the operator's app token.
pub async fn AppState::remind_non_voters(
  self : AppState,
  poll : PollRecord,
  target_user_ids : Array[Int32],
  note : String,
  operator : AuthUser,
) -> (Int32, Int32, String) raise @plugin_kit.ApiFail {
  let markdown = build_non_voter_reminder_md(poll, note, self.config.app_id)
  let unique_uids : Array[Int32] = []
  for uid in target_user_ids {
    if uid > 0 && !unique_uids.contains(uid) {
      unique_uids.push(uid)
    }
  }
  if unique_uids.is_empty() {
    raise @plugin_kit.BadRequest("NO_PENDING_USERS", "当前没有需要催办的未投票成员")
  }
  if unique_uids.length() > 50 {
    raise @plugin_kit.BadRequest("TOO_MANY_REMIND_USERS", "单次最多催办 50 名成员")
  }

  let mut sent : Int32 = 0
  let mut failed : Int32 = 0
  for uid in unique_uids {
    let mut ok = false
    if self.remind_hook is Some(hook) {
      ok = hook(uid, markdown)
    } else if operator.token != "" {
      let client = self.make_client(operator.token)
      ok = try {
        let q : Map[String, String] = Map([])
        q["userid"] = uid.to_string()
        let dlg = client.get("/api/dialog/open/user", query=q)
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
          let _ = client.send_text_message(dialog_id, markdown, text_type="md")
          true
        } else {
          false
        }
      } catch {
        _ => false
      }
    }
    if ok {
      sent += 1
    } else {
      failed += 1
    }
  }
  (sent, failed, markdown)
}
