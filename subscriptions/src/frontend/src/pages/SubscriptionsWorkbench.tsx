import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  Plus,
  RotateCcw,
  Search,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { AppSelect } from '@/components/AppSelect'
import {
  AllocationBadge,
  AutoRenewBadge,
  CategoryBadge,
  CycleText,
  DueCountdownText,
  PriceChangeBadge,
  SeatUsageBadge,
  StatusBadge,
  UserChip,
} from '@/components/SubscriptionBadges'
import { fetchDashboard, fetchMe, fetchSubscriptions } from '@/lib/api'
import { ALL_CATEGORIES, formatMoney } from '@/lib/domain'
import { getAppTokenSafe, seedUserProfiles, showToast } from '@/lib/dootask'
import { exportSubscriptionsCsv, exportSubscriptionsExcel } from '@/lib/export'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  DashboardKpi,
  DashboardSummary,
  MeResponse,
  SubscriptionItem,
} from '@/lib/types'

const SubscriptionDetailDrawer = lazy(() =>
  import('@/components/SubscriptionDetailDrawer').then((m) => ({
    default: m.SubscriptionDetailDrawer,
  })),
)
const SubscriptionFormDrawer = lazy(() =>
  import('@/components/SubscriptionFormDrawer').then((m) => ({
    default: m.SubscriptionFormDrawer,
  })),
)
const CostDashboardView = lazy(() =>
  import('@/components/CostDashboardView').then((m) => ({
    default: m.CostDashboardView,
  })),
)
const CalendarView = lazy(() =>
  import('@/components/CalendarView').then((m) => ({
    default: m.CalendarView,
  })),
)
const AlertSettingsView = lazy(() =>
  import('@/components/AlertSettingsView').then((m) => ({
    default: m.AlertSettingsView,
  })),
)
const ImportSubscriptionsDrawer = lazy(() =>
  import('@/components/ImportSubscriptionsDrawer').then((m) => ({
    default: m.ImportSubscriptionsDrawer,
  })),
)

type ActiveTab = 'ledger' | 'dashboard' | 'calendar' | 'alerts'

const EMPTY_KPI: DashboardKpi = {
  activeCount: 0,
  expiringCount: 0,
  overdueCount: 0,
  pausedCount: 0,
  archivedCount: 0,
  autoRenewCount: 0,
  zombieRiskCount: 0,
  monthlyFixedCostCny: 0,
  annualFixedCostCny: 0,
  upcoming30dAmountCny: 0,
  upcoming7dAmountCny: 0,
  totalCount: 0,
  seatManagedCount: 0,
  totalSeats: 0,
  occupiedSeats: 0,
  idleSeats: 0,
  wastedMonthlyCny: 0,
  overBudgetDeptCount: 0,
  warningBudgetDeptCount: 0,
  priceHikeCount: 0,
}

export function SubscriptionsWorkbench() {
  const { locale, t } = useLocale()

  const [tab, setTab] = useState<ActiveTab>('ledger')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [items, setItems] = useState<Array<SubscriptionItem>>([])
  const [kpi, setKpi] = useState<DashboardKpi>(EMPTY_KPI)
  const [departments, setDepartments] = useState<Array<string>>([])
  const [dashboardSummary, setDashboardSummary] =
    useState<DashboardSummary | null>(null)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  // Filters
  const [statusFilter, setStatusFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [departmentFilter, setDepartmentFilter] = useState('all')
  const [autoRenewFilter, setAutoRenewFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  // Lazy-mounted drawers (kept mounted after first open to preserve exit animation)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailMounted, setDetailMounted] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [formMounted, setFormMounted] = useState(false)
  const [editingSub, setEditingSub] = useState<SubscriptionItem | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importMounted, setImportMounted] = useState(false)

  const openDetail = useCallback((id: string) => {
    setDetailMounted(true)
    setSelectedId(id)
  }, [])

  const openForm = useCallback((sub: SubscriptionItem | null) => {
    setFormMounted(true)
    setEditingSub(sub)
    setFormOpen(true)
  }, [])

  const openImport = useCallback(() => {
    setImportMounted(true)
    setImportOpen(true)
  }, [])

  // Deep link (?subscriptionId=...&tab=...)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const deepId = url.searchParams.get('subscriptionId')
    const deepTab = url.searchParams.get('tab')
    let changed = false
    if (deepId) {
      openDetail(deepId)
      url.searchParams.delete('subscriptionId')
      changed = true
    }
    if (
      deepTab === 'ledger' ||
      deepTab === 'dashboard' ||
      deepTab === 'calendar' ||
      deepTab === 'alerts'
    ) {
      setTab(deepTab)
      url.searchParams.delete('tab')
      changed = true
    }
    if (changed) {
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
  }, [openDetail])

  const reqSeqRef = useRef(0)

  // First-screen parallel bootstrap
  useEffect(() => {
    let cancelled = false
    const reqSeq = ++reqSeqRef.current
    async function bootstrap() {
      const token = await getAppTokenSafe()
      if (cancelled) return
      const [meRes, listRes, dashRes] = await Promise.all([
        fetchMe({ token }).catch(() => null),
        fetchSubscriptions({}, { token }).catch(
          (err: Error) => ({ __error: err }) as const,
        ),
        fetchDashboard({ token }).catch(() => null),
      ])
      if (cancelled) return
      if (meRes) {
        setMe(meRes)
        if (meRes.user?.userid > 0) {
          seedUserProfiles([meRes.user])
        }
      }
      if (dashRes) {
        setDashboardSummary(dashRes)
      }
      if (reqSeq !== reqSeqRef.current) return
      if ('__error' in listRes) {
        setHasLoaded(true)
        await showToast('error', listRes.__error.message)
      } else {
        setItems(listRes.items ?? [])
        setKpi(listRes.kpi ?? EMPTY_KPI)
        setDepartments(listRes.departments ?? [])
        setHasLoaded(true)
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  // SWR silent refresh on filter or mutation
  const loadData = useCallback(async () => {
    const reqSeq = ++reqSeqRef.current
    try {
      const [listRes, dashRes] = await Promise.all([
        fetchSubscriptions({
          status: statusFilter,
          category: categoryFilter,
          department: departmentFilter,
          autoRenew: autoRenewFilter,
          keyword,
        }),
        fetchDashboard().catch(() => null),
      ])
      if (reqSeq !== reqSeqRef.current) return
      setItems(listRes.items ?? [])
      setKpi(listRes.kpi ?? EMPTY_KPI)
      setDepartments(listRes.departments ?? [])
      if (dashRes) setDashboardSummary(dashRes)
      setHasLoaded(true)
    } catch (err) {
      if (reqSeq !== reqSeqRef.current) return
      setHasLoaded(true)
      await showToast('error', (err as Error).message)
    }
  }, [statusFilter, categoryFilter, departmentFilter, autoRenewFilter, keyword])

  const skipFirstRef = useRef(true)
  useEffect(() => {
    if (skipFirstRef.current) {
      skipFirstRef.current = false
      return
    }
    void loadData()
  }, [loadData, refreshKey])

  const handleMutated = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (departmentFilter !== 'all' ? 1 : 0) +
    (autoRenewFilter !== 'all' ? 1 : 0) +
    (keyword.trim() ? 1 : 0)

  function resetFilters() {
    setStatusFilter('all')
    setCategoryFilter('all')
    setDepartmentFilter('all')
    setAutoRenewFilter('all')
    setKeyword('')
  }

  async function handleExport(format: 'xlsx' | 'csv') {
    setExporting(true)
    try {
      if (format === 'xlsx') {
        await exportSubscriptionsExcel(items, locale)
      } else {
        await exportSubscriptionsCsv(items, locale)
      }
      await showToast('success', t('toast.exportSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const tabs: Array<{ key: ActiveTab; label: string; badge?: number }> = [
    { key: 'ledger', label: t('tab.ledger') },
    { key: 'dashboard', label: t('tab.dashboard') },
    { key: 'calendar', label: t('tab.calendar') },
    {
      key: 'alerts',
      label: t('tab.alerts'),
      badge: kpi.expiringCount > 0 ? kpi.expiringCount : undefined,
    },
  ]

  const renderSegmentedTabs = (mobile = false) => (
    <div
      role="tablist"
      className={`inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none ${
        mobile ? 'w-full' : ''
      }`}
    >
      {tabs.map((tb) => {
        const active = tab === tb.key
        return (
          <button
            key={tb.key}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => setTab(tb.key)}
            className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[12px] font-medium leading-none transition-colors whitespace-nowrap ${
              mobile ? 'flex-1 px-1.5' : 'px-3'
            } ${
              active
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <span className="leading-none">{tb.label}</span>
            {tb.badge !== undefined && tb.badge > 0 && (
              <span className="inline-flex h-[16px] min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[10px] font-semibold leading-none text-[var(--warning-text)] tabular-nums">
                <span>{tb.badge}</span>
              </span>
            )}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-transparent">
      {/* Immersive borderless transparent header */}
      <header className="sub-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {/* Flat solid 28x28 app logo */}
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
            style={{ backgroundColor: '#2B8A7E' }}
          >
            <svg
              viewBox="0 0 128 128"
              fill="none"
              className="h-5 w-5"
              aria-hidden="true"
            >
              <rect x="26" y="34" width="76" height="68" rx="14" fill="#FFFFFF" />
              <rect x="42" y="22" width="10" height="22" rx="5" fill="#FFFFFF" />
              <rect x="76" y="22" width="10" height="22" rx="5" fill="#FFFFFF" />
              <path
                d="M51 74C51 66.82 56.82 61 64 61C68.6 61 72.64 63.38 74.95 66.98"
                stroke="#2B8A7E"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d="M77 74C77 81.18 71.18 87 64 87C59.4 87 55.36 84.62 53.05 81.02"
                stroke="#2B8A7E"
                strokeWidth="7"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
            {t('app.title')}
          </h1>

          {/* Desktop segmented tabs */}
          <div className="ml-2 hidden md:block">
            {renderSegmentedTabs(false)}
          </div>
        </div>

        {/* Right Primary CTA aligned with capsule height */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => openForm(null)}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-[12px] font-medium leading-none text-white transition-colors sub-hover-primary whitespace-nowrap select-none"
          >
            <Plus className="size-3.5 shrink-0" />
            <span className="hidden sm:inline leading-none">
              {t('app.newSubscription')}
            </span>
            <span className="sm:hidden leading-none">{t('app.newShort')}</span>
          </button>
        </div>
      </header>

      {/* Mobile level-1 tab bar */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        {renderSegmentedTabs(true)}
      </div>

      {/* Main fluid full-width scrollable workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {tab === 'ledger' && (
          <div className="space-y-4">
            {/* 4 Interactive KPI Cards */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <button
                type="button"
                onClick={() =>
                  setStatusFilter((prev) => (prev === 'active' ? 'all' : 'active'))
                }
                className={`sub-card-hover rounded-2xl bg-[var(--block)] p-4 text-left ${
                  statusFilter === 'active'
                    ? 'sub-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-2)]">
                    {t('kpi.monthlyFixed')}
                  </span>
                  <TrendingUp className="size-4 shrink-0 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--text)] tabular-nums">
                  {formatMoney(kpi.monthlyFixedCostCny, 'CNY')}
                </div>
                <div className="mt-1 text-[12px] text-[var(--text-3)] tabular-nums">
                  {kpi.activeCount} {t('kpi.activeSuffix')}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('dashboard')}
                className="sub-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-2)]">
                    {t('kpi.annualFixed')}
                  </span>
                  <Layers className="size-4 shrink-0 text-[var(--info-text)]" />
                </div>
                <div className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--text)] tabular-nums">
                  {formatMoney(kpi.annualFixedCostCny, 'CNY')}
                </div>
                <div className="mt-1 text-[12px] text-[var(--text-3)]">
                  {t('kpi.annualSub')}
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setStatusFilter((prev) =>
                    prev === 'expiring' ? 'all' : 'expiring',
                  )
                }
                className={`sub-card-hover rounded-2xl bg-[var(--block)] p-4 text-left ${
                  statusFilter === 'expiring'
                    ? 'sub-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-2)]">
                    {t('kpi.expiring')}
                  </span>
                  <CalendarClock className="size-4 shrink-0 text-[var(--warning-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                  <span className="text-[22px] font-semibold tracking-tight text-[var(--text)]">
                    {kpi.expiringCount}
                  </span>
                  <span className="text-[12px] font-medium text-[var(--warning-text)]">
                    {formatMoney(kpi.upcoming30dAmountCny, 'CNY', true)}
                  </span>
                </div>
                <div className="mt-1 text-[12px] text-[var(--text-3)]">
                  {t('kpi.expiringSub')}
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setStatusFilter((prev) =>
                    prev === 'zombie' ? 'all' : 'zombie',
                  )
                }
                className={`sub-card-hover rounded-2xl bg-[var(--block)] p-4 text-left ${
                  statusFilter === 'zombie'
                    ? 'sub-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-2)]">
                    {t('kpi.zombieRisk')}
                  </span>
                  <AlertTriangle className="size-4 shrink-0 text-[var(--danger-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                  <span className="text-[22px] font-semibold tracking-tight text-[var(--text)]">
                    {kpi.zombieRiskCount}
                  </span>
                  <span className="text-[12px] text-[var(--text-3)]">
                    / {kpi.autoRenewCount} {t('filter.autoRenewOnly')}
                  </span>
                </div>
                <div className="mt-1 text-[12px] text-[var(--text-3)]">
                  {t('kpi.zombieSub')}
                </div>
              </button>
            </div>

            {/* Filter & Export Toolbar */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {/* Search input */}
                <div className="relative min-w-0 flex-1 basis-full md:max-w-xs md:basis-auto">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder={t('filter.searchPlaceholder')}
                    className="sub-input with-icon pr-8"
                  />
                  {keyword && (
                    <button
                      type="button"
                      onClick={() => setKeyword('')}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>

                {/* Desktop inline filter pills */}
                <div className="hidden items-center gap-2 md:flex">
                  <AppSelect
                    variant="pill"
                    value={categoryFilter}
                    onValueChange={setCategoryFilter}
                    options={[
                      { value: 'all', label: t('filter.allCategories') },
                      ...ALL_CATEGORIES.map((c) => ({
                        value: c,
                        label: t(`cat.${c}`),
                      })),
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={departmentFilter}
                    onValueChange={setDepartmentFilter}
                    options={[
                      { value: 'all', label: t('filter.allDepartments') },
                      ...departments.map((d) => ({ value: d, label: d })),
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('filter.allStatus') },
                      { value: 'active', label: t('status.active') },
                      { value: 'expiring', label: t('status.expiring') },
                      { value: 'zombie', label: t('status.zombie') },
                      { value: 'paused', label: t('status.paused') },
                      { value: 'archived', label: t('status.archived') },
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={autoRenewFilter}
                    onValueChange={setAutoRenewFilter}
                    options={[
                      { value: 'all', label: t('filter.allRenewMode') },
                      { value: 'true', label: t('filter.autoRenewOnly') },
                      { value: 'false', label: t('filter.manualRenewOnly') },
                    ]}
                  />
                </div>

                {/* Mobile filter button */}
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen((v) => !v)}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium md:hidden ${
                    activeFilterCount > 0 || mobileFiltersOpen
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)]'
                  }`}
                >
                  <Filter className="size-3.5" />
                  <span>{t('filter.more')}</span>
                  {activeFilterCount > 0 && (
                    <span className="inline-flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[10px] font-semibold leading-none text-white tabular-nums">
                      <span>{activeFilterCount}</span>
                    </span>
                  )}
                </button>

                {/* Reset button ONLY shown when filters active */}
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-[12px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)] whitespace-nowrap"
                  >
                    <RotateCcw className="size-3" />
                    <span>{t('filter.reset')}</span>
                  </button>
                )}

                {/* Batch Import + Export Actions */}
                <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    onClick={openImport}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-[12px] font-medium text-[var(--text-2)] transition-colors sub-hover-block hover:text-[var(--text)] whitespace-nowrap"
                  >
                    <Upload className="size-3.5 shrink-0" />
                    <span>{t('import.button')}</span>
                  </button>
                  <DropdownMenu.Root>
                    <DropdownMenu.Trigger asChild>
                      <button
                        type="button"
                        disabled={exporting || items.length === 0}
                        className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-[12px] font-medium text-[var(--text-2)] transition-colors sub-hover-block hover:text-[var(--text)] disabled:opacity-50 whitespace-nowrap"
                      >
                        <Download className="size-3.5 shrink-0" />
                        <span>{t('filter.export')}</span>
                      </button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content
                        align="end"
                        sideOffset={4}
                        collisionPadding={overlayCollisionPadding()}
                        className="z-[90] min-w-44 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                        style={{ boxShadow: 'var(--overlay-shadow)' }}
                      >
                        <DropdownMenu.Item
                          onSelect={() => void handleExport('xlsx')}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                        >
                          <FileSpreadsheet className="size-4 text-[var(--primary-text)]" />
                          <span>{t('filter.exportExcel')}</span>
                        </DropdownMenu.Item>
                        <DropdownMenu.Item
                          onSelect={() => void handleExport('csv')}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                        >
                          <FileText className="size-4 text-[var(--info-text)]" />
                          <span>{t('filter.exportCsv')}</span>
                        </DropdownMenu.Item>
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
                </div>
              </div>

              {/* Mobile collapsible filter panel */}
              {mobileFiltersOpen && (
                <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[var(--block)] p-3 md:hidden">
                  <AppSelect
                    value={categoryFilter}
                    onValueChange={setCategoryFilter}
                    options={[
                      { value: 'all', label: t('filter.allCategories') },
                      ...ALL_CATEGORIES.map((c) => ({
                        value: c,
                        label: t(`cat.${c}`),
                      })),
                    ]}
                  />
                  <AppSelect
                    value={departmentFilter}
                    onValueChange={setDepartmentFilter}
                    options={[
                      { value: 'all', label: t('filter.allDepartments') },
                      ...departments.map((d) => ({ value: d, label: d })),
                    ]}
                  />
                  <AppSelect
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('filter.allStatus') },
                      { value: 'active', label: t('status.active') },
                      { value: 'expiring', label: t('status.expiring') },
                      { value: 'zombie', label: t('status.zombie') },
                      { value: 'paused', label: t('status.paused') },
                      { value: 'archived', label: t('status.archived') },
                    ]}
                  />
                  <AppSelect
                    value={autoRenewFilter}
                    onValueChange={setAutoRenewFilter}
                    options={[
                      { value: 'all', label: t('filter.allRenewMode') },
                      { value: 'true', label: t('filter.autoRenewOnly') },
                      { value: 'false', label: t('filter.manualRenewOnly') },
                    ]}
                  />
                </div>
              )}
            </div>

            {/* Empty State */}
            {hasLoaded && items.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
                <Layers className="mb-3 size-9 text-[var(--text-4)]" />
                <div className="text-[14px] font-medium text-[var(--text)]">
                  {t('table.emptyTitle')}
                </div>
                <div className="mt-1 max-w-md text-[12px] text-[var(--text-3)]">
                  {t('table.emptyDesc')}
                </div>
              </div>
            ) : (
              <>
                {/* Desktop Full-bleed Data Table (>= 768px) */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[12px] font-medium text-[var(--text-3)]">
                          <th className="py-3 pr-3 pl-4 whitespace-nowrap">
                            {t('table.service')}
                          </th>
                          <th className="px-3 py-3 whitespace-nowrap">
                            {t('table.categoryDept')}
                          </th>
                          <th className="px-3 py-3 text-right whitespace-nowrap">
                            {t('table.cycleAmount')}
                          </th>
                          <th className="px-3 py-3 text-right whitespace-nowrap">
                            {t('table.monthlyCost')}
                          </th>
                          <th className="px-3 py-3 whitespace-nowrap">
                            {t('table.nextDue')}
                          </th>
                          <th className="px-3 py-3 whitespace-nowrap">
                            {t('table.owner')}
                          </th>
                          <th className="px-3 py-3 whitespace-nowrap">
                            {t('table.status')}
                          </th>
                          <th className="py-3 pr-4 pl-2 text-right whitespace-nowrap">
                            {t('table.actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)] text-[13px]">
                        {items.map((s) => (
                          <tr
                            key={s.id}
                            onClick={() => openDetail(s.id)}
                            className="cursor-pointer transition-colors sub-hover-block"
                          >
                            <td className="py-3.5 pr-3 pl-4">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-[var(--text)]">
                                  {s.name}
                                </span>
                                <AutoRenewBadge
                                  autoRenew={s.autoRenew}
                                  isZombieRisk={s.isZombieRisk}
                                />
                                <PriceChangeBadge percent={s.priceChangePercent} />
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-3)]">
                                <span className="tabular-nums">{s.subNo}</span>
                                {s.vendor && <span>{s.vendor}</span>}
                                <SeatUsageBadge
                                  seatManaged={s.seatManaged}
                                  summary={s.seatSummary}
                                />
                              </div>
                            </td>
                            <td className="px-3 py-3.5">
                              <div className="flex flex-col items-start gap-1">
                                <CategoryBadge category={s.category} />
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[12px] text-[var(--text-3)]">
                                    {s.department || '-'}
                                  </span>
                                  <AllocationBadge allocations={s.allocations} />
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-3.5 text-right whitespace-nowrap tabular-nums">
                              <div className="font-semibold text-[var(--text)]">
                                {formatMoney(s.amount, s.currency)}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                <CycleText
                                  cycle={s.billingCycle}
                                  customDays={s.customCycleDays}
                                />
                                {s.currency !== 'CNY' &&
                                  ` · ${formatMoney(s.amountCny, 'CNY')}`}
                              </div>
                            </td>
                            <td className="px-3 py-3.5 text-right whitespace-nowrap tabular-nums">
                              <span className="font-medium text-[var(--primary-text)]">
                                {s.status === 'active'
                                  ? formatMoney(s.monthlyCostCny, 'CNY')
                                  : '-'}
                              </span>
                            </td>
                            <td className="px-3 py-3.5 whitespace-nowrap">
                              <div className="font-medium text-[var(--text)] tabular-nums">
                                {s.nextBillingDate}
                              </div>
                              <DueCountdownText
                                daysUntilDue={s.daysUntilDue}
                                status={s.status}
                              />
                            </td>
                            <td className="px-3 py-3.5 whitespace-nowrap">
                              <UserChip
                                userid={s.ownerId}
                                name={s.ownerName}
                                avatar={s.ownerAvatar}
                              />
                            </td>
                            <td className="px-3 py-3.5 whitespace-nowrap">
                              <StatusBadge
                                status={s.effectiveStatus}
                                isOverdue={s.isOverdue}
                              />
                            </td>
                            <td className="py-3.5 pr-4 pl-2 text-right whitespace-nowrap">
                              <ChevronRight className="ml-auto size-4 text-[var(--text-3)]" />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards (< 768px) */}
                <div className="space-y-2.5 md:hidden">
                  {items.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => openDetail(s.id)}
                      className="flex w-full flex-col gap-2.5 rounded-2xl bg-[var(--block)] p-4 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px] font-semibold text-[var(--text)]">
                            {s.name}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[var(--text-3)]">
                            <span>{s.vendor || s.subNo}</span>
                            {s.department && <span>{s.department}</span>}
                          </div>
                        </div>
                        <StatusBadge
                          status={s.effectiveStatus}
                          isOverdue={s.isOverdue}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <CategoryBadge category={s.category} />
                        <AutoRenewBadge
                          autoRenew={s.autoRenew}
                          isZombieRisk={s.isZombieRisk}
                        />
                        <PriceChangeBadge percent={s.priceChangePercent} />
                        <SeatUsageBadge
                          seatManaged={s.seatManaged}
                          summary={s.seatSummary}
                        />
                        <AllocationBadge allocations={s.allocations} />
                      </div>

                      <div className="flex items-end justify-between gap-3 border-t border-[var(--separator)] pt-2.5 tabular-nums">
                        <div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {t('table.nextDue')}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[12px]">
                            <span className="font-medium text-[var(--text)]">
                              {s.nextBillingDate}
                            </span>
                            <DueCountdownText
                              daysUntilDue={s.daysUntilDue}
                              status={s.status}
                            />
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[15px] font-semibold text-[var(--text)]">
                            {formatMoney(s.amount, s.currency)}
                          </div>
                          <div className="text-[11px] text-[var(--primary-text)]">
                            {s.status === 'active'
                              ? `${formatMoney(s.monthlyCostCny, 'CNY')}/${t('dashboard.monthlyLabel')}`
                              : t(`status.${s.status}`)}
                          </div>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'dashboard' && (
          <Suspense fallback={null}>
            <CostDashboardView
              summary={dashboardSummary}
              isAdmin={Boolean(me?.isAdmin)}
              existingDepartments={departments}
              onSelectSubscription={openDetail}
              onMutated={handleMutated}
            />
          </Suspense>
        )}

        {tab === 'calendar' && (
          <Suspense fallback={null}>
            <CalendarView
              refreshKey={refreshKey}
              onSelectSubscription={openDetail}
            />
          </Suspense>
        )}

        {tab === 'alerts' && (
          <Suspense fallback={null}>
            <AlertSettingsView
              isAdmin={Boolean(me?.isAdmin)}
              onSelectSubscription={openDetail}
            />
          </Suspense>
        )}
      </main>

      {/* Lazy-mounted Detail Drawer */}
      {detailMounted && (
        <Suspense fallback={null}>
          <SubscriptionDetailDrawer
            subscriptionId={selectedId}
            onClose={() => setSelectedId(null)}
            onEdit={(sub) => {
              setSelectedId(null)
              openForm(sub)
            }}
            onMutated={handleMutated}
          />
        </Suspense>
      )}

      {/* Lazy-mounted Create/Edit Form Drawer */}
      {formMounted && (
        <Suspense fallback={null}>
          <SubscriptionFormDrawer
            open={formOpen}
            editing={editingSub}
            me={me}
            existingDepartments={departments}
            onClose={() => setFormOpen(false)}
            onSaved={() => handleMutated()}
          />
        </Suspense>
      )}

      {/* Lazy-mounted Batch Import Drawer */}
      {importMounted && (
        <Suspense fallback={null}>
          <ImportSubscriptionsDrawer
            open={importOpen}
            onClose={() => setImportOpen(false)}
            onImported={handleMutated}
          />
        </Suspense>
      )}
    </div>
  )
}
