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

export function DooTaskProvider({ children }: { children: React.ReactNode }) {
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
        if (hostUserObj && hostUserObj.userid > 0) {
          seedUserProfiles([
            {
              userid: hostUserObj.userid,
              nickname: hostUserObj.nickname || `成员#${hostUserObj.userid}`,
              email: hostUserObj.email,
              avatar: hostUserObj.userimg,
            },
          ])
        }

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

export function useDooTask(): HostContextValue {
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
      const supported = await tools.isSupported('dialog.confirm').catch(() => true)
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

export async function previewImageSafe(url: string): Promise<boolean> {
  const tools = await getHostedTools()
  if (!tools) return false
  try {
    const absUrl = url.startsWith('http')
      ? url
      : `${window.location.origin}${url}`
    await tools.previewImage([absUrl], 0)
    return true
  } catch {
    return false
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
      nickname: `成员#${id}`,
    }))
    try {
      const fetched = await tools.fetchUsers(ids)
      if (Array.isArray(fetched) && fetched.length > 0) {
        const map = new Map<number, UserLite>()
        for (const u of fetched) {
          const uid = Number(u.userid)
          map.set(uid, {
            userid: uid,
            nickname: u.nickname || `成员#${uid}`,
            email: u.email,
            avatar: normalizeAvatarUrl(u.userimg),
          })
        }
        users = ids.map((id) => map.get(id) ?? { userid: id, nickname: `成员#${id}` })
      }
    } catch {
      // keep id fallback
    }
    seedUserProfiles(users)
    return { status: 'picked', users }
  } catch (err) {
    const msg = String(err || '').toLowerCase()
    if (msg.includes('cancel')) return { status: 'cancelled' }
    return { status: 'standalone' }
  }
}

export type PickGroupResult =
  | { status: 'picked'; dialogId: number; name: string }
  | { status: 'cancelled' }
  | { status: 'standalone' }

export async function pickGroupSafe(options?: {
  selectedDialogId?: number
  title?: string
}): Promise<PickGroupResult> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'standalone' }
  try {
    const raw = await tools.selectUsers({
      includeGroups: true,
      onlyGroups: true,
      max: 1,
      title: options?.title,
    })
    const groups = Array.isArray(raw?.groups)
      ? raw.groups.map(Number).filter((n) => n > 0)
      : []
    const dialogId = groups[0] ?? 0
    if (dialogId > 0) {
      return { status: 'picked', dialogId, name: `群聊 #${dialogId}` }
    }
    return { status: 'cancelled' }
  } catch (err) {
    const msg = String(err || '').toLowerCase()
    if (msg.includes('cancel')) return { status: 'cancelled' }
    return { status: 'standalone' }
  }
}

// User profile cache for avatar & nickname hydration
const userProfileCache = new Map<number, UserLite>()
const userProfileFetched = new Set<number>()
const userProfileListeners = new Set<() => void>()
let pendingUserIds = new Set<number>()
let pendingFlushTimer: ReturnType<typeof setTimeout> | null = null

function notifyUserProfileListeners(): void {
  for (const listener of userProfileListeners) {
    listener()
  }
}

export function seedUserProfiles(users: Array<UserLite>): void {
  let changed = false
  for (const u of users) {
    const id = Number(u.userid)
    if (!id || id <= 0) continue
    const prev = userProfileCache.get(id)
    const next: UserLite = {
      userid: id,
      nickname: u.nickname || prev?.nickname || `成员#${id}`,
      email: u.email || prev?.email || '',
      avatar: normalizeAvatarUrl(u.avatar) || prev?.avatar || '',
    }
    if (
      !prev ||
      prev.nickname !== next.nickname ||
      prev.avatar !== next.avatar
    ) {
      userProfileCache.set(id, next)
      changed = true
    }
    if (next.avatar || !next.nickname.startsWith('成员#')) {
      userProfileFetched.add(id)
    }
  }
  if (changed) notifyUserProfileListeners()
}

export function getCachedUsers(): Array<UserLite> {
  return Array.from(userProfileCache.values())
}

async function flushPendingUsers(): Promise<void> {
  const ids = Array.from(pendingUserIds)
  pendingUserIds = new Set()
  if (ids.length === 0) return
  for (const id of ids) userProfileFetched.add(id)

  const tools = await getHostedTools()
  if (tools) {
    try {
      const list = await tools.fetchUsers(ids)
      if (Array.isArray(list) && list.length > 0) {
        seedUserProfiles(
          list.map((u) => ({
            userid: Number(u.userid),
            nickname: u.nickname || `成员#${u.userid}`,
            email: u.email,
            avatar: normalizeAvatarUrl(u.userimg),
          })),
        )
        return
      }
    } catch {
      // fallback to backend resolve
    }
  }

  try {
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    const resp = await fetch(
      `/apps/roster/api/users/resolve?ids=${ids.join(',')}`,
      { headers },
    )
    if (resp.ok) {
      const data = (await resp.json()) as { users?: Array<UserLite> }
      if (Array.isArray(data.users)) {
        seedUserProfiles(data.users)
      }
    }
  } catch {
    // ignore
  }
}

export function useUsers(ids: Array<number>): (userid: number) => UserLite {
  const [, setTick] = useState(0)

  useEffect(() => {
    const onUpdate = () => setTick((n) => n + 1)
    userProfileListeners.add(onUpdate)
    return () => {
      userProfileListeners.delete(onUpdate)
    }
  }, [])

  const key = ids
    .filter((id) => id > 0)
    .sort((a, b) => a - b)
    .join(',')

  useEffect(() => {
    if (!key) return
    let needFlush = false
    for (const raw of key.split(',')) {
      const id = Number(raw)
      if (id > 0 && !userProfileFetched.has(id)) {
        pendingUserIds.add(id)
        needFlush = true
      }
    }
    if (needFlush && !pendingFlushTimer) {
      pendingFlushTimer = setTimeout(() => {
        pendingFlushTimer = null
        void flushPendingUsers()
      }, 30)
    }
  }, [key])

  return (userid: number): UserLite => {
    return (
      userProfileCache.get(userid) ?? {
        userid,
        nickname: userid > 0 ? `成员#${userid}` : '',
        avatar: '',
      }
    )
  }
}

export function triggerDownloadUrl(url: string, filename?: string): void {
  const a = document.createElement('a')
  a.href = url
  if (filename) a.download = filename
  a.rel = 'noopener noreferrer'
  document.body.appendChild(a)
  a.click()
  a.remove()
}
