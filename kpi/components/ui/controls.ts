/**
 * 统一控件外观：柔和填充无边框风格，与旗舰应用视觉规范完全一致
 */

/** 输入框、选择框共用：柔和半透明填充无边框，focus 柔和品牌描边并转为卡片底 */
export const fieldBaseClass = [
  "rounded-xl border-[1.5px] border-transparent bg-[var(--fill)] text-[13px] text-foreground shadow-none outline-none",
  "transition-[border-color,background-color] duration-150 placeholder:text-text-4",
  "hover:border-input-border-hover focus-visible:border-input-border-focus focus-visible:bg-[var(--block)]",
  "disabled:cursor-not-allowed disabled:border-transparent disabled:bg-[var(--fill-subtle)] disabled:text-text-3",
  "aria-invalid:border-destructive",
  "max-md:text-base pointer-coarse:text-base",
].join(" ")

/** 单行控件高度和内边距 */
export const fieldSizeClass = "h-9 px-3 md:h-8 pointer-coarse:h-10"

/** 分段胶囊轨道（外轨 12px + p-0.5=2px -> 内项 10px 严格同心） */
export const segmentListClass =
  "kpi-no-scrollbar inline-flex items-center gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5"

/** 与分段切换同行的下拉触发器 */
export const segmentFieldClass = "data-[size=default]:h-8 max-md:data-[size=default]:h-9 rounded-full px-3"

/** 分段胶囊选项 */
export function segmentClass(active: boolean): string {
  return [
    "inline-flex h-[28px] shrink-0 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[13px] whitespace-nowrap transition-all duration-150",
    active
      ? "bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]"
      : "font-medium text-text-2 hover:text-foreground",
  ].join(" ")
}

/** 筛选胶囊按钮 */
export function pillClass(active: boolean): string {
  return [
    "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-60",
    active ? "bg-[var(--brand)] text-white" : "bg-[var(--fill)] text-text-2 kpi-hover-fill",
  ].join(" ")
}

/** 顶栏右侧主 CTA 胶囊按钮 */
export const primaryCtaClass =
  "inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-[13px] font-medium text-white whitespace-nowrap transition-colors kpi-hover-primary disabled:pointer-events-none disabled:opacity-50 md:h-8"

/** 顶栏右侧次级胶囊按钮 */
export const secondaryCtaClass =
  "inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--fill-button)] px-3 text-[13px] font-medium text-foreground whitespace-nowrap transition-colors hover:bg-[var(--fill-button-hover)] disabled:pointer-events-none disabled:opacity-50 md:h-8"
