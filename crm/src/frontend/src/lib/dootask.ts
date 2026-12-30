import { useEffect, useState } from 'react'
import type * as DooTaskTools from '@dootask/tools'
import {
  getCapsuleReserve,
  setCapsuleBottom,
  setSafeInsets,
} from '#/lib/safe-area'
import { connectBackLayers } from '#/lib/back-intercept'

// @dootask/tools（3.x）适配。SDK 是浏览器侧库，一律动态 import，避免 SSR 阶段触碰 window。

export interface DooTaskUser {
  userid: number
  nickname?: string
  email?: string
  userimg?: string
}

export type DooTaskStatus = 'loading' | 'ready' | 'standalone' | 'error'

export interface DooTaskState {
  status: DooTaskStatus
  user: DooTaskUser | null
}

let hostedPromise: Promise<typeof DooTaskTools | null> | null = null

/** 在 DooTask 里时返回 SDK 模块，否则 null（只握手一次）。 */
export function hostedTools(): Promise<typeof DooTaskTools | null> {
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
  root.setAttribute('data-theme', dark ? 'dark' : 'light')
  root.style.colorScheme = dark ? 'dark' : 'light'
}

/** 内容和胶囊之间留的距离 */
const CAPSULE_GAP = 12
const DRAWER_TOP = 16
const DRAWER_RIGHT = 20
const DRAWER_HEADER_SELECTOR =
  '[class*="-drawer-header"], [data-slot="drawer-header"], [data-slot="sheet-header"]'

let activeTools: typeof DooTaskTools | null = null
let wideQuery: MediaQueryList | null = null
let canMoveCapsule = false
let lastSafeTop = 0
let lastCapsuleBottom = 0
let lastCapsuleWidth = 0

function syncOverlayTop(): void {
  const root = document.documentElement.style
  setCapsuleBottom(lastCapsuleBottom)
  root.setProperty('--capsule-reserve', `${getCapsuleReserve()}px`)
  root.setProperty(
    '--overlay-top',
    `${Math.max(lastSafeTop, lastCapsuleBottom)}px`,
  )
}
let lastCapsuleHeight = 30
let openDrawers = 0
let movedPosition: { top: number; right: number } | null = null
let drawerActive = false
let restoringCapsule = false
let moveSeq = 0
let observedHeader: HTMLElement | null = null
let headerResizeObserver: ResizeObserver | null = null
let headerMutationObserver: MutationObserver | null = null
let syncRaf = 0

function findActiveDrawerHeader(): HTMLElement | null {
  const nodes = document.querySelectorAll<HTMLElement>(DRAWER_HEADER_SELECTOR)
  let fallbackEl: HTMLElement | null = null
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const el = nodes[i]
    const rect = el.getBoundingClientRect()
    if (rect.height <= 0 || rect.width <= 0) continue
    if (!el.closest('[data-state="closed"]')) return el
    fallbackEl ??= el
  }
  return fallbackEl
}

function measureDrawerCapsuleTop(allowFallback: boolean): number | null {
  const fallback = lastSafeTop + DRAWER_TOP
  const header = findActiveDrawerHeader()
  if (!header) return allowFallback ? fallback : null
  const rect = header.getBoundingClientRect()
  if (rect.height <= 0) return allowFallback ? fallback : null
  const cs = window.getComputedStyle(header)
  const padTop = parseFloat(cs.paddingTop) || 0
  const padBottom = parseFloat(cs.paddingBottom) || 0
  const borderTop = parseFloat(cs.borderTopWidth) || 0
  const borderBottom = parseFloat(cs.borderBottomWidth) || 0
  const contentHeight = Math.max(
    0,
    rect.height - padTop - padBottom - borderTop - borderBottom,
  )
  const capH = lastCapsuleHeight > 0 ? lastCapsuleHeight : 30
  const top = Math.round(
    rect.top + borderTop + padTop + (contentHeight - capH) / 2,
  )
  return Math.max(lastSafeTop + 8, top)
}

function scheduleDrawerCapsuleSync(): void {
  if (syncRaf) return
  syncRaf = window.requestAnimationFrame(() => {
    syncRaf = 0
    syncDrawerCapsule(true)
  })
}

function stopObservingDrawerHeader(): void {
  if (syncRaf) {
    window.cancelAnimationFrame(syncRaf)
    syncRaf = 0
  }
  headerResizeObserver?.disconnect()
  headerResizeObserver = null
  headerMutationObserver?.disconnect()
  headerMutationObserver = null
  observedHeader = null
}

function ensureObservingDrawerHeader(): void {
  if (openDrawers <= 0 || !wideQuery?.matches) {
    stopObservingDrawerHeader()
    return
  }
  const activeHeader = findActiveDrawerHeader()
  if (activeHeader !== observedHeader) {
    headerResizeObserver?.disconnect()
    observedHeader = activeHeader
    if (activeHeader && typeof ResizeObserver !== 'undefined') {
      headerResizeObserver = new ResizeObserver(scheduleDrawerCapsuleSync)
      headerResizeObserver.observe(activeHeader)
    }
  }
  if (!headerMutationObserver && typeof MutationObserver !== 'undefined') {
    headerMutationObserver = new MutationObserver(scheduleDrawerCapsuleSync)
    headerMutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-state', 'class'],
    })
  }
}

function syncDrawerCapsule(allowFallback = true): void {
  const wantActive = openDrawers > 0 && Boolean(wideQuery?.matches)
  if (!wantActive) {
    stopObservingDrawerHeader()
  } else {
    ensureObservingDrawerHeader()
  }
  if (!activeTools || !canMoveCapsule || !lastCapsuleWidth) {
    drawerActive = false
    return
  }
  const root = document.documentElement.style
  const drawerTop = lastSafeTop + DRAWER_TOP
  root.setProperty('--drawer-capsule-top', `${drawerTop}px`)
  root.setProperty(
    '--drawer-capsule-inset',
    `${DRAWER_RIGHT + lastCapsuleWidth + CAPSULE_GAP}px`,
  )

  if (wantActive) {
    drawerActive = true
    restoringCapsule = false
    const measuredTop = measureDrawerCapsuleTop(allowFallback)
    if (measuredTop === null) return
    const want = { top: measuredTop, right: DRAWER_RIGHT }
    if (
      movedPosition &&
      want.top === movedPosition.top &&
      want.right === movedPosition.right
    ) {
      return
    }
    movedPosition = want
    const seq = ++moveSeq
    activeTools
      .setCapsulePosition(want)
      .then((rect) => {
        if (seq !== moveSeq) return
        if (rect && typeof rect === 'object') {
          const w = Math.max(0, Number(rect.width) || 0)
          const h = Math.max(0, Number(rect.height) || 0)
          const t = Math.max(0, Number(rect.top) || 0)
          if (h > 0) lastCapsuleHeight = h
          if (w > 0) lastCapsuleWidth = w
          lastCapsuleBottom = w > 0 ? t + h : 0
          syncOverlayTop()
        }
      })
      .catch(() => {})
    return
  }

  if (drawerActive || movedPosition) {
    drawerActive = false
    movedPosition = null
    restoringCapsule = true
    const seq = ++moveSeq
    activeTools
      .setCapsulePosition(null)
      .then((rect) => {
        if (seq !== moveSeq) return
        restoringCapsule = false
        if (rect && typeof rect === 'object') {
          applyCapsule(rect)
        }
      })
      .catch(() => {
        if (seq === moveSeq) restoringCapsule = false
      })
  }
}

/** 抽屉打开期间调用，自动将桌面端宿主胶囊移入抽屉顶栏安全位；关闭时调用返回函数还原。 */
export function holdDrawerCapsule(): () => void {
  openDrawers += 1
  syncDrawerCapsule(false)
  scheduleDrawerCapsuleSync()
  let released = false
  return () => {
    if (released) return
    released = true
    openDrawers = Math.max(0, openDrawers - 1)
    syncDrawerCapsule(true)
  }
}

// 移动端安全区域（px，桌面为 0）：写 CSS 变量供布局让位，并镜像给浮层 collisionPadding（见 lib/safe-area）。
function applySafeArea(area: { top: number; bottom: number }): void {
  const top = Math.max(0, Number(area.top) || 0)
  const bottom = Math.max(0, Number(area.bottom) || 0)
  lastSafeTop = top
  const root = document.documentElement.style
  root.setProperty('--safe-top', `${top}px`)
  root.setProperty('--safe-bottom', `${bottom}px`)
  root.setProperty('--safe-area-top', `${top}px`)
  root.setProperty('--safe-area-bottom', `${bottom}px`)
  setSafeInsets({ top, bottom })
  syncOverlayTop()
  syncDrawerCapsule()
}

// 胶囊位置（--capsule-top 含安全区）：顶栏据此和胶囊同一条中线、右边让开（styles.css 的 .crm-header）。
// 没有胶囊（独立打开）时去掉变量，按 styles.css 的默认值排。
function applyCapsule(rect: DooTaskTools.Rect): void {
  const width = Math.max(0, Number(rect.width) || 0)
  const height = Math.max(0, Number(rect.height) || 0)
  const top = Math.max(0, Number(rect.top) || 0)
  if (height > 0) lastCapsuleHeight = height
  lastCapsuleBottom = width > 0 ? top + height : 0
  if (drawerActive || restoringCapsule) {
    if (width > 0) lastCapsuleWidth = width
    syncOverlayTop()
    return
  }
  const right = Math.max(0, Number(rect.right) || 0)
  lastCapsuleWidth = width
  const root = document.documentElement.style
  const vars = {
    '--capsule-top': top,
    '--capsule-height': height,
    '--capsule-right': right,
    '--capsule-width': width,
    '--capsule-inset': right + width + CAPSULE_GAP,
  }
  for (const [name, value] of Object.entries(vars)) {
    if (width > 0) root.setProperty(name, `${value}px`)
    else root.removeProperty(name)
  }
  if (width === 0) {
    root.removeProperty('--drawer-capsule-top')
    root.removeProperty('--drawer-capsule-inset')
  } else {
    syncDrawerCapsule()
  }
  syncOverlayTop()
}

// 整个应用只握手一次，多个组件共享结果。
let sharedState: DooTaskState = { status: 'loading', user: null }
const subscribers = new Set<(s: DooTaskState) => void>()
let handshake: Promise<void> | null = null

function emit(next: DooTaskState) {
  sharedState = next
  for (const fn of subscribers) fn(next)
}

/**
 * 与主程序握手并取当前用户：
 * - 在 DooTask 里：status=ready；主题、安全区、胶囊位置跟随 DooTask 实时变化。
 * - 直接用浏览器打开：status=standalone。
 */
async function runHandshake(): Promise<void> {
  const tools = await hostedTools()
  if (!tools) {
    emit({ status: 'standalone', user: null })
    return
  }
  try {
    activeTools = tools
    wideQuery = window.matchMedia('(min-width: 768px)')
    wideQuery.addEventListener('change', () => syncDrawerCapsule(true))
    const [user, theme, area, capsule, moveSupported] = await Promise.all([
      tools.getUserInfo(),
      tools.getTheme(),
      tools.getSafeArea(),
      tools.getCapsuleRect(),
      tools.isSupported('setCapsulePosition').catch(() => false),
    ])
    canMoveCapsule = moveSupported
    applyTheme(theme)
    applySafeArea(area)
    applyCapsule(capsule)
    tools.onThemeChange(applyTheme)
    tools.onSafeAreaChange(applySafeArea)
    tools.onCapsuleChange(applyCapsule)
    connectBackLayers(tools)
    emit({ status: 'ready', user })
  } catch {
    emit({ status: 'error', user: null })
  }
}

/** 订阅共享握手状态；首个订阅者触发唯一一次握手。 */
export function useDooTask(): DooTaskState {
  const [state, setState] = useState<DooTaskState>(sharedState)

  useEffect(() => {
    subscribers.add(setState)
    // 挂载时对齐当前共享态（握手可能在本组件挂载前已完成）。
    setState(sharedState)
    handshake ??= runHandshake()
    return () => {
      subscribers.delete(setState)
    }
  }, [])

  return state
}

export type PickUsersResult =
  | { status: 'picked'; ids: Array<number> }
  | { status: 'cancelled' }
  | { status: 'standalone' }

/**
 * 打开 DooTask 选人，返回判别式结果：
 * - picked：选了用户，ids 为所选。
 * - cancelled：关闭/取消选择器，调用方应「不做修改」。
 * - standalone：不在 DooTask 里，调用方应降级为手动输入。
 */
export async function pickUsers(params?: {
  value?: Array<number>
  multiple?: boolean
}): Promise<PickUsersResult> {
  const tools = await hostedTools()
  if (!tools) return { status: 'standalone' }
  try {
    const { users } = await tools.selectUsers({
      selected: params?.value ?? [],
      max: params?.multiple === false ? 1 : undefined,
    })
    if (users.length === 0) return { status: 'cancelled' }
    return { status: 'picked', ids: users }
  } catch {
    return { status: 'cancelled' }
  }
}

/**
 * 下载：url 是服务端签发的短时下载链接（lib/download-link）。
 * 在 DooTask 里交给它下载（各端原生下载），直接用浏览器打开时用临时 <a> 下载。
 */
export async function downloadFile(url: string): Promise<void> {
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

/** 二次确认对话框，统一调用宿主 dialog.confirm，独立模式回退到 window.confirm。 */
export async function confirmDialog(opts: {
  title: string
  content?: string
  okText?: string
  cancelText?: string
  okType?: 'primary' | 'danger' | 'warning'
}): Promise<boolean> {
  const tools = await hostedTools()
  if (tools) {
    try {
      return await tools.dialog.confirm({
        ...opts,
        okType: opts.okType ?? 'primary',
      })
    } catch {
      /* 宿主调用失败回退原生 confirm */
    }
  }
  return window.confirm(
    opts.content ? `${opts.title}\n\n${opts.content}` : opts.title,
  )
}

/** 输入弹窗：统一调用宿主 dialog.input，非宿主或旧版不支持时安全降级返回 null。 */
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
  const tools = await hostedTools()
  if (tools?.dialog?.input) {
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
      const msg = String(err ?? '').toLowerCase()
      if (code === 'cancelled' || msg.includes('cancel') || msg.includes('close')) {
        return null
      }
      if (code !== 'unsupported') {
        return null
      }
    }
    try {
      await tools.toast.info('当前 DooTask 版本暂不支持输入弹窗')
    } catch {
      /* ignore */
    }
    return null
  }
  console.info('[info] 请在 DooTask 客户端内使用此操作')
  return null
}

/** 图片预览：urls 为同一组图片，index 为点击项下标。独立模式回退到新窗口打开当前图。 */
export async function previewImage(
  urls: Array<string>,
  index = 0,
): Promise<void> {
  if (urls.length === 0) return
  const tools = await hostedTools()
  if (tools) await tools.previewImage(urls, index)
  else window.open(urls[index] ?? urls[0], '_blank')
}

export interface DooTaskTaskHit {
  task_id: number
  name: string
  project_name?: string
}

/**
 * 搜索当前用户可见/参与的任务（主程序 api/search/task，已按权限过滤）。
 * - 返回命中列表（最多 ~20 条）。
 * - 独立模式返回 null，调用方据此降级为手动输入任务 ID。
 */
export async function searchDooTaskTasks(
  key: string,
): Promise<Array<DooTaskTaskHit> | null> {
  const tools = await hostedTools()
  if (!tools) return null
  try {
    const data = await tools.request<unknown>('search/task', {
      data: { key, take: 20 },
    })
    const rows: Array<Record<string, unknown>> = Array.isArray(data) ? data : []
    return rows
      .map((r) => ({
        task_id: Number(r.task_id ?? r.id),
        name: String(r.name ?? ''),
        project_name:
          typeof r.project_name === 'string' ? r.project_name : undefined,
      }))
      .filter((t) => Number.isFinite(t.task_id) && t.task_id > 0)
  } catch {
    return []
  }
}

/** 在 DooTask 中打开指定任务。独立模式下忽略。 */
export async function openDooTaskTask(taskId: number): Promise<void> {
  const tools = await hostedTools()
  if (tools) await tools.openTask(taskId)
}

let userCardPromise: Promise<boolean> | null = null
let userCardSupported = false

/** 在 DooTask 里且支持打开用户卡片（只查一次） */
function userCardReady(): Promise<boolean> {
  userCardPromise ??= hostedTools()
    .then((tools) => tools?.isSupported('openUserCard') ?? false)
    .catch(() => false)
    .then((ok) => (userCardSupported = ok))
  return userCardPromise
}

/** 打开 DooTask 的用户卡片（资料、发消息等）；不在 DooTask 里或旧版不支持时不做事。 */
export async function openUserCard(userid: number): Promise<void> {
  if (!(await userCardReady())) return
  try {
    await (await hostedTools())?.openUserCard(userid)
  } catch {
    /* 打不开就算了 */
  }
}

/** 能否打开用户卡片：不能时头像、名字不做成可点 */
export function useUserCard(): boolean {
  const [can, setCan] = useState(userCardSupported)
  useEffect(() => {
    if (!userCardSupported) void userCardReady().then(setCan)
  }, [])
  return can
}
