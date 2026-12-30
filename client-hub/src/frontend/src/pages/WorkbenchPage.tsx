import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FolderKanban,
  LayoutGrid,
  LayoutTemplate,
  List,
  Lock,
  MessageSquare,
  Package,
  Plus,
  RotateCcw,
  Search,
  Share2,
} from 'lucide-react'
import { clientHubApi } from '@/lib/api'
import { openExternalUrl, showToast } from '@/lib/dootask'
import { buildPortalUrl } from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import { useUsers } from '@/lib/use-users'
import type {
  AuthUser,
  KpiSummary,
  ProjectRecord,
  ProjectTemplateRecord,
} from '@/lib/types'
import { formatDateTime } from '@/lib/utils'
import { AppSelect } from '@/components/AppSelect'
import {
  ProjectDetailDrawer,
  type ProjectDetailTab,
} from '@/components/ProjectDetailDrawer'
import { ProjectFormDrawer } from '@/components/ProjectFormDrawer'
import { ShareModal } from '@/components/ShareModal'
import { ProjectStatusBadge } from '@/components/StatusBadges'
import { TemplateLibraryDrawer } from '@/components/TemplateLibraryDrawer'
import { UserChip } from '@/components/UserChip'

function AppLogoBox() {
  return (
    <span
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
      style={{ backgroundColor: '#2A74E8' }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 128 128" fill="none" className="h-5 w-5">
        <rect x="20" y="24" width="88" height="80" rx="16" fill="#FFFFFF" />
        <rect x="32" y="36" width="30" height="8" rx="4" fill="#2A74E8" />
        <rect
          x="32"
          y="56"
          width="32"
          height="7"
          rx="3.5"
          fill="#2A74E8"
          fillOpacity="0.3"
        />
        <rect
          x="32"
          y="71"
          width="24"
          height="7"
          rx="3.5"
          fill="#2A74E8"
          fillOpacity="0.3"
        />
        <circle cx="85" cy="74" r="17" fill="#2A74E8" />
        <path
          d="M78 74.2L82.8 79L92.5 69"
          stroke="#FFFFFF"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

export function WorkbenchPage({
  currentUser,
}: {
  currentUser: AuthUser | null
}) {
  const { t, locale } = useI18n()
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  const [templates, setTemplates] = useState<ProjectTemplateRecord[]>([])
  const [kpi, setKpi] = useState<KpiSummary>({
    activeProjects: 0,
    pendingAcceptances: 0,
    deliveredPackages: 0,
    unreadClientComments: 0,
    pendingRequestReviews: 0,
    totalProjects: 0,
    totalDownloads: 0,
  })
  const [hasLoaded, setHasLoaded] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')

  // Drawers & Modals
  const [formOpen, setFormOpen] = useState(false)
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(
    null,
  )
  const [initialTemplateId, setInitialTemplateId] = useState('')
  const [templateDrawerOpen, setTemplateDrawerOpen] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  const [detailInitialTab, setDetailInitialTab] =
    useState<ProjectDetailTab>('milestones')
  const [shareOpen, setShareOpen] = useState(false)
  const [shareProject, setShareProject] = useState<ProjectRecord | null>(null)

  const loadTemplates = useCallback(async () => {
    try {
      const res = await clientHubApi.listTemplates()
      setTemplates(res.templates)
    } catch {
      // ignore if unauthenticated preview
    }
  }, [])

  useEffect(() => {
    void loadTemplates()
  }, [loadTemplates])

  const loadProjects = useCallback(async () => {
    try {
      const res = await clientHubApi.listProjects({
        search: search.trim(),
        status: statusFilter,
      })
      setProjects(res.projects)
      setKpi(res.kpi)
      setHasLoaded(true)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Load failed', 'error')
      setHasLoaded(true)
    }
  }, [search, statusFilter])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadProjects()
    }, hasLoaded ? 150 : 0)
    return () => clearTimeout(timer)
  }, [loadProjects, hasLoaded])

  // Deep link via ?project_id=... / ?projectId=... & optional ?tab=... (from notifications & unified search)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const qs = new URLSearchParams(window.location.search)
    const pid = qs.get('project_id') || qs.get('projectId')
    const rawTab = qs.get('tab')
    if (pid) {
      const validTabs: ProjectDetailTab[] = [
        'milestones',
        'requests',
        'deliverables',
        'updates',
        'comments',
        'security',
      ]
      const resolvedTab: ProjectDetailTab =
        rawTab && validTabs.includes(rawTab as ProjectDetailTab)
          ? (rawTab as ProjectDetailTab)
          : 'milestones'
      setDetailInitialTab(resolvedTab)
      setSelectedProjectId(pid)
      setDetailOpen(true)
      qs.delete('project_id')
      qs.delete('projectId')
      qs.delete('tab')
      const nextSearch = qs.toString()
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
      window.history.replaceState({}, '', nextUrl)
    }
  }, [])

  const ownerIds = useMemo(
    () => projects.map((p) => p.ownerId).filter((id) => id > 0),
    [projects],
  )
  const userOf = useUsers(ownerIds)

  const hasFilters = search.trim() !== '' || statusFilter !== 'all'
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'

  const statusOptions = [
    { value: 'all', label: t('statusAll') },
    { value: 'preparing', label: t('status.preparing') },
    { value: 'delivering', label: t('status.delivering') },
    { value: 'accepting', label: t('status.accepting') },
    { value: 'completed', label: t('status.completed') },
    { value: 'archived', label: t('status.archived') },
  ]

  const kpiCards = [
    {
      key: 'active',
      label: t('kpiActiveProjects'),
      value: kpi.activeProjects,
      icon: FolderKanban,
      tone: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    {
      key: 'pending',
      label: t('kpiPendingAcceptances'),
      value: kpi.pendingAcceptances,
      icon: CheckCircle2,
      tone: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    {
      key: 'packages',
      label: t('kpiDeliveredPackages'),
      value: kpi.deliveredPackages,
      icon: Package,
      tone: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    {
      key: 'comments',
      label: t('kpiUnreadMessages'),
      value: kpi.unreadClientComments,
      icon: MessageSquare,
      tone: 'bg-[var(--violet-soft)] text-[var(--violet-text)]',
    },
  ]

  return (
    <div className="flex min-h-dvh w-full flex-col bg-transparent text-[var(--text)]">
      {/* Transparent Header aligned to host capsule center */}
      <header
        data-testid="workbench-header"
        className="ch-header flex shrink-0 items-center justify-between gap-3"
      >
        <div className="flex h-[var(--capsule-height,30px)] min-w-0 items-center gap-2.5">
          <AppLogoBox />
          <h1 className="truncate text-[16px] font-semibold leading-none text-[var(--text)]">
            {t('appTitle')}
          </h1>
        </div>

        <div className="flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-2">
          <button
            type="button"
            data-testid="template-library-btn"
            onClick={() => {
              void loadTemplates()
              setTemplateDrawerOpen(true)
            }}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-[13px] font-medium leading-none text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)] select-none"
          >
            <LayoutTemplate className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" />
            <span className="hidden sm:inline">{t('templateLibrary')}</span>
            <span className="sm:hidden">{t('templateLibraryShort')}</span>
          </button>
          <button
            type="button"
            data-testid="new-project-btn"
            onClick={() => {
              setEditingProject(null)
              setInitialTemplateId('')
              setFormOpen(true)
            }}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3 text-[13px] font-medium leading-none text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] select-none"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{t('newProject')}</span>
            <span className="sm:hidden">{t('newProjectShort')}</span>
          </button>
        </div>
      </header>

      {/* Full-width Main Content (exact 16px desktop top padding, 0px mobile) */}
      <main
        data-testid="workbench-main"
        className="min-w-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]"
      >
        {/* KPI Overview Grid */}
        <section
          data-testid="first-content-block"
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          {kpiCards.map((card) => {
            const Icon = card.icon
            return (
              <div
                key={card.key}
                className="ch-card-hover flex items-center justify-between gap-3 rounded-2xl bg-[var(--block)] px-4 py-3.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-[var(--text-3)]">
                    {card.label}
                  </div>
                  <div className="mt-1 text-2xl font-semibold leading-tight tabular-nums text-[var(--text)]">
                    {card.value}
                  </div>
                </div>
                <span
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${card.tone}`}
                >
                  <Icon className="h-4 w-4" />
                </span>
              </div>
            )
          })}
        </section>

        {/* Search, Filter & View Switch Toolbar */}
        <section className="mt-4 flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <div className="flex h-8 pointer-coarse:h-10 min-w-0 flex-1 basis-full items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--block)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] md:max-w-sm md:basis-auto">
              <Search className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full min-w-0 bg-transparent text-[13px] pointer-coarse:text-[16px] text-[var(--text)] outline-none placeholder:text-[var(--text-3)]"
              />
            </div>

            <div className="w-auto min-w-[120px]">
              <AppSelect
                variant="pill"
                value={statusFilter}
                onValueChange={setStatusFilter}
                options={statusOptions}
              />
            </div>

            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('')
                  setStatusFilter('all')
                }}
                className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t('reset')}</span>
              </button>
            )}
          </div>

          {/* Desktop Card / List Segmented Switch (concentric 12px / 10px) */}
          <div className="hidden shrink-0 items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none md:inline-flex">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                viewMode === 'cards'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={
                viewMode === 'cards'
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
              <span>{t('viewCards')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                viewMode === 'table'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={
                viewMode === 'table'
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              <List className="h-3.5 w-3.5 shrink-0" />
              <span>{t('viewTable')}</span>
            </button>
          </div>
        </section>

        {/* Project List / Cards */}
        <section className="mt-4">
          {!hasLoaded ? (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-44 rounded-2xl bg-[var(--block)] p-5 opacity-70"
                />
              ))}
            </div>
          ) : projects.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
              <FolderKanban className="h-10 w-10 text-[var(--text-4)]" />
              <h2 className="mt-3 text-[15px] font-semibold text-[var(--text)]">
                {hasFilters ? t('emptySearchTitle') : t('emptyProjectsTitle')}
              </h2>
              <p className="mt-1 max-w-md text-[13px] text-[var(--text-3)]">
                {hasFilters ? t('emptySearchDesc') : t('emptyProjectsDesc')}
              </p>
              {!hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingProject(null)
                    setFormOpen(true)
                  }}
                  className="mt-4 inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
                >
                  <Plus className="h-4 w-4" />
                  <span>{t('newProject')}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop Table View (when viewMode === 'table') */}
              {viewMode === 'table' && (
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                          <th className="whitespace-nowrap py-3 pr-3 pl-4">
                            {t('colProject')}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {t('colStatus')}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {t('colOwner')}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {t('colProgress')}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {t('colSecurity')}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3 text-right">
                            {t('colDeliverables')}
                          </th>
                          <th className="whitespace-nowrap py-3 pr-4 pl-3 text-right">
                            {t('colActions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {projects.map((p) => {
                          const pct =
                            p.milestoneTotal > 0
                              ? Math.round(
                                  (p.milestoneApproved / p.milestoneTotal) * 100,
                                )
                              : 0
                          return (
                            <tr
                              key={p.id}
                              onClick={() => {
                                setSelectedProjectId(p.id)
                                setDetailOpen(true)
                              }}
                              className="ch-row-hover cursor-pointer transition-colors"
                            >
                              <td className="py-3 pr-3 pl-4">
                                <div className="flex items-center gap-2.5">
                                  <span
                                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: p.accentColor }}
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                                      <span className="truncate">{p.name}</span>
                                      {p.pendingRequestReview > 0 && (
                                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                                          <span>{p.pendingRequestReview}</span>
                                        </span>
                                      )}
                                      {p.unreadClientComments > 0 && (
                                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--info-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--info-text)]">
                                          <span>{p.unreadClientComments}</span>
                                        </span>
                                      )}
                                    </div>
                                    <div className="truncate text-xs text-[var(--text-3)]">
                                      {p.clientName}
                                      {p.contactName ? ` · ${p.contactName}` : ''}
                                      {p.lastClientVisitAt
                                        ? ` · ${t('lastClientVisit')} ${formatDateTime(p.lastClientVisitAt, locale)}`
                                        : ''}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                <ProjectStatusBadge status={p.status} />
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                <UserChip user={userOf(p.ownerId, p.ownerName)} />
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--fill)]">
                                    <div
                                      className="h-full rounded-full bg-[var(--brand)]"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <span className="text-xs tabular-nums text-[var(--text-2)]">
                                    {p.milestoneApproved}/{p.milestoneTotal}
                                  </span>
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                {!p.portalEnabled ? (
                                  <span className="text-xs text-[var(--danger-text)]">
                                    {t('portalDisabled')}
                                  </span>
                                ) : p.hasPasscode ? (
                                  <span className="inline-flex items-center gap-1 text-xs text-[var(--warning-text)]">
                                    <Lock className="h-3.5 w-3.5" />
                                    <span>{t('passcodeProtected')}</span>
                                  </span>
                                ) : (
                                  <span className="text-xs text-[var(--text-3)]">
                                    {t('directAccess')}
                                  </span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-[var(--text-2)]">
                                {p.deliverableCount}
                              </td>
                              <td className="whitespace-nowrap py-3 pr-4 pl-3 text-right">
                                <div
                                  className="inline-flex items-center gap-1"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setShareProject(p)
                                      setShareOpen(true)
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                                  >
                                    <Share2 className="h-3.5 w-3.5" />
                                    <span>{t('share')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openExternalUrl(
                                        buildPortalUrl(origin, p.shareToken),
                                      )
                                    }
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                                    title={t('openPortal')}
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Card View (always on mobile <768px; on desktop when viewMode === 'cards') */}
              <div
                className={
                  viewMode === 'table'
                    ? 'grid grid-cols-1 gap-3 md:hidden'
                    : 'grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3'
                }
              >
                {projects.map((p) => {
                  const pct =
                    p.milestoneTotal > 0
                      ? Math.round(
                          (p.milestoneApproved / p.milestoneTotal) * 100,
                        )
                      : 0
                  return (
                    <article
                      key={p.id}
                      data-testid={`project-card-${p.id}`}
                      onClick={() => {
                        setSelectedProjectId(p.id)
                        setDetailOpen(true)
                      }}
                      className="ch-card-hover flex cursor-pointer flex-col justify-between rounded-2xl bg-[var(--block)] p-4 md:p-5"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: p.accentColor }}
                              />
                              <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
                                {p.name}
                              </h2>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                              <span className="truncate">{p.clientName}</span>
                              {p.contactName && <span>{p.contactName}</span>}
                            </div>
                          </div>
                          <ProjectStatusBadge status={p.status} />
                        </div>

                        {p.description && (
                          <p className="line-clamp-2 text-[13px] leading-relaxed text-[var(--text-2)]">
                            {p.description}
                          </p>
                        )}

                        {/* Milestone Progress Bar */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[var(--text-3)]">
                              {t('milestonesProgress', {
                                done: p.milestoneApproved,
                                total: p.milestoneTotal,
                              })}
                            </span>
                            <span className="font-medium tabular-nums text-[var(--text-2)]">
                              {pct}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                            <div
                              className="h-full rounded-full bg-[var(--brand)] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        {/* Status & Activity Pills */}
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {p.hasPasscode && (
                            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)]">
                              <Lock className="h-3 w-3" />
                              <span>{t('passcodeProtected')}</span>
                            </span>
                          )}
                          {p.milestonePendingAcceptance > 0 && (
                            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)]">
                              <span>
                                {t('pendingAcceptBadge', {
                                  n: p.milestonePendingAcceptance,
                                })}
                              </span>
                            </span>
                          )}
                          {p.pendingRequestReview > 0 && (
                            <span
                              data-testid={`pending-review-badge-${p.id}`}
                              className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)]"
                            >
                              <ClipboardCheck className="h-3 w-3" />
                              <span>
                                {t('pendingReviewBadge', {
                                  n: p.pendingRequestReview,
                                })}
                              </span>
                            </span>
                          )}
                          {p.unreadClientComments > 0 && (
                            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--info-soft)] px-2 text-[11px] font-medium text-[var(--info-text)]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[var(--info)]" />
                              <span>
                                {t('newMessagesBadge', {
                                  n: p.unreadClientComments,
                                })}
                              </span>
                            </span>
                          )}
                          <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                            {t('visitsCount', { n: p.portalVisits })}
                          </span>
                          <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                            {t('downloadsCount', { n: p.downloadCount })}
                          </span>
                        </div>

                        {/* Last Client Visit Read Receipt */}
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-3)] tabular-nums">
                          <Clock className="h-3 w-3 shrink-0" />
                          <span>
                            {t('lastClientVisit')}：
                            {p.lastClientVisitAt
                              ? formatDateTime(p.lastClientVisitAt, locale)
                              : t('neverVisited')}
                          </span>
                        </div>
                      </div>

                      <div
                        className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--separator)] pt-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <UserChip user={userOf(p.ownerId, p.ownerName)} />
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            data-testid={`share-btn-${p.id}`}
                            onClick={() => {
                              setShareProject(p)
                              setShareOpen(true)
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                          >
                            <Share2 className="h-3.5 w-3.5" />
                            <span>{t('share')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openExternalUrl(
                                buildPortalUrl(origin, p.shareToken),
                              )
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                            title={t('openPortal')}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            </>
          )}
        </section>
      </main>

      {/* Create / Edit Project Drawer */}
      <ProjectFormDrawer
        open={formOpen}
        project={editingProject}
        templates={templates}
        initialTemplateId={initialTemplateId}
        currentUser={currentUser}
        onOpenChange={setFormOpen}
        onSaved={() => {
          void loadProjects()
        }}
      />

      {/* Project Template Library Drawer */}
      <TemplateLibraryDrawer
        open={templateDrawerOpen}
        templates={templates}
        onOpenChange={setTemplateDrawerOpen}
        onUseTemplate={(tpl) => {
          setEditingProject(null)
          setInitialTemplateId(tpl.id)
          setFormOpen(true)
        }}
        onTemplatesChanged={() => {
          void loadTemplates()
        }}
      />

      {/* Project Detail Hub Drawer */}
      <ProjectDetailDrawer
        open={detailOpen}
        projectId={selectedProjectId}
        initialTab={detailInitialTab}
        onOpenChange={setDetailOpen}
        onEditProject={(proj) => {
          setEditingProject(proj)
          setInitialTemplateId('')
          setFormOpen(true)
        }}
        onOpenShare={(proj) => {
          setShareProject(proj)
          setShareOpen(true)
        }}
        onTemplatesChanged={() => {
          void loadTemplates()
        }}
        onProjectChanged={() => {
          void loadProjects()
        }}
        onProjectDeleted={() => {
          setSelectedProjectId(null)
          void loadProjects()
        }}
      />

      {/* Dual-Tab Share & Embed Modal */}
      <ShareModal
        open={shareOpen}
        project={shareProject}
        onOpenChange={setShareOpen}
        onProjectUpdated={(updated) => {
          setShareProject(updated)
          void loadProjects()
        }}
      />
    </div>
  )
}
