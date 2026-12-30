///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "采购管理助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  buyer_user_ids : Array[Int32]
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
  is_buyer : Bool
  token : String
}

///|
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String
  avatar : String
}

///|
pub fn UserLite::to_json(self : UserLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  Json::object(obj)
}

///|
pub(all) struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub(all) struct UploadedFile {
  id : String
  filename : String
  ext : String
  mime : String
  size : Int32
  is_image : Bool
  storage_name : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn UploadedFile::to_json(self : UploadedFile) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["filename"] = Json::string(self.filename)
  obj["ext"] = Json::string(self.ext)
  obj["mime"] = Json::string(self.mime)
  obj["size"] = Json::number(self.size.to_double())
  obj["isImage"] = Json::boolean(self.is_image)
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["downloadUrl"] = Json::string("/apps/procurement/api/uploads/\{self.id}/download")
  Json::object(obj)
}

///|
pub(all) struct Supplier {
  id : String
  code : String
  name : String
  category : String
  contact_name : String
  contact_phone : String
  contact_email : String
  payment_terms : String
  settlement_days : Int32
  bank_name : String
  bank_account : String
  tax_id : String
  tier : String
  status : String
  service_score : Double
  base_on_time_rate : Double
  base_qc_pass_rate : Double
  notes : String
  created_by : Int32
  created_at : String
  updated_at : String
  // Dynamically computed performance metrics
  order_count : Int32
  total_order_amount : Double
  on_time_rate : Double
  qc_pass_rate : Double
  composite_score : Double
  star_rating : Double
  computed_tier : String
  rma_count : Int32
  rma_deduction_total : Double
  rma_quality_penalty : Double
}

///|
pub fn Supplier::to_json(self : Supplier) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["code"] = Json::string(self.code)
  obj["name"] = Json::string(self.name)
  obj["category"] = Json::string(self.category)
  obj["contactName"] = Json::string(self.contact_name)
  obj["contactPhone"] = Json::string(self.contact_phone)
  obj["contactEmail"] = Json::string(self.contact_email)
  obj["paymentTerms"] = Json::string(self.payment_terms)
  obj["settlementDays"] = Json::number(self.settlement_days.to_double())
  obj["bankName"] = Json::string(self.bank_name)
  obj["bankAccount"] = Json::string(self.bank_account)
  obj["taxId"] = Json::string(self.tax_id)
  obj["tier"] = Json::string(self.tier)
  obj["status"] = Json::string(self.status)
  obj["serviceScore"] = Json::number(round2(self.service_score))
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["orderCount"] = Json::number(self.order_count.to_double())
  obj["totalOrderAmount"] = Json::number(round2(self.total_order_amount))
  obj["onTimeRate"] = Json::number(round1(self.on_time_rate))
  obj["qcPassRate"] = Json::number(round1(self.qc_pass_rate))
  obj["compositeScore"] = Json::number(round1(self.composite_score))
  obj["starRating"] = Json::number(round1(self.star_rating))
  obj["computedTier"] = Json::string(self.computed_tier)
  obj["rmaCount"] = Json::number(self.rma_count.to_double())
  obj["rmaDeductionTotal"] = Json::number(round2(self.rma_deduction_total))
  obj["rmaQualityPenalty"] = Json::number(round1(self.rma_quality_penalty))
  Json::object(obj)
}

///|
pub(all) struct PriceHistoryItem {
  id : String
  item_name : String
  spec : String
  unit : String
  unit_price : Double
  currency : String
  supplier_id : String
  supplier_name : String
  po_id : String
  po_no : String
  purchased_at : String
  created_at : String
}

///|
pub fn PriceHistoryItem::to_json(self : PriceHistoryItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["itemName"] = Json::string(self.item_name)
  obj["spec"] = Json::string(self.spec)
  obj["unit"] = Json::string(self.unit)
  obj["unitPrice"] = Json::number(round2(self.unit_price))
  obj["currency"] = Json::string(self.currency)
  obj["supplierId"] = Json::string(self.supplier_id)
  obj["supplierName"] = Json::string(self.supplier_name)
  obj["poId"] = Json::string(self.po_id)
  obj["poNo"] = Json::string(self.po_no)
  obj["purchasedAt"] = Json::string(self.purchased_at)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct PrItem {
  id : String
  pr_id : String
  line_no : Int32
  item_name : String
  spec : String
  unit : String
  quantity : Double
  estimated_unit_price : Double
  estimated_amount : Double
  remark : String
}

///|
pub fn PrItem::to_json(self : PrItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["prId"] = Json::string(self.pr_id)
  obj["lineNo"] = Json::number(self.line_no.to_double())
  obj["itemName"] = Json::string(self.item_name)
  obj["spec"] = Json::string(self.spec)
  obj["unit"] = Json::string(self.unit)
  obj["quantity"] = Json::number(round2(self.quantity))
  obj["estimatedUnitPrice"] = Json::number(round2(self.estimated_unit_price))
  obj["estimatedAmount"] = Json::number(round2(self.estimated_amount))
  obj["remark"] = Json::string(self.remark)
  Json::object(obj)
}

///|
pub(all) struct PurchaseRequest {
  id : String
  pr_no : String
  title : String
  department : String
  requester_id : Int32
  requester_name : String
  approver_id : Int32
  approver_name : String
  needed_date : String
  urgency : String
  status : String
  currency : String
  estimated_total : Double
  reason : String
  reject_reason : String
  selected_quote_id : String
  po_id : String
  quote_count : Int32
  item_count : Int32
  approval_tier_id : String
  approval_tier_name : String
  current_step_no : Int32
  total_steps : Int32
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn PurchaseRequest::to_json(self : PurchaseRequest) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["prNo"] = Json::string(self.pr_no)
  obj["title"] = Json::string(self.title)
  obj["department"] = Json::string(self.department)
  obj["requesterId"] = Json::number(self.requester_id.to_double())
  obj["requesterName"] = Json::string(self.requester_name)
  obj["approverId"] = Json::number(self.approver_id.to_double())
  obj["approverName"] = Json::string(self.approver_name)
  obj["neededDate"] = Json::string(self.needed_date)
  obj["urgency"] = Json::string(self.urgency)
  obj["status"] = Json::string(self.status)
  obj["currency"] = Json::string(self.currency)
  obj["estimatedTotal"] = Json::number(round2(self.estimated_total))
  obj["reason"] = Json::string(self.reason)
  obj["rejectReason"] = Json::string(self.reject_reason)
  obj["selectedQuoteId"] = Json::string(self.selected_quote_id)
  obj["poId"] = Json::string(self.po_id)
  obj["quoteCount"] = Json::number(self.quote_count.to_double())
  obj["itemCount"] = Json::number(self.item_count.to_double())
  obj["approvalTierId"] = Json::string(self.approval_tier_id)
  obj["approvalTierName"] = Json::string(self.approval_tier_name)
  obj["currentStepNo"] = Json::number(self.current_step_no.to_double())
  obj["totalSteps"] = Json::number(self.total_steps.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct SupplierQuoteItem {
  id : String
  quote_id : String
  pr_item_id : String
  unit_price : Double
  line_total : Double
  remark : String
}

///|
pub fn SupplierQuoteItem::to_json(self : SupplierQuoteItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["quoteId"] = Json::string(self.quote_id)
  obj["prItemId"] = Json::string(self.pr_item_id)
  obj["unitPrice"] = Json::number(round2(self.unit_price))
  obj["lineTotal"] = Json::number(round2(self.line_total))
  obj["remark"] = Json::string(self.remark)
  Json::object(obj)
}

///|
pub(all) struct SupplierQuote {
  id : String
  pr_id : String
  supplier_id : String
  supplier_name : String
  tax_rate : Double
  delivery_days : Int32
  payment_terms : String
  warranty_terms : String
  subtotal : Double
  tax_amount : Double
  total_amount : Double
  is_selected : Bool
  notes : String
  quoted_at : String
  created_by : Int32
  created_at : String
  items : Array[SupplierQuoteItem]
}

///|
pub fn SupplierQuote::to_json(self : SupplierQuote) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["prId"] = Json::string(self.pr_id)
  obj["supplierId"] = Json::string(self.supplier_id)
  obj["supplierName"] = Json::string(self.supplier_name)
  obj["taxRate"] = Json::number(round2(self.tax_rate))
  obj["deliveryDays"] = Json::number(self.delivery_days.to_double())
  obj["paymentTerms"] = Json::string(self.payment_terms)
  obj["warrantyTerms"] = Json::string(self.warranty_terms)
  obj["subtotal"] = Json::number(round2(self.subtotal))
  obj["taxAmount"] = Json::number(round2(self.tax_amount))
  obj["totalAmount"] = Json::number(round2(self.total_amount))
  obj["isSelected"] = Json::boolean(self.is_selected)
  obj["notes"] = Json::string(self.notes)
  obj["quotedAt"] = Json::string(self.quoted_at)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["items"] = Json::array(self.items.map(fn(it) { it.to_json() }))
  Json::object(obj)
}

///|
pub(all) struct QuoteCompareCell {
  quote_id : String
  supplier_id : String
  supplier_name : String
  unit_price : Double
  line_total : Double
  is_lowest : Bool
  history_delta_percent : Double?
}

///|
pub fn QuoteCompareCell::to_json(self : QuoteCompareCell) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["quoteId"] = Json::string(self.quote_id)
  obj["supplierId"] = Json::string(self.supplier_id)
  obj["supplierName"] = Json::string(self.supplier_name)
  obj["unitPrice"] = Json::number(round2(self.unit_price))
  obj["lineTotal"] = Json::number(round2(self.line_total))
  obj["isLowest"] = Json::boolean(self.is_lowest)
  match self.history_delta_percent {
    Some(d) => obj["historyDeltaPercent"] = Json::number(round1(d))
    None => obj["historyDeltaPercent"] = Json::null()
  }
  Json::object(obj)
}

///|
pub(all) struct QuoteCompareRow {
  pr_item_id : String
  item_name : String
  spec : String
  unit : String
  quantity : Double
  estimated_unit_price : Double
  historical_price : Double?
  historical_supplier : String
  historical_date : String
  lowest_unit_price : Double?
  cells : Array[QuoteCompareCell]
}

///|
pub fn QuoteCompareRow::to_json(self : QuoteCompareRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["prItemId"] = Json::string(self.pr_item_id)
  obj["itemName"] = Json::string(self.item_name)
  obj["spec"] = Json::string(self.spec)
  obj["unit"] = Json::string(self.unit)
  obj["quantity"] = Json::number(round2(self.quantity))
  obj["estimatedUnitPrice"] = Json::number(round2(self.estimated_unit_price))
  match self.historical_price {
    Some(p) => obj["historicalPrice"] = Json::number(round2(p))
    None => obj["historicalPrice"] = Json::null()
  }
  obj["historicalSupplier"] = Json::string(self.historical_supplier)
  obj["historicalDate"] = Json::string(self.historical_date)
  match self.lowest_unit_price {
    Some(p) => obj["lowestUnitPrice"] = Json::number(round2(p))
    None => obj["lowestUnitPrice"] = Json::null()
  }
  obj["cells"] = Json::array(self.cells.map(fn(c) { c.to_json() }))
  Json::object(obj)
}

///|
pub(all) struct QuoteComparisonMatrix {
  lowest_total_quote_id : String
  lowest_total_amount : Double?
  rows : Array[QuoteCompareRow]
}

///|
pub fn QuoteComparisonMatrix::to_json(self : QuoteComparisonMatrix) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["lowestTotalQuoteId"] = Json::string(self.lowest_total_quote_id)
  match self.lowest_total_amount {
    Some(a) => obj["lowestTotalAmount"] = Json::number(round2(a))
    None => obj["lowestTotalAmount"] = Json::null()
  }
  obj["rows"] = Json::array(self.rows.map(fn(r) { r.to_json() }))
  Json::object(obj)
}

///|
pub(all) struct PoItem {
  id : String
  po_id : String
  pr_item_id : String
  line_no : Int32
  item_name : String
  spec : String
  unit : String
  quantity : Double
  unit_price : Double
  tax_rate : Double
  line_subtotal : Double
  line_tax : Double
  line_total : Double
  received_qty : Double
  qualified_qty : Double
  defect_qty : Double
}

///|
pub fn PoItem::to_json(self : PoItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["poId"] = Json::string(self.po_id)
  obj["prItemId"] = Json::string(self.pr_item_id)
  obj["lineNo"] = Json::number(self.line_no.to_double())
  obj["itemName"] = Json::string(self.item_name)
  obj["spec"] = Json::string(self.spec)
  obj["unit"] = Json::string(self.unit)
  obj["quantity"] = Json::number(round2(self.quantity))
  obj["unitPrice"] = Json::number(round2(self.unit_price))
  obj["taxRate"] = Json::number(round2(self.tax_rate))
  obj["lineSubtotal"] = Json::number(round2(self.line_subtotal))
  obj["lineTax"] = Json::number(round2(self.line_tax))
  obj["lineTotal"] = Json::number(round2(self.line_total))
  obj["receivedQty"] = Json::number(round2(self.received_qty))
  obj["qualifiedQty"] = Json::number(round2(self.qualified_qty))
  obj["defectQty"] = Json::number(round2(self.defect_qty))
  Json::object(obj)
}

///|
pub(all) struct PurchaseOrder {
  id : String
  po_no : String
  pr_id : String
  pr_no : String
  quote_id : String
  supplier_id : String
  supplier_name : String
  department : String
  buyer_id : Int32
  buyer_name : String
  approver_id : Int32
  approver_name : String
  order_date : String
  expected_delivery_date : String
  actual_delivery_date : String
  payment_terms : String
  warranty_terms : String
  currency : String
  tax_rate : Double
  subtotal : Double
  tax_amount : Double
  total_amount : Double
  status : String
  notes : String
  total_ordered_qty : Double
  total_received_qty : Double
  total_defect_qty : Double
  receipt_count : Int32
  has_open_qc_issue : Bool
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn PurchaseOrder::to_json(self : PurchaseOrder) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["poNo"] = Json::string(self.po_no)
  obj["prId"] = Json::string(self.pr_id)
  obj["prNo"] = Json::string(self.pr_no)
  obj["quoteId"] = Json::string(self.quote_id)
  obj["supplierId"] = Json::string(self.supplier_id)
  obj["supplierName"] = Json::string(self.supplier_name)
  obj["department"] = Json::string(self.department)
  obj["buyerId"] = Json::number(self.buyer_id.to_double())
  obj["buyerName"] = Json::string(self.buyer_name)
  obj["approverId"] = Json::number(self.approver_id.to_double())
  obj["approverName"] = Json::string(self.approver_name)
  obj["orderDate"] = Json::string(self.order_date)
  obj["expectedDeliveryDate"] = Json::string(self.expected_delivery_date)
  obj["actualDeliveryDate"] = Json::string(self.actual_delivery_date)
  obj["paymentTerms"] = Json::string(self.payment_terms)
  obj["warrantyTerms"] = Json::string(self.warranty_terms)
  obj["currency"] = Json::string(self.currency)
  obj["taxRate"] = Json::number(round2(self.tax_rate))
  obj["subtotal"] = Json::number(round2(self.subtotal))
  obj["taxAmount"] = Json::number(round2(self.tax_amount))
  obj["totalAmount"] = Json::number(round2(self.total_amount))
  obj["status"] = Json::string(self.status)
  obj["notes"] = Json::string(self.notes)
  obj["totalOrderedQty"] = Json::number(round2(self.total_ordered_qty))
  obj["totalReceivedQty"] = Json::number(round2(self.total_received_qty))
  obj["totalDefectQty"] = Json::number(round2(self.total_defect_qty))
  obj["receiptCount"] = Json::number(self.receipt_count.to_double())
  obj["hasOpenQcIssue"] = Json::boolean(self.has_open_qc_issue)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct ReceiptItem {
  id : String
  receipt_id : String
  po_item_id : String
  item_name : String
  spec : String
  unit : String
  ordered_qty : Double
  received_qty : Double
  qualified_qty : Double
  defect_qty : Double
  defect_note : String
}

///|
pub fn ReceiptItem::to_json(self : ReceiptItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["receiptId"] = Json::string(self.receipt_id)
  obj["poItemId"] = Json::string(self.po_item_id)
  obj["itemName"] = Json::string(self.item_name)
  obj["spec"] = Json::string(self.spec)
  obj["unit"] = Json::string(self.unit)
  obj["orderedQty"] = Json::number(round2(self.ordered_qty))
  obj["receivedQty"] = Json::number(round2(self.received_qty))
  obj["qualifiedQty"] = Json::number(round2(self.qualified_qty))
  obj["defectQty"] = Json::number(round2(self.defect_qty))
  obj["defectNote"] = Json::string(self.defect_note)
  Json::object(obj)
}

///|
pub(all) struct GoodsReceipt {
  id : String
  grn_no : String
  po_id : String
  po_no : String
  supplier_id : String
  supplier_name : String
  received_date : String
  receiver_id : Int32
  receiver_name : String
  inspector_id : Int32
  inspector_name : String
  qc_status : String
  defect_reason : String
  handling_note : String
  task_converted : Bool
  task_title : String
  task_converted_at : String
  task_converted_by : Int32
  attachments : Array[UploadedFile]
  items : Array[ReceiptItem]
  created_by : Int32
  created_at : String
}

///|
pub fn GoodsReceipt::to_json(self : GoodsReceipt) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["grnNo"] = Json::string(self.grn_no)
  obj["poId"] = Json::string(self.po_id)
  obj["poNo"] = Json::string(self.po_no)
  obj["supplierId"] = Json::string(self.supplier_id)
  obj["supplierName"] = Json::string(self.supplier_name)
  obj["receivedDate"] = Json::string(self.received_date)
  obj["receiverId"] = Json::number(self.receiver_id.to_double())
  obj["receiverName"] = Json::string(self.receiver_name)
  obj["inspectorId"] = Json::number(self.inspector_id.to_double())
  obj["inspectorName"] = Json::string(self.inspector_name)
  obj["qcStatus"] = Json::string(self.qc_status)
  obj["defectReason"] = Json::string(self.defect_reason)
  obj["handlingNote"] = Json::string(self.handling_note)
  obj["taskConverted"] = Json::boolean(self.task_converted)
  obj["taskTitle"] = Json::string(self.task_title)
  obj["taskConvertedAt"] = Json::string(self.task_converted_at)
  obj["taskConvertedBy"] = Json::number(self.task_converted_by.to_double())
  obj["attachments"] = Json::array(self.attachments.map(fn(a) { a.to_json() }))
  obj["items"] = Json::array(self.items.map(fn(it) { it.to_json() }))
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct ApPayment {
  id : String
  ap_id : String
  payment_date : String
  amount : Double
  pay_method : String
  voucher_no : String
  operator_id : Int32
  operator_name : String
  note : String
  created_at : String
}

///|
pub fn ApPayment::to_json(self : ApPayment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["apId"] = Json::string(self.ap_id)
  obj["paymentDate"] = Json::string(self.payment_date)
  obj["amount"] = Json::number(round2(self.amount))
  obj["method"] = Json::string(self.pay_method)
  obj["voucherNo"] = Json::string(self.voucher_no)
  obj["operatorId"] = Json::number(self.operator_id.to_double())
  obj["operatorName"] = Json::string(self.operator_name)
  obj["note"] = Json::string(self.note)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct AccountPayable {
  id : String
  ap_no : String
  po_id : String
  po_no : String
  supplier_id : String
  supplier_name : String
  original_amount : Double
  rma_deduction_amount : Double
  total_amount : Double
  paid_amount : Double
  unpaid_amount : Double
  invoiced_amount : Double
  pending_invoice_amount : Double
  due_date : String
  status : String
  overdue_days : Int32
  invoice_no : String
  notes : String
  payment_count : Int32
  created_at : String
  updated_at : String
}

///|
pub fn AccountPayable::to_json(self : AccountPayable) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["apNo"] = Json::string(self.ap_no)
  obj["poId"] = Json::string(self.po_id)
  obj["poNo"] = Json::string(self.po_no)
  obj["supplierId"] = Json::string(self.supplier_id)
  obj["supplierName"] = Json::string(self.supplier_name)
  obj["originalAmount"] = Json::number(round2(self.original_amount))
  obj["rmaDeductionAmount"] = Json::number(round2(self.rma_deduction_amount))
  obj["totalAmount"] = Json::number(round2(self.total_amount))
  obj["paidAmount"] = Json::number(round2(self.paid_amount))
  obj["unpaidAmount"] = Json::number(round2(self.unpaid_amount))
  obj["invoicedAmount"] = Json::number(round2(self.invoiced_amount))
  obj["pendingInvoiceAmount"] = Json::number(round2(self.pending_invoice_amount))
  obj["dueDate"] = Json::string(self.due_date)
  obj["status"] = Json::string(self.status)
  obj["overdueDays"] = Json::number(self.overdue_days.to_double())
  obj["invoiceNo"] = Json::string(self.invoice_no)
  obj["notes"] = Json::string(self.notes)
  obj["paymentCount"] = Json::number(self.payment_count.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct DashboardKpi {
  pending_pr_count : Int32
  comparing_pr_count : Int32
  active_po_count : Int32
  qc_issue_count : Int32
  total_po_amount : Double
  total_ap_unpaid : Double
  overdue_ap_count : Int32
  overdue_ap_amount : Double
  active_supplier_count : Int32
  avg_on_time_rate : Double
  avg_qc_pass_rate : Double
  catalog_count : Int32
  open_rma_count : Int32
  total_savings_amount : Double
  savings_rate_percent : Double
  pending_invoice_total : Double
  rma_deduction_total : Double
}

///|
pub fn DashboardKpi::to_json(self : DashboardKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["pendingPrCount"] = Json::number(self.pending_pr_count.to_double())
  obj["comparingPrCount"] = Json::number(self.comparing_pr_count.to_double())
  obj["activePoCount"] = Json::number(self.active_po_count.to_double())
  obj["qcIssueCount"] = Json::number(self.qc_issue_count.to_double())
  obj["totalPoAmount"] = Json::number(round2(self.total_po_amount))
  obj["totalApUnpaid"] = Json::number(round2(self.total_ap_unpaid))
  obj["overdueApCount"] = Json::number(self.overdue_ap_count.to_double())
  obj["overdueApAmount"] = Json::number(round2(self.overdue_ap_amount))
  obj["activeSupplierCount"] = Json::number(self.active_supplier_count.to_double())
  obj["avgOnTimeRate"] = Json::number(round1(self.avg_on_time_rate))
  obj["avgQcPassRate"] = Json::number(round1(self.avg_qc_pass_rate))
  obj["catalogCount"] = Json::number(self.catalog_count.to_double())
  obj["openRmaCount"] = Json::number(self.open_rma_count.to_double())
  obj["totalSavingsAmount"] = Json::number(round2(self.total_savings_amount))
  obj["savingsRatePercent"] = Json::number(round1(self.savings_rate_percent))
  obj["pendingInvoiceTotal"] = Json::number(round2(self.pending_invoice_total))
  obj["rmaDeductionTotal"] = Json::number(round2(self.rma_deduction_total))
  Json::object(obj)
}

///|
pub(all) struct CatalogItem {
  id : String
  sku : String
  item_name : String
  spec : String
  unit : String
  category : String
  agreement_price : Double
  currency : String
  preferred_supplier_id : String
  preferred_supplier_name : String
  last_price : Double
  lowest_price : Double
  valid_from : String
  valid_to : String
  status : String
  notes : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn CatalogItem::to_json(self : CatalogItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["sku"] = Json::string(self.sku)
  obj["itemName"] = Json::string(self.item_name)
  obj["spec"] = Json::string(self.spec)
  obj["unit"] = Json::string(self.unit)
  obj["category"] = Json::string(self.category)
  obj["agreementPrice"] = Json::number(round2(self.agreement_price))
  obj["currency"] = Json::string(self.currency)
  obj["preferredSupplierId"] = Json::string(self.preferred_supplier_id)
  obj["preferredSupplierName"] = Json::string(self.preferred_supplier_name)
  obj["lastPrice"] = Json::number(round2(self.last_price))
  obj["lowestPrice"] = Json::number(round2(self.lowest_price))
  obj["validFrom"] = Json::string(self.valid_from)
  obj["validTo"] = Json::string(self.valid_to)
  obj["status"] = Json::string(self.status)
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct ApprovalTierStep {
  step_no : Int32
  role_code : String
  role_name : String
  approver_id : Int32
  approver_name : String
}

///|
pub fn ApprovalTierStep::to_json(self : ApprovalTierStep) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["stepNo"] = Json::number(self.step_no.to_double())
  obj["roleCode"] = Json::string(self.role_code)
  obj["roleName"] = Json::string(self.role_name)
  obj["approverId"] = Json::number(self.approver_id.to_double())
  obj["approverName"] = Json::string(self.approver_name)
  Json::object(obj)
}

///|
pub(all) struct ApprovalTier {
  id : String
  name : String
  min_amount : Double
  max_amount : Double // < 0 means unlimited upper bound
  steps : Array[ApprovalTierStep]
  sort_order : Int32
  enabled : Bool
  updated_at : String
}

///|
pub fn ApprovalTier::to_json(self : ApprovalTier) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["minAmount"] = Json::number(round2(self.min_amount))
  if self.max_amount < 0.0 {
    obj["maxAmount"] = Json::null()
  } else {
    obj["maxAmount"] = Json::number(round2(self.max_amount))
  }
  obj["steps"] = Json::array(self.steps.map(fn(s) { s.to_json() }))
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["enabled"] = Json::boolean(self.enabled)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct RequestApprovalStep {
  id : String
  pr_id : String
  step_no : Int32
  role_code : String
  role_name : String
  approver_id : Int32
  approver_name : String
  status : String // waiting | pending | approved | rejected
  comment : String
  acted_by : Int32
  acted_by_name : String
  acted_at : String
}

///|
pub fn RequestApprovalStep::to_json(self : RequestApprovalStep) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["prId"] = Json::string(self.pr_id)
  obj["stepNo"] = Json::number(self.step_no.to_double())
  obj["roleCode"] = Json::string(self.role_code)
  obj["roleName"] = Json::string(self.role_name)
  obj["approverId"] = Json::number(self.approver_id.to_double())
  obj["approverName"] = Json::string(self.approver_name)
  obj["status"] = Json::string(self.status)
  obj["comment"] = Json::string(self.comment)
  obj["actedBy"] = Json::number(self.acted_by.to_double())
  obj["actedByName"] = Json::string(self.acted_by_name)
  obj["actedAt"] = Json::string(self.acted_at)
  Json::object(obj)
}

///|
pub(all) struct RmaRecord {
  id : String
  rma_no : String
  po_id : String
  po_no : String
  receipt_id : String
  grn_no : String
  supplier_id : String
  supplier_name : String
  rma_type : String // return_refund | price_deduction | replacement
  item_name : String
  spec : String
  unit : String
  quantity : Double
  deduction_amount : Double
  reason : String
  attachments : Array[UploadedFile]
  status : String // open | confirmed | completed
  ap_deducted : Bool
  ap_id : String
  confirmed_by : Int32
  confirmed_by_name : String
  confirmed_at : String
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
}

///|
pub fn RmaRecord::to_json(self : RmaRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["rmaNo"] = Json::string(self.rma_no)
  obj["poId"] = Json::string(self.po_id)
  obj["poNo"] = Json::string(self.po_no)
  obj["receiptId"] = Json::string(self.receipt_id)
  obj["grnNo"] = Json::string(self.grn_no)
  obj["supplierId"] = Json::string(self.supplier_id)
  obj["supplierName"] = Json::string(self.supplier_name)
  obj["rmaType"] = Json::string(self.rma_type)
  obj["itemName"] = Json::string(self.item_name)
  obj["spec"] = Json::string(self.spec)
  obj["unit"] = Json::string(self.unit)
  obj["quantity"] = Json::number(round2(self.quantity))
  obj["deductionAmount"] = Json::number(round2(self.deduction_amount))
  obj["reason"] = Json::string(self.reason)
  obj["attachments"] = Json::array(self.attachments.map(fn(a) { a.to_json() }))
  obj["status"] = Json::string(self.status)
  obj["apDeducted"] = Json::boolean(self.ap_deducted)
  obj["apId"] = Json::string(self.ap_id)
  obj["confirmedBy"] = Json::number(self.confirmed_by.to_double())
  obj["confirmedByName"] = Json::string(self.confirmed_by_name)
  obj["confirmedAt"] = Json::string(self.confirmed_at)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct ApAdjustment {
  id : String
  ap_id : String
  rma_id : String
  rma_no : String
  rma_type : String
  amount : Double
  reason : String
  operator_id : Int32
  operator_name : String
  created_at : String
}

///|
pub fn ApAdjustment::to_json(self : ApAdjustment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["apId"] = Json::string(self.ap_id)
  obj["rmaId"] = Json::string(self.rma_id)
  obj["rmaNo"] = Json::string(self.rma_no)
  obj["rmaType"] = Json::string(self.rma_type)
  obj["amount"] = Json::number(round2(self.amount))
  obj["reason"] = Json::string(self.reason)
  obj["operatorId"] = Json::number(self.operator_id.to_double())
  obj["operatorName"] = Json::string(self.operator_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct PurchaseInvoice {
  id : String
  invoice_no : String
  invoice_code : String
  invoice_type : String // vat_special | vat_normal
  po_id : String
  po_no : String
  ap_id : String
  supplier_id : String
  supplier_name : String
  amount_excl_tax : Double
  tax_rate : Double
  tax_amount : Double
  total_amount : Double
  invoice_date : String
  verify_status : String // pending | verified | matched
  attachments : Array[UploadedFile]
  notes : String
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
}

///|
pub fn PurchaseInvoice::to_json(self : PurchaseInvoice) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["invoiceNo"] = Json::string(self.invoice_no)
  obj["invoiceCode"] = Json::string(self.invoice_code)
  obj["invoiceType"] = Json::string(self.invoice_type)
  obj["poId"] = Json::string(self.po_id)
  obj["poNo"] = Json::string(self.po_no)
  obj["apId"] = Json::string(self.ap_id)
  obj["supplierId"] = Json::string(self.supplier_id)
  obj["supplierName"] = Json::string(self.supplier_name)
  obj["amountExclTax"] = Json::number(round2(self.amount_excl_tax))
  obj["taxRate"] = Json::number(round2(self.tax_rate))
  obj["taxAmount"] = Json::number(round2(self.tax_amount))
  obj["totalAmount"] = Json::number(round2(self.total_amount))
  obj["invoiceDate"] = Json::string(self.invoice_date)
  obj["verifyStatus"] = Json::string(self.verify_status)
  obj["attachments"] = Json::array(self.attachments.map(fn(a) { a.to_json() }))
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct ThreeWayMatchSummary {
  ordered_amount : Double
  received_amount : Double
  invoiced_amount : Double
  rma_deduction_amount : Double
  net_payable_amount : Double
  pending_invoice_amount : Double
  received_percent : Double
  invoiced_percent : Double
  match_status : String // pending | partial | matched | over_invoiced
}

///|
pub fn ThreeWayMatchSummary::to_json(self : ThreeWayMatchSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["orderedAmount"] = Json::number(round2(self.ordered_amount))
  obj["receivedAmount"] = Json::number(round2(self.received_amount))
  obj["invoicedAmount"] = Json::number(round2(self.invoiced_amount))
  obj["rmaDeductionAmount"] = Json::number(round2(self.rma_deduction_amount))
  obj["netPayableAmount"] = Json::number(round2(self.net_payable_amount))
  obj["pendingInvoiceAmount"] = Json::number(round2(self.pending_invoice_amount))
  obj["receivedPercent"] = Json::number(round1(self.received_percent))
  obj["invoicedPercent"] = Json::number(round1(self.invoiced_percent))
  obj["matchStatus"] = Json::string(self.match_status)
  Json::object(obj)
}

///|
pub(all) struct SpendBucket {
  key : String
  label : String
  extra : String
  order_count : Int32
  total_amount : Double
  share_percent : Double
}

///|
pub fn SpendBucket::to_json(self : SpendBucket) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["key"] = Json::string(self.key)
  obj["label"] = Json::string(self.label)
  obj["extra"] = Json::string(self.extra)
  obj["orderCount"] = Json::number(self.order_count.to_double())
  obj["totalAmount"] = Json::number(round2(self.total_amount))
  obj["sharePercent"] = Json::number(round1(self.share_percent))
  Json::object(obj)
}

///|
pub(all) struct ProcurementAnalytics {
  total_po_amount : Double
  total_bid_baseline : Double
  total_awarded_amount : Double
  total_savings_amount : Double
  savings_rate_percent : Double
  compared_pr_count : Int32
  total_invoiced_amount : Double
  total_pending_invoice_amount : Double
  total_rma_deduction_amount : Double
  total_rma_count : Int32
  total_ap_unpaid : Double
  by_department : Array[SpendBucket]
  by_supplier : Array[SpendBucket]
}

///|
pub fn ProcurementAnalytics::to_json(self : ProcurementAnalytics) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["totalPoAmount"] = Json::number(round2(self.total_po_amount))
  obj["totalBidBaseline"] = Json::number(round2(self.total_bid_baseline))
  obj["totalAwardedAmount"] = Json::number(round2(self.total_awarded_amount))
  obj["totalSavingsAmount"] = Json::number(round2(self.total_savings_amount))
  obj["savingsRatePercent"] = Json::number(round1(self.savings_rate_percent))
  obj["comparedPrCount"] = Json::number(self.compared_pr_count.to_double())
  obj["totalInvoicedAmount"] = Json::number(round2(self.total_invoiced_amount))
  obj["totalPendingInvoiceAmount"] = Json::number(
    round2(self.total_pending_invoice_amount),
  )
  obj["totalRmaDeductionAmount"] = Json::number(
    round2(self.total_rma_deduction_amount),
  )
  obj["totalRmaCount"] = Json::number(self.total_rma_count.to_double())
  obj["totalApUnpaid"] = Json::number(round2(self.total_ap_unpaid))
  obj["byDepartment"] = Json::array(self.by_department.map(fn(b) { b.to_json() }))
  obj["bySupplier"] = Json::array(self.by_supplier.map(fn(b) { b.to_json() }))
  Json::object(obj)
}

///|
/// JSON field extraction helpers
pub fn json_str(m : Map[String, Json], key : String, default_val : String) -> String {
  match m.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_string()
    _ => default_val
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, default_val : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_double(m : Map[String, Json], key : String, default_val : Double) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) => @string.parse_double(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, default_val : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      if l == "true" || l == "1" {
        true
      } else if l == "false" || l == "0" {
        false
      } else {
        default_val
      }
    }
    _ => default_val
  }
}
