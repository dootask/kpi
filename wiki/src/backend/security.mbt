///|
/// Security, Markdown sanitization, plain-text extraction, and search tokenization helpers.

///|
pub let allowed_image_exts : Array[String] = [
  ".jpg", ".jpeg", ".png", ".gif", ".webp",
]

///|
/// Sanitize Markdown content on storage/display boundary:
/// - Neutralize dangerous raw HTML tags (`<script`, `<iframe`, `<object`, `<embed`, `<svg`, `<style`, `<form`, `<meta`, `<link`)
/// - Neutralize `javascript:`, `vbscript:`, `data:text/html` links inside Markdown `[label](url)` or raw href/src
pub fn sanitize_markdown(input : String) -> String {
  let mut out = input
  // Replace dangerous link protocols case-insensitively in markdown link destinations
  let dangerous_protos = ["javascript:", "vbscript:", "data:text/html", "data:image/svg"]
  for proto in dangerous_protos {
    out = replace_case_insensitive(out, proto, "blocked:")
  }
  // Neutralize dangerous raw HTML opening/closing tags so they render as harmless text
  let dangerous_tags = [
    "<script", "</script", "<iframe", "</iframe", "<object", "</object",
    "<embed", "<svg", "</svg", "<form", "</form", "<style", "</style",
    "<meta", "<link", "<base",
  ]
  for tag in dangerous_tags {
    let escaped = "&lt;" + tag[1:].to_owned()
    out = replace_case_insensitive(out, tag, escaped)
  }
  out
}

///|
fn replace_case_insensitive(
  haystack : String,
  needle_lower : String,
  replacement : String,
) -> String {
  let nlen = needle_lower.length()
  if nlen == 0 || haystack.length() < nlen {
    return haystack
  }
  let lower = haystack.to_lower()
  if !lower.contains(needle_lower) {
    return haystack
  }
  let buf = StringBuilder()
  let mut i = 0
  let hlen = haystack.length()
  while i < hlen {
    if i + nlen <= hlen && lower[i:i + nlen].to_owned() == needle_lower {
      buf.write_string(replacement)
      i += nlen
    } else {
      buf.write_char(haystack[i].to_int().unsafe_to_char())
      i += 1
    }
  }
  buf.to_string()
}

///|
/// Validate that an uploaded image strictly conforms to JPG/PNG/GIF/WebP whitelist,
/// rejects SVG/HTML/disguised scripts, and verifies file magic bytes.
pub fn validate_wiki_image_upload(
  filename : String,
  content_type : String,
  data : Bytes,
) -> @plugin_kit.ValidatedUpload raise @plugin_kit.ApiFail {
  match
    @plugin_kit.validate_upload(
      filename,
      content_type,
      data,
      allowed_exts=allowed_image_exts,
      max_bytes=MAX_IMAGE_UPLOAD_BYTES,
    ) {
    Ok(v) => v
    Err(err) => raise err
  }
}

///|
/// Convert Markdown to searchable plain text by stripping callout fences (`:::tip` / `:::`),
/// syntax punctuation, and code fences.
pub fn markdown_to_plain_text(md : String) -> String {
  let buf = StringBuilder()
  let mut prev_space = true
  for raw_line in md.split("\n") {
    let trimmed = raw_line.trim()
    // Strip callout container fence lines (`:::`, `:::tip`, `:::danger`, `:::info`, `:::warning`, etc.)
    if trimmed.has_prefix(":::") {
      if !prev_space {
        buf.write_char(' ')
        prev_space = true
      }
      continue
    }
    for ch in raw_line {
      match ch {
        '#' | '*' | '_' | '`' | '~' | '>' | '|' | '[' | ']' | '(' | ')' => {
          if !prev_space {
            buf.write_char(' ')
            prev_space = true
          }
        }
        '\r' | '\n' | '\t' | ' ' => {
          if !prev_space {
            buf.write_char(' ')
            prev_space = true
          }
        }
        _ => {
          buf.write_char(ch)
          prev_space = false
        }
      }
    }
    if !prev_space {
      buf.write_char(' ')
      prev_space = true
    }
  }
  buf.to_string().trim().to_owned()
}

///|
fn is_ascii_alnum(ch : Char) -> Bool {
  (ch >= 'a' && ch <= 'z') ||
  (ch >= 'A' && ch <= 'Z') ||
  (ch >= '0' && ch <= '9')
}

///|
fn is_cjk(ch : Char) -> Bool {
  let code = ch.to_int()
  (code >= 0x4E00 && code <= 0x9FFF) ||
  (code >= 0x3400 && code <= 0x4DBF) ||
  (code >= 0xF900 && code <= 0xFAFF)
}

///|
/// Extract normalized search tokens (lowercased ASCII words + CJK unigrams & bigrams).
pub fn tokenize_search_text(text : String) -> Array[String] {
  let tokens : Array[String] = []
  let word_buf = StringBuilder()
  let cjk_run : Array[Char] = []

  fn flush_word() {
    let w = word_buf.to_string().to_lower()
    if w.length() >= 1 {
      tokens.push(w)
    }
    word_buf.reset()
  }

  fn flush_cjk() {
    let len = cjk_run.length()
    for i in 0..<len {
      let s1 = StringBuilder()
      s1.write_char(cjk_run[i])
      tokens.push(s1.to_string())
      if i + 1 < len {
        let s2 = StringBuilder()
        s2.write_char(cjk_run[i])
        s2.write_char(cjk_run[i + 1])
        tokens.push(s2.to_string())
      }
    }
    cjk_run.clear()
  }

  for ch in text {
    if is_ascii_alnum(ch) {
      flush_cjk()
      word_buf.write_char(ch)
    } else if is_cjk(ch) {
      flush_word()
      cjk_run.push(ch)
    } else {
      flush_word()
      flush_cjk()
    }
  }
  flush_word()
  flush_cjk()
  tokens
}

///|
/// Extract query tokens for inverted-index lookup:
/// - ASCII words: lowercased whole word
/// - CJK run of length 1: the single character
/// - CJK run of length >= 2: bigrams only (prevents spurious single-char hits like "化" matching "结构化")
pub fn tokenize_query_for_index(query : String) -> Array[String] {
  let tokens : Array[String] = []
  let word_buf = StringBuilder()
  let cjk_run : Array[Char] = []

  fn flush_word() {
    let w = word_buf.to_string().to_lower()
    if w.length() >= 1 {
      tokens.push(w)
    }
    word_buf.reset()
  }

  fn flush_cjk() {
    let len = cjk_run.length()
    if len == 1 {
      let s1 = StringBuilder()
      s1.write_char(cjk_run[0])
      tokens.push(s1.to_string())
    } else if len >= 2 {
      for i in 0..<(len - 1) {
        let s2 = StringBuilder()
        s2.write_char(cjk_run[i])
        s2.write_char(cjk_run[i + 1])
        tokens.push(s2.to_string())
      }
    }
    cjk_run.clear()
  }

  for ch in query {
    if is_ascii_alnum(ch) {
      flush_cjk()
      word_buf.write_char(ch)
    } else if is_cjk(ch) {
      flush_word()
      cjk_run.push(ch)
    } else {
      flush_word()
      flush_cjk()
    }
  }
  flush_word()
  flush_cjk()
  tokens
}

///|
/// Extract query terms (deduplicated lowercase substrings split by whitespace).
pub fn split_query_terms(query : String) -> Array[String] {
  let terms : Array[String] = []
  let seen : Map[String, Bool] = Map([])
  for part in query.trim().to_owned().split(" ") {
    let t = part.to_owned().trim().to_owned().to_lower()
    if t != "" && !seen.contains(t) {
      seen[t] = true
      terms.push(t)
    }
  }
  terms
}

///|
/// Build a clean excerpt snippet around the first matching query term in plain text.
pub fn build_search_snippet(
  title : String,
  summary : String,
  body_md : String,
  query : String,
) -> String {
  let plain = markdown_to_plain_text(body_md)
  let source = if plain != "" {
    plain
  } else if summary != "" {
    summary
  } else {
    title
  }
  let terms = split_query_terms(query)
  if source == "" {
    return ""
  }
  let lower = source.to_lower()
  let mut match_pos = -1
  for term in terms {
    match lower.find(term) {
      Some(idx) => {
        match_pos = idx
        break
      }
      None => ()
    }
  }
  let total = source.length()
  if total <= 140 {
    return source
  }
  let mut start = if match_pos > 40 { match_pos - 40 } else { 0 }
  let mut end = if start + 140 < total { start + 140 } else { total }
  // Avoid splitting UTF-16 surrogate pairs
  if start > 0 && start < total {
    let cu = source[start].to_int()
    if cu >= 0xDC00 && cu <= 0xDFFF {
      start += 1
    }
  }
  if end > start && end < total {
    let cu = source[end].to_int()
    if cu >= 0xDC00 && cu <= 0xDFFF {
      end -= 1
    }
  }
  let slice = source[start:end].to_owned()
  let prefix = if start > 0 { "..." } else { "" }
  let suffix = if end < total { "..." } else { "" }
  prefix + slice + suffix
}

///|
/// Build an FTS5 MATCH query string safely (quoting each term so syntax chars don't crash FTS5).
pub fn build_fts5_match_query(query : String) -> String {
  let terms = split_query_terms(query)
  if terms.is_empty() {
    return ""
  }
  let parts : Array[String] = []
  for t in terms {
    let safe = t.replace_all(old="\"", new="")
    if safe != "" {
      parts.push("\"\{safe}\"*")
    }
  }
  parts.join(" OR ")
}
