///|
/// Federated unified search (`GET /api/unified-search`) for Shortlinks & Dynamic Live QR (contract §1.5).
/// Searches both short links (`mode = "redirect"`, including direct, device routing, and A/B split)
/// and dynamic live QR codes (`mode = "live_qr"`, including landing cards).
///
/// Visibility scope:
/// - Requires strict authentication (`Authorization: Bearer <token>`).
/// - All authenticated workspace members have read visibility across workspace links (matching
///   `GET /api/links` and `GET /api/links/:id`), while write operations remain guarded by
///   `can_manage_link`.
/// - Passcode hashes (`passcode_hash`) are never indexed or exposed.

///|
priv struct UnifiedSearchCandidate {
  score : Int
  updated_at : String
  id : String
  json : Json
}

///|
fn parse_search_non_neg_int(raw : String, default_val : Int) -> Int {
  let s = raw.trim().to_owned()
  if s.is_empty() {
    return default_val
  }
  let mut acc = 0
  for ch in s {
    let code = ch.to_int()
    if code < 48 || code > 57 {
      return default_val
    }
    acc = acc * 10 + (code - 48)
    if acc > 100000 {
      return 100000
    }
  }
  acc
}

///|
fn truncate_search_plain(raw : String, max_chars : Int) -> String {
  let clean = raw.trim().to_owned()
  let buf = StringBuilder()
  let mut count = 0
  let mut prev_space = false
  for ch in clean {
    let c = if ch == '\n' || ch == '\r' || ch == '\t' { ' ' } else { ch }
    if c == ' ' {
      if prev_space {
        continue
      }
      prev_space = true
    } else {
      prev_space = false
    }
    if count >= max_chars {
      buf.write_string("…")
      break
    }
    buf.write_char(c)
    count += 1
  }
  buf.to_string().trim().to_owned()
}

///|
fn format_search_activity(iso : String) -> String {
  let s = iso.trim().to_owned()
  if s == "" {
    return ""
  }
  let buf = StringBuilder()
  let mut n = 0
  for ch in s {
    if n >= 19 {
      break
    }
    if ch == 'T' {
      buf.write_char(' ')
    } else if ch == 'Z' {
      break
    } else {
      buf.write_char(ch)
    }
    n += 1
  }
  buf.to_string()
}

///|
fn split_search_tokens(term : String) -> Array[String] {
  let tokens : Array[String] = []
  let buf = StringBuilder()
  for ch in term.to_lower() {
    if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' || ch == '　' {
      let tok = buf.to_string()
      if tok != "" {
        tokens.push(tok)
        buf.reset()
      }
    } else {
      buf.write_char(ch)
    }
  }
  let last = buf.to_string()
  if last != "" {
    tokens.push(last)
  }
  tokens
}

///|
fn all_search_tokens_match(haystack : String, tokens : Array[String]) -> Bool {
  if tokens.is_empty() {
    return false
  }
  for tok in tokens {
    if !haystack.contains(tok) {
      return false
    }
  }
  true
}

///|
fn join_non_empty_parts(parts : Array[String], sep : String) -> String {
  let buf = StringBuilder()
  let mut first = true
  for p in parts {
    let t = p.trim().to_owned()
    if t == "" {
      continue
    }
    if !first {
      buf.write_string(sep)
    }
    buf.write_string(t)
    first = false
  }
  buf.to_string()
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(name)
  m["tone"] = Json::string(tone)
  Json::object(m)
}

///|
fn link_status_search_meta(status : String) -> (String, String, String) {
  match status {
    "active" => ("运行中", "Active", "success")
    "scheduled" => ("待生效", "Scheduled", "info")
    "expired" => ("已过期", "Expired", "warning")
    "limit_reached" => ("已达上限", "Limit Reached", "danger")
    "disabled" => ("已停用", "Disabled", "muted")
    other => (other, other, "muted")
  }
}

///|
fn can_view_link(user : AuthUser, _link : ShortLinkRecord) -> Bool {
  user.userid > 0 || user.is_admin
}

///|
/// Unified federated search across short links and live QR codes.
pub fn Store::unified_search(
  self : Store,
  user : AuthUser,
  term : String,
  limit~ : Int = 10,
  cursor~ : Int = 0,
  is_en~ : Bool = false,
) -> Json raise @plugin_kit.ApiFail {
  let clamped_limit = if limit < 1 {
    1
  } else if limit > 50 {
    50
  } else {
    limit
  }
  let offset = if cursor < 0 { 0 } else { cursor }
  let clean_term = term.trim().to_owned()

  if clean_term == "" {
    let empty : Map[String, Json] = Map([])
    empty["entries"] = Json::array([])
    empty["isPaginated"] = Json::boolean(false)
    empty["cursor"] = Json::null()
    return Json::object(empty)
  }

  let tokens = split_search_tokens(clean_term)
  let kw_lower = clean_term.to_lower()
  let now_ms = @plugin_kit.now_ms()
  let all_links = self.list_links()
  let candidates : Array[UnifiedSearchCandidate] = []

  for link in all_links {
    if !can_view_link(user, link) {
      continue
    }
    let status = compute_link_status(link, now_ms)
    let (st_zh, st_en, st_tone) = link_status_search_meta(status)

    let mode_keywords = if link.mode == "live_qr" {
      "live_qr live qr 活码 二维码"
    } else {
      "redirect short link shortlink 短链 短链接"
    }
    let routing_keywords = if link.routing_mode == "device" {
      "device routing 设备分流 ios android desktop"
    } else if link.routing_mode == "ab_split" {
      "ab_split a/b 分流 权重 测试"
    } else {
      "direct"
    }

    let hay_buf = StringBuilder()
    hay_buf.write_string(link.title)
    hay_buf.write_char(' ')
    hay_buf.write_string(link.code)
    hay_buf.write_char(' ')
    hay_buf.write_string("/r/")
    hay_buf.write_string(link.code)
    hay_buf.write_char(' ')
    hay_buf.write_string(link.target_url)
    hay_buf.write_char(' ')
    hay_buf.write_string(link.group_name)
    hay_buf.write_char(' ')
    hay_buf.write_string(link.note)
    hay_buf.write_char(' ')
    hay_buf.write_string(link.announcement)
    hay_buf.write_char(' ')
    hay_buf.write_string(link.qr_style.label_text)
    hay_buf.write_char(' ')
    hay_buf.write_string(link.created_by_name)
    hay_buf.write_char(' ')
    hay_buf.write_string(mode_keywords)
    hay_buf.write_char(' ')
    hay_buf.write_string(routing_keywords)
    hay_buf.write_char(' ')
    hay_buf.write_string(status)
    hay_buf.write_char(' ')
    hay_buf.write_string(st_zh)
    hay_buf.write_char(' ')
    hay_buf.write_string(st_en)
    hay_buf.write_char(' ')
    hay_buf.write_string(link.device_rules.ios)
    hay_buf.write_char(' ')
    hay_buf.write_string(link.device_rules.android)
    hay_buf.write_char(' ')
    hay_buf.write_string(link.device_rules.desktop)

    let mut tag_hit = false
    for tg in link.tags {
      hay_buf.write_char(' ')
      hay_buf.write_string(tg)
      if tg.to_lower().contains(kw_lower) {
        tag_hit = true
      }
    }

    let mut sub_item_hit = false
    let variant_labels : Array[String] = []
    for v in link.ab_variants {
      hay_buf.write_char(' ')
      hay_buf.write_string(v.label)
      hay_buf.write_char(' ')
      hay_buf.write_string(v.target_url)
      if v.label != "" {
        variant_labels.push(v.label)
      }
      if v.label.to_lower().contains(kw_lower) ||
        v.target_url.to_lower().contains(kw_lower) {
        sub_item_hit = true
      }
    }

    let live_labels : Array[String] = []
    for it in link.live_items {
      hay_buf.write_char(' ')
      hay_buf.write_string(it.label)
      hay_buf.write_char(' ')
      hay_buf.write_string(it.subtitle)
      hay_buf.write_char(' ')
      hay_buf.write_string(it.target_url)
      hay_buf.write_char(' ')
      hay_buf.write_string(it.cta_text)
      if it.enabled && it.label != "" && live_labels.length() < 3 {
        live_labels.push(it.label)
      }
      if it.label.to_lower().contains(kw_lower) ||
        it.subtitle.to_lower().contains(kw_lower) ||
        it.target_url.to_lower().contains(kw_lower) {
        sub_item_hit = true
      }
    }

    let hay = hay_buf.to_string().to_lower()
    if !all_search_tokens_match(hay, tokens) {
      continue
    }

    let code_lower = link.code.to_lower()
    let title_lower = link.title.to_lower()
    let mut score = 45
    if code_lower == kw_lower || title_lower == kw_lower {
      score = 100
    } else if code_lower.contains(kw_lower) {
      score = 90
    } else if title_lower.contains(kw_lower) {
      score = 80
    } else if link.group_name.to_lower().contains(kw_lower) || tag_hit {
      score = 70
    } else if link.target_url.to_lower().contains(kw_lower) ||
      link.device_rules.ios.to_lower().contains(kw_lower) ||
      link.device_rules.android.to_lower().contains(kw_lower) ||
      link.device_rules.desktop.to_lower().contains(kw_lower) ||
      sub_item_hit {
      score = 60
    }
    if status == "active" {
      score += 5
    }

    let title = if link.title.trim().to_owned() != "" {
      link.title.trim().to_owned()
    } else {
      "/r/\{link.code}"
    }

    let desc_parts : Array[String] = ["/r/\{link.code}"]
    if link.mode == "live_qr" {
      if live_labels.length() > 0 {
        desc_parts.push(live_labels.join(" / "))
      } else if link.announcement != "" {
        desc_parts.push(link.announcement)
      }
      if link.note != "" {
        desc_parts.push(link.note)
      }
    } else {
      if link.routing_mode == "ab_split" && variant_labels.length() > 0 {
        desc_parts.push(variant_labels.join(" / "))
      }
      if link.target_url != "" {
        desc_parts.push(link.target_url)
      }
      if link.note != "" {
        desc_parts.push(link.note)
      }
    }
    let desc = truncate_search_plain(join_non_empty_parts(desc_parts, " · "), 160)

    let tags : Array[Json] = []
    let kind_label = if link.mode == "live_qr" {
      if is_en { "Live QR" } else { "活码" }
    } else {
      if is_en { "Short Link" } else { "短链" }
    }
    tags.push(make_search_tag(kind_label, "info"))
    tags.push(make_search_tag(if is_en { st_en } else { st_zh }, st_tone))
    if link.enabled && link.health_status == "broken" {
      tags.push(
        make_search_tag(if is_en { "Broken" } else { "目标异常" }, "danger"),
      )
    } else if link.group_name != "" {
      tags.push(make_search_tag(link.group_name, "muted"))
    } else if link.tags.length() > 0 {
      tags.push(make_search_tag(link.tags[0], "muted"))
    }

    let open_q : Map[String, Json] = Map([])
    open_q["tab"] = Json::string("links")
    open_q["link_id"] = Json::string(link.id)
    open_q["code"] = Json::string(link.code)
    let open_obj : Map[String, Json] = Map([])
    open_obj["key"] = Json::string("home")
    open_obj["query"] = Json::object(open_q)

    let entry_id = if link.mode == "live_qr" {
      "live_qr:\{link.id}"
    } else {
      "link:\{link.id}"
    }
    let activity_raw = if link.updated_at != "" {
      link.updated_at
    } else {
      link.created_at
    }

    let entry : Map[String, Json] = Map([])
    entry["id"] = Json::string(entry_id)
    entry["title"] = Json::string(title)
    entry["desc"] = Json::string(desc)
    entry["activity"] = Json::string(format_search_activity(activity_raw))
    entry["icon"] = Json::string("")
    entry["tags"] = Json::array(tags)
    entry["open"] = Json::object(open_obj)

    candidates.push({
      score,
      updated_at: activity_raw,
      id: entry_id,
      json: Json::object(entry),
    })
  }

  candidates.sort_by(fn(a, b) {
    if a.score != b.score {
      b.score - a.score
    } else {
      let ts_cmp = b.updated_at.compare(a.updated_at)
      if ts_cmp != 0 {
        ts_cmp
      } else {
        a.id.compare(b.id)
      }
    }
  })

  let total = candidates.length()
  let entries : Array[Json] = []
  let end_idx = if offset + clamped_limit < total {
    offset + clamped_limit
  } else {
    total
  }
  if offset < total {
    for i = offset; i < end_idx; i = i + 1 {
      entries.push(candidates[i].json)
    }
  }
  let has_more = entries.length() > 0 && offset + clamped_limit < total

  let res : Map[String, Json] = Map([])
  res["entries"] = Json::array(entries)
  res["isPaginated"] = Json::boolean(has_more)
  res["cursor"] = if has_more {
    Json::string((offset + clamped_limit).to_string())
  } else {
    Json::null()
  }
  Json::object(res)
}
