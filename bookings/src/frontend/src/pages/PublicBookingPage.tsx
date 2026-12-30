import { useEffect, useRef, useState } from 'react'
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Globe,
  MapPin,
  Phone,
  Users,
  Video,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CalendarPicker } from '@/components/CalendarPicker'
import { bookingsApi } from '@/lib/api'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import { buildPublicManageUrl, parseEmbedSearchParams } from '@/lib/embed'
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

export function PublicBookingPage({ slug }: { slug: string }) {
  const { locale, t } = useI18n()
  const containerRef = useRef<HTMLDivElement | null>(null)

  const [embedParams, setEmbedParams] = useState({
    embed: false,
    hideHeader: false,
    search: '',
  })
  const [eventType, setEventType] = useState<PublicEventType | null>(null)
  const [loadingEvent, setLoadingEvent] = useState(true)
  const [notFound, setNotFound] = useState(false)

  const [selectedDate, setSelectedDate] = useState(() =>
    getZonedParts(new Date(), DEFAULT_TIMEZONE).isoDate,
  )
  const [slots, setSlots] = useState<Array<TimeSlot>>([])
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null)

  // Guest form
  const [guestName, setGuestName] = useState('')
  const [guestContact, setGuestContact] = useState('')
  const [guestNotes, setGuestNotes] = useState('')
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [confirmed, setConfirmed] = useState<PublicBookingDetail | null>(null)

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
    setLoadingEvent(true)
    setNotFound(false)
    bookingsApi
      .getPublicEventType(slug)
      .then((res) => {
        if (cancelled) return
        setEventType(res.eventType)
        setSelectedDate(
          getZonedParts(new Date(), res.eventType.timezone || DEFAULT_TIMEZONE)
            .isoDate,
        )
      })
      .catch(() => {
        if (!cancelled) setNotFound(true)
      })
      .finally(() => {
        if (!cancelled) setLoadingEvent(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  useEffect(() => {
    if (!eventType || !selectedDate) return
    let cancelled = false
    setLoadingSlots(true)
    setSelectedSlot(null)
    bookingsApi
      .getPublicSlots(eventType.slug, selectedDate)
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
  }, [eventType, selectedDate])

  // iframe 嵌入模式下通过 ResizeObserver 向父页实时同步高度（首次立即上报 + 50ms 防抖去重）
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
  }, [
    embedParams.embed,
    loadingEvent,
    notFound,
    slots.length,
    selectedSlot,
    confirmed,
  ])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!eventType || !selectedSlot) return
    if (!guestName.trim() || !guestContact.trim()) {
      await showToast('warning', '请填写姓名和联系方式')
      return
    }
    setSubmitting(true)
    try {
      const res = await bookingsApi.createPublicBooking({
        slug: eventType.slug,
        startTime: selectedSlot.startTime,
        guestName: guestName.trim(),
        guestContact: guestContact.trim(),
        guestNotes: guestNotes.trim(),
        answers,
      })
      setConfirmed(res.booking)

      // 嵌入模式通知外部宿主预约成功事件
      if (typeof window !== 'undefined' && window.parent !== window) {
        window.parent.postMessage(
          {
            type: 'dootask:bookings:booked',
            bookingCode: res.booking.bookingCode,
            startTime: res.booking.startTime,
          },
          '*',
        )
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
      // 若发生并发冲突，自动刷新当日时间槽
      bookingsApi
        .getPublicSlots(eventType.slug, selectedDate)
        .then((r) => setSlots(r.slots))
        .catch(() => {})
      setSelectedSlot(null)
    } finally {
      setSubmitting(false)
    }
  }

  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''
  const manageHref = confirmed
    ? buildPublicManageUrl(origin, confirmed.manageToken, embedParams.search)
    : ''

  const meetingLabel = (type: PublicEventType['meetingType']) => {
    if (type === 'online') return t.meetingOnline
    if (type === 'phone') return t.meetingPhone
    return t.meetingInPerson
  }

  return (
    <div
      ref={containerRef}
      className={
        embedParams.embed
          ? 'w-full bg-transparent p-2 sm:p-3'
          : 'min-h-screen w-full bg-[var(--canvas)] py-6 px-3 sm:px-6'
      }
    >
      <div className={embedParams.embed ? 'w-full' : 'max-w-4xl mx-auto'}>
        {loadingEvent ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 space-y-4 animate-pulse">
            <div className="h-6 bg-[var(--fill)] rounded w-1/3" />
            <div className="h-4 bg-[var(--fill)] rounded w-2/3" />
            <div className="h-56 bg-[var(--fill)] rounded w-full" />
          </div>
        ) : notFound || !eventType ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-2">
            <Globe className="w-10 h-10 text-[var(--text-3)] mx-auto" />
            <h1 className="text-base font-semibold">{t.eventNotFoundTitle}</h1>
            <p className="text-xs text-[var(--text-2)]">
              {t.eventNotFoundDesc}
            </p>
          </div>
        ) : confirmed ? (
          /* 预约成功凭证视图 */
          <div className="rounded-2xl bg-[var(--block)] p-6 sm:p-8 max-w-xl mx-auto space-y-5">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h1 className="text-xl font-bold">{t.bookingSuccessTitle}</h1>
              <p className="text-xs text-[var(--text-2)] leading-relaxed">
                {t.bookingSuccessDesc}
              </p>
            </div>

            <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-3)]">
                  {t.bookingCodeLabel}
                </span>
                <span className="font-mono font-bold text-[var(--primary-text)]">
                  {confirmed.bookingCode}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-3)]">预约主题</span>
                <span className="font-medium text-right">
                  {confirmed.eventTitle}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-3)]">预约时间</span>
                <span className="font-semibold tabular-nums text-right">
                  {
                    formatBookingTimeRange(
                      confirmed.startTime,
                      confirmed.endTime,
                      confirmed.timezone,
                    ).full
                  }{' '}
                  ({confirmed.timezone})
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-3)]">接待人</span>
                <span className="font-medium">{confirmed.hostDisplayName}</span>
              </div>
              {confirmed.meetingLocation && (
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs text-[var(--text-3)] shrink-0">
                    会议方式
                  </span>
                  <span className="text-xs text-right break-all">
                    {confirmed.meetingLocation}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <a
                href={confirmed.icsUrl}
                download={`${confirmed.bookingCode}.ics`}
                className="flex-1 h-10 rounded-xl bg-[var(--brand)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 bk-hover-primary"
              >
                <Download className="w-4 h-4" />
                {t.downloadIcs}
              </a>
              <a
                href={manageHref}
                className="flex-1 h-10 rounded-xl bg-[var(--fill-button)] text-[var(--text)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 bk-hover-fill"
              >
                <ExternalLink className="w-4 h-4" />
                {t.manageBookingLink}
              </a>
            </div>
          </div>
        ) : (
          /* 主预约视图 */
          <div className="rounded-2xl bg-[var(--block)] overflow-hidden">
            {!embedParams.hideHeader && (
              <div className="px-5 py-4 border-b border-[var(--separator)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-8 h-8 rounded-xl text-white flex items-center justify-center shrink-0"
                    style={{ backgroundColor: eventType.color || '#84c56a' }}
                  >
                    <CalendarClock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h1 className="text-base sm:text-lg font-bold truncate">
                      {eventType.title}
                    </h1>
                    <div className="text-xs text-[var(--text-2)] flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {eventType.durationMinutes} {t.minutesUnit}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {eventType.meetingType === 'online' ? (
                          <Video className="w-3.5 h-3.5" />
                        ) : eventType.meetingType === 'phone' ? (
                          <Phone className="w-3.5 h-3.5" />
                        ) : (
                          <MapPin className="w-3.5 h-3.5" />
                        )}
                        {meetingLabel(eventType.meetingType)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {eventType.hostDisplayName}
                      </span>
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-[var(--fill)] text-[var(--text-2)] shrink-0">
                  {eventType.timezone}
                </span>
              </div>
            )}

            {eventType.description && !embedParams.hideHeader && (
              <div className="px-5 py-3 bg-[var(--block-2)] text-xs text-[var(--text-2)] leading-relaxed border-b border-[var(--separator)]">
                {eventType.description}
              </div>
            )}

            <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-5">
              {/* Step 1: Calendar + Slots */}
              <div className="md:col-span-6 space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-2)]">
                    1. {t.selectDate}
                  </div>
                  <CalendarPicker
                    selectedDate={selectedDate}
                    onSelectDate={setSelectedDate}
                    timezone={eventType.timezone}
                    maxAdvanceDays={eventType.maxAdvanceDays}
                    locale={locale}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-2)]">
                      2. {t.selectTime}（{selectedDate}）
                    </span>
                    <span className="text-[11px] text-[var(--text-3)]">
                      {eventType.timezone}
                    </span>
                  </div>

                  {loadingSlots ? (
                    <div className="p-4 rounded-xl bg-[var(--block-2)] text-xs text-[var(--text-3)] text-center">
                      {t.loadingSlots}
                    </div>
                  ) : slots.length === 0 ? (
                    <div className="p-4 rounded-xl bg-[var(--block-2)] text-xs text-[var(--text-3)] text-center">
                      {t.noSlotsToday}
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-0.5">
                      {slots.map((slot) => {
                        const active =
                          selectedSlot?.startTime === slot.startTime
                        return (
                          <button
                            key={slot.startTime}
                            type="button"
                            onClick={() => setSelectedSlot(slot)}
                            className={`h-9 rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                              active
                                ? 'bg-[var(--brand)] text-white shadow-xs'
                                : 'bg-[var(--block-2)] text-[var(--text)] bk-hover-fill'
                            }`}
                          >
                            {slot.label}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Step 2: Guest Form */}
              <form
                onSubmit={handleSubmit}
                className="md:col-span-6 space-y-3.5 md:border-l md:border-[var(--separator)] md:pl-5"
              >
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  3. {t.yourInfo}
                </div>

                {selectedSlot ? (
                  <div className="px-3 py-2 rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)] text-xs font-semibold flex items-center justify-between">
                    <span>
                      已选：{selectedDate} {selectedSlot.label} -{' '}
                      {selectedSlot.endLabel}
                    </span>
                    <span>{eventType.durationMinutes} min</span>
                  </div>
                ) : (
                  <div className="px-3 py-2 rounded-xl bg-[var(--block-2)] text-[var(--text-3)] text-xs">
                    请先在左侧选择一个空闲时间段
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">
                    {t.guestName} *
                  </label>
                  <input
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder={t.guestNamePlaceholder}
                    className="bk-input"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">
                    {t.guestContact} *
                  </label>
                  <input
                    value={guestContact}
                    onChange={(e) => setGuestContact(e.target.value)}
                    placeholder={t.guestContactPlaceholder}
                    className="bk-input"
                    required
                  />
                </div>

                {eventType.customQuestions.map((q) => (
                  <div key={q.id} className="space-y-1">
                    <label className="text-xs text-[var(--text-2)]">
                      {q.label} {q.required ? '*' : ''}
                    </label>
                    {q.type === 'textarea' ? (
                      <textarea
                        value={answers[q.id] ?? ''}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [q.id]: e.target.value,
                          }))
                        }
                        placeholder={q.placeholder}
                        required={q.required}
                        rows={2}
                        className="bk-textarea"
                      />
                    ) : q.type === 'select' &&
                      q.options &&
                      q.options.length > 0 ? (
                      <AppSelect
                        variant="field"
                        value={answers[q.id] ?? ''}
                        onValueChange={(val) =>
                          setAnswers((prev) => ({ ...prev, [q.id]: val }))
                        }
                        placeholder="请选择"
                        options={[
                          ...(!q.required
                            ? [{ value: '', label: '不限 / 未选择' }]
                            : []),
                          ...q.options.map((o) => ({ value: o, label: o })),
                        ]}
                        aria-label={q.label}
                      />
                    ) : (
                      <input
                        value={answers[q.id] ?? ''}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [q.id]: e.target.value,
                          }))
                        }
                        placeholder={q.placeholder}
                        required={q.required}
                        className="bk-input"
                      />
                    )}
                  </div>
                ))}

                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">
                    {t.guestNotes}
                  </label>
                  <textarea
                    value={guestNotes}
                    onChange={(e) => setGuestNotes(e.target.value)}
                    placeholder={t.guestNotesPlaceholder}
                    rows={2}
                    className="bk-textarea"
                  />
                </div>

                <button
                  type="submit"
                  disabled={!selectedSlot || submitting}
                  className="w-full h-10 md:h-9 px-4 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-sm md:text-[13px] font-semibold bk-hover-primary disabled:opacity-50"
                >
                  {submitting ? t.submitting : t.submitBooking}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
