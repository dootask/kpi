///|
fn values_equal(a : Value, b : Value) -> Bool {
  match (a, b) {
    (Empty, Empty) => true
    (Num(x), Num(y)) => x == y
    (Str(x), Str(y)) => x == y
    (Bool(x), Bool(y)) => x == y
    _ => false
  }
}

///|
fn compare_values(a : Value, b : Value) -> Result[Int32, FormulaError] {
  match (a, b) {
    (Err(e), _) => Err(e)
    (_, Err(e)) => Err(e)
    (Num(x), Num(y)) => Ok(if x < y { -1 } else if x > y { 1 } else { 0 })
    (Str(x), Str(y)) => Ok(x.compare(y))
    (Bool(x), Bool(y)) => Ok(if x == y { 0 } else if !x && y { -1 } else { 1 })
    (Empty, Empty) => Ok(0)
    (Empty, Num(y)) => Ok(if 0.0 < y { -1 } else if 0.0 > y { 1 } else { 0 })
    (Num(x), Empty) => Ok(if x < 0.0 { -1 } else if x > 0.0 { 1 } else { 0 })
    (Empty, Str(y)) => Ok("".compare(y))
    (Str(x), Empty) => Ok(x.compare(""))
    _ => Err(TypeError("Cannot compare values of incompatible types"))
  }
}

///|
/// Evaluate a parsed `Expr` against a row map and UTC epoch timestamp in ms.
pub fn eval_expr(
  expr : Expr,
  env : Map[String, Value],
  now_ms : Int64,
) -> Value {
  match expr {
    NumLit(n) => Num(n)
    StrLit(s) => Str(s)
    BoolLit(b) => Bool(b)
    FieldRef(name, _) =>
      match env.get(name) {
        Some(v) => v
        None => Err(UnknownField(name))
      }
    UnaryOp(op, inner, _) => {
      let v = eval_expr(inner, env, now_ms)
      match op {
        Neg =>
          match v.to_number() {
            Ok(n) => Num(if n == 0.0 { 0.0 } else { -n })
            Err(e) => Err(e)
          }
        Pos =>
          match v.to_number() {
            Ok(n) => Num(n)
            Err(e) => Err(e)
          }
        Not =>
          match v.to_bool() {
            Ok(b) => Bool(!b)
            Err(e) => Err(e)
          }
      }
    }
    BinaryOp(op, left_expr, right_expr, _) =>
      match op {
        And => {
          let lv = eval_expr(left_expr, env, now_ms)
          match lv.to_bool() {
            Ok(false) => Bool(false)
            Ok(true) => {
              let rv = eval_expr(right_expr, env, now_ms)
              match rv.to_bool() {
                Ok(rb) => Bool(rb)
                Err(e) => Err(e)
              }
            }
            Err(e) => Err(e)
          }
        }
        Or => {
          let lv = eval_expr(left_expr, env, now_ms)
          match lv.to_bool() {
            Ok(true) => Bool(true)
            Ok(false) => {
              let rv = eval_expr(right_expr, env, now_ms)
              match rv.to_bool() {
                Ok(rb) => Bool(rb)
                Err(e) => Err(e)
              }
            }
            Err(e) => Err(e)
          }
        }
        _ => {
          let lv = eval_expr(left_expr, env, now_ms)
          match lv {
            Err(e) => return Err(e)
            _ => ()
          }
          let rv = eval_expr(right_expr, env, now_ms)
          match rv {
            Err(e) => return Err(e)
            _ => ()
          }
          match op {
            Concat => Str(lv.to_display_string() + rv.to_display_string())
            Eq => Bool(values_equal(lv, rv))
            Neq => Bool(!values_equal(lv, rv))
            Lt =>
              match compare_values(lv, rv) {
                Ok(c) => Bool(c < 0)
                Err(e) => Err(e)
              }
            Lte =>
              match compare_values(lv, rv) {
                Ok(c) => Bool(c <= 0)
                Err(e) => Err(e)
              }
            Gt =>
              match compare_values(lv, rv) {
                Ok(c) => Bool(c > 0)
                Err(e) => Err(e)
              }
            Gte =>
              match compare_values(lv, rv) {
                Ok(c) => Bool(c >= 0)
                Err(e) => Err(e)
              }
            Add | Sub | Mul | Div | Mod => {
              let ln = match lv.to_number() {
                Ok(n) => n
                Err(e) => return Err(e)
              }
              let rn = match rv.to_number() {
                Ok(n) => n
                Err(e) => return Err(e)
              }
              match op {
                Add => Num(ln + rn)
                Sub => Num(ln - rn)
                Mul => Num(ln * rn)
                Div => if rn == 0.0 { Err(DivByZero) } else { Num(ln / rn) }
                Mod => if rn == 0.0 { Err(DivByZero) } else { Num(ln % rn) }
                _ => Err(TypeError("Unsupported binary operator"))
              }
            }
            _ => Err(TypeError("Unsupported binary operator"))
          }
        }
      }
    FuncCall(name, arg_exprs, _) => {
      // First check lazy/short-circuit logic functions
      match eval_logic_func(name, arg_exprs, env, now_ms) {
        Some(v) => return v
        None => ()
      }
      // Eagerly evaluate arguments for all other functions
      let args : Array[Value] = []
      for arg_expr in arg_exprs {
        let v = eval_expr(arg_expr, env, now_ms)
        match v {
          Err(e) => return Err(e)
          _ => args.push(v)
        }
      }
      dispatch_eager_func(name, args, now_ms)
    }
  }
}

///|
fn dispatch_eager_func(
  name : String,
  args : Array[Value],
  now_ms : Int64,
) -> Value {
  match name {
    // Math
    "SUM" => fn_sum(args)
    "AVG" | "AVERAGE" => fn_avg(name, args)
    "MIN" => fn_min(args)
    "MAX" => fn_max(args)
    "ROUND" => fn_round(args)
    "FLOOR" => fn_floor(args)
    "CEIL" | "CEILING" => fn_ceil(name, args)
    "ABS" => fn_abs(args)
    "INT" => fn_int(args)
    "MOD" => fn_mod(args)
    "POWER" => fn_power(args)
    "SQRT" => fn_sqrt(args)
    "COUNT" => fn_count(args)
    "COUNTA" => fn_counta(args)
    // Text
    "CONCAT" | "CONCATENATE" => fn_concat(name, args)
    "LEN" => fn_len(args)
    "LEFT" => fn_left(args)
    "RIGHT" => fn_right(args)
    "MID" => fn_mid(args)
    "UPPER" => fn_upper(args)
    "LOWER" => fn_lower(args)
    "TRIM" => fn_trim(args)
    "CONTAINS" => fn_contains(args)
    "REPLACE" => fn_replace(args)
    "SUBSTITUTE" => fn_substitute(args)
    "SPLIT" => fn_split(args)
    "TEXT" => fn_text(args)
    "VALUE" => fn_value(args)
    // Date
    "TODAY" => fn_today(args, now_ms)
    "NOW" => fn_now(args, now_ms)
    "YEAR" => fn_year(args)
    "MONTH" => fn_month(args)
    "DAY" => fn_day(args)
    "DATEDIF" => fn_datedif(args)
    "DATEADD" => fn_dateadd(args)
    "FORMAT_DATE" => fn_format_date(args)
    _ => Err(UnknownFunc(name))
  }
}

///|
/// Parse and evaluate a formula expression against `row_values` and `now_ms`.
pub fn eval_formula(
  expr : String,
  row_values : Map[String, Value],
  now_ms : Int64,
) -> Value {
  match parse_formula(expr) {
    Ok(ast) => eval_expr(ast, row_values, now_ms)
    Err(e) => Err(e)
  }
}
