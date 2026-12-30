///|
/// Outbound HTTP/HTTPS webhook forwarding with strict SSRF protection
/// (`@plugin_kit.check_ssrf_url(url, block_private=true)`), secret/header redaction,
/// configurable timeouts, and exponential-backoff retries on HTTP 429 / 5xx.

///|
pub(all) struct OutboundExecutionResult {
  ok : Bool
  http_status : Int32?
  attempts : Int32
  duration_ms : Int32
  response_snippet : String
  target_url_masked : String
  sanitized_headers : Map[String, String]
  error : String?
}

///|
pub(all) struct OutboundHttpResponse {
  status : Int32
  body : String
  error : String?
}

///|
/// Strict SSRF validation for outbound webhook URLs:
/// blocks non-http(s), localhost, loopback, RFC1918 private nets (10/8, 172.16/12, 192.168/16),
/// link-local & cloud metadata (169.254.169.254, 100.100.100.200, metadata.google.internal, etc.).
pub fn validate_outbound_url(raw_url : String) -> Result[String, String] {
  let trimmed = raw_url.trim().to_owned()
  if trimmed == "" {
    return Err("出站 Webhook URL 不能为空")
  }
  match @plugin_kit.check_ssrf_url(trimmed, block_private=true) {
    Ok(clean) => Ok(clean)
    Err(fail) => Err(@plugin_kit.api_fail_message(fail))
  }
}

///|
fn is_sensitive_query_key(key : String) -> Bool {
  let lower = key.to_lower()
  lower.contains("token") ||
  lower.contains("secret") ||
  lower.contains("key") ||
  lower.contains("auth") ||
  lower.contains("sign") ||
  lower.contains("password") ||
  lower.contains("pwd")
}

///|
/// Redact URL userinfo credentials (`user:pass@`) and sensitive query params (`?token=***`).
pub fn mask_outbound_url(raw_url : String) -> String {
  let trimmed = raw_url.trim().to_owned()
  let lower = trimmed.to_lower()
  let scheme_len = if lower.has_prefix("https://") {
    8
  } else if lower.has_prefix("http://") {
    7
  } else {
    return truncate_str(trimmed, 120)
  }
  let scheme = trimmed[:scheme_len].to_owned()
  let rest = trimmed[scheme_len:].to_owned()

  let mut path_start = rest.length()
  for i in 0..<rest.length() {
    let ch = rest[i]
    if ch == '/' || ch == '?' || ch == '#' {
      path_start = i
      break
    }
  }
  let authority = rest[:path_start].to_owned()
  let suffix = rest[path_start:].to_owned()

  let masked_auth = match authority.find("@") {
    Some(_) => {
      let mut last_at = 0
      for i in 0..<authority.length() {
        if authority[i] == '@' {
          last_at = i
        }
      }
      "***:***@" + authority[last_at + 1:].to_owned()
    }
    None => authority
  }

  let masked_suffix = match suffix.find("?") {
    None => suffix
    Some(q_idx) => {
      let before_q = suffix[:q_idx].to_owned()
      let after_q = suffix[q_idx + 1:].to_owned()
      let (query_str, frag) = match after_q.find("#") {
        Some(h_idx) =>
          (after_q[:h_idx].to_owned(), after_q[h_idx:].to_owned())
        None => (after_q, "")
      }
      let out_pairs : Array[String] = []
      for seg in query_str.split("&") {
        let p = seg.to_owned()
        if p == "" {
          continue
        }
        match p.find("=") {
          Some(eq) => {
            let k = p[:eq].to_owned()
            let v = p[eq + 1:].to_owned()
            if is_sensitive_query_key(k) {
              out_pairs.push("\{k}=***")
            } else {
              out_pairs.push("\{k}=\{v}")
            }
          }
          None => out_pairs.push(p)
        }
      }
      "\{before_q}?\{join_non_empty(out_pairs, "&")}\{frag}"
    }
  }

  "\{scheme}\{masked_auth}\{masked_suffix}"
}

///|
fn is_sensitive_outbound_header(key : String) -> Bool {
  let lower = key.to_lower()
  lower.contains("authorization") ||
  lower.contains("token") ||
  lower.contains("secret") ||
  lower.contains("api-key") ||
  lower.contains("api_key") ||
  lower.contains("apikey") ||
  lower.contains("cookie") ||
  lower.contains("password") ||
  lower.contains("signature")
}

///|
/// Redact sensitive custom outbound headers before writing delivery logs.
pub fn sanitize_outbound_headers(
  headers : Array[OutboundWebhookHeader],
) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  for h in headers {
    let k = h.key.trim().to_owned()
    if k == "" {
      continue
    }
    if is_sensitive_outbound_header(k) {
      out[k] = if h.value != "" { "***REDACTED***" } else { "" }
    } else {
      out[k] = h.value
    }
  }
  out
}

///|
fn is_retryable_status(status : Int32) -> Bool {
  status == 429 || (status >= 500 && status <= 599)
}

///|
async fn perform_real_outbound_request(
  url : String,
  meth_str : String,
  headers : Map[String, String],
  body : String,
  timeout_ms : Int32,
) -> OutboundHttpResponse {
  let req_method = if meth_str == "PUT" { @http.Put } else { @http.Post }
  let http_headers : Map[@http.CaseInsensitiveString, String] = Map([])
  for k, v in headers {
    http_headers[@http.CaseInsensitiveString(k)] = v
  }
  let result : Result[(Int32, String), String] = try {
    let outcome = @async.with_timeout_opt(timeout_ms, () => {
      let (resp, data) = @http.request(
        url,
        req_method,
        http_headers,
        @utf8.encode(body),
      )
      let resp_bytes = data.binary()
      let resp_text = @utf8.decode_lossy(resp_bytes[:])
      (resp.code, resp_text)
    })
    match outcome {
      Some((code, text)) => Ok((code, text))
      None => Err("请求超时 (\{timeout_ms}ms)")
    }
  } catch {
    err => Err("网络请求失败: \{@debug.to_string(err)}")
  }
  match result {
    Ok((code, text)) => { status: code, body: text, error: None }
    Err(msg) => { status: 0, body: "", error: Some(msg) }
  }
}

///|
/// Execute an outbound HTTP/HTTPS webhook action with SSRF check, timeout, and retries.
pub async fn execute_outbound_webhook(
  url : String,
  meth_str : String,
  headers : Array[OutboundWebhookHeader],
  body_template : String,
  timeout_ms_raw : Int32,
  max_retries_raw : Int32,
  normalized : NormalizedEvent,
  raw_payload : Json,
  connector_name : String,
  outbound_hook~ : ((String, String, Map[String, String], String) -> OutboundHttpResponse)? = None,
  skip_retry_sleep~ : Bool = false,
) -> OutboundExecutionResult {
  let started_at = @plugin_kit.now_ms()
  let target_url_masked = mask_outbound_url(url)
  let sanitized_headers = sanitize_outbound_headers(headers)

  let clean_url = match validate_outbound_url(url) {
    Ok(u) => u
    Err(reason) =>
      return {
        ok: false,
        http_status: None,
        attempts: 0,
        duration_ms: (@plugin_kit.now_ms() - started_at).to_int(),
        response_snippet: "",
        target_url_masked,
        sanitized_headers,
        error: Some(reason),
      }
  }

  let eff_method = if meth_str.to_upper() == "PUT" { "PUT" } else { "POST" }
  let timeout_ms = if timeout_ms_raw <= 0 {
    5000
  } else if timeout_ms_raw < 1000 {
    1000
  } else if timeout_ms_raw > 15000 {
    15000
  } else {
    timeout_ms_raw
  }
  let max_retries = if max_retries_raw < 0 {
    0
  } else if max_retries_raw > 3 {
    3
  } else {
    max_retries_raw
  }

  let req_headers : Map[String, String] = Map([])
  req_headers["Content-Type"] = "application/json"
  req_headers["User-Agent"] = "Webhook-Hub/\{APP_VERSION}"
  for h in headers {
    let k = h.key.trim().to_owned()
    if k != "" {
      req_headers[k] = h.value
    }
  }

  let body = build_outbound_body_content(
    body_template,
    normalized,
    raw_payload,
    connector_name,
  )

  let retry_delays : Array[Int32] = [300, 900, 2100]
  let mut last_status : Int32? = None
  let mut last_snippet = ""
  let mut last_error : String? = None

  for attempt in 1..=(max_retries + 1) {
    let resp = match outbound_hook {
      Some(hook) => hook(clean_url, eff_method, req_headers, body)
      None =>
        perform_real_outbound_request(
          clean_url,
          eff_method,
          req_headers,
          body,
          timeout_ms,
        )
    }

    match resp.error {
      Some(err_msg) => {
        last_error = Some(err_msg)
        last_status = None
        if attempt > max_retries {
          return {
            ok: false,
            http_status: None,
            attempts: attempt,
            duration_ms: (@plugin_kit.now_ms() - started_at).to_int(),
            response_snippet: last_snippet,
            target_url_masked,
            sanitized_headers,
            error: last_error,
          }
        }
      }
      None => {
        last_status = Some(resp.status)
        last_snippet = truncate_str(resp.body, 300)
        if resp.status >= 200 && resp.status < 300 {
          return {
            ok: true,
            http_status: Some(resp.status),
            attempts: attempt,
            duration_ms: (@plugin_kit.now_ms() - started_at).to_int(),
            response_snippet: last_snippet,
            target_url_masked,
            sanitized_headers,
            error: None,
          }
        }
        let short_snip = truncate_str(last_snippet, 100)
        let err_str = if short_snip != "" {
          "HTTP \{resp.status}: \{short_snip}"
        } else {
          "HTTP \{resp.status}"
        }
        last_error = Some(err_str)
        if !is_retryable_status(resp.status) || attempt > max_retries {
          return {
            ok: false,
            http_status: Some(resp.status),
            attempts: attempt,
            duration_ms: (@plugin_kit.now_ms() - started_at).to_int(),
            response_snippet: last_snippet,
            target_url_masked,
            sanitized_headers,
            error: last_error,
          }
        }
      }
    }

    if !skip_retry_sleep {
      let delay_idx = attempt - 1
      let backoff = if delay_idx < retry_delays.length() {
        retry_delays[delay_idx]
      } else {
        2100
      }
      @async.sleep(backoff)
    }
  }

  {
    ok: false,
    http_status: last_status,
    attempts: max_retries + 1,
    duration_ms: (@plugin_kit.now_ms() - started_at).to_int(),
    response_snippet: last_snippet,
    target_url_masked,
    sanitized_headers,
    error: Some(last_error.unwrap_or("出站转发失败")),
  }
}
