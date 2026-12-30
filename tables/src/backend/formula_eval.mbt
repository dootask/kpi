///|
/// Extract the `expression` string from a formula field's `config` JSON.
pub fn extract_formula_expression(config : Json) -> String {
  match config {
    Object(m) =>
      match m.get("expression") {
        Some(String(s)) => s
        _ => ""
      }
    _ => ""
  }
}

///|
/// Build option id -> label lookup map for a `select` or `multi_select` field.
pub fn build_option_labels(config : Json) -> Map[String, String] {
  let labels : Map[String, String] = Map([])
  match config {
    Object(m) =>
      match m.get("options") {
        Some(Array(opts)) =>
          for opt in opts {
            match opt {
              Object(om) => {
                let id = match om.get("id") {
                  Some(String(s)) => s
                  _ => ""
                }
                let label = match om.get("label") {
                  Some(String(s)) => s
                  _ => ""
                }
                if id != "" && label != "" {
                  labels[id] = label
                }
              }
              _ => ()
            }
          }
        _ => ()
      }
    _ => ()
  }
  labels
}

///|
/// Convert a single stored cell JSON value into a `@formula.Value` based on field type.
fn cell_to_formula_value(field : FieldDef, raw : Json?) -> @formula.Value {
  match raw {
    None | Some(Null) => @formula.Empty
    Some(val) =>
      match field.field_type {
        "number" =>
          match val {
            Number(n, ..) => @formula.Num(n)
            String(s) =>
              match @formula.parse_number_string(s) {
                Some(n) => @formula.Num(n)
                None => if s == "" { @formula.Empty } else { @formula.Str(s) }
              }
            True => @formula.Num(1.0)
            False => @formula.Num(0.0)
            _ => @formula.Empty
          }
        "checkbox" =>
          match val {
            True => @formula.Bool(true)
            False => @formula.Bool(false)
            Number(n, ..) => @formula.Bool(n != 0.0)
            String(s) => @formula.Bool(s == "true" || s == "1")
            _ => @formula.Bool(false)
          }
        "select" =>
          match val {
            String(s) =>
              if s == "" {
                @formula.Empty
              } else {
                let labels = build_option_labels(field.config)
                match labels.get(s) {
                  Some(label) => @formula.Str(label)
                  None => @formula.Str(s)
                }
              }
            _ => @formula.Value::from_json(val)
          }
        "multi_select" =>
          match val {
            Array(items) => {
              let labels = build_option_labels(field.config)
              let parts : Array[String] = []
              for item in items {
                match item {
                  String(s) =>
                    if s != "" {
                      parts.push(labels.get(s).unwrap_or(s))
                    }
                  _ => ()
                }
              }
              if parts.is_empty() {
                @formula.Empty
              } else {
                @formula.Str(parts.join(", "))
              }
            }
            String(s) => if s == "" { @formula.Empty } else { @formula.Str(s) }
            _ => @formula.Empty
          }
        "member" =>
          match val {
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
              if names.is_empty() {
                @formula.Empty
              } else {
                @formula.Str(names.join(", "))
              }
            }
            _ => @formula.Empty
          }
        "task" =>
          match val {
            Object(m) =>
              match m.get("name") {
                Some(String(n)) if n != "" => @formula.Str(n)
                _ =>
                  match m.get("id") {
                    Some(Number(tid, ..)) =>
                      @formula.Str("#\{tid.to_int()}")
                    _ => @formula.Empty
                  }
              }
            _ => @formula.Empty
          }
        "image" => {
          let normalized = normalize_image_cell(val)
          match normalized {
            Array(items) => {
              let urls : Array[String] = []
              for item in items {
                match item {
                  Object(m) =>
                    match m.get("url") {
                      Some(String(u)) if u != "" => urls.push(u)
                      _ => ()
                    }
                  _ => ()
                }
              }
              if urls.is_empty() {
                @formula.Empty
              } else {
                @formula.Str(urls.join(", "))
              }
            }
            _ => @formula.Empty
          }
        }
        _ =>
          // text, url, date, etc.
          match val {
            String(s) => if s == "" { @formula.Empty } else { @formula.Str(s) }
            _ => @formula.Value::from_json(val)
          }
      }
  }
}

///|
/// Convert a `@formula.Value` to the API contract's computed cell envelope:
/// `{ "ok": true, "value": ... }` or `{ "ok": false, "error": { "code": ..., "message": ... } }`.
pub fn formula_value_to_computed_json(val : @formula.Value) -> Json {
  match val {
    @formula.Empty => {
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      obj["value"] = Json::null()
      Json::object(obj)
    }
    @formula.Num(n) =>
      if n.is_nan() || n.is_inf() {
        let err_obj : Map[String, Json] = Map([])
        err_obj["code"] = Json::string("TYPE_ERROR")
        err_obj["message"] = Json::string("Non-finite numeric result")
        let obj : Map[String, Json] = Map([])
        obj["ok"] = Json::boolean(false)
        obj["error"] = Json::object(err_obj)
        Json::object(obj)
      } else {
        let normalized = if n == 0.0 { 0.0 } else { n }
        let obj : Map[String, Json] = Map([])
        obj["ok"] = Json::boolean(true)
        obj["value"] = Json::number(normalized)
        Json::object(obj)
      }
    @formula.Str(s) => {
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      obj["value"] = Json::string(s)
      Json::object(obj)
    }
    @formula.Bool(b) => {
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      obj["value"] = Json::boolean(b)
      Json::object(obj)
    }
    @formula.Err(e) => {
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(false)
      obj["error"] = e.to_json()
      Json::object(obj)
    }
  }
}

///|
/// Evaluate all formula fields for a record's `cells` using `@formula.evaluate_row`.
/// Returns `computed` map keyed by `field_id`.
pub fn evaluate_record_formulas(
  fields : Array[FieldDef],
  cells : Map[String, Json],
  now_ms : Int64,
) -> Map[String, Json] {
  let formula_map : Map[String, String] = Map([])
  let formula_fields : Array[FieldDef] = []
  let row_values : Map[String, @formula.Value] = Map([])

  for f in fields {
    if f.field_type == "formula" {
      let expr = extract_formula_expression(f.config)
      if expr.trim().to_owned() != "" {
        formula_map[f.name] = expr
      }
      formula_fields.push(f)
    } else {
      row_values[f.name] = cell_to_formula_value(f, cells.get(f.id))
    }
  }

  let computed : Map[String, Json] = Map([])
  if formula_fields.is_empty() {
    return computed
  }

  let evaluated = @formula.evaluate_row(formula_map, row_values, now_ms)
  for f in formula_fields {
    let expr = extract_formula_expression(f.config)
    if expr.trim().to_owned() == "" {
      computed[f.id] = formula_value_to_computed_json(@formula.Empty)
    } else {
      let val = evaluated.get(f.name).unwrap_or(@formula.Empty)
      computed[f.id] = formula_value_to_computed_json(val)
    }
  }
  computed
}

///|
/// Validate a single formula field and check the full table's formula dependency graph for cycles.
/// Returns `Ok(())` when valid, or `Err((code, message))` on syntax/field/function/cycle errors.
pub fn validate_table_formula(
  fields : Array[FieldDef],
  target_name : String,
  expression : String,
  exclude_field_id? : String,
) -> Result[Unit, (String, String)] {
  let trimmed = expression.trim().to_owned()
  if trimmed == "" {
    return Err(("INVALID_FORMULA", "Formula expression cannot be empty"))
  }

  let available_names : Array[String] = []
  let formula_map : Map[String, String] = Map([])

  for f in fields {
    if exclude_field_id is Some(ex_id) && f.id == ex_id {
      continue
    }
    available_names.push(f.name)
    if f.field_type == "formula" {
      let expr = extract_formula_expression(f.config).trim().to_owned()
      if expr != "" {
        formula_map[f.name] = expr
      }
    }
  }
  if !available_names.contains(target_name) {
    available_names.push(target_name)
  }
  formula_map[target_name] = trimmed

  let validation = @formula.validate_formula(trimmed, available_names)
  if !validation.valid {
    let first = validation.errors[0]
    return Err((first.code(), first.message()))
  }

  match @formula.topological_order(formula_map) {
    Ok(_) => Ok(())
    Err(e) => Err((e.code(), e.message()))
  }
}

///|
/// Extract linked_task_id from cells if any `task` field has an object with numeric `id`.
pub fn extract_linked_task_id(
  fields : Array[FieldDef],
  cells : Map[String, Json],
) -> Int32? {
  for f in fields {
    if f.field_type == "task" {
      match cells.get(f.id) {
        Some(Object(m)) =>
          match m.get("id") {
            Some(Number(n, ..)) => return Some(n.to_int())
            _ => ()
          }
        Some(Null) => return Some(0)
        _ => ()
      }
    }
  }
  None
}
