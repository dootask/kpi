import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileText, Lock, Truck } from 'lucide-react'
import { QuantityProgressBar, StatusBadge } from '@/components/StatusBadges'
import { api } from '@/lib/api'
import { showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { PortalPayload } from '@/lib/types'

export default function PortalView({ token }: { token: string }) {
  const { locale, t } = useI18n()
  const { embed, hideHeader } = useHost()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [data, setData] = useState<PortalPayload | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [loading, setLoading] = useState(true)

  // Confirm form
  const [offeredQty, setOfferedQty] = useState('')
  const [promisedDate, setPromisedDate] = useState('')
  const [commitment, setCommitment] = useState('')
  const [submitter, setSubmitter] = useState('')

  // Quick ship form
  const [boxNo, setBoxNo] = useState('')
  const [lotNo, setLotNo] = useState('')
  const [shipQty, setShipQty] = useState('')
  const [trackingNo, setTrackingNo] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await api.getPortal(token)
      setData(res)
      setOfferedQty(String(res.order.orderedTotal))
      setPromisedDate(res.order.promisedDate)
      setCommitment(res.order.vendorProcessCommitment || '')
    } catch (err) {
      setData(null)
      setErrorMsg((err as Error).message || t('revokedNotice'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [token])

  // Auto-sync height for iframe embed contract (§7)
  useEffect(() => {
    if (!embed || typeof window === 'undefined' || window.parent === window) return
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastHeight = 0
    let timer = 0
    const send = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage({ type: 'dootask:subcontract:resize', height: h }, '*')
      }
    }
    send()
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(send, 50)
    })
    ro.observe(el)
    return () => {
      window.clearTimeout(timer)
      ro.disconnect()
    }
  }, [embed, data, errorMsg])

  const handleConfirm = async () => {
    if (!data) return
    setBusy(true)
    try {
      await api.portalConfirm(token, {
        version: data.order.version,
        offeredQty: Number(offeredQty) || data.order.orderedTotal,
        promisedDate,
        processCommitment: commitment,
        submittedBy: submitter || data.order.vendorName,
      })
      await showToast('success', locale === 'zh' ? '已提交确认与工艺承诺' : 'Order confirmation submitted')
      await load()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleShip = async () => {
    if (!data) return
    if (!boxNo.trim() || !(Number(shipQty) > 0)) {
      await showToast('warning', locale === 'zh' ? '请填写箱号与发货数量' : 'Enter box number and shipped quantity')
      return
    }
    setBusy(true)
    try {
      await api.portalShip(token, {
        boxNo: boxNo.trim(),
        lotNo: lotNo.trim(),
        shippedQty: Number(shipQty),
        trackingNo: trackingNo.trim(),
        carrier: locale === 'zh' ? '外协物流' : 'Carrier',
        autoDispatch: true,
        submittedBy: submitter || data.order.vendorName,
      })
      await showToast('success', locale === 'zh' ? `已登记箱号 ${boxNo.trim()} 发货` : `Dispatched ${boxNo.trim()}`)
      setBoxNo('')
      setShipQty('')
      await load()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      ref={rootRef}
      className={`mx-auto w-full max-w-4xl ${embed ? 'p-2' : 'px-4 py-6 md:px-6'}`}
    >
      {!hideHeader ? (
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2F6B57] text-white">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-[var(--text)]">{t('portalTitle')}</h1>
              <p className="text-xs text-[var(--text-2)]">{t('portalSubtitle')}</p>
            </div>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-sm text-[var(--text-2)]">
          {t('loading')}
        </div>
      ) : errorMsg || !data ? (
        <div className="rounded-2xl bg-[var(--block)] p-10 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-3)]">
            <Lock className="h-5 w-5" />
          </div>
          <p className="text-sm font-medium text-[var(--text)]">{t('revokedNotice')}</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-[var(--text)]">
                    {data.order.orderNo}
                  </span>
                  <StatusBadge status={data.order.status} />
                  {data.order.pendingReconfirm ? (
                    <StatusBadge status="pending_reconfirm" />
                  ) : null}
                </div>
                <h2 className="mt-1 text-base font-semibold text-[var(--text)]">
                  {data.order.title}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-2)]">
                  {data.order.vendorName} · {data.order.processType} · {data.order.drawingCode} ({data.order.drawingVersion})
                </p>
              </div>
              <div className="rounded-lg bg-[var(--warning-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--warning-text)]">
                {data.watermarkText}
              </div>
            </div>

            <div className="mt-4">
              <QuantityProgressBar
                ordered={data.order.orderedTotal}
                ok={data.order.receivedOkTotal}
                ng={data.order.receivedNgTotal}
                short={data.order.shortTotal}
                pending={data.order.pendingTotal}
              />
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-[var(--text-2)]">
                <span>{t('ordered')}: {data.order.orderedTotal}</span>
                <span>{t('shipped')}: {data.order.shippedTotal}</span>
                <span>{t('remaining')}: {data.order.remainingTotal}</span>
                <span>{t('ok')}: {data.order.receivedOkTotal}</span>
                <span>{t('ng')}: {data.order.receivedNgTotal}</span>
                <span>{t('short')}: {data.order.shortTotal}</span>
              </div>
            </div>
          </div>

          {data.scopeLevel === 'order_collaborate' &&
          (data.order.status === 'invited' || data.order.pendingReconfirm) ? (
            <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
                {data.order.pendingReconfirm ? t('reconfirmDrawing') : t('confirmOrder')}
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <input
                  className="sc-input tabular-nums"
                  type="number"
                  value={offeredQty}
                  onChange={(e) => setOfferedQty(e.target.value)}
                  placeholder={locale === 'zh' ? '确认可接量' : 'Confirmed Qty'}
                />
                <input
                  className="sc-input"
                  type="date"
                  value={promisedDate}
                  onChange={(e) => setPromisedDate(e.target.value)}
                />
                <input
                  className="sc-input"
                  value={submitter}
                  onChange={(e) => setSubmitter(e.target.value)}
                  placeholder={locale === 'zh' ? '确认人姓名' : 'Contact Name'}
                />
              </div>
              <textarea
                className="sc-textarea"
                value={commitment}
                onChange={(e) => setCommitment(e.target.value)}
                placeholder={locale === 'zh' ? '填写工艺承诺与图纸版本确认说明' : 'Enter process commitment'}
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirm}
                className="inline-flex h-9 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sc-hover-primary disabled:opacity-50"
              >
                {data.order.pendingReconfirm ? t('reconfirmDrawing') : t('confirmOrder')}
              </button>
            </div>
          ) : null}

          {data.scopeLevel === 'order_collaborate' &&
          !data.order.pendingReconfirm &&
          data.order.remainingTotal > 0 &&
          ['confirmed', 'in_progress', 'partially_received'].includes(data.order.status) ? (
            <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                <Truck className="h-4 w-4 text-[var(--info-text)]" />
                {t('dispatchBox')}
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <input
                  className="sc-input font-mono"
                  placeholder={locale === 'zh' ? '箱号 *' : 'Box No. *'}
                  value={boxNo}
                  onChange={(e) => setBoxNo(e.target.value)}
                />
                <input
                  className="sc-input font-mono"
                  placeholder={locale === 'zh' ? '批号' : 'Lot No.'}
                  value={lotNo}
                  onChange={(e) => setLotNo(e.target.value)}
                />
                <input
                  type="number"
                  min={1}
                  max={data.order.remainingTotal}
                  className="sc-input tabular-nums"
                  placeholder={`${locale === 'zh' ? '数量 ≤' : 'Qty <='} ${data.order.remainingTotal}`}
                  value={shipQty}
                  onChange={(e) => setShipQty(e.target.value)}
                />
                <input
                  className="sc-input"
                  placeholder={locale === 'zh' ? '运单号' : 'Tracking No.'}
                  value={trackingNo}
                  onChange={(e) => setTrackingNo(e.target.value)}
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleShip}
                className="inline-flex h-9 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sc-hover-primary disabled:opacity-50"
              >
                {t('dispatchBox')}
              </button>
            </div>
          ) : null}

          {data.qualityFeedback.length > 0 ? (
            <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                <AlertTriangle className="h-4 w-4 text-[var(--warning-text)]" />
                {t('tabQuality')}
              </div>
              {data.qualityFeedback.map((qf) => (
                <div key={qf.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-medium">{qf.feedbackNo} · {qf.boxNo}</span>
                    <StatusBadge status={qf.status} />
                  </div>
                  <p className="text-[var(--text)]">{qf.defectDesc}</p>
                  <p className="text-[var(--text-2)]">
                    {locale === 'zh' ? '整改截止日' : 'Due'}: {qf.rectificationDueDate || '—'} · {locale === 'zh' ? '不良数' : 'Defects'}: {qf.defectQty}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          {data.attachments.length > 0 ? (
            <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                <FileText className="h-4 w-4 text-[var(--text-2)]" />
                {t('colDrawing')}
              </div>
              {data.attachments.map((att) => (
                <div key={att.id} className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--text)]">{att.filename} ({att.drawingVersion})</div>
                    <div className="truncate text-[var(--text-3)]">{att.watermarkText}</div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] text-[var(--warning-text)]">
                    {t('watermarkTag')}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
