///|
/// Structured error type for formula lexing, parsing, validation, DAG analysis,
/// and runtime evaluation.
#derive(Eq, Debug)
pub(all) enum FormulaError {
  SyntaxError(Int32, String)
  UnknownField(String)
  UnknownFunc(String)
  TypeError(String)
  DivByZero
  CircularRef(Array[String])
  ArityError(String, String, Int32)
}

///|
pub impl Show for FormulaError with fn output(self, logger) {
  logger.write_string(self.message())
}

///|
/// Return a stable machine-readable error code string.
pub fn FormulaError::code(self : FormulaError) -> String {
  match self {
    SyntaxError(_, _) => "SYNTAX_ERROR"
    UnknownField(_) => "UNKNOWN_FIELD"
    UnknownFunc(_) => "UNKNOWN_FUNC"
    TypeError(_) => "TYPE_ERROR"
    DivByZero => "DIV_BY_ZERO"
    CircularRef(_) => "CIRCULAR_REF"
    ArityError(_, _, _) => "ARITY_ERROR"
  }
}

///|
/// Return a human-readable error message.
pub fn FormulaError::message(self : FormulaError) -> String {
  match self {
    SyntaxError(pos, msg) => "Syntax error at position \{pos}: \{msg}"
    UnknownField(name) => "Unknown field: {\{name}}"
    UnknownFunc(name) => "Unknown function: \{name}"
    TypeError(msg) => "Type error: \{msg}"
    DivByZero => "Division by zero"
    CircularRef(cycle) => {
      let joined = cycle.join(" -> ")
      "Circular reference detected: \{joined}"
    }
    ArityError(func, expected, got) =>
      "Function \{func} expects \{expected} argument(s), got \{got}"
  }
}

///|
/// Return the character offset for syntax errors, if available.
pub fn FormulaError::pos(self : FormulaError) -> Int32? {
  match self {
    SyntaxError(pos, _) => Some(pos)
    _ => None
  }
}

///|
/// Convert a `FormulaError` to structured JSON.
pub fn FormulaError::to_json(self : FormulaError) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["code"] = Json::string(self.code())
  obj["message"] = Json::string(self.message())
  match self {
    SyntaxError(pos, msg) => {
      obj["pos"] = Json::number(pos.to_double())
      obj["detail"] = Json::string(msg)
    }
    UnknownField(name) => obj["field"] = Json::string(name)
    UnknownFunc(name) => obj["func"] = Json::string(name)
    TypeError(_) => ()
    DivByZero => ()
    CircularRef(cycle) => {
      let arr : Array[Json] = []
      for item in cycle {
        arr.push(Json::string(item))
      }
      obj["cycle"] = Json::array(arr)
    }
    ArityError(func, expected, got) => {
      obj["func"] = Json::string(func)
      obj["expected"] = Json::string(expected)
      obj["got"] = Json::number(got.to_double())
    }
  }
  Json::object(obj)
}

///|
pub impl ToJson for FormulaError with fn to_json(self) {
  FormulaError::to_json(self)
}

///|
/// Runtime value of a spreadsheet/Bitable cell or formula expression.
#derive(Debug)
pub(all) enum Value {
  Empty
  Num(Double)
  Str(String)
  Bool(Bool)
  Err(FormulaError)
}

///|
pub impl Show for Value with fn output(self, logger) {
  match self {
    Empty => logger.write_string("Empty")
    Num(n) => logger.write_string("Num(\{n})")
    Str(s) => logger.write_string("Str(\{s.escape()})")
    Bool(b) => logger.write_string("Bool(\{b})")
    Err(e) => logger.write_string("Err(\{e.message()})")
  }
}

///|
pub impl Eq for Value with fn equal(self, other) {
  match (self, other) {
    (Empty, Empty) => true
    (Num(a), Num(b)) => a == b
    (Str(a), Str(b)) => a == b
    (Bool(a), Bool(b)) => a == b
    (Err(a), Err(b)) => a == b
    _ => false
  }
}

///|
/// Convert a `Value` to JSON.
pub fn Value::to_json(self : Value) -> Json {
  match self {
    Empty => Json::null()
    Num(n) =>
      if n.is_nan() || n.is_inf() {
        let obj : Map[String, Json] = Map([])
        obj["error"] = FormulaError::TypeError("Non-finite number").to_json()
        Json::object(obj)
      } else {
        let normalized = if n == 0.0 { 0.0 } else { n }
        Json::number(normalized)
      }
    Str(s) => Json::string(s)
    Bool(b) => Json::boolean(b)
    Err(e) => {
      let obj : Map[String, Json] = Map([])
      obj["error"] = e.to_json()
      Json::object(obj)
    }
  }
}

///|
pub impl ToJson for Value with fn to_json(self) {
  Value::to_json(self)
}

///|
/// Convert a `Json` value into a formula `Value`.
pub fn Value::from_json(json : Json) -> Value {
  match json {
    Null => Empty
    True => Bool(true)
    False => Bool(false)
    Number(n, ..) => Num(n)
    String(s) => Str(s)
    _ => Str(json.stringify())
  }
}

///|
/// Parse a JSON object string into a row map of `String -> Value`.
pub fn row_from_json(
  json_str : String,
) -> Result[Map[String, Value], FormulaError] {
  let parsed = @json.parse(json_str) catch {
    err => return Err(TypeError("Invalid row JSON: \{err}"))
  }
  match parsed {
    Object(map) => {
      let row : Map[String, Value] = Map([])
      for k, v in map {
        row[k] = Value::from_json(v)
      }
      Ok(row)
    }
    _ => Err(TypeError("Row JSON must be a JSON object"))
  }
}

///|
/// Format a numeric double cleanly for string conversion (e.g. 42.0 -> "42").
pub fn format_number(n : Double) -> String {
  if n.is_nan() {
    return "NaN"
  }
  if n.is_pos_inf() {
    return "Infinity"
  }
  if n.is_neg_inf() {
    return "-Infinity"
  }
  let v = if n == 0.0 { 0.0 } else { n }
  if v == v.trunc() && v.abs() < 1.0e15 {
    v.to_int64().to_string()
  } else {
    v.to_string()
  }
}

///|
/// Convert a `Value` to its display string (for `&`, `CONCAT`, `TEXT`, etc.).
pub fn Value::to_display_string(self : Value) -> String {
  match self {
    Empty => ""
    Num(n) => format_number(n)
    Str(s) => s
    Bool(true) => "TRUE"
    Bool(false) => "FALSE"
    Err(e) => "#ERROR: \{e.message()}"
  }
}

///|
/// Parse a string into a `Double`, handling whitespace, commas, and trailing `%`.
pub fn parse_number_string(raw : String) -> Double? {
  let trimmed = raw.trim().to_owned()
  if trimmed.length() == 0 {
    return None
  }
  let mut is_percent = false
  let clean_buf = StringBuilder()
  let chars = trimmed.to_array()
  let len = chars.length()
  let mut end = len
  if end > 0 && chars[end - 1] == '%' {
    is_percent = true
    end = end - 1
  }
  for i = 0; i < end; i = i + 1 {
    let c = chars[i]
    if c == ',' {
      continue
    }
    clean_buf.write_char(c)
  }
  let clean = clean_buf.to_string().trim().to_owned()
  if clean.length() == 0 {
    return None
  }
  let parsed = @string.parse_double(clean) catch { _ => return None }
  if parsed.is_nan() || parsed.is_inf() {
    return None
  }
  Some(if is_percent { parsed / 100.0 } else { parsed })
}

///|
/// Coerce a `Value` to a `Double` for arithmetic operations.
pub fn Value::to_number(self : Value) -> Result[Double, FormulaError] {
  match self {
    Empty => Ok(0.0)
    Num(n) => Ok(n)
    Bool(true) => Ok(1.0)
    Bool(false) => Ok(0.0)
    Str(s) =>
      if s.trim().length() == 0 {
        Ok(0.0)
      } else {
        match parse_number_string(s) {
          Some(n) => Ok(n)
          None => Err(TypeError("Cannot convert string '\{s}' to number"))
        }
      }
    Err(e) => Err(e)
  }
}

///|
/// Coerce a `Value` to a `Bool` for logical operations.
pub fn Value::to_bool(self : Value) -> Result[Bool, FormulaError] {
  match self {
    Empty => Ok(false)
    Bool(b) => Ok(b)
    Num(n) => Ok(n != 0.0 && !n.is_nan())
    Str(s) => Ok(s.length() > 0)
    Err(e) => Err(e)
  }
}
