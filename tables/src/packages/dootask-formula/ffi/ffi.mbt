///|
fn parse_string_map_json(
  json_str : String,
  label : String,
) -> Result[Map[String, String], @formula.FormulaError] {
  let parsed = @json.parse(json_str) catch {
    err => return Err(@formula.TypeError("Invalid \{label} JSON: \{err}"))
  }
  match parsed {
    Object(map) => {
      let out : Map[String, String] = Map([])
      for k, v in map {
        match v {
          String(s) => out[k] = s
          _ =>
            return Err(
              @formula.TypeError(
                "\{label} entry '\{k}' must be a formula string",
              ),
            )
        }
      }
      Ok(out)
    }
    _ => Err(@formula.TypeError("\{label} JSON must be an object"))
  }
}

///|
fn parse_string_array_json(
  json_str : String,
  label : String,
) -> Result[Array[String], @formula.FormulaError] {
  let parsed = @json.parse(json_str) catch {
    err => return Err(@formula.TypeError("Invalid \{label} JSON: \{err}"))
  }
  match parsed {
    Array(items) => {
      let out : Array[String] = []
      for item in items {
        match item {
          String(s) => out.push(s)
          _ =>
            return Err(
              @formula.TypeError("\{label} array items must be strings"),
            )
        }
      }
      Ok(out)
    }
    _ => Err(@formula.TypeError("\{label} JSON must be an array of strings"))
  }
}

///|
fn error_envelope_json(err : @formula.FormulaError) -> String {
  let obj : Map[String, Json] = Map([])
  obj["ok"] = Json::boolean(false)
  obj["error"] = err.to_json()
  Json::object(obj).stringify()
}

///|
/// Evaluate a single formula expression against a JSON object row and epoch ms.
/// Returns `{"ok": true, "value": ...}` or `{"ok": false, "error": {...}}`.
#export_name("eval_formula_json")
pub fn eval_formula_json(
  expr : String,
  row_json : String,
  now_ms : Double,
) -> String {
  let row = match @formula.row_from_json(row_json) {
    Ok(r) => r
    Err(e) => return error_envelope_json(e)
  }
  let val = @formula.eval_formula(expr, row, now_ms.to_int64())
  match val {
    Err(e) => error_envelope_json(e)
    _ => {
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      obj["value"] = val.to_json()
      Json::object(obj).stringify()
    }
  }
}

///|
/// Evaluate a map of formula columns (`field -> expr`) against a row JSON object
/// in topological dependency order (`A -> B -> C` cascading recalculation).
/// Returns `{"ok": bool, "values": {...}, "errors": {...}}`.
#export_name("eval_row_json")
pub fn eval_row_json(
  formulas_json : String,
  row_json : String,
  now_ms : Double,
) -> String {
  let formulas = match parse_string_map_json(formulas_json, "formulas") {
    Ok(f) => f
    Err(e) => return error_envelope_json(e)
  }
  let row = match @formula.row_from_json(row_json) {
    Ok(r) => r
    Err(e) => return error_envelope_json(e)
  }
  let evaluated = @formula.evaluate_row(formulas, row, now_ms.to_int64())
  let values_obj : Map[String, Json] = Map([])
  let errors_obj : Map[String, Json] = Map([])
  for k, v in evaluated {
    match v {
      Err(e) => {
        values_obj[k] = Json::null()
        errors_obj[k] = e.to_json()
      }
      _ => values_obj[k] = v.to_json()
    }
  }
  let res : Map[String, Json] = Map([])
  res["ok"] = Json::boolean(errors_obj.is_empty())
  res["values"] = Json::object(values_obj)
  res["errors"] = Json::object(errors_obj)
  Json::object(res).stringify()
}

///|
/// Validate a formula statically against a JSON array of available field names.
/// Returns `{"valid": bool, "errors": [...], "dependencies": [...]}`.
#export_name("validate_formula_json")
pub fn validate_formula_json(expr : String, fields_json : String) -> String {
  let fields = match parse_string_array_json(fields_json, "fields") {
    Ok(f) => f
    Err(e) => {
      let obj : Map[String, Json] = Map([])
      obj["valid"] = Json::boolean(false)
      obj["errors"] = Json::array([e.to_json()])
      obj["dependencies"] = Json::array([])
      return Json::object(obj).stringify()
    }
  }
  @formula.validate_formula(expr, fields).to_json().stringify()
}

///|
/// Check formula definitions for circular dependencies and compute topological
/// evaluation order.
/// Returns `{"ok": true, "order": [...]}` or `{"ok": false, "error": {...}}`.
#export_name("check_cycles_json")
pub fn check_cycles_json(formulas_json : String) -> String {
  let formulas = match parse_string_map_json(formulas_json, "formulas") {
    Ok(f) => f
    Err(e) => return error_envelope_json(e)
  }
  match @formula.topological_order(formulas) {
    Ok(order) => {
      let arr : Array[Json] = []
      for field in order {
        arr.push(Json::string(field))
      }
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      obj["order"] = Json::array(arr)
      Json::object(obj).stringify()
    }
    Err(e) => error_envelope_json(e)
  }
}

///|
/// List all built-in functions with metadata (name, category, signature,
/// description) for formula editor autocomplete.
#export_name("list_functions_json")
pub fn list_functions_json() -> String {
  let metas = @formula.list_functions()
  let arr : Array[Json] = []
  for m in metas {
    arr.push(m.to_json())
  }
  Json::array(arr).stringify()
}
