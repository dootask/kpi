import { createContext, createElement, useContext, useEffect, useState } from 'react'
import { toast as sonnerToast } from 'sonner'
import type * as DooTaskTools from '@dootask/tools'
import {
  connectBackLayers,
  connectStandaloneEscape,
} from '@/lib/back-intercept'
import { connectHostLayout } from '@/lib/host-layout'
import { normalizeLocale, setAppLocale } from '@/lib/i18n'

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

let cachedAppToken: string | null = null
let cachedAppTokenAt = 0
let inFlightAppToken: Promise<string | null> | null = null
const APP_TOKEN_CACHE_TTL_MS = 30_000

export function invalidateAppTokenCache(): void {
  cachedAppToken = null
  cachedAppTokenAt = 0
}

export async function getAppTokenSafe(): Promise<string | null> {
  if (cachedAppToken && Date.now() - cachedAppTokenAt < APP_TOKEN_CACHE_TTL_MS) {
    return cachedAppToken
  }
  if (inFlightAppToken) return inFlightAppToken
  inFlightAppToken = (async () => {
    const tools = await getHostedTools()
    if (!tools) return null
    try {
      const tok = await tools.getAppToken()
      if (tok) {
        cachedAppToken = tok
        cachedAppTokenAt = Date.now()
      }
      return tok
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
  if (tools) {
    try {
      const fn = (tools as unknown as { openUserCard?: (id: number) => Promise<void> })
        .openUserCard
      if (typeof fn === 'function') {
        await fn(userid)
        return
      }
    } catch {
      // ignore
    }
  }
}

export interface ResolvedUserProfile {
  userid: number
  nickname: string
  userimg: string
}

const userProfileCache = new Map<number, ResolvedUserProfile>()
let pendingUserIds = new Set<number>()
let pendingBatchResolvers: Array<() => void> = []
let batchScheduled = false

export function getCachedUserProfile(
  userid: number,
): ResolvedUserProfile | undefined {
  return userProfileCache.get(userid)
}

export function cacheUserProfile(profile: ResolvedUserProfile): void {
  if (profile.userid <= 0) return
  const prev = userProfileCache.get(profile.userid)
  userProfileCache.set(profile.userid, {
    userid: profile.userid,
    nickname: profile.nickname || prev?.nickname || '',
    userimg: profile.userimg || prev?.userimg || '',
  })
}

async function flushUserBatch(): Promise<void> {
  const ids = Array.from(pendingUserIds)
  const resolvers = pendingBatchResolvers
  pendingUserIds = new Set<number>()
  pendingBatchResolvers = []
  batchScheduled = false

  if (ids.length > 0) {
    const tools = await getHostedTools()
    if (tools) {
      try {
        const list = await tools.fetchUsers(ids)
        for (const u of list) {
          const uid = Number(u.userid)
          if (uid > 0) {
            cacheUserProfile({
              userid: uid,
              nickname: (u.nickname || '').trim(),
              userimg: (u.userimg || '').trim(),
            })
          }
        }
      } catch {
        // ignore host lookup errors
      }
    }
  }

  for (const resolve of resolvers) {
    resolve()
  }
}

export async function fetchDooTaskUsersBasic(
  userids: Array<number>,
): Promise<Map<number, ResolvedUserProfile>> {
  const cleanIds = Array.from(
    new Set(userids.map((id) => Number(id)).filter((id) => id > 0)),
  )
  const missing = cleanIds.filter((id) => !userProfileCache.has(id))

  if (missing.length > 0) {
    await new Promise<void>((resolve) => {
      for (const id of missing) pendingUserIds.add(id)
      pendingBatchResolvers.push(resolve)
      if (!batchScheduled) {
        batchScheduled = true
        queueMicrotask(() => {
          void flushUserBatch()
        })
      }
    })
  }

  const out = new Map<number, ResolvedUserProfile>()
  for (const id of cleanIds) {
    const found = userProfileCache.get(id)
    if (found) out.set(id, found)
  }
  return out
}

export async function pickDooTaskSingleUser(
  selectedUserId?: number | null,
): Promise<ResolvedUserProfile | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const res = await tools.selectUsers({
      selected: selectedUserId && selectedUserId > 0 ? [selectedUserId] : [],
      max: 1,
    })
    const ids = (res.users ?? []).map((id) => Number(id)).filter((n) => n > 0)
    if (ids.length === 0) return null
    const uid = ids[0]
    const profiles = await tools.fetchUsers([uid]).catch(() => [])
    const profile = profiles.find((u) => Number(u.userid) === uid)
    const resolved: ResolvedUserProfile = {
      userid: uid,
      nickname: (profile?.nickname || '').trim() || `用户#${uid}`,
      userimg: (profile?.userimg || '').trim(),
    }
    cacheUserProfile(resolved)
    return resolved
  } catch {
    return null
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
