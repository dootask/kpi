import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, MessageSquare, UserPlus, Users, X } from 'lucide-react'
import { UserChip } from '@/components/OnboardingBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import { createProcessApi, fetchUserPendingTasks } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  pickDooTaskGroup,
  pickDooTaskUsers,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  type AuthUser,
  type DepartmentLite,
  type DooTaskProjectLite,
  type GroupLite,
  type ProcessDetail,
  type ProcessTemplate,
  type ProcessType,
  type UserLite,
  addDaysLocal,
  todayLocalDate,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface NewProcessModalProps {
  open: boolean
  initialTemplate: ProcessTemplate | null
  templates: Array<ProcessTemplate>
  departments: Array<DepartmentLite>
  projects: Array<DooTaskProjectLite>
  currentUser: AuthUser | null
  defaultItUsers: Array<UserLite>
  onClose: () => void
  onCreated: (detail: ProcessDetail) => void
}

export function NewProcessModal({
  open,
  initialTemplate,
  templates,
  departments,
  projects,
  currentUser,
  defaultItUsers,
  onClose,
  onCreated,
}: NewProcessModalProps) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [processType, setProcessType] = useState<ProcessType>('onboarding')
  const [templateId, setTemplateId] = useState('')
  const [employeeUser, setEmployeeUser] = useState<UserLite | null>(null)
  const [employeeName, setEmployeeName] = useState('')
  const [jobTitle, setJobTitle] = useState('')
  const [departmentName, setDepartmentName] = useState('')
  const [startDate, setStartDate] = useState(todayLocalDate)
  const [probationEndDate, setProbationEndDate] = useState(() =>
    addDaysLocal(todayLocalDate(), 90),
  )
  const [manager, setManager] = useState<UserLite | null>(null)
  const [mentor, setMentor] = useState<UserLite | null>(null)
  const [hr, setHr] = useState<UserLite | null>(null)
  const [itOwner, setItOwner] = useState<UserLite | null>(null)
  const [notifyGroup, setNotifyGroup] = useState<GroupLite | null>(null)
  const [projectId, setProjectId] = useState('')
  const [leaveReason, setLeaveReason] = useState('')
  const [notes, setNotes] = useState('')

  const [checkingTasks, setCheckingTasks] = useState(false)
  const [pendingTasksCount, setPendingTasksCount] = useState<number | null>(
    null,
  )
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    const nextType: ProcessType = initialTemplate?.processType ?? 'onboarding'
    setProcessType(nextType)
    const matching = templates.filter((tpl) => tpl.processType === nextType)
    setTemplateId(initialTemplate?.id ?? matching[0]?.id ?? '')
    setEmployeeUser(null)
    setEmployeeName('')
    setJobTitle('')
    setDepartmentName(initialTemplate?.departmentName ?? '')
    const today = todayLocalDate()
    setStartDate(today)
    setProbationEndDate(addDaysLocal(today, 90))
    setManager(null)
    setMentor(null)
    setHr(
      currentUser
        ? {
            userid: currentUser.userid,
            nickname: currentUser.nickname,
            avatar: currentUser.avatar,
          }
        : null,
    )
    setItOwner(defaultItUsers[0] ?? null)
    setNotifyGroup(null)
    setProjectId('')
    setLeaveReason('')
    setNotes('')
    setPendingTasksCount(null)
  }, [open, initialTemplate, templates, currentUser, defaultItUsers])

  // 切换入职 / 离职类型时自动匹配对应模板
  const filteredTemplates = templates.filter(
    (tpl) => tpl.processType === processType,
  )

  useEffect(() => {
    if (!open) return
    if (
      filteredTemplates.length > 0 &&
      !filteredTemplates.some((tpl) => tpl.id === templateId)
    ) {
      setTemplateId(filteredTemplates[0].id)
    }
  }, [open, processType, filteredTemplates, templateId])

  // 离职模式下选择 DooTask 员工后，自动查询其未完结 DooTask 任务数
  useEffect(() => {
    if (!open || processType !== 'offboarding' || !employeeUser?.userid) {
      setPendingTasksCount(null)
      return
    }
    let cancelled = false
    setCheckingTasks(true)
    void fetchUserPendingTasks(employeeUser.userid)
      .then((res) => {
        if (!cancelled) setPendingTasksCount(res.pendingTasks)
      })
      .catch(() => {
        if (!cancelled) setPendingTasksCount(null)
      })
      .finally(() => {
        if (!cancelled) setCheckingTasks(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, processType, employeeUser])

  if (!rendered) return null

  async function pickSingleUser(
    setter: (u: UserLite | null) => void,
    current: UserLite | null,
    alsoFillName = false,
  ) {
    const picked = await pickDooTaskUsers({
      selected: current ? [current.userid] : undefined,
      max: 1,
    })
    if (picked === null) {
      void showToast('info', '请在工作台应用内使用原生选人组件')
      return
    }
    const u = picked[0] ?? null
    setter(u)
    if (alsoFillName && u) {
      setEmployeeName(u.nickname)
    }
  }

  async function pickGroup() {
    const g = await pickDooTaskGroup(notifyGroup?.dialogId)
    if (!g) {
      void showToast('info', '未选择通知群或当前不在工作台宿主内')
      return
    }
    setNotifyGroup(g)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!employeeName.trim()) {
      void showToast('warning', t('employeeNamePlaceholder'))
      return
    }
    setSubmitting(true)
    try {
      const detail = await createProcessApi({
        processType,
        employeeUserId: employeeUser?.userid ?? 0,
        employeeName: employeeName.trim(),
        employeeAvatar: employeeUser?.avatar ?? '',
        jobTitle: jobTitle.trim(),
        departmentName: departmentName.trim(),
        templateId,
        startDate,
        probationEndDate:
          processType === 'onboarding' ? probationEndDate : undefined,
        managerId: manager?.userid ?? 0,
        managerName: manager?.nickname ?? '',
        managerAvatar: manager?.avatar ?? '',
        mentorId: mentor?.userid ?? 0,
        mentorName: mentor?.nickname ?? '',
        mentorAvatar: mentor?.avatar ?? '',
        hrId: hr?.userid ?? 0,
        hrName: hr?.nickname ?? '',
        hrAvatar: hr?.avatar ?? '',
        itId: itOwner?.userid ?? 0,
        itName: itOwner?.nickname ?? '',
        itAvatar: itOwner?.avatar ?? '',
        notifyGroupId: notifyGroup?.dialogId ?? 0,
        notifyGroupName: notifyGroup?.name ?? '',
        leaveReason: processType === 'offboarding' ? leaveReason.trim() : '',
        dootaskPendingTasks:
          processType === 'offboarding' && pendingTasksCount !== null
            ? pendingTasksCount
            : undefined,
        dootaskProjectId: projectId ? Number(projectId) : 0,
        notes: notes.trim(),
      })
      void showToast('success', t('toastCreated'))
      onCreated(detail)
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="ob-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="ob-drawer-panel relative z-10 flex h-full w-full max-w-xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="ob-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] ob-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {t('modalNewTitle')}
          </h2>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-4 md:px-5">
          {/* 类型切换：入职 vs 离职 */}
          <div className="flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(['onboarding', 'offboarding'] as const).map((pt) => (
              <button
                key={pt}
                type="button"
                onClick={() => setProcessType(pt)}
                className={`h-8 flex-1 rounded-[10px] text-xs font-semibold transition md:h-[28px] ${
                  processType === pt
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                {t(pt === 'onboarding' ? 'type_onboarding' : 'type_offboarding')}
              </button>
            ))}
          </div>

          {/* 模板选择 */}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('templateLabel')}
            </label>
            <AppSelect
              value={templateId}
              onValueChange={setTemplateId}
              options={filteredTemplates.map((tpl) => ({
                value: tpl.id,
                label: `${tpl.name} (${tpl.items.length} ${t('itemsUnit')})`,
              }))}
            />
          </div>

          {/* 员工选人或手填 */}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('employeeLabel')}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                required
                value={employeeName}
                onChange={(e) => setEmployeeName(e.target.value)}
                placeholder={t('employeeNamePlaceholder')}
                className="ob-input flex-1"
              />
              <button
                type="button"
                onClick={() =>
                  void pickSingleUser(setEmployeeUser, employeeUser, true)
                }
                className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text)] transition ob-hover-fill md:h-8"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{t('pickFromDooTask')}</span>
              </button>
            </div>
            {employeeUser && (
              <div className="mt-1.5">
                <UserChip
                  userid={employeeUser.userid}
                  name={employeeUser.nickname}
                  avatar={employeeUser.avatar}
                  size="xs"
                  onRemove={() => setEmployeeUser(null)}
                />
              </div>
            )}

            {/* 离职自动检测 DooTask 未完结任务提示 */}
            {processType === 'offboarding' && checkingTasks && (
              <p className="mt-1.5 text-xs text-[var(--text-3)]">
                {t('checkingPendingTasks')}
              </p>
            )}
            {processType === 'offboarding' &&
              pendingTasksCount !== null &&
              pendingTasksCount > 0 && (
                <div className="mt-2 flex items-center gap-2 rounded-lg bg-[var(--warning-soft)] px-3 py-2 text-xs font-medium text-[var(--warning-text)]">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {t('detectedPendingTasksPrefix')} {pendingTasksCount}{' '}
                    {t('detectedPendingTasksSuffix')}
                  </span>
                </div>
              )}
          </div>

          {/* 岗位 + 部门 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('jobTitleLabel')}
              </label>
              <input
                type="text"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder={t('jobTitlePlaceholder')}
                className="ob-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('departmentLabel')}
              </label>
              {departments.length > 0 ? (
                <AppSelect
                  value={departmentName}
                  onValueChange={setDepartmentName}
                  placeholder={t('departmentPlaceholder')}
                  options={departments.map((d) => ({
                    value: d.name,
                    label: d.name,
                  }))}
                />
              ) : (
                <input
                  type="text"
                  value={departmentName}
                  onChange={(e) => setDepartmentName(e.target.value)}
                  placeholder={t('departmentPlaceholder')}
                  className="ob-input"
                />
              )}
            </div>
          </div>

          {/* 入职/离职日期 + 试用期截止日 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {processType === 'offboarding'
                  ? t('leaveDateLabel')
                  : t('startDateLabel')}
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  const v = e.target.value
                  setStartDate(v)
                  if (processType === 'onboarding' && v) {
                    setProbationEndDate(addDaysLocal(v, 90))
                  }
                }}
                className="ob-input"
              />
            </div>

            {processType === 'onboarding' ? (
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('probationEndLabel')}
                </label>
                <input
                  type="date"
                  value={probationEndDate}
                  onChange={(e) => setProbationEndDate(e.target.value)}
                  className="ob-input"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('leaveReasonLabel')}
                </label>
                <input
                  type="text"
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder={t('leaveReasonPlaceholder')}
                  className="ob-input"
                />
              </div>
            )}
          </div>

          {/* 协作角色选人：直属主管 / 导师 / HR / IT */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(
              [
                ['role_manager', manager, setManager],
                ['role_mentor', mentor, setMentor],
                ['role_hr', hr, setHr],
                ['role_it', itOwner, setItOwner],
              ] as const
            ).map(([labelKey, val, setter]) => (
              <div
                key={labelKey}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-3)]">
                    {t(labelKey)}
                  </div>
                  <div className="mt-1">
                    {val ? (
                      <UserChip
                        userid={val.userid}
                        name={val.nickname}
                        avatar={val.avatar}
                        size="xs"
                        onRemove={() => setter(null)}
                      />
                    ) : (
                      <span className="text-xs text-[var(--text-4)]">-</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void pickSingleUser(setter, val)}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium whitespace-nowrap text-[var(--text-2)] ob-hover-fill hover:text-[var(--text)]"
                >
                  <Users className="h-3 w-3" />
                  <span>{t('pickFromDooTask')}</span>
                </button>
              </div>
            ))}
          </div>

          {/* 关联通知群（原生选群 includeGroups: true, onlyGroups: true）+ 目标派单项目 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[var(--text-3)]">
                  {t('notifyGroupLabel')}
                </div>
                <div className="mt-0.5 truncate text-xs text-[var(--text)]">
                  {notifyGroup ? notifyGroup.name : '-'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void pickGroup()}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium whitespace-nowrap text-[var(--text-2)] ob-hover-fill hover:text-[var(--text)]"
              >
                <MessageSquare className="h-3 w-3" />
                <span>{t('pickGroupFromDooTask')}</span>
              </button>
            </div>

            {projects.length > 0 && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('targetProjectLabel')}
                </label>
                <AppSelect
                  value={projectId}
                  onValueChange={setProjectId}
                  placeholder="-"
                  options={[
                    { value: '', label: '-' },
                    ...projects.map((p) => ({
                      value: String(p.id),
                      label: p.name,
                    })),
                  ]}
                />
              </div>
            )}
          </div>

          {/* 备注 */}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('notesLabel')}
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="ob-textarea"
            />
          </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-4 text-xs font-medium text-[var(--text-2)] ob-hover-fill md:h-8"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 items-center whitespace-nowrap rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground transition ob-hover-primary disabled:opacity-50 md:h-8"
            >
              {submitting ? t('saving') : t('createProcessBtn')}
            </button>
          </div>
        </form>
      </aside>
    </div>
  )
}
