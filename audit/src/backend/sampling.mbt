///|
/// Deterministic audit sampling engine (SPLITMIX64-v1) and CSV/currency helpers.
/// Guarantees reproducible random/stratified selection for identical
/// (population, algorithm_version, seed) tuples without duplicates.

///|
pub(all) struct SamplePreviewItem {
  row : PopulationRowRecord
  selection_reason : String
}

///|
pub fn splitmix64_next(state : Ref[UInt64]) -> UInt64 {
  state.val = state.val + 0x9e3779b97f4a7c15UL
  let mut z = state.val
  z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9UL
  z = (z ^ (z >> 27)) * 0x94d049bb133111ebUL
  z ^ (z >> 31)
}

///|
fn sort_rows_by_source_key(
  rows : Array[PopulationRowRecord],
) -> Array[PopulationRowRecord] {
  let arr = rows.copy()
  arr.sort_by(fn(a, b) { a.source_key.compare(b.source_key) })
  arr
}

///|
fn deterministic_shuffle_pick(
  rows : Array[PopulationRowRecord],
  count : Int32,
  rng : Ref[UInt64],
  reason : String,
) -> Array[SamplePreviewItem] {
  let pool = rows.copy()
  let n = pool.length()
  let take = if count.to_int() > n { n } else if count < 0 { 0 } else { count.to_int() }
  for i in 0..<take {
    let rem = (n - i).to_uint64()
    let j = i + (splitmix64_next(rng) % rem).to_int()
    if j != i {
      let tmp = pool[i]
      pool[i] = pool[j]
      pool[j] = tmp
    }
  }
  let out : Array[SamplePreviewItem] = []
  for i in 0..<take {
    out.push({ row: pool[i], selection_reason: reason })
  }
  out
}

///|
pub fn compute_audit_sample(
  rows : Array[PopulationRowRecord],
  method : String,
  seed : Int64,
  sample_size : Int32,
  manual_keys~ : Array[String] = [],
  justification~ : String = "",
) -> Array[SamplePreviewItem] raise @plugin_kit.ApiFail {
  let sorted = sort_rows_by_source_key(rows)
  let total = sorted.length()
  if total == 0 {
    raise @plugin_kit.BadRequest("EMPTY_POPULATION", "总体为空，无法执行抽样")
  }
  if method == "judgmental" {
    if justification.trim().to_owned() == "" {
      raise @plugin_kit.BadRequest(
        "JUSTIFICATION_REQUIRED",
        "人工挑样必须填写抽样理由说明",
      )
    }
    if manual_keys.length() == 0 {
      raise @plugin_kit.BadRequest("EMPTY_SELECTION", "人工挑样至少需选择 1 条样本")
    }
    let by_key : Map[String, PopulationRowRecord] = Map([])
    for r in sorted {
      by_key[r.source_key] = r
    }
    let seen : Map[String, Bool] = Map([])
    let out : Array[SamplePreviewItem] = []
    for k in manual_keys {
      let key = k.trim().to_owned()
      if seen.get(key).unwrap_or(false) {
        continue
      }
      match by_key.get(key) {
        Some(r) => {
          seen[key] = true
          out.push({
            row: r,
            selection_reason: "人工挑样: \{justification.trim().to_owned()}",
          })
        }
        None =>
          raise @plugin_kit.BadRequest(
            "ROW_NOT_IN_POPULATION",
            "来源键 '\{key}' 不属于当前总体版本",
          )
      }
    }
    return out
  }

  if sample_size <= 0 {
    raise @plugin_kit.BadRequest("INVALID_SAMPLE_SIZE", "抽样数量必须大于 0")
  }
  if sample_size.to_int() > total {
    raise @plugin_kit.BadRequest(
      "SAMPLE_EXCEEDS_POPULATION",
      "抽样数量（\{sample_size}）不得大于总体笔数（\{total}）",
    )
  }

  let rng : Ref[UInt64] = Ref::new(seed.reinterpret_as_uint64())
  if method == "random" {
    return deterministic_shuffle_pick(
      sorted,
      sample_size,
      rng,
      "随机抽样 (\{SAMPLING_ALGORITHM_VERSION}, seed=\{seed})",
    )
  }
  if method == "stratified" {
    // Group rows deterministically by stratum name
    let groups : Map[String, Array[PopulationRowRecord]] = Map([])
    let strata_names : Array[String] = []
    for r in sorted {
      let st = if r.stratum.trim().to_owned() == "" {
        "默认分层"
      } else {
        r.stratum.trim().to_owned()
      }
      match groups.get(st) {
        Some(arr) => arr.push(r)
        None => {
          strata_names.push(st)
          groups[st] = [r]
        }
      }
    }
    strata_names.sort_by(fn(a, b) { a.compare(b) })
    // Proportional allocation with deterministic remainder distribution
    let quotas : Map[String, Int32] = Map([])
    let mut allocated = 0
    for st in strata_names {
      let g_len = groups.get(st).unwrap().length()
      let mut q = (g_len * sample_size.to_int()) / total
      if q == 0 && sample_size.to_int() >= strata_names.length() {
        q = 1
      }
      if q > g_len {
        q = g_len
      }
      quotas[st] = q
      allocated = allocated + q
    }
    // Trim if over-allocated
    let mut idx = strata_names.length() - 1
    while allocated > sample_size.to_int() && idx >= 0 {
      let st = strata_names[idx]
      let q = quotas.get(st).unwrap_or(0)
      if q > 1 {
        quotas[st] = q - 1
        allocated = allocated - 1
      }
      idx = idx - 1
    }
    // Distribute remaining quota deterministically to strata with capacity
    while allocated < sample_size.to_int() {
      let mut progressed = false
      for st in strata_names {
        if allocated >= sample_size.to_int() {
          break
        }
        let g_len = groups.get(st).unwrap().length()
        let q = quotas.get(st).unwrap_or(0)
        if q < g_len {
          quotas[st] = q + 1
          allocated = allocated + 1
          progressed = true
        }
      }
      if !progressed {
        break
      }
    }
    let out : Array[SamplePreviewItem] = []
    for st in strata_names {
      let g = groups.get(st).unwrap()
      let q = quotas.get(st).unwrap_or(0)
      if q > 0 {
        let picked = deterministic_shuffle_pick(
          g,
          q,
          rng,
          "分层抽样[\{st}] (\{SAMPLING_ALGORITHM_VERSION}, seed=\{seed})",
        )
        for p in picked {
          out.push(p)
        }
      }
    }
    return out
  }

  raise @plugin_kit.BadRequest(
    "INVALID_METHOD",
    "不支持的抽样方法 '\{method}'，仅支持 random / stratified / judgmental",
  )
}

///|
/// Aggregate population amounts strictly per currency (never summing across currencies).
pub fn aggregate_totals_by_currency(
  rows : Array[PopulationRowRecord],
) -> (String, Int64, String) {
  let totals : Map[String, Int64] = Map([])
  let currencies : Array[String] = []
  for r in rows {
    let cur = if r.currency.trim().to_owned() == "" {
      "CNY"
    } else {
      r.currency.trim().to_owned().to_upper()
    }
    match totals.get(cur) {
      Some(prev) => totals[cur] = prev + r.amount_minor
      None => {
        currencies.push(cur)
        totals[cur] = r.amount_minor
      }
    }
  }
  currencies.sort_by(fn(a, b) { a.compare(b) })
  let obj : Map[String, Json] = Map([])
  for c in currencies {
    obj[c] = Json::number(totals.get(c).unwrap_or(0L).to_double())
  }
  let (primary_total, primary_cur) = if currencies.length() == 1 {
    let c = currencies[0]
    (totals.get(c).unwrap_or(0L), c)
  } else if currencies.length() == 0 {
    (0L, "CNY")
  } else {
    // Multi-currency: do NOT combine across currencies; set currency="MULTI" and total_minor=0
    (0L, "MULTI")
  }
  (Json::object(obj).stringify(), primary_total, primary_cur)
}

///|
/// Compute stable SHA-256 digest of population rows sorted by source_key.
pub fn compute_population_digest(rows : Array[PopulationRowRecord]) -> String {
  let sorted = sort_rows_by_source_key(rows)
  let buf = StringBuilder::new()
  for r in sorted {
    buf.write_string(r.source_key)
    buf.write_char('|')
    buf.write_string(r.amount_minor.to_string())
    buf.write_char('|')
    buf.write_string(r.currency)
    buf.write_char('|')
    buf.write_string(r.stratum)
    buf.write_char('\n')
  }
  @plugin_kit.sha256_hex(@utf8.encode(buf.to_string()))
}

///|
/// Formula-injection safe CSV cell escaping (C4).
pub fn safe_csv_cell(raw : String) -> String {
  let s = raw
  let guarded = if s.length() > 0 {
    let first = s[0]
    if first == '=' || first == '+' || first == '-' || first == '@' ||
      first == '\t' || first == '\r' {
      "'" + s
    } else {
      s
    }
  } else {
    s
  }
  @plugin_kit.csv_escape(guarded)
}

///|
/// Parse simple RFC-4180 CSV (supports UTF-8 BOM and quoted fields).
pub fn parse_csv_rows(raw : String) -> Array[Array[String]] {
  let text = if raw.has_prefix("\u{feff}") {
    raw[1:].to_owned()
  } else {
    raw
  }
  let rows : Array[Array[String]] = []
  let mut row : Array[String] = []
  let mut field = StringBuilder::new()
  let mut in_quotes = false
  let chars = text.to_array()
  let n = chars.length()
  let mut i = 0
  while i < n {
    let c = chars[i]
    if in_quotes {
      if c == '"' {
        if i + 1 < n && chars[i + 1] == '"' {
          field.write_char('"')
          i = i + 2
          continue
        } else {
          in_quotes = false
          i = i + 1
          continue
        }
      } else {
        field.write_char(c)
        i = i + 1
        continue
      }
    } else if c == '"' {
      in_quotes = true
      i = i + 1
      continue
    } else if c == ',' {
      row.push(field.to_string())
      field = StringBuilder::new()
      i = i + 1
      continue
    } else if c == '\r' || c == '\n' {
      if c == '\r' && i + 1 < n && chars[i + 1] == '\n' {
        i = i + 2
      } else {
        i = i + 1
      }
      row.push(field.to_string())
      field = StringBuilder::new()
      let mut non_empty = false
      for cell in row {
        if cell.trim().to_owned() != "" {
          non_empty = true
          break
        }
      }
      if non_empty {
        rows.push(row)
      }
      row = []
      continue
    } else {
      field.write_char(c)
      i = i + 1
      continue
    }
  }
  if field.to_string() != "" || row.length() > 0 {
    row.push(field.to_string())
    let mut non_empty = false
    for cell in row {
      if cell.trim().to_owned() != "" {
        non_empty = true
        break
      }
    }
    if non_empty {
      rows.push(row)
    }
  }
  rows
}

///|
/// Parse decimal currency amount string (e.g. "12500.50") into integer minor units (1250050).
pub fn parse_amount_to_minor(raw : String) -> Int64? {
  let cleaned = raw.trim().to_owned().replace_all(old=",", new="")
  if cleaned == "" {
    return None
  }
  let mut neg = false
  let s = if cleaned.has_prefix("-") {
    neg = true
    cleaned[1:].to_owned()
  } else if cleaned.has_prefix("+") {
    cleaned[1:].to_owned()
  } else {
    cleaned
  }
  let parts : Array[String] = s.split(".").map(fn(v) { v.to_owned() }).collect()
  if parts.length() > 2 {
    return None
  }
  let whole = @string.parse_int64(if parts[0] == "" { "0" } else { parts[0] }) catch {
    _ => return None
  }
  let frac = if parts.length() == 2 {
    let f = parts[1]
    if f.length() == 0 {
      0L
    } else if f.length() == 1 {
      let d = @string.parse_int64(f) catch { _ => return None }
      d * 10L
    } else {
      let two = f[:2].to_owned()
      @string.parse_int64(two) catch { _ => return None }
    }
  } else {
    0L
  }
  let total = whole * 100L + frac
  Some(if neg { -total } else { total })
}

///|
/// Extract YYYY-MM-DD prefix from ISO timestamp or date string.
pub fn date_prefix(ts : String) -> String {
  let t = ts.trim().to_owned()
  if t.length() >= 10 {
    t[:10].to_owned()
  } else {
    t
  }
}
