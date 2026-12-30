///|
test "normalize_cycle_costs accurately computes monthly and annual CNY costs" {
  let (m1, a1) = @subscriptions_server.normalize_cycle_costs(
    1000.0,
    "monthly",
    30,
  )
  assert_eq(m1, 1000.0)
  assert_eq(a1, 12000.0)

  let (m2, a2) = @subscriptions_server.normalize_cycle_costs(
    3000.0,
    "quarterly",
    90,
  )
  assert_eq(m2, 1000.0)
  assert_eq(a2, 12000.0)

  let (m3, a3) = @subscriptions_server.normalize_cycle_costs(
    6000.0,
    "semiannual",
    180,
  )
  assert_eq(m3, 1000.0)
  assert_eq(a3, 12000.0)

  let (m4, a4) = @subscriptions_server.normalize_cycle_costs(
    12000.0,
    "annual",
    365,
  )
  assert_eq(m4, 1000.0)
  assert_eq(a4, 12000.0)

  let (m5, a5) = @subscriptions_server.normalize_cycle_costs(
    2000.0,
    "custom",
    60,
  )
  assert_eq(m5, 1000.0)
  assert_eq(a5, 12166.67)
}

///|
test "advance_billing_date clamps month end and handles all cycles" {
  assert_eq(
    @subscriptions_server.advance_billing_date("2026-01-31", "monthly", 30),
    "2026-02-28",
  )
  assert_eq(
    @subscriptions_server.advance_billing_date("2026-01-31", "quarterly", 90),
    "2026-04-30",
  )
  assert_eq(
    @subscriptions_server.advance_billing_date("2026-01-15", "semiannual", 180),
    "2026-07-15",
  )
  assert_eq(
    @subscriptions_server.advance_billing_date("2026-03-01", "annual", 365),
    "2027-03-01",
  )
  assert_eq(
    @subscriptions_server.advance_billing_date("2026-03-01", "custom", 45),
    "2026-04-15",
  )
}

///|
test "match_alert_tier selects tightest threshold and overdue" {
  let tiers = [30, 7, 1]
  assert_eq(@subscriptions_server.match_alert_tier(45, tiers), None)
  assert_eq(@subscriptions_server.match_alert_tier(30, tiers), Some("30d"))
  assert_eq(@subscriptions_server.match_alert_tier(15, tiers), Some("30d"))
  assert_eq(@subscriptions_server.match_alert_tier(7, tiers), Some("7d"))
  assert_eq(@subscriptions_server.match_alert_tier(3, tiers), Some("7d"))
  assert_eq(@subscriptions_server.match_alert_tier(1, tiers), Some("1d"))
  assert_eq(@subscriptions_server.match_alert_tier(0, tiers), Some("1d"))
  assert_eq(@subscriptions_server.match_alert_tier(-2, tiers), Some("overdue"))
}

///|
test "store CRUD, renewal progression, status lifecycle, and seed data" {
  let store = @subscriptions_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let seeded = store.list_all_subscriptions(today="2026-06-01")
  assert_true(seeded.length() >= 9)

  let summary = @subscriptions_server.compute_dashboard_summary(
    seeded,
    zombie_warning_days=14,
  )
  assert_true(summary.kpi.monthly_fixed_cost_cny > 0.0)
  assert_true(
    summary.kpi.annual_fixed_cost_cny > summary.kpi.monthly_fixed_cost_cny,
  )
  assert_true(summary.by_department.length() >= 4)
  assert_true(summary.by_category.length() >= 5)

  let created = store.create_subscription(
    "sub-test-1",
    {
      name: "Cloudflare Enterprise",
      vendor: "Cloudflare",
      category: "cloud",
      department: "运维部",
      billing_cycle: "monthly",
      custom_cycle_days: 30,
      amount: 200.0,
      currency: "USD",
      exchange_rate: 7.25,
      auto_renew: true,
      start_date: "2026-05-01",
      next_billing_date: "2026-06-05",
      owner_id: 101,
      owner_name: "测试负责人",
      owner_avatar: "",
      notify_dialog_id: 888,
      notify_dialog_name: "运维通知群",
      account_info: "cf@corp.test",
      notes: "WAF + CDN",
      seat_managed: false,
      seat_total: 0,
      seat_unit_price: 0.0,
      allocations: [],
    },
    101,
    today="2026-06-01",
  )
  assert_eq(created.amount_cny, 1450.0)
  assert_eq(created.monthly_cost_cny, 1450.0)
  assert_eq(created.effective_status, "expiring")
  assert_true(created.is_zombie_risk)

  let user : @subscriptions_server.AuthUser = {
    userid: 101,
    nickname: "测试负责人",
    email: "t@corp.test",
    avatar: "",
    is_admin: true,
    token: "tok",
  }
  let (renewed_sub, ren) = store.record_renewal(
    "ren-test-1",
    created.id,
    {
      paid_date: "2026-06-02",
      amount: 200.0,
      currency: "USD",
      exchange_rate: 7.25,
      next_billing_date: "",
      invoice_no: "INV-CF-001",
      note: "已付款",
      attachment_ids: [],
    },
    user,
    today="2026-06-01",
  )
  assert_eq(renewed_sub.next_billing_date, "2026-07-05")
  assert_eq(renewed_sub.renewal_count, 1)
  assert_eq(ren.invoice_no, "INV-CF-001")

  let paused = store.change_subscription_status(
    created.id,
    "pause",
    reason="临时暂停",
    today="2026-06-01",
  )
  assert_eq(paused.status, "paused")
  let resumed = store.change_subscription_status(
    created.id,
    "resume",
    today="2026-06-01",
  )
  assert_eq(resumed.status, "active")
  let archived = store.change_subscription_status(
    created.id,
    "archive",
    reason="已下线",
    today="2026-06-01",
  )
  assert_eq(archived.status, "archived")
  assert_eq(archived.auto_renew, false)
  store.delete_subscription(created.id)
  assert_true(store.get_subscription(created.id) is None)
}

///|
async test "alert scan sends DM + group notifications once and deduplicates on second run" {
  let config : @subscriptions_server.AppConfig = {
    db_path: ":memory:",
    uploads_dir: "/tmp",
    static_dir: "/tmp",
    dootask_server: "http://127.0.0.1:9",
    app_id: "subscriptions",
    app_secret: "",
    admin_user_ids: [1],
    default_alert_dialog_id: 900,
    skip_seed: true,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @subscriptions_server.AppState::init(config)
  defer app.close()

  let dm_sent : Array[(Int32, String)] = []
  let grp_sent : Array[(Int32, String)] = []
  app.set_notify_user_hook(
    Some((uid, msg) => {
      dm_sent.push((uid, msg))
      true
    }),
  )
  app.set_notify_group_hook(
    Some((did, msg) => {
      grp_sent.push((did, msg))
      true
    }),
  )

  let _ = app.store.create_subscription(
    "sub-alert-1",
    {
      name: "生产 SSL 证书",
      vendor: "DigiCert",
      category: "ssl",
      department: "运维部",
      billing_cycle: "annual",
      custom_cycle_days: 365,
      amount: 2400.0,
      currency: "CNY",
      exchange_rate: 1.0,
      auto_renew: true,
      start_date: "2025-06-06",
      next_billing_date: "2026-06-06",
      owner_id: 42,
      owner_name: "运维小王",
      owner_avatar: "",
      notify_dialog_id: 777,
      notify_dialog_name: "运维告警群",
      account_info: "",
      notes: "",
      seat_managed: false,
      seat_total: 0,
      seat_unit_price: 0.0,
      allocations: [],
    },
    42,
    today="2026-06-01",
  )

  let r1 = app.run_alert_scan(today="2026-06-01")
  assert_eq(r1.scanned_count, 1)
  assert_eq(r1.alerts_triggered, 1)
  assert_eq(r1.delivered_count, 1)
  assert_eq(r1.skipped_duplicate_count, 0)
  assert_eq(dm_sent.length(), 1)
  assert_eq(grp_sent.length(), 1)
  assert_eq(dm_sent[0].0, 42)
  assert_eq(grp_sent[0].0, 777)

  let r2 = app.run_alert_scan(today="2026-06-01")
  assert_eq(r2.alerts_triggered, 0)
  assert_eq(r2.skipped_duplicate_count, 1)
  assert_eq(dm_sent.length(), 1)
  assert_eq(grp_sent.length(), 1)

  let r3 = app.run_alert_scan(today="2026-06-05")
  assert_eq(r3.alerts_triggered, 1)
  assert_eq(dm_sent.length(), 2)
  assert_eq(grp_sent.length(), 2)
}

///|
test "calendar projects monthly and quarterly events into target month" {
  let store = @subscriptions_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let _ = store.create_subscription(
    "sub-cal-1",
    {
      name: "月付云集群",
      vendor: "阿里云",
      category: "cloud",
      department: "研发部",
      billing_cycle: "monthly",
      custom_cycle_days: 30,
      amount: 5000.0,
      currency: "CNY",
      exchange_rate: 1.0,
      auto_renew: true,
      start_date: "2026-05-10",
      next_billing_date: "2026-06-10",
      owner_id: 1,
      owner_name: "管理员",
      owner_avatar: "",
      notify_dialog_id: 0,
      notify_dialog_name: "",
      account_info: "",
      notes: "",
      seat_managed: false,
      seat_total: 0,
      seat_unit_price: 0.0,
      allocations: [],
    },
    1,
    today="2026-06-01",
  )
  let subs = store.list_all_subscriptions(today="2026-06-01")
  let june = @subscriptions_server.project_calendar_events_for_month(
    subs,
    2026,
    6,
    "2026-06-01",
  )
  assert_eq(june.length(), 1)
  assert_eq(june[0].date, "2026-06-10")
  assert_eq(june[0].is_projected, false)

  let aug = @subscriptions_server.project_calendar_events_for_month(
    subs,
    2026,
    8,
    "2026-06-01",
  )
  assert_eq(aug.length(), 1)
  assert_eq(aug[0].date, "2026-08-10")
  assert_eq(aug[0].is_projected, true)
}

///|
test "seat allocation, idle waste calculation, and one-click reclaim" {
  let store = @subscriptions_server.Store::open(":memory:", skip_seed=true)
  defer store.close()

  let sub = store.create_subscription(
    "sub-seat-1",
    {
      name: "Figma Enterprise",
      vendor: "Figma",
      category: "saas",
      department: "设计部",
      billing_cycle: "monthly",
      custom_cycle_days: 30,
      amount: 2000.0,
      currency: "CNY",
      exchange_rate: 1.0,
      auto_renew: true,
      start_date: "2026-01-01",
      next_billing_date: "2026-07-01",
      owner_id: 10,
      owner_name: "设计负责人",
      owner_avatar: "",
      notify_dialog_id: 0,
      notify_dialog_name: "",
      account_info: "",
      notes: "",
      seat_managed: true,
      seat_total: 10,
      seat_unit_price: 200.0,
      allocations: [],
    },
    10,
    today="2026-06-01",
  )

  let s1 = store.create_seat(
    "seat-1",
    sub.id,
    {
      userid: 201,
      user_name: "设计师甲",
      user_avatar: "",
      account_email: "a@corp.test",
      assigned_date: "2026-01-10",
      last_active_date: "2026-05-30",
      status: "active",
      note: "",
    },
    today="2026-06-01",
  )
  let s2 = store.create_seat(
    "seat-2",
    sub.id,
    {
      userid: 202,
      user_name: "设计师乙",
      user_avatar: "",
      account_email: "b@corp.test",
      assigned_date: "2026-01-12",
      last_active_date: "2026-03-01",
      status: "idle",
      note: "长期未登录",
    },
    today="2026-06-01",
  )
  let _ = store.create_seat(
    "seat-3",
    sub.id,
    {
      userid: 203,
      user_name: "设计师丙",
      user_avatar: "",
      account_email: "c@corp.test",
      assigned_date: "2026-02-01",
      last_active_date: "2026-03-15",
      status: "idle",
      note: "项目已结束",
    },
    today="2026-06-01",
  )
  assert_eq(s1.status, "active")

  let loaded = store.get_subscription(sub.id, today="2026-06-01").unwrap()
  assert_eq(loaded.seat_summary.total_seats, 10)
  assert_eq(loaded.seat_summary.assigned_count, 3)
  assert_eq(loaded.seat_summary.active_count, 1)
  assert_eq(loaded.seat_summary.idle_count, 2)
  assert_eq(loaded.seat_summary.wasted_monthly_cny, 400.0)
  assert_eq(loaded.seat_summary.reclaimable_annual_cny, 4800.0)

  let reclaimed = store.reclaim_seat(sub.id, s2.id, note="离职回收")
  assert_eq(reclaimed.status, "reclaimed")

  let after_reclaim = store.get_subscription(sub.id, today="2026-06-01").unwrap()
  assert_eq(after_reclaim.seat_summary.assigned_count, 2)
  assert_eq(after_reclaim.seat_summary.idle_count, 1)
  assert_eq(after_reclaim.seat_summary.reclaimed_count, 1)
  assert_eq(after_reclaim.seat_summary.wasted_monthly_cny, 200.0)
}

///|
test "multi-department cost allocation and department annual budget over-spend detection" {
  let store = @subscriptions_server.Store::open(":memory:", skip_seed=true)
  defer store.close()

  // Invalid allocation sum (!= 100%) must fail validation
  let bad_alloc = try {
    let _ = @subscriptions_server.validate_and_normalize_allocations([
      { department: "研发部", percent: 60.0 },
      { department: "产品部", percent: 25.0 },
    ])
    false
  } catch {
    _ => true
  }
  assert_true(bad_alloc)

  // Create shared subscription split 60% 研发部 + 40% 产品部 -> 10,000/mo = 120,000/yr
  let _ = store.create_subscription(
    "sub-alloc-1",
    {
      name: "共享 AI GPU 集群",
      vendor: "云算力平台",
      category: "ai_api",
      department: "研发部",
      billing_cycle: "monthly",
      custom_cycle_days: 30,
      amount: 10000.0,
      currency: "CNY",
      exchange_rate: 1.0,
      auto_renew: true,
      start_date: "2026-01-01",
      next_billing_date: "2026-07-01",
      owner_id: 1,
      owner_name: "管理员",
      owner_avatar: "",
      notify_dialog_id: 0,
      notify_dialog_name: "",
      account_info: "",
      notes: "",
      seat_managed: false,
      seat_total: 0,
      seat_unit_price: 0.0,
      allocations: [
        { department: "研发部", percent: 60.0 },
        { department: "产品部", percent: 40.0 },
      ],
    },
    1,
    today="2026-06-01",
  )

  // 研发部: 72,000/yr vs 60,000 budget -> 120% over_budget
  // 产品部: 48,000/yr vs 52,000 budget (85% warn) -> 92.3% warning
  let _ = store.upsert_department_budget("研发部", 60000.0, 85, "年度上限", 1)
  let _ = store.upsert_department_budget("产品部", 52000.0, 85, "年度上限", 1)

  let subs = store.list_all_subscriptions(today="2026-06-01")
  let budgets = store.list_department_budgets()
  let summary = @subscriptions_server.compute_dashboard_summary(
    subs,
    budgets~,
  )

  assert_eq(summary.kpi.over_budget_dept_count, 1)
  assert_eq(summary.kpi.warning_budget_dept_count, 1)
  assert_eq(summary.by_department.length(), 2)
  assert_eq(summary.by_department[0].label, "研发部")
  assert_eq(summary.by_department[0].monthly_cost_cny, 6000.0)
  assert_eq(summary.by_department[0].annual_cost_cny, 72000.0)
  assert_eq(summary.by_department[1].label, "产品部")
  assert_eq(summary.by_department[1].monthly_cost_cny, 4000.0)
  assert_eq(summary.by_department[1].annual_cost_cny, 48000.0)

  assert_eq(summary.department_budgets[0].department, "研发部")
  assert_eq(summary.department_budgets[0].status, "over_budget")
  assert_eq(summary.department_budgets[0].usage_percent, 120.0)
  assert_eq(summary.department_budgets[1].department, "产品部")
  assert_eq(summary.department_budgets[1].status, "warning")
  assert_eq(summary.department_budgets[1].usage_percent, 92.3)
}

///|
test "renewal price hike tracking computes percentage delta and dashboard trends" {
  let store = @subscriptions_server.Store::open(":memory:", skip_seed=true)
  defer store.close()

  let sub = store.create_subscription(
    "sub-price-1",
    {
      name: "企业安全审计 SaaS",
      vendor: "SecOps",
      category: "saas",
      department: "运维部",
      billing_cycle: "annual",
      custom_cycle_days: 365,
      amount: 10000.0,
      currency: "CNY",
      exchange_rate: 1.0,
      auto_renew: false,
      start_date: "2025-06-01",
      next_billing_date: "2026-06-01",
      owner_id: 1,
      owner_name: "运维负责人",
      owner_avatar: "",
      notify_dialog_id: 0,
      notify_dialog_name: "",
      account_info: "",
      notes: "",
      seat_managed: false,
      seat_total: 0,
      seat_unit_price: 0.0,
      allocations: [],
    },
    1,
    today="2026-06-01",
  )

  let user : @subscriptions_server.AuthUser = {
    userid: 1,
    nickname: "管理员",
    email: "a@corp.test",
    avatar: "",
    is_admin: true,
    token: "tok",
  }
  let (renewed, _) = store.record_renewal(
    "ren-price-1",
    sub.id,
    {
      paid_date: "2026-06-01",
      amount: 11850.0,
      currency: "CNY",
      exchange_rate: 1.0,
      next_billing_date: "2027-06-01",
      invoice_no: "INV-2026-88",
      note: "供应商涨价 18.5%",
      attachment_ids: [],
    },
    user,
    today="2026-06-01",
  )
  assert_eq(renewed.amount, 11850.0)
  assert_eq(renewed.price_change_percent, Some(18.5))

  let subs = store.list_all_subscriptions(today="2026-06-01")
  let price_histories = store.list_all_price_history_grouped()
  let summary = @subscriptions_server.compute_dashboard_summary(
    subs,
    price_histories~,
  )
  assert_eq(summary.kpi.price_hike_count, 1)
  assert_eq(summary.price_trends.length(), 1)
  assert_eq(summary.price_trends[0].change_percent, 18.5)
  assert_eq(summary.price_trends[0].annual_delta_cny, 1850.0)
}

///|
test "batch import creates valid rows, skips duplicates, and reports errors" {
  let store = @subscriptions_server.Store::open(":memory:", skip_seed=true)
  defer store.close()

  let rows : Array[@subscriptions_server.SaveSubscriptionInput] = [
    {
      name: "GitHub Enterprise",
      vendor: "GitHub",
      category: "saas",
      department: "研发部",
      billing_cycle: "annual",
      custom_cycle_days: 365,
      amount: 2100.0,
      currency: "USD",
      exchange_rate: 7.25,
      auto_renew: true,
      start_date: "2026-01-01",
      next_billing_date: "2027-01-01",
      owner_id: 1,
      owner_name: "陈明",
      owner_avatar: "",
      notify_dialog_id: 0,
      notify_dialog_name: "",
      account_info: "",
      notes: "",
      seat_managed: true,
      seat_total: 10,
      seat_unit_price: 210.0,
      allocations: [],
    },
    {
      name: "GitHub Enterprise",
      vendor: "GitHub",
      category: "saas",
      department: "研发部",
      billing_cycle: "annual",
      custom_cycle_days: 365,
      amount: 2100.0,
      currency: "USD",
      exchange_rate: 7.25,
      auto_renew: true,
      start_date: "2026-01-01",
      next_billing_date: "2027-01-01",
      owner_id: 1,
      owner_name: "陈明",
      owner_avatar: "",
      notify_dialog_id: 0,
      notify_dialog_name: "",
      account_info: "",
      notes: "",
      seat_managed: false,
      seat_total: 0,
      seat_unit_price: 0.0,
      allocations: [],
    },
    {
      name: "错误日期订阅",
      vendor: "Test",
      category: "other",
      department: "运维部",
      billing_cycle: "monthly",
      custom_cycle_days: 30,
      amount: 100.0,
      currency: "CNY",
      exchange_rate: 1.0,
      auto_renew: false,
      start_date: "2026-01-01",
      next_billing_date: "not-a-date",
      owner_id: 1,
      owner_name: "林远",
      owner_avatar: "",
      notify_dialog_id: 0,
      notify_dialog_name: "",
      account_info: "",
      notes: "",
      seat_managed: false,
      seat_total: 0,
      seat_unit_price: 0.0,
      allocations: [],
    },
  ]

  let res = store.import_subscriptions(
    rows,
    1,
    skip_duplicates=true,
    today="2026-06-01",
  )
  assert_eq(res.total_rows, 3)
  assert_eq(res.imported_count, 1)
  assert_eq(res.skipped_count, 1)
  assert_eq(res.failed_count, 1)
  assert_eq(store.list_all_subscriptions(today="2026-06-01").length(), 1)
}

///|
async test "legacy v0.1.0 SQLite database migrates idempotently without data loss and backfills v2 demo data" {
  let db_path = "/tmp/subscriptions-legacy-migration-test.db"
  @fs.remove(db_path) catch { _ => () }
  @fs.remove("\{db_path}-wal") catch { _ => () }
  @fs.remove("\{db_path}-shm") catch { _ => () }

  // Create a legacy v0.1.0 database (without seat_* / allocations_json columns or new v2 tables)
  let raw_conn = @sqlite3.Connection::open(db_path)
  let legacy_sql =
    #|CREATE TABLE subscriptions (
    #|  id TEXT PRIMARY KEY,
    #|  sub_no TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  vendor TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT 'other',
    #|  department TEXT NOT NULL DEFAULT '',
    #|  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
    #|  custom_cycle_days INTEGER NOT NULL DEFAULT 30,
    #|  amount REAL NOT NULL DEFAULT 0,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  exchange_rate REAL NOT NULL DEFAULT 1,
    #|  auto_renew INTEGER NOT NULL DEFAULT 0,
    #|  start_date TEXT NOT NULL DEFAULT '',
    #|  next_billing_date TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  notify_dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  notify_dialog_name TEXT NOT NULL DEFAULT '',
    #|  account_info TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  last_renewed_at TEXT,
    #|  renewal_count INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|INSERT INTO subscriptions (id, sub_no, name, vendor, category, department, billing_cycle, custom_cycle_days, amount, currency, exchange_rate, auto_renew, start_date, next_billing_date, status, owner_name, created_at, updated_at)
    #|VALUES ('sub-seed-005', 'SUB-2026-005', 'Figma Organization 设计协同席位', 'Figma Inc.', 'saas', '设计部', 'annual', 365, 1800.0, 'USD', 7.25, 1, '2025-07-01', '2026-07-01', 'active', '苏晴', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
    #|INSERT INTO subscriptions (id, sub_no, name, vendor, category, department, billing_cycle, custom_cycle_days, amount, currency, exchange_rate, auto_renew, start_date, next_billing_date, status, owner_name, created_at, updated_at)
    #|VALUES ('sub-user-custom', 'SUB-2026-999', '用户自建自定义订阅', 'CustomVendor', 'cloud', '研发部', 'monthly', 30, 500.0, 'CNY', 1.0, 0, '2026-01-01', '2026-07-01', 'active', '张三', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
  let mut rem : StringView = legacy_sql[:]
  while true {
    match raw_conn.prepare_next(rem) {
      None => break
      Some((stmt, rest)) => {
        while stmt.step() {
          ()
        }
        stmt.finalize()
        rem = rest
      }
    }
  }
  raw_conn.close()

  // Reopen with Store::open -> must smoothly migrate, preserve custom row, and backfill v2 demo data
  let upgraded = @subscriptions_server.Store::open(db_path, skip_seed=false)

  let all = upgraded.list_all_subscriptions(today="2026-06-01")
  assert_eq(all.length(), 2)
  let custom = upgraded.get_subscription("sub-user-custom", today="2026-06-01").unwrap()
  assert_eq(custom.name, "用户自建自定义订阅")
  assert_eq(custom.amount, 500.0)

  let figma = upgraded.get_subscription("sub-seed-005", today="2026-06-01").unwrap()
  assert_eq(figma.seat_managed, true)
  assert_eq(figma.seat_summary.idle_count, 3)
  assert_true(figma.seat_summary.wasted_monthly_cny > 0.0)
  assert_true(upgraded.list_department_budgets().length() >= 4)
  assert_true(upgraded.list_price_history("sub-seed-005").length() >= 2)
  upgraded.close()
  @fs.remove(db_path) catch { _ => () }
  @fs.remove("\{db_path}-wal") catch { _ => () }
  @fs.remove("\{db_path}-shm") catch { _ => () }
}

///|
fn search_bearer_headers(
  token : String,
  lang~ : String = "zh-CN",
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h[@http.CaseInsensitiveString("Accept-Language")] = lang
  h
}

///|
fn parse_json_obj(raw : String) -> Map[String, Json] {
  let j = @json.parse(raw) catch { e => abort("Invalid JSON: \{e}") }
  match j {
    Object(m) => m
    _ => abort("Expected JSON object")
  }
}

///|
fn is_valid_tone(tone : String) -> Bool {
  match tone {
    "success" | "danger" | "warning" | "info" | "muted" => true
    _ => false
  }
}

///|
fn assert_entry_contract(entry : Map[String, Json]) -> Unit raise {
  let id = @subscriptions_server.json_str(entry, "id", "")
  let title = @subscriptions_server.json_str(entry, "title", "")
  assert_true(id != "")
  assert_true(title != "")
  assert_eq(@subscriptions_server.json_str(entry, "icon", "X"), "")
  match entry.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for t in tags {
        match t {
          Object(tm) => {
            assert_true(@subscriptions_server.json_str(tm, "name", "") != "")
            assert_true(
              is_valid_tone(@subscriptions_server.json_str(tm, "tone", "")),
            )
          }
          _ => abort("Expected tag object")
        }
      }
    }
    _ => abort("Expected tags array")
  }
  match entry.get("open") {
    Some(Object(open_obj)) => {
      assert_eq(@subscriptions_server.json_str(open_obj, "key", ""), "home")
      match open_obj.get("query") {
        Some(Object(q)) => {
          assert_true(q.length() >= 1)
          for _, v in q {
            match v {
              String(_) | Number(_, ..) | True | False => ()
              _ => abort("open.query must contain only flat primitive values")
            }
          }
        }
        _ => abort("Expected open.query object")
      }
    }
    _ => abort("Expected open object")
  }
}

///|
async fn with_subscriptions_test_server(
  skip_seed~ : Bool = false,
  run : async (@subscriptions_server.AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="subscriptions_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{sdir}/index.html", "<!doctype html><html></html>")

  let config : @subscriptions_server.AppConfig = {
    db_path: "\{tmp}/subscriptions.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "subscriptions",
    app_secret: "",
    admin_user_ids: [1],
    default_alert_dialog_id: 0,
    skip_seed,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @subscriptions_server.AppState::init(config)
  defer app.close()

  app.set_auth_hook(
    Some(tok => {
      if tok == "admin-token" {
        Some({
          userid: 1,
          nickname: "订阅管理员",
          email: "admin@corp.test",
          avatar: "",
          is_admin: true,
          token: "admin-token",
        })
      } else if tok == "member-token" {
        Some({
          userid: 20,
          nickname: "普通成员",
          email: "member@corp.test",
          avatar: "",
          is_admin: false,
          token: "member-token",
        })
      } else {
        None
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url)
  })
}

///|
async test "unified-search: auth, empty term, entities, visibility, pagination, i18n, and schema contract" {
  with_subscriptions_test_server(skip_seed=false, (app, base_url) => {
    // 1. Unauthenticated / invalid token -> 401
    let (unauth, _) = @http.get("\{base_url}/api/unified-search?term=Figma")
    assert_eq(unauth.code, 401)
    let (bad_tok, _) = @http.get(
      "\{base_url}/api/unified-search?term=Figma",
      headers=search_bearer_headers("invalid-token"),
    )
    assert_eq(bad_tok.code, 401)

    // 2. Empty / whitespace term -> {entries: [], isPaginated: false, cursor: null}
    for qs in ["", "?term=", "?term=%20%20", "?q="] {
      let (er, eb) = @http.get(
        "\{base_url}/api/unified-search\{qs}",
        headers=search_bearer_headers("admin-token"),
      )
      assert_eq(er.code, 200)
      let eobj = parse_json_obj(eb.text())
      match eobj.get("entries") {
        Some(Array(arr)) => assert_eq(arr.length(), 0)
        _ => abort("Expected entries array")
      }
      assert_eq(@subscriptions_server.json_bool(eobj, "isPaginated", true), false)
      assert_true(eobj.get("cursor") is Some(Null))
    }

    // Create a custom subscription + renewal + seat + budget to verify all 4 entity types
    let custom_sub = app.store.create_subscription(
      "sub-srch-01",
      {
        name: "极光观测监控套件",
        vendor: "AuroraCloud",
        category: "cloud",
        department: "平台工程部",
        billing_cycle: "monthly",
        custom_cycle_days: 30,
        amount: 3200.0,
        currency: "CNY",
        exchange_rate: 1.0,
        auto_renew: true,
        start_date: "2026-01-01",
        next_billing_date: "2026-06-05",
        owner_id: 1,
        owner_name: "订阅管理员",
        owner_avatar: "",
        notify_dialog_id: 0,
        notify_dialog_name: "",
        account_info: "aurora-ops@corp.test",
        notes: "全链路日志与指标告警",
        seat_managed: true,
        seat_total: 5,
        seat_unit_price: 640.0,
        allocations: [],
      },
      1,
      today="2026-06-01",
    )
    let admin_user : @subscriptions_server.AuthUser = {
      userid: 1,
      nickname: "订阅管理员",
      email: "admin@corp.test",
      avatar: "",
      is_admin: true,
      token: "admin-token",
    }
    let _ = app.store.record_renewal(
      "ren-srch-01",
      custom_sub.id,
      {
        paid_date: "2026-06-01",
        amount: 3200.0,
        currency: "CNY",
        exchange_rate: 1.0,
        next_billing_date: "2026-07-05",
        invoice_no: "INV-AURORA-202606",
        note: "极光六月对公专票已归档",
        attachment_ids: [],
      },
      admin_user,
      today="2026-06-01",
    )
    let _ = app.store.create_seat(
      "seat-srch-01",
      custom_sub.id,
      {
        userid: 301,
        user_name: "林晓峰",
        user_avatar: "",
        account_email: "linxiaofeng@corp.test",
        assigned_date: "2026-02-01",
        last_active_date: "2026-03-01",
        status: "idle",
        note: "长期闲置待回收",
      },
      today="2026-06-01",
    )
    let _ = app.store.upsert_department_budget(
      "平台工程部",
      30000.0,
      85,
      "核心观测预算上限",
      1,
    )

    // 3. Entity hits: subscription, renewal (via q fallback), seat, department budget
    // 3a. Subscription hit (by vendor)
    let (r_sub, b_sub) = @http.get(
      "\{base_url}/api/unified-search?term=AuroraCloud",
      headers=search_bearer_headers("admin-token"),
    )
    assert_eq(r_sub.code, 200)
    let sub_entries = match parse_json_obj(b_sub.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("Expected entries")
    }
    assert_eq(sub_entries.length(), 1)
    match sub_entries[0] {
      Object(e) => {
        assert_entry_contract(e)
        assert_eq(@subscriptions_server.json_str(e, "id", ""), "sub:sub-srch-01")
        match e.get("open") {
          Some(Object(o)) =>
            match o.get("query") {
              Some(Object(q)) =>
                assert_eq(
                  @subscriptions_server.json_str(q, "subscriptionId", ""),
                  "sub-srch-01",
                )
              _ => abort("Expected open.query")
            }
          _ => abort("Expected open")
        }
      }
      _ => abort("Expected object")
    }

    // 3b. Renewal hit via `q` fallback (by invoice_no)
    let (r_ren, b_ren) = @http.get(
      "\{base_url}/api/unified-search?q=INV-AURORA-202606",
      headers=search_bearer_headers("admin-token"),
    )
    assert_eq(r_ren.code, 200)
    let ren_entries = match parse_json_obj(b_ren.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("Expected entries")
    }
    assert_eq(ren_entries.length(), 1)
    match ren_entries[0] {
      Object(e) => {
        assert_entry_contract(e)
        assert_eq(
          @subscriptions_server.json_str(e, "id", ""),
          "renewal:ren-srch-01",
        )
        match e.get("open") {
          Some(Object(o)) =>
            match o.get("query") {
              Some(Object(q)) =>
                assert_eq(
                  @subscriptions_server.json_str(q, "subscriptionId", ""),
                  "sub-srch-01",
                )
              _ => abort("Expected open.query")
            }
          _ => abort("Expected open")
        }
      }
      _ => abort("Expected object")
    }

    // 3c. Seat hit (by email)
    let (r_seat, b_seat) = @http.get(
      "\{base_url}/api/unified-search?term=linxiaofeng@corp.test",
      headers=search_bearer_headers("admin-token"),
    )
    assert_eq(r_seat.code, 200)
    let seat_entries = match parse_json_obj(b_seat.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("Expected entries")
    }
    assert_eq(seat_entries.length(), 1)
    match seat_entries[0] {
      Object(e) => {
        assert_entry_contract(e)
        assert_eq(
          @subscriptions_server.json_str(e, "id", ""),
          "seat:seat-srch-01",
        )
      }
      _ => abort("Expected object")
    }

    // 3d. Department budget hit (by budget note)
    let (r_bgt, b_bgt) = @http.get(
      "\{base_url}/api/unified-search?term=%E6%A0%B8%E5%BF%83%E8%A7%82%E6%B5%8B%E9%A2%84%E7%AE%97%E4%B8%8A%E9%99%90",
      headers=search_bearer_headers("admin-token"),
    )
    assert_eq(r_bgt.code, 200)
    let bgt_entries = match parse_json_obj(b_bgt.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("Expected entries")
    }
    assert_eq(bgt_entries.length(), 1)
    match bgt_entries[0] {
      Object(e) => {
        assert_entry_contract(e)
        assert_eq(
          @subscriptions_server.json_str(e, "id", ""),
          "budget:平台工程部",
        )
        match e.get("open") {
          Some(Object(o)) =>
            match o.get("query") {
              Some(Object(q)) =>
                assert_eq(
                  @subscriptions_server.json_str(q, "tab", ""),
                  "dashboard",
                )
              _ => abort("Expected open.query")
            }
          _ => abort("Expected open")
        }
      }
      _ => abort("Expected object")
    }

    // 4. Visibility scope consistency: authenticated member sees the same ledger scope as GET /api/subscriptions,
    // while still blocked from mutating admin-owned records (403)
    let (m_srch, m_body) = @http.get(
      "\{base_url}/api/unified-search?term=AuroraCloud",
      headers=search_bearer_headers("member-token"),
    )
    assert_eq(m_srch.code, 200)
    let m_entries = match parse_json_obj(m_body.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("Expected entries")
    }
    assert_eq(m_entries.length(), 1)
    let m_post_headers = search_bearer_headers("member-token")
    m_post_headers[@http.CaseInsensitiveString("Content-Type")] = "application/json"
    let (m_mut, _) = @http.post(
      "\{base_url}/api/subscriptions/sub-srch-01/status",
      "{\"action\":\"pause\"}",
      headers=m_post_headers,
    )
    assert_eq(m_mut.code, 403)

    // 5. Pagination (limit=2, cursor=0 -> cursor="2", then cursor="2") & limit clamping & Accept-Language: en-US
    let (p1_r, p1_b) = @http.get(
      "\{base_url}/api/unified-search?term=SUB-2026&limit=2&cursor=0",
      headers=search_bearer_headers("admin-token", lang="en-US"),
    )
    assert_eq(p1_r.code, 200)
    let p1 = parse_json_obj(p1_b.text())
    assert_eq(@subscriptions_server.json_bool(p1, "isPaginated", false), true)
    assert_eq(@subscriptions_server.json_str(p1, "cursor", ""), "2")
    let p1_entries = match p1.get("entries") {
      Some(Array(a)) => a
      _ => abort("Expected array")
    }
    assert_eq(p1_entries.length(), 2)
    let seen_ids : Map[String, Bool] = Map([])
    for item in p1_entries {
      match item {
        Object(e) => {
          assert_entry_contract(e)
          let id = @subscriptions_server.json_str(e, "id", "")
          assert_true(seen_ids.get(id) is None)
          seen_ids[id] = true
          // Verify English tag translation
          match e.get("tags") {
            Some(Array(tags)) if tags.length() >= 1 =>
              match tags[0] {
                Object(tm) => {
                  let tn = @subscriptions_server.json_str(tm, "name", "")
                  assert_true(
                    tn == "Active" ||
                    tn == "Expiring Soon" ||
                    tn == "Overdue" ||
                    tn == "Paused" ||
                    tn == "Archived",
                  )
                }
                _ => abort("Expected tag object")
              }
            _ => abort("Expected at least 1 tag")
          }
        }
        _ => abort("Expected entry object")
      }
    }

    let (p2_r, p2_b) = @http.get(
      "\{base_url}/api/unified-search?term=SUB-2026&limit=2&cursor=2",
      headers=search_bearer_headers("admin-token", lang="en-US"),
    )
    assert_eq(p2_r.code, 200)
    let p2_entries = match parse_json_obj(p2_b.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("Expected array")
    }
    assert_eq(p2_entries.length(), 2)
    for item in p2_entries {
      match item {
        Object(e) => {
          assert_entry_contract(e)
          let id = @subscriptions_server.json_str(e, "id", "")
          assert_true(seen_ids.get(id) is None)
          seen_ids[id] = true
        }
        _ => abort("Expected entry object")
      }
    }

    // limit=0 clamps to 1; huge cursor returns empty with cursor=null
    let (cl_r, cl_b) = @http.get(
      "\{base_url}/api/unified-search?term=SUB-2026&limit=0&cursor=0",
      headers=search_bearer_headers("admin-token"),
    )
    assert_eq(cl_r.code, 200)
    let cl_obj = parse_json_obj(cl_b.text())
    match cl_obj.get("entries") {
      Some(Array(a)) => assert_eq(a.length(), 1)
      _ => abort("Expected array")
    }
    let (end_r, end_b) = @http.get(
      "\{base_url}/api/unified-search?term=SUB-2026&limit=50&cursor=999",
      headers=search_bearer_headers("admin-token"),
    )
    assert_eq(end_r.code, 200)
    let end_obj = parse_json_obj(end_b.text())
    assert_eq(@subscriptions_server.json_bool(end_obj, "isPaginated", true), false)
    assert_true(end_obj.get("cursor") is Some(Null))
  })
}
