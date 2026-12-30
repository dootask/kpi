import { createContext, useContext, useSyncExternalStore } from 'react'

export type Locale = 'zh' | 'en'

const zhDict = {
  appName: '外勤服务',
  tabOrders: '工单调度',
  tabSchedule: '外勤日程',
  tabSla: 'SLA 看板',
  tabReports: '服务报告',
  newOrder: '新建工单',
  newOrderShort: '建单',
  importCsv: 'CSV 导入',
  exportCsv: '导出 CSV',
  offlineQueue: '离线队列',
  refresh: '刷新',
  resetFilters: '重置筛选',
  allStatuses: '全部状态',
  allTypes: '全部类型',
  filterCustomer: '客户 (/)',
  filterSite: '站点',
  filterSkill: '技能',
  kpiTotal: '工单总数',
  kpiInProgress: '外勤进行中',
  kpiOverdue: 'SLA 逾期预警',
  kpiPendingExtra: '待审超额材料',
  colOrderNo: '工单 / 设备',
  colCustomerSite: '客户与站点',
  colTypePriority: '类型 / 优先级',
  colTech: '主执行技师',
  colStatus: '当前状态',
  colSla: 'SLA 时限',
  colActions: '操作',
  viewDetail: '详情',
  noOrders: '当前筛选条件下暂无外勤工单',
  standaloneHint: '请在工作台内打开以获得完整组织架构身份鉴权与宿主交互能力',
  status_draft: '草稿',
  status_assigned: '已分派',
  status_en_route: '出发中',
  status_on_site: '已到场',
  status_working: '作业中',
  status_pending_customer: '待客户确认',
  status_completed: '已完工',
  status_cancelled: '已取消',
  status_revisit_required: '需返工',
  type_install: '安装',
  type_inspect: '巡检',
  type_repair: '维修',
  type_followup: '回访',
  prio_low: '低',
  prio_normal: '常规',
  prio_high: '高',
  prio_urgent: '紧急',
  trust_high: '高可信 GPS',
  trust_low: '低可信兜底',
  trust_none: '未签到',
  departAction: '出发打卡',
  arriveAction: '到场签到',
  checklistAction: '检查清单',
  materialsAction: '材料消耗',
  signoffAction: '客户签字',
  completeAction: '在线完工',
  revisitAction: '生成返工',
  reassignAction: '派工 / 改派',
  cancelAction: '取消工单',
  shareAction: '客户分享',
  followupTaskAction: '创建宿主跟进任务',
  save: '保存',
  cancel: '取消',
  confirm: '确认',
  close: '关闭',
  submit: '提交',
  loading: '加载中…',
  slaFirstResponse: '平均首次响应',
  slaArrival: '平均到场耗时',
  slaResolution: '平均修复时长',
  slaFirstFix: '一次修复率',
  slaRepeatRate: '重复上门率',
  slaCompliance: 'SLA 达成率',
  minutes: '分钟',
  overdueListTitle: 'SLA 逾期与升级监控',
  noOverdue: '当前无逾期工单，SLA 履约状态良好',
  muteSla: '静默 4 小时',
  mutedTag: '已静默',
  reviseReport: '出具修订版',
  downloadPdf: '下载 PDF',
  reportSuperseded: '已替代',
  reportSigned: '已签发',
  reportDraft: '草稿',
  approveExtra: '批准追加',
  rejectExtra: '驳回追加',
  materialFormula: '守恒核验：授权 + 已批追加 = 已用 + 退回 + 剩余',
  queueOffline: '加入离线队列',
  syncNow: '立即按流水号同步',
  publicTitle: '客户服务进度与报告副本',
  publicScopeNote: '仅展示当前授权工单与服务报告副本，不含其他客户或站点数据。',
  aiDraftBtn: 'AI 生成检查清单草稿',
} as const

type DictKey = keyof typeof zhDict

const enDict: Record<DictKey, string> = {
  appName: 'Field Service',
  tabOrders: 'Dispatch',
  tabSchedule: 'Schedule',
  tabSla: 'SLA Metrics',
  tabReports: 'Reports',
  newOrder: 'New Order',
  newOrderShort: 'New',
  importCsv: 'Import CSV',
  exportCsv: 'Export CSV',
  offlineQueue: 'Offline Queue',
  refresh: 'Refresh',
  resetFilters: 'Reset',
  allStatuses: 'All Statuses',
  allTypes: 'All Types',
  filterCustomer: 'Customer (/)',
  filterSite: 'Site',
  filterSkill: 'Skill',
  kpiTotal: 'Total Orders',
  kpiInProgress: 'Active Field',
  kpiOverdue: 'SLA Overdue',
  kpiPendingExtra: 'Pending Materials',
  colOrderNo: 'Order / Equipment',
  colCustomerSite: 'Customer & Site',
  colTypePriority: 'Type / Priority',
  colTech: 'Technician',
  colStatus: 'Status',
  colSla: 'SLA Due',
  colActions: 'Actions',
  viewDetail: 'Details',
  noOrders: 'No service orders match the current filters',
  standaloneHint: 'Open inside the workspace host for authenticated directory & native capabilities',
  status_draft: 'Draft',
  status_assigned: 'Assigned',
  status_en_route: 'En Route',
  status_on_site: 'On Site',
  status_working: 'Working',
  status_pending_customer: 'Pending Customer',
  status_completed: 'Completed',
  status_cancelled: 'Cancelled',
  status_revisit_required: 'Revisit Required',
  type_install: 'Install',
  type_inspect: 'Inspect',
  type_repair: 'Repair',
  type_followup: 'Follow-up',
  prio_low: 'Low',
  prio_normal: 'Normal',
  prio_high: 'High',
  prio_urgent: 'Urgent',
  trust_high: 'High-Trust GPS',
  trust_low: 'Low-Trust Fallback',
  trust_none: 'Not Checked In',
  departAction: 'Depart',
  arriveAction: 'Arrive',
  checklistAction: 'Checklist',
  materialsAction: 'Materials',
  signoffAction: 'Customer Sign-off',
  completeAction: 'Complete Online',
  revisitAction: 'Create Revisit',
  reassignAction: 'Assign / Reassign',
  cancelAction: 'Cancel Order',
  shareAction: 'Customer Share',
  followupTaskAction: 'Add Follow-up Task',
  save: 'Save',
  cancel: 'Cancel',
  confirm: 'Confirm',
  close: 'Close',
  submit: 'Submit',
  loading: 'Loading…',
  slaFirstResponse: 'Avg First Response',
  slaArrival: 'Avg On-Site Arrival',
  slaResolution: 'Avg Resolution',
  slaFirstFix: 'First-Time Fix Rate',
  slaRepeatRate: 'Repeat Visit Rate',
  slaCompliance: 'SLA Compliance',
  minutes: 'min',
  overdueListTitle: 'Overdue SLA & Escalations',
  noOverdue: 'No overdue service orders right now',
  muteSla: 'Mute 4h',
  mutedTag: 'Muted',
  reviseReport: 'Issue Revision',
  downloadPdf: 'Download PDF',
  reportSuperseded: 'Superseded',
  reportSigned: 'Signed',
  reportDraft: 'Draft',
  approveExtra: 'Approve Extra',
  rejectExtra: 'Reject',
  materialFormula: 'Conservation: Authorized + Approved Extra = Used + Returned + Remaining',
  queueOffline: 'Queue Offline',
  syncNow: 'Sync by Sequence',
  publicTitle: 'Customer Service Status & Report Copy',
  publicScopeNote: 'Scoped strictly to this authorized order and its service report copies.',
  aiDraftBtn: 'AI Draft Checklist',
}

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
const listeners = new Set<() => void>()

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const fn of listeners) fn()
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

function getSnapshot(): Locale {
  return currentLocale
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function useT() {
  const locale = useLocale()
  const dict = locale === 'zh' ? zhDict : enDict
  return {
    locale,
    t: (key: DictKey) => dict[key] ?? key,
  }
}

export const LocaleContext = createContext<Locale>('zh')
export function useLocaleContext(): Locale {
  return useContext(LocaleContext)
}

export function formatTimeInZone(iso?: string | null, tz?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  try {
    return new Intl.DateTimeFormat(currentLocale === 'zh' ? 'zh-CN' : 'en-US', {
      timeZone: tz || 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d)
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ')
  }
}
