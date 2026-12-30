import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  Lock,
  MessageSquareWarning,
  PenTool,
  Printer,
  ShieldCheck,
  Stamp,
  X,
} from 'lucide-react'
import { DocTypeBadge, QuoteStatusBadge, VersionPill } from '@/components/QuoteBadges'
import { SignaturePad } from '@/components/SignaturePad'
import {
  confirmPublicQuote,
  fetchPublicQuote,
  requestRevisionPublicQuote,
} from '@/lib/api'
import {
  connectStandaloneEscape,
  useBackLayer,
} from '@/lib/back-intercept'
import { formatDateTime, formatMoney, toRmbUppercase } from '@/lib/domain'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import { parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type { PublicQuote } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

const PrintQuoteModal = lazy(() =>
  import('@/components/PrintQuoteModal').then((m) => ({
    default: m.PrintQuoteModal,
  })),
)

interface PublicQuotePageProps {
  shareToken: string
}

export function PublicQuotePage({ shareToken }: PublicQuotePageProps) {
  const { t } = useLocale()
  const embedParams = parseEmbedSearchParams(
    typeof window !== 'undefined' ? window.location.search : '',
  )

  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [requiresPasscode, setRequiresPasscode] = useState(false)
  const [passcodeMeta, setPasscodeMeta] = useState<{
    quoteNo: string
    title: string
    companyName: string
  } | null>(null)
  const [passcodeInput, setPasscodeInput] = useState('')
  const [activePasscode, setActivePasscode] = useState('')
  const [wrongPasscode, setWrongPasscode] = useState(false)
  const [quote, setQuote] = useState<PublicQuote | null>(null)

  // Confirmation modal state
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [signerName, setSignerName] = useState('')
  const [signerContact, setSignerContact] = useState('')
  const [signerRemark, setSignerRemark] = useState('')
  const [signMode, setSignMode] = useState<'handwritten' | 'stamp'>('handwritten')
  const [signatureData, setSignatureData] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Revision feedback modal state
  const [reviseOpen, setReviseOpen] = useState(false)
  const [requesterName, setRequesterName] = useState('')
  const [revisionComment, setRevisionComment] = useState('')

  // Print modal
  const [printOpen, setPrintOpen] = useState(false)

  const embedRootRef = useRef<HTMLDivElement | null>(null)
  const confirmPresence = useAnimatedPresence(confirmOpen, 180)
  const revisePresence = useAnimatedPresence(reviseOpen, 180)

  useBackLayer(confirmOpen, () => setConfirmOpen(false))
  useBackLayer(reviseOpen, () => setReviseOpen(false))

  useEffect(() => {
    return connectStandaloneEscape()
  }, [])

  useEffect(() => {
    if (embedParams.embed) {
      document.documentElement.classList.add('qt-embed')
    }
    if (embedParams.theme) {
      applyDocumentTheme(embedParams.theme)
    }
    if (embedParams.lang) {
      setAppLocale(embedParams.lang)
    }
  }, [embedParams.embed, embedParams.theme, embedParams.lang])

  useEffect(() => {
    if (
      !embedParams.embed ||
      typeof window === 'undefined' ||
      window.parent === window
    ) {
      return
    }
    const el = embedRootRef.current
    if (!el) return

    let timer: ReturnType<typeof setTimeout> | null = null
    let lastHeight = -1

    const reportHeight = () => {
      const next = Math.ceil(el.getBoundingClientRect().height)
      if (next > 0 && next !== lastHeight) {
        lastHeight = next
        window.parent.postMessage(
          { type: 'dootask:quotes:resize', height: next },
          '*',
        )
      }
    }

    const scheduleReport = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(reportHeight, 50)
    }

    reportHeight()

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleReport)
      ro.observe(el)
    }
    window.addEventListener('resize', scheduleReport)

    return () => {
      if (timer) clearTimeout(timer)
      ro?.disconnect()
      window.removeEventListener('resize', scheduleReport)
    }
  }, [embedParams.embed, loading, notFound, requiresPasscode, quote?.quoteNo])

  const loadQuote = useCallback(
    async (code?: string) => {
      setLoading(true)
      setNotFound(false)
      try {
        const res = await fetchPublicQuote(shareToken, code)
        if (res.requiresPasscode) {
          setRequiresPasscode(true)
          setWrongPasscode(Boolean(res.invalidPasscode))
          setPasscodeMeta({
            quoteNo: res.quoteNo || '',
            title: res.title || '',
            companyName: res.companyName || '',
          })
          setQuote(null)
        } else if (res.quote) {
          setRequiresPasscode(false)
          setWrongPasscode(false)
          setQuote(res.quote)
          if (code) setActivePasscode(code)
          if (!signerName && res.quote.customerContact) {
            setSignerName(res.quote.customerContact.split('（')[0].trim())
          }
          if (!signerContact && (res.quote.customerEmail || res.quote.customerPhone)) {
            setSignerContact(res.quote.customerEmail || res.quote.customerPhone)
          }
        }
      } catch {
        setNotFound(true)
      } finally {
        setLoading(false)
      }
    },
    [shareToken],
  )

  useEffect(() => {
    void loadQuote()
  }, [loadQuote])

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault()
    if (!passcodeInput.trim()) return
    await loadQuote(passcodeInput.trim())
  }

  async function handleConfirmSubmit() {
    if (!signerName.trim()) {
      await showToast('warning', '请填写确认人姓名')
      return
    }
    if (signMode === 'handwritten' && !signatureData) {
      await showToast('warning', '请先在签名板手写您的签名，或切换为一键电子签章')
      return
    }
    setSubmitting(true)
    try {
      const res = await confirmPublicQuote(shareToken, {
        passcode: activePasscode || undefined,
        confirmedByName: signerName.trim(),
        confirmedByContact: signerContact.trim(),
        confirmedRemark: signerRemark.trim(),
        signatureMode: signMode,
        signatureData: signMode === 'handwritten' ? signatureData : '',
      })
      setQuote(res.quote)
      setConfirmOpen(false)
      await showToast('success', '已完成在线签字确认并锁存防篡改摘要')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleReviseSubmit() {
    if (!revisionComment.trim()) {
      await showToast('warning', '请填写您的修改意见')
      return
    }
    setSubmitting(true)
    try {
      const res = await requestRevisionPublicQuote(shareToken, {
        passcode: activePasscode || undefined,
        requesterName: requesterName.trim() || signerName.trim(),
        comment: revisionComment.trim(),
      })
      setQuote(res.quote)
      setReviseOpen(false)
      setRevisionComment('')
      await showToast('success', '修改意见已反馈给销售负责人')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const rootBgClass = embedParams.embed
    ? 'bg-transparent'
    : 'bg-[var(--canvas)]'

  if (loading) {
    return (
      <div className={`min-h-full p-4 md:p-8 ${rootBgClass}`}>
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
          <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
        </div>
      </div>
    )
  }

  if (notFound) {
    return (
      <div
        className={`flex min-h-full items-center justify-center p-4 ${rootBgClass}`}
      >
        <div className="w-full max-w-md rounded-2xl bg-[var(--block)] p-8 text-center shadow-sm">
          <AlertTriangle className="mx-auto h-10 w-10 text-[var(--warning)]" />
          <h1 className="mt-3 text-base font-semibold text-foreground">
            {t('notFoundQuote')}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-2)]">
            {t('notFoundQuoteHint')}
          </p>
        </div>
      </div>
    )
  }

  if (requiresPasscode) {
    return (
      <div
        className={`flex min-h-full items-center justify-center p-4 ${rootBgClass}`}
      >
        <form
          onSubmit={(e) => void handleUnlock(e)}
          className="w-full max-w-sm space-y-4 rounded-2xl bg-[var(--block)] p-6 shadow-sm"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--warning-soft)] text-[var(--warning-text)]">
              <Lock className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-foreground">
                {t('publicPasscodeTitle')}
              </h1>
              {passcodeMeta?.companyName && (
                <p className="truncate text-[11px] text-[var(--text-3)]">
                  {passcodeMeta.companyName} · {passcodeMeta.quoteNo}
                </p>
              )}
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-2)]">
            {t('publicPasscodeDesc')}
          </p>

          <div className="space-y-1.5">
            <input
              type="password"
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder={t('publicPasscodePlaceholder')}
              className="qt-input"
            />
            {wrongPasscode && (
              <p className="text-xs text-[var(--danger-text)]">
                {t('publicWrongPasscode')}
              </p>
            )}
          </div>

          <button
            type="submit"
            className="inline-flex h-10 md:h-9 w-full items-center justify-center rounded-xl bg-brand px-4 text-xs font-semibold text-white qt-hover-primary"
          >
            {t('publicUnlockBtn')}
          </button>
        </form>
      </div>
    )
  }

  if (!quote) return null

  const canInteract =
    !quote.isExpired &&
    quote.status !== 'confirmed' &&
    quote.status !== 'void' &&
    quote.status !== 'expired'

  return (
    <div
      className={
        embedParams.embed
          ? `overflow-visible ${rootBgClass}`
          : `min-h-full overflow-y-auto ${rootBgClass}`
      }
    >
      <div
        ref={embedRootRef}
        className={`mx-auto max-w-4xl space-y-4 ${
          embedParams.embed ? 'px-2 py-2 sm:px-3 sm:py-3' : 'px-4 py-5 md:px-6 md:py-8'
        }`}
      >
        {/* Top Brand Bar (hidden when ?hideHeader=1) */}
        {!embedParams.hideHeader && (
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-xs" style={{ backgroundColor: '#F08242' }}>
                <FileCheck2 className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-foreground">
                  {quote.companyName || t('appTitle')}
                </div>
                <div className="truncate text-[11px] text-[var(--text-3)]">
                  {t('publicPortalSubtitle')}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPrintOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text-2)] qt-hover-block hover:text-foreground"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{t('printBtn')}</span>
              </button>
            </div>
          </header>
        )}

        {/* Status Banners */}
        {quote.status === 'confirmed' && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-brand/30 bg-[var(--primary-soft)] p-4 text-xs text-[var(--primary-text)]">
            <ShieldCheck className="mt-0.5 h-4.5 w-4.5 shrink-0" />
            <div className="space-y-1">
              <div className="font-semibold">
                {t('publicConfirmedBanner', {
                  name: quote.confirmedByName,
                  time: formatDateTime(quote.confirmedAt),
                })}
              </div>
              {quote.contentSha256 && (
                <div className="break-all font-mono text-[11px] opacity-85">
                  SHA-256: {quote.contentSha256}
                </div>
              )}
            </div>
          </div>
        )}

        {(quote.isExpired || quote.status === 'expired') && (
          <div className="flex items-center gap-2.5 rounded-2xl bg-[var(--danger-soft)] p-4 text-xs font-medium text-[var(--danger-text)]">
            <AlertTriangle className="h-4.5 w-4.5 shrink-0" />
            <span>{t('publicExpiredBanner')}</span>
          </div>
        )}

        {quote.status === 'void' && (
          <div className="flex items-center gap-2.5 rounded-2xl bg-[var(--fill)] p-4 text-xs font-medium text-[var(--text-2)]">
            <AlertTriangle className="h-4.5 w-4.5 shrink-0" />
            <span>{t('publicVoidBanner')}</span>
          </div>
        )}

        {quote.status === 'revision_requested' && (
          <div className="flex items-start gap-2.5 rounded-2xl bg-[var(--warning-soft)] p-4 text-xs text-[var(--warning-text)]">
            <MessageSquareWarning className="mt-0.5 h-4.5 w-4.5 shrink-0" />
            <div>
              <div className="font-semibold">{t('publicRevisionBanner')}</div>
              {quote.revisionComment && (
                <p className="mt-1 text-foreground">{quote.revisionComment}</p>
              )}
            </div>
          </div>
        )}

        {/* Main Document Card */}
        <section className="rounded-2xl bg-[var(--block)] p-5 shadow-xs md:p-7 space-y-5">
          {/* Document Heading */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-separator pb-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-xs font-semibold text-[var(--text-2)]">
                  {quote.quoteNo}
                </span>
                <VersionPill version={quote.version} />
                <DocTypeBadge docType={quote.docType} />
                <QuoteStatusBadge status={quote.status} />
              </div>
              <h1 className="text-lg font-bold tracking-tight text-foreground md:text-xl">
                {quote.title}
              </h1>
            </div>

            <div className="space-y-1 text-left text-xs text-[var(--text-2)] sm:text-right">
              <div>
                签发日期：<span className="tabular-nums">{quote.issueDate}</span>
              </div>
              {quote.validUntil && (
                <div>
                  有效期至：<span className="tabular-nums">{quote.validUntil}</span>
                </div>
              )}
              {quote.billingPeriod && (
                <div>
                  对账周期：
                  <span className="tabular-nums">{quote.billingPeriod}</span>
                </div>
              )}
              <div>币种：{quote.currency}</div>
            </div>
          </div>

          {/* Buyer & Seller Info */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs leading-relaxed">
              <div className="mb-1 text-[11px] font-semibold text-[var(--text-3)]">
                买方客户信息
              </div>
              <div className="text-sm font-semibold text-foreground">
                {quote.customerName}
              </div>
              {quote.customerContact && (
                <div className="text-[var(--text-2)]">{quote.customerContact}</div>
              )}
              {(quote.customerPhone || quote.customerEmail) && (
                <div className="text-[var(--text-3)]">
                  {[quote.customerPhone, quote.customerEmail]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
              {quote.customerAddress && (
                <div className="text-[var(--text-3)]">{quote.customerAddress}</div>
              )}
            </div>

            <div className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs leading-relaxed">
              <div className="mb-1 text-[11px] font-semibold text-[var(--text-3)]">
                卖方收款与对接信息
              </div>
              <div className="whitespace-pre-line text-foreground">
                {quote.bankInfo || quote.companyName}
              </div>
              {quote.ownerName && (
                <div className="mt-1 text-[var(--text-3)]">
                  商务负责人：{quote.ownerName}
                </div>
              )}
            </div>
          </div>

          {/* Sanitized Line Items Table (ZERO internal cost/margin) */}
          <div className="overflow-x-auto rounded-xl border border-separator">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-separator bg-[var(--block-2)] text-left text-[var(--text-2)]">
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">#</th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    产品 / 服务明细
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                    数量
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                    单价(不含税)
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                    折扣
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                    税率
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                    含税金额
                  </th>
                </tr>
              </thead>
              <tbody>
                {quote.items.map((it, idx) => (
                  <tr
                    key={it.id || idx}
                    className="border-b border-separator last:border-b-0 align-top"
                  >
                    <td className="px-3 py-3 tabular-nums text-[var(--text-3)]">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-foreground">
                        {it.code ? (
                          <span className="mr-1.5 font-mono text-[11px] text-[var(--text-3)]">
                            {it.code}
                          </span>
                        ) : null}
                        {it.name}
                      </div>
                      {it.spec && (
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {it.spec}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      {it.quantity} {it.unit}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      {formatMoney(it.unitPrice, quote.currency)}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums text-[var(--primary-text)]">
                      {it.discountPercent > 0 ? `-${it.discountPercent}%` : '-'}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      {it.taxRate}%
                    </td>
                    <td className="px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums text-foreground">
                      {formatMoney(it.lineTotal, quote.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Financial Summary */}
          <div className="flex flex-col items-end gap-1.5 text-xs">
            <div className="flex w-full max-w-xs justify-between text-[var(--text-2)]">
              <span>{t('subtotalExclTax')}</span>
              <span className="tabular-nums">
                {formatMoney(quote.subtotalExclTax, quote.currency)}
              </span>
            </div>
            {quote.discountTotal > 0 && (
              <div className="flex w-full max-w-xs justify-between text-[var(--primary-text)]">
                <span>{t('discountTotal')}</span>
                <span className="tabular-nums">
                  -{formatMoney(quote.discountTotal, quote.currency)}
                </span>
              </div>
            )}
            <div className="flex w-full max-w-xs justify-between text-[var(--text-2)]">
              <span>{t('taxTotal')}</span>
              <span className="tabular-nums">
                {formatMoney(quote.taxTotal, quote.currency)}
              </span>
            </div>
            <div className="mt-1 flex w-full max-w-xs justify-between border-t border-separator pt-2 text-base font-bold text-foreground">
              <span>{t('grandTotal')}</span>
              <span className="tabular-nums">
                {formatMoney(quote.grandTotal, quote.currency)}
              </span>
            </div>
            {quote.currency === 'CNY' && (
              <div className="text-[11px] text-[var(--text-3)]">
                {t('rmbUppercaseLabel')}：
                <span className="font-medium text-foreground">
                  {toRmbUppercase(quote.grandTotal)}
                </span>
              </div>
            )}
          </div>

          {/* Terms & Notes */}
          {(quote.terms || quote.notes) && (
            <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-4 text-xs leading-relaxed">
              {quote.terms && (
                <div>
                  <div className="mb-1 font-semibold text-foreground">
                    {t('termsLabel')}
                  </div>
                  <div className="whitespace-pre-line text-[var(--text-2)]">
                    {quote.terms}
                  </div>
                </div>
              )}
              {quote.notes && (
                <div>
                  <div className="mb-1 font-semibold text-foreground">
                    补充说明
                  </div>
                  <div className="whitespace-pre-line text-[var(--text-2)]">
                    {quote.notes}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Confirmed Signature Showcase */}
          {quote.status === 'confirmed' && (
            <div className="rounded-xl border border-brand/25 bg-[var(--block-2)] p-4 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">
                  {t('confirmCertTitle')}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--primary-text)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('verifiedStampText')}
                </span>
              </div>
              {quote.signatureData ? (
                <img
                  src={quote.signatureData}
                  alt="Customer Signature"
                  className="h-20 rounded-lg border border-separator bg-white p-1.5 object-contain"
                />
              ) : (
                <div className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[var(--brand)] px-3 py-1.5 text-xs font-bold text-[var(--primary-text)]">
                  <Stamp className="h-4 w-4" />
                  <span>电子签章已确认 · {quote.confirmedByName}</span>
                </div>
              )}
              <div className="text-[var(--text-2)]">
                确认人：{quote.confirmedByName}
                {quote.confirmedByContact ? ` (${quote.confirmedByContact})` : ''} ·{' '}
                {formatDateTime(quote.confirmedAt)}
              </div>
              {quote.confirmedRemark && (
                <div className="text-[var(--text-2)]">
                  备注：{quote.confirmedRemark}
                </div>
              )}
            </div>
          )}

          {/* Customer Interactive Actions */}
          {canInteract && (
            <div className="flex flex-col gap-2.5 border-t border-separator pt-4 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={() => setReviseOpen(true)}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--fill-button)] px-5 text-sm font-medium text-foreground qt-hover-fill"
              >
                <MessageSquareWarning className="h-4 w-4" />
                <span>{t('publicReviseAction')}</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-brand px-6 text-sm font-semibold text-white qt-hover-primary"
              >
                <PenTool className="h-4 w-4" />
                <span>{t('publicConfirmAction')}</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Confirm & Electronic Signature Modal */}
      {confirmPresence.rendered &&
        createPortal(
          <div
            data-state={confirmPresence.state}
            className="qt-backdrop fixed inset-0 z-50 flex items-center justify-center bg-mask px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]"
            onClick={() => setConfirmOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              data-state={confirmPresence.state}
              className="qt-modal-panel flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-block shadow-[var(--overlay-shadow)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-separator px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(false)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-fill text-text-2 qt-hover-fill"
                    aria-label="Close"
                  >
                    <X className="h-4 w-4" />
                  </button>
                  <h2 className="text-[15px] font-semibold">
                    {t('publicConfirmAction')}
                  </h2>
                </div>
                <span className="font-semibold tabular-nums text-xs text-primary-text">
                  {formatMoney(quote.grandTotal, quote.currency)}
                </span>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-text-2">
                      {t('signerNameLabel')} *
                    </label>
                    <input
                      type="text"
                      value={signerName}
                      onChange={(e) => setSignerName(e.target.value)}
                      placeholder={t('signerNamePlaceholder')}
                      className="qt-input"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-text-2">
                      {t('signerContactLabel')}
                    </label>
                    <input
                      type="text"
                      value={signerContact}
                      onChange={(e) => setSignerContact(e.target.value)}
                      placeholder={t('signerContactPlaceholder')}
                      className="qt-input"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-2">
                    {t('signerRemarkLabel')}
                  </label>
                  <input
                    type="text"
                    value={signerRemark}
                    onChange={(e) => setSignerRemark(e.target.value)}
                    placeholder={t('signerRemarkPlaceholder')}
                    className="qt-input"
                  />
                </div>

                {/* Signature Mode Toggle */}
                <div className="grid grid-cols-2 rounded-[12px] bg-fill p-0.5 text-xs select-none">
                  <button
                    type="button"
                    onClick={() => setSignMode('handwritten')}
                    className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] font-medium transition-colors ${
                      signMode === 'handwritten'
                        ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                        : 'text-text-2'
                    }`}
                  >
                    <PenTool className="h-3.5 w-3.5" />
                    <span>{t('signModeHandwritten')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSignMode('stamp')}
                    className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] font-medium transition-colors ${
                      signMode === 'stamp'
                        ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                        : 'text-text-2'
                    }`}
                  >
                    <Stamp className="h-3.5 w-3.5" />
                    <span>{t('signModeStamp')}</span>
                  </button>
                </div>

                {signMode === 'handwritten' ? (
                  <SignaturePad
                    value={signatureData}
                    disabled={submitting}
                    onChange={setSignatureData}
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-brand/50 bg-primary-soft/50 p-5 text-center">
                    <div className="inline-flex items-center gap-1.5 rounded-lg border-2 border-brand px-4 py-1.5 text-sm font-bold text-primary-text">
                      <ShieldCheck className="h-4 w-4" />
                      <span>
                        电子签章确认 · {signerName.trim() || '确认人'}
                      </span>
                    </div>
                    <p className="mt-2 text-[11px] text-text-2">
                      提交后将基于完整报价单明细生成 SHA-256 防篡改摘要并立即锁存
                    </p>
                  </div>
                )}
              </div>

              <div className="flex shrink-0 justify-end gap-2 border-t border-separator px-5 py-3">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-fill-button px-4 text-xs font-medium text-foreground qt-hover-fill"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmSubmit()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-brand px-5 text-xs font-semibold text-white qt-hover-primary disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>
                    {submitting ? t('submitting') : t('submitConfirmBtn')}
                  </span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Request Revision Modal */}
      {revisePresence.rendered &&
        createPortal(
          <div
            data-state={revisePresence.state}
            className="qt-backdrop fixed inset-0 z-50 flex items-center justify-center bg-mask px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]"
            onClick={() => setReviseOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              data-state={revisePresence.state}
              className="qt-modal-panel flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-block shadow-[var(--overlay-shadow)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center gap-2 border-b border-separator px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => setReviseOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-fill text-text-2 qt-hover-fill"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
                <h2 className="text-[15px] font-semibold">
                  {t('revisionModalTitle')}
                </h2>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-5">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-2">
                    您的姓名
                  </label>
                  <input
                    type="text"
                    value={requesterName}
                    onChange={(e) => setRequesterName(e.target.value)}
                    placeholder={t('revisionNamePlaceholder')}
                    className="qt-input"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-2">
                    具体修改意见 *
                  </label>
                  <textarea
                    rows={4}
                    value={revisionComment}
                    onChange={(e) => setRevisionComment(e.target.value)}
                    placeholder={t('revisionCommentPlaceholder')}
                    className="qt-textarea"
                  />
                </div>
              </div>

              <div className="flex shrink-0 justify-end gap-2 border-t border-separator px-5 py-3">
                <button
                  type="button"
                  onClick={() => setReviseOpen(false)}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-fill-button px-4 text-xs font-medium text-foreground qt-hover-fill"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleReviseSubmit()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-brand px-5 text-xs font-semibold text-white qt-hover-primary disabled:opacity-50"
                >
                  {submitting ? t('submitting') : t('submitRevisionBtn')}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Print / PDF Modal */}
      <Suspense fallback={null}>
        <PrintQuoteModal
          quote={printOpen ? quote : null}
          onClose={() => setPrintOpen(false)}
        />
      </Suspense>
    </div>
  )
}
