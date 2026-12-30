///|
fn round_half_away_from_zero(n : Double) -> Double {
  if n >= 0.0 {
    @math.floor(n + 0.5)
  } else {
    @math.ceil(n - 0.5)
  }
}

///|
fn fn_sum(args : Array[Value]) -> Value {
  if args.length() < 1 {
    return Err(ArityError("SUM", ">=1", 0))
  }
  let mut acc = 0.0
  for arg in args {
    match arg {
      Empty => continue
      Err(e) => return Err(e)
      v =>
        match v.to_number() {
          Ok(n) => acc = acc + n
          Err(e) => return Err(e)
        }
    }
  }
  Num(acc)
}

///|
fn fn_avg(name : String, args : Array[Value]) -> Value {
  if args.length() < 1 {
    return Err(ArityError(name, ">=1", 0))
  }
  let mut acc = 0.0
  let mut count = 0
  for arg in args {
    match arg {
      Empty => continue
      Err(e) => return Err(e)
      v =>
        match v.to_number() {
          Ok(n) => {
            acc = acc + n
            count = count + 1
          }
          Err(e) => return Err(e)
        }
    }
  }
  if count == 0 {
    Err(DivByZero)
  } else {
    Num(acc / count.to_double())
  }
}

///|
fn fn_min(args : Array[Value]) -> Value {
  if args.length() < 1 {
    return Err(ArityError("MIN", ">=1", 0))
  }
  let mut has_val = false
  let mut best = 0.0
  for arg in args {
    match arg {
      Empty => continue
      Err(e) => return Err(e)
      v =>
        match v.to_number() {
          Ok(n) =>
            if !has_val || n < best {
              best = n
              has_val = true
            }
          Err(e) => return Err(e)
        }
    }
  }
  Num(if has_val { best } else { 0.0 })
}

///|
fn fn_max(args : Array[Value]) -> Value {
  if args.length() < 1 {
    return Err(ArityError("MAX", ">=1", 0))
  }
  let mut has_val = false
  let mut best = 0.0
  for arg in args {
    match arg {
      Empty => continue
      Err(e) => return Err(e)
      v =>
        match v.to_number() {
          Ok(n) =>
            if !has_val || n > best {
              best = n
              has_val = true
            }
          Err(e) => return Err(e)
        }
    }
  }
  Num(if has_val { best } else { 0.0 })
}

///|
fn fn_round(args : Array[Value]) -> Value {
  if args.length() < 1 || args.length() > 2 {
    return Err(ArityError("ROUND", "1..2", args.length()))
  }
  let n = match args[0].to_number() {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  let digits = if args.length() == 2 {
    match args[1].to_number() {
      Ok(d) => d.trunc().to_int()
      Err(e) => return Err(e)
    }
  } else {
    0
  }
  if digits == 0 {
    let r = round_half_away_from_zero(n)
    Num(if r == 0.0 { 0.0 } else { r })
  } else if digits > 0 {
    let factor = @math.pow(10.0, digits.to_double())
    let r = round_half_away_from_zero(n * factor) / factor
    Num(if r == 0.0 { 0.0 } else { r })
  } else {
    let factor = @math.pow(10.0, (-digits).to_double())
    let r = round_half_away_from_zero(n / factor) * factor
    Num(if r == 0.0 { 0.0 } else { r })
  }
}

///|
fn fn_floor(args : Array[Value]) -> Value {
  if args.length() < 1 || args.length() > 2 {
    return Err(ArityError("FLOOR", "1..2", args.length()))
  }
  let n = match args[0].to_number() {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  if args.length() == 1 {
    Num(@math.floor(n))
  } else {
    let sig = match args[1].to_number() {
      Ok(v) => v
      Err(e) => return Err(e)
    }
    if sig == 0.0 {
      return Err(DivByZero)
    }
    Num(@math.floor(n / sig) * sig)
  }
}

///|
fn fn_ceil(name : String, args : Array[Value]) -> Value {
  if args.length() < 1 || args.length() > 2 {
    return Err(ArityError(name, "1..2", args.length()))
  }
  let n = match args[0].to_number() {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  if args.length() == 1 {
    let r = @math.ceil(n)
    Num(if r == 0.0 { 0.0 } else { r })
  } else {
    let sig = match args[1].to_number() {
      Ok(v) => v
      Err(e) => return Err(e)
    }
    if sig == 0.0 {
      return Err(DivByZero)
    }
    let r = @math.ceil(n / sig) * sig
    Num(if r == 0.0 { 0.0 } else { r })
  }
}

///|
fn fn_abs(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("ABS", "1", args.length()))
  }
  match args[0].to_number() {
    Ok(n) => Num(n.abs())
    Err(e) => Err(e)
  }
}

///|
fn fn_int(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("INT", "1", args.length()))
  }
  match args[0].to_number() {
    Ok(n) => Num(@math.floor(n))
    Err(e) => Err(e)
  }
}

///|
fn fn_mod(args : Array[Value]) -> Value {
  if args.length() != 2 {
    return Err(ArityError("MOD", "2", args.length()))
  }
  let n = match args[0].to_number() {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  let d = match args[1].to_number() {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  if d == 0.0 {
    return Err(DivByZero)
  }
  let res = n - d * @math.floor(n / d)
  Num(if res == 0.0 { 0.0 } else { res })
}

///|
fn fn_power(args : Array[Value]) -> Value {
  if args.length() != 2 {
    return Err(ArityError("POWER", "2", args.length()))
  }
  let base = match args[0].to_number() {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  let exp = match args[1].to_number() {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  let res = @math.pow(base, exp)
  if res.is_nan() || res.is_inf() {
    Err(TypeError("POWER result is not a finite number"))
  } else {
    Num(res)
  }
}

///|
fn fn_sqrt(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("SQRT", "1", args.length()))
  }
  let n = match args[0].to_number() {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  if n < 0.0 {
    Err(TypeError("SQRT of negative number"))
  } else {
    Num(n.sqrt())
  }
}

///|
fn fn_count(args : Array[Value]) -> Value {
  if args.length() < 1 {
    return Err(ArityError("COUNT", ">=1", 0))
  }
  let mut count = 0
  for arg in args {
    match arg {
      Err(e) => return Err(e)
      Num(_) => count = count + 1
      _ => ()
    }
  }
  Num(count.to_double())
}

///|
fn fn_counta(args : Array[Value]) -> Value {
  if args.length() < 1 {
    return Err(ArityError("COUNTA", ">=1", 0))
  }
  let mut count = 0
  for arg in args {
    match arg {
      Err(e) => return Err(e)
      Empty => ()
      Str(s) => if s.length() > 0 { count = count + 1 }
      _ => count = count + 1
    }
  }
  Num(count.to_double())
}
