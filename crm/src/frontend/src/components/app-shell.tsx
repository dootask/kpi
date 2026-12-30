import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { ContactRound, Plus } from 'lucide-react'
import { cn } from '#/lib/utils.ts'
import { useDooTask } from '#/lib/dootask'
import { seedUsersCache } from '#/lib/use-users'
import { api } from '#/lib/api'
import type { AuthUser } from '#/lib/types'
import { OptionsProvider } from '#/lib/use-options'

interface AppShellContextValue {
  currentUserId: number | null
  overdueCount: number
  setOverdueCount: (n: number) => void
  createCustomerTick: number
  createOpportunityTick: number
}

const AppShellContext = createContext<AppShellContextValue>({
  currentUserId: null,
  overdueCount: 0,
  setOverdueCount: () => {},
  createCustomerTick: 0,
  createOpportunityTick: 0,
})

export function useAppShell() {
  return useContext(AppShellContext)
}

const NAV = [
  { to: '/', label: '我的跟进', exact: true, admin: false },
  { to: '/customers', label: '客户', exact: false, admin: false },
  { to: '/opportunities', label: '商机', exact: false, admin: false },
  { to: '/admin', label: '管理', exact: false, admin: true },
] as const

function normalizePath(pathname: string): string {
  const p = pathname.replace(/^\/apps\/crm/, '')
  return p === '' ? '/' : p
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { status, user: hostUser } = useDooTask()
  const navigate = useNavigate()
  const rawPath = useRouterState({ select: (s) => s.location.pathname })
  const pathname = normalizePath(rawPath)

  const [isAdmin, setIsAdmin] = useState(false)
  const [currentUserId, setCurrentUserId] = useState<number | null>(null)
  const [overdueCount, setOverdueCount] = useState(0)
  const [createCustomerTick, setCreateCustomerTick] = useState(0)
  const [createOpportunityTick, setCreateOpportunityTick] = useState(0)
  const deepLinkConsumed = useRef(false)

  // Consume deep-link query params (?customer_id= / ?opportunity_id=) from unified search
  useEffect(() => {
    if (deepLinkConsumed.current) return
    if (status !== 'ready' && status !== 'standalone') return
    if (typeof window === 'undefined') return
    const sp = new URLSearchParams(window.location.search)
    const oppId = sp.get('opportunity_id') || sp.get('opportunityId')
    const custId = sp.get('customer_id') || sp.get('customerId')
    if (!oppId && !custId) return
    deepLinkConsumed.current = true
    sp.delete('opportunity_id')
    sp.delete('opportunityId')
    sp.delete('customer_id')
    sp.delete('customerId')
    sp.delete('contact_id')
    sp.delete('contactId')
    const nextSearch = sp.toString()
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', cleanUrl)
    if (oppId && /^\d+$/.test(oppId)) {
      void navigate({
        to: '/opportunities/$id',
        params: { id: oppId },
        replace: true,
      })
    } else if (custId && /^\d+$/.test(custId)) {
      void navigate({
        to: '/customers/$id',
        params: { id: custId },
        replace: true,
      })
    }
  }, [status, navigate])

  useEffect(() => {
    if (hostUser && hostUser.userid > 0) {
      setCurrentUserId(hostUser.userid)
      seedUsersCache([
        {
          userid: hostUser.userid,
          nickname: hostUser.nickname || `用户#${hostUser.userid}`,
          email: hostUser.email,
          avatar: hostUser.userimg || undefined,
        },
      ])
    }
  }, [hostUser])

  useEffect(() => {
    // 握手完成（微前端 ready 或独立模式）后才带得上身份头，再查是否管理员与当前用户 ID。
    if (status !== 'ready' && status !== 'standalone') return
    let cancelled = false
    api<AuthUser>('/me')
      .then((me) => {
        if (!cancelled) {
          setIsAdmin(me.isAdmin)
          if (me.userId > 0) setCurrentUserId(me.userId)
        }
      })
      .catch(() => {
        /* 查询失败按非管理员处理 */
      })
    return () => {
      cancelled = true
    }
  }, [status])

  const visibleNav = useMemo(
    () => NAV.filter((n) => !n.admin || isAdmin),
    [isAdmin],
  )

  const isNavActive = useCallback(
    (to: string, exact: boolean) => {
      if (exact) return pathname === to
      return pathname === to || pathname.startsWith(`${to}/`)
    },
    [pathname],
  )

  const primaryCta = useMemo(() => {
    if (pathname === '/customers') {
      return {
        label: '新建客户',
        shortLabel: '新建',
        onClick: () => setCreateCustomerTick((n) => n + 1),
      }
    }
    if (pathname === '/opportunities') {
      return {
        label: '新建商机',
        shortLabel: '新建',
        onClick: () => setCreateOpportunityTick((n) => n + 1),
      }
    }
    if (pathname === '/') {
      return {
        label: '新建客户',
        shortLabel: '新建',
        onClick: () => {
          void navigate({ to: '/customers' })
          setCreateCustomerTick((n) => n + 1)
        },
      }
    }
    return null
  }, [navigate, pathname])

  const shellCtx = useMemo<AppShellContextValue>(
    () => ({
      currentUserId,
      overdueCount,
      setOverdueCount,
      createCustomerTick,
      createOpportunityTick,
    }),
    [currentUserId, overdueCount, createCustomerTick, createOpportunityTick],
  )

  return (
    <OptionsProvider>
      <AppShellContext.Provider value={shellCtx}>
        <div className="flex min-h-screen w-full flex-col overflow-x-hidden bg-[var(--canvas)] text-[var(--text)]">
          {/* 通透无底边顶栏：直接落在画布上，与宿主右上角胶囊同中线并避让安全区 */}
          <header className="crm-header flex shrink-0 items-center gap-3">
            <div className="flex min-h-[var(--capsule-height,30px)] min-w-0 flex-1 items-center gap-3 md:min-h-8">
              <Link
                to="/"
                className="flex min-w-0 items-center gap-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 rounded-lg"
              >
                <span
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs"
                  style={{ backgroundColor: '#5B6EF5' }}
                >
                  <ContactRound className="h-4 w-4" />
                </span>
                <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
                  客户关系管理
                </h1>
              </Link>

              {/* 桌面端一级分段胶囊轨：严格同心圆角 rounded-[12px] p-0.5 + 内项 rounded-[10px] */}
              <nav
                aria-label="主导航"
                className="hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
              >
                {visibleNav.map((item) => {
                  const active = isNavActive(item.to, item.exact)
                  const badge = item.to === '/' ? overdueCount : 0
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className={cn(
                        'inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                        active
                          ? 'bg-[var(--segment)] font-semibold text-foreground shadow-segment'
                          : 'font-medium text-[var(--text-2)] hover:text-foreground',
                      )}
                    >
                      <span>{item.label}</span>
                      {badge > 0 && (
                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                          <span>{badge}</span>
                        </span>
                      )}
                    </Link>
                  )
                })}
              </nav>
            </div>

            {/* 右侧胶囊主 CTA */}
            {primaryCta && (
              <button
                type="button"
                onClick={primaryCta.onClick}
                className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--brand)] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:h-8"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{primaryCta.label}</span>
                <span className="sm:hidden">{primaryCta.shortLabel}</span>
              </button>
            )}
          </header>

          {/* 移动端 (<768px) 一级页签条 */}
          <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
            <nav
              aria-label="移动端主导航"
              className="flex w-full items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5"
            >
              {visibleNav.map((item) => {
                const active = isNavActive(item.to, item.exact)
                const badge = item.to === '/' ? overdueCount : 0
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={cn(
                      'inline-flex h-[28px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                      active
                        ? 'bg-[var(--segment)] font-semibold text-foreground shadow-segment'
                        : 'font-medium text-[var(--text-2)]',
                    )}
                  >
                    <span className="truncate">{item.label}</span>
                    {badge > 0 && (
                      <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                        <span>{badge}</span>
                      </span>
                    )}
                  </Link>
                )
              })}
            </nav>
          </div>

          {/* 主内容全宽容器：桌面 px-6 pt-4，移动端 px-4 pt-0，底部避让安全区 */}
          <main className="flex-1 w-full px-4 pt-0 pb-[calc(1.5rem+var(--safe-area-bottom))] md:px-6 md:pt-4">
            {children}
          </main>
        </div>
      </AppShellContext.Provider>
    </OptionsProvider>
  )
}
