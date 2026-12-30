import { useSyncExternalStore } from 'react'

export type Locale = 'zh' | 'en'

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: Locale = detectInitialLocale()
const listeners = new Set<() => void>()

export function getAppLocale(): Locale {
  return currentLocale
}

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn()
}

export function useLocale(): Locale {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    getAppLocale,
    () => 'zh' as Locale,
  )
}

export function formatClinicDate(ymd: string, locale: Locale): string {
  if (!ymd) return '—'
  const parts = ymd.split('-').map(Number)
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return ymd
  const d = new Date(parts[0], parts[1] - 1, parts[2])
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(d)
}

export function formatClinicDateTime(iso: string, locale: Locale): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
}

const dict = {
  zh: {
    appTitle: '诊所运营',
    tabSchedule: '预约号源',
    tabQueue: '候诊分诊',
    tabEncounters: '接诊病历',
    tabMetrics: '复诊与运营',
    newAppointment: '新建预约',
    newPatient: '建档与同意',
    newSlot: '排班号源',
    csvImport: 'CSV 导入',
    waitingScreen: '候诊自助屏',
    allDepartments: '全部科室',
    allStatuses: '全部状态',
    allDates: '全部日期',
    today: '今日',
    reset: '重置',
    refresh: '刷新',
    save: '保存',
    cancel: '取消',
    close: '关闭',
    confirm: '确认',
    submit: '提交',
    loading: '加载中…',
    noData: '暂无记录',
    searchPlaceholder: '输入预约号、患者编号或手机号后四位 (按 / 聚焦)',
    rolePreview: '视图视角',
    roleAdmin: '管理员',
    roleDoctor: '医生',
    roleNurse: '护士',
    roleFrontdesk: '前台 (仅运营)',
    statusRequested: '待确认',
    statusConfirmed: '已确认',
    statusCheckedIn: '已签到',
    statusInProgress: '接诊中',
    statusCompleted: '已完成',
    statusCancelled: '已取消',
    statusNoShow: '爽约',
    statusRescheduled: '已改约',
    qWaiting: '候诊中',
    qCalled: '已叫号',
    qPassed: '已过号',
    qInConsult: '接诊中',
    qCompleted: '已离室',
    qLeft: '已离开',
    eDraft: '草稿',
    eSigned: '已签署',
    eAmended: '已修订',
    billUnbilled: '未收费(外部)',
    billPending: '待结算(外部)',
    billPaid: '已结算(外部)',
    billRefunded: '已退费(外部)',
    visitInitial: '初诊',
    visitFollowup: '复诊',
    visitAny: '初/复诊',
    triageNormal: '普通',
    triagePriority: '优先',
    triageUrgent: '加急',
    consentGranted: '已同意',
    consentRevoked: '已撤回',
    chApp: '工作台通知',
    chSms: '短信提醒',
    chPhone: '电话回访',
    chWechat: '微信消息',
    kpiUtilization: '号源利用率',
    kpiAvgWait: '平均候诊',
    kpiNoShow: '爽约率',
    kpiFollowupConv: '复诊转化',
    minutes: '分钟',
    actionConfirm: '确认预约',
    actionCheckin: '到院签到',
    actionReschedule: '改约',
    actionCancel: '取消释放号源',
    actionNoShow: '标记爽约',
    actionOpenEncounter: '打开病历',
    actionStartEncounter: '开始接诊',
    actionCall: '叫号',
    actionRecall: '过号重叫',
    actionPass: '过号',
    actionStartConsult: '入室接诊',
    actionCompleteConsult: '完成离室',
    restrictedBanner: '当前角色无病历阅读权限，仅展示脱敏运营状态与收费引用（最小可见隔离生效中）。',
    offlineDraftBanner: '检测到未同步的本地断线草稿，可一键恢复。',
    restoreDraft: '恢复本地草稿',
    discardDraft: '丢弃',
    autoSaveReady: '草稿支持自动保存与断线恢复',
    signedImmutableTip: '已签署病历不可删除或覆盖；如需更正请提交「签署修订」，保留完整版本链。',
    submitAmendment: '提交签署修订',
    signEncounter: '签署病历',
    saveDraft: '保存草稿',
    exportOps: '导出运营 CSV',
    exportClinical: '脱敏导出病历 CSV',
    standaloneNotice: '当前处于独立预览模式，请在宿主工作台打开以启用实时身份令牌。',
  },
  en: {
    appTitle: 'Clinic Operations',
    tabSchedule: 'Schedule',
    tabQueue: 'Queue',
    tabEncounters: 'Encounters',
    tabMetrics: 'Follow-ups & KPI',
    newAppointment: 'Book Visit',
    newPatient: 'Patient & Consent',
    newSlot: 'Slots & Staff',
    csvImport: 'CSV Import',
    waitingScreen: 'Waiting Screen',
    allDepartments: 'All Departments',
    allStatuses: 'All Statuses',
    allDates: 'All Dates',
    today: 'Today',
    reset: 'Reset',
    refresh: 'Refresh',
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    confirm: 'Confirm',
    submit: 'Submit',
    loading: 'Loading...',
    noData: 'No records found',
    searchPlaceholder: 'Filter by appt #, patient code, or phone last 4 (press /)',
    rolePreview: 'View Role',
    roleAdmin: 'Admin',
    roleDoctor: 'Doctor',
    roleNurse: 'Nurse',
    roleFrontdesk: 'Front Desk (Ops Only)',
    statusRequested: 'Requested',
    statusConfirmed: 'Confirmed',
    statusCheckedIn: 'Checked In',
    statusInProgress: 'In Progress',
    statusCompleted: 'Completed',
    statusCancelled: 'Cancelled',
    statusNoShow: 'No-Show',
    statusRescheduled: 'Rescheduled',
    qWaiting: 'Waiting',
    qCalled: 'Called',
    qPassed: 'Passed',
    qInConsult: 'In Consult',
    qCompleted: 'Completed',
    qLeft: 'Left',
    eDraft: 'Draft',
    eSigned: 'Signed',
    eAmended: 'Amended',
    billUnbilled: 'Unbilled (Ext)',
    billPending: 'Pending (Ext)',
    billPaid: 'Paid (Ext)',
    billRefunded: 'Refunded (Ext)',
    visitInitial: 'Initial',
    visitFollowup: 'Follow-up',
    visitAny: 'Any Visit',
    triageNormal: 'Normal',
    triagePriority: 'Priority',
    triageUrgent: 'Urgent',
    consentGranted: 'Granted',
    consentRevoked: 'Revoked',
    chApp: 'Workspace Notice',
    chSms: 'SMS',
    chPhone: 'Phone',
    chWechat: 'WeChat',
    kpiUtilization: 'Slot Utilization',
    kpiAvgWait: 'Avg Wait',
    kpiNoShow: 'No-Show Rate',
    kpiFollowupConv: 'Follow-up Conv.',
    minutes: 'min',
    actionConfirm: 'Confirm',
    actionCheckin: 'Check In',
    actionReschedule: 'Reschedule',
    actionCancel: 'Cancel & Release',
    actionNoShow: 'No-Show',
    actionOpenEncounter: 'Open Chart',
    actionStartEncounter: 'Start Consult',
    actionCall: 'Call',
    actionRecall: 'Recall',
    actionPass: 'Pass',
    actionStartConsult: 'Start Consult',
    actionCompleteConsult: 'Complete',
    restrictedBanner: 'Current role lacks clinical_read privilege. Only operational status and billing references are visible.',
    offlineDraftBanner: 'Recovered unsynced local draft from previous session.',
    restoreDraft: 'Restore Draft',
    discardDraft: 'Discard',
    autoSaveReady: 'Draft auto-saves & recovers after disconnect',
    signedImmutableTip: 'Signed notes are immutable and cannot be deleted. Submit an Amendment to append a new version with reason.',
    submitAmendment: 'Submit Amendment',
    signEncounter: 'Sign Chart',
    saveDraft: 'Save Draft',
    exportOps: 'Export Ops CSV',
    exportClinical: 'Export Masked EMR CSV',
    standaloneNotice: 'Running in standalone preview mode. Open inside the workspace host for authenticated session tokens.',
  },
} as const

export type I18nKey = keyof typeof dict.zh

export function useT() {
  const locale = useLocale()
  return {
    locale,
    t: (key: I18nKey) => dict[locale][key],
  }
}
