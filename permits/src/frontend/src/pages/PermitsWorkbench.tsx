import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Clock,
  Download,
  Filter,
  Flame,
  Lock,
  Plus,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Upload,
  Wind,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  CountPill,
  PermitStatusBadge,
  PermitTypeIcon,
  RiskBadge,
  UserAvatar,
} from '@/components/PermitBadges'
import {
  exportPermitsCsv,
  fetchDashboard,
  fetchMe,
  fetchPermitDetail,
  fetchPermitTypes,
  fetchPermits,
  fetchProjectAreas,
  readOfflineQueue,
} from '@/lib/api'
import { showToast, useDooTask } from '@/lib/dootask'
import {
  ROLE_LABELS,
  STATUS_LABELS,
  formatTimeRangeShort,
  useLocale,
} from '@/lib/i18n'
import type {
  DashboardMetrics,
  MeInfo,
  Permit,
  PermitDetail,
  PermitType,
  ProjectArea,
} from '@/lib/types'

import type { DetailTab } from '@/components/PermitDetailDrawer'

const PermitFormDrawer = lazy(() => import('@/components/PermitFormDrawer'))
const PermitDetailDrawer = lazy(() => import('@/components/PermitDetailDrawer'))
const CsvImportDrawer = lazy(() => import('@/components/CsvImportDrawer'))
const QrVerifyModal = lazy(() => import('@/components/QrVerifyModal'))

type MainTab = 'board' | 'templates'

const VALID_DETAIL_TABS: ReadonlySet<string> = new Set([
  'overview',
  'risks',
  'loto',
  'gas',
  'print',
  'audit',
])

function parseDetailTab(raw: string | null): DetailTab {
  if (raw && VALID_DETAIL_TABS.has(raw)) {
    return raw as DetailTab
  }
  return 'overview'
}

export default function PermitsWorkbench() {
  const { status: hostStatus } = useDooTask()
  const { locale, t } = useLocale()

  const searchParams = useMemo(
    () => new URLSearchParams(window.location.search),
    [],
  )
  const isEmbed = searchParams.get('embed') === '1'
  const hideHeader = searchParams.get('hideHeader') === '1'
  const initialVerify = searchParams.get('verify') || ''
  const initialView = searchParams.get('view') || ''
  const initialPermitId =
    searchParams.get('permit_id') || searchParams.get('permitId') || ''
  const initialDetailTab = parseDetailTab(searchParams.get('tab'))
  const initialIsolationId =
    searchParams.get('isolation_id') || searchParams.get('isolationId') || ''
  const initialProject = searchParams.get('project') || 'all'
  const initialArea = searchParams.get('area') || 'all'
  const initialType =
    initialView === 'templates' ? 'all' : searchParams.get('type') || 'all'
  const initialStatus = searchParams.get('status') || 'all'
  const highlightTemplateCode =
    initialView === 'templates' ? searchParams.get('type') || '' : ''

  const [tab, setTab] = useState<MainTab>(
    initialView === 'templates' ? 'templates' : 'board',
  )
  const [me, setMe] = useState<MeInfo | null>(null)
  const [permitTypes, setPermitTypes] = useState<Array<PermitType>>([])
  const [projectAreas, setProjectAreas] = useState<Array<ProjectArea>>([])
  const [dashboard, setDashboard] = useState<DashboardMetrics | null>(null)
  const [permits, setPermits] = useState<Array<Permit>>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(false)

  // Explicit filter parameters (supports deep-link query initialization)
  const [projectFilter, setProjectFilter] = useState(initialProject)
  const [areaFilter, setAreaFilter] = useState(initialArea)
  const [typeFilter, setTypeFilter] = useState(initialType)
  const [statusFilter, setStatusFilter] = useState(initialStatus)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)

  // Independent drawer/modal states
  const [formOpen, setFormOpen] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [activeDetail, setActiveDetail] = useState<PermitDetail | null>(null)
  const [detailTab, setDetailTab] = useState<DetailTab>('overview')
  const [highlightIsolationId, setHighlightIsolationId] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [verifyOpen, setVerifyOpen] = useState(Boolean(initialVerify))
  const [verifyCode, setVerifyCode] = useState(initialVerify)
  const deepLinkHandledRef = useRef(false)

  const offlineCount = readOfflineQueue().length
  const rootRef = useRef<HTMLDivElement | null>(null)

  // Embed iframe auto-height reporting
  useEffect(() => {
    if (!isEmbed || window.parent === window) return
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastHeight = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const report = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage({ type: 'dootask:permits:resize', height: h }, '*')
      }
    }
    report()
    const obs = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(report, 50)
    })
    obs.observe(el)
    return () => {
      if (timer) clearTimeout(timer)
      obs.disconnect()
    }
  }, [isEmbed])

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [meRes, typesRes, areasRes, dashRes, listRes] = await Promise.all([
        fetchMe().catch(() => null),
        fetchPermitTypes(),
        fetchProjectAreas(),
        fetchDashboard({ project: projectFilter, area: areaFilter }),
        fetchPermits({
          project: projectFilter,
          area: areaFilter,
          type: typeFilter,
          status: statusFilter,
          from: fromDate ? `${fromDate}T00:00:00Z` : '',
          to: toDate ? `${toDate}T23:59:59Z` : '',
        }),
      ])
      if (meRes) setMe(meRes)
      setPermitTypes(typesRes.items)
      setProjectAreas(areasRes.items)
      setDashboard(dashRes)
      setPermits(listRes.items)
      setHasLoaded(true)
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error
          ? err.message
          : locale === 'zh'
            ? '加载许可数据失败'
            : 'Failed to load permits',
      )
    } finally {
      setLoading(false)
    }
  }, [projectFilter, areaFilter, typeFilter, statusFilter, fromDate, toDate, locale])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadData()
  }, [hostStatus, loadData])

  const openPermitDetail = useCallback(
    async (
      id: string,
      targetTab: DetailTab = 'overview',
      isolationId = '',
    ) => {
      try {
        const d = await fetchPermitDetail(id)
        setDetailTab(targetTab)
        setHighlightIsolationId(isolationId)
        setActiveDetail(d)
        setDetailOpen(true)
      } catch (err) {
        await showToast(
          'error',
          err instanceof Error
            ? err.message
            : t('加载详情失败', 'Failed to load detail'),
        )
      }
    },
    [t],
  )

  // Open deep-linked permit detail once initial data finishes loading
  useEffect(() => {
    if (
      deepLinkHandledRef.current ||
      hostStatus === 'loading' ||
      !hasLoaded ||
      !initialPermitId
    ) {
      return
    }
    deepLinkHandledRef.current = true
    void openPermitDetail(initialPermitId, initialDetailTab, initialIsolationId)
  }, [
    hostStatus,
    hasLoaded,
    initialPermitId,
    initialDetailTab,
    initialIsolationId,
    openPermitDetail,
  ])

  async function handleExportCsv() {
    try {
      const csv = await exportPermitsCsv({
        project: projectFilter,
        area: areaFilter,
        type: typeFilter,
        status: statusFilter,
        from: fromDate ? `${fromDate}T00:00:00Z` : '',
        to: toDate ? `${toDate}T23:59:59Z` : '',
      })
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `permits_${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)
      await showToast('success', t('已导出当前筛选 CSV', 'Exported filtered CSV'))
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('导出失败', 'Export failed'),
      )
    }
  }

  const uniqueProjects = useMemo(() => {
    const map = new Map<string, string>()
    for (const pa of projectAreas) {
      map.set(pa.projectId, pa.projectName)
    }
    return Array.from(map.entries()).map(([id, name]) => ({
      value: id,
      label: name,
    }))
  }, [projectAreas])

  const filteredAreas = useMemo(() => {
    const map = new Map<string, string>()
    for (const pa of projectAreas) {
      if (projectFilter !== 'all' && pa.projectId !== projectFilter) continue
      map.set(pa.areaId, pa.areaName)
    }
    return Array.from(map.entries()).map(([id, name]) => ({
      value: id,
      label: name,
    }))
  }, [projectAreas, projectFilter])

  const activeFilterCount =
    (projectFilter !== 'all' ? 1 : 0) +
    (areaFilter !== 'all' ? 1 : 0) +
    (typeFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (fromDate ? 1 : 0) +
    (toDate ? 1 : 0)

  function resetFilters() {
    setProjectFilter('all')
    setAreaFilter('all')
    setTypeFilter('all')
    setStatusFilter('all')
    setFromDate('')
    setToDate('')
  }

  return (
    <div
      ref={rootRef}
      className={`flex w-full flex-col bg-transparent text-[var(--text)] ${
        isEmbed ? '' : 'h-dvh'
      }`}
    >
      {/* Top Header (aligned with host capsule, transparent, borderless) */}
      {!hideHeader && (
        <header className="ptw-app-header">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {/* Flat solid 28x28 app icon matching logo.svg */}
            <div className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#D97706] text-white">
              <ShieldCheck className="size-4" />
            </div>
            <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
              {t('作业许可', 'Permit to Work')}
            </h1>

            {/* Desktop concentric rounded segmented tabs */}
            <div className="ml-2 hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
              <button
                type="button"
                onClick={() => setTab('board')}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  tab === 'board'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  tab === 'board' ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                <span>{t('许可台账', 'Permits')}</span>
                <CountPill count={dashboard?.totalPermits ?? permits.length} active={tab === 'board'} />
              </button>
              <button
                type="button"
                onClick={() => setTab('templates')}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  tab === 'templates'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  tab === 'templates'
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                <span>{t('高风险模板', 'Templates')}</span>
                <CountPill count={permitTypes.length} active={tab === 'templates'} />
              </button>
            </div>
          </div>

          {/* Right actions (strictly aligned with capsule height 30px) */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setVerifyCode('PTW-VERIFY-260504-009')
                setVerifyOpen(true)
              }}
              title={t('扫码核验', 'QR Verify')}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] ptw-hover-block hover:text-[var(--text)] transition-colors"
            >
              <QrCode className="size-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('核验', 'Verify')}</span>
            </button>

            <button
              type="button"
              onClick={() => setImportOpen(true)}
              title={t('导入与离线队列', 'Import & Offline')}
              className="relative inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] ptw-hover-block hover:text-[var(--text)] transition-colors"
            >
              <Upload className="size-3.5 shrink-0" />
              <span className="hidden lg:inline">{t('导入', 'Import')}</span>
              {offlineCount > 0 && (
                <span className="size-2 shrink-0 rounded-full bg-[var(--warning)]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white ptw-hover-primary transition-colors select-none"
            >
              <Plus className="size-3.5 shrink-0" />
              <span>{t('新建', 'New')}</span>
            </button>
          </div>
        </header>
      )}

      {/* Mobile primary tabs bar (outside header, pb-3, md:hidden) */}
      {!hideHeader && (
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="grid grid-cols-2 rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
            <button
              type="button"
              onClick={() => setTab('board')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium ${
                tab === 'board'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)]'
              }`}
              style={
                tab === 'board' ? { boxShadow: 'var(--segment-shadow)' } : undefined
              }
            >
              <span>{t('许可台账', 'Permits')}</span>
              <CountPill count={dashboard?.totalPermits ?? permits.length} active={tab === 'board'} />
            </button>
            <button
              type="button"
              onClick={() => setTab('templates')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium ${
                tab === 'templates'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)]'
              }`}
              style={
                tab === 'templates'
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              <span>{t('高风险模板', 'Templates')}</span>
              <CountPill count={permitTypes.length} active={tab === 'templates'} />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area (full-width fluid, exact UI_GUIDELINES spacing) */}
      <main
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${
          isEmbed
            ? 'p-2'
            : 'px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]'
        }`}
      >
        {tab === 'board' ? (
          <div className="space-y-4">
            {/* 4 KPI Summary Cards (white borderless blocks with brand-green ring hover) */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <button
                type="button"
                onClick={() =>
                  setStatusFilter(statusFilter === 'active' ? 'all' : 'active')
                }
                className="ptw-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                  <span>{t('作业中 / 高风险', 'Active / High-Risk')}</span>
                  <Flame className="size-4 shrink-0 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-bold text-[var(--text)]">
                    {dashboard?.activeCount ?? 0}
                  </span>
                  <span className="text-xs text-[var(--primary-text)]">
                    {t(
                      `高风险 ${dashboard?.highRiskActiveCount ?? 0}`,
                      `High-risk ${dashboard?.highRiskActiveCount ?? 0}`,
                    )}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setStatusFilter(
                    statusFilter === 'awaiting_signoff' ? 'all' : 'awaiting_signoff',
                  )
                }
                className="ptw-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                  <span>{t('待联签 / 待审查', 'Awaiting Sign-Off')}</span>
                  <ShieldCheck className="size-4 shrink-0 text-[var(--warning-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-bold text-[var(--text)]">
                    {dashboard?.awaitingSignoffCount ?? 0}
                  </span>
                  <span className="text-xs text-[var(--warning-text)]">
                    {t('缺签阻断签发', 'Blocks issuance')}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setStatusFilter(statusFilter === 'suspended' ? 'all' : 'suspended')
                }
                className="ptw-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                  <span>{t('暂停 / 逾期未闭', 'Suspended / Overdue')}</span>
                  <Clock className="size-4 shrink-0 text-[var(--danger-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-bold text-[var(--text)]">
                    {dashboard?.overdueUnclosedCount ?? 0}
                  </span>
                  <span className="text-xs text-[var(--danger-text)]">
                    {t(
                      `暂停 ${dashboard?.suspendedCount ?? 0}`,
                      `Suspended ${dashboard?.suspendedCount ?? 0}`,
                    )}
                  </span>
                </div>
              </button>

              <div className="ptw-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left">
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                  <span>{t('即将到期 / 冲突区', 'Expiring / Conflicts')}</span>
                  <AlertTriangle className="size-4 shrink-0 text-[var(--info-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-bold text-[var(--text)]">
                    {dashboard?.expiringSoonCount ?? 0}
                  </span>
                  <span className="text-xs text-[var(--text-3)]">
                    {t(
                      `冲突区域 ${dashboard?.conflictAreaCount ?? 0}`,
                      `Conflicts ${dashboard?.conflictAreaCount ?? 0}`,
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Explicit Filter Toolbar (Project, Area, Type, Status, Time Window — NO global search) */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Desktop inline explicit filters */}
                <div className="hidden md:flex flex-wrap items-center gap-2">
                  <AppSelect
                    variant="pill"
                    value={projectFilter}
                    onValueChange={(v) => {
                      setProjectFilter(v)
                      setAreaFilter('all')
                    }}
                    options={[
                      { value: 'all', label: t('全部项目', 'All Projects') },
                      ...uniqueProjects,
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={areaFilter}
                    onValueChange={setAreaFilter}
                    options={[
                      { value: 'all', label: t('全部区域', 'All Areas') },
                      ...filteredAreas,
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={typeFilter}
                    onValueChange={setTypeFilter}
                    options={[
                      { value: 'all', label: t('全部作业类型', 'All Types') },
                      ...permitTypes.map((pt) => ({
                        value: pt.code,
                        label: locale === 'zh' ? pt.name : pt.nameEn,
                      })),
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('全部状态', 'All Statuses') },
                      ...Object.entries(STATUS_LABELS).map(([k, v]) => ({
                        value: k,
                        label: v[locale],
                      })),
                    ]}
                  />
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] ptw-hover-fill"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>{t('重置', 'Reset')}</span>
                    </button>
                  )}
                </div>

                {/* Mobile compact filter toggle */}
                <div className="flex w-full items-center justify-between gap-2 md:hidden">
                  <button
                    type="button"
                    onClick={() => setMobileFilterOpen((v) => !v)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors ${
                      activeFilterCount > 0
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--block)] text-[var(--text-2)]'
                    }`}
                  >
                    <Filter className="size-3.5" />
                    <span>{t('筛选', 'Filters')}</span>
                    {activeFilterCount > 0 && (
                      <CountPill count={activeFilterCount} active />
                    )}
                  </button>
                  <div className="flex items-center gap-1.5">
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--block)] px-3 text-xs text-[var(--text-2)]"
                      >
                        <RotateCcw className="size-3.5" />
                        <span>{t('重置', 'Reset')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleExportCsv()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)]"
                    >
                      <Download className="size-3.5" />
                      <span>{t('导出', 'Export')}</span>
                    </button>
                  </div>
                </div>

                {/* Desktop right export action */}
                <div className="hidden md:flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleExportCsv()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] ptw-hover-block hover:text-[var(--text)] transition-colors"
                  >
                    <Download className="size-3.5" />
                    <span>{t('导出 CSV', 'Export CSV')}</span>
                  </button>
                </div>
              </div>

              {/* Mobile collapsible filter panel */}
              {mobileFilterOpen && (
                <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[var(--block)] p-3 md:hidden">
                  <AppSelect
                    value={projectFilter}
                    onValueChange={(v) => {
                      setProjectFilter(v)
                      setAreaFilter('all')
                    }}
                    options={[
                      { value: 'all', label: t('全部项目', 'All Projects') },
                      ...uniqueProjects,
                    ]}
                  />
                  <AppSelect
                    value={areaFilter}
                    onValueChange={setAreaFilter}
                    options={[
                      { value: 'all', label: t('全部区域', 'All Areas') },
                      ...filteredAreas,
                    ]}
                  />
                  <AppSelect
                    value={typeFilter}
                    onValueChange={setTypeFilter}
                    options={[
                      { value: 'all', label: t('全部类型', 'All Types') },
                      ...permitTypes.map((pt) => ({
                        value: pt.code,
                        label: locale === 'zh' ? pt.name : pt.nameEn,
                      })),
                    ]}
                  />
                  <AppSelect
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('全部状态', 'All Statuses') },
                      ...Object.entries(STATUS_LABELS).map(([k, v]) => ({
                        value: k,
                        label: v[locale],
                      })),
                    ]}
                  />
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="ptw-input"
                  />
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="ptw-input"
                  />
                </div>
              )}
            </div>

            {/* Permits List: Desktop Table + Mobile Cards */}
            {!hasLoaded && loading ? (
              <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-12 animate-pulse rounded-xl bg-[var(--fill)]"
                  />
                ))}
              </div>
            ) : permits.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
                <ShieldCheck className="size-10 text-[var(--text-4)]" />
                <p className="mt-3 text-sm font-medium text-[var(--text)]">
                  {t('当前筛选条件下暂无作业许可', 'No matching work permits')}
                </p>
                <p className="mt-1 text-xs text-[var(--text-3)]">
                  {t(
                    '可调整筛选条件或点击右上角“新建”发起高风险作业许可申请',
                    'Adjust filters or create a new high-risk work permit',
                  )}
                </p>
              </div>
            ) : (
              <>
                {/* Desktop Table (>= 768px) */}
                <div className="hidden md:block overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[11px] font-medium text-[var(--text-3)]">
                          <th className="whitespace-nowrap py-3 pl-4 pr-3">
                            {t('许可单号 / 作业内容', 'Permit / Work Scope')}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {t('区域与类型', 'Area & Type')}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {t('有效时间窗', 'Time Window')}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {t('申请 / 监护', 'Applicant / Guardian')}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {t('LOTO / 气测 / 联签', 'LOTO / Gas / Sign')}
                          </th>
                          <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right">
                            {t('状态', 'Status')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {permits.map((p) => (
                          <tr
                            key={p.id}
                            onClick={() => void openPermitDetail(p.id)}
                            className="cursor-pointer ptw-hover-block transition-colors"
                          >
                            <td className="py-3 pl-4 pr-3">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-semibold text-[var(--text)] whitespace-nowrap tabular-nums">
                                  {p.permitNo}
                                </span>
                                <RiskBadge risk={p.riskLevel} />
                              </div>
                              <div className="mt-0.5 max-w-[280px] truncate text-[var(--text-2)]">
                                {p.title}
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                                <PermitTypeIcon
                                  code={p.permitTypeCode}
                                  className="size-3.5 text-[var(--primary-text)]"
                                />
                                <span>
                                  {locale === 'zh' ? p.permitTypeName : p.permitTypeNameEn}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                {p.projectName} · {p.areaName}
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap tabular-nums text-[var(--text-2)]">
                              {formatTimeRangeShort(
                                p.plannedStartAt,
                                p.plannedEndAt,
                                p.timezone,
                              )}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <UserAvatar
                                  userid={p.applicantId}
                                  name={p.applicantName}
                                  size={20}
                                />
                                <span className="text-[var(--text)]">
                                  {p.applicantName}
                                </span>
                                <span className="text-[var(--text-3)]">/</span>
                                <span className="text-[var(--text-2)]">
                                  {p.guardianName || '—'}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                              <div className="flex items-center gap-2.5 text-[11px] text-[var(--text-2)]">
                                <span className="inline-flex items-center gap-1">
                                  <Lock className="size-3 text-[var(--text-3)]" />
                                  {p.isolationVerified}/{p.isolationTotal}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 ${
                                    p.gasTestPassed
                                      ? 'text-[var(--primary-text)]'
                                      : 'text-[var(--text-3)]'
                                  }`}
                                >
                                  <Wind className="size-3" />
                                  {p.gasTestCount > 0
                                    ? p.gasTestPassed
                                      ? 'OK'
                                      : 'FAIL'
                                    : '—'}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <ShieldCheck className="size-3 text-[var(--text-3)]" />
                                  {p.signedRoleCount}/{p.requiredRoleCount}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                              <PermitStatusBadge status={p.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Borderless Color-Block Cards (< 768px) */}
                <div className="space-y-2.5 md:hidden">
                  {permits.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => void openPermitDetail(p.id)}
                      className="w-full rounded-2xl bg-[var(--block)] p-3.5 text-left space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate font-mono text-xs font-semibold text-[var(--text)] tabular-nums">
                            {p.permitNo}
                          </span>
                          <RiskBadge risk={p.riskLevel} />
                        </div>
                        <PermitStatusBadge status={p.status} />
                      </div>
                      <div className="text-sm font-medium text-[var(--text)] leading-snug">
                        {p.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                        <span className="inline-flex items-center gap-1">
                          <PermitTypeIcon code={p.permitTypeCode} className="size-3.5 text-[var(--primary-text)]" />
                          {locale === 'zh' ? p.permitTypeName : p.permitTypeNameEn}
                        </span>
                        <span>{p.areaName}</span>
                        <span className="tabular-nums">
                          {formatTimeRangeShort(p.plannedStartAt, p.plannedEndAt, p.timezone)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-[var(--separator)] pt-2 text-[11px] text-[var(--text-3)] tabular-nums">
                        <span>
                          {t('申请', 'By')} {p.applicantName} / {t('监护', 'Guard')}{' '}
                          {p.guardianName || '—'}
                        </span>
                        <span>
                          LOTO {p.isolationVerified}/{p.isolationTotal} ·{' '}
                          {t('联签', 'Sign')} {p.signedRoleCount}/{p.requiredRoleCount}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          /* High-Risk Permit Templates View */
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {permitTypes.map((pt) => (
              <div
                key={pt.id}
                className={`ptw-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 space-y-3 ${
                  highlightTemplateCode === pt.code
                    ? 'ring-1 ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-sm text-[var(--text)]">
                      <PermitTypeIcon code={pt.code} className="size-4 text-[var(--primary-text)]" />
                      <span>{locale === 'zh' ? pt.name : pt.nameEn}</span>
                    </div>
                    <RiskBadge risk={pt.riskLevel} />
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] text-[var(--text-2)] tabular-nums">
                    <span className="rounded-md bg-[var(--fill)] px-2 py-0.5">
                      {t(`最长 ${pt.maxDurationHours}h`, `Max ${pt.maxDurationHours}h`)}
                    </span>
                    <span className="rounded-md bg-[var(--fill)] px-2 py-0.5">
                      {t(
                        `暂停>${pt.suspendReconfirmMinutes}m复核`,
                        `Reconfirm >${pt.suspendReconfirmMinutes}m`,
                      )}
                    </span>
                    {pt.requireGasTest && (
                      <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary-text)]">
                        {t('强制气测', 'Gas Test')}
                      </span>
                    )}
                    {pt.requireIsolation && (
                      <span className="rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[var(--warning-text)]">
                        {t('强制 LOTO', 'LOTO')}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1 pt-1 text-xs text-[var(--text-2)]">
                    {pt.defaultControls.slice(0, 3).map((ctrl, idx) => (
                      <div key={idx} className="flex items-start gap-1.5">
                        <span className="mt-1.5 size-1 shrink-0 rounded-full bg-[var(--brand)]" />
                        <span className="leading-relaxed">{ctrl}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="border-t border-[var(--separator)] pt-2.5 text-[11px] text-[var(--text-3)]">
                  {t('必需联签：', 'Required Sign-Off: ')}
                  {pt.requiredRoles
                    .map((r) => ROLE_LABELS[r]?.[locale] ?? r)
                    .join(' → ')}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Independent <Suspense> per lazy drawer/modal */}
      <Suspense fallback={null}>
        <PermitFormDrawer
          open={formOpen}
          onClose={() => setFormOpen(false)}
          permitTypes={permitTypes}
          projectAreas={projectAreas}
          me={me}
          onCreated={(d) => {
            setDetailTab('overview')
            setHighlightIsolationId('')
            setActiveDetail(d)
            setDetailOpen(true)
            void loadData()
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PermitDetailDrawer
          open={detailOpen}
          detail={activeDetail}
          me={me}
          initialTab={detailTab}
          highlightIsolationId={highlightIsolationId}
          onClose={() => {
            setDetailOpen(false)
            setHighlightIsolationId('')
          }}
          onUpdated={(next) => {
            setActiveDetail(next)
            void loadData()
          }}
          onSelectVersion={(id) => void openPermitDetail(id, detailTab, '')}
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
        <QrVerifyModal
          open={verifyOpen}
          initialCode={verifyCode}
          onClose={() => setVerifyOpen(false)}
        />
      </Suspense>
    </div>
  )
}
