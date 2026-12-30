import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type AppLocale = 'zh' | 'en'

const messages = {
  zh: {
    appName: '邮件订阅',
    tabSubscribers: '订阅者',
    tabCampaigns: '活动编辑',
    tabQueue: '发送队列',
    tabSuppressions: '退订抑制',
    tabChannels: '通道与报告',
    refresh: '刷新',
    loading: '加载中…',
    authRequired: '请在工作台内打开邮件订阅应用以自动完成身份认证。',
    searchPlaceholder: '搜索姓名、邮箱或来源（按 / 聚焦）',
    all: '全部',
    reset: '重置',
    cancel: '取消',
    confirm: '确认',
    save: '保存',
    close: '关闭',
    create: '新建',
    exportCsv: '导出证明 CSV',
    exportEml: '导出 EML',
    preview: '预览',
    // KPIs
    kpiActive: '有效同意订户',
    kpiPending: '待双确认 / 隔离',
    kpiSuppressed: '工作区抑制条目',
    kpiInbox: '本地模拟收件箱',
    kpiUncertain: '待人工核实项',
    // Subscribers
    importCsv: 'CSV 导入名单',
    segmentsBtn: '分群预览与版本',
    publicFormBtn: '公开订阅入口',
    revealEmail: '显示完整邮箱',
    maskEmail: '脱敏显示',
    colSubscriber: '订户',
    colStatus: '同意状态',
    colGeneration: '同意代次',
    colSourceProof: '来源与证明',
    colListsTags: '名单 / 标签',
    colActions: '操作',
    statusActive: '有效同意',
    statusPending: '待双确认',
    statusUnsubscribed: '已退订',
    statusSuppressed: '已抑制',
    statusQuarantined: '隔离队列',
    // Campaigns
    newCampaign: '新建活动草稿',
    campaignDraft: '草稿',
    campaignInReview: '待复核',
    campaignApproved: '已复核批准',
    campaignScheduled: '已定时冻结',
    campaignSending: '发送中',
    campaignPaused: '已暂停',
    campaignCompleted: '已完成',
    campaignCancelled: '已取消',
    submitReview: '提交复核',
    approve: '独立批准',
    returnDraft: '退回修改',
    scheduleSend: '冻结并定时',
    sendTest: '发送测试邮件',
    // Queue & Deliveries
    dispatchNow: '执行本地投递队列',
    pauseQueue: '暂停未发项',
    resumeQueue: '恢复并重核资格',
    cancelQueue: '取消未发项',
    retryUncertain: '人工确认重试',
    delQueued: '排队中',
    delLeased: '在途租约',
    delSubmitted: '已提交中继',
    delDelivered: '已送达',
    delFailed: '投递失败',
    delUncertain: '不确定（需人工）',
    delSuppressed: '运行时已抑制',
    delCancelled: '已取消',
    // Suppressions
    addSuppression: '新增抑制条目',
    importBounce: '导入 DSN 退信',
    reasonUnsub: '工作区退订',
    reasonHardBounce: '硬退信',
    reasonComplaint: '投诉抑制',
    reasonManual: '人工抑制',
    // Channels & Reports
    configureSmtp: '配置 SMTP 通道',
    testChannel: '测试连通性',
    simulatedInboxTitle: '本地模拟收件箱与 EML 验收',
    noExternalSmtpBanner:
      '当前未配置外部 SMTP 通道：所有活动均支持完整预览、导出标准 EML（绝不计入真实中继提交数）及本地模拟收件箱闭环验收。',
    metricsTitle: '活动诚实投递指标分列',
    auditTitle: '合规审计日志',
    emptyList: '暂无符合条件的记录',
  },
  en: {
    appName: 'Newsletter',
    tabSubscribers: 'Subscribers',
    tabCampaigns: 'Campaigns',
    tabQueue: 'Send Queue',
    tabSuppressions: 'Suppressions',
    tabChannels: 'Channels & Reports',
    refresh: 'Refresh',
    loading: 'Loading…',
    authRequired: 'Please open Newsletter inside the workspace to authenticate automatically.',
    searchPlaceholder: 'Search name, email, or source (press /)',
    all: 'All',
    reset: 'Reset',
    cancel: 'Cancel',
    confirm: 'Confirm',
    save: 'Save',
    close: 'Close',
    create: 'Create',
    exportCsv: 'Export Proof CSV',
    exportEml: 'Export EML',
    preview: 'Preview',
    kpiActive: 'Active Consented',
    kpiPending: 'Pending / Quarantined',
    kpiSuppressed: 'Workspace Suppressions',
    kpiInbox: 'Simulated Inbox',
    kpiUncertain: 'Uncertain Items',
    importCsv: 'Import CSV',
    segmentsBtn: 'Segments & Preview',
    publicFormBtn: 'Public Subscribe Form',
    revealEmail: 'Reveal Emails',
    maskEmail: 'Mask Emails',
    colSubscriber: 'Subscriber',
    colStatus: 'Consent Status',
    colGeneration: 'Gen',
    colSourceProof: 'Source & Proof',
    colListsTags: 'Lists / Tags',
    colActions: 'Actions',
    statusActive: 'Active',
    statusPending: 'Pending DOI',
    statusUnsubscribed: 'Unsubscribed',
    statusSuppressed: 'Suppressed',
    statusQuarantined: 'Quarantined',
    newCampaign: 'New Campaign Draft',
    campaignDraft: 'Draft',
    campaignInReview: 'In Review',
    campaignApproved: 'Approved',
    campaignScheduled: 'Scheduled',
    campaignSending: 'Sending',
    campaignPaused: 'Paused',
    campaignCompleted: 'Completed',
    campaignCancelled: 'Cancelled',
    submitReview: 'Submit Review',
    approve: 'Approve',
    returnDraft: 'Return Draft',
    scheduleSend: 'Freeze & Schedule',
    sendTest: 'Send Test',
    dispatchNow: 'Process Local Queue',
    pauseQueue: 'Pause Queue',
    resumeQueue: 'Resume & Recheck',
    cancelQueue: 'Cancel Unstarted',
    retryUncertain: 'Manual Retry',
    delQueued: 'Queued',
    delLeased: 'In-Flight',
    delSubmitted: 'Submitted to Relay',
    delDelivered: 'Delivered',
    delFailed: 'Failed',
    delUncertain: 'Uncertain',
    delSuppressed: 'Runtime Suppressed',
    delCancelled: 'Cancelled',
    addSuppression: 'Add Suppression',
    importBounce: 'Import DSN Bounce',
    reasonUnsub: 'Unsubscribed',
    reasonHardBounce: 'Hard Bounce',
    reasonComplaint: 'Complaint',
    reasonManual: 'Manual',
    configureSmtp: 'Configure SMTP',
    testChannel: 'Test Connection',
    simulatedInboxTitle: 'Local Simulated Inbox & EML Acceptance',
    noExternalSmtpBanner:
      'No external SMTP configured: preview, standard EML export (never counted as relay submissions), and Local Simulated Inbox work out of the box.',
    metricsTitle: 'Honest Campaign Delivery Metrics',
    auditTitle: 'Compliance Audit Log',
    emptyList: 'No matching records',
  },
} as const

export type MessageKey = keyof typeof messages.zh

export function normalizeLocale(raw: string | null | undefined): AppLocale {
  const s = (raw || '').toLowerCase()
  return s.startsWith('zh') ? 'zh' : 'en'
}

let currentLocale: AppLocale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
})()

const listeners = new Set<(loc: AppLocale) => void>()

export function setAppLocale(loc: AppLocale): void {
  currentLocale = loc
  for (const fn of listeners) fn(loc)
}

interface I18nContextValue {
  locale: AppLocale
  t: (key: MessageKey) => string
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh',
  t: (key) => messages.zh[key],
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>(currentLocale)

  useEffect(() => {
    const fn = (next: AppLocale) => setLocale(next)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])

  const t = (key: MessageKey) => messages[locale][key] ?? messages.zh[key]
  return createElement(I18nContext.Provider, { value: { locale, t } }, children)
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext)
}
