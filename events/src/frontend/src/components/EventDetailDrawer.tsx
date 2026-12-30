import { useCallback, useEffect, useState } from 'react'
import {
  Award,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  MapPin,
  Monitor,
  Plus,
  QrCode,
  ScanLine,
  Send,
  Share2,
  Star,
  Ticket,
  Trash2,
  UserCheck,
  UserX,
  XCircle,
} from 'lucide-react'
import { CustomFieldsInput } from '@/components/CustomFieldsInput'
import { Drawer } from '@/components/Drawer'
import {
  EventStatusBadge,
  EventTypeBadge,
  RegStatusBadge,
  VisibilityBadge,
} from '@/components/EventBadges'
import { UserAvatar } from '@/components/UserAvatar'
import {
  approveRegistration,
  cancelMyRegistration,
  cancelRegistration,
  checkinTicket,
  deleteEvent,
  downloadEventCsv,
  downloadEventXls,
  fetchEventDetail,
  registerInternal,
  rejectRegistration,
  sendEventReminder,
  undoCheckin,
} from '@/lib/api'
import { confirmAction, showToast, useResolvedUsers } from '@/lib/dootask'
import { buildCertificateUrl, buildWallUrl } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type {
  AuthUser,
  CompanionInput,
  EventRecord,
  EventStats,
  FeedbackRecord,
  FeedbackSummary,
  LotteryDrawRecord,
  RegistrationRecord,
  ReminderLogRecord,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { formatEventTimeRange, formatTimestamp } from '@/lib/utils'

interface EventDetailDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  eventId: string | null
  highlightSessionId?: string | null
  highlightRegId?: string | null
  currentUser: AuthUser | null
  onEdit: (ev: EventRecord) => void
  onShare: (ev: EventRecord) => void
  onOpenCheckin: (ev: EventRecord) => void
  onOpenTicket: (reg: RegistrationRecord, ev: EventRecord) => void
  onMutated: () => void
}

export function EventDetailDrawer({
  open,
  onOpenChange,
  eventId,
  highlightSessionId = null,
  highlightRegId = null,
  currentUser,
  onEdit,
  onShare,
  onOpenCheckin,
  onOpenTicket,
  onMutated,
}: EventDetailDrawerProps) {
  const { t, locale } = useLocale()
  const [detail, setDetail] = useState<{
    event: EventRecord
    stats: EventStats
    registrations: Array<RegistrationRecord>
    feedbackSummary: FeedbackSummary
    feedbacks: Array<FeedbackRecord>
    reminderLogs: Array<ReminderLogRecord>
    lotteryDraws: Array<LotteryDrawRecord>
    canManage: boolean
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [regFilter, setRegFilter] = useState<string>('all')
  const [submittingEnroll, setSubmittingEnroll] = useState(false)
  const [sendingReminder, setSendingReminder] = useState(false)
  const [enrollPhone, setEnrollPhone] = useState('')
  const [enrollDept, setEnrollDept] = useState('')
  const [enrollNotes, setEnrollNotes] = useState('')
  const [enrollTicketTypeId, setEnrollTicketTypeId] = useState('')
  const [enrollSessionIds, setEnrollSessionIds] = useState<Array<string>>([])
  const [enrollCompanions, setEnrollCompanions] = useState<
    Array<CompanionInput>
  >([])
  const [enrollAnswers, setEnrollAnswers] = useState<Record<string, string>>({})

  const frozenDetail = useFrozenSnapshot(detail, open)

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await fetchEventDetail(id)
      setDetail(res)
      const activeTts = (res.event.ticketTypes ?? []).filter((x) => x.isActive)
      if (activeTts.length > 0) {
        setEnrollTicketTypeId((prev) =>
          activeTts.some((x) => x.id === prev) ? prev : activeTts[0].id,
        )
      } else {
        setEnrollTicketTypeId('')
      }
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : '加载失败',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open && eventId) {
      setRegFilter('all')
      setEnrollAnswers({})
      setEnrollNotes('')
      setEnrollSessionIds([])
      setEnrollCompanions([])
      void loadDetail(eventId)
    }
  }, [open, eventId, loadDetail])

  // Smoothly scroll highlighted deep-link target (session or registration) into view once loaded
  useEffect(() => {
    if (!open || !detail || (!highlightSessionId && !highlightRegId)) return
    const raf = window.requestAnimationFrame(() => {
      const selector = highlightSessionId
        ? `[data-session-id="${CSS.escape(highlightSessionId)}"]`
        : highlightRegId
          ? `[data-reg-id="${CSS.escape(highlightRegId)}"]`
          : ''
      if (!selector) return
      const el = document.querySelector(selector)
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    })
    return () => window.cancelAnimationFrame(raf)
  }, [open, detail, highlightSessionId, highlightRegId])

  const ev = frozenDetail?.event ?? null
  const stats = frozenDetail?.stats ?? ev?.stats ?? null
  const regs = frozenDetail?.registrations ?? []
  const fbSummary = frozenDetail?.feedbackSummary ?? ev?.feedbackSummary ?? null
  const feedbacks = frozenDetail?.feedbacks ?? []
  const reminderLogs = frozenDetail?.reminderLogs ?? []
  const canManage = frozenDetail?.canManage ?? false

  const userOf = useResolvedUsers(
    ev && ev.organizerUserid > 0 ? [ev.organizerUserid] : [],
  )
  const organizer = ev
    ? (() => {
        const resolved =
          ev.organizerUserid > 0 ? userOf(ev.organizerUserid) : null
        return {
          name:
            resolved && !resolved.nickname.startsWith('#')
              ? resolved.nickname
              : ev.organizerName || '—',
          avatar: resolved?.avatar || ev.organizerAvatar || '',
        }
      })()
    : { name: '', avatar: '' }

  const filteredRegs = regs.filter((r) => {
    if (regFilter === 'all') return true
    if (regFilter === 'checked_in') return r.checkedIn
    return r.status === regFilter
  })

  function toggleSessionId(sid: string) {
    setEnrollSessionIds((prev) =>
      prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid],
    )
  }

  function addCompanionRow() {
    if (enrollCompanions.length >= 4) return
    setEnrollCompanions((prev) => [
      ...prev,
      { name: '', phone: '', company: '', ticketTypeId: enrollTicketTypeId },
    ])
  }

  async function handleInternalEnroll(e: React.FormEvent) {
    e.preventDefault()
    if (!ev) return
    setSubmittingEnroll(true)
    try {
      const cleanedCompanions = enrollCompanions
        .map((c) => ({
          ...c,
          name: c.name.trim(),
          phone: c.phone?.trim() ?? '',
          company: c.company?.trim() ?? '',
        }))
        .filter((c) => c.name !== '')

      const res = await registerInternal(ev.id, {
        name: currentUser?.nickname,
        email: currentUser?.email,
        phone: enrollPhone.trim(),
        department: enrollDept.trim(),
        notes: enrollNotes.trim(),
        answers: enrollAnswers,
        ticketTypeId: enrollTicketTypeId || undefined,
        sessionIds: enrollSessionIds,
        companions: cleanedCompanions,
      })
      const st = res.registration.status
      const totalCnt = res.registrations?.length ?? 1
      void showToast(
        'success',
        st === 'waitlisted'
          ? t('waitlistRank', { n: res.registration.waitlistPosition })
          : st === 'pending'
            ? t('pendingConfirmTitle')
            : locale === 'zh'
              ? totalCnt > 1
                ? `成功为本人及 ${totalCnt - 1} 位同行人报名（组号 ${res.groupCode}）`
                : '报名成功，电子门票已生成'
              : totalCnt > 1
                ? `Registered ${totalCnt} attendees (${res.groupCode})`
                : 'Registered! E-ticket issued',
      )
      setEnrollCompanions([])
      await loadDetail(ev.id)
      onMutated()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : '报名失败',
      )
    } finally {
      setSubmittingEnroll(false)
    }
  }

  async function handleCancelSelf() {
    if (!ev) return
    const ok = await confirmAction({
      title: t('ticketSelfCancelConfirmTitle'),
      content: t('ticketSelfCancelConfirmDesc'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await cancelMyRegistration(ev.id)
      void showToast(
        'success',
        res.promotedCount > 0
          ? t('promotedNotice', { n: res.promotedCount })
          : locale === 'zh'
            ? '已取消报名'
            : 'Registration cancelled',
      )
      await loadDetail(ev.id)
      onMutated()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '取消失败')
    }
  }

  async function handleSendReminderNow() {
    if (!ev || sendingReminder) return
    setSendingReminder(true)
    try {
      const res = await sendEventReminder(ev.id)
      setDetail((prev) =>
        prev ? { ...prev, reminderLogs: res.logs } : prev,
      )
      void showToast(
        res.log.status === 'sent' ? 'success' : 'info',
        res.log.status === 'sent'
          ? locale === 'zh'
            ? '会前提醒已成功推送至通知群'
            : 'Pre-event reminder sent to group'
          : res.log.errorDetail ||
              (locale === 'zh'
                ? '已记录本次会前提醒（当前环境降级保存）'
                : 'Reminder logged (degraded mode)'),
      )
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '发送失败')
    } finally {
      setSendingReminder(false)
    }
  }

  async function handleDelete() {
    if (!ev) return
    const ok = await confirmAction({
      title: t('confirmDeleteEventTitle'),
      content: t('confirmDeleteEventDesc', { title: ev.title }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteEvent(ev.id)
      void showToast('success', locale === 'zh' ? '活动已删除' : 'Event deleted')
      onOpenChange(false)
      onMutated()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  async function handleRegAction(
    reg: RegistrationRecord,
    action: 'approve' | 'reject' | 'cancel' | 'checkin' | 'undo',
  ) {
    if (!ev) return
    if (action === 'cancel') {
      const ok = await confirmAction({
        title: t('confirmCancelRegTitle'),
        content: t('confirmCancelRegDesc', { name: reg.name }),
        okType: 'danger',
      })
      if (!ok) return
    }
    if (action === 'undo') {
      const ok = await confirmAction({
        title: t('confirmUndoCheckinTitle'),
        content: t('confirmUndoCheckinDesc', { name: reg.name }),
        okType: 'warning',
      })
      if (!ok) return
    }
    try {
      if (action === 'approve') {
        await approveRegistration(ev.id, reg.id)
        void showToast(
          'success',
          locale === 'zh' ? '已审核通过并生成门票' : 'Approved',
        )
      } else if (action === 'reject') {
        const res = await rejectRegistration(ev.id, reg.id)
        void showToast(
          'success',
          res.promotedCount > 0
            ? t('promotedNotice', { n: res.promotedCount })
            : locale === 'zh'
              ? '已拒绝报名'
              : 'Rejected',
        )
      } else if (action === 'cancel') {
        const res = await cancelRegistration(ev.id, reg.id)
        void showToast(
          'success',
          res.promotedCount > 0
            ? t('promotedNotice', { n: res.promotedCount })
            : locale === 'zh'
              ? '已取消报名'
              : 'Cancelled',
        )
      } else if (action === 'checkin') {
        await checkinTicket({ eventId: ev.id, registrationId: reg.id })
        void showToast('success', `${reg.name} · ${t('checkinSuccessTitle')}`)
      } else if (action === 'undo') {
        await undoCheckin(ev.id, reg.id)
        void showToast(
          'success',
          locale === 'zh' ? '已撤销签到' : 'Check-in undone',
        )
      }
      await loadDetail(ev.id)
      onMutated()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '操作失败')
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const wallUrl = ev ? buildWallUrl(origin, ev.slug, ev.wallKey) : ''
  const myReg = ev?.myRegistration ?? null
  const isClosed = ev?.status === 'ended' || ev?.status === 'cancelled'
  const isFull = Boolean(
    ev && stats && stats.remainingSpots === 0 && (ev.capacity > 0 || (ev.ticketTypes?.length ?? 0) > 0),
  )
  const ticketTypes = ev?.ticketTypes ?? []
  const sessions = ev?.sessions ?? []
  const sessionTitleMap = new Map(sessions.map((s) => [s.id, s.title]))

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={ev?.title ?? t('detailOverview')}
      description={
        ev ? formatEventTimeRange(ev.startTime, ev.endTime, locale) : undefined
      }
      sizeClassName="md:max-w-[740px]"
      footer={
        ev ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {canManage && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-soft)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t('deleteEvent')}</span>
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {wallUrl && ev.status !== 'draft' && (
                <a
                  href={wallUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
                >
                  <Monitor className="h-3.5 w-3.5" />
                  <span>{t('welcomeWallBtn')}</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => onShare(ev)}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>{t('shareEvent')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false)
                  onOpenCheckin(ev)
                }}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
              >
                <ScanLine className="h-3.5 w-3.5" />
                <span>{t('checkinDesk')}</span>
              </button>
              {canManage && (
                <button
                  type="button"
                  onClick={() => onEdit(ev)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors ev-hover-primary"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>{t('editEvent')}</span>
                </button>
              )}
            </div>
          </div>
        ) : undefined
      }
    >
      {!ev && loading ? (
        <div className="space-y-4">
          <div className="h-24 animate-pulse rounded-xl bg-[var(--fill)]" />
          <div className="h-32 animate-pulse rounded-xl bg-[var(--fill)]" />
        </div>
      ) : ev ? (
        <div className="space-y-5">
          {/* 顶部活动摘要块 */}
          <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <EventStatusBadge status={ev.status} />
              <EventTypeBadge eventType={ev.eventType} />
              <VisibilityBadge visibility={ev.visibility} />
              {fbSummary && fbSummary.count > 0 && (
                <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)] tabular-nums">
                  <Star className="h-3 w-3 fill-current" />
                  <span>
                    {fbSummary.averageRating.toFixed(1)} ({fbSummary.count})
                  </span>
                </span>
              )}
            </div>

            {ev.description && (
              <p className="text-[13px] leading-relaxed text-[var(--text-2)]">
                {ev.description}
              </p>
            )}

            <div className="grid grid-cols-1 gap-2 pt-1 text-xs text-[var(--text-2)] sm:grid-cols-2">
              <div className="flex items-center gap-2">
                <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                <span>
                  {formatEventTimeRange(ev.startTime, ev.endTime, locale)}
                </span>
              </div>
              {ev.location && (
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                  <span className="truncate">{ev.location}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <UserAvatar
                  name={organizer.name}
                  avatar={organizer.avatar}
                  userid={ev.organizerUserid}
                  size="picker"
                  clickable
                />
                <span>
                  {t('fieldOrganizer')}：{organizer.name}
                </span>
              </div>
              {ev.onlineUrl && (
                <a
                  href={ev.onlineUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[var(--info-text)] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{ev.onlineUrl}</span>
                </a>
              )}
            </div>

            {/* 实时名额与签到统计条 */}
            {stats && (
              <div className="grid grid-cols-4 gap-2 border-t border-[var(--separator)] pt-3">
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('checkinTotalApproved')}
                  </div>
                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text)]">
                    {stats.approved}
                    {ev.capacity > 0 && ticketTypes.length === 0 && (
                      <span className="text-xs font-normal text-[var(--text-3)]">
                        /{ev.capacity}
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('checkinWaitlisted')}
                  </div>
                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--warning-text)]">
                    {stats.waitlisted}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('checkinCheckedIn')}
                  </div>
                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--primary-text)]">
                    {stats.checkedIn}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('checkinRateLabel')}
                  </div>
                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text)]">
                    {stats.checkinRate}%
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 票种与分会场概览 */}
          {(ticketTypes.length > 0 || sessions.length > 0) && (
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              {ticketTypes.length > 0 && (
                <div className="space-y-2">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Ticket className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    <span>{t('ticketTypesTitle')}</span>
                  </h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {ticketTypes.map((tt) => (
                      <div
                        key={tt.id}
                        className="rounded-xl bg-[var(--block-2)] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: tt.color }}
                            />
                            <span className="truncate text-xs font-semibold text-[var(--text)]">
                              {tt.name}
                            </span>
                          </span>
                          <span className="shrink-0 text-[11px] font-medium text-[var(--primary-text)]">
                            {tt.priceLabel}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-3)] tabular-nums">
                          <span>
                            {tt.capacity > 0
                              ? `${tt.approvedCount}/${tt.capacity}`
                              : `${tt.approvedCount} · ${t('unlimited')}`}
                          </span>
                          <span>
                            {!tt.isActive
                              ? t('ticketTypePaused')
                              : tt.waitlistedCount > 0
                                ? t('waitlistCountBadge', {
                                    n: tt.waitlistedCount,
                                  })
                                : tt.remainingSpots < 0
                                  ? t('unlimited')
                                  : t('seatsRemaining', {
                                      n: tt.remainingSpots,
                                    })}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {sessions.length > 0 && (
                <div className="space-y-2">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Clock className="h-3.5 w-3.5 text-[var(--info-text)]" />
                    <span>{t('sessionsTitle')}</span>
                  </h4>
                  <div className="space-y-1.5">
                    {sessions.map((ses) => {
                      const highlighted = highlightSessionId === ses.id
                      return (
                        <div
                          key={ses.id}
                          data-session-id={ses.id}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs transition-colors ${
                            highlighted
                              ? 'bg-[var(--primary-soft)] ring-1 ring-[var(--brand)]'
                              : 'bg-[var(--block-2)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-[var(--text)]">
                              {ses.title}
                            </div>
                            <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-[var(--text-3)]">
                              {ses.timeRange && <span>{ses.timeRange}</span>}
                              {ses.roomOrLink && <span>{ses.roomOrLink}</span>}
                              {ses.speaker && <span>{ses.speaker}</span>}
                            </div>
                          </div>
                          <span className="shrink-0 text-[11px] font-medium tabular-nums text-[var(--text-2)]">
                            {ses.capacity > 0
                              ? `${ses.registeredCount}/${ses.capacity}`
                              : `${ses.registeredCount}`}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 内部一键免填报名 / 我的电子门票状态 */}
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <h4 className="text-xs font-semibold text-[var(--text)]">
              {t('detailQuickEnroll')}
            </h4>

            {myReg ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <RegStatusBadge
                      status={myReg.status}
                      waitlistPosition={myReg.waitlistPosition}
                    />
                    {myReg.ticketTypeName && (
                      <span className="inline-flex h-5 items-center rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)]">
                        {myReg.ticketTypeName}
                      </span>
                    )}
                    {myReg.checkedIn && (
                      <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]">
                        <CheckCircle2 className="h-3 w-3" />
                        {t('checkedInBadge')}
                      </span>
                    )}
                  </div>
                  {myReg.ticketCode && (
                    <div className="font-mono text-xs text-[var(--text-2)]">
                      {t('ticketCodeLabel')}: {myReg.ticketCode}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {myReg.checkedIn && ev.enableCertificate && myReg.ticketCode && (
                    <a
                      href={buildCertificateUrl(origin, myReg.ticketCode)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <Award className="h-3.5 w-3.5" />
                      <span>{t('viewCertificate')}</span>
                    </a>
                  )}
                  {myReg.status === 'approved' && myReg.ticketCode && (
                    <button
                      type="button"
                      onClick={() => onOpenTicket(myReg, ev)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ev-hover-primary"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      <span>{t('viewTicket')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCancelSelf}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  >
                    {t('cancelEnroll')}
                  </button>
                </div>
              </div>
            ) : !isClosed ? (
              <form
                onSubmit={handleInternalEnroll}
                className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5"
              >
                <div className="text-xs text-[var(--text-2)]">
                  {t('internalEnrollHint')}
                </div>

                {ticketTypes.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--text-2)]">
                      {t('selectTicketType')}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {ticketTypes.map((tt) => {
                        const selected = enrollTicketTypeId === tt.id
                        return (
                          <button
                            key={tt.id}
                            type="button"
                            disabled={!tt.isActive}
                            onClick={() => setEnrollTicketTypeId(tt.id)}
                            className={`rounded-lg p-2.5 text-left text-xs transition-colors ${
                              !tt.isActive
                                ? 'cursor-not-allowed bg-[var(--fill)] opacity-50'
                                : selected
                                  ? 'bg-[var(--primary-soft)] ring-1 ring-[var(--brand)]'
                                  : 'bg-[var(--block)] ev-hover-fill'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-semibold text-[var(--text)]">
                                {tt.name}
                              </span>
                              <span className="shrink-0 text-[11px] font-medium text-[var(--primary-text)]">
                                {tt.priceLabel}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                              {!tt.isActive
                                ? t('ticketTypePaused')
                                : tt.remainingSpots < 0
                                  ? t('unlimited')
                                  : tt.remainingSpots === 0
                                    ? t('seatsFullWaitlist')
                                    : t('seatsRemaining', {
                                        n: tt.remainingSpots,
                                      })}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {sessions.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--text-2)]">
                      {t('selectSessions')}
                    </div>
                    <div className="space-y-1.5">
                      {sessions.map((ses) => {
                        const checked = enrollSessionIds.includes(ses.id)
                        const sesFull = ses.capacity > 0 && ses.remainingSpots <= 0
                        return (
                          <button
                            key={ses.id}
                            type="button"
                            disabled={sesFull && !checked}
                            onClick={() => toggleSessionId(ses.id)}
                            className="flex w-full items-start gap-2 rounded-lg bg-[var(--block)] px-2.5 py-2 text-left text-xs disabled:opacity-50"
                          >
                            <span className="flex h-4 shrink-0 items-center pt-0.5">
                              <span
                                className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border ${
                                  checked
                                    ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                    : 'border-[var(--text-4)]'
                                }`}
                              >
                                {checked && (
                                  <Check className="h-3 w-3 stroke-[2.5]" />
                                )}
                              </span>
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="font-medium text-[var(--text)]">
                                {ses.title}
                              </span>
                              <span className="ml-2 text-[11px] text-[var(--text-3)]">
                                {[ses.timeRange, ses.roomOrLink]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="tel"
                    value={enrollPhone}
                    onChange={(e) => setEnrollPhone(e.target.value)}
                    placeholder={`${t('publicPhone')}（选填）`}
                    className="ev-input"
                  />
                  <input
                    type="text"
                    value={enrollDept}
                    onChange={(e) => setEnrollDept(e.target.value)}
                    placeholder={`${t('publicDepartment')}（选填）`}
                    className="ev-input"
                  />
                </div>
                {ev.customFields.length > 0 && (
                  <CustomFieldsInput
                    fields={ev.customFields}
                    answers={enrollAnswers}
                    onChange={setEnrollAnswers}
                  />
                )}

                {/* 同行人代报名（内部也支持最多 +4 位） */}
                <div className="space-y-2 border-t border-[var(--separator)] pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('companionsTitle')} ({enrollCompanions.length}/4)
                    </span>
                    {enrollCompanions.length < 4 && (
                      <button
                        type="button"
                        onClick={addCompanionRow}
                        className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                      >
                        <Plus className="h-3 w-3" />
                        <span>{t('addCompanion')}</span>
                      </button>
                    )}
                  </div>
                  {enrollCompanions.map((comp, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 gap-2 rounded-lg bg-[var(--block)] p-2.5 sm:grid-cols-12"
                    >
                      <input
                        type="text"
                        value={comp.name}
                        onChange={(e) =>
                          setEnrollCompanions((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, name: e.target.value } : x,
                            ),
                          )
                        }
                        placeholder={t('companionIndex', { n: idx + 1 })}
                        className="ev-input sm:col-span-4"
                      />
                      <input
                        type="tel"
                        value={comp.phone ?? ''}
                        onChange={(e) =>
                          setEnrollCompanions((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, phone: e.target.value } : x,
                            ),
                          )
                        }
                        placeholder={t('publicPhone')}
                        className="ev-input sm:col-span-4"
                      />
                      <input
                        type="text"
                        value={comp.company ?? ''}
                        onChange={(e) =>
                          setEnrollCompanions((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, company: e.target.value } : x,
                            ),
                          )
                        }
                        placeholder={t('publicCompany')}
                        className="ev-input sm:col-span-3"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEnrollCompanions((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        className="inline-flex h-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)] sm:col-span-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[var(--text-3)]">
                    {currentUser?.nickname}
                    {currentUser?.email ? ` · ${currentUser.email}` : ''}
                  </span>
                  <button
                    type="submit"
                    disabled={submittingEnroll}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ev-hover-primary disabled:opacity-60"
                  >
                    {submittingEnroll
                      ? t('submitting')
                      : isFull && ev.enableWaitlist
                        ? t('joinWaitlist')
                        : t('oneClickEnroll')}
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-[var(--text-3)]">
                {locale === 'zh'
                  ? '该活动已结束或已取消，不再接受新报名。'
                  : 'Registration is closed for this event.'}
              </p>
            )}
          </div>

          {/* 会前提醒控制与发送历史（管理员/组织者可见） */}
          {canManage && (
            <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Bell className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  <h4 className="text-xs font-semibold text-[var(--text)]">
                    {t('reminderHistoryTitle')}
                  </h4>
                  <span className="text-[11px] text-[var(--text-3)]">
                    {ev.reminderHours > 0
                      ? locale === 'zh'
                        ? `· 开场前 ${ev.reminderHours} 小时自动提醒`
                        : `· Auto ${ev.reminderHours}h before`
                      : ''}
                    {ev.reminderDialogId > 0
                      ? ` · ${ev.reminderDialogName || `#${ev.reminderDialogId}`}`
                      : ''}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={sendingReminder}
                  onClick={() => void handleSendReminderNow()}
                  data-slot="send-reminder-btn"
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)] disabled:opacity-50"
                >
                  <Send className="h-3 w-3" />
                  <span>
                    {sendingReminder
                      ? t('sendingReminder')
                      : t('sendReminderNow')}
                  </span>
                </button>
              </div>

              {reminderLogs.length === 0 ? (
                <div className="rounded-xl bg-[var(--block-2)] px-3.5 py-3 text-xs text-[var(--text-3)]">
                  {t('reminderEmpty')}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {reminderLogs.slice(0, 5).map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex h-5 items-center rounded-full px-2 text-[10px] font-medium ${
                              log.status === 'sent'
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            }`}
                          >
                            {t(`reminderStatus_${log.status}`)}
                          </span>
                          <span className="text-[11px] font-medium text-[var(--text-2)]">
                            {t(`reminderTrigger_${log.triggerType}`)} ·{' '}
                            {log.dialogName}
                          </span>
                          <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                            {formatTimestamp(log.createdAt, locale)}
                          </span>
                        </div>
                        {log.errorDetail && (
                          <p className="mt-1 text-[11px] text-[var(--text-3)]">
                            {log.errorDetail}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 满意度回访统计与评价列表 */}
          {ev.enableFeedback && fbSummary && (
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <Star className="h-3.5 w-3.5 fill-[#F5A524] text-[#F5A524]" />
                  <span>{t('feedbackStatsTitle')}</span>
                </h4>
                <span className="text-xs text-[var(--text-3)]">
                  {t('feedbackCountLabel', { n: fbSummary.count })}
                </span>
              </div>

              {fbSummary.count === 0 ? (
                <div className="rounded-xl bg-[var(--block-2)] px-4 py-4 text-center text-xs text-[var(--text-3)]">
                  {t('feedbackEmpty')}
                </div>
              ) : (
                <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                    <div className="flex flex-col items-center justify-center sm:col-span-4">
                      <div className="text-3xl font-bold leading-none tabular-nums text-[var(--text)]">
                        {fbSummary.averageRating.toFixed(1)}
                      </div>
                      <div className="mt-1.5 flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`h-3.5 w-3.5 ${
                              s <= Math.round(fbSummary.averageRating)
                                ? 'fill-[#F5A524] text-[#F5A524]'
                                : 'text-[var(--text-4)]'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-3)]">
                        {t('feedbackAvgLabel')}
                      </div>
                    </div>
                    <div className="space-y-1 sm:col-span-8">
                      {[5, 4, 3, 2, 1].map((star) => {
                        const cnt = fbSummary.distribution[star - 1] ?? 0
                        const pct =
                          fbSummary.count > 0
                            ? Math.round((cnt / fbSummary.count) * 100)
                            : 0
                        return (
                          <div
                            key={star}
                            className="flex items-center gap-2 text-[11px]"
                          >
                            <span className="w-6 shrink-0 text-right tabular-nums text-[var(--text-2)]">
                              {star}★
                            </span>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--fill)]">
                              <div
                                className="h-full rounded-full bg-[#F5A524]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-6 shrink-0 tabular-nums text-[var(--text-3)]">
                              {cnt}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  {feedbacks.length > 0 && (
                    <div className="divide-y divide-[var(--separator)] border-t border-[var(--separator)] pt-2">
                      {feedbacks.slice(0, 6).map((fb) => (
                        <div key={fb.id} className="py-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[var(--text)]">
                              {fb.attendeeName}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#A05E00] dark:text-[#FFB340] tabular-nums">
                              <Star className="h-3 w-3 fill-[#F5A524] text-[#F5A524]" />
                              {fb.rating}.0
                            </span>
                          </div>
                          {fb.comment && (
                            <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-2)]">
                              {fb.comment}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 报名名单管理 */}
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-[var(--text)]">
                {t('detailRegistrations')} ({regs.length})
              </h4>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void downloadEventCsv(ev.id, `${ev.slug}-checkin.csv`)
                  }
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors ev-hover-fill hover:text-[var(--text)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('exportMenuCsv')}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void downloadEventXls(ev.id, `${ev.slug}-checkin.xls`)
                  }
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors ev-hover-fill hover:text-[var(--text)]"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>{t('exportMenuXls')}</span>
                </button>
              </div>
            </div>

            {/* 状态筛选胶囊 */}
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'all', label: t('checkinFilterAll'), count: regs.length },
                {
                  key: 'approved',
                  label: t('regStatus_approved'),
                  count: stats?.approved ?? 0,
                },
                {
                  key: 'waitlisted',
                  label: t('regStatus_waitlisted'),
                  count: stats?.waitlisted ?? 0,
                },
                {
                  key: 'pending',
                  label: t('regStatus_pending'),
                  count: stats?.pending ?? 0,
                },
                {
                  key: 'checked_in',
                  label: t('checkedInBadge'),
                  count: stats?.checkedIn ?? 0,
                },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRegFilter(tab.key)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors ${
                    regFilter === tab.key
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] ev-hover-fill'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-black/[0.06] px-1 text-[11px] font-semibold leading-none tabular-nums dark:bg-white/[0.1]">
                    <span>{tab.count}</span>
                  </span>
                </button>
              ))}
            </div>

            {filteredRegs.length === 0 ? (
              <div className="rounded-xl bg-[var(--block-2)] px-4 py-8 text-center text-xs text-[var(--text-3)]">
                {t('noRegsTitle')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-xl bg-[var(--block-2)]">
                {filteredRegs.map((reg) => {
                  const highlighted = highlightRegId === reg.id
                  return (
                  <div
                    key={reg.id}
                    data-reg-id={reg.id}
                    className={`flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 transition-colors ${
                      highlighted
                        ? 'bg-[var(--primary-soft)]'
                        : 'ev-row-hover'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <UserAvatar
                        name={reg.name}
                        userid={reg.userid}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-[var(--text)]">
                            {reg.name}
                          </span>
                          <RegStatusBadge
                            status={reg.status}
                            waitlistPosition={reg.waitlistPosition}
                          />
                          {reg.ticketTypeName && (
                            <span className="inline-flex h-5 items-center rounded-full bg-[var(--fill)] px-2 text-[10px] font-medium text-[var(--text-2)]">
                              {reg.ticketTypeName}
                            </span>
                          )}
                          {reg.groupCode && (
                            <span className="inline-flex h-5 items-center rounded-full bg-[var(--info-soft)] px-2 font-mono text-[10px] font-medium text-[var(--info-text)]">
                              {reg.isCompanion ? t('companionTag') : reg.groupCode}
                            </span>
                          )}
                          {reg.checkedIn && (
                            <span className="inline-flex h-5 items-center rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]">
                              {t('checkedInBadge')}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)]">
                          {reg.ticketCode && (
                            <span className="font-mono text-[var(--text-2)]">
                              {reg.ticketCode}
                            </span>
                          )}
                          {reg.phone && <span>{reg.phone}</span>}
                          {reg.company && <span>{reg.company}</span>}
                          {reg.sessionIds.length > 0 && (
                            <span>
                              {reg.sessionIds
                                .map((id) => sessionTitleMap.get(id) ?? id)
                                .join(' / ')}
                            </span>
                          )}
                          {reg.checkedIn && reg.checkedInAt > 0 && (
                            <span>
                              {t('checkinDoneAt')}{' '}
                              {formatTimestamp(reg.checkedInAt, locale)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {reg.checkedIn && ev.enableCertificate && reg.ticketCode && (
                        <a
                          href={buildCertificateUrl(origin, reg.ticketCode)}
                          target="_blank"
                          rel="noreferrer"
                          title={t('viewCertificate')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft)]"
                        >
                          <Award className="h-3.5 w-3.5" />
                        </a>
                      )}
                      {reg.status === 'approved' && reg.ticketCode && (
                        <button
                          type="button"
                          onClick={() => onOpenTicket(reg, ev)}
                          title={t('viewTicket')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors ev-hover-fill hover:text-[var(--text)]"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {reg.status === 'approved' && !reg.checkedIn && (
                        <button
                          type="button"
                          onClick={() => void handleRegAction(reg, 'checkin')}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>{t('actionCheckin')}</span>
                        </button>
                      )}
                      {reg.status === 'approved' && reg.checkedIn && canManage && (
                        <button
                          type="button"
                          onClick={() => void handleRegAction(reg, 'undo')}
                          className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] transition-colors ev-hover-fill"
                        >
                          {t('actionUndoCheckin')}
                        </button>
                      )}
                      {reg.status === 'pending' && canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleRegAction(reg, 'approve')}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white transition-colors ev-hover-primary"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>{t('actionApprove')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRegAction(reg, 'reject')}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2 text-xs font-medium text-[var(--danger-text)]"
                          >
                            <UserX className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      {(reg.status === 'approved' ||
                        reg.status === 'waitlisted') &&
                        canManage && (
                          <button
                            type="button"
                            onClick={() => void handleRegAction(reg, 'cancel')}
                            title={t('actionCancelReg')}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                    </div>
                  </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </Drawer>
  )
}
