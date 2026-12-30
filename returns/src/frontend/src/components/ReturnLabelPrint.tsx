import { Printer, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { QrCodeCanvas } from '@/components/CommonUI'
import { useBackLayer } from '@/lib/back-intercept'
import { useLocale } from '@/lib/i18n'
import type { RmaDetailPayload } from '@/lib/types'

/**
 * Printable Thermal / A4 Return Shipping Label Overlay.
 * Strictly isolated via `.rma-print-label` CSS `@media print` so browser printing
 * outputs a clean shipping label without any app navigation chrome.
 */
export function ReturnLabelPrintModal({
  detail,
  onClose,
}: {
  detail: RmaDetailPayload | null
  onClose: () => void
}) {
  const { t } = useLocale()
  useBackLayer(Boolean(detail), onClose)

  if (!detail) return null
  const { rma, lines } = detail
  const qrPayload = JSON.stringify({
    rmaNo: rma.rmaNo,
    orderNo: rma.orderNo,
    trackingNo: rma.trackingNo || '',
    parcels: rma.expectedParcelCount,
  })

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]">
      <div className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)] shadow-xl">
        <div className="rma-no-print flex shrink-0 items-center justify-between px-5 py-3.5" style={{ borderBottom: '1px solid var(--separator)' }}>
          <h3 className="text-[15px] font-semibold">
            {t('打印退货标签', 'Print Return Label')} · {rma.rmaNo}
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white rma-hover-primary"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{t('打印 / 存 PDF', 'Print / PDF')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] rma-hover-fill"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="rma-print-label rounded-xl border border-dashed border-[var(--text-4)] bg-white p-5 text-[#1F2329]">
            <div className="flex items-start justify-between gap-3 border-b border-[#E5E6EB] pb-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#646A73]">
                  RETURN AUTHORIZATION / 退换货专用签
                </div>
                <div className="mt-1 font-mono text-xl font-bold tracking-tight">
                  {rma.rmaNo}
                </div>
                <div className="mt-0.5 text-xs text-[#646A73]">
                  {t('原订单', 'Order')}: {rma.orderNo} · {t('预计包裹', 'Parcels')}: {rma.expectedParcelCount}
                </div>
              </div>
              <QrCodeCanvas value={qrPayload} size={86} />
            </div>

            <div className="mt-3 space-y-1.5 border-b border-[#E5E6EB] pb-3 text-xs">
              <div className="font-semibold text-[#646A73]">
                {t('寄回仓点地址', 'RETURN TO WAREHOUSE')}
              </div>
              <div className="text-sm font-semibold leading-snug">
                {rma.returnAddress || '—'}
              </div>
              <div className="text-[#646A73]">
                {t('寄件人', 'Sender')}: {rma.customerName}
                {rma.trackingNo ? ` · ${rma.carrier} ${rma.trackingNo}` : ''}
              </div>
            </div>

            <div className="mt-3">
              <div className="mb-1.5 text-[11px] font-semibold text-[#646A73]">
                {t('退回商品清单（放入箱内便于扫码验货）', 'ITEMS ENCLOSED')}
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E6EB] text-[#646A73]">
                    <th className="py-1 font-medium">SKU</th>
                    <th className="py-1 font-medium">{t('商品', 'Item')}</th>
                    <th className="py-1 text-right font-medium">{t('数量', 'Qty')}</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.id} className="border-b border-[#F2F3F5]">
                      <td className="py-1.5 font-mono text-[11px]">{l.sku}</td>
                      <td className="py-1.5">
                        {l.itemName}
                        {l.variant ? ` (${l.variant})` : ''}
                      </td>
                      <td className="py-1.5 text-right font-semibold tabular-nums">
                        ×{l.requestedQty}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
