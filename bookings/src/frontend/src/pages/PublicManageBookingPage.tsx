import { useEffect, useRef, useState } from 'react'
import {
  CalendarClock,
  CheckCircle2,
  Download,
  Globe,
  MapPin,
  Phone,
  RefreshCw,
  User,
  Video,
  XCircle,
} from 'lucide-react'
import { CalendarPicker } from '@/components/CalendarPicker'
import { bookingsApi } from '@/lib/api'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import {
  buildForwardEmbedQuery,
  buildPublicBookingUrl,
  parseEmbedSearchParams,
} from '@/lib/embed'
import { setAppLocale, useI18n } from '@/lib/i18n'
import {
  DEFAULT_TIMEZONE,
  formatBookingTimeRange,
  getZonedParts,
} from '@/lib/slots'
import type {
  PublicBookingDetail,
  PublicEventType,
  TimeSlot,
} from '@/lib/types'

export function PublicManageBookingPage({ token }: { token: string }) {
  const { locale, t } = useI18n()
  const containerRef = useRef<HTMLDivElement | null>(null)

  const [embedParams, setEmbedParams] = useState({
    embed: false,
    hideHeader: false,
    search: '',
  })
  const [booking, setBooking] = useState<PublicBookingDetail | null>(null)
  const [eventType, setEventType] = useState<PublicEventType | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  const [mode, setMode] = useState<'view' | 'reschedule' | 'cancel'>('view')
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [slots, setSlots] = useState<Array<TimeSlot>>([])
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState('')
  const [cancelReason, setCancelReason] = useState('')
  const [acting, setActing] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const parsed = parseEmbedSearchParams(window.location.search)
    setEmbedParams({
      embed: parsed.embed,
      hideHeader: parsed.hideHeader,
      search: window.location.search,
    })
    if (parsed.theme) {
      applyDocumentTheme(parsed.theme)
    }
    if (parsed.lang) {
      setAppLocale(parsed.lang)
    }
    if (parsed.embed) {
      document.documentElement.style.background = 'transparent'
      document.body.style.background = 'transparent'
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setNotFound(false)
    bookingsApi
      .getPublicManage(token)
      .then((res) => {
        if (cancelled) return
        setBooking(res.booking)
        setEventType(res.eventType)
        setRescheduleDate(
          getZonedParts(new Date(), res.booking.timezone || DEFAULT_TIMEZONE)
            .isoDate,
        )
      })
      .catch(() => {
        if (!cancelled) setNotFound(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  useEffect(() => {
    if (mode !== 'reschedule' || !booking || !rescheduleDate) return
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
  }, [mode, booking, rescheduleDate])

  useEffect(() => {
    if (!embedParams.embed || typeof window === 'undefined' || window.parent === window) {
      return
    }
    const el = containerRef.current
    if (!el) return

    let lastHeight = 0
    let debounceTimer: ReturnType<typeof setTimeout> | null = null

    const postHeight = () => {
      const height = Math.ceil(el.getBoundingClientRect().height)
      if (height > 0 && height !== lastHeight) {
        lastHeight = height
        window.parent.postMessage(
          { type: 'dootask:bookings:resize', height },
          '*',
        )
      }
    }

    const schedulePostHeight = () => {
      if (debounceTimer !== null) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        postHeight()
      }, 50)
    }

    postHeight()
    const observer = new ResizeObserver(schedulePostHeight)
    observer.observe(el)
    window.addEventListener('load', postHeight)
    return () => {
      if (debounceTimer !== null) clearTimeout(debounceTimer)
      observer.disconnect()
      window.removeEventListener('load', postHeight)
    }
  }, [embedParams.embed, loading, notFound, booking, mode, slots.length])

  const handleReschedule = async () => {
    if (!selectedSlot) return
    setActing(true)
    try {
      const res = await bookingsApi.patchPublicManage(token, {
        action: 'reschedule',
        startTime: selectedSlot,
      })
      setBooking(res.booking)
      setMode('view')
      await showToast('success', '改期成功！已通知接待人')
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setActing(false)
    }
  }

  const handleCancel = async () => {
    setActing(true)
    try {
      const res = await bookingsApi.patchPublicManage(token, {
        action: 'cancel',
        cancelReason: cancelReason.trim() || '访客自助取消',
      })
      setBooking(res.booking)
      setMode('view')
      await showToast('success', '预约已取消')
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setActing(false)
    }
  }

  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''
  const forwardQs = buildForwardEmbedQuery(embedParams.search)
  const bookAgainHref = booking
    ? `${buildPublicBookingUrl(origin, booking.eventSlug)}${forwardQs ? `?${forwardQs}` : ''}`
    : ''

  return (
    <div
      ref={containerRef}
      className={
        embedParams.embed
          ? 'w-full bg-transparent p-2 sm:p-3'
          : 'min-h-screen w-full bg-[var(--canvas)] py-6 px-3 sm:px-6'
      }
    >
      <div className={embedParams.embed ? 'w-full' : 'max-w-xl mx-auto'}>
        {loading ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 space-y-3 animate-pulse">
            <div className="h-6 bg-[var(--fill)] rounded w-1/2" />
            <div className="h-32 bg-[var(--fill)] rounded w-full" />
          </div>
        ) : notFound || !booking ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-2">
            <Globe className="w-10 h-10 text-[var(--text-3)] mx-auto" />
            <h1 className="text-base font-semibold">
              {t.manageNotFoundTitle}
            </h1>
            <p className="text-xs text-[var(--text-2)]">
              {t.manageNotFoundDesc}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[var(--block)] overflow-hidden">
            {!embedParams.hideHeader && (
              <div className="px-5 py-4 border-b border-[var(--separator)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CalendarClock className="w-5 h-5 text-[var(--primary-text)] shrink-0" />
                  <h1 className="text-base font-bold truncate">
                    {t.manageTitle}
                  </h1>
                </div>
                <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-[var(--fill)] text-[var(--text-2)] shrink-0">
                  {booking.bookingCode}
                </span>
              </div>
            )}

            <div className="p-5 space-y-4">
              {/* Status banner */}
              <div
                className={`px-3.5 py-2.5 rounded-xl flex items-center justify-between text-xs font-semibold ${
                  booking.status === 'confirmed'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : booking.status === 'completed'
                      ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                      : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {booking.status === 'cancelled' ? (
                    <XCircle className="w-4 h-4" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  {booking.status === 'confirmed'
                    ? '预约已确认'
                    : booking.status === 'completed'
                      ? '预约已完成'
                      : '预约已取消'}
                </span>
                <span className="font-mono">{booking.bookingCode}</span>
              </div>

              {/* Details block */}
              <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-2.5 text-sm">
                <div className="text-base font-bold">{booking.eventTitle}</div>
                <div className="text-xs text-[var(--text)] font-semibold tabular-nums">
                  {
                    formatBookingTimeRange(
                      booking.startTime,
                      booking.endTime,
                      booking.timezone,
                    ).full
                  }{' '}
                  ({booking.durationMinutes} {t.minutesUnit} ·{' '}
                  {booking.timezone})
                </div>
                <div className="text-xs text-[var(--text-2)] flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[var(--primary-text)]" />
                  <span>接待人：{booking.hostDisplayName}</span>
                </div>
                <div className="text-xs text-[var(--text-2)] flex items-start gap-1.5">
                  {booking.meetingType === 'online' ? (
                    <Video className="w-3.5 h-3.5 text-[var(--info-text)] mt-0.5 shrink-0" />
                  ) : booking.meetingType === 'phone' ? (
                    <Phone className="w-3.5 h-3.5 text-[var(--warning-text)] mt-0.5 shrink-0" />
                  ) : (
                    <MapPin className="w-3.5 h-3.5 text-[var(--primary-text)] mt-0.5 shrink-0" />
                  )}
                  <span className="break-all">
                    {booking.meetingLocation ||
                      (booking.meetingType === 'online'
                        ? t.meetingOnline
                        : booking.meetingType === 'phone'
                          ? t.meetingPhone
                          : t.meetingInPerson)}
                  </span>
                </div>
                <div className="text-xs text-[var(--text-2)] pt-1 border-t border-[var(--separator)]">
                  访客：{booking.guestName}（{booking.guestContact}）
                </div>
                {booking.cancelReason && (
                  <div className="text-xs text-[var(--danger-text)]">
                    取消原因：{booking.cancelReason}
                  </div>
                )}
              </div>

              {/* Actions */}
              {mode === 'view' && (
                <div className="flex flex-wrap gap-2">
                  {booking.status !== 'cancelled' && (
                    <a
                      href={booking.icsUrl}
                      download={`${booking.bookingCode}.ics`}
                      className="flex-1 min-w-[140px] h-9 px-3 rounded-xl bg-[var(--brand)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 bk-hover-primary"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {t.downloadIcs}
                    </a>
                  )}
                  {booking.status === 'confirmed' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setMode('reschedule')}
                        className="h-9 px-3.5 rounded-xl bg-[var(--fill-button)] text-xs font-semibold inline-flex items-center gap-1.5 bk-hover-fill"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {t.rescheduleBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode('cancel')}
                        className="h-9 px-3.5 rounded-xl bg-[var(--danger-soft)] text-[var(--danger-text)] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        {t.cancelBookingBtn}
                      </button>
                    </>
                  )}
                  {booking.status === 'cancelled' && (
                    <a
                      href={bookAgainHref}
                      className="flex-1 h-9 px-4 rounded-xl bg-[var(--brand)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 bk-hover-primary"
                    >
                      {t.bookAnother}
                    </a>
                  )}
                </div>
              )}

              {/* Reschedule panel */}
              {mode === 'reschedule' && booking.status === 'confirmed' && (
                <div className="space-y-3 pt-2 border-t border-[var(--separator)]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">
                      选择新的预约时间
                    </span>
                    <button
                      type="button"
                      onClick={() => setMode('view')}
                      className="text-xs text-[var(--text-2)]"
                    >
                      {t.backToDetails}
                    </button>
                  </div>
                  <CalendarPicker
                    selectedDate={rescheduleDate}
                    onSelectDate={setRescheduleDate}
                    timezone={booking.timezone}
                    maxAdvanceDays={eventType?.maxAdvanceDays ?? 30}
                    locale={locale}
                  />
                  {loadingSlots ? (
                    <div className="text-xs text-[var(--text-3)] text-center py-3">
                      {t.loadingSlots}
                    </div>
                  ) : slots.length === 0 ? (
                    <div className="text-xs text-[var(--text-3)] text-center py-3">
                      {t.noSlotsToday}
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {slots.map((s) => (
                        <button
                          key={s.startTime}
                          type="button"
                          onClick={() => setSelectedSlot(s.startTime)}
                          className={`h-9 rounded-xl text-xs font-semibold tabular-nums ${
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
                  <button
                    type="button"
                    disabled={!selectedSlot || acting}
                    onClick={handleReschedule}
                    className="w-full h-10 md:h-8 px-4 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-sm md:text-[13px] font-medium bk-hover-primary disabled:opacity-50"
                  >
                    {acting ? t.submitting : t.confirmReschedule}
                  </button>
                </div>
              )}

              {/* Cancel panel */}
              {mode === 'cancel' && booking.status === 'confirmed' && (
                <div className="space-y-3 pt-2 border-t border-[var(--separator)]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--danger-text)]">
                      确认取消本次预约？
                    </span>
                    <button
                      type="button"
                      onClick={() => setMode('view')}
                      className="text-xs text-[var(--text-2)]"
                    >
                      {t.backToDetails}
                    </button>
                  </div>
                  <textarea
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder={t.cancelReasonPlaceholder}
                    rows={2}
                    className="bk-textarea"
                  />
                  <button
                    type="button"
                    disabled={acting}
                    onClick={handleCancel}
                    className="w-full h-10 md:h-8 px-4 rounded-[10px] md:rounded-lg bg-[var(--danger)] text-white text-sm md:text-[13px] font-medium disabled:opacity-50"
                  >
                    {acting ? t.submitting : t.confirmCancelBooking}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
