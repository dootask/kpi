"use client";

import Link from "@/lib/compat/link";
import { usePathname } from "@/lib/compat/navigation";
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "@/lib/compat/i18n";
import {
  Boxes,
  ChevronLeft,
  ClipboardCheck,
  HelpCircle,
  LayoutDashboard,
  Menu,
  Package,
  Settings,
  X,
} from "lucide-react";
import { hosted } from "@/lib/dootask";
import { useBackLayer } from "@/lib/back-intercept";
import { cn } from "@/lib/utils";
import DooTaskBridge from "@/components/providers/DooTaskBridge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { MobileTitleContext, type MobileTitle } from "@/components/layout/mobile-title";
import { usePermissions } from "@/components/providers/PermissionProvider";

const BASE_PATH = "/apps/asset-hub";

const NAV_ITEMS = [
  { href: "/", key: "dashboard", icon: LayoutDashboard },
  { href: "/approvals", key: "approvals", icon: ClipboardCheck },
  { href: "/assets", key: "assets", icon: Package },
  { href: "/consumables", key: "consumables", icon: Boxes },
  { href: "/system", key: "system", icon: Settings },
  { href: "/help", key: "help", icon: HelpCircle },
] as const;

type Props = {
  children: React.ReactNode;
  locale: string;
};

/** 提示页（不在 DooTask 里、游客）：居中的色块 */
function Notice({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-6">
      <div className="max-w-md rounded-2xl bg-block p-6 text-center">
        <p className="text-xs uppercase tracking-[0.2em] text-text-3">Asset Hub</p>
        <h1 className="mt-3 text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-text-2">{description}</p>
      </div>
    </div>
  );
}

export default function AppShell({ children, locale }: Props) {
  const pathname = usePathname() || "/";
  const tNav = useTranslations("Nav");
  const { user: sessionUser, userReady, isAdmin } = usePermissions();
  const [isMicroEnv, setIsMicroEnv] = useState<boolean | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileTitle, setMobileTitle] = useState<MobileTitle | null>(null);
  const isChinese = locale === "zh";
  const pathWithoutBase = pathname.startsWith(BASE_PATH)
    ? pathname.slice(BASE_PATH.length) || "/"
    : pathname;
  const localeBase = `/${locale}`;
  const normalizedPathname =
    pathWithoutBase.startsWith(localeBase) && pathWithoutBase !== localeBase
      ? pathWithoutBase.slice(localeBase.length) || "/"
      : pathWithoutBase === localeBase
        ? "/"
        : pathWithoutBase;

  const navItems = useMemo(
    () =>
      NAV_ITEMS.filter((item) => item.key !== "system" || isAdmin).map((item) => ({
        ...item,
        label: tNav(item.key),
        active:
          item.href === "/"
            ? normalizedPathname === "/"
            : normalizedPathname.startsWith(item.href),
      })),
    [tNav, isAdmin, normalizedPathname],
  );
  const pageTitle = mobileTitle?.title ?? navItems.find((item) => item.active)?.label;
  const backHref = mobileTitle?.backHref;

  // 手机上菜单开着时，返回键、侧滑、Esc 先关菜单
  useBackLayer(menuOpen, () => setMenuOpen(false));

  // 变宽到电脑布局时收起手机菜单
  useEffect(() => {
    const query = window.matchMedia("(min-width: 48rem)");
    const onChange = () => {
      if (query.matches) setMenuOpen(false);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    document.documentElement.lang = isChinese ? "zh-CN" : "en-US";
  }, [isChinese]);

  useEffect(() => {
    let cancelled = false;
    hosted()
      .catch(() => false)
      .then((micro) => {
        if (!cancelled) setIsMicroEnv(micro);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const bridge = <DooTaskBridge locale={locale} />;

  if (isMicroEnv === null || (isMicroEnv && !userReady)) {
    return (
      <>
        {bridge}
        <div className="flex min-h-dvh items-center justify-center px-6">
          <Spinner className="h-8 w-8 text-primary" />
        </div>
      </>
    );
  }

  if (!isMicroEnv) {
    return (
      <>
        {bridge}
        <Notice
          title={isChinese ? "请在工作台环境中打开" : "Open inside your workspace"}
          description={
            isChinese
              ? "当前访问方式未检测到工作台宿主环境，请从应用中心打开资产管理。"
              : "This app is intended to run inside your workspace. Please launch Asset Hub from the App Center."
          }
        />
      </>
    );
  }

  if (!sessionUser) {
    return (
      <>
        {bridge}
        <Notice
          title={isChinese ? "禁止游客访问" : "Guest access is not allowed"}
          description={
            isChinese
              ? "未检测到有效的用户信息，请确认已登录工作区账号后，通过应用中心重新访问资产管理。"
              : "No valid user context is available. Please ensure you are signed in to your workspace account and reopen Asset Hub from the App Center."
          }
        />
      </>
    );
  }

  return (
    <MobileTitleContext.Provider value={setMobileTitle}>
      {bridge}
      <div className="flex min-h-dvh">
        {menuOpen && (
          <div className="fixed inset-0 z-40 bg-mask md:hidden" onClick={() => setMenuOpen(false)} />
        )}

        {/* 侧栏：电脑上不加底色，应用名和胶囊同一条中线；手机上是滑出的菜单 */}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-block pt-[var(--safe-area-top)] pb-[var(--safe-area-bottom)] transition-transform duration-300 ease-in-out md:sticky md:top-0 md:z-auto md:h-dvh md:w-56 md:shrink-0 md:translate-x-0 md:bg-transparent md:pt-0",
            // 收起时不带投影，否则左边缘会露出一条阴影
            menuOpen ? "translate-x-0 shadow-overlay md:shadow-none" : "-translate-x-full",
          )}
        >
          <div className="flex shrink-0 items-start justify-between py-4 pr-2 pl-6 md:mt-[var(--capsule-top)] md:h-[var(--capsule-height)] md:items-center md:p-0 md:px-6">
            <div className="flex min-w-0 flex-col gap-0.5">
              <h1 className="text-lg leading-8 font-semibold md:text-base">
                {isChinese ? "资产管理" : "Asset Hub"}
              </h1>
              <div className="truncate text-sm text-text-2 md:hidden">
                {sessionUser.nickname ?? sessionUser.id}
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMenuOpen(false)}
              className="md:hidden"
              aria-label={isChinese ? "关闭" : "Close"}
            >
              <X className="text-text-2" />
            </Button>
          </div>
          <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-1 md:pt-5">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={`/${locale}${item.href}`}
                onClick={() => setMenuOpen(false)}
                className={cn(
                  "flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors pointer-coarse:h-11",
                  item.active
                    ? "bg-fill font-medium text-foreground"
                    : "text-text-2 hover:bg-fill-hover",
                )}
              >
                <item.icon className={cn("size-4", item.active && "text-primary-text")} />
                {item.label}
              </Link>
            ))}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* 手机顶栏：当前页名（正文不再重复），和胶囊同一条中线，上下留空一致，右边让开胶囊；二级页左边是返回 */}
          <header className="shrink-0 pt-[var(--capsule-top)] pb-[calc(var(--capsule-top)-var(--safe-area-top))] md:hidden">
            <div className="app-header-bar flex min-h-[var(--capsule-height)] items-center gap-1">
              {backHref ? (
                <Button variant="ghost" size="icon" asChild aria-label={isChinese ? "返回" : "Back"}>
                  <Link href={backHref}>
                    <ChevronLeft className="size-6 text-text-2" />
                  </Link>
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setMenuOpen(true)}
                  aria-label={isChinese ? "菜单" : "Menu"}
                >
                  <Menu className="size-5 text-text-2" />
                </Button>
              )}
              <h1 className="truncate text-base font-semibold">{pageTitle}</h1>
            </div>
          </header>
          <main className="app-main flex-1">{children}</main>
        </div>
      </div>
    </MobileTitleContext.Provider>
  );
}
