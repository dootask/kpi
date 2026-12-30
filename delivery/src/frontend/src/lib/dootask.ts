import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'
import { toast as sonnerToast } from 'sonner'
import type * as HostTools from '@dootask/tools'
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

export function HostProvider({ children }: { children: React.ReactNode }) {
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
              nickname:
                hostUserObj.nickname ||
                (getAppLocale() === 'en'
                  ? `Member #${hostUserObj.userid}`
                  : `成员#${hostUserObj.userid}`),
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
      const msg = String((err as Error)?.message ?? err ?? '').toLowerCase()
      if (msg.includes('cancel')) return false
    }
  }
  return window.confirm(`${options.title}\n\n${options.content}`)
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

const userProfileCache = new Map<number, UserLite>()
const userProfileFetched = new Set<number>()
const userProfileListeners = new Set<() => void>()

function notifyUserProfileListeners(): void {
  for (const listener of userProfileListeners) listener()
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
      nickname:
        u.nickname ||
        prev?.nickname ||
        (getAppLocale() === 'en' ? `Member #${id}` : `成员#${id}`),
      email: u.email ?? prev?.email,
      avatar: normalizedAvatar || prev?.avatar || '',
    }
    if (
      !prev ||
      prev.nickname !== next.nickname ||
      prev.avatar !== next.avatar
    ) {
      userProfileCache.set(id, next)
      changed = true
    }
    if (next.avatar) userProfileFetched.add(id)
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

export async function pickHostUsers(options?: {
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
        nickname:
          u?.nickname ||
          (getAppLocale() === 'en' ? `Member #${id}` : `成员#${id}`),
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

export async function previewImagesSafe(urls: Array<string>, index = 0): Promise<void> {
  if (urls.length === 0) return
  const tools = await getHostedTools()
  if (tools) {
    try {
      await tools.previewImage(urls, index)
      return
    } catch {
      // fallback
    }
  }
  window.open(urls[index], '_blank', 'noopener,noreferrer')
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function linesToHtmlParagraphs(lines: Array<string>): string {
  return lines
    .map((line) => (line.trim() === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`))
    .join('')
}

/**
 * Create a collaborative task in host workspace for delivery reassignment or rejection follow-up.
 * Strictly escapes HTML and never fabricates success if cancelled or standalone.
 */
export async function createDeliveryTaskViaHost(params: {
  kind: 'reassignment' | 'rejection' | 'shortage'
  refNo: string
  orderNo: string
  summary: string
  reason: string
  ownerIds?: Array<number>
}): Promise<{ taskId: number; taskTitle: string } | null> {
  const isEn = getAppLocale() === 'en'
  const tools = await getHostedTools()
  if (!tools) {
    await showToast(
      'warning',
      isEn
        ? 'Standalone preview mode: open inside the workspace host to create tasks'
        : '当前处于独立预览模式，请在工作台宿主内创建协同任务',
    )
    return null
  }
  const kindLabel = isEn
    ? params.kind === 'reassignment'
      ? 'Delivery Reassignment'
      : params.kind === 'rejection'
        ? 'Customer Rejection Return'
        : 'Shortage / Damage Review'
    : params.kind === 'reassignment'
      ? '配送改派跟进'
      : params.kind === 'rejection'
        ? '客户拒收返仓处理'
        : '少货/破损差异核查'
  const title = isEn
    ? `${kindLabel} ${params.refNo} (Order ${params.orderNo || '—'})`
    : `${kindLabel} ${params.refNo}（订单 ${params.orderNo || '—'}）`
  const contentHtml = linesToHtmlParagraphs(
    isEn
      ? [
          `Reference: ${params.refNo}`,
          `Order: ${params.orderNo || '—'}`,
          `Summary: ${params.summary}`,
          '',
          `Reason: ${params.reason}`,
          '',
          'Open Proof of Delivery workspace to review and clear this item.',
        ]
      : [
          `业务单号：${params.refNo}`,
          `关联订单：${params.orderNo || '—'}`,
          `事项摘要：${params.summary}`,
          '',
          `原因说明：${params.reason}`,
          '',
          '请进入配送签收工作台核对明细并完成核清处理。',
        ],
  )
  try {
    const res = (await tools.addTask({
      name: title,
      content: contentHtml,
      owner: params.ownerIds && params.ownerIds.length > 0 ? params.ownerIds : undefined,
    })) as unknown as { id?: number; task_id?: number } | null | undefined
    const createdId = Number(res?.id ?? res?.task_id ?? 0)
    if (createdId > 0) {
      return { taskId: createdId, taskTitle: title }
    }
    return null
  } catch {
    return null
  }
}
