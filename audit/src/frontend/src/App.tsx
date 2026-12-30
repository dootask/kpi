import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Dices,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Inbox,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
} from 'lucide-react'
import { Toaster } from 'sonner'
import {
  CountBadge,
  PrimaryButton,
  SecondaryButton,
  StatusPill,
  formatMinorMoney,
  severityI18nKey,
  severityTone,
  statusI18nKey,
  statusTone,
} from './components/CommonUI'
import { AppSelect } from './components/AppSelect'
import { api } from './lib/api'
import { hostToast, initHostBridge, isHostEnvironment } from './lib/dootask'
import { I18nProvider, type Lang, useI18n } from './lib/i18n'
import type {
  AuditEvent,
  AuditFinding,
  AuditPlan,
  AuditProject,
  AuthUser,
  DashboardSummary,
  EvidenceRequest,
  ProjectDetailResponse,
  Workpaper,
} from './lib/types'

// Each lazy drawer is mounted inside its own independent <Suspense> boundary
const ProjectDrawer = lazy(() => import('./components/ProjectDrawer'))
const SamplingDrawer = lazy(() => import('./components/SamplingDrawer'))
const WorkpaperDrawer = lazy(() => import('./components/WorkpaperDrawer'))
const FindingDrawer = lazy(() => import('./components/FindingDrawer'))
const EvidenceDrawer = lazy(() => import('./components/EvidenceDrawer'))
const ReportSettingsDrawer = lazy(() => import('./components/ReportSettingsDrawer'))

type WorkspaceTab = 'plans' | 'workpapers' | 'findings' | 'reports' | 'auditee'

interface DeepLinkTarget {
  tab?: WorkspaceTab
  projectId?: string
  workpaperId?: string
  findingId?: string
  actionId?: string
}

const VALID_TABS: ReadonlySet<WorkspaceTab> = new Set([
  'plans',
  'workpapers',
  'findings',
  'reports',
  'auditee',
])

function readInitialDeepLink(): DeepLinkTarget | null {
  if (typeof window === 'undefined') return null
  const sp = new URLSearchParams(window.location.search)
  const rawTab = (sp.get('tab') || '').trim() as WorkspaceTab
  const tab = VALID_TABS.has(rawTab) ? rawTab : undefined
  const projectId = (sp.get('project_id') || sp.get('projectId') || '').trim() || undefined
  const workpaperId = (sp.get('workpaper_id') || sp.get('workpaperId') || '').trim() || undefined
  const findingId = (sp.get('finding_id') || sp.get('findingId') || '').trim() || undefined
  const actionId = (sp.get('action_id') || sp.get('actionId') || '').trim() || undefined
  if (!tab && !projectId && !workpaperId && !findingId && !actionId) return null
  return { tab, projectId, workpaperId, findingId, actionId }
}

function clearDeepLinkParamsPreservingHost(): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  const keysToRemove = [
    'tab',
    'project_id',
    'projectId',
    'workpaper_id',
    'workpaperId',
    'finding_id',
    'findingId',
    'action_id',
    'actionId',
  ]
  let changed = false
  for (const k of keysToRemove) {
    if (url.searchParams.has(k)) {
      url.searchParams.delete(k)
      changed = true
    }
  }
  if (changed) {
    window.history.replaceState(null, '', url.pathname + (url.search || '') + url.hash)
  }
}

function AuditLogoMark() {
  return (
    <div
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
      style={{ backgroundColor: '#2F6F4E' }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none">
        <path
          d="M12 3.2L5 6.2V11.6C5 16.1 8 19.7 12 21C16 19.7 19 16.1 19 11.6V6.2L12 3.2Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M9 12.1L11.1 14.2L15.3 9.9"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  )
}

function AuditWorkspace({
  theme,
  bridgeReady,
}: {
  theme: 'light' | 'dark'
  bridgeReady: boolean
}) {
  const { lang, t } = useI18n()
  const [tab, setTab] = useState<WorkspaceTab>('plans')
  const [me, setMe] = useState<AuthUser | null>(null)
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null)
  const [plans, setPlans] = useState<AuditPlan[]>([])
  const [projects, setProjects] = useState<AuditProject[]>([])
  const [selectedProjectId, setSelectedProjectId] = useState('')
  const [projectDetail, setProjectDetail] = useState<ProjectDetailResponse | null>(null)
  const [findings, setFindings] = useState<AuditFinding[]>([])
  const [evidenceRequests, setEvidenceRequests] = useState<EvidenceRequest[]>([])
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([])

  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [severityFilter, setSeverityFilter] = useState('all')
  const [overdueOnly, setOverdueOnly] = useState(false)

  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  // Drawers state
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false)
  const [editingProject, setEditingProject] = useState<AuditProject | null>(null)
  const [samplingOpen, setSamplingOpen] = useState(false)
  const [workpaperDrawerOpen, setWorkpaperDrawerOpen] = useState(false)
  const [editingWorkpaper, setEditingWorkpaper] = useState<Workpaper | null>(null)
  const [findingDrawerOpen, setFindingDrawerOpen] = useState(false)
  const [editingFinding, setEditingFinding] = useState<AuditFinding | null>(null)
  const [highlightActionId, setHighlightActionId] = useState('')
  const [evidenceDrawerOpen, setEvidenceDrawerOpen] = useState(false)
  const [editingEvidence, setEditingEvidence] = useState<EvidenceRequest | null>(null)
  const [reportSettingsOpen, setReportSettingsOpen] = useState(false)
  const [reportSettingsMode, setReportSettingsMode] = useState<'report' | 'settings'>('report')

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const initialDeepLinkRef = useRef<DeepLinkTarget | null>(readInitialDeepLink())
  const deepLinkAppliedRef = useRef(false)

  // Bare `/` focuses in-plugin search when not inside an input (never hijack Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      if (searchInputRef.current) {
        e.preventDefault()
        searchInputRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const loadWorkspace = useCallback(
    async (preferProjectId?: string) => {
      if (!hasLoaded) setLoading(true)
      setLoadError('')
      try {
        const [meRes, dashRes, planRes, projRes, fdRes, erRes] = await Promise.all([
          api.getMe(),
          api.getDashboard(),
          api.listPlans().catch(() => ({ items: [] })),
          api.listProjects(),
          api.listFindings(),
          api.listEvidenceRequests(),
        ])
        setMe(meRes.user)
        setDashboard(dashRes)
        setPlans(planRes.items)
        setProjects(projRes.items)
        setFindings(fdRes.items)
        setEvidenceRequests(erRes.items)

        if (meRes.user.auditeeOnly) {
          setTab('auditee')
        }

        const pendingDeepLink = deepLinkAppliedRef.current ? null : initialDeepLinkRef.current
        const deepLinkProjectId =
          pendingDeepLink?.projectId &&
          projRes.items.some((p) => p.id === pendingDeepLink.projectId)
            ? pendingDeepLink.projectId
            : ''

        const nextPid =
          preferProjectId ||
          deepLinkProjectId ||
          (selectedProjectId && projRes.items.some((p) => p.id === selectedProjectId)
            ? selectedProjectId
            : projRes.items[0]?.id || '')
        setSelectedProjectId(nextPid)

        let det: ProjectDetailResponse | null = null
        if (nextPid && !meRes.user.auditeeOnly) {
          det = await api.getProject(nextPid)
          setProjectDetail(det)
          // Keep editingFinding synced if open
          setEditingFinding((prev) =>
            prev
              ? det?.findings.find((f) => f.id === prev.id) ||
                fdRes.items.find((f) => f.id === prev.id) ||
                prev
              : null,
          )
        } else {
          setProjectDetail(null)
          setEditingFinding((prev) =>
            prev ? fdRes.items.find((f) => f.id === prev.id) || prev : null,
          )
        }

        if (pendingDeepLink) {
          deepLinkAppliedRef.current = true
          clearDeepLinkParamsPreservingHost()

          const allFindings = det ? [...fdRes.items, ...det.findings] : fdRes.items
          const targetFinding = pendingDeepLink.findingId
            ? allFindings.find((f) => f.id === pendingDeepLink.findingId) || null
            : pendingDeepLink.actionId
              ? allFindings.find((f) =>
                  f.actions.some((a) => a.id === pendingDeepLink.actionId),
                ) || null
              : null

          if (meRes.user.auditeeOnly) {
            setTab('auditee')
            if (targetFinding) {
              setEditingFinding(targetFinding)
              setHighlightActionId(pendingDeepLink.actionId || '')
              setFindingDrawerOpen(true)
            }
          } else if (targetFinding) {
            setTab('findings')
            setEditingFinding(targetFinding)
            setHighlightActionId(pendingDeepLink.actionId || '')
            setFindingDrawerOpen(true)
          } else if (pendingDeepLink.workpaperId && det) {
            setTab('workpapers')
            const targetWp =
              det.workpapers.find((w) => w.id === pendingDeepLink.workpaperId) || null
            if (targetWp) {
              setEditingWorkpaper(targetWp)
              setWorkpaperDrawerOpen(true)
            }
          } else if (pendingDeepLink.tab && pendingDeepLink.tab !== 'auditee') {
            setTab(pendingDeepLink.tab)
          } else if (deepLinkProjectId) {
            setTab('workpapers')
          }
        }

        if (meRes.user.isHead || meRes.user.isLead || meRes.user.isReviewer || meRes.user.isAdmin) {
          api
            .listAuditEvents(50)
            .then((r) => setAuditEvents(r.items))
            .catch(() => {})
        }
        setHasLoaded(true)
      } catch (err) {
        setLoadError((err as Error).message)
      } finally {
        setLoading(false)
      }
    },
    [hasLoaded, selectedProjectId],
  )

  useEffect(() => {
    if (!bridgeReady) return
    void loadWorkspace()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridgeReady])

  const handleSelectProject = async (pid: string) => {
    setSelectedProjectId(pid)
    if (!pid) return
    try {
      const det = await api.getProject(pid)
      setProjectDetail(det)
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const handleExport = async (kind: string) => {
    try {
      const res = await api.createExport(kind, selectedProjectId)
      window.open(res.downloadUrl, '_blank', 'noopener,noreferrer')
      await hostToast(
        'success',
        lang === 'zh' ? `已生成安全 CSV 导出：${res.filename}` : `Exported ${res.filename}`,
      )
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const filteredProjects = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return projects.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false
      if (kw) {
        const hay = `${p.code} ${p.name} ${p.department} ${p.leadName}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }, [projects, statusFilter, keyword])

  const filteredFindings = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    const today = new Date().toISOString().slice(0, 10)
    return findings.filter((f) => {
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false
      if (statusFilter !== 'all' && f.status !== statusFilter) return false
      if (overdueOnly) {
        const hasOverdue = f.actions.some(
          (a) => a.status !== 'verified' && a.status !== 'cancelled' && a.originalDue < today,
        )
        if (!hasOverdue) return false
      }
      if (kw) {
        const hay = `${f.code} ${f.title} ${f.projectCode} ${f.auditeeName} ${f.sampleSourceKey}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }, [findings, severityFilter, statusFilter, overdueOnly, keyword])

  const allSampleItems = useMemo(
    () => (projectDetail?.sampleSets || []).flatMap((s) => s.items || []),
    [projectDetail],
  )

  const navItems: Array<{ key: WorkspaceTab; label: string; count?: number }> = me?.auditeeOnly
    ? [{ key: 'auditee', label: t('tabAuditee'), count: dashboard?.pendingEvidenceRequestCount }]
    : [
        { key: 'plans', label: t('tabPlans') },
        { key: 'workpapers', label: t('tabWorkpapers') },
        { key: 'findings', label: t('tabFindings'), count: dashboard?.openFindingCount },
        { key: 'reports', label: t('tabReports') },
      ]

  const onTimePct =
    dashboard && dashboard.dueEffectiveActions > 0
      ? `${(dashboard.onTimeRateBp / 100).toFixed(1)}%`
      : '—'

  const hasFilterActive =
    keyword.trim() !== '' || statusFilter !== 'all' || severityFilter !== 'all' || overdueOnly

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      {/* Topbar aligned to host capsule */}
      <header className="au-app-header">
        <div className="flex min-w-0 items-center gap-2.5">
          <AuditLogoMark />
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appName')}
          </span>
        </div>

        {/* Desktop segmented tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
        <nav
          aria-label="Workspace Tabs"
          className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5"
        >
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
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {item.count && item.count > 0 ? (
                  <CountBadge count={item.count} tone={active ? 'primary' : 'neutral'} />
                ) : null}
              </button>
            )
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            aria-label={t('refresh')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-lg bg-[var(--fill-button)] text-[var(--text-2)] hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)] transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {me && (me.isAdmin || me.isHead) ? (
            <button
              type="button"
              onClick={() => {
                setReportSettingsMode('settings')
                setReportSettingsOpen(true)
              }}
              aria-label={t('settings')}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] transition-colors"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">{t('settings')}</span>
            </button>
          ) : null}
          {me && (me.isHead || me.isLead) ? (
            <button
              type="button"
              onClick={() => {
                setEditingProject(null)
                setProjectDrawerOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('newProject')}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile primary tab strip */}
      {navItems.length > 1 ? (
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="au-no-scrollbar flex items-center gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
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
                  className={`inline-flex h-[28px] flex-1 shrink-0 items-center justify-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span className="leading-none">{item.label}</span>
                  {item.count && item.count > 0 ? <CountBadge count={item.count} /> : null}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      {/* Main scrollable workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {loadError ? (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </div>
            <SecondaryButton size="sm" onClick={() => void loadWorkspace()}>
              {lang === 'zh' ? '重试' : 'Retry'}
            </SecondaryButton>
          </div>
        ) : null}

        {!hasLoaded && loading ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {/* KPI Row */}
            {dashboard ? (
              <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
                <div className="au-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                  <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                    <span className="truncate">{t('kpiActiveProjects')}</span>
                    <FolderKanban className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                  </div>
                  <div className="mt-2 text-2xl font-semibold leading-none tabular-nums">
                    {dashboard.activeProjectCount}
                    <span className="ml-1 text-xs font-normal text-[var(--text-3)]">
                      / {dashboard.projectCount}
                    </span>
                  </div>
                  <div className="mt-1.5 truncate text-[11px] text-[var(--text-3)]">
                    {plans[0]?.title || '2027 年度内审计划'}
                  </div>
                </div>

                <div className="au-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                  <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                    <span className="truncate">{t('kpiOpenFindings')}</span>
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--warning-text)]" />
                  </div>
                  <div className="mt-2 text-2xl font-semibold leading-none tabular-nums">
                    {dashboard.openFindingCount}
                    <span className="ml-1.5 text-xs font-normal text-[var(--danger-text)]">
                      {lang === 'zh' ? '高危' : 'High'} {dashboard.highSeverityOpenCount}
                    </span>
                  </div>
                  <div className="mt-1.5 truncate text-[11px] text-[var(--text-3)]">
                    {t('riskAcceptedTag')}: {dashboard.riskAcceptedCount}
                  </div>
                </div>

                <div className="au-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                  <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                    <span className="truncate">{t('kpiOnTimeRate')}</span>
                    <BarChart3 className="h-4 w-4 shrink-0 text-[var(--info-text)]" />
                  </div>
                  <div className="mt-2 text-2xl font-semibold leading-none tabular-nums">
                    {onTimePct}
                    <span className="ml-1.5 text-xs font-normal text-[var(--text-3)]">
                      ({dashboard.onTimeVerifiedActions}/{dashboard.dueEffectiveActions})
                    </span>
                  </div>
                  <div className="mt-1.5 truncate text-[11px] text-[var(--text-3)]">
                    {lang === 'zh'
                      ? `逾期通过 ${dashboard.lateVerifiedActions} · 批准延期 ${dashboard.extendedActions}`
                      : `Late ${dashboard.lateVerifiedActions} · Ext ${dashboard.extendedActions}`}
                  </div>
                </div>

                <div className="au-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                  <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                    <span className="truncate">{t('kpiPendingEvidence')}</span>
                    <Inbox className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                  </div>
                  <div className="mt-2 text-2xl font-semibold leading-none tabular-nums">
                    {dashboard.pendingEvidenceRequestCount}
                  </div>
                  <div className="mt-1.5 truncate text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '证据版本链不可覆盖' : 'Immutable revision chain'}
                  </div>
                </div>
              </section>
            ) : null}

            {/* TAB 1: PLANS & PROJECTS */}
            {tab === 'plans' && !me?.auditeeOnly ? (
              <section className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1 sm:max-w-sm">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      ref={searchInputRef}
                      className="au-input with-icon"
                      value={keyword}
                      onChange={(e) => setKeyword(e.target.value)}
                      placeholder={t('searchPlaceholder')}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AppSelect
                      variant="pill"
                      value={statusFilter}
                      onValueChange={setStatusFilter}
                      options={[
                        { value: 'all', label: t('allStatus') },
                        { value: 'draft', label: t('stDraft') },
                        { value: 'approved', label: t('stApproved') },
                        { value: 'fieldwork', label: t('stFieldwork') },
                        { value: 'review', label: t('stReview') },
                        { value: 'reported', label: t('stReported') },
                        { value: 'followup', label: t('stFollowup') },
                        { value: 'closed', label: t('stClosed') },
                      ]}
                    />
                    {hasFilterActive ? (
                      <SecondaryButton
                        size="sm"
                        onClick={() => {
                          setKeyword('')
                          setStatusFilter('all')
                        }}
                      >
                        {t('reset')}
                      </SecondaryButton>
                    ) : null}
                  </div>
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                        <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                          {lang === 'zh' ? '项目编号 / 名称' : 'Project'}
                        </th>
                        <th className="py-3 px-3 font-medium whitespace-nowrap">
                          {lang === 'zh' ? '被审部门' : 'Department'}
                        </th>
                        <th className="py-3 px-3 font-medium whitespace-nowrap">
                          {lang === 'zh' ? '风险等级' : 'Risk'}
                        </th>
                        <th className="py-3 px-3 font-medium whitespace-nowrap">
                          {t('leadAuditor')} / {t('reviewer')}
                        </th>
                        <th className="py-3 px-3 font-medium whitespace-nowrap">
                          {t('dueDate')}
                        </th>
                        <th className="py-3 px-3 font-medium whitespace-nowrap">
                          {lang === 'zh' ? '阶段' : 'Status'}
                        </th>
                        <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">
                          {lang === 'zh' ? '操作' : 'Actions'}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredProjects.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-xs text-[var(--text-3)]">
                            {t('noData')}
                          </td>
                        </tr>
                      ) : (
                        filteredProjects.map((p) => (
                          <tr
                            key={p.id}
                            className="au-hover-block border-b border-[var(--separator)] last:border-b-0 transition-colors"
                          >
                            <td className="py-3 pl-4 pr-3">
                              <button
                                type="button"
                                onClick={() => {
                                  void handleSelectProject(p.id)
                                  setTab('workpapers')
                                }}
                                className="text-left hover:text-[var(--primary-text)]"
                              >
                                <div className="font-mono text-xs text-[var(--text-3)]">{p.code}</div>
                                <div className="font-medium text-[var(--text)]">{p.name}</div>
                              </button>
                            </td>
                            <td className="py-3 px-3 text-[var(--text-2)] whitespace-nowrap">
                              {p.department}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <StatusPill
                                label={t(severityI18nKey(p.riskLevel))}
                                tone={severityTone(p.riskLevel)}
                              />
                            </td>
                            <td className="py-3 px-3 text-xs text-[var(--text-2)] whitespace-nowrap">
                              {p.leadName} / {p.reviewerName || '-'}
                            </td>
                            <td className="py-3 px-3 text-xs tabular-nums text-[var(--text-2)] whitespace-nowrap">
                              {p.dueDate}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <StatusPill
                                label={t(statusI18nKey(p.status))}
                                tone={statusTone(p.status)}
                              />
                            </td>
                            <td className="py-3 pr-4 pl-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <SecondaryButton
                                  size="sm"
                                  onClick={() => {
                                    void handleSelectProject(p.id)
                                    setTab('workpapers')
                                  }}
                                >
                                  {lang === 'zh' ? '进入底稿' : 'Workpapers'}
                                </SecondaryButton>
                                <SecondaryButton
                                  size="sm"
                                  onClick={() => {
                                    setEditingProject(p)
                                    setProjectDrawerOpen(true)
                                  }}
                                >
                                  {lang === 'zh' ? '管理' : 'Manage'}
                                </SecondaryButton>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards (<768px) */}
                <div className="space-y-2.5 md:hidden">
                  {filteredProjects.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-2xl bg-[var(--block)] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-mono text-[11px] text-[var(--text-3)]">{p.code}</div>
                          <div className="truncate text-sm font-semibold text-[var(--text)]">
                            {p.name}
                          </div>
                        </div>
                        <StatusPill
                          label={t(statusI18nKey(p.status))}
                          tone={statusTone(p.status)}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                        <span>{p.department}</span>
                        <span>
                          {t('leadAuditor')}: {p.leadName}
                        </span>
                        <span className="tabular-nums">{p.dueDate}</span>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <PrimaryButton
                          size="sm"
                          onClick={() => {
                            void handleSelectProject(p.id)
                            setTab('workpapers')
                          }}
                        >
                          {lang === 'zh' ? '进入底稿' : 'Open'}
                        </PrimaryButton>
                        <SecondaryButton
                          size="sm"
                          onClick={() => {
                            setEditingProject(p)
                            setProjectDrawerOpen(true)
                          }}
                        >
                          {lang === 'zh' ? '立项与管控' : 'Manage'}
                        </SecondaryButton>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* TAB 2: PROJECT WORKPAPERS & SAMPLING */}
            {tab === 'workpapers' && !me?.auditeeOnly ? (
              <section className="space-y-4">
                <div className="flex flex-col gap-2.5 rounded-2xl bg-[var(--block)] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
                    <div className="w-full sm:w-72">
                      <AppSelect
                        value={selectedProjectId}
                        onValueChange={(v) => void handleSelectProject(v)}
                        options={projects.map((p) => ({
                          value: p.id,
                          label: `${p.code} · ${p.name}`,
                        }))}
                      />
                    </div>
                    {projectDetail ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusPill
                          label={t(statusI18nKey(projectDetail.project.status))}
                          tone={statusTone(projectDetail.project.status)}
                        />
                        <span className="text-xs text-[var(--text-2)]">
                          {t('leadAuditor')}: {projectDetail.project.leadName}
                        </span>
                        <span className="text-xs text-[var(--text-2)]">
                          {t('reviewer')}: {projectDetail.project.reviewerName}
                        </span>
                      </div>
                    ) : null}
                  </div>
                  {projectDetail ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SecondaryButton size="sm" onClick={() => setSamplingOpen(true)}>
                        <Dices className="h-3.5 w-3.5" />
                        {t('samplingBtn')}
                      </SecondaryButton>
                      <SecondaryButton
                        size="sm"
                        onClick={() => {
                          setEditingEvidence(null)
                          setEvidenceDrawerOpen(true)
                        }}
                      >
                        <Inbox className="h-3.5 w-3.5" />
                        {t('newEvidenceReq')}
                      </SecondaryButton>
                      <PrimaryButton
                        size="sm"
                        onClick={() => {
                          setEditingWorkpaper(null)
                          setWorkpaperDrawerOpen(true)
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {t('newWorkpaper')}
                      </PrimaryButton>
                    </div>
                  ) : null}
                </div>

                {projectDetail ? (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {/* Populations & Frozen Samples */}
                    <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          <FileSpreadsheet className="h-4 w-4 text-[var(--primary-text)]" />
                          {lang === 'zh' ? '总体快照与冻结样本集' : 'Populations & Frozen Samples'}
                        </div>
                        <span className="text-xs text-[var(--text-3)]">
                          {projectDetail.populations.length} {lang === 'zh' ? '版总体' : 'pops'} ·{' '}
                          {projectDetail.sampleSets.length} {lang === 'zh' ? '套样本' : 'sets'}
                        </span>
                      </div>

                      {projectDetail.populations.length === 0 ? (
                        <div className="rounded-xl bg-[var(--block-2)] p-4 text-xs text-[var(--text-3)]">
                          {lang === 'zh' ? '尚未导入审计总体，请点击右上角「抽样与总体」导入 CSV。' : 'No populations imported yet.'}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {projectDetail.populations.map((pop) => (
                            <div
                              key={pop.id}
                              className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-[var(--text)]">
                                  v{pop.versionNo} · {pop.name}
                                </span>
                                <StatusPill label={`${pop.rowCount} 笔`} tone="info" />
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--text-2)] tabular-nums">
                                {Object.entries(pop.totalsByCurrency || {}).map(([cur, minor]) => (
                                  <span key={cur} className="font-medium text-[var(--text)]">
                                    {formatMinorMoney(Number(minor), cur)}
                                  </span>
                                ))}
                                <span className="font-mono text-[10px] text-[var(--text-3)]">
                                  SHA256 {pop.digest.slice(0, 12)}…
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {projectDetail.sampleSets.map((ss) => (
                        <div key={ss.id} className="rounded-xl bg-[var(--fill)] p-3 text-xs space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-semibold text-[var(--text)]">
                              {lang === 'zh' ? '冻结样本集' : 'Frozen Sample'} ({ss.selectedCount}{' '}
                              {lang === 'zh' ? '笔' : 'items'})
                            </span>
                            <span className="font-mono text-[11px] text-[var(--text-2)]">
                              v{ss.populationVersionNo} · {ss.algorithmVersion} · seed={ss.seed}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {ss.items.map((it) => (
                              <span
                                key={it.sourceKey}
                                className={`rounded-md px-2 py-0.5 font-mono text-[11px] ${
                                  it.sourceKey === 'CG-0088'
                                    ? 'bg-[var(--danger-soft)] font-semibold text-[var(--danger-text)]'
                                    : 'bg-[var(--block)] text-[var(--text-2)]'
                                }`}
                              >
                                {it.sourceKey}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Evidence Requests */}
                    <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          <Inbox className="h-4 w-4 text-[var(--info-text)]" />
                          {lang === 'zh' ? '资料请求与证据版本链' : 'Evidence Requests'}
                        </div>
                        <span className="text-xs text-[var(--text-3)]">
                          {projectDetail.evidenceRequests.length} {lang === 'zh' ? '项' : 'items'}
                        </span>
                      </div>
                      {projectDetail.evidenceRequests.length === 0 ? (
                        <div className="rounded-xl bg-[var(--block-2)] p-4 text-xs text-[var(--text-3)]">
                          {t('noData')}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {projectDetail.evidenceRequests.map((er) => (
                            <button
                              key={er.id}
                              type="button"
                              onClick={() => {
                                setEditingEvidence(er)
                                setEvidenceDrawerOpen(true)
                              }}
                              className="au-hover-block block w-full rounded-xl bg-[var(--block-2)] p-3 text-left transition-colors"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-[13px] font-medium text-[var(--text)]">
                                    {er.title}
                                  </div>
                                  <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-[var(--text-2)]">
                                    <span>{er.assigneeName}</span>
                                    <span className="tabular-nums">{er.dueDate}</span>
                                    <span>
                                      {er.items.length} {lang === 'zh' ? '版附件' : 'revisions'}
                                    </span>
                                  </div>
                                </div>
                                <StatusPill
                                  label={t(statusI18nKey(er.status))}
                                  tone={statusTone(er.status)}
                                />
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Workpapers list (full width below) */}
                    <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3 lg:col-span-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          <ClipboardCheck className="h-4 w-4 text-[var(--primary-text)]" />
                          {lang === 'zh' ? '审计底稿与独立复核' : 'Audit Workpapers & Independent Review'}
                        </div>
                        <span className="text-xs text-[var(--text-3)]">
                          {projectDetail.workpapers.filter((w) => w.status === 'accepted').length}/
                          {projectDetail.workpapers.length} {lang === 'zh' ? '已复核通过' : 'accepted'}
                        </span>
                      </div>

                      {projectDetail.workpapers.length === 0 ? (
                        <div className="rounded-xl bg-[var(--block-2)] p-4 text-xs text-[var(--text-3)]">
                          {t('noData')}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {projectDetail.workpapers.map((wp) => (
                            <button
                              key={wp.id}
                              type="button"
                              onClick={() => {
                                setEditingWorkpaper(wp)
                                setWorkpaperDrawerOpen(true)
                              }}
                              className="au-hover-block flex w-full flex-col gap-2 rounded-xl bg-[var(--block-2)] p-3 text-left transition-colors sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                                    {wp.refCode}
                                  </span>
                                  <span className="truncate text-[13px] font-medium text-[var(--text)]">
                                    {wp.title}
                                  </span>
                                  {wp.sampleSourceKey ? (
                                    <span className="rounded bg-[var(--block)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                                      {wp.sampleSourceKey}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-[var(--text-2)]">
                                  <span>
                                    {lang === 'zh' ? '执行人' : 'Performer'}: {wp.performerName}
                                  </span>
                                  <span>
                                    {lang === 'zh' ? '复核人' : 'Reviewer'}: {wp.reviewerName || '-'}
                                  </span>
                                  <span>v{wp.revisionNo}</span>
                                  <span>
                                    {lang === 'zh' ? '结论' : 'Conclusion'}: {wp.conclusion}
                                  </span>
                                </div>
                              </div>
                              <StatusPill
                                label={t(statusI18nKey(wp.status))}
                                tone={statusTone(wp.status)}
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* TAB 3: FINDINGS & REMEDIATION */}
            {tab === 'findings' && !me?.auditeeOnly ? (
              <section className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1 sm:max-w-sm">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      ref={searchInputRef}
                      className="au-input with-icon"
                      value={keyword}
                      onChange={(e) => setKeyword(e.target.value)}
                      placeholder={t('searchPlaceholder')}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AppSelect
                      variant="pill"
                      value={severityFilter}
                      onValueChange={setSeverityFilter}
                      options={[
                        { value: 'all', label: t('allSeverity') },
                        { value: 'critical', label: t('riskCritical') },
                        { value: 'high', label: t('riskHigh') },
                        { value: 'medium', label: t('riskMedium') },
                        { value: 'low', label: t('riskLow') },
                      ]}
                    />
                    <button
                      type="button"
                      onClick={() => setOverdueOnly((v) => !v)}
                      className={`inline-flex h-10 md:h-8 items-center rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                        overdueOnly
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--block)] text-[var(--text-2)] au-hover-block'
                      }`}
                    >
                      {t('overdueOnly')}
                    </button>
                    {me && (me.isHead || me.isLead || me.isAuditor) && selectedProjectId ? (
                      <PrimaryButton
                        size="sm"
                        onClick={() => {
                          setEditingFinding(null)
                          setFindingDrawerOpen(true)
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {t('newFinding')}
                      </PrimaryButton>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {filteredFindings.length === 0 ? (
                    <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                      {t('noData')}
                    </div>
                  ) : (
                    filteredFindings.map((f) => (
                      <div
                        key={f.id}
                        onClick={() => {
                          setEditingFinding(f)
                          setFindingDrawerOpen(true)
                        }}
                        className="au-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs text-[var(--text-3)]">
                                {f.projectCode} · {f.code}
                              </span>
                              {f.sampleSourceKey ? (
                                <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                                  {f.sampleSourceKey}
                                </span>
                              ) : null}
                            </div>
                            <h3 className="mt-0.5 text-sm font-semibold text-[var(--text)]">
                              {f.title}
                            </h3>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusPill
                              label={t(severityI18nKey(f.severity))}
                              tone={severityTone(f.severity)}
                            />
                            <StatusPill
                              label={t(statusI18nKey(f.status))}
                              tone={statusTone(f.status)}
                            />
                            {f.riskAccepted ? (
                              <StatusPill label={t('riskAcceptedTag')} tone="warning" />
                            ) : null}
                          </div>
                        </div>

                        <p className="line-clamp-2 text-xs text-[var(--text-2)]">{f.facts}</p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-3)]">
                          <span>
                            {lang === 'zh' ? '被审责任人' : 'Auditee'}: {f.auditeeName || '-'}
                          </span>
                          <span>
                            {lang === 'zh' ? '整改措施' : 'Actions'}:{' '}
                            {f.actions.filter((a) => a.status === 'verified').length}/
                            {f.actions.length}
                          </span>
                          {f.actions.some((a) => a.extended) ? (
                            <span className="text-[var(--warning-text)]">
                              {lang === 'zh' ? '含批准延期措施（原期限留痕）' : 'Contains extended action'}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            ) : null}

            {/* TAB 4: REPORTS & METRICS */}
            {tab === 'reports' && !me?.auditeeOnly ? (
              <section className="space-y-4">
                <div className="flex flex-col gap-3 rounded-2xl bg-[var(--block)] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="w-full sm:w-72">
                    <AppSelect
                      value={selectedProjectId}
                      onValueChange={(v) => void handleSelectProject(v)}
                      options={projects.map((p) => ({
                        value: p.id,
                        label: `${p.code} · ${p.name}`,
                      }))}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SecondaryButton size="sm" onClick={() => void handleExport('findings')}>
                      <Download className="h-3.5 w-3.5" />
                      {lang === 'zh' ? '导出发现 CSV' : 'Export Findings'}
                    </SecondaryButton>
                    <SecondaryButton size="sm" onClick={() => void handleExport('actions')}>
                      <Download className="h-3.5 w-3.5" />
                      {lang === 'zh' ? '导出整改 CSV' : 'Export Actions'}
                    </SecondaryButton>
                    <SecondaryButton size="sm" onClick={() => void handleExport('evidence_manifest')}>
                      <Download className="h-3.5 w-3.5" />
                      {lang === 'zh' ? '证据清单 CSV' : 'Evidence Manifest'}
                    </SecondaryButton>
                    {projectDetail ? (
                      <PrimaryButton
                        size="sm"
                        onClick={() => {
                          setReportSettingsMode('report')
                          setReportSettingsOpen(true)
                        }}
                      >
                        <FileCheck2 className="h-3.5 w-3.5" />
                        {t('releaseReport')}
                      </PrimaryButton>
                    ) : null}
                  </div>
                </div>

                {projectDetail?.metrics ? (
                  <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm font-semibold">
                        {lang === 'zh'
                          ? `${projectDetail.project.code} 整改达成口径与统计`
                          : `${projectDetail.project.code} Remediation Metrics`}
                      </div>
                      <span className="text-xs text-[var(--text-3)]">
                        as of {projectDetail.metrics.asOfDate} ({projectDetail.metrics.timezone})
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                      <div className="rounded-xl bg-[var(--block-2)] p-3">
                        <div className="text-[11px] text-[var(--text-3)]">{t('kpiOnTimeRate')}</div>
                        <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--primary-text)]">
                          {projectDetail.metrics.onTimeRemediationRate.denominator > 0
                            ? `${(projectDetail.metrics.onTimeRemediationRate.basisPoints / 100).toFixed(1)}%`
                            : '—'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-2)] tabular-nums">
                          {projectDetail.metrics.onTimeRemediationRate.numerator} /{' '}
                          {projectDetail.metrics.onTimeRemediationRate.denominator}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--block-2)] p-3">
                        <div className="text-[11px] text-[var(--text-3)]">
                          {lang === 'zh' ? '逾期验证通过' : 'Late Verified'}
                        </div>
                        <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--warning-text)]">
                          {projectDetail.metrics.lateVerifiedActions}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-2)]">
                          {lang === 'zh' ? '不计入按期完成分子' : 'Excluded from on-time'}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--block-2)] p-3">
                        <div className="text-[11px] text-[var(--text-3)]">
                          {lang === 'zh' ? '批准延期措施' : 'Approved Extensions'}
                        </div>
                        <div className="mt-1 text-xl font-semibold tabular-nums">
                          {projectDetail.metrics.extendedActions}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-2)]">
                          {lang === 'zh' ? '保留原期限不改分母' : 'Original due preserved'}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--block-2)] p-3">
                        <div className="text-[11px] text-[var(--text-3)]">
                          {lang === 'zh' ? '风险接受单列' : 'Risk Accepted'}
                        </div>
                        <div className="mt-1 text-xl font-semibold tabular-nums">
                          {projectDetail.metrics.riskAcceptedFindings}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-2)]">
                          {lang === 'zh' ? '不计入整改完成数' : 'Not counted as remediated'}
                        </div>
                      </div>
                    </div>
                    <p className="text-[11px] text-[var(--text-3)]">
                      {projectDetail.metrics.methodology}
                    </p>
                  </div>
                ) : null}

                {/* Released Report Versions */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <FileText className="h-4 w-4 text-[var(--primary-text)]" />
                      {lang === 'zh' ? '已冻结审计报告版本' : 'Frozen Audit Report Versions'}
                    </div>
                    {(projectDetail?.reports || []).length === 0 ? (
                      <div className="rounded-xl bg-[var(--block-2)] p-4 text-xs text-[var(--text-3)]">
                        {lang === 'zh' ? '该项目尚未发布正式报告版本' : 'No report released yet'}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {projectDetail?.reports.map((rep) => (
                          <div
                            key={rep.id}
                            className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--text)]">
                                v{rep.versionNo} · {rep.title}
                              </span>
                              <StatusPill label={rep.status} tone="success" />
                            </div>
                            <p className="text-[var(--text-2)]">{rep.scopeLimitations}</p>
                            {rep.managementResponse ? (
                              <p className="text-[var(--text-2)]">
                                {lang === 'zh' ? '管理层回应：' : 'Management response: '}
                                {rep.managementResponse}
                              </p>
                            ) : null}
                            <div className="text-[11px] text-[var(--text-3)]">
                              {lang === 'zh' ? '签署复核人' : 'Released by'}: {rep.releasedByName} ·{' '}
                              {rep.releasedAt.slice(0, 10)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Audit Trail */}
                  <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <ShieldCheck className="h-4 w-4 text-[var(--info-text)]" />
                      {lang === 'zh' ? '不可篡改审计追踪日志' : 'Append-Only Audit Trail'}
                    </div>
                    <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                      {auditEvents.map((ev) => (
                        <div
                          key={ev.id}
                          className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[var(--text)]">
                              {ev.actorName} · <span className="font-mono">{ev.action}</span>
                            </span>
                            <span className="text-[10px] tabular-nums text-[var(--text-3)]">
                              {ev.createdAt.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          {ev.reason ? (
                            <div className="mt-0.5 text-[11px] text-[var(--text-2)]">{ev.reason}</div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            ) : null}

            {/* DEDICATED AUDITEE VIEW ("待我提供") */}
            {(tab === 'auditee' || me?.auditeeOnly) ? (
              <section className="space-y-4">
                <div className="flex items-center gap-2 rounded-2xl bg-[var(--info-soft)] px-4 py-3 text-xs text-[var(--info-text)]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{t('auditeeBanner')}</span>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                    <div className="text-sm font-semibold">
                      {lang === 'zh'
                        ? `待我提供的资料请求（${evidenceRequests.length}）`
                        : `My Evidence Requests (${evidenceRequests.length})`}
                    </div>
                    {evidenceRequests.length === 0 ? (
                      <div className="rounded-xl bg-[var(--block-2)] p-4 text-xs text-[var(--text-3)]">
                        {t('noData')}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {evidenceRequests.map((er) => (
                          <button
                            key={er.id}
                            type="button"
                            onClick={() => {
                              setEditingEvidence(er)
                              setEvidenceDrawerOpen(true)
                            }}
                            className="au-hover-block block w-full rounded-xl bg-[var(--block-2)] p-3 text-left"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="font-mono text-[11px] text-[var(--text-3)]">
                                  {er.projectCode}
                                </div>
                                <div className="text-[13px] font-medium text-[var(--text)]">
                                  {er.title}
                                </div>
                                <div className="mt-1 text-[11px] text-[var(--text-2)]">
                                  {t('dueDate')}: {er.dueDate} · {er.items.length}{' '}
                                  {lang === 'zh' ? '版已交文件' : 'revisions'}
                                </div>
                              </div>
                              <StatusPill
                                label={t(statusI18nKey(er.status))}
                                tone={statusTone(er.status)}
                              />
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                    <div className="text-sm font-semibold">
                      {lang === 'zh'
                        ? `待我确认与整改的发现（${findings.length}）`
                        : `My Assigned Findings (${findings.length})`}
                    </div>
                    {findings.length === 0 ? (
                      <div className="rounded-xl bg-[var(--block-2)] p-4 text-xs text-[var(--text-3)]">
                        {t('noData')}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {findings.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              setEditingFinding(f)
                              setFindingDrawerOpen(true)
                            }}
                            className="au-hover-block block w-full rounded-xl bg-[var(--block-2)] p-3 text-left"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="font-mono text-[11px] text-[var(--text-3)]">
                                  {f.code}
                                </div>
                                <div className="text-[13px] font-medium text-[var(--text)]">
                                  {f.title}
                                </div>
                              </div>
                              <StatusPill
                                label={t(statusI18nKey(f.status))}
                                tone={statusTone(f.status)}
                              />
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        )}
      </main>

      {/* Independent <Suspense> boundary per lazy drawer (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <ProjectDrawer
          open={projectDrawerOpen}
          project={editingProject}
          me={me}
          onClose={() => setProjectDrawerOpen(false)}
          onSaved={(pid) => void loadWorkspace(pid)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SamplingDrawer
          open={samplingOpen}
          projectId={selectedProjectId}
          populations={projectDetail?.populations || []}
          onClose={() => setSamplingOpen(false)}
          onChanged={() => void loadWorkspace(selectedProjectId)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <WorkpaperDrawer
          open={workpaperDrawerOpen}
          projectId={selectedProjectId}
          workpaper={editingWorkpaper}
          sampleItems={allSampleItems}
          me={me}
          onClose={() => setWorkpaperDrawerOpen(false)}
          onSaved={() => void loadWorkspace(selectedProjectId)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <FindingDrawer
          open={findingDrawerOpen}
          projectId={selectedProjectId}
          finding={editingFinding}
          highlightActionId={highlightActionId}
          me={me}
          onClose={() => {
            setFindingDrawerOpen(false)
            setHighlightActionId('')
          }}
          onSaved={() => void loadWorkspace(selectedProjectId)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <EvidenceDrawer
          open={evidenceDrawerOpen}
          projectId={selectedProjectId}
          request={editingEvidence}
          sampleItems={allSampleItems}
          me={me}
          onClose={() => setEvidenceDrawerOpen(false)}
          onSaved={() => void loadWorkspace(selectedProjectId)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ReportSettingsDrawer
          open={reportSettingsOpen}
          mode={reportSettingsMode}
          projectId={selectedProjectId}
          projectCode={projectDetail?.project.code || ''}
          onClose={() => setReportSettingsOpen(false)}
          onChanged={() => void loadWorkspace(selectedProjectId)}
        />
      </Suspense>

      {!isHostEnvironment() ? (
        <Toaster position="top-center" theme={theme} richColors />
      ) : null}
    </div>
  )
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )
  const [lang, setLang] = useState<Lang>('zh')
  const [bridgeReady, setBridgeReady] = useState(false)

  useEffect(() => {
    const cleanup = initHostBridge({
      onTheme: setTheme,
      onLang: setLang,
    })
    setBridgeReady(true)
    return cleanup
  }, [])

  return (
    <I18nProvider lang={lang}>
      <AuditWorkspace theme={theme} bridgeReady={bridgeReady} />
    </I18nProvider>
  )
}
