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
    root.style.colorScheme = root.classList.contains('wiki-embed')
      ? 'normal'
      : resolved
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

let cachedAppToken: { value: string | null; expiresAt: number } | null = null
let inFlightAppToken: Promise<string | null> | null = null

/** 单飞缓存 getAppToken()，避免首屏并发请求重复桥接 */
export async function getAppTokenSafe(): Promise<string | null> {
  const now = Date.now()
  if (cachedAppToken && cachedAppToken.expiresAt > now) {
    return cachedAppToken.value
  }
  if (inFlightAppToken) return inFlightAppToken
  inFlightAppToken = (async () => {
    const tools = await getHostedTools()
    if (!tools) {
      cachedAppToken = { value: null, expiresAt: Date.now() + 30_000 }
      return null
    }
    try {
      const tok = await tools.getAppToken()
      cachedAppToken = { value: tok, expiresAt: Date.now() + 30_000 }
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

const userProfileCache = new Map<
  number,
  { nickname?: string; email?: string; userimg?: string }
>()

export async function fetchDooTaskUserProfiles(
  userIds: Array<number>,
): Promise<
  Map<number, { nickname?: string; email?: string; userimg?: string }>
> {
  const unique = Array.from(
    new Set(
      userIds.map((id) => Number(id)).filter((n) => Number.isInteger(n) && n > 0),
    ),
  )
  const result = new Map<
    number,
    { nickname?: string; email?: string; userimg?: string }
  >()
  const missing: Array<number> = []
  for (const id of unique) {
    const cached = userProfileCache.get(id)
    if (cached) {
      result.set(id, cached)
    } else {
      missing.push(id)
    }
  }
  if (missing.length === 0) return result

  const tools = await getHostedTools()
  if (!tools) return result

  try {
    const profiles = await tools.fetchUsers(missing)
    for (const u of profiles) {
      const uid = Number(u.userid)
      if (!uid) continue
      const entry = {
        nickname: u.nickname || undefined,
        email: u.email || undefined,
        userimg: u.userimg || undefined,
      }
      userProfileCache.set(uid, entry)
      result.set(uid, entry)
    }
  } catch {
    // ignore fetch error
  }
  return result
}

export async function pickDooTaskUsers(options?: {
  selected?: Array<number>
  max?: number
}): Promise<Array<UserLite> | 'cancelled' | null> {
  const tools = await getHostedTools()
  if (!tools) return null
  try {
    const res = await tools.selectUsers({
      selected: options?.selected,
      max: options?.max,
    })
    const ids = (res.users ?? []).map((id) => Number(id)).filter((n) => n > 0)
    if (ids.length === 0) return []
    const map = await fetchDooTaskUserProfiles(ids)
    return ids.map((id) => {
      const u = map.get(id)
      return {
        userid: id,
        nickname: u?.nickname || `用户#${id}`,
        email: u?.email,
        avatar: u?.userimg,
      }
    })
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : ''
    const msg = err instanceof Error ? err.message : String(err ?? '')
    if (code === 'cancelled' || msg.includes('cancelled')) {
      return 'cancelled'
    }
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
 * 将纯文本多行内容转换为 DooTask addTask 安全 HTML <p> 段落（严禁原始 HTML 注入）。
 */
export function textToSafeTaskHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n')
  return normalized
    .split('\n')
    .map((line) =>
      line.trim() === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`,
    )
    .join('')
}

export async function createWikiTaskSafe(params: {
  name: string
  content: string
  owner?: Array<number>
}): Promise<boolean> {
  const tools = await getHostedTools()
  if (!tools) {
    await showToast('info', '请在工作台应用内使用一键转任务')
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
    await showToast('error', (e as Error).message || '唤起创建任务失败')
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
