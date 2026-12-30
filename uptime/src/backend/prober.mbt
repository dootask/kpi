///|
/// Native prober (HTTP/HTTPS + OpenSSL TLS cert inspection, TCP, DNS, Heartbeat) and SSRF guards.

///|
const MAX_REDIRECTS : Int32 = 3

///|
#borrow(host)
extern "c" fn native_start_probe_tcp_ffi(
  host : Bytes,
  port : Int32,
  timeout_ms : Int32,
  allow_private : Int32,
) -> Int64 = "uptime_native_start_probe_tcp"

///|
#borrow(host, path, meth, extra_headers)
extern "c" fn native_start_probe_http_ffi(
  is_https : Int32,
  host : Bytes,
  port : Int32,
  path : Bytes,
  meth : Bytes,
  extra_headers : Bytes,
  timeout_ms : Int32,
  allow_private : Int32,
  need_body : Int32,
  verify_tls : Int32,
) -> Int64 = "uptime_native_start_probe_http"

///|
#borrow(host, rtype)
extern "c" fn native_start_probe_dns_ffi(
  host : Bytes,
  rtype : Bytes,
  timeout_ms : Int32,
) -> Int64 = "uptime_native_start_probe_dns"

///|
extern "c" fn native_probe_is_done_ffi(handle : Int64) -> Int32 = "uptime_native_probe_is_done"

///|
extern "c" fn native_probe_take_result_ffi(handle : Int64) -> Bytes = "uptime_native_probe_take_result"

///|
async fn await_probe_job(handle : Int64) -> Bytes {
  while native_probe_is_done_ffi(handle) == 0 {
    @async.sleep(10)
  }
  native_probe_take_result_ffi(handle)
}

///|
#borrow(pem)
extern "c" fn native_parse_x509_pem_ffi(
  pem : Bytes,
  now_epoch_sec : Int64,
) -> Bytes = "uptime_native_parse_x509_pem"

///|
#borrow(cn, org)
extern "c" fn native_generate_test_cert_pem_ffi(
  cn : Bytes,
  org : Bytes,
  valid_days : Int32,
) -> Bytes = "uptime_native_generate_test_cert_pem"

///|
fn c_str(s : String) -> Bytes {
  let encoded = @utf8.encode(s)
  let out : Array[Byte] = Array::make(encoded.length() + 1, b'\x00')
  for i in 0..<encoded.length() {
    out[i] = encoded[i]
  }
  Bytes::from_array(out)
}

///|
fn bytes_to_json_obj(b : Bytes) -> Map[String, Json]? {
  let raw = @utf8.decode(b) catch { _ => return None }
  let parsed = @json.parse(raw) catch { _ => return None }
  match parsed {
    Object(m) => Some(m)
    _ => None
  }
}

///|
pub(all) struct ParsedX509Info {
  ok : Bool
  ssl_days_remaining : Int32?
  ssl_expires_at : String?
  ssl_issuer : String?
  ssl_subject : String?
  error : String
}

///|
/// Parse an X.509 PEM certificate using OpenSSL and compute exact remaining days relative to `now_epoch_sec`.
pub fn parse_x509_pem_cert(
  pem : String,
  now_epoch_sec~ : Int64 = @plugin_kit.now_sec(),
) -> ParsedX509Info {
  let raw = native_parse_x509_pem_ffi(c_str(pem), now_epoch_sec)
  match bytes_to_json_obj(raw) {
    None =>
      {
        ok: false,
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
        ssl_subject: None,
        error: "Failed to parse native X.509 response",
      }
    Some(m) =>
      {
        ok: json_bool(m, "ok", false),
        ssl_days_remaining: json_opt_int(m, "sslDaysRemaining"),
        ssl_expires_at: json_opt_str(m, "sslExpiresAt"),
        ssl_issuer: json_opt_str(m, "sslIssuer"),
        ssl_subject: json_opt_str(m, "sslSubject"),
        error: json_str(m, "error", ""),
      }
  }
}

///|
/// Generate a real OpenSSL self-signed X.509 PEM certificate (for offline unit tests).
pub fn generate_test_x509_pem(
  cn : String,
  org : String,
  valid_days : Int32,
) -> String {
  let raw = native_generate_test_cert_pem_ffi(c_str(cn), c_str(org), valid_days)
  @utf8.decode(raw) catch { _ => "" }
}

///|
/// Parsed HTTP/HTTPS URL components.
pub(all) struct ParsedHttpUrl {
  is_https : Bool
  host : String
  port : Int32
  path_and_query : String
}

///|
pub fn parse_http_url(raw_url : String) -> Result[ParsedHttpUrl, String] {
  let trimmed = raw_url.trim().to_owned()
  let lower = trimmed.to_lower()
  let (is_https, rest) = if lower.has_prefix("https://") {
    (true, trimmed[8:].to_owned())
  } else if lower.has_prefix("http://") {
    (false, trimmed[7:].to_owned())
  } else {
    return Err("HTTP 监控仅支持 http:// 或 https:// 协议")
  }

  let mut auth_end = rest.length()
  for i in 0..<rest.length() {
    let ch = rest[i]
    if ch == '/' || ch == '?' || ch == '#' {
      auth_end = i
      break
    }
  }
  let mut authority = rest[:auth_end].to_owned()
  if authority == "" {
    return Err("请输入合法的 HTTP/HTTPS URL")
  }

  // Strip fragment if present
  let tail_raw = rest[auth_end:].to_owned()
  let tail_no_frag = match tail_raw.find("#") {
    Some(idx) => tail_raw[:idx].to_owned()
    None => tail_raw
  }
  let path_and_query = if tail_no_frag == "" {
    "/"
  } else if tail_no_frag.has_prefix("?") {
    "/" + tail_no_frag
  } else {
    tail_no_frag
  }

  // Strip optional userinfo (user:pass@host)
  let mut last_at = -1
  for i in 0..<authority.length() {
    if authority[i] == '@' {
      last_at = i
    }
  }
  if last_at >= 0 {
    authority = authority[last_at + 1:].to_owned()
  }
  if authority == "" {
    return Err("请输入合法的 HTTP/HTTPS URL")
  }

  let default_port : Int32 = if is_https { 443 } else { 80 }
  let (host, port) = if authority[0] == '[' {
    match authority.find("]") {
      None => return Err("无效的 IPv6 地址格式")
      Some(close_idx) => {
        let h = authority[1:close_idx].to_owned()
        let after = authority[close_idx + 1:].to_owned()
        if after == "" {
          (h, default_port)
        } else if after.has_prefix(":") {
          match parse_i32_opt(after[1:].to_owned()) {
            Some(p) if p >= 1 && p <= 65535 => (h, p)
            _ => return Err("URL 端口号无效（范围 1-65535）")
          }
        } else {
          return Err("无效的 IPv6 地址格式")
        }
      }
    }
  } else {
    match authority.find(":") {
      Some(colon) => {
        let h = authority[:colon].to_owned()
        let p_str = authority[colon + 1:].to_owned()
        match parse_i32_opt(p_str) {
          Some(p) if p >= 1 && p <= 65535 => (h, p)
          _ => return Err("URL 端口号无效（范围 1-65535）")
        }
      }
      None => (authority, default_port)
    }
  }

  if host == "" {
    return Err("URL 缺少主机名")
  }
  Ok({ is_https, host, port, path_and_query })
}

///|
pub fn parse_tcp_target(target : String) -> (String, Int32)? {
  let trimmed = target.trim().to_owned()
  if trimmed == "" {
    return None
  }
  if trimmed[0] == '[' {
    match trimmed.find("]:") {
      Some(idx) => {
        let h = trimmed[1:idx].to_owned().trim().to_owned()
        let p_str = trimmed[idx + 2:].to_owned().trim().to_owned()
        match parse_i32_opt(p_str) {
          Some(p) if h != "" && p >= 1 && p <= 65535 => Some((h, p))
          _ => None
        }
      }
      None => None
    }
  } else {
    let mut last_colon = -1
    for i in 0..<trimmed.length() {
      if trimmed[i] == ':' {
        last_colon = i
      }
    }
    if last_colon <= 0 {
      return None
    }
    let h = trimmed[:last_colon].to_owned().trim().to_owned()
    let p_str = trimmed[last_colon + 1:].to_owned().trim().to_owned()
    match parse_i32_opt(p_str) {
      Some(p) if h != "" && p >= 1 && p <= 65535 => Some((h, p))
      _ => None
    }
  }
}

///|
fn is_always_blocked_host_extra(raw_host : String) -> Bool {
  let mut h = raw_host.trim().to_owned().to_lower()
  if h.has_prefix("[") && h.has_suffix("]") && h.length() >= 2 {
    h = h[1:h.length() - 1].to_owned()
  }
  while h.has_suffix(".") {
    h = h[:h.length() - 1].to_owned()
  }
  if h == "" {
    return true
  }
  if h == "metadata" ||
    h == "instance-data" ||
    h == "instance-data.ec2.internal" ||
    h == "metadata.google.internal" ||
    h == "metadata.goog" ||
    h.has_suffix(".metadata.google.internal") {
    return true
  }
  // Always block link-local IPv4 169.254.0.0/16 & 0.0.0.0/8 & IPv6 fe80::/10
  if h.has_prefix("169.254.") ||
    h.has_prefix("::ffff:169.254.") ||
    h == "100.100.100.200" ||
    h == "::ffff:100.100.100.200" ||
    h.has_prefix("0.") ||
    h.has_prefix("fe8") ||
    h.has_prefix("fe9") ||
    h.has_prefix("fea") ||
    h.has_prefix("feb") ||
    h.has_prefix("fd00:ec2:") {
    return true
  }
  false
}

///|
/// Validate any hostname against SSRF rules using `@plugin_kit.check_ssrf_url` plus
/// always-blocked link-local/metadata rules.
pub fn validate_hostname_ssrf(
  raw_host : String,
  allow_private~ : Bool = true,
) -> Result[String, String] {
  let mut host = raw_host.trim().to_owned().to_lower()
  if host.has_prefix("[") && host.has_suffix("]") && host.length() >= 2 {
    host = host[1:host.length() - 1].to_owned()
  }
  while host.has_suffix(".") {
    host = host[:host.length() - 1].to_owned()
  }
  if host == "" {
    return Err("目标主机名不能为空")
  }
  if is_always_blocked_host_extra(host) {
    return Err("SSRF 安全策略拦截：禁止探测云元数据或链路本地地址 (\{host})")
  }
  let synthetic_url = if host.contains(":") {
    "http://[\{host}]/"
  } else {
    "http://\{host}/"
  }
  match @plugin_kit.check_ssrf_url(synthetic_url, block_private=!allow_private) {
    Ok(_) => Ok(host)
    Err(fail) => Err(@plugin_kit.api_fail_message(fail))
  }
}

///|
/// Validate monitor target input on create / update / probe-now.
/// Calls `@plugin_kit.check_ssrf_url` for HTTP/HTTPS URLs and host checks for TCP/DNS.
pub fn validate_probe_target_input(
  mtype : String,
  target : String,
  allow_private~ : Bool = true,
) -> Result[Unit, String] {
  let trimmed = target.trim().to_owned()
  if trimmed == "" {
    return Err("监控目标不能为空")
  }
  if mtype == "heartbeat" {
    if trimmed.length() > 120 {
      return Err("心跳标识长度不能超过 120 字符")
    }
    return Ok(())
  }
  if mtype == "http" {
    match @plugin_kit.check_ssrf_url(trimmed, block_private=!allow_private) {
      Err(fail) => return Err(@plugin_kit.api_fail_message(fail))
      Ok(_) => ()
    }
    match parse_http_url(trimmed) {
      Err(e) => return Err(e)
      Ok(parsed) =>
        match validate_hostname_ssrf(parsed.host, allow_private~) {
          Err(e) => return Err(e)
          Ok(_) => return Ok(())
        }
    }
  }
  if mtype == "tcp" {
    match parse_tcp_target(trimmed) {
      None => return Err("TCP 目标格式应为 host:port（端口范围 1-65535）")
      Some((host, _)) =>
        match validate_hostname_ssrf(host, allow_private~) {
          Err(e) => return Err(e)
          Ok(_) => return Ok(())
        }
    }
  }
  if mtype == "dns" {
    match validate_hostname_ssrf(trimmed, allow_private~) {
      Err(e) => return Err(e)
      Ok(_) => return Ok(())
    }
  }
  Err("不支持的监控类型")
}

///|
fn resolve_redirect_url(base : ParsedHttpUrl, location : String) -> String {
  let loc = location.trim().to_owned()
  let lower = loc.to_lower()
  if lower.has_prefix("http://") || lower.has_prefix("https://") {
    return loc
  }
  let scheme = if base.is_https { "https" } else { "http" }
  let host_part = if base.host.contains(":") { "[\{base.host}]" } else { base.host }
  let default_port : Int32 = if base.is_https { 443 } else { 80 }
  let authority = if base.port == default_port {
    host_part
  } else {
    "\{host_part}:\{base.port}"
  }
  if loc.has_prefix("//") {
    "\{scheme}:\{loc}"
  } else if loc.has_prefix("/") {
    "\{scheme}://\{authority}\{loc}"
  } else {
    "\{scheme}://\{authority}/\{loc}"
  }
}

///|
fn format_extra_headers(headers : Map[String, String]) -> String {
  let buf = StringBuilder()
  for k, v in headers {
    let ck = k.trim().to_owned()
    let cv = v.trim().to_owned()
    if ck != "" &&
      !ck.contains("\r") &&
      !ck.contains("\n") &&
      !cv.contains("\r") &&
      !cv.contains("\n") {
      buf.write_string(ck)
      buf.write_string(": ")
      buf.write_string(cv)
      buf.write_string("\r\n")
    }
  }
  buf.to_string()
}

///|
pub async fn probe_http_native(
  url_str : String,
  http_method~ : String = "GET",
  expected_status~ : Int32 = 200,
  keyword~ : String = "",
  headers~ : Map[String, String] = Map([]),
  timeout_ms~ : Int32 = 5000,
  allow_private~ : Bool = true,
  verify_tls~ : Bool = true,
  redirects_left~ : Int32 = MAX_REDIRECTS,
) -> ProbeOutcome {
  match validate_probe_target_input("http", url_str, allow_private~) {
    Err(msg) =>
      return {
        status: "down",
        latency_ms: 0,
        status_code: None,
        message: msg,
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
    Ok(_) => ()
  }
  let parsed = match parse_http_url(url_str) {
    Err(msg) =>
      return {
        status: "down",
        latency_ms: 0,
        status_code: None,
        message: msg,
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
    Ok(p) => p
  }

  let safe_timeout = clamp_timeout_ms(timeout_ms)
  let kw = keyword.trim().to_owned()
  let need_body : Int32 = if kw != "" { 1 } else { 0 }
  let extra_hdrs = format_extra_headers(headers)

  let handle = native_start_probe_http_ffi(
    if parsed.is_https { 1 } else { 0 },
    c_str(parsed.host),
    parsed.port,
    c_str(parsed.path_and_query),
    c_str(http_method),
    c_str(extra_hdrs),
    safe_timeout,
    if allow_private { 1 } else { 0 },
    need_body,
    if verify_tls { 1 } else { 0 },
  )
  let raw = await_probe_job(handle)

  let m = match bytes_to_json_obj(raw) {
    Some(obj) => obj
    None =>
      return {
        status: "down",
        latency_ms: 1,
        status_code: None,
        message: "HTTP 探针返回解析失败",
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
  }

  let ok = json_bool(m, "ok", false)
  let latency_ms = json_int(m, "latencyMs", 1)
  let status_code = json_opt_int(m, "statusCode")
  let location = json_str(m, "location", "")
  let body = json_str(m, "body", "")
  let err_msg = json_str(m, "error", "")
  let ssl_days = json_opt_int(m, "sslDaysRemaining")
  let ssl_exp = json_opt_str(m, "sslExpiresAt")
  let ssl_issuer = json_opt_str(m, "sslIssuer")

  if !ok {
    return {
      status: "down",
      latency_ms,
      status_code,
      message: if err_msg != "" {
        err_msg
      } else {
        "HTTP 探测失败"
      },
      ssl_days_remaining: ssl_days,
      ssl_expires_at: ssl_exp,
      ssl_issuer,
    }
  }

  let code = status_code.unwrap_or(0)
  // Follow redirects with SSRF re-validation on every hop
  if code >= 300 && code < 400 && location != "" && redirects_left > 0 {
    let next_url = resolve_redirect_url(parsed, location)
    return probe_http_native(
      next_url,
      http_method~,
      expected_status~,
      keyword~,
      headers~,
      timeout_ms~,
      allow_private~,
      verify_tls~,
      redirects_left=redirects_left - 1,
    )
  }

  let expected = if expected_status > 0 { expected_status } else { 200 }
  if code != expected {
    return {
      status: "down",
      latency_ms,
      status_code,
      message: "状态码不匹配：期望 \{expected}，实际 \{code}",
      ssl_days_remaining: ssl_days,
      ssl_expires_at: ssl_exp,
      ssl_issuer,
    }
  }

  if kw != "" && !body.contains(kw) {
    return {
      status: "down",
      latency_ms,
      status_code,
      message: "响应体未包含关键字「\{kw}」",
      ssl_days_remaining: ssl_days,
      ssl_expires_at: ssl_exp,
      ssl_issuer,
    }
  }

  let slow_threshold_f = safe_timeout.to_double() * 0.7
  let slow_threshold : Int32 = if slow_threshold_f > 1500.0 {
    slow_threshold_f.to_int()
  } else {
    1500
  }
  let is_slow = latency_ms > slow_threshold
  {
    status: if is_slow { "degraded" } else { "up" },
    latency_ms,
    status_code,
    message: if is_slow {
      "HTTP \{code}（响应较慢 \{latency_ms}ms）"
    } else {
      "HTTP \{code} OK"
    },
    ssl_days_remaining: ssl_days,
    ssl_expires_at: ssl_exp,
    ssl_issuer,
  }
}

///|
pub async fn probe_tcp_native(
  target : String,
  timeout_ms~ : Int32 = 5000,
  allow_private~ : Bool = true,
) -> ProbeOutcome {
  match validate_probe_target_input("tcp", target, allow_private~) {
    Err(msg) =>
      return {
        status: "down",
        latency_ms: 0,
        status_code: None,
        message: msg,
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
    Ok(_) => ()
  }
  let (host, port) = match parse_tcp_target(target) {
    Some(pair) => pair
    None =>
      return {
        status: "down",
        latency_ms: 0,
        status_code: None,
        message: "TCP 目标格式错误，需为 host:port",
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
  }
  let safe_timeout = clamp_timeout_ms(timeout_ms)
  let handle = native_start_probe_tcp_ffi(
    c_str(host),
    port,
    safe_timeout,
    if allow_private { 1 } else { 0 },
  )
  let raw = await_probe_job(handle)
  let m = match bytes_to_json_obj(raw) {
    Some(obj) => obj
    None =>
      return {
        status: "down",
        latency_ms: 1,
        status_code: None,
        message: "TCP 探针返回解析失败",
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
  }
  let ok = json_bool(m, "ok", false)
  let latency_ms = json_int(m, "latencyMs", 1)
  let err_msg = json_str(m, "error", "")
  if ok {
    {
      status: "up",
      latency_ms,
      status_code: None,
      message: "TCP \{host}:\{port} 连通",
      ssl_days_remaining: None,
      ssl_expires_at: None,
      ssl_issuer: None,
    }
  } else {
    {
      status: "down",
      latency_ms,
      status_code: None,
      message: if err_msg != "" {
        err_msg
      } else {
        "TCP 连接失败"
      },
      ssl_days_remaining: None,
      ssl_expires_at: None,
      ssl_issuer: None,
    }
  }
}

///|
pub async fn probe_dns_native(
  host : String,
  record_type~ : String = "A",
  expected~ : String = "",
  timeout_ms~ : Int32 = 5000,
  allow_private~ : Bool = true,
) -> ProbeOutcome {
  let clean_host = match validate_hostname_ssrf(host, allow_private~) {
    Err(msg) =>
      return {
        status: "down",
        latency_ms: 0,
        status_code: None,
        message: msg,
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
    Ok(h) => h
  }
  let rtype = if is_valid_dns_type(record_type) { record_type } else { "A" }
  let handle = native_start_probe_dns_ffi(
    c_str(clean_host),
    c_str(rtype),
    clamp_timeout_ms(timeout_ms),
  )
  let raw = await_probe_job(handle)
  let m = match bytes_to_json_obj(raw) {
    Some(obj) => obj
    None =>
      return {
        status: "down",
        latency_ms: 1,
        status_code: None,
        message: "DNS 探针返回解析失败",
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
  }
  let ok = json_bool(m, "ok", false)
  let latency_ms = json_int(m, "latencyMs", 1)
  let err_msg = json_str(m, "error", "")
  let records : Array[String] = match m.get("records") {
    Some(Array(arr)) => {
      let out : Array[String] = []
      for item in arr {
        if item is String(s) {
          out.push(s)
        }
      }
      out
    }
    _ => []
  }

  if !ok || records.is_empty() {
    return {
      status: "down",
      latency_ms,
      status_code: None,
      message: if err_msg != "" {
        "DNS 探测失败：\{err_msg}"
      } else {
        "DNS \{rtype} 未返回记录"
      },
      ssl_days_remaining: None,
      ssl_expires_at: None,
      ssl_issuer: None,
    }
  }

  let preview_arr : Array[String] = []
  let max_show = if records.length() > 3 { 3 } else { records.length() }
  for i in 0..<max_show {
    preview_arr.push(records[i])
  }
  let preview = preview_arr.join(", ")

  let exp = expected.trim().to_owned()
  if exp != "" {
    let mut matched = false
    for r in records {
      if r.contains(exp) {
        matched = true
        break
      }
    }
    if !matched {
      return {
        status: "down",
        latency_ms,
        status_code: None,
        message: "DNS \{rtype} 返回 [\{preview}]，未匹配期望值「\{exp}」",
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
    }
  }

  {
    status: "up",
    latency_ms,
    status_code: None,
    message: "DNS \{rtype} OK: \{preview}",
    ssl_days_remaining: None,
    ssl_expires_at: None,
    ssl_issuer: None,
  }
}

///|
pub fn probe_heartbeat_freshness(
  monitor : Monitor,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> ProbeOutcome {
  match monitor.last_checked_at {
    None =>
      {
        status: "down",
        latency_ms: 0,
        status_code: None,
        message: "尚未收到任何心跳上报",
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
    Some(last_iso) => {
      let last_ms = @plugin_kit.parse_iso_to_ms(last_iso).unwrap_or(0L)
      let elapsed_sec = ((now_ms - last_ms) / 1000L).to_int()
      let retries = if monitor.retry_threshold > 1 {
        monitor.retry_threshold
      } else {
        1
      }
      let grace_sec = monitor.interval_sec * retries + 30
      if elapsed_sec > grace_sec {
        {
          status: "down",
          latency_ms: 0,
          status_code: None,
          message: "心跳超时：距上次上报已过去 \{elapsed_sec}s（阈值为 \{grace_sec}s）",
          ssl_days_remaining: None,
          ssl_expires_at: None,
          ssl_issuer: None,
        }
      } else {
        {
          status: "up",
          latency_ms: monitor.last_latency_ms.unwrap_or(1),
          status_code: None,
          message: "心跳保活正常（\{elapsed_sec}s 前收到上报）",
          ssl_days_remaining: None,
          ssl_expires_at: None,
          ssl_issuer: None,
        }
      }
    }
  }
}

///|
/// Execute a real non-blocking probe for a monitor (honoring `allow_private` SSRF policy).
pub async fn execute_probe_native(
  monitor : Monitor,
  allow_private~ : Bool = true,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> ProbeOutcome {
  match monitor.mtype {
    "http" =>
      probe_http_native(
        monitor.target,
        http_method=monitor.http_method,
        expected_status=monitor.expected_status,
        keyword=monitor.keyword,
        headers=monitor.headers,
        timeout_ms=monitor.timeout_ms,
        allow_private~,
      )
    "tcp" =>
      probe_tcp_native(
        monitor.target,
        timeout_ms=monitor.timeout_ms,
        allow_private~,
      )
    "dns" =>
      probe_dns_native(
        monitor.target,
        record_type=monitor.dns_record_type,
        expected=monitor.dns_expected,
        timeout_ms=monitor.timeout_ms,
        allow_private~,
      )
    "heartbeat" => probe_heartbeat_freshness(monitor, now_ms~)
    _ =>
      {
        status: "down",
        latency_ms: 0,
        status_code: None,
        message: "不支持的监控类型",
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }
  }
}
