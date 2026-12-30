import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  Lock,
  Package,
  RotateCcw,
  ShieldCheck,
  Truck,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusPill } from '@/components/CommonUI'
import {
  portalCreateRmaApi,
  portalExchangeInviteApi,
  portalFetchSessionApi,
  portalLookupApi,
  portalUpdateLogisticsApi,
  uploadFileApi,
} from '@/lib/api'
import { showToast } from '@/lib/dootask'
import {
  buildPreservedSearch,
  parseEmbedSearchParams,
  useEmbedAutoResize,
} from '@/lib/embed'
import {
  reasonLabel,
  setAppLocale,
  statusLabel,
  statusTone,
  useLocale,
} from '@/lib/i18n'
import { compressAndStripImage } from '@/lib/image-compress'
import {
  formatCents,
  formatShortTime,
  type PortalPayload,
} from '@/lib/types'

/**
 * Self-service customer returns portal (`/portal` & `/portal/invite/:token`).
 * - Strictly requires Order # + independent Verification Code OR valid high-entropy invite token.
 * - Exchanges invite token for short-lived session and clears URL token via history.replaceState.
 * - Supports ?embed=1&hideHeader=1&theme=light|dark&lang=zh|en with transparent canvas & auto-resize.
 * - NEVER exposes internal notes, department tree, or other customers' orders.
 */
export function PublicPortalPage({ inviteToken }: { inviteToken?: string }) {
  const { locale, t } = useLocale()
  const embedParams = parseEmbedSearchParams(
    typeof window !== 'undefined' ? window.location.search : '',
  )
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEmbedAutoResize(rootRef, embedParams.embed)

  const [sessionToken, setSessionToken] = useState('')
  const [payload, setPayload] = useState<PortalPayload | null>(null)
  const [loading, setLoading] = useState(Boolean(inviteToken))
  const [errorMsg, setErrorMsg] = useState('')

  // Verification form
  const [orderNo, setOrderNo] = useState('')
  const [verifyCode, setVerifyCode] = useState('')

  // Self-service RMA submission step
  const [step, setStep] = useState<'overview' | 'apply'>('overview')
  const [requestType, setRequestType] = useState<'return_refund' | 'exchange'>(
    'return_refund',
  )
  const [reasonCode, setReasonCode] = useState('quality_defect')
  const [reasonDetail, setReasonDetail] = useState('')
  const [selections, setSelections] = useState<
    Record<string, { qty: number; exchangeVariant: string }>
  >({})
  const [evidenceUrls, setEvidenceUrls] = useState<Array<string>>([])
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // Return logistics quick-update per RMA
  const [trackingDrafts, setTrackingDrafts] = useState<
    Record<string, { carrier: string; trackingNo: string }>
  >({})

  useEffect(() => {
    if (embedParams.lang) {
      setAppLocale(embedParams.lang)
    }
  }, [embedParams.lang])

  useEffect(() => {
    if (!inviteToken) return
    let active = true
    setLoading(true)
    setErrorMsg('')
    void portalExchangeInviteApi(inviteToken)
      .then((res) => {
        if (!active) return
        if (res.sessionToken) setSessionToken(res.sessionToken)
        setPayload(res)
        // Strip sensitive invite token from URL bar while preserving embed params!
        const preserved = buildPreservedSearch(window.location.search)
        window.history.replaceState(
          null,
          '',
          `/apps/returns/portal${preserved}`,
        )
      })
      .catch((err) => {
        if (!active) return
        setErrorMsg(
          String((err as Error).message || t('邀请链接无效或已失效', 'Invite link is invalid or expired')),
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [inviteToken, t])

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault()
    if (!orderNo.trim() || !verifyCode.trim()) {
      setErrorMsg(
        t(
          '请同时输入订单号与独立验证码（不支持仅凭订单号查询）',
          'Both Order # and independent verification code are required.',
        ),
      )
      return
    }
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await portalLookupApi(orderNo.trim(), verifyCode.trim())
      if (res.sessionToken) setSessionToken(res.sessionToken)
      setPayload(res)
    } catch (err) {
      setErrorMsg(String((err as Error).message))
    } finally {
      setLoading(false)
    }
  }

  async function refreshSession() {
    if (!sessionToken) return
    try {
      const res = await portalFetchSessionApi(sessionToken)
      setPayload(res)
    } catch (err) {
      setErrorMsg(String((err as Error).message))
      setPayload(null)
    }
  }

  async function handleUploadEvidence(files: FileList | null) {
    if (!files || files.length === 0 || !sessionToken) return
    setUploading(true)
    try {
      const urls: Array<string> = []
      for (const f of Array.from(files)) {
        const compressed = await compressAndStripImage(f)
        const res = await uploadFileApi(compressed, { portalSession: sessionToken })
        urls.push(res.url)
      }
      setEvidenceUrls((prev) => [...prev, ...urls])
      void showToast('success', t('照片已上传', 'Photo uploaded'))
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmitRma() {
    if (!sessionToken || !payload) return
    const lines = Object.entries(selections)
      .filter(([, v]) => v.qty > 0)
      .map(([orderLineId, v]) => ({
        orderLineId,
        requestedQty: v.qty,
        remedyType: requestType === 'exchange' ? 'exchange' : 'refund',
        exchangeVariant: v.exchangeVariant,
      }))
    if (lines.length === 0) {
      void showToast('warning', t('请至少选择 1 件可申请商品', 'Select at least 1 eligible item'))
      return
    }
    setSubmitting(true)
    try {
      await portalCreateRmaApi(sessionToken, {
        requestType,
        reasonCode,
        reasonDetail,
        evidenceFiles: evidenceUrls,
        lines,
      })
      void showToast('success', t('退换货申请已提交，等待审核', 'Return request submitted'))
      setSelections({})
      setReasonDetail('')
      setEvidenceUrls([])
      setStep('overview')
      await refreshSession()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleUpdateTracking(rmaId: string) {
    const draft = trackingDrafts[rmaId]
    if (!sessionToken || !draft?.trackingNo?.trim()) {
      void showToast('warning', t('请输入寄回快递单号', 'Enter return tracking number'))
      return
    }
    try {
      await portalUpdateLogisticsApi(sessionToken, rmaId, {
        carrier: draft.carrier || '顺丰速运',
        trackingNo: draft.trackingNo.trim(),
      })
      void showToast('success', t('寄回物流已提交', 'Return tracking saved'))
      await refreshSession()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  return (
    <div
      ref={rootRef}
      className={
        embedParams.embed
          ? 'w-full bg-transparent px-2 py-2'
          : 'min-h-screen w-full bg-[var(--canvas)] px-4 py-6 sm:py-10'
      }
    >
      <div className="mx-auto max-w-2xl space-y-4">
        {!embedParams.hideHeader ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#2E8B57] text-white">
                <RotateCcw className="h-4 w-4" />
              </span>
              <div>
                <h1 className="text-base font-semibold text-[var(--text)]">
                  {t('自助退换货服务中心', 'Self-Service Returns Portal')}
                </h1>
                <p className="text-xs text-[var(--text-3)]">
                  {t('安全验证本人订单 · 在线提交退换申请与追踪进度', 'Verify your order to submit returns and track progress')}
                </p>
              </div>
            </div>
            {payload ? (
              <StatusPill tone="primary">
                <ShieldCheck className="mr-1 h-3 w-3" />
                {payload.order.orderNo}
              </StatusPill>
            ) : null}
          </div>
        ) : null}

        {loading ? (
          <div className="space-y-3 rounded-2xl bg-[var(--block)] p-6">
            <div className="h-5 w-40 animate-pulse rounded bg-[var(--fill)]" />
            <div className="h-24 animate-pulse rounded-xl bg-[var(--fill)]" />
          </div>
        ) : !payload ? (
          <form
            onSubmit={(e) => void handleLookup(e)}
            className="space-y-4 rounded-2xl bg-[var(--block)] p-5 sm:p-6"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <Lock className="h-4 w-4 text-[var(--primary-text)]" />
              <span>{t('验证您的订单身份', 'Verify Your Order')}</span>
            </div>
            <p className="text-xs text-[var(--text-2)]">
              {t(
                '为保护隐私安全，请输入完整订单号以及随发货短信/包裹单提供的独立验证码。',
                'For privacy protection, enter both your Order Number and the independent verification code.',
              )}
            </p>

            {errorMsg ? (
              <div className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
                {errorMsg}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('订单号', 'Order Number')}
                </label>
                <input
                  value={orderNo}
                  onChange={(e) => setOrderNo(e.target.value)}
                  placeholder="ORD-202612-1000"
                  className="rma-input font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('独立验证码', 'Verification Code')}
                </label>
                <input
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder={t('6 位验证码', '6-digit code')}
                  className="rma-input font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white rma-hover-primary"
            >
              {t('验证并查看可退换商品', 'Verify & Continue')}
            </button>
          </form>
        ) : step === 'overview' ? (
          <div className="space-y-4">
            {/* Order summary & eligible lines */}
            <div className="space-y-3 rounded-2xl bg-[var(--block)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-[var(--text)]">
                    {t('订单', 'Order')} {payload.order.orderNo}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-3)]">
                    {payload.order.customerName} · {t('签收日', 'Delivered')}{' '}
                    {payload.order.deliveredAt}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStep('apply')}
                  disabled={payload.lines.every((l) => l.eligibleQty <= 0)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-xs font-medium text-white rma-hover-primary disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('发起退换货申请', 'Start Return / Exchange')}</span>
                </button>
              </div>

              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {payload.lines.map((l) => (
                  <div
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text)]">
                        {l.itemName} {l.variant ? `(${l.variant})` : ''}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                        {l.sku} · {t('已购', 'Bought')} {l.fulfilledQty} ·{' '}
                        {t('实付', 'Net')} {formatCents(l.netPaidCents)}
                      </div>
                    </div>
                    <StatusPill tone={l.eligibleQty > 0 ? 'primary' : 'neutral'}>
                      {t('可申请', 'Eligible')} {l.eligibleQty}
                    </StatusPill>
                  </div>
                ))}
              </div>
            </div>

            {/* Existing RMAs progress */}
            <div className="space-y-3 rounded-2xl bg-[var(--block)] p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                <Package className="h-4 w-4 text-[var(--primary-text)]" />
                <span>
                  {t(
                    `本订单售后进度 (${payload.rmas.length})`,
                    `Return Requests (${payload.rmas.length})`,
                  )}
                </span>
              </div>
              {payload.rmas.length === 0 ? (
                <p className="py-4 text-center text-xs text-[var(--text-3)]">
                  {t('暂无售后申请记录', 'No return requests yet')}
                </p>
              ) : (
                <div className="space-y-3">
                  {payload.rmas.map((item) => {
                    const draft = trackingDrafts[item.rma.id] ?? {
                      carrier: item.rma.carrier || '顺丰速运',
                      trackingNo: item.rma.trackingNo || '',
                    }
                    return (
                      <div
                        key={item.rma.id}
                        className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[var(--text)]">
                            {item.rma.rmaNo}
                          </span>
                          <StatusPill tone={statusTone(item.rma.status)}>
                            {statusLabel(item.rma.status, locale)}
                          </StatusPill>
                        </div>
                        <div className="text-[var(--text-2)]">
                          {reasonLabel(item.rma.reasonCode, locale)} ·{' '}
                          {t('寄回地址', 'Return to')}: {item.rma.returnAddress}
                        </div>
                        {item.rma.status === 'awaiting_return' ? (
                          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
                            <input
                              value={draft.carrier}
                              onChange={(e) =>
                                setTrackingDrafts((prev) => ({
                                  ...prev,
                                  [item.rma.id]: {
                                    ...draft,
                                    carrier: e.target.value,
                                  },
                                }))
                              }
                              placeholder={t('快递公司', 'Carrier')}
                              className="rma-input bg-[var(--block)]"
                            />
                            <input
                              value={draft.trackingNo}
                              onChange={(e) =>
                                setTrackingDrafts((prev) => ({
                                  ...prev,
                                  [item.rma.id]: {
                                    ...draft,
                                    trackingNo: e.target.value,
                                  },
                                }))
                              }
                              placeholder={t('填写寄回单号', 'Return Tracking #')}
                              className="rma-input bg-[var(--block)] font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => void handleUpdateTracking(item.rma.id)}
                              className="inline-flex h-10 md:h-8 items-center justify-center gap-1 rounded-lg bg-[var(--brand)] px-3 font-medium text-white"
                            >
                              <Truck className="h-3.5 w-3.5" />
                              <span>{t('提交寄回单号', 'Save Tracking')}</span>
                            </button>
                          </div>
                        ) : null}
                        {item.timeline.length > 0 ? (
                          <div className="space-y-1 border-t border-[var(--separator)] pt-2 text-[11px] text-[var(--text-3)]">
                            {item.timeline.slice(-3).map((ev) => (
                              <div
                                key={ev.id}
                                className="flex items-center justify-between gap-2"
                              >
                                <span>
                                  {ev.action} → {ev.afterState}
                                </span>
                                <span className="tabular-nums">
                                  {formatShortTime(ev.createdAt)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Step 2: Customer Self-Service Application Form */
          <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {t('选择退换商品与原因', 'Select Items & Reason')}
              </h2>
              <button
                type="button"
                onClick={() => setStep('overview')}
                className="text-xs text-[var(--text-2)] hover:text-[var(--text)]"
              >
                {t('返回订单概览', 'Back to Order')}
              </button>
            </div>

            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {payload.lines
                .filter((l) => l.eligibleQty > 0)
                .map((l) => {
                  const sel = selections[l.id]
                  const checked = Boolean(sel)
                  return (
                    <div key={l.id} className="p-3 text-xs">
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelections((prev) => {
                              const next = { ...prev }
                              if (next[l.id]) delete next[l.id]
                              else next[l.id] = { qty: 1, exchangeVariant: '' }
                              return next
                            })
                          }
                          className="mt-0.5 h-4 w-4 accent-[var(--brand)]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[var(--text)]">
                            {l.itemName} {l.variant ? `(${l.variant})` : ''}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {t('最多可申请', 'Max eligible')}: {l.eligibleQty}
                          </div>
                          {checked && sel ? (
                            <div className="mt-2 grid grid-cols-2 gap-2">
                              <input
                                type="number"
                                min={1}
                                max={l.eligibleQty}
                                value={sel.qty}
                                onChange={(e) =>
                                  setSelections((prev) => ({
                                    ...prev,
                                    [l.id]: {
                                      ...prev[l.id],
                                      qty: Math.min(
                                        l.eligibleQty,
                                        Math.max(1, Number(e.target.value) || 1),
                                      ),
                                    },
                                  }))
                                }
                                className="rma-input bg-[var(--block)] tabular-nums"
                              />
                              {requestType === 'exchange' ? (
                                <input
                                  value={sel.exchangeVariant}
                                  onChange={(e) =>
                                    setSelections((prev) => ({
                                      ...prev,
                                      [l.id]: {
                                        ...prev[l.id],
                                        exchangeVariant: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={t('目标尺码/颜色', 'Target variant')}
                                  className="rma-input bg-[var(--block)]"
                                />
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  )
                })}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('退换方案', 'Resolution')}
                </label>
                <AppSelect
                  value={requestType}
                  onValueChange={(v) =>
                    setRequestType(v as 'return_refund' | 'exchange')
                  }
                  options={[
                    { value: 'return_refund', label: t('退货退款', 'Return & Refund') },
                    { value: 'exchange', label: t('换货', 'Exchange') },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('退换原因', 'Reason')}
                </label>
                <AppSelect
                  value={reasonCode}
                  onValueChange={setReasonCode}
                  options={[
                    'quality_defect',
                    'damaged_in_transit',
                    'wrong_item',
                    'size_mismatch',
                    'not_as_described',
                    'no_longer_needed',
                    'other',
                  ].map((c) => ({ value: c, label: reasonLabel(c, locale) }))}
                />
              </div>
            </div>

            <textarea
              value={reasonDetail}
              onChange={(e) => setReasonDetail(e.target.value)}
              placeholder={t('请补充具体情况，便于客服快速审核…', 'Describe the issue to speed up approval…')}
              className="rma-textarea"
            />

            <div className="flex items-center gap-2">
              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)]">
                <Upload className="h-3.5 w-3.5" />
                <span>{uploading ? t('上传中…', 'Uploading…') : t('上传原因照片', 'Upload Photos')}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleUploadEvidence(e.target.files)}
                />
              </label>
              <span className="text-xs text-[var(--text-3)]">
                {evidenceUrls.length > 0
                  ? t(`已附加 ${evidenceUrls.length} 张照片`, `${evidenceUrls.length} attached`)
                  : t('自动压缩并保护隐私', 'Auto-compressed')}
              </span>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmitRma()}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white rma-hover-primary disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{submitting ? t('提交中…', 'Submitting…') : t('提交售后申请', 'Submit Return Request')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
