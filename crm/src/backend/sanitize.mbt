///|
/// Strict allowlist HTML sanitizer for follow-up rich text (mirrors original sanitize-html config).
///
/// Allowed tags: p, br, strong, b, em, i, u, s, ul, ol, li, a, img
/// Allowed attributes:
///   - a:   href (http/https/mailto or relative), forced target="_blank" rel="noopener noreferrer nofollow"
///   - img: src (http/https or relative /...), alt, data-transparent ("true")
/// Drops inner contents of script/style/iframe/svg/object/embed/template/noscript/textarea.

///|
fn is_allowed_tag(tag : String) -> Bool {
  match tag {
    "p"
    | "br"
    | "strong"
    | "b"
    | "em"
    | "i"
    | "u"
    | "s"
    | "ul"
    | "ol"
    | "li"
    | "a"
    | "img" => true
    _ => false
  }
}

///|
fn is_void_tag(tag : String) -> Bool {
  tag == "br" || tag == "img"
}

///|
fn is_drop_content_tag(tag : String) -> Bool {
  match tag {
    "script"
    | "style"
    | "iframe"
    | "svg"
    | "math"
    | "object"
    | "embed"
    | "applet"
    | "template"
    | "noscript"
    | "textarea"
    | "title"
    | "xmp" => true
    _ => false
  }
}

///|
fn is_ascii_alpha(c : UInt16) -> Bool {
  (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
}

///|
fn is_tag_name_char(c : UInt16) -> Bool {
  is_ascii_alpha(c) || (c >= '0' && c <= '9') || c == '-' || c == ':'
}

///|
fn is_attr_name_char(c : UInt16) -> Bool {
  let code = c.to_int()
  code > 0x20 &&
  code < 0x7F &&
  c != '=' &&
  c != '/' &&
  c != '>' &&
  c != '"' &&
  c != '\'' &&
  c != '<'
}

///|
fn is_ws(c : UInt16) -> Bool {
  c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\u{000C}'
}

///|
fn escape_html_text(s : String) -> String {
  let buf = StringBuilder()
  for ch in s {
    match ch {
      '&' => buf.write_string("&amp;")
      '<' => buf.write_string("&lt;")
      '>' => buf.write_string("&gt;")
      _ => buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
fn escape_attr_val(s : String) -> String {
  let buf = StringBuilder()
  for ch in s {
    match ch {
      '&' => buf.write_string("&amp;")
      '"' => buf.write_string("&quot;")
      '<' => buf.write_string("&lt;")
      '>' => buf.write_string("&gt;")
      _ => buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
/// Decode common HTML entities (named & numeric) so URL scheme validation cannot be bypassed
/// via `&#106;avascript:` or `java&#x09;script:`.
fn decode_html_entities(s : String) -> String {
  let buf = StringBuilder()
  let len = s.length()
  let mut i = 0
  while i < len {
    if s[i] == '&' {
      let mut semi = -1
      let max_end = if i + 16 < len { i + 16 } else { len }
      for j in (i + 1)..<max_end {
        if s[j] == ';' {
          semi = j
          break
        }
        if s[j] == '&' || s[j] == '<' || is_ws(s[j]) {
          break
        }
      }
      if semi > i + 1 {
        let entity = s[i + 1:semi].to_owned()
        let lower = entity.to_lower()
        let decoded : Char? = match lower {
          "amp" => Some('&')
          "lt" => Some('<')
          "gt" => Some('>')
          "quot" => Some('"')
          "apos" => Some('\'')
          "nbsp" => Some(' ')
          "colon" => Some(':')
          "tab" => Some('\t')
          "newline" => Some('\n')
          _ =>
            if entity.has_prefix("#x") || entity.has_prefix("#X") {
              parse_hex_codepoint(entity[2:].to_owned())
            } else if entity.has_prefix("#") {
              parse_dec_codepoint(entity[1:].to_owned())
            } else {
              None
            }
        }
        if decoded is Some(ch) {
          buf.write_char(ch)
          i = semi + 1
          continue
        }
      }
    }
    let ch = s[i]
    // Preserve BMP / surrogate pairs
    let code = ch.to_int()
    if code >= 0xD800 && code <= 0xDBFF && i + 1 < len {
      let lo = s[i + 1].to_int()
      if lo >= 0xDC00 && lo <= 0xDFFF {
        let cp = 0x10000 + ((code - 0xD800) << 10) + (lo - 0xDC00)
        buf.write_char(cp.unsafe_to_char())
        i += 2
        continue
      }
    }
    buf.write_char(code.unsafe_to_char())
    i += 1
  }
  buf.to_string()
}

///|
fn parse_hex_codepoint(s : String) -> Char? {
  if s == "" || s.length() > 6 {
    return None
  }
  let mut val = 0
  for i in 0..<s.length() {
    let c = s[i]
    let d = if c >= '0' && c <= '9' {
      c.to_int() - 48
    } else if c >= 'a' && c <= 'f' {
      c.to_int() - 97 + 10
    } else if c >= 'A' && c <= 'F' {
      c.to_int() - 65 + 10
    } else {
      return None
    }
    val = (val << 4) | d
  }
  if val > 0 && val <= 0x10FFFF && !(val >= 0xD800 && val <= 0xDFFF) {
    Some(val.unsafe_to_char())
  } else {
    None
  }
}

///|
fn parse_dec_codepoint(s : String) -> Char? {
  if s == "" || s.length() > 7 {
    return None
  }
  let mut val = 0
  for i in 0..<s.length() {
    let c = s[i]
    if c < '0' || c > '9' {
      return None
    }
    val = val * 10 + (c.to_int() - 48)
  }
  if val > 0 && val <= 0x10FFFF && !(val >= 0xD800 && val <= 0xDFFF) {
    Some(val.unsafe_to_char())
  } else {
    None
  }
}

///|
/// Strip control chars/whitespace when inspecting URL scheme to block `java\tscript:` etc.
fn normalize_url_for_scheme(raw : String) -> String {
  let decoded = decode_html_entities(raw)
  let buf = StringBuilder()
  for ch in decoded {
    let code = ch.to_int()
    if code <= 0x20 || code == 0x7F {
      continue
    }
    buf.write_char(ch)
  }
  buf.to_string()
}

///|
fn is_safe_url(raw : String, allow_mailto : Bool) -> Bool {
  let norm = normalize_url_for_scheme(raw)
  if norm == "" {
    return false
  }
  let lower = norm.to_lower()
  // Allow relative paths (e.g. /apps/crm/api/uploads/..., ./..., #...)
  // Disallow protocol-relative //evil.com for img unless http(s)
  if lower.has_prefix("http://") || lower.has_prefix("https://") {
    return true
  }
  if allow_mailto && lower.has_prefix("mailto:") {
    return true
  }
  if lower.has_prefix("//") {
    return false
  }
  // If there is a ':' before any '/', '?', '#', it's a scheme (e.g., javascript:, data:, vbscript:) -> reject
  for i in 0..<lower.length() {
    let ch = lower[i]
    if ch == '/' || ch == '?' || ch == '#' {
      return true
    }
    if ch == ':' {
      return false
    }
  }
  // Relative path without scheme
  true
}

///|
/// Parse tag attributes from slice `raw[start..end]`.
fn parse_attributes(raw : String, start : Int, end : Int) -> Array[(String, String)] {
  let attrs : Array[(String, String)] = []
  let mut i = start
  while i < end {
    while i < end && (is_ws(raw[i]) || raw[i] == '/') {
      i += 1
    }
    if i >= end {
      break
    }
    let name_start = i
    while i < end && is_attr_name_char(raw[i]) {
      i += 1
    }
    if i == name_start {
      i += 1
      continue
    }
    let name = raw[name_start:i].to_owned().to_lower()
    while i < end && is_ws(raw[i]) {
      i += 1
    }
    let mut value = ""
    if i < end && raw[i] == '=' {
      i += 1
      while i < end && is_ws(raw[i]) {
        i += 1
      }
      if i < end && (raw[i] == '"' || raw[i] == '\'') {
        let quote = raw[i]
        i += 1
        let vstart = i
        while i < end && raw[i] != quote {
          i += 1
        }
        value = raw[vstart:i].to_owned()
        if i < end && raw[i] == quote {
          i += 1
        }
      } else {
        let vstart = i
        while i < end && !is_ws(raw[i]) && raw[i] != '>' {
          i += 1
        }
        value = raw[vstart:i].to_owned()
      }
    }
    attrs.push((name, value))
  }
  attrs
}

///|
/// Find closing `>` of an HTML tag starting at `<` (respecting quoted attributes).
fn find_tag_end(s : String, lt_pos : Int) -> Int {
  let len = s.length()
  let mut i = lt_pos + 1
  let mut quote : UInt16 = 0
  while i < len {
    let ch = s[i]
    if quote != 0 {
      if ch == quote {
        quote = 0
      }
    } else if ch == '"' || ch == '\'' {
      quote = ch
    } else if ch == '>' {
      return i
    }
    i += 1
  }
  -1
}

///|
/// Sanitize follow-up HTML using strict tag/attribute/scheme allowlist.
pub fn sanitize_follow_up_html(dirty : String) -> String {
  let out = StringBuilder()
  let len = dirty.length()
  let mut i = 0
  let mut drop_tag : String? = None
  let mut drop_depth = 0

  while i < len {
    if dirty[i] != '<' {
      let text_start = i
      while i < len && dirty[i] != '<' {
        i += 1
      }
      if drop_tag is None {
        let seg = dirty[text_start:i].to_owned()
        // Keep existing valid entities intact while escaping raw < / >
        out.write_string(seg.replace_all(old=">", new="&gt;"))
      }
      continue
    }

    // HTML comment `<!-- ... -->`
    if i + 3 < len &&
      dirty[i + 1] == '!' &&
      dirty[i + 2] == '-' &&
      dirty[i + 3] == '-' {
      let rest = dirty[i + 4:].to_owned()
      match rest.find("-->") {
        Some(pos) => i = i + 4 + pos + 3
        None => break
      }
      continue
    }

    let gt = find_tag_end(dirty, i)
    if gt < 0 {
      // Unclosed `<`: treat as escaped literal text if not dropping
      if drop_tag is None {
        out.write_string(escape_html_text(dirty[i:].to_owned()))
      }
      break
    }

    // Inspect tag interior `dirty[i+1 .. gt]`
    let mut pos = i + 1
    while pos < gt && is_ws(dirty[pos]) {
      pos += 1
    }
    let is_closing = pos < gt && dirty[pos] == '/'
    if is_closing {
      pos += 1
      while pos < gt && is_ws(dirty[pos]) {
        pos += 1
      }
    }

    let name_start = pos
    while pos < gt && is_tag_name_char(dirty[pos]) {
      pos += 1
    }
    let tag_name = dirty[name_start:pos].to_owned().to_lower()
    i = gt + 1

    if tag_name == "" {
      continue
    }

    // Handle drop-content blocks (e.g., <script>...</script>, <style>...</style>, <svg>...</svg>)
    if drop_tag is Some(dt) {
      if tag_name == dt {
        if is_closing {
          drop_depth -= 1
          if drop_depth <= 0 {
            drop_tag = None
            drop_depth = 0
          }
        } else {
          // Check self-closing
          let mut k = gt - 1
          while k > pos && is_ws(dirty[k]) {
            k -= 1
          }
          if !(k >= pos && dirty[k] == '/') {
            drop_depth += 1
          }
        }
      }
      continue
    }

    if !is_closing && is_drop_content_tag(tag_name) {
      let mut k = gt - 1
      while k > pos && is_ws(dirty[k]) {
        k -= 1
      }
      if !(k >= pos && dirty[k] == '/') {
        drop_tag = Some(tag_name)
        drop_depth = 1
      }
      continue
    }

    if !is_allowed_tag(tag_name) {
      continue
    }

    if is_closing {
      if !is_void_tag(tag_name) {
        out.write_string("</\{tag_name}>")
      }
      continue
    }

    // Opening tag
    if tag_name == "br" {
      out.write_string("<br />")
      continue
    }

    if tag_name == "a" {
      let attrs = parse_attributes(dirty, pos, gt)
      let mut safe_href : String? = None
      for pair in attrs {
        let (k, v) = pair
        if k == "href" {
          let decoded = decode_html_entities(v).trim().to_owned()
          if is_safe_url(decoded, true) {
            safe_href = Some(decoded)
          }
        }
      }
      out.write_string("<a")
      if safe_href is Some(href) {
        out.write_string(" href=\"\{escape_attr_val(href)}\"")
      }
      out.write_string(" target=\"_blank\" rel=\"noopener noreferrer nofollow\">")
      continue
    }

    if tag_name == "img" {
      let attrs = parse_attributes(dirty, pos, gt)
      let mut safe_src : String? = None
      let mut alt_val : String? = None
      let mut transparent_val : String? = None
      for pair in attrs {
        let (k, v) = pair
        if k == "src" {
          let decoded = decode_html_entities(v).trim().to_owned()
          if is_safe_url(decoded, false) {
            safe_src = Some(decoded)
          }
        } else if k == "alt" {
          alt_val = Some(decode_html_entities(v))
        } else if k == "data-transparent" {
          let tv = decode_html_entities(v).trim().to_owned().to_lower()
          if tv == "true" || tv == "1" {
            transparent_val = Some("true")
          }
        }
      }
      if safe_src is Some(src) {
        out.write_string("<img src=\"\{escape_attr_val(src)}\"")
        if alt_val is Some(alt) {
          out.write_string(" alt=\"\{escape_attr_val(alt)}\"")
        }
        if transparent_val is Some(tv) {
          out.write_string(" data-transparent=\"\{tv}\"")
        }
        out.write_string(" />")
      }
      continue
    }

    // Other allowed tags carry no attributes
    out.write_string("<\{tag_name}>")
  }

  out.to_string()
}

///|
/// Strip all HTML tags and decode entities to plain text (used for empty check & summaries).
pub fn strip_tags(html : String) -> String {
  let buf = StringBuilder()
  let len = html.length()
  let mut i = 0
  while i < len {
    if html[i] == '<' {
      let gt = find_tag_end(html, i)
      if gt < 0 {
        break
      }
      i = gt + 1
    } else {
      let start = i
      while i < len && html[i] != '<' {
        i += 1
      }
      buf.write_string(html[start:i].to_owned())
    }
  }
  decode_html_entities(buf.to_string())
}

///|
/// Check whether sanitized HTML contains an `<img>` element.
pub fn html_has_image(html : String) -> Bool {
  let lower = html.to_lower()
  lower.contains("<img ") || lower.contains("<img>") || lower.contains("<img/")
}
