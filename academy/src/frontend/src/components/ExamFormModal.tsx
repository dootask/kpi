import { useEffect, useState } from 'react'
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { createExamApi, updateExamApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  CourseSummary,
  ExamItem,
  PartialCreditRule,
  QuestionItem,
  RandomRule,
} from '@/lib/types'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

export function ExamFormModal({
  open,
  exam,
  courses,
  questions,
  onClose,
  onSaved,
}: {
  open: boolean
  exam: ExamItem | null
  courses: Array<CourseSummary>
  questions: Array<QuestionItem>
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const displayExam = useFrozenSnapshot(exam, open)
  const isEdit = Boolean(displayExam)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('企业认证')
  const [mode, setMode] = useState<'fixed' | 'random'>('fixed')
  const [selectedQIds, setSelectedQIds] = useState<Array<string>>([])
  const [randomRules, setRandomRules] = useState<Array<RandomRule>>([
    { category: '', qType: 'single', difficulty: '', count: 3, scorePerQuestion: 20 },
    { category: '', qType: 'multiple', difficulty: '', count: 2, scorePerQuestion: 20 },
  ])
  const [shuffleOptions, setShuffleOptions] = useState(true)
  const [durationMinutes, setDurationMinutes] = useState('30')
  const [passScore, setPassScore] = useState('60')
  const [maxAttempts, setMaxAttempts] = useState('3')
  const [maxTabSwitches, setMaxTabSwitches] = useState('5')
  const [forceSubmitOnSwitch, setForceSubmitOnSwitch] = useState(false)
  const [answerPolicy, setAnswerPolicy] = useState<'immediate' | 'after_deadline'>(
    'immediate',
  )
  const [endAtLocal, setEndAtLocal] = useState('')
  const [linkedCourseId, setLinkedCourseId] = useState('')
  const [partialRule, setPartialRule] = useState<PartialCreditRule>('half')
  const [certEnabled, setCertEnabled] = useState(true)
  const [certTitle, setCertTitle] = useState('')
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (exam) {
      setTitle(exam.title)
      setDescription(exam.description)
      setCategory(exam.category)
      setMode(exam.mode)
      setSelectedQIds(exam.questionRefs.map((r) => r.questionId))
      setRandomRules(
        exam.randomRules.length > 0
          ? exam.randomRules
          : [{ category: '', qType: '', difficulty: '', count: 5, scorePerQuestion: 20 }],
      )
      setShuffleOptions(exam.shuffleOptions)
      setDurationMinutes(String(exam.durationMinutes))
      setPassScore(String(exam.passScore))
      setMaxAttempts(String(exam.maxAttempts))
      setMaxTabSwitches(String(exam.maxTabSwitches))
      setForceSubmitOnSwitch(exam.forceSubmitOnSwitch)
      setAnswerPolicy(exam.answerPolicy)
      setEndAtLocal(
        exam.endAt
          ? new Date(exam.endAt - new Date().getTimezoneOffset() * 60000)
              .toISOString()
              .slice(0, 16)
          : '',
      )
      setLinkedCourseId(exam.linkedCourseId || '')
      setPartialRule(exam.partialCreditRule || 'half')
      setCertEnabled(exam.certEnabled)
      setCertTitle(exam.certTitle || '')
    } else {
      setTitle('')
      setDescription('')
      setCategory('企业认证')
      setMode('fixed')
      setSelectedQIds(questions.slice(0, 5).map((q) => q.id))
      setRandomRules([
        { category: '', qType: 'single', difficulty: '', count: 2, scorePerQuestion: 20 },
        { category: '', qType: 'multiple', difficulty: '', count: 2, scorePerQuestion: 20 },
        { category: '', qType: 'judge', difficulty: '', count: 1, scorePerQuestion: 20 },
      ])
      setShuffleOptions(true)
      setDurationMinutes('30')
      setPassScore('60')
      setMaxAttempts('3')
      setMaxTabSwitches('5')
      setForceSubmitOnSwitch(false)
      setAnswerPolicy('immediate')
      setEndAtLocal('')
      setLinkedCourseId('')
      setPartialRule('half')
      setCertEnabled(true)
      setCertTitle('')
    }
  }, [open, exam, questions])

  if (!rendered) return null

  const categories = Array.from(new Set(questions.map((q) => q.category)))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) {
      await showToast('warning', '请填写考试名称')
      return
    }
    if (mode === 'fixed' && selectedQIds.length === 0) {
      await showToast('warning', '固定组卷请至少勾选 1 道题目')
      return
    }
    if (mode === 'random' && randomRules.every((r) => r.count <= 0)) {
      await showToast('warning', '随机抽卷请至少配置 1 条抽题规则')
      return
    }
    const qMap = new Map(questions.map((q) => [q.id, q]))
    const questionRefs = selectedQIds.map((id) => ({
      questionId: id,
      score: qMap.get(id)?.defaultScore ?? 10,
    }))
    const endAt = endAtLocal ? new Date(endAtLocal).getTime() : null

    setSaving(true)
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        category: category.trim() || '企业认证',
        mode,
        questionRefs,
        randomRules,
        shuffleOptions,
        durationMinutes: Math.max(5, Number(durationMinutes) || 30),
        passScore: Math.max(1, Number(passScore) || 60),
        maxAttempts: Math.max(1, Number(maxAttempts) || 3),
        maxTabSwitches: Math.max(0, Number(maxTabSwitches) || 0),
        forceSubmitOnSwitch,
        answerPolicy,
        endAt,
        linkedCourseId,
        partialCreditRule: partialRule,
        certEnabled,
        certTitle: certTitle.trim() || title.trim(),
        status: 'published',
      }
      if (exam) {
        await updateExamApi(exam.id, payload)
        await showToast('success', '考试配置已更新')
      } else {
        await createExamApi(payload)
        await showToast('success', '考试创建并发布成功')
      }
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="ac-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="ac-drawer-panel relative z-10 flex h-full w-full max-w-2xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="ac-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {isEdit ? '编辑考试配置' : t('newExam')}
          </h2>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  考试名称 *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：Q4 信息安全合规随机抽考"
                  className="ac-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  分类
                </label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="ac-input"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                考试说明
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                className="ac-textarea"
              />
            </div>

            {/* Paper Mode */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  组卷方式
                </label>
                <AppSelect
                  value={mode}
                  onValueChange={(v) => setMode(v as 'fixed' | 'random')}
                  options={[
                    { value: 'fixed', label: '固定选题组卷' },
                    { value: 'random', label: '规则随机抽卷（每次开考随机抽题）' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  前置关联课程（学考联动）
                </label>
                <AppSelect
                  value={linkedCourseId}
                  onValueChange={setLinkedCourseId}
                  options={[
                    { value: '', label: '无需前置课程，直接开考' },
                    ...courses.map((c) => ({ value: c.id, label: c.title })),
                  ]}
                />
              </div>
            </div>

            {/* Fixed selection or Random Rules */}
            {mode === 'fixed' ? (
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text)]">
                    从题库勾选题（已选 {selectedQIds.length} 题）
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedQIds(
                        selectedQIds.length === questions.length
                          ? []
                          : questions.map((q) => q.id),
                      )
                    }
                    className="text-[var(--primary-text)] hover:underline"
                  >
                    {selectedQIds.length === questions.length ? '清空' : '全选'}
                  </button>
                </div>
                <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                  {questions.map((q) => {
                    const checked = selectedQIds.includes(q.id)
                    return (
                      <label
                        key={q.id}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-[var(--fill)]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedQIds((prev) =>
                              checked
                                ? prev.filter((id) => id !== q.id)
                                : [...prev, q.id],
                            )
                          }
                          className="accent-[var(--brand)]"
                        />
                        <span className="shrink-0 rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]">
                          {q.qType} · {q.defaultScore}分
                        </span>
                        <span className="truncate text-[var(--text)]">
                          {q.stem}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text)]">
                    随机抽题规则（按分类 / 题型 / 难度）
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setRandomRules((prev) => [
                        ...prev,
                        {
                          category: '',
                          qType: '',
                          difficulty: '',
                          count: 2,
                          scorePerQuestion: 10,
                        },
                      ])
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                  >
                    <Plus className="h-3 w-3" />
                    添加规则
                  </button>
                </div>
                {randomRules.map((rule, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--block)] p-2 sm:grid-cols-6"
                  >
                    <AppSelect
                      value={rule.category}
                      onValueChange={(v) =>
                        setRandomRules((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, category: v } : r,
                          ),
                        )
                      }
                      options={[
                        { value: '', label: '任意分类' },
                        ...categories.map((c) => ({ value: c, label: c })),
                      ]}
                    />
                    <AppSelect
                      value={rule.qType}
                      onValueChange={(v) =>
                        setRandomRules((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, qType: v } : r,
                          ),
                        )
                      }
                      options={[
                        { value: '', label: '任意题型' },
                        { value: 'single', label: '单选' },
                        { value: 'multiple', label: '多选' },
                        { value: 'judge', label: '判断' },
                        { value: 'blank', label: '填空' },
                        { value: 'essay', label: '简答' },
                      ]}
                    />
                    <AppSelect
                      value={rule.difficulty}
                      onValueChange={(v) =>
                        setRandomRules((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, difficulty: v } : r,
                          ),
                        )
                      }
                      options={[
                        { value: '', label: '任意难度' },
                        { value: 'easy', label: '易' },
                        { value: 'medium', label: '中' },
                        { value: 'hard', label: '难' },
                      ]}
                    />
                    <input
                      type="number"
                      min={1}
                      value={rule.count}
                      onChange={(e) =>
                        setRandomRules((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, count: Number(e.target.value) || 1 }
                              : r,
                          ),
                        )
                      }
                      placeholder="题数"
                      className="ac-input"
                    />
                    <input
                      type="number"
                      min={1}
                      value={rule.scorePerQuestion}
                      onChange={(e) =>
                        setRandomRules((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? {
                                  ...r,
                                  scorePerQuestion: Number(e.target.value) || 10,
                                }
                              : r,
                          ),
                        )
                      }
                      placeholder="每题分"
                      className="ac-input"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setRandomRules((prev) =>
                          prev.filter((_, i) => i !== idx),
                        )
                      }
                      className="inline-flex h-10 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)] md:h-8"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Timing, Anti-cheat, Policy, Cert */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  时长（分钟）
                </label>
                <input
                  type="number"
                  min={5}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  className="ac-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  及格分
                </label>
                <input
                  type="number"
                  min={1}
                  value={passScore}
                  onChange={(e) => setPassScore(e.target.value)}
                  className="ac-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  最多作答次数
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(e.target.value)}
                  className="ac-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  最大切屏次数
                </label>
                <input
                  type="number"
                  min={0}
                  value={maxTabSwitches}
                  onChange={(e) => setMaxTabSwitches(e.target.value)}
                  className="ac-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  答案公布策略
                </label>
                <AppSelect
                  value={answerPolicy}
                  onValueChange={(v) =>
                    setAnswerPolicy(v as 'immediate' | 'after_deadline')
                  }
                  options={[
                    { value: 'immediate', label: '交卷立即可见分数与解析' },
                    { value: 'after_deadline', label: '截止时间后统一公布（防泄题）' },
                  ]}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  截止时间（可选）
                </label>
                <input
                  type="datetime-local"
                  value={endAtLocal}
                  onChange={(e) => setEndAtLocal(e.target.value)}
                  className="ac-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  多选评分规则
                </label>
                <AppSelect
                  value={partialRule}
                  onValueChange={(v) => setPartialRule(v as PartialCreditRule)}
                  options={[
                    { value: 'half', label: t('partialHalf') },
                    { value: 'all', label: t('partialAll') },
                  ]}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text)]">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={shuffleOptions}
                  onChange={(e) => setShuffleOptions(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
                开考自动打乱选项顺序
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={forceSubmitOnSwitch}
                  onChange={(e) => setForceSubmitOnSwitch(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
                超过切屏上限自动强制交卷
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={certEnabled}
                  onChange={(e) => setCertEnabled(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
                及格自动颁发电子证书
              </label>
            </div>

            {certEnabled && (
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  电子证书名称
                </label>
                <input
                  type="text"
                  value={certTitle}
                  onChange={(e) => setCertTitle(e.target.value)}
                  placeholder="默认同考试名称"
                  className="ac-input"
                />
              </div>
            )}
          </div>

          <div className="ac-safe-bottom flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 md:px-5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] md:h-8"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center rounded-full bg-[var(--brand)] px-5 text-xs font-medium text-white ac-hover-primary disabled:opacity-50 md:h-8"
            >
              {saving ? '保存中...' : t('save')}
            </button>
          </div>
        </form>
      </aside>
    </div>
  )
}
