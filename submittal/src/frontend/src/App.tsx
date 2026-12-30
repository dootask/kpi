import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  Filter,
  Pause,
  Plus,
  RotateCcw,
  Upload,
} from 'lucide-react'
import { Toaster } from 'sonner'
import {
  exportSubmittalsCSV,
  fetchDashboard,
  fetchSubmittals,
  triggerBlobDownload,
} from '@/lib/api'
import { HostProvider, showToast, useHost } from '@/lib/dootask'
import { readEmbedFlags } from '@/lib/embed'
import { I18nProvider, useI18n } from '@/lib/i18n'
import type { DashboardData, Submittal, SubmittalDetail } from '@/lib/types'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import type { DetailTab } from '@/components/SubmittalDetailDrawer'

const CreateSubmittalDrawer = lazy(
  () => import('@/components/CreateSubmittalDrawer'),
)
const SubmittalDetailDrawer = lazy(
  () => import('@/components/SubmittalDetailDrawer'),
)
const CsvImportDrawer = lazy(() => import('@/components/CsvImportDrawer'))
const ShareLinkModal = lazy(() => import('@/components/ShareLinkModal'))
const PublicSharePage = lazy(() => import('@/components/PublicSharePage'))

type MainTab = 'submittals' | 'conditions' | 'dashboard'

function AppIcon() {
  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className="h-4 w-4"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <path d="m9 15 2 2 4-4" />
      </svg>
    </div>
  )
}

function SubmittalWorkbench() {
  const { locale, t } = useI18n()
  const { status: hostStatus, hosted } = useHost()
  const embedFlags = useMemo(() => readEmbedFlags(), [])

  const [activeTab, setActiveTab] = useState<MainTab>('submittals')
  const [items, setItems] = useState<Submittal[]>([])
  const [projects, setProjects] = useState<string[]>([])
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState(false)

  // Explicit filter state (NO global search: protocol!)
  const [projectFilter, setProjectFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [disciplineFilter, setDisciplineFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [revisionFilter, setRevisionFilter] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  // Drawers & Modals (each in independent <Suspense>)
  const [createOpen, setCreateOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [initialDetailTab, setInitialDetailTab] = useState<DetailTab>('overview')
  const [highlightRevisionId, setHighlightRevisionId] = useState<number | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareTarget, setShareTarget] = useState<SubmittalDetail | null>(null)
  const deepLinkConsumed = useRef(false)

  const activeFilterCount = [
    projectFilter !== 'all',
    typeFilter !== 'all',
    disciplineFilter !== 'all',
    statusFilter !== 'all',
    revisionFilter !== 'all',
    Boolean(dateFrom),
    Boolean(dateTo),
  ].filter(Boolean).length

  const resetFilters = () => {
    setProjectFilter('all')
    setTypeFilter('all')
    setDisciplineFilter('all')
    setStatusFilter('all')
    setRevisionFilter('all')
    setDateFrom('')
    setDateTo('')
  }

  const loadData = useCallback(async () => {
    if (hostStatus === 'loading') return
    if (!hasLoaded) setLoading(true)
    setAuthError(false)
    try {
      const [listRes, dashRes] = await Promise.all([
        fetchSubmittals({
          project: projectFilter,
          type: typeFilter,
          discipline: disciplineFilter,
          status: statusFilter,
          revision: revisionFilter,
          dateFrom,
          dateTo,
          page: 1,
          pageSize: 100,
        }),
        fetchDashboard(),
      ])
      setItems(listRes.items)
      setProjects(listRes.projects)
      setDashboard(dashRes)
      setHasLoaded(true)
    } catch (err) {
      const e = err as { status?: number; message?: string }
      if (e?.status === 401) {
        setAuthError(true)
      } else {
        await showToast('error', e?.message || 'Failed to load data')
      }
    } finally {
      setLoading(false)
    }
  }, [
    hostStatus,
    hasLoaded,
    projectFilter,
    typeFilter,
    disciplineFilter,
    statusFilter,
    revisionFilter,
    dateFrom,
    dateTo,
  ])

  useEffect(() => {
    if (embedFlags.shareToken) return
    void loadData()
  }, [embedFlags.shareToken, loadData])

  // Consume deep-link query params from global unified search (?submittal_id=&tab=&revision_id=&project=)
  useEffect(() => {
    if (embedFlags.shareToken || !hasLoaded || authError || deepLinkConsumed.current) {
      return
    }
    const sp = new URLSearchParams(window.location.search)
    const rawSubmittalId = sp.get('submittal_id')
    const rawTab = sp.get('tab')
    const rawRevisionId = sp.get('revision_id')
    const rawProject = sp.get('project')
    if (!rawSubmittalId && !rawProject && !rawTab && !rawRevisionId) {
      return
    }
    deepLinkConsumed.current = true
    sp.delete('submittal_id')
    sp.delete('tab')
    sp.delete('revision_id')
    sp.delete('project')
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (rawProject) {
      const targetProj = rawProject.trim()
      if (targetProj) {
        setActiveTab('submittals')
        setProjectFilter(targetProj)
      }
    }

    if (rawSubmittalId) {
      const parsedId = Number.parseInt(rawSubmittalId, 10)
      if (Number.isFinite(parsedId) && parsedId > 0) {
        const validTabs: DetailTab[] = [
          'overview',
          'revisions',
          'review',
          'conditions',
          'distribute',
        ]
        const nextTab =
          rawTab && validTabs.includes(rawTab as DetailTab)
            ? (rawTab as DetailTab)
            : 'overview'
        const parsedRevId = rawRevisionId
          ? Number.parseInt(rawRevisionId, 10)
          : Number.NaN
        setInitialDetailTab(nextTab)
        setHighlightRevisionId(
          Number.isFinite(parsedRevId) && parsedRevId > 0 ? parsedRevId : null,
        )
        setSelectedId(parsedId)
        setDetailOpen(true)
      }
    }
  }, [embedFlags.shareToken, hasLoaded, authError])

  if (embedFlags.shareToken) {
    return (
      <Suspense fallback={null}>
        <PublicSharePage
          token={embedFlags.shareToken}
          embed={embedFlags.embed}
          hideHeader={embedFlags.hideHeader}
        />
      </Suspense>
    )
  }

  const handleOpenDetail = (id: number) => {
    setInitialDetailTab('overview')
    setHighlightRevisionId(null)
    setSelectedId(id)
    setDetailOpen(true)
  }

  const handleExport = async () => {
    try {
      const blob = await exportSubmittalsCSV({
        project: projectFilter,
        type: typeFilter,
        discipline: disciplineFilter,
        status: statusFilter,
        revision: revisionFilter,
        dateFrom,
        dateTo,
      })
      triggerBlobDownload(blob, 'submittals-export.csv')
      await showToast('success', locale === 'zh' ? '已导出当前筛选 CSV' : 'CSV exported')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const navTabs: Array<{ key: MainTab; label: string; badge?: number }> = [
    { key: 'submittals', label: t('tabSubmittals'), badge: items.length },
    {
      key: 'conditions',
      label: t('tabConditions'),
      badge: dashboard?.metrics.openConditionsCount,
    },
    { key: 'dashboard', label: t('tabDashboard') },
  ]

  const projectOptions = [
    { value: 'all', label: t('allProjects') },
    ...projects.map((p) => ({ value: p, label: p })),
  ]
  const typeOptions = [
    { value: 'all', label: t('allTypes') },
    { value: 'sample', label: t('type_sample') },
    { value: 'material', label: t('type_material') },
    { value: 'equipment', label: t('type_equipment') },
    { value: 'plan', label: t('type_plan') },
    { value: 'shop_drawing', label: t('type_shop_drawing') },
    { value: 'method_statement', label: t('type_method_statement') },
  ]
  const disciplineOptions = [
    { value: 'all', label: t('allDisciplines') },
    { value: 'architecture', label: t('disc_architecture') },
    { value: 'structure', label: t('disc_structure') },
    { value: 'mep', label: t('disc_mep') },
    { value: 'fire', label: t('disc_fire') },
    { value: 'facade', label: t('disc_facade') },
    { value: 'landscape', label: t('disc_landscape') },
    { value: 'civil', label: t('disc_civil') },
  ]
  const statusOptions = [
    { value: 'all', label: t('allStatuses') },
    { value: 'draft', label: t('status_draft') },
    { value: 'precheck', label: t('status_precheck') },
    { value: 'under_review', label: t('status_under_review') },
    { value: 'revise_required', label: t('status_revise_required') },
    { value: 'approved_with_conditions', label: t('status_approved_with_conditions') },
    { value: 'approved', label: t('status_approved') },
    { value: 'distributed', label: t('status_distributed') },
    { value: 'superseded', label: t('status_superseded') },
  ]
  const revisionOptions = [
    { value: 'all', label: t('allRevisions') },
    { value: 'R1', label: 'R1' },
    { value: 'R2', label: 'R2' },
    { value: 'R3', label: 'R3' },
    { value: 'R4', label: 'R4' },
  ]

  return (
    <div className="flex h-full flex-col bg-transparent text-[var(--text)]">
      {/* Immersive Top Header */}
      {!embedFlags.hideHeader && (
        <header className="sub-header flex shrink-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5 md:gap-3">
            <AppIcon />
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('appName')}
            </h1>

            {/* Desktop Segmented Navigation */}
            <nav
              aria-label="Primary"
              className="hidden rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
            >
              {navTabs.map((tb) => (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => setActiveTab(tb.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    activeTab === tb.key
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    activeTab === tb.key
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  <span className="leading-none">{tb.label}</span>
                  {typeof tb.badge === 'number' && tb.badge > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                      <span>{tb.badge}</span>
                    </span>
                  )}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="hidden h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] md:inline-flex"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{t('importCsv')}</span>
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="hidden h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] md:inline-flex"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('exportCsv')}</span>
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)]"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>
                {locale === 'zh' ? '新建' : 'New'}
                <span className="hidden sm:inline">
                  {locale === 'zh' ? '报审' : ' Submittal'}
                </span>
              </span>
            </button>
          </div>
        </header>
      )}

      {/* Mobile Primary Tabs Bar */}
      {!embedFlags.hideHeader && (
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="grid grid-cols-3 rounded-[12px] bg-[var(--fill)] p-0.5">
            {navTabs.map((tb) => (
              <button
                key={tb.key}
                type="button"
                onClick={() => setActiveTab(tb.key)}
                className={`inline-flex h-[28px] items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === tb.key
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  activeTab === tb.key
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                <span className="truncate leading-none">{tb.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError && !hosted ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center">
            <FileCheck2 className="mx-auto h-8 w-8 text-[var(--text-3)]" />
            <div className="mt-2 text-sm font-medium text-[var(--text)]">
              {t('standaloneNotice')}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* TAB 1: SUBMITTAL REGISTER */}
            {activeTab === 'submittals' && (
              <>
                {/* Desktop Explicit Filter Bar */}
                <div className="hidden flex-wrap items-center gap-2 md:flex">
                  <AppSelect
                    variant="pill"
                    value={projectFilter}
                    onValueChange={setProjectFilter}
                    options={projectOptions}
                  />
                  <AppSelect
                    variant="pill"
                    value={typeFilter}
                    onValueChange={setTypeFilter}
                    options={typeOptions}
                  />
                  <AppSelect
                    variant="pill"
                    value={disciplineFilter}
                    onValueChange={setDisciplineFilter}
                    options={disciplineOptions}
                  />
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={statusOptions}
                  />
                  <AppSelect
                    variant="pill"
                    value={revisionFilter}
                    onValueChange={setRevisionFilter}
                    options={revisionOptions}
                  />
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      aria-label={t('dateFrom')}
                      className="sub-input h-8 w-34 text-xs"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                    />
                    <span className="text-xs text-[var(--text-3)]">–</span>
                    <input
                      type="date"
                      aria-label={t('dateTo')}
                      className="sub-input h-8 w-34 text-xs"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                    />
                  </div>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {t('reset')}
                    </button>
                  )}
                </div>

                {/* Mobile Compact Filter Trigger */}
                <div className="space-y-2.5 md:hidden">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setMobileFiltersOpen((v) => !v)}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium ${
                        activeFilterCount > 0
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--block)] text-[var(--text-2)]'
                      }`}
                    >
                      <Filter className="h-3.5 w-3.5" />
                      <span>{t('filters')}</span>
                      {activeFilterCount > 0 && (
                        <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                          <span>{activeFilterCount}</span>
                        </span>
                      )}
                    </button>
                    <div className="flex items-center gap-1.5">
                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={resetFilters}
                          className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {t('reset')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleExport}
                        className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {t('exportCsv')}
                      </button>
                    </div>
                  </div>

                  {mobileFiltersOpen && (
                    <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[var(--block)] p-3">
                      <AppSelect
                        value={projectFilter}
                        onValueChange={setProjectFilter}
                        options={projectOptions}
                      />
                      <AppSelect
                        value={disciplineFilter}
                        onValueChange={setDisciplineFilter}
                        options={disciplineOptions}
                      />
                      <AppSelect
                        value={typeFilter}
                        onValueChange={setTypeFilter}
                        options={typeOptions}
                      />
                      <AppSelect
                        value={statusFilter}
                        onValueChange={setStatusFilter}
                        options={statusOptions}
                      />
                      <AppSelect
                        value={revisionFilter}
                        onValueChange={setRevisionFilter}
                        options={revisionOptions}
                      />
                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => setMobileFiltersOpen(false)}
                          className="sub-btn-primary w-full"
                        >
                          {locale === 'zh' ? '应用筛选' : 'Apply'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Loading / Empty / List */}
                {loading && !hasLoaded ? (
                  <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-sm text-[var(--text-3)]">
                    {t('loading')}
                  </div>
                ) : items.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
                    <FileCheck2 className="mx-auto h-9 w-9 text-[var(--text-4)]" />
                    <div className="mt-2.5 text-sm font-medium text-[var(--text)]">
                      {t('emptyTitle')}
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-3)]">
                      {t('emptyDesc')}
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-[13px]">
                          <thead>
                            <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                              <th className="py-3 pr-2 pl-4 whitespace-nowrap">
                                {t('colSubmittalNo')}
                              </th>
                              <th className="px-2 py-3 whitespace-nowrap">
                                {t('colTitle')}
                              </th>
                              <th className="px-2 py-3 whitespace-nowrap">
                                {t('colDiscipline')}
                              </th>
                              <th className="px-2 py-3 whitespace-nowrap">
                                {t('colRevision')}
                              </th>
                              <th className="px-2 py-3 whitespace-nowrap">
                                {t('colStatus')}
                              </th>
                              <th className="px-2 py-3 whitespace-nowrap">
                                {t('colClock')}
                              </th>
                              <th className="px-2 py-3 text-right whitespace-nowrap">
                                {t('colConditions')}
                              </th>
                              <th className="py-3 pr-4 pl-2 text-right whitespace-nowrap">
                                {t('colDueDate')}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--separator)]">
                            {items.map((it) => (
                              <tr
                                key={it.id}
                                onClick={() => handleOpenDetail(it.id)}
                                className="sub-hover-block cursor-pointer"
                              >
                                <td className="py-3.5 pr-2 pl-4 font-mono text-xs font-medium whitespace-nowrap text-[var(--text)]">
                                  <div>{it.submittalNo}</div>
                                  <div className="mt-0.5 font-sans text-[11px] font-normal text-[var(--text-3)]">
                                    {it.projectName}
                                  </div>
                                </td>
                                <td className="max-w-[220px] px-2 py-3.5">
                                  <div className="truncate font-medium text-[var(--text)]">
                                    {it.title}
                                  </div>
                                  <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                                    {it.applicableZones || '—'} · {it.drawingRef || '—'}
                                  </div>
                                </td>
                                <td className="px-2 py-3.5 whitespace-nowrap">
                                  <div className="text-xs font-medium text-[var(--text)]">
                                    {t(`disc_${it.discipline}`)}
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                    {t(`type_${it.submittalType}`)}
                                  </div>
                                </td>
                                <td className="px-2 py-3.5 whitespace-nowrap">
                                  <span className="inline-flex rounded-md bg-[var(--fill)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text)]">
                                    {it.currentRevisionCode}
                                  </span>
                                </td>
                                <td className="px-2 py-3.5 whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <StatusBadge status={it.status} />
                                    {it.isOverdue && (
                                      <span className="rounded-full bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--danger-text)]">
                                        {t('overdueTag')}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-2 py-3.5 text-xs whitespace-nowrap tabular-nums text-[var(--text-2)]">
                                  <div className="flex items-center gap-1">
                                    {it.clockPausedAt ? (
                                      <Pause className="h-3.5 w-3.5 text-[var(--warning-text)]" />
                                    ) : (
                                      <Clock className="h-3.5 w-3.5 text-[var(--text-3)]" />
                                    )}
                                    <span>
                                      {it.workdayClockDays} {t('workdaysUnit')}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-2 py-3.5 text-right whitespace-nowrap tabular-nums">
                                  {it.openConditionCount > 0 ? (
                                    <span className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[var(--warning-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                                      <span>{it.openConditionCount}</span>
                                    </span>
                                  ) : (
                                    <span className="text-xs text-[var(--text-3)]">0</span>
                                  )}
                                </td>
                                <td className="py-3.5 pr-4 pl-2 text-right font-mono text-xs whitespace-nowrap tabular-nums text-[var(--text-2)]">
                                  {it.dueDate || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Mobile Color-Block Cards */}
                    <div className="space-y-2.5 md:hidden">
                      {items.map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => handleOpenDetail(it.id)}
                          className="sub-card-hover block w-full rounded-2xl bg-[var(--block)] p-4 text-left"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-3)]">
                                <span>{it.submittalNo}</span>
                                <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-semibold text-[var(--text)]">
                                  {it.currentRevisionCode}
                                </span>
                              </div>
                              <div className="mt-1 line-clamp-2 text-sm font-semibold text-[var(--text)]">
                                {it.title}
                              </div>
                            </div>
                            <StatusBadge status={it.status} />
                          </div>

                          <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                            <span>{it.projectName}</span>
                            <span>{t(`disc_${it.discipline}`)}</span>
                            <span>{it.applicableZones || '—'}</span>
                            <span className="tabular-nums">
                              {it.workdayClockDays} {t('workdaysUnit')}
                            </span>
                            {it.openConditionCount > 0 && (
                              <span className="font-medium text-[var(--warning-text)]">
                                {it.openConditionCount} {t('colConditions')}
                              </span>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}

            {/* TAB 2: OPEN CONDITIONS & DISTRIBUTION QUEUE */}
            {activeTab === 'conditions' && dashboard && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '待闭环批准条件清单' : 'Open Approval Conditions'}
                    </h2>
                    <span className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[var(--warning-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                      <span>{dashboard.openConditions.length}</span>
                    </span>
                  </div>
                  {dashboard.openConditions.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[var(--text-3)]">
                      <CheckCircle2 className="mx-auto mb-1.5 h-6 w-6 text-[var(--primary-text)]" />
                      {locale === 'zh' ? '所有批准条件均已关闭' : 'All approval conditions closed'}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {dashboard.openConditions.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleOpenDetail(c.submittalId)}
                          className="sub-hover-block block w-full rounded-xl bg-[var(--block-2)] p-3 text-left text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-[var(--text)]">{c.title}</span>
                            <span className="shrink-0 font-mono text-[11px] text-[var(--warning-text)]">
                              {c.dueDate || '—'}
                            </span>
                          </div>
                          <div className="mt-1 text-[var(--text-2)]">{c.description}</div>
                          <div className="mt-1.5 text-[11px] text-[var(--text-3)]">
                            {locale === 'zh' ? '责任人：' : 'Owner: '}
                            {c.ownerName}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '需优先跟进报审（逾期 / 预检 / 审查中）' : 'Priority Action Queue'}
                    </h2>
                    <span className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                      <span>{dashboard.urgentSubmittals.length}</span>
                    </span>
                  </div>
                  <div className="space-y-2">
                    {dashboard.urgentSubmittals.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => handleOpenDetail(it.id)}
                        className="sub-hover-block flex w-full items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3 text-left text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-[var(--text-3)]">
                              {it.submittalNo} ({it.currentRevisionCode})
                            </span>
                            {it.isOverdue && (
                              <AlertTriangle className="h-3.5 w-3.5 text-[var(--danger-text)]" />
                            )}
                          </div>
                          <div className="mt-0.5 truncate font-medium text-[var(--text)]">
                            {it.title}
                          </div>
                        </div>
                        <StatusBadge status={it.status} />
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* TAB 3: METRICS & DASHBOARD */}
            {activeTab === 'dashboard' && dashboard && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  {[
                    {
                      label: t('kpiFirstPass'),
                      value: `${dashboard.metrics.firstPassRate}%`,
                      tone: 'text-[var(--primary-text)]',
                    },
                    {
                      label: t('kpiAvgRounds'),
                      value: `${dashboard.metrics.averageRounds} ${t('roundsUnit')}`,
                      tone: 'text-[var(--text)]',
                    },
                    {
                      label: t('kpiOverdue'),
                      value: String(dashboard.metrics.overdueCount),
                      tone:
                        dashboard.metrics.overdueCount > 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--primary-text)]',
                    },
                    {
                      label: t('kpiAvgClosure'),
                      value: `${dashboard.metrics.avgConditionClosureHours} ${t('hoursUnit')}`,
                      tone: 'text-[var(--text)]',
                    },
                    {
                      label: t('kpiWorkdayAvg'),
                      value: `${dashboard.metrics.avgWorkdayClockDays} ${t('workdaysUnit')}`,
                      tone: 'text-[var(--info-text)]',
                    },
                    {
                      label: t('kpiOpenConds'),
                      value: String(dashboard.metrics.openConditionsCount),
                      tone:
                        dashboard.metrics.openConditionsCount > 0
                          ? 'text-[var(--warning-text)]'
                          : 'text-[var(--primary-text)]',
                    },
                    {
                      label: t('kpiPendingAck'),
                      value: String(dashboard.metrics.pendingAcknowledgements),
                      tone: 'text-[var(--text)]',
                    },
                    {
                      label: t('kpiSuperseded'),
                      value: String(dashboard.metrics.supersededRevisionsCount),
                      tone: 'text-[var(--text-2)]',
                    },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="sub-card-hover rounded-2xl bg-[var(--block)] p-4"
                    >
                      <div className="text-xs text-[var(--text-3)]">{kpi.label}</div>
                      <div className={`mt-1.5 text-xl font-semibold tabular-nums ${kpi.tone}`}>
                        {kpi.value}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                    <h2 className="mb-3 text-sm font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '按专业分布' : 'By Discipline'}
                    </h2>
                    <div className="space-y-2.5">
                      {Object.entries(dashboard.metrics.disciplineCounts).map(
                        ([disc, cnt]) => {
                          const pct =
                            dashboard.metrics.totalSubmittals > 0
                              ? Math.round((cnt / dashboard.metrics.totalSubmittals) * 100)
                              : 0
                          return (
                            <div key={disc} className="space-y-1 text-xs">
                              <div className="flex justify-between">
                                <span className="text-[var(--text-2)]">
                                  {t(`disc_${disc}`)}
                                </span>
                                <span className="font-medium tabular-nums text-[var(--text)]">
                                  {cnt} ({pct}%)
                                </span>
                              </div>
                              <div className="h-2 overflow-hidden rounded-full bg-[var(--fill)]">
                                <div
                                  className="h-full rounded-full bg-[var(--brand)]"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          )
                        },
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                    <h2 className="mb-3 text-sm font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '近期报审动态' : 'Recent Activity'}
                    </h2>
                    <div className="space-y-2">
                      {dashboard.recentEvents.slice(0, 8).map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => handleOpenDetail(ev.submittalId)}
                          className="sub-hover-block flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-medium text-[var(--text)]">
                              {ev.actorName}
                            </span>
                            <span className="ml-1.5 text-[var(--text-2)]">
                              {ev.summary}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-[var(--text-3)]">
                            {ev.createdAt.slice(5, 16).replace('T', ' ')}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Independent <Suspense> per lazy drawer/modal per UI_GUIDELINES §4.3 */}
      <Suspense fallback={null}>
        <CreateSubmittalDrawer
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          projects={projects}
          onCreated={(d) => {
            void loadData()
            setSelectedId(d.submittal.id)
            setDetailOpen(true)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SubmittalDetailDrawer
          open={detailOpen}
          submittalId={selectedId}
          initialTab={initialDetailTab}
          highlightRevisionId={highlightRevisionId}
          onClose={() => setDetailOpen(false)}
          onChanged={() => void loadData()}
          onOpenShare={(d) => {
            setShareTarget(d)
            setShareOpen(true)
          }}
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
        <ShareLinkModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          submittal={shareTarget?.submittal ?? null}
          existingLinks={shareTarget?.shareLinks ?? []}
          onCreated={() => {
            if (shareTarget) void loadData()
          }}
        />
      </Suspense>
    </div>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <HostProvider>
        <SubmittalWorkbench />
        <Toaster position="top-center" richColors />
      </HostProvider>
    </I18nProvider>
  )
}
