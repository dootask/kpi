import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Gauge,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  X,
} from 'lucide-react'
import {
  HeartbeatStrip,
  MonitorTypePill,
  SslBadge,
  StatusDot,
} from '#/components/UptimeBadges'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  fetchMe,
  fetchMonitors,
  probeMonitorNowApi,
  updateMonitorApi,
} from '#/lib/api'
import { confirmAction, getAppTokenSafe, showToast } from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type { MeResponse, Monitor, MonitorKpi } from '#/lib/types'

const IncidentsView = lazy(() =>
  import('#/components/IncidentsView').then((m) => ({
    default: m.IncidentsView,
  })),
)
const StatusAlertsView = lazy(() =>
  import('#/components/StatusAlertsView').then((m) => ({
    default: m.StatusAlertsView,
  })),
)
const MonitorDetailDrawer = lazy(() =>
  import('#/components/MonitorDetailDrawer').then((m) => ({
    default: m.MonitorDetailDrawer,
  })),
)
const MonitorFormModal = lazy(() =>
  import('#/components/MonitorFormModal').then((m) => ({
    default: m.MonitorFormModal,
  })),
)

function TabSuspenseFallback() {
  return (
    <div className="space-y-3">
      <div className="h-36 animate-pulse rounded-2xl bg-[var(--block)]" />
      <div className="h-36 animate-pulse rounded-2xl bg-[var(--block)]" />
    </div>
  )
}

type ActiveTab = 'monitors' | 'incidents' | 'status_alerts'

const EMPTY_KPI: MonitorKpi = {
  total: 0,
  up: 0,
  down: 0,
  paused: 0,
  avgUptime30d: 100,
  expiringSslCount: 0,
  unresolvedIncidents: 0,
}

export function UptimeAppPage() {
  const { t } = useLocale()

  const [tab, setTab] = useState<ActiveTab>('monitors')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [monitors, setMonitors] = useState<Array<Monitor>>([])
  const [groups, setGroups] = useState<Array<string>>([])
  const [kpi, setKpi] = useState<MonitorKpi>(EMPTY_KPI)
  const [unresolvedCount, setUnresolvedCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [visitedIncidents, setVisitedIncidents] = useState(false)
  const [visitedStatusAlerts, setVisitedStatusAlerts] = useState(false)
  const [mountedMonitorModal, setMountedMonitorModal] = useState(false)
  const [mountedMonitorDetail, setMountedMonitorDetail] = useState(false)
  const [probingId, setProbingId] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  // Filters
  const [statusFilter, setStatusFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [groupFilter, setGroupFilter] = useState('all')
  const [keyword, setKeyword] = useState('')

  // Drawers & Modals
  const [selectedMonitorId, setSelectedMonitorId] = useState<string | null>(
    null,
  )
  const [monitorModalOpen, setMonitorModalOpen] = useState(false)
  const [editingMonitor, setEditingMonitor] = useState<Monitor | null>(null)

  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(
    null,
  )
  const [incidentCreateOpen, setIncidentCreateOpen] = useState(false)

  // 消费机器人卡片 .open-micro-app 一次性深链参数后立即用 history.replaceState 清理，保留 theme/lang
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const deepMonitorId = url.searchParams.get('monitorId')
    const deepIncidentId = url.searchParams.get('incidentId')
    const deepTab = url.searchParams.get('tab')
    let changed = false

    if (deepMonitorId) {
      setTab('monitors')
      setSelectedMonitorId(deepMonitorId)
      url.searchParams.delete('monitorId')
      changed = true
    }
    if (deepIncidentId) {
      setTab('incidents')
      setSelectedIncidentId(deepIncidentId)
      url.searchParams.delete('incidentId')
      changed = true
    }
    if (
      deepTab === 'monitors' ||
      deepTab === 'incidents' ||
      deepTab === 'status_alerts'
    ) {
      setTab(deepTab)
      url.searchParams.delete('tab')
      changed = true
    }
    if (changed) {
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
  }, [])

  const lastQueryKeyRef = useRef<string | null>(null)
  const queryKey = `${statusFilter}|${typeFilter}|${groupFilter}|${keyword}|${refreshKey}`

  // 启动即拿到 AppToken 后并行发起 /api/me 与 /api/monitors，消除初始化串行瀑布
  useEffect(() => {
    let cancelled = false
    async function bootstrap() {
      setLoading(true)
      try {
        const token = await getAppTokenSafe()
        if (cancelled) return
        const [meResult, monitorsResult] = await Promise.allSettled([
          fetchMe(token),
          fetchMonitors(
            {
              status: 'all',
              type: 'all',
              group: 'all',
              keyword: '',
            },
            token,
          ),
        ])
        if (cancelled) return
        if (meResult.status === 'fulfilled') {
          setMe(meResult.value)
          setUnresolvedCount(meResult.value.unresolvedIncidents)
        }
        if (monitorsResult.status === 'fulfilled') {
          const res = monitorsResult.value
          setMonitors(res.items ?? [])
          setGroups(res.groups ?? [])
          setKpi(res.kpi ?? EMPTY_KPI)
          setUnresolvedCount(res.kpi?.unresolvedIncidents ?? 0)
        } else {
          await showToast('error', (monitorsResult.reason as Error).message)
        }
      } finally {
        if (!cancelled) {
          if (lastQueryKeyRef.current === null) {
            lastQueryKeyRef.current = 'all|all|all||0'
          }
          setLoading(false)
          setHasLoaded(true)
        }
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (tab === 'incidents') setVisitedIncidents(true)
    if (tab === 'status_alerts') setVisitedStatusAlerts(true)
  }, [tab])

  useEffect(() => {
    if (monitorModalOpen) setMountedMonitorModal(true)
  }, [monitorModalOpen])

  useEffect(() => {
    if (selectedMonitorId) setMountedMonitorDetail(true)
  }, [selectedMonitorId])

  const loadMonitors = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchMonitors({
        status: statusFilter,
        type: typeFilter,
        group: groupFilter,
        keyword,
      })
      setMonitors(res.items ?? [])
      setGroups(res.groups ?? [])
      setKpi(res.kpi ?? EMPTY_KPI)
      setUnresolvedCount(res.kpi?.unresolvedIncidents ?? 0)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
      setHasLoaded(true)
    }
  }, [statusFilter, typeFilter, groupFilter, keyword])

  useEffect(() => {
    if (lastQueryKeyRef.current === null && queryKey === 'all|all|all||0') {
      return
    }
    if (lastQueryKeyRef.current === queryKey) {
      return
    }
    lastQueryKeyRef.current = queryKey
    void loadMonitors()
  }, [queryKey, loadMonitors])

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  const isAdmin = me?.user.isAdmin ?? true

  async function handleQuickProbe(e: React.MouseEvent, m: Monitor) {
    e.stopPropagation()
    setProbingId(m.id)
    try {
      const res = await probeMonitorNowApi(m.id)
      triggerRefresh()
      if (res.monitor.status === 'down') {
        await showToast(
          'error',
          `${m.name} 探测异常：${res.monitor.lastError || '失败'}`,
        )
      } else {
        await showToast(
          'success',
          `${m.name} 探测正常 (${res.monitor.lastLatencyMs ?? 0}ms)`,
        )
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setProbingId(null)
    }
  }

  async function handleQuickTogglePause(e: React.MouseEvent, m: Monitor) {
    e.stopPropagation()
    if (!m.paused) {
      const ok = await confirmAction({
        title: '暂停巡检',
        content: `确定暂停监控项「${m.name}」的巡检与告警吗？`,
        okType: 'warning',
      })
      if (!ok) return
    }
    try {
      await updateMonitorApi(m.id, { paused: !m.paused })
      triggerRefresh()
      await showToast('success', m.paused ? '已恢复巡检' : '已暂停巡检')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) +
    (typeFilter !== 'all' ? 1 : 0) +
    (groupFilter !== 'all' ? 1 : 0)

  function resetFilters() {
    setStatusFilter('all')
    setTypeFilter('all')
    setGroupFilter('all')
    setKeyword('')
  }

  const tabs: Array<{ id: ActiveTab; label: string; badge?: number }> = [
    { id: 'monitors', label: t('tabMonitors') },
    { id: 'incidents', label: t('tabIncidents'), badge: unresolvedCount },
    { id: 'status_alerts', label: t('tabStatusAlerts') },
  ]

  function handlePrimaryCta() {
    if (tab === 'incidents') {
      setIncidentCreateOpen(true)
    } else {
      setEditingMonitor(null)
      setMonitorModalOpen(true)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-transparent">
      {/* 通透无边框顶栏：左侧 28×28 主题绿图标 + 标题 + 桌面端分段胶囊轨 + 右侧主 CTA */}
      <header className="up-app-header flex shrink-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#42B883' }}>
              <Activity className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面端统一分段胶囊轨 */}
          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5 md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              const badge = item.badge ?? 0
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
                  {badge > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                      <span>{badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={handlePrimaryCta}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition up-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {tab === 'incidents' ? t('newIncident') : t('newMonitor')}
            </span>
            <span className="sm:hidden">
              {tab === 'incidents'
                ? t('newIncidentShort')
                : t('newMonitorShort')}
            </span>
          </button>
        )}
      </header>

      {/* 窄屏一级 Tab 紧凑横排分段胶囊轨（通透无底色无底边） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            const badge = item.badge ?? 0
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="truncate">{item.label}</span>
                {badge > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                    <span>{badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主滚动容器 */}
      <main className="up-safe-bottom flex-1 overflow-y-auto px-4 pt-0 md:px-6 md:pt-4">
        <div className={tab === 'monitors' ? 'space-y-4' : 'hidden'}>
          {/* 4 张 KPI 卡片 */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition ${
                statusFilter === 'all'
                  ? 'ring-1 ring-inset ring-[var(--separator)] up-card-hover'
                  : 'up-card-hover'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span className="truncate">{t('kpiTotal')}</span>
                <Server className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
              </div>
              <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--text)]">
                {kpi.total}
              </div>
              <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                {t('kpiPausedSub')} {kpi.paused}
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setStatusFilter(statusFilter === 'up' ? 'all' : 'up')
              }
              className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition ${
                statusFilter === 'up'
                  ? 'ring-2 ring-inset ring-[var(--brand)]'
                  : 'up-card-hover'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span className="truncate">{t('kpiUp')}</span>
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--brand)]" />
              </div>
              <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--primary-text)]">
                {kpi.up}
              </div>
              <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                {kpi.total > 0
                  ? `${Math.round((kpi.up / kpi.total) * 100)}% ${t('kpiOnlineSub')}`
                  : '-'}
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setStatusFilter(statusFilter === 'down' ? 'all' : 'down')
              }
              className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition ${
                statusFilter === 'down'
                  ? 'ring-2 ring-inset ring-[var(--danger)]'
                  : 'up-card-hover'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span className="truncate">{t('kpiDown')}</span>
                <AlertOctagon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    kpi.down > 0
                      ? 'text-[var(--danger)]'
                      : 'text-[var(--text-3)]'
                  }`}
                />
              </div>
              <div
                className={`mt-1.5 text-xl font-bold tabular-nums ${
                  kpi.down > 0
                    ? 'text-[var(--danger-text)]'
                    : 'text-[var(--text)]'
                }`}
              >
                {kpi.down}
              </div>
              <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                {t('kpiSslSub')} {kpi.expiringSslCount}
              </div>
            </button>

            <div className="rounded-2xl bg-[var(--block)] p-3.5 text-left">
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span className="truncate">{t('kpiAvgUptime')}</span>
                <Gauge className="h-3.5 w-3.5 shrink-0 text-[var(--brand)]" />
              </div>
              <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--text)]">
                {kpi.avgUptime30d.toFixed(2)}%
              </div>
              <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                {t('kpiUnresolvedSub')} {unresolvedCount}
              </div>
            </div>
          </div>

          {/* 搜索与筛选条：移动端搜索框占满整行 w-full，筛选胶囊折行等高 h-9 md:h-8 */}
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div className="relative w-full md:max-w-sm md:flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t('searchMonitorsPlaceholder')}
                className="up-input up-input-toolbar with-icon rounded-full"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-3)]"
                  aria-label="Clear"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <AppSelect
                variant="pill"
                value={groupFilter}
                onValueChange={setGroupFilter}
                className="w-auto min-w-[108px]"
                options={[
                  { value: 'all', label: t('groupAll') },
                  ...groups.map((g) => ({ value: g, label: g })),
                ]}
              />
              <AppSelect
                variant="pill"
                value={typeFilter}
                onValueChange={setTypeFilter}
                className="w-auto min-w-[108px]"
                options={[
                  { value: 'all', label: t('type_all') },
                  { value: 'http', label: t('type_http') },
                  { value: 'tcp', label: t('type_tcp') },
                  { value: 'dns', label: t('type_dns') },
                  { value: 'heartbeat', label: t('type_heartbeat') },
                ]}
              />
              <AppSelect
                variant="pill"
                value={statusFilter}
                onValueChange={setStatusFilter}
                className="w-auto min-w-[104px]"
                options={[
                  { value: 'all', label: t('status_all') },
                  { value: 'up', label: t('status_up') },
                  { value: 'degraded', label: t('status_degraded') },
                  { value: 'down', label: t('status_down') },
                  { value: 'paused', label: t('status_paused') },
                ]}
              />
              {(activeFilterCount > 0 || keyword) && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-9 md:h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-xs font-medium text-[var(--primary-text)] up-hover-fill"
                >
                  {t('resetFilter')}
                </button>
              )}
            </div>
          </div>

          {/* 监控列表（宽屏紧凑行 / 窄屏色块卡片，零横向溢出） */}
          {!hasLoaded && loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((k) => (
                <div
                  key={k}
                  className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
                />
              ))}
            </div>
          ) : monitors.length === 0 ? (
            <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
              <Activity className="mx-auto h-8 w-8 text-[var(--text-3)]" />
              <div className="mt-2.5 text-sm font-semibold text-[var(--text)]">
                {t('noMonitorsTitle')}
              </div>
              <p className="mt-1 text-xs text-[var(--text-3)]">
                {t('noMonitorsDesc')}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {monitors.map((m) => (
                <div
                  key={m.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedMonitorId(m.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedMonitorId(m.id)
                    }
                  }}
                  className="cursor-pointer rounded-2xl bg-[var(--block)] p-3.5 transition up-card-hover md:px-4 md:py-3.5"
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    {/* 左侧：状态灯 + 名称 + 类型/分组/SSL */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusDot status={m.status} />
                        <span className="truncate text-sm font-semibold text-[var(--text)]">
                          {m.name}
                        </span>
                        <MonitorTypePill type={m.type} />
                        <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]">
                          {m.groupName}
                        </span>
                        <SslBadge days={m.sslDaysRemaining} />
                      </div>
                      <div className="truncate font-mono text-[11px] text-[var(--text-3)]">
                        {m.target}
                      </div>
                    </div>

                    {/* 中间：近 30 次心跳柱状条 */}
                    <div className="w-full md:w-44 lg:w-52 shrink-0">
                      <HeartbeatStrip bars={m.recentHeartbeats} count={30} />
                    </div>

                    {/* 右侧：延迟 / 可用率 / 快捷探测 */}
                    <div className="flex items-center justify-between gap-3 md:justify-end">
                      <div className="flex items-center gap-3 text-xs tabular-nums">
                        <div>
                          <div className="text-[10px] text-[var(--text-3)]">
                            {t('avgLatency')}
                          </div>
                          <div className="font-semibold text-[var(--text)]">
                            {m.avgLatencyMs}ms
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--text-3)]">
                            24h / 30d
                          </div>
                          <div className="font-semibold text-[var(--primary-text)]">
                            {m.uptime24h.toFixed(1)}% /{' '}
                            {m.uptime30d.toFixed(1)}%
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={probingId === m.id}
                          onClick={(e) => void handleQuickProbe(e, m)}
                          title={t('probeNow')}
                          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] up-hover-fill disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 shrink-0 ${
                              probingId === m.id ? 'animate-spin' : ''
                            }`}
                          />
                          <span className="hidden lg:inline">
                            {t('probeNow')}
                          </span>
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={(e) => void handleQuickTogglePause(e, m)}
                            title={m.paused ? t('resume') : t('pause')}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill-button)] text-[var(--text-2)] up-hover-fill"
                          >
                            {m.paused ? (
                              <Play className="h-3.5 w-3.5" />
                            ) : (
                              <Pause className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {(visitedIncidents || tab === 'incidents') && (
          <div className={tab === 'incidents' ? '' : 'hidden'}>
            <Suspense fallback={<TabSuspenseFallback />}>
              <IncidentsView
                active={tab === 'incidents'}
                monitors={monitors}
                isAdmin={isAdmin}
                selectedIncidentId={selectedIncidentId}
                createOpen={incidentCreateOpen}
                onSelectIncident={setSelectedIncidentId}
                onCloseCreate={() => setIncidentCreateOpen(false)}
                onOpenCreate={() => setIncidentCreateOpen(true)}
                onUnresolvedChange={setUnresolvedCount}
              />
            </Suspense>
          </div>
        )}

        {(visitedStatusAlerts || tab === 'status_alerts') && (
          <div className={tab === 'status_alerts' ? '' : 'hidden'}>
            <Suspense fallback={<TabSuspenseFallback />}>
              <StatusAlertsView
                active={tab === 'status_alerts'}
                isAdmin={isAdmin}
                availableGroups={groups}
              />
            </Suspense>
          </div>
        )}
      </main>

      {/* 新建 / 编辑监控弹窗 */}
      {(mountedMonitorModal || monitorModalOpen) && (
        <Suspense fallback={null}>
          <MonitorFormModal
            open={monitorModalOpen}
            editing={editingMonitor}
            existingGroups={groups}
            onClose={() => {
              setMonitorModalOpen(false)
            }}
            onSaved={triggerRefresh}
          />
        </Suspense>
      )}

      {/* 监控详情抽屉 */}
      {(mountedMonitorDetail || selectedMonitorId) && (
        <Suspense fallback={null}>
          <MonitorDetailDrawer
            monitorId={selectedMonitorId}
            isAdmin={isAdmin}
            onClose={() => setSelectedMonitorId(null)}
            onEdit={(m) => {
              setEditingMonitor(m)
              setMonitorModalOpen(true)
            }}
            onChanged={triggerRefresh}
            onSelectIncident={(incId) => {
              setSelectedMonitorId(null)
              setTab('incidents')
              setSelectedIncidentId(incId)
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
