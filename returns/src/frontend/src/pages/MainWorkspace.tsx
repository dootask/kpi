import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Package,
  PackagePlus,
  Plus,
  QrCode,
  RotateCcw,
  ScanBarcode,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CountBadge, StatusPill } from '@/components/CommonUI'
import {
  CreateRmaDrawer,
  OrderCsvImportDrawer,
  PolicyEditorDrawer,
  QcAdjudicateDrawer,
  ReceiveInspectDrawer,
  RmaDetailDrawer,
  SettlementDrawer,
} from '@/components/Drawers'
import { ReturnLabelPrintModal } from '@/components/ReturnLabelPrint'
import { SharePortalModal } from '@/components/SharePortalModal'
import {
  createUnauthorizedParcelApi,
  exportInspectionsCsvApi,
  exportInventoryMovesCsvApi,
  fetchAnalyticsApi,
  fetchDashboardApi,
  fetchDepartmentsApi,
  fetchInspectionsApi,
  fetchMeApi,
  fetchOrdersApi,
  fetchParcelsApi,
  fetchPoliciesApi,
  fetchRefundReceiptsApi,
  fetchReplacementsApi,
  fetchRmaDetailApi,
  fetchRmasApi,
  matchUnauthorizedParcelApi,
  receiveParcelApi,
} from '@/lib/api'
import { showToast, useHost } from '@/lib/dootask'
import {
  dispositionLabel,
  reasonLabel,
  statusLabel,
  statusTone,
  useLocale,
} from '@/lib/i18n'
import {
  formatCents,
  formatRateBps,
  formatShortTime,
  type AnalyticsSummary,
  type AuthUser,
  type DashboardSummary,
  type DepartmentLite,
  type InspectionRecord,
  type OrderRecord,
  type OrderWithLines,
  type ParcelRecord,
  type RefundReceiptRecord,
  type ReplacementShipmentRecord,
  type ReturnPolicy,
  type RmaDetailPayload,
  type RmaRecord,
} from '@/lib/types'

type MainTab = 'rmas' | 'warehouse' | 'settlement' | 'policies' | 'analytics'

export function MainWorkspace() {
  const { status: hostStatus } = useHost()
  const { locale, t } = useLocale()

  const [activeTab, setActiveTab] = useState<MainTab>('rmas')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [me, setMe] = useState<AuthUser | null>(null)
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null)
  const [departments, setDepartments] = useState<Array<DepartmentLite>>([])
  const [rmas, setRmas] = useState<Array<RmaRecord>>([])
  const [orders, setOrders] = useState<Array<OrderWithLines>>([])
  const [policies, setPolicies] = useState<Array<ReturnPolicy>>([])
  const [parcels, setParcels] = useState<Array<ParcelRecord>>([])
  const [inspections, setInspections] = useState<Array<InspectionRecord>>([])
  const [receipts, setReceipts] = useState<Array<RefundReceiptRecord>>([])
  const [replacements, setReplacements] = useState<
    Array<ReplacementShipmentRecord>
  >([])
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null)

  // Filters
  const [searchQ, setSearchQ] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [bigScanMode, setBigScanMode] = useState(false)
  const [scanInput, setScanInput] = useState('')

  // Unauthorized arrival quick form
  const [unauthCarrier, setUnauthCarrier] = useState('顺丰速运')
  const [unauthTracking, setUnauthTracking] = useState('')
  const [unauthNotes, setUnauthNotes] = useState('')
  const [matchTargets, setMatchTargets] = useState<Record<string, string>>({})

  // Drawers & Modals
  const [createOpen, setCreateOpen] = useState(false)
  const [detailRmaId, setDetailRmaId] = useState<string | null>(null)
  const [inspectDetail, setInspectDetail] = useState<RmaDetailPayload | null>(
    null,
  )
  const [settleDetail, setSettleDetail] = useState<RmaDetailPayload | null>(
    null,
  )
  const [qcTarget, setQcTarget] = useState<InspectionRecord | null>(null)
  const [policyEditOpen, setPolicyEditOpen] = useState(false)
  const [editingPolicy, setEditingPolicy] = useState<ReturnPolicy | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [printDetail, setPrintDetail] = useState<RmaDetailPayload | null>(null)
  const [shareOrder, setShareOrder] = useState<OrderRecord | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const deepLinkConsumedRef = useRef(false)

  const loadAll = useCallback(async () => {
    try {
      const [
        meRes,
        dashRes,
        rmaRes,
        ordRes,
        polRes,
        pclRes,
        insRes,
        refRes,
        repRes,
        anaRes,
        deptRes,
      ] = await Promise.all([
        fetchMeApi().catch(() => null),
        fetchDashboardApi().catch(() => null),
        fetchRmasApi().catch(() => ({ rmas: [] })),
        fetchOrdersApi().catch(() => ({ orders: [] })),
        fetchPoliciesApi().catch(() => ({ policies: [] })),
        fetchParcelsApi().catch(() => ({ parcels: [] })),
        fetchInspectionsApi().catch(() => ({ inspections: [] })),
        fetchRefundReceiptsApi().catch(() => ({ receipts: [] })),
        fetchReplacementsApi().catch(() => ({ replacements: [] })),
        fetchAnalyticsApi().catch(() => null),
        fetchDepartmentsApi().catch(() => ({ departments: [] })),
      ])
      if (meRes) setMe(meRes.user)
      if (dashRes) setDashboard(dashRes)
      setRmas(rmaRes.rmas)
      setOrders(ordRes.orders)
      setPolicies(polRes.policies)
      setParcels(pclRes.parcels)
      setInspections(insRes.inspections)
      setReceipts(refRes.receipts)
      setReplacements(repRes.replacements)
      if (anaRes) setAnalytics(anaRes)
      setDepartments(deptRes.departments)
      setHasLoaded(true)
    } catch {
      setHasLoaded(true)
    }
  }, [])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadAll()
  }, [hostStatus, loadAll])

  // Consume deep-link query params from global unified search (?rma_id=... / ?order_no=... / ?policy_id=... / ?tab=...)
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumedRef.current || typeof window === 'undefined') {
      return
    }
    const url = new URL(window.location.href)
    const rmaId =
      (url.searchParams.get('rma_id') ?? url.searchParams.get('rmaId'))?.trim() ??
      ''
    const orderNo =
      (
        url.searchParams.get('order_no') ?? url.searchParams.get('orderNo')
      )?.trim() ?? ''
    const policyId =
      (
        url.searchParams.get('policy_id') ?? url.searchParams.get('policyId')
      )?.trim() ?? ''
    const tabParam = url.searchParams.get('tab')?.trim() ?? ''
    if (!rmaId && !orderNo && !policyId && !tabParam) return

    deepLinkConsumedRef.current = true
    if (rmaId) {
      setActiveTab('rmas')
      setDetailRmaId(rmaId)
    } else if (policyId) {
      setActiveTab('policies')
      const matchedPolicy = policies.find((p) => p.id === policyId) ?? null
      if (matchedPolicy) {
        setEditingPolicy(matchedPolicy)
        setPolicyEditOpen(true)
      }
    } else if (orderNo) {
      setActiveTab('rmas')
      setSearchQ(orderNo)
    } else if (
      tabParam === 'rmas' ||
      tabParam === 'warehouse' ||
      tabParam === 'settlement' ||
      tabParam === 'policies' ||
      tabParam === 'analytics'
    ) {
      setActiveTab(tabParam)
    }

    url.searchParams.delete('rma_id')
    url.searchParams.delete('rmaId')
    url.searchParams.delete('order_no')
    url.searchParams.delete('orderNo')
    url.searchParams.delete('policy_id')
    url.searchParams.delete('policyId')
    url.searchParams.delete('tab')
    window.history.replaceState({}, '', url.pathname + url.search + url.hash)
  }, [hasLoaded, policies])

  const filteredRmas = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    return rmas.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      if (!q) return true
      return (
        r.rmaNo.toLowerCase().includes(q) ||
        r.orderNo.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.trackingNo.toLowerCase().includes(q)
      )
    })
  }, [rmas, searchQ, statusFilter])

  async function openInspectForRma(rmaId: string) {
    try {
      const d = await fetchRmaDetailApi(rmaId)
      setInspectDetail(d)
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  async function openSettleForRma(rmaId: string) {
    try {
      const d = await fetchRmaDetailApi(rmaId)
      setSettleDetail(d)
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  async function handleBarcodeScan(e: React.FormEvent) {
    e.preventDefault()
    const code = scanInput.trim()
    if (!code) return
    try {
      const p = await receiveParcelApi(code, { receivedQty: 1 })
      void showToast(
        'success',
        t(
          `扫码收货成功：${p.parcelNo} (${p.rmaNo || '暂存'})`,
          `Scanned & received: ${p.parcelNo}`,
        ),
      )
      setScanInput('')
      await loadAll()
      if (p.rmaId) {
        await openInspectForRma(p.rmaId)
      }
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  async function handleCreateUnauthorized(e: React.FormEvent) {
    e.preventDefault()
    if (!unauthTracking.trim() && !unauthNotes.trim()) {
      void showToast('warning', t('请填写运单号或来件描述', 'Enter tracking # or description'))
      return
    }
    try {
      await createUnauthorizedParcelApi({
        carrier: unauthCarrier || '顺丰速运',
        trackingNo: unauthTracking.trim(),
        receivedQty: 1,
        notes: unauthNotes.trim(),
      })
      setUnauthTracking('')
      setUnauthNotes('')
      void showToast('success', t('已创建未授权来件暂存单', 'Unauthorized arrival staged'))
      await loadAll()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  async function handleMatchUnauthorized(parcelId: string) {
    const targetRma = matchTargets[parcelId]
    if (!targetRma) {
      void showToast('warning', t('请先选择要关联的售后单', 'Select target RMA'))
      return
    }
    try {
      await matchUnauthorizedParcelApi(parcelId, targetRma)
      void showToast('success', t('暂存包裹已关联至售后单', 'Staged parcel matched to RMA'))
      await loadAll()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  async function handleExportCsv(kind: 'inspections' | 'inventory') {
    try {
      const res =
        kind === 'inspections'
          ? await exportInspectionsCsvApi()
          : await exportInventoryMovesCsvApi()
      window.open(res.downloadUrl, '_blank', 'noopener,noreferrer')
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  const tabs: Array<{
    key: MainTab
    label: string
    badge?: number
  }> = [
    {
      key: 'rmas',
      label: t('售后单', 'RMAs'),
      badge: dashboard?.pendingReview || 0,
    },
    {
      key: 'warehouse',
      label: t('收货验货', 'Warehouse'),
      badge:
        (dashboard?.warehousePending || 0) +
        (dashboard?.unauthorizedStaging || 0),
    },
    {
      key: 'settlement',
      label: t('退款换发', 'Settlement'),
      badge: dashboard?.settlementPending || 0,
    },
    {
      key: 'policies',
      label: t('政策', 'Policies'),
    },
    {
      key: 'analytics',
      label: t('分析', 'Analytics'),
    },
  ]

  const pendingSettlementRmas = rmas.filter(
    (r) =>
      r.status === 'pending_refund' ||
      r.status === 'pending_replacement' ||
      r.status === 'partially_received',
  )
  const unauthorizedParcels = parcels.filter(
    (p) => p.isUnauthorized && p.stagingStatus === 'unmatched_staging',
  )
  const activeParcels = parcels.filter((p) => !p.isUnauthorized)

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-transparent text-[var(--text)]">
      {/* Full-width transparent immersive Header aligned with host capsule */}
      <header className="rma-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {/* Flat solid-color 28x28 app icon box (no gradient) */}
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2E8B57] text-white select-none">
            <RotateCcw className="h-4 w-4" />
          </span>
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('退换货', 'Returns & RMA')}
          </span>

          {/* Desktop concentric segmented tabs (rounded-[12px] p-0.5 + rounded-[10px] h-[28px] = 32px) */}
          <nav
            aria-label="Primary Tabs"
            className="ml-2 hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex select-none"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    active
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  <span>{tab.label}</span>
                  {tab.badge && tab.badge > 0 ? (
                    <CountBadge count={tab.badge} />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Header primary actions matched to --capsule-height */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShareOrder(orders[0]?.order ?? null)
              setShareOpen(true)
            }}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] rma-hover-block whitespace-nowrap select-none"
          >
            <QrCode className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span className="hidden sm:inline">{t('客户门户', 'Portal')}</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white rma-hover-primary whitespace-nowrap select-none"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('新建售后', 'New RMA')}</span>
          </button>
        </div>
      </header>

      {/* Mobile standalone horizontal primary Tabs (< 768px) */}
      <div className="rma-no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((tab) => {
            const active = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                <span>{tab.label}</span>
                {tab.badge && tab.badge > 0 ? (
                  <CountBadge count={tab.badge} />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Scrollable Content Area (Desktop px-6 pt-4; Mobile px-4 pt-0) */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!hasLoaded ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((k) => (
                <div
                  key={k}
                  className="h-22 animate-pulse rounded-2xl bg-[var(--block)]"
                />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : (
          <div className="space-y-4">
            {/* ==================== TAB 1: RMAs (售后单) ==================== */}
            {activeTab === 'rmas' ? (
              <>
                {/* 4 KPI Cards (borderless, no jump on hover) */}
                <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rma-card-hover rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('待审核 / 待寄回', 'Pending / Awaiting')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
                      {(dashboard?.pendingReview ?? 0) +
                        (dashboard?.awaitingReturn ?? 0)}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                      {t('总售后单', 'Total RMAs')}: {dashboard?.totalRmas ?? 0}
                    </div>
                  </div>
                  <div className="rma-card-hover rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('待仓检 / 差异争议', 'Warehouse / Disputed')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--warning-text)]">
                      {(dashboard?.warehousePending ?? 0) +
                        (dashboard?.disputed ?? 0)}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                      {t('未授权暂存', 'Unauth Staged')}:{' '}
                      {dashboard?.unauthorizedStaging ?? 0}
                    </div>
                  </div>
                  <div className="rma-card-hover rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('待退款 / 待换发', 'Pending Settlement')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--info-text)]">
                      {dashboard?.settlementPending ?? 0}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                      {t('已结案', 'Completed')}: {dashboard?.completed ?? 0}
                    </div>
                  </div>
                  <div className="rma-card-hover rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('累计登记净退款', 'Total Refunded Net')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                      {formatCents(dashboard?.totalRefundedCents ?? 0)}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {t('严格守恒，绝不超原实付', 'Capped to net paid cents')}
                    </div>
                  </div>
                </section>

                {/* Filter Bar */}
                <section className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1 sm:max-w-sm">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder={t(
                        '搜索 RMA 单号、订单号、客户或运单号…',
                        'Search RMA #, Order #, Customer, Tracking…',
                      )}
                      className="rma-input with-icon bg-[var(--block)]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AppSelect
                      variant="pill"
                      value={statusFilter}
                      onValueChange={setStatusFilter}
                      options={[
                        { value: 'all', label: t('全部状态', 'All Status') },
                        { value: 'pending_review', label: statusLabel('pending_review', locale) },
                        { value: 'awaiting_return', label: statusLabel('awaiting_return', locale) },
                        { value: 'partially_received', label: statusLabel('partially_received', locale) },
                        { value: 'pending_refund', label: statusLabel('pending_refund', locale) },
                        { value: 'pending_replacement', label: statusLabel('pending_replacement', locale) },
                        { value: 'disputed', label: statusLabel('disputed', locale) },
                        { value: 'completed', label: statusLabel('completed', locale) },
                      ]}
                    />
                    {statusFilter !== 'all' || searchQ ? (
                      <button
                        type="button"
                        onClick={() => {
                          setStatusFilter('all')
                          setSearchQ('')
                        }}
                        className="inline-flex h-8 items-center rounded-full px-2.5 text-xs text-[var(--text-2)] hover:text-[var(--text)]"
                      >
                        {t('重置', 'Reset')}
                      </button>
                    ) : null}
                  </div>
                </section>

                {/* Desktop Table (>= 768px) */}
                <section className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {t('RMA 单号 / 订单', 'RMA / Order')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('客户 / 原因', 'Customer / Reason')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('状态', 'Status')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('包裹 / 验货', 'Parcels / Insp')}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {t('已退 / 净额上限', 'Refunded / Cap')}
                          </th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                            {t('操作', 'Actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredRmas.length === 0 ? (
                          <tr>
                            <td
                              colSpan={6}
                              className="py-12 text-center text-[var(--text-3)]"
                            >
                              {t('暂无匹配的售后单', 'No matching RMAs')}
                            </td>
                          </tr>
                        ) : (
                          filteredRmas.map((r) => (
                            <tr
                              key={r.id}
                              onClick={() => setDetailRmaId(r.id)}
                              className="cursor-pointer rma-hover-block transition-colors"
                            >
                              <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                                <div className="font-mono font-semibold text-[var(--text)]">
                                  {r.rmaNo}
                                </div>
                                <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                                  {r.orderNo}
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                <div className="font-medium text-[var(--text)]">
                                  {r.customerName}
                                </div>
                                <div className="mt-0.5 max-w-[240px] truncate text-[11px] text-[var(--text-3)]">
                                  {reasonLabel(r.reasonCode, locale)}
                                  {r.reasonDetail ? ` · ${r.reasonDetail}` : ''}
                                </div>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <StatusPill tone={statusTone(r.status)}>
                                    {statusLabel(r.status, locale)}
                                  </StatusPill>
                                  <StatusPill tone="neutral">
                                    {r.requestType === 'exchange'
                                      ? t('换货', 'Exch')
                                      : t('退款', 'Ref')}
                                  </StatusPill>
                                </div>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap tabular-nums text-[var(--text-2)]">
                                <div>
                                  {t('包裹', 'Pkg')} {r.receivedParcelCount}/
                                  {r.expectedParcelCount}
                                </div>
                                <div className="text-[11px] text-[var(--text-3)]">
                                  {t('验通', 'Pass')} {r.totalPassedQty}/
                                  {r.totalRequestedQty}
                                </div>
                              </td>
                              <td className="px-3 py-3 text-right font-mono whitespace-nowrap tabular-nums">
                                <div className="font-medium text-[var(--text)]">
                                  {formatCents(r.totalRefundedCents)}
                                </div>
                                <div className="text-[11px] text-[var(--text-3)]">
                                  / {formatCents(r.totalRefundCapCents)}
                                </div>
                              </td>
                              <td
                                className="py-3 pl-3 pr-4 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setDetailRmaId(r.id)}
                                    className="rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text)] rma-hover-fill"
                                  >
                                    {t('详情', 'Open')}
                                  </button>
                                  {r.status === 'pending_refund' ||
                                  r.status === 'pending_replacement' ||
                                  r.status === 'partially_received' ? (
                                    <button
                                      type="button"
                                      onClick={() => void openSettleForRma(r.id)}
                                      className="rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-medium text-[var(--primary-text)]"
                                    >
                                      {t('结案', 'Settle')}
                                    </button>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Mobile Cards (< 768px) */}
                <section className="space-y-2.5 md:hidden">
                  {filteredRmas.length === 0 ? (
                    <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
                      {t('暂无匹配的售后单', 'No matching RMAs')}
                    </div>
                  ) : (
                    filteredRmas.map((r) => (
                      <div
                        key={r.id}
                        onClick={() => setDetailRmaId(r.id)}
                        className="rounded-2xl bg-[var(--block)] p-4 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sm font-semibold text-[var(--text)]">
                            {r.rmaNo}
                          </span>
                          <StatusPill tone={statusTone(r.status)}>
                            {statusLabel(r.status, locale)}
                          </StatusPill>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                          <span className="font-mono">{r.orderNo}</span>
                          <span>{r.customerName}</span>
                          <span className="tabular-nums">
                            {t('包裹', 'Pkg')} {r.receivedParcelCount}/
                            {r.expectedParcelCount}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1 text-xs">
                          <span className="truncate text-[var(--text-3)]">
                            {reasonLabel(r.reasonCode, locale)}
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-[var(--text)]">
                            {formatCents(r.totalRefundedCents)} /{' '}
                            {formatCents(r.totalRefundCapCents)}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </section>
              </>
            ) : null}

            {/* ==================== TAB 2: Warehouse Receiving & Inspection (收货验货) ==================== */}
            {activeTab === 'warehouse' ? (
              <div className="space-y-4">
                {/* Barcode Scan Bar + Warehouse Big-Scan Mode Toggle */}
                <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ScanBarcode className="h-4 w-4 text-[var(--primary-text)]" />
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('仓库扫码收货台', 'Warehouse Barcode Receiving')}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBigScanMode((v) => !v)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                        bigScanMode
                          ? 'bg-[var(--brand)] text-white'
                          : 'bg-[var(--fill)] text-[var(--text-2)]'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>
                        {bigScanMode
                          ? t('大码验货模式：已开启', 'Big-Scan Mode: ON')
                          : t('切换仓库大码验货模式', 'Big-Scan Mode')}
                      </span>
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => void handleBarcodeScan(e)}
                    className="flex flex-col gap-2 sm:flex-row"
                  >
                    <input
                      value={scanInput}
                      onChange={(e) => setScanInput(e.target.value)}
                      placeholder={t(
                        '扫码或输入运单号 / 包裹号（如 SF20020002）回车立即签收并打开盲录验货…',
                        'Scan or enter Tracking # / Parcel # and press Enter…',
                      )}
                      className={`rma-input flex-1 font-mono ${
                        bigScanMode ? 'h-12 text-base' : ''
                      }`}
                    />
                    <button
                      type="submit"
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--brand)] px-5 font-medium text-white rma-hover-primary ${
                        bigScanMode ? 'h-12 text-sm' : 'h-10 md:h-8 text-xs'
                      }`}
                    >
                      <ScanBarcode className="h-4 w-4" />
                      <span>{t('扫码收货', 'Scan Receive')}</span>
                    </button>
                  </form>
                </section>

                {/* Active Parcels & Multi-Parcel Variance Queue */}
                <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {t('退货包裹队列（突出应收与实扫差异）', 'Return Parcels Queue (Expected vs Scanned)')}
                    </h3>
                    <span className="text-xs text-[var(--text-3)] tabular-nums">
                      {activeParcels.length} {t('个包裹', 'parcels')}
                    </span>
                  </div>
                  <div
                    className={
                      bigScanMode
                        ? 'grid grid-cols-1 gap-3 md:grid-cols-2'
                        : 'divide-y divide-[var(--separator)]'
                    }
                  >
                    {activeParcels.map((p) => {
                      const diff = p.receivedQty - p.expectedQty
                      return (
                        <div
                          key={p.id}
                          className={
                            bigScanMode
                              ? 'rounded-xl bg-[var(--block-2)] p-4 space-y-3'
                              : 'flex flex-wrap items-center justify-between gap-3 py-3'
                          }
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`font-mono font-semibold ${
                                  bigScanMode ? 'text-base' : 'text-xs'
                                }`}
                              >
                                {p.parcelNo}
                              </span>
                              <StatusPill
                                tone={
                                  p.stagingStatus === 'inspected'
                                    ? 'primary'
                                    : p.stagingStatus === 'received'
                                      ? 'info'
                                      : 'warning'
                                }
                              >
                                {p.stagingStatus}
                              </StatusPill>
                              <span className="font-mono text-xs text-[var(--text-3)]">
                                {p.rmaNo}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-[var(--text-2)]">
                              {p.carrier} ·{' '}
                              <span className="font-mono">
                                {p.trackingNo || t('无单号', 'No tracking')}
                              </span>
                              {p.notes ? ` · ${p.notes}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-3">
                            <div
                              className={`flex items-center gap-3 rounded-xl bg-[var(--fill)] px-3 py-1.5 tabular-nums ${
                                bigScanMode ? 'text-sm font-bold' : 'text-xs'
                              }`}
                            >
                              <span>
                                {t('应收', 'Exp')} {p.expectedQty}
                              </span>
                              <span>
                                {t('实扫', 'Scan')} {p.receivedQty}
                              </span>
                              <span
                                className={
                                  diff === 0
                                    ? 'text-[var(--primary-text)]'
                                    : 'text-[var(--danger-text)]'
                                }
                              >
                                {t('差', 'Diff')} {diff > 0 ? `+${diff}` : diff}
                              </span>
                            </div>
                            {p.stagingStatus === 'registered' ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  await receiveParcelApi(p.id, {
                                    receivedQty: p.expectedQty,
                                  })
                                  void showToast('success', t('已扫码签收', 'Parcel received'))
                                  await loadAll()
                                }}
                                className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                              >
                                {t('收货', 'Receive')}
                              </button>
                            ) : p.rmaId ? (
                              <button
                                type="button"
                                onClick={() => void openInspectForRma(p.rmaId)}
                                className="inline-flex h-8 items-center rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)]"
                              >
                                {t('盲录验货', 'Inspect')}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>

                {/* Inspections & QC Discrepancy Adjudication */}
                <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {t('仓检记录与质控差异隔离', 'Inspections & QC Quarantine')}
                    </h3>
                    <button
                      type="button"
                      onClick={() => void handleExportCsv('inspections')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] rma-hover-fill"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t('导出仓检表 CSV', 'Export Inspections CSV')}</span>
                    </button>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {inspections.map((ins) => (
                      <div
                        key={ins.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold">
                              {ins.rmaNo}
                            </span>
                            <span className="font-medium text-[var(--text)]">
                              {ins.itemName} ({ins.sku})
                            </span>
                            <StatusPill
                              tone={
                                ins.qcStatus === 'pending_qc'
                                  ? 'danger'
                                  : ins.qcStatus === 'adjudicated'
                                    ? 'primary'
                                    : 'neutral'
                              }
                            >
                              {ins.qcStatus === 'pending_qc'
                                ? t('待质控裁决', 'Pending QC')
                                : dispositionLabel(ins.disposition, locale)}
                            </StatusPill>
                            {ins.quarantineBin ? (
                              <StatusPill tone="warning">
                                {t('隔离位', 'Bin')} {ins.quarantineBin}
                              </StatusPill>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                            {t('应收', 'Exp')} {ins.expectedQty} ·{' '}
                            {t('实收', 'Act')} {ins.actualQty} ·{' '}
                            {t('通过', 'Pass')} {ins.passedQty} ·{' '}
                            {t('缺件', 'Miss')} {ins.missingQty} ·{' '}
                            {t('错件', 'Wrong')} {ins.wrongItemQty} ·{' '}
                            {t('破损', 'Dmg')} {ins.damagedQty}
                          </div>
                        </div>
                        {ins.qcStatus === 'pending_qc' ? (
                          <button
                            type="button"
                            onClick={() => setQcTarget(ins)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>{t('质控裁决', 'Adjudicate')}</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-[var(--text-3)]">
                            {ins.inspectorName} · {formatShortTime(ins.createdAt)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </section>

                {/* Unauthorized Arrival Staging */}
                <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <PackagePlus className="h-4 w-4 text-[var(--warning-text)]" />
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {t('未授权来件暂存单', 'Unauthorized Arrival Staging')}
                    </h3>
                  </div>
                  <form
                    onSubmit={(e) => void handleCreateUnauthorized(e)}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-4"
                  >
                    <input
                      value={unauthCarrier}
                      onChange={(e) => setUnauthCarrier(e.target.value)}
                      placeholder={t('承运商', 'Carrier')}
                      className="rma-input"
                    />
                    <input
                      value={unauthTracking}
                      onChange={(e) => setUnauthTracking(e.target.value)}
                      placeholder={t('未知包裹运单号', 'Unknown Tracking #')}
                      className="rma-input font-mono"
                    />
                    <input
                      value={unauthNotes}
                      onChange={(e) => setUnauthNotes(e.target.value)}
                      placeholder={t('箱内商品描述与暂存货位', 'Contents & staging bin')}
                      className="rma-input"
                    />
                    <button
                      type="submit"
                      className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                    >
                      {t('+ 建未授权暂存单', '+ Stage Arrival')}
                    </button>
                  </form>

                  {unauthorizedParcels.length > 0 ? (
                    <div className="space-y-2">
                      {unauthorizedParcels.map((p) => (
                        <div
                          key={p.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-semibold text-[var(--warning-text)]">
                              {p.parcelNo}
                            </span>{' '}
                            <span className="font-mono text-[var(--text-2)]">
                              {p.carrier} {p.trackingNo}
                            </span>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                              {p.notes}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="w-44">
                              <AppSelect
                                value={matchTargets[p.id] || ''}
                                onValueChange={(v) =>
                                  setMatchTargets((prev) => ({
                                    ...prev,
                                    [p.id]: v,
                                  }))
                                }
                                placeholder={t('选择售后单关联', 'Match to RMA')}
                                options={rmas.map((r) => ({
                                  value: r.id,
                                  label: `${r.rmaNo} (${r.customerName})`,
                                }))}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleMatchUnauthorized(p.id)}
                              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                            >
                              {t('关联认领', 'Match')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </section>
              </div>
            ) : null}

            {/* ==================== TAB 3: Refunds & Replacements (退款换发) ==================== */}
            {activeTab === 'settlement' ? (
              <div className="space-y-4">
                <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ArrowRightLeft className="h-4 w-4 text-[var(--primary-text)]" />
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('待结算退款 / 待换发队列', 'Pending Refund & Exchange Queue')}
                      </h2>
                    </div>
                    <span className="text-xs text-[var(--text-3)]">
                      {t('防双赔 + 防回执重入 + 多包未全到拦截整单退', 'No double remedy · Unique receipt · Partial parcel gate')}
                    </span>
                  </div>

                  {pendingSettlementRmas.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[var(--text-3)]">
                      {t('暂无待结算售后单', 'No pending settlements')}
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--separator)]">
                      {pendingSettlementRmas.map((r) => (
                        <div
                          key={r.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold">
                                {r.rmaNo}
                              </span>
                              <span className="font-mono text-[var(--text-3)]">
                                {r.orderNo}
                              </span>
                              <StatusPill tone={statusTone(r.status)}>
                                {statusLabel(r.status, locale)}
                              </StatusPill>
                              {r.receivedParcelCount < r.expectedParcelCount ? (
                                <StatusPill tone="warning">
                                  {t('仅到', 'Arrived')}{' '}
                                  {r.receivedParcelCount}/{r.expectedParcelCount}{' '}
                                  {t('包·限部分退', 'pkg · Partial only')}
                                </StatusPill>
                              ) : null}
                            </div>
                            <div className="text-[11px] text-[var(--text-2)]">
                              {r.customerName} · {t('净额上限', 'Cap')}{' '}
                              {formatCents(r.totalRefundCapCents)} ·{' '}
                              {t('已退', 'Refunded')}{' '}
                              {formatCents(r.totalRefundedCents)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void openSettleForRma(r.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white rma-hover-primary"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              {r.status === 'pending_replacement'
                                ? t('发运 / 缺货转退', 'Ship / OOS Refund')
                                : t('登记退款回执', 'Record Refund')}
                            </span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Refund Receipts Ledger (Unique receipt_no) */}
                <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {t('已登记退款回执台账（全局唯一去重）', 'Refund Receipts Ledger (Unique Deduplicated)')}
                  </h3>
                  <div className="divide-y divide-[var(--separator)]">
                    {receipts.length === 0 ? (
                      <div className="py-6 text-center text-xs text-[var(--text-3)]">
                        {t('暂无退款回执', 'No refund receipts recorded')}
                      </div>
                    ) : (
                      receipts.map((rec) => (
                        <div
                          key={rec.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <div>
                            <span className="font-mono font-semibold text-[var(--primary-text)]">
                              {rec.receiptNo}
                            </span>{' '}
                            <span className="font-mono text-[var(--text-2)]">
                              · {rec.rmaNo}
                            </span>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                              {rec.note || rec.channel} · {rec.operatorName} ·{' '}
                              {rec.paidAt}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="font-semibold text-[var(--text)]">
                              {formatCents(rec.totalAmountCents)}
                            </div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {t('商品', 'Item')}{' '}
                              {formatCents(rec.itemAmountCents)} +{' '}
                              {t('运费', 'Ship')}{' '}
                              {formatCents(rec.shippingAmountCents)}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                {/* Replacement Shipments */}
                <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Truck className="h-4 w-4 text-[var(--info-text)]" />
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {t('换新发运记录', 'Replacement Shipments')}
                    </h3>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {replacements.length === 0 ? (
                      <div className="py-6 text-center text-xs text-[var(--text-3)]">
                        {t('暂无换新发运记录', 'No replacement shipments')}
                      </div>
                    ) : (
                      replacements.map((rep) => (
                        <div
                          key={rep.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold">
                                {rep.rmaNo}
                              </span>
                              <span>
                                {rep.replacementSku} ({rep.replacementVariant || '默认'}) ×
                                {rep.qty}
                              </span>
                              <StatusPill
                                tone={
                                  rep.status === 'delivered'
                                    ? 'primary'
                                    : rep.status === 'out_of_stock_cancelled'
                                      ? 'neutral'
                                      : 'info'
                                }
                              >
                                {rep.status}
                              </StatusPill>
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                              {rep.carrier} {rep.trackingNo || t('待配货发运', 'Pending shipment')}
                              {rep.deliveryRef ? ` · DeliveryRef: ${rep.deliveryRef}` : ''}
                            </div>
                          </div>
                          {rep.status === 'pending_ship' ||
                          rep.status === 'shipped' ? (
                            <button
                              type="button"
                              onClick={() => void openSettleForRma(rep.rmaId)}
                              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] rma-hover-fill"
                            >
                              {t('处理换发', 'Manage')}
                            </button>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            ) : null}

            {/* ==================== TAB 4: Policies & Order History (政策) ==================== */}
            {activeTab === 'policies' ? (
              <div className="space-y-4">
                {/* Policies Section */}
                <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('退换货资格政策', 'Return & Exchange Policies')}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPolicy(null)
                        setPolicyEditOpen(true)
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white rma-hover-primary"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t('新建政策', 'New Policy')}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {policies.map((pol) => (
                      <div
                        key={pol.id}
                        onClick={() => {
                          setEditingPolicy(pol)
                          setPolicyEditOpen(true)
                        }}
                        className="rma-card-hover cursor-pointer rounded-xl bg-[var(--block-2)] p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-xs text-[var(--text)]">
                            {pol.name}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <StatusPill tone={pol.isActive ? 'primary' : 'neutral'}>
                              {pol.isActive ? `v${pol.version}` : t('已停用', 'Inactive')}
                            </StatusPill>
                            {pol.nonReturnable ? (
                              <StatusPill tone="danger">
                                {t('不可退', 'Non-Returnable')}
                              </StatusPill>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-2)] tabular-nums">
                          <span>
                            {t('渠道', 'Ch')}: {pol.channel}
                          </span>
                          <span>
                            SKU: <span className="font-mono">{pol.skuPattern}</span>
                          </span>
                          <span>
                            {t('退/换窗口', 'Win')}: {pol.returnWindowDays}d /{' '}
                            {pol.exchangeWindowDays}d
                          </span>
                          <span>
                            {t('运费封顶', 'Ship Cap')}:{' '}
                            {formatCents(pol.maxShippingRefundCents)}
                          </span>
                        </div>
                        {pol.notes ? (
                          <p className="text-[11px] text-[var(--text-3)] line-clamp-2">
                            {pol.notes}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </section>

                {/* Imported Orders & Eligibility Ledger */}
                <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Package className="h-4 w-4 text-[var(--info-text)]" />
                      <h3 className="text-sm font-semibold text-[var(--text)]">
                        {t('订单 / 发货历史台账', 'Order & Shipment History Ledger')}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setImportOpen(true)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] rma-hover-fill"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      <span>{t('CSV 导入订单', 'Import CSV')}</span>
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {orders.map(({ order, lines }) => (
                      <div
                        key={order.id}
                        className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[var(--text)]">
                              {order.orderNo}
                            </span>
                            <StatusPill tone="neutral">{order.channel}</StatusPill>
                            <span className="text-[var(--text-2)]">
                              {order.customerName} · {t('签收', 'Deliv')}{' '}
                              {order.deliveredAt}
                            </span>
                            {order.verifyCodeHint ? (
                              <span className="font-mono text-[11px] text-[var(--text-3)]">
                                {t('验证码', 'Code')}: {order.verifyCodeHint}
                              </span>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setShareOrder(order)
                              setShareOpen(true)
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            <span>{t('分享 / 嵌入门户', 'Share Portal')}</span>
                          </button>
                        </div>
                        <div className="divide-y divide-[var(--separator)] rounded-lg bg-[var(--block)]">
                          {lines.map((l) => (
                            <div
                              key={l.id}
                              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]"
                            >
                              <div>
                                <span className="font-medium text-[var(--text)]">
                                  {l.itemName}
                                </span>{' '}
                                <span className="font-mono text-[var(--text-3)]">
                                  {l.sku}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 tabular-nums text-[var(--text-2)]">
                                <span>
                                  {t('实付', 'Net')} {formatCents(l.netPaidCents)}
                                </span>
                                <span>
                                  {t('履约/已结/在途', 'F/S/I')} {l.fulfilledQty}/
                                  {l.settledQty}/{l.inFlightQty}
                                </span>
                                <StatusPill
                                  tone={l.eligibleQty > 0 ? 'primary' : 'neutral'}
                                >
                                  {t('余', 'Rem')} {l.eligibleQty}
                                </StatusPill>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            ) : null}

            {/* ==================== TAB 5: Analytics & Exports (分析) ==================== */}
            {activeTab === 'analytics' && analytics ? (
              <div className="space-y-4">
                <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] p-4">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-[var(--primary-text)]" />
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('退换货运营分析与库存建议导出', 'Returns Analytics & Inventory Movement Exports')}
                      </h2>
                      <p className="text-[11px] text-[var(--text-3)]">
                        {analytics.sampleScopeNote}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleExportCsv('inspections')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] rma-hover-fill"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t('导出仓检明细', 'Inspections CSV')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportCsv('inventory')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t('导出库存移动建议', 'Inventory Moves CSV')}</span>
                    </button>
                  </div>
                </section>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Return Rate by SKU */}
                  <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {t('商品 SKU 退货率', 'Return Rate by SKU')}
                    </h3>
                    <div className="space-y-2.5">
                      {analytics.bySku.map((row) => (
                        <div key={row.sku} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium text-[var(--text)]">
                              {row.itemName}{' '}
                              <span className="font-mono text-[11px] text-[var(--text-3)]">
                                {row.sku}
                              </span>
                            </span>
                            <span className="shrink-0 font-mono font-semibold tabular-nums text-[var(--text)]">
                              {row.fulfilledQty > 0
                                ? formatRateBps(row.returnRateBps)
                                : '—'}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                            <div
                              className="h-full rounded-full bg-[var(--brand)]"
                              style={{
                                width: `${Math.min(100, row.returnRateBps / 100)}%`,
                              }}
                            />
                          </div>
                          <div className="flex justify-between text-[11px] text-[var(--text-3)] tabular-nums">
                            <span>
                              {t('有效退换', 'Returned')} {row.returnedQty} /{' '}
                              {t('已履约', 'Fulfilled')} {row.fulfilledQty}
                            </span>
                            <span>
                              {t('已退净额', 'Refunded')}{' '}
                              {formatCents(row.refundedCents)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Reason & Disposition Breakdown */}
                  <section className="space-y-4">
                    <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-[var(--text)]">
                          {t('退换原因分布', 'Reason Breakdown')}
                        </h3>
                        <span className="text-xs text-[var(--text-3)] tabular-nums">
                          {t('平均处理时长', 'Avg Turnaround')}:{' '}
                          {analytics.completedCount > 0
                            ? `${analytics.avgTurnaroundHours.toFixed(1)}h`
                            : '—'}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {analytics.byReason.map((item) => (
                          <div
                            key={item.reasonCode}
                            className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                          >
                            <span>{reasonLabel(item.reasonCode, locale)}</span>
                            <span className="font-mono font-semibold tabular-nums">
                              {item.count}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                      <h3 className="text-sm font-semibold text-[var(--text)]">
                        {t('仓检去向分布', 'Inspection Disposition Breakdown')}
                      </h3>
                      <div className="grid grid-cols-2 gap-2">
                        {analytics.byDisposition.map((d) => (
                          <div
                            key={d.disposition}
                            className="rounded-xl bg-[var(--block-2)] p-3 text-xs"
                          >
                            <div className="text-[var(--text-3)]">
                              {dispositionLabel(d.disposition, locale)}
                            </div>
                            <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text)]">
                              {d.qty}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </main>

      {/* ==================== Drawers & Modals ==================== */}
      <CreateRmaDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        orders={orders}
        onCreated={() => void loadAll()}
      />

      <RmaDetailDrawer
        open={Boolean(detailRmaId)}
        rmaId={detailRmaId}
        onClose={() => setDetailRmaId(null)}
        departments={departments}
        onChanged={() => void loadAll()}
        onOpenPrintLabel={(d) => setPrintDetail(d)}
        onOpenShare={(ord) => {
          setShareOrder(ord)
          setShareOpen(true)
        }}
        onOpenInspect={(d) => setInspectDetail(d)}
        onOpenSettle={(d) => setSettleDetail(d)}
      />

      <ReceiveInspectDrawer
        open={Boolean(inspectDetail)}
        detail={inspectDetail}
        onClose={() => setInspectDetail(null)}
        onCompleted={() => void loadAll()}
      />

      <QcAdjudicateDrawer
        open={Boolean(qcTarget)}
        inspection={qcTarget}
        onClose={() => setQcTarget(null)}
        onCompleted={() => void loadAll()}
      />

      <SettlementDrawer
        open={Boolean(settleDetail)}
        detail={settleDetail}
        onClose={() => setSettleDetail(null)}
        onCompleted={() => void loadAll()}
      />

      <PolicyEditorDrawer
        open={policyEditOpen}
        policy={editingPolicy}
        onClose={() => setPolicyEditOpen(false)}
        onSaved={() => void loadAll()}
      />

      <OrderCsvImportDrawer
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => void loadAll()}
      />

      <ReturnLabelPrintModal
        detail={printDetail}
        onClose={() => setPrintDetail(null)}
      />

      <SharePortalModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        order={shareOrder}
        onOrderUpdated={(updated) => {
          setShareOrder(updated)
          void loadAll()
        }}
      />
    </div>
  )
}
