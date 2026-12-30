import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'

export type Locale = 'zh' | 'en'

export function normalizeLocale(input?: string | null): Locale {
  if (!input) return 'zh'
  return input.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

const listeners = new Set<(loc: Locale) => void>()
let currentLocale: Locale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
})()

export function setAppLocale(loc: Locale): void {
  if (loc === currentLocale) return
  currentLocale = loc
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(loc)
}

const DICT: Record<Locale, Record<string, string>> = {
  zh: {
    appTitle: '量检校准',
    tabLedger: '设备台账',
    tabJobs: '校准任务',
    tabOot: '超差评估',
    tabReports: '逾期报表',
    newInstrument: '新增设备',
    importCsv: '导入 CSV',
    scanReminders: '刷新提醒',
    exportAudit: '导出审计 CSV',
    kpiValid: '有效在用',
    kpiDueSoon: '即将到期 / 逾期',
    kpiInFlight: '送检 / 待审核',
    kpiQuarantined: '超差隔离',
    kpiOpenIa: '待闭环评估',
    kpiOverdueSub: '含已逾期',
    kpiPausedSub: '暂停计划',
    searchPlaceholder: '按设备编号或名称筛选（按 / 聚焦）',
    filterAllTypes: '全部类型',
    filterAllStatus: '全部状态',
    filterLocation: '按位置筛选',
    filterDueBefore: '到期早于',
    resetFilters: '重置',
    filterToggle: '筛选',
    type_caliper: '游标卡尺',
    type_micrometer: '千分尺',
    type_torque_wrench: '扭矩扳手',
    type_gauge_block: '标准量块',
    type_multimeter: '数字万用表',
    type_scale: '电子天平',
    type_cmm: '三坐标',
    type_thermometer: '红外测温仪',
    type_other: '其他量检具',
    status_active: '在用',
    status_calibrated: '有效合格',
    status_due_soon: '即将到期',
    status_overdue: '已逾期',
    status_sent_out: '已送检',
    status_awaiting_review: '待审核',
    status_failed: '不合格',
    status_quarantined: '超差隔离',
    status_retired: '已停用',
    status_paused: '已暂停',
    job_planned: '待送检',
    job_sent_out: '已送检',
    job_results_entered: '已录数',
    job_awaiting_review: '待质量审核',
    job_approved_pass: '审核合格',
    job_approved_fail: '审核超差',
    job_cancelled: '已取消',
    mode_internal: '内校',
    mode_external: '外送',
    crit_critical: '关键',
    crit_major: '重要',
    crit_general: '一般',
    pause_lent_out: '借出',
    pause_inactive: '暂不使用',
    pause_lost: '丢失',
    pause_sealed: '封存',
    ia_open: '待评估',
    ia_in_review: '复检中',
    ia_approved: '已批准',
    ia_closed: '已关闭',
    colCode: '设备编号',
    colName: '名称与规格',
    colLocation: '位置与责任人',
    colStatus: '状态',
    colDue: '校准有效期',
    colCert: '最新证书',
    colActions: '操作',
    daysLeft: '剩余 {n} 天',
    daysOverdue: '逾期 {n} 天',
    actionDetail: '详情',
    actionCalibrate: '校准',
    actionUsageCheck: '使用确认',
    actionLabel: '标签',
    close: '关闭',
    cancel: '取消',
    save: '保存',
    submit: '提交',
    loading: '加载中…',
    emptyInstruments: '当前筛选条件下暂无量检具记录',
    emptyJobs: '暂无校准任务',
    emptyAssessments: '暂无超差影响评估记录',
    scanTitle: '量检具扫码状态核验',
    scanOnlyNotice: '扫码视图仅显示授权状态、有效期与限制条件，不含内部费用与审计记录',
    usableYes: '允许使用',
    usableTemp: '限定临时放行',
    usableNo: '禁止使用',
    backToWorkspace: '返回工作台',
  },
  en: {
    appTitle: 'Calibration Control',
    tabLedger: 'Instruments',
    tabJobs: 'Cal. Jobs',
    tabOot: 'OOT & Impact',
    tabReports: 'Reports',
    newInstrument: 'New Gauge',
    importCsv: 'Import CSV',
    scanReminders: 'Refresh Alerts',
    exportAudit: 'Export Audit CSV',
    kpiValid: 'Valid & Active',
    kpiDueSoon: 'Due Soon / Overdue',
    kpiInFlight: 'Sent Out / Review',
    kpiQuarantined: 'Quarantined',
    kpiOpenIa: 'Open Assessments',
    kpiOverdueSub: 'Overdue',
    kpiPausedSub: 'Paused Plans',
    searchPlaceholder: 'Filter by code or name (press /)',
    filterAllTypes: 'All Types',
    filterAllStatus: 'All Statuses',
    filterLocation: 'Filter by location',
    filterDueBefore: 'Due before',
    resetFilters: 'Reset',
    filterToggle: 'Filters',
    type_caliper: 'Vernier Caliper',
    type_micrometer: 'Micrometer',
    type_torque_wrench: 'Torque Wrench',
    type_gauge_block: 'Gauge Block',
    type_multimeter: 'Multimeter',
    type_scale: 'Precision Scale',
    type_cmm: 'CMM',
    type_thermometer: 'IR Thermometer',
    type_other: 'Other Gauge',
    status_active: 'Active',
    status_calibrated: 'Calibrated',
    status_due_soon: 'Due Soon',
    status_overdue: 'Overdue',
    status_sent_out: 'Sent Out',
    status_awaiting_review: 'Awaiting Review',
    status_failed: 'Failed',
    status_quarantined: 'Quarantined',
    status_retired: 'Retired',
    status_paused: 'Paused',
    job_planned: 'Planned',
    job_sent_out: 'Sent Out',
    job_results_entered: 'Recorded',
    job_awaiting_review: 'Awaiting Review',
    job_approved_pass: 'Approved Pass',
    job_approved_fail: 'Approved Fail',
    job_cancelled: 'Cancelled',
    mode_internal: 'Internal',
    mode_external: 'External Lab',
    crit_critical: 'Critical',
    crit_major: 'Major',
    crit_general: 'General',
    pause_lent_out: 'Lent Out',
    pause_inactive: 'Inactive',
    pause_lost: 'Lost',
    pause_sealed: 'Sealed',
    ia_open: 'Open',
    ia_in_review: 'In Recheck',
    ia_approved: 'Approved',
    ia_closed: 'Closed',
    colCode: 'Code',
    colName: 'Name & Specs',
    colLocation: 'Location & Owner',
    colStatus: 'Status',
    colDue: 'Valid Until',
    colCert: 'Latest Cert',
    colActions: 'Actions',
    daysLeft: '{n}d left',
    daysOverdue: '{n}d overdue',
    actionDetail: 'Detail',
    actionCalibrate: 'Calibrate',
    actionUsageCheck: 'Pre-Use',
    actionLabel: 'Label',
    close: 'Close',
    cancel: 'Cancel',
    save: 'Save',
    submit: 'Submit',
    loading: 'Loading...',
    emptyInstruments: 'No measuring instruments match the current filters',
    emptyJobs: 'No calibration jobs found',
    emptyAssessments: 'No out-of-tolerance impact assessments',
    scanTitle: 'Calibration Label Verification',
    scanOnlyNotice: 'Scan view displays authorized status, expiry, and restrictions only',
    usableYes: 'Authorized for Use',
    usableTemp: 'Temporary Release',
    usableNo: 'Do Not Use',
    backToWorkspace: 'Back to Workspace',
  },
}

interface I18nCtx {
  locale: Locale
  t: (key: string, params?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nCtx>({
  locale: 'zh',
  t: (k) => k,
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

  const value = useMemo<I18nCtx>(() => {
    const table = DICT[locale] ?? DICT.zh
    return {
      locale,
      t: (key: string, params?: Record<string, string | number>) => {
        let txt = table[key] ?? DICT.zh[key] ?? key
        if (params) {
          for (const [k, v] of Object.entries(params)) {
            txt = txt.replace(`{${k}}`, String(v))
          }
        }
        return txt
      },
    }
  }, [locale])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nCtx {
  return useContext(I18nContext)
}
