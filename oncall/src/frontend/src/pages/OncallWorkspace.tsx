import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import {
  ArrowLeftRight,
  Calendar,
  CalendarCheck2,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react'
import { CalendarPanel } from '@/components/CalendarPanel'
import { api } from '@/lib/api'
import type { MeResponse } from '@/lib/api'
import { addDaysYmd, getWeekStart, isValidYmd, todayYmd } from '@/lib/dates'
import { getAppTokenSafe, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { swrCache } from '@/lib/swr-cache'
import type {
  CurrentOncallEntry,
  DutyAssignment,
  ScheduleGroup,
} from '@/lib/types'

type TabKey = 'calendar' | 'swaps' | 'schedules'

const loadSwapsPanel = () =>
  import('@/components/SwapsHandoverPanel').then((m) => ({
    default: m.SwapsHandoverPanel,
  }))
const loadSchedulesPanel = () =>
  import('@/components/SchedulesPanel').then((m) => ({
    default: m.SchedulesPanel,
  }))

const SwapsHandoverPanel = lazy(loadSwapsPanel)
const SchedulesPanel = lazy(loadSchedulesPanel)

function readInitialDeepLink(): {
  tab: TabKey
  date?: string
  scheduleId?: string
} {
  if (typeof window === 'undefined') return { tab: 'calendar' }
  const sp = new URLSearchParams(window.location.search)
  const tabParam = sp.get('tab')
  const dateParam = sp.get('date')
  const schedParam = sp.get('schedule')
  const tab: TabKey =
    tabParam === 'swaps' || tabParam === 'schedules' ? tabParam : 'calendar'
  return {
    tab,
    date: dateParam && isValidYmd(dateParam) ? dateParam : undefined,
    scheduleId: schedParam || undefined,
  }
}

const tabSuspenseFallback = (
  <div className="space-y-3">
    <div className="h-28 animate-pulse rounded-2xl bg-block" />
    <div className="h-64 animate-pulse rounded-2xl bg-block" />
  </div>
)

export function OncallWorkspace() {
  const { t } = useLocale()
  const [deepLink] = useState(readInitialDeepLink)

  const [me, setMe] = useState<MeResponse | null>(null)
  const [activeTab, setActiveTab] = useState<TabKey>(deepLink.tab)
  const [pendingSwapCount, setPendingSwapCount] = useState(0)
  const [schedules, setSchedules] = useState<Array<ScheduleGroup>>([])
  const [currentOncall, setCurrentOncall] = useState<Array<CurrentOncallEntry>>(
    [],
  )

  const [prefillSwapAssignment, setPrefillSwapAssignment] =
    useState<DutyAssignment | null>(null)
  const [prefillHandoverAssignment, setPrefillHandoverAssignment] =
    useState<DutyAssignment | null>(null)

  // Header primary CTA triggers
  const [autoGenTrigger, setAutoGenTrigger] = useState(0)
  const [createSwapTrigger, setCreateSwapTrigger] = useState(0)
  const [createScheduleTrigger, setCreateScheduleTrigger] = useState(0)

  // 启动时清理已消费的一次性 URL 深链参数（?tab=...&date=...&schedule=...&swapId=...）
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    let changed = false
    for (const key of ['tab', 'date', 'schedule', 'swapId']) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key)
        changed = true
      }
    }
    if (changed) {
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
  }, [])

  const refreshCore = useCallback(async () => {
    try {
      const [meRes, schedRes, curRes] = await Promise.all([
        api.getMe(),
        api.listSchedules(false),
        api.getCurrentOncall(),
      ])
      setMe(meRes)
      setPendingSwapCount(meRes.pendingSwapCount)
      setSchedules(schedRes.items)
      setCurrentOncall(curRes.items)
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : '加载数据失败',
      )
    }
  }, [])

  // 首屏并行初始化：单次获取 getAppToken 后，并行发起 /api/me 与首屏核心列表/日历数据，彻底消除串行瀑布流
  useEffect(() => {
    let cancelled = false
    async function bootParallel() {
      try {
        await getAppTokenSafe()
        const ws = getWeekStart(deepLink.date || todayYmd())
        const we = addDaysYmd(ws, 6)
        const schedFilter = deepLink.scheduleId || 'all'
        const cacheKey = `${ws}:${we}:${schedFilter}`

        const [meRes, schedRes, curRes, assignRes] = await Promise.all([
          api.getMe(),
          api.listSchedules(false),
          api.getCurrentOncall(),
          api.listAssignments({
            start: ws,
            end: we,
            scheduleId: deepLink.scheduleId,
          }),
        ])
        if (cancelled) return
        swrCache.assignments.set(cacheKey, assignRes.items)
        swrCache.assignmentsFetchedAt.set(cacheKey, Date.now())
        setMe(meRes)
        setPendingSwapCount(meRes.pendingSwapCount)
        setSchedules(schedRes.items)
        setCurrentOncall(curRes.items)
      } catch (err) {
        if (!cancelled) {
          await showToast(
            'error',
            err instanceof Error ? err.message : '加载数据失败',
          )
        }
      }
    }
    void bootParallel()
    return () => {
      cancelled = true
    }
  }, [deepLink.date, deepLink.scheduleId])

  const prefetchTab = (key: TabKey) => {
    if (key === 'swaps') void loadSwapsPanel()
    else if (key === 'schedules') void loadSchedulesPanel()
  }

  const tabs: Array<{
    key: TabKey
    label: string
    icon: typeof Calendar
    badge?: number
  }> = [
    { key: 'calendar', label: t('tabCalendar'), icon: Calendar },
    {
      key: 'swaps',
      label: t('tabSwaps'),
      icon: ArrowLeftRight,
      badge: pendingSwapCount,
    },
    { key: 'schedules', label: t('tabSchedules'), icon: Users },
  ]

  const isAdmin = Boolean(me?.user.isAdmin)

  const renderHeaderAction = () => {
    if (!me) return null
    if (activeTab === 'calendar') {
      if (isAdmin && schedules.length > 0) {
        return (
          <button
            type="button"
            onClick={() => setAutoGenTrigger((n) => n + 1)}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-brand-hover md:h-8"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('autoSchedule')}</span>
            <span className="sm:hidden">{t('autoScheduleShort')}</span>
          </button>
        )
      }
      return (
        <button
          type="button"
          onClick={() => {
            setActiveTab('swaps')
            setCreateSwapTrigger((n) => n + 1)
          }}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-brand-hover md:h-8"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('newSwapBtn')}</span>
        </button>
      )
    }
    if (activeTab === 'swaps') {
      return (
        <button
          type="button"
          onClick={() => setCreateSwapTrigger((n) => n + 1)}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-brand-hover md:h-8"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('newSwapBtn')}</span>
        </button>
      )
    }
    if (activeTab === 'schedules' && isAdmin) {
      return (
        <button
          type="button"
          onClick={() => setCreateScheduleTrigger((n) => n + 1)}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-brand-hover md:h-8"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('newScheduleBtn')}</span>
        </button>
      )
    }
    return null
  }

  return (
    <div className="flex min-h-full flex-col">
      {/* 统一沉浸式顶栏：通透无底色无底边，28×28 #84c56a 图标盒 + 分段胶囊轨 + 右侧唯一主按钮 */}
      <header className="oc-app-header">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#E87143' }}>
            <CalendarCheck2 className="h-4 w-4" />
          </span>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
            {t('appTitle')}
          </h1>

          {/* 桌面端一级页签：统一分段胶囊轨，激活态白底轻阴影，垂直居中角标 */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5 md:inline-flex"
          >
            {tabs.map((tb) => {
              const Icon = tb.icon
              const active = activeTab === tb.key
              return (
                <button
                  key={tb.key}
                  type="button"
                  onMouseEnter={() => prefetchTab(tb.key)}
                  onFocus={() => prefetchTab(tb.key)}
                  onClick={() => setActiveTab(tb.key)}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-all duration-150 ${
                    active
                      ? 'bg-segment font-semibold text-foreground shadow-xs'
                      : 'font-medium text-muted-foreground hover:text-foreground'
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
        </div>

        {/* 右侧主操作按钮（紧邻宿主胶囊左侧，不遮挡胶囊） */}
        <div className="flex shrink-0 items-center gap-2">
          {renderHeaderAction()}
        </div>
      </header>

      {/* 移动端紧凑横排分段栏（< 768px） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="grid grid-cols-3 gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
          {tabs.map((tb) => {
            const active = activeTab === tb.key
            return (
              <button
                key={tb.key}
                type="button"
                onTouchStart={() => prefetchTab(tb.key)}
                onClick={() => setActiveTab(tb.key)}
                className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-all duration-150 ${
                  active
                    ? 'bg-segment font-semibold text-foreground shadow-xs'
                    : 'font-medium text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="truncate">{tb.label}</span>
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

      {/* 主体内容：移动端 pt-0 px-4（承接顶栏/页签栏 12px 下边距），桌面端 md:pt-4 md:px-6（与顶栏左边缘 24px 齐平） */}
      <main className="oc-safe-bottom w-full flex-1 px-4 pt-0 md:px-6 md:pt-4">
        {!me ? (
          tabSuspenseFallback
        ) : activeTab === 'calendar' ? (
          <CalendarPanel
            user={me.user}
            schedules={schedules}
            currentOncall={currentOncall}
            initialDate={deepLink.date}
            initialScheduleId={deepLink.scheduleId}
            autoGenTrigger={autoGenTrigger}
            onRefreshAll={refreshCore}
            onOpenSwapForAssignment={(asgn) => {
              setPrefillSwapAssignment(asgn)
              setActiveTab('swaps')
            }}
            onOpenHandoverForAssignment={(asgn) => {
              setPrefillHandoverAssignment(asgn)
              setActiveTab('swaps')
            }}
          />
        ) : activeTab === 'swaps' ? (
          <Suspense fallback={tabSuspenseFallback}>
            <SwapsHandoverPanel
              user={me.user}
              schedules={schedules}
              prefillSwapAssignment={prefillSwapAssignment}
              prefillHandoverAssignment={prefillHandoverAssignment}
              createSwapTrigger={createSwapTrigger}
              onClearPrefill={() => {
                setPrefillSwapAssignment(null)
                setPrefillHandoverAssignment(null)
              }}
              onPendingCountChange={setPendingSwapCount}
              onScheduleMutated={refreshCore}
            />
          </Suspense>
        ) : (
          <Suspense fallback={tabSuspenseFallback}>
            <SchedulesPanel
              user={me.user}
              schedules={schedules}
              createScheduleTrigger={createScheduleTrigger}
              onRefresh={refreshCore}
            />
          </Suspense>
        )}
      </main>
    </div>
  )
}
