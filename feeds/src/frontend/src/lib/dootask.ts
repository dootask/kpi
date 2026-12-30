import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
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

export function normalizeAvatarUrl(raw?: string | null): string {
  if (!raw) return ''
  let s = raw.trim()
  if (!s) return ''
  if (s.startsWith('{{RemoteURL}}/')) {
    s = `/${s.slice(14)}`
  } else if (s.startsWith('{{RemoteURL}}')) {
    s = `/${s.slice(13)}`
  }
  return s
}

export function HostProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<HostContextValue>(() => ({
    status: 'loading',
    hosted: false,
    hostUser: null,
    theme: readInitialTheme(),
  }))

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

        const hostUserObj = user
          ? {
              userid: Number(user.userid),
              nickname: user.nickname,
              email: user.email,
              userimg: normalizeAvatarUrl(user.userimg),
            }
          : null

        setState({
          status: 'ready',
          hosted: true,
          hostUser: hostUserObj,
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

  return createElement(HostContext.Provider, { value: state }, children)
}

export function useHost(): HostContextValue {
  return useContext(HostContext)
}

const APP_TOKEN_TTL_MS = 15_000
let cachedAppToken: string | null = null
let cachedAppTokenAt = 0
let inFlightAppToken: Promise<string | null> | null = null

export function invalidateAppTokenCache(): void {
  cachedAppToken = null
  cachedAppTokenAt = 0
}

export async function getAppTokenSafe(): Promise<string | null> {
  if (cachedAppToken && Date.now() - cachedAppTokenAt < APP_TOKEN_TTL_MS) {
    return cachedAppToken
  }
  if (inFlightAppToken) return inFlightAppToken
  inFlightAppToken = (async () => {
    const tools = await getHostedTools()
    if (!tools) return null
    try {
      const token = await tools.getAppToken()
      if (token) {
        cachedAppToken = token
        cachedAppTokenAt = Date.now()
      }
      return token
    } catch {
      return null
    } finally {
      inFlightAppToken = null
    }
  })()
  return inFlightAppToken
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
      const supported = await tools
        .isSupported('dialog.confirm')
        .catch(() => true)
      if (supported) {
        return await tools.dialog.confirm({
          title: options.title,
          content: options.content,
          okType: options.okType ?? 'primary',
        })
      }
    } catch (err) {
      const msg = String(err || '').toLowerCase()
      if (msg.includes('cancel')) return false
    }
  }
  return window.confirm(`${options.title}\n\n${options.content}`)
}

export async function openUserCardSafe(userid: number): Promise<void> {
  if (userid <= 0) return
  const tools = await getHostedTools()
  if (!tools) return
  try {
    await tools.openUserCard(userid)
  } catch {
    // ignore
  }
}

export type PickUsersResult =
  | { status: 'picked'; users: Array<UserLite> }
  | { status: 'cancelled' }
  | { status: 'standalone' }

export async function pickUsersSafe(options: {
  selected?: Array<number>
  max?: number
  title?: string
}): Promise<PickUsersResult> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'standalone' }
  try {
    const raw = await tools.selectUsers({
      selected: options.selected,
      max: options.max,
      title: options.title,
    })
    const ids = Array.isArray(raw?.users)
      ? raw.users.map(Number).filter((n) => n > 0)
      : []
    if (ids.length === 0) return { status: 'picked', users: [] }
    let users: Array<UserLite> = ids.map((id) => ({
      userid: id,
      nickname: `#${id}`,
    }))
    try {
      const fetched = await tools.fetchUsers(ids)
      if (Array.isArray(fetched) && fetched.length > 0) {
        const map = new Map<number, UserLite>()
        for (const u of fetched) {
          const uid = Number(u.userid)
          map.set(uid, {
            userid: uid,
            nickname: u.nickname || `#${uid}`,
            email: u.email,
            avatar: normalizeAvatarUrl(u.userimg),
          })
        }
        users = ids.map(
          (id) => map.get(id) ?? { userid: id, nickname: `#${id}` },
        )
      }
    } catch {
      // keep fallback
    }
    return { status: 'picked', users }
  } catch (err) {
    const msg = String(err || '').toLowerCase()
    if (msg.includes('cancel')) return { status: 'cancelled' }
    return { status: 'standalone' }
  }
}

export type PickGroupResult =
  | { status: 'picked'; group: { id: number; name: string } | null }
  | { status: 'cancelled' }
  | { status: 'standalone' }

export async function pickGroupSafe(options: {
  selected?: number[]
  title?: string
}): Promise<PickGroupResult> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'standalone' }
  try {
    const raw = (await tools.selectUsers({
      selected: options.selected,
      max: 1,
      title: options.title,
      includeGroups: true,
      onlyGroups: true,
    } as Parameters<typeof tools.selectUsers>[0])) as unknown as {
      groups?: Array<number | { id?: number; dialog_id?: number; name?: string }>
      dialogs?: Array<
        number | { id?: number; dialog_id?: number; name?: string }
      >
    }
    const list = raw?.groups ?? raw?.dialogs ?? []
    if (Array.isArray(list) && list.length > 0) {
      const first = list[0]
      if (typeof first === 'number') {
        return {
          status: 'picked',
          group: { id: first, name: `Group #${first}` },
        }
      }
      const gid = Number(first?.id ?? first?.dialog_id ?? 0)
      if (gid > 0) {
        return {
          status: 'picked',
          group: { id: gid, name: first?.name || `Group #${gid}` },
        }
      }
    }
    return { status: 'picked', group: null }
  } catch (err) {
    const msg = String(err || '').toLowerCase()
    if (msg.includes('cancel')) return { status: 'cancelled' }
    return { status: 'standalone' }
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function formatTaskContentHtml(lines: string[]): string {
  return lines
    .map((line) =>
      line.trim() === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`,
    )
    .join('')
}

/**
 * Escalate a feed entry into a workspace task via host `addTask`.
 * Pre-fills original title, authorized summary, and source URL; never fakes success.
 */
export async function createEntryTaskSafe(options: {
  entryTitle: string
  sourceTitle: string
  channelName: string
  summary: string
  originalUrl: string
  triageNote?: string
  owner?: number[]
}): Promise<{ taskId: number; taskName: string } | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  const name = `[资讯跟进] ${options.entryTitle}`
  const lines = [
    `频道：${options.channelName}`,
    `来源：${options.sourceTitle}`,
    `原文链接：${options.originalUrl}`,
    '',
    `摘要：${options.summary}`,
  ]
  if (options.triageNote?.trim()) {
    lines.push('', `研判说明：${options.triageNote.trim()}`)
  }
  try {
    const res = await tools.addTask({
      name,
      content: formatTaskContentHtml(lines),
      owner: options.owner,
    })
    const rawRes = res as unknown as { id?: number; task_id?: number } | undefined
    const taskId = Number(rawRes?.id ?? rawRes?.task_id ?? 0)
    if (taskId > 0) {
      return { taskId, taskName: name }
    }
    return null
  } catch {
    return null
  }
}
