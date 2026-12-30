import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  ClipboardCheck,
  Download,
  FolderKanban,
  Lock,
  Plus,
} from 'lucide-react'
import { CasesView, fetchCasesSnapshotDedup } from '#/components/CasesView'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  ApiError,
  fetchCaseDetail,
  fetchDooTaskProjects,
  fetchMe,
} from '#/lib/api'
import { DEMO_PROJECT_ID, DEMO_PROJECT_NAME } from '#/lib/domain'
import { getAppTokenSafe } from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type { DooTaskProjectLite, MeResponse, TestCase } from '#/lib/types'

const PlansView = lazy(() =>
  import('#/components/PlansView').then((m) => ({ default: m.PlansView })),
)
const ReportsView = lazy(() =>
  import('#/components/ReportsView').then((m) => ({ default: m.ReportsView })),
)

type ActiveTab = 'cases' | 'plans' | 'reports'

function readInitialDeepLink(): {
  tab: ActiveTab
  planId: string | null
  itemId: string | null
  caseId: string | null
  projectId: number | null
} {
  if (typeof window === 'undefined') {
    return {
      tab: 'cases',
      planId: null,
      itemId: null,
      caseId: null,
      projectId: null,
    }
  }
  const url = new URL(window.location.href)
  const deepTab = url.searchParams.get('tab')
  const deepPlanId = url.searchParams.get('planId')
  const deepItemId = url.searchParams.get('itemId')
  const deepCaseId = url.searchParams.get('caseId')
  const rawProjectId = url.searchParams.get('projectId')
  const parsedProjectId = rawProjectId ? Number(rawProjectId) : NaN
  const deepProjectId =
    Number.isInteger(parsedProjectId) && parsedProjectId > 0
      ? parsedProjectId
      : null
  let tab: ActiveTab = 'cases'
  if (deepPlanId) tab = 'plans'
  if (deepCaseId) tab = 'cases'
  if (deepTab === 'cases' || deepTab === 'plans' || deepTab === 'reports') {
    tab = deepTab
  }
  return {
    tab,
    planId: deepPlanId,
    itemId: deepItemId,
    caseId: deepCaseId,
    projectId: deepProjectId,
  }
}

function PlansTabFallback() {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {[1, 2].map((i) => (
        <div
          key={i}
          className="h-44 animate-pulse rounded-2xl bg-[var(--block)]"
        />
      ))}
    </div>
  )
}

function ReportsTabFallback() {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
          />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
    </div>
  )
}

export function TestHubAppPage() {
  const { t } = useLocale()
  const [initialDeepLink] = useState(readInitialDeepLink)

  const [tab, setTab] = useState<ActiveTab>(initialDeepLink.tab)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [authBlocked, setAuthBlocked] = useState(false)
  const [projects, setProjects] = useState<Array<DooTaskProjectLite>>([])
  const [selectedProjectId, setSelectedProjectId] = useState<number>(
    initialDeepLink.projectId ?? DEMO_PROJECT_ID,
  )

  // 深链直达某个测试计划、执行项或测试用例
  const [activePlanId, setActivePlanId] = useState<string | null>(
    initialDeepLink.planId,
  )
  const [activeItemId, setActiveItemId] = useState<string | null>(
    initialDeepLink.itemId,
  )
  const [deepLinkCase, setDeepLinkCase] = useState<TestCase | null>(null)
  const deepLinkConsumedRef = useRef(false)

  // 顶栏主 CTA 触发计数器
  const [createCaseTick, setCreateCaseTick] = useState(0)
  const [createPlanTick, setCreatePlanTick] = useState(0)
  const [exportReportTick, setExportReportTick] = useState(0)

  // 加载就绪后消费一次性深链参数（?tab=...&planId=...&itemId=...&caseId=...&projectId=...）并 replaceState 清除，保留 theme / lang / embed
  useEffect(() => {
    if (!me || authBlocked || deepLinkConsumedRef.current) return
    deepLinkConsumedRef.current = true
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      let changed = false
      for (const k of ['tab', 'planId', 'itemId', 'caseId', 'projectId']) {
        if (url.searchParams.has(k)) {
          url.searchParams.delete(k)
          changed = true
        }
      }
      if (changed) {
        window.history.replaceState({}, '', url.pathname + url.search + url.hash)
      }
    }
    if (initialDeepLink.caseId) {
      void fetchCaseDetail(initialDeepLink.caseId)
        .then((res) => {
          setSelectedProjectId(res.testCase.projectId)
          setTab('cases')
          setActivePlanId(null)
          setActiveItemId(null)
          setDeepLinkCase(res.testCase)
        })
        .catch(() => {})
    }
  }, [me, authBlocked, initialDeepLink.caseId])

  const handleDeepLinkCaseConsumed = useCallback(() => {
    setDeepLinkCase(null)
  }, [])

  // 消除冷启动串行瀑布：拿到 appToken 后立刻并行发起 /api/me、项目列表与首屏用例列表请求
  const loadBootstrap = useCallback(async () => {
    try {
      await getAppTokenSafe()
      const initProjectId = initialDeepLink.projectId ?? DEMO_PROJECT_ID
      const [meRes, projRes] = await Promise.all([
        fetchMe(),
        fetchDooTaskProjects(),
        initialDeepLink.tab === 'cases'
          ? fetchCasesSnapshotDedup(initProjectId).catch(() => null)
          : Promise.resolve(null),
      ])
      setAuthBlocked(false)
      setMe(meRes)
      const list = projRes.items ?? []
      setProjects(list)
      setSelectedProjectId((prev) => {
        if (list.some((p) => p.id === prev)) return prev
        // 若演示项目存在且有数据，优先落到演示项目或第一个真实项目
        const demo = list.find((p) => p.id === DEMO_PROJECT_ID)
        return demo?.id ?? list[0]?.id ?? DEMO_PROJECT_ID
      })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthBlocked(true)
      }
    }
  }, [initialDeepLink.tab, initialDeepLink.projectId])

  useEffect(() => {
    void loadBootstrap()
  }, [loadBootstrap])

  const refreshMeCounts = useCallback(() => {
    void fetchMe()
      .then((res) => setMe(res))
      .catch(() => {})
  }, [])

  const currentProject =
    projects.find((p) => p.id === selectedProjectId) ?? {
      id: selectedProjectId,
      name:
        selectedProjectId === DEMO_PROJECT_ID
          ? DEMO_PROJECT_NAME
          : `项目 #${selectedProjectId}`,
    }

  const tabs: Array<{ id: ActiveTab; label: string; badge?: number }> = [
    { id: 'cases', label: t('tabCases') },
    {
      id: 'plans',
      label: t('tabPlans'),
      badge: me?.counts.activePlans ?? 0,
    },
    {
      id: 'reports',
      label: t('tabReports'),
      badge: me?.counts.blockedReleasePlans ?? 0,
    },
  ]

  function handlePrimaryCta() {
    if (tab === 'cases') {
      setCreateCaseTick((n) => n + 1)
    } else if (tab === 'plans') {
      setActivePlanId(null)
      setCreatePlanTick((n) => n + 1)
    } else {
      setExportReportTick((n) => n + 1)
    }
  }

  const projectOptions =
    projects.length > 0
      ? projects.map((p) => ({ value: String(p.id), label: p.name }))
      : [{ value: String(DEMO_PROJECT_ID), label: DEMO_PROJECT_NAME }]

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* 沉浸式通透无边框顶栏：无底色、无底边，对齐 --capsule-top 与 --capsule-inset */}
      <header className="th-header flex shrink-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: '#38B28B' }}>
              <ClipboardCheck className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面端单行分段胶囊轨（最多 3 个一级 Tab） */}
          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              const badgeCount = item.badge ?? 0
              const isAlertBadge = item.id === 'reports'
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id)
                    if (item.id !== 'plans') {
                      setActivePlanId(null)
                      setActiveItemId(null)
                    }
                  }}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-all duration-150 ${
                    active
                      ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                      : 'font-medium text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="leading-none">{item.label}</span>
                  {badgeCount > 0 && (
                    <span
                      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                        isAlertBadge
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      }`}
                    >
                      <span>{badgeCount}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* 右侧主 CTA 胶囊绿按钮 */}
        {!authBlocked && (
          <button
            type="button"
            onClick={handlePrimaryCta}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition th-hover-primary"
          >
            {tab === 'reports' ? (
              <Download className="h-3.5 w-3.5" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            <span className="hidden leading-none sm:inline">
              {tab === 'cases'
                ? t('newCase')
                : tab === 'plans'
                  ? t('newPlan')
                  : t('exportReport')}
            </span>
            <span className="leading-none sm:hidden">
              {tab === 'cases'
                ? t('newCaseShort')
                : tab === 'plans'
                  ? t('newPlanShort')
                  : t('exportShort')}
            </span>
          </button>
        )}
      </header>

      {/* 移动端 (<768px) 置顶栏下方横排分段胶囊轨（外层透明无底色无底边） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((item) => {
            const active = tab === item.id
            const badgeCount = item.badge ?? 0
            const isAlertBadge = item.id === 'reports'
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id)
                  if (item.id !== 'plans') {
                    setActivePlanId(null)
                    setActiveItemId(null)
                  }
                }}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="truncate leading-none">{item.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                      isAlertBadge
                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    }`}
                  >
                    <span>{badgeCount}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主滚动容器 */}
      <main className="th-safe-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 md:px-6 md:pt-4">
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
            {/* 顶部 DooTask 项目切换器（进入执行工作台时收起，最大化沉浸空间） */}
            {!(tab === 'plans' && activePlanId) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--block)] text-[var(--primary-text)] md:h-8 md:w-8">
                    <FolderKanban className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 sm:w-64 sm:flex-none">
                    <AppSelect
                      variant="pill"
                      value={String(selectedProjectId)}
                      onValueChange={(v) => setSelectedProjectId(Number(v))}
                      options={projectOptions}
                      active
                      className="w-full"
                    />
                  </div>
                </div>
                {me && (
                  <div className="hidden text-xs text-[var(--text-3)] sm:block">
                    {tab === 'cases'
                      ? `用例库按项目隔离 · 共 ${me.counts.totalCases} 条用例`
                      : tab === 'plans'
                        ? `进行中计划 ${me.counts.activePlans} 个`
                        : `发版质量门禁与缺陷追踪`}
                  </div>
                )}
              </div>
            )}

            {tab === 'cases' && (
              <CasesView
                projectId={selectedProjectId}
                projectName={currentProject.name}
                currentUser={me?.user ?? null}
                createTrigger={createCaseTick}
                deepLinkCase={deepLinkCase}
                onDeepLinkCaseConsumed={handleDeepLinkCaseConsumed}
                onDataChanged={refreshMeCounts}
              />
            )}

            {tab === 'plans' && (
              <Suspense fallback={<PlansTabFallback />}>
                <PlansView
                  projectId={selectedProjectId}
                  projects={projects}
                  defaultProjectId={selectedProjectId}
                  currentUser={me?.user ?? null}
                  createTrigger={createPlanTick}
                  activePlanId={activePlanId}
                  activeItemId={activeItemId}
                  onOpenPlan={(pid, iid) => {
                    setActivePlanId(pid)
                    setActiveItemId(iid ?? null)
                  }}
                  onDataChanged={refreshMeCounts}
                />
              </Suspense>
            )}

            {tab === 'reports' && (
              <Suspense fallback={<ReportsTabFallback />}>
                <ReportsView
                  projectId={selectedProjectId}
                  exportTrigger={exportReportTick}
                  onJumpToItem={(pid, iid) => {
                    setTab('plans')
                    setActivePlanId(pid)
                    setActiveItemId(iid)
                  }}
                />
              </Suspense>
            )}
          </div>
        )}
      </main>
    </div>
  )
}
