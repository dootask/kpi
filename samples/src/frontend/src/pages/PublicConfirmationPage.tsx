import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Package,
  ShieldCheck,
} from 'lucide-react'
import { StatusPill, useStatusMeta } from '@/components/StatusBadge'
import { samplesApi } from '@/lib/api'
import { applyDocumentTheme } from '@/lib/dootask'
import { normalizeLocale, setAppLocale, useT } from '@/lib/i18n'
import type { PublicConfirmationData } from '@/lib/types'

export function PublicConfirmationPage({ token }: { token: string }) {
  const t = useT()
  const meta = useStatusMeta()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const sp = new URLSearchParams(window.location.search)
  const embed = sp.get('embed') === '1'
  const hideHeader = sp.get('hideHeader') === '1'
  const qpTheme = sp.get('theme')
  const qpLang = sp.get('lang')

  const [data, setData] = useState<PublicConfirmationData | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const [result, setResult] = useState<
    'accepted' | 'accepted_with_conditions' | 'rejected'
  >('accepted')
  const [conditions, setConditions] = useState('')
  const [comments, setComments] = useState('')
  const [confirmedBy, setConfirmedBy] = useState('')
  const [consentAccepted, setConsentAccepted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitReceipt, setSubmitReceipt] = useState<Record<string, unknown> | null>(
    null,
  )

  useEffect(() => {
    if (qpTheme === 'light' || qpTheme === 'dark') {
      applyDocumentTheme(qpTheme)
    }
    if (qpLang) {
      setAppLocale(normalizeLocale(qpLang))
    }
  }, [qpTheme, qpLang])

  // C7 / §7 Embed height ResizeObserver postMessage contract
  useEffect(() => {
    if (!embed || window.parent === window) return
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastHeight = 0
    let timer = 0
    const sendHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage({ type: 'dootask:samples:resize', height: h }, '*')
      }
    }
    sendHeight()
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(sendHeight, 50)
    })
    ro.observe(el)
    return () => {
      window.clearTimeout(timer)
      ro.disconnect()
    }
  }, [embed, data, submitReceipt, error])

  useEffect(() => {
    let cancelled = false
    async function fetchPage() {
      setLoading(true)
      setError('')
      try {
        const res = await samplesApi.getPublicConfirmation(token)
        if (!cancelled) setData(res)
      } catch (err) {
        if (!cancelled) setError((err as Error).message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void fetchPage()
    return () => {
      cancelled = true
    }
  }, [token])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!data) return
    setSubmitting(true)
    setError('')
    try {
      const res = await samplesApi.submitPublicConfirmation(token, {
        result,
        conditions: conditions.trim(),
        comments: comments.trim(),
        confirmed_by: confirmedBy.trim(),
        spec_digest: data.spec_digest,
        consent_accepted: consentAccepted,
      })
      setSubmitReceipt(res)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      ref={rootRef}
      className={
        embed
          ? 'w-full bg-transparent p-2 text-[var(--text)]'
          : 'min-h-screen w-full bg-[var(--canvas)] px-4 py-6 text-[var(--text)] md:py-10'
      }
    >
      <div className="mx-auto max-w-2xl space-y-4">
        {!hideHeader ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E] text-white">
                <Package className="h-4 w-4" />
              </span>
              <div>
                <h1 className="text-[15px] font-semibold leading-tight">
                  {t('样品技术版本确认单', 'Sample Technical Confirmation')}
                </h1>
                <p className="text-xs text-[var(--text-3)]">
                  {t('一次性加密受限视图 · 仅包含本版次脱敏技术摘要', 'One-time restricted projection · Sanitized spec summary only')}
                </p>
              </div>
            </div>
            <ShieldCheck className="h-5 w-5 text-[var(--primary-text)]" />
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-xs text-[var(--text-3)]">
            {t('正在校验确认授权与技术版本摘要...', 'Verifying confirmation grant & spec digest...')}
          </div>
        ) : error && !data ? (
          <div className="rounded-2xl bg-[var(--block)] p-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger-text)]" />
              <div>
                <div className="text-sm font-semibold text-[var(--text)]">
                  {t('无法打开此确认链接', 'Confirmation Link Unavailable')}
                </div>
                <p className="mt-1 text-xs text-[var(--text-2)]">{error}</p>
              </div>
            </div>
          </div>
        ) : data ? (
          <div className="space-y-4">
            {/* Spec Projection Block */}
            <div className="rounded-2xl bg-[var(--block)] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-xs text-[var(--text-3)]">
                    {data.request_code} · {data.customer_name}
                  </div>
                  <h2 className="mt-0.5 text-base font-semibold text-[var(--text)]">
                    {data.product_name}
                  </h2>
                </div>
                <StatusPill label={`Rev ${data.rev_label}`} tone="primary" />
              </div>

              <dl className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 text-xs md:grid-cols-4">
                <div>
                  <dt className="text-[var(--text-3)]">{t('尺寸规格', 'Dimensions')}</dt>
                  <dd className="mt-1 font-medium">{data.dimensions || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[var(--text-3)]">{t('颜色', 'Color')}</dt>
                  <dd className="mt-1 font-medium">{data.color || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[var(--text-3)]">{t('材质', 'Material')}</dt>
                  <dd className="mt-1 font-medium">{data.material || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[var(--text-3)]">{t('允许公差', 'Tolerance')}</dt>
                  <dd className="mt-1 font-medium">{data.tolerance || '—'}</dd>
                </div>
              </dl>

              {data.diff_summary ? (
                <div className="text-xs text-[var(--text-2)]">
                  <strong className="text-[var(--text)]">{t('本版次变更说明：', 'Revision Notes: ')}</strong>
                  {data.diff_summary}
                </div>
              ) : null}

              {data.shipment_unit_codes.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[var(--text-3)]">{t('对应寄样实物码：', 'Shipment Unit Codes:')}</span>
                  {data.shipment_unit_codes.map((uc) => (
                    <span
                      key={uc}
                      className="rounded-md bg-[var(--fill)] px-2 py-0.5 font-mono text-[11px]"
                    >
                      {uc}
                    </span>
                  ))}
                </div>
              ) : null}

              <div className="truncate font-mono text-[11px] text-[var(--text-3)]">
                {t('版本摘要校验码', 'Spec Digest')}: {data.spec_digest}
              </div>
            </div>

            {/* Already Submitted or Receipt */}
            {data.already_submitted || submitReceipt ? (
              <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--primary-text)]">
                  <CheckCircle2 className="h-5 w-5" />
                  <span>{t('确认意见已提交并绑定该冻结版次', 'Confirmation Recorded & Bound to Spec Digest')}</span>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1.5">
                  <div>
                    {t('结论', 'Result')}:{' '}
                    <StatusPill
                      {...meta.confirmResult(
                        String(
                          submitReceipt?.result ??
                            data.submitted_confirmation?.result ??
                            '',
                        ),
                      )}
                    />
                  </div>
                  <div className="text-[var(--text-2)]">
                    {t('确认人', 'Confirmed By')}:{' '}
                    {String(
                      submitReceipt?.confirmed_by ??
                        data.submitted_confirmation?.confirmed_by ??
                        '',
                    )}
                  </div>
                  {String(
                    submitReceipt?.comments ??
                      data.submitted_confirmation?.comments ??
                      '',
                  ) ? (
                    <div className="text-[var(--text-2)]">
                      {t('意见', 'Comments')}:{' '}
                      {String(
                        submitReceipt?.comments ??
                          data.submitted_confirmation?.comments ??
                          '',
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="rounded-2xl bg-[var(--block)] p-5 space-y-4"
              >
                <div className="text-sm font-semibold text-[var(--text)]">
                  {t('提交技术确认结论', 'Submit Technical Confirmation')}
                </div>

                {error ? (
                  <div className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
                    {error}
                  </div>
                ) : null}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      ['accepted', t('无条件接受', 'Accept')],
                      ['accepted_with_conditions', t('有条件接受', 'Conditional')],
                      ['rejected', t('拒绝（需改版）', 'Reject')],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setResult(val)}
                      className={`h-10 rounded-xl px-3 text-xs font-medium transition-colors ${
                        result === val
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                          : 'bg-[var(--fill)] text-[var(--text-2)] sp-hover-fill'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('确认人姓名 / 职务 *', 'Your Name / Title *')}
                  </label>
                  <input
                    className="sp-input"
                    required
                    value={confirmedBy}
                    onChange={(e) => setConfirmedBy(e.target.value)}
                    placeholder={t('例如：林采薇（采购经理）', 'Full name / role')}
                  />
                </div>

                {result === 'accepted_with_conditions' ? (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                      {t('附加修改条件 *（有条件接受不可直接封金样）', 'Required Conditions *')}
                    </label>
                    <input
                      className="sp-input"
                      required
                      value={conditions}
                      onChange={(e) => setConditions(e.target.value)}
                      placeholder={t('请说明具体需修改的参数项', 'Specify required adjustments')}
                    />
                  </div>
                ) : null}

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('补充意见', 'Comments')}
                  </label>
                  <textarea
                    className="sp-textarea"
                    value={comments}
                    onChange={(e) => setComments(e.target.value)}
                    placeholder={t('选填：工艺、包装或配色反馈', 'Optional feedback')}
                  />
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                  <span className="flex h-5 shrink-0 items-center">
                    <input
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => setConsentAccepted(e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                  </span>
                  <span className="leading-5 text-[var(--text-2)]">
                    {data.consent_text}
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={submitting || !consentAccepted}
                  className="h-10 w-full rounded-xl bg-[var(--brand)] text-xs font-semibold text-white sp-hover-primary transition-colors disabled:opacity-50"
                >
                  {submitting ? t('正在提交...', 'Submitting...') : t('确认并提交本版次结论', 'Confirm & Submit')}
                </button>
              </form>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}
