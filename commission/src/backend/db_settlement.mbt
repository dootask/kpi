///|
/// Calculation orchestration, plan simulation, statements lifecycle, appeals, payroll CSV export, analytics, and seed data.

///|
fn prev_period_str(period : String) -> String {
  let parts : Array[String] = period.split("-").map(v => v.to_owned()).collect()
  if parts.length() != 2 {
    return ""
  }
  let y = @string.parse_int(parts[0]) catch { _ => return "" }
  let m = @string.parse_int(parts[1]) catch { _ => return "" }
  if m > 1 {
    let mm = if m - 1 < 10 { "0\{m - 1}" } else { "\{m - 1}" }
    "\{y}-\{mm}"
  } else {
    "\{y - 1}-12"
  }
}

///|
/// Match the best active plan for a sales line + user at a given date.
fn match_plan_for_line(
  plans : Array[CommissionPlan],
  line : SalesLine,
  user_id : Int32,
  date_str : String,
) -> (CommissionPlan, Bool)? {
  let mut best : (CommissionPlan, Bool, Int)? = None
  for p in plans {
    if p.status != "active" {
      continue
    }
    if p.effective_from != "" && date_str != "" && date_str < p.effective_from {
      continue
    }
    if p.effective_to != "" && date_str != "" && date_str > p.effective_to {
      continue
    }
    let mut is_probation = false
    let mut score = 0
    // Explicit assignment check first
    let mut asg_matched = false
    for a in p.assignments {
      if a.target_type == "user" && a.target_id == user_id.to_string() {
        asg_matched = true
        score = 40
        is_probation = a.is_probation
        break
      } else if a.target_type == "category" &&
        a.target_id.to_lower() == line.product_category.to_lower() {
        asg_matched = true
        if score < 30 {
          score = 30
        }
      } else if a.target_type == "department" &&
        a.target_id == line.department {
        asg_matched = true
        if score < 20 {
          score = 20
        }
      }
    }
    if !asg_matched {
      if p.scope_type == "user" && p.scope_value == user_id.to_string() {
        score = 35
      } else if p.scope_type == "category" &&
        p.scope_value.to_lower() == line.product_category.to_lower() {
        score = 25
      } else if p.scope_type == "department" && p.scope_value == line.department {
        score = 15
      } else if p.scope_type == "all" {
        score = 10
      } else {
        continue
      }
    }
    match best {
      None => best = Some((p, is_probation, score))
      Some((_, _, prev_score)) =>
        if score > prev_score {
          best = Some((p, is_probation, score))
        }
    }
  }
  match best {
    Some((p, prob, _)) => Some((p, prob))
    None => None
  }
}

///|
fn parse_plan_snapshot(
  raw : String,
) -> (String, Array[PlanTier], Int64, Bool, Bool, Int64, Bool)? {
  let j = @json.parse(raw) catch { _ => return None }
  match j {
    Object(m) => {
      let calc_mode = json_str(m, "calcMode", "progressive")
      let prob_bps = json_int64(m, "probationBps", BPS_SCALE)
      let deduct_tax = json_bool(m, "deductTax", false)
      let deduct_cost = json_bool(m, "deductCost", false)
      let min_margin_bps = json_int64(m, "minMarginBps", 0L)
      let is_prob = json_bool(m, "isProbation", false)
      let tiers = parse_tiers_from_json(m, "snap")
      Some((calc_mode, tiers, prob_bps, deduct_tax, deduct_cost, min_margin_bps, is_prob))
    }
    _ => None
  }
}

///|
fn build_plan_snapshot_json(plan : CommissionPlan, is_probation : Bool) -> String {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(plan.id)
  obj["code"] = Json::string(plan.code)
  obj["name"] = Json::string(plan.name)
  obj["version"] = Json::number(plan.version.to_double())
  obj["basis"] = Json::string(plan.basis)
  obj["calcMode"] = Json::string(plan.calc_mode)
  obj["splitMode"] = Json::string(plan.split_mode)
  obj["deductTax"] = Json::boolean(plan.deduct_tax)
  obj["deductCost"] = Json::boolean(plan.deduct_cost)
  obj["minMarginBps"] = Json::number(plan.min_margin_bps.to_double())
  obj["probationBps"] = Json::number(plan.probation_bps.to_double())
  obj["isProbation"] = Json::boolean(is_probation)
  obj["tiers"] = Json::array(plan.tiers.map(t => t.to_json()))
  Json::object(obj).stringify()
}

///|
fn Store::read_earning_row(stmt : @sqlite3.Statement) -> EarningEntry {
  {
    id: col_str(stmt, 0),
    period: col_str(stmt, 1),
    user_id: col_int(stmt, 2),
    user_name: col_str(stmt, 3),
    sales_line_id: col_str(stmt, 4),
    order_no: col_str(stmt, 5),
    customer_name: col_str(stmt, 6),
    product_category: col_str(stmt, 7),
    department: col_str(stmt, 8),
    receipt_id: col_str(stmt, 9),
    plan_id: col_str(stmt, 10),
    plan_code: col_str(stmt, 11),
    plan_name: col_str(stmt, 12),
    plan_version: col_int(stmt, 13),
    calc_mode: col_str(stmt, 14),
    entry_kind: col_str(stmt, 15),
    stage: col_str(stmt, 16),
    statement_id: col_str(stmt, 17),
    base_cents: col_i64(stmt, 18),
    cum_before_cents: col_i64(stmt, 19),
    cum_after_cents: col_i64(stmt, 20),
    split_bps: col_i64(stmt, 21),
    rate_bps: col_i64(stmt, 22),
    commission_cents: col_i64(stmt, 23),
    triggered_tier_label: col_str(stmt, 24),
    formula_text: col_str(stmt, 25),
    formula_json: col_str(stmt, 26),
    plan_snapshot_json: col_str(stmt, 27),
    is_locked: col_bool(stmt, 28),
    created_at: col_str(stmt, 29),
  }
}

///|
fn Store::insert_earning_entry(
  self : Store,
  e : EarningEntry,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO earning_entries(id, period, user_id, user_name, sales_line_id, order_no, customer_name, product_category, department, receipt_id, plan_id, plan_code, plan_name, plan_version, calc_mode, entry_kind, stage, statement_id, base_cents, cum_before_cents, cum_after_cents, split_bps, rate_bps, commission_cents, triggered_tier_label, formula_text, formula_json, plan_snapshot_json, is_locked, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,?28,?29,?30)",
  )
  bind_str(stmt, 1, e.id)
  bind_str(stmt, 2, e.period)
  bind_int(stmt, 3, e.user_id)
  bind_str(stmt, 4, e.user_name)
  bind_str(stmt, 5, e.sales_line_id)
  bind_str(stmt, 6, e.order_no)
  bind_str(stmt, 7, e.customer_name)
  bind_str(stmt, 8, e.product_category)
  bind_str(stmt, 9, e.department)
  bind_str(stmt, 10, e.receipt_id)
  bind_str(stmt, 11, e.plan_id)
  bind_str(stmt, 12, e.plan_code)
  bind_str(stmt, 13, e.plan_name)
  bind_int(stmt, 14, e.plan_version)
  bind_str(stmt, 15, e.calc_mode)
  bind_str(stmt, 16, e.entry_kind)
  bind_str(stmt, 17, e.stage)
  bind_str(stmt, 18, e.statement_id)
  bind_i64(stmt, 19, e.base_cents)
  bind_i64(stmt, 20, e.cum_before_cents)
  bind_i64(stmt, 21, e.cum_after_cents)
  bind_i64(stmt, 22, e.split_bps)
  bind_i64(stmt, 23, e.rate_bps)
  bind_i64(stmt, 24, e.commission_cents)
  bind_str(stmt, 25, e.triggered_tier_label)
  bind_str(stmt, 26, e.formula_text)
  bind_str(stmt, 27, e.formula_json)
  bind_str(stmt, 28, e.plan_snapshot_json)
  bind_bool(stmt, 29, e.is_locked)
  bind_str(stmt, 30, e.created_at)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_earning_entry(self : Store, id : String) -> EarningEntry? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, period, user_id, user_name, sales_line_id, order_no, customer_name, product_category, department, receipt_id, plan_id, plan_code, plan_name, plan_version, calc_mode, entry_kind, stage, statement_id, base_cents, cum_before_cents, cum_after_cents, split_bps, rate_bps, commission_cents, triggered_tier_label, formula_text, formula_json, plan_snapshot_json, is_locked, created_at FROM earning_entries WHERE id = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some(Store::read_earning_row(stmt))
}

///|
pub fn Store::list_earnings(
  self : Store,
  period~ : String = "",
  user_id~ : Int32? = None,
  stage~ : String = "",
  entry_kind~ : String = "",
) -> Array[EarningEntry] raise @plugin_kit.ApiFail {
  let out : Array[EarningEntry] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, period, user_id, user_name, sales_line_id, order_no, customer_name, product_category, department, receipt_id, plan_id, plan_code, plan_name, plan_version, calc_mode, entry_kind, stage, statement_id, base_cents, cum_before_cents, cum_after_cents, split_bps, rate_bps, commission_cents, triggered_tier_label, formula_text, formula_json, plan_snapshot_json, is_locked, created_at FROM earning_entries ORDER BY period DESC, user_id ASC, created_at ASC",
  )
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let e = Store::read_earning_row(stmt)
    if period != "" && period != "all" && e.period != period {
      continue
    }
    if user_id is Some(uid) && e.user_id != uid {
      continue
    }
    if stage != "" && stage != "all" && e.stage != stage {
      continue
    }
    if entry_kind != "" && entry_kind != "all" && e.entry_kind != entry_kind {
      continue
    }
    out.push(e)
  }
  out
}

///|
fn Store::read_statement_row(stmt : @sqlite3.Statement) -> SettlementStatement {
  {
    id: col_str(stmt, 0),
    statement_no: col_str(stmt, 1),
    period: col_str(stmt, 2),
    user_id: col_int(stmt, 3),
    user_name: col_str(stmt, 4),
    department: col_str(stmt, 5),
    status: col_str(stmt, 6),
    estimated_cents: col_i64(stmt, 7),
    gross_payable_cents: col_i64(stmt, 8),
    clawback_cents: col_i64(stmt, 9),
    carry_in_cents: col_i64(stmt, 10),
    adjustment_cents: col_i64(stmt, 11),
    disputed_held_cents: col_i64(stmt, 12),
    net_payable_cents: col_i64(stmt, 13),
    carry_out_cents: col_i64(stmt, 14),
    entry_count: col_int(stmt, 15),
    disputed_count: col_int(stmt, 16),
    confirmed_at: col_str(stmt, 17),
    approved_by: col_int(stmt, 18),
    approved_by_name: col_str(stmt, 19),
    approved_at: col_str(stmt, 20),
    locked_by: col_int(stmt, 21),
    locked_by_name: col_str(stmt, 22),
    locked_at: col_str(stmt, 23),
    exported_at: col_str(stmt, 24),
    payout_ref: col_str(stmt, 25),
    paid_by: col_int(stmt, 26),
    paid_by_name: col_str(stmt, 27),
    paid_at: col_str(stmt, 28),
    created_at: col_str(stmt, 29),
    updated_at: col_str(stmt, 30),
  }
}

///|
pub fn Store::get_statement(self : Store, id : String) -> SettlementStatement? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, statement_no, period, user_id, user_name, department, status, estimated_cents, gross_payable_cents, clawback_cents, carry_in_cents, adjustment_cents, disputed_held_cents, net_payable_cents, carry_out_cents, entry_count, disputed_count, confirmed_at, approved_by, approved_by_name, approved_at, locked_by, locked_by_name, locked_at, exported_at, payout_ref, paid_by, paid_by_name, paid_at, created_at, updated_at FROM statements WHERE id = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some(Store::read_statement_row(stmt))
}

///|
pub fn Store::get_statement_by_period_user(
  self : Store,
  period : String,
  user_id : Int32,
) -> SettlementStatement? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, statement_no, period, user_id, user_name, department, status, estimated_cents, gross_payable_cents, clawback_cents, carry_in_cents, adjustment_cents, disputed_held_cents, net_payable_cents, carry_out_cents, entry_count, disputed_count, confirmed_at, approved_by, approved_by_name, approved_at, locked_by, locked_by_name, locked_at, exported_at, payout_ref, paid_by, paid_by_name, paid_at, created_at, updated_at FROM statements WHERE period = ?1 AND user_id = ?2",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, period)
  bind_int(stmt, 2, user_id)
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some(Store::read_statement_row(stmt))
}

///|
pub fn Store::list_statements(
  self : Store,
  period~ : String = "",
  status~ : String = "",
  user_id~ : Int32? = None,
) -> Array[SettlementStatement] raise @plugin_kit.ApiFail {
  let out : Array[SettlementStatement] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, statement_no, period, user_id, user_name, department, status, estimated_cents, gross_payable_cents, clawback_cents, carry_in_cents, adjustment_cents, disputed_held_cents, net_payable_cents, carry_out_cents, entry_count, disputed_count, confirmed_at, approved_by, approved_by_name, approved_at, locked_by, locked_by_name, locked_at, exported_at, payout_ref, paid_by, paid_by_name, paid_at, created_at, updated_at FROM statements ORDER BY period DESC, user_id ASC",
  )
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let s = Store::read_statement_row(stmt)
    if period != "" && period != "all" && s.period != period {
      continue
    }
    if status != "" && status != "all" && s.status != status {
      continue
    }
    if user_id is Some(uid) && s.user_id != uid {
      continue
    }
    out.push(s)
  }
  out
}

///|
fn is_statement_locked_status(status : String) -> Bool {
  status == "locked" || status == "exported" || status == "paid"
}

///|
/// Recalculate all unlocked statements and earning entries for a period.
/// Locked statements and locked earning entries are strictly immutable!
pub fn Store::recalculate_period(
  self : Store,
  period : String,
  actor : AuthUser,
) -> Array[SettlementStatement] raise @plugin_kit.ApiFail {
  let plans = self.list_plans()
  let existing_stmts = self.list_statements(period=period)
  let locked_users : Map[Int32, Bool] = Map([])
  let stmt_id_by_user : Map[Int32, String] = Map([])
  let stmt_status_by_user : Map[Int32, String] = Map([])
  for s in existing_stmts {
    stmt_id_by_user[s.user_id] = s.id
    stmt_status_by_user[s.user_id] = s.status
    if is_statement_locked_status(s.status) {
      locked_users[s.user_id] = true
    }
  }

  // Delete unlocked non-adjustment entries for this period (never touch locked users or locked rows!)
  let del_stmt = prepare_stmt(
    self.conn,
    "DELETE FROM earning_entries WHERE period = ?1 AND is_locked = 0 AND entry_kind != 'adjustment'",
  )
  bind_str(del_stmt, 1, period)
  step_and_finalize(del_stmt)

  // Collect open appeals for this period to mark disputed lines/entries
  let open_appeals = self.list_appeals(period=period)
  let disputed_line_user : Map[String, Bool] = Map([])
  for ap in open_appeals {
    if ap.status == "open" || ap.status == "in_review" {
      if ap.sales_line_id != "" {
        disputed_line_user["\{ap.sales_line_id}:\{ap.user_id}"] = true
      }
    }
  }

  // Track users active in this period
  let user_names : Map[Int32, String] = Map([])
  let user_depts : Map[Int32, String] = Map([])
  let user_cum_base : Map[Int32, Int64] = Map([])
  let user_plan_map : Map[Int32, CommissionPlan] = Map([])
  let now = @plugin_kit.now_iso()

  // Load all sales lines ordered deterministically (deal_date ASC, id ASC)
  let all_lines = self.list_sales_lines()
  all_lines.sort_by(fn(a, b) {
    if a.deal_date < b.deal_date {
      -1
    } else if a.deal_date > b.deal_date {
      1
    } else if a.id < b.id {
      -1
    } else if a.id > b.id {
      1
    } else {
      0
    }
  })

  // Phase 1: Deal/Invoice/Receipt positive earnings
  for line in all_lines {
    if line.status != "normal" || line.splits.length() == 0 {
      continue
    }
    // Separate positive receipts in this period vs deal in this period
    let period_receipts : Array[ReceiptRecord] = []
    let mut collected_up_to_period : Int64 = 0L
    for rc in line.receipts {
      if rc.entry_type == "receipt" && rc.amount_cents > 0L {
        if rc.period <= period {
          collected_up_to_period = collected_up_to_period + rc.amount_cents
        }
        if rc.period == period {
          period_receipts.push(rc)
        }
      }
    }

    // Check first split's matched plan to detect deal_pool vs personal_cumulative
    let primary_uid = line.splits[0].user_id
    let primary_plan_opt = match_plan_for_line(
      plans,
      line,
      primary_uid,
      line.deal_date,
    )
    let is_deal_pool = match primary_plan_opt {
      Some((p, _)) => p.split_mode == "deal_pool"
      None => false
    }

    if is_deal_pool {
      // Deal Pool mode: compute single deal commission pool first, then split by bps using Largest Remainder
      let (plan, _) = primary_plan_opt.unwrap()
      let events : Array[(String, Int64, String)] = [] // (receipt_id, amount_cents, stage)
      if plan.basis == "deal" && line.period == period {
        events.push(("", line.gross_amount_cents, "payable"))
      } else if plan.basis == "invoice" && line.period == period && line.invoiced_amount_cents > 0L {
        events.push(("", line.invoiced_amount_cents, "payable"))
      } else if plan.basis == "receipt" {
        for rc in period_receipts {
          events.push((rc.id, rc.amount_cents, "payable"))
        }
        if line.period == period && line.gross_amount_cents > collected_up_to_period {
          events.push(("", line.gross_amount_cents - collected_up_to_period, "estimated"))
        }
      }
      for ev in events {
        let (rc_id, gross_part, stage) = ev
        let ratio_bps = if line.gross_amount_cents > 0L {
          (gross_part * BPS_SCALE + line.gross_amount_cents / 2L) / line.gross_amount_cents
        } else {
          BPS_SCALE
        }
        let part_cost = mul_bps(line.cost_cents, ratio_bps)
        let part_tax = mul_bps(line.tax_amount_cents, ratio_bps)
        let nb = compute_net_base(
          gross_part,
          line.tax_rate_bps,
          part_tax,
          part_cost,
          plan.deduct_tax,
          plan.deduct_cost,
          plan.min_margin_bps,
        )
        let pool_calc = compute_incremental_commission(
          0L,
          nb.base_cents,
          plan.calc_mode,
          plan.tiers,
          plan.fixed_bonus_cents,
          plan.probation_bps,
          false,
          nb.margin_passed,
          nb.margin_bps,
          plan.min_margin_bps,
          BPS_SCALE,
        )
        let base_allocs = allocate_by_bps(nb.base_cents, line.splits)
        let comm_allocs = allocate_by_bps(pool_calc.commission_cents, line.splits)
        for idx in 0..<comm_allocs.length() {
          let ca = comm_allocs[idx]
          let ba = base_allocs[idx]
          if locked_users.get(ca.user_id) is Some(true) {
            continue
          }
          user_names[ca.user_id] = ca.user_name
          if line.department != "" {
            user_depts[ca.user_id] = line.department
          }
          user_plan_map[ca.user_id] = plan
          let disp_key = "\{line.id}:\{ca.user_id}"
          let effective_stage = if stage == "payable" &&
            disputed_line_user.get(disp_key) is Some(true) {
            "frozen"
          } else {
            stage
          }
          let formula = "[单笔池先算再分] 订单池 \{format_cents_rmb(pool_calc.commission_cents)} × \{format_bps_pct(ca.bps)} (最大余数法) = \{format_cents_rmb(ca.allocated_cents)} | \{pool_calc.formula_text}"
          let snap = build_plan_snapshot_json(plan, false)
          self.insert_earning_entry({
            id: next_id("earn"),
            period,
            user_id: ca.user_id,
            user_name: ca.user_name,
            sales_line_id: line.id,
            order_no: line.order_no,
            customer_name: line.customer_name,
            product_category: line.product_category,
            department: line.department,
            receipt_id: rc_id,
            plan_id: plan.id,
            plan_code: plan.code,
            plan_name: plan.name,
            plan_version: plan.version,
            calc_mode: plan.calc_mode,
            entry_kind: "commission",
            stage: effective_stage,
            statement_id: "",
            base_cents: ba.allocated_cents,
            cum_before_cents: 0L,
            cum_after_cents: nb.base_cents,
            split_bps: ca.bps,
            rate_bps: pool_calc.effective_rate_bps,
            commission_cents: ca.allocated_cents,
            triggered_tier_label: pool_calc.triggered_tier_label,
            formula_text: formula,
            formula_json: pool_calc.formula_json,
            plan_snapshot_json: snap,
            is_locked: false,
            created_at: now,
          })
        }
      }
    } else {
      // Personal Cumulative mode: allocate base across splits first (Largest Remainder), then apply each person's cumulative tier function
      let events : Array[(String, Int64, String, String)] = [] // (receipt_id, amount, stage, basis_hint)
      // Collect receipt events in this period
      for rc in period_receipts {
        events.push((rc.id, rc.amount_cents, "payable", "receipt"))
      }
      if line.period == period {
        events.push(("", line.gross_amount_cents, "deal_check", "deal"))
      }

      for ev in events {
        let (rc_id, gross_part, stage_hint, ev_kind) = ev
        let allocs = allocate_by_bps(gross_part, line.splits)
        for al in allocs {
          if locked_users.get(al.user_id) is Some(true) {
            continue
          }
          let matched = match_plan_for_line(plans, line, al.user_id, line.deal_date)
          let (plan, is_probation) = match matched {
            Some(pair) => pair
            None => continue
          }
          // Determine whether this event applies to this user's plan basis
          let mut actual_gross = al.allocated_cents
          let mut actual_stage = "payable"
          if plan.basis == "receipt" {
            if ev_kind == "deal" {
              // Estimated stage for uncollected remainder of this period's deal
              let uncollected = line.gross_amount_cents - collected_up_to_period
              if uncollected <= 0L {
                continue
              }
              let uncoll_allocs = allocate_by_bps(uncollected, line.splits)
              let mut my_uncoll = 0L
              for ua in uncoll_allocs {
                if ua.user_id == al.user_id {
                  my_uncoll = ua.allocated_cents
                  break
                }
              }
              if my_uncoll <= 0L {
                continue
              }
              actual_gross = my_uncoll
              actual_stage = "estimated"
            } else {
              actual_stage = stage_hint
            }
          } else if plan.basis == "invoice" {
            if ev_kind != "deal" {
              continue
            }
            if line.invoiced_amount_cents <= 0L {
              actual_stage = "estimated"
            } else {
              let inv_allocs = allocate_by_bps(line.invoiced_amount_cents, line.splits)
              for ia in inv_allocs {
                if ia.user_id == al.user_id {
                  actual_gross = ia.allocated_cents
                  break
                }
              }
              actual_stage = "payable"
            }
          } else {
            // basis == "deal"
            if ev_kind != "deal" {
              continue
            }
            actual_stage = "payable"
          }

          let ratio_bps = if line.gross_amount_cents > 0L {
            (actual_gross * BPS_SCALE + line.gross_amount_cents / 2L) / line.gross_amount_cents
          } else {
            BPS_SCALE
          }
          let part_cost = mul_bps(line.cost_cents, ratio_bps)
          let part_tax = mul_bps(line.tax_amount_cents, ratio_bps)
          let nb = compute_net_base(
            actual_gross,
            line.tax_rate_bps,
            part_tax,
            part_cost,
            plan.deduct_tax,
            plan.deduct_cost,
            plan.min_margin_bps,
          )
          let cum_before = user_cum_base.get(al.user_id).unwrap_or(0L)
          let calc = compute_incremental_commission(
            cum_before,
            nb.base_cents,
            plan.calc_mode,
            plan.tiers,
            if actual_stage == "payable" { plan.fixed_bonus_cents } else { 0L },
            plan.probation_bps,
            is_probation,
            nb.margin_passed,
            nb.margin_bps,
            plan.min_margin_bps,
            al.bps,
          )
          if actual_stage == "payable" {
            user_cum_base[al.user_id] = calc.cum_after_cents
          }
          user_names[al.user_id] = al.user_name
          if line.department != "" {
            user_depts[al.user_id] = line.department
          }
          user_plan_map[al.user_id] = plan

          let disp_key = "\{line.id}:\{al.user_id}"
          let final_stage = if actual_stage == "payable" &&
            disputed_line_user.get(disp_key) is Some(true) {
            "frozen"
          } else {
            actual_stage
          }
          let snap = build_plan_snapshot_json(plan, is_probation)
          self.insert_earning_entry({
            id: next_id("earn"),
            period,
            user_id: al.user_id,
            user_name: al.user_name,
            sales_line_id: line.id,
            order_no: line.order_no,
            customer_name: line.customer_name,
            product_category: line.product_category,
            department: line.department,
            receipt_id: rc_id,
            plan_id: plan.id,
            plan_code: plan.code,
            plan_name: plan.name,
            plan_version: plan.version,
            calc_mode: plan.calc_mode,
            entry_kind: "commission",
            stage: final_stage,
            statement_id: "",
            base_cents: nb.base_cents,
            cum_before_cents: calc.cum_before_cents,
            cum_after_cents: calc.cum_after_cents,
            split_bps: al.bps,
            rate_bps: calc.effective_rate_bps,
            commission_cents: calc.commission_cents,
            triggered_tier_label: calc.triggered_tier_label,
            formula_text: calc.formula_text,
            formula_json: calc.formula_json,
            plan_snapshot_json: snap,
            is_locked: false,
            created_at: now,
          })
        }
      }
    }
  }

  // Phase 2: Refunds in this period -> Cross-period or same-period clawback using original order's frozen plan snapshot!
  let refund_stmt = prepare_stmt(
    self.conn,
    "SELECT id, source_no, sales_line_id, order_no, entry_type, amount_cents, fee_cents, occurred_date, period, remark, created_by, created_at FROM receipts WHERE period = ?1 AND (entry_type = 'refund' OR amount_cents < 0) ORDER BY occurred_date ASC, created_at ASC",
  )
  let period_refunds : Array[ReceiptRecord] = []
  bind_str(refund_stmt, 1, period)
  while (refund_stmt.step() catch { _ => false }) {
    period_refunds.push({
      id: col_str(refund_stmt, 0),
      source_no: col_str(refund_stmt, 1),
      sales_line_id: col_str(refund_stmt, 2),
      order_no: col_str(refund_stmt, 3),
      entry_type: col_str(refund_stmt, 4),
      amount_cents: col_i64(refund_stmt, 5),
      fee_cents: col_i64(refund_stmt, 6),
      occurred_date: col_str(refund_stmt, 7),
      period: col_str(refund_stmt, 8),
      remark: col_str(refund_stmt, 9),
      created_by: col_int(refund_stmt, 10),
      created_at: col_str(refund_stmt, 11),
    })
  }
  refund_stmt.finalize() catch { _ => () }

  // Track cumulative refunded gross per (sales_line_id, user_id) across refunds
  let line_user_refunded_running : Map[String, Int64] = Map([])
  for rf in period_refunds {
    let line = match self.get_sales_line(rf.sales_line_id) {
      Some(l) => l
      None => continue
    }
    if line.splits.length() == 0 {
      continue
    }
    let rf_abs = abs_i64(rf.amount_cents)
    let rf_allocs = allocate_by_bps(rf_abs, line.splits)
    for al in rf_allocs {
      if locked_users.get(al.user_id) is Some(true) {
        continue
      }
      // Find original positive commission entries for (line.id, al.user_id)
      let orig_entries = self.list_earnings_for_line_user(line.id, al.user_id)
      let mut orig_period = line.period
      let mut orig_cum_before : Int64 = 0L
      let mut orig_base : Int64 = 0L
      let mut orig_earned : Int64 = 0L
      let mut already_clawed : Int64 = 0L
      let mut orig_snap = ""
      let mut orig_plan_id = ""
      let mut orig_plan_code = ""
      let mut orig_plan_name = ""
      let mut orig_plan_ver = 1
      let mut orig_calc_mode = "progressive"
      let mut found_orig = false

      for oe in orig_entries {
        if oe.entry_kind == "commission" && oe.stage != "estimated" {
          if !found_orig {
            orig_period = oe.period
            orig_cum_before = oe.cum_before_cents
            orig_snap = oe.plan_snapshot_json
            orig_plan_id = oe.plan_id
            orig_plan_code = oe.plan_code
            orig_plan_name = oe.plan_name
            orig_plan_ver = oe.plan_version
            orig_calc_mode = oe.calc_mode
            found_orig = true
          }
          orig_base = orig_base + oe.base_cents
          orig_earned = orig_earned + oe.commission_cents
        } else if oe.entry_kind == "clawback" {
          already_clawed = already_clawed + oe.commission_cents
        }
      }
      if !found_orig {
        continue
      }
      let key = "\{line.id}:\{al.user_id}"
      // Include prior period refunds on this order as well
      let prev_refund_base = match line_user_refunded_running.get(key) {
        Some(v) => v
        None => self.prior_refunded_base_for_line_user(line.id, al.user_id, period)
      }
      let (snap_mode, snap_tiers, snap_prob_bps, snap_dtax, snap_dcost, snap_margin, snap_is_prob) = match
        parse_plan_snapshot(orig_snap) {
        Some(t) => t
        None => {
          // Fallback to current plan if snapshot absent
          match self.get_plan(orig_plan_id) {
            Some(p) =>
              (p.calc_mode, p.tiers, p.probation_bps, p.deduct_tax, p.deduct_cost, p.min_margin_bps, false)
            None => continue
          }
        }
      }
      let rf_ratio_bps = if line.gross_amount_cents > 0L {
        (al.allocated_cents * BPS_SCALE + line.gross_amount_cents / 2L) / line.gross_amount_cents
      } else {
        BPS_SCALE
      }
      let rf_cost = mul_bps(line.cost_cents, rf_ratio_bps)
      let rf_tax = mul_bps(line.tax_amount_cents, rf_ratio_bps)
      let rf_nb = compute_net_base(
        al.allocated_cents,
        line.tax_rate_bps,
        rf_tax,
        rf_cost,
        snap_dtax,
        snap_dcost,
        snap_margin,
      )
      let cum_rf_base = prev_refund_base + rf_nb.base_cents
      line_user_refunded_running[key] = cum_rf_base

      let cb = compute_cross_period_clawback(
        orig_period,
        orig_cum_before,
        orig_base,
        orig_earned,
        already_clawed,
        cum_rf_base,
        snap_mode,
        snap_tiers,
        snap_prob_bps,
        snap_is_prob,
      )

      user_names[al.user_id] = al.user_name
      if line.department != "" {
        user_depts[al.user_id] = line.department
      }
      self.insert_earning_entry({
        id: next_id("earn"),
        period,
        user_id: al.user_id,
        user_name: al.user_name,
        sales_line_id: line.id,
        order_no: line.order_no,
        customer_name: line.customer_name,
        product_category: line.product_category,
        department: line.department,
        receipt_id: rf.id,
        plan_id: orig_plan_id,
        plan_code: orig_plan_code,
        plan_name: orig_plan_name,
        plan_version: orig_plan_ver,
        calc_mode: orig_calc_mode,
        entry_kind: "clawback",
        stage: "payable",
        statement_id: "",
        base_cents: -rf_nb.base_cents,
        cum_before_cents: orig_cum_before,
        cum_after_cents: orig_cum_before + (if orig_base > cum_rf_base { orig_base - cum_rf_base } else { 0L }),
        split_bps: al.bps,
        rate_bps: 0L,
        commission_cents: cb.clawback_cents,
        triggered_tier_label: "跨期原规则追回(\{orig_period})",
        formula_text: cb.formula_text,
        formula_json: cb.formula_json,
        plan_snapshot_json: orig_snap,
        is_locked: false,
        created_at: now,
      })
    }
  }

  // Also include users who have manual adjustment entries or existing unlocked statements in this period
  let period_entries = self.list_earnings(period=period)
  for e in period_entries {
    if locked_users.get(e.user_id) is Some(true) {
      continue
    }
    if !user_names.contains(e.user_id) {
      user_names[e.user_id] = e.user_name
    }
    if !user_depts.contains(e.user_id) && e.department != "" {
      user_depts[e.user_id] = e.department
    }
  }

  // Phase 3: Aggregate unlocked statements per user (apply cap/floor + negative carry-forward)
  let prev_period = prev_period_str(period)
  for uid, uname in user_names {
    if locked_users.get(uid) is Some(true) {
      continue
    }
    let u_entries = self.list_earnings(period=period, user_id=Some(uid))
    let mut est_cents : Int64 = 0L
    let mut gross_pay : Int64 = 0L
    let mut clawback : Int64 = 0L
    let mut adj : Int64 = 0L
    let mut disputed_held : Int64 = 0L
    let mut disputed_cnt = 0
    for e in u_entries {
      if e.stage == "estimated" {
        est_cents = est_cents + e.commission_cents
      } else if e.stage == "frozen" && !e.is_locked {
        disputed_held = disputed_held + e.commission_cents
        disputed_cnt = disputed_cnt + 1
      } else if e.entry_kind == "clawback" {
        clawback = clawback + e.commission_cents
      } else if e.entry_kind == "adjustment" {
        adj = adj + e.commission_cents
      } else {
        gross_pay = gross_pay + e.commission_cents
      }
    }
    // Apply plan period cap/floor if configured
    let (cap_c, floor_c, carry_neg) = match user_plan_map.get(uid) {
      Some(p) => (p.cap_cents, p.floor_cents, p.carry_negative)
      None => (0L, 0L, true)
    }
    gross_pay = apply_period_cap_floor(gross_pay, cap_c, floor_c)

    // Pull carry_out_cents from previous period's statement (<= 0)
    let carry_in : Int64 = if prev_period != "" {
      match self.get_statement_by_period_user(prev_period, uid) {
        Some(prev_s) => prev_s.carry_out_cents
        None => 0L
      }
    } else {
      0L
    }

    let raw_net = gross_pay + clawback + adj + carry_in
    let (net_pay, carry_out) = if raw_net < 0L && carry_neg {
      (0L, raw_net)
    } else {
      (raw_net, 0L)
    }

    let dept = user_depts.get(uid).unwrap_or("")
    let existing_id = stmt_id_by_user.get(uid)
    let existing_status = stmt_status_by_user.get(uid).unwrap_or("pending_confirm")
    let next_status = if existing_status == "draft" {
      "pending_confirm"
    } else if disputed_cnt > 0 && existing_status == "pending_confirm" {
      "disputed"
    } else if disputed_cnt == 0 && existing_status == "disputed" {
      "pending_confirm"
    } else {
      existing_status
    }

    let stmt_id = match existing_id {
      Some(sid) => {
        let upd = prepare_stmt(
          self.conn,
          "UPDATE statements SET user_name=?1, department=?2, status=?3, estimated_cents=?4, gross_payable_cents=?5, clawback_cents=?6, carry_in_cents=?7, adjustment_cents=?8, disputed_held_cents=?9, net_payable_cents=?10, carry_out_cents=?11, entry_count=?12, disputed_count=?13, updated_at=?14 WHERE id=?15",
        )
        bind_str(upd, 1, uname)
        bind_str(upd, 2, dept)
        bind_str(upd, 3, next_status)
        bind_i64(upd, 4, est_cents)
        bind_i64(upd, 5, gross_pay)
        bind_i64(upd, 6, clawback)
        bind_i64(upd, 7, carry_in)
        bind_i64(upd, 8, adj)
        bind_i64(upd, 9, disputed_held)
        bind_i64(upd, 10, net_pay)
        bind_i64(upd, 11, carry_out)
        bind_int(upd, 12, u_entries.length())
        bind_int(upd, 13, disputed_cnt)
        bind_str(upd, 14, now)
        bind_str(upd, 15, sid)
        step_and_finalize(upd)
        sid
      }
      None => {
        let sid = next_id("stmt")
        let stmt_no = "ST-\{period.replace_all(old="-", new="")}-U\{uid}"
        let ins = prepare_stmt(
          self.conn,
          "INSERT INTO statements(id, statement_no, period, user_id, user_name, department, status, estimated_cents, gross_payable_cents, clawback_cents, carry_in_cents, adjustment_cents, disputed_held_cents, net_payable_cents, carry_out_cents, entry_count, disputed_count, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)",
        )
        bind_str(ins, 1, sid)
        bind_str(ins, 2, stmt_no)
        bind_str(ins, 3, period)
        bind_int(ins, 4, uid)
        bind_str(ins, 5, uname)
        bind_str(ins, 6, dept)
        bind_str(ins, 7, next_status)
        bind_i64(ins, 8, est_cents)
        bind_i64(ins, 9, gross_pay)
        bind_i64(ins, 10, clawback)
        bind_i64(ins, 11, carry_in)
        bind_i64(ins, 12, adj)
        bind_i64(ins, 13, disputed_held)
        bind_i64(ins, 14, net_pay)
        bind_i64(ins, 15, carry_out)
        bind_int(ins, 16, u_entries.length())
        bind_int(ins, 17, disputed_cnt)
        bind_str(ins, 18, now)
        bind_str(ins, 19, now)
        step_and_finalize(ins)
        sid
      }
    }

    // Link unlocked entries to this statement
    let link = prepare_stmt(
      self.conn,
      "UPDATE earning_entries SET statement_id = ?1 WHERE period = ?2 AND user_id = ?3 AND is_locked = 0",
    )
    bind_str(link, 1, stmt_id)
    bind_str(link, 2, period)
    bind_int(link, 3, uid)
    step_and_finalize(link)
  }

  self.write_audit(
    actor.userid,
    actor.nickname,
    "recalculate_period",
    "period",
    period,
    "",
    "calculated",
    "重算 \{period} 未锁提成结算单",
  )
  self.list_statements(period=period)
}

///|
fn Store::list_earnings_for_line_user(
  self : Store,
  line_id : String,
  user_id : Int32,
) -> Array[EarningEntry] {
  let out : Array[EarningEntry] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, period, user_id, user_name, sales_line_id, order_no, customer_name, product_category, department, receipt_id, plan_id, plan_code, plan_name, plan_version, calc_mode, entry_kind, stage, statement_id, base_cents, cum_before_cents, cum_after_cents, split_bps, rate_bps, commission_cents, triggered_tier_label, formula_text, formula_json, plan_snapshot_json, is_locked, created_at FROM earning_entries WHERE sales_line_id = ?1 AND user_id = ?2 ORDER BY period ASC, created_at ASC",
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, line_id)
  bind_int(stmt, 2, user_id)
  while (stmt.step() catch { _ => false }) {
    out.push(Store::read_earning_row(stmt))
  }
  out
}

///|
fn Store::prior_refunded_base_for_line_user(
  self : Store,
  line_id : String,
  user_id : Int32,
  before_period : String,
) -> Int64 {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(ABS(base_cents)), 0) FROM earning_entries WHERE sales_line_id = ?1 AND user_id = ?2 AND entry_kind = 'clawback' AND period < ?3",
  ) catch {
    _ => return 0L
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, line_id)
  bind_int(stmt, 2, user_id)
  bind_str(stmt, 3, before_period)
  if (stmt.step() catch { _ => false }) {
    col_i64(stmt, 0)
  } else {
    0L
  }
}

///|
/// Simulate Plan B vs Plan A (or current active plan) against historical sales data for a period without mutating any records!
pub fn Store::simulate_plan(
  self : Store,
  period : String,
  plan_a_id : String,
  plan_b_id : String,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let plan_a = match self.get_plan(plan_a_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("基准方案 A 不存在")
  }
  let plan_b = match self.get_plan(plan_b_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("对比方案 B 不存在")
  }
  let lines = self.list_sales_lines(status="normal")

  fn eval_plan_totals(
    plan : CommissionPlan,
  ) -> Map[Int32, (String, Int64, Int64)] raise @plugin_kit.ApiFail {
    let totals : Map[Int32, (String, Int64, Int64)] = Map([]) // user_id -> (name, base_cents, comm_cents)
    let cum_map : Map[Int32, Int64] = Map([])
    for line in lines {
      if line.splits.length() == 0 {
        continue
      }
      let mut amount_for_period : Int64 = 0L
      if plan.basis == "deal" {
        if line.period == period {
          amount_for_period = line.gross_amount_cents
        }
      } else if plan.basis == "invoice" {
        if line.period == period {
          amount_for_period = line.invoiced_amount_cents
        }
      } else {
        for rc in line.receipts {
          if rc.period == period && rc.entry_type == "receipt" && rc.amount_cents > 0L {
            amount_for_period = amount_for_period + rc.amount_cents
          }
        }
      }
      if amount_for_period <= 0L {
        continue
      }
      if plan.split_mode == "deal_pool" {
        let ratio_bps = if line.gross_amount_cents > 0L {
          (amount_for_period * BPS_SCALE + line.gross_amount_cents / 2L) / line.gross_amount_cents
        } else {
          BPS_SCALE
        }
        let nb = compute_net_base(
          amount_for_period,
          line.tax_rate_bps,
          mul_bps(line.tax_amount_cents, ratio_bps),
          mul_bps(line.cost_cents, ratio_bps),
          plan.deduct_tax,
          plan.deduct_cost,
          plan.min_margin_bps,
        )
        let calc = compute_incremental_commission(
          0L,
          nb.base_cents,
          plan.calc_mode,
          plan.tiers,
          plan.fixed_bonus_cents,
          plan.probation_bps,
          false,
          nb.margin_passed,
          nb.margin_bps,
          plan.min_margin_bps,
          BPS_SCALE,
        )
        let base_allocs = allocate_by_bps(nb.base_cents, line.splits)
        let comm_allocs = allocate_by_bps(calc.commission_cents, line.splits)
        for i in 0..<comm_allocs.length() {
          let ca = comm_allocs[i]
          let ba = base_allocs[i]
          let prev = totals.get(ca.user_id).unwrap_or((ca.user_name, 0L, 0L))
          totals[ca.user_id] = (ca.user_name, prev.1 + ba.allocated_cents, prev.2 + ca.allocated_cents)
        }
      } else {
        let allocs = allocate_by_bps(amount_for_period, line.splits)
        for al in allocs {
          let ratio_bps = if line.gross_amount_cents > 0L {
            (al.allocated_cents * BPS_SCALE + line.gross_amount_cents / 2L) / line.gross_amount_cents
          } else {
            BPS_SCALE
          }
          let nb = compute_net_base(
            al.allocated_cents,
            line.tax_rate_bps,
            mul_bps(line.tax_amount_cents, ratio_bps),
            mul_bps(line.cost_cents, ratio_bps),
            plan.deduct_tax,
            plan.deduct_cost,
            plan.min_margin_bps,
          )
          let cb = cum_map.get(al.user_id).unwrap_or(0L)
          let calc = compute_incremental_commission(
            cb,
            nb.base_cents,
            plan.calc_mode,
            plan.tiers,
            plan.fixed_bonus_cents,
            plan.probation_bps,
            false,
            nb.margin_passed,
            nb.margin_bps,
            plan.min_margin_bps,
            al.bps,
          )
          cum_map[al.user_id] = calc.cum_after_cents
          let prev = totals.get(al.user_id).unwrap_or((al.user_name, 0L, 0L))
          totals[al.user_id] = (al.user_name, prev.1 + nb.base_cents, prev.2 + calc.commission_cents)
        }
      }
    }
    totals
  }

  let res_a = eval_plan_totals(plan_a)
  let res_b = eval_plan_totals(plan_b)
  let all_uids : Map[Int32, String] = Map([])
  for uid, tup in res_a {
    all_uids[uid] = tup.0
  }
  for uid, tup in res_b {
    all_uids[uid] = tup.0
  }

  let rows : Array[Json] = []
  let mut total_a : Int64 = 0L
  let mut total_b : Int64 = 0L
  for uid, uname in all_uids {
    let (_, base_a, comm_a) = res_a.get(uid).unwrap_or((uname, 0L, 0L))
    let (_, base_b, comm_b) = res_b.get(uid).unwrap_or((uname, 0L, 0L))
    total_a = total_a + comm_a
    total_b = total_b + comm_b
    let r : Map[String, Json] = Map([])
    r["userId"] = Json::number(uid.to_double())
    r["userName"] = Json::string(uname)
    r["baseACents"] = Json::number(base_a.to_double())
    r["baseBCents"] = Json::number(base_b.to_double())
    r["planACommissionCents"] = Json::number(comm_a.to_double())
    r["planBCommissionCents"] = Json::number(comm_b.to_double())
    r["deltaCents"] = Json::number((comm_b - comm_a).to_double())
    rows.push(Json::object(r))
  }

  let out : Map[String, Json] = Map([])
  out["period"] = Json::string(period)
  out["planA"] = plan_a.to_json()
  out["planB"] = plan_b.to_json()
  out["totalPlanACents"] = Json::number(total_a.to_double())
  out["totalPlanBCents"] = Json::number(total_b.to_double())
  out["deltaCents"] = Json::number((total_b - total_a).to_double())
  out["rows"] = Json::array(rows)
  let summary_json = Json::object(out).stringify()

  // Persist simulation history
  let sim_stmt = prepare_stmt(
    self.conn,
    "INSERT INTO plan_simulations(id, period, plan_a_id, plan_b_id, summary_json, created_by, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
  )
  bind_str(sim_stmt, 1, next_id("sim"))
  bind_str(sim_stmt, 2, period)
  bind_str(sim_stmt, 3, plan_a.id)
  bind_str(sim_stmt, 4, plan_b.id)
  bind_str(sim_stmt, 5, summary_json)
  bind_int(sim_stmt, 6, actor.userid)
  bind_str(sim_stmt, 7, @plugin_kit.now_iso())
  step_and_finalize(sim_stmt)

  Json::object(out)
}

///|
/// Statement workflow transitions: confirm -> approve -> lock -> export -> paid
pub fn Store::confirm_statement(
  self : Store,
  id : String,
  actor : AuthUser,
) -> SettlementStatement raise @plugin_kit.ApiFail {
  let s = match self.get_statement(id) {
    Some(st) => st
    None => raise @plugin_kit.NotFound("结算单不存在")
  }
  if s.user_id != actor.userid && !actor.is_admin {
    raise @plugin_kit.Forbidden("仅本人可确认本人的提成结算单")
  }
  if s.status != "pending_confirm" && s.status != "disputed" && s.status != "draft" {
    raise @plugin_kit.Conflict("INVALID_STATE", "当前状态不可确认对单（\{s.status}）")
  }
  // Note: No-dispute settles first — even if there is a disputed entry held separately,
  // sales can confirm the undisputed net payable portion!
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE statements SET status = 'confirmed', confirmed_at = ?1, updated_at = ?2 WHERE id = ?3",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, now)
  bind_str(upd, 3, id)
  step_and_finalize(upd)
  self.write_audit(
    actor.userid,
    actor.nickname,
    "confirm_statement",
    "statement",
    id,
    s.status,
    "confirmed",
    if s.disputed_count > 0 { "无争议部分先行确认对单" } else { "销售确认对单" },
  )
  self.get_statement(id).unwrap()
}

///|
pub fn Store::approve_statement(
  self : Store,
  id : String,
  actor : AuthUser,
) -> SettlementStatement raise @plugin_kit.ApiFail {
  if !actor.can_approve_statements() {
    raise @plugin_kit.Forbidden("仅主管或管理员可审批提成结算单")
  }
  let s = match self.get_statement(id) {
    Some(st) => st
    None => raise @plugin_kit.NotFound("结算单不存在")
  }
  if s.status != "confirmed" && s.status != "pending_confirm" {
    raise @plugin_kit.Conflict("INVALID_STATE", "当前状态不可审批（\{s.status}）")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE statements SET status = 'approved', approved_by = ?1, approved_by_name = ?2, approved_at = ?3, updated_at = ?4 WHERE id = ?5",
  )
  bind_int(upd, 1, actor.userid)
  bind_str(upd, 2, actor.nickname)
  bind_str(upd, 3, now)
  bind_str(upd, 4, now)
  bind_str(upd, 5, id)
  step_and_finalize(upd)
  self.write_audit(
    actor.userid,
    actor.nickname,
    "approve_statement",
    "statement",
    id,
    s.status,
    "approved",
    "主管审批通过",
  )
  self.get_statement(id).unwrap()
}

///|
/// Finance lock: permanently freezes the statement and all its earning entries so future plan edits never alter history!
pub fn Store::lock_statement(
  self : Store,
  id : String,
  actor : AuthUser,
) -> SettlementStatement raise @plugin_kit.ApiFail {
  if !actor.can_lock_statements() {
    raise @plugin_kit.Forbidden("仅独立财务复核或管理员可锁单")
  }
  let s = match self.get_statement(id) {
    Some(st) => st
    None => raise @plugin_kit.NotFound("结算单不存在")
  }
  if s.status != "approved" && s.status != "confirmed" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅已确认或已审批结算单可锁单（当前：\{s.status}）")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE statements SET status = 'locked', locked_by = ?1, locked_by_name = ?2, locked_at = ?3, updated_at = ?4 WHERE id = ?5",
  )
  bind_int(upd, 1, actor.userid)
  bind_str(upd, 2, actor.nickname)
  bind_str(upd, 3, now)
  bind_str(upd, 4, now)
  bind_str(upd, 5, id)
  step_and_finalize(upd)

  // Freeze all non-estimated entries on this statement permanently
  let freeze = prepare_stmt(
    self.conn,
    "UPDATE earning_entries SET is_locked = 1, stage = 'frozen' WHERE period = ?1 AND user_id = ?2 AND stage != 'estimated'",
  )
  bind_str(freeze, 1, s.period)
  bind_int(freeze, 2, s.user_id)
  step_and_finalize(freeze)

  self.write_audit(
    actor.userid,
    actor.nickname,
    "lock_statement",
    "statement",
    id,
    s.status,
    "locked",
    "财务复核锁单（冻结方案快照与历史明细）",
  )
  self.get_statement(id).unwrap()
}

///|
pub fn Store::record_payout_receipt(
  self : Store,
  id : String,
  payout_ref : String,
  actor : AuthUser,
) -> SettlementStatement raise @plugin_kit.ApiFail {
  if !actor.can_lock_statements() && !actor.can_manage_plans() {
    raise @plugin_kit.Forbidden("仅财务或薪酬岗可登记发放回执")
  }
  let s = match self.get_statement(id) {
    Some(st) => st
    None => raise @plugin_kit.NotFound("结算单不存在")
  }
  if s.status != "locked" && s.status != "exported" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅已锁单或已导出工资条的结算单可登记发放回执")
  }
  let ref_clean = payout_ref.trim().to_owned()
  if ref_clean == "" {
    raise @plugin_kit.BadRequest("MISSING_PAYOUT_REF", "请填写发放回执号或银行流水号")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE statements SET status = 'paid', payout_ref = ?1, paid_by = ?2, paid_by_name = ?3, paid_at = ?4, updated_at = ?5 WHERE id = ?6",
  )
  bind_str(upd, 1, ref_clean)
  bind_int(upd, 2, actor.userid)
  bind_str(upd, 3, actor.nickname)
  bind_str(upd, 4, now)
  bind_str(upd, 5, now)
  bind_str(upd, 6, id)
  step_and_finalize(upd)

  self.write_audit(
    actor.userid,
    actor.nickname,
    "record_payout",
    "statement",
    id,
    s.status,
    "paid",
    "登记发放回执 \{ref_clean}",
  )
  self.get_statement(id).unwrap()
}

///|
/// Export payroll CSV with configurable column mapping and formula-injection guard (UTF-8 BOM).
pub fn Store::export_payroll_csv(
  self : Store,
  period : String,
  columns : Array[String],
  mark_exported : Bool,
  actor : AuthUser,
) -> String raise @plugin_kit.ApiFail {
  if !actor.can_lock_statements() && !actor.can_manage_plans() {
    raise @plugin_kit.Forbidden("仅财务或薪酬岗可导出工资条数据")
  }
  let stmts = self.list_statements(period=period)
  let cols = if columns.length() > 0 {
    columns
  } else {
    [
      "statementNo",
      "period",
      "userId",
      "userName",
      "department",
      "grossPayable",
      "clawback",
      "carryIn",
      "adjustment",
      "netPayable",
      "carryOut",
      "status",
    ]
  }
  let header_map : Map[String, String] = Map([
    ("statementNo", "结算单号"),
    ("period", "结算期"),
    ("userId", "成员ID"),
    ("userName", "成员姓名"),
    ("department", "部门"),
    ("grossPayable", "应发提成(元)"),
    ("clawback", "跨期冲回(元)"),
    ("carryIn", "上期结转(元)"),
    ("adjustment", "异议调整(元)"),
    ("disputedHeld", "争议暂扣(元)"),
    ("netPayable", "实发净额(元)"),
    ("carryOut", "下期结转(元)"),
    ("status", "状态"),
    ("payoutRef", "发放回执号"),
  ])

  let buf = StringBuilder()
  // UTF-8 BOM for Excel compatibility
  buf.write_string("\u{FEFF}")
  for i, c in cols {
    if i > 0 {
      buf.write_char(',')
    }
    let title = header_map.get(c).unwrap_or(c)
    buf.write_string(csv_formula_safe(title))
  }
  buf.write_string("\r\n")

  fn cents_plain(c : Int64) -> String {
    let neg = c < 0L
    let a = if neg { -c } else { c }
    let y = a / 100L
    let r = a % 100L
    let rs = if r < 10L { "0\{r}" } else { "\{r}" }
    if neg { "-\{y}.\{rs}" } else { "\{y}.\{rs}" }
  }

  let now = @plugin_kit.now_iso()
  for s in stmts {
    for i, c in cols {
      if i > 0 {
        buf.write_char(',')
      }
      let cell = match c {
        "statementNo" => csv_formula_safe(s.statement_no)
        "period" => csv_formula_safe(s.period)
        "userId" => csv_formula_safe(s.user_id.to_string(), is_numeric=true)
        "userName" => csv_formula_safe(s.user_name)
        "department" => csv_formula_safe(s.department)
        "grossPayable" => csv_formula_safe(cents_plain(s.gross_payable_cents), is_numeric=true)
        "clawback" => csv_formula_safe(cents_plain(s.clawback_cents), is_numeric=true)
        "carryIn" => csv_formula_safe(cents_plain(s.carry_in_cents), is_numeric=true)
        "adjustment" => csv_formula_safe(cents_plain(s.adjustment_cents), is_numeric=true)
        "disputedHeld" => csv_formula_safe(cents_plain(s.disputed_held_cents), is_numeric=true)
        "netPayable" => csv_formula_safe(cents_plain(s.net_payable_cents), is_numeric=true)
        "carryOut" => csv_formula_safe(cents_plain(s.carry_out_cents), is_numeric=true)
        "status" => csv_formula_safe(s.status)
        "payoutRef" => csv_formula_safe(s.payout_ref)
        _ => ""
      }
      buf.write_string(cell)
    }
    buf.write_string("\r\n")

    if mark_exported && s.status == "locked" {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE statements SET status = 'exported', exported_at = ?1, updated_at = ?2 WHERE id = ?3",
      )
      bind_str(upd, 1, now)
      bind_str(upd, 2, now)
      bind_str(upd, 3, s.id)
      step_and_finalize(upd)
    }
  }
  self.write_audit(
    actor.userid,
    actor.nickname,
    "export_payroll_csv",
    "period",
    period,
    "",
    "exported",
    "导出 \{period} 工资条 CSV（\{stmts.length()} 条）",
  )
  buf.to_string()
}

///|
/// Appeals / Disputes CRUD + resolution
fn Store::read_appeal_row(stmt : @sqlite3.Statement) -> AppealRecord {
  {
    id: col_str(stmt, 0),
    appeal_no: col_str(stmt, 1),
    statement_id: col_str(stmt, 2),
    earning_entry_id: col_str(stmt, 3),
    sales_line_id: col_str(stmt, 4),
    order_no: col_str(stmt, 5),
    period: col_str(stmt, 6),
    user_id: col_int(stmt, 7),
    user_name: col_str(stmt, 8),
    category: col_str(stmt, 9),
    reason: col_str(stmt, 10),
    expected_delta_cents: col_i64(stmt, 11),
    evidence_note: col_str(stmt, 12),
    evidence_files_json: col_str(stmt, 13),
    status: col_str(stmt, 14),
    resolution_note: col_str(stmt, 15),
    resolved_delta_cents: col_i64(stmt, 16),
    resolved_by: col_int(stmt, 17),
    resolved_by_name: col_str(stmt, 18),
    resolved_at: col_str(stmt, 19),
    task_converted: col_bool(stmt, 20),
    task_id: col_int(stmt, 21),
    task_title: col_str(stmt, 22),
    created_at: col_str(stmt, 23),
    updated_at: col_str(stmt, 24),
  }
}

///|
pub fn Store::get_appeal(self : Store, id : String) -> AppealRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, appeal_no, statement_id, earning_entry_id, sales_line_id, order_no, period, user_id, user_name, category, reason, expected_delta_cents, evidence_note, evidence_files_json, status, resolution_note, resolved_delta_cents, resolved_by, resolved_by_name, resolved_at, task_converted, task_id, task_title, created_at, updated_at FROM appeals WHERE id = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some(Store::read_appeal_row(stmt))
}

///|
pub fn Store::list_appeals(
  self : Store,
  period~ : String = "",
  status~ : String = "",
  user_id~ : Int32? = None,
) -> Array[AppealRecord] raise @plugin_kit.ApiFail {
  let out : Array[AppealRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, appeal_no, statement_id, earning_entry_id, sales_line_id, order_no, period, user_id, user_name, category, reason, expected_delta_cents, evidence_note, evidence_files_json, status, resolution_note, resolved_delta_cents, resolved_by, resolved_by_name, resolved_at, task_converted, task_id, task_title, created_at, updated_at FROM appeals ORDER BY created_at DESC",
  )
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let a = Store::read_appeal_row(stmt)
    if period != "" && period != "all" && a.period != period {
      continue
    }
    if status != "" && status != "all" && a.status != status {
      continue
    }
    if user_id is Some(uid) && a.user_id != uid {
      continue
    }
    out.push(a)
  }
  out
}

///|
pub fn Store::create_appeal(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> AppealRecord raise @plugin_kit.ApiFail {
  let reason = json_str(body, "reason", "").trim().to_owned()
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "请填写异议说明")
  }
  let entry_id = json_str(body, "earningEntryId", "")
  let mut statement_id = json_str(body, "statementId", "")
  let mut sales_line_id = json_str(body, "salesLineId", "")
  let mut order_no = json_str(body, "orderNo", "")
  let mut period = json_str(body, "period", "2026-12")
  if entry_id != "" {
    match self.get_earning_entry(entry_id) {
      Some(e) => {
        if e.user_id != actor.userid && !actor.is_admin {
          raise @plugin_kit.Forbidden("仅本人可对本人的提成明细发起异议")
        }
        statement_id = e.statement_id
        sales_line_id = e.sales_line_id
        order_no = e.order_no
        period = e.period
      }
      None => raise @plugin_kit.NotFound("关联提成明细不存在")
    }
  }
  let id = next_id("apl")
  let appeal_no = "AP-\{period.replace_all(old="-", new="")}-\{@plugin_kit.now_ms() % 10000L}"
  let category = json_str(body, "category", "split")
  let expected_delta_cents = json_int64(body, "expectedDeltaCents", 0L)
  let evidence_note = json_str(body, "evidenceNote", "")
  let evidence_files_json = match body.get("evidenceFiles") {
    Some(Array(arr)) => Json::array(arr).stringify()
    _ => "[]"
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO appeals(id, appeal_no, statement_id, earning_entry_id, sales_line_id, order_no, period, user_id, user_name, category, reason, expected_delta_cents, evidence_note, evidence_files_json, status, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,'open',?15,?16)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, appeal_no)
  bind_str(stmt, 3, statement_id)
  bind_str(stmt, 4, entry_id)
  bind_str(stmt, 5, sales_line_id)
  bind_str(stmt, 6, order_no)
  bind_str(stmt, 7, period)
  bind_int(stmt, 8, actor.userid)
  bind_str(stmt, 9, actor.nickname)
  bind_str(stmt, 10, category)
  bind_str(stmt, 11, reason)
  bind_i64(stmt, 12, expected_delta_cents)
  bind_str(stmt, 13, evidence_note)
  bind_str(stmt, 14, evidence_files_json)
  bind_str(stmt, 15, now)
  bind_str(stmt, 16, now)
  step_and_finalize(stmt)

  // Recalculate open period so disputed entry is frozen while undisputed entries remain payable
  let _ = self.recalculate_period(period, actor)
  self.write_audit(
    actor.userid,
    actor.nickname,
    "create_appeal",
    "appeal",
    id,
    "",
    "open",
    "发起提成异议 \{appeal_no}",
  )
  self.get_appeal(id).unwrap()
}

///|
pub fn Store::resolve_appeal(
  self : Store,
  id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> AppealRecord raise @plugin_kit.ApiFail {
  if !actor.can_resolve_appeals() {
    raise @plugin_kit.Forbidden("无权裁决提成异议")
  }
  let ap = match self.get_appeal(id) {
    Some(a) => a
    None => raise @plugin_kit.NotFound("异议单不存在")
  }
  if ap.status != "open" && ap.status != "in_review" {
    raise @plugin_kit.Conflict("ALREADY_RESOLVED", "该异议已裁决完成")
  }
  // G1 financial control: prohibit self-approving one's own financial adjustment (except explicit admin override when single-user)
  if ap.user_id == actor.userid && !actor.is_admin {
    raise @plugin_kit.Forbidden("禁止自己复核并裁决本人发起的提成财务调整")
  }
  let decision = json_str(body, "decision", "approve") // approve | reject
  let resolution_note = json_str(body, "resolutionNote", "").trim().to_owned()
  let resolved_delta = if decision == "approve" {
    json_int64(body, "resolvedDeltaCents", ap.expected_delta_cents)
  } else {
    0L
  }
  let next_status = if decision == "approve" {
    "resolved_adjusted"
  } else {
    "rejected"
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE appeals SET status=?1, resolution_note=?2, resolved_delta_cents=?3, resolved_by=?4, resolved_by_name=?5, resolved_at=?6, updated_at=?7 WHERE id=?8",
  )
  bind_str(upd, 1, next_status)
  bind_str(upd, 2, resolution_note)
  bind_i64(upd, 3, resolved_delta)
  bind_int(upd, 4, actor.userid)
  bind_str(upd, 5, actor.nickname)
  bind_str(upd, 6, now)
  bind_str(upd, 7, now)
  bind_str(upd, 8, id)
  step_and_finalize(upd)

  // If approved with non-zero adjustment delta, append adjustment entry to open period
  // (if original period is locked, append to target adjustment period or current open period)
  if decision == "approve" && resolved_delta != 0L {
    let target_period = match self.get_statement_by_period_user(ap.period, ap.user_id) {
      Some(st) if is_statement_locked_status(st.status) =>
        json_str(body, "targetPeriod", "2026-12")
      _ => ap.period
    }
    let f_obj : Map[String, Json] = Map([])
    f_obj["kind"] = Json::string("appeal_adjustment")
    f_obj["appealNo"] = Json::string(ap.appeal_no)
    f_obj["resolvedBy"] = Json::string(actor.nickname)
    f_obj["note"] = Json::string(resolution_note)
    f_obj["deltaCents"] = Json::number(resolved_delta.to_double())
    self.insert_earning_entry({
      id: next_id("earn"),
      period: target_period,
      user_id: ap.user_id,
      user_name: ap.user_name,
      sales_line_id: ap.sales_line_id,
      order_no: ap.order_no,
      customer_name: "",
      product_category: "",
      department: "",
      receipt_id: "",
      plan_id: "",
      plan_code: "ADJ",
      plan_name: "异议裁决补差",
      plan_version: 1,
      calc_mode: "adjustment",
      entry_kind: "adjustment",
      stage: "payable",
      statement_id: "",
      base_cents: 0L,
      cum_before_cents: 0L,
      cum_after_cents: 0L,
      split_bps: BPS_SCALE,
      rate_bps: 0L,
      commission_cents: resolved_delta,
      triggered_tier_label: "异议裁决(\{ap.appeal_no})",
      formula_text: "异议 \{ap.appeal_no} 裁决调整 \{format_cents_rmb(resolved_delta)}（\{resolution_note}）",
      formula_json: Json::object(f_obj).stringify(),
      plan_snapshot_json: "{}",
      is_locked: false,
      created_at: now,
    })
    let _ = self.recalculate_period(target_period, actor)
  } else {
    let _ = self.recalculate_period(ap.period, actor)
  }

  self.write_audit(
    actor.userid,
    actor.nickname,
    "resolve_appeal",
    "appeal",
    id,
    ap.status,
    next_status,
    "裁决异议 \{ap.appeal_no}: \{resolution_note}",
  )
  self.get_appeal(id).unwrap()
}

///|
pub fn Store::mark_appeal_task_converted(
  self : Store,
  id : String,
  task_id : Int32,
  task_title : String,
  actor : AuthUser,
) -> AppealRecord raise @plugin_kit.ApiFail {
  let ap = match self.get_appeal(id) {
    Some(a) => a
    None => raise @plugin_kit.NotFound("异议单不存在")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE appeals SET task_converted = 1, task_id = ?1, task_title = ?2, updated_at = ?3 WHERE id = ?4",
  )
  bind_int(upd, 1, task_id)
  bind_str(upd, 2, task_title)
  bind_str(upd, 3, now)
  bind_str(upd, 4, id)
  step_and_finalize(upd)
  self.write_audit(
    actor.userid,
    actor.nickname,
    "appeal_to_task",
    "appeal",
    id,
    ap.status,
    ap.status,
    "异议关联项目任务 #\{task_id}",
  )
  self.get_appeal(id).unwrap()
}

///|
/// Dashboard & Analytics
pub fn Store::get_dashboard_payload(
  self : Store,
  period : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  // Always compute user's own KPIs
  let my_stmt = self.get_statement_by_period_user(period, user.userid)
  let my_earnings = self.list_earnings(period=period, user_id=Some(user.userid))
  let mut my_est : Int64 = 0L
  let mut my_pay : Int64 = 0L
  let mut my_claw : Int64 = 0L
  let mut my_base : Int64 = 0L
  for e in my_earnings {
    if e.stage == "estimated" {
      my_est = my_est + e.commission_cents
    } else if e.entry_kind == "clawback" {
      my_claw = my_claw + e.commission_cents
    } else {
      my_pay = my_pay + e.commission_cents
      my_base = my_base + e.base_cents
    }
  }

  let obj : Map[String, Json] = Map([])
  obj["period"] = Json::string(period)
  obj["myEstimatedCents"] = Json::number(my_est.to_double())
  obj["myPayableCents"] = Json::number(
    match my_stmt {
      Some(s) => s.net_payable_cents.to_double()
      None => (my_pay + my_claw).to_double()
    },
  )
  obj["myClawbackCents"] = Json::number(my_claw.to_double())
  obj["myBaseCents"] = Json::number(my_base.to_double())
  obj["myStatementStatus"] = Json::string(
    match my_stmt {
      Some(s) => s.status
      None => "draft"
    },
  )

  // Team/company aggregates ONLY for authorized management roles
  if user.can_view_team() {
    let all_stmts = self.list_statements(period=period)
    let all_appeals = self.list_appeals(period=period)
    let exc_lines = self.list_sales_lines(status="exception")
    let mut team_net : Int64 = 0L
    let mut team_claw : Int64 = 0L
    let mut team_est : Int64 = 0L
    let mut locked_count = 0
    for s in all_stmts {
      team_net = team_net + s.net_payable_cents
      team_claw = team_claw + s.clawback_cents
      team_est = team_est + s.estimated_cents
      if is_statement_locked_status(s.status) {
        locked_count = locked_count + 1
      }
    }
    let mut open_appeals = 0
    for a in all_appeals {
      if a.status == "open" || a.status == "in_review" {
        open_appeals = open_appeals + 1
      }
    }
    obj["teamNetPayableCents"] = Json::number(team_net.to_double())
    obj["teamEstimatedCents"] = Json::number(team_est.to_double())
    obj["teamClawbackCents"] = Json::number(team_claw.to_double())
    obj["statementCount"] = Json::number(all_stmts.length().to_double())
    obj["lockedStatementCount"] = Json::number(locked_count.to_double())
    obj["openAppealCount"] = Json::number(open_appeals.to_double())
    obj["exceptionLineCount"] = Json::number(exc_lines.length().to_double())
  } else {
    let my_appeals = self.list_appeals(period=period, user_id=Some(user.userid))
    let mut open_mine = 0
    for a in my_appeals {
      if a.status == "open" || a.status == "in_review" {
        open_mine = open_mine + 1
      }
    }
    obj["openAppealCount"] = Json::number(open_mine.to_double())
  }
  Json::object(obj)
}

///|
pub fn Store::get_analytics_payload(
  self : Store,
  period : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  // Sales sees only their own breakdown; managers/finance see org breakdown
  let uid_filter : Int32? = if user.can_view_team() { None } else { Some(user.userid) }
  let entries = self.list_earnings(period=period, user_id=uid_filter)
  let by_cat : Map[String, (Int64, Int64, Int64)] = Map([]) // (base, comm, clawback)
  let by_dept : Map[String, (Int64, Int64, Int64)] = Map([])
  let mut total_base : Int64 = 0L
  let mut total_comm : Int64 = 0L
  let mut total_claw : Int64 = 0L

  for e in entries {
    if e.stage == "estimated" {
      continue
    }
    let cat = if e.product_category == "" { "other" } else { e.product_category }
    let dept = if e.department == "" { "未分配部门" } else { e.department }
    let c_prev = by_cat.get(cat).unwrap_or((0L, 0L, 0L))
    let d_prev = by_dept.get(dept).unwrap_or((0L, 0L, 0L))
    if e.entry_kind == "clawback" {
      by_cat[cat] = (c_prev.0, c_prev.1, c_prev.2 + e.commission_cents)
      by_dept[dept] = (d_prev.0, d_prev.1, d_prev.2 + e.commission_cents)
      total_claw = total_claw + e.commission_cents
    } else if e.entry_kind == "commission" {
      by_cat[cat] = (c_prev.0 + e.base_cents, c_prev.1 + e.commission_cents, c_prev.2)
      by_dept[dept] = (d_prev.0 + e.base_cents, d_prev.1 + e.commission_cents, d_prev.2)
      total_base = total_base + e.base_cents
      total_comm = total_comm + e.commission_cents
    }
  }

  fn map_to_rows(m : Map[String, (Int64, Int64, Int64)], key_name : String) -> Array[Json] {
    let rows : Array[Json] = []
    for k, v in m {
      let (base, comm, claw) = v
      let net = comm + claw
      let rate_bps : Int64 = if base > 0L {
        (net * BPS_SCALE + base / 2L) / base
      } else {
        0L
      }
      let r : Map[String, Json] = Map([])
      r[key_name] = Json::string(k)
      r["baseCents"] = Json::number(base.to_double())
      r["commissionCents"] = Json::number(comm.to_double())
      r["clawbackCents"] = Json::number(claw.to_double())
      r["netCommissionCents"] = Json::number(net.to_double())
      r["effectiveRateBps"] = Json::number(rate_bps.to_double())
      rows.push(Json::object(r))
    }
    rows
  }

  // Pending negative carry-out balances
  let stmts = self.list_statements(user_id=uid_filter)
  let pending_clawbacks : Array[Json] = []
  let mut total_carry_out : Int64 = 0L
  for s in stmts {
    if s.carry_out_cents < 0L {
      total_carry_out = total_carry_out + s.carry_out_cents
      let item : Map[String, Json] = Map([])
      item["period"] = Json::string(s.period)
      item["userId"] = Json::number(s.user_id.to_double())
      item["userName"] = Json::string(s.user_name)
      item["carryOutCents"] = Json::number(s.carry_out_cents.to_double())
      pending_clawbacks.push(Json::object(item))
    }
  }

  let overall_rate_bps : Int64 = if total_base > 0L {
    ((total_comm + total_claw) * BPS_SCALE + total_base / 2L) / total_base
  } else {
    0L
  }

  let out : Map[String, Json] = Map([])
  out["period"] = Json::string(period)
  out["scope"] = Json::string(if user.can_view_team() { "organization" } else { "personal" })
  out["sampleNote"] = Json::string("仅统计已确认可结及已锁单口径（排除未回款预估）")
  out["totalBaseCents"] = Json::number(total_base.to_double())
  out["totalCommissionCents"] = Json::number(total_comm.to_double())
  out["totalClawbackCents"] = Json::number(total_claw.to_double())
  out["effectiveRateBps"] = Json::number(overall_rate_bps.to_double())
  out["totalPendingCarryOutCents"] = Json::number(total_carry_out.to_double())
  out["byCategory"] = Json::array(map_to_rows(by_cat, "category"))
  out["byDepartment"] = Json::array(map_to_rows(by_dept, "department"))
  out["pendingClawbacks"] = Json::array(pending_clawbacks)
  Json::object(out)
}

///|
pub fn Store::pending_badge_count_for_user(
  self : Store,
  userid : Int32,
  is_manager : Bool,
) -> Int32 {
  let mut cnt = 0
  // Pending confirmation statements for self
  let s1 = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM statements WHERE user_id = ?1 AND status IN ('pending_confirm', 'disputed')",
  ) catch {
    _ => return 0
  }
  bind_int(s1, 1, userid)
  if (s1.step() catch { _ => false }) {
    cnt = cnt + col_int(s1, 0)
  }
  s1.finalize() catch { _ => () }

  if is_manager {
    let s2 = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM appeals WHERE status IN ('open', 'in_review')",
    ) catch {
      _ => return cnt
    }
    if (s2.step() catch { _ => false }) {
      cnt = cnt + col_int(s2, 0)
    }
    s2.finalize() catch { _ => () }
  }
  cnt
}

///|
/// Built-in realistic seed data (controlled by COMMISSION_SKIP_SEED).
/// Explicitly includes the ¥1,000 order (2026-11, locked, ¥3 bank fee excluded from sales refund)
/// and ¥100 cross-period refund (2026-12, -¥5.00 clawback), plus progressive/split/exception/appeal scenarios.
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let chk = prepare_stmt(self.conn, "SELECT COUNT(*) FROM plans")
  defer (chk.finalize() catch { _ => () })
  let count = if (chk.step() catch { _ => false }) { col_int(chk, 0) } else { 0 }
  if count > 0 {
    return
  }

  let sys : AuthUser = {
    userid: 1,
    nickname: "系统管理员",
    email: "admin@example.com",
    avatar: "",
    is_admin: true,
    is_supervisor: true,
    is_ops: true,
    is_payroll: true,
    is_finance: true,
    token: "",
  }

  // 1. Standard Progressive Plan (active): 0-10,000 @ 5%, 10,000-50,000 @ 10%, >50,000 @ 15%
  let p1_body : Map[String, Json] = Map([])
  p1_body["code"] = Json::string("PLAN-STD-2026")
  p1_body["name"] = Json::string("标准阶梯累进提成方案")
  p1_body["status"] = Json::string("active")
  p1_body["scopeType"] = Json::string("all")
  p1_body["effectiveFrom"] = Json::string("2026-01-01")
  p1_body["basis"] = Json::string("receipt")
  p1_body["calcMode"] = Json::string("progressive")
  p1_body["splitMode"] = Json::string("personal_cumulative")
  p1_body["deductTax"] = Json::boolean(false)
  p1_body["deductCost"] = Json::boolean(false)
  p1_body["probationBps"] = Json::number(8000.0)
  p1_body["carryNegative"] = Json::boolean(true)
  p1_body["description"] = Json::string("默认实收净额、按个人月度累计阶梯累进核算，跨期退款按原单冻结规则冲回。")
  let t1a : Map[String, Json] = Map([("minCents", Json::number(0.0)), ("maxCents", Json::number(1000000.0)), ("rateBps", Json::number(500.0))])
  let t1b : Map[String, Json] = Map([("minCents", Json::number(1000000.0)), ("maxCents", Json::number(5000000.0)), ("rateBps", Json::number(1000.0))])
  let t1c : Map[String, Json] = Map([("minCents", Json::number(5000000.0)), ("maxCents", Json::number(-1.0)), ("rateBps", Json::number(1500.0))])
  p1_body["tiers"] = Json::array([Json::object(t1a), Json::object(t1b), Json::object(t1c)])
  let _ = self.create_plan(p1_body, sys)

  // 2. Full Retroactive Cliff Plan (draft for simulation comparison): 0-10,000 @ 5%, >10,000 @ 10%
  let p2_body : Map[String, Json] = Map([])
  p2_body["code"] = Json::string("PLAN-CLIFF-2026")
  p2_body["name"] = Json::string("冲刺全额跳档试算方案")
  p2_body["status"] = Json::string("draft")
  p2_body["scopeType"] = Json::string("all")
  p2_body["effectiveFrom"] = Json::string("2026-01-01")
  p2_body["basis"] = Json::string("receipt")
  p2_body["calcMode"] = Json::string("cliff")
  p2_body["splitMode"] = Json::string("personal_cumulative")
  p2_body["description"] = Json::string("用于模拟对比：月度累计超过 ¥10,000 后全额按 10% 跳档计提。")
  let t2a : Map[String, Json] = Map([("minCents", Json::number(0.0)), ("maxCents", Json::number(1000000.0)), ("rateBps", Json::number(500.0))])
  let t2b : Map[String, Json] = Map([("minCents", Json::number(1000000.0)), ("maxCents", Json::number(-1.0)), ("rateBps", Json::number(1000.0))])
  p2_body["tiers"] = Json::array([Json::object(t2a), Json::object(t2b)])
  let _ = self.create_plan(p2_body, sys)

  // 3. Enterprise Deal-Pool Margin Plan (active, category = enterprise)
  let p3_body : Map[String, Json] = Map([])
  p3_body["code"] = Json::string("PLAN-POOL-ENT")
  p3_body["name"] = Json::string("政企大单毛利单笔池方案")
  p3_body["status"] = Json::string("active")
  p3_body["scopeType"] = Json::string("category")
  p3_body["scopeValue"] = Json::string("enterprise")
  p3_body["effectiveFrom"] = Json::string("2026-01-01")
  p3_body["basis"] = Json::string("receipt")
  p3_body["calcMode"] = Json::string("progressive")
  p3_body["splitMode"] = Json::string("deal_pool")
  p3_body["deductTax"] = Json::boolean(true)
  p3_body["deductCost"] = Json::boolean(true)
  p3_body["minMarginBps"] = Json::number(2000.0)
  p3_body["description"] = Json::string("政企大单剔税扣成本且毛利率≥20%方可计提，先算单笔提成池再按成员基点最大余数分配。")
  let t3a : Map[String, Json] = Map([("minCents", Json::number(0.0)), ("maxCents", Json::number(2000000.0)), ("rateBps", Json::number(800.0))])
  let t3b : Map[String, Json] = Map([("minCents", Json::number(2000000.0)), ("maxCents", Json::number(-1.0)), ("rateBps", Json::number(1200.0))])
  p3_body["tiers"] = Json::array([Json::object(t3a), Json::object(t3b)])
  let _ = self.create_plan(p3_body, sys)

  // 4. Seed 2026-11 Order: ¥1,000 order with ¥1,000 receipt + ¥3 bank fee (net bank ¥997, NOT a sales refund), settled & LOCKED!
  let o1_body : Map[String, Json] = Map([])
  o1_body["sourceNo"] = Json::string("SRC-ORD-202611-1000")
  o1_body["orderNo"] = Json::string("ORD-202611-1000")
  o1_body["customerName"] = Json::string("星河智造科技")
  o1_body["productCategory"] = Json::string("saas")
  o1_body["department"] = Json::string("华东销售部")
  o1_body["dealDate"] = Json::string("2026-11-12")
  o1_body["period"] = Json::string("2026-11")
  o1_body["grossAmountCents"] = Json::number(100000.0) // ¥1,000.00
  o1_body["costCents"] = Json::number(20000.0)
  o1_body["hasCost"] = Json::boolean(true)
  o1_body["initialReceiptCents"] = Json::number(100000.0)
  o1_body["feeCents"] = Json::number(300.0) // ¥3 bank fee -> bank 997, sales receipt 1000
  o1_body["remark"] = Json::string("标准联调样单：原额 ¥1,000，渠道手续费 ¥3（不计入销售退款）")
  let sp1 : Map[String, Json] = Map([("userId", Json::number(1.0)), ("userName", Json::string("林晓明")), ("bps", Json::number(10000.0))])
  o1_body["splits"] = Json::array([Json::object(sp1)])
  let ord_1000 = self.create_sales_line(o1_body, sys)

  // Calculate & Lock 2026-11 so historical rule snapshot is frozen
  let stmts_nov = self.recalculate_period("2026-11", sys)
  for st in stmts_nov {
    let _ = self.confirm_statement(st.id, sys)
    let _ = self.approve_statement(st.id, sys)
    let _ = self.lock_statement(st.id, sys)
  }

  // 5. Cross-period refund in 2026-12: ¥100 refund against ORD-202611-1000 -> -¥5.00 clawback under frozen 2026-11 5% tier
  let rf_body : Map[String, Json] = Map([])
  rf_body["sourceNo"] = Json::string("REF-202612-100")
  rf_body["entryType"] = Json::string("refund")
  rf_body["amountCents"] = Json::number(10000.0) // ¥100.00 refund
  rf_body["occurredDate"] = Json::string("2026-12-05")
  rf_body["period"] = Json::string("2026-12")
  rf_body["remark"] = Json::string("跨期部分退货 ¥100，按原单 2026-11 冻结方案原规则冲回")
  let _ = self.add_receipt_or_refund(ord_1000.id, rf_body, sys)

  // 6. Seed 2026-12 Order: ¥12,000 SaaS order for user 1 -> crosses ¥10,000 tier (5% on 10k + 10% on 2k = ¥700.00!)
  let o2_body : Map[String, Json] = Map([])
  o2_body["sourceNo"] = Json::string("SRC-ORD-202612-001")
  o2_body["orderNo"] = Json::string("ORD-202612-001")
  o2_body["customerName"] = Json::string("云帆数字物流")
  o2_body["productCategory"] = Json::string("saas")
  o2_body["department"] = Json::string("华东销售部")
  o2_body["dealDate"] = Json::string("2026-12-08")
  o2_body["period"] = Json::string("2026-12")
  o2_body["grossAmountCents"] = Json::number(1200000.0) // ¥12,000.00
  o2_body["costCents"] = Json::number(240000.0)
  o2_body["hasCost"] = Json::boolean(true)
  o2_body["initialReceiptCents"] = Json::number(1200000.0)
  o2_body["splits"] = Json::array([Json::object(sp1)])
  let _ = self.create_sales_line(o2_body, sys)

  // 7. Seed 2026-12 Multi-owner Split + Partial Installment Order: ¥18,000 (60/40 split), ¥10,000 received + ¥8,000 estimated
  let o3_body : Map[String, Json] = Map([])
  o3_body["sourceNo"] = Json::string("SRC-ORD-202612-002")
  o3_body["orderNo"] = Json::string("ORD-202612-002")
  o3_body["customerName"] = Json::string("海纳医疗器械")
  o3_body["productCategory"] = Json::string("saas")
  o3_body["department"] = Json::string("华南销售部")
  o3_body["dealDate"] = Json::string("2026-12-14")
  o3_body["period"] = Json::string("2026-12")
  o3_body["grossAmountCents"] = Json::number(1800000.0) // ¥18,000.00
  o3_body["costCents"] = Json::number(360000.0)
  o3_body["hasCost"] = Json::boolean(true)
  o3_body["initialReceiptCents"] = Json::number(1000000.0) // ¥10,000 first installment
  let sp3a : Map[String, Json] = Map([("userId", Json::number(1.0)), ("userName", Json::string("林晓明")), ("bps", Json::number(6000.0))])
  let sp3b : Map[String, Json] = Map([("userId", Json::number(2.0)), ("userName", Json::string("陈思语")), ("bps", Json::number(4000.0))])
  o3_body["splits"] = Json::array([Json::object(sp3a), Json::object(sp3b)])
  let ord_split = self.create_sales_line(o3_body, sys)

  // 8. Seed 2026-12 Enterprise Deal-Pool Order: ¥45,000, tax 6%, cost ¥15,000, 3-way split (5000/3000/2000)
  let o4_body : Map[String, Json] = Map([])
  o4_body["sourceNo"] = Json::string("SRC-ORD-202612-003")
  o4_body["orderNo"] = Json::string("ORD-202612-003")
  o4_body["customerName"] = Json::string("华岳新能源集团")
  o4_body["productCategory"] = Json::string("enterprise")
  o4_body["department"] = Json::string("大客户部")
  o4_body["dealDate"] = Json::string("2026-12-18")
  o4_body["period"] = Json::string("2026-12")
  o4_body["grossAmountCents"] = Json::number(4500000.0) // ¥45,000.00
  o4_body["taxRateBps"] = Json::number(600.0) // 6%
  o4_body["costCents"] = Json::number(1500000.0) // ¥15,000.00
  o4_body["hasCost"] = Json::boolean(true)
  o4_body["initialReceiptCents"] = Json::number(4500000.0)
  let sp4a : Map[String, Json] = Map([("userId", Json::number(2.0)), ("userName", Json::string("陈思语")), ("bps", Json::number(5000.0))])
  let sp4b : Map[String, Json] = Map([("userId", Json::number(3.0)), ("userName", Json::string("周明远")), ("bps", Json::number(3000.0))])
  let sp4c : Map[String, Json] = Map([("userId", Json::number(1.0)), ("userName", Json::string("林晓明")), ("bps", Json::number(2000.0))])
  o4_body["splits"] = Json::array([Json::object(sp4a), Json::object(sp4b), Json::object(sp4c)])
  let _ = self.create_sales_line(o4_body, sys)

  // 9. Seed Exception Queue Order (missing owner)
  let o5_body : Map[String, Json] = Map([])
  o5_body["sourceNo"] = Json::string("SRC-ORD-202612-004")
  o5_body["orderNo"] = Json::string("ORD-202612-004")
  o5_body["customerName"] = Json::string("启辰智能硬件")
  o5_body["productCategory"] = Json::string("hardware")
  o5_body["department"] = Json::string("华东销售部")
  o5_body["dealDate"] = Json::string("2026-12-20")
  o5_body["period"] = Json::string("2026-12")
  o5_body["grossAmountCents"] = Json::number(680000.0)
  o5_body["hasCost"] = Json::boolean(false)
  o5_body["splits"] = Json::array([])
  o5_body["remark"] = Json::string("外部导入缺归属人与成本，待运营补齐分摊")
  let _ = self.create_sales_line(o5_body, sys)

  // Recalculate 2026-12
  let _ = self.recalculate_period("2026-12", sys)

  // 10. Seed 1 active dispute/appeal from user 2 on ORD-202612-002 split ratio
  let user2 : AuthUser = {
    userid: 2,
    nickname: "陈思语",
    email: "chen@example.com",
    avatar: "",
    is_admin: false,
    is_supervisor: false,
    is_ops: false,
    is_payroll: false,
    is_finance: false,
    token: "",
  }
  let u2_entries = self.list_earnings(period="2026-12", user_id=Some(2))
  for e in u2_entries {
    if e.sales_line_id == ord_split.id && e.stage == "payable" {
      let ap_body : Map[String, Json] = Map([])
      ap_body["earningEntryId"] = Json::string(e.id)
      ap_body["category"] = Json::string("split")
      ap_body["reason"] = Json::string("海纳医疗项目售前方案由我主导，实际协作约定为 50%/50% 分摊，申请复核比例。")
      ap_body["expectedDeltaCents"] = Json::number(5000.0)
      ap_body["evidenceNote"] = Json::string("已留存项目启动会纪要与区域负责人确认记录")
      let _ = self.create_appeal(ap_body, user2)
      break
    }
  }
}
