///|
/// Domain validation, date helpers, and built-in agenda templates for One-on-One.

///|
pub fn normalize_cadence(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "weekly" => "weekly"
    "biweekly" => "biweekly"
    "monthly" => "monthly"
    _ => "weekly"
  }
}

///|
pub fn normalize_pair_status(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "active" => "active"
    "paused" => "paused"
    "archived" => "archived"
    _ => "active"
  }
}

///|
pub fn normalize_session_status(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "scheduled" => "scheduled"
    "in_progress" => "in_progress"
    "completed" => "completed"
    _ => "in_progress"
  }
}

///|
pub fn normalize_action_status(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "done" => "done"
    _ => "open"
  }
}

///|
pub fn normalize_workload(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "light" => "light"
    "balanced" => "balanced"
    "heavy" => "heavy"
    "overloaded" => "overloaded"
    _ => "balanced"
  }
}

///|
pub fn normalize_growth_category(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "milestone" => "milestone"
    "recognition" => "recognition"
    "skill" => "skill"
    "career" => "career"
    "review" => "review"
    _ => "milestone"
  }
}

///|
pub fn clamp_mood(score : Int32) -> Int32 {
  if score < 1 {
    1
  } else if score > 5 {
    5
  } else {
    score
  }
}

///|
pub fn clamp_weekday(day : Int32) -> Int32 {
  if day < 1 {
    1
  } else if day > 7 {
    7
  } else {
    day
  }
}

///|
pub fn cadence_interval_days(cadence : String) -> Int64 {
  match cadence {
    "weekly" => 7L
    "biweekly" => 14L
    "monthly" => 30L
    _ => 7L
  }
}

///|
pub fn shift_date_days(base_ms : Int64, delta_days : Int64) -> String {
  let shifted = base_ms + delta_days * 86_400_000L
  @plugin_kit.format_date_utc(shifted)
}

///|
pub fn today_date_str() -> String {
  @plugin_kit.format_date_utc(@plugin_kit.now_ms())
}

///|
pub fn compute_next_session_date(
  from_date : String,
  cadence : String,
) -> String {
  let days = cadence_interval_days(cadence)
  let base_ms = match @plugin_kit.parse_iso_to_ms("\{from_date}T00:00:00Z") {
    Some(ms) => ms
    None => @plugin_kit.now_ms()
  }
  shift_date_days(base_ms, days)
}

///|
pub fn round_one_decimal(v : Double) -> Double {
  (v * 10.0).round() / 10.0
}

///|
pub fn encode_string_array_json(items : Array[String]) -> String {
  Json::array(items.map(fn(s) { Json::string(s) })).stringify()
}

///|
pub fn decode_string_array_json(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for el in arr {
      if el is String(s) {
        let trimmed = s.trim().to_owned()
        if trimmed != "" {
          out.push(trimmed)
        }
      }
    }
  }
  out
}

///|
pub fn builtin_templates(now : String) -> Array[AgendaTemplate] {
  [
    {
      id: "tpl_weekly_sync",
      owner_id: 0,
      is_builtin: true,
      name: "每周常规同步",
      name_en: "Weekly Sync",
      description: "适合高频周度 1-on-1，聚焦近期亮点、卡点拆解、工作负荷与下周优先级。",
      description_en: "Ideal for recurring weekly check-ins covering wins, blockers, workload balance, and upcoming priorities.",
      category: "routine",
      items: [
        "本周最有成就感的进展与收获是什么？",
        "当前工作中有哪些卡点或需要协调的资源？",
        "下周核心优先级与时间分配是否清晰？",
        "对团队协作或主管支持有哪些具体建议？",
      ],
      created_at: now,
      updated_at: now,
    },
    {
      id: "tpl_monthly_career",
      owner_id: 0,
      is_builtin: true,
      name: "月度复盘与职业发展",
      name_en: "Monthly Review & Career Growth",
      description: "跳出日常事务，回顾月度目标达成度、能力成长曲线与中长期职业规划。",
      description_en: "Step back from day-to-day execution to review monthly goals, skill growth, and medium-term career trajectory.",
      category: "career",
      items: [
        "本月关键目标的达成情况与最值得复盘的经验？",
        "过去一个月在哪些专业能力上取得了明显提升？",
        "未来 3-6 个月最想挑战的项目或新领域是什么？",
        "主管可以在哪些方面提供更多反馈、授权或学习机会？",
      ],
      created_at: now,
      updated_at: now,
    },
    {
      id: "tpl_probation_checkin",
      owner_id: 0,
      is_builtin: true,
      name: "试用期关键沟通",
      name_en: "Probation Milestone Check-in",
      description: "面向新成员 30/60/90 天节点，确保岗位期望对齐、融入顺畅与阶段反馈及时。",
      description_en: "Structured 30/60/90-day alignment covering onboarding experience, role expectations, and early feedback.",
      category: "onboarding",
      items: [
        "入职至今对团队文化、业务上下文与协作流程的适应情况？",
        "当前岗位职责与试用期目标期望是否清晰一致？",
        "入职初期遇到的最大挑战与已经获得的帮助是什么？",
        "下一阶段转正前最需要重点交付的关键里程碑？",
      ],
      created_at: now,
      updated_at: now,
    },
    {
      id: "tpl_project_retro",
      owner_id: 0,
      is_builtin: true,
      name: "项目阶段复盘",
      name_en: "Project Milestone Retrospective",
      description: "重大项目或版本交付后的一对一深度复盘，沉淀个人贡献与可复用方法论。",
      description_en: "Focused post-milestone reflection to recognize individual impact, extract lessons learned, and plan next steps.",
      category: "retro",
      items: [
        "本次项目中你最满意的个人贡献与关键决策是什么？",
        "如果重新来一次，哪些流程或技术方案可以做得更好？",
        "跨团队沟通与风险预警环节有哪些值得沉淀的经验？",
        "接下来希望把这次复盘成果应用到哪个新任务中？",
      ],
      created_at: now,
      updated_at: now,
    },
  ]
}

///|
pub fn default_checkin_questions() -> Array[String] {
  [
    "本周期最有成就感或进展顺利的事是什么？",
    "当前最大卡点或需要协助扫除的障碍是什么？",
    "本次最想深入探讨的话题或近期状态反馈？",
  ]
}

///|
pub fn normalize_search_scope(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "agenda" => "agenda"
    "action" => "action"
    "growth" => "growth"
    "private" => "private"
    _ => "all"
  }
}

///|
pub fn is_heavy_workload(level : String) -> Bool {
  level == "heavy" || level == "overloaded"
}

///|
pub fn days_between_dates(from_date : String, to_date : String) -> Int32? {
  let f = from_date.trim().to_owned()
  let t = to_date.trim().to_owned()
  if f == "" || t == "" {
    return None
  }
  let f_ms = match @plugin_kit.parse_iso_to_ms("\{f}T00:00:00Z") {
    Some(ms) => ms
    None => return None
  }
  let t_ms = match @plugin_kit.parse_iso_to_ms("\{t}T00:00:00Z") {
    Some(ms) => ms
    None => return None
  }
  Some(((t_ms - f_ms) / 86_400_000L).to_int())
}

///|
pub fn decode_raw_string_array_json(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for el in arr {
      if el is String(s) {
        out.push(s)
      } else {
        out.push("")
      }
    }
  }
  out
}

///|
pub fn truncate_chars(text : String, max_chars : Int) -> String {
  let chars = text.to_array()
  if chars.length() <= max_chars {
    return text
  }
  let sb = StringBuilder()
  for i in 0..<max_chars {
    sb.write_char(chars[i])
  }
  sb.write_string("…")
  sb.to_string()
}

///|
pub fn build_search_snippet(
  text : String,
  keyword : String,
  max_chars~ : Int = 120,
) -> String {
  let clean = text.trim().to_owned().replace(old="\n", new=" ")
  if clean == "" {
    return ""
  }
  let chars = clean.to_array()
  if chars.length() <= max_chars {
    return clean
  }
  let lower_chars = clean.to_lower().to_array()
  let kw_chars = keyword.trim().to_owned().to_lower().to_array()
  let mut match_idx = -1
  if kw_chars.length() > 0 && kw_chars.length() <= lower_chars.length() {
    let limit = lower_chars.length() - kw_chars.length()
    for i in 0..<=limit {
      let mut ok = true
      for j in 0..<kw_chars.length() {
        if lower_chars[i + j] != kw_chars[j] {
          ok = false
          break
        }
      }
      if ok {
        match_idx = i
        break
      }
    }
  }
  let start = if match_idx > 24 { match_idx - 24 } else { 0 }
  let end = if start + max_chars < chars.length() {
    start + max_chars
  } else {
    chars.length()
  }
  let sb = StringBuilder()
  if start > 0 {
    sb.write_string("…")
  }
  for i in start..<end {
    sb.write_char(chars[i])
  }
  if end < chars.length() {
    sb.write_string("…")
  }
  sb.to_string()
}

///|
pub fn format_checkin_summary_block(
  questions : Array[String],
  answers : Array[String],
  responder_name : String,
) -> String {
  let lines : Array[String] = []
  let count = if questions.length() < answers.length() {
    questions.length()
  } else {
    answers.length()
  }
  for i in 0..<count {
    let ans = answers[i].trim().to_owned()
    if ans != "" {
      let q = questions[i].trim().to_owned()
      lines.push("- \{q}：\{ans}")
    }
  }
  if lines.length() == 0 {
    return ""
  }
  let sb = StringBuilder()
  sb.write_string("【会前异步收集")
  if responder_name != "" {
    sb.write_string(" · \{responder_name}")
  }
  sb.write_string("】\n")
  for i in 0..<lines.length() {
    if i > 0 {
      sb.write_string("\n")
    }
    sb.write_string(lines[i])
  }
  sb.write_string("\n【/会前异步收集】")
  sb.to_string()
}

///|
/// Idempotently merges a pre-meeting check-in block into session.summary without duplicating on resubmission.
pub fn merge_checkin_into_summary(
  existing_summary : String,
  block : String,
) -> String {
  let start_tag = "【会前异步收集"
  let end_tag = "【/会前异步收集】"
  let trimmed_existing = existing_summary.trim().to_owned()
  let stripped = match trimmed_existing.find(start_tag) {
    Some(s_idx) =>
      match trimmed_existing.find(end_tag) {
        Some(e_idx) if e_idx >= s_idx => {
          let before = trimmed_existing[:s_idx].to_owned().trim().to_owned()
          let after_start = e_idx + end_tag.length()
          let after = if after_start < trimmed_existing.length() {
            trimmed_existing[after_start:].to_owned().trim().to_owned()
          } else {
            ""
          }
          if before != "" && after != "" {
            "\{before}\n\n\{after}"
          } else if before != "" {
            before
          } else {
            after
          }
        }
        _ => trimmed_existing
      }
    None => trimmed_existing
  }
  if block == "" {
    return stripped
  }
  if stripped == "" {
    block
  } else {
    "\{stripped}\n\n\{block}"
  }
}

///|
pub fn growth_category_label_zh(cat : String) -> String {
  match cat {
    "milestone" => "里程碑"
    "recognition" => "认可表扬"
    "skill" => "能力提升"
    "career" => "职业发展"
    "review" => "阶段复盘"
    _ => "成长记录"
  }
}

///|
pub fn workload_label_zh(wl : String) -> String {
  match wl {
    "light" => "轻松"
    "balanced" => "适中"
    "heavy" => "偏满"
    "overloaded" => "超负荷"
    _ => "未打卡"
  }
}

///|
pub fn session_status_label_zh(st : String) -> String {
  match st {
    "scheduled" => "已预约"
    "completed" => "已完成"
    _ => "进行中"
  }
}

///|
/// Generates clean Markdown minutes for a single 1-on-1 session.
/// STRICTLY excludes all private notes (never accepted as input).
pub fn build_session_markdown(
  pair : PairRecord,
  session : SessionRecord,
  agendas : Array[AgendaItem],
  actions : Array[ActionItem],
  checkin : SessionCheckin?,
) -> String {
  let sb = StringBuilder()
  sb.write_string("# \{session.title}\n\n")
  sb.write_string("- **谈话日期**：\{session.session_date}\n")
  sb.write_string("- **状态**：\{session_status_label_zh(session.status)}\n")
  sb.write_string(
    "- **参与人**：\{pair.manager_name}（主管） / \{pair.member_name}（成员）\n\n",
  )

  if session.summary.trim().to_owned() != "" {
    sb.write_string("## 共识摘要\n\n")
    sb.write_string("\{session.summary.trim().to_owned()}\n\n")
  }

  if checkin is Some(chk) && chk.submitted_at != "" {
    let mut has_ans = false
    for a in chk.answers {
      if a.trim().to_owned() != "" {
        has_ans = true
        break
      }
    }
    if has_ans {
      sb.write_string("## 会前异步收集\n\n")
      let cnt = if chk.questions.length() < chk.answers.length() {
        chk.questions.length()
      } else {
        chk.answers.length()
      }
      for i in 0..<cnt {
        let ans = chk.answers[i].trim().to_owned()
        if ans != "" {
          sb.write_string("- **\{chk.questions[i]}**：\{ans}\n")
        }
      }
      sb.write_string("\n")
    }
  }

  sb.write_string("## 协同议题与讨论纪要\n\n")
  if agendas.length() == 0 {
    sb.write_string("_暂无议题_\n\n")
  } else {
    for ag in agendas {
      let box = if ag.discussed { "[x]" } else { "[ ]" }
      sb.write_string("- \{box} **\{ag.title}**（\{ag.author_name}）\n")
      if ag.notes.trim().to_owned() != "" {
        sb.write_string("  - 纪要：\{ag.notes.trim().to_owned()}\n")
      }
    }
    sb.write_string("\n")
  }

  sb.write_string("## 行动项追踪\n\n")
  if actions.length() == 0 {
    sb.write_string("_暂无行动项_\n")
  } else {
    for act in actions {
      let box = if act.status == "done" { "[x]" } else { "[ ]" }
      sb.write_string("- \{box} \{act.title} — 负责人：\{act.owner_name}")
      if act.due_date != "" {
        sb.write_string(" · 截止：\{act.due_date}")
      }
      if act.rollover_count > 0 && act.rolled_from_date != "" {
        sb.write_string(" · 滚入自 \{act.rolled_from_date}")
      }
      sb.write_string("\n")
    }
  }
  sb.to_string()
}

///|
/// Generates clean annual / stage growth review Markdown report for a pair.
/// STRICTLY excludes all private notes and uses white-label neutral terminology.
pub fn build_review_report_markdown(
  pair : PairSummary,
  from_date : String,
  to_date : String,
  session_count : Int32,
  completed_action_count : Int32,
  total_action_count : Int32,
  completion_rate : Int32,
  avg_mood : Double?,
  wl : WorkloadDistribution,
  growth_records : Array[GrowthRecord],
  highlights : Array[ReviewSessionHighlight],
) -> String {
  let sb = StringBuilder()
  sb.write_string(
    "# 一对一阶段成长复盘报告（\{pair.pair.member_name}）\n\n",
  )
  sb.write_string("- **统计周期**：\{from_date} 至 \{to_date}\n")
  sb.write_string(
    "- **谈话配对**：\{pair.pair.manager_name}（主管） / \{pair.pair.member_name}（成员）\n",
  )
  sb.write_string(
    "- **数据说明**：本报告仅汇总双方公开议题、行动项、情绪负荷打卡与成长时间线，已自动排除全部个人私密备忘。\n\n",
  )

  sb.write_string("## 核心指标概览\n\n")
  sb.write_string("| 指标 | 数值 |\n|---|---|\n")
  sb.write_string("| 谈话总场次 | \{session_count} 场 |\n")
  sb.write_string(
    "| 行动项完成情况 | \{completed_action_count} / \{total_action_count}（完成率 \{completion_rate}%） |\n",
  )
  let mood_str = match avg_mood {
    Some(m) => "\{m} / 5"
    None => "暂无打卡"
  }
  sb.write_string("| 情绪均分 | \{mood_str} |\n")
  sb.write_string(
    "| 工作负荷分布 | 轻松 \{wl.light} · 适中 \{wl.balanced} · 偏满 \{wl.heavy} · 超负荷 \{wl.overloaded} |\n",
  )
  sb.write_string("| 成长记录总数 | \{growth_records.length()} 条 |\n\n")

  sb.write_string("## 分类成长沉淀\n\n")
  if growth_records.length() == 0 {
    sb.write_string("_该周期内暂无成长记录_\n\n")
  } else {
    let cats = ["milestone", "recognition", "skill", "career", "review"]
    for cat in cats {
      let bucket : Array[GrowthRecord] = []
      for g in growth_records {
        if g.category == cat {
          bucket.push(g)
        }
      }
      if bucket.length() > 0 {
        sb.write_string("### \{growth_category_label_zh(cat)}\n\n")
        for g in bucket {
          sb.write_string("- **[\{g.record_date}] \{g.title}**")
          if g.description.trim().to_owned() != "" {
            sb.write_string("\n  - \{g.description.trim().to_owned()}")
          }
          sb.write_string("\n")
        }
        sb.write_string("\n")
      }
    }
  }

  sb.write_string("## 核心谈话摘要\n\n")
  if highlights.length() == 0 {
    sb.write_string("_该周期内暂无谈话场次_\n")
  } else {
    for h in highlights {
      sb.write_string(
        "### \{h.session_date} · \{h.title}（\{session_status_label_zh(h.status)}）\n\n",
      )
      sb.write_string(
        "- 议题进度：\{h.discussed_count}/\{h.agenda_count} 已讨论 · 行动项：\{h.completed_action_count} 已完成 / \{h.open_action_count} 待办\n",
      )
      if h.summary.trim().to_owned() != "" {
        sb.write_string("- 谈话摘要：\{h.summary.trim().to_owned()}\n")
      }
      sb.write_string("\n")
    }
  }
  sb.to_string()
}
