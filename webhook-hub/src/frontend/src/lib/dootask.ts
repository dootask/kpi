import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'
import type * as DooTaskTools from '@dootask/tools'
import {
  connectBackLayers,
  connectStandaloneEscape,
} from '#/lib/back-intercept'
import { connectHostLayout } from '#/lib/host-layout'
import { normalizeLocale, setAppLocale } from '#/lib/i18n'
import type { UserLite } from '#/lib/types'

export type ThemeMode = 'light' | 'dark'
export type DooTaskStatus = 'loading' | 'ready' | 'standalone'

export interface DooTaskHostUser {
  userid: number
  nickname?: string
  email?: string
  userimg?: string
}

export interface DooTaskContextValue {
  status: DooTaskStatus
  hosted: boolean
  hostUser: DooTaskHostUser | null
  theme: ThemeMode
}

const DooTaskContext = createContext<DooTaskContextValue>({
  status: 'loading',
  hosted: false,
  hostUser: null,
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
    if (root.classList.contains('wh-embed')) {
      root.style.backgroundColor = 'transparent'
    } else {
      root.style.backgroundColor = resolved === 'dark' ? '#0F0F11' : '#F2F3F5'
    }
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

export function DooTaskProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<DooTaskContextValue>({
    status: 'loading',
    hosted: false,
    hostUser: null,
    theme: 'light',
  })

  useEffect(() => {
    const initialTheme = readInitialTheme()
    applyDocumentTheme(initialTheme)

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
          hostUser: null,
          theme: initialTheme,
        })
        return
      }

      try {
        const [user, theme, language, offLayout] = await Promise.all([
          tools.getUserInfo().catch(() => null),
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
        if (language) {
          setAppLocale(normalizeLocale(language))
        }

        cleanups.push(
          tools.onThemeChange((nextTheme) => {
            const resolved = applyDocumentTheme(nextTheme)
            setState((prev) => ({ ...prev, theme: resolved }))
          }),
        )
        cleanups.push(
          tools.onLanguageChange((nextLang) => {
            setAppLocale(normalizeLocale(nextLang))
          }),
        )

        setState({
          status: 'ready',
          hosted: true,
          hostUser: user
            ? {
                userid: Number(user.userid),
                nickname: user.nickname,
                email: user.email,
                userimg: user.userimg,
              }
            : null,
          theme: resolvedTheme,
        })
      } catch {
        if (!aborted) {
          setState({
            status: 'standalone',
            hosted: false,
            hostUser: null,
            theme: initialTheme,
          })
        }
      }
    }

    void boot()
    return () => {
      aborted = true
      for (const fn of cleanups) fn()
    }
  }, [])

  return createElement(DooTaskContext.Provider, { value: state }, children)
}

export function useDooTask(): DooTaskContextValue {
  return useContext(DooTaskContext)
}

let inFlightTokenPromise: Promise<string | null> | null = null

export async function getAppTokenSafe(): Promise<string | null> {
  if (inFlightTokenPromise) return inFlightTokenPromise
  inFlightTokenPromise = (async () => {
    const tools = await getHostedTools()
    if (!tools) return null
    try {
      return await tools.getAppToken()
    } catch {
      return null
    }
  })()
  try {
    return await inFlightTokenPromise
  } finally {
    inFlightTokenPromise = null
  }
}

export async function showToast(
  kind: 'success' | 'error' | 'warning' | 'info',
  text: string,
): Promise<void> {
  const tools = await getHostedTools()
  if (tools) {
    try {
      await tools.toast[kind](text)
      return
    } catch {
      // fallback
    }
  }
  const { toast: sonnerToast } = await import('sonner')
  sonnerToast[kind](text)
}

export async function confirmAction(options: {
  title: string
  content: string
  okType?: 'primary' | 'danger' | 'warning'
}): Promise<boolean> {
  const tools = await getHostedTools()
  if (tools) {
    try {
      return await tools.dialog.confirm({
        title: options.title,
        content: options.content,
        okType: options.okType ?? 'primary',
      })
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : ''
      const msg = err instanceof Error ? err.message : String(err ?? '')
      if (code === 'cancelled' || msg.includes('cancelled')) {
        return false
      }
      // fallback only when host dialog is unavailable/unsupported
    }
  }
  return window.confirm(`${options.title}\n\n${options.content}`)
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

function isCancelledError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: string; message?: string }
  return e.code === 'cancelled' || e.message === 'cancelled'
}

export function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Convert plain text lines into safe DooTask task description HTML paragraphs (`<p>...</p>`).
 * Never passes raw `\n` directly to `addTask`.
 */
export function plainTextToTaskHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n')
  if (!normalized.trim()) return ''
  return normalized
    .split('\n')
    .map((line) => (line === '' ? '<p><br></p>' : `<p>${escapeHtmlText(line)}</p>`))
    .join('')
}

export async function fetchDooTaskUsersSafe(
  ids: Array<number>,
): Promise<Record<number, UserLite>> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => Number(id)).filter((n) => Number.isFinite(n) && n > 0)),
  )
  if (uniqueIds.length === 0) return {}
  const tools = await getHostedTools()
  if (!tools) return {}
  try {
    const profiles = await tools.fetchUsers(uniqueIds)
    const map: Record<number, UserLite> = {}
    for (const u of profiles) {
      const uid = Number(u.userid)
      if (!uid || uid <= 0) continue
      map[uid] = {
        userid: uid,
        nickname: u.nickname || `用户#${uid}`,
        email: u.email,
        avatar: u.userimg || undefined,
      }
    }
    return map
  } catch {
    return {}
  }
}

export type PickUsersResult =
  | { status: 'ok'; users: Array<UserLite> }
  | { status: 'cancelled' }
  | { status: 'unsupported' }

export async function pickDooTaskUsers(options?: {
  selected?: Array<number>
  max?: number
  title?: string
}): Promise<PickUsersResult> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'unsupported' }
  try {
    const res = await tools.selectUsers({
      selected: options?.selected,
      max: options?.max,
      title: options?.title,
    })
    const ids = (res.users ?? []).map((id) => Number(id)).filter((n) => n > 0)
    if (ids.length === 0) return { status: 'ok', users: [] }
    const map = await fetchDooTaskUsersSafe(ids)
    return {
      status: 'ok',
      users: ids.map((id) => {
        const u = map[id]
        return {
          userid: id,
          nickname: u?.nickname || `用户#${id}`,
          email: u?.email,
          avatar: u?.avatar,
        }
      }),
    }
  } catch (err) {
    if (isCancelledError(err)) return { status: 'cancelled' }
    return { status: 'unsupported' }
  }
}

export type PickGroupResult =
  | { status: 'ok'; groupId: number | null }
  | { status: 'cancelled' }
  | { status: 'unsupported' }

export async function pickDooTaskGroup(options?: {
  selected?: Array<number>
  title?: string
}): Promise<PickGroupResult> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'unsupported' }
  try {
    const res = await tools.selectUsers({
      includeGroups: true,
      onlyGroups: true,
      max: 1,
      selected: options?.selected,
      title: options?.title,
    })
    const groupIds = (res.groups ?? [])
      .map((id) => Number(id))
      .filter((n) => Number.isFinite(n) && n > 0)
    return { status: 'ok', groupId: groupIds[0] ?? null }
  } catch (err) {
    if (isCancelledError(err)) return { status: 'cancelled' }
    return { status: 'unsupported' }
  }
}

export async function openDooTaskAddTask(params: {
  name: string
  content: string
}): Promise<'opened' | 'unsupported'> {
  const tools = await getHostedTools()
  if (!tools) return 'unsupported'
  try {
    await tools.addTask({
      name: params.name,
      content: plainTextToTaskHtml(params.content),
    })
    return 'opened'
  } catch {
    return 'unsupported'
  }
}

export async function downloadDooTaskFile(
  url: string,
  filename?: string,
): Promise<void> {
  const absUrl =
    url.startsWith('http://') || url.startsWith('https://')
      ? url
      : `${window.location.origin}${url}`
  const tools = await getHostedTools()
  if (tools) {
    try {
      await tools.download(absUrl)
      return
    } catch {
      // fallback
    }
  }
  const a = document.createElement('a')
  a.href = absUrl
  if (filename) a.download = filename
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  document.body.appendChild(a)
  a.click()
  a.remove()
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
