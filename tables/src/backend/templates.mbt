///|
priv struct TemplateFieldSpec {
  name : String
  field_type : String
  config : Json
  width : Int32
  is_primary : Bool
}

///|
priv struct TemplateFilterSpec {
  id : String
  field_name : String
  operator : String
  value : String
}

///|
priv struct TemplateViewSpec {
  id : String
  name : String
  view_type : String
  kanban_field_name : String?
  filters : Array[TemplateFilterSpec]
}

///|
priv struct TemplateRuleSpec {
  id : String
  name : String
  expression : String
  target_field_name : String?
  style : String
}

///|
priv struct TemplateSpec {
  meta : TemplateMeta
  table_name : String
  kanban_field_name : String?
  fields : Array[TemplateFieldSpec]
  rows : Array[Map[String, Json]]
  views : Array[TemplateViewSpec]
  format_rules : Array[TemplateRuleSpec]
}

///|
fn opt_json(id : String, label : String, color : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(id)
  obj["label"] = Json::string(label)
  obj["color"] = Json::string(color)
  Json::object(obj)
}

///|
fn select_config(opts : Array[(String, String, String)]) -> Json {
  let arr : Array[Json] = []
  for o in opts {
    arr.push(opt_json(o.0, o.1, o.2))
  }
  let obj : Map[String, Json] = Map([])
  obj["options"] = Json::array(arr)
  Json::object(obj)
}

///|
fn number_config(
  format : String,
  precision : Int,
  currency? : String,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["format"] = Json::string(format)
  obj["precision"] = Json::number(precision.to_double())
  if currency is Some(c) {
    obj["currency"] = Json::string(c)
  }
  Json::object(obj)
}

///|
fn formula_config(
  expression : String,
  format : String,
  precision~ : Int = 2,
  currency? : String,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["expression"] = Json::string(expression)
  obj["format"] = Json::string(format)
  obj["precision"] = Json::number(precision.to_double())
  if currency is Some(c) {
    obj["currency"] = Json::string(c)
  }
  Json::object(obj)
}

///|
fn date_config(include_time~ : Bool = false) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["include_time"] = Json::boolean(include_time)
  Json::object(obj)
}

///|
fn empty_config() -> Json {
  Json::object(Map([]))
}

///|
fn make_row(pairs : Array[(String, Json)]) -> Map[String, Json] {
  let m : Map[String, Json] = Map([])
  for p in pairs {
    m[p.0] = p.1
  }
  m
}

///|
fn template_procurement() -> TemplateSpec {
  let fields : Array[TemplateFieldSpec] = [
    {
      name: "采购项目",
      field_type: "text",
      config: empty_config(),
      width: 210,
      is_primary: true,
    },
    {
      name: "供应商",
      field_type: "text",
      config: empty_config(),
      width: 150,
      is_primary: false,
    },
    {
      name: "品类",
      field_type: "select",
      config: select_config([
        ("cat_hw", "硬件设备", "blue"),
        ("cat_cloud", "云服务", "cyan"),
        ("cat_office", "办公耗材", "gray"),
        ("cat_svc", "专业服务", "purple"),
      ]),
      width: 120,
      is_primary: false,
    },
    {
      name: "单价",
      field_type: "number",
      config: number_config("currency", 2, currency="¥"),
      width: 130,
      is_primary: false,
    },
    {
      name: "数量",
      field_type: "number",
      config: number_config("number", 0),
      width: 95,
      is_primary: false,
    },
    {
      name: "折扣",
      field_type: "number",
      config: number_config("percent", 0),
      width: 95,
      is_primary: false,
    },
    {
      name: "含税总价",
      field_type: "formula",
      config: formula_config(
        "ROUND({单价} * {数量} * (1 - {折扣}) * 1.13, 2)",
        "currency",
        precision=2,
        currency="¥",
      ),
      width: 145,
      is_primary: false,
    },
    {
      name: "预算状态",
      field_type: "formula",
      config: formula_config(
        "IF({含税总价} > 20000, \"需总监审批\", \"常规审批\")",
        "text",
        precision=0,
      ),
      width: 135,
      is_primary: false,
    },
    {
      name: "期望交付日",
      field_type: "date",
      config: date_config(),
      width: 135,
      is_primary: false,
    },
    {
      name: "交付倒计时",
      field_type: "formula",
      config: formula_config(
        "IF(EMPTY({期望交付日}), \"-\", CONCAT(DATEDIF(TODAY(), {期望交付日}, \"D\"), \" 天\"))",
        "text",
        precision=0,
      ),
      width: 125,
      is_primary: false,
    },
    {
      name: "审批状态",
      field_type: "select",
      config: select_config([
        ("st_pending", "待审批", "amber"),
        ("st_approved", "已批准", "blue"),
        ("st_ordering", "采购中", "purple"),
        ("st_done", "已验收", "green"),
      ]),
      width: 120,
      is_primary: false,
    },
    {
      name: "关联任务",
      field_type: "task",
      config: empty_config(),
      width: 160,
      is_primary: false,
    },
  ]
  let rows : Array[Map[String, Json]] = [
    make_row([
      ("采购项目", Json::string("MacBook Pro 14\" M4 研发工作站")),
      ("供应商", Json::string("苹果企业直供")),
      ("品类", Json::string("cat_hw")),
      ("单价", Json::number(14999.0)),
      ("数量", Json::number(4.0)),
      ("折扣", Json::number(0.05)),
      ("期望交付日", Json::string("2027-01-12")),
      ("审批状态", Json::string("st_pending")),
    ]),
    make_row([
      ("采购项目", Json::string("阿里云华东生产集群包年续费")),
      ("供应商", Json::string("阿里云计算")),
      ("品类", Json::string("cat_cloud")),
      ("单价", Json::number(3800.0)),
      ("数量", Json::number(12.0)),
      ("折扣", Json::number(0.12)),
      ("期望交付日", Json::string("2027-01-05")),
      ("审批状态", Json::string("st_approved")),
    ]),
    make_row([
      ("采购项目", Json::string("人体工学办公椅批次补货")),
      ("供应商", Json::string("永艺家居旗舰")),
      ("品类", Json::string("cat_office")),
      ("单价", Json::number(1280.0)),
      ("数量", Json::number(10.0)),
      ("折扣", Json::number(0.08)),
      ("期望交付日", Json::string("2027-01-18")),
      ("审批状态", Json::string("st_ordering")),
    ]),
    make_row([
      ("采购项目", Json::string("年度等保二级安全测评服务")),
      ("供应商", Json::string("启明星辰")),
      ("品类", Json::string("cat_svc")),
      ("单价", Json::number(28000.0)),
      ("数量", Json::number(1.0)),
      ("折扣", Json::number(0.0)),
      ("期望交付日", Json::string("2027-02-01")),
      ("审批状态", Json::string("st_pending")),
    ]),
    make_row([
      ("采购项目", Json::string("4K 27寸外接显示器")),
      ("供应商", Json::string("戴尔商用渠道")),
      ("品类", Json::string("cat_hw")),
      ("单价", Json::number(2599.0)),
      ("数量", Json::number(6.0)),
      ("折扣", Json::number(0.06)),
      ("期望交付日", Json::string("2026-12-30")),
      ("审批状态", Json::string("st_done")),
    ]),
    make_row([
      ("采购项目", Json::string("会议室激光投影与拾音套件")),
      ("供应商", Json::string("MAXHUB 智联")),
      ("品类", Json::string("cat_hw")),
      ("单价", Json::number(8900.0)),
      ("数量", Json::number(2.0)),
      ("折扣", Json::number(0.1)),
      ("期望交付日", Json::string("2027-01-25")),
      ("审批状态", Json::string("st_approved")),
    ]),
  ]
  {
    meta: {
      id: "procurement",
      name: "采购与供应链台账",
      name_en: "Procurement & Supply Chain",
      description: "含单价、数量、折扣、含税总价、预算审批等级与交付倒计时实时公式",
      description_en: "Track purchase requests with tax-inclusive totals, approval thresholds, and delivery countdown formulas.",
      icon: "shopping-cart",
      field_count: fields.length(),
      formula_count: 3,
      sample_rows: rows.length(),
    },
    table_name: "采购申请明细",
    kanban_field_name: Some("审批状态"),
    fields,
    rows,
    views: [
      {
        id: "view_grid",
        name: "全部采购",
        view_type: "grid",
        kanban_field_name: None,
        filters: [],
      },
      {
        id: "view_pending",
        name: "待审批",
        view_type: "grid",
        kanban_field_name: None,
        filters: [
          {
            id: "flt_proc_pending",
            field_name: "审批状态",
            operator: "eq",
            value: "st_pending",
          },
        ],
      },
      {
        id: "view_kanban",
        name: "审批看板",
        view_type: "kanban",
        kanban_field_name: Some("审批状态"),
        filters: [],
      },
    ],
    format_rules: [
      {
        id: "rule_proc_budget",
        name: "高额预算预警",
        expression: "{含税总价} > 20000",
        target_field_name: None,
        style: "amber",
      },
      {
        id: "rule_proc_done",
        name: "已验收高亮",
        expression: "{审批状态} == \"已验收\"",
        target_field_name: None,
        style: "green",
      },
    ],
  }
}

///|
fn template_inventory() -> TemplateSpec {
  let fields : Array[TemplateFieldSpec] = [
    {
      name: "商品名称",
      field_type: "text",
      config: empty_config(),
      width: 200,
      is_primary: true,
    },
    {
      name: "SKU编码",
      field_type: "text",
      config: empty_config(),
      width: 130,
      is_primary: false,
    },
    {
      name: "仓库",
      field_type: "select",
      config: select_config([
        ("wh_east", "华东主仓", "blue"),
        ("wh_south", "华南分仓", "cyan"),
        ("wh_north", "华北分仓", "purple"),
      ]),
      width: 120,
      is_primary: false,
    },
    {
      name: "采购单价",
      field_type: "number",
      config: number_config("currency", 2, currency="¥"),
      width: 125,
      is_primary: false,
    },
    {
      name: "期初库存",
      field_type: "number",
      config: number_config("number", 0),
      width: 105,
      is_primary: false,
    },
    {
      name: "本月入库",
      field_type: "number",
      config: number_config("number", 0),
      width: 105,
      is_primary: false,
    },
    {
      name: "本月出库",
      field_type: "number",
      config: number_config("number", 0),
      width: 105,
      is_primary: false,
    },
    {
      name: "安全库存",
      field_type: "number",
      config: number_config("number", 0),
      width: 105,
      is_primary: false,
    },
    {
      name: "当前库存",
      field_type: "formula",
      config: formula_config(
        "{期初库存} + {本月入库} - {本月出库}",
        "number",
        precision=0,
      ),
      width: 110,
      is_primary: false,
    },
    {
      name: "库存货值",
      field_type: "formula",
      config: formula_config(
        "ROUND({当前库存} * {采购单价}, 2)",
        "currency",
        precision=2,
        currency="¥",
      ),
      width: 135,
      is_primary: false,
    },
    {
      name: "库存预警",
      field_type: "formula",
      config: formula_config(
        "IF({当前库存} <= 0, \"缺货停售\", IF({当前库存} < {安全库存}, \"低于安全库存\", \"库存健康\"))",
        "text",
        precision=0,
      ),
      width: 135,
      is_primary: false,
    },
  ]
  let rows : Array[Map[String, Json]] = [
    make_row([
      ("商品名称", Json::string("无线降噪耳机 Pro")),
      ("SKU编码", Json::string("SKU-AU-1001")),
      ("仓库", Json::string("wh_east")),
      ("采购单价", Json::number(420.0)),
      ("期初库存", Json::number(180.0)),
      ("本月入库", Json::number(120.0)),
      ("本月出库", Json::number(95.0)),
      ("安全库存", Json::number(80.0)),
    ]),
    make_row([
      ("商品名称", Json::string("氮化镓 100W 多口快充头")),
      ("SKU编码", Json::string("SKU-PW-2040")),
      ("仓库", Json::string("wh_south")),
      ("采购单价", Json::number(89.5)),
      ("期初库存", Json::number(90.0)),
      ("本月入库", Json::number(40.0)),
      ("本月出库", Json::number(102.0)),
      ("安全库存", Json::number(50.0)),
    ]),
    make_row([
      ("商品名称", Json::string("便携式蓝牙标签打印机")),
      ("SKU编码", Json::string("SKU-PR-3012")),
      ("仓库", Json::string("wh_east")),
      ("采购单价", Json::number(168.0)),
      ("期初库存", Json::number(45.0)),
      ("本月入库", Json::number(0.0)),
      ("本月出库", Json::number(45.0)),
      ("安全库存", Json::number(20.0)),
    ]),
    make_row([
      ("商品名称", Json::string("Type-C 雷电4 编织数据线")),
      ("SKU编码", Json::string("SKU-CB-1108")),
      ("仓库", Json::string("wh_north")),
      ("采购单价", Json::number(38.0)),
      ("期初库存", Json::number(320.0)),
      ("本月入库", Json::number(200.0)),
      ("本月出库", Json::number(180.0)),
      ("安全库存", Json::number(100.0)),
    ]),
    make_row([
      ("商品名称", Json::string("铝合金折叠笔记本支架")),
      ("SKU编码", Json::string("SKU-ST-4005")),
      ("仓库", Json::string("wh_south")),
      ("采购单价", Json::number(65.0)),
      ("期初库存", Json::number(75.0)),
      ("本月入库", Json::number(30.0)),
      ("本月出库", Json::number(82.0)),
      ("安全库存", Json::number(40.0)),
    ]),
    make_row([
      ("商品名称", Json::string("4K 高清网络会议摄像头")),
      ("SKU编码", Json::string("SKU-CM-5019")),
      ("仓库", Json::string("wh_east")),
      ("采购单价", Json::number(295.0)),
      ("期初库存", Json::number(60.0)),
      ("本月入库", Json::number(50.0)),
      ("本月出库", Json::number(35.0)),
      ("安全库存", Json::number(30.0)),
    ]),
  ]
  {
    meta: {
      id: "inventory",
      name: "轻量进销存管理",
      name_en: "Lightweight Inventory",
      description: "自动核算当前库存、库存货值与缺货/安全库存分级预警",
      description_en: "Monitor stock movements with live on-hand inventory, valuation, and reorder alerts.",
      icon: "boxes",
      field_count: fields.length(),
      formula_count: 3,
      sample_rows: rows.length(),
    },
    table_name: "库存明细",
    kanban_field_name: Some("仓库"),
    fields,
    rows,
    views: [
      {
        id: "view_grid",
        name: "全部库存",
        view_type: "grid",
        kanban_field_name: None,
        filters: [],
      },
      {
        id: "view_alert",
        name: "库存预警",
        view_type: "grid",
        kanban_field_name: None,
        filters: [
          {
            id: "flt_inv_alert",
            field_name: "库存预警",
            operator: "neq",
            value: "库存健康",
          },
        ],
      },
      {
        id: "view_kanban",
        name: "分仓看板",
        view_type: "kanban",
        kanban_field_name: Some("仓库"),
        filters: [],
      },
    ],
    format_rules: [
      {
        id: "rule_inv_low",
        name: "低于安全库存预警",
        expression: "{当前库存} < {安全库存}",
        target_field_name: None,
        style: "red",
      },
      {
        id: "rule_inv_healthy",
        name: "库存健康",
        expression: "{当前库存} >= {安全库存} * 2",
        target_field_name: None,
        style: "green",
      },
    ],
  }
}

///|
fn template_content_calendar() -> TemplateSpec {
  let fields : Array[TemplateFieldSpec] = [
    {
      name: "选题标题",
      field_type: "text",
      config: empty_config(),
      width: 230,
      is_primary: true,
    },
    {
      name: "发布渠道",
      field_type: "select",
      config: select_config([
        ("ch_wx", "公众号", "green"),
        ("ch_xhs", "小红书", "red"),
        ("ch_vid", "视频号", "amber"),
        ("ch_blog", "官网博客", "blue"),
      ]),
      width: 120,
      is_primary: false,
    },
    {
      name: "内容状态",
      field_type: "select",
      config: select_config([
        ("cs_idea", "选题中", "gray"),
        ("cs_draft", "撰稿中", "blue"),
        ("cs_review", "审核中", "amber"),
        ("cs_pub", "已发布", "green"),
      ]),
      width: 120,
      is_primary: false,
    },
    {
      name: "计划发布日",
      field_type: "date",
      config: date_config(),
      width: 135,
      is_primary: false,
    },
    {
      name: "目标阅读",
      field_type: "number",
      config: number_config("number", 0),
      width: 110,
      is_primary: false,
    },
    {
      name: "实际阅读",
      field_type: "number",
      config: number_config("number", 0),
      width: 110,
      is_primary: false,
    },
    {
      name: "达成率",
      field_type: "formula",
      config: formula_config(
        "IF({目标阅读} > 0, ROUND({实际阅读} / {目标阅读}, 4), 0)",
        "percent",
        precision=1,
      ),
      width: 115,
      is_primary: false,
    },
    {
      name: "排期状态",
      field_type: "formula",
      config: formula_config(
        "IF({内容状态} == \"已发布\", \"已完成\", IF(DATEDIF(TODAY(), {计划发布日}, \"D\") < 0, \"已延期\", CONCAT(\"剩 \", DATEDIF(TODAY(), {计划发布日}, \"D\"), \" 天\")))",
        "text",
        precision=0,
      ),
      width: 130,
      is_primary: false,
    },
    {
      name: "是否精选",
      field_type: "checkbox",
      config: empty_config(),
      width: 95,
      is_primary: false,
    },
  ]
  let rows : Array[Map[String, Json]] = [
    make_row([
      ("选题标题", Json::string("多维表格实时公式实战：3 分钟搭建采购台账")),
      ("发布渠道", Json::string("ch_wx")),
      ("内容状态", Json::string("cs_pub")),
      ("计划发布日", Json::string("2026-12-20")),
      ("目标阅读", Json::number(5000.0)),
      ("实际阅读", Json::number(6420.0)),
      ("是否精选", Json::boolean(true)),
    ]),
    make_row([
      ("选题标题", Json::string("中小团队进销存避坑指南（附免费模板）")),
      ("发布渠道", Json::string("ch_xhs")),
      ("内容状态", Json::string("cs_review")),
      ("计划发布日", Json::string("2026-12-28")),
      ("目标阅读", Json::number(8000.0)),
      ("实际阅读", Json::number(0.0)),
      ("是否精选", Json::boolean(false)),
    ]),
    make_row([
      ("选题标题", Json::string("60 秒看懂：MoonBit 原生后端为什么这么快")),
      ("发布渠道", Json::string("ch_vid")),
      ("内容状态", Json::string("cs_draft")),
      ("计划发布日", Json::string("2027-01-03")),
      ("目标阅读", Json::number(12000.0)),
      ("实际阅读", Json::number(0.0)),
      ("是否精选", Json::boolean(true)),
    ]),
    make_row([
      ("选题标题", Json::string("协作应用生态 2027 路线图解读")),
      ("发布渠道", Json::string("ch_blog")),
      ("内容状态", Json::string("cs_idea")),
      ("计划发布日", Json::string("2027-01-10")),
      ("目标阅读", Json::number(3000.0)),
      ("实际阅读", Json::number(0.0)),
      ("是否精选", Json::boolean(false)),
    ]),
    make_row([
      ("选题标题", Json::string("从 Excel 到在线协同表格：团队效率提升 5 倍")),
      ("发布渠道", Json::string("ch_wx")),
      ("内容状态", Json::string("cs_pub")),
      ("计划发布日", Json::string("2026-12-15")),
      ("目标阅读", Json::number(4000.0)),
      ("实际阅读", Json::number(3850.0)),
      ("是否精选", Json::boolean(false)),
    ]),
  ]
  {
    meta: {
      id: "content_calendar",
      name: "新媒体内容排期",
      name_en: "Content Editorial Calendar",
      description: "管理多渠道选题、排期倒计时与阅读达成率公式",
      description_en: "Plan multi-channel content with live deadline tracking and read-target completion rates.",
      icon: "calendar",
      field_count: fields.length(),
      formula_count: 2,
      sample_rows: rows.length(),
    },
    table_name: "内容发布排期",
    kanban_field_name: Some("内容状态"),
    fields,
    rows,
    views: [
      {
        id: "view_grid",
        name: "全部选题",
        view_type: "grid",
        kanban_field_name: None,
        filters: [],
      },
      {
        id: "view_featured",
        name: "精选选题",
        view_type: "grid",
        kanban_field_name: None,
        filters: [
          {
            id: "flt_cc_featured",
            field_name: "是否精选",
            operator: "eq",
            value: "true",
          },
        ],
      },
      {
        id: "view_kanban",
        name: "状态看板",
        view_type: "kanban",
        kanban_field_name: Some("内容状态"),
        filters: [],
      },
    ],
    format_rules: [
      {
        id: "rule_cc_delay",
        name: "排期延期预警",
        expression: "{排期状态} == \"已延期\"",
        target_field_name: None,
        style: "red",
      },
      {
        id: "rule_cc_hit",
        name: "阅读超额达成",
        expression: "{达成率} >= 1",
        target_field_name: None,
        style: "green",
      },
    ],
  }
}

///|
fn template_feature_tracker() -> TemplateSpec {
  let fields : Array[TemplateFieldSpec] = [
    {
      name: "需求名称",
      field_type: "text",
      config: empty_config(),
      width: 230,
      is_primary: true,
    },
    {
      name: "模块",
      field_type: "select",
      config: select_config([
        ("mod_core", "核心引擎", "purple"),
        ("mod_ui", "工作台UI", "blue"),
        ("mod_api", "开放API", "cyan"),
        ("mod_sec", "权限安全", "amber"),
      ]),
      width: 120,
      is_primary: false,
    },
    {
      name: "优先级",
      field_type: "select",
      config: select_config([
        ("p0", "P0 紧急", "red"),
        ("p1", "P1 高", "amber"),
        ("p2", "P2 中", "blue"),
        ("p3", "P3 低", "gray"),
      ]),
      width: 110,
      is_primary: false,
    },
    {
      name: "迭代状态",
      field_type: "select",
      config: select_config([
        ("fs_todo", "待评审", "gray"),
        ("fs_dev", "开发中", "blue"),
        ("fs_qa", "测试中", "purple"),
        ("fs_done", "已上线", "green"),
      ]),
      width: 115,
      is_primary: false,
    },
    {
      name: "预估人天",
      field_type: "number",
      config: number_config("number", 1),
      width: 105,
      is_primary: false,
    },
    {
      name: "实际人天",
      field_type: "number",
      config: number_config("number", 1),
      width: 105,
      is_primary: false,
    },
    {
      name: "工时偏差",
      field_type: "formula",
      config: formula_config(
        "ROUND({实际人天} - {预估人天}, 1)",
        "number",
        precision=1,
      ),
      width: 110,
      is_primary: false,
    },
    {
      name: "健康度",
      field_type: "formula",
      config: formula_config(
        "IF({实际人天} == 0, \"未开始\", IF({工时偏差} > 2, \"严重超期\", IF({工时偏差} > 0, \"轻微超支\", \"按期可控\")))",
        "text",
        precision=0,
      ),
      width: 125,
      is_primary: false,
    },
    {
      name: "关联任务",
      field_type: "task",
      config: empty_config(),
      width: 160,
      is_primary: false,
    },
    {
      name: "需回归验证",
      field_type: "checkbox",
      config: empty_config(),
      width: 105,
      is_primary: false,
    },
  ]
  let rows : Array[Map[String, Json]] = [
    make_row([
      ("需求名称", Json::string("公式字段循环引用检测与错误定位")),
      ("模块", Json::string("mod_core")),
      ("优先级", Json::string("p0")),
      ("迭代状态", Json::string("fs_done")),
      ("预估人天", Json::number(3.0)),
      ("实际人天", Json::number(2.5)),
      ("需回归验证", Json::boolean(true)),
    ]),
    make_row([
      ("需求名称", Json::string("看板视图按单选列分组与拖拽流转")),
      ("模块", Json::string("mod_ui")),
      ("优先级", Json::string("p1")),
      ("迭代状态", Json::string("fs_qa")),
      ("预估人天", Json::number(4.0)),
      ("实际人天", Json::number(4.5)),
      ("需回归验证", Json::boolean(true)),
    ]),
    make_row([
      ("需求名称", Json::string("Excel 真 .xlsx 双向导入导出与宿主下载")),
      ("模块", Json::string("mod_api")),
      ("优先级", Json::string("p0")),
      ("迭代状态", Json::string("fs_dev")),
      ("预估人天", Json::number(2.5)),
      ("实际人天", Json::number(5.0)),
      ("需回归验证", Json::boolean(true)),
    ]),
    make_row([
      ("需求名称", Json::string("SSE 多端协作实时增量同步")),
      ("模块", Json::string("mod_core")),
      ("优先级", Json::string("p1")),
      ("迭代状态", Json::string("fs_dev")),
      ("预估人天", Json::number(3.0)),
      ("实际人天", Json::number(2.0)),
      ("需回归验证", Json::boolean(false)),
    ]),
    make_row([
      ("需求名称", Json::string("字段级只读权限与操作审计日志")),
      ("模块", Json::string("mod_sec")),
      ("优先级", Json::string("p2")),
      ("迭代状态", Json::string("fs_todo")),
      ("预估人天", Json::number(5.0)),
      ("实际人天", Json::number(0.0)),
      ("需回归验证", Json::boolean(false)),
    ]),
  ]
  {
    meta: {
      id: "feature_tracker",
      name: "研发需求与迭代追踪",
      name_en: "Product Feature Tracker",
      description: "追踪需求优先级、迭代状态、人天偏差与健康度评估公式",
      description_en: "Track product requirements with effort variance and schedule health formulas.",
      icon: "kanban",
      field_count: fields.length(),
      formula_count: 2,
      sample_rows: rows.length(),
    },
    table_name: "需求池与排期",
    kanban_field_name: Some("迭代状态"),
    fields,
    rows,
    views: [
      {
        id: "view_grid",
        name: "全部需求",
        view_type: "grid",
        kanban_field_name: None,
        filters: [],
      },
      {
        id: "view_p0",
        name: "P0 紧急需求",
        view_type: "grid",
        kanban_field_name: None,
        filters: [
          {
            id: "flt_ft_p0",
            field_name: "优先级",
            operator: "eq",
            value: "p0",
          },
        ],
      },
      {
        id: "view_kanban",
        name: "迭代看板",
        view_type: "kanban",
        kanban_field_name: Some("迭代状态"),
        filters: [],
      },
    ],
    format_rules: [
      {
        id: "rule_ft_over",
        name: "工时严重超期",
        expression: "{工时偏差} > 2",
        target_field_name: None,
        style: "red",
      },
      {
        id: "rule_ft_p0",
        name: "P0 紧急高亮",
        expression: "{优先级} == \"P0 紧急\"",
        target_field_name: None,
        style: "amber",
      },
    ],
  }
}

///|
fn template_event_budget() -> TemplateSpec {
  let fields : Array[TemplateFieldSpec] = [
    {
      name: "费用科目",
      field_type: "text",
      config: empty_config(),
      width: 210,
      is_primary: true,
    },
    {
      name: "费用类别",
      field_type: "select",
      config: select_config([
        ("ec_venue", "场地搭建", "blue"),
        ("ec_ads", "宣发投放", "purple"),
        ("ec_travel", "嘉宾差旅", "cyan"),
        ("ec_swag", "物料周边", "amber"),
      ]),
      width: 120,
      is_primary: false,
    },
    {
      name: "预算金额",
      field_type: "number",
      config: number_config("currency", 2, currency="¥"),
      width: 135,
      is_primary: false,
    },
    {
      name: "实际支出",
      field_type: "number",
      config: number_config("currency", 2, currency="¥"),
      width: 135,
      is_primary: false,
    },
    {
      name: "剩余预算",
      field_type: "formula",
      config: formula_config(
        "ROUND({预算金额} - {实际支出}, 2)",
        "currency",
        precision=2,
        currency="¥",
      ),
      width: 135,
      is_primary: false,
    },
    {
      name: "执行率",
      field_type: "formula",
      config: formula_config(
        "IF({预算金额} > 0, ROUND({实际支出} / {预算金额}, 4), 0)",
        "percent",
        precision=1,
      ),
      width: 110,
      is_primary: false,
    },
    {
      name: "超支预警",
      field_type: "formula",
      config: formula_config(
        "IF({实际支出} > {预算金额}, \"已超支\", IF({执行率} >= 0.85, \"接近上限\", \"预算充裕\"))",
        "text",
        precision=0,
      ),
      width: 125,
      is_primary: false,
    },
    {
      name: "付款状态",
      field_type: "select",
      config: select_config([
        ("pay_none", "未付款", "gray"),
        ("pay_wait", "审批中", "amber"),
        ("pay_dep", "已付定金", "blue"),
        ("pay_done", "已结清", "green"),
      ]),
      width: 115,
      is_primary: false,
    },
    {
      name: "已开票",
      field_type: "checkbox",
      config: empty_config(),
      width: 90,
      is_primary: false,
    },
  ]
  let rows : Array[Map[String, Json]] = [
    make_row([
      ("费用科目", Json::string("主会场租赁与 LED 舞美搭建")),
      ("费用类别", Json::string("ec_venue")),
      ("预算金额", Json::number(80000.0)),
      ("实际支出", Json::number(76000.0)),
      ("付款状态", Json::string("pay_dep")),
      ("已开票", Json::boolean(true)),
    ]),
    make_row([
      ("费用科目", Json::string("技术媒体联合宣发与信息流投放")),
      ("费用类别", Json::string("ec_ads")),
      ("预算金额", Json::number(35000.0)),
      ("实际支出", Json::number(39200.0)),
      ("付款状态", Json::string("pay_done")),
      ("已开票", Json::boolean(true)),
    ]),
    make_row([
      ("费用科目", Json::string("特邀讲师机酒与礼遇接待")),
      ("费用类别", Json::string("ec_travel")),
      ("预算金额", Json::number(24000.0)),
      ("实际支出", Json::number(14800.0)),
      ("付款状态", Json::string("pay_wait")),
      ("已开票", Json::boolean(false)),
    ]),
    make_row([
      ("费用科目", Json::string("定制帆布包、胸牌与参会手册印刷")),
      ("费用类别", Json::string("ec_swag")),
      ("预算金额", Json::number(15000.0)),
      ("实际支出", Json::number(13200.0)),
      ("付款状态", Json::string("pay_done")),
      ("已开票", Json::boolean(true)),
    ]),
    make_row([
      ("费用科目", Json::string("现场双机位直播推流与摄影修图")),
      ("费用类别", Json::string("ec_venue")),
      ("预算金额", Json::number(12000.0)),
      ("实际支出", Json::number(6000.0)),
      ("付款状态", Json::string("pay_dep")),
      ("已开票", Json::boolean(false)),
    ]),
  ]
  {
    meta: {
      id: "event_budget",
      name: "市场活动预算核算",
      name_en: "Event Budget & ROI",
      description: "自动核算剩余预算、执行率与超支分级预警公式",
      description_en: "Control event spending with remaining budget, utilization rate, and overrun alerts.",
      icon: "wallet",
      field_count: fields.length(),
      formula_count: 3,
      sample_rows: rows.length(),
    },
    table_name: "活动预算明细",
    kanban_field_name: Some("付款状态"),
    fields,
    rows,
    views: [
      {
        id: "view_grid",
        name: "全部预算",
        view_type: "grid",
        kanban_field_name: None,
        filters: [],
      },
      {
        id: "view_unpaid",
        name: "待结清款项",
        view_type: "grid",
        kanban_field_name: None,
        filters: [
          {
            id: "flt_eb_unpaid",
            field_name: "付款状态",
            operator: "neq",
            value: "pay_done",
          },
        ],
      },
      {
        id: "view_kanban",
        name: "付款看板",
        view_type: "kanban",
        kanban_field_name: Some("付款状态"),
        filters: [],
      },
    ],
    format_rules: [
      {
        id: "rule_eb_over",
        name: "预算超支预警",
        expression: "{实际支出} > {预算金额}",
        target_field_name: None,
        style: "red",
      },
      {
        id: "rule_eb_near",
        name: "接近预算上限",
        expression: "{执行率} >= 0.85",
        target_field_name: None,
        style: "amber",
      },
    ],
  }
}

///|
fn all_template_specs() -> Array[TemplateSpec] {
  [
    template_procurement(),
    template_inventory(),
    template_content_calendar(),
    template_feature_tracker(),
    template_event_budget(),
  ]
}

///|
fn find_template_spec(id : String) -> TemplateSpec? {
  for spec in all_template_specs() {
    if spec.meta.id == id {
      return Some(spec)
    }
  }
  None
}

///|
pub fn list_templates() -> Array[TemplateMeta] {
  all_template_specs().map(s => s.meta)
}

///|
fn build_default_views(kanban_field_id : String?) -> Json {
  let grid_view : Map[String, Json] = Map([])
  grid_view["id"] = Json::string("view_grid")
  grid_view["name"] = Json::string("表格视图")
  grid_view["type"] = Json::string("grid")
  grid_view["hidden_field_ids"] = Json::array([])
  let views : Array[Json] = [Json::object(grid_view)]
  if kanban_field_id is Some(fid) {
    let kb_view : Map[String, Json] = Map([])
    kb_view["id"] = Json::string("view_kanban")
    kb_view["name"] = Json::string("看板视图")
    kb_view["type"] = Json::string("kanban")
    kb_view["kanban_field_id"] = Json::string(fid)
    kb_view["hidden_field_ids"] = Json::array([])
    views.push(Json::object(kb_view))
  }
  Json::array(views)
}

///|
fn build_template_views(
  specs : Array[TemplateViewSpec],
  name_to_id : Map[String, String],
  fallback_kanban_fid : String?,
) -> Json {
  if specs.is_empty() {
    return build_default_views(fallback_kanban_fid)
  }
  let views : Array[Json] = []
  for vspec in specs {
    let vobj : Map[String, Json] = Map([])
    vobj["id"] = Json::string(vspec.id)
    vobj["name"] = Json::string(vspec.name)
    vobj["type"] = Json::string(vspec.view_type)
    vobj["hidden_field_ids"] = Json::array([])
    if vspec.kanban_field_name is Some(kname) {
      if name_to_id.get(kname) is Some(fid) {
        vobj["kanban_field_id"] = Json::string(fid)
      }
    }
    if !vspec.filters.is_empty() {
      let farr : Array[Json] = []
      for fspec in vspec.filters {
        if name_to_id.get(fspec.field_name) is Some(fid) {
          let fobj : Map[String, Json] = Map([])
          fobj["id"] = Json::string(fspec.id)
          fobj["field_id"] = Json::string(fid)
          fobj["operator"] = Json::string(fspec.operator)
          fobj["value"] = Json::string(fspec.value)
          farr.push(Json::object(fobj))
        }
      }
      if !farr.is_empty() {
        vobj["filters"] = Json::array(farr)
      }
    }
    views.push(Json::object(vobj))
  }
  Json::array(views)
}

///|
fn build_template_format_rules(
  specs : Array[TemplateRuleSpec],
  name_to_id : Map[String, String],
) -> Json {
  let rules : Array[Json] = []
  for rspec in specs {
    let robj : Map[String, Json] = Map([])
    robj["id"] = Json::string(rspec.id)
    robj["name"] = Json::string(rspec.name)
    robj["expression"] = Json::string(rspec.expression)
    match rspec.target_field_name {
      Some(fname) =>
        match name_to_id.get(fname) {
          Some(fid) => robj["target_field_id"] = Json::string(fid)
          None => robj["target_field_id"] = Json::null()
        }
      None => robj["target_field_id"] = Json::null()
    }
    robj["style"] = Json::string(rspec.style)
    robj["enabled"] = Json::boolean(true)
    rules.push(Json::object(robj))
  }
  Json::array(rules)
}

///|
/// Create a table inside `workbook_id` populated from a built-in template.
pub fn create_table_from_template(
  store : Store,
  workbook_id : String,
  template_id : String,
  custom_name? : String,
  user_id~ : Int32 = 0,
) -> (TableInfo, Array[FieldDef], Array[RecordItem]) raise ApiFail {
  let spec = match find_template_spec(template_id) {
    Some(s) => s
    None => raise BadRequest("UNKNOWN_TEMPLATE", "Unknown template_id: \{template_id}")
  }
  let table_name = match custom_name {
    Some(n) if n.trim().to_owned() != "" => n.trim().to_owned()
    _ => spec.table_name
  }
  let table = store.insert_table(workbook_id, table_name)
  let name_to_id : Map[String, String] = Map([])
  let created_fields : Array[FieldDef] = []
  let mut kanban_fid : String? = None
  for fspec in spec.fields {
    let field = store.insert_field(
      table.id,
      fspec.name,
      fspec.field_type,
      fspec.config,
      width=fspec.width,
      is_primary=fspec.is_primary,
      skip_validation=true,
    )
    name_to_id[field.name] = field.id
    if spec.kanban_field_name is Some(kname) && field.name == kname {
      kanban_fid = Some(field.id)
    }
    created_fields.push(field)
  }
  let views = build_template_views(spec.views, name_to_id, kanban_fid)
  let format_rules = build_template_format_rules(spec.format_rules, name_to_id)
  let updated_table = store.update_table(table.id, views~, format_rules~)
  let created_records : Array[RecordItem] = []
  for row_by_name in spec.rows {
    let cells : Map[String, Json] = Map([])
    for fname, val in row_by_name {
      if name_to_id.get(fname) is Some(fid) {
        cells[fid] = val
      }
    }
    let rec = store.insert_record(updated_table.id, cells, user_id)
    created_records.push(rec)
  }
  (updated_table, created_fields, created_records)
}

///|
/// Create a blank default table with starter fields (名称, 状态, 数值, 备注).
pub fn create_blank_table(
  store : Store,
  workbook_id : String,
  name : String,
) -> (TableInfo, Array[FieldDef], Array[RecordItem]) raise ApiFail {
  let table = store.insert_table(workbook_id, name)
  let f1 = store.insert_field(
    table.id,
    "名称",
    "text",
    empty_config(),
    width=220,
    is_primary=true,
  )
  let f2 = store.insert_field(
    table.id,
    "状态",
    "select",
    select_config([
      ("opt_todo", "待处理", "gray"),
      ("opt_doing", "进行中", "blue"),
      ("opt_done", "已完成", "green"),
    ]),
    width=120,
  )
  let f3 = store.insert_field(
    table.id,
    "数值",
    "number",
    number_config("number", 2),
    width=120,
  )
  let f4 = store.insert_field(
    table.id,
    "备注",
    "text",
    empty_config(),
    width=200,
  )
  let views = build_default_views(Some(f2.id))
  let updated_table = store.update_table(table.id, views~)
  (updated_table, [f1, f2, f3, f4], [])
}

///|
/// Create a workbook (optionally instantiated from `template_id`, or with one default table).
pub fn create_workbook_with_template(
  store : Store,
  name : String,
  description : String,
  icon : String,
  template_id? : String,
  user_id~ : Int32 = 0,
) -> WorkbookInfo raise ApiFail {
  match template_id {
    Some(tid) if tid.trim().to_owned() != "" => {
      let clean_tid = tid.trim().to_owned()
      let spec = match find_template_spec(clean_tid) {
        Some(s) => s
        None => raise BadRequest("UNKNOWN_TEMPLATE", "Unknown template_id: \{clean_tid}")
      }
      let wb_name = if name.trim().to_owned() != "" {
        name.trim().to_owned()
      } else {
        spec.meta.name
      }
      let wb_desc = if description.trim().to_owned() != "" {
        description.trim().to_owned()
      } else {
        spec.meta.description
      }
      let wb_icon = if icon.trim().to_owned() != "" {
        icon.trim().to_owned()
      } else {
        spec.meta.icon
      }
      let wb = store.insert_workbook(wb_name, wb_icon, wb_desc, user_id)
      let _ = create_table_from_template(store, wb.id, clean_tid, user_id~)
      store.get_workbook(wb.id).unwrap_or(wb)
    }
    _ => {
      let wb_name = if name.trim().to_owned() != "" {
        name.trim().to_owned()
      } else {
        "未命名工作簿"
      }
      let wb_icon = if icon.trim().to_owned() != "" {
        icon.trim().to_owned()
      } else {
        "table"
      }
      let wb = store.insert_workbook(wb_name, wb_icon, description, user_id)
      let _ = create_blank_table(store, wb.id, "数据表 1")
      store.get_workbook(wb.id).unwrap_or(wb)
    }
  }
}

///|
/// Seed 2 rich sample workbooks (`procurement` + `inventory`) on first startup
/// when the database has no workbooks and `skip_seed` is false.
pub fn seed_initial_workbooks(
  store : Store,
  skip_seed : Bool,
) -> Unit raise ApiFail {
  if skip_seed {
    return
  }
  if store.count_workbooks() > 0 {
    return
  }
  let _ = create_workbook_with_template(
    store,
    "采购与供应链台账",
    "含单价、数量、折扣、含税总价、预算审批等级与交付倒计时实时公式",
    "shopping-cart",
    template_id="procurement",
    user_id=0,
  )
  let _ = create_workbook_with_template(
    store,
    "轻量进销存管理",
    "自动核算当前库存、库存货值与缺货/安全库存分级预警",
    "boxes",
    template_id="inventory",
    user_id=0,
  )
}
