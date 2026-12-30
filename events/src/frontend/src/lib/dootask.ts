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
import type { GroupLite, UserLite } from '@/lib/types'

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

// User profile cache resolved via host fetchUsers
const userProfileCache = new Map<number, UserLite>()
const userListeners = new Set<() => void>()

function emitUserUpdate() {
  for (const fn of userListeners) fn()
}

export function seedUserProfiles(list: Array<UserLite>): void {
  let changed = false
  for (const u of list) {
    if (!u.userid || u.userid <= 0) continue
    const prev = userProfileCache.get(u.userid)
    const next: UserLite = {
      userid: u.userid,
      nickname: u.nickname || prev?.nickname || `#${u.userid}`,
      email: u.email || prev?.email,
      avatar: normalizeAvatarUrl(u.avatar) || prev?.avatar || '',
    }
    if (
      !prev ||
      prev.nickname !== next.nickname ||
      prev.avatar !== next.avatar ||
      prev.email !== next.email
    ) {
      userProfileCache.set(u.userid, next)
      changed = true
    }
  }
  if (changed) emitUserUpdate()
}

export function getCachedUsers(): Array<UserLite> {
  return Array.from(userProfileCache.values())
}

const fetchedIds = new Set<number>()

export async function resolveHostUsers(ids: Array<number>): Promise<void> {
  const missing = ids.filter((id) => id > 0 && !fetchedIds.has(id))
  if (missing.length === 0) return
  for (const id of missing) fetchedIds.add(id)
  const tools = await getHostedTools()
  if (!tools) return
  try {
    const res = await tools.fetchUsers(missing)
    if (Array.isArray(res) && res.length > 0) {
      seedUserProfiles(
        res.map((u) => ({
          userid: Number(u.userid),
          nickname: u.nickname || `#${u.userid}`,
          email: u.email,
          avatar: normalizeAvatarUrl(u.userimg),
        })),
      )
    }
  } catch {
    for (const id of missing) fetchedIds.delete(id)
  }
}

export function useResolvedUsers(ids: Array<number>): (userid: number) => UserLite {
  const [, setTick] = useState(0)
  const key = ids
    .filter((id) => id > 0)
    .sort((a, b) => a - b)
    .join(',')

  useEffect(() => {
    const onUpdate = () => setTick((t) => t + 1)
    userListeners.add(onUpdate)
    if (key) {
      const parsed = key.split(',').map((s) => Number(s))
      void resolveHostUsers(parsed)
    }
    return () => {
      userListeners.delete(onUpdate)
    }
  }, [key])

  return (userid: number) =>
    userProfileCache.get(userid) ?? {
      userid,
      nickname: userid > 0 ? `#${userid}` : '—',
      avatar: '',
    }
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
      max: options.max ?? 1,
    })
    const arr = Array.isArray(picked) ? picked : []
    if (arr.length === 0) return { status: 'cancelled' }
    const users: Array<UserLite> = arr.map((item) => {
      const uid =
        typeof item === 'number'
          ? item
          : Number((item as { userid?: number }).userid ?? 0)
      const nick =
        typeof item === 'object' && item && 'nickname' in item
          ? String((item as { nickname?: string }).nickname || '')
          : ''
      const img =
        typeof item === 'object' && item && 'userimg' in item
          ? normalizeAvatarUrl(String((item as { userimg?: string }).userimg || ''))
          : ''
      const cached = userProfileCache.get(uid)
      return {
        userid: uid,
        nickname: nick || cached?.nickname || `#${uid}`,
        avatar: img || cached?.avatar || '',
      }
    })
    seedUserProfiles(users)
    void resolveHostUsers(users.map((u) => u.userid))
    return { status: 'picked', users }
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : ''
    if (code === 'cancelled' || code === 'cancel') {
      return { status: 'cancelled' }
    }
    return { status: 'cancelled' }
  }
}

export async function pickHostGroup(options?: {
  selected?: Array<number>
  title?: string
}): Promise<
  | { status: 'picked'; group: GroupLite }
  | { status: 'cancelled' }
  | { status: 'standalone' }
> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'standalone' }
  try {
    const res = await tools.selectUsers({
      includeGroups: true,
      onlyGroups: true,
      max: 1,
      selected: options?.selected?.filter((id) => id > 0),
      title: options?.title,
    })
    const rawGroups = (
      res && typeof res === 'object' && 'groups' in res
        ? (res as { groups?: Array<unknown> }).groups
        : Array.isArray(res)
          ? res
          : []
    ) as Array<number | { id?: number; dialog_id?: number; name?: string }>
    if (!Array.isArray(rawGroups) || rawGroups.length === 0) {
      return { status: 'cancelled' }
    }
    const first = rawGroups[0]
    if (typeof first === 'number' && first > 0) {
      return {
        status: 'picked',
        group: { dialogId: first, name: `群组 #${first}` },
      }
    }
    if (first && typeof first === 'object') {
      const id = Number(first.dialog_id ?? first.id ?? 0)
      if (id > 0) {
        return {
          status: 'picked',
          group: {
            dialogId: id,
            name: first.name?.trim() || `群组 #${id}`,
          },
        }
      }
    }
    return { status: 'cancelled' }
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : ''
    if (code === 'unsupported') return { status: 'standalone' }
    return { status: 'cancelled' }
  }
}

export async function openHostUserCard(userid: number): Promise<void> {
  if (!userid || userid <= 0) return
  const tools = await getHostedTools()
  if (!tools) return
  try {
    await tools.openUserCard(userid)
  } catch {
    // ignore outside host
  }
}

export function HostProvider({
  children,
  skipHostConnect = false,
}: {
  children: ReactNode
  skipHostConnect?: boolean
}) {
  const [state, setState] = useState<HostContextValue>(() => ({
    status: skipHostConnect ? 'standalone' : 'loading',
    hosted: false,
    hostUser: null,
    theme: readInitialTheme(),
  }))

  useEffect(() => {
    const initialTheme = readInitialTheme()
    applyDocumentTheme(initialTheme)

    if (skipHostConnect) {
      const offEsc = connectStandaloneEscape()
      return () => offEsc()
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
              nickname: hostUserObj.nickname || `#${hostUserObj.userid}`,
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
  }, [skipHostConnect])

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
      // fallback below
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
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}
