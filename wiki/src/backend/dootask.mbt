///|
/// DooTask host organization integration: department list & current user department lookup.

///|
fn AppState::make_client(self : AppState, token : String) -> @server.DooTaskClient {
  @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
}

///|
/// Fetch flattened DooTask organization departments (`GET /api/contacts/departments`).
pub async fn AppState::list_departments(
  self : AppState,
  token : String,
) -> Array[DepartmentLite] noraise {
  if self.departments_hook is Some(hook) {
    return hook()
  }
  if token == "" || token == "dev_bypass" {
    if self.config.dev_bypass_auth {
      return [
        { id: 10, name: "研发中心", parent_id: 0, level: 0, member_count: 8 },
        { id: 11, name: "产品与设计部", parent_id: 0, level: 0, member_count: 4 },
        { id: 12, name: "客户成功与支持部", parent_id: 0, level: 0, member_count: 5 },
      ]
    }
    return []
  }
  let client = self.make_client(token)
  let raw = @plugin_kit.get_departments(client) catch { _ => return [] }
  raw.map(d => {
    id: d.id,
    name: d.name,
    parent_id: d.parent_id,
    level: d.level,
    member_count: d.member_count,
  })
}

///|
/// Fetch current user's department IDs (`GET /api/users/info/departments`).
pub async fn AppState::get_user_department_ids(
  self : AppState,
  token : String,
) -> Array[Int32] noraise {
  if self.user_depts_hook is Some(hook) {
    return hook(token)
  }
  if token == "" || token == "dev_bypass" {
    return []
  }
  let client = self.make_client(token)
  let raw = client.get("/api/users/info/departments") catch { _ => return [] }
  let arr : Array[Json] = match raw {
    Array(a) => a
    Object(m) =>
      match m.get("data") {
        Some(Array(a)) => a
        _ => []
      }
    _ => []
  }
  let out : Array[Int32] = []
  let seen : Map[Int32, Bool] = Map([])
  for item in arr {
    let did = match item {
      Number(n, ..) => n.to_int()
      Object(m) => json_int(m, "id", json_int(m, "department_id", 0))
      String(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
      _ => 0
    }
    if did > 0 && !seen.contains(did) {
      seen[did] = true
      out.push(did)
    }
  }
  out
}
