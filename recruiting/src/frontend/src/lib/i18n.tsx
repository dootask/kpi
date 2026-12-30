import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type AppLocale = 'zh' | 'en'

const dict = {
  zh: {
    appTitle: '招聘看板',
    tabCandidates: '候选人',
    tabJobs: '职位管理',
    tabAnalytics: '招聘分析',
    addCandidate: '录入候选人',
    addCandidateShort: '录入',
    createJob: '发布职位',
    createJobShort: '发布',
    exportExcel: '导出 Excel',
    exportExcelShort: '导出',
    viewKanban: '看板',
    viewList: '列表',
    searchCandidates: '搜索姓名、编号、手机或职位...',
    searchJobs: '搜索职位名称、部门或地点...',
    allJobs: '全部职位',
    allStages: '全部阶段',
    allSources: '全部来源',
    allStatus: '全部状态',
    allDepartments: '全部部门',
    filter: '筛选',
    reset: '重置',
    showRejected: '淘汰归档',
    hideRejected: '收起淘汰',
    stage_new: '新投递',
    stage_screening: '初筛通过',
    stage_interview_1: '一面',
    stage_interview_2: '复试',
    stage_offer: 'Offer',
    stage_hired: '已入职',
    stage_rejected: '淘汰归档',
    source_portal: '公开门户',
    source_referral: '内部推荐',
    source_direct: '主动寻访',
    source_agency: '猎头渠道',
    source_campus: '校园招聘',
    emp_full_time: '全职',
    emp_intern: '实习',
    emp_part_time: '兼职',
    emp_contractor: '外包',
    jobStatus_open: '招聘中',
    jobStatus_paused: '已暂停',
    jobStatus_closed: '已关闭',
    rec_strong_yes: '强烈推荐',
    rec_recommend: '推荐',
    rec_undecided: '待定',
    rec_no: '不推荐',
    advanceStage: '推进至',
    sendOffer: '录用发 Offer',
    rejectArchive: '淘汰归档',
    restoreCandidate: '恢复跟进',
    publicPortalBtn: '公开招聘门户',
    shareAndEmbed: '分享 / 嵌入',
    copyLink: '复制链接',
    copied: '已复制到剪贴板',
    edit: '编辑',
    delete: '删除',
    cancel: '取消',
    save: '保存',
    saving: '保存中...',
    loading: '加载中...',
    emptyCandidates: '暂无符合条件的候选人',
    emptyJobs: '暂无符合条件的职位',
    resumeTitle: '简历附件',
    previewPdf: '安全预览 PDF',
    downloadResume: '下载简历',
    uploadResume: '上传 / 替换简历',
    noResumeYet: '暂未上传简历附件',
    resumePolicyHint: '仅支持 .pdf / .doc / .docx，单文件 ≤ 10MB',
    interviewsTitle: '面试安排',
    scheduleInterview: '安排面试',
    createTask: '创建面试待办',
    evaluationsTitle: '结构化面评',
    submitEvaluation: '提交面评',
    scoreSkill: '专业能力',
    scoreCommunication: '沟通协作',
    scoreCulture: '岗位匹配',
    recommendationLabel: '综合结论',
    commentPlaceholder: '填写候选人亮点、待考察点或综合面评纪要...',
    kpiOpenJobs: '在招职位',
    kpiActiveCandidates: '活跃候选人',
    kpiInterviewsWeek: '本周待面试',
    kpiOfferRate: 'Offer 转化率',
    funnelTitle: '阶段转化漏斗',
    jobProgressTitle: '职位招聘进度（已入职 / HC）',
    sourceDistTitle: '候选人来源分布',
    publicPortalTitle: '加入我们 · 热招职位',
    publicPortalSubtitle: '探索开放岗位，在线投递简历，与优秀团队共创未来',
    publicAllTypes: '全部类型',
    publicApplyNow: '查看详情与投递',
    publicBackToList: '返回全部职位',
    publicApplyTitle: '在线投递该职位',
    publicSubmitApply: '提交简历投递',
    publicSubmitting: '正在提交...',
    publicAppliedTitle: '投递成功，感谢您的申请！',
    publicAppliedDesc: '招聘负责人已收到通知，请妥善保存以下投递编号以便查询进度。',
    publicAppCode: '投递编号',
    publicNotFound: '该职位暂未开放或已结束招聘',
  },
  en: {
    appTitle: 'Recruiting',
    tabCandidates: 'Candidates',
    tabJobs: 'Jobs',
    tabAnalytics: 'Analytics',
    addCandidate: 'Add Candidate',
    addCandidateShort: 'Add',
    createJob: 'New Job',
    createJobShort: 'New',
    exportExcel: 'Export Excel',
    exportExcelShort: 'Export',
    viewKanban: 'Board',
    viewList: 'List',
    searchCandidates: 'Search name, code, phone or role...',
    searchJobs: 'Search job title, department or city...',
    allJobs: 'All Jobs',
    allStages: 'All Stages',
    allSources: 'All Sources',
    allStatus: 'All Status',
    allDepartments: 'All Departments',
    filter: 'Filter',
    reset: 'Reset',
    showRejected: 'Rejected',
    hideRejected: 'Hide Rejected',
    stage_new: 'New',
    stage_screening: 'Screening',
    stage_interview_1: 'Interview 1',
    stage_interview_2: 'Interview 2',
    stage_offer: 'Offer',
    stage_hired: 'Hired',
    stage_rejected: 'Rejected',
    source_portal: 'Career Portal',
    source_referral: 'Referral',
    source_direct: 'Direct',
    source_agency: 'Agency',
    source_campus: 'Campus',
    emp_full_time: 'Full-time',
    emp_intern: 'Intern',
    emp_part_time: 'Part-time',
    emp_contractor: 'Contractor',
    jobStatus_open: 'Open',
    jobStatus_paused: 'Paused',
    jobStatus_closed: 'Closed',
    rec_strong_yes: 'Strong Yes',
    rec_recommend: 'Recommend',
    rec_undecided: 'Undecided',
    rec_no: 'No Hire',
    advanceStage: 'Move to',
    sendOffer: 'Send Offer',
    rejectArchive: 'Reject',
    restoreCandidate: 'Restore',
    publicPortalBtn: 'Career Portal',
    shareAndEmbed: 'Share / Embed',
    copyLink: 'Copy Link',
    copied: 'Copied to clipboard',
    edit: 'Edit',
    delete: 'Delete',
    cancel: 'Cancel',
    save: 'Save',
    saving: 'Saving...',
    loading: 'Loading...',
    emptyCandidates: 'No candidates match the current filters',
    emptyJobs: 'No jobs match the current filters',
    resumeTitle: 'Resume',
    previewPdf: 'Preview PDF',
    downloadResume: 'Download',
    uploadResume: 'Upload / Replace',
    noResumeYet: 'No resume uploaded yet',
    resumePolicyHint: 'Only .pdf / .doc / .docx up to 10MB',
    interviewsTitle: 'Interviews',
    scheduleInterview: 'Schedule Interview',
    createTask: 'Create Interview Todo',
    evaluationsTitle: 'Scorecards',
    submitEvaluation: 'Submit Scorecard',
    scoreSkill: 'Technical / Role Skill',
    scoreCommunication: 'Communication',
    scoreCulture: 'Role & Culture Fit',
    recommendationLabel: 'Recommendation',
    commentPlaceholder: 'Key strengths, risks, and overall interview summary...',
    kpiOpenJobs: 'Open Jobs',
    kpiActiveCandidates: 'Active Pipeline',
    kpiInterviewsWeek: 'Interviews This Week',
    kpiOfferRate: 'Offer Rate',
    funnelTitle: 'Stage Conversion Funnel',
    jobProgressTitle: 'Hiring Progress (Hired / HC)',
    sourceDistTitle: 'Candidate Sources',
    publicPortalTitle: 'Join Our Team · Open Roles',
    publicPortalSubtitle: 'Explore open positions and apply online directly',
    publicAllTypes: 'All Types',
    publicApplyNow: 'View & Apply',
    publicBackToList: 'All Open Roles',
    publicApplyTitle: 'Apply for this Position',
    publicSubmitApply: 'Submit Application',
    publicSubmitting: 'Submitting...',
    publicAppliedTitle: 'Application Submitted!',
    publicAppliedDesc:
      'Our hiring team has been notified. Save your application code below for future reference.',
    publicAppCode: 'Application Code',
    publicNotFound: 'This role is no longer accepting applications',
  },
} as const

export type MessageKey = keyof (typeof dict)['zh']

export function normalizeLocale(raw?: string | null): AppLocale {
  const s = (raw || '').trim().toLowerCase()
  if (!s) return 'zh'
  return s === 'zh' || s.startsWith('zh-') || s.startsWith('zh_') ? 'zh' : 'en'
}

function detectInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language || 'zh')
}

let currentLocale: AppLocale = detectInitialLocale()
const listeners = new Set<(loc: AppLocale) => void>()

export function setAppLocale(loc: AppLocale): void {
  if (currentLocale === loc) return
  currentLocale = loc
  for (const fn of listeners) fn(loc)
}

interface LocaleContextValue {
  locale: AppLocale
  t: (key: MessageKey) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  t: (key) => dict.zh[key],
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>(() => currentLocale)

  useEffect(() => {
    const onChange = (next: AppLocale) => setLocale(next)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  const t = (key: MessageKey) => dict[locale][key]

  return createElement(
    LocaleContext.Provider,
    { value: { locale, t } },
    children,
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
