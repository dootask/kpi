import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckCircle2,
  MapPin,
  Minus,
  Package,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { ModalShell, StatusPill, statusTone } from '@/components/CommonUI'
import { SignaturePad } from '@/components/SignaturePad'
import { api } from '@/lib/api'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import {
  connectEmbedResizeReporter,
  parseEmbedSearchParams,
} from '@/lib/embed'
import { translateStatus } from '@/lib/i18n'
import { generateDeviceEventId } from '@/lib/offline-queue'
import type { SingleStopPod } from '@/lib/types'

export function PublicPodPage({ shareToken }: { shareToken: string }) {
  const embedParams = useMemo(
    () => parseEmbedSearchParams(window.location.search),
    [],
  )
  const rootRef = useRef<HTMLDivElement | null>(null)
  const isEn = embedParams.lang === 'en'
  const pubLocale = isEn ? 'en' : 'zh'

  const [loading, setLoading] = useState(true)
  const [invalidMsg, setInvalidMsg] = useState('')
  const [pod, setPod] = useState<SingleStopPod | null>(null)
  const [canSign, setCanSign] = useState(false)
  const [expiresAt, setExpiresAt] = useState('')

  const [verifyCode, setVerifyCode] = useState('')
  const [signerName, setSignerName] = useState('')
  const [signatureData, setSignatureData] = useState('')
  const [lineQtys, setLineQtys] = useState<
    Record<string, { signed: number; rejected: number; reason: string }>
  >({})
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [eventId] = useState(() => generateDeviceEventId('pub'))

  useEffect(() => {
    if (embedParams.theme) {
      applyDocumentTheme(embedParams.theme)
    }
    if (embedParams.embed) {
      document.documentElement.classList.add('del-embed')
      return connectEmbedResizeReporter(rootRef.current)
    }
    return undefined
  }, [embedParams])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    api
      .getPublicPod(shareToken)
      .then((res) => {
        if (cancelled) return
        setPod(res.pod)
        setCanSign(res.canSign)
        setExpiresAt(res.expiresAt)
        setSignerName(res.pod.signerName || res.pod.contactName || '')
        const init: Record<
          string,
          { signed: number; rejected: number; reason: string }
        > = {}
        for (const c of res.pod.consignments) {
          for (const l of c.lines) {
            init[l.id] = {
              signed:
                l.signedQty + l.rejectedQty === l.dispatchedQty
                  ? l.signedQty
                  : l.dispatchedQty,
              rejected:
                l.signedQty + l.rejectedQty === l.dispatchedQty ? l.rejectedQty : 0,
              reason: l.exceptionReason || '',
            }
          }
        }
        setLineQtys(init)
      })
      .catch((err: Error) => {
        if (cancelled) return
        setInvalidMsg(
          isEn
            ? 'This link is invalid, expired, or has been revoked.'
            : err.message || '该链接无效、已过期或已被撤销',
        )
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [shareToken, isEn])

  const allLines = useMemo(
    () => (pod ? pod.consignments.flatMap((c) => c.lines) : []),
    [pod],
  )

  const summary = useMemo(() => {
    let signed = 0
    let rejected = 0
    for (const l of allLines) {
      const st = lineQtys[l.id]
      signed += st?.signed ?? l.dispatchedQty
      rejected += st?.rejected ?? 0
    }
    return { signed, rejected }
  }, [allLines, lineQtys])

  function adjust(lineId: string, dispatched: number, rejectedDelta: number) {
    setLineQtys((prev) => {
      const cur = prev[lineId] ?? { signed: dispatched, rejected: 0, reason: '' }
      const nextRej = Math.max(0, Math.min(dispatched, cur.rejected + rejectedDelta))
      return {
        ...prev,
        [lineId]: {
          ...cur,
          rejected: nextRej,
          signed: dispatched - nextRej,
        },
      }
    })
  }

  async function handleConfirmSubmit() {
    if (!pod) return
    if (!verifyCode.trim()) {
      await showToast('warning', isEn ? 'Enter verification code' : '请输入核验码')
      return
    }
    if (!signerName.trim()) {
      await showToast('warning', isEn ? 'Enter signer name' : '请填写签收人姓名')
      return
    }
    for (const l of allLines) {
      const st = lineQtys[l.id]
      if ((st?.rejected ?? 0) > 0 && !(st?.reason || '').trim()) {
        await showToast(
          'warning',
          isEn
            ? `Reason required for rejected ${l.sku}`
            : `请填写商品 ${l.sku} 的拒收原因`,
        )
        return
      }
    }
    setSubmitting(true)
    try {
      const res = await api.submitPublicPod(shareToken, {
        verifyCode: verifyCode.trim(),
        dispatchVersion: 0,
        deviceEventId: eventId,
        signerName: signerName.trim(),
        signerRelation: 'self',
        isProxySign: false,
        proxyReason: '',
        signatureData,
        photoIds: [],
        notes: isEn ? 'Signed via customer portal' : '客户独立通道签收',
        lines: allLines.map((l) => {
          const st = lineQtys[l.id] ?? {
            signed: l.dispatchedQty,
            rejected: 0,
            reason: '',
          }
          return {
            lineId: l.id,
            signedQty: st.signed,
            rejectedQty: st.rejected,
            shortageQty: 0,
            damagedQty: 0,
            redeliveryQty: 0,
            exceptionReason: st.reason,
          }
        }),
      })
      setPod(res.pod)
      setCanSign(false)
      setConfirmOpen(false)
      await showToast('success', isEn ? 'Signed successfully' : '电子签收已确认！')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      ref={rootRef}
      className={`min-h-full w-full ${
        embedParams.embed
          ? 'bg-transparent p-2'
          : 'bg-[var(--canvas)] px-4 py-6 sm:px-6'
      }`}
    >
      <Toaster theme={embedParams.theme ?? 'light'} position="top-center" richColors />

      <div className="mx-auto max-w-xl space-y-4">
        {!embedParams.hideHeader ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-[#2D8A68] text-white">
                <Package className="h-4 w-4" />
              </div>
              <span className="text-[15px] font-semibold text-[var(--text)]">
                {isEn ? 'Delivery Receipt & Sign-off' : '配送进度与客户电子签收'}
              </span>
            </div>
            {pod?.podNo ? (
              <span className="font-mono text-xs text-[var(--text-3)]">
                {pod.podNo}
              </span>
            ) : null}
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-xs text-[var(--text-3)]">
            {isEn ? 'Loading shipment details…' : '正在加载本站配送明细…'}
          </div>
        ) : invalidMsg || !pod ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-3)]">
              <ShieldOff className="h-6 w-6" />
            </div>
            <h2 className="text-base font-semibold text-[var(--text)]">
              {isEn ? 'Link Unavailable' : '访问链接已失效'}
            </h2>
            <p className="text-xs text-[var(--text-2)]">
              {isEn
                ? 'This link is invalid, expired, or has been revoked.'
                : invalidMsg || '该链接无效、已过期或已被撤销'}
            </p>
          </div>
        ) : (
          <>
            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-base font-semibold text-[var(--text)]">
                  {pod.customerName}
                </div>
                <StatusPill tone={statusTone(pod.status)}>
                  {translateStatus(pod.status, pubLocale)}
                </StatusPill>
              </div>
              <div className="flex items-start gap-2 text-xs text-[var(--text-2)]">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                <span>{pod.address}</span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-3)]">
                <span>
                  {isEn ? 'Stop: ' : '站号：'}
                  {pod.stopNo}
                </span>
                <span>
                  {isEn ? 'Contact: ' : '联系人：'}
                  {pod.contactName} ({pod.contactPhone})
                </span>
                <span>
                  {isEn ? 'Window: ' : '时间窗：'}
                  {pod.timeWindowStart}–{pod.timeWindowEnd}
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
              <div className="text-sm font-semibold text-[var(--text)]">
                {isEn ? 'Items at This Stop' : '本站货品实收核对'}
              </div>
              <div className="space-y-2.5">
                {allLines.map((l) => {
                  const st = lineQtys[l.id] ?? {
                    signed: l.signedQty,
                    rejected: l.rejectedQty,
                    reason: l.exceptionReason,
                  }
                  return (
                    <div
                      key={l.id}
                      className="rounded-xl bg-[var(--block-2)] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold text-[var(--text)]">
                            {l.itemName}
                          </div>
                          <div className="text-[var(--text-3)]">
                            {l.orderNo} · {l.sku} ·{' '}
                            {isEn ? 'Dispatched ' : '发运 '}
                            {l.dispatchedQty}
                            {l.unit}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-bold text-[var(--primary-text)]">
                            {isEn ? 'Accepted' : '实收'} {st.signed}
                          </div>
                          {st.rejected > 0 ? (
                            <div className="text-[var(--warning-text)]">
                              {isEn ? 'Rejected' : '拒收'} {st.rejected}
                            </div>
                          ) : null}
                        </div>
                      </div>
                      {canSign ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-xs text-[var(--text-2)]">
                            {isEn
                              ? 'Adjust rejected qty:'
                              : '如有破损/退回请调增拒收：'}
                          </span>
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={st.rejected <= 0}
                              onClick={() => adjust(l.id, l.dispatchedQty, -1)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--block)] disabled:opacity-40"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-6 text-center text-xs font-semibold tabular-nums">
                              {st.rejected}
                            </span>
                            <button
                              type="button"
                              disabled={st.rejected >= l.dispatchedQty}
                              onClick={() => adjust(l.id, l.dispatchedQty, 1)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--block)] disabled:opacity-40"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : null}
                      {canSign && st.rejected > 0 ? (
                        <input
                          value={st.reason}
                          onChange={(e) =>
                            setLineQtys((prev) => ({
                              ...prev,
                              [l.id]: { ...st, reason: e.target.value },
                            }))
                          }
                          placeholder={
                            isEn ? 'Rejection reason (required)' : '请填写拒收原因 *'
                          }
                          className="del-input"
                        />
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>

            {canSign ? (
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>
                    {isEn ? 'Verify Identity & Sign' : '身份核验与独立签收'}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-2)]">
                      {isEn
                        ? 'Verification Code *'
                        : '签收核验码（或手机后4位）*'}
                    </label>
                    <input
                      value={verifyCode}
                      onChange={(e) => setVerifyCode(e.target.value)}
                      placeholder={isEn ? 'e.g. 8001' : '例如 8001'}
                      className="del-input"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-2)]">
                      {isEn ? 'Signer Name *' : '签收人姓名 *'}
                    </label>
                    <input
                      value={signerName}
                      onChange={(e) => setSignerName(e.target.value)}
                      className="del-input"
                    />
                  </div>
                </div>
                <SignaturePad
                  value={signatureData}
                  onChange={setSignatureData}
                  height={150}
                  forceEnglish={isEn}
                />
                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] text-sm font-semibold text-white del-hover-primary"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{isEn ? 'Review & Sign' : '核对数量并提交签收'}</span>
                </button>
              </div>
            ) : (
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-1.5 text-xs">
                <div className="font-semibold text-[var(--primary-text)]">
                  {isEn ? 'POD Recorded' : '已完成电子签收存证'}
                </div>
                <div>
                  {isEn ? 'Signer: ' : '签收人：'}
                  {pod.signerName || '—'} · {isEn ? 'Signed At: ' : '签收时间：'}
                  {pod.completedAt
                    ? pod.completedAt.slice(0, 19).replace('T', ' ')
                    : '—'}
                </div>
                <div className="break-all font-mono text-[10px] text-[var(--text-3)]">
                  SHA-256: {pod.podHash || '—'}
                </div>
                {expiresAt ? (
                  <div className="text-[11px] text-[var(--text-3)]">
                    {isEn ? 'Link expires at: ' : '链接有效期至：'}
                    {expiresAt.slice(0, 16).replace('T', ' ')}
                  </div>
                ) : null}
              </div>
            )}
          </>
        )}
      </div>

      {/* Customer pre-sign confirmation showing accepted & rejected counts */}
      <ModalShell
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={isEn ? 'Confirm Signed Quantities' : '客户签收前二次确认'}
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {isEn ? 'Back' : '返回核对'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirmSubmit()}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white"
            >
              {submitting ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>{isEn ? 'Confirm Sign-off' : '确认签收'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-2.5 text-xs">
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            <div className="rounded-xl bg-[var(--primary-soft)] p-3 text-[var(--primary-text)]">
              <div>{isEn ? 'Accepted Qty' : '实收数量'}</div>
              <div className="mt-1 text-xl font-bold">{summary.signed}</div>
            </div>
            <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-[var(--warning-text)]">
              <div>{isEn ? 'Rejected Qty' : '拒收数量'}</div>
              <div className="mt-1 text-xl font-bold">{summary.rejected}</div>
            </div>
          </div>
          <p className="text-[var(--text-2)]">
            {isEn
              ? 'Submitting generates an immutable SHA-256 receipt digest for this stop.'
              : '提交后将立即生成本站不可篡改电子回单编号与 SHA-256 原件摘要。'}
          </p>
        </div>
      </ModalShell>
    </div>
  )
}
