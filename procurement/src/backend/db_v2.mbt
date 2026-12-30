///|
/// V2 persistence extensions:
/// - Idempotent schema migrations (PRAGMA table_info + ALTER TABLE ADD COLUMN)
/// - Auto-backfill seed for existing upgraded databases
/// - Procurement Catalog & Agreement Pricing (catalog_items)
/// - Amount-Tiered Multi-Level Approval Rules & Steps (approval_tiers, request_approval_steps)
/// - RMA Returns & Quality Deductions with idempotent AP Red-Letter Offsets (rma_records, ap_adjustments)
/// - Purchase Invoices with global uniqueness check & Three-Way Matching (purchase_invoices)
/// - Procurement Spend & Cost-Savings Analytics

///|
fn Store::has_column(
  self : Store,
  table : String,
  col_name : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "PRAGMA table_info(\{table})")
  let mut found = false
  try {
    while stmt.step() {
      if col_str(stmt, 1) == col_name {
        found = true
        break
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
fn Store::ensure_column(
  self : Store,
  table : String,
  col_name : String,
  col_def : String,
) -> Unit raise @plugin_kit.ApiFail {
  if !self.has_column(table, col_name) {
    exec_sql(
      self.conn,
      "ALTER TABLE \{table} ADD COLUMN \{col_name} \{col_def};",
    )
  }
}

///|
/// Idempotent V2 schema creation and ALTER TABLE migrations.
pub fn Store::run_v2_migrations(self : Store) -> Unit raise @plugin_kit.ApiFail {
  // 1. Add new columns to existing tables safely
  self.ensure_column("accounts_payable", "original_amount", "REAL NOT NULL DEFAULT 0")
  self.ensure_column("accounts_payable", "rma_deduction_amount", "REAL NOT NULL DEFAULT 0")
  self.ensure_column("purchase_requests", "approval_tier_id", "TEXT NOT NULL DEFAULT ''")
  self.ensure_column("purchase_requests", "approval_tier_name", "TEXT NOT NULL DEFAULT ''")
  self.ensure_column("purchase_requests", "current_step_no", "INTEGER NOT NULL DEFAULT 0")
  self.ensure_column("purchase_requests", "total_steps", "INTEGER NOT NULL DEFAULT 0")

  // Backfill original_amount for legacy AP rows
  exec_sql(
    self.conn,
    "UPDATE accounts_payable SET original_amount = total_amount WHERE original_amount <= 0 AND total_amount > 0;",
  )

  // 2. Create new V2 tables idempotently
  exec_sql(
    self.conn,
    (
      #|CREATE TABLE IF NOT EXISTS catalog_items (
      #|  id TEXT PRIMARY KEY,
      #|  sku TEXT NOT NULL UNIQUE,
      #|  item_name TEXT NOT NULL,
      #|  spec TEXT NOT NULL DEFAULT '',
      #|  unit TEXT NOT NULL DEFAULT '台',
      #|  category TEXT NOT NULL DEFAULT 'office',
      #|  agreement_price REAL NOT NULL DEFAULT 0,
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  preferred_supplier_id TEXT NOT NULL DEFAULT '',
      #|  preferred_supplier_name TEXT NOT NULL DEFAULT '',
      #|  last_price REAL NOT NULL DEFAULT 0,
      #|  lowest_price REAL NOT NULL DEFAULT 0,
      #|  valid_from TEXT NOT NULL DEFAULT '',
      #|  valid_to TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_catalog_status ON catalog_items(status, category);
      #|
      #|CREATE TABLE IF NOT EXISTS approval_tiers (
      #|  id TEXT PRIMARY KEY,
      #|  name TEXT NOT NULL,
      #|  min_amount REAL NOT NULL DEFAULT 0,
      #|  max_amount REAL NOT NULL DEFAULT -1,
      #|  steps_json TEXT NOT NULL DEFAULT '[]',
      #|  sort_order INTEGER NOT NULL DEFAULT 1,
      #|  enabled INTEGER NOT NULL DEFAULT 1,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS request_approval_steps (
      #|  id TEXT PRIMARY KEY,
      #|  pr_id TEXT NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
      #|  step_no INTEGER NOT NULL DEFAULT 1,
      #|  role_code TEXT NOT NULL DEFAULT '',
      #|  role_name TEXT NOT NULL,
      #|  approver_id INTEGER NOT NULL DEFAULT 0,
      #|  approver_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'waiting',
      #|  comment TEXT NOT NULL DEFAULT '',
      #|  acted_by INTEGER NOT NULL DEFAULT 0,
      #|  acted_by_name TEXT NOT NULL DEFAULT '',
      #|  acted_at TEXT NOT NULL DEFAULT ''
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_pr_approval_steps_pr ON request_approval_steps(pr_id, step_no);
      #|
      #|CREATE TABLE IF NOT EXISTS rma_records (
      #|  id TEXT PRIMARY KEY,
      #|  rma_no TEXT NOT NULL UNIQUE,
      #|  po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      #|  po_no TEXT NOT NULL DEFAULT '',
      #|  receipt_id TEXT NOT NULL DEFAULT '',
      #|  grn_no TEXT NOT NULL DEFAULT '',
      #|  supplier_id TEXT NOT NULL DEFAULT '',
      #|  supplier_name TEXT NOT NULL DEFAULT '',
      #|  rma_type TEXT NOT NULL DEFAULT 'return_refund',
      #|  item_name TEXT NOT NULL DEFAULT '',
      #|  spec TEXT NOT NULL DEFAULT '',
      #|  unit TEXT NOT NULL DEFAULT '件',
      #|  quantity REAL NOT NULL DEFAULT 0,
      #|  deduction_amount REAL NOT NULL DEFAULT 0,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  attachments_json TEXT NOT NULL DEFAULT '[]',
      #|  status TEXT NOT NULL DEFAULT 'open',
      #|  ap_deducted INTEGER NOT NULL DEFAULT 0,
      #|  ap_id TEXT NOT NULL DEFAULT '',
      #|  confirmed_by INTEGER NOT NULL DEFAULT 0,
      #|  confirmed_by_name TEXT NOT NULL DEFAULT '',
      #|  confirmed_at TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_rma_po ON rma_records(po_id);
      #|CREATE INDEX IF NOT EXISTS idx_rma_supplier ON rma_records(supplier_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS ap_adjustments (
      #|  id TEXT PRIMARY KEY,
      #|  ap_id TEXT NOT NULL REFERENCES accounts_payable(id) ON DELETE CASCADE,
      #|  rma_id TEXT NOT NULL UNIQUE,
      #|  rma_no TEXT NOT NULL DEFAULT '',
      #|  rma_type TEXT NOT NULL DEFAULT '',
      #|  amount REAL NOT NULL DEFAULT 0,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  operator_id INTEGER NOT NULL DEFAULT 0,
      #|  operator_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_ap_adjustments_ap ON ap_adjustments(ap_id);
      #|
      #|CREATE TABLE IF NOT EXISTS purchase_invoices (
      #|  id TEXT PRIMARY KEY,
      #|  invoice_no TEXT NOT NULL UNIQUE,
      #|  invoice_code TEXT NOT NULL DEFAULT '',
      #|  invoice_type TEXT NOT NULL DEFAULT 'vat_special',
      #|  po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      #|  po_no TEXT NOT NULL DEFAULT '',
      #|  ap_id TEXT NOT NULL DEFAULT '',
      #|  supplier_id TEXT NOT NULL DEFAULT '',
      #|  supplier_name TEXT NOT NULL DEFAULT '',
      #|  amount_excl_tax REAL NOT NULL DEFAULT 0,
      #|  tax_rate REAL NOT NULL DEFAULT 13.0,
      #|  tax_amount REAL NOT NULL DEFAULT 0,
      #|  total_amount REAL NOT NULL DEFAULT 0,
      #|  invoice_date TEXT NOT NULL,
      #|  verify_status TEXT NOT NULL DEFAULT 'verified',
      #|  attachments_json TEXT NOT NULL DEFAULT '[]',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_invoices_po ON purchase_invoices(po_id);
      #|CREATE INDEX IF NOT EXISTS idx_invoices_supplier ON purchase_invoices(supplier_id);
    ),
  )
}

///|
/// Seed realistic V2 demonstration data whenever any new V2 table is empty
/// (supports seamless in-place upgrade of existing databases without deleting data).
fn Store::seed_v2_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let today = today_iso_date()
  let now = @plugin_kit.now_iso()
  let valid_from = add_days_iso(today, -60)
  let valid_to = add_days_iso(today, 305)
  let d_minus_18 = add_days_iso(today, -18)
  let d_minus_5 = add_days_iso(today, -5)
  let d_minus_2 = add_days_iso(today, -2)

  // 1. Seed default 3-tier approval rules if empty
  if self.count_table("approval_tiers") == 0 {
    self.insert_default_approval_tiers(now)
  }

  // 2. Seed procurement catalog items if empty
  if self.count_table("catalog_items") == 0 {
    let insert_cat = fn(
      id : String,
      sku : String,
      name : String,
      spec : String,
      unit : String,
      cat : String,
      price : Double,
      sup_id : String,
      sup_name : String,
      last_p : Double,
      low_p : Double,
      notes : String,
    ) raise @plugin_kit.ApiFail {
      let s = prepare_stmt(
        self.conn,
        (
          #|INSERT OR IGNORE INTO catalog_items(
          #|  id, sku, item_name, spec, unit, category, agreement_price, currency,
          #|  preferred_supplier_id, preferred_supplier_name, last_price, lowest_price,
          #|  valid_from, valid_to, status, notes, created_by, created_at, updated_at
          #|) VALUES (?1,?2,?3,?4,?5,?6,?7,'CNY',?8,?9,?10,?11,?12,?13,'active',?14,1,?15,?15)
        ),
      )
      bind_str(s, 1, id)
      bind_str(s, 2, sku)
      bind_str(s, 3, name)
      bind_str(s, 4, spec)
      bind_str(s, 5, unit)
      bind_str(s, 6, cat)
      bind_double(s, 7, price)
      bind_str(s, 8, sup_id)
      bind_str(s, 9, sup_name)
      bind_double(s, 10, last_p)
      bind_double(s, 11, low_p)
      bind_str(s, 12, valid_from)
      bind_str(s, 13, valid_to)
      bind_str(s, 14, notes)
      bind_str(s, 15, now)
      step_and_finalize(s)
    }

    insert_cat(
      "cat_seed_1", "MAT-IT-001", "ThinkPad X1 Carbon Gen12 笔记本",
      "i7-155U / 32G / 1TB SSD", "台", "it_hardware", 10900.0,
      "sup_seed_1", "华创智联科技有限公司", 11200.0, 10850.0,
      "年度框架协议价，含3年上门质保及48小时备机服务",
    )
    insert_cat(
      "cat_seed_2", "MAT-IT-002", "27寸 4K IPS 专业显示器",
      "3840×2160 / Type-C 90W 反向供电", "台", "it_hardware", 2320.0,
      "sup_seed_2", "德邦办公供应链有限公司", 2450.0, 2290.0,
      "研发与设计岗标配显示器，协议期包邮送装",
    )
    insert_cat(
      "cat_seed_3", "MAT-IT-003", "千兆企业级 PoE 交换机 24口",
      "24电口+4万兆光口 / 370W", "台", "it_hardware", 3150.0,
      "sup_seed_1", "华创智联科技有限公司", 3250.0, 3133.33,
      "机房网络接入标准件，含机架耳与万兆光模块",
    )
    insert_cat(
      "cat_seed_4", "MAT-OF-001", "人体工学办公椅 Pro",
      "全网透气 / 4D扶手 / 铝合金脚", "把", "office", 1620.0,
      "sup_seed_2", "德邦办公供应链有限公司", 1680.0, 1620.0,
      "工位标配座椅，支持5年核心气压棒质保",
    )
    insert_cat(
      "cat_seed_5", "MAT-OF-002", "A4 80g 复印纸（5包/箱）",
      "80g高白 / 2500张/箱", "箱", "office", 122.0,
      "sup_seed_2", "德邦办公供应链有限公司", 128.0, 122.0,
      "月度常规办公耗材协议价，满20箱次日达",
    )
    insert_cat(
      "cat_seed_6", "MAT-OF-003", "75寸 4K 会议智能交互大屏",
      "4K防眩光 / 无线投屏 / 移动支架", "台", "office", 8480.0,
      "sup_seed_2", "德邦办公供应链有限公司", 8600.0, 8480.0,
      "会议室标准配置，含上门安装调试",
    )
    insert_cat(
      "cat_seed_7", "MAT-IN-001", "防静电工业检修工具箱",
      "68件套 / 绝缘防磁 / 便携铝箱", "套", "industrial", 598.0,
      "sup_seed_3", "云帆工业器材股份有限公司", 620.0, 598.0,
      "硬件测试与产线维护标准工具包",
    )
    insert_cat(
      "cat_seed_8", "MAT-SW-001", "企业端点安全与合规防护套件",
      "100节点 / 年度订阅 / 7×24响应", "套", "software", 18500.0,
      "sup_seed_4", "星河云数软件服务有限公司", 19200.0, 18500.0,
      "年度软件框架采购协议价",
    )
  }

  // 3. Backfill multi-level approval steps for existing seeded PRs if empty
  if self.count_table("request_approval_steps") == 0 {
    let insert_step = fn(
      id : String,
      pr_id : String,
      step_no : Int32,
      role_code : String,
      role_name : String,
      app_id : Int32,
      app_name : String,
      status : String,
      comment : String,
      acted_by : Int32,
      acted_name : String,
      acted_at : String,
    ) raise @plugin_kit.ApiFail {
      let s = prepare_stmt(
        self.conn,
        (
          #|INSERT OR IGNORE INTO request_approval_steps(
          #|  id, pr_id, step_no, role_code, role_name, approver_id, approver_name,
          #|  status, comment, acted_by, acted_by_name, acted_at
          #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
        ),
      )
      bind_str(s, 1, id)
      bind_str(s, 2, pr_id)
      bind_int(s, 3, step_no)
      bind_str(s, 4, role_code)
      bind_str(s, 5, role_name)
      bind_int(s, 6, app_id)
      bind_str(s, 7, app_name)
      bind_str(s, 8, status)
      bind_str(s, 9, comment)
      bind_int(s, 10, acted_by)
      bind_str(s, 11, acted_name)
      bind_str(s, 12, acted_at)
      step_and_finalize(s)
    }

    // PR-2 (¥28,560 -> Tier 2: 部门经理审批[已通过] -> 财务复核[待审批])
    if self.get_purchase_request("pr_seed_2") is Some(_) {
      insert_step(
        "pas_seed_2_1", "pr_seed_2", 1, "dept_manager", "部门经理审批",
        1, "李薇", "approved", "新办公区扩容预算已核实，同意按协议规格推进",
        1, "李薇", now,
      )
      insert_step(
        "pas_seed_2_2", "pr_seed_2", 2, "finance_review", "财务复核",
        1, "财务主管", "pending", "",
        0, "", "",
      )
      let u2 = prepare_stmt(
        self.conn,
        "UPDATE purchase_requests SET approval_tier_id='tier_2', approval_tier_name='中额采购（¥10,000–¥50,000）', current_step_no=2, total_steps=2 WHERE id='pr_seed_2'",
      )
      step_and_finalize(u2)
    }

    // PR-1 (¥92,000 -> Tier 3: 3 steps all approved)
    if self.get_purchase_request("pr_seed_1") is Some(_) {
      insert_step(
        "pas_seed_1_1", "pr_seed_1", 1, "dept_manager", "部门经理审批",
        1, "李薇", "approved", "研发团队新入职刚需配置，确认数量无误",
        1, "李薇", now,
      )
      insert_step(
        "pas_seed_1_2", "pr_seed_1", 2, "finance_review", "财务复核",
        1, "财务主管", "approved", "在 Q4 资本性支出预算额度内",
        1, "财务主管", now,
      )
      insert_step(
        "pas_seed_1_3", "pr_seed_1", 3, "executive_final", "管理层终审",
        1, "运营总监", "approved", "同意，要求三家比价择优下单",
        1, "运营总监", now,
      )
      let u1 = prepare_stmt(
        self.conn,
        "UPDATE purchase_requests SET approval_tier_id='tier_3', approval_tier_name='大额采购（> ¥50,000）', current_step_no=3, total_steps=3 WHERE id='pr_seed_1'",
      )
      step_and_finalize(u1)
    }

    // PR-3 (¥38,400 -> Tier 2: 2 steps all approved)
    if self.get_purchase_request("pr_seed_3") is Some(_) {
      insert_step(
        "pas_seed_3_1", "pr_seed_3", 1, "dept_manager", "部门经理审批",
        1, "李薇", "approved", "核心机房网络冗余扩容紧急需求，同意采购",
        1, "李薇", now,
      )
      insert_step(
        "pas_seed_3_2", "pr_seed_3", 2, "finance_review", "财务复核",
        1, "财务主管", "approved", "预算审批通过",
        1, "财务主管", now,
      )
      let u3 = prepare_stmt(
        self.conn,
        "UPDATE purchase_requests SET approval_tier_id='tier_2', approval_tier_name='中额采购（¥10,000–¥50,000）', current_step_no=2, total_steps=2 WHERE id='pr_seed_3'",
      )
      step_and_finalize(u3)
    }
  }

  // 4. Seed realistic RMA + AP Red-Letter Offset on PO-1 / AP-1 if empty
  if self.count_table("rma_records") == 0 {
    if self.get_purchase_order("po_seed_1") is Some(po1) {
      let ap1_opt = self.get_payable_by_po("po_seed_1")
      let ap1_id = match ap1_opt {
        Some(a) => a.id
        None => ""
      }
      let rma_s = prepare_stmt(
        self.conn,
        (
          #|INSERT OR IGNORE INTO rma_records(
          #|  id, rma_no, po_id, po_no, receipt_id, grn_no, supplier_id, supplier_name,
          #|  rma_type, item_name, spec, unit, quantity, deduction_amount, reason,
          #|  attachments_json, status, ap_deducted, ap_id,
          #|  confirmed_by, confirmed_by_name, confirmed_at,
          #|  created_by, created_by_name, created_at, updated_at
          #|) VALUES (
          #|  'rma_seed_1','RMA-202612-001',?1,?2,'rc_seed_1','GRN-202612-001',
          #|  ?3,?4,'price_deduction','千兆企业级 PoE 交换机 24口',
          #|  '24电口+4万兆光口 / 370W','台',2,3500.0,
          #|  '2台交换机 PoE 供电自检异常及风扇异响，供应商同意质量折让扣款 ¥3,500 并免费补发备件',
          #|  '[]','confirmed',0,?5,1,'李薇',?6,1,'张明',?6,?6
          #|)
        ),
      )
      bind_str(rma_s, 1, po1.id)
      bind_str(rma_s, 2, po1.po_no)
      bind_str(rma_s, 3, po1.supplier_id)
      bind_str(rma_s, 4, po1.supplier_name)
      bind_str(rma_s, 5, ap1_id)
      bind_str(rma_s, 6, now)
      step_and_finalize(rma_s)

      // Apply idempotent AP red-letter deduction for rma_seed_1
      self.apply_rma_ap_deduction("rma_seed_1", 1, "李薇")
    }
  }

  // 5. Seed realistic Purchase Invoices for 3-Way Match demonstration if empty
  if self.count_table("purchase_invoices") == 0 {
    if self.get_purchase_order("po_seed_1") is Some(po1) {
      let ap1_id = match self.get_payable_by_po("po_seed_1") {
        Some(a) => a.id
        None => ""
      }
      let inv1 = prepare_stmt(
        self.conn,
        (
          #|INSERT OR IGNORE INTO purchase_invoices(
          #|  id, invoice_no, invoice_code, invoice_type, po_id, po_no, ap_id,
          #|  supplier_id, supplier_name, amount_excl_tax, tax_rate, tax_amount, total_amount,
          #|  invoice_date, verify_status, attachments_json, notes,
          #|  created_by, created_by_name, created_at, updated_at
          #|) VALUES (
          #|  'inv_seed_1','31002612008801','031002600111','vat_special',
          #|  ?1,?2,?3,?4,?5,20000.0,13.0,2600.0,22600.0,
          #|  ?6,'verified','[]','首批到货进度增值税专票，尾款待剩余2台验收后开票',
          #|  1,'李薇',?7,?7
          #|)
        ),
      )
      bind_str(inv1, 1, po1.id)
      bind_str(inv1, 2, po1.po_no)
      bind_str(inv1, 3, ap1_id)
      bind_str(inv1, 4, po1.supplier_id)
      bind_str(inv1, 5, po1.supplier_name)
      bind_str(inv1, 6, d_minus_2)
      bind_str(inv1, 7, now)
      step_and_finalize(inv1)
    }

    if self.get_purchase_order("po_seed_2") is Some(po2) {
      let ap2_id = match self.get_payable_by_po("po_seed_2") {
        Some(a) => a.id
        None => ""
      }
      let inv2 = prepare_stmt(
        self.conn,
        (
          #|INSERT OR IGNORE INTO purchase_invoices(
          #|  id, invoice_no, invoice_code, invoice_type, po_id, po_no, ap_id,
          #|  supplier_id, supplier_name, amount_excl_tax, tax_rate, tax_amount, total_amount,
          #|  invoice_date, verify_status, attachments_json, notes,
          #|  created_by, created_by_name, created_at, updated_at
          #|) VALUES (
          #|  'inv_seed_2','31002611004520','031002600208','vat_special',
          #|  ?1,?2,?3,?4,?5,25800.0,13.0,3354.0,29154.0,
          #|  ?6,'matched','[]','三单完全匹配（订单=到货=已收票）',
          #|  1,'李薇',?7,?7
          #|)
        ),
      )
      bind_str(inv2, 1, po2.id)
      bind_str(inv2, 2, po2.po_no)
      bind_str(inv2, 3, ap2_id)
      bind_str(inv2, 4, po2.supplier_id)
      bind_str(inv2, 5, po2.supplier_name)
      bind_str(inv2, 6, d_minus_18)
      bind_str(inv2, 7, now)
      step_and_finalize(inv2)
    }

    let _ = d_minus_5
  }
}

///|
fn Store::insert_default_approval_tiers(
  self : Store,
  now : String,
) -> Unit raise @plugin_kit.ApiFail {
  let insert_tier = fn(
    id : String,
    name : String,
    min_a : Double,
    max_a : Double,
    steps : Array[ApprovalTierStep],
    sort_order : Int32,
  ) raise @plugin_kit.ApiFail {
    let steps_json = Json::array(steps.map(fn(s) { s.to_json() })).stringify()
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT OR IGNORE INTO approval_tiers(
        #|  id, name, min_amount, max_amount, steps_json, sort_order, enabled, updated_at
        #|) VALUES (?1,?2,?3,?4,?5,?6,1,?7)
      ),
    )
    bind_str(s, 1, id)
    bind_str(s, 2, name)
    bind_double(s, 3, min_a)
    bind_double(s, 4, max_a)
    bind_str(s, 5, steps_json)
    bind_int(s, 6, sort_order)
    bind_str(s, 7, now)
    step_and_finalize(s)
  }

  insert_tier(
    "tier_1",
    "小额采购（≤ ¥10,000）",
    0.0,
    10000.0,
    [
      {
        step_no: 1,
        role_code: "dept_manager",
        role_name: "部门经理审批",
        approver_id: 0,
        approver_name: "",
      },
    ],
    1,
  )
  insert_tier(
    "tier_2",
    "中额采购（¥10,000–¥50,000）",
    10000.0,
    50000.0,
    [
      {
        step_no: 1,
        role_code: "dept_manager",
        role_name: "部门经理审批",
        approver_id: 0,
        approver_name: "",
      },
      {
        step_no: 2,
        role_code: "finance_review",
        role_name: "财务复核",
        approver_id: 0,
        approver_name: "财务主管",
      },
    ],
    2,
  )
  insert_tier(
    "tier_3",
    "大额采购（> ¥50,000）",
    50000.0,
    -1.0,
    [
      {
        step_no: 1,
        role_code: "dept_manager",
        role_name: "部门经理审批",
        approver_id: 0,
        approver_name: "",
      },
      {
        step_no: 2,
        role_code: "finance_review",
        role_name: "财务复核",
        approver_id: 0,
        approver_name: "财务主管",
      },
      {
        step_no: 3,
        role_code: "executive_final",
        role_name: "管理层终审",
        approver_id: 0,
        approver_name: "运营总监",
      },
    ],
    3,
  )
}

// ============================================================
// 1. CATALOG ITEMS CRUD
// ============================================================

///|
fn Store::lookup_item_price_stats(
  self : Store,
  item_name : String,
) -> (Double, Double) raise @plugin_kit.ApiFail {
  let key = item_name.trim().to_owned().to_lower()
  if key == "" {
    return (0.0, 0.0)
  }
  let all = self.list_price_history()
  let mut last_price = 0.0
  let mut lowest_price = 0.0
  for h in all {
    if h.item_name.trim().to_owned().to_lower() == key && h.unit_price > 0.0 {
      if last_price <= 0.0 {
        last_price = h.unit_price
      }
      if lowest_price <= 0.0 || h.unit_price < lowest_price {
        lowest_price = h.unit_price
      }
    }
  }
  (round2(last_price), round2(lowest_price))
}

///|
pub fn Store::list_catalog_items(
  self : Store,
  category~ : String = "all",
  status~ : String = "all",
  supplier_id~ : String = "all",
  keyword~ : String = "",
) -> Array[CatalogItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, sku, item_name, spec, unit, category, agreement_price, currency,
      #|  preferred_supplier_id, preferred_supplier_name, last_price, lowest_price,
      #|  valid_from, valid_to, status, notes, created_by, created_at, updated_at
      #|FROM catalog_items
      #|ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, sku ASC
    ),
  )
  let raw : Array[CatalogItem] = []
  try {
    while stmt.step() {
      raw.push({
        id: col_str(stmt, 0),
        sku: col_str(stmt, 1),
        item_name: col_str(stmt, 2),
        spec: col_str(stmt, 3),
        unit: col_str(stmt, 4),
        category: col_str(stmt, 5),
        agreement_price: round2(col_double(stmt, 6)),
        currency: col_str(stmt, 7),
        preferred_supplier_id: col_str(stmt, 8),
        preferred_supplier_name: col_str(stmt, 9),
        last_price: round2(col_double(stmt, 10)),
        lowest_price: round2(col_double(stmt, 11)),
        valid_from: col_str(stmt, 12),
        valid_to: col_str(stmt, 13),
        status: col_str(stmt, 14),
        notes: col_str(stmt, 15),
        created_by: col_int(stmt, 16),
        created_at: col_str(stmt, 17),
        updated_at: col_str(stmt, 18),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }

  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[CatalogItem] = []
  for item in raw {
    if category != "all" && category != "" && item.category != category {
      continue
    }
    if status != "all" && status != "" && item.status != status {
      continue
    }
    if supplier_id != "all" && supplier_id != "" &&
      item.preferred_supplier_id != supplier_id {
      continue
    }
    if kw != "" {
      let hay = "\{item.sku} \{item.item_name} \{item.spec} \{item.preferred_supplier_name} \{item.notes}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    let (hist_last, hist_low) = self.lookup_item_price_stats(item.item_name)
    let resolved_last = if hist_last > 0.0 { hist_last } else { item.last_price }
    let resolved_low = if hist_low > 0.0 {
      if item.lowest_price > 0.0 && item.lowest_price < hist_low {
        item.lowest_price
      } else {
        hist_low
      }
    } else {
      item.lowest_price
    }
    out.push({ ..item, last_price: resolved_last, lowest_price: resolved_low })
  }
  out
}

///|
pub fn Store::get_catalog_item(
  self : Store,
  id : String,
) -> CatalogItem? raise @plugin_kit.ApiFail {
  let all = self.list_catalog_items()
  for it in all {
    if it.id == id {
      return Some(it)
    }
  }
  None
}

///|
pub fn Store::create_catalog_item(
  self : Store,
  body : Map[String, Json],
  user_id : Int32,
) -> CatalogItem raise @plugin_kit.ApiFail {
  let item_name = json_str(body, "itemName", "")
  if item_name == "" {
    raise @plugin_kit.BadRequest("INVALID_NAME", "物料品名不能为空")
  }
  let agreement_price = round2(json_double(body, "agreementPrice", 0.0))
  if agreement_price < 0.0 {
    raise @plugin_kit.BadRequest("INVALID_PRICE", "协议参考价不能为负数")
  }
  let count = self.count_table("catalog_items") + 1
  let sku_in = json_str(body, "sku", "")
  let sku = if sku_in != "" {
    sku_in
  } else {
    let pad = if count < 10 { "00\{count}" } else if count < 100 { "0\{count}" } else { "\{count}" }
    "MAT-\{pad}"
  }

  // Check SKU uniqueness
  let chk = prepare_stmt(
    self.conn,
    "SELECT id FROM catalog_items WHERE LOWER(sku) = LOWER(?1)",
  )
  bind_str(chk, 1, sku)
  let mut dup = false
  try {
    if chk.step() {
      dup = true
    }
  } catch {
    _ => ()
  }
  chk.finalize() catch { _ => () }
  if dup {
    raise @plugin_kit.Conflict("DUPLICATE_SKU", "SKU 编码 \{sku} 已存在")
  }

  let spec = json_str(body, "spec", "")
  let unit = {
    let u = json_str(body, "unit", "台")
    if u == "" { "台" } else { u }
  }
  let category = validate_supplier_category(json_str(body, "category", "office"))
  let pref_sup_id = json_str(body, "preferredSupplierId", "")
  let mut pref_sup_name = json_str(body, "preferredSupplierName", "")
  if pref_sup_id != "" && pref_sup_name == "" {
    if self.get_supplier(pref_sup_id) is Some(sup) {
      pref_sup_name = sup.name
    }
  }
  let valid_from = json_str(body, "validFrom", today_iso_date())
  let valid_to = json_str(body, "validTo", add_days_iso(today_iso_date(), 365))
  let status = if json_str(body, "status", "active") == "inactive" {
    "inactive"
  } else {
    "active"
  }
  let notes = json_str(body, "notes", "")
  let (hist_last, hist_low) = self.lookup_item_price_stats(item_name)
  let last_price = {
    let lp = round2(json_double(body, "lastPrice", hist_last))
    if lp > 0.0 { lp } else { agreement_price }
  }
  let lowest_price = {
    let low = round2(json_double(body, "lowestPrice", hist_low))
    if low > 0.0 { low } else { agreement_price }
  }

  let id = next_id("cat")
  let now = @plugin_kit.now_iso()
  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO catalog_items(
      #|  id, sku, item_name, spec, unit, category, agreement_price, currency,
      #|  preferred_supplier_id, preferred_supplier_name, last_price, lowest_price,
      #|  valid_from, valid_to, status, notes, created_by, created_at, updated_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,'CNY',?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?17)
    ),
  )
  bind_str(s, 1, id)
  bind_str(s, 2, sku)
  bind_str(s, 3, item_name)
  bind_str(s, 4, spec)
  bind_str(s, 5, unit)
  bind_str(s, 6, category)
  bind_double(s, 7, agreement_price)
  bind_str(s, 8, pref_sup_id)
  bind_str(s, 9, pref_sup_name)
  bind_double(s, 10, last_price)
  bind_double(s, 11, lowest_price)
  bind_str(s, 12, valid_from)
  bind_str(s, 13, valid_to)
  bind_str(s, 14, status)
  bind_str(s, 15, notes)
  bind_int(s, 16, user_id)
  bind_str(s, 17, now)
  step_and_finalize(s)

  match self.get_catalog_item(id) {
    Some(it) => it
    None => raise @plugin_kit.Internal("Failed to load created catalog item")
  }
}

///|
pub fn Store::update_catalog_item(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> CatalogItem raise @plugin_kit.ApiFail {
  let existing = match self.get_catalog_item(id) {
    Some(it) => it
    None => raise @plugin_kit.NotFound("物料目录项不存在")
  }
  let sku = {
    let s = json_str(body, "sku", existing.sku)
    if s == "" { existing.sku } else { s }
  }
  if sku.to_lower() != existing.sku.to_lower() {
    let chk = prepare_stmt(
      self.conn,
      "SELECT id FROM catalog_items WHERE LOWER(sku) = LOWER(?1) AND id != ?2",
    )
    bind_str(chk, 1, sku)
    bind_str(chk, 2, id)
    let mut dup = false
    try {
      if chk.step() {
        dup = true
      }
    } catch {
      _ => ()
    }
    chk.finalize() catch { _ => () }
    if dup {
      raise @plugin_kit.Conflict("DUPLICATE_SKU", "SKU 编码 \{sku} 已被其他物料使用")
    }
  }
  let item_name = {
    let n = json_str(body, "itemName", existing.item_name)
    if n == "" { existing.item_name } else { n }
  }
  let spec = json_str(body, "spec", existing.spec)
  let unit = {
    let u = json_str(body, "unit", existing.unit)
    if u == "" { existing.unit } else { u }
  }
  let category = if body.contains("category") {
    validate_supplier_category(json_str(body, "category", existing.category))
  } else {
    existing.category
  }
  let agreement_price = round2(
    json_double(body, "agreementPrice", existing.agreement_price),
  )
  let pref_sup_id = json_str(
    body,
    "preferredSupplierId",
    existing.preferred_supplier_id,
  )
  let mut pref_sup_name = json_str(
    body,
    "preferredSupplierName",
    existing.preferred_supplier_name,
  )
  if body.contains("preferredSupplierId") &&
    pref_sup_id != "" &&
    !body.contains("preferredSupplierName") {
    if self.get_supplier(pref_sup_id) is Some(sup) {
      pref_sup_name = sup.name
    }
  }
  if pref_sup_id == "" {
    pref_sup_name = ""
  }
  let valid_from = json_str(body, "validFrom", existing.valid_from)
  let valid_to = json_str(body, "validTo", existing.valid_to)
  let status = if body.contains("status") {
    if json_str(body, "status", existing.status) == "inactive" {
      "inactive"
    } else {
      "active"
    }
  } else {
    existing.status
  }
  let notes = json_str(body, "notes", existing.notes)
  let now = @plugin_kit.now_iso()

  let s = prepare_stmt(
    self.conn,
    (
      #|UPDATE catalog_items SET
      #|  sku=?2, item_name=?3, spec=?4, unit=?5, category=?6,
      #|  agreement_price=?7, preferred_supplier_id=?8, preferred_supplier_name=?9,
      #|  valid_from=?10, valid_to=?11, status=?12, notes=?13, updated_at=?14
      #|WHERE id=?1
    ),
  )
  bind_str(s, 1, id)
  bind_str(s, 2, sku)
  bind_str(s, 3, item_name)
  bind_str(s, 4, spec)
  bind_str(s, 5, unit)
  bind_str(s, 6, category)
  bind_double(s, 7, agreement_price)
  bind_str(s, 8, pref_sup_id)
  bind_str(s, 9, pref_sup_name)
  bind_str(s, 10, valid_from)
  bind_str(s, 11, valid_to)
  bind_str(s, 12, status)
  bind_str(s, 13, notes)
  bind_str(s, 14, now)
  step_and_finalize(s)

  match self.get_catalog_item(id) {
    Some(it) => it
    None => raise @plugin_kit.Internal("Failed to load updated catalog item")
  }
}

///|
pub fn Store::delete_catalog_item(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let s = prepare_stmt(self.conn, "DELETE FROM catalog_items WHERE id = ?1")
  bind_str(s, 1, id)
  step_and_finalize(s)
}

// ============================================================
// 2. AMOUNT-TIERED MULTI-LEVEL APPROVAL RULES & PR STEPS
// ============================================================

///|
fn parse_tier_steps_json(raw : String) -> Array[ApprovalTierStep] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  let out : Array[ApprovalTierStep] = []
  if parsed is Array(arr) {
    let mut idx : Int32 = 0
    for item in arr {
      if item is Object(m) {
        idx = idx + 1
        let role_name = json_str(m, "roleName", "审批节点")
        if role_name == "" {
          continue
        }
        out.push({
          step_no: json_int(m, "stepNo", idx),
          role_code: json_str(m, "roleCode", "custom"),
          role_name,
          approver_id: json_int(m, "approverId", 0),
          approver_name: json_str(m, "approverName", ""),
        })
      }
    }
  }
  out
}

///|
pub fn Store::list_approval_tiers(
  self : Store,
) -> Array[ApprovalTier] raise @plugin_kit.ApiFail {
  if self.count_table("approval_tiers") == 0 {
    self.insert_default_approval_tiers(@plugin_kit.now_iso())
  }
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, name, min_amount, max_amount, steps_json, sort_order, enabled, updated_at
      #|FROM approval_tiers
      #|ORDER BY sort_order ASC, min_amount ASC
    ),
  )
  let out : Array[ApprovalTier] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        name: col_str(stmt, 1),
        min_amount: round2(col_double(stmt, 2)),
        max_amount: col_double(stmt, 3),
        steps: parse_tier_steps_json(col_str(stmt, 4)),
        sort_order: col_int(stmt, 5),
        enabled: col_int(stmt, 6) != 0,
        updated_at: col_str(stmt, 7),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::save_approval_tiers(
  self : Store,
  body : Map[String, Json],
) -> Array[ApprovalTier] raise @plugin_kit.ApiFail {
  let raw_tiers = match body.get("tiers") {
    Some(Array(arr)) => arr
    _ => raise @plugin_kit.BadRequest("MISSING_TIERS", "请提供审批阶梯配置列表")
  }
  if raw_tiers.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_TIERS", "至少需要配置一档金额审批规则")
  }

  let validated : Array[(String, String, Double, Double, Array[ApprovalTierStep], Int32, Bool)] = []
  let mut idx : Int32 = 0
  for raw in raw_tiers {
    if raw is Object(m) {
      idx = idx + 1
      let id = {
        let i = json_str(m, "id", "")
        if i == "" { next_id("tier") } else { i }
      }
      let name = json_str(m, "name", "审批阶梯 #\{idx}")
      let min_amount = round2(json_double(m, "minAmount", 0.0))
      let max_amount = match m.get("maxAmount") {
        Some(Null) | None => -1.0
        Some(String(s)) if s.trim().to_owned() == "" => -1.0
        _ => round2(json_double(m, "maxAmount", -1.0))
      }
      if min_amount < 0.0 {
        raise @plugin_kit.BadRequest("INVALID_AMOUNT", "起始金额不能小于 0")
      }
      if max_amount >= 0.0 && max_amount < min_amount {
        raise @plugin_kit.BadRequest("INVALID_RANGE", "阶梯上限金额不能小于起始金额")
      }
      let steps : Array[ApprovalTierStep] = []
      if m.get("steps") is Some(Array(sarr)) {
        let mut s_no : Int32 = 0
        for sraw in sarr {
          if sraw is Object(sm) {
            let role_name = json_str(sm, "roleName", "")
            if role_name == "" {
              continue
            }
            s_no = s_no + 1
            steps.push({
              step_no: s_no,
              role_code: json_str(sm, "roleCode", "approver_\{s_no}"),
              role_name,
              approver_id: json_int(sm, "approverId", 0),
              approver_name: json_str(sm, "approverName", ""),
            })
          }
        }
      }
      if steps.is_empty() {
        raise @plugin_kit.BadRequest(
          "MISSING_STEPS",
          "阶梯「\{name}」至少需要 1 个审批节点",
        )
      }
      let enabled = json_bool(m, "enabled", true)
      validated.push((id, name, min_amount, max_amount, steps, idx, enabled))
    }
  }
  if validated.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_TIERS", "至少需要一档有效的审批规则")
  }

  exec_sql(self.conn, "DELETE FROM approval_tiers;")
  let now = @plugin_kit.now_iso()
  for t in validated {
    let steps_json = Json::array(t.4.map(fn(st) { st.to_json() })).stringify()
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO approval_tiers(
        #|  id, name, min_amount, max_amount, steps_json, sort_order, enabled, updated_at
        #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
      ),
    )
    bind_str(s, 1, t.0)
    bind_str(s, 2, t.1)
    bind_double(s, 3, t.2)
    bind_double(s, 4, t.3)
    bind_str(s, 5, steps_json)
    bind_int(s, 6, t.5)
    bind_int(s, 7, if t.6 { 1 } else { 0 })
    bind_str(s, 8, now)
    step_and_finalize(s)
  }
  self.list_approval_tiers()
}

///|
pub fn Store::list_pr_approval_steps(
  self : Store,
  pr_id : String,
) -> Array[RequestApprovalStep] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, pr_id, step_no, role_code, role_name, approver_id, approver_name,
      #|  status, comment, acted_by, acted_by_name, acted_at
      #|FROM request_approval_steps
      #|WHERE pr_id = ?1
      #|ORDER BY step_no ASC
    ),
  )
  bind_str(stmt, 1, pr_id)
  let out : Array[RequestApprovalStep] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        pr_id: col_str(stmt, 1),
        step_no: col_int(stmt, 2),
        role_code: col_str(stmt, 3),
        role_name: col_str(stmt, 4),
        approver_id: col_int(stmt, 5),
        approver_name: col_str(stmt, 6),
        status: col_str(stmt, 7),
        comment: col_str(stmt, 8),
        acted_by: col_int(stmt, 9),
        acted_by_name: col_str(stmt, 10),
        acted_at: col_str(stmt, 11),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Match approval tier by PR estimated total and initialize step-by-step approval workflow.
fn Store::initialize_pr_approval_steps(
  self : Store,
  pr_id : String,
  estimated_total : Double,
  custom_approver_id : Int32,
  custom_approver_name : String,
) -> Unit raise @plugin_kit.ApiFail {
  let tiers = self.list_approval_tiers()
  let del = prepare_stmt(
    self.conn,
    "DELETE FROM request_approval_steps WHERE pr_id = ?1",
  )
  bind_str(del, 1, pr_id)
  step_and_finalize(del)

  match match_approval_tier(estimated_total, tiers) {
    None => ()
    Some(tier) => {
      for idx in 0..<tier.steps.length() {
        let st = tier.steps[idx]
        let step_status = if idx == 0 { "pending" } else { "waiting" }
        let resolved_app_id = if idx == 0 && st.approver_id == 0 && custom_approver_id > 0 {
          custom_approver_id
        } else {
          st.approver_id
        }
        let resolved_app_name = if idx == 0 && st.approver_name == "" && custom_approver_name != "" {
          custom_approver_name
        } else {
          st.approver_name
        }
        let ins = prepare_stmt(
          self.conn,
          (
            #|INSERT INTO request_approval_steps(
            #|  id, pr_id, step_no, role_code, role_name, approver_id, approver_name,
            #|  status, comment, acted_by, acted_by_name, acted_at
            #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'',0,'','')
          ),
        )
        bind_str(ins, 1, next_id("pas"))
        bind_str(ins, 2, pr_id)
        bind_int(ins, 3, idx + 1)
        bind_str(ins, 4, st.role_code)
        bind_str(ins, 5, st.role_name)
        bind_int(ins, 6, resolved_app_id)
        bind_str(ins, 7, resolved_app_name)
        bind_str(ins, 8, step_status)
        step_and_finalize(ins)
      }
      let upd = prepare_stmt(
        self.conn,
        "UPDATE purchase_requests SET approval_tier_id=?2, approval_tier_name=?3, current_step_no=1, total_steps=?4 WHERE id=?1",
      )
      bind_str(upd, 1, pr_id)
      bind_str(upd, 2, tier.id)
      bind_str(upd, 3, tier.name)
      bind_int(upd, 4, tier.steps.length())
      step_and_finalize(upd)
    }
  }
}

// ============================================================
// 3. RMA RECORDS & AUTOMATIC IDEMPOTENT AP RED-LETTER OFFSET
// ============================================================

///|
pub fn Store::list_rma_records(
  self : Store,
  po_id~ : String = "",
  status~ : String = "all",
  rma_type~ : String = "all",
  supplier_id~ : String = "all",
  keyword~ : String = "",
) -> Array[RmaRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, rma_no, po_id, po_no, receipt_id, grn_no, supplier_id, supplier_name,
      #|  rma_type, item_name, spec, unit, quantity, deduction_amount, reason,
      #|  attachments_json, status, ap_deducted, ap_id,
      #|  confirmed_by, confirmed_by_name, confirmed_at,
      #|  created_by, created_by_name, created_at, updated_at
      #|FROM rma_records
      #|ORDER BY created_at DESC, rma_no DESC
    ),
  )
  let raw : Array[(RmaRecord, String)] = []
  try {
    while stmt.step() {
      let att_json = col_str(stmt, 15)
      raw.push(
        (
          {
            id: col_str(stmt, 0),
            rma_no: col_str(stmt, 1),
            po_id: col_str(stmt, 2),
            po_no: col_str(stmt, 3),
            receipt_id: col_str(stmt, 4),
            grn_no: col_str(stmt, 5),
            supplier_id: col_str(stmt, 6),
            supplier_name: col_str(stmt, 7),
            rma_type: col_str(stmt, 8),
            item_name: col_str(stmt, 9),
            spec: col_str(stmt, 10),
            unit: col_str(stmt, 11),
            quantity: round2(col_double(stmt, 12)),
            deduction_amount: round2(col_double(stmt, 13)),
            reason: col_str(stmt, 14),
            attachments: [],
            status: col_str(stmt, 16),
            ap_deducted: col_int(stmt, 17) != 0,
            ap_id: col_str(stmt, 18),
            confirmed_by: col_int(stmt, 19),
            confirmed_by_name: col_str(stmt, 20),
            confirmed_at: col_str(stmt, 21),
            created_by: col_int(stmt, 22),
            created_by_name: col_str(stmt, 23),
            created_at: col_str(stmt, 24),
            updated_at: col_str(stmt, 25),
          },
          att_json,
        ),
      )
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }

  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[RmaRecord] = []
  for pair in raw {
    let r = pair.0
    if po_id != "" && r.po_id != po_id {
      continue
    }
    if status != "all" && status != "" && r.status != status {
      continue
    }
    if rma_type != "all" && rma_type != "" && r.rma_type != rma_type {
      continue
    }
    if supplier_id != "all" && supplier_id != "" && r.supplier_id != supplier_id {
      continue
    }
    if kw != "" {
      let hay = "\{r.rma_no} \{r.po_no} \{r.grn_no} \{r.supplier_name} \{r.item_name} \{r.reason}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    let att_ids = parse_string_array_json(pair.1)
    let attachments = self.get_uploads_by_ids(att_ids)
    out.push({ ..r, attachments })
  }
  out
}

///|
pub fn Store::get_rma_record(
  self : Store,
  id : String,
) -> RmaRecord? raise @plugin_kit.ApiFail {
  let all = self.list_rma_records()
  for r in all {
    if r.id == id {
      return Some(r)
    }
  }
  None
}

///|
pub fn Store::list_ap_adjustments(
  self : Store,
  ap_id : String,
) -> Array[ApAdjustment] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, ap_id, rma_id, rma_no, rma_type, amount, reason,
      #|  operator_id, operator_name, created_at
      #|FROM ap_adjustments
      #|WHERE ap_id = ?1
      #|ORDER BY created_at DESC
    ),
  )
  bind_str(stmt, 1, ap_id)
  let out : Array[ApAdjustment] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        ap_id: col_str(stmt, 1),
        rma_id: col_str(stmt, 2),
        rma_no: col_str(stmt, 3),
        rma_type: col_str(stmt, 4),
        amount: round2(col_double(stmt, 5)),
        reason: col_str(stmt, 6),
        operator_id: col_int(stmt, 7),
        operator_name: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Idempotent financial linkage: when a return_refund or price_deduction RMA is confirmed,
/// insert a red-letter offset in ap_adjustments (guarded by UNIQUE rma_id + ap_deducted flag)
/// and recalculate AP net total, unpaid balance, and status.
fn Store::apply_rma_ap_deduction(
  self : Store,
  rma_id : String,
  operator_id : Int32,
  operator_name : String,
) -> Unit raise @plugin_kit.ApiFail {
  let rma = match self.get_rma_record(rma_id) {
    Some(r) => r
    None => return
  }
  if rma.ap_deducted {
    return
  }
  if rma.rma_type != "return_refund" && rma.rma_type != "price_deduction" {
    return
  }
  if rma.deduction_amount <= 0.0 {
    return
  }
  let ap = match self.get_payable_by_po(rma.po_id) {
    Some(a) => a
    None => return
  }

  // Idempotency check in ap_adjustments table
  let chk = prepare_stmt(
    self.conn,
    "SELECT id FROM ap_adjustments WHERE rma_id = ?1",
  )
  bind_str(chk, 1, rma.id)
  let mut already_adjusted = false
  try {
    if chk.step() {
      already_adjusted = true
    }
  } catch {
    _ => ()
  }
  chk.finalize() catch { _ => () }

  let now = @plugin_kit.now_iso()
  if !already_adjusted {
    let ins = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO ap_adjustments(
        #|  id, ap_id, rma_id, rma_no, rma_type, amount, reason,
        #|  operator_id, operator_name, created_at
        #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
      ),
    )
    bind_str(ins, 1, next_id("adj"))
    bind_str(ins, 2, ap.id)
    bind_str(ins, 3, rma.id)
    bind_str(ins, 4, rma.rma_no)
    bind_str(ins, 5, rma.rma_type)
    bind_double(ins, 6, round2(rma.deduction_amount))
    bind_str(ins, 7, rma.reason)
    bind_int(ins, 8, operator_id)
    bind_str(ins, 9, operator_name)
    bind_str(ins, 10, now)
    step_and_finalize(ins)
  }

  // Recalculate AP totals from original_amount - SUM(ap_adjustments.amount)
  let sum_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(amount), 0) FROM ap_adjustments WHERE ap_id = ?1",
  )
  bind_str(sum_stmt, 1, ap.id)
  let mut total_deduction = 0.0
  try {
    if sum_stmt.step() {
      total_deduction = round2(col_double(sum_stmt, 0))
    }
  } catch {
    _ => ()
  }
  sum_stmt.finalize() catch { _ => () }

  let orig = if ap.original_amount > 0.0 {
    ap.original_amount
  } else {
    ap.total_amount
  }
  let capped_ded = round2(if total_deduction > orig { orig } else { total_deduction })
  let net_total = round2(if orig - capped_ded > 0.0 { orig - capped_ded } else { 0.0 })
  let new_unpaid = round2(
    if net_total - ap.paid_amount > 0.0 { net_total - ap.paid_amount } else { 0.0 },
  )
  let (new_status, _) = compute_ap_status_and_overdue(
    net_total,
    ap.paid_amount,
    ap.due_date,
    today_iso_date(),
  )

  let upd_ap = prepare_stmt(
    self.conn,
    (
      #|UPDATE accounts_payable SET
      #|  original_amount=?2, rma_deduction_amount=?3, total_amount=?4,
      #|  unpaid_amount=?5, status=?6, updated_at=?7
      #|WHERE id=?1
    ),
  )
  bind_str(upd_ap, 1, ap.id)
  bind_double(upd_ap, 2, orig)
  bind_double(upd_ap, 3, capped_ded)
  bind_double(upd_ap, 4, net_total)
  bind_double(upd_ap, 5, new_unpaid)
  bind_str(upd_ap, 6, new_status)
  bind_str(upd_ap, 7, now)
  step_and_finalize(upd_ap)

  let upd_rma = prepare_stmt(
    self.conn,
    "UPDATE rma_records SET ap_deducted=1, ap_id=?2, updated_at=?3 WHERE id=?1",
  )
  bind_str(upd_rma, 1, rma.id)
  bind_str(upd_rma, 2, ap.id)
  bind_str(upd_rma, 3, now)
  step_and_finalize(upd_rma)
}

///|
pub fn Store::create_rma_record(
  self : Store,
  po_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> RmaRecord raise @plugin_kit.ApiFail {
  let po = match self.get_purchase_order(po_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("采购订单不存在")
  }
  let rma_type = validate_rma_type(json_str(body, "rmaType", "return_refund"))
  let item_name = json_str(body, "itemName", "")
  if item_name == "" {
    raise @plugin_kit.BadRequest("MISSING_ITEM", "请填写涉及物料名称")
  }
  let spec = json_str(body, "spec", "")
  let unit = {
    let u = json_str(body, "unit", "件")
    if u == "" { "件" } else { u }
  }
  let quantity = round2(json_double(body, "quantity", 0.0))
  if quantity <= 0.0 {
    raise @plugin_kit.BadRequest("INVALID_QTY", "退换货/扣款涉及数量必须大于 0")
  }
  let deduction_amount = round2(json_double(body, "deductionAmount", 0.0))
  if (rma_type == "return_refund" || rma_type == "price_deduction") &&
    deduction_amount <= 0.0 {
    raise @plugin_kit.BadRequest(
      "INVALID_AMOUNT",
      "退货退款或质量折让扣款类型必须填写大于 0 的扣款/退款金额",
    )
  }
  if deduction_amount < 0.0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "扣款/退款金额不能为负数")
  }
  let receipt_id = json_str(body, "receiptId", "")
  let mut grn_no = json_str(body, "grnNo", "")
  if receipt_id != "" && grn_no == "" {
    let rcs = self.list_receipts_for_po(po_id)
    for rc in rcs {
      if rc.id == receipt_id {
        grn_no = rc.grn_no
        break
      }
    }
  }
  let reason = json_str(body, "reason", "")
  let att_ids : Array[Json] = []
  if body.get("attachmentIds") is Some(Array(arr)) {
    for a in arr {
      if a is String(s) && s.trim().to_owned() != "" {
        att_ids.push(Json::string(s.trim().to_owned()))
      }
    }
  }
  let att_json = Json::array(att_ids).stringify()
  let confirm_now = json_bool(body, "confirmNow", false)
  let today = today_iso_date()
  let ym = today[:4].to_owned() + today[5:7].to_owned()
  let seq = self.count_table("rma_records") + 1
  let pad = if seq < 10 { "00\{seq}" } else if seq < 100 { "0\{seq}" } else { "\{seq}" }
  let rma_no = "RMA-\{ym}-\{pad}"
  let id = next_id("rma")
  let now = @plugin_kit.now_iso()
  let init_status = if confirm_now { "confirmed" } else { "open" }
  let ap_id = match self.get_payable_by_po(po_id) {
    Some(a) => a.id
    None => ""
  }

  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO rma_records(
      #|  id, rma_no, po_id, po_no, receipt_id, grn_no, supplier_id, supplier_name,
      #|  rma_type, item_name, spec, unit, quantity, deduction_amount, reason,
      #|  attachments_json, status, ap_deducted, ap_id,
      #|  confirmed_by, confirmed_by_name, confirmed_at,
      #|  created_by, created_by_name, created_at, updated_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,0,?18,?19,?20,?21,?22,?23,?24,?24)
    ),
  )
  bind_str(s, 1, id)
  bind_str(s, 2, rma_no)
  bind_str(s, 3, po.id)
  bind_str(s, 4, po.po_no)
  bind_str(s, 5, receipt_id)
  bind_str(s, 6, grn_no)
  bind_str(s, 7, po.supplier_id)
  bind_str(s, 8, po.supplier_name)
  bind_str(s, 9, rma_type)
  bind_str(s, 10, item_name)
  bind_str(s, 11, spec)
  bind_str(s, 12, unit)
  bind_double(s, 13, quantity)
  bind_double(s, 14, deduction_amount)
  bind_str(s, 15, reason)
  bind_str(s, 16, att_json)
  bind_str(s, 17, init_status)
  bind_str(s, 18, ap_id)
  bind_int(s, 19, if confirm_now { user.userid } else { 0 })
  bind_str(s, 20, if confirm_now { user.nickname } else { "" })
  bind_str(s, 21, if confirm_now { now } else { "" })
  bind_int(s, 22, user.userid)
  bind_str(s, 23, user.nickname)
  bind_str(s, 24, now)
  step_and_finalize(s)

  if confirm_now {
    self.apply_rma_ap_deduction(id, user.userid, user.nickname)
  }

  match self.get_rma_record(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload created RMA")
  }
}

///|
pub fn Store::transition_rma_record(
  self : Store,
  rma_id : String,
  action : String,
  user : AuthUser,
) -> RmaRecord raise @plugin_kit.ApiFail {
  let rma = match self.get_rma_record(rma_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("RMA 退换扣款单不存在")
  }
  let now = @plugin_kit.now_iso()
  match action {
    "confirm" => {
      if rma.status == "confirmed" || rma.status == "completed" {
        // Idempotent guard: ensure AP deduction is never applied twice
        return rma
      }
      let s = prepare_stmt(
        self.conn,
        "UPDATE rma_records SET status='confirmed', confirmed_by=?2, confirmed_by_name=?3, confirmed_at=?4, updated_at=?4 WHERE id=?1",
      )
      bind_str(s, 1, rma_id)
      bind_int(s, 2, user.userid)
      bind_str(s, 3, user.nickname)
      bind_str(s, 4, now)
      step_and_finalize(s)
      self.apply_rma_ap_deduction(rma_id, user.userid, user.nickname)
    }
    "complete" => {
      if rma.status == "completed" {
        return rma
      }
      let s = prepare_stmt(
        self.conn,
        "UPDATE rma_records SET status='completed', confirmed_by=CASE WHEN confirmed_by=0 THEN ?2 ELSE confirmed_by END, confirmed_by_name=CASE WHEN confirmed_by_name='' THEN ?3 ELSE confirmed_by_name END, confirmed_at=CASE WHEN confirmed_at='' THEN ?4 ELSE confirmed_at END, updated_at=?4 WHERE id=?1",
      )
      bind_str(s, 1, rma_id)
      bind_int(s, 2, user.userid)
      bind_str(s, 3, user.nickname)
      bind_str(s, 4, now)
      step_and_finalize(s)
      // Safe idempotent call: applies deduction only if not yet deducted
      self.apply_rma_ap_deduction(rma_id, user.userid, user.nickname)
    }
    _ => raise @plugin_kit.BadRequest("INVALID_ACTION", "不支持的 RMA 状态操作")
  }

  match self.get_rma_record(rma_id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("Failed to reload RMA")
  }
}

// ============================================================
// 4. PURCHASE INVOICES & THREE-WAY MATCHING
// ============================================================

///|
pub fn Store::list_purchase_invoices(
  self : Store,
  po_id~ : String = "",
  supplier_id~ : String = "all",
  invoice_type~ : String = "all",
  verify_status~ : String = "all",
  keyword~ : String = "",
) -> Array[PurchaseInvoice] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, invoice_no, invoice_code, invoice_type, po_id, po_no, ap_id,
      #|  supplier_id, supplier_name, amount_excl_tax, tax_rate, tax_amount, total_amount,
      #|  invoice_date, verify_status, attachments_json, notes,
      #|  created_by, created_by_name, created_at, updated_at
      #|FROM purchase_invoices
      #|ORDER BY invoice_date DESC, created_at DESC
    ),
  )
  let raw : Array[(PurchaseInvoice, String)] = []
  try {
    while stmt.step() {
      let att_json = col_str(stmt, 15)
      raw.push(
        (
          {
            id: col_str(stmt, 0),
            invoice_no: col_str(stmt, 1),
            invoice_code: col_str(stmt, 2),
            invoice_type: col_str(stmt, 3),
            po_id: col_str(stmt, 4),
            po_no: col_str(stmt, 5),
            ap_id: col_str(stmt, 6),
            supplier_id: col_str(stmt, 7),
            supplier_name: col_str(stmt, 8),
            amount_excl_tax: round2(col_double(stmt, 9)),
            tax_rate: round2(col_double(stmt, 10)),
            tax_amount: round2(col_double(stmt, 11)),
            total_amount: round2(col_double(stmt, 12)),
            invoice_date: col_str(stmt, 13),
            verify_status: col_str(stmt, 14),
            attachments: [],
            notes: col_str(stmt, 16),
            created_by: col_int(stmt, 17),
            created_by_name: col_str(stmt, 18),
            created_at: col_str(stmt, 19),
            updated_at: col_str(stmt, 20),
          },
          att_json,
        ),
      )
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }

  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[PurchaseInvoice] = []
  for pair in raw {
    let inv = pair.0
    if po_id != "" && inv.po_id != po_id {
      continue
    }
    if supplier_id != "all" && supplier_id != "" && inv.supplier_id != supplier_id {
      continue
    }
    if invoice_type != "all" && invoice_type != "" &&
      inv.invoice_type != invoice_type {
      continue
    }
    if verify_status != "all" && verify_status != "" &&
      inv.verify_status != verify_status {
      continue
    }
    if kw != "" {
      let hay = "\{inv.invoice_no} \{inv.invoice_code} \{inv.po_no} \{inv.supplier_name} \{inv.notes}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    let att_ids = parse_string_array_json(pair.1)
    let attachments = self.get_uploads_by_ids(att_ids)
    out.push({ ..inv, attachments })
  }
  out
}

///|
pub fn Store::get_po_three_way_match(
  self : Store,
  po_id : String,
) -> ThreeWayMatchSummary raise @plugin_kit.ApiFail {
  let po = match self.get_purchase_order(po_id) {
    Some(p) => p
    None =>
      return compute_three_way_match(0.0, 0.0, 0.0, 0.0)
  }
  let items = self.list_po_items(po_id)
  let mut received_amount = 0.0
  for it in items {
    if it.quantity > 0.0 && it.received_qty > 0.0 {
      let ratio = if it.received_qty > it.quantity {
        1.0
      } else {
        it.received_qty / it.quantity
      }
      received_amount = received_amount + round2(it.line_total * ratio)
    }
  }
  let invoices = self.list_purchase_invoices(po_id=po_id)
  let mut invoiced_amount = 0.0
  for inv in invoices {
    invoiced_amount = invoiced_amount + inv.total_amount
  }
  let rma_deduction = match self.get_payable_by_po(po_id) {
    Some(ap) => ap.rma_deduction_amount
    None => 0.0
  }
  compute_three_way_match(
    po.total_amount,
    round2(received_amount),
    round2(invoiced_amount),
    rma_deduction,
  )
}

///|
pub fn Store::create_purchase_invoice(
  self : Store,
  po_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> PurchaseInvoice raise @plugin_kit.ApiFail {
  let po = match self.get_purchase_order(po_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("关联采购订单不存在")
  }
  let invoice_no = json_str(body, "invoiceNo", "")
  if invoice_no == "" {
    raise @plugin_kit.BadRequest("MISSING_INVOICE_NO", "发票号码不能为空")
  }

  // Global uniqueness check to prevent duplicate invoice reimbursement
  let chk = prepare_stmt(
    self.conn,
    "SELECT po_no FROM purchase_invoices WHERE LOWER(invoice_no) = LOWER(?1)",
  )
  bind_str(chk, 1, invoice_no)
  let mut existing_po = ""
  try {
    if chk.step() {
      existing_po = col_str(chk, 0)
    }
  } catch {
    _ => ()
  }
  chk.finalize() catch { _ => () }
  if existing_po != "" {
    raise @plugin_kit.Conflict(
      "DUPLICATE_INVOICE_NO",
      "发票号码 \{invoice_no} 已在订单 \{existing_po} 登记，严禁一票多报",
    )
  }

  let invoice_code = json_str(body, "invoiceCode", "")
  let invoice_type = validate_invoice_type(
    json_str(body, "invoiceType", "vat_special"),
  )
  let tax_rate = json_double(body, "taxRate", po.tax_rate)
  let raw_excl = json_double(body, "amountExclTax", 0.0)
  let raw_total = json_double(body, "totalAmount", 0.0)
  let (amount_excl_tax, tax_amount, total_amount) = if raw_excl > 0.0 {
    compute_tax_totals(raw_excl, tax_rate)
  } else if raw_total > 0.0 {
    let excl = round2(raw_total / (1.0 + tax_rate / 100.0))
    let tax = round2(raw_total - excl)
    (excl, tax, round2(raw_total))
  } else {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "发票不含税金额或价税合计必须大于 0")
  }

  let invoice_date = json_str(body, "invoiceDate", today_iso_date())
  let notes = json_str(body, "notes", "")
  let att_ids : Array[Json] = []
  if body.get("attachmentIds") is Some(Array(arr)) {
    for a in arr {
      if a is String(s) && s.trim().to_owned() != "" {
        att_ids.push(Json::string(s.trim().to_owned()))
      }
    }
  }
  let att_json = Json::array(att_ids).stringify()

  let ap_opt = self.get_payable_by_po(po_id)
  let ap_id = match ap_opt {
    Some(a) => a.id
    None => ""
  }

  let id = next_id("inv")
  let now = @plugin_kit.now_iso()
  let s = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO purchase_invoices(
      #|  id, invoice_no, invoice_code, invoice_type, po_id, po_no, ap_id,
      #|  supplier_id, supplier_name, amount_excl_tax, tax_rate, tax_amount, total_amount,
      #|  invoice_date, verify_status, attachments_json, notes,
      #|  created_by, created_by_name, created_at, updated_at
      #|) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,'verified',?15,?16,?17,?18,?19,?19)
    ),
  )
  bind_str(s, 1, id)
  bind_str(s, 2, invoice_no)
  bind_str(s, 3, invoice_code)
  bind_str(s, 4, invoice_type)
  bind_str(s, 5, po.id)
  bind_str(s, 6, po.po_no)
  bind_str(s, 7, ap_id)
  bind_str(s, 8, po.supplier_id)
  bind_str(s, 9, po.supplier_name)
  bind_double(s, 10, amount_excl_tax)
  bind_double(s, 11, tax_rate)
  bind_double(s, 12, tax_amount)
  bind_double(s, 13, total_amount)
  bind_str(s, 14, invoice_date)
  bind_str(s, 15, att_json)
  bind_str(s, 16, notes)
  bind_int(s, 17, user.userid)
  bind_str(s, 18, user.nickname)
  bind_str(s, 19, now)
  step_and_finalize(s)

  // Update three-way match status on invoices of this PO & sync AP invoice_no
  let twm = self.get_po_three_way_match(po_id)
  if twm.match_status == "matched" {
    let m_stmt = prepare_stmt(
      self.conn,
      "UPDATE purchase_invoices SET verify_status='matched', updated_at=?2 WHERE po_id=?1",
    )
    bind_str(m_stmt, 1, po_id)
    bind_str(m_stmt, 2, now)
    step_and_finalize(m_stmt)
  }
  if ap_id != "" {
    let upd_ap = prepare_stmt(
      self.conn,
      "UPDATE accounts_payable SET invoice_no=?2, updated_at=?3 WHERE id=?1",
    )
    bind_str(upd_ap, 1, ap_id)
    bind_str(upd_ap, 2, invoice_no)
    bind_str(upd_ap, 3, now)
    step_and_finalize(upd_ap)
  }

  let list = self.list_purchase_invoices(po_id=po_id)
  for inv in list {
    if inv.id == id {
      return inv
    }
  }
  raise @plugin_kit.Internal("Failed to reload created invoice")
}

///|
pub fn Store::delete_purchase_invoice(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let s = prepare_stmt(self.conn, "DELETE FROM purchase_invoices WHERE id = ?1")
  bind_str(s, 1, id)
  step_and_finalize(s)
}

// ============================================================
// 5. PROCUREMENT SPEND & COST-SAVINGS ANALYTICS
// ============================================================

///|
pub fn Store::get_procurement_analytics(
  self : Store,
) -> ProcurementAnalytics raise @plugin_kit.ApiFail {
  let prs = self.list_purchase_requests()
  let pos = self.list_purchase_orders()
  let aps = self.list_payables()
  let rmas = self.list_rma_records()
  let suppliers = self.list_suppliers()

  let po_by_id : Map[String, PurchaseOrder] = Map([])
  let mut total_po_amount = 0.0
  let dept_amt : Map[String, Double] = Map([])
  let dept_cnt : Map[String, Int32] = Map([])
  let sup_amt : Map[String, Double] = Map([])
  let sup_cnt : Map[String, Int32] = Map([])
  let sup_name : Map[String, String] = Map([])
  let sup_tier : Map[String, String] = Map([])
  for s in suppliers {
    sup_tier[s.id] = s.computed_tier
    sup_name[s.id] = s.name
  }

  for po in pos {
    po_by_id[po.id] = po
    if po.status == "cancelled" {
      continue
    }
    total_po_amount = total_po_amount + po.total_amount
    let dept_key = if po.department == "" { "未分类部门" } else { po.department }
    dept_amt[dept_key] = dept_amt.get(dept_key).unwrap_or(0.0) + po.total_amount
    dept_cnt[dept_key] = dept_cnt.get(dept_key).unwrap_or(0) + 1

    sup_amt[po.supplier_id] = sup_amt.get(po.supplier_id).unwrap_or(0.0) + po.total_amount
    sup_cnt[po.supplier_id] = sup_cnt.get(po.supplier_id).unwrap_or(0) + 1
    if !sup_name.contains(po.supplier_id) {
      sup_name[po.supplier_id] = po.supplier_name
    }
  }

  // Cost-savings analysis across PR bid comparisons & budget vs PO
  let mut total_baseline = 0.0
  let mut total_awarded = 0.0
  let mut total_savings = 0.0
  let mut compared_pr_count : Int32 = 0
  for pr in prs {
    let quotes = self.list_quotes_for_pr(pr.id)
    let linked_po_total = match po_by_id.get(pr.po_id) {
      Some(p) if p.status != "cancelled" => p.total_amount
      _ => 0.0
    }
    let (base, awarded, saving) = compute_bid_savings(
      quotes,
      pr.estimated_total,
      linked_po_total,
    )
    if base > 0.0 {
      total_baseline = total_baseline + base
      total_awarded = total_awarded + awarded
      total_savings = total_savings + saving
      compared_pr_count = compared_pr_count + 1
    }
  }
  let savings_rate = if total_baseline > 0.0 {
    round1(total_savings / total_baseline * 100.0)
  } else {
    0.0
  }

  // Invoice & AP & RMA financial totals
  let mut total_invoiced = 0.0
  let mut total_pending_invoice = 0.0
  let mut total_ap_unpaid = 0.0
  for ap in aps {
    total_invoiced = total_invoiced + ap.invoiced_amount
    total_pending_invoice = total_pending_invoice + ap.pending_invoice_amount
    total_ap_unpaid = total_ap_unpaid + ap.unpaid_amount
  }

  let mut total_rma_deduction = 0.0
  let mut confirmed_rma_count : Int32 = 0
  for r in rmas {
    if r.status == "confirmed" || r.status == "completed" {
      confirmed_rma_count = confirmed_rma_count + 1
      if r.ap_deducted || r.rma_type != "replacement" {
        total_rma_deduction = total_rma_deduction + r.deduction_amount
      }
    }
  }

  // Build sorted spend buckets
  let by_department : Array[SpendBucket] = []
  for k, amt in dept_amt {
    let share = if total_po_amount > 0.0 {
      round1(amt / total_po_amount * 100.0)
    } else {
      0.0
    }
    by_department.push({
      key: k,
      label: k,
      extra: "",
      order_count: dept_cnt.get(k).unwrap_or(0),
      total_amount: round2(amt),
      share_percent: share,
    })
  }
  by_department.sort_by(fn(a, b) { b.total_amount.compare(a.total_amount) })

  let by_supplier : Array[SpendBucket] = []
  for sid, amt in sup_amt {
    let share = if total_po_amount > 0.0 {
      round1(amt / total_po_amount * 100.0)
    } else {
      0.0
    }
    by_supplier.push({
      key: sid,
      label: sup_name.get(sid).unwrap_or(sid),
      extra: sup_tier.get(sid).unwrap_or("A"),
      order_count: sup_cnt.get(sid).unwrap_or(0),
      total_amount: round2(amt),
      share_percent: share,
    })
  }
  by_supplier.sort_by(fn(a, b) { b.total_amount.compare(a.total_amount) })

  {
    total_po_amount: round2(total_po_amount),
    total_bid_baseline: round2(total_baseline),
    total_awarded_amount: round2(total_awarded),
    total_savings_amount: round2(total_savings),
    savings_rate_percent: savings_rate,
    compared_pr_count,
    total_invoiced_amount: round2(total_invoiced),
    total_pending_invoice_amount: round2(total_pending_invoice),
    total_rma_deduction_amount: round2(total_rma_deduction),
    total_rma_count: confirmed_rma_count,
    total_ap_unpaid: round2(total_ap_unpaid),
    by_department,
    by_supplier,
  }
}
