///|
/// Automatic entity change log generation & task-chat notification filtering
/// (100% compatible with original src/lib/changelog.ts).

///|
pub(all) struct ChangeLogResult {
  changed : Array[String]
  content : String
}

///|
fn show_opt_str(v : String?) -> String {
  match v {
    Some(s) if s != "" => s
    _ => "空"
  }
}

///|
fn show_opt_double(v : Double?) -> String {
  match v {
    Some(d) =>
      if d == d.to_int64().to_double() {
        d.to_int64().to_string()
      } else {
        d.to_string()
      }
    None => "空"
  }
}

///|
fn show_option_label(labels : Map[String, String], v : String) -> String {
  if v == "" {
    "空"
  } else {
    labels.get(v).unwrap_or(v)
  }
}

///|
async fn format_owner_name(
  app : AppState,
  owner_id : Int32,
  token : String?,
) -> String {
  let users = app.resolve_users([owner_id], token)
  match users.get(owner_id) {
    Some(u) => u.nickname
    None => "用户#\{owner_id}"
  }
}

///|
pub async fn log_customer_changes(
  app : AppState,
  before : Customer,
  after : Customer,
  user_id : Int32,
  token : String?,
) -> ChangeLogResult? {
  let labels = app.store.option_label_map("customer_status")
  let parts : Array[String] = []
  let changed : Array[String] = []
  let mut next_follow_at : String? = None

  if before.name != after.name {
    parts.push("名称：\{before.name} → \{after.name}")
    changed.push("name")
  }
  if show_opt_str(before.company) != show_opt_str(after.company) {
    parts.push(
      "公司：\{show_opt_str(before.company)} → \{show_opt_str(after.company)}",
    )
    changed.push("company")
  }
  if before.status != after.status {
    let bs = show_option_label(labels, before.status)
    let as_ = show_option_label(labels, after.status)
    parts.push("状态：\{bs} → \{as_}")
    changed.push("status")
  }
  if show_opt_str(before.source) != show_opt_str(after.source) {
    parts.push(
      "来源：\{show_opt_str(before.source)} → \{show_opt_str(after.source)}",
    )
    changed.push("source")
  }
  if show_opt_str(before.tags) != show_opt_str(after.tags) {
    parts.push("标签：\{show_opt_str(before.tags)} → \{show_opt_str(after.tags)}")
    changed.push("tags")
  }
  if show_opt_str(before.note) != show_opt_str(after.note) {
    parts.push("备注：\{show_opt_str(before.note)} → \{show_opt_str(after.note)}")
    changed.push("note")
  }
  if before.owner_id != after.owner_id {
    let bs = format_owner_name(app, before.owner_id, token)
    let as_ = format_owner_name(app, after.owner_id, token)
    parts.push("负责人：\{bs} → \{as_}")
    changed.push("owner_id")
  }
  if show_opt_str(before.next_follow_at) != show_opt_str(after.next_follow_at) {
    parts.push(
      "下次跟进时间：\{show_opt_str(before.next_follow_at)} → \{show_opt_str(after.next_follow_at)}",
    )
    changed.push("next_follow_at")
    next_follow_at = match after.next_follow_at {
      Some(s) if s != "" =>
        Some(if s.length() > 10 { s[:10].to_owned() } else { s })
      _ => None
    }
  }

  if parts.is_empty() {
    return None
  }
  let content = "【修改客户信息】\{parts.join("；")}"
  app.store.insert_changelog_follow_up(
    before.id,
    None,
    content,
    user_id,
    next_follow_at,
  )
  Some({ changed, content })
}

///|
pub async fn log_opportunity_changes(
  app : AppState,
  before : Opportunity,
  after : Opportunity,
  user_id : Int32,
  token : String?,
) -> ChangeLogResult? {
  let labels = app.store.option_label_map("opportunity_stage")
  let parts : Array[String] = []
  let changed : Array[String] = []
  let mut next_follow_at : String? = None

  if before.title != after.title {
    parts.push("标题：\{before.title} → \{after.title}")
    changed.push("title")
  }
  if before.stage != after.stage {
    let bs = show_option_label(labels, before.stage)
    let as_ = show_option_label(labels, after.stage)
    parts.push("阶段：\{bs} → \{as_}")
    changed.push("stage")
  }
  if before.status != after.status {
    let bs = opportunity_status_label(before.status)
    let as_ = opportunity_status_label(after.status)
    parts.push("状态：\{bs} → \{as_}")
    changed.push("status")
  }
  if before.owner_id != after.owner_id {
    let bs = format_owner_name(app, before.owner_id, token)
    let as_ = format_owner_name(app, after.owner_id, token)
    parts.push("负责人：\{bs} → \{as_}")
    changed.push("owner_id")
  }
  if show_opt_double(before.amount) != show_opt_double(after.amount) {
    parts.push(
      "金额：\{show_opt_double(before.amount)} → \{show_opt_double(after.amount)}",
    )
    changed.push("amount")
  }
  if show_opt_str(before.expected_close_at) !=
    show_opt_str(after.expected_close_at) {
    parts.push(
      "预计成交时间：\{show_opt_str(before.expected_close_at)} → \{show_opt_str(after.expected_close_at)}",
    )
    changed.push("expected_close_at")
  }
  if show_opt_str(before.lost_reason) != show_opt_str(after.lost_reason) {
    parts.push(
      "输单原因：\{show_opt_str(before.lost_reason)} → \{show_opt_str(after.lost_reason)}",
    )
    changed.push("lost_reason")
  }
  if show_opt_str(before.next_follow_at) != show_opt_str(after.next_follow_at) {
    parts.push(
      "下次跟进时间：\{show_opt_str(before.next_follow_at)} → \{show_opt_str(after.next_follow_at)}",
    )
    changed.push("next_follow_at")
    next_follow_at = match after.next_follow_at {
      Some(s) if s != "" =>
        Some(if s.length() > 10 { s[:10].to_owned() } else { s })
      _ => None
    }
  }

  if parts.is_empty() {
    return None
  }
  let content = "【修改商机信息】\{parts.join("；")}"
  app.store.insert_changelog_follow_up(
    before.customer_id,
    Some(before.id),
    content,
    user_id,
    next_follow_at,
  )
  Some({ changed, content })
}

///|
pub fn should_notify(entity : String, changed : Array[String]) -> Bool {
  let allow : Array[String] = if entity == "customer" {
    ["status", "owner_id", "next_follow_at"]
  } else {
    [
      "stage", "status", "owner_id", "amount", "expected_close_at", "next_follow_at",
    ]
  }
  for k in changed {
    if allow.contains(k) {
      return true
    }
  }
  false
}
