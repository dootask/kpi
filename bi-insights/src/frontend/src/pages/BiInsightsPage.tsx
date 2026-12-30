import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import {
  BarChart3,
  Bookmark,
  Download,
  Lock,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import { OverviewView } from '#/components/OverviewView'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  ApiError,
  buildOverviewKey,
  clearAnalyticsSwrCache,
  createExportShortLinkApi,
  fetchExportData,
  fetchMe,
  fetchOverview,
  fetchSavedViews,
  getSwrCached,
  triggerSyncApi,
} from '#/lib/api'
import {
  downloadDooTaskFile,
  getAppTokenSafe,
  prefetchUserProfiles,
  showToast,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type {
  DateRangePreset,
  GlobalFilterState,
  MeResponse,
  OverviewResponse,
  SavedViewRecord,
} from '#/lib/types'

const WorkloadView = lazy(() =>
  import('#/components/WorkloadView').then((m) => ({ default: m.WorkloadView })),
)
const RisksView = lazy(() =>
  import('#/components/RisksView').then((m) => ({ default: m.RisksView })),
)
const ReportsView = lazy(() =>
  import('#/components/ReportsView').then((m) => ({ default: m.ReportsView })),
)
const SaveViewModal = lazy(() =>
  import('#/components/SaveViewModal').then((m) => ({
    default: m.SaveViewModal,
  })),
)

type ActiveTab = 'overview' | 'workload' | 'risks' | 'reports'

function readInitialTab(): ActiveTab {
  if (typeof window === 'undefined') return 'overview'
  const qp = new URLSearchParams(window.location.search).get('tab')
  if (
    qp === 'overview' ||
    qp === 'workload' ||
    qp === 'risks' ||
    qp === 'reports'
  ) {
    return qp
  }
  return 'overview'
}

function defaultDateRange(): { startDate: string; endDate: string } {
  const now = new Date()
  const end = now.toISOString().slice(0, 10)
  const start = new Date(now.getTime() - 29 * 86_400_000)
    .toISOString()
    .slice(0, 10)
  return { startDate: start, endDate: end }
}

function TabFallback() {
  return (
    <div className="space-y-3">
      <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
      <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
    </div>
  )
}

export function BiInsightsPage() {
  const { locale, t } = useLocale()
  const [tab, setTab] = useState<ActiveTab>(readInitialTab)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [authBlocked, setAuthBlocked] = useState(false)

  const initialDates = defaultDateRange()
  const [filter, setFilter] = useState<GlobalFilterState>({
    projectIds: [],
    range: '30d',
    startDate: initialDates.startDate,
    endDate: initialDates.endDate,
    groupBy: 'project',
  })

  const overviewKey = buildOverviewKey(filter)
  const [overview, setOverview] = useState<OverviewResponse | null>(
    () => getSwrCached<OverviewResponse>(overviewKey) ?? null,
  )
  const [overviewLoading, setOverviewLoading] = useState(true)
  const [views, setViews] = useState<Array<SavedViewRecord>>([])
  const [activeViewId, setActiveViewId] = useState<string>('')

  const [syncing, setSyncing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [saveViewOpen, setSaveViewOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  // Consume deep-link ?tab=... once while preserving theme/lang/embed
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (url.searchParams.has('tab')) {
      url.searchParams.delete('tab')
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
  }, [])

  // Parallel cold-start bootstrap: single-flight token -> parallel /api/me + /api/analytics/overview + /api/views
  const loadBootstrap = useCallback(async () => {
    try {
      await getAppTokenSafe()
      const [meRes, ovRes, viewsRes] = await Promise.all([
        fetchMe(),
        fetchOverview({
          projectIds: [],
          range: '30d',
        }),
        fetchSavedViews().catch(() => ({ items: [] })),
      ])
      setAuthBlocked(false)
      setMe(meRes)
      setOverview(ovRes)
      setViews(viewsRes.items ?? [])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthBlocked(true)
      }
    } finally {
      setOverviewLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBootstrap()
  }, [loadBootstrap])

  // Silent SWR refresh whenever filter changes (zero skeleton flicker)
  useEffect(() => {
    if (authBlocked) return
    let alive = true
    const cached = getSwrCached<OverviewResponse>(overviewKey)
    if (cached) setOverview(cached)
    void fetchOverview(filter)
      .then((res) => {
        if (alive) setOverview(res)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [overviewKey, filter, refreshKey, authBlocked])

  async function handleSyncNow() {
    setSyncing(true)
    try {
      const { run } = await triggerSyncApi()
      clearAnalyticsSwrCache()
      const [meRes, ovRes] = await Promise.all([
        fetchMe(),
        fetchOverview(filter),
      ])
      setMe(meRes)
      setOverview(ovRes)
      setRefreshKey((k) => k + 1)
      if (run.status === 'success' || run.status === 'partial') {
        await showToast(
          'success',
          t('syncDoneToast', { p: run.projectsSynced, t: run.tasksSynced }),
        )
      } else {
        await showToast(
          'warning',
          t('syncFailToast', { msg: run.errorMessage || run.status }),
        )
      }
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '同步失败')
    } finally {
      setSyncing(false)
    }
  }

  async function handleExportExcel() {
    setExporting(true)
    try {
      const data = await fetchExportData(filter)
      const uids = Array.from(
        new Set([
          ...data.workload.map((m) => m.userid),
          ...data.risks.flatMap((r) =>
            r.assigneeIds.length > 0 ? r.assigneeIds : [r.ownerUserid],
          ),
        ]),
      ).filter((id) => id > 0)
      const profiles = await prefetchUserProfiles(uids)
      const { buildBiInsightsWorkbookBase64 } = await import('#/lib/excel')
      const base64 = await buildBiInsightsWorkbookBase64(data, profiles, locale)
      const filename = `bi-insights-${data.generatedDate}.xlsx`
      const link = await createExportShortLinkApi({
        filename,
        contentBase64: base64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await showToast('success', t('exportDoneToast'))
      await downloadDooTaskFile(link.url, link.filename)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '导出失败')
    } finally {
      setExporting(false)
    }
  }

  function handleToggleProjectFocus(projectId: number) {
    setActiveViewId('')
    setFilter((prev) => {
      const exists = prev.projectIds.includes(projectId)
      return {
        ...prev,
        projectIds: exists
          ? prev.projectIds.filter((id) => id !== projectId)
          : [projectId],
      }
    })
  }

  function handleApplyView(v: SavedViewRecord) {
    setActiveViewId(v.id)
    setFilter({
      projectIds: v.projectIds,
      range: v.dateRangePreset,
      startDate: v.startDate || initialDates.startDate,
      endDate: v.endDate || initialDates.endDate,
      groupBy:
        v.groupBy === 'member' || v.groupBy === 'priority'
          ? v.groupBy
          : 'project',
    })
    setTab('overview')
    void showToast('success', t('viewAppliedToast', { name: v.name }))
  }

  function handleResetFilter() {
    setActiveViewId('')
    const d = defaultDateRange()
    setFilter({
      projectIds: [],
      range: '30d',
      startDate: d.startDate,
      endDate: d.endDate,
      groupBy: 'project',
    })
  }

  const availableProjects = overview?.availableProjects ?? []
  const riskBadge =
    (me?.counts.overdueTasks ?? 0) + (me?.counts.staleTasks ?? 0)
  const overloadBadge = me?.counts.overloadedMembers ?? 0

  const tabs: Array<{
    id: ActiveTab
    label: string
    badge?: number
    alert?: boolean
  }> = [
    {
      id: 'overview',
      label: t('tabOverview'),
      badge: me?.counts.redProjects ?? 0,
      alert: true,
    },
    {
      id: 'workload',
      label: t('tabWorkload'),
      badge: overloadBadge,
      alert: true,
    },
    {
      id: 'risks',
      label: t('tabRisks'),
      badge: riskBadge,
      alert: true,
    },
    { id: 'reports', label: t('tabReports') },
  ]

  const projectOptions = [
    { value: 'all', label: t('allProjects') },
    ...availableProjects.map((p) => ({
      value: String(p.projectId),
      label: p.name,
    })),
  ]

  const currentProjectSelectVal =
    filter.projectIds.length === 1
      ? String(filter.projectIds[0])
      : filter.projectIds.length > 1
        ? 'multi'
        : 'all'

  const effectiveProjectOptions =
    currentProjectSelectVal === 'multi'
      ? [
          {
            value: 'multi',
            label: t('projectsSelected', { n: filter.projectIds.length }),
          },
          ...projectOptions,
        ]
      : projectOptions

  const hasActiveFilter =
    filter.projectIds.length > 0 || filter.range !== '30d'

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* 沉浸式通透无底边顶栏（28×28 #84c56a 图标盒） */}
      <header className="bi-header flex shrink-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#7E63E0' }}>
              <BarChart3 className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面端单行分段胶囊轨 */}
          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5 md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              const badgeCount = item.badge ?? 0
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
                  {badgeCount > 0 && (
                    <span
                      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                        item.alert
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      }`}
                    >
                      <span>{badgeCount > 99 ? '99+' : badgeCount}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* 右侧主 CTA 胶囊绿按钮：立即同步 DooTask 真实数据 */}
        {!authBlocked && (
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncNow()}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition bi-hover-primary disabled:opacity-60 md:h-8"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
            />
            <span className="hidden sm:inline">
              {syncing ? t('syncing') : t('syncNow')}
            </span>
            <span className="sm:hidden">{t('syncShort')}</span>
          </button>
        )}
      </header>

      {/* 移动端 (<768px) 一级页签（透明无底色无底边） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            const badgeCount = item.badge ?? 0
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-1.5 text-[12px] transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="truncate">{item.label}</span>
                {badgeCount > 0 && (
                  <span className="inline-flex h-[16px] min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[10px] font-semibold leading-none text-[var(--danger-text)] tabular-nums">
                    <span>{badgeCount > 99 ? '99+' : badgeCount}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主滚动容器：桌面全宽 px-6，header.bottom -> firstContent.top = 16px (md:pt-4) */}
      <main className="bi-safe-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 md:px-6 md:pt-4">
        {authBlocked ? (
          <div className="mx-auto mt-10 max-w-md rounded-2xl bg-[var(--block)] p-6 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
              <Lock className="h-5 w-5" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-[var(--text)]">
              {t('authRequiredTitle')}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-2)]">
              {t('authRequiredDesc')}
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* 全局筛选与视图切换条 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-48 sm:w-56">
                  <AppSelect
                    variant="pill"
                    value={currentProjectSelectVal}
                    onValueChange={(val) => {
                      setActiveViewId('')
                      if (val === 'all') {
                        setFilter((prev) => ({ ...prev, projectIds: [] }))
                      } else if (val !== 'multi') {
                        setFilter((prev) => ({
                          ...prev,
                          projectIds: [Number(val)],
                        }))
                      }
                    }}
                    options={effectiveProjectOptions}
                    active={filter.projectIds.length > 0}
                    className="w-full"
                  />
                </div>

                {/* 时间窗口切换 */}
                <div className="inline-flex h-10 md:h-8 items-center rounded-full bg-[var(--block)] p-0.5 text-xs">
                  {(
                    [
                      ['7d', t('range7d')],
                      ['14d', t('range14d')],
                      ['30d', t('range30d')],
                      ['custom', t('rangeCustom')],
                    ] as Array<[DateRangePreset, string]>
                  ).map(([preset, label]) => {
                    const active = filter.range === preset
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setActiveViewId('')
                          setFilter((prev) => ({ ...prev, range: preset }))
                        }}
                        className={`inline-flex h-9 md:h-7 items-center rounded-full px-2.5 font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'text-[var(--text-2)] hover:text-[var(--text)]'
                        }`}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>

                {filter.range === 'custom' && (
                  <div className="flex items-center gap-1.5">
                    <div className="w-36 min-w-0">
                      <input
                        type="date"
                        value={filter.startDate}
                        onChange={(e) =>
                          setFilter((prev) => ({
                            ...prev,
                            startDate: e.target.value,
                          }))
                        }
                        className="bi-input"
                      />
                    </div>
                    <span className="text-xs text-[var(--text-3)]">~</span>
                    <div className="w-36 min-w-0">
                      <input
                        type="date"
                        value={filter.endDate}
                        onChange={(e) =>
                          setFilter((prev) => ({
                            ...prev,
                            endDate: e.target.value,
                          }))
                        }
                        className="bi-input"
                      />
                    </div>
                  </div>
                )}

                {views.length > 0 && (
                  <AppSelect
                    variant="pill"
                    value={activeViewId}
                    onValueChange={(vid) => {
                      const found = views.find((v) => v.id === vid)
                      if (found) handleApplyView(found)
                    }}
                    placeholder={t('savedViewsTitle')}
                    className="max-w-[180px]"
                    options={views.map((v) => ({
                      value: v.id,
                      label: v.name,
                    }))}
                  />
                )}

                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={handleResetFilter}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] bi-hover-block hover:text-[var(--text)] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('clearFilter')}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {me && (
                  <span className="hidden text-[11px] text-[var(--text-3)] xl:inline">
                    {me.user.isAdmin ? t('roleAdmin') : t('roleMember')}
                    {me.lastSync?.finishedAt
                      ? ` · ${t('lastSyncedAt')} ${me.lastSync.finishedAt.slice(0, 16).replace('T', ' ')}`
                      : ''}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setSaveViewOpen(true)}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] bi-hover-block hover:text-[var(--text)] whitespace-nowrap shrink-0"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('saveView')}</span>
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExportExcel()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] bi-hover-block hover:text-[var(--text)] whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">
                    {exporting ? t('exporting') : t('exportXlsx')}
                  </span>
                </button>
              </div>
            </div>

            {tab === 'overview' && (
              <OverviewView
                data={overview}
                loading={overviewLoading}
                syncing={syncing}
                focusedProjectIds={filter.projectIds}
                onToggleProjectFocus={handleToggleProjectFocus}
                onSyncNow={() => void handleSyncNow()}
                onNavigateTab={(nextTab) => setTab(nextTab)}
              />
            )}

            {tab === 'workload' && (
              <Suspense fallback={<TabFallback />}>
                <WorkloadView
                  projectIds={filter.projectIds}
                  refreshKey={refreshKey}
                />
              </Suspense>
            )}

            {tab === 'risks' && (
              <Suspense fallback={<TabFallback />}>
                <RisksView
                  projectIds={filter.projectIds}
                  refreshKey={refreshKey}
                />
              </Suspense>
            )}

            {tab === 'reports' && (
              <Suspense fallback={<TabFallback />}>
                <ReportsView
                  views={views}
                  availableProjects={availableProjects}
                  exporting={exporting}
                  onOpenSaveView={() => setSaveViewOpen(true)}
                  onApplyView={handleApplyView}
                  onViewsChanged={() => {
                    void fetchSavedViews()
                      .then((r) => setViews(r.items ?? []))
                      .catch(() => {})
                  }}
                  onExportExcel={() => void handleExportExcel()}
                />
              </Suspense>
            )}
          </div>
        )}
      </main>

      <Suspense fallback={null}>
        <SaveViewModal
          open={saveViewOpen}
          filter={filter}
          onClose={() => setSaveViewOpen(false)}
          onSaved={(v) => {
            setViews((prev) => [v, ...prev])
            setActiveViewId(v.id)
          }}
        />
      </Suspense>
    </div>
  )
}
