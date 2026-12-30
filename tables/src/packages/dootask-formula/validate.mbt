///|
/// Result of static formula validation (syntax, field names, functions, arity).
#derive(Eq, Debug)
pub(all) struct ValidationResult {
  valid : Bool
  errors : Array[FormulaError]
  dependencies : Array[String]
}

///|
pub fn ValidationResult::to_json(self : ValidationResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["valid"] = Json::boolean(self.valid)
  let err_arr : Array[Json] = []
  for e in self.errors {
    err_arr.push(e.to_json())
  }
  obj["errors"] = Json::array(err_arr)
  let dep_arr : Array[Json] = []
  for d in self.dependencies {
    dep_arr.push(Json::string(d))
  }
  obj["dependencies"] = Json::array(dep_arr)
  Json::object(obj)
}

///|
pub impl ToJson for ValidationResult with fn to_json(self) {
  ValidationResult::to_json(self)
}

///|
fn validate_expr_node(
  expr : Expr,
  field_set : Map[String, Bool],
  errors : Array[FormulaError],
  seen_deps : Map[String, Bool],
  deps : Array[String],
) -> Unit {
  match expr {
    NumLit(_) | StrLit(_) | BoolLit(_) => ()
    FieldRef(name, _) => {
      if !seen_deps.contains(name) {
        seen_deps[name] = true
        deps.push(name)
      }
      if !field_set.contains(name) {
        errors.push(UnknownField(name))
      }
    }
    UnaryOp(_, inner, _) =>
      validate_expr_node(inner, field_set, errors, seen_deps, deps)
    BinaryOp(_, left, right, _) => {
      validate_expr_node(left, field_set, errors, seen_deps, deps)
      validate_expr_node(right, field_set, errors, seen_deps, deps)
    }
    FuncCall(name, args, _) => {
      match lookup_func_arity(name) {
        None => errors.push(UnknownFunc(name))
        Some(spec) =>
          if !spec.matches(args.length()) {
            errors.push(ArityError(name, spec.describe(), args.length()))
          }
      }
      for arg in args {
        validate_expr_node(arg, field_set, errors, seen_deps, deps)
      }
    }
  }
}

///|
/// Validate a formula statically against a list of `available_fields`.
/// Checks syntax (with error position), field references, function names, and arity.
pub fn validate_formula(
  expr : String,
  available_fields : Array[String],
) -> ValidationResult {
  let ast = match parse_formula(expr) {
    Ok(a) => a
    Err(e) => return { valid: false, errors: [e], dependencies: [], }
  }
  let field_set : Map[String, Bool] = Map([])
  for f in available_fields {
    field_set[f] = true
  }
  let errors : Array[FormulaError] = []
  let seen_deps : Map[String, Bool] = Map([])
  let deps : Array[String] = []
  validate_expr_node(ast, field_set, errors, seen_deps, deps)
  { valid: errors.is_empty(), errors, dependencies: deps, }
}
