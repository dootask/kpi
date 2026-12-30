///|
/// Pure domain calculations (versioned health scorecards, coverage & freshness,
/// deduplicated risk signal episodes, idempotency, audit logging, CSV parsing).

///|
pub fn Store::write_audit(
  self : Store,
  actor : AuthUser,
  action : String,
  entity_type : String,
  entity_id : String,
  before_version~ : Int32 = 0,
  after_version~ : Int32 = 0,
  reason~ : String = "",
  source~ : String = "api",
  request_id~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events(id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_int(stmt, 2, actor.userid)
  bind_str(stmt, 3, actor.nickname)
  bind_str(stmt, 4, action)
  bind_str(stmt, 5, entity_type)
  bind_str(stmt, 6, entity_id)
  bind_int(stmt, 7, before_version)
  bind_int(stmt, 8, after_version)
  bind_str(stmt, 9, reason)
  bind_str(stmt, 10, source)
  bind_str(stmt, 11, request_id)
  bind_str(stmt, 12, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::check_idempotency(
  self : Store,
  idem_key : String,
  scope : String,
  payload_hash : String,
) -> Json? raise @plugin_kit.ApiFail {
  let k = idem_key.trim().to_owned()
  if k == "" {
    return None
  }
  let full_key = "\{scope}:\{k}"
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, response_json FROM idempotency_keys WHERE idem_key = ?",
  )
  bind_str(stmt, 1, full_key)
  let mut found = false
  let mut stored_hash = ""
  let mut stored_resp = ""
  try {
    if stmt.step() {
      found = true
      stored_hash = col_str(stmt, 0)
      stored_resp = col_str(stmt, 1)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Idempotency lookup failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  if !found {
    return None
  }
  if stored_hash != payload_hash {
    raise @plugin_kit.Conflict(
      "IDEMPOTENCY_PAYLOAD_MISMATCH",
      "相同 Idempotency-Key 使用了不同请求载荷，请更换幂等键后重试",
    )
  }
  let parsed = @json.parse(stored_resp) catch { _ => Json::null() }
  Some(parsed)
}

///|
pub fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  scope : String,
  payload_hash : String,
  response : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let k = idem_key.trim().to_owned()
  if k == "" {
    return
  }
  let full_key = "\{scope}:\{k}"
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR REPLACE INTO idempotency_keys(idem_key, scope, payload_hash, response_json, created_at) VALUES (?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, full_key)
  bind_str(stmt, 2, scope)
  bind_str(stmt, 3, payload_hash)
  bind_str(stmt, 4, response.stringify())
  bind_str(stmt, 5, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn payload_digest(body : Map[String, Json]) -> String {
  let raw = Json::object(body).stringify()
  @plugin_kit.sha256_hex(@utf8.encode(raw))
}

///|
priv struct ScorecardRow {
  id : String
  version_no : Int32
  weight_activity : Int32
  weight_adoption : Int32
  weight_support : Int32
  weight_feedback : Int32
  green_min : Int32
  yellow_min : Int32
  freshness_activity_days : Int32
  freshness_adoption_days : Int32
  freshness_support_days : Int32
  freshness_feedback_days : Int32
  min_coverage_pct : Int32
}

///|
fn Store::resolve_scorecard(
  self : Store,
  segment : String,
  scorecard_version_id~ : String = "",
) -> ScorecardRow raise @plugin_kit.ApiFail {
  let sql = if scorecard_version_id != "" {
    "SELECT id, segment, version_no, weight_activity, weight_adoption, weight_support, weight_feedback, green_min, yellow_min, freshness_activity_days, freshness_adoption_days, freshness_support_days, freshness_feedback_days, min_coverage_pct FROM scorecard_versions WHERE id = ?"
  } else {
    "SELECT id, segment, version_no, weight_activity, weight_adoption, weight_support, weight_feedback, green_min, yellow_min, freshness_activity_days, freshness_adoption_days, freshness_support_days, freshness_feedback_days, min_coverage_pct FROM scorecard_versions WHERE segment = ? AND status = 'published' ORDER BY version_no DESC LIMIT 1"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if scorecard_version_id != "" {
    bind_str(stmt, 1, scorecard_version_id)
  } else {
    bind_str(stmt, 1, segment)
  }
  let mut res : ScorecardRow? = None
  try {
    if stmt.step() {
      res = Some({
        id: col_str(stmt, 0),
        version_no: col_int(stmt, 2),
        weight_activity: col_int(stmt, 3),
        weight_adoption: col_int(stmt, 4),
        weight_support: col_int(stmt, 5),
        weight_feedback: col_int(stmt, 6),
        green_min: col_int(stmt, 7),
        yellow_min: col_int(stmt, 8),
        freshness_activity_days: col_int(stmt, 9),
        freshness_adoption_days: col_int(stmt, 10),
        freshness_support_days: col_int(stmt, 11),
        freshness_feedback_days: col_int(stmt, 12),
        min_coverage_pct: col_int(stmt, 13),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Scorecard query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match res {
    Some(r) => r
    None =>
      if scorecard_version_id != "" {
        raise @plugin_kit.NotFound("未找到指定版本的健康度评分卡")
      } else {
        // Fallback to any published scorecard
        let fb = prepare_stmt(
          self.conn,
          "SELECT id, segment, version_no, weight_activity, weight_adoption, weight_support, weight_feedback, green_min, yellow_min, freshness_activity_days, freshness_adoption_days, freshness_support_days, freshness_feedback_days, min_coverage_pct FROM scorecard_versions WHERE status = 'published' ORDER BY version_no DESC LIMIT 1",
        )
        let mut fb_res : ScorecardRow? = None
        try {
          if fb.step() {
            fb_res = Some({
              id: col_str(fb, 0),
              version_no: col_int(fb, 2),
              weight_activity: col_int(fb, 3),
              weight_adoption: col_int(fb, 4),
              weight_support: col_int(fb, 5),
              weight_feedback: col_int(fb, 6),
              green_min: col_int(fb, 7),
              yellow_min: col_int(fb, 8),
              freshness_activity_days: col_int(fb, 9),
              freshness_adoption_days: col_int(fb, 10),
              freshness_support_days: col_int(fb, 11),
              freshness_feedback_days: col_int(fb, 12),
              min_coverage_pct: col_int(fb, 13),
            })
          }
        } catch { _ => () }
        fb.finalize() catch { _ => () }
        match fb_res {
          Some(r) => r
          None => raise @plugin_kit.BadRequest("NO_PUBLISHED_SCORECARD", "尚无已发布的健康度评分卡")
        }
      }
  }
}

///|
priv struct LatestObs {
  value_scaled : Double
  observed_at : String
  period : String
  source_key : String
  quality : String
  revision_no : Int32
}

///|
fn Store::latest_observation(
  self : Store,
  service_id : String,
  metric_key : String,
  as_of_ms : Int64,
) -> LatestObs? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value_scaled, observed_at, period, source_key, quality, revision_no FROM metric_observations WHERE service_id = ? AND metric_key = ? ORDER BY observed_at DESC, revision_no DESC, created_at DESC",
  )
  bind_str(stmt, 1, service_id)
  bind_str(stmt, 2, metric_key)
  let mut best : LatestObs? = None
  try {
    while stmt.step() {
      let obs_at = col_str(stmt, 1)
      let obs_ms = match parse_ts_ms(obs_at) {
        Some(v) => v
        None => 0L
      }
      if obs_ms <= as_of_ms {
        best = Some({
          value_scaled: col_double(stmt, 0),
          observed_at: obs_at,
          period: col_str(stmt, 2),
          source_key: col_str(stmt, 3),
          quality: col_str(stmt, 4),
          revision_no: col_int(stmt, 5),
        })
        break
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Observation query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  best
}

///|
pub fn Store::compute_health(
  self : Store,
  service_id : String,
  as_of~ : String = "",
  scorecard_version_id~ : String = "",
) -> HealthCalcResult raise @plugin_kit.ApiFail {
  // Lookup service & customer segment
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.customer_id, c.segment FROM service_instances s JOIN customers c ON c.id = s.customer_id WHERE s.id = ?",
  )
  bind_str(stmt, 1, service_id)
  let mut customer_id = ""
  let mut segment = "growth"
  try {
    if stmt.step() {
      customer_id = col_str(stmt, 0)
      segment = col_str(stmt, 1)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Service lookup failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  if customer_id == "" {
    raise @plugin_kit.NotFound("未找到指定服务实例")
  }

  let effective_as_of = if as_of.trim().to_owned() == "" {
    @plugin_kit.now_iso()
  } else {
    as_of.trim().to_owned()
  }
  let as_of_ms = match parse_ts_ms(effective_as_of) {
    Some(v) => v
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_AS_OF",
        "as_of 时间格式无效，请使用 ISO-8601 或 YYYY-MM-DD",
      )
  }

  let sc = self.resolve_scorecard(segment, scorecard_version_id~)
  let specs : Array[(String, Int32, Int32)] = [
    ("activity", sc.weight_activity, sc.freshness_activity_days),
    ("adoption", sc.weight_adoption, sc.freshness_adoption_days),
    ("support", sc.weight_support, sc.freshness_support_days),
    ("feedback", sc.weight_feedback, sc.freshness_feedback_days),
  ]

  let dimensions : Array[HealthDimensionDetail] = []
  let missing_metrics : Array[String] = []
  let stale_metrics : Array[String] = []
  let mut weighted_sum = 0.0
  let mut effective_weight = 0

  for spec in specs {
    let (metric_key, weight, freshness_days) = spec
    match self.latest_observation(service_id, metric_key, as_of_ms) {
      None => {
        missing_metrics.push(metric_key)
        dimensions.push({
          metric_key,
          weight,
          freshness_days,
          status: "missing",
          score: 0.0,
          observed_at: "",
          period: "",
          source_key: "",
          revision_no: 0,
        })
      }
      Some(obs) => {
        let obs_ms = match parse_ts_ms(obs.observed_at) {
          Some(v) => v
          None => 0L
        }
        let max_age_ms = freshness_days.to_int64() * 86_400_000L
        let is_stale = obs.quality == "stale" || (as_of_ms - obs_ms) > max_age_ms
        if is_stale {
          stale_metrics.push(metric_key)
          missing_metrics.push(metric_key)
          dimensions.push({
            metric_key,
            weight,
            freshness_days,
            status: "stale",
            score: obs.value_scaled,
            observed_at: obs.observed_at,
            period: obs.period,
            source_key: obs.source_key,
            revision_no: obs.revision_no,
          })
        } else {
          let clamped = if obs.value_scaled < 0.0 {
            0.0
          } else if obs.value_scaled > 100.0 {
            100.0
          } else {
            obs.value_scaled
          }
          effective_weight = effective_weight + weight
          weighted_sum = weighted_sum + clamped * (weight.to_double() / 100.0)
          dimensions.push({
            metric_key,
            weight,
            freshness_days,
            status: "fresh",
            score: round2(clamped),
            observed_at: obs.observed_at,
            period: obs.period,
            source_key: obs.source_key,
            revision_no: obs.revision_no,
          })
        }
      }
    }
  }

  let coverage_scaled = effective_weight.to_double()
  let min_cov = sc.min_coverage_pct.to_double()
  let mut score_scaled = 0.0
  let mut estimated = false
  let mut band = "unknown"
  let mut explanation_summary = ""

  let missing_str = missing_metrics.join(", ")
  if coverage_scaled < min_cov {
    band = "unknown"
    score_scaled = 0.0
    estimated = false
    explanation_summary = "覆盖度 \{coverage_scaled}% 低于最低要求 \{min_cov}%，缺失/过期维度：\{missing_str}，判为 unknown 不评健康等级"
  } else {
    let eff_ratio = coverage_scaled / 100.0
    score_scaled = round2(weighted_sum / eff_ratio)
    estimated = coverage_scaled < 100.0
    band = if score_scaled >= sc.green_min.to_double() {
      "green"
    } else if score_scaled >= sc.yellow_min.to_double() {
      "yellow"
    } else {
      "red"
    }
    if estimated {
      explanation_summary = "估算分 \{score_scaled}（覆盖度 \{coverage_scaled}%，缺失/过期维度：\{missing_str}），请补齐数据后复核"
    } else {
      explanation_summary = "完整评分 \{score_scaled}（覆盖度 100%，评分卡 v\{sc.version_no}）"
    }
  }

  {
    service_id,
    customer_id,
    as_of: effective_as_of,
    scorecard_version_id: sc.id,
    scorecard_version_no: sc.version_no,
    score_scaled,
    coverage_scaled,
    estimated,
    band,
    missing_metrics,
    stale_metrics,
    dimensions,
    explanation_summary,
  }
}

///|
/// Evaluate deduplicated risk signal episodes for a service instance.
/// - Consecutive low activity (< threshold for >= 2 periods) opens ONE active episode.
/// - Additional consecutive low-activity periods reuse the active episode (no duplicate).
/// - Acknowledged episode remains active until metric recovers (>= threshold).
/// - Recovery resolves the active episode; subsequent deterioration opens episode_no + 1.
pub fn Store::evaluate_low_activity_signal(
  self : Store,
  service_id : String,
  customer_id : String,
  as_of~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let threshold = 60.0
  // Fetch latest revision per period for activity ordered by period DESC
  let stmt = prepare_stmt(
    self.conn,
    "SELECT period, value_scaled, observed_at FROM metric_observations WHERE service_id = ? AND metric_key = 'activity' AND quality != 'stale' ORDER BY period DESC, revision_no DESC, observed_at DESC",
  )
  bind_str(stmt, 1, service_id)
  let seen_periods : Map[String, Bool] = Map([])
  let recent_values : Array[(String, Double)] = []
  try {
    while stmt.step() {
      let period = col_str(stmt, 0)
      if !seen_periods.contains(period) {
        seen_periods[period] = true
        recent_values.push((period, col_double(stmt, 1)))
        if recent_values.length() >= 2 {
          break
        }
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Activity lookup failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let now = if as_of == "" { @plugin_kit.now_iso() } else { as_of }

  // Find active (open or acknowledged) signal for consecutive_low_activity
  let active_stmt = prepare_stmt(
    self.conn,
    "SELECT id, episode_no, state FROM signals WHERE service_id = ? AND rule_key = 'consecutive_low_activity' AND state IN ('open', 'acknowledged') ORDER BY episode_no DESC LIMIT 1",
  )
  bind_str(active_stmt, 1, service_id)
  let mut active_id = ""
  let mut active_ep = 0
  try {
    if active_stmt.step() {
      active_id = col_str(active_stmt, 0)
      active_ep = col_int(active_stmt, 1)
    }
  } catch { _ => () }
  active_stmt.finalize() catch { _ => () }

  if recent_values.length() == 0 {
    return
  }

  let (latest_period, latest_val) = recent_values[0]
  if latest_val >= threshold {
    // Recovered! Resolve active episode if any
    if active_id != "" {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE signals SET state = 'resolved', resolved_at = ?, updated_at = ?, detail = detail || ' | ' || ? WHERE id = ?",
      )
      bind_str(upd, 1, now)
      bind_str(upd, 2, now)
      bind_str(upd, 3, "周期 \{latest_period} 活跃度恢复至 \{latest_val} 分，Episode #\{active_ep} 已关闭")
      bind_str(upd, 4, active_id)
      step_and_finalize(upd)
    }
    return
  }

  // Latest is low (< threshold). Check if 2 consecutive periods are low.
  if recent_values.length() >= 2 {
    let (prev_period, prev_val) = recent_values[1]
    if prev_val < threshold {
      if active_id != "" {
        // Deduplicate: update detail on existing active episode without creating a duplicate signal
        let upd = prepare_stmt(
          self.conn,
          "UPDATE signals SET detail = ?, updated_at = ? WHERE id = ?",
        )
        bind_str(
          upd,
          1,
          "连续低活跃（\{prev_period}: \{prev_val} 分，\{latest_period}: \{latest_val} 分），维持 Episode #\{active_ep} 活动告警",
        )
        bind_str(upd, 2, now)
        bind_str(upd, 3, active_id)
        step_and_finalize(upd)
      } else {
        // Determine next episode_no
        let max_stmt = prepare_stmt(
          self.conn,
          "SELECT COALESCE(MAX(episode_no), 0) FROM signals WHERE service_id = ? AND rule_key = 'consecutive_low_activity'",
        )
        bind_str(max_stmt, 1, service_id)
        let mut max_ep = 0
        try {
          if max_stmt.step() {
            max_ep = col_int(max_stmt, 0)
          }
        } catch { _ => () }
        max_stmt.finalize() catch { _ => () }
        let next_ep = max_ep + 1
        let ins = prepare_stmt(
          self.conn,
          "INSERT INTO signals(id, service_id, customer_id, rule_key, episode_no, state, severity, title, detail, opened_at, created_at, updated_at) VALUES (?, ?, ?, 'consecutive_low_activity', ?, 'open', 'critical', ?, ?, ?, ?, ?)",
        )
        bind_str(ins, 1, next_id("sig"))
        bind_str(ins, 2, service_id)
        bind_str(ins, 3, customer_id)
        bind_int(ins, 4, next_ep)
        bind_str(ins, 5, "连续两期活跃度低于 60 分（Episode #\{next_ep}）")
        bind_str(
          ins,
          6,
          "\{prev_period}(\{prev_val} 分) 与 \{latest_period}(\{latest_val} 分) 连续低活跃，需人工认领并评估挽回计划",
        )
        bind_str(ins, 7, now)
        bind_str(ins, 8, now)
        bind_str(ins, 9, now)
        step_and_finalize(ins)
      }
    }
  }
}

///|
/// Idempotently record a renewal reminder so service restarts never duplicate reminders.
/// Returns true if a new reminder was created, false if it already existed.
pub fn Store::ensure_renewal_reminder(
  self : Store,
  cycle_id : String,
  threshold_days : Int32,
  recipient_id : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let check = prepare_stmt(
    self.conn,
    "SELECT id FROM renewal_reminders WHERE cycle_id = ? AND threshold_days = ? AND recipient_id = ?",
  )
  bind_str(check, 1, cycle_id)
  bind_int(check, 2, threshold_days)
  bind_int(check, 3, recipient_id)
  let mut exists = false
  try {
    if check.step() {
      exists = true
    }
  } catch { _ => () }
  check.finalize() catch { _ => () }
  if exists {
    return false
  }
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO renewal_reminders(id, cycle_id, threshold_days, recipient_id, sent_at) VALUES (?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, next_id("rem"))
  bind_str(ins, 2, cycle_id)
  bind_int(ins, 3, threshold_days)
  bind_int(ins, 4, recipient_id)
  bind_str(ins, 5, @plugin_kit.now_iso())
  step_and_finalize(ins)
  true
}

///|
pub fn parse_csv_rows(csv_text : String) -> Array[Array[String]] {
  let cleaned = if csv_text.has_prefix("\uFEFF") {
    csv_text[1:].to_owned()
  } else {
    csv_text
  }
  let rows : Array[Array[String]] = []
  let mut row : Array[String] = []
  let buf = StringBuilder()
  let mut in_quotes = false
  let chars = cleaned.to_array()
  let n = chars.length()
  let mut i = 0
  while i < n {
    let ch = chars[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < n && chars[i + 1] == '"' {
          buf.write_char('"')
          i = i + 2
          continue
        } else {
          in_quotes = false
        }
      } else {
        buf.write_char(ch)
      }
    } else if ch == '"' {
      in_quotes = true
    } else if ch == ',' {
      row.push(buf.to_string().trim().to_owned())
      buf.reset()
    } else if ch == '\r' {
      ()
    } else if ch == '\n' {
      row.push(buf.to_string().trim().to_owned())
      buf.reset()
      let non_empty = row.iter().any(fn(cell) { cell != "" })
      if non_empty {
        rows.push(row)
      }
      row = []
    } else {
      buf.write_char(ch)
    }
    i = i + 1
  }
  row.push(buf.to_string().trim().to_owned())
  if row.iter().any(fn(cell) { cell != "" }) {
    rows.push(row)
  }
  rows
}
