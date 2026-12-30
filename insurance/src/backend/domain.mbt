///|
/// Pure deterministic domain calculation and validation engine for Insurance Claims:
/// - Coverage window matching (expired policy never blocks in-term incidents; out-of-term marks manual review, never auto-denies)
/// - Transparent recovery estimation with deductible / ratio / per-event / sublimit / aggregate caps
/// - Explicit manual_assessment_required flag for non-standard deductible orderings (no fake precision!)
/// - Estimate NEVER reserves limits or creates receipts.

///|
pub(all) struct EstimateInput {
  eligible_minor : Int64
  deductible_mode : String // "fixed_before_ratio" | "percentage_deductible" | "limit_before_deductible" | "manual_required"
  fixed_deductible_minor : Int64
  deductible_ratio_scaled : Int64 // basis points: 1000 = 10%
  min_deductible_minor : Int64
  payout_ratio_scaled : Int64 // basis points: 8000 = 80%, 10000 = 100%
  per_event_remaining_minor : Int64
  sublimit_remaining_minor : Int64? // None if no sublimit applies
  aggregate_remaining_minor : Int64
  currency : String
}

///|
pub(all) struct EstimateResult {
  manual_assessment_required : Bool
  manual_reason : String
  estimated_minor : Int64? // None when manual_assessment_required == true
  deductible_applied_minor : Int64
  after_deductible_minor : Int64
  before_cap_minor : Int64
  effective_cap_minor : Int64
  binding_cap_reason : String // "none" | "per_event_limit" | "sublimit" | "aggregate_limit"
  formula_display : String
  rounding_rule : String
  disclaimer : String
}

///|
pub fn EstimateResult::to_json(self : EstimateResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["manual_assessment_required"] = Json::boolean(
    self.manual_assessment_required,
  )
  m["manual_reason"] = Json::string(self.manual_reason)
  match self.estimated_minor {
    Some(v) => {
      m["estimated_minor"] = Json::number(v.to_double())
      m["estimated_display"] = Json::string(format_minor(v))
    }
    None => {
      m["estimated_minor"] = Json::null()
      m["estimated_display"] = Json::string("人工核赔")
    }
  }
  m["deductible_applied_minor"] = Json::number(
    self.deductible_applied_minor.to_double(),
  )
  m["after_deductible_minor"] = Json::number(
    self.after_deductible_minor.to_double(),
  )
  m["before_cap_minor"] = Json::number(self.before_cap_minor.to_double())
  m["effective_cap_minor"] = Json::number(self.effective_cap_minor.to_double())
  m["binding_cap_reason"] = Json::string(self.binding_cap_reason)
  m["formula_display"] = Json::string(self.formula_display)
  m["rounding_rule"] = Json::string(self.rounding_rule)
  m["disclaimer"] = Json::string(self.disclaimer)
  Json::object(m)
}

///|
/// High-precision integer rounding: round(value * numerator / denominator) half-up using BigInt to prevent overflow.
pub fn mul_div_round_half_up(
  value : Int64,
  numerator : Int64,
  denominator : Int64,
) -> Int64 {
  if denominator <= 0L || value <= 0L || numerator <= 0L {
    return 0L
  }
  let v = @bigint.BigInt::from_int64(value)
  let n = @bigint.BigInt::from_int64(numerator)
  let d = @bigint.BigInt::from_int64(denominator)
  let half = d / @bigint.BigInt::from_int(2)
  let res = (v * n + half) / d
  res.to_int64()
}

///|
/// Transparent recovery calculation per §5.③:
/// - Default: max(0, eligible - fixed_deductible) * payout_ratio, then min(per_event_rem, sublimit_rem, aggregate_rem)
/// - Explicitly configured variants: percentage_deductible, limit_before_deductible
/// - Anything unrepresentable / manual_required returns manual_assessment_required=true and estimated_minor=None!
pub fn calculate_recovery_estimate(input : EstimateInput) -> EstimateResult {
  let disclaimer = "估算待保险人核定（系统测算仅供参考，不替代保险条款及专业法律意见，不占用保单限额）"
  let rounding_rule = "HALF_UP_MINOR_UNIT_BPS_10000"
  let eligible = if input.eligible_minor < 0L { 0L } else { input.eligible_minor }
  let per_ev_rem = if input.per_event_remaining_minor < 0L {
    0L
  } else {
    input.per_event_remaining_minor
  }
  let agg_rem = if input.aggregate_remaining_minor < 0L {
    0L
  } else {
    input.aggregate_remaining_minor
  }

  // Compute tightest remaining limit cap
  let mut cap = per_ev_rem
  let mut cap_reason = "per_event_limit"
  match input.sublimit_remaining_minor {
    Some(sr) => {
      let s = if sr < 0L { 0L } else { sr }
      if s < cap {
        cap = s
        cap_reason = "sublimit"
      }
    }
    None => ()
  }
  if agg_rem < cap {
    cap = agg_rem
    cap_reason = "aggregate_limit"
  }

  let mode = input.deductible_mode.trim().to_owned().to_lower()

  // Unsupported or explicitly flagged manual deductible order -> NO fake precision!
  if mode != "fixed_before_ratio" &&
    mode != "percentage_deductible" &&
    mode != "limit_before_deductible" {
    return {
      manual_assessment_required: true,
      manual_reason: "当前条款免赔顺序或复杂分摊规则（\{input.deductible_mode}）无法由默认公式准确表达，须转人工核赔，系统不输出确定估算金额。",
      estimated_minor: None,
      deductible_applied_minor: 0L,
      after_deductible_minor: eligible,
      before_cap_minor: 0L,
      effective_cap_minor: cap,
      binding_cap_reason: cap_reason,
      formula_display: "人工核赔（条款规则超出模板表达边界）",
      rounding_rule,
      disclaimer,
    }
  }

  if input.payout_ratio_scaled < 0L || input.payout_ratio_scaled > 10000L {
    return {
      manual_assessment_required: true,
      manual_reason: "赔付比例配置超出 0%–100% 合法区间，请人工核赔复核。",
      estimated_minor: None,
      deductible_applied_minor: 0L,
      after_deductible_minor: eligible,
      before_cap_minor: 0L,
      effective_cap_minor: cap,
      binding_cap_reason: cap_reason,
      formula_display: "人工核赔（赔付比例异常）",
      rounding_rule,
      disclaimer,
    }
  }

  if mode == "limit_before_deductible" {
    let capped_loss = if eligible > cap { cap } else { eligible }
    let ded = if input.fixed_deductible_minor < 0L {
      0L
    } else {
      input.fixed_deductible_minor
    }
    let after_ded = if capped_loss > ded { capped_loss - ded } else { 0L }
    let est = mul_div_round_half_up(after_ded, input.payout_ratio_scaled, 10000L)
    let ratio_pct = (input.payout_ratio_scaled / 100L).to_string()
    let binding = if eligible > cap { cap_reason } else { "none" }
    return {
      manual_assessment_required: false,
      manual_reason: "",
      estimated_minor: Some(est),
      deductible_applied_minor: ded,
      after_deductible_minor: after_ded,
      before_cap_minor: eligible,
      effective_cap_minor: cap,
      binding_cap_reason: binding,
      formula_display: "max(0, min(\{format_minor(eligible)}, \{format_minor(cap)}) - \{format_minor(ded)}) × \{ratio_pct}% = \{format_minor(est)} \{input.currency}",
      rounding_rule,
      disclaimer,
    }
  }

  let ded = if mode == "percentage_deductible" {
    let pct_ded = mul_div_round_half_up(
      eligible,
      input.deductible_ratio_scaled,
      10000L,
    )
    if pct_ded < input.min_deductible_minor {
      input.min_deductible_minor
    } else {
      pct_ded
    }
  } else if input.fixed_deductible_minor < 0L {
    0L
  } else {
    input.fixed_deductible_minor
  }

  let after_ded = if eligible > ded { eligible - ded } else { 0L }
  let before_cap = mul_div_round_half_up(
    after_ded,
    input.payout_ratio_scaled,
    10000L,
  )
  let est = if before_cap > cap { cap } else { before_cap }
  let binding = if before_cap > cap { cap_reason } else { "none" }
  let ratio_pct = (input.payout_ratio_scaled / 100L).to_string()
  let formula_display = if before_cap > cap {
    "min((max(0, \{format_minor(eligible)} - \{format_minor(ded)}) × \{ratio_pct}% = \{format_minor(before_cap)}), 剩余额度 \{format_minor(cap)}) = \{format_minor(est)} \{input.currency}"
  } else {
    "max(0, \{format_minor(eligible)} - \{format_minor(ded)}) × \{ratio_pct}% = \{format_minor(est)} \{input.currency}"
  }

  {
    manual_assessment_required: false,
    manual_reason: "",
    estimated_minor: Some(est),
    deductible_applied_minor: ded,
    after_deductible_minor: after_ded,
    before_cap_minor: before_cap,
    effective_cap_minor: cap,
    binding_cap_reason: binding,
    formula_display,
    rounding_rule,
    disclaimer,
  }
}

///|
/// Evaluate whether an incident occurred inside a policy term's coverage window.
/// Rules (IN-05):
/// - Expired policy (`expired`) does NOT block claims whose incident occurred within [start_at, end_at].
/// - Incident outside [start_at, end_at] is flagged as "outside_coverage_manual_review", NEVER auto-denied!
/// - Cancelled policy is flagged as "policy_cancelled_manual_review".
pub fn evaluate_coverage_window(
  occurred_at : String,
  reported_at : String,
  start_at : String,
  end_at : String,
  policy_status : String,
  report_window_hours : Int32,
) -> (Bool, String, Array[String]) {
  let warnings : Array[String] = []
  let in_window = occurred_at >= start_at && occurred_at <= end_at

  if policy_status == "cancelled" {
    warnings.push("保单当前为已退保/取消状态，请人工核对事故发生时保单是否仍具法律效力（不自动拒赔）")
  } else if policy_status == "expired" && in_window {
    warnings.push("保单期间已届满，但事故发生在保障期内，依法仍可继续理赔")
  } else if policy_status == "draft" {
    warnings.push("保单尚处于草稿待核对状态，正式索赔前需双人核对原单条款")
  }

  if !in_window {
    warnings.push("事发时间不在该保单保障期间（\{start_at} 至 \{end_at}）内，已标记为「待人工核查」，系统不自动拒赔")
  }

  // Late report heuristic check (only warns, never auto-denies!)
  if report_window_hours > 0 {
    match (@plugin_kit.parse_iso_to_ms(occurred_at), @plugin_kit.parse_iso_to_ms(reported_at)) {
      (Some(occ_ms), Some(rep_ms)) => {
        let diff_hours = (rep_ms - occ_ms) / 3_600_000L
        if diff_hours > report_window_hours.to_int64() {
          warnings.push("报案时间距事发已超 \{diff_hours} 小时（条款提示报案窗口 \{report_window_hours} 小时），仅标待专业确认，不自动拒赔")
        }
      }
      _ => ()
    }
  }

  let match_status = if !in_window {
    "outside_coverage_manual_review"
  } else if policy_status == "cancelled" {
    "policy_cancelled_manual_review"
  } else if policy_status == "expired" {
    "in_coverage_expired_policy"
  } else {
    "in_coverage"
  }

  (in_window, match_status, warnings)
}

///|
/// Parse deductible_json from a coverage record.
pub fn parse_deductible_config(
  deductible_json : String,
) -> (String, Int64, Int64, Int64) {
  let parsed = @json.parse(deductible_json) catch { _ => return ("fixed_before_ratio", 0L, 0L, 0L) }
  match parsed {
    Object(m) => {
      let mode = match m.get("mode") {
        Some(String(s)) if s.trim().to_owned() != "" => s.trim().to_owned()
        _ => "fixed_before_ratio"
      }
      let fixed = j_int64(m, "fixed_minor")
      let ratio = j_int64(m, "ratio_scaled")
      let min_d = j_int64(m, "min_minor")
      (mode, fixed, ratio, min_d)
    }
    _ => ("fixed_before_ratio", 0L, 0L, 0L)
  }
}

///|
/// Extract sublimit for a given category from sublimit_json (e.g. {"water_damage": 4000000}).
pub fn parse_sublimit_for_category(
  sublimit_json : String,
  category : String,
) -> Int64? {
  if category == "" {
    return None
  }
  let parsed = @json.parse(sublimit_json) catch { _ => return None }
  match parsed {
    Object(m) =>
      match m.get(category) {
        Some(Number(n, ..)) => Some(n.to_int64())
        Some(String(s)) =>
          match (@string.parse_int64(s.trim().to_owned()) catch { _ => -1L }) {
            v if v >= 0L => Some(v)
            _ => None
          }
        _ => None
      }
    _ => None
  }
}
