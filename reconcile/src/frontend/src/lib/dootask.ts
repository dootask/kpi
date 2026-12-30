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
      // fallback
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
      } catch {
        return false
      }
    }
  }
  if (fallbackConfirmHandler) {
    return fallbackConfirmHandler(opts)
  }
  return window.confirm(opts.message)
}

export interface PickedUser {
  id: number
  nickname: string
  avatar: string
}

/**
 * 调用宿主原生选人组件（取消返回 null，不清空已有值也不报错）
 */
export async function pickSingleUser(selectedId?: number): Promise<PickedUser | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const res = await tools.selectUsers({
      selected: selectedId && selectedId > 0 ? [selectedId] : [],
      max: 1,
    })
    const first = res.users?.[0]
    const uid =
      typeof first === 'number'
        ? first
        : Number((first as { userid?: number } | undefined)?.userid ?? 0)
    if (!uid || uid <= 0) return null
    let nickname = `User #${uid}`
    let avatar = ''
    try {
      const details = await tools.fetchUsers([uid])
      const info = Array.isArray(details) ? details[0] : undefined
      if (info) {
        nickname = info.nickname || nickname
        avatar = info.userimg || avatar
      }
    } catch {
      // ignore enrich failure
    }
    return { id: uid, nickname, avatar }
  } catch {
    // cancelled or unsupported -> preserve existing state
    return null
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function linesToHtmlParagraphs(lines: string[]): string {
  return lines
    .map((line) => (line.trim() === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`))
    .join('')
}

/**
 * 通过宿主 addTask 预填跟进任务（按 UI_GUIDELINES §5.4 对每行 HTML 转义并包裹 <p>）。
 * 取消或无宿主环境绝不造假成功，仅拿到真实任务 ID 才返回。
 */
export async function createFollowupTask(params: {
  name: string
  lines: string[]
  ownerId?: number
}): Promise<number | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const res = (await tools.addTask({
      name: params.name,
      content: linesToHtmlParagraphs(params.lines),
      owner: params.ownerId && params.ownerId > 0 ? [params.ownerId] : undefined,
    })) as unknown
    if (res && typeof res === 'object') {
      const obj = res as Record<string, unknown>
      const id = Number(obj.id ?? obj.task_id ?? (obj.data as Record<string, unknown> | undefined)?.id ?? 0)
      if (id > 0) return id
    }
    return null
  } catch {
    return null
  }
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
