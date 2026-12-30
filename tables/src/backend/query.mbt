///|
/// Resolve a field reference by exact `id`, exact `name`, or case-insensitive trimmed `name`.
pub fn resolve_field_ref(
  fields : Array[FieldDef],
  key : String,
) -> FieldDef? {
  for f in fields {
    if f.id == key {
      return Some(f)
    }
  }
  for f in fields {
    if f.name == key {
      return Some(f)
    }
  }
  let target = key.trim().to_owned().to_lower()
  if target != "" {
    for f in fields {
      if f.name.trim().to_owned().to_lower() == target {
        return Some(f)
      }
    }
  }
  None
}

///|
/// Extract the effective raw/computed JSON value for `(record, field)`.
fn effective_cell_value(record : RecordItem, field : FieldDef) -> Json? {
  if field.field_type == "formula" {
    match record.computed.get(field.id) {
      Some(Object(m)) =>
        match m.get("ok") {
          Some(True) => m.get("value")
          _ => None
        }
      _ => None
    }
  } else {
    record.cells.get(field.id)
  }
}

///|
fn is_value_empty(val : Json?) -> Bool {
  match val {
    None | Some(Null) => true
    Some(String(s)) => s.trim().to_owned() == ""
    Some(Array(arr)) => arr.is_empty()
    Some(Object(m)) => m.is_empty()
    _ => false
  }
}

///|
fn json_as_number(val : Json?) -> Double? {
  match val {
    Some(Number(n, ..)) =>
      if n.is_nan() || n.is_inf() {
        None
      } else {
        Some(n)
      }
    Some(String(s)) => @formula.parse_number_string(s.trim().to_owned())
    Some(True) => Some(1.0)
    Some(False) => Some(0.0)
    _ => None
  }
}

///|
fn format_clean_number(n : Double) -> String {
  let normalized = if n == 0.0 { 0.0 } else { n }
  if normalized.floor() == normalized &&
    normalized >= -9007199254740991.0 &&
    normalized <= 9007199254740991.0 {
    normalized.to_int64().to_string()
  } else {
    normalized.to_string()
  }
}

///|
fn round_clean(n : Double) -> Double {
  let scaled = (n * 1_000_000.0).round() / 1_000_000.0
  if scaled == 0.0 {
    0.0
  } else {
    scaled
  }
}

///|
/// Convert a record's value for `field` into a human-readable display string
/// (resolving `select`/`multi_select` IDs to labels and formula outputs to strings).
fn cell_display_text(field : FieldDef, val : Json?) -> String {
  match val {
    None | Some(Null) => ""
    Some(v) =>
      match field.field_type {
        "select" =>
          match v {
            String(s) =>
              if s == "" {
                ""
              } else {
                let labels = build_option_labels(field.config)
                labels.get(s).unwrap_or(s)
              }
            _ => ""
          }
        "multi_select" =>
          match v {
            Array(items) => {
              let labels = build_option_labels(field.config)
              let parts : Array[String] = []
              for item in items {
                match item {
                  String(s) if s != "" =>
                    parts.push(labels.get(s).unwrap_or(s))
                  _ => ()
                }
              }
              parts.join(", ")
            }
            String(s) => s
            _ => ""
          }
        "member" =>
          match v {
            Array(items) => {
              let names : Array[String] = []
              for item in items {
                match item {
                  Object(m) =>
                    match m.get("nickname") {
                      Some(String(n)) if n != "" => names.push(n)
                      _ =>
                        match m.get("userid") {
                          Some(Number(uid, ..)) =>
                            names.push(uid.to_int().to_string())
                          _ => ()
                        }
                    }
                  String(s) if s != "" => names.push(s)
                  _ => ()
                }
              }
              names.join(", ")
            }
            _ => ""
          }
        "task" =>
          match v {
            Object(m) =>
              match m.get("name") {
                Some(String(n)) if n != "" => n
                _ =>
                  match m.get("id") {
                    Some(Number(tid, ..)) => "#\{tid.to_int()}"
                    _ => ""
                  }
              }
            _ => ""
          }
        "image" => {
          let norm = normalize_image_cell(v)
          match norm {
            Array(items) => {
              let parts : Array[String] = []
              for item in items {
                match item {
                  Object(m) =>
                    match m.get("url") {
                      Some(String(u)) if u != "" => parts.push(u)
                      _ => ()
                    }
                  _ => ()
                }
              }
              parts.join(", ")
            }
            _ => ""
          }
        }
        _ =>
          match v {
            String(s) => s
            Number(n, ..) => format_clean_number(n)
            True => "true"
            False => "false"
            _ => ""
          }
      }
  }
}

///|
/// Build compact human-readable JSON value for a field in query response `records[].values`.
fn cell_human_json(field : FieldDef, val : Json?) -> Json {
  match val {
    None | Some(Null) => Json::null()
    Some(v) =>
      match field.field_type {
        "select" =>
          match v {
            String(s) =>
              if s == "" {
                Json::string("")
              } else {
                let labels = build_option_labels(field.config)
                Json::string(labels.get(s).unwrap_or(s))
              }
            _ => v
          }
        "multi_select" =>
          match v {
            Array(items) => {
              let labels = build_option_labels(field.config)
              let out : Array[Json] = []
              for item in items {
                match item {
                  String(s) if s != "" =>
                    out.push(Json::string(labels.get(s).unwrap_or(s)))
                  _ => ()
                }
              }
              Json::array(out)
            }
            _ => v
          }
        "member" =>
          match v {
            Array(items) => {
              let names : Array[Json] = []
              for item in items {
                match item {
                  Object(m) =>
                    match m.get("nickname") {
                      Some(String(n)) if n != "" => names.push(Json::string(n))
                      _ =>
                        match m.get("userid") {
                          Some(Number(uid, ..)) =>
                            names.push(Json::string(uid.to_int().to_string()))
                          _ => ()
                        }
                    }
                  String(s) if s != "" => names.push(Json::string(s))
                  _ => ()
                }
              }
              Json::array(names)
            }
            _ => Json::array([])
          }
        "task" =>
          match v {
            Object(m) => {
              let out : Map[String, Json] = Map([])
              if m.get("id") is Some(tid) {
                out["id"] = tid
              }
              if m.get("name") is Some(tname) {
                out["name"] = tname
              }
              Json::object(out)
            }
            _ => Json::null()
          }
        "image" => normalize_image_cell(v)
        _ => v
      }
  }
}

///|
fn filter_value_to_string(raw : Json?) -> String {
  match raw {
    None | Some(Null) => ""
    Some(String(s)) => s
    Some(Number(n, ..)) => format_clean_number(n)
    Some(True) => "true"
    Some(False) => "false"
    Some(other) => other.stringify()
  }
}

///|
fn eval_filter_condition(
  record : RecordItem,
  field : FieldDef,
  operator : String,
  target_val : Json?,
) -> Bool {
  let cell_val = effective_cell_value(record, field)
  let op = operator.trim().to_owned().to_lower()
  match op {
    "is_empty" => is_value_empty(cell_val)
    "is_not_empty" => !is_value_empty(cell_val)
    "eq" | "neq" => {
      let target_str = filter_value_to_string(target_val)
      let matched : Bool = match field.field_type {
        "select" =>
          match cell_val {
            Some(String(raw_id)) => {
              let label = cell_display_text(field, cell_val)
              raw_id == target_str || label == target_str
            }
            _ => target_str == ""
          }
        "multi_select" =>
          match cell_val {
            Some(Array(items)) => {
              let labels = build_option_labels(field.config)
              let mut found = false
              let full_text = cell_display_text(field, cell_val)
              if full_text == target_str {
                found = true
              } else {
                for item in items {
                  if item is String(s) {
                    let lbl = labels.get(s).unwrap_or(s)
                    if s == target_str || lbl == target_str {
                      found = true
                      break
                    }
                  }
                }
              }
              found
            }
            _ => target_str == ""
          }
        "checkbox" => {
          let cell_b = match cell_val {
            Some(True) => true
            Some(False) => false
            Some(Number(n, ..)) => n != 0.0
            Some(String(s)) => s == "true" || s == "1"
            _ => false
          }
          let target_b = match target_val {
            Some(True) => true
            Some(False) => false
            Some(Number(n, ..)) => n != 0.0
            Some(String(s)) => s.to_lower() == "true" || s == "1"
            _ => false
          }
          cell_b == target_b
        }
        _ =>
          match (json_as_number(cell_val), json_as_number(target_val)) {
            (Some(a), Some(b)) => a == b
            _ => cell_display_text(field, cell_val) == target_str
          }
      }
      if op == "eq" {
        matched
      } else {
        !matched
      }
    }
    "contains" | "not_contains" => {
      let needle = filter_value_to_string(target_val).to_lower()
      let matched = if needle == "" {
        true
      } else {
        let display = cell_display_text(field, cell_val).to_lower()
        let mut hit = display.contains(needle)
        if !hit && field.field_type == "select" {
          if cell_val is Some(String(raw_id)) {
            hit = raw_id.to_lower().contains(needle)
          }
        }
        if !hit && field.field_type == "multi_select" {
          if cell_val is Some(Array(items)) {
            for item in items {
              if item is String(s) && s.to_lower().contains(needle) {
                hit = true
                break
              }
            }
          }
        }
        if !hit && field.field_type == "image" {
          if cell_val is Some(v) {
            if normalize_image_cell(v) is Array(items) {
              for item in items {
                if item is Object(m) {
                  if m.get("name") is Some(String(nm)) &&
                    nm.to_lower().contains(needle) {
                    hit = true
                    break
                  }
                }
              }
            }
          }
        }
        hit
      }
      if op == "contains" {
        matched
      } else {
        !matched
      }
    }
    "gt" | "gte" | "lt" | "lte" => {
      if is_value_empty(cell_val) {
        return false
      }
      match (json_as_number(cell_val), json_as_number(target_val)) {
        (Some(a), Some(b)) =>
          match op {
            "gt" => a > b
            "gte" => a >= b
            "lt" => a < b
            _ => a <= b
          }
        _ => {
          let a = cell_display_text(field, cell_val)
          let b = filter_value_to_string(target_val)
          let cmp = a.compare(b)
          match op {
            "gt" => cmp > 0
            "gte" => cmp >= 0
            "lt" => cmp < 0
            _ => cmp <= 0
          }
        }
      }
    }
    _ => true
  }
}

///|
fn record_matches_keyword(
  record : RecordItem,
  fields : Array[FieldDef],
  keyword_lower : String,
) -> Bool {
  for f in fields {
    let val = effective_cell_value(record, f)
    if cell_display_text(f, val).to_lower().contains(keyword_lower) {
      return true
    }
    if f.field_type == "image" {
      if val is Some(v) && normalize_image_cell(v) is Array(items) {
        for item in items {
          if item is Object(m) {
            if m.get("name") is Some(String(nm)) &&
              nm.to_lower().contains(keyword_lower) {
              return true
            }
          }
        }
      }
    }
  }
  false
}

///|
fn compare_records_by_field(
  a : RecordItem,
  b : RecordItem,
  field : FieldDef,
  desc : Bool,
) -> Int {
  let va = effective_cell_value(a, field)
  let vb = effective_cell_value(b, field)
  let ea = is_value_empty(va)
  let eb = is_value_empty(vb)
  if ea && eb {
    return 0
  }
  // Keep empty values at the end regardless of asc/desc
  if ea {
    return 1
  }
  if eb {
    return -1
  }
  let raw_cmp = match (json_as_number(va), json_as_number(vb)) {
    (Some(na), Some(nb)) =>
      if na < nb {
        -1
      } else if na > nb {
        1
      } else {
        0
      }
    _ => cell_display_text(field, va).compare(cell_display_text(field, vb))
  }
  if desc {
    -raw_cmp
  } else {
    raw_cmp
  }
}

///|
fn sort_records_with_specs(
  records : Array[RecordItem],
  sorts : Array[(FieldDef, Bool)],
) -> Array[RecordItem] {
  if sorts.is_empty() || records.length() <= 1 {
    return records
  }
  let indexed : Array[(Int, RecordItem)] = []
  for i, r in records {
    indexed.push((i, r))
  }
  indexed.sort_by((lhs, rhs) => {
    for spec in sorts {
      let c = compare_records_by_field(lhs.1, rhs.1, spec.0, spec.1)
      if c != 0 {
        return c
      }
    }
    lhs.0.compare(rhs.0)
  })
  indexed.map(pair => pair.1)
}

///|
priv struct AggSpec {
  field : FieldDef
  op : String
  key : String
}

///|
fn compute_aggregations(
  records : Array[RecordItem],
  specs : Array[AggSpec],
) -> Json {
  let out : Map[String, Json] = Map([])
  for spec in specs {
    match spec.op {
      "sum" => {
        let mut total = 0.0
        for rec in records {
          let val = effective_cell_value(rec, spec.field)
          if json_as_number(val) is Some(n) {
            total += n
          }
        }
        out[spec.key] = Json::number(round_clean(total))
      }
      "avg" => {
        let mut total = 0.0
        let mut cnt = 0
        for rec in records {
          let val = effective_cell_value(rec, spec.field)
          if json_as_number(val) is Some(n) {
            total += n
            cnt += 1
          }
        }
        if cnt == 0 {
          out[spec.key] = Json::null()
        } else {
          out[spec.key] = Json::number(round_clean(total / cnt.to_double()))
        }
      }
      "min" => {
        let mut best : Double? = None
        for rec in records {
          let val = effective_cell_value(rec, spec.field)
          if json_as_number(val) is Some(n) {
            best = match best {
              None => Some(n)
              Some(cur) => Some(if n < cur { n } else { cur })
            }
          }
        }
        match best {
          Some(v) => out[spec.key] = Json::number(round_clean(v))
          None => out[spec.key] = Json::null()
        }
      }
      "max" => {
        let mut best : Double? = None
        for rec in records {
          let val = effective_cell_value(rec, spec.field)
          if json_as_number(val) is Some(n) {
            best = match best {
              None => Some(n)
              Some(cur) => Some(if n > cur { n } else { cur })
            }
          }
        }
        match best {
          Some(v) => out[spec.key] = Json::number(round_clean(v))
          None => out[spec.key] = Json::null()
        }
      }
      "count" => {
        let mut cnt = 0
        for rec in records {
          let val = effective_cell_value(rec, spec.field)
          if !is_value_empty(val) {
            cnt += 1
          }
        }
        out[spec.key] = Json::number(cnt.to_double())
      }
      "empty" => {
        let mut cnt = 0
        for rec in records {
          let val = effective_cell_value(rec, spec.field)
          if is_value_empty(val) {
            cnt += 1
          }
        }
        out[spec.key] = Json::number(cnt.to_double())
      }
      _ => ()
    }
  }
  Json::object(out)
}

///|
/// Execute `POST /api/tables/:id/query` over pre-evaluated table records.
pub fn execute_table_query(
  table : TableInfo,
  fields : Array[FieldDef],
  records : Array[RecordItem],
  body : Map[String, Json],
) -> Json raise ApiFail {
  let total = records.length()

  // Parse keyword
  let keyword = match body.get("keyword") {
    Some(String(s)) => s.trim().to_owned().to_lower()
    _ => ""
  }

  // Parse filters
  let filters : Array[(FieldDef, String, Json?)] = []
  if body.get("filters") is Some(Array(raw_filters)) {
    for rf in raw_filters {
      match rf {
        Object(fm) => {
          let fref = match fm.get("field") {
            Some(String(s)) if s.trim().to_owned() != "" => s
            _ =>
              match fm.get("field_id") {
                Some(String(s)) if s.trim().to_owned() != "" => s
                _ =>
                  raise BadRequest(
                    "INVALID_FILTER",
                    "Each filter requires a non-empty 'field'",
                  )
              }
          }
          let field = match resolve_field_ref(fields, fref) {
            Some(f) => f
            None =>
              raise BadRequest(
                "UNKNOWN_FIELD",
                "Unknown filter field: \{fref}",
              )
          }
          let op = match fm.get("operator") {
            Some(String(s)) if s.trim().to_owned() != "" =>
              s.trim().to_owned().to_lower()
            _ => "eq"
          }
          let valid_op = match op {
            "eq"
            | "neq"
            | "contains"
            | "not_contains"
            | "gt"
            | "gte"
            | "lt"
            | "lte"
            | "is_empty"
            | "is_not_empty" => true
            _ => false
          }
          if !valid_op {
            raise BadRequest("INVALID_OPERATOR", "Unsupported filter operator: \{op}")
          }
          filters.push((field, op, fm.get("value")))
        }
        _ => ()
      }
    }
  }

  // Parse sort (single object `{ field, direction }` or optional array)
  let sorts : Array[(FieldDef, Bool)] = []
  let parse_sort_obj = (sm : Map[String, Json]) => {
    let fref = match sm.get("field") {
      Some(String(s)) if s.trim().to_owned() != "" => s
      _ =>
        match sm.get("field_id") {
          Some(String(s)) if s.trim().to_owned() != "" => s
          _ =>
            raise BadRequest("INVALID_SORT", "Sort requires a non-empty 'field'")
        }
    }
    let field = match resolve_field_ref(fields, fref) {
      Some(f) => f
      None => raise BadRequest("UNKNOWN_FIELD", "Unknown sort field: \{fref}")
    }
    let desc = match sm.get("direction") {
      Some(String(d)) => d.trim().to_owned().to_lower() == "desc"
      _ => false
    }
    sorts.push((field, desc))
  }
  match body.get("sort") {
    Some(Object(sm)) => parse_sort_obj(sm)
    Some(Array(arr)) =>
      for item in arr {
        if item is Object(sm) {
          parse_sort_obj(sm)
        }
      }
    _ => ()
  }

  // Parse group_by
  let group_field : FieldDef? = match body.get("group_by") {
    Some(String(gref)) if gref.trim().to_owned() != "" =>
      match resolve_field_ref(fields, gref) {
        Some(f) => Some(f)
        None =>
          raise BadRequest("UNKNOWN_FIELD", "Unknown group_by field: \{gref}")
      }
    _ => None
  }

  // Parse aggregations
  let agg_specs : Array[AggSpec] = []
  if body.get("aggregations") is Some(Array(raw_aggs)) {
    for ra in raw_aggs {
      match ra {
        Object(am) => {
          let fref = match am.get("field") {
            Some(String(s)) if s.trim().to_owned() != "" => s
            _ =>
              raise BadRequest(
                "INVALID_AGGREGATION",
                "Each aggregation requires a non-empty 'field'",
              )
          }
          let field = match resolve_field_ref(fields, fref) {
            Some(f) => f
            None =>
              raise BadRequest(
                "UNKNOWN_FIELD",
                "Unknown aggregation field: \{fref}",
              )
          }
          let op = match am.get("op") {
            Some(String(s)) if s.trim().to_owned() != "" =>
              s.trim().to_owned().to_lower()
            _ =>
              raise BadRequest(
                "INVALID_AGGREGATION",
                "Each aggregation requires an 'op'",
              )
          }
          let valid_agg = match op {
            "sum" | "avg" | "min" | "max" | "count" | "empty" => true
            _ => false
          }
          if !valid_agg {
            raise BadRequest(
              "INVALID_AGGREGATION",
              "Unsupported aggregation op: \{op}",
            )
          }
          agg_specs.push({ field, op, key: "\{field.name}.\{op}" })
        }
        _ => ()
      }
    }
  }

  // Parse pagination & include_records
  let limit = match body.get("limit") {
    Some(Number(n, ..)) => {
      let v = n.to_int()
      if v <= 0 {
        50
      } else if v > 500 {
        500
      } else {
        v
      }
    }
    _ => 50
  }
  let offset = match body.get("offset") {
    Some(Number(n, ..)) => {
      let v = n.to_int()
      if v < 0 { 0 } else { v }
    }
    _ => 0
  }
  let include_records = match body.get("include_records") {
    Some(False) => false
    _ => true
  }

  // Filter records
  let matched_records : Array[RecordItem] = []
  for rec in records {
    if keyword != "" && !record_matches_keyword(rec, fields, keyword) {
      continue
    }
    let mut ok = true
    for flt in filters {
      if !eval_filter_condition(rec, flt.0, flt.1, flt.2) {
        ok = false
        break
      }
    }
    if ok {
      matched_records.push(rec)
    }
  }

  // Sort matched records
  let sorted_records = sort_records_with_specs(matched_records, sorts)
  let matched = sorted_records.length()

  // Compute global aggregations over ALL matched records
  let agg_json = compute_aggregations(sorted_records, agg_specs)

  // Compute groups over ALL matched records
  let groups_json : Array[Json] = []
  if group_field is Some(gf) {
    let group_order : Array[String] = []
    let group_buckets : Map[String, Array[RecordItem]] = Map([])
    for rec in sorted_records {
      let key = cell_display_text(gf, effective_cell_value(rec, gf))
      match group_buckets.get(key) {
        Some(bucket) => bucket.push(rec)
        None => {
          group_order.push(key)
          group_buckets[key] = [rec]
        }
      }
    }
    for key in group_order {
      let bucket = group_buckets.get(key).unwrap_or([])
      let gobj : Map[String, Json] = Map([])
      gobj["key"] = Json::string(key)
      gobj["count"] = Json::number(bucket.length().to_double())
      gobj["aggregations"] = compute_aggregations(bucket, agg_specs)
      groups_json.push(Json::object(gobj))
    }
  }

  // Build paginated human-readable records
  let out_records : Array[Json] = []
  if include_records && offset < matched {
    let end_idx = if offset + limit < matched { offset + limit } else { matched }
    for i in offset..<end_idx {
      let rec = sorted_records[i]
      let values : Map[String, Json] = Map([])
      for f in fields {
        let val = effective_cell_value(rec, f)
        values[f.name] = cell_human_json(f, val)
      }
      let robj : Map[String, Json] = Map([])
      robj["id"] = Json::string(rec.id)
      robj["version"] = Json::number(rec.version.to_double())
      robj["values"] = Json::object(values)
      out_records.push(Json::object(robj))
    }
  }

  let tbl_summary : Map[String, Json] = Map([])
  tbl_summary["id"] = Json::string(table.id)
  tbl_summary["name"] = Json::string(table.name)

  let data : Map[String, Json] = Map([])
  data["table"] = Json::object(tbl_summary)
  data["total"] = Json::number(total.to_double())
  data["matched"] = Json::number(matched.to_double())
  data["aggregations"] = agg_json
  data["groups"] = Json::array(groups_json)
  data["records"] = Json::array(out_records)
  Json::object(data)
}

///|
/// Apply a saved view's `filters` and `sorts` (if `view_id` matches a view in `views`)
/// to records for public read-only sharing.
pub fn apply_view_filters_and_sorts(
  fields : Array[FieldDef],
  records : Array[RecordItem],
  views : Json,
  view_id : String,
) -> Array[RecordItem] {
  if view_id == "" {
    return records
  }
  let target_view : Map[String, Json]? = match views {
    Array(arr) => {
      let mut found : Map[String, Json]? = None
      for item in arr {
        if item is Object(vm) {
          if vm.get("id") is Some(String(id)) && id == view_id {
            found = Some(vm)
            break
          }
        }
      }
      found
    }
    _ => None
  }
  let vm = match target_view {
    Some(m) => m
    None => return records
  }

  let filters : Array[(FieldDef, String, Json?)] = []
  if vm.get("filters") is Some(Array(raw_filters)) {
    for rf in raw_filters {
      if rf is Object(fm) {
        let fref = match fm.get("field_id") {
          Some(String(s)) if s != "" => s
          _ =>
            match fm.get("field") {
              Some(String(s)) if s != "" => s
              _ => continue
            }
        }
        if resolve_field_ref(fields, fref) is Some(field) {
          let op = match fm.get("operator") {
            Some(String(s)) if s != "" => s
            _ => "eq"
          }
          filters.push((field, op, fm.get("value")))
        }
      }
    }
  }

  let filtered : Array[RecordItem] = []
  for rec in records {
    let mut ok = true
    for flt in filters {
      if !eval_filter_condition(rec, flt.0, flt.1, flt.2) {
        ok = false
        break
      }
    }
    if ok {
      filtered.push(rec)
    }
  }

  let sorts : Array[(FieldDef, Bool)] = []
  if vm.get("sorts") is Some(Array(raw_sorts)) {
    for rs in raw_sorts {
      if rs is Object(sm) {
        let fref = match sm.get("field_id") {
          Some(String(s)) if s != "" => s
          _ =>
            match sm.get("field") {
              Some(String(s)) if s != "" => s
              _ => continue
            }
        }
        if resolve_field_ref(fields, fref) is Some(field) {
          let desc = match sm.get("direction") {
            Some(String(d)) => d.to_lower() == "desc"
            _ => false
          }
          sorts.push((field, desc))
        }
      }
    }
  }

  sort_records_with_specs(filtered, sorts)
}

///|
/// Strip internal user emails (and any sensitive member keys) from records for public share output.
pub fn sanitize_record_for_public(
  fields : Array[FieldDef],
  rec : RecordItem,
) -> Json {
  let member_field_ids : Map[String, Bool] = Map([])
  for f in fields {
    if f.field_type == "member" {
      member_field_ids[f.id] = true
    }
  }
  if member_field_ids.is_empty() {
    return rec.to_json()
  }
  let clean_cells : Map[String, Json] = Map([])
  for k, v in rec.cells {
    if member_field_ids.contains(k) {
      match v {
        Array(items) => {
          let sanitized : Array[Json] = []
          for item in items {
            match item {
              Object(mm) => {
                let safe_m : Map[String, Json] = Map([])
                if mm.get("userid") is Some(uid) {
                  safe_m["userid"] = uid
                }
                if mm.get("nickname") is Some(nick) {
                  safe_m["nickname"] = nick
                }
                if mm.get("userimg") is Some(img) {
                  safe_m["userimg"] = img
                }
                sanitized.push(Json::object(safe_m))
              }
              other => sanitized.push(other)
            }
          }
          clean_cells[k] = Json::array(sanitized)
        }
        other => clean_cells[k] = other
      }
    } else {
      clean_cells[k] = v
    }
  }
  let sanitized_rec : RecordItem = { ..rec, cells: clean_cells }
  sanitized_rec.to_json()
}
