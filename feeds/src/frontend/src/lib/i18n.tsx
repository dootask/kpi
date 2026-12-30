import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

const dict = {
  zh: {
    appName: '资讯雷达',
    tabReader: '阅读',
    tabTriage: '团队研判',
    tabSources: '订阅源',
    tabRules: '规则与简报',
    addSource: '添加订阅',
    addChannel: '新建频道',
    importOpml: 'OPML 导入',
    exportOpml: '导出 OPML',
    exportCsv: '导出 CSV',
    searchPlaceholder: '搜索标题、摘要或来源（按 / 聚焦）',
    allChannels: '全部频道',
    allSources: '全部订阅源',
    unreadOnly: '仅未读',
    starredOnly: '仅星标',
    allItems: '全部条目',
    markAllRead: '批量已读',
    markReadBefore: '按日期批量已读',
    markRead: '标为已读',
    markUnread: '标为未读',
    star: '收藏',
    unstar: '取消收藏',
    openOriginal: '阅读原文',
    turnIntoTask: '转任务',
    claimItem: '认领研判',
    triageAction: '研判处理',
    personalNote: '个人注记（仅本人可见）',
    personalNotePlaceholder: '记录个人批注，收藏后将在清理期永久保留原链与注记…',
    saveNote: '保存注记',
    saving: '保存中…',
    cancel: '取消',
    save: '保存',
    confirm: '确认',
    delete: '删除',
    edit: '编辑',
    close: '关闭',
    back: '返回',
    refresh: '刷新',
    reset: '重置',
    filter: '筛选',
    loading: '正在加载…',
    noEntries: '当前筛选下暂无资讯条目',
    selectEntryHint: '在左侧选择一条资讯查看净化正文、跨源出处与研判信息',
    clusterSources: '跨源同文出处',
    clusterBadge: '{n} 个出处',
    revisionBadge: '已修订',
    revisionDiffTitle: '检测到原稿修订差异',
    previousTitle: '修订前标题',
    previousSummary: '修订前摘要',
    privateSourceBadge: '私有源',
    publicApprovedBadge: '已入选公开精选',
    privateNoPublicHint: '私有个人订阅源严禁入选公开精选或随频道复制',
    triagePending: '待研判',
    triageClaimed: '已认领',
    triageFollowed: '已跟进',
    triageIgnored: '已忽略',
    priorityNormal: '普通',
    priorityHigh: '高优',
    priorityUrgent: '紧急',
    sourceActive: '正常',
    sourceBackoff: '退避重试中',
    sourcePaused: '已暂停',
    sourcePending: '待验证',
    preflight: '链接预检与试读',
    preflightSuccess: '预检通过，解析到 {n} 条样本',
    fetchNow: '立即拉取',
    retestNow: '复测恢复',
    lastSuccess: '最近成功',
    nextFetch: '下次拉取',
    failures: '连续失败 {n} 次',
    channelVisibilityTeam: '全员频道',
    channelVisibilityDept: '部门频道',
    channelVisibilityPersonal: '个人私有',
    cloneChannel: '复制频道（不含私有源）',
    ruleDryRun: '历史试跑',
    newRule: '新建规则',
    newDigest: '生成简报草稿',
    sendDigest: '推送简报',
    printDigest: '打印摘要',
    publicShareTitle: '公开精选分享',
    createShare: '创建公开精选链接',
    revokeShare: '撤销链接',
    shareTabLink: '链接与二维码',
    shareTabEmbed: '嵌入网站',
    copyLink: '复制链接',
    copyEmbed: '复制嵌入代码',
    copied: '已复制到剪贴板',
    publicOnlyNote: '仅对外展示人工批准的标题与原链，不发布私有源与全文。',
    retentionCleanup: '执行保留期清理',
    analyticsTitle: '频道效能与积压统计',
    hitRate: '高优命中率',
    taskRate: '转任务率',
    failRate: '源失败率',
    backlog: '待研判积压',
    shortcutsHint: '快捷键：J / K 切换条目 · M 切换已读 · S 收藏 · / 搜索',
    standaloneBanner: '当前为独立浏览器访问模式，部分工作台联动能力（选人、选群、转任务）将在宿主页自动启用。',
    publicFeedSubtitle: '公开精选资讯 · 仅包含人工审核批准的标题与原始链接',
    passcodeRequired: '此公开精选受访问口令保护',
    passcodePlaceholder: '请输入访问口令',
    unlock: '验证访问',
    shareUnavailable: '该公开精选链接已失效、已撤销或不存在。',
  },
  en: {
    appName: 'Team Feeds',
    tabReader: 'Reader',
    tabTriage: 'Team Triage',
    tabSources: 'Sources',
    tabRules: 'Rules & Digests',
    addSource: 'Add Feed',
    addChannel: 'New Channel',
    importOpml: 'Import OPML',
    exportOpml: 'Export OPML',
    exportCsv: 'Export CSV',
    searchPlaceholder: 'Search titles, summaries, or sources (press /)',
    allChannels: 'All Channels',
    allSources: 'All Sources',
    unreadOnly: 'Unread',
    starredOnly: 'Starred',
    allItems: 'All',
    markAllRead: 'Mark Read',
    markReadBefore: 'Mark Read by Date',
    markRead: 'Mark Read',
    markUnread: 'Mark Unread',
    star: 'Star',
    unstar: 'Unstar',
    openOriginal: 'Original Link',
    turnIntoTask: 'Create Task',
    claimItem: 'Claim',
    triageAction: 'Triage',
    personalNote: 'Personal Note (Private)',
    personalNotePlaceholder: 'Add private notes; starred items keep link and notes past retention…',
    saveNote: 'Save Note',
    saving: 'Saving…',
    cancel: 'Cancel',
    save: 'Save',
    confirm: 'Confirm',
    delete: 'Delete',
    edit: 'Edit',
    close: 'Close',
    back: 'Back',
    refresh: 'Refresh',
    reset: 'Reset',
    filter: 'Filters',
    loading: 'Loading…',
    noEntries: 'No feed entries match current filters',
    selectEntryHint: 'Select an entry to read sanitized content, switch clustered sources, or update triage',
    clusterSources: 'Clustered Sources',
    clusterBadge: '{n} sources',
    revisionBadge: 'Revised',
    revisionDiffTitle: 'Source revision detected',
    previousTitle: 'Previous Title',
    previousSummary: 'Previous Summary',
    privateSourceBadge: 'Private',
    publicApprovedBadge: 'Public Curated',
    privateNoPublicHint: 'Private personal sources can never be published publicly or cloned with channels',
    triagePending: 'Pending',
    triageClaimed: 'Claimed',
    triageFollowed: 'Followed',
    triageIgnored: 'Ignored',
    priorityNormal: 'Normal',
    priorityHigh: 'High',
    priorityUrgent: 'Urgent',
    sourceActive: 'Active',
    sourceBackoff: 'Backoff',
    sourcePaused: 'Paused',
    sourcePending: 'Pending',
    preflight: 'Preflight & Preview',
    preflightSuccess: 'Verified: {n} sample items parsed',
    fetchNow: 'Fetch Now',
    retestNow: 'Retest & Recover',
    lastSuccess: 'Last Success',
    nextFetch: 'Next Fetch',
    failures: '{n} failures',
    channelVisibilityTeam: 'Team',
    channelVisibilityDept: 'Department',
    channelVisibilityPersonal: 'Personal Private',
    cloneChannel: 'Clone Channel (Public Sources Only)',
    ruleDryRun: 'Historical Dry-Run',
    newRule: 'New Rule',
    newDigest: 'Draft Digest',
    sendDigest: 'Send Digest',
    printDigest: 'Print Summary',
    publicShareTitle: 'Public Curated Share',
    createShare: 'Create Public Link',
    revokeShare: 'Revoke',
    shareTabLink: 'Link & QR Code',
    shareTabEmbed: 'Embed Website',
    copyLink: 'Copy Link',
    copyEmbed: 'Copy Embed Code',
    copied: 'Copied to clipboard',
    publicOnlyNote: 'Exposes only human-approved titles and original links. Private sources and full text are strictly excluded.',
    retentionCleanup: 'Run Retention Cleanup',
    analyticsTitle: 'Channel Metrics & Backlog',
    hitRate: 'High-Priority Rate',
    taskRate: 'Task Conversion',
    failRate: 'Failure Rate',
    backlog: 'Pending Backlog',
    shortcutsHint: 'Shortcuts: J / K navigate · M read · S star · / search',
    standaloneBanner: 'Running in standalone browser mode. Workspace pickers and task handoff activate inside the host shell.',
    publicFeedSubtitle: 'Curated Public Links · Human-approved titles & original sources only',
    passcodeRequired: 'This curated feed is protected by a passcode',
    passcodePlaceholder: 'Enter passcode',
    unlock: 'Unlock',
    shareUnavailable: 'This curated share link is unavailable, revoked, or expired.',
  },
} as const

export type I18nKey = keyof typeof dict.zh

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

let externalLocaleSetter: ((l: Locale) => void) | null = null

export function setAppLocale(next: Locale): void {
  externalLocaleSetter?.(next)
}

interface I18nCtx {
  locale: Locale
  setLocale: (l: Locale) => void
  t: (key: I18nKey, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nCtx>({
  locale: 'zh',
  setLocale: () => {},
  t: (k) => dict.zh[k],
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(readInitialLocale)

  useEffect(() => {
    externalLocaleSetter = setLocale
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
    return () => {
      if (externalLocaleSetter === setLocale) externalLocaleSetter = null
    }
  }, [locale])

  const t = (key: I18nKey, vars?: Record<string, string | number>): string => {
    let text: string = dict[locale][key] ?? dict.zh[key] ?? key
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replace(`{${k}}`, String(v))
      }
    }
    return text
  }

  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n() {
  return useContext(I18nContext)
}

export function formatShortTime(iso?: string, locale: Locale = 'zh'): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const diffMs = Date.now() - d.getTime()
  const diffMin = Math.floor(diffMs / 60000)
  if (diffMin >= 0 && diffMin < 1) return locale === 'zh' ? '刚刚' : 'just now'
  if (diffMin >= 1 && diffMin < 60) {
    return locale === 'zh' ? `${diffMin} 分钟前` : `${diffMin}m ago`
  }
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr >= 1 && diffHr < 24) {
    return locale === 'zh' ? `${diffHr} 小时前` : `${diffHr}h ago`
  }
  return d.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
