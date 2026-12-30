/**
 * 应用内「可关闭浮层」的原生返回（配合 @dootask/tools 的 onNativeBack）。
 *
 * 原生返回（返回键、侧滑、电脑上按 Esc）默认收起应用；开着浮层或在子页面时登记 onNativeBack，返回改为一层层退：
 *   - 页面上开着 Radix / vaul 弹层（下拉、日期选择、弹窗、抽屉）时，模拟 Esc 关掉最上面那个；
 *   - 没有弹层时调栈顶：浮层、子页面用 useBackLayer 把自己的关闭（返回上一级）函数压栈；
 *   - 都关完后注销，恢复默认。
 * 电脑上按 Esc（source=escape）只关浮层，不退子页面（子页面用 useBackLayer 时传 { escape: false }）；
 * 窗口模式下子页面不算浮层，没开浮层时 Esc 交给 DooTask 收起窗口。
 *
 * components/providers/DooTaskBridge 握手就绪后用 connectBackLayers 接到 SDK。
 */
import { useEffect, useRef } from "react"

type CloseFn = () => void

/** 返回从哪来：escape 是电脑上按 Esc，back 是返回键、侧滑等；旧版 SDK 不带，按 back 算 */
type BackEvent = { source?: "escape" | "back" } | undefined

interface BackLayer {
  close: CloseFn
  /** 按 Esc 时是否也退这一层 */
  escape: boolean
}

const stack: Array<BackLayer> = []
/** 是否以窗口打开（只在电脑上）：这时只有按 Esc 也退的层才拦返回 */
let windowed = false
/** 栈变化时重新判断要不要登记 */
let syncRegistration: (() => void) | null = null

/** 注册一个浮层的关闭函数（压栈），返回注销函数（出栈）。 */
export function pushBackLayer(close: CloseFn, escape = true): () => void {
  const layer = { close, escape }
  stack.push(layer)
  syncRegistration?.()
  return () => {
    const i = stack.lastIndexOf(layer)
    if (i >= 0) stack.splice(i, 1)
    syncRegistration?.()
  }
}

/** 打开着的 Radix 弹层：弹窗、抽屉、下拉选择、菜单、气泡（Popover、日期选择） */
const OPEN_LAYER = [
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  '[role="listbox"][data-state="open"]',
  '[role="menu"][data-state="open"]',
  "[data-radix-popper-content-wrapper]",
].join(",")

/** 要拦返回的层 */
function backLayers(): Array<BackLayer> {
  return windowed ? stack.filter(l => l.escape) : stack
}

function hasLayer(): boolean {
  return backLayers().length > 0 || document.querySelector(OPEN_LAYER) !== null
}

/** 处理一次返回：有弹层时发一次 Esc（Radix 的 DismissableLayer 只关最上层），没有弹层或没人处理时调栈顶 */
function closeTopLayer(event: BackEvent): void {
  if (document.querySelector(OPEN_LAYER)) {
    const target = document.activeElement ?? document.body
    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true,
    })
    target.dispatchEvent(event)
    const handled = event.defaultPrevented
    // 这次 Esc 是自己发的，不再转给 DooTask（SDK 只转没处理的 Esc）
    event.preventDefault()
    if (handled) return
  }
  const top = backLayers().at(-1)
  if (top && (top.escape || event?.source !== "escape")) top.close()
}

interface BackSdk {
  onNativeBack: (cb: (event?: BackEvent) => void) => () => void
  getPresentation: () => Promise<"page" | "window">
  onPresentationChange: (cb: (p: "page" | "window") => void) => () => void
}

/** 有浮层时登记 onNativeBack，全关后注销；返回取消函数 */
export function connectBackLayers(sdk: BackSdk): () => void {
  let off: (() => void) | null = null
  const sync = () => {
    const open = hasLayer()
    if (open && !off) {
      off = sdk.onNativeBack(closeTopLayer)
    } else if (!open && off) {
      off()
      off = null
    }
  }
  const observer = new MutationObserver(sync)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-state"],
  })
  syncRegistration = sync
  const setPresentation = (p: "page" | "window") => {
    windowed = p === "window"
    sync()
  }
  const offPresentation = sdk.onPresentationChange(setPresentation)
  sdk
    .getPresentation()
    .then(setPresentation)
    .catch(() => {
      /* 旧版 DooTask 没有窗口模式，按整页算 */
    })
  sync()
  return () => {
    offPresentation()
    observer.disconnect()
    if (syncRegistration === sync) syncRegistration = null
    off?.()
  }
}

/**
 * React hook：active 为真时把 close 注册进返回栈，active 变假或组件卸载时注销。
 * close 经 ref 取最新，避免闭包过期；仅 active 变化才重订阅。
 *
 * 用法（浮层组件内）：useBackLayer(open, () => setOpen(false))
 * 子页面传 { escape: false }：返回键、侧滑回上一级，电脑上按 Esc 不退页面
 */
export function useBackLayer(active: boolean, close: CloseFn, { escape = true }: { escape?: boolean } = {}): void {
  const ref = useRef(close)
  useEffect(() => {
    ref.current = close
  })
  useEffect(() => {
    if (!active) return
    return pushBackLayer(() => ref.current(), escape)
  }, [active, escape])
}
