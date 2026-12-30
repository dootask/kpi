import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: Locale = readInitialLocale()
const listeners = new Set<(loc: Locale) => void>()

export function setAppLocale(loc: Locale): void {
  if (loc === currentLocale) return
  currentLocale = loc
  for (const fn of listeners) fn(loc)
}

const dict: Record<Locale, Record<string, string>> = {
  zh: {
    appTitle: '漏洞管理',
    tabImports: '导入中心',
    tabInstances: '漏洞实例',
    tabRemediation: '修复队列',
    tabRetests: '复测例外',
    tabTrends: '趋势设置',
    importScan: '导入扫描',
    newSystem: '新建系统',
    newPlan: '新建修复计划',
    exportCsv: '脱敏导出',
    refresh: '刷新',
    searchPlaceholder: '按实例号、规则、CVE、脱敏资产或组件过滤 ( / )',
    allSystems: '全部系统',
    allStatuses: '全部状态',
    allPriorities: '全部优先级',
    onlyOverdue: '仅看逾期',
    onlyRecurrence: '仅看复发',
    resetFilters: '重置',
    filterBtn: '筛选',
    kpiActive: '未修漏洞',
    kpiOverdue: '已逾期',
    kpiPendingRetest: '待独立复测',
    kpiRecurrence: '复发实例',
    kpiMttr: '平均修复耗时',
    kpiOnTime: '原期限准时率',
    hoursUnit: '小时',
    statusNew: '待分流',
    statusTriaged: '已分流',
    statusAssigned: '已分派',
    statusRemediating: '修复中',
    statusPendingRetest: '待复测',
    statusResolved: '已验证修复',
    statusReopened: '复发重开',
    statusFpPending: '误报待审',
    statusFalsePositive: '误报',
    statusExcPending: '豁免待审',
    statusAcceptedRisk: '风险接受',
    prioCritical: '极高',
    prioHigh: '高',
    prioMedium: '中',
    prioLow: '低',
    prioUnknown: '未知',
    colCode: '实例编号',
    colTitle: '漏洞与位置',
    colSystem: '系统 / 脱敏资产',
    colPriority: '优先级 / CVSS',
    colStatus: '状态',
    colSla: 'SLA 期限',
    colOwner: '责任人',
    colObs: '观察源',
    overdueTag: '逾期',
    cycleLabel: '周期',
    noData: '暂无符合条件的记录',
    loading: '加载中...',
    unauthorizedHint: '当前身份暂无已授权的系统范围，请联系安全管理员配置系统作用域。',
    close: '关闭',
    cancel: '取消',
    save: '保存',
    submit: '提交',
    confirm: '确认',
    preview: '预检解析',
    commitScan: '确认提交入库',
    triageAction: '分级分流',
    assignAction: '分派责任人',
    startFixAction: '开始修复',
    submitFixAction: '提交修复证据',
    verifyRetestAction: '独立复测核验',
    extendSlaAction: '批准 SLA 延期',
    requestExceptionAction: '申请误报/豁免',
    reopenAction: '复发重开',
    splitAction: '拆分误并观察',
    mergeAction: '合并实例',
    createTaskAction: '关联任务',
    approve: '批准',
    reject: '驳回',
    revoke: '撤销豁免',
    activatePlan: '激活计划',
    deleteDraft: '删除草稿',
    completeScope: '完整范围扫描',
    partialScope: '部分范围扫描',
    defensiveNotice: '纯防御性治理工作台：不内置扫描器、不抓取外部 URL、不存储利用载荷或明文密钥。',
    standaloneBanner: '当前处于独立预览模式，请从工作台应用入口打开以自动同步身份与权限。',
  },
  en: {
    appTitle: 'Vulnerability Mgmt',
    tabImports: 'Imports',
    tabInstances: 'Instances',
    tabRemediation: 'Remediation',
    tabRetests: 'Retest & Exc',
    tabTrends: 'Trends & Policy',
    importScan: 'Import Scan',
    newSystem: 'New System',
    newPlan: 'New Plan',
    exportCsv: 'Export CSV',
    refresh: 'Refresh',
    searchPlaceholder: 'Filter by code, rule, CVE, redacted asset or component ( / )',
    allSystems: 'All Systems',
    allStatuses: 'All Statuses',
    allPriorities: 'All Priorities',
    onlyOverdue: 'Overdue Only',
    onlyRecurrence: 'Recurrence',
    resetFilters: 'Reset',
    filterBtn: 'Filter',
    kpiActive: 'Active Vulns',
    kpiOverdue: 'Overdue',
    kpiPendingRetest: 'Pending Retest',
    kpiRecurrence: 'Recurred',
    kpiMttr: 'MTTR (Resolved)',
    kpiOnTime: 'Orig SLA On-Time',
    hoursUnit: 'hrs',
    statusNew: 'New',
    statusTriaged: 'Triaged',
    statusAssigned: 'Assigned',
    statusRemediating: 'Remediating',
    statusPendingRetest: 'Pending Retest',
    statusResolved: 'Resolved',
    statusReopened: 'Reopened',
    statusFpPending: 'FP Pending',
    statusFalsePositive: 'False Positive',
    statusExcPending: 'Exc Pending',
    statusAcceptedRisk: 'Accepted Risk',
    prioCritical: 'Critical',
    prioHigh: 'High',
    prioMedium: 'Medium',
    prioLow: 'Low',
    prioUnknown: 'Unknown',
    colCode: 'Instance',
    colTitle: 'Finding & Location',
    colSystem: 'System / Asset',
    colPriority: 'Priority / CVSS',
    colStatus: 'Status',
    colSla: 'SLA Due',
    colOwner: 'Owner',
    colObs: 'Sources',
    overdueTag: 'Overdue',
    cycleLabel: 'Cycle',
    noData: 'No matching records found',
    loading: 'Loading...',
    unauthorizedHint: 'No authorized systems are assigned to your account. Contact a security administrator to configure scope.',
    close: 'Close',
    cancel: 'Cancel',
    save: 'Save',
    submit: 'Submit',
    confirm: 'Confirm',
    preview: 'Preview & Validate',
    commitScan: 'Commit Scan Run',
    triageAction: 'Triage',
    assignAction: 'Assign Owner',
    startFixAction: 'Start Fix',
    submitFixAction: 'Submit Fix',
    verifyRetestAction: 'Verify Retest',
    extendSlaAction: 'Approve SLA Extension',
    requestExceptionAction: 'Request Exception',
    reopenAction: 'Reopen Cycle',
    splitAction: 'Split Observations',
    mergeAction: 'Merge Instances',
    createTaskAction: 'Link Task',
    approve: 'Approve',
    reject: 'Reject',
    revoke: 'Revoke',
    activatePlan: 'Activate Plan',
    deleteDraft: 'Delete Draft',
    completeScope: 'Complete Scope',
    partialScope: 'Partial Scope',
    defensiveNotice: 'Defensive governance workbench only: no built-in scanner, zero remote URL fetching, no exploits or secrets stored.',
    standaloneBanner: 'Running in standalone preview mode. Open from the workspace launcher for authenticated identity.',
  },
}

const I18nContext = createContext<{
  locale: Locale
  t: (key: string) => string
}>({
  locale: currentLocale,
  t: (k) => dict[currentLocale][k] ?? k,
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)
  useEffect(() => {
    const fn = (next: Locale) => setLocale(next)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])
  const t = (key: string) => dict[locale][key] ?? dict.zh[key] ?? key
  return (
    <I18nContext.Provider value={{ locale, t }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n() {
  return useContext(I18nContext)
}
