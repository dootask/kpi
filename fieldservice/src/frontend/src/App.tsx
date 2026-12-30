import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  BellOff,
  CalendarClock,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Wrench,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AppSelect } from '@/components/AppSelect'
import type { OrderDetailInnerTab } from '@/components/OrderDetailDrawer'
import {
  PriorityBadge,
  ServiceTypeBadge,
  StatusBadge,
} from '@/components/StatusBadge'
import {
  arriveTask,
  departTask,
  downloadOrdersCsv,
  downloadReportPdf,
  enqueueOfflineEvent,
  fetchMe,
  fetchOrders,
  fetchReports,
  fetchSlaMetrics,
  loadOfflineQueue,
  muteTaskSla,
} from '@/lib/api'
import { confirmAction, HostProvider, showToast, useHost } from '@/lib/dootask'
import { readEmbedFlags } from '@/lib/embed'
import { formatTimeInZone, useT } from '@/lib/i18n'
import type {
  MeResponse,
  OfflineQueuedEvent,
  ServiceOrder,
  ServiceReport,
  SLAMetrics,
} from '@/lib/types'

const OrderDetailDrawer = lazy(() => import('@/components/OrderDetailDrawer'))
const CreateOrderDrawer = lazy(() => import('@/components/CreateOrderDrawer'))
const CsvImportDrawer = lazy(() => import('@/components/CsvImportDrawer'))
const OfflineSyncDrawer = lazy(() => import('@/components/OfflineSyncDrawer'))
const PublicSharePage = lazy(() => import('@/components/PublicSharePage'))

type MainTab = 'orders' | 'schedule' | 'sla' | 'reports'

function BrandIcon() {
  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white">
      <Wrench className="h-4 w-4" />
    </div>
  )
}

function Workbench() {
  const { t, locale } = useT()
  const { status: hostStatus, hosted, theme } = useHost()
  const embedFlags = readEmbedFlags()

  const [activeTab, setActiveTab] = useState<MainTab>('orders')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [orders, setOrders] = useState<ServiceOrder[]>([])
  const [totalOrders, setTotalOrders] = useState(0)
  const [sla, setSla] = useState<SLAMetrics | null>(null)
  const [reports, setReports] = useState<ServiceReport[]>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [authError, setAuthError] = useState(false)

  // Explicit structured filters (NO global search: protocol!)
  const [customerFilter, setCustomerFilter] = useState('')
  const [siteFilter, setSiteFilter] = useState('')
  const [skillFilter, setSkillFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)

  // Drawers
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null)
  const [detailInitialTab, setDetailInitialTab] =
    useState<OrderDetailInnerTab>('overview')
  const [detailOpen, setDetailOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [offlineOpen, setOfflineOpen] = useState(false)
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedEvent[]>(() =>
    loadOfflineQueue(),
  )

  const customerInputRef = useRef<HTMLInputElement | null>(null)
  const deepLinkConsumed = useRef(false)

  // Bare '/' shortcut focuses customer filter input (never hijack Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      e.preventDefault()
      customerInputRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const loadData = useCallback(async () => {
    if (embedFlags.shareToken) return
    setLoading(true)
    try {
      const [meRes, ordersRes] = await Promise.all([
        fetchMe(),
        fetchOrders({
          customer: customerFilter.trim(),
          site: siteFilter.trim(),
          skill: skillFilter.trim(),
          status: statusFilter,
          serviceType: typeFilter,
          pageSize: 50,
        }),
      ])
      setMe(meRes)
      setOrders(ordersRes.items)
      setTotalOrders(ordersRes.total)
      setAuthError(false)
      setHasLoaded(true)

      if (activeTab === 'sla') {
        const slaRes = await fetchSlaMetrics({
          customer: customerFilter.trim(),
          site: siteFilter.trim(),
        })
        setSla(slaRes)
      } else if (activeTab === 'reports') {
        const repRes = await fetchReports()
        setReports(repRes.items)
      }
    } catch (e: unknown) {
      const errStatus = (e as { status?: number })?.status
      if (errStatus === 401) {
        setAuthError(true)
      } else {
        await showToast('error', String(e))
      }
      setHasLoaded(true)
    } finally {
      setLoading(false)
    }
  }, [
    embedFlags.shareToken,
    customerFilter,
    siteFilter,
    skillFilter,
    statusFilter,
    typeFilter,
    activeTab,
  ])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadData()
  }, [hostStatus, loadData])

  // Consume deep-link query params from global unified search after initial load
  useEffect(() => {
    if (!hasLoaded || authError || embedFlags.shareToken || deepLinkConsumed.current) {
      return
    }
    const sp = new URLSearchParams(window.location.search)
    const orderId = (sp.get('order_id') || sp.get('orderId') || '').trim()
    const detailTabParam = (sp.get('detail_tab') || '').trim()
    const tabParam = (sp.get('tab') || '').trim()
    const customerParam = (sp.get('customer') || '').trim()
    const siteParam = (sp.get('site') || '').trim()
    const reportIdParam = (sp.get('report_id') || '').trim()

    if (
      !orderId &&
      !tabParam &&
      !customerParam &&
      !siteParam &&
      !reportIdParam
    ) {
      return
    }

    deepLinkConsumed.current = true
    for (const k of [
      'order_id',
      'orderId',
      'detail_tab',
      'tab',
      'customer',
      'site',
      'report_id',
    ]) {
      sp.delete(k)
    }
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    const validMainTabs: MainTab[] = ['orders', 'schedule', 'sla', 'reports']
    if (validMainTabs.includes(tabParam as MainTab)) {
      setActiveTab(tabParam as MainTab)
    }
    if (customerParam) {
      setCustomerFilter(customerParam)
    }
    if (siteParam) {
      setSiteFilter(siteParam)
    }
    if (orderId) {
      const validDetailTabs: OrderDetailInnerTab[] = [
        'overview',
        'checkin',
        'checklist',
        'materials',
        'reports',
        'events',
      ]
      const nextInnerTab: OrderDetailInnerTab = validDetailTabs.includes(
        detailTabParam as OrderDetailInnerTab,
      )
        ? (detailTabParam as OrderDetailInnerTab)
        : reportIdParam
          ? 'reports'
          : 'overview'
      setDetailInitialTab(nextInnerTab)
      setDetailOrderId(orderId)
      setDetailOpen(true)
    }
  }, [hasLoaded, authError, embedFlags.shareToken])

  // Public customer-scoped share page
  if (embedFlags.shareToken) {
    return (
      <Suspense fallback={null}>
        <PublicSharePage
          token={embedFlags.shareToken}
          embed={embedFlags.embed}
          hideHeader={embedFlags.hideHeader}
        />
      </Suspense>
    )
  }

  const hasActiveFilters =
    customerFilter.trim() !== '' ||
    siteFilter.trim() !== '' ||
    skillFilter.trim() !== '' ||
    statusFilter !== 'all' ||
    typeFilter !== 'all'

  const activeFilterCount =
    (customerFilter.trim() ? 1 : 0) +
    (siteFilter.trim() ? 1 : 0) +
    (skillFilter.trim() ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (typeFilter !== 'all' ? 1 : 0)

  function resetFilters() {
    setCustomerFilter('')
    setSiteFilter('')
    setSkillFilter('')
    setStatusFilter('all')
    setTypeFilter('all')
  }

  function openDetail(orderId: string) {
    setDetailInitialTab('overview')
    setDetailOrderId(orderId)
    setDetailOpen(true)
  }

  async function quickDepart(order: ServiceOrder) {
    const tk = order.primaryTask
    if (!tk) return
    try {
      await departTask(tk.id, { lat: 31.224, lng: 121.448, accuracyM: 12 })
      await showToast('success', locale === 'zh' ? `${order.orderNo} 已出发打卡` : `${order.orderNo} departed`)
      void loadData()
    } catch (e) {
      await showToast('error', String(e))
    }
  }

  async function quickArrive(order: ServiceOrder) {
    const tk = order.primaryTask
    if (!tk) return
    try {
      const res = await arriveTask(tk.id, { lat: 31.2298, lng: 121.4566, accuracyM: 9.5 })
      await showToast(
        'success',
        res.deduplicated
          ? locale === 'zh'
            ? '重复到场已自动去重'
            : 'Duplicate arrival deduplicated'
          : locale === 'zh'
            ? `${order.orderNo} 已高可信到场签到`
            : `${order.orderNo} arrived`,
      )
      void loadData()
    } catch (e) {
      await showToast('error', String(e))
    }
  }

  async function quickQueueOffline(order: ServiceOrder) {
    const tk = order.primaryTask
    if (!tk) return
    const evType = !tk.departAt ? 'depart' : !tk.arrivalAt ? 'arrive' : 'note'
    const payload =
      evType === 'arrive'
        ? {
            fallbackMethod: 'photo',
            lowTrustReason: '弱网地下机房无 GPS，离线暂存现场铭牌照片兜底',
          }
        : evType === 'depart'
          ? { lat: 31.224, lng: 121.448, accuracyM: 15 }
          : { note: '弱网现场巡检记录离线缓存' }
    const next = enqueueOfflineEvent({
      taskId: tk.id,
      orderNo: order.orderNo,
      eventType: evType,
      occurredAt: new Date().toISOString(),
      payload,
    })
    setOfflineQueue(next)
    await showToast(
      'info',
      locale === 'zh'
        ? `已暂存离线事件 (${evType}) 至本地队列，当前共 ${next.length} 条`
        : `Queued offline event (${evType}); ${next.length} pending`,
    )
  }

  async function handleMuteSla(taskId: string, orderNo: string) {
    const ok = await confirmAction({
      title: locale === 'zh' ? `静默 ${orderNo} 的 SLA 升级提醒？` : `Mute SLA alerts for ${orderNo}?`,
      content:
        locale === 'zh'
          ? '静默 4 小时期间将合并抑制重复逾期升级通知，仍保留看板逾期状态。'
          : 'Suppresses repeated escalation notifications for 4 hours while keeping overdue visibility.',
    })
    if (!ok) return
    try {
      await muteTaskSla(taskId, 4)
      await showToast('success', locale === 'zh' ? '已设置 4 小时升级静默窗口' : 'SLA muted for 4h')
      void loadData()
    } catch (e) {
      await showToast('error', String(e))
    }
  }

  const navItems: Array<{ key: MainTab; label: string; badge?: number }> = [
    { key: 'orders', label: t('tabOrders') },
    { key: 'schedule', label: t('tabSchedule') },
    {
      key: 'sla',
      label: t('tabSla'),
      badge: me?.dashboard.overdueSlaCount || undefined,
    },
    { key: 'reports', label: t('tabReports') },
  ]

  const dash = me?.dashboard

  return (
    <div className="flex h-full flex-col bg-transparent text-[var(--text)]">
      <Toaster theme={theme} position="top-center" richColors />

      {/* Header */}
      <header className="fs-header flex shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5 md:gap-4">
          <div className="flex min-w-0 items-center gap-2">
            <BrandIcon />
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('appName')}
            </h1>
          </div>

          {/* Desktop Segmented Tabs */}
          <nav
            aria-label="Primary"
            className="hidden h-8 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {navItems.map((item) => {
              const active = activeTab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span className="leading-none">{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                      <span>{item.badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right Actions (aligned to --capsule-height) */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setOfflineOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] whitespace-nowrap select-none"
          >
            <CloudUpload className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline leading-none">{t('offlineQueue')}</span>
            {offlineQueue.length > 0 && (
              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                <span>{offlineQueue.length}</span>
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] whitespace-nowrap select-none"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline leading-none">{t('newOrder')}</span>
            <span className="sm:hidden leading-none">{t('newOrderShort')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Segmented Tab Bar */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="fs-no-scrollbar flex overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {navItems.map((item) => {
            const active = activeTab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`inline-flex h-[28px] flex-1 shrink-0 items-center justify-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError && !hosted ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center">
            <div className="text-sm font-semibold text-[var(--text)]">{t('appName')}</div>
            <p className="mt-1.5 text-xs text-[var(--text-2)]">{t('standaloneHint')}</p>
          </div>
        ) : activeTab === 'orders' ? (
          <div className="space-y-4">
            {/* KPI Row */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="fs-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('kpiTotal')}</div>
                <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
                  {dash?.totalOrders ?? totalOrders}
                </div>
              </div>
              <div className="fs-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('kpiInProgress')}</div>
                <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
                  {dash?.inProgressOrders ?? 0}
                </div>
              </div>
              <div className="fs-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('kpiOverdue')}</div>
                <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--danger-text)]">
                  {dash?.overdueSlaCount ?? 0}
                </div>
              </div>
              <div className="fs-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('kpiPendingExtra')}</div>
                <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--warning-text)]">
                  {dash?.pendingExtraMaterialCount ?? 0}
                </div>
              </div>
            </div>

            {/* Filter & Action Toolbar */}
            <div className="rounded-2xl bg-[var(--block)] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={customerInputRef}
                  value={customerFilter}
                  onChange={(e) => setCustomerFilter(e.target.value)}
                  placeholder={t('filterCustomer')}
                  className="fs-input min-w-[120px] flex-1 sm:max-w-[160px]"
                />
                <div className="hidden items-center gap-2 md:flex">
                  <input
                    value={siteFilter}
                    onChange={(e) => setSiteFilter(e.target.value)}
                    placeholder={t('filterSite')}
                    className="fs-input w-28"
                  />
                  <input
                    value={skillFilter}
                    onChange={(e) => setSkillFilter(e.target.value)}
                    placeholder={t('filterSkill')}
                    className="fs-input w-24"
                  />
                  <div className="w-32">
                    <AppSelect
                      value={statusFilter}
                      onValueChange={setStatusFilter}
                      options={[
                        { value: 'all', label: t('allStatuses') },
                        { value: 'draft', label: t('status_draft') },
                        { value: 'assigned', label: t('status_assigned') },
                        { value: 'en_route', label: t('status_en_route') },
                        { value: 'on_site', label: t('status_on_site') },
                        { value: 'working', label: t('status_working') },
                        { value: 'pending_customer', label: t('status_pending_customer') },
                        { value: 'completed', label: t('status_completed') },
                        { value: 'revisit_required', label: t('status_revisit_required') },
                        { value: 'cancelled', label: t('status_cancelled') },
                      ]}
                    />
                  </div>
                  <div className="w-32">
                    <AppSelect
                      value={typeFilter}
                      onValueChange={setTypeFilter}
                      options={[
                        { value: 'all', label: t('allTypes') },
                        { value: 'repair', label: t('type_repair') },
                        { value: 'inspect', label: t('type_inspect') },
                        { value: 'install', label: t('type_install') },
                        { value: 'followup', label: t('type_followup') },
                      ]}
                    />
                  </div>
                </div>

                {/* Mobile filter button */}
                <button
                  type="button"
                  onClick={() => setMobileFilterOpen((v) => !v)}
                  className="fs-btn-secondary md:hidden"
                >
                  <Filter className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '筛选' : 'Filter'}</span>
                  {activeFilterCount > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                      <span>{activeFilterCount}</span>
                    </span>
                  )}
                </button>

                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="fs-btn-secondary"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {t('resetFilters')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="fs-btn-secondary hidden sm:inline-flex"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {t('importCsv')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadOrdersCsv({
                        customer: customerFilter.trim(),
                        site: siteFilter.trim(),
                        skill: skillFilter.trim(),
                        status: statusFilter,
                        serviceType: typeFilter,
                      }).catch((e) => showToast('error', String(e)))
                    }
                    className="fs-btn-secondary hidden sm:inline-flex"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t('exportCsv')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadData()}
                    aria-label={t('refresh')}
                    className="fs-btn-secondary px-2.5"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {mobileFilterOpen && (
                <div className="grid grid-cols-1 gap-2 border-t border-[var(--separator)] pt-3 md:hidden">
                  <input
                    value={siteFilter}
                    onChange={(e) => setSiteFilter(e.target.value)}
                    placeholder={t('filterSite')}
                    className="fs-input"
                  />
                  <input
                    value={skillFilter}
                    onChange={(e) => setSkillFilter(e.target.value)}
                    placeholder={t('filterSkill')}
                    className="fs-input"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <AppSelect
                      value={statusFilter}
                      onValueChange={setStatusFilter}
                      options={[
                        { value: 'all', label: t('allStatuses') },
                        { value: 'draft', label: t('status_draft') },
                        { value: 'assigned', label: t('status_assigned') },
                        { value: 'working', label: t('status_working') },
                        { value: 'pending_customer', label: t('status_pending_customer') },
                        { value: 'completed', label: t('status_completed') },
                        { value: 'revisit_required', label: t('status_revisit_required') },
                      ]}
                    />
                    <AppSelect
                      value={typeFilter}
                      onValueChange={setTypeFilter}
                      options={[
                        { value: 'all', label: t('allTypes') },
                        { value: 'repair', label: t('type_repair') },
                        { value: 'inspect', label: t('type_inspect') },
                        { value: 'install', label: t('type_install') },
                        { value: 'followup', label: t('type_followup') },
                      ]}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              {!hasLoaded && loading ? (
                <div className="p-8 text-center text-sm text-[var(--text-3)]">{t('loading')}</div>
              ) : orders.length === 0 ? (
                <div className="p-10 text-center text-sm text-[var(--text-3)]">{t('noOrders')}</div>
              ) : (
                <div className="min-w-0 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                        <th className="py-3 pr-2.5 pl-4 font-medium whitespace-nowrap">{t('colOrderNo')}</th>
                        <th className="px-2.5 py-3 font-medium whitespace-nowrap">{t('colCustomerSite')}</th>
                        <th className="px-2.5 py-3 font-medium whitespace-nowrap">{t('colTypePriority')}</th>
                        <th className="px-2.5 py-3 font-medium whitespace-nowrap">{t('colTech')}</th>
                        <th className="px-2.5 py-3 font-medium whitespace-nowrap">{t('colStatus')}</th>
                        <th className="py-3 pr-4 pl-2.5 text-right font-medium whitespace-nowrap">{t('colSla')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {orders.map((o) => (
                        <tr
                          key={o.id}
                          onClick={() => openDetail(o.id)}
                          className="fs-hover-block cursor-pointer"
                        >
                          <td className="py-3 pr-2.5 pl-4">
                            <div className="font-mono text-xs font-semibold text-[var(--text)] whitespace-nowrap">
                              {o.orderNo}
                            </div>
                            <div className="mt-0.5 max-w-[210px] truncate text-[var(--text-2)]">
                              {o.equipmentCode} · {o.title}
                            </div>
                          </td>
                          <td className="px-2.5 py-3">
                            <div className="font-medium text-[var(--text)]">{o.customerName}</div>
                            <div className="mt-0.5 max-w-[165px] truncate text-[11px] text-[var(--text-3)]">
                              {o.siteName}
                            </div>
                          </td>
                          <td className="px-2.5 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <ServiceTypeBadge type={o.serviceType} />
                              <PriorityBadge priority={o.priority} />
                            </div>
                          </td>
                          <td className="px-2.5 py-3 whitespace-nowrap">
                            <div className="font-medium text-[var(--text)]">
                              {o.primaryTask?.primaryTechName || '—'}
                            </div>
                            {o.primaryTask?.checkinTrust === 'low' && (
                              <span className="text-[11px] text-[var(--warning-text)]">{t('trust_low')}</span>
                            )}
                          </td>
                          <td className="px-2.5 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <StatusBadge status={o.status} />
                              {o.pendingExtraCount > 0 && (
                                <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                                  +{o.pendingExtraCount}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 pr-4 pl-2.5 text-right whitespace-nowrap tabular-nums">
                            <div className={o.slaOverdue ? 'font-semibold text-[var(--danger-text)]' : 'text-[var(--text-2)]'}>
                              {formatTimeInZone(o.slaDueAt, o.timezone)}
                            </div>
                            <div className="text-[11px] text-[var(--text-3)]">SLA {o.slaHours}h</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Mobile Cards (<768px) */}
            <div className="space-y-3 md:hidden">
              {!hasLoaded && loading ? (
                <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-sm text-[var(--text-3)]">
                  {t('loading')}
                </div>
              ) : orders.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-sm text-[var(--text-3)]">
                  {t('noOrders')}
                </div>
              ) : (
                orders.map((o) => (
                  <div
                    key={o.id}
                    onClick={() => openDetail(o.id)}
                    className="fs-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-semibold text-[var(--text-2)]">
                          {o.orderNo}
                        </div>
                        <div className="mt-0.5 text-sm font-semibold text-[var(--text)]">
                          {o.title}
                        </div>
                      </div>
                      <StatusBadge status={o.status} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                      <span>{o.customerName}</span>
                      <span>{o.equipmentCode}</span>
                      <span>{o.primaryTask?.primaryTechName || '—'}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        <ServiceTypeBadge type={o.serviceType} />
                        <PriorityBadge priority={o.priority} />
                      </div>
                      <span
                        className={`tabular-nums ${
                          o.slaOverdue ? 'font-semibold text-[var(--danger-text)]' : 'text-[var(--text-3)]'
                        }`}
                      >
                        SLA {formatTimeInZone(o.slaDueAt, o.timezone)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : activeTab === 'schedule' ? (
          /* Technician Schedule & Field Quick Actions (large touch-friendly buttons) */
          <div className="space-y-3">
            {orders.map((o) => {
              const tk = o.primaryTask
              return (
                <div key={o.id} className="fs-card-hover rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--text-2)]">
                          {o.orderNo}
                        </span>
                        <StatusBadge status={o.status} />
                        {tk?.checkinTrust === 'low' && (
                          <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                            {t('trust_low')}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-[var(--text)]">{o.title}</h3>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-[var(--text-3)]" />
                          {o.customerName} · {o.siteName}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5 text-[var(--text-3)]" />
                          SLA {formatTimeInZone(o.slaDueAt, o.timezone)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Large touch-friendly field action buttons */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {tk && !tk.departAt && o.status !== 'completed' && o.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => void quickDepart(o)}
                        className="fs-btn-secondary min-h-[40px] flex-1 sm:min-h-0 sm:flex-none"
                      >
                        <MapPin className="h-4 w-4" />
                        {t('departAction')}
                      </button>
                    )}
                    {tk && !tk.arrivalAt && o.status !== 'completed' && o.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => void quickArrive(o)}
                        className="fs-btn-primary min-h-[40px] flex-1 sm:min-h-0 sm:flex-none"
                      >
                        <MapPin className="h-4 w-4" />
                        {t('arriveAction')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openDetail(o.id)}
                      className="fs-btn-secondary min-h-[40px] flex-1 sm:min-h-0 sm:flex-none"
                    >
                      {locale === 'zh' ? '进入现场作业' : 'Open Field Work'}
                    </button>
                    {o.status !== 'completed' && o.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => void quickQueueOffline(o)}
                        className="fs-btn-secondary min-h-[40px] sm:min-h-0"
                      >
                        <CloudUpload className="h-4 w-4" />
                        {t('queueOffline')}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : activeTab === 'sla' ? (
          /* SLA Dashboard */
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('slaFirstResponse')}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">
                  {sla?.avgFirstResponseMinutes ?? 0}{' '}
                  <span className="text-xs font-normal text-[var(--text-3)]">{t('minutes')}</span>
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('slaArrival')}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">
                  {sla?.avgArrivalMinutes ?? 0}{' '}
                  <span className="text-xs font-normal text-[var(--text-3)]">{t('minutes')}</span>
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('slaResolution')}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">
                  {sla?.avgResolutionMinutes ?? 0}{' '}
                  <span className="text-xs font-normal text-[var(--text-3)]">{t('minutes')}</span>
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('slaFirstFix')}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--primary-text)]">
                  {sla?.firstTimeFixRate ?? 0}%
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('slaRepeatRate')}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--warning-text)]">
                  {sla?.repeatVisitRate ?? 0}%
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('slaCompliance')}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">
                  {sla?.slaComplianceRate ?? 0}%
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Activity className="h-4 w-4 text-[var(--danger-text)]" />
                <span>{t('overdueListTitle')}</span>
              </div>
              {!sla || sla.overdueItems.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">{t('noOverdue')}</div>
              ) : (
                <div className="divide-y divide-[var(--separator)]">
                  {sla.overdueItems.map((row) => (
                    <div
                      key={row.taskId}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openDetail(row.orderId)}
                            className="font-mono font-semibold text-[var(--primary-text)] hover:underline"
                          >
                            {row.orderNo}
                          </button>
                          <StatusBadge status={row.status} />
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--danger-text)]">
                            <AlertTriangle className="h-3 w-3" />+{row.overdueMinutes} {t('minutes')}
                          </span>
                          {row.isMuted && (
                            <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-3)]">
                              {t('mutedTag')}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[var(--text)]">{row.title}</div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {row.customerName} · {row.siteName} · {locale === 'zh' ? '技师：' : 'Tech: '}
                          {row.primaryTechName || '—'} · {locale === 'zh' ? '升级负责人：' : 'Owner: '}
                          {row.projectOwnerName || '—'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleMuteSla(row.taskId, row.orderNo)}
                        className="fs-btn-secondary shrink-0"
                      >
                        <BellOff className="h-3.5 w-3.5" />
                        {t('muteSla')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Reports Archive */
          <div className="rounded-2xl bg-[var(--block)] overflow-hidden">
            {reports.length === 0 ? (
              <div className="p-10 text-center text-sm text-[var(--text-3)]">
                {locale === 'zh' ? '暂无已生成的服务报告' : 'No service reports yet'}
              </div>
            ) : (
              <div className="divide-y divide-[var(--separator)]">
                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="fs-hover-block flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <FileText className="h-4 w-4 text-[var(--primary-text)]" />
                        <button
                          type="button"
                          onClick={() => openDetail(rep.orderId)}
                          className="font-mono font-semibold text-[var(--text)] hover:text-[var(--primary-text)]"
                        >
                          {rep.orderNo} · v{rep.version}
                        </button>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            rep.status === 'signed'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : rep.status === 'superseded'
                                ? 'bg-[var(--fill)] text-[var(--text-3)]'
                                : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          }`}
                        >
                          {rep.status}
                        </span>
                      </div>
                      <div className="mt-1 text-[var(--text-2)]">
                        {rep.customerName} · {rep.siteName} · {rep.equipmentCode}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-3)]">
                        SHA-256: {rep.sha256}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          downloadReportPdf(rep.id, `${rep.orderNo || rep.id}-v${rep.version}.pdf`)
                        }
                        className="fs-btn-secondary"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {t('downloadPdf')}
                      </button>
                      <button
                        type="button"
                        onClick={() => openDetail(rep.orderId)}
                        className="fs-btn-secondary"
                      >
                        {t('viewDetail')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Independent <Suspense> per lazy Drawer */}
      <Suspense fallback={null}>
        <OrderDetailDrawer
          open={detailOpen}
          orderId={detailOrderId}
          initialTab={detailInitialTab}
          isAdmin={Boolean(me?.user.isAdmin)}
          onClose={() => setDetailOpen(false)}
          onUpdated={() => void loadData()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CreateOrderDrawer
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          templates={me?.templates ?? []}
          defaultTimezone={me?.defaultTimezone ?? 'Asia/Shanghai'}
          onCreated={(detail) => {
            void loadData()
            setDetailOrderId(detail.order.id)
            setDetailOpen(true)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CsvImportDrawer
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={() => void loadData()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <OfflineSyncDrawer
          open={offlineOpen}
          onClose={() => setOfflineOpen(false)}
          queue={offlineQueue}
          onQueueChange={setOfflineQueue}
          onSynced={() => void loadData()}
        />
      </Suspense>
    </div>
  )
}

export default function App() {
  return (
    <HostProvider>
      <Workbench />
    </HostProvider>
  )
}
