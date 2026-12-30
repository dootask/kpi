///|
/// Federated unified search (`GET /api/unified-search`) for Procurement.
/// Enforces per-user visibility boundaries across Purchase Requests, Purchase Orders,
/// Suppliers, Accounts Payable, and Procurement Catalog.

///|
priv struct UnifiedSearchHit {
  score : Int
  activity : String
  id : String
  entry : Json
}

///|
pub fn parse_non_neg_int(raw : String, fallback : Int) -> Int {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return fallback
  }
  let parsed = @string.parse_int(trimmed) catch { _ => return fallback }
  if parsed < 0 {
    fallback
  } else {
    parsed
  }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(tone)
  Json::object(t)
}

///|
fn format_money_compact(val : Double) -> String {
  let rounded = round2(val)
  let whole = rounded.to_int64()
  if (rounded - whole.to_double()).abs() < 0.005 {
    "¥\{whole}"
  } else {
    "¥\{rounded}"
  }
}

///|
fn truncate_snippet(text : String, max_chars : Int) -> String {
  let clean = text.trim().to_owned()
  let chars = clean.to_array()
  if chars.length() <= max_chars {
    return clean
  }
  let buf = StringBuilder()
  for i = 0; i < max_chars; i = i + 1 {
    buf.write_char(chars[i])
  }
  buf.write_string("…")
  buf.to_string()
}

///|
fn pr_status_meta(status : String, is_en : Bool) -> (String, String, String) {
  match status {
    "draft" => (if is_en { "Draft" } else { "草稿" }, "muted", "草稿 draft")
    "pending_approval" =>
      (if is_en { "Pending" } else { "待审批" }, "warning", "待审批 pending approval")
    "comparing" =>
      (if is_en { "Comparing" } else { "比价中" }, "info", "比价中 comparing quote")
    "ordered" =>
      (if is_en { "Ordered" } else { "已下单" }, "success", "已下单 ordered")
    "rejected" =>
      (if is_en { "Rejected" } else { "已驳回" }, "danger", "已驳回 rejected")
    _ => (status, "muted", status)
  }
}

///|
fn po_status_meta(status : String, is_en : Bool) -> (String, String, String) {
  match status {
    "pending_confirm" =>
      (if is_en { "Pending" } else { "待确认" }, "warning", "待确认 pending confirm")
    "ordered" =>
      (if is_en { "Ordered" } else { "已下单" }, "info", "已下单 ordered")
    "partial_received" =>
      (if is_en { "Partial" } else { "部分到货" }, "warning", "部分到货 partial received")
    "completed" =>
      (if is_en { "Completed" } else { "已完成" }, "success", "已完成 completed")
    "cancelled" =>
      (if is_en { "Cancelled" } else { "已取消" }, "muted", "已取消 cancelled")
    _ => (status, "muted", status)
  }
}

///|
fn ap_status_meta(status : String, is_en : Bool) -> (String, String, String) {
  match status {
    "paid" => (if is_en { "Paid" } else { "已结清" }, "success", "已结清 paid")
    "overdue" => (if is_en { "Overdue" } else { "已逾期" }, "danger", "已逾期 overdue")
    "partial" => (if is_en { "Partial" } else { "部分付款" }, "warning", "部分付款 partial")
    "unpaid" => (if is_en { "Unpaid" } else { "待付款" }, "info", "待付款 unpaid")
    _ => (status, "muted", status)
  }
}

///|
fn supplier_category_meta(category : String, is_en : Bool) -> (String, String) {
  match category {
    "it_hardware" =>
      (if is_en { "IT Hardware" } else { "IT 硬件" }, "it 硬件 硬件 it_hardware hardware")
    "office" => (if is_en { "Office" } else { "办公行政" }, "办公 行政 office")
    "software" => (if is_en { "Software" } else { "软件服务" }, "软件 服务 software")
    "marketing" => (if is_en { "Marketing" } else { "市场营销" }, "市场 营销 marketing")
    "industrial" => (if is_en { "Industrial" } else { "工业器材" }, "工业 器材 industrial")
    "service" => (if is_en { "Service" } else { "专业服务" }, "服务 service")
    _ => (category, category)
  }
}

///|
fn Store::list_pr_ids_for_step_approver(
  self : Store,
  userid : Int32,
) -> Map[String, Bool] raise @plugin_kit.ApiFail {
  let out : Map[String, Bool] = Map([])
  if userid <= 0 {
    return out
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT pr_id FROM request_approval_steps WHERE approver_id = ?1 OR acted_by = ?1",
  )
  bind_int(stmt, 1, userid)
  try {
    while stmt.step() {
      let pid = col_str(stmt, 0)
      if pid != "" {
        out[pid] = true
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_all_pr_items_grouped(
  self : Store,
) -> Map[String, Array[PrItem]] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, pr_id, line_no, item_name, spec, unit, quantity,
      #|  estimated_unit_price, estimated_amount, remark
      #|FROM pr_items
      #|ORDER BY pr_id ASC, line_no ASC
    ),
  )
  let grouped : Map[String, Array[PrItem]] = Map([])
  try {
    while stmt.step() {
      let item : PrItem = {
        id: col_str(stmt, 0),
        pr_id: col_str(stmt, 1),
        line_no: col_int(stmt, 2),
        item_name: col_str(stmt, 3),
        spec: col_str(stmt, 4),
        unit: col_str(stmt, 5),
        quantity: col_double(stmt, 6),
        estimated_unit_price: col_double(stmt, 7),
        estimated_amount: col_double(stmt, 8),
        remark: col_str(stmt, 9),
      }
      match grouped.get(item.pr_id) {
        Some(arr) => arr.push(item)
        None => grouped[item.pr_id] = [item]
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  grouped
}

///|
fn Store::list_all_po_items_grouped(
  self : Store,
) -> Map[String, Array[PoItem]] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, po_id, pr_item_id, line_no, item_name, spec, unit,
      #|  quantity, unit_price, tax_rate, line_subtotal, line_tax, line_total,
      #|  received_qty, qualified_qty, defect_qty
      #|FROM po_items
      #|ORDER BY po_id ASC, line_no ASC
    ),
  )
  let grouped : Map[String, Array[PoItem]] = Map([])
  try {
    while stmt.step() {
      let item : PoItem = {
        id: col_str(stmt, 0),
        po_id: col_str(stmt, 1),
        pr_item_id: col_str(stmt, 2),
        line_no: col_int(stmt, 3),
        item_name: col_str(stmt, 4),
        spec: col_str(stmt, 5),
        unit: col_str(stmt, 6),
        quantity: col_double(stmt, 7),
        unit_price: col_double(stmt, 8),
        tax_rate: col_double(stmt, 9),
        line_subtotal: col_double(stmt, 10),
        line_tax: col_double(stmt, 11),
        line_total: col_double(stmt, 12),
        received_qty: col_double(stmt, 13),
        qualified_qty: col_double(stmt, 14),
        defect_qty: col_double(stmt, 15),
      }
      match grouped.get(item.po_id) {
        Some(arr) => arr.push(item)
        None => grouped[item.po_id] = [item]
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  grouped
}

///|
fn build_entry_json(
  id : String,
  title : String,
  desc : String,
  activity : String,
  tags : Array[Json],
  query : Map[String, Json],
) -> Json {
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(id)
  entry["title"] = Json::string(title)
  entry["desc"] = Json::string(desc)
  entry["activity"] = Json::string(activity)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
/// Execute federated search across visible procurement entities for `user`.
/// Returns `(entries, is_paginated, next_cursor)`.
pub fn Store::unified_search(
  self : Store,
  user : AuthUser,
  raw_term : String,
  limit : Int,
  offset : Int,
  is_en : Bool,
) -> (Array[Json], Bool, String?) raise @plugin_kit.ApiFail {
  let kw = raw_term.trim().to_owned().to_lower()
  if kw == "" {
    return ([], false, None)
  }

  let can_see_all = user.is_admin || user.is_buyer
  let step_approver_pr_ids = if can_see_all {
    Map([])
  } else {
    self.list_pr_ids_for_step_approver(user.userid)
  }

  let all_prs = self.list_purchase_requests()
  let pr_items_map = self.list_all_pr_items_grouped()
  let visible_pr_ids : Map[String, Bool] = Map([])
  let hits : Array[UnifiedSearchHit] = []

  // 1. Purchase Requests
  for pr in all_prs {
    let visible = can_see_all ||
      pr.requester_id == user.userid ||
      pr.created_by == user.userid ||
      pr.approver_id == user.userid ||
      step_approver_pr_ids.contains(pr.id)
    if !visible {
      continue
    }
    visible_pr_ids[pr.id] = true

    let items = pr_items_map.get(pr.id).unwrap_or([])
    let item_buf = StringBuilder()
    let mut first_item_name = ""
    for it in items {
      if first_item_name == "" && it.item_name != "" {
        first_item_name = it.item_name
      }
      item_buf.write_string(" ")
      item_buf.write_string(it.item_name)
      item_buf.write_string(" ")
      item_buf.write_string(it.spec)
      item_buf.write_string(" ")
      item_buf.write_string(it.remark)
    }
    let items_text = item_buf.to_string()
    let (status_label, status_tone, status_kw) = pr_status_meta(pr.status, is_en)
    let urgency_kw = match pr.urgency {
      "critical" => "critical 特急"
      "urgent" => "urgent 紧急"
      _ => "normal 普通"
    }
    let hay = "\{pr.pr_no} \{pr.title} \{pr.department} \{pr.requester_name} \{pr.approver_name} \{pr.reason} \{pr.status} \{status_kw} \{urgency_kw} \{items_text}"
      .to_lower()
    if !hay.contains(kw) {
      continue
    }

    let score = if pr.pr_no.to_lower().contains(kw) {
      100
    } else if pr.title.to_lower().contains(kw) {
      90
    } else if items_text.to_lower().contains(kw) {
      80
    } else {
      70
    }

    let desc_parts : Array[String] = []
    if pr.department != "" {
      desc_parts.push(pr.department)
    }
    if pr.requester_name != "" {
      desc_parts.push(
        if is_en {
          "Requester \{pr.requester_name}"
        } else {
          "申请人 \{pr.requester_name}"
        },
      )
    }
    if pr.estimated_total > 0.0 {
      desc_parts.push(
        if is_en {
          "Est. \{format_money_compact(pr.estimated_total)}"
        } else {
          "预估 \{format_money_compact(pr.estimated_total)}"
        },
      )
    }
    if first_item_name != "" {
      desc_parts.push(first_item_name)
    } else if pr.reason != "" {
      desc_parts.push(pr.reason)
    }

    let tags : Array[Json] = [
      make_search_tag(
        if is_en { "Purchase Request" } else { "请购单" },
        "info",
      ),
      make_search_tag(status_label, status_tone),
    ]
    if pr.urgency == "critical" {
      tags.push(
        make_search_tag(if is_en { "Critical" } else { "特急" }, "danger"),
      )
    } else if pr.urgency == "urgent" {
      tags.push(
        make_search_tag(if is_en { "Urgent" } else { "紧急" }, "warning"),
      )
    }

    let q : Map[String, Json] = Map([])
    q["tab"] = Json::string("requests")
    q["requestId"] = Json::string(pr.id)

    let id = "pr:\{pr.id}"
    let title = "\{pr.pr_no} · \{pr.title}"
    let desc = truncate_snippet(desc_parts.join(" · "), 140)
    hits.push({
      score,
      activity: pr.updated_at,
      id,
      entry: build_entry_json(id, title, desc, pr.updated_at, tags, q),
    })
  }

  // 2. Purchase Orders
  let all_pos = self.list_purchase_orders()
  let po_items_map = self.list_all_po_items_grouped()
  let visible_supplier_ids : Map[String, Bool] = Map([])

  for po in all_pos {
    let visible = can_see_all ||
      po.buyer_id == user.userid ||
      po.approver_id == user.userid ||
      po.created_by == user.userid ||
      (po.pr_id != "" && visible_pr_ids.contains(po.pr_id))
    if !visible {
      continue
    }
    if po.supplier_id != "" {
      visible_supplier_ids[po.supplier_id] = true
    }

    let items = po_items_map.get(po.id).unwrap_or([])
    let item_buf = StringBuilder()
    let mut first_item_name = ""
    for it in items {
      if first_item_name == "" && it.item_name != "" {
        first_item_name = it.item_name
      }
      item_buf.write_string(" ")
      item_buf.write_string(it.item_name)
      item_buf.write_string(" ")
      item_buf.write_string(it.spec)
    }
    let items_text = item_buf.to_string()
    let (status_label, status_tone, status_kw) = po_status_meta(po.status, is_en)
    let hay = "\{po.po_no} \{po.pr_no} \{po.supplier_name} \{po.department} \{po.buyer_name} \{po.approver_name} \{po.notes} \{po.payment_terms} \{po.status} \{status_kw} \{items_text}"
      .to_lower()
    if !hay.contains(kw) {
      continue
    }

    let score = if po.po_no.to_lower().contains(kw) {
      98
    } else if po.supplier_name.to_lower().contains(kw) {
      88
    } else if items_text.to_lower().contains(kw) {
      78
    } else {
      68
    }

    let desc_parts : Array[String] = []
    if po.department != "" {
      desc_parts.push(po.department)
    }
    if po.total_amount > 0.0 {
      desc_parts.push(
        if is_en {
          "Total \{format_money_compact(po.total_amount)}"
        } else {
          "含税 \{format_money_compact(po.total_amount)}"
        },
      )
    }
    if first_item_name != "" {
      desc_parts.push(first_item_name)
    } else if po.notes != "" {
      desc_parts.push(po.notes)
    }

    let tags : Array[Json] = [
      make_search_tag(
        if is_en { "Purchase Order" } else { "采购单" },
        "info",
      ),
      make_search_tag(status_label, status_tone),
    ]
    if po.has_open_qc_issue {
      tags.push(
        make_search_tag(if is_en { "QC Issue" } else { "质检异常" }, "danger"),
      )
    }

    let q : Map[String, Json] = Map([])
    q["tab"] = Json::string("orders")
    q["orderId"] = Json::string(po.id)

    let id = "po:\{po.id}"
    let title = if po.supplier_name != "" {
      "\{po.po_no} · \{po.supplier_name}"
    } else {
      po.po_no
    }
    let desc = truncate_snippet(desc_parts.join(" · "), 140)
    hits.push({
      score,
      activity: po.updated_at,
      id,
      entry: build_entry_json(id, title, desc, po.updated_at, tags, q),
    })
  }

  // 3. Suppliers (admins/buyers see all; regular users only see suppliers linked to visible POs)
  let all_suppliers = self.list_suppliers()
  for sup in all_suppliers {
    let visible = can_see_all || visible_supplier_ids.contains(sup.id)
    if !visible {
      continue
    }
    let (cat_label, cat_kw) = supplier_category_meta(sup.category, is_en)
    let st_kw = if sup.status == "active" {
      "active 启用"
    } else {
      "inactive 停用 已停用"
    }
    let hay = "\{sup.code} \{sup.name} \{sup.category} \{cat_kw} \{sup.contact_name} \{sup.contact_phone} \{sup.contact_email} \{sup.payment_terms} \{sup.tier} \{sup.computed_tier} \{st_kw} \{sup.notes}"
      .to_lower()
    if !hay.contains(kw) {
      continue
    }

    let score = if sup.code.to_lower().contains(kw) ||
      sup.name.to_lower().contains(kw) {
      92
    } else {
      65
    }

    let desc_parts : Array[String] = [cat_label]
    if sup.contact_name != "" {
      desc_parts.push(
        if is_en {
          "Contact \{sup.contact_name}"
        } else {
          "联系人 \{sup.contact_name}"
        },
      )
    }
    if sup.payment_terms != "" {
      desc_parts.push(sup.payment_terms)
    }
    desc_parts.push(
      if is_en {
        "Score \{round1(sup.composite_score)}"
      } else {
        "综合评分 \{round1(sup.composite_score)}"
      },
    )

    let tags : Array[Json] = [
      make_search_tag(if is_en { "Supplier" } else { "供应商" }, "muted"),
    ]
    if sup.status == "inactive" {
      tags.push(
        make_search_tag(if is_en { "Inactive" } else { "已停用" }, "muted"),
      )
    } else {
      let tier_tone = match sup.computed_tier {
        "S" | "A" => "success"
        "B" => "info"
        _ => "warning"
      }
      let tier_name = if is_en {
        "Tier \{sup.computed_tier}"
      } else {
        "\{sup.computed_tier}级"
      }
      tags.push(make_search_tag(tier_name, tier_tone))
      if cat_label != "" {
        tags.push(make_search_tag(cat_label, "info"))
      }
    }

    let q : Map[String, Json] = Map([])
    q["tab"] = Json::string("suppliers")
    q["supplierId"] = Json::string(sup.id)

    let id = "sup:\{sup.id}"
    let title = if sup.code != "" {
      "\{sup.name} (\{sup.code})"
    } else {
      sup.name
    }
    let desc = truncate_snippet(desc_parts.join(" · "), 140)
    hits.push({
      score,
      activity: sup.updated_at,
      id,
      entry: build_entry_json(id, title, desc, sup.updated_at, tags, q),
    })
  }

  // 4. Accounts Payable (finance/procurement admins only)
  if user.is_admin {
    let all_aps = self.list_payables()
    for ap in all_aps {
      let (st_label, st_tone, st_kw) = ap_status_meta(ap.status, is_en)
      let hay = "\{ap.ap_no} \{ap.po_no} \{ap.supplier_name} \{ap.invoice_no} \{ap.notes} \{ap.status} \{st_kw}"
        .to_lower()
      if !hay.contains(kw) {
        continue
      }

      let score = if ap.ap_no.to_lower().contains(kw) ||
        (ap.invoice_no != "" && ap.invoice_no.to_lower().contains(kw)) {
        86
      } else {
        62
      }

      let desc_parts : Array[String] = []
      if ap.po_no != "" {
        desc_parts.push(if is_en { "PO \{ap.po_no}" } else { "关联 \{ap.po_no}" })
      }
      desc_parts.push(
        if is_en {
          "Unpaid \{format_money_compact(ap.unpaid_amount)} / \{format_money_compact(ap.total_amount)}"
        } else {
          "未付 \{format_money_compact(ap.unpaid_amount)} / 应付 \{format_money_compact(ap.total_amount)}"
        },
      )
      if ap.due_date != "" {
        desc_parts.push(if is_en { "Due \{ap.due_date}" } else { "到期 \{ap.due_date}" })
      }

      let tags : Array[Json] = [
        make_search_tag(if is_en { "Payable" } else { "应付账款" }, "muted"),
        make_search_tag(st_label, st_tone),
      ]
      if ap.overdue_days > 0 {
        tags.push(
          make_search_tag(
            if is_en {
              "\{ap.overdue_days}d overdue"
            } else {
              "逾期\{ap.overdue_days}天"
            },
            "danger",
          ),
        )
      }

      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("payables")
      q["payableId"] = Json::string(ap.id)

      let id = "ap:\{ap.id}"
      let title = if ap.supplier_name != "" {
        "\{ap.ap_no} · \{ap.supplier_name}"
      } else {
        ap.ap_no
      }
      let desc = truncate_snippet(desc_parts.join(" · "), 140)
      hits.push({
        score,
        activity: ap.updated_at,
        id,
        entry: build_entry_json(id, title, desc, ap.updated_at, tags, q),
      })
    }
  }

  // 5. Procurement Catalog (admins and buyers)
  if can_see_all {
    let all_cats = self.list_catalog_items()
    for cat in all_cats {
      let (cat_label, cat_kw) = supplier_category_meta(cat.category, is_en)
      let st_kw = if cat.status == "active" {
        "active 启用"
      } else {
        "inactive 停用"
      }
      let hay = "\{cat.sku} \{cat.item_name} \{cat.spec} \{cat.category} \{cat_kw} \{cat.preferred_supplier_name} \{cat.notes} \{st_kw}"
        .to_lower()
      if !hay.contains(kw) {
        continue
      }

      let score = if cat.sku.to_lower().contains(kw) ||
        cat.item_name.to_lower().contains(kw) {
        84
      } else {
        60
      }

      let desc_parts : Array[String] = []
      if cat.spec != "" {
        desc_parts.push(cat.spec)
      }
      if cat.agreement_price > 0.0 {
        desc_parts.push(
          if is_en {
            "Agreement \{format_money_compact(cat.agreement_price)}/\{cat.unit}"
          } else {
            "协议价 \{format_money_compact(cat.agreement_price)}/\{cat.unit}"
          },
        )
      }
      if cat.preferred_supplier_name != "" {
        desc_parts.push(cat.preferred_supplier_name)
      }

      let tags : Array[Json] = [
        make_search_tag(if is_en { "Catalog" } else { "采购目录" }, "muted"),
        make_search_tag(
          if cat.status == "active" {
            if is_en { "Active" } else { "启用" }
          } else if is_en {
            "Inactive"
          } else {
            "停用"
          },
          if cat.status == "active" { "success" } else { "muted" },
        ),
      ]
      if cat_label != "" {
        tags.push(make_search_tag(cat_label, "info"))
      }

      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("catalog")
      q["catalogId"] = Json::string(cat.id)

      let id = "cat:\{cat.id}"
      let title = if cat.sku != "" {
        "\{cat.sku} · \{cat.item_name}"
      } else {
        cat.item_name
      }
      let desc = truncate_snippet(desc_parts.join(" · "), 140)
      hits.push({
        score,
        activity: cat.updated_at,
        id,
        entry: build_entry_json(id, title, desc, cat.updated_at, tags, q),
      })
    }
  }

  // Sort by score DESC, activity DESC, id ASC for deterministic cursor pagination
  hits.sort_by(fn(a, b) {
    if a.score != b.score {
      b.score - a.score
    } else if a.activity != b.activity {
      b.activity.compare(a.activity)
    } else {
      a.id.compare(b.id)
    }
  })

  let total = hits.length()
  let start = if offset < total { offset } else { total }
  let end_idx = if start + limit < total { start + limit } else { total }
  let entries : Array[Json] = []
  for i = start; i < end_idx; i = i + 1 {
    entries.push(hits[i].entry)
  }
  let has_more = total > start + limit
  let next_cursor : String? = if has_more {
    Some((start + limit).to_string())
  } else {
    None
  }
  (entries, has_more, next_cursor)
}
