import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  CloudLightning,
  Download,
  FileSpreadsheet,
  FolderPlus,
  HardHat,
  ListTodo,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  CountBadge,
  LogStatusBadge,
  ObstacleStatusBadge,
  SeverityBadge,
  WeatherBadge,
} from '@/components/SiteLogBadges'
import type { DetailTab } from '@/components/DailyLogDetailDrawer'
import {
  addProjectAreaApi,
  downloadExportCsvApi,
  fetchDailyLogsApi,
  fetchDashboardApi,
  fetchMeApi,
  fetchObstaclesApi,
  fetchProjectsApi,
  fetchWeeklyReportApi,
  getOrCreateDeviceId,
  loadOfflineQueue,
  saveOfflineQueue,
  syncOfflineQueueApi,
  updateObstacleApi,
} from '@/lib/api'
import { confirmAction, openHostAddTask, showToast, useDooTask } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  DailyLog,
  DashboardKpi,
  LogStatusCounts,
  MeResponse,
  Obstacle,
  OfflineQueuedEvent,
  Project,
  WeeklyReport,
} from '@/lib/types'

const DailyLogFormDrawer = lazy(
  () => import('@/components/DailyLogFormDrawer'),
)
const DailyLogDetailDrawer = lazy(
  () => import('@/components/DailyLogDetailDrawer'),
)
const ProjectFormDrawer = lazy(
  () => import('@/components/ProjectFormDrawer'),
)
const CsvImportDrawer = lazy(() => import('@/components/CsvImportDrawer'))

type MainTab = 'logs' | 'obstacles' | 'weekly' | 'projects'

export function SiteLogWorkbench() {
  const { status: hostStatus } = useDooTask()
  const { locale, t } = useLocale()

  const searchParams = useMemo(
    () =>
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : new URLSearchParams(),
    [],
  )
  const isEmbed = searchParams.get('embed') === '1'
  const hideHeader = searchParams.get('hideHeader') === '1'

  const [tab, setTab] = useState<MainTab>('logs')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [projects, setProjects] = useState<Array<Project>>([])
  const [kpi, setKpi] = useState<DashboardKpi | null>(null)
  const [logs, setLogs] = useState<Array<DailyLog>>([])
  const [logCounts, setLogCounts] = useState<LogStatusCounts | null>(null)
  const [obstacles, setObstacles] = useState<Array<Obstacle>>([])
  const [weekly, setWeekly] = useState<WeeklyReport | null>(null)
  const [hasLoaded, setHasLoaded] = useState(false)

  // Explicit filter state (NO global search: protocol)
  const [projectId, setProjectId] = useState('all')
  const [areaId, setAreaId] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [severityFilter, setSeverityFilter] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [weekStart, setWeekStart] = useState('2026-04-24')
  const [weekEnd, setWeekEnd] = useState('2026-04-30')

  // Drawers (each lazy drawer has its own independent <Suspense>)
  const [formOpen, setFormOpen] = useState(false)
  const [detailLogId, setDetailLogId] = useState<string | null>(null)
  const [detailInitialLog, setDetailInitialLog] = useState<DailyLog | null>(null)
  const [detailInitialTab, setDetailInitialTab] = useState<DetailTab>('overview')
  const [projectFormOpen, setProjectFormOpen] = useState(false)
  const [csvImportOpen, setCsvImportOpen] = useState(false)
  const [highlightedObstacleId, setHighlightedObstacleId] = useState<string | null>(null)
  const [highlightedProjectId, setHighlightedProjectId] = useState<string | null>(null)
  const deepLinkConsumedRef = useRef(false)

  // Offline queue & quick add area
  const [offlineQueue, setOfflineQueue] = useState<Array<OfflineQueuedEvent>>(
    () => loadOfflineQueue(),
  )
  const [syncingOffline, setSyncingOffline] = useState(false)
  const [newAreaByProject, setNewAreaByProject] = useState<Record<string, string>>({})

  const rootRef = useRef<HTMLDivElement | null>(null)

  // Embed iframe auto-height postMessage contract
  useEffect(() => {
    if (!isEmbed || typeof window === 'undefined' || window.parent === window) {
      return
    }
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastHeight = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const report = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage({ type: 'dootask:site-log:resize', height: h }, '*')
      }
    }
    report()
    const obs = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(report, 50)
    })
    obs.observe(el)
    return () => {
      obs.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [isEmbed])

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === projectId) ?? null,
    [projects, projectId],
  )
  const areaOptions = useMemo(() => {
    const base = [{ value: 'all', label: t('filterAllAreas') }]
    if (!selectedProject) return base
    return [
      ...base,
      ...selectedProject.areas.map((a) => ({ value: a.id, label: a.name })),
    ]
  }, [selectedProject, t])

  const refreshData = useCallback(async () => {
    try {
      const pid = projectId === 'all' ? '' : projectId
      const aid = areaId === 'all' ? '' : areaId
      const [meRes, projRes, dashRes, logsRes, obsRes, weekRes] =
        await Promise.all([
          fetchMeApi().catch(() => null),
          fetchProjectsApi(),
          fetchDashboardApi({ projectId: pid, dateFrom, dateTo }),
          fetchDailyLogsApi({
            projectId: pid,
            areaId: aid,
            dateFrom,
            dateTo,
            status: statusFilter,
          }),
          fetchObstaclesApi({
            projectId: pid,
            status: tab === 'obstacles' ? statusFilter : 'all',
            severity: severityFilter,
          }),
          fetchWeeklyReportApi({ projectId: pid, weekStart, weekEnd }),
        ])
      if (meRes) setMe(meRes)
      setProjects(projRes.projects)
      setKpi(dashRes.kpi)
      setLogs(logsRes.logs)
      setLogCounts(logsRes.counts)
      setObstacles(obsRes.obstacles)
      setWeekly(weekRes)
      setHasLoaded(true)
    } catch (err) {
      if (!hasLoaded) setHasLoaded(true)
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }, [
    projectId,
    areaId,
    dateFrom,
    dateTo,
    statusFilter,
    severityFilter,
    weekStart,
    weekEnd,
    tab,
    hasLoaded,
  ])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void refreshData()
  }, [hostStatus, refreshData])

  // Consume deep-link query parameters from federated search (open.query)
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumedRef.current || typeof window === 'undefined') {
      return
    }
    const sp = new URLSearchParams(window.location.search)
    const rawTab = sp.get('tab')?.trim() || ''
    const rawLogId = (sp.get('log_id') ?? sp.get('logId') ?? '').trim()
    const rawDetailTab = (sp.get('detail_tab') ?? sp.get('detailTab') ?? '').trim()
    const rawObstacleId = (sp.get('obstacle_id') ?? sp.get('obstacleId') ?? '').trim()
    const rawProjectId = (sp.get('project_id') ?? sp.get('projectId') ?? '').trim()

    if (!rawTab && !rawLogId && !rawObstacleId && !rawProjectId) {
      deepLinkConsumedRef.current = true
      return
    }
    deepLinkConsumedRef.current = true

    for (const key of [
      'tab',
      'log_id',
      'logId',
      'detail_tab',
      'detailTab',
      'obstacle_id',
      'obstacleId',
      'project_id',
      'projectId',
    ]) {
      sp.delete(key)
    }
    const nextSearch = sp.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    const validTabs: Array<MainTab> = ['logs', 'obstacles', 'weekly', 'projects']
    const validDetailTabs: Array<DetailTab> = [
      'overview',
      'operations',
      'supervision',
      'photos',
      'audit',
    ]
    const resolvedDetailTab: DetailTab = validDetailTabs.includes(
      rawDetailTab as DetailTab,
    )
      ? (rawDetailTab as DetailTab)
      : 'overview'

    if (rawTab === 'obstacles' || (rawObstacleId && !rawTab)) {
      setTab('obstacles')
      setStatusFilter('all')
      setSeverityFilter('all')
      if (rawObstacleId) {
        setHighlightedObstacleId(rawObstacleId)
      }
      return
    }

    if (rawTab === 'projects') {
      setTab('projects')
      if (rawProjectId) {
        setHighlightedProjectId(rawProjectId)
      }
      return
    }

    if (rawTab === 'weekly') {
      setTab('weekly')
      if (rawProjectId && projects.some((p) => p.id === rawProjectId)) {
        setProjectId(rawProjectId)
      }
      return
    }

    if (validTabs.includes(rawTab as MainTab)) {
      setTab(rawTab as MainTab)
    }

    if (rawLogId) {
      setTab('logs')
      setDetailInitialTab(resolvedDetailTab)
      setDetailInitialLog(logs.find((l) => l.id === rawLogId) ?? null)
      setDetailLogId(rawLogId)
    } else if (rawProjectId && projects.some((p) => p.id === rawProjectId)) {
      setProjectId(rawProjectId)
    }
  }, [hasLoaded, logs, projects])

  useEffect(() => {
    if (!highlightedObstacleId || tab !== 'obstacles') return
    const timer = window.setTimeout(() => {
      const el = rootRef.current?.querySelector(
        `[data-obstacle-id="${CSS.escape(highlightedObstacleId)}"]`,
      )
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 60)
    const clearTimer = window.setTimeout(() => {
      setHighlightedObstacleId(null)
    }, 4500)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(clearTimer)
    }
  }, [highlightedObstacleId, tab, obstacles])

  useEffect(() => {
    if (!highlightedProjectId || tab !== 'projects') return
    const timer = window.setTimeout(() => {
      const el = rootRef.current?.querySelector(
        `[data-project-id="${CSS.escape(highlightedProjectId)}"]`,
      )
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 60)
    const clearTimer = window.setTimeout(() => {
      setHighlightedProjectId(null)
    }, 4500)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(clearTimer)
    }
  }, [highlightedProjectId, tab, projects])

  const hasActiveFilters =
    projectId !== 'all' ||
    areaId !== 'all' ||
    statusFilter !== 'all' ||
    severityFilter !== 'all' ||
    dateFrom !== '' ||
    dateTo !== ''

  function resetFilters() {
    setProjectId('all')
    setAreaId('all')
    setStatusFilter('all')
    setSeverityFilter('all')
    setDateFrom('')
    setDateTo('')
  }

  async function handleSyncOffline() {
    if (offlineQueue.length === 0) return
    setSyncingOffline(true)
    try {
      const res = await syncOfflineQueueApi(getOrCreateDeviceId(), offlineQueue)
      saveOfflineQueue([])
      setOfflineQueue([])
      void showToast(
        'success',
        locale === 'zh'
          ? `离线同步完成：成功 ${res.applied}，去重 ${res.deduplicated}，拦截 ${res.rejected}`
          : `Synced: ${res.applied} applied, ${res.deduplicated} deduped, ${res.rejected} rejected`,
      )
      await refreshData()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSyncingOffline(false)
    }
  }

  async function handleExport(desensitize: boolean) {
    try {
      await downloadExportCsvApi({
        projectId: projectId === 'all' ? '' : projectId,
        dateFrom,
        dateTo,
        status: statusFilter,
        desensitize,
      })
      void showToast(
        'success',
        desensitize
          ? locale === 'zh'
            ? '脱敏 CSV 已导出'
            : 'Desensitized CSV exported'
          : locale === 'zh'
            ? 'CSV 已导出'
            : 'CSV exported',
      )
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleResolveObstacle(ob: Obstacle) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '关闭阻碍事项' : 'Resolve Obstacle',
      content:
        locale === 'zh'
          ? `确认将 ${ob.obstacleNo}「${ob.title}」标记为已解决？`
          : `Mark ${ob.obstacleNo} as resolved?`,
      okType: 'primary',
    })
    if (!ok) return
    try {
      await updateObstacleApi(ob.id, {
        status: 'resolved',
        resolutionNotes:
          locale === 'zh' ? '现场已处置闭环' : 'Resolved on site',
      })
      void showToast('success', locale === 'zh' ? '阻碍已关闭' : 'Obstacle resolved')
      await refreshData()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleObstacleToTask(ob: Obstacle) {
    const res = await openHostAddTask({
      name: `[工地阻碍 ${ob.obstacleNo}] ${ob.title}`,
      content: `项目：${ob.projectName}\n区域：${ob.areaName}\n日期：${ob.logDate}\n严重度：${ob.severity}\n升级规则：${ob.escalationRule}\n说明：${ob.description}`,
      owner: ob.ownerId > 0 ? [ob.ownerId] : undefined,
    })
    if (res === 'opened') {
      void showToast('success', locale === 'zh' ? '已打开工作台新建任务' : 'Task modal opened')
    } else {
      void showToast('info', locale === 'zh' ? '当前为独立模式，请在工作台内创建任务' : 'Available inside host workspace')
    }
  }

  async function handleAddArea(pid: string) {
    const name = (newAreaByProject[pid] || '').trim()
    if (!name) return
    try {
      await addProjectAreaApi(pid, { name })
      setNewAreaByProject((prev) => ({ ...prev, [pid]: '' }))
      void showToast('success', locale === 'zh' ? '区域已添加' : 'Area added')
      await refreshData()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  const navItems: Array<{ key: MainTab; label: string; count?: number }> = [
    { key: 'logs', label: t('tabLogs'), count: logCounts?.all ?? kpi?.totalLogs },
    {
      key: 'obstacles',
      label: t('tabObstacles'),
      count: kpi?.openObstacles,
    },
    { key: 'weekly', label: t('tabWeekly') },
    { key: 'projects', label: t('tabProjects'), count: projects.length },
  ]

  return (
    <div
      ref={rootRef}
      className={`flex min-h-full w-full flex-col ${isEmbed ? 'bg-transparent' : ''}`}
    >
      {/* Top Immersive Header */}
      {!hideHeader && (
        <header className="sl-app-header sl-no-print">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {/* Solid flat app icon (28x28, no gradient, no border) */}
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#D97706] text-white">
              <HardHat className="size-4" />
            </div>
            <h1 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {t('appTitle')}
            </h1>

            {/* Desktop concentric segmented tabs */}
            <nav className="ml-2 hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 md:flex">
              {navItems.map((item) => {
                const active = tab === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setTab(item.key)
                      setStatusFilter('all')
                    }}
                    className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                    style={
                      active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                    }
                  >
                    <span className="leading-none">{item.label}</span>
                    {item.count !== undefined && item.count > 0 && (
                      <CountBadge
                        count={item.count}
                        tone={
                          item.key === 'obstacles' && item.count > 0
                            ? 'danger'
                            : active
                              ? 'primary'
                              : 'neutral'
                        }
                      />
                    )}
                  </button>
                )
              })}
            </nav>
          </div>

          {/* Right compact primary action aligned to capsule height */}
          <div className="flex shrink-0 items-center gap-2">
            {offlineQueue.length > 0 && (
              <button
                type="button"
                disabled={syncingOffline}
                onClick={() => void handleSyncOffline()}
                className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--warning-soft)] px-2.5 text-xs font-medium text-[var(--warning-text)] whitespace-nowrap"
              >
                <WifiOff className="size-3.5" />
                <span>
                  {t('syncOffline')} ({offlineQueue.length})
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                tab === 'projects'
                  ? setProjectFormOpen(true)
                  : setFormOpen(true)
              }
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap sl-hover-primary select-none"
            >
              <Plus className="size-3.5" />
              <span className="hidden sm:inline">
                {tab === 'projects' ? t('newProject') : t('newLog')}
              </span>
              <span className="sm:hidden">{t('newLogShort')}</span>
            </button>
          </div>
        </header>
      )}

      {/* Mobile Primary Tab Bar (<768px) */}
      {!hideHeader && (
        <div className="sl-no-print shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="sl-no-scrollbar flex items-center gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
            {navItems.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setTab(item.key)
                    setStatusFilter('all')
                  }}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <span className="leading-none">{item.label}</span>
                  {item.count !== undefined && item.count > 0 && (
                    <CountBadge
                      count={item.count}
                      tone={item.key === 'obstacles' ? 'danger' : 'neutral'}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Main Fluid Content */}
      <main
        className={`flex min-h-0 flex-1 flex-col gap-4 ${
          isEmbed
            ? 'p-2'
            : 'px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]'
        }`}
      >
        {/* KPI Row (4 equal-height borderless white cards) */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
          <div className="sl-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
            <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
              <span>{t('kpiLogs')}</span>
              <ShieldCheck className="size-4 text-[var(--primary-text)]" />
            </div>
            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold text-[var(--text)]">
                {kpi?.totalLogs ?? 0}
              </span>
              <span className="text-xs text-[var(--primary-text)]">
                {locale === 'zh'
                  ? `已锁 ${kpi?.lockedLogs ?? 0}`
                  : `${kpi?.lockedLogs ?? 0} locked`}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
              {locale === 'zh'
                ? `待审 ${kpi?.submittedLogs ?? 0} · 草稿 ${kpi?.draftLogs ?? 0} · 退回 ${kpi?.returnedLogs ?? 0}`
                : `Sub ${kpi?.submittedLogs ?? 0} · Draft ${kpi?.draftLogs ?? 0} · Ret ${kpi?.returnedLogs ?? 0}`}
            </div>
          </div>

          <div className="sl-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
            <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
              <span>{t('kpiWorkforce')}</span>
              <HardHat className="size-4 text-[var(--info-text)]" />
            </div>
            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold text-[var(--text)]">
                {kpi?.totalHeadcount ?? 0}
              </span>
              <span className="text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '人次' : 'workers'}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
              {locale === 'zh'
                ? `机械累计 ${kpi?.totalEquipmentHours ?? 0} 台班小时`
                : `Equip ${kpi?.totalEquipmentHours ?? 0} hrs`}
            </div>
          </div>

          <div className="sl-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
            <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
              <span>{t('kpiObstacles')}</span>
              <AlertTriangle className="size-4 text-[var(--danger-text)]" />
            </div>
            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold text-[var(--text)]">
                {kpi?.openObstacles ?? 0}
              </span>
              {(kpi?.highSeverityObstacles ?? 0) > 0 && (
                <span className="text-xs font-medium text-[var(--danger-text)]">
                  {locale === 'zh'
                    ? `高危 ${kpi?.highSeverityObstacles}`
                    : `${kpi?.highSeverityObstacles} high`}
                </span>
              )}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-3)]">
              {locale === 'zh' ? '支持一键转工作台督办' : '1-click task escalation'}
            </div>
          </div>

          <div className="sl-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
            <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
              <span>{t('kpiEvidence')}</span>
              <Camera className="size-4 text-[var(--warning-text)]" />
            </div>
            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold text-[var(--text)]">
                {kpi?.totalPhotos ?? 0}
              </span>
              <span className="text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '张照片' : 'photos'}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
              {locale === 'zh'
                ? `停工 ${kpi?.totalStoppageMinutes ?? 0} 分 · 照片缺口 ${kpi?.photoGapDays ?? 0} 天`
                : `Stop ${kpi?.totalStoppageMinutes ?? 0}m · Gaps ${kpi?.photoGapDays ?? 0}d`}
            </div>
          </div>
        </div>

        {/* VIEW 1: DAILY LOGS */}
        {tab === 'logs' && (
          <>
            {/* Explicit Filter Bar (Project, Area, Status, Date Range — NO search: protocol) */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <AppSelect
                  variant="pill"
                  value={projectId}
                  onValueChange={(v) => {
                    setProjectId(v)
                    setAreaId('all')
                  }}
                  options={[
                    { value: 'all', label: t('filterAllProjects') },
                    ...projects.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                />
                {selectedProject && (
                  <AppSelect
                    variant="pill"
                    value={areaId}
                    onValueChange={setAreaId}
                    options={areaOptions}
                  />
                )}
                <AppSelect
                  variant="pill"
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={[
                    { value: 'all', label: t('filterAllStatuses') },
                    { value: 'draft', label: t('statusDraft') },
                    { value: 'submitted', label: t('statusSubmitted') },
                    { value: 'reviewed', label: t('statusReviewed') },
                    { value: 'locked', label: t('statusLocked') },
                    { value: 'returned', label: t('statusReturned') },
                  ]}
                />
                <div className="hidden items-center gap-1.5 sm:flex">
                  <div className="w-[132px]">
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      aria-label="Date from"
                      className="sl-input"
                    />
                  </div>
                  <span className="text-xs text-[var(--text-3)]">–</span>
                  <div className="w-[132px]">
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      aria-label="Date to"
                      className="sl-input"
                    />
                  </div>
                </div>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] sl-hover-fill"
                  >
                    <RotateCcw className="size-3" />
                    <span>{t('resetFilters')}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCsvImportOpen(true)}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] sl-hover-block hover:text-[var(--text)]"
                >
                  <FileSpreadsheet className="size-3.5" />
                  <span>{t('csvImport')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport(false)}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] sl-hover-block hover:text-[var(--text)]"
                >
                  <Download className="size-3.5" />
                  <span>{t('exportCsv')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport(true)}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] sl-hover-block hover:text-[var(--text)]"
                >
                  <ShieldCheck className="size-3.5" />
                  <span>{t('exportDesensitized')}</span>
                </button>
              </div>
            </div>

            {/* Desktop Table (>=768px) */}
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              {logs.length === 0 ? (
                <div className="py-16 text-center text-sm text-[var(--text-3)]">
                  {t('emptyLogs')}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                        <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">
                          {locale === 'zh' ? '日期 / 日报号' : 'Date / Log No'}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {locale === 'zh' ? '项目与标段' : 'Project'}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {locale === 'zh' ? '天气 / 停工' : 'Weather'}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {locale === 'zh' ? '人机与完成量摘要' : 'Crew / Progress'}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {locale === 'zh' ? '照片 / 阻碍' : 'Evidence'}
                        </th>
                        <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">
                          {locale === 'zh' ? '状态' : 'Status'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {logs.map((l) => (
                        <tr
                          key={l.id}
                          onClick={() => {
                            setDetailInitialTab('overview')
                            setDetailInitialLog(l)
                            setDetailLogId(l.id)
                          }}
                          className="cursor-pointer transition-colors sl-hover-block"
                        >
                          <td className="py-3.5 pr-3 pl-4 whitespace-nowrap">
                            <div className="font-semibold text-[var(--text)] tabular-nums">
                              {l.logDate}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                              {l.logNo} · v{l.version}
                            </div>
                          </td>
                          <td className="px-3 py-3.5">
                            <div className="font-medium text-[var(--text)]">
                              {l.projectName}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                              {l.sectionName} · {l.authorName}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 whitespace-nowrap">
                            <WeatherBadge
                              condition={l.weatherCondition}
                              tempMin={l.tempMinC}
                              tempMax={l.tempMaxC}
                            />
                            {l.stoppageMinutes > 0 && (
                              <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[var(--danger-text)] tabular-nums">
                                <CloudLightning className="size-3 shrink-0" />
                                <span>
                                  {locale === 'zh'
                                    ? `停工 ${l.stoppageMinutes} 分`
                                    : `Stop ${l.stoppageMinutes}m`}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="max-w-[300px] px-3 py-3.5">
                            <div className="truncate font-medium text-[var(--text)]">
                              {l.progressSummary || l.summary || '—'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                              {l.totalHeadcount} {locale === 'zh' ? '人' : 'ppl'} ·{' '}
                              {l.totalEquipmentHours}h{' '}
                              {locale === 'zh' ? '机械' : 'equip'}
                              {l.amendmentCount > 0 && (
                                <span className="ml-2 font-medium text-[var(--warning-text)]">
                                  {locale === 'zh'
                                    ? `锁后补录 ${l.amendmentCount}`
                                    : `${l.amendmentCount} amend`}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 whitespace-nowrap tabular-nums">
                            <div className="flex items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 text-xs ${
                                  l.photoCount < 3
                                    ? 'text-[var(--warning-text)]'
                                    : 'text-[var(--text-2)]'
                                }`}
                              >
                                <Camera className="size-3.5" />
                                {l.photoCount}
                              </span>
                              {l.openObstacleCount > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
                                  <AlertTriangle className="size-3" />
                                  {l.openObstacleCount}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 pr-4 pl-3 text-right whitespace-nowrap">
                            <LogStatusBadge status={l.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Mobile Cards (<768px) — zero horizontal overflow */}
            <div className="space-y-2.5 md:hidden">
              {logs.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-sm text-[var(--text-3)]">
                  {t('emptyLogs')}
                </div>
              ) : (
                logs.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      setDetailInitialTab('overview')
                      setDetailInitialLog(l)
                      setDetailLogId(l.id)
                    }}
                    className="flex w-full flex-col gap-2 rounded-2xl bg-[var(--block)] p-3.5 text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[var(--text)]">
                          {l.projectName}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--text-3)] tabular-nums">
                          {l.logDate} · {l.logNo} · v{l.version}
                        </div>
                      </div>
                      <LogStatusBadge status={l.status} />
                    </div>
                    <p className="line-clamp-2 text-xs text-[var(--text-2)]">
                      {l.progressSummary || l.summary || '—'}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--text-3)] tabular-nums">
                      <WeatherBadge
                        condition={l.weatherCondition}
                        tempMin={l.tempMinC}
                        tempMax={l.tempMaxC}
                      />
                      {l.stoppageMinutes > 0 && (
                        <span className="font-medium text-[var(--danger-text)]">
                          {locale === 'zh'
                            ? `停工 ${l.stoppageMinutes} 分`
                            : `Stop ${l.stoppageMinutes}m`}
                        </span>
                      )}
                      <span>
                        {l.totalHeadcount} {locale === 'zh' ? '人' : 'ppl'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Camera className="size-3.5" />
                        {l.photoCount}
                      </span>
                      {l.openObstacleCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[var(--danger-text)]">
                          <AlertTriangle className="size-3.5" />
                          {l.openObstacleCount}
                        </span>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </>
        )}

        {/* VIEW 2: OBSTACLES */}
        {tab === 'obstacles' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <AppSelect
                variant="pill"
                value={projectId}
                onValueChange={setProjectId}
                options={[
                  { value: 'all', label: t('filterAllProjects') },
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
              <AppSelect
                variant="pill"
                value={statusFilter}
                onValueChange={setStatusFilter}
                options={[
                  { value: 'all', label: t('filterAllStatuses') },
                  { value: 'open', label: t('obOpen') },
                  { value: 'in_progress', label: t('obInProgress') },
                  { value: 'escalated', label: t('obEscalated') },
                  { value: 'resolved', label: t('obResolved') },
                ]}
              />
              <AppSelect
                variant="pill"
                value={severityFilter}
                onValueChange={setSeverityFilter}
                options={[
                  { value: 'all', label: t('filterAllSeverities') },
                  { value: 'critical', label: t('sevCritical') },
                  { value: 'high', label: t('sevHigh') },
                  { value: 'medium', label: t('sevMedium') },
                  { value: 'low', label: t('sevLow') },
                ]}
              />
            </div>

            {obstacles.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-sm text-[var(--text-3)]">
                {t('emptyObstacles')}
              </div>
            ) : (
              <div className="space-y-2.5">
                {obstacles.map((ob) => (
                  <div
                    key={ob.id}
                    data-obstacle-id={ob.id}
                    className={`sl-card-hover flex flex-col gap-2.5 rounded-2xl bg-[var(--block)] p-4 transition-shadow ${
                      highlightedObstacleId === ob.id
                        ? 'ring-2 ring-[var(--brand)]'
                        : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                            {ob.obstacleNo}
                          </span>
                          <span className="text-sm font-semibold text-[var(--text)]">
                            {ob.title}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                          <span>{ob.projectName}</span>
                          <span>{ob.areaName}</span>
                          <span className="tabular-nums">{ob.logDate}</span>
                          <span>
                            {locale === 'zh' ? '责任人：' : 'Owner: '}
                            {ob.ownerName}
                          </span>
                          <span className="tabular-nums">
                            {locale === 'zh' ? '截止：' : 'Due: '}
                            {ob.dueDate}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <SeverityBadge severity={ob.severity} />
                        <ObstacleStatusBadge status={ob.status} />
                      </div>
                    </div>
                    {ob.description && (
                      <p className="text-xs text-[var(--text-2)]">
                        {ob.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <span className="text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '升级规则：' : 'Escalation: '}
                        {ob.escalationRule}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleObstacleToTask(ob)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sl-hover-fill"
                        >
                          <ListTodo className="size-3.5" />
                          <span>{t('actionEscalateTask')}</span>
                        </button>
                        {ob.status !== 'resolved' && (
                          <button
                            type="button"
                            onClick={() => void handleResolveObstacle(ob)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sl-hover-primary"
                          >
                            <CheckCircle2 className="size-3.5" />
                            <span>{locale === 'zh' ? '标记已解决' : 'Resolve'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* VIEW 3: WEEKLY REPORTS */}
        {tab === 'weekly' && weekly && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <AppSelect
                variant="pill"
                value={projectId}
                onValueChange={setProjectId}
                options={[
                  { value: 'all', label: t('filterAllProjects') },
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
              <div className="w-[136px]">
                <input
                  type="date"
                  value={weekStart}
                  onChange={(e) => setWeekStart(e.target.value)}
                  className="sl-input"
                />
              </div>
              <span className="text-xs text-[var(--text-3)]">–</span>
              <div className="w-[136px]">
                <input
                  type="date"
                  value={weekEnd}
                  onChange={(e) => setWeekEnd(e.target.value)}
                  className="sl-input"
                />
              </div>
            </div>

            {/* Denominator & Summary Banner */}
            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[var(--block)] p-4 sm:grid-cols-4">
              <div>
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '日报覆盖率（显式分母）' : 'Log Coverage'}
                </div>
                <div className="mt-1 text-xl font-bold text-[var(--text)] tabular-nums">
                  {weekly.recordedLogDays} / {weekly.denominatorDays}
                  <span className="ml-1.5 text-xs font-medium text-[var(--primary-text)]">
                    ({weekly.logCoveragePct}%)
                  </span>
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '本周累计人工 / 机械' : 'Crew / Equip'}
                </div>
                <div className="mt-1 text-sm font-semibold text-[var(--text)] tabular-nums">
                  {weekly.totalCrewHours} h / {weekly.totalEquipmentHours} h
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '未闭阻碍 / 停工' : 'Open Obstacles / Stop'}
                </div>
                <div className="mt-1 text-sm font-semibold text-[var(--danger-text)] tabular-nums">
                  {weekly.openObstacleCount} {locale === 'zh' ? '项' : 'open'} ·{' '}
                  {weekly.totalStoppageMinutes} {locale === 'zh' ? '分' : 'min'}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '照片证据缺口（<3张/日）' : 'Photo Gaps'}
                </div>
                <div className="mt-1 text-sm font-semibold text-[var(--warning-text)] tabular-nums">
                  {weekly.photoGapCount} {locale === 'zh' ? '天待补' : 'days'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Progress Variance */}
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '本周进度偏差汇总' : 'Weekly Progress Variance'}
                </h3>
                {weekly.progressVariances.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '本周期暂无计量进度记录' : 'No progress data'}
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-[var(--separator)]">
                    {weekly.progressVariances.map((pv, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text)]">
                            {pv.areaName} · {pv.workItem}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {pv.logDate} · {pv.sourceRef}
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="font-medium text-[var(--text)]">
                            {pv.actualQty} / {pv.plannedQty} {pv.unit}
                          </div>
                          <div
                            className={`text-[11px] font-medium ${
                              pv.varianceQty < 0
                                ? 'text-[var(--danger-text)]'
                                : 'text-[var(--primary-text)]'
                            }`}
                          >
                            {pv.varianceQty >= 0 ? `+${pv.varianceQty}` : pv.varianceQty}{' '}
                            {pv.unit}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Photo Coverage Gaps & Open Obstacles */}
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '照片证据缺口清单' : 'Photo Coverage Gaps'}
                  </h3>
                  {weekly.photoGaps.length === 0 ? (
                    <p className="py-4 text-xs text-[var(--primary-text)]">
                      {locale === 'zh'
                        ? '本周期全部日报照片数均已达标（≥3张）'
                        : 'All logs meet photo minimum'}
                    </p>
                  ) : (
                    <div className="mt-2 space-y-1.5">
                      {weekly.photoGaps.map((g) => (
                        <button
                          key={g.logId}
                          type="button"
                          onClick={() => {
                            setDetailInitialTab('photos')
                            setDetailLogId(g.logId)
                          }}
                          className="flex w-full items-center justify-between rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-left text-xs text-[var(--warning-text)]"
                        >
                          <span>
                            {g.projectName} · {g.logDate} ({g.logNo})
                          </span>
                          <span className="font-semibold tabular-nums">
                            {g.photoCount}/{g.requiredMin}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '未闭阻碍督办清单' : 'Open Obstacles'}
                  </h3>
                  {weekly.openObstacles.length === 0 ? (
                    <p className="py-4 text-xs text-[var(--text-3)]">
                      {locale === 'zh' ? '无未闭阻碍' : 'No open obstacles'}
                    </p>
                  ) : (
                    <div className="mt-2 space-y-1.5">
                      {weekly.openObstacles.map((o) => (
                        <div
                          key={o.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-semibold text-[var(--danger-text)]">
                              {o.obstacleNo}
                            </span>{' '}
                            <span className="text-[var(--text)]">{o.title}</span>
                          </div>
                          <SeverityBadge severity={o.severity} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 4: PROJECTS & AREAS + OFFLINE SYNC */}
        {tab === 'projects' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[var(--text-3)]">
                {locale === 'zh'
                  ? '仅显示当前账号授权范围内的施工项目与楼栋区域'
                  : 'Showing authorized projects and building/floor zones'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCsvImportOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] sl-hover-block"
                >
                  <FileSpreadsheet className="size-3.5" />
                  <span>{t('csvImport')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setProjectFormOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sl-hover-primary"
                >
                  <FolderPlus className="size-3.5" />
                  <span>{t('newProject')}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {projects.map((p) => (
                <div
                  key={p.id}
                  data-project-id={p.id}
                  className={`sl-card-hover flex flex-col gap-3 rounded-2xl bg-[var(--block)] p-4 transition-shadow ${
                    highlightedProjectId === p.id
                      ? 'ring-2 ring-[var(--brand)]'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Building2 className="size-4 shrink-0 text-[var(--primary-text)]" />
                        <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                          {p.name}
                        </h3>
                        <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-3)]">
                          {p.code}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-[var(--text-3)]">
                        {p.sectionName} · {p.timezone} · {p.weatherSource}
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-xs text-[var(--text-2)] tabular-nums">
                      <div>
                        {p.logCount} {locale === 'zh' ? '份日报' : 'logs'}
                      </div>
                      {p.openObstacleCount > 0 && (
                        <div className="text-[var(--danger-text)]">
                          {p.openObstacleCount}{' '}
                          {locale === 'zh' ? '未闭阻碍' : 'open'}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
                    <span>
                      {locale === 'zh' ? '项目经理：' : 'Manager: '}
                      {p.managerName || '—'}
                    </span>
                    <span>
                      {locale === 'zh' ? '监理负责人：' : 'Supervisor: '}
                      {p.supervisorName || '—'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {p.areas.map((a) => (
                      <span
                        key={a.id}
                        className="rounded-lg bg-[var(--block-2)] px-2.5 py-1 text-xs text-[var(--text)]"
                      >
                        {a.name}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      value={newAreaByProject[p.id] || ''}
                      onChange={(e) =>
                        setNewAreaByProject((prev) => ({
                          ...prev,
                          [p.id]: e.target.value,
                        }))
                      }
                      placeholder={
                        locale === 'zh'
                          ? '新增楼栋/区域（如 A3 楼 13 层）'
                          : 'Add building/floor zone'
                      }
                      className="sl-input flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddArea(p.id)}
                      className="inline-flex h-10 md:h-8 shrink-0 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sl-hover-fill"
                    >
                      {locale === 'zh' ? '添加' : 'Add'}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {offlineQueue.length > 0 && (
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                    <WifiOff className="size-4 text-[var(--warning-text)]" />
                    <span>
                      {t('offlineQueue')} ({offlineQueue.length})
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={syncingOffline}
                    onClick={() => void handleSyncOffline()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sl-hover-primary"
                  >
                    <RefreshCw className="size-3.5" />
                    <span>{t('syncOffline')}</span>
                  </button>
                </div>
                <div className="mt-2 space-y-1.5">
                  {offlineQueue.map((ev) => (
                    <div
                      key={ev.deviceSeq}
                      className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <span>
                        #{ev.deviceSeq} · {ev.label}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)]">
                        {ev.action}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Independent <Suspense> per lazy drawer so opening one never hides another */}
      <Suspense fallback={null}>
        <DailyLogFormDrawer
          open={formOpen}
          projects={projects}
          defaultProjectId={projectId}
          onClose={() => setFormOpen(false)}
          onSaved={(created) => {
            void refreshData()
            setDetailInitialTab('overview')
            setDetailInitialLog(created)
            setDetailLogId(created.id)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <DailyLogDetailDrawer
          open={detailLogId !== null}
          logId={detailLogId}
          initialLog={detailInitialLog}
          initialTab={detailInitialTab}
          projects={projects}
          me={me}
          onClose={() => setDetailLogId(null)}
          onChanged={() => void refreshData()}
          onOfflineQueued={() => setOfflineQueue(loadOfflineQueue())}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ProjectFormDrawer
          open={projectFormOpen}
          onClose={() => setProjectFormOpen(false)}
          onSaved={() => void refreshData()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CsvImportDrawer
          open={csvImportOpen}
          projects={projects}
          defaultProjectId={projectId}
          onClose={() => setCsvImportOpen(false)}
          onImported={() => void refreshData()}
        />
      </Suspense>
    </div>
  )
}
