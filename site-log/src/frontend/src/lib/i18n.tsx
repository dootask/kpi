import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type Locale = 'zh' | 'en'

const ZH: Record<string, string> = {
  appTitle: '工地日志',
  tabLogs: '施工日报',
  tabObstacles: '现场阻碍',
  tabWeekly: '周报汇总',
  tabProjects: '项目与区域',
  newLog: '新建日报',
  newLogShort: '新建',
  newProject: '新建项目',
  csvImport: 'CSV 导入',
  exportCsv: '导出 CSV',
  exportDesensitized: '脱敏导出',
  offlineQueue: '离线队列',
  syncOffline: '同步队列',
  filterAllProjects: '全部项目',
  filterAllAreas: '全部区域',
  filterAllStatuses: '全部状态',
  filterAllSeverities: '全部严重度',
  resetFilters: '重置',
  kpiLogs: '施工日报',
  kpiWorkforce: '班组与机械',
  kpiObstacles: '未闭阻碍',
  kpiEvidence: '照片与停工',
  statusDraft: '草稿',
  statusSubmitted: '已提交',
  statusReviewed: '已审核',
  statusLocked: '已锁定',
  statusReturned: '已退回',
  weatherSunny: '晴',
  weatherCloudy: '多云',
  weatherRain: '小/中雨',
  weatherHeavyRain: '暴雨',
  weatherStorm: '雷暴大风',
  weatherTyphoon: '台风',
  weatherSnow: '降雪',
  weatherHighTemp: '高温',
  sevLow: '低',
  sevMedium: '中',
  sevHigh: '高',
  sevCritical: '紧急',
  obOpen: '待处理',
  obInProgress: '处理中',
  obResolved: '已解决',
  obEscalated: '已升级',
  obsSideStation: '监理旁站',
  obsWitnessSampling: '见证取样',
  obsConcealed: '隐蔽验收',
  obsVerbalDirective: '口头指令',
  actionSubmit: '提交审核',
  actionApprove: '审核通过',
  actionReturn: '退回修订',
  actionLock: '锁定归档',
  actionAmend: '追加补录',
  actionWeatherStop: '授权天气停工',
  actionPrint: '打印 A4 日报',
  actionEscalateTask: '转为工作台任务',
  emptyLogs: '当前筛选条件下暂无施工日报',
  emptyObstacles: '当前无匹配阻碍事项',
  emptyProjects: '暂无授权项目',
  save: '保存',
  cancel: '取消',
  close: '关闭',
  confirm: '确认',
  loading: '加载中…',
  lockedBanner: '该日报已锁定归档，原始字段已冻结不可修改；如需更正请使用「追加补录」。',
  photoGapHint: '单日照片不足 3 张',
}

const EN: Record<string, string> = {
  appTitle: 'Site Log',
  tabLogs: 'Daily Logs',
  tabObstacles: 'Obstacles',
  tabWeekly: 'Weekly Report',
  tabProjects: 'Projects',
  newLog: 'New Daily Log',
  newLogShort: 'New',
  newProject: 'New Project',
  csvImport: 'CSV Import',
  exportCsv: 'Export CSV',
  exportDesensitized: 'Masked Export',
  offlineQueue: 'Offline Queue',
  syncOffline: 'Sync Queue',
  filterAllProjects: 'All Projects',
  filterAllAreas: 'All Areas',
  filterAllStatuses: 'All Statuses',
  filterAllSeverities: 'All Severities',
  resetFilters: 'Reset',
  kpiLogs: 'Daily Logs',
  kpiWorkforce: 'Crew & Equipment',
  kpiObstacles: 'Open Obstacles',
  kpiEvidence: 'Photos & Stoppage',
  statusDraft: 'Draft',
  statusSubmitted: 'Submitted',
  statusReviewed: 'Reviewed',
  statusLocked: 'Locked',
  statusReturned: 'Returned',
  weatherSunny: 'Sunny',
  weatherCloudy: 'Cloudy',
  weatherRain: 'Rain',
  weatherHeavyRain: 'Heavy Rain',
  weatherStorm: 'Storm',
  weatherTyphoon: 'Typhoon',
  weatherSnow: 'Snow',
  weatherHighTemp: 'Extreme Heat',
  sevLow: 'Low',
  sevMedium: 'Medium',
  sevHigh: 'High',
  sevCritical: 'Critical',
  obOpen: 'Open',
  obInProgress: 'In Progress',
  obResolved: 'Resolved',
  obEscalated: 'Escalated',
  obsSideStation: 'Side-Station',
  obsWitnessSampling: 'Witness Sampling',
  obsConcealed: 'Concealed Acceptance',
  obsVerbalDirective: 'Verbal Directive',
  actionSubmit: 'Submit',
  actionApprove: 'Approve',
  actionReturn: 'Return',
  actionLock: 'Lock Archive',
  actionAmend: 'Append Amendment',
  actionWeatherStop: 'Authorize Weather Stop',
  actionPrint: 'Print A4 Log',
  actionEscalateTask: 'Create Task',
  emptyLogs: 'No daily logs match the current filters',
  emptyObstacles: 'No obstacles match the current filters',
  emptyProjects: 'No authorized projects yet',
  save: 'Save',
  cancel: 'Cancel',
  close: 'Close',
  confirm: 'Confirm',
  loading: 'Loading...',
  lockedBanner:
    'This log is locked and immutable. Use "Append Amendment" to record post-lock corrections.',
  photoGapHint: 'Under 3 photos recorded',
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
const listeners = new Set<(loc: Locale) => void>()

export function setAppLocale(loc: Locale): void {
  if (currentLocale === loc) return
  currentLocale = loc
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(loc)
}

export function getAppLocale(): Locale {
  return currentLocale
}

interface LocaleContextValue {
  locale: Locale
  t: (key: string) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  t: (k) => ZH[k] ?? k,
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    const fn = (next: Locale) => setLocale(next)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])

  const dict = locale === 'zh' ? ZH : EN
  return createElement(
    LocaleContext.Provider,
    { value: { locale, t: (key: string) => dict[key] ?? key } },
    children,
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
