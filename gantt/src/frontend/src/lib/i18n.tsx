import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

export type Locale = 'zh' | 'en'

const listeners = new Set<(loc: Locale) => void>()

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  const s = raw.trim().toLowerCase()
  return s.startsWith('zh') ? 'zh' : 'en'
}

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  const nav = navigator.language || 'zh'
  return normalizeLocale(nav)
}

let currentLocale: Locale = detectInitialLocale()

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const fn of listeners) fn(next)
}

export function getAppLocale(): Locale {
  return currentLocale
}

const zhDict = {
  appTitle: '项目甘特图',
  appSubtitle: '跨项目排期与资源负荷',
  tabGantt: '任务甘特图',
  tabMembers: '成员排期泳道',
  scaleDay: '日',
  scaleWeek: '周',
  scaleMonth: '月',
  scaleQuarter: '季度',
  today: '回到今天',
  todayLabel: '今天',
  newTask: '新建任务',
  newTaskShort: '新建',
  pmTools: 'PM 工具',
  exportExcel: '导出 Excel',
  exporting: '导出中...',
  refresh: '刷新',
  searchPlaceholder: '搜索任务名称或列表...',
  selectProjects: '选择项目',
  selectedProjectsCount: '已选 {n} 个项目',
  allProjects: '全选',
  clearProjects: '清空',
  noProjectsFound: '暂无可访问项目',
  noProjectsHint:
    '请先在工作台中创建或加入项目，或点击刷新同步最新项目列表。',
  filterStatus: '状态筛选',
  statusAll: '全部状态',
  statusActive: '进行中',
  statusOverdue: '已逾期',
  statusCompleted: '已完成',
  filterAssignee: '负责人',
  assigneeAll: '全部成员',
  showCompleted: '显示已完成',
  criticalPath: '关键路径',
  criticalPathShort: '关键路径',
  baselineNone: '基线对比: 关闭',
  baselinePrefix: '基线: ',
  unscheduledTitle: '未排期任务池',
  unscheduledEmpty: '所有任务均已排期',
  quickSchedule: '一键排期',
  openInDooTask: '打开原生详情',
  editSchedule: '精调排期',
  pendingTitle: '待保存排期变更',
  pendingOriginal: '原计划',
  pendingUpdated: '新计划',
  pendingTask: '任务',
  pendingCommit: '提交写回',
  pendingCommitting: '写回中...',
  pendingUndoAll: '全部撤销',
  pendingUndo: '撤销',
  pendingCascade: '顺延下游',
  pendingUnscheduled: '未排期',
  conflictBadge: '档期冲突 · 并行 {n} 项',
  conflictDays: '{n} 天冲突',
  saturation: '饱和度',
  activeTasksCount: '{n} 项进行中',
  overdueBadge: '逾期',
  completedBadge: '已完成',
  criticalBadge: '关键',
  daysUnit: '{n}天',
  delayDays: '+{n}天',
  aheadDays: '{n}天',
  onTrack: '准时',
  colTaskTree: '项目 / 列表 / 任务',
  colMemberLane: '成员 / 饱和度',
  drawerScheduleTitle: '任务排期与依赖',
  startDate: '开始日期',
  endDate: '结束日期',
  applyToQueue: '暂存排期变更',
  cascadeShiftBtn: '级联顺延下游任务',
  cascadeApplied: '已推算并暂存 {n} 项下游顺延任务',
  cascadeNone: '当前排期变动无需顺延下游任务',
  dependenciesTitle: '任务依赖关系',
  noDependencies: '暂无前后置依赖',
  addDependency: '添加依赖',
  depPredecessor: '前置任务',
  depSuccessor: '后置任务',
  depType: '依赖类型',
  depLag: '滞后天数',
  depFS: 'FS (完成-开始)',
  depSS: 'SS (开始-开始)',
  depFF: 'FF (完成-完成)',
  depCycleError: '检测到循环依赖，已阻止添加以防死循环',
  pmDrawerTitle: '项目管理进阶工具',
  pmTabMilestones: '里程碑',
  pmTabBaselines: '基线快照',
  pmTabShares: '对外只读分享',
  milestoneTitle: '里程碑名称',
  milestoneDate: '目标日期',
  milestoneProject: '所属项目',
  milestoneStatus: '状态',
  milestoneStatusUpcoming: '计划中',
  milestoneStatusAchieved: '已达成',
  milestoneStatusDelayed: '已延期',
  milestoneNote: '备注',
  milestoneAdd: '添加里程碑',
  milestoneEmpty: '当前项目暂无里程碑节点',
  baselineName: '基线快照名称',
  baselineNote: '说明（可选）',
  baselineCapture: '拍摄当前基线快照',
  baselineEmpty: '尚未拍摄计划基线快照',
  baselineCompare: '对比此基线',
  baselineActive: '对比中',
  baselineStop: '取消对比',
  baselineDelayed: '延期',
  baselineAhead: '提前',
  baselineOnTrack: '准时',
  shareTitle: '分享标题',
  sharePassword: '访问密码（留空公开）',
  shareExpires: '有效期',
  shareExpiresNever: '永久有效',
  shareExpires7d: '7 天',
  shareExpires30d: '30 天',
  shareExpires90d: '90 天',
  shareAllowMember: '允许查看成员泳道',
  shareBaseline: '附带基线对比（可选）',
  shareCreate: '生成只读分享链接',
  shareEmpty: '暂无对外只读分享链接',
  shareCopyLink: '复制链接',
  shareCopyEmbed: '复制嵌入链接',
  shareRevoke: '撤销',
  shareCopied: '已复制到剪贴板',
  shareProtected: '密码保护',
  sharePublicBadge: '只读进度分享',
  shareLockedTitle: '该进度报告受密码保护',
  shareLockedHint: '请输入访问密码以查看只读项目甘特图',
  shareUnlock: '解锁查看',
  sharePasswordPlaceholder: '输入访问密码',
  shareInvalidOrExpired: '该只读分享链接无效、已撤销或已过期',
  saveSuccess: '已成功写回 {n} 项任务排期到工作区项目',
  savePartial: '成功写回 {ok} 项，失败 {fail} 项',
  deleteConfirmTitle: '确认删除',
  deleteConfirmBody: '删除后不可恢复，确定继续吗？',
  cancel: '取消',
  confirm: '确定',
  delete: '删除',
  save: '保存',
  close: '关闭',
  upstreamFallbackHint: '暂无法实时连接主服务，当前展示本地缓存排期',
  emptyTimelineHint: '当前筛选条件下暂无已排期任务，可在下方「未排期任务池」一键排期。',
  standaloneHint: '独立预览模式：连接工作台主程序后自动拉取真实项目与任务。',
  summaryTasks: '已排期',
  summaryOverdue: '逾期',
  summaryConflicts: '档期冲突人',
  summaryUnscheduled: '待排期',
  summaryMilestones: '里程碑',
} as const

type DictKey = keyof typeof zhDict

const enDict: Record<DictKey, string> = {
  appTitle: 'Project Gantt',
  appSubtitle: 'Cross-Project Schedule & Resource Allocation',
  tabGantt: 'Task Gantt',
  tabMembers: 'Member Swimlanes',
  scaleDay: 'Day',
  scaleWeek: 'Week',
  scaleMonth: 'Month',
  scaleQuarter: 'Quarter',
  today: 'Today',
  todayLabel: 'Today',
  newTask: 'New Task',
  newTaskShort: 'New',
  pmTools: 'PM Tools',
  exportExcel: 'Export .xlsx',
  exporting: 'Exporting...',
  refresh: 'Refresh',
  searchPlaceholder: 'Search task or column...',
  selectProjects: 'Select Projects',
  selectedProjectsCount: '{n} Projects',
  allProjects: 'All',
  clearProjects: 'Clear',
  noProjectsFound: 'No accessible projects',
  noProjectsHint:
    'Create or join a project in your workspace first, or click Refresh to sync.',
  filterStatus: 'Status',
  statusAll: 'All Status',
  statusActive: 'Active',
  statusOverdue: 'Overdue',
  statusCompleted: 'Completed',
  filterAssignee: 'Assignee',
  assigneeAll: 'All Members',
  showCompleted: 'Show Completed',
  criticalPath: 'Critical Path',
  criticalPathShort: 'CPM',
  baselineNone: 'Baseline: Off',
  baselinePrefix: 'Baseline: ',
  unscheduledTitle: 'Unscheduled Task Pool',
  unscheduledEmpty: 'All tasks are scheduled',
  quickSchedule: 'Schedule',
  openInDooTask: 'Open Task Details',
  editSchedule: 'Edit Schedule',
  pendingTitle: 'Pending Schedule Changes',
  pendingOriginal: 'Original',
  pendingUpdated: 'New Plan',
  pendingTask: 'Task',
  pendingCommit: 'Commit to Projects',
  pendingCommitting: 'Saving...',
  pendingUndoAll: 'Undo All',
  pendingUndo: 'Undo',
  pendingCascade: 'Cascade',
  pendingUnscheduled: 'Unscheduled',
  conflictBadge: 'Conflict · {n} parallel',
  conflictDays: '{n}d conflict',
  saturation: 'Load',
  activeTasksCount: '{n} active',
  overdueBadge: 'Overdue',
  completedBadge: 'Done',
  criticalBadge: 'Critical',
  daysUnit: '{n}d',
  delayDays: '+{n}d',
  aheadDays: '{n}d',
  onTrack: 'On Track',
  colTaskTree: 'Project / Column / Task',
  colMemberLane: 'Member / Load',
  drawerScheduleTitle: 'Task Schedule & Dependencies',
  startDate: 'Start Date',
  endDate: 'End Date',
  applyToQueue: 'Stage Schedule Change',
  cascadeShiftBtn: 'Cascade Shift Downstream',
  cascadeApplied: 'Staged {n} downstream task shifts',
  cascadeNone: 'No downstream tasks require shifting',
  dependenciesTitle: 'Dependencies',
  noDependencies: 'No dependencies yet',
  addDependency: 'Add Dependency',
  depPredecessor: 'Predecessor',
  depSuccessor: 'Successor',
  depType: 'Type',
  depLag: 'Lag (days)',
  depFS: 'FS (Finish-to-Start)',
  depSS: 'SS (Start-to-Start)',
  depFF: 'FF (Finish-to-Finish)',
  depCycleError: 'Circular dependency detected and blocked',
  pmDrawerTitle: 'PM Advanced Tools',
  pmTabMilestones: 'Milestones',
  pmTabBaselines: 'Baselines',
  pmTabShares: 'Client Shares',
  milestoneTitle: 'Milestone Title',
  milestoneDate: 'Target Date',
  milestoneProject: 'Project',
  milestoneStatus: 'Status',
  milestoneStatusUpcoming: 'Upcoming',
  milestoneStatusAchieved: 'Achieved',
  milestoneStatusDelayed: 'Delayed',
  milestoneNote: 'Notes',
  milestoneAdd: 'Add Milestone',
  milestoneEmpty: 'No milestones in selected projects',
  baselineName: 'Snapshot Name',
  baselineNote: 'Note (optional)',
  baselineCapture: 'Capture Baseline Snapshot',
  baselineEmpty: 'No baseline snapshots captured yet',
  baselineCompare: 'Compare',
  baselineActive: 'Active',
  baselineStop: 'Stop',
  baselineDelayed: 'Delayed',
  baselineAhead: 'Ahead',
  baselineOnTrack: 'On Track',
  shareTitle: 'Share Title',
  sharePassword: 'Password (optional)',
  shareExpires: 'Expiration',
  shareExpiresNever: 'Never',
  shareExpires7d: '7 Days',
  shareExpires30d: '30 Days',
  shareExpires90d: '90 Days',
  shareAllowMember: 'Allow Member Swimlane Tab',
  shareBaseline: 'Attach Baseline (optional)',
  shareCreate: 'Create Read-Only Link',
  shareEmpty: 'No read-only share links created yet',
  shareCopyLink: 'Copy Link',
  shareCopyEmbed: 'Copy Embed URL',
  shareRevoke: 'Revoke',
  shareCopied: 'Copied to clipboard',
  shareProtected: 'Password Protected',
  sharePublicBadge: 'Read-Only Share',
  shareLockedTitle: 'Password Protected Schedule',
  shareLockedHint: 'Enter the access password to view this read-only Gantt chart',
  shareUnlock: 'Unlock',
  sharePasswordPlaceholder: 'Enter password',
  shareInvalidOrExpired: 'This share link is invalid, revoked, or expired',
  saveSuccess: 'Saved {n} task schedules back to workspace',
  savePartial: 'Saved {ok}, failed {fail}',
  deleteConfirmTitle: 'Confirm Delete',
  deleteConfirmBody: 'This action cannot be undone. Continue?',
  cancel: 'Cancel',
  confirm: 'Confirm',
  delete: 'Delete',
  save: 'Save',
  close: 'Close',
  upstreamFallbackHint: 'Cannot reach workspace server; showing local cached schedule',
  emptyTimelineHint:
    'No scheduled tasks match the current filter. Schedule tasks from the Unscheduled Pool below.',
  standaloneHint:
    'Standalone mode: open inside your workspace to load live projects and tasks.',
  summaryTasks: 'Scheduled',
  summaryOverdue: 'Overdue',
  summaryConflicts: 'Conflicts',
  summaryUnscheduled: 'Unscheduled',
  summaryMilestones: 'Milestones',
}

interface I18nContextValue {
  locale: Locale
  t: (key: DictKey, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh',
  t: (k) => zhDict[k],
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN'
  }, [locale])

  useEffect(() => {
    const fn = (next: Locale) => setLocale(next)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])

  const dict = locale === 'en' ? enDict : zhDict
  const t = (key: DictKey, vars?: Record<string, string | number>): string => {
    let text: string = dict[key] ?? zhDict[key] ?? key
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replaceAll(`{${k}}`, String(v))
      }
    }
    return text
  }

  return (
    <I18nContext.Provider value={{ locale, t }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext)
}
