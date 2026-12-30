import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type AppLocale = 'zh' | 'en'

const ZH: Record<string, string> = {
  'app.title': '采购管理',
  'tab.requests': '请购与比价',
  'tab.requestsShort': '请购',
  'tab.orders': '采购订单',
  'tab.ordersShort': '订单',
  'tab.catalog': '物料目录',
  'tab.catalogShort': '目录',
  'tab.suppliers': '供应商库',
  'tab.suppliersShort': '供应商',
  'tab.payables': '应付台账',
  'tab.payablesShort': '应付',

  'cta.newRequest': '新建请购',
  'cta.newRequestShort': '新建',
  'cta.newSupplier': '新增供应商',
  'cta.newCatalogItem': '新增物料',
  'cta.approvalRules': '审批规则',
  'cta.export': '导出',
  'cta.exportExcel': '导出应付 Excel (.xlsx)',
  'cta.exportCsv': '导出应付 CSV (.csv)',
  'cta.exportInvoicesExcel': '导出发票台账 (.xlsx)',
  'cta.exportInvoicesCsv': '导出发票台账 (.csv)',

  'kpi.pendingPr': '待审批请购',
  'kpi.comparingPr': '比价选商中',
  'kpi.activePo': '执行中订单',
  'kpi.qcIssues': '质检异常待处理',
  'kpi.totalPoAmount': '累计采购总额',
  'kpi.apUnpaid': '应付未付余额',
  'kpi.apOverdue': '逾期应付预警',
  'kpi.suppliersActive': '合作供应商',
  'kpi.onTimeRate': '平均准时交付率',
  'kpi.qcPassRate': '平均质检合格率',
  'kpi.topTier': 'S/A 级优选',

  'pr.status.all': '全部状态',
  'pr.status.draft': '草稿',
  'pr.status.pending_approval': '待审批',
  'pr.status.comparing': '比价中',
  'pr.status.ordered': '已下单',
  'pr.status.rejected': '已驳回',

  'pr.urgency.all': '全部紧急度',
  'pr.urgency.normal': '普通',
  'pr.urgency.urgent': '加急',
  'pr.urgency.critical': '特急',

  'po.status.all': '全部状态',
  'po.status.pending_confirm': '待确认',
  'po.status.ordered': '已下单',
  'po.status.partial_received': '部分到货',
  'po.status.completed': '已验收完成',
  'po.status.cancelled': '已取消',

  'qc.status.passed': '质检合格',
  'qc.status.partial_issue': '部分异常',
  'qc.status.failed': '质检不合格',

  'ap.status.all': '全部状态',
  'ap.status.unpaid': '未付款',
  'ap.status.partial': '部分付款',
  'ap.status.paid': '已结清',
  'ap.status.overdue': '已逾期',

  'sup.category.all': '全部类目',
  'sup.category.it_hardware': 'IT 硬件设备',
  'sup.category.office': '办公行政耗材',
  'sup.category.software': '软件与云服务',
  'sup.category.marketing': '市场物料服务',
  'sup.category.industrial': '工业仪器耗材',
  'sup.category.service': '专业外包服务',

  'sup.status.all': '全部状态',
  'sup.status.active': '合作中',
  'sup.status.inactive': '已停用',

  'sup.tier.all': '全部等级',

  'pay.method.bank_transfer': '对公银行转账',
  'pay.method.check': '支票结算',
  'pay.method.corporate_card': '企业商务卡',
  'pay.method.other': '其他方式',

  'filter.searchPr': '搜索请购单号、标题、部门或请购人...',
  'filter.searchPo': '搜索订单号、供应商或部门...',
  'filter.searchSup': '搜索供应商名称、编码或联系人...',
  'filter.searchAp': '搜索应付单号、采购单号、供应商或发票号...',
  'filter.allDepartments': '全部部门',
  'filter.allSuppliers': '全部供应商',
  'filter.reset': '重置',
  'filter.more': '筛选',

  'col.prNo': '请购单号',
  'col.title': '请购标题与说明',
  'col.department': '部门 / 请购人',
  'col.neededDate': '期望交期',
  'col.estAmount': '预估金额',
  'col.quotes': '报价对比',
  'col.status': '状态',
  'col.poNo': '采购单号',
  'col.supplier': '供应商',
  'col.deliveryProgress': '到货与质检',
  'col.totalAmount': '含税总额',
  'col.expectedDate': '预计交期',
  'col.rating': '综合绩效',
  'col.terms': '结算账期',
  'col.contact': '联系人',
  'col.apNo': '应付单号',
  'col.dueDate': '应付到期日',
  'col.paidUnpaid': '已付 / 未付',
  'col.actions': '操作',

  'quote.matrixTitle': '多供应商报价对比表',
  'quote.addBtn': '录入报价',
  'quote.lowestBadge': '最低价',
  'quote.lowestTotal': '总价最低',
  'quote.winnerBadge': '已选定中标',
  'quote.selectWinner': '选定中标',
  'quote.historyRef': '历史价',
  'quote.noHistory': '暂无历史价',
  'quote.noQuotes': '尚未录入供应商报价，点击右上角「录入报价」开始多方比价',
  'quote.deliveryDays': '交期',
  'quote.daysUnit': '天',
  'quote.taxRate': '税率',
  'quote.subtotal': '未税小计',
  'quote.taxAmount': '税额',
  'quote.totalWithTax': '含税合计',
  'quote.paymentTerms': '付款条件',
  'quote.warranty': '质保条款',
  'quote.convertPo': '一键生成采购订单',

  'action.submit': '提交审批',
  'action.approve': '审批通过',
  'action.reject': '驳回',
  'action.reopen': '退回草稿',
  'action.edit': '编辑',
  'action.delete': '删除',
  'action.saveDraft': '保存草稿',
  'action.saveAndSubmit': '保存并提交审批',
  'action.save': '保存',
  'action.cancel': '取消',
  'action.collapse': '收起',
  'action.confirmPo': '确认下单',
  'action.cancelPo': '取消订单',
  'action.printPo': '打印预览',
  'action.logReceipt': '登记到货质检',
  'action.convertTask': '异常转项目任务',
  'action.taskConverted': '已转任务跟进',
  'action.recordPayment': '登记付款',
  'action.enable': '启用',
  'action.disable': '停用',

  'empty.pr': '暂无符合条件的请购单',
  'empty.po': '暂无符合条件的采购订单',
  'empty.sup': '暂无符合条件的供应商',
  'empty.ap': '暂无符合条件的应付账款记录',

  'toast.saved': '已保存',
  'toast.deleted': '已删除',
  'toast.submitted': '已提交审批',
  'toast.approved': '已审批通过，进入比价选商阶段',
  'toast.rejected': '已驳回请购单',
  'toast.quoteAdded': '已录入供应商报价',
  'toast.winnerSelected': '已选定中标供应商',
  'toast.poCreated': '采购订单及关联应付记录已生成',
  'toast.receiptCreated': '到货签收与质检记录已登记',
  'toast.paymentRecorded': '付款记录已登记并更新余额',
  'toast.taskOpened': '已打开工作台新建任务弹窗，并标记为已转任务跟进',
  'toast.taskFallback': '当前非宿主环境，已标记为已转任务状态',
  'toast.exportSuccess': '台账导出成功',
  'toast.uploadSuccess': '附件凭证上传成功',
  'toast.rmaCreated': '退换货/扣款单 (RMA) 已创建',
  'toast.rmaConfirmed': 'RMA 已确认生效，已自动冲减对应应付账款',
  'toast.rmaCompleted': 'RMA 处理已完结',
  'toast.invoiceCreated': '采购发票已登记并更新三单核销',
  'toast.approvalRulesSaved': '金额阶梯审批规则已保存',

  'rma.type.return_refund': '退货退款',
  'rma.type.price_deduction': '质量折让扣款',
  'rma.type.replacement': '换货补发',
  'rma.status.open': '待确认',
  'rma.status.confirmed': '已确认生效',
  'rma.status.completed': '已完结',

  'inv.type.vat_special': '增值税专票',
  'inv.type.vat_normal': '增值税普票',
  'inv.match.pending': '待收票',
  'inv.match.partial': '部分收票',
  'inv.match.matched': '三单匹配',
  'inv.match.over_invoiced': '超额开票',

  'step.status.waiting': '待前置',
  'step.status.pending': '待审批',
  'step.status.approved': '已通过',
  'step.status.rejected': '已驳回',

  'filter.searchCatalog': '搜索 SKU、物料品名、规格或首选供应商...',
  'empty.catalog': '暂无符合条件的目录物料',
}

const EN: Record<string, string> = {
  'app.title': 'Procurement',
  'tab.requests': 'Requests',
  'tab.requestsShort': 'PR',
  'tab.orders': 'Orders',
  'tab.ordersShort': 'PO',
  'tab.catalog': 'Catalog',
  'tab.catalogShort': 'Catalog',
  'tab.suppliers': 'Suppliers',
  'tab.suppliersShort': 'Vendors',
  'tab.payables': 'Payables',
  'tab.payablesShort': 'AP',

  'cta.newRequest': 'New Request',
  'cta.newRequestShort': 'New',
  'cta.newSupplier': 'Add Supplier',
  'cta.newCatalogItem': 'Add Item',
  'cta.approvalRules': 'Approval Rules',
  'cta.export': 'Export',
  'cta.exportExcel': 'Export AP Excel (.xlsx)',
  'cta.exportCsv': 'Export AP CSV (.csv)',
  'cta.exportInvoicesExcel': 'Export Invoices (.xlsx)',
  'cta.exportInvoicesCsv': 'Export Invoices (.csv)',

  'kpi.pendingPr': 'Pending Approval',
  'kpi.comparingPr': 'Comparing Quotes',
  'kpi.activePo': 'Active Orders',
  'kpi.qcIssues': 'Open QC Issues',
  'kpi.totalPoAmount': 'Total PO Value',
  'kpi.apUnpaid': 'AP Unpaid Balance',
  'kpi.apOverdue': 'Overdue Payables',
  'kpi.suppliersActive': 'Active Suppliers',
  'kpi.onTimeRate': 'Avg On-Time Rate',
  'kpi.qcPassRate': 'Avg QC Pass Rate',
  'kpi.topTier': 'S / A Preferred',

  'pr.status.all': 'All Statuses',
  'pr.status.draft': 'Draft',
  'pr.status.pending_approval': 'Pending Approval',
  'pr.status.comparing': 'Comparing',
  'pr.status.ordered': 'Ordered',
  'pr.status.rejected': 'Rejected',

  'pr.urgency.all': 'All Urgency',
  'pr.urgency.normal': 'Normal',
  'pr.urgency.urgent': 'Urgent',
  'pr.urgency.critical': 'Critical',

  'po.status.all': 'All Statuses',
  'po.status.pending_confirm': 'Pending Confirm',
  'po.status.ordered': 'Ordered',
  'po.status.partial_received': 'Partial Received',
  'po.status.completed': 'Completed',
  'po.status.cancelled': 'Cancelled',

  'qc.status.passed': 'QC Passed',
  'qc.status.partial_issue': 'Partial Issue',
  'qc.status.failed': 'QC Failed',

  'ap.status.all': 'All Statuses',
  'ap.status.unpaid': 'Unpaid',
  'ap.status.partial': 'Partial',
  'ap.status.paid': 'Paid',
  'ap.status.overdue': 'Overdue',

  'sup.category.all': 'All Categories',
  'sup.category.it_hardware': 'IT Hardware',
  'sup.category.office': 'Office Supplies',
  'sup.category.software': 'Software & Cloud',
  'sup.category.marketing': 'Marketing',
  'sup.category.industrial': 'Industrial & Lab',
  'sup.category.service': 'Services',

  'sup.status.all': 'All Statuses',
  'sup.status.active': 'Active',
  'sup.status.inactive': 'Inactive',

  'sup.tier.all': 'All Tiers',

  'pay.method.bank_transfer': 'Bank Transfer',
  'pay.method.check': 'Check',
  'pay.method.corporate_card': 'Corporate Card',
  'pay.method.other': 'Other',

  'filter.searchPr': 'Search PR no., title, department, or requester...',
  'filter.searchPo': 'Search PO no., supplier, or department...',
  'filter.searchSup': 'Search supplier name, code, or contact...',
  'filter.searchAp': 'Search AP no., PO no., supplier, or invoice...',
  'filter.allDepartments': 'All Departments',
  'filter.allSuppliers': 'All Suppliers',
  'filter.reset': 'Reset',
  'filter.more': 'Filters',

  'col.prNo': 'PR No.',
  'col.title': 'Request Title',
  'col.department': 'Dept / Requester',
  'col.neededDate': 'Needed By',
  'col.estAmount': 'Est. Total',
  'col.quotes': 'Quotes',
  'col.status': 'Status',
  'col.poNo': 'PO No.',
  'col.supplier': 'Supplier',
  'col.deliveryProgress': 'Delivery & QC',
  'col.totalAmount': 'Total (Incl. Tax)',
  'col.expectedDate': 'Expected Date',
  'col.rating': 'Performance',
  'col.terms': 'Settlement',
  'col.contact': 'Contact',
  'col.apNo': 'AP No.',
  'col.dueDate': 'Due Date',
  'col.paidUnpaid': 'Paid / Unpaid',
  'col.actions': 'Actions',

  'quote.matrixTitle': 'Multi-Supplier Quote Comparison Matrix',
  'quote.addBtn': 'Add Quote',
  'quote.lowestBadge': 'Lowest',
  'quote.lowestTotal': 'Lowest Total',
  'quote.winnerBadge': 'Selected Winner',
  'quote.selectWinner': 'Select Winner',
  'quote.historyRef': 'Hist.',
  'quote.noHistory': 'No history',
  'quote.noQuotes': 'No supplier quotes yet. Click "Add Quote" to start comparing bids.',
  'quote.deliveryDays': 'Lead Time',
  'quote.daysUnit': 'd',
  'quote.taxRate': 'Tax Rate',
  'quote.subtotal': 'Subtotal',
  'quote.taxAmount': 'Tax',
  'quote.totalWithTax': 'Total (Incl. Tax)',
  'quote.paymentTerms': 'Payment Terms',
  'quote.warranty': 'Warranty',
  'quote.convertPo': 'Generate PO',

  'action.submit': 'Submit',
  'action.approve': 'Approve',
  'action.reject': 'Reject',
  'action.reopen': 'Reopen Draft',
  'action.edit': 'Edit',
  'action.delete': 'Delete',
  'action.saveDraft': 'Save Draft',
  'action.saveAndSubmit': 'Save & Submit',
  'action.save': 'Save',
  'action.cancel': 'Cancel',
  'action.collapse': 'Collapse',
  'action.confirmPo': 'Confirm Order',
  'action.cancelPo': 'Cancel Order',
  'action.printPo': 'Print Preview',
  'action.logReceipt': 'Log GRN / QC',
  'action.convertTask': 'Escalate to Task',
  'action.taskConverted': 'Task Created',
  'action.recordPayment': 'Log Payment',
  'action.enable': 'Enable',
  'action.disable': 'Disable',

  'empty.pr': 'No matching purchase requests',
  'empty.po': 'No matching purchase orders',
  'empty.sup': 'No matching suppliers',
  'empty.ap': 'No matching payable records',

  'toast.saved': 'Saved',
  'toast.deleted': 'Deleted',
  'toast.submitted': 'Submitted for approval',
  'toast.approved': 'Approved — ready for quote comparison',
  'toast.rejected': 'Purchase request rejected',
  'toast.quoteAdded': 'Supplier quote added',
  'toast.winnerSelected': 'Winning supplier selected',
  'toast.poCreated': 'Purchase order & AP ledger entry created',
  'toast.receiptCreated': 'Goods receipt & QC logged',
  'toast.paymentRecorded': 'Payment recorded',
  'toast.taskOpened': 'Task modal opened and anomaly marked as escalated',
  'toast.taskFallback': 'Standalone mode: anomaly marked as escalated',
  'toast.exportSuccess': 'Export completed',
  'toast.uploadSuccess': 'Attachment uploaded',
  'toast.rmaCreated': 'RMA created',
  'toast.rmaConfirmed': 'RMA confirmed — AP balance offset applied',
  'toast.rmaCompleted': 'RMA marked as completed',
  'toast.invoiceCreated': 'Invoice registered & 3-way match updated',
  'toast.approvalRulesSaved': 'Tiered approval rules saved',

  'rma.type.return_refund': 'Return & Refund',
  'rma.type.price_deduction': 'Quality Deduction',
  'rma.type.replacement': 'Replacement',
  'rma.status.open': 'Open',
  'rma.status.confirmed': 'Confirmed',
  'rma.status.completed': 'Completed',

  'inv.type.vat_special': 'VAT Special',
  'inv.type.vat_normal': 'VAT General',
  'inv.match.pending': 'Pending Invoice',
  'inv.match.partial': 'Partial Match',
  'inv.match.matched': '3-Way Matched',
  'inv.match.over_invoiced': 'Over-Invoiced',

  'step.status.waiting': 'Queued',
  'step.status.pending': 'Pending',
  'step.status.approved': 'Approved',
  'step.status.rejected': 'Rejected',

  'filter.searchCatalog': 'Search SKU, item name, spec, or preferred supplier...',
  'empty.catalog': 'No matching catalog items',
}

export function normalizeLocale(raw?: string | null): AppLocale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: AppLocale = readInitialLocale()
const localeListeners = new Set<(loc: AppLocale) => void>()

export function setAppLocale(next: AppLocale): void {
  if (next === currentLocale) return
  currentLocale = next
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of localeListeners) fn(next)
}

interface LocaleContextValue {
  locale: AppLocale
  t: (key: string) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  t: (k) => ZH[k] ?? k,
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>(() => currentLocale)

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
    const listener = (next: AppLocale) => setLocale(next)
    localeListeners.add(listener)
    return () => {
      localeListeners.delete(listener)
    }
  }, [locale])

  const t = (key: string) => {
    const dict = locale === 'zh' ? ZH : EN
    return dict[key] ?? ZH[key] ?? key
  }

  return createElement(
    LocaleContext.Provider,
    { value: { locale, t } },
    children,
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
