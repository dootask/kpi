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

const listeners = new Set<(loc: Locale) => void>()
let currentLocale: Locale = readInitialLocale()

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const fn of listeners) fn(next)
}

const dict: Record<Locale, Record<string, string>> = {
  zh: {
    appName: '技术报审',
    tabSubmittals: '报审台账',
    tabConditions: '条件与分发',
    tabDashboard: '效率看板',
    newSubmittal: '新建报审',
    importCsv: '导入',
    exportCsv: '导出',
    filters: '筛选',
    reset: '重置',
    allProjects: '全部项目',
    allTypes: '全部类型',
    allDisciplines: '全部专业',
    allStatuses: '全部状态',
    allRevisions: '全部版本',
    dateFrom: '起始日期',
    dateTo: '截止日期',
    colSubmittalNo: '报审编号',
    colTitle: '报审名称 / 适用区域',
    colDiscipline: '专业 / 类型',
    colRevision: '当前版本',
    colStatus: '状态',
    colClock: '工作日时钟',
    colConditions: '未闭条件',
    colDueDate: '截止日',
    emptyTitle: '暂无符合条件的技术报审记录',
    emptyDesc: '可调整筛选条件或新建材料、设备、样板与施工方案报审。',
    loading: '加载中…',
    standaloneNotice: '请在工作台内打开以使用完整身份鉴权与组织架构能力。',
    // Types
    type_material: '材料报审',
    type_equipment: '设备选型',
    type_sample: '样板/样品',
    type_plan: '施工方案',
    type_shop_drawing: '深化图',
    type_method_statement: '方法声明',
    // Disciplines
    disc_architecture: '建筑',
    disc_structure: '结构',
    disc_mep: '机电',
    disc_fire: '消防',
    disc_facade: '幕墙',
    disc_landscape: '园林',
    disc_civil: '土建',
    // Statuses
    status_draft: '草稿',
    status_precheck: '资料预检',
    status_under_review: '正式审查中',
    status_revise_required: '退回修订',
    status_approved_with_conditions: '有条件批准',
    status_approved: '已批准',
    status_distributed: '受控已发行',
    status_superseded: '已替代失效',
    // Roles
    role_supervisor: '监理审查',
    role_designer: '设计审查',
    role_owner: '业主代表',
    role_specialist: '专项顾问',
    // Detail tabs
    detailOverview: '概览',
    detailRevisions: '预检与版本',
    detailReview: '会签与批注',
    detailConditions: '条件与附件',
    detailDistribute: '受控发行',
    // KPI
    kpiFirstPass: '首次通过率',
    kpiAvgRounds: '平均审查轮次',
    kpiOverdue: '逾期报审',
    kpiOpenConds: '未关闭条件',
    kpiAvgClosure: '条件关闭均值',
    kpiWorkdayAvg: '平均审查工作日',
    kpiPendingAck: '待签收确认',
    kpiSuperseded: '历史失效版本',
    overdueTag: '已逾期',
    pausedTag: '时钟已暂停',
    workdaysUnit: '工作日',
    hoursUnit: '小时',
    roundsUnit: '轮',
    // Actions
    cancel: '取消',
    save: '保存',
    submit: '提交',
    close: '关闭',
    delete: '删除',
    download: '下载',
    share: '外部分享',
    addTask: '转跟进任务',
    aiCheck: 'AI 只读合规核查',
    pauseClock: '暂停时钟',
    resumeClock: '恢复时钟',
    precheckPass: '预检通过',
    precheckReject: '缺项退回（不占轮次）',
    submitReview: '发起正式审查',
    newRevision: '创建下一修订版',
    closeCondition: '闭环条件',
    distributeNow: '生成带水印受控发行包',
    acknowledgeNow: '确认已阅签收',
    downloadPackage: '下载水印发行包 PDF',
    uploadFile: '上传报审附件',
    addComment: '添加页码批注',
    submitDecision: '提交审查结论',
    supersededBanner: '该版本已被新版本替代失效，请下载最新受控有效版本。',
  },
  en: {
    appName: 'Technical Submittal',
    tabSubmittals: 'Submittals',
    tabConditions: 'Conditions & Issue',
    tabDashboard: 'Metrics',
    newSubmittal: 'New Submittal',
    importCsv: 'Import',
    exportCsv: 'Export',
    filters: 'Filters',
    reset: 'Reset',
    allProjects: 'All Projects',
    allTypes: 'All Types',
    allDisciplines: 'All Disciplines',
    allStatuses: 'All Statuses',
    allRevisions: 'All Revisions',
    dateFrom: 'From Date',
    dateTo: 'To Date',
    colSubmittalNo: 'Submittal No.',
    colTitle: 'Title & Applicable Zones',
    colDiscipline: 'Discipline / Type',
    colRevision: 'Revision',
    colStatus: 'Status',
    colClock: 'Workday Clock',
    colConditions: 'Open Conds',
    colDueDate: 'Due Date',
    emptyTitle: 'No matching technical submittals',
    emptyDesc: 'Adjust explicit filters or create a new submittal package.',
    loading: 'Loading…',
    standaloneNotice: 'Open inside the workspace for full identity authentication and organization directory integration.',
    type_material: 'Material',
    type_equipment: 'Equipment',
    type_sample: 'Sample / Mockup',
    type_plan: 'Construction Plan',
    type_shop_drawing: 'Shop Drawing',
    type_method_statement: 'Method Statement',
    disc_architecture: 'Architecture',
    disc_structure: 'Structure',
    disc_mep: 'MEP',
    disc_fire: 'Fire Protection',
    disc_facade: 'Facade',
    disc_landscape: 'Landscape',
    disc_civil: 'Civil',
    status_draft: 'Draft',
    status_precheck: 'Precheck',
    status_under_review: 'Under Review',
    status_revise_required: 'Revise Required',
    status_approved_with_conditions: 'Approved w/ Cond.',
    status_approved: 'Approved',
    status_distributed: 'Distributed',
    status_superseded: 'Superseded',
    role_supervisor: 'Supervisor',
    role_designer: 'Designer',
    role_owner: 'Owner Rep',
    role_specialist: 'Specialist',
    detailOverview: 'Overview',
    detailRevisions: 'Precheck & Revs',
    detailReview: 'Review & Pages',
    detailConditions: 'Conditions & Files',
    detailDistribute: 'Distribution',
    kpiFirstPass: 'First-Pass Rate',
    kpiAvgRounds: 'Avg. Rounds',
    kpiOverdue: 'Overdue',
    kpiOpenConds: 'Open Conditions',
    kpiAvgClosure: 'Condition Closure',
    kpiWorkdayAvg: 'Avg. Workday Clock',
    kpiPendingAck: 'Pending Acks',
    kpiSuperseded: 'Superseded Revs',
    overdueTag: 'Overdue',
    pausedTag: 'Clock Paused',
    workdaysUnit: 'workdays',
    hoursUnit: 'hrs',
    roundsUnit: 'rounds',
    cancel: 'Cancel',
    save: 'Save',
    submit: 'Submit',
    close: 'Close',
    delete: 'Delete',
    download: 'Download',
    share: 'Share',
    addTask: 'Follow-up Task',
    aiCheck: 'AI Read-Only Check',
    pauseClock: 'Pause Clock',
    resumeClock: 'Resume Clock',
    precheckPass: 'Pass Precheck',
    precheckReject: 'Return Missing (No Round)',
    submitReview: 'Submit for Review',
    newRevision: 'Create Next Revision',
    closeCondition: 'Close Condition',
    distributeNow: 'Issue Watermarked Package',
    acknowledgeNow: 'Acknowledge Receipt',
    downloadPackage: 'Download Watermarked PDF',
    uploadFile: 'Upload Document',
    addComment: 'Add Page Comment',
    submitDecision: 'Record Decision',
    supersededBanner: 'This revision is superseded. Please use the latest controlled revision.',
  },
}

interface I18nCtx {
  locale: Locale
  t: (key: string) => string
}

const I18nContext = createContext<I18nCtx>({
  locale: currentLocale,
  t: (k) => dict.zh[k] ?? k,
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

  const t = (key: string) => dict[locale]?.[key] ?? dict.zh[key] ?? key

  return (
    <I18nContext.Provider value={{ locale, t }}>{children}</I18nContext.Provider>
  )
}

export function useI18n(): I18nCtx {
  return useContext(I18nContext)
}
