"use client"

import { useEffect, useMemo, useState, type RefCallback } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import {
  ChevronDown,
  ClipboardList,
  Database,
  DatabaseZap,
  HelpCircle,
  Scale,
  TrendingUp,
  type LucideIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useAuth } from "@/lib/auth-context"
import { useUnreadContext } from "@/lib/unread-context"
import { APP_TITLE, PAGE_TITLES } from "@/lib/page-title"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

interface NavTabItem {
  href: string
  label: string
  shortLabel?: string
  badge?: number
}

interface OverflowMenuItem {
  href: string
  label: string
  icon: LucideIcon
  highlight?: boolean
}

export function AppTopBar({ actionSlotRef }: { actionSlotRef: RefCallback<HTMLDivElement> }) {
  const { pathname: rawPathname } = useLocation()
  const pathname = rawPathname.replace(/\/+$/, "") || "/"
  const navigate = useNavigate()
  const { user: currentUser, isHR } = useAuth()
  const { unreadInvitations, unreadEvaluations } = useUnreadContext()
  const [desktopMoreOpen, setDesktopMoreOpen] = useState(false)
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)

  // 非 HR 用户访问管理路由时自动回到考核管理
  useEffect(() => {
    if (isHR) return
    if (!["/evaluations", "/invitations", "/help", "/status"].includes(pathname)) {
      navigate("/evaluations", { replace: true })
    }
  }, [isHR, navigate, pathname])

  const desktopTabs = useMemo<NavTabItem[]>(() => {
    if (isHR) {
      return [
        { href: "/", label: PAGE_TITLES["/"] },
        {
          href: "/evaluations",
          label: PAGE_TITLES["/evaluations"],
          badge: unreadEvaluations > 0 ? unreadEvaluations : undefined,
        },
        {
          href: "/invitations",
          label: PAGE_TITLES["/invitations"],
          badge: unreadInvitations > 0 ? unreadInvitations : undefined,
        },
        { href: "/statistics", label: PAGE_TITLES["/statistics"] },
        { href: "/templates", label: PAGE_TITLES["/templates"] },
      ]
    }
    return [
      {
        href: "/evaluations",
        label: PAGE_TITLES["/evaluations"],
        badge: unreadEvaluations > 0 ? unreadEvaluations : undefined,
      },
      {
        href: "/invitations",
        label: PAGE_TITLES["/invitations"],
        badge: unreadInvitations > 0 ? unreadInvitations : undefined,
      },
      { href: "/help", label: PAGE_TITLES["/help"] },
    ]
  }, [isHR, unreadEvaluations, unreadInvitations])

  const desktopMoreItems = useMemo<OverflowMenuItem[]>(() => {
    if (!isHR) return []
    return [
      ...(currentUser?.migration_pending
        ? [{ href: "/migration", label: PAGE_TITLES["/migration"], icon: DatabaseZap, highlight: true }]
        : []),
      { href: "/performance-rules", label: PAGE_TITLES["/performance-rules"], icon: Scale },
      { href: "/backup", label: PAGE_TITLES["/backup"], icon: Database },
      { href: "/help", label: PAGE_TITLES["/help"], icon: HelpCircle },
    ]
  }, [isHR, currentUser?.migration_pending])

  const mobileTabs = useMemo<NavTabItem[]>(() => {
    if (isHR) {
      return [
        { href: "/", label: PAGE_TITLES["/"], shortLabel: "概览" },
        {
          href: "/evaluations",
          label: PAGE_TITLES["/evaluations"],
          shortLabel: "考核",
          badge: unreadEvaluations > 0 ? unreadEvaluations : undefined,
        },
        {
          href: "/invitations",
          label: PAGE_TITLES["/invitations"],
          shortLabel: "邀请",
          badge: unreadInvitations > 0 ? unreadInvitations : undefined,
        },
        { href: "/statistics", label: PAGE_TITLES["/statistics"], shortLabel: "统计" },
      ]
    }
    return [
      {
        href: "/evaluations",
        label: PAGE_TITLES["/evaluations"],
        badge: unreadEvaluations > 0 ? unreadEvaluations : undefined,
      },
      {
        href: "/invitations",
        label: PAGE_TITLES["/invitations"],
        badge: unreadInvitations > 0 ? unreadInvitations : undefined,
      },
      { href: "/help", label: PAGE_TITLES["/help"] },
    ]
  }, [isHR, unreadEvaluations, unreadInvitations])

  const mobileMoreItems = useMemo<OverflowMenuItem[]>(() => {
    if (!isHR) return []
    return [
      { href: "/templates", label: PAGE_TITLES["/templates"], icon: ClipboardList },
      { href: "/performance-rules", label: PAGE_TITLES["/performance-rules"], icon: Scale },
      ...(currentUser?.migration_pending
        ? [{ href: "/migration", label: PAGE_TITLES["/migration"], icon: DatabaseZap, highlight: true }]
        : []),
      { href: "/backup", label: PAGE_TITLES["/backup"], icon: Database },
      { href: "/help", label: PAGE_TITLES["/help"], icon: HelpCircle },
    ]
  }, [isHR, currentUser?.migration_pending])

  const activeDesktopMore = desktopMoreItems.find(item => item.href === pathname)
  const activeMobileMore = mobileMoreItems.find(item => item.href === pathname)

  return (
    <>
      {/* 通透无底边顶栏：28x28 翡翠绿图标盒 + 15px 标题 + 桌面端分段胶囊轨 + 右侧主 CTA */}
      <header className="kpi-header flex shrink-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Link to={isHR ? "/" : "/evaluations"} className="flex min-w-0 shrink-0 items-center gap-2">
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs"
              style={{ backgroundColor: "#10B981" }}
            >
              <TrendingUp className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">{APP_TITLE}</h1>
          </Link>

          {/* 桌面端（md+）一级分段胶囊轨 */}
          <nav
            aria-label="主导航"
            className="hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {desktopTabs.map(item => {
              const active = pathname === item.href
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  className={cn(
                    "inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-all duration-150",
                    active
                      ? "bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]"
                      : "font-medium text-text-2 hover:text-foreground"
                  )}
                >
                  <span>{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none text-[var(--danger-text)] tabular-nums">
                      <span>{item.badge > 99 ? "99+" : item.badge}</span>
                    </span>
                  )}
                </Link>
              )
            })}

            {desktopMoreItems.length > 0 && (
              <Popover open={desktopMoreOpen} onOpenChange={setDesktopMoreOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      "inline-flex h-[28px] items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-all duration-150",
                      activeDesktopMore
                        ? "bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]"
                        : "font-medium text-text-2 hover:text-foreground"
                    )}
                  >
                    <span>{activeDesktopMore ? activeDesktopMore.label : "更多"}</span>
                    {!activeDesktopMore && currentUser?.migration_pending && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--warning)]" />
                    )}
                    <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-44 rounded-2xl p-1.5">
                  <div className="flex flex-col gap-0.5">
                    {desktopMoreItems.map(item => {
                      const active = pathname === item.href
                      return (
                        <Link
                          key={item.href}
                          to={item.href}
                          onClick={() => setDesktopMoreOpen(false)}
                          className={cn(
                            "flex h-9 items-center gap-2.5 rounded-xl px-3 text-[13px] transition-colors",
                            active
                              ? "bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]"
                              : "font-medium text-text-2 hover:bg-[var(--fill)] hover:text-foreground"
                          )}
                        >
                          <item.icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                          {item.highlight && (
                            <span className="ml-auto h-2 w-2 rounded-full bg-[var(--warning)]" />
                          )}
                        </Link>
                      )
                    })}
                  </div>
                </PopoverContent>
              </Popover>
            )}
          </nav>
        </div>

        {/* 右侧主 CTA 插槽（由各页面通过 PageHeader 注入，自动避让右上角胶囊安全区） */}
        <div ref={actionSlotRef} className="flex shrink-0 items-center gap-2 empty:hidden" />
      </header>

      {/* 移动端（<md）顶栏下方独立一行分段胶囊轨 */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <nav aria-label="主导航" className="flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
          {mobileTabs.map(item => {
            const active = pathname === item.href
            return (
              <Link
                key={item.href}
                to={item.href}
                className={cn(
                  "inline-flex h-[28px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-all duration-150",
                  active
                    ? "bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]"
                    : "font-medium text-text-2"
                )}
              >
                <span className="truncate">{item.shortLabel ?? item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none text-[var(--danger-text)] tabular-nums">
                    <span>{item.badge > 99 ? "99+" : item.badge}</span>
                  </span>
                )}
              </Link>
            )
          })}

          {mobileMoreItems.length > 0 && (
            <Popover open={mobileMoreOpen} onOpenChange={setMobileMoreOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "inline-flex h-[28px] flex-1 items-center justify-center gap-0.5 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-all duration-150",
                    activeMobileMore
                      ? "bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]"
                      : "font-medium text-text-2"
                  )}
                >
                  <span className="truncate">{activeMobileMore ? activeMobileMore.label.slice(0, 2) : "更多"}</span>
                  {!activeMobileMore && currentUser?.migration_pending && (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--warning)]" />
                  )}
                  <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-44 rounded-2xl p-1.5">
                <div className="flex flex-col gap-0.5">
                  {mobileMoreItems.map(item => {
                    const active = pathname === item.href
                    return (
                      <Link
                        key={item.href}
                        to={item.href}
                        onClick={() => setMobileMoreOpen(false)}
                        className={cn(
                          "flex h-10 items-center gap-2.5 rounded-xl px-3 text-[13px] transition-colors",
                          active
                            ? "bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]"
                            : "font-medium text-text-2 hover:bg-[var(--fill)] hover:text-foreground"
                        )}
                      >
                        <item.icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                        {item.highlight && (
                          <span className="ml-auto h-2 w-2 rounded-full bg-[var(--warning)]" />
                        )}
                      </Link>
                    )
                  })}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </nav>
      </div>
    </>
  )
}
