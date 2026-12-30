import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Play,
  Plus,
  Search,
  Settings,
  ShieldCheck,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { api } from '@/lib/api'
import { hostConfirm, hostToast, initHostBridge } from '@/lib/dootask'
import { I18nProvider, type Lang, useI18n } from '@/lib/i18n'
import type {
  AckRequirement,
  DashboardResponse,
  DeviationItem,
  HandoffItem,
  MeResponse,
  ProcedureItem,
  RunItem,
  RunSchedule,
} from '@/lib/types'
import { AppSelect } from '@/components/AppSelect'
import {
  CountBadge,
  PrimaryButton,
  SecondaryButton,
  StatusPill,
  roleLabel,
  statusI18nKey,
  statusTone,
} from '@/components/CommonUI'

// Each lazy drawer is wrapped in its own independent <Suspense> (UI_GUIDELINES §4.3)
const VersionEditorDrawer = React.lazy(
  () => import('@/components/VersionEditorDrawer'),
)
const RunExecutionDrawer = React.lazy(
  () => import('@/components/RunExecutionDrawer'),
)
const CreateProcedureDrawer = React.lazy(
  () => import('@/components/CreateProcedureDrawer'),
)
const RoleSettingsDrawer = React.lazy(
  () => import('@/components/RoleSettingsDrawer'),
)

type TabKey = 'library' | 'acks' | 'runs' | 'exceptions' | 'metrics'

function SopLogoMark() {
  return (
    <div
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
      style={{ backgroundColor: '#2A7B6F' }}
    >
      <svg viewBox="0 0 128 128" className="h-5 w-5" aria-hidden="true">
        <rect
          x="30"
          y="24"
          width="68"
          height="82"
          rx="10"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="8"
          strokeLinejoin="round"
        />
        <path
          d="M48 24V18C48 15.8 49.8 14 52 14H76C78.2 14 80 15.8 80 18V24"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <path
          d="M44 52L50 58L61 47"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          x1="70"
          y1="53"
          x2="84"
          y2="53"
          stroke="#FFFFFF"
          strokeWidth="7.5"
          strokeLinecap="round"
        />
        <path
          d="M44 76L50 82L61 71"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          x1="70"
          y1="77"
          x2="84"
          y2="77"
          stroke="#FFFFFF"
          strokeWidth="7.5"
          strokeLinecap="round"
        />
      </svg>
    </div>
  )
}

function SopWorkspace({ theme }: { theme: 'light' | 'dark' }) {
  const { lang, t } = useI18n()
  const [tab, setTab] = useState<TabKey>('library')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null)
  const [procedures, setProcedures] = useState<ProcedureItem[]>([])
  const [acks, setAcks] = useState<AckRequirement[]>([])
  const [runs, setRuns] = useState<RunItem[]>([])
  const [schedules, setSchedules] = useState<RunSchedule[]>([])
  const [deviations, setDeviations] = useState<DeviationItem[]>([])
  const [handoffs, setHandoffs] = useState<HandoffItem[]>([])

  // Filters
  const [searchText, setSearchText] = useState('')
  const [ackScope, setAckScope] = useState<'mine' | 'all'>('all')
  const [runStatusFilter, setRunStatusFilter] = useState('all')
  const [siteFilter, setSiteFilter] = useState('all')
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // Drawers state
  const [versionDrawerId, setVersionDrawerId] = useState<string | null>(null)
  const [versionDrawerOpen, setVersionDrawerOpen] = useState(false)

  const [runDrawerId, setRunDrawerId] = useState<string | null>(null)
  const [runDrawerOpen, setRunDrawerOpen] = useState(false)

  const [createMode, setCreateMode] = useState<'procedure' | 'run' | 'schedule'>('procedure')
  const [createDefaultVersionId, setCreateDefaultVersionId] = useState<string | undefined>(undefined)
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const deepLinkConsumedRef = useRef(false)

  // Bare '/' shortcut focuses in-app search (NEVER hijack Cmd/Ctrl+K!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      e.preventDefault()
      searchInputRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const loadWorkspace = useCallback(async () => {
    try {
      // Authenticate & warm server AuthStore cache first before parallel fan-out
      const meRes = await api.getMe()
      setMe(meRes)
      const [dashRes, procRes, ackRes, runRes, schedRes, devRes, hoRes] =
        await Promise.all([
          api.getDashboard(),
          api.listProcedures(),
          api.listAcks({ scope: ackScope, status: 'all' }),
          api.listRuns(),
          api.listSchedules(),
          api.listDeviations(),
          api.listHandoffs(),
        ])
      setDashboard(dashRes)
      setProcedures(procRes.items)
      setAcks(ackRes.items)
      setRuns(runRes.items)
      setSchedules(schedRes.items)
      setDeviations(devRes.items)
      setHandoffs(hoRes.items)
      setHasLoaded(true)
    } catch (e) {
      if (!hasLoaded) setHasLoaded(true)
      await hostToast('error', (e as Error).message)
    }
  }, [ackScope, hasLoaded])

  useEffect(() => {
    void loadWorkspace()
  }, [loadWorkspace])

  // Consume federated search / deep-link query params after initial data load
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumedRef.current || typeof window === 'undefined') {
      return
    }
    deepLinkConsumedRef.current = true
    const url = new URL(window.location.href)
    const params = url.searchParams
    const rawTab = params.get('tab')
    const runId = params.get('run_id') || params.get('runId')
    const versionId = params.get('version_id') || params.get('versionId')
    const procedureId = params.get('procedure_id') || params.get('procedureId')

    let consumed = false
    if (
      rawTab === 'library' ||
      rawTab === 'acks' ||
      rawTab === 'runs' ||
      rawTab === 'exceptions' ||
      rawTab === 'metrics'
    ) {
      setTab(rawTab)
      consumed = true
    }

    if (runId) {
      setTab('runs')
      setRunDrawerId(runId)
      setRunDrawerOpen(true)
      consumed = true
    } else if (versionId) {
      setTab('library')
      setVersionDrawerId(versionId)
      setVersionDrawerOpen(true)
      consumed = true
    } else if (procedureId) {
      const targetProc = procedures.find((p) => p.id === procedureId)
      const vid = targetProc?.currentVersionId || targetProc?.latestVersionId
      if (vid) {
        setTab('library')
        setVersionDrawerId(vid)
        setVersionDrawerOpen(true)
      }
      consumed = true
    }

    if (consumed) {
      for (const k of [
        'tab',
        'run_id',
        'runId',
        'version_id',
        'versionId',
        'procedure_id',
        'procedureId',
      ]) {
        params.delete(k)
      }
      window.history.replaceState(null, '', url.pathname + url.search + url.hash)
    }
  }, [hasLoaded, procedures])

  const filteredProcedures = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    if (!q) return procedures
    return procedures.filter(
      (p) =>
        p.code.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    )
  }, [procedures, searchText])

  const filteredRuns = useMemo(() => {
    return runs.filter((r) => {
      if (runStatusFilter !== 'all' && r.status !== runStatusFilter) return false
      if (siteFilter !== 'all' && r.siteId !== siteFilter) return false
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase()
        if (
          !r.runCode.toLowerCase().includes(q) &&
          !r.procedureCode.toLowerCase().includes(q) &&
          !r.procedureTitle.toLowerCase().includes(q)
        ) {
          return false
        }
      }
      return true
    })
  }, [runs, runStatusFilter, siteFilter, searchText])

  const exceptionRuns = useMemo(
    () =>
      runs.filter(
        (r) =>
          r.status === 'paused' ||
          r.status === 'awaiting_review' ||
          r.status === 'aborted',
      ),
    [runs],
  )

  const pendingAcksCount = useMemo(
    () => acks.filter((a) => a.status === 'pending').length,
    [acks],
  )

  const exceptionBadgeCount =
    exceptionRuns.length +
    deviations.filter((d) => d.status === 'pending').length +
    handoffs.filter((h) => h.status === 'pending').length

  async function handleAcknowledge(req: AckRequirement) {
    const ok = await hostConfirm({
      title: lang === 'zh' ? '本人确认签收作业版本' : 'Personal Version Acknowledgement',
      content:
        lang === 'zh'
          ? `您正在以本人账号确认签收 ${req.procedureCode} v${req.versionNo}（${req.siteName} · ${roleLabel(req.roleKey, lang)}）。签收代表接受该版本作业责任，不可由他人代签。`
          : `Confirm personal acknowledgement of ${req.procedureCode} v${req.versionNo}. Delegation is prohibited.`,
    })
    if (!ok) return
    try {
      await api.acknowledgeRequirement(req.id, req.contentDigest)
      await hostToast(
        'success',
        lang === 'zh' ? '已完成本人版本签收' : 'Version acknowledged',
      )
      void loadWorkspace()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    }
  }

  async function handleAcceptHandoff(ho: HandoffItem) {
    try {
      await api.acceptHandoff(ho.id)
      await hostToast(
        'success',
        lang === 'zh' ? '接班核验通过，已接续执行' : 'Handoff accepted',
      )
      void loadWorkspace()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    }
  }

  async function handleReviewDeviation(
    dev: DeviationItem,
    decision: 'approve' | 'reject',
  ) {
    try {
      await api.reviewDeviation(dev.id, {
        decision,
        note: decision === 'approve' ? '同意有限范围偏离（关键步骤不豁免）' : '驳回偏离申请',
      })
      await hostToast(
        'success',
        decision === 'approve'
          ? lang === 'zh'
            ? '偏离申请已批准'
            : 'Deviation approved'
          : lang === 'zh'
            ? '偏离申请已驳回'
            : 'Deviation rejected',
      )
      void loadWorkspace()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    }
  }

  async function handleExportRuns() {
    try {
      const res = await api.exportCsv({ kind: 'runs_summary' })
      window.open(api.downloadUrl(res.downloadUrl), '_blank')
    } catch (e) {
      await hostToast('error', (e as Error).message)
    }
  }

  const tabs: Array<{
    key: TabKey
    label: string
    icon: React.ComponentType<{ className?: string }>
    badge?: number
    badgeTone?: 'neutral' | 'danger' | 'primary'
  }> = [
    { key: 'library', label: t('tabLibrary'), icon: BookOpen },
    {
      key: 'acks',
      label: t('tabAcks'),
      icon: ClipboardCheck,
      badge: pendingAcksCount,
      badgeTone: 'primary',
    },
    { key: 'runs', label: t('tabRuns'), icon: Play },
    {
      key: 'exceptions',
      label: t('tabExceptions'),
      icon: AlertTriangle,
      badge: exceptionBadgeCount,
      badgeTone: 'danger',
    },
    { key: 'metrics', label: t('tabMetrics'), icon: BarChart3 },
  ]

  const metrics = dashboard?.metrics

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      <Toaster theme={theme} position="top-center" richColors />

      {/* Top Header aligned to host capsule center */}
      <header className="sop-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <SopLogoMark />
            <h1 className="truncate text-[15px] font-semibold leading-none tracking-tight text-[var(--text)]">
              {t('appTitle')}
            </h1>
          </div>

          {/* Desktop Segmented Tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav
            aria-label="Workspace tabs"
            className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
          >
            {tabs.map((item) => {
              const Icon = item.icon
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium leading-none whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none">{item.label}</span>
                  {item.badge && item.badge > 0 ? (
                    <CountBadge count={item.badge} tone={item.badgeTone} />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right Header Actions (aligned to --capsule-height 30px) */}
        <div className="flex shrink-0 items-center gap-1.5">
          {me?.user.isAdmin || me?.user.isOwner ? (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label={t('settings')}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] whitespace-nowrap select-none transition-colors"
            >
              <Settings className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">{t('settings')}</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setCreateMode(tab === 'runs' ? 'run' : 'procedure')
              setCreateDefaultVersionId(undefined)
              setCreateDrawerOpen(true)
            }}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] whitespace-nowrap select-none transition-colors"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>{tab === 'runs' ? t('newRun') : t('newProcedure')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Tabs (<768px) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="sop-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium leading-none whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                <span className="leading-none">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <CountBadge count={item.badge} tone={item.badgeTone} />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Scrollable Workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
          <div className="sop-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
            <div className="text-xs text-[var(--text-2)]">
              {t('kpiActiveProcedures')}
            </div>
            <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--text)] md:text-2xl">
              {dashboard?.activeProcedureCount ?? 0}
              <span className="ml-1 text-xs font-normal text-[var(--text-3)]">
                / {dashboard?.procedureCount ?? 0}
              </span>
            </div>
            <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
              {dashboard?.sites?.[0]?.name || '青禾烘焙·虹桥店'}
            </div>
          </div>

          <div className="sop-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
            <div className="text-xs text-[var(--text-2)]">
              {t('kpiAckCoverage')}
            </div>
            <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--primary-text)] md:text-2xl">
              {metrics ? `${metrics.effectiveAckCoveragePct.toFixed(0)}%` : '—'}
            </div>
            <div className="mt-1 truncate text-[11px] tabular-nums text-[var(--text-3)]">
              {metrics
                ? `${metrics.effectiveAckSigned} / ${metrics.effectiveAckRequired} ${lang === 'zh' ? '必签人岗' : 'required'}`
                : '—'}
            </div>
          </div>

          <div className="sop-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
            <div className="text-xs text-[var(--text-2)]">
              {t('kpiCompletionRate')}
            </div>
            <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--text)] md:text-2xl">
              {metrics
                ? `${metrics.execution.completionRatePct.toFixed(0)}%`
                : '—'}
            </div>
            <div className="mt-1 truncate text-[11px] tabular-nums text-[var(--text-3)]">
              {metrics
                ? `${metrics.execution.completed}/${metrics.execution.dueNonCancelled} · ${t('kpiCancelledSep')}: ${metrics.execution.cancelledSeparate}`
                : '—'}
            </div>
          </div>

          <div className="sop-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
            <div className="text-xs text-[var(--text-2)]">
              {t('kpiPausedAndReview')}
            </div>
            <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--warning-text)] md:text-2xl">
              {exceptionBadgeCount}
            </div>
            <div className="mt-1 truncate text-[11px] tabular-nums text-[var(--text-3)]">
              {metrics
                ? `${lang === 'zh' ? '待接班' : 'Handoffs'} ${metrics.pendingHandoffs} · ${lang === 'zh' ? '待批偏离' : 'Deviations'} ${metrics.openDeviations}`
                : '—'}
            </div>
          </div>
        </div>

        {/* TAB 1: SOP Library */}
        {tab === 'library' ? (
          <section className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  ref={searchInputRef}
                  className="sop-input with-icon"
                  placeholder={t('searchPlaceholder')}
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                />
              </div>
              <SecondaryButton
                onClick={() => {
                  setCreateMode('run')
                  setCreateDefaultVersionId(undefined)
                  setCreateDrawerOpen(true)
                }}
              >
                <Play className="h-3.5 w-3.5" />
                <span>{t('launchRun')}</span>
              </SecondaryButton>
            </div>

            {filteredProcedures.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-16 text-center text-xs text-[var(--text-3)]">
                {t('noData')}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {filteredProcedures.map((proc) => (
                  <div
                    key={proc.id}
                    className="sop-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                              {proc.code}
                            </span>
                            <StatusPill
                              label={t(statusI18nKey(proc.status))}
                              tone={statusTone(proc.status)}
                            />
                            <StatusPill label={proc.category} tone="neutral" />
                          </div>
                          <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                            {proc.title}
                          </h2>
                        </div>
                        <span className="text-xs text-[var(--text-3)]">
                          {proc.ownerName}
                        </span>
                      </div>
                      {proc.description ? (
                        <p className="text-xs leading-relaxed text-[var(--text-2)]">
                          {proc.description}
                        </p>
                      ) : null}

                      {/* Version Chips */}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {(proc.versions || []).map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              setVersionDrawerId(v.id)
                              setVersionDrawerOpen(true)
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--block-2)] px-2.5 py-1.5 text-xs hover:bg-[var(--fill-hover)] transition-colors"
                          >
                            <span className="font-semibold tabular-nums text-[var(--text)]">
                              v{v.versionNo}
                            </span>
                            <StatusPill
                              label={t(statusI18nKey(v.status))}
                              tone={statusTone(v.status)}
                            />
                            {v.changeLevel === 'major' ? (
                              <span className="text-[11px] font-medium text-[var(--warning-text)]">
                                {t('lvlMajor')}
                              </span>
                            ) : null}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] pt-3">
                      <SecondaryButton
                        size="sm"
                        onClick={() => {
                          setVersionDrawerId(
                            proc.latestVersionId || proc.currentVersionId,
                          )
                          setVersionDrawerOpen(true)
                        }}
                      >
                        {t('viewVersion')}
                      </SecondaryButton>
                      {proc.currentVersionId ? (
                        <PrimaryButton
                          size="sm"
                          onClick={() => {
                            setCreateMode('run')
                            setCreateDefaultVersionId(proc.currentVersionId)
                            setCreateDrawerOpen(true)
                          }}
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>{t('launchRun')}</span>
                        </PrimaryButton>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* TAB 2: Pending Acknowledgements */}
        {tab === 'acks' ? (
          <section className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
                <button
                  type="button"
                  onClick={() => setAckScope('mine')}
                  className={`h-[28px] rounded-[10px] px-3 text-xs font-medium ${
                    ackScope === 'mine'
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                  style={
                    ackScope === 'mine'
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {t('scopeMine')}
                </button>
                <button
                  type="button"
                  onClick={() => setAckScope('all')}
                  className={`h-[28px] rounded-[10px] px-3 text-xs font-medium ${
                    ackScope === 'all'
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                  style={
                    ackScope === 'all'
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {t('scopeAll')}
                </button>
              </div>
              <span className="text-xs text-[var(--text-3)]">
                {t('noDelegationTip')}
              </span>
            </div>

            {acks.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-16 text-center text-xs text-[var(--text-3)]">
                {t('noData')}
              </div>
            ) : (
              <div className="space-y-2.5">
                {acks.map((a) => {
                  const isMine = a.userId === me?.user.userid
                  return (
                    <div
                      key={a.id}
                      className="rounded-2xl bg-[var(--block)] p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                            {a.procedureCode} v{a.versionNo}
                          </span>
                          <span className="text-sm font-semibold text-[var(--text)]">
                            {a.procedureTitle}
                          </span>
                          <StatusPill
                            label={t(statusI18nKey(a.status))}
                            tone={statusTone(a.status)}
                          />
                          {a.changeLevel === 'major' ? (
                            <StatusPill label={t('lvlMajor')} tone="warning" />
                          ) : null}
                        </div>
                        {a.changeSummary ? (
                          <p className="text-xs text-[var(--text-2)]">
                            {a.changeSummary}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                          <span>{a.siteName}</span>
                          <span>
                            {a.userName} ({roleLabel(a.roleKey, lang)})
                          </span>
                          <span className="tabular-nums">
                            {lang === 'zh' ? '截止' : 'Due'}: {a.dueAt.slice(0, 10)}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <SecondaryButton
                          size="sm"
                          onClick={() => {
                            setVersionDrawerId(a.versionId)
                            setVersionDrawerOpen(true)
                          }}
                        >
                          {t('viewVersion')}
                        </SecondaryButton>
                        {a.status === 'pending' ? (
                          <PrimaryButton
                            size="sm"
                            disabled={!isMine}
                            onClick={() => void handleAcknowledge(a)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              {isMine
                                ? t('acknowledgeNow')
                                : lang === 'zh'
                                  ? '待本人签收'
                                  : 'Awaiting Owner'}
                            </span>
                          </PrimaryButton>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* TAB 3: My Runs & Schedules */}
        {tab === 'runs' ? (
          <section className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <AppSelect
                  variant="pill"
                  value={runStatusFilter}
                  onValueChange={setRunStatusFilter}
                  options={[
                    { value: 'all', label: t('statusFilter') },
                    { value: 'running', label: t('stRunning') },
                    { value: 'paused', label: t('stPaused') },
                    { value: 'planned', label: t('stPlanned') },
                    { value: 'ready', label: t('stReady') },
                    { value: 'awaiting_review', label: t('stAwaitingReview') },
                    { value: 'completed', label: t('stCompleted') },
                    { value: 'cancelled', label: t('stCancelled') },
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={siteFilter}
                  onValueChange={setSiteFilter}
                  options={[
                    { value: 'all', label: t('siteFilter') },
                    ...(dashboard?.sites || []).map((s) => ({
                      value: s.id,
                      label: s.name,
                    })),
                  ]}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SecondaryButton
                  size="sm"
                  onClick={() => {
                    setCreateMode('schedule')
                    setCreateDrawerOpen(true)
                  }}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  <span>{lang === 'zh' ? '新建周期计划' : 'Schedule'}</span>
                </SecondaryButton>
                <SecondaryButton size="sm" onClick={handleExportRuns}>
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('exportCsv')}</span>
                </SecondaryButton>
              </div>
            </div>

            {/* Desktop Table (>=768px) */}
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">
                        {lang === 'zh' ? '执行单号' : 'Run Code'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {lang === 'zh' ? '作业与绑定版本' : 'Procedure & Version'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {lang === 'zh' ? '站点 / 日期' : 'Site / Date'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {lang === 'zh' ? '状态' : 'Status'}
                      </th>
                      <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">
                        {lang === 'zh' ? '操作' : 'Action'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {filteredRuns.map((r) => (
                      <tr
                        key={r.id}
                        className="sop-hover-block cursor-pointer transition-colors"
                        onClick={() => {
                          setRunDrawerId(r.id)
                          setRunDrawerOpen(true)
                        }}
                      >
                        <td className="py-3 pr-3 pl-4 font-mono font-medium whitespace-nowrap text-[var(--text)]">
                          {r.runCode}
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-medium text-[var(--text)]">
                            {r.procedureCode} v{r.versionNo} · {r.procedureTitle}
                          </div>
                          {r.pauseReason || r.terminateReason ? (
                            <div className="mt-0.5 max-w-md truncate text-[11px] text-[var(--danger-text)]">
                              {r.pauseReason || r.terminateReason}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)] tabular-nums">
                          {r.siteName} · {r.businessDate}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <StatusPill
                            label={t(statusI18nKey(r.status))}
                            tone={statusTone(r.status)}
                          />
                        </td>
                        <td
                          className="py-3 pr-4 pl-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <SecondaryButton
                            size="sm"
                            onClick={() => {
                              setRunDrawerId(r.id)
                              setRunDrawerOpen(true)
                            }}
                          >
                            {t('openRunner')}
                          </SecondaryButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Cards (<768px) */}
            <div className="space-y-2.5 md:hidden">
              {filteredRuns.map((r) => (
                <div
                  key={r.id}
                  onClick={() => {
                    setRunDrawerId(r.id)
                    setRunDrawerOpen(true)
                  }}
                  className="rounded-2xl bg-[var(--block)] p-3.5 space-y-2 active:opacity-90"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--text)]">
                      {r.runCode}
                    </span>
                    <StatusPill
                      label={t(statusI18nKey(r.status))}
                      tone={statusTone(r.status)}
                    />
                  </div>
                  <div className="text-[13px] font-semibold text-[var(--text)]">
                    {r.procedureCode} v{r.versionNo} · {r.procedureTitle}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                    <span>{r.siteName}</span>
                    <span className="tabular-nums">{r.businessDate}</span>
                  </div>
                  {r.pauseReason || r.terminateReason ? (
                    <p className="text-xs text-[var(--danger-text)]">
                      {r.pauseReason || r.terminateReason}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>

            {/* Recurring Schedules */}
            {schedules.length > 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-2)]">
                  <CalendarClock className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>
                    {lang === 'zh'
                      ? '周期自动建单计划（重启幂等防重）'
                      : 'Recurring Run Schedules (Restart Deduplicated)'}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {schedules.map((sc) => (
                    <div
                      key={sc.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--text)]">
                          {sc.procedureCode} · {sc.procedureTitle}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {sc.siteName} · {sc.recurrence} {sc.triggerTime} ({sc.timezone})
                        </div>
                      </div>
                      <StatusPill
                        label={t(statusI18nKey(sc.status))}
                        tone={statusTone(sc.status)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {/* TAB 4: Exceptions, Deviations, Handoffs & Review */}
        {tab === 'exceptions' ? (
          <section className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {/* Paused / Awaiting Review Runs */}
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    {lang === 'zh'
                      ? '异常暂停与待终审执行单'
                      : 'Paused & Awaiting Review Runs'}
                  </h2>
                  <CountBadge count={exceptionRuns.length} tone="danger" />
                </div>
                {exceptionRuns.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-3)]">
                    {t('noData')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {exceptionRuns.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[var(--text)]">
                              {r.runCode}
                            </span>
                            <StatusPill
                              label={t(statusI18nKey(r.status))}
                              tone={statusTone(r.status)}
                            />
                          </div>
                          <div className="mt-1 text-xs text-[var(--text-2)]">
                            {r.pauseReason || r.terminateReason || r.procedureTitle}
                          </div>
                        </div>
                        <PrimaryButton
                          size="sm"
                          onClick={() => {
                            setRunDrawerId(r.id)
                            setRunDrawerOpen(true)
                          }}
                        >
                          {lang === 'zh' ? '进入处置' : 'Inspect'}
                        </PrimaryButton>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Shift Handoffs & Deviations */}
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  {lang === 'zh'
                    ? '待接班与偏离审批队列'
                    : 'Shift Handoffs & Deviation Approvals'}
                </h2>
                {handoffs.length === 0 && deviations.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-3)]">
                    {t('noData')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {handoffs.map((h) => (
                      <div
                        key={h.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--info-text)]" />
                            <span className="font-semibold text-[var(--text)]">
                              {h.runCode} · {h.fromUserName} → {h.toUserName}
                            </span>
                            <StatusPill
                              label={t(statusI18nKey(h.status))}
                              tone={statusTone(h.status)}
                            />
                          </div>
                          <div className="mt-1 text-[var(--text-3)]">
                            {roleLabel(h.roleKey, lang)} · {h.note}
                          </div>
                        </div>
                        {h.status === 'pending' ? (
                          <PrimaryButton
                            size="sm"
                            onClick={() => void handleAcceptHandoff(h)}
                          >
                            {t('acceptHandoff')}
                          </PrimaryButton>
                        ) : null}
                      </div>
                    ))}

                    {deviations.map((d) => (
                      <div
                        key={d.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <ShieldCheck className="h-3.5 w-3.5 text-[var(--warning-text)]" />
                            <span className="font-semibold text-[var(--text)]">
                              {d.runCode} · {d.stepKey}
                            </span>
                            <StatusPill
                              label={t(statusI18nKey(d.status))}
                              tone={statusTone(d.status)}
                            />
                          </div>
                          <div className="mt-1 text-[var(--text-2)]">
                            {d.reason}
                          </div>
                        </div>
                        {d.status === 'pending' ? (
                          <div className="flex gap-1.5">
                            <SecondaryButton
                              size="sm"
                              danger
                              onClick={() =>
                                void handleReviewDeviation(d, 'reject')
                              }
                            >
                              {lang === 'zh' ? '驳回' : 'Reject'}
                            </SecondaryButton>
                            <PrimaryButton
                              size="sm"
                              onClick={() =>
                                void handleReviewDeviation(d, 'approve')
                              }
                            >
                              {lang === 'zh' ? '批准' : 'Approve'}
                            </PrimaryButton>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        ) : null}

        {/* TAB 5: Version & Execution Metrics */}
        {tab === 'metrics' && metrics ? (
          <section className="mt-4 space-y-4">
            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    {lang === 'zh'
                      ? '执行完成率统计口径（分母单列）'
                      : 'Execution Completion Denominator Breakdown'}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-2)]">
                    {metrics.execution.denominatorNote}
                  </p>
                </div>
                <SecondaryButton size="sm" onClick={handleExportRuns}>
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('exportCsv')}</span>
                </SecondaryButton>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '到期有效实例（分母）' : 'Due Non-Cancelled'}
                  </div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--text)]">
                    {metrics.execution.dueNonCancelled}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '按规程完结' : 'Completed'}
                  </div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--primary-text)]">
                    {metrics.execution.completed} (
                    {metrics.execution.completionRatePct.toFixed(1)}%)
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '取消单（单列不入分母）' : 'Cancelled (Separate)'}
                  </div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--text-2)]">
                    {metrics.execution.cancelledSeparate}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '异常暂停触发次数' : 'Exception Pauses'}
                  </div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--warning-text)]">
                    {metrics.exceptionPauseCount}
                  </div>
                </div>
              </div>
            </div>

            {/* Per-version Ack Coverage */}
            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {lang === 'zh'
                  ? '各版本岗位签收覆盖率'
                  : 'Version Acknowledgement Coverage'}
              </h2>
              <div className="space-y-2">
                {metrics.versionAckCoverage.map((vc) => (
                  <div
                    key={vc.versionId}
                    className="flex flex-col gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                          {vc.procedureCode} v{vc.versionNo}
                        </span>
                        <span className="text-xs font-semibold text-[var(--text)]">
                          {vc.procedureTitle}
                        </span>
                        <StatusPill
                          label={t(statusI18nKey(vc.status))}
                          tone={statusTone(vc.status)}
                        />
                      </div>
                      <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
                        {lang === 'zh'
                          ? `已签 ${vc.acknowledgedCount} / 冻结必签 ${vc.requiredCount}（豁免单列 ${vc.exemptedCount}）`
                          : `Signed ${vc.acknowledgedCount} / ${vc.requiredCount} (Exempted ${vc.exemptedCount})`}
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <div className="h-2 w-28 overflow-hidden rounded-full bg-[var(--fill)]">
                        <div
                          className="h-full rounded-full bg-[var(--brand)]"
                          style={{ width: `${Math.min(100, vc.coveragePct)}%` }}
                        />
                      </div>
                      <span className="w-11 text-right text-xs font-semibold tabular-nums text-[var(--text)]">
                        {vc.coveragePct.toFixed(0)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}
      </main>

      {/* Independent Suspense per lazy drawer (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <VersionEditorDrawer
          open={versionDrawerOpen}
          versionId={versionDrawerId}
          onClose={() => setVersionDrawerOpen(false)}
          onChanged={() => void loadWorkspace()}
          onLaunchRun={(vid) => {
            setCreateMode('run')
            setCreateDefaultVersionId(vid)
            setCreateDrawerOpen(true)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RunExecutionDrawer
          open={runDrawerOpen}
          runId={runDrawerId}
          currentUserId={me?.user.userid || 0}
          onClose={() => setRunDrawerOpen(false)}
          onChanged={() => void loadWorkspace()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CreateProcedureDrawer
          open={createDrawerOpen}
          mode={createMode}
          procedures={procedures}
          sites={dashboard?.sites || []}
          defaultVersionId={createDefaultVersionId}
          onClose={() => setCreateDrawerOpen(false)}
          onCreated={(res) => {
            void loadWorkspace()
            if (res?.versionId) {
              setVersionDrawerId(res.versionId)
              setVersionDrawerOpen(true)
            } else if (res?.runId) {
              setRunDrawerId(res.runId)
              setRunDrawerOpen(true)
            }
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RoleSettingsDrawer
          open={settingsOpen}
          sites={dashboard?.sites || []}
          onClose={() => setSettingsOpen(false)}
          onChanged={() => void loadWorkspace()}
        />
      </Suspense>
    </div>
  )
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [lang, setLang] = useState<Lang>('zh')

  useEffect(() => {
    return initHostBridge({
      onTheme: (t) => setTheme(t),
      onLang: (l) => setLang(l),
    })
  }, [])

  return (
    <I18nProvider lang={lang}>
      <SopWorkspace theme={theme} />
    </I18nProvider>
  )
}
