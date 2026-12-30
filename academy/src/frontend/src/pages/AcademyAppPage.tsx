import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { Download, GraduationCap, Lock, Plus } from 'lucide-react'
import { CoursesView, seedCoursesCache } from '@/components/CoursesView'
import { ApiError, fetchCoursesDedup, fetchMe } from '@/lib/api'
import { getAppTokenSafe } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { MeResponse } from '@/lib/types'

const ExamsHubView = lazy(() =>
  import('@/components/ExamsHubView').then((m) => ({
    default: m.ExamsHubView,
  })),
)

const InsightsView = lazy(() =>
  import('@/components/InsightsView').then((m) => ({
    default: m.InsightsView,
  })),
)

type ActiveTab = 'courses' | 'exams' | 'insights'

function readInitialDeepLink(): {
  tab: ActiveTab
  courseId: string | null
  examId: string | null
  attemptId: string | null
} {
  if (typeof window === 'undefined') {
    return { tab: 'courses', courseId: null, examId: null, attemptId: null }
  }
  const url = new URL(window.location.href)
  const deepTab = url.searchParams.get('tab')
  const courseId =
    url.searchParams.get('courseId') ?? url.searchParams.get('course_id')
  const examId =
    url.searchParams.get('examId') ?? url.searchParams.get('exam_id')
  const attemptId =
    url.searchParams.get('attemptId') ?? url.searchParams.get('attempt_id')
  let tab: ActiveTab = 'courses'
  if (attemptId || examId) tab = 'exams'
  if (courseId) tab = 'courses'
  if (deepTab === 'courses' || deepTab === 'exams' || deepTab === 'insights') {
    tab = deepTab
  }
  return { tab, courseId, examId, attemptId }
}

function TabFallback() {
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

export function AcademyAppPage() {
  const { t } = useLocale()
  const [initialDeepLink] = useState(readInitialDeepLink)

  const [tab, setTab] = useState<ActiveTab>(initialDeepLink.tab)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [authBlocked, setAuthBlocked] = useState(false)

  const [activeCourseId, setActiveCourseId] = useState<string | null>(
    initialDeepLink.courseId,
  )
  const [activeExamId, setActiveExamId] = useState<string | null>(
    initialDeepLink.examId,
  )
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(
    initialDeepLink.attemptId,
  )

  const [createCourseTick, setCreateCourseTick] = useState(0)
  const [createExamTick, setCreateExamTick] = useState(0)
  const [exportReportTick, setExportReportTick] = useState(0)

  // Consume one-time bot & unified-search deep-link query params cleanly while preserving theme/lang/embed
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    let changed = false
    for (const k of [
      'tab',
      'courseId',
      'course_id',
      'examId',
      'exam_id',
      'attemptId',
      'attempt_id',
    ]) {
      if (url.searchParams.has(k)) {
        url.searchParams.delete(k)
        changed = true
      }
    }
    if (changed) {
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
  }, [])

  // Layer 4 cold-start speedup: single-flight appToken + parallel /api/me & first-screen /api/courses
  const loadBootstrap = useCallback(async () => {
    try {
      await getAppTokenSafe()
      const [meRes, coursesRes] = await Promise.all([
        fetchMe(),
        initialDeepLink.tab === 'courses'
          ? fetchCoursesDedup().catch(() => null)
          : Promise.resolve(null),
      ])
      setAuthBlocked(false)
      setMe(meRes)
      if (coursesRes?.items) {
        seedCoursesCache(coursesRes.items)
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthBlocked(true)
      }
    }
  }, [initialDeepLink.tab])

  useEffect(() => {
    void loadBootstrap()
  }, [loadBootstrap])

  const refreshMe = useCallback(() => {
    void fetchMe()
      .then((res) => setMe(res))
      .catch(() => {})
  }, [])

  const isAdmin = Boolean(me?.user.isAdmin)

  const tabs: Array<{
    id: ActiveTab
    label: string
    badge?: number
    alert?: boolean
  }> = [
    {
      id: 'courses',
      label: t('tabCourses'),
      badge: me?.badges.pendingCourses ?? 0,
    },
    {
      id: 'exams',
      label: t('tabExams'),
      badge:
        (me?.badges.pendingExams ?? 0) + (me?.badges.pendingReview ?? 0),
      alert: (me?.badges.pendingReview ?? 0) > 0,
    },
    {
      id: 'insights',
      label: t('tabInsights'),
      badge: me?.badges.myCerts ?? 0,
    },
  ]

  function handlePrimaryCta() {
    if (tab === 'courses') {
      setActiveCourseId(null)
      setCreateCourseTick((n) => n + 1)
    } else if (tab === 'exams') {
      setCreateExamTick((n) => n + 1)
    } else {
      setExportReportTick((n) => n + 1)
    }
  }

  const showPrimaryCta =
    !authBlocked &&
    (tab === 'insights' || (isAdmin && (tab === 'courses' || tab === 'exams')))

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* 通透无底边顶栏：28x28 #84c56a 图标盒，无边框无底色 */}
      <header className="ac-header flex shrink-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#38A1E5' }}>
              <GraduationCap className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面端一级分段胶囊轨 */}
          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5 md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              const badgeCount = item.badge ?? 0
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id)
                    if (item.id !== 'courses') setActiveCourseId(null)
                  }}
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
                      <span>{badgeCount}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* 右侧主 CTA */}
        {showPrimaryCta && (
          <button
            type="button"
            onClick={handlePrimaryCta}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition ac-hover-primary md:h-8"
          >
            {tab === 'insights' ? (
              <Download className="h-3.5 w-3.5" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">
              {tab === 'courses'
                ? t('newCourse')
                : tab === 'exams'
                  ? t('newExam')
                  : t('exportReport')}
            </span>
            <span className="sm:hidden">
              {tab === 'courses'
                ? t('newCourseShort')
                : tab === 'exams'
                  ? t('newExamShort')
                  : t('exportShort')}
            </span>
          </button>
        )}
      </header>

      {/* 移动端 (<768px) 一级页签条：严格 shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            const badgeCount = item.badge ?? 0
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id)
                  if (item.id !== 'courses') setActiveCourseId(null)
                }}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="truncate">{item.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                      item.alert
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

      {/* 主内容全宽容器：桌面 px-6 pt-4（header.bottom -> firstContent.top = 16px，禁止 max-w-6xl mx-auto） */}
      <main className="ac-safe-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 md:px-6 md:pt-4">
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
          <>
            {tab === 'courses' && (
              <CoursesView
                currentUser={me?.user ?? null}
                activeCourseId={activeCourseId}
                createTrigger={createCourseTick}
                onSelectCourse={setActiveCourseId}
                onGoExam={(eid) => {
                  setActiveCourseId(null)
                  if (eid) setActiveExamId(eid)
                  setTab('exams')
                }}
                onDataChanged={refreshMe}
              />
            )}

            {tab === 'exams' && (
              <Suspense fallback={<TabFallback />}>
                <ExamsHubView
                  currentUser={me?.user ?? null}
                  createExamTrigger={createExamTick}
                  pendingReviewCount={me?.badges.pendingReview ?? 0}
                  wrongCount={me?.badges.wrongCount ?? 0}
                  initialExamId={activeExamId}
                  initialAttemptId={activeAttemptId}
                  onClearInitialExamId={() => setActiveExamId(null)}
                  onGoCourse={(cid) => {
                    setActiveCourseId(cid)
                    setTab('courses')
                  }}
                  onViewCertificates={() => setTab('insights')}
                  onDataChanged={() => {
                    setActiveAttemptId(null)
                    refreshMe()
                  }}
                />
              </Suspense>
            )}

            {tab === 'insights' && (
              <Suspense fallback={<TabFallback />}>
                <InsightsView
                  currentUser={me?.user ?? null}
                  exportTrigger={exportReportTick}
                />
              </Suspense>
            )}
          </>
        )}
      </main>
    </div>
  )
}
