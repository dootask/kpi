import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BellRing,
  CheckCircle2,
  Circle,
  ClipboardPlus,
  Clock,
  Download,
  FileText,
  Lock,
  Paperclip,
  Plus,
  Trash2,
  Unlock,
  Upload,
  Users,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserAvatar } from '@/components/UserAvatar'
import {
  createAssignmentApi,
  createChapterApi,
  deleteAssignmentApi,
  deleteAttachmentApi,
  deleteChapterApi,
  fetchCourseDetail,
  fetchDooTaskDepartments,
  getAttachmentShortLinkApi,
  remindCourseLearnersApi,
  updateChapterProgressApi,
  uploadCourseAttachmentApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  createStudyFollowUpTask,
  downloadDooTaskFile,
  pickDooTaskUsers,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { SafeMarkdown } from '@/lib/markdown'
import type {
  AuthUser,
  CourseAttachment,
  CourseChapter,
  CourseSummary,
  DepartmentInfo,
  LearnerCourseStatus,
  UserLite,
} from '@/lib/types'

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s > 0 ? `${m}m ${s}s` : `${m}m`
}

export function CourseReaderView({
  courseId,
  currentUser,
  onBack,
  onGoExam,
  onDataChanged,
}: {
  courseId: string
  currentUser: AuthUser | null
  onBack: () => void
  onGoExam: (examId: string) => void
  onDataChanged: () => void
}) {
  const { t } = useLocale()
  const isAdmin = Boolean(currentUser?.isAdmin)
  useBackLayer(true, onBack, { escape: false })

  const [course, setCourse] = useState<CourseSummary | null>(null)
  const [chapters, setChapters] = useState<Array<CourseChapter>>([])
  const [attachments, setAttachments] = useState<Array<CourseAttachment>>([])
  const [learners, setLearners] = useState<Array<LearnerCourseStatus>>([])
  const [activeChapterId, setActiveChapterId] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [subPanel, setSubPanel] = useState<'read' | 'plan'>('read')

  // Chapter add form (admin)
  const [showAddCh, setShowAddCh] = useState(false)
  const [newChTitle, setNewChTitle] = useState('')
  const [newChMd, setNewChMd] = useState('')
  const [newChMin, setNewChMin] = useState('10')
  const [newChReq, setNewChReq] = useState(true)

  // Assignment form (admin)
  const [targetType, setTargetType] = useState<'all' | 'department' | 'users'>(
    'all',
  )
  const [departments, setDepartments] = useState<Array<DepartmentInfo>>([])
  const [selectedDeptId, setSelectedDeptId] = useState('')
  const [pickedUsers, setPickedUsers] = useState<Array<UserLite>>([])
  const [dueDate, setDueDate] = useState('')
  const [remindNote, setRemindNote] = useState('')
  const [reminding, setReminding] = useState(false)

  // Study timer for current chapter
  const studyStartRef = useRef<number>(Date.now())
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const loadDetail = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const res = await fetchCourseDetail(courseId)
        setCourse(res.course)
        setChapters(res.chapters)
        setAttachments(res.attachments)
        setLearners(res.learners)
        setActiveChapterId((prev) => {
          if (prev && res.chapters.some((c) => c.id === prev)) return prev
          const firstIncomplete = res.chapters.find((c) => !c.completed)
          return firstIncomplete?.id ?? res.chapters[0]?.id ?? ''
        })
      } catch (err) {
        await showToast('error', (err as Error).message || '加载课程失败')
      } finally {
        setLoading(false)
      }
    },
    [courseId],
  )

  useEffect(() => {
    void loadDetail(false)
  }, [loadDetail])

  useEffect(() => {
    if (isAdmin && subPanel === 'plan' && departments.length === 0) {
      void fetchDooTaskDepartments()
        .then((r) => setDepartments(r.items ?? []))
        .catch(() => {})
    }
  }, [isAdmin, subPanel, departments.length])

  useEffect(() => {
    studyStartRef.current = Date.now()
  }, [activeChapterId])

  const activeChapter =
    chapters.find((c) => c.id === activeChapterId) ?? chapters[0] ?? null

  async function handleToggleChapter(ch: CourseChapter) {
    const elapsedSec = Math.min(
      600,
      Math.max(5, Math.round((Date.now() - studyStartRef.current) / 1000)),
    )
    studyStartRef.current = Date.now()
    try {
      const res = await updateChapterProgressApi(courseId, ch.id, {
        completed: !ch.completed,
        addSeconds: elapsedSec,
      })
      setCourse(res.course)
      setChapters(res.chapters)
      onDataChanged()
      if (!ch.completed && res.examUnlocked && res.course.linkedExamId) {
        await showToast('success', '必修章节已全部学完，关联认证考核已自动解锁！')
      } else {
        await showToast(
          'success',
          !ch.completed ? '已标记章节学习完成' : '已取消完成标记',
        )
      }
    } catch (err) {
      await showToast('error', (err as Error).message || '更新进度失败')
    }
  }

  async function handleUploadCourseware(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      await uploadCourseAttachmentApi(courseId, file, activeChapter?.id ?? '')
      await showToast('success', '课件资料已安全上传')
      await loadDetail(true)
    } catch (err) {
      await showToast('error', (err as Error).message || '上传课件失败')
    }
  }

  async function handleDownloadAttachment(att: CourseAttachment) {
    try {
      const res = await getAttachmentShortLinkApi(courseId, att.id)
      await downloadDooTaskFile(res.url, res.filename)
    } catch (err) {
      await showToast('error', (err as Error).message || '获取下载链接失败')
    }
  }

  async function handleDeleteAttachment(att: CourseAttachment) {
    const ok = await confirmAction({
      title: '删除课件',
      content: `确认删除课件「${att.filename}」吗？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteAttachmentApi(courseId, att.id)
      await loadDetail(true)
      await showToast('success', '课件已删除')
    } catch (err) {
      await showToast('error', (err as Error).message || '删除失败')
    }
  }

  async function handleAddChapter(e: React.FormEvent) {
    e.preventDefault()
    if (!newChTitle.trim()) return
    try {
      await createChapterApi(courseId, {
        title: newChTitle.trim(),
        contentMd: newChMd.trim() || '## 本章内容\n\n请补充课程讲义。',
        durationMinutes: Math.max(1, Number(newChMin) || 10),
        required: newChReq,
      })
      setNewChTitle('')
      setNewChMd('')
      setShowAddCh(false)
      await loadDetail(true)
      onDataChanged()
      await showToast('success', '已添加章节')
    } catch (err) {
      await showToast('error', (err as Error).message || '添加章节失败')
    }
  }

  async function handleDeleteChapter(ch: CourseChapter) {
    const ok = await confirmAction({
      title: '删除章节',
      content: `确定删除章节「${ch.title}」吗？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteChapterApi(courseId, ch.id)
      await loadDetail(true)
      onDataChanged()
      await showToast('success', '章节已删除')
    } catch (err) {
      await showToast('error', (err as Error).message || '删除失败')
    }
  }

  async function handleCreateAssignment() {
    let targetIds: Array<number> = []
    let targetNames: Array<{ id: number; name: string }> = []
    if (targetType === 'department') {
      const did = Number(selectedDeptId)
      if (!did) {
        await showToast('warning', '请选择目标部门')
        return
      }
      const d = departments.find((x) => x.id === did)
      targetIds = [did]
      targetNames = [{ id: did, name: d?.name ?? `部门#${did}` }]
    } else if (targetType === 'users') {
      if (pickedUsers.length === 0) {
        await showToast('warning', '请先选择指派学员')
        return
      }
      targetIds = pickedUsers.map((u) => u.userid)
      targetNames = pickedUsers.map((u) => ({
        id: u.userid,
        name: u.nickname,
      }))
    }
    const dueAt = dueDate ? new Date(`${dueDate}T23:59:59`).getTime() : null
    try {
      await createAssignmentApi(courseId, {
        targetType,
        targetIds,
        targetNames,
        dueAt,
      })
      setPickedUsers([])
      setDueDate('')
      await loadDetail(true)
      await showToast('success', '学习计划已指派')
    } catch (err) {
      await showToast('error', (err as Error).message || '指派失败')
    }
  }

  async function handleRemindIncomplete() {
    setReminding(true)
    try {
      const res = await remindCourseLearnersApi(courseId, {
        note: remindNote.trim(),
      })
      if (res.targetCount === 0) {
        await showToast('info', '当前没有未完成的已指派学员，可先选择学员指派')
      } else {
        await showToast(
          'success',
          `已向 ${res.sentCount}/${res.targetCount} 位未完成学员发送催学通知`,
        )
      }
      setRemindNote('')
    } catch (err) {
      await showToast('error', (err as Error).message || '发送催学通知失败')
    } finally {
      setReminding(false)
    }
  }

  async function handleCreateFollowTask() {
    if (!course) return
    const incomplete = learners.filter((l) => !l.completed)
    const names = incomplete.map((l) => l.userName).join('、') || '相关学员'
    await createStudyFollowUpTask({
      name: `【培训跟进】完成《${course.title}》课程学习`,
      content: [
        `课程名称：${course.title}`,
        `课程分类：${course.category}（${course.required ? '必修' : '选修'}）`,
        `当前全员完成率：${course.overallCompletionRate}%（已完成 ${course.completedLearnerCount}/${course.learnerCount} 人）`,
        `待跟进学员：${names}`,
        course.linkedExamTitle
          ? `关联考核：完成必修章节后请参加《${course.linkedExamTitle}》`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
      owner: incomplete.map((l) => l.userId).filter((id) => id > 0),
    })
  }

  if (loading && !course) {
    return (
      <div className="space-y-3">
        <div className="h-12 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-80 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    )
  }

  if (!course) return null

  const chapterAttachments = attachments.filter(
    (a) => !a.chapterId || a.chapterId === activeChapter?.id,
  )

  return (
    <div className="space-y-4">
      {/* Top breadcrumb & mode switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] px-4 py-3">
        <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span>{t('backToCourses')}</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
                {course.title}
              </h2>
              <span
                className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ${
                  course.required
                    ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                }`}
              >
                {course.required ? t('required') : t('elective')}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-3)]">
              <span>
                {t('progress')}：{course.myCompletedChapters}/
                {course.totalChapters} ({course.myPercent}%)
              </span>
              <span>
                {t('studyTime')}：{formatDuration(course.myStudySeconds)}
              </span>
              <span>
                {t('overallCompletion')}：{course.overallCompletionRate}%
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setSubPanel('read')}
              className={`h-7 rounded-[10px] px-3 text-xs font-medium transition ${
                subPanel === 'read'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-2)]'
              }`}
            >
              沉浸学习
            </button>
            <button
              type="button"
              onClick={() => setSubPanel('plan')}
              className={`h-7 rounded-[10px] px-3 text-xs font-medium transition ${
                subPanel === 'plan'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-2)]'
              }`}
            >
              {t('assignPlan')}
            </button>
          </div>
        </div>
      </div>

      {/* Course-Exam Linkage Banner */}
      {course.linkedExamId && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 ${
            course.examUnlocked
              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
              : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs font-medium">
            {course.examUnlocked ? (
              <Unlock className="h-4 w-4 shrink-0" />
            ) : (
              <Lock className="h-4 w-4 shrink-0" />
            )}
            <span>
              {course.examUnlocked
                ? `已学完全部必修章节！关联考核《${course.linkedExamTitle}》已解锁`
                : `学考联动：完成全部 ${course.requiredChapters} 个必修章节（当前 ${course.myCompletedRequired}/${course.requiredChapters}）后自动解锁《${course.linkedExamTitle}》`}
            </span>
          </div>
          {course.examUnlocked && (
            <button
              type="button"
              onClick={() => onGoExam(course.linkedExamId)}
              className="inline-flex h-8 shrink-0 items-center rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white transition ac-hover-primary"
            >
              {t('goExam')}
            </button>
          )}
        </div>
      )}

      {subPanel === 'read' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Chapter Directory Sidebar */}
          <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-3.5 lg:col-span-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text)]">
                课程目录（{chapters.length}）
              </span>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowAddCh((v) => !v)}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                >
                  <Plus className="h-3 w-3" />
                  {t('addChapter')}
                </button>
              )}
            </div>

            {showAddCh && isAdmin && (
              <form
                onSubmit={handleAddChapter}
                className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
              >
                <input
                  type="text"
                  value={newChTitle}
                  onChange={(e) => setNewChTitle(e.target.value)}
                  placeholder="新章节标题"
                  className="ac-input"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    value={newChMin}
                    onChange={(e) => setNewChMin(e.target.value)}
                    placeholder="分钟"
                    className="ac-input"
                  />
                  <AppSelect
                    value={newChReq ? '1' : '0'}
                    onValueChange={(v) => setNewChReq(v === '1')}
                    options={[
                      { value: '1', label: '必修章节' },
                      { value: '0', label: '选修章节' },
                    ]}
                  />
                </div>
                <textarea
                  value={newChMd}
                  onChange={(e) => setNewChMd(e.target.value)}
                  rows={3}
                  placeholder="Markdown 章节内容..."
                  className="ac-textarea"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowAddCh(false)}
                    className="h-7 rounded-full bg-[var(--fill)] px-3 text-xs text-[var(--text-2)]"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    className="h-7 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white"
                  >
                    {t('save')}
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-1.5">
              {chapters.map((ch, index) => {
                const isActive = activeChapter?.id === ch.id
                return (
                  <div
                    key={ch.id}
                    onClick={() => setActiveChapterId(ch.id)}
                    className={`group flex cursor-pointer items-start gap-2.5 rounded-xl p-2.5 transition ${
                      isActive
                        ? 'bg-[var(--primary-soft)]'
                        : 'hover:bg-[var(--fill-subtle)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        void handleToggleChapter(ch)
                      }}
                      className="mt-0.5 shrink-0 text-[var(--primary-text)]"
                      title={ch.completed ? '已完成' : '标记完成'}
                    >
                      {ch.completed ? (
                        <CheckCircle2 className="h-4 w-4 text-[var(--brand)]" />
                      ) : (
                        <Circle className="h-4 w-4 text-[var(--text-3)]" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-[var(--text-3)]">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span
                          className={`truncate text-xs font-medium ${
                            isActive
                              ? 'text-[var(--primary-text)]'
                              : 'text-[var(--text)]'
                          }`}
                        >
                          {ch.title}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--text-3)]">
                        <span className="inline-flex items-center gap-0.5">
                          <Clock className="h-3 w-3" />
                          {ch.durationMinutes} {t('estMinutes')}
                        </span>
                        {ch.required && (
                          <span className="inline-flex items-center whitespace-nowrap rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] leading-none text-[var(--text-2)]">
                            {t('required')}
                          </span>
                        )}
                      </div>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleDeleteChapter(ch)
                        }}
                        className="shrink-0 opacity-100 transition md:invisible md:opacity-0 md:group-hover:visible md:group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Immersive Markdown Reader */}
          <div className="space-y-4 lg:col-span-8">
            {activeChapter ? (
              <div className="rounded-2xl bg-[var(--block)] p-5 md:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--separator)] pb-4">
                  <div>
                    <h3 className="text-lg font-semibold text-[var(--text)]">
                      {activeChapter.title}
                    </h3>
                    <div className="mt-1 flex items-center gap-3 text-xs text-[var(--text-3)]">
                      <span>
                        预计 {activeChapter.durationMinutes} {t('estMinutes')}
                      </span>
                      <span>
                        {t('studyTime')}：
                        {formatDuration(activeChapter.studySeconds)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleToggleChapter(activeChapter)}
                    className={`inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-xs font-medium transition md:h-8 ${
                      activeChapter.completed
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--brand)] text-white ac-hover-primary'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {activeChapter.completed
                        ? t('completed')
                        : t('markComplete')}
                    </span>
                  </button>
                </div>

                <div className="py-4">
                  <SafeMarkdown content={activeChapter.contentMd} />
                </div>

                {/* Courseware Attachments */}
                <div className="mt-4 border-t border-[var(--separator)] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <Paperclip className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      <span>
                        {t('courseware')}（{chapterAttachments.length}）
                      </span>
                    </div>
                    {isAdmin && (
                      <>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,.gif"
                          onChange={handleUploadCourseware}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-hover)]"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>{t('uploadCourseware')}</span>
                        </button>
                      </>
                    )}
                  </div>

                  {chapterAttachments.length > 0 ? (
                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {chapterAttachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <FileText className="h-4 w-4 shrink-0 text-[var(--info-text)]" />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-medium text-[var(--text)]">
                                {att.filename}
                              </div>
                              <div className="text-[10px] text-[var(--text-3)]">
                                {att.ext.toUpperCase()} ·{' '}
                                {(att.size / 1024).toFixed(1)} KB
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDownloadAttachment(att)}
                              className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                            >
                              <Download className="h-3 w-3" />
                              {t('download')}
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteAttachment(att)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-[var(--text-3)]">
                      暂无上传的 PDF / 图片课件资料
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
                该课程尚未添加章节
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Study Plan Assignment, Learner Progress & One-Click Remind */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            {isAdmin && (
              <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {t('assignNow')}
                </h3>
                <div className="space-y-2.5">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-2)]">
                      指派范围
                    </label>
                    <AppSelect
                      value={targetType}
                      onValueChange={(v) =>
                        setTargetType(v as 'all' | 'department' | 'users')
                      }
                      options={[
                        { value: 'all', label: '全员指派' },
                        { value: 'department', label: '指定部门' },
                        { value: 'users', label: '指定成员（原生选人）' },
                      ]}
                    />
                  </div>

                  {targetType === 'department' && (
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-2)]">
                        选择部门
                      </label>
                      <AppSelect
                        value={selectedDeptId}
                        onValueChange={setSelectedDeptId}
                        placeholder="请选择组织部门"
                        options={
                          departments.length > 0
                            ? departments.map((d) => ({
                                value: String(d.id),
                                label: `${d.name} (${d.total_count}人)`,
                              }))
                            : [{ value: '', label: '暂无部门数据（仅在工作台内可用）' }]
                        }
                      />
                    </div>
                  )}

                  {targetType === 'users' && (
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="text-xs text-[var(--text-2)]">
                          已选成员（{pickedUsers.length}）
                        </label>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await pickDooTaskUsers({
                              selected: pickedUsers.map((u) => u.userid),
                              title: '选择培训学员',
                            })
                            if (res) setPickedUsers(res)
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                        >
                          <Users className="h-3 w-3" />
                          选择成员
                        </button>
                      </div>
                      {pickedUsers.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {pickedUsers.map((u) => (
                            <span
                              key={u.userid}
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5"
                            >
                              <UserAvatar
                                userid={u.userid}
                                nickname={u.nickname}
                                avatar={u.avatar}
                                size={18}
                                clickable={false}
                              />
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="min-w-0">
                    <label className="mb-1 block text-xs text-[var(--text-2)]">
                      截止日期（可选）
                    </label>
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="ac-input"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCreateAssignment()}
                    className="inline-flex h-10 w-full items-center justify-center rounded-full bg-[var(--brand)] text-xs font-medium text-white transition ac-hover-primary md:h-8"
                  >
                    确认指派学习计划
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                当前生效的学习计划（{course.assignments.length}）
              </h3>
              {course.assignments.length === 0 ? (
                <p className="text-xs text-[var(--text-3)]">暂无指派计划</p>
              ) : (
                course.assignments.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text)]">
                        {a.targetType === 'all'
                          ? '全员必修计划'
                          : a.targetType === 'department'
                            ? `部门：${a.targetNames.map((n) => n.name).join('、')}`
                            : `指定成员：${a.targetNames.map((n) => n.name).join('、')}`}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {a.dueAt
                          ? `截止：${new Date(a.dueAt).toLocaleDateString()}`
                          : '无截止日期'}
                      </div>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await confirmAction({
                            title: '移除学习计划',
                            content: '确定移除这条已指派的学习计划吗？',
                            okType: 'danger',
                          })
                          if (!ok) return
                          await deleteAssignmentApi(courseId, a.id)
                          await loadDetail(true)
                        }}
                        className="text-[var(--danger-text)] hover:opacity-80"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {t('learnersProgress')}（{learners.length}）
                  </h3>
                  <p className="text-xs text-[var(--text-3)]">
                    已完成 {course.completedLearnerCount}/{course.learnerCount}{' '}
                    人 · 完成率 {course.overallCompletionRate}%
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCreateFollowTask()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-hover)]"
                  >
                    <ClipboardPlus className="h-3.5 w-3.5" />
                    <span>{t('createFollowTask')}</span>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={reminding}
                      onClick={() => void handleRemindIncomplete()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition ac-hover-primary disabled:opacity-50"
                    >
                      <BellRing className="h-3.5 w-3.5" />
                      <span>{reminding ? '发送中...' : t('remindIncomplete')}</span>
                    </button>
                  )}
                </div>
              </div>

              {isAdmin && (
                <div className="mb-3">
                  <input
                    type="text"
                    value={remindNote}
                    onChange={(e) => setRemindNote(e.target.value)}
                    placeholder="可选：填写催学附加留言（如：请于本周五前完成学习与认证考核）"
                    className="ac-input"
                  />
                </div>
              )}

              <div className="space-y-2">
                {learners.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-3)]">
                    暂无学员学习记录
                  </p>
                ) : (
                  learners.map((l) => (
                    <div
                      key={l.userId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5"
                    >
                      <UserAvatar
                        userid={l.userId}
                        nickname={l.userName}
                        size={26}
                      />
                      <div className="flex items-center gap-3 text-xs">
                        <span className="text-[var(--text-2)]">
                          {l.completedChapters}/{l.totalChapters} 章节 ·{' '}
                          {formatDuration(l.studySeconds)}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            l.completed
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          }`}
                        >
                          {l.completed ? '已完成' : `${l.percent}%`}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
