///|
/// Pure scheduling, pricing, and deposit invariant engine for Item Rental.
///
/// Key invariants enforced here (tested directly in backend_test.mbt):
/// 1. Half-open intervals [effective_start, effective_end) with pre/post buffers:
///    e.g., A rents until 12:00 with buffer_after = 30m -> effective_end = 12:30.
///    B starting at 12:29 overlaps (12:29 < 12:30) and is rejected with earliest = 12:30.
///    B starting at 12:30 does NOT overlap (12:30 < 12:30 is false) and succeeds.
/// 2. Quantity pool peak concurrency via boundary sweep-line (-qty before +qty at equal timestamp).
/// 3. Rental pricing calculator with internal_free, hourly, rolling_24h, local_day, tiers, and grace.
/// 4. Deposit balance = collect - refund - approved_deduction >= 0 (never negative, never counted as rent).

///|
pub(all) struct TimeInterval {
  start_ms : Int64
  end_ms : Int64
  qty : Int32
}

///|
pub fn effective_window(
  start_ms : Int64,
  end_ms : Int64,
  buffer_before_min : Int32,
  buffer_after_min : Int32,
) -> (Int64, Int64) {
  let before_ms = buffer_before_min.to_int64() * 60_000L
  let after_ms = buffer_after_min.to_int64() * 60_000L
  (start_ms - before_ms, end_ms + after_ms)
}

///|
/// Half-open overlap check: [s1, e1) intersects [s2, e2) iff s1 < e2 && s2 < e1.
pub fn intervals_overlap(
  s1 : Int64,
  e1 : Int64,
  s2 : Int64,
  e2 : Int64,
) -> Bool {
  s1 < e2 && s2 < e1
}

///|
/// Given existing effective intervals for a serialized unit and a candidate
/// effective window [cand_start, cand_end), returns None if free or Some(earliest_free_start_ms).
pub fn serialized_conflict_earliest_start(
  existing : Array[TimeInterval],
  cand_start_ms : Int64,
  cand_end_ms : Int64,
  cand_buffer_before_min : Int32,
) -> Int64? {
  let mut max_conflict_end : Int64 = -1L
  for iv in existing {
    if intervals_overlap(iv.start_ms, iv.end_ms, cand_start_ms, cand_end_ms) {
      if iv.end_ms > max_conflict_end {
        max_conflict_end = iv.end_ms
      }
    }
  }
  if max_conflict_end < 0L {
    None
  } else {
    Some(max_conflict_end + cand_buffer_before_min.to_int64() * 60_000L)
  }
}

///|
priv struct SweepEvent {
  ts : Int64
  delta : Int32
}

///|
/// Computes the peak concurrent quantity occupied across [query_start, query_end)
/// using boundary sweep-line. At identical timestamps, departures (-qty) are
/// processed before arrivals (+qty) to enforce half-open [start, end) semantics.
pub fn quantity_peak_in_window(
  existing : Array[TimeInterval],
  query_start_ms : Int64,
  query_end_ms : Int64,
) -> Int32 {
  if query_end_ms <= query_start_ms {
    return 0
  }
  let events : Array[SweepEvent] = []
  for iv in existing {
    if iv.qty <= 0 || !intervals_overlap(iv.start_ms, iv.end_ms, query_start_ms, query_end_ms) {
      continue
    }
    let clipped_start = if iv.start_ms < query_start_ms {
      query_start_ms
    } else {
      iv.start_ms
    }
    let clipped_end = if iv.end_ms > query_end_ms {
      query_end_ms
    } else {
      iv.end_ms
    }
    if clipped_end > clipped_start {
      events.push({ ts: clipped_start, delta: iv.qty })
      events.push({ ts: clipped_end, delta: -iv.qty })
    }
  }
  events.sort_by(fn(a, b) {
    if a.ts < b.ts {
      -1
    } else if a.ts > b.ts {
      1
    } else if a.delta < b.delta {
      -1
    } else if a.delta > b.delta {
      1
    } else {
      0
    }
  })
  let mut cur : Int32 = 0
  let mut peak : Int32 = 0
  let n = events.length()
  let mut i = 0
  while i < n {
    let ts = events[i].ts
    while i < n && events[i].ts == ts {
      cur = cur + events[i].delta
      i = i + 1
    }
    if cur > peak {
      peak = cur
    }
  }
  peak
}

///|
pub struct PriceQuote {
  rental_type : String
  billing_mode : String
  currency : String
  billable_units : Int32
  unit_label : String
  unit_rate_cents : Int64
  fee_cents : Int64
  deposit_cents : Int64
  grace_minutes : Int32
  tier_applied : String
}

///|
pub fn PriceQuote::to_json(self : PriceQuote) -> Json {
  let m : Map[String, Json] = Map([])
  m["rentalType"] = Json::string(self.rental_type)
  m["billingMode"] = Json::string(self.billing_mode)
  m["currency"] = Json::string(self.currency)
  m["billableUnits"] = Json::number(self.billable_units.to_double())
  m["unitLabel"] = Json::string(self.unit_label)
  m["unitRateCents"] = Json::number(self.unit_rate_cents.to_double())
  m["feeCents"] = Json::number(self.fee_cents.to_double())
  m["depositCents"] = Json::number(self.deposit_cents.to_double())
  m["graceMinutes"] = Json::number(self.grace_minutes.to_double())
  m["tierApplied"] = Json::string(self.tier_applied)
  Json::object(m)
}

///|
/// Calculate rental fee and required deposit from a frozen RateVersion.
/// Internal rentals default to free and can waive deposit when `free_deposit_exempt` is true.
pub fn calculate_rental_price(
  rate : RateVersion,
  booking_type : String,
  start_ms : Int64,
  end_ms : Int64,
  qty : Int32,
  tz_offset_minutes~ : Int32 = 480,
) -> PriceQuote {
  let safe_qty = if qty < 1 { 1 } else { qty }
  let duration_ms = if end_ms > start_ms { end_ms - start_ms } else { 0L }
  let grace_ms = rate.grace_minutes.to_int64() * 60_000L

  if booking_type == "internal" && rate.rental_type == "internal_free" {
    return {
      rental_type: "internal_free",
      billing_mode: rate.billing_mode,
      currency: rate.currency,
      billable_units: 0,
      unit_label: "free",
      unit_rate_cents: 0L,
      fee_cents: 0L,
      deposit_cents: if rate.free_deposit_exempt {
        0L
      } else {
        rate.deposit_cents * safe_qty.to_int64()
      },
      grace_minutes: rate.grace_minutes,
      tier_applied: "internal_free",
    }
  }

  let deposit_total = if booking_type == "internal" && rate.free_deposit_exempt {
    0L
  } else {
    rate.deposit_cents * safe_qty.to_int64()
  }

  if rate.billing_mode == "hourly" {
    let hour_ms = 3_600_000L
    let effective_dur = if duration_ms > grace_ms {
      duration_ms - grace_ms
    } else {
      1L
    }
    let hours = ((effective_dur + hour_ms - 1L) / hour_ms).to_int()
    let billable = if hours < 1 { 1 } else { hours }
    let fee = rate.hourly_rate_cents * billable.to_int64() * safe_qty.to_int64()
    return {
      rental_type: rate.rental_type,
      billing_mode: "hourly",
      currency: rate.currency,
      billable_units: billable,
      unit_label: "hour",
      unit_rate_cents: rate.hourly_rate_cents,
      fee_cents: fee,
      deposit_cents: deposit_total,
      grace_minutes: rate.grace_minutes,
      tier_applied: "standard_hourly",
    }
  }

  let billable_days : Int32 = if rate.billing_mode == "local_day" {
    let offset_ms = tz_offset_minutes.to_int64() * 60_000L
    let day_ms = 86_400_000L
    let start_day = (start_ms + offset_ms) / day_ms
    let adj_end = if end_ms > start_ms + grace_ms {
      end_ms - grace_ms - 1L
    } else {
      start_ms
    }
    let end_day = (adj_end + offset_ms) / day_ms
    let d = (end_day - start_day + 1L).to_int()
    if d < 1 { 1 } else { d }
  } else {
    // rolling_24h
    let day_ms = 86_400_000L
    let effective_dur = if duration_ms > grace_ms {
      duration_ms - grace_ms
    } else {
      1L
    }
    let d = ((effective_dur + day_ms - 1L) / day_ms).to_int()
    if d < 1 { 1 } else { d }
  }

  let (applied_rate, tier_name) = if billable_days >= 7 &&
    rate.tier_7day_rate_cents > 0L {
    (rate.tier_7day_rate_cents, "tier_7day")
  } else if billable_days >= 3 && rate.tier_3day_rate_cents > 0L {
    (rate.tier_3day_rate_cents, "tier_3day")
  } else {
    (rate.daily_rate_cents, "standard_daily")
  }

  let fee = applied_rate * billable_days.to_int64() * safe_qty.to_int64()
  {
    rental_type: rate.rental_type,
    billing_mode: rate.billing_mode,
    currency: rate.currency,
    billable_units: billable_days,
    unit_label: "day",
    unit_rate_cents: applied_rate,
    fee_cents: fee,
    deposit_cents: deposit_total,
    grace_minutes: rate.grace_minutes,
    tier_applied: tier_name,
  }
}

///|
/// Deposit balance invariant:
/// balance = collected - refunded - approved_deducted.
/// Must NEVER become negative; deposits are NEVER counted as rental revenue.
pub struct DepositLedgerSummary {
  collected_cents : Int64
  refunded_cents : Int64
  deducted_cents : Int64
  pending_deduction_cents : Int64
  extra_receivable_cents : Int64
  balance_cents : Int64
}

///|
pub fn compute_deposit_summary(
  entries : Array[DepositEntry],
) -> DepositLedgerSummary {
  let mut collected = 0L
  let mut refunded = 0L
  let mut deducted = 0L
  let mut pending_deduction = 0L
  let mut extra_rec = 0L
  for e in entries {
    if e.status == "rejected" {
      continue
    }
    match e.entry_type {
      "collect" => if e.status == "posted" { collected = collected + e.amount_cents }
      "refund" => if e.status == "posted" { refunded = refunded + e.amount_cents }
      "deduction" =>
        if e.status == "posted" {
          deducted = deducted + e.amount_cents
        } else if e.status == "pending_approval" {
          pending_deduction = pending_deduction + e.amount_cents
        }
      "extra_receivable" =>
        if e.status == "posted" {
          extra_rec = extra_rec + e.amount_cents
        }
      _ => ()
    }
  }
  let balance = collected - refunded - deducted
  {
    collected_cents: collected,
    refunded_cents: refunded,
    deducted_cents: deducted,
    pending_deduction_cents: pending_deduction,
    extra_receivable_cents: extra_rec,
    balance_cents: balance,
  }
}

///|
/// Validate whether a new deposit outflow (refund or deduction) is permitted.
pub fn validate_deposit_outflow(
  current_balance_cents : Int64,
  outflow_cents : Int64,
) -> Result[Int64, String] {
  if outflow_cents <= 0L {
    return Err("金额必须大于 0")
  }
  let next_balance = current_balance_cents - outflow_cents
  if next_balance < 0L {
    return Err(
      "押金余额不足：当前可用余额 \{current_balance_cents} 分，申请支出 \{outflow_cents} 分，余额不得为负",
    )
  }
  Ok(next_balance)
}
