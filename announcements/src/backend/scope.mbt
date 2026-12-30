///|
/// Organization-tree scope expansion, audience matching, user deduplication,
/// and strict upload security validation.

///|
/// Recursively expand selected department IDs to include all sub-departments
/// when `include_sub_departments` is true.
pub fn expand_department_ids(
  selected_ids : Array[Int32],
  all_departments : Array[DepartmentLite],
  include_sub_departments : Bool,
) -> Array[Int32] {
  let valid_selected : Array[Int32] = []
  let seen_sel : Map[Int32, Bool] = Map([])
  for id in selected_ids {
    if id > 0 && !seen_sel.contains(id) {
      seen_sel[id] = true
      valid_selected.push(id)
    }
  }
  if !include_sub_departments || valid_selected.is_empty() {
    return valid_selected
  }

  let children_map : Map[Int32, Array[Int32]] = Map([])
  for dept in all_departments {
    if dept.id <= 0 {
      continue
    }
    let pid = dept.parent_id
    if pid > 0 {
      match children_map.get(pid) {
        Some(list) => list.push(dept.id)
        None => children_map[pid] = [dept.id]
      }
    }
  }

  let visited : Map[Int32, Bool] = Map([])
  let out : Array[Int32] = []
  let queue : Array[Int32] = []
  for id in valid_selected {
    queue.push(id)
  }
  let mut head = 0
  while head < queue.length() {
    let current = queue[head]
    head += 1
    if visited.contains(current) {
      continue
    }
    visited[current] = true
    out.push(current)
    if children_map.get(current) is Some(children) {
      for child_id in children {
        if !visited.contains(child_id) {
          queue.push(child_id)
        }
      }
    }
  }
  out
}

///|
/// Determine whether `user_id` is within the announcement's audience scope.
/// Rules (100% aligned with v0.1.0 `scope.ts`):
/// - Author is always in scope (admin override handled by caller);
/// - `scope_type == "all"` -> everyone;
/// - `scope_type == "users"` -> user in `scope_user_ids` or `target_user_ids`;
/// - `scope_type == "departments"` -> user in `target_user_ids` OR any of
///   `user_department_ids` hits the expanded department set.
pub fn is_user_in_announcement_scope(
  announcement : Announcement,
  user_id : Int32,
  user_department_ids~ : Array[Int32] = [],
  all_departments~ : Array[DepartmentLite] = [],
) -> Bool {
  if announcement.author_id == user_id {
    return true
  }
  if announcement.scope_type == "all" {
    return true
  }
  if announcement.scope_type == "users" {
    if announcement.scope_user_ids.contains(user_id) {
      return true
    }
    if announcement.target_user_ids.contains(user_id) {
      return true
    }
    return false
  }
  if announcement.scope_type == "departments" {
    if announcement.target_user_ids.contains(user_id) {
      return true
    }
    if user_department_ids.is_empty() {
      return false
    }
    let expanded = expand_department_ids(
      announcement.scope_department_ids,
      all_departments,
      announcement.include_sub_departments,
    )
    let expanded_set : Map[Int32, Bool] = Map([])
    for did in expanded {
      expanded_set[did] = true
    }
    for udept in user_department_ids {
      if expanded_set.contains(udept) {
        return true
      }
    }
    return false
  }
  false
}

///|
/// Deduplicate users by positive `userid` while normalizing missing nicknames.
pub fn dedupe_users(users : Array[UserLite]) -> Array[UserLite] {
  let seen : Map[Int32, Bool] = Map([])
  let out : Array[UserLite] = []
  for u in users {
    if u.userid <= 0 || seen.contains(u.userid) {
      continue
    }
    seen[u.userid] = true
    let nick = u.nickname.trim().to_owned()
    out.push({
      userid: u.userid,
      nickname: if nick == "" { "用户#\{u.userid}" } else { nick },
      email: u.email,
      avatar: u.avatar,
    })
  }
  out
}

///|
/// Extra dangerous extensions blocked in addition to `@plugin_kit.validate_upload`.
fn is_extra_dangerous_ext(ext : String) -> Bool {
  match ext {
    ".shtml"
    | ".jsx"
    | ".ts"
    | ".tsx"
    | ".phar"
    | ".jspx"
    | ".com"
    | ".bash"
    | ".zsh"
    | ".vbs"
    | ".jar"
    | ".so"
    | ".msi"
    | ".scr"
    | ".reg" => true
    _ => false
  }
}

///|
/// Validate an uploaded announcement attachment:
/// - Rejects empty files (400) and files > 30MB (413)
/// - Delegates to `@plugin_kit.validate_upload` (blocks `.svg/.html/.js/.php/.exe`,
///   dangerous MIME types, disguised `<script>/<svg>/<?php` payloads in first 1024 bytes,
///   and verifies magic bytes for `.pdf/.png/.jpg/.webp/.gif`)
/// - Also blocks extra script/binary extensions from v0.1.0 (`is_extra_dangerous_ext`)
pub fn validate_announcement_upload(
  filename : String,
  content_type : String,
  data : Bytes,
  max_bytes~ : Int = MAX_UPLOAD_BYTES,
) -> @plugin_kit.ValidatedUpload raise @plugin_kit.ApiFail {
  if data.length() == 0 {
    raise @plugin_kit.BadRequest("UPLOAD_REJECTED", "文件内容为空")
  }
  match
    @plugin_kit.validate_upload(filename, content_type, data, max_bytes~) {
    Err(err) => raise err
    Ok(v) => {
      if is_extra_dangerous_ext(v.ext) {
        raise @plugin_kit.BadRequest(
          "DANGEROUS_EXTENSION",
          "为防范安全风险，禁止上传 \{v.ext} 类型文件",
        )
      }
      v
    }
  }
}

///|
/// Validate that an attachment ID or public token contains only safe identifier characters.
pub fn is_safe_id_token(s : String) -> Bool {
  if s == "" || s.length() > 128 {
    return false
  }
  for ch in s {
    let ok = (ch >= 'a' && ch <= 'z') ||
      (ch >= 'A' && ch <= 'Z') ||
      (ch >= '0' && ch <= '9') ||
      ch == '_' ||
      ch == '-'
    if !ok {
      return false
    }
  }
  true
}
