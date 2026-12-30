import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type * as DooTaskTools from '@dootask/tools'
import { api } from '#/lib/api'
import { setLang } from '#/lib/i18n'
import { connectBackLayers } from '#/lib/back-intercept'
import { connectHostLayout } from '#/lib/host-layout'

// @dootask/tools（3.x）适配。SDK 是浏览器侧库，一律动态 import，避免 SSR 阶段触碰 window。
// 在宿主内走原生提示 / 确认框 / 选人 / 动态胶囊定位；直接用浏览器打开（独立模式）时回退到 sonner / window。

export interface DooTaskUser {
  userid: number
  nickname?: string
  email?: string
}

export type DooTaskStatus = 'loading' | 'ready' | 'standalone' | 'error'

export interface DooTaskState {
  status: DooTaskStatus
  user: DooTaskUser | null
}

let hostedPromise: Promise<typeof DooTaskTools | null> | null = null

/** 在宿主里时返回 SDK 模块，否则 null（只握手一次）。 */
function hostedTools(): Promise<typeof DooTaskTools | null> {
  hostedPromise ??= import('@dootask/tools')
    .then(async (tools) => ((await tools.isHosted()) ? tools : null))
    .catch(() => null)
  return hostedPromise
}

function applyTheme(theme: string): void {
  const dark = theme === 'dark'
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  root.classList.toggle('light', !dark)
  root.style.colorScheme = dark ? 'dark' : 'light'
}

/**
 * 与主程序握手并取当前用户：
 * - 在宿主内：status=ready；主题、语言、安全区、胶囊位置（含抽屉动态挪位）跟随宿主实时变化；
 *   开着弹窗/抽屉时返回键、侧滑、Esc 先关浮层（lib/back-intercept）。
 * - 直接用浏览器打开：status=standalone。
 */
export function useDooTask(): DooTaskState {
  const [state, setState] = useState<DooTaskState>({
    status: 'loading',
    user: null,
  })

  useEffect(() => {
    let cancelled = false
    const offs: Array<() => void> = []

    async function boot() {
      const tools = await hostedTools()
      if (cancelled) return
      if (!tools) {
        setState({ status: 'standalone', user: null })
        return
      }
      try {
        const [user, theme, language, offLayout] = await Promise.all([
          tools.getUserInfo(),
          tools.getTheme(),
          tools.getLanguage(),
          connectHostLayout(tools),
        ])
        if (cancelled) {
          offLayout()
          return
        }
        applyTheme(theme)
        setLang(language)
        offs.push(
          offLayout,
          tools.onThemeChange(applyTheme),
          tools.onLanguageChange(setLang),
          connectBackLayers(tools),
        )
        setState({ status: 'ready', user })
      } catch {
        if (!cancelled) setState({ status: 'error', user: null })
      }
    }

    void boot()
    return () => {
      cancelled = true
      for (const off of offs) off()
    }
  }, [])

  return state
}

export type PickUsersResult =
  | { status: 'picked'; ids: Array<number> }
  | { status: 'cancelled' }
  | { status: 'standalone' }

/**
 * 打开宿主选人，返回判别式结果：
 * - picked：选了用户，ids 为所选。
 * - cancelled：关闭/取消选择器，调用方应「不做修改」。
 * - standalone：不在宿主里，调用方应降级为手动输入用户 ID。
 */
async function selectUserIds(
  selected: Array<number>,
  max?: number,
): Promise<PickUsersResult> {
  const tools = await hostedTools()
  if (!tools) return { status: 'standalone' }
  try {
    const { users } = await tools.selectUsers({ selected, max })
    if (users.length === 0) return { status: 'cancelled' }
    return { status: 'picked', ids: users }
  } catch {
    return { status: 'cancelled' }
  }
}

/** 选一个员工。 */
export function pickUser(
  selected: Array<number> = [],
): Promise<PickUsersResult> {
  return selectUserIds(selected, 1)
}

/** 选多个员工（批量发放）。 */
export function pickUsers(
  selected: Array<number> = [],
): Promise<PickUsersResult> {
  return selectUserIds(selected)
}

export interface ResolvedUserProfile {
  userid: number
  nickname: string
  avatar?: string
}

const userProfileCache = new Map<number, ResolvedUserProfile>()

/**
 * 按 userid 批量解析员工资料（昵称 + 真实头像）：
 * - 在宿主环境优先调用 @dootask/tools 的 fetchUsers(ids) 获取真实头像与昵称；
 * - 缺失昵称时回退调用后端 /users/resolve；
 * - 查不到时兜底占位「用户#id」，绝不抛错。
 */
export async function resolveUserProfiles(
  ids: Array<number>,
): Promise<Record<number, ResolvedUserProfile>> {
  const uniqueIds = Array.from(
    new Set(ids.filter((id) => Number.isFinite(id) && id > 0)),
  )
  const out: Record<number, ResolvedUserProfile> = {}
  for (const id of uniqueIds) {
    out[id] = userProfileCache.get(id) ?? { userid: id, nickname: `用户#${id}` }
  }
  if (uniqueIds.length === 0) return out

  const needHost = uniqueIds.filter((id) => !userProfileCache.get(id)?.avatar)
  if (needHost.length > 0) {
    try {
      const tools = await hostedTools()
      if (tools && typeof tools.fetchUsers === 'function') {
        const profiles = await tools.fetchUsers(needHost)
        if (Array.isArray(profiles)) {
          for (const p of profiles) {
            const uid = Number(p.userid)
            if (!Number.isFinite(uid) || uid <= 0) continue
            const prev = userProfileCache.get(uid)
            const next: ResolvedUserProfile = {
              userid: uid,
              nickname:
                (p.nickname && p.nickname.trim()) ||
                prev?.nickname ||
                `用户#${uid}`,
              avatar:
                (p.userimg && p.userimg.trim()) || prev?.avatar || undefined,
            }
            userProfileCache.set(uid, next)
            out[uid] = next
          }
        }
      }
    } catch {
      /* 忽略宿主拉取失败，继续走后端昵称回退 */
    }
  }

  const needName = uniqueIds.filter(
    (id) => !out[id]?.nickname || out[id].nickname === `用户#${id}`,
  )
  if (needName.length > 0) {
    try {
      const res = await api<
        Record<number, { userid: number; nickname: string; avatar?: string; userimg?: string }>
      >('/users/resolve', { method: 'POST', json: { ids: needName } })
      for (const id of needName) {
        const item = res?.[id]
        if (!item) continue
        const prev = out[id]
        const next: ResolvedUserProfile = {
          userid: id,
          nickname: item.nickname || prev?.nickname || `用户#${id}`,
          avatar: item.avatar || item.userimg || prev?.avatar || undefined,
        }
        userProfileCache.set(id, next)
        out[id] = next
      }
    } catch {
      /* 解析失败保持占位昵称 */
    }
  }

  return out
}

/**
 * 按 userid 批量解析真实昵称（内部复用 resolveUserProfiles）。
 */
export async function resolveUserNames(
  ids: Array<number>,
): Promise<Record<number, string>> {
  const profiles = await resolveUserProfiles(ids)
  const out: Record<number, string> = {}
  for (const id of ids) out[id] = profiles[id]?.nickname ?? `用户#${id}`
  return out
}

/**
 * 鉴权下载：path 接口校验身份后返回 60 秒有效的下载链接（服务端 lib/download-link），
 * 在宿主里交给原生下载，直接用浏览器打开时用临时 <a> 下载。
 */
export async function downloadFile(path: string): Promise<void> {
  const { url } = await api<{ url: string }>(path)
  const absolute = new URL(url, window.location.href).href
  const tools = await hostedTools()
  if (tools) {
    await tools.download(absolute)
    return
  }
  const a = document.createElement('a')
  a.href = absolute
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** 成功提示（轻量 toast）。 */
export async function toastSuccess(text: string): Promise<void> {
  const tools = await hostedTools()
  if (tools) await tools.toast.success(text)
  else toast.success(text)
}

/** 错误提示（轻量 toast）。 */
export async function toastError(text: string): Promise<void> {
  const tools = await hostedTools()
  if (tools) await tools.toast.error(text)
  else toast.error(text)
}

/** 信息提示（轻量 toast）。 */
export async function toastInfo(text: string): Promise<void> {
  const tools = await hostedTools()
  if (tools) await tools.toast.info(text)
  else toast.info(text)
}

/** 错误弹层（需用户确认的强提示）。独立模式回退为 toast。 */
export async function alertError(opts: {
  title: string
  content?: string
}): Promise<void> {
  const tools = await hostedTools()
  if (tools) {
    await tools.dialog.error(opts)
    return
  }
  toast.error(opts.content ? `${opts.title}：${opts.content}` : opts.title)
}

export interface ConfirmOptions {
  title: string
  content?: string
  confirmText?: string
  cancelText?: string
  /** 破坏性/不可逆操作：映射为 @dootask/tools dialog.confirm 的 okType='danger' */
  destructive?: boolean
  okType?: 'primary' | 'danger' | 'warning'
}

/** 二次确认对话框：宿主内统一走 @dootask/tools 原生 dialog.confirm（支持 okType），非宿主环境兜底 window.confirm。 */
export async function confirm(opts: ConfirmOptions): Promise<boolean> {
  const tools = await hostedTools()
  if (tools) {
    try {
      return await tools.dialog.confirm({
        title: opts.title,
        content: opts.content,
        okText: opts.confirmText,
        cancelText: opts.cancelText,
        okType: opts.okType ?? (opts.destructive ? 'danger' : 'primary'),
      })
    } catch {
      // fallback
    }
  }
  return window.confirm(
    opts.content ? `${opts.title}\n\n${opts.content}` : opts.title,
  )
}
