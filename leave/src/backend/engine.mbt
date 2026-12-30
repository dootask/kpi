///|
/// Core business logic engine for Leave Balance:
/// - Policy priority resolution (user > department > global)
/// - Tenure tier entitlement & hire/resign proration
/// - Pre-activation policy impact simulation (never recalculating closed periods)
/// - FEFO bucket sorting & allocation planning
/// - Year-end close preview computation

///|
pub fn resolve_effective_policy(
  policies : Array[PolicyRecord],
  leave_type_code : String,
  userid : Int32,
  department_id : Int32,
  as_of : String,
) -> PolicyRecord? {
  let uid_str = userid.to_string()
  let dept_str = department_id.to_string()
  let mut best : PolicyRecord? = None
  let mut best_rank : Int32 = -1

  for p in policies {
    if p.leave_type_code != leave_type_code || p.status != "active" {
      continue
    }
    if p.effective_from != "" && as_of != "" && as_of < p.effective_from {
      continue
    }
    if p.effective_to != "" && as_of != "" && as_of > p.effective_to {
      continue
    }
    let rank : Int32 = if p.scope_type == "user" && p.scope_target == uid_str {
      3000 + p.version
    } else if p.scope_type == "department" &&
      department_id > 0 &&
      p.scope_target == dept_str {
      2000 + p.version
    } else if p.scope_type == "global" {
      1000 + p.version
    } else {
      -1
    }
    if rank > best_rank {
      best_rank = rank
      best = Some(p)
    }
  }
  best
}

///|
/// Calculate annual entitlement in minutes based on tenure tiers, proration,
/// cycle type (calendar_year / anniversary), and probation lock.
pub fn compute_policy_entitlement_minutes(
  policy : PolicyRecord,
  leave_type : LeaveType,
  emp : EmployeeProfile,
  period_year : Int32,
  as_of : String,
) -> (Int32, String) {
  let unit = if leave_type.unit_minutes > 0 {
    leave_type.unit_minutes
  } else {
    480
  }
  if emp.status == "resigned" &&
    emp.resign_date != "" &&
    emp.resign_date < "\{period_year}-01-01" {
    return (0, "已离职不计入当期")
  }
  if policy.probation_locked &&
    emp.probation_end_date != "" &&
    as_of < emp.probation_end_date {
    return (0, "试用期内暂锁（转正日 \{emp.probation_end_date}）")
  }

  let (tenure_years, _) = calc_tenure_years(
    emp.hire_date,
    as_of,
    resign_date=emp.resign_date,
  )

  // Find matching tenure tier
  let mut base_days : Double = 0.0
  let mut matched = false
  for tier in policy.tenure_tiers {
    if tenure_years >= tier.min_years && tenure_years < tier.max_years {
      base_days = tier.days
      matched = true
      break
    }
  }
  if !matched && !policy.tenure_tiers.is_empty() {
    base_days = policy.tenure_tiers[policy.tenure_tiers.length() - 1].days
  }

  let year_start = "\{period_year}-01-01"
  let year_end = "\{period_year}-12-31"
  let total_year_days = (days_between_ymd(year_start, year_end) + 1).to_double()

  let mut eff_start = year_start
  let mut eff_end = year_end
  let mut note = "司龄 \{tenure_years} 年，基准 \{base_days} 天"

  if policy.prorate_hire && emp.hire_date > year_start && emp.hire_date <= year_end {
    eff_start = emp.hire_date
    note = note + "，入职按日折算"
  }
  if policy.prorate_resign &&
    emp.resign_date != "" &&
    emp.resign_date >= year_start &&
    emp.resign_date < year_end {
    eff_end = emp.resign_date
    note = note + "，离职按日折算"
  }

  let active_days = if eff_end < eff_start {
    0.0
  } else {
    (days_between_ymd(eff_start, eff_end) + 1).to_double()
  }
  let mut factor = if total_year_days > 0.0 {
    active_days / total_year_days
  } else {
    1.0
  }

  if policy.accrual_mode == "monthly" {
    let as_of_year = match parse_ymd(as_of) {
      Some((y, _, _)) => y
      None => period_year
    }
    let as_of_month = match parse_ymd(as_of) {
      Some((_, m, _)) => m
      None => 12
    }
    let accrued_months = if as_of_year > period_year {
      12.0
    } else if as_of_year < period_year {
      0.0
    } else {
      as_of_month.to_double()
    }
    factor = factor * (accrued_months / 12.0)
    note = note + "，逐月累计(\{accrued_months.to_int()}/12)"
  }

  let raw_minutes = (base_days * factor * unit.to_double()).to_int()
  let min_unit = if leave_type.min_unit_minutes > 0 {
    leave_type.min_unit_minutes
  } else {
    60
  }
  // Round down to nearest min_unit_minutes to avoid unapproved over-grant
  let rounded = (raw_minutes / min_unit) * min_unit
  (if rounded > 0 { rounded } else { 0 }, note)
}

///|
/// Round requested leave minutes up to the leave type's minimum unit.
pub fn round_up_to_min_unit(minutes : Int32, min_unit : Int32) -> Int32 {
  if minutes <= 0 {
    return 0
  }
  let u = if min_unit > 0 { min_unit } else { 1 }
  let rem = minutes % u
  if rem == 0 {
    minutes
  } else {
    minutes + (u - rem)
  }
}

///|
/// Sort buckets in strict FEFO order:
/// 1) Non-empty expiry_date before empty (no-expiry)
/// 2) Earlier expiry_date first
/// 3) Earlier effective_date first
/// 4) Earlier created_at / id first
pub fn sort_buckets_fefo(buckets : Array[GrantBucket]) -> Array[GrantBucket] {
  let copy = buckets.copy()
  copy.sort_by((a, b) => {
    let a_has = a.expiry_date != ""
    let b_has = b.expiry_date != ""
    if a_has && !b_has {
      return -1
    }
    if !a_has && b_has {
      return 1
    }
    if a_has && b_has && a.expiry_date != b.expiry_date {
      return a.expiry_date.compare(b.expiry_date)
    }
    if a.effective_date != b.effective_date {
      return a.effective_date.compare(b.effective_date)
    }
    if a.created_at != b.created_at {
      return a.created_at.compare(b.created_at)
    }
    a.id.compare(b.id)
  })
  copy
}

///|
/// Plan FEFO allocation across available buckets for `needed_minutes`.
/// Returns `(allocations: Array[(grant_id, expiry_date, minutes)], shortfall_minutes)`.
/// Checks that each bucket is active and valid on `leave_ref_date` (entitlement period check).
pub fn plan_fefo_allocation(
  buckets : Array[GrantBucket],
  needed_minutes : Int32,
  as_of : String,
  leave_start_date~ : String = "",
) -> (Array[(String, String, Int32)], Int32) {
  let ordered = sort_buckets_fefo(buckets)
  let plan : Array[(String, String, Int32)] = []
  let mut remaining = needed_minutes
  let check_date = if leave_start_date != "" { leave_start_date } else { as_of }

  for b in ordered {
    if remaining <= 0 {
      break
    }
    // Check entitlement period validity against both as_of and leave date
    let avail_now = b.available_minutes(as_of)
    let avail_leave = b.available_minutes(check_date)
    let avail = if avail_now < avail_leave { avail_now } else { avail_leave }
    if avail <= 0 {
      continue
    }
    let take = if avail >= remaining { remaining } else { avail }
    plan.push((b.id, b.expiry_date, take))
    remaining -= take
  }
  (plan, remaining)
}

///|
pub(all) struct PolicyImpactItem {
  userid : Int32
  employee_name : String
  department_name : String
  current_policy_id : String
  current_minutes : Int32
  proposed_minutes : Int32
  delta_minutes : Int32
  closed_period_protected : Bool
  note : String
}

///|
pub fn PolicyImpactItem::to_json(self : PolicyImpactItem) -> Json {
  let o : Map[String, Json] = Map([])
  o["userid"] = Json::number(self.userid.to_double())
  o["employee_name"] = Json::string(self.employee_name)
  o["department_name"] = Json::string(self.department_name)
  o["current_policy_id"] = Json::string(self.current_policy_id)
  o["current_minutes"] = Json::number(self.current_minutes.to_double())
  o["proposed_minutes"] = Json::number(self.proposed_minutes.to_double())
  o["delta_minutes"] = Json::number(self.delta_minutes.to_double())
  o["closed_period_protected"] = Json::boolean(self.closed_period_protected)
  o["note"] = Json::string(self.note)
  Json::object(o)
}

///|
pub(all) struct YearCloseUserItem {
  userid : Int32
  employee_name : String
  department_name : String
  leave_type_code : String
  remaining_minutes : Int32
  carryover_cap_minutes : Int32
  carryover_minutes : Int32
  expire_minutes : Int32
  next_expiry_date : String
}

///|
pub fn YearCloseUserItem::to_json(self : YearCloseUserItem) -> Json {
  let o : Map[String, Json] = Map([])
  o["userid"] = Json::number(self.userid.to_double())
  o["employee_name"] = Json::string(self.employee_name)
  o["department_name"] = Json::string(self.department_name)
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["remaining_minutes"] = Json::number(self.remaining_minutes.to_double())
  o["carryover_cap_minutes"] = Json::number(
    self.carryover_cap_minutes.to_double(),
  )
  o["carryover_minutes"] = Json::number(self.carryover_minutes.to_double())
  o["expire_minutes"] = Json::number(self.expire_minutes.to_double())
  o["next_expiry_date"] = Json::string(self.next_expiry_date)
  Json::object(o)
}
