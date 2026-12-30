import { useEffect, useMemo, useState } from 'react'
import {
  Bell,
  BellRing,
  Building2,
  ChevronUp,
  Flag,
  GitMerge,
  ListTodo,
  Lock,
  MessageSquare,
  Pencil,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  CategoryBadge,
  CustomerTierBadge,
  PriorityBadge,
  RiceScoreBadge,
  SpaceDotBadge,
  StatusBadge,
  UserAvatar,
} from '@/components/Badges'
import { Drawer } from '@/components/Drawer'
import { OwnerPicker } from '@/components/OwnerPicker'
import { computeRiceScoreClient, roadmapApi } from '@/lib/api'
import {
  confirmAction,
  openHostAddTask,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AuthMeUser,
  CustomerTier,
  FeedbackCommentDTO,
  FeedbackItemDTO,
  FeedbackStatus,
  NotificationLogDTO,
  ProjectLiteDTO,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface FeedbackDetailDrawerProps {
  open: boolean
  itemId: string | null
  initialItem: FeedbackItemDTO | null
  allItems: Array<FeedbackItemDTO>
  currentUser: AuthMeUser | null
  projects: Array<ProjectLiteDTO>
  onOpenChange: (open: boolean) => void
  onEdit: (item: FeedbackItemDTO) => void
  onChanged: () => void
}

function formatDateTime(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function FeedbackDetailDrawer({
  open,
  itemId,
  initialItem,
  allItems,
  currentUser,
  projects,
  onOpenChange,
  onEdit,
  onChanged,
}: FeedbackDetailDrawerProps) {
  const { t } = useLocale()
  const [item, setItem] = useState<FeedbackItemDTO | null>(initialItem)
  const [comments, setComments] = useState<Array<FeedbackCommentDTO>>([])
  const [mergedChildren, setMergedChildren] = useState<Array<FeedbackItemDTO>>([])
  const [notificationLogs, setNotificationLogs] = useState<
    Array<NotificationLogDTO>
  >([])
  const [loading, setLoading] = useState(false)

  // Quick review controls
  const [milestoneDraft, setMilestoneDraft] = useState('')
  const [officialDraft, setOfficialDraft] = useState('')
  const [tierDraft, setTierDraft] = useState<CustomerTier>('standard')
  const [customerNameDraft, setCustomerNameDraft] = useState('')
  const [reachDraft, setReachDraft] = useState('100')
  const [impactDraft, setImpactDraft] = useState('3')
  const [confidenceDraft, setConfidenceDraft] = useState('80')
  const [effortDraft, setEffortDraft] = useState('2')
  const [urgencyDraft, setUrgencyDraft] = useState('3')
  const [savingMeta, setSavingMeta] = useState(false)
  const [mergeTargetId, setMergeTargetId] = useState('')
  const [showMergeBox, setShowMergeBox] = useState(false)
  const [selectedProjectId, setSelectedProjectId] = useState('')

  // Comment composer
  const [commentBody, setCommentBody] = useState('')
  const [commentOfficial, setCommentOfficial] = useState(true)
  const [commentInternal, setCommentInternal] = useState(false)
  const [postingComment, setPostingComment] = useState(false)

  const frozenItem = useFrozenSnapshot(item ?? initialItem, open)
  const activeItem = frozenItem
  const isAdmin = Boolean(currentUser?.isAdmin)
  const canEdit =
    isAdmin ||
    (activeItem?.reporterType === 'internal' &&
      activeItem.reporterUserid === currentUser?.userid)

  const hydrateDrafts = (src: FeedbackItemDTO) => {
    setMilestoneDraft(src.milestone)
    setOfficialDraft(src.officialResponse)
    setTierDraft(src.customerTier ?? 'standard')
    setCustomerNameDraft(src.customerName ?? '')
    setReachDraft(String(src.reach ?? 100))
    setImpactDraft(String(src.impact ?? 3))
    setConfidenceDraft(String(src.confidence ?? 80))
    setEffortDraft(String(src.effort ?? 2))
    setUrgencyDraft(String(src.urgency ?? 3))
  }

  useEffect(() => {
    if (!open || !itemId) return
    if (initialItem && initialItem.id === itemId) {
      setItem(initialItem)
      hydrateDrafts(initialItem)
    }
    setShowMergeBox(false)
    setMergeTargetId('')
    setCommentBody('')
    setCommentOfficial(isAdmin)
    setCommentInternal(false)

    let cancelled = false
    setLoading(true)
    roadmapApi
      .getItem(itemId)
      .then((res) => {
        if (cancelled) return
        setItem(res.item)
        setComments(res.comments)
        setMergedChildren(res.mergedChildren)
        setNotificationLogs(res.notificationLogs ?? [])
        hydrateDrafts(res.item)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, itemId, initialItem, isAdmin])

  const liveRice = useMemo(
    () =>
      computeRiceScoreClient(
        Number(reachDraft) || 100,
        Number(impactDraft) || 3,
        Number(confidenceDraft) || 80,
        Number(effortDraft) || 2,
      ),
    [reachDraft, impactDraft, confidenceDraft, effortDraft],
  )

  const refreshDetail = async (id: string) => {
    try {
      const res = await roadmapApi.getItem(id)
      setItem(res.item)
      setComments(res.comments)
      setMergedChildren(res.mergedChildren)
      setNotificationLogs(res.notificationLogs ?? [])
    } catch {
      // ignore
    }
  }

  const handleVote = async () => {
    if (!activeItem) return
    try {
      const res = await roadmapApi.toggleVote(activeItem.id)
      setItem((prev) =>
        prev
          ? { ...prev, votedByMe: res.voted, voteCount: res.voteCount }
          : prev,
      )
      onChanged()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const handleToggleSubscribe = async () => {
    if (!activeItem) return
    try {
      const res = await roadmapApi.toggleSubscribe(activeItem.id)
      setItem((prev) =>
        prev
          ? {
              ...prev,
              subscribedByMe: res.subscribed,
              subscriberCount: res.subscriberCount,
            }
          : prev,
      )
      await showToast(
        'success',
        res.subscribed ? t('subscribeSuccess') : t('unsubscribeSuccess'),
      )
      onChanged()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const handleStatusChange = async (nextStatus: FeedbackStatus) => {
    if (!activeItem || !isAdmin) return
    try {
      const res = await roadmapApi.updateItem(activeItem.id, {
        status: nextStatus,
      })
      setItem(res.item)
      await showToast(
        'success',
        res.notified || res.notifiedCount > 0
          ? t('shippedNotified')
          : t('statusUpdated'),
      )
      void refreshDetail(activeItem.id)
      onChanged()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const handleOwnerChange = async (
    next: { userid: number; nickname: string; avatar?: string } | null,
  ) => {
    if (!activeItem || !isAdmin) return
    try {
      const res = await roadmapApi.updateItem(activeItem.id, {
        ownerUserid: next ? next.userid : 0,
        ownerName: next ? next.nickname : '',
        ownerAvatar: next ? next.avatar || '' : '',
      })
      setItem(res.item)
      await showToast('success', t('ownerUpdated'))
      onChanged()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const handleSaveMeta = async () => {
    if (!activeItem || !isAdmin) return
    setSavingMeta(true)
    try {
      const res = await roadmapApi.updateItem(activeItem.id, {
        milestone: milestoneDraft.trim(),
        officialResponse: officialDraft.trim(),
        customerTier: tierDraft,
        customerName: customerNameDraft.trim(),
        reach: Number(reachDraft) || 100,
        impact: Number(impactDraft) || 3,
        confidence: Number(confidenceDraft) || 80,
        effort: Math.max(0.5, Number(effortDraft) || 2),
        urgency: Number(urgencyDraft) || 3,
      })
      setItem(res.item)
      hydrateDrafts(res.item)
      await showToast('success', t('savedSuccess'))
      onChanged()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    } finally {
      setSavingMeta(false)
    }
  }

  const handleConvertToTask = async () => {
    if (!activeItem) return
    const lines = [
      `[${activeItem.code}] ${activeItem.title}`,
      activeItem.description ? `\n${activeItem.description}` : '',
      activeItem.milestone ? `\n目标里程碑：${activeItem.milestone}` : '',
      `当前票数：${activeItem.voteCount} | RICE：${activeItem.riceScore ?? 0}`,
    ]
    const pid = Number(selectedProjectId)
    const outcome = await openHostAddTask({
      name: `[${activeItem.code}] ${activeItem.title}`,
      content: lines.filter(Boolean).join('\n'),
      projectId: Number.isFinite(pid) && pid > 0 ? pid : undefined,
    })
    if (outcome === 'opened') {
      await showToast('success', t('convertToTaskSuccess'))
    } else {
      await showToast('info', t('convertToTaskUnsupported'))
    }
  }

  const handleMerge = async () => {
    if (!activeItem || !mergeTargetId) return
    const ok = await confirmAction({
      title: t('mergeConfirmTitle'),
      content: t('mergeConfirmDesc'),
      okType: 'warning',
    })
    if (!ok) return
    try {
      await roadmapApi.mergeItem(activeItem.id, mergeTargetId)
      await showToast('success', t('mergeSuccess'))
      onChanged()
      onOpenChange(false)
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const handleDelete = async () => {
    if (!activeItem) return
    const ok = await confirmAction({
      title: t('deleteConfirmTitle'),
      content: t('deleteConfirmDesc'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await roadmapApi.deleteItem(activeItem.id)
      await showToast('success', t('deleteSuccess'))
      onChanged()
      onOpenChange(false)
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeItem || !commentBody.trim()) return
    setPostingComment(true)
    try {
      const res = await roadmapApi.addComment(activeItem.id, {
        body: commentBody.trim(),
        isOfficial: isAdmin && commentOfficial,
        isInternalNote: isAdmin && commentInternal,
      })
      setComments((prev) => [...prev, res.comment])
      setCommentBody('')
      await showToast('success', t('commentAdded'))
      onChanged()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    } finally {
      setPostingComment(false)
    }
  }

  const mergeCandidates = allItems
    .filter((it) => it.id !== activeItem?.id && !it.mergedIntoId)
    .map((it) => ({
      value: it.id,
      label: `[${it.code}] ${it.title}`,
    }))

  const notifEventText = (ev: string) => {
    if (ev === 'shipped') return t('notifEventShipped')
    if (ev === 'new_public_feedback') return t('notifEventPublicGroup')
    return t('notifEventStatus')
  }

  const notifStatusBadge = (st: string) => {
    if (st === 'sent') {
      return {
        label: t('notifStatusSent'),
        cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
      }
    }
    if (st === 'queued') {
      return {
        label: t('notifStatusQueued'),
        cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
      }
    }
    return {
      label: t('notifStatusDegraded'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-[620px]"
      title={activeItem ? `${activeItem.code} · ${activeItem.title}` : ''}
      description={
        activeItem
          ? `${activeItem.reporterName} · ${formatDateTime(activeItem.createdAt)}`
          : undefined
      }
      footer={
        activeItem ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('delete')}</span>
                </button>
              ) : null}
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => onEdit(activeItem)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] whitespace-nowrap rm-hover-button"
                >
                  <Pencil className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('edit')}</span>
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => void handleConvertToTask()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white whitespace-nowrap rm-hover-primary"
            >
              <ListTodo className="h-3.5 w-3.5 shrink-0" />
              <span>{t('convertToTask')}</span>
            </button>
          </div>
        ) : undefined
      }
    >
      {activeItem ? (
        <div className="space-y-5">
          {/* Header summary strip: Badges + Vote + Subscribe */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {activeItem.boardName ? (
                  <SpaceDotBadge
                    name={activeItem.boardName}
                    color={activeItem.boardColor}
                  />
                ) : null}
                <StatusBadge status={activeItem.status} />
                <CategoryBadge category={activeItem.category} />
                <PriorityBadge priority={activeItem.priority} />
                <RiceScoreBadge score={activeItem.riceScore} />
                <CustomerTierBadge
                  tier={activeItem.customerTier}
                  customerName={activeItem.customerName}
                />
                {activeItem.milestone ? (
                  <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] whitespace-nowrap">
                    <Flag className="h-3 w-3 shrink-0" />
                    <span>{activeItem.milestone}</span>
                  </span>
                ) : null}
                {activeItem.reporterType === 'guest' ? (
                  <span className="inline-flex h-5 items-center rounded-full bg-[var(--fill)] px-2 text-[11px] text-[var(--text-3)] whitespace-nowrap">
                    {t('guestBadge')}
                  </span>
                ) : null}
              </div>

              {activeItem.description ? (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text)]">
                  {activeItem.description}
                </p>
              ) : null}

              {activeItem.tags.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {activeItem.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              ) : null}

              {/* 一键订阅进展条 */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => void handleToggleSubscribe()}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    activeItem.subscribedByMe
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill hover:text-[var(--text)]'
                  }`}
                >
                  {activeItem.subscribedByMe ? (
                    <BellRing className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Bell className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>
                    {activeItem.subscribedByMe
                      ? t('subscribedBtn')
                      : t('subscribeBtn')}
                  </span>
                </button>
                <span className="text-xs text-[var(--text-3)] tabular-nums">
                  {activeItem.subscriberCount} {t('subscribersCount')}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleVote()}
              className={`flex shrink-0 flex-col items-center justify-center rounded-xl px-3.5 py-2 transition-colors select-none ${
                activeItem.votedByMe
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill'
              }`}
            >
              <ChevronUp className="h-4 w-4" />
              <span className="text-sm font-semibold leading-tight tabular-nums">
                {activeItem.voteCount}
              </span>
              <span className="text-[10px] leading-tight">
                {activeItem.votedByMe ? t('voted') : t('vote')}
              </span>
            </button>
          </div>

          {/* Official response banner (read-only view for non-admins) */}
          {!isAdmin && activeItem.officialResponse ? (
            <div className="rounded-xl bg-[var(--primary-soft)] px-3.5 py-3 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--primary-text)]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>{t('officialBadge')}</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text)]">
                {activeItem.officialResponse}
              </p>
            </div>
          ) : null}

          {/* Admin Review, RICE & Workflow section */}
          {isAdmin ? (
            <div className="border-t border-[var(--separator)] pt-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                  {t('reviewSection')}
                </h3>
                {mergeCandidates.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowMergeBox((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    <GitMerge className="h-3.5 w-3.5" />
                    <span>{t('mergeItem')}</span>
                  </button>
                ) : null}
              </div>

              {showMergeBox ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--block-2)] p-3">
                  <div className="min-w-0 flex-1">
                    <AppSelect
                      value={mergeTargetId}
                      onValueChange={setMergeTargetId}
                      placeholder={t('mergeSelectTarget')}
                      options={mergeCandidates}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!mergeTargetId}
                    onClick={() => void handleMerge()}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center rounded-lg bg-[var(--warning)] px-3 text-xs font-medium text-white whitespace-nowrap disabled:opacity-50"
                  >
                    {t('mergeItem')}
                  </button>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldStatus')}
                  </label>
                  <AppSelect
                    value={activeItem.status}
                    onValueChange={(v) =>
                      void handleStatusChange(v as FeedbackStatus)
                    }
                    options={[
                      { value: 'under_review', label: t('statusUnderReview') },
                      { value: 'planned', label: t('statusPlanned') },
                      { value: 'in_progress', label: t('statusInProgress') },
                      { value: 'shipped', label: t('statusShipped') },
                      { value: 'declined', label: t('statusDeclined') },
                    ]}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldMilestone')}
                  </label>
                  <div className="flex h-8 pointer-coarse:h-10 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)] hover:border-[var(--input-border-hover)]">
                    <Flag className="size-4 shrink-0 text-[var(--text-3)]" />
                    <input
                      type="text"
                      value={milestoneDraft}
                      onChange={(e) => setMilestoneDraft(e.target.value)}
                      placeholder={t('fieldMilestonePlaceholder')}
                      className="min-w-0 flex-1 bg-transparent text-[14px] pointer-coarse:text-[16px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldOwner')}
                </label>
                <OwnerPicker
                  userid={activeItem.ownerUserid}
                  name={activeItem.ownerName}
                  avatar={activeItem.ownerAvatar}
                  onChange={(u) => void handleOwnerChange(u)}
                />
              </div>

              {/* 客户价值等级与关联客户 */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldCustomerTier')}
                  </label>
                  <AppSelect
                    value={tierDraft}
                    onValueChange={(v) => setTierDraft(v as CustomerTier)}
                    options={[
                      { value: 'standard', label: t('tierStandard') },
                      { value: 'core', label: t('tierCore') },
                      { value: 'strategic', label: t('tierStrategic') },
                    ]}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldCustomerName')}
                  </label>
                  <div className="flex h-8 pointer-coarse:h-10 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)] hover:border-[var(--input-border-hover)]">
                    <Building2 className="size-4 shrink-0 text-[var(--text-3)]" />
                    <input
                      type="text"
                      value={customerNameDraft}
                      onChange={(e) => setCustomerNameDraft(e.target.value)}
                      placeholder={t('fieldCustomerNamePlaceholder')}
                      className="min-w-0 flex-1 bg-transparent text-[14px] pointer-coarse:text-[16px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* RICE 量化评分编辑块 */}
              <div className="rounded-xl bg-[var(--block-2)] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-2)]">
                    {t('riceSectionTitle')}
                  </span>
                  <RiceScoreBadge score={liveRice} />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div className="space-y-1">
                    <label className="block text-[11px] text-[var(--text-3)]">
                      {t('riceReach')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={reachDraft}
                      onChange={(e) => setReachDraft(e.target.value)}
                      className="rm-input tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] text-[var(--text-3)]">
                      {t('riceImpact')}
                    </label>
                    <AppSelect
                      value={impactDraft}
                      onValueChange={setImpactDraft}
                      options={[1, 2, 3, 4, 5].map((n) => ({
                        value: String(n),
                        label: String(n),
                      }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] text-[var(--text-3)]">
                      {t('riceConfidence')}
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      step={5}
                      value={confidenceDraft}
                      onChange={(e) => setConfidenceDraft(e.target.value)}
                      className="rm-input tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] text-[var(--text-3)]">
                      {t('riceEffort')}
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      max={1000}
                      step={0.5}
                      value={effortDraft}
                      onChange={(e) => setEffortDraft(e.target.value)}
                      className="rm-input tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] text-[var(--text-3)]">
                      {t('riceUrgency')}
                    </label>
                    <AppSelect
                      value={urgencyDraft}
                      onValueChange={setUrgencyDraft}
                      options={[1, 2, 3, 4, 5].map((n) => ({
                        value: String(n),
                        label: String(n),
                      }))}
                    />
                  </div>
                </div>
              </div>

              {projects.length > 0 ? (
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    {t('convertToTask')}
                  </label>
                  <AppSelect
                    value={selectedProjectId}
                    onValueChange={setSelectedProjectId}
                    placeholder={t('convertToTask')}
                    options={projects.map((p) => ({
                      value: String(p.id),
                      label: p.name,
                    }))}
                  />
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldOfficialResponse')}
                </label>
                <textarea
                  rows={2}
                  value={officialDraft}
                  onChange={(e) => setOfficialDraft(e.target.value)}
                  placeholder={t('fieldOfficialResponsePlaceholder')}
                  className="rm-textarea"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={savingMeta}
                    onClick={() => void handleSaveMeta()}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] whitespace-nowrap rm-hover-button disabled:opacity-50"
                  >
                    {savingMeta ? t('saving') : t('save')}
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* 最近通知记录 */}
          {notificationLogs.length > 0 ? (
            <div className="border-t border-[var(--separator)] pt-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                <Bell className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {t('notificationLogsTitle')} ({notificationLogs.length})
                </span>
              </div>
              <div className="space-y-1.5">
                {notificationLogs.slice(0, 6).map((log) => {
                  const st = notifStatusBadge(log.status)
                  return (
                    <div
                      key={log.id}
                      className="flex items-start justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-[var(--text)]">
                            {notifEventText(log.eventType)}
                          </span>
                          <span className="text-[var(--text-3)]">
                            {log.recipientLabel || log.recipientTarget}
                          </span>
                          <span
                            className={`inline-flex h-4 items-center rounded-full px-1.5 text-[10px] font-medium whitespace-nowrap ${st.cls}`}
                          >
                            {st.label}
                          </span>
                        </div>
                        {log.summary ? (
                          <p className="truncate text-[11px] text-[var(--text-3)]">
                            {log.summary}
                          </p>
                        ) : null}
                      </div>
                      <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                        {formatDateTime(log.createdAt)}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}

          {/* Merged children */}
          {mergedChildren.length > 0 ? (
            <div className="border-t border-[var(--separator)] pt-4 space-y-2">
              <h3 className="text-xs font-semibold text-[var(--text-3)]">
                {t('mergedChildrenTitle')} ({mergedChildren.length})
              </h3>
              <div className="space-y-1.5">
                {mergedChildren.map((mc) => (
                  <div
                    key={mc.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <span className="truncate text-[var(--text-2)]">
                      [{mc.code}] {mc.title}
                    </span>
                    <span className="shrink-0 text-[var(--text-3)] tabular-nums">
                      +{mc.voteCount}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Comments Discussion */}
          <div className="border-t border-[var(--separator)] pt-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
              <MessageSquare className="h-3.5 w-3.5 shrink-0" />
              <span>
                {t('comments')} ({comments.length})
              </span>
            </div>

            {loading && comments.length === 0 ? (
              <div className="space-y-2 py-2">
                <div className="h-14 rounded-xl bg-[var(--fill)]" />
                <div className="h-14 rounded-xl bg-[var(--fill)]" />
              </div>
            ) : comments.length === 0 ? (
              <p className="py-3 text-center text-xs text-[var(--text-3)]">
                {t('noCommentsYet')}
              </p>
            ) : (
              <div className="space-y-2.5">
                {comments.map((c) => {
                  const isOfficial = c.authorType === 'official'
                  return (
                    <div
                      key={c.id}
                      className={`rounded-xl px-3.5 py-2.5 space-y-1.5 ${
                        c.isInternalNote
                          ? 'bg-[var(--warning-soft)]'
                          : isOfficial
                            ? 'bg-[var(--primary-soft)]'
                            : 'bg-[var(--block-2)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <UserAvatar
                            userid={c.authorUserid}
                            name={c.authorName}
                            avatar={c.authorAvatar}
                            size="sm"
                            clickable={Boolean(c.authorUserid)}
                          />
                          <span className="truncate text-xs font-medium text-[var(--text)]">
                            {c.authorName}
                          </span>
                          {isOfficial ? (
                            <span className="inline-flex h-4 shrink-0 items-center gap-0.5 rounded-full bg-[var(--brand)] px-1.5 text-[10px] font-medium text-white whitespace-nowrap">
                              <ShieldCheck className="h-2.5 w-2.5 shrink-0" />
                              <span>{t('officialBadge')}</span>
                            </span>
                          ) : c.authorType === 'guest' ? (
                            <span className="inline-flex h-4 shrink-0 items-center rounded-full bg-[var(--fill)] px-1.5 text-[10px] text-[var(--text-3)] whitespace-nowrap">
                              {t('guestBadge')}
                            </span>
                          ) : null}
                          {c.isInternalNote ? (
                            <span className="inline-flex h-4 shrink-0 items-center gap-0.5 rounded-full bg-[var(--warning)] px-1.5 text-[10px] font-medium text-white whitespace-nowrap">
                              <Lock className="h-2.5 w-2.5 shrink-0" />
                              <span>{t('internalNoteBadge')}</span>
                            </span>
                          ) : null}
                        </div>
                        <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                          {formatDateTime(c.createdAt)}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text)]">
                        {c.body}
                      </p>
                    </div>
                  )
                })}
              </div>
            )}

            <form
              onSubmit={(e) => void handlePostComment(e)}
              className="space-y-2 pt-1"
            >
              <textarea
                rows={2}
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder={t('commentPlaceholder')}
                className="rm-textarea"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                {isAdmin ? (
                  <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-2)]">
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={commentOfficial}
                        onChange={(e) => setCommentOfficial(e.target.checked)}
                        className="accent-[var(--brand)]"
                      />
                      <span>{t('commentAsOfficial')}</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={commentInternal}
                        onChange={(e) => setCommentInternal(e.target.checked)}
                        className="accent-[var(--brand)]"
                      />
                      <span>{t('commentAsInternalNote')}</span>
                    </label>
                  </div>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={postingComment || !commentBody.trim()}
                  className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white whitespace-nowrap rm-hover-primary disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('commentSubmit')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </Drawer>
  )
}
