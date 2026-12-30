///|
/// Shared application state and HTTP router for the Client Hub MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager?
  mut auth_hook : ((String) -> AuthUser?)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(config.db_path, skip_seed=config.skip_seed)
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=config.admin_user_ids,
    dev_bypass_auth=config.dev_bypass_auth,
  )
  let service_tokens = if config.app_secret != "" {
    Some(
      @plugin_kit.ServiceTokenManager::new(
        dootask_server=config.dootask_server,
        appid=config.app_id,
        secret=config.app_secret,
      ),
    )
  } else {
    None
  }
  { config, store, auth, service_tokens, auth_hook: None }
}

///|
pub fn AppState::close(self : AppState) -> Unit {
  self.store.close()
}

///|
pub fn AppState::set_auth_hook(
  self : AppState,
  hook : ((String) -> AuthUser?)?,
) -> Unit {
  self.auth_hook = hook
}

///|
/// Materialize realistic small demo deliverable files so seeded downloads work out-of-the-box.
pub async fn AppState::ensure_seed_files(self : AppState) -> Unit {
  if self.config.skip_seed {
    return
  }
  @fs.mkdir(
    self.config.uploads_dir,
    permission=0o755,
    recursive=true,
    allow_exist=true,
  ) catch {
    _ => return
  }

  let brand_svg =
    #|<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" fill="none">
    #|  <rect width="640" height="360" rx="20" fill="#F2F3F5"/>
    #|  <rect x="32" y="32" width="576" height="296" rx="16" fill="#FFFFFF"/>
    #|  <rect x="64" y="64" width="72" height="72" rx="18" fill="#2A74E8"/>
    #|  <path d="M84 100L96 112L118 88" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
    #|  <text x="156" y="96" font-family="Helvetica Neue, Arial, sans-serif" font-size="24" font-weight="700" fill="#1F2329">YUNFAN BRAND SYSTEM v2.0</text>
    #|  <text x="156" y="124" font-family="Helvetica Neue, Arial, sans-serif" font-size="14" fill="#646A73">Primary Palette · Typography · Responsive Grid Specification</text>
    #|  <rect x="64" y="168" width="110" height="96" rx="12" fill="#2A74E8"/>
    #|  <rect x="190" y="168" width="110" height="96" rx="12" fill="#0EA5A4"/>
    #|  <rect x="316" y="168" width="110" height="96" rx="12" fill="#84C56A"/>
    #|  <rect x="442" y="168" width="134" height="96" rx="12" fill="#1F2329"/>
    #|  <text x="64" y="290" font-family="Helvetica Neue, Arial, sans-serif" font-size="12" fill="#8F959E">Client Hub Deliverable Preview Asset · Ready for Sign-off</text>
    #|</svg>

  let homepage_md =
    #|# 云帆智能官网高保真验收清单 (v2.1)
    #|
    #|## 1. 页面范围
    #|- 品牌首页（桌面 1440px / 平板 768px / 移动 390px 三端断点）
    #|- 产品矩阵与方案对比卡片
    #|- 行业客户案例与成果指标模块
    #|- 预约演示表单与嵌入式留资组件
    #|
    #|## 2. 视觉与交互核对项
    #|- 浅色与深色模式文字对比度满足 WCAG AA
    #|- 移动端底部安全区留白与触屏 40px 按钮高度
    #|- 首屏关键图懒加载与 SVG 矢量清晰度
    #|
    #|## 3. 验收确认方式
    #|请在客户门户「交付里程碑」中对「阶段二：官网高保真原型与交互终稿」点击「确认验收」完成在线签字，或点击「提出修改意见」提交具体修改点。

  let huarui_md =
    #|# 华睿供应链数据中台 · 实时库存指标与接口契约 (v1.2)
    #|
    #|## 覆盖范围
    #|- 华东、华南、华北、欧洲、北美等 12 个中心仓实时库存汇总
    #|- 库存周转率、安全库存天数、缺货风险等级计算口径
    #|
    #|## 预警规则说明
    #|- 一级预警：安全库存天数 < 3 天或日波动率 > 35%
    #|- 二级预警：单 SKU 连续 48 小时滞留异常
    #|- 支持按仓库与品类的多维过滤与即时通知

  let qinghe_md =
    #|# 青禾新能源小程序 · 运维与发布交接手册 (v1.0)
    #|
    #|## 交付成果总览
    #|- 小程序端源码与构建流水线配置
    #|- 充电桩预约、会员权益与售后工单后端 API 文档
    #|- 线上性能监控看板与值班告警应急预案

  let brand_assets_md =
    #|# 星辰云帆品牌资产与字体授权说明
    #|
    #|- 主标色：#2A74E8（品牌蓝） / 辅色：#0EA5A4
    #|- 矢量文件：Logo 横版、竖版及反白单色 SVG 均已确认
    #|- 字体授权：思源黑体 / Helvetica Neue 商业官网授权范围已核实

  let copy_draft_md =
    #|# 星辰云帆官网核心产品卖点与客户案例定稿
    #|
    #|## 核心价值主张
    #|1. 全链路智能感知与可视化协同平台
    #|2. 开箱即用的跨端响应式交互体验
    #|3. 企业级数据加密与精细化权限隔离
    #|
    #|## 标杆客户案例
    #|- 案例 A：制造集团多工厂数字化看板改造
    #|- 案例 B：跨境物流企业全球库存透明化协同
    #|- 案例 C：新能源运营商终端服务体验升级

  let files : Array[(String, String)] = [
    ("seed-yunfan-brand-guide-v2.svg", brand_svg),
    ("seed-yunfan-homepage-spec-v2.1.md", homepage_md),
    ("seed-huarui-inventory-api-v1.2.md", huarui_md),
    ("seed-qinghe-handover-manual-v1.0.md", qinghe_md),
    ("seed-yunfan-brand-assets-brief.md", brand_assets_md),
    ("seed-yunfan-copy-draft.md", copy_draft_md),
  ]
  for pair in files {
    let (fname, content) = pair
    let full_path = "\{self.config.uploads_dir}/\{fname}"
    let exists = @fs.exists(full_path)
    if !exists {
      @fs.write_file(full_path, @utf8.encode(content)) catch { _ => () }
    }
  }
}

///|
async fn drain_body(body_reader : &@io.Reader) -> Unit {
  let _ = body_reader.read_all() catch { _ => return }
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int32 = 2 * 1024 * 1024,
) -> Map[String, Json] raise @plugin_kit.ApiFail {
  let raw = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  if raw.length() == 0 {
    return Map([])
  }
  let text = @utf8.decode(raw) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体编码无效")
  }
  let trimmed = text.trim().to_owned()
  if trimmed == "" {
    return Map([])
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体 JSON 格式无效")
  }
  match parsed {
    Object(m) => m
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体须为 JSON 对象")
  }
}

///|
async fn send_err(
  conn : @http.ServerConnection,
  err : @plugin_kit.ApiFail,
) -> Unit {
  let code = @plugin_kit.api_fail_code(err)
  let msg = @plugin_kit.api_fail_message(err)
  let status = @plugin_kit.api_fail_status(err)
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(code)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn send_err_code(
  conn : @http.ServerConnection,
  status : Int32,
  code : String,
  msg : String,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(code)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
fn header_val(
  headers : Map[@http.CaseInsensitiveString, String],
  key : String,
) -> String {
  match headers.get(@http.CaseInsensitiveString(key)) {
    Some(v) => v
    None => ""
  }
}

///|
fn extract_visitor_ip(headers : Map[@http.CaseInsensitiveString, String]) -> String {
  let xff = header_val(headers, "x-forwarded-for")
  if xff != "" {
    let mut comma = -1
    for i in 0..<xff.length() {
      if xff[i] == ',' {
        comma = i
        break
      }
    }
    let first = if comma > 0 { xff[:comma].to_owned() } else { xff }
    return first.trim().to_owned()
  }
  let real_ip = header_val(headers, "x-real-ip")
  if real_ip != "" {
    return real_ip.trim().to_owned()
  }
  "127.0.0.1"
}

///|
async fn AppState::authenticate(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser raise @plugin_kit.ApiFail {
  if self.auth_hook is Some(hook) {
    let tok = match @plugin_kit.extract_bearer_token(headers) {
      Some(t) => t
      None => ""
    }
    match hook(tok) {
      Some(u) => return u
      None => raise @plugin_kit.Unauthorized("缺少有效身份凭证")
    }
  }
  let ctx = self.auth.authenticate(headers)
  {
    userid: ctx.userid,
    nickname: ctx.nickname,
    email: ctx.email,
    userimg: ctx.userimg,
    is_admin: ctx.is_admin,
    token: ctx.token,
  }
}

///|
fn normalize_route_path(pathname : String) -> String {
  let decoded = @plugin_kit.url_decode(pathname)
  if decoded == "/apps/client-hub" || decoded == "/apps/client-hub/" {
    return "/"
  }
  if decoded.has_prefix("/apps/client-hub/") {
    return "/" + decoded[17:].to_owned()
  }
  decoded
}

///|
async fn AppState::generate_unique_token(self : AppState) -> String {
  for _attempt in 0..<8 {
    let tok = @plugin_kit.generate_token(bytes=12)
    let exists = self.store.token_exists(tok) catch { _ => false }
    if !exists {
      return tok
    }
  }
  "ch_" + @plugin_kit.random_hex(12)
}

///|
fn parse_project_input(body : Map[String, Json]) -> ProjectInput {
  {
    name: json_str(body, "name", ""),
    client_name: json_str(body, "clientName", ""),
    contact_name: json_str(body, "contactName", ""),
    contact_email: json_str(body, "contactEmail", ""),
    description: json_str(body, "description", ""),
    welcome_message: json_str(body, "welcomeMessage", ""),
    accent_color: json_str(body, "accentColor", "#2A74E8"),
    status: json_str(body, "status", "delivering"),
    owner_id: json_int(body, "ownerId", 0),
    owner_name: json_str(body, "ownerName", ""),
    portal_enabled: json_bool(body, "portalEnabled", true),
    passcode: json_str(body, "passcode", ""),
    clear_passcode: json_bool(body, "clearPasscode", false),
    expires_at: json_str(body, "expiresAt", ""),
    template_id: json_str(body, "templateId", ""),
  }
}

///|
fn parse_template_input(body : Map[String, Json]) -> ProjectTemplateInput {
  let milestones : Array[TemplateMilestoneItem] = []
  match body.get("milestones") {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Object(m) => {
            let title = json_str(m, "title", "")
            if title != "" {
              let offset = json_int(m, "offsetDays", 7)
              milestones.push({
                title,
                description: json_str(m, "description", ""),
                offset_days: if offset >= 0 { offset } else { 0 },
              })
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  let requests : Array[TemplateRequestItem] = []
  match body.get("requests") {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Object(m) => {
            let title = json_str(m, "title", "")
            if title != "" {
              let offset = json_int(m, "offsetDays", 5)
              requests.push({
                title,
                description: json_str(m, "description", ""),
                kind: normalize_request_kind(json_str(m, "kind", "file_upload")),
                required: json_bool(m, "required", true),
                offset_days: if offset >= 0 { offset } else { 0 },
              })
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  {
    name: json_str(body, "name", ""),
    category: json_str(body, "category", "custom"),
    description: json_str(body, "description", ""),
    accent_color: json_str(body, "accentColor", "#2A74E8"),
    welcome_message: json_str(body, "welcomeMessage", ""),
    milestones,
    requests,
  }
}

///|
fn parse_client_request_input(body : Map[String, Json]) -> ClientRequestInput {
  {
    title: json_str(body, "title", ""),
    description: json_str(body, "description", ""),
    kind: json_str(body, "kind", "file_upload"),
    required: json_bool(body, "required", true),
    due_date: json_str(body, "dueDate", ""),
    sort_order: json_int(body, "sortOrder", 0),
  }
}

///|
fn allowed_upload_exts() -> Array[String] {
  [
    "pdf", "png", "jpg", "jpeg", "webp", "gif", "svg", "zip", "doc", "docx",
    "xls", "xlsx", "ppt", "pptx", "md", "txt", "csv", "json",
  ]
}

///|
fn parse_milestone_input(body : Map[String, Json]) -> MilestoneInput {
  {
    title: json_str(body, "title", ""),
    description: json_str(body, "description", ""),
    due_date: json_str(body, "dueDate", ""),
    owner_id: json_int(body, "ownerId", 0),
    owner_name: json_str(body, "ownerName", ""),
    status: json_str(body, "status", "not_started"),
    sort_order: json_int(body, "sortOrder", 0),
  }
}

///|
fn extract_portal_passcode(
  headers : Map[@http.CaseInsensitiveString, String],
  query : Map[String, String],
  body : Map[String, Json]?,
) -> String {
  let h = header_val(headers, "x-portal-passcode").trim().to_owned()
  if h != "" {
    return h
  }
  match query.get("passcode") {
    Some(q) if q.trim().to_owned() != "" => return q.trim().to_owned()
    _ => ()
  }
  match body {
    Some(b) => json_str(b, "passcode", "")
    None => ""
  }
}

///|
fn check_portal_access(
  project : ProjectRecord,
  passcode : String,
) -> (String, Bool) {
  if !project.portal_enabled {
    return ("disabled", false)
  }
  if is_portal_expired(project.expires_at, @plugin_kit.now_ms()) {
    return ("expired", false)
  }
  if project.passcode_hash != "" {
    if !verify_passcode_hash(project.passcode_hash, passcode) {
      return ("locked", false)
    }
  }
  ("ok", true)
}

///|
/// Best-effort notification to project owner after client online acceptance.
/// Always degrades gracefully if service token or host bot API is unavailable.
async fn AppState::notify_owner_acceptance(
  self : AppState,
  project : ProjectRecord,
  ms : MilestoneRecord,
  action : String,
  signer_name : String,
) -> Unit {
  if project.owner_id <= 0 {
    return
  }
  match self.service_tokens {
    None => return
    Some(mgr) => {
      let client = mgr.get_client() catch { _ => return }
      let title = if action == "approve" {
        "客户已完成里程碑在线验收"
      } else {
        "客户对里程碑提出了修改意见"
      }
      let lines : Array[String] = [
        "项目：\{project.name}（\{project.client_name}）",
        "里程碑：\{ms.title}",
        "验收人：\{signer_name}",
      ]
      let q : Map[String, String] = Map([])
      q["projectId"] = project.id
      let _ = @plugin_kit.send_bot_card_link(
        client,
        project.owner_id,
        title,
        lines,
        self.config.app_id,
        "查看项目详情",
        query=q,
        bot_name="客户门户",
      ) catch {
        _ => Json::null()
      }
    }
  }
}

///|
/// Best-effort notification to project owner when client submits a requested file or confirmation.
async fn AppState::notify_owner_request_submitted(
  self : AppState,
  project : ProjectRecord,
  req_item : ClientRequestRecord,
  submitter : String,
) -> Unit {
  if project.owner_id <= 0 {
    return
  }
  match self.service_tokens {
    None => return
    Some(mgr) => {
      let client = mgr.get_client() catch { _ => return }
      let title = if req_item.file_name != "" {
        "客户已上传配合资料，请核验"
      } else {
        "客户已确认配合事项，请核验"
      }
      let lines : Array[String] = [
        "项目：\{project.name}（\{project.client_name}）",
        "待办项：\{req_item.title}",
        "提交人：\{submitter}",
      ]
      if req_item.file_name != "" {
        lines.push("附件：\{req_item.file_name}")
      }
      let q : Map[String, String] = Map([])
      q["projectId"] = project.id
      let _ = @plugin_kit.send_bot_card_link(
        client,
        project.owner_id,
        title,
        lines,
        self.config.app_id,
        "前往核验资料",
        query=q,
        bot_name="客户门户",
      ) catch {
        _ => Json::null()
      }
    }
  }
}

///|
async fn AppState::serve_client_request_download(
  self : AppState,
  req_rec : ClientRequestRecord,
  conn : @http.ServerConnection,
  is_head : Bool,
  as_inline : Bool,
) -> Unit raise {
  if req_rec.stored_name == "" ||
    !@plugin_kit.is_safe_relative_path(req_rec.stored_name) {
    raise @plugin_kit.NotFound("该资料项暂无已上传文件")
  }
  let full_path = "\{self.config.uploads_dir}/\{req_rec.stored_name}"
  let data = @fs.read_file(full_path).binary() catch {
    _ => raise @plugin_kit.NotFound("上传文件已移除或不存在")
  }
  let mime = if req_rec.mime_type != "" {
    req_rec.mime_type
  } else {
    @plugin_kit.mime_for_path(req_rec.file_name)
  }
  let disp = if as_inline && @plugin_kit.is_safe_inline_mime(mime) {
    "inline"
  } else {
    "attachment"
  }
  let fname = if req_rec.file_name != "" {
    req_rec.file_name
  } else {
    "attachment"
  }
  let extra : Map[@http.CaseInsensitiveString, String] = Map([])
  extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
    disp,
    fname,
  )
  extra[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
  extra[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
  @plugin_kit.send_bytes(
    conn,
    200,
    data,
    content_type=mime,
    extra_headers=extra,
    is_head~,
  )
}

///|
async fn AppState::serve_deliverable_download(
  self : AppState,
  del : DeliverableRecord,
  conn : @http.ServerConnection,
  is_head : Bool,
  as_inline : Bool,
) -> Unit raise {
  if del.kind == "link" {
    let headers : Map[@http.CaseInsensitiveString, String] = Map([])
    headers[@http.CaseInsensitiveString("Location")] = del.external_url
    headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
    @plugin_kit.send_text(conn, 302, "", extra_headers=headers, is_head~)
    return
  }
  if del.stored_name == "" || !@plugin_kit.is_safe_relative_path(del.stored_name) {
    raise @plugin_kit.NotFound("交付文件不存在")
  }
  let full_path = "\{self.config.uploads_dir}/\{del.stored_name}"
  let data = @fs.read_file(full_path).binary() catch {
    _ => raise @plugin_kit.NotFound("交付文件已移除或不存在")
  }
  let mime = if del.mime_type != "" {
    del.mime_type
  } else {
    @plugin_kit.mime_for_path(del.file_name)
  }
  let disp = if as_inline && @plugin_kit.is_safe_inline_mime(mime) {
    "inline"
  } else {
    "attachment"
  }
  let fname = if del.file_name != "" { del.file_name } else { "deliverable" }
  let extra : Map[@http.CaseInsensitiveString, String] = Map([])
  extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
    disp,
    fname,
  )
  extra[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
  extra[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
  @plugin_kit.send_bytes(
    conn,
    200,
    data,
    content_type=mime,
    extra_headers=extra,
    is_head~,
  )
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = normalize_route_path(raw_path)
  let segs = @plugin_kit.split_path_segments(path)
  let is_head = req.meth == @http.Head

  if req.meth == @http.Options {
    drain_body(body_reader)
    let headers : Map[@http.CaseInsensitiveString, String] = Map([])
    headers[@http.CaseInsensitiveString("Access-Control-Allow-Methods")] = "GET, POST, PUT, DELETE, OPTIONS"
    headers[@http.CaseInsensitiveString("Access-Control-Allow-Headers")] = "Authorization, Content-Type, X-Portal-Passcode"
    @plugin_kit.send_text(conn, 204, "", extra_headers=headers)
    return
  }

  try {
    // Non-API routes -> Static SPA files
    if segs.length() == 0 || segs[0] != "api" {
      drain_body(body_reader)
      @plugin_kit.serve_static_with_headers(
        self.config.static_dir,
        "/apps/client-hub",
        raw_path,
        is_head,
        req.headers,
        conn,
      )
      return
    }

    // =========================================================================
    // Public Health Check
    // =========================================================================
    if segs.length() == 2 && segs[1] == "health" && (req.meth == @http.Get || is_head) {
      drain_body(body_reader)
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      res["service"] = Json::string("client-hub")
      res["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // =========================================================================
    // Public Client Portal Endpoints (/api/public/portal/:token...)
    // =========================================================================
    if segs.length() >= 4 && segs[1] == "public" && segs[2] == "portal" {
      let token = segs[3]
      let project = match self.store.get_project_by_token(token) {
        Some(p) => p
        None => {
          drain_body(body_reader)
          send_err_code(conn, 404, "PORTAL_NOT_FOUND", "客户门户链接不存在或已重置")
          return
        }
      }

      // GET /api/public/portal/:token
      if segs.length() == 4 && req.meth == @http.Get {
        drain_body(body_reader)
        let passcode = extract_portal_passcode(req.headers, query, None)
        let (status, allowed) = check_portal_access(project, passcode)
        let res : Map[String, Json] = Map([])
        res["status"] = Json::string(status)
        res["project"] = project.to_public_json()
        res["hasPasscode"] = Json::boolean(project.passcode_hash != "")
        if allowed {
          let silent = match query.get("silent") {
            Some(v) => v == "1" || v == "true"
            None => false
          }
          if !silent {
            let visitor = match query.get("visitor") {
              Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
              _ => if project.contact_name != "" {
                project.contact_name
              } else {
                "客户访客"
              }
            }
            let vid = "vis-" + @plugin_kit.random_hex(8)
            self.store.record_portal_visit(
              vid,
              project.id,
              visitor,
              extract_visitor_ip(req.headers),
              header_val(req.headers, "user-agent"),
            ) catch {
              _ => ()
            }
          }
          let milestones = self.store.list_milestones(project.id)
          let deliverables = self.store.list_deliverables(project.id)
          let client_requests = self.store.list_client_requests(project.id)
          // STRICT VISIBILITY ISOLATION: only visibility='client' updates!
          let updates = self.store.list_updates(project.id, client_only=true)
          let comments = self.store.list_comments(project.id)
          res["milestones"] = Json::array(milestones.map(fn(m) { m.to_json() }))
          res["deliverables"] = Json::array(
            deliverables.map(fn(d) { d.to_json() }),
          )
          res["clientRequests"] = Json::array(
            client_requests.map(fn(r) { r.to_json() }),
          )
          res["updates"] = Json::array(updates.map(fn(u) { u.to_json() }))
          res["comments"] = Json::array(comments.map(fn(c) { c.to_json() }))
        }
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/public/portal/:token/verify
      if segs.length() == 5 && segs[4] == "verify" && req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let passcode = extract_portal_passcode(req.headers, query, Some(body))
        if !project.portal_enabled {
          send_err_code(conn, 403, "PORTAL_DISABLED", "该客户门户已停用")
          return
        }
        if is_portal_expired(project.expires_at, @plugin_kit.now_ms()) {
          send_err_code(conn, 403, "PORTAL_EXPIRED", "该客户门户已超过访问有效期")
          return
        }
        if !verify_passcode_hash(project.passcode_hash, passcode) {
          send_err_code(conn, 403, "INVALID_PASSCODE", "访问口令不正确，请重试")
          return
        }
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/public/portal/:token/milestones/:mid/accept
      if segs.length() == 7 &&
        segs[4] == "milestones" &&
        segs[6] == "accept" &&
        req.meth == @http.Post {
        let body = read_optional_json_object(body_reader, max_bytes=1 * 1024 * 1024)
        let passcode = extract_portal_passcode(req.headers, query, Some(body))
        let (status, allowed) = check_portal_access(project, passcode)
        if !allowed {
          send_err_code(
            conn,
            403,
            "PORTAL_" + status.to_upper(),
            "门户访问受限，请先完成验证",
          )
          return
        }
        let input : AcceptanceInput = {
          action: json_str(body, "action", "approve"),
          signer_name: json_str(body, "signerName", ""),
          note: json_str(body, "note", ""),
          signature_type: json_str(body, "signatureType", "typed"),
          signature_data: json_raw_str(body, "signatureData", ""),
        }
        let upd_id = "upd-" + @plugin_kit.random_hex(8)
        let updated_ms = self.store.submit_milestone_acceptance(
          project.id,
          segs[5],
          upd_id,
          input,
        )
        self.notify_owner_acceptance(
          project,
          updated_ms,
          input.action,
          input.signer_name,
        )
        let res : Map[String, Json] = Map([])
        res["milestone"] = updated_ms.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // GET /api/public/portal/:token/deliverables/:did/download
      if segs.length() == 7 &&
        segs[4] == "deliverables" &&
        segs[6] == "download" &&
        (req.meth == @http.Get || is_head) {
        drain_body(body_reader)
        let passcode = extract_portal_passcode(req.headers, query, None)
        let (status, allowed) = check_portal_access(project, passcode)
        if !allowed {
          send_err_code(
            conn,
            403,
            "PORTAL_" + status.to_upper(),
            "门户访问受限，无法下载交付文件",
          )
          return
        }
        let del = match self.store.get_deliverable(project.id, segs[5]) {
          Some(d) => d
          None => raise @plugin_kit.NotFound("交付文件不存在")
        }
        let visitor = match query.get("visitor") {
          Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
          _ => if project.contact_name != "" {
            project.contact_name
          } else {
            "客户访客"
          }
        }
        if !is_head {
          let log_id = "dl-" + @plugin_kit.random_hex(8)
          self.store.record_download(
            log_id,
            del,
            "client",
            visitor,
            extract_visitor_ip(req.headers),
            header_val(req.headers, "user-agent"),
          )
        }
        let mode = match query.get("mode") {
          Some(m) => m
          None => ""
        }
        if mode == "meta" {
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          res["externalUrl"] = Json::string(del.external_url)
          res["downloadCount"] = Json::number(
            (del.download_count + 1).to_double(),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        let as_inline = match query.get("inline") {
          Some(v) => v == "1" || v == "true"
          None => false
        }
        self.serve_deliverable_download(del, conn, is_head, as_inline)
        return
      }

      // POST /api/public/portal/:token/requests/:rid/submit
      if segs.length() == 7 &&
        segs[4] == "requests" &&
        segs[6] == "submit" &&
        req.meth == @http.Post {
        let req_id = segs[5]
        let ct = header_val(req.headers, "content-type")
        let default_submitter = if project.contact_name != "" {
          project.contact_name
        } else {
          "客户代表"
        }

        if ct.to_lower().contains("multipart/form-data") {
          let raw = @plugin_kit.read_body_bytes(body_reader, 25 * 1024 * 1024)
          let parts = @plugin_kit.parse_multipart(ct, raw)
          let fields : Map[String, String] = Map([])
          let mut file_part : @plugin_kit.MultipartPart? = None
          for p in parts {
            if p.filename is Some(_) {
              file_part = Some(p)
            } else {
              let v = @utf8.decode(p.data) catch { _ => "" }
              fields[p.name] = v.trim().to_owned()
            }
          }
          let passcode = match fields.get("passcode") {
            Some(v) if v != "" => v
            _ => extract_portal_passcode(req.headers, query, None)
          }
          let (status, allowed) = check_portal_access(project, passcode)
          if !allowed {
            send_err_code(
              conn,
              403,
              "PORTAL_" + status.to_upper(),
              "门户访问受限，无法提交资料",
            )
            return
          }
          let existing = match self.store.get_client_request(project.id, req_id) {
            Some(r) => r
            None => raise @plugin_kit.NotFound("未找到对应的客户待办资料项")
          }
          let submitter = match fields.get("submittedBy") {
            Some(v) if v != "" => v
            _ => default_submitter
          }
          let note = match fields.get("note") {
            Some(v) => v
            None => ""
          }
          let mut file_name = ""
          let mut stored_name = ""
          let mut mime_type = ""
          let mut file_size : Int32 = 0
          match file_part {
            Some(fp) => {
              let orig_name = match fp.filename {
                Some(f) if f != "" => f
                _ => "upload.bin"
              }
              let validated = match
                @plugin_kit.validate_upload(
                  orig_name,
                  fp.content_type,
                  fp.data,
                  allowed_exts=allowed_upload_exts(),
                  max_bytes=20 * 1024 * 1024,
                ) {
                Ok(v) => v
                Err(e) => raise e
              }
              let sn = "req-" + @plugin_kit.random_hex(12) + "." + validated.ext
              @fs.mkdir(
                self.config.uploads_dir,
                permission=0o755,
                recursive=true,
                allow_exist=true,
              ) catch {
                _ => ()
              }
              @fs.write_file("\{self.config.uploads_dir}/\{sn}", fp.data) catch {
                e =>
                  raise @plugin_kit.Internal(
                    "保存客户上传文件失败: \{@debug.to_string(e)}",
                  )
              }
              file_name = validated.filename
              stored_name = sn
              mime_type = validated.content_type
              file_size = validated.size
            }
            None =>
              if existing.kind == "file_upload" {
                raise @plugin_kit.BadRequest(
                  "MISSING_FILE",
                  "请拖入或选择要上传的资料文件",
                )
              }
          }
          let upd_id = "upd-" + @plugin_kit.random_hex(8)
          let (updated, old_stored) = self.store.submit_client_request(
            project.id,
            req_id,
            upd_id,
            submitter,
            note,
            file_name,
            stored_name,
            mime_type,
            file_size,
          )
          if old_stored != "" &&
            old_stored != stored_name &&
            !old_stored.has_prefix("seed-") {
            @fs.remove("\{self.config.uploads_dir}/\{old_stored}") catch {
              _ => ()
            }
          }
          self.notify_owner_request_submitted(project, updated, submitter)
          let res : Map[String, Json] = Map([])
          res["clientRequest"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }

        // JSON mode: confirm_only OR base64 file upload
        let body = read_optional_json_object(body_reader, max_bytes=20 * 1024 * 1024)
        let passcode = extract_portal_passcode(req.headers, query, Some(body))
        let (status, allowed) = check_portal_access(project, passcode)
        if !allowed {
          send_err_code(
            conn,
            403,
            "PORTAL_" + status.to_upper(),
            "门户访问受限，无法提交资料",
          )
          return
        }
        let existing = match self.store.get_client_request(project.id, req_id) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("未找到对应的客户待办资料项")
        }
        let submitter = json_str(body, "submittedBy", default_submitter)
        let note = json_str(body, "note", "")
        let b64 = json_raw_str(body, "dataBase64", "")
        let mut file_name = ""
        let mut stored_name = ""
        let mut mime_type = ""
        let mut file_size : Int32 = 0

        if b64 != "" {
          let fname = json_str(body, "fileName", "material.txt")
          let mime = json_str(body, "mimeType", "application/octet-stream")
          let decoded = match @plugin_kit.base64_decode(b64) {
            Some(b) => b
            None => raise @plugin_kit.BadRequest("INVALID_BASE64", "文件编码无效")
          }
          let validated = match
            @plugin_kit.validate_upload(
              fname,
              mime,
              decoded,
              allowed_exts=allowed_upload_exts(),
              max_bytes=20 * 1024 * 1024,
            ) {
            Ok(v) => v
            Err(e) => raise e
          }
          let sn = "req-" + @plugin_kit.random_hex(12) + "." + validated.ext
          @fs.mkdir(
            self.config.uploads_dir,
            permission=0o755,
            recursive=true,
            allow_exist=true,
          ) catch {
            _ => ()
          }
          @fs.write_file("\{self.config.uploads_dir}/\{sn}", decoded) catch {
            e =>
              raise @plugin_kit.Internal(
                "保存客户上传文件失败: \{@debug.to_string(e)}",
              )
          }
          file_name = validated.filename
          stored_name = sn
          mime_type = validated.content_type
          file_size = validated.size
        } else if existing.kind == "file_upload" {
          raise @plugin_kit.BadRequest(
            "MISSING_FILE",
            "该待办项要求上传资料文件",
          )
        }

        let upd_id = "upd-" + @plugin_kit.random_hex(8)
        let (updated, old_stored) = self.store.submit_client_request(
          project.id,
          req_id,
          upd_id,
          submitter,
          note,
          file_name,
          stored_name,
          mime_type,
          file_size,
        )
        if old_stored != "" &&
          old_stored != stored_name &&
          !old_stored.has_prefix("seed-") {
          @fs.remove("\{self.config.uploads_dir}/\{old_stored}") catch {
            _ => ()
          }
        }
        self.notify_owner_request_submitted(project, updated, submitter)
        let res : Map[String, Json] = Map([])
        res["clientRequest"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // GET /api/public/portal/:token/requests/:rid/download
      if segs.length() == 7 &&
        segs[4] == "requests" &&
        segs[6] == "download" &&
        (req.meth == @http.Get || is_head) {
        drain_body(body_reader)
        let passcode = extract_portal_passcode(req.headers, query, None)
        let (status, allowed) = check_portal_access(project, passcode)
        if !allowed {
          send_err_code(
            conn,
            403,
            "PORTAL_" + status.to_upper(),
            "门户访问受限，无法下载资料文件",
          )
          return
        }
        let req_rec = match self.store.get_client_request(project.id, segs[5]) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("资料待办项不存在")
        }
        let as_inline = match query.get("inline") {
          Some(v) => v == "1" || v == "true"
          None => false
        }
        self.serve_client_request_download(req_rec, conn, is_head, as_inline)
        return
      }

      // POST /api/public/portal/:token/comments
      if segs.length() == 5 && segs[4] == "comments" && req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let passcode = extract_portal_passcode(req.headers, query, Some(body))
        let (status, allowed) = check_portal_access(project, passcode)
        if !allowed {
          send_err_code(
            conn,
            403,
            "PORTAL_" + status.to_upper(),
            "门户访问受限，无法发表留言",
          )
          return
        }
        let cid = "cmt-" + @plugin_kit.random_hex(8)
        let author_name = json_str(
          body,
          "authorName",
          if project.contact_name != "" {
            project.contact_name
          } else {
            "客户代表"
          },
        )
        let content = json_str(body, "content", "")
        let ms_id = json_str(body, "milestoneId", "")
        let created = self.store.create_comment(
          cid,
          project.id,
          ms_id,
          "client",
          0,
          author_name,
          content,
        )
        let res : Map[String, Json] = Map([])
        res["comment"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      drain_body(body_reader)
      send_err_code(conn, 404, "NOT_FOUND", "门户接口不存在")
      return
    }

    // =========================================================================
    // Internal Authenticated Endpoints (Bearer App Token Required)
    // =========================================================================
    let user = self.authenticate(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/unified-search?term=&limit=&cursor= (Federated Search §1.5)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) => v.trim().to_owned()
        None => query.get("q").unwrap_or("").trim().to_owned()
      }
      let limit_raw = match query.get("limit") {
        Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 10 }
        None => 10
      }
      let limit = if limit_raw < 1 {
        1
      } else if limit_raw > 50 {
        50
      } else {
        limit_raw
      }
      let offset_raw = match query.get("cursor") {
        Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
        None => 0
      }
      let offset = if offset_raw < 0 { 0 } else { offset_raw }
      let is_en = header_val(req.headers, "accept-language")
        .to_lower()
        .has_prefix("en")

      let (entries, has_more) = if raw_term == "" {
        ([], false)
      } else {
        self.store.unified_search(raw_term, is_en, limit, offset)
      }
      let res : Map[String, Json] = Map([])
      res["entries"] = Json::array(entries)
      res["isPaginated"] = Json::boolean(has_more)
      res["cursor"] = if has_more {
        Json::string((offset + limit).to_string())
      } else {
        Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // =========================================================================
    // Project Template Library (/api/templates...)
    // =========================================================================
    if segs.length() == 2 && segs[1] == "templates" && req.meth == @http.Get {
      drain_body(body_reader)
      let templates = self.store.list_templates()
      let res : Map[String, Json] = Map([])
      res["templates"] = Json::array(templates.map(fn(t) { t.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    if segs.length() == 2 && segs[1] == "templates" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let input = parse_template_input(body)
      let tid = "tpl-" + @plugin_kit.random_hex(8)
      let created = self.store.create_template(tid, input, user)
      let res : Map[String, Json] = Map([])
      res["template"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    if segs.length() == 3 && segs[1] == "templates" && req.meth == @http.Put {
      let body = read_optional_json_object(body_reader)
      let input = parse_template_input(body)
      let updated = self.store.update_template(segs[2], input)
      let res : Map[String, Json] = Map([])
      res["template"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    if segs.length() == 3 && segs[1] == "templates" && req.meth == @http.Delete {
      drain_body(body_reader)
      self.store.delete_template(segs[2])
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/projects
    if segs.length() == 2 && segs[1] == "projects" && req.meth == @http.Get {
      drain_body(body_reader)
      let search = match query.get("search") {
        Some(v) => v
        None => ""
      }
      let status = match query.get("status") {
        Some(v) => v
        None => "all"
      }
      let projects = self.store.list_projects(search~, status~)
      let kpi = self.store.get_kpi_summary()
      let res : Map[String, Json] = Map([])
      res["projects"] = Json::array(projects.map(fn(p) { p.to_json() }))
      res["kpi"] = kpi.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/projects
    if segs.length() == 2 && segs[1] == "projects" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let input = parse_project_input(body)
      let id = "prj-" + @plugin_kit.random_hex(8)
      let share_token = self.generate_unique_token()
      let pass_hash = if input.passcode != "" {
        hash_passcode(input.passcode)
      } else {
        ""
      }
      let created = self.store.create_project(
        id,
        share_token,
        pass_hash,
        input,
        user,
      )
      if input.template_id != "" {
        let prefix = @plugin_kit.random_hex(5)
        self.store.apply_template_to_project(
          created,
          input.template_id,
          user,
          prefix,
        )
      }
      let final_project = match self.store.get_project_by_id(id) {
        Some(p) => p
        None => created
      }
      let res : Map[String, Json] = Map([])
      res["project"] = final_project.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // /api/projects/:id...
    if segs.length() >= 3 && segs[1] == "projects" {
      let project_id = segs[2]

      // GET /api/projects/:id
      if segs.length() == 3 && req.meth == @http.Get {
        drain_body(body_reader)
        let project = match self.store.get_project_by_id(project_id) {
          Some(p) => p
          None => raise @plugin_kit.NotFound("未找到对应的客户项目")
        }
        let should_mark_read = match query.get("markRead") {
          Some(v) => v == "1" || v == "true"
          None => false
        }
        if should_mark_read {
          self.store.mark_comments_read(project_id)
        }
        let fresh_project = match self.store.get_project_by_id(project_id) {
          Some(p) => p
          None => project
        }
        let milestones = self.store.list_milestones(project_id)
        let deliverables = self.store.list_deliverables(project_id)
        let download_logs = self.store.list_download_logs(project_id)
        let client_requests = self.store.list_client_requests(project_id)
        let portal_visits = self.store.list_portal_visits(project_id)
        let updates = self.store.list_updates(project_id, client_only=false)
        let comments = self.store.list_comments(project_id)
        let res : Map[String, Json] = Map([])
        res["project"] = fresh_project.to_json()
        res["milestones"] = Json::array(milestones.map(fn(m) { m.to_json() }))
        res["deliverables"] = Json::array(
          deliverables.map(fn(d) { d.to_json() }),
        )
        res["downloadLogs"] = Json::array(
          download_logs.map(fn(l) { l.to_json() }),
        )
        res["clientRequests"] = Json::array(
          client_requests.map(fn(r) { r.to_json() }),
        )
        res["portalVisits"] = Json::array(
          portal_visits.map(fn(v) { v.to_json() }),
        )
        res["updates"] = Json::array(updates.map(fn(u) { u.to_json() }))
        res["comments"] = Json::array(comments.map(fn(c) { c.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // PUT /api/projects/:id
      if segs.length() == 3 && req.meth == @http.Put {
        let body = read_optional_json_object(body_reader)
        let input = parse_project_input(body)
        let new_hash = if input.passcode != "" && !input.clear_passcode {
          Some(hash_passcode(input.passcode))
        } else {
          None
        }
        let updated = self.store.update_project(project_id, input, new_hash)
        let res : Map[String, Json] = Map([])
        res["project"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // DELETE /api/projects/:id
      if segs.length() == 3 && req.meth == @http.Delete {
        drain_body(body_reader)
        if self.store.get_project_by_id(project_id) is None {
          raise @plugin_kit.NotFound("未找到对应的客户项目")
        }
        let stored_files = self.store.delete_project(project_id)
        for fname in stored_files {
          @fs.remove("\{self.config.uploads_dir}/\{fname}") catch { _ => () }
        }
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/projects/:id/save-as-template
      if segs.length() == 4 &&
        segs[3] == "save-as-template" &&
        req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let tid = "tpl-" + @plugin_kit.random_hex(8)
        let created = self.store.save_project_as_template(
          tid,
          project_id,
          json_str(body, "name", ""),
          json_str(body, "description", ""),
          json_str(body, "category", "custom"),
          user,
        )
        let res : Map[String, Json] = Map([])
        res["template"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      // GET /api/projects/:id/visits
      if segs.length() == 4 && segs[3] == "visits" && req.meth == @http.Get {
        drain_body(body_reader)
        let visits = self.store.list_portal_visits(project_id)
        let res : Map[String, Json] = Map([])
        res["portalVisits"] = Json::array(visits.map(fn(v) { v.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/projects/:id/requests
      if segs.length() == 4 && segs[3] == "requests" && req.meth == @http.Post {
        if self.store.get_project_by_id(project_id) is None {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("未找到对应的客户项目")
        }
        let body = read_optional_json_object(body_reader)
        let input = parse_client_request_input(body)
        let rid = "req-" + @plugin_kit.random_hex(8)
        let created = self.store.create_client_request(rid, project_id, input)
        let res : Map[String, Json] = Map([])
        res["clientRequest"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      // PUT /api/projects/:id/requests/:rid
      if segs.length() == 5 && segs[3] == "requests" && req.meth == @http.Put {
        let body = read_optional_json_object(body_reader)
        let input = parse_client_request_input(body)
        let updated = self.store.update_client_request(project_id, segs[4], input)
        let res : Map[String, Json] = Map([])
        res["clientRequest"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // DELETE /api/projects/:id/requests/:rid
      if segs.length() == 5 &&
        segs[3] == "requests" &&
        req.meth == @http.Delete {
        drain_body(body_reader)
        let stored = self.store.delete_client_request(project_id, segs[4])
        if stored != "" && !stored.has_prefix("seed-") {
          @fs.remove("\{self.config.uploads_dir}/\{stored}") catch { _ => () }
        }
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/projects/:id/requests/:rid/review
      if segs.length() == 6 &&
        segs[3] == "requests" &&
        segs[5] == "review" &&
        req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let upd_id = "upd-" + @plugin_kit.random_hex(8)
        let updated = self.store.review_client_request(
          project_id,
          segs[4],
          upd_id,
          json_str(body, "action", ""),
          json_str(body, "reviewNote", ""),
          user,
        )
        let res : Map[String, Json] = Map([])
        res["clientRequest"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // GET /api/projects/:id/requests/:rid/download
      if segs.length() == 6 &&
        segs[3] == "requests" &&
        segs[5] == "download" &&
        (req.meth == @http.Get || is_head) {
        drain_body(body_reader)
        let req_rec = match self.store.get_client_request(project_id, segs[4]) {
          Some(r) => r
          None => raise @plugin_kit.NotFound("未找到对应的客户待办资料项")
        }
        let as_inline = match query.get("inline") {
          Some(v) => v == "1" || v == "true"
          None => false
        }
        self.serve_client_request_download(req_rec, conn, is_head, as_inline)
        return
      }

      // POST /api/projects/:id/reset-token
      if segs.length() == 4 &&
        segs[3] == "reset-token" &&
        req.meth == @http.Post {
        drain_body(body_reader)
        if self.store.get_project_by_id(project_id) is None {
          raise @plugin_kit.NotFound("未找到对应的客户项目")
        }
        let new_tok = self.generate_unique_token()
        let updated = self.store.reset_project_token(project_id, new_tok)
        let res : Map[String, Json] = Map([])
        res["project"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/projects/:id/milestones
      if segs.length() == 4 &&
        segs[3] == "milestones" &&
        req.meth == @http.Post {
        if self.store.get_project_by_id(project_id) is None {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("未找到对应的客户项目")
        }
        let body = read_optional_json_object(body_reader)
        let input = parse_milestone_input(body)
        let mid = "ms-" + @plugin_kit.random_hex(8)
        let created = self.store.create_milestone(mid, project_id, input, user)
        let res : Map[String, Json] = Map([])
        res["milestone"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      // PUT /api/projects/:id/milestones/:mid
      if segs.length() == 5 &&
        segs[3] == "milestones" &&
        req.meth == @http.Put {
        let body = read_optional_json_object(body_reader)
        let input = parse_milestone_input(body)
        let updated = self.store.update_milestone(project_id, segs[4], input)
        let res : Map[String, Json] = Map([])
        res["milestone"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // DELETE /api/projects/:id/milestones/:mid
      if segs.length() == 5 &&
        segs[3] == "milestones" &&
        req.meth == @http.Delete {
        drain_body(body_reader)
        self.store.delete_milestone(project_id, segs[4])
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/projects/:id/deliverables (multipart upload OR JSON file/link)
      if segs.length() == 4 &&
        segs[3] == "deliverables" &&
        req.meth == @http.Post {
        if self.store.get_project_by_id(project_id) is None {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("未找到对应的客户项目")
        }
        let ct = header_val(req.headers, "content-type")
        let allowed_exts = [
          "pdf", "png", "jpg", "jpeg", "webp", "gif", "svg", "zip", "doc",
          "docx", "xls", "xlsx", "ppt", "pptx", "md", "txt", "csv", "json",
        ]
        let now = @plugin_kit.now_iso()
        let did = "del-" + @plugin_kit.random_hex(8)

        if ct.to_lower().contains("multipart/form-data") {
          let raw = @plugin_kit.read_body_bytes(body_reader, 25 * 1024 * 1024)
          let parts = @plugin_kit.parse_multipart(ct, raw)
          let fields : Map[String, String] = Map([])
          let mut file_part : @plugin_kit.MultipartPart? = None
          for p in parts {
            if p.filename is Some(_) {
              file_part = Some(p)
            } else {
              let v = @utf8.decode(p.data) catch { _ => "" }
              fields[p.name] = v.trim().to_owned()
            }
          }
          let fp = match file_part {
            Some(p) => p
            None =>
              raise @plugin_kit.BadRequest("MISSING_FILE", "请选择要上传的交付文件")
          }
          let orig_name = match fp.filename {
            Some(f) if f != "" => f
            _ => "deliverable.bin"
          }
          let validated = match
            @plugin_kit.validate_upload(
              orig_name,
              fp.content_type,
              fp.data,
              allowed_exts=allowed_exts,
              max_bytes=20 * 1024 * 1024,
            ) {
            Ok(v) => v
            Err(e) => raise e
          }
          let stored_name = "del-" +
            @plugin_kit.random_hex(12) +
            "." +
            validated.ext
          @fs.mkdir(
            self.config.uploads_dir,
            permission=0o755,
            recursive=true,
            allow_exist=true,
          ) catch {
            _ => ()
          }
          @fs.write_file("\{self.config.uploads_dir}/\{stored_name}", fp.data) catch {
            e =>
              raise @plugin_kit.Internal(
                "保存交付文件失败: \{@debug.to_string(e)}",
              )
          }
          let title = match fields.get("title") {
            Some(t) if t != "" => t
            _ => validated.filename
          }
          let package_name = match fields.get("packageName") {
            Some(v) if v != "" => v
            _ => "默认交付包"
          }
          let version = match fields.get("version") {
            Some(v) if v != "" => v
            _ => "v1.0"
          }
          let description = match fields.get("description") {
            Some(v) => v
            None => ""
          }
          let milestone_id = match fields.get("milestoneId") {
            Some(v) => v
            None => ""
          }
          let created = self.store.create_deliverable({
            id: did,
            project_id,
            milestone_id,
            package_name,
            title,
            version,
            description,
            kind: "file",
            file_name: validated.filename,
            stored_name,
            mime_type: validated.content_type,
            file_size: validated.size,
            external_url: "",
            download_count: 0,
            uploaded_by: user.userid,
            uploaded_by_name: user.nickname,
            created_at: now,
          })
          let res : Map[String, Json] = Map([])
          res["deliverable"] = created.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }

        // JSON mode: either external link OR base64 file
        let body = read_optional_json_object(body_reader, max_bytes=20 * 1024 * 1024)
        let kind = json_str(body, "kind", "link")
        let title = json_str(body, "title", "")
        let package_name = json_str(body, "packageName", "默认交付包")
        let version = json_str(body, "version", "v1.0")
        let description = json_str(body, "description", "")
        let milestone_id = json_str(body, "milestoneId", "")

        if kind == "link" {
          let ext_url = validate_external_url(json_str(body, "externalUrl", ""))
          let final_title = if title != "" { title } else { ext_url }
          let created = self.store.create_deliverable({
            id: did,
            project_id,
            milestone_id,
            package_name,
            title: final_title,
            version,
            description,
            kind: "link",
            file_name: "",
            stored_name: "",
            mime_type: "",
            file_size: 0,
            external_url: ext_url,
            download_count: 0,
            uploaded_by: user.userid,
            uploaded_by_name: user.nickname,
            created_at: now,
          })
          let res : Map[String, Json] = Map([])
          res["deliverable"] = created.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }

        let fname = json_str(body, "fileName", "deliverable.txt")
        let mime = json_str(body, "mimeType", "application/octet-stream")
        let b64 = json_raw_str(body, "dataBase64", "")
        if b64 == "" {
          raise @plugin_kit.BadRequest("MISSING_FILE", "交付文件内容不能为空")
        }
        let decoded = match @plugin_kit.base64_decode(b64) {
          Some(b) => b
          None => raise @plugin_kit.BadRequest("INVALID_BASE64", "文件编码无效")
        }
        let validated = match
          @plugin_kit.validate_upload(
            fname,
            mime,
            decoded,
            allowed_exts=allowed_exts,
            max_bytes=20 * 1024 * 1024,
          ) {
          Ok(v) => v
          Err(e) => raise e
        }
        let stored_name = "del-" +
          @plugin_kit.random_hex(12) +
          "." +
          validated.ext
        @fs.mkdir(
          self.config.uploads_dir,
          permission=0o755,
          recursive=true,
          allow_exist=true,
        ) catch {
          _ => ()
        }
        @fs.write_file("\{self.config.uploads_dir}/\{stored_name}", decoded) catch {
          e =>
            raise @plugin_kit.Internal("保存交付文件失败: \{@debug.to_string(e)}")
        }
        let created = self.store.create_deliverable({
          id: did,
          project_id,
          milestone_id,
          package_name,
          title: if title != "" { title } else { validated.filename },
          version,
          description,
          kind: "file",
          file_name: validated.filename,
          stored_name,
          mime_type: validated.content_type,
          file_size: validated.size,
          external_url: "",
          download_count: 0,
          uploaded_by: user.userid,
          uploaded_by_name: user.nickname,
          created_at: now,
        })
        let res : Map[String, Json] = Map([])
        res["deliverable"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      // DELETE /api/projects/:id/deliverables/:did
      if segs.length() == 5 &&
        segs[3] == "deliverables" &&
        req.meth == @http.Delete {
        drain_body(body_reader)
        let stored = self.store.delete_deliverable(project_id, segs[4])
        if stored != "" && !stored.has_prefix("seed-") {
          @fs.remove("\{self.config.uploads_dir}/\{stored}") catch { _ => () }
        }
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // GET /api/projects/:id/deliverables/:did/download
      if segs.length() == 6 &&
        segs[3] == "deliverables" &&
        segs[5] == "download" &&
        (req.meth == @http.Get || is_head) {
        drain_body(body_reader)
        let del = match self.store.get_deliverable(project_id, segs[4]) {
          Some(d) => d
          None => raise @plugin_kit.NotFound("交付文件不存在")
        }
        if !is_head {
          let log_id = "dl-" + @plugin_kit.random_hex(8)
          self.store.record_download(
            log_id,
            del,
            "team",
            user.nickname,
            extract_visitor_ip(req.headers),
            header_val(req.headers, "user-agent"),
          )
        }
        let as_inline = match query.get("inline") {
          Some(v) => v == "1" || v == "true"
          None => false
        }
        self.serve_deliverable_download(del, conn, is_head, as_inline)
        return
      }

      // GET /api/projects/:id/downloads
      if segs.length() == 4 && segs[3] == "downloads" && req.meth == @http.Get {
        drain_body(body_reader)
        let logs = self.store.list_download_logs(project_id)
        let res : Map[String, Json] = Map([])
        res["downloadLogs"] = Json::array(logs.map(fn(l) { l.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/projects/:id/updates
      if segs.length() == 4 && segs[3] == "updates" && req.meth == @http.Post {
        if self.store.get_project_by_id(project_id) is None {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("未找到对应的客户项目")
        }
        let body = read_optional_json_object(body_reader)
        let uid = "upd-" + @plugin_kit.random_hex(8)
        let created = self.store.create_update(
          uid,
          project_id,
          json_str(body, "title", ""),
          json_str(body, "content", ""),
          json_str(body, "visibility", "client"),
          json_str(body, "kind", "progress"),
          user,
        )
        let res : Map[String, Json] = Map([])
        res["update"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      // DELETE /api/projects/:id/updates/:uid
      if segs.length() == 5 &&
        segs[3] == "updates" &&
        req.meth == @http.Delete {
        drain_body(body_reader)
        self.store.delete_update(project_id, segs[4])
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/projects/:id/comments
      if segs.length() == 4 && segs[3] == "comments" && req.meth == @http.Post {
        if self.store.get_project_by_id(project_id) is None {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("未找到对应的客户项目")
        }
        let body = read_optional_json_object(body_reader)
        let cid = "cmt-" + @plugin_kit.random_hex(8)
        let created = self.store.create_comment(
          cid,
          project_id,
          json_str(body, "milestoneId", ""),
          "team",
          user.userid,
          user.nickname,
          json_str(body, "content", ""),
        )
        let res : Map[String, Json] = Map([])
        res["comment"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      // DELETE /api/projects/:id/comments/:cid
      if segs.length() == 5 &&
        segs[3] == "comments" &&
        req.meth == @http.Delete {
        drain_body(body_reader)
        self.store.delete_comment(project_id, segs[4])
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "接口不存在")
  } catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    e => println("[client-hub] server stopped: \{e}")
  }
}
