///|
/// Core business operations, state machine transitions, invariants, analytics,
/// CSV import/export, attachment dedup, and read-only AI brief generation.

///|
pub fn Store::list_policies(
  self : Store,
  code~ : String = "",
  status~ : String = "",
  region~ : String = "",
) -> Array[PolicyRecord] raise @plugin_kit.ApiFail {
  let out : Array[PolicyRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, version, parent_policy_id, name, product_category, product_model, region, channel, duration_months, usage_conditions, exclusions_json, max_auth_amount_cents, max_visits, repeat_window_days, effective_from, effective_to, status, is_frozen, notes, created_by, created_at FROM warranty_policies ORDER BY code ASC, version DESC",
  )
  try {
    while stmt.step() {
      let rec = read_policy_row(stmt)
      if code != "" && rec.code != code {
        continue
      }
      if status != "" && status != "all" && rec.status != status {
        continue
      }
      if region != "" && region != "all" && rec.region != "全国" && rec.region != region {
        continue
      }
      out.push(rec)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("list_policies failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_policy(self : Store, id : String) -> PolicyRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, version, parent_policy_id, name, product_category, product_model, region, channel, duration_months, usage_conditions, exclusions_json, max_auth_amount_cents, max_visits, repeat_window_days, effective_from, effective_to, status, is_frozen, notes, created_by, created_at FROM warranty_policies WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : PolicyRecord? = None
  let ok = stmt.step() catch { _ => false }
  if ok {
    out = Some(read_policy_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_policy(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  parent_id~ : String = "",
) -> PolicyRecord raise @plugin_kit.ApiFail {
  let code_in = json_str(body, "code", "").trim().to_owned()
  let mut code = code_in
  let mut version : Int32 = 1
  let mut resolved_parent = parent_id
  if parent_id != "" {
    let parent = match self.get_policy(parent_id) {
      Some(p) => p
      None => raise @plugin_kit.NotFound("未找到源保修政策")
    }
    code = parent.code
    resolved_parent = parent.id
    let stmt = prepare_stmt(
      self.conn,
      "SELECT MAX(version) FROM warranty_policies WHERE code = ?1",
    )
    bind_str(stmt, 1, code)
    let mut max_v : Int32 = parent.version
    if (stmt.step() catch { _ => false }) {
      max_v = col_int(stmt, 0)
    }
    finish_stmt(stmt)
    version = max_v + 1
  } else {
    if code == "" {
      raise @plugin_kit.BadRequest("INVALID_POLICY_CODE", "政策编码不能为空")
    }
    let stmt = prepare_stmt(
      self.conn,
      "SELECT MAX(version) FROM warranty_policies WHERE code = ?1",
    )
    bind_str(stmt, 1, code)
    let mut max_v : Int32 = 0
    if (stmt.step() catch { _ => false }) {
      max_v = col_int(stmt, 0)
    }
    finish_stmt(stmt)
    if max_v > 0 {
      version = max_v + 1
    }
  }

  let name = json_str(body, "name", "").trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("INVALID_POLICY_NAME", "政策名称不能为空")
  }
  let product_category = json_str(body, "productCategory", "通用产品")
    .trim()
    .to_owned()
  let product_model = json_str(body, "productModel", "").trim().to_owned()
  let region = json_str(body, "region", "全国").trim().to_owned()
  let channel = json_str(body, "channel", "全渠道").trim().to_owned()
  let duration_months = json_int(body, "durationMonths", 12)
  if duration_months <= 0 || duration_months > 240 {
    raise @plugin_kit.BadRequest("INVALID_DURATION", "保修月数需在 1–240 个月之间")
  }
  let usage_conditions = json_str(body, "usageConditions", "").trim().to_owned()
  let exclusions = json_str_array(body, "exclusions")
  let max_auth_amount_cents = json_i64(body, "maxAuthAmountCents", 100000L)
  let max_visits = json_int(body, "maxVisits", 2)
  let repeat_window_days = json_int(body, "repeatWindowDays", 90)
  let effective_from = json_str(body, "effectiveFrom", today_ymd())
    .trim()
    .to_owned()
  if parse_ymd(effective_from) is None {
    raise @plugin_kit.BadRequest("INVALID_DATE", "生效日期格式必须为 YYYY-MM-DD")
  }
  let effective_to = json_str(body, "effectiveTo", "").trim().to_owned()
  let notes = json_str(body, "notes", "").trim().to_owned()
  let id = self.next_id("pol")
  let now = @plugin_kit.now_iso()
  let excl_json = Json::array(exclusions.map(fn(s) { Json::string(s) })).stringify()

  // Mark prior active versions of the same code as superseded (never deleting or mutating their frozen terms!)
  if version > 1 {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE warranty_policies SET status = 'superseded' WHERE code = ?1 AND status = 'active'",
    )
    bind_str(upd, 1, code)
    step_and_finalize(upd)
  }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO warranty_policies (id, code, version, parent_policy_id, name, product_category, product_model, region, channel, duration_months, usage_conditions, exclusions_json, max_auth_amount_cents, max_visits, repeat_window_days, effective_from, effective_to, status, is_frozen, notes, created_by, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,'active',1,?18,?19,?20)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, code)
  bind_int(stmt, 3, version)
  bind_str(stmt, 4, resolved_parent)
  bind_str(stmt, 5, name)
  bind_str(stmt, 6, product_category)
  bind_str(stmt, 7, product_model)
  bind_str(stmt, 8, region)
  bind_str(stmt, 9, channel)
  bind_int(stmt, 10, duration_months)
  bind_str(stmt, 11, usage_conditions)
  bind_str(stmt, 12, excl_json)
  bind_i64(stmt, 13, max_auth_amount_cents)
  bind_int(stmt, 14, max_visits)
  bind_int(stmt, 15, repeat_window_days)
  bind_str(stmt, 16, effective_from)
  bind_str(stmt, 17, effective_to)
  bind_str(stmt, 18, notes)
  bind_int(stmt, 19, user.userid)
  bind_str(stmt, 20, now)
  step_and_finalize(stmt)

  let payload : Map[String, Json] = Map([])
  payload["code"] = Json::string(code)
  payload["version"] = Json::number(version.to_double())
  payload["durationMonths"] = Json::number(duration_months.to_double())
  payload["effectiveFrom"] = Json::string(effective_from)
  self.append_event(
    "",
    "policy",
    id,
    if version > 1 { "policy.version_created" } else { "policy.created" },
    user.userid,
    user.nickname,
    "发布冻结保修政策 \{code} v\{version}（\{duration_months} 个月，生效日 \{effective_from}）",
    Json::object(payload),
  )

  match self.get_policy(id) {
    Some(p) => p
    None => raise @plugin_kit.Internal("创建政策后读取失败")
  }
}

///|
pub fn Store::list_assets(
  self : Store,
  user : AuthUser,
  serial_no~ : String = "",
  batch_no~ : String = "",
  region~ : String = "",
  supplier~ : String = "",
  status~ : String = "",
) -> Array[CoveredAssetRecord] raise @plugin_kit.ApiFail {
  let out : Array[CoveredAssetRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, serial_no, batch_no, product_name, product_model, product_category, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, sales_proof_ref, policy_id, policy_version, warranty_expires_at, status, replaced_by_asset_id, replaces_asset_id, external_source_system, external_source_id, external_source_version, created_at, updated_at FROM covered_assets ORDER BY created_at DESC",
  )
  let sn_q = serial_no.trim().to_owned().to_lower()
  let bt_q = batch_no.trim().to_owned().to_lower()
  try {
    while stmt.step() {
      let rec = read_asset_row(stmt)
      if !user.can_access_region(rec.region) {
        continue
      }
      if sn_q != "" && !rec.serial_no.to_lower().contains(sn_q) {
        continue
      }
      if bt_q != "" && !rec.batch_no.to_lower().contains(bt_q) {
        continue
      }
      if region != "" && region != "all" && rec.region != region {
        continue
      }
      if supplier != "" && supplier != "all" && rec.supplier != supplier {
        continue
      }
      if status != "" && status != "all" && rec.status != status {
        continue
      }
      out.push(rec)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("list_assets failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_asset_by_serial(
  self : Store,
  serial_no : String,
) -> CoveredAssetRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, serial_no, batch_no, product_name, product_model, product_category, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, sales_proof_ref, policy_id, policy_version, warranty_expires_at, status, replaced_by_asset_id, replaces_asset_id, external_source_system, external_source_id, external_source_version, created_at, updated_at FROM covered_assets WHERE serial_no = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, serial_no.trim().to_owned())
  let mut out : CoveredAssetRecord? = None
  let ok = stmt.step() catch { _ => false }
  if ok {
    out = Some(read_asset_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_asset_by_id(
  self : Store,
  id : String,
) -> CoveredAssetRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, serial_no, batch_no, product_name, product_model, product_category, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, sales_proof_ref, policy_id, policy_version, warranty_expires_at, status, replaced_by_asset_id, replaces_asset_id, external_source_system, external_source_id, external_source_version, created_at, updated_at FROM covered_assets WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : CoveredAssetRecord? = None
  let ok = stmt.step() catch { _ => false }
  if ok {
    out = Some(read_asset_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_asset(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
) -> CoveredAssetRecord raise @plugin_kit.ApiFail {
  let serial_no = json_str(body, "serialNo", "").trim().to_owned()
  if serial_no == "" {
    raise @plugin_kit.BadRequest("INVALID_SERIAL", "序列号不能为空")
  }
  if self.get_asset_by_serial(serial_no) is Some(_) {
    raise @plugin_kit.Conflict("DUPLICATE_SERIAL", "序列号 \{serial_no} 已存在")
  }
  let product_name = json_str(body, "productName", "").trim().to_owned()
  if product_name == "" {
    raise @plugin_kit.BadRequest("INVALID_PRODUCT", "产品名称不能为空")
  }
  let batch_no = json_str(body, "batchNo", "").trim().to_owned()
  let product_model = json_str(body, "productModel", "").trim().to_owned()
  let product_category = json_str(body, "productCategory", "").trim().to_owned()
  let supplier = json_str(body, "supplier", "").trim().to_owned()
  let region = json_str(body, "region", "华南区").trim().to_owned()
  if !user.can_access_region(region) {
    raise @plugin_kit.Forbidden("无权在区域 \{region} 登记资产")
  }
  let channel = json_str(body, "channel", "线上旗舰店").trim().to_owned()
  let customer_name = json_str(body, "customerName", "").trim().to_owned()
  let contact_full = json_str(body, "customerContact", "").trim().to_owned()
  let contact_masked = mask_contact(contact_full)
  let purchase_date = json_str(body, "purchaseDate", "").trim().to_owned()
  if purchase_date != "" && parse_ymd(purchase_date) is None {
    raise @plugin_kit.BadRequest("INVALID_DATE", "购买日期格式必须为 YYYY-MM-DD")
  }
  let sales_proof_ref = json_str(body, "salesProofRef", "").trim().to_owned()
  let policy_id = json_str(body, "policyId", "").trim().to_owned()
  let mut policy_version : Int32 = 1
  let mut expires_at = json_str(body, "warrantyExpiresAt", "").trim().to_owned()
  if policy_id != "" {
    match self.get_policy(policy_id) {
      Some(p) => {
        policy_version = p.version
        if expires_at == "" && purchase_date != "" {
          expires_at = add_months_ymd(purchase_date, p.duration_months)
        }
      }
      None => raise @plugin_kit.NotFound("未找到关联保修政策")
    }
  }
  let ext_sys = json_str(body, "externalSourceSystem", "").trim().to_owned()
  let ext_id = json_str(body, "externalSourceId", "").trim().to_owned()
  let ext_ver = json_str(body, "externalSourceVersion", "").trim().to_owned()
  let id = self.next_id("ast")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO covered_assets (id, serial_no, batch_no, product_name, product_model, product_category, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, sales_proof_ref, policy_id, policy_version, warranty_expires_at, status, replaced_by_asset_id, replaces_asset_id, external_source_system, external_source_id, external_source_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,'active','','',?18,?19,?20,?21,?22)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, serial_no)
  bind_str(stmt, 3, batch_no)
  bind_str(stmt, 4, product_name)
  bind_str(stmt, 5, product_model)
  bind_str(stmt, 6, product_category)
  bind_str(stmt, 7, supplier)
  bind_str(stmt, 8, region)
  bind_str(stmt, 9, channel)
  bind_str(stmt, 10, customer_name)
  bind_str(stmt, 11, contact_masked)
  bind_str(stmt, 12, contact_full)
  bind_str(stmt, 13, purchase_date)
  bind_str(stmt, 14, sales_proof_ref)
  bind_str(stmt, 15, policy_id)
  bind_int(stmt, 16, policy_version)
  bind_str(stmt, 17, expires_at)
  bind_str(stmt, 18, ext_sys)
  bind_str(stmt, 19, ext_id)
  bind_str(stmt, 20, ext_ver)
  bind_str(stmt, 21, now)
  bind_str(stmt, 22, now)
  step_and_finalize(stmt)

  let payload : Map[String, Json] = Map([])
  payload["serialNo"] = Json::string(serial_no)
  payload["batchNo"] = Json::string(batch_no)
  payload["purchaseDate"] = Json::string(purchase_date)
  self.append_event(
    "",
    "asset",
    id,
    "asset.registered",
    user.userid,
    user.nickname,
    "登记在保序列号 \{serial_no}（\{product_name}）",
    Json::object(payload),
  )

  match self.get_asset_by_id(id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("创建资产后读取失败")
  }
}

///|
pub fn Store::find_recent_repeat_claim(
  self : Store,
  serial_no : String,
  fault_code : String,
  reference_ymd : String,
  window_days : Int32,
  exclude_claim_id~ : String = "",
) -> ClaimRecord? {
  if serial_no == "" || fault_code == "" || window_days <= 0 {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_no, asset_id, serial_no, batch_no, product_name, product_model, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, fault_code, fault_symptom, service_mode, status, eligibility_result, eligibility_policy_id, eligibility_policy_version, is_repeat_fault, repeat_of_claim_id, repeat_of_claim_no, repeat_window_days, escalated, assignee_userid, assignee_name, external_source_system, external_source_id, external_source_version, version, received_at, closed_at, created_by, created_at, updated_at FROM claims WHERE serial_no = ?1 AND UPPER(fault_code) = UPPER(?2) AND id != ?3 ORDER BY received_at DESC",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, serial_no)
  bind_str(stmt, 2, fault_code)
  bind_str(stmt, 3, exclude_claim_id)
  let mut matched : ClaimRecord? = None
  try {
    while stmt.step() {
      let c = read_claim_row(stmt)
      let prior_ymd = if c.received_at.length() >= 10 {
        c.received_at[:10].to_owned()
      } else {
        c.received_at
      }
      match days_between_ymd(prior_ymd, reference_ymd) {
        Some(diff) if diff >= 0 && diff <= window_days => {
          matched = Some(c)
          break
        }
        _ => ()
      }
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  matched
}

///|
pub fn Store::get_claim(self : Store, id : String) -> ClaimRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_no, asset_id, serial_no, batch_no, product_name, product_model, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, fault_code, fault_symptom, service_mode, status, eligibility_result, eligibility_policy_id, eligibility_policy_version, is_repeat_fault, repeat_of_claim_id, repeat_of_claim_no, repeat_window_days, escalated, assignee_userid, assignee_name, external_source_system, external_source_id, external_source_version, version, received_at, closed_at, created_by, created_at, updated_at FROM claims WHERE id = ?1 OR claim_no = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : ClaimRecord? = None
  let ok = stmt.step() catch { _ => false }
  if ok {
    out = Some(read_claim_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_claims(
  self : Store,
  user : AuthUser,
  serial_no~ : String = "",
  claim_no~ : String = "",
  policy_id~ : String = "",
  status~ : String = "",
  region~ : String = "",
  supplier~ : String = "",
  date_from~ : String = "",
  date_to~ : String = "",
  repeat_only~ : Bool = false,
  page~ : Int32 = 1,
  page_size~ : Int32 = 50,
) -> (Array[ClaimRecord], Int32) raise @plugin_kit.ApiFail {
  let all : Array[ClaimRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_no, asset_id, serial_no, batch_no, product_name, product_model, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, fault_code, fault_symptom, service_mode, status, eligibility_result, eligibility_policy_id, eligibility_policy_version, is_repeat_fault, repeat_of_claim_id, repeat_of_claim_no, repeat_window_days, escalated, assignee_userid, assignee_name, external_source_system, external_source_id, external_source_version, version, received_at, closed_at, created_by, created_at, updated_at FROM claims ORDER BY received_at DESC, created_at DESC",
  )
  let sn_q = serial_no.trim().to_owned().to_lower()
  let cn_q = claim_no.trim().to_owned().to_lower()
  try {
    while stmt.step() {
      let rec = read_claim_row(stmt)
      if !user.can_access_region(rec.region) {
        continue
      }
      if sn_q != "" && !rec.serial_no.to_lower().contains(sn_q) {
        continue
      }
      if cn_q != "" && !rec.claim_no.to_lower().contains(cn_q) {
        continue
      }
      if policy_id != "" && policy_id != "all" && rec.eligibility_policy_id != policy_id {
        continue
      }
      if status != "" && status != "all" && rec.status != status {
        continue
      }
      if region != "" && region != "all" && rec.region != region {
        continue
      }
      if supplier != "" && supplier != "all" && rec.supplier != supplier {
        continue
      }
      let rec_ymd = if rec.received_at.length() >= 10 {
        rec.received_at[:10].to_owned()
      } else {
        rec.received_at
      }
      if date_from != "" && rec_ymd < date_from {
        continue
      }
      if date_to != "" && rec_ymd > date_to {
        continue
      }
      if repeat_only && !rec.is_repeat_fault {
        continue
      }
      all.push(rec)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("list_claims failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  let total = all.length()
  let safe_size = if page_size <= 0 {
    50
  } else if page_size > 200 {
    200
  } else {
    page_size
  }
  let safe_page = if page <= 0 { 1 } else { page }
  let start = (safe_page - 1) * safe_size
  let sliced : Array[ClaimRecord] = []
  let mut idx = start
  while idx < total && sliced.length() < safe_size {
    sliced.push(all[idx])
    idx += 1
  }
  (sliced, total)
}

///|
pub fn Store::create_claim(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
) -> ClaimRecord raise @plugin_kit.ApiFail {
  let serial_no = json_str(body, "serialNo", "").trim().to_owned()
  if serial_no == "" {
    raise @plugin_kit.BadRequest("INVALID_SERIAL", "产品序列号不能为空")
  }
  let fault_code = json_str(body, "faultCode", "").trim().to_owned()
  if fault_code == "" {
    raise @plugin_kit.BadRequest("INVALID_FAULT_CODE", "故障代码不能为空")
  }
  let fault_symptom = json_str(body, "faultSymptom", "").trim().to_owned()
  if fault_symptom == "" {
    raise @plugin_kit.BadRequest("INVALID_SYMPTOM", "故障现象描述不能为空")
  }
  let asset = self.get_asset_by_serial(serial_no)
  let asset_id = match asset {
    Some(a) => a.id
    None => ""
  }
  let batch_no = {
    let v = json_str(body, "batchNo", "").trim().to_owned()
    if v != "" { v } else { match asset { Some(a) => a.batch_no; None => "" } }
  }
  let product_name = {
    let v = json_str(body, "productName", "").trim().to_owned()
    if v != "" { v } else { match asset { Some(a) => a.product_name; None => "待核验产品" } }
  }
  let product_model = {
    let v = json_str(body, "productModel", "").trim().to_owned()
    if v != "" { v } else { match asset { Some(a) => a.product_model; None => "" } }
  }
  let supplier = {
    let v = json_str(body, "supplier", "").trim().to_owned()
    if v != "" { v } else { match asset { Some(a) => a.supplier; None => "" } }
  }
  let region = {
    let v = json_str(body, "region", "").trim().to_owned()
    if v != "" { v } else { match asset { Some(a) => a.region; None => "华南区" } }
  }
  if !user.can_access_region(region) {
    raise @plugin_kit.Forbidden("无权为区域 \{region} 创建报修案件")
  }
  let channel = {
    let v = json_str(body, "channel", "").trim().to_owned()
    if v != "" { v } else { match asset { Some(a) => a.channel; None => "" } }
  }
  let customer_name = {
    let v = json_str(body, "customerName", "").trim().to_owned()
    if v != "" { v } else { match asset { Some(a) => a.customer_name; None => "" } }
  }
  let contact_full = {
    let v = json_str(body, "customerContact", "").trim().to_owned()
    if v != "" { v } else { match asset { Some(a) => a.customer_contact_full; None => "" } }
  }
  let contact_masked = if contact_full != "" {
    mask_contact(contact_full)
  } else {
    match asset {
      Some(a) => a.customer_contact_masked
      None => ""
    }
  }
  let purchase_date = {
    let v = json_str(body, "purchaseDate", "").trim().to_owned()
    if v != "" { v } else { match asset { Some(a) => a.purchase_date; None => "" } }
  }
  let service_mode = json_str(body, "serviceMode", "onsite_repair")
    .trim()
    .to_owned()
  let ext_sys = json_str(body, "externalSourceSystem", "").trim().to_owned()
  let ext_id = json_str(body, "externalSourceId", "").trim().to_owned()
  let ext_ver = json_str(body, "externalSourceVersion", "").trim().to_owned()

  let now = @plugin_kit.now_iso()
  let received_at = {
    let v = json_str(body, "receivedAt", "").trim().to_owned()
    if v != "" { v } else { now }
  }
  let ref_ymd = if received_at.length() >= 10 {
    received_at[:10].to_owned()
  } else {
    today_ymd()
  }

  let repeat_window_days : Int32 = match asset {
    Some(a) if a.policy_id != "" =>
      match self.get_policy(a.policy_id) {
        Some(p) => p.repeat_window_days
        None => 90
      }
    _ => 90
  }

  // Automatic 90-day repeat fault detection — links prior claim without merging!
  let prior = self.find_recent_repeat_claim(
    serial_no, fault_code, ref_ymd, repeat_window_days,
  )
  let (is_repeat, repeat_id, repeat_no, escalated) = match prior {
    Some(p) => (true, p.id, p.claim_no, true)
    None => (false, "", "", false)
  }

  let id = self.next_id("clm")
  let custom_no = json_str(body, "claimNo", "").trim().to_owned()
  let claim_no = if custom_no != "" {
    custom_no
  } else {
    let count = scalar_i64(self.conn, "SELECT COUNT(*) FROM claims") + 32L
    let ymd_compact = ref_ymd.replace_all(old="-", new="")
    let short_ymd = if ymd_compact.length() >= 8 {
      ymd_compact[2:8].to_owned()
    } else {
      "260506"
    }
    let suffix = if count < 10L {
      "00" + count.to_string()
    } else if count < 100L {
      "0" + count.to_string()
    } else {
      count.to_string()
    }
    "WR-\{short_ymd}-\{suffix}"
  }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO claims (id, claim_no, asset_id, serial_no, batch_no, product_name, product_model, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, fault_code, fault_symptom, service_mode, status, eligibility_result, eligibility_policy_id, eligibility_policy_version, is_repeat_fault, repeat_of_claim_id, repeat_of_claim_no, repeat_window_days, escalated, assignee_userid, assignee_name, external_source_system, external_source_id, external_source_version, version, received_at, closed_at, created_by, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,'received','pending','',0,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,1,?28,'',?29,?30,?31)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, claim_no)
  bind_str(stmt, 3, asset_id)
  bind_str(stmt, 4, serial_no)
  bind_str(stmt, 5, batch_no)
  bind_str(stmt, 6, product_name)
  bind_str(stmt, 7, product_model)
  bind_str(stmt, 8, supplier)
  bind_str(stmt, 9, region)
  bind_str(stmt, 10, channel)
  bind_str(stmt, 11, customer_name)
  bind_str(stmt, 12, contact_masked)
  bind_str(stmt, 13, contact_full)
  bind_str(stmt, 14, purchase_date)
  bind_str(stmt, 15, fault_code)
  bind_str(stmt, 16, fault_symptom)
  bind_str(stmt, 17, service_mode)
  bind_bool(stmt, 18, is_repeat)
  bind_str(stmt, 19, repeat_id)
  bind_str(stmt, 20, repeat_no)
  bind_int(stmt, 21, repeat_window_days)
  bind_bool(stmt, 22, escalated)
  bind_int(stmt, 23, user.userid)
  bind_str(stmt, 24, user.nickname)
  bind_str(stmt, 25, ext_sys)
  bind_str(stmt, 26, ext_id)
  bind_str(stmt, 27, ext_ver)
  bind_str(stmt, 28, received_at)
  bind_int(stmt, 29, user.userid)
  bind_str(stmt, 30, now)
  bind_str(stmt, 31, now)
  step_and_finalize(stmt)

  let p : Map[String, Json] = Map([])
  p["claimNo"] = Json::string(claim_no)
  p["serialNo"] = Json::string(serial_no)
  p["faultCode"] = Json::string(fault_code)
  p["isRepeatFault"] = Json::boolean(is_repeat)
  if is_repeat {
    p["repeatOfClaimNo"] = Json::string(repeat_no)
  }
  self.append_event(
    id,
    "claim",
    id,
    "claim.created",
    user.userid,
    user.nickname,
    "受理报修案件 \{claim_no}（序列号 \{serial_no}，故障码 \{fault_code}）",
    Json::object(p),
  )

  if is_repeat {
    self.append_event(
      id,
      "claim",
      id,
      "repeat_fault.escalated",
      user.userid,
      user.nickname,
      "\{repeat_window_days} 天内检测到同序列同故障码 \{fault_code}（关联原案 \{repeat_no}），已自动关联并升级（未合并原案）",
      Json::object(p),
    )
    self.enqueue_outbox(
      "repeat:\{id}",
      user.userid,
      "repeat_fault.escalated",
      "\{repeat_window_days}天重复故障升级 · \{claim_no}",
      "序列号 \{serial_no} 在 \{repeat_window_days} 天窗口内再次出现 \{fault_code} 故障（关联原案 \{repeat_no}），已自动升级处理。",
      id,
    )
  }

  match self.get_claim(id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("创建案件后读取失败")
  }
}

///|
pub fn Store::check_claim_eligibility(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
) -> (ClaimRecord, EligibilityCheckRecord) raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("未找到报修案件")
  }
  if !user.can_access_region(claim.region) {
    raise @plugin_kit.Forbidden("无权操作该区域案件")
  }
  let asset = if claim.asset_id != "" {
    self.get_asset_by_id(claim.asset_id)
  } else {
    self.get_asset_by_serial(claim.serial_no)
  }
  let policy_id = {
    let v = json_str(body, "policyId", "").trim().to_owned()
    if v != "" {
      v
    } else if claim.eligibility_policy_id != "" {
      claim.eligibility_policy_id
    } else {
      match asset {
        Some(a) if a.policy_id != "" => a.policy_id
        _ => ""
      }
    }
  }
  if policy_id == "" {
    raise @plugin_kit.BadRequest("POLICY_REQUIRED", "请指定用于核验的保修政策版本")
  }
  let policy = match self.get_policy(policy_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到指定的保修政策")
  }

  let purchase_date = {
    let v = json_str(body, "purchaseDate", "").trim().to_owned()
    if v != "" { v } else { claim.purchase_date }
  }
  let proof_status = json_str(body, "proofStatus", "missing").trim().to_owned()
  let proof_ref = json_str(body, "proofRef", "").trim().to_owned()
  let exclusion_triggered = json_bool(body, "exclusionTriggered", false)
  let exclusion_detail = json_str(body, "exclusionDetail", "").trim().to_owned()
  let reason_in = json_str(body, "reason", "").trim().to_owned()
  let eval_ymd = {
    let v = json_str(body, "checkDate", "").trim().to_owned()
    if v != "" { v } else if claim.received_at.length() >= 10 {
      claim.received_at[:10].to_owned()
    } else {
      today_ymd()
    }
  }

  // Compute deterministic verdict — never trust verbal "customer says in warranty"!
  let mut expires_at = ""
  let mut verdict = "pending_proof"
  let mut auto_reason = ""

  if exclusion_triggered {
    verdict = "out_of_warranty"
    auto_reason = if exclusion_detail != "" {
      "命中排除条款：\{exclusion_detail}"
    } else {
      "命中政策排除条款，判定为保外"
    }
    if purchase_date != "" {
      expires_at = add_months_ymd(purchase_date, policy.duration_months)
    }
  } else if purchase_date == "" || parse_ymd(purchase_date) is None || proof_status != "verified" {
    verdict = "pending_proof"
    if purchase_date != "" {
      expires_at = add_months_ymd(purchase_date, policy.duration_months)
    }
    auto_reason = "缺少有效购机日期或未核验销售凭证（当前凭证状态：\{proof_status}），判定待补证"
  } else {
    expires_at = add_months_ymd(purchase_date, policy.duration_months)
    if eval_ymd <= expires_at {
      verdict = "in_warranty"
      auto_reason = "购机日期 \{purchase_date}，按 \{policy.code} v\{policy.version}（\{policy.duration_months} 个月）保修至 \{expires_at}，凭证已核验，判定保内"
    } else {
      verdict = "out_of_warranty"
      auto_reason = "购机日期 \{purchase_date}，按 \{policy.code} v\{policy.version}（\{policy.duration_months} 个月）已于 \{expires_at} 过保，判定保外"
    }
  }
  let final_reason = if reason_in != "" { reason_in } else { auto_reason }

  // Check repeat fault within policy's repeat_window_days
  let prior = self.find_recent_repeat_claim(
    claim.serial_no,
    claim.fault_code,
    eval_ymd,
    policy.repeat_window_days,
    exclude_claim_id=claim.id,
  )
  let (is_repeat, repeat_id, repeat_no) = match prior {
    Some(p) => (true, p.id, p.claim_no)
    None => (claim.is_repeat_fault, claim.repeat_of_claim_id, claim.repeat_of_claim_no)
  }

  let snap : Map[String, Json] = Map([])
  snap["id"] = Json::string(policy.id)
  snap["code"] = Json::string(policy.code)
  snap["version"] = Json::number(policy.version.to_double())
  snap["name"] = Json::string(policy.name)
  snap["durationMonths"] = Json::number(policy.duration_months.to_double())
  snap["repeatWindowDays"] = Json::number(policy.repeat_window_days.to_double())
  snap["effectiveFrom"] = Json::string(policy.effective_from)
  snap["exclusions"] = Json::array(policy.exclusions.map(fn(s) { Json::string(s) }))
  let snapshot_json = Json::object(snap).stringify()

  let elg_id = self.next_id("elg")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO eligibility_checks (id, claim_id, policy_id, policy_version, policy_snapshot_json, serial_no, purchase_date, warranty_expires_at, proof_status, proof_ref, exclusion_triggered, exclusion_detail, repeat_claim_id, verdict, reason, checked_by, checked_by_name, checked_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)",
  )
  bind_str(ins, 1, elg_id)
  bind_str(ins, 2, claim.id)
  bind_str(ins, 3, policy.id)
  bind_int(ins, 4, policy.version)
  bind_str(ins, 5, snapshot_json)
  bind_str(ins, 6, claim.serial_no)
  bind_str(ins, 7, purchase_date)
  bind_str(ins, 8, expires_at)
  bind_str(ins, 9, proof_status)
  bind_str(ins, 10, proof_ref)
  bind_bool(ins, 11, exclusion_triggered)
  bind_str(ins, 12, exclusion_detail)
  bind_str(ins, 13, repeat_id)
  bind_str(ins, 14, verdict)
  bind_str(ins, 15, final_reason)
  bind_int(ins, 16, user.userid)
  bind_str(ins, 17, user.nickname)
  bind_str(ins, 18, now)
  step_and_finalize(ins)

  let next_status = match verdict {
    "in_warranty" => "eligible"
    "out_of_warranty" => "ineligible"
    _ => "verifying"
  }
  let upd = prepare_stmt(
    self.conn,
    "UPDATE claims SET status = ?1, eligibility_result = ?2, eligibility_policy_id = ?3, eligibility_policy_version = ?4, purchase_date = ?5, is_repeat_fault = ?6, repeat_of_claim_id = ?7, repeat_of_claim_no = ?8, repeat_window_days = ?9, escalated = CASE WHEN ?6 = 1 THEN 1 ELSE escalated END, version = version + 1, updated_at = ?10 WHERE id = ?11",
  )
  bind_str(upd, 1, next_status)
  bind_str(upd, 2, verdict)
  bind_str(upd, 3, policy.id)
  bind_int(upd, 4, policy.version)
  bind_str(upd, 5, purchase_date)
  bind_bool(upd, 6, is_repeat)
  bind_str(upd, 7, repeat_id)
  bind_str(upd, 8, repeat_no)
  bind_int(upd, 9, policy.repeat_window_days)
  bind_str(upd, 10, now)
  bind_str(upd, 11, claim.id)
  step_and_finalize(upd)

  let payload : Map[String, Json] = Map([])
  payload["verdict"] = Json::string(verdict)
  payload["policyId"] = Json::string(policy.id)
  payload["policyVersion"] = Json::number(policy.version.to_double())
  payload["warrantyExpiresAt"] = Json::string(expires_at)
  self.append_event(
    claim.id,
    "eligibility",
    elg_id,
    "eligibility.checked",
    user.userid,
    user.nickname,
    "资格核验结论：\{verdict}（政策 \{policy.code} v\{policy.version}，到期日 \{expires_at}）",
    Json::object(payload),
  )

  if verdict == "pending_proof" {
    self.enqueue_outbox(
      "proof:\{elg_id}",
      claim.assignee_userid,
      "eligibility.pending_proof",
      "保修待补证提醒 · \{claim.claim_no}",
      "序列号 \{claim.serial_no} 需补充购机凭证后方可确认保内资格。",
      claim.id,
    )
  }

  let updated_claim = match self.get_claim(claim.id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("更新案件后读取失败")
  }
  let elg_rec = match self.get_eligibility(elg_id) {
    Some(e) => e
    None => raise @plugin_kit.Internal("读取资格核验记录失败")
  }
  (updated_claim, elg_rec)
}

///|
pub fn Store::get_eligibility(self : Store, id : String) -> EligibilityCheckRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, policy_id, policy_version, policy_snapshot_json, serial_no, purchase_date, warranty_expires_at, proof_status, proof_ref, exclusion_triggered, exclusion_detail, repeat_claim_id, verdict, reason, checked_by, checked_by_name, checked_at FROM eligibility_checks WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : EligibilityCheckRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(read_eligibility_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_claim_eligibilities(
  self : Store,
  claim_id : String,
) -> Array[EligibilityCheckRecord] {
  let out : Array[EligibilityCheckRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, policy_id, policy_version, policy_snapshot_json, serial_no, purchase_date, warranty_expires_at, proof_status, proof_ref, exclusion_triggered, exclusion_detail, repeat_claim_id, verdict, reason, checked_by, checked_by_name, checked_at FROM eligibility_checks WHERE claim_id = ?1 ORDER BY checked_at DESC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, claim_id)
  try {
    while stmt.step() {
      out.push(read_eligibility_row(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_authorization(
  self : Store,
  id : String,
) -> AuthorizationRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, auth_no, service_mode, auth_type, item_name, part_code, approved_qty, used_qty, cancelled_qty, remaining_qty, approved_amount_cents, used_amount_cents, cancelled_amount_cents, remaining_amount_cents, customer_consent, customer_consent_at, requires_reapproval, status, superseded_by_id, approved_by, approved_by_name, notes, created_at, updated_at FROM authorizations WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : AuthorizationRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(read_authorization_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_claim_authorizations(
  self : Store,
  claim_id : String,
) -> Array[AuthorizationRecord] {
  let out : Array[AuthorizationRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, auth_no, service_mode, auth_type, item_name, part_code, approved_qty, used_qty, cancelled_qty, remaining_qty, approved_amount_cents, used_amount_cents, cancelled_amount_cents, remaining_amount_cents, customer_consent, customer_consent_at, requires_reapproval, status, superseded_by_id, approved_by, approved_by_name, notes, created_at, updated_at FROM authorizations WHERE claim_id = ?1 ORDER BY created_at DESC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, claim_id)
  try {
    while stmt.step() {
      out.push(read_authorization_row(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_authorization(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
) -> (ClaimRecord, AuthorizationRecord) raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("未找到报修案件")
  }
  if !user.can_access_region(claim.region) {
    raise @plugin_kit.Forbidden("无权审批该区域案件")
  }
  if claim.status == "closed" {
    raise @plugin_kit.Conflict("CLAIM_CLOSED", "已关闭案件不可新增授权，请先重开")
  }
  let service_mode = json_str(body, "serviceMode", claim.service_mode)
    .trim()
    .to_owned()
  if claim.eligibility_result != "in_warranty" && service_mode != "goodwill" {
    raise @plugin_kit.Conflict(
      "ELIGIBILITY_REQUIRED",
      "仅保内案件或善后方案可下发保修授权（当前资格：\{claim.eligibility_result}）",
    )
  }
  let auth_type = json_str(body, "authType", "visit").trim().to_owned()
  let item_name = json_str(body, "itemName", "").trim().to_owned()
  if item_name == "" {
    raise @plugin_kit.BadRequest("INVALID_AUTH_ITEM", "授权项目名称不能为空")
  }
  let part_code = json_str(body, "partCode", "").trim().to_owned()
  let approved_qty = json_int(body, "approvedQty", 1)
  if approved_qty <= 0 {
    raise @plugin_kit.BadRequest("INVALID_QTY", "授权数量必须大于 0")
  }
  let approved_amount_cents = json_i64(body, "approvedAmountCents", 0L)
  if approved_amount_cents < 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "授权金额不可为负")
  }
  let customer_consent = json_bool(body, "customerConsent", true)
  let supersede_auth_id = json_str(body, "supersedeAuthId", "").trim().to_owned()
  let notes = json_str(body, "notes", "").trim().to_owned()
  let now = @plugin_kit.now_iso()
  let consent_at = if customer_consent { now } else { "" }

  let auth_id = self.next_id("auth")
  let count = scalar_i64(self.conn, "SELECT COUNT(*) FROM authorizations") + 10L
  let auth_no = "AUTH-\{today_ymd().replace_all(old="-", new="")[2:8].to_owned()}-\{count}"

  // If replacing/changing plan, supersede the prior authorization's remaining balance
  if supersede_auth_id != "" {
    match self.get_authorization(supersede_auth_id) {
      Some(old_a) if old_a.claim_id == claim.id => {
        let upd_old = prepare_stmt(
          self.conn,
          "UPDATE authorizations SET cancelled_qty = cancelled_qty + remaining_qty, remaining_qty = 0, cancelled_amount_cents = cancelled_amount_cents + remaining_amount_cents, remaining_amount_cents = 0, status = 'superseded', superseded_by_id = ?1, updated_at = ?2 WHERE id = ?3",
        )
        bind_str(upd_old, 1, auth_id)
        bind_str(upd_old, 2, now)
        bind_str(upd_old, 3, old_a.id)
        step_and_finalize(upd_old)
      }
      _ => ()
    }
  }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO authorizations (id, claim_id, auth_no, service_mode, auth_type, item_name, part_code, approved_qty, used_qty, cancelled_qty, remaining_qty, approved_amount_cents, used_amount_cents, cancelled_amount_cents, remaining_amount_cents, customer_consent, customer_consent_at, requires_reapproval, status, superseded_by_id, approved_by, approved_by_name, notes, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,0,0,?8,?9,0,0,?9,?10,?11,0,'approved','',?12,?13,?14,?15,?15)",
  )
  bind_str(stmt, 1, auth_id)
  bind_str(stmt, 2, claim.id)
  bind_str(stmt, 3, auth_no)
  bind_str(stmt, 4, service_mode)
  bind_str(stmt, 5, auth_type)
  bind_str(stmt, 6, item_name)
  bind_str(stmt, 7, part_code)
  bind_int(stmt, 8, approved_qty)
  bind_i64(stmt, 9, approved_amount_cents)
  bind_bool(stmt, 10, customer_consent)
  bind_str(stmt, 11, consent_at)
  bind_int(stmt, 12, user.userid)
  bind_str(stmt, 13, user.nickname)
  bind_str(stmt, 14, notes)
  bind_str(stmt, 15, now)
  step_and_finalize(stmt)

  let next_status = if claim.status == "eligible" ||
    claim.status == "received" ||
    claim.status == "verifying" ||
    claim.status == "reopened" ||
    claim.status == "on_hold" {
    "authorized"
  } else {
    claim.status
  }
  let upd_c = prepare_stmt(
    self.conn,
    "UPDATE claims SET status = ?1, service_mode = ?2, version = version + 1, updated_at = ?3 WHERE id = ?4",
  )
  bind_str(upd_c, 1, next_status)
  bind_str(upd_c, 2, service_mode)
  bind_str(upd_c, 3, now)
  bind_str(upd_c, 4, claim.id)
  step_and_finalize(upd_c)

  let payload : Map[String, Json] = Map([])
  payload["authNo"] = Json::string(auth_no)
  payload["approvedQty"] = Json::number(approved_qty.to_double())
  payload["approvedAmountCents"] = Json::number(approved_amount_cents.to_double())
  payload["serviceMode"] = Json::string(service_mode)
  self.append_event(
    claim.id,
    "authorization",
    auth_id,
    "authorization.granted",
    user.userid,
    user.nickname,
    "批准授权 \{auth_no}：\{item_name}（数量 \{approved_qty}，额度 ¥\{(approved_amount_cents.to_double() / 100.0).to_string()}）",
    Json::object(payload),
  )
  self.enqueue_outbox(
    "auth:\{auth_id}",
    claim.assignee_userid,
    "authorization.granted",
    "保修授权已审批 · \{claim.claim_no}",
    "\{item_name}（授权单 \{auth_no}，数量 \{approved_qty}）已批准，可执行维修或换新。",
    claim.id,
  )

  let updated_claim = match self.get_claim(claim.id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("读取案件失败")
  }
  let rec = match self.get_authorization(auth_id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("读取授权失败")
  }
  (updated_claim, rec)
}

///|
pub fn Store::cancel_authorization_remaining(
  self : Store,
  user : AuthUser,
  claim_id : String,
  auth_id : String,
  reason : String,
) -> AuthorizationRecord raise @plugin_kit.ApiFail {
  let auth = match self.get_authorization(auth_id) {
    Some(a) if a.claim_id == claim_id => a
    _ => raise @plugin_kit.NotFound("未找到指定授权记录")
  }
  if auth.remaining_qty <= 0 && auth.remaining_amount_cents <= 0L {
    raise @plugin_kit.Conflict("NOTHING_TO_CANCEL", "该授权已无剩余可取消额度")
  }
  let now = @plugin_kit.now_iso()
  let next_status = if auth.used_qty > 0 { "exhausted" } else { "cancelled" }
  let upd = prepare_stmt(
    self.conn,
    "UPDATE authorizations SET cancelled_qty = cancelled_qty + remaining_qty, remaining_qty = 0, cancelled_amount_cents = cancelled_amount_cents + remaining_amount_cents, remaining_amount_cents = 0, status = ?1, updated_at = ?2 WHERE id = ?3",
  )
  bind_str(upd, 1, next_status)
  bind_str(upd, 2, now)
  bind_str(upd, 3, auth.id)
  step_and_finalize(upd)

  let payload : Map[String, Json] = Map([])
  payload["authNo"] = Json::string(auth.auth_no)
  payload["reason"] = Json::string(reason)
  self.append_event(
    claim_id,
    "authorization",
    auth.id,
    "authorization.cancelled",
    user.userid,
    user.nickname,
    "取消授权 \{auth.auth_no} 剩余额度（原因：\{reason}）",
    Json::object(payload),
  )

  match self.get_authorization(auth.id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("读取授权失败")
  }
}

///|
fn Store::consume_authorization(
  self : Store,
  claim_id : String,
  auth_id : String,
  qty : Int32,
  amount_cents : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let auth = match self.get_authorization(auth_id) {
    Some(a) if a.claim_id == claim_id => a
    _ => raise @plugin_kit.NotFound("关联授权记录不存在或不属于当前案件")
  }
  if auth.status == "cancelled" || auth.status == "superseded" {
    raise @plugin_kit.Conflict("AUTH_INACTIVE", "授权 \{auth.auth_no} 已作废或被新方案替代，不可使用")
  }
  if qty > auth.remaining_qty {
    raise @plugin_kit.Conflict(
      "AUTH_EXHAUSTED",
      "授权 \{auth.auth_no} 剩余可用次数不足（已用 \{auth.used_qty}/\{auth.approved_qty}，剩余 \{auth.remaining_qty}），再次使用被拒绝",
    )
  }
  if amount_cents > auth.remaining_amount_cents {
    raise @plugin_kit.Conflict(
      "AUTH_AMOUNT_EXCEEDED",
      "本次结算金额超出授权 \{auth.auth_no} 剩余额度，须重新审批增额",
    )
  }
  let new_used_qty = auth.used_qty + qty
  let new_rem_qty = auth.remaining_qty - qty
  let new_used_amt = auth.used_amount_cents + amount_cents
  let new_rem_amt = auth.remaining_amount_cents - amount_cents
  let next_status = if new_rem_qty == 0 { "exhausted" } else { "partially_used" }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE authorizations SET used_qty = ?1, remaining_qty = ?2, used_amount_cents = ?3, remaining_amount_cents = ?4, status = ?5, updated_at = ?6 WHERE id = ?7",
  )
  bind_int(upd, 1, new_used_qty)
  bind_int(upd, 2, new_rem_qty)
  bind_i64(upd, 3, new_used_amt)
  bind_i64(upd, 4, new_rem_amt)
  bind_str(upd, 5, next_status)
  bind_str(upd, 6, now)
  bind_str(upd, 7, auth.id)
  step_and_finalize(upd)
}

///|
pub fn Store::list_claim_repair_actions(
  self : Store,
  claim_id : String,
) -> Array[RepairActionRecord] {
  let out : Array[RepairActionRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, authorization_id, revision_no, parent_action_id, fault_code, action_type, action_detail, part_name, part_serial_no, old_part_recovered, old_part_serial_no, consume_qty, labor_amount_cents, parts_amount_cents, test_result, test_notes, waiver_reason, technician_userid, technician_name, performed_at, created_at FROM repair_actions WHERE claim_id = ?1 ORDER BY created_at DESC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, claim_id)
  try {
    while stmt.step() {
      out.push(read_repair_row(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_repair_action(self : Store, id : String) -> RepairActionRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, authorization_id, revision_no, parent_action_id, fault_code, action_type, action_detail, part_name, part_serial_no, old_part_recovered, old_part_serial_no, consume_qty, labor_amount_cents, parts_amount_cents, test_result, test_notes, waiver_reason, technician_userid, technician_name, performed_at, created_at FROM repair_actions WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : RepairActionRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(read_repair_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_repair_action(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
) -> (ClaimRecord, RepairActionRecord) raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("未找到报修案件")
  }
  if !user.can_access_region(claim.region) {
    raise @plugin_kit.Forbidden("无权操作该区域案件")
  }
  if claim.status == "closed" {
    raise @plugin_kit.Conflict("CLAIM_CLOSED", "已关闭案件不可登记维修动作，请先重开")
  }
  let action_detail = json_str(body, "actionDetail", "").trim().to_owned()
  if action_detail == "" {
    raise @plugin_kit.BadRequest("INVALID_ACTION_DETAIL", "修复动作描述不能为空")
  }
  let authorization_id = json_str(body, "authorizationId", "").trim().to_owned()
  let parent_action_id = json_str(body, "parentActionId", "").trim().to_owned()
  let fault_code = {
    let v = json_str(body, "faultCode", "").trim().to_owned()
    if v != "" { v } else { claim.fault_code }
  }
  let action_type = json_str(body, "actionType", "repair").trim().to_owned()
  let part_name = json_str(body, "partName", "").trim().to_owned()
  let part_serial_no = json_str(body, "partSerialNo", "").trim().to_owned()
  let old_part_recovered = json_bool(body, "oldPartRecovered", false)
  let old_part_serial_no = json_str(body, "oldPartSerialNo", "").trim().to_owned()
  let consume_qty = json_int(
    body,
    "consumeQty",
    if authorization_id != "" && parent_action_id == "" { 1 } else { 0 },
  )
  let labor_amount_cents = json_i64(body, "laborAmountCents", 0L)
  let parts_amount_cents = json_i64(body, "partsAmountCents", 0L)
  let test_result = json_str(body, "testResult", "pending").trim().to_owned()
  let test_notes = json_str(body, "testNotes", "").trim().to_owned()
  let waiver_reason = json_str(body, "waiverReason", "").trim().to_owned()
  if test_result == "waived" && waiver_reason == "" {
    raise @plugin_kit.BadRequest("WAIVER_REASON_REQUIRED", "选择测试豁免时必须填写明确豁免原因")
  }

  let mut revision_no : Int32 = 1
  if parent_action_id != "" {
    match self.get_repair_action(parent_action_id) {
      Some(prev) if prev.claim_id == claim.id => revision_no = prev.revision_no + 1
      _ => raise @plugin_kit.NotFound("未找到待修订的原维修记录")
    }
  }

  // Consume authorization atomically (skip quota deduction on pure revision unless explicitly consuming additional qty)
  if authorization_id != "" && (consume_qty > 0 || labor_amount_cents + parts_amount_cents > 0L) {
    self.consume_authorization(
      claim.id,
      authorization_id,
      consume_qty,
      labor_amount_cents + parts_amount_cents,
    )
  }

  let now = @plugin_kit.now_iso()
  let performed_at = {
    let v = json_str(body, "performedAt", "").trim().to_owned()
    if v != "" { v } else { now }
  }
  let rep_id = self.next_id("rep")
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO repair_actions (id, claim_id, authorization_id, revision_no, parent_action_id, fault_code, action_type, action_detail, part_name, part_serial_no, old_part_recovered, old_part_serial_no, consume_qty, labor_amount_cents, parts_amount_cents, test_result, test_notes, waiver_reason, technician_userid, technician_name, performed_at, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22)",
  )
  bind_str(ins, 1, rep_id)
  bind_str(ins, 2, claim.id)
  bind_str(ins, 3, authorization_id)
  bind_int(ins, 4, revision_no)
  bind_str(ins, 5, parent_action_id)
  bind_str(ins, 6, fault_code)
  bind_str(ins, 7, action_type)
  bind_str(ins, 8, action_detail)
  bind_str(ins, 9, part_name)
  bind_str(ins, 10, part_serial_no)
  bind_bool(ins, 11, old_part_recovered)
  bind_str(ins, 12, old_part_serial_no)
  bind_int(ins, 13, consume_qty)
  bind_i64(ins, 14, labor_amount_cents)
  bind_i64(ins, 15, parts_amount_cents)
  bind_str(ins, 16, test_result)
  bind_str(ins, 17, test_notes)
  bind_str(ins, 18, waiver_reason)
  bind_int(ins, 19, user.userid)
  bind_str(ins, 20, user.nickname)
  bind_str(ins, 21, performed_at)
  bind_str(ins, 22, now)
  step_and_finalize(ins)

  let next_status = if test_result == "passed" || test_result == "waived" {
    "awaiting_customer"
  } else {
    "in_repair"
  }
  let upd_c = prepare_stmt(
    self.conn,
    "UPDATE claims SET status = ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
  )
  bind_str(upd_c, 1, next_status)
  bind_str(upd_c, 2, now)
  bind_str(upd_c, 3, claim.id)
  step_and_finalize(upd_c)

  let payload : Map[String, Json] = Map([])
  payload["revisionNo"] = Json::number(revision_no.to_double())
  payload["testResult"] = Json::string(test_result)
  payload["consumeQty"] = Json::number(consume_qty.to_double())
  if part_serial_no != "" {
    payload["partSerialNo"] = Json::string(part_serial_no)
  }
  self.append_event(
    claim.id,
    "repair_action",
    rep_id,
    if revision_no > 1 { "repair.revised" } else { "repair.recorded" },
    user.userid,
    user.nickname,
    "登记维修记录（版本 v\{revision_no}，测试结果：\{test_result}）：\{action_detail}",
    Json::object(payload),
  )

  let updated_claim = match self.get_claim(claim.id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("读取案件失败")
  }
  let rec = match self.get_repair_action(rep_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("读取维修记录失败")
  }
  (updated_claim, rec)
}

///|
pub fn Store::list_claim_replacements(
  self : Store,
  claim_id : String,
) -> Array[ReplacementAssetRecord] {
  let out : Array[ReplacementAssetRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, authorization_id, old_asset_id, old_serial_no, new_asset_id, new_serial_no, old_unit_return_status, notes, replaced_by, replaced_by_name, replaced_at FROM replacement_assets WHERE claim_id = ?1 ORDER BY replaced_at DESC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, claim_id)
  try {
    while stmt.step() {
      out.push(read_replacement_row(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::bind_replacement_asset(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
) -> (ClaimRecord, ReplacementAssetRecord) raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("未找到报修案件")
  }
  if !user.can_access_region(claim.region) {
    raise @plugin_kit.Forbidden("无权操作该区域案件")
  }
  if claim.status == "closed" {
    raise @plugin_kit.Conflict("CLAIM_CLOSED", "已关闭案件不可绑定换新资产")
  }
  let old_serial = {
    let v = json_str(body, "oldSerialNo", "").trim().to_owned()
    if v != "" { v } else { claim.serial_no }
  }
  let new_serial = json_str(body, "newSerialNo", "").trim().to_owned()
  if new_serial == "" {
    raise @plugin_kit.BadRequest("INVALID_NEW_SERIAL", "换新件序列号不能为空")
  }
  if new_serial == old_serial {
    raise @plugin_kit.BadRequest("SAME_SERIAL", "换新件序列号不可与旧件序列号相同")
  }
  // Enforce strict 1-to-1 binding across all replacement records
  let chk = prepare_stmt(
    self.conn,
    "SELECT old_serial_no, new_serial_no FROM replacement_assets WHERE old_serial_no = ?1 OR new_serial_no = ?2 OR old_serial_no = ?2 OR new_serial_no = ?1",
  )
  bind_str(chk, 1, old_serial)
  bind_str(chk, 2, new_serial)
  let conflict_found = chk.step() catch { _ => false }
  finish_stmt(chk)
  if conflict_found {
    raise @plugin_kit.Conflict(
      "REPLACEMENT_ONE_TO_ONE_CONFLICT",
      "旧件序列 \{old_serial} 或换新件序列 \{new_serial} 已存在一对一换新绑定，不可重复关联",
    )
  }

  let authorization_id = json_str(body, "authorizationId", "").trim().to_owned()
  let amount_cents = json_i64(body, "amountCents", 0L)
  if authorization_id != "" {
    self.consume_authorization(claim.id, authorization_id, 1, amount_cents)
  }

  let now = @plugin_kit.now_iso()
  let old_asset = self.get_asset_by_serial(old_serial)
  let old_asset_id = match old_asset {
    Some(a) => a.id
    None => claim.asset_id
  }
  let new_asset_id = match self.get_asset_by_serial(new_serial) {
    Some(existing_new) => {
      if existing_new.replaces_asset_id != "" {
        raise @plugin_kit.Conflict(
          "NEW_ASSET_ALREADY_BOUND",
          "新序列 \{new_serial} 已关联其他旧资产",
        )
      }
      let upd_new = prepare_stmt(
        self.conn,
        "UPDATE covered_assets SET replaces_asset_id = ?1, updated_at = ?2 WHERE id = ?3",
      )
      bind_str(upd_new, 1, old_asset_id)
      bind_str(upd_new, 2, now)
      bind_str(upd_new, 3, existing_new.id)
      step_and_finalize(upd_new)
      existing_new.id
    }
    None => {
      let nid = self.next_id("ast")
      let (batch_no, prod_name, prod_model, prod_cat, supplier, region, channel, cust, c_mask, c_full, pdate, proof, pol_id, pol_ver, exp_at) = match old_asset {
        Some(a) =>
          (
            a.batch_no,
            a.product_name + "（换新）",
            a.product_model,
            a.product_category,
            a.supplier,
            a.region,
            a.channel,
            a.customer_name,
            a.customer_contact_masked,
            a.customer_contact_full,
            a.purchase_date,
            a.sales_proof_ref,
            a.policy_id,
            a.policy_version,
            a.warranty_expires_at,
          )
        None =>
          (
            claim.batch_no,
            claim.product_name + "（换新）",
            claim.product_model,
            "",
            claim.supplier,
            claim.region,
            claim.channel,
            claim.customer_name,
            claim.customer_contact_masked,
            claim.customer_contact_full,
            claim.purchase_date,
            "",
            claim.eligibility_policy_id,
            claim.eligibility_policy_version,
            "",
          )
      }
      let ins_new = prepare_stmt(
        self.conn,
        "INSERT INTO covered_assets (id, serial_no, batch_no, product_name, product_model, product_category, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, sales_proof_ref, policy_id, policy_version, warranty_expires_at, status, replaced_by_asset_id, replaces_asset_id, external_source_system, external_source_id, external_source_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,'active','',?18,'warranty',?19,'v1',?20,?20)",
      )
      bind_str(ins_new, 1, nid)
      bind_str(ins_new, 2, new_serial)
      bind_str(ins_new, 3, batch_no)
      bind_str(ins_new, 4, prod_name)
      bind_str(ins_new, 5, prod_model)
      bind_str(ins_new, 6, prod_cat)
      bind_str(ins_new, 7, supplier)
      bind_str(ins_new, 8, region)
      bind_str(ins_new, 9, channel)
      bind_str(ins_new, 10, cust)
      bind_str(ins_new, 11, c_mask)
      bind_str(ins_new, 12, c_full)
      bind_str(ins_new, 13, pdate)
      bind_str(ins_new, 14, proof)
      bind_str(ins_new, 15, pol_id)
      bind_int(ins_new, 16, pol_ver)
      bind_str(ins_new, 17, exp_at)
      bind_str(ins_new, 18, old_asset_id)
      bind_str(ins_new, 19, claim.claim_no)
      bind_str(ins_new, 20, now)
      step_and_finalize(ins_new)
      nid
    }
  }

  if old_asset_id != "" {
    let upd_old = prepare_stmt(
      self.conn,
      "UPDATE covered_assets SET status = 'replaced', replaced_by_asset_id = ?1, updated_at = ?2 WHERE id = ?3",
    )
    bind_str(upd_old, 1, new_asset_id)
    bind_str(upd_old, 2, now)
    bind_str(upd_old, 3, old_asset_id)
    step_and_finalize(upd_old)
  }

  let return_status = json_str(body, "oldUnitReturnStatus", "pending")
    .trim()
    .to_owned()
  let notes = json_str(body, "notes", "").trim().to_owned()
  let rpl_id = self.next_id("rpl")
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO replacement_assets (id, claim_id, authorization_id, old_asset_id, old_serial_no, new_asset_id, new_serial_no, old_unit_return_status, notes, replaced_by, replaced_by_name, replaced_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
  )
  bind_str(ins, 1, rpl_id)
  bind_str(ins, 2, claim.id)
  bind_str(ins, 3, authorization_id)
  bind_str(ins, 4, old_asset_id)
  bind_str(ins, 5, old_serial)
  bind_str(ins, 6, new_asset_id)
  bind_str(ins, 7, new_serial)
  bind_str(ins, 8, return_status)
  bind_str(ins, 9, notes)
  bind_int(ins, 10, user.userid)
  bind_str(ins, 11, user.nickname)
  bind_str(ins, 12, now)
  step_and_finalize(ins)

  let upd_c = prepare_stmt(
    self.conn,
    "UPDATE claims SET status = 'awaiting_customer', service_mode = 'replacement', version = version + 1, updated_at = ?1 WHERE id = ?2",
  )
  bind_str(upd_c, 1, now)
  bind_str(upd_c, 2, claim.id)
  step_and_finalize(upd_c)

  let payload : Map[String, Json] = Map([])
  payload["oldSerialNo"] = Json::string(old_serial)
  payload["newSerialNo"] = Json::string(new_serial)
  payload["oldUnitReturnStatus"] = Json::string(return_status)
  self.append_event(
    claim.id,
    "replacement",
    rpl_id,
    "replacement.bound",
    user.userid,
    user.nickname,
    "完成换新资产一对一关联：\{old_serial} → \{new_serial}（旧件状态：\{return_status}）",
    Json::object(payload),
  )

  let updated_claim = match self.get_claim(claim.id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("读取案件失败")
  }
  let list = self.list_claim_replacements(claim.id)
  let rec = if list.length() > 0 {
    list[0]
  } else {
    raise @plugin_kit.Internal("读取换新记录失败")
  }
  (updated_claim, rec)
}

///|
pub fn Store::list_claim_confirmations(
  self : Store,
  claim_id : String,
) -> Array[CustomerConfirmationRecord] {
  let out : Array[CustomerConfirmationRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, confirmed_by_name, contact_channel, confirmed, satisfaction_score, feedback, proof_attachment_id, recorded_by, recorded_by_name, confirmed_at FROM customer_confirmations WHERE claim_id = ?1 ORDER BY confirmed_at DESC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, claim_id)
  try {
    while stmt.step() {
      out.push(read_confirmation_row(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::record_customer_confirmation(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
) -> (ClaimRecord, CustomerConfirmationRecord) raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("未找到报修案件")
  }
  if !user.can_access_region(claim.region) {
    raise @plugin_kit.Forbidden("无权操作该区域案件")
  }
  let confirmed_by_name = {
    let v = json_str(body, "confirmedByName", "").trim().to_owned()
    if v != "" { v } else { claim.customer_name }
  }
  if confirmed_by_name == "" {
    raise @plugin_kit.BadRequest("CONFIRMER_REQUIRED", "请填写客户确认人姓名")
  }
  let contact_channel = json_str(body, "contactChannel", "phone").trim().to_owned()
  let confirmed = json_bool(body, "confirmed", true)
  let satisfaction = json_int(body, "satisfactionScore", 5)
  let feedback = json_str(body, "feedback", "").trim().to_owned()
  let proof_attachment_id = json_str(body, "proofAttachmentId", "").trim().to_owned()
  let now = @plugin_kit.now_iso()
  let cnf_id = self.next_id("cnf")

  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO customer_confirmations (id, claim_id, confirmed_by_name, contact_channel, confirmed, satisfaction_score, feedback, proof_attachment_id, recorded_by, recorded_by_name, confirmed_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
  )
  bind_str(ins, 1, cnf_id)
  bind_str(ins, 2, claim.id)
  bind_str(ins, 3, confirmed_by_name)
  bind_str(ins, 4, contact_channel)
  bind_bool(ins, 5, confirmed)
  bind_int(ins, 6, satisfaction)
  bind_str(ins, 7, feedback)
  bind_str(ins, 8, proof_attachment_id)
  bind_int(ins, 9, user.userid)
  bind_str(ins, 10, user.nickname)
  bind_str(ins, 11, now)
  step_and_finalize(ins)

  let next_status = if confirmed { "completed" } else { "in_repair" }
  let upd = prepare_stmt(
    self.conn,
    "UPDATE claims SET status = ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
  )
  bind_str(upd, 1, next_status)
  bind_str(upd, 2, now)
  bind_str(upd, 3, claim.id)
  step_and_finalize(upd)

  let payload : Map[String, Json] = Map([])
  payload["confirmed"] = Json::boolean(confirmed)
  payload["satisfactionScore"] = Json::number(satisfaction.to_double())
  self.append_event(
    claim.id,
    "confirmation",
    cnf_id,
    "customer.confirmed",
    user.userid,
    user.nickname,
    if confirmed {
      "客户 \{confirmed_by_name} 已确认修复效果（满意度 \{satisfaction}/5）"
    } else {
      "客户 \{confirmed_by_name} 反馈未通过确认，退回维修中：\{feedback}"
    },
    Json::object(payload),
  )

  let updated_claim = match self.get_claim(claim.id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("读取案件失败")
  }
  let list = self.list_claim_confirmations(claim.id)
  let rec = if list.length() > 0 {
    list[0]
  } else {
    raise @plugin_kit.Internal("读取客户确认失败")
  }
  (updated_claim, rec)
}

///|
pub fn Store::close_claim(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
) -> ClaimRecord raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("未找到报修案件")
  }
  if !user.can_access_region(claim.region) {
    raise @plugin_kit.Forbidden("无权关闭该区域案件")
  }
  if claim.status == "closed" {
    return claim
  }
  let close_notes = json_str(body, "notes", "").trim().to_owned()
  let waiver_reason = json_str(body, "testWaiverReason", "").trim().to_owned()

  // Gate 1: Must have customer confirmation (unless ineligible out-of-warranty closure explicitly noted? PRD: 客户未确认不能关闭!)
  let confirms = self.list_claim_confirmations(claim.id)
  let mut has_confirmed = false
  for c in confirms {
    if c.confirmed {
      has_confirmed = true
      break
    }
  }
  if !has_confirmed {
    raise @plugin_kit.Conflict(
      "CUSTOMER_CONFIRMATION_REQUIRED",
      "客户尚未确认修复/处理结果，不可关闭案件",
    )
  }

  // Gate 2: Must have passed/waived repair test result OR completed replacement OR explicit waiver reason
  let repairs = self.list_claim_repair_actions(claim.id)
  let replacements = self.list_claim_replacements(claim.id)
  let mut has_test_or_waiver = replacements.length() > 0 || waiver_reason != ""
  for r in repairs {
    if r.test_result == "passed" || (r.test_result == "waived" && r.waiver_reason != "") {
      has_test_or_waiver = true
      break
    }
  }
  if !has_test_or_waiver {
    raise @plugin_kit.Conflict(
      "TEST_RESULT_REQUIRED",
      "关闭前必须具备通过的维修测试结果、换新绑定或明确的测试豁免理由",
    )
  }

  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE claims SET status = 'closed', closed_at = ?1, version = version + 1, updated_at = ?1 WHERE id = ?2",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, claim.id)
  step_and_finalize(upd)

  let payload : Map[String, Json] = Map([])
  payload["notes"] = Json::string(close_notes)
  payload["testWaiverReason"] = Json::string(waiver_reason)
  self.append_event(
    claim.id,
    "claim",
    claim.id,
    "claim.closed",
    user.userid,
    user.nickname,
    "关闭保修案件 \{claim.claim_no}（测试与客户确认门禁均已满足）",
    Json::object(payload),
  )

  match self.get_claim(claim.id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("读取案件失败")
  }
}

///|
pub fn Store::reopen_claim(
  self : Store,
  user : AuthUser,
  claim_id : String,
  reason : String,
) -> ClaimRecord raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("未找到报修案件")
  }
  if !user.can_access_region(claim.region) {
    raise @plugin_kit.Forbidden("无权重开该区域案件")
  }
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "重开案件必须填写原因")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE claims SET status = 'reopened', version = version + 1, updated_at = ?1 WHERE id = ?2",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, claim.id)
  step_and_finalize(upd)

  let payload : Map[String, Json] = Map([])
  payload["reason"] = Json::string(clean_reason)
  self.append_event(
    claim.id,
    "claim",
    claim.id,
    "claim.reopened",
    user.userid,
    user.nickname,
    "重开保修案件 \{claim.claim_no}（原因：\{clean_reason}）",
    Json::object(payload),
  )

  match self.get_claim(claim.id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("读取案件失败")
  }
}

///|
pub fn Store::hold_claim(
  self : Store,
  user : AuthUser,
  claim_id : String,
  reason : String,
) -> ClaimRecord raise @plugin_kit.ApiFail {
  let claim = match self.get_claim(claim_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("未找到报修案件")
  }
  if !user.can_access_region(claim.region) {
    raise @plugin_kit.Forbidden("无权挂起该区域案件")
  }
  if claim.status == "closed" {
    raise @plugin_kit.Conflict("CLAIM_CLOSED", "已关闭案件不可挂起")
  }
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "挂起案件必须填写原因")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE claims SET status = 'on_hold', version = version + 1, updated_at = ?1 WHERE id = ?2",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, claim.id)
  step_and_finalize(upd)

  let payload : Map[String, Json] = Map([])
  payload["reason"] = Json::string(clean_reason)
  self.append_event(
    claim.id,
    "claim",
    claim.id,
    "claim.on_hold",
    user.userid,
    user.nickname,
    "挂起保修案件 \{claim.claim_no}（原因：\{clean_reason}）",
    Json::object(payload),
  )

  match self.get_claim(claim.id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("读取案件失败")
  }
}

///|
pub fn Store::list_claim_events(
  self : Store,
  claim_id~ : String = "",
  limit~ : Int32 = 100,
) -> Array[ClaimEventRecord] {
  let out : Array[ClaimEventRecord] = []
  let sql = if claim_id != "" {
    "SELECT id, claim_id, entity_type, entity_id, event_type, actor_userid, actor_name, summary, payload_json, created_at FROM claim_events WHERE claim_id = ?1 ORDER BY created_at DESC LIMIT ?2"
  } else {
    "SELECT id, claim_id, entity_type, entity_id, event_type, actor_userid, actor_name, summary, payload_json, created_at FROM claim_events ORDER BY created_at DESC LIMIT ?1"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return out }
  if claim_id != "" {
    bind_str(stmt, 1, claim_id)
    bind_int(stmt, 2, limit)
  } else {
    bind_int(stmt, 1, limit)
  }
  try {
    while stmt.step() {
      out.push(read_event_row(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_claim_attachments(
  self : Store,
  claim_id : String,
) -> Array[AttachmentRecord] {
  let out : Array[AttachmentRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, file_key, claim_id, entity_type, entity_id, filename, mime_type, size_bytes, sha256, storage_path, uploaded_by, uploaded_by_name, scope_region, created_at FROM attachments WHERE claim_id = ?1 ORDER BY created_at DESC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, claim_id)
  try {
    while stmt.step() {
      out.push(read_attachment_row(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_attachment_by_key(
  self : Store,
  file_key : String,
) -> AttachmentRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, file_key, claim_id, entity_type, entity_id, filename, mime_type, size_bytes, sha256, storage_path, uploaded_by, uploaded_by_name, scope_region, created_at FROM attachments WHERE file_key = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, file_key)
  let mut out : AttachmentRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(read_attachment_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::find_attachment_storage_by_sha(
  self : Store,
  sha256 : String,
) -> String? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT storage_path FROM attachments WHERE sha256 = ?1 LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, sha256)
  let mut out : String? = None
  if (stmt.step() catch { _ => false }) {
    let p = col_str(stmt, 0)
    if p != "" {
      out = Some(p)
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::insert_attachment(
  self : Store,
  file_key : String,
  claim_id : String,
  entity_type : String,
  entity_id : String,
  filename : String,
  mime_type : String,
  size_bytes : Int32,
  sha256 : String,
  storage_path : String,
  user : AuthUser,
  scope_region : String,
) -> AttachmentRecord raise @plugin_kit.ApiFail {
  let id = self.next_id("att")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO attachments (id, file_key, claim_id, entity_type, entity_id, filename, mime_type, size_bytes, sha256, storage_path, uploaded_by, uploaded_by_name, scope_region, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, file_key)
  bind_str(stmt, 3, claim_id)
  bind_str(stmt, 4, entity_type)
  bind_str(stmt, 5, entity_id)
  bind_str(stmt, 6, filename)
  bind_str(stmt, 7, mime_type)
  bind_int(stmt, 8, size_bytes)
  bind_str(stmt, 9, sha256)
  bind_str(stmt, 10, storage_path)
  bind_int(stmt, 11, user.userid)
  bind_str(stmt, 12, user.nickname)
  bind_str(stmt, 13, scope_region)
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)

  let payload : Map[String, Json] = Map([])
  payload["filename"] = Json::string(filename)
  payload["sha256"] = Json::string(sha256)
  payload["sizeBytes"] = Json::number(size_bytes.to_double())
  self.append_event(
    claim_id,
    "attachment",
    id,
    "attachment.uploaded",
    user.userid,
    user.nickname,
    "上传保修证据附件：\{filename}",
    Json::object(payload),
  )

  match self.get_attachment_by_key(file_key) {
    Some(a) => a
    None => raise @plugin_kit.Internal("读取附件记录失败")
  }
}

///|
pub fn Store::compute_metrics(
  self : Store,
  user : AuthUser,
  region~ : String = "",
  supplier~ : String = "",
  date_from~ : String = "",
  date_to~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let (claims, _) = self.list_claims(
    user,
    region=region,
    supplier=supplier,
    date_from=date_from,
    date_to=date_to,
    page=1,
    page_size=200,
  )
  let assets = self.list_assets(user, region=region, supplier=supplier)
  let total_assets = assets.length()
  let total_claims = claims.length()

  let mut closed_count = 0
  let mut active_count = 0
  let mut repeat_total = 0
  let mut repeat_closed = 0
  let mut first_time_fix_closed = 0
  let mut total_resolution_hours = 0.0
  let mut closed_cost_cents = 0L
  let mut all_authorized_cents = 0L

  // Per-policy cost & supplier/batch trend maps
  let policy_cost : Map[String, (Int32, Int64)] = Map([])
  let supplier_stats : Map[String, (Int32, Int32, Int32, Int64)] = Map([]) // (claims, closed, repeats, cost_cents)
  let batch_stats : Map[String, (Int32, Int32, Int32)] = Map([]) // (claims, closed, repeats)

  for c in claims {
    if c.is_repeat_fault {
      repeat_total += 1
    }
    let auths = self.list_claim_authorizations(c.id)
    let mut claim_used_cents = 0L
    for a in auths {
      all_authorized_cents += a.approved_amount_cents
      claim_used_cents += a.used_amount_cents
    }

    let sup = if c.supplier != "" { c.supplier } else { "未标注供应商" }
    let (sc, scl, sr, scost) = supplier_stats.get(sup).unwrap_or((0, 0, 0, 0L))
    supplier_stats[sup] = (
      sc + 1,
      scl + (if c.status == "closed" { 1 } else { 0 }),
      sr + (if c.is_repeat_fault { 1 } else { 0 }),
      scost + claim_used_cents,
    )

    let bat = if c.batch_no != "" { c.batch_no } else { "未标注批次" }
    let (bc, bcl, br) = batch_stats.get(bat).unwrap_or((0, 0, 0))
    batch_stats[bat] = (
      bc + 1,
      bcl + (if c.status == "closed" { 1 } else { 0 }),
      br + (if c.is_repeat_fault { 1 } else { 0 }),
    )

    if c.status == "closed" {
      closed_count += 1
      closed_cost_cents += claim_used_cents
      if c.is_repeat_fault {
        repeat_closed += 1
      }
      let repairs = self.list_claim_repair_actions(c.id)
      // First-time fix: closed claim, not a repeat fault, and <= 1 repair action (or replacement)
      if !c.is_repeat_fault && repairs.length() <= 1 {
        first_time_fix_closed += 1
      }
      total_resolution_hours += hours_between_iso(c.received_at, c.closed_at)
      let pol_key = if c.eligibility_policy_id != "" {
        "\{c.eligibility_policy_id} (v\{c.eligibility_policy_version})"
      } else {
        "未关联政策"
      }
      let (pc, pcost) = policy_cost.get(pol_key).unwrap_or((0, 0L))
      policy_cost[pol_key] = (pc + 1, pcost + claim_used_cents)
    } else if c.status != "ineligible" {
      active_count += 1
    }
  }

  let claim_rate_pct = if total_assets > 0 {
    (total_claims.to_double() * 100.0 / total_assets.to_double())
  } else {
    0.0
  }
  let ftf_rate_pct = if closed_count > 0 {
    (first_time_fix_closed.to_double() * 100.0 / closed_count.to_double())
  } else {
    0.0
  }
  let avg_res_hours = if closed_count > 0 {
    total_resolution_hours / closed_count.to_double()
  } else {
    0.0
  }
  let repeat_rate_pct = if closed_count > 0 {
    (repeat_closed.to_double() * 100.0 / closed_count.to_double())
  } else {
    0.0
  }

  let policy_arr : Array[Json] = []
  policy_cost.each(fn(k, v) {
    let m : Map[String, Json] = Map([])
    m["policyKey"] = Json::string(k)
    m["closedClaims"] = Json::number(v.0.to_double())
    m["costCents"] = Json::number(v.1.to_double())
    policy_arr.push(Json::object(m))
  })

  let sup_arr : Array[Json] = []
  supplier_stats.each(fn(k, v) {
    let m : Map[String, Json] = Map([])
    m["supplier"] = Json::string(k)
    m["totalClaims"] = Json::number(v.0.to_double())
    m["closedClaims"] = Json::number(v.1.to_double())
    m["repeatClaims"] = Json::number(v.2.to_double())
    m["costCents"] = Json::number(v.3.to_double())
    sup_arr.push(Json::object(m))
  })

  let bat_arr : Array[Json] = []
  batch_stats.each(fn(k, v) {
    let m : Map[String, Json] = Map([])
    m["batchNo"] = Json::string(k)
    m["totalClaims"] = Json::number(v.0.to_double())
    m["closedClaims"] = Json::number(v.1.to_double())
    m["repeatClaims"] = Json::number(v.2.to_double())
    bat_arr.push(Json::object(m))
  })

  let out : Map[String, Json] = Map([])
  out["denominator"] = Json::string("closed_claims")
  out["denominatorCount"] = Json::number(closed_count.to_double())
  out["timezone"] = Json::string(DEFAULT_TIMEZONE)
  out["methodology"] = Json::string(
    "一次修复率、平均处理时长、已关闭重复故障率与政策成本严格以已关闭案件（closed）为固定分母；索赔率=总报修数/在保资产数。",
  )
  out["totalAssets"] = Json::number(total_assets.to_double())
  out["totalClaims"] = Json::number(total_claims.to_double())
  out["activeClaims"] = Json::number(active_count.to_double())
  out["closedClaims"] = Json::number(closed_count.to_double())
  out["repeatClaimsTotal"] = Json::number(repeat_total.to_double())
  out["repeatClaimsClosed"] = Json::number(repeat_closed.to_double())
  out["claimRatePct"] = Json::number(claim_rate_pct)
  out["firstTimeFixRatePct"] = Json::number(ftf_rate_pct)
  out["avgResolutionHours"] = Json::number(avg_res_hours)
  out["repeatFaultRatePct"] = Json::number(repeat_rate_pct)
  out["closedPolicyCostCents"] = Json::number(closed_cost_cents.to_double())
  out["totalAuthorizedCents"] = Json::number(all_authorized_cents.to_double())
  out["policyCosts"] = Json::array(policy_arr)
  out["supplierTrends"] = Json::array(sup_arr)
  out["batchTrends"] = Json::array(bat_arr)
  Json::object(out)
}

///|
pub fn Store::build_ai_brief(
  self : Store,
  claim : ClaimRecord,
) -> Json {
  let asset = self.get_asset_by_serial(claim.serial_no)
  let elgs = self.list_claim_eligibilities(claim.id)
  let auths = self.list_claim_authorizations(claim.id)
  let repairs = self.list_claim_repair_actions(claim.id)
  let replaces = self.list_claim_replacements(claim.id)
  let confirms = self.list_claim_confirmations(claim.id)

  let checklist : Array[Json] = []
  checklist.push(
    Json::string(
      if asset is Some(_) {
        "✓ 序列号 \{claim.serial_no} 已匹配在保台账（批次 \{claim.batch_no}）"
      } else {
        "! 序列号 \{claim.serial_no} 尚未在台账登记，需人工核对销售记录"
      },
    ),
  )
  checklist.push(
    Json::string(
      if claim.purchase_date != "" {
        "✓ 购机日期已记录：\{claim.purchase_date}"
      } else {
        "! 缺少购机日期与销售发票凭证，不可仅凭口述判定保内"
      },
    ),
  )
  checklist.push(
    Json::string(
      if claim.is_repeat_fault {
        "! 90 天内重复故障告警：与历史案件 \{claim.repeat_of_claim_no} 同故障码 \{claim.fault_code}，请重点排查根因且切勿合并原案"
      } else {
        "✓ 90 天重复故障窗口内无同故障码历史案件"
      },
    ),
  )
  checklist.push(
    Json::string(
      if confirms.any(fn(c) { c.confirmed }) {
        "✓ 已取得客户确认记录"
      } else {
        "! 尚未取得客户确认，关闭案件门禁将自动拦截"
      },
    ),
  )

  let draft = if claim.eligibility_result == "pending_proof" {
    "您好，\{claim.customer_name}：您反馈的产品（序列号 \{claim.serial_no}，案件号 \{claim.claim_no}）我们已受理。为核验保修资格，请补充提供购机发票或电子订单凭证照片，我们将在核验完成后第一时间为您安排后续服务。"
  } else if claim.eligibility_result == "out_of_warranty" {
    "您好，\{claim.customer_name}：经核对序列号 \{claim.serial_no}（案件号 \{claim.claim_no}）的购机记录与保修条款，本次报修已超出保修范围或触发排除条款。如您需要保外付费维修报价，我们可为您进一步测算。"
  } else if claim.status == "awaiting_customer" {
    "您好，\{claim.customer_name}：您的保修案件 \{claim.claim_no}（序列号 \{claim.serial_no}）已完成维修/换新并通过检测。请您验收确认设备运行正常，并回复确认结果以便我们为您办理结案。"
  } else {
    "您好，\{claim.customer_name}：您的保修案件 \{claim.claim_no}（序列号 \{claim.serial_no}，故障码 \{claim.fault_code}）目前处于「\{claim.status}」阶段，已有 \{auths.length()} 项授权、\{repairs.length()} 条维修记录与 \{replaces.length()} 条换新记录，我们将持续为您跟进。"
  }

  let m : Map[String, Json] = Map([])
  m["readOnly"] = Json::boolean(true)
  m["aiGuardrail"] = Json::string(
    "AI 助手仅提供只读核对清单、客户沟通草稿与重复故障提示，严禁自动判定保内、批准换新或关闭案件。",
  )
  m["claimId"] = Json::string(claim.id)
  m["claimNo"] = Json::string(claim.claim_no)
  m["eligibilityCount"] = Json::number(elgs.length().to_double())
  m["checklist"] = Json::array(checklist)
  m["customerDraft"] = Json::string(draft)
  m["repeatFaultAlert"] = Json::boolean(claim.is_repeat_fault)
  m["repeatOfClaimNo"] = Json::string(claim.repeat_of_claim_no)
  Json::object(m)
}

///|
pub fn Store::preview_assets_csv(
  self : Store,
  csv_text : String,
) -> (Array[Map[String, Json]], Array[Map[String, Json]]) {
  let rows = parse_csv_lines(csv_text)
  let valid : Array[Map[String, Json]] = []
  let errors : Array[Map[String, Json]] = []
  if rows.length() <= 1 {
    return (valid, errors)
  }
  let seen : Map[String, Bool] = Map([])
  let mut idx = 1
  while idx < rows.length() {
    let row = rows[idx]
    let line_no = idx + 1
    let col = fn(i : Int) -> String {
      if i < row.length() { row[i].trim().to_owned() } else { "" }
    }
    let serial_no = col(0)
    let product_name = col(1)
    let product_model = col(2)
    let batch_no = col(3)
    let supplier = col(4)
    let region = if col(5) != "" { col(5) } else { "华南区" }
    let channel = if col(6) != "" { col(6) } else { "线上旗舰店" }
    let customer_name = col(7)
    let customer_contact = col(8)
    let purchase_date = col(9)
    let sales_proof_ref = col(10)
    let policy_id = col(11)

    let errs : Array[String] = []
    if serial_no == "" {
      errs.push("序列号不能为空")
    } else if seen.contains(serial_no) {
      errs.push("CSV 内序列号重复")
    } else if self.get_asset_by_serial(serial_no) is Some(_) {
      errs.push("序列号已存在于台账")
    }
    if product_name == "" {
      errs.push("产品名称不能为空")
    }
    if purchase_date != "" && parse_ymd(purchase_date) is None {
      errs.push("购买日期格式须为 YYYY-MM-DD")
    }
    if policy_id != "" && self.get_policy(policy_id) is None {
      errs.push("政策 ID 不存在")
    }

    if errs.length() > 0 {
      let em : Map[String, Json] = Map([])
      em["row"] = Json::number(line_no.to_double())
      em["serialNo"] = Json::string(serial_no)
      em["error"] = Json::string(errs.join("；"))
      errors.push(em)
    } else {
      seen[serial_no] = true
      let vm : Map[String, Json] = Map([])
      vm["row"] = Json::number(line_no.to_double())
      vm["serialNo"] = Json::string(serial_no)
      vm["productName"] = Json::string(product_name)
      vm["productModel"] = Json::string(product_model)
      vm["batchNo"] = Json::string(batch_no)
      vm["supplier"] = Json::string(supplier)
      vm["region"] = Json::string(region)
      vm["channel"] = Json::string(channel)
      vm["customerName"] = Json::string(customer_name)
      vm["customerContact"] = Json::string(customer_contact)
      vm["purchaseDate"] = Json::string(purchase_date)
      vm["salesProofRef"] = Json::string(sales_proof_ref)
      vm["policyId"] = Json::string(policy_id)
      valid.push(vm)
    }
    idx += 1
  }
  (valid, errors)
}

///|
pub fn Store::list_saved_views(
  self : Store,
  userid : Int32,
) -> Array[SavedViewRecord] {
  let out : Array[SavedViewRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, owner_userid, name, scope, filters_json, is_shared, created_at FROM saved_views WHERE is_shared = 1 OR owner_userid = ?1 ORDER BY created_at DESC",
  ) catch {
    _ => return out
  }
  bind_int(stmt, 1, userid)
  try {
    while stmt.step() {
      out.push(read_saved_view_row(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_saved_view(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
) -> SavedViewRecord raise @plugin_kit.ApiFail {
  let name = json_str(body, "name", "").trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("INVALID_VIEW_NAME", "视图名称不能为空")
  }
  let scope = json_str(body, "scope", "claims").trim().to_owned()
  let filters_json = match body.get("filters") {
    Some(j) => j.stringify()
    None => "{}"
  }
  let is_shared = json_bool(body, "isShared", false)
  let id = self.next_id("view")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO saved_views (id, owner_userid, name, scope, filters_json, is_shared, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, user.userid)
  bind_str(stmt, 3, name)
  bind_str(stmt, 4, scope)
  bind_str(stmt, 5, filters_json)
  bind_bool(stmt, 6, is_shared)
  bind_str(stmt, 7, now)
  step_and_finalize(stmt)
  { id, owner_userid: user.userid, name, scope, filters_json, is_shared, created_at: now }
}

///|
pub fn Store::delete_saved_view(
  self : Store,
  user : AuthUser,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    if user.is_admin {
      "DELETE FROM saved_views WHERE id = ?1"
    } else {
      "DELETE FROM saved_views WHERE id = ?1 AND owner_userid = ?2"
    },
  )
  bind_str(stmt, 1, id)
  if !user.is_admin {
    bind_int(stmt, 2, user.userid)
  }
  step_and_finalize(stmt)
}

///|
pub fn Store::grant_role(
  self : Store,
  actor : AuthUser,
  body : Map[String, Json],
) -> RoleBindingRecord raise @plugin_kit.ApiFail {
  let userid = json_int(body, "userid", 0)
  if userid <= 0 {
    raise @plugin_kit.BadRequest("INVALID_USERID", "用户 ID 无效")
  }
  let role = json_str(body, "role", "technician").trim().to_owned()
  let region_scope = json_str(body, "regionScope", "").trim().to_owned()
  let can_export = json_bool(body, "canExport", false)
  let can_view_sensitive = json_bool(body, "canViewSensitive", false)
  let id = self.next_id("role")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO role_bindings (id, userid, role, region_scope, can_export, can_view_sensitive, revoked_at, granted_by, created_at) VALUES (?1,?2,?3,?4,?5,?6,'',?7,?8)",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, userid)
  bind_str(stmt, 3, role)
  bind_str(stmt, 4, region_scope)
  bind_bool(stmt, 5, can_export)
  bind_bool(stmt, 6, can_view_sensitive)
  bind_int(stmt, 7, actor.userid)
  bind_str(stmt, 8, now)
  step_and_finalize(stmt)

  let payload : Map[String, Json] = Map([])
  payload["userid"] = Json::number(userid.to_double())
  payload["role"] = Json::string(role)
  payload["regionScope"] = Json::string(region_scope)
  payload["canExport"] = Json::boolean(can_export)
  payload["canViewSensitive"] = Json::boolean(can_view_sensitive)
  self.append_event(
    "",
    "role",
    id,
    "role.granted",
    actor.userid,
    actor.nickname,
    "授予用户 #\{userid} 角色 \{role}（区域：\{region_scope}，导出：\{can_export}）",
    Json::object(payload),
  )

  {
    id,
    userid,
    role,
    region_scope,
    can_export,
    can_view_sensitive,
    revoked_at: "",
    granted_by: actor.userid,
    created_at: now,
  }
}

///|
pub fn Store::revoke_role(
  self : Store,
  actor : AuthUser,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE role_bindings SET revoked_at = ?1 WHERE id = ?2",
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, id)
  step_and_finalize(stmt)

  let payload : Map[String, Json] = Map([])
  payload["roleBindingId"] = Json::string(id)
  self.append_event(
    "",
    "role",
    id,
    "role.revoked",
    actor.userid,
    actor.nickname,
    "撤销角色授权 \{id}（保留历史操作快照）",
    Json::object(payload),
  )
}
