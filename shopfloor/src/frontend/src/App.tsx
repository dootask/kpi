import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ClipboardList,
  Download,
  Flame,
  Layers,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Sliders,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AppSelect } from '@/components/AppSelect'
import { CountPill, ShopfloorLogo, StatusBadge } from '@/components/CommonUI'
import { PrintTravelerSheet } from '@/components/PrintSheets'
import {
  dismissOfflineConflictApi,
  downloadAuthedCsv,
  fetchAuditEvents,
  fetchDashboard,
  fetchDepartments,
  fetchMe,
  fetchOfflineConflicts,
  fetchOperations,
  fetchQualityQueue,
  fetchReports,
  fetchReversals,
  fetchRoutes,
  fetchShifts,
  fetchShiftYield,
  fetchTransfers,
  fetchWipBoard,
  fetchWorkOrders,
  toggleRouteStatusApi,
} from '@/lib/api'
import { HostProvider, showToast, useHost } from '@/lib/dootask'
import { formatFpy, formatShortTime, I18nProvider, useT } from '@/lib/i18n'
import type {
  AuditEvent,
  AuthUser,
  DashboardData,
  DepartmentLite,
  OfflineConflict,
  Operation,
  QualityDisposition,
  ReportRecord,
  ReversalRecord,
  RouteTemplate,
  ShiftTemplate,
  ShiftYieldData,
  TransferRecord,
  WipBoardData,
  WorkOrder,
} from '@/lib/types'
import { PublicBoardPage } from '@/pages/PublicBoardPage'
import { ScanReportTab } from '@/pages/ScanReportTab'

const CreateWorkOrderDrawer = lazy(() =>
  import('@/components/Drawers').then((m) => ({
    default: m.CreateWorkOrderDrawer,
  })),
)
const WorkOrderDetailDrawer = lazy(() =>
  import('@/components/Drawers').then((m) => ({
    default: m.WorkOrderDetailDrawer,
  })),
)
const RouteEditorDrawer = lazy(() =>
  import('@/components/Drawers').then((m) => ({
    default: m.RouteEditorDrawer,
  })),
)
const PauseDowntimeDrawer = lazy(() =>
  import('@/components/Drawers').then((m) => ({
    default: m.PauseDowntimeDrawer,
  })),
)
const HandoffDrawer = lazy(() =>
  import('@/components/Drawers').then((m) => ({
    default: m.HandoffDrawer,
  })),
)
const QualityDispositionDrawer = lazy(() =>
  import('@/components/Drawers').then((m) => ({
    default: m.QualityDispositionDrawer,
  })),
)
const ReversalDrawer = lazy(() =>
  import('@/components/Drawers').then((m) => ({
    default: m.ReversalDrawer,
  })),
)
const ShareDisplayModal = lazy(() =>
  import('@/components/ShareDisplayModal').then((m) => ({
    default: m.ShareDisplayModal,
  })),
)

type MainTab = 'scan' | 'orders' | 'wip' | 'quality' | 'master'
type MasterSubTab = 'reports' | 'routes' | 'shifts' | 'audit'

function ShopfloorWorkbench() {
  const t = useT()
  const { theme } = useHost()
  const [tab, setTab] = useState<MainTab>('scan')
  const [masterSub, setMasterSub] = useState<MasterSubTab>('reports')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  // Core data
  const [user, setUser] = useState<AuthUser | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [departments, setDepartments] = useState<Array<DepartmentLite>>([])
  const [routes, setRoutes] = useState<Array<RouteTemplate>>([])
  const [shifts, setShifts] = useState<Array<ShiftTemplate>>([])
  const [workOrders, setWorkOrders] = useState<Array<WorkOrder>>([])
  const [operations, setOperations] = useState<Array<Operation>>([])
  const [inTransitTransfers, setInTransitTransfers] = useState<Array<TransferRecord>>([])
  const [wipBoard, setWipBoard] = useState<WipBoardData | null>(null)
  const [holdOps, setHoldOps] = useState<Array<Operation>>([])
  const [dispositions, setDispositions] = useState<Array<QualityDisposition>>([])
  const [reversals, setReversals] = useState<Array<ReversalRecord>>([])
  const [recentReports, setRecentReports] = useState<Array<ReportRecord>>([])
  const [offlineConflicts, setOfflineConflicts] = useState<Array<OfflineConflict>>([])
  const [shiftYield, setShiftYield] = useState<ShiftYieldData | null>(null)
  const [auditEvents, setAuditEvents] = useState<Array<AuditEvent>>([])

  // Filters
  const [searchQ, setSearchQ] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [teamFilter, setTeamFilter] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)

  // Drawers & Modals state (independent Suspense for every lazy drawer/modal!)
  const [createWoOpen, setCreateWoOpen] = useState(false)
  const [detailWo, setDetailWo] = useState<WorkOrder | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [routeEditTarget, setRouteEditTarget] = useState<RouteTemplate | null>(null)
  const [routeEditOpen, setRouteEditOpen] = useState(false)
  const [pauseOp, setPauseOp] = useState<Operation | null>(null)
  const [pauseOpen, setPauseOpen] = useState(false)
  const [handoffOp, setHandoffOp] = useState<Operation | null>(null)
  const [handoffOpen, setHandoffOpen] = useState(false)
  const [dispOp, setDispOp] = useState<Operation | null>(null)
  const [dispOpen, setDispOpen] = useState(false)
  const [revReport, setRevReport] = useState<ReportRecord | null>(null)
  const [revOpen, setRevOpen] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [printWo, setPrintWo] = useState<WorkOrder | null>(null)

  const loadAll = useCallback(async () => {
    setRefreshing(true)
    try {
      const [
        meRes,
        dashRes,
        woRes,
        opsRes,
        trfRes,
        wipRes,
        qaRes,
        rtRes,
        shRes,
        syRes,
        revRes,
        repRes,
        ocfRes,
      ] = await Promise.all([
        fetchMe().catch(() => null),
        fetchDashboard().catch(() => null),
        fetchWorkOrders().catch(() => []),
        fetchOperations().catch(() => []),
        fetchTransfers('in_transit').catch(() => []),
        fetchWipBoard().catch(() => null),
        fetchQualityQueue().catch(() => ({ holdOperations: [], dispositions: [] })),
        fetchRoutes().catch(() => []),
        fetchShifts().catch(() => []),
        fetchShiftYield().catch(() => null),
        fetchReversals().catch(() => []),
        fetchReports().catch(() => []),
        fetchOfflineConflicts().catch(() => []),
      ])
      if (meRes?.user) setUser(meRes.user)
      if (dashRes) setDashboard(dashRes)
      setWorkOrders(woRes)
      setOperations(opsRes)
      setInTransitTransfers(trfRes)
      if (wipRes) setWipBoard(wipRes)
      setHoldOps(qaRes.holdOperations)
      setDispositions(qaRes.dispositions)
      setRoutes(rtRes)
      setShifts(shRes)
      if (syRes) setShiftYield(syRes)
      setReversals(revRes)
      setRecentReports(repRes)
      setOfflineConflicts(ocfRes)
      fetchDepartments().then(setDepartments).catch(() => {})
      fetchAuditEvents().then(setAuditEvents).catch(() => {})
    } finally {
      setHasLoaded(true)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Bare '/' shortcut to focus search (NEVER hijack Cmd/Ctrl+K!)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        if (searchInputRef.current) {
          e.preventDefault()
          searchInputRef.current.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const filteredOrders = workOrders.filter((wo) => {
    if (statusFilter !== 'all' && wo.status !== statusFilter) return false
    if (teamFilter && String(wo.teamDeptId) !== teamFilter) return false
    if (searchQ.trim()) {
      const q = searchQ.trim().toLowerCase()
      const hay = `${wo.woNo} ${wo.productCode} ${wo.productName} ${wo.teamName}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  const activeHoldCount = holdOps.length
  const canPlan = Boolean(user && (user.isAdmin || user.isPlanner))
  const canLead = Boolean(user && (user.isAdmin || user.isPlanner || user.isLead))
  const canQa = Boolean(user && (user.isAdmin || user.isQa))

  const tabs: Array<{
    key: MainTab
    label: string
    icon: React.ComponentType<{ className?: string }>
    badge?: number
  }> = [
    { key: 'scan', label: t('扫码报工', 'Scan'), icon: QrCode, badge: inTransitTransfers.length || undefined },
    { key: 'orders', label: t('生产单', 'Orders'), icon: ClipboardList },
    { key: 'wip', label: t('在制看板', 'WIP Board'), icon: Activity },
    { key: 'quality', label: t('质量处置', 'Quality'), icon: ShieldCheck, badge: activeHoldCount || undefined },
    { key: 'master', label: t('基础与报表', 'Master'), icon: BarChart3 },
  ]

  const handleExportInventory = async () => {
    try {
      await downloadAuthedCsv(
        '/api/work-orders/export/inventory-suggestion',
        'shopfloor-inventory-suggestions.csv',
      )
      await showToast('success', t('已导出完工入库建议 CSV', 'Exported inventory suggestion CSV'))
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  const handleExportShift = async () => {
    try {
      await downloadAuthedCsv(
        '/api/reports/export/shift',
        'shopfloor-shift-report.csv',
      )
      await showToast('success', t('已导出班报 CSV', 'Exported shift report CSV'))
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      <Toaster theme={theme} position="top-center" richColors />

      {/* Full-width transparent Header aligned with host capsule */}
      <header className="sf-app-header justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <ShopfloorLogo size={28} />
          <span className="truncate text-[15px] font-bold tracking-tight text-[var(--text)]">
            {t('车间报工', 'Shop Floor')}
          </span>

          {/* Desktop Segmented Control (explicit rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav
            aria-label="Primary Tabs"
            className="ml-2 hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((item) => {
              const Icon = item.icon
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none">{item.label}</span>
                  {item.badge ? <CountPill count={item.badge} tone="warning" /> : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right Header Actions: height tracks --capsule-height (30px) */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            aria-label={t('刷新', 'Refresh')}
            style={{ height: 'var(--capsule-height, 30px)' }}
            className="inline-flex w-[30px] items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] sf-hover-fill hover:text-[var(--text)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          {canPlan ? (
            <button
              type="button"
              onClick={() => setCreateWoOpen(true)}
              style={{ height: 'var(--capsule-height, 30px)' }}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white whitespace-nowrap sf-hover-primary"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('新建生产单', 'New Order')}</span>
              <span className="sm:hidden">{t('开单', 'New')}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile Primary Tab Strip */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="sf-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const Icon = item.icon
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="leading-none">{item.label}</span>
                {item.badge ? <CountPill count={item.badge} tone="warning" /> : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Scrollable Content Area */}
      <main
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 md:px-6 md:pt-4"
        style={{
          paddingBottom: 'calc(24px + var(--safe-area-bottom, 0px))',
        }}
      >
        {!hasLoaded ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
            ))}
          </div>
        ) : (
          <>
            {/* TAB 1: SCAN & REPORT */}
            {tab === 'scan' ? (
              <ScanReportTab
                user={user}
                operations={operations}
                inTransitTransfers={inTransitTransfers}
                onRefresh={() => void loadAll()}
                onOpenHandoff={(op) => {
                  setHandoffOp(op)
                  setHandoffOpen(true)
                }}
                onOpenPause={(op) => {
                  setPauseOp(op)
                  setPauseOpen(true)
                }}
              />
            ) : null}

            {/* TAB 2: WORK ORDERS */}
            {tab === 'orders' ? (
              <div className="space-y-4">
                {/* KPI Cards */}
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('在产 / 暂停生产单', 'Active / Paused WOs')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums">
                      <span>{dashboard?.activeWorkOrders ?? 0}</span>
                      <span className="mx-1 text-base font-normal text-[var(--text-4)]">/</span>
                      <span className="text-[var(--danger-text)]">
                        {dashboard?.pausedWorkOrders ?? 0}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('末工序净完工量', 'Terminal Net Good')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                      {dashboard?.terminalNetGoodQty ?? 0}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('全厂在制 / 质检待判', 'Total WIP / Hold')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums">
                      <span className="text-[var(--info-text)]">{dashboard?.totalWipQty ?? 0}</span>
                      <span className="mx-1 text-base font-normal text-[var(--text-4)]">/</span>
                      <span className="text-[var(--warning-text)]">{dashboard?.totalHoldQty ?? 0}</span>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('首过直通率 (FPY)', 'First-Pass Yield')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
                      {formatFpy(dashboard?.overallFpyRate)}
                    </div>
                  </div>
                </div>

                {/* Filter Toolbar */}
                <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                      <input
                        ref={searchInputRef}
                        className="sf-input with-icon"
                        placeholder={t('搜索单号/产品/班组 (按 / 聚焦)', 'Search WO / product (press /)')}
                        value={searchQ}
                        onChange={(e) => setSearchQ(e.target.value)}
                      />
                    </div>
                    <AppSelect
                      variant="pill"
                      value={statusFilter}
                      onValueChange={setStatusFilter}
                      options={[
                        { value: 'all', label: t('全部状态', 'All Status') },
                        { value: 'planned', label: t('计划中', 'Planned') },
                        { value: 'released', label: t('已下达', 'Released') },
                        { value: 'in_progress', label: t('加工中', 'In Progress') },
                        { value: 'paused', label: t('已暂停', 'Paused') },
                        { value: 'completed', label: t('已完工', 'Completed') },
                        { value: 'closed', label: t('已关闭', 'Closed') },
                      ]}
                    />
                    {departments.length > 0 ? (
                      <AppSelect
                        variant="pill"
                        value={teamFilter}
                        onValueChange={setTeamFilter}
                        options={[
                          { value: '', label: t('全部班组', 'All Teams') },
                          ...departments.map((d) => ({ value: String(d.id), label: d.name })),
                        ]}
                      />
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={handleExportInventory}
                    className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] sf-hover-block hover:text-[var(--text)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t('导出完工入库建议 CSV', 'Export Completion CSV')}
                  </button>
                </div>

                {/* Desktop Table (>= 768px) */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {t('生产单号', 'Work Order')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('产品 / 工艺版本', 'Product / Route')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('状态', 'Status')}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {t('计划', 'Plan')}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {t('末站净合格', 'Terminal Good')}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {t('在制 / 待判 / 报废', 'WIP / Hold / Scrap')}
                          </th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                            {t('首过率', 'FPY')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredOrders.map((wo) => (
                          <tr
                            key={wo.id}
                            onClick={() => {
                              setDetailWo(wo)
                              setDetailOpen(true)
                            }}
                            className="cursor-pointer transition-colors sf-hover-block"
                          >
                            <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                              <div className="font-mono font-semibold text-[var(--text)]">
                                {wo.woNo}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {wo.teamName} · {wo.lots.length} {t('批', 'lots')}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <div className="font-medium text-[var(--text)]">
                                {wo.productName}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {wo.routeCode} v{wo.routeVersion}
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <StatusBadge status={wo.status} />
                                {wo.priority === 'urgent' || wo.priority === 'high' ? (
                                  <StatusBadge status={wo.priority} />
                                ) : null}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right font-medium tabular-nums whitespace-nowrap">
                              {wo.plannedQty} {wo.unit}
                            </td>
                            <td className="px-3 py-3 text-right font-bold tabular-nums text-[var(--primary-text)] whitespace-nowrap">
                              {wo.conservation.terminalNetGoodQty} {wo.unit}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                              <span className="text-[var(--info-text)]">
                                {wo.conservation.totalWipQty}
                              </span>
                              <span className="mx-1 text-[var(--text-4)]">/</span>
                              <span className="text-[var(--warning-text)]">
                                {wo.conservation.totalHoldQty}
                              </span>
                              <span className="mx-1 text-[var(--text-4)]">/</span>
                              <span className="text-[var(--danger-text)]">
                                {wo.conservation.totalScrapQty}
                              </span>
                            </td>
                            <td className="py-3 pl-3 pr-4 text-right font-semibold tabular-nums whitespace-nowrap">
                              {formatFpy(wo.conservation.fpyRate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards (< 768px) */}
                <div className="space-y-2.5 md:hidden">
                  {filteredOrders.map((wo) => (
                    <button
                      key={wo.id}
                      type="button"
                      onClick={() => {
                        setDetailWo(wo)
                        setDetailOpen(true)
                      }}
                      className="w-full rounded-2xl bg-[var(--block)] p-4 text-left space-y-2 sf-card-hover"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-[var(--text)]">
                          {wo.woNo}
                        </span>
                        <StatusBadge status={wo.status} />
                      </div>
                      <div className="text-sm font-semibold text-[var(--text)]">
                        {wo.productName}
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                        <span>
                          {t('末站净合格', 'Net Good')}{' '}
                          <strong className="text-[var(--primary-text)]">
                            {wo.conservation.terminalNetGoodQty}/{wo.plannedQty}
                          </strong>
                        </span>
                        <span>
                          {t('在制', 'WIP')} {wo.conservation.totalWipQty}
                        </span>
                        <span>
                          FPY <strong>{formatFpy(wo.conservation.fpyRate)}</strong>
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {/* TAB 3: WIP BOARD */}
            {tab === 'wip' ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                    {wipBoard?.bottleneckStation ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-3 py-1 font-medium text-[var(--danger-text)]">
                        <Flame className="h-3.5 w-3.5" />
                        {t(
                          `当前瓶颈工位：${wipBoard.bottleneckStation}（在制 ${wipBoard.bottleneckWipQty}）`,
                          `Bottleneck: ${wipBoard.bottleneckStation} (WIP ${wipBoard.bottleneckWipQty})`,
                        )}
                      </span>
                    ) : null}
                    <span className="rounded-full bg-[var(--block)] px-3 py-1">
                      {t('在途待交接', 'In-Transit')}: {inTransitTransfers.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShareModalOpen(true)}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] sf-hover-block"
                  >
                    <Share2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    {t('分享 / 嵌入车间只读看板', 'Share / Embed Display Board')}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                  {(wipBoard?.stations ?? []).map((st) => (
                    <div
                      key={st.stationCode}
                      className="rounded-2xl bg-[var(--block)] p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[var(--text)]">
                              {st.stationCode}
                            </span>
                            {st.isBottleneck ? (
                              <StatusBadge status="urgent" customLabel={t('瓶颈', 'Bottleneck')} />
                            ) : null}
                            {st.pausedCount > 0 ? (
                              <StatusBadge status="paused" />
                            ) : null}
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--text-3)]">
                            {st.stationName} · {st.teamName}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-lg font-bold text-[var(--info-text)]">
                            {st.wipQty}
                          </div>
                          <div className="text-[10px] text-[var(--text-3)]">
                            {t('当前在制', 'WIP')}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-xl bg-[var(--block-2)] px-3 py-2">
                          <span className="text-[var(--text-3)]">{t('留存待交接', 'Ready Handoff')}</span>
                          <div className="mt-0.5 font-semibold tabular-nums text-[var(--primary-text)]">
                            {st.goodRetainedQty}
                          </div>
                        </div>
                        <div className="rounded-xl bg-[var(--block-2)] px-3 py-2">
                          <span className="text-[var(--text-3)]">{t('质检待判', 'QA Hold')}</span>
                          <div className="mt-0.5 font-semibold tabular-nums text-[var(--warning-text)]">
                            {st.holdQty}
                          </div>
                        </div>
                      </div>

                      {st.operations.length > 0 ? (
                        <div className="space-y-1.5 border-t border-[var(--separator)] pt-2.5 text-xs">
                          {st.operations.slice(0, 4).map((op) => (
                            <div
                              key={op.id}
                              className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-2.5 py-1.5"
                            >
                              <span className="truncate font-mono">
                                {op.lotNo} · {op.stepCode}
                              </span>
                              <span className="shrink-0 tabular-nums text-[var(--text-2)]">
                                {t('在制', 'WIP')} {op.wipQty}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* TAB 4: QUALITY & REWORK & REVERSALS */}
            {tab === 'quality' ? (
              <div className="space-y-4">
                {/* Pending QA Hold Queue */}
                <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[var(--text)]">
                      {t('待质检复判队列', 'Pending QA Hold Queue')}
                    </h2>
                    <CountPill count={holdOps.length} tone="warning" />
                  </div>
                  {holdOps.length === 0 ? (
                    <div className="rounded-xl bg-[var(--block-2)] py-6 text-center text-xs text-[var(--text-3)]">
                      {t('当前无待判在制品，品质状态正常', 'No held units awaiting QA disposition')}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {holdOps.map((op) => (
                        <div
                          key={op.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-4 py-3"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                              <span className="font-mono">{op.woNo}</span>
                              <span className="font-mono text-[var(--text-2)]">{op.lotNo}</span>
                              <span>
                                {op.stepCode} {op.stepName}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-[var(--warning-text)] font-medium tabular-nums">
                              {t(`待判数量：${op.holdQty} ${op.unit}`, `Held Qty: ${op.holdQty} ${op.unit}`)} · {op.productName}
                            </div>
                          </div>
                          {canQa ? (
                            <button
                              type="button"
                              onClick={() => {
                                setDispOp(op)
                                setDispOpen(true)
                              }}
                              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sf-hover-primary"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              {t('执行质量处置', 'Dispose')}
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Disposition & Reversal History Grid */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                    <h3 className="text-sm font-bold text-[var(--text)]">
                      {t('质量处置与返工派生记录', 'Quality Dispositions & Rework')}
                    </h3>
                    <div className="divide-y divide-[var(--separator)]">
                      {dispositions.map((d) => (
                        <div key={d.id} className="py-2.5 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold">{d.dispNo} · {d.lotNo}</span>
                            <StatusBadge status={d.decision} />
                          </div>
                          <div className="text-[var(--text-2)]">
                            OP{d.stepSeq} {d.stepName} · {t('数量', 'Qty')} <strong className="tabular-nums">{d.qty}</strong>
                            {d.reworkLotNo ? (
                              <span className="ml-2 font-mono text-[var(--primary-text)]">
                                → {d.reworkLotNo}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {d.defectReason || d.notes || '—'} · {d.inspectorName} · {formatShortTime(d.createdAt)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                    <h3 className="text-sm font-bold text-[var(--text)]">
                      {t('可红冲报工与红冲台账', 'Reports & Red-Ink Reversals')}
                    </h3>
                    <div className="divide-y divide-[var(--separator)]">
                      {recentReports.slice(0, 8).map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium">
                              <span className="font-mono">{r.reportNo}</span>
                              <span className="truncate text-[var(--text-2)]">{r.lotNo}</span>
                              {r.isReversed ? (
                                <StatusBadge status="scrap" customLabel={t('已红冲', 'Reversed')} />
                              ) : null}
                            </div>
                            <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                              OP{r.stepSeq} · {t('合格', 'Good')} {r.goodQty} / {t('待判', 'Hold')} {r.holdQty} / {t('报废', 'Scrap')} {r.scrapQty}
                            </div>
                          </div>
                          {!r.isReversed && canLead ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRevReport(r)
                                setRevOpen(true)
                              }}
                              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-[11px] font-medium text-[var(--danger-text)]"
                            >
                              <RotateCcw className="h-3 w-3" />
                              {t('红冲', 'Reverse')}
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    {reversals.length > 0 ? (
                      <div className="border-t border-[var(--separator)] pt-2 text-[11px] text-[var(--text-3)]">
                        {t(`历史已执行红冲：${reversals.length} 笔`, `Applied reversals: ${reversals.length}`)}
                      </div>
                    ) : null}
                  </section>
                </div>

                {/* Offline Conflicts Isolation Panel */}
                {offlineConflicts.filter((c) => c.status === 'isolated').length > 0 ? (
                  <section className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                    <div className="flex items-center gap-2 text-sm font-bold text-[var(--danger-text)]">
                      <AlertTriangle className="h-4 w-4" />
                      {t('离线同步冲突隔离列表', 'Isolated Offline Sync Conflicts')}
                    </div>
                    <div className="space-y-2">
                      {offlineConflicts
                        .filter((c) => c.status === 'isolated')
                        .map((c) => (
                          <div
                            key={c.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs"
                          >
                            <div>
                              <div className="font-semibold text-[var(--danger-text)]">
                                {c.lotNo || c.opId} · {c.operatorName} ({c.deviceEventId})
                              </div>
                              <div className="mt-0.5 text-[var(--text-2)]">{c.conflictReason}</div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await dismissOfflineConflictApi(c.id)
                                await showToast('success', t('已核销隔离记录', 'Conflict dismissed'))
                                void loadAll()
                              }}
                              className="h-7 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)]"
                            >
                              {t('标记已核对', 'Dismiss')}
                            </button>
                          </div>
                        ))}
                    </div>
                  </section>
                ) : null}
              </div>
            ) : null}

            {/* TAB 5: MASTER DATA & SHIFT REPORTS */}
            {tab === 'master' ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                    {(
                      [
                        ['reports', t('班报与直通率', 'Shift Reports')],
                        ['routes', t('工艺路线版本', 'Routes')],
                        ['shifts', t('班次模板', 'Shifts')],
                        ['audit', t('审计与容量', 'Audit & Quota')],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setMasterSub(k)}
                        className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition ${
                          masterSub === k
                            ? 'bg-[var(--segment)] text-[var(--text)]'
                            : 'text-[var(--text-2)]'
                        }`}
                        style={masterSub === k ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  {masterSub === 'reports' ? (
                    <button
                      type="button"
                      onClick={handleExportShift}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] sf-hover-block"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t('导出班报 CSV', 'Export Shift CSV')}
                    </button>
                  ) : null}
                  {masterSub === 'routes' && canPlan ? (
                    <button
                      type="button"
                      onClick={() => {
                        setRouteEditTarget(null)
                        setRouteEditOpen(true)
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sf-hover-primary"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('新建工艺路线', 'New Route')}
                    </button>
                  ) : null}
                </div>

                {masterSub === 'reports' && shiftYield ? (
                  <div className="space-y-4">
                    <div className="rounded-2xl bg-[var(--block)] p-4 text-xs text-[var(--text-2)]">
                      <strong>{t('统计口径：', 'Metric Scope: ')}</strong>
                      {shiftYield.sampleScope}
                    </div>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                      <div className="rounded-2xl bg-[var(--block)] p-4">
                        <div className="text-xs text-[var(--text-3)]">{t('末站净完工产量', 'Terminal Net Output')}</div>
                        <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                          {shiftYield.terminalNetGoodQty}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-[var(--block)] p-4">
                        <div className="text-xs text-[var(--text-3)]">{t('首过率 (FPY)', 'First-Pass Yield')}</div>
                        <div className="mt-1 text-2xl font-bold tabular-nums">
                          {formatFpy(shiftYield.fpyRate)}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-[var(--block)] p-4">
                        <div className="text-xs text-[var(--text-3)]">{t('返工子批数', 'Rework Sub-Lots')}</div>
                        <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--warning-text)]">
                          {shiftYield.reworkSubLotCount}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-[var(--block)] p-4">
                        <div className="text-xs text-[var(--text-3)]">{t('总报废量', 'Total Scrap')}</div>
                        <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--danger-text)]">
                          {shiftYield.totalScrapQty}
                        </div>
                      </div>
                    </div>
                    <div className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                      <h3 className="text-sm font-bold">{t('停机原因分布', 'Downtime by Category')}</h3>
                      {shiftYield.downtimeByCategory.length === 0 ? (
                        <div className="text-xs text-[var(--text-3)]">{t('暂无停机记录', 'No downtime recorded')}</div>
                      ) : (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {shiftYield.downtimeByCategory.map((d) => (
                            <div key={d.category} className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs">
                              <StatusBadge status={d.category} />
                              <span className="font-semibold tabular-nums">
                                {d.events} {t('次', 'x')} / {d.minutes} min
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}

                {masterSub === 'routes' ? (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {routes.map((rt) => (
                      <div key={rt.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <Layers className="h-4 w-4 text-[var(--primary-text)]" />
                              <span className="font-mono text-xs font-bold">
                                {rt.routeCode} v{rt.version}
                              </span>
                              {rt.isFrozen ? (
                                <StatusBadge status="in_progress" customLabel={t('已投产冻结', 'Frozen')} />
                              ) : null}
                              <StatusBadge
                                status={rt.status === 'active' ? 'completed' : 'scrap'}
                                customLabel={rt.status === 'active' ? t('启用', 'Active') : t('停用', 'Inactive')}
                              />
                            </div>
                            <div className="mt-1 text-sm font-semibold">{rt.productName} ({rt.productCode})</div>
                          </div>
                          {canPlan ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setRouteEditTarget(rt)
                                  setRouteEditOpen(true)
                                }}
                                className="h-7 rounded-lg bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)]"
                              >
                                {t('升版/复制', 'New Ver')}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await toggleRouteStatusApi(
                                    rt.id,
                                    rt.status === 'active' ? 'inactive' : 'active',
                                  )
                                  void loadAll()
                                }}
                                className="h-7 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] text-[var(--text-2)]"
                              >
                                {rt.status === 'active' ? t('停用', 'Disable') : t('启用', 'Enable')}
                              </button>
                            </div>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          {rt.steps.map((s) => (
                            <span
                              key={s.id}
                              className="rounded-lg bg-[var(--block-2)] px-2 py-1 text-[var(--text-2)]"
                            >
                              {s.stepCode} {s.stepName} ({s.stationCode})
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {masterSub === 'shifts' ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {shifts.map((s) => (
                      <div key={s.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold">{s.shiftName}</span>
                          <span className="font-mono text-xs text-[var(--text-3)]">{s.shiftCode}</span>
                        </div>
                        <div className="text-xs text-[var(--text-2)] tabular-nums">
                          {s.startTime} – {s.endTime} · {s.timezone}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {s.crossesMidnight
                            ? t('跨日班次（归属开班日）', 'Cross-midnight (attributed to start date)')
                            : t('当日班次', 'Same-day shift')}{' '}
                          · {s.teamName}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {masterSub === 'audit' ? (
                  <div className="space-y-4">
                    <div className="rounded-2xl bg-[var(--block)] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2">
                        <Sliders className="h-4 w-4 text-[var(--primary-text)]" />
                        <span>
                          {t('附件存储占用：', 'Attachment Storage: ')}
                          <strong className="tabular-nums">
                            {dashboard?.storageFiles ?? 0} {t('个文件', 'files')} (
                            {((dashboard?.storageBytes ?? 0) / (1024 * 1024)).toFixed(2)} MB / 2048 MB)
                          </strong>
                        </span>
                      </div>
                    </div>
                    <div className="rounded-2xl bg-[var(--block)] p-4 space-y-2">
                      <h3 className="text-sm font-bold">{t('不可篡改操作审计轨迹', 'Immutable Audit Trail')}</h3>
                      <div className="divide-y divide-[var(--separator)] text-xs">
                        {auditEvents.slice(0, 30).map((ev) => (
                          <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                            <div>
                              <span className="font-medium">{ev.actorName}</span>{' '}
                              <span className="font-mono text-[var(--primary-text)]">{ev.action}</span>{' '}
                              <span className="text-[var(--text-2)]">{ev.entityType} {ev.entityId}</span>
                              {ev.reason ? <span className="ml-2 text-[var(--text-3)]">({ev.reason})</span> : null}
                            </div>
                            <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                              {formatShortTime(ev.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </main>

      {/* Independent <Suspense> per lazy Drawer/Modal so opening a second layer never blanks the base layer */}
      <Suspense fallback={null}>
        <CreateWorkOrderDrawer
          open={createWoOpen}
          onClose={() => setCreateWoOpen(false)}
          routes={routes}
          shifts={shifts}
          departments={departments}
          onCreated={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <WorkOrderDetailDrawer
          open={detailOpen}
          workOrder={detailWo}
          user={user}
          onClose={() => setDetailOpen(false)}
          onChanged={() => void loadAll()}
          onPrintTraveler={(wo) => setPrintWo(wo)}
          onOpenHandoff={(op) => {
            setHandoffOp(op)
            setHandoffOpen(true)
          }}
          onOpenPause={(op) => {
            setPauseOp(op)
            setPauseOpen(true)
          }}
          onOpenDisposition={(op) => {
            setDispOp(op)
            setDispOpen(true)
          }}
          onOpenReversal={(rep) => {
            setRevReport(rep)
            setRevOpen(true)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RouteEditorDrawer
          open={routeEditOpen}
          baseRoute={routeEditTarget}
          departments={departments}
          onClose={() => setRouteEditOpen(false)}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PauseDowntimeDrawer
          open={pauseOpen}
          op={pauseOp}
          onClose={() => setPauseOpen(false)}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <HandoffDrawer
          open={handoffOpen}
          op={handoffOp}
          onClose={() => setHandoffOpen(false)}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <QualityDispositionDrawer
          open={dispOpen}
          op={dispOp}
          onClose={() => setDispOpen(false)}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ReversalDrawer
          open={revOpen}
          report={revReport}
          onClose={() => setRevOpen(false)}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ShareDisplayModal
          open={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
          departments={departments}
          canManage={canLead}
        />
      </Suspense>

      <PrintTravelerSheet workOrder={printWo} onClose={() => setPrintWo(null)} />
    </div>
  )
}

export default function App() {
  const boardToken =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('board')
      : null

  return (
    <I18nProvider>
      <HostProvider>
        {boardToken ? (
          <PublicBoardPage token={boardToken} />
        ) : (
          <ShopfloorWorkbench />
        )}
      </HostProvider>
    </I18nProvider>
  )
}
