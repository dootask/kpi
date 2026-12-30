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
import { getAppLocale, normalizeLocale, setAppLocale } from '@/lib/i18n'
import type { ImageRef, MemberRef } from '@/lib/types'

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
        // Warm app token in parallel with host metadata so API requests do not wait on layout/user RPCs
        void getAppTokenSafe()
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

const APP_TOKEN_TTL_MS = 30_000
let cachedAppToken: { value: string; expiresAt: number } | null = null
let inFlightAppToken: Promise<string | null> | null = null

export function invalidateAppTokenCache(): void {
  cachedAppToken = null
}

export async function getAppTokenSafe(
  forceRefresh = false,
): Promise<string | null> {
  if (
    !forceRefresh &&
    cachedAppToken &&
    Date.now() < cachedAppToken.expiresAt
  ) {
    return cachedAppToken.value
  }
  if (!forceRefresh && inFlightAppToken) {
    return inFlightAppToken
  }
  const promise: Promise<string | null> = (async () => {
    const tools = await getHostedTools()
    if (!tools) return null
    try {
      const token = await tools.getAppToken()
      if (token) {
        cachedAppToken = {
          value: token,
          expiresAt: Date.now() + APP_TOKEN_TTL_MS,
        }
      }
      return token
    } catch {
      return null
    }
  })()
  inFlightAppToken = promise
  void promise.finally(() => {
    if (inFlightAppToken === promise) {
      inFlightAppToken = null
    }
  })
  return promise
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
  | { status: 'picked'; users: Array<MemberRef> }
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
        userProfileCache.set(uid, {
          userid: uid,
          nickname: u.nickname || `用户#${uid}`,
          userimg: u.userimg || undefined,
        })
      }
    }
    return {
      status: 'picked',
      users: ids.map((id) => {
        const u = map.get(id)
        return {
          userid: id,
          nickname: u?.nickname || `用户#${id}`,
          userimg: u?.userimg,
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

export async function pickDooTaskGroup(options?: {
  selected?: Array<number>
  title?: string
  placeholder?: string
}): Promise<number | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const res = await tools.selectUsers({
      includeGroups: true,
      onlyGroups: true,
      max: 1,
      selected: options?.selected,
      title: options?.title,
      placeholder: options?.placeholder,
    })
    const ids = (res.groups ?? []).map((id) => Number(id)).filter((n) => n > 0)
    return ids[0] ?? 0
  } catch {
    return null
  }
}

// Batched user profile cache for hydrating MemberChip avatars via host fetchUsers
const userProfileCache = new Map<number, MemberRef | null>()
let pendingUserIds = new Set<number>()
let pendingResolvers: Array<{
  id: number
  resolve: (val: MemberRef | null) => void
}> = []
let flushScheduled = false

async function flushPendingUserProfiles(): Promise<void> {
  flushScheduled = false
  const ids = Array.from(pendingUserIds)
  const resolvers = pendingResolvers
  pendingUserIds = new Set()
  pendingResolvers = []
  if (ids.length === 0) return

  const tools = await getHostedTools()
  if (!tools) {
    for (const r of resolvers) r.resolve(null)
    return
  }

  try {
    const profiles = await tools.fetchUsers(ids).catch(() => [])
    const map = new Map<number, MemberRef>()
    for (const u of profiles) {
      const uid = Number(u.userid)
      if (uid > 0) {
        const ref: MemberRef = {
          userid: uid,
          nickname: u.nickname || `用户#${uid}`,
          userimg: u.userimg || undefined,
        }
        map.set(uid, ref)
        userProfileCache.set(uid, ref)
      }
    }
    for (const id of ids) {
      if (!userProfileCache.has(id)) {
        userProfileCache.set(id, null)
      }
    }
    for (const r of resolvers) {
      r.resolve(map.get(r.id) ?? userProfileCache.get(r.id) ?? null)
    }
  } catch {
    for (const r of resolvers) r.resolve(null)
  }
}

export function fetchDooTaskUserProfile(
  userid: number,
): Promise<MemberRef | null> {
  if (!userid || userid <= 0) return Promise.resolve(null)
  if (userProfileCache.has(userid)) {
    return Promise.resolve(userProfileCache.get(userid) ?? null)
  }
  return new Promise((resolve) => {
    pendingUserIds.add(userid)
    pendingResolvers.push({ id: userid, resolve })
    if (!flushScheduled) {
      flushScheduled = true
      window.setTimeout(() => {
        void flushPendingUserProfiles()
      }, 16)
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
  projectId?: number | null
}): Promise<'opened' | 'unsupported'> {
  const tools = await getHostedTools()
  if (!tools) return 'unsupported'
  try {
    await tools.addTask({
      name: params.name,
      content: plainTextToTaskHtml(params.content),
      ...(params.projectId && params.projectId > 0
        ? { projectId: params.projectId }
        : {}),
    })
    return 'opened'
  } catch {
    return 'unsupported'
  }
}

export async function openDooTaskTask(taskId: number): Promise<void> {
  if (!taskId || taskId <= 0) return
  const tools = await getHostedTools()
  if (!tools) return
  try {
    await tools.openTask(taskId)
  } catch {
    // ignore outside host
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

export async function openDooTaskAI(
  prompt: string,
  send = false,
): Promise<'opened' | 'unsupported'> {
  const tools = await getHostedTools()
  if (!tools) {
    const msg =
      getAppLocale() === 'en'
        ? 'Open inside your workspace to launch AI Assistant'
        : '请在工作台内打开以使用 AI 助手'
    await showToast('info', msg)
    return 'unsupported'
  }
  try {
    await tools.openAI({ prompt, send })
    return 'opened'
  } catch {
    const msg =
      getAppLocale() === 'en'
        ? 'AI Assistant is unavailable in this host version'
        : '当前客户端版本暂不支持唤起 AI 助手'
    await showToast('info', msg)
    return 'unsupported'
  }
}

export async function pickDooTaskImage(options?: {
  width?: number
  height?: number
  crop?: boolean
}): Promise<ImageRef | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const res = await tools.selectImage(options ?? {})
    if (!res?.url) return null
    return {
      url: res.url,
      path: res.path,
    }
  } catch {
    return null
  }
}

export async function previewDooTaskImages(
  urls: string[],
  index = 0,
): Promise<void> {
  if (urls.length === 0) return
  const safeIndex = Math.max(0, Math.min(urls.length - 1, index))
  const tools = await getHostedTools()
  if (tools) {
    try {
      await tools.previewImage(urls, safeIndex)
      return
    } catch {
      // fallback to opening image in new tab
    }
  }
  window.open(urls[safeIndex], '_blank', 'noopener,noreferrer')
}
