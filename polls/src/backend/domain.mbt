///|
/// Pure domain logic for Polls & Scheduling:
/// - Poll status & deadline evaluation
/// - Validation of poll creation, options, and votes (all 4 poll types)
/// - Statistical aggregation: percentage bars, schedule availability matrix & best-slot recommendation,
///   ranked-choice Borda scoring, department cross-tab with minimum-sample anonymity protection,
///   target participation progress, built-in templates, smart next-cycle reuse date shifting,
///   RFC 5545 .ics calendar generation, and UTF-8 BOM CSV statistics export.

///|
pub fn is_valid_poll_type(t : String) -> Bool {
  t == "schedule" || t == "single" || t == "multiple" || t == "ranked"
}

///|
pub fn is_valid_result_visibility(v : String) -> Bool {
  v == "always" || v == "after_vote" || v == "after_close"
}

///|
pub fn is_valid_public_mode(m : String) -> Bool {
  m == "vote" || m == "view"
}

///|
pub fn is_valid_schedule_choice(c : String) -> Bool {
  c == "available" || c == "maybe" || c == "unavailable"
}

///|
pub fn is_poll_expired(poll : PollRecord, now_ms : Int64) -> Bool {
  if poll.deadline_at == "" {
    return false
  }
  match @plugin_kit.parse_iso_to_ms(poll.deadline_at) {
    Some(dl) => now_ms >= dl
    None => false
  }
}

///|
pub fn effective_poll_status(poll : PollRecord, now_ms : Int64) -> String {
  if poll.status == "closed" {
    return "closed"
  }
  if is_poll_expired(poll, now_ms) {
    return "closed"
  }
  "open"
}

///|
/// Parse YYYY-MM-DD to UTC midnight ms (at 00:00:00 UTC).
pub fn parse_ymd_to_ms(ymd : String) -> Int64? {
  let parts = ymd.trim().to_owned().split("-").collect()
  if parts.length() != 3 {
    return None
  }
  let y = @string.parse_int(parts[0].to_owned()) catch { _ => return None }
  let m = @string.parse_int(parts[1].to_owned()) catch { _ => return None }
  let d = @string.parse_int(parts[2].to_owned()) catch { _ => return None }
  if y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31 {
    return None
  }
  Some(@plugin_kit.datetime_to_unix_ms(y, m, d))
}

///|
/// Parse HH:mm into (hour, minute).
pub fn parse_hm(hm : String) -> (Int32, Int32)? {
  let parts = hm.trim().to_owned().split(":").collect()
  if parts.length() < 2 {
    return None
  }
  let h = @string.parse_int(parts[0].to_owned()) catch { _ => return None }
  let m = @string.parse_int(parts[1].to_owned()) catch { _ => return None }
  if h < 0 || h > 23 || m < 0 || m > 59 {
    return None
  }
  Some((h, m))
}

///|
/// Parse & validate a poll creation payload.
pub fn parse_create_poll_input(
  body : Map[String, Json],
) -> PollCreateInput raise @plugin_kit.ApiFail {
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("MISSING_TITLE", "投票标题不能为空")
  }
  if title.length() > 140 {
    raise @plugin_kit.BadRequest("TITLE_TOO_LONG", "投票标题不能超过 140 个字符")
  }
  let description = json_str(body, "description", "").trim().to_owned()
  if description.length() > 2000 {
    raise @plugin_kit.BadRequest("DESC_TOO_LONG", "补充说明不能超过 2000 个字符")
  }
  let poll_type = json_str(body, "pollType", "single").trim().to_owned().to_lower()
  if !is_valid_poll_type(poll_type) {
    raise @plugin_kit.BadRequest(
      "INVALID_POLL_TYPE",
      "不支持的投票类型，仅支持 schedule / single / multiple / ranked",
    )
  }
  let anonymous = json_bool(body, "anonymous", false)
  let result_visibility = json_str(body, "resultVisibility", "always")
    .trim()
    .to_owned()
    .to_lower()
  if !is_valid_result_visibility(result_visibility) {
    raise @plugin_kit.BadRequest(
      "INVALID_VISIBILITY",
      "结果可见性仅支持 always / after_vote / after_close",
    )
  }
  let allow_change_vote = json_bool(body, "allowChangeVote", true)
  let allow_add_option = (poll_type == "single" || poll_type == "multiple") &&
    json_bool(body, "allowAddOption", false)
  let public_enabled = json_bool(body, "publicEnabled", false)
  let public_mode = json_str(body, "publicMode", "vote")
    .trim()
    .to_owned()
    .to_lower()
  if !is_valid_public_mode(public_mode) {
    raise @plugin_kit.BadRequest(
      "INVALID_PUBLIC_MODE",
      "公开链接模式仅支持 vote / view",
    )
  }
  let target_user_ids = json_int_array(body, "targetUserIds")

  let deadline_raw = json_str(body, "deadlineAt", "").trim().to_owned()
  let deadline_at = if deadline_raw == "" {
    ""
  } else {
    match @plugin_kit.parse_iso_to_ms(deadline_raw) {
      Some(ms) => @plugin_kit.format_iso_ms(ms)
      None =>
        raise @plugin_kit.BadRequest(
          "INVALID_DEADLINE",
          "截止时间格式无效，请使用 ISO-8601 格式",
        )
    }
  }

  let raw_options = match body.get("options") {
    Some(Array(arr)) => arr
    _ => []
  }
  let options : Array[OptionInput] = []
  for item in raw_options {
    if item is Object(om) {
      let opt_id = json_str(om, "id", "").trim().to_owned()
      let mut label = json_str(om, "label", "").trim().to_owned()
      let opt_desc = json_str(om, "description", "").trim().to_owned()
      let slot_date = json_str(om, "slotDate", "").trim().to_owned()
      let start_time = json_str(om, "startTime", "").trim().to_owned()
      let end_time = json_str(om, "endTime", "").trim().to_owned()
      if poll_type == "schedule" {
        if slot_date == "" || start_time == "" {
          raise @plugin_kit.BadRequest(
            "INVALID_SCHEDULE_SLOT",
            "约时候选时段必须填写日期和开始时间",
          )
        }
        if label == "" {
          label = if end_time != "" {
            "\{slot_date} \{start_time}-\{end_time}"
          } else {
            "\{slot_date} \{start_time}"
          }
        }
      } else if label == "" {
        continue
      }
      if label.length() > 160 {
        raise @plugin_kit.BadRequest(
          "OPTION_TOO_LONG",
          "单个选项不能超过 160 个字符",
        )
      }
      options.push({
        id: opt_id,
        label,
        description: opt_desc,
        slot_date,
        start_time,
        end_time,
      })
    }
  }
  if options.length() < 2 {
    raise @plugin_kit.BadRequest("TOO_FEW_OPTIONS", "至少需要设置 2 个候选项")
  }
  if options.length() > 40 {
    raise @plugin_kit.BadRequest("TOO_MANY_OPTIONS", "候选项数量不能超过 40 个")
  }

  let mut min_choices = json_int(body, "minChoices", 1)
  let mut max_choices = json_int(body, "maxChoices", 0)
  if poll_type == "multiple" {
    if min_choices < 1 {
      min_choices = 1
    }
    if min_choices > options.length() {
      min_choices = options.length()
    }
    if max_choices < 0 {
      max_choices = 0
    }
    if max_choices > 0 && max_choices < min_choices {
      raise @plugin_kit.BadRequest(
        "INVALID_CHOICE_RANGE",
        "最多可选数不能小于最少必选数",
      )
    }
    if max_choices > options.length() && !allow_add_option {
      max_choices = options.length()
    }
  } else {
    min_choices = 1
    max_choices = 1
  }

  {
    title,
    description,
    poll_type,
    anonymous,
    result_visibility,
    allow_change_vote,
    allow_add_option,
    min_choices,
    max_choices,
    deadline_at,
    public_enabled,
    public_mode,
    target_user_ids,
    options,
  }
}

///|
/// Parse & validate a vote submission against the poll rules and available options.
pub fn parse_and_validate_vote(
  poll : PollRecord,
  options : Array[PollOption],
  body : Map[String, Json],
) -> VoteInput raise @plugin_kit.ApiFail {
  let valid_ids : Map[String, Bool] = Map([])
  for opt in options {
    valid_ids[opt.id] = true
  }
  let note = json_str(body, "note", "").trim().to_owned()
  if note.length() > 300 {
    raise @plugin_kit.BadRequest("NOTE_TOO_LONG", "备注不能超过 300 个字符")
  }

  if poll.poll_type == "single" {
    let raw = json_str_array(body, "selectedOptionIds")
    let selected : Array[String] = []
    if raw.is_empty() {
      let single_id = json_str(body, "optionId", "").trim().to_owned()
      if single_id != "" {
        selected.push(single_id)
      }
    } else {
      for id in raw {
        if !selected.contains(id) {
          selected.push(id)
        }
      }
    }
    if selected.length() != 1 {
      raise @plugin_kit.BadRequest("INVALID_SINGLE_CHOICE", "单选投票必须且只能选择 1 个选项")
    }
    if !valid_ids.contains(selected[0]) {
      raise @plugin_kit.BadRequest("INVALID_OPTION", "所选选项不存在")
    }
    return {
      selected_option_ids: selected,
      ranked_option_ids: [],
      schedule_choices: Map([]),
      note,
    }
  }

  if poll.poll_type == "multiple" {
    let raw = json_str_array(body, "selectedOptionIds")
    let selected : Array[String] = []
    for id in raw {
      if !valid_ids.contains(id) {
        raise @plugin_kit.BadRequest("INVALID_OPTION", "包含无效的选项 ID")
      }
      if !selected.contains(id) {
        selected.push(id)
      }
    }
    let min_c = if poll.min_choices < 1 { 1 } else { poll.min_choices }
    if selected.length() < min_c {
      raise @plugin_kit.BadRequest(
        "TOO_FEW_CHOICES",
        "至少需要选择 \{min_c} 个选项",
      )
    }
    if poll.max_choices > 0 && selected.length() > poll.max_choices {
      raise @plugin_kit.BadRequest(
        "TOO_MANY_CHOICES",
        "最多只能选择 \{poll.max_choices} 个选项",
      )
    }
    return {
      selected_option_ids: selected,
      ranked_option_ids: [],
      schedule_choices: Map([]),
      note,
    }
  }

  if poll.poll_type == "ranked" {
    let raw = json_str_array(body, "rankedOptionIds")
    let ranked : Array[String] = []
    for id in raw {
      if !valid_ids.contains(id) {
        raise @plugin_kit.BadRequest("INVALID_OPTION", "排序列表包含无效的选项 ID")
      }
      if !ranked.contains(id) {
        ranked.push(id)
      }
    }
    if ranked.is_empty() {
      raise @plugin_kit.BadRequest("EMPTY_RANKING", "请至少为 1 个选项排序")
    }
    return {
      selected_option_ids: [],
      ranked_option_ids: ranked,
      schedule_choices: Map([]),
      note,
    }
  }

  // schedule matrix
  let raw_map = json_str_map(body, "scheduleChoices")
  let cleaned : Map[String, String] = Map([])
  let mut marked_count : Int32 = 0
  for opt in options {
    match raw_map.get(opt.id) {
      Some(val) => {
        let low = val.to_lower()
        if !is_valid_schedule_choice(low) {
          raise @plugin_kit.BadRequest(
            "INVALID_SCHEDULE_CHOICE",
            "时间矩阵状态仅支持 available / maybe / unavailable",
          )
        }
        cleaned[opt.id] = low
        marked_count += 1
      }
      None => ()
    }
  }
  if marked_count == 0 {
    raise @plugin_kit.BadRequest(
      "EMPTY_SCHEDULE",
      "请至少标记 1 个候选时间段的空闲状态",
    )
  }
  {
    selected_option_ids: [],
    ranked_option_ids: [],
    schedule_choices: cleaned,
    note,
  }
}

///|
/// Determine whether results are visible to the current viewer.
pub fn check_results_visibility(
  poll : PollRecord,
  now_ms : Int64,
  has_voted : Bool,
  is_creator_or_admin : Bool,
) -> (Bool, String) {
  let eff_status = effective_poll_status(poll, now_ms)
  if eff_status == "closed" {
    return (true, "")
  }
  if poll.result_visibility == "always" {
    return (true, "")
  }
  if poll.result_visibility == "after_vote" {
    if has_voted || is_creator_or_admin {
      return (true, "")
    }
    return (false, "after_vote")
  }
  // after_close: strictly sealed until closed or deadline reached
  (false, "after_close")
}

///|
fn round1(v : Double) -> Double {
  let scaled = (v * 10.0 + 0.5).to_int()
  scaled.to_double() / 10.0
}

///|
/// Compute target participation completion summary.
/// Note: Even in anonymous mode, this ONLY exposes completion status (who has completed vs pending),
/// NEVER linking any user to their vote choices or timestamps.
pub fn compute_participation_summary(
  poll : PollRecord,
  votes : Array[VoteRecord],
) -> ParticipationSummary {
  let voted_uids : Map[Int32, Bool] = Map([])
  for v in votes {
    if v.voter_type == "user" && v.user_id > 0 {
      voted_uids[v.user_id] = true
    }
  }
  let voted_targets : Array[Int32] = []
  let pending_targets : Array[Int32] = []
  for uid in poll.target_user_ids {
    if uid <= 0 {
      continue
    }
    if voted_uids.contains(uid) {
      voted_targets.push(uid)
    } else {
      pending_targets.push(uid)
    }
  }
  let target_count = voted_targets.length() + pending_targets.length()
  let rate = if target_count > 0 {
    round1(voted_targets.length().to_double() * 100.0 / target_count.to_double())
  } else {
    0.0
  }
  {
    target_count,
    voted_target_count: voted_targets.length(),
    pending_target_count: pending_targets.length(),
    completion_rate: rate,
    voted_target_user_ids: voted_targets,
    pending_target_user_ids: pending_targets,
  }
}

///|
/// Compute department × option cross-tab breakdown.
/// In anonymous mode, any department bucket with < MIN_ANON_DEPT_SAMPLE voters is merged
/// into an anonymized bucket (and suppressed if still < MIN_ANON_DEPT_SAMPLE) to prevent
/// single-person department re-identification.
pub fn compute_department_breakdown(
  poll : PollRecord,
  options : Array[PollOption],
  votes : Array[VoteRecord],
) -> Array[DepartmentStatRow] {
  if votes.is_empty() {
    return []
  }
  let dept_order : Array[String] = []
  let dept_voters : Map[String, Int32] = Map([])
  let dept_opt_counts : Map[String, Map[String, Int32]] = Map([])
  let opt_count = options.length()

  for v in votes {
    let raw_dept = v.department_name.trim().to_owned()
    let dept = if raw_dept != "" {
      raw_dept
    } else if v.voter_type == "guest" {
      "外部访客"
    } else {
      "未分配部门"
    }
    if !dept_voters.contains(dept) {
      dept_order.push(dept)
      dept_voters[dept] = 0
      let init_map : Map[String, Int32] = Map([])
      for o in options {
        init_map[o.id] = 0
      }
      dept_opt_counts[dept] = init_map
    }
    dept_voters[dept] = dept_voters.get(dept).unwrap_or(0) + 1
    let omap = dept_opt_counts.get(dept).unwrap()

    if poll.poll_type == "single" || poll.poll_type == "multiple" {
      for oid in v.selected_option_ids {
        if omap.contains(oid) {
          omap[oid] = omap.get(oid).unwrap_or(0) + 1
        }
      }
    } else if poll.poll_type == "schedule" {
      for o in options {
        match v.schedule_choices.get(o.id) {
          Some("available") | Some("maybe") =>
            omap[o.id] = omap.get(o.id).unwrap_or(0) + 1
          _ => ()
        }
      }
    } else if poll.poll_type == "ranked" {
      // Accumulate Borda points per department
      let mut idx : Int32 = 0
      for oid in v.ranked_option_ids {
        let pts = opt_count - idx
        if pts > 0 && omap.contains(oid) {
          omap[oid] = omap.get(oid).unwrap_or(0) + pts
        }
        idx += 1
      }
    }
  }

  let rows : Array[DepartmentStatRow] = []
  if !poll.anonymous {
    for dept in dept_order {
      rows.push({
        department: dept,
        voter_count: dept_voters.get(dept).unwrap_or(0),
        suppressed: false,
        option_counts: dept_opt_counts.get(dept).unwrap_or(Map([])),
      })
    }
    return rows
  }

  // Anonymous mode: enforce minimum sample size protection
  let mut other_voters : Int32 = 0
  let other_counts : Map[String, Int32] = Map([])
  for o in options {
    other_counts[o.id] = 0
  }
  for dept in dept_order {
    let vc = dept_voters.get(dept).unwrap_or(0)
    let omap = dept_opt_counts.get(dept).unwrap_or(Map([]))
    if vc >= MIN_ANON_DEPT_SAMPLE {
      rows.push({
        department: dept,
        voter_count: vc,
        suppressed: false,
        option_counts: omap,
      })
    } else {
      other_voters += vc
      for o in options {
        other_counts[o.id] = other_counts.get(o.id).unwrap_or(0) +
          omap.get(o.id).unwrap_or(0)
      }
    }
  }
  if other_voters > 0 {
    if other_voters >= MIN_ANON_DEPT_SAMPLE {
      rows.push({
        department: "其他部门（合并汇总）",
        voter_count: other_voters,
        suppressed: false,
        option_counts: other_counts,
      })
    } else {
      // Even merged bucket has < 2 voters -> suppress cell counts to prevent leakage
      rows.push({
        department: "其他部门（样本保护）",
        voter_count: other_voters,
        suppressed: true,
        option_counts: Map([]),
      })
    }
  }
  rows
}

///|
/// Compute complete poll statistics while enforcing result visibility & strict anonymization.
pub fn compute_poll_stats(
  poll : PollRecord,
  options : Array[PollOption],
  votes : Array[VoteRecord],
  now_ms : Int64,
  has_voted : Bool,
  is_creator_or_admin : Bool,
) -> PollStats {
  let total_voters = votes.length()
  let participation = compute_participation_summary(poll, votes)
  let (visible, hidden_reason) = check_results_visibility(
    poll, now_ms, has_voted, is_creator_or_admin,
  )
  if !visible {
    return {
      total_voters,
      results_visible: false,
      results_hidden_reason: hidden_reason,
      recommended_option_ids: [],
      option_stats: [],
      participants: [],
      department_breakdown: [],
      participation,
    }
  }

  let opt_count = options.length()
  let vote_counts : Map[String, Int32] = Map([])
  let avail_counts : Map[String, Int32] = Map([])
  let maybe_counts : Map[String, Int32] = Map([])
  let unavail_counts : Map[String, Int32] = Map([])
  let borda_scores : Map[String, Int32] = Map([])
  let first_choices : Map[String, Int32] = Map([])
  let rank_sums : Map[String, Int32] = Map([])
  let rank_counts : Map[String, Int32] = Map([])
  let opt_voters : Map[String, Array[VoterDisplay]] = Map([])

  for opt in options {
    vote_counts[opt.id] = 0
    avail_counts[opt.id] = 0
    maybe_counts[opt.id] = 0
    unavail_counts[opt.id] = 0
    borda_scores[opt.id] = 0
    first_choices[opt.id] = 0
    rank_sums[opt.id] = 0
    rank_counts[opt.id] = 0
    opt_voters[opt.id] = []
  }

  let participants : Array[ParticipantRow] = []
  let mut anon_seq : Int32 = 0

  for v in votes {
    anon_seq += 1
    if poll.poll_type == "single" || poll.poll_type == "multiple" {
      for oid in v.selected_option_ids {
        if vote_counts.contains(oid) {
          vote_counts[oid] = vote_counts.get(oid).unwrap_or(0) + 1
          if !poll.anonymous {
            match opt_voters.get(oid) {
              Some(arr) =>
                arr.push({
                  user_id: v.user_id,
                  voter_type: v.voter_type,
                  name: v.voter_name,
                  avatar: v.voter_avatar,
                  choice: "selected",
                  note: v.note,
                  updated_at: v.updated_at,
                })
              None => ()
            }
          }
        }
      }
    } else if poll.poll_type == "schedule" {
      for opt in options {
        let oid = opt.id
        match v.schedule_choices.get(oid) {
          Some(st) => {
            if st == "available" {
              avail_counts[oid] = avail_counts.get(oid).unwrap_or(0) + 1
              vote_counts[oid] = vote_counts.get(oid).unwrap_or(0) + 1
            } else if st == "maybe" {
              maybe_counts[oid] = maybe_counts.get(oid).unwrap_or(0) + 1
              vote_counts[oid] = vote_counts.get(oid).unwrap_or(0) + 1
            } else if st == "unavailable" {
              unavail_counts[oid] = unavail_counts.get(oid).unwrap_or(0) + 1
            }
            if !poll.anonymous {
              match opt_voters.get(oid) {
                Some(arr) =>
                  arr.push({
                    user_id: v.user_id,
                    voter_type: v.voter_type,
                    name: v.voter_name,
                    avatar: v.voter_avatar,
                    choice: st,
                    note: v.note,
                    updated_at: v.updated_at,
                  })
                None => ()
              }
            }
          }
          None => ()
        }
      }
    } else if poll.poll_type == "ranked" {
      let mut idx : Int32 = 0
      for oid in v.ranked_option_ids {
        let rank_num = idx + 1
        let pts = opt_count - idx
        if pts > 0 && borda_scores.contains(oid) {
          borda_scores[oid] = borda_scores.get(oid).unwrap_or(0) + pts
          rank_sums[oid] = rank_sums.get(oid).unwrap_or(0) + rank_num
          rank_counts[oid] = rank_counts.get(oid).unwrap_or(0) + 1
          vote_counts[oid] = vote_counts.get(oid).unwrap_or(0) + 1
          if idx == 0 {
            first_choices[oid] = first_choices.get(oid).unwrap_or(0) + 1
          }
          if !poll.anonymous {
            match opt_voters.get(oid) {
              Some(arr) =>
                arr.push({
                  user_id: v.user_id,
                  voter_type: v.voter_type,
                  name: v.voter_name,
                  avatar: v.voter_avatar,
                  choice: "#\{rank_num}",
                  note: v.note,
                  updated_at: v.updated_at,
                })
              None => ()
            }
          }
        }
        idx += 1
      }
    }

    // Strict anonymization: strip ALL identifying fields (including department) on individual rows
    if poll.anonymous {
      participants.push({
        voter_id: "anon_\{anon_seq}",
        user_id: 0,
        voter_type: "anonymous",
        name: "匿名参与者 #\{anon_seq}",
        avatar: "",
        department_name: "",
        selected_option_ids: v.selected_option_ids,
        ranked_option_ids: v.ranked_option_ids,
        schedule_choices: v.schedule_choices,
        note: v.note,
        updated_at: v.updated_at,
      })
    } else {
      participants.push({
        voter_id: if v.voter_type == "user" {
          "u:\{v.user_id}"
        } else {
          "g:\{anon_seq}"
        },
        user_id: v.user_id,
        voter_type: v.voter_type,
        name: v.voter_name,
        avatar: v.voter_avatar,
        department_name: v.department_name,
        selected_option_ids: v.selected_option_ids,
        ranked_option_ids: v.ranked_option_ids,
        schedule_choices: v.schedule_choices,
        note: v.note,
        updated_at: v.updated_at,
      })
    }
  }

  // Schedule best-slot recommendation (weighted score = available * 2 + maybe)
  let recommended_ids : Array[String] = []
  if poll.poll_type == "schedule" && total_voters > 0 {
    let mut best_score : Int32 = -1
    let mut best_avail : Int32 = -1
    for opt in options {
      let a = avail_counts.get(opt.id).unwrap_or(0)
      let m = maybe_counts.get(opt.id).unwrap_or(0)
      let sc = a * 2 + m
      if sc > best_score || (sc == best_score && a > best_avail) {
        best_score = sc
        best_avail = a
      }
    }
    if best_score > 0 {
      for opt in options {
        let a = avail_counts.get(opt.id).unwrap_or(0)
        let m = maybe_counts.get(opt.id).unwrap_or(0)
        let sc = a * 2 + m
        if sc == best_score && a == best_avail {
          recommended_ids.push(opt.id)
        }
      }
    }
  }

  let mut max_borda : Int32 = 0
  if poll.poll_type == "ranked" {
    for opt in options {
      let bs = borda_scores.get(opt.id).unwrap_or(0)
      if bs > max_borda {
        max_borda = bs
      }
    }
  }

  let rank_positions : Map[String, Int32] = Map([])
  if poll.poll_type == "ranked" {
    for opt in options {
      let s1 = borda_scores.get(opt.id).unwrap_or(0)
      let f1 = first_choices.get(opt.id).unwrap_or(0)
      let mut better : Int32 = 0
      for other in options {
        if other.id == opt.id {
          continue
        }
        let s2 = borda_scores.get(other.id).unwrap_or(0)
        let f2 = first_choices.get(other.id).unwrap_or(0)
        if s2 > s1 || (s2 == s1 && f2 > f1) {
          better += 1
        }
      }
      rank_positions[opt.id] = better + 1
    }
  }

  let option_stats : Array[OptionStat] = []
  for opt in options {
    let oid = opt.id
    let vc = vote_counts.get(oid).unwrap_or(0)
    let ac = avail_counts.get(oid).unwrap_or(0)
    let mc = maybe_counts.get(oid).unwrap_or(0)
    let uc = unavail_counts.get(oid).unwrap_or(0)
    let sc = ac * 2 + mc
    let bs = borda_scores.get(oid).unwrap_or(0)
    let fc = first_choices.get(oid).unwrap_or(0)
    let rc = rank_counts.get(oid).unwrap_or(0)
    let rs = rank_sums.get(oid).unwrap_or(0)
    let avg_r = if rc > 0 {
      round1(rs.to_double() / rc.to_double())
    } else {
      0.0
    }
    let pct = if total_voters == 0 {
      0.0
    } else if poll.poll_type == "schedule" {
      round1(sc.to_double() * 100.0 / (total_voters * 2).to_double())
    } else if poll.poll_type == "ranked" {
      if max_borda > 0 {
        round1(bs.to_double() * 100.0 / max_borda.to_double())
      } else {
        0.0
      }
    } else {
      round1(vc.to_double() * 100.0 / total_voters.to_double())
    }

    option_stats.push({
      option_id: oid,
      vote_count: vc,
      percentage: pct,
      available_count: ac,
      maybe_count: mc,
      unavailable_count: uc,
      schedule_score: sc,
      is_recommended: recommended_ids.contains(oid),
      borda_score: bs,
      first_choice_count: fc,
      rank_count: rc,
      avg_rank: avg_r,
      rank_position: rank_positions.get(oid).unwrap_or(0),
      voters: opt_voters.get(oid).unwrap_or([]),
    })
  }

  let department_breakdown = compute_department_breakdown(poll, options, votes)

  {
    total_voters,
    results_visible: true,
    results_hidden_reason: "",
    recommended_option_ids: recommended_ids,
    option_stats,
    participants,
    department_breakdown,
    participation,
  }
}

///|
/// Built-in 5 high-frequency business templates with dynamic upcoming dates for schedule matrix.
pub fn builtin_poll_templates(now_ms : Int64) -> Array[PollTemplate] {
  let day_ms : Int64 = 86_400_000L
  let d1 = @plugin_kit.format_date_utc(now_ms + 1L * day_ms)
  let d2 = @plugin_kit.format_date_utc(now_ms + 2L * day_ms)
  let d3 = @plugin_kit.format_date_utc(now_ms + 3L * day_ms)
  [
    {
      id: "tpl_builtin_weekly_schedule",
      name: "周会约时矩阵",
      description: "预设未来 3 天 5 个高频会议空档，快速汇总全员空闲并锁定会议时间。",
      poll_type: "schedule",
      anonymous: false,
      result_visibility: "always",
      allow_change_vote: true,
      allow_add_option: false,
      min_choices: 1,
      max_choices: 1,
      options: [
        { id: "", label: "\{d1} 10:00-11:00", description: "线上会议室", slot_date: d1, start_time: "10:00", end_time: "11:00" },
        { id: "", label: "\{d1} 15:00-16:00", description: "会议室 A", slot_date: d1, start_time: "15:00", end_time: "16:00" },
        { id: "", label: "\{d2} 10:00-11:00", description: "会议室 A", slot_date: d2, start_time: "10:00", end_time: "11:00" },
        { id: "", label: "\{d2} 14:30-15:30", description: "线上 + 线下同步", slot_date: d2, start_time: "14:30", end_time: "15:30" },
        { id: "", label: "\{d3} 10:30-11:30", description: "线上会议室", slot_date: d3, start_time: "10:30", end_time: "11:30" },
      ],
      builtin: true,
      created_by: 0,
      created_by_name: "系统预置",
      created_at: 0L,
    },
    {
      id: "tpl_builtin_team_dinner",
      name: "团队聚餐选店",
      description: "多选 1~3 家心仪餐厅，并允许大家现场补充推荐新店。",
      poll_type: "multiple",
      anonymous: false,
      result_visibility: "always",
      allow_change_vote: true,
      allow_add_option: true,
      min_choices: 1,
      max_choices: 3,
      options: [
        { id: "", label: "潮汕牛肉火锅", description: "清淡鲜香，适合多人围炉", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "川湘融合小馆", description: "下饭热闹，口味丰富", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "炭火烤肉 / 日料放题", description: "氛围轻松，适合庆功聚餐", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "粤式茶餐厅 / 江南私房菜", description: "老少皆宜，环境安静好聊", slot_date: "", start_time: "", end_time: "" },
      ],
      builtin: true,
      created_by: 0,
      created_by_name: "系统预置",
      created_at: 0L,
    },
    {
      id: "tpl_builtin_outing_ranked",
      name: "团建方案排序",
      description: "按个人偏好对备选方案排序，Borda 计分制公平决出团队最满意方案。",
      poll_type: "ranked",
      anonymous: false,
      result_visibility: "always",
      allow_change_vote: true,
      allow_add_option: false,
      min_choices: 1,
      max_choices: 1,
      options: [
        { id: "", label: "近郊山野露营与轻徒步", description: "自然风光、烧烤与桌游", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "温泉度假村两日休闲", description: "放松疗愈、自由行程", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "城市探店 + 密室/剧本杀", description: "当日往返、零舟车劳顿", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "海滨/湖畔骑行与帆船体验", description: "户外运动与团队协作", slot_date: "", start_time: "", end_time: "" },
      ],
      builtin: true,
      created_by: 0,
      created_by_name: "系统预置",
      created_at: 0L,
    },
    {
      id: "tpl_builtin_anon_survey",
      name: "匿名满意度调研",
      description: "严格匿名且截止后公开统计，真实收集团队对流程、节奏或活动的反馈。",
      poll_type: "single",
      anonymous: true,
      result_visibility: "after_close",
      allow_change_vote: true,
      allow_add_option: false,
      min_choices: 1,
      max_choices: 1,
      options: [
        { id: "", label: "非常满意（5 分）", description: "超出预期，建议保持并推广", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "比较满意（4 分）", description: "整体顺畅，偶有小细节可优化", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "一般（3 分）", description: "基本达标，仍有明显提升空间", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "不太满意（2 分）", description: "存在痛点，希望尽快改进", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "非常不满意（1 分）", description: "急需复盘并调整方案", slot_date: "", start_time: "", end_time: "" },
      ],
      builtin: true,
      created_by: 0,
      created_by_name: "系统预置",
      created_at: 0L,
    },
    {
      id: "tpl_builtin_techtalk_topics",
      name: "技术分享选题征集",
      description: "征集下期团队内部分享主题，支持每人选 1~3 项并自由补充新选题。",
      poll_type: "multiple",
      anonymous: false,
      result_visibility: "always",
      allow_change_vote: true,
      allow_add_option: true,
      min_choices: 1,
      max_choices: 3,
      options: [
        { id: "", label: "AI 工具链与工程提效实战", description: "代码审查、自动化测试与知识沉淀", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "高可用架构与性能调优复盘", description: "真实线上案例与压测数据拆解", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "前端交互体验与无障碍设计规范", description: "动效细节、深浅色与多端响应式", slot_date: "", start_time: "", end_time: "" },
        { id: "", label: "研发协作与项目管理最佳实践", description: "需求拆分、节奏控制与复盘机制", slot_date: "", start_time: "", end_time: "" },
      ],
      builtin: true,
      created_by: 0,
      created_by_name: "系统预置",
      created_at: 0L,
    },
  ]
}

///|
/// Build a smart next-cycle reuse draft from an existing poll.
/// - For `schedule` polls: shifts all slot dates forward by whole-week (7-day) cycles
///   so the earliest slot is strictly in the future (>= tomorrow) while preserving weekday alignment;
///   if already in the future, advances by +7 days for the next cycle.
/// - For `deadlineAt`: if present, shifts forward by the same week-cycle multiples until strictly
///   in the future (at least +24h from now).
pub fn build_reuse_draft(
  poll : PollRecord,
  options : Array[PollOption],
  now_ms : Int64,
) -> PollCreateInput {
  let day_ms : Int64 = 86_400_000L
  let week_ms : Int64 = 7L * day_ms
  let tomorrow_ymd = @plugin_kit.format_date_utc(now_ms + day_ms)
  let tomorrow_ms = parse_ymd_to_ms(tomorrow_ymd).unwrap_or(now_ms + day_ms)

  let mut shift_ms : Int64 = 0L
  if poll.poll_type == "schedule" {
    let mut earliest_slot_ms : Int64 = 0L
    let mut has_slot = false
    for opt in options {
      if parse_ymd_to_ms(opt.slot_date) is Some(ms) {
        if !has_slot || ms < earliest_slot_ms {
          earliest_slot_ms = ms
          has_slot = true
        }
      }
    }
    if has_slot {
      if earliest_slot_ms < tomorrow_ms {
        let diff = tomorrow_ms - earliest_slot_ms
        let weeks = (diff + week_ms - 1L) / week_ms
        shift_ms = weeks * week_ms
      } else {
        // Already future -> advance one weekly cycle
        shift_ms = week_ms
      }
    }
  }

  let new_options : Array[OptionInput] = []
  for opt in options {
    if poll.poll_type == "schedule" && shift_ms > 0L {
      match parse_ymd_to_ms(opt.slot_date) {
        Some(old_ms) => {
          let new_date = @plugin_kit.format_date_utc(old_ms + shift_ms)
          let new_label = if opt.label.contains(opt.slot_date) {
            if opt.end_time != "" {
              "\{new_date} \{opt.start_time}-\{opt.end_time}"
            } else {
              "\{new_date} \{opt.start_time}"
            }
          } else {
            opt.label
          }
          new_options.push({
            id: "",
            label: new_label,
            description: opt.description,
            slot_date: new_date,
            start_time: opt.start_time,
            end_time: opt.end_time,
          })
        }
        None =>
          new_options.push({
            id: "",
            label: opt.label,
            description: opt.description,
            slot_date: opt.slot_date,
            start_time: opt.start_time,
            end_time: opt.end_time,
          })
      }
    } else {
      new_options.push({
        id: "",
        label: opt.label,
        description: opt.description,
        slot_date: opt.slot_date,
        start_time: opt.start_time,
        end_time: opt.end_time,
      })
    }
  }

  let new_deadline = if poll.deadline_at == "" {
    ""
  } else {
    match @plugin_kit.parse_iso_to_ms(poll.deadline_at) {
      Some(dl_ms) => {
        let mut shifted = if shift_ms > 0L { dl_ms + shift_ms } else { dl_ms }
        let min_future = now_ms + day_ms
        if shifted < min_future {
          let diff = min_future - shifted
          let weeks = (diff + week_ms - 1L) / week_ms
          shifted = shifted + weeks * week_ms
        }
        @plugin_kit.format_iso_ms(shifted)
      }
      None => ""
    }
  }

  {
    title: poll.title,
    description: poll.description,
    poll_type: poll.poll_type,
    anonymous: poll.anonymous,
    result_visibility: poll.result_visibility,
    allow_change_vote: poll.allow_change_vote,
    allow_add_option: poll.allow_add_option,
    min_choices: poll.min_choices,
    max_choices: poll.max_choices,
    deadline_at: new_deadline,
    public_enabled: poll.public_enabled,
    public_mode: poll.public_mode,
    target_user_ids: poll.target_user_ids,
    options: new_options,
  }
}

///|
pub fn reuse_draft_to_json(draft : PollCreateInput) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["title"] = Json::string(draft.title)
  obj["description"] = Json::string(draft.description)
  obj["pollType"] = Json::string(draft.poll_type)
  obj["anonymous"] = Json::boolean(draft.anonymous)
  obj["resultVisibility"] = Json::string(draft.result_visibility)
  obj["allowChangeVote"] = Json::boolean(draft.allow_change_vote)
  obj["allowAddOption"] = Json::boolean(draft.allow_add_option)
  obj["minChoices"] = Json::number(draft.min_choices.to_double())
  obj["maxChoices"] = Json::number(draft.max_choices.to_double())
  obj["deadlineAt"] = Json::string(draft.deadline_at)
  obj["publicEnabled"] = Json::boolean(draft.public_enabled)
  obj["publicMode"] = Json::string(draft.public_mode)
  obj["targetUserIds"] = Json::array(
    draft.target_user_ids.map(id => Json::number(id.to_double())),
  )
  obj["options"] = Json::array(draft.options.map(o => o.to_json()))
  Json::object(obj)
}

///|
/// Escape text per RFC 5545 Section 3.3.11 (backslash, comma, semicolon, newline).
fn ics_escape(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw {
    if ch == '\\' {
      buf.write_string("\\\\")
    } else if ch == ',' {
      buf.write_string("\\,")
    } else if ch == ';' {
      buf.write_string("\\;")
    } else if ch == '\n' {
      buf.write_string("\\n")
    } else if ch == '\r' {
      ()
    } else {
      buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
fn format_ics_utc(ms : Int64) -> String {
  let dt = @plugin_kit.unix_ms_to_datetime(ms)
  "\{dt.year}\{pad2(dt.month)}\{pad2(dt.day)}T\{pad2(dt.hour)}\{pad2(dt.minute)}\{pad2(dt.second)}Z"
}

///|
/// Generate a standard RFC 5545 `.ics` calendar file for a confirmed schedule slot.
/// Slot local date/time is interpreted in PRC (+08:00) and emitted as universal UTC timestamps (`Z`).
pub fn build_confirmed_slot_ics(
  poll : PollRecord,
  slot : PollOption,
  now_ms : Int64,
  tz_offset_hours~ : Int32 = 8,
) -> String raise @plugin_kit.ApiFail {
  let date_ms = match parse_ymd_to_ms(slot.slot_date) {
    Some(ms) => ms
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_SLOT_DATE",
        "已锁定时间段的日期格式无效，无法生成日历文件",
      )
  }
  let (sh, sm) = match parse_hm(slot.start_time) {
    Some(pair) => pair
    None => (9, 0)
  }
  let offset_ms = tz_offset_hours.to_int64() * 3_600_000L
  let start_utc_ms = date_ms +
    sh.to_int64() * 3_600_000L +
    sm.to_int64() * 60_000L -
    offset_ms
  let end_utc_ms = match parse_hm(slot.end_time) {
    Some((eh, em)) => {
      let cand = date_ms +
        eh.to_int64() * 3_600_000L +
        em.to_int64() * 60_000L -
        offset_ms
      if cand > start_utc_ms {
        cand
      } else {
        start_utc_ms + 3_600_000L
      }
    }
    None => start_utc_ms + 3_600_000L
  }

  let desc_parts : Array[String] = []
  if poll.description != "" {
    desc_parts.push(poll.description)
  }
  desc_parts.push("最终确认时段：\{slot.label}")
  if poll.created_by_name != "" {
    desc_parts.push("发起人：\{poll.created_by_name}")
  }
  let desc_text = desc_parts.join("\n")

  let lines : Array[String] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Polls//Schedule Calendar 1.0//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    "UID:\{poll.id}-\{slot.id}@polls.local",
    "DTSTAMP:\{format_ics_utc(now_ms)}",
    "DTSTART:\{format_ics_utc(start_utc_ms)}",
    "DTEND:\{format_ics_utc(end_utc_ms)}",
    "SUMMARY:\{ics_escape(poll.title)}",
    "DESCRIPTION:\{ics_escape(desc_text)}",
    "STATUS:CONFIRMED",
  ]
  if slot.description != "" {
    lines.push("LOCATION:\{ics_escape(slot.description)}")
  }
  lines.push("END:VEVENT")
  lines.push("END:VCALENDAR")
  lines.join("\r\n") + "\r\n"
}

///|
/// Safe CSV cell encoding: neutralizes spreadsheet formula injection (=, +, -, @) and quotes properly.
fn safe_csv_cell(raw : String) -> String {
  let trimmed = raw.trim_start().to_owned()
  let guarded = if trimmed.length() > 0 &&
    (
      trimmed[0] == '=' ||
      trimmed[0] == '+' ||
      trimmed[0] == '-' ||
      trimmed[0] == '@'
    ) {
    "'" + raw
  } else {
    raw
  }
  @plugin_kit.csv_escape(guarded)
}

///|
fn csv_row(cells : Array[String]) -> String {
  cells.map(c => safe_csv_cell(c)).join(",")
}

///|
/// Build a UTF-8 BOM CSV statistics report (summary + department cross-tab + participant details).
/// Strictly respects `poll.anonymous` (no voter names/IDs/departments on detail rows when anonymous).
pub fn build_poll_csv(
  poll : PollRecord,
  options : Array[PollOption],
  stats : PollStats,
  now_ms : Int64,
) -> Bytes {
  let lines : Array[String] = []
  let opt_map : Map[String, PollOption] = Map([])
  for o in options {
    opt_map[o.id] = o
  }
  let stat_map : Map[String, OptionStat] = Map([])
  for s in stats.option_stats {
    stat_map[s.option_id] = s
  }

  lines.push(csv_row(["投票标题", poll.title]))
  lines.push(
    csv_row([
      "投票类型",
      match poll.poll_type {
        "schedule" => "多日期约时矩阵"
        "single" => "单选投票"
        "multiple" => "多选投票"
        "ranked" => "排序投票（Borda 计分）"
        _ => poll.poll_type
      },
    ]),
  )
  lines.push(
    csv_row(["匿名模式", if poll.anonymous { "是（严格匿名脱敏）" } else { "否（实名）" }]),
  )
  lines.push(csv_row(["参与总人数", stats.total_voters.to_string()]))
  lines.push(csv_row(["导出时间（UTC）", @plugin_kit.format_iso_sec(now_ms / 1000L)]))
  if poll.confirmed_option_id != "" {
    let conf_lbl = match opt_map.get(poll.confirmed_option_id) {
      Some(o) => o.label
      None => poll.confirmed_option_id
    }
    lines.push(csv_row(["最终定档时段", conf_lbl]))
  }
  lines.push("")

  // Section 1: Option summary
  lines.push(csv_row(["【一、选项统计汇总】"]))
  if poll.poll_type == "schedule" {
    lines.push(
      csv_row(["候选项/时段", "备注/地点", "有空人数", "勉强人数", "没空人数", "综合加权分", "可用率(%)", "状态"]),
    )
    for o in options {
      let st = stat_map.get(o.id)
      let tag = if poll.confirmed_option_id == o.id {
        "已定档"
      } else if st is Some(s) && s.is_recommended {
        "推荐最佳"
      } else {
        ""
      }
      lines.push(
        csv_row([
          o.label,
          o.description,
          (match st { Some(s) => s.available_count; None => 0 }).to_string(),
          (match st { Some(s) => s.maybe_count; None => 0 }).to_string(),
          (match st { Some(s) => s.unavailable_count; None => 0 }).to_string(),
          (match st { Some(s) => s.schedule_score; None => 0 }).to_string(),
          (match st { Some(s) => s.percentage; None => 0.0 }).to_string(),
          tag,
        ]),
      )
    }
  } else if poll.poll_type == "ranked" {
    lines.push(csv_row(["排名", "选项", "Borda 总分", "首选票数", "平均顺位", "相对占比(%)"]))
    for o in options {
      let st = stat_map.get(o.id)
      lines.push(
        csv_row([
          (match st { Some(s) => s.rank_position; None => 0 }).to_string(),
          o.label,
          (match st { Some(s) => s.borda_score; None => 0 }).to_string(),
          (match st { Some(s) => s.first_choice_count; None => 0 }).to_string(),
          (match st { Some(s) => s.avg_rank; None => 0.0 }).to_string(),
          (match st { Some(s) => s.percentage; None => 0.0 }).to_string(),
        ]),
      )
    }
  } else {
    lines.push(csv_row(["选项", "说明", "得票数", "占比(%)"]))
    for o in options {
      let st = stat_map.get(o.id)
      lines.push(
        csv_row([
          o.label,
          o.description,
          (match st { Some(s) => s.vote_count; None => 0 }).to_string(),
          (match st { Some(s) => s.percentage; None => 0.0 }).to_string(),
        ]),
      )
    }
  }

  // Section 2: Department cross-tab
  if !stats.department_breakdown.is_empty() {
    lines.push("")
    lines.push(csv_row(["【二、按部门交叉统计】"]))
    let header : Array[String] = ["部门", "参与人数"]
    for o in options {
      header.push(o.label)
    }
    lines.push(csv_row(header))
    for d in stats.department_breakdown {
      let row : Array[String] = [d.department, d.voter_count.to_string()]
      for o in options {
        if d.suppressed {
          row.push("受匿名样本保护")
        } else {
          row.push(d.option_counts.get(o.id).unwrap_or(0).to_string())
        }
      }
      lines.push(csv_row(row))
    }
  }

  // Section 3: Participant details (strictly anonymized when poll.anonymous == true)
  lines.push("")
  lines.push(csv_row(["【三、参与明细】"]))
  if poll.anonymous {
    lines.push(csv_row(["匿名编号", "选择内容", "留言"]))
  } else {
    lines.push(csv_row(["参与者", "部门", "身份类型", "选择内容", "留言", "提交时间（UTC）"]))
  }
  for p in stats.participants {
    let choice_summary = if poll.poll_type == "schedule" {
      let parts : Array[String] = []
      for o in options {
        match p.schedule_choices.get(o.id) {
          Some("available") => parts.push("\{o.label}: 有空")
          Some("maybe") => parts.push("\{o.label}: 勉强")
          Some("unavailable") => parts.push("\{o.label}: 没空")
          _ => ()
        }
      }
      parts.join(" ; ")
    } else if poll.poll_type == "ranked" {
      let parts : Array[String] = []
      let mut idx : Int32 = 0
      for oid in p.ranked_option_ids {
        idx += 1
        let lbl = match opt_map.get(oid) {
          Some(o) => o.label
          None => oid
        }
        parts.push("#\{idx} \{lbl}")
      }
      parts.join(" > ")
    } else {
      let parts : Array[String] = []
      for oid in p.selected_option_ids {
        let lbl = match opt_map.get(oid) {
          Some(o) => o.label
          None => oid
        }
        parts.push(lbl)
      }
      parts.join(" ; ")
    }

    if poll.anonymous {
      lines.push(csv_row([p.name, choice_summary, p.note]))
    } else {
      lines.push(
        csv_row([
          p.name,
          p.department_name,
          if p.voter_type == "guest" { "外部访客" } else { "内部成员" },
          choice_summary,
          p.note,
          @plugin_kit.format_iso_sec(p.updated_at / 1000L),
        ]),
      )
    }
  }

  // Prepend UTF-8 BOM (0xEF, 0xBB, 0xBF) so Excel opens Chinese seamlessly without garbled chars
  let body_bytes = @utf8.encode(lines.join("\r\n") + "\r\n")
  let bom_and_body : Array[Byte] = [b'\xEF', b'\xBB', b'\xBF']
  for b in body_bytes {
    bom_and_body.push(b)
  }
  Bytes::from_array(bom_and_body)
}

///|
/// Serialize a poll summary (for list view).
pub fn poll_summary_to_json(
  poll : PollRecord,
  options : Array[PollOption],
  votes : Array[VoteRecord],
  now_ms : Int64,
  my_vote : VoteRecord?,
  can_manage : Bool,
) -> Json {
  let eff_status = effective_poll_status(poll, now_ms)
  let expired = is_poll_expired(poll, now_ms)
  let stats = compute_poll_stats(
    poll,
    options,
    votes,
    now_ms,
    my_vote is Some(_),
    can_manage,
  )
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(poll.id)
  obj["title"] = Json::string(poll.title)
  obj["description"] = Json::string(poll.description)
  obj["pollType"] = Json::string(poll.poll_type)
  obj["status"] = Json::string(eff_status)
  obj["rawStatus"] = Json::string(poll.status)
  obj["isExpired"] = Json::boolean(expired)
  obj["anonymous"] = Json::boolean(poll.anonymous)
  obj["resultVisibility"] = Json::string(poll.result_visibility)
  obj["allowChangeVote"] = Json::boolean(poll.allow_change_vote)
  obj["allowAddOption"] = Json::boolean(poll.allow_add_option)
  obj["minChoices"] = Json::number(poll.min_choices.to_double())
  obj["maxChoices"] = Json::number(poll.max_choices.to_double())
  obj["deadlineAt"] = Json::string(poll.deadline_at)
  obj["confirmedOptionId"] = Json::string(poll.confirmed_option_id)
  obj["confirmedAt"] = Json::string(poll.confirmed_at)
  obj["publicEnabled"] = Json::boolean(poll.public_enabled)
  obj["publicMode"] = Json::string(poll.public_mode)
  obj["shareToken"] = Json::string(poll.share_token)
  obj["targetUserIds"] = Json::array(
    poll.target_user_ids.map(id => Json::number(id.to_double())),
  )
  obj["createdBy"] = Json::number(poll.created_by.to_double())
  obj["createdByName"] = Json::string(poll.created_by_name)
  obj["createdByAvatar"] = Json::string(poll.created_by_avatar)
  obj["createdAt"] = Json::string(@plugin_kit.format_iso_ms(poll.created_at))
  obj["updatedAt"] = Json::string(@plugin_kit.format_iso_ms(poll.updated_at))
  obj["optionCount"] = Json::number(options.length().to_double())
  obj["options"] = Json::array(options.map(o => o.to_json()))
  obj["totalVoters"] = Json::number(votes.length().to_double())
  obj["hasVoted"] = Json::boolean(my_vote is Some(_))
  obj["canManage"] = Json::boolean(can_manage)
  obj["recommendedOptionIds"] = Json::array(
    stats.recommended_option_ids.map(s => Json::string(s)),
  )
  obj["resultsVisible"] = Json::boolean(stats.results_visible)
  obj["participation"] = stats.participation.to_json()
  Json::object(obj)
}

///|
/// Serialize full poll detail (internal or public).
pub fn poll_detail_to_json(
  poll : PollRecord,
  options : Array[PollOption],
  votes : Array[VoteRecord],
  now_ms : Int64,
  my_vote : VoteRecord?,
  can_manage : Bool,
  include_share_token~ : Bool = true,
) -> Json {
  let eff_status = effective_poll_status(poll, now_ms)
  let expired = is_poll_expired(poll, now_ms)
  let stats = compute_poll_stats(
    poll,
    options,
    votes,
    now_ms,
    my_vote is Some(_),
    can_manage,
  )
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(poll.id)
  obj["title"] = Json::string(poll.title)
  obj["description"] = Json::string(poll.description)
  obj["pollType"] = Json::string(poll.poll_type)
  obj["status"] = Json::string(eff_status)
  obj["rawStatus"] = Json::string(poll.status)
  obj["isExpired"] = Json::boolean(expired)
  obj["anonymous"] = Json::boolean(poll.anonymous)
  obj["resultVisibility"] = Json::string(poll.result_visibility)
  obj["allowChangeVote"] = Json::boolean(poll.allow_change_vote)
  obj["allowAddOption"] = Json::boolean(poll.allow_add_option)
  obj["minChoices"] = Json::number(poll.min_choices.to_double())
  obj["maxChoices"] = Json::number(poll.max_choices.to_double())
  obj["deadlineAt"] = Json::string(poll.deadline_at)
  obj["confirmedOptionId"] = Json::string(poll.confirmed_option_id)
  obj["confirmedAt"] = Json::string(poll.confirmed_at)
  obj["publicEnabled"] = Json::boolean(poll.public_enabled)
  obj["publicMode"] = Json::string(poll.public_mode)
  if include_share_token {
    obj["shareToken"] = Json::string(poll.share_token)
  }
  obj["targetUserIds"] = Json::array(
    poll.target_user_ids.map(id => Json::number(id.to_double())),
  )
  obj["createdBy"] = Json::number(poll.created_by.to_double())
  obj["createdByName"] = Json::string(poll.created_by_name)
  obj["createdByAvatar"] = Json::string(poll.created_by_avatar)
  obj["createdAt"] = Json::string(@plugin_kit.format_iso_ms(poll.created_at))
  obj["updatedAt"] = Json::string(@plugin_kit.format_iso_ms(poll.updated_at))
  obj["options"] = Json::array(options.map(o => o.to_json()))
  obj["stats"] = stats.to_json()
  obj["hasVoted"] = Json::boolean(my_vote is Some(_))
  obj["myVote"] = match my_vote {
    Some(v) => v.to_my_vote_json()
    None => Json::null()
  }
  obj["canManage"] = Json::boolean(can_manage)
  Json::object(obj)
}
