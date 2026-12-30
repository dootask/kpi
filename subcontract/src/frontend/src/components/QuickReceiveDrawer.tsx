import { useEffect, useState } from 'react'
import { ScanLine } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { ShipmentRecord } from '@/lib/types'

interface Props {
  open: boolean
  onClose: () => void
  shipment: ShipmentRecord | null
  onBooked: () => void
}

export default function QuickReceiveDrawer({
  open,
  onClose,
  shipment,
  onBooked,
}: Props) {
  const { locale, t } = useI18n()
  const active = useFrozenSnapshot(shipment, open)
  const [boxNo, setBoxNo] = useState('')
  const [okQty, setOkQty] = useState('0')
  const [ngQty, setNgQty] = useState('0')
  const [shortQty, setShortQty] = useState('0')
  const [excType, setExcType] = useState('')
  const [excNote, setExcNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open && shipment) {
      setBoxNo(shipment.boxNo)
      setOkQty(String(shipment.pendingQty || shipment.shippedQty))
      setNgQty('0')
      setShortQty('0')
      setExcType('')
      setExcNote('')
    }
  }, [open, shipment])

  const shipped = active?.shippedQty ?? 0
  const okNum = Math.max(0, Number(okQty) || 0)
  const ngNum = Math.max(0, Number(ngQty) || 0)
  const shortNum = Math.max(0, Number(shortQty) || 0)
  const overNum = Math.max(0, okNum + ngNum - shipped)
  const sumMatch = okNum + ngNum + shortNum === shipped || overNum > 0

  const handleSubmit = async () => {
    if (!active) return
    setSubmitting(true)
    try {
      const res = await api.createReceipt({
        subOrderId: active.subOrderId,
        shipmentId: active.id,
        boxNo: boxNo.trim() || active.boxNo,
        receivedOk: okNum,
        receivedNg: ngNum,
        shortQty: shortNum,
        exceptionType: overNum > 0 ? 'overage' : excType,
        exceptionNote: excNote.trim(),
      })
      await showToast(
        'success',
        res.idempotentReplay
          ? locale === 'zh'
            ? `箱号 ${active.boxNo} 已幂等返回原收货单，未重复入账`
            : `Box ${active.boxNo} replayed idempotently`
          : locale === 'zh'
            ? `已完成箱号 ${active.boxNo} 核收登记`
            : `Booked receipt for ${active.boxNo}`,
      )
      onBooked()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('bookReceipt')}
      subtitle={
        active
          ? `${active.orderNo} · ${active.boxNo} (${active.vendorName})`
          : ''
      }
      widthClass="md:max-w-[520px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting || !sumMatch}
            onClick={handleSubmit}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white sc-hover-primary disabled:opacity-50"
          >
            {submitting ? t('loading') : t('submit')}
          </button>
        </div>
      }
    >
      {active ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl bg-[var(--info-soft)] px-3 py-2.5 text-xs text-[var(--info-text)]">
            <ScanLine className="h-4 w-4 shrink-0" />
            <span>{t('boxScanHint')}</span>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '原发货数（不可改）' : 'Original Shipped (Immutable)'}</div>
              <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                {active.shippedQty.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '批号 / 运单' : 'Lot / Tracking'}</div>
              <div className="mt-1 font-medium text-[var(--text)] truncate">
                {active.lotNo || '—'} · {active.trackingNo || '—'}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '核验箱号（扫码/手输）' : 'Carton / Box No.'}
            </label>
            <input
              className="sc-input font-mono"
              value={boxNo}
              onChange={(e) => setBoxNo(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('ok')}
              </label>
              <input
                type="number"
                min={0}
                className="sc-input tabular-nums"
                value={okQty}
                onChange={(e) => setOkQty(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('ng')}
              </label>
              <input
                type="number"
                min={0}
                className="sc-input tabular-nums"
                value={ngQty}
                onChange={(e) => setNgQty(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('short')}
              </label>
              <input
                type="number"
                min={0}
                className="sc-input tabular-nums"
                value={shortQty}
                onChange={(e) => setShortQty(e.target.value)}
              />
            </div>
          </div>

          <div
            className={`rounded-xl px-3 py-2 text-xs tabular-nums ${
              overNum > 0
                ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                : sumMatch
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
            }`}
          >
            {overNum > 0
              ? locale === 'zh'
                ? `检测到超收 ${overNum} 件：原发货数 ${shipped} 保持不变，将自动转入超收异常处置。`
                : `Overage detected (+${overNum}): original shipped ${shipped} stays unchanged and opens an overage exception.`
              : sumMatch
                ? locale === 'zh'
                  ? `数量守恒通过：${okNum} 合格 + ${ngNum} 不良 + ${shortNum} 短装 = ${shipped} 发货数`
                  : `Conservation OK: ${okNum} OK + ${ngNum} NG + ${shortNum} Short = ${shipped}`
                : locale === 'zh'
                  ? `数量不守恒：当前合计 ${okNum + ngNum + shortNum} ≠ 发货数 ${shipped}`
                  : `Conservation mismatch: sum ${okNum + ngNum + shortNum} != shipped ${shipped}`}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '异常分类（可选）' : 'Exception Type (Optional)'}
            </label>
            <AppSelect
              value={overNum > 0 ? 'overage' : excType}
              onValueChange={setExcType}
              disabled={overNum > 0}
              options={[
                { value: '', label: locale === 'zh' ? '无异常 / 按短装自动识别' : 'None / Auto-detect shortage' },
                { value: 'shortage', label: t('excShortage') },
                { value: 'overage', label: t('excOverage') },
                { value: 'mixed_lot', label: t('excMixedLot') },
                { value: 'damaged_packaging', label: t('excDamaged') },
              ]}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '核收与异常备注' : 'Receiving Notes'}
            </label>
            <textarea
              className="sc-textarea"
              value={excNote}
              onChange={(e) => setExcNote(e.target.value)}
              placeholder={
                locale === 'zh'
                  ? '记录实点数、包装状况或混批差异说明'
                  : 'Describe actual count, packaging condition, or lot variance'
              }
            />
          </div>
        </div>
      ) : null}
    </DrawerShell>
  )
}
