import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'
import { toast as sonnerToast } from 'sonner'
import type * as DooTaskTools from '@dootask/tools'
import {
  connectBackLayers,
  connectStandaloneEscape,
} from '@/lib/back-intercept'
import { connectHostLayout } from '@/lib/host-layout'
import { normalizeLocale, setAppLocale } from '@/lib/i18n'
import type { UserLite } from '@/lib/types'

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

export function DooTaskProvider({
  skipHost,
  children,
}: {
  skipHost?: boolean
  children: React.ReactNode
}) {
  const [state, setState] = useState<DooTaskContextValue>(() => ({
    status: skipHost ? 'standalone' : 'loading',
    hosted: false,
    hostUser: null,
    theme: readInitialTheme(),
  }))

  useEffect(() => {
    const initialTheme = readInitialTheme()
    applyDocumentTheme(initialTheme)

    if (skipHost) {
      setState({
        status: 'standalone',
        hosted: false,
        hostUser: null,
        theme: initialTheme,
      })
      return
    }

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
          getAppTokenSafe(),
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

        if (user && Number(user.userid) > 0 && user.userimg) {
          userAvatarCache.set(Number(user.userid), user.userimg)
        }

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
  }, [skipHost])

  return createElement(DooTaskContext.Provider, { value: state }, children)
}

export function useDooTask(): DooTaskContextValue {
  return useContext(DooTaskContext)
}

const APP_TOKEN_TTL_MS = 30_000
let cachedAppToken: string | null = null
let cachedAppTokenAt = 0
let inFlightAppToken: Promise<string | null> | null = null

export function clearAppTokenCache(): void {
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
      return token || null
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
      return await tools.dialog.confirm({
        title: options.title,
        content: options.content,
        okType: options.okType ?? 'primary',
      })
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : ''
      if (code !== 'unsupported') return false
    }
  }
  return window.confirm(`${options.title}\n\n${options.content}`)
}

export type PickUsersResult =
  | { status: 'picked'; users: Array<UserLite> }
  | { status: 'cancelled' }
  | { status: 'unsupported' }

export async function pickDooTaskUsers(options?: {
  selected?: Array<number>
  max?: number
}): Promise<PickUsersResult> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'unsupported' }
  try {
    const res = await tools.selectUsers({
      selected: options?.selected,
      max: options?.max,
    })
    const ids = (res.users ?? []).map((id) => Number(id)).filter((n) => n > 0)
    if (ids.length === 0) return { status: 'picked', users: [] }
    const profiles = await tools.fetchUsers(ids).catch(() => [])
    const map = new Map(profiles.map((u) => [Number(u.userid), u]))
    for (const u of profiles) {
      const uid = Number(u.userid)
      if (uid > 0) {
        userAvatarCache.set(uid, u.userimg || '')
      }
    }
    return {
      status: 'picked',
      users: ids.map((id) => {
        const u = map.get(id)
        return {
          userid: id,
          nickname: u?.nickname || `用户#${id}`,
          email: u?.email,
          avatar: u?.userimg,
        }
      }),
    }
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : ''
    if (code === 'unsupported') return { status: 'unsupported' }
    return { status: 'cancelled' }
  }
}

export async function registerBeforeClose(
  message: string,
): Promise<() => void> {
  const tools = await getHostedTools()
  if (!tools) return () => {}
  try {
    return tools.onBeforeClose(() => message)
  } catch {
    return () => {}
  }
}

const userAvatarCache = new Map<number, string>()
const pendingAvatarRequests = new Map<number, Array<(url: string) => void>>()
let avatarBatchTimer: ReturnType<typeof setTimeout> | null = null

async function flushAvatarBatch(): Promise<void> {
  avatarBatchTimer = null
  const entries = Array.from(pendingAvatarRequests.entries())
  pendingAvatarRequests.clear()
  if (entries.length === 0) return

  const ids = entries.map(([id]) => id)
  const tools = await getHostedTools()
  if (tools) {
    try {
      const profiles = await tools.fetchUsers(ids)
      for (const u of profiles) {
        const uid = Number(u.userid)
        if (uid > 0) {
          userAvatarCache.set(uid, u.userimg || '')
        }
      }
    } catch {
      // ignore fetch error and fall back to initial avatar
    }
  }

  for (const [id, callbacks] of entries) {
    if (!userAvatarCache.has(id)) {
      userAvatarCache.set(id, '')
    }
    const resolved = userAvatarCache.get(id) || ''
    for (const cb of callbacks) cb(resolved)
  }
}

export function getCachedUserAvatar(userid: number): string | undefined {
  return userAvatarCache.get(userid)
}

export function resolveDooTaskUserAvatar(userid: number): Promise<string> {
  if (!userid || userid <= 0) return Promise.resolve('')
  if (userAvatarCache.has(userid)) {
    return Promise.resolve(userAvatarCache.get(userid) || '')
  }
  return new Promise<string>((resolve) => {
    const list = pendingAvatarRequests.get(userid)
    if (list) {
      list.push(resolve)
    } else {
      pendingAvatarRequests.set(userid, [resolve])
    }
    if (!avatarBatchTimer) {
      avatarBatchTimer = setTimeout(() => {
        void flushAvatarBatch()
      }, 24)
    }
  })
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * 将纯文本（含换行）安全转换为 DooTask 富文本任务描述 HTML 段落，
 * 避免直接传 `\n` 在富文本编辑器中丢换行。
 */
export function plainTextToTaskHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').trim()
  if (!normalized) return ''
  return normalized
    .split('\n')
    .map((line) => (line.trim() ? `<p>${escapeHtml(line)}</p>` : '<p><br></p>'))
    .join('')
}

export async function openUserCardSafe(userid: number): Promise<void> {
  if (!userid || userid <= 0) return
  const tools = await getHostedTools()
  if (!tools) return
  try {
    await tools.openUserCard(userid)
  } catch {
    // ignore outside host
  }
}

export async function openDooTaskAddTask(params: {
  name: string
  content: string
  owner?: Array<number>
}): Promise<'opened' | 'unsupported'> {
  const tools = await getHostedTools()
  if (!tools) return 'unsupported'
  try {
    await tools.addTask({
      name: params.name,
      content: plainTextToTaskHtml(params.content),
      ...(params.owner && params.owner.length > 0
        ? { owner: params.owner }
        : {}),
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
    // fallback below
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}
