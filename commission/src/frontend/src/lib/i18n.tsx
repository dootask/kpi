import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type AppLocale = 'zh' | 'en'

export function normalizeLocale(raw?: string | null): AppLocale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function detectInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: AppLocale = detectInitialLocale()
const listeners = new Set<() => void>()

export function setAppLocale(next: AppLocale): void {
  if (next === currentLocale) return
  currentLocale = next
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  }
  for (const l of listeners) l()
}

const dict = {
  zh: {
    appTitle: '销售提成',
    tabMine: '我的提成',
    tabSales: '业绩明细',
    tabPlans: '方案试算',
    tabSettlement: '结算与异议',
    tabAnalytics: '分析',
    period: '结算期',
    recalculate: '重算本期',
    recalcDone: '已重算本期未锁提成结算单',
    loading: '加载中…',
    noData: '暂无记录',
    cancel: '取消',
    save: '保存',
    confirm: '确认',
    submit: '提交',
    close: '关闭',
    searchPlaceholder: '搜索订单号、客户、部门…',
    filterAll: '全部',
    reset: '重置',

    // KPIs
    kpiNetPayable: '本期净可结提成',
    kpiEstimated: '未回款预估提成',
    kpiClawback: '跨期退款冲回',
    kpiBase: '个人计提基数',
    kpiTeamNet: '团队本期实发净额',
    kpiLocked: '已锁结算单',
    kpiOpenAppeals: '待处理异议',
    kpiExceptions: '异常待补齐订单',

    // My Earnings
    myStatement: '我的本期结算单',
    confirmStatement: '确认对单',
    confirmStatementTitle: '确认本期提成对单',
    confirmStatementBody: '确认后结算单将流转至主管审批（如有争议明细将自动冻结单列，无争议部分先行结算）。确认继续？',
    printMyStatement: 'A4 打印个人明细',
    submitAppeal: '发起异议',
    explainFormula: '公式与档位',
    stageEstimated: '预估',
    stagePayable: '可结',
    stageFrozen: '冻结',
    kindCommission: '业绩提成',
    kindClawback: '跨期冲回',
    kindAdjustment: '异议调整',

    // Statement statuses
    st_draft: '试算中',
    st_pending_confirm: '待确认',
    st_disputed: '争议中',
    st_confirmed: '已确认',
    st_approved: '主管已批',
    st_locked: '财务已锁',
    st_exported: '已导工资条',
    st_paid: '发放已核',

    // Sales & Splits
    newOrder: '录入业绩',
    importCsv: 'CSV 导入',
    exceptionQueue: '异常队列',
    normalOrders: '正常订单',
    editSplits: '调整分摊',
    addReceiptRefund: '回款 / 退款',
    splitsSumHint: '多人分摊基点总和必须严格等于 10000（100%），尾分按最大余数法 + 固定人员序分配',
    missingOwner: '缺归属人',
    missingCost: '缺成本',

    // Plans & Simulation
    newPlan: '新建方案',
    cloneVersion: '复制新版本',
    editPlan: '编辑方案',
    basisDeal: '按成交',
    basisInvoice: '按开票',
    basisReceipt: '按回款',
    modeProgressive: '阶梯累进',
    modeCliff: '全额跳档',
    splitPersonal: '个人累计阶梯',
    splitDealPool: '先算单笔池再分',
    statusActive: '生效中',
    statusDraft: '草稿',
    statusArchived: '已停用',
    simulateTitle: '历史数据方案差异试算',
    planA: '基准方案 A',
    planB: '对比方案 B',
    runSimulation: '运行对比试算',
    tierCurveTitle: '阶梯提成曲线对比',

    // Settlement & Appeals
    statementsSection: '结算单流转',
    appealsSection: '异议与裁决',
    approveBtn: '主管审批',
    lockBtn: '财务锁单',
    lockTitle: '财务复核锁单确认',
    lockBody: '锁单后将永久冻结该结算单的方案快照与全部提成明细，后续修改提成方案绝不会改变历史已锁结果。确认锁单？',
    exportPayroll: '导出工资条 CSV',
    recordPayout: '登记发放回执',
    resolveAppeal: '裁决异议',
    convertToTask: '转项目任务',
    taskConverted: '已转任务',
    appealOpen: '待复核',
    appealResolved: '已调差结案',
    appealRejected: '已驳回',

    // Analytics
    byCategory: '按产品品类提成率',
    byDepartment: '按部门提成率',
    pendingClawbacks: '待追回 / 负数结转余额',
    auditTrail: '关键操作审计记录',
    effectiveRate: '综合提成率',
  },
  en: {
    appTitle: 'Sales Commission',
    tabMine: 'My Earnings',
    tabSales: 'Sales & Splits',
    tabPlans: 'Plans & Sim',
    tabSettlement: 'Settlement',
    tabAnalytics: 'Analytics',
    period: 'Period',
    recalculate: 'Recalculate',
    recalcDone: 'Recalculated unlocked statements for this period',
    loading: 'Loading…',
    noData: 'No records found',
    cancel: 'Cancel',
    save: 'Save',
    confirm: 'Confirm',
    submit: 'Submit',
    close: 'Close',
    searchPlaceholder: 'Search order no, customer, department…',
    filterAll: 'All',
    reset: 'Reset',

    kpiNetPayable: 'Net Payable',
    kpiEstimated: 'Estimated Pending',
    kpiClawback: 'Cross-Period Clawback',
    kpiBase: 'Commissionable Base',
    kpiTeamNet: 'Team Net Payable',
    kpiLocked: 'Locked Statements',
    kpiOpenAppeals: 'Open Disputes',
    kpiExceptions: 'Exception Orders',

    myStatement: 'My Period Statement',
    confirmStatement: 'Confirm Statement',
    confirmStatementTitle: 'Confirm Commission Statement',
    confirmStatementBody: 'Confirming forwards your statement to supervisor approval. Any disputed lines remain frozen separately while undisputed lines settle first. Continue?',
    printMyStatement: 'Print A4 Statement',
    submitAppeal: 'Raise Dispute',
    explainFormula: 'Formula & Tier',
    stageEstimated: 'Estimated',
    stagePayable: 'Payable',
    stageFrozen: 'Frozen',
    kindCommission: 'Commission',
    kindClawback: 'Clawback',
    kindAdjustment: 'Adjustment',

    st_draft: 'Draft',
    st_pending_confirm: 'Pending Confirm',
    st_disputed: 'Disputed',
    st_confirmed: 'Confirmed',
    st_approved: 'Approved',
    st_locked: 'Locked',
    st_exported: 'Exported',
    st_paid: 'Paid',

    newOrder: 'New Order',
    importCsv: 'Import CSV',
    exceptionQueue: 'Exceptions',
    normalOrders: 'Normal',
    editSplits: 'Edit Splits',
    addReceiptRefund: 'Receipt / Refund',
    splitsSumHint: 'Split basis points must sum strictly to 10000 (100%). Remainder cents use Largest Remainder + fixed user order.',
    missingOwner: 'Missing Owner',
    missingCost: 'Missing Cost',

    newPlan: 'New Plan',
    cloneVersion: 'Clone Version',
    editPlan: 'Edit Plan',
    basisDeal: 'Deal Basis',
    basisInvoice: 'Invoice Basis',
    basisReceipt: 'Receipt Basis',
    modeProgressive: 'Progressive',
    modeCliff: 'Retroactive Cliff',
    splitPersonal: 'Personal Cumulative',
    splitDealPool: 'Deal Pool Split',
    statusActive: 'Active',
    statusDraft: 'Draft',
    statusArchived: 'Archived',
    simulateTitle: 'Historical Plan Comparison Simulator',
    planA: 'Baseline Plan A',
    planB: 'Candidate Plan B',
    runSimulation: 'Run Simulation',
    tierCurveTitle: 'Tiered Commission Curve',

    statementsSection: 'Settlement Workflow',
    appealsSection: 'Disputes & Rulings',
    approveBtn: 'Approve',
    lockBtn: 'Finance Lock',
    lockTitle: 'Confirm Financial Lock',
    lockBody: 'Locking permanently freezes the plan snapshot and earning entries. Future plan edits will never alter locked history. Proceed?',
    exportPayroll: 'Export Payroll CSV',
    recordPayout: 'Record Payout',
    resolveAppeal: 'Resolve Dispute',
    convertToTask: 'Create Task',
    taskConverted: 'Task Linked',
    appealOpen: 'Open',
    appealResolved: 'Adjusted',
    appealRejected: 'Rejected',

    byCategory: 'Commission Rate by Category',
    byDepartment: 'Commission Rate by Department',
    pendingClawbacks: 'Pending Clawback / Carry-Forward',
    auditTrail: 'Audit Trail',
    effectiveRate: 'Effective Rate',
  },
} as const

export type TranslationKey = keyof (typeof dict)['zh']

interface LocaleContextValue {
  locale: AppLocale
  t: (key: TranslationKey) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  t: (k) => dict.zh[k],
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>(currentLocale)

  useEffect(() => {
    const sync = () => setLocale(currentLocale)
    listeners.add(sync)
    return () => {
      listeners.delete(sync)
    }
  }, [])

  const t = (key: TranslationKey) => dict[locale][key]
  return createElement(LocaleContext.Provider, { value: { locale, t } }, children)
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
