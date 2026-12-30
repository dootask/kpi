export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface GroupLite {
  dialogId: number
  name: string
}

export interface AppSettings {
  alertDialogId: number
  alertDialogName: string
}

export interface MeResponse {
  user: UserLite & { isAdmin: boolean }
  isAdmin: boolean
  lowStockCount: number
  settings: AppSettings
  version: string
}

export interface Warehouse {
  id: string
  code: string
  name: string
  location: string
  managerId: number
  managerName: string
  remark: string
  isActive: boolean
  skuCount: number
  totalQty: number
  totalValue: number
  createdAt: number
  updatedAt: number
}

export type PartnerType = 'supplier' | 'customer' | 'both'

export interface Partner {
  id: string
  partnerType: PartnerType
  code: string
  name: string
  contactName: string
  phone: string
  email: string
  paymentTerms: string
  address: string
  remark: string
  totalTradeAmount: number
  orderCount: number
  createdAt: number
  updatedAt: number
}

export interface WarehouseStockItem {
  warehouseId: string
  warehouseCode: string
  warehouseName: string
  quantity: number
  stockValue: number
}

export interface Sku {
  id: string
  skuCode: string
  name: string
  spec: string
  category: string
  unit: string
  minStock: number
  maxStock: number
  refPurchasePrice: number
  refSalePrice: number
  avgCost: number
  barcode: string
  remark: string
  isActive: boolean
  totalStock: number
  stockValue: number
  isLowStock: boolean
  isOverStock: boolean
  warehouseStocks: Array<WarehouseStockItem>
  createdAt: number
  updatedAt: number
}

export type OrderType = 'purchase_in' | 'sale_out' | 'transfer' | 'stocktake'

export type LedgerType =
  | 'purchase_in'
  | 'sale_out'
  | 'transfer_out'
  | 'transfer_in'
  | 'stocktake_gain'
  | 'stocktake_loss'

export interface StockOrderItem {
  id: string
  orderId: string
  skuId: string
  skuCode: string
  skuName: string
  unit: string
  quantity: number
  systemQty: number
  actualQty: number
  diffQty: number
  unitPrice: number
  costPrice: number
  lineAmount: number
  lineCost: number
  lineProfit: number
  remark: string
}

export interface StockOrder {
  id: string
  orderNo: string
  orderType: OrderType
  warehouseId: string
  warehouseName: string
  targetWarehouseId: string
  targetWarehouseName: string
  partnerId: string
  partnerName: string
  recipientId: number
  recipientName: string
  operatorId: number
  operatorName: string
  bizDate: string
  totalQty: number
  totalAmount: number
  totalCost: number
  totalProfit: number
  profitMargin: number
  itemCount: number
  remark: string
  items: Array<StockOrderItem>
  createdAt: number
}

export interface StockLedgerEntry {
  id: string
  orderId: string
  orderNo: string
  orderType: LedgerType
  skuId: string
  skuCode: string
  skuName: string
  unit: string
  warehouseId: string
  warehouseName: string
  beforeQty: number
  deltaQty: number
  afterQty: number
  unitCost: number
  unitPrice: number
  amount: number
  profit: number
  partnerName: string
  operatorId: number
  operatorName: string
  bizDate: string
  remark: string
  createdAt: number
}

export interface DailyTrendPoint {
  date: string
  inboundQty: number
  outboundQty: number
  inboundAmount: number
  outboundAmount: number
  grossProfit: number
}

export interface SkuProfitSummary {
  skuId: string
  skuCode: string
  skuName: string
  category: string
  unit: string
  soldQty: number
  salesRevenue: number
  salesCost: number
  grossProfit: number
  profitMargin: number
}

export interface SlowMovingItem {
  skuId: string
  skuCode: string
  skuName: string
  category: string
  unit: string
  totalStock: number
  stockValue: number
  outbound30d: number
  lastOutboundDate: string
}

export interface CategorySummary {
  category: string
  skuCount: number
  totalQty: number
  totalValue: number
}

export interface DashboardData {
  days: number
  totalStockValue: number
  totalSkuCount: number
  totalStockQty: number
  lowStockCount: number
  overStockCount: number
  periodInboundAmount: number
  periodOutboundAmount: number
  periodGrossProfit: number
  periodProfitMargin: number
  totalOrdersCount: number
  trend: Array<DailyTrendPoint>
  lowStockSkus: Array<Sku>
  slowMovingSkus: Array<SlowMovingItem>
  skuProfits: Array<SkuProfitSummary>
  warehouseSummary: Array<Warehouse>
  categorySummary: Array<CategorySummary>
}

export interface AlertLog {
  id: string
  dialogId: number
  skuCount: number
  summary: string
  triggeredBy: number
  triggeredByName: string
  sentOk: boolean
  createdAt: number
}

export interface SkuImportRowInput {
  skuCode: string
  name: string
  spec?: string
  category?: string
  unit?: string
  minStock?: number
  maxStock?: number
  refPurchasePrice?: number
  refSalePrice?: number
  barcode?: string
  remark?: string
}

export interface SkuImportResult {
  imported: number
  skipped: number
  errors: Array<{ row: number; skuCode: string; message: string }>
}
