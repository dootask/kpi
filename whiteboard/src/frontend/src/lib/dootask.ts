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
import { getAppLocale, normalizeLocale, setAppLocale } from '@/lib/i18n'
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
              nickname: hostProfile.nickname || `#${hostProfile.userid}`,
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
      // fallback to sonner
    }
  }
  sonnerToast[kind](text)
}

export interface ConfirmOptions {
  title: string
  content: string
  okType?: 'primary' | 'danger' | 'warning'
}

type FallbackConfirmHandler = (options: ConfirmOptions) => Promise<boolean>
let fallbackConfirmHandler: FallbackConfirmHandler | null = null

export function registerFallbackConfirm(
  handler: FallbackConfirmHandler | null,
): void {
  fallbackConfirmHandler = handler
}

export async function confirmAction(options: ConfirmOptions): Promise<boolean> {
  const tools = await getHostedTools()
  if (tools) {
    try {
      const supported = await tools.isSupported('dialog').catch(() => true)
      if (supported) {
        return await tools.dialog.confirm({
          title: options.title,
          content: options.content,
          okType: options.okType ?? 'primary',
        })
      }
    } catch {
      // Fall through only when host dialog API is unavailable
    }
  }
  if (fallbackConfirmHandler) {
    return fallbackConfirmHandler(options)
  }
  return window.confirm(`${options.title}\n\n${options.content}`)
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
        u.nickname && !/^#\d+$/.test(u.nickname)
          ? u.nickname
          : prev?.nickname || u.nickname || `#${u.userid}`,
      email: u.email || prev?.email,
      avatar: u.avatar || prev?.avatar,
    })
  }
}

export async function fetchHostUsersByIds(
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
                nickname: p.nickname || `#${uid}`,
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
          userProfileCache.set(id, { userid: id, nickname: `#${id}` })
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
    void fetchHostUsersByIds(parsedIds).then((map) => {
      if (!cancelled) setProfiles(new Map(map))
    })
    return () => {
      cancelled = true
    }
  }, [key])

  return profiles
}

/**
 * Opens host native member selector.
 * Returns null if cancelled or host unavailable (never clears selection on cancel!).
 */
export async function pickHostUsers(options?: {
  selected?: Array<number>
  max?: number
  title?: string
}): Promise<Array<UserLite> | null> {
  const tools = await getHostedTools()
  if (!tools) {
    const zh = getAppLocale() === 'zh'
    await showToast(
      'info',
      zh ? '请在工作台内打开以选择组织成员' : 'Open inside the workspace to pick organization members',
    )
    return null
  }
  try {
    const res = await tools.selectUsers({
      selected: options?.selected,
      max: options?.max,
      title: options?.title,
    })
    const ids = (res.users ?? []).map((id) => Number(id)).filter((n) => n > 0)
    if (ids.length === 0) return []
    const map = await fetchHostUsersByIds(ids)
    return ids.map((id) => {
      const u = map.get(id)
      return {
        userid: id,
        nickname: u?.nickname || `#${id}`,
        email: u?.email,
        avatar: u?.avatar,
      }
    })
  } catch {
    // User cancellation throws 'cancelled' — return null without clearing or erroring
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
    // ignore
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

/**
 * Escapes plain text and wraps each line in <p>...</p> (empty lines as <p><br></p>)
 * per UI_GUIDELINES.md §5.4 for host addTask().
 */
export function textToSafeTaskHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      line.trim() === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`,
    )
    .join('')
}

export async function createWorkspaceTask(params: {
  name: string
  content: string
  owner?: Array<number>
}): Promise<boolean> {
  const zh = getAppLocale() === 'zh'
  const tools = await getHostedTools()
  if (!tools) {
    await showToast(
      'info',
      zh
        ? '请在工作台内打开白板以一键创建关联任务'
        : 'Open inside the workspace to create a linked task',
    )
    return false
  }
  try {
    await tools.addTask({
      name: params.name,
      content: textToSafeTaskHtml(params.content),
      owner: params.owner,
    })
    return true
  } catch (e) {
    const msg = (e as Error)?.message || ''
    if (msg.toLowerCase().includes('cancel')) {
      return false
    }
    await showToast(
      'error',
      msg || (zh ? '唤起创建任务失败' : 'Failed to open task creator'),
    )
    return false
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
