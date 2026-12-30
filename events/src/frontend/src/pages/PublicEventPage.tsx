import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Award,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  MapPin,
  Plus,
  Printer,
  Search,
  Ticket,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CustomFieldsInput } from '@/components/CustomFieldsInput'
import {
  EventStatusBadge,
  EventTypeBadge,
  RegStatusBadge,
} from '@/components/EventBadges'
import { Modal } from '@/components/Modal'
import { QrCodeImage } from '@/components/QrCodeImage'
import {
  fetchPublicEvent,
  lookupPublicTickets,
  registerPublicEvent,
  selfCancelPublicRegistration,
} from '@/lib/api'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import {
  attachEmbedResizeReporter,
  buildCertificateUrl,
  buildTicketUrl,
  parseEmbedSearchParams,
} from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type {
  CompanionInput,
  EventRecord,
  RegistrationRecord,
} from '@/lib/types'
import { formatCountdown, formatEventTimeRange } from '@/lib/utils'

export function PublicEventPage({ slug }: { slug: string }) {
  const { t, locale } = useLocale()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const embedParams = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseEmbedSearchParams(window.location.search)
        : { embed: false, hideHeader: false, theme: null, lang: null },
    [],
  )

  const [event, setEvent] = useState<EventRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [submittedList, setSubmittedList] = useState<
    Array<RegistrationRecord>
  >([])
  const [submittedGroupCode, setSubmittedGroupCode] = useState('')
  const [qrMap, setQrMap] = useState<Record<string, string>>({})

  // Form fields
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [company, setCompany] = useState('')
  const [department, setDepartment] = useState('')
  const [notes, setNotes] = useState('')
  const [ticketTypeId, setTicketTypeId] = useState('')
  const [sessionIds, setSessionIds] = useState<Array<string>>([])
  const [companions, setCompanions] = useState<Array<CompanionInput>>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)

  // Self-service lookup modal state
  const [lookupOpen, setLookupOpen] = useState(false)
  const [lookupContact, setLookupContact] = useState('')
  const [lookupLoading, setLookupLoading] = useState(false)
  const [lookupSearched, setLookupSearched] = useState(false)
  const [lookupResults, setLookupResults] = useState<
    Array<RegistrationRecord>
  >([])
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [confirmCancelReg, setConfirmCancelReg] =
    useState<RegistrationRecord | null>(null)

  useEffect(() => {
    if (embedParams.theme) applyDocumentTheme(embedParams.theme)
    if (embedParams.lang) setAppLocale(embedParams.lang)
    if (embedParams.embed) document.documentElement.classList.add('ev-embed')
  }, [embedParams])

  useEffect(() => {
    return attachEmbedResizeReporter(rootRef.current, embedParams.embed)
  }, [embedParams.embed, event, submittedList, loading, companions.length])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    fetchPublicEvent(slug)
      .then((res) => {
        if (!active) return
        setEvent(res.event)
        const activeTts = (res.event.ticketTypes ?? []).filter(
          (x) => x.isActive,
        )
        if (activeTts.length > 0) {
          // Prefer an active ticket type that still has seats available
          const withSeats = activeTts.find((x) => x.remainingSpots !== 0)
          setTicketTypeId((withSeats ?? activeTts[0]).id)
        }
        setLoading(false)
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : '活动加载失败')
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [slug])

  function toggleSession(sid: string) {
    setSessionIds((prev) =>
      prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid],
    )
  }

  function addCompanion() {
    if (companions.length >= 4) return
    setCompanions((prev) => [
      ...prev,
      {
        name: '',
        phone: '',
        email: '',
        company: company.trim(),
        department: '',
        ticketTypeId,
      },
    ])
  }

  function updateCompanion(idx: number, patch: Partial<CompanionInput>) {
    setCompanions((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    )
  }

  function removeCompanion(idx: number) {
    setCompanions((prev) => prev.filter((_, i) => i !== idx))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!event) return
    if (!name.trim()) {
      void showToast(
        'warning',
        locale === 'zh' ? '请填写您的姓名' : 'Please enter your name',
      )
      return
    }
    if (!phone.trim() && !email.trim()) {
      void showToast(
        'warning',
        locale === 'zh'
          ? '请至少填写手机号或邮箱'
          : 'Please provide phone or email',
      )
      return
    }

    const cleanedCompanions = companions
      .map((c) => ({
        ...c,
        name: c.name.trim(),
        phone: c.phone?.trim() ?? '',
        email: c.email?.trim() ?? '',
        company: c.company?.trim() ?? '',
        department: c.department?.trim() ?? '',
        ticketTypeId: c.ticketTypeId || ticketTypeId || undefined,
      }))
      .filter((c) => c.name !== '')

    setSubmitting(true)
    try {
      const res = await registerPublicEvent(event.slug, {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        company: company.trim(),
        department: department.trim(),
        notes: notes.trim(),
        answers,
        ticketTypeId: ticketTypeId || undefined,
        sessionIds,
        companions: cleanedCompanions,
      })
      const list =
        res.registrations && res.registrations.length > 0
          ? res.registrations
          : [res.registration]
      setSubmittedList(list)
      setSubmittedGroupCode(res.groupCode || '')
      setEvent(res.event)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '报名失败')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault()
    if (!event || !lookupContact.trim()) return
    setLookupLoading(true)
    try {
      const res = await lookupPublicTickets(event.slug, lookupContact.trim())
      setLookupResults(res.registrations)
      setLookupSearched(true)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '查询失败')
    } finally {
      setLookupLoading(false)
    }
  }

  async function handleSelfCancel(reg: RegistrationRecord) {
    if (!event) return
    setCancellingId(reg.id)
    try {
      const res = await selfCancelPublicRegistration(
        event.slug,
        reg.id,
        lookupContact.trim(),
      )
      setEvent(res.event)
      setLookupResults((prev) =>
        prev.map((x) => (x.id === reg.id ? res.registration : x)),
      )
      setConfirmCancelReg(null)
      void showToast(
        'success',
        res.promotedCount > 0
          ? t('promotedNotice', { n: res.promotedCount })
          : locale === 'zh'
            ? '已取消报名'
            : 'Registration cancelled',
      )
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '取消失败')
    } finally {
      setCancellingId(null)
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const stats = event?.stats
  const ticketTypes = event?.ticketTypes ?? []
  const activeTicketTypes = ticketTypes.filter((x) => x.isActive)
  const sessions = event?.sessions ?? []
  const selectedTier = ticketTypes.find((x) => x.id === ticketTypeId) ?? null
  const isClosed = event?.status === 'ended' || event?.status === 'cancelled'
  const isFull = Boolean(
    event &&
      (selectedTier
        ? selectedTier.capacity > 0 && selectedTier.remainingSpots <= 0
        : event.capacity > 0 && stats && stats.remainingSpots <= 0),
  )

  return (
    <div
      ref={rootRef}
      className={
        embedParams.embed
          ? 'bg-transparent p-2 text-[var(--text)]'
          : 'min-h-[100dvh] bg-[var(--canvas)] px-4 py-6 text-[var(--text)] sm:py-10'
      }
    >
      <div className="mx-auto w-full max-w-2xl">
        {loading ? (
          <div className="space-y-4 rounded-2xl bg-[var(--block)] p-6">
            <div className="h-32 animate-pulse rounded-xl bg-[var(--fill)]" />
            <div className="h-6 w-2/3 animate-pulse rounded-lg bg-[var(--fill)]" />
            <div className="h-40 animate-pulse rounded-xl bg-[var(--fill)]" />
          </div>
        ) : error || !event ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--danger-soft)] text-[var(--danger-text)]">
              <CalendarCheck2 className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-[var(--text)]">
              {error || (locale === 'zh' ? '活动不存在' : 'Event not found')}
            </h2>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
            {/* 活动顶部横幅（hideHeader=1 时隐藏） */}
            {!embedParams.hideHeader && (
              <div
                className="p-6 text-white"
                style={
                  event.coverImage
                    ? {
                        backgroundImage: `linear-gradient(to bottom, rgba(0,0,0,0.3), rgba(0,0,0,0.62)), url(${event.coverImage})`,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                      }
                    : { backgroundColor: event.coverColor || '#347D1A' }
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-5 items-center rounded-full bg-white/20 px-2.5 text-[11px] font-medium">
                      {t(`type_${event.eventType}`)}
                    </span>
                    <span className="inline-flex h-5 items-center rounded-full bg-black/25 px-2.5 text-[11px] font-medium">
                      {formatCountdown(
                        event.startTime,
                        event.endTime,
                        event.status,
                        locale,
                      )}
                    </span>
                  </div>

                  {/* 自助查询门票 / 取消报名入口 */}
                  <button
                    type="button"
                    data-slot="public-lookup-btn"
                    onClick={() => {
                      setLookupOpen(true)
                      setLookupSearched(false)
                    }}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/20 px-3 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/30"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>{t('lookupTicketsBtn')}</span>
                  </button>
                </div>

                <h1 className="mt-3 text-xl font-bold leading-snug sm:text-2xl">
                  {event.title}
                </h1>
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs opacity-95">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 shrink-0" />
                    {formatEventTimeRange(event.startTime, event.endTime, locale)}
                  </span>
                  {event.location && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      {event.location}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    {stats && stats.remainingSpots < 0
                      ? t('unlimited')
                      : stats && stats.remainingSpots === 0
                        ? event.enableWaitlist
                          ? t('seatsFullWaitlist')
                          : t('seatsFull')
                        : t('seatsRemaining', {
                            n: stats?.remainingSpots ?? 0,
                          })}
                  </span>
                </div>
              </div>
            )}

            <div className="p-5 sm:p-6">
              {embedParams.hideHeader && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] pb-3">
                  <div className="flex items-center gap-2">
                    <EventTypeBadge eventType={event.eventType} />
                    <EventStatusBadge status={event.status} />
                  </div>
                  <button
                    type="button"
                    data-slot="public-lookup-btn"
                    onClick={() => {
                      setLookupOpen(true)
                      setLookupSearched(false)
                    }}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] ev-hover-fill"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>{t('lookupTicketsBtn')}</span>
                  </button>
                </div>
              )}

              {submittedList.length > 0 ? (
                <div className="space-y-5" data-slot="public-submitted-cards">
                  <div className="text-center">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[var(--primary-text)]">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <h2 className="mt-2.5 text-lg font-semibold text-[var(--text)]">
                      {submittedList.length > 1
                        ? locale === 'zh'
                          ? `报名提交成功！共生成 ${submittedList.length} 份参会凭证`
                          : `Submitted! ${submittedList.length} passes generated`
                        : submittedList[0].status === 'approved'
                          ? locale === 'zh'
                            ? '报名成功！您的电子门票已生成'
                            : 'Registration Confirmed!'
                          : submittedList[0].status === 'waitlisted'
                            ? `${t('waitlistConfirmTitle')} · ${t('waitlistRank', { n: submittedList[0].waitlistPosition })}`
                            : t('pendingConfirmTitle')}
                    </h2>
                    {submittedGroupCode && (
                      <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[var(--info-soft)] px-3 py-0.5 font-mono text-xs font-medium text-[var(--info-text)]">
                        <span>
                          {t('groupCodeLabel')}: {submittedGroupCode}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* 同屏展示本人与全部同行人的电子门票卡片 */}
                  <div
                    className={`grid gap-4 ${
                      submittedList.length > 1
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : 'mx-auto max-w-xs grid-cols-1'
                    }`}
                  >
                    {submittedList.map((reg) => {
                      const tUrl = reg.ticketCode
                        ? buildTicketUrl(origin, reg.ticketCode, embedParams)
                        : ''
                      const qrSrc = qrMap[reg.id]
                      return (
                        <div
                          key={reg.id}
                          className="flex flex-col items-center gap-3 rounded-2xl bg-[var(--block-2)] p-4 text-center"
                        >
                          <div className="flex w-full items-center justify-between gap-2 text-xs">
                            <span className="inline-flex h-5 items-center rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)]">
                              {reg.isCompanion
                                ? t('companionTag')
                                : t('primaryTag')}
                            </span>
                            <RegStatusBadge
                              status={reg.status}
                              waitlistPosition={reg.waitlistPosition}
                            />
                          </div>

                          <div className="text-sm font-semibold text-[var(--text)]">
                            {reg.name}
                          </div>
                          {reg.ticketTypeName && (
                            <span className="inline-flex h-5 items-center rounded-full bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]">
                              {reg.ticketTypeName}
                            </span>
                          )}

                          {reg.status === 'approved' && reg.ticketCode ? (
                            <>
                              <QrCodeImage
                                value={tUrl || reg.ticketCode}
                                size={160}
                                alt={reg.ticketCode}
                                onDataUrl={(url) =>
                                  setQrMap((prev) =>
                                    prev[reg.id] === url
                                      ? prev
                                      : { ...prev, [reg.id]: url },
                                  )
                                }
                              />
                              <div className="font-mono text-sm font-bold tracking-wider text-[var(--text)]">
                                {reg.ticketCode}
                              </div>
                              <div className="flex flex-wrap items-center justify-center gap-1.5">
                                {qrSrc && (
                                  <a
                                    href={qrSrc}
                                    download={`${reg.ticketCode}.png`}
                                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)] ev-hover-fill"
                                  >
                                    <Download className="h-3 w-3" />
                                    <span>PNG</span>
                                  </a>
                                )}
                                {tUrl && (
                                  <a
                                    href={tUrl}
                                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-[11px] font-medium text-white ev-hover-primary"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    <span>{t('viewTicket')}</span>
                                  </a>
                                )}
                              </div>
                            </>
                          ) : (
                            <div className="py-4 text-xs text-[var(--text-3)]">
                              {reg.status === 'waitlisted'
                                ? t('waitlistConfirmDesc')
                                : t('pendingConfirmDesc')}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  <div className="ev-no-print flex justify-center">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-4 text-xs font-medium text-[var(--text)] ev-hover-fill"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>{t('printTicket')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  {event.description && (
                    <p className="text-[13px] leading-relaxed text-[var(--text-2)]">
                      {event.description}
                    </p>
                  )}

                  {isClosed ? (
                    <div className="rounded-xl bg-[var(--block-2)] p-4 text-center text-xs text-[var(--text-3)]">
                      {locale === 'zh'
                        ? '本场活动已结束或已取消，不再开放报名。'
                        : 'Registration is closed for this event.'}
                    </div>
                  ) : isFull && !event.enableWaitlist ? (
                    <div className="rounded-xl bg-[var(--warning-soft)] p-4 text-center text-xs text-[var(--warning-text)]">
                      {locale === 'zh'
                        ? '当前所选票种或活动名额已满，感谢关注！'
                        : 'All seats have been filled.'}
                    </div>
                  ) : (
                    <form onSubmit={handleSubmit} className="space-y-5">
                      {/* 1. 多票种选择 */}
                      {ticketTypes.length > 0 && (
                        <div className="space-y-2.5">
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                            <Ticket className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                            <span>{t('selectTicketType')}</span>
                          </label>
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                            {ticketTypes.map((tt) => {
                              const selected = ticketTypeId === tt.id
                              const tierFull =
                                tt.capacity > 0 && tt.remainingSpots <= 0
                              return (
                                <button
                                  key={tt.id}
                                  type="button"
                                  disabled={!tt.isActive}
                                  data-slot={`ticket-tier-${tt.id}`}
                                  onClick={() => setTicketTypeId(tt.id)}
                                  className={`relative flex flex-col justify-between gap-2 rounded-xl p-3.5 text-left transition-all ${
                                    !tt.isActive
                                      ? 'cursor-not-allowed bg-[var(--fill)] opacity-55'
                                      : selected
                                        ? 'bg-[var(--primary-soft)] ring-1.5 ring-[var(--brand)]'
                                        : 'bg-[var(--block-2)] ev-hover-fill'
                                  }`}
                                >
                                  <div>
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="flex min-w-0 items-center gap-1.5">
                                        <span
                                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                                          style={{ backgroundColor: tt.color }}
                                        />
                                        <span className="truncate text-[13px] font-semibold text-[var(--text)]">
                                          {tt.name}
                                        </span>
                                      </span>
                                      <span className="shrink-0 text-xs font-bold text-[var(--primary-text)]">
                                        {tt.priceLabel}
                                      </span>
                                    </div>
                                    {tt.benefits && (
                                      <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-2)]">
                                        {tt.benefits}
                                      </p>
                                    )}
                                  </div>
                                  <div className="text-[11px] font-medium tabular-nums">
                                    {!tt.isActive ? (
                                      <span className="text-[var(--text-3)]">
                                        {t('ticketTypePaused')}
                                      </span>
                                    ) : tt.remainingSpots < 0 ? (
                                      <span className="text-[var(--primary-text)]">
                                        {t('unlimited')}
                                      </span>
                                    ) : tierFull ? (
                                      <span className="text-[var(--warning-text)]">
                                        {event.enableWaitlist
                                          ? t('seatsFullWaitlist')
                                          : t('seatsFull')}
                                      </span>
                                    ) : (
                                      <span className="text-[var(--primary-text)]">
                                        {t('seatsRemaining', {
                                          n: tt.remainingSpots,
                                        })}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {/* 2. 分会场场次勾选 */}
                      {sessions.length > 0 && (
                        <div className="space-y-2.5">
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                            <Clock className="h-3.5 w-3.5 text-[var(--info-text)]" />
                            <span>{t('selectSessions')}</span>
                          </label>
                          <div className="space-y-2">
                            {sessions.map((ses) => {
                              const checked = sessionIds.includes(ses.id)
                              const sesFull =
                                ses.capacity > 0 && ses.remainingSpots <= 0
                              return (
                                <button
                                  key={ses.id}
                                  type="button"
                                  disabled={sesFull && !checked}
                                  onClick={() => toggleSession(ses.id)}
                                  className={`flex w-full items-start gap-2.5 rounded-xl p-3 text-left transition-colors disabled:opacity-55 ${
                                    checked
                                      ? 'bg-[var(--primary-soft)] ring-1 ring-[var(--brand)]'
                                      : 'bg-[var(--block-2)] ev-hover-fill'
                                  }`}
                                >
                                  <span className="flex h-5 shrink-0 items-center">
                                    <span
                                      className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                                        checked
                                          ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                          : 'border-[var(--text-4)] bg-transparent'
                                      }`}
                                    >
                                      {checked && (
                                        <Check className="h-3 w-3 stroke-[2.5]" />
                                      )}
                                    </span>
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-[13px] font-medium text-[var(--text)]">
                                        {ses.title}
                                      </span>
                                      <span
                                        className={`text-[11px] font-medium tabular-nums ${
                                          sesFull
                                            ? 'text-[var(--danger-text)]'
                                            : 'text-[var(--text-3)]'
                                        }`}
                                      >
                                        {sesFull
                                          ? t('sessionFullBadge')
                                          : ses.capacity > 0
                                            ? t('seatsRemaining', {
                                                n: ses.remainingSpots,
                                              })
                                            : t('unlimited')}
                                      </span>
                                    </div>
                                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-[var(--text-3)]">
                                      {ses.timeRange && (
                                        <span>{ses.timeRange}</span>
                                      )}
                                      {ses.roomOrLink && (
                                        <span>{ses.roomOrLink}</span>
                                      )}
                                      {ses.speaker && (
                                        <span>{ses.speaker}</span>
                                      )}
                                    </div>
                                  </div>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {isFull && event.enableWaitlist && (
                        <div className="rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
                          {locale === 'zh'
                            ? '当前所选票种名额已满，提交报名将自动进入该票种候补队列，有名额释放时按顺序自动递补转正。'
                            : 'Selected ticket tier is full. Submitting places you in the automatic waitlist queue.'}
                        </div>
                      )}

                      {/* 3. 主报名人基础信息 */}
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-[var(--text-2)]">
                            {t('publicName')}{' '}
                            <span className="text-[var(--danger)]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="ev-input"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-[var(--text-2)]">
                            {t('publicPhone')}
                          </label>
                          <input
                            type="tel"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            className="ev-input"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-[var(--text-2)]">
                            {t('publicEmail')}
                          </label>
                          <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="ev-input"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-[var(--text-2)]">
                            {t('publicCompany')}
                          </label>
                          <input
                            type="text"
                            value={company}
                            onChange={(e) => setCompany(e.target.value)}
                            className="ev-input"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-[var(--text-2)]">
                          {t('publicDepartment')}
                        </label>
                        <input
                          type="text"
                          value={department}
                          onChange={(e) => setDepartment(e.target.value)}
                          className="ev-input"
                        />
                      </div>

                      {/* 4. 同行人代报名（最多 +4 人，共 5 人） */}
                      <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-xs font-semibold text-[var(--text)]">
                              {t('companionsTitle')} ({companions.length}/4)
                            </h3>
                            <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                              {t('companionsHint')}
                            </p>
                          </div>
                          {companions.length < 4 && (
                            <button
                              type="button"
                              data-slot="add-companion-btn"
                              onClick={addCompanion}
                              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>{t('addCompanion')}</span>
                            </button>
                          )}
                        </div>

                        {companions.length > 0 && (
                          <div className="space-y-2.5">
                            {companions.map((comp, idx) => (
                              <div
                                key={idx}
                                className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-[var(--text-2)]">
                                    {t('companionIndex', { n: idx + 1 })}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => removeCompanion(idx)}
                                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <input
                                    type="text"
                                    required
                                    value={comp.name}
                                    onChange={(e) =>
                                      updateCompanion(idx, {
                                        name: e.target.value,
                                      })
                                    }
                                    placeholder={`${t('publicName')} *`}
                                    className="ev-input"
                                  />
                                  <input
                                    type="tel"
                                    value={comp.phone ?? ''}
                                    onChange={(e) =>
                                      updateCompanion(idx, {
                                        phone: e.target.value,
                                      })
                                    }
                                    placeholder={t('publicPhone')}
                                    className="ev-input"
                                  />
                                  <input
                                    type="email"
                                    value={comp.email ?? ''}
                                    onChange={(e) =>
                                      updateCompanion(idx, {
                                        email: e.target.value,
                                      })
                                    }
                                    placeholder={t('publicEmail')}
                                    className="ev-input"
                                  />
                                  {activeTicketTypes.length > 0 ? (
                                    <AppSelect
                                      value={comp.ticketTypeId || ticketTypeId}
                                      onValueChange={(v) =>
                                        updateCompanion(idx, {
                                          ticketTypeId: v,
                                        })
                                      }
                                      options={activeTicketTypes.map((tt) => ({
                                        value: tt.id,
                                        label: `${tt.name} (${tt.priceLabel})`,
                                      }))}
                                    />
                                  ) : (
                                    <input
                                      type="text"
                                      value={comp.company ?? ''}
                                      onChange={(e) =>
                                        updateCompanion(idx, {
                                          company: e.target.value,
                                        })
                                      }
                                      placeholder={t('publicCompany')}
                                      className="ev-input"
                                    />
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {event.customFields.length > 0 && (
                        <div className="border-t border-[var(--separator)] pt-4">
                          <CustomFieldsInput
                            fields={event.customFields}
                            answers={answers}
                            onChange={setAnswers}
                          />
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-[var(--text-2)]">
                          {t('publicNotes')}
                        </label>
                        <textarea
                          rows={2}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          className="ev-textarea"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--brand)] text-sm font-semibold text-white transition-colors ev-hover-primary disabled:opacity-60"
                      >
                        {submitting
                          ? t('submitting')
                          : isFull && event.enableWaitlist
                            ? t('joinWaitlist')
                            : companions.length > 0
                              ? `${t('submitRegistration')} (${companions.length + 1})`
                              : t('submitRegistration')}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 参会人自助查询门票与取消报名弹窗 */}
      <Modal
        open={lookupOpen}
        onOpenChange={setLookupOpen}
        title={t('lookupTitle')}
        description={event?.title}
        maxWidthClassName="max-w-lg"
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-[var(--text-2)]">
            {t('lookupSubtitle')}
          </p>

          <form onSubmit={handleLookup} className="flex items-center gap-2">
            <input
              type="text"
              value={lookupContact}
              onChange={(e) => setLookupContact(e.target.value)}
              placeholder={t('lookupContactPlaceholder')}
              data-slot="lookup-contact-input"
              className="ev-input flex-1"
            />
            <button
              type="submit"
              disabled={lookupLoading || !lookupContact.trim()}
              data-slot="lookup-submit-btn"
              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ev-hover-primary disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              <span>{t('lookupSearchBtn')}</span>
            </button>
          </form>

          {lookupSearched &&
            (lookupResults.length === 0 ? (
              <div className="rounded-xl bg-[var(--block-2)] px-4 py-6 text-center text-xs text-[var(--text-3)]">
                {t('lookupEmpty')}
              </div>
            ) : (
              <div
                className="space-y-2.5"
                data-slot="lookup-results-list"
              >
                {lookupResults.map((reg) => {
                  const tUrl = reg.ticketCode
                    ? buildTicketUrl(origin, reg.ticketCode, embedParams)
                    : ''
                  const cUrl =
                    reg.checkedIn && event?.enableCertificate && reg.ticketCode
                      ? buildCertificateUrl(origin, reg.ticketCode, embedParams)
                      : ''
                  const canCancel =
                    (reg.status === 'approved' ||
                      reg.status === 'waitlisted' ||
                      reg.status === 'pending') &&
                    !reg.checkedIn
                  return (
                    <div
                      key={reg.id}
                      className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-[var(--text)]">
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
                          {reg.isCompanion && (
                            <span className="inline-flex h-5 items-center rounded-full bg-[var(--info-soft)] px-2 text-[10px] font-medium text-[var(--info-text)]">
                              {t('companionTag')}
                            </span>
                          )}
                        </div>
                        {reg.ticketCode && (
                          <span className="font-mono text-xs font-semibold text-[var(--text-2)]">
                            {reg.ticketCode}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        {cUrl && (
                          <a
                            href={cUrl}
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                          >
                            <Award className="h-3.5 w-3.5" />
                            <span>{t('viewCertificate')}</span>
                          </a>
                        )}
                        {tUrl && reg.status === 'approved' && (
                          <a
                            href={tUrl}
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>{t('viewTicket')}</span>
                          </a>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            disabled={cancellingId === reg.id}
                            onClick={() => setConfirmCancelReg(reg)}
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>{t('cancelEnroll')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}
        </div>
      </Modal>

      <Modal
        open={Boolean(confirmCancelReg)}
        onOpenChange={(open) => {
          if (!open && cancellingId === null) setConfirmCancelReg(null)
        }}
        title={t('ticketSelfCancelConfirmTitle')}
        maxWidthClassName="max-w-sm"
        zIndexClassName="z-[70]"
        footer={
          <>
            <button
              type="button"
              disabled={cancellingId !== null}
              onClick={() => setConfirmCancelReg(null)}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] ev-hover-fill disabled:opacity-50"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={cancellingId !== null}
              onClick={() => {
                if (confirmCancelReg) void handleSelfCancel(confirmCancelReg)
              }}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--danger-text)] px-3.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {t('confirm')}
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-[var(--text-2)]">
          {t('ticketSelfCancelConfirmDesc')}
        </p>
      </Modal>
    </div>
  )
}
