import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import {
  BookOpen,
  Briefcase,
  CheckCircle2,
  Clock,
  Cpu,
  Edit3,
  Lock,
  Rocket,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CourseFormDrawer } from '@/components/CourseFormDrawer'
import { deleteCourseApi, fetchCoursesDedup, fetchExams } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { AuthUser, CourseSummary, ExamItem } from '@/lib/types'

const CourseReaderView = lazy(() =>
  import('@/components/CourseReaderView').then((m) => ({
    default: m.CourseReaderView,
  })),
)

// SWR module-level cache so tab switching has zero skeleton flicker
let cachedCourses: Array<CourseSummary> | null = null

export function seedCoursesCache(items: Array<CourseSummary>): void {
  cachedCourses = items
}

function renderCourseIcon(icon: string) {
  switch (icon) {
    case 'shield':
      return <ShieldCheck className="h-5 w-5 text-white" />
    case 'rocket':
      return <Rocket className="h-5 w-5 text-white" />
    case 'cpu':
      return <Cpu className="h-5 w-5 text-white" />
    case 'briefcase':
      return <Briefcase className="h-5 w-5 text-white" />
    default:
      return <BookOpen className="h-5 w-5 text-white" />
  }
}

export function CoursesView({
  currentUser,
  activeCourseId,
  createTrigger,
  onSelectCourse,
  onGoExam,
  onDataChanged,
}: {
  currentUser: AuthUser | null
  activeCourseId: string | null
  createTrigger: number
  onSelectCourse: (courseId: string | null) => void
  onGoExam: (examId: string) => void
  onDataChanged: () => void
}) {
  const { t } = useLocale()
  const isAdmin = Boolean(currentUser?.isAdmin)

  const [courses, setCourses] = useState<Array<CourseSummary>>(
    () => cachedCourses ?? [],
  )
  const [exams, setExams] = useState<Array<ExamItem>>([])
  const [loading, setLoading] = useState(cachedCourses === null)
  const [category, setCategory] = useState('')
  const [reqFilter, setReqFilter] = useState('')
  const [keyword, setKeyword] = useState('')

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingCourse, setEditingCourse] = useState<CourseSummary | null>(null)

  const loadCourses = useCallback(async (silent = false) => {
    if (!silent && cachedCourses === null) setLoading(true)
    try {
      const res = await fetchCoursesDedup()
      cachedCourses = res.items ?? []
      setCourses(cachedCourses)
    } catch {
      // handled upstream
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCourses(cachedCourses !== null)
  }, [loadCourses])

  useEffect(() => {
    if (createTrigger > 0 && isAdmin) {
      setEditingCourse(null)
      setDrawerOpen(true)
      void fetchExams()
        .then((r) => setExams(r.items ?? []))
        .catch(() => {})
    }
  }, [createTrigger, isAdmin])

  const categories = useMemo(() => {
    const set = new Set<string>()
    for (const c of courses) {
      if (c.category) set.add(c.category)
    }
    return Array.from(set)
  }, [courses])

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return courses.filter((c) => {
      if (category && c.category !== category) return false
      if (reqFilter === 'required' && !c.required) return false
      if (reqFilter === 'elective' && c.required) return false
      if (
        kw &&
        !c.title.toLowerCase().includes(kw) &&
        !c.description.toLowerCase().includes(kw) &&
        !c.category.toLowerCase().includes(kw)
      ) {
        return false
      }
      return true
    })
  }, [courses, category, reqFilter, keyword])

  if (activeCourseId) {
    return (
      <Suspense
        fallback={
          <div className="h-72 animate-pulse rounded-2xl bg-[var(--block)]" />
        }
      >
        <CourseReaderView
          courseId={activeCourseId}
          currentUser={currentUser}
          onBack={() => {
            onSelectCourse(null)
            void loadCourses(true)
          }}
          onGoExam={onGoExam}
          onDataChanged={() => {
            onDataChanged()
            void loadCourses(true)
          }}
        />
      </Suspense>
    )
  }

  async function handleDelete(c: CourseSummary) {
    const ok = await confirmAction({
      title: t('deleteCourse'),
      content: `确定要删除课程《${c.title}》及其全部章节吗？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteCourseApi(c.id)
      await showToast('success', '课程已删除')
      await loadCourses(true)
      onDataChanged()
    } catch (err) {
      await showToast('error', (err as Error).message || '删除失败')
    }
  }

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="ac-input with-icon"
          />
        </div>
        <AppSelect
          variant="pill"
          value={category}
          onValueChange={setCategory}
          options={[
            { value: '', label: t('allCategories') },
            ...categories.map((cat) => ({ value: cat, label: cat })),
          ]}
        />
        <AppSelect
          variant="pill"
          value={reqFilter}
          onValueChange={setReqFilter}
          options={[
            { value: '', label: '全部性质' },
            { value: 'required', label: t('required') },
            { value: 'elective', label: t('elective') },
          ]}
        />
      </div>

      {/* Course Cards */}
      {loading ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-52 animate-pulse rounded-2xl bg-[var(--block)]"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] p-12 text-center text-sm text-[var(--text-3)]">
          {t('noData')}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((c) => (
            <div
              key={c.id}
              onClick={() => onSelectCourse(c.id)}
              className="ac-card-hover group flex cursor-pointer flex-col justify-between rounded-2xl bg-[var(--block)] p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      style={{ backgroundColor: c.coverColor || '#84c56a' }}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                    >
                      {renderCourseIcon(c.coverIcon)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            c.required
                              ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                              : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                          }`}
                        >
                          {c.required ? t('required') : t('elective')}
                        </span>
                        <span className="truncate text-[11px] text-[var(--text-3)]">
                          {c.category}
                        </span>
                      </div>
                      <h3 className="mt-1 truncate text-[15px] font-semibold text-[var(--text)]">
                        {c.title}
                      </h3>
                    </div>
                  </div>

                  {isAdmin && (
                    <div
                      className="flex shrink-0 items-center gap-1 opacity-100 md:invisible md:opacity-0 md:group-hover:visible md:group-hover:opacity-100 transition-opacity"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCourse(c)
                          setDrawerOpen(true)
                          void fetchExams()
                            .then((r) => setExams(r.items ?? []))
                            .catch(() => {})
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(c)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                  {c.description || '暂无简介'}
                </p>

                {/* Linked exam badge */}
                {c.linkedExamId && (
                  <div className="mt-3 flex items-center gap-1.5 text-[11px]">
                    {c.examUnlocked ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 font-medium text-[var(--primary-text)]">
                        <Unlock className="h-3 w-3" />
                        {t('examUnlocked')}：{c.linkedExamTitle}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 font-medium text-[var(--warning-text)]">
                        <Lock className="h-3 w-3" />
                        {t('examLocked')}：{c.linkedExamTitle}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Footer Progress */}
              <div className="mt-4 space-y-2 border-t border-[var(--separator)] pt-3">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-3)]">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {c.totalChapters} {t('chaptersCount')} ·{' '}
                    {c.estimatedMinutes} {t('estMinutes')}
                  </span>
                  <span className="font-medium text-[var(--text-2)]">
                    {c.myPercent}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
                    style={{ width: `${c.myPercent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between pt-0.5 text-[11px]">
                  <span className="text-[var(--text-3)]">
                    {t('overallCompletion')} {c.overallCompletionRate}%
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-[var(--primary-text)]">
                    {c.myPercent >= 100 ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t('reviewCourse')}
                      </>
                    ) : c.myPercent > 0 ? (
                      t('continueStudy')
                    ) : (
                      t('startStudy')
                    )}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <CourseFormDrawer
        open={drawerOpen}
        course={editingCourse}
        exams={exams}
        onClose={() => setDrawerOpen(false)}
        onSaved={() => {
          void loadCourses(true)
          onDataChanged()
        }}
      />
    </div>
  )
}
