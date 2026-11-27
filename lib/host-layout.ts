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
/** 宽屏抽屉标题行离上、离右的距离：胶囊移到这里，和抽屉标题同一条中线、右边和抽屉内容对齐 */
const DRAWER_TOP = 20
const DRAWER_RIGHT = 24
/** 抽屉标题行跟着移胶囊的屏宽，和 components/ui/sheet.tsx 的 md: 一致 */
const WIDE_QUERY = "(min-width: 48rem)"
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
let capsuleWidth = 0
/** 打开着的抽屉数 */
let drawers = 0
/** 胶囊正待在移过去的位置；DooTask 换打开方式、转屏时会自己作废，这时收到的别的位置就是默认位置 */
let moved: { top: number; right: number } | null = null

const rootStyle = () => document.documentElement.style

/** 宽屏开着抽屉时胶囊移到抽屉标题行，否则回默认位置；DooTask 不支持移胶囊时抽屉和别的页面一样用默认位置 */
function syncCapsule() {
  if (!canMove || !capsuleWidth) return
  const style = rootStyle()
  const drawerTop = safeTop + DRAWER_TOP
  style.setProperty("--drawer-capsule-top", `${drawerTop}px`)
  style.setProperty("--drawer-capsule-inset", `${DRAWER_RIGHT + capsuleWidth + CAPSULE_GAP}px`)
  const want = drawers > 0 && wideQuery?.matches ? { top: drawerTop, right: DRAWER_RIGHT } : null
  if (want?.top === moved?.top && want?.right === moved?.right) return
  moved = want
  setCapsulePosition(want).catch(() => {})
}

/** 页面顶栏的变量只跟默认位置，抽屉移走胶囊时不变，抽屉后面的页面不会跳 */
function applyCapsule(rect: Rect) {
  if (moved && rect.top === moved.top && rect.right === moved.right) return
  moved = null
  capsuleWidth = rect.width
  const style = rootStyle()
  if (rect.width > 0) {
    style.setProperty("--capsule-top", `${rect.top}px`)
    style.setProperty("--capsule-height", `${rect.height}px`)
    style.setProperty("--capsule-right", `${rect.right}px`)
    style.setProperty("--capsule-inset", `${rect.right + rect.width + CAPSULE_GAP}px`)
  } else {
    CAPSULE_VARS.forEach(name => style.removeProperty(name))
  }
  setCapsuleBottom(rect.width > 0 ? rect.top + rect.height : 0)
  style.setProperty("--capsule-reserve", `${getCapsuleReserve()}px`)
  syncCapsule()
}

function applySafeArea(area: SafeArea) {
  const top = Math.max(0, Number(area.top) || 0)
  const bottom = Math.max(0, Number(area.bottom) || 0)
  const style = rootStyle()
  safeTop = top
  style.setProperty("--safe-area-top", `${top}px`)
  style.setProperty("--safe-area-bottom", `${bottom}px`)
  setSafeInsets({ top, bottom })
  style.setProperty("--capsule-reserve", `${getCapsuleReserve()}px`)
  syncCapsule()
}

/** 在 DooTask 里时调用：取一次胶囊、安全区并跟随变化；返回取消函数 */
export async function connectHostLayout(): Promise<() => void> {
  const [area, rect, movable] = await Promise.all([getSafeArea(), getCapsuleRect(), isSupported("setCapsulePosition")])
  wideQuery = window.matchMedia(WIDE_QUERY)
  canMove = movable
  applySafeArea(area)
  applyCapsule(rect)
  const offs = [onSafeAreaChange(applySafeArea), onCapsuleChange(applyCapsule)]
  wideQuery.addEventListener("change", syncCapsule)
  return () => {
    offs.forEach(off => off())
    wideQuery?.removeEventListener("change", syncCapsule)
  }
}

/** 抽屉打开时调用，返回关闭时调用的函数：宽屏把胶囊移到抽屉标题行，最后一个抽屉关掉时移回来 */
export function holdDrawerCapsule(): () => void {
  drawers++
  syncCapsule()
  let released = false
  return () => {
    if (released) return
    released = true
    drawers--
    syncCapsule()
  }
}
