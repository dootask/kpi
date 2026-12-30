/**
 * 控件外观（25 款旗舰应用统一规范）：
 * 柔和填充无边框，focus 柔和主色描边并切表面底；触屏（pointer-coarse）尺寸加大。
 */

/** 输入框、选择框共用：柔和填充无边框，悬停浅主色描边，聚焦主色描边并转为表面色底 */
export const fieldBaseClass = [
  'rounded-xl border-[1.5px] border-transparent bg-[var(--fill)] text-sm text-foreground shadow-none outline-none',
  'transition-[border-color,background-color] duration-150 placeholder:text-[var(--text-4)]',
  'hover:border-[var(--input-border-hover)] focus-visible:border-[var(--input-border-focus)] focus-visible:bg-[var(--block)]',
  'disabled:cursor-not-allowed disabled:border-transparent disabled:opacity-60',
  'aria-invalid:border-destructive',
  'pointer-coarse:text-base',
].join(' ')

/** 单行控件的高度：桌面 32，移动 36，触屏 40 */
export const fieldHeightClass = 'h-9 md:h-8 pointer-coarse:h-10'

/** 单行控件的高度和左右内边距 */
export const fieldSizeClass = `${fieldHeightClass} px-3`

/** 分段切换的轨道：同心圆角（外轨 12px - p-0.5 2px = 内项 10px） */
export const segmentListClass =
  'inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5'

/** 分段切换的选项：选中项是浮起的色块 */
export function segmentClass(active: boolean): string {
  return [
    'inline-flex h-[28px] shrink-0 items-center justify-center rounded-[10px] px-3 text-[13px] whitespace-nowrap transition-colors duration-150',
    active
      ? 'bg-[var(--segment)] font-semibold text-foreground shadow-segment'
      : 'font-medium text-[var(--text-2)] hover:text-foreground',
  ].join(' ')
}

/** 筛选胶囊按钮：未选填充色块，选中品牌主色胶囊 */
export function pillClass(active: boolean): string {
  return [
    'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors duration-150 disabled:opacity-60',
    active
      ? 'bg-[var(--brand)] text-white'
      : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]',
  ].join(' ')
}
