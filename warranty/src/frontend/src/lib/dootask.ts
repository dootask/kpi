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
  if (hostReadyPromise) {
    await hostReadyPromise.catch(() => false)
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
  return sp.get('token') || localStorage.getItem('warranty_dev_token') || ''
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

export async function promptDialog(opts: {
  title: string
  value?: string
  placeholder?: string
  okText?: string
  okType?: 'primary' | 'danger' | 'warning'
  cancelText?: string
  multiline?: boolean
  numeric?: boolean
}): Promise<string | null> {
  if (inHost && tools.dialog?.input) {
    try {
      const supported = await tools.isSupported('dialog.input').catch(() => true)
      if (supported) {
        return await tools.dialog.input({
          title: opts.title,
          value: opts.value,
          placeholder: opts.placeholder,
          okText: opts.okText,
          okType: opts.okType ?? 'primary',
          cancelText: opts.cancelText,
          multiline: opts.multiline,
          numeric: opts.numeric,
        })
      }
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : ''
      const msg = String(err || '').toLowerCase()
      if (code === 'cancelled' || msg.includes('cancel') || msg.includes('close')) {
        return null
      }
      if (code !== 'unsupported') {
        return null
      }
    }
  }
  await hostToast('info', '请在 DooTask 客户端内使用此操作')
  return null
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
