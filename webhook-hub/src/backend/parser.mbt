///|
/// Webhook body parser (JSON + application/x-www-form-urlencoded), dot-path reader,
/// and all 10 built-in provider normalizers (GitHub, GitLab, Gitea, Sentry, Prometheus,
/// Jenkins, Aliyun Yunxiao/Coding, Aliyun CMS, Tencent Cloud Monitor, Generic JSON).

///|
fn truncate_str(s : String, max_chars : Int) -> String {
  if max_chars <= 0 {
    return ""
  }
  let buf = StringBuilder()
  let mut count = 0
  for ch in s {
    if count >= max_chars {
      break
    }
    buf.write_char(ch)
    count += 1
  }
  buf.to_string()
}

///|
fn first_line(s : String) -> String {
  match s.find("\n") {
    Some(idx) => s[:idx].to_owned().trim().to_owned()
    None => s.trim().to_owned()
  }
}

///|
fn as_obj(val : Json?) -> Map[String, Json] {
  match val {
    Some(Object(m)) => m
    _ => Map([])
  }
}

///|
fn as_arr(val : Json?) -> Array[Json] {
  match val {
    Some(Array(a)) => a
    _ => []
  }
}

///|
fn as_str(val : Json?, fallback~ : String = "") -> String {
  match val {
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" { fallback } else { t }
    }
    Some(Number(n, ..)) => {
      let i = n.to_int()
      if i.to_double() == n {
        i.to_string()
      } else {
        n.to_string()
      }
    }
    Some(True) => "true"
    Some(False) => "false"
    _ => fallback
  }
}

///|
fn as_bool(val : Json?) -> Bool {
  match val {
    Some(True) => true
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let t = s.trim().to_owned()
      t != "" && t != "false" && t != "0"
    }
    _ => false
  }
}

///|
fn first_non_empty(candidates : Array[String], fallback~ : String = "") -> String {
  for c in candidates {
    let t = c.trim().to_owned()
    if t != "" {
      return t
    }
  }
  fallback
}

///|
fn join_non_empty(parts : Array[String], sep : String) -> String {
  let buf = StringBuilder()
  let mut first = true
  for p in parts {
    if p != "" {
      if !first {
        buf.write_string(sep)
      }
      buf.write_string(p)
      first = false
    }
  }
  buf.to_string()
}

///|
fn strip_ref_prefix(ref_str : String) -> String {
  if ref_str.has_prefix("refs/heads/") {
    ref_str[11:].to_owned()
  } else if ref_str.has_prefix("refs/tags/") {
    ref_str[10:].to_owned()
  } else {
    ref_str
  }
}

///|
/// Dot-path & array-index accessor (e.g. `repository.full_name`, `alerts.0.labels.severity`, `$.alerts[0].status`).
pub fn get_by_path(obj : Json, path_str : String) -> Json? {
  let mut cleaned = path_str.trim().to_owned()
  if cleaned == "" {
    return None
  }
  if cleaned.has_prefix("$.") {
    cleaned = cleaned[2:].to_owned()
  }
  // Convert `[123]` to `.123`
  let norm_buf = StringBuilder()
  let mut i = 0
  while i < cleaned.length() {
    let ch = cleaned[i]
    if ch == '[' {
      norm_buf.write_char('.')
    } else if ch == ']' {
      ()
    } else {
      norm_buf.write_char(ch.unsafe_to_char())
    }
    i += 1
  }
  let normalized = norm_buf.to_string()
  let mut curr : Json = obj
  for seg in normalized.split(".") {
    let part = seg.to_owned()
    if part == "" {
      continue
    }
    match curr {
      Array(arr) => {
        let idx = @string.parse_int(part) catch { _ => return None }
        if idx < 0 || idx >= arr.length() {
          return None
        }
        curr = arr[idx]
      }
      Object(m) =>
        match m.get(part) {
          Some(next) => curr = next
          None => return None
        }
      _ => return None
    }
  }
  Some(curr)
}

///|
/// Parse either JSON or `application/x-www-form-urlencoded` webhook body (used by Aliyun CMS).
pub fn parse_webhook_body(
  raw_body : String,
  content_type~ : String = "",
) -> Result[Json, String] {
  let trimmed = raw_body.trim().to_owned()
  if trimmed == "" {
    return Ok(Json::object(Map([])))
  }
  let ct = content_type.to_lower()
  let looks_form = ct.contains("application/x-www-form-urlencoded") ||
    (!trimmed.has_prefix("{") && !trimmed.has_prefix("[") && trimmed.contains("="))

  if looks_form {
    let obj : Map[String, Json] = Map([])
    let mut count = 0
    for pair in trimmed.split("&") {
      let s = pair.to_owned()
      if s == "" {
        continue
      }
      match s.find("=") {
        Some(eq) => {
          let k = @plugin_kit.url_decode(s[:eq].to_owned(), plus_as_space=true)
          let v = @plugin_kit.url_decode(
            s[eq + 1:].to_owned(),
            plus_as_space=true,
          )
          obj[k] = Json::string(v)
          count += 1
        }
        None => {
          let k = @plugin_kit.url_decode(s, plus_as_space=true)
          obj[k] = Json::string("")
          count += 1
        }
      }
    }
    if count > 0 {
      return Ok(Json::object(obj))
    }
  }

  let parsed = @json.parse(trimmed) catch {
    _ => return Err("请求体不是合法的 JSON 或表单编码格式")
  }
  Ok(parsed)
}

///|
fn parse_github(
  payload : Map[String, Json],
  headers : Map[String, String],
  now_iso : String,
) -> NormalizedEvent {
  let header_event = get_header_ci(headers, "x-github-event").unwrap_or("")
  let action = as_str(payload.get("action"))
  let repo_obj = as_obj(payload.get("repository"))
  let repo = first_non_empty(
    [as_str(repo_obj.get("full_name")), as_str(repo_obj.get("name"))],
    fallback="unknown/repo",
  )
  let sender = as_str(as_obj(payload.get("sender")).get("login"))

  let event = if header_event != "" {
    header_event
  } else if payload.get("pull_request") is Some(_) {
    "pull_request"
  } else if payload.get("issue") is Some(_) {
    "issues"
  } else if payload.get("release") is Some(_) {
    "release"
  } else if payload.get("workflow_run") is Some(_) {
    "workflow_run"
  } else if payload.get("commits") is Some(_) || payload.get("ref") is Some(_) {
    "push"
  } else {
    "unknown"
  }
  let full_event = if action != "" { "\{event}.\{action}" } else { event }

  if event == "push" {
    let branch = strip_ref_prefix(as_str(payload.get("ref")))
    let commits = as_arr(payload.get("commits"))
    let head_commit = as_obj(payload.get("head_commit"))
    let head_msg = first_line(as_str(head_commit.get("message")))
    let actor = first_non_empty(
      [as_str(as_obj(payload.get("pusher")).get("name")), sender],
      fallback="unknown",
    )
    let title = if head_msg != "" {
      head_msg
    } else {
      let b = if branch != "" { branch } else { "repository" }
      "Push to \{b}"
    }
    let summary = if commits.length() > 0 {
      let m = if head_msg != "" { head_msg } else { "(无提交说明)" }
      "共推送 \{commits.length()} 个提交：\{m}"
    } else if head_msg != "" {
      head_msg
    } else {
      "推送至分支 \{branch}"
    }
    let extra : Map[String, Json] = Map([])
    extra["commitCount"] = Json::number(commits.length().to_double())
    return {
      provider: "github",
      event: "push",
      action: None,
      title,
      summary,
      actor,
      repo,
      branch,
      severity: "info",
      status: "pushed",
      url: first_non_empty([
        as_str(payload.get("compare")),
        as_str(head_commit.get("url")),
        as_str(repo_obj.get("html_url")),
      ]),
      timestamp: now_iso,
      extra,
    }
  }

  if event == "pull_request" {
    let pr = as_obj(payload.get("pull_request"))
    let num = first_non_empty([
      as_str(payload.get("number")),
      as_str(pr.get("number")),
    ])
    let merged = as_bool(pr.get("merged"))
    let state = if merged {
      "merged"
    } else {
      first_non_empty([as_str(pr.get("state")), action], fallback="open")
    }
    let branch = first_non_empty([
      as_str(as_obj(pr.get("base")).get("ref")),
      as_str(as_obj(pr.get("head")).get("ref")),
    ])
    let pr_title = as_str(pr.get("title"), fallback="(无标题)")
    let pr_body = truncate_str(as_str(pr.get("body")), 240)
    let extra : Map[String, Json] = Map([])
    extra["number"] = Json::string(num)
    extra["merged"] = Json::boolean(merged)
    return {
      provider: "github",
      event: full_event,
      action: if action != "" { Some(action) } else { None },
      title: "PR #\{num} \{pr_title}",
      summary: if pr_body != "" { pr_body } else { "PR 状态：\{state}" },
      actor: first_non_empty(
        [sender, as_str(as_obj(pr.get("user")).get("login"))],
        fallback="unknown",
      ),
      repo,
      branch,
      severity: "info",
      status: state,
      url: first_non_empty([
        as_str(pr.get("html_url")),
        as_str(repo_obj.get("html_url")),
      ]),
      timestamp: now_iso,
      extra,
    }
  }

  if event == "issues" {
    let issue = as_obj(payload.get("issue"))
    let num = as_str(issue.get("number"))
    let issue_title = as_str(issue.get("title"), fallback="(无标题)")
    let issue_body = truncate_str(as_str(issue.get("body")), 240)
    let extra : Map[String, Json] = Map([])
    extra["number"] = Json::string(num)
    return {
      provider: "github",
      event: full_event,
      action: if action != "" { Some(action) } else { None },
      title: "Issue #\{num} \{issue_title}",
      summary: if issue_body != "" {
        issue_body
      } else {
        let act = if action != "" { action } else { "updated" }
        "Issue 动作：\{act}"
      },
      actor: first_non_empty(
        [sender, as_str(as_obj(issue.get("user")).get("login"))],
        fallback="unknown",
      ),
      repo,
      branch: "",
      severity: "info",
      status: first_non_empty([as_str(issue.get("state")), action], fallback="open"),
      url: first_non_empty([
        as_str(issue.get("html_url")),
        as_str(repo_obj.get("html_url")),
      ]),
      timestamp: now_iso,
      extra,
    }
  }

  if event == "release" {
    let rel = as_obj(payload.get("release"))
    let tag = as_str(rel.get("tag_name"))
    let rel_name = as_str(rel.get("name"))
    let rel_body = truncate_str(as_str(rel.get("body")), 240)
    let extra : Map[String, Json] = Map([])
    extra["tag"] = Json::string(tag)
    return {
      provider: "github",
      event: full_event,
      action: if action != "" { Some(action) } else { None },
      title: "Release \{tag} \{rel_name}".trim().to_owned(),
      summary: if rel_body != "" { rel_body } else { "版本 \{tag} 已发布" },
      actor: first_non_empty(
        [sender, as_str(as_obj(rel.get("author")).get("login"))],
        fallback="unknown",
      ),
      repo,
      branch: tag,
      severity: "info",
      status: if action != "" { action } else { "published" },
      url: first_non_empty([
        as_str(rel.get("html_url")),
        as_str(repo_obj.get("html_url")),
      ]),
      timestamp: now_iso,
      extra,
    }
  }

  if event == "workflow_run" {
    let wf = as_obj(payload.get("workflow_run"))
    let conclusion = first_non_empty([
      as_str(wf.get("conclusion")),
      as_str(wf.get("status")),
      action,
    ])
    let lower_c = conclusion.to_lower()
    let is_fail = lower_c.contains("fail") ||
      lower_c.contains("cancel") ||
      lower_c.contains("timed_out")
    let head_branch = as_str(wf.get("head_branch"))
    let wf_name = as_str(wf.get("name"), fallback="CI")
    let extra : Map[String, Json] = Map([])
    extra["conclusion"] = Json::string(conclusion)
    return {
      provider: "github",
      event: full_event,
      action: if action != "" { Some(action) } else { None },
      title: "Workflow \{wf_name} (\{conclusion})",
      summary: "工作流在分支 \{if head_branch != "" { head_branch } else { "-" }} 执行结果：\{conclusion}",
      actor: first_non_empty(
        [sender, as_str(as_obj(wf.get("actor")).get("login"))],
        fallback="unknown",
      ),
      repo,
      branch: head_branch,
      severity: if is_fail { "error" } else { "info" },
      status: conclusion,
      url: first_non_empty([
        as_str(wf.get("html_url")),
        as_str(repo_obj.get("html_url")),
      ]),
      timestamp: now_iso,
      extra,
    }
  }

  {
    provider: "github",
    event: full_event,
    action: if action != "" { Some(action) } else { None },
    title: "\{repo} \{full_event}",
    summary: "收到 GitHub \{full_event} 事件",
    actor: if sender != "" { sender } else { "unknown" },
    repo,
    branch: strip_ref_prefix(as_str(payload.get("ref"))),
    severity: "info",
    status: if action != "" { action } else { "received" },
    url: as_str(repo_obj.get("html_url")),
    timestamp: now_iso,
    extra: Map([]),
  }
}

///|
fn normalize_gitlab_header_kind(raw : String) -> String {
  let mut lower = raw.trim().to_owned().to_lower()
  if lower.has_suffix(" hook") {
    lower = lower[:lower.length() - 5].to_owned().trim().to_owned()
  }
  let buf = StringBuilder()
  let mut prev_space = false
  for ch in lower {
    if ch == ' ' || ch == '\t' {
      if !prev_space {
        buf.write_char('_')
        prev_space = true
      }
    } else {
      buf.write_char(ch)
      prev_space = false
    }
  }
  buf.to_string()
}

///|
fn parse_gitlab(
  payload : Map[String, Json],
  headers : Map[String, String],
  now_iso : String,
) -> NormalizedEvent {
  let kind_from_header = match get_header_ci(headers, "x-gitlab-event") {
    Some(h) if h != "" => normalize_gitlab_header_kind(h)
    _ => ""
  }
  let kind = first_non_empty(
    [as_str(payload.get("object_kind")), kind_from_header],
    fallback="unknown",
  )
  let project = as_obj(payload.get("project"))
  let repo = first_non_empty(
    [as_str(project.get("path_with_namespace")), as_str(project.get("name"))],
    fallback="gitlab/project",
  )
  let user = as_obj(payload.get("user"))
  let actor = first_non_empty(
    [
      as_str(user.get("name")),
      as_str(user.get("username")),
      as_str(payload.get("user_name")),
      as_str(payload.get("user_username")),
    ],
    fallback="unknown",
  )
  let attrs = as_obj(payload.get("object_attributes"))

  if kind == "push" || kind == "tag_push" {
    let branch = strip_ref_prefix(as_str(payload.get("ref")))
    let commits = as_arr(payload.get("commits"))
    let last_commit = if commits.length() > 0 {
      as_obj(Some(commits[commits.length() - 1]))
    } else {
      Map([])
    }
    let msg = first_line(as_str(last_commit.get("message")))
    let count_str = if commits.length() > 0 {
      commits.length().to_string()
    } else {
      as_str(payload.get("total_commits_count"), fallback="0")
    }
    let extra : Map[String, Json] = Map([])
    extra["commitCount"] = Json::number(commits.length().to_double())
    return {
      provider: "gitlab",
      event: kind,
      action: None,
      title: if msg != "" { msg } else { "Push to \{branch}" },
      summary: "共 \{count_str} 个提交：\{if msg != "" { msg } else { "(无说明)" }}",
      actor,
      repo,
      branch,
      severity: "info",
      status: "pushed",
      url: first_non_empty([
        as_str(last_commit.get("url")),
        as_str(project.get("web_url")),
      ]),
      timestamp: now_iso,
      extra,
    }
  }

  if kind == "merge_request" {
    let action = first_non_empty([
      as_str(attrs.get("action")),
      as_str(attrs.get("state")),
    ])
    let iid = as_str(attrs.get("iid"))
    let desc = truncate_str(as_str(attrs.get("description")), 240)
    let state = as_str(attrs.get("state"))
    let extra : Map[String, Json] = Map([])
    extra["iid"] = Json::string(iid)
    return {
      provider: "gitlab",
      event: if action != "" { "merge_request.\{action}" } else { "merge_request" },
      action: if action != "" { Some(action) } else { None },
      title: "MR !\{iid} \{as_str(attrs.get("title"), fallback="(无标题)")}",
      summary: if desc != "" { desc } else { "状态：\{state}" },
      actor,
      repo,
      branch: first_non_empty([
        as_str(attrs.get("target_branch")),
        as_str(attrs.get("source_branch")),
      ]),
      severity: "info",
      status: first_non_empty([state, action]),
      url: first_non_empty([
        as_str(attrs.get("url")),
        as_str(project.get("web_url")),
      ]),
      timestamp: now_iso,
      extra,
    }
  }

  if kind == "issue" {
    let action = first_non_empty([
      as_str(attrs.get("action")),
      as_str(attrs.get("state")),
    ])
    let iid = as_str(attrs.get("iid"))
    let desc = truncate_str(as_str(attrs.get("description")), 240)
    let state = as_str(attrs.get("state"))
    let extra : Map[String, Json] = Map([])
    extra["iid"] = Json::string(iid)
    return {
      provider: "gitlab",
      event: if action != "" { "issue.\{action}" } else { "issue" },
      action: if action != "" { Some(action) } else { None },
      title: "Issue #\{iid} \{as_str(attrs.get("title"), fallback="(无标题)")}",
      summary: if desc != "" { desc } else { "状态：\{state}" },
      actor,
      repo,
      branch: "",
      severity: "info",
      status: first_non_empty([state, action]),
      url: first_non_empty([
        as_str(attrs.get("url")),
        as_str(project.get("web_url")),
      ]),
      timestamp: now_iso,
      extra,
    }
  }

  if kind == "pipeline" {
    let status = as_str(attrs.get("status"), fallback="unknown")
    let ref_val = as_str(attrs.get("ref"))
    let lower_s = status.to_lower()
    let is_fail = lower_s.contains("fail") || lower_s.contains("cancel")
    let pid = as_str(attrs.get("id"))
    let dur = as_str(attrs.get("duration"))
    let web_url = as_str(project.get("web_url"))
    let extra : Map[String, Json] = Map([])
    if attrs.get("id") is Some(v) {
      extra["pipelineId"] = v
    }
    return {
      provider: "gitlab",
      event: "pipeline.\{status}",
      action: None,
      title: "Pipeline #\{pid} (\{status})",
      summary: "分支 \{ref_val} 流水线状态：\{status}\{if dur != "" { "（耗时 \{dur}s）" } else { "" }}",
      actor,
      repo,
      branch: ref_val,
      severity: if is_fail { "error" } else { "info" },
      status,
      url: if web_url != "" { "\{web_url}/-/pipelines/\{pid}" } else { "" },
      timestamp: now_iso,
      extra,
    }
  }

  {
    provider: "gitlab",
    event: kind,
    action: None,
    title: "\{repo} \{kind}",
    summary: "收到 GitLab \{kind} 事件",
    actor,
    repo,
    branch: strip_ref_prefix(as_str(payload.get("ref"))),
    severity: "info",
    status: as_str(attrs.get("status"), fallback="received"),
    url: as_str(project.get("web_url")),
    timestamp: now_iso,
    extra: Map([]),
  }
}

///|
fn parse_gitea(
  payload : Map[String, Json],
  headers : Map[String, String],
  now_iso : String,
) -> NormalizedEvent {
  let gitea_event = get_header_ci(headers, "x-gitea-event").unwrap_or("")
  let gh_headers : Map[String, String] = Map([])
  for k, v in headers {
    gh_headers[k] = v
  }
  if gitea_event != "" {
    gh_headers["x-github-event"] = gitea_event
  }
  let parsed = parse_github(payload, gh_headers, now_iso)
  { ..parsed, provider: "gitea" }
}

///|
fn parse_sentry(
  payload : Map[String, Json],
  headers : Map[String, String],
  now_iso : String,
) -> NormalizedEvent {
  let resource = get_header_ci(headers, "sentry-hook-resource").unwrap_or("")
  let data = as_obj(payload.get("data"))
  let evt = match payload.get("event") {
    Some(Object(m)) => m
    _ =>
      match data.get("event") {
        Some(Object(m)) => m
        _ =>
          match data.get("issue") {
            Some(Object(m)) => m
            _ => payload
          }
      }
  }
  let data_issue = as_obj(data.get("issue"))
  let level = first_non_empty(
    [as_str(payload.get("level")), as_str(evt.get("level"))],
    fallback="error",
  )
  let project = first_non_empty(
    [
      as_str(payload.get("project")),
      as_str(payload.get("project_name")),
      as_str(as_obj(data_issue.get("project")).get("slug")),
    ],
    fallback="sentry-project",
  )
  let title = first_non_empty(
    [
      as_str(evt.get("title")),
      as_str(payload.get("message")),
      as_str(data_issue.get("title")),
    ],
    fallback="Sentry Alert",
  )
  let culprit = first_non_empty([
    as_str(payload.get("culprit")),
    as_str(evt.get("culprit")),
  ])
  let env = as_str(evt.get("environment"))
  let release = as_str(evt.get("release"))

  let ex_vals = as_arr(as_obj(evt.get("exception")).get("values"))
  let mut stack_snippet = ""
  if ex_vals.length() > 0 {
    let first_ex = as_obj(Some(ex_vals[0]))
    let frames = as_arr(as_obj(first_ex.get("stacktrace")).get("frames"))
    if frames.length() > 0 {
      let start_idx = if frames.length() > 3 { frames.length() - 3 } else { 0 }
      let top_frames : Array[String] = []
      let mut idx = frames.length() - 1
      while idx >= start_idx {
        let fo = as_obj(Some(frames[idx]))
        let fname = as_str(fo.get("filename"))
        let lineno = as_str(fo.get("lineno"))
        let func = as_str(fo.get("function"), fallback="anonymous")
        top_frames.push("\{fname}:\{lineno} (\{func})")
        if idx == 0 {
          break
        }
        idx -= 1
      }
      if !top_frames.is_empty() {
        stack_snippet = "堆栈：\{join_non_empty(top_frames, " <- ")}"
      }
    }
  }

  let summary_parts = [
    if culprit != "" { "位置：\{culprit}" } else { "" },
    if env != "" { "环境：\{env}" } else { "" },
    if release != "" { "版本：\{release}" } else { "" },
    stack_snippet,
  ]
  let summary = join_non_empty(summary_parts, " | ")
  let action = as_str(payload.get("action"))
  let extra : Map[String, Json] = Map([])
  extra["culprit"] = Json::string(culprit)
  extra["environment"] = Json::string(env)
  extra["release"] = Json::string(release)

  {
    provider: "sentry",
    event: first_non_empty([resource, action], fallback="error"),
    action: if action != "" { Some(action) } else { None },
    title,
    summary: if summary != "" { summary } else { title },
    actor: "Sentry",
    repo: project,
    branch: first_non_empty([env, release]),
    severity: level,
    status: if action != "" { action } else { "triggered" },
    url: first_non_empty([
      as_str(payload.get("url")),
      as_str(evt.get("web_url")),
      as_str(data_issue.get("permalink")),
    ]),
    timestamp: now_iso,
    extra,
  }
}

///|
fn parse_prometheus(
  payload : Map[String, Json],
  now_iso : String,
) -> NormalizedEvent {
  let status = as_str(payload.get("status"), fallback="firing")
  let group_labels = as_obj(payload.get("groupLabels"))
  let common_labels = as_obj(payload.get("commonLabels"))
  let common_annotations = as_obj(payload.get("commonAnnotations"))
  let alerts = as_arr(payload.get("alerts"))
  let first_alert_labels = if alerts.length() > 0 {
    as_obj(as_obj(Some(alerts[0])).get("labels"))
  } else {
    Map([])
  }

  let alertname = first_non_empty(
    [
      as_str(group_labels.get("alertname")),
      as_str(common_labels.get("alertname")),
      as_str(first_alert_labels.get("alertname")),
    ],
    fallback="Prometheus Alert",
  )

  let severity = first_non_empty(
    [
      as_str(common_labels.get("severity")),
      as_str(first_alert_labels.get("severity")),
    ],
    fallback=if status == "resolved" { "info" } else { "warning" },
  )

  let cluster = first_non_empty(
    [
      as_str(group_labels.get("cluster")),
      as_str(common_labels.get("cluster")),
      as_str(common_labels.get("service")),
      as_str(payload.get("receiver")),
    ],
    fallback="alertmanager",
  )

  let lines : Array[String] = []
  let show_cnt = if alerts.length() > 6 { 6 } else { alerts.length() }
  for i in 0..<show_cnt {
    let ao = as_obj(Some(alerts[i]))
    let labels = as_obj(ao.get("labels"))
    let ann = as_obj(ao.get("annotations"))
    let inst = first_non_empty(
      [
        as_str(labels.get("instance")),
        as_str(labels.get("pod")),
        as_str(labels.get("job")),
      ],
      fallback="-",
    )
    let desc = first_non_empty([
      as_str(ann.get("summary")),
      as_str(ann.get("description")),
      as_str(labels.get("alertname")),
    ])
    let a_status = as_str(ao.get("status"), fallback=status)
    lines.push("- [\{a_status}] \{inst}: \{desc}")
  }
  if alerts.length() > 6 {
    lines.push("- ... 其余 \{alerts.length() - 6} 条告警已折叠")
  }

  let summary = if !lines.is_empty() {
    join_non_empty(lines, "\n")
  } else {
    first_non_empty(
      [
        as_str(common_annotations.get("summary")),
        as_str(common_annotations.get("description")),
      ],
      fallback="\{alertname} (\{status})",
    )
  }

  let count_display = if alerts.length() > 0 { alerts.length() } else { 1 }
  let state_zh = if status == "resolved" { "已恢复" } else { "触发中" }
  let extra : Map[String, Json] = Map([])
  extra["alertCount"] = Json::number(alerts.length().to_double())
  extra["alertname"] = Json::string(alertname)

  {
    provider: "prometheus",
    event: status,
    action: None,
    title: "\{alertname} (\{count_display} 条\{state_zh})",
    summary,
    actor: as_str(payload.get("receiver"), fallback="Alertmanager"),
    repo: cluster,
    branch: first_non_empty([
      as_str(group_labels.get("env")),
      as_str(common_labels.get("env")),
    ]),
    severity,
    status,
    url: as_str(payload.get("externalURL")),
    timestamp: now_iso,
    extra,
  }
}

///|
fn parse_jenkins(
  payload : Map[String, Json],
  now_iso : String,
) -> NormalizedEvent {
  let job_name = first_non_empty(
    [as_str(payload.get("name")), as_str(payload.get("display_name"))],
    fallback="jenkins-job",
  )
  let build = as_obj(payload.get("build"))
  let scm = as_obj(build.get("scm"))
  let build_num = as_str(build.get("number"))
  let phase = as_str(build.get("phase"), fallback="COMPLETED").to_upper()
  let status = as_str(
    build.get("status"),
    fallback=if phase == "STARTED" { "STARTED" } else { "UNKNOWN" },
  ).to_upper()
  let raw_branch = as_str(scm.get("branch"))
  let branch = if raw_branch.has_prefix("origin/") {
    raw_branch[7:].to_owned()
  } else {
    raw_branch
  }
  let url = first_non_empty([
    as_str(build.get("full_url")),
    as_str(build.get("url")),
    as_str(payload.get("url")),
  ])
  let notes = first_non_empty([
    as_str(build.get("notes")),
    as_str(build.get("log")),
  ])
  let severity = if status == "FAILURE" || status == "FAILED" {
    "critical"
  } else if status == "UNSTABLE" || status == "ABORTED" {
    "warning"
  } else {
    "info"
  }
  let event = "build.\{phase.to_lower()}"
  let title = if build_num != "" {
    "\{job_name} #\{build_num} (\{status})"
  } else {
    "\{job_name} (\{status})"
  }
  let commit = as_str(scm.get("commit"))
  let summary_parts = [
    "阶段：\{phase}",
    "状态：\{status}",
    if branch != "" { "分支：\{branch}" } else { "" },
    if commit != "" { "提交：\{truncate_str(commit, 10)}" } else { "" },
    if notes != "" { "备注：\{truncate_str(notes, 200)}" } else { "" },
  ]
  let extra : Map[String, Json] = Map([])
  extra["buildNumber"] = Json::string(build_num)
  extra["phase"] = Json::string(phase)

  {
    provider: "jenkins",
    event,
    action: None,
    title,
    summary: join_non_empty(summary_parts, " | "),
    actor: as_str(build.get("user"), fallback="Jenkins"),
    repo: job_name,
    branch,
    severity,
    status,
    url,
    timestamp: now_iso,
    extra,
  }
}

///|
fn parse_yunxiao(
  payload : Map[String, Json],
  headers : Map[String, String],
  now_iso : String,
) -> NormalizedEvent {
  let header_event = first_non_empty([
    get_header_ci(headers, "x-yunxiao-event").unwrap_or(""),
    get_header_ci(headers, "x-coding-event").unwrap_or(""),
  ])
  let fallback_kind = if payload.get("pipeline") is Some(_) ||
    payload.get("task") is Some(_) {
    "pipeline"
  } else if payload.get("commits") is Some(_) {
    "push"
  } else {
    "custom"
  }
  let kind = first_non_empty(
    [
      as_str(payload.get("object_kind")),
      as_str(payload.get("event")),
      header_event.to_lower(),
    ],
    fallback=fallback_kind,
  )

  if kind.contains("pipeline") ||
    payload.get("pipeline") is Some(_) ||
    payload.get("task") is Some(_) {
    let pipeline = as_obj(payload.get("pipeline"))
    let task = as_obj(payload.get("task"))
    let pipe_name = first_non_empty(
      [as_str(pipeline.get("name")), as_str(payload.get("pipelineName"))],
      fallback="云效流水线",
    )
    let status = first_non_empty(
      [
        as_str(task.get("status")),
        as_str(payload.get("status")),
        as_str(pipeline.get("status")),
      ],
      fallback="UNKNOWN",
    )
    let stage_name = as_str(task.get("stageName"))
    let branch = first_non_empty([
      as_str(task.get("branch")),
      strip_ref_prefix(as_str(payload.get("ref"))),
    ])
    let actor = first_non_empty(
      [
        as_str(task.get("executorName")),
        as_str(as_obj(payload.get("user")).get("name")),
        as_str(payload.get("operator")),
      ],
      fallback="云效",
    )
    let lower_s = status.to_lower()
    let is_fail = lower_s.contains("fail") ||
      lower_s.contains("error") ||
      lower_s.contains("cancel")
    let url = first_non_empty([
      as_str(pipeline.get("url")),
      as_str(task.get("url")),
      as_str(payload.get("pipelineUrl")),
    ])
    let msg = first_non_empty([
      as_str(task.get("message")),
      as_str(payload.get("message")),
    ])
    let extra : Map[String, Json] = Map([])
    extra["stageName"] = Json::string(stage_name)
    return {
      provider: "yunxiao",
      event: "pipeline.\{status.to_lower()}",
      action: None,
      title: if stage_name != "" {
        "\{pipe_name} · \{stage_name} (\{status})"
      } else {
        "\{pipe_name} (\{status})"
      },
      summary: if msg != "" { msg } else { "流水线 \{pipe_name} 当前状态：\{status}" },
      actor,
      repo: pipe_name,
      branch,
      severity: if is_fail { "critical" } else { "info" },
      status,
      url,
      timestamp: now_iso,
      extra,
    }
  }

  let repo_obj = match payload.get("repository") {
    Some(Object(m)) => m
    _ => as_obj(payload.get("project"))
  }
  let repo = first_non_empty(
    [
      as_str(repo_obj.get("path_with_namespace")),
      as_str(repo_obj.get("full_name")),
      as_str(repo_obj.get("name")),
    ],
    fallback="yunxiao/repo",
  )
  let user_obj = match payload.get("user") {
    Some(Object(m)) => m
    _ => as_obj(payload.get("sender"))
  }
  let actor = first_non_empty(
    [
      as_str(user_obj.get("name")),
      as_str(user_obj.get("username")),
      as_str(user_obj.get("login")),
      as_str(payload.get("user_name")),
    ],
    fallback="unknown",
  )

  if kind.contains("merge") ||
    payload.get("merge_request") is Some(_) ||
    payload.get("object_attributes") is Some(_) {
    let attrs = match payload.get("object_attributes") {
      Some(Object(m)) => m
      _ => as_obj(payload.get("merge_request"))
    }
    let action = first_non_empty([
      as_str(attrs.get("action")),
      as_str(payload.get("action")),
      as_str(attrs.get("state")),
    ])
    let iid = first_non_empty([
      as_str(attrs.get("iid")),
      as_str(attrs.get("number")),
    ])
    let desc = truncate_str(as_str(attrs.get("description")), 240)
    let state = as_str(attrs.get("state"))
    let extra : Map[String, Json] = Map([])
    extra["iid"] = Json::string(iid)
    return {
      provider: "yunxiao",
      event: if action != "" { "merge_request.\{action}" } else { "merge_request" },
      action: if action != "" { Some(action) } else { None },
      title: "MR \{if iid != "" { "#\{iid} " } else { "" }}\{as_str(attrs.get("title"), fallback="(无标题)")}",
      summary: if desc != "" {
        desc
      } else {
        "合并请求状态：\{first_non_empty([state, action])}"
      },
      actor,
      repo,
      branch: first_non_empty([
        as_str(attrs.get("target_branch")),
        as_str(attrs.get("source_branch")),
      ]),
      severity: "info",
      status: first_non_empty([state, action], fallback="open"),
      url: first_non_empty([
        as_str(attrs.get("url")),
        as_str(attrs.get("html_url")),
        as_str(repo_obj.get("web_url")),
      ]),
      timestamp: now_iso,
      extra,
    }
  }

  let branch = strip_ref_prefix(as_str(payload.get("ref")))
  let commits = as_arr(payload.get("commits"))
  let last_commit = if commits.length() > 0 {
    as_obj(Some(commits[commits.length() - 1]))
  } else {
    Map([])
  }
  let msg = first_line(as_str(last_commit.get("message")))
  let extra : Map[String, Json] = Map([])
  extra["commitCount"] = Json::number(commits.length().to_double())
  {
    provider: "yunxiao",
    event: "push",
    action: None,
    title: if msg != "" {
      msg
    } else {
      "Push to \{if branch != "" { branch } else { repo }}"
    },
    summary: if commits.length() > 0 {
      "共推送 \{commits.length()} 个提交：\{msg}"
    } else {
      "推送至分支 \{branch}"
    },
    actor,
    repo,
    branch,
    severity: "info",
    status: "pushed",
    url: first_non_empty([
      as_str(last_commit.get("url")),
      as_str(repo_obj.get("web_url")),
      as_str(repo_obj.get("html_url")),
    ]),
    timestamp: now_iso,
    extra,
  }
}

///|
fn parse_aliyun_cms(
  payload : Map[String, Json],
  now_iso : String,
) -> NormalizedEvent {
  let alert_name = first_non_empty(
    [as_str(payload.get("alertName")), as_str(payload.get("ruleName"))],
    fallback="阿里云监控告警",
  )
  let alert_state = as_str(payload.get("alertState"), fallback="ALERT").to_upper()
  let trigger_level = as_str(
    payload.get("triggerLevel"),
    fallback=if alert_state == "OK" { "INFO" } else { "WARN" },
  ).to_upper()
  let metric_name = as_str(payload.get("metricName"))
  let instance_name = first_non_empty(
    [
      as_str(payload.get("instanceName")),
      as_str(payload.get("dimensions")),
      as_str(payload.get("namespace")),
    ],
    fallback="aliyun",
  )
  let cur_value = as_str(payload.get("curValue"))
  let expression = as_str(payload.get("expression"))

  let severity = if alert_state == "OK" {
    "info"
  } else if trigger_level == "CRITICAL" {
    "critical"
  } else if trigger_level == "WARN" || trigger_level == "WARNING" {
    "warning"
  } else {
    "info"
  }
  let state_zh = if alert_state == "OK" {
    "已恢复"
  } else if alert_state == "ALERT" {
    "触发中"
  } else {
    alert_state
  }
  let title = "\{alert_name} (\{state_zh})"
  let summary_parts = [
    if metric_name != "" { "指标：\{metric_name}" } else { "" },
    if cur_value != "" { "当前值：\{cur_value}" } else { "" },
    if expression != "" { "触发条件：\{expression}" } else { "" },
    if instance_name != "" { "实例：\{instance_name}" } else { "" },
  ]
  let summary = join_non_empty(summary_parts, " | ")
  let extra : Map[String, Json] = Map([])
  extra["metricName"] = Json::string(metric_name)
  extra["curValue"] = Json::string(cur_value)
  extra["triggerLevel"] = Json::string(trigger_level)

  {
    provider: "aliyun_cms",
    event: alert_state.to_lower(),
    action: None,
    title,
    summary: if summary != "" { summary } else { title },
    actor: "阿里云云监控",
    repo: instance_name,
    branch: as_str(payload.get("namespace")),
    severity,
    status: alert_state,
    url: as_str(payload.get("url")),
    timestamp: now_iso,
    extra,
  }
}

///|
fn parse_tencent_monitor(
  payload : Map[String, Json],
  now_iso : String,
) -> NormalizedEvent {
  let raw_status = as_str(payload.get("alarmStatus"))
  let is_firing = raw_status == "1" || raw_status.to_lower() == "firing"
  let status = if is_firing { "firing" } else { "resolved" }
  let status_zh = if is_firing { "触发" } else { "恢复" }

  let obj_info = as_obj(payload.get("alarmObjInfo"))
  let dims = as_obj(obj_info.get("dimensions"))
  let policy_info = as_obj(payload.get("alarmPolicyInfo"))
  let cond = as_obj(policy_info.get("conditions"))

  let policy_name = first_non_empty(
    [as_str(policy_info.get("policyName")), as_str(payload.get("alarmType"))],
    fallback="腾讯云监控告警",
  )
  let obj_name = first_non_empty(
    [
      as_str(dims.get("objName")),
      as_str(dims.get("unInstanceId")),
      as_str(obj_info.get("namespace")),
    ],
    fallback="tencent-cloud",
  )
  let metric_show = first_non_empty([
    as_str(cond.get("metricShowName")),
    as_str(cond.get("metricName")),
  ])
  let cur_val = as_str(cond.get("currentValue"))
  let unit = as_str(cond.get("unit"))
  let calc_type = as_str(cond.get("calcType"))
  let calc_val = as_str(cond.get("calcValue"))
  let region = as_str(obj_info.get("region"))

  let severity = if is_firing { "critical" } else { "info" }
  let title = "\{policy_name}（\{status_zh}）"
  let summary_parts = [
    if metric_show != "" { "指标：\{metric_show}" } else { "" },
    if cur_val != "" { "当前值：\{cur_val}\{unit}" } else { "" },
    if calc_val != "" { "阈值：\{calc_type} \{calc_val}\{unit}" } else { "" },
    if region != "" { "地域：\{region}" } else { "" },
    "对象：\{obj_name}",
  ]
  let extra : Map[String, Json] = Map([])
  extra["alarmType"] = Json::string(as_str(payload.get("alarmType")))
  extra["namespace"] = Json::string(as_str(obj_info.get("namespace")))
  extra["metricName"] = Json::string(as_str(cond.get("metricName")))

  {
    provider: "tencent_monitor",
    event: status,
    action: None,
    title,
    summary: join_non_empty(summary_parts, " | "),
    actor: "腾讯云监控",
    repo: obj_name,
    branch: region,
    severity,
    status,
    url: as_str(payload.get("url")),
    timestamp: now_iso,
    extra,
  }
}

///|
fn pick_generic_field(
  payload_json : Json,
  custom_path : String,
  fallbacks : Array[String],
) -> String {
  if custom_path != "" {
    let v = as_str(get_by_path(payload_json, custom_path))
    if v != "" {
      return v
    }
  }
  for p in fallbacks {
    let v = as_str(get_by_path(payload_json, p))
    if v != "" {
      return v
    }
  }
  ""
}

///|
fn parse_generic(
  payload_json : Json,
  mapping : GenericFieldMapping,
  now_iso : String,
) -> NormalizedEvent {
  let event = first_non_empty(
    [
      pick_generic_field(payload_json, mapping.event_path, [
        "event", "type", "action", "event_type",
      ]),
    ],
    fallback="custom",
  )
  let title = first_non_empty(
    [
      pick_generic_field(payload_json, mapping.title_path, [
        "title", "subject", "name", "message",
      ]),
    ],
    fallback="Webhook \{event}",
  )
  let summary = first_non_empty(
    [
      pick_generic_field(payload_json, mapping.summary_path, [
        "summary", "description", "message", "text", "body",
      ]),
    ],
    fallback=title,
  )
  let actor = first_non_empty(
    [
      pick_generic_field(payload_json, mapping.actor_path, [
        "actor", "sender", "user", "author", "operator",
      ]),
    ],
    fallback="webhook",
  )
  let repo = first_non_empty(
    [
      pick_generic_field(payload_json, mapping.repo_path, [
        "repo", "repository", "project", "service", "source",
      ]),
    ],
    fallback="generic",
  )
  let branch = pick_generic_field(payload_json, mapping.branch_path, [
    "branch", "ref", "env", "environment",
  ])
  let severity = first_non_empty(
    [
      pick_generic_field(payload_json, mapping.severity_path, [
        "severity", "level", "priority",
      ]),
    ],
    fallback="info",
  )
  let status = as_str(get_by_path(payload_json, "status"), fallback="received")
  let url = pick_generic_field(payload_json, mapping.url_path, [
    "url", "link", "html_url", "web_url",
  ])

  {
    provider: "generic",
    event,
    action: None,
    title,
    summary,
    actor,
    repo,
    branch,
    severity,
    status,
    url,
    timestamp: now_iso,
    extra: Map([]),
  }
}

///|
/// Normalize an inbound webhook payload for any of the 10 supported providers.
pub fn normalize_webhook_event(
  provider : String,
  payload : Json,
  headers : Map[String, String],
  field_mapping~ : GenericFieldMapping = GenericFieldMapping::empty(),
  now_iso~ : String = @plugin_kit.now_iso(),
) -> NormalizedEvent {
  let obj = as_obj(Some(payload))
  match provider {
    "github" => parse_github(obj, headers, now_iso)
    "gitlab" => parse_gitlab(obj, headers, now_iso)
    "gitea" => parse_gitea(obj, headers, now_iso)
    "sentry" => parse_sentry(obj, headers, now_iso)
    "prometheus" => parse_prometheus(obj, now_iso)
    "jenkins" => parse_jenkins(obj, now_iso)
    "yunxiao" => parse_yunxiao(obj, headers, now_iso)
    "aliyun_cms" => parse_aliyun_cms(obj, now_iso)
    "tencent_monitor" => parse_tencent_monitor(obj, now_iso)
    _ => parse_generic(Json::object(obj), field_mapping, now_iso)
  }
}
