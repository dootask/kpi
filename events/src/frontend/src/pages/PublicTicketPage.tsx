import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Award,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  MapPin,
  Printer,
  Star,
  Ticket,
  Users,
  XCircle,
} from 'lucide-react'
import { RegStatusBadge } from '@/components/EventBadges'
import { Modal } from '@/components/Modal'
import { QrCodeImage } from '@/components/QrCodeImage'
import {
  cancelPublicTicket,
  fetchPublicTicket,
  submitPublicFeedback,
} from '@/lib/api'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import {
  attachEmbedResizeReporter,
  buildCertificateUrl,
  buildTicketUrl,
  parseEmbedSearchParams,
} from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type { EventRecord, FeedbackRecord, RegistrationRecord } from '@/lib/types'
import { formatEventTimeRange, formatTimestamp } from '@/lib/utils'

export function PublicTicketPage({ code }: { code: string }) {
  const { t, locale } = useLocale()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const embedParams = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseEmbedSearchParams(window.location.search)
        : { embed: false, hideHeader: false, theme: null, lang: null },
    [],
  )

  const [data, setData] = useState<{
    registration: RegistrationRecord
    event: EventRecord
    groupRegistrations: Array<RegistrationRecord>
    certificateEligible: boolean
    feedback: FeedbackRecord | null
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [qrUrl, setQrUrl] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false)
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [savingFeedback, setSavingFeedback] = useState(false)

  useEffect(() => {
    if (embedParams.theme) applyDocumentTheme(embedParams.theme)
    if (embedParams.lang) setAppLocale(embedParams.lang)
    if (embedParams.embed) document.documentElement.classList.add('ev-embed')
  }, [embedParams])

  useEffect(() => {
    return attachEmbedResizeReporter(rootRef.current, embedParams.embed)
  }, [embedParams.embed, data, loading])

  useEffect(() => {
    let active = true
    setLoading(true)
    fetchPublicTicket(code)
      .then((res) => {
        if (!active) return
        setData(res)
        if (res.feedback) {
          setRating(res.feedback.rating)
          setComment(res.feedback.comment)
        }
        setLoading(false)
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : '未找到电子门票')
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [code])

  async function handleCancel() {
    if (!data) return
    setCancelling(true)
    try {
      const res = await cancelPublicTicket(data.registration.ticketCode)
      setData((prev) =>
        prev ? { ...prev, registration: res.registration } : prev,
      )
      setCancelConfirmOpen(false)
      void showToast(
        'success',
        res.promotedCount > 0
          ? t('promotedNotice', { n: res.promotedCount })
          : locale === 'zh'
            ? '已取消本次报名'
            : 'Registration cancelled',
      )
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '取消失败')
    } finally {
      setCancelling(false)
    }
  }

  async function handleFeedback(e: React.FormEvent) {
    e.preventDefault()
    if (!data) return
    setSavingFeedback(true)
    try {
      const res = await submitPublicFeedback(
        data.registration.ticketCode,
        rating,
        comment,
      )
      setData((prev) => (prev ? { ...prev, feedback: res.feedback } : prev))
      void showToast('success', t('feedbackSubmitted'))
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '提交失败')
    } finally {
      setSavingFeedback(false)
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const pageUrl = typeof window !== 'undefined' ? window.location.href : code
  const certUrl =
    data?.certificateEligible && data.registration.ticketCode
      ? buildCertificateUrl(origin, data.registration.ticketCode, embedParams)
      : ''
  const sessionTitleMap = new Map(
    (data?.event.sessions ?? []).map((s) => [s.id, s.title]),
  )

  return (
    <div
      ref={rootRef}
      className={
        embedParams.embed
          ? 'bg-transparent p-2 text-[var(--text)]'
          : 'min-h-[100dvh] bg-[var(--canvas)] px-4 py-8 text-[var(--text)]'
      }
    >
      <div className="mx-auto w-full max-w-md space-y-4">
        {loading ? (
          <div className="h-96 animate-pulse rounded-2xl bg-[var(--block)]" />
        ) : error || !data ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--danger-soft)] text-[var(--danger-text)]">
              <Ticket className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-[var(--text)]">
              {error}
            </h2>
          </div>
        ) : (
          <>
            <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
              <div
                className="p-5 text-white"
                style={{ backgroundColor: data.event.coverColor || '#347D1A' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium opacity-90">
                    {t('ticketTitle')}
                  </span>
                  {data.registration.checkedIn ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-medium">
                      <CheckCircle2 className="h-3 w-3" />
                      {t('checkedInBadge')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-black/25 px-2.5 py-0.5 text-[11px] font-medium">
                      {t(`regStatus_${data.registration.status}`)}
                    </span>
                  )}
                </div>
                <h1 className="mt-2 text-lg font-bold leading-snug">
                  {data.event.title}
                </h1>
                <div className="mt-3 space-y-1 text-xs opacity-95">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {formatEventTimeRange(
                        data.event.startTime,
                        data.event.endTime,
                        locale,
                      )}
                    </span>
                  </div>
                  {data.event.location && (
                    <div className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span>{data.event.location}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-4 p-6">
                <div className="flex flex-col items-center gap-3 rounded-2xl bg-[var(--block-2)] py-5">
                  <QrCodeImage
                    value={pageUrl}
                    size={200}
                    alt={data.registration.ticketCode}
                    onDataUrl={setQrUrl}
                  />
                  <div className="font-mono text-lg font-bold tracking-wider text-[var(--text)]">
                    {data.registration.ticketCode}
                  </div>
                  <p className="text-xs text-[var(--text-3)]">
                    {t('ticketScanHint')}
                  </p>
                </div>

                {/* 解锁电子参会证书横幅 */}
                {certUrl && (
                  <a
                    href={certUrl}
                    data-slot="ticket-certificate-link"
                    className="ev-no-print flex items-center justify-between gap-3 rounded-xl bg-[var(--primary-soft)] px-4 py-3 text-xs font-semibold text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                  >
                    <span className="flex items-center gap-2">
                      <Award className="h-4 w-4 shrink-0" />
                      <span>{t('unlockCertificateBtn')}</span>
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </a>
                )}

                <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-3)]">
                      {t('colAttendee')}
                    </span>
                    <span className="font-medium text-[var(--text)]">
                      {data.registration.name}
                    </span>
                  </div>
                  {data.registration.ticketTypeName && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-3)]">
                        {t('selectTicketType')}
                      </span>
                      <span className="font-medium text-[var(--primary-text)]">
                        {data.registration.ticketTypeName}
                      </span>
                    </div>
                  )}
                  {(data.registration.company ||
                    data.registration.department) && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-3)]">
                        {t('publicCompany')}
                      </span>
                      <span className="text-[var(--text)]">
                        {[
                          data.registration.company,
                          data.registration.department,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  )}
                  {data.registration.sessionIds.length > 0 && (
                    <div className="flex items-start justify-between gap-2">
                      <span className="shrink-0 text-[var(--text-3)]">
                        {t('sessionsTitle')}
                      </span>
                      <span className="text-right text-[var(--text)]">
                        {data.registration.sessionIds
                          .map((id) => sessionTitleMap.get(id) ?? id)
                          .join(' / ')}
                      </span>
                    </div>
                  )}
                  {data.registration.groupCode && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-3)]">
                        {t('groupCodeLabel')}
                      </span>
                      <span className="font-mono text-[var(--text)]">
                        {data.registration.groupCode}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-3)]">
                      {t('colStatus')}
                    </span>
                    <RegStatusBadge
                      status={data.registration.status}
                      waitlistPosition={data.registration.waitlistPosition}
                    />
                  </div>
                  {data.registration.checkedIn &&
                    data.registration.checkedInAt > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-3)]">
                          {t('checkinDoneAt')}
                        </span>
                        <span className="font-medium text-[var(--primary-text)] tabular-nums">
                          {formatTimestamp(
                            data.registration.checkedInAt,
                            locale,
                          )}
                        </span>
                      </div>
                    )}
                </div>

                {/* 同行人同组电子门票列表 */}
                {data.groupRegistrations.length > 1 && (
                  <div className="ev-no-print space-y-2 rounded-xl bg-[var(--block-2)] p-4">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <Users className="h-3.5 w-3.5 text-[var(--info-text)]" />
                      <span>
                        {t('companionsTitle')} ({data.groupRegistrations.length})
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {data.groupRegistrations.map((sib) => {
                        const isCurrent = sib.id === data.registration.id
                        return (
                          <div
                            key={sib.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-medium text-[var(--text)]">
                              {sib.name}
                              {sib.ticketTypeName
                                ? ` · ${sib.ticketTypeName}`
                                : ''}
                            </span>
                            {isCurrent ? (
                              <span className="text-[11px] text-[var(--primary-text)]">
                                {locale === 'zh' ? '当前门票' : 'Current'}
                              </span>
                            ) : sib.ticketCode ? (
                              <a
                                href={buildTicketUrl(
                                  origin,
                                  sib.ticketCode,
                                  embedParams,
                                )}
                                className="font-mono text-[11px] text-[var(--info-text)] hover:underline"
                              >
                                {sib.ticketCode}
                              </a>
                            ) : (
                              <RegStatusBadge
                                status={sib.status}
                                waitlistPosition={sib.waitlistPosition}
                              />
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                <div className="ev-no-print flex flex-wrap items-center justify-center gap-2 pt-1">
                  {qrUrl && (
                    <a
                      href={qrUrl}
                      download={`${data.registration.ticketCode}.png`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] ev-hover-fill"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t('downloadPng')}</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white ev-hover-primary"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>{t('printTicket')}</span>
                  </button>
                  {data.registration.status === 'approved' &&
                    !data.registration.checkedIn && (
                      <button
                        type="button"
                        disabled={cancelling}
                        onClick={() => setCancelConfirmOpen(true)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-3.5 text-xs font-medium text-[var(--danger-text)] disabled:opacity-60"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>{t('ticketSelfCancel')}</span>
                      </button>
                    )}
                </div>
              </div>
            </div>

            {/* 门票页内置满意度回访卡片 */}
            {data.event.enableFeedback &&
              data.registration.status === 'approved' && (
                <div className="ev-no-print rounded-2xl bg-[var(--block)] p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('feedbackTitle')}
                      </h2>
                      <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {t('feedbackSubtitle')}
                      </p>
                    </div>
                    {data.feedback && (
                      <span className="inline-flex h-5 items-center rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]">
                        {t('feedbackSubmitted')}
                      </span>
                    )}
                  </div>

                  <form
                    onSubmit={handleFeedback}
                    className="mt-3 space-y-3"
                  >
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRating(star)}
                          aria-label={`${star} stars`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg transition-transform hover:scale-110"
                        >
                          <Star
                            className={`h-5 w-5 ${
                              star <= rating
                                ? 'fill-[#F5A524] text-[#F5A524]'
                                : 'text-[var(--text-4)]'
                            }`}
                          />
                        </button>
                      ))}
                      <span className="ml-1 text-xs font-semibold tabular-nums text-[var(--text)]">
                        {rating}.0
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder={t('feedbackCommentPlaceholder')}
                      className="ev-textarea"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingFeedback}
                        className="inline-flex h-8 items-center rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white ev-hover-primary disabled:opacity-60"
                      >
                        {data.feedback
                          ? t('feedbackUpdateBtn')
                          : t('feedbackSubmitBtn')}
                      </button>
                    </div>
                  </form>
                </div>
              )}
          </>
        )}
      </div>

      <Modal
        open={cancelConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !cancelling) setCancelConfirmOpen(false)
        }}
        title={t('ticketSelfCancelConfirmTitle')}
        maxWidthClassName="max-w-sm"
        footer={
          <>
            <button
              type="button"
              disabled={cancelling}
              onClick={() => setCancelConfirmOpen(false)}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] ev-hover-fill disabled:opacity-50"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={cancelling}
              onClick={() => void handleCancel()}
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
