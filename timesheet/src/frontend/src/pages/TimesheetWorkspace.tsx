import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { BarChart3, Bell, CheckSquare, Clock, Users } from 'lucide-react'
import { TimerBar } from '@/components/TimerBar'
import { WeeklyTimesheet } from '@/components/WeeklyTimesheet'
import { api } from '@/lib/api'
import type { MeResponse } from '@/lib/api'
import { getWeekStart, isValidYmd, todayYmd } from '@/lib/dates'
import { getAppTokenSafe, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { swrCache } from '@/lib/swr-cache'
import type {
  DooTaskProjectLite,
  RunningTimer,
  WeeklyTimesheetResponse,
} from '@/lib/types'

const ApprovalsPanel = lazy(() =>
  import('@/components/ApprovalsPanel').then((m) => ({
    default: m.ApprovalsPanel,
  })),
)
const WorkloadPanel = lazy(() =>
  import('@/components/WorkloadPanel').then((m) => ({
    default: m.WorkloadPanel,
  })),
)
const ReportsPanel = lazy(() =>
  import('@/components/ReportsPanel').then((m) => ({
    default: m.ReportsPanel,
  })),
)
const ReminderSettingsPanel = lazy(() =>
  import('@/components/ReminderSettingsPanel').then((m) => ({
    default: m.ReminderSettingsPanel,
  })),
)

type TabKey = 'timesheet' | 'approvals' | 'workload' | 'reports' | 'settings'

function readInitialDeepLink(): {
  tab: TabKey
  weekStart: string
  hasParams: boolean
} {
  const defaultWeek = getWeekStart(todayYmd())
  if (typeof window === 'undefined') {
    return { tab: 'timesheet', weekStart: defaultWeek, hasParams: false }
  }
  try {
    const qs = new URLSearchParams(window.location.search)
    const tabParam = qs.get('tab')
    const weekParam = qs.get('week')
    let tab: TabKey = 'timesheet'
    let weekStart = defaultWeek
    let hasParams = false

    if (tabParam === 'projects') {
      tab = 'reports'
      hasParams = true
    } else if (
      tabParam &&
      ['timesheet', 'approvals', 'workload', 'reports', 'settings'].includes(
        tabParam,
      )
    ) {
      tab = tabParam as TabKey
      hasParams = true
    }
    if (weekParam && isValidYmd(weekParam)) {
      weekStart = getWeekStart(weekParam)
      hasParams = true
    }
    return { tab, weekStart, hasParams }
  } catch {
    return { tab: 'timesheet', weekStart: defaultWeek, hasParams: false }
  }
}

function TabLazyFallback() {
  return (
    <div className="ts-card space-y-3">
      <div className="h-8 w-44 animate-pulse rounded-lg bg-fill" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-fill" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-fill" />
    </div>
  )
}

export function TimesheetWorkspace() {
  const { t } = useLocale()
  const initialDeepLinkRef = useRef<ReturnType<
    typeof readInitialDeepLink
  > | null>(null)
  if (!initialDeepLinkRef.current) {
    initialDeepLinkRef.current = readInitialDeepLink()
  }
  const initialDeepLink = initialDeepLinkRef.current

  const [me, setMe] = useState<MeResponse | null>(null)
  const [activeTab, setActiveTab] = useState<TabKey>(initialDeepLink.tab)
  const [weekStart, setWeekStart] = useState<string>(initialDeepLink.weekStart)
  const [pendingCount, setPendingCount] = useState<number>(0)

  const [projects, setProjects] = useState<Array<DooTaskProjectLite>>([])
  const [timer, setTimer] = useState<RunningTimer | null>(null)
  const [sheetData, setSheetData] = useState<WeeklyTimesheetResponse | null>(
    () => swrCache.timesheets.get(initialDeepLink.weekStart) ?? null,
  )
  const [sheetLoading, setSheetLoading] = useState(
    () => !swrCache.timesheets.has(initialDeepLink.weekStart),
  )

  const bootedRef = useRef(false)

  // 启动时消费一次 URL 深链参数（?tab=...&week=...），随后 replaceState 清理
  useEffect(() => {
    if (typeof window === 'undefined' || !initialDeepLink.hasParams) return
    const url = new URL(window.location.href)
    url.searchParams.delete('tab')
    url.searchParams.delete('week')
    window.history.replaceState({}, '', url.pathname + url.search + url.hash)
  }, [initialDeepLink.hasParams])

  const loadSheet = useCallback(async (targetWeek: string) => {
    const cached = swrCache.timesheets.get(targetWeek)
    if (cached) {
      setSheetData(cached)
      setSheetLoading(false)
    } else {
      setSheetLoading(true)
    }
    try {
      const res = await api.getTimesheet(targetWeek)
      swrCache.timesheets.set(targetWeek, res)
      setSheetData(res)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载工时失败')
    } finally {
      setSheetLoading(false)
    }
  }, [])

  // 首屏去瀑布流：拿到 AppToken 后，并行发起 /api/me、本周工时、项目列表、计时器请求
  useEffect(() => {
    let cancelled = false
    const bootWeek = initialDeepLink.weekStart

    async function bootstrap() {
      await getAppTokenSafe()
      if (cancelled) return

      const hasCachedSheet = swrCache.timesheets.has(bootWeek)
      if (!hasCachedSheet) {
        setSheetLoading(true)
      }

      await Promise.all([
        api
          .getMe()
          .then((meRes) => {
            if (cancelled) return
            setMe(meRes)
            setPendingCount(meRes.pendingApprovalsCount)
          })
          .catch((err) => {
            if (!cancelled) {
              void showToast(
                'error',
                err instanceof Error ? err.message : '初始化失败',
              )
            }
          }),
        api
          .getTimesheet(bootWeek)
          .then((sheetRes) => {
            if (cancelled) return
            swrCache.timesheets.set(bootWeek, sheetRes)
            setSheetData(sheetRes)
          })
          .catch((err) => {
            if (!cancelled) {
              void showToast(
                'error',
                err instanceof Error ? err.message : '加载工时失败',
              )
            }
          })
          .finally(() => {
            if (!cancelled) setSheetLoading(false)
          }),
        api
          .listProjects()
          .then((projRes) => {
            if (!cancelled) setProjects(projRes.items)
          })
          .catch(() => {
            if (!cancelled) setProjects([])
          }),
        api
          .getTimer()
          .then((timerRes) => {
            if (!cancelled) setTimer(timerRes.timer)
          })
          .catch(() => {
            if (!cancelled) setTimer(null)
          }),
      ])
    }

    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [initialDeepLink.weekStart])

  // 后续切换周次时拉取对应周工时（跳过已在 bootstrap 中并行发起的首周）
  useEffect(() => {
    if (!bootedRef.current) {
      bootedRef.current = true
      return
    }
    void loadSheet(weekStart)
  }, [weekStart, loadSheet])

  const isAdmin = Boolean(me?.user.isAdmin)
  const isApprover = Boolean(me?.isApprover || isAdmin)

  const tabs: Array<{
    key: TabKey
    label: string
    icon: typeof Clock
    badge?: number
    visible: boolean
  }> = [
    { key: 'timesheet', label: t('tabTimesheet'), icon: Clock, visible: true },
    {
      key: 'approvals',
      label: t('tabApprovals'),
      icon: CheckSquare,
      badge: pendingCount,
      visible: isApprover,
    },
    { key: 'workload', label: t('tabWorkload'), icon: Users, visible: true },
    { key: 'reports', label: t('tabReports'), icon: BarChart3, visible: true },
    {
      key: 'settings',
      label: t('tabSettings'),
      icon: Bell,
      visible: isAdmin,
    },
  ]

  const visibleTabs = tabs.filter((tb) => tb.visible)

  useEffect(() => {
    if (!me) return
    if (activeTab === 'approvals' && !isApprover) {
      setActiveTab('timesheet')
    } else if (activeTab === 'settings' && !isAdmin) {
      setActiveTab('timesheet')
    }
  }, [me, isAdmin, isApprover, activeTab])

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-transparent">
      {/* 沉浸式通透无边框顶栏：28×28 #84c56a 图标盒 + 5 页签分段胶囊轨 + 18px 垂直居中角标 */}
      <header className="ts-app-header border-0 bg-transparent">
        <div className="flex min-w-0 items-center gap-2">
          <div className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#3B8ED0' }}>
            <Clock className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
            {t('appTitle')}
          </h1>
        </div>

        <nav
          aria-label="Primary"
          className="ml-3 hidden items-center gap-0.5 rounded-[12px] bg-fill p-0.5 md:inline-flex"
        >
          {visibleTabs.map((tb) => {
            const Icon = tb.icon
            const active = activeTab === tb.key
            return (
              <button
                key={tb.key}
                type="button"
                onClick={() => setActiveTab(tb.key)}
                className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] font-medium transition-all duration-150 ${
                  active
                    ? 'bg-segment font-semibold text-foreground shadow-[var(--segment-shadow)]'
                    : 'text-text-2 ts-hover-fill'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tb.label}</span>
                {tb.badge && tb.badge > 0 ? (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-danger px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                    <span>{tb.badge}</span>
                  </span>
                ) : null}
              </button>
            )
          })}
        </nav>
      </header>

      {/* 窄屏横向可滑分段导航：透明区完整不裁切 */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="ts-no-scrollbar flex overflow-x-auto rounded-[12px] bg-fill">
          <div className="flex min-w-full shrink-0 items-center gap-0.5 p-0.5">
            {visibleTabs.map((tb) => {
              const Icon = tb.icon
              const active = activeTab === tb.key
              return (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => setActiveTab(tb.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] font-medium transition-all duration-150 ${
                    active
                      ? 'bg-segment font-semibold text-foreground shadow-[var(--segment-shadow)]'
                      : 'text-text-2'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tb.label}</span>
                  {tb.badge && tb.badge > 0 ? (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-danger px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                      <span>{tb.badge}</span>
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* 主滚动区域：移动端 pt-0 px-4（承接页签栏 12px 下边距），桌面端 md:pt-4 md:px-6（header.bottom -> 首元素 16px，左边缘 24px 对齐），底部避让 --safe-bottom */}
      <main className="ts-safe-bottom flex-1 overflow-y-auto px-4 pt-0 md:px-6 md:pt-4">
        <div className="space-y-3">
          <TimerBar
            projects={projects}
            timer={timer}
            onTimerChange={setTimer}
            onEntryLogged={() => void loadSheet(weekStart)}
          />

          {activeTab === 'timesheet' ? (
            <WeeklyTimesheet
              weekStart={weekStart}
              onWeekChange={setWeekStart}
              data={sheetData}
              loading={sheetLoading}
              projects={projects}
              onRefresh={() => void loadSheet(weekStart)}
            />
          ) : null}

          {activeTab === 'approvals' && isApprover ? (
            <Suspense fallback={<TabLazyFallback />}>
              <ApprovalsPanel
                isAdmin={isAdmin}
                onPendingCountChange={setPendingCount}
              />
            </Suspense>
          ) : null}

          {activeTab === 'workload' ? (
            <Suspense fallback={<TabLazyFallback />}>
              <WorkloadPanel weekStart={weekStart} onWeekChange={setWeekStart} />
            </Suspense>
          ) : null}

          {activeTab === 'reports' ? (
            <Suspense fallback={<TabLazyFallback />}>
              <ReportsPanel isAdmin={isAdmin} projects={projects} />
            </Suspense>
          ) : null}

          {activeTab === 'settings' && isAdmin ? (
            <Suspense fallback={<TabLazyFallback />}>
              <ReminderSettingsPanel />
            </Suspense>
          ) : null}
        </div>
      </main>
    </div>
  )
}
