"use client"

import { usePathname } from "next/navigation"

/** 各页面名称：侧栏菜单、手机顶栏、电脑页面标题共用 */
export const PAGE_TITLES: Record<string, string> = {
  "/": "仪表板",
  "/evaluations": "考核管理",
  "/invitations": "邀请评分",
  "/statistics": "统计分析",
  "/departments": "部门管理",
  "/employees": "员工管理",
  "/templates": "KPI模板",
  "/performance-rules": "绩效规则",
  "/backup": "备份还原",
  "/settings": "系统设置",
  "/help": "帮助中心",
  "/status": "实时通知测试",
}

export const APP_TITLE = "KPI考核系统"

/** 当前页面名称，没登记的页面用系统名 */
export function usePageTitle(): string {
  const pathname = usePathname()
  return PAGE_TITLES[pathname.replace(/\/+$/, "") || "/"] ?? APP_TITLE
}
