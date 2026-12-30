///|
/// Webhook signature verification (HMAC-SHA256 / HMAC-SHA1 / Secret Token / Query Token),
/// constant-time comparison, signed test header builder, and secret/header redaction.

///|
pub(all) struct SignatureVerifyResult {
  valid : Bool
  reason : String?
}

///|
pub fn compute_hmac_sha256_hex(raw_body : String, secret : String) -> String {
  @plugin_kit.hmac_sha256_hex(@utf8.encode(secret), @utf8.encode(raw_body))
}

///|
pub fn compute_hmac_sha1_hex(raw_body : String, secret : String) -> String {
  @plugin_kit.hmac_sha1_hex(@utf8.encode(secret), @utf8.encode(raw_body))
}

///|
pub fn get_header_ci(
  headers : Map[String, String],
  name : String,
) -> String? {
  let lower = name.to_lower()
  for k, v in headers {
    if k.to_lower() == lower {
      let trimmed = v.trim().to_owned()
      return Some(trimmed)
    }
  }
  None
}

///|
fn strip_sha256_prefix(s : String) -> String {
  let lower = s.to_lower()
  if lower.has_prefix("sha256=") {
    lower[7:].to_owned()
  } else {
    lower
  }
}

///|
fn extract_bearer_secret(auth_header : String) -> String? {
  let trimmed = auth_header.trim().to_owned()
  if trimmed.length() > 7 && trimmed[:7].to_owned().to_lower() == "bearer " {
    let tok = trimmed[7:].to_owned().trim().to_owned()
    if tok != "" && !tok.contains(" ") {
      return Some(tok)
    }
  }
  None
}

///|
/// Strict constant-time signature verification across all 10 providers.
/// If connector secret is empty, unsigned requests are allowed (matching 0.3.1).
pub fn verify_webhook_signature(
  provider : String,
  secret : String,
  raw_body : String,
  headers : Map[String, String],
  query_token~ : String? = None,
) -> SignatureVerifyResult {
  let sec = secret.trim().to_owned()
  if sec == "" {
    return { valid: true, reason: None }
  }

  let expected_hex = compute_hmac_sha256_hex(raw_body, sec).to_lower()
  let expected_sha1_hex = compute_hmac_sha1_hex(raw_body, sec).to_lower()
  let expected_prefixed = "sha256=\{expected_hex}"

  if provider == "github" {
    match get_header_ci(headers, "x-hub-signature-256") {
      None | Some("") =>
        return { valid: false, reason: Some("缺少 X-Hub-Signature-256 签名头") }
      Some(sig) =>
        if @plugin_kit.constant_time_eq_str(sig.to_lower(), expected_prefixed) {
          return { valid: true, reason: None }
        } else {
          return { valid: false, reason: Some("X-Hub-Signature-256 签名校验失败") }
        }
    }
  }

  if provider == "gitlab" {
    match get_header_ci(headers, "x-gitlab-token") {
      None | Some("") =>
        return { valid: false, reason: Some("缺少 X-Gitlab-Token 请求头") }
      Some(tok) =>
        if @plugin_kit.constant_time_eq_str(tok, sec) {
          return { valid: true, reason: None }
        } else {
          return { valid: false, reason: Some("X-Gitlab-Token 校验失败") }
        }
    }
  }

  if provider == "gitea" {
    match get_header_ci(headers, "x-gitea-signature") {
      None | Some("") =>
        return { valid: false, reason: Some("缺少 X-Gitea-Signature 签名头") }
      Some(sig) => {
        let norm = strip_sha256_prefix(sig)
        if @plugin_kit.constant_time_eq_str(norm, expected_hex) {
          return { valid: true, reason: None }
        } else {
          return { valid: false, reason: Some("X-Gitea-Signature 签名校验失败") }
        }
      }
    }
  }

  if provider == "sentry" {
    if get_header_ci(headers, "sentry-hook-signature") is Some(sig) && sig != "" {
      let norm = strip_sha256_prefix(sig)
      if @plugin_kit.constant_time_eq_str(norm, expected_hex) {
        return { valid: true, reason: None }
      }
      return { valid: false, reason: Some("Sentry-Hook-Signature 签名校验失败") }
    }
    if get_header_ci(headers, "x-webhook-secret") is Some(tok) && tok != "" {
      if @plugin_kit.constant_time_eq_str(tok, sec) {
        return { valid: true, reason: None }
      }
    }
    if get_header_ci(headers, "x-signature-256") is Some(sig256) && sig256 != "" {
      let norm = strip_sha256_prefix(sig256)
      if @plugin_kit.constant_time_eq_str(norm, expected_hex) {
        return { valid: true, reason: None }
      }
    }
    return {
      valid: false,
      reason: Some("缺少或无效的 Sentry-Hook-Signature / X-Webhook-Secret"),
    }
  }

  if provider == "prometheus" {
    if get_header_ci(headers, "x-webhook-secret") is Some(tok) && tok != "" {
      if @plugin_kit.constant_time_eq_str(tok, sec) {
        return { valid: true, reason: None }
      }
    }
    if get_header_ci(headers, "authorization") is Some(auth) && auth != "" {
      if extract_bearer_secret(auth) is Some(bearer) &&
        @plugin_kit.constant_time_eq_str(bearer, sec) {
        return { valid: true, reason: None }
      }
    }
    if get_header_ci(headers, "x-signature-256") is Some(sig256) && sig256 != "" {
      let norm = strip_sha256_prefix(sig256)
      if @plugin_kit.constant_time_eq_str(norm, expected_hex) {
        return { valid: true, reason: None }
      }
    }
    return {
      valid: false,
      reason: Some("缺少或无效的 X-Webhook-Secret / Authorization 凭据"),
    }
  }

  if provider == "jenkins" {
    if get_header_ci(headers, "x-jenkins-token") is Some(j_tok) && j_tok != "" {
      return if @plugin_kit.constant_time_eq_str(j_tok, sec) {
        { valid: true, reason: None }
      } else {
        { valid: false, reason: Some("X-Jenkins-Token 校验失败") }
      }
    }
    if get_header_ci(headers, "x-webhook-secret") is Some(w_tok) && w_tok != "" {
      return if @plugin_kit.constant_time_eq_str(w_tok, sec) {
        { valid: true, reason: None }
      } else {
        { valid: false, reason: Some("X-Webhook-Secret 校验失败") }
      }
    }
    if get_header_ci(headers, "x-signature-256") is Some(sig256) && sig256 != "" {
      let norm = strip_sha256_prefix(sig256)
      return if @plugin_kit.constant_time_eq_str(norm, expected_hex) {
        { valid: true, reason: None }
      } else {
        { valid: false, reason: Some("X-Signature-256 签名校验失败") }
      }
    }
    return {
      valid: false,
      reason: Some("缺少 X-Jenkins-Token / X-Webhook-Secret / X-Signature-256"),
    }
  }

  if provider == "yunxiao" {
    if get_header_ci(headers, "x-yunxiao-token") is Some(y_tok) && y_tok != "" {
      return if @plugin_kit.constant_time_eq_str(y_tok, sec) {
        { valid: true, reason: None }
      } else {
        { valid: false, reason: Some("X-Yunxiao-Token 校验失败") }
      }
    }
    if get_header_ci(headers, "x-coding-signature") is Some(coding_sig) &&
      coding_sig != "" {
      let lower = coding_sig.to_lower()
      if lower.has_prefix("sha1=") {
        let got = lower[5:].to_owned()
        return if @plugin_kit.constant_time_eq_str(got, expected_sha1_hex) {
          { valid: true, reason: None }
        } else {
          { valid: false, reason: Some("X-Coding-Signature (SHA1) 签名校验失败") }
        }
      }
      let norm = strip_sha256_prefix(lower)
      if @plugin_kit.constant_time_eq_str(norm, expected_hex) ||
        @plugin_kit.constant_time_eq_str(norm, expected_sha1_hex) {
        return { valid: true, reason: None }
      }
      return { valid: false, reason: Some("X-Coding-Signature 签名校验失败") }
    }
    if get_header_ci(headers, "x-webhook-secret") is Some(w_tok) && w_tok != "" {
      return if @plugin_kit.constant_time_eq_str(w_tok, sec) {
        { valid: true, reason: None }
      } else {
        { valid: false, reason: Some("X-Webhook-Secret 校验失败") }
      }
    }
    return {
      valid: false,
      reason: Some("缺少 X-Yunxiao-Token / X-Coding-Signature / X-Webhook-Secret"),
    }
  }

  if provider == "aliyun_cms" {
    if get_header_ci(headers, "x-webhook-secret") is Some(w_tok) && w_tok != "" {
      return if @plugin_kit.constant_time_eq_str(w_tok, sec) {
        { valid: true, reason: None }
      } else {
        { valid: false, reason: Some("X-Webhook-Secret 校验失败") }
      }
    }
    if get_header_ci(headers, "x-signature-256") is Some(sig256) && sig256 != "" {
      let norm = strip_sha256_prefix(sig256)
      return if @plugin_kit.constant_time_eq_str(norm, expected_hex) {
        { valid: true, reason: None }
      } else {
        { valid: false, reason: Some("X-Signature-256 签名校验失败") }
      }
    }
    if query_token is Some(qt) {
      let trimmed = qt.trim().to_owned()
      if trimmed != "" {
        return if @plugin_kit.constant_time_eq_str(trimmed, sec) {
          { valid: true, reason: None }
        } else {
          { valid: false, reason: Some("URL query token 校验失败") }
        }
      }
    }
    return {
      valid: false,
      reason: Some("缺少 X-Webhook-Secret 或 URL ?token= 凭据"),
    }
  }

  if provider == "tencent_monitor" {
    if get_header_ci(headers, "x-webhook-secret") is Some(w_tok) && w_tok != "" {
      return if @plugin_kit.constant_time_eq_str(w_tok, sec) {
        { valid: true, reason: None }
      } else {
        { valid: false, reason: Some("X-Webhook-Secret 校验失败") }
      }
    }
    if get_header_ci(headers, "x-signature-256") is Some(sig256) && sig256 != "" {
      let norm = strip_sha256_prefix(sig256)
      return if @plugin_kit.constant_time_eq_str(norm, expected_hex) {
        { valid: true, reason: None }
      } else {
        { valid: false, reason: Some("X-Signature-256 签名校验失败") }
      }
    }
    if query_token is Some(qt) {
      let trimmed = qt.trim().to_owned()
      if trimmed != "" {
        return if @plugin_kit.constant_time_eq_str(trimmed, sec) {
          { valid: true, reason: None }
        } else {
          { valid: false, reason: Some("URL query token 校验失败") }
        }
      }
    }
    return {
      valid: false,
      reason: Some("缺少 X-Webhook-Secret / X-Signature-256 / ?token= 凭据"),
    }
  }

  // generic
  if get_header_ci(headers, "x-webhook-secret") is Some(tok) && tok != "" {
    return if @plugin_kit.constant_time_eq_str(tok, sec) {
      { valid: true, reason: None }
    } else {
      { valid: false, reason: Some("X-Webhook-Secret 校验失败") }
    }
  }
  if get_header_ci(headers, "x-signature-256") is Some(sig256) && sig256 != "" {
    let norm = strip_sha256_prefix(sig256)
    return if @plugin_kit.constant_time_eq_str(norm, expected_hex) {
      { valid: true, reason: None }
    } else {
      { valid: false, reason: Some("X-Signature-256 签名校验失败") }
    }
  }
  { valid: false, reason: Some("缺少 X-Webhook-Secret 或 X-Signature-256 签名头") }
}

///|
/// Build signed headers for the live test simulator.
pub fn build_signed_headers(
  provider : String,
  secret : String,
  raw_body : String,
  base_headers~ : Map[String, String] = Map([]),
) -> Map[String, String] {
  let headers : Map[String, String] = Map([])
  headers["content-type"] = "application/json"
  for k, v in base_headers {
    headers[k] = v
  }
  let sec = secret.trim().to_owned()
  if sec == "" {
    return headers
  }
  let hex = compute_hmac_sha256_hex(raw_body, sec)
  if provider == "github" {
    headers["X-Hub-Signature-256"] = "sha256=\{hex}"
  } else if provider == "gitlab" {
    headers["X-Gitlab-Token"] = sec
  } else if provider == "gitea" {
    headers["X-Gitea-Signature"] = hex
  } else if provider == "sentry" {
    headers["Sentry-Hook-Signature"] = hex
  } else if provider == "jenkins" {
    headers["X-Jenkins-Token"] = sec
  } else if provider == "yunxiao" {
    headers["X-Yunxiao-Token"] = sec
  } else {
    headers["X-Webhook-Secret"] = sec
    headers["X-Signature-256"] = "sha256=\{hex}"
  }
  headers
}

///|
fn is_sensitive_header_key(lower_key : String) -> Bool {
  match lower_key {
    "authorization"
    | "x-gitlab-token"
    | "x-jenkins-token"
    | "x-yunxiao-token"
    | "x-webhook-secret"
    | "cookie"
    | "set-cookie"
    | "x-api-key" => true
    _ => false
  }
}

///|
/// Redact sensitive request headers so plaintext secrets or cookies never enter delivery logs.
pub fn sanitize_headers(headers : Map[String, String]) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  for k, v in headers {
    let lower = k.to_lower()
    if is_sensitive_header_key(lower) {
      out[lower] = if v != "" { "***REDACTED***" } else { "" }
    } else if v.length() > 256 {
      out[lower] = v[:256].to_owned() + "..."
    } else {
      out[lower] = v
    }
  }
  out
}

///|
/// Mask a connector signing secret for safe API listing (`whse••••••••3456`).
pub fn mask_secret(secret : String) -> String {
  let s = secret.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.length() <= 8 {
    return "••••••••"
  }
  let prefix = s[:4].to_owned()
  let suffix = s[s.length() - 4:].to_owned()
  "\{prefix}••••••••\{suffix}"
}
