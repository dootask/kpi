///|
/// Federated unified search (Contract §1.5) for Events Registration & Check-in.
/// Searches visible events, breakout sessions, and authorized registrations
/// with strict per-user visibility filtering and localized zh/en tags.

///|
fn parse_non_neg_int_param(raw : String, fallback : Int) -> Int {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return fallback
  }
  let parsed = @string.parse_int(trimmed) catch { _ => return fallback }
  if parsed < 0 {
    0
  } else {
    parsed
  }
}

///|
fn parse_limit_param(raw : String?, fallback : Int) -> Int {
  match raw {
    None => fallback
    Some(v) => {
      let trimmed = v.trim().to_owned()
      if trimmed == "" {
        return fallback
      }
      let parsed = @string.parse_int(trimmed) catch { _ => return fallback }
      if parsed < 1 {
        1
      } else if parsed > 50 {
        50
      } else {
        parsed
      }
    }
  }
}

///|
fn pad2_i32(v : Int32) -> String {
  if v < 10 {
    "0\{v}"
  } else {
    v.to_string()
  }
}

///|
fn pad4_i32(v : Int32) -> String {
  if v < 10 {
    "000\{v}"
  } else if v < 100 {
    "00\{v}"
  } else if v < 1000 {
    "0\{v}"
  } else {
    v.to_string()
  }
}

///|
fn format_activity_ms(ms : Int64) -> String {
  if ms <= 0L {
    return ""
  }
  let dt = @plugin_kit.unix_ms_to_datetime(ms)
  "\{pad4_i32(dt.year)}-\{pad2_i32(dt.month)}-\{pad2_i32(dt.day)} \{pad2_i32(dt.hour)}:\{pad2_i32(dt.minute)}:\{pad2_i32(dt.second)}"
}

///|
fn clean_plain_text(raw : String, max_chars~ : Int = 180) -> String {
  let cleaned = raw
    .replace_all(old="**", new="")
    .replace_all(old="__", new="")
    .replace_all(old="`", new="")
  let buf = StringBuilder()
  let mut prev_space = true
  let mut count = 0
  let mut truncated = false
  for ch in cleaned {
    let is_ws = ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n'
    if is_ws {
      if !prev_space {
        if count >= max_chars {
          truncated = true
          break
        }
        buf.write_char(' ')
        count += 1
        prev_space = true
      }
    } else {
      if count >= max_chars {
        truncated = true
        break
      }
      buf.write_char(ch)
      count += 1
      prev_space = false
    }
  }
  let out = buf.to_string().trim().to_owned()
  if truncated && out != "" {
    "\{out}..."
  } else {
    out
  }
}

///|
fn split_search_tokens(raw_lower : String) -> Array[String] {
  let tokens : Array[String] = []
  let buf = StringBuilder()
  for ch in raw_lower {
    if ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n' {
      let tok = buf.to_string()
      if tok != "" {
        tokens.push(tok)
        buf.reset()
      }
    } else {
      buf.write_char(ch)
    }
  }
  let last = buf.to_string()
  if last != "" {
    tokens.push(last)
  }
  tokens
}

///|
fn matches_all_tokens(haystack_lower : String, tokens : Array[String]) -> Bool {
  if tokens.is_empty() {
    return false
  }
  for tok in tokens {
    if !haystack_lower.contains(tok) {
      return false
    }
  }
  true
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let valid_tone = match tone {
    "success" | "danger" | "warning" | "info" | "muted" => tone
    _ => "muted"
  }
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(name)
  m["tone"] = Json::string(valid_tone)
  Json::object(m)
}

///|
fn event_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "ongoing" => (if is_en { "Ongoing" } else { "进行中" }, "success")
    "published" => (if is_en { "Published" } else { "报名中" }, "info")
    "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
    "ended" => (if is_en { "Ended" } else { "已结束" }, "muted")
    "cancelled" => (if is_en { "Cancelled" } else { "已取消" }, "danger")
    _ => (if is_en { "Event" } else { "活动" }, "muted")
  }
}

///|
fn event_type_label(event_type : String, is_en : Bool) -> String {
  match event_type {
    "team_building" => if is_en { "Team Building" } else { "团建" }
    "salon" => if is_en { "Salon" } else { "技术沙龙" }
    "training" => if is_en { "Training" } else { "培训" }
    "launch" => if is_en { "Launch" } else { "发布会" }
    "seminar" => if is_en { "Seminar" } else { "研讨会" }
    _ => if is_en { "Event" } else { "活动" }
  }
}

///|
fn event_visibility_tag(visibility : String, is_en : Bool) -> (String, String) {
  match visibility {
    "internal" => (if is_en { "Internal" } else { "仅内部" }, "warning")
    "public" => (if is_en { "Public" } else { "对外公开" }, "success")
    _ => (if is_en { "Open" } else { "内外开放" }, "muted")
  }
}

///|
fn reg_status_tag(
  status : String,
  checked_in : Bool,
  is_en : Bool,
) -> (String, String) {
  if status == "approved" && checked_in {
    return (if is_en { "Checked In" } else { "已签到" }, "success")
  }
  match status {
    "approved" => (if is_en { "Approved" } else { "已通过" }, "success")
    "waitlisted" => (if is_en { "Waitlisted" } else { "候补中" }, "warning")
    "pending" => (if is_en { "Pending" } else { "待审核" }, "warning")
    "rejected" => (if is_en { "Rejected" } else { "已拒绝" }, "danger")
    "cancelled" => (if is_en { "Cancelled" } else { "已取消" }, "muted")
    _ => (if is_en { "Registered" } else { "已报名" }, "muted")
  }
}

///|
fn build_search_entry(
  id : String,
  title : String,
  desc : String,
  activity : String,
  tags : Array[Json],
  open_query : Map[String, Json],
) -> Json {
  let capped_tags : Array[Json] = []
  for i in 0..<tags.length() {
    if i >= 3 {
      break
    }
    capped_tags.push(tags[i])
  }
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(open_query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(id)
  entry["title"] = Json::string(title)
  entry["desc"] = Json::string(desc)
  entry["activity"] = Json::string(activity)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(capped_tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
/// Visibility rule for events in unified search:
/// Draft events are only visible to administrators, the creator, or the organizer.
pub fn Store::can_view_event_in_search(
  user : AuthUser,
  ev : EventRecord,
) -> Bool {
  if ev.status == "draft" {
    Store::can_manage_event(user, ev)
  } else {
    true
  }
}

///|
/// Visibility rule for registrations in unified search:
/// Managers (admin / creator / organizer) can view all registrations of the event;
/// regular members can only view their own registrations.
pub fn Store::can_view_registration_in_search(
  user : AuthUser,
  ev : EventRecord,
  reg : RegistrationRecord,
) -> Bool {
  if !Store::can_view_event_in_search(user, ev) {
    return false
  }
  if Store::can_manage_event(user, ev) {
    return true
  }
  user.userid > 0 && reg.userid == user.userid
}

///|
pub fn Store::unified_search(
  self : Store,
  user : AuthUser,
  raw_term : String,
  is_en~ : Bool = false,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let term = raw_term.trim().to_owned()
  if term == "" {
    return []
  }
  let tokens = split_search_tokens(term.to_lower())
  if tokens.is_empty() {
    return []
  }

  // 1. Load all events ordered by status priority + start_time DESC, filter by user visibility
  let ev_stmt = prepare_stmt(
    self.conn,
    "SELECT \{EVENT_SELECT_COLS} FROM events ORDER BY CASE status WHEN 'ongoing' THEN 0 WHEN 'published' THEN 1 WHEN 'draft' THEN 2 WHEN 'ended' THEN 3 ELSE 4 END ASC, start_time DESC, created_at DESC",
  )
  defer finalize_stmt(ev_stmt)
  let visible_events : Array[EventRecord] = []
  let visible_map : Map[String, EventRecord] = Map([])
  while step_stmt(ev_stmt) {
    let ev = read_event_row(ev_stmt)
    if Store::can_view_event_in_search(user, ev) {
      visible_events.push(ev)
      visible_map[ev.id] = ev
    }
  }

  let title_event_hits : Array[Json] = []
  let other_event_hits : Array[Json] = []

  for ev in visible_events {
    let (st_zh, _) = event_status_tag(ev.status, false)
    let (st_en, _) = event_status_tag(ev.status, true)
    let ty_zh = event_type_label(ev.event_type, false)
    let ty_en = event_type_label(ev.event_type, true)
    let hay = "\{ev.title} \{ev.description} \{ev.location} \{ev.organizer_name} \{ev.slug} \{ev.start_time} \{ev.event_type} \{ty_zh} \{ty_en} \{ev.status} \{st_zh} \{st_en} \{ev.certificate_issuer}".to_lower()
    if !matches_all_tokens(hay, tokens) {
      continue
    }
    let desc_parts : Array[String] = []
    if ev.start_time != "" {
      desc_parts.push(ev.start_time.replace_all(old="T", new=" "))
    }
    if ev.location != "" {
      desc_parts.push(ev.location)
    }
    if ev.organizer_name != "" {
      desc_parts.push(ev.organizer_name)
    }
    if ev.description != "" {
      desc_parts.push(ev.description)
    }
    let desc = clean_plain_text(desc_parts.join(" · "))
    let (st_label, st_tone) = event_status_tag(ev.status, is_en)
    let (vis_label, vis_tone) = event_visibility_tag(ev.visibility, is_en)
    let tags : Array[Json] = [
      make_search_tag(st_label, st_tone),
      make_search_tag(event_type_label(ev.event_type, is_en), "info"),
      make_search_tag(vis_label, vis_tone),
    ]
    let open_q : Map[String, Json] = Map([])
    open_q["event_id"] = Json::string(ev.id)
    let activity = format_activity_ms(
      if ev.updated_at > 0L { ev.updated_at } else { ev.created_at },
    )
    let entry = build_search_entry(
      "event:\{ev.id}",
      clean_plain_text(ev.title, max_chars=120),
      desc,
      activity,
      tags,
      open_q,
    )
    if matches_all_tokens(ev.title.to_lower(), tokens) {
      title_event_hits.push(entry)
    } else {
      other_event_hits.push(entry)
    }
  }

  // 2. Search breakout sessions belonging to visible events
  let session_hits : Array[Json] = []
  let ses_stmt = prepare_stmt(
    self.conn,
    "SELECT id, event_id, title, time_range, room_or_link, speaker, description, capacity, sort_order, created_at, updated_at FROM event_sessions ORDER BY sort_order ASC, created_at ASC",
  )
  defer finalize_stmt(ses_stmt)
  while step_stmt(ses_stmt) {
    let sid = col_str(ses_stmt, 0)
    let eid = col_str(ses_stmt, 1)
    let ev = match visible_map.get(eid) {
      Some(e) => e
      None => continue
    }
    let title = col_str(ses_stmt, 2)
    let time_range = col_str(ses_stmt, 3)
    let room_or_link = col_str(ses_stmt, 4)
    let speaker = col_str(ses_stmt, 5)
    let description = col_str(ses_stmt, 6)
    let created_at = col_int64(ses_stmt, 9)
    let updated_at = col_int64(ses_stmt, 10)
    let hay = "\{title} \{speaker} \{room_or_link} \{time_range} \{description}".to_lower()
    if !matches_all_tokens(hay, tokens) {
      continue
    }
    let desc_parts : Array[String] = [ev.title]
    if room_or_link != "" {
      desc_parts.push(room_or_link)
    }
    if speaker != "" {
      desc_parts.push(speaker)
    }
    if description != "" {
      desc_parts.push(description)
    }
    let desc = clean_plain_text(desc_parts.join(" · "))
    let tags : Array[Json] = [
      make_search_tag(if is_en { "Session" } else { "分会场" }, "info"),
    ]
    if time_range != "" {
      tags.push(make_search_tag(time_range, "muted"))
    }
    if speaker != "" {
      tags.push(make_search_tag(speaker, "muted"))
    }
    let open_q : Map[String, Json] = Map([])
    open_q["event_id"] = Json::string(ev.id)
    open_q["session_id"] = Json::string(sid)
    let ts = if updated_at > 0L { updated_at } else { created_at }
    session_hits.push(
      build_search_entry(
        "session:\{sid}",
        clean_plain_text(title, max_chars=120),
        desc,
        format_activity_ms(ts),
        tags,
        open_q,
      ),
    )
  }

  // 3. Search registrations visible to the current user (managers see event registrations; regular users see only their own)
  let reg_hits : Array[Json] = []
  let reg_stmt = prepare_stmt(
    self.conn,
    "SELECT \{REG_SELECT_COLS} FROM registrations ORDER BY updated_at DESC, created_at DESC",
  )
  defer finalize_stmt(reg_stmt)
  while step_stmt(reg_stmt) {
    let r = read_reg_row(reg_stmt)
    let ev = match visible_map.get(r.event_id) {
      Some(e) => e
      None => continue
    }
    if !Store::can_view_registration_in_search(user, ev, r) {
      continue
    }
    let hay = "\{r.name} \{r.ticket_code} \{r.group_code} \{r.company} \{r.department} \{r.email} \{r.phone} \{r.ticket_type_name} \{r.notes}".to_lower()
    if !matches_all_tokens(hay, tokens) {
      continue
    }
    let title = if r.ticket_code != "" {
      "\{r.name} (\{r.ticket_code})"
    } else {
      r.name
    }
    let desc_parts : Array[String] = [ev.title]
    if r.company != "" {
      desc_parts.push(r.company)
    }
    if r.department != "" {
      desc_parts.push(r.department)
    }
    if r.ticket_type_name != "" {
      desc_parts.push(r.ticket_type_name)
    }
    let desc = clean_plain_text(desc_parts.join(" · "))
    let (rst_label, rst_tone) = reg_status_tag(r.status, r.checked_in, is_en)
    let tags : Array[Json] = [
      make_search_tag(if is_en { "Registration" } else { "报名记录" }, "info"),
      make_search_tag(rst_label, rst_tone),
    ]
    if r.ticket_type_name != "" {
      tags.push(make_search_tag(r.ticket_type_name, "muted"))
    }
    let open_q : Map[String, Json] = Map([])
    open_q["event_id"] = Json::string(ev.id)
    open_q["reg_id"] = Json::string(r.id)
    open_q["tab"] = Json::string(
      if Store::can_manage_event(user, ev) { "events" } else { "my" },
    )
    let ts = if r.updated_at > 0L { r.updated_at } else { r.created_at }
    reg_hits.push(
      build_search_entry(
        "reg:\{r.id}",
        clean_plain_text(title, max_chars=120),
        desc,
        format_activity_ms(ts),
        tags,
        open_q,
      ),
    )
  }

  let out : Array[Json] = []
  for item in title_event_hits {
    out.push(item)
  }
  for item in other_event_hits {
    out.push(item)
  }
  for item in session_hits {
    out.push(item)
  }
  for item in reg_hits {
    out.push(item)
  }
  out
}
