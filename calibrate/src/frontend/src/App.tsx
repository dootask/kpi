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
  BellRing,
  Download,
  FileSpreadsheet,
  Filter,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Wrench,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ScanView } from '@/components/ScanView'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { downloadFileSafe, showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuditLog,
  AuthUser,
  CalibrationJob,
  DashboardData,
  ImpactAssessment,
  Instrument,
  OutboxEvent,
  OverdueReport,
} from '@/lib/types'

const InstrumentDetailDrawer = lazy(
  () => import('@/components/InstrumentDetailDrawer'),
)
const CreateInstrumentDrawer = lazy(
  () => import('@/components/CreateInstrumentDrawer'),
)
const CalibrationJobDrawer = lazy(
  () => import('@/components/CalibrationJobDrawer'),
)
const ImportCsvDrawer = lazy(() => import('@/components/ImportCsvDrawer'))
const LabelPrintDrawer = lazy(() => import('@/components/LabelPrintDrawer'))
const ImpactAssessmentDrawer = lazy(
  () => import('@/components/ImpactAssessmentDrawer'),
)

type TabKey = 'ledger' | 'jobs' | 'oot' | 'reports'

function readScanParam(): string | null {
  if (typeof window === 'undefined') return null
  const v = new URLSearchParams(window.location.search).get('scan')
  return v && v.trim() ? v.trim() : null
}

function readInitialTab(): TabKey {
  if (typeof window === 'undefined') return 'ledger'
  const t = new URLSearchParams(window.location.search).get('tab')?.trim()
  if (t === 'jobs' || t === 'oot' || t === 'reports' || t === 'ledger') {
    return t
  }
  return 'ledger'
}

export default function App() {
  const { t, locale } = useI18n()
  const zh = locale === 'zh'
  const { status: hostStatus, embed, hideHeader } = useHost()

  const [scanCode, setScanCode] = useState<string | null>(() => readScanParam())
  const [tab, setTab] = useState<TabKey>(() => readInitialTab())
  const [me, setMe] = useState<AuthUser | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [instruments, setInstruments] = useState<Instrument[]>([])
  const [jobs, setJobs] = useState<CalibrationJob[]>([])
  const [assessments, setAssessments] = useState<ImpactAssessment[]>([])
  const [report, setReport] = useState<OverdueReport | null>(null)
  const [outbox, setOutbox] = useState<OutboxEvent[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([])

  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [authError, setAuthError] = useState('')

  // Explicit filter state (NO global search: protocol)
  const [filterCode, setFilterCode] = useState('')
  const [filterType, setFilterType] = useState('all')
  const [filterStatus, setFilterStatus] = useState('all')
  const [filterLocation, setFilterLocation] = useState('')
  const [filterDueBefore, setFilterDueBefore] = useState('')
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)

  // Independent drawer states
  const [detailId, setDetailId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [labelInstrumentId, setLabelInstrumentId] = useState<string | null>(null)
  const [activeJob, setActiveJob] = useState<CalibrationJob | null>(null)
  const [jobCreateInst, setJobCreateInst] = useState<Instrument | null>(null)
  const [jobDrawerOpen, setJobDrawerOpen] = useState(false)
  const [activeAssessment, setActiveAssessment] =
    useState<ImpactAssessment | null>(null)

  const filterInputRef = useRef<HTMLInputElement | null>(null)
  const deepLinkConsumedRef = useRef(false)

  // Non-input bare '/' focuses filter input (NEVER Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName ?? '').toLowerCase()
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        (document.activeElement as HTMLElement | null)?.isContentEditable
      ) {
        return
      }
      if (filterInputRef.current) {
        e.preventDefault()
        filterInputRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const loadAll = useCallback(async () => {
    if (hostStatus === 'loading') return
    setLoading(true)
    setAuthError('')
    try {
      const [meRes, dashRes, instRes, jobRes, iaRes, repRes] =
        await Promise.all([
          api.getMe(),
          api.getDashboard(),
          api.listInstruments({
            code: filterCode.trim(),
            type: filterType,
            status: filterStatus,
            location: filterLocation.trim(),
            dueBefore: filterDueBefore,
            page: 1,
            pageSize: 100,
          }),
          api.listJobs(),
          api.listAssessments(),
          api.getOverdueReport(),
        ])
      setMe(meRes.user)
      setDashboard(dashRes)
      setInstruments(instRes.items)
      setJobs(jobRes.jobs)
      setAssessments(iaRes.assessments)
      setReport(repRes)
      setHasLoaded(true)
    } catch (err) {
      const msg = (err as Error).message
      if (!hasLoaded) setAuthError(msg)
      void showToast('error', msg)
    } finally {
      setLoading(false)
    }
  }, [
    hostStatus,
    filterCode,
    filterType,
    filterStatus,
    filterLocation,
    filterDueBefore,
    hasLoaded,
  ])

  const loadOps = useCallback(async () => {
    try {
      const [obx, aud] = await Promise.all([api.listOutbox(), api.listAudit()])
      setOutbox(obx.events)
      setAuditLogs(aud.logs)
    } catch {
      // non-fatal
    }
  }, [])

  useEffect(() => {
    if (scanCode) return
    void loadAll()
  }, [loadAll, scanCode])

  useEffect(() => {
    if (tab === 'reports' && hasLoaded) {
      void loadOps()
    }
  }, [tab, hasLoaded, loadOps])

  // Deep-link from global federated search (?tab=...&instrument_id=...&job_id=...&assessment_id=...)
  useEffect(() => {
    if (!hasLoaded || authError || scanCode || deepLinkConsumedRef.current) return
    if (typeof window === 'undefined') return
    const sp = new URLSearchParams(window.location.search)
    const tabParam = sp.get('tab')?.trim() || ''
    const instrumentId =
      sp.get('instrument_id')?.trim() || sp.get('instrumentId')?.trim() || ''
    const jobId = sp.get('job_id')?.trim() || sp.get('jobId')?.trim() || ''
    const assessmentId =
      sp.get('assessment_id')?.trim() || sp.get('assessmentId')?.trim() || ''

    if (!instrumentId && !jobId && !assessmentId) return
    deepLinkConsumedRef.current = true

    for (const k of [
      'tab',
      'instrument_id',
      'instrumentId',
      'job_id',
      'jobId',
      'assessment_id',
      'assessmentId',
    ]) {
      sp.delete(k)
    }
    const nextSearch = sp.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (
      tabParam === 'ledger' ||
      tabParam === 'jobs' ||
      tabParam === 'oot' ||
      tabParam === 'reports'
    ) {
      setTab(tabParam)
    }

    if (jobId) {
      const existing = jobs.find((j) => j.id === jobId || j.jobNo === jobId)
      if (existing) {
        setJobCreateInst(null)
        setActiveJob(existing)
        setJobDrawerOpen(true)
        return
      }
      api
        .getJob(jobId)
        .then((res) => {
          setJobCreateInst(null)
          setActiveJob(res.job)
          setJobDrawerOpen(true)
        })
        .catch(() => {
          if (instrumentId) setDetailId(instrumentId)
        })
      return
    }

    if (assessmentId) {
      const existing = assessments.find(
        (a) => a.id === assessmentId || a.assessmentNo === assessmentId,
      )
      if (existing) {
        setActiveAssessment(existing)
        return
      }
      if (instrumentId) {
        setDetailId(instrumentId)
      }
      return
    }

    if (instrumentId) {
      setDetailId(instrumentId)
    }
  }, [hasLoaded, authError, scanCode, jobs, assessments])

  const hasActiveFilters = Boolean(
    filterCode.trim() ||
      filterType !== 'all' ||
      filterStatus !== 'all' ||
      filterLocation.trim() ||
      filterDueBefore,
  )

  const activeFilterCount = useMemo(() => {
    let n = 0
    if (filterType !== 'all') n += 1
    if (filterStatus !== 'all') n += 1
    if (filterLocation.trim()) n += 1
    if (filterDueBefore) n += 1
    return n
  }, [filterType, filterStatus, filterLocation, filterDueBefore])

  const canManage = Boolean(me?.isAdmin || me?.isEngineer || me?.isQuality)

  if (scanCode) {
    return (
      <ScanView
        code={scanCode}
        embed={embed}
        onBack={() => {
          setScanCode(null)
          const u = new URL(window.location.href)
          u.searchParams.delete('scan')
          window.history.replaceState({}, '', u.toString())
        }}
      />
    )
  }

  const kpi = dashboard?.kpi
  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    { key: 'ledger', label: t('tabLedger'), count: kpi?.totalInstruments },
    {
      key: 'jobs',
      label: t('tabJobs'),
      count: (kpi?.sentOutCount ?? 0) + (kpi?.awaitingReviewCount ?? 0),
    },
    {
      key: 'oot',
      label: t('tabOot'),
      count: kpi?.openImpactAssessments,
    },
    {
      key: 'reports',
      label: t('tabReports'),
      count: kpi?.overdueCount,
    },
  ]

  function resetFilters() {
    setFilterCode('')
    setFilterType('all')
    setFilterStatus('all')
    setFilterLocation('')
    setFilterDueBefore('')
  }

  async function handleRefreshReminders() {
    try {
      const res = await api.scanReminders()
      void showToast(
        'success',
        zh
          ? `已完成 30/7/1 天到期扫描，当前 ${res.count} 条提醒`
          : `Scanned reminders: ${res.count} active alerts`,
      )
      await loadAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleRetryOutbox(id: string) {
    try {
      await api.retryOutbox(id)
      void showToast('success', zh ? 'Outbox 事件重试已发送' : 'Outbox event retried')
      await loadOps()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Transparent immersive top header aligned with host capsule */}
      {!hideHeader ? (
        <header className="cal-app-header no-print">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {/* Flat solid 28x28 app logo box */}
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#0F766E]">
              <svg
                width="18"
                height="18"
                viewBox="0 0 128 128"
                fill="none"
                aria-hidden="true"
              >
                <g
                  transform="translate(64 64) scale(0.92) translate(-64 -64)"
                  stroke="#FFFFFF"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M28 46H100V62H28Z" />
                  <path d="M28 46V88L40 78V62" />
                  <path d="M62 46V84L74 74V62" />
                  <circle cx="88" cy="84" r="14" fill="#0F766E" />
                  <path d="M82 84L86.5 88.5L95 79.5" strokeWidth="6.5" />
                </g>
              </svg>
            </div>
            <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
              {t('appTitle')}
            </h1>

            {/* Desktop concentric segmented tabs */}
            <nav
              aria-label="Primary Tabs"
              className="ml-2 hidden shrink-0 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
            >
              {tabs.map((tb) => {
                const active = tab === tb.key
                return (
                  <button
                    key={tb.key}
                    type="button"
                    onClick={() => setTab(tb.key)}
                    className={`inline-flex h-[28px] shrink-0 select-none items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium leading-none transition-colors ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                    style={
                      active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                    }
                  >
                    <span className="leading-none">{tb.label}</span>
                    {tb.count !== undefined && tb.count > 0 ? (
                      <span
                        className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                          tb.key === 'oot' || tb.key === 'reports'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                        }`}
                      >
                        <span>{tb.count}</span>
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </nav>
          </div>

          {/* Right header actions aligned to capsule height (30px) */}
          <div className="flex shrink-0 items-center gap-2">
            {canManage ? (
              <>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="hidden h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors cal-hover-block hover:text-[var(--text)] sm:inline-flex"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>{t('importCsv')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors cal-hover-primary"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="whitespace-nowrap">{t('newInstrument')}</span>
                </button>
              </>
            ) : null}
          </div>
        </header>
      ) : null}

      {/* Mobile segmented tabs (zero triple-margin stacking) */}
      {!hideHeader ? (
        <div className="no-print shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="cal-no-scrollbar flex overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
            {tabs.map((tb) => {
              const active = tab === tb.key
              return (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => setTab(tb.key)}
                  className={`inline-flex h-[28px] flex-1 shrink-0 select-none items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-2.5 text-xs font-medium leading-none transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <span className="leading-none">{tb.label}</span>
                  {tb.count !== undefined && tb.count > 0 ? (
                    <span
                      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                        tb.key === 'oot' || tb.key === 'reports'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-2)]'
                      }`}
                    >
                      <span>{tb.count}</span>
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      {/* Main full-width scrollable workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError && !hasLoaded ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center">
            <p className="text-sm font-medium text-[var(--danger-text)]">
              {authError}
            </p>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              {zh
                ? '请从工作台应用入口打开本应用以自动完成身份鉴权。'
                : 'Please open this app from the workspace launcher for automatic authentication.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* KPI summary cards */}
            <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <button
                type="button"
                onClick={() => {
                  setTab('ledger')
                  setFilterStatus('calibrated')
                }}
                className="cal-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left md:p-4"
              >
                <span className="text-xs text-[var(--text-2)]">
                  {t('kpiValid')}
                </span>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                    {kpi?.validCount ?? 0}
                  </span>
                  <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                    {t('kpiPausedSub')} {kpi?.pausedCount ?? 0}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTab('ledger')
                  setFilterStatus('due_soon')
                }}
                className="cal-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left md:p-4"
              >
                <span className="text-xs text-[var(--text-2)]">
                  {t('kpiDueSoon')}
                </span>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-bold tabular-nums text-[var(--warning-text)]">
                    {kpi?.dueSoonCount ?? 0}
                  </span>
                  <span className="text-[11px] font-medium text-[var(--danger-text)] tabular-nums">
                    {t('kpiOverdueSub')} {kpi?.overdueCount ?? 0}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('jobs')}
                className="cal-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left md:p-4"
              >
                <span className="text-xs text-[var(--text-2)]">
                  {t('kpiInFlight')}
                </span>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-bold tabular-nums text-[var(--info-text)]">
                    {(kpi?.sentOutCount ?? 0) + (kpi?.awaitingReviewCount ?? 0)}
                  </span>
                  <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                    {zh ? '待审' : 'Review'} {kpi?.awaitingReviewCount ?? 0}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('oot')}
                className="cal-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left md:p-4"
              >
                <span className="text-xs text-[var(--text-2)]">
                  {t('kpiQuarantined')}
                </span>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-bold tabular-nums text-[var(--danger-text)]">
                    {kpi?.quarantinedCount ?? 0}
                  </span>
                  <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                    {t('kpiOpenIa')} {kpi?.openImpactAssessments ?? 0}
                  </span>
                </div>
              </button>
            </section>

            {/* Tab 1: Instrument Ledger */}
            {tab === 'ledger' ? (
              <section className="space-y-3">
                {/* Explicit filter toolbar */}
                <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
                  <div className="relative flex-1 min-w-0 md:max-w-xs">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      ref={filterInputRef}
                      className="cal-input with-icon bg-[var(--block)]"
                      placeholder={t('searchPlaceholder')}
                      value={filterCode}
                      onChange={(e) => setFilterCode(e.target.value)}
                    />
                  </div>

                  {/* Mobile filter drawer/toggle */}
                  <div className="flex items-center gap-2 md:hidden">
                    <button
                      type="button"
                      onClick={() => setMobileFilterOpen((v) => !v)}
                      className={`inline-flex h-10 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium ${
                        activeFilterCount > 0
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--block)] text-[var(--text-2)]'
                      }`}
                    >
                      <Filter className="h-3.5 w-3.5" />
                      <span>{t('filterToggle')}</span>
                      {activeFilterCount > 0 ? (
                        <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none text-white tabular-nums">
                          <span>{activeFilterCount}</span>
                        </span>
                      ) : null}
                    </button>
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => setImportOpen(true)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)]"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        <span>CSV</span>
                      </button>
                    ) : null}
                    {hasActiveFilters ? (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="inline-flex h-10 items-center gap-1 rounded-[10px] bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t('resetFilters')}
                      </button>
                    ) : null}
                  </div>

                  {/* Desktop inline filters / Mobile expandable filters */}
                  <div
                    className={`${
                      mobileFilterOpen ? 'grid' : 'hidden'
                    } grid-cols-1 gap-2 sm:grid-cols-2 md:flex md:flex-wrap md:items-center`}
                  >
                    <AppSelect
                      variant="pill"
                      value={filterType}
                      onValueChange={setFilterType}
                      options={[
                        { value: 'all', label: t('filterAllTypes') },
                        { value: 'caliper', label: t('type_caliper') },
                        { value: 'micrometer', label: t('type_micrometer') },
                        { value: 'torque_wrench', label: t('type_torque_wrench') },
                        { value: 'gauge_block', label: t('type_gauge_block') },
                        { value: 'multimeter', label: t('type_multimeter') },
                        { value: 'scale', label: t('type_scale') },
                        { value: 'thermometer', label: t('type_thermometer') },
                        { value: 'other', label: t('type_other') },
                      ]}
                    />
                    <AppSelect
                      variant="pill"
                      value={filterStatus}
                      onValueChange={setFilterStatus}
                      options={[
                        { value: 'all', label: t('filterAllStatus') },
                        { value: 'calibrated', label: t('status_calibrated') },
                        { value: 'due_soon', label: t('status_due_soon') },
                        { value: 'overdue', label: t('status_overdue') },
                        { value: 'sent_out', label: t('status_sent_out') },
                        { value: 'awaiting_review', label: t('status_awaiting_review') },
                        { value: 'quarantined', label: t('status_quarantined') },
                        { value: 'paused', label: t('status_paused') },
                        { value: 'retired', label: t('status_retired') },
                      ]}
                    />
                    <input
                      className="cal-input bg-[var(--block)] md:w-36"
                      placeholder={t('filterLocation')}
                      value={filterLocation}
                      onChange={(e) => setFilterLocation(e.target.value)}
                    />
                    <input
                      type="date"
                      aria-label={t('filterDueBefore')}
                      title={t('filterDueBefore')}
                      className="cal-input bg-[var(--block)] md:w-36"
                      value={filterDueBefore}
                      onChange={(e) => setFilterDueBefore(e.target.value)}
                    />
                    {hasActiveFilters ? (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="hidden h-8 items-center gap-1 rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] md:inline-flex"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {t('resetFilters')}
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {t('colCode')}
                          </th>
                          <th className="py-3 px-3 font-medium whitespace-nowrap">
                            {t('colName')}
                          </th>
                          <th className="py-3 px-3 font-medium whitespace-nowrap">
                            {t('colLocation')}
                          </th>
                          <th className="py-3 px-3 font-medium whitespace-nowrap">
                            {t('colStatus')}
                          </th>
                          <th className="py-3 px-3 font-medium whitespace-nowrap">
                            {t('colDue')}
                          </th>
                          <th className="py-3 px-3 font-medium whitespace-nowrap">
                            {t('colCert')}
                          </th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                            {t('colActions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {instruments.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              className="py-12 text-center text-xs text-[var(--text-3)]"
                            >
                              {loading ? t('loading') : t('emptyInstruments')}
                            </td>
                          </tr>
                        ) : (
                          instruments.map((inst) => (
                            <tr
                              key={inst.id}
                              onClick={() => setDetailId(inst.id)}
                              className="cursor-pointer transition-colors cal-hover-block"
                            >
                              <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                                <div className="font-mono text-[13px] font-semibold text-[var(--text)]">
                                  {inst.code}
                                </div>
                                <div className="text-[11px] text-[var(--text-3)]">
                                  {t(`type_${inst.instrumentType}`)} ·{' '}
                                  {t(`crit_${inst.criticality}`)}
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-medium text-[var(--text)]">
                                  {inst.name}
                                </div>
                                <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                                  {inst.rangeDisplay} · {inst.resolution}{' '}
                                  {inst.unit} ({inst.toleranceDisplay})
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <div className="text-[var(--text)]">
                                  {inst.location || '-'}
                                </div>
                                <div className="text-[11px] text-[var(--text-3)]">
                                  {inst.department} · {inst.ownerName}
                                </div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <StatusBadge status={inst.status} />
                                  {inst.paused ? (
                                    <StatusBadge
                                      status="paused"
                                      label={t(`pause_${inst.pauseReason}`)}
                                    />
                                  ) : null}
                                  {inst.tempReleaseUntil ? (
                                    <StatusBadge
                                      status="allowed_temp_release"
                                      label={zh ? '临时放行' : 'Temp'}
                                    />
                                  ) : null}
                                </div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                                <div className="font-medium text-[var(--text)]">
                                  {inst.nextDueDate || '-'}
                                </div>
                                {inst.status !== 'retired' &&
                                !inst.paused &&
                                inst.daysUntilDue < 999 ? (
                                  <div
                                    className={`text-[11px] ${
                                      inst.daysUntilDue < 0
                                        ? 'font-semibold text-[var(--danger-text)]'
                                        : inst.daysUntilDue <= 30
                                          ? 'text-[var(--warning-text)]'
                                          : 'text-[var(--text-3)]'
                                    }`}
                                  >
                                    {inst.daysUntilDue < 0
                                      ? t('daysOverdue', {
                                          n: -inst.daysUntilDue,
                                        })
                                      : t('daysLeft', { n: inst.daysUntilDue })}
                                  </div>
                                ) : null}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap font-mono text-[var(--text-2)]">
                                {inst.latestCertNo || '-'}
                              </td>
                              <td
                                className="py-3 pl-3 pr-4 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setLabelInstrumentId(inst.id)}
                                    title={t('actionLabel')}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                                  >
                                    <QrCode className="h-3.5 w-3.5" />
                                  </button>
                                  {canManage && inst.status !== 'retired' ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveJob(null)
                                        setJobCreateInst(inst)
                                        setJobDrawerOpen(true)
                                      }}
                                      className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                                    >
                                      {t('actionCalibrate')}
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={() => setDetailId(inst.id)}
                                    className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                                  >
                                    {t('actionDetail')}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards (< 768px) */}
                <div className="space-y-2.5 md:hidden">
                  {instruments.length === 0 ? (
                    <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
                      {loading ? t('loading') : t('emptyInstruments')}
                    </div>
                  ) : (
                    instruments.map((inst) => (
                      <div
                        key={inst.id}
                        onClick={() => setDetailId(inst.id)}
                        className="rounded-2xl bg-[var(--block)] p-3.5 active:opacity-90"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-sm font-semibold text-[var(--text)]">
                              {inst.code}
                            </div>
                            <div className="truncate text-xs font-medium text-[var(--text-2)]">
                              {inst.name} · {inst.rangeDisplay}
                            </div>
                          </div>
                          <StatusBadge status={inst.status} />
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                          <span>{inst.ownerName}</span>
                          <span>{inst.location}</span>
                          <span className="tabular-nums">
                            {zh ? '到期' : 'Due'} {inst.nextDueDate || '-'}
                          </span>
                        </div>
                        <div
                          className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--separator)] pt-2.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setLabelInstrumentId(inst.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)]"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            {t('actionLabel')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDetailId(inst.id)}
                            className="inline-flex h-8 items-center rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                          >
                            {t('actionDetail')}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            ) : null}

            {/* Tab 2: Calibration Jobs */}
            {tab === 'jobs' ? (
              <section className="space-y-3">
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="divide-y divide-[var(--separator)]">
                    {jobs.length === 0 ? (
                      <div className="py-12 text-center text-xs text-[var(--text-3)]">
                        {t('emptyJobs')}
                      </div>
                    ) : (
                      jobs.map((j) => (
                        <div
                          key={j.id}
                          onClick={() => {
                            setJobCreateInst(null)
                            setActiveJob(j)
                            setJobDrawerOpen(true)
                          }}
                          className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors cal-hover-block"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[13px] font-semibold text-[var(--text)]">
                                {j.jobNo}
                              </span>
                              <StatusBadge status={j.status} prefix="job_" />
                              <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]">
                                {t(`mode_${j.mode}`)}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--text-2)]">
                              <span className="font-mono font-medium text-[var(--text)]">
                                {j.instrumentCode}
                              </span>{' '}
                              {j.instrumentName} · {j.labName || '-'}
                            </div>
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                              {j.certificateNo ? (
                                <span>
                                  {zh ? '证书' : 'Cert'}: {j.certificateNo}
                                </span>
                              ) : null}
                              {j.validUntil ? (
                                <span>
                                  {zh ? '有效期至' : 'Valid'}: {j.validUntil}
                                </span>
                              ) : j.expectedReturnDate ? (
                                <span>
                                  {zh ? '预计回收' : 'ETA'}: {j.expectedReturnDate}
                                </span>
                              ) : null}
                              <span>
                                {zh ? '测量点' : 'Points'}: {j.points.length}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${
                              j.status === 'awaiting_review'
                                ? 'bg-[var(--brand)] text-white'
                                : 'bg-[var(--fill-button)] text-[var(--text)]'
                            }`}
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            {j.status === 'awaiting_review'
                              ? zh
                                ? '质量审核'
                                : 'Review'
                              : j.status === 'planned'
                                ? zh
                                  ? '送检/录数'
                                  : 'Dispatch'
                                : j.status === 'sent_out'
                                  ? zh
                                    ? '录入回证数据'
                                    : 'Enter Results'
                                  : zh
                                    ? '查看详情'
                                    : 'Inspect'}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>
            ) : null}

            {/* Tab 3: OOT Quarantine & Impact Assessments */}
            {tab === 'oot' ? (
              <section className="space-y-3">
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="divide-y divide-[var(--separator)]">
                    {assessments.length === 0 ? (
                      <div className="py-12 text-center text-xs text-[var(--text-3)]">
                        {t('emptyAssessments')}
                      </div>
                    ) : (
                      assessments.map((ia) => (
                        <div
                          key={ia.id}
                          onClick={() => setActiveAssessment(ia)}
                          className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors cal-hover-block"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                              <span className="font-mono text-[13px] font-semibold text-[var(--text)]">
                                {ia.assessmentNo}
                              </span>
                              <StatusBadge status={ia.status} prefix="ia_" />
                              <span className="font-mono text-xs text-[var(--text-2)]">
                                {ia.instrumentCode} · {ia.instrumentName}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--text-2)]">
                              {ia.initialFinding}
                            </p>
                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)] tabular-nums">
                              <span>
                                {zh ? '追溯区间' : 'Window'}: {ia.windowStart} →{' '}
                                {ia.windowEnd.slice(0, 10)}
                              </span>
                              <span>
                                {zh ? '受影响使用' : 'Affected Usages'}:{' '}
                                {ia.affectedUsageCount}
                              </span>
                              <span>
                                {zh ? '追加结论' : 'Conclusions'}:{' '}
                                {ia.conclusions.length}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                          >
                            {zh ? '处置 / 追加结论' : 'Manage'}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>
            ) : null}

            {/* Tab 4: Reminders, Overdue & Annual Audit Reports */}
            {tab === 'reports' ? (
              <section className="space-y-4">
                {/* Action strip */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-[var(--text-2)]">
                    {report
                      ? `${zh ? '统计年度' : 'Year'} ${report.year} · ${report.timezone} · ${zh ? '超差率' : 'OOT Rate'} ${report.ootRatePercent}% (${report.failedJobsCount}/${report.reviewedJobsCount})`
                      : ''}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRefreshReminders()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] cal-hover-block"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {t('scanReminders')}
                    </button>
                    {report?.csvDownloadUrl ? (
                      <button
                        type="button"
                        onClick={() =>
                          void downloadFileSafe(
                            report.csvDownloadUrl!,
                            `calibrate-audit-${report.year}.csv`,
                          )
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white cal-hover-primary"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {t('exportAudit')}
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* 30/7/1-day Reminders */}
                <div className="rounded-2xl bg-[var(--block)] p-4">
                  <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <BellRing className="h-4 w-4 text-[var(--warning-text)]" />
                    {zh
                      ? `30 / 7 / 1 天到期与逾期提醒（${dashboard?.reminders.length ?? 0}）`
                      : `30 / 7 / 1-Day & Overdue Reminders (${dashboard?.reminders.length ?? 0})`}
                  </h2>
                  {(dashboard?.reminders.length ?? 0) === 0 ? (
                    <p className="text-xs text-[var(--text-3)]">
                      {zh ? '当前无待处理到期提醒' : 'No active due reminders'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--separator)]">
                      {dashboard!.reminders.map((r) => (
                        <div
                          key={r.id}
                          onClick={() => setDetailId(r.instrumentId)}
                          className="flex cursor-pointer flex-wrap items-center justify-between gap-2 py-2.5 text-xs cal-hover-block"
                        >
                          <div className="flex items-center gap-2">
                            <StatusBadge
                              status={r.stage}
                              label={
                                r.stage === 'overdue'
                                  ? zh
                                    ? '已逾期'
                                    : 'Overdue'
                                  : r.stage
                              }
                            />
                            <span className="text-[var(--text)]">{r.message}</span>
                          </div>
                          <span className="text-[11px] text-[var(--text-3)]">
                            {r.department} · {r.ownerName}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Department & Type breakdown side by side */}
                {report ? (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                      <div className="px-4 py-3 text-xs font-semibold text-[var(--text)]">
                        {zh ? '按部门逾期与超差率统计' : 'By Department'}
                      </div>
                      <div className="min-w-0 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-y border-[var(--separator)] text-[var(--text-3)]">
                              <th className="py-2 pl-4 pr-2 whitespace-nowrap">
                                {zh ? '部门' : 'Department'}
                              </th>
                              <th className="py-2 px-2 whitespace-nowrap">
                                {zh ? '在用' : 'Active'}
                              </th>
                              <th className="py-2 px-2 whitespace-nowrap">
                                {zh ? '逾期' : 'Overdue'}
                              </th>
                              <th className="py-2 px-2 whitespace-nowrap">
                                {zh ? '隔离' : 'Quar.'}
                              </th>
                              <th className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                                {zh ? '超差率' : 'OOT %'}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--separator)]">
                            {report.byDepartment.map((d) => (
                              <tr key={d.department}>
                                <td className="py-2.5 pl-4 pr-2 font-medium">
                                  {d.department}
                                </td>
                                <td className="py-2.5 px-2 tabular-nums">
                                  {d.activeCount}
                                </td>
                                <td className="py-2.5 px-2 tabular-nums text-[var(--danger-text)]">
                                  {d.overdueCount}
                                </td>
                                <td className="py-2.5 px-2 tabular-nums text-[var(--warning-text)]">
                                  {d.quarantinedCount}
                                </td>
                                <td className="py-2.5 pl-2 pr-4 text-right tabular-nums">
                                  {d.ootRatePercent}%
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                      <div className="px-4 py-3 text-xs font-semibold text-[var(--text)]">
                        {zh ? '按设备类型统计' : 'By Instrument Type'}
                      </div>
                      <div className="min-w-0 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-y border-[var(--separator)] text-[var(--text-3)]">
                              <th className="py-2 pl-4 pr-2 whitespace-nowrap">
                                {zh ? '类型' : 'Type'}
                              </th>
                              <th className="py-2 px-2 whitespace-nowrap">
                                {zh ? '在用' : 'Active'}
                              </th>
                              <th className="py-2 px-2 whitespace-nowrap">
                                {zh ? '逾期' : 'Overdue'}
                              </th>
                              <th className="py-2 px-2 whitespace-nowrap">
                                {zh ? '隔离' : 'Quar.'}
                              </th>
                              <th className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                                {zh ? '超差率' : 'OOT %'}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--separator)]">
                            {report.byType.map((row) => (
                              <tr key={row.instrumentType}>
                                <td className="py-2.5 pl-4 pr-2 font-medium">
                                  {t(`type_${row.instrumentType}`)}
                                </td>
                                <td className="py-2.5 px-2 tabular-nums">
                                  {row.activeCount}
                                </td>
                                <td className="py-2.5 px-2 tabular-nums text-[var(--danger-text)]">
                                  {row.overdueCount}
                                </td>
                                <td className="py-2.5 px-2 tabular-nums text-[var(--warning-text)]">
                                  {row.quarantinedCount}
                                </td>
                                <td className="py-2.5 pl-2 pr-4 text-right tabular-nums">
                                  {row.ootRatePercent}%
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* Outbox & Append-only Audit Trail */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl bg-[var(--block)] p-4">
                    <h3 className="mb-2.5 text-xs font-semibold text-[var(--text)]">
                      {zh ? '本地 Outbox 事件队列' : 'Local Outbox Events'}
                    </h3>
                    <div className="divide-y divide-[var(--separator)] text-xs">
                      {outbox.slice(0, 6).map((ev) => (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between gap-2 py-2"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-mono text-[11px] font-medium">
                              {ev.eventType}
                            </div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {ev.aggregateId} · {ev.createdAt.slice(0, 16).replace('T', ' ')}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={ev.status} label={ev.status} />
                            {ev.status !== 'sent' && (me?.isAdmin || me?.isQuality) ? (
                              <button
                                type="button"
                                onClick={() => void handleRetryOutbox(ev.id)}
                                className="rounded-md bg-[var(--fill-button)] px-2 py-1 text-[11px] font-medium"
                              >
                                {zh ? '重试' : 'Retry'}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[var(--block)] p-4">
                    <h3 className="mb-2.5 text-xs font-semibold text-[var(--text)]">
                      {zh ? '追加式审计日志' : 'Append-Only Audit Trail'}
                    </h3>
                    <div className="divide-y divide-[var(--separator)] text-xs">
                      {auditLogs.slice(0, 6).map((log) => (
                        <div
                          key={log.id}
                          className="flex flex-wrap items-baseline justify-between gap-2 py-2"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-[var(--text)]">
                              {log.actorName}
                            </span>{' '}
                            <span className="font-mono text-[11px] text-[var(--text-2)]">
                              {log.action}
                            </span>
                          </div>
                          <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                            {log.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {report?.scopeNote ? (
                  <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{report.scopeNote}</span>
                  </p>
                ) : null}
              </section>
            ) : null}
          </div>
        )}
      </main>

      {/* Independent <Suspense> per lazy drawer (prevents unmounting underlying drawer) */}
      <Suspense fallback={null}>
        <InstrumentDetailDrawer
          open={detailId !== null}
          instrumentId={detailId}
          me={me}
          onClose={() => setDetailId(null)}
          onChanged={() => void loadAll()}
          onCreateJob={(inst) => {
            setActiveJob(null)
            setJobCreateInst(inst)
            setJobDrawerOpen(true)
          }}
          onOpenJob={(j) => {
            setJobCreateInst(null)
            setActiveJob(j)
            setJobDrawerOpen(true)
          }}
          onOpenLabel={(id) => setLabelInstrumentId(id)}
          onOpenImpact={(ia) => setActiveAssessment(ia)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CreateInstrumentDrawer
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onCreated={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CalibrationJobDrawer
          open={jobDrawerOpen}
          job={activeJob}
          createForInstrument={jobCreateInst}
          me={me}
          onClose={() => setJobDrawerOpen(false)}
          onChanged={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ImportCsvDrawer
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <LabelPrintDrawer
          open={labelInstrumentId !== null}
          instrumentId={labelInstrumentId}
          onClose={() => setLabelInstrumentId(null)}
          onPreviewScan={(code) => setScanCode(code)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ImpactAssessmentDrawer
          open={activeAssessment !== null}
          assessment={activeAssessment}
          me={me}
          onClose={() => setActiveAssessment(null)}
          onUpdated={(updated) => {
            setActiveAssessment(updated)
            void loadAll()
          }}
        />
      </Suspense>
    </div>
  )
}
