import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, AlertCircle, Bug, GitBranch, RefreshCw, Settings } from 'lucide-react'
import { Toaster } from 'sonner'
import { IssueDetailDrawer } from '@/components/IssueDetailDrawer'
import { MergeIssuesDrawer } from '@/components/MergeIssuesDrawer'
import { IssuesTab } from '@/pages/IssuesTab'
import { TrendsTab } from '@/pages/TrendsTab'
import { ReleasesTab } from '@/pages/ReleasesTab'
import { SetupTab } from '@/pages/SetupTab'
import {
  ApiError,
  fetchDashboard,
  fetchIssues,
  fetchMe,
  fetchReleases,
  type ListIssuesParams,
} from '@/lib/api'
import { initHostBridge, isInHost, showToast } from '@/lib/host'
import { resolveLang, t, type Lang } from '@/lib/i18n'
import type { DashboardSummary, Issue, Project, Release } from '@/lib/types'
import { cn } from '@/lib/utils'

type MainTab = 'issues' | 'trends' | 'releases' | 'setup'

const DEFAULT_FILTERS: ListIssuesParams = {
  projectId: 'all',
  environment: 'all',
  status: 'all',
  priority: 'all',
  release: 'all',
  q: '',
  sort: 'last_seen',
  limit: 100,
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light',
  )
  const [lang, setLang] = useState<Lang>(() => {
    if (typeof window === 'undefined') return 'zh'
    return resolveLang(new URLSearchParams(window.location.search).get('lang'))
  })
  const [activeTab, setActiveTab] = useState<MainTab>('issues')
  const [ready, setReady] = useState(false)
  const [unauthorized, setUnauthorized] = useState(false)

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProjectId, setSelectedProjectId] = useState('')
  const [releases, setReleases] = useState<Release[]>([])
  const [issues, setIssues] = useState<Issue[]>([])
  const [issuesTotal, setIssuesTotal] = useState(0)
  const [filters, setFilters] = useState<ListIssuesParams>(DEFAULT_FILTERS)
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const [activeIssueId, setActiveIssueId] = useState<string | null>(null)
  const [mergeSelected, setMergeSelected] = useState<Issue[]>([])
  const [mergeOpen, setMergeOpen] = useState(false)

  const deepLinkConsumed = useRef(false)

  useEffect(() => {
    let cleanup: (() => void) | undefined
    let mounted = true
    initHostBridge({
      onTheme: (next) => {
        if (mounted) setTheme(next)
      },
      onLang: (next) => {
        if (mounted) setLang(next)
      },
    }).then((off) => {
      if (mounted) {
        cleanup = off
        setReady(true)
      } else {
        off()
      }
    })
    return () => {
      mounted = false
      cleanup?.()
    }
  }, [])

  const loadIssuesList = useCallback(async (f: ListIssuesParams) => {
    const res = await fetchIssues(f)
    setIssues(res.issues ?? [])
    setIssuesTotal(res.total ?? 0)
  }, [])

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      else setRefreshing(true)
      try {
        const me = await fetchMe()
        setUnauthorized(false)
        setDashboard(me.dashboard)
        const list = me.dashboard.projects ?? []
        setProjects(list)
        const defaultPid = selectedProjectId || list[0]?.id || ''
        if (!selectedProjectId && defaultPid) {
          setSelectedProjectId(defaultPid)
        }
        const [relList] = await Promise.all([
          defaultPid ? fetchReleases(defaultPid).catch(() => []) : Promise.resolve([]),
          loadIssuesList(filters),
        ])
        setReleases(relList)
        setHasLoaded(true)
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          setUnauthorized(true)
        } else {
          showToast('error', e instanceof Error ? e.message : 'Failed to load data')
        }
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [filters, loadIssuesList, selectedProjectId],
  )

  useEffect(() => {
    if (!ready) return
    void loadAll(hasLoaded)
  }, [ready])

  // Consume deep-link query params (?issue=<id>, ?project=<id>) from unified search once loaded
  useEffect(() => {
    if (!hasLoaded || unauthorized || deepLinkConsumed.current || typeof window === 'undefined') {
      return
    }
    const sp = new URLSearchParams(window.location.search)
    const issueParam = sp.get('issue') || sp.get('issue_id')
    const projectParam = sp.get('project') || sp.get('project_id')
    if (!issueParam && !projectParam) {
      deepLinkConsumed.current = true
      return
    }
    deepLinkConsumed.current = true

    if (projectParam) {
      const matched = projects.find((p) => p.id === projectParam || p.slug === projectParam)
      const targetPid = matched ? matched.id : projectParam
      setActiveTab('issues')
      setSelectedProjectId(targetPid)
      setFilters((prev) => ({ ...prev, projectId: targetPid }))
    }
    if (issueParam) {
      setActiveTab('issues')
      setActiveIssueId(issueParam)
    }

    sp.delete('issue')
    sp.delete('issue_id')
    sp.delete('project')
    sp.delete('project_id')
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)
  }, [hasLoaded, unauthorized, projects])

  // Re-fetch issues on filter changes without flashing skeleton
  useEffect(() => {
    if (!hasLoaded) return
    const timer = window.setTimeout(() => {
      void loadIssuesList(filters).catch(() => {})
    }, 150)
    return () => window.clearTimeout(timer)
  }, [filters, hasLoaded, loadIssuesList])

  // Re-fetch releases & dashboard when selected project changes
  useEffect(() => {
    if (!hasLoaded || !selectedProjectId) return
    void fetchReleases(selectedProjectId)
      .then(setReleases)
      .catch(() => {})
    void fetchDashboard(selectedProjectId)
      .then((d) => {
        setDashboard(d)
        setProjects(d.projects ?? [])
      })
      .catch(() => {})
  }, [selectedProjectId, hasLoaded])

  const tabs: Array<{ key: MainTab; label: string; icon: typeof Bug }> = [
    { key: 'issues', label: t(lang, 'tabIssues'), icon: Bug },
    { key: 'trends', label: t(lang, 'tabTrends'), icon: Activity },
    { key: 'releases', label: t(lang, 'tabReleases'), icon: GitBranch },
    { key: 'setup', label: t(lang, 'tabSetup'), icon: Settings },
  ]

  return (
    <div className="flex min-h-dvh flex-col bg-transparent text-[var(--text)]">
      {!isInHost() && <Toaster theme={theme} position="top-center" richColors />}

      {/* Top Header: transparent, no border-bottom, capsule-aligned */}
      <header className="err-header no-print shrink-0">
        <div className="flex min-w-0 items-center gap-3">
          {/* Flat solid 28x28 brand app icon */}
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#D9473F] text-white">
            <Bug className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t(lang, 'appTitle')}
          </h1>

          {/* Desktop segmented tabs (rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map(({ key, label, icon: Icon }) => {
              const active = activeTab === key
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={cn(
                    'inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap select-none',
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]',
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none">{label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right header control aligned to capsule height */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={refreshing}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors err-row-hover hover:text-[var(--text)] whitespace-nowrap select-none"
            aria-label={t(lang, 'refresh')}
          >
            <RefreshCw className={cn('h-3.5 w-3.5 shrink-0', refreshing && 'animate-spin')} />
            <span className="hidden sm:inline leading-none">{t(lang, 'refresh')}</span>
          </button>
        </div>
      </header>

      {/* Mobile dedicated primary tab strip (px-4 pt-0 pb-3 md:hidden) */}
      <div className="no-print shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="grid grid-cols-4 rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map(({ key, label }) => {
            const active = activeTab === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={cn(
                  'inline-flex h-[28px] items-center justify-center rounded-[10px] px-2 text-xs font-medium transition-colors whitespace-nowrap select-none',
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]',
                )}
              >
                <span className="truncate leading-none">{label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content: desktop px-6 pt-4, mobile px-4 pt-0 */}
      <main className="min-w-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {unauthorized ? (
          <div className="mx-auto mt-10 max-w-md rounded-2xl bg-[var(--block)] p-6 text-center">
            <AlertCircle className="mx-auto h-9 w-9 text-[var(--warning-text)]" />
            <h2 className="mt-3 text-base font-semibold text-[var(--text)]">
              {t(lang, 'unauthorizedTitle')}
            </h2>
            <p className="mt-1.5 text-xs text-[var(--text-2)]">
              {t(lang, 'unauthorizedHint')}
            </p>
          </div>
        ) : (
          <>
            {activeTab === 'issues' && (
              <IssuesTab
                lang={lang}
                dashboard={dashboard}
                projects={projects}
                releases={releases}
                issues={issues}
                total={issuesTotal}
                loading={loading}
                hasLoaded={hasLoaded}
                filters={filters}
                onFilterChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
                onResetFilters={() => setFilters(DEFAULT_FILTERS)}
                onOpenIssue={(id) => setActiveIssueId(id)}
                onOpenMerge={(sel) => {
                  setMergeSelected(sel)
                  setMergeOpen(true)
                }}
              />
            )}

            {activeTab === 'trends' && (
              <TrendsTab
                lang={lang}
                projects={projects}
                selectedProjectId={selectedProjectId}
                onSelectProject={setSelectedProjectId}
                onOpenIssue={(id) => setActiveIssueId(id)}
              />
            )}

            {activeTab === 'releases' && (
              <ReleasesTab
                lang={lang}
                projects={projects}
                selectedProjectId={selectedProjectId}
                releases={releases}
                onSelectProject={setSelectedProjectId}
                onRefreshReleases={() => void loadAll(true)}
                onOpenIssue={(id) => setActiveIssueId(id)}
              />
            )}

            {activeTab === 'setup' && (
              <SetupTab
                lang={lang}
                projects={projects}
                selectedProjectId={selectedProjectId}
                releases={releases}
                onSelectProject={setSelectedProjectId}
                onRefreshAll={() => void loadAll(true)}
                onOpenIssue={(id) => setActiveIssueId(id)}
              />
            )}
          </>
        )}
      </main>

      <IssueDetailDrawer
        issueId={activeIssueId}
        releases={releases}
        lang={lang}
        onClose={() => setActiveIssueId(null)}
        onMutated={() => void loadAll(true)}
      />

      <MergeIssuesDrawer
        open={mergeOpen}
        selectedIssues={mergeSelected}
        lang={lang}
        onClose={() => setMergeOpen(false)}
        onMerged={() => void loadAll(true)}
      />
    </div>
  )
}
