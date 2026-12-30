///|
/// Core inbound webhook ingestion & replay execution pipeline.

///|
pub(all) struct IngestResult {
  http_status : Int32
  delivery : DeliveryRecord
}

///|
/// Process an inbound webhook event or manual replay end-to-end:
/// 1. Check connector enabled status (unless test or manual replay)
/// 2. Strict constant-time signature verification (401 + rejected log on failure)
/// 3. Parse JSON / form-urlencoded payload (400 + failed log on syntax error)
/// 4. Normalize event across all 10 templates
/// 5. Match priority-ordered routing rules
/// 6. Evaluate quiet hours & dedup guards (manual replay forces bypass)
/// 7. Execute actions: DooTask bot message (group/user), DooTask task, Outbound HTTP/HTTPS webhook
/// 8. Persist complete delivery audit log + fire debounced failure alert
pub async fn AppState::process_webhook_ingest(
  self : AppState,
  connector : ConnectorRecord,
  raw_body : String,
  headers : Map[String, String],
  query_token~ : String? = None,
  is_test~ : Bool = false,
  replayed_from_id~ : String? = None,
  skip_signature_check~ : Bool = false,
  operator_token~ : String? = None,
  now_ms~ : Int64? = None,
  local_minutes~ : Int32? = None,
) -> IngestResult {
  let started_at = @plugin_kit.now_ms()
  let effective_now_ms = now_ms.unwrap_or(started_at)
  let sanitized = sanitize_headers(headers)
  let delivery_id = "dlv_\{self.store.random_hex(6)}"
  let is_manual_replay = replayed_from_id is Some(_)

  if !connector.enabled && !is_test && !is_manual_replay {
    let delivery = self.store.insert_delivery(
      id=Some(delivery_id),
      connector.id,
      connector.name,
      connector.slug,
      connector.provider,
      "skipped",
      403,
      "disabled",
      true,
      sanitized,
      raw_body,
      None,
      [],
      [],
      [],
      Some("连接器已停用"),
      (@plugin_kit.now_ms() - started_at).to_int(),
      is_test~,
      replayed_from_id~,
    )
    return { http_status: 403, delivery }
  }

  // 1. Signature verification
  if !skip_signature_check {
    let sig_check = verify_webhook_signature(
      connector.provider,
      connector.secret,
      raw_body,
      headers,
      query_token~,
    )
    if !sig_check.valid {
      let reason = sig_check.reason.unwrap_or("签名校验失败")
      let delivery = self.store.insert_delivery(
        id=Some(delivery_id),
        connector.id,
        connector.name,
        connector.slug,
        connector.provider,
        "rejected",
        401,
        "signature_rejected",
        false,
        sanitized,
        raw_body,
        None,
        [],
        [],
        [],
        Some(reason),
        (@plugin_kit.now_ms() - started_at).to_int(),
        is_test~,
        replayed_from_id~,
      )
      let failed_24h = self.store.count_recent_failed_deliveries(hours=24) catch {
        _ => 1
      }
      self.notify_failure_alert(
        connector.id,
        connector.name,
        delivery.id,
        "验签拒绝 (401)",
        reason,
        failed_24h,
        operator_token~,
      )
      return { http_status: 401, delivery }
    }
  }

  // 2. Parse JSON or form-urlencoded body
  let ct = get_header_ci(headers, "content-type").unwrap_or("")
  let parsed_payload = match parse_webhook_body(raw_body, content_type=ct) {
    Ok(v) => v
    Err(err_msg) => {
      let delivery = self.store.insert_delivery(
        id=Some(delivery_id),
        connector.id,
        connector.name,
        connector.slug,
        connector.provider,
        "failed",
        400,
        "invalid_payload",
        true,
        sanitized,
        raw_body,
        None,
        [],
        [],
        [],
        Some(err_msg),
        (@plugin_kit.now_ms() - started_at).to_int(),
        is_test~,
        replayed_from_id~,
      )
      return { http_status: 400, delivery }
    }
  }

  // 3. Normalize event
  let normalized = normalize_webhook_event(
    connector.provider,
    parsed_payload,
    headers,
    field_mapping=connector.field_mapping,
    now_iso=@plugin_kit.format_iso_ms(effective_now_ms),
  )

  // 4. Match routing rules
  let all_rules = self.store.list_rules_by_connector(connector.id)
  let matched = match_rules(all_rules, normalized, parsed_payload)

  if matched.is_empty() {
    let delivery = self.store.insert_delivery(
      id=Some(delivery_id),
      connector.id,
      connector.name,
      connector.slug,
      connector.provider,
      "skipped",
      200,
      normalized.event,
      true,
      sanitized,
      raw_body,
      Some(normalized),
      [],
      [],
      [],
      None,
      (@plugin_kit.now_ms() - started_at).to_int(),
      is_test~,
      replayed_from_id~,
    )
    return { http_status: 200, delivery }
  }

  // 5. Evaluate suppression/dedup & execute actions
  let action_results : Array[ActionExecutionResult] = []

  for rule in matched {
    let guard_outcome = evaluate_rule_suppression(
      self.store,
      rule,
      normalized,
      parsed_payload,
      delivery_id,
      is_manual_replay~,
      now_ms=effective_now_ms,
      local_minutes~,
    )

    match guard_outcome {
      Suppressed(reason~, quiet_window~) => {
        let d : Map[String, Json] = Map([])
        d["decision"] = Json::string("suppressed")
        d["quietWindow"] = Json::string(quiet_window)
        action_results.push({
          rule_id: rule.id,
          rule_name: rule.name,
          action_type: "suppression",
          target_label: "静默窗口 \{quiet_window}",
          ok: true,
          message: reason,
          detail: Some(d),
          duration_ms: 0,
        })
        continue
      }
      Aggregated(reason~, fingerprint~, suppressed_count~, window_sec~) => {
        let d : Map[String, Json] = Map([])
        d["decision"] = Json::string("aggregated")
        d["fingerprint"] = Json::string(fingerprint)
        d["suppressedCount"] = Json::number(suppressed_count.to_double())
        d["windowSec"] = Json::number(window_sec.to_double())
        action_results.push({
          rule_id: rule.id,
          rule_name: rule.name,
          action_type: "dedup",
          target_label: "指纹 \{fingerprint}",
          ok: true,
          message: reason,
          detail: Some(d),
          duration_ms: 0,
        })
        continue
      }
      Allow(
        prev_suppressed_count~,
        fingerprint~,
        bypassed_quiet_by_critical=_,
        bypassed_by_replay~
      ) => {
        let replay_tag = if bypassed_by_replay { "（手动重放）" } else { "" }

        for act_json in rule.actions {
          let act = match act_json {
            Object(m) => m
            _ => continue
          }
          if !json_bool(act, "enabled", true) {
            continue
          }
          let act_type = json_str(act, "type", "")
          let act_start = @plugin_kit.now_ms()

          if act_type == "dootask_message" {
            let card = build_dootask_card_content(
              json_str(act, "titleTemplate", ""),
              json_str(act, "bodyTemplate", ""),
              normalized,
              parsed_payload,
              connector.name,
              prev_suppressed_count~,
            )
            let btn = build_open_delivery_button(
              self.config.app_id,
              delivery_id,
              label="查看投递详情",
            )
            let md_text = join_non_empty(card.markdown_lines, "\n") + "\n\n" + btn
            let target_type = json_str(act, "targetType", "user")

            let detail_map : Map[String, Json] = Map([])
            if bypassed_by_replay {
              detail_map["manualReplay"] = Json::boolean(true)
            }
            if prev_suppressed_count > 0 {
              detail_map["prevSuppressedCount"] = Json::number(
                prev_suppressed_count.to_double(),
              )
            }
            if fingerprint is Some(fp) {
              detail_map["fingerprint"] = Json::string(fp)
            }

            if target_type == "group" {
              let dialog_id = json_int(act, "targetDialogId", 0)
              let dialog_name = json_str(act, "targetDialogName", "")
              let (ok, err_opt) = self.send_bot_card_to_group(
                dialog_id,
                md_text,
                operator_token~,
              )
              let target_label = if dialog_name != "" {
                "群组：\{dialog_name}"
              } else {
                "群组 #\{dialog_id}"
              }
              action_results.push({
                rule_id: rule.id,
                rule_name: rule.name,
                action_type: "dootask_message",
                target_label,
                ok,
                message: if ok {
                  "已推送 Markdown 卡片到群组\{replay_tag}"
                } else {
                  err_opt.unwrap_or("推送失败")
                },
                detail: if detail_map.is_empty() { None } else { Some(detail_map) },
                duration_ms: (@plugin_kit.now_ms() - act_start).to_int(),
              })
            } else {
              let user_ids = json_int_array(act, "targetUserIds")
              if user_ids.is_empty() {
                action_results.push({
                  rule_id: rule.id,
                  rule_name: rule.name,
                  action_type: "dootask_message",
                  target_label: "未指定成员",
                  ok: false,
                  message: "规则未配置推送目标成员",
                  detail: None,
                  duration_ms: (@plugin_kit.now_ms() - act_start).to_int(),
                })
              } else {
                let mut ok_cnt : Int32 = 0
                let errs : Array[String] = []
                let cap = if user_ids.length() > 20 {
                  20
                } else {
                  user_ids.length()
                }
                for i in 0..<cap {
                  let uid = user_ids[i]
                  let (ok, err_opt) = self.send_bot_card_to_user(
                    uid,
                    md_text,
                    operator_token~,
                  )
                  if ok {
                    ok_cnt += 1
                  } else if err_opt is Some(em) {
                    errs.push("#\{uid}: \{em}")
                  }
                }
                let target_label = if user_ids.length() == 1 {
                  "成员 #\{user_ids[0]}"
                } else {
                  "\{user_ids.length()} 位成员"
                }
                let all_ok = ok_cnt == user_ids.length()
                let err_preview : Array[String] = []
                for i in 0..<(if errs.length() > 2 { 2 } else { errs.length() }) {
                  err_preview.push(errs[i])
                }
                action_results.push({
                  rule_id: rule.id,
                  rule_name: rule.name,
                  action_type: "dootask_message",
                  target_label,
                  ok: all_ok,
                  message: if all_ok {
                    "已推送给 \{ok_cnt} 位成员\{replay_tag}"
                  } else {
                    "成功 \{ok_cnt}/\{user_ids.length()}：\{join_non_empty(err_preview, "; ")}"
                  },
                  detail: if detail_map.is_empty() { None } else { Some(detail_map) },
                  duration_ms: (@plugin_kit.now_ms() - act_start).to_int(),
                })
              }
            }
          } else if act_type == "dootask_task" {
            let project_id = json_int(act, "projectId", 0)
            if project_id <= 0 {
              action_results.push({
                rule_id: rule.id,
                rule_name: rule.name,
                action_type: "dootask_task",
                target_label: "未指定项目",
                ok: false,
                message: "规则未配置目标项目",
                detail: None,
                duration_ms: (@plugin_kit.now_ms() - act_start).to_int(),
              })
              continue
            }
            let raw_title_tpl = json_str(act, "titleTemplate", "")
            let title_tpl = if raw_title_tpl != "" {
              raw_title_tpl
            } else {
              "[{{provider}}] {{title}}"
            }
            let raw_content_tpl = json_str(act, "contentTemplate", "")
            let content_tpl = if raw_content_tpl != "" {
              raw_content_tpl
            } else {
              "{{summary}}\n\n来源：{{repo}}\n链接：{{url}}"
            }
            let task_title = truncate_str(
              render_shared_template(
                title_tpl,
                normalized,
                parsed_payload,
                connector_name=Some(connector.name),
              ),
              120,
            )
            let task_content = render_shared_template(
              content_tpl,
              normalized,
              parsed_payload,
              connector_name=Some(connector.name),
            )
            let (ok, task_id_opt, err_opt) = self.create_dootask_task(
              project_id,
              task_title,
              task_content,
              operator_token~,
            )
            let project_name = json_str(act, "projectName", "")
            let target_label = if project_name != "" {
              "项目：\{project_name}"
            } else {
              "项目 #\{project_id}"
            }
            let detail_map : Map[String, Json] = Map([])
            if task_id_opt is Some(tid) {
              detail_map["taskId"] = Json::number(tid.to_double())
            }
            if bypassed_by_replay {
              detail_map["manualReplay"] = Json::boolean(true)
            }
            action_results.push({
              rule_id: rule.id,
              rule_name: rule.name,
              action_type: "dootask_task",
              target_label,
              ok,
              message: if ok {
                let tid = task_id_opt.unwrap_or(0)
                "已自动创建任务 #\{tid}\{replay_tag}"
              } else {
                err_opt.unwrap_or("自动创建任务失败")
              },
              detail: if detail_map.is_empty() { None } else { Some(detail_map) },
              duration_ms: (@plugin_kit.now_ms() - act_start).to_int(),
            })
          } else if act_type == "outbound_webhook" {
            let out_url = json_str(act, "url", "")
            let out_method = json_str(act, "method", "POST")
            let out_body_tpl = json_str(act, "bodyTemplate", "")
            let out_timeout = json_int(act, "timeoutMs", 5000)
            let out_retries = json_int(act, "maxRetries", 0)
            let out_headers : Array[OutboundWebhookHeader] = []
            if act.get("headers") is Some(Array(h_arr)) {
              for h_item in h_arr {
                if h_item is Object(hm) {
                  out_headers.push({
                    key: json_str(hm, "key", ""),
                    value: json_str(hm, "value", ""),
                  })
                }
              }
            }
            let out_res = execute_outbound_webhook(
              out_url,
              out_method,
              out_headers,
              out_body_tpl,
              out_timeout,
              out_retries,
              normalized,
              parsed_payload,
              connector.name,
              outbound_hook=self.outbound_hook,
              skip_retry_sleep=self.outbound_hook is Some(_),
            )
            let san_obj : Map[String, Json] = Map([])
            for k, v in out_res.sanitized_headers {
              san_obj[k] = Json::string(v)
            }
            let detail_map : Map[String, Json] = Map([])
            detail_map["type"] = Json::string("outbound_webhook")
            detail_map["targetUrlMasked"] = Json::string(
              out_res.target_url_masked,
            )
            detail_map["httpStatus"] = match out_res.http_status {
              Some(st) => Json::number(st.to_double())
              None => Json::null()
            }
            detail_map["attempts"] = Json::number(out_res.attempts.to_double())
            detail_map["responseSnippet"] = Json::string(
              out_res.response_snippet,
            )
            detail_map["sanitizedHeaders"] = Json::object(san_obj)
            if out_res.error is Some(em) {
              detail_map["error"] = Json::string(em)
            }
            if bypassed_by_replay {
              detail_map["manualReplay"] = Json::boolean(true)
            }
            action_results.push({
              rule_id: rule.id,
              rule_name: rule.name,
              action_type: "outbound_webhook",
              target_label: out_res.target_url_masked,
              ok: out_res.ok,
              message: if out_res.ok {
                let st = out_res.http_status.unwrap_or(200)
                "HTTP \{st}（尝试 \{out_res.attempts} 次）\{replay_tag}"
              } else {
                let em = out_res.error.unwrap_or("转发失败")
                "\{em}（尝试 \{out_res.attempts} 次）"
              },
              detail: Some(detail_map),
              duration_ms: out_res.duration_ms,
            })
          }
        }
      }
    }
  }

  let mut real_total : Int32 = 0
  let mut real_failed : Int32 = 0
  let mut dedup_count : Int32 = 0
  let mut suppress_count : Int32 = 0
  for a in action_results {
    if a.action_type == "dedup" {
      dedup_count += 1
    } else if a.action_type == "suppression" {
      suppress_count += 1
    } else {
      real_total += 1
      if !a.ok {
        real_failed += 1
      }
    }
  }

  let (status, error_message) : (String, String?) = if real_total > 0 {
    if real_failed == real_total {
      ("failed", Some("\{real_failed} 个动作执行失败"))
    } else if real_failed > 0 {
      ("partial", Some("\{real_failed}/\{real_total} 个动作执行失败"))
    } else {
      ("success", None)
    }
  } else if dedup_count > 0 {
    ("aggregated", None)
  } else if suppress_count > 0 {
    ("suppressed", None)
  } else {
    ("skipped", None)
  }

  let delivery = self.store.insert_delivery(
    id=Some(delivery_id),
    connector.id,
    connector.name,
    connector.slug,
    connector.provider,
    status,
    200,
    normalized.event,
    true,
    sanitized,
    raw_body,
    Some(normalized),
    matched.map(fn(r) { r.id }),
    matched.map(fn(r) { r.name }),
    action_results,
    error_message,
    (@plugin_kit.now_ms() - started_at).to_int(),
    is_test~,
    replayed_from_id~,
  )

  if status == "failed" || status == "partial" {
    let failed_24h = self.store.count_recent_failed_deliveries(hours=24) catch {
      _ => 1
    }
    self.notify_failure_alert(
      connector.id,
      connector.name,
      delivery.id,
      if status == "failed" { "投递失败" } else { "部分失败" },
      error_message.unwrap_or("动作执行异常"),
      failed_24h,
      operator_token~,
    )
  }

  { http_status: 200, delivery }
}
