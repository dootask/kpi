"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import {
  ClipboardList,
  FileText,
  BarChart3,
  Home,
  Menu,
  X,
  HelpCircle,
  MessageSquare,
  Database,
  Scale,
  DatabaseZap,
} from "lucide-react"
import { useEffect, useMemo } from "react"
import { useAuth } from "@/lib/auth-context"
import { Button } from "./ui/button"
import { useRouter } from "next/navigation"
import { Badge } from "./ui/badge"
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
            ...(currentUser?.migration_pending
              ? [{ name: PAGE_TITLES["/migration"], href: "/migration", icon: DatabaseZap }]
              : []),
            { name: PAGE_TITLES["/templates"], href: "/templates", icon: ClipboardList },
            { name: PAGE_TITLES["/performance-rules"], href: "/performance-rules", icon: Scale },
          ],
        },
        {
          category: "其他功能",
          items: [
            { name: PAGE_TITLES["/backup"], href: "/backup", icon: Database },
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
          items: [{ name: PAGE_TITLES["/help"], href: "/help", icon: HelpCircle }],
        },
      ]
    }

    return menus
  }, [isHR, unreadInvitations, unreadEvaluations, currentUser?.migration_pending])

  // 手机上菜单开着时，返回键、侧滑、Esc 先关菜单
  useBackLayer(isMobileMenuOpen, () => setIsMobileMenuOpen(false))

  // 点击导航项时关闭移动端菜单
  const handleNavClick = () => {
    setIsMobileMenuOpen(false)
  }

  // 监听用户角色变化
  useEffect(() => {
    if (isHR) return

    if (!["/evaluations", "/invitations", "/help", "/status"].includes(pathname)) {
      router.push("/evaluations")
    }
  }, [isHR, router, pathname])

  // 监听屏幕尺寸变化，在桌面端自动关闭移动菜单
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 768) {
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
        <div className="fixed inset-0 bg-mask z-10 md:hidden" onClick={() => setIsMobileMenuOpen(false)} />
      )}

      {/* 侧边栏：电脑上不加底色、不放个人信息，和 DooTask 其他应用一样只是应用名 + 菜单；手机上是滑出的菜单 */}
      <div
        className={cn(
          "fixed inset-y-0 left-0 z-20 flex h-screen w-64 transform flex-col bg-sidebar pt-[var(--safe-area-top)] pb-[var(--safe-area-bottom)] transition-transform duration-300 ease-in-out max-md:shadow-overlay md:static md:h-full md:w-56 md:shrink-0 md:transform-none md:bg-transparent md:pt-0",
          isMobileMenuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        )}
      >
        {/* 电脑上应用名和胶囊同一条中线 */}
        <div className="flex shrink-0 items-start justify-between py-4 pr-2 pl-6 md:mt-[var(--capsule-top)] md:h-[var(--capsule-height)] md:items-center md:p-0 md:px-6">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h1 className="text-lg leading-8 font-semibold text-sidebar-foreground md:text-base">{APP_TITLE}</h1>
            {currentUser && (
              <div className="flex flex-col gap-0.5 md:hidden">
                <div className="flex min-w-0 items-center gap-2 text-sm text-text-2">
                  <span className="truncate">{currentUser.name}</span>
                  <span className="shrink-0">{getRoleBadge(currentUser.role)}</span>
                </div>
                {currentUser.department_names.length > 0 && (
                  <div className="truncate text-xs text-text-3">{currentUser.department_names.join("、")}</div>
                )}
              </div>
            )}
          </div>
          <Button variant="ghost" size="icon" onClick={() => setIsMobileMenuOpen(false)} className="md:hidden">
            <X className="text-text-2" />
          </Button>
        </div>

        {/* 导航菜单 - 可滚动区域 */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-1 md:pt-5">
          {navigation.map(section => (
            <div key={section.category}>
              {/* 分类标题 */}
              <div className="px-3 pb-1 text-xs text-text-3">{section.category}</div>

              {/* 分类下的菜单项 */}
              {section.items.map(item => {
                const isActive = pathname === item.href
                return (
                  <Link
                    key={item.name}
                    href={item.href}
                    onClick={handleNavClick}
                    className={cn(
                      "flex h-9 items-center justify-between rounded-lg px-3 text-sm transition-colors pointer-coarse:h-11",
                      isActive ? "bg-fill font-medium text-foreground" : "text-text-2 hover:bg-fill-hover"
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <item.icon className={cn("size-4", isActive && "text-primary-text")} />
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
    <div className="md:hidden flex-shrink-0 pt-[var(--capsule-top)] pb-[calc(var(--capsule-top)_-_var(--safe-area-top))]">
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
