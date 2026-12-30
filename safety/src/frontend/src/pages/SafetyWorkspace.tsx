import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Upload,
  WifiOff,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ActionStatusBadge,
  HierarchyBadge,
  IncidentTypeBadge,
  SeverityBadge,
  StatusBadge,
  UserAvatar,
  formatLocalTime,
} from '@/components/SafetyBadges'
import {
  clearOfflineQueue,
  downloadAnonymizedCsv,
  fetchAllActions,
  fetchDashboard,
  fetchIncidents,
  fetchMe,
  fetchProjects,
  fetchRegulatoryPackets,
  fetchWorkhours,
  getOfflineQueue,
  syncOfflineQueueApi,
} from '@/lib/api'
import { showToast, useDooTask } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  CorrectiveAction,
  DashboardResponse,
  Incident,
  MeProfile,
  Project,
  RegulatoryPacket,
  WorkhourRecord,
} from '@/lib/types'

// Independent React.lazy drawers (each gets its own <Suspense>!)
const QuickReportDrawer = lazy(() => import('@/components/QuickReportDrawer'))
const IncidentDetailDrawer = lazy(() => import('@/components/IncidentDetailDrawer'))
const CsvImportDrawer = lazy(() => import('@/components/CsvImportDrawer'))
const WorkhoursModal = lazy(() => import('@/components/WorkhoursModal'))

type WorkspaceTab = 'incidents' | 'actions' | 'metrics' | 'regulatory'
type DetailTab = 'overview' | 'people' | 'investigation' | 'actions' | 'regulatory'

function parseWorkspaceTab(raw: string | null): WorkspaceTab | null {
  switch (raw?.trim().toLowerCase()) {
    case 'incidents':
      return 'incidents'
    case 'actions':
      return 'actions'
    case 'metrics':
      return 'metrics'
    case 'regulatory':
      return 'regulatory'
    default:
      return null
  }
}

function parseDetailTab(raw: string | null): DetailTab | null {
  switch (raw?.trim().toLowerCase()) {
    case 'overview':
      return 'overview'
    case 'people':
      return 'people'
    case 'investigation':
      return 'investigation'
    case 'actions':
      return 'actions'
    case 'regulatory':
      return 'regulatory'
    default:
      return null
  }
}

export default function SafetyWorkspace() {
  const { status: hostStatus } = useDooTask()
  const { t } = useLocale()
  const rootRef = useRef<HTMLDivElement>(null)

  const sp = useMemo(
    () =>
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : new URLSearchParams(),
    [],
  )
  const isEmbed = sp.get('embed') === '1'
  const hideHeader = sp.get('hideHeader') === '1'

  const [tab, setTab] = useState<WorkspaceTab>(() => parseWorkspaceTab(sp.get('tab')) ?? 'incidents')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [me, setMe] = useState<MeProfile | null>(null)
  const [projects, setProjects] = useState<Array<Project>>([])
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null)
  const [incidents, setIncidents] = useState<Array<Incident>>([])
  const [actions, setActions] = useState<Array<CorrectiveAction>>([])
  const [workhours, setWorkhours] = useState<Array<WorkhourRecord>>([])
  const [packets, setPackets] = useState<Array<RegulatoryPacket>>([])

  // Explicit filter parameters ONLY (NO global search: protocol)
  const [projectId, setProjectId] = useState(
    () => sp.get('projectId') || sp.get('project_id') || 'all',
  )
  const [severity, setSeverity] = useState('all')
  const [incidentType, setIncidentType] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [showMobileFilters, setShowMobileFilters] = useState(false)

  // Drawers & modals state
  const [reportOpen, setReportOpen] = useState(false)
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null)
  const [selectedDetailTab, setSelectedDetailTab] = useState<DetailTab>('overview')
  const [detailOpen, setDetailOpen] = useState(false)
  const pendingDeepLinkRef = useRef<{
    incidentId: string | null
    actionId: string | null
    packetId: string | null
    detailTab: DetailTab | null
  } | null>({
    incidentId: sp.get('incidentId') || sp.get('incident_id'),
    actionId: sp.get('actionId') || sp.get('action_id'),
    packetId: sp.get('packetId') || sp.get('packet_id'),
    detailTab: parseDetailTab(sp.get('detailTab') || sp.get('detail_tab')),
  })
  const [importOpen, setImportOpen] = useState(false)
  const [modalMode, setModalMode] = useState<'workhours' | 'project'>('workhours')
  const [modalOpen, setModalOpen] = useState(false)

  // Offline queue state
  const [offlineCount, setOfflineCount] = useState(() => getOfflineQueue().length)
  const [syncingOffline, setSyncingOffline] = useState(false)

  const activeFilterCount =
    (projectId !== 'all' ? 1 : 0) +
    (severity !== 'all' ? 1 : 0) +
    (incidentType !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0)

  const loadAll = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true)
      } else {
        setLoading(true)
      }
      setErrorMsg(null)
      try {
        // Warm server-side auth cache with a single /me call first to avoid cold-boot thundering herd
        const meRes = await fetchMe()
        const [projRes, dashRes, incRes, actRes, whRes, pktRes] =
          await Promise.all([
            fetchProjects(),
            fetchDashboard({ projectId, dateFrom, dateTo }),
            fetchIncidents({
              projectId,
              severity,
              incidentType,
              status: statusFilter,
              dateFrom,
              dateTo,
              pageSize: 50,
            }),
            fetchAllActions({ projectId }),
            fetchWorkhours(projectId),
            fetchRegulatoryPackets(),
          ])
        setMe(meRes)
        setProjects(projRes)
        setDashboard(dashRes)
        setIncidents(incRes.incidents ?? [])
        setActions(actRes)
        setWorkhours(whRes)
        setPackets(pktRes)
        setHasLoaded(true)
      } catch (err) {
        const msg =
          (err as Error)?.message ||
          t('加载安全事件数据失败，请检查权限或稍后重试', 'Failed to load safety workspace')
        setErrorMsg(msg)
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [projectId, severity, incidentType, statusFilter, dateFrom, dateTo, t],
  )

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadAll(hasLoaded)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostStatus, projectId, severity, incidentType, statusFilter, dateFrom, dateTo])

  // Resolve federated-search / deep-link open.query once initial workspace data has loaded
  useEffect(() => {
    if (!hasLoaded) return
    const pending = pendingDeepLinkRef.current
    if (!pending) return
    pendingDeepLinkRef.current = null

    let targetIncidentId = pending.incidentId
    let targetDetailTab: DetailTab = pending.detailTab ?? 'overview'

    if (!targetIncidentId && pending.actionId) {
      const matchedAction = actions.find((a) => a.id === pending.actionId)
      if (matchedAction) {
        targetIncidentId = matchedAction.incidentId
        if (!pending.detailTab) targetDetailTab = 'actions'
      }
    }
    if (!targetIncidentId && pending.packetId) {
      const matchedPacket = packets.find((p) => p.id === pending.packetId)
      if (matchedPacket) {
        targetIncidentId = matchedPacket.incidentId
        if (!pending.detailTab) targetDetailTab = 'regulatory'
      }
    }

    if (targetIncidentId) {
      setSelectedIncidentId(targetIncidentId)
      setSelectedDetailTab(targetDetailTab)
      setDetailOpen(true)
    }
  }, [hasLoaded, actions, packets])

  // Public iframe embed auto height sync
  useEffect(() => {
    if (!isEmbed || typeof window === 'undefined' || window.parent === window) {
      return
    }
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastHeight = 0
    let timer = 0
    const emit = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage({ type: 'dootask:safety:resize', height: h }, '*')
      }
    }
    emit()
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(emit, 50)
    })
    ro.observe(el)
    return () => {
      window.clearTimeout(timer)
      ro.disconnect()
    }
  }, [isEmbed])

  function resetFilters() {
    setProjectId('all')
    setSeverity('all')
    setIncidentType('all')
    setStatusFilter('all')
    setDateFrom('')
    setDateTo('')
  }

  async function handleSyncOffline() {
    const queue = getOfflineQueue()
    if (queue.length === 0) return
    setSyncingOffline(true)
    try {
      const res = await syncOfflineQueueApi(queue)
      clearOfflineQueue()
      setOfflineCount(0)
      void showToast(
        'success',
        t(
          `离线同步完成：新增 ${res.accepted} 条，去重 ${res.deduplicated} 条`,
          `Offline sync: ${res.accepted} accepted, ${res.deduplicated} deduped`,
        ),
      )
      await loadAll(true)
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('离线同步失败', 'Sync failed'))
    } finally {
      setSyncingOffline(false)
    }
  }

  async function handleExportCsv() {
    try {
      await downloadAnonymizedCsv({
        projectId,
        severity,
        incidentType,
        status: statusFilter,
      })
      void showToast('success', t('已导出脱敏 CSV（不含个人隐私）', 'Exported anonymized CSV'))
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('导出失败', 'Export failed'))
    }
  }

  function openIncident(id: string, detailTab: DetailTab = 'overview') {
    setSelectedIncidentId(id)
    setSelectedDetailTab(detailTab)
    setDetailOpen(true)
  }

  const navTabs: Array<{ key: WorkspaceTab; label: string; count?: number }> = [
    {
      key: 'incidents',
      label: t('事件台账', 'Incidents'),
      count: dashboard?.openIncidents,
    },
    {
      key: 'actions',
      label: t('整改追踪', 'Actions'),
      count: dashboard?.openActions,
    },
    { key: 'metrics', label: t('指标与工时', 'Metrics') },
    { key: 'regulatory', label: t('监管报送', 'Regulatory') },
  ]

  const metrics = dashboard?.metrics

  return (
    <div
      ref={rootRef}
      className={`flex w-full flex-col ${isEmbed ? 'min-h-0 bg-transparent' : 'h-[100dvh]'}`}
    >
      {/* Transparent borderless header aligned with host capsule */}
      {!hideHeader && (
        <header className="sf-app-header">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* Pure flat solid-color app icon (no gradient, no shadow) */}
            <div
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
              style={{ backgroundColor: '#DC6B19' }}
            >
              <ShieldAlert className="h-4 w-4 text-white" />
            </div>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('安全事件', 'Safety Incident')}
            </h1>
          </div>

          {/* Desktop segmented tabs (concentric radius: rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav
            aria-label={t('主导航', 'Main navigation')}
            className="hidden md:inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            {navTabs.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span>{item.label}</span>
                  {item.count !== undefined && item.count > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                      <span>{item.count}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAll(true)}
              aria-label={t('刷新', 'Refresh')}
              className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] sf-hover-block"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap select-none sf-hover-primary"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('快速上报', 'Report')}</span>
            </button>
          </div>
        </header>
      )}

      {/* Mobile independent level-1 tab strip */}
      {!hideHeader && (
        <div className="shrink-0 overflow-x-auto sf-no-scrollbar bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
            {navTabs.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span>{item.label}</span>
                  {item.count !== undefined && item.count > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                      <span>{item.count}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Full-width scrollable main canvas */}
      <main
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${
          isEmbed
            ? 'px-3 py-3'
            : 'px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]'
        }`}
      >
        <div className="space-y-4">
          {/* Offline pending queue banner */}
          {offlineCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--warning-soft)] px-4 py-2.5 text-xs text-[var(--warning-text)]">
              <div className="flex items-center gap-2">
                <WifiOff className="h-4 w-4 shrink-0" />
                <span>
                  {t(
                    `本地离线队列待同步 ${offlineCount} 条现场上报，恢复网络后请点击同步`,
                    `${offlineCount} offline field report(s) pending sync`,
                  )}
                </span>
              </div>
              <button
                type="button"
                disabled={syncingOffline}
                onClick={() => void handleSyncOffline()}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--warning)] px-3 text-xs font-medium text-white disabled:opacity-50"
              >
                {syncingOffline && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>{t('立即同步', 'Sync Now')}</span>
              </button>
            </div>
          )}

          {/* KPI Strip (borderless flat cards, keep white bg on hover with green 1px ring) */}
          <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
            <div className="sf-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span>{t('未闭环 / 总事件', 'Open / Total')}</span>
                <ShieldAlert className="h-4 w-4 text-[var(--info-text)]" />
              </div>
              <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                <span className="text-2xl font-bold text-[var(--text)]">
                  {dashboard?.openIncidents ?? 0}
                </span>
                <span className="text-xs text-[var(--text-3)]">
                  / {dashboard?.totalIncidents ?? 0}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                {t(
                  `紧急/重大 ${dashboard?.emergencyCount ?? 0} · 重开 ${dashboard?.reopenedCount ?? 0}`,
                  `Emergency/Crit ${dashboard?.emergencyCount ?? 0} · Reopened ${dashboard?.reopenedCount ?? 0}`,
                )}
              </div>
            </div>

            <div className="sf-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span>{t('TRIR（每20万工时）', 'TRIR (/200k hrs)')}</span>
                <BarChart3 className="h-4 w-4 text-[var(--warning-text)]" />
              </div>
              <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                <span className="text-2xl font-bold text-[var(--text)]">
                  {metrics?.trirDisplay ?? '—'}
                </span>
                {metrics?.workhoursMissing && (
                  <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                    {t('工时缺失', 'Missing hrs')}
                  </span>
                )}
              </div>
              <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                {metrics?.totalWorkhours
                  ? t(
                      `分母 ${metrics.totalWorkhours.toLocaleString()} 工时 · 未遂率 ${metrics.nearMissRateDisplay}`,
                      `${metrics.totalWorkhours.toLocaleString()} hrs · Near-Miss ${metrics.nearMissRateDisplay}`,
                    )
                  : t('缺少工时分母，指标不以 0 误报', 'Missing workhours denominator')}
              </div>
            </div>

            <div className="sf-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span>{t('整改按期闭环率', 'On-Time Actions')}</span>
                <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
              </div>
              <div className="mt-2 text-2xl font-bold tabular-nums text-[var(--text)]">
                {metrics?.onTimeActionRateDisplay ?? '—'}
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                {t(
                  `待整改 ${dashboard?.openActions ?? 0} 项 · 曾重开 ${metrics?.reopenedActions ?? 0} 项`,
                  `${dashboard?.openActions ?? 0} open · ${metrics?.reopenedActions ?? 0} reopened`,
                )}
              </div>
            </div>

            <div className="sf-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span>{t('未遂上报 / 重复事件', 'Near-Miss / Repeat')}</span>
                <AlertTriangle className="h-4 w-4 text-[var(--danger-text)]" />
              </div>
              <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                <span className="text-2xl font-bold text-[var(--text)]">
                  {metrics?.nearMissCount ?? 0}
                </span>
                <span className="text-xs text-[var(--text-3)]">
                  / {t(`重复 ${metrics?.repeatIncidentCount ?? 0}`, `Repeat ${metrics?.repeatIncidentCount ?? 0}`)}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                {t('公开看板严格脱敏，不含个人隐私', 'Anonymized KPIs · Zero PII exposed')}
              </div>
            </div>
          </section>

          {errorMsg && (
            <div className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
              {errorMsg}
            </div>
          )}

          {/* TAB 1: INCIDENTS LEDGER (Explicit Filters Only — NO global search:) */}
          {tab === 'incidents' && (
            <section className="space-y-3">
              {/* Filter Toolbar */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-full sm:w-auto">
                  <AppSelect
                    variant="pill"
                    value={projectId}
                    onValueChange={setProjectId}
                    options={[
                      { value: 'all', label: t('全部项目', 'All Projects') },
                      ...projects.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                  />
                </div>

                {/* Mobile filter collapse toggle */}
                <button
                  type="button"
                  onClick={() => setShowMobileFilters((v) => !v)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text-2)] md:hidden"
                >
                  <Filter className="h-3.5 w-3.5" />
                  <span>{t('筛选', 'Filters')}</span>
                  {activeFilterCount > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                      <span>{activeFilterCount}</span>
                    </span>
                  )}
                </button>

                <div
                  className={`${
                    showMobileFilters ? 'flex' : 'hidden'
                  } w-full flex-wrap items-center gap-2 md:flex md:w-auto`}
                >
                  <AppSelect
                    variant="pill"
                    value={severity}
                    onValueChange={setSeverity}
                    options={[
                      { value: 'all', label: t('全部等级', 'All Severities') },
                      { value: 'emergency', label: t('紧急 Emergency', 'Emergency') },
                      { value: 'critical', label: t('重大 Critical', 'Critical') },
                      { value: 'major', label: t('较大 Major', 'Major') },
                      { value: 'moderate', label: t('一般 Moderate', 'Moderate') },
                      { value: 'minor', label: t('轻微 Minor', 'Minor') },
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={incidentType}
                    onValueChange={setIncidentType}
                    options={[
                      { value: 'all', label: t('全部类型', 'All Types') },
                      { value: 'near_miss', label: t('未遂事件', 'Near Miss') },
                      { value: 'injury', label: t('人身伤害', 'Injury') },
                      { value: 'environmental', label: t('环境事件', 'Environmental') },
                      { value: 'property_damage', label: t('财产损失', 'Property') },
                      { value: 'equipment_failure', label: t('设备故障', 'Equipment') },
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('全部状态', 'All Statuses') },
                      { value: 'reported', label: t('已上报', 'Reported') },
                      { value: 'triaged', label: t('已分级', 'Triaged') },
                      { value: 'controlled', label: t('已隔离', 'Controlled') },
                      { value: 'investigating', label: t('调查中', 'Investigating') },
                      { value: 'actions_open', label: t('整改中', 'Actions Open') },
                      { value: 'verifying', label: t('待复核关闭', 'Verifying') },
                      { value: 'reopened', label: t('已重开', 'Reopened') },
                      { value: 'closed', label: t('已关闭', 'Closed') },
                    ]}
                  />
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] sf-hover-fill"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{t('重置', 'Reset')}</span>
                    </button>
                  )}
                </div>

                <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] sf-hover-block hover:text-[var(--text)]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t('CSV 导入', 'Import')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportCsv()}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] sf-hover-block hover:text-[var(--text)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t('脱敏导出', 'Export CSV')}</span>
                  </button>
                </div>
              </div>

              {/* Loading / Empty / Dual Desktop-Table & Mobile-Card List */}
              {loading && !hasLoaded ? (
                <div className="rounded-2xl bg-[var(--block)] p-6 space-y-3">
                  {[1, 2, 3].map((k) => (
                    <div key={k} className="h-12 animate-pulse rounded-xl bg-[var(--fill)]" />
                  ))}
                </div>
              ) : incidents.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] py-14 text-center">
                  <ShieldAlert className="mx-auto h-8 w-8 text-[var(--text-4)]" />
                  <div className="mt-2.5 text-sm font-medium text-[var(--text)]">
                    {t('当前筛选条件下暂无安全事件', 'No incidents match current filters')}
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-3)]">
                    {t('点击右上角「快速上报」即可在 15 秒内完成现场登记', 'Use Quick Report to log a field safety incident')}
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Table (>= 768px) */}
                  <div className="hidden md:block overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="border-b border-[var(--separator)] text-[12px] font-medium text-[var(--text-3)]">
                            <th className="py-3 pl-4 pr-3 whitespace-nowrap">{t('事件编号 / 标题', 'Incident')}</th>
                            <th className="py-3 px-3 whitespace-nowrap">{t('类型 / 等级', 'Type / Severity')}</th>
                            <th className="py-3 px-3 whitespace-nowrap">{t('地点 / 班组', 'Location / Crew')}</th>
                            <th className="py-3 px-3 whitespace-nowrap">{t('状态', 'Status')}</th>
                            <th className="py-3 px-3 whitespace-nowrap">{t('整改 / 证据', 'Actions / Evidence')}</th>
                            <th className="py-3 pl-3 pr-4 whitespace-nowrap text-right">{t('发生时间', 'Occurred')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--separator)] text-[13px]">
                          {incidents.map((inc) => (
                            <tr
                              key={inc.id}
                              onClick={() => openIncident(inc.id)}
                              className="cursor-pointer transition-colors sf-hover-block"
                            >
                              <td className="py-3 pl-4 pr-3">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-[var(--text-2)] tabular-nums whitespace-nowrap">
                                    {inc.incidentNo}
                                  </span>
                                  {inc.isRepeat && (
                                    <span className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)] whitespace-nowrap">
                                      {t('重复', 'Repeat')}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 font-medium text-[var(--text)] line-clamp-1">
                                  {inc.title}
                                </div>
                                <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                  {inc.projectName}
                                </div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <IncidentTypeBadge type={inc.incidentType} />
                                  <SeverityBadge severity={inc.severity} />
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <div className="text-[var(--text)] line-clamp-1">{inc.location}</div>
                                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                                  <UserAvatar userid={inc.reporterId} name={inc.reporterName} size={16} />
                                  <span>{inc.reporterName}</span>
                                  {inc.crewName && <span>{inc.crewName}</span>}
                                </div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <StatusBadge status={inc.status} />
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap text-xs tabular-nums text-[var(--text-2)]">
                                <div>
                                  {t(`待整改 ${inc.openActionCount}/${inc.totalActionCount}`, `Open ${inc.openActionCount}/${inc.totalActionCount}`)}
                                </div>
                                <div className="text-[11px] text-[var(--text-3)]">
                                  {t(`证据 ${inc.evidenceCount} · 隔离 ${inc.controlCount}`, `Evid ${inc.evidenceCount} · Ctrl ${inc.controlCount}`)}
                                </div>
                              </td>
                              <td className="py-3 pl-3 pr-4 whitespace-nowrap text-right text-xs tabular-nums text-[var(--text-2)]">
                                {formatLocalTime(inc.occurredAt, inc.projectTimezone)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Mobile Flat Block Cards (< 768px, 0 horizontal overflow) */}
                  <div className="space-y-2.5 md:hidden">
                    {incidents.map((inc) => (
                      <button
                        key={inc.id}
                        type="button"
                        onClick={() => openIncident(inc.id)}
                        className="w-full rounded-2xl bg-[var(--block)] p-3.5 text-left space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-[var(--text-2)] tabular-nums">
                            {inc.incidentNo}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <SeverityBadge severity={inc.severity} />
                            <StatusBadge status={inc.status} />
                          </div>
                        </div>
                        <div className="text-[14px] font-semibold leading-snug text-[var(--text)]">
                          {inc.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                          <IncidentTypeBadge type={inc.incidentType} />
                          <span>{inc.location}</span>
                          {inc.crewName && <span>{inc.crewName}</span>}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-[var(--text-3)]">
                          <span className="flex items-center gap-1.5">
                            <UserAvatar userid={inc.reporterId} name={inc.reporterName} size={16} />
                            <span>{inc.reporterName}</span>
                          </span>
                          <span className="tabular-nums">
                            {formatLocalTime(inc.occurredAt, inc.projectTimezone)}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </section>
          )}

          {/* TAB 2: CORRECTIVE ACTIONS TRACKER */}
          {tab === 'actions' && (
            <section className="space-y-3">
              <div className="overflow-hidden rounded-2xl bg-[var(--block)] divide-y divide-[var(--separator)]">
                {actions.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[var(--text-3)]">
                    {t('暂无整改措施', 'No corrective actions')}
                  </div>
                ) : (
                  actions.map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => openIncident(act.incidentId)}
                      className="flex w-full flex-col gap-2 px-4 py-3.5 text-left transition-colors sf-hover-block sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-[var(--text-2)]">
                            {act.actionNo}
                          </span>
                          <span className="text-xs text-[var(--text-3)]">{act.incidentNo}</span>
                          <HierarchyBadge type={act.hierarchyType} />
                          <ActionStatusBadge status={act.status} />
                          {act.reopenCount > 0 && (
                            <span className="text-[11px] font-medium text-[var(--danger-text)]">
                              {t(`失败重开 ×${act.reopenCount}`, `Reopened ×${act.reopenCount}`)}
                            </span>
                          )}
                        </div>
                        <div className="text-[13px] font-semibold text-[var(--text)]">
                          {act.title}
                        </div>
                        <div className="text-xs text-[var(--text-2)] line-clamp-1">
                          {t('验证标准：', 'Criteria: ')}
                          {act.verificationCriteria}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 text-xs text-[var(--text-2)]">
                        <span className="flex items-center gap-1.5">
                          <UserAvatar userid={act.ownerId} name={act.ownerName} size={18} />
                          <span>{act.ownerName}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums text-[var(--text-3)]">
                          <Clock className="h-3.5 w-3.5" />
                          {act.dueDate}
                        </span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </section>
          )}

          {/* TAB 3: HSE METRICS & WORKHOUR DENOMINATOR */}
          {tab === 'metrics' && (
            <section className="space-y-4">
              {metrics?.missingWorkhourProjects &&
                metrics.missingWorkhourProjects.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--warning-soft)] px-4 py-3 text-xs text-[var(--warning-text)]">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <div className="font-semibold">
                          {t('部分项目工时分母缺失，相关比率显示为“—”而非 0', 'Missing workhours denominator — rates show "—" rather than 0')}
                        </div>
                        <div className="mt-0.5">
                          {t('缺失工时项目：', 'Missing projects: ')}
                          {metrics.missingWorkhourProjects.join('、')}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setModalMode('workhours')
                        setModalOpen(true)
                      }}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--warning)] px-3 text-xs font-medium text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t('补录工时分母', 'Record Workhours')}</span>
                    </button>
                  </div>
                )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[14px] font-semibold text-[var(--text)]">
                  {t('按项目安全指标（TRIR / 未遂率）', 'Project HSE Metrics (TRIR / Near-Miss Rate)')}
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setModalMode('project')
                      setModalOpen(true)
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] sf-hover-block"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('新建项目', 'New Project')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalMode('workhours')
                      setModalOpen(true)
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sf-hover-primary"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('录入工时', 'Add Workhours')}</span>
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                        <th className="py-3 pl-4 pr-3 whitespace-nowrap">{t('项目名称', 'Project')}</th>
                        <th className="py-3 px-3 whitespace-nowrap text-right">{t('事件数', 'Incidents')}</th>
                        <th className="py-3 px-3 whitespace-nowrap text-right">{t('可记录伤害', 'Recordable')}</th>
                        <th className="py-3 px-3 whitespace-nowrap text-right">{t('未遂', 'Near-Miss')}</th>
                        <th className="py-3 px-3 whitespace-nowrap text-right">{t('可用工时', 'Workhours')}</th>
                        <th className="py-3 px-3 whitespace-nowrap text-right">TRIR</th>
                        <th className="py-3 pl-3 pr-4 whitespace-nowrap text-right">{t('未遂率', 'Near-Miss Rate')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)] text-[13px] tabular-nums">
                      {(metrics?.byProject ?? []).map((row) => (
                        <tr key={row.projectId} className="sf-hover-block">
                          <td className="py-3 pl-4 pr-3 font-medium text-[var(--text)]">
                            {row.projectName}
                          </td>
                          <td className="py-3 px-3 text-right">{row.incidentCount}</td>
                          <td className="py-3 px-3 text-right">{row.recordableCount}</td>
                          <td className="py-3 px-3 text-right">{row.nearMissCount}</td>
                          <td className="py-3 px-3 text-right">
                            {row.workhours ? (
                              row.workhours.toLocaleString()
                            ) : (
                              <span className="text-xs text-[var(--warning-text)]">
                                {t('缺失', 'Missing')}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold">
                            {row.trirDisplay}
                          </td>
                          <td className="py-3 pl-3 pr-4 text-right font-semibold">
                            {row.nearMissRateDisplay}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Workhours Ledger */}
              <div className="space-y-2">
                <h3 className="text-[13px] font-semibold text-[var(--text)]">
                  {t('已登记工时分母台账', 'Recorded Workhours Ledger')} ({workhours.length})
                </h3>
                <div className="overflow-hidden rounded-2xl bg-[var(--block)] divide-y divide-[var(--separator)]">
                  {workhours.map((wh) => (
                    <div
                      key={wh.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[var(--text)]">{wh.projectName}</span>
                        <span className="ml-2 text-[var(--text-2)]">{wh.periodMonth}</span>
                        {wh.crewName && <span className="ml-2 text-[var(--text-3)]">{wh.crewName}</span>}
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="font-semibold text-[var(--primary-text)]">
                          {wh.hoursWorked.toLocaleString()} h
                        </span>
                        <span className="text-[var(--text-3)]">
                          {wh.headcount} {t('人', 'ppl')}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* TAB 4: REGULATORY PACKETS */}
          {tab === 'regulatory' && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--text)]">
                  <FileSpreadsheet className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>{t('脱敏监管报送准备包列表', 'Regulatory Report Packets')}</span>
                </h2>
                <span className="text-xs text-[var(--text-3)]">
                  {t('人工复核后外报，系统不自动直报监管机关', 'Prepared for human review only; never auto-submitted')}
                </span>
              </div>
              <div className="space-y-2.5">
                {packets.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                    {t('暂无监管报送包，可在任意事件详情的「监管与审计」标签生成', 'No packets yet — generate one inside any incident drawer')}
                  </div>
                ) : (
                  packets.map((pkt) => (
                    <button
                      key={pkt.id}
                      type="button"
                      onClick={() => openIncident(pkt.incidentId)}
                      className="sf-card-hover w-full rounded-2xl bg-[var(--block)] p-4 text-left space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-[var(--primary-text)]" />
                          <span className="font-mono text-xs font-semibold text-[var(--text)]">
                            {pkt.packetNo}
                          </span>
                          <span className="text-xs text-[var(--text-3)]">{pkt.incidentNo}</span>
                        </div>
                        <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                          {pkt.jurisdiction} · {pkt.status}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--text-2)]">
                        {pkt.anonymizedSummary}
                      </p>
                      <div className="flex items-center gap-3 text-[11px] text-[var(--text-3)]">
                        <span className="inline-flex items-center gap-1">
                          <ClipboardList className="h-3.5 w-3.5" />
                          {t(`证据清单 ${pkt.evidenceManifest.length} 项`, `${pkt.evidenceManifest.length} evidence`)}
                        </span>
                        <span>{t(`准备人 ${pkt.preparedByName}`, `By ${pkt.preparedByName}`)}</span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Independent <Suspense> per lazy drawer/modal */}
      <Suspense fallback={null}>
        <QuickReportDrawer
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          projects={projects}
          incidents={incidents}
          defaultProjectId={projectId}
          onCreated={(created) => {
            void loadAll(true)
            openIncident(created.id)
          }}
          onOfflineQueued={() => setOfflineCount(getOfflineQueue().length)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <IncidentDetailDrawer
          incidentId={selectedIncidentId}
          initialTab={selectedDetailTab}
          open={detailOpen}
          onClose={() => setDetailOpen(false)}
          me={me}
          onMutated={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CsvImportDrawer
          open={importOpen}
          onClose={() => setImportOpen(false)}
          projects={projects}
          defaultProjectId={projectId}
          onImported={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <WorkhoursModal
          open={modalOpen}
          mode={modalMode}
          onClose={() => setModalOpen(false)}
          projects={projects}
          defaultProjectId={projectId}
          onSaved={() => void loadAll(true)}
        />
      </Suspense>
    </div>
  )
}
