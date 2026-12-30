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
} from '#/lib/back-intercept'
import { textToTaskHtml } from '#/lib/domain'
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
  const [state, setState] = useState<DooTaskContextValue>(() => ({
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

        const resolvedHostUser = user
          ? {
              userid: Number(user.userid),
              nickname: user.nickname,
              email: user.email,
              userimg: user.userimg,
            }
          : null
        if (resolvedHostUser && resolvedHostUser.userid > 0) {
          seedUserProfileCache({
            userid: resolvedHostUser.userid,
            nickname:
              resolvedHostUser.nickname || `用户#${resolvedHostUser.userid}`,
            email: resolvedHostUser.email,
            avatar: resolvedHostUser.userimg || undefined,
          })
        }

        setState({
          status: 'ready',
          hosted: true,
          hostUser: resolvedHostUser,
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

let appTokenCache: { token: string | null; expiresAt: number } | null = null
let appTokenInFlight: Promise<string | null> | null = null

export function invalidateAppTokenCache(): void {
  appTokenCache = null
}

export async function getAppTokenSafe(): Promise<string | null> {
  const now = Date.now()
  if (appTokenCache && appTokenCache.expiresAt > now) {
    return appTokenCache.token
  }
  if (appTokenInFlight) {
    return appTokenInFlight
  }
  appTokenInFlight = (async () => {
    const tools = await getHostedTools()
    if (!tools) {
      appTokenCache = { token: null, expiresAt: Date.now() + 5_000 }
      return null
    }
    try {
      const token = await tools.getAppToken()
      appTokenCache = { token, expiresAt: Date.now() + 30_000 }
      return token
    } catch {
      return null
    } finally {
      appTokenInFlight = null
    }
  })()
  return appTokenInFlight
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

export async function promptInput(options: {
  title: string
  value?: string
  placeholder?: string
}): Promise<string | null> {
  const tools = await getHostedTools()
  if (tools) {
    try {
      return await tools.dialog.input({
        title: options.title,
        value: options.value,
        placeholder: options.placeholder,
      })
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : ''
      if (code !== 'unsupported') return null
    }
  }
  const res = window.prompt(options.title, options.value ?? '')
  return res === null ? null : res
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

// ---- 用户基础资料缓存与合并批量拉取（fetchUsers -> /api/users/basic） ----

const userProfileCache = new Map<number, UserLite | null>()
let pendingUserIds = new Set<number>()
let pendingResolvers: Array<() => void> = []
let flushTimer: ReturnType<typeof setTimeout> | null = null

export function seedUserProfileCache(profile: UserLite): void {
  if (!profile.userid || profile.userid <= 0) return
  const prev = userProfileCache.get(profile.userid)
  userProfileCache.set(profile.userid, {
    userid: profile.userid,
    nickname: profile.nickname || prev?.nickname || `用户#${profile.userid}`,
    email: profile.email || prev?.email,
    avatar: profile.avatar || prev?.avatar,
  })
}

export function getCachedUserProfile(userid: number): UserLite | null | undefined {
  if (!userid || userid <= 0) return null
  return userProfileCache.get(userid)
}

export async function fetchUserProfileCached(
  userid: number,
): Promise<UserLite | null> {
  if (!userid || userid <= 0) return null
  if (userProfileCache.has(userid)) {
    return userProfileCache.get(userid) ?? null
  }
  const tools = await getHostedTools()
  if (!tools) return null

  pendingUserIds.add(userid)
  await new Promise<void>((resolve) => {
    pendingResolvers.push(resolve)
    if (!flushTimer) {
      flushTimer = setTimeout(async () => {
        const batch = Array.from(pendingUserIds)
        const resolvers = pendingResolvers
        pendingUserIds = new Set()
        pendingResolvers = []
        flushTimer = null
        try {
          const profiles = await tools.fetchUsers(batch).catch(() => [])
          const found = new Set<number>()
          for (const p of profiles) {
            const id = Number(p.userid)
            if (id > 0) {
              found.add(id)
              seedUserProfileCache({
                userid: id,
                nickname: p.nickname || `用户#${id}`,
                email: p.email,
                avatar: p.userimg || undefined,
              })
            }
          }
          for (const id of batch) {
            if (!found.has(id) && !userProfileCache.has(id)) {
              userProfileCache.set(id, null)
            }
          }
        } catch {
          for (const id of batch) {
            if (!userProfileCache.has(id)) {
              userProfileCache.set(id, null)
            }
          }
        } finally {
          for (const r of resolvers) r()
        }
      }, 16)
    }
  })
  return userProfileCache.get(userid) ?? null
}

export async function pickDooTaskUsers(options?: {
  selected?: Array<number>
  max?: number
}): Promise<Array<UserLite> | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const res = await tools.selectUsers({
      selected: options?.selected,
      max: options?.max,
    })
    const ids = (res.users ?? []).map((id) => Number(id)).filter((n) => n > 0)
    if (ids.length === 0) return []
    const profiles = await tools.fetchUsers(ids).catch(() => [])
    const map = new Map(profiles.map((u) => [Number(u.userid), u]))
    return ids.map((id) => {
      const u = map.get(id)
      const cached = userProfileCache.get(id)
      const item: UserLite = {
        userid: id,
        nickname: u?.nickname || cached?.nickname || `用户#${id}`,
        email: u?.email || cached?.email,
        avatar: u?.userimg || cached?.avatar || undefined,
      }
      seedUserProfileCache(item)
      return item
    })
  } catch {
    return null
  }
}

export type PickGroupsResult =
  | { status: 'picked'; groupIds: Array<number> }
  | { status: 'cancelled' }
  | { status: 'unsupported' }

export async function pickDooTaskGroups(options?: {
  selected?: Array<number>
  max?: number
  title?: string
}): Promise<PickGroupsResult> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'unsupported' }
  try {
    const res = await tools.selectUsers({
      includeGroups: true,
      onlyGroups: true,
      selected: options?.selected,
      max: options?.max,
      title: options?.title,
    })
    const groupIds = Array.from(
      new Set(
        (res.groups ?? [])
          .map((id) => Number(id))
          .filter((n) => Number.isFinite(n) && n > 0),
      ),
    )
    return { status: 'picked', groupIds }
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : ''
    if (code === 'unsupported') {
      return { status: 'unsupported' }
    }
    return { status: 'cancelled' }
  }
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
  projectId?: number | null
  isHtml?: boolean
}): Promise<'opened' | 'unsupported'> {
  const tools = await getHostedTools()
  if (!tools) return 'unsupported'
  try {
    const htmlContent = params.isHtml
      ? params.content
      : textToTaskHtml(params.content)
    await tools.addTask({
      name: params.name,
      content: htmlContent,
      ...(params.projectId && params.projectId > 0
        ? { projectId: params.projectId }
        : {}),
    })
    return 'opened'
  } catch {
    return 'unsupported'
  }
}

export async function openDooTaskTask(taskId: number): Promise<boolean> {
  if (!taskId || taskId <= 0) return false
  const tools = await getHostedTools()
  if (!tools) return false
  try {
    await tools.openTask(taskId)
    return true
  } catch {
    return false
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
