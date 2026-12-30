"use client"

import type { ReactNode } from "react"
import { createPortal } from "react-dom"
import { useLayoutContext } from "@/lib/layout-context"

/**
 * 顶栏右侧主操作插槽：将页面主 CTA 按钮通过 Portal 注入通透顶栏右侧，
 * 自动对齐宿主右上角胶囊高度与安全区避让。无操作时不占位。
 */
export function PageHeader({ children }: { children?: ReactNode }) {
  const { headerActionEl } = useLayoutContext()
  if (!children || !headerActionEl) return null
  return createPortal(<>{children}</>, headerActionEl)
}
