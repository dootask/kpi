import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type Locale = 'zh' | 'en'

const MESSAGES: Record<Locale, Record<string, string>> = {
  zh: {
    'app.title': '一对一谈话',
    'app.subtitle': '私密双人辅导与成长空间',
    'tab.pairs': '谈话空间',
    'tab.health': '团队健康度',
    'tab.healthShort': '健康度',
    'tab.actions': '行动项',
    'tab.templates': '议程模板',
    'cta.globalSearch': '全局检索',
    'cta.reviewReport': '复盘报告',
    'cta.copyMd': '复制纪要 (MD)',
    'cta.copyMdShort': '复制 MD',
    'cta.newPair': '新建配对',
    'cta.newPairShort': '新建',
    'cta.newSession': '新建场次',
    'cta.newTemplate': '新建模板',
    'cta.newGrowth': '新增成长记录',
    'common.all': '全部',
    'common.save': '保存',
    'common.saving': '保存中...',
    'common.cancel': '取消',
    'common.confirm': '确认',
    'common.delete': '删除',
    'common.edit': '编辑',
    'common.back': '返回',
    'common.reset': '重置',
    'common.filter': '筛选',
    'common.search': '搜索',
    'common.loading': '加载中...',
    'common.empty': '暂无数据',
    'common.more': '更多',
    'common.create': '创建',
    'common.close': '关闭',
    'common.me': '我',
    'common.partner': '对方',
    'common.saved': '已保存',
    'common.optional': '选填',
    'common.privacyBadge': '仅配对双方可见',

    // KPI
    'kpi.activePairs': '活跃配对',
    'kpi.openActions': '待办行动项',
    'kpi.rolledActions': '自动滚入项',
    'kpi.avgMood': '近期情绪均分',
    'kpi.asManager': '主管',
    'kpi.asMember': '下属',
    'kpi.assignedToMe': '我负责',
    'kpi.needFollowup': '跨场次待消化',
    'kpi.growthRecords': '条成长沉淀',

    // Roles & Cadence & Status
    'role.manager': '我是主管',
    'role.member': '我是下属',
    'role.short.manager': '主管',
    'role.short.member': '下属',
    'cadence.weekly': '每周',
    'cadence.biweekly': '双周',
    'cadence.monthly': '每月',
    'pair.status.active': '进行中',
    'pair.status.paused': '已暂停',
    'pair.status.archived': '已归档',
    'session.status.scheduled': '已预约',
    'session.status.in_progress': '进行中',
    'session.status.completed': '已完成',
    'weekday.1': '周一',
    'weekday.2': '周二',
    'weekday.3': '周三',
    'weekday.4': '周四',
    'weekday.5': '周五',
    'weekday.6': '周六',
    'weekday.7': '周日',

    // Mood & Workload
    'mood.1': '状态低落',
    'mood.2': '略显疲惫',
    'mood.3': '平稳正常',
    'mood.4': '状态良好',
    'mood.5': '能量满满',
    'workload.light': '轻松',
    'workload.balanced': '适中',
    'workload.heavy': '偏满',
    'workload.overloaded': '超负荷',

    // Growth categories
    'growth.milestone': '里程碑',
    'growth.recognition': '认可表扬',
    'growth.skill': '能力提升',
    'growth.career': '职业发展',
    'growth.review': '阶段复盘',

    // Pairs list
    'pairs.searchPlaceholder': '搜索谈话对象或备注...',
    'pairs.filterRole': '我的角色',
    'pairs.filterStatus': '配对状态',
    'pairs.emptyTitle': '还没有一对一谈话配对',
    'pairs.emptyDesc': '新建一组主管与成员的专属私密空间，开启有节奏的 1-on-1 沟通。',
    'pairs.col.partner': '谈话对象',
    'pairs.col.role': '我的角色',
    'pairs.col.cadence': '周期与下次谈话',
    'pairs.col.actions': '行动项',
    'pairs.col.pulse': '最近状态',
    'pairs.col.status': '状态',
    'pairs.nextSession': '下次',
    'pairs.sessionsCount': '场谈话',
    'pairs.pause': '暂停配对',
    'pairs.resume': '恢复进行中',
    'pairs.archive': '归档配对',
    'pairs.deletePair': '删除配对',

    // Workspace sub-tabs
    'ws.tab.sessions': '谈话记录',
    'ws.tab.pulse': '情绪与负荷趋势',
    'ws.tab.growth': '成长时间线',
    'ws.noSession': '暂无谈话场次',
    'ws.noSessionDesc': '发起首场 1-on-1 谈话，套用议程模板并与对方共同准备议题。',
    'ws.remind': '会前提醒',
    'ws.reminded': '已提醒',
    'ws.completeSession': '标记已完成',
    'ws.reopenSession': '重开谈话',
    'ws.deleteSession': '删除场次',
    'ws.summaryLabel': '本次谈话共识摘要',
    'ws.summaryPlaceholder': '记录本次谈话的核心共识与重点结论...',

    // Agendas
    'agenda.title': '双方协同议题与会议纪要',
    'agenda.placeholder': '输入想在本次谈话中沟通的议题...',
    'agenda.add': '添加议题',
    'agenda.notesPlaceholder': '补充讨论纪要或双方共识...',
    'agenda.empty': '双方尚未添加议题，可随时补充会前讨论点。',
    'agenda.discussed': '已讨论',

    // Actions
    'action.title': '行动项追踪',
    'action.placeholder': '添加本次谈话确认的跟进行动项...',
    'action.add': '添加行动项',
    'action.rolledFrom': '滚入自',
    'action.rolloverTimes': '次滚入',
    'action.convertTask': '转任务',
    'action.convertedTask': '已转任务',
    'action.empty': '本场次暂无行动项。未完成的行动项将在新建下一场谈话时自动滚入。',
    'action.scope.all': '全部',
    'action.scope.mine': '我负责',
    'action.scope.partner': '对方负责',
    'action.scope.rolled': '仅看自动滚入项',
    'action.scope.overdue': '已逾期',
    'action.overdueBadge': '已逾期',
    'action.status.open': '进行中',
    'action.status.done': '已完成',
    'action.searchPlaceholder': '搜索行动项、负责人或谈话对象...',
    'action.goSession': '进入场次',

    // Private Notes
    'private.title': '个人私密备忘',
    'private.badge': '仅您本人可见',
    'private.notice': '严格隔离存储：仅您本人可读写，谈话对方及系统管理员均无法查看。',
    'private.placeholder': '记录不公开的会前观察、辅导思路、绩效参考或自我复盘...',
    'private.autosaving': '自动保存中...',
    'private.savedAt': '已自动保存',
    'private.unsaved': '待保存',

    // Pulse
    'pulse.title': '本次情绪与工作负荷打卡',
    'pulse.moodLabel': '情绪状态（1–5 级）',
    'pulse.workloadLabel': '当前工作负荷',
    'pulse.commentPlaceholder': '一句话补充近期感受或需要协助的地方（选填）...',
    'pulse.saveBtn': '提交打卡',
    'pulse.partnerPulse': '对方最近打卡',
    'pulse.notCheckedIn': '暂未打卡',
    'pulse.trendTitle': '近期情绪与工作负荷变化趋势',
    'pulse.trendEmpty': '完成至少 1 场打卡后即可呈现趋势图。',
    'pulse.historyTitle': '历史场次状态明细',

    // Growth
    'growth.empty': '暂无成长记录',
    'growth.emptyDesc': '记录关键里程碑、认可表扬、能力提升与职业规划，沉淀可追溯的成长轨迹。',

    // Templates
    'tpl.builtin': '系统内置',
    'tpl.custom': '我的模板',
    'tpl.itemsCount': '条议题',
    'tpl.emptyCustom': '暂未创建自定义模板',

    // Global Search
    'search.title': '跨场次全文检索',
    'search.subtitle': '仅检索您参与的 1-on-1 配对记录及本人私密备忘',
    'search.placeholder': '搜索议题、纪要、行动项、成长记录或私密备忘...',
    'search.scope.all': '全部',
    'search.scope.agenda': '议题纪要',
    'search.scope.action': '行动项',
    'search.scope.growth': '成长记录',
    'search.scope.private': '私密备忘',
    'search.emptyPrompt': '输入关键词即可实时跨配对、跨场次定位历史谈话内容',
    'search.noResults': '未找到匹配的谈话记录',
    'search.jumpHint': '点击直达场次',

    // Team Health
    'health.privacyNotice': '严格隐私脱敏：仅聚合您作为直属主管的活跃 1-on-1 配对趋势，不包含他人团队或任何下属私密备忘。',
    'health.kpi.directReports': '直属成员',
    'health.kpi.atRisk': '需重点关怀',
    'health.kpi.overdue': '超 3 周未谈话',
    'health.kpi.overload': '连续偏满/超负荷',
    'health.risk.high': '高关注',
    'health.risk.warning': '需留意',
    'health.risk.healthy': '状态稳健',
    'health.tag.overdue_21d': '超 3 周未谈话',
    'health.tag.consecutive_overload': '连续超负荷预警',
    'health.tag.low_mood': '情绪偏低关怀',
    'health.tag.rolled_backlog': '滚入待办积压',
    'health.daysAgo': '天前',
    'health.today': '今天',
    'health.noSessionYet': '尚未谈话',
    'health.lastSession': '上次 1-on-1',
    'health.rolledBacklog': '积压滚入项',
    'health.recentTrend': '近期情绪与负荷',
    'health.startSession': '立即发起谈话',
    'health.sendCare': '发送关怀提醒',
    'health.careSent': '已发送关怀提醒',
    'health.empty': '暂无直属下属配对',
    'health.emptyDesc': '当您作为主管创建活跃的 1-on-1 配对后，系统将自动在此汇聚直属团队沟通节奏与状态预警。',

    // Pre-meeting Async Check-in
    'checkin.title': '会前异步收集',
    'checkin.badge.submitted': '已提交',
    'checkin.badge.pending': '待填写',
    'checkin.syncedBadge': '会前收集',
    'checkin.customize': '自定义问题',
    'checkin.doneCustomize': '保存问题',
    'checkin.remind': '发送收集提醒',
    'checkin.reminded': '已发收集提醒',
    'checkin.answerPlaceholder': '简明填写您的想法或进展，提交后自动同步至下方议程...',
    'checkin.helper': '非空回答将自动结构化同步写入下方协同议题与会前摘要（重复提交自动覆盖更新，绝不重复）。',
    'checkin.submit': '提交并同步议程',
    'checkin.submitting': '提交中...',

    // Review Report
    'report.title': '阶段成长复盘报告',
    'report.privacyNotice': '安全导出保障：本报告已自动排除全部个人私密备忘，可直接用于绩效沟通与晋升述职。',
    'report.preset.quarter': '近一季度',
    'report.preset.halfYear': '近半年',
    'report.preset.year': '近一年',
    'report.preset.all': '全部时间',
    'report.copyMd': '一键复制 Markdown',
    'report.printPdf': 'A4 打印 / 导出 PDF',
    'report.sessions': '谈话总场次',
    'report.actionsDone': '已完成行动项',
    'report.avgMood': '周期情绪均分',
    'report.growthTotal': '成长记录沉淀',
    'report.workloadDist': '工作负荷分布',
    'report.growthByCat': '分类成长里程碑与认可',
    'report.sessionHighlights': '核心谈话摘要',
    'report.copiedToast': '复盘报告 Markdown 已复制到剪贴板',
  },
  en: {
    'app.title': 'One-on-One',
    'app.subtitle': 'Private 1-on-1 Coaching Workspace',
    'tab.pairs': 'Pairs',
    'tab.health': 'Team Health',
    'tab.healthShort': 'Health',
    'tab.actions': 'Actions',
    'tab.templates': 'Templates',
    'cta.globalSearch': 'Search',
    'cta.reviewReport': 'Review Report',
    'cta.copyMd': 'Copy Notes (MD)',
    'cta.copyMdShort': 'Copy MD',
    'cta.newPair': 'New Pair',
    'cta.newPairShort': 'New',
    'cta.newSession': 'New Session',
    'cta.newTemplate': 'New Template',
    'cta.newGrowth': 'Add Growth Record',
    'common.all': 'All',
    'common.save': 'Save',
    'common.saving': 'Saving...',
    'common.cancel': 'Cancel',
    'common.confirm': 'Confirm',
    'common.delete': 'Delete',
    'common.edit': 'Edit',
    'common.back': 'Back',
    'common.reset': 'Reset',
    'common.filter': 'Filter',
    'common.search': 'Search',
    'common.loading': 'Loading...',
    'common.empty': 'No data',
    'common.more': 'More',
    'common.create': 'Create',
    'common.close': 'Close',
    'common.me': 'Me',
    'common.partner': 'Partner',
    'common.saved': 'Saved',
    'common.optional': 'Optional',
    'common.privacyBadge': 'Two-Party Private',

    // KPI
    'kpi.activePairs': 'Active Pairs',
    'kpi.openActions': 'Open Actions',
    'kpi.rolledActions': 'Rolled-Over',
    'kpi.avgMood': 'Avg Mood',
    'kpi.asManager': 'Manager',
    'kpi.asMember': 'Member',
    'kpi.assignedToMe': 'Mine',
    'kpi.needFollowup': 'Carried forward',
    'kpi.growthRecords': 'growth logs',

    // Roles & Cadence & Status
    'role.manager': 'I am Manager',
    'role.member': 'I am Member',
    'role.short.manager': 'Manager',
    'role.short.member': 'Member',
    'cadence.weekly': 'Weekly',
    'cadence.biweekly': 'Biweekly',
    'cadence.monthly': 'Monthly',
    'pair.status.active': 'Active',
    'pair.status.paused': 'Paused',
    'pair.status.archived': 'Archived',
    'session.status.scheduled': 'Scheduled',
    'session.status.in_progress': 'In Progress',
    'session.status.completed': 'Completed',
    'weekday.1': 'Mon',
    'weekday.2': 'Tue',
    'weekday.3': 'Wed',
    'weekday.4': 'Thu',
    'weekday.5': 'Fri',
    'weekday.6': 'Sat',
    'weekday.7': 'Sun',

    // Mood & Workload
    'mood.1': 'Struggling',
    'mood.2': 'Stretched',
    'mood.3': 'Steady',
    'mood.4': 'Good',
    'mood.5': 'Thriving',
    'workload.light': 'Light',
    'workload.balanced': 'Balanced',
    'workload.heavy': 'Heavy',
    'workload.overloaded': 'Overloaded',

    // Growth categories
    'growth.milestone': 'Milestone',
    'growth.recognition': 'Recognition',
    'growth.skill': 'Skill Growth',
    'growth.career': 'Career Path',
    'growth.review': 'Review',

    // Pairs list
    'pairs.searchPlaceholder': 'Search partner or notes...',
    'pairs.filterRole': 'My Role',
    'pairs.filterStatus': 'Status',
    'pairs.emptyTitle': 'No 1-on-1 pairs yet',
    'pairs.emptyDesc': 'Create a private 1-on-1 pair with a manager or teammate to start recurring check-ins.',
    'pairs.col.partner': 'Partner',
    'pairs.col.role': 'My Role',
    'pairs.col.cadence': 'Cadence & Next',
    'pairs.col.actions': 'Actions',
    'pairs.col.pulse': 'Latest Pulse',
    'pairs.col.status': 'Status',
    'pairs.nextSession': 'Next',
    'pairs.sessionsCount': 'sessions',
    'pairs.pause': 'Pause Pair',
    'pairs.resume': 'Resume Pair',
    'pairs.archive': 'Archive Pair',
    'pairs.deletePair': 'Delete Pair',

    // Workspace sub-tabs
    'ws.tab.sessions': 'Sessions',
    'ws.tab.pulse': 'Pulse Trends',
    'ws.tab.growth': 'Growth Timeline',
    'ws.noSession': 'No sessions yet',
    'ws.noSessionDesc': 'Start your first 1-on-1 session with an agenda template.',
    'ws.remind': 'Send Reminder',
    'ws.reminded': 'Reminded',
    'ws.completeSession': 'Mark Completed',
    'ws.reopenSession': 'Reopen',
    'ws.deleteSession': 'Delete Session',
    'ws.summaryLabel': 'Shared Session Summary',
    'ws.summaryPlaceholder': 'Capture key takeaways and shared alignment from this session...',

    // Agendas
    'agenda.title': 'Collaborative Agenda & Notes',
    'agenda.placeholder': 'Add a discussion topic for this session...',
    'agenda.add': 'Add Topic',
    'agenda.notesPlaceholder': 'Add shared discussion notes...',
    'agenda.empty': 'No agenda topics yet. Both sides can add topics anytime.',
    'agenda.discussed': 'Discussed',

    // Actions
    'action.title': 'Action Items',
    'action.placeholder': 'Add a follow-up action item...',
    'action.add': 'Add Action',
    'action.rolledFrom': 'Rolled from',
    'action.rolloverTimes': 'x rolled',
    'action.convertTask': 'To Task',
    'action.convertedTask': 'Task Created',
    'action.empty': 'No action items yet. Open items automatically roll over into the next session.',
    'action.scope.all': 'All',
    'action.scope.mine': 'Mine',
    'action.scope.partner': 'Partner',
    'action.scope.rolled': 'Rolled-Over',
    'action.scope.overdue': 'Overdue',
    'action.overdueBadge': 'Overdue',
    'action.status.open': 'Open',
    'action.status.done': 'Done',
    'action.searchPlaceholder': 'Search action item, owner, or partner...',
    'action.goSession': 'Open Session',

    // Private Notes
    'private.title': 'Personal Private Notes',
    'private.badge': 'Only Visible to You',
    'private.notice': 'Strictly isolated: readable and writable only by you. Neither your partner nor system administrators can view it.',
    'private.placeholder': 'Write confidential observations, coaching prompts, or personal reflections...',
    'private.autosaving': 'Saving...',
    'private.savedAt': 'Saved automatically',
    'private.unsaved': 'Unsaved',

    // Pulse
    'pulse.title': 'Mood & Workload Check-in',
    'pulse.moodLabel': 'Mood Level (1–5)',
    'pulse.workloadLabel': 'Current Workload',
    'pulse.commentPlaceholder': 'Add a brief reflection or support request (optional)...',
    'pulse.saveBtn': 'Save Check-in',
    'pulse.partnerPulse': 'Partner Check-in',
    'pulse.notCheckedIn': 'Not checked in',
    'pulse.trendTitle': 'Mood & Workload Trend',
    'pulse.trendEmpty': 'Log at least one check-in to visualize trends.',
    'pulse.historyTitle': 'Session Pulse History',

    // Growth
    'growth.empty': 'No growth records yet',
    'growth.emptyDesc': 'Log milestones, recognitions, skill goals, career plans, and periodic reviews.',

    // Templates
    'tpl.builtin': 'Built-in',
    'tpl.custom': 'Personal',
    'tpl.itemsCount': 'topics',
    'tpl.emptyCustom': 'No custom templates yet',

    // Global Search
    'search.title': 'Cross-Session Search',
    'search.subtitle': 'Searches only your accessible 1-on-1 pairs and your own private notes',
    'search.placeholder': 'Search agendas, summaries, actions, growth logs, or private notes...',
    'search.scope.all': 'All',
    'search.scope.agenda': 'Agendas',
    'search.scope.action': 'Actions',
    'search.scope.growth': 'Growth',
    'search.scope.private': 'Private',
    'search.emptyPrompt': 'Type keywords to search across all your 1-on-1 pairs and sessions',
    'search.noResults': 'No matching 1-on-1 records found',
    'search.jumpHint': 'Jump to session',

    // Team Health
    'health.privacyNotice': 'Privacy-safe overview: aggregates only your active direct-report 1-on-1 pairs. Never includes other teams or any private notes.',
    'health.kpi.directReports': 'Direct Reports',
    'health.kpi.atRisk': 'Needs Attention',
    'health.kpi.overdue': '>3 Weeks Overdue',
    'health.kpi.overload': 'Consecutive Overload',
    'health.risk.high': 'High Priority',
    'health.risk.warning': 'Watch',
    'health.risk.healthy': 'Healthy',
    'health.tag.overdue_21d': '>3 Weeks Overdue',
    'health.tag.consecutive_overload': 'Consecutive Overload',
    'health.tag.low_mood': 'Low Mood Care',
    'health.tag.rolled_backlog': 'Rolled Backlog',
    'health.daysAgo': 'd ago',
    'health.today': 'Today',
    'health.noSessionYet': 'No session yet',
    'health.lastSession': 'Last 1-on-1',
    'health.rolledBacklog': 'Rolled Actions',
    'health.recentTrend': 'Recent Mood & Load',
    'health.startSession': 'Start Session',
    'health.sendCare': 'Send Care Nudge',
    'health.careSent': 'Care reminder sent',
    'health.empty': 'No active direct reports yet',
    'health.emptyDesc': 'Create active 1-on-1 pairs as a manager to monitor cadence, workload, and mood signals here.',

    // Pre-meeting Async Check-in
    'checkin.title': 'Pre-Meeting Async Check-in',
    'checkin.badge.submitted': 'Submitted',
    'checkin.badge.pending': 'Pending',
    'checkin.syncedBadge': 'Check-in',
    'checkin.customize': 'Edit Questions',
    'checkin.doneCustomize': 'Save Questions',
    'checkin.remind': 'Send Check-in Nudge',
    'checkin.reminded': 'Nudge Sent',
    'checkin.answerPlaceholder': 'Share brief highlights or blockers; synced automatically into agenda...',
    'checkin.helper': 'Non-empty answers automatically sync into collaborative agenda topics and session summary (idempotent on re-submit).',
    'checkin.submit': 'Submit & Sync Agenda',
    'checkin.submitting': 'Submitting...',

    // Review Report
    'report.title': 'Growth Review Report',
    'report.privacyNotice': 'Privacy-safe export: all personal private notes are automatically excluded for performance reviews and promotion packets.',
    'report.preset.quarter': 'Last Quarter',
    'report.preset.halfYear': 'Last 6 Months',
    'report.preset.year': 'Last Year',
    'report.preset.all': 'All Time',
    'report.copyMd': 'Copy Markdown',
    'report.printPdf': 'A4 Print / Save PDF',
    'report.sessions': 'Total Sessions',
    'report.actionsDone': 'Completed Actions',
    'report.avgMood': 'Avg Mood Score',
    'report.growthTotal': 'Growth Records',
    'report.workloadDist': 'Workload Distribution',
    'report.growthByCat': 'Growth Milestones & Recognitions',
    'report.sessionHighlights': 'Core Session Highlights',
    'report.copiedToast': 'Review report Markdown copied to clipboard',
  },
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
  if (currentLocale === next) return
  currentLocale = next
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn()
}

interface LocaleContextValue {
  locale: Locale
  t: (key: string) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  t: (k) => k,
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    const sync = () => setLocale(currentLocale)
    listeners.add(sync)
    sync()
    return () => {
      listeners.delete(sync)
    }
  }, [])

  const t = (key: string): string =>
    MESSAGES[locale][key] ?? MESSAGES.zh[key] ?? key

  return createElement(LocaleContext.Provider, { value: { locale, t } }, children)
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
