import * as tools from '@dootask/tools'
import { toast as sonnerToast } from 'sonner'
import { connectBackLayers, connectStandaloneEscape } from './back-intercept'
import { connectHostLayout } from './host-layout'
import { type Lang, normalizeLang } from './i18n'

export type ThemeMode = 'light' | 'dark'

let inHost = false
let fallbackConfirmHandler:
  | ((opts: {
      title: string
      message: string
      danger?: boolean
      confirmText?: string
      cancelText?: string
    }) => Promise<boolean>)
  | null = null

export function registerFallbackConfirm(
  handler: typeof fallbackConfirmHandler,
): void {
  fallbackConfirmHandler = handler
}

export function isRunningInHost(): boolean {
  return inHost
}

export function applyTheme(raw: string | null | undefined): ThemeMode {
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  const resolved: ThemeMode =
    raw === 'dark' || raw === 'light' ? raw : prefersDark ? 'dark' : 'light'
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add(resolved)
  root.style.colorScheme = resolved
  return resolved
}

export async function initHostBridge(callbacks: {
  onTheme: (theme: ThemeMode) => void
  onLang: (lang: Lang) => void
}): Promise<{ cleanup: () => void; hostConnected: boolean }> {
  const sp = new URLSearchParams(window.location.search)
  const initialTheme = applyTheme(sp.get('theme'))
  callbacks.onTheme(initialTheme)
  callbacks.onLang(normalizeLang(sp.get('lang') ?? navigator.language))

  const cleanups: Array<() => void> = []

  const embedded = window.parent !== window
  if (embedded) {
    try {
      await Promise.race([
        tools.ready(),
        new Promise((_, reject) =>
          window.setTimeout(() => reject(new Error('host_timeout')), 2500),
        ),
      ])
      inHost = true

      const [hostTheme, hostLang, offLayout] = await Promise.all([
        tools.getTheme().catch(() => initialTheme),
        tools.getLanguage().catch(() => sp.get('lang') ?? 'zh'),
        connectHostLayout(tools),
      ])
      callbacks.onTheme(applyTheme(hostTheme))
      callbacks.onLang(normalizeLang(hostLang))
      cleanups.push(offLayout)

      const offTheme = tools.onThemeChange((next) => {
        callbacks.onTheme(applyTheme(next))
      })
      const offLang = tools.onLanguageChange((next) => {
        callbacks.onLang(normalizeLang(next))
      })
      const offBack = connectBackLayers(tools)
      cleanups.push(offTheme, offLang, offBack)
    } catch {
      inHost = false
    }
  }

  if (!inHost) {
    cleanups.push(connectStandaloneEscape())
  }

  return {
    hostConnected: inHost,
    cleanup: () => {
      for (const fn of cleanups) {
        try {
          fn()
        } catch {}
      }
    },
  }
}

export async function fetchAppToken(): Promise<string> {
  if (!inHost) return ''
  try {
    const token = await tools.getAppToken()
    return typeof token === 'string' ? token.trim() : ''
  } catch {
    return ''
  }
}

export const notify = {
  success(message: string): void {
    if (inHost && tools.toast?.success) {
      tools.toast.success(message).catch(() => sonnerToast.success(message))
      return
    }
    sonnerToast.success(message)
  },
  error(message: string): void {
    if (inHost && tools.toast?.error) {
      tools.toast.error(message).catch(() => sonnerToast.error(message))
      return
    }
    sonnerToast.error(message)
  },
  info(message: string): void {
    if (inHost && tools.toast?.info) {
      tools.toast.info(message).catch(() => sonnerToast.info(message))
      return
    }
    sonnerToast.info(message)
  },
}

export async function confirmAction(opts: {
  title: string
  message: string
  danger?: boolean
  confirmText?: string
  cancelText?: string
}): Promise<boolean> {
  if (inHost && tools.dialog?.confirm) {
    try {
      const supported = await tools.isSupported('dialog.confirm').catch(() => true)
      if (supported) {
        const confirmed = await tools.dialog.confirm({
          title: opts.title,
          content: opts.message,
          okText: opts.confirmText,
          cancelText: opts.cancelText,
          okType: opts.danger ? 'danger' : 'primary',
        })
        return Boolean(confirmed)
      }
    } catch {
      // User cancellation in host dialog must NOT trigger fallback dialog.
      return false
    }
  }

  if (fallbackConfirmHandler) {
    return fallbackConfirmHandler(opts)
  }
  return window.confirm(`${opts.title}\n\n${opts.message}`)
}
