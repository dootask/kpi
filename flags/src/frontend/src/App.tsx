import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpDown,
  Play,
  Plus,
  Search,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AppSelect } from '@/components/AppSelect'
import { FlagCreateDrawer } from '@/components/FlagCreateDrawer'
import { FlagDetailDrawer } from '@/components/FlagDetailDrawer'
import { ImportExportDrawer } from '@/components/ImportExportDrawer'
import { KillSwitchDrawer } from '@/components/KillSwitchDrawer'
import { ReviewDiffDrawer } from '@/components/ReviewDiffDrawer'
import { SegmentDrawer } from '@/components/SegmentDrawer'
import { SimulatorDrawer } from '@/components/SimulatorDrawer'
import { CountPill, StatusBadge } from '@/components/StatusBadge'
import { HealthPage } from '@/pages/HealthPage'
import { ReleasesPage } from '@/pages/ReleasesPage'
import { SegmentsPage } from '@/pages/SegmentsPage'
import { api } from '@/lib/api'
import {
  openHostUserCard,
  useHost,
  useResolvedUsers,
} from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type {
  AuthUser,
  DashboardSummary,
  EnvKey,
  FlagRecord,
  FlagTemplate,
  RevisionRecord,
  SegmentRecord,
  TabKey,
} from '@/lib/types'

function BrandLogo() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 128 128"
      fill="none"
      className="shrink-0 rounded-[7px]"
      aria-hidden="true"
    >
      <rect width="128" height="128" rx="32" fill="#0F766E" />
      <g transform="translate(64 64) scale(0.85) translate(-64 -64)">
        <path
          d="M34 24V104"
          stroke="#FFFFFF"
          strokeWidth="9"
          strokeLinecap="round"
        />
        <path
          d="M34 30H88C92.4183 30 96 33.5817 96 38V68C96 72.4183 92.4183 76 88 76H34V30Z"
          stroke="#FFFFFF"
          strokeWidth="8"
          strokeLinejoin="round"
          fill="none"
        />
        <rect x="48" y="45" width="34" height="16" rx="8" fill="#FFFFFF" />
        <circle cx="74" cy="53" r="5" fill="#0F766E" />
      </g>
    </svg>
  )
}

function summarizeRollout(flag: FlagRecord): string {
  const st = flag.envState
  if (!st) return '—'
  if (st.killSwitch) return 'OFF (Kill Switch)'
  if (!st.enabled) return `OFF (${st.offVariant})`
  const activeRules = (st.rules ?? []).filter((r) => r.enabled)
  if (activeRules.length === 0) return `Default: ${st.defaultVariant}`
  const pcts = activeRules
    .map((r) => (r.percentage !== undefined && r.percentage !== null ? `${r.percentage}%` : '100%'))
    .slice(0, 2)
    .join(', ')
  return `${activeRules.length} rule${activeRules.length > 1 ? 's' : ''} (${pcts})`
}

export function App() {
  const t = useT()
  const { hosted, theme, status: hostStatus } = useHost()

  const [envKey, setEnvKey] = useState<EnvKey>(() => {
    const raw = new URLSearchParams(window.location.search).get('env')
    return raw === 'dev' || raw === 'staging' || raw === 'prod' ? raw : 'prod'
  })
  const [activeTab, setActiveTab] = useState<TabKey>('flags')
  const [me, setMe] = useState<AuthUser | null>(null)
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null)
  const [flags, setFlags] = useState<FlagRecord[]>([])
  const [segments, setSegments] = useState<SegmentRecord[]>([])
  const [templates, setTemplates] = useState<FlagTemplate[]>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)
  const deepLinkConsumed = useRef(false)

  // Filters
  const [searchQ, setSearchQ] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [cleanupOnly, setCleanupOnly] = useState(false)

  // Drawers state
  const [createOpen, setCreateOpen] = useState(false)
  const [detailFlag, setDetailFlag] = useState<FlagRecord | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [simOpen, setSimOpen] = useState(false)
  const [simFlagKey, setSimFlagKey] = useState<string | undefined>(undefined)
  const [killFlag, setKillFlag] = useState<FlagRecord | null>(null)
  const [killOpen, setKillOpen] = useState(false)
  const [reviewRev, setReviewRev] = useState<RevisionRecord | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [editSegment, setEditSegment] = useState<SegmentRecord | null>(null)
  const [segOpen, setSegOpen] = useState(false)
  const [ioOpen, setIoOpen] = useState(false)

  const loadAll = useCallback(async () => {
    try {
      const [meRes, flagsRes, segRes, tplRes] = await Promise.all([
        api.getMe(envKey),
        api.listFlags({
          env: envKey,
          q: searchQ,
          status: statusFilter,
          type: typeFilter,
          cleanupSoon: cleanupOnly,
        }),
        api.listSegments(envKey),
        api.listTemplates(),
      ])
      setMe(meRes.user)
      setDashboard(meRes.dashboard)
      setFlags(flagsRes.flags ?? [])
      setSegments(segRes.segments ?? [])
      setTemplates(tplRes.templates ?? [])
      setHasLoaded(true)
    } catch {
      setHasLoaded(true)
    }
  }, [envKey, searchQ, statusFilter, typeFilter, cleanupOnly])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadAll()
  }, [hostStatus, loadAll, refreshTick])

  // Consume deep-link query params (?flag=...&env=... or ?tab=segments&segment=...) from unified search
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const flagKey = (sp.get('flag') || sp.get('flag_key') || '').trim()
    const segmentKey = (sp.get('segment') || '').trim()
    const tabParam = (sp.get('tab') || '').trim()
    const envParam = (sp.get('env') || '').trim()

    if (!flagKey && !segmentKey && !tabParam && !envParam) return
    deepLinkConsumed.current = true

    const targetEnv: EnvKey =
      envParam === 'dev' || envParam === 'staging' || envParam === 'prod'
        ? envParam
        : envKey

    sp.delete('flag')
    sp.delete('flag_key')
    sp.delete('segment')
    sp.delete('tab')
    sp.delete('env')
    const nextSearch = sp.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (targetEnv !== envKey) {
      setEnvKey(targetEnv)
    }

    if (flagKey) {
      setActiveTab('flags')
      api
        .getFlag(flagKey, targetEnv)
        .then((res) => {
          setDetailFlag(res.flag)
          setDetailOpen(true)
        })
        .catch(() => {})
      return
    }

    if (segmentKey || tabParam === 'segments') {
      setActiveTab('segments')
      if (segmentKey) {
        api
          .listSegments(targetEnv)
          .then((res) => {
            const matched = (res.segments ?? []).find((s) => s.key === segmentKey)
            if (matched) {
              setEditSegment(matched)
              setSegOpen(true)
            }
          })
          .catch(() => {})
      }
    }
  }, [hasLoaded, envKey])

  const triggerRefresh = () => setRefreshTick((n) => n + 1)

  const ownerIds = useMemo(
    () => flags.map((f) => f.ownerUserid).filter((id) => id > 0),
    [flags],
  )
  const resolveUser = useResolvedUsers(ownerIds)

  const hasActiveFilter =
    searchQ.trim() !== '' ||
    statusFilter !== 'all' ||
    typeFilter !== 'all' ||
    cleanupOnly

  const tabs: Array<{ key: TabKey; label: string; badge?: number }> = [
    { key: 'flags', label: t('tabFlags') },
    { key: 'segments', label: t('tabSegments') },
    {
      key: 'releases',
      label: t('tabReleases'),
      badge: dashboard?.pendingReviews ?? 0,
    },
    { key: 'health', label: t('tabHealth') },
  ]

  return (
    <div className="flex min-h-[100dvh] flex-col">
      {!hosted && <Toaster theme={theme} position="top-center" richColors />}

      {/* Transparent Header aligned with host capsule */}
      <header className="ff-header shrink-0">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandLogo />
          <span className="truncate text-[15px] font-semibold text-[var(--text)]">
            {t('appTitle')}
          </span>

          {/* Desktop Persistent Environment Switcher */}
          <div
            className={`hidden shrink-0 items-center rounded-[12px] p-0.5 md:inline-flex ${
              envKey === 'prod'
                ? 'bg-[var(--danger-soft)]'
                : 'bg-[var(--fill)]'
            }`}
          >
            {(['dev', 'staging', 'prod'] as EnvKey[]).map((env) => {
              const active = envKey === env
              const label =
                env === 'dev'
                  ? t('envDev')
                  : env === 'staging'
                    ? t('envStaging')
                    : t('envProd')
              return (
                <button
                  key={env}
                  type="button"
                  onClick={() => setEnvKey(env)}
                  className={`inline-flex h-[26px] items-center gap-1 rounded-[10px] px-2 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                    active
                      ? env === 'prod'
                        ? 'bg-[var(--danger)] text-white font-semibold'
                        : 'bg-[var(--segment)] text-[var(--text)]'
                      : env === 'prod'
                        ? 'text-[var(--danger-text)] hover:text-[var(--danger-text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    active && env !== 'prod'
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {env === 'prod' && (
                    <span
                      className={`size-1.5 rounded-full ${
                        active ? 'bg-white' : 'bg-[var(--danger)]'
                      }`}
                    />
                  )}
                  <span>{label}</span>
                </button>
              )
            })}
          </div>

          {/* Desktop Primary Segmented Tabs */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden shrink-0 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <span>{tab.label}</span>
                  {tab.badge ? <CountPill count={tab.badge} /> : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right Primary Action aligned to capsule height */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSimFlagKey(flags[0]?.key)
              setSimOpen(true)
            }}
            className="hidden h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] ff-row-hover hover:text-[var(--text)] sm:inline-flex"
          >
            <Play className="size-3.5" />
            <span>{t('simulate')}</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white ff-hover-primary whitespace-nowrap select-none"
          >
            <Plus className="size-3.5" />
            <span className="hidden sm:inline">{t('newFlag')}</span>
            <span className="sm:hidden">{t('newFlagShort')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Dedicated Env Switcher + Tab Row */}
      <div className="shrink-0 space-y-2 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div
          className={`flex items-center rounded-[12px] p-0.5 ${
            envKey === 'prod' ? 'bg-[var(--danger-soft)]' : 'bg-[var(--fill)]'
          }`}
        >
          {(['dev', 'staging', 'prod'] as EnvKey[]).map((env) => {
            const active = envKey === env
            const label =
              env === 'dev'
                ? t('envDev')
                : env === 'staging'
                  ? t('envStaging')
                  : t('envProd')
            return (
              <button
                key={env}
                type="button"
                onClick={() => setEnvKey(env)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                  active
                    ? env === 'prod'
                      ? 'bg-[var(--danger)] text-white font-semibold'
                      : 'bg-[var(--segment)] text-[var(--text)]'
                    : env === 'prod'
                      ? 'text-[var(--danger-text)]'
                      : 'text-[var(--text-2)]'
                }`}
                style={
                  active && env !== 'prod'
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                {env === 'prod' && (
                  <span
                    className={`size-1.5 rounded-full ${
                      active ? 'bg-white' : 'bg-[var(--danger)]'
                    }`}
                  />
                )}
                <span>{label}</span>
              </button>
            )
          })}
        </div>
        <div className="ff-no-scrollbar flex overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((tab) => {
            const active = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span>{tab.label}</span>
                {tab.badge ? <CountPill count={tab.badge} /> : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area (Full-width fluid layout) */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        <div className="space-y-4">
          {/* Production Environment High-Visibility Warning */}
          {envKey === 'prod' && (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--danger-soft)] px-4 py-2.5 text-xs text-[var(--danger-text)]">
              <div className="flex items-center gap-2 font-medium">
                <ShieldAlert className="size-4 shrink-0" />
                <span>{t('prodBanner')}</span>
              </div>
              {dashboard && dashboard.pendingReviews > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('releases')}
                  className="shrink-0 rounded-full bg-[var(--danger)] px-2.5 py-1 text-[11px] font-semibold text-white"
                >
                  {dashboard.pendingReviews} {t('statusPendingReview')}
                </button>
              )}
            </div>
          )}

          {/* TAB 1: FLAGS */}
          {activeTab === 'flags' && (
            <div className="space-y-4">
              {/* KPI Grid */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="ff-card-hover rounded-2xl bg-[var(--block)] p-4">
                  <div className="text-xs text-[var(--text-3)]">
                    {t('kpiActive')}
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                      {dashboard?.activeFlags ?? 0}
                    </span>
                    <span className="text-xs text-[var(--text-3)] tabular-nums">
                      / {dashboard?.totalFlags ?? 0}
                    </span>
                  </div>
                </div>
                <div
                  onClick={() => setActiveTab('releases')}
                  className="ff-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
                >
                  <div className="text-xs text-[var(--text-3)]">
                    {t('kpiPending')}
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--warning-text)]">
                    {dashboard?.pendingReviews ?? 0}
                  </div>
                </div>
                <div
                  onClick={() =>
                    setStatusFilter((prev) =>
                      prev === 'killed' ? 'all' : 'killed',
                    )
                  }
                  className="ff-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
                >
                  <div className="text-xs text-[var(--text-3)]">
                    {t('kpiKilled')}
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--danger-text)]">
                    {dashboard?.killedFlags ?? 0}
                  </div>
                </div>
                <div
                  onClick={() => setCleanupOnly((prev) => !prev)}
                  className="ff-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
                >
                  <div className="text-xs text-[var(--text-3)]">
                    {t('kpiCleanup')}
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--text)]">
                    {dashboard?.cleanupDueCount ?? 0}
                  </div>
                </div>
              </div>

              {/* Search & Filter Toolbar */}
              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      type="text"
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder={t('searchPlaceholder')}
                      className="ff-input ff-input-surface pl-9"
                    />
                  </div>
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('allStatuses') },
                      { value: 'active', label: t('statusActive') },
                      { value: 'pending_review', label: t('statusPendingReview') },
                      { value: 'killed', label: t('statusKilled') },
                      { value: 'paused', label: t('statusPaused') },
                      { value: 'draft', label: t('statusDraft') },
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={typeFilter}
                    onValueChange={setTypeFilter}
                    options={[
                      { value: 'all', label: t('allTypes') },
                      { value: 'boolean', label: t('typeBoolean') },
                      { value: 'multivariate', label: t('typeMultivariate') },
                    ]}
                  />
                  {hasActiveFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQ('')
                        setStatusFilter('all')
                        setTypeFilter('all')
                        setCleanupOnly(false)
                      }}
                      className="inline-flex h-8 items-center rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                    >
                      {t('resetFilters')}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIoOpen(true)}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] ff-row-hover hover:text-[var(--text)]"
                  >
                    <ArrowUpDown className="size-3.5" />
                    <span>{t('importExport')}</span>
                  </button>
                </div>
              </div>

              {/* Flags Content: Loading Skeleton (initial only) / Empty / Desktop Table + Mobile Cards */}
              {!hasLoaded ? (
                <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-12 animate-pulse rounded-xl bg-[var(--fill)]"
                    />
                  ))}
                </div>
              ) : flags.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-3">
                  <SlidersHorizontal className="mx-auto size-8 text-[var(--text-3)]" />
                  <p className="text-sm text-[var(--text-2)]">{t('noFlags')}</p>
                  <button
                    type="button"
                    onClick={() => setCreateOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ff-hover-primary"
                  >
                    <Plus className="size-3.5" />
                    {t('createFirstFlag')}
                  </button>
                </div>
              ) : (
                <>
                  {/* Desktop Table (>= 768px) */}
                  <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[13px]">
                        <thead>
                          <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                            <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                              {t('colFlag')}
                            </th>
                            <th className="py-3 px-3 font-medium whitespace-nowrap">
                              {t('colType')}
                            </th>
                            <th className="py-3 px-3 font-medium whitespace-nowrap">
                              {t('colStatus')}
                            </th>
                            <th className="py-3 px-3 font-medium whitespace-nowrap">
                              {t('colRollout')}
                            </th>
                            <th className="py-3 px-3 font-medium whitespace-nowrap">
                              {t('colOwner')}
                            </th>
                            <th className="py-3 px-3 font-medium whitespace-nowrap">
                              {t('colCleanup')}
                            </th>
                            <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                              {t('colActions')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--separator)]">
                          {flags.map((flag) => {
                            const owner = resolveUser(flag.ownerUserid)
                            return (
                              <tr
                                key={flag.key}
                                onClick={() => {
                                  setDetailFlag(flag)
                                  setDetailOpen(true)
                                }}
                                className="ff-row-hover cursor-pointer transition-colors"
                              >
                                <td className="py-3 pl-4 pr-3">
                                  <div className="font-medium text-[var(--text)]">
                                    {flag.name}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-3)]">
                                    <span className="font-mono">{flag.key}</span>
                                    <span className="font-mono tabular-nums">
                                      rev #{flag.envState.currentRevision}
                                    </span>
                                    {flag.pendingRevId && (
                                      <span className="rounded-full bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                                        {t('statusPendingReview')}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap text-xs text-[var(--text-2)]">
                                  {flag.type === 'multivariate'
                                    ? t('typeMultivariate')
                                    : t('typeBoolean')}
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap">
                                  <StatusBadge status={flag.envState.status} />
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap font-mono text-xs text-[var(--text-2)] tabular-nums">
                                  {summarizeRollout(flag)}
                                  {flag.activeSteps > 0 && (
                                    <span className="ml-1.5 rounded-full bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] text-[var(--info-text)]">
                                      +{flag.activeSteps} plan
                                    </span>
                                  )}
                                </td>
                                <td
                                  className="py-3 px-3 whitespace-nowrap"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    if (flag.ownerUserid) {
                                      void openHostUserCard(flag.ownerUserid)
                                    }
                                  }}
                                >
                                  <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)] hover:text-[var(--text)]">
                                    {owner.avatar ? (
                                      <img
                                        src={owner.avatar}
                                        alt=""
                                        className="size-5 shrink-0 rounded-full object-cover"
                                      />
                                    ) : (
                                      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
                                        {(owner.nickname || flag.ownerName || '?')
                                          .slice(0, 1)
                                          .toUpperCase()}
                                      </span>
                                    )}
                                    <span className="max-w-28 truncate">
                                      {flag.ownerName || owner.nickname}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap font-mono text-xs text-[var(--text-3)] tabular-nums">
                                  {flag.cleanupDate || '—'}
                                </td>
                                <td
                                  className="py-3 pl-3 pr-4 text-right whitespace-nowrap"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSimFlagKey(flag.key)
                                        setSimOpen(true)
                                      }}
                                      title={t('simulate')}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                                    >
                                      <Play className="size-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDetailFlag(flag)
                                        setDetailOpen(true)
                                      }}
                                      title={t('configure')}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                                    >
                                      <Settings2 className="size-3.5" />
                                    </button>
                                    {!flag.envState.killSwitch && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setKillFlag(flag)
                                          setKillOpen(true)
                                        }}
                                        title={t('killSwitch')}
                                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                                      >
                                        <AlertTriangle className="size-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Mobile Cards (< 768px) */}
                  <div className="space-y-2.5 md:hidden">
                    {flags.map((flag) => (
                      <div
                        key={flag.key}
                        onClick={() => {
                          setDetailFlag(flag)
                          setDetailOpen(true)
                        }}
                        className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold">
                              {flag.name}
                            </div>
                            <div className="font-mono text-xs text-[var(--text-3)]">
                              {flag.key} · rev #{flag.envState.currentRevision}
                            </div>
                          </div>
                          <StatusBadge status={flag.envState.status} />
                        </div>

                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                          <span className="font-mono">
                            {summarizeRollout(flag)}
                          </span>
                          <span>
                            {flag.type === 'multivariate'
                              ? t('typeMultivariate')
                              : t('typeBoolean')}
                          </span>
                          {flag.cleanupDate && (
                            <span className="font-mono text-[var(--text-3)]">
                              {flag.cleanupDate}
                            </span>
                          )}
                        </div>

                        <div
                          className="flex items-center gap-2 pt-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setDetailFlag(flag)
                              setDetailOpen(true)
                            }}
                            className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--fill-button)] text-xs font-medium text-[var(--text)]"
                          >
                            <Settings2 className="size-3.5" />
                            {t('configure')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSimFlagKey(flag.key)
                              setSimOpen(true)
                            }}
                            className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)]"
                          >
                            <Play className="size-3.5" />
                            {t('simulate')}
                          </button>
                          {!flag.envState.killSwitch && (
                            <button
                              type="button"
                              onClick={() => {
                                setKillFlag(flag)
                                setKillOpen(true)
                              }}
                              className="inline-flex h-8 items-center justify-center rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                            >
                              <AlertTriangle className="size-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: SEGMENTS */}
          {activeTab === 'segments' && (
            <SegmentsPage
              envKey={envKey}
              segments={segments}
              onEdit={(seg) => {
                setEditSegment(seg)
                setSegOpen(true)
              }}
              onDeleted={triggerRefresh}
            />
          )}

          {/* TAB 3: RELEASES & AUDIT */}
          {activeTab === 'releases' && (
            <ReleasesPage
              envKey={envKey}
              refreshTick={refreshTick}
              onInspectRevision={(rev) => {
                setReviewRev(rev)
                setReviewOpen(true)
              }}
            />
          )}

          {/* TAB 4: SDK & HEALTH */}
          {activeTab === 'health' && (
            <HealthPage
              envKey={envKey}
              flags={flags}
              refreshTick={refreshTick}
            />
          )}
        </div>
      </main>

      {/* Drawers */}
      <FlagCreateDrawer
        open={createOpen}
        onOpenChange={setCreateOpen}
        templates={templates}
        existingFlags={flags}
        defaultOwner={
          me ? { userid: me.userid, nickname: me.nickname } : undefined
        }
        onCreated={triggerRefresh}
      />

      <FlagDetailDrawer
        open={detailOpen}
        onOpenChange={setDetailOpen}
        flag={detailFlag}
        envKey={envKey}
        allFlags={flags}
        segments={segments}
        onUpdated={triggerRefresh}
        onOpenSimulator={(f) => {
          setSimFlagKey(f.key)
          setSimOpen(true)
        }}
        onOpenKillSwitch={(f) => {
          setKillFlag(f)
          setKillOpen(true)
        }}
      />

      <SimulatorDrawer
        open={simOpen}
        onOpenChange={setSimOpen}
        envKey={envKey}
        flags={flags}
        initialFlagKey={simFlagKey}
      />

      <KillSwitchDrawer
        open={killOpen}
        onOpenChange={setKillOpen}
        flag={killFlag}
        envKey={envKey}
        onKilled={triggerRefresh}
      />

      <ReviewDiffDrawer
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        revision={reviewRev}
        currentUserId={me?.userid ?? 0}
        onDone={triggerRefresh}
      />

      <SegmentDrawer
        open={segOpen}
        onOpenChange={setSegOpen}
        envKey={envKey}
        segment={editSegment}
        onSaved={triggerRefresh}
      />

      <ImportExportDrawer
        open={ioOpen}
        onOpenChange={setIoOpen}
        envKey={envKey}
        onImported={triggerRefresh}
      />
    </div>
  )
}
export default App
