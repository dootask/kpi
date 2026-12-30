import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type Locale = 'zh' | 'en'

const messages = {
  zh: {
    appTitle: '入离职与转正中心',
    tabOverview: '总览看板',
    tabMyOnboarding: '我的入职',
    tabProbation: '转正评估',
    tabTemplates: '模板库',
    initiateProcess: '发起流程',
    initiateShort: '发起',
    newTemplate: '新建模板',
    newTemplateShort: '新建',
    exportExcel: '导出台账',
    exportExcelShort: '导出',
    scanAlerts: '提醒巡检',

    kpiActiveOnboarding: '进行中入职',
    kpiProbationDueSoon: '即将转正 (14天内)',
    kpiActiveOffboarding: '进行中离职',
    kpiOverdueItems: '逾期未办清单',

    type_all: '全部流程',
    type_onboarding: '新员工入职',
    type_offboarding: '离职交接',

    status_all: '全部状态',
    status_in_progress: '进行中',
    status_probation_review: '待转正评估',
    status_completed: '已办结归档',
    status_cancelled: '已取消',

    role_hr: 'HR',
    role_it: 'IT 负责人',
    role_manager: '直属主管',
    role_mentor: '导师',
    role_employee: '员工本人',

    stage_pre_3d: '入职前 3 天',
    stage_day_1: '入职当天',
    stage_week_1: '第 1 周',
    stage_day_30: '第 30 天',
    stage_day_60: '第 60 天',
    stage_day_90: '第 90 天',
    stage_work_handover: '工作与文档交接',
    stage_asset_recovery: '固定资产回收',
    stage_account_revoke: '系统账号与密钥注销',
    stage_payroll_settlement: '薪酬社保结算',

    decision_pending: '待评估',
    decision_regular: '按期转正',
    decision_early: '提前转正',
    decision_extended: '延长试用期',
    decision_terminated: '不予录用',

    searchPlaceholder: '搜索员工姓名、岗位、部门或主管...',
    deptAll: '全部部门',
    probationSoonOnly: '仅看即将转正',
    resetFilters: '重置',
    noProcesses: '暂无符合条件的入离职流程档案',
    noProcessesHint: '点击右上角「发起入/离职」按模板一键生成时间轴清单',
    mandatoryTag: '强制签收',
    overdueTag: '已逾期',
    probationDueIn: '天内转正',
    probationOverdue: '转正已超期',
    probationToday: '今日转正到期',
    pendingDooTaskTasks: '项未完结工作区任务',
    startDateLabel: '入职日期',
    leaveDateLabel: '最后工作日',
    probationEndLabel: '试用期截止',
    progressLabel: '清单进度',
    mandatoryProgress: '强制签收',
    deptOnTimeTitle: '各部门清单按期完成率',
    deptOnTimeRate: '按期率',
    deptItems: '清单项',

    // My Onboarding Pass
    myWelcomeTitle: '欢迎加入团队',
    myWelcomeSub: '这是你的专属入职通关指南，按时间轴逐项完成，遇到问题随时联系导师或主管。',
    myProgressTitle: '我的入职通关进度',
    myMentorCard: '我的导师',
    myManagerCard: '直属主管',
    myHrCard: '对接 HR',
    myItCard: 'IT 支持',
    myTodayAndPending: '待办与近期通关项',
    myCompletedItems: '已完成通关项',
    myResourcesTitle: '新人直达资料库',
    myOpenResource: '打开资料',
    myGoSelfReview: '去填写转正自评',
    myEmptyTitle: '当前账号暂无进行中的个人入职流程',
    myEmptyHint: '如果您是 HR 或管理员，可在下方切换预览任意新员工的入职通关视角。',
    previewEmployee: '预览新员工视角',

    // Probation View
    probationAll: '全部入职员工',
    probationSoonFilter: '14 天内即将转正',
    probationPendingFilter: '待主管确认',
    probationDoneFilter: '已确认结论',
    selfSubmitted: '自评已交',
    selfNotSubmitted: '待自评',
    mentorSubmitted: '导师已评',
    mentorNotSubmitted: '待导师评',
    openProbationReview: '进入转正评估',
    noProbationItems: '暂无匹配的试用期员工档案',

    // Templates View
    templatesEmpty: '暂无流程模板',
    useTemplate: '使用此模板发起',
    editTemplate: '编辑模板',
    deleteTemplate: '删除',
    templateDefaultBadge: '默认',
    itemsUnit: '项清单',
    mandatoryCount: '项强制签收',
    offsetDaysLabel: '偏移天数',

    // Drawer
    drawerChecklist: '清单与签收',
    drawerProbation: '转正评估',
    drawerAttachments: '签收附件',
    drawerTimeline: '操作时间线',
    remindPending: '一键催办',
    completeProcess: '办结归档',
    completeOffboarding: '办结离职',
    deleteProcess: '删除档案',
    mandatoryGateTitle: '离职/办结安全门禁拦截',
    mandatoryGateDesc: '以下强制签收项尚未完成，必须全部核验签收后方可办结，以防固定资产漏收或账号密钥未注销：',
    dispatchTask: '派发任务',
    dispatchedTask: '已派发',
    signoffNotePlaceholder: '输入签收说明（如资产编号、密钥轮换记录等）...',
    confirmSignoff: '确认签收',
    reopenItem: '撤回',
    addAdhocItem: '追加清单项',
    itemTitlePlaceholder: '清单项标题',
    saveItem: '添加',
    cancel: '取消',
    save: '保存',
    saving: '保存中...',
    close: '关闭',

    // Probation form
    selfReviewSection: '一、员工转正自评',
    selfSummaryLabel: '试用期工作总结',
    selfAchievementsLabel: '核心产出与业绩亮点',
    submitSelfReview: '提交员工自评',
    mentorSection: '二、导师评语',
    mentorCommentLabel: '导师融入与带教评语',
    submitMentorReview: '提交导师评语',
    managerSection: '三、直属主管综合评分与转正结论',
    scorePerformance: '工作绩效与产出',
    scoreCollaboration: '团队协作与沟通',
    scoreCulture: '文化认同与自驱力',
    managerCommentLabel: '主管综合评价',
    decisionLabel: '转正结论',
    extendedToDateLabel: '延长试用期至',
    submitManagerDecision: '确认审批结论并归档',

    // Attachments
    uploadAttachment: '上传签收单 / 证明材料',
    uploadHint: '仅支持 JPG / PNG / WebP / PDF（≤ 10MB），自动拦截脚本与 SVG，预览与下载走 60 秒一次性安全短链',
    previewFile: '安全预览',
    downloadFile: '下载',
    noAttachments: '暂无上传的签收附件',
    noTimeline: '暂无时间线记录',

    // Modal: New Process
    modalNewTitle: '发起员工入离职流程',
    pickFromDooTask: '从通讯录选择',
    pickGroupFromDooTask: '选择通知群',
    clearSelection: '清除',
    employeeLabel: '员工（选人或手填待入职姓名）',
    employeeNamePlaceholder: '输入待入职员工姓名，或点击右侧从通讯录选人',
    jobTitleLabel: '岗位名称',
    jobTitlePlaceholder: '如：高级后端工程师',
    departmentLabel: '所属部门',
    departmentPlaceholder: '选择或输入部门名称',
    templateLabel: '选用流程模板',
    leaveReasonLabel: '离职原因',
    leaveReasonPlaceholder: '如：个人职业发展 / 家庭原因',
    notifyGroupLabel: '关联通知群（可选）',
    targetProjectLabel: '默认派单项目（可选）',
    notesLabel: '备注与特别交接说明',
    createProcessBtn: '立即生成时间轴清单',
    checkingPendingTasks: '正在查询该员工在工作区中的未完结任务...',
    detectedPendingTasksPrefix: '检测到该员工在工作区中有',
    detectedPendingTasksSuffix: '项未完结任务，已自动记入离职交接提醒！',

    // Modal: Template Editor
    modalTplCreateTitle: '新建岗位入离职模板',
    modalTplEditTitle: '编辑流程模板',
    tplNameLabel: '模板名称',
    tplNamePlaceholder: '如：研发工程师入职 / 标准离职回收',
    tplTypeLabel: '适用流程类型',
    tplDescLabel: '模板说明',
    tplItemsLabel: '时间轴清单项配置',
    addTplItem: '添加清单项',
    resourceLabelPlaceholder: '关联资料名称（如：员工手册）',
    resourceUrlPlaceholder: '资料链接（如：/apps/wiki/... 或 /apps/academy/...）',

    // Confirmations & Toasts
    confirmDeleteProcessTitle: '删除流程档案',
    confirmDeleteProcessBody: '确定要删除该员工的入离职档案及所有清单记录吗？此操作不可撤销。',
    confirmDeleteTplTitle: '删除模板',
    confirmDeleteTplBody: '确定要删除该流程模板吗？不会影响已发起的流程档案。',
    confirmCompleteTitle: '确认办结归档',
    confirmCompleteBody: '确认所有交接与签收项已完成并正式办结此流程？',
    toastCreated: '流程已创建并生成全部时间轴清单',
    toastCompleted: '流程已正式办结归档',
    toastReminded: '已向待办负责人发送催办通知',
    toastExported: '双工作表 Excel 已生成，正在下载',
    toastDispatched: '已派发为协作任务',
    toastSaved: '保存成功',
    toastDeleted: '已删除',
    toastUploaded: '附件已安全上传',
    toastScanDone: '提醒巡检完成',
  },
  en: {
    appTitle: 'Onboarding & Offboarding',
    tabOverview: 'Overview',
    tabMyOnboarding: 'My Pass',
    tabProbation: 'Probation',
    tabTemplates: 'Templates',
    initiateProcess: 'New Process',
    initiateShort: 'New',
    newTemplate: 'New Template',
    newTemplateShort: 'New',
    exportExcel: 'Export Excel',
    exportExcelShort: 'Export',
    scanAlerts: 'Alert Scan',

    kpiActiveOnboarding: 'Active Onboarding',
    kpiProbationDueSoon: 'Probation Due (14d)',
    kpiActiveOffboarding: 'Active Offboarding',
    kpiOverdueItems: 'Overdue Items',

    type_all: 'All Types',
    type_onboarding: 'Onboarding',
    type_offboarding: 'Offboarding',

    status_all: 'All Statuses',
    status_in_progress: 'In Progress',
    status_probation_review: 'Probation Review',
    status_completed: 'Completed',
    status_cancelled: 'Cancelled',

    role_hr: 'HR',
    role_it: 'IT Owner',
    role_manager: 'Manager',
    role_mentor: 'Mentor',
    role_employee: 'Employee',

    stage_pre_3d: 'Pre-Day 3',
    stage_day_1: 'Day 1',
    stage_week_1: 'Week 1',
    stage_day_30: 'Day 30',
    stage_day_60: 'Day 60',
    stage_day_90: 'Day 90',
    stage_work_handover: 'Work & Doc Handover',
    stage_asset_recovery: 'Asset Recovery',
    stage_account_revoke: 'Account & Secret Revoke',
    stage_payroll_settlement: 'Payroll Settlement',

    decision_pending: 'Pending',
    decision_regular: 'Confirmed Regular',
    decision_early: 'Early Confirmation',
    decision_extended: 'Probation Extended',
    decision_terminated: 'Not Confirmed',

    searchPlaceholder: 'Search employee, title, department, manager...',
    deptAll: 'All Departments',
    probationSoonOnly: 'Probation ≤14d',
    resetFilters: 'Reset',
    noProcesses: 'No onboarding or offboarding processes found',
    noProcessesHint: 'Click "New Process" to instantiate a timeline checklist from a template.',
    mandatoryTag: 'Mandatory',
    overdueTag: 'Overdue',
    probationDueIn: 'd to probation end',
    probationOverdue: 'Probation overdue',
    probationToday: 'Probation ends today',
    pendingDooTaskTasks: 'pending workspace tasks',
    startDateLabel: 'Start Date',
    leaveDateLabel: 'Last Day',
    probationEndLabel: 'Probation End',
    progressLabel: 'Progress',
    mandatoryProgress: 'Mandatory',
    deptOnTimeTitle: 'Department On-Time Completion Rate',
    deptOnTimeRate: 'On-Time',
    deptItems: 'items',

    myWelcomeTitle: 'Welcome to the Team',
    myWelcomeSub: 'Your personal onboarding roadmap. Complete milestones step by step and reach out to your mentor or manager anytime.',
    myProgressTitle: 'My Onboarding Progress',
    myMentorCard: 'My Mentor',
    myManagerCard: 'Direct Manager',
    myHrCard: 'HR Partner',
    myItCard: 'IT Support',
    myTodayAndPending: 'Pending & Upcoming Tasks',
    myCompletedItems: 'Completed Milestones',
    myResourcesTitle: 'Quick Access Resources',
    myOpenResource: 'Open Resource',
    myGoSelfReview: 'Submit Probation Self-Review',
    myEmptyTitle: 'No active onboarding process linked to your account',
    myEmptyHint: 'HR or admins can preview any new hire’s personal pass view below.',
    previewEmployee: 'Preview Employee View',

    probationAll: 'All Onboarding',
    probationSoonFilter: 'Due in 14d',
    probationPendingFilter: 'Pending Decision',
    probationDoneFilter: 'Decided',
    selfSubmitted: 'Self-Review Done',
    selfNotSubmitted: 'Awaiting Self',
    mentorSubmitted: 'Mentor Done',
    mentorNotSubmitted: 'Awaiting Mentor',
    openProbationReview: 'Review Probation',
    noProbationItems: 'No matching probation records',

    templatesEmpty: 'No templates yet',
    useTemplate: 'Use Template',
    editTemplate: 'Edit',
    deleteTemplate: 'Delete',
    templateDefaultBadge: 'Default',
    itemsUnit: 'items',
    mandatoryCount: 'mandatory',
    offsetDaysLabel: 'Due Offset (d)',

    drawerChecklist: 'Checklist',
    drawerProbation: 'Probation',
    drawerAttachments: 'Attachments',
    drawerTimeline: 'Timeline',
    remindPending: 'Nudge',
    completeProcess: 'Finalize',
    completeOffboarding: 'Complete Offboarding',
    deleteProcess: 'Delete',
    mandatoryGateTitle: 'Mandatory Sign-Off Gate Blocked',
    mandatoryGateDesc: 'Complete and sign off all mandatory items below before closing this process to prevent asset or credential leaks:',
    dispatchTask: 'Dispatch Task',
    dispatchedTask: 'Dispatched',
    signoffNotePlaceholder: 'Sign-off note (asset ID, vault rotation confirmation)...',
    confirmSignoff: 'Sign Off',
    reopenItem: 'Reopen',
    addAdhocItem: 'Add Checklist Item',
    itemTitlePlaceholder: 'Checklist item title',
    saveItem: 'Add',
    cancel: 'Cancel',
    save: 'Save',
    saving: 'Saving...',
    close: 'Close',

    selfReviewSection: '1. Employee Self-Evaluation',
    selfSummaryLabel: 'Probation Summary',
    selfAchievementsLabel: 'Key Deliverables & Achievements',
    submitSelfReview: 'Submit Self-Review',
    mentorSection: '2. Mentor Feedback',
    mentorCommentLabel: 'Mentor Evaluation & Onboarding Notes',
    submitMentorReview: 'Submit Mentor Feedback',
    managerSection: '3. Manager Scorecard & Final Decision',
    scorePerformance: 'Performance & Delivery',
    scoreCollaboration: 'Collaboration & Communication',
    scoreCulture: 'Culture & Ownership',
    managerCommentLabel: 'Manager Overall Assessment',
    decisionLabel: 'Decision',
    extendedToDateLabel: 'Extend Probation Until',
    submitManagerDecision: 'Approve Decision & Archive',

    uploadAttachment: 'Upload Handover Proof / Document',
    uploadHint: 'JPG / PNG / WebP / PDF only (≤ 10MB). Scripts & SVG blocked; downloads use 60s single-use links.',
    previewFile: 'Preview',
    downloadFile: 'Download',
    noAttachments: 'No attachments uploaded yet',
    noTimeline: 'No timeline events yet',

    modalNewTitle: 'Start Onboarding / Offboarding',
    pickFromDooTask: 'Pick Member',
    pickGroupFromDooTask: 'Pick Group',
    clearSelection: 'Clear',
    employeeLabel: 'Employee (pick user or enter pre-hire name)',
    employeeNamePlaceholder: 'Enter name or pick from team directory',
    jobTitleLabel: 'Job Title',
    jobTitlePlaceholder: 'e.g. Senior Backend Engineer',
    departmentLabel: 'Department',
    departmentPlaceholder: 'Select or enter department',
    templateLabel: 'Workflow Template',
    leaveReasonLabel: 'Departure Reason',
    leaveReasonPlaceholder: 'e.g. Career transition',
    notifyGroupLabel: 'Notification Group (Optional)',
    targetProjectLabel: 'Default Target Project (Optional)',
    notesLabel: 'Notes & Special Handover Instructions',
    createProcessBtn: 'Generate Timeline Checklist',
    checkingPendingTasks: 'Checking uncompleted workspace tasks...',
    detectedPendingTasksPrefix: 'Detected',
    detectedPendingTasksSuffix: 'uncompleted workspace tasks — recorded as handover reminder!',

    modalTplCreateTitle: 'Create Workflow Template',
    modalTplEditTitle: 'Edit Workflow Template',
    tplNameLabel: 'Template Name',
    tplNamePlaceholder: 'e.g. Engineering Onboarding',
    tplTypeLabel: 'Process Type',
    tplDescLabel: 'Description',
    tplItemsLabel: 'Timeline Checklist Items',
    addTplItem: 'Add Item',
    resourceLabelPlaceholder: 'Resource title (e.g. Employee Handbook)',
    resourceUrlPlaceholder: 'Resource URL (e.g. /apps/wiki/...)',

    confirmDeleteProcessTitle: 'Delete Process',
    confirmDeleteProcessBody: 'Delete this employee process and all its checklist records? This cannot be undone.',
    confirmDeleteTplTitle: 'Delete Template',
    confirmDeleteTplBody: 'Delete this template? Existing processes will not be affected.',
    confirmCompleteTitle: 'Confirm Finalization',
    confirmCompleteBody: 'Mark this process as completed and archive it?',
    toastCreated: 'Process created with timeline checklist',
    toastCompleted: 'Process completed and archived',
    toastReminded: 'Reminder sent to pending owners',
    toastExported: 'Dual-sheet Excel ready, downloading...',
    toastDispatched: 'Dispatched as workspace task',
    toastSaved: 'Saved',
    toastDeleted: 'Deleted',
    toastUploaded: 'Attachment uploaded safely',
    toastScanDone: 'Reminder scan completed',
  },
} as const

export type MessageKey = keyof (typeof messages)['zh']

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

const listeners = new Set<(next: Locale) => void>()
let currentLocale: Locale = readInitialLocale()

export function setAppLocale(next: Locale): void {
  if (currentLocale === next) return
  currentLocale = next
  for (const fn of listeners) fn(next)
}

interface LocaleContextValue {
  locale: Locale
  setLocale: (next: Locale) => void
  t: (key: MessageKey) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  setLocale: setAppLocale,
  t: (key) => messages.zh[key],
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(currentLocale)

  useEffect(() => {
    const onChange = (next: Locale) => setLocaleState(next)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  const t = (key: MessageKey) => messages[locale][key] ?? messages.zh[key]

  return createElement(
    LocaleContext.Provider,
    { value: { locale, setLocale: setAppLocale, t } },
    children,
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
