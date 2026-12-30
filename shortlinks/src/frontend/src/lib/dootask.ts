import * as tools from '@dootask/tools'
import { connectBackLayers, connectStandaloneEscape } from './back-intercept'
import { connectHostLayout } from './host-layout'

export type Locale = 'zh' | 'en'

let hostConnected = false
let cachedToken: string | null = null
let fallbackToastListener:
  | ((msg: { text: string; tone: 'success' | 'error' | 'info' }) => void)
  | null = null

export function subscribeFallbackToast(
  fn: ((msg: { text: string; tone: 'success' | 'error' | 'info' }) => void) | null,
) {
  fallbackToastListener = fn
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

    const [theme, lang, token] = await Promise.all([
      tools.getTheme().catch(() => null),
      tools.getLanguage().catch(() => null),
      tools.getAppToken().catch(() => null),
    ])

    if (token) cachedToken = token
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
      const supported = await tools.isSupported('dialog.confirm').catch(() => true)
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
      // Only fall back if host capability threw, never on explicit false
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
