import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Bell,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  History,
  Paperclip,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  DecisionBadge,
  ProcessStatusBadge,
  ProcessTypeBadge,
  RoleBadge,
  StageBadge,
  StarRating,
  UserAvatar,
  UserChip,
} from '@/components/OnboardingBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import {
  ApiError,
  addProcessItemApi,
  completeProcessApi,
  deleteAttachmentApi,
  deleteProcessApi,
  deleteProcessItemApi,
  dispatchItemTaskApi,
  fetchProcessDetail,
  remindProcessApi,
  saveProbationReviewApi,
  signAttachmentApi,
  updateProcessItemApi,
  uploadAttachmentApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  downloadDooTaskFile,
  openDooTaskAddTask,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { type MessageKey, useLocale } from '@/lib/i18n'
import {
  type AuthUser,
  type DooTaskProjectLite,
  OFFBOARDING_STAGES,
  ONBOARDING_STAGES,
  OWNER_ROLES,
  type OwnerRole,
  type ProbationDecision,
  type ProcessDetail,
  type ProcessItem,
  type ProcessStage,
  formatFileSize,
  todayLocalDate,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export type DrawerSubTab = 'checklist' | 'probation' | 'attachments' | 'timeline'

interface ProcessDetailDrawerProps {
  processId: string | null
  initialTab?: DrawerSubTab
  currentUser: AuthUser | null
  projects: Array<DooTaskProjectLite>
  onClose: () => void
  onChanged: () => void
}

export function ProcessDetailDrawer({
  processId,
  initialTab = 'checklist',
  currentUser,
  projects,
  onClose,
  onChanged,
}: ProcessDetailDrawerProps) {
  const { t } = useLocale()
  const open = Boolean(processId)
  const { rendered, state } = useAnimatedPresence(open, 220)

  const [detail, setDetail] = useState<ProcessDetail | null>(null)
  const frozenDetailRef = useRef<ProcessDetail | null>(null)
  const [subTab, setSubTab] = useState<DrawerSubTab>(initialTab)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  // 办结门禁拦截提示（HTTP 409 MANDATORY_ITEMS_PENDING）
  const [blockedMandatory, setBlockedMandatory] = useState<Array<ProcessItem>>(
    [],
  )

  // 正在填写签收备注的项
  const [signoffItemId, setSignoffItemId] = useState<string | null>(null)
  const [signoffNote, setSignoffNote] = useState('')

  // 追加临时清单项
  const [showAddItem, setShowAddItem] = useState(false)
  const [newItemTitle, setNewItemTitle] = useState('')
  const [newItemStage, setNewItemStage] = useState<ProcessStage>('week_1')
  const [newItemRole, setNewItemRole] = useState<OwnerRole>('hr')
  const [newItemDueDate, setNewItemDueDate] = useState(todayLocalDate)
  const [newItemMandatory, setNewItemMandatory] = useState(false)

  // 转正评估表单状态
  const [selfSummary, setSelfSummary] = useState('')
  const [selfAchievements, setSelfAchievements] = useState('')
  const [mentorComment, setMentorComment] = useState('')
  const [scorePerf, setScorePerf] = useState(4)
  const [scoreCollab, setScoreCollab] = useState(4)
  const [scoreCulture, setScoreCulture] = useState(4)
  const [managerComment, setManagerComment] = useState('')
  const [decision, setDecision] = useState<ProbationDecision>('regular')
  const [extendedToDate, setExtendedToDate] = useState('')

  // 安全预览浮层（60s 短链）
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewMime, setPreviewMime] = useState('')
  const [previewTitle, setPreviewTitle] = useState('')

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useBackLayer(open && Boolean(previewUrl), () => setPreviewUrl(null))
  useBackLayer(open && !previewUrl, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const syncProbationDrafts = useCallback((d: ProcessDetail) => {
    const p = d.probation
    setSelfSummary(p?.selfSummary ?? '')
    setSelfAchievements(p?.selfAchievements ?? '')
    setMentorComment(p?.mentorComment ?? '')
    setScorePerf(p?.managerScorePerformance || 4)
    setScoreCollab(p?.managerScoreCollaboration || 4)
    setScoreCulture(p?.managerScoreCulture || 4)
    setManagerComment(p?.managerComment ?? '')
    setDecision(p?.decision && p.decision !== 'pending' ? p.decision : 'regular')
    setExtendedToDate(p?.extendedToDate ?? '')
  }, [])

  const loadDetail = useCallback(
    async (id: string, silent = false) => {
      if (!silent) setLoading(true)
      try {
        const d = await fetchProcessDetail(id)
        setDetail(d)
        frozenDetailRef.current = d
        syncProbationDrafts(d)
        setNewItemStage(
          d.process.processType === 'offboarding' ? 'work_handover' : 'week_1',
        )
        setNewItemDueDate(d.process.startDate || todayLocalDate())
      } catch (err) {
        void showToast('error', (err as Error).message)
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [syncProbationDrafts],
  )

  useEffect(() => {
    if (!processId) return
    setSubTab(initialTab)
    setBlockedMandatory([])
    setSignoffItemId(null)
    setShowAddItem(false)
    void loadDetail(processId, false)
  }, [processId, initialTab, loadDetail])

  if (!rendered) return null

  // 退场动画冻结：关闭时继续展示最后一份有效快照，彻底消除内容闪空抖动
  const activeDetail = detail ?? frozenDetailRef.current
  const proc = activeDetail?.process ?? null

  const isAdmin = Boolean(currentUser?.isAdmin)
  const uid = currentUser?.userid ?? 0
  const canManage =
    isAdmin ||
    (proc !== null &&
      uid > 0 &&
      (proc.hrId === uid || proc.managerId === uid || proc.createdBy === uid))

  async function handleToggleItem(item: ProcessItem, note?: string) {
    if (!proc) return
    setBusy(true)
    try {
      const nextStatus = item.status === 'completed' ? 'pending' : 'completed'
      await updateProcessItemApi(item.id, {
        status: nextStatus,
        ...(note !== undefined ? { signoffNote: note } : {}),
      })
      setSignoffItemId(null)
      setSignoffNote('')
      setBlockedMandatory((prev) => prev.filter((x) => x.id !== item.id))
      await loadDetail(proc.id, true)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDispatchTask(item: ProcessItem) {
    if (!proc) return
    const typeLabel =
      proc.processType === 'offboarding'
        ? t('type_offboarding')
        : t('type_onboarding')
    const taskName = `【${typeLabel}·${proc.employeeName}】${item.title}`
    const taskBody = [
      `员工：${proc.employeeName}（${proc.departmentName} · ${proc.jobTitle}）`,
      `阶段：${t(`stage_${item.stage}` as MessageKey)} | 负责角色：${t(`role_${item.ownerRole}` as MessageKey)}`,
      `截止日期：${item.dueDate}`,
      item.mandatory ? '签收要求：强制签收项（办结前必须完成）' : '',
      item.description ? `事项说明：${item.description}` : '',
      item.resourceUrl ? `关联资料：${item.resourceLabel || item.resourceUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    const projectId = proc.dootaskProjectId || projects[0]?.id || 0
    if (projectId > 0) {
      setBusy(true)
      try {
        await dispatchItemTaskApi(item.id, projectId)
        void showToast('success', t('toastDispatched'))
        await loadDetail(proc.id, true)
        onChanged()
        return
      } catch {
        // Fallback to DooTask native addTask modal
      } finally {
        setBusy(false)
      }
    }

    const res = await openDooTaskAddTask({
      name: taskName,
      content: taskBody,
      owner: item.assigneeId > 0 ? [item.assigneeId] : undefined,
    })
    if (res === 'opened') {
      void showToast('success', t('toastDispatched'))
    } else {
      void showToast(
        'info',
        '请在工作台宿主环境或先绑定目标项目后一键派发任务',
      )
    }
  }

  async function handleRemind(itemId?: string) {
    if (!proc) return
    setBusy(true)
    try {
      const res = await remindProcessApi(proc.id, itemId ? { itemId } : {})
      void showToast(
        'success',
        `${t('toastReminded')} (${res.pendingItems})`,
      )
      await loadDetail(proc.id, true)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCompleteProcess() {
    if (!proc) return
    const ok = await confirmAction({
      title: t('confirmCompleteTitle'),
      content: t('confirmCompleteBody'),
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    setBlockedMandatory([])
    try {
      await completeProcessApi(proc.id)
      void showToast('success', t('toastCompleted'))
      await loadDetail(proc.id, true)
      onChanged()
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.code === 'MANDATORY_ITEMS_PENDING'
      ) {
        const list =
          (err.data.pendingMandatoryItems as Array<ProcessItem> | undefined) ??
          []
        setBlockedMandatory(list)
        setSubTab('checklist')
        void showToast('error', err.message)
      } else {
        void showToast('error', (err as Error).message)
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteProcess() {
    if (!proc) return
    const ok = await confirmAction({
      title: t('confirmDeleteProcessTitle'),
      content: t('confirmDeleteProcessBody'),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await deleteProcessApi(proc.id)
      void showToast('success', t('toastDeleted'))
      onChanged()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleAddItem() {
    if (!proc || !newItemTitle.trim()) return
    setBusy(true)
    try {
      await addProcessItemApi(proc.id, {
        stage: newItemStage,
        title: newItemTitle.trim(),
        ownerRole: newItemRole,
        dueDate: newItemDueDate,
        mandatory: newItemMandatory,
      })
      setNewItemTitle('')
      setShowAddItem(false)
      void showToast('success', t('toastSaved'))
      await loadDetail(proc.id, true)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteItem(itemId: string) {
    if (!proc) return
    setBusy(true)
    try {
      await deleteProcessItemApi(itemId)
      await loadDetail(proc.id, true)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveProbationSection(
    section: 'self' | 'mentor' | 'manager',
  ) {
    if (!proc) return
    setBusy(true)
    try {
      const payload =
        section === 'self'
          ? { selfSummary, selfAchievements }
          : section === 'mentor'
            ? { mentorComment }
            : {
                managerScorePerformance: scorePerf,
                managerScoreCollaboration: scoreCollab,
                managerScoreCulture: scoreCulture,
                managerComment,
                decision,
                ...(decision === 'extended' ? { extendedToDate } : {}),
              }
      const updated = await saveProbationReviewApi(proc.id, payload)
      setDetail(updated)
      frozenDetailRef.current = updated
      syncProbationDrafts(updated)
      void showToast('success', t('toastSaved'))
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleUploadFile(file: File) {
    if (!proc) return
    setBusy(true)
    try {
      await uploadAttachmentApi(proc.id, file)
      void showToast('success', t('toastUploaded'))
      await loadDetail(proc.id, true)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function handleAttachmentAction(
    attId: string,
    inline: boolean,
  ) {
    try {
      const signed = await signAttachmentApi(attId, inline)
      if (inline) {
        setPreviewUrl(signed.url)
        setPreviewMime(signed.mime)
        setPreviewTitle(signed.filename)
      } else {
        await downloadDooTaskFile(signed.url, signed.filename)
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const stageOrder: Array<ProcessStage> =
    proc?.processType === 'offboarding' ? OFFBOARDING_STAGES : ONBOARDING_STAGES

  const groupedItems = stageOrder
    .map((stage) => ({
      stage,
      items: (activeDetail?.items ?? []).filter((i) => i.stage === stage),
    }))
    .filter((g) => g.items.length > 0)

  const drawerTabs: Array<{ id: DrawerSubTab; label: string }> = [
    { id: 'checklist', label: t('drawerChecklist') },
    ...(proc?.processType === 'onboarding'
      ? [{ id: 'probation' as const, label: t('drawerProbation') }]
      : []),
    { id: 'attachments', label: t('drawerAttachments') },
    { id: 'timeline', label: t('drawerTimeline') },
  ]

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* 遮罩 */}
      <div
        data-state={state}
        onClick={onClose}
        className="ob-backdrop fixed inset-0 bg-[var(--mask)]"
      />

      {/* 抽屉本体 */}
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="ob-drawer-panel relative z-10 flex h-full w-full max-w-2xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* 顶栏（避让宿主胶囊） */}
        <div className="ob-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition ob-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>

          {proc ? (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <UserAvatar
                userid={proc.employeeUserId}
                name={proc.employeeName}
                avatar={proc.employeeAvatar}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h2 className="truncate text-sm font-bold text-[var(--text)]">
                    {proc.employeeName}
                  </h2>
                  <ProcessTypeBadge type={proc.processType} />
                  <ProcessStatusBadge status={proc.status} />
                </div>
                <p className="truncate text-xs text-[var(--text-2)]">
                  {[proc.departmentName, proc.jobTitle, proc.templateName]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>
          ) : (
            <div className="h-5 w-40 animate-pulse rounded bg-[var(--fill)]" />
          )}
        </div>

        {/* 操作条 + 子页签 */}
        {proc && (
          <div className="shrink-0 space-y-2.5 border-b border-[var(--separator)] px-4 py-2.5 md:px-5">
            {/* 进度与操作按钮 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {proc.managerName && (
                  <UserChip
                    userid={proc.managerId}
                    name={proc.managerName}
                    avatar={proc.managerAvatar}
                    prefix={t('role_manager')}
                    size="xs"
                  />
                )}
                {proc.mentorName && (
                  <UserChip
                    userid={proc.mentorId}
                    name={proc.mentorName}
                    avatar={proc.mentorAvatar}
                    prefix={t('role_mentor')}
                    size="xs"
                  />
                )}
                {proc.hrName && (
                  <UserChip
                    userid={proc.hrId}
                    name={proc.hrName}
                    avatar={proc.hrAvatar}
                    prefix="HR"
                    size="xs"
                  />
                )}
                {proc.itName && (
                  <UserChip
                    userid={proc.itId}
                    name={proc.itName}
                    avatar={proc.itAvatar}
                    prefix="IT"
                    size="xs"
                  />
                )}
              </div>

              {canManage && proc.status !== 'completed' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRemind()}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text)] transition ob-hover-fill disabled:opacity-50"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    <span>{t('remindPending')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCompleteProcess()}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-primary px-3 text-xs font-medium whitespace-nowrap text-primary-foreground transition ob-hover-primary disabled:opacity-50"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    <span>
                      {proc.processType === 'offboarding'
                        ? t('completeOffboarding')
                        : t('completeProcess')}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* 子 Tab 切换 */}
            <div className="flex items-center gap-1 overflow-x-auto ob-no-scrollbar">
              {drawerTabs.map((dt) => (
                <button
                  key={dt.id}
                  type="button"
                  onClick={() => setSubTab(dt.id)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition ${
                    subTab === dt.id
                      ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                      : 'text-[var(--text-2)] ob-hover-fill hover:text-[var(--text)]'
                  }`}
                >
                  {dt.id === 'checklist' && (
                    <ClipboardCheck className="h-3.5 w-3.5" />
                  )}
                  {dt.id === 'probation' && <Award className="h-3.5 w-3.5" />}
                  {dt.id === 'attachments' && (
                    <Paperclip className="h-3.5 w-3.5" />
                  )}
                  {dt.id === 'timeline' && <History className="h-3.5 w-3.5" />}
                  <span>{dt.label}</span>
                </button>
              ))}

              {isAdmin && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDeleteProcess()}
                  className="ml-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs text-[var(--danger-text)] transition hover:bg-[var(--danger-soft)]"
                  title={t('deleteProcess')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* 主体滚动区 */}
        <div className="ob-safe-bottom flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-5">
          {loading && !activeDetail ? (
            <div className="space-y-3">
              <div className="h-24 animate-pulse rounded-2xl bg-[var(--block-2)]" />
              <div className="h-40 animate-pulse rounded-2xl bg-[var(--block-2)]" />
            </div>
          ) : !proc || !activeDetail ? null : (
            <>
              {/* 子页签 1：清单与签收 */}
              {subTab === 'checklist' && (
                <div className="space-y-4">
                  {/* 离职 DooTask 未完结任务交接警示 */}
                  {proc.processType === 'offboarding' &&
                    proc.dootaskPendingTasks > 0 && (
                      <div className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <p className="font-semibold">
                            {t('detectedPendingTasksPrefix')}{' '}
                            {proc.dootaskPendingTasks}{' '}
                            {t('detectedPendingTasksSuffix')}
                          </p>
                          {proc.leaveReason && (
                            <p className="mt-0.5 opacity-90">
                              {t('leaveReasonLabel')}: {proc.leaveReason}
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                  {/* HTTP 409 离职/办结安全门禁拦截横幅 */}
                  {blockedMandatory.length > 0 && (
                    <div className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
                      <div className="flex items-center gap-1.5 font-bold">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>{t('mandatoryGateTitle')}</span>
                      </div>
                      <p className="mt-1">{t('mandatoryGateDesc')}</p>
                      <ul className="mt-2 list-disc space-y-0.5 pl-4 font-medium">
                        {blockedMandatory.map((b) => (
                          <li key={b.id}>
                            [{t(`stage_${b.stage}` as MessageKey)}] {b.title} (
                            {t(`role_${b.ownerRole}` as MessageKey)})
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 进度汇总 */}
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--text-2)]">
                        {t('progressLabel')}: {proc.metrics.completedItems}/
                        {proc.metrics.totalItems} · {t('mandatoryProgress')}:{' '}
                        {proc.metrics.mandatoryCompleted}/
                        {proc.metrics.mandatoryTotal}
                      </span>
                      <span className="font-bold tabular-nums text-[var(--primary-text)]">
                        {proc.metrics.progressPct}%
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
                        style={{ width: `${proc.metrics.progressPct}%` }}
                      />
                    </div>
                  </div>

                  {/* 按阶段分组清单 */}
                  {groupedItems.map((group) => {
                    const doneCount = group.items.filter(
                      (i) => i.status === 'completed',
                    ).length
                    return (
                      <div
                        key={group.stage}
                        className="space-y-2 border-t border-[var(--separator)] pt-3.5 first:border-t-0 first:pt-0"
                      >
                        <div className="flex items-center justify-between gap-2 pb-1">
                          <StageBadge stage={group.stage} />
                          <span className="text-xs tabular-nums text-[var(--text-3)]">
                            {doneCount}/{group.items.length}
                          </span>
                        </div>

                        <div className="space-y-2">
                          {group.items.map((item) => {
                            const done = item.status === 'completed'
                            const highlighted = blockedMandatory.some(
                              (b) => b.id === item.id,
                            )
                            return (
                              <div
                                key={item.id}
                                className={`rounded-xl p-3 transition ${
                                  highlighted
                                    ? 'bg-[var(--danger-soft)] ring-1 ring-[var(--danger)]'
                                    : done
                                      ? 'bg-[var(--fill-subtle)]'
                                      : 'bg-[var(--block-2)]'
                                }`}
                              >
                                <div className="flex items-start gap-2.5">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      if (done) {
                                        void handleToggleItem(item)
                                      } else if (item.mandatory) {
                                        setSignoffItemId(item.id)
                                        setSignoffNote(item.signoffNote || '')
                                      } else {
                                        void handleToggleItem(item)
                                      }
                                    }}
                                    className="mt-0.5 shrink-0 transition"
                                  >
                                    {done ? (
                                      <CheckCircle2 className="h-4.5 w-4.5 text-[var(--primary-text)]" />
                                    ) : (
                                      <Circle className="h-4.5 w-4.5 text-[var(--text-3)] hover:text-[var(--primary-text)]" />
                                    )}
                                  </button>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`text-xs font-semibold ${
                                          done
                                            ? 'text-[var(--text-3)] line-through'
                                            : 'text-[var(--text)]'
                                        }`}
                                      >
                                        {item.title}
                                      </span>
                                      <RoleBadge role={item.ownerRole} />
                                      {item.mandatory && (
                                        <span className="rounded bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                                          {t('mandatoryTag')}
                                        </span>
                                      )}
                                      {item.isOverdue && !done && (
                                        <span className="rounded bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--danger-text)]">
                                          {t('overdueTag')}
                                        </span>
                                      )}
                                      {item.dootaskTaskId > 0 && (
                                        <span className="rounded bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                                          {t('dispatchedTask')} #
                                          {item.dootaskTaskId}
                                        </span>
                                      )}
                                    </div>

                                    {item.description && (
                                      <p className="mt-1 text-xs text-[var(--text-2)]">
                                        {item.description}
                                      </p>
                                    )}

                                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                        <Clock className="h-3 w-3" />
                                        {item.dueDate}
                                      </span>
                                      {item.assigneeName && (
                                        <UserChip
                                          userid={item.assigneeId}
                                          name={item.assigneeName}
                                          avatar={item.assigneeAvatar}
                                          size="xs"
                                        />
                                      )}
                                      {item.resourceUrl && (
                                        <a
                                          href={item.resourceUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 font-medium text-[var(--link)] hover:underline"
                                        >
                                          <ExternalLink className="h-3 w-3" />
                                          <span>
                                            {item.resourceLabel ||
                                              t('myOpenResource')}
                                          </span>
                                        </a>
                                      )}
                                    </div>

                                    {done &&
                                      (item.completedByName ||
                                        item.signoffNote) && (
                                        <p className="mt-1.5 text-[11px] text-[var(--primary-text)]">
                                          ✓ {item.completedByName}
                                          {item.signoffNote
                                            ? ` · ${item.signoffNote}`
                                            : ''}
                                        </p>
                                      )}

                                    {/* 强制签收备注框 */}
                                    {signoffItemId === item.id && !done && (
                                      <div className="mt-2.5 flex flex-col gap-2 rounded-lg bg-[var(--block)] p-2.5 sm:flex-row sm:items-center">
                                        <input
                                          type="text"
                                          value={signoffNote}
                                          onChange={(e) =>
                                            setSignoffNote(e.target.value)
                                          }
                                          placeholder={t(
                                            'signoffNotePlaceholder',
                                          )}
                                          className="ob-input flex-1"
                                        />
                                        <div className="flex shrink-0 items-center gap-1.5">
                                          <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() =>
                                              void handleToggleItem(
                                                item,
                                                signoffNote,
                                              )
                                            }
                                            className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground"
                                          >
                                            {t('confirmSignoff')}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setSignoffItemId(null)
                                            }
                                            className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)]"
                                          >
                                            {t('cancel')}
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>

                                  {/* 单项快捷操作：派发任务 / 催办 / 删除 */}
                                  {!done && (
                                    <div className="flex shrink-0 items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          void handleDispatchTask(item)
                                        }
                                        title={t('dispatchTask')}
                                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium whitespace-nowrap text-[var(--text-2)] transition ob-hover-fill hover:text-[var(--text)]"
                                      >
                                        <Send className="h-3 w-3" />
                                        <span className="hidden sm:inline">
                                          {t('dispatchTask')}
                                        </span>
                                      </button>
                                      {canManage && (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            void handleDeleteItem(item.id)
                                          }
                                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}

                  {/* 追加临时清单项 */}
                  {canManage && proc.status !== 'completed' && (
                    <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                      {!showAddItem ? (
                        <button
                          type="button"
                          onClick={() => setShowAddItem(true)}
                          className="inline-flex h-8 items-center gap-1.5 text-xs font-medium text-[var(--primary-text)] hover:underline"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{t('addAdhocItem')}</span>
                        </button>
                      ) : (
                        <div className="space-y-2.5">
                          <input
                            type="text"
                            value={newItemTitle}
                            onChange={(e) => setNewItemTitle(e.target.value)}
                            placeholder={t('itemTitlePlaceholder')}
                            className="ob-input"
                          />
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <AppSelect
                              value={newItemStage}
                              onValueChange={(v) =>
                                setNewItemStage(v as ProcessStage)
                              }
                              options={stageOrder.map((st) => ({
                                value: st,
                                label: t(`stage_${st}` as MessageKey),
                              }))}
                            />
                            <AppSelect
                              value={newItemRole}
                              onValueChange={(v) =>
                                setNewItemRole(v as OwnerRole)
                              }
                              options={OWNER_ROLES.map((r) => ({
                                value: r,
                                label: t(`role_${r}` as MessageKey),
                              }))}
                            />
                            <div className="min-w-0">
                              <input
                                type="date"
                                value={newItemDueDate}
                                onChange={(e) =>
                                  setNewItemDueDate(e.target.value)
                                }
                                className="ob-input"
                              />
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)]">
                              <input
                                type="checkbox"
                                checked={newItemMandatory}
                                onChange={(e) =>
                                  setNewItemMandatory(e.target.checked)
                                }
                                className="h-4 w-4 rounded accent-[var(--brand)]"
                              />
                              <span>{t('mandatoryTag')}</span>
                            </label>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setShowAddItem(false)}
                                className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text-2)]"
                              >
                                {t('cancel')}
                              </button>
                              <button
                                type="button"
                                disabled={busy || !newItemTitle.trim()}
                                onClick={() => void handleAddItem()}
                                className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50"
                              >
                                {t('saveItem')}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 子页签 2：试用期转正评估闭环 */}
              {subTab === 'probation' && proc.processType === 'onboarding' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="text-xs text-[var(--text-2)]">
                      {t('probationEndLabel')}:{' '}
                      <strong className="text-[var(--text)]">
                        {proc.probationEndDate || '-'}
                      </strong>
                    </div>
                    <DecisionBadge decision={proc.probationDecision} />
                  </div>

                  {/* 1. 员工自评 */}
                  <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                    <h3 className="text-xs font-bold text-[var(--text)]">
                      {t('selfReviewSection')}
                    </h3>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-2)]">
                        {t('selfSummaryLabel')}
                      </label>
                      <textarea
                        value={selfSummary}
                        onChange={(e) => setSelfSummary(e.target.value)}
                        className="ob-textarea"
                        rows={3}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-2)]">
                        {t('selfAchievementsLabel')}
                      </label>
                      <textarea
                        value={selfAchievements}
                        onChange={(e) => setSelfAchievements(e.target.value)}
                        className="ob-textarea"
                        rows={3}
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveProbationSection('self')}
                        className="inline-flex h-9 items-center rounded-full bg-[var(--primary-soft)] px-4 text-xs font-semibold text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] md:h-8"
                      >
                        {t('submitSelfReview')}
                      </button>
                    </div>
                  </div>

                  {/* 2. 导师评语 */}
                  <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-[var(--text)]">
                        {t('mentorSection')}
                      </h3>
                      {activeDetail.probation?.mentorSubmittedByName && (
                        <span className="text-[11px] text-[var(--text-3)]">
                          {activeDetail.probation.mentorSubmittedByName}
                        </span>
                      )}
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-2)]">
                        {t('mentorCommentLabel')}
                      </label>
                      <textarea
                        value={mentorComment}
                        onChange={(e) => setMentorComment(e.target.value)}
                        className="ob-textarea"
                        rows={3}
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleSaveProbationSection('mentor')
                        }
                        className="inline-flex h-9 items-center rounded-full bg-[var(--primary-soft)] px-4 text-xs font-semibold text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] md:h-8"
                      >
                        {t('submitMentorReview')}
                      </button>
                    </div>
                  </div>

                  {/* 3. 主管综合评分与结论 */}
                  <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                    <h3 className="text-xs font-bold text-[var(--text)]">
                      {t('managerSection')}
                    </h3>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-xl bg-[var(--block-2)] p-3">
                        <div className="text-xs text-[var(--text-2)]">
                          {t('scorePerformance')}
                        </div>
                        <div className="mt-1.5">
                          <StarRating
                            value={scorePerf}
                            onChange={setScorePerf}
                          />
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--block-2)] p-3">
                        <div className="text-xs text-[var(--text-2)]">
                          {t('scoreCollaboration')}
                        </div>
                        <div className="mt-1.5">
                          <StarRating
                            value={scoreCollab}
                            onChange={setScoreCollab}
                          />
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--block-2)] p-3">
                        <div className="text-xs text-[var(--text-2)]">
                          {t('scoreCulture')}
                        </div>
                        <div className="mt-1.5">
                          <StarRating
                            value={scoreCulture}
                            onChange={setScoreCulture}
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-2)]">
                        {t('managerCommentLabel')}
                      </label>
                      <textarea
                        value={managerComment}
                        onChange={(e) => setManagerComment(e.target.value)}
                        className="ob-textarea"
                        rows={3}
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-2)]">
                          {t('decisionLabel')}
                        </label>
                        <AppSelect
                          value={decision}
                          onValueChange={(v) =>
                            setDecision(v as ProbationDecision)
                          }
                          options={[
                            { value: 'regular', label: t('decision_regular') },
                            { value: 'early', label: t('decision_early') },
                            {
                              value: 'extended',
                              label: t('decision_extended'),
                            },
                            {
                              value: 'terminated',
                              label: t('decision_terminated'),
                            },
                          ]}
                        />
                      </div>

                      {decision === 'extended' && (
                        <div className="min-w-0">
                          <label className="mb-1 block text-xs text-[var(--text-2)]">
                            {t('extendedToDateLabel')}
                          </label>
                          <input
                            type="date"
                            value={extendedToDate}
                            onChange={(e) => setExtendedToDate(e.target.value)}
                            className="ob-input"
                          />
                        </div>
                      )}
                    </div>

                    {canManage && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleSaveProbationSection('manager')
                          }
                          className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition ob-hover-primary disabled:opacity-50 md:h-8"
                        >
                          {t('submitManagerDecision')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 子页签 3：安全附件（JPG/PNG/WebP/PDF + 60s 短链） */}
              {subTab === 'attachments' && (
                <div className="space-y-3">
                  <div className="rounded-xl bg-[var(--block-2)] p-4">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) void handleUploadFile(f)
                      }}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[var(--text)]">
                          {t('uploadAttachment')}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {t('uploadHint')}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground transition ob-hover-primary md:h-8"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{t('uploadAttachment')}</span>
                      </button>
                    </div>
                  </div>

                  {activeDetail.attachments.length === 0 ? (
                    <div className="rounded-xl bg-[var(--block-2)] py-10 text-center text-xs text-[var(--text-3)]">
                      {t('noAttachments')}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {activeDetail.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <FileText className="h-5 w-5 shrink-0 text-[var(--primary-text)]" />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-[var(--text)]">
                                {att.filename}
                              </p>
                              <p className="text-[11px] text-[var(--text-3)]">
                                {formatFileSize(att.size)} ·{' '}
                                {att.uploadedByName} ·{' '}
                                {att.createdAt.slice(0, 10)}
                              </p>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                void handleAttachmentAction(att.id, true)
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text)] transition ob-hover-fill"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">
                                {t('previewFile')}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleAttachmentAction(att.id, false)
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text)] transition ob-hover-fill"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteAttachmentApi(att.id)
                                  await loadDetail(proc.id, true)
                                }}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 子页签 4：操作时间线 */}
              {subTab === 'timeline' && (
                <div className="py-1">
                  {activeDetail.timeline.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[var(--text-3)]">
                      {t('noTimeline')}
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {activeDetail.timeline.map((ev) => (
                        <div key={ev.id} className="flex gap-3">
                          <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--brand)]" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[var(--text)]">
                                {ev.summary}
                              </span>
                              <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                                {ev.createdAt.slice(0, 16).replace('T', ' ')}
                              </span>
                            </div>
                            {ev.detail && (
                              <p className="mt-0.5 text-xs text-[var(--text-2)]">
                                {ev.detail}
                              </p>
                            )}
                            {ev.actorName && (
                              <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                {ev.actorName}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      {/* 安全附件内联预览浮层 */}
      {previewUrl && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
          <div className="flex h-full max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[var(--block)]">
            <div className="flex items-center justify-between border-b border-[var(--separator)] px-4 py-2.5">
              <span className="truncate text-sm font-semibold text-[var(--text)]">
                {previewTitle}
              </span>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] ob-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-[var(--canvas)] p-2">
              {previewMime.startsWith('image/') ? (
                <img
                  src={previewUrl}
                  alt={previewTitle}
                  className="max-h-full max-w-full rounded-lg object-contain"
                />
              ) : (
                <iframe
                  src={previewUrl}
                  title={previewTitle}
                  sandbox="allow-scripts"
                  className="h-full w-full rounded-lg border-0 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
