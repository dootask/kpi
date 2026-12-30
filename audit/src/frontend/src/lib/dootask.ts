import * as tools from '@dootask/tools'
import { toast as sonnerToast } from 'sonner'
import { connectBackLayers, connectStandaloneEscape } from './back-intercept'
import { connectHostLayout } from './host-layout'

export interface HostUser {
  userid: number
  nickname: string
  avatar: string
}

let inHost = false
let hostReadyPromise: Promise<boolean> | null = null

function resolveTheme(mode: string | null | undefined): 'light' | 'dark' {
  if (mode === 'dark') return 'dark'
  if (mode === 'light') return 'light'
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
  return prefersDark ? 'dark' : 'light'
}

export function applyTheme(mode: string | null | undefined): 'light' | 'dark' {
  const resolved = resolveTheme(mode)
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    root.classList.remove('light', 'dark')
    root.classList.add(resolved)
    root.style.colorScheme = resolved
  }
  return resolved
}

export function normalizeLang(raw: string | null | undefined): 'zh' | 'en' {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

export function isHostEnvironment(): boolean {
  return inHost
}

export function initHostBridge(callbacks: {
  onTheme?: (theme: 'light' | 'dark') => void
  onLang?: (lang: 'zh' | 'en') => void
}): () => void {
  const sp = new URLSearchParams(window.location.search)
  const initialTheme = applyTheme(sp.get('theme'))
  callbacks.onTheme?.(initialTheme)
  if (sp.get('lang')) {
    callbacks.onLang?.(normalizeLang(sp.get('lang')))
  }

  let disposed = false
  const cleanups: Array<() => void> = []

  const isInIframe = window.self !== window.top
  if (!isInIframe) {
    cleanups.push(connectStandaloneEscape())
    return () => {
      disposed = true
      for (const fn of cleanups) fn()
    }
  }

  hostReadyPromise = (async () => {
    try {
      await tools.ready()
      if (disposed) return false
      inHost = true

      const [t, l] = await Promise.all([
        tools.getTheme().catch(() => null),
        tools.getLanguage().catch(() => null),
      ])
      if (t) callbacks.onTheme?.(applyTheme(t))
      if (l) callbacks.onLang?.(normalizeLang(l))

      cleanups.push(
        tools.onThemeChange((next) => {
          callbacks.onTheme?.(applyTheme(next))
        }),
      )
      cleanups.push(
        tools.onLanguageChange((next) => {
          callbacks.onLang?.(normalizeLang(next))
        }),
      )
      const offLayout = await connectHostLayout(tools)
      if (!disposed) cleanups.push(offLayout)
      else offLayout()

      const offBack = connectBackLayers(tools as never)
      if (!disposed) cleanups.push(offBack)
      else offBack()

      return true
    } catch {
      inHost = false
      if (!disposed) {
        cleanups.push(connectStandaloneEscape())
      }
      return false
    }
  })()

  return () => {
    disposed = true
    for (const fn of cleanups) fn()
  }
}

export async function getAuthToken(): Promise<string> {
  const isInIframe = typeof window !== 'undefined' && window.self !== window.top
  if (hostReadyPromise) {
    await hostReadyPromise.catch(() => false)
  } else if (isInIframe && !inHost) {
    try {
      await tools.ready()
      inHost = true
    } catch {
      inHost = false
    }
  }
  if (inHost) {
    try {
      const tok = await tools.getAppToken()
      if (tok) return tok
    } catch {
      // Fallback below
    }
  }
  const sp = new URLSearchParams(window.location.search)
  return sp.get('token') || localStorage.getItem('audit_dev_token') || ''
}

export async function hostToast(
  type: 'success' | 'error' | 'info' | 'warning',
  message: string,
): Promise<void> {
  if (inHost) {
    try {
      if (type === 'success') await tools.toast.success(message)
      else if (type === 'error') await tools.toast.error(message)
      else if (type === 'warning') await tools.toast.warning(message)
      else await tools.toast.info(message)
      return
    } catch {
      // Fallback to sonner
    }
  }
  if (type === 'success') sonnerToast.success(message)
  else if (type === 'error') sonnerToast.error(message)
  else if (type === 'warning') sonnerToast.warning(message)
  else sonnerToast.info(message)
}

export async function hostConfirm(opts: {
  title: string
  content: string
  confirmText?: string
  cancelText?: string
}): Promise<boolean> {
  if (inHost) {
    try {
      const ok = await tools.dialog.confirm({
        title: opts.title,
        content: opts.content,
        okText: opts.confirmText,
        cancelText: opts.cancelText,
      })
      return Boolean(ok)
    } catch (err) {
      const msg = String(err || '').toLowerCase()
      if (msg.includes('cancel')) return false
    }
  }
  return window.confirm(`${opts.title}\n\n${opts.content}`)
}

export async function hostSelectUsers(opts: {
  selected?: number[]
  max?: number
}): Promise<number[] | null> {
  if (!inHost) return null
  try {
    const res = await tools.selectUsers({
      selected: opts.selected ?? [],
      max: opts.max ?? 1,
    })
    if (Array.isArray(res)) {
      return res
        .map((u) =>
          typeof u === 'number'
            ? u
            : Number((u as { userid?: number })?.userid || 0),
        )
        .filter((n) => n > 0)
    }
    return []
  } catch {
    return null
  }
}

export async function hostFetchUsers(
  userids: number[],
): Promise<Map<number, HostUser>> {
  const map = new Map<number, HostUser>()
  const unique = Array.from(new Set(userids.filter((id) => id > 0)))
  if (!inHost || unique.length === 0) return map
  try {
    const list = await tools.fetchUsers(unique)
    if (Array.isArray(list)) {
      for (const item of list) {
        const uid = Number((item as { userid?: number }).userid || 0)
        if (uid > 0) {
          map.set(uid, {
            userid: uid,
            nickname: String(
              (item as { nickname?: string }).nickname || `#${uid}`,
            ),
            avatar: String((item as { userimg?: string }).userimg || ''),
          })
        }
      }
    }
  } catch {
    // Ignore
  }
  return map
}

export function hostOpenUserCard(userid: number): void {
  if (!inHost || userid <= 0) return
  try {
    tools.openUserCard(userid)
  } catch {
    // Ignore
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

function toSafeParagraphHtml(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => (line.trim() === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`))
    .join('')
}

export async function hostAddTask(opts: {
  name: string
  content: string
  owner?: number[]
  projectId?: number
}): Promise<number | null> {
  if (!inHost) return null
  try {
    const res = await (tools as unknown as {
      addTask?: (p: Record<string, unknown>) => Promise<{ id?: number } | number | null>
    }).addTask?.({
      name: opts.name,
      content: toSafeParagraphHtml(opts.content),
      owner: opts.owner,
      project_id: opts.projectId,
    })
    if (typeof res === 'number' && res > 0) return res
    if (res && typeof res === 'object' && Number(res.id) > 0) return Number(res.id)
    return null
  } catch {
    return null
  }
}
