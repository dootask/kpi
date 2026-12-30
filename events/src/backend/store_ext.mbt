///|
/// Extended persistence layer: ticket types, breakout sessions, self-service lookup,
/// satisfaction feedbacks, reminder logs, live welcome wall, on-site lottery draws,
/// and enhanced CSV + Excel (.xls) exports.

///|
fn Store::insert_ticket_type_row(
  self : Store,
  id : String,
  event_id : String,
  name : String,
  price_label : String,
  benefits : String,
  color : String,
  capacity : Int32,
  is_active : Bool,
  sort_order : Int32,
  now : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO ticket_types (id, event_id, name, price_label, benefits, color, capacity, is_active, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(event_id),
    @sqlite3.Text(name),
    @sqlite3.Text(price_label),
    @sqlite3.Text(benefits),
    @sqlite3.Text(color),
    @sqlite3.Integer(capacity.to_int64()),
    @sqlite3.Integer(bool_to_i64(is_active)),
    @sqlite3.Integer(sort_order.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::get_ticket_type_by_id(
  self : Store,
  id : String,
) -> TicketTypeRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, event_id, name, price_label, benefits, color, capacity, is_active, sort_order, created_at, updated_at FROM ticket_types WHERE id = ? LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if !step_stmt(stmt) {
    return None
  }
  let tid = col_str(stmt, 0)
  let eid = col_str(stmt, 1)
  let cap = col_int(stmt, 6)
  let approved = self.count_approved_for_ticket(eid, tid)
  let waitlisted = self.count_waitlisted_for_ticket(eid, tid)
  let rem = if cap <= 0 {
    -1
  } else if cap > approved {
    cap - approved
  } else {
    0
  }
  Some({
    id: tid,
    event_id: eid,
    name: col_str(stmt, 2),
    price_label: col_str(stmt, 3),
    benefits: col_str(stmt, 4),
    color: col_str(stmt, 5),
    capacity: cap,
    is_active: col_int(stmt, 7) != 0,
    sort_order: col_int(stmt, 8),
    approved_count: approved,
    waitlisted_count: waitlisted,
    remaining_spots: rem,
    created_at: col_int64(stmt, 9),
    updated_at: col_int64(stmt, 10),
  })
}

///|
pub fn Store::list_ticket_types(
  self : Store,
  event_id : String,
) -> Array[TicketTypeRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, event_id, name, price_label, benefits, color, capacity, is_active, sort_order, created_at, updated_at FROM ticket_types WHERE event_id = ? ORDER BY sort_order ASC, created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  let raw_rows : Array[(String, String, String, String, String, String, Int32, Bool, Int32, Int64, Int64)] = []
  while step_stmt(stmt) {
    raw_rows.push((
      col_str(stmt, 0),
      col_str(stmt, 1),
      col_str(stmt, 2),
      col_str(stmt, 3),
      col_str(stmt, 4),
      col_str(stmt, 5),
      col_int(stmt, 6),
      col_int(stmt, 7) != 0,
      col_int(stmt, 8),
      col_int64(stmt, 9),
      col_int64(stmt, 10),
    ))
  }
  let out : Array[TicketTypeRecord] = []
  for row in raw_rows {
    let (tid, eid, name, price_label, benefits, color, cap, is_active, sort_order, created_at, updated_at) = row
    let approved = self.count_approved_for_ticket(eid, tid)
    let waitlisted = self.count_waitlisted_for_ticket(eid, tid)
    let rem = if cap <= 0 {
      -1
    } else if cap > approved {
      cap - approved
    } else {
      0
    }
    out.push({
      id: tid,
      event_id: eid,
      name,
      price_label,
      benefits,
      color,
      capacity: cap,
      is_active,
      sort_order,
      approved_count: approved,
      waitlisted_count: waitlisted,
      remaining_spots: rem,
      created_at,
      updated_at,
    })
  }
  out
}

///|
pub fn Store::sync_ticket_types(
  self : Store,
  event_id : String,
  items : Array[TicketTypeInput],
) -> Unit raise @plugin_kit.ApiFail {
  let existing = self.list_ticket_types(event_id)
  let existing_ids : Map[String, Bool] = Map([])
  for tt in existing {
    existing_ids[tt.id] = true
  }
  let keep_ids : Map[String, Bool] = Map([])
  let now = @plugin_kit.now_ms()
  let mut idx = 0
  for item in items {
    let name = item.name.trim().to_owned()
    if name == "" {
      continue
    }
    let cap = if item.capacity < 0 { 0 } else { item.capacity }
    let color = if item.color.trim().to_owned() != "" { item.color.trim().to_owned() } else { "#347D1A" }
    let price = if item.price_label.trim().to_owned() != "" { item.price_label.trim().to_owned() } else { "免费" }
    if item.id != "" && existing_ids.get(item.id).unwrap_or(false) {
      keep_ids[item.id] = true
      let upd = prepare_stmt(
        self.conn,
        "UPDATE ticket_types SET name=?, price_label=?, benefits=?, color=?, capacity=?, is_active=?, sort_order=?, updated_at=? WHERE id=? AND event_id=?",
      )
      defer finalize_stmt(upd)
      bind_all(upd, [
        @sqlite3.Text(name),
        @sqlite3.Text(price),
        @sqlite3.Text(item.benefits.trim().to_owned()),
        @sqlite3.Text(color),
        @sqlite3.Integer(cap.to_int64()),
        @sqlite3.Integer(bool_to_i64(item.is_active)),
        @sqlite3.Integer(idx.to_int64()),
        @sqlite3.Integer(now),
        @sqlite3.Text(item.id),
        @sqlite3.Text(event_id),
      ])
      let _ = step_stmt(upd)
      // Keep denormalized ticket_type_name fresh on registrations
      let sync_name = prepare_stmt(
        self.conn,
        "UPDATE registrations SET ticket_type_name = ? WHERE event_id = ? AND ticket_type_id = ?",
      )
      defer finalize_stmt(sync_name)
      bind_all(sync_name, [@sqlite3.Text(name), @sqlite3.Text(event_id), @sqlite3.Text(item.id)])
      let _ = step_stmt(sync_name)
    } else {
      let raw_h = @plugin_kit.sha256_hex(@utf8.encode("\{event_id}:tt:\{name}:\{now}:\{idx}"))
      let new_id = if item.id != "" && item.id.length() <= 40 && !existing_ids.get(item.id).unwrap_or(false) {
        item.id
      } else {
        "tt_\{raw_h[:10].to_owned()}"
      }
      keep_ids[new_id] = true
      self.insert_ticket_type_row(
        new_id,
        event_id,
        name,
        price,
        item.benefits.trim().to_owned(),
        color,
        cap,
        item.is_active,
        idx,
        now,
      )
    }
    idx += 1
  }
  for tt in existing {
    if !keep_ids.get(tt.id).unwrap_or(false) {
      let del = prepare_stmt(
        self.conn,
        "DELETE FROM ticket_types WHERE id = ? AND event_id = ?",
      )
      defer finalize_stmt(del)
      bind_all(del, [@sqlite3.Text(tt.id), @sqlite3.Text(event_id)])
      let _ = step_stmt(del)
    }
  }
}

///|
fn Store::insert_session_row(
  self : Store,
  id : String,
  event_id : String,
  title : String,
  time_range : String,
  room_or_link : String,
  speaker : String,
  description : String,
  capacity : Int32,
  sort_order : Int32,
  now : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO event_sessions (id, event_id, title, time_range, room_or_link, speaker, description, capacity, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(event_id),
    @sqlite3.Text(title),
    @sqlite3.Text(time_range),
    @sqlite3.Text(room_or_link),
    @sqlite3.Text(speaker),
    @sqlite3.Text(description),
    @sqlite3.Integer(capacity.to_int64()),
    @sqlite3.Integer(sort_order.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
}

///|
fn Store::count_session_registrations(
  self : Store,
  event_id : String,
) -> Map[String, Int32] raise @plugin_kit.ApiFail {
  let counts : Map[String, Int32] = Map([])
  let stmt = prepare_stmt(
    self.conn,
    "SELECT session_ids_json FROM registrations WHERE event_id = ? AND status = 'approved'",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  while step_stmt(stmt) {
    let ids = parse_str_array_json(col_str(stmt, 0))
    for sid in ids {
      counts[sid] = counts.get(sid).unwrap_or(0) + 1
    }
  }
  counts
}

///|
pub fn Store::list_event_sessions(
  self : Store,
  event_id : String,
) -> Array[EventSessionRecord] raise @plugin_kit.ApiFail {
  let counts = self.count_session_registrations(event_id)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, event_id, title, time_range, room_or_link, speaker, description, capacity, sort_order, created_at, updated_at FROM event_sessions WHERE event_id = ? ORDER BY sort_order ASC, created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  let out : Array[EventSessionRecord] = []
  while step_stmt(stmt) {
    let sid = col_str(stmt, 0)
    let cap = col_int(stmt, 7)
    let reg_cnt = counts.get(sid).unwrap_or(0)
    let rem = if cap <= 0 {
      -1
    } else if cap > reg_cnt {
      cap - reg_cnt
    } else {
      0
    }
    out.push({
      id: sid,
      event_id: col_str(stmt, 1),
      title: col_str(stmt, 2),
      time_range: col_str(stmt, 3),
      room_or_link: col_str(stmt, 4),
      speaker: col_str(stmt, 5),
      description: col_str(stmt, 6),
      capacity: cap,
      sort_order: col_int(stmt, 8),
      registered_count: reg_cnt,
      remaining_spots: rem,
      created_at: col_int64(stmt, 9),
      updated_at: col_int64(stmt, 10),
    })
  }
  out
}

///|
pub fn Store::sync_event_sessions(
  self : Store,
  event_id : String,
  items : Array[EventSessionInput],
) -> Unit raise @plugin_kit.ApiFail {
  let existing = self.list_event_sessions(event_id)
  let existing_ids : Map[String, Bool] = Map([])
  for s in existing {
    existing_ids[s.id] = true
  }
  let keep_ids : Map[String, Bool] = Map([])
  let now = @plugin_kit.now_ms()
  let mut idx = 0
  for item in items {
    let title = item.title.trim().to_owned()
    if title == "" {
      continue
    }
    let cap = if item.capacity < 0 { 0 } else { item.capacity }
    if item.id != "" && existing_ids.get(item.id).unwrap_or(false) {
      keep_ids[item.id] = true
      let upd = prepare_stmt(
        self.conn,
        "UPDATE event_sessions SET title=?, time_range=?, room_or_link=?, speaker=?, description=?, capacity=?, sort_order=?, updated_at=? WHERE id=? AND event_id=?",
      )
      defer finalize_stmt(upd)
      bind_all(upd, [
        @sqlite3.Text(title),
        @sqlite3.Text(item.time_range.trim().to_owned()),
        @sqlite3.Text(item.room_or_link.trim().to_owned()),
        @sqlite3.Text(item.speaker.trim().to_owned()),
        @sqlite3.Text(item.description.trim().to_owned()),
        @sqlite3.Integer(cap.to_int64()),
        @sqlite3.Integer(idx.to_int64()),
        @sqlite3.Integer(now),
        @sqlite3.Text(item.id),
        @sqlite3.Text(event_id),
      ])
      let _ = step_stmt(upd)
    } else {
      let raw_h = @plugin_kit.sha256_hex(@utf8.encode("\{event_id}:ses:\{title}:\{now}:\{idx}"))
      let new_id = if item.id != "" && item.id.length() <= 40 && !existing_ids.get(item.id).unwrap_or(false) {
        item.id
      } else {
        "ses_\{raw_h[:10].to_owned()}"
      }
      keep_ids[new_id] = true
      self.insert_session_row(
        new_id,
        event_id,
        title,
        item.time_range.trim().to_owned(),
        item.room_or_link.trim().to_owned(),
        item.speaker.trim().to_owned(),
        item.description.trim().to_owned(),
        cap,
        idx,
        now,
      )
    }
    idx += 1
  }
  for s in existing {
    if !keep_ids.get(s.id).unwrap_or(false) {
      let del = prepare_stmt(
        self.conn,
        "DELETE FROM event_sessions WHERE id = ? AND event_id = ?",
      )
      defer finalize_stmt(del)
      bind_all(del, [@sqlite3.Text(s.id), @sqlite3.Text(event_id)])
      let _ = step_stmt(del)
    }
  }
}

///|
/// Self-service public ticket lookup by phone or email (includes companion tickets sharing group_code).
pub fn Store::lookup_public_registrations(
  self : Store,
  event_id : String,
  raw_contact : String,
) -> Array[RegistrationRecord] raise @plugin_kit.ApiFail {
  let contact = raw_contact.trim().to_owned()
  if contact.length() < 3 {
    raise @plugin_kit.BadRequest("CONTACT_REQUIRED", "请输入完整的手机号或邮箱")
  }
  let low = contact.to_lower()
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{REG_SELECT_COLS} FROM registrations WHERE event_id = ? AND status != 'rejected' ORDER BY created_at DESC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  let matched : Array[RegistrationRecord] = []
  let matched_ids : Map[String, Bool] = Map([])
  let group_codes : Map[String, Bool] = Map([])
  while step_stmt(stmt) {
    let r = read_reg_row(stmt)
    let hit_phone = r.phone.trim().to_owned() == contact
    let hit_email = r.email.trim().to_owned().to_lower() == low
    if hit_phone || hit_email {
      matched.push(r)
      matched_ids[r.id] = true
      if r.group_code != "" {
        group_codes[r.group_code] = true
      }
    }
  }
  // Include companion siblings from matched group_codes
  group_codes.each(fn(gc, _) {
    let siblings = self.list_group_registrations(event_id, gc) catch { _ => [] }
    for sib in siblings {
      if !matched_ids.get(sib.id).unwrap_or(false) && sib.status != "rejected" {
        matched.push(sib)
        matched_ids[sib.id] = true
      }
    }
  })
  matched
}

///|
/// Self-service cancel using registrationId + contact verification (works for approved, waitlisted, and pending).
pub fn Store::self_cancel_by_contact(
  self : Store,
  event_id : String,
  reg_id : String,
  raw_contact : String,
) -> (RegistrationRecord, Array[RegistrationRecord]) raise @plugin_kit.ApiFail {
  let contact = raw_contact.trim().to_owned()
  if contact.length() < 3 {
    raise @plugin_kit.BadRequest("CONTACT_REQUIRED", "请提供报名时填写的手机号或邮箱进行校验")
  }
  let matched = self.lookup_public_registrations(event_id, contact)
  let mut authorized = false
  for r in matched {
    if r.id == reg_id {
      authorized = true
      break
    }
  }
  if !authorized {
    raise @plugin_kit.Forbidden("联系方式校验不匹配，无权取消该报名记录")
  }
  self.cancel_registration(event_id, reg_id, None, allow_public_self=true)
}

///|
fn Store::insert_seed_feedback(
  self : Store,
  id : String,
  event_id : String,
  registration_id : String,
  ticket_code : String,
  attendee_name : String,
  rating : Int32,
  comment : String,
  ts : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR REPLACE INTO event_feedbacks (id, event_id, registration_id, ticket_code, attendee_name, rating, comment, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(event_id),
    @sqlite3.Text(registration_id),
    @sqlite3.Text(ticket_code),
    @sqlite3.Text(attendee_name),
    @sqlite3.Integer(rating.to_int64()),
    @sqlite3.Text(comment),
    @sqlite3.Integer(ts),
    @sqlite3.Integer(ts),
  ])
  let _ = step_stmt(stmt)
}

///|
fn read_feedback_row(stmt : @sqlite3.Statement) -> FeedbackRecord {
  {
    id: col_str(stmt, 0),
    event_id: col_str(stmt, 1),
    registration_id: col_str(stmt, 2),
    ticket_code: col_str(stmt, 3),
    attendee_name: col_str(stmt, 4),
    rating: col_int(stmt, 5),
    comment: col_str(stmt, 6),
    created_at: col_int64(stmt, 7),
    updated_at: col_int64(stmt, 8),
  }
}

///|
pub fn Store::get_feedback_by_registration(
  self : Store,
  registration_id : String,
) -> FeedbackRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, event_id, registration_id, ticket_code, attendee_name, rating, comment, created_at, updated_at FROM event_feedbacks WHERE registration_id = ? LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(registration_id)])
  if step_stmt(stmt) {
    Some(read_feedback_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_feedbacks(
  self : Store,
  event_id : String,
) -> Array[FeedbackRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, event_id, registration_id, ticket_code, attendee_name, rating, comment, created_at, updated_at FROM event_feedbacks WHERE event_id = ? ORDER BY updated_at DESC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  let out : Array[FeedbackRecord] = []
  while step_stmt(stmt) {
    out.push(read_feedback_row(stmt))
  }
  out
}

///|
pub fn Store::get_feedback_summary(
  self : Store,
  event_id : String,
) -> FeedbackSummary raise @plugin_kit.ApiFail {
  let items = self.list_feedbacks(event_id)
  let dist : Array[Int32] = [0, 0, 0, 0, 0]
  let mut sum = 0
  for fb in items {
    if fb.rating >= 1 && fb.rating <= 5 {
      dist[fb.rating - 1] = dist[fb.rating - 1] + 1
      sum += fb.rating
    }
  }
  let count = items.length()
  let avg = if count > 0 {
    // Round to 1 decimal place
    let tenths = (sum * 10 + count / 2) / count
    tenths.to_double() / 10.0
  } else {
    0.0
  }
  { count, average_rating: avg, distribution: dist }
}

///|
pub fn Store::upsert_feedback(
  self : Store,
  ev : EventRecord,
  reg : RegistrationRecord,
  rating : Int32,
  comment : String,
) -> FeedbackRecord raise @plugin_kit.ApiFail {
  if !ev.enable_feedback {
    raise @plugin_kit.BadRequest("FEEDBACK_DISABLED", "该活动未开启满意度回访")
  }
  if reg.status != "approved" {
    raise @plugin_kit.BadRequest("NOT_APPROVED", "仅已通过报名的参会人可提交满意度评价")
  }
  if rating < 1 || rating > 5 {
    raise @plugin_kit.BadRequest("INVALID_RATING", "评分必须为 1 至 5 星")
  }
  let trimmed = comment.trim().to_owned()
  let safe_comment = if trimmed.length() > 1000 {
    trimmed[:1000].to_owned()
  } else {
    trimmed
  }
  let now = @plugin_kit.now_ms()
  match self.get_feedback_by_registration(reg.id) {
    Some(existing) => {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE event_feedbacks SET rating = ?, comment = ?, updated_at = ? WHERE id = ?",
      )
      defer finalize_stmt(upd)
      bind_all(upd, [
        @sqlite3.Integer(rating.to_int64()),
        @sqlite3.Text(safe_comment),
        @sqlite3.Integer(now),
        @sqlite3.Text(existing.id),
      ])
      let _ = step_stmt(upd)
    }
    None => {
      let h = @plugin_kit.sha256_hex(@utf8.encode("fb:\{ev.id}:\{reg.id}:\{now}"))
      let fid = "fb_\{h[:12].to_owned()}"
      self.insert_seed_feedback(
        fid,
        ev.id,
        reg.id,
        reg.ticket_code,
        reg.name,
        rating,
        safe_comment,
        now,
      )
    }
  }
  match self.get_feedback_by_registration(reg.id) {
    Some(fb) => fb
    None => raise @plugin_kit.Internal("保存满意度评价失败")
  }
}

///|
pub fn Store::insert_reminder_log(
  self : Store,
  event_id : String,
  trigger_type : String,
  dialog_id : Int32,
  dialog_name : String,
  recipient_count : Int32,
  status : String,
  message_preview : String,
  error_detail : String,
  triggered_by_name : String,
) -> ReminderLogRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let h = @plugin_kit.sha256_hex(@utf8.encode("rem:\{event_id}:\{trigger_type}:\{now}"))
  let id = "rem_\{h[:12].to_owned()}"
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO reminder_logs (id, event_id, trigger_type, dialog_id, dialog_name, recipient_count, status, message_preview, error_detail, triggered_by_name, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(event_id),
    @sqlite3.Text(trigger_type),
    @sqlite3.Integer(dialog_id.to_int64()),
    @sqlite3.Text(dialog_name),
    @sqlite3.Integer(recipient_count.to_int64()),
    @sqlite3.Text(status),
    @sqlite3.Text(message_preview),
    @sqlite3.Text(error_detail),
    @sqlite3.Text(triggered_by_name),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  {
    id,
    event_id,
    trigger_type,
    dialog_id,
    dialog_name,
    recipient_count,
    status,
    message_preview,
    error_detail,
    triggered_by_name,
    created_at: now,
  }
}

///|
pub fn Store::list_reminder_logs(
  self : Store,
  event_id : String,
) -> Array[ReminderLogRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, event_id, trigger_type, dialog_id, dialog_name, recipient_count, status, message_preview, error_detail, triggered_by_name, created_at FROM reminder_logs WHERE event_id = ? ORDER BY created_at DESC LIMIT 30",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  let out : Array[ReminderLogRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      event_id: col_str(stmt, 1),
      trigger_type: col_str(stmt, 2),
      dialog_id: col_int(stmt, 3),
      dialog_name: col_str(stmt, 4),
      recipient_count: col_int(stmt, 5),
      status: col_str(stmt, 6),
      message_preview: col_str(stmt, 7),
      error_detail: col_str(stmt, 8),
      triggered_by_name: col_str(stmt, 9),
      created_at: col_int64(stmt, 10),
    })
  }
  out
}

///|
pub fn Store::list_events_pending_reminder(
  self : Store,
) -> Array[EventRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{EVENT_SELECT_COLS} FROM events WHERE status IN ('published', 'ongoing') AND reminder_hours > 0 AND reminded_at = 0",
  )
  defer finalize_stmt(stmt)
  let out : Array[EventRecord] = []
  while step_stmt(stmt) {
    out.push(read_event_row(stmt))
  }
  out
}

///|
pub fn Store::mark_event_reminded(
  self : Store,
  event_id : String,
  ts : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE events SET reminded_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Integer(ts), @sqlite3.Text(event_id)])
  let _ = step_stmt(stmt)
}

///|
/// Live welcome wall check-in feed (no phone/email PII exposed).
pub fn Store::list_wall_checkins(
  self : Store,
  event_id : String,
  since_ms~ : Int64 = 0L,
) -> Array[WallCheckinItem] raise @plugin_kit.ApiFail {
  let tt_colors : Map[String, String] = Map([])
  for tt in self.list_ticket_types(event_id) {
    tt_colors[tt.id] = tt.color
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, company, department, ticket_code, ticket_type_id, ticket_type_name, checked_in_at FROM registrations WHERE event_id = ? AND status = 'approved' AND checked_in = 1 AND checked_in_at > ? ORDER BY checked_in_at DESC LIMIT 80",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id), @sqlite3.Integer(since_ms)])
  let out : Array[WallCheckinItem] = []
  while step_stmt(stmt) {
    let tid = col_str(stmt, 5)
    out.push({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      company: col_str(stmt, 2),
      department: col_str(stmt, 3),
      ticket_code: col_str(stmt, 4),
      ticket_type_name: col_str(stmt, 6),
      ticket_type_color: tt_colors.get(tid).unwrap_or("#84C56A"),
      checked_in_at: col_int64(stmt, 7),
    })
  }
  out
}

///|
pub fn Store::list_lottery_draws(
  self : Store,
  event_id : String,
) -> Array[LotteryDrawRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, event_id, prize_name, draw_count, pool_mode, ticket_type_id, exclude_previous, winners_json, created_by, created_by_name, created_at FROM lottery_draws WHERE event_id = ? ORDER BY created_at DESC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  let out : Array[LotteryDrawRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      event_id: col_str(stmt, 1),
      prize_name: col_str(stmt, 2),
      draw_count: col_int(stmt, 3),
      pool_mode: col_str(stmt, 4),
      ticket_type_id: col_str(stmt, 5),
      exclude_previous: col_int(stmt, 6) != 0,
      winners: parse_winners_json(col_str(stmt, 7)),
      created_by: col_int(stmt, 8),
      created_by_name: col_str(stmt, 9),
      created_at: col_int64(stmt, 10),
    })
  }
  out
}

///|
pub fn Store::list_lottery_candidates(
  self : Store,
  event_id : String,
  pool_mode : String,
  ticket_type_id : String,
  exclude_previous : Bool,
) -> Array[LotteryWinner] raise @plugin_kit.ApiFail {
  let mode = valid_pool_mode(pool_mode)
  let excluded : Map[String, Bool] = Map([])
  if exclude_previous {
    for draw in self.list_lottery_draws(event_id) {
      for w in draw.winners {
        excluded[w.registration_id] = true
      }
    }
  }
  let regs = self.list_registrations(event_id, status="approved")
  let out : Array[LotteryWinner] = []
  for r in regs {
    if excluded.get(r.id).unwrap_or(false) {
      continue
    }
    if mode == "checked_in" && !r.checked_in {
      continue
    }
    if mode == "ticket_type" && ticket_type_id.trim().to_owned() != "" && r.ticket_type_id != ticket_type_id.trim().to_owned() {
      continue
    }
    out.push({
      registration_id: r.id,
      name: r.name,
      company: r.company,
      department: r.department,
      ticket_code: r.ticket_code,
      ticket_type_name: r.ticket_type_name,
    })
  }
  out
}

///|
pub async fn Store::execute_lottery_draw(
  self : Store,
  event_id : String,
  prize_name_raw : String,
  draw_count_raw : Int32,
  pool_mode_raw : String,
  ticket_type_id_raw : String,
  exclude_previous : Bool,
  operator_id : Int32,
  operator_name : String,
) -> (LotteryDrawRecord, Array[LotteryWinner]) raise @plugin_kit.ApiFail {
  let prize_name = prize_name_raw.trim().to_owned()
  if prize_name == "" {
    raise @plugin_kit.BadRequest("PRIZE_REQUIRED", "请填写奖项名称")
  }
  let draw_count = if draw_count_raw < 1 {
    1
  } else if draw_count_raw > 50 {
    50
  } else {
    draw_count_raw
  }
  let pool_mode = valid_pool_mode(pool_mode_raw)
  let ticket_type_id = ticket_type_id_raw.trim().to_owned()
  let candidates = self.list_lottery_candidates(
    event_id,
    pool_mode,
    ticket_type_id,
    exclude_previous,
  )
  if candidates.is_empty() {
    raise @plugin_kit.BadRequest(
      "NO_ELIGIBLE_CANDIDATES",
      "当前参与池中没有符合条件的候选参会人（可调整参与池或关闭防重复中奖）",
    )
  }
  // Fair Fisher-Yates shuffle using /dev/urandom bytes
  let pool = candidates.copy()
  let n = pool.length()
  let rand = @plugin_kit.random_bytes(n * 4)
  for i in 0..<(n - 1) {
    let idx = n - 1 - i
    let off = i * 4
    let r_val = (rand[off].to_int() << 24) |
      (rand[off + 1].to_int() << 16) |
      (rand[off + 2].to_int() << 8) |
      rand[off + 3].to_int()
    let positive = if r_val < 0 { -r_val } else { r_val }
    let j = positive % (idx + 1)
    let tmp = pool[idx]
    pool[idx] = pool[j]
    pool[j] = tmp
  }
  let actual = if draw_count < n { draw_count } else { n }
  let winners : Array[LotteryWinner] = []
  for i in 0..<actual {
    winners.push(pool[i])
  }
  let now = @plugin_kit.now_ms()
  let h = @plugin_kit.sha256_hex(@utf8.encode("lot:\{event_id}:\{prize_name}:\{now}"))
  let draw_id = "lot_\{h[:12].to_owned()}"
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO lottery_draws (id, event_id, prize_name, draw_count, pool_mode, ticket_type_id, exclude_previous, winners_json, created_by, created_by_name, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(draw_id),
    @sqlite3.Text(event_id),
    @sqlite3.Text(prize_name),
    @sqlite3.Integer(actual.to_int64()),
    @sqlite3.Text(pool_mode),
    @sqlite3.Text(ticket_type_id),
    @sqlite3.Integer(bool_to_i64(exclude_previous)),
    @sqlite3.Text(winners_to_json(winners).stringify()),
    @sqlite3.Integer(operator_id.to_int64()),
    @sqlite3.Text(operator_name),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  let record : LotteryDrawRecord = {
    id: draw_id,
    event_id,
    prize_name,
    draw_count: actual,
    pool_mode,
    ticket_type_id,
    exclude_previous,
    winners,
    created_by: operator_id,
    created_by_name: operator_name,
    created_at: now,
  }
  (record, candidates)
}

///|
pub fn Store::delete_lottery_draw(
  self : Store,
  event_id : String,
  draw_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM lottery_draws WHERE id = ? AND event_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(draw_id), @sqlite3.Text(event_id)])
  let _ = step_stmt(stmt)
}

///|
fn Store::build_export_rows(
  self : Store,
  ev : EventRecord,
) -> (Array[String], Array[Array[String]]) raise @plugin_kit.ApiFail {
  let regs = self.list_registrations(ev.id)
  let sessions = self.list_event_sessions(ev.id)
  let session_map : Map[String, String] = Map([])
  for s in sessions {
    session_map[s.id] = s.title
  }
  let feedbacks = self.list_feedbacks(ev.id)
  let fb_map : Map[String, FeedbackRecord] = Map([])
  for fb in feedbacks {
    fb_map[fb.registration_id] = fb
  }
  let header : Array[String] = [
    "姓名", "来源", "状态", "票种", "所选分会场", "同行人组号", "身份类型",
    "候补顺位", "电子票号", "邮箱", "手机号", "部门", "公司",
    "是否已签到", "签到时间(UTC)", "核销人", "满意度评分", "满意度建议",
    "备注", "报名时间(UTC)",
  ]
  for cf in ev.custom_fields {
    header.push(cf.label)
  }
  let rows : Array[Array[String]] = []
  for r in regs {
    let status_cn = match r.status {
      "approved" => "已通过"
      "waitlisted" => "候补中"
      "pending" => "待审核"
      "rejected" => "已拒绝"
      "cancelled" => "已取消"
      _ => r.status
    }
    let source_cn = if r.source == "internal" { "内部成员" } else { "外部公开" }
    let role_cn = if r.is_companion {
      "同行人(由\{r.registered_by_name}代报)"
    } else if r.group_code != "" {
      "主报名人"
    } else {
      "个人报名"
    }
    let ses_titles : Array[String] = []
    for sid in r.session_ids {
      ses_titles.push(session_map.get(sid).unwrap_or(sid))
    }
    let ci_str = if r.checked_in { "已签到" } else { "未签到" }
    let ci_time = if r.checked_in_at > 0L {
      @plugin_kit.format_iso_sec(r.checked_in_at / 1000L)
    } else {
      ""
    }
    let reg_time = if r.created_at > 0L {
      @plugin_kit.format_iso_sec(r.created_at / 1000L)
    } else {
      ""
    }
    let wl_str = if r.waitlist_position > 0 {
      r.waitlist_position.to_string()
    } else {
      ""
    }
    let (fb_rating, fb_comment) = match fb_map.get(r.id) {
      Some(fb) => ("\{fb.rating}星", fb.comment)
      None => ("", "")
    }
    let cols : Array[String] = [
      r.name,
      source_cn,
      status_cn,
      r.ticket_type_name,
      ses_titles.join(" / "),
      r.group_code,
      role_cn,
      wl_str,
      r.ticket_code,
      r.email,
      r.phone,
      r.department,
      r.company,
      ci_str,
      ci_time,
      r.checked_in_by_name,
      fb_rating,
      fb_comment,
      r.notes,
      reg_time,
    ]
    for cf in ev.custom_fields {
      cols.push(r.answers.get(cf.id).unwrap_or(""))
    }
    rows.push(cols)
  }
  (header, rows)
}

///|
pub fn Store::export_event_csv(
  self : Store,
  ev : EventRecord,
) -> String raise @plugin_kit.ApiFail {
  let (header, rows) = self.build_export_rows(ev)
  let buf = StringBuilder()
  buf.write_string(header.map(fn(s) { @plugin_kit.csv_escape(s) }).join(","))
  buf.write_string("\r\n")
  for row in rows {
    buf.write_string(row.map(fn(s) { @plugin_kit.csv_escape(s) }).join(","))
    buf.write_string("\r\n")
  }
  buf.to_string()
}

///|
fn xml_escape(s : String) -> String {
  let buf = StringBuilder()
  for ch in s {
    match ch {
      '&' => buf.write_string("&amp;")
      '<' => buf.write_string("&lt;")
      '>' => buf.write_string("&gt;")
      '"' => buf.write_string("&quot;")
      '\'' => buf.write_string("&apos;")
      _ => buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
fn write_xls_row(
  buf : StringBuilder,
  cols : Array[String],
  is_header~ : Bool = false,
) -> Unit {
  buf.write_string("<Row>")
  for c in cols {
    if is_header {
      buf.write_string("<Cell ss:StyleID=\"Header\"><Data ss:Type=\"String\">")
    } else {
      buf.write_string("<Cell><Data ss:Type=\"String\">")
    }
    buf.write_string(xml_escape(c))
    buf.write_string("</Data></Cell>")
  }
  buf.write_string("</Row>\n")
}

///|
/// Generates an Excel-compatible SpreadsheetML (.xls) workbook with Attendees + Lottery Winners sheets.
pub fn Store::export_event_xls(
  self : Store,
  ev : EventRecord,
) -> String raise @plugin_kit.ApiFail {
  let (header, rows) = self.build_export_rows(ev)
  let draws = self.list_lottery_draws(ev.id)
  let buf = StringBuilder()
  buf.write_string("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
  buf.write_string("<?mso-application progid=\"Excel.Sheet\"?>\n")
  buf.write_string("<Workbook xmlns=\"urn:schemas-microsoft-com:office:spreadsheet\" xmlns:ss=\"urn:schemas-microsoft-com:office:spreadsheet\">\n")
  buf.write_string("<Styles><Style ss:ID=\"Header\"><Font ss:Bold=\"1\"/><Interior ss:Color=\"#EDF6E8\" ss:Pattern=\"Solid\"/></Style></Styles>\n")
  buf.write_string("<Worksheet ss:Name=\"报名与签到名单\"><Table>\n")
  write_xls_row(buf, header, is_header=true)
  for row in rows {
    write_xls_row(buf, row)
  }
  buf.write_string("</Table></Worksheet>\n")

  buf.write_string("<Worksheet ss:Name=\"现场抽奖中奖名单\"><Table>\n")
  write_xls_row(
    buf,
    ["奖项名称", "中奖人姓名", "票种", "电子票号", "公司", "部门", "抽奖时间(UTC)", "操作人"],
    is_header=true,
  )
  for draw in draws {
    let dt = @plugin_kit.format_iso_sec(draw.created_at / 1000L)
    for w in draw.winners {
      write_xls_row(buf, [
        draw.prize_name,
        w.name,
        w.ticket_type_name,
        w.ticket_code,
        w.company,
        w.department,
        dt,
        draw.created_by_name,
      ])
    }
  }
  buf.write_string("</Table></Worksheet>\n</Workbook>\n")
  buf.to_string()
}

///|
pub fn Store::export_lottery_csv(
  self : Store,
  ev : EventRecord,
) -> String raise @plugin_kit.ApiFail {
  let draws = self.list_lottery_draws(ev.id)
  let buf = StringBuilder()
  let header = [
    "奖项名称", "中奖人姓名", "票种", "电子票号", "公司", "部门", "抽奖时间(UTC)", "操作人",
  ]
  buf.write_string(header.map(fn(s) { @plugin_kit.csv_escape(s) }).join(","))
  buf.write_string("\r\n")
  for draw in draws {
    let dt = @plugin_kit.format_iso_sec(draw.created_at / 1000L)
    for w in draw.winners {
      let cols = [
        draw.prize_name,
        w.name,
        w.ticket_type_name,
        w.ticket_code,
        w.company,
        w.department,
        dt,
        draw.created_by_name,
      ]
      buf.write_string(cols.map(fn(s) { @plugin_kit.csv_escape(s) }).join(","))
      buf.write_string("\r\n")
    }
  }
  buf.to_string()
}
