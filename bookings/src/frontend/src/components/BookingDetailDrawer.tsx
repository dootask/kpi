import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardPlus,
  Clock,
  Copy,
  Download,
  MapPin,
  Phone,
  RefreshCw,
  Video,
  X,
  XCircle,
} from 'lucide-react'
import { CalendarPicker } from '@/components/CalendarPicker'
import { UserAvatar } from '@/components/UserAvatar'
import { bookingsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  copyToClipboard,
  createFollowUpTaskSafe,
  downloadDooTaskFile,
  openUserCardSafe,
  showToast,
  useHydratedUsers,
} from '@/lib/dootask'
import { buildPublicManageUrl } from '@/lib/embed'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { formatBookingTimeRange, getZonedParts } from '@/lib/slots'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Booking, EventType, TimeSlot } from '@/lib/types'

interface BookingDetailDrawerProps {
  bookingId: string | null
  onClose: () => void
  onChanged: () => void
}

export function BookingDetailDrawer({
  bookingId,
  onClose,
  onChanged,
}: BookingDetailDrawerProps) {
  const open = Boolean(bookingId)
  const { mounted, state: animState } = useAnimatedPresence(open, 200)

  const [booking, setBooking] = useState<Booking | null>(null)
  const [eventType, setEventType] = useState<EventType | null>(null)
  const [loading, setLoading] = useState(false)
  const [hostNotes, setHostNotes] = useState('')
  const [savingNotes, setSavingNotes] = useState(false)
  const [acting, setActing] = useState(false)

  // Inline Reschedule State
  const [rescheduling, setRescheduling] = useState(false)
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [slots, setSlots] = useState<Array<TimeSlot>>([])
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState('')

  const hostIds = useMemo(
    () => (booking?.hostUserId ? [booking.hostUserId] : []),
    [booking?.hostUserId],
  )
  const hydratedUsers = useHydratedUsers(hostIds)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!bookingId) return
    let cancelled = false
    setLoading(true)
    setRescheduling(false)
    setSelectedSlot('')
    bookingsApi
      .getBooking(bookingId)
      .then((res) => {
        if (cancelled) return
        setBooking(res.booking)
        setEventType(res.eventType)
        setHostNotes(res.booking.hostNotes)
        const today = getZonedParts(new Date(), res.booking.timezone).isoDate
        setRescheduleDate(today)
      })
      .catch((e) => {
        if (!cancelled) void showToast('error', (e as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [bookingId])

  useEffect(() => {
    if (!rescheduling || !booking || !rescheduleDate) return
    let cancelled = false
    setLoadingSlots(true)
    setSelectedSlot('')
    bookingsApi
      .getPublicSlots(booking.eventSlug, rescheduleDate, booking.manageToken)
      .then((res) => {
        if (!cancelled) setSlots(res.slots)
      })
      .catch(() => {
        if (!cancelled) setSlots([])
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false)
      })
    return () => {
      cancelled = true
    }
  }, [rescheduling, booking, rescheduleDate])

  if (!mounted) return null

  const timeRange = booking
    ? formatBookingTimeRange(booking.startTime, booking.endTime, booking.timezone)
    : null

  const questionLabelMap = new Map(
    (eventType?.customQuestions ?? []).map((q) => [q.id, q.label]),
  )

  const handleComplete = async () => {
    if (!booking) return
    const ok = await confirmAction({
      title: '确认标记为已完成？',
      content: `将预约 ${booking.bookingCode}（${booking.guestName}）标记为已完成。`,
    })
    if (!ok) return
    setActing(true)
    try {
      const res = await bookingsApi.patchBooking(booking.id, {
        action: 'complete',
      })
      setBooking(res.booking)
      await showToast('success', '已标记为已完成')
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setActing(false)
    }
  }

  const handleCancel = async () => {
    if (!booking) return
    const ok = await confirmAction({
      title: '取消该预约？',
      content: `取消后该时间槽将立即释放，并通知对应接待人。确定取消 ${booking.bookingCode} 吗？`,
      okType: 'danger',
    })
    if (!ok) return
    setActing(true)
    try {
      const res = await bookingsApi.patchBooking(booking.id, {
        action: 'cancel',
        cancelReason: '由内部接待人员取消',
      })
      setBooking(res.booking)
      await showToast('success', '预约已取消')
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setActing(false)
    }
  }

  const handleConfirmReschedule = async () => {
    if (!booking || !selectedSlot) return
    setActing(true)
    try {
      const res = await bookingsApi.patchBooking(booking.id, {
        action: 'reschedule',
        startTime: selectedSlot,
      })
      setBooking(res.booking)
      setRescheduling(false)
      await showToast('success', '改期成功，已通知接待人')
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setActing(false)
    }
  }

  const handleSaveNotes = async () => {
    if (!booking) return
    setSavingNotes(true)
    try {
      const res = await bookingsApi.patchBooking(booking.id, {
        action: 'notes',
        hostNotes,
      })
      setBooking(res.booking)
      await showToast('success', '接待备注已保存')
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSavingNotes(false)
    }
  }

  const handleCreateTask = async () => {
    if (!booking || !timeRange) return
    const contentLines = [
      `预约编号：${booking.bookingCode}`,
      `预约类型：${booking.eventTitle}`,
      `预约时间：${timeRange.full} (${booking.timezone})`,
      `外部访客：${booking.guestName}（${booking.guestContact}）`,
    ]
    if (booking.guestNotes) contentLines.push(`访客备注：${booking.guestNotes}`)
    if (booking.hostNotes) contentLines.push(`接待备注：${booking.hostNotes}`)

    await createFollowUpTaskSafe({
      name: `【预约跟进】${booking.guestName} - ${booking.eventTitle}`,
      content: contentLines.join('\n'),
      owner: [booking.hostUserId],
    })
  }

  const handleCopyManageLink = async () => {
    if (!booking || typeof window === 'undefined') return
    const url = buildPublicManageUrl(window.location.origin, booking.manageToken)
    if (await copyToClipboard(url)) {
      await showToast('success', '访客自助管理链接已复制')
    }
  }

  const statusBadge = (status: Booking['status']) => {
    if (status === 'confirmed') {
      return {
        text: '即将到来',
        cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
      }
    }
    if (status === 'completed') {
      return {
        text: '已完成',
        cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
      }
    }
    return {
      text: '已取消',
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    }
  }

  return (
    <div
      data-state={animState}
      className="bk-backdrop fixed inset-0 z-50 flex justify-end"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="bk-drawer-panel w-full md:w-[540px] h-full bg-[var(--block)] flex flex-col shadow-[var(--drawer-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bk-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-2)] bk-hover-fill shrink-0"
            aria-label="关闭"
          >
            <ArrowLeft className="w-4 h-4 md:hidden" />
            <X className="w-4 h-4 hidden md:block" />
          </button>
          <div className="min-w-0 flex-1 flex items-center gap-2">
            <h2 className="text-[15px] font-semibold truncate">
              {booking ? booking.eventTitle : '预约详情'}
            </h2>
            {booking && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${statusBadge(booking.status).cls}`}
              >
                {statusBadge(booking.status).text}
              </span>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-5 bk-safe-bottom">
          {loading || !booking ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-5 bg-[var(--fill)] rounded w-1/2" />
              <div className="h-4 bg-[var(--fill)] rounded w-2/3" />
              <div className="h-24 bg-[var(--fill)] rounded w-full" />
            </div>
          ) : (
            <>
              {/* 预约时间与核心信息 */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-[var(--fill)] text-[var(--text-2)]">
                    {booking.bookingCode}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        downloadDooTaskFile(
                          `/apps/bookings/api/public/manage/${encodeURIComponent(booking.manageToken)}/ics`,
                          `${booking.bookingCode}.ics`,
                        )
                      }
                      className="h-7 px-2.5 rounded-lg bg-[var(--fill-button)] text-xs font-medium inline-flex items-center gap-1 bk-hover-fill"
                    >
                      <Download className="w-3.5 h-3.5" />
                      .ics
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyManageLink}
                      className="h-7 px-2.5 rounded-lg bg-[var(--fill-button)] text-xs font-medium inline-flex items-center gap-1 bk-hover-fill"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      凭证链接
                    </button>
                  </div>
                </div>

                <div className="space-y-2 text-sm">
                  <div className="flex items-center gap-2 text-[var(--text)] font-medium">
                    <CalendarClock className="w-4 h-4 text-[var(--primary-text)] shrink-0" />
                    <span>
                      {timeRange?.full} ({booking.durationMinutes} 分钟 ·{' '}
                      {booking.timezone})
                    </span>
                  </div>

                  <div className="flex items-start gap-2 text-xs text-[var(--text-2)]">
                    {booking.meetingType === 'online' ? (
                      <Video className="w-4 h-4 text-[var(--info-text)] shrink-0 mt-0.5" />
                    ) : booking.meetingType === 'phone' ? (
                      <Phone className="w-4 h-4 text-[var(--warning-text)] shrink-0 mt-0.5" />
                    ) : (
                      <MapPin className="w-4 h-4 text-[var(--primary-text)] shrink-0 mt-0.5" />
                    )}
                    <span className="break-all">
                      {booking.meetingLocation ||
                        (booking.meetingType === 'online'
                          ? '线上会议'
                          : booking.meetingType === 'phone'
                            ? '电话沟通'
                            : '线下面谈')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-xs text-[var(--text-3)]">
                      接待人：
                    </span>
                    {(() => {
                      const hydrated = hydratedUsers.get(booking.hostUserId)
                      const hostAvatar =
                        hydrated?.avatar || booking.hostUserAvatar
                      const hostName =
                        (!booking.hostUserName ||
                          /^用户#\d+$/.test(booking.hostUserName)) &&
                        hydrated?.nickname
                          ? hydrated.nickname
                          : booking.hostUserName ||
                            hydrated?.nickname ||
                            `用户#${booking.hostUserId}`
                      return (
                        <button
                          type="button"
                          onClick={() => openUserCardSafe(booking.hostUserId)}
                          className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full bg-[var(--fill)] text-xs font-medium text-[var(--text)] bk-hover-fill"
                        >
                          <UserAvatar
                            userid={booking.hostUserId}
                            name={hostName}
                            avatar={hostAvatar}
                            size={18}
                          />
                          <span>{hostName}</span>
                        </button>
                      )
                    })()}
                  </div>
                </div>

                {booking.status === 'cancelled' && booking.cancelReason && (
                  <div className="p-2.5 rounded-xl bg-[var(--danger-soft)] text-[var(--danger-text)] text-xs">
                    取消原因：{booking.cancelReason}
                  </div>
                )}
              </section>

              {/* 快捷操作与任务联动 */}
              <section className="pt-4 border-t border-[var(--separator)] space-y-2.5">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  日程操作与任务联动
                </div>
                <div className="flex flex-wrap gap-2">
                  {booking.status === 'confirmed' && (
                    <>
                      <button
                        type="button"
                        disabled={acting}
                        onClick={handleComplete}
                        className="h-9 md:h-8 px-3 rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap bk-hover-primary disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        确认完成
                      </button>
                      <button
                        type="button"
                        disabled={acting}
                        onClick={() => setRescheduling((v) => !v)}
                        className="h-9 md:h-8 px-3 rounded-lg bg-[var(--fill-button)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap bk-hover-fill"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                        {rescheduling ? '收起改期' : '改期'}
                      </button>
                      <button
                        type="button"
                        disabled={acting}
                        onClick={handleCancel}
                        className="h-9 md:h-8 px-3 rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                        取消预约
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={handleCreateTask}
                    className="h-9 md:h-8 px-3 rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ClipboardPlus className="w-3.5 h-3.5 shrink-0" />
                    创建跟进任务
                  </button>
                </div>

                {rescheduling && booking.status === 'confirmed' && (
                  <div className="mt-3 pt-3 border-t border-[var(--separator)] space-y-3">
                    <div className="text-xs font-medium text-[var(--text-2)] flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[var(--primary-text)]" />
                      选择新的预约日期与时间槽
                    </div>
                    <CalendarPicker
                      selectedDate={rescheduleDate}
                      onSelectDate={setRescheduleDate}
                      timezone={booking.timezone}
                      maxAdvanceDays={eventType?.maxAdvanceDays ?? 30}
                    />
                    <div className="space-y-2">
                      {loadingSlots ? (
                        <div className="text-xs text-[var(--text-3)]">
                          正在加载可用时间槽…
                        </div>
                      ) : slots.length === 0 ? (
                        <div className="text-xs text-[var(--text-3)]">
                          该日期暂无空闲时段
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-2">
                          {slots.map((s) => (
                            <button
                              key={s.startTime}
                              type="button"
                              onClick={() => setSelectedSlot(s.startTime)}
                              className={`h-8 rounded-lg text-xs font-medium transition-colors ${
                                selectedSlot === s.startTime
                                  ? 'bg-[var(--brand)] text-white'
                                  : 'bg-[var(--block-2)] text-[var(--text)] bk-hover-fill'
                              }`}
                            >
                              {s.label}
                            </button>
                          ))}
                        </div>
                      )}
                      {selectedSlot && (
                        <button
                          type="button"
                          disabled={acting}
                          onClick={handleConfirmReschedule}
                          className="w-full h-10 md:h-8 px-4 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-sm md:text-[13px] font-medium bk-hover-primary disabled:opacity-50"
                        >
                          确认改期至新时段
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>

              {/* 访客信息与自定义问答 */}
              <section className="pt-4 border-t border-[var(--separator)] space-y-3">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  访客信息与补充问题
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                  <div className="p-2.5 rounded-xl bg-[var(--block-2)]">
                    <div className="text-[11px] text-[var(--text-3)]">
                      访客姓名
                    </div>
                    <div className="font-medium mt-0.5">{booking.guestName}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--block-2)]">
                    <div className="text-[11px] text-[var(--text-3)]">
                      联系方式
                    </div>
                    <div className="font-medium mt-0.5 break-all">
                      {booking.guestContact}
                    </div>
                  </div>
                </div>

                {booking.guestNotes && (
                  <div className="p-2.5 rounded-xl bg-[var(--block-2)] text-xs space-y-1">
                    <div className="text-[11px] text-[var(--text-3)]">
                      访客备注
                    </div>
                    <div className="text-[var(--text)] whitespace-pre-wrap leading-relaxed">
                      {booking.guestNotes}
                    </div>
                  </div>
                )}

                {Object.keys(booking.answers).length > 0 && (
                  <div className="space-y-2 pt-1">
                    {Object.entries(booking.answers).map(([k, v]) => (
                      <div
                        key={k}
                        className="p-2.5 rounded-xl bg-[var(--block-2)] text-xs"
                      >
                        <div className="text-[11px] text-[var(--text-3)]">
                          {questionLabelMap.get(k) || k}
                        </div>
                        <div className="text-[var(--text)] font-medium mt-0.5 whitespace-pre-wrap">
                          {v || '-'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 内部接待备注 */}
              <section className="pt-4 border-t border-[var(--separator)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-2)]">
                    内部接待备注（仅内部可见）
                  </span>
                  <span className="text-[11px] text-[var(--text-3)] inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    不向外部访客展示
                  </span>
                </div>
                <textarea
                  value={hostNotes}
                  onChange={(e) => setHostNotes(e.target.value)}
                  placeholder="记录客户背景、沟通纪要、后续跟进要点…"
                  className="bk-textarea"
                  rows={3}
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={savingNotes}
                    onClick={handleSaveNotes}
                    className="h-10 md:h-8 px-4 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-sm md:text-[13px] font-medium whitespace-nowrap bk-hover-primary disabled:opacity-50"
                  >
                    {savingNotes ? '保存中…' : '保存备注'}
                  </button>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
