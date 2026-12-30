/**
 * 控件外观，对齐 DooTask 主程序的表单样式（同应用商店 internal/styles/controls.ts）：
 * 靠填充色块分层、不用边框；触屏（pointer-coarse）尺寸加大。圆角刻度：md = 8、lg = 10
 */

/** 输入框、选择框共用：灰色填充无边框，悬停浅主色描边，聚焦主色描边并转为表面色底 */
export const fieldBaseClass = [
  "rounded-md border border-transparent bg-fill text-sm text-foreground shadow-none outline-none",
  "transition-[border-color,background-color] duration-200 placeholder:text-text-4",
  "hover:border-input-border-hover focus-visible:border-input-border-focus focus-visible:bg-surface",
  "disabled:cursor-not-allowed disabled:border-transparent disabled:bg-fill-hover disabled:text-text-3",
  "aria-invalid:border-destructive",
  "pointer-coarse:rounded-lg pointer-coarse:text-base",
].join(" ")

/** 单行控件的高度和左右内边距：高 32，触屏高 40 */
export const fieldSizeClass = "h-8 px-2.5 pointer-coarse:h-10 pointer-coarse:px-3"

/** 分段切换的轨道：填充色块，高 36；窄屏铺满时调用方加 w-full */
export const segmentListClass = "flex h-9 w-max max-w-full gap-0.5 overflow-x-auto rounded-xl bg-fill p-[3px]"

/** 和分段切换放在同一行的选择框（SelectTrigger）：高度跟分段切换一致，也是 36 */
export const segmentFieldClass = "data-[size=default]:h-9 pointer-coarse:data-[size=default]:h-9"

/** 分段切换的选项：选中项是浮起的色块（浅色带轻投影，深色靠亮度） */
export function segmentClass(active: boolean): string {
  return [
    "flex shrink-0 items-center justify-center rounded-lg px-4 text-sm whitespace-nowrap transition-colors",
    active ? "bg-segment font-medium text-foreground shadow-segment" : "text-text-2 hover:text-foreground",
  ].join(" ")
}

/** 胶囊按钮（状态筛选等）：未选灰色填充，选中浅主色底 + 主色字 */
export function pillClass(active: boolean): string {
  return [
    "inline-flex h-7 items-center rounded-full px-3 text-sm whitespace-nowrap transition-colors disabled:opacity-60 pointer-coarse:h-8",
    active ? "bg-primary-soft font-medium text-primary-text" : "bg-fill text-text-2 hover:bg-fill-hover",
  ].join(" ")
}
