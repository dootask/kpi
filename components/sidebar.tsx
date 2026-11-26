"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import {
  Users,
  Building,
  ClipboardList,
  FileText,
  BarChart3,
  Settings,
  Home,
  Menu,
  X,
  HelpCircle,
  MessageSquare,
  Database,
  Scale,
} from "lucide-react"
import { useEffect, useMemo } from "react"
import { useAuth } from "@/lib/auth-context"
import { Button } from "./ui/button"
import { useRouter } from "next/navigation"
import { Badge } from "./ui/badge"
import { useDootaskContext } from "@/lib/dootask-context"
import { useUnreadContext } from "@/lib/unread-context"
import { useBackLayer } from "@/lib/back-intercept"
import { APP_TITLE, PAGE_TITLES, usePageTitle } from "@/lib/page-title"

interface SidebarProps {
  isMobileMenuOpen: boolean
  setIsMobileMenuOpen: (open: boolean) => void
}

export function Sidebar({ isMobileMenuOpen, setIsMobileMenuOpen }: SidebarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const { user: currentUser, isHR } = useAuth()
  const { isDootask } = useDootaskContext()
  const { unreadInvitations, unreadEvaluations } = useUnreadContext()

  // 根据用户角色生成角色徽章
  const getRoleBadge = (role: string) => {
    switch (role) {
      case "hr":
        return <Badge variant="destructive">HR</Badge>
      case "manager":
        return <Badge variant="default">主管</Badge>
    }
  }

  // 根据用户角色动态生成导航菜单
  const navigation = useMemo(() => {
    let menus = []
    if (isHR) {
      menus = [
        {
          category: "核心功能",
          items: [
            { name: PAGE_TITLES["/"], href: "/", icon: Home },
            {
              name: PAGE_TITLES["/evaluations"],
              href: "/evaluations",
              icon: FileText,
              badge: unreadEvaluations > 0 ? unreadEvaluations : undefined,
            },
            {
              name: PAGE_TITLES["/invitations"],
              href: "/invitations",
              icon: MessageSquare,
              badge: unreadInvitations > 0 ? unreadInvitations : undefined,
            },
            { name: PAGE_TITLES["/statistics"], href: "/statistics", icon: BarChart3 },
          ],
        },
        {
          category: "管理功能",
          items: [
            { name: PAGE_TITLES["/departments"], href: "/departments", icon: Building },
            { name: PAGE_TITLES["/employees"], href: "/employees", icon: Users },
            { name: PAGE_TITLES["/templates"], href: "/templates", icon: ClipboardList },
            { name: PAGE_TITLES["/performance-rules"], href: "/performance-rules", icon: Scale },
          ],
        },
        {
          category: "其他功能",
          items: [
            { name: PAGE_TITLES["/backup"], href: "/backup", icon: Database },
            { name: PAGE_TITLES["/settings"], href: "/settings", icon: Settings, hidden: isDootask },
            { name: PAGE_TITLES["/help"], href: "/help", icon: HelpCircle },
          ],
        },
      ]
    } else {
      menus = [
        {
          category: "我的功能",
          items: [
            {
              name: PAGE_TITLES["/evaluations"],
              href: "/evaluations",
              icon: FileText,
              badge: unreadEvaluations > 0 ? unreadEvaluations : undefined,
            },
            {
              name: PAGE_TITLES["/invitations"],
              href: "/invitations",
              icon: MessageSquare,
              badge: unreadInvitations > 0 ? unreadInvitations : undefined,
            },
          ],
        },
        {
          category: "系统功能",
          items: [
            { name: PAGE_TITLES["/settings"], href: "/settings", icon: Settings },
            { name: PAGE_TITLES["/help"], href: "/help", icon: HelpCircle },
          ],
        },
      ]
    }

    return menus
      .map(menu => ({
        ...menu,
        items: menu.items.filter(item => !("hidden" in item && item.hidden)),
      }))
      .filter(menu => menu.items.length > 0)
  }, [isHR, isDootask, unreadInvitations, unreadEvaluations])

  // 手机上菜单开着时，返回键、侧滑、Esc 先关菜单
  useBackLayer(isMobileMenuOpen, () => setIsMobileMenuOpen(false))

  // 点击导航项时关闭移动端菜单
  const handleNavClick = () => {
    setIsMobileMenuOpen(false)
  }

  // 监听用户角色变化
  useEffect(() => {
    if (isHR) return

    if (!["/evaluations", "/invitations", "/settings", "/help", "/status"].includes(pathname)) {
      router.push("/evaluations")
    }
  }, [isHR, router, pathname])

  // 监听屏幕尺寸变化，在桌面端自动关闭移动菜单
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setIsMobileMenuOpen(false)
      }
    }

    window.addEventListener("resize", handleResize)
    return () => window.removeEventListener("resize", handleResize)
  }, [setIsMobileMenuOpen])

  return (
    <>
      {/* 移动端遮罩层 */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 bg-mask z-10 lg:hidden" onClick={() => setIsMobileMenuOpen(false)} />
      )}

      {/* 侧边栏 */}
      <div
        className={cn(
          "fixed lg:static inset-y-0 left-0 z-20 w-64 h-screen lg:h-full bg-sidebar max-lg:shadow-overlay transform transition-transform duration-300 ease-in-out lg:transform-none flex flex-col pt-[var(--safe-area-top)] lg:pt-0 pb-[var(--safe-area-bottom)]",
          isMobileMenuOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        )}
      >
        {/* 头部 - 移动端显示关闭按钮 */}
        {/* 电脑上标题和胶囊同一条中线 */}
        <div className="flex items-start justify-between pl-6 pr-2 lg:pr-6 py-4 lg:pt-[var(--capsule-top)] lg:justify-start flex-shrink-0">
          <div className="flex flex-col gap-0.5">
            <h1 className="text-lg leading-8 font-semibold text-sidebar-foreground">{APP_TITLE}</h1>
            {currentUser && (
              <div className="text-sm text-text-2 flex items-center gap-2">
                <div>{[currentUser.name, currentUser.department?.name].filter(Boolean).join(" - ")}</div>
                <div>{getRoleBadge(currentUser.role)}</div>
              </div>
            )}
          </div>
          <Button variant="ghost" size="icon" onClick={() => setIsMobileMenuOpen(false)} className="lg:hidden">
            <X className="text-text-2" />
          </Button>
        </div>

        {/* 导航菜单 - 可滚动区域 */}
        <nav className="flex-1 overflow-y-auto py-1 px-3">
          {navigation.map(section => (
            <div key={section.category} className="mb-3">
              {/* 分类标题 */}
              <div className="px-3 pt-2 pb-1 text-xs text-text-3">{section.category}</div>

              {/* 分类下的菜单项 */}
              {section.items.map(item => {
                const isActive = pathname === item.href
                return (
                  <Link
                    key={item.name}
                    href={item.href}
                    onClick={handleNavClick}
                    className={cn(
                      "flex items-center justify-between h-9 px-3 rounded-lg text-sm transition-colors pointer-coarse:h-11",
                      isActive
                        ? "bg-primary-soft text-primary-text font-medium"
                        : "text-text-2 hover:bg-fill-hover hover:text-foreground"
                    )}
                  >
                    <div className="flex items-center">
                      <item.icon className="size-4 mr-3" />
                      {item.name}
                    </div>
                    {"badge" in item && item.badge && (
                      <span className="ml-2 min-w-5 h-5 px-1.5 flex items-center justify-center rounded-full bg-destructive text-destructive-foreground text-xs tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>
      </div>
    </>
  )
}

// 移动端头部：显示当前页面名（正文不再重复标题），和胶囊同一条中线，上下留空一致，右边让开胶囊（app/globals.css 的 .app-header-bar）
export function MobileHeader({ onMenuClick }: { onMenuClick: () => void }) {
  const { unreadEvaluations, unreadInvitations } = useUnreadContext()
  const unread = unreadEvaluations + unreadInvitations
  const title = usePageTitle()
  return (
    <div className="lg:hidden flex-shrink-0 pt-[var(--capsule-top)] pb-[calc(var(--capsule-top)_-_var(--safe-area-top))]">
      <div className="app-header-bar flex min-h-[var(--capsule-height)] items-center gap-1">
        <Button variant="ghost" size="icon" onClick={onMenuClick} className="relative -ml-2" aria-label="菜单">
          <Menu className="size-5 text-text-2" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 flex items-center justify-center rounded-full bg-destructive text-destructive-foreground text-[11px] leading-none tabular-nums">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
        <h1 className="truncate text-base font-semibold">{title}</h1>
      </div>
    </div>
  )
}
