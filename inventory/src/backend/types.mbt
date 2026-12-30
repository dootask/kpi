///|
/// Core types, DTOs, and JSON serialization for DooTask Inventory & Warehouse.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "进销存预警助手"

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  default_alert_dialog_id : Int32
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(m)
}

///|
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String
  avatar : String
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub(all) struct AppSettings {
  alert_dialog_id : Int32
  alert_dialog_name : String
}

///|
pub fn AppSettings::to_json(self : AppSettings) -> Json {
  let m : Map[String, Json] = Map([])
  m["alertDialogId"] = Json::number(self.alert_dialog_id.to_double())
  m["alertDialogName"] = Json::string(self.alert_dialog_name)
  Json::object(m)
}

///|
pub(all) struct Warehouse {
  id : String
  code : String
  name : String
  location : String
  manager_id : Int32
  manager_name : String
  remark : String
  is_active : Bool
  sku_count : Int32
  total_qty : Double
  total_value : Double
  created_at : Int64
  updated_at : Int64
}

///|
pub fn Warehouse::to_json(self : Warehouse) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["location"] = Json::string(self.location)
  m["managerId"] = Json::number(self.manager_id.to_double())
  m["managerName"] = Json::string(self.manager_name)
  m["remark"] = Json::string(self.remark)
  m["isActive"] = Json::boolean(self.is_active)
  m["skuCount"] = Json::number(self.sku_count.to_double())
  m["totalQty"] = Json::number(self.total_qty)
  m["totalValue"] = Json::number(self.total_value)
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub(all) struct SaveWarehouseInput {
  code : String
  name : String
  location : String
  manager_id : Int32
  manager_name : String
  remark : String
}

///|
pub(all) struct Partner {
  id : String
  partner_type : String
  code : String
  name : String
  contact_name : String
  phone : String
  email : String
  payment_terms : String
  address : String
  remark : String
  total_trade_amount : Double
  order_count : Int32
  created_at : Int64
  updated_at : Int64
}

///|
pub fn Partner::to_json(self : Partner) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["partnerType"] = Json::string(self.partner_type)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["contactName"] = Json::string(self.contact_name)
  m["phone"] = Json::string(self.phone)
  m["email"] = Json::string(self.email)
  m["paymentTerms"] = Json::string(self.payment_terms)
  m["address"] = Json::string(self.address)
  m["remark"] = Json::string(self.remark)
  m["totalTradeAmount"] = Json::number(self.total_trade_amount)
  m["orderCount"] = Json::number(self.order_count.to_double())
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub(all) struct SavePartnerInput {
  partner_type : String
  code : String
  name : String
  contact_name : String
  phone : String
  email : String
  payment_terms : String
  address : String
  remark : String
}

///|
pub(all) struct WarehouseStockItem {
  warehouse_id : String
  warehouse_code : String
  warehouse_name : String
  quantity : Double
  stock_value : Double
}

///|
pub fn WarehouseStockItem::to_json(self : WarehouseStockItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["warehouseId"] = Json::string(self.warehouse_id)
  m["warehouseCode"] = Json::string(self.warehouse_code)
  m["warehouseName"] = Json::string(self.warehouse_name)
  m["quantity"] = Json::number(self.quantity)
  m["stockValue"] = Json::number(self.stock_value)
  Json::object(m)
}

///|
pub(all) struct Sku {
  id : String
  sku_code : String
  name : String
  spec : String
  category : String
  unit : String
  min_stock : Double
  max_stock : Double
  ref_purchase_price : Double
  ref_sale_price : Double
  avg_cost : Double
  barcode : String
  remark : String
  is_active : Bool
  total_stock : Double
  stock_value : Double
  is_low_stock : Bool
  is_over_stock : Bool
  warehouse_stocks : Array[WarehouseStockItem]
  created_at : Int64
  updated_at : Int64
}

///|
pub fn Sku::to_json(self : Sku) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["skuCode"] = Json::string(self.sku_code)
  m["name"] = Json::string(self.name)
  m["spec"] = Json::string(self.spec)
  m["category"] = Json::string(self.category)
  m["unit"] = Json::string(self.unit)
  m["minStock"] = Json::number(self.min_stock)
  m["maxStock"] = Json::number(self.max_stock)
  m["refPurchasePrice"] = Json::number(self.ref_purchase_price)
  m["refSalePrice"] = Json::number(self.ref_sale_price)
  m["avgCost"] = Json::number(self.avg_cost)
  m["barcode"] = Json::string(self.barcode)
  m["remark"] = Json::string(self.remark)
  m["isActive"] = Json::boolean(self.is_active)
  m["totalStock"] = Json::number(self.total_stock)
  m["stockValue"] = Json::number(self.stock_value)
  m["isLowStock"] = Json::boolean(self.is_low_stock)
  m["isOverStock"] = Json::boolean(self.is_over_stock)
  m["warehouseStocks"] = Json::array(
    self.warehouse_stocks.map(ws => ws.to_json()),
  )
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub(all) struct SaveSkuInput {
  sku_code : String
  name : String
  spec : String
  category : String
  unit : String
  min_stock : Double
  max_stock : Double
  ref_purchase_price : Double
  ref_sale_price : Double
  barcode : String
  remark : String
}

///|
pub(all) struct StockOrderItem {
  id : String
  order_id : String
  sku_id : String
  sku_code : String
  sku_name : String
  unit : String
  quantity : Double
  system_qty : Double
  actual_qty : Double
  diff_qty : Double
  unit_price : Double
  cost_price : Double
  line_amount : Double
  line_cost : Double
  line_profit : Double
  remark : String
}

///|
pub fn StockOrderItem::to_json(self : StockOrderItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["orderId"] = Json::string(self.order_id)
  m["skuId"] = Json::string(self.sku_id)
  m["skuCode"] = Json::string(self.sku_code)
  m["skuName"] = Json::string(self.sku_name)
  m["unit"] = Json::string(self.unit)
  m["quantity"] = Json::number(self.quantity)
  m["systemQty"] = Json::number(self.system_qty)
  m["actualQty"] = Json::number(self.actual_qty)
  m["diffQty"] = Json::number(self.diff_qty)
  m["unitPrice"] = Json::number(self.unit_price)
  m["costPrice"] = Json::number(self.cost_price)
  m["lineAmount"] = Json::number(self.line_amount)
  m["lineCost"] = Json::number(self.line_cost)
  m["lineProfit"] = Json::number(self.line_profit)
  m["remark"] = Json::string(self.remark)
  Json::object(m)
}

///|
pub(all) struct StockOrder {
  id : String
  order_no : String
  order_type : String
  warehouse_id : String
  warehouse_name : String
  target_warehouse_id : String
  target_warehouse_name : String
  partner_id : String
  partner_name : String
  recipient_id : Int32
  recipient_name : String
  operator_id : Int32
  operator_name : String
  biz_date : String
  total_qty : Double
  total_amount : Double
  total_cost : Double
  total_profit : Double
  profit_margin : Double
  item_count : Int32
  remark : String
  items : Array[StockOrderItem]
  created_at : Int64
}

///|
pub fn StockOrder::to_json(self : StockOrder) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["orderNo"] = Json::string(self.order_no)
  m["orderType"] = Json::string(self.order_type)
  m["warehouseId"] = Json::string(self.warehouse_id)
  m["warehouseName"] = Json::string(self.warehouse_name)
  m["targetWarehouseId"] = Json::string(self.target_warehouse_id)
  m["targetWarehouseName"] = Json::string(self.target_warehouse_name)
  m["partnerId"] = Json::string(self.partner_id)
  m["partnerName"] = Json::string(self.partner_name)
  m["recipientId"] = Json::number(self.recipient_id.to_double())
  m["recipientName"] = Json::string(self.recipient_name)
  m["operatorId"] = Json::number(self.operator_id.to_double())
  m["operatorName"] = Json::string(self.operator_name)
  m["bizDate"] = Json::string(self.biz_date)
  m["totalQty"] = Json::number(self.total_qty)
  m["totalAmount"] = Json::number(self.total_amount)
  m["totalCost"] = Json::number(self.total_cost)
  m["totalProfit"] = Json::number(self.total_profit)
  m["profitMargin"] = Json::number(self.profit_margin)
  m["itemCount"] = Json::number(self.item_count.to_double())
  m["remark"] = Json::string(self.remark)
  m["items"] = Json::array(self.items.map(it => it.to_json()))
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub(all) struct CreateOrderItemInput {
  sku_id : String
  quantity : Double
  actual_qty : Double
  unit_price : Double
  remark : String
}

///|
pub(all) struct CreateOrderInput {
  order_type : String
  warehouse_id : String
  target_warehouse_id : String
  partner_id : String
  recipient_id : Int32
  recipient_name : String
  biz_date : String
  remark : String
  items : Array[CreateOrderItemInput]
}

///|
pub(all) struct StockLedgerEntry {
  id : String
  order_id : String
  order_no : String
  order_type : String
  sku_id : String
  sku_code : String
  sku_name : String
  unit : String
  warehouse_id : String
  warehouse_name : String
  before_qty : Double
  delta_qty : Double
  after_qty : Double
  unit_cost : Double
  unit_price : Double
  amount : Double
  profit : Double
  partner_name : String
  operator_id : Int32
  operator_name : String
  biz_date : String
  remark : String
  created_at : Int64
}

///|
pub fn StockLedgerEntry::to_json(self : StockLedgerEntry) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["orderId"] = Json::string(self.order_id)
  m["orderNo"] = Json::string(self.order_no)
  m["orderType"] = Json::string(self.order_type)
  m["skuId"] = Json::string(self.sku_id)
  m["skuCode"] = Json::string(self.sku_code)
  m["skuName"] = Json::string(self.sku_name)
  m["unit"] = Json::string(self.unit)
  m["warehouseId"] = Json::string(self.warehouse_id)
  m["warehouseName"] = Json::string(self.warehouse_name)
  m["beforeQty"] = Json::number(self.before_qty)
  m["deltaQty"] = Json::number(self.delta_qty)
  m["afterQty"] = Json::number(self.after_qty)
  m["unitCost"] = Json::number(self.unit_cost)
  m["unitPrice"] = Json::number(self.unit_price)
  m["amount"] = Json::number(self.amount)
  m["profit"] = Json::number(self.profit)
  m["partnerName"] = Json::string(self.partner_name)
  m["operatorId"] = Json::number(self.operator_id.to_double())
  m["operatorName"] = Json::string(self.operator_name)
  m["bizDate"] = Json::string(self.biz_date)
  m["remark"] = Json::string(self.remark)
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub(all) struct DailyTrendPoint {
  date : String
  inbound_qty : Double
  outbound_qty : Double
  inbound_amount : Double
  outbound_amount : Double
  gross_profit : Double
}

///|
pub fn DailyTrendPoint::to_json(self : DailyTrendPoint) -> Json {
  let m : Map[String, Json] = Map([])
  m["date"] = Json::string(self.date)
  m["inboundQty"] = Json::number(self.inbound_qty)
  m["outboundQty"] = Json::number(self.outbound_qty)
  m["inboundAmount"] = Json::number(self.inbound_amount)
  m["outboundAmount"] = Json::number(self.outbound_amount)
  m["grossProfit"] = Json::number(self.gross_profit)
  Json::object(m)
}

///|
pub(all) struct SkuProfitSummary {
  sku_id : String
  sku_code : String
  sku_name : String
  category : String
  unit : String
  sold_qty : Double
  sales_revenue : Double
  sales_cost : Double
  gross_profit : Double
  profit_margin : Double
}

///|
pub fn SkuProfitSummary::to_json(self : SkuProfitSummary) -> Json {
  let m : Map[String, Json] = Map([])
  m["skuId"] = Json::string(self.sku_id)
  m["skuCode"] = Json::string(self.sku_code)
  m["skuName"] = Json::string(self.sku_name)
  m["category"] = Json::string(self.category)
  m["unit"] = Json::string(self.unit)
  m["soldQty"] = Json::number(self.sold_qty)
  m["salesRevenue"] = Json::number(self.sales_revenue)
  m["salesCost"] = Json::number(self.sales_cost)
  m["grossProfit"] = Json::number(self.gross_profit)
  m["profitMargin"] = Json::number(self.profit_margin)
  Json::object(m)
}

///|
pub(all) struct SlowMovingItem {
  sku_id : String
  sku_code : String
  sku_name : String
  category : String
  unit : String
  total_stock : Double
  stock_value : Double
  outbound_30d : Double
  last_outbound_date : String
}

///|
pub fn SlowMovingItem::to_json(self : SlowMovingItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["skuId"] = Json::string(self.sku_id)
  m["skuCode"] = Json::string(self.sku_code)
  m["skuName"] = Json::string(self.sku_name)
  m["category"] = Json::string(self.category)
  m["unit"] = Json::string(self.unit)
  m["totalStock"] = Json::number(self.total_stock)
  m["stockValue"] = Json::number(self.stock_value)
  m["outbound30d"] = Json::number(self.outbound_30d)
  m["lastOutboundDate"] = Json::string(self.last_outbound_date)
  Json::object(m)
}

///|
pub(all) struct CategorySummary {
  category : String
  sku_count : Int32
  total_qty : Double
  total_value : Double
}

///|
pub fn CategorySummary::to_json(self : CategorySummary) -> Json {
  let m : Map[String, Json] = Map([])
  m["category"] = Json::string(self.category)
  m["skuCount"] = Json::number(self.sku_count.to_double())
  m["totalQty"] = Json::number(self.total_qty)
  m["totalValue"] = Json::number(self.total_value)
  Json::object(m)
}

///|
pub(all) struct DashboardData {
  days : Int32
  total_stock_value : Double
  total_sku_count : Int32
  total_stock_qty : Double
  low_stock_count : Int32
  over_stock_count : Int32
  period_inbound_amount : Double
  period_outbound_amount : Double
  period_gross_profit : Double
  period_profit_margin : Double
  total_orders_count : Int32
  trend : Array[DailyTrendPoint]
  low_stock_skus : Array[Sku]
  slow_moving_skus : Array[SlowMovingItem]
  sku_profits : Array[SkuProfitSummary]
  warehouse_summary : Array[Warehouse]
  category_summary : Array[CategorySummary]
}

///|
pub fn DashboardData::to_json(self : DashboardData) -> Json {
  let m : Map[String, Json] = Map([])
  m["days"] = Json::number(self.days.to_double())
  m["totalStockValue"] = Json::number(self.total_stock_value)
  m["totalSkuCount"] = Json::number(self.total_sku_count.to_double())
  m["totalStockQty"] = Json::number(self.total_stock_qty)
  m["lowStockCount"] = Json::number(self.low_stock_count.to_double())
  m["overStockCount"] = Json::number(self.over_stock_count.to_double())
  m["periodInboundAmount"] = Json::number(self.period_inbound_amount)
  m["periodOutboundAmount"] = Json::number(self.period_outbound_amount)
  m["periodGrossProfit"] = Json::number(self.period_gross_profit)
  m["periodProfitMargin"] = Json::number(self.period_profit_margin)
  m["totalOrdersCount"] = Json::number(self.total_orders_count.to_double())
  m["trend"] = Json::array(self.trend.map(t => t.to_json()))
  m["lowStockSkus"] = Json::array(self.low_stock_skus.map(s => s.to_json()))
  m["slowMovingSkus"] = Json::array(self.slow_moving_skus.map(s => s.to_json()))
  m["skuProfits"] = Json::array(self.sku_profits.map(s => s.to_json()))
  m["warehouseSummary"] = Json::array(
    self.warehouse_summary.map(w => w.to_json()),
  )
  m["categorySummary"] = Json::array(
    self.category_summary.map(c => c.to_json()),
  )
  Json::object(m)
}

///|
pub(all) struct AlertLog {
  id : String
  dialog_id : Int32
  sku_count : Int32
  summary : String
  triggered_by : Int32
  triggered_by_name : String
  sent_ok : Bool
  created_at : Int64
}

///|
pub fn AlertLog::to_json(self : AlertLog) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["dialogId"] = Json::number(self.dialog_id.to_double())
  m["skuCount"] = Json::number(self.sku_count.to_double())
  m["summary"] = Json::string(self.summary)
  m["triggeredBy"] = Json::number(self.triggered_by.to_double())
  m["triggeredByName"] = Json::string(self.triggered_by_name)
  m["sentOk"] = Json::boolean(self.sent_ok)
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub(all) struct SkuImportError {
  row : Int32
  sku_code : String
  message : String
}

///|
pub fn SkuImportError::to_json(self : SkuImportError) -> Json {
  let m : Map[String, Json] = Map([])
  m["row"] = Json::number(self.row.to_double())
  m["skuCode"] = Json::string(self.sku_code)
  m["message"] = Json::string(self.message)
  Json::object(m)
}

///|
pub(all) struct SkuImportResult {
  imported : Int32
  skipped : Int32
  errors : Array[SkuImportError]
}

///|
pub fn SkuImportResult::to_json(self : SkuImportResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["imported"] = Json::number(self.imported.to_double())
  m["skipped"] = Json::number(self.skipped.to_double())
  m["errors"] = Json::array(self.errors.map(e => e.to_json()))
  Json::object(m)
}

///|
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => def
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, def : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_double(m : Map[String, Json], key : String, def : Double) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) =>
      @string.parse_double(s.trim().to_owned()) catch {
        _ => def
      }
    _ => def
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1" || l == "yes"
    }
    Some(Number(n, ..)) => n != 0.0
    _ => def
  }
}
