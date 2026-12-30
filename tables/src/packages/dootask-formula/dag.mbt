///|
fn collect_deps_from_expr(
  expr : Expr,
  seen : Map[String, Bool],
  out : Array[String],
) -> Unit {
  match expr {
    NumLit(_) | StrLit(_) | BoolLit(_) => ()
    FieldRef(name, _) =>
      if !seen.contains(name) {
        seen[name] = true
        out.push(name)
      }
    UnaryOp(_, inner, _) => collect_deps_from_expr(inner, seen, out)
    BinaryOp(_, left, right, _) => {
      collect_deps_from_expr(left, seen, out)
      collect_deps_from_expr(right, seen, out)
    }
    FuncCall(_, args, _) =>
      for arg in args {
        collect_deps_from_expr(arg, seen, out)
      }
  }
}

///|
/// Extract unique referenced field names from a formula expression, in order of
/// first appearance.
pub fn extract_dependencies(
  expr : String,
) -> Result[Array[String], FormulaError] {
  let ast = match parse_formula(expr) {
    Ok(a) => a
    Err(e) => return Err(e)
  }
  let seen : Map[String, Bool] = Map([])
  let out : Array[String] = []
  collect_deps_from_expr(ast, seen, out)
  Ok(out)
}

///|
fn sorted_keys(map : Map[String, String]) -> Array[String] {
  let keys : Array[String] = []
  for k, _ in map {
    keys.push(k)
  }
  keys.sort()
  keys
}

///|
fn find_cycle_dfs(
  node : String,
  adj : Map[String, Array[String]],
  color : Map[String, Int32],
  stack : Array[String],
  order : Array[String],
) -> Array[String]? {
  color[node] = 1 // Gray (in current DFS stack)
  stack.push(node)
  match adj.get(node) {
    Some(deps) =>
      for dep in deps {
        let dep_color = match color.get(dep) {
          Some(c) => c
          None => 0
        }
        if dep_color == 1 {
          // Found cycle: slice stack starting at `dep` and close with `dep`
          let cycle : Array[String] = []
          let mut recording = false
          for item in stack {
            if item == dep {
              recording = true
            }
            if recording {
              cycle.push(item)
            }
          }
          cycle.push(dep)
          return Some(cycle)
        } else if dep_color == 0 {
          match find_cycle_dfs(dep, adj, color, stack, order) {
            Some(cycle) => return Some(cycle)
            None => ()
          }
        }
      }
    None => ()
  }
  let _ = stack.pop()
  color[node] = 2 // Black (finished)
  order.push(node)
  None
}

///|
/// Compute a deterministic topological evaluation order for a set of formula
/// columns (`field_name -> formula_expr`).
///
/// Dependencies appear before dependents so iterating the returned order computes
/// cascading formulas (`A -> B -> C`) in one pass.
/// Returns `Err(CircularRef(cycle))` with the exact cycle if any cycle exists.
pub fn topological_order(
  formulas : Map[String, String],
) -> Result[Array[String], FormulaError] {
  let keys = sorted_keys(formulas)
  let adj : Map[String, Array[String]] = Map([])
  for field in keys {
    let expr = formulas[field]
    let deps = match extract_dependencies(expr) {
      Ok(d) => d
      Err(e) => return Err(e)
    }
    let formula_deps : Array[String] = []
    for dep in deps {
      if formulas.contains(dep) {
        formula_deps.push(dep)
      }
    }
    adj[field] = formula_deps
  }

  let color : Map[String, Int32] = Map([])
  let order : Array[String] = []
  for field in keys {
    let c = match color.get(field) {
      Some(v) => v
      None => 0
    }
    if c == 0 {
      let stack : Array[String] = []
      match find_cycle_dfs(field, adj, color, stack, order) {
        Some(cycle) => return Err(CircularRef(cycle))
        None => ()
      }
    }
  }
  Ok(order)
}

///|
/// Evaluate all formula columns for a single row in topological dependency order,
/// performing cascading recalculation (`A -> B -> C`).
///
/// Returns a new map containing all input `row_values` merged with evaluated
/// formula column results. Cyclic formulas receive `Err(CircularRef(cycle))`
/// while independent acyclic formulas still evaluate cleanly.
pub fn evaluate_row(
  formulas : Map[String, String],
  row_values : Map[String, Value],
  now_ms : Int64,
) -> Map[String, Value] {
  let env : Map[String, Value] = Map([])
  for k, v in row_values {
    env[k] = v
  }
  let keys = sorted_keys(formulas)
  let parsed_asts : Map[String, Expr] = Map([])
  let formula_deps : Map[String, Array[String]] = Map([])
  let valid_keys : Array[String] = []

  // Parse each formula independently so one syntax error doesn't block others
  for field in keys {
    let expr = formulas[field]
    match parse_formula(expr) {
      Ok(ast) => {
        parsed_asts[field] = ast
        let seen : Map[String, Bool] = Map([])
        let all_deps : Array[String] = []
        collect_deps_from_expr(ast, seen, all_deps)
        let f_deps : Array[String] = []
        for d in all_deps {
          if formulas.contains(d) {
            f_deps.push(d)
          }
        }
        formula_deps[field] = f_deps
        valid_keys.push(field)
      }
      Err(e) => env[field] = Err(e)
    }
  }

  // Build Kahn's algorithm structures over parsed formula nodes
  let in_degree : Map[String, Int32] = Map([])
  let dependents : Map[String, Array[String]] = Map([])
  for field in valid_keys {
    in_degree[field] = 0
    dependents[field] = []
  }
  for field in valid_keys {
    let deps = formula_deps[field]
    let mut deg = 0
    for dep in deps {
      if parsed_asts.contains(dep) {
        deg = deg + 1
        dependents[dep].push(field)
      }
    }
    in_degree[field] = deg
  }

  let ready : Array[String] = []
  for field in valid_keys {
    if in_degree[field] == 0 {
      ready.push(field)
    }
  }

  let evaluated : Map[String, Bool] = Map([])
  let mut head = 0
  while head < ready.length() {
    let field = ready[head]
    head = head + 1
    let ast = parsed_asts[field]
    env[field] = eval_expr(ast, env, now_ms)
    evaluated[field] = true
    for dependent in dependents[field] {
      let next_deg = in_degree[dependent] - 1
      in_degree[dependent] = next_deg
      if next_deg == 0 {
        ready.push(dependent)
      }
    }
  }

  // Any remaining valid_keys are part of or depend on a cycle
  for field in valid_keys {
    if !evaluated.contains(field) {
      let color : Map[String, Int32] = Map([])
      let stack : Array[String] = []
      let dummy_order : Array[String] = []
      match find_cycle_dfs(field, formula_deps, color, stack, dummy_order) {
        Some(cycle) => env[field] = Err(CircularRef(cycle))
        None => env[field] = Err(CircularRef([field]))
      }
    }
  }

  env
}
