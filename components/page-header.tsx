"use client"

import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { usePageTitle } from "@/lib/page-title"

/**
 * 页面头部：电脑上是页面名 + 右侧操作，和胶囊同一行；
 * 手机顶栏已显示页面名，这里只留操作（铺满一行），没有操作时整行不显示。
 */
export function PageHeader({ children }: { children?: ReactNode }) {
  const title = usePageTitle()
  return (
    <div className={cn("flex items-center gap-2", !children && "max-lg:hidden")}>
      <h1 className="min-w-0 flex-1 truncate text-lg leading-8 font-semibold text-foreground max-lg:hidden">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2 max-lg:w-full max-lg:*:flex-1">{children}</div>}
    </div>
  )
}
