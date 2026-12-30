///|
/// Pure deterministic integer-cent & basis-point commission calculation engine.
/// Zero floating-point error: all money is Int64 cents, all rates/splits are Int64 basis points (10000 = 100%).

///|
pub fn abs_i64(v : Int64) -> Int64 {
  if v < 0L { -v } else { v }
}

///|
/// Exact half-up multiplication of integer cents by integer basis points (10000 bps = 100%).
pub fn mul_bps(
  amount_cents : Int64,
  bps : Int64,
) -> Int64 raise @plugin_kit.ApiFail {
  if abs_i64(amount_cents) > MAX_SAFE_CENTS {
    raise @plugin_kit.BadRequest("AMOUNT_OVERFLOW", "金额超出安全整数计算范围")
  }
  if abs_i64(bps) > 1_000_000L {
    raise @plugin_kit.BadRequest("BPS_OVERFLOW", "比例基点超出安全计算范围")
  }
  if amount_cents == 0L || bps == 0L {
    return 0L
  }
  let neg = (amount_cents < 0L && bps > 0L) || (amount_cents > 0L && bps < 0L)
  let a = abs_i64(amount_cents)
  let b = abs_i64(bps)
  let res = (a * b + 5_000L) / BPS_SCALE
  if neg { -res } else { res }
}

///|
/// Validate plan rule combinations and strictly reject mixed split/tier modes.
pub fn validate_plan_config(
  basis : String,
  calc_mode : String,
  split_mode : String,
  tiers : Array[PlanTier],
  probation_bps : Int64,
  min_margin_bps : Int64,
  cap_cents : Int64,
  floor_cents : Int64,
  use_personal_cumulative_flag~ : Bool? = None,
) -> Unit raise @plugin_kit.ApiFail {
  match basis {
    "deal" | "invoice" | "receipt" => ()
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_BASIS",
        "计提口径必须为 deal（成交）、invoice（开票）或 receipt（回款）",
      )
  }
  match calc_mode {
    "progressive" | "cliff" => ()
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_CALC_MODE",
        "阶梯模式必须为 progressive（累进）或 cliff（全额跳档）",
      )
  }
  match split_mode {
    "personal_cumulative" | "deal_pool" => ()
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_SPLIT_MODE",
        "分摊模式必须为 personal_cumulative（个人累计阶梯）或 deal_pool（先算单笔池再分）",
      )
  }
  if use_personal_cumulative_flag is Some(true) && split_mode == "deal_pool" {
    raise @plugin_kit.BadRequest(
      "CONFLICTING_SPLIT_MODE",
      "先算单笔池再分（deal_pool）与按个人累计阶梯（personal_cumulative）互斥，不可混用",
    )
  }
  if probation_bps < 0L || probation_bps > 20_000L {
    raise @plugin_kit.BadRequest("INVALID_PROBATION_BPS", "试用期系数须在 0%–200% 之间")
  }
  if min_margin_bps < 0L || min_margin_bps > 10_000L {
    raise @plugin_kit.BadRequest("INVALID_MARGIN_BPS", "毛利门槛须在 0%–100% 之间")
  }
  if cap_cents < 0L || floor_cents < 0L {
    raise @plugin_kit.BadRequest("INVALID_CAP_FLOOR", "封顶与保底金额不可为负数")
  }
  if cap_cents > 0L && floor_cents > 0L && floor_cents > cap_cents {
    raise @plugin_kit.BadRequest("INVALID_CAP_FLOOR", "保底金额不可大于封顶金额")
  }
  if tiers.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_TIERS", "提成方案至少需要配置 1 个阶梯档位")
  }
  let sorted = sort_tiers(tiers)
  let mut prev_max : Int64 = 0L
  for i, t in sorted {
    if t.min_cents < 0L {
      raise @plugin_kit.BadRequest("INVALID_TIER_MIN", "阶梯下限不可为负数")
    }
    if t.max_cents >= 0L && t.max_cents <= t.min_cents {
      raise @plugin_kit.BadRequest("INVALID_TIER_RANGE", "阶梯上限必须大于下限")
    }
    if t.rate_bps < 0L || t.rate_bps > 10_000L {
      raise @plugin_kit.BadRequest("INVALID_TIER_RATE", "阶梯比例须在 0%–100% 之间")
    }
    if i > 0 {
      if prev_max < 0L {
        raise @plugin_kit.BadRequest("OVERLAPPING_TIERS", "无上限档位只能作为最后一个阶梯")
      }
      if t.min_cents < prev_max {
        raise @plugin_kit.BadRequest("OVERLAPPING_TIERS", "阶梯区间存在重叠")
      }
    }
    prev_max = t.max_cents
  }
}

///|
pub fn sort_tiers(tiers : Array[PlanTier]) -> Array[PlanTier] {
  let out = tiers.copy()
  out.sort_by(fn(a, b) {
    if a.min_cents < b.min_cents {
      -1
    } else if a.min_cents > b.min_cents {
      1
    } else if a.sort_order < b.sort_order {
      -1
    } else if a.sort_order > b.sort_order {
      1
    } else {
      0
    }
  })
  out
}

///|
/// Validate that split basis points sum strictly to 10000 (100.00%).
pub fn validate_splits_bps(
  splits : Array[SalesSplit],
) -> Unit raise @plugin_kit.ApiFail {
  if splits.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_SPLITS", "分摊人员不能为空")
  }
  let mut sum : Int64 = 0L
  let seen : Map[Int32, Bool] = Map([])
  for s in splits {
    if s.user_id <= 0 {
      raise @plugin_kit.BadRequest("INVALID_SPLIT_USER", "分摊成员 ID 无效")
    }
    if s.bps <= 0L {
      raise @plugin_kit.BadRequest("INVALID_SPLIT_BPS", "每人分摊基点必须大于 0")
    }
    if seen.get(s.user_id) is Some(true) {
      raise @plugin_kit.BadRequest("DUPLICATE_SPLIT_USER", "同一订单不可重复分摊给同一成员")
    }
    seen[s.user_id] = true
    sum = sum + s.bps
  }
  if sum != BPS_SCALE {
    raise @plugin_kit.BadRequest(
      "INVALID_SPLIT_SUM",
      "多人分摊基点总和必须严格等于 10000（当前为 \{sum}）",
    )
  }
}

///|
pub(all) struct SplitAllocation {
  user_id : Int32
  user_name : String
  bps : Int64
  allocated_cents : Int64
}

///|
/// Largest Remainder Method (Hamilton method) + deterministic fixed user order (user_id ASC).
/// Guarantee: sum(allocated_cents) === total_cents for any integer total_cents (including 1 cent split 3 ways).
pub fn allocate_by_bps(
  total_cents : Int64,
  splits : Array[SalesSplit],
) -> Array[SplitAllocation] raise @plugin_kit.ApiFail {
  validate_splits_bps(splits)
  if abs_i64(total_cents) > MAX_SAFE_CENTS {
    raise @plugin_kit.BadRequest("AMOUNT_OVERFLOW", "分摊金额超出安全整数范围")
  }
  // Fixed deterministic user ordering: user_id ASC
  let ordered = splits.copy()
  ordered.sort_by(fn(a, b) {
    if a.user_id < b.user_id {
      -1
    } else if a.user_id > b.user_id {
      1
    } else {
      0
    }
  })

  let sign : Int64 = if total_cents < 0L { -1L } else { 1L }
  let abs_total = abs_i64(total_cents)
  let n = ordered.length()
  let floors : Array[Int64] = Array::make(n, 0L)
  let rems : Array[Int64] = Array::make(n, 0L)
  let indices : Array[Int] = []
  let mut floor_sum : Int64 = 0L

  for i in 0..<n {
    let numer = abs_total * ordered[i].bps
    let fl = numer / BPS_SCALE
    let rm = numer % BPS_SCALE
    floors[i] = fl
    rems[i] = rm
    floor_sum = floor_sum + fl
    indices.push(i)
  }

  let mut leftover = abs_total - floor_sum
  // Sort by remainder DESC, then fixed user_id ASC
  indices.sort_by(fn(ia, ib) {
    if rems[ia] > rems[ib] {
      -1
    } else if rems[ia] < rems[ib] {
      1
    } else if ordered[ia].user_id < ordered[ib].user_id {
      -1
    } else if ordered[ia].user_id > ordered[ib].user_id {
      1
    } else {
      0
    }
  })

  let mut k = 0
  while leftover > 0L && k < n {
    let idx = indices[k]
    floors[idx] = floors[idx] + 1L
    leftover = leftover - 1L
    k = k + 1
  }

  let out : Array[SplitAllocation] = []
  for i in 0..<n {
    let sp = ordered[i]
    out.push({
      user_id: sp.user_id,
      user_name: sp.user_name,
      bps: sp.bps,
      allocated_cents: floors[i] * sign,
    })
  }
  out
}

///|
pub(all) struct NetBaseResult {
  gross_cents : Int64
  tax_deducted_cents : Int64
  net_after_tax_cents : Int64
  cost_deducted_cents : Int64
  base_cents : Int64
  margin_bps : Int64
  margin_passed : Bool
}

///|
/// Compute commissionable base after optional tax deduction, cost deduction, and gross margin threshold check.
pub fn compute_net_base(
  gross_cents : Int64,
  tax_rate_bps : Int64,
  tax_amount_cents : Int64,
  cost_cents : Int64,
  deduct_tax : Bool,
  deduct_cost : Bool,
  min_margin_bps : Int64,
) -> NetBaseResult raise @plugin_kit.ApiFail {
  if abs_i64(gross_cents) > MAX_SAFE_CENTS {
    raise @plugin_kit.BadRequest("AMOUNT_OVERFLOW", "业绩金额超出安全范围")
  }
  let tax_deducted = if !deduct_tax {
    0L
  } else if tax_amount_cents > 0L {
    tax_amount_cents
  } else if tax_rate_bps > 0L {
    // gross = net * (1 + tax_rate) => net = gross * 10000 / (10000 + tax_rate_bps)
    let net = (gross_cents * BPS_SCALE + (BPS_SCALE + tax_rate_bps) / 2L) /
      (BPS_SCALE + tax_rate_bps)
    gross_cents - net
  } else {
    0L
  }
  let net_after_tax = gross_cents - tax_deducted
  let cost_deducted = if deduct_cost { cost_cents } else { 0L }
  let raw_base = net_after_tax - cost_deducted
  let base_cents = if raw_base < 0L { 0L } else { raw_base }

  // Gross margin = (net_after_tax - cost_cents) / net_after_tax * 10000
  let margin_bps : Int64 = if net_after_tax > 0L {
    let profit = net_after_tax - cost_cents
    (profit * BPS_SCALE + net_after_tax / 2L) / net_after_tax
  } else {
    0L
  }
  let margin_passed = min_margin_bps <= 0L || margin_bps >= min_margin_bps
  {
    gross_cents,
    tax_deducted_cents: tax_deducted,
    net_after_tax_cents: net_after_tax,
    cost_deducted_cents: cost_deducted,
    base_cents: if margin_passed { base_cents } else { 0L },
    margin_bps,
    margin_passed,
  }
}

///|
pub(all) struct TierEvalResult {
  commission_cents : Int64
  triggered_tier_label : String
  effective_rate_bps : Int64
  slices : Array[Json]
}

///|
fn tier_label(t : PlanTier, idx : Int) -> String {
  let lo = format_cents_rmb(t.min_cents)
  let hi = if t.max_cents < 0L { "∞" } else { format_cents_rmb(t.max_cents) }
  "T\{idx + 1} (\{lo}–\{hi} @ \{format_bps_pct(t.rate_bps)})"
}

///|
/// Evaluate cumulative commission function F(total_cents) for both progressive and cliff (retroactive) modes.
/// Blocking example: Tier1 [0, 10000) @ 5%, Tier2 [10000, ∞) @ 10%:
/// - total = 12000 (1_200_000 cents):
///   - progressive => 10000*5% + 2000*10% = 500 + 200 = 700 (70_000 cents)
///   - cliff       => 12000*10% = 1200 (120_000 cents)
pub fn eval_tier_cumulative(
  total_cents : Int64,
  calc_mode : String,
  tiers : Array[PlanTier],
) -> TierEvalResult raise @plugin_kit.ApiFail {
  if total_cents <= 0L || tiers.length() == 0 {
    return {
      commission_cents: 0L,
      triggered_tier_label: "—",
      effective_rate_bps: 0L,
      slices: [],
    }
  }
  let sorted = sort_tiers(tiers)
  let slices : Array[Json] = []

  if calc_mode == "cliff" {
    // Full retroactive cliff: pick highest tier where total_cents > min_cents (or first tier when total_cents > 0)
    let mut matched_idx = 0
    for i, t in sorted {
      if i == 0 {
        matched_idx = 0
      } else if total_cents > t.min_cents {
        matched_idx = i
      }
    }
    let tier = sorted[matched_idx]
    let comm = mul_bps(total_cents, tier.rate_bps) + tier.fixed_cents
    let lbl = tier_label(tier, matched_idx)
    let s_obj : Map[String, Json] = Map([])
    s_obj["tier"] = Json::string(lbl)
    s_obj["sliceBaseCents"] = Json::number(total_cents.to_double())
    s_obj["rateBps"] = Json::number(tier.rate_bps.to_double())
    s_obj["fixedCents"] = Json::number(tier.fixed_cents.to_double())
    s_obj["commissionCents"] = Json::number(comm.to_double())
    slices.push(Json::object(s_obj))
    return {
      commission_cents: comm,
      triggered_tier_label: lbl,
      effective_rate_bps: tier.rate_bps,
      slices,
    }
  }

  // Default: progressive tiered cumulative function
  let mut total_comm : Int64 = 0L
  let mut last_label = "—"
  let mut last_rate : Int64 = 0L
  for i, t in sorted {
    if total_cents <= t.min_cents {
      break
    }
    let upper = if t.max_cents < 0L || total_cents < t.max_cents {
      total_cents
    } else {
      t.max_cents
    }
    let slice_base = upper - t.min_cents
    if slice_base > 0L {
      let slice_comm = mul_bps(slice_base, t.rate_bps) + t.fixed_cents
      total_comm = total_comm + slice_comm
      let lbl = tier_label(t, i)
      last_label = lbl
      last_rate = t.rate_bps
      let s_obj : Map[String, Json] = Map([])
      s_obj["tier"] = Json::string(lbl)
      s_obj["sliceBaseCents"] = Json::number(slice_base.to_double())
      s_obj["rateBps"] = Json::number(t.rate_bps.to_double())
      s_obj["fixedCents"] = Json::number(t.fixed_cents.to_double())
      s_obj["commissionCents"] = Json::number(slice_comm.to_double())
      slices.push(Json::object(s_obj))
    }
  }
  {
    commission_cents: total_comm,
    triggered_tier_label: last_label,
    effective_rate_bps: last_rate,
    slices,
  }
}

///|
pub(all) struct IncrementalCalcResult {
  commission_cents : Int64
  cum_before_cents : Int64
  cum_after_cents : Int64
  triggered_tier_label : String
  effective_rate_bps : Int64
  formula_text : String
  formula_json : String
}

///|
/// Compute incremental commission by cumulative difference: F(cum_before + delta_base) - F(cum_before),
/// then apply fixed per-order bonus and probation multiplier.
pub fn compute_incremental_commission(
  cum_before_cents : Int64,
  delta_base_cents : Int64,
  calc_mode : String,
  tiers : Array[PlanTier],
  fixed_bonus_cents : Int64,
  probation_bps : Int64,
  is_probation : Bool,
  margin_passed : Bool,
  margin_bps : Int64,
  min_margin_bps : Int64,
  split_bps : Int64,
) -> IncrementalCalcResult raise @plugin_kit.ApiFail {
  if !margin_passed {
    let f_obj : Map[String, Json] = Map([])
    f_obj["mode"] = Json::string(calc_mode)
    f_obj["marginPassed"] = Json::boolean(false)
    f_obj["marginBps"] = Json::number(margin_bps.to_double())
    f_obj["minMarginBps"] = Json::number(min_margin_bps.to_double())
    f_obj["resultCents"] = Json::number(0.0)
    let text = "毛利率 \{format_bps_pct(margin_bps)} 低于门槛 \{format_bps_pct(min_margin_bps)} → 提成 ¥0.00"
    return {
      commission_cents: 0L,
      cum_before_cents,
      cum_after_cents: cum_before_cents,
      triggered_tier_label: "未达毛利门槛",
      effective_rate_bps: 0L,
      formula_text: text,
      formula_json: Json::object(f_obj).stringify(),
    }
  }

  let cum_after = cum_before_cents + delta_base_cents
  let before_eval = eval_tier_cumulative(cum_before_cents, calc_mode, tiers)
  let after_eval = eval_tier_cumulative(cum_after, calc_mode, tiers)
  let raw_delta = after_eval.commission_cents - before_eval.commission_cents
  let bonus_share = if fixed_bonus_cents > 0L && delta_base_cents > 0L {
    mul_bps(fixed_bonus_cents, split_bps)
  } else {
    0L
  }
  let pre_probation = raw_delta + bonus_share
  let final_comm = if is_probation && probation_bps != BPS_SCALE {
    mul_bps(pre_probation, probation_bps)
  } else {
    pre_probation
  }

  let mode_cn = if calc_mode == "cliff" { "全额跳档" } else { "阶梯累进" }
  let prob_part = if is_probation && probation_bps != BPS_SCALE {
    " × 试用期\{format_bps_pct(probation_bps)}"
  } else {
    ""
  }
  let bonus_part = if bonus_share > 0L {
    " + 固定奖\{format_cents_rmb(bonus_share)}"
  } else {
    ""
  }
  let formula_text = "[\{mode_cn}] F(\{format_cents_rmb(cum_after)}) \{format_cents_rmb(after_eval.commission_cents)} − F(\{format_cents_rmb(cum_before_cents)}) \{format_cents_rmb(before_eval.commission_cents)}\{bonus_part}\{prob_part} = \{format_cents_rmb(final_comm)}"

  let f_obj : Map[String, Json] = Map([])
  f_obj["mode"] = Json::string(calc_mode)
  f_obj["cumBeforeCents"] = Json::number(cum_before_cents.to_double())
  f_obj["deltaBaseCents"] = Json::number(delta_base_cents.to_double())
  f_obj["cumAfterCents"] = Json::number(cum_after.to_double())
  f_obj["fBeforeCents"] = Json::number(before_eval.commission_cents.to_double())
  f_obj["fAfterCents"] = Json::number(after_eval.commission_cents.to_double())
  f_obj["rawDeltaCents"] = Json::number(raw_delta.to_double())
  f_obj["fixedBonusShareCents"] = Json::number(bonus_share.to_double())
  f_obj["isProbation"] = Json::boolean(is_probation)
  f_obj["probationBps"] = Json::number(probation_bps.to_double())
  f_obj["splitBps"] = Json::number(split_bps.to_double())
  f_obj["marginPassed"] = Json::boolean(true)
  f_obj["marginBps"] = Json::number(margin_bps.to_double())
  f_obj["triggeredTier"] = Json::string(after_eval.triggered_tier_label)
  f_obj["afterSlices"] = Json::array(after_eval.slices)
  f_obj["resultCents"] = Json::number(final_comm.to_double())

  {
    commission_cents: final_comm,
    cum_before_cents,
    cum_after_cents: cum_after,
    triggered_tier_label: after_eval.triggered_tier_label,
    effective_rate_bps: after_eval.effective_rate_bps,
    formula_text,
    formula_json: Json::object(f_obj).stringify(),
  }
}

///|
pub(all) struct ClawbackResult {
  clawback_cents : Int64 // <= 0
  should_earn_cents : Int64
  already_net_earned_cents : Int64
  remaining_recoverable_cents : Int64
  formula_text : String
  formula_json : String
}

///|
/// Cross-period refund clawback:
/// Recomputes what the original period SHOULD have earned using the original frozen plan & cumulative base,
/// subtracts what has already been earned (net of previous clawbacks), and caps clawback so total clawback
/// NEVER exceeds the original earned commission.
pub fn compute_cross_period_clawback(
  orig_period : String,
  orig_cum_before_cents : Int64,
  orig_base_cents : Int64,
  orig_earned_cents : Int64,
  already_clawed_cents : Int64, // <= 0
  total_refunded_base_cents : Int64, // >= 0 (cumulative refunded base on this order for this user)
  orig_calc_mode : String,
  orig_tiers : Array[PlanTier],
  orig_probation_bps : Int64,
  is_probation : Bool,
) -> ClawbackResult raise @plugin_kit.ApiFail {
  let already_net_earned = orig_earned_cents + already_clawed_cents
  if already_net_earned <= 0L {
    let f_obj : Map[String, Json] = Map([])
    f_obj["origPeriod"] = Json::string(orig_period)
    f_obj["origEarnedCents"] = Json::number(orig_earned_cents.to_double())
    f_obj["alreadyClawedCents"] = Json::number(already_clawed_cents.to_double())
    f_obj["clawbackCents"] = Json::number(0.0)
    f_obj["capped"] = Json::boolean(true)
    return {
      clawback_cents: 0L,
      should_earn_cents: 0L,
      already_net_earned_cents: 0L,
      remaining_recoverable_cents: 0L,
      formula_text: "原期(\{orig_period})已无可追回余额，本次追回 ¥0.00",
      formula_json: Json::object(f_obj).stringify(),
    }
  }

  let new_order_base = if total_refunded_base_cents >= orig_base_cents {
    0L
  } else {
    orig_base_cents - total_refunded_base_cents
  }

  let before_eval = eval_tier_cumulative(orig_cum_before_cents, orig_calc_mode, orig_tiers)
  let after_eval = eval_tier_cumulative(
    orig_cum_before_cents + new_order_base,
    orig_calc_mode,
    orig_tiers,
  )
  let raw_should = after_eval.commission_cents - before_eval.commission_cents
  let should_earn = if is_probation && orig_probation_bps != BPS_SCALE {
    mul_bps(raw_should, orig_probation_bps)
  } else {
    raw_should
  }

  let mut clawback = should_earn - already_net_earned
  if clawback > 0L {
    clawback = 0L
  }
  let mut capped = false
  if -clawback > already_net_earned {
    clawback = -already_net_earned
    capped = true
  }
  let remaining = already_net_earned + clawback
  let cap_note = if capped { "（已触发不超原累计上限）" } else { "" }
  let formula_text = "跨期原规则追回(原期 \{orig_period}): 折后应得 \{format_cents_rmb(should_earn)} − 原累计净已得 \{format_cents_rmb(already_net_earned)} = \{format_cents_rmb(clawback)}\{cap_note}"

  let f_obj : Map[String, Json] = Map([])
  f_obj["kind"] = Json::string("cross_period_clawback")
  f_obj["origPeriod"] = Json::string(orig_period)
  f_obj["origCalcMode"] = Json::string(orig_calc_mode)
  f_obj["origCumBeforeCents"] = Json::number(orig_cum_before_cents.to_double())
  f_obj["origBaseCents"] = Json::number(orig_base_cents.to_double())
  f_obj["totalRefundedBaseCents"] = Json::number(
    total_refunded_base_cents.to_double(),
  )
  f_obj["newOrderBaseCents"] = Json::number(new_order_base.to_double())
  f_obj["shouldEarnCents"] = Json::number(should_earn.to_double())
  f_obj["origEarnedCents"] = Json::number(orig_earned_cents.to_double())
  f_obj["alreadyClawedCents"] = Json::number(already_clawed_cents.to_double())
  f_obj["alreadyNetEarnedCents"] = Json::number(already_net_earned.to_double())
  f_obj["clawbackCents"] = Json::number(clawback.to_double())
  f_obj["remainingRecoverableCents"] = Json::number(remaining.to_double())
  f_obj["capped"] = Json::boolean(capped)

  {
    clawback_cents: clawback,
    should_earn_cents: should_earn,
    already_net_earned_cents: already_net_earned,
    remaining_recoverable_cents: remaining,
    formula_text,
    formula_json: Json::object(f_obj).stringify(),
  }
}

///|
/// Apply period cap and floor (floor only applies when positive commission or explicit policy).
pub fn apply_period_cap_floor(
  gross_comm_cents : Int64,
  cap_cents : Int64,
  floor_cents : Int64,
) -> Int64 {
  let mut v = gross_comm_cents
  if floor_cents > 0L && v > 0L && v < floor_cents {
    v = floor_cents
  }
  if cap_cents > 0L && v > cap_cents {
    v = cap_cents
  }
  v
}

///|
/// Parse RFC 4180 CSV with UTF-8 BOM stripping and quoted fields support.
pub fn parse_csv_rows(raw_input : String) -> Array[Array[String]] {
  let s = if raw_input.has_prefix("\u{FEFF}") {
    raw_input[1:].to_owned()
  } else {
    raw_input
  }
  let rows : Array[Array[String]] = []
  let mut current_row : Array[String] = []
  let buf = StringBuilder()
  let mut in_quotes = false
  let chars : Array[Char] = s.iter().collect()
  let len = chars.length()
  let mut i = 0
  while i < len {
    let ch = chars[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < len && chars[i + 1] == '"' {
          buf.write_char('"')
          i = i + 2
          continue
        } else {
          in_quotes = false
          i = i + 1
          continue
        }
      } else {
        buf.write_char(ch)
        i = i + 1
        continue
      }
    } else {
      if ch == '"' && buf.to_string() == "" {
        in_quotes = true
        i = i + 1
        continue
      } else if ch == ',' {
        current_row.push(buf.to_string().trim().to_owned())
        buf.reset()
        i = i + 1
        continue
      } else if ch == '\r' {
        if i + 1 < len && chars[i + 1] == '\n' {
          i = i + 1
        }
        current_row.push(buf.to_string().trim().to_owned())
        buf.reset()
        if current_row.length() > 1 || current_row[0] != "" {
          rows.push(current_row)
        }
        current_row = []
        i = i + 1
        continue
      } else if ch == '\n' {
        current_row.push(buf.to_string().trim().to_owned())
        buf.reset()
        if current_row.length() > 1 || current_row[0] != "" {
          rows.push(current_row)
        }
        current_row = []
        i = i + 1
        continue
      } else {
        buf.write_char(ch)
        i = i + 1
        continue
      }
    }
  }
  let last_cell = buf.to_string().trim().to_owned()
  if last_cell != "" || current_row.length() > 0 {
    current_row.push(last_cell)
    if current_row.length() > 1 || current_row[0] != "" {
      rows.push(current_row)
    }
  }
  rows
}

///|
/// Formula-injection safe CSV cell escaping for Excel/WPS/Sheets export.
/// Leading =, +, -, @, \t, \r in text columns are neutralized with a leading apostrophe (').
pub fn csv_formula_safe(val : String, is_numeric~ : Bool = false) -> String {
  if !is_numeric && val.length() > 0 {
    let first = val[0]
    if first == '=' ||
      first == '+' ||
      first == '-' ||
      first == '@' ||
      first == '\t' ||
      first == '\r' {
      return @plugin_kit.csv_escape("'" + val)
    }
  }
  @plugin_kit.csv_escape(val)
}
