import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Award,
  BookMarked,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  Lock,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ExamFormModal } from '@/components/ExamFormModal'
import { QuestionFormDrawer } from '@/components/QuestionFormDrawer'
import { UserAvatar } from '@/components/UserAvatar'
import {
  createExportShortLink,
  deleteExamApi,
  deleteQuestionApi,
  fetchCoursesDedup,
  fetchExams,
  fetchPendingGrading,
  fetchQuestions,
  fetchWrongQuestions,
  importQuestionsApi,
  markWrongQuestionMasteredApi,
  startExamApi,
  submitManualGradeApi,
} from '@/lib/api'
import { confirmAction, downloadDooTaskFile, showToast } from '@/lib/dootask'
import {
  buildQuestionsExportXlsxBase64,
  buildQuestionTemplateXlsxBase64,
  parseQuestionExcelFile,
} from '@/lib/excel'
import { useLocale } from '@/lib/i18n'
import type {
  AttemptDetail,
  AuthUser,
  CourseSummary,
  ExamItem,
  QuestionItem,
  WrongQuestionItem,
} from '@/lib/types'

const ExamWorkbench = lazy(() =>
  import('@/components/ExamWorkbench').then((m) => ({
    default: m.ExamWorkbench,
  })),
)

type SubTab = 'exams' | 'wrong' | 'grading' | 'bank'

// SWR caches for zero-flicker sub-tab switching
let cachedExams: Array<ExamItem> | null = null
let cachedQuestions: Array<QuestionItem> | null = null

export function ExamsHubView({
  currentUser,
  createExamTrigger,
  pendingReviewCount,
  wrongCount,
  initialExamId,
  initialAttemptId,
  onClearInitialExamId,
  onGoCourse,
  onViewCertificates,
  onDataChanged,
}: {
  currentUser: AuthUser | null
  createExamTrigger: number
  pendingReviewCount: number
  wrongCount: number
  initialExamId?: string | null
  initialAttemptId?: string | null
  onClearInitialExamId?: () => void
  onGoCourse: (courseId: string) => void
  onViewCertificates: () => void
  onDataChanged: () => void
}) {
  const { t } = useLocale()
  const isAdmin = Boolean(currentUser?.isAdmin)

  const [subTab, setSubTab] = useState<SubTab>('exams')
  const [highlightedExamId, setHighlightedExamId] = useState<string | null>(
    initialExamId ?? null,
  )
  const [exams, setExams] = useState<Array<ExamItem>>(() => cachedExams ?? [])
  const [courses, setCourses] = useState<Array<CourseSummary>>([])
  const [questions, setQuestions] = useState<Array<QuestionItem>>(
    () => cachedQuestions ?? [],
  )
  const [wrongItems, setWrongItems] = useState<Array<WrongQuestionItem>>([])
  const [pendingAttempts, setPendingAttempts] = useState<Array<AttemptDetail>>(
    [],
  )
  const [recentGraded, setRecentGraded] = useState<Array<AttemptDetail>>([])

  // Active exam workbench
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(
    initialAttemptId ?? null,
  )
  const [activeExamObj, setActiveExamObj] = useState<ExamItem | null>(null)
  const [activeAttemptObj, setActiveAttemptObj] =
    useState<AttemptDetail | null>(null)

  // Exam & Question modals/drawers
  const [examModalOpen, setExamModalOpen] = useState(false)
  const [editingExam, setEditingExam] = useState<ExamItem | null>(null)
  const [qDrawerOpen, setQDrawerOpen] = useState(false)
  const [editingQ, setEditingQ] = useState<QuestionItem | null>(null)

  // Question Bank filters
  const [qCat, setQCat] = useState('')
  const [qType, setQType] = useState('')
  const [qDiff, setQDiff] = useState('')
  const [qKw, setQKw] = useState('')
  const importInputRef = useRef<HTMLInputElement | null>(null)

  // Wrong book filter
  const [wrongCat, setWrongCat] = useState('')

  // Manual grading state
  const [selectedGradeAttId, setSelectedGradeAttId] = useState<string>('')
  const [gradeInputs, setGradeInputs] = useState<
    Record<string, { score: string; comment: string }>
  >({})
  const [submittingGrade, setSubmittingGrade] = useState(false)

  const loadExams = useCallback(async () => {
    try {
      const res = await fetchExams()
      cachedExams = res.items ?? []
      setExams(cachedExams)
    } catch {
      // ignore
    }
  }, [])

  const loadQuestions = useCallback(async () => {
    try {
      const res = await fetchQuestions()
      cachedQuestions = res.items ?? []
      setQuestions(cachedQuestions)
    } catch {
      // ignore
    }
  }, [])

  const loadWrong = useCallback(async () => {
    try {
      const res = await fetchWrongQuestions({ category: wrongCat })
      setWrongItems(res.items ?? [])
    } catch {
      // ignore
    }
  }, [wrongCat])

  const loadGrading = useCallback(async () => {
    if (!isAdmin) return
    try {
      const res = await fetchPendingGrading()
      setPendingAttempts(res.pending ?? [])
      setRecentGraded(res.recentGraded ?? [])
      setSelectedGradeAttId((prev) => {
        if (prev && (res.pending ?? []).some((a) => a.id === prev)) return prev
        return res.pending?.[0]?.id ?? res.recentGraded?.[0]?.id ?? ''
      })
    } catch {
      // ignore
    }
  }, [isAdmin])

  useEffect(() => {
    void loadExams()
  }, [loadExams])

  useEffect(() => {
    if (!initialExamId) return
    setSubTab('exams')
    setHighlightedExamId(initialExamId)
  }, [initialExamId])

  useEffect(() => {
    if (!highlightedExamId || subTab !== 'exams') return
    if (!exams.some((ex) => ex.id === highlightedExamId)) return
    const raf = window.requestAnimationFrame(() => {
      const safeId =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(highlightedExamId)
          : highlightedExamId.replace(/"/g, '\\"')
      const el = document.querySelector(`[data-exam-id="${safeId}"]`)
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    })
    const timer = window.setTimeout(() => {
      setHighlightedExamId(null)
      onClearInitialExamId?.()
    }, 4000)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(timer)
    }
  }, [highlightedExamId, subTab, exams, onClearInitialExamId])

  useEffect(() => {
    if (subTab === 'bank') void loadQuestions()
    if (subTab === 'wrong') void loadWrong()
    if (subTab === 'grading') void loadGrading()
  }, [subTab, loadQuestions, loadWrong, loadGrading])

  useEffect(() => {
    if (createExamTrigger > 0 && isAdmin) {
      setEditingExam(null)
      setExamModalOpen(true)
      void Promise.all([
        fetchCoursesDedup()
          .then((r) => setCourses(r.items ?? []))
          .catch(() => {}),
        loadQuestions(),
      ])
    }
  }, [createExamTrigger, isAdmin, loadQuestions])

  const selectedGradeAtt = useMemo(() => {
    return (
      pendingAttempts.find((a) => a.id === selectedGradeAttId) ??
      recentGraded.find((a) => a.id === selectedGradeAttId) ??
      null
    )
  }, [pendingAttempts, recentGraded, selectedGradeAttId])

  useEffect(() => {
    if (!selectedGradeAtt) return
    const next: Record<string, { score: string; comment: string }> = {}
    for (const pq of selectedGradeAtt.paper) {
      if (pq.qType === 'essay') {
        const g = selectedGradeAtt.grading[pq.questionId]
        next[pq.questionId] = {
          score: g && !g.needsManual ? String(g.awarded) : '',
          comment: g?.comment ?? '',
        }
      }
    }
    setGradeInputs(next)
  }, [selectedGradeAtt])

  const filteredQuestions = useMemo(() => {
    const kw = qKw.trim().toLowerCase()
    return questions.filter((q) => {
      if (qCat && q.category !== qCat) return false
      if (qType && q.qType !== qType) return false
      if (qDiff && q.difficulty !== qDiff) return false
      if (
        kw &&
        !q.stem.toLowerCase().includes(kw) &&
        !q.category.toLowerCase().includes(kw)
      ) {
        return false
      }
      return true
    })
  }, [questions, qCat, qType, qDiff, qKw])

  const qCategories = useMemo(
    () => Array.from(new Set(questions.map((q) => q.category))),
    [questions],
  )
  const wrongCategories = useMemo(
    () => Array.from(new Set(wrongItems.map((w) => w.category))),
    [wrongItems],
  )

  if (activeAttemptId) {
    return (
      <Suspense
        fallback={
          <div className="h-72 animate-pulse rounded-2xl bg-[var(--block)]" />
        }
      >
        <ExamWorkbench
          attemptId={activeAttemptId}
          initialExam={activeExamObj}
          initialAttempt={activeAttemptObj}
          onExit={() => {
            setActiveAttemptId(null)
            setActiveExamObj(null)
            setActiveAttemptObj(null)
            void loadExams()
            onDataChanged()
          }}
          onViewCertificates={() => {
            setActiveAttemptId(null)
            setActiveExamObj(null)
            setActiveAttemptObj(null)
            onViewCertificates()
          }}
        />
      </Suspense>
    )
  }

  async function handleStartExam(exam: ExamItem) {
    try {
      const res = await startExamApi(exam.id)
      setActiveExamObj(res.exam)
      setActiveAttemptObj(res.attempt)
      setActiveAttemptId(res.attempt.id)
      if (res.resumed) {
        await showToast('info', '已为您无损恢复上次未交卷的答题草稿')
      }
    } catch (err) {
      await showToast('error', (err as Error).message || '无法开始考试')
    }
  }

  async function handleDownloadTemplate() {
    try {
      const b64 = await buildQuestionTemplateXlsxBase64()
      const link = await createExportShortLink({
        filename: 'academy-question-template.xlsx',
        contentBase64: b64,
      })
      await downloadDooTaskFile(link.url, link.filename)
    } catch (err) {
      await showToast('error', (err as Error).message || '下载模板失败')
    }
  }

  async function handleExportQuestions() {
    try {
      const b64 = await buildQuestionsExportXlsxBase64(filteredQuestions)
      const link = await createExportShortLink({
        filename: `academy-questions-${new Date().toISOString().slice(0, 10)}.xlsx`,
        contentBase64: b64,
      })
      await downloadDooTaskFile(link.url, link.filename)
      await showToast('success', `已导出 ${filteredQuestions.length} 道题目`)
    } catch (err) {
      await showToast('error', (err as Error).message || '导出失败')
    }
  }

  async function handleImportExcel(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const parsed = await parseQuestionExcelFile(file)
      if (parsed.length === 0) {
        await showToast('warning', '未解析到有效题目')
        return
      }
      const res = await importQuestionsApi(
        parsed as unknown as Array<Record<string, unknown>>,
      )
      await showToast('success', `成功批量导入 ${res.createdCount} 道题目`)
      await loadQuestions()
    } catch (err) {
      await showToast('error', (err as Error).message || '导入失败')
    }
  }

  async function handleSubmitGrade() {
    if (!selectedGradeAtt) return
    const essays = selectedGradeAtt.paper.filter((q) => q.qType === 'essay')
    const grades = essays.map((q) => {
      const inp = gradeInputs[q.questionId]
      return {
        questionId: q.questionId,
        score: Math.max(0, Math.min(q.score, Number(inp?.score) || 0)),
        comment: inp?.comment?.trim() ?? '',
      }
    })
    setSubmittingGrade(true)
    try {
      const res = await submitManualGradeApi(selectedGradeAtt.id, grades)
      await showToast(
        'success',
        res.certificate
          ? `阅卷完成（${res.attempt.totalScore}分，已自动发证 ${res.certificate.certCode} 并通知学员）`
          : `阅卷完成（最终成绩 ${res.attempt.totalScore} 分）并已通知学员`,
      )
      await loadGrading()
      onDataChanged()
    } catch (err) {
      await showToast('error', (err as Error).message || '提交评分失败')
    } finally {
      setSubmittingGrade(false)
    }
  }

  const subTabs: Array<{ id: SubTab; label: string; badge?: number }> = [
    { id: 'exams', label: t('subExamList') },
    { id: 'wrong', label: t('subWrongBook'), badge: wrongCount },
    ...(isAdmin
      ? [
          {
            id: 'grading' as const,
            label: t('subGrading'),
            badge: pendingReviewCount,
          },
          { id: 'bank' as const, label: t('subQuestionBank') },
        ]
      : []),
  ]

  return (
    <div className="space-y-4">
      {/* Sub-tab segmented strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
          {subTabs.map((st) => {
            const active = subTab === st.id
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setSubTab(st.id)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <span>{st.label}</span>
                {Boolean(st.badge && st.badge > 0) && (
                  <span
                    className={`inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none tabular-nums ${
                      st.id === 'grading'
                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    }`}
                  >
                    <span>{st.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {subTab === 'bank' && isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadTemplate()}
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
              {t('downloadTemplate')}
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".xlsx,.csv"
              onChange={handleImportExcel}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              {t('importExcel')}
            </button>
            <button
              type="button"
              onClick={() => void handleExportQuestions()}
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              {t('exportExcel')}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingQ(null)
                setQDrawerOpen(true)
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white ac-hover-primary"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              {t('newQuestion')}
            </button>
          </div>
        )}
      </div>

      {/* Sub-tab 1: Exam Cards */}
      {subTab === 'exams' && (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {exams.map((ex) => {
            const locked = ex.unlocked === false
            const hasDraft = Boolean(ex.activeAttemptId)
            const lastAtt = ex.myAttempts?.[0]
            const isHighlighted = highlightedExamId === ex.id
            return (
              <div
                key={ex.id}
                data-exam-id={ex.id}
                className={`ac-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 transition-shadow ${
                  isHighlighted ? 'ring-2 ring-[var(--brand)]' : ''
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                          {ex.category}
                        </span>
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                          {ex.mode === 'random' ? (
                            <>
                              <Shuffle className="h-2.5 w-2.5" />
                              {t('modeRandom')}
                            </>
                          ) : (
                            t('modeFixed')
                          )}
                        </span>
                        {ex.certEnabled && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--primary-text)]">
                            <Award className="h-2.5 w-2.5" />
                            电子证书
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1.5 text-[15px] font-semibold text-[var(--text)]">
                        {ex.title}
                      </h3>
                    </div>

                    {isAdmin && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingExam(ex)
                            setExamModalOpen(true)
                            void Promise.all([
                              fetchCoursesDedup()
                                .then((r) => setCourses(r.items ?? []))
                                .catch(() => {}),
                              loadQuestions(),
                            ])
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await confirmAction({
                              title: '删除考试',
                              content: `确定删除考试《${ex.title}》吗？`,
                              okType: 'danger',
                            })
                            if (!ok) return
                            await deleteExamApi(ex.id)
                            await loadExams()
                            onDataChanged()
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                    {ex.description}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-3)]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {ex.durationMinutes} 分钟
                    </span>
                    <span>
                      {t('passLine')} {ex.passScore}/{ex.totalScore} 分
                    </span>
                    <span>
                      {t('attemptsUsed')} {ex.myAttemptCount ?? 0}/
                      {ex.maxAttempts}
                    </span>
                    <span>
                      {ex.answerPolicy === 'after_deadline'
                        ? t('policyAfterDeadline')
                        : t('policyImmediate')}
                    </span>
                  </div>

                  {locked && ex.linkedCourseId && (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
                      <span className="inline-flex items-center gap-1.5">
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        需先完成《{ex.linkedCourseTitle}》必修章节（
                        {ex.courseReqCompleted}/{ex.courseReqTotal}）
                      </span>
                      <button
                        type="button"
                        onClick={() => onGoCourse(ex.linkedCourseId)}
                        className="shrink-0 font-semibold underline"
                      >
                        {t('goStudyCourse')}
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-3">
                  <div className="text-xs">
                    {ex.myPassed ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--primary-text)]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        已通过 · 最高 {ex.myBestScore ?? '-'} 分
                      </span>
                    ) : ex.myPendingReview ? (
                      <span className="font-medium text-[var(--warning-text)]">
                        已交卷 · 等待人工阅卷
                      </span>
                    ) : ex.myBestScore != null ? (
                      <span className="text-[var(--text-2)]">
                        最高分：{ex.myBestScore} 分
                      </span>
                    ) : (
                      <span className="text-[var(--text-3)]">尚未作答</span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {lastAtt && lastAtt.status !== 'in_progress' && (
                      <button
                        type="button"
                        onClick={() => setActiveAttemptId(lastAtt.id)}
                        className="inline-flex h-8 items-center rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
                      >
                        {t('viewResult')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => void handleStartExam(ex)}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white ac-hover-primary disabled:opacity-40"
                    >
                      <Play className="h-3 w-3" />
                      <span>
                        {hasDraft
                          ? t('resumeExam')
                          : (ex.myAttemptCount ?? 0) > 0
                            ? t('retakeExam')
                            : t('startExam')}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Sub-tab 2: Personal Wrong-Question Notebook */}
      {subTab === 'wrong' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <AppSelect
              variant="pill"
              value={wrongCat}
              onValueChange={setWrongCat}
              options={[
                { value: '', label: t('allCategories') },
                ...wrongCategories.map((c) => ({ value: c, label: c })),
              ]}
            />
          </div>

          {wrongItems.length === 0 ? (
            <div className="rounded-2xl bg-[var(--block)] p-12 text-center">
              <BookMarked className="mx-auto h-8 w-8 text-[var(--brand)]" />
              <p className="mt-2 text-sm text-[var(--text-2)]">
                {t('wrongEmpty')}
              </p>
            </div>
          ) : (
            wrongItems.map((w) => (
              <div
                key={w.questionId}
                className="ac-card-hover rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[var(--text-2)]">
                        {w.category}
                      </span>
                      <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 font-medium text-[var(--danger-text)]">
                        错 {w.wrongCount} 次
                      </span>
                    </div>
                    <h4 className="mt-1.5 text-sm font-semibold text-[var(--text)]">
                      {w.stem}
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await markWrongQuestionMasteredApi(w.questionId, true)
                      await showToast('success', '已标记掌握并移出错题本')
                      await loadWrong()
                      onDataChanged()
                    }}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t('markMastered')}
                  </button>
                </div>

                {w.options.length > 0 && (
                  <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {w.options.map((o) => (
                      <div
                        key={o.key}
                        className="rounded-lg bg-[var(--block-2)] px-3 py-1.5 text-xs text-[var(--text-2)]"
                      >
                        <strong className="mr-1 text-[var(--text)]">
                          {o.key}.
                        </strong>
                        {o.text}
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 space-y-1 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                  <div>
                    <span className="text-[var(--text-3)]">上次误选：</span>
                    <span className="text-[var(--danger-text)]">
                      {Array.isArray(w.lastUserAnswer)
                        ? w.lastUserAnswer.join('、')
                        : String(w.lastUserAnswer || '未作答')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-3)]">正确答案：</span>
                    <span className="font-semibold text-[var(--primary-text)]">
                      {Array.isArray(w.correctAnswer)
                        ? w.correctAnswer.join('、')
                        : String(w.correctAnswer)}
                    </span>
                  </div>
                  {w.explanation && (
                    <div className="text-[var(--text-2)]">
                      <span className="text-[var(--text-3)]">解析：</span>
                      {w.explanation}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Sub-tab 3: Admin Manual Grading Workbench */}
      {subTab === 'grading' && isAdmin && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-4">
            <div className="rounded-2xl bg-[var(--block)] p-3.5">
              <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                {t('pendingGradingTitle')}（{pendingAttempts.length}）
              </div>
              {pendingAttempts.length === 0 ? (
                <p className="py-4 text-center text-xs text-[var(--text-3)]">
                  暂无待阅卷答卷
                </p>
              ) : (
                <div className="space-y-1.5">
                  {pendingAttempts.map((a) => (
                    <div
                      key={a.id}
                      onClick={() => setSelectedGradeAttId(a.id)}
                      className={`cursor-pointer rounded-xl p-2.5 transition ${
                        selectedGradeAttId === a.id
                          ? 'bg-[var(--primary-soft)]'
                          : 'bg-[var(--block-2)] hover:bg-[var(--fill-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <UserAvatar
                          userid={a.userId}
                          nickname={a.userName}
                          size={22}
                          clickable={false}
                        />
                        <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warning-text)]">
                          待阅卷
                        </span>
                      </div>
                      <div className="mt-1.5 truncate text-xs font-medium text-[var(--text)]">
                        {a.examTitle}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        客观题 {a.objectiveScore} 分 · 切屏 {a.tabSwitches} 次
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {recentGraded.length > 0 && (
              <div className="rounded-2xl bg-[var(--block)] p-3.5">
                <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                  {t('recentGradedTitle')}（{recentGraded.length}）
                </div>
                <div className="space-y-1.5">
                  {recentGraded.map((a) => (
                    <div
                      key={a.id}
                      onClick={() => setSelectedGradeAttId(a.id)}
                      className={`cursor-pointer rounded-xl p-2.5 transition ${
                        selectedGradeAttId === a.id
                          ? 'bg-[var(--primary-soft)]'
                          : 'bg-[var(--block-2)] hover:bg-[var(--fill-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <UserAvatar
                          userid={a.userId}
                          nickname={a.userName}
                          size={20}
                          clickable={false}
                        />
                        <span className="text-xs font-semibold text-[var(--primary-text)]">
                          {a.totalScore}/{a.maxScore}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-xs text-[var(--text-2)]">
                        {a.examTitle}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-8">
            {selectedGradeAtt ? (
              <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] pb-3">
                  <div>
                    <h3 className="text-base font-semibold text-[var(--text)]">
                      {selectedGradeAtt.examTitle}
                    </h3>
                    <div className="mt-1 flex items-center gap-3 text-xs text-[var(--text-3)]">
                      <UserAvatar
                        userid={selectedGradeAtt.userId}
                        nickname={selectedGradeAtt.userName}
                        size={20}
                      />
                      <span>客观题：{selectedGradeAtt.objectiveScore} 分</span>
                      <span>
                        当前总分：{selectedGradeAtt.totalScore}/
                        {selectedGradeAtt.maxScore}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={submittingGrade}
                    onClick={() => void handleSubmitGrade()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white ac-hover-primary disabled:opacity-50 md:h-8"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    <span>
                      {submittingGrade ? '提交中...' : t('submitGrade')}
                    </span>
                  </button>
                </div>

                {selectedGradeAtt.paper
                  .filter((q) => q.qType === 'essay')
                  .map((q, idx) => {
                    const inp = gradeInputs[q.questionId] ?? {
                      score: '',
                      comment: '',
                    }
                    return (
                      <div
                        key={q.questionId}
                        className="space-y-3 rounded-xl bg-[var(--block-2)] p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-sm font-semibold text-[var(--text)]">
                            简答题 {idx + 1}：{q.stem}
                          </div>
                          <span className="shrink-0 rounded-full bg-[var(--info-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--info-text)]">
                            满分 {q.score} 分
                          </span>
                        </div>

                        <div className="rounded-xl bg-[var(--block)] p-3 text-xs leading-relaxed text-[var(--text)]">
                          <div className="mb-1 text-[11px] font-semibold text-[var(--text-3)]">
                            {t('studentAnswer')}
                          </div>
                          {String(
                            selectedGradeAtt.answers[q.questionId] || '未作答',
                          )}
                        </div>

                        {q.correctAnswer && (
                          <div className="rounded-xl bg-[var(--primary-soft)] p-3 text-xs leading-relaxed text-[var(--primary-text)]">
                            <div className="mb-1 text-[11px] font-semibold">
                              {t('referenceAnswer')}
                            </div>
                            {String(q.correctAnswer)}
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                          <div>
                            <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                              {t('scoreInput')}（0 ~ {q.score}）
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={q.score}
                              step="0.5"
                              value={inp.score}
                              onChange={(e) =>
                                setGradeInputs((prev) => ({
                                  ...prev,
                                  [q.questionId]: {
                                    ...inp,
                                    score: e.target.value,
                                  },
                                }))
                              }
                              className="ac-input"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                              {t('commentInput')}
                            </label>
                            <input
                              type="text"
                              value={inp.comment}
                              onChange={(e) =>
                                setGradeInputs((prev) => ({
                                  ...prev,
                                  [q.questionId]: {
                                    ...inp,
                                    comment: e.target.value,
                                  },
                                }))
                              }
                              placeholder="填写讲师评语，学员可在通知和解析中看到..."
                              className="ac-input"
                            />
                          </div>
                        </div>
                      </div>
                    )
                  })}
              </div>
            ) : (
              <div className="rounded-2xl bg-[var(--block)] p-12 text-center text-sm text-[var(--text-3)]">
                请从左侧选择一份待阅卷答卷
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 4: Admin Question Bank */}
      {subTab === 'bank' && isAdmin && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={qKw}
                onChange={(e) => setQKw(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="ac-input with-icon"
              />
            </div>
            <AppSelect
              variant="pill"
              value={qCat}
              onValueChange={setQCat}
              options={[
                { value: '', label: t('allCategories') },
                ...qCategories.map((c) => ({ value: c, label: c })),
              ]}
            />
            <AppSelect
              variant="pill"
              value={qType}
              onValueChange={setQType}
              options={[
                { value: '', label: t('allTypes') },
                { value: 'single', label: t('qSingle') },
                { value: 'multiple', label: t('qMultiple') },
                { value: 'judge', label: t('qJudge') },
                { value: 'blank', label: t('qBlank') },
                { value: 'essay', label: t('qEssay') },
              ]}
            />
            <AppSelect
              variant="pill"
              value={qDiff}
              onValueChange={setQDiff}
              options={[
                { value: '', label: t('allDifficulties') },
                { value: 'easy', label: t('diffEasy') },
                { value: 'medium', label: t('diffMedium') },
                { value: 'hard', label: t('diffHard') },
              ]}
            />
            <span className="text-xs text-[var(--text-3)]">
              共 {filteredQuestions.length} 题
            </span>
          </div>

          <div className="space-y-2">
            {filteredQuestions.map((q) => (
              <div
                key={q.id}
                className="ac-card-hover flex items-start justify-between gap-3 rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 font-medium text-[var(--primary-text)]">
                      {q.qType === 'single'
                        ? t('qSingle')
                        : q.qType === 'multiple'
                          ? t('qMultiple')
                          : q.qType === 'judge'
                            ? t('qJudge')
                            : q.qType === 'blank'
                              ? t('qBlank')
                              : t('qEssay')}
                    </span>
                    <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[var(--text-2)]">
                      {q.category}
                    </span>
                    <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[var(--text-2)]">
                      {q.difficulty === 'easy'
                        ? t('diffEasy')
                        : q.difficulty === 'hard'
                          ? t('diffHard')
                          : t('diffMedium')}
                    </span>
                    <span className="text-[var(--text-3)]">
                      {q.defaultScore} 分
                    </span>
                    {q.qType === 'multiple' && (
                      <span className="text-[var(--info-text)]">
                        {q.partialCreditRule === 'half'
                          ? t('partialHalf')
                          : t('partialAll')}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 text-sm font-medium text-[var(--text)]">
                    {q.stem}
                  </div>
                  {q.explanation && (
                    <div className="mt-1 text-xs text-[var(--text-3)]">
                      解析：{q.explanation}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingQ(q)
                      setQDrawerOpen(true)
                    }}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await confirmAction({
                        title: '删除题目',
                        content: '确认从题库中删除该题目吗？',
                        okType: 'danger',
                      })
                      if (!ok) return
                      await deleteQuestionApi(q.id)
                      await loadQuestions()
                      await showToast('success', '题目已删除')
                    }}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <QuestionFormDrawer
        open={qDrawerOpen}
        question={editingQ}
        onClose={() => setQDrawerOpen(false)}
        onSaved={() => void loadQuestions()}
      />

      <ExamFormModal
        open={examModalOpen}
        exam={editingExam}
        courses={courses}
        questions={questions}
        onClose={() => setExamModalOpen(false)}
        onSaved={() => {
          void loadExams()
          onDataChanged()
        }}
      />
    </div>
  )
}
