import { useEffect, useState } from 'react'

export type AppLocale = 'zh' | 'en'

const dict = {
  zh: {
    appTitle: '接口调试',
    tabCollections: '集合',
    tabEnvironments: '环境',
    tabMocks: 'Mock',
    tabHistory: '历史',
    envBadgeProd: '生产环境',
    modeDirect: '浏览器直连',
    modeForward: '白名单转发',
    searchRequests: '搜索接口名称或路径…',
    newCollection: '新建集合',
    newFolder: '新建目录',
    newRequest: '新建接口',
    importSpec: '导入规范',
    exportJson: '脱敏导出',
    printDocs: '打印文档',
    batchOps: '批量整理',
    shareDocs: '分享文档',
    notifyGroup: '群播变更',
    addTask: '转任务',
    saveRequest: '保存接口',
    sendRequest: '发送',
    cancelRequest: '取消发送',
    sending: '发送中…',
    revisions: '修订历史',
    examples: '脱敏示例',
    saveAsExample: '存为脱敏示例',
    createMockFromExample: '一键建 Mock',
    tryMock: '调试 Mock',
    statusDraft: '草稿',
    statusShared: '已共享',
    statusArchived: '已归档',
    statusActive: '已启用',
    statusPaused: '已暂停',
    statusExpired: '已过期',
    varSourcePublic: '环境公共',
    varSourcePersonal: '个人内存',
    varSourceOverride: '本次覆盖',
    varSourceMissing: '未赋值',
    memoryOnlyNotice: '个人敏感值仅存于当前浏览器内存，按环境严格隔离，绝不落库或同步。',
    prodWriteConfirmTitle: '生产环境写操作确认',
    prodWriteConfirmDesc: '当前处于生产环境，将向 {url} 发送 {method} 写请求。写操作取消后不会自动重试，请确认继续？',
    corsBlockedTitle: '浏览器直连被 CORS 策略拦截',
    corsBlockedDetail: '目标服务未放行当前工作台来源的跨域请求（CORS），且该环境未开启白名单服务端转发。系统已停止发送，绝不擅自走代理。请在目标服务放行 CORS，或联系管理员为该登记基址开启「白名单安全转发」。',
    cancelledNotice: '请求已手动取消（AbortController）。为防止重复提交，写操作不会自动重试。',
    forwardDisabledBadge: '直连模式（转发关闭）',
    forwardEnabledBadge: '管理员白名单转发已开启',
    clearHistoryTitle: '清空个人执行历史与内存密钥',
    clearHistoryDesc: '将永久删除您的所有历史记录，并同步清空当前浏览器内存中全部环境的个人敏感值，是否继续？',
    clearHistoryBtn: '清空历史与内存密值',
    noData: '暂无数据',
    save: '保存',
    cancel: '取消',
    close: '关闭',
    delete: '删除',
    confirm: '确认',
    copy: '复制',
    copied: '已复制',
    back: '返回',
    more: '更多',
    all: '全部',
    favoritesOnly: '仅收藏',
    uncoveredOnly: '未覆盖示例',
    duplicate: '复制接口',
    restore: '一键恢复',
    previewDiff: '预览差异',
    applyImport: '确认导入',
    createMock: '新建 Mock',
    newEnv: '新建环境',
    editEnv: '编辑环境',
    adminOnlyHint: '仅管理员可修改环境基址与白名单转发开关',
    priorityExact: '精确静态优先',
    priorityParam: '变量模板',
    auditLog: '审计日志',
    personalHistory: '个人执行历史',
    jsonFormatted: '格式化',
    rawText: '原文',
    structureDiff: '样例结构对比',
    binarySuppressed: '二进制响应不支持内联渲染，仅展示元信息。',
    truncatedNotice: '响应超过 2 MB 预览上限，已安全截断。',
    embedReadOnly: '只读文档预览（需登录，不含个人密钥与可执行环境）',
  },
  en: {
    appTitle: 'API Lab',
    tabCollections: 'Collections',
    tabEnvironments: 'Environments',
    tabMocks: 'Mock',
    tabHistory: 'History',
    envBadgeProd: 'PROD',
    modeDirect: 'Browser Direct',
    modeForward: 'Whitelist Forward',
    searchRequests: 'Search endpoints or paths…',
    newCollection: 'New Collection',
    newFolder: 'New Folder',
    newRequest: 'New Request',
    importSpec: 'Import Spec',
    exportJson: 'Redacted Export',
    printDocs: 'Print Docs',
    batchOps: 'Batch Ops',
    shareDocs: 'Share Docs',
    notifyGroup: 'Notify Group',
    addTask: 'Create Task',
    saveRequest: 'Save',
    sendRequest: 'Send',
    cancelRequest: 'Cancel',
    sending: 'Sending…',
    revisions: 'Revisions',
    examples: 'Examples',
    saveAsExample: 'Save as Example',
    createMockFromExample: 'Create Mock',
    tryMock: 'Try Mock',
    statusDraft: 'Draft',
    statusShared: 'Shared',
    statusArchived: 'Archived',
    statusActive: 'Active',
    statusPaused: 'Paused',
    statusExpired: 'Expired',
    varSourcePublic: 'Env Public',
    varSourcePersonal: 'Personal Memory',
    varSourceOverride: 'Override',
    varSourceMissing: 'Unset',
    memoryOnlyNotice: 'Personal secrets stay strictly in browser memory per environment and are never persisted or synced.',
    prodWriteConfirmTitle: 'Confirm Production Write',
    prodWriteConfirmDesc: 'You are about to send a {method} request to production endpoint {url}. Cancelled writes are never auto-retried. Proceed?',
    corsBlockedTitle: 'Blocked by Browser CORS Policy',
    corsBlockedDetail: 'The target service rejected cross-origin access and whitelist server forwarding is disabled for this environment. API Lab stopped without silently proxying. Enable CORS upstream or ask an administrator to opt in whitelist forwarding for this registered base URL.',
    cancelledNotice: 'Request cancelled via AbortController. Write operations are never retried automatically.',
    forwardDisabledBadge: 'Browser Direct (Forward Off)',
    forwardEnabledBadge: 'Whitelist Server Forward On',
    clearHistoryTitle: 'Clear History & Memory Secrets',
    clearHistoryDesc: 'This permanently deletes your execution history and purges all in-memory personal secrets across every environment. Continue?',
    clearHistoryBtn: 'Clear History & Secrets',
    noData: 'No data',
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    delete: 'Delete',
    confirm: 'Confirm',
    copy: 'Copy',
    copied: 'Copied',
    back: 'Back',
    more: 'More',
    all: 'All',
    favoritesOnly: 'Favorites',
    uncoveredOnly: 'No Examples',
    duplicate: 'Duplicate',
    restore: 'Restore',
    previewDiff: 'Preview Diff',
    applyImport: 'Apply Import',
    createMock: 'New Mock',
    newEnv: 'New Environment',
    editEnv: 'Edit Environment',
    adminOnlyHint: 'Only administrators can edit environments and whitelist forwarding',
    priorityExact: 'Exact Static',
    priorityParam: 'Template',
    auditLog: 'Audit Log',
    personalHistory: 'Execution History',
    jsonFormatted: 'Pretty',
    rawText: 'Raw',
    structureDiff: 'Schema Diff',
    binarySuppressed: 'Binary payloads are not rendered inline.',
    truncatedNotice: 'Response exceeded the 2 MB preview cap and was truncated safely.',
    embedReadOnly: 'Read-only API documentation preview (login required; zero secrets exposed)',
  },
} as const

export type I18nKey = keyof typeof dict.zh

export function normalizeLocale(raw?: string | null): AppLocale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: AppLocale = readInitialLocale()
const listeners = new Set<() => void>()

export function getAppLocale(): AppLocale {
  return currentLocale
}

export function setAppLocale(next: AppLocale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const fn of listeners) fn()
}

export function t(key: I18nKey, vars?: Record<string, string>): string {
  let out: string = dict[currentLocale][key] ?? dict.zh[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replaceAll(`{${k}}`, v)
    }
  }
  return out
}

export function useI18n(): { locale: AppLocale; t: typeof t } {
  const [locale, setLocale] = useState<AppLocale>(currentLocale)
  useEffect(() => {
    const fn = () => setLocale(currentLocale)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])
  return { locale, t }
}
