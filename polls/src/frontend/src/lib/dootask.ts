import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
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

export function HostProvider({
  skipHost,
  children,
}: {
  skipHost?: boolean
  children: React.ReactNode
}) {
  const [state, setState] = useState<HostContextValue>(() => ({
    status: skipHost ? 'standalone' : 'loading',
    hosted: false,
    hostUser: null,
    theme: 'light',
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

        const hostProfile = user
          ? {
              userid: Number(user.userid),
              nickname: user.nickname,
              email: user.email,
              userimg: user.userimg,
            }
          : null
        if (hostProfile && hostProfile.userid > 0) {
          seedUserProfileCache([
            {
              userid: hostProfile.userid,
              nickname: hostProfile.nickname || `用户#${hostProfile.userid}`,
              email: hostProfile.email,
              avatar: hostProfile.userimg,
            },
          ])
        }

        setState({
          status: 'ready',
          hosted: true,
          hostUser: hostProfile,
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

  return createElement(HostContext.Provider, { value: state }, children)
}

export function useHost(): HostContextValue {
  return useContext(HostContext)
}

// Single-flight app token cache
let cachedAppToken: { value: string | null; expiresAt: number } | null = null
let appTokenInflight: Promise<string | null> | null = null

export function invalidateAppTokenCache(): void {
  cachedAppToken = null
}

export async function getAppTokenSafe(): Promise<string | null> {
  if (cachedAppToken && Date.now() < cachedAppToken.expiresAt) {
    return cachedAppToken.value
  }
  if (appTokenInflight) return appTokenInflight
  appTokenInflight = (async () => {
    const tools = await getHostedTools()
    if (!tools) {
      cachedAppToken = { value: null, expiresAt: Date.now() + 5_000 }
      return null
    }
    try {
      const token = await tools.getAppToken()
      cachedAppToken = { value: token, expiresAt: Date.now() + 30_000 }
      return token
    } catch {
      return null
    } finally {
      appTokenInflight = null
    }
  })()
  return appTokenInflight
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
    } catch (e) {
      // User cancellation must never trigger a second fallback dialog
      const msg = String((e as Error)?.message ?? e ?? '').toLowerCase()
      if (msg.includes('cancel')) return false
    }
  }
  return window.confirm(`${options.title}\n\n${options.content}`)
}

/**
 * Use host group picker (`selectUsers({ includeGroups: true, onlyGroups: true })`).
 * Returns `null` when user cancelled or host picker is unavailable (never treats cancel as error).
 */
export async function pickHostGroups(options?: {
  selected?: Array<number>
  max?: number
  title?: string
}): Promise<Array<number> | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const res = await tools.selectUsers({
      includeGroups: true,
      onlyGroups: true,
      selected: options?.selected,
      max: options?.max ?? 10,
      title: options?.title,
    })
    const groups = (res.groups ?? [])
      .map((id) => Number(id))
      .filter((n) => Number.isFinite(n) && n > 0)
    return Array.from(new Set(groups))
  } catch {
    // Cancel throws `cancelled` -> return null gracefully
    return null
  }
}

/**
 * Use host user picker (`selectUsers`) and hydrate avatars/names via `fetchUsers`.
 * Returns `null` when user cancelled or host picker is unavailable.
 */
export async function pickHostUsers(options?: {
  selected?: Array<number>
  max?: number
  title?: string
}): Promise<Array<UserLite> | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const res = await tools.selectUsers({
      selected: options?.selected,
      max: options?.max ?? 100,
      title: options?.title,
    })
    const ids = Array.from(
      new Set(
        (res.users ?? [])
          .map((id) => Number(id))
          .filter((n) => Number.isFinite(n) && n > 0),
      ),
    )
    if (ids.length === 0) return []
    const map = await fetchUsersByIds(ids)
    return ids.map((id) => {
      const u = map.get(id)
      return {
        userid: id,
        nickname: u?.nickname || `用户#${id}`,
        email: u?.email,
        avatar: u?.avatar,
      }
    })
  } catch {
    return null
  }
}

export async function downloadFileSafe(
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

// ---- User profile cache + batched fetchUsers hydration ----

const userProfileCache = new Map<number, UserLite>()
const userFetchInflight = new Map<number, Promise<UserLite | undefined>>()

export function seedUserProfileCache(users: Array<UserLite>): void {
  for (const u of users) {
    if (!u || !u.userid || u.userid <= 0) continue
    const prev = userProfileCache.get(u.userid)
    userProfileCache.set(u.userid, {
      userid: u.userid,
      nickname:
        u.nickname && !/^用户#\d+$/.test(u.nickname)
          ? u.nickname
          : prev?.nickname || u.nickname || `用户#${u.userid}`,
      email: u.email || prev?.email,
      avatar: u.avatar || prev?.avatar,
    })
  }
}

export async function fetchUsersByIds(
  ids: Array<number>,
): Promise<Map<number, UserLite>> {
  const uniqueIds = Array.from(
    new Set(
      ids.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0),
    ),
  )
  const result = new Map<number, UserLite>()
  if (uniqueIds.length === 0) return result

  const missing: Array<number> = []
  const pending: Array<Promise<UserLite | undefined>> = []

  for (const id of uniqueIds) {
    const cached = userProfileCache.get(id)
    if (cached && cached.avatar) {
      result.set(id, cached)
      continue
    }
    const inflight = userFetchInflight.get(id)
    if (inflight) {
      pending.push(inflight)
      continue
    }
    missing.push(id)
  }

  if (missing.length > 0) {
    const batchPromise = (async () => {
      const tools = await getHostedTools()
      const fetched = new Map<number, UserLite>()
      if (tools) {
        try {
          const profiles = await tools.fetchUsers(missing)
          for (const p of profiles) {
            const uid = Number(p.userid)
            if (uid > 0) {
              fetched.set(uid, {
                userid: uid,
                nickname: p.nickname || `用户#${uid}`,
                email: p.email,
                avatar: p.userimg || undefined,
              })
            }
          }
        } catch {
          // ignore
        }
      }
      for (const id of missing) {
        const item = fetched.get(id)
        if (item) {
          seedUserProfileCache([item])
        } else if (!userProfileCache.has(id)) {
          userProfileCache.set(id, { userid: id, nickname: `用户#${id}` })
        }
      }
      return fetched
    })()

    for (const id of missing) {
      const p = batchPromise
        .then((m) => m.get(id) ?? userProfileCache.get(id))
        .finally(() => {
          userFetchInflight.delete(id)
        })
      userFetchInflight.set(id, p)
      pending.push(p)
    }
  }

  if (pending.length > 0) {
    await Promise.all(pending)
  }

  for (const id of uniqueIds) {
    const cached = userProfileCache.get(id)
    if (cached) result.set(id, cached)
  }
  return result
}

export function useHydratedUsers(ids: Array<number>): Map<number, UserLite> {
  const key = useMemo(() => {
    return Array.from(
      new Set(
        ids.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0),
      ),
    )
      .sort((a, b) => a - b)
      .join(',')
  }, [ids])

  const [profiles, setProfiles] = useState<Map<number, UserLite>>(() => {
    const init = new Map<number, UserLite>()
    if (!key) return init
    for (const part of key.split(',')) {
      const id = Number(part)
      const cached = userProfileCache.get(id)
      if (cached) init.set(id, cached)
    }
    return init
  })

  useEffect(() => {
    if (!key) return
    let cancelled = false
    const parsedIds = key.split(',').map((s) => Number(s))
    void fetchUsersByIds(parsedIds).then((map) => {
      if (!cancelled) setProfiles(new Map(map))
    })
    return () => {
      cancelled = true
    }
  }, [key])

  return profiles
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
