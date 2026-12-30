import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Award,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  MapPin,
  Printer,
  ShieldCheck,
  Star,
} from 'lucide-react'
import { fetchPublicCertificate, submitPublicFeedback } from '@/lib/api'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import { buildTicketUrl, parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type { EventRecord, FeedbackRecord, RegistrationRecord } from '@/lib/types'
import { formatEventTimeRange } from '@/lib/utils'

type Orientation = 'landscape' | 'portrait'

function renderCertificateToCanvas(
  data: {
    certificateNumber: string
    issuer: string
    registration: RegistrationRecord
    event: EventRecord
  },
  orientation: Orientation,
  locale: 'zh' | 'en',
): string {
  const isLand = orientation === 'landscape'
  const w = isLand ? 2000 : 1440
  const h = isLand ? 1400 : 2000
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''

  const accent = data.event.coverColor || '#347D1A'

  // Crisp ivory parchment background
  ctx.fillStyle = '#FCFBF7'
  ctx.fillRect(0, 0, w, h)

  // Soft corner radial glow
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.25, 40, w * 0.5, h * 0.4, w * 0.65)
  grad.addColorStop(0, 'rgba(132, 197, 106, 0.12)')
  grad.addColorStop(1, 'rgba(252, 251, 247, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  // Double classic geometric border
  ctx.strokeStyle = accent
  ctx.lineWidth = 10
  ctx.strokeRect(56, 56, w - 112, h - 112)

  ctx.strokeStyle = 'rgba(31, 35, 41, 0.14)'
  ctx.lineWidth = 3
  ctx.strokeRect(80, 80, w - 160, h - 160)

  // Top accent ribbon bar
  ctx.fillStyle = accent
  ctx.fillRect(w / 2 - 120, 80, 240, 12)

  ctx.textAlign = 'center'

  // Heading
  ctx.fillStyle = accent
  ctx.font = '600 28px "Helvetica Neue", Helvetica, "PingFang SC", sans-serif'
  ctx.fillText(
    locale === 'zh' ? 'CERTIFICATE OF ATTENDANCE' : 'OFFICIAL CERTIFICATE',
    w / 2,
    isLand ? 200 : 240,
  )

  ctx.fillStyle = '#1F2329'
  ctx.font = '700 68px "Helvetica Neue", Helvetica, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(
    locale === 'zh' ? '参会荣誉证书' : 'Certificate of Attendance',
    w / 2,
    isLand ? 290 : 340,
  )

  // Subtitle
  ctx.fillStyle = '#646A73'
  ctx.font = '400 28px "Helvetica Neue", Helvetica, "PingFang SC", sans-serif'
  ctx.fillText(
    locale === 'zh'
      ? '兹证明以下嘉宾已正式出席并完成本场活动签到，特发此证，以资纪念。'
      : 'This certifies that the attendee below officially checked in and participated in this event.',
    w / 2,
    isLand ? 375 : 445,
  )

  // Attendee Name
  ctx.fillStyle = '#1F2329'
  ctx.font = '700 92px "Helvetica Neue", Helvetica, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(data.registration.name, w / 2, isLand ? 530 : 650)

  // Decorative divider under name
  ctx.strokeStyle = accent
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(w / 2 - 220, isLand ? 565 : 695)
  ctx.lineTo(w / 2 + 220, isLand ? 565 : 695)
  ctx.stroke()

  // Organization & Ticket Tier
  const orgLine = [
    data.registration.company,
    data.registration.department,
    data.registration.ticketTypeName,
  ]
    .filter(Boolean)
    .join('  ·  ')
  if (orgLine) {
    ctx.fillStyle = '#646A73'
    ctx.font = '500 32px "Helvetica Neue", Helvetica, "PingFang SC", sans-serif'
    ctx.fillText(orgLine, w / 2, isLand ? 630 : 770)
  }

  // Event Title Box
  ctx.fillStyle = '#1F2329'
  ctx.font = '700 46px "Helvetica Neue", Helvetica, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(data.event.title, w / 2, isLand ? 770 : 960, w - 260)

  // Event Date & Location
  const metaLine = [
    formatEventTimeRange(data.event.startTime, data.event.endTime, locale),
    data.event.location,
  ]
    .filter(Boolean)
    .join('   |   ')
  ctx.fillStyle = '#646A73'
  ctx.font = '400 28px "Helvetica Neue", Helvetica, "PingFang SC", sans-serif'
  ctx.fillText(metaLine, w / 2, isLand ? 845 : 1050, w - 260)

  // Footer info (left: certificate no + ticket, right: issuer + circular seal)
  const footerY = isLand ? 1160 : 1700
  ctx.textAlign = 'left'
  ctx.fillStyle = '#8F959E'
  ctx.font = '500 24px "Helvetica Neue", Helvetica, "PingFang SC", sans-serif'
  ctx.fillText(
    `${locale === 'zh' ? '证书编号' : 'Certificate No.'}: ${data.certificateNumber}`,
    160,
    footerY,
  )
  ctx.fillText(
    `${locale === 'zh' ? '电子票号' : 'Ticket Code'}: ${data.registration.ticketCode}`,
    160,
    footerY + 42,
  )

  ctx.textAlign = 'right'
  ctx.fillStyle = '#1F2329'
  ctx.font = '600 32px "Helvetica Neue", Helvetica, "PingFang SC", sans-serif'
  ctx.fillText(data.issuer, w - 160, footerY)
  ctx.fillStyle = '#8F959E'
  ctx.font = '400 24px "Helvetica Neue", Helvetica, "PingFang SC", sans-serif'
  ctx.fillText(
    data.event.startTime.slice(0, 10),
    w - 160,
    footerY + 42,
  )

  // Circular verification seal on right
  const sealX = w - 280
  const sealY = footerY - 125
  ctx.save()
  ctx.translate(sealX, sealY)
  ctx.rotate(-0.18)
  ctx.strokeStyle = 'rgba(209, 44, 50, 0.72)'
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.arc(0, 0, 86, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.arc(0, 0, 72, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = 'rgba(209, 44, 50, 0.78)'
  ctx.textAlign = 'center'
  ctx.font = '700 22px "Helvetica Neue", Helvetica, "PingFang SC", sans-serif'
  ctx.fillText(locale === 'zh' ? '官方认证' : 'VERIFIED', 0, -6)
  ctx.font = '600 18px "Helvetica Neue", Helvetica, "PingFang SC", sans-serif'
  ctx.fillText(locale === 'zh' ? '活动组委会' : 'ATTENDANCE', 0, 24)
  ctx.restore()

  return canvas.toDataURL('image/png')
}

export function CertificatePage({ code }: { code: string }) {
  const { t, locale } = useLocale()
  const embedParams = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseEmbedSearchParams(window.location.search)
        : { embed: false, hideHeader: false, theme: null, lang: null },
    [],
  )

  const [data, setData] = useState<{
    certificateNumber: string
    issuer: string
    registration: RegistrationRecord
    event: EventRecord
    feedback: FeedbackRecord | null
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [orientation, setOrientation] = useState<Orientation>('landscape')
  const [rating, setRating] = useState<number>(5)
  const [comment, setComment] = useState('')
  const [savingFeedback, setSavingFeedback] = useState(false)
  const certCardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (embedParams.theme) applyDocumentTheme(embedParams.theme)
    if (embedParams.lang) setAppLocale(embedParams.lang)
  }, [embedParams])

  useEffect(() => {
    let active = true
    setLoading(true)
    fetchPublicCertificate(code)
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
        setError(err instanceof Error ? err.message : '证书暂不可用')
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [code])

  function handleExportPng() {
    if (!data) return
    const url = renderCertificateToCanvas(data, orientation, locale)
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.download = `${data.certificateNumber}-${orientation}.png`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    void showToast(
      'success',
      locale === 'zh' ? '高清电子证书 PNG 已导出' : 'Certificate PNG downloaded',
    )
  }

  async function handleSubmitFeedback(e: React.FormEvent) {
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
  const ticketUrl = data
    ? buildTicketUrl(origin, data.registration.ticketCode, embedParams)
    : ''

  return (
    <div className="min-h-[100dvh] bg-[var(--canvas)] px-4 py-6 text-[var(--text)] sm:py-10">
      <div className="mx-auto w-full max-w-4xl space-y-6">
        {loading ? (
          <div className="h-[460px] animate-pulse rounded-2xl bg-[var(--block)]" />
        ) : error || !data ? (
          <div className="mx-auto max-w-md rounded-2xl bg-[var(--block)] p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--warning-soft)] text-[var(--warning-text)]">
              <Award className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-[var(--text)]">
              {error}
            </h2>
            <p className="mt-2 text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '完成活动现场扫码签到后，系统将自动为您签发专属电子参会证书。'
                : 'Your attendance certificate unlocks automatically once checked in at the venue.'}
            </p>
          </div>
        ) : (
          <>
            {/* 顶部工具栏（打印时隐藏） */}
            <div className="ev-no-print flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors select-none ${
                    orientation === 'landscape'
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    orientation === 'landscape'
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {t('certLandscape')}
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors select-none ${
                    orientation === 'portrait'
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    orientation === 'portrait'
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {t('certPortrait')}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {ticketUrl && (
                  <a
                    href={ticketUrl}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>{t('viewTicket')}</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleExportPng}
                  data-slot="cert-download-png"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('certDownloadPng')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ev-hover-primary"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{t('certPrintPdf')}</span>
                </button>
              </div>
            </div>

            {/* 精致电子参会证书画布 */}
            <div
              ref={certCardRef}
              data-slot="certificate-canvas"
              className={`relative mx-auto overflow-hidden rounded-2xl bg-[#FCFBF7] text-[#1F2329] shadow-[0_12px_40px_rgba(15,23,42,0.10)] ${
                orientation === 'landscape'
                  ? 'w-full max-w-4xl p-6 sm:p-10'
                  : 'w-full max-w-xl p-6 sm:p-10'
              }`}
            >
              {/* 顶部柔和品牌光晕 */}
              <div
                className="pointer-events-none absolute inset-0 opacity-60"
                style={{
                  background:
                    'radial-gradient(circle at 50% 0%, rgba(132,197,106,0.18), transparent 60%)',
                }}
              />

              {/* 双层经典证书边框 */}
              <div
                className="relative flex flex-col justify-between rounded-xl border-4 p-6 sm:p-10"
                style={{
                  borderColor: data.event.coverColor || '#347D1A',
                  minHeight: orientation === 'landscape' ? '490px' : '680px',
                }}
              >
                <div className="pointer-events-none absolute inset-2 rounded-lg border border-black/10" />

                {/* 顶标 */}
                <div className="relative z-10 text-center">
                  <div
                    className="mx-auto mb-5 h-1.5 w-24 rounded-full"
                    style={{
                      backgroundColor: data.event.coverColor || '#347D1A',
                    }}
                  />
                  <div
                    className="text-[11px] font-semibold tracking-[0.22em] uppercase"
                    style={{ color: data.event.coverColor || '#347D1A' }}
                  >
                    {t('certAwardSubheading')}
                  </div>
                  <h1 className="mt-2 text-2xl font-bold tracking-wide text-[#1F2329] sm:text-4xl">
                    {t('certAwardHeading')}
                  </h1>
                  <p className="mx-auto mt-3 max-w-lg text-xs leading-relaxed text-[#646A73] sm:text-sm">
                    {t('certVerifyText')}
                  </p>
                </div>

                {/* 参会人主体 */}
                <div className="relative z-10 my-6 text-center">
                  <div className="text-3xl font-bold tracking-wider text-[#1F2329] sm:text-5xl">
                    {data.registration.name}
                  </div>
                  <div
                    className="mx-auto mt-3 h-0.5 w-36 rounded-full"
                    style={{
                      backgroundColor: data.event.coverColor || '#347D1A',
                    }}
                  />
                  {(data.registration.company ||
                    data.registration.department ||
                    data.registration.ticketTypeName) && (
                    <div className="mt-3 text-xs font-medium text-[#646A73] sm:text-sm">
                      {[
                        data.registration.company,
                        data.registration.department,
                        data.registration.ticketTypeName,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}

                  <div className="mt-6 rounded-xl bg-black/[0.03] px-5 py-4">
                    <div className="text-base font-bold text-[#1F2329] sm:text-xl">
                      {data.event.title}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-[#646A73]">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5" />
                        {formatEventTimeRange(
                          data.event.startTime,
                          data.event.endTime,
                          locale,
                        )}
                      </span>
                      {data.event.location && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5" />
                          {data.event.location}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* 底部编号与矢量印章 */}
                <div className="relative z-10 flex flex-wrap items-end justify-between gap-4 border-t border-black/10 pt-5 text-xs">
                  <div className="space-y-1 text-[#646A73]">
                    <div className="flex items-center gap-1.5 font-mono font-semibold text-[#1F2329]">
                      <ShieldCheck
                        className="h-4 w-4"
                        style={{ color: data.event.coverColor || '#347D1A' }}
                      />
                      <span>{data.certificateNumber}</span>
                    </div>
                    <div>
                      {t('ticketCodeLabel')}: {data.registration.ticketCode}
                    </div>
                  </div>

                  <div className="relative flex items-center gap-4">
                    <div className="text-right">
                      <div className="text-sm font-semibold text-[#1F2329]">
                        {data.issuer}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#646A73]">
                        {t('certIssuedBy')} · {data.event.startTime.slice(0, 10)}
                      </div>
                    </div>

                    {/* 矢量圆形认证印章 */}
                    <svg
                      viewBox="0 0 120 120"
                      className="h-20 w-20 shrink-0 -rotate-12 select-none"
                      aria-hidden="true"
                    >
                      <circle
                        cx="60"
                        cy="60"
                        r="54"
                        fill="none"
                        stroke="#D12C32"
                        strokeWidth="4"
                        opacity="0.78"
                      />
                      <circle
                        cx="60"
                        cy="60"
                        r="45"
                        fill="none"
                        stroke="#D12C32"
                        strokeWidth="1.5"
                        strokeDasharray="4 3"
                        opacity="0.65"
                      />
                      <text
                        x="60"
                        y="56"
                        textAnchor="middle"
                        fill="#D12C32"
                        fontSize="14"
                        fontWeight="700"
                        opacity="0.82"
                      >
                        {locale === 'zh' ? '官方认证' : 'VERIFIED'}
                      </text>
                      <text
                        x="60"
                        y="75"
                        textAnchor="middle"
                        fill="#D12C32"
                        fontSize="10"
                        fontWeight="600"
                        opacity="0.78"
                      >
                        {locale === 'zh' ? '活动组委会' : 'ATTENDANCE'}
                      </text>
                    </svg>
                  </div>
                </div>
              </div>
            </div>

            {/* 会后满意度回访卡片（打印时隐藏） */}
            {data.event.enableFeedback && (
              <div className="ev-no-print mx-auto w-full max-w-4xl rounded-2xl bg-[var(--block)] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--text)]">
                      {t('feedbackTitle')}
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-3)]">
                      {t('feedbackSubtitle')}
                    </p>
                  </div>
                  {data.feedback && (
                    <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{t('feedbackSubmitted')}</span>
                    </span>
                  )}
                </div>

                <form
                  onSubmit={handleSubmitFeedback}
                  className="mt-4 space-y-4"
                  data-slot="certificate-feedback-form"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('feedbackRatingLabel')}
                    </span>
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
                            className={`h-6 w-6 transition-colors ${
                              star <= rating
                                ? 'fill-[#F5A524] text-[#F5A524]'
                                : 'text-[var(--text-4)]'
                            }`}
                          />
                        </button>
                      ))}
                      <span className="ml-1 text-sm font-semibold tabular-nums text-[var(--text)]">
                        {rating}.0
                      </span>
                    </div>
                  </div>

                  <textarea
                    rows={3}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder={t('feedbackCommentPlaceholder')}
                    className="ev-textarea"
                  />

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingFeedback}
                      className="inline-flex h-9 items-center justify-center rounded-full bg-[var(--brand)] px-5 text-xs font-semibold text-white transition-colors ev-hover-primary disabled:opacity-60"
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
    </div>
  )
}
