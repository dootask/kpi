/**
 * 控件外观：柔和填充无边框分层风格，聚焦柔和品牌描边并转为表面色底；触屏（pointer-coarse）尺寸加大。
 */

/** 输入框、选择框共用：柔和填充无边框，悬停浅主色描边，聚焦主色描边并转为卡片底 */
export const fieldBaseClass = [
  'rounded-xl border-[1.5px] border-transparent bg-fill text-sm text-foreground shadow-none outline-none',
  'transition-[border-color,background-color] duration-150 placeholder:text-text-3',
  'hover:border-input-border-hover focus-visible:border-input-border-focus focus-visible:bg-block',
  'disabled:cursor-not-allowed disabled:border-transparent disabled:bg-fill-subtle disabled:text-text-3',
  'aria-invalid:border-destructive',
  'pointer-coarse:text-base',
].join(' ')

/** 单行控件的高度：桌面高 36（h-9）/ 紧凑 h-8，触屏高 40 */
export const fieldHeightClass = 'h-9 md:h-8 pointer-coarse:h-10'

/** 单行控件的高度和左右内边距 */
export const fieldSizeClass = `${fieldHeightClass} px-3`

/** 分段切换的轨道：填充色块（12px 外框 + 2px 内边距 配 10px 内项严丝合缝同心圆角） */
export const segmentListClass =
  'flex h-9 w-max max-w-full gap-0.5 overflow-x-auto rounded-[12px] bg-fill p-0.5'

/** 分段切换的选项：选中项是浮起的色块（浅色带轻投影，深色靠亮度） */
export function segmentClass(active: boolean): string {
  return [
    'flex shrink-0 items-center justify-center rounded-[10px] px-3.5 text-[13px] whitespace-nowrap transition-colors',
    active
      ? 'bg-segment font-semibold text-foreground shadow-segment'
      : 'font-medium text-text-2 hover:text-foreground',
  ].join(' ')
}

/** 胶囊按钮（状态筛选等）：未选柔和填充，选中品牌色或浅主色 */
export function pillClass(active: boolean): string {
  return [
    'inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-60 pointer-coarse:h-9',
    active
      ? 'bg-brand text-white'
      : 'bg-fill text-text-2 hover:bg-fill-hover hover:text-foreground',
  ].join(' ')
}
