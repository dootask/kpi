import * as tools from '@dootask/tools'
import { toast as sonnerToast } from 'sonner'
import { connectHostLayout } from './host-layout'
import { connectBackLayers, connectStandaloneEscape } from './back-intercept'
import { resolveLang, type Lang } from './i18n'
import { toSafeTaskHtml } from './utils'

export interface HostUserSummary {
  userid: number
  nickname: string
  avatar: string
}

let inHost = false
let tokenCache = ''

export function isInHost(): boolean {
  return inHost
}

export function applyThemeMode(mode: string): 'light' | 'dark' {
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  const resolved: 'light' | 'dark' =
    mode === 'dark' ? 'dark' : mode === 'light' ? 'light' : prefersDark ? 'dark' : 'light'
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add(resolved)
  root.style.colorScheme = resolved
  return resolved
}

export async function initHostBridge(callbacks: {
  onTheme: (t: 'light' | 'dark') => void
  onLang: (l: Lang) => void
}): Promise<() => void> {
  const sp = new URLSearchParams(window.location.search)
  const cleanups: Array<() => void> = []

  const urlTheme = sp.get('theme')
  if (urlTheme) callbacks.onTheme(applyThemeMode(urlTheme))
  const urlLang = sp.get('lang')
  if (urlLang) callbacks.onLang(resolveLang(urlLang))

  // Public embed mode ResizeObserver -> dootask:analytics:resize
  if (sp.get('embed') === '1' && window.parent !== window) {
    let lastHeight = 0
    let timer = 0
    const sendHeight = () => {
      const rootEl = document.getElementById('root')
      if (!rootEl) return
      const height = Math.ceil(rootEl.getBoundingClientRect().height)
      if (height > 0 && height !== lastHeight) {
        lastHeight = height
        const targetOrigin =
          document.referrer && document.referrer.startsWith('http')
            ? new URL(document.referrer).origin
            : window.location.origin
        try {
          window.parent.postMessage({ type: 'dootask:analytics:resize', height }, targetOrigin)
        } catch {
          // ignore cross-origin mismatch
        }
      }
    }
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(sendHeight, 50)
    })
    const rootEl = document.getElementById('root')
    if (rootEl) {
      ro.observe(rootEl)
      sendHeight()
    }
    cleanups.push(() => {
      window.clearTimeout(timer)
      ro.disconnect()
    })
  }

  // Skip host SDK handshake on public share pages (/p/...)
  if (window.location.pathname.includes('/p/')) {
    cleanups.push(connectStandaloneEscape())
    return () => {
      for (const fn of cleanups) {
        try {
          fn()
        } catch {
          // ignore
        }
      }
    }
  }

  try {
    await Promise.race([
      tools.ready(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('host timeout')), 1500)),
    ])
    inHost = true

    const [theme, lang] = await Promise.all([
      tools.getTheme().catch(() => urlTheme || 'auto'),
      tools.getLanguage().catch(() => urlLang || 'zh'),
    ])
    if (theme) callbacks.onTheme(applyThemeMode(theme))
    if (lang) callbacks.onLang(resolveLang(lang))

    cleanups.push(
      tools.onThemeChange((next) => callbacks.onTheme(applyThemeMode(next))),
      tools.onLanguageChange((next) => callbacks.onLang(resolveLang(next))),
    )

    const offLayout = await connectHostLayout(tools)
    cleanups.push(offLayout)
    cleanups.push(connectBackLayers(tools))
  } catch {
    inHost = false
    cleanups.push(connectStandaloneEscape())
  }

  return () => {
    for (const fn of cleanups) {
      try {
        fn()
      } catch {
        // ignore
      }
    }
  }
}

export async function getAuthToken(): Promise<string> {
  if (!inHost) return tokenCache
  try {
    const tok = await tools.getAppToken()
    if (tok) tokenCache = tok
    return tok || ''
  } catch {
    return tokenCache
  }
}

export function showToast(kind: 'success' | 'error' | 'info' | 'warning', msg: string): void {
  if (inHost) {
    try {
      if (kind === 'success') {
        void tools.toast.success(msg)
        return
      }
      if (kind === 'error') {
        void tools.toast.error(msg)
        return
      }
      if (kind === 'warning') {
        void tools.toast.warning(msg)
        return
      }
      void tools.toast.info(msg)
      return
    } catch {
      // fall back to sonner
    }
  }
  if (kind === 'success') sonnerToast.success(msg)
  else if (kind === 'error') sonnerToast.error(msg)
  else if (kind === 'warning') sonnerToast.warning(msg)
  else sonnerToast.info(msg)
}

export async function confirmAction(opts: {
  title: string
  content: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
}): Promise<boolean> {
  if (inHost) {
    try {
      const supported = await tools.isSupported('dialog.confirm').catch(() => true)
      if (supported) {
        return await tools.dialog.confirm({
          title: opts.title,
          content: opts.content,
          okText: opts.confirmText,
          okType: opts.danger ? 'danger' : 'primary',
          cancelText: opts.cancelText,
        })
      }
    } catch {
      // Never double-prompt if user cancelled host dialog
      return false
    }
  }
  return window.confirm(`${opts.title}\n\n${opts.content}`)
}

export async function pickUsersFromHost(selected: number[], max = 10): Promise<HostUserSummary[] | null> {
  if (!inHost) return null
  try {
    const res = await tools.selectUsers({ selected, max })
    const ids = (res.users ?? []).filter((id) => id > 0)
    if (ids.length === 0) return []
    const hydrated = await fetchHostUsers(ids)
    if (hydrated.length > 0) return hydrated
    return ids.map((id) => ({
      userid: id,
      nickname: `User #${id}`,
      avatar: '',
    }))
  } catch {
    return null
  }
}

export async function pickGroupFromHost(): Promise<{ dialogId: number; name: string } | null> {
  if (!inHost) return null
  try {
    const res = await tools.selectUsers({
      includeGroups: true,
      onlyGroups: true,
      max: 1,
    })
    const dialogId = (res.groups ?? []).find((id) => id > 0) ?? 0
    if (dialogId <= 0) return null
    return {
      dialogId,
      name: `Group #${dialogId}`,
    }
  } catch {
    return null
  }
}

const userProfileCache = new Map<number, HostUserSummary>()

export async function fetchHostUsers(userids: number[]): Promise<HostUserSummary[]> {
  const unique = Array.from(new Set(userids.filter((id) => id > 0)))
  if (unique.length === 0) return []
  const missing = unique.filter((id) => !userProfileCache.has(id))
  if (missing.length > 0 && inHost) {
    try {
      const list = await tools.fetchUsers(missing)
      if (Array.isArray(list)) {
        for (const u of list as Array<Record<string, unknown>>) {
          const id = Number(u.userid ?? u.id ?? 0)
          if (id > 0) {
            userProfileCache.set(id, {
              userid: id,
              nickname: String(u.nickname ?? u.name ?? `User #${id}`),
              avatar: String(u.userimg ?? u.avatar ?? ''),
            })
          }
        }
      }
    } catch {
      // ignore
    }
  }
  return unique
    .map((id) => userProfileCache.get(id))
    .filter((x): x is HostUserSummary => Boolean(x))
}

export function openHostUserCard(userid: number): void {
  if (!inHost || userid <= 0) return
  try {
    void tools.openUserCard(userid)
  } catch {
    // ignore
  }
}

export async function openHostAddTask(opts: {
  title: string
  lines: string[]
  owner?: number[]
}): Promise<boolean> {
  if (!inHost) return false
  try {
    await tools.addTask({
      name: opts.title,
      content: toSafeTaskHtml(opts.lines),
      owner: opts.owner && opts.owner.length > 0 ? opts.owner : undefined,
    })
    return true
  } catch {
    return false
  }
}

export function setBeforeCloseDirty(dirty: boolean, message: string): () => void {
  if (!inHost || !dirty) return () => {}
  try {
    return tools.onBeforeClose(() => message)
  } catch {
    return () => {}
  }
}
