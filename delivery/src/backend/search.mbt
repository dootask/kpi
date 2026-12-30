///|
/// Federated unified search (protocol contract §1.5) for Proof of Delivery.
/// Searches delivery stops/waybills, POD receipts, delivery routes,
/// uncleared/resolved exceptions, and return handoffs with strict role-based visibility.

///|
pub struct UnifiedSearchEntry {
  id : String
  title : String
  desc : String
  activity : String
  tags : Array[(String, String)]
  open_key : String
  open_query : Map[String, Json]
  score : Int
}

///|
pub fn UnifiedSearchEntry::to_json(self : UnifiedSearchEntry) -> Json {
  let tag_arr : Array[Json] = []
  let max_tags = if self.tags.length() > 3 { 3 } else { self.tags.length() }
  for i = 0; i < max_tags; i = i + 1 {
    let (name, tone) = self.tags[i]
    let safe_tone = match tone {
      "success" | "danger" | "warning" | "info" | "muted" => tone
      _ => "muted"
    }
    if name.trim().to_owned() != "" {
      let t : Map[String, Json] = Map([])
      t["name"] = Json::string(name)
      t["tone"] = Json::string(safe_tone)
      tag_arr.push(Json::object(t))
    }
  }
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string(self.open_key)
  open_obj["query"] = Json::object(self.open_query)

  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["title"] = Json::string(self.title)
  obj["desc"] = Json::string(self.desc)
  obj["activity"] = Json::string(self.activity)
  obj["icon"] = Json::string("")
  obj["tags"] = Json::array(tag_arr)
  obj["open"] = Json::object(open_obj)
  Json::object(obj)
}

///|
pub fn parse_non_neg_int(raw : String, default_val : Int) -> Int {
  let s = raw.trim()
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
/// Normalize ISO-8601 or date strings into "YYYY-MM-DD HH:MM:SS" for contract §1.5 `activity`.
pub fn normalize_activity_ts(raw : String) -> String {
  let s = raw.trim().to_owned()
  if s == "" {
    let now = @plugin_kit.now_iso()
    return normalize_activity_ts(now)
  }
  if s.length() >= 19 {
    let base = s[:19].to_owned().replace(old="T", new=" ")
    return base
  }
  if s.length() == 10 {
    return "\{s} 00:00:00"
  }
  s.replace(old="T", new=" ").replace(old="Z", new="")
}

///|
/// Collapse whitespace/newlines into clean single-line plain text with bounded length.
fn clean_plain_text(raw : String, max_chars~ : Int = 180) -> String {
  let buf = StringBuilder()
  let mut prev_space = true
  let mut count = 0
  let mut truncated = false
  for ch in raw {
    let is_ws = ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t'
    if is_ws {
      if !prev_space {
        if count < max_chars {
          buf.write_char(' ')
          count = count + 1
        } else {
          truncated = true
          break
        }
        prev_space = true
      }
    } else {
      if count < max_chars {
        buf.write_char(ch)
        count = count + 1
      } else {
        truncated = true
        break
      }
      prev_space = false
    }
  }
  let res = buf.to_string().trim().to_owned()
  if truncated {
    "\{res}…"
  } else {
    res
  }
}

///|
fn split_search_tokens(raw_term : String) -> Array[String] {
  let out : Array[String] = []
  let lower = raw_term.trim().to_owned().to_lower()
  if lower == "" {
    return out
  }
  for part in lower.split(" ") {
    let tok = part.trim().to_owned()
    if tok != "" {
      out.push(tok)
    }
  }
  out
}

///|
fn match_score(
  tokens : Array[String],
  primary_codes : String,
  primary_title : String,
  secondary_text : String,
) -> Int {
  if tokens.length() == 0 {
    return 0
  }
  let codes_l = primary_codes.to_lower()
  let title_l = primary_title.to_lower()
  let sec_l = secondary_text.to_lower()
  let combined = "\{codes_l} \{title_l} \{sec_l}"
  for tok in tokens {
    if !combined.contains(tok) {
      return 0
    }
  }
  let mut score = 10
  for tok in tokens {
    if codes_l.contains(tok) {
      score = score + 100
    } else if title_l.contains(tok) {
      score = score + 50
    } else {
      score = score + 15
    }
  }
  score
}

///|
fn localize_stop_status(status : String, is_en : Bool) -> (String, String) {
  match status {
    "cleared" => (if is_en { "Cleared" } else { "已核清" }, "success")
    "delivered" => (if is_en { "Delivered" } else { "已签收" }, "success")
    "partial" => (if is_en { "Partial POD" } else { "部分签收" }, "warning")
    "failed" => (if is_en { "Failed" } else { "投递失败" }, "danger")
    "arrived" => (if is_en { "Arrived" } else { "已到站" }, "info")
    "loaded" => (if is_en { "Loaded" } else { "已装车" }, "info")
    "pending" => (if is_en { "Pending" } else { "待配送" }, "muted")
    _ => (status, "muted")
  }
}

///|
fn localize_route_status(status : String, is_en : Bool) -> (String, String) {
  match status {
    "closed" => (if is_en { "Closed" } else { "已核清关闭" }, "success")
    "in_transit" => (if is_en { "In Transit" } else { "配送中" }, "info")
    "dispatched" => (if is_en { "Dispatched" } else { "已派单" }, "warning")
    "loaded" => (if is_en { "Loaded" } else { "已装车" }, "info")
    "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
    _ => (status, "muted")
  }
}

///|
fn collect_stop_orders_and_items(
  stop : DeliveryStop,
) -> (String, String, String, String) {
  let orders : Array[String] = []
  let cgn_nos : Array[String] = []
  let skus : Array[String] = []
  let item_parts : Array[String] = []
  for c in stop.consignments {
    if c.order_no != "" && !orders.contains(c.order_no) {
      orders.push(c.order_no)
    }
    if c.consignment_no != "" {
      cgn_nos.push(c.consignment_no)
    }
    for l in c.lines {
      if l.order_no != "" && !orders.contains(l.order_no) {
        orders.push(l.order_no)
      }
      if l.sku != "" && !skus.contains(l.sku) {
        skus.push(l.sku)
      }
      item_parts.push("\{l.sku} \{l.item_name} \{l.exception_reason} \{l.loss_resolution_note}")
    }
  }
  (
    orders.join(", "),
    cgn_nos.join(" "),
    skus.join(" "),
    item_parts.join(" "),
  )
}

///|
/// Execute federated search across visible delivery entities:
/// - Delivery stops / waybills & POD receipts (visibility: all for admin/dispatcher/clerk; own assigned stops for driver)
/// - Delivery routes (visibility: all for admin/dispatcher/clerk; own assigned routes for driver)
/// - Delivery exceptions / variances (visibility: admin/dispatcher/clerk only)
/// - Return handoffs (visibility: admin/dispatcher/clerk only)
pub fn Store::unified_search(
  self : Store,
  user : AuthUser,
  raw_term : String,
  limit~ : Int = 10,
  offset~ : Int = 0,
  is_en~ : Bool = false,
) -> Json {
  let tokens = split_search_tokens(raw_term)
  let safe_limit = if limit < 1 { 1 } else if limit > 50 { 50 } else { limit }
  let safe_offset = if offset < 0 { 0 } else { offset }

  if tokens.length() == 0 {
    let empty_res : Map[String, Json] = Map([])
    empty_res["entries"] = Json::array([])
    empty_res["isPaginated"] = Json::boolean(false)
    empty_res["cursor"] = Json::null()
    return Json::object(empty_res)
  }

  let hits : Array[UnifiedSearchEntry] = []
  let can_view_all = user.can_view_all()

  // 1. Visible routes & stops
  let visible_routes = if can_view_all {
    self.list_routes()
  } else {
    self.list_routes(driver_user_id=user.userid)
  }
  let visible_stops = if can_view_all {
    let flat : Array[DeliveryStop] = []
    for r in visible_routes {
      for s in r.stops {
        flat.push(s)
      }
    }
    flat
  } else {
    // Drivers see stops assigned directly to them (supports single-stop reassignment too)
    self.list_stops_for_driver(user.userid)
  }

  // 1a. Search Delivery Stops / Waybills & POD Receipts
  for s in visible_stops {
    let (orders_str, cgn_str, skus_str, items_str) = collect_stop_orders_and_items(s)
    let codes = "\{s.stop_no} \{s.pod_no} \{s.route_no} \{orders_str} \{cgn_str} \{skus_str}"
    let title_hay = "\{s.customer_name} \{s.signer_name} \{s.contact_name}"
    let sec_hay = "\{s.address} \{s.zone} \{s.contact_phone} \{s.driver_name} \{s.notes} \{s.proxy_reason} \{items_str}"
    let score = match_score(tokens, codes, title_hay, sec_hay)
    if score > 0 {
      let has_pod = s.pod_no != ""
      let (st_label, st_tone) = localize_stop_status(s.status, is_en)
      let tags : Array[(String, String)] = []
      if has_pod {
        tags.push((if is_en { "POD Receipt" } else { "签收单" }, "info"))
        tags.push((st_label, st_tone))
        if s.conservation.pending_return_qty > 0 || s.conservation.pending_loss_qty > 0 {
          tags.push((if is_en { "Uncleared" } else { "待核清" }, "danger"))
        } else if s.is_proxy_sign {
          tags.push((if is_en { "Proxy" } else { "代收" }, "warning"))
        }
      } else {
        tags.push((if is_en { "Delivery Stop" } else { "配送运单" }, "info"))
        tags.push((st_label, st_tone))
        if s.zone != "" {
          tags.push((s.zone, "muted"))
        }
      }

      let order_label = if orders_str != "" { orders_str } else { s.route_no }
      let driver_label = if s.driver_name != "" {
        s.driver_name
      } else if is_en {
        "Unassigned"
      } else {
        "待分派"
      }
      let desc_raw = if has_pod {
        let signer = if s.signer_name != "" { s.signer_name } else { "—" }
        if is_en {
          "Stop \{s.stop_no} · Order \{order_label} · Signer \{signer} · Signed \{s.conservation.signed_qty}/\{s.conservation.dispatched_qty} · \{s.address}"
        } else {
          "运单 \{s.stop_no} · 订单 \{order_label} · 签收人 \{signer} · 实收 \{s.conservation.signed_qty}/\{s.conservation.dispatched_qty} · \{s.address}"
        }
      } else if is_en {
        "Route \{s.route_no} · Order \{order_label} · Driver \{driver_label} · Dispatched \{s.conservation.dispatched_qty} · \{s.address}"
      } else {
        "线路 \{s.route_no} · 订单 \{order_label} · 司机 \{driver_label} · 发运 \{s.conservation.dispatched_qty} · \{s.address}"
      }

      let q : Map[String, Json] = Map([])
      if has_pod {
        q["tab"] = Json::string("pods")
        q["stop_id"] = Json::string(s.id)
      } else {
        q["tab"] = Json::string("today")
        q["stop_id"] = Json::string(s.id)
      }

      let ts = if s.completed_at != "" { s.completed_at } else { s.updated_at }
      hits.push({
        id: if has_pod { "pod:\{s.id}" } else { "stop:\{s.id}" },
        title: if has_pod {
          "\{s.pod_no} · \{s.customer_name}"
        } else {
          "\{s.stop_no} · \{s.customer_name}"
        },
        desc: clean_plain_text(desc_raw),
        activity: normalize_activity_ts(ts),
        tags,
        open_key: "home",
        open_query: q,
        score: score + 20,
      })
    }
  }

  // 1b. Search Delivery Routes
  for r in visible_routes {
    let codes = "\{r.route_no} \{r.vehicle_no} \{r.route_date}"
    let title_hay = "\{r.title} \{r.template_name}"
    let sec_hay = "\{r.depot_name} \{r.zone} \{r.driver_name} \{r.notes}"
    let score = match_score(tokens, codes, title_hay, sec_hay)
    if score > 0 {
      let (st_label, st_tone) = localize_route_status(r.status, is_en)
      let tags : Array[(String, String)] = [
        (if is_en { "Route" } else { "配送线路" }, "info"),
        (st_label, st_tone),
      ]
      if r.status != "closed" &&
        (r.conservation.pending_return_qty > 0 || r.conservation.pending_loss_qty > 0) {
        tags.push((if is_en { "Uncleared" } else { "待核清" }, "danger"))
      }

      let drv = if r.driver_name != "" {
        r.driver_name
      } else if is_en {
        "Unassigned"
      } else {
        "待分派"
      }
      let veh = if r.vehicle_no != "" { r.vehicle_no } else { "—" }
      let dep = if r.depot_name != "" { r.depot_name } else { "—" }
      let desc_raw = if is_en {
        "Date \{r.route_date} · Driver \{drv} · Vehicle \{veh} · Depot \{dep} · \{r.stops.length()} stops · Signed \{r.conservation.signed_qty}/\{r.conservation.dispatched_qty}"
      } else {
        "日期 \{r.route_date} · 司机 \{drv} · 车辆 \{veh} · 发运仓 \{dep} · \{r.stops.length()} 站 · 实收 \{r.conservation.signed_qty}/\{r.conservation.dispatched_qty}"
      }

      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("dispatch")
      q["route_id"] = Json::string(r.id)

      let ts = if r.closed_at != "" { r.closed_at } else { r.updated_at }
      hits.push({
        id: "route:\{r.id}",
        title: "\{r.route_no} · \{r.title}",
        desc: clean_plain_text(desc_raw),
        activity: normalize_activity_ts(ts),
        tags,
        open_key: "home",
        open_query: q,
        score: score + 10,
      })
    }
  }

  // 2. Exceptions & Return Handoffs (strictly restricted to can_view_all roles: admin/dispatcher/clerk)
  if can_view_all {
    // 2a. Exception lines (rejections, shortages, damages, pending redeliveries)
    for r in visible_routes {
      for s in r.stops {
        for c in s.consignments {
          for l in c.lines {
            let p_ret = l.pending_return_qty()
            let p_loss = l.pending_loss_qty()
            let p_redel = if l.redelivery_dispatched { 0 } else { l.redelivery_qty }
            let has_exc = p_ret > 0 ||
              p_loss > 0 ||
              p_redel > 0 ||
              l.rejected_qty > 0 ||
              l.shortage_qty > 0 ||
              l.damaged_qty > 0
            if !has_exc {
              continue
            }
            let codes = "\{l.order_no} \{l.sku} \{s.stop_no} \{r.route_no}"
            let title_hay = "\{l.item_name} \{s.customer_name}"
            let sec_hay = "\{l.exception_reason} \{l.loss_resolution_note} \{s.driver_name} \{s.address}"
            let score = match_score(tokens, codes, title_hay, sec_hay)
            if score > 0 {
              let is_cleared = p_ret == 0 && p_loss == 0 && p_redel == 0
              let tags : Array[(String, String)] = [
                (if is_en { "Exception" } else { "异常单" }, "warning"),
                if is_cleared {
                  (if is_en { "Cleared" } else { "已核清" }, "success")
                } else {
                  (if is_en { "Uncleared" } else { "未核清" }, "danger")
                },
              ]
              if p_ret > 0 {
                tags.push((if is_en { "Pending Return" } else { "待返仓" }, "warning"))
              } else if p_loss > 0 {
                tags.push((if is_en { "Pending Loss" } else { "待裁损" }, "danger"))
              }

              let reason_part = if l.exception_reason != "" {
                " · \{l.exception_reason}"
              } else {
                ""
              }
              let desc_raw = if is_en {
                "Customer \{s.customer_name} · Stop \{s.stop_no} · Rejected \{l.rejected_qty} (Pending \{p_ret}) · Loss \{l.shortage_qty + l.damaged_qty} (Pending \{p_loss})\{reason_part}"
              } else {
                "客户 \{s.customer_name} · 运单 \{s.stop_no} · 拒收 \{l.rejected_qty}（待返仓 \{p_ret}）· 少损 \{l.shortage_qty + l.damaged_qty}（待裁 \{p_loss}）\{reason_part}"
              }

              let q : Map[String, Json] = Map([])
              q["tab"] = Json::string("exceptions")
              q["line_id"] = Json::string(l.id)
              q["stop_id"] = Json::string(s.id)

              hits.push({
                id: "exc:\{l.id}",
                title: "\{l.order_no} · \{l.sku} \{l.item_name}",
                desc: clean_plain_text(desc_raw),
                activity: normalize_activity_ts(l.updated_at),
                tags,
                open_key: "home",
                open_query: q,
                score,
              })
            }
          }
        }
      }
    }

    // 2b. Return Handoffs
    let handoffs = self.list_return_handoffs()
    for h in handoffs {
      let codes = "\{h.handoff_no} \{h.order_no} \{h.sku} \{h.stop_no} \{h.route_no} \{h.scan_code}"
      let title_hay = "\{h.customer_name} \{h.item_name}"
      let sec_hay = "\{h.reason} \{h.received_by_name} \{h.condition}"
      let score = match_score(tokens, codes, title_hay, sec_hay)
      if score > 0 {
        let cond_tag = if h.condition == "intact" {
          (if is_en { "Intact" } else { "品相完好" }, "success")
        } else {
          (if is_en { "Damaged" } else { "破损退回" }, "warning")
        }
        let tags : Array[(String, String)] = [
          (if is_en { "Return Handoff" } else { "返仓销账" }, "info"),
          cond_tag,
        ]
        let reason_part = if h.reason != "" { " · \{h.reason}" } else { "" }
        let scan_label = if h.scan_code != "" { h.scan_code } else { "—" }
        let desc_raw = if is_en {
          "SKU \{h.sku} \{h.item_name} · Qty \{h.qty} · Scan \{scan_label} · Clerk \{h.received_by_name}\{reason_part}"
        } else {
          "商品 \{h.sku} \{h.item_name} · 数量 \{h.qty} · 扫码 \{scan_label} · 复核 \{h.received_by_name}\{reason_part}"
        }

        let q : Map[String, Json] = Map([])
        q["tab"] = Json::string("exceptions")
        q["handoff_id"] = Json::string(h.id)

        hits.push({
          id: "handoff:\{h.id}",
          title: "\{h.handoff_no} · \{h.customer_name} (\{h.order_no})",
          desc: clean_plain_text(desc_raw),
          activity: normalize_activity_ts(h.created_at),
          tags,
          open_key: "home",
          open_query: q,
          score,
        })
      }
    }
  }

  // Sort deterministically: score DESC, activity DESC, id ASC
  hits.sort_by(fn(a, b) {
    if a.score != b.score {
      return b.score.compare(a.score)
    }
    if a.activity != b.activity {
      return b.activity.compare(a.activity)
    }
    a.id.compare(b.id)
  })

  let total = hits.length()
  let entries : Array[Json] = []
  let end_idx = if safe_offset + safe_limit < total {
    safe_offset + safe_limit
  } else {
    total
  }
  if safe_offset < total {
    for i = safe_offset; i < end_idx; i = i + 1 {
      entries.push(hits[i].to_json())
    }
  }
  let has_more = entries.length() > 0 && end_idx < total

  let res : Map[String, Json] = Map([])
  res["entries"] = Json::array(entries)
  res["isPaginated"] = Json::boolean(has_more)
  res["cursor"] = if has_more {
    Json::string(end_idx.to_string())
  } else {
    Json::null()
  }
  Json::object(res)
}
