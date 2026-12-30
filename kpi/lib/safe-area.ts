// 移动端安全区域（safe area）与主程序胶囊的共享状态（像素）。
//
// 布局让位走 CSS 变量 --safe-area-top/--safe-area-bottom/--capsule-*（见 app/globals.css，由 lib/host-layout.ts 写入）。
// 但 Radix 浮层的 collisionPadding 需要的是 JS 数值（不能读 CSS 变量），所以这里再镜像一份，
// 供 Select/Popover 等下拉避让用。

export interface SafeInsets {
  top: number
  bottom: number
}

let insets: SafeInsets = { top: 0, bottom: 0 }
// 胶囊下边离页面顶部的距离（含安全区），没有胶囊（非沉浸式、独立打开）为 0
let capsuleBottom = 0

export function setSafeInsets(next: SafeInsets) {
  insets = next
}

export function setCapsuleBottom(next: number) {
  capsuleBottom = next
}

// 顶部安全区之下被胶囊占去的高度，浮层、弹窗据此避开胶囊
export function getCapsuleReserve(): number {
  return Math.max(0, capsuleBottom - insets.top)
}

// Radix 浮层（Select/Popover）的默认碰撞内边距：让下拉不顶进刘海/胶囊、不压 Home 条。
// 左右留 8px 常规边距。
export function safeCollisionPadding() {
  return {
    top: Math.max(insets.top, capsuleBottom) + 8,
    bottom: insets.bottom + 8,
    left: 8,
    right: 8,
  }
}
