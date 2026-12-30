import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { AnimatedModal } from '@/components/AnimatedModal'
import { AppSelect } from '@/components/ui/AppSelect'
import { UserChip } from '@/components/UserChip'
import { UserPickerField } from '@/components/UserPickerField'
import type { SelectedUserValue } from '@/components/UserPickerField'
import { api } from '@/lib/api'
import { swrCache } from '@/lib/swr-cache'
import { addDaysYmd, todayYmd } from '@/lib/dates'
import {
  addDooTaskTaskSafe,
  confirmAction,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useHydrateUsers } from '@/lib/user-profiles'
import type {
  AuthUser,
  DutyAssignment,
  HandoverItem,
  HandoverRecord,
  HandoverStatus,
  ScheduleGroup,
  SwapRequestRecord,
  SwapRequestType,
  SwapRole,
} from '@/lib/types'

interface SwapsHandoverPanelProps {
  user: AuthUser
  schedules: Array<ScheduleGroup>
  prefillSwapAssignment?: DutyAssignment | null
  prefillHandoverAssignment?: DutyAssignment | null
  createSwapTrigger?: number
  onClearPrefill: () => void
  onPendingCountChange: (count: number) => void
  onScheduleMutated: () => Promise<void>
}

export function SwapsHandoverPanel({
  user,
  schedules,
  prefillSwapAssignment,
  prefillHandoverAssignment,
  createSwapTrigger,
  onClearPrefill,
  onPendingCountChange,
  onScheduleMutated,
}: SwapsHandoverPanelProps) {
  const { t } = useLocale()
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [swaps, setSwaps] = useState<Array<SwapRequestRecord>>(
    () => swrCache.swaps.get('all') ?? [],
  )
  const [handovers, setHandovers] = useState<Array<HandoverRecord>>(
    () => swrCache.handovers ?? [],
  )
  const [loading, setLoading] = useState(
    () => !swrCache.swaps.has('all') && swrCache.handovers === null,
  )

  const [swapModalOpen, setSwapModalOpen] = useState(false)
  const [handoverModalOpen, setHandoverModalOpen] = useState(false)
  const [frozenSwapPrefill, setFrozenSwapPrefill] =
    useState<DutyAssignment | null>(prefillSwapAssignment ?? null)
  const [frozenHandoverPrefill, setFrozenHandoverPrefill] =
    useState<DutyAssignment | null>(prefillHandoverAssignment ?? null)

  useEffect(() => {
    if (createSwapTrigger && createSwapTrigger > 0) {
      setFrozenSwapPrefill(null)
      setSwapModalOpen(true)
    }
  }, [createSwapTrigger])

  useEffect(() => {
    if (prefillSwapAssignment) {
      setFrozenSwapPrefill(prefillSwapAssignment)
      setSwapModalOpen(true)
    }
  }, [prefillSwapAssignment])

  useEffect(() => {
    if (prefillHandoverAssignment) {
      setFrozenHandoverPrefill(prefillHandoverAssignment)
      setHandoverModalOpen(true)
    }
  }, [prefillHandoverAssignment])

  const loadData = useCallback(async () => {
    const cachedSwaps = swrCache.swaps.get(statusFilter)
    if (cachedSwaps) {
      setSwaps(cachedSwaps)
      setLoading(false)
    } else if (swrCache.handovers === null) {
      setLoading(true)
    }
    try {
      const [swapRes, hoRes] = await Promise.all([
        api.listSwaps(statusFilter),
        api.listHandovers(),
      ])
      swrCache.swaps.set(statusFilter, swapRes.items)
      swrCache.handovers = hoRes.items
      setSwaps(swapRes.items)
      onPendingCountChange(swapRes.pendingForMe)
      setHandovers(hoRes.items)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [statusFilter, onPendingCountChange])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const allUserIds = useMemo(() => {
    const ids: Array<number> = []
    for (const sw of swaps) {
      ids.push(sw.requesterUserId, sw.targetUserId)
    }
    for (const ho of handovers) {
      ids.push(ho.authorUserId)
    }
    return ids
  }, [swaps, handovers])
  useHydrateUsers(allUserIds)

  const handleApprove = async (swap: SwapRequestRecord) => {
    const ok = await confirmAction({
      title: t('approveSwapConfirmTitle'),
      content: t('approveSwapConfirmContent', { name: swap.requesterName }),
      okType: 'primary',
    })
    if (!ok) return
    try {
      const res = await api.approveSwap(swap.id)
      onPendingCountChange(res.pendingForMe)
      await showToast('success', t('swapApprovedToast'))
      await Promise.all([loadData(), onScheduleMutated()])
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '操作失败')
    }
  }

  const handleReject = async (swap: SwapRequestRecord) => {
    const ok = await confirmAction({
      title: t('rejectSwapConfirmTitle'),
      content: t('rejectSwapConfirmContent', { name: swap.requesterName }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await api.rejectSwap(swap.id)
      onPendingCountChange(res.pendingForMe)
      await showToast('success', t('swapRejectedToast'))
      await loadData()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '操作失败')
    }
  }

  const handleCancel = async (swap: SwapRequestRecord) => {
    const ok = await confirmAction({
      title: t('withdrawSwapConfirmTitle'),
      content: t('withdrawSwapConfirmContent'),
      okType: 'warning',
    })
    if (!ok) return
    try {
      const res = await api.cancelSwap(swap.id)
      onPendingCountChange(res.pendingForMe)
      await showToast('success', t('swapCancelledToast'))
      await loadData()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '撤回失败')
    }
  }

  const handleToggleHandoverItem = async (
    ho: HandoverRecord,
    itemId: string,
  ) => {
    const nextItems = ho.items.map((it) =>
      it.id === itemId ? { ...it, done: !it.done } : it,
    )
    try {
      const res = await api.updateHandover(ho.id, { items: nextItems })
      setHandovers((prev) =>
        prev.map((x) => (x.id === ho.id ? res.handover : x)),
      )
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '更新失败')
    }
  }

  const handleConvertToDooTask = async (
    ho: HandoverRecord,
    item: HandoverItem,
  ) => {
    const name = `[值班遗留] ${item.title}`
    const contentLines = [
      `来源排班组：${ho.scheduleName} (${ho.dutyDate} ${ho.shiftName})`,
      `交接人：${ho.authorName}`,
    ]
    if (item.detail) contentLines.push('', item.detail)
    if (ho.summary) contentLines.push('', `交接摘要：${ho.summary}`)

    const opened = await addDooTaskTaskSafe({
      name,
      content: contentLines.join('\n'),
    })
    if (!opened) {
      await showToast('info', t('taskStandaloneHint'))
      return
    }
    await showToast('success', t('taskModalOpened'))
    if (!item.taskCreated) {
      const nextItems = ho.items.map((it) =>
        it.id === item.id ? { ...it, taskCreated: true } : it,
      )
      const res = await api
        .updateHandover(ho.id, { items: nextItems })
        .catch(() => null)
      if (res) {
        setHandovers((prev) =>
          prev.map((x) => (x.id === ho.id ? res.handover : x)),
        )
      }
    }
  }

  const handleDeleteHandover = async (ho: HandoverRecord) => {
    const ok = await confirmAction({
      title: t('deleteHandoverConfirmTitle'),
      content: t('deleteHandoverConfirmContent'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteHandover(ho.id)
      await showToast('success', t('handoverDeletedToast'))
      await loadData()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  const swapStatusBadge = (status: SwapRequestRecord['status']) => {
    switch (status) {
      case 'pending':
        return (
          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning-text">
            {t('swapStatusPending')}
          </span>
        )
      case 'approved':
        return (
          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary-text">
            {t('swapStatusApproved')}
          </span>
        )
      case 'rejected':
        return (
          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-medium text-danger-text">
            {t('swapStatusRejected')}
          </span>
        )
      default:
        return (
          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-fill px-2 py-0.5 text-[11px] font-medium text-text-3">
            {t('swapStatusCancelled')}
          </span>
        )
    }
  }

  const handoverStatusBadge = (status: HandoverStatus) => {
    if (status === 'normal') {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary-text">
          <CheckCircle2 className="h-3 w-3 shrink-0" />
          {t('handoverStatusNormal')}
        </span>
      )
    }
    if (status === 'warning') {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning-text">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          {t('handoverStatusWarning')}
        </span>
      )
    }
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-medium text-danger-text">
        <ClipboardList className="h-3 w-3 shrink-0" />
        {t('handoverStatusFollowup')}
      </span>
    )
  }

  return (
    <div className="space-y-4">
      {/* 1. 换班 / 代班申请 */}
      <section className="oc-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-primary-text" />
            <h2 className="text-sm font-semibold text-foreground">
              {t('sectionSwaps')}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setFrozenSwapPrefill(null)
              setSwapModalOpen(true)
            }}
            className="oc-btn-primary !h-9 md:!h-8 !px-3.5 !text-xs whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('newSwapBtn')}</span>
          </button>
        </div>

        {/* 状态筛选 */}
        <div className="flex flex-wrap gap-2">
          {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`inline-flex h-9 md:h-8 items-center whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors ${
                statusFilter === st
                  ? 'bg-brand text-white'
                  : 'bg-fill text-text-2 oc-hover-fill'
              }`}
            >
              {st === 'all'
                ? t('filterAll')
                : st === 'pending'
                  ? t('swapStatusPending')
                  : st === 'approved'
                    ? t('swapStatusApproved')
                    : t('swapStatusRejected')}
            </button>
          ))}
        </div>

        {loading && swaps.length === 0 ? (
          <div className="h-16 animate-pulse rounded-xl bg-block-2" />
        ) : swaps.length === 0 ? (
          <p className="rounded-xl bg-block-2 p-6 text-center text-xs text-text-3">
            {t('emptySwaps')}
          </p>
        ) : (
          <div className="space-y-2.5">
            {swaps.map((sw) => {
              const canDecide =
                sw.status === 'pending' &&
                (user.isAdmin || sw.targetUserId === user.userid)
              const canWithdraw =
                sw.status === 'pending' &&
                (user.isAdmin || sw.requesterUserId === user.userid)

              return (
                <div
                  key={sw.id}
                  className="rounded-xl bg-block-2 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-info-soft px-2 py-0.5 text-[11px] font-medium text-info-text">
                        {sw.type === 'swap'
                          ? t('swapTypeSwap')
                          : t('swapTypeCover')}
                      </span>
                      <span className="text-xs font-semibold text-foreground">
                        {sw.scheduleName} · {sw.sourceDutyDate}{' '}
                        {sw.sourceShiftName}
                      </span>
                      {sw.type === 'swap' && sw.targetDutyDate ? (
                        <span className="text-xs text-text-2">
                          ⇄ {sw.targetDutyDate} {sw.targetShiftName}
                        </span>
                      ) : null}
                    </div>
                    {swapStatusBadge(sw.status)}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-text-2">
                    <UserChip
                      userid={sw.requesterUserId}
                      name={sw.requesterName}
                      avatar={sw.requesterAvatar}
                    />
                    <span>→</span>
                    <UserChip
                      userid={sw.targetUserId}
                      name={sw.targetName}
                      avatar={sw.targetAvatar}
                    />
                    <span className="rounded bg-block px-1.5 py-0.5 text-[11px]">
                      {sw.role === 'backup'
                        ? t('backupRole')
                        : t('primaryRole')}
                    </span>
                  </div>

                  {sw.reason ? (
                    <p className="text-xs text-text-2">{sw.reason}</p>
                  ) : null}

                  {canDecide || canWithdraw ? (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {canWithdraw ? (
                        <button
                          type="button"
                          onClick={() => void handleCancel(sw)}
                          className="oc-btn-secondary"
                        >
                          {t('withdraw')}
                        </button>
                      ) : null}
                      {canDecide ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleReject(sw)}
                            className="oc-btn-danger"
                          >
                            {t('reject')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApprove(sw)}
                            className="oc-btn-primary"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>{t('approve')}</span>
                          </button>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* 2. 值班交接单 */}
      <section className="oc-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-primary-text" />
            <h2 className="text-sm font-semibold text-foreground">
              {t('sectionHandovers')}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setFrozenHandoverPrefill(null)
              setHandoverModalOpen(true)
            }}
            className="oc-btn-primary !h-9 md:!h-8 !px-3.5 !text-xs whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('newHandoverBtn')}</span>
          </button>
        </div>

        {handovers.length === 0 ? (
          <p className="rounded-xl bg-block-2 p-6 text-center text-xs text-text-3">
            {t('emptyHandovers')}
          </p>
        ) : (
          <div className="space-y-3">
            {handovers.map((ho) => (
              <div
                key={ho.id}
                className="rounded-xl bg-block-2 p-3.5 space-y-2.5"
                style={{
                  borderLeft: `3px solid ${ho.scheduleColor || '#84c56a'}`,
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {ho.scheduleName}
                    </span>
                    <span className="text-xs text-text-2">
                      {ho.dutyDate} {ho.shiftName}
                    </span>
                    {handoverStatusBadge(ho.status)}
                  </div>
                  <div className="flex items-center gap-2">
                    <UserChip
                      userid={ho.authorUserId}
                      name={ho.authorName}
                      avatar={ho.authorAvatar}
                    />
                    {user.isAdmin || ho.authorUserId === user.userid ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteHandover(ho)}
                        className="rounded-lg p-1 text-text-3 oc-hover-fill"
                        aria-label={t('delete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-foreground">
                  {ho.summary}
                </p>

                {ho.items.length > 0 ? (
                  <div className="space-y-1.5 pt-1">
                    {ho.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-col gap-2 rounded-lg bg-block p-2.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <label className="flex min-w-0 cursor-pointer items-start gap-2">
                          <input
                            type="checkbox"
                            checked={item.done}
                            onChange={() =>
                              void handleToggleHandoverItem(ho, item.id)
                            }
                            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]"
                          />
                          <div className="min-w-0">
                            <div
                              className={`text-xs font-medium ${
                                item.done
                                  ? 'text-text-3 line-through'
                                  : 'text-foreground'
                              }`}
                            >
                              {item.title}
                            </div>
                            {item.detail ? (
                              <div className="mt-0.5 text-[11px] text-text-3">
                                {item.detail}
                              </div>
                            ) : null}
                          </div>
                        </label>

                        {!item.done ? (
                          <button
                            type="button"
                            onClick={() =>
                              void handleConvertToDooTask(ho, item)
                            }
                            className="oc-btn-secondary shrink-0 !h-9 md:!h-8 !px-3 !text-xs whitespace-nowrap"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>
                              {item.taskCreated
                                ? t('taskConverted')
                                : t('convertToTask')}
                            </span>
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 发起换班 / 代班弹窗（带平滑进出场过渡与退场内容冻结） */}
      <AnimatedModal
        open={swapModalOpen}
        onClose={() => {
          setSwapModalOpen(false)
          onClearPrefill()
        }}
        maxWidthClass="max-w-md"
      >
        <CreateSwapModalContent
          key={frozenSwapPrefill?.id ?? 'new-swap'}
          user={user}
          prefillAssignment={frozenSwapPrefill}
          onClose={() => {
            setSwapModalOpen(false)
            onClearPrefill()
          }}
          onCreated={async () => {
            setSwapModalOpen(false)
            onClearPrefill()
            await loadData()
          }}
        />
      </AnimatedModal>

      {/* 新建交接单弹窗（带平滑进出场过渡与退场内容冻结） */}
      <AnimatedModal
        open={handoverModalOpen}
        onClose={() => {
          setHandoverModalOpen(false)
          onClearPrefill()
        }}
        maxWidthClass="max-w-lg"
      >
        <CreateHandoverModalContent
          key={frozenHandoverPrefill?.id ?? 'new-handover'}
          schedules={schedules}
          prefillAssignment={frozenHandoverPrefill}
          onClose={() => {
            setHandoverModalOpen(false)
            onClearPrefill()
          }}
          onCreated={async () => {
            setHandoverModalOpen(false)
            onClearPrefill()
            await loadData()
          }}
        />
      </AnimatedModal>
    </div>
  )
}

function CreateSwapModalContent({
  user,
  prefillAssignment,
  onClose,
  onCreated,
}: {
  user: AuthUser
  prefillAssignment: DutyAssignment | null
  onClose: () => void
  onCreated: () => Promise<void>
}) {
  const { t } = useLocale()
  const [type, setType] = useState<SwapRequestType>('cover')
  const [role, setRole] = useState<SwapRole>('primary')
  const [upcoming, setUpcoming] = useState<Array<DutyAssignment>>([])
  const [sourceAssignmentId, setSourceAssignmentId] = useState(
    prefillAssignment?.id || '',
  )
  const [targetAssignmentId, setTargetAssignmentId] = useState('')
  const [targetUser, setTargetUser] = useState<SelectedUserValue | null>(null)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const start = todayYmd()
    const end = addDaysYmd(start, 30)
    void api.listAssignments({ start, end }).then((res) => {
      setUpcoming(res.items)
      if (!prefillAssignment && res.items.length > 0) {
        const mine = res.items.find(
          (a) =>
            a.primaryUserId === user.userid || a.backupUserId === user.userid,
        )
        const def = mine ?? (user.isAdmin ? res.items[0] : undefined)
        if (def) {
          setSourceAssignmentId(def.id)
          if (def.backupUserId === user.userid && def.primaryUserId !== user.userid) {
            setRole('backup')
          }
        }
      }
    })
  }, [prefillAssignment, user.userid, user.isAdmin])

  const eligibleSources = upcoming.filter(
    (a) =>
      user.isAdmin ||
      a.primaryUserId === user.userid ||
      a.backupUserId === user.userid,
  )

  const selectedSource = upcoming.find((a) => a.id === sourceAssignmentId)

  const eligibleTargets = upcoming.filter(
    (a) =>
      a.id !== sourceAssignmentId &&
      a.scheduleId === selectedSource?.scheduleId &&
      a.primaryUserId !== user.userid,
  )

  const handleSubmit = async () => {
    if (!sourceAssignmentId) {
      await showToast('warning', '请选择原值班班次')
      return
    }
    let finalTarget = targetUser
    if (type === 'swap') {
      const targetAsgn = upcoming.find((a) => a.id === targetAssignmentId)
      if (!targetAsgn) {
        await showToast('warning', '请选择要互换的目标班次')
        return
      }
      finalTarget = {
        userid:
          role === 'backup' && targetAsgn.backupUserId
            ? targetAsgn.backupUserId
            : targetAsgn.primaryUserId,
        userName:
          role === 'backup' && targetAsgn.backupName
            ? targetAsgn.backupName
            : targetAsgn.primaryName,
        userAvatar:
          role === 'backup' && targetAsgn.backupAvatar
            ? targetAsgn.backupAvatar
            : targetAsgn.primaryAvatar,
      }
    }
    if (!finalTarget) {
      await showToast('warning', '请选择目标同事')
      return
    }

    setSaving(true)
    try {
      await api.createSwap({
        type,
        sourceAssignmentId,
        targetAssignmentId: type === 'swap' ? targetAssignmentId : null,
        targetUserId: finalTarget.userid,
        targetName: finalTarget.userName,
        targetAvatar: finalTarget.userAvatar,
        role,
        reason,
      })
      await showToast('success', t('swapCreatedToast'))
      await onCreated()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '提交失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
        <div className="flex items-center gap-2 border-b border-separator px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-text-2 oc-hover-fill"
          >
            <X className="h-4 w-4" />
          </button>
          <h3 className="text-sm font-semibold text-foreground">
            {t('newSwapBtn')}
          </h3>
        </div>

        <div className="space-y-3 overflow-y-auto p-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType('cover')}
              className={`rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                type === 'cover'
                  ? 'bg-brand text-white'
                  : 'bg-fill text-text-2'
              }`}
            >
              {t('swapTypeCover')}
            </button>
            <button
              type="button"
              onClick={() => setType('swap')}
              className={`rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                type === 'swap'
                  ? 'bg-brand text-white'
                  : 'bg-fill text-text-2'
              }`}
            >
              {t('swapTypeSwap')}
            </button>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-2">
              {t('sourceShiftLabel')}
            </label>
            <AppSelect
              value={sourceAssignmentId}
              options={[
                { value: '', label: '--' },
                ...eligibleSources.map((a) => ({
                  value: a.id,
                  label: `${a.dutyDate} · ${a.scheduleName} · ${a.shiftName} (${a.primaryName})`,
                })),
              ]}
              onValueChange={(val) => setSourceAssignmentId(val)}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-2">
              {t('swapRoleLabel')}
            </label>
            <AppSelect
              value={role}
              options={[
                { value: 'primary', label: t('primaryRole') },
                ...(selectedSource?.backupUserId
                  ? [{ value: 'backup', label: t('backupRole') }]
                  : []),
              ]}
              onValueChange={(val) => setRole(val as SwapRole)}
            />
          </div>

          {type === 'swap' ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('targetShiftLabel')}
              </label>
              <AppSelect
                value={targetAssignmentId}
                options={[
                  { value: '', label: '--' },
                  ...eligibleTargets.map((a) => ({
                    value: a.id,
                    label: `${a.dutyDate} · ${a.shiftName} (${a.primaryName})`,
                  })),
                ]}
                onValueChange={(val) => setTargetAssignmentId(val)}
              />
            </div>
          ) : (
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('targetColleagueLabel')}
              </label>
              <UserPickerField
                value={targetUser}
                onChange={setTargetUser}
                placeholder={t('selectColleaguePlaceholder')}
                disabledUserIds={user.isAdmin ? undefined : [user.userid]}
                clearable
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-text-2">
              {t('reasonLabel')}
            </label>
            <textarea
              className="oc-textarea"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('reasonPlaceholder')}
              rows={2}
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-separator px-4 py-3">
          <button type="button" onClick={onClose} className="oc-btn-secondary">
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className="oc-btn-primary"
          >
            {saving ? t('saving') : t('confirm')}
          </button>
        </div>
    </>
  )
}

function CreateHandoverModalContent({
  schedules,
  prefillAssignment,
  onClose,
  onCreated,
}: {
  schedules: Array<ScheduleGroup>
  prefillAssignment: DutyAssignment | null
  onClose: () => void
  onCreated: () => Promise<void>
}) {
  const { t } = useLocale()
  const [scheduleId, setScheduleId] = useState(
    prefillAssignment?.scheduleId || schedules[0]?.id || '',
  )
  const [dutyDate, setDutyDate] = useState(
    prefillAssignment?.dutyDate || todayYmd(),
  )
  const [shiftName, setShiftName] = useState(
    prefillAssignment?.shiftName ||
      schedules.find((s) => s.id === (prefillAssignment?.scheduleId || schedules[0]?.id))
        ?.shifts[0]?.name ||
      '',
  )
  const [status, setStatus] = useState<HandoverStatus>('normal')
  const [summary, setSummary] = useState('')
  const [items, setItems] = useState<Array<{ title: string; detail: string }>>(
    [],
  )
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    if (!scheduleId || !summary.trim()) {
      await showToast('warning', '请填写交接摘要')
      return
    }
    setSaving(true)
    try {
      await api.createHandover({
        scheduleId,
        assignmentId: prefillAssignment?.id ?? null,
        dutyDate,
        shiftName,
        status,
        summary,
        items: items.filter((i) => i.title.trim()),
      })
      await showToast('success', t('handoverSavedToast'))
      await onCreated()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
        <div className="flex items-center gap-2 border-b border-separator px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-text-2 oc-hover-fill"
          >
            <X className="h-4 w-4" />
          </button>
          <h3 className="text-sm font-semibold text-foreground">
            {t('newHandoverBtn')}
          </h3>
        </div>

        <div className="space-y-3 overflow-y-auto p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('scheduleGroupLabel')}
              </label>
              <AppSelect
                value={scheduleId}
                options={schedules.map((s) => ({
                  value: s.id,
                  label: s.name,
                }))}
                onValueChange={(id) => {
                  setScheduleId(id)
                  const sc = schedules.find((s) => s.id === id)
                  setShiftName(sc?.shifts[0]?.name || '')
                }}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('dutyDateLabel')}
              </label>
              <input
                type="date"
                className="oc-input"
                value={dutyDate}
                onChange={(e) => setDutyDate(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['normal', t('handoverStatusNormal')],
                ['warning', t('handoverStatusWarning')],
                ['followup', t('handoverStatusFollowup')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatus(val)}
                className={`rounded-xl px-2 py-2 text-xs font-medium transition-colors ${
                  status === val
                    ? 'bg-brand text-white'
                    : 'bg-fill text-text-2'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-2">
              {t('handoverSummaryLabel')}
            </label>
            <textarea
              className="oc-textarea"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t('handoverSummaryPlaceholder')}
              rows={3}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-text-2">
                {t('handoverItemsLabel')}
              </label>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [...prev, { title: '', detail: '' }])
                }
                className="oc-btn-secondary !h-9 md:!h-8 !px-3 !text-xs whitespace-nowrap shrink-0"
              >
                <Plus className="h-3 w-3" />
                <span>{t('addFollowupItem')}</span>
              </button>
            </div>

            {items.map((it, idx) => (
              <div key={idx} className="space-y-1.5 rounded-xl bg-block-2 p-2.5">
                <div className="flex items-center gap-2">
                  <input
                    className="oc-input flex-1"
                    value={it.title}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, title: e.target.value } : x,
                        ),
                      )
                    }
                    placeholder={t('followupTitlePlaceholder')}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded-lg p-1.5 text-text-3 oc-hover-fill"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <input
                  className="oc-input"
                  value={it.detail}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, detail: e.target.value } : x,
                      ),
                    )
                  }
                  placeholder={t('followupDetailPlaceholder')}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-separator px-4 py-3">
          <button type="button" onClick={onClose} className="oc-btn-secondary">
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="oc-btn-primary"
          >
            {saving ? t('saving') : t('save')}
          </button>
        </div>
    </>
  )
}
