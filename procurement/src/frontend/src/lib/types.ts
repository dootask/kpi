export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
}

export interface MeResponse {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isBuyer: boolean
  version: string
  badgeCount: number
}

export interface DashboardKpi {
  pendingPrCount: number
  comparingPrCount: number
  activePoCount: number
  qcIssueCount: number
  totalPoAmount: number
  totalApUnpaid: number
  overdueApCount: number
  overdueApAmount: number
  activeSupplierCount: number
  avgOnTimeRate: number
  avgQcPassRate: number
  catalogCount: number
  openRmaCount: number
  totalSavingsAmount: number
  savingsRatePercent: number
  pendingInvoiceTotal: number
  rmaDeductionTotal: number
}

export interface UploadedFileRecord {
  id: string
  filename: string
  ext: string
  mime: string
  size: number
  isImage: boolean
  uploadedBy: number
  createdAt: string
  downloadUrl: string
}

export type SupplierCategory =
  | 'it_hardware'
  | 'office'
  | 'software'
  | 'marketing'
  | 'industrial'
  | 'service'

export type SupplierTier = 'S' | 'A' | 'B' | 'C'

export interface Supplier {
  id: string
  code: string
  name: string
  category: SupplierCategory
  contactName: string
  contactPhone: string
  contactEmail: string
  paymentTerms: string
  settlementDays: number
  bankName: string
  bankAccount: string
  taxId: string
  tier: SupplierTier
  status: 'active' | 'inactive'
  serviceScore: number
  notes: string
  createdBy: number
  createdAt: string
  updatedAt: string
  orderCount: number
  totalOrderAmount: number
  onTimeRate: number
  qcPassRate: number
  compositeScore: number
  starRating: number
  computedTier: SupplierTier
  rmaCount: number
  rmaDeductionTotal: number
  rmaQualityPenalty: number
}

export interface SupplierSummary {
  totalCount: number
  activeCount: number
  topTierCount: number
  avgOnTimeRate: number
  avgQcPassRate: number
}

export type PrUrgency = 'normal' | 'urgent' | 'critical'
export type PrStatus =
  | 'draft'
  | 'pending_approval'
  | 'comparing'
  | 'ordered'
  | 'rejected'

export interface PrItem {
  id: string
  prId: string
  lineNo: number
  itemName: string
  spec: string
  unit: string
  quantity: number
  estimatedUnitPrice: number
  estimatedAmount: number
  remark: string
}

export interface PurchaseRequest {
  id: string
  prNo: string
  title: string
  department: string
  requesterId: number
  requesterName: string
  approverId: number
  approverName: string
  neededDate: string
  urgency: PrUrgency
  status: PrStatus
  currency: string
  estimatedTotal: number
  reason: string
  rejectReason: string
  selectedQuoteId: string
  poId: string
  quoteCount: number
  itemCount: number
  approvalTierId: string
  approvalTierName: string
  currentStepNo: number
  totalSteps: number
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface SupplierQuoteItem {
  id: string
  quoteId: string
  prItemId: string
  unitPrice: number
  lineTotal: number
  remark: string
}

export interface SupplierQuote {
  id: string
  prId: string
  supplierId: string
  supplierName: string
  taxRate: number
  deliveryDays: number
  paymentTerms: string
  warrantyTerms: string
  subtotal: number
  taxAmount: number
  totalAmount: number
  isSelected: boolean
  notes: string
  quotedAt: string
  createdBy: number
  createdAt: string
  items: Array<SupplierQuoteItem>
}

export interface QuoteCompareCell {
  quoteId: string
  supplierId: string
  supplierName: string
  unitPrice: number
  lineTotal: number
  isLowest: boolean
  historyDeltaPercent: number | null
}

export interface QuoteCompareRow {
  prItemId: string
  itemName: string
  spec: string
  unit: string
  quantity: number
  estimatedUnitPrice: number
  historicalPrice: number | null
  historicalSupplier: string
  historicalDate: string
  lowestUnitPrice: number | null
  cells: Array<QuoteCompareCell>
}

export interface QuoteComparisonMatrix {
  lowestTotalQuoteId: string
  lowestTotalAmount: number | null
  rows: Array<QuoteCompareRow>
}

export interface PurchaseRequestDetail {
  request: PurchaseRequest
  items: Array<PrItem>
  quotes: Array<SupplierQuote>
  comparison: QuoteComparisonMatrix
  approvalSteps: Array<RequestApprovalStep>
}

export type PoStatus =
  | 'pending_confirm'
  | 'ordered'
  | 'partial_received'
  | 'completed'
  | 'cancelled'

export interface PoItem {
  id: string
  poId: string
  prItemId: string
  lineNo: number
  itemName: string
  spec: string
  unit: string
  quantity: number
  unitPrice: number
  taxRate: number
  lineSubtotal: number
  lineTax: number
  lineTotal: number
  receivedQty: number
  qualifiedQty: number
  defectQty: number
}

export interface PurchaseOrder {
  id: string
  poNo: string
  prId: string
  prNo: string
  quoteId: string
  supplierId: string
  supplierName: string
  department: string
  buyerId: number
  buyerName: string
  approverId: number
  approverName: string
  orderDate: string
  expectedDeliveryDate: string
  actualDeliveryDate: string
  paymentTerms: string
  warrantyTerms: string
  currency: string
  taxRate: number
  subtotal: number
  taxAmount: number
  totalAmount: number
  status: PoStatus
  notes: string
  totalOrderedQty: number
  totalReceivedQty: number
  totalDefectQty: number
  receiptCount: number
  hasOpenQcIssue: boolean
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface ReceiptItem {
  id: string
  receiptId: string
  poItemId: string
  itemName: string
  spec: string
  unit: string
  orderedQty: number
  receivedQty: number
  qualifiedQty: number
  defectQty: number
  defectNote: string
}

export type QcStatus = 'passed' | 'partial_issue' | 'failed'

export interface GoodsReceipt {
  id: string
  grnNo: string
  poId: string
  poNo: string
  supplierId: string
  supplierName: string
  receivedDate: string
  receiverId: number
  receiverName: string
  inspectorId: number
  inspectorName: string
  qcStatus: QcStatus
  defectReason: string
  handlingNote: string
  taskConverted: boolean
  taskTitle: string
  taskConvertedAt: string
  taskConvertedBy: number
  attachments: Array<UploadedFileRecord>
  items: Array<ReceiptItem>
  createdBy: number
  createdAt: string
}

export type ApStatus = 'unpaid' | 'partial' | 'paid' | 'overdue'
export type PaymentMethod = 'bank_transfer' | 'check' | 'corporate_card' | 'other'

export interface AccountPayable {
  id: string
  apNo: string
  poId: string
  poNo: string
  supplierId: string
  supplierName: string
  originalAmount: number
  rmaDeductionAmount: number
  totalAmount: number
  paidAmount: number
  unpaidAmount: number
  invoicedAmount: number
  pendingInvoiceAmount: number
  dueDate: string
  status: ApStatus
  overdueDays: number
  invoiceNo: string
  notes: string
  paymentCount: number
  createdAt: string
  updatedAt: string
}

export interface ApPayment {
  id: string
  apId: string
  paymentDate: string
  amount: number
  method: PaymentMethod
  voucherNo: string
  operatorId: number
  operatorName: string
  note: string
  createdAt: string
}

export interface ApAdjustment {
  id: string
  apId: string
  rmaId: string
  rmaNo: string
  rmaType: RmaType
  amount: number
  reason: string
  operatorId: number
  operatorName: string
  createdAt: string
}

export interface PayableSummary {
  totalOriginal: number
  totalRmaDeduction: number
  totalPayable: number
  totalPaid: number
  totalUnpaid: number
  totalInvoiced: number
  totalPendingInvoice: number
  overdueAmount: number
  overdueCount: number
}

export interface CatalogItem {
  id: string
  sku: string
  itemName: string
  spec: string
  unit: string
  category: SupplierCategory
  agreementPrice: number
  currency: string
  preferredSupplierId: string
  preferredSupplierName: string
  lastPrice: number
  lowestPrice: number
  validFrom: string
  validTo: string
  status: 'active' | 'inactive'
  notes: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface CatalogSummary {
  totalCount: number
  activeCount: number
  categoryCount: number
  avgAgreementPrice: number
}

export interface ApprovalTierStep {
  stepNo: number
  roleCode: string
  roleName: string
  approverId: number
  approverName: string
}

export interface ApprovalTier {
  id: string
  name: string
  minAmount: number
  maxAmount: number | null
  steps: Array<ApprovalTierStep>
  sortOrder: number
  enabled: boolean
  updatedAt: string
}

export type ApprovalStepStatus = 'waiting' | 'pending' | 'approved' | 'rejected'

export interface RequestApprovalStep {
  id: string
  prId: string
  stepNo: number
  roleCode: string
  roleName: string
  approverId: number
  approverName: string
  status: ApprovalStepStatus
  comment: string
  actedBy: number
  actedByName: string
  actedAt: string
}

export type RmaType = 'return_refund' | 'price_deduction' | 'replacement'
export type RmaStatus = 'open' | 'confirmed' | 'completed'

export interface RmaRecord {
  id: string
  rmaNo: string
  poId: string
  poNo: string
  receiptId: string
  grnNo: string
  supplierId: string
  supplierName: string
  rmaType: RmaType
  itemName: string
  spec: string
  unit: string
  quantity: number
  deductionAmount: number
  reason: string
  attachments: Array<UploadedFileRecord>
  status: RmaStatus
  apDeducted: boolean
  apId: string
  confirmedBy: number
  confirmedByName: string
  confirmedAt: string
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
}

export type InvoiceType = 'vat_special' | 'vat_normal'
export type InvoiceVerifyStatus = 'pending' | 'verified' | 'matched'

export interface PurchaseInvoice {
  id: string
  invoiceNo: string
  invoiceCode: string
  invoiceType: InvoiceType
  poId: string
  poNo: string
  apId: string
  supplierId: string
  supplierName: string
  amountExclTax: number
  taxRate: number
  taxAmount: number
  totalAmount: number
  invoiceDate: string
  verifyStatus: InvoiceVerifyStatus
  attachments: Array<UploadedFileRecord>
  notes: string
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
}

export interface InvoiceSummary {
  totalCount: number
  totalExclTax: number
  totalTax: number
  totalAmount: number
  pendingInvoiceTotal: number
}

export type ThreeWayMatchStatus =
  | 'pending'
  | 'partial'
  | 'matched'
  | 'over_invoiced'

export interface ThreeWayMatchSummary {
  orderedAmount: number
  receivedAmount: number
  invoicedAmount: number
  rmaDeductionAmount: number
  netPayableAmount: number
  pendingInvoiceAmount: number
  receivedPercent: number
  invoicedPercent: number
  matchStatus: ThreeWayMatchStatus
}

export interface SpendBucket {
  key: string
  label: string
  extra: string
  orderCount: number
  totalAmount: number
  sharePercent: number
}

export interface ProcurementAnalytics {
  totalPoAmount: number
  totalBidBaseline: number
  totalAwardedAmount: number
  totalSavingsAmount: number
  savingsRatePercent: number
  comparedPrCount: number
  totalInvoicedAmount: number
  totalPendingInvoiceAmount: number
  totalRmaDeductionAmount: number
  totalRmaCount: number
  totalApUnpaid: number
  byDepartment: Array<SpendBucket>
  bySupplier: Array<SpendBucket>
}

export interface PurchaseOrderDetail {
  order: PurchaseOrder
  items: Array<PoItem>
  receipts: Array<GoodsReceipt>
  payable: AccountPayable | null
  rmas: Array<RmaRecord>
  invoices: Array<PurchaseInvoice>
  threeWayMatch: ThreeWayMatchSummary
}

export interface PayableDetail {
  payable: AccountPayable
  payments: Array<ApPayment>
  adjustments: Array<ApAdjustment>
  rmas: Array<RmaRecord>
  invoices: Array<PurchaseInvoice>
  threeWayMatch: ThreeWayMatchSummary
}
