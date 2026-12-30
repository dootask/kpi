import {
  createContext,
  createElement,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react'

export type Locale = 'zh' | 'en'

let currentLocale: Locale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang') || ''
  if (qp.toLowerCase().startsWith('en')) return 'en'
  if (qp.toLowerCase().startsWith('zh')) return 'zh'
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
})()

const listeners = new Set<() => void>()

export function setAppLocale(lang: string): void {
  const next: Locale = lang.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  if (next === currentLocale) return
  currentLocale = next
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn()
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

function getSnapshot(): Locale {
  return currentLocale
}

const zh = {
  app: {
    title: '质量闭环',
    subtitle: '不合格品与 CAPA 闭环工作台',
    newCase: '登记问题',
    newCaseShort: '新建',
    importCsv: 'CSV 导入',
    exportCapa: '导出 CAPA',
    exportAudit: '审计证据包',
    refresh: '刷新',
    authHint: '请从工作台应用入口打开以自动完成身份鉴权。',
    loading: '加载中…',
  },
  tabs: {
    cases: '问题单',
    capa: '遏制与CAPA',
    metrics: '质量看板',
    policies: '策略与导入',
  },
  kpi: {
    openCases: '进行中问题',
    highRisk: 'S1/S2 高风险',
    quarantined: '当前隔离件数',
    slaEscalated: 'SLA 超期升级',
    openCapa: '待办 CAPA',
    closedCases: '已闭环单数',
  },
  status: {
    all: '全部状态',
    open: '未关闭',
    new: '新建待分诊',
    triaged: '已分诊',
    contained: '已遏制',
    investigating: '根因调查',
    actioning: 'CAPA 行动',
    verifying: '效果验证',
    closed: '已关闭',
    rejected: '已驳回',
    reopened: '已重开',
  },
  severity: {
    all: '全部严重度',
    S1: 'S1 致命/停线',
    S2: 'S2 严重',
    S3: 'S3 一般',
    S4: 'S4 轻微',
  },
  source: {
    all: '全部来源',
    inspect: '质量检验',
    complaint: '客户投诉',
    audit: '体系审核',
    supplier: '供应商异常',
    manual: '现场手工',
  },
  capaType: {
    corrective: '纠正措施',
    preventive: '预防措施',
    doc_change: '文件变更',
    training: '培训赋能',
  },
  capaStatus: {
    open: '待执行',
    in_progress: '执行中',
    completed: '已完成',
    cancelled: '已取消',
  },
  containmentType: {
    freeze_lot: '批次冻结',
    hold_release: '暂停放行',
    quarantine_wip: '在制隔离',
    sort_inspect: '全检分选',
  },
  containmentStatus: {
    active: '隔离中',
    partially_released: '部分放行',
    released: '已解除',
  },
  verifyStatus: {
    planned: '待抽样',
    passed: '验证通过',
    failed: '未通过（已退回）',
  },
  filter: {
    searchPlaceholder: '按单号 / 标题 / 料号 / 批次 / 责任人筛选 (按 / 聚焦)',
    reset: '重置筛选',
    moreFilters: '筛选',
    apply: '应用',
    empty: '当前筛选条件下暂无质量问题单',
  },
  table: {
    caseNo: '单号',
    title: '问题与产品批次',
    severity: '严重度',
    status: '阶段',
    source: '来源',
    owner: '责任人',
    quarantine: '在隔离',
    capa: 'CAPA',
    dueDate: '截止日',
  },
  detail: {
    overview: '概览与分诊',
    containment: '遏制隔离',
    rootCause: '根因证据',
    capa: 'CAPA 行动',
    verification: '效果验证',
    audit: '附件与审计',
    triageAction: '更新分诊 / 定级',
    downgradeHint: '严重度降级须填写独立降级理由并由非发起人质量复核',
    addContainment: '新增遏制范围',
    releaseAction: '解除 / 报废隔离',
    addRootCause: '新增根因分析',
    addCapa: '新增 CAPA 行动',
    completeCapa: '标记完成',
    createPlan: '制定验证计划',
    recordVerify: '录入验证结果',
    closeCase: '复核关闭',
    reopenCase: '重开问题',
    rejectCase: '驳回关闭',
    selfCloseWarn: '您是该问题发起人，按质量规范不可自审关闭，请由独立质量复核人操作。',
    uploadAttachment: '上传证据附件',
    addComment: '发表协作备注',
    submit: '提交',
    save: '保存',
    cancel: '取消',
    confirm: '确认',
  },
  metrics: {
    onTimeClose: '按期关闭率',
    repeatRate: '重复/重开率',
    verifyFailRate: '验证失败率',
    agingTitle: '开放问题龄期分布',
    bySeverity: '按严重度统计',
    bySource: '按问题来源统计',
    bySupplier: '按供应商统计',
    byDept: '按责任部门统计',
  },
  policies: {
    slaTitle: '分级 SLA 升级策略',
    runSlaCheck: '立即执行 SLA 超期扫描',
    outboxTitle: '事务事件发件箱（Outbox）',
    retry: '重试投递',
    importTitle: 'CSV 批量导入问题单',
    importDesc: '支持 UTF-8 / BOM / GBK 编码，自动预览校验、按来源键去重并下载错误行 CSV。',
    openImport: '打开 CSV 导入向导',
  },
  common: {
    cancel: '取消',
    confirm: '确认',
    close: '关闭',
    pickUser: '从组织架构选择',
    units: '件',
    days: '天',
    hours: '小时',
    noData: '暂无记录',
  },
}

type Dict = typeof zh

const en: Dict = {
  app: {
    title: 'Quality Management',
    subtitle: 'Nonconformance & CAPA Closed-Loop Workbench',
    newCase: 'New Case',
    newCaseShort: 'New',
    importCsv: 'CSV Import',
    exportCapa: 'Export CAPA',
    exportAudit: 'Audit Pack',
    refresh: 'Refresh',
    authHint: 'Open this app from the workspace launcher for automatic authentication.',
    loading: 'Loading…',
  },
  tabs: {
    cases: 'Cases',
    capa: 'Containment & CAPA',
    metrics: 'Metrics',
    policies: 'SLA & Import',
  },
  kpi: {
    openCases: 'Open Cases',
    highRisk: 'S1/S2 High Risk',
    quarantined: 'Quarantined Units',
    slaEscalated: 'SLA Escalated',
    openCapa: 'Open CAPA',
    closedCases: 'Closed Cases',
  },
  status: {
    all: 'All Status',
    open: 'Open Only',
    new: 'New',
    triaged: 'Triaged',
    contained: 'Contained',
    investigating: 'Investigating',
    actioning: 'CAPA Actioning',
    verifying: 'Verifying',
    closed: 'Closed',
    rejected: 'Rejected',
    reopened: 'Reopened',
  },
  severity: {
    all: 'All Severity',
    S1: 'S1 Critical',
    S2: 'S2 Major',
    S3: 'S3 Moderate',
    S4: 'S4 Minor',
  },
  source: {
    all: 'All Sources',
    inspect: 'Inspection',
    complaint: 'Customer Complaint',
    audit: 'Audit Finding',
    supplier: 'Supplier Quality',
    manual: 'Manual Report',
  },
  capaType: {
    corrective: 'Corrective',
    preventive: 'Preventive',
    doc_change: 'Doc Change',
    training: 'Training',
  },
  capaStatus: {
    open: 'Open',
    in_progress: 'In Progress',
    completed: 'Completed',
    cancelled: 'Cancelled',
  },
  containmentType: {
    freeze_lot: 'Freeze Lot',
    hold_release: 'Hold Release',
    quarantine_wip: 'Quarantine WIP',
    sort_inspect: '100% Sort',
  },
  containmentStatus: {
    active: 'Active',
    partially_released: 'Partially Released',
    released: 'Released',
  },
  verifyStatus: {
    planned: 'Planned',
    passed: 'Passed',
    failed: 'Failed (Reverted)',
  },
  filter: {
    searchPlaceholder: 'Filter by case no, title, product, lot, owner (press /)',
    reset: 'Reset',
    moreFilters: 'Filters',
    apply: 'Apply',
    empty: 'No quality cases match the current filters',
  },
  table: {
    caseNo: 'Case No',
    title: 'Issue & Lot Context',
    severity: 'Severity',
    status: 'Stage',
    source: 'Source',
    owner: 'Owner',
    quarantine: 'Isolated',
    capa: 'CAPA',
    dueDate: 'Due Date',
  },
  detail: {
    overview: 'Overview',
    containment: 'Containment',
    rootCause: 'Root Cause',
    capa: 'CAPA',
    verification: 'Verification',
    audit: 'Evidence & Audit',
    triageAction: 'Update Triage / Severity',
    downgradeHint: 'Severity downgrade requires an independent reason and reviewer distinct from reporter',
    addContainment: 'Add Containment Scope',
    releaseAction: 'Release / Scrap',
    addRootCause: 'Add Root Cause',
    addCapa: 'Add CAPA Action',
    completeCapa: 'Complete',
    createPlan: 'Create Verification Plan',
    recordVerify: 'Record Result',
    closeCase: 'Close Case',
    reopenCase: 'Reopen Case',
    rejectCase: 'Reject Case',
    selfCloseWarn: 'Reporters cannot self-review and close their own quality case.',
    uploadAttachment: 'Upload Evidence',
    addComment: 'Add Comment',
    submit: 'Submit',
    save: 'Save',
    cancel: 'Cancel',
    confirm: 'Confirm',
  },
  metrics: {
    onTimeClose: 'On-Time Closure Rate',
    repeatRate: 'Recurrence / Reopen Rate',
    verifyFailRate: 'Verification Failure Rate',
    agingTitle: 'Open Case Aging Buckets',
    bySeverity: 'By Severity',
    bySource: 'By Source',
    bySupplier: 'By Supplier',
    byDept: 'By Department',
  },
  policies: {
    slaTitle: 'Severity SLA Escalation Policies',
    runSlaCheck: 'Run SLA Escalation Check',
    outboxTitle: 'Transactional Event Outbox',
    retry: 'Retry',
    importTitle: 'CSV Batch Case Import',
    importDesc: 'Supports UTF-8/BOM/GBK with live preview, source-key deduplication, and downloadable error CSV.',
    openImport: 'Open CSV Import Wizard',
  },
  common: {
    cancel: 'Cancel',
    confirm: 'Confirm',
    close: 'Close',
    pickUser: 'Select Member',
    units: 'pcs',
    days: 'd',
    hours: 'h',
    noData: 'No records yet',
  },
}

const I18nContext = createContext<{ locale: Locale; t: Dict }>({
  locale: 'zh',
  t: zh,
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const value = { locale, t: locale === 'en' ? en : zh }
  return createElement(I18nContext.Provider, { value }, children)
}

export function useI18n() {
  return useContext(I18nContext)
}
