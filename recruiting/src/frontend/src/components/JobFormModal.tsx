import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Eye, FileText, Users, X } from 'lucide-react'
import { UserChip } from '@/components/RecruitingBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import { createJobApi, updateJobApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  pickDooTaskUsers,
  registerBeforeClose,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { renderMarkdownToSafeHtml } from '@/lib/markdown'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  DepartmentLite,
  EmploymentType,
  Job,
  JobStatus,
  UserLite,
} from '@/lib/types'

interface JobFormModalProps {
  open: boolean
  editingJob: Job | null
  departments: Array<DepartmentLite>
  currentUser?: UserLite | null
  onClose: () => void
  onSaved: (job: Job) => void
}

export function JobFormModal({
  open,
  editingJob,
  departments,
  currentUser,
  onClose,
  onSaved,
}: JobFormModalProps) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const retainedJobRef = useRef<Job | null>(editingJob)
  if (open) retainedJobRef.current = editingJob
  const activeJob = open ? editingJob : retainedJobRef.current
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [departmentValue, setDepartmentValue] = useState('')
  const [customDept, setCustomDept] = useState('')
  const [location, setLocation] = useState('')
  const [salaryRange, setSalaryRange] = useState('')
  const [employmentType, setEmploymentType] =
    useState<EmploymentType>('full_time')
  const [headcount, setHeadcount] = useState('1')
  const [status, setStatus] = useState<JobStatus>('open')
  const [publicEnabled, setPublicEnabled] = useState(true)
  const [descriptionMd, setDescriptionMd] = useState('')
  const [previewMd, setPreviewMd] = useState(false)
  const [owner, setOwner] = useState<UserLite | null>(null)
  const [interviewers, setInterviewers] = useState<Array<UserLite>>([])
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!open || !dirty) return
    let disposed = false
    let unregister: (() => void) | null = null
    void registerBeforeClose('当前表单有未保存的修改，确定离开吗？').then(
      (off) => {
        if (disposed) off()
        else unregister = off
      },
    )
    return () => {
      disposed = true
      unregister?.()
    }
  }, [open, dirty])

  useEffect(() => {
    if (!open) return
    setDirty(false)
    if (editingJob) {
      setTitle(editingJob.title)
      setSlug(editingJob.slug)
      const matched = departments.find(
        (d) =>
          (editingJob.departmentId && d.id === editingJob.departmentId) ||
          d.name === editingJob.departmentName,
      )
      setDepartmentValue(matched ? String(matched.id) : '')
      setCustomDept(matched ? '' : editingJob.departmentName)
      setLocation(editingJob.location)
      setSalaryRange(editingJob.salaryRange)
      setEmploymentType(editingJob.employmentType)
      setHeadcount(String(editingJob.headcount))
      setStatus(editingJob.status)
      setPublicEnabled(editingJob.publicEnabled)
      setDescriptionMd(editingJob.descriptionMd)
      setOwner({
        userid: editingJob.ownerId,
        nickname: editingJob.ownerName,
        avatar: editingJob.ownerAvatar,
      })
      setInterviewers(editingJob.interviewers ?? [])
    } else {
      setTitle('')
      setSlug('')
      setDepartmentValue(departments[0] ? String(departments[0].id) : '')
      setCustomDept('')
      setLocation('上海 / 远程')
      setSalaryRange('25K-40K')
      setEmploymentType('full_time')
      setHeadcount('1')
      setStatus('open')
      setPublicEnabled(true)
      setDescriptionMd(
        '### 岗位职责\n- \n\n### 任职要求\n- ',
      )
      setOwner(currentUser ?? null)
      setInterviewers(currentUser ? [currentUser] : [])
    }
    setPreviewMd(false)
  }, [open, editingJob, departments, currentUser])

  const renderedPreview = useMemo(
    () => renderMarkdownToSafeHtml(descriptionMd),
    [descriptionMd],
  )

  if (!rendered) return null

  const deptOptions = [
    {
      value: '',
      label:
        departments.length > 0
          ? locale === 'en'
            ? 'Custom / Unassigned'
            : '手动填写 / 不关联部门'
          : locale === 'en'
            ? 'Manual input'
            : '手动填写部门',
    },
    ...departments.map((d) => ({
      value: String(d.id),
      label: `${'　'.repeat(Math.min(3, d.level))}${d.name}`,
    })),
  ]

  const handlePickOwner = async () => {
    const picked = await pickDooTaskUsers({
      selected: owner ? [owner.userid] : [],
      max: 1,
    })
    if (picked.status === 'unsupported') {
      await showToast('info', '请在工作台内使用组织选人器')
      return
    }
    if (picked.status === 'picked' && picked.users[0]) {
      setOwner(picked.users[0])
      setDirty(true)
    }
  }

  const handlePickInterviewers = async () => {
    const picked = await pickDooTaskUsers({
      selected: interviewers.map((u) => u.userid),
      max: 12,
    })
    if (picked.status === 'unsupported') {
      await showToast('info', '请在工作台内使用组织选人器')
      return
    }
    if (picked.status === 'picked') {
      setInterviewers(picked.users)
      setDirty(true)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) {
      await showToast('warning', '请填写职位名称')
      return
    }
    const hc = Math.max(1, Number.parseInt(headcount, 10) || 1)
    const selectedDept = departments.find((d) => String(d.id) === departmentValue)
    const departmentId = selectedDept ? selectedDept.id : null
    const departmentName = selectedDept ? selectedDept.name : customDept.trim()

    setSaving(true)
    try {
      const payload = {
        title: title.trim(),
        slug: slug.trim() || undefined,
        departmentId,
        departmentName,
        location: location.trim(),
        salaryRange: salaryRange.trim(),
        employmentType,
        headcount: hc,
        descriptionMd,
        ownerId: owner?.userid,
        ownerName: owner?.nickname,
        ownerAvatar: owner?.avatar,
        interviewers,
        status,
        publicEnabled,
      }
      const res = activeJob
        ? await updateJobApi(activeJob.id, payload)
        : await createJobApi(payload)
      setDirty(false)
      await showToast('success', activeJob ? '职位已更新' : '职位发布成功')
      onSaved(res.job)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      data-state={state}
      className="rc-backdrop fixed inset-0 z-50 flex justify-end bg-[var(--mask)]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="rc-drawer-panel flex h-full w-full max-w-2xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rc-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] rc-hover-fill"
            aria-label="关闭"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
            {activeJob
              ? locale === 'en'
                ? 'Edit Job'
                : '编辑职位'
              : t('createJob')}
          </h2>
        </div>

        <form
          noValidate
          onSubmit={handleSubmit}
          onInput={() => setDirty(true)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  职位名称 *
                </label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="如：高级全栈工程师"
                  className="rc-input"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  关联部门
                </label>
                <AppSelect
                  value={departmentValue}
                  onValueChange={setDepartmentValue}
                  options={deptOptions}
                />
              </div>

              {!departmentValue && (
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    自定义部门名称
                  </label>
                  <input
                    value={customDept}
                    onChange={(e) => setCustomDept(e.target.value)}
                    placeholder="如：研发中心 / 市场增长部"
                    className="rc-input"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  工作地点
                </label>
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="如：上海 / 远程混合"
                  className="rc-input"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  薪资范围
                </label>
                <input
                  value={salaryRange}
                  onChange={(e) => setSalaryRange(e.target.value)}
                  placeholder="如：28K-45K · 15薪"
                  className="rc-input"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  雇佣类型
                </label>
                <AppSelect
                  value={employmentType}
                  onValueChange={(v) => setEmploymentType(v as EmploymentType)}
                  options={[
                    { value: 'full_time', label: t('emp_full_time') },
                    { value: 'intern', label: t('emp_intern') },
                    { value: 'part_time', label: t('emp_part_time') },
                    { value: 'contractor', label: t('emp_contractor') },
                  ]}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    招聘人数 (HC)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={headcount}
                    onChange={(e) => setHeadcount(e.target.value)}
                    className="rc-input"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    职位状态
                  </label>
                  <AppSelect
                    value={status}
                    onValueChange={(v) => setStatus(v as JobStatus)}
                    options={[
                      { value: 'open', label: t('jobStatus_open') },
                      { value: 'paused', label: t('jobStatus_paused') },
                      { value: 'closed', label: t('jobStatus_closed') },
                    ]}
                  />
                </div>
              </div>
            </div>

            {/* 招聘负责人与面试官团队 */}
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-[var(--text-2)]">
                    招聘负责人
                  </span>
                  <button
                    type="button"
                    onClick={handlePickOwner}
                    className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)] transition rc-hover-fill"
                  >
                    <Users className="h-3 w-3 shrink-0" />
                    <span>选择成员</span>
                  </button>
                </div>
                <div className="flex min-h-10 md:min-h-8 flex-wrap items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-2.5 py-1.5">
                  {owner ? (
                    <UserChip
                      userid={owner.userid}
                      name={owner.nickname}
                      avatar={owner.avatar}
                    />
                  ) : (
                    <span className="text-xs text-[var(--text-3)]">
                      默认当前创建人
                    </span>
                  )}
                </div>
              </div>

              <div className="min-w-0 space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-[var(--text-2)]">
                    面试官团队 ({interviewers.length})
                  </span>
                  <button
                    type="button"
                    onClick={handlePickInterviewers}
                    className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)] transition rc-hover-fill"
                  >
                    <Users className="h-3 w-3 shrink-0" />
                    <span>选择面试官</span>
                  </button>
                </div>
                <div className="flex min-h-10 md:min-h-8 flex-wrap items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-2.5 py-1.5">
                  {interviewers.length > 0 ? (
                    interviewers.map((u) => (
                      <UserChip
                        key={u.userid}
                        userid={u.userid}
                        name={u.nickname}
                        avatar={u.avatar}
                        size="xs"
                        onRemove={() =>
                          setInterviewers((prev) =>
                            prev.filter((item) => item.userid !== u.userid),
                          )
                        }
                      />
                    ))
                  ) : (
                    <span className="text-xs text-[var(--text-3)]">
                      未指定面试官
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* 公开投递页 Slug */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-end">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  公开页 Slug（留空自动生成）
                </label>
                <input
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="如：senior-fullstack-engineer"
                  className="rc-input font-mono md:text-xs"
                />
              </div>
              <label className="flex h-10 md:h-8 cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={publicEnabled}
                  onChange={(e) => setPublicEnabled(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-[var(--brand)]"
                />
                <span>允许在免登录公开招聘门户展示与投递</span>
              </label>
            </div>

            {/* Markdown 职位描述 */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  职位描述（支持 Markdown）
                </label>
                <button
                  type="button"
                  onClick={() => setPreviewMd((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--fill-button)] px-2 py-1 text-[11px] font-medium text-[var(--text-2)] rc-hover-fill"
                >
                  {previewMd ? (
                    <>
                      <FileText className="h-3 w-3" />
                      <span>编辑 Markdown</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3 w-3" />
                      <span>安全预览</span>
                    </>
                  )}
                </button>
              </div>
              {previewMd ? (
                <div
                  className="rc-md min-h-[150px] rounded-xl bg-[var(--block-2)] p-3.5"
                  dangerouslySetInnerHTML={{ __html: renderedPreview }}
                />
              ) : (
                <textarea
                  rows={7}
                  value={descriptionMd}
                  onChange={(e) => setDescriptionMd(e.target.value)}
                  placeholder="支持 ### 标题、- 列表、**加粗** 等 Markdown 语法"
                  className="rc-textarea font-mono md:text-xs leading-relaxed"
                />
              )}
            </div>
          </div>

          <div
            className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 md:px-5"
            style={{
              paddingBottom: 'calc(20px + var(--safe-area-bottom, 0px))',
            }}
          >
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] transition rc-hover-fill"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white transition rc-hover-primary disabled:opacity-60"
            >
              {saving ? t('saving') : t('save')}
            </button>
          </div>
        </form>
      </aside>
    </div>,
    document.body,
  )
}
