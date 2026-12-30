import { useSyncExternalStore } from 'react'

export type Locale = 'zh' | 'en'

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  if (lower.startsWith('zh')) return 'zh'
  return 'en'
}

let currentLocale: Locale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
})()

const listeners = new Set<() => void>()

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const l of listeners) l()
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

function getSnapshot(): Locale {
  return currentLocale
}

const ZH = {
  appName: '团队知识库',
  tabDocs: '知识文档',
  tabHealth: '健康与反馈',
  tabSpaces: '空间管理',
  newDoc: '新建文档',
  newSpace: '新建空间',
  searchPlaceholder: '搜索知识库文档...',
  searchShortcut: '全文检索',
  copied: '已复制到剪贴板',
  save: '保存',
  cancel: '取消',
  delete: '删除',
  edit: '编辑',
  close: '关闭',
  loading: '加载中...',
  noDocs: '该空间暂无文档',
  shareTitle: '对外帮助中心分享与嵌入',
  shareTabLink: '公开链接与二维码',
  shareTabEmbed: '官网 iframe 嵌入',
  shareLinkLabel: '免登录帮助中心地址',
  copyLink: '复制链接',
  copyCode: '复制嵌入代码',
  embedHideHeader: '隐藏顶部导航栏（hideHeader=1）',
  embedThemeLabel: '嵌入主题',
  embedThemeAuto: '跟随系统（auto）',
  embedThemeLight: '浅色（light）',
  embedThemeDark: '深色（dark）',
  embedLangLabel: '显示语言',
  embedLangAuto: '跟随访客浏览器',
  embedCodeLabel: 'iframe 嵌入代码',
  helpfulQuestion: '这篇文章对您有帮助吗？',
  helpfulYes: '有帮助',
  helpfulNo: '没帮助',
  helpfulThanks: '感谢您的反馈，我们将持续完善文档！',
}

const EN: typeof ZH = {
  appName: 'Team Wiki',
  tabDocs: 'Documents',
  tabHealth: 'Health & Feedback',
  tabSpaces: 'Spaces',
  newDoc: 'New Doc',
  newSpace: 'New Space',
  searchPlaceholder: 'Search wiki documents...',
  searchShortcut: 'Search',
  copied: 'Copied to clipboard',
  save: 'Save',
  cancel: 'Cancel',
  delete: 'Delete',
  edit: 'Edit',
  close: 'Close',
  loading: 'Loading...',
  noDocs: 'No documents in this space yet',
  shareTitle: 'Share & Embed Help Center',
  shareTabLink: 'Public Link & QR',
  shareTabEmbed: 'Website iframe Embed',
  shareLinkLabel: 'Public Help Center URL',
  copyLink: 'Copy Link',
  copyCode: 'Copy Code',
  embedHideHeader: 'Hide top header bar (hideHeader=1)',
  embedThemeLabel: 'Embed Theme',
  embedThemeAuto: 'System (auto)',
  embedThemeLight: 'Light',
  embedThemeDark: 'Dark',
  embedLangLabel: 'Language',
  embedLangAuto: 'Visitor browser',
  embedCodeLabel: 'iframe Embed Code',
  helpfulQuestion: 'Was this article helpful?',
  helpfulYes: 'Helpful',
  helpfulNo: 'Not helpful',
  helpfulThanks: 'Thank you for your feedback!',
}

export function useI18n(): { locale: Locale; t: typeof ZH } {
  const locale = useSyncExternalStore<Locale>(
    subscribe,
    getSnapshot,
    () => 'zh',
  )
  return { locale, t: locale === 'en' ? EN : ZH }
}
