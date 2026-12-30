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
import { connectHostLayout } from '#/lib/host-layout'
import { normalizeLocale, setAppLocale } from '#/lib/i18n'
import type { GroupLite, UserLite } from '#/lib/types'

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
    if (root.getAttribute('data-embed') !== '1') {
      root.style.removeProperty('background')
    }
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
  children,
  skipHost = false,
}: {
  children: React.ReactNode
  skipHost?: boolean
}) {
  const [state, setState] = useState<DooTaskContextValue>(() => ({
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

let inFlightTokenPromise: Promise<string | null> | null = null

export function getAppTokenSafe(): Promise<string | null> {
  if (inFlightTokenPromise) return inFlightTokenPromise
  inFlightTokenPromise = (async () => {
    const tools = await getHostedTools()
    if (!tools) return null
    try {
      return await tools.getAppToken()
    } catch {
      return null
    }
  })().finally(() => {
    inFlightTokenPromise = null
  })
  return inFlightTokenPromise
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

export function normalizeHostAvatar(raw?: string | null): string {
  if (!raw) return ''
  let s = raw.trim()
  if (!s) return ''
  if (s.startsWith('{{RemoteURL}}/')) {
    s = s.slice('{{RemoteURL}}'.length)
  } else if (s.startsWith('{{RemoteURL}}')) {
    s = `/${s.slice('{{RemoteURL}}'.length)}`
  }
  return s
}

export async function fetchDooTaskUsersSafe(
  ids: Array<number>,
): Promise<Array<UserLite> | null> {
  const validIds = Array.from(
    new Set(
      ids.map((id) => Number(id)).filter((n) => Number.isFinite(n) && n > 0),
    ),
  )
  if (validIds.length === 0) return []
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const profiles = await tools.fetchUsers(validIds).catch(() => [])
    const result: Array<UserLite> = []
    for (const u of profiles) {
      const uid = Number(u.userid)
      if (!Number.isFinite(uid) || uid <= 0) continue
      result.push({
        userid: uid,
        nickname: u.nickname?.trim() || `用户#${uid}`,
        email: u.email,
        avatar: normalizeHostAvatar(u.userimg) || undefined,
      })
    }
    return result
  } catch {
    return []
  }
}

// Batched user profile cache for hydrating UserChip avatars via host fetchUsers
const userProfileCache = new Map<number, UserLite | null>()
let pendingUserIds = new Set<number>()
let pendingResolvers: Array<{
  id: number
  resolve: (val: UserLite | null) => void
}> = []
let flushScheduled = false

async function flushPendingUserProfiles(): Promise<void> {
  flushScheduled = false
  const ids = Array.from(pendingUserIds)
  const resolvers = pendingResolvers
  pendingUserIds = new Set()
  pendingResolvers = []
  if (ids.length === 0) return

  const profiles = await fetchDooTaskUsersSafe(ids)
  if (profiles === null) {
    for (const r of resolvers) r.resolve(null)
    return
  }

  const byId = new Map(profiles.map((u) => [u.userid, u]))
  for (const id of ids) {
    userProfileCache.set(id, byId.get(id) ?? null)
  }
  for (const r of resolvers) {
    r.resolve(userProfileCache.get(r.id) ?? null)
  }
}

export function hydrateUserProfile(userid: number): Promise<UserLite | null> {
  if (!userid || userid <= 0) return Promise.resolve(null)
  if (userProfileCache.has(userid)) {
    return Promise.resolve(userProfileCache.get(userid) ?? null)
  }
  return new Promise((resolve) => {
    pendingUserIds.add(userid)
    pendingResolvers.push({ id: userid, resolve })
    if (!flushScheduled) {
      flushScheduled = true
      queueMicrotask(() => {
        void flushPendingUserProfiles()
      })
    }
  })
}

export type PickUsersResult =
  | { status: 'picked'; users: Array<UserLite> }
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
      selected: options?.selected?.filter((id) => id > 0),
      max: options?.max,
    })
    const ids = (res.users ?? []).map((id) => Number(id)).filter((n) => n > 0)
    if (ids.length === 0) return { status: 'picked', users: [] }
    const profiles = await tools.fetchUsers(ids).catch(() => [])
    const map = new Map(profiles.map((u) => [Number(u.userid), u]))
    const users = ids.map((id) => {
      const u = map.get(id)
      const user: UserLite = {
        userid: id,
        nickname: u?.nickname?.trim() || `用户#${id}`,
        email: u?.email,
        avatar: normalizeHostAvatar(u?.userimg) || undefined,
      }
      if (u) userProfileCache.set(id, user)
      return user
    })
    return { status: 'picked', users }
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : ''
    if (code === 'unsupported') return { status: 'unsupported' }
    return { status: 'cancelled' }
  }
}

export type PickGroupsResult =
  | { status: 'picked'; groups: Array<GroupLite> }
  | { status: 'cancelled' }
  | { status: 'unsupported' }

export async function pickDooTaskGroups(options?: {
  selected?: Array<number>
  existing?: Array<GroupLite>
}): Promise<PickGroupsResult> {
  const tools = await getHostedTools()
  if (!tools) return { status: 'unsupported' }
  const existingMap = new Map(
    (options?.existing ?? []).map((g) => [g.dialogId, g.name]),
  )
  try {
    const res = await tools.selectUsers({
      includeGroups: true,
      onlyGroups: true,
      selected: options?.selected?.filter((id) => id > 0),
    })
    const rawGroups = (res.groups ?? []) as Array<
      number | { id?: number; dialog_id?: number; name?: string }
    >
    const seen = new Set<number>()
    const result: Array<GroupLite> = []
    for (const g of rawGroups) {
      if (typeof g === 'number' && g > 0) {
        if (seen.has(g)) continue
        seen.add(g)
        result.push({
          dialogId: g,
          name: existingMap.get(g) || `群组 #${g}`,
        })
      } else if (g && typeof g === 'object') {
        const id = Number(g.dialog_id ?? g.id)
        if (id > 0 && !seen.has(id)) {
          seen.add(id)
          result.push({
            dialogId: id,
            name: g.name?.trim() || existingMap.get(id) || `群组 #${id}`,
          })
        }
      }
    }
    return { status: 'picked', groups: result }
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : ''
    if (code === 'unsupported') return { status: 'unsupported' }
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

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * 将纯文本按行转换为安全 HTML 段落（HTML 转义后每行包 `<p>...</p>`），
 * 符合 DooTask `addTask({ content })` 富文本要求，绝不直接传递纯文本 `\n`。
 */
export function textToSafeHtmlParagraphs(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      line.length > 0 ? `<p>${escapeHtml(line)}</p>` : '<p><br></p>',
    )
    .join('')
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
      content: params.content ? textToSafeHtmlParagraphs(params.content) : '',
    })
    return 'opened'
  } catch {
    return 'unsupported'
  }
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
    ta.style.pointerEvents = 'none'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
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
