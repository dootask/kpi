///|
fn is_blank_value(v : Value) -> Bool {
  match v {
    Empty => true
    Str(s) => s.length() == 0
    _ => false
  }
}

///|
fn eval_logic_func(
  name : String,
  arg_exprs : Array[Expr],
  env : Map[String, Value],
  now_ms : Int64,
) -> Value? {
  match name {
    "IF" => {
      let n = arg_exprs.length()
      if n < 2 || n > 3 {
        return Some(Err(ArityError("IF", "2..3", n)))
      }
      let cond_val = eval_expr(arg_exprs[0], env, now_ms)
      let cond = match cond_val.to_bool() {
        Ok(b) => b
        Err(e) => return Some(Err(e))
      }
      if cond {
        Some(eval_expr(arg_exprs[1], env, now_ms))
      } else if n == 3 {
        Some(eval_expr(arg_exprs[2], env, now_ms))
      } else {
        Some(Empty)
      }
    }
    "IFS" => {
      let n = arg_exprs.length()
      if n < 2 || n % 2 != 0 {
        return Some(Err(ArityError("IFS", "even (>=2)", n)))
      }
      let mut i = 0
      while i < n {
        let cond_val = eval_expr(arg_exprs[i], env, now_ms)
        let cond = match cond_val.to_bool() {
          Ok(b) => b
          Err(e) => return Some(Err(e))
        }
        if cond {
          return Some(eval_expr(arg_exprs[i + 1], env, now_ms))
        }
        i = i + 2
      }
      Some(Empty)
    }
    "AND" => {
      let n = arg_exprs.length()
      if n < 1 {
        return Some(Err(ArityError("AND", ">=1", 0)))
      }
      for expr in arg_exprs {
        let v = eval_expr(expr, env, now_ms)
        match v.to_bool() {
          Ok(true) => continue
          Ok(false) => return Some(Bool(false))
          Err(e) => return Some(Err(e))
        }
      }
      Some(Bool(true))
    }
    "OR" => {
      let n = arg_exprs.length()
      if n < 1 {
        return Some(Err(ArityError("OR", ">=1", 0)))
      }
      for expr in arg_exprs {
        let v = eval_expr(expr, env, now_ms)
        match v.to_bool() {
          Ok(true) => return Some(Bool(true))
          Ok(false) => continue
          Err(e) => return Some(Err(e))
        }
      }
      Some(Bool(false))
    }
    "NOT" => {
      if arg_exprs.length() != 1 {
        return Some(Err(ArityError("NOT", "1", arg_exprs.length())))
      }
      let v = eval_expr(arg_exprs[0], env, now_ms)
      match v.to_bool() {
        Ok(b) => Some(Bool(!b))
        Err(e) => Some(Err(e))
      }
    }
    "EMPTY" | "ISBLANK" => {
      if arg_exprs.length() != 1 {
        return Some(Err(ArityError(name, "1", arg_exprs.length())))
      }
      let v = eval_expr(arg_exprs[0], env, now_ms)
      match v {
        Err(e) => Some(Err(e))
        _ => Some(Bool(is_blank_value(v)))
      }
    }
    "COALESCE" | "IFBLANK" => {
      let n = arg_exprs.length()
      if n < 1 {
        return Some(Err(ArityError(name, ">=1", 0)))
      }
      for expr in arg_exprs {
        let v = eval_expr(expr, env, now_ms)
        match v {
          Err(e) => return Some(Err(e))
          _ => if !is_blank_value(v) { return Some(v) }
        }
      }
      Some(Empty)
    }
    "IFERROR" => {
      if arg_exprs.length() != 2 {
        return Some(Err(ArityError("IFERROR", "2", arg_exprs.length())))
      }
      let primary = eval_expr(arg_exprs[0], env, now_ms)
      match primary {
        Err(_) => Some(eval_expr(arg_exprs[1], env, now_ms))
        _ => Some(primary)
      }
    }
    "SWITCH" => {
      let n = arg_exprs.length()
      if n < 3 {
        return Some(Err(ArityError("SWITCH", ">=3", n)))
      }
      let target = eval_expr(arg_exprs[0], env, now_ms)
      match target {
        Err(e) => return Some(Err(e))
        _ => ()
      }
      let has_default = (n - 1) % 2 == 1
      let pair_end = if has_default { n - 1 } else { n }
      let mut i = 1
      while i < pair_end {
        let case_val = eval_expr(arg_exprs[i], env, now_ms)
        match case_val {
          Err(e) => return Some(Err(e))
          _ =>
            if values_equal(target, case_val) {
              return Some(eval_expr(arg_exprs[i + 1], env, now_ms))
            }
        }
        i = i + 2
      }
      if has_default {
        Some(eval_expr(arg_exprs[n - 1], env, now_ms))
      } else {
        Some(Empty)
      }
    }
    _ => None
  }
}
