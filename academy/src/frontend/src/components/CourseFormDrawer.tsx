import { useEffect, useState } from 'react'
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { createCourseApi, updateCourseApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { CourseSummary, ExamItem } from '@/lib/types'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

const COVER_COLORS = [
  { value: '#84c56a', label: '青翠绿（默认）' },
  { value: '#2f7ae5', label: '商务蓝' },
  { value: '#f5a524', label: '琥珀橙' },
  { value: '#8b5cf6', label: '优雅紫' },
  { value: '#0ea5e9', label: '晴空青' },
]

const COVER_ICONS = [
  { value: 'book', label: '书本（通用）' },
  { value: 'shield', label: '盾牌（安全合规）' },
  { value: 'rocket', label: '火箭（效率协作）' },
  { value: 'cpu', label: '芯片（产研技术）' },
  { value: 'briefcase', label: '公文包（管理业务）' },
]

interface DraftChapter {
  title: string
  durationMinutes: number
  required: boolean
  contentMd: string
}

export function CourseFormDrawer({
  open,
  course,
  exams,
  onClose,
  onSaved,
}: {
  open: boolean
  course: CourseSummary | null
  exams: Array<ExamItem>
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const displayCourse = useFrozenSnapshot(course, open)
  const isEdit = Boolean(displayCourse)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('通用培训')
  const [coverColor, setCoverColor] = useState('#84c56a')
  const [coverIcon, setCoverIcon] = useState('book')
  const [required, setRequired] = useState(true)
  const [estimatedMinutes, setEstimatedMinutes] = useState('30')
  const [linkedExamId, setLinkedExamId] = useState('')
  const [chapters, setChapters] = useState<Array<DraftChapter>>([])
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    const release = holdDrawerCapsule()
    return () => release()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (course) {
      setTitle(course.title)
      setDescription(course.description)
      setCategory(course.category || '通用培训')
      setCoverColor(course.coverColor || '#84c56a')
      setCoverIcon(course.coverIcon || 'book')
      setRequired(course.required)
      setEstimatedMinutes(String(course.estimatedMinutes || 30))
      setLinkedExamId(course.linkedExamId || '')
      setChapters([])
    } else {
      setTitle('')
      setDescription('')
      setCategory('通用培训')
      setCoverColor('#84c56a')
      setCoverIcon('book')
      setRequired(true)
      setEstimatedMinutes('30')
      setLinkedExamId('')
      setChapters([
        {
          title: '第一章：课程导学与核心要求',
          durationMinutes: 10,
          required: true,
          contentMd:
            '## 学习目标\n\n- 理解本课程的核心规范与落地标准\n- 掌握常见问题处理方法',
        },
      ])
    }
  }, [open, course])

  if (!rendered) return null

  const examOptions = [
    { value: '', label: '暂不关联考核' },
    ...exams.map((ex) => ({ value: ex.id, label: ex.title })),
  ]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) {
      await showToast('warning', '请填写课程名称')
      return
    }
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        title: title.trim(),
        description: description.trim(),
        category: category.trim() || '通用培训',
        coverColor,
        coverIcon,
        required,
        estimatedMinutes: Math.max(5, Number(estimatedMinutes) || 30),
        linkedExamId,
        status: 'published',
      }
      if (course) {
        await updateCourseApi(course.id, payload)
        await showToast('success', '课程已更新')
      } else {
        payload.chapters = chapters.filter((c) => c.title.trim())
        await createCourseApi(payload)
        await showToast('success', '课程创建成功')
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
        data-state={state}
        className="ac-drawer-panel relative z-10 flex h-full w-full max-w-xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="ac-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition hover:bg-[var(--fill)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {isEdit ? t('editCourse') : t('newCourse')}
          </h2>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                课程名称 *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：新员工入职安全与制度必修"
                className="ac-input"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                课程简介
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="概述适用对象、学习目标与考核说明..."
                className="ac-textarea"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  课程分类
                </label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="信息安全 / 效率协作"
                  className="ac-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  课程性质
                </label>
                <AppSelect
                  value={required ? 'required' : 'elective'}
                  onValueChange={(v) => setRequired(v === 'required')}
                  options={[
                    { value: 'required', label: '必修课（计入待学角标）' },
                    { value: 'elective', label: '选修课' },
                  ]}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  预计时长（分钟）
                </label>
                <input
                  type="number"
                  min={5}
                  max={600}
                  value={estimatedMinutes}
                  onChange={(e) => setEstimatedMinutes(e.target.value)}
                  className="ac-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  封面主题色
                </label>
                <AppSelect
                  value={coverColor}
                  onValueChange={setCoverColor}
                  options={COVER_COLORS}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  封面图标
                </label>
                <AppSelect
                  value={coverIcon}
                  onValueChange={setCoverIcon}
                  options={COVER_ICONS}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                关联认证考试（学考联动）
              </label>
              <AppSelect
                value={linkedExamId}
                onValueChange={setLinkedExamId}
                options={examOptions}
              />
            </div>

            {!course && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    初始课程章节（支持 Markdown）
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setChapters((prev) => [
                        ...prev,
                        {
                          title: `第${prev.length + 1}章：新章节`,
                          durationMinutes: 10,
                          required: true,
                          contentMd: '## 章节要点\n\n- 要点 1\n- 要点 2',
                        },
                      ])
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    添加章节
                  </button>
                </div>

                {chapters.map((ch, idx) => (
                  <div
                    key={idx}
                    className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={ch.title}
                        onChange={(e) => {
                          const v = e.target.value
                          setChapters((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, title: v } : it,
                            ),
                          )
                        }}
                        placeholder="章节标题"
                        className="ac-input flex-1"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setChapters((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <textarea
                      value={ch.contentMd}
                      onChange={(e) => {
                        const v = e.target.value
                        setChapters((prev) =>
                          prev.map((it, i) =>
                            i === idx ? { ...it, contentMd: v } : it,
                          ),
                        )
                      }}
                      rows={3}
                      placeholder="Markdown 章节正文..."
                      className="ac-textarea"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="ac-safe-bottom flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 md:px-5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center justify-center rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:h-8"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center justify-center rounded-full bg-[var(--brand)] px-5 text-xs font-medium text-white transition ac-hover-primary disabled:opacity-50 md:h-8"
            >
              {saving ? '保存中...' : t('save')}
            </button>
          </div>
        </form>
      </aside>
    </div>
  )
}
