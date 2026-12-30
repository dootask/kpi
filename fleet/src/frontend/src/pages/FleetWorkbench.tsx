import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  AlertTriangle,
  CarFront,
  CheckCircle2,
  Clock,
  Download,
  Fuel,
  KeyRound,
  MapPin,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DispatchTimeline } from '@/components/DispatchTimeline'
import { TripStatusBadge, UserChip } from '@/components/FleetBadges'
import type { TripFormInitial } from '@/components/TripFormModal'
import {
  createExportApi,
  fetchCostsApi,
  fetchMe,
  fetchTrips,
  fetchVehicles,
} from '@/lib/api'
import {
  currentIsoMonth,
  formatDateTimeShort,
  formatKm,
  formatMoney,
  todayIsoDate,
} from '@/lib/domain'
import {
  downloadDooTaskFile,
  getAppTokenSafe,
  seedUserProfiles,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  DashboardKpi,
  MeResponse,
  TripRequest,
  Vehicle,
} from '@/lib/types'

// 按需懒加载非首屏页签、详情抽屉与申请弹窗，瘦身首屏 bundle
const TripDetailDrawer = lazy(() =>
  import('@/components/TripDetailDrawer').then((m) => ({
    default: m.TripDetailDrawer,
  })),
)
const TripFormModal = lazy(() =>
  import('@/components/TripFormModal').then((m) => ({
    default: m.TripFormModal,
  })),
)
const VehiclesView = lazy(() =>
  import('@/components/VehiclesView').then((m) => ({
    default: m.VehiclesView,
  })),
)
const CostsView = lazy(() =>
  import('@/components/CostsView').then((m) => ({ default: m.CostsView })),
)
const SettingsView = lazy(() =>
  import('@/components/SettingsView').then((m) => ({
    default: m.SettingsView,
  })),
)

type ActiveTab = 'schedule' | 'vehicles' | 'costs' | 'settings'
type KpiFocus = 'none' | 'pending' | 'in_use'

const EMPTY_KPI: DashboardKpi = {
  pendingApprovalCount: 0,
  inUseCount: 0,
  todayScheduledCount: 0,
  availableVehicles: 0,
  totalVehicles: 0,
  alertVehicleCount: 0,
  alertItemCount: 0,
  monthTotalCost: 0,
  monthDistanceKm: 0,
}

export function FleetWorkbench() {
  const { locale, t } = useLocale()

  const [tab, setTab] = useState<ActiveTab>('schedule')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [vehicles, setVehicles] = useState<Array<Vehicle>>([])
  const [allTrips, setAllTrips] = useState<Array<TripRequest>>([])
  const [trips, setTrips] = useState<Array<TripRequest>>([])
  const [kpi, setKpi] = useState<DashboardKpi>(EMPTY_KPI)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  // Filters
  const [scope, setScope] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [vehicleFilter, setVehicleFilter] = useState('all')
  const [keyword, setKeyword] = useState('')

  // Lazy-mounted drawer & modal (kept mounted after first open to preserve exit animation)
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null)
  const [focusVehicleId, setFocusVehicleId] = useState<string | null>(null)
  const [drawerMounted, setDrawerMounted] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [formMounted, setFormMounted] = useState(false)
  const [formInitial, setFormInitial] = useState<TripFormInitial | null>(null)

  const openDetailDrawer = useCallback((id: string) => {
    setDrawerMounted(true)
    setSelectedTripId(id)
  }, [])

  const openTripForm = useCallback((init: TripFormInitial | null = null) => {
    setFormMounted(true)
    setFormInitial(init)
    setFormOpen(true)
  }, [])

  // Deep-link consumption (?tripId=...&vehicleId=...&tab=...)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const consumeDeepLink = () => {
      const url = new URL(window.location.href)
      const deepTripId =
        url.searchParams.get('tripId') ||
        url.searchParams.get('trip_id') ||
        url.searchParams.get('bookingId')
      const deepVehicleId =
        url.searchParams.get('vehicleId') || url.searchParams.get('vehicle_id')
      const deepTab = url.searchParams.get('tab')
      let changed = false
      if (deepTripId) {
        setTab('schedule')
        openDetailDrawer(deepTripId)
        url.searchParams.delete('tripId')
        url.searchParams.delete('trip_id')
        url.searchParams.delete('bookingId')
        changed = true
      }
      if (deepVehicleId) {
        setTab('vehicles')
        setFocusVehicleId(deepVehicleId)
        url.searchParams.delete('vehicleId')
        url.searchParams.delete('vehicle_id')
        changed = true
      }
      if (
        deepTab === 'schedule' ||
        deepTab === 'vehicles' ||
        deepTab === 'costs' ||
        deepTab === 'settings'
      ) {
        setTab(deepTab)
        url.searchParams.delete('tab')
        changed = true
      }
      if (changed) {
        window.history.replaceState({}, '', url.pathname + url.search + url.hash)
      }
    }
    consumeDeepLink()
    window.addEventListener('popstate', consumeDeepLink)
    return () => {
      window.removeEventListener('popstate', consumeDeepLink)
    }
  }, [openDetailDrawer])

  const reqSeqRef = useRef(0)

  // First-screen parallel bootstrap: single-flight getAppToken -> Promise.all(/me, /vehicles, /trips)
  useEffect(() => {
    let cancelled = false
    const reqSeq = ++reqSeqRef.current
    async function bootstrap() {
      const token = await getAppTokenSafe()
      if (cancelled) return
      const [meRes, vehRes, tripsRes] = await Promise.all([
        fetchMe({ token }).catch(() => null),
        fetchVehicles('all', { token }).catch(() => []),
        fetchTrips(
          { scope: 'all', status: 'all', vehicleId: 'all', keyword: '' },
          { token },
        ).catch((err: Error) => ({ __error: err }) as const),
      ])
      if (cancelled) return
      if (meRes) {
        setMe(meRes)
        if (meRes.user?.userid > 0) {
          seedUserProfiles([meRes.user])
        }
      }
      setVehicles(vehRes)
      if (reqSeq !== reqSeqRef.current) return
      if ('__error' in tripsRes) {
        setHasLoaded(true)
        await showToast('error', tripsRes.__error.message)
      } else {
        setAllTrips(tripsRes.items ?? [])
        setTrips(tripsRes.items ?? [])
        setKpi(tripsRes.kpi ?? EMPTY_KPI)
        setHasLoaded(true)
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  // SWR silent refresh on filter/mutation (zero skeleton flash)
  const loadScheduleData = useCallback(async () => {
    const reqSeq = ++reqSeqRef.current
    try {
      const [vehList, filteredRes, timelineRes] = await Promise.all([
        fetchVehicles('all'),
        fetchTrips({
          scope,
          status: statusFilter,
          vehicleId: vehicleFilter,
          keyword,
        }),
        scope === 'all' &&
        statusFilter === 'all' &&
        vehicleFilter === 'all' &&
        keyword.trim() === ''
          ? Promise.resolve(null)
          : fetchTrips({ scope: 'all', status: 'all' }),
      ])
      if (reqSeq !== reqSeqRef.current) return
      setVehicles(vehList)
      setTrips(filteredRes.items ?? [])
      setAllTrips((timelineRes ?? filteredRes).items ?? [])
      setKpi(filteredRes.kpi ?? EMPTY_KPI)
      setHasLoaded(true)
    } catch (err) {
      if (reqSeq !== reqSeqRef.current) return
      setHasLoaded(true)
      await showToast('error', (err as Error).message)
    }
  }, [scope, statusFilter, vehicleFilter, keyword])

  const skipFirstRef = useRef(true)
  useEffect(() => {
    if (skipFirstRef.current) {
      skipFirstRef.current = false
      return
    }
    void loadScheduleData()
  }, [loadScheduleData, refreshKey])

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1)
    void fetchMe()
      .then((m) => setMe(m))
      .catch(() => {})
  }, [])

  const kpiFocus: KpiFocus =
    statusFilter === 'pending' || scope === 'to_approve'
      ? 'pending'
      : statusFilter === 'in_use'
        ? 'in_use'
        : 'none'

  function handleKpiClick(kind: KpiFocus) {
    if (kpiFocus === kind) {
      setScope('all')
      setStatusFilter('all')
      return
    }
    if (kind === 'pending') {
      setScope('all')
      setStatusFilter('pending')
    } else if (kind === 'in_use') {
      setScope('all')
      setStatusFilter('in_use')
    }
  }

  function resetFilters() {
    setScope('all')
    setStatusFilter('all')
    setVehicleFilter('all')
    setKeyword('')
  }

  const hasFilters =
    scope !== 'all' ||
    statusFilter !== 'all' ||
    vehicleFilter !== 'all' ||
    keyword.trim() !== ''

  // Lazy-load SheetJS xlsx -> build dual-sheet workbook -> POST /api/exports 60s short link
  async function handleExportXlsx() {
    setExporting(true)
    try {
      const month = currentIsoMonth()
      const [tripsRes, costsRes, { buildFleetXlsxBase64 }] = await Promise.all([
        fetchTrips({ scope: 'all', status: 'all' }),
        fetchCostsApi({ month }),
        import('@/lib/export'),
      ])
      const contentBase64 = await buildFleetXlsxBase64({
        trips: tripsRes.items ?? [],
        summary: costsRes.summary ?? [],
        costRecords: costsRes.items ?? [],
      })
      const filename = `fleet-ledger-${todayIsoDate()}.xlsx`
      const signed = await createExportApi({
        filename,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(signed.url, signed.filename)
      await showToast('success', t('exportSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const tabs: Array<{ id: ActiveTab; label: string; badge?: number }> = [
    {
      id: 'schedule',
      label: t('tabSchedule'),
      badge: me?.isAdmin ? kpi.pendingApprovalCount : 0,
    },
    {
      id: 'vehicles',
      label: t('tabVehicles'),
      badge: kpi.alertVehicleCount,
    },
    { id: 'costs', label: t('tabCosts') },
    { id: 'settings', label: t('tabSettings') },
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* 通透无底边沉浸式顶栏（28x28 #84c56a 图标盒） */}
      <header className="fl-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: '#4464C9' }}>
              <CarFront className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面端统一分段胶囊轨 */}
          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5 md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-all duration-150 ${
                    active
                      ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                      : 'font-medium text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{item.label}</span>
                  {(item.badge ?? 0) > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                      <span>{item.badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* 桌面端次要导出按钮（移动端 390px 隐藏防拥挤） */}
        <button
          type="button"
          disabled={exporting}
          onClick={handleExportXlsx}
          className="hidden h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition fl-hover-block hover:text-[var(--text)] disabled:opacity-50 md:inline-flex"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{exporting ? t('exporting') : t('exportXlsx')}</span>
        </button>

        {/* 主按钮（移动端精简文案） */}
        <button
          type="button"
          onClick={() => openTripForm(null)}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition fl-hover-primary md:h-8"
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t('newTrip')}</span>
          <span className="sm:hidden">{t('newTripShort')}</span>
        </button>
      </header>

      {/* 移动端一级页签（通透无底边，px-4 pt-0 pb-3 md:hidden，0 溢出） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="fl-no-scrollbar flex items-center justify-between gap-0.5 overflow-x-auto rounded-[12px] bg-muted/80 p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] flex-auto shrink-0 items-center justify-center gap-0.5 whitespace-nowrap rounded-[10px] px-1.5 text-xs transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span>{item.label}</span>
                {(item.badge ?? 0) > 0 && (
                  <span className="inline-flex h-[15px] min-w-[15px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[10px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主滚动容器：桌面全宽 px-6（禁止 max-w-6xl），headerBottom -> content = 16px (md:pt-4) */}
      <main className="fl-safe-bottom flex-1 overflow-y-auto px-4 pt-0 md:px-6 md:pt-4">
        {tab === 'schedule' && (
          <div className="space-y-4">
            {/* 4 KPI Cards (独立悬浮白卡片 .fl-card-hover) */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <button
                type="button"
                onClick={() => handleKpiClick('pending')}
                className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition fl-card-hover ${
                  kpiFocus === 'pending'
                    ? 'fl-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiPending')}</span>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--text)] sm:text-xl">
                  {locale === 'en'
                    ? kpi.pendingApprovalCount
                    : `${kpi.pendingApprovalCount} 单`}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiPendingSub', { n: kpi.todayScheduledCount })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleKpiClick('in_use')}
                className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition fl-card-hover ${
                  kpiFocus === 'in_use'
                    ? 'fl-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiInUse')}</span>
                  <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--primary-text)] sm:text-xl">
                  {locale === 'en' ? kpi.inUseCount : `${kpi.inUseCount} 辆`}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiInUseSub', {
                    a: kpi.availableVehicles,
                    t: kpi.totalVehicles,
                  })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('vehicles')}
                className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition fl-card-hover ${
                  kpi.alertVehicleCount > 0
                    ? 'ring-1 ring-inset ring-[var(--danger)]/35'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiAlerts')}</span>
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
                </div>
                <div
                  className={`mt-1.5 truncate text-lg font-bold tabular-nums sm:text-xl ${
                    kpi.alertVehicleCount > 0
                      ? 'text-[var(--danger-text)]'
                      : 'text-[var(--text)]'
                  }`}
                >
                  {locale === 'en'
                    ? kpi.alertVehicleCount
                    : `${kpi.alertVehicleCount} 辆`}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiAlertsSub', { n: kpi.alertItemCount })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('costs')}
                className="rounded-2xl bg-[var(--block)] p-3.5 text-left transition fl-card-hover"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiMonthCost')}</span>
                  <Fuel className="h-3.5 w-3.5 shrink-0 text-[var(--info)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--text)] sm:text-xl">
                  {formatMoney(kpi.monthTotalCost, true)}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiMonthCostSub', { km: kpi.monthDistanceKm })}
                </div>
              </button>
            </div>

            {/* 可视化车队调度时间轴（日/周切换，点击空闲时段直接申请） */}
            <DispatchTimeline
              vehicles={vehicles}
              trips={allTrips}
              onBookSlot={(vid, startAt, endAt) =>
                openTripForm({ vehicleId: vid, startAt, endAt })
              }
              onSelectTrip={(tid) => openDetailDrawer(tid)}
            />

            {/* 筛选胶囊栏（AppSelect 自适应 max-w-[180px] + gap-2，严禁定宽包裹） */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-auto sm:min-w-[200px] sm:flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="fl-input with-icon bg-[var(--block)]"
                />
              </div>

              <AppSelect
                variant="pill"
                value={scope}
                onValueChange={setScope}
                options={[
                  { value: 'all', label: t('scopeAll') },
                  { value: 'mine', label: t('scopeMine') },
                  ...(me?.isAdmin
                    ? [{ value: 'to_approve', label: t('scopeToApprove') }]
                    : []),
                ]}
              />

              <AppSelect
                variant="pill"
                value={statusFilter}
                onValueChange={setStatusFilter}
                options={[
                  { value: 'all', label: t('statusAll') },
                  { value: 'pending', label: t('trip_pending') },
                  { value: 'approved', label: t('trip_approved') },
                  { value: 'in_use', label: t('trip_in_use') },
                  { value: 'returned', label: t('trip_returned') },
                  { value: 'rejected', label: t('trip_rejected') },
                  { value: 'cancelled', label: t('trip_cancelled') },
                ]}
              />

              <AppSelect
                variant="pill"
                value={vehicleFilter}
                onValueChange={setVehicleFilter}
                options={[
                  { value: 'all', label: t('vehicleAll') },
                  ...vehicles.map((v) => ({
                    value: v.id,
                    label: `${v.plateNo} · ${v.brand}`,
                  })),
                ]}
              />

              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition fl-hover-fill hover:text-[var(--text)]"
                >
                  <X className="h-3.5 w-3.5" />
                  {t('resetFilters')}
                </button>
              )}
            </div>

            {/* 派车单列表 */}
            {!hasLoaded ? (
              <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-xs text-[var(--text-3)]">
                加载车队调度数据...
              </div>
            ) : trips.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                {t('noTrips')}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                {trips.map((tr) => (
                  <div
                    key={tr.id}
                    onClick={() => openDetailDrawer(tr.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        openDetailDrawer(tr.id)
                      }
                    }}
                    className="flex cursor-pointer flex-col justify-between gap-2.5 rounded-2xl bg-[var(--block)] p-4 text-left fl-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand)]"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-xs font-mono font-semibold text-[var(--text-2)]">
                            {tr.requestNo}
                          </span>
                          <TripStatusBadge status={tr.status} />
                        </div>
                        <span className="shrink-0 text-xs font-semibold text-[var(--text)]">
                          {tr.plateNo}
                        </span>
                      </div>

                      <div className="line-clamp-1 text-sm font-semibold text-[var(--text)]">
                        {tr.purpose}
                      </div>

                      <div className="space-y-1 text-xs text-[var(--text-2)]">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                          <span className="truncate">
                            {tr.origin} → {tr.destination}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 tabular-nums">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                          <span>
                            {formatDateTimeShort(tr.startAt)} ~{' '}
                            {formatDateTimeShort(tr.endAt)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[var(--separator)] pt-2.5">
                      <UserChip
                        userid={tr.applicantId}
                        name={tr.applicantName}
                        avatar={tr.applicantAvatar}
                        size="xs"
                      />
                      <div className="flex items-center gap-1.5 text-[11px] tabular-nums text-[var(--text-3)]">
                        {tr.status === 'returned' && tr.tripDistanceKm > 0 ? (
                          <span className="font-medium text-[var(--primary-text)]">
                            +{formatKm(tr.tripDistanceKm)}
                          </span>
                        ) : (
                          <span>
                            {tr.vehicleBrand} {tr.vehicleModel}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'vehicles' && (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                加载车辆档案...
              </div>
            }
          >
            <VehiclesView
              vehicles={vehicles}
              isAdmin={me?.isAdmin ?? false}
              focusVehicleId={focusVehicleId}
              onFocusConsumed={() => setFocusVehicleId(null)}
              onChanged={triggerRefresh}
              onBookVehicle={(vid) => openTripForm({ vehicleId: vid })}
            />
          </Suspense>
        )}

        {tab === 'costs' && (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                加载油电维保台账...
              </div>
            }
          >
            <CostsView
              vehicles={vehicles}
              currentUserId={me?.user?.userid ?? 0}
              isAdmin={me?.isAdmin ?? false}
              onChanged={triggerRefresh}
            />
          </Suspense>
        )}

        {tab === 'settings' && (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                加载预警与设置...
              </div>
            }
          >
            <SettingsView
              isAdmin={me?.isAdmin ?? false}
              exporting={exporting}
              onExportXlsx={handleExportXlsx}
              onChanged={triggerRefresh}
            />
          </Suspense>
        )}
      </main>

      {/* Lazy-mounted Trip Detail Drawer */}
      {drawerMounted && (
        <Suspense fallback={null}>
          <TripDetailDrawer
            tripId={selectedTripId}
            vehicles={vehicles}
            currentUserId={me?.user?.userid ?? 0}
            isAdmin={me?.isAdmin ?? false}
            onClose={() => setSelectedTripId(null)}
            onChanged={triggerRefresh}
          />
        </Suspense>
      )}

      {/* Lazy-mounted Trip Form Modal */}
      {formMounted && (
        <Suspense fallback={null}>
          <TripFormModal
            open={formOpen}
            vehicles={vehicles}
            initial={formInitial}
            onClose={() => setFormOpen(false)}
            onCreated={triggerRefresh}
          />
        </Suspense>
      )}
    </div>
  )
}
