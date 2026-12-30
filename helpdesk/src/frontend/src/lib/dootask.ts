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

export async function getAppTokenSafe(): Promise<string | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    return await tools.getAppToken()
  } catch {
    return null
  }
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

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** 将纯文本按行转为安全 HTML 段落（每行包 <p>...</p>，空行使用 <p><br></p>） */
export function textToTaskHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => (line === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`))
    .join('')
}

function normalizeClientAvatar(raw?: string | null): string {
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

const userProfileCache = new Map<number, UserLite>()
const attemptedProfileIds = new Set<number>()
const pendingProfileIds = new Set<number>()
const profileListeners = new Set<() => void>()
let batchProfileTimer: number | null = null

function notifyProfileListeners(): void {
  for (const fn of profileListeners) fn()
}

export function seedUserProfiles(profiles: Array<UserLite>): void {
  let changed = false
  for (const p of profiles) {
    if (!p.userid || p.userid <= 0) continue
    const avatar = normalizeClientAvatar(p.avatar)
    const prev = userProfileCache.get(p.userid)
    const next: UserLite = {
      userid: p.userid,
      nickname: p.nickname || prev?.nickname || `用户#${p.userid}`,
      email: p.email || prev?.email,
      avatar: avatar || prev?.avatar || '',
    }
    if (
      !prev ||
      prev.avatar !== next.avatar ||
      prev.nickname !== next.nickname
    ) {
      userProfileCache.set(p.userid, next)
      changed = true
    }
  }
  if (changed) notifyProfileListeners()
}

export async function resolveUserProfilesBatch(
  userIds: Array<number>,
): Promise<Record<number, UserLite>> {
  const uniqueIds = Array.from(
    new Set(userIds.map((id) => Number(id)).filter((id) => id > 0)),
  )
  const missing = uniqueIds.filter((id) => {
    const cached = userProfileCache.get(id)
    return !cached?.avatar && !attemptedProfileIds.has(id)
  })

  if (missing.length > 0) {
    for (const id of missing) attemptedProfileIds.add(id)

    const tools = await getHostedTools()
    if (tools) {
      try {
        const profiles = await tools.fetchUsers(missing)
        seedUserProfiles(
          profiles.map((u) => ({
            userid: Number(u.userid),
            nickname: u.nickname || `用户#${u.userid}`,
            email: u.email,
            avatar: normalizeClientAvatar(u.userimg),
          })),
        )
      } catch {
        // fallback to backend /api/users/resolve -> /api/users/basic
      }
    }

    const stillMissing = missing.filter(
      (id) => !userProfileCache.get(id)?.avatar,
    )
    if (stillMissing.length > 0) {
      const token = await getAppTokenSafe()
      if (token) {
        try {
          const res = await fetch('/apps/helpdesk/api/users/resolve', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ userIds: stillMissing }),
          })
          if (res.ok) {
            const data = (await res.json()) as {
              users?: Record<string, UserLite>
            }
            if (data.users) {
              seedUserProfiles(Object.values(data.users))
            }
          }
        } catch {
          // ignore network errors
        }
      }
    }
  }

  const out: Record<number, UserLite> = {}
  for (const id of uniqueIds) {
    const p = userProfileCache.get(id)
    if (p) out[id] = p
  }
  return out
}

function queueUserProfileFetch(userid: number): void {
  if (!userid || userid <= 0) return
  if (userProfileCache.get(userid)?.avatar || attemptedProfileIds.has(userid)) {
    return
  }
  pendingProfileIds.add(userid)
  if (batchProfileTimer !== null) return
  batchProfileTimer = window.setTimeout(() => {
    batchProfileTimer = null
    const batch = Array.from(pendingProfileIds)
    pendingProfileIds.clear()
    if (batch.length > 0) {
      void resolveUserProfilesBatch(batch)
    }
  }, 30)
}

export function useResolvedUserAvatar(
  userid?: number | null,
  initialAvatar?: string,
): string {
  const cleanInitial = normalizeClientAvatar(initialAvatar)
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!userid || userid <= 0 || cleanInitial) return
    if (userProfileCache.get(userid)?.avatar) return

    const onUpdate = () => setTick((n) => n + 1)
    profileListeners.add(onUpdate)
    queueUserProfileFetch(userid)
    return () => {
      profileListeners.delete(onUpdate)
    }
  }, [userid, cleanInitial])

  if (cleanInitial) return cleanInitial
  if (!userid || userid <= 0) return ''
  return userProfileCache.get(userid)?.avatar ?? ''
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
        avatar: normalizeClientAvatar(u?.userimg),
      }
    })
    seedUserProfiles(picked)
    return picked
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

export async function openDooTaskTask(taskId: number): Promise<void> {
  if (!taskId || taskId <= 0) return
  const tools = await getHostedTools()
  if (tools) {
    try {
      await tools.openTask(taskId)
      return
    } catch {
      // fallback
    }
  }
  await showToast('info', `Task #${taskId}`)
}

export async function openDooTaskAddTask(params: {
  name: string
  content: string
}): Promise<'opened' | 'unsupported'> {
  const tools = await getHostedTools()
  if (!tools) return 'unsupported'
  try {
    await tools.addTask({
      name: params.name,
      content: textToTaskHtml(params.content),
    })
    return 'opened'
  } catch {
    return 'unsupported'
  }
}

export async function previewDooTaskImages(
  urls: Array<string>,
  index = 0,
): Promise<boolean> {
  const tools = await getHostedTools()
  if (!tools) return false
  try {
    const absUrls = urls.map((u) =>
      u.startsWith('http://') ||
      u.startsWith('https://') ||
      u.startsWith('data:')
        ? u
        : `${window.location.origin}${u}`,
    )
    await tools.previewImage(absUrls, index)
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

/** 仅桌面端（支持 hover 且精细指针）自动 focus，移动端只平滑滚动避免弹出软键盘 */
export function scrollToFieldError(el: HTMLElement | null): void {
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  if (
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches
  ) {
    window.setTimeout(() => {
      el.focus({ preventScroll: true })
    }, 220)
  }
}
