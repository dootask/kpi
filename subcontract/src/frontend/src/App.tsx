import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Download,
  FileWarning,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Truck,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import PortalView from '@/components/PortalView'
import {
  CountPill,
  QuantityProgressBar,
  StatusBadge,
} from '@/components/StatusBadges'
import type { DetailTab } from '@/components/OrderDetailDrawer'
import { api } from '@/lib/api'
import { downloadFileSafe, showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuthUser,
  DashboardData,
  OutboxEventRecord,
  QualityFeedbackRecord,
  ReceiptRecord,
  ShipmentRecord,
  SubOrderRecord,
  VendorRecord,
  VendorScorecard,
} from '@/lib/types'

// Separate React.lazy drawers — each rendered in its own independent <Suspense>
const CreateOrderDrawer = lazy(() => import('@/components/CreateOrderDrawer'))
const OrderDetailDrawer = lazy(() => import('@/components/OrderDetailDrawer'))
const QuickReceiveDrawer = lazy(() => import('@/components/QuickReceiveDrawer'))

type MainTab = 'orders' | 'shipments' | 'quality' | 'scorecards'

const VALID_MAIN_TABS = new Set<MainTab>(['orders', 'shipments', 'quality', 'scorecards'])
const VALID_DETAIL_TABS = new Set<DetailTab>([
  'overview',
  'shipments',
  'drawings',
  'quality',
  'grants',
  'audit',
])

interface DeepLinkParams {
  tab: MainTab | null
  orderId: string | null
  detailTab: DetailTab | null
  vendorId: string | null
  lotNo: string | null
}

function readDeepLinkParams(search: string): DeepLinkParams {
  const sp = new URLSearchParams(search)
  const rawTab = sp.get('tab')
  const tab = rawTab && VALID_MAIN_TABS.has(rawTab as MainTab) ? (rawTab as MainTab) : null
  const rawDetailTab = sp.get('detail_tab') ?? sp.get('detailTab')
  const detailTab =
    rawDetailTab && VALID_DETAIL_TABS.has(rawDetailTab as DetailTab)
      ? (rawDetailTab as DetailTab)
      : null
  const orderId = (sp.get('order_id') ?? sp.get('orderId') ?? '').trim() || null
  const vendorId = (sp.get('vendor_id') ?? sp.get('vendorId') ?? '').trim() || null
  const lotNo = (sp.get('lot_no') ?? sp.get('lotNo') ?? '').trim() || null
  return { tab, orderId, detailTab, vendorId, lotNo }
}

function AppLogoMark() {
  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2F6B57]">
      <svg width="18" height="18" viewBox="0 0 128 128" fill="none" aria-hidden="true">
        <g transform="translate(64 64) scale(0.92) translate(-64 -64)">
          <path d="M32 38H74L84 48V92C84 95.3 81.3 98 78 98H32C28.7 98 26 95.3 26 92V44C26 40.7 28.7 38 32 38Z" stroke="#FFFFFF" strokeWidth="8.5" strokeLinejoin="round" />
          <path d="M40 56H68M40 72H60" stroke="#FFFFFF" strokeWidth="8.5" strokeLinecap="round" />
          <circle cx="88" cy="76" r="18" fill="#2F6B57" stroke="#FFFFFF" strokeWidth="8.5" />
          <path d="M81 76L86 81L96 71" stroke="#FFFFFF" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    </div>
  )
}

export default function App() {
  // Check restricted vendor portal query param (?grant=...)
  const portalToken =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('grant')
      : null
  if (portalToken) {
    return <PortalView token={portalToken} />
  }

  return <SubcontractWorkspace />
}

function SubcontractWorkspace() {
  const { locale, t } = useI18n()
  const { status: hostStatus, hideHeader } = useHost()
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const initialDeepLink =
    typeof window !== 'undefined' ? readDeepLinkParams(window.location.search) : null

  const [tab, setTab] = useState<MainTab>(() => {
    if (initialDeepLink?.tab) return initialDeepLink.tab
    if (initialDeepLink?.vendorId && !initialDeepLink.orderId) return 'scorecards'
    return 'orders'
  })
  const [user, setUser] = useState<AuthUser | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [vendors, setVendors] = useState<Array<VendorRecord>>([])
  const [orders, setOrders] = useState<Array<SubOrderRecord>>([])
  const [shipments, setShipments] = useState<Array<ShipmentRecord>>([])
  const [receipts, setReceipts] = useState<Array<ReceiptRecord>>([])
  const [qualityList, setQualityList] = useState<Array<QualityFeedbackRecord>>([])
  const [scorecards, setScorecards] = useState<Array<VendorScorecard>>([])
  const [outbox, setOutbox] = useState<Array<OutboxEventRecord>>([])

  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [authError, setAuthError] = useState('')

  // Scoped filters (orderNo, lotNo, status, vendorId) + deep-link highlight
  const [orderQuery, setOrderQuery] = useState('')
  const [lotQuery, setLotQuery] = useState(() => initialDeepLink?.lotNo ?? '')
  const [statusFilter, setStatusFilter] = useState(() =>
    initialDeepLink?.tab === 'orders' && initialDeepLink.vendorId ? 'all' : 'active',
  )
  const [vendorFilter, setVendorFilter] = useState(() =>
    initialDeepLink?.tab === 'orders' && initialDeepLink.vendorId
      ? initialDeepLink.vendorId
      : 'all',
  )
  const [focusedVendorId, setFocusedVendorId] = useState<string | null>(() =>
    initialDeepLink?.vendorId ?? null,
  )

  // Drawer states
  const [createOpen, setCreateOpen] = useState(false)
  const [detailOrderId, setDetailOrderId] = useState<string | null>(() =>
    initialDeepLink?.orderId ?? null,
  )
  const [detailInitialTab, setDetailInitialTab] = useState<DetailTab>(() =>
    initialDeepLink?.detailTab ?? 'overview',
  )
  const [detailOpen, setDetailOpen] = useState<boolean>(() =>
    Boolean(initialDeepLink?.orderId),
  )
  const [receiveShipment, setReceiveShipment] = useState<ShipmentRecord | null>(null)
  const [receiveOpen, setReceiveOpen] = useState(false)

  // Sync URL query changes (e.g. federated search deep-link navigation)
  const lastAppliedSearchRef = useRef<string>(
    typeof window !== 'undefined' ? window.location.search : '',
  )
  useEffect(() => {
    const applyFromLocation = () => {
      const currentSearch = window.location.search
      if (currentSearch === lastAppliedSearchRef.current) return
      lastAppliedSearchRef.current = currentSearch
      const dl = readDeepLinkParams(currentSearch)
      if (dl.tab) {
        setTab(dl.tab)
      } else if (dl.vendorId && !dl.orderId) {
        setTab('scorecards')
      }
      if (dl.lotNo !== null) {
        setLotQuery(dl.lotNo)
      }
      if (dl.vendorId) {
        setFocusedVendorId(dl.vendorId)
        if (dl.tab === 'orders') {
          setVendorFilter(dl.vendorId)
          setStatusFilter('all')
        }
      }
      if (dl.orderId) {
        setDetailOrderId(dl.orderId)
        setDetailInitialTab(dl.detailTab ?? 'overview')
        setDetailOpen(true)
      }
    }
    window.addEventListener('popstate', applyFromLocation)
    return () => window.removeEventListener('popstate', applyFromLocation)
  }, [])

  // Scroll focused vendor scorecard into view when deep-linked
  useEffect(() => {
    if (tab !== 'scorecards' || !focusedVendorId || scorecards.length === 0) return
    const el = document.getElementById(`vendor-card-${focusedVendorId}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [tab, focusedVendorId, scorecards])

  // Bare `/` shortcut to focus filter input (NEVER hijack Cmd/Ctrl+K!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName ?? '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      if (searchInputRef.current) {
        e.preventDefault()
        searchInputRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const loadWorkspace = useCallback(async () => {
    setRefreshing(true)
    setAuthError('')
    try {
      const [meRes, dashRes, vndRes, ordRes, shpRes, recRes, qfRes, scRes] =
        await Promise.all([
          api.getMe(),
          api.getDashboard(),
          api.listVendors(),
          api.listSubOrders({
            orderNo: orderQuery.trim(),
            lotNo: lotQuery.trim(),
            status: statusFilter,
            vendorId: vendorFilter,
          }),
          api.listShipments({ lotNo: lotQuery.trim() }),
          api.listReceipts({}),
          api.listQualityFeedback({}),
          api.getScorecards(),
        ])
      setUser(meRes.user)
      setDashboard(dashRes)
      setVendors(vndRes.items)
      setOrders(ordRes.items)
      setShipments(shpRes.items)
      setReceipts(recRes.items)
      setQualityList(qfRes.items)
      setScorecards(scRes.items)
      if (meRes.user.isInternal) {
        api
          .listOutbox()
          .then((ob) => setOutbox(ob.items))
          .catch(() => {})
      }
      setHasLoaded(true)
    } catch (err) {
      setAuthError((err as Error).message)
    } finally {
      setRefreshing(false)
    }
  }, [orderQuery, lotQuery, statusFilter, vendorFilter])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadWorkspace()
  }, [hostStatus, loadWorkspace])

  const hasActiveFilter =
    orderQuery.trim() !== '' ||
    lotQuery.trim() !== '' ||
    statusFilter !== 'active' ||
    vendorFilter !== 'all'

  const openOrderDetail = (id: string, initialTab: DetailTab = 'overview') => {
    setDetailOrderId(id)
    setDetailInitialTab(initialTab)
    setDetailOpen(true)
  }

  const openReceiveDrawer = (s: ShipmentRecord) => {
    setReceiveShipment(s)
    setReceiveOpen(true)
  }

  const handleExport = async () => {
    try {
      const res =
        tab === 'scorecards'
          ? await api.exportScorecardsCsvLink()
          : await api.exportOrdersCsvLink({
              status: statusFilter,
              vendorId: vendorFilter,
            })
      await downloadFileSafe(res.downloadUrl, res.filename)
      await showToast('success', locale === 'zh' ? 'CSV 报表已开始下载' : 'CSV download started')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleRetryOutbox = async (id: string) => {
    try {
      await api.retryOutbox(id)
      await showToast('success', locale === 'zh' ? '事件重试成功' : 'Outbox event retried')
      await loadWorkspace()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const tabs: Array<{ key: MainTab; label: string; count?: number; tone?: 'neutral' | 'warning' | 'danger' }> = [
    { key: 'orders', label: t('tabOrders'), count: dashboard?.activeOrders },
    {
      key: 'shipments',
      label: t('tabShipments'),
      count: dashboard?.openReceiptExceptions || undefined,
      tone: (dashboard?.openReceiptExceptions ?? 0) > 0 ? 'warning' : 'neutral',
    },
    {
      key: 'quality',
      label: t('tabQuality'),
      count: dashboard?.openQualityIssues || undefined,
      tone: (dashboard?.openQualityIssues ?? 0) > 0 ? 'danger' : 'neutral',
    },
    { key: 'scorecards', label: t('tabScorecards') },
  ]

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-transparent text-[var(--text)]">
      {/* Immersive Transparent Header aligned to host capsule */}
      {!hideHeader ? (
        <header className="sc-app-header">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <AppLogoMark />
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('appTitle')}
            </h1>

            {/* Desktop concentric segmented Tabs */}
            <nav
              aria-label="Workspace sections"
              className="ml-2 hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
            >
              {tabs.map((item) => {
                const active = tab === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                    style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                  >
                    <span className="leading-none">{item.label}</span>
                    {item.count !== undefined && item.count > 0 ? (
                      <CountPill count={item.count} tone={item.tone} />
                    ) : null}
                  </button>
                )
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleExport}
              title={t('exportCsv')}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] sc-hover-block hover:text-[var(--text)]"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline whitespace-nowrap">{t('exportCsv')}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              title={t('refresh')}
              className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] sc-hover-block hover:text-[var(--text)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            {user?.canManageOrders ? (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white sc-hover-primary whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>{locale === 'zh' ? '新建' : 'New'}</span>
              </button>
            ) : null}
          </div>
        </header>
      ) : null}

      {/* Mobile Primary Tab Strip */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center overflow-x-auto sc-no-scrollbar rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] flex-1 shrink-0 items-center justify-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {item.count !== undefined && item.count > 0 ? (
                  <CountPill count={item.count} tone={item.tone} />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area — strict UI_GUIDELINES spacing */}
      <main
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 md:px-6 md:pt-4"
        style={{
          paddingBottom: 'calc(24px + var(--safe-area-bottom, 0px))',
        }}
      >
        {authError && !hasLoaded ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center">
            <AlertTriangle className="mx-auto mb-2 h-6 w-6 text-[var(--warning-text)]" />
            <p className="text-sm font-medium text-[var(--text)]">{authError}</p>
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
            >
              {t('refresh')}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* 4 KPI Cards */}
            <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <div
                onClick={() => setTab('orders')}
                className="sc-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiActiveOrders')}</span>
                  <Package className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums text-[var(--text)]">
                  {dashboard?.activeOrders ?? 0}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {locale === 'zh'
                    ? `已结单 ${dashboard?.closedOrders ?? 0} · 合格厂 ${dashboard?.vendorCount ?? 0}`
                    : `Closed ${dashboard?.closedOrders ?? 0} · Vendors ${dashboard?.vendorCount ?? 0}`}
                </div>
              </div>

              <div
                onClick={() => setTab('orders')}
                className="sc-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiPendingReconfirm')}</span>
                  <FileWarning className="h-4 w-4 shrink-0 text-[var(--warning-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums text-[var(--warning-text)]">
                  {dashboard?.pendingReconfirm ?? 0}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {locale === 'zh' ? '变更未重确认将自动锁定发运' : 'Shipping locked until reconfirmed'}
                </div>
              </div>

              <div
                onClick={() => setTab('shipments')}
                className="sc-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiInTransit')}</span>
                  <Truck className="h-4 w-4 shrink-0 text-[var(--info-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums text-[var(--text)]">
                  {(dashboard?.inTransitQty ?? 0).toLocaleString()}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {locale === 'zh'
                    ? `累计在制短装 ${dashboard?.activeShortQty ?? 0} 件`
                    : `Active shortages: ${dashboard?.activeShortQty ?? 0}`}
                </div>
              </div>

              <div
                onClick={() => setTab('quality')}
                className="sc-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiExceptions')}</span>
                  <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums text-[var(--danger-text)]">
                  {(dashboard?.openReceiptExceptions ?? 0) + (dashboard?.openQualityIssues ?? 0)}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {locale === 'zh'
                    ? `收货异常 ${dashboard?.openReceiptExceptions ?? 0} · 质量待处 ${dashboard?.openQualityIssues ?? 0}`
                    : `Receipt ${dashboard?.openReceiptExceptions ?? 0} · Quality ${dashboard?.openQualityIssues ?? 0}`}
                </div>
              </div>
            </section>

            {/* TAB 1: Sub-Orders */}
            {tab === 'orders' ? (
              <section className="space-y-3">
                {/* Filter Bar */}
                <div className="flex flex-col gap-2 md:flex-row md:items-center">
                  <div className="relative flex-1 min-w-0">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      ref={searchInputRef}
                      className="sc-input with-icon"
                      value={orderQuery}
                      onChange={(e) => setOrderQuery(e.target.value)}
                      placeholder={t('searchOrderPlaceholder')}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      className="sc-input w-full md:w-44"
                      value={lotQuery}
                      onChange={(e) => setLotQuery(e.target.value)}
                      placeholder={t('searchLotPlaceholder')}
                    />
                    <AppSelect
                      variant="pill"
                      value={statusFilter}
                      onValueChange={setStatusFilter}
                      options={[
                        { value: 'active', label: t('filterActive') },
                        { value: 'all', label: t('filterAll') },
                        { value: 'draft', label: t('statusDraft') },
                        { value: 'invited', label: t('statusInvited') },
                        { value: 'confirmed', label: t('statusConfirmed') },
                        { value: 'in_progress', label: t('statusInProgress') },
                        { value: 'partially_received', label: t('statusPartiallyReceived') },
                        { value: 'received', label: t('statusReceived') },
                        { value: 'closed', label: t('statusClosed') },
                        { value: 'on_hold', label: t('statusOnHold') },
                      ]}
                    />
                    {user?.isInternal ? (
                      <AppSelect
                        variant="pill"
                        value={vendorFilter}
                        onValueChange={setVendorFilter}
                        options={[
                          { value: 'all', label: t('allVendors') },
                          ...vendors.map((v) => ({ value: v.id, label: v.name })),
                        ]}
                      />
                    ) : null}
                    {hasActiveFilter ? (
                      <button
                        type="button"
                        onClick={() => {
                          setOrderQuery('')
                          setLotQuery('')
                          setStatusFilter('active')
                          setVendorFilter('all')
                        }}
                        className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t('resetFilters')}
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Desktop Table (>= 768px) */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">{t('colOrderNo')}</th>
                          <th className="py-3 px-3 font-medium whitespace-nowrap">{t('colVendor')}</th>
                          <th className="py-3 px-3 font-medium whitespace-nowrap">{t('colDrawing')}</th>
                          <th className="py-3 px-3 font-medium whitespace-nowrap">{t('colProgress')}</th>
                          <th className="py-3 px-3 font-medium whitespace-nowrap">{t('colDueDate')}</th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">{t('colStatus')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orders.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-12 text-center text-[var(--text-3)]">
                              {t('noData')}
                            </td>
                          </tr>
                        ) : (
                          orders.map((o) => (
                            <tr
                              key={o.id}
                              onClick={() => openOrderDetail(o.id)}
                              className="cursor-pointer border-b border-[var(--separator)] last:border-none transition-colors sc-hover-block"
                            >
                              <td className="py-3 pl-4 pr-3">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-semibold text-[var(--text)] whitespace-nowrap">
                                    {o.orderNo}
                                  </span>
                                  {o.pendingReconfirm ? (
                                    <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--warning-text)] whitespace-nowrap">
                                      {t('pendingReconfirmBadge')}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="mt-0.5 max-w-[260px] truncate text-[var(--text-2)]">
                                  {o.title}
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-medium text-[var(--text)] whitespace-nowrap">{o.vendorName}</div>
                                <div className="mt-0.5 text-[11px] text-[var(--text-3)] whitespace-nowrap">{o.processType}</div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <div className="font-mono text-[var(--text)]">
                                  {o.drawingCode || '—'} <span className="text-[var(--text-3)]">{o.drawingVersion}</span>
                                </div>
                                {o.watermarkEnabled ? (
                                  <div className="mt-0.5 text-[11px] text-[var(--warning-text)]">
                                    {t('watermarkTag')}
                                  </div>
                                ) : null}
                              </td>
                              <td className="py-3 px-3 min-w-[210px]">
                                <QuantityProgressBar
                                  ordered={o.orderedTotal}
                                  ok={o.receivedOkTotal}
                                  ng={o.receivedNgTotal}
                                  short={o.shortTotal}
                                  pending={o.pendingTotal}
                                />
                                <div className="mt-1 flex items-center gap-2.5 text-[11px] tabular-nums text-[var(--text-2)]">
                                  <span>{t('ordered')} {o.orderedTotal}</span>
                                  <span className="text-[var(--primary-text)]">{t('ok')} {o.receivedOkTotal}</span>
                                  {o.receivedNgTotal > 0 ? (
                                    <span className="text-[var(--danger-text)]">{t('ng')} {o.receivedNgTotal}</span>
                                  ) : null}
                                  {o.shortTotal > 0 ? (
                                    <span className="text-[var(--warning-text)]">{t('short')} {o.shortTotal}</span>
                                  ) : null}
                                  {o.pendingTotal > 0 ? (
                                    <span className="text-[var(--info-text)]">{t('pending')} {o.pendingTotal}</span>
                                  ) : null}
                                </div>
                              </td>
                              <td className="py-3 px-3 font-mono whitespace-nowrap text-[var(--text-2)]">
                                {o.promisedDate || o.dueDate || '—'}
                              </td>
                              <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                                <StatusBadge status={o.status} />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Color-Block Cards (< 768px) */}
                <div className="space-y-2.5 md:hidden">
                  {orders.length === 0 ? (
                    <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
                      {t('noData')}
                    </div>
                  ) : (
                    orders.map((o) => (
                      <div
                        key={o.id}
                        onClick={() => openOrderDetail(o.id)}
                        className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5 active:opacity-90"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-[var(--text)]">
                                {o.orderNo}
                              </span>
                              {o.pendingReconfirm ? (
                                <StatusBadge status="pending_reconfirm" />
                              ) : null}
                            </div>
                            <div className="mt-0.5 truncate text-sm font-medium text-[var(--text)]">
                              {o.title}
                            </div>
                          </div>
                          <StatusBadge status={o.status} />
                        </div>

                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                          <span>{o.vendorName}</span>
                          <span className="font-mono">{o.drawingCode} {o.drawingVersion}</span>
                          <span className="font-mono">{o.promisedDate}</span>
                        </div>

                        <QuantityProgressBar
                          ordered={o.orderedTotal}
                          ok={o.receivedOkTotal}
                          ng={o.receivedNgTotal}
                          short={o.shortTotal}
                          pending={o.pendingTotal}
                        />
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums text-[var(--text-2)]">
                          <span>{t('ordered')} {o.orderedTotal}</span>
                          <span className="text-[var(--primary-text)]">{t('ok')} {o.receivedOkTotal}</span>
                          <span>{t('ng')} {o.receivedNgTotal}</span>
                          <span>{t('short')} {o.shortTotal}</span>
                          <span>{t('pending')} {o.pendingTotal}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            ) : null}

            {/* TAB 2: Shipments & Carton Receiving */}
            {tab === 'shipments' ? (
              <section className="space-y-4">
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--separator)]">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '外协分箱送货批次（逐箱核收与幂等防重）' : 'Carton Shipments & Receiving Queue'}
                    </span>
                    <span className="text-[11px] text-[var(--text-3)]">{shipments.length}</span>
                  </div>

                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-2.5 pl-4 pr-3 font-medium whitespace-nowrap">{locale === 'zh' ? '箱号 / 批号' : 'Box / Lot'}</th>
                          <th className="py-2.5 px-3 font-medium whitespace-nowrap">{t('colOrderNo')}</th>
                          <th className="py-2.5 px-3 font-medium whitespace-nowrap">{locale === 'zh' ? '外协厂' : 'Vendor'}</th>
                          <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">{t('shipped')}</th>
                          <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">{locale === 'zh' ? '合格 / 不良 / 短装' : 'OK / NG / Short'}</th>
                          <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">{t('pending')}</th>
                          <th className="py-2.5 pl-3 pr-4 font-medium text-right whitespace-nowrap">{t('colActions')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {shipments.map((s) => (
                          <tr key={s.id} className="border-b border-[var(--separator)] last:border-none sc-hover-block">
                            <td className="py-3 pl-4 pr-3">
                              <div className="font-mono font-semibold text-[var(--text)]">{s.boxNo}</div>
                              <div className="font-mono text-[11px] text-[var(--text-3)]">{s.lotNo} · {s.trackingNo}</div>
                            </td>
                            <td className="py-3 px-3">
                              <button
                                type="button"
                                onClick={() => openOrderDetail(s.subOrderId)}
                                className="font-mono font-medium text-[var(--link)] hover:underline"
                              >
                                {s.orderNo}
                              </button>
                              <div className="text-[11px] text-[var(--text-3)]">{s.partName}</div>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">{s.vendorName}</td>
                            <td className="py-3 px-3 text-right font-semibold tabular-nums">{s.shippedQty}</td>
                            <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                              <span className="text-[var(--primary-text)]">{s.receivedOk}</span>
                              {' / '}
                              <span className="text-[var(--danger-text)]">{s.receivedNg}</span>
                              {' / '}
                              <span className="text-[var(--warning-text)]">{s.shortQty}</span>
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums text-[var(--info-text)]">{s.pendingQty}</td>
                            <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                              {user?.canReceive && s.status === 'dispatched' && s.pendingQty > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => openReceiveDrawer(s)}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white sc-hover-primary"
                                >
                                  {t('bookReceipt')}
                                </button>
                              ) : (
                                <StatusBadge status={s.status} />
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile cards */}
                  <div className="divide-y divide-[var(--separator)] md:hidden">
                    {shipments.map((s) => (
                      <div key={s.id} className="p-4 text-xs space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold">{s.boxNo}</span>
                          <StatusBadge status={s.status} />
                        </div>
                        <div className="text-[var(--text-2)]">
                          {s.orderNo} · {s.vendorName} · {s.lotNo}
                        </div>
                        <div className="flex items-center justify-between gap-2 tabular-nums">
                          <span>
                            {t('shipped')} {s.shippedQty} / {t('ok')} {s.receivedOk} / {t('ng')} {s.receivedNg} / {t('short')} {s.shortQty}
                          </span>
                          {user?.canReceive && s.status === 'dispatched' && s.pendingQty > 0 ? (
                            <button
                              type="button"
                              onClick={() => openReceiveDrawer(s)}
                              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                            >
                              {t('bookReceipt')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {receipts.length > 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                    <div className="text-xs font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '近期逐箱收货与异常单' : 'Recent Receipts & Exceptions'}
                    </div>
                    {receipts.map((r) => (
                      <div key={r.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold">
                            {r.receiptNo} · {r.orderNo} · {r.boxNo}
                          </span>
                          <StatusBadge status={r.status} />
                        </div>
                        <div className="tabular-nums text-[var(--text-2)]">
                          {t('shipped')} {r.shippedQty} → {t('ok')} {r.receivedOk} · {t('ng')} {r.receivedNg} · {t('short')} {r.shortQty}
                          {r.overQty > 0 ? ` · ${t('overage')} +${r.overQty}` : ''}
                        </div>
                        {r.exceptionNote ? (
                          <div className="text-[var(--warning-text)]">{r.exceptionNote}</div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* TAB 3: Quality Feedback */}
            {tab === 'quality' ? (
              <section className="space-y-3">
                {qualityList.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                    {t('noData')}
                  </div>
                ) : (
                  qualityList.map((qf) => (
                    <div
                      key={qf.id}
                      onClick={() => openOrderDetail(qf.subOrderId)}
                      className="sc-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-[var(--text)]">{qf.feedbackNo}</span>
                          <span className="font-mono text-[var(--text-2)]">{qf.orderNo}</span>
                          <span className="text-[var(--text-2)]">{qf.vendorName}</span>
                        </div>
                        <StatusBadge status={qf.status} />
                      </div>
                      <p className="text-sm text-[var(--text)]">{qf.defectDesc}</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--text-2)] tabular-nums">
                        <span>{locale === 'zh' ? '箱号' : 'Box'}: {qf.boxNo || '—'}</span>
                        <span className="text-[var(--danger-text)]">{locale === 'zh' ? '不良数' : 'Defects'}: {qf.defectQty}</span>
                        <span>{locale === 'zh' ? '处置' : 'Disposition'}: {qf.disposition}</span>
                        <span>{locale === 'zh' ? '整改截止日' : 'Rectification Due'}: {qf.rectificationDueDate || '—'}</span>
                      </div>
                      {qf.vendorResponse ? (
                        <div className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-[var(--text-2)]">
                          {locale === 'zh' ? '外协整改答复：' : 'Vendor Response: '}
                          {qf.vendorResponse}
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </section>
            ) : null}

            {/* TAB 4: Vendor Scorecards (strictly closed-order denominator) + Outbox */}
            {tab === 'scorecards' ? (
              <section className="space-y-4">
                <div className="flex items-start gap-2 rounded-2xl bg-[var(--primary-soft)] px-4 py-3 text-xs text-[var(--primary-text)]">
                  <Award className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{t('denominatorBanner')}</span>
                </div>

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                  {scorecards.map((sc) => {
                    const isFocused = focusedVendorId === sc.vendorId
                    return (
                    <div
                      key={sc.vendorId}
                      id={`vendor-card-${sc.vendorId}`}
                      onClick={() => {
                        if (isFocused) setFocusedVendorId(null)
                      }}
                      className={`sc-card-hover rounded-2xl bg-[var(--block)] p-4 space-y-3 ${
                        isFocused ? 'ring-2 ring-[var(--brand)]' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                              {sc.vendorName}
                            </h3>
                            <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--primary-text)]">
                              {sc.ratingGrade}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                            {sc.vendorCode} · {sc.factoryName}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xl font-bold tabular-nums text-[var(--primary-text)]">
                            {sc.compositeScore.toFixed(1)}
                          </div>
                          <div className="text-[10px] text-[var(--text-3)]">{t('compositeScore')}</div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs tabular-nums">
                        <div>
                          <div className="text-[11px] text-[var(--text-3)]">{t('closedOrdersDenom')}</div>
                          <div className="mt-0.5 text-sm font-semibold text-[var(--text)]">
                            {sc.closedOrdersCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[var(--text-3)]">{t('activeOrdersInfo')}</div>
                          <div className="mt-0.5 text-sm font-medium text-[var(--text-2)]">
                            {sc.activeOrdersCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[var(--text-3)]">{t('onTimeRate')}</div>
                          <div className="mt-0.5 font-semibold text-[var(--text)]">
                            {sc.onTimeRatePct.toFixed(1)}% ({sc.onTimeOrdersCount}/{sc.closedOrdersCount})
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[var(--text-3)]">{t('passRate')}</div>
                          <div className="mt-0.5 font-semibold text-[var(--primary-text)]">
                            {sc.passRatePct.toFixed(2)}%
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[var(--text-3)]">{t('shortageRate')}</div>
                          <div className="mt-0.5 font-medium text-[var(--warning-text)]">
                            {sc.shortageRatePct.toFixed(2)}%
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[var(--text-3)]">{t('avgResponse')}</div>
                          <div className="mt-0.5 font-medium text-[var(--text)]">
                            {sc.avgResponseHours.toFixed(1)} h
                          </div>
                        </div>
                      </div>

                      <div className="text-[11px] text-[var(--text-3)]">{sc.denominatorNote}</div>
                    </div>
                    )
                  })}
                </div>

                {user?.isInternal && outbox.length > 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--text)]">{t('outboxTitle')}</span>
                      <span className="text-[11px] text-[var(--text-3)]">{outbox.length}</span>
                    </div>
                    <div className="space-y-2">
                      {outbox.slice(0, 6).map((ob) => (
                        <div
                          key={ob.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-medium text-[var(--text)]">{ob.topic}</span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                  ob.status === 'failed'
                                    ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                    : ob.status === 'sent'
                                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                      : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                                }`}
                              >
                                {ob.status}
                              </span>
                            </div>
                            {ob.lastError ? (
                              <div className="mt-0.5 text-[11px] text-[var(--danger-text)]">
                                {ob.lastError}
                              </div>
                            ) : null}
                          </div>
                          {ob.status !== 'sent' && user.canManageOrders ? (
                            <button
                              type="button"
                              onClick={() => handleRetryOutbox(ob.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)]"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {t('retry')}
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>
        )}
      </main>

      {/* Independent <Suspense> for each lazy drawer (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <CreateOrderDrawer
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          vendors={vendors}
          onCreated={(ord) => {
            void loadWorkspace()
            openOrderDetail(ord.id)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <OrderDetailDrawer
          open={detailOpen}
          orderId={detailOrderId}
          initialTab={detailInitialTab}
          user={user}
          onClose={() => setDetailOpen(false)}
          onChanged={() => void loadWorkspace()}
          onOpenReceive={(s) => openReceiveDrawer(s)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <QuickReceiveDrawer
          open={receiveOpen}
          onClose={() => setReceiveOpen(false)}
          shipment={receiveShipment}
          onBooked={() => void loadWorkspace()}
        />
      </Suspense>
    </div>
  )
}
