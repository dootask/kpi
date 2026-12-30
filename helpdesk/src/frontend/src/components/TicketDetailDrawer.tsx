import { useEffect, useState } from 'react'
import { Popover as RadixPopover } from 'radix-ui'
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock,
  ExternalLink,
  GitMerge,
  Link2,
  Lock,
  Loader2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  Unlink,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { LinkTaskModal } from '@/components/LinkTaskModal'
import { MergeTicketModal } from '@/components/MergeTicketModal'
import {
  AttachmentList,
  PriorityBadge,
  SlaBadge,
  StatusBadge,
  TruncatedTitle,
  UploadButton,
  UserChip,
} from '@/components/TicketBadges'
import {
  deleteTicketApi,
  fetchTicketDetail,
  fetchTicketTasks,
  postTicketComment,
  postTicketCsat,
  unlinkTicketTaskApi,
  updateTicketApi,
  uploadAttachment,
  useFaqApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  openDooTaskAddTask,
  openDooTaskTask,
  pickDooTaskUsers,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import { holdDrawerCapsule, overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  AuthUser,
  CannedResponse,
  EnrichedTicketTaskLink,
  FaqArticle,
  MergedTicketRef,
  QueueItem,
  Ticket,
  TicketComment,
  TicketPriority,
  TicketStatus,
  UploadedFileRef,
} from '@/lib/types'

function formatDateTime(iso?: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function TicketDetailDrawer({
  ticketId,
  user,
  queues,
  cannedResponses,
  faqs,
  onClose,
  onSelectTicket,
  onChanged,
  onDeleted,
  onFaqUsed,
}: {
  ticketId: string | null
  user: AuthUser | null
  queues: Array<QueueItem>
  cannedResponses: Array<CannedResponse>
  faqs: Array<FaqArticle>
  onClose: () => void
  onSelectTicket: (ticketId: string) => void
  onChanged: (ticket: Ticket) => void
  onDeleted: (ticketId: string) => void
  onFaqUsed?: (faqId: string) => void
}) {
  const { t } = useLocale()
  const { hosted } = useDooTask()
  const open = Boolean(ticketId)
  const { mounted, state: animState } = useAnimatedPresence(open, 200)

  const [ticket, setTicket] = useState<Ticket | null>(null)
  const [comments, setComments] = useState<Array<TicketComment>>([])
  const [mergedFrom, setMergedFrom] = useState<Array<MergedTicketRef>>([])
  const [mergedFromOpen, setMergedFromOpen] = useState(false)
  const [mergeModalOpen, setMergeModalOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [mutating, setMutating] = useState(false)

  const [replyMode, setReplyMode] = useState<'public' | 'internal'>('public')
  const [replyText, setReplyText] = useState('')
  const [replyFiles, setReplyFiles] = useState<Array<UploadedFileRef>>([])
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const [insertTab, setInsertTab] = useState<'canned' | 'faq'>('canned')
  const [faqQuery, setFaqQuery] = useState('')

  const [csatScore, setCsatScore] = useState(5)
  const [csatComment, setCsatComment] = useState('')
  const [csatSaving, setCsatSaving] = useState(false)

  const [linkedTasks, setLinkedTasks] = useState<Array<EnrichedTicketTaskLink>>(
    [],
  )
  const [loadingTasks, setLoadingTasks] = useState(false)
  const [linkModalOpen, setLinkModalOpen] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const loadLinkedTasks = async (tid: string) => {
    setLoadingTasks(true)
    try {
      const res = await fetchTicketTasks(tid)
      setLinkedTasks(res.tasks)
    } catch {
      setLinkedTasks([])
    } finally {
      setLoadingTasks(false)
    }
  }

  // Note: when ticketId becomes null, DO NOT clear `ticket` so exit animation
  // keeps frozen content visible with zero flicker!
  useEffect(() => {
    if (!ticketId) return
    let cancelled = false
    setLoading(true)
    setReplyMode('public')
    setReplyText('')
    setReplyFiles([])
    setMergedFromOpen(false)
    fetchTicketDetail(ticketId)
      .then((res) => {
        if (cancelled) return
        setTicket(res.ticket)
        setComments(res.comments)
        setMergedFrom(res.mergedFrom ?? [])
        if (user?.isAgent) {
          void loadLinkedTasks(res.ticket.id)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          void showToast('error', (err as Error).message)
          onClose()
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [ticketId, user?.isAgent])

  if (!mounted) return null

  const isAgent = Boolean(user?.isAgent)

  const runUpdate = async (
    patch: Parameters<typeof updateTicketApi>[1],
    confirmOpts?: {
      title: string
      content: string
      okType?: 'primary' | 'danger' | 'warning'
    },
  ) => {
    if (!ticket) return
    if (confirmOpts) {
      const ok = await confirmAction(confirmOpts)
      if (!ok) return
    }
    setMutating(true)
    try {
      const res = await updateTicketApi(ticket.id, patch)
      setTicket(res.ticket)
      onChanged(res.ticket)
      await showToast('success', t('saved'))
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setMutating(false)
    }
  }

  const handlePickAssignee = async () => {
    if (!ticket) return
    const picked = await pickDooTaskUsers({
      selected: ticket.assigneeId ? [ticket.assigneeId] : [],
      max: 1,
    })
    if (!picked) {
      if (!hosted && user) {
        await runUpdate(
          {
            assigneeId: user.userid,
            assigneeName: user.nickname,
            assigneeAvatar: user.avatar ?? '',
          },
          {
            title: t('detailAssignee'),
            content: t('confirmAssign', {
              no: ticket.ticketNo,
              name: user.nickname,
            }),
          },
        )
      }
      return
    }
    if (picked.length === 0) return
    const target = picked[0]
    await runUpdate(
      {
        assigneeId: target.userid,
        assigneeName: target.nickname,
        assigneeAvatar: target.avatar ?? '',
      },
      {
        title: t('detailAssignee'),
        content: t('confirmAssign', {
          no: ticket.ticketNo,
          name: target.nickname,
        }),
      },
    )
  }

  const handleDelete = async () => {
    if (!ticket) return
    const ok = await confirmAction({
      title: t('actionDelete'),
      content: t('confirmDelete', { no: ticket.ticketNo }),
      okType: 'danger',
    })
    if (!ok) return
    setMutating(true)
    try {
      await deleteTicketApi(ticket.id)
      await showToast('success', t('actionDelete'))
      onDeleted(ticket.id)
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setMutating(false)
    }
  }

  const handleConvertToTask = async () => {
    if (!ticket) return
    const lines: Array<string> = [
      `工单号：${ticket.ticketNo}`,
      `优先级：${t(`priority_${ticket.priority}`)} | 队列：${ticket.queueName}`,
      `提交人：${ticket.requesterName}${ticket.requesterEmail ? ` (${ticket.requesterEmail})` : ''}`,
      `解决 SLA 截止：${formatDateTime(ticket.resolutionDueAt)}`,
      '',
      '【工单描述】',
      ...(ticket.description || '（无详细描述）')
        .replace(/\r\n?/g, '\n')
        .split('\n'),
    ]

    const recent = comments.slice(-4)
    if (recent.length > 0) {
      lines.push('', '【沟通摘要】')
      for (const c of recent) {
        const prefix = `- [${c.visibility === 'internal' ? '内部备注' : '回复'}] ${c.authorName}: `
        const parts = (c.content || '').replace(/\r\n?/g, '\n').split('\n')
        lines.push(`${prefix}${parts[0] ?? ''}`, ...parts.slice(1))
      }
    }

    const res = await openDooTaskAddTask({
      name: `[${ticket.ticketNo}] ${ticket.title}`,
      content: lines.join('\n'),
    })
    if (res === 'unsupported') {
      await showToast('info', t('convertToTaskStandaloneHint'))
    }
  }

  const handleUploadReplyFiles = async (files: FileList) => {
    if (!ticket) return
    setUploading(true)
    try {
      const added: Array<UploadedFileRef> = []
      for (const f of Array.from(files).slice(0, 6)) {
        const res = await uploadAttachment(f, { ticketId: ticket.id })
        added.push(res.file)
      }
      setReplyFiles((prev) => [...prev, ...added].slice(0, 10))
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setUploading(false)
    }
  }

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ticket) return
    if (!replyText.trim() && replyFiles.length === 0) return
    setSending(true)
    try {
      const res = await postTicketComment(ticket.id, {
        content: replyText.trim(),
        visibility: isAgent ? replyMode : 'public',
        attachments: replyFiles,
      })
      setTicket(res.ticket)
      setComments((prev) => [...prev, res.comment])
      setReplyText('')
      setReplyFiles([])
      onChanged(res.ticket)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSending(false)
    }
  }

  const handleUnlinkTask = async (taskId: number) => {
    if (!ticket) return
    const ok = await confirmAction({
      title: t('unlinkTask'),
      content: t('confirmUnlinkTask', { no: ticket.ticketNo, taskId }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await unlinkTicketTaskApi(ticket.id, taskId)
      setLinkedTasks((prev) => prev.filter((item) => item.taskId !== taskId))
      await showToast('success', t('taskUnlinkedSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleSubmitCsat = async () => {
    if (!ticket) return
    setCsatSaving(true)
    try {
      const res = await postTicketCsat(ticket.id, {
        score: csatScore,
        comment: csatComment,
      })
      setTicket(res.ticket)
      onChanged(res.ticket)
      await showToast('success', t('csatThanks'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setCsatSaving(false)
    }
  }

  return (
    <div
      data-state={animState}
      className="fixed inset-0 z-40 flex justify-end hd-backdrop"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full md:max-w-3xl flex-col bg-[var(--block)] shadow-[var(--drawer-shadow)] hd-drawer-panel"
      >
        <div className="hd-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hd-hover-fill shrink-0"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>

          {ticket ? (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-2)] shrink-0">
                {ticket.ticketNo}
              </span>
              <TruncatedTitle
                title={ticket.title}
                className="text-sm font-semibold text-[var(--text)]"
              />
            </div>
          ) : (
            <span className="text-sm text-[var(--text-2)]">{t('loading')}</span>
          )}
        </div>

        {loading && !ticket ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
          </div>
        ) : ticket ? (
          <div className="flex-1 overflow-y-auto px-4 py-4 md:px-5 space-y-4 hd-safe-bottom">
            {ticket.mergedIntoId && ticket.mergedIntoCode && (
              <button
                type="button"
                onClick={() => onSelectTicket(ticket.mergedIntoId!)}
                className="flex w-full items-center justify-between gap-2 rounded-xl bg-[var(--info-soft)] px-4 py-3 text-left text-xs font-medium text-[var(--info-text)] transition-opacity hover:opacity-90"
              >
                <span className="flex items-center gap-2">
                  <GitMerge className="h-4 w-4 shrink-0" />
                  <span>
                    {t('mergedIntoBanner', { code: ticket.mergedIntoCode })}
                  </span>
                </span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}

            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--block-2)] p-3.5">
              <StatusBadge status={ticket.status} />
              <PriorityBadge priority={ticket.priority} />
              <SlaBadge sla={ticket.slaStatus} />

              {isAgent && mergedFrom.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMergedFromOpen((v) => !v)}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-2)] hd-hover-fill"
                >
                  <GitMerge className="h-3 w-3" />
                  <span>{t('mergedFromCount', { n: mergedFrom.length })}</span>
                  <ChevronDown
                    className={`h-3 w-3 transition-transform ${mergedFromOpen ? 'rotate-180' : ''}`}
                  />
                </button>
              )}

              <div className="ml-auto flex flex-wrap items-center gap-2">
                {isAgent &&
                  !ticket.mergedIntoId &&
                  ticket.status !== 'closed' && (
                    <button
                      type="button"
                      onClick={() => setMergeModalOpen(true)}
                      className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
                    >
                      <GitMerge className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('mergeTicket')}</span>
                    </button>
                  )}

                {isAgent && (
                  <button
                    type="button"
                    onClick={() => void handleConvertToTask()}
                    className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)] whitespace-nowrap shrink-0"
                  >
                    <ClipboardList className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">
                      {t('convertToTask')}
                    </span>
                    <span className="sm:hidden">转任务</span>
                  </button>
                )}

                {isAgent &&
                  ticket.status !== 'resolved' &&
                  ticket.status !== 'closed' && (
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() =>
                        void runUpdate(
                          { status: 'resolved' },
                          {
                            title: t('actionResolve'),
                            content: t('confirmResolve', {
                              no: ticket.ticketNo,
                            }),
                          },
                        )
                      }
                      className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hd-hover-primary disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('actionResolve')}</span>
                    </button>
                  )}

                {isAgent && ticket.status !== 'closed' && (
                  <button
                    type="button"
                    disabled={mutating}
                    onClick={() =>
                      void runUpdate(
                        { status: 'closed' },
                        {
                          title: t('actionClose'),
                          content: t('confirmClose', { no: ticket.ticketNo }),
                          okType: 'warning',
                        },
                      )
                    }
                    className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
                  >
                    <XCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('actionClose')}</span>
                  </button>
                )}

                {isAgent &&
                  (ticket.status === 'resolved' ||
                    ticket.status === 'closed') && (
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() =>
                        void runUpdate(
                          { status: 'in_progress' },
                          {
                            title: t('actionReopen'),
                            content: t('confirmReopen', {
                              no: ticket.ticketNo,
                            }),
                          },
                        )
                      }
                      className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('actionReopen')}</span>
                    </button>
                  )}

                {isAgent && (
                  <button
                    type="button"
                    disabled={mutating}
                    onClick={() => void handleDelete()}
                    title={t('actionDelete')}
                    className="inline-flex h-9 w-9 md:h-8 md:w-8 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)] shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {isAgent && mergedFromOpen && mergedFrom.length > 0 && (
                <div className="w-full pt-2 mt-1 border-t border-[var(--separator)] flex flex-wrap gap-1.5">
                  {mergedFrom.map((mf) => (
                    <button
                      key={mf.id}
                      type="button"
                      onClick={() => onSelectTicket(mf.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text)] hd-hover-fill"
                    >
                      <span className="font-mono font-semibold text-[var(--text-2)]">
                        {mf.code}
                      </span>
                      <span className="max-w-[200px] truncate">{mf.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-xl bg-[var(--block-2)] p-4 sm:grid-cols-2">
              <div className="space-y-1 min-w-0">
                <span className="text-xs text-[var(--text-3)]">
                  {t('detailRequester')}
                </span>
                <div className="flex min-h-10 md:min-h-8 items-center gap-2 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-2.5 py-1">
                  <UserChip
                    userid={ticket.requesterId}
                    name={ticket.requesterName}
                    avatar={ticket.requesterAvatar}
                  />
                  {ticket.requesterEmail && (
                    <span className="truncate text-xs text-[var(--text-3)]">
                      {ticket.requesterEmail}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1 min-w-0">
                <span className="text-xs text-[var(--text-3)]">
                  {t('detailAssignee')}
                </span>
                <div className="flex min-h-10 md:min-h-8 flex-wrap items-center justify-between gap-2 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-2.5 py-1">
                  <div className="flex min-w-0 items-center">
                    {ticket.assigneeId ? (
                      <UserChip
                        userid={ticket.assigneeId}
                        name={ticket.assigneeName}
                        avatar={ticket.assigneeAvatar}
                      />
                    ) : (
                      <span className="text-xs text-[var(--text-3)]">
                        {t('unassigned')}
                      </span>
                    )}
                  </div>
                  {isAgent && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handlePickAssignee()}
                        className="inline-flex h-7 md:h-6 items-center gap-1 rounded-md bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
                      >
                        <UserPlus className="h-3 w-3 shrink-0" />
                        <span>{t('pickAgent')}</span>
                      </button>
                      {user && ticket.assigneeId !== user.userid && (
                        <button
                          type="button"
                          onClick={() =>
                            void runUpdate(
                              {
                                assigneeId: user.userid,
                                assigneeName: user.nickname,
                                assigneeAvatar: user.avatar ?? '',
                              },
                              {
                                title: t('claimTicket'),
                                content: t('confirmAssign', {
                                  no: ticket.ticketNo,
                                  name: user.nickname,
                                }),
                              },
                            )
                          }
                          className="inline-flex h-7 md:h-6 items-center rounded-md bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] whitespace-nowrap shrink-0"
                        >
                          {t('claimTicket')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {isAgent && (
                <>
                  <div className="space-y-1">
                    <span className="text-xs text-[var(--text-3)]">
                      {t('colStatus')}
                    </span>
                    <AppSelect
                      value={ticket.status}
                      disabled={mutating}
                      className="w-full"
                      onValueChange={(v) => {
                        const next = v as TicketStatus
                        if (next === ticket.status) return
                        void runUpdate(
                          { status: next },
                          {
                            title: t('colStatus'),
                            content: t('confirmStatusChange', {
                              no: ticket.ticketNo,
                              status: t(`status_${next}`),
                            }),
                          },
                        )
                      }}
                      options={[
                        { value: 'open', label: t('status_open') },
                        { value: 'in_progress', label: t('status_in_progress') },
                        {
                          value: 'pending_customer',
                          label: t('status_pending_customer'),
                        },
                        { value: 'resolved', label: t('status_resolved') },
                        { value: 'closed', label: t('status_closed') },
                      ]}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-xs text-[var(--text-3)]">
                        {t('colPriority')}
                      </span>
                      <AppSelect
                        value={ticket.priority}
                        disabled={mutating}
                        className="w-full"
                        onValueChange={(v) =>
                          void runUpdate({ priority: v as TicketPriority })
                        }
                        options={[
                          { value: 'urgent', label: t('priority_urgent') },
                          { value: 'high', label: t('priority_high') },
                          { value: 'normal', label: t('priority_normal') },
                          { value: 'low', label: t('priority_low') },
                        ]}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-xs text-[var(--text-3)]">
                        {t('colQueue')}
                      </span>
                      <AppSelect
                        value={ticket.queueId}
                        disabled={mutating}
                        className="w-full"
                        onValueChange={(v) => void runUpdate({ queueId: v })}
                        options={queues.map((q) => ({
                          value: q.id,
                          label: q.name,
                          dotColor: q.color,
                        }))}
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="sm:col-span-2 grid grid-cols-1 gap-2 sm:grid-cols-2 pt-2 border-t border-[var(--separator)] text-xs text-[var(--text-2)]">
                <div>
                  <span className="text-[var(--text-3)]">
                    {t('slaFirstResponse')}：
                  </span>
                  {ticket.firstRespondedAt
                    ? `${t('slaCompleted')} (${formatDateTime(ticket.firstRespondedAt)})`
                    : formatDateTime(ticket.firstResponseDueAt)}
                </div>
                <div>
                  <span className="text-[var(--text-3)]">
                    {t('slaResolution')}：
                  </span>
                  {ticket.resolvedAt
                    ? `${t('slaCompleted')} (${formatDateTime(ticket.resolvedAt)})`
                    : formatDateTime(ticket.resolutionDueAt)}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-3">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {ticket.title}
              </h3>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-2)]">
                {ticket.description || '（无详细描述）'}
              </p>
              <AttachmentList attachments={ticket.attachments} />
            </div>

            {isAgent && (
              <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Link2 className="h-4 w-4 text-[var(--primary-text)]" />
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {t('linkedTasksTitle')} ({linkedTasks.length})
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={loadingTasks}
                      onClick={() => void loadLinkedTasks(ticket.id)}
                      title={t('refreshTasks')}
                      className="inline-flex h-9 w-9 md:h-8 md:w-8 items-center justify-center rounded-lg bg-[var(--fill-button)] text-[var(--text-2)] hd-hover-fill shrink-0"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${loadingTasks ? 'animate-spin' : ''}`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLinkModalOpen(true)}
                      className="inline-flex h-9 md:h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] whitespace-nowrap shrink-0"
                    >
                      <Link2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('linkExistingTask')}</span>
                    </button>
                  </div>
                </div>

                {linkedTasks.length === 0 ? (
                  <p className="py-2 text-xs text-[var(--text-3)]">
                    {t('noLinkedTasks')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {linkedTasks.map((lt) => (
                      <div
                        key={lt.id}
                        onClick={() => {
                          if (lt.accessible) void openDooTaskTask(lt.taskId)
                        }}
                        className={`flex items-start justify-between gap-3 rounded-xl bg-[var(--fill)] p-3 transition-colors ${
                          lt.accessible
                            ? 'cursor-pointer hd-hover-fill'
                            : 'opacity-75'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-[var(--text-2)]">
                              #{lt.taskId}
                            </span>
                            <span className="truncate text-sm font-medium text-[var(--text)]">
                              {lt.taskTitle || `任务 #${lt.taskId}`}
                            </span>
                            {lt.accessible && (
                              <ExternalLink className="h-3 w-3 text-[var(--text-3)] shrink-0" />
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {!lt.accessible ? (
                              <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-3)]">
                                {t('taskInaccessible')}
                              </span>
                            ) : lt.completed ? (
                              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                                <CheckCircle2 className="h-3 w-3 shrink-0" />
                                {t('taskCompleted')}
                              </span>
                            ) : (
                              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                                <Clock className="h-3 w-3 shrink-0" />
                                {lt.flowItemName || t('taskInProgress')}
                              </span>
                            )}

                            {(lt.projectName || lt.columnName) && (
                              <span className="text-[11px] text-[var(--text-3)]">
                                {[lt.projectName, lt.columnName]
                                  .filter(Boolean)
                                  .join(' / ')}
                              </span>
                            )}

                            {lt.assignees.length > 0 && (
                              <div className="flex items-center gap-1">
                                {lt.assignees.slice(0, 3).map((a) => (
                                  <UserChip
                                    key={a.userid}
                                    userid={a.userid}
                                    name={a.nickname}
                                    avatar={a.avatar}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleUnlinkTask(lt.taskId)
                          }}
                          title={t('unlinkTask')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:text-[var(--danger-text)] shrink-0"
                        >
                          <Unlink className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(ticket.status === 'resolved' || ticket.status === 'closed') && (
              <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[var(--text)]">
                    {t('csatTitle')}
                  </span>
                  {ticket.csatScore !== null && (
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          className={`h-4 w-4 ${
                            n <= (ticket.csatScore ?? 0)
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-[var(--text-4)]'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {ticket.csatScore !== null ? (
                  <p className="text-xs text-[var(--text-2)]">
                    {ticket.csatComment || t('csatThanks')}
                  </p>
                ) : (
                  !isAgent && (
                    <div className="space-y-2.5">
                      <p className="text-xs text-[var(--text-2)]">
                        {t('csatPrompt')}
                      </p>
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setCsatScore(n)}
                            className="p-1"
                          >
                            <Star
                              className={`h-6 w-6 ${
                                n <= csatScore
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-[var(--text-4)]'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                      <textarea
                        value={csatComment}
                        onChange={(e) => setCsatComment(e.target.value)}
                        placeholder={t('csatCommentPlaceholder')}
                        rows={2}
                        className="hd-textarea"
                      />
                      <button
                        type="button"
                        disabled={csatSaving}
                        onClick={() => void handleSubmitCsat()}
                        className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary whitespace-nowrap shrink-0"
                      >
                        {csatSaving && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        <span>{t('csatSubmit')}</span>
                      </button>
                    </div>
                  )
                )}
              </div>
            )}

            <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {t('timelineTitle')} ({comments.length})
                </h3>
              </div>

              {comments.length === 0 ? (
                <p className="py-4 text-center text-xs text-[var(--text-3)]">
                  {t('noComments')}
                </p>
              ) : (
                <div className="space-y-3">
                  {comments.map((c) => {
                    const isInternal = c.visibility === 'internal'
                    return (
                      <div
                        key={c.id}
                        className={`rounded-xl p-3.5 space-y-2 ${
                          isInternal ? 'hd-note-amber' : 'bg-[var(--fill)]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <UserChip
                              userid={c.authorId}
                              name={c.authorName}
                              avatar={c.authorAvatar}
                            />
                            {isInternal && (
                              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium">
                                <Lock className="h-3 w-3 shrink-0" />
                                {t('internalNoteBadge')}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] tabular-nums opacity-70">
                            {formatDateTime(c.createdAt)}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap text-sm leading-relaxed">
                          {c.content}
                        </p>
                        <AttachmentList attachments={c.attachments} />
                      </div>
                    )
                  })}
                </div>
              )}

              {ticket.status !== 'closed' && (
                <form
                  onSubmit={(e) => void handleSendReply(e)}
                  className="pt-3 border-t border-[var(--separator)] space-y-2.5"
                >
                  {isAgent && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
                        <button
                          type="button"
                          onClick={() => setReplyMode('public')}
                          className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                            replyMode === 'public'
                              ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                              : 'text-[var(--text-2)]'
                          }`}
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          {t('publicReplyTab')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplyMode('internal')}
                          className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                            replyMode === 'internal'
                              ? 'bg-amber-500 text-white'
                              : 'text-[var(--text-2)]'
                          }`}
                        >
                          <Lock className="h-3.5 w-3.5" />
                          {t('internalNoteTab')}
                        </button>
                      </div>

                      {(cannedResponses.length > 0 || faqs.length > 0) && (
                        <RadixPopover.Root>
                          <RadixPopover.Trigger asChild>
                            <button
                              type="button"
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs text-[var(--text)] hd-hover-fill"
                            >
                              <Sparkles className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                              <span>{t('cannedInsert')} / FAQ</span>
                            </button>
                          </RadixPopover.Trigger>
                          <RadixPopover.Portal>
                            <RadixPopover.Content
                              align="end"
                              sideOffset={6}
                              collisionPadding={overlayCollisionPadding()}
                              className="z-50 w-80 overflow-hidden rounded-xl bg-[var(--overlay)] shadow-[var(--overlay-shadow)]"
                            >
                              <div className="flex items-center gap-1 border-b border-[var(--separator)] p-1.5">
                                <button
                                  type="button"
                                  onClick={() => setInsertTab('canned')}
                                  className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                                    insertTab === 'canned'
                                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                      : 'text-[var(--text-2)] hd-hover-fill'
                                  }`}
                                >
                                  {t('cannedInsert')} ({cannedResponses.length})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInsertTab('faq')}
                                  className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                                    insertTab === 'faq'
                                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                      : 'text-[var(--text-2)] hd-hover-fill'
                                  }`}
                                >
                                  <BookOpen className="h-3 w-3" />
                                  {t('faqTabLabel')} ({faqs.length})
                                </button>
                              </div>

                              {insertTab === 'faq' && (
                                <div className="p-2 border-b border-[var(--separator)]">
                                  <div className="relative">
                                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                                    <input
                                      type="text"
                                      value={faqQuery}
                                      onChange={(e) =>
                                        setFaqQuery(e.target.value)
                                      }
                                      placeholder={t('faqSearchPlaceholder')}
                                      className="hd-input with-icon h-8 text-xs"
                                    />
                                  </div>
                                </div>
                              )}

                              <div className="max-h-64 overflow-y-auto p-1.5">
                                {insertTab === 'canned'
                                  ? cannedResponses.map((cr) => (
                                      <button
                                        key={cr.id}
                                        type="button"
                                        onClick={() =>
                                          setReplyText((prev) =>
                                            prev
                                              ? `${prev}\n${cr.content}`
                                              : cr.content,
                                          )
                                        }
                                        className="w-full rounded-lg px-2.5 py-2 text-left hd-hover-fill"
                                      >
                                        <div className="text-xs font-medium text-[var(--text)]">
                                          {cr.title}
                                        </div>
                                        <div className="line-clamp-2 text-[11px] text-[var(--text-3)]">
                                          {cr.content}
                                        </div>
                                      </button>
                                    ))
                                  : faqs
                                      .filter((f) => {
                                        const q = faqQuery.trim().toLowerCase()
                                        if (!q) return true
                                        return (
                                          f.title.toLowerCase().includes(q) ||
                                          f.keywords
                                            .toLowerCase()
                                            .includes(q) ||
                                          f.content.toLowerCase().includes(q)
                                        )
                                      })
                                      .map((f) => (
                                        <button
                                          key={f.id}
                                          type="button"
                                          onClick={() => {
                                            const snippet = `【${f.title}】\n${f.content}`
                                            setReplyText((prev) =>
                                              prev
                                                ? `${prev}\n\n${snippet}`
                                                : snippet,
                                            )
                                            void useFaqApi(f.id)
                                              .then(() => onFaqUsed?.(f.id))
                                              .catch(() => {})
                                          }}
                                          className="w-full rounded-lg px-2.5 py-2 text-left hd-hover-fill"
                                        >
                                          <div className="text-xs font-medium text-[var(--text)]">
                                            {f.title}
                                          </div>
                                          <div className="line-clamp-2 text-[11px] text-[var(--text-3)]">
                                            {f.content}
                                          </div>
                                        </button>
                                      ))}
                              </div>
                            </RadixPopover.Content>
                          </RadixPopover.Portal>
                        </RadixPopover.Root>
                      )}
                    </div>
                  )}

                  {isAgent && (
                    <p className="text-[11px] text-[var(--text-3)]">
                      {replyMode === 'internal'
                        ? t('internalNoteHint')
                        : t('publicReplyHint')}
                    </p>
                  )}

                  <textarea
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    rows={3}
                    placeholder={
                      replyMode === 'internal'
                        ? t('replyPlaceholderInternal')
                        : t('replyPlaceholderPublic')
                    }
                    className={`hd-textarea ${
                      replyMode === 'internal'
                        ? 'border-amber-400/50 bg-amber-50/40 dark:bg-amber-950/20'
                        : ''
                    }`}
                  />

                  <AttachmentList
                    attachments={replyFiles}
                    onRemove={(id) =>
                      setReplyFiles((prev) => prev.filter((f) => f.id !== id))
                    }
                  />

                  <div className="flex items-center justify-between gap-2">
                    <UploadButton
                      uploading={uploading}
                      onSelectFiles={(fl) => void handleUploadReplyFiles(fl)}
                    />
                    <button
                      type="submit"
                      disabled={
                        sending ||
                        uploading ||
                        (!replyText.trim() && replyFiles.length === 0)
                      }
                      className={`inline-flex h-10 md:h-8 min-w-[96px] items-center justify-center gap-1.5 rounded-lg px-4 text-sm md:text-[13px] font-medium text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                        replyMode === 'internal'
                          ? 'bg-amber-600 hover:bg-amber-700'
                          : 'bg-[var(--brand)] hd-hover-primary'
                      }`}
                    >
                      {sending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {sending
                          ? t('sending')
                          : replyMode === 'internal'
                            ? t('sendNote')
                            : t('sendReply')}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {ticket && (
        <>
          <LinkTaskModal
            open={linkModalOpen}
            ticketId={ticket.id}
            linkedTaskIds={linkedTasks.map((lt) => lt.taskId)}
            onClose={() => setLinkModalOpen(false)}
            onLinked={() => {
              void loadLinkedTasks(ticket.id)
              void fetchTicketDetail(ticket.id).then((res) => {
                setTicket(res.ticket)
                setComments(res.comments)
                setMergedFrom(res.mergedFrom ?? [])
              })
            }}
          />
          <MergeTicketModal
            open={mergeModalOpen}
            sourceTicket={ticket}
            onClose={() => setMergeModalOpen(false)}
            onMerged={(updatedSource) => {
              setTicket(updatedSource)
              onChanged(updatedSource)
              void fetchTicketDetail(updatedSource.id).then((res) => {
                setTicket(res.ticket)
                setComments(res.comments)
                setMergedFrom(res.mergedFrom ?? [])
              })
            }}
          />
        </>
      )}
    </div>
  )
}
