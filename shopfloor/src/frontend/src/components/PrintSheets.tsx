import { useEffect, useState } from 'react'
import { Printer, X } from 'lucide-react'
import QRCode from 'qrcode'
import { formatFpy, useT } from '@/lib/i18n'
import type { WorkOrder } from '@/lib/types'

export function PrintTravelerSheet({
  workOrder,
  onClose,
}: {
  workOrder: WorkOrder | null
  onClose: () => void
}) {
  const t = useT()
  const [lotQrs, setLotQrs] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!workOrder) return
    let active = true
    Promise.all(
      workOrder.lots.map(async (lot) => {
        const url = await QRCode.toDataURL(lot.qrCode, { width: 120, margin: 1 })
        return [lot.id, url] as const
      }),
    )
      .then((pairs) => {
        if (!active) return
        setLotQrs(Object.fromEntries(pairs))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [workOrder])

  if (!workOrder) return null

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-[var(--canvas)]">
      <div className="sf-no-print flex shrink-0 items-center justify-between border-b border-[var(--separator)] bg-[var(--block)] px-4 py-3">
        <div className="text-sm font-semibold">
          {t('A4 工序流转卡与批次条码打印预览', 'A4 Process Traveler & Lot QR Print Preview')}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
          >
            <Printer className="h-3.5 w-3.5" />
            {t('立即打印 / 另存 PDF', 'Print / Save PDF')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-8">
        <div className="sf-print-area mx-auto max-w-[210mm] rounded-xl bg-white p-6 text-[#1f2329] shadow-sm">
          <div className="flex items-start justify-between border-b-2 border-[#1f2329] pb-3">
            <div>
              <h1 className="text-xl font-bold">
                {t('车间生产工序流转卡', 'Shop Floor Process Traveler')}
              </h1>
              <p className="mt-1 text-xs text-[#646a73]">
                {t('生产单号', 'Work Order')}: {workOrder.woNo} ·{' '}
                {t('工艺路线', 'Route')}: {workOrder.routeCode} v
                {workOrder.routeVersion}
              </p>
            </div>
            <div className="text-right text-xs">
              <div>
                {t('产品', 'Product')}: {workOrder.productName} (
                {workOrder.productCode})
              </div>
              <div>
                {t('计划 / 下达', 'Planned / Released')}:{' '}
                {workOrder.plannedQty} / {workOrder.releasedQty} {workOrder.unit}
              </div>
              <div>
                {t('末站净合格 / 首过率', 'Terminal Good / FPY')}:{' '}
                {workOrder.conservation.terminalNetGoodQty} {workOrder.unit} /{' '}
                {formatFpy(workOrder.conservation.fpyRate)}
              </div>
            </div>
          </div>

          {workOrder.lots.map((lot) => (
            <div
              key={lot.id}
              className="mt-5 break-inside-avoid border border-[#d0d5dd] p-4"
            >
              <div className="flex items-center justify-between gap-4 border-b border-[#e5e7eb] pb-3">
                <div className="space-y-1 text-xs">
                  <div className="text-sm font-bold">
                    {t('批次号', 'Lot')}: {lot.lotNo} ({lot.lotType})
                  </div>
                  <div>
                    {t('批次数量', 'Lot Qty')}: {lot.lotQty} {workOrder.unit} ·{' '}
                    {t('班组', 'Team')}: {lot.teamName}
                  </div>
                  <div className="font-mono text-[11px] text-[#646a73]">
                    QR: {lot.qrCode}
                  </div>
                </div>
                {lotQrs[lot.id] ? (
                  <img
                    src={lotQrs[lot.id]}
                    alt={lot.lotNo}
                    className="h-24 w-24 shrink-0"
                  />
                ) : null}
              </div>

              <table className="mt-3 w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-[#f2f3f5] text-left">
                    <th className="border border-[#d0d5dd] px-2 py-1.5">
                      {t('工序', 'Step')}
                    </th>
                    <th className="border border-[#d0d5dd] px-2 py-1.5">
                      {t('工位', 'Station')}
                    </th>
                    <th className="border border-[#d0d5dd] px-2 py-1.5 text-right">
                      {t('接收/返入', 'Recv')}
                    </th>
                    <th className="border border-[#d0d5dd] px-2 py-1.5 text-right">
                      {t('在制', 'WIP')}
                    </th>
                    <th className="border border-[#d0d5dd] px-2 py-1.5 text-right">
                      {t('合格', 'Good')}
                    </th>
                    <th className="border border-[#d0d5dd] px-2 py-1.5 text-right">
                      {t('待判', 'Hold')}
                    </th>
                    <th className="border border-[#d0d5dd] px-2 py-1.5 text-right">
                      {t('报废', 'Scrap')}
                    </th>
                    <th className="border border-[#d0d5dd] px-2 py-1.5">
                      {t('签字核验', 'Sign')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lot.operations.map((op) => (
                    <tr key={op.id}>
                      <td className="border border-[#d0d5dd] px-2 py-1.5 font-medium">
                        {op.stepCode} {op.stepName}
                      </td>
                      <td className="border border-[#d0d5dd] px-2 py-1.5">
                        {op.stationCode}
                      </td>
                      <td className="border border-[#d0d5dd] px-2 py-1.5 text-right tabular-nums">
                        {op.receivedQty + op.reworkInQty}
                      </td>
                      <td className="border border-[#d0d5dd] px-2 py-1.5 text-right tabular-nums">
                        {op.wipQty}
                      </td>
                      <td className="border border-[#d0d5dd] px-2 py-1.5 text-right tabular-nums">
                        {op.goodRetainedQty + op.goodTransferredQty}
                      </td>
                      <td className="border border-[#d0d5dd] px-2 py-1.5 text-right tabular-nums">
                        {op.holdQty}
                      </td>
                      <td className="border border-[#d0d5dd] px-2 py-1.5 text-right tabular-nums">
                        {op.scrapQty}
                      </td>
                      <td className="border border-[#d0d5dd] px-2 py-1.5 text-[#8f959e]">
                        {op.claimedByName || '________'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
