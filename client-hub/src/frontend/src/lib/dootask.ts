import * as tools from '@dootask/tools'
import { connectBackLayers, connectStandaloneEscape } from './back-intercept'
import { connectHostLayout } from './host-layout'
import type { UserLite } from './types'

export type Locale = 'zh' | 'en'

let hostConnected = false
let cachedToken: string | null = null
let cachedHostUser: UserLite | null = null
let fallbackToastListener:
  | ((msg: { text: string; tone: 'success' | 'error' | 'info' }) => void)
  | null = null

export function subscribeFallbackToast(
  fn: ((msg: { text: string; tone: 'success' | 'error' | 'info' }) => void) | null,
) {
  fallbackToastListener = fn
}

export function isHostConnected(): boolean {
  return hostConnected
}

export function getCachedHostUser(): UserLite | null {
  return cachedHostUser
}

export function applyThemeMode(raw: string | null | undefined): 'light' | 'dark' {
  const mode = raw === 'dark' || raw === 'light' ? raw : 'auto'
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  const resolved: 'light' | 'dark' =
    mode === 'auto' ? (prefersDark ? 'dark' : 'light') : mode
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add(resolved)
  root.style.colorScheme = resolved
  return resolved
}

export function resolveLocale(raw: string | null | undefined): Locale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

export async function initHostBridge(callbacks: {
  onTheme: (t: 'light' | 'dark') => void
  onLocale: (l: Locale) => void
  onHostUser?: (u: UserLite) => void
}): Promise<{ connected: boolean; cleanup: () => void }> {
  const qs = new URLSearchParams(window.location.search)
  const urlTheme = qs.get('theme')
  const urlLang = qs.get('lang')
  if (urlTheme === 'light' || urlTheme === 'dark') {
    callbacks.onTheme(applyThemeMode(urlTheme))
  }
  if (urlLang) {
    callbacks.onLocale(resolveLocale(urlLang))
  }

  let cleanupLayout: (() => void) | null = null
  let cleanupBack: (() => void) | null = null
  let offTheme: (() => void) | null = null
  let offLang: (() => void) | null = null

  try {
    const inHost = await tools.isHosted()
    if (!inHost) {
      hostConnected = false
      const offEsc = connectStandaloneEscape()
      return { connected: false, cleanup: offEsc }
    }

    await tools.ready()
    hostConnected = true

    const [theme, lang, token, userInfo] = await Promise.all([
      tools.getTheme().catch(() => null),
      tools.getLanguage().catch(() => null),
      tools.getAppToken().catch(() => null),
      tools.getUserInfo().catch(() => null),
    ])

    if (token) cachedToken = token
    if (userInfo && userInfo.userid) {
      cachedHostUser = {
        userid: Number(userInfo.userid),
        nickname: userInfo.nickname || `用户#${userInfo.userid}`,
        email: userInfo.email,
        avatar: userInfo.userimg || undefined,
      }
      callbacks.onHostUser?.(cachedHostUser)
    }
    if (theme) callbacks.onTheme(applyThemeMode(theme))
    if (lang) callbacks.onLocale(resolveLocale(lang))

    offTheme = tools.onThemeChange((next) => {
      callbacks.onTheme(applyThemeMode(next))
    })
    offLang = tools.onLanguageChange((next) => {
      callbacks.onLocale(resolveLocale(next))
    })

    cleanupLayout = await connectHostLayout(tools)
    cleanupBack = connectBackLayers(tools)

    return {
      connected: true,
      cleanup: () => {
        offTheme?.()
        offLang?.()
        cleanupLayout?.()
        cleanupBack?.()
      },
    }
  } catch {
    hostConnected = false
    const offEsc = connectStandaloneEscape()
    return { connected: false, cleanup: offEsc }
  }
}

export async function getAuthToken(): Promise<string> {
  if (hostConnected) {
    try {
      const tok = await tools.getAppToken()
      if (tok) {
        cachedToken = tok
        return tok
      }
    } catch {
      // fall through
    }
  }
  return cachedToken ?? ''
}

export async function fetchHostUsers(ids: number[]): Promise<UserLite[]> {
  if (!hostConnected || ids.length === 0) return []
  try {
    if (typeof tools.fetchUsers === 'function') {
      const list = await tools.fetchUsers(ids)
      if (Array.isArray(list)) {
        return list.map((u) => ({
          userid: Number(u.userid),
          nickname: u.nickname || `用户#${u.userid}`,
          email: u.email,
          avatar: u.userimg || undefined,
        }))
      }
    }
  } catch {
    // ignore
  }
  return []
}

export async function pickHostUser(selectedId: number): Promise<
  | { status: 'picked'; user: UserLite }
  | { status: 'cancelled' }
  | { status: 'standalone' }
> {
  if (!hostConnected) return { status: 'standalone' }
  try {
    const supported = await tools.isSupported('selectUsers').catch(() => true)
    if (!supported) return { status: 'standalone' }
    const raw = await tools.selectUsers({
      selected: selectedId > 0 ? [selectedId] : [],
      max: 1,
    })
    const ids: number[] = Array.isArray(raw)
      ? raw
          .map((item) =>
            typeof item === 'number'
              ? item
              : typeof item === 'object' && item && 'userid' in item
                ? Number((item as { userid: number }).userid)
                : Number(item),
          )
          .filter((n) => Number.isFinite(n) && n > 0)
      : []
    if (ids.length === 0) return { status: 'cancelled' }
    const pickedId = ids[0]
    const resolved = await fetchHostUsers([pickedId])
    if (resolved.length > 0) {
      return { status: 'picked', user: resolved[0] }
    }
    return {
      status: 'picked',
      user: { userid: pickedId, nickname: `用户#${pickedId}` },
    }
  } catch (err) {
    // User cancel throws an error containing 'cancel' — never treat as error or clear selection
    const msg = String(err ?? '').toLowerCase()
    if (msg.includes('cancel') || msg.includes('abort')) {
      return { status: 'cancelled' }
    }
    return { status: 'standalone' }
  }
}

export function openHostUserCard(userid: number): void {
  if (!hostConnected || userid <= 0) return
  try {
    if (typeof tools.openUserCard === 'function') {
      void tools.openUserCard(userid)
    }
  } catch {
    // ignore
  }
}

export function previewHostImage(url: string): boolean {
  if (!hostConnected) return false
  try {
    if (typeof tools.previewImage === 'function') {
      void tools.previewImage(url)
      return true
    }
  } catch {
    // ignore
  }
  return false
}

export function showToast(
  message: string,
  tone: 'success' | 'error' | 'info' = 'info',
): void {
  if (hostConnected) {
    try {
      if (tone === 'success') {
        void tools.toast.success(message)
      } else if (tone === 'error') {
        void tools.toast.error(message)
      } else {
        void tools.toast.info(message)
      }
      return
    } catch {
      // fallback below
    }
  }
  fallbackToastListener?.({ text: message, tone })
}

export async function confirmAction(options: {
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
}): Promise<boolean> {
  if (hostConnected) {
    try {
      const supported = await tools
        .isSupported('dialog.confirm')
        .catch(() => true)
      if (supported) {
        return await tools.dialog.confirm({
          title: options.title,
          content: options.message,
          okText: options.confirmText,
          okType: options.danger ? 'danger' : 'primary',
          cancelText: options.cancelText,
        })
      }
    } catch {
      // fallback only if host threw
    }
  }
  return window.confirm(`${options.title}\n\n${options.message}`)
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

export function openExternalUrl(url: string): void {
  if (hostConnected) {
    try {
      void tools.openWindow(url)
      return
    } catch {
      // fallback
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * Converts plain text lines to XSS-safe HTML `<p>` paragraphs,
 * strictly conforming to UI_GUIDELINES.md §5.4 for host `addTask`.
 */
export function plainTextToTaskHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').trim()
  if (!normalized) return ''
  return normalized
    .split('\n')
    .map((line) => (line.trim() ? `<p>${escapeHtml(line)}</p>` : '<p><br></p>'))
    .join('')
}

export async function openHostAddTask(params: {
  name: string
  content: string
  owner?: number[]
  times?: [string, string]
}): Promise<'opened' | 'unsupported'> {
  if (!hostConnected) return 'unsupported'
  try {
    const supported = await tools.isSupported('addTask').catch(() => true)
    if (!supported || typeof tools.addTask !== 'function') {
      return 'unsupported'
    }
    await tools.addTask({
      name: params.name,
      content: plainTextToTaskHtml(params.content),
      ...(params.owner && params.owner.length > 0 ? { owner: params.owner } : {}),
      ...(params.times ? { times: params.times } : {}),
    })
    return 'opened'
  } catch {
    return 'unsupported'
  }
}
