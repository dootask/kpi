import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { toast as sonnerToast } from 'sonner'
import type * as HostTools from '@dootask/tools'
import {
  connectBackLayers,
  connectStandaloneEscape,
} from '@/lib/back-intercept'
import { connectHostLayout } from '@/lib/host-layout'
import { normalizeLocale, setAppLocale } from '@/lib/i18n'
import type { UserLite } from '@/lib/types'

export type ThemeMode = 'light' | 'dark'
export type HostStatus = 'loading' | 'ready' | 'standalone'

export interface HostUser {
  userid: number
  nickname?: string
  email?: string
  userimg?: string
}

export interface HostContextValue {
  status: HostStatus
  hosted: boolean
  hostUser: HostUser | null
  theme: ThemeMode
}

const HostContext = createContext<HostContextValue>({
  status: 'loading',
  hosted: false,
  hostUser: null,
  theme: 'light',
})

let hostedToolsPromise: Promise<typeof HostTools | null> | null = null

export function getHostedTools(): Promise<typeof HostTools | null> {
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

export function normalizeAvatarUrl(raw?: string | null): string {
  if (!raw) return ''
  let s = raw.trim()
  if (!s) return ''
  if (s.startsWith('{{RemoteURL}}/')) {
    s = `/${s.slice('{{RemoteURL}}/'.length)}`
  } else if (s.startsWith('{{RemoteURL}}')) {
    s = `/${s.slice('{{RemoteURL}}'.length)}`
  }
  return s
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

export async function getAuthToken(): Promise<string> {
  const tools = await getHostedTools()
  if (!tools) return ''
  try {
    return (await tools.getAppToken()) || ''
  } catch {
    return ''
  }
}

export async function notifySuccess(msg: string): Promise<void> {
  const tools = await getHostedTools()
  if (tools?.toast?.success) {
    try {
      await tools.toast.success(msg)
      return
    } catch {}
  }
  sonnerToast.success(msg)
}

export async function notifyError(msg: string): Promise<void> {
  const tools = await getHostedTools()
  if (tools?.toast?.error) {
    try {
      await tools.toast.error(msg)
      return
    } catch {}
  }
  sonnerToast.error(msg)
}

export async function notifyInfo(msg: string): Promise<void> {
  const tools = await getHostedTools()
  if (tools?.toast?.info) {
    try {
      await tools.toast.info(msg)
      return
    } catch {}
  }
  sonnerToast.info(msg)
}

export async function confirmAction(options: {
  title: string
  content: string
  confirmText?: string
  cancelText?: string
  type?: 'warning' | 'error' | 'info'
}): Promise<boolean> {
  const tools = await getHostedTools()
  if (tools?.dialog?.confirm) {
    try {
      const ok = await tools.dialog.confirm({
        title: options.title,
        content: options.content,
        okText: options.confirmText,
        cancelText: options.cancelText,
        okType: options.type === 'error' ? 'danger' : options.type === 'warning' ? 'warning' : 'primary',
      })
      return Boolean(ok)
    } catch (err) {
      // User cancellation MUST NOT trigger a second fallback dialog!
      const msg = String(err ?? '').toLowerCase()
      if (msg.includes('cancel') || msg.includes('close')) {
        return false
      }
    }
  }
  return window.confirm(`${options.title}\n\n${options.content}`)
}

export async function promptDialog(options: {
  title: string
  value?: string
  placeholder?: string
  okText?: string
  okType?: 'primary' | 'danger' | 'warning'
  cancelText?: string
  multiline?: boolean
  numeric?: boolean
}): Promise<string | null> {
  const tools = await getHostedTools()
  if (tools?.dialog?.input) {
    try {
      const supported = await tools.isSupported('dialog.input').catch(() => true)
      if (supported) {
        return await tools.dialog.input({
          title: options.title,
          value: options.value,
          placeholder: options.placeholder,
          okText: options.okText,
          okType: options.okType ?? 'primary',
          cancelText: options.cancelText,
          multiline: options.multiline,
          numeric: options.numeric,
        })
      }
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : ''
      const msg = String(err ?? '').toLowerCase()
      if (code === 'cancelled' || msg.includes('cancel') || msg.includes('close')) {
        return null
      }
      if (code !== 'unsupported') {
        return null
      }
    }
  }
  await notifyInfo('请在 DooTask 客户端内使用此操作')
  return null
}

export async function pickHostUsers(options: {
  selected?: Array<number>
  max?: number
}): Promise<
  | { status: 'picked'; users: Array<UserLite> }
  | { status: 'cancelled' }
  | { status: 'standalone' }
> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'standalone' }
  try {
    const picked = await tools.selectUsers({
      selected: options.selected ?? [],
      max: options.max ?? 10,
    })
    const raw = Array.isArray(picked)
      ? picked
      : ((picked as { users?: Array<unknown> })?.users ?? [])
    if (!Array.isArray(raw) || raw.length === 0) return { status: 'cancelled' }
    const users: Array<UserLite> = raw
      .map((item) => {
        const uid =
          typeof item === 'number'
            ? item
            : Number((item as { userid?: number }).userid ?? 0)
        const nick =
          typeof item === 'object' && item && 'nickname' in item
            ? String((item as { nickname?: string }).nickname ?? '')
            : ''
        const img =
          typeof item === 'object' && item && 'userimg' in item
            ? String((item as { userimg?: string }).userimg ?? '')
            : ''
        return {
          userid: uid,
          nickname: nick || `#${uid}`,
          avatar: normalizeAvatarUrl(img),
        }
      })
      .filter((u) => u.userid > 0)
    return { status: 'picked', users }
  } catch {
    return { status: 'cancelled' }
  }
}

export async function pickHostGroups(options?: {
  max?: number
}): Promise<
  | { status: 'picked'; groups: Array<{ id: number; name: string }> }
  | { status: 'cancelled' }
  | { status: 'standalone' }
> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'standalone' }
  try {
    const picked = await tools.selectUsers({
      includeGroups: true,
      onlyGroups: true,
      max: options?.max ?? 1,
    })
    const raw = Array.isArray(picked)
      ? picked
      : ((picked as { dialogs?: Array<unknown>; users?: Array<unknown> })
          ?.dialogs ??
        (picked as { users?: Array<unknown> })?.users ??
        [])
    if (!Array.isArray(raw) || raw.length === 0) return { status: 'cancelled' }
    const groups = raw
      .map((item) => {
        const obj = (item ?? {}) as Record<string, unknown>
        const id = Number(obj.dialog_id ?? obj.id ?? obj.userid ?? 0)
        const name = String(obj.name ?? obj.nickname ?? `Group #${id}`)
        return { id, name }
      })
      .filter((g) => g.id > 0)
    return { status: 'picked', groups }
  } catch {
    return { status: 'cancelled' }
  }
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * Formats plain lines into escaped HTML <p> blocks required by host addTask.
 */
export function formatTaskContentHtml(lines: string[]): string {
  return lines
    .map((line) => {
      const trimmed = line.trim()
      if (!trimmed) return '<p><br></p>'
      return `<p>${escapeHtml(line)}</p>`
    })
    .join('')
}

export async function openHostAddTask(params: {
  name: string
  lines: string[]
  owner?: number[]
}): Promise<{ status: 'created' | 'cancelled' | 'standalone'; taskId?: number }> {
  const tools = await getHostedTools()
  if (!tools?.addTask) return { status: 'standalone' }
  try {
    const res: unknown = await tools.addTask({
      name: params.name,
      content: formatTaskContentHtml(params.lines),
      owner: params.owner && params.owner.length > 0 ? params.owner : undefined,
    })
    const obj = (res && typeof res === 'object' ? res : null) as {
      id?: number
      task_id?: number
    } | null
    const taskId = Number(obj?.id ?? obj?.task_id ?? 0)
    if (taskId > 0) return { status: 'created', taskId }
    return { status: 'cancelled' }
  } catch {
    return { status: 'cancelled' }
  }
}

export async function openHostUserCard(userid: number): Promise<void> {
  if (!userid) return
  const tools = await getHostedTools()
  if (!tools?.openUserCard) return
  try {
    await tools.openUserCard(userid)
  } catch {}
}

export function HostProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<HostContextValue>({
    status: 'loading',
    hosted: false,
    hostUser: null,
    theme: readInitialTheme(),
  })

  useEffect(() => {
    let alive = true
    const cleanups: Array<() => void> = []

    const init = async () => {
      const tools = await getHostedTools()
      if (!alive) return
      if (!tools) {
        const theme = applyDocumentTheme(readInitialTheme())
        cleanups.push(connectStandaloneEscape())
        setValue({ status: 'standalone', hosted: false, hostUser: null, theme })
        return
      }

      const [rawTheme, rawLang, userInfo] = await Promise.all([
        tools.getTheme().catch(() => readInitialTheme()),
        tools.getLanguage().catch(() => ''),
        tools.getUserInfo().catch(() => null),
      ])
      if (!alive) return

      const theme = applyDocumentTheme(rawTheme || readInitialTheme())
      if (rawLang) setAppLocale(normalizeLocale(rawLang))

      cleanups.push(
        tools.onThemeChange((nextTheme) => {
          const resolved = applyDocumentTheme(nextTheme)
          setValue((prev) => ({ ...prev, theme: resolved }))
        }),
      )
      cleanups.push(
        tools.onLanguageChange((nextLang) => {
          setAppLocale(normalizeLocale(nextLang))
        }),
      )
      cleanups.push(await connectHostLayout(tools))
      cleanups.push(connectBackLayers(tools))

      setValue({
        status: 'ready',
        hosted: true,
        hostUser: userInfo
          ? {
              userid: Number(userInfo.userid),
              nickname: userInfo.nickname,
              email: userInfo.email,
              userimg: normalizeAvatarUrl(userInfo.userimg),
            }
          : null,
        theme,
      })
    }

    void init()
    return () => {
      alive = false
      for (const fn of cleanups) {
        try {
          fn()
        } catch {}
      }
    }
  }, [])

  return createElement(HostContext.Provider, { value }, children)
}

export function useHost(): HostContextValue {
  return useContext(HostContext)
}
