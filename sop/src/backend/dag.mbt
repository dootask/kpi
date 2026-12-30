///|
/// Pure DAG validation, finite conditional expression evaluation,
/// version digest computation, and step-by-step version diffing for SOP.

///|
pub(all) struct DagValidationError {
  code : String
  message : String
  step_key : String
  cycle_path : Array[String]
}

///|
pub fn DagValidationError::to_json(self : DagValidationError) -> Json {
  let m : Map[String, Json] = Map([])
  m["code"] = Json::string(self.code)
  m["message"] = Json::string(self.message)
  m["stepKey"] = Json::string(self.step_key)
  m["cyclePath"] = Json::array(self.cycle_path.map(Json::string))
  Json::object(m)
}

///|
pub(all) struct DagValidationResult {
  valid : Bool
  errors : Array[DagValidationError]
  entry_steps : Array[String]
  reachable_count : Int32
  topological_order : Array[String]
}

///|
pub fn DagValidationResult::to_json(self : DagValidationResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["valid"] = Json::boolean(self.valid)
  m["errors"] = Json::array(self.errors.map(fn(e) { e.to_json() }))
  m["entrySteps"] = Json::array(self.entry_steps.map(Json::string))
  m["reachableCount"] = Json::number(self.reachable_count.to_double())
  m["topologicalOrder"] = Json::array(self.topological_order.map(Json::string))
  Json::object(m)
}

///|
/// Validates SOP step graph before save/publish:
/// 1. Non-empty steps & unique step_key
/// 2. All edge endpoints exist and no self-loops
/// 3. Cycle detection returning exact cycle path (e.g. ["A", "B", "A"]) — SO-01
/// 4. Critical steps MUST have a non-empty role_key — SO-01
/// 5. Dual signoff steps must specify a valid signoff_mode ("single" | "dual")
/// 6. Reachability check from entry nodes (indegree == 0) catches isolated/unreachable branches
pub fn validate_steps_dag(
  steps : Array[StepInput],
  edges : Array[StepEdgeInput],
) -> DagValidationResult {
  let errors : Array[DagValidationError] = []
  if steps.length() == 0 {
    errors.push({
      code: "EMPTY_STEPS",
      message: "作业版本至少需要包含一个可执行步骤",
      step_key: "",
      cycle_path: [],
    })
    return {
      valid: false,
      errors,
      entry_steps: [],
      reachable_count: 0,
      topological_order: [],
    }
  }

  let step_map : Map[String, StepInput] = Map([])
  let step_order : Array[String] = []
  for s in steps {
    let key = s.step_key.trim().to_owned()
    if key == "" {
      errors.push({
        code: "EMPTY_STEP_KEY",
        message: "步骤标识 step_key 不能为空",
        step_key: "",
        cycle_path: [],
      })
      continue
    }
    if step_map.contains(key) {
      errors.push({
        code: "DUPLICATE_STEP_KEY",
        message: "步骤标识重复: \{key}",
        step_key: key,
        cycle_path: [],
      })
    } else {
      step_map[key] = s
      step_order.push(key)
    }
    if s.title.trim().to_owned() == "" {
      errors.push({
        code: "EMPTY_STEP_TITLE",
        message: "步骤 \{key} 缺少名称",
        step_key: key,
        cycle_path: [],
      })
    }
    if s.critical && s.role_key.trim().to_owned() == "" {
      errors.push({
        code: "CRITICAL_MISSING_ROLE",
        message: "关键步骤 \{key} 未配置责任岗位，禁止发布",
        step_key: key,
        cycle_path: [],
      })
    }
    if s.signoff_mode != "single" && s.signoff_mode != "dual" {
      errors.push({
        code: "INVALID_SIGNOFF_MODE",
        message: "步骤 \{key} 签核模式无效（仅支持 single / dual）",
        step_key: key,
        cycle_path: [],
      })
    }
  }

  let adj : Map[String, Array[String]] = Map([])
  let indegree : Map[String, Int32] = Map([])
  for k in step_order {
    adj[k] = []
    indegree[k] = 0
  }

  for e in edges {
    let fk = e.from_key.trim().to_owned()
    let tk = e.to_key.trim().to_owned()
    if !step_map.contains(fk) || !step_map.contains(tk) {
      errors.push({
        code: "INVALID_EDGE_ENDPOINT",
        message: "连线 \{fk} -> \{tk} 引用了不存在的步骤",
        step_key: fk,
        cycle_path: [],
      })
      continue
    }
    if fk == tk {
      errors.push({
        code: "CYCLE_DETECTED",
        message: "检测到步骤自环: \{fk} -> \{fk}",
        step_key: fk,
        cycle_path: [fk, fk],
      })
      continue
    }
    match adj.get(fk) {
      Some(list) => list.push(tk)
      None => adj[fk] = [tk]
    }
    indegree[tk] = indegree.get(tk).unwrap_or(0) + 1
  }

  // DFS 3-color cycle detection (0=unvisited, 1=visiting, 2=visited)
  let color : Map[String, Int32] = Map([])
  for k in step_order {
    color[k] = 0
  }
  let stack : Array[String] = []
  let mut found_cycle : Array[String] = []

  fn dfs(u : String) -> Bool {
    color[u] = 1
    stack.push(u)
    let neighbors = adj.get(u).unwrap_or([])
    for v in neighbors {
      let c = color.get(v).unwrap_or(0)
      if c == 1 {
        // Extract cycle slice from first occurrence of v in stack + v
        let cyc : Array[String] = []
        let mut capture = false
        for node in stack {
          if node == v {
            capture = true
          }
          if capture {
            cyc.push(node)
          }
        }
        cyc.push(v)
        found_cycle = cyc
        return true
      }
      if c == 0 {
        if dfs(v) {
          return true
        }
      }
    }
    let _ = stack.pop()
    color[u] = 2
    false
  }

  for k in step_order {
    if color.get(k).unwrap_or(0) == 0 {
      if dfs(k) {
        break
      }
    }
  }

  if found_cycle.length() > 0 {
    let path_str = found_cycle.join(" -> ")
    errors.push({
      code: "CYCLE_DETECTED",
      message: "检测到步骤依赖环路: \{path_str}",
      step_key: found_cycle[0],
      cycle_path: found_cycle,
    })
  }

  // Entry nodes (indegree == 0)
  let entry_steps : Array[String] = []
  for k in step_order {
    if indegree.get(k).unwrap_or(0) == 0 {
      entry_steps.push(k)
    }
  }

  if entry_steps.length() == 0 && step_order.length() > 0 && found_cycle.length() == 0 {
    errors.push({
      code: "NO_ENTRY_STEP",
      message: "步骤图不存在起始入口节点（无入度为 0 的步骤）",
      step_key: step_order[0],
      cycle_path: [],
    })
  }

  // Reachability BFS from entry_steps
  let visited : Map[String, Bool] = Map([])
  let queue : Array[String] = []
  for e in entry_steps {
    visited[e] = true
    queue.push(e)
  }
  let mut q_idx = 0
  while q_idx < queue.length() {
    let cur = queue[q_idx]
    q_idx = q_idx + 1
    for nxt in adj.get(cur).unwrap_or([]) {
      if !visited.get(nxt).unwrap_or(false) {
        visited[nxt] = true
        queue.push(nxt)
      }
    }
  }

  let reachable_count = queue.length()
  if found_cycle.length() == 0 {
    for k in step_order {
      if !visited.get(k).unwrap_or(false) {
        errors.push({
          code: "UNREACHABLE_STEP",
          message: "步骤 \{k} 永不可达（请检查前置连线）",
          step_key: k,
          cycle_path: [],
        })
      }
    }
  }

  // Kahn's topological sort
  let indeg_copy : Map[String, Int32] = Map([])
  for k in step_order {
    indeg_copy[k] = indegree.get(k).unwrap_or(0)
  }
  let topo : Array[String] = []
  let tq : Array[String] = []
  for k in entry_steps {
    tq.push(k)
  }
  let mut ti = 0
  while ti < tq.length() {
    let cur = tq[ti]
    ti = ti + 1
    topo.push(cur)
    for nxt in adj.get(cur).unwrap_or([]) {
      let rem = indeg_copy.get(nxt).unwrap_or(0) - 1
      indeg_copy[nxt] = rem
      if rem == 0 {
        tq.push(nxt)
      }
    }
  }

  {
    valid: errors.length() == 0,
    errors,
    entry_steps,
    reachable_count,
    topological_order: topo,
  }
}

///|
/// Safe finite condition evaluator for step edges.
/// Never executes user code; only evaluates structured JSON predicates:
/// - "" / "{}" / {"op":"always"} -> true
/// - {"field":"temp_c","op":"outside","min":0,"max":4}
/// - {"field":"temp_c","op":"between","min":0,"max":4}
/// - {"field":"temp_c","op":"gt","value":4} / gte / lt / lte / eq / neq
pub fn evaluate_edge_condition(
  condition_json : String,
  values_json : String,
) -> (Bool, Bool) {
  let trimmed = condition_json.trim().to_owned()
  if trimmed == "" || trimmed == "{}" {
    return (true, false)
  }
  let cond_parsed = @json.parse(trimmed) catch { _ => return (true, false) }
  let cm = match cond_parsed {
    Object(m) => m
    _ => return (true, false)
  }
  let op = json_str(cm, "op", "always").to_lower()
  let pause_run = json_bool(cm, "pause_run", false) ||
    json_bool(cm, "pauseRun", false)
  if op == "" || op == "always" {
    return (true, pause_run)
  }
  let field = json_str(cm, "field", "")
  if field == "" {
    return (true, pause_run)
  }
  let vals_parsed = @json.parse(values_json) catch { _ => Json::object(Map([])) }
  let vm = match vals_parsed {
    Object(m) => m
    _ => Map([])
  }
  let raw_val = match vm.get(field) {
    Some(v) => v
    None => return (false, false)
  }

  let matched = match op {
    "outside" =>
      match json_to_double_opt(raw_val) {
        Some(n) => {
          let lo = json_double(cm, "min", 0.0)
          let hi = json_double(cm, "max", 0.0)
          n < lo || n > hi
        }
        None => false
      }
    "between" =>
      match json_to_double_opt(raw_val) {
        Some(n) => {
          let lo = json_double(cm, "min", 0.0)
          let hi = json_double(cm, "max", 0.0)
          n >= lo && n <= hi
        }
        None => false
      }
    "gt" =>
      match json_to_double_opt(raw_val) {
        Some(n) => n > json_double(cm, "value", 0.0)
        None => false
      }
    "gte" =>
      match json_to_double_opt(raw_val) {
        Some(n) => n >= json_double(cm, "value", 0.0)
        None => false
      }
    "lt" =>
      match json_to_double_opt(raw_val) {
        Some(n) => n < json_double(cm, "value", 0.0)
        None => false
      }
    "lte" =>
      match json_to_double_opt(raw_val) {
        Some(n) => n <= json_double(cm, "value", 0.0)
        None => false
      }
    "eq" => json_val_to_str(raw_val) == json_str(cm, "value", "")
    "neq" => json_val_to_str(raw_val) != json_str(cm, "value", "")
    _ => true
  }
  (matched, matched && pause_run)
}

///|
pub fn compute_version_digest(
  procedure_code : String,
  version_no : Int32,
  steps : Array[StepRecord],
  edges : Array[StepEdgeRecord],
) -> String {
  let sb = StringBuilder::new()
  sb.write_string(procedure_code)
  sb.write_string("|v")
  sb.write_string(version_no.to_string())
  for s in steps {
    sb.write_string("|S:")
    sb.write_string(s.step_key)
    sb.write_string(":")
    sb.write_string(s.title)
    sb.write_string(":")
    sb.write_string(s.role_key)
    sb.write_string(":")
    sb.write_string(if s.critical { "1" } else { "0" })
    sb.write_string(":")
    sb.write_string(s.signoff_mode)
    sb.write_string(":")
    sb.write_string(s.form_schema)
    sb.write_string(":")
    sb.write_string(s.instructions)
  }
  for e in edges {
    sb.write_string("|E:")
    sb.write_string(e.from_key)
    sb.write_string("->")
    sb.write_string(e.to_key)
    sb.write_string(":")
    sb.write_string(e.condition_json)
  }
  @plugin_kit.sha256_hex(@utf8.encode(sb.to_string()))
}

///|
pub fn compute_version_diff(
  old_steps : Array[StepRecord],
  new_steps : Array[StepRecord],
) -> Array[Json] {
  let old_map : Map[String, StepRecord] = Map([])
  for s in old_steps {
    old_map[s.step_key] = s
  }
  let new_map : Map[String, StepRecord] = Map([])
  for s in new_steps {
    new_map[s.step_key] = s
  }
  let diffs : Array[Json] = []
  for ns in new_steps {
    match old_map.get(ns.step_key) {
      None => {
        let m : Map[String, Json] = Map([])
        m["stepKey"] = Json::string(ns.step_key)
        m["changeType"] = Json::string("added")
        m["title"] = Json::string(ns.title)
        m["summary"] = Json::string("新增步骤: \{ns.title}")
        diffs.push(Json::object(m))
      }
      Some(os) => {
        let changes : Array[String] = []
        if os.title != ns.title {
          changes.push("名称: 「\{os.title}」→「\{ns.title}」")
        }
        if os.instructions != ns.instructions {
          changes.push("操作说明变更")
        }
        if os.form_schema != ns.form_schema {
          changes.push("表单/阈值规范变更")
        }
        if os.role_key != ns.role_key {
          changes.push("岗位: \{os.role_key} → \{ns.role_key}")
        }
        if os.critical != ns.critical {
          changes.push(if ns.critical { "升级为关键步骤" } else { "降级为非关键步骤" })
        }
        if os.signoff_mode != ns.signoff_mode {
          changes.push("签核方式: \{os.signoff_mode} → \{ns.signoff_mode}")
        }
        if changes.length() > 0 {
          let m : Map[String, Json] = Map([])
          m["stepKey"] = Json::string(ns.step_key)
          m["changeType"] = Json::string("modified")
          m["title"] = Json::string(ns.title)
          m["beforeTitle"] = Json::string(os.title)
          m["beforeInstructions"] = Json::string(os.instructions)
          m["afterInstructions"] = Json::string(ns.instructions)
          m["beforeFormSchema"] = Json::string(os.form_schema)
          m["afterFormSchema"] = Json::string(ns.form_schema)
          m["summary"] = Json::string(changes.join("；"))
          diffs.push(Json::object(m))
        }
      }
    }
  }
  for os in old_steps {
    if !new_map.contains(os.step_key) {
      let m : Map[String, Json] = Map([])
      m["stepKey"] = Json::string(os.step_key)
      m["changeType"] = Json::string("removed")
      m["title"] = Json::string(os.title)
      m["summary"] = Json::string("移除步骤: \{os.title}")
      diffs.push(Json::object(m))
    }
  }
  diffs
}
