import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type Locale = 'zh' | 'en'

const ZH = {
  appTitle: '进销存',
  appFullTitle: '进销存与仓库管理',
  tabDashboard: '看板',
  tabSkus: '商品',
  tabOrders: '单据',
  tabWarehouses: '仓库',
  tabPartners: '往来',
  newOrder: '新建单据',
  newOrderShort: '开单',
  exportLedger: '导出三表',
  exporting: '导出中...',
  searchPlaceholder: '搜索 SKU、名称、规格或条码...',
  orderSearchPlaceholder: '搜索单号、仓库、往来单位或备注...',
  ledgerSearchPlaceholder: '搜索单号、SKU、商品或仓库...',
  partnerSearchPlaceholder: '搜索编码、名称、联系人或电话...',
  allCategories: '全部分类',
  allWarehouses: '全部仓库',
  allStatus: '全部状态',
  statusLow: '低库存预警',
  statusNormal: '库存正常',
  statusOver: '超储提醒',
  allOrderTypes: '全部类型',
  orderPurchaseIn: '采购入库',
  orderSaleOut: '销售出库',
  orderTransfer: '跨仓调拨',
  orderStocktake: '库存盘点',
  ledgerTransferOut: '调拨出库',
  ledgerTransferIn: '调拨入库',
  ledgerStocktakeGain: '盘盈入库',
  ledgerStocktakeLoss: '盘亏出库',
  kpiStockValue: '库存总货值',
  kpiStockValueSub: '{sku} 个 SKU · 共 {qty} 件在库',
  kpiLowStock: '低库存预警',
  kpiLowStockSub: '低于安全下限 · 建议及时补货',
  kpiPeriodSales: '近 {d} 天销售出库',
  kpiPeriodInSub: '同期入库 {amt}',
  kpiGrossProfit: '近 {d} 天销售毛利',
  kpiMarginSub: '综合毛利率 {pct}%',
  trendTitle: '出入库与毛利趋势',
  days7: '近 7 天',
  days30: '近 30 天',
  inboundLabel: '入库金额',
  outboundLabel: '销售出库',
  profitLabel: '销售毛利',
  lowStockPanelTitle: '低库存预警清单',
  lowStockEmpty: '所有商品库存均高于安全下限，库存健康。',
  pushGroupAlert: '推送群预警',
  pushingAlert: '推送中...',
  createReplenishTask: '建补货任务',
  replenishNow: '采购入库',
  slowMovingTitle: '滞销与高库存排行',
  slowMovingSub: '近 30 天出库最少且占压货值较高的商品',
  outbound30d: '30日出库',
  warehouseDistTitle: '分仓库存货值分布',
  profitRankTitle: '商品销售毛利排行',
  newSku: '新增商品',
  importExcel: '导入 Excel',
  downloadTemplate: '下载导入模板',
  printBarcodes: '打印贴纸',
  printSelected: '批量打印 ({n})',
  skuCode: 'SKU 编码',
  skuName: '商品名称',
  spec: '规格型号',
  category: '分类',
  unit: '单位',
  minStock: '安全下限',
  maxStock: '安全上限',
  refPurchasePrice: '参考采购价',
  refSalePrice: '参考销售价',
  avgCost: '移动加权均价',
  totalStock: '总库存',
  stockValue: '库存货值',
  barcode: '商品条码',
  remark: '备注',
  actions: '操作',
  save: '保存',
  saving: '保存中...',
  cancel: '取消',
  confirm: '确认',
  edit: '编辑',
  delete: '删除',
  close: '关闭',
  ordersListMode: '出入库单据',
  ledgerListMode: '库存变动流水',
  warehouse: '仓库',
  sourceWarehouse: '源仓库',
  targetWarehouse: '目标仓库',
  partner: '往来单位',
  supplier: '供应商',
  customer: '客户',
  bothPartner: '供应商兼客户',
  allPartners: '全部往来',
  recipient: '领用/经手人',
  pickUser: '选择工作区成员',
  pickGroup: '选择告警群聊',
  bizDate: '业务日期',
  addLine: '添加明细行',
  availableStock: '可用库存',
  quantity: '数量',
  systemQty: '账面库存',
  actualQty: '实盘数量',
  diffQty: '盘盈/盘亏',
  unitPrice: '单价',
  costPrice: '成本均价',
  lineAmount: '金额',
  lineProfit: '预估毛利',
  submitOrder: '确认过账',
  submitting: '过账中...',
  newWarehouse: '新增仓库',
  newPartner: '新增往来单位',
  warehouseCode: '仓库编码',
  warehouseName: '仓库名称',
  location: '库位/地址',
  manager: '仓管负责人',
  partnerCode: '往来编码',
  partnerName: '单位名称',
  contactName: '联系人',
  phone: '联系电话',
  email: '电子邮箱',
  paymentTerms: '结算账期',
  address: '联系地址',
  tradeTotal: '累计交易额',
  alertSettingsTitle: '低库存预警群配置',
  alertSettingsDesc: '配置默认接收低库存补货预警卡片的群聊；可在看板一键推送。',
  alertDialogIdLabel: '告警群聊 ID',
  alertHistoryTitle: '近期预警推送记录',
  noData: '暂无相关数据',
  resetFilters: '重置筛选',
  printA4Title: 'A4 货架/商品条码贴纸批量打印',
  printCopies: '每个 SKU 打印张数',
  printNow: '立即打印 (A4)',
  beforeQty: '变动前',
  deltaQty: '变动量',
  afterQty: '变动后',
  operator: '经手人',
  orderNo: '单号',
  recentLedger: '近期库存变动流水',
  warehouseBreakdown: '各仓库实时库存分布',
}

const EN: Record<keyof typeof ZH, string> = {
  appTitle: 'Inventory',
  appFullTitle: 'Inventory & Warehouse',
  tabDashboard: 'Board',
  tabSkus: 'SKUs',
  tabOrders: 'Orders',
  tabWarehouses: 'Sites',
  tabPartners: 'CRM',
  newOrder: 'New Order',
  newOrderShort: 'Order',
  exportLedger: 'Export XLSX',
  exporting: 'Exporting...',
  searchPlaceholder: 'Search SKU, name, spec or barcode...',
  orderSearchPlaceholder: 'Search order no, warehouse, partner...',
  ledgerSearchPlaceholder: 'Search order no, SKU, warehouse...',
  partnerSearchPlaceholder: 'Search code, name, contact or phone...',
  allCategories: 'All Categories',
  allWarehouses: 'All Warehouses',
  allStatus: 'All Status',
  statusLow: 'Low Stock',
  statusNormal: 'Healthy',
  statusOver: 'Overstock',
  allOrderTypes: 'All Types',
  orderPurchaseIn: 'Purchase In',
  orderSaleOut: 'Sales Out',
  orderTransfer: 'Transfer',
  orderStocktake: 'Stocktake',
  ledgerTransferOut: 'Transfer Out',
  ledgerTransferIn: 'Transfer In',
  ledgerStocktakeGain: 'Gain Adjust',
  ledgerStocktakeLoss: 'Loss Adjust',
  kpiStockValue: 'Total Stock Value',
  kpiStockValueSub: '{sku} SKUs · {qty} units on hand',
  kpiLowStock: 'Low-Stock Alerts',
  kpiLowStockSub: 'Below safety minimum · Restock needed',
  kpiPeriodSales: '{d}d Sales Outbound',
  kpiPeriodInSub: 'Inbound {amt}',
  kpiGrossProfit: '{d}d Gross Profit',
  kpiMarginSub: 'Avg margin {pct}%',
  trendTitle: 'Inbound / Outbound & Profit Trend',
  days7: 'Last 7d',
  days30: 'Last 30d',
  inboundLabel: 'Inbound',
  outboundLabel: 'Sales Out',
  profitLabel: 'Gross Profit',
  lowStockPanelTitle: 'Low-Stock Alert List',
  lowStockEmpty: 'All SKUs are above safety thresholds.',
  pushGroupAlert: 'Push Group Alert',
  pushingAlert: 'Sending...',
  createReplenishTask: 'Add Task',
  replenishNow: 'Restock In',
  slowMovingTitle: 'Slow-Moving Stock',
  slowMovingSub: 'Lowest 30d outbound with high tied-up value',
  outbound30d: '30d Out',
  warehouseDistTitle: 'Stock Value by Warehouse',
  profitRankTitle: 'Top Gross Profit SKUs',
  newSku: 'Add SKU',
  importExcel: 'Import XLSX',
  downloadTemplate: 'Template',
  printBarcodes: 'Print Labels',
  printSelected: 'Print ({n})',
  skuCode: 'SKU Code',
  skuName: 'Product Name',
  spec: 'Specification',
  category: 'Category',
  unit: 'Unit',
  minStock: 'Min Stock',
  maxStock: 'Max Stock',
  refPurchasePrice: 'Ref Buy Price',
  refSalePrice: 'Ref Sale Price',
  avgCost: 'Moving Avg Cost',
  totalStock: 'On Hand',
  stockValue: 'Valuation',
  barcode: 'Barcode',
  remark: 'Remark',
  actions: 'Actions',
  save: 'Save',
  saving: 'Saving...',
  cancel: 'Cancel',
  confirm: 'Confirm',
  edit: 'Edit',
  delete: 'Delete',
  close: 'Close',
  ordersListMode: 'Stock Orders',
  ledgerListMode: 'Movement Ledger',
  warehouse: 'Warehouse',
  sourceWarehouse: 'From Warehouse',
  targetWarehouse: 'To Warehouse',
  partner: 'Counterparty',
  supplier: 'Supplier',
  customer: 'Customer',
  bothPartner: 'Both',
  allPartners: 'All Partners',
  recipient: 'Recipient',
  pickUser: 'Select Member',
  pickGroup: 'Select Alert Group',
  bizDate: 'Business Date',
  addLine: 'Add Line',
  availableStock: 'Available',
  quantity: 'Qty',
  systemQty: 'System Qty',
  actualQty: 'Counted Qty',
  diffQty: 'Variance',
  unitPrice: 'Unit Price',
  costPrice: 'Avg Cost',
  lineAmount: 'Amount',
  lineProfit: 'Est. Profit',
  submitOrder: 'Post Order',
  submitting: 'Posting...',
  newWarehouse: 'Add Warehouse',
  newPartner: 'Add Partner',
  warehouseCode: 'Code',
  warehouseName: 'Warehouse Name',
  location: 'Location',
  manager: 'Manager',
  partnerCode: 'Code',
  partnerName: 'Company Name',
  contactName: 'Contact',
  phone: 'Phone',
  email: 'Email',
  paymentTerms: 'Payment Terms',
  address: 'Address',
  tradeTotal: 'Total Trade',
  alertSettingsTitle: 'Low-Stock Alert Group',
  alertSettingsDesc: 'Default group chat to receive low-stock replenishment alerts.',
  alertDialogIdLabel: 'Alert Group Dialog ID',
  alertHistoryTitle: 'Recent Alert Logs',
  noData: 'No records found',
  resetFilters: 'Reset Filters',
  printA4Title: 'A4 Shelf / SKU Barcode & QR Batch Print',
  printCopies: 'Copies per SKU',
  printNow: 'Print A4 Sheet',
  beforeQty: 'Before',
  deltaQty: 'Delta',
  afterQty: 'After',
  operator: 'Operator',
  orderNo: 'Order No',
  recentLedger: 'Recent Stock Movements',
  warehouseBreakdown: 'Per-Warehouse Stock Distribution',
}

export type TranslationKey = keyof typeof ZH

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let currentLocale: Locale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
})()

const listeners = new Set<() => void>()

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const fn of listeners) fn()
}

export function getAppLocale(): Locale {
  return currentLocale
}

interface LocaleContextValue {
  locale: Locale
  setLocale: (next: Locale) => void
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  setLocale: () => {},
  t: (k) => ZH[k],
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLoc] = useState<Locale>(currentLocale)

  useEffect(() => {
    const sync = () => setLoc(currentLocale)
    listeners.add(sync)
    return () => {
      listeners.delete(sync)
    }
  }, [])

  const t = (key: TranslationKey, vars?: Record<string, string | number>) => {
    const dict = locale === 'en' ? EN : ZH
    let out = dict[key] ?? ZH[key] ?? key
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        out = out.replaceAll(`{${k}}`, String(v))
      }
    }
    return out
  }

  return createElement(
    LocaleContext.Provider,
    {
      value: {
        locale,
        setLocale: setAppLocale,
        t,
      },
    },
    children,
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}

export function formatMoney(amount: number, compact = false): string {
  const n = Number.isFinite(amount) ? amount : 0
  if (compact && Math.abs(n) >= 10000) {
    return `¥${(n / 10000).toFixed(2)}万`
  }
  return `¥${n.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function formatQty(q: number): string {
  const n = Number.isFinite(q) ? q : 0
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '')
}

export function todayIsoDate(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatTimestamp(ms: number): string {
  if (!ms || ms <= 0) return '-'
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}
