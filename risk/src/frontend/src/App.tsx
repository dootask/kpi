import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Grid2x2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
} from 'lucide-react'
import { api } from '@/lib/api'
import { hostConfirm, hostToast, initHostBridge, isHostEnvironment } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AcceptanceItem,
  AlertItem,
  AuditEventItem,
  ControlMetrics,
  ControlRunItem,
  DashboardData,
  HeatmapCell,
  HeatmapResponse,
  IndicatorItem,
  MatrixVersion,
  MeResponse,
  ResponseItem,
  ReviewTodoItem,
  RiskItem,
} from '@/lib/types'
import { AppSelect } from '@/components/AppSelect'
import {
  bandI18nKey,
  bandTone,
  categoryI18nKey,
  CountBadge,
  formatScaled,
  PrimaryButton,
  SecondaryButton,
  statusI18nKey,
  StatusPill,
  statusTone,
} from '@/components/CommonUI'

const RiskFormDrawer = lazy(() => import('@/components/RiskFormDrawer'))
const RiskDetailDrawer = lazy(() => import('@/components/RiskDetailDrawer'))
const AssessmentDrawer = lazy(() => import('@/components/AssessmentDrawer'))
const ControlDrawer = lazy(() => import('@/components/ControlDrawer'))
const KriDrawer = lazy(() => import('@/components/KriDrawer'))
const MatrixImportDrawer = lazy(() => import('@/components/MatrixImportDrawer'))

type MainTab = 'register' | 'heatmap' | 'controls' | 'kri' | 'responses'

function heatmapCellColor(band: string, hasItems: boolean): string {
  if (!hasItems) {
    switch (band) {
      case 'critical':
        return 'bg-[var(--danger-soft)]/55 text-[var(--danger-text)]'
      case 'high':
        return 'bg-[var(--danger-soft)]/35 text-[var(--danger-text)]'
      case 'medium':
        return 'bg-[var(--warning-soft)]/45 text-[var(--warning-text)]'
      default:
        return 'bg-[var(--primary-soft)]/40 text-[var(--primary-text)]'
    }
  }
  switch (band) {
    case 'critical':
      return 'bg-[var(--danger)] text-white'
    case 'high':
      return 'bg-[var(--danger-soft)] text-[var(--danger-text)] ring-1 ring-inset ring-[var(--danger)]/35'
    case 'medium':
      return 'bg-[var(--warning-soft)] text-[var(--warning-text)] ring-1 ring-inset ring-[var(--warning)]/40'
    default:
      return 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]/40'
  }
}

export default function App() {
  const { t, lang, setLang } = useI18n()
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [activeTab, setActiveTab] = useState<MainTab>('register')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')

  // Core data state
  const [me, setMe] = useState<MeResponse | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [risks, setRisks] = useState<RiskItem[]>([])
  const [heatmap, setHeatmap] = useState<HeatmapResponse | null>(null)
  const [controlRuns, setControlRuns] = useState<ControlRunItem[]>([])
  const [controlMetrics, setControlMetrics] = useState<ControlMetrics | null>(null)
  const [indicators, setIndicators] = useState<IndicatorItem[]>([])
  const [alerts, setAlerts] = useState<AlertItem[]>([])
  const [responses, setResponses] = useState<ResponseItem[]>([])
  const [acceptances, setAcceptances] = useState<AcceptanceItem[]>([])
  const [reviews, setReviews] = useState<ReviewTodoItem[]>([])
  const [matrices, setMatrices] = useState<MatrixVersion[]>([])
  const [auditEvents, setAuditEvents] = useState<AuditEventItem[]>([])

  // Register filters
  const [searchQ, setSearchQ] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [bandFilter, setBandFilter] = useState('all')
  const [catFilter, setCatFilter] = useState('all')
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // Heatmap drilldown
  const [selectedCell, setSelectedCell] = useState<{
    kind: 'inherent' | 'residual'
    cell: HeatmapCell
  } | null>(null)

  // Drawers (each lazy drawer rendered under its own independent Suspense)
  const [riskFormOpen, setRiskFormOpen] = useState(false)
  const [editingRisk, setEditingRisk] = useState<RiskItem | null>(null)

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailRiskId, setDetailRiskId] = useState<string | null>(null)

  const [assessOpen, setAssessOpen] = useState(false)
  const [assessRisk, setAssessRisk] = useState<RiskItem | null>(null)

  const [controlDrawerOpen, setControlDrawerOpen] = useState(false)
  const [controlMode, setControlMode] = useState<'create' | 'submit' | 'test'>('create')
  const [activeControlRun, setActiveControlRun] = useState<ControlRunItem | null>(null)

  const [kriDrawerOpen, setKriDrawerOpen] = useState(false)
  const [kriMode, setKriMode] = useState<'create' | 'observe'>('create')
  const [activeIndicator, setActiveIndicator] = useState<IndicatorItem | null>(null)

  const [matrixImportOpen, setMatrixImportOpen] = useState(false)
  const [matrixImportMode, setMatrixImportMode] = useState<'matrix' | 'import'>('matrix')

  useEffect(() => {
    const off = initHostBridge({
      onTheme: (next) => setTheme(next),
      onLang: (next) => setLang(next),
    })
    return off
  }, [setLang])

  // Bare '/' focuses search when not typing in an input (never hijack host Cmd/Ctrl+K)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      if (activeTab === 'register' && searchInputRef.current) {
        e.preventDefault()
        searchInputRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeTab])

  const loadAll = useCallback(async () => {
    if (!hasLoaded) setLoading(true)
    setErrorMsg('')
    try {
      const [
        meRes,
        dashRes,
        risksRes,
        hmRes,
        runsRes,
        indsRes,
        alertsRes,
        respsRes,
        accsRes,
        revsRes,
        mtxRes,
        audRes,
      ] = await Promise.all([
        api.getMe(),
        api.getDashboard(),
        api.listRisks(),
        api.getHeatmap(),
        api.listControlRuns(),
        api.listIndicators(),
        api.listAlerts(),
        api.listResponses(),
        api.listAcceptances(),
        api.listReviews(),
        api.listMatrices(),
        api.listAuditEvents(20),
      ])
      setMe(meRes)
      setDashboard(dashRes)
      setRisks(risksRes.items)
      setHeatmap(hmRes)
      setControlRuns(runsRes.items)
      setControlMetrics(runsRes.metrics)
      setIndicators(indsRes.items)
      setAlerts(alertsRes.items)
      setResponses(respsRes.items)
      setAcceptances(accsRes.items)
      setReviews(revsRes.items)
      setMatrices(mtxRes.items)
      setAuditEvents(audRes.items)
      setHasLoaded(true)
    } catch (err) {
      setErrorMsg((err as Error).message || 'Failed to load workspace')
    } finally {
      setLoading(false)
    }
  }, [hasLoaded])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const filteredRisks = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    return risks.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      if (catFilter !== 'all' && r.category !== catFilter) return false
      if (bandFilter !== 'all') {
        const rb = r.latestAssessment?.residualBand ?? 'unassessed'
        if (rb !== bandFilter) return false
      }
      if (q) {
        const hit =
          r.code.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          r.ownerName.toLowerCase().includes(q) ||
          r.aliases.some((a) => a.toLowerCase().includes(q))
        if (!hit) return false
      }
      return true
    })
  }, [risks, statusFilter, catFilter, bandFilter, searchQ])

  const hasActiveFilters =
    searchQ.trim() !== '' ||
    statusFilter !== 'all' ||
    bandFilter !== 'all' ||
    catFilter !== 'all'

  async function handleExportCsv() {
    try {
      const res = await api.createExport('risk_register')
      window.open(res.downloadUrl, '_blank', 'noopener,noreferrer')
      await hostToast(
        'success',
        lang === 'zh'
          ? `已生成清册导出（${res.rowCount} 条），开始下载`
          : `Export ready (${res.rowCount} rows)`,
      )
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  async function handlePublishMatrix(m: MatrixVersion) {
    const ok = await hostConfirm({
      title: lang === 'zh' ? '发布新矩阵版本' : 'Publish Matrix Version',
      content:
        lang === 'zh'
          ? `发布 ${m.code} v${m.versionNo}（生效日 ${m.effectiveDate}）？历史已批评估保持原等级不重算，跨版对比将提示口径变更。`
          : `Publish ${m.code} v${m.versionNo} effective ${m.effectiveDate}? Historical approved assessments will not be recalculated.`,
    })
    if (!ok) return
    try {
      await api.publishMatrix(m.id, m.version)
      await hostToast('success', lang === 'zh' ? '矩阵版本已发布生效' : 'Matrix published')
      await loadAll()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  async function handleSweepExpired() {
    try {
      const res = await api.sweepExpiredAcceptances()
      await hostToast(
        'info',
        lang === 'zh'
          ? `巡检完成（截至 ${res.asOfDate}）：新增失效 ${res.expiredCount} 条`
          : `Sweep completed (${res.asOfDate}): ${res.expiredCount} expired`,
      )
      await loadAll()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const activeAlertCount = alerts.filter(
    (a) => a.state === 'open' || a.state === 'acknowledged',
  ).length

  const tabs: Array<{ key: MainTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { key: 'register', label: t('tabRegister'), icon: <ShieldAlert className="size-3.5 shrink-0" /> },
    { key: 'heatmap', label: t('tabHeatmap'), icon: <Grid2x2 className="size-3.5 shrink-0" /> },
    { key: 'controls', label: t('tabControls'), icon: <ShieldCheck className="size-3.5 shrink-0" /> },
    {
      key: 'kri',
      label: t('tabKri'),
      icon: <Activity className="size-3.5 shrink-0" />,
      badge: activeAlertCount,
    },
    {
      key: 'responses',
      label: t('tabResponses'),
      icon: <SlidersHorizontal className="size-3.5 shrink-0" />,
    },
  ]

  function renderPrimaryCta() {
    if (activeTab === 'controls') {
      return (
        <PrimaryButton
          size="sm"
          className="!h-[var(--capsule-height,30px)] rounded-full px-3"
          onClick={() => {
            setControlMode('create')
            setActiveControlRun(null)
            setControlDrawerOpen(true)
          }}
        >
          <Plus className="size-3.5 shrink-0" />
          <span className="leading-none">{t('newControl')}</span>
        </PrimaryButton>
      )
    }
    if (activeTab === 'kri') {
      return (
        <PrimaryButton
          size="sm"
          className="!h-[var(--capsule-height,30px)] rounded-full px-3"
          onClick={() => {
            setKriMode('create')
            setActiveIndicator(null)
            setKriDrawerOpen(true)
          }}
        >
          <Plus className="size-3.5 shrink-0" />
          <span className="leading-none">{t('newKri')}</span>
        </PrimaryButton>
      )
    }
    if (activeTab === 'responses') {
      return (
        <PrimaryButton
          size="sm"
          className="!h-[var(--capsule-height,30px)] rounded-full px-3"
          onClick={() => {
            setMatrixImportMode('matrix')
            setMatrixImportOpen(true)
          }}
        >
          <Plus className="size-3.5 shrink-0" />
          <span className="leading-none">{t('newMatrix')}</span>
        </PrimaryButton>
      )
    }
    return (
      <PrimaryButton
        size="sm"
        className="!h-[var(--capsule-height,30px)] rounded-full px-3"
        onClick={() => {
          setEditingRisk(null)
          setRiskFormOpen(true)
        }}
      >
        <Plus className="size-3.5 shrink-0" />
        <span className="leading-none">{t('newRisk')}</span>
      </PrimaryButton>
    )
  }

  function renderHeatmapGrid(
    kind: 'inherent' | 'residual',
    title: string,
    cells: HeatmapCell[],
  ) {
    return (
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text)]">{title}</h3>
          <span className="text-[11px] text-[var(--text-3)]">
            {t('likelihoodAxis')} × {t('impactAxis')}
          </span>
        </div>
        <div className="min-w-0 overflow-x-auto">
          <div className="min-w-[290px]">
            <div className="grid grid-cols-[26px_repeat(5,minmax(0,1fr))] gap-1.5 text-center">
              {[5, 4, 3, 2, 1].map((l) => (
                <React.Fragment key={l}>
                  <div className="flex items-center justify-center text-[11px] font-medium text-[var(--text-3)] tabular-nums">
                    L{l}
                  </div>
                  {[1, 2, 3, 4, 5].map((i) => {
                    const cell = cells.find((c) => c.likelihood === l && c.impact === i)
                    if (!cell) return <div key={`${l}-${i}`} />
                    const isSel =
                      selectedCell?.kind === kind &&
                      selectedCell.cell.likelihood === l &&
                      selectedCell.cell.impact === i
                    const hasAccepted = cell.risks.some((r) => r.accepted)
                    return (
                      <button
                        key={`${l}-${i}`}
                        type="button"
                        onClick={() => setSelectedCell({ kind, cell })}
                        className={`relative flex min-h-[54px] flex-col items-center justify-center rounded-xl p-1.5 transition-all ${heatmapCellColor(
                          cell.band,
                          cell.count > 0,
                        )} ${isSel ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)]' : ''}`}
                      >
                        <span className="text-[10px] opacity-80 leading-none tabular-nums">
                          {cell.score}·{t(bandI18nKey(cell.band))}
                        </span>
                        <span className="mt-1 text-sm font-bold leading-none tabular-nums">
                          {cell.count > 0 ? cell.count : '·'}
                        </span>
                        {hasAccepted ? (
                          <span
                            title={t('acceptedTag')}
                            className="absolute right-1.5 top-1.5 size-2 rounded-full bg-[var(--warning)]"
                          />
                        ) : null}
                      </button>
                    )
                  })}
                </React.Fragment>
              ))}
              <div />
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={`ax-${i}`}
                  className="pt-1 text-[11px] font-medium text-[var(--text-3)] tabular-nums"
                >
                  I{i}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      {!isHostEnvironment() && <Toaster position="top-center" theme={theme} richColors />}

      {/* Transparent Header aligned to host capsule */}
      <header className="rk-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div
            className="flex size-7 shrink-0 items-center justify-center rounded-[8px]"
            style={{ backgroundColor: '#C45335' }}
          >
            <svg viewBox="0 0 128 128" className="size-4" aria-hidden="true">
              <path
                d="M64 22L28 36V64C28 86.5 43.5 104.2 64 111C84.5 104.2 100 86.5 100 64V36L64 22Z"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="11"
                strokeLinejoin="round"
              />
              <line
                x1="64"
                y1="45"
                x2="64"
                y2="71"
                stroke="#FFFFFF"
                strokeWidth="11"
                strokeLinecap="round"
              />
              <circle cx="64" cy="87" r="6" fill="#FFFFFF" />
            </svg>
          </div>
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appName')}
          </span>

          {/* Desktop concentric segmented Tabs */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden shrink-0 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((tb) => {
              const active = activeTab === tb.key
              return (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => setActiveTab(tb.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  {tb.icon}
                  <span className="leading-none">{tb.label}</span>
                  {tb.badge && tb.badge > 0 ? (
                    <CountBadge count={tb.badge} tone="danger" />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadAll()}
            aria-label={t('refresh')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-full bg-[var(--fill-button)] text-[var(--text-2)] hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)] transition-colors"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {renderPrimaryCta()}
        </div>
      </header>

      {/* Mobile primary Tabs bar */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="rk-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((tb) => {
            const active = activeTab === tb.key
            return (
              <button
                key={tb.key}
                type="button"
                onClick={() => setActiveTab(tb.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{tb.label}</span>
                {tb.badge && tb.badge > 0 ? (
                  <CountBadge count={tb.badge} tone="danger" />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Fluid Content Area */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {errorMsg ? (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
            <span>{errorMsg}</span>
            <SecondaryButton size="sm" onClick={() => void loadAll()}>
              {t('retry')}
            </SecondaryButton>
          </div>
        ) : null}

        {/* TAB 1: RISK REGISTER */}
        {activeTab === 'register' && (
          <div className="space-y-4">
            {/* 4 KPI cards */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <div className="rk-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="text-xs text-[var(--text-2)]">{t('kpiActiveRisks')}</div>
                <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
                  {dashboard?.activeRiskCount ?? risks.length}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {dashboard?.orgName || '澄川食品'} ·{' '}
                  {me?.user.domainId === '*'
                    ? t('allDomains')
                    : me?.user.domainId === 'finance'
                      ? t('financeDomain')
                      : t('supplyChainDomain')}
                </div>
              </div>

              <div className="rk-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="text-xs text-[var(--text-2)]">{t('kpiHighCritical')}</div>
                <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--danger-text)]">
                  {dashboard?.highCriticalCount ?? 0}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiAcceptedNote')}: {dashboard?.acceptedRiskCount ?? 0}
                </div>
              </div>

              <div className="rk-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="text-xs text-[var(--text-2)]">{t('kpiControlRate')}</div>
                <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                  {controlMetrics
                    ? `${controlMetrics.passedRuns}/${controlMetrics.totalRuns}`
                    : '0/0'}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiMissingNote')}: {controlMetrics?.missingEvidenceCount ?? 0} ·{' '}
                  {t('kpiFailedNote')}: {controlMetrics?.failedTestCount ?? 0}
                </div>
              </div>

              <div className="rk-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="text-xs text-[var(--text-2)]">{t('kpiActiveAlerts')}</div>
                <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--warning-text)]">
                  {dashboard?.activeAlertCount ?? activeAlertCount}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiPendingReview')}: {dashboard?.pendingReviewCount ?? 0}
                </div>
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <div className="relative w-full md:w-auto md:min-w-0 md:flex-1 md:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    ref={searchInputRef}
                    className="rk-input with-icon"
                    placeholder={t('searchPlaceholder')}
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                  />
                </div>
                <AppSelect
                  variant="pill"
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={[
                    { value: 'all', label: t('allStatuses') },
                    { value: 'draft', label: t('stDraft') },
                    { value: 'active', label: t('stActive') },
                    { value: 'monitoring', label: t('stMonitoring') },
                    { value: 'closed', label: t('stClosed') },
                    { value: 'merged', label: t('stMerged') },
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={bandFilter}
                  onValueChange={setBandFilter}
                  options={[
                    { value: 'all', label: t('allBands') },
                    { value: 'critical', label: t('bandCritical') },
                    { value: 'high', label: t('bandHigh') },
                    { value: 'medium', label: t('bandMedium') },
                    { value: 'low', label: t('bandLow') },
                    { value: 'unassessed', label: t('bandUnassessed') },
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={catFilter}
                  onValueChange={setCatFilter}
                  options={[
                    { value: 'all', label: t('allCategories') },
                    { value: 'supply_chain', label: t('catSupplyChain') },
                    { value: 'operational', label: t('catOperational') },
                    { value: 'compliance', label: t('catCompliance') },
                    { value: 'financial', label: t('catFinancial') },
                  ]}
                />
                {hasActiveFilters && (
                  <SecondaryButton
                    size="sm"
                    onClick={() => {
                      setSearchQ('')
                      setStatusFilter('all')
                      setBandFilter('all')
                      setCatFilter('all')
                    }}
                  >
                    {t('resetFilters')}
                  </SecondaryButton>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <SecondaryButton
                  onClick={() => {
                    setMatrixImportMode('import')
                    setMatrixImportOpen(true)
                  }}
                >
                  <FileSpreadsheet className="size-3.5" />
                  {t('importCsv')}
                </SecondaryButton>
                <SecondaryButton onClick={handleExportCsv}>
                  <Download className="size-3.5" />
                  {t('exportCsv')}
                </SecondaryButton>
              </div>
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              {filteredRisks.length === 0 ? (
                <div className="py-14 text-center text-xs text-[var(--text-3)]">
                  {t('emptyRisks')}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                        <th className="whitespace-nowrap py-3 pl-4 pr-2.5">{t('code')}</th>
                        <th className="whitespace-nowrap px-2.5 py-3">{t('title')}</th>
                        <th className="whitespace-nowrap px-2.5 py-3">{t('category')}</th>
                        <th className="whitespace-nowrap px-2.5 py-3">{t('owner')}</th>
                        <th className="whitespace-nowrap px-2.5 py-3">{t('inherentScore')}</th>
                        <th className="whitespace-nowrap px-2.5 py-3">{t('residualScore')}</th>
                        <th className="whitespace-nowrap px-2.5 py-3">{t('status')}</th>
                        <th className="whitespace-nowrap py-3 pl-2.5 pr-4 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {filteredRisks.map((r) => (
                        <tr
                          key={r.id}
                          onClick={() => {
                            setDetailRiskId(r.id)
                            setDetailOpen(true)
                          }}
                          className="rk-hover-block cursor-pointer transition-colors"
                        >
                          <td className="whitespace-nowrap py-3.5 pl-4 pr-2.5 font-mono text-xs font-semibold text-[var(--text)]">
                            <div>{r.code}</div>
                            {r.aliases.length > 0 && (
                              <div className="text-[10px] font-normal text-[var(--text-3)]">
                                ↳ {r.aliases.join(', ')}
                              </div>
                            )}
                          </td>
                          <td className="max-w-[200px] xl:max-w-sm px-2.5 py-3.5">
                            <div className="truncate font-medium text-[var(--text)]">{r.title}</div>
                            <div className="truncate text-xs text-[var(--text-3)]">{r.eventDesc}</div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3.5 text-xs text-[var(--text-2)]">
                            {t(categoryI18nKey(r.category))}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3.5 text-xs text-[var(--text-2)]">
                            {r.ownerName || '—'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3.5 tabular-nums">
                            {r.latestAssessment ? (
                              <StatusPill
                                label={`${r.latestAssessment.inherentScore} · ${t(bandI18nKey(r.latestAssessment.inherentBand))}`}
                                tone={bandTone(r.latestAssessment.inherentBand)}
                              />
                            ) : (
                              <StatusPill label={t('bandUnassessed')} />
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3.5 tabular-nums">
                            <div className="flex items-center gap-1.5">
                              {r.latestAssessment ? (
                                <StatusPill
                                  label={`${r.latestAssessment.residualScore} · ${t(bandI18nKey(r.latestAssessment.residualBand))}`}
                                  tone={bandTone(r.latestAssessment.residualBand)}
                                />
                              ) : (
                                <StatusPill label={t('bandUnassessed')} />
                              )}
                              {r.activeAcceptance && (
                                <StatusPill label={t('kpiAcceptedNote')} tone="warning" />
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3.5">
                            <StatusPill
                              label={t(statusI18nKey(r.status))}
                              tone={statusTone(r.status)}
                            />
                          </td>
                          <td
                            className="whitespace-nowrap py-3.5 pl-2.5 pr-4 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1.5">
                              {r.status !== 'merged' && r.status !== 'draft' && (
                                <SecondaryButton
                                  size="sm"
                                  onClick={() => {
                                    setAssessRisk(r)
                                    setAssessOpen(true)
                                  }}
                                >
                                  {t('assess')}
                                </SecondaryButton>
                              )}
                              <SecondaryButton
                                size="sm"
                                onClick={() => {
                                  setDetailRiskId(r.id)
                                  setDetailOpen(true)
                                }}
                              >
                                {t('detail')}
                              </SecondaryButton>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Mobile Cards */}
            <div className="space-y-2.5 md:hidden">
              {filteredRisks.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                  {t('emptyRisks')}
                </div>
              ) : (
                filteredRisks.map((r) => (
                  <div
                    key={r.id}
                    onClick={() => {
                      setDetailRiskId(r.id)
                      setDetailOpen(true)
                    }}
                    className="rk-card-hover cursor-pointer space-y-2.5 rounded-2xl bg-[var(--block)] p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-semibold text-[var(--text-2)]">
                          {r.code}
                        </div>
                        <div className="mt-0.5 text-sm font-semibold text-[var(--text)]">
                          {r.title}
                        </div>
                      </div>
                      <StatusPill
                        label={t(statusI18nKey(r.status))}
                        tone={statusTone(r.status)}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {r.latestAssessment ? (
                        <>
                          <StatusPill
                            label={`${t('inherent')} ${r.latestAssessment.inherentScore}`}
                            tone={bandTone(r.latestAssessment.inherentBand)}
                          />
                          <StatusPill
                            label={`${t('residual')} ${r.latestAssessment.residualScore}`}
                            tone={bandTone(r.latestAssessment.residualBand)}
                          />
                        </>
                      ) : (
                        <StatusPill label={t('bandUnassessed')} />
                      )}
                      {r.activeAcceptance && (
                        <StatusPill label={t('kpiAcceptedNote')} tone="warning" />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                      <span>{t(categoryI18nKey(r.category))}</span>
                      <span>{r.ownerName || '—'}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB 2: DUAL HEATMAP */}
        {activeTab === 'heatmap' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[var(--text)]">
                  {heatmap?.matrix
                    ? `${heatmap.matrix.code} v${heatmap.matrix.versionNo} · ${heatmap.matrix.name}`
                    : t('dualHeatmap')}
                </span>
                <span className="text-[var(--text-3)]">
                  as_of: {heatmap?.as_of?.slice(0, 19).replace('T', ' ') || '-'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-2)]">
                  <span className="size-2 rounded-full bg-[var(--warning)]" />
                  {t('acceptedTag')}
                </span>
              </div>
            </div>

            {heatmap?.methodologyChanged && (
              <div className="flex items-start gap-2 rounded-2xl bg-[var(--warning-soft)] px-4 py-3 text-xs text-[var(--warning-text)]">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{t('methodologyChangedBanner')}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {renderHeatmapGrid(
                'inherent',
                t('inherent'),
                heatmap?.inherentCells ?? [],
              )}
              {renderHeatmapGrid(
                'residual',
                t('residual'),
                heatmap?.residualCells ?? [],
              )}
            </div>

            {/* Cell Drilldown */}
            {selectedCell && (
              <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-[var(--text)]">
                    {selectedCell.kind === 'inherent' ? t('inherent') : t('residual')} · L
                    {selectedCell.cell.likelihood} × I{selectedCell.cell.impact} ={' '}
                    {selectedCell.cell.score} ({t(bandI18nKey(selectedCell.cell.band))})
                  </div>
                  <SecondaryButton size="sm" onClick={() => setSelectedCell(null)}>
                    {t('close')}
                  </SecondaryButton>
                </div>
                {selectedCell.cell.risks.length === 0 ? (
                  <div className="text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '该分格当前无构成风险' : 'No risks in this cell'}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {selectedCell.cell.risks.map((entry) => (
                      <div
                        key={entry.id}
                        onClick={() => {
                          setDetailRiskId(entry.id)
                          setDetailOpen(true)
                        }}
                        className="rk-hover-block flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-[var(--text)]">
                            {entry.code}
                          </span>{' '}
                          <span className="text-[var(--text)]">{entry.title}</span>
                          <span className="ml-2 text-[11px] text-[var(--text-3)]">
                            {entry.period} · v{entry.matrixVersionNo}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <StatusPill
                            label={`${entry.score} · ${t(bandI18nKey(entry.band))}`}
                            tone={bandTone(entry.band)}
                          />
                          {entry.accepted && (
                            <StatusPill
                              label={`${t('kpiAcceptedNote')} → ${entry.acceptanceExpiresOn}`}
                              tone="warning"
                            />
                          )}
                          {entry.methodologyChanged && (
                            <StatusPill
                              label={lang === 'zh' ? '口径变更' : 'Shifted'}
                              tone="info"
                            />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Unassessed Risks Group */}
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {t('unassessedGroup')} ({heatmap?.unassessedRisks.length ?? 0})
                </h3>
              </div>
              {(heatmap?.unassessedRisks.length ?? 0) === 0 ? (
                <div className="text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '所有有效风险均已完成评估入图' : 'All active risks have approved assessments'}
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {heatmap?.unassessedRisks.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setDetailRiskId(u.id)
                        setDetailOpen(true)
                      }}
                      className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-left text-xs hover:bg-[var(--fill)]"
                    >
                      <span className="font-mono font-semibold text-[var(--text)]">{u.code}</span>{' '}
                      <span className="text-[var(--text-2)]">{u.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: CONTROL EXECUTION */}
        {activeTab === 'controls' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] p-4">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[var(--text)]">
                  {t('kpiControlRate')}:{' '}
                  <span className="tabular-nums text-[var(--primary-text)]">
                    {controlMetrics
                      ? `${controlMetrics.passedRuns}/${controlMetrics.totalRuns} (${(controlMetrics.completionRateBp / 100).toFixed(0)}%)`
                      : '0/0'}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-3)]">{t('singleDenominatorHint')}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill
                  label={`${t('stPassed')} ${controlMetrics?.passedRuns ?? 0}`}
                  tone="success"
                />
                <StatusPill
                  label={`${t('kpiMissingNote')} ${controlMetrics?.missingEvidenceCount ?? 0}`}
                  tone="warning"
                />
                <StatusPill
                  label={`${t('kpiFailedNote')} ${controlMetrics?.failedTestCount ?? 0}`}
                  tone="danger"
                />
              </div>
            </div>

            {controlRuns.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                {t('emptyControls')}
              </div>
            ) : (
              <div className="space-y-2.5">
                {controlRuns.map((run) => (
                  <div
                    key={run.id}
                    className="rk-card-hover flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4 md:flex-row md:items-center"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--text)]">
                          {run.controlCode}
                        </span>
                        <span className="text-sm font-semibold text-[var(--text)]">
                          {run.controlTitle}
                        </span>
                        <StatusPill
                          label={t(statusI18nKey(run.status))}
                          tone={statusTone(run.status)}
                        />
                        {run.overdue && (
                          <StatusPill
                            label={lang === 'zh' ? '已逾期' : 'Overdue'}
                            tone="danger"
                          />
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-3)]">
                        <span>
                          {lang === 'zh' ? '周期' : 'Period'}: {run.period}
                        </span>
                        <span>
                          {lang === 'zh' ? '截止' : 'Due'}: {run.dueDate}
                        </span>
                        <span>
                          {lang === 'zh' ? '执行人' : 'Executor'}: {run.ownerName}
                        </span>
                        <span>
                          {lang === 'zh' ? '覆盖风险（单计分母）' : 'Covered Risks'}:{' '}
                          <strong className="text-[var(--text-2)]">
                            {run.linkedRiskCodes.join(', ') || '—'}
                          </strong>
                        </span>
                      </div>
                      {run.notes && (
                        <div className="text-xs text-[var(--text-2)]">{run.notes}</div>
                      )}
                      {run.testerName && (
                        <div className="text-[11px] text-[var(--text-3)]">
                          {lang === 'zh' ? '独立测试人：' : 'Independent Tester: '}
                          {run.testerName} — {run.testReason}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {(run.status === 'pending' || run.status === 'failed') && (
                        <PrimaryButton
                          size="sm"
                          onClick={() => {
                            setControlMode('submit')
                            setActiveControlRun(run)
                            setControlDrawerOpen(true)
                          }}
                        >
                          <Upload className="size-3.5" />
                          {lang === 'zh' ? '提交证据' : 'Submit Evidence'}
                        </PrimaryButton>
                      )}
                      {run.status === 'submitted' && (
                        <PrimaryButton
                          size="sm"
                          onClick={() => {
                            setControlMode('test')
                            setActiveControlRun(run)
                            setControlDrawerOpen(true)
                          }}
                        >
                          <CheckCircle2 className="size-3.5" />
                          {lang === 'zh' ? '独立测试' : 'Test Control'}
                        </PrimaryButton>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: KRI & ALERTS */}
        {activeTab === 'kri' && (
          <div className="space-y-4">
            {/* Active Alerts Section */}
            <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BellRing className="size-4 text-[var(--danger-text)]" />
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {lang === 'zh' ? 'KRI 预警段（Episode）' : 'KRI Alert Episodes'}
                  </h3>
                </div>
                <span className="text-[11px] text-[var(--text-3)]">
                  {t('ackNotRecoverNote')}
                </span>
              </div>

              {alerts.length === 0 ? (
                <div className="py-4 text-center text-xs text-[var(--text-3)]">
                  {t('emptyAlerts')}
                </div>
              ) : (
                <div className="space-y-2">
                  {alerts.map((al) => (
                    <div
                      key={al.id}
                      className="flex flex-col justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs md:flex-row md:items-center"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-[var(--text)]">
                            {al.indicatorCode}
                          </span>
                          <span className="font-medium text-[var(--text)]">
                            {al.indicatorName}
                          </span>
                          <StatusPill
                            label={`Ep.#${al.episodeNo} · ${t(statusI18nKey(al.state))}`}
                            tone={statusTone(al.state)}
                          />
                          {al.dataMissing && (
                            <StatusPill
                              label={lang === 'zh' ? '最新期缺数（不误恢复）' : 'Latest Missing (Holding)'}
                              tone="warning"
                            />
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {lang === 'zh' ? '触发期' : 'Opened'}: {al.openedPeriod} ·{' '}
                          {lang === 'zh' ? '阈值版本' : 'Threshold'} v{al.thresholdVersion}
                          {al.closedPeriod
                            ? ` · ${lang === 'zh' ? '恢复关闭期' : 'Closed'}: ${al.closedPeriod}`
                            : ''}
                          {al.acknowledgedByName
                            ? ` · ${lang === 'zh' ? '确认人' : 'Ack'}: ${al.acknowledgedByName}`
                            : ''}
                        </div>
                      </div>
                      {al.state === 'open' && (
                        <SecondaryButton
                          size="sm"
                          onClick={async () => {
                            try {
                              await api.acknowledgeAlert(
                                al.id,
                                lang === 'zh' ? '已知晓超限，持续跟踪恢复' : 'Acknowledged',
                              )
                              await hostToast(
                                'info',
                                lang === 'zh'
                                  ? '警报已确认（未恢复，待指标低于恢复阈值自动关闭）'
                                  : 'Alert acknowledged',
                              )
                              await loadAll()
                            } catch (err) {
                              await hostToast('error', (err as Error).message)
                            }
                          }}
                        >
                          {lang === 'zh' ? '确认已知晓' : 'Acknowledge'}
                        </SecondaryButton>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Indicators List */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {indicators.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)] lg:col-span-2">
                  {t('emptyKri')}
                </div>
              ) : (
                indicators.map((ind) => {
                  const obs = ind.latestObservation
                  const isMissing =
                    obs?.quality === 'missing' || obs?.quality === 'unknown'
                  return (
                    <div
                      key={ind.id}
                      className="rk-card-hover flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-mono text-xs text-[var(--text-3)]">
                              {ind.code} · v{ind.thresholdVersion}
                            </div>
                            <div className="text-sm font-semibold text-[var(--text)]">
                              {ind.name}
                            </div>
                          </div>
                          {ind.activeAlert ? (
                            <StatusPill
                              label={t(statusI18nKey(ind.activeAlert.state))}
                              tone="danger"
                            />
                          ) : (
                            <StatusPill
                              label={lang === 'zh' ? '正常' : 'Normal'}
                              tone="success"
                            />
                          )}
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                          <span>
                            {lang === 'zh' ? '报警阈值' : 'Limit'}: &gt;{' '}
                            {formatScaled(ind.upperLimitScaled, ind.unit)} ({ind.consecutivePeriods}{' '}
                            {lang === 'zh' ? '期连续' : 'periods'})
                          </span>
                          <span>
                            {lang === 'zh' ? '恢复阈值' : 'Recover'}: &lt;{' '}
                            {formatScaled(ind.recoveryLimitScaled, ind.unit)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs">
                          <span className="text-[var(--text-3)]">
                            {lang === 'zh' ? '最新观察' : 'Latest'} ({obs?.period || '—'})
                          </span>
                          {obs ? (
                            isMissing ? (
                              <StatusPill
                                label={
                                  obs.quality === 'missing'
                                    ? `${t('missingQuality')} (≠ 0)`
                                    : t('unknownQuality')
                                }
                                tone="warning"
                              />
                            ) : (
                              <span className="font-semibold tabular-nums text-[var(--text)]">
                                {formatScaled(obs.valueScaled, ind.unit)}
                              </span>
                            )
                          ) : (
                            <StatusPill label={t('unknownQuality')} />
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {lang === 'zh' ? '关联风险：' : 'Linked Risks: '}
                          {ind.linkedRiskCodes.join(', ') || '—'}
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <PrimaryButton
                          size="sm"
                          onClick={() => {
                            setKriMode('observe')
                            setActiveIndicator(ind)
                            setKriDrawerOpen(true)
                          }}
                        >
                          {lang === 'zh' ? '录入观察值 / 历史' : 'Record Observation'}
                        </PrimaryButton>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 5: RESPONSES, ACCEPTANCES, MATRICES & AUDIT */}
        {activeTab === 'responses' && (
          <div className="space-y-4">
            {/* Risk Matrices */}
            <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {lang === 'zh' ? '版本化 5×5 风险矩阵' : 'Versioned 5×5 Risk Matrices'}
                </h3>
                <SecondaryButton
                  size="sm"
                  onClick={() => {
                    setMatrixImportMode('matrix')
                    setMatrixImportOpen(true)
                  }}
                >
                  <Plus className="size-3.5" />
                  {t('newMatrix')}
                </SecondaryButton>
              </div>
              <div className="space-y-2">
                {matrices.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-col justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs md:flex-row md:items-center"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-[var(--text)]">
                          {m.code} v{m.versionNo}
                        </span>
                        <span className="font-medium text-[var(--text)]">{m.name}</span>
                        <StatusPill
                          label={t(statusI18nKey(m.status))}
                          tone={statusTone(m.status)}
                        />
                      </div>
                      <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                        {lang === 'zh' ? '生效日' : 'Effective'}: {m.effectiveDate} ·{' '}
                        {lang === 'zh' ? '低' : 'L'}≤{m.lowMax} / {lang === 'zh' ? '中' : 'M'}≤
                        {m.mediumMax} / {lang === 'zh' ? '高' : 'H'}≤{m.highMax} /{' '}
                        {lang === 'zh' ? '极高' : 'C'}≤25 · agg={m.aggregation}
                      </div>
                    </div>
                    {m.status === 'draft' && (
                      <PrimaryButton size="sm" onClick={() => handlePublishMatrix(m)}>
                        {lang === 'zh' ? '发布生效' : 'Publish'}
                      </PrimaryButton>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Risk Acceptances & Review Todos */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {lang === 'zh' ? '限时风险接受台账' : 'Time-Boxed Risk Acceptances'}
                  </h3>
                  <SecondaryButton size="sm" onClick={handleSweepExpired}>
                    {t('sweepExpired')}
                  </SecondaryButton>
                </div>
                {acceptances.length === 0 ? (
                  <div className="py-4 text-center text-xs text-[var(--text-3)]">
                    {t('emptyAcceptances')}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {acceptances.map((ac) => (
                      <div
                        key={ac.id}
                        className="space-y-1 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text)]">
                            {ac.riskCode} · {ac.riskTitle}
                          </span>
                          <StatusPill
                            label={t(statusI18nKey(ac.status))}
                            tone={statusTone(ac.status)}
                          />
                        </div>
                        <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                          {lang === 'zh' ? '原分不变' : 'Score'}: {ac.assessmentScore} ·{' '}
                          {lang === 'zh' ? '失效日' : 'Expires'}: {ac.expiresOn} ·{' '}
                          {ac.approverName}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {reviews.length > 0 && (
                  <div className="pt-2 space-y-1.5">
                    <div className="text-xs font-semibold text-[var(--warning-text)]">
                      {lang === 'zh' ? '到期复评待办（防重单条）' : 'Expiry Re-Assessment Todos'}
                    </div>
                    {reviews.map((rv) => (
                      <div
                        key={rv.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]"
                      >
                        <span>
                          {rv.riskCode} · {rv.outcome}
                        </span>
                        <span className="tabular-nums">{rv.dueDate}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Responses */}
              <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {lang === 'zh' ? '风险应对措施跟踪' : 'Response Actions'}
                </h3>
                {responses.length === 0 ? (
                  <div className="py-4 text-center text-xs text-[var(--text-3)]">
                    {t('emptyResponses')}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {responses.map((rp) => (
                      <div
                        key={rp.id}
                        onClick={() => {
                          setDetailRiskId(rp.riskId)
                          setDetailOpen(true)
                        }}
                        className="rk-hover-block cursor-pointer space-y-1 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text)]">
                            {rp.riskCode} · [{rp.type.toUpperCase()}] {rp.title}
                          </span>
                          <StatusPill
                            label={t(statusI18nKey(rp.status))}
                            tone={statusTone(rp.status)}
                          />
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {rp.ownerName} · {lang === 'zh' ? '截止' : 'Due'} {rp.dueDate}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Append-only Audit Trail */}
            <div className="space-y-2 rounded-2xl bg-[var(--block)] p-4">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {lang === 'zh' ? '不可篡改审计追踪（近期）' : 'Recent Audit Trail'}
              </h3>
              <div className="space-y-1.5">
                {auditEvents.slice(0, 8).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--text)]">{ev.actorName || 'system'}</span>{' '}
                      <span className="font-mono text-[11px] text-[var(--primary-text)]">
                        {ev.entityType}.{ev.action}
                      </span>{' '}
                      <span className="text-[var(--text-2)]">{ev.reason}</span>
                    </div>
                    <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                      {ev.createdAt.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Each lazy drawer has its own independent <Suspense> (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <RiskFormDrawer
          open={riskFormOpen}
          editingRisk={editingRisk}
          defaultDomain={me?.user.domainId || 'supply_chain'}
          defaultOwnerId={me?.user.userid || 2001}
          defaultOwnerName={me?.user.nickname || '许岚'}
          onClose={() => setRiskFormOpen(false)}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RiskDetailDrawer
          open={detailOpen}
          riskId={detailRiskId}
          allRisks={risks}
          me={me?.user ?? null}
          onClose={() => setDetailOpen(false)}
          onOpenAssess={(rk) => {
            setAssessRisk(rk)
            setAssessOpen(true)
          }}
          onEditDraft={(rk) => {
            setEditingRisk(rk)
            setRiskFormOpen(true)
          }}
          onChanged={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <AssessmentDrawer
          open={assessOpen}
          risk={assessRisk}
          onClose={() => setAssessOpen(false)}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ControlDrawer
          open={controlDrawerOpen}
          mode={controlMode}
          run={activeControlRun}
          risks={risks}
          onClose={() => setControlDrawerOpen(false)}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <KriDrawer
          open={kriDrawerOpen}
          mode={kriMode}
          indicator={activeIndicator}
          risks={risks}
          onClose={() => setKriDrawerOpen(false)}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <MatrixImportDrawer
          open={matrixImportOpen}
          mode={matrixImportMode}
          onClose={() => setMatrixImportOpen(false)}
          onSaved={() => void loadAll()}
        />
      </Suspense>
    </div>
  )
}
