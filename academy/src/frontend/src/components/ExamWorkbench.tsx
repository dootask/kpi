import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  EyeOff,
  Flag,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import {
  fetchAttemptDetail,
  reportTabSwitchApi,
  saveAttemptDraftApi,
  submitAttemptApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { AttemptDetail, ExamItem, PaperQuestion } from '@/lib/types'

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function formatAnswerDisplay(ans: unknown): string {
  if (ans == null || ans === '') return '未作答'
  if (Array.isArray(ans)) return ans.length > 0 ? ans.join('、') : '未作答'
  if (ans === 'T') return '正确'
  if (ans === 'F') return '错误'
  return String(ans)
}

export function ExamWorkbench({
  attemptId,
  initialExam,
  initialAttempt,
  onExit,
  onViewCertificates,
}: {
  attemptId: string
  initialExam?: ExamItem | null
  initialAttempt?: AttemptDetail | null
  onExit: () => void
  onViewCertificates: () => void
}) {
  const { t } = useLocale()
  useBackLayer(true, onExit, { escape: false })
  const [exam, setExam] = useState<ExamItem | null>(initialExam ?? null)
  const [attempt, setAttempt] = useState<AttemptDetail | null>(
    initialAttempt ?? null,
  )
  const [answers, setAnswers] = useState<Record<string, string | Array<string>>>(
    () => initialAttempt?.answers ?? {},
  )
  const [flags, setFlags] = useState<Array<string>>(
    () => initialAttempt?.flags ?? [],
  )
  const [currentIdx, setCurrentIdx] = useState(0)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>(
    'idle',
  )
  const [submitting, setSubmitting] = useState(false)
  const [timeLeftMs, setTimeLeftMs] = useState<number>(() =>
    initialAttempt ? Math.max(0, initialAttempt.deadlineAt - Date.now()) : 0,
  )
  const [tabSwitches, setTabSwitches] = useState(
    initialAttempt?.tabSwitches ?? 0,
  )

  const answersRef = useRef(answers)
  answersRef.current = answers
  const flagsRef = useRef(flags)
  flagsRef.current = flags
  const draftTimerRef = useRef<number | null>(null)
  const autoSubmittedRef = useRef(false)
  const lastSwitchTsRef = useRef(0)

  // Hydrate if opened directly via attemptId
  useEffect(() => {
    if (initialAttempt && initialExam) return
    let cancelled = false
    void fetchAttemptDetail(attemptId)
      .then((res) => {
        if (cancelled) return
        setExam(res.exam)
        setAttempt(res.attempt)
        setAnswers(res.attempt.answers ?? {})
        setFlags(res.attempt.flags ?? [])
        setTabSwitches(res.attempt.tabSwitches ?? 0)
        setTimeLeftMs(Math.max(0, res.attempt.deadlineAt - Date.now()))
      })
      .catch((err) => {
        void showToast('error', (err as Error).message || '加载试卷失败')
      })
    return () => {
      cancelled = true
    }
  }, [attemptId, initialAttempt, initialExam])

  const isTaking = attempt?.status === 'in_progress'

  // Debounced auto-save draft to backend
  const scheduleDraftSave = useCallback(
    (
      nextAnswers: Record<string, string | Array<string>>,
      nextFlags: Array<string>,
    ) => {
      if (!attempt || attempt.status !== 'in_progress') return
      setSaveState('saving')
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current)
      draftTimerRef.current = window.setTimeout(async () => {
        try {
          await saveAttemptDraftApi(attempt.id, {
            answers: nextAnswers,
            flags: nextFlags,
          })
          setSaveState('saved')
        } catch {
          setSaveState('idle')
        }
      }, 650)
    },
    [attempt],
  )

  useEffect(() => {
    return () => {
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current)
    }
  }, [])

  const doSubmit = useCallback(
    async (force = false) => {
      if (!attempt || attempt.status !== 'in_progress' || submitting) return
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current)
      setSubmitting(true)
      try {
        const res = await submitAttemptApi(attempt.id, {
          answers: answersRef.current,
          flags: flagsRef.current,
          forceSubmitted: force,
        })
        setAttempt(res.attempt)
        if (res.certificate) {
          await showToast(
            'success',
            `恭喜通过考核！已颁发电子证书 ${res.certificate.certCode}`,
          )
        } else if (res.attempt.status === 'pending_review') {
          await showToast('success', '交卷成功，简答题已提交讲师人工阅卷')
        } else {
          await showToast('success', '交卷成功')
        }
      } catch (err) {
        await showToast('error', (err as Error).message || '交卷失败')
      } finally {
        setSubmitting(false)
      }
    },
    [attempt, submitting],
  )

  // Precision countdown timer + auto submit on timeout
  useEffect(() => {
    if (!isTaking || !attempt) return
    const tick = () => {
      const remain = Math.max(0, attempt.deadlineAt - Date.now())
      setTimeLeftMs(remain)
      if (remain <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true
        void showToast('warning', '考试时间已到，系统正在自动交卷...')
        void doSubmit(true)
      }
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [isTaking, attempt, doSubmit])

  // Anti-cheat tab-switch detection (visibilitychange + window blur)
  useEffect(() => {
    if (!isTaking || !attempt) return
    const reportSwitch = () => {
      const now = Date.now()
      // Avoid duplicate events firing within 1.5s (blur + visibilitychange together)
      if (now - lastSwitchTsRef.current < 1500) return
      lastSwitchTsRef.current = now
      void reportTabSwitchApi(attempt.id, {
        answers: answersRef.current,
        flags: flagsRef.current,
      })
        .then((res) => {
          setTabSwitches(res.tabSwitches)
          if (res.forceSubmitted && res.attempt) {
            setAttempt(res.attempt)
            void showToast(
              'error',
              `切屏次数达到上限（${res.maxTabSwitches} 次），系统已强制交卷`,
            )
          } else if (res.maxTabSwitches > 0) {
            void showToast(
              'warning',
              `检测到切屏行为（第 ${res.tabSwitches}/${res.maxTabSwitches} 次），请保持在考试页面作答`,
            )
          }
        })
        .catch(() => {})
    }
    const onVisibility = () => {
      if (document.hidden) reportSwitch()
    }
    const onBlur = () => {
      reportSwitch()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
    }
  }, [isTaking, attempt])

  if (!attempt || !exam) {
    return (
      <div className="h-72 animate-pulse rounded-2xl bg-[var(--block)]" />
    )
  }

  const paper = attempt.paper
  const currentQ: PaperQuestion | undefined = paper[currentIdx]

  function updateAnswer(qid: string, val: string | Array<string>) {
    const next = { ...answers, [qid]: val }
    setAnswers(next)
    scheduleDraftSave(next, flags)
  }

  function toggleFlag(qid: string) {
    const next = flags.includes(qid)
      ? flags.filter((id) => id !== qid)
      : [...flags, qid]
    setFlags(next)
    scheduleDraftSave(answers, next)
  }

  const answeredCount = paper.filter((q) => {
    const v = answers[q.questionId]
    return Array.isArray(v) ? v.length > 0 : Boolean(v && String(v).trim())
  }).length

  async function handleManualSubmitClick() {
    const unanswered = paper.length - answeredCount
    const ok = await confirmAction({
      title: '确认提交试卷',
      content:
        unanswered > 0
          ? `你还有 ${unanswered} 道题未作答，确定现在交卷吗？`
          : '全部题目已完成作答，确定提交试卷吗？',
      okType: 'primary',
    })
    if (ok) await doSubmit(false)
  }

  // ---- Post-Submission Result & Review View ----
  if (!isTaking) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回考试列表
            </button>
            <h2 className="text-[15px] font-semibold text-[var(--text)]">
              {exam.title} · 成绩与解析
            </h2>
          </div>
          {attempt.certCode && (
            <button
              type="button"
              onClick={onViewCertificates}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white ac-hover-primary"
            >
              <Award className="h-3.5 w-3.5" />
              查看电子证书 ({attempt.certCode})
            </button>
          )}
        </div>

        {/* Summary Score Banner */}
        <div className="grid grid-cols-1 gap-3 rounded-2xl bg-[var(--block)] p-5 md:grid-cols-4">
          <div className="md:col-span-2">
            <div className="flex items-center gap-2">
              {attempt.status === 'pending_review' ? (
                <span className="rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--warning-text)]">
                  {t('pendingReview')}
                </span>
              ) : !attempt.answersRevealed && attempt.totalScore === null ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--info-text)]">
                  <EyeOff className="h-3.5 w-3.5" />
                  截止时间后统一公布成绩与解析
                </span>
              ) : attempt.passed ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--primary-text)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('passed')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--danger-text)]">
                  <XCircle className="h-3.5 w-3.5" />
                  {t('failed')}
                </span>
              )}
              {attempt.forceSubmitted && (
                <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] text-[var(--danger-text)]">
                  系统强制交卷
                </span>
              )}
            </div>
            <div className="mt-2 text-3xl font-bold tracking-tight text-[var(--text)]">
              {attempt.totalScore !== null ? (
                <>
                  {attempt.totalScore}
                  <span className="ml-1 text-sm font-normal text-[var(--text-3)]">
                    / {attempt.maxScore} 分
                  </span>
                </>
              ) : (
                <span className="text-lg font-semibold text-[var(--text-2)]">
                  成绩暂未公布
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              及格线 {exam.passScore} 分 · 切屏 {attempt.tabSwitches} 次
              {attempt.status === 'pending_review'
                ? ' · 客观题已自动判分，等待讲师批阅简答题'
                : ''}
            </p>
          </div>

          <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <div className="text-[var(--text-3)]">客观题得分</div>
            <div className="mt-1 text-lg font-semibold text-[var(--text)]">
              {attempt.objectiveScore !== null ? attempt.objectiveScore : '-'}
            </div>
          </div>
          <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <div className="text-[var(--text-3)]">主观题得分</div>
            <div className="mt-1 text-lg font-semibold text-[var(--text)]">
              {attempt.subjectiveScore !== null ? attempt.subjectiveScore : '-'}
            </div>
          </div>
        </div>

        {/* Question-by-Question Review */}
        {!attempt.answersRevealed ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center">
            <EyeOff className="mx-auto h-8 w-8 text-[var(--text-3)]" />
            <p className="mt-2 text-sm font-medium text-[var(--text)]">
              本场考试开启了「截止后统一公布答案」防泄题策略
            </p>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              {exam.endAt
                ? `预计公布时间：${new Date(exam.endAt).toLocaleString()}`
                : '请等待管理员公布最终成绩与解析'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {paper.map((q, idx) => {
              const gr = attempt.grading[q.questionId]
              const myAns = attempt.answers[q.questionId]
              return (
                <div
                  key={q.questionId}
                  className="rounded-2xl bg-[var(--block)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="text-sm font-medium text-[var(--text)]">
                      <span className="mr-1.5 text-[var(--text-3)]">
                        {idx + 1}.
                      </span>
                      {q.stem}
                    </div>
                    {gr && (
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          gr.needsManual
                            ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            : gr.correct
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : gr.partial
                                ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                                : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        }`}
                      >
                        {gr.needsManual
                          ? '待人工阅卷'
                          : `${gr.awarded} / ${gr.maxScore} 分`}
                      </span>
                    )}
                  </div>

                  {q.options.length > 0 && (
                    <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {q.options.map((opt) => (
                        <div
                          key={opt.key}
                          className="rounded-lg bg-[var(--block-2)] px-3 py-1.5 text-xs text-[var(--text-2)]"
                        >
                          <strong className="mr-1.5 text-[var(--text)]">
                            {opt.key}.
                          </strong>
                          {opt.text}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 space-y-1 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div>
                      <span className="text-[var(--text-3)]">你的作答：</span>
                      <span className="font-medium text-[var(--text)]">
                        {formatAnswerDisplay(myAns)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-3)]">正确答案：</span>
                      <span className="font-semibold text-[var(--primary-text)]">
                        {formatAnswerDisplay(q.correctAnswer)}
                      </span>
                    </div>
                    {q.explanation && (
                      <div className="pt-1 text-[var(--text-2)]">
                        <span className="text-[var(--text-3)]">解析：</span>
                        {q.explanation}
                      </div>
                    )}
                    {gr?.comment && (
                      <div className="pt-1 text-[var(--info-text)]">
                        <span>讲师评语：</span>
                        {gr.comment}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  // ---- Active Exam-Taking Immersive Workbench ----
  const isLowTime = timeLeftMs < 5 * 60 * 1000
  const isFlagged = currentQ ? flags.includes(currentQ.questionId) : false

  return (
    <div className="space-y-4">
      {/* Top Sticky Exam Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
            title="草稿已自动保存，稍后可无损继续"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            暂离（保留草稿）
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[var(--text)]">
              {exam.title}
            </h2>
            <div className="text-[11px] text-[var(--text-3)]">
              {saveState === 'saving'
                ? t('savingDraft')
                : saveState === 'saved'
                  ? t('draftSaved')
                  : `已答 ${answeredCount}/${paper.length} 题`}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Anti-cheat Tab Switch Counter */}
          <div
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium ${
              tabSwitches > 0
                ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                : 'bg-[var(--fill)] text-[var(--text-2)]'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>
              {t('tabSwitches')}: {tabSwitches}
              {exam.maxTabSwitches > 0 ? `/${exam.maxTabSwitches}` : ''}
            </span>
          </div>

          {/* Precision Countdown */}
          <div
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-mono text-xs font-bold tabular-nums ${
              isLowTime
                ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>{formatCountdown(timeLeftMs)}</span>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleManualSubmitClick()}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white ac-hover-primary disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{submitting ? t('submitting') : t('submitExam')}</span>
          </button>
        </div>
      </div>

      {/* Main Split: Question Navigator + Active Question Card */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Question Navigator Card */}
        <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[var(--text)]">
            <span>{t('answerSheet')}</span>
            <span className="text-[var(--text-3)]">
              {answeredCount}/{paper.length}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-6 gap-2 sm:grid-cols-8 lg:grid-cols-5">
            {paper.map((q, idx) => {
              const v = answers[q.questionId]
              const hasAns = Array.isArray(v)
                ? v.length > 0
                : Boolean(v && String(v).trim())
              const flagged = flags.includes(q.questionId)
              const active = idx === currentIdx
              return (
                <button
                  key={q.questionId}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  className={`relative flex h-9 items-center justify-center rounded-xl text-xs font-semibold transition ${
                    active
                      ? 'ring-2 ring-[var(--brand)] bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : hasAns
                        ? 'bg-[var(--brand)] text-white'
                        : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]'
                  }`}
                >
                  {idx + 1}
                  {flagged && (
                    <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-[var(--warning)]" />
                  )}
                </button>
              )
            })}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[var(--separator)] pt-3 text-[11px] text-[var(--text-3)]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded bg-[var(--brand)]" />
              {t('answered')}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded bg-[var(--fill)]" />
              {t('unanswered')}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--warning)]" />
              {t('flagged')}
            </span>
          </div>
          {exam.maxTabSwitches > 0 && (
            <div className="mt-3 flex items-start gap-1.5 rounded-xl bg-[var(--block-2)] p-2.5 text-[11px] text-[var(--text-3)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warning-text)]" />
              <span>
                防作弊提示：考试期间切换标签页或窗口将自动记录次数
                {exam.forceSubmitOnSwitch
                  ? `，达到 ${exam.maxTabSwitches} 次将强制交卷`
                  : ''}
                。
              </span>
            </div>
          )}
        </div>

        {/* Active Question */}
        {currentQ && (
          <div className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-5 lg:col-span-8">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 font-semibold text-[var(--primary-text)]">
                    第 {currentIdx + 1} / {paper.length} 题
                  </span>
                  <span className="rounded-full bg-[var(--fill)] px-2.5 py-0.5 font-medium text-[var(--text-2)]">
                    {currentQ.qType === 'single'
                      ? t('qSingle')
                      : currentQ.qType === 'multiple'
                        ? `${t('qMultiple')} · ${
                            currentQ.partialCreditRule === 'half'
                              ? t('partialHalf')
                              : t('partialAll')
                          }`
                        : currentQ.qType === 'judge'
                          ? t('qJudge')
                          : currentQ.qType === 'blank'
                            ? t('qBlank')
                            : t('qEssay')}
                  </span>
                  <span className="text-[var(--text-3)]">
                    {currentQ.score} 分
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => toggleFlag(currentQ.questionId)}
                  className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium transition ${
                    isFlagged
                      ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>{isFlagged ? t('flagged') : t('flagQuestion')}</span>
                </button>
              </div>

              <h3 className="mt-4 text-base leading-relaxed font-semibold text-[var(--text)]">
                {currentQ.stem}
              </h3>

              {/* Input area by question type */}
              <div className="mt-5 space-y-2.5">
                {(currentQ.qType === 'single' || currentQ.qType === 'judge') &&
                  currentQ.options.map((opt) => {
                    const selected = answers[currentQ.questionId] === opt.key
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() =>
                          updateAnswer(currentQ.questionId, opt.key)
                        }
                        className={`flex w-full items-center gap-3 rounded-xl border-[1.5px] px-4 py-3 text-left text-sm transition ${
                          selected
                            ? 'border-[var(--brand)] bg-[var(--primary-soft)] text-[var(--text)]'
                            : 'border-transparent bg-[var(--block-2)] text-[var(--text)] hover:bg-[var(--fill-hover)]'
                        }`}
                      >
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold leading-none ${
                            selected
                              ? 'bg-[var(--brand)] text-white'
                              : 'bg-[var(--fill)] text-[var(--text-2)]'
                          }`}
                        >
                          {opt.key}
                        </span>
                        <span>{opt.text}</span>
                      </button>
                    )
                  })}

                {currentQ.qType === 'multiple' &&
                  currentQ.options.map((opt) => {
                    const cur = Array.isArray(answers[currentQ.questionId])
                      ? (answers[currentQ.questionId] as Array<string>)
                      : []
                    const selected = cur.includes(opt.key)
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          const next = selected
                            ? cur.filter((k) => k !== opt.key)
                            : [...cur, opt.key].sort()
                          updateAnswer(currentQ.questionId, next)
                        }}
                        className={`flex w-full items-center gap-3 rounded-xl border-[1.5px] px-4 py-3 text-left text-sm transition ${
                          selected
                            ? 'border-[var(--brand)] bg-[var(--primary-soft)] text-[var(--text)]'
                            : 'border-transparent bg-[var(--block-2)] text-[var(--text)] hover:bg-[var(--fill-hover)]'
                        }`}
                      >
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold ${
                            selected
                              ? 'bg-[var(--brand)] text-white'
                              : 'bg-[var(--fill)] text-[var(--text-2)]'
                          }`}
                        >
                          {opt.key}
                        </span>
                        <span>{opt.text}</span>
                      </button>
                    )
                  })}

                {currentQ.qType === 'blank' && (
                  <input
                    type="text"
                    value={String(answers[currentQ.questionId] ?? '')}
                    onChange={(e) =>
                      updateAnswer(currentQ.questionId, e.target.value)
                    }
                    placeholder="请输入填空答案..."
                    className="ac-input"
                  />
                )}

                {currentQ.qType === 'essay' && (
                  <textarea
                    value={String(answers[currentQ.questionId] ?? '')}
                    onChange={(e) =>
                      updateAnswer(currentQ.questionId, e.target.value)
                    }
                    rows={6}
                    placeholder="请分点作答（实时自动保存草稿，交卷后由讲师人工阅卷）..."
                    className="ac-textarea"
                  />
                )}
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-[var(--separator)] pt-4">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="inline-flex h-10 items-center rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] disabled:opacity-40 md:h-8"
              >
                {t('prevQuestion')}
              </button>
              {currentIdx < paper.length - 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    setCurrentIdx((i) => Math.min(paper.length - 1, i + 1))
                  }
                  className="inline-flex h-10 items-center rounded-full bg-[var(--brand)] px-5 text-xs font-medium text-white ac-hover-primary md:h-8"
                >
                  {t('nextQuestion')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleManualSubmitClick()}
                  className="inline-flex h-10 items-center rounded-full bg-[var(--brand)] px-5 text-xs font-medium text-white ac-hover-primary md:h-8"
                >
                  {t('submitExam')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
