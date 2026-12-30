///|
/// Core Food Cost domain calculation engine:
/// - Ingredient unit conversions with strict cross-dimension blocking
/// - Period weighted average pricing (exact BigInt rationals; transfer_out excluded from denominator; missing price -> unknown)
/// - Bounded recursive recipe expansion with DFS cycle detection & net-yield grossing
/// - Period actual / theory / known / unexplained variance conservation invariants
pub(all) struct IngredientMeta {
  id : String
  code : String
  name : String
  category : String
  cost_category : String
  base_unit : String
  purchase_unit : String
  default_yield_scaled : Int64
}

///|
/// Exact weighted average cost per 1 milli-base-unit: cost_num / qty_den_milli (in minor currency units).
pub(all) struct WeightedPrice {
  ingredient_id : String
  known : Bool
  cost_num : Int64
  qty_den_milli : Int64
  reason : String
}

///|
pub fn WeightedPrice::cost_for_milli(
  self : WeightedPrice,
  qty_milli : Int64,
) -> Rational? {
  if !self.known || self.qty_den_milli <= 0L {
    return None
  }
  Some(
    Rational::from_int64(self.cost_num, self.qty_den_milli).mul_ratio(
      qty_milli, 1L,
    ),
  )
}

///|
/// Price per 1000 base units (e.g. per kg or per L) in minor units, or per 1 pcs when base_unit == "pcs".
pub fn WeightedPrice::display_unit_price_minor(
  self : WeightedPrice,
  base_unit : String,
) -> (Int64, String)? {
  if !self.known || self.qty_den_milli <= 0L {
    return None
  }
  let (mult, label) = if base_unit == "g" {
    (1_000_000L, "kg")
  } else if base_unit == "ml" {
    (1_000_000L, "l")
  } else {
    (1_000L, "pcs")
  }
  match self.cost_for_milli(mult) {
    Some(r) => Some((r.round_to_int64(), label))
    None => None
  }
}

///|
pub(all) struct ExpandedLeaf {
  ingredient_id : String
  ingredient_code : String
  ingredient_name : String
  base_unit : String
  cost_category : String
  net_milli : Int64
  yield_scaled : Int64
  gross_milli : Int64
  cost_known : Bool
  line_cost_minor : Int64
  exact_cost : Rational?
  path : String
}

///|
pub(all) struct RecipeExpansion {
  recipe_version_id : String
  dish_code : String
  dish_name : String
  version_no : Int32
  site_id : String
  output_quantity_milli : Int64
  output_unit : String
  leaves : Array[ExpandedLeaf]
  food_cost_minor : Int64
  packaging_cost_minor : Int64
  other_var_cost_minor : Int64
  total_cost_minor : Int64
  sum_lines_minor : Int64
  rounding_residual_minor : Int64
  cost_known : Bool
  missing_price_ingredients : Array[String]
  errors : Array[String]
}

///|
pub(all) struct VarianceRow {
  ingredient_id : String
  ingredient_code : String
  ingredient_name : String
  base_unit : String
  cost_category : String
  opening_milli : Int64
  receipts_milli : Int64
  transfer_in_milli : Int64
  purchase_return_milli : Int64
  transfer_out_milli : Int64
  closing_milli : Int64
  has_closing_count : Bool
  actual_milli : Int64
  theory_milli : Int64
  known_milli : Int64
  unexplained_milli : Int64
  unit_price_known : Bool
  unit_price_display_minor : Int64
  unit_price_display_unit : String
  actual_cost_minor : Int64
  theory_cost_minor : Int64
  known_cost_minor : Int64
  unexplained_cost_minor : Int64
  is_negative_variance : Bool
  status : String
  review_reason : String
  evidence_id : String
  reviewed_by_name : String
}

///|
pub fn normalize_unit_name(raw : String) -> String {
  let u = raw.trim().to_owned().to_lower()
  if u == "克" {
    "g"
  } else if u == "千克" || u == "公斤" {
    "kg"
  } else if u == "毫克" {
    "mg"
  } else if u == "斤" {
    "jin"
  } else if u == "两" {
    "liang"
  } else if u == "毫升" {
    "ml"
  } else if u == "升" {
    "l"
  } else if u == "个" || u == "份" || u == "套" || u == "支" || u == "件" {
    "pcs"
  } else if u == "袋" {
    "bag"
  } else if u == "箱" {
    "box"
  } else if u == "瓶" {
    "bottle"
  } else {
    u
  }
}

///|
/// Universal same-dimension ratio (num / den) to target base unit ("g", "ml", "pcs").
/// Cross-dimension conversions (e.g. l -> g) return None and MUST use ingredient-specific unit_conversions!
fn universal_unit_ratio(from_u : String, base_u : String) -> (Int64, Int64)? {
  let f = normalize_unit_name(from_u)
  let b = normalize_unit_name(base_u)
  if f == b {
    return Some((1L, 1L))
  }
  if b == "g" {
    if f == "kg" {
      return Some((1000L, 1L))
    }
    if f == "mg" {
      return Some((1L, 1000L))
    }
    if f == "jin" {
      return Some((500L, 1L))
    }
    if f == "liang" {
      return Some((50L, 1L))
    }
  } else if b == "ml" {
    if f == "l" {
      return Some((1000L, 1L))
    }
  } else if b == "pcs" {
    if f == "pcs" {
      return Some((1L, 1L))
    }
  }
  None
}

///|
/// Convert a quantity in `from_unit` (provided as milli-units of `from_unit`) into
/// milli-units of the ingredient's `base_unit` using universal same-dimension rules
/// or an active ingredient-specific conversion row valid on `effective_date`.
/// Strictly rejects cross-dimension conversions without an explicit ingredient conversion!
pub fn Store::convert_to_base_milli(
  self : Store,
  ingredient_id : String,
  base_unit : String,
  qty_in_from_milli : Int64,
  from_unit : String,
  effective_date~ : String = "",
) -> Int64 raise @plugin_kit.ApiFail {
  let f = normalize_unit_name(from_unit)
  let b = normalize_unit_name(base_unit)
  if f == "" || f == b {
    return qty_in_from_milli
  }
  match universal_unit_ratio(f, b) {
    Some((num, den)) =>
      return Rational::from_int64(qty_in_from_milli, 1L)
        .mul_ratio(num, den)
        .round_to_int64()
    None => ()
  }

  // Look up ingredient-specific conversions valid on effective_date
  let stmt = prepare_stmt(
    self.conn,
    "SELECT from_unit, to_unit, numerator, denominator, valid_from, valid_to FROM unit_conversions WHERE workspace_id=? AND domain_id=? AND ingredient_id=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, ingredient_id)
  let convs : Array[(String, String, Int64, Int64)] = []
  while step_row(stmt) {
    let vf = col_str(stmt, 4)
    let vt = col_str(stmt, 5)
    if date_in_window(effective_date, vf, vt) {
      convs.push(
        (
          normalize_unit_name(col_str(stmt, 0)),
          normalize_unit_name(col_str(stmt, 1)),
          col_int64(stmt, 2),
          col_int64(stmt, 3),
        ),
      )
    }
  }
  stmt.finalize() catch { _ => () }

  // 1-hop direct or via universal target/source normalization (e.g. from "l" -> "g" then universal "g" -> "g", or "kg" -> "g" then "g" -> "ml")
  for c in convs {
    let (cf, ct, cnum, cden) = c
    if cden <= 0L || cnum <= 0L {
      continue
    }
    // Check if from_unit can reach cf via universal ratio, and ct can reach b via universal ratio
    let pre_ratio = if f == cf {
      Some((1L, 1L))
    } else {
      universal_unit_ratio(f, cf)
    }
    let post_ratio = if ct == b {
      Some((1L, 1L))
    } else {
      universal_unit_ratio(ct, b)
    }
    match (pre_ratio, post_ratio) {
      (Some((pn, pd)), Some((qn, qd))) =>
        return Rational::from_int64(qty_in_from_milli, 1L)
          .mul_ratio(pn, pd)
          .mul_ratio(cnum, cden)
          .mul_ratio(qn, qd)
          .round_to_int64()
      _ => ()
    }
    // Also check inverse of an explicit ingredient conversion (e.g. l->g gives g->l)
    let inv_pre = if f == ct {
      Some((1L, 1L))
    } else {
      universal_unit_ratio(f, ct)
    }
    let inv_post = if cf == b {
      Some((1L, 1L))
    } else {
      universal_unit_ratio(cf, b)
    }
    match (inv_pre, inv_post) {
      (Some((pn, pd)), Some((qn, qd))) =>
        return Rational::from_int64(qty_in_from_milli, 1L)
          .mul_ratio(pn, pd)
          .mul_ratio(cden, cnum)
          .mul_ratio(qn, qd)
          .round_to_int64()
      _ => ()
    }
  }

  raise @plugin_kit.BadRequest(
    "MISSING_UNIT_CONVERSION",
    "原料 \{ingredient_id} 缺少从「\{from_unit}」到基础单位「\{base_unit}」的有效换算/密度配置，严禁跨量纲直接互换",
  )
}

///|
pub fn Store::load_ingredients_map(
  self : Store,
) -> Map[String, IngredientMeta] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, category, cost_category, base_unit, purchase_unit, default_yield_scaled FROM ingredients WHERE workspace_id=? AND domain_id=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let out : Map[String, IngredientMeta] = Map([])
  while step_row(stmt) {
    let m : IngredientMeta = {
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      category: col_str(stmt, 3),
      cost_category: col_str(stmt, 4),
      base_unit: col_str(stmt, 5),
      purchase_unit: col_str(stmt, 6),
      default_yield_scaled: col_int64(stmt, 7),
    }
    out[m.id] = m
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Compute period weighted average price per ingredient:
///   (opening_cost + receipt_cost + transfer_in_cost - purchase_return_cost)
///   / (opening_qty + receipt_qty + transfer_in_qty - purchase_return_qty)
/// transfer_out is priced at weighted average and NEVER enters the denominator.
/// Denominator <= 0 or missing cost source -> known=false (unknown, never 0).
pub fn Store::compute_period_prices(
  self : Store,
  period_id : String,
  price_overrides~ : Map[String, WeightedPrice] = Map([]),
) -> Map[String, WeightedPrice] raise @plugin_kit.ApiFail {
  let cost_sums : Map[String, Int64] = Map([])
  let qty_sums : Map[String, Int64] = Map([])
  let missing_flags : Map[String, Bool] = Map([])

  // Opening stock snapshots
  let s1 = prepare_stmt(
    self.conn,
    "SELECT ingredient_id, quantity_milli, cost_minor FROM stock_snapshots WHERE workspace_id=? AND domain_id=? AND period_id=? AND kind='opening'",
  )
  bind_str(s1, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s1, 2, DEFAULT_DOMAIN_ID)
  bind_str(s1, 3, period_id)
  while step_row(s1) {
    let iid = col_str(s1, 0)
    let q = col_int64(s1, 1)
    let c = col_int64(s1, 2)
    if q > 0L && c < 0L {
      missing_flags[iid] = true
    } else if q > 0L {
      qty_sums[iid] = qty_sums.get(iid).unwrap_or(0L) + q
      cost_sums[iid] = cost_sums.get(iid).unwrap_or(0L) + c
    }
  }
  s1.finalize() catch { _ => () }

  // Receipt costs (include freight if period.freight_included == 1)
  let ps = prepare_stmt(
    self.conn,
    "SELECT freight_included FROM cost_periods WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(ps, 1, DEFAULT_WORKSPACE_ID)
  bind_str(ps, 2, DEFAULT_DOMAIN_ID)
  bind_str(ps, 3, period_id)
  let mut freight_incl = true
  if step_row(ps) {
    freight_incl = col_bool(ps, 0)
  }
  ps.finalize() catch { _ => () }

  let s2 = prepare_stmt(
    self.conn,
    "SELECT ingredient_id, quantity_milli, cost_minor, freight_minor FROM receipt_costs WHERE workspace_id=? AND domain_id=? AND period_id=?",
  )
  bind_str(s2, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s2, 2, DEFAULT_DOMAIN_ID)
  bind_str(s2, 3, period_id)
  while step_row(s2) {
    let iid = col_str(s2, 0)
    let q = col_int64(s2, 1)
    let c = col_int64(s2, 2) + (if freight_incl { col_int64(s2, 3) } else { 0L })
    qty_sums[iid] = qty_sums.get(iid).unwrap_or(0L) + q
    cost_sums[iid] = cost_sums.get(iid).unwrap_or(0L) + c
  }
  s2.finalize() catch { _ => () }

  // Quantity flows: transfer_in adds to num/den; purchase_return subtracts from num/den; transfer_out EXCLUDED!
  let s3 = prepare_stmt(
    self.conn,
    "SELECT ingredient_id, kind, quantity_milli, cost_minor FROM quantity_flows WHERE workspace_id=? AND domain_id=? AND period_id=?",
  )
  bind_str(s3, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s3, 2, DEFAULT_DOMAIN_ID)
  bind_str(s3, 3, period_id)
  while step_row(s3) {
    let iid = col_str(s3, 0)
    let kind = col_str(s3, 1)
    let q = col_int64(s3, 2)
    let c = col_int64(s3, 3)
    if kind == "transfer_in" {
      qty_sums[iid] = qty_sums.get(iid).unwrap_or(0L) + q
      cost_sums[iid] = cost_sums.get(iid).unwrap_or(0L) + c
    } else if kind == "purchase_return" {
      qty_sums[iid] = qty_sums.get(iid).unwrap_or(0L) - q
      cost_sums[iid] = cost_sums.get(iid).unwrap_or(0L) - c
    }
  }
  s3.finalize() catch { _ => () }

  let out : Map[String, WeightedPrice] = Map([])
  for iid, qty in qty_sums {
    let cost = cost_sums.get(iid).unwrap_or(0L)
    let missing = missing_flags.get(iid).unwrap_or(false)
    if missing || qty <= 0L || cost < 0L {
      out[iid] = {
        ingredient_id: iid,
        known: false,
        cost_num: 0L,
        qty_den_milli: 0L,
        reason: if missing {
          "期初结存缺价"
        } else {
          "期间加权分母为0或无效"
        },
      }
    } else {
      out[iid] = {
        ingredient_id: iid,
        known: true,
        cost_num: cost,
        qty_den_milli: qty,
        reason: "",
      }
    }
  }

  for iid, ov in price_overrides {
    out[iid] = ov
  }
  out
}

///|
/// Resolve effective net_yield_scaled for a recipe line (line override > explicit yield_version > latest yield_version <= effective_date > ingredient default).
fn Store::resolve_line_yield(
  self : Store,
  ingredient_id : String,
  yield_version_id : String,
  yield_override_scaled : Int64,
  default_yield_scaled : Int64,
  effective_date : String,
  yield_overrides : Map[String, Int64],
) -> Int64 raise @plugin_kit.ApiFail {
  match yield_overrides.get(ingredient_id) {
    Some(y) => {
      if y <= 0L || y > YIELD_SCALE {
        raise @plugin_kit.BadRequest(
          "INVALID_YIELD_RATE",
          "模拟净料率必须在 (0%, 100%] 范围内",
        )
      }
      return y
    }
    None => ()
  }
  if yield_override_scaled > 0L {
    if yield_override_scaled > YIELD_SCALE {
      raise @plugin_kit.BadRequest(
        "INVALID_YIELD_RATE",
        "配方行净料率不能超过 100%",
      )
    }
    return yield_override_scaled
  }
  if yield_version_id != "" {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT net_yield_scaled FROM yield_versions WHERE workspace_id=? AND domain_id=? AND id=?",
    )
    bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
    bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
    bind_str(stmt, 3, yield_version_id)
    let mut y = 0L
    if step_row(stmt) {
      y = col_int64(stmt, 0)
    }
    stmt.finalize() catch { _ => () }
    if y > 0L && y <= YIELD_SCALE {
      return y
    }
  }
  // Latest yield version on or before effective_date
  let stmt = prepare_stmt(
    self.conn,
    "SELECT net_yield_scaled FROM yield_versions WHERE workspace_id=? AND domain_id=? AND ingredient_id=? AND (? = '' OR effective_on <= ?) ORDER BY effective_on DESC, version_no DESC LIMIT 1",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, ingredient_id)
  bind_str(stmt, 4, effective_date)
  bind_str(stmt, 5, effective_date)
  let mut y = 0L
  if step_row(stmt) {
    y = col_int64(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  if y > 0L && y <= YIELD_SCALE {
    y
  } else {
    default_yield_scaled
  }
}

///|
/// Bounded recursive recipe expansion with DFS cycle detection, unit conversion,
/// net-yield grossing, and exact rational costing.
pub fn Store::expand_recipe_version(
  self : Store,
  recipe_version_id : String,
  prices : Map[String, WeightedPrice],
  effective_date~ : String = "",
  yield_overrides~ : Map[String, Int64] = Map([]),
  substitutions~ : Map[String, String] = Map([]),
) -> RecipeExpansion raise @plugin_kit.ApiFail {
  let ing_map = self.load_ingredients_map()

  let hdr = prepare_stmt(
    self.conn,
    "SELECT dish_code, dish_name, version_no, site_id, output_quantity_milli, output_unit FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(hdr, 1, DEFAULT_WORKSPACE_ID)
  bind_str(hdr, 2, DEFAULT_DOMAIN_ID)
  bind_str(hdr, 3, recipe_version_id)
  if !step_row(hdr) {
    hdr.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定菜谱版本")
  }
  let dish_code = col_str(hdr, 0)
  let dish_name = col_str(hdr, 1)
  let version_no = col_int(hdr, 2)
  let site_id = col_str(hdr, 3)
  let output_qty_milli = col_int64(hdr, 4)
  let output_unit = col_str(hdr, 5)
  hdr.finalize() catch { _ => () }

  let leaves : Array[ExpandedLeaf] = []
  let missing_set : Map[String, Bool] = Map([])
  let errors : Array[String] = []
  let visited : Array[String] = []

  fn dfs(
    store : Store,
    rv_id : String,
    scale_num : Int64,
    scale_den : Int64,
    depth : Int32,
    path_prefix : String,
  ) -> Unit raise @plugin_kit.ApiFail {
    if depth > 16 {
      raise @plugin_kit.BadRequest(
        "RECIPE_DEPTH_EXCEEDED",
        "半成品嵌套层级超过最大安全限制（16层）",
      )
    }
    if visited.contains(rv_id) {
      raise @plugin_kit.BadRequest(
        "RECIPE_CYCLE_DETECTED",
        "检测到菜谱/半成品循环引用（\{path_prefix} -> \{rv_id}），已阻断展开",
      )
    }
    visited.push(rv_id)

    let lstmt = prepare_stmt(
      store.conn,
      "SELECT ingredient_id, subrecipe_version_id, net_quantity_milli, input_unit, yield_version_id, yield_override_scaled, cost_category FROM recipe_lines WHERE workspace_id=? AND domain_id=? AND recipe_version_id=? ORDER BY line_no ASC, id ASC",
    )
    bind_str(lstmt, 1, DEFAULT_WORKSPACE_ID)
    bind_str(lstmt, 2, DEFAULT_DOMAIN_ID)
    bind_str(lstmt, 3, rv_id)
    let lines : Array[(String, String, Int64, String, String, Int64, String)] = []
    while step_row(lstmt) {
      lines.push(
        (
          col_str(lstmt, 0),
          col_str(lstmt, 1),
          col_int64(lstmt, 2),
          col_str(lstmt, 3),
          col_str(lstmt, 4),
          col_int64(lstmt, 5),
          col_str(lstmt, 6),
        ),
      )
    }
    lstmt.finalize() catch { _ => () }

    for line in lines {
      let (raw_ing_id, sub_rv_id, raw_net_milli, input_unit, yv_id, y_ov, line_cat) = line
      if sub_rv_id != "" {
        // Load subrecipe output quantity & unit
        let sstmt = prepare_stmt(
          store.conn,
          "SELECT dish_code, dish_name, output_quantity_milli, output_unit FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND id=?",
        )
        bind_str(sstmt, 1, DEFAULT_WORKSPACE_ID)
        bind_str(sstmt, 2, DEFAULT_DOMAIN_ID)
        bind_str(sstmt, 3, sub_rv_id)
        if !step_row(sstmt) {
          sstmt.finalize() catch { _ => () }
          raise @plugin_kit.BadRequest(
            "SUBRECIPE_NOT_FOUND",
            "引用的半成品配方版本不存在：\{sub_rv_id}",
          )
        }
        let sub_code = col_str(sstmt, 0)
        let sub_out_milli = col_int64(sstmt, 2)
        let sub_out_unit = col_str(sstmt, 3)
        sstmt.finalize() catch { _ => () }

        if sub_out_milli <= 0L {
          raise @plugin_kit.BadRequest(
            "INVALID_SUBRECIPE_OUTPUT",
            "半成品 \{sub_code} 产出量必须大于 0",
          )
        }
        // Convert required subrecipe amount to subrecipe's output unit if same dimension
        let req_in_sub_unit = match universal_unit_ratio(input_unit, sub_out_unit) {
          Some((un, ud)) =>
            Rational::from_int64(raw_net_milli, 1L)
              .mul_ratio(un, ud)
              .round_to_int64()
          None =>
            if normalize_unit_name(input_unit) ==
              normalize_unit_name(sub_out_unit) {
              raw_net_milli
            } else {
              raise @plugin_kit.BadRequest(
                "MISSING_UNIT_CONVERSION",
                "半成品 \{sub_code} 引用单位「\{input_unit}」与产出单位「\{sub_out_unit}」无法换算",
              )
            }
        }
        let next_num = Rational::from_int64(scale_num, 1L)
          .mul_ratio(req_in_sub_unit, 1L)
          .round_to_int64()
        let next_den = Rational::from_int64(scale_den, 1L)
          .mul_ratio(sub_out_milli, 1L)
          .round_to_int64()
        let next_path = if path_prefix == "" {
          sub_code
        } else {
          "\{path_prefix} -> \{sub_code}"
        }
        dfs(store, sub_rv_id, next_num, next_den, depth + 1, next_path)
      } else {
        let eff_ing_id = substitutions.get(raw_ing_id).unwrap_or(raw_ing_id)
        let meta = match ing_map.get(eff_ing_id) {
          Some(m) => m
          None =>
            raise @plugin_kit.BadRequest(
              "INGREDIENT_NOT_FOUND",
              "配方行引用的原料不存在：\{eff_ing_id}",
            )
        }
        // Convert input_unit -> ingredient base_unit
        let base_net_milli_per_batch = store.convert_to_base_milli(
          eff_ing_id,
          meta.base_unit,
          raw_net_milli,
          input_unit,
          effective_date~,
        )
        let net_milli = Rational::from_int64(base_net_milli_per_batch, 1L)
          .mul_ratio(scale_num, scale_den)
          .round_to_int64()
        let yield_scaled = store.resolve_line_yield(
          eff_ing_id,
          yv_id,
          y_ov,
          meta.default_yield_scaled,
          effective_date,
          yield_overrides,
        )
        if yield_scaled <= 0L || yield_scaled > YIELD_SCALE {
          raise @plugin_kit.BadRequest(
            "INVALID_YIELD_RATE",
            "原料 \{meta.name} 净料率非法（须 0 < y <= 100%）",
          )
        }
        // Gross = net / yield = net * 10000 / yield_scaled
        let gross_milli = Rational::from_int64(net_milli, 1L)
          .mul_ratio(YIELD_SCALE, yield_scaled)
          .round_to_int64()

        let wp = prices.get(eff_ing_id)
        let exact_opt = match wp {
          Some(p) if p.known => p.cost_for_milli(gross_milli)
          _ => None
        }
        let (cost_known, line_minor) = match exact_opt {
          Some(r) => (true, r.round_to_int64())
          None => {
            missing_set[meta.code + " " + meta.name] = true
            (false, 0L)
          }
        }
        let cat = if line_cat != "" { line_cat } else { meta.cost_category }
        let leaf_path = if path_prefix == "" {
          meta.name
        } else {
          "\{path_prefix} -> \{meta.name}"
        }
        leaves.push({
          ingredient_id: meta.id,
          ingredient_code: meta.code,
          ingredient_name: meta.name,
          base_unit: meta.base_unit,
          cost_category: cat,
          net_milli,
          yield_scaled,
          gross_milli,
          cost_known,
          line_cost_minor: line_minor,
          exact_cost: exact_opt,
          path: leaf_path,
        })
      }
    }

    let _ = visited.pop()
  }

  // Per-portion / per-unit output scaling: divide top-level recipe lines by output_quantity_milli * 1000?
  // Note: for standard dish output_quantity_milli = 1000 (1 portion), so 1 portion = scale 1000 / output_qty_milli!
  dfs(self, recipe_version_id, QTY_SCALE, output_qty_milli, 0, dish_code)

  let mut food_exact = Rational::zero()
  let mut pack_exact = Rational::zero()
  let mut other_exact = Rational::zero()
  let mut total_exact = Rational::zero()
  let mut sum_lines_minor = 0L
  let mut all_known = true

  for leaf in leaves {
    if !leaf.cost_known {
      all_known = false
    } else {
      sum_lines_minor = sum_lines_minor + leaf.line_cost_minor
      match leaf.exact_cost {
        Some(r) => {
          total_exact = total_exact.add(r)
          if leaf.cost_category == "packaging" {
            pack_exact = pack_exact.add(r)
          } else if leaf.cost_category == "other_variable" {
            other_exact = other_exact.add(r)
          } else {
            food_exact = food_exact.add(r)
          }
        }
        None => ()
      }
    }
  }

  let total_cost_minor = if all_known { total_exact.round_to_int64() } else { 0L }
  let food_cost_minor = if all_known { food_exact.round_to_int64() } else { 0L }
  let packaging_cost_minor = if all_known {
    pack_exact.round_to_int64()
  } else {
    0L
  }
  let other_var_cost_minor = if all_known {
    other_exact.round_to_int64()
  } else {
    0L
  }
  let rounding_residual_minor = if all_known {
    total_cost_minor - sum_lines_minor
  } else {
    0L
  }

  let missing_list : Array[String] = []
  for k, _ in missing_set {
    missing_list.push(k)
  }

  {
    recipe_version_id,
    dish_code,
    dish_name,
    version_no,
    site_id,
    output_quantity_milli: output_qty_milli,
    output_unit,
    leaves,
    food_cost_minor,
    packaging_cost_minor,
    other_var_cost_minor,
    total_cost_minor,
    sum_lines_minor,
    rounding_residual_minor,
    cost_known: all_known,
    missing_price_ingredients: missing_list,
    errors,
  }
}

///|
pub fn Store::lookup_menu_price(
  self : Store,
  site_id : String,
  dish_code : String,
  tax_basis : String,
  effective_date~ : String = "",
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT price_minor FROM menu_prices WHERE workspace_id=? AND domain_id=? AND site_id=? AND dish_code=? AND tax_basis=? AND (? = '' OR effective_on <= ?) ORDER BY effective_on DESC LIMIT 1",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, site_id)
  bind_str(stmt, 4, dish_code)
  bind_str(stmt, 5, tax_basis)
  bind_str(stmt, 6, effective_date)
  bind_str(stmt, 7, effective_date)
  let mut price = 0L
  if step_row(stmt) {
    price = col_int64(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  price
}

///|
/// Calculate standard food cost rate in basis points (e.g. 3000 = 30.00%).
/// Returns -1 when menu_price_minor <= 0 or cost is unknown (UI displays "—").
pub fn calc_food_cost_rate_bps(
  food_cost_minor : Int64,
  menu_price_minor : Int64,
  cost_known : Bool,
) -> Int64 {
  if !cost_known || menu_price_minor <= 0L {
    return -1L
  }
  Rational::from_int64(food_cost_minor, menu_price_minor)
    .mul_ratio(10000L, 1L)
    .round_to_int64()
}

///|
pub fn RecipeExpansion::to_json(
  self : RecipeExpansion,
  menu_price_minor~ : Int64 = 0L,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["recipe_version_id"] = Json::string(self.recipe_version_id)
  obj["dish_code"] = Json::string(self.dish_code)
  obj["dish_name"] = Json::string(self.dish_name)
  obj["version_no"] = Json::number(self.version_no.to_double())
  obj["site_id"] = Json::string(self.site_id)
  obj["output_quantity"] = Json::number(from_milli(self.output_quantity_milli))
  obj["output_unit"] = Json::string(self.output_unit)
  obj["cost_known"] = Json::boolean(self.cost_known)
  obj["food_cost_minor"] = if self.cost_known {
    Json::number(self.food_cost_minor.to_double())
  } else {
    Json::null()
  }
  obj["packaging_cost_minor"] = if self.cost_known {
    Json::number(self.packaging_cost_minor.to_double())
  } else {
    Json::null()
  }
  obj["other_var_cost_minor"] = if self.cost_known {
    Json::number(self.other_var_cost_minor.to_double())
  } else {
    Json::null()
  }
  obj["unit_cost_minor"] = if self.cost_known {
    Json::number(self.total_cost_minor.to_double())
  } else {
    Json::null()
  }
  obj["sum_lines_minor"] = if self.cost_known {
    Json::number(self.sum_lines_minor.to_double())
  } else {
    Json::null()
  }
  obj["rounding_residual_minor"] = Json::number(
    self.rounding_residual_minor.to_double(),
  )
  obj["menu_price_minor"] = Json::number(menu_price_minor.to_double())
  let rate_bps = calc_food_cost_rate_bps(
    self.food_cost_minor,
    menu_price_minor,
    self.cost_known,
  )
  obj["food_cost_rate_bps"] = if rate_bps >= 0L {
    Json::number(rate_bps.to_double())
  } else {
    Json::null()
  }
  obj["food_cost_rate_display"] = if rate_bps >= 0L {
    Json::string("\{round_double(rate_bps.to_double() / 100.0, 2)}%")
  } else {
    Json::string("—")
  }
  obj["basis_note"] = Json::string(
    "仅含菜品标准食材成本（不含房租、人工及固定费用，非会计净利润率）",
  )

  let leaf_arr : Array[Json] = []
  for leaf in self.leaves {
    let lm : Map[String, Json] = Map([])
    lm["ingredient_id"] = Json::string(leaf.ingredient_id)
    lm["ingredient_code"] = Json::string(leaf.ingredient_code)
    lm["ingredient_name"] = Json::string(leaf.ingredient_name)
    lm["base_unit"] = Json::string(leaf.base_unit)
    lm["cost_category"] = Json::string(leaf.cost_category)
    lm["net_quantity"] = Json::number(from_milli(leaf.net_milli))
    lm["net_quantity_milli"] = Json::number(leaf.net_milli.to_double())
    lm["yield_scaled"] = Json::number(leaf.yield_scaled.to_double())
    lm["yield_pct"] = Json::number(
      round_double(leaf.yield_scaled.to_double() / 100.0, 2),
    )
    lm["gross_quantity"] = Json::number(from_milli(leaf.gross_milli))
    lm["gross_quantity_milli"] = Json::number(leaf.gross_milli.to_double())
    lm["cost_known"] = Json::boolean(leaf.cost_known)
    lm["line_cost_minor"] = if leaf.cost_known {
      Json::number(leaf.line_cost_minor.to_double())
    } else {
      Json::null()
    }
    lm["path"] = Json::string(leaf.path)
    leaf_arr.push(Json::object(lm))
  }
  obj["leaves"] = Json::array(leaf_arr)

  let miss_arr : Array[Json] = []
  for m in self.missing_price_ingredients {
    miss_arr.push(Json::string(m))
  }
  obj["missing_price_ingredients"] = Json::array(miss_arr)
  Json::object(obj)
}

///|
/// Compute period conservation variances across all involved ingredients:
///   actual = opening + receipts + transfer_in - purchase_return - transfer_out - closing
///   theory = sum(prepared_quantity * expanded_recipe_gross_per_portion) for included sales rows
///   known  = sum(known_uses) [waste, staff_meal, tasting, promo_sample] -- NEVER subtracted from actual!
///   unexplained = actual - theory - known [negative preserved & flagged needs_investigation!]
pub fn Store::compute_period_variances(
  self : Store,
  period_id : String,
) -> (Array[VarianceRow], Map[String, WeightedPrice], Int32, Int32) raise @plugin_kit.ApiFail {
  let ps = prepare_stmt(
    self.conn,
    "SELECT site_id, start_on, end_on FROM cost_periods WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(ps, 1, DEFAULT_WORKSPACE_ID)
  bind_str(ps, 2, DEFAULT_DOMAIN_ID)
  bind_str(ps, 3, period_id)
  if !step_row(ps) {
    ps.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定成本期间")
  }
  let site_id = col_str(ps, 0)
  let start_on = col_str(ps, 1)
  let end_on = col_str(ps, 2)
  ps.finalize() catch { _ => () }

  let ing_map = self.load_ingredients_map()
  let prices = self.compute_period_prices(period_id)

  let involved : Map[String, Bool] = Map([])
  let opening_map : Map[String, Int64] = Map([])
  let closing_map : Map[String, Int64] = Map([])
  let has_closing_map : Map[String, Bool] = Map([])
  let receipts_map : Map[String, Int64] = Map([])
  let tin_map : Map[String, Int64] = Map([])
  let tout_map : Map[String, Int64] = Map([])
  let pret_map : Map[String, Int64] = Map([])
  let known_map : Map[String, Int64] = Map([])
  let theory_map : Map[String, Int64] = Map([])

  // Stock snapshots
  let s1 = prepare_stmt(
    self.conn,
    "SELECT kind, ingredient_id, quantity_milli FROM stock_snapshots WHERE workspace_id=? AND domain_id=? AND period_id=?",
  )
  bind_str(s1, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s1, 2, DEFAULT_DOMAIN_ID)
  bind_str(s1, 3, period_id)
  while step_row(s1) {
    let kind = col_str(s1, 0)
    let iid = col_str(s1, 1)
    let q = col_int64(s1, 2)
    involved[iid] = true
    if kind == "opening" {
      opening_map[iid] = opening_map.get(iid).unwrap_or(0L) + q
    } else if kind == "closing" {
      closing_map[iid] = closing_map.get(iid).unwrap_or(0L) + q
      has_closing_map[iid] = true
    }
  }
  s1.finalize() catch { _ => () }

  // Receipts
  let s2 = prepare_stmt(
    self.conn,
    "SELECT ingredient_id, quantity_milli FROM receipt_costs WHERE workspace_id=? AND domain_id=? AND period_id=?",
  )
  bind_str(s2, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s2, 2, DEFAULT_DOMAIN_ID)
  bind_str(s2, 3, period_id)
  while step_row(s2) {
    let iid = col_str(s2, 0)
    let q = col_int64(s2, 1)
    involved[iid] = true
    receipts_map[iid] = receipts_map.get(iid).unwrap_or(0L) + q
  }
  s2.finalize() catch { _ => () }

  // Quantity flows
  let s3 = prepare_stmt(
    self.conn,
    "SELECT ingredient_id, kind, quantity_milli FROM quantity_flows WHERE workspace_id=? AND domain_id=? AND period_id=?",
  )
  bind_str(s3, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s3, 2, DEFAULT_DOMAIN_ID)
  bind_str(s3, 3, period_id)
  while step_row(s3) {
    let iid = col_str(s3, 0)
    let kind = col_str(s3, 1)
    let q = col_int64(s3, 2)
    involved[iid] = true
    if kind == "transfer_in" {
      tin_map[iid] = tin_map.get(iid).unwrap_or(0L) + q
    } else if kind == "transfer_out" {
      tout_map[iid] = tout_map.get(iid).unwrap_or(0L) + q
    } else if kind == "purchase_return" {
      pret_map[iid] = pret_map.get(iid).unwrap_or(0L) + q
    }
  }
  s3.finalize() catch { _ => () }

  // Known uses (waste, staff_meal, tasting, promo_sample)
  let s4 = prepare_stmt(
    self.conn,
    "SELECT ingredient_id, quantity_milli FROM known_uses WHERE workspace_id=? AND domain_id=? AND period_id=?",
  )
  bind_str(s4, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s4, 2, DEFAULT_DOMAIN_ID)
  bind_str(s4, 3, period_id)
  while step_row(s4) {
    let iid = col_str(s4, 0)
    let q = col_int64(s4, 1)
    involved[iid] = true
    known_map[iid] = known_map.get(iid).unwrap_or(0L) + q
  }
  s4.finalize() catch { _ => () }

  // Sales rows in this site & period date window (or explicitly linked to period_id)
  let s5 = prepare_stmt(
    self.conn,
    "SELECT recipe_version_id, prepared_quantity_milli, status, business_date FROM sales_rows WHERE workspace_id=? AND domain_id=? AND site_id=? AND (period_id=? OR (business_date >= ? AND business_date <= ?))",
  )
  bind_str(s5, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s5, 2, DEFAULT_DOMAIN_ID)
  bind_str(s5, 3, site_id)
  bind_str(s5, 4, period_id)
  bind_str(s5, 5, start_on)
  bind_str(s5, 6, end_on)
  let sales_items : Array[(String, Int64, String, String)] = []
  let mut blocked_sales_cnt = 0
  let mut included_sales_cnt = 0
  while step_row(s5) {
    let rv_id = col_str(s5, 0)
    let prep_milli = col_int64(s5, 1)
    let st = col_str(s5, 2)
    let bdate = col_str(s5, 3)
    if st == "blocked" {
      blocked_sales_cnt = blocked_sales_cnt + 1
    } else if st == "included" || st == "validated" {
      included_sales_cnt = included_sales_cnt + 1
      if prep_milli > 0L && rv_id != "" {
        sales_items.push((rv_id, prep_milli, st, bdate))
      }
    }
  }
  s5.finalize() catch { _ => () }

  // Cache expanded recipe versions
  let exp_cache : Map[String, RecipeExpansion] = Map([])
  for item in sales_items {
    let (rv_id, prep_milli, _, bdate) = item
    let exp = match exp_cache.get(rv_id) {
      Some(e) => e
      None => {
        let computed = self.expand_recipe_version(
          rv_id,
          prices,
          effective_date=bdate,
        )
        exp_cache[rv_id] = computed
        computed
      }
    }
    for leaf in exp.leaves {
      involved[leaf.ingredient_id] = true
      // leaf.gross_milli is per 1 portion (QTY_SCALE = 1000 milli-portions)
      let req_milli = Rational::from_int64(leaf.gross_milli, 1L)
        .mul_ratio(prep_milli, QTY_SCALE)
        .round_to_int64()
      theory_map[leaf.ingredient_id] = theory_map
        .get(leaf.ingredient_id)
        .unwrap_or(0L) +
        req_milli
    }
  }

  // Load any existing variance review statuses
  let review_map : Map[String, (String, String, String, String)] = Map([])
  let s6 = prepare_stmt(
    self.conn,
    "SELECT ingredient_id, status, review_reason, evidence_id, reviewed_by_name FROM usage_variances WHERE workspace_id=? AND domain_id=? AND period_id=?",
  )
  bind_str(s6, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s6, 2, DEFAULT_DOMAIN_ID)
  bind_str(s6, 3, period_id)
  while step_row(s6) {
    review_map[col_str(s6, 0)] = (
      col_str(s6, 1),
      col_str(s6, 2),
      col_str(s6, 3),
      col_str(s6, 4),
    )
  }
  s6.finalize() catch { _ => () }

  let rows : Array[VarianceRow] = []
  for iid, _ in involved {
    let meta = match ing_map.get(iid) {
      Some(m) => m
      None => continue
    }
    let opening = opening_map.get(iid).unwrap_or(0L)
    let receipts = receipts_map.get(iid).unwrap_or(0L)
    let tin = tin_map.get(iid).unwrap_or(0L)
    let pret = pret_map.get(iid).unwrap_or(0L)
    let tout = tout_map.get(iid).unwrap_or(0L)
    let closing = closing_map.get(iid).unwrap_or(0L)
    let has_closing = has_closing_map.get(iid).unwrap_or(false)

    // Conservation invariant:
    // actual = opening + receipts + transfer_in - purchase_return - transfer_out - closing
    // known_uses are NEVER subtracted from actual!
    let actual = opening + receipts + tin - pret - tout - closing
    let theory = theory_map.get(iid).unwrap_or(0L)
    let known = known_map.get(iid).unwrap_or(0L)
    // unexplained = actual - theory - known (negative preserved!)
    let unexplained = actual - theory - known
    let is_neg = unexplained < 0L

    let wp = prices.get(iid)
    let (price_known, disp_minor, disp_unit, act_c, th_c, kn_c, un_c) = match wp {
      Some(p) if p.known => {
        let (dm, du) = p
          .display_unit_price_minor(meta.base_unit)
          .unwrap_or((0L, meta.base_unit))
        let ac = p.cost_for_milli(actual).unwrap_or(Rational::zero()).round_to_int64()
        let tc = p.cost_for_milli(theory).unwrap_or(Rational::zero()).round_to_int64()
        let kc = p.cost_for_milli(known).unwrap_or(Rational::zero()).round_to_int64()
        let uc = p
          .cost_for_milli(unexplained)
          .unwrap_or(Rational::zero())
          .round_to_int64()
        (true, dm, du, ac, tc, kc, uc)
      }
      _ => (false, 0L, meta.base_unit, 0L, 0L, 0L, 0L)
    }

    let (saved_status, review_reason, evidence_id, reviewed_by_name) = review_map
      .get(iid)
      .unwrap_or(("pending", "", "", ""))
    let eff_status = if saved_status == "reviewed" {
      "reviewed"
    } else if is_neg || unexplained != 0L {
      "needs_investigation"
    } else {
      "pending"
    }

    rows.push({
      ingredient_id: meta.id,
      ingredient_code: meta.code,
      ingredient_name: meta.name,
      base_unit: meta.base_unit,
      cost_category: meta.cost_category,
      opening_milli: opening,
      receipts_milli: receipts,
      transfer_in_milli: tin,
      purchase_return_milli: pret,
      transfer_out_milli: tout,
      closing_milli: closing,
      has_closing_count: has_closing,
      actual_milli: actual,
      theory_milli: theory,
      known_milli: known,
      unexplained_milli: unexplained,
      unit_price_known: price_known,
      unit_price_display_minor: disp_minor,
      unit_price_display_unit: disp_unit,
      actual_cost_minor: act_c,
      theory_cost_minor: th_c,
      known_cost_minor: kn_c,
      unexplained_cost_minor: un_c,
      is_negative_variance: is_neg,
      status: eff_status,
      review_reason,
      evidence_id,
      reviewed_by_name,
    })
  }

  // Deterministic sort by ingredient_code
  rows.sort_by(fn(a, b) { a.ingredient_code.compare(b.ingredient_code) })
  (rows, prices, blocked_sales_cnt, included_sales_cnt)
}

///|
pub fn VarianceRow::to_json(self : VarianceRow, period_id : String, id~ : String = "") -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(if id != "" { id } else { "uv_\{period_id}_\{self.ingredient_id}" })
  m["period_id"] = Json::string(period_id)
  m["ingredient_id"] = Json::string(self.ingredient_id)
  m["ingredient_code"] = Json::string(self.ingredient_code)
  m["ingredient_name"] = Json::string(self.ingredient_name)
  m["base_unit"] = Json::string(self.base_unit)
  m["cost_category"] = Json::string(self.cost_category)
  m["opening_quantity"] = Json::number(from_milli(self.opening_milli))
  m["receipts_quantity"] = Json::number(from_milli(self.receipts_milli))
  m["transfer_in_quantity"] = Json::number(from_milli(self.transfer_in_milli))
  m["purchase_return_quantity"] = Json::number(from_milli(self.purchase_return_milli))
  m["transfer_out_quantity"] = Json::number(from_milli(self.transfer_out_milli))
  m["closing_quantity"] = Json::number(from_milli(self.closing_milli))
  m["has_closing_count"] = Json::boolean(self.has_closing_count)
  m["actual_quantity"] = Json::number(from_milli(self.actual_milli))
  m["actual_milli"] = Json::number(self.actual_milli.to_double())
  m["theory_quantity"] = Json::number(from_milli(self.theory_milli))
  m["theory_milli"] = Json::number(self.theory_milli.to_double())
  m["known_quantity"] = Json::number(from_milli(self.known_milli))
  m["known_milli"] = Json::number(self.known_milli.to_double())
  m["unexplained_quantity"] = Json::number(from_milli(self.unexplained_milli))
  m["unexplained_milli"] = Json::number(self.unexplained_milli.to_double())
  m["unit_price_known"] = Json::boolean(self.unit_price_known)
  m["unit_price_display_minor"] = if self.unit_price_known {
    Json::number(self.unit_price_display_minor.to_double())
  } else {
    Json::null()
  }
  m["unit_price_display_unit"] = Json::string(self.unit_price_display_unit)
  m["actual_cost_minor"] = if self.unit_price_known {
    Json::number(self.actual_cost_minor.to_double())
  } else {
    Json::null()
  }
  m["theory_cost_minor"] = if self.unit_price_known {
    Json::number(self.theory_cost_minor.to_double())
  } else {
    Json::null()
  }
  m["known_cost_minor"] = if self.unit_price_known {
    Json::number(self.known_cost_minor.to_double())
  } else {
    Json::null()
  }
  m["unexplained_cost_minor"] = if self.unit_price_known {
    Json::number(self.unexplained_cost_minor.to_double())
  } else {
    Json::null()
  }
  m["is_negative_variance"] = Json::boolean(self.is_negative_variance)
  m["status"] = Json::string(self.status)
  m["review_reason"] = Json::string(self.review_reason)
  m["evidence_id"] = Json::string(self.evidence_id)
  m["reviewed_by_name"] = Json::string(self.reviewed_by_name)
  Json::object(m)
}
