// 胶囊、安全区跟随 DooTask：写成根元素上的 CSS 变量（app/globals.css），并镜像给浮层避让（lib/safe-area）。
// - --capsule-top（含安全区）/ --capsule-height：顶栏、页面首行和胶囊同一条中线
// - --capsule-right / --capsule-inset：左右边距、右边让开胶囊
// - --safe-area-top / --safe-area-bottom：上下安全区；--capsule-reserve：安全区之下被胶囊占去的高度
// - 宽屏开着抽屉时把胶囊移到抽屉标题行（--drawer-capsule-*），最后一个抽屉关掉时移回来
// 没有胶囊（独立打开）时去掉胶囊变量，按 globals.css 的默认值排。

import {
  getCapsuleRect,
  getSafeArea,
  isSupported,
  onCapsuleChange,
  onSafeAreaChange,
  setCapsulePosition,
} from "@dootask/tools"
import type { Rect, SafeArea } from "@dootask/tools"
import { getCapsuleReserve, setCapsuleBottom, setSafeInsets } from "./safe-area"

/** 内容和胶囊之间留的距离 */
const CAPSULE_GAP = 12
/** 宽屏抽屉标题行离上、离右的距离：胶囊移到这里，和抽屉标题同一条中线、右边和抽屉内容 20px 严格齐平 */
const DRAWER_TOP = 16
const DRAWER_RIGHT = 20
/** 抽屉标题行跟着移胶囊的屏宽，和 components/ui/sheet.tsx 的 md: 一致 */
const WIDE_QUERY = "(min-width: 768px)"
const DRAWER_HEADER_SELECTOR =
  '[class*="-drawer-header"], [data-slot="drawer-header"], [data-slot="sheet-header"]'
const CAPSULE_VARS = [
  "--capsule-top",
  "--capsule-height",
  "--capsule-right",
  "--capsule-inset",
  "--drawer-capsule-top",
  "--drawer-capsule-inset",
]

let wideQuery: MediaQueryList | null = null
let canMove = false
let safeTop = 0
let capsuleBottom = 0
let capsuleWidth = 0
let capsuleHeight = 30
/** 打开着的抽屉数 */
let drawers = 0
/** 胶囊正待在移过去的位置 */
let moved: { top: number; right: number } | null = null
let drawerActive = false
let restoringCapsule = false
let moveSeq = 0
let observedHeader: HTMLElement | null = null
let headerResizeObserver: ResizeObserver | null = null
let headerMutationObserver: MutationObserver | null = null
let syncRaf = 0

const rootStyle = () => document.documentElement.style

function syncOverlayTop() {
  const style = rootStyle()
  setCapsuleBottom(capsuleBottom)
  style.setProperty("--capsule-reserve", `${getCapsuleReserve()}px`)
  style.setProperty("--overlay-top", `${Math.max(safeTop, capsuleBottom)}px`)
}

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
  const fallback = safeTop + DRAWER_TOP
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
  const capH = capsuleHeight > 0 ? capsuleHeight : 30
  const top = Math.round(
    rect.top + borderTop + padTop + (contentHeight - capH) / 2,
  )
  return Math.max(safeTop + 8, top)
}

function scheduleCapsuleSync() {
  if (syncRaf) return
  syncRaf = window.requestAnimationFrame(() => {
    syncRaf = 0
    syncCapsule(true)
  })
}

function stopObservingDrawerHeader() {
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

function ensureObservingDrawerHeader() {
  if (drawers <= 0 || !wideQuery?.matches) {
    stopObservingDrawerHeader()
    return
  }
  const activeHeader = findActiveDrawerHeader()
  if (activeHeader !== observedHeader) {
    headerResizeObserver?.disconnect()
    observedHeader = activeHeader
    if (activeHeader && typeof ResizeObserver !== "undefined") {
      headerResizeObserver = new ResizeObserver(scheduleCapsuleSync)
      headerResizeObserver.observe(activeHeader)
    }
  }
  if (!headerMutationObserver && typeof MutationObserver !== "undefined") {
    headerMutationObserver = new MutationObserver(scheduleCapsuleSync)
    headerMutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state", "class"],
    })
  }
}

/** 宽屏开着抽屉时胶囊移到抽屉标题行，否则回默认位置；DooTask 不支持移胶囊时抽屉和别的页面一样用默认位置 */
function syncCapsule(allowFallback = true) {
  const wantActive = drawers > 0 && Boolean(wideQuery?.matches)
  if (!wantActive) {
    stopObservingDrawerHeader()
  } else {
    ensureObservingDrawerHeader()
  }
  if (!canMove || !capsuleWidth) {
    drawerActive = false
    return
  }
  const style = rootStyle()
  const drawerTop = safeTop + DRAWER_TOP
  style.setProperty("--drawer-capsule-top", `${drawerTop}px`)
  style.setProperty("--drawer-capsule-inset", `${DRAWER_RIGHT + capsuleWidth + CAPSULE_GAP}px`)

  if (wantActive) {
    drawerActive = true
    restoringCapsule = false
    const measuredTop = measureDrawerCapsuleTop(allowFallback)
    if (measuredTop === null) return
    const want = { top: measuredTop, right: DRAWER_RIGHT }
    if (moved && want.top === moved.top && want.right === moved.right) return
    moved = want
    const seq = ++moveSeq
    setCapsulePosition(want)
      .then((rect) => {
        if (seq !== moveSeq) return
        if (rect && typeof rect === "object") {
          const w = Math.max(0, Number(rect.width) || 0)
          const h = Math.max(0, Number(rect.height) || 0)
          const t = Math.max(0, Number(rect.top) || 0)
          if (h > 0) capsuleHeight = h
          if (w > 0) capsuleWidth = w
          capsuleBottom = w > 0 ? t + h : 0
          syncOverlayTop()
        }
      })
      .catch(() => {})
    return
  }

  if (drawerActive || moved) {
    drawerActive = false
    moved = null
    restoringCapsule = true
    const seq = ++moveSeq
    setCapsulePosition(null)
      .then((rect) => {
        if (seq !== moveSeq) return
        restoringCapsule = false
        if (rect && typeof rect === "object") {
          applyCapsule(rect)
        }
      })
      .catch(() => {
        if (seq === moveSeq) restoringCapsule = false
      })
  }
}

/** 页面顶栏的变量只跟默认位置，抽屉移走胶囊时不变，抽屉后面的页面不会跳；同时保持当前浮层避让边界实时更新 */
function applyCapsule(rect: Rect) {
  const width = Math.max(0, Number(rect.width) || 0)
  const height = Math.max(0, Number(rect.height) || 0)
  const top = Math.max(0, Number(rect.top) || 0)
  const right = Math.max(0, Number(rect.right) || 0)
  if (height > 0) capsuleHeight = height
  capsuleBottom = width > 0 ? top + height : 0
  if (drawerActive || restoringCapsule) {
    if (width > 0) capsuleWidth = width
    syncOverlayTop()
    return
  }
  capsuleWidth = width
  const style = rootStyle()
  if (width > 0) {
    style.setProperty("--capsule-top", `${top}px`)
    style.setProperty("--capsule-height", `${height}px`)
    style.setProperty("--capsule-right", `${right}px`)
    style.setProperty("--capsule-width", `${width}px`)
    style.setProperty("--capsule-inset", `${right + width + CAPSULE_GAP}px`)
  } else {
    CAPSULE_VARS.forEach(name => style.removeProperty(name))
    style.removeProperty("--capsule-width")
  }
  syncOverlayTop()
  syncCapsule()
}

function applySafeArea(area: SafeArea) {
  const top = Math.max(0, Number(area.top) || 0)
  const bottom = Math.max(0, Number(area.bottom) || 0)
  const style = rootStyle()
  safeTop = top
  style.setProperty("--safe-top", `${top}px`)
  style.setProperty("--safe-bottom", `${bottom}px`)
  style.setProperty("--safe-area-top", `${top}px`)
  style.setProperty("--safe-area-bottom", `${bottom}px`)
  setSafeInsets({ top, bottom })
  syncOverlayTop()
  syncCapsule()
}

/** 在 DooTask 里时调用：取一次胶囊、安全区并跟随变化；返回取消函数 */
export async function connectHostLayout(): Promise<() => void> {
  const [area, rect, movable] = await Promise.all([getSafeArea(), getCapsuleRect(), isSupported("setCapsulePosition")])
  wideQuery = window.matchMedia(WIDE_QUERY)
  const handleWideChange = () => syncCapsule(true)
  canMove = movable
  applySafeArea(area)
  applyCapsule(rect)
  const offs = [onSafeAreaChange(applySafeArea), onCapsuleChange(applyCapsule)]
  wideQuery.addEventListener("change", handleWideChange)
  return () => {
    stopObservingDrawerHeader()
    offs.forEach(off => off())
    wideQuery?.removeEventListener("change", handleWideChange)
    if (drawerActive || moved) {
      drawerActive = false
      moved = null
      restoringCapsule = false
      moveSeq += 1
      setCapsulePosition(null).catch(() => {})
    }
  }
}

/** 抽屉打开时调用，返回关闭时调用的函数：宽屏把胶囊移到抽屉标题行，最后一个抽屉关掉时移回来 */
export function holdDrawerCapsule(): () => void {
  drawers += 1
  syncCapsule(false)
  scheduleCapsuleSync()
  let released = false
  return () => {
    if (released) return
    released = true
    drawers = Math.max(0, drawers - 1)
    syncCapsule(true)
  }
}
