import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Briefcase, FileSpreadsheet, Plus } from 'lucide-react'
import { CandidatesView } from '@/components/CandidatesView'
import type { ShareEmbedTarget } from '@/components/ShareEmbedModal'
import {
  createExportShortLinkApi,
  fetchAnalytics,
  fetchCandidates,
  fetchDepartments,
  fetchJobs,
  fetchMe,
} from '@/lib/api'
import {
  downloadDooTaskFile,
  getAppTokenSafe,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AnalyticsResponse,
  Candidate,
  CandidateSource,
  CandidateStage,
  DepartmentLite,
  Job,
  MeResponse,
  StageCountMap,
} from '@/lib/types'

const JobsView = lazy(() =>
  import('@/components/JobsView').then((m) => ({ default: m.JobsView })),
)
const AnalyticsView = lazy(() =>
  import('@/components/AnalyticsView').then((m) => ({
    default: m.AnalyticsView,
  })),
)
const CandidateDetailDrawer = lazy(() =>
  import('@/components/CandidateDetailDrawer').then((m) => ({
    default: m.CandidateDetailDrawer,
  })),
)
const CandidateFormModal = lazy(() =>
  import('@/components/CandidateFormModal').then((m) => ({
    default: m.CandidateFormModal,
  })),
)
const JobFormModal = lazy(() =>
  import('@/components/JobFormModal').then((m) => ({
    default: m.JobFormModal,
  })),
)
const ShareEmbedModal = lazy(() =>
  import('@/components/ShareEmbedModal').then((m) => ({
    default: m.ShareEmbedModal,
  })),
)

type ActiveTab = 'candidates' | 'jobs' | 'analytics'

const EMPTY_STAGE_COUNTS: StageCountMap = {
  new: 0,
  screening: 0,
  interview_1: 0,
  interview_2: 0,
  offer: 0,
  hired: 0,
  rejected: 0,
}

function readInitialDeepLink(): {
  tab: ActiveTab
  candidateId: string | null
  jobId: string | null
  hadParams: boolean
} {
  if (typeof window === 'undefined') {
    return { tab: 'candidates', candidateId: null, jobId: null, hadParams: false }
  }
  const url = new URL(window.location.href)
  const deepCandidateId =
    url.searchParams.get('candidate_id') || url.searchParams.get('candidateId')
  const deepJobId =
    url.searchParams.get('job_id') || url.searchParams.get('jobId')
  const deepTab = url.searchParams.get('tab')
  let tab: ActiveTab = 'candidates'
  let hadParams = false
  if (deepCandidateId) {
    tab = 'candidates'
    hadParams = true
  } else if (deepJobId) {
    tab = 'jobs'
    hadParams = true
  }
  if (
    deepTab === 'candidates' ||
    deepTab === 'jobs' ||
    deepTab === 'analytics'
  ) {
    tab = deepTab
    hadParams = true
  }
  return {
    tab,
    candidateId: deepCandidateId,
    jobId: deepJobId,
    hadParams,
  }
}

function TabChunkFallback() {
  return (
    <div className="rc-safe-bottom -mx-4 flex-1 space-y-3 overflow-y-auto px-4 md:-mx-6 md:px-6">
      <div className="h-9 w-full animate-pulse rounded-xl bg-[var(--block)]" />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    </div>
  )
}

export function RecruitingWorkbench() {
  const { t } = useLocale()
  const initialLinkRef = useRef<ReturnType<typeof readInitialDeepLink> | null>(
    null,
  )
  if (!initialLinkRef.current) {
    initialLinkRef.current = readInitialDeepLink()
  }

  const [tab, setTab] = useState<ActiveTab>(initialLinkRef.current.tab)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [departments, setDepartments] = useState<Array<DepartmentLite>>([])
  const [jobs, setJobs] = useState<Array<Job>>([])
  const [candidates, setCandidates] = useState<Array<Candidate>>([])
  const [stageCounts, setStageCounts] =
    useState<StageCountMap>(EMPTY_STAGE_COUNTS)
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null)

  const [loadingJobs, setLoadingJobs] = useState(true)
  const [loadingCandidates, setLoadingCandidates] = useState(true)
  const [loadingAnalytics, setLoadingAnalytics] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  // 候选人筛选状态
  const [jobFilter, setJobFilter] = useState(
    initialLinkRef.current.tab === 'candidates' && initialLinkRef.current.jobId
      ? initialLinkRef.current.jobId
      : 'all',
  )
  const [stageFilter, setStageFilter] = useState<CandidateStage | 'all'>('all')
  const [sourceFilter, setSourceFilter] = useState<CandidateSource | 'all'>(
    'all',
  )
  const [keyword, setKeyword] = useState('')
  const pendingDeepJobIdRef = useRef<string | null>(
    initialLinkRef.current.tab === 'jobs' ? initialLinkRef.current.jobId : null,
  )

  // 抽屉与弹窗（首次打开时才加载对应懒加载 chunk，之后保持挂载以保留退场动画）
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(
    initialLinkRef.current.candidateId,
  )
  const [drawerMounted, setDrawerMounted] = useState(
    Boolean(initialLinkRef.current.candidateId),
  )
  const [candidateModalOpen, setCandidateModalOpen] = useState(false)
  const [candidateModalMounted, setCandidateModalMounted] = useState(false)
  const [jobModalOpen, setJobModalOpen] = useState(false)
  const [jobModalMounted, setJobModalMounted] = useState(false)
  const [editingJob, setEditingJob] = useState<Job | null>(null)
  const [shareTarget, setShareTarget] = useState<ShareEmbedTarget | null>(null)
  const [shareModalMounted, setShareModalMounted] = useState(false)

  const filtersRef = useRef({
    jobFilter,
    stageFilter,
    sourceFilter,
    keyword,
  })
  filtersRef.current = { jobFilter, stageFilter, sourceFilter, keyword }
  const initialFilterEffectRef = useRef(true)
  const initialAnalyticsEffectRef = useRef(true)

  const openCandidateDetail = useCallback((id: string) => {
    setDrawerMounted(true)
    setSelectedCandidateId(id)
  }, [])

  const openCandidateModal = useCallback(() => {
    setCandidateModalMounted(true)
    setCandidateModalOpen(true)
  }, [])

  const openJobModal = useCallback((job: Job | null) => {
    setEditingJob(job)
    setJobModalMounted(true)
    setJobModalOpen(true)
  }, [])

  const openShareModal = useCallback((target: ShareEmbedTarget) => {
    setShareModalMounted(true)
    setShareTarget(target)
  }, [])

  // 消费机器人/联邦搜索深链参数 (?candidate_id=... / ?job_id=... / ?tab=...) 后立即用 replaceState 清除，保留 theme / lang
  useEffect(() => {
    if (typeof window === 'undefined' || !initialLinkRef.current?.hadParams) {
      return
    }
    const url = new URL(window.location.href)
    url.searchParams.delete('candidateId')
    url.searchParams.delete('candidate_id')
    url.searchParams.delete('jobId')
    url.searchParams.delete('job_id')
    url.searchParams.delete('tab')
    window.history.replaceState({}, '', url.pathname + url.search + url.hash)
  }, [])

  // 职位深链 (?tab=jobs&job_id=...)：职位列表加载完毕后自动打开目标职位抽屉
  useEffect(() => {
    const targetJobId = pendingDeepJobIdRef.current
    if (!targetJobId || loadingJobs) return
    pendingDeepJobIdRef.current = null
    const matched = jobs.find((j) => j.id === targetJobId)
    if (matched) {
      openJobModal(matched)
    }
  }, [jobs, loadingJobs, openJobModal])

  // 启动与刷新：拿到 getAppToken 后并行发起 /api/me、部门、职位、候选人（及分析页）请求，消除串行瀑布
  useEffect(() => {
    let cancelled = false
    const isInitial = refreshKey === 0
    if (isInitial) {
      setLoadingJobs(true)
      setLoadingCandidates(true)
      if (tab === 'analytics') setLoadingAnalytics(true)
    }

    async function bootOrRefresh() {
      await getAppTokenSafe()
      if (cancelled) return

      const f = filtersRef.current
      const needAnalytics = tab === 'analytics'
      const [meRes, deptRes, jobsRes, candRes, analyticsRes] =
        await Promise.all([
          fetchMe().catch(() => null),
          fetchDepartments().catch(() => null),
          fetchJobs().catch((err: unknown) => {
            if (!cancelled) void showToast('error', (err as Error).message)
            return null
          }),
          fetchCandidates({
            jobId: f.jobFilter,
            stage: f.stageFilter,
            source: f.sourceFilter,
            keyword: f.keyword,
          }).catch((err: unknown) => {
            if (!cancelled) void showToast('error', (err as Error).message)
            return null
          }),
          needAnalytics
            ? fetchAnalytics().catch((err: unknown) => {
                if (!cancelled) void showToast('error', (err as Error).message)
                return null
              })
            : Promise.resolve(null),
        ])

      if (cancelled) return
      if (meRes) setMe(meRes)
      if (deptRes) setDepartments(deptRes.items ?? [])
      if (jobsRes) setJobs(jobsRes.items ?? [])
      if (candRes) {
        setCandidates(candRes.items ?? [])
        setStageCounts(candRes.stageCounts ?? EMPTY_STAGE_COUNTS)
      }
      if (analyticsRes) setAnalytics(analyticsRes)

      setLoadingJobs(false)
      setLoadingCandidates(false)
      if (needAnalytics) setLoadingAnalytics(false)
    }

    void bootOrRefresh()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey])

  // 候选人筛选变更时仅重拉候选人列表（跳过首次挂载，避免与启动 Promise.all 重复请求）
  useEffect(() => {
    if (initialFilterEffectRef.current) {
      initialFilterEffectRef.current = false
      return
    }
    let cancelled = false
    setLoadingCandidates(true)
    fetchCandidates({
      jobId: jobFilter,
      stage: stageFilter,
      source: sourceFilter,
      keyword,
    })
      .then((res) => {
        if (!cancelled) {
          setCandidates(res.items ?? [])
          setStageCounts(res.stageCounts ?? EMPTY_STAGE_COUNTS)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) void showToast('error', (err as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoadingCandidates(false)
      })
    return () => {
      cancelled = true
    }
  }, [jobFilter, stageFilter, sourceFilter, keyword])

  // 切到招聘分析页签时静默 SWR 刷新（已存在数据时零骨架屏闪烁）
  useEffect(() => {
    if (initialAnalyticsEffectRef.current) {
      initialAnalyticsEffectRef.current = false
      if (tab === 'analytics') return
    }
    if (tab !== 'analytics') return
    let cancelled = false
    setLoadingAnalytics(true)
    fetchAnalytics()
      .then((res) => {
        if (!cancelled) setAnalytics(res)
      })
      .catch((err: unknown) => {
        if (!cancelled) void showToast('error', (err as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoadingAnalytics(false)
      })
    return () => {
      cancelled = true
    }
  }, [tab])

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  const handleExportExcel = async () => {
    setExporting(true)
    try {
      const [allCandRes, allJobsRes, freshAnalytics, exportMod] =
        await Promise.all([
          fetchCandidates(),
          fetchJobs(),
          fetchAnalytics(),
          import('@/lib/export'),
        ])
      const allCandidates = allCandRes.items ?? []
      const allJobs = allJobsRes.items ?? []
      const dateStr = new Date().toISOString().slice(0, 10)
      const filename = `recruiting-report-${dateStr}.xlsx`
      const contentBase64 = await exportMod.buildRecruitingXlsxBase64({
        candidates: allCandidates,
        analytics: freshAnalytics,
        jobs: allJobs,
      })
      const res = await createExportShortLinkApi({
        filename,
        contentBase64,
        count: allCandidates.length,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(res.url, res.filename)
      await showToast(
        'success',
        `已导出 ${allCandidates.length} 位候选人招聘漏斗报表`,
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const tabs: Array<{ id: ActiveTab; label: string }> = [
    { id: 'candidates', label: t('tabCandidates') },
    { id: 'jobs', label: t('tabJobs') },
    { id: 'analytics', label: t('tabAnalytics') },
  ]

  const pendingNewBadge = stageCounts.new || me?.pendingNewCount || 0

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* 通透无边框顶栏：左侧 28x28 主题绿图标 + 标题 + 桌面端分段 Tab，右侧主 CTA */}
      <header className="rc-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: '#9068E3' }}>
              <Briefcase className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面端统一分段胶囊轨 */}
          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              const badgeCount =
                item.id === 'candidates' ? pendingNewBadge : 0
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-all duration-150 ${
                    active
                      ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                      : 'font-medium text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="leading-none">{item.label}</span>
                  {badgeCount > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                      <span>{badgeCount}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* 右侧主 CTA：胶囊形主题绿按钮 */}
        {tab === 'jobs' ? (
          <button
            type="button"
            onClick={() => openJobModal(null)}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition rc-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden leading-none sm:inline">{t('createJob')}</span>
            <span className="leading-none sm:hidden">{t('createJobShort')}</span>
          </button>
        ) : tab === 'analytics' ? (
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportExcel}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition rc-hover-primary disabled:opacity-60"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span className="hidden leading-none sm:inline">{t('exportExcel')}</span>
            <span className="leading-none sm:hidden">{t('exportExcelShort')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={openCandidateModal}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition rc-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden leading-none sm:inline">{t('addCandidate')}</span>
            <span className="leading-none sm:hidden">{t('addCandidateShort')}</span>
          </button>
        )}
      </header>

      {/* 移动端 <768px 一级 Tab 横排分段胶囊轨（外层透明无边框） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((item) => {
            const active = tab === item.id
            const badgeCount = item.id === 'candidates' ? pendingNewBadge : 0
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="truncate">{item.label}</span>
                {badgeCount > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                    <span>{badgeCount}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 一级视图切换区 */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-0 md:px-6 md:pt-4">
        {tab === 'candidates' && (
          <CandidatesView
            candidates={candidates}
            stageCounts={stageCounts}
            jobs={jobs}
            loading={loadingCandidates}
            jobFilter={jobFilter}
            stageFilter={stageFilter}
            sourceFilter={sourceFilter}
            keyword={keyword}
            onJobFilterChange={setJobFilter}
            onStageFilterChange={setStageFilter}
            onSourceFilterChange={setSourceFilter}
            onKeywordChange={setKeyword}
            onResetFilters={() => {
              setJobFilter('all')
              setStageFilter('all')
              setSourceFilter('all')
              setKeyword('')
            }}
            onSelectCandidate={openCandidateDetail}
            onRefresh={triggerRefresh}
          />
        )}

        {tab === 'jobs' && (
          <Suspense fallback={<TabChunkFallback />}>
            <JobsView
              jobs={jobs}
              loading={loadingJobs}
              onEditJob={(job) => openJobModal(job)}
              onShareTarget={openShareModal}
              onViewJobCandidates={(jid) => {
                setJobFilter(jid)
                setTab('candidates')
              }}
              onRefresh={triggerRefresh}
            />
          </Suspense>
        )}

        {tab === 'analytics' && (
          <Suspense fallback={<TabChunkFallback />}>
            <AnalyticsView
              analytics={analytics}
              loading={loadingAnalytics}
              exporting={exporting}
              onExportExcel={handleExportExcel}
            />
          </Suspense>
        )}
      </main>

      {/* 按需懒加载抽屉与弹窗 */}
      {drawerMounted && (
        <Suspense fallback={null}>
          <CandidateDetailDrawer
            candidateId={selectedCandidateId}
            currentUser={me?.user}
            onClose={() => setSelectedCandidateId(null)}
            onChanged={triggerRefresh}
          />
        </Suspense>
      )}

      {candidateModalMounted && (
        <Suspense fallback={null}>
          <CandidateFormModal
            open={candidateModalOpen}
            jobs={jobs}
            defaultJobId={jobFilter}
            onClose={() => setCandidateModalOpen(false)}
            onCreated={(c) => {
              triggerRefresh()
              openCandidateDetail(c.id)
            }}
          />
        </Suspense>
      )}

      {jobModalMounted && (
        <Suspense fallback={null}>
          <JobFormModal
            open={jobModalOpen}
            editingJob={editingJob}
            departments={departments}
            currentUser={me?.user}
            onClose={() => setJobModalOpen(false)}
            onSaved={triggerRefresh}
          />
        </Suspense>
      )}

      {shareModalMounted && (
        <Suspense fallback={null}>
          <ShareEmbedModal
            target={shareTarget}
            onClose={() => setShareTarget(null)}
          />
        </Suspense>
      )}
    </div>
  )
}
