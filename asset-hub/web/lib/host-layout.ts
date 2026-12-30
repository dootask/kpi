// 胶囊、安全区跟随 DooTask：写成根元素上的 CSS 变量（app/globals.css），并镜像给浮层避让（lib/safe-area）。
// - --capsule-top（含安全区）/ --capsule-height：顶栏、页面首行和胶囊同一条中线
// - --capsule-right / --capsule-inset：左右边距、右边让开胶囊
// - --safe-area-top / --safe-area-bottom：上下安全区；--capsule-reserve：安全区之下被胶囊占去的高度
// 没有胶囊（独立打开）时去掉胶囊变量，按 globals.css 的默认值排。

import { getCapsuleRect, getSafeArea, onCapsuleChange, onSafeAreaChange } from "@dootask/tools"
import type { Rect, SafeArea } from "@dootask/tools"
import { getCapsuleReserve, setCapsuleBottom, setSafeInsets } from "./safe-area"

/** 内容和胶囊之间留的距离 */
const CAPSULE_GAP = 12
const CAPSULE_VARS = ["--capsule-top", "--capsule-height", "--capsule-right", "--capsule-inset"]

const rootStyle = () => document.documentElement.style

function applyCapsule(rect: Rect) {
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
}

function applySafeArea(area: SafeArea) {
  const top = Math.max(0, Number(area.top) || 0)
  const bottom = Math.max(0, Number(area.bottom) || 0)
  const style = rootStyle()
  style.setProperty("--safe-area-top", `${top}px`)
  style.setProperty("--safe-area-bottom", `${bottom}px`)
  setSafeInsets({ top, bottom })
  style.setProperty("--capsule-reserve", `${getCapsuleReserve()}px`)
}

/** 在 DooTask 里时调用：取一次胶囊、安全区并跟随变化；返回取消函数 */
export async function connectHostLayout(): Promise<() => void> {
  const [area, rect] = await Promise.all([getSafeArea(), getCapsuleRect()])
  applySafeArea(area)
  applyCapsule(rect)
  const offs = [onSafeAreaChange(applySafeArea), onCapsuleChange(applyCapsule)]
  return () => offs.forEach(off => off())
}
