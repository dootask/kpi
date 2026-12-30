///|
/// RFC 6238 TOTP & otpauth:// URI parser/generator.
/// Supports SHA1 (via `@plugin_kit`), SHA256 (via `@plugin_kit`), and SHA512 (via OpenSSL libcrypto),
/// matching `0.1.0` `totp.ts` behavior identically.

///|
#derive(Eq, @debug.Debug)
pub(all) struct ParsedTotpConfig {
  secret : String
  algorithm : String
  digits : Int32
  period : Int32
  issuer : String?
  account : String?
}

///|
fn clean_base32_secret(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw {
    if ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n' || ch == '-' {
      continue
    }
    if ch >= 'a' && ch <= 'z' {
      buf.write_char((ch.to_int() - 32).unsafe_to_char())
    } else {
      buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
pub fn decode_base32_strict(input : String) -> Bytes raise @plugin_kit.ApiFail {
  match @plugin_kit.base32_decode(input) {
    Some(b) if b.length() > 0 => b
    _ => raise @plugin_kit.BadRequest("INVALID_TOTP", "无效的 Base32 TOTP 密钥")
  }
}

///|
fn parse_query_params(qs : String) -> Map[String, String] {
  let map : Map[String, String] = Map([])
  if qs == "" {
    return map
  }
  for pair in qs.split("&") {
    let p = pair.to_owned()
    if p == "" {
      continue
    }
    match p.find("=") {
      Some(eq) => {
        let k = @plugin_kit.url_decode(p[:eq].to_owned(), plus_as_space=true)
          .to_lower()
        let v = @plugin_kit.url_decode(p[eq + 1:].to_owned(), plus_as_space=true)
        map[k] = v
      }
      None => {
        let k = @plugin_kit.url_decode(p, plus_as_space=true).to_lower()
        map[k] = ""
      }
    }
  }
  map
}

///|
/// Parse either an `otpauth://totp/...` URI or a raw Base32 secret.
pub fn parse_otpauth_uri(
  raw_input : String,
) -> ParsedTotpConfig raise @plugin_kit.ApiFail {
  let trimmed = raw_input.trim().to_owned()
  if trimmed == "" {
    raise @plugin_kit.BadRequest("INVALID_TOTP", "TOTP 密钥不能为空")
  }
  if trimmed.to_lower().has_prefix("otpauth://") {
    let after_scheme = trimmed[10:].to_owned()
    let (host_and_path, qs) = match after_scheme.find("?") {
      Some(q) =>
        (after_scheme[:q].to_owned(), after_scheme[q + 1:].to_owned())
      None => (after_scheme, "")
    }
    let (host, raw_path) = match host_and_path.find("/") {
      Some(s) =>
        (host_and_path[:s].to_owned(), host_and_path[s + 1:].to_owned())
      None => (host_and_path, "")
    }
    if host.to_lower() != "totp" {
      raise @plugin_kit.BadRequest(
        "INVALID_TOTP",
        "仅支持 otpauth://totp/ 类型的 URI",
      )
    }
    let params = parse_query_params(qs)
    let secret = params.get("secret").unwrap_or("").trim().to_owned()
    if secret == "" {
      raise @plugin_kit.BadRequest(
        "INVALID_TOTP",
        "otpauth URI 缺少 secret 参数",
      )
    }
    let _ = decode_base32_strict(secret)

    let raw_algo0 = params.get("algorithm").unwrap_or("SHA1").trim().to_owned().to_upper()
    let raw_algo = if raw_algo0.has_prefix("HMAC-") {
      raw_algo0[5:].to_owned()
    } else {
      raw_algo0
    }
    let algorithm = if raw_algo == "SHA256" || raw_algo == "SHA512" {
      raw_algo
    } else {
      "SHA1"
    }

    let raw_digits = @string.parse_int(
      params.get("digits").unwrap_or("6").trim().to_owned(),
    ) catch {
      _ => 6
    }
    let digits = if raw_digits >= 6 && raw_digits <= 8 { raw_digits } else { 6 }

    let raw_period = @string.parse_int(
      params.get("period").unwrap_or("30").trim().to_owned(),
    ) catch {
      _ => 30
    }
    let period = if raw_period >= 10 && raw_period <= 120 {
      raw_period
    } else {
      30
    }

    let mut clean_path = raw_path
    while clean_path.has_prefix("/") {
      clean_path = clean_path[1:].to_owned()
    }
    let label = @plugin_kit.url_decode(clean_path, plus_as_space=false)
    let mut issuer : String? = match params.get("issuer") {
      Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
      _ => None
    }
    let mut account : String? = None
    match label.find(":") {
      Some(colon) => {
        let label_issuer = label[:colon].to_owned().trim().to_owned()
        let rest = label[colon + 1:].to_owned().trim().to_owned()
        if issuer is None && label_issuer != "" {
          issuer = Some(label_issuer)
        }
        if rest != "" {
          account = Some(rest)
        }
      }
      None =>
        if label.trim().to_owned() != "" {
          account = Some(label.trim().to_owned())
        }
    }

    return {
      secret: clean_base32_secret(secret),
      algorithm,
      digits,
      period,
      issuer,
      account,
    }
  }

  let _ = decode_base32_strict(trimmed)
  {
    secret: clean_base32_secret(trimmed),
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    issuer: None,
    account: None,
  }
}

///|
pub fn is_valid_totp_input(raw_input : String) -> Bool {
  try {
    let _ = parse_otpauth_uri(raw_input)
    true
  } catch {
    _ => false
  }
}

///|
fn pad_totp_code(num : Int32, digits : Int32) -> String {
  let raw = num.to_string()
  let buf = StringBuilder()
  let mut pad = digits - raw.length()
  while pad > 0 {
    buf.write_char('0')
    pad -= 1
  }
  buf.write_string(raw)
  buf.to_string()
}

///|
/// Generate RFC 6238 TOTP code & countdown metadata from a Base32 secret or `otpauth://totp/` URI.
pub fn generate_totp(
  secret_or_uri : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> TotpResult raise @plugin_kit.ApiFail {
  let cfg = parse_otpauth_uri(secret_or_uri)
  let epoch_sec = now_ms / 1000L
  let period64 = cfg.period.to_int64()
  let elapsed = (((epoch_sec % period64) + period64) % period64).to_int()
  let remaining_seconds = cfg.period - elapsed

  let code = if cfg.algorithm == "SHA1" {
    match
      @plugin_kit.totp_generate(
        cfg.secret,
        epoch_sec,
        step=period64,
        digits=cfg.digits,
      ) {
      Some(c) => c
      None => raise @plugin_kit.BadRequest("INVALID_TOTP", "无法生成 TOTP 动态码")
    }
  } else {
    let key = decode_base32_strict(cfg.secret)
    let counter = (epoch_sec / period64).reinterpret_as_uint64()
    let counter_bytes : Array[Byte] = Array::make(8, b'\x00')
    for i in 0..<8 {
      let shift = (7 - i) * 8
      counter_bytes[i] = ((counter >> shift) & 0xFFUL).to_byte()
    }
    let counter_b = Bytes::from_array(counter_bytes)
    let mac = if cfg.algorithm == "SHA256" {
      @plugin_kit.hmac_sha256(key, counter_b)
    } else {
      hmac_sha512(key, counter_b)
    }
    if mac.length() < 20 {
      raise @plugin_kit.Internal("HMAC computation failed")
    }
    let offset = mac[mac.length() - 1].to_int() & 0x0F
    let bin_code : UInt = ((mac[offset].to_uint() & 0x7FU) << 24) |
      (mac[offset + 1].to_uint() << 16) |
      (mac[offset + 2].to_uint() << 8) |
      mac[offset + 3].to_uint()
    let mut modulus : UInt = 1U
    for _ in 0..<cfg.digits {
      modulus = modulus * 10U
    }
    let otp = (bin_code % modulus).reinterpret_as_int()
    pad_totp_code(otp, cfg.digits)
  }

  {
    code,
    period: cfg.period,
    remaining_seconds,
    digits: cfg.digits,
    algorithm: cfg.algorithm,
    issuer: cfg.issuer,
    account: cfg.account,
  }
}
