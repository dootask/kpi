import { useEffect, useState } from 'react'
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { createQuestionApi, updateQuestionApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  DifficultyLevel,
  PartialCreditRule,
  QuestionItem,
  QuestionOption,
  QuestionType,
} from '@/lib/types'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

export function QuestionFormDrawer({
  open,
  question,
  onClose,
  onSaved,
}: {
  open: boolean
  question: QuestionItem | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const displayQuestion = useFrozenSnapshot(question, open)
  const isEdit = Boolean(displayQuestion)

  const [qType, setQType] = useState<QuestionType>('single')
  const [category, setCategory] = useState('信息安全')
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium')
  const [stem, setStem] = useState('')
  const [options, setOptions] = useState<Array<QuestionOption>>([
    { key: 'A', text: '' },
    { key: 'B', text: '' },
    { key: 'C', text: '' },
    { key: 'D', text: '' },
  ])
  const [singleAns, setSingleAns] = useState('A')
  const [multiAns, setMultiAns] = useState<Array<string>>(['A', 'B'])
  const [judgeAns, setJudgeAns] = useState('T')
  const [textAns, setTextAns] = useState('')
  const [defaultScore, setDefaultScore] = useState('10')
  const [partialRule, setPartialRule] = useState<PartialCreditRule>('half')
  const [explanation, setExplanation] = useState('')
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    const release = holdDrawerCapsule()
    return () => release()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (question) {
      setQType(question.qType)
      setCategory(question.category)
      setDifficulty(question.difficulty)
      setStem(question.stem)
      setOptions(
        question.options.length > 0
          ? question.options
          : [
              { key: 'A', text: '' },
              { key: 'B', text: '' },
              { key: 'C', text: '' },
              { key: 'D', text: '' },
            ],
      )
      if (question.qType === 'single') {
        setSingleAns(String(question.answer || 'A'))
      } else if (question.qType === 'multiple') {
        setMultiAns(
          Array.isArray(question.answer)
            ? question.answer
            : String(question.answer || '')
                .split(',')
                .filter(Boolean),
        )
      } else if (question.qType === 'judge') {
        setJudgeAns(String(question.answer || 'T'))
      } else if (question.qType === 'blank') {
        setTextAns(
          Array.isArray(question.answer)
            ? question.answer.join('|')
            : String(question.answer || ''),
        )
      } else {
        setTextAns(String(question.answer || ''))
      }
      setDefaultScore(String(question.defaultScore || 10))
      setPartialRule(question.partialCreditRule || 'half')
      setExplanation(question.explanation || '')
    } else {
      setQType('single')
      setCategory('信息安全')
      setDifficulty('medium')
      setStem('')
      setOptions([
        { key: 'A', text: '' },
        { key: 'B', text: '' },
        { key: 'C', text: '' },
        { key: 'D', text: '' },
      ])
      setSingleAns('A')
      setMultiAns(['A', 'B'])
      setJudgeAns('T')
      setTextAns('')
      setDefaultScore('10')
      setPartialRule('half')
      setExplanation('')
    }
  }, [open, question])

  if (!rendered) return null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!stem.trim()) {
      await showToast('warning', '请输入题干内容')
      return
    }
    let finalOptions: Array<QuestionOption> = []
    let finalAnswer: string | Array<string> = ''

    if (qType === 'single') {
      finalOptions = options.filter((o) => o.text.trim())
      if (finalOptions.length < 2) {
        await showToast('warning', '单选题至少需要 2 个有效选项')
        return
      }
      finalAnswer = singleAns
    } else if (qType === 'multiple') {
      finalOptions = options.filter((o) => o.text.trim())
      if (finalOptions.length < 2) {
        await showToast('warning', '多选题至少需要 2 个有效选项')
        return
      }
      if (multiAns.length === 0) {
        await showToast('warning', '请勾选至少 1 个正确答案')
        return
      }
      finalAnswer = multiAns
    } else if (qType === 'judge') {
      finalOptions = [
        { key: 'T', text: '正确' },
        { key: 'F', text: '错误' },
      ]
      finalAnswer = judgeAns
    } else if (qType === 'blank') {
      finalAnswer = textAns
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
      if (finalAnswer.length === 0) {
        await showToast('warning', '请填写填空题标准答案')
        return
      }
    } else {
      finalAnswer = textAns.trim()
    }

    setSaving(true)
    try {
      const payload = {
        qType,
        category: category.trim() || '综合知识',
        difficulty,
        stem: stem.trim(),
        options: finalOptions,
        answer: finalAnswer,
        defaultScore: Math.max(1, Number(defaultScore) || 10),
        partialCreditRule: partialRule,
        explanation: explanation.trim(),
      }
      if (question) {
        await updateQuestionApi(question.id, payload)
        await showToast('success', '题目已更新')
      } else {
        await createQuestionApi(payload)
        await showToast('success', '题目已入库')
      }
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const nextLetters = ['A', 'B', 'C', 'D', 'E', 'F']

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="ac-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        data-state={state}
        className="ac-drawer-panel relative z-10 flex h-full w-full max-w-xl flex-col bg-[var(--block)]"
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
            {isEdit ? '编辑题目' : t('newQuestion')}
          </h2>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  题型
                </label>
                <AppSelect
                  value={qType}
                  onValueChange={(v) => setQType(v as QuestionType)}
                  options={[
                    { value: 'single', label: t('qSingle') },
                    { value: 'multiple', label: t('qMultiple') },
                    { value: 'judge', label: t('qJudge') },
                    { value: 'blank', label: t('qBlank') },
                    { value: 'essay', label: t('qEssay') },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  知识点分类
                </label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="ac-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  难度
                </label>
                <AppSelect
                  value={difficulty}
                  onValueChange={(v) => setDifficulty(v as DifficultyLevel)}
                  options={[
                    { value: 'easy', label: t('diffEasy') },
                    { value: 'medium', label: t('diffMedium') },
                    { value: 'hard', label: t('diffHard') },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                题干内容 *
              </label>
              <textarea
                value={stem}
                onChange={(e) => setStem(e.target.value)}
                rows={3}
                placeholder="请输入清晰的题干描述..."
                className="ac-textarea"
              />
            </div>

            {(qType === 'single' || qType === 'multiple') && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    选项列表（勾选左侧作为正确答案）
                  </span>
                  {options.length < 6 && (
                    <button
                      type="button"
                      onClick={() =>
                        setOptions((prev) => [
                          ...prev,
                          {
                            key: nextLetters[prev.length] ?? `O${prev.length + 1}`,
                            text: '',
                          },
                        ])
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <Plus className="h-3 w-3" />
                      添加选项
                    </button>
                  )}
                </div>
                {options.map((opt, idx) => {
                  const checked =
                    qType === 'single'
                      ? singleAns === opt.key
                      : multiAns.includes(opt.key)
                  return (
                    <div key={opt.key} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (qType === 'single') {
                            setSingleAns(opt.key)
                          } else {
                            setMultiAns((prev) =>
                              prev.includes(opt.key)
                                ? prev.filter((k) => k !== opt.key)
                                : [...prev, opt.key].sort(),
                            )
                          }
                        }}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold transition ${
                          checked
                            ? 'bg-[var(--brand)] text-white'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                        }`}
                      >
                        {opt.key}
                      </button>
                      <input
                        type="text"
                        value={opt.text}
                        onChange={(e) => {
                          const v = e.target.value
                          setOptions((prev) =>
                            prev.map((o, i) =>
                              i === idx ? { ...o, text: v } : o,
                            ),
                          )
                        }}
                        placeholder={`选项 ${opt.key} 内容`}
                        className="ac-input flex-1"
                      />
                      {options.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setOptions((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {qType === 'judge' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  正确答案
                </label>
                <AppSelect
                  value={judgeAns}
                  onValueChange={setJudgeAns}
                  options={[
                    { value: 'T', label: '正确 (T)' },
                    { value: 'F', label: '错误 (F)' },
                  ]}
                />
              </div>
            )}

            {(qType === 'blank' || qType === 'essay') && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {qType === 'blank'
                    ? '标准答案（多个等价答案用 | 分隔，如：最小权限|Least Privilege）'
                    : '参考评分要点（供人工阅卷参考）'}
                </label>
                <textarea
                  value={textAns}
                  onChange={(e) => setTextAns(e.target.value)}
                  rows={qType === 'essay' ? 3 : 2}
                  className="ac-textarea"
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  默认分值
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={defaultScore}
                  onChange={(e) => setDefaultScore(e.target.value)}
                  className="ac-input"
                />
              </div>
              {qType === 'multiple' && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    多选评分规则
                  </label>
                  <AppSelect
                    value={partialRule}
                    onValueChange={(v) =>
                      setPartialRule(v as PartialCreditRule)
                    }
                    options={[
                      { value: 'half', label: t('partialHalf') },
                      { value: 'all', label: t('partialAll') },
                    ]}
                  />
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                答案解析说明
              </label>
              <textarea
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                rows={2}
                placeholder="交卷解析与错题本中展示给学员..."
                className="ac-textarea"
              />
            </div>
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
