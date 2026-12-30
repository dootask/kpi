import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { toast as sonnerToast } from 'sonner'
import type * as DooTaskTools from '@dootask/tools'
import {
  connectBackLayers,
  connectStandaloneEscape,
} from '@/lib/back-intercept'
import { connectHostLayout } from '@/lib/host-layout'
import { setAppLocale } from '@/lib/i18n'

export type ThemeMode = 'light' | 'dark'
export type HostStatus = 'loading' | 'ready' | 'standalone'

export interface HostContextValue {
  status: HostStatus
  hosted: boolean
  theme: ThemeMode
}

const HostContext = createContext<HostContextValue>({
  status: 'loading',
  hosted: false,
  theme: 'light',
})

let hostedToolsPromise: Promise<typeof DooTaskTools | null> | null = null

export function getHostedTools(): Promise<typeof DooTaskTools | null> {
  if (typeof window === 'undefined') return Promise.resolve(null)
  hostedToolsPromise ??= import('@dootask/tools')
    .then(async (tools) => {
      if (!(await tools.isHosted())) return null
      try {
        await tools.ready()
      } catch {
        return null
      }
      return tools
    })
    .catch(() => null)
  return hostedToolsPromise
}

export function applyDocumentTheme(theme: string): ThemeMode {
  const resolved: ThemeMode = theme === 'dark' ? 'dark' : 'light'
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    root.classList.toggle('dark', resolved === 'dark')
    root.classList.toggle('light', resolved === 'light')
    root.style.colorScheme = resolved
  }
  return resolved
}

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light'
  const qp = new URLSearchParams(window.location.search).get('theme')
  if (qp === 'dark' || qp === 'light') return qp
  if (document.documentElement.classList.contains('dark')) return 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

export function HostProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<HostContextValue>(() => ({
    status: 'loading',
    hosted: false,
    theme: readInitialTheme(),
  }))

  useEffect(() => {
    const initialTheme = readInitialTheme()
    applyDocumentTheme(initialTheme)
    const qpLang = new URLSearchParams(window.location.search).get('lang')
    if (qpLang) setAppLocale(qpLang)

    let aborted = false
    const cleanups: Array<() => void> = []

    async function boot() {
      const tools = await getHostedTools()
      if (aborted) return

      if (!tools) {
        cleanups.push(connectStandaloneEscape())
        const qpTheme = new URLSearchParams(window.location.search).get('theme')
        if (!qpTheme || qpTheme === 'auto') {
          const mq = window.matchMedia('(prefers-color-scheme: dark)')
          const onMq = (e: MediaQueryListEvent) => {
            const next = applyDocumentTheme(e.matches ? 'dark' : 'light')
            setState((prev) => ({ ...prev, theme: next }))
          }
          mq.addEventListener('change', onMq)
          cleanups.push(() => mq.removeEventListener('change', onMq))
        }
        setState({
          status: 'standalone',
          hosted: false,
          theme: initialTheme,
        })
        return
      }

      try {
        const [theme, language, offLayout] = await Promise.all([
          tools.getTheme().catch(() => initialTheme),
          tools.getLanguage().catch(() => null),
          connectHostLayout(tools),
        ])
        if (aborted) {
          offLayout()
          return
        }
        cleanups.push(offLayout)
        cleanups.push(connectBackLayers(tools))

        const resolvedTheme = applyDocumentTheme(theme)
        if (language) setAppLocale(language)

        cleanups.push(
          tools.onThemeChange((nextTheme) => {
            const resolved = applyDocumentTheme(nextTheme)
            setState((prev) => ({ ...prev, theme: resolved }))
          }),
        )
        cleanups.push(
          tools.onLanguageChange((nextLang) => {
            setAppLocale(nextLang)
          }),
        )

        setState({
          status: 'ready',
          hosted: true,
          theme: resolvedTheme,
        })
      } catch {
        setState({
          status: 'standalone',
          hosted: false,
          theme: initialTheme,
        })
      }
    }

    void boot()
    return () => {
      aborted = true
      for (const fn of cleanups) fn()
    }
  }, [])

  return createElement(HostContext.Provider, { value: state }, children)
}

export function useHost() {
  return useContext(HostContext)
}

export async function getAuthToken(): Promise<string> {
  const tools = await getHostedTools()
  if (tools) {
    try {
      const token = await tools.getAppToken()
      if (token) return token
    } catch {
      // ignore
    }
  }
  return ''
}

export async function showToast(
  type: 'success' | 'error' | 'info' | 'warning',
  message: string,
): Promise<void> {
  const tools = await getHostedTools()
  if (tools) {
    try {
      if (type === 'success') {
        await tools.toast.success(message)
        return
      }
      if (type === 'error') {
        await tools.toast.error(message)
        return
      }
      if (type === 'warning') {
        await tools.toast.warning(message)
        return
      }
      await tools.toast.info(message)
      return
    } catch {
      // fallback to local sonner toast
    }
  }
  if (type === 'success') sonnerToast.success(message)
  else if (type === 'error') sonnerToast.error(message)
  else if (type === 'warning') sonnerToast.warning(message)
  else sonnerToast.info(message)
}

export interface ConfirmOptions {
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
}

type FallbackConfirmHandler = (opts: ConfirmOptions) => Promise<boolean>
let fallbackConfirmHandler: FallbackConfirmHandler | null = null

export function registerFallbackConfirm(
  handler: FallbackConfirmHandler | null,
): void {
  fallbackConfirmHandler = handler
}

/**
 * 宿主内优先调用原生 dialog.confirm；用户取消绝不二次降级。
 * 仅在独立模式或宿主不支持时回退到本地等语义确认框。
 */
export async function confirmAction(opts: ConfirmOptions): Promise<boolean> {
  const tools = await getHostedTools()
  if (tools) {
    const supported = await tools.isSupported('dialog').catch(() => true)
    if (supported) {
      try {
        const res = await tools.dialog.confirm({
          title: opts.title,
          content: opts.message,
          okText: opts.confirmText,
          cancelText: opts.cancelText,
          okType: opts.danger ? 'danger' : 'primary',
        })
        return Boolean(res)
      } catch (err) {
        // Check if user cancelled vs unsupported
        const msg = err instanceof Error ? err.message.toLowerCase() : ''
        if (msg.includes('cancel')) return false
        return false
      }
    }
  }
  if (fallbackConfirmHandler) {
    return fallbackConfirmHandler(opts)
  }
  return window.confirm(opts.message)
}

export async function openUserCardSafe(userid: number): Promise<void> {
  if (!userid || userid <= 0) return
  const tools = await getHostedTools()
  if (!tools) return
  try {
    await tools.openUserCard(userid)
  } catch {
    // ignore
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fallback
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}
