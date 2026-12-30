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
import type { GroupLite, UserLite } from '@/lib/types'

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
              nickname: hostUserObj.nickname || `用户#${hostUserObj.userid}`,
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

  return createElement(DooTaskContext.Provider, { value: state }, children)
}

export function useDooTask(): DooTaskContextValue {
  return useContext(DooTaskContext)
}

const APP_TOKEN_TTL_MS = 20_000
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
    } catch {
      // fallback
    }
  }
  return window.confirm(`${options.title}\n\n${options.content}`)
}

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
    const normalizedAvatar = normalizeAvatarUrl(u.avatar)
    const prev = userProfileCache.get(id)
    const next: UserLite = {
      userid: id,
      nickname: u.nickname || prev?.nickname || `用户#${id}`,
      email: u.email ?? prev?.email,
      avatar: normalizedAvatar || prev?.avatar || '',
    }
    if (
      !prev ||
      prev.nickname !== next.nickname ||
      prev.avatar !== next.avatar ||
      prev.email !== next.email
    ) {
      userProfileCache.set(id, next)
      changed = true
    }
    if (next.avatar) {
      userProfileFetched.add(id)
    }
  }
  if (changed) notifyUserProfileListeners()
}

export function getCachedUserProfile(userid: number): UserLite | undefined {
  return userProfileCache.get(userid)
}

export function subscribeUserProfiles(listener: () => void): () => void {
  userProfileListeners.add(listener)
  return () => {
    userProfileListeners.delete(listener)
  }
}

export async function fetchUserProfilesSafe(
  userIds: Array<number>,
): Promise<Record<number, UserLite>> {
  const uniqueIds = Array.from(
    new Set(userIds.map((n) => Number(n)).filter((n) => n > 0)),
  )
  const missing = uniqueIds.filter((id) => !userProfileFetched.has(id))
  if (missing.length > 0) {
    const tools = await getHostedTools()
    if (tools) {
      try {
        const profiles = await tools.fetchUsers(missing)
        const resolved: Array<UserLite> = []
        for (const p of profiles ?? []) {
          const id = Number(p.userid)
          if (id > 0) {
            resolved.push({
              userid: id,
              nickname: p.nickname || `用户#${id}`,
              email: p.email,
              avatar: normalizeAvatarUrl(p.userimg),
            })
          }
        }
        for (const id of missing) {
          userProfileFetched.add(id)
        }
        if (resolved.length > 0) {
          seedUserProfiles(resolved)
        }
      } catch {
        // graceful fallback
      }
    }
  }
  const out: Record<number, UserLite> = {}
  for (const id of uniqueIds) {
    const cached = userProfileCache.get(id)
    if (cached) out[id] = cached
  }
  return out
}

export function requestUserProfileAvatar(userid: number): void {
  const id = Number(userid)
  if (!id || id <= 0 || userProfileFetched.has(id)) return
  pendingUserIds.add(id)
  if (pendingFlushTimer !== null) return
  pendingFlushTimer = setTimeout(() => {
    pendingFlushTimer = null
    const batch = Array.from(pendingUserIds)
    pendingUserIds = new Set<number>()
    if (batch.length > 0) {
      void fetchUserProfilesSafe(batch)
    }
  }, 30)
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
    const picked = ids.map((id) => {
      const u = map.get(id)
      return {
        userid: id,
        nickname: u?.nickname || `用户#${id}`,
        email: u?.email,
        avatar: normalizeAvatarUrl(u?.userimg),
      }
    })
    seedUserProfiles(picked)
    return picked
  } catch {
    return null
  }
}

/**
 * 原生选群：严格同时传入 `includeGroups: true, onlyGroups: true`
 */
export async function pickDooTaskGroup(
  selectedDialogId?: number,
): Promise<GroupLite | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const res = await tools.selectUsers({
      selected:
        selectedDialogId && selectedDialogId > 0
          ? [`d:${selectedDialogId}` as unknown as number]
          : undefined,
      max: 1,
      includeGroups: true,
      onlyGroups: true,
    })
    const rawGroups = (res.groups ?? []) as Array<
      number | string | { id?: number; dialog_id?: number; name?: string }
    >
    const first = rawGroups[0]
    if (!first) return null
    if (typeof first === 'object') {
      const did = Number(first.dialog_id ?? first.id ?? 0)
      if (did <= 0) return null
      return { dialogId: did, name: first.name || `采购群 #${did}` }
    }
    const parsed = Number(String(first).replace(/^d:/, ''))
    if (!Number.isFinite(parsed) || parsed <= 0) return null
    return { dialogId: parsed, name: `采购群 #${parsed}` }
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
    // ignore outside host
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** 纯文本转安全 HTML `<p>` 段落，供 DooTask `addTask` 使用 */
export function plainTextToTaskHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').trim()
  if (!normalized) return ''
  return normalized
    .split('\n')
    .map((line) => (line.trim() ? `<p>${escapeHtml(line)}</p>` : '<p><br></p>'))
    .join('')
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
