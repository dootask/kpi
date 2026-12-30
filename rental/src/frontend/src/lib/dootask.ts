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
let cachedAppToken = ''
let cachedAppTokenAt = 0
let inFlightAppToken: Promise<string> | null = null
const APP_TOKEN_TTL_MS = 15_000

function ensureHostReady(): Promise<boolean> {
  if (typeof window === 'undefined' || window.self === window.top) {
    return Promise.resolve(false)
  }
  if (!hostReadyPromise) {
    hostReadyPromise = (async () => {
      try {
        await tools.ready()
        inHost = true
        return true
      } catch {
        inHost = false
        return false
      }
    })()
  }
  return hostReadyPromise
}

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

  void ensureHostReady().then(async (ready) => {
    if (disposed) return
    if (!ready) {
      cleanups.push(connectStandaloneEscape())
      return
    }
    try {
      const [t, l] = await Promise.all([
        tools.getTheme().catch(() => null),
        tools.getLanguage().catch(() => null),
      ])
      if (disposed) return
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
    } catch {
      if (!disposed) {
        cleanups.push(connectStandaloneEscape())
      }
    }
  })

  return () => {
    disposed = true
    for (const fn of cleanups) fn()
  }
}

export async function getAuthToken(): Promise<string> {
  const ready = await ensureHostReady().catch(() => false)
  if (ready) {
    if (cachedAppToken && Date.now() - cachedAppTokenAt < APP_TOKEN_TTL_MS) {
      return cachedAppToken
    }
    if (inFlightAppToken) {
      return inFlightAppToken
    }
    inFlightAppToken = (async () => {
      try {
        const tok = await tools.getAppToken()
        if (tok) {
          cachedAppToken = tok
          cachedAppTokenAt = Date.now()
          return tok
        }
      } catch {
        // Fallback below
      } finally {
        inFlightAppToken = null
      }
      return ''
    })()
    const tok = await inFlightAppToken
    if (tok) return tok
  }
  const sp = new URLSearchParams(window.location.search)
  return sp.get('token') || localStorage.getItem('rental_dev_token') || ''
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
  danger?: boolean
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
      // Only fall back when dialog API itself is unsupported
    }
  }
  return window.confirm(`${opts.title}\n\n${opts.content}`)
}

export async function hostSelectUsers(opts: {
  selected?: number[]
  max?: number
  includeGroups?: boolean
  onlyGroups?: boolean
}): Promise<number[] | null> {
  if (!inHost) return null
  try {
    const res = await tools.selectUsers({
      selected: opts.selected ?? [],
      max: opts.max ?? 1,
      includeGroups: opts.includeGroups,
      onlyGroups: opts.onlyGroups,
    })
    if (Array.isArray(res)) {
      return res
        .map((u) => (typeof u === 'number' ? u : Number((u as { userid?: number })?.userid || 0)))
        .filter((n) => n > 0)
    }
    return []
  } catch (err) {
    const msg = String(err || '').toLowerCase()
    if (msg.includes('cancel')) return null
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
            nickname: String((item as { nickname?: string }).nickname || `#${uid}`),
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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function toTaskHtml(lines: string[]): string {
  return lines
    .map((line) => (line.trim() === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`))
    .join('')
}

export async function hostCreateTask(opts: {
  name: string
  lines: string[]
  owner?: number[]
}): Promise<{ id: number } | null> {
  if (!inHost) {
    await hostToast('warning', '当前不在宿主工作台内，无法直接创建跟进任务')
    return null
  }
  try {
    const res = await tools.addTask({
      name: opts.name,
      content: toTaskHtml(opts.lines),
      owner: opts.owner && opts.owner.length > 0 ? opts.owner : undefined,
    })
    const tid = Number(((res as unknown) as { id?: number } | null)?.id || 0)
    if (tid > 0) {
      return { id: tid }
    }
    return null
  } catch {
    return null
  }
}

export function hostPreviewImage(url: string): void {
  if (inHost) {
    try {
      tools.previewImage(url)
      return
    } catch {
      // Fallback
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}
