///|
/// System registry, immutable permission snapshot preview/commit, CSV/JSON grant parsing,
/// credential field blocking, and AR-01 anomaly detection (terminated, ownerless service account, expiring external).

///|
pub struct ParsedGrantInput {
  row_no : Int32
  source_key : String
  external_account_id : String
  display_name : String
  principal_type : String
  host_user_id : Int32
  owner_id : Int32
  owner_name : String
  department : String
  employment_status : String
  account_expires_at : String
  resource_key : String
  permission_key : String
  entitlement_title : String
  risk_level : String
  grant_path : String
  last_active_at : String
  valid_until : String
  missing_fields : Array[String]
}

///|
pub fn Store::get_system_domain(
  self : Store,
  system_id : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT domain_id FROM review_systems WHERE id = ? AND workspace_id = ?",
  )
  bind_str(stmt, 1, system_id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  let mut dom : String? = None
  try {
    if stmt.step() {
      dom = Some(col_str(stmt, 0))
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  dom
}

///|
pub fn Store::list_systems(
  self : Store,
  actor : AuthUser,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let out : Array[Json] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.domain_id, s.code, s.name, s.description, s.owner_id, s.owner_name, s.source_policy, s.status, s.created_at, s.updated_at, s.row_version, (SELECT MAX(captured_at) FROM snapshots sn WHERE sn.system_id = s.id AND sn.status = 'committed') AS latest_snap_at, (SELECT COUNT(*) FROM snapshots sn WHERE sn.system_id = s.id AND sn.status = 'committed') AS snap_count, (SELECT COUNT(*) FROM principals p WHERE p.system_id = s.id) AS principal_count FROM review_systems s WHERE s.workspace_id = ? ORDER BY s.code ASC",
  )
  bind_str(stmt, 1, actor.workspace_id)
  try {
    while stmt.step() {
      let dom = col_str(stmt, 1)
      if !actor.can_access_domain(dom) {
        continue
      }
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["domainId"] = Json::string(dom)
      m["code"] = Json::string(col_str(stmt, 2))
      m["name"] = Json::string(col_str(stmt, 3))
      m["description"] = Json::string(col_str(stmt, 4))
      m["ownerId"] = Json::number(col_int(stmt, 5).to_double())
      m["ownerName"] = Json::string(col_str(stmt, 6))
      m["sourcePolicy"] = Json::string(col_str(stmt, 7))
      m["status"] = Json::string(col_str(stmt, 8))
      m["createdAt"] = Json::string(col_str(stmt, 9))
      m["updatedAt"] = Json::string(col_str(stmt, 10))
      m["version"] = Json::number(col_int(stmt, 11).to_double())
      m["latestSnapshotAt"] = Json::string(col_str(stmt, 12))
      m["snapshotCount"] = Json::number(col_int(stmt, 13).to_double())
      m["principalCount"] = Json::number(col_int(stmt, 14).to_double())
      out.push(Json::object(m))
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_system(
  self : Store,
  actor : AuthUser,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅系统管理员或复核活动负责人可登记受控系统")
  }
  let code = json_str(body, "code", "").trim().to_owned()
  let name = json_str(body, "name", "").trim().to_owned()
  if code == "" {
    raise @plugin_kit.BadRequest("SYSTEM_CODE_REQUIRED", "系统编号 code 必填")
  }
  if name == "" {
    raise @plugin_kit.BadRequest("SYSTEM_NAME_REQUIRED", "系统名称 name 必填")
  }
  let desc = json_str(body, "description", "").trim().to_owned()
  let owner_id = json_int_opt(body, "ownerId", "owner_id", actor.userid)
  let owner_name = json_str_opt(body, "ownerName", "owner_name", actor.nickname)
  let source_policy = json_str_opt(
    body,
    "sourcePolicy",
    "source_policy",
    "full_export_required",
  )
  let status = json_str(body, "status", "active")
  if status != "draft" && status != "active" {
    raise @plugin_kit.BadRequest("INVALID_STATUS", "系统初始状态仅支持 draft 或 active")
  }
  let dom = json_str_opt(
    body,
    "domainId",
    "domain_id",
    if actor.domain_id == "*" { DEFAULT_DOMAIN_ID } else { actor.domain_id },
  )
  if !actor.can_access_domain(dom) {
    raise @plugin_kit.Forbidden("无权在该业务域登记系统")
  }
  let id = self.next_id("sys")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO review_systems(id, workspace_id, domain_id, code, name, description, owner_id, owner_name, source_policy, status, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, actor.workspace_id)
  bind_str(stmt, 3, dom)
  bind_str(stmt, 4, code)
  bind_str(stmt, 5, name)
  bind_str(stmt, 6, desc)
  bind_int(stmt, 7, owner_id)
  bind_str(stmt, 8, owner_name)
  bind_str(stmt, 9, source_policy)
  bind_str(stmt, 10, status)
  bind_str(stmt, 11, now)
  bind_str(stmt, 12, now)
  try {
    while stmt.step() {
      ()
    }
    finish_stmt(stmt)
  } catch {
    e => {
      finish_stmt(stmt)
      let msg = @debug.to_string(e)
      if msg.contains("UNIQUE") {
        raise @plugin_kit.Conflict("SYSTEM_CODE_EXISTS", "系统编号 \{code} 已存在")
      }
      raise @plugin_kit.Internal("创建系统失败: \{msg}")
    }
  }
  let res : Map[String, Json] = Map([])
  res["id"] = Json::string(id)
  res["domainId"] = Json::string(dom)
  res["code"] = Json::string(code)
  res["name"] = Json::string(name)
  res["description"] = Json::string(desc)
  res["ownerId"] = Json::number(owner_id.to_double())
  res["ownerName"] = Json::string(owner_name)
  res["sourcePolicy"] = Json::string(source_policy)
  res["status"] = Json::string(status)
  res["version"] = Json::number(1.0)
  res["createdAt"] = Json::string(now)
  self.append_audit(
    dom,
    "review_system",
    id,
    actor,
    "system.create",
    "{}",
    Json::object(res).stringify(),
    "登记受控系统 \{code}",
    req_id,
  )
  Json::object(res)
}

///|
/// Parse grant rows from either structured `grants` JSON array or `csvText` / `csv_text`.
/// Strictly rejects forbidden credential/password columns or fields!
pub fn parse_snapshot_grants_input(
  body : Map[String, Json],
) -> (Array[ParsedGrantInput], Array[Json]) raise @plugin_kit.ApiFail {
  let valid : Array[ParsedGrantInput] = []
  let errors : Array[Json] = []
  let seen_source_keys : Map[String, Bool] = Map([])

  // 1. Structured JSON array `grants`
  match body.get("grants") {
    Some(Array(items)) => {
      if items.length() > MAX_IMPORT_ROWS {
        raise @plugin_kit.PayloadTooLarge("单次快照最多支持 \{MAX_IMPORT_ROWS} 行授权记录")
      }
      let mut idx = 0
      for item in items {
        idx = idx + 1
        match item {
          Object(gm) => {
            // Check forbidden credential fields
            for k, _ in gm {
              if is_forbidden_credential_key(k) {
                raise @plugin_kit.BadRequest(
                  "CREDENTIAL_FIELD_FORBIDDEN",
                  "权限快照严禁包含密码、令牌或密钥字段（检测到: \{k}）",
                )
              }
            }
            let src_key = json_str_opt(
              gm,
              "sourceKey",
              "source_key",
              "ROW-\{idx}",
            )
              .trim()
              .to_owned()
            let acc_id = json_str_opt(
              gm,
              "externalAccountId",
              "external_account_id",
              "",
            )
              .trim()
              .to_owned()
            let disp = json_str_opt(gm, "displayName", "display_name", acc_id)
              .trim()
              .to_owned()
            let ptype = json_str_opt(
              gm,
              "principalType",
              "principal_type",
              "employee",
            )
              .trim()
              .to_owned()
            let host_uid = json_int_opt(gm, "hostUserId", "host_user_id", 0)
            let owner_id = json_int_opt(gm, "ownerId", "owner_id", 0)
            let owner_name = json_str_opt(gm, "ownerName", "owner_name", "")
              .trim()
              .to_owned()
            let dept = json_str(gm, "department", "").trim().to_owned()
            let emp_st = json_str_opt(
              gm,
              "employmentStatus",
              "employment_status",
              "active",
            )
              .trim()
              .to_owned()
            let acc_exp = json_str_opt(
              gm,
              "accountExpiresAt",
              "account_expires_at",
              "",
            )
              .trim()
              .to_owned()
            let res_key = json_str_opt(gm, "resourceKey", "resource_key", "")
              .trim()
              .to_owned()
            let perm_key = json_str_opt(
              gm,
              "permissionKey",
              "permission_key",
              "",
            )
              .trim()
              .to_owned()
            let ent_title = json_str_opt(
              gm,
              "entitlementTitle",
              "entitlement_title",
              "\{res_key}:\{perm_key}",
            )
              .trim()
              .to_owned()
            let risk = json_str_opt(gm, "riskLevel", "risk_level", "low")
              .trim()
              .to_owned()
            let path = json_str_opt(gm, "grantPath", "grant_path", "direct")
              .trim()
              .to_owned()
            let last_act = json_str_opt(gm, "lastActiveAt", "last_active_at", "")
              .trim()
              .to_owned()
            let valid_until = json_str_opt(gm, "validUntil", "valid_until", "")
              .trim()
              .to_owned()

            let row_errs : Array[String] = []
            if acc_id == "" {
              row_errs.push("external_account_id 必填")
            }
            if res_key == "" || perm_key == "" {
              row_errs.push("resource_key 与 permission_key 必填")
            }
            if !is_valid_principal_type(ptype) {
              row_errs.push("非法 principal_type: \{ptype}")
            }
            if !is_valid_risk_level(risk) {
              row_errs.push("非法 risk_level: \{risk}")
            }
            if !is_valid_employment_status(emp_st) {
              row_errs.push("非法 employment_status: \{emp_st}")
            }
            if seen_source_keys.contains(src_key) {
              row_errs.push("重复 source_key: \{src_key}")
            }
            if row_errs.length() > 0 {
              let em : Map[String, Json] = Map([])
              em["rowNo"] = Json::number(idx.to_double())
              em["sourceKey"] = Json::string(src_key)
              em["error"] = Json::string(row_errs.join("；"))
              errors.push(Json::object(em))
              continue
            }
            seen_source_keys[src_key] = true
            let missing : Array[String] = []
            if ptype == "service_account" && owner_id <= 0 {
              missing.push("owner_id")
            }
            if ptype == "orphan" && owner_id <= 0 {
              missing.push("owner_id")
            }
            if dept == "" {
              missing.push("department")
            }
            if last_act == "" {
              missing.push("last_active_at")
            }
            valid.push({
              row_no: idx,
              source_key: src_key,
              external_account_id: acc_id,
              display_name: if disp == "" { acc_id } else { disp },
              principal_type: ptype,
              host_user_id: host_uid,
              owner_id,
              owner_name,
              department: dept,
              employment_status: emp_st,
              account_expires_at: acc_exp,
              resource_key: res_key,
              permission_key: perm_key,
              entitlement_title: if ent_title == "" {
                "\{res_key}:\{perm_key}"
              } else {
                ent_title
              },
              risk_level: risk,
              grant_path: if path == "" { "direct" } else { path },
              last_active_at: last_act,
              valid_until,
              missing_fields: missing,
            })
          }
          _ => {
            let em : Map[String, Json] = Map([])
            em["rowNo"] = Json::number(idx.to_double())
            em["error"] = Json::string("授权行必须为 JSON 对象")
            errors.push(Json::object(em))
          }
        }
      }
      return (valid, errors)
    }
    _ => ()
  }

  // 2. CSV text input (`csvText` or `csv_text`)
  let csv_text = json_str_opt(body, "csvText", "csv_text", "")
  if csv_text.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest(
      "GRANTS_OR_CSV_REQUIRED",
      "请提供 grants 数组或 csvText 权限快照内容",
    )
  }
  let rows = parse_csv_rows(csv_text)
  if rows.length() < 2 {
    raise @plugin_kit.BadRequest(
      "CSV_EMPTY",
      "CSV 内容至少包含表头和一条授权记录",
    )
  }
  if rows.length() - 1 > MAX_IMPORT_ROWS {
    raise @plugin_kit.PayloadTooLarge("单次 CSV 导入最多支持 \{MAX_IMPORT_ROWS} 行")
  }
  let header = rows[0]
  let col_map : Map[String, Int] = Map([])
  for i = 0; i < header.length(); i = i + 1 {
    let col_name = header[i].trim().to_owned().to_lower()
    if is_forbidden_credential_key(col_name) {
      raise @plugin_kit.BadRequest(
        "CREDENTIAL_FIELD_FORBIDDEN",
        "权限快照 CSV 严禁包含密码、令牌或密钥列（检测到列: \{header[i]}）",
      )
    }
    col_map[col_name] = i
  }
  let get_col = fn(row : Array[String], name : String, def : String) -> String {
    match col_map.get(name) {
      Some(ci) if ci < row.length() => {
        let v = row[ci].trim().to_owned()
        if v == "" { def } else { v }
      }
      _ => def
    }
  }
  for r = 1; r < rows.length(); r = r + 1 {
    let row = rows[r]
    let src_key = get_col(row, "source_key", "CSV-ROW-\{r}")
    let acc_id = get_col(row, "external_account_id", "")
    let disp = get_col(row, "display_name", acc_id)
    let ptype = get_col(row, "principal_type", "employee")
    let host_uid = @string.parse_int(get_col(row, "host_user_id", "0")) catch {
      _ => 0
    }
    let owner_id = @string.parse_int(get_col(row, "owner_id", "0")) catch {
      _ => 0
    }
    let owner_name = get_col(row, "owner_name", "")
    let dept = get_col(row, "department", "")
    let emp_st = get_col(row, "employment_status", "active")
    let acc_exp = get_col(row, "account_expires_at", "")
    let res_key = get_col(row, "resource_key", "")
    let perm_key = get_col(row, "permission_key", "")
    let ent_title = get_col(
      row,
      "entitlement_title",
      "\{res_key}:\{perm_key}",
    )
    let risk = get_col(row, "risk_level", "low")
    let path = get_col(row, "grant_path", "direct")
    let last_act = get_col(row, "last_active_at", "")
    let valid_until = get_col(row, "valid_until", "")

    let row_errs : Array[String] = []
    if acc_id == "" {
      row_errs.push("external_account_id 必填")
    }
    if res_key == "" || perm_key == "" {
      row_errs.push("resource_key 与 permission_key 必填")
    }
    if !is_valid_principal_type(ptype) {
      row_errs.push("非法 principal_type: \{ptype}")
    }
    if !is_valid_risk_level(risk) {
      row_errs.push("非法 risk_level: \{risk}")
    }
    if !is_valid_employment_status(emp_st) {
      row_errs.push("非法 employment_status: \{emp_st}")
    }
    if seen_source_keys.contains(src_key) {
      row_errs.push("重复 source_key: \{src_key}")
    }
    if row_errs.length() > 0 {
      let em : Map[String, Json] = Map([])
      em["rowNo"] = Json::number(r.to_double())
      em["sourceKey"] = Json::string(src_key)
      em["error"] = Json::string(row_errs.join("；"))
      errors.push(Json::object(em))
      continue
    }
    seen_source_keys[src_key] = true
    let missing : Array[String] = []
    if (ptype == "service_account" || ptype == "orphan") && owner_id <= 0 {
      missing.push("owner_id")
    }
    if dept == "" {
      missing.push("department")
    }
    if last_act == "" {
      missing.push("last_active_at")
    }
    valid.push({
      row_no: r,
      source_key: src_key,
      external_account_id: acc_id,
      display_name: disp,
      principal_type: ptype,
      host_user_id: host_uid,
      owner_id,
      owner_name,
      department: dept,
      employment_status: emp_st,
      account_expires_at: acc_exp,
      resource_key: res_key,
      permission_key: perm_key,
      entitlement_title: ent_title,
      risk_level: risk,
      grant_path: path,
      last_active_at: last_act,
      valid_until,
      missing_fields: missing,
    })
  }
  (valid, errors)
}

///|
/// AR-01: Analyze snapshot rows to classify anomalies (terminated employees, ownerless service/orphan accounts, expiring externals, multi-path inheritances, missing fields).
/// Never auto-deletes any account!
fn analyze_snapshot_anomalies(
  rows : Array[ParsedGrantInput],
  as_of_ymd : String,
) -> (Array[Json], Int32, Int32, Int32, Int32, Array[Json]) {
  let anomalies : Array[Json] = []
  let seen_anom : Map[String, Bool] = Map([])
  let mut terminated_cnt = 0
  let mut orphan_cnt = 0
  let mut expiring_cnt = 0
  let mut missing_field_cnt = 0

  // Track multi-path grants per (account, resource, perm)
  let path_map : Map[String, Array[String]] = Map([])

  for g in rows {
    if g.missing_fields.length() > 0 {
      missing_field_cnt = missing_field_cnt + 1
    }
    let eff_k = "\{g.external_account_id}::\{g.resource_key}::\{g.permission_key}"
    match path_map.get(eff_k) {
      Some(arr) => {
        if !arr.contains(g.grant_path) {
          arr.push(g.grant_path)
        }
      }
      None => path_map[eff_k] = [g.grant_path]
    }

    if g.employment_status == "terminated" {
      let ak = "terminated:\{g.external_account_id}"
      if !seen_anom.contains(ak) {
        seen_anom[ak] = true
        terminated_cnt = terminated_cnt + 1
        let a : Map[String, Json] = Map([])
        a["kind"] = Json::string("terminated_employee")
        a["severity"] = Json::string("high")
        a["externalAccountId"] = Json::string(g.external_account_id)
        a["displayName"] = Json::string(g.display_name)
        a["message"] = Json::string(
          "已离职员工仍持有系统授权（不自动删账号，须经复核回收与独立核验）",
        )
        anomalies.push(Json::object(a))
      }
    }

    if (g.principal_type == "service_account" || g.principal_type == "orphan") &&
      g.owner_id <= 0 {
      let ak = "ownerless:\{g.external_account_id}"
      if !seen_anom.contains(ak) {
        seen_anom[ak] = true
        orphan_cnt = orphan_cnt + 1
        let a : Map[String, Json] = Map([])
        a["kind"] = Json::string("ownerless_service_account")
        a["severity"] = Json::string("high")
        a["externalAccountId"] = Json::string(g.external_account_id)
        a["displayName"] = Json::string(g.display_name)
        a["message"] = Json::string(
          "服务/孤儿账号缺少责任人（活动启动前将进入异常/待认领队列，不默许保留）",
        )
        anomalies.push(Json::object(a))
      }
    }

    let is_expiring = g.employment_status == "expiring" ||
      (g.principal_type == "external" && g.account_expires_at != "" &&
      (ymd_lte(g.account_expires_at, as_of_ymd) || g.account_expires_at <= "2027-04-30"))
    if is_expiring && g.principal_type == "external" {
      let ak = "expiring:\{g.external_account_id}"
      if !seen_anom.contains(ak) {
        seen_anom[ak] = true
        expiring_cnt = expiring_cnt + 1
        let a : Map[String, Json] = Map([])
        a["kind"] = Json::string("expiring_external")
        a["severity"] = Json::string("medium")
        a["externalAccountId"] = Json::string(g.external_account_id)
        a["displayName"] = Json::string(g.display_name)
        a["expiresAt"] = Json::string(g.account_expires_at)
        a["message"] = Json::string(
          "外部协作者账号即将到期或已临期（\{g.account_expires_at}），须明确撤销或限期例外",
        )
        anomalies.push(Json::object(a))
      }
    }
  }

  let multi_paths : Array[Json] = []
  for k, paths in path_map {
    if paths.length() > 1 {
      let m : Map[String, Json] = Map([])
      m["effectiveKey"] = Json::string(k)
      m["pathCount"] = Json::number(paths.length().to_double())
      m["paths"] = Json::array(paths.map(Json::string))
      multi_paths.push(Json::object(m))
    }
  }
  (
    anomalies,
    terminated_cnt,
    orphan_cnt,
    expiring_cnt,
    missing_field_cnt,
    multi_paths,
  )
}

///|
pub fn Store::preview_snapshot(
  self : Store,
  actor : AuthUser,
  body : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  let system_id = json_str_opt(body, "systemId", "system_id", "")
    .trim()
    .to_owned()
  if system_id == "" {
    raise @plugin_kit.BadRequest("SYSTEM_ID_REQUIRED", "systemId 必填")
  }
  let dom = match self.get_system_domain(system_id) {
    Some(d) if actor.can_access_domain(d) => d
    _ => raise @plugin_kit.NotFound("目标系统不存在或无访问权限")
  }
  let _ = dom
  let ext_key = json_str_opt(body, "externalKey", "external_key", "PREVIEW")
    .trim()
    .to_owned()
  let is_complete = json_bool_opt(body, "isComplete", "is_complete", true)
  let coverage = json_str_opt(
    body,
    "coverageManifest",
    "coverage_manifest",
    if is_complete { "full_system" } else { "partial_export" },
  )
  let covered_depts = json_str_array(body, "coveredDepartments")
  let (valid, errors) = parse_snapshot_grants_input(body)
  let (
    anomalies,
    terminated_cnt,
    orphan_cnt,
    expiring_cnt,
    missing_field_cnt,
    multi_paths,
  ) = analyze_snapshot_anomalies(valid, today_ymd_utc())

  let res : Map[String, Json] = Map([])
  res["systemId"] = Json::string(system_id)
  res["externalKey"] = Json::string(ext_key)
  res["isComplete"] = Json::boolean(is_complete)
  res["coverageManifest"] = Json::string(coverage)
  res["coveredDepartments"] = Json::array(covered_depts.map(Json::string))
  res["totalRows"] = Json::number((valid.length() + errors.length()).to_double())
  res["validRows"] = Json::number(valid.length().to_double())
  res["errorRows"] = Json::number(errors.length().to_double())
  res["errors"] = Json::array(errors)
  res["anomalies"] = Json::array(anomalies)
  res["terminatedCount"] = Json::number(terminated_cnt.to_double())
  res["orphanCount"] = Json::number(orphan_cnt.to_double())
  res["expiringCount"] = Json::number(expiring_cnt.to_double())
  res["missingFieldCount"] = Json::number(missing_field_cnt.to_double())
  res["multiPathGrants"] = Json::array(multi_paths)
  res["autoDeletedCount"] = Json::number(0.0)
  res["canCommit"] = Json::boolean(valid.length() > 0 && errors.length() == 0)
  Json::object(res)
}

///|
fn Store::upsert_principal(
  self : Store,
  workspace_id : String,
  domain_id : String,
  system_id : String,
  g : ParsedGrantInput,
  now : String,
) -> String raise @plugin_kit.ApiFail {
  let q = prepare_stmt(
    self.conn,
    "SELECT id FROM principals WHERE workspace_id = ? AND system_id = ? AND external_account_id = ?",
  )
  bind_str(q, 1, workspace_id)
  bind_str(q, 2, system_id)
  bind_str(q, 3, g.external_account_id)
  let mut existing_id = ""
  try {
    if q.step() {
      existing_id = col_str(q, 0)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)

  if existing_id != "" {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE principals SET display_name = ?, principal_type = ?, host_user_id = CASE WHEN ? > 0 THEN ? ELSE host_user_id END, owner_id = CASE WHEN ? > 0 THEN ? ELSE owner_id END, owner_name = CASE WHEN ? != '' THEN ? ELSE owner_name END, department = CASE WHEN ? != '' THEN ? ELSE department END, employment_status = ?, account_expires_at = CASE WHEN ? != '' THEN ? ELSE account_expires_at END, last_active_at = CASE WHEN ? != '' THEN ? ELSE last_active_at END, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(upd, 1, g.display_name)
    bind_str(upd, 2, g.principal_type)
    bind_int(upd, 3, g.host_user_id)
    bind_int(upd, 4, g.host_user_id)
    bind_int(upd, 5, g.owner_id)
    bind_int(upd, 6, g.owner_id)
    bind_str(upd, 7, g.owner_name)
    bind_str(upd, 8, g.owner_name)
    bind_str(upd, 9, g.department)
    bind_str(upd, 10, g.department)
    bind_str(upd, 11, g.employment_status)
    bind_str(upd, 12, g.account_expires_at)
    bind_str(upd, 13, g.account_expires_at)
    bind_str(upd, 14, g.last_active_at)
    bind_str(upd, 15, g.last_active_at)
    bind_str(upd, 16, now)
    bind_str(upd, 17, existing_id)
    step_and_finalize(upd)
    return existing_id
  }

  let new_id = self.next_id("pr")
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO principals(id, workspace_id, domain_id, system_id, external_account_id, display_name, principal_type, host_user_id, owner_id, owner_name, department, employment_status, account_expires_at, last_active_at, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)",
  )
  bind_str(ins, 1, new_id)
  bind_str(ins, 2, workspace_id)
  bind_str(ins, 3, domain_id)
  bind_str(ins, 4, system_id)
  bind_str(ins, 5, g.external_account_id)
  bind_str(ins, 6, g.display_name)
  bind_str(ins, 7, g.principal_type)
  bind_int(ins, 8, g.host_user_id)
  bind_int(ins, 9, g.owner_id)
  bind_str(ins, 10, g.owner_name)
  bind_str(ins, 11, g.department)
  bind_str(ins, 12, g.employment_status)
  bind_str(ins, 13, g.account_expires_at)
  bind_str(ins, 14, g.last_active_at)
  bind_str(ins, 15, now)
  bind_str(ins, 16, now)
  step_and_finalize(ins)
  new_id
}

///|
fn Store::upsert_entitlement(
  self : Store,
  workspace_id : String,
  domain_id : String,
  system_id : String,
  g : ParsedGrantInput,
  now : String,
) -> String raise @plugin_kit.ApiFail {
  let q = prepare_stmt(
    self.conn,
    "SELECT id FROM entitlements WHERE workspace_id = ? AND system_id = ? AND resource_key = ? AND permission_key = ?",
  )
  bind_str(q, 1, workspace_id)
  bind_str(q, 2, system_id)
  bind_str(q, 3, g.resource_key)
  bind_str(q, 4, g.permission_key)
  let mut existing_id = ""
  try {
    if q.step() {
      existing_id = col_str(q, 0)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if existing_id != "" {
    return existing_id
  }
  let new_id = self.next_id("ent")
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO entitlements(id, workspace_id, domain_id, system_id, resource_key, permission_key, title, risk_level, resource_owner_id, resource_owner_name, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, 1)",
  )
  bind_str(ins, 1, new_id)
  bind_str(ins, 2, workspace_id)
  bind_str(ins, 3, domain_id)
  bind_str(ins, 4, system_id)
  bind_str(ins, 5, g.resource_key)
  bind_str(ins, 6, g.permission_key)
  bind_str(ins, 7, g.entitlement_title)
  bind_str(ins, 8, g.risk_level)
  bind_str(ins, 9, now)
  bind_str(ins, 10, now)
  step_and_finalize(ins)
  new_id
}

///|
pub fn Store::commit_snapshot(
  self : Store,
  actor : AuthUser,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner || actor.is_verifier || actor.is_executor) {
    raise @plugin_kit.Forbidden("无权提交权限快照")
  }
  let system_id = json_str_opt(body, "systemId", "system_id", "")
    .trim()
    .to_owned()
  let ext_key = json_str_opt(body, "externalKey", "external_key", "")
    .trim()
    .to_owned()
  if system_id == "" || ext_key == "" {
    raise @plugin_kit.BadRequest(
      "SNAPSHOT_FIELDS_REQUIRED",
      "systemId 与 externalKey 必填",
    )
  }
  let dom = match self.get_system_domain(system_id) {
    Some(d) if actor.can_access_domain(d) => d
    _ => raise @plugin_kit.NotFound("目标系统不存在或无访问权限")
  }
  let is_complete = json_bool_opt(body, "isComplete", "is_complete", true)
  let coverage = json_str_opt(
    body,
    "coverageManifest",
    "coverage_manifest",
    if is_complete { "full_system" } else { "partial_export" },
  )
  let covered_depts = json_str_array(body, "coveredDepartments")
  let captured_at = json_str_opt(
    body,
    "capturedAt",
    "captured_at",
    @plugin_kit.now_iso(),
  )

  // Allow empty grants ONLY if explicitly committing a post-revocation empty full snapshot
  let allow_empty = json_bool_opt(body, "allowEmpty", "allow_empty", false)
  let (valid, errors) = if allow_empty &&
    body.get("grants") is Some(Array(arr)) &&
    arr.length() == 0 {
    ([], [])
  } else {
    parse_snapshot_grants_input(body)
  }

  if errors.length() > 0 {
    raise @plugin_kit.BadRequest(
      "SNAPSHOT_HAS_BAD_ROWS",
      "快照包含 \{errors.length()} 条错误行，已阻止提交以防止半张快照落地",
    )
  }

  let (
    anomalies,
    terminated_cnt,
    orphan_cnt,
    expiring_cnt,
    missing_field_cnt,
    multi_paths,
  ) = analyze_snapshot_anomalies(valid, today_ymd_utc())

  let now = @plugin_kit.now_iso()
  let snap_id = self.next_id("snap")
  let digest = @plugin_kit.sha256_hex(
    @utf8.encode("\{system_id}|\{ext_key}|\{valid.length()}|\{now}"),
  )

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins_s = prepare_stmt(
      self.conn,
      "INSERT INTO snapshots(id, workspace_id, domain_id, system_id, external_key, captured_at, coverage_manifest, covered_departments_json, is_complete, status, grant_count, missing_field_count, orphan_count, terminated_count, expiring_count, file_digest, created_by, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'committed', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)",
    )
    bind_str(ins_s, 1, snap_id)
    bind_str(ins_s, 2, actor.workspace_id)
    bind_str(ins_s, 3, dom)
    bind_str(ins_s, 4, system_id)
    bind_str(ins_s, 5, ext_key)
    bind_str(ins_s, 6, captured_at)
    bind_str(ins_s, 7, coverage)
    bind_str(ins_s, 8, str_array_to_json_str(covered_depts))
    bind_bool(ins_s, 9, is_complete)
    bind_int(ins_s, 10, valid.length())
    bind_int(ins_s, 11, missing_field_cnt)
    bind_int(ins_s, 12, orphan_cnt)
    bind_int(ins_s, 13, terminated_cnt)
    bind_int(ins_s, 14, expiring_cnt)
    bind_str(ins_s, 15, digest)
    bind_int(ins_s, 16, actor.userid)
    bind_str(ins_s, 17, now)
    bind_str(ins_s, 18, now)
    try {
      while ins_s.step() {
        ()
      }
      finish_stmt(ins_s)
    } catch {
      e => {
        finish_stmt(ins_s)
        let msg = @debug.to_string(e)
        if msg.contains("UNIQUE") {
          raise @plugin_kit.Conflict(
            "SNAPSHOT_KEY_EXISTS",
            "该系统快照编号 \{ext_key} 已冻结存在，不可覆盖",
          )
        }
        raise @plugin_kit.Internal("保存快照失败: \{msg}")
      }
    }

    for g in valid {
      let pid = self.upsert_principal(actor.workspace_id, dom, system_id, g, now)
      let eid = self.upsert_entitlement(actor.workspace_id, dom, system_id, g, now)
      let eff_key = compute_effective_key(system_id, pid, eid)
      let fp = compute_grant_fingerprint(
        system_id,
        g.external_account_id,
        g.resource_key,
        g.permission_key,
        g.grant_path,
      )
      let gid = self.next_id("sg")
      let ins_g = prepare_stmt(
        self.conn,
        "INSERT INTO snapshot_grants(id, workspace_id, domain_id, snapshot_id, principal_id, entitlement_id, effective_key, grant_path, grant_fingerprint, source_key, last_active_at, valid_until, missing_fields_json, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(ins_g, 1, gid)
      bind_str(ins_g, 2, actor.workspace_id)
      bind_str(ins_g, 3, dom)
      bind_str(ins_g, 4, snap_id)
      bind_str(ins_g, 5, pid)
      bind_str(ins_g, 6, eid)
      bind_str(ins_g, 7, eff_key)
      bind_str(ins_g, 8, g.grant_path)
      bind_str(ins_g, 9, fp)
      bind_str(ins_g, 10, g.source_key)
      bind_str(ins_g, 11, g.last_active_at)
      bind_str(ins_g, 12, g.valid_until)
      bind_str(ins_g, 13, str_array_to_json_str(g.missing_fields))
      bind_str(ins_g, 14, now)
      step_and_finalize(ins_g)
    }

    self.append_audit(
      dom,
      "snapshot",
      snap_id,
      actor,
      "snapshot.commit",
      "{}",
      "{\"externalKey\":\"\{ext_key}\",\"grantCount\":\{valid.length()},\"isComplete\":\{is_complete}}",
      "冻结权限快照 \{ext_key}",
      req_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let res : Map[String, Json] = Map([])
  res["id"] = Json::string(snap_id)
  res["systemId"] = Json::string(system_id)
  res["domainId"] = Json::string(dom)
  res["externalKey"] = Json::string(ext_key)
  res["capturedAt"] = Json::string(captured_at)
  res["coverageManifest"] = Json::string(coverage)
  res["coveredDepartments"] = Json::array(covered_depts.map(Json::string))
  res["isComplete"] = Json::boolean(is_complete)
  res["status"] = Json::string("committed")
  res["grantCount"] = Json::number(valid.length().to_double())
  res["missingFieldCount"] = Json::number(missing_field_cnt.to_double())
  res["orphanCount"] = Json::number(orphan_cnt.to_double())
  res["terminatedCount"] = Json::number(terminated_cnt.to_double())
  res["expiringCount"] = Json::number(expiring_cnt.to_double())
  res["fileDigest"] = Json::string(digest)
  res["anomalies"] = Json::array(anomalies)
  res["multiPathGrants"] = Json::array(multi_paths)
  res["version"] = Json::number(1.0)
  Json::object(res)
}

///|
pub fn Store::list_snapshots(
  self : Store,
  actor : AuthUser,
  system_id~ : String = "",
) -> Array[Json] raise @plugin_kit.ApiFail {
  let out : Array[Json] = []
  let sql = if system_id != "" {
    "SELECT sn.id, sn.domain_id, sn.system_id, s.code, s.name, sn.external_key, sn.captured_at, sn.coverage_manifest, sn.covered_departments_json, sn.is_complete, sn.status, sn.grant_count, sn.missing_field_count, sn.orphan_count, sn.terminated_count, sn.expiring_count, sn.file_digest, sn.created_at, sn.row_version FROM snapshots sn JOIN review_systems s ON s.id = sn.system_id WHERE sn.workspace_id = ? AND sn.system_id = ? ORDER BY sn.captured_at DESC"
  } else {
    "SELECT sn.id, sn.domain_id, sn.system_id, s.code, s.name, sn.external_key, sn.captured_at, sn.coverage_manifest, sn.covered_departments_json, sn.is_complete, sn.status, sn.grant_count, sn.missing_field_count, sn.orphan_count, sn.terminated_count, sn.expiring_count, sn.file_digest, sn.created_at, sn.row_version FROM snapshots sn JOIN review_systems s ON s.id = sn.system_id WHERE sn.workspace_id = ? ORDER BY sn.captured_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, actor.workspace_id)
  if system_id != "" {
    bind_str(stmt, 2, system_id)
  }
  try {
    while stmt.step() {
      let dom = col_str(stmt, 1)
      if !actor.can_access_domain(dom) {
        continue
      }
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["domainId"] = Json::string(dom)
      m["systemId"] = Json::string(col_str(stmt, 2))
      m["systemCode"] = Json::string(col_str(stmt, 3))
      m["systemName"] = Json::string(col_str(stmt, 4))
      m["externalKey"] = Json::string(col_str(stmt, 5))
      m["capturedAt"] = Json::string(col_str(stmt, 6))
      m["coverageManifest"] = Json::string(col_str(stmt, 7))
      m["coveredDepartments"] = Json::array(
        parse_json_str_array(col_str(stmt, 8)).map(Json::string),
      )
      m["isComplete"] = Json::boolean(col_bool(stmt, 9))
      m["status"] = Json::string(col_str(stmt, 10))
      m["grantCount"] = Json::number(col_int(stmt, 11).to_double())
      m["missingFieldCount"] = Json::number(col_int(stmt, 12).to_double())
      m["orphanCount"] = Json::number(col_int(stmt, 13).to_double())
      m["terminatedCount"] = Json::number(col_int(stmt, 14).to_double())
      m["expiringCount"] = Json::number(col_int(stmt, 15).to_double())
      m["fileDigest"] = Json::string(col_str(stmt, 16))
      m["createdAt"] = Json::string(col_str(stmt, 17))
      m["version"] = Json::number(col_int(stmt, 18).to_double())
      out.push(Json::object(m))
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_snapshot(
  self : Store,
  actor : AuthUser,
  snap_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT sn.id, sn.domain_id, sn.system_id, s.code, s.name, sn.external_key, sn.captured_at, sn.coverage_manifest, sn.covered_departments_json, sn.is_complete, sn.status, sn.grant_count, sn.missing_field_count, sn.orphan_count, sn.terminated_count, sn.expiring_count, sn.file_digest, sn.created_at, sn.row_version FROM snapshots sn JOIN review_systems s ON s.id = sn.system_id WHERE sn.id = ? AND sn.workspace_id = ?",
  )
  bind_str(stmt, 1, snap_id)
  bind_str(stmt, 2, actor.workspace_id)
  let m : Map[String, Json] = Map([])
  let mut found = false
  let mut dom = ""
  try {
    if stmt.step() {
      dom = col_str(stmt, 1)
      if actor.can_access_domain(dom) {
        found = true
        m["id"] = Json::string(col_str(stmt, 0))
        m["domainId"] = Json::string(dom)
        m["systemId"] = Json::string(col_str(stmt, 2))
        m["systemCode"] = Json::string(col_str(stmt, 3))
        m["systemName"] = Json::string(col_str(stmt, 4))
        m["externalKey"] = Json::string(col_str(stmt, 5))
        m["capturedAt"] = Json::string(col_str(stmt, 6))
        m["coverageManifest"] = Json::string(col_str(stmt, 7))
        m["coveredDepartments"] = Json::array(
          parse_json_str_array(col_str(stmt, 8)).map(Json::string),
        )
        m["isComplete"] = Json::boolean(col_bool(stmt, 9))
        m["status"] = Json::string(col_str(stmt, 10))
        m["grantCount"] = Json::number(col_int(stmt, 11).to_double())
        m["missingFieldCount"] = Json::number(col_int(stmt, 12).to_double())
        m["orphanCount"] = Json::number(col_int(stmt, 13).to_double())
        m["terminatedCount"] = Json::number(col_int(stmt, 14).to_double())
        m["expiringCount"] = Json::number(col_int(stmt, 15).to_double())
        m["fileDigest"] = Json::string(col_str(stmt, 16))
        m["createdAt"] = Json::string(col_str(stmt, 17))
        m["version"] = Json::number(col_int(stmt, 18).to_double())
      }
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  if !found {
    raise @plugin_kit.NotFound("权限快照不存在或无访问权限")
  }

  let mask_pii = actor.is_auditor && !actor.is_admin && !actor.is_campaign_owner
  let grants : Array[Json] = []
  let gs = prepare_stmt(
    self.conn,
    "SELECT sg.id, sg.effective_key, sg.grant_path, sg.grant_fingerprint, sg.source_key, sg.last_active_at, sg.valid_until, sg.missing_fields_json, p.external_account_id, p.display_name, p.principal_type, p.owner_id, p.owner_name, p.department, p.employment_status, p.account_expires_at, e.resource_key, e.permission_key, e.title, e.risk_level FROM snapshot_grants sg JOIN principals p ON p.id = sg.principal_id JOIN entitlements e ON e.id = sg.entitlement_id WHERE sg.snapshot_id = ? ORDER BY sg.source_key ASC",
  )
  bind_str(gs, 1, snap_id)
  try {
    while gs.step() {
      let gm : Map[String, Json] = Map([])
      let raw_acc = col_str(gs, 8)
      gm["id"] = Json::string(col_str(gs, 0))
      gm["effectiveKey"] = Json::string(col_str(gs, 1))
      gm["grantPath"] = Json::string(col_str(gs, 2))
      gm["grantFingerprint"] = Json::string(col_str(gs, 3))
      gm["sourceKey"] = Json::string(col_str(gs, 4))
      gm["lastActiveAt"] = Json::string(col_str(gs, 5))
      gm["validUntil"] = Json::string(col_str(gs, 6))
      gm["missingFields"] = Json::array(
        parse_json_str_array(col_str(gs, 7)).map(Json::string),
      )
      gm["externalAccountId"] = Json::string(
        if mask_pii { mask_account_id(raw_acc) } else { raw_acc },
      )
      gm["displayName"] = Json::string(
        if mask_pii { mask_account_id(col_str(gs, 9)) } else { col_str(gs, 9) },
      )
      gm["principalType"] = Json::string(col_str(gs, 10))
      gm["ownerId"] = Json::number(col_int(gs, 11).to_double())
      gm["ownerName"] = Json::string(col_str(gs, 12))
      gm["department"] = Json::string(col_str(gs, 13))
      gm["employmentStatus"] = Json::string(col_str(gs, 14))
      gm["accountExpiresAt"] = Json::string(col_str(gs, 15))
      gm["resourceKey"] = Json::string(col_str(gs, 16))
      gm["permissionKey"] = Json::string(col_str(gs, 17))
      gm["entitlementTitle"] = Json::string(col_str(gs, 18))
      gm["riskLevel"] = Json::string(col_str(gs, 19))
      grants.push(Json::object(gm))
    }
  } catch {
    e => {
      finish_stmt(gs)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(gs)
  m["grants"] = Json::array(grants)
  m["redacted"] = Json::boolean(mask_pii)
  Json::object(m)
}

///|
pub fn Store::list_principals(
  self : Store,
  actor : AuthUser,
  system_id~ : String = "",
  anomaly_only~ : Bool = false,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let out : Array[Json] = []
  let mask_pii = actor.is_auditor && !actor.is_admin && !actor.is_campaign_owner
  let sql = if system_id != "" {
    "SELECT p.id, p.domain_id, p.system_id, s.code, p.external_account_id, p.display_name, p.principal_type, p.host_user_id, p.owner_id, p.owner_name, p.department, p.employment_status, p.account_expires_at, p.last_active_at, (SELECT COUNT(*) FROM snapshot_grants sg WHERE sg.principal_id = p.id) AS grant_count FROM principals p JOIN review_systems s ON s.id = p.system_id WHERE p.workspace_id = ? AND p.system_id = ? ORDER BY p.employment_status DESC, p.external_account_id ASC"
  } else {
    "SELECT p.id, p.domain_id, p.system_id, s.code, p.external_account_id, p.display_name, p.principal_type, p.host_user_id, p.owner_id, p.owner_name, p.department, p.employment_status, p.account_expires_at, p.last_active_at, (SELECT COUNT(*) FROM snapshot_grants sg WHERE sg.principal_id = p.id) AS grant_count FROM principals p JOIN review_systems s ON s.id = p.system_id WHERE p.workspace_id = ? ORDER BY p.employment_status DESC, p.external_account_id ASC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, actor.workspace_id)
  if system_id != "" {
    bind_str(stmt, 2, system_id)
  }
  try {
    while stmt.step() {
      let dom = col_str(stmt, 1)
      if !actor.can_access_domain(dom) {
        continue
      }
      let ptype = col_str(stmt, 6)
      let owner_id = col_int(stmt, 8)
      let emp_st = col_str(stmt, 11)
      let is_ownerless = (ptype == "service_account" || ptype == "orphan") &&
        owner_id <= 0
      let is_terminated = emp_st == "terminated"
      let is_expiring = emp_st == "expiring"
      let has_anomaly = is_ownerless || is_terminated || is_expiring
      if anomaly_only && !has_anomaly {
        continue
      }
      let anomaly_tags : Array[String] = []
      if is_terminated {
        anomaly_tags.push("terminated_employee")
      }
      if is_ownerless {
        anomaly_tags.push("ownerless_service_account")
      }
      if is_expiring {
        anomaly_tags.push("expiring_external")
      }
      let raw_acc = col_str(stmt, 4)
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["domainId"] = Json::string(dom)
      m["systemId"] = Json::string(col_str(stmt, 2))
      m["systemCode"] = Json::string(col_str(stmt, 3))
      m["externalAccountId"] = Json::string(
        if mask_pii { mask_account_id(raw_acc) } else { raw_acc },
      )
      m["displayName"] = Json::string(
        if mask_pii { mask_account_id(col_str(stmt, 5)) } else { col_str(stmt, 5) },
      )
      m["principalType"] = Json::string(ptype)
      m["hostUserId"] = Json::number(col_int(stmt, 7).to_double())
      m["ownerId"] = Json::number(owner_id.to_double())
      m["ownerName"] = Json::string(col_str(stmt, 9))
      m["department"] = Json::string(col_str(stmt, 10))
      m["employmentStatus"] = Json::string(emp_st)
      m["accountExpiresAt"] = Json::string(col_str(stmt, 12))
      m["lastActiveAt"] = Json::string(col_str(stmt, 13))
      m["grantCount"] = Json::number(col_int(stmt, 14).to_double())
      m["anomalyTags"] = Json::array(anomaly_tags.map(Json::string))
      m["hasAnomaly"] = Json::boolean(has_anomaly)
      out.push(Json::object(m))
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
/// Assign owner to an ownerless service/orphan account (AR-01 resolution).
pub fn Store::assign_principal_owner(
  self : Store,
  actor : AuthUser,
  principal_id : String,
  owner_id : Int32,
  owner_name : String,
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅管理员或复核活动负责人可认领无主账号责任人")
  }
  if owner_id <= 0 {
    raise @plugin_kit.BadRequest("OWNER_ID_REQUIRED", "ownerId 必须大于 0")
  }
  let q = prepare_stmt(
    self.conn,
    "SELECT domain_id, external_account_id FROM principals WHERE id = ? AND workspace_id = ?",
  )
  bind_str(q, 1, principal_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut acc = ""
  try {
    if q.step() {
      dom = col_str(q, 0)
      acc = col_str(q, 1)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("账号不存在或无访问权限")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE principals SET owner_id = ?, owner_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
  )
  bind_int(upd, 1, owner_id)
  bind_str(upd, 2, owner_name)
  bind_str(upd, 3, now)
  bind_str(upd, 4, principal_id)
  step_and_finalize(upd)

  // Also unblock pending review_items that were in needs_owner for this principal
  let upd_ri = prepare_stmt(
    self.conn,
    "UPDATE review_items SET reviewer_id = ?, reviewer_name = ?, routing_status = 'self_review_blocked', updated_at = ?, row_version = row_version + 1 WHERE principal_id = ? AND routing_status = 'needs_owner' AND status = 'pending'",
  )
  // Note: for service accounts, owner is the actual controller, so self-review applies if reviewer == owner!
  // Thus assigning an owner moves needs_owner -> self_review_blocked unless a distinct reviewer/substitute is designated, OR ready if campaign owner reviews.
  bind_int(upd_ri, 1, owner_id)
  bind_str(upd_ri, 2, owner_name)
  bind_str(upd_ri, 3, now)
  bind_str(upd_ri, 4, principal_id)
  step_and_finalize(upd_ri)

  self.append_audit(
    dom,
    "principal",
    principal_id,
    actor,
    "principal.assign_owner",
    "{}",
    "{\"ownerId\":\{owner_id},\"ownerName\":\"\{owner_name}\"}",
    "为账号 \{acc} 认领责任人 \{owner_name}",
    req_id,
  )
  let res : Map[String, Json] = Map([])
  res["id"] = Json::string(principal_id)
  res["ownerId"] = Json::number(owner_id.to_double())
  res["ownerName"] = Json::string(owner_name)
  res["updatedAt"] = Json::string(now)
  Json::object(res)
}
