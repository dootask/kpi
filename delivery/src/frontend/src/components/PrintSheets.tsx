import { translateRelation, useLocale } from '@/lib/i18n'
import type { DeliveryRoute, SingleStopPod } from '@/lib/types'

/**
 * Isolated single-stop POD print sheet (supports A4 and 80mm thermal receipt).
 * STRICTLY renders only the single target stop — zero sibling stop data!
 */
export function SingleStopPodPrintSheet({
  pod,
  mode,
}: {
  pod: SingleStopPod | null
  mode: 'a4' | 'thermal'
}) {
  const { locale, L } = useLocale()
  if (!pod) return null
  const isThermal = mode === 'thermal'

  return (
    <div
      className={`del-print-area hidden print:block ${
        isThermal ? 'thermal-80mm' : ''
      }`}
    >
      <div className={isThermal ? 'space-y-2' : 'space-y-4'}>
        <div className="border-b border-black pb-2">
          <div
            className={
              isThermal ? 'text-sm font-bold text-center' : 'text-lg font-bold'
            }
          >
            {L('电子配送签收单（POD）', 'Electronic Proof of Delivery (POD)')}
          </div>
          <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs">
            <span>
              {L('回单编号：', 'POD No: ')}
              {pod.podNo || L('未签收', 'Unsigned')}
            </span>
            <span>
              {L('站点编号：', 'Stop No: ')}
              {pod.stopNo}
            </span>
            <span>
              {L('配送日期：', 'Date: ')}
              {pod.routeDate}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
          <div>
            {L('收货单位：', 'Customer: ')}
            {pod.customerName}
          </div>
          <div>
            {L('联系人：', 'Contact: ')}
            {pod.contactName} ({pod.contactPhone})
          </div>
          <div className="sm:col-span-2">
            {L('收货地址：', 'Address: ')}
            {pod.address}
          </div>
          <div>
            {L('时间窗：', 'Time Window: ')}
            {pod.timeWindowStart}–{pod.timeWindowEnd}
          </div>
          <div>
            {L('签收时间：', 'Signed At: ')}
            {pod.completedAt ? pod.completedAt.slice(0, 19).replace('T', ' ') : '—'}
          </div>
        </div>

        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-y border-black">
              <th className="py-1 text-left">{L('订单/SKU', 'Order / SKU')}</th>
              <th className="py-1 text-left">{L('商品名称', 'Item')}</th>
              <th className="py-1 text-right">{L('发运', 'Disp.')}</th>
              <th className="py-1 text-right">{L('实收', 'Signed')}</th>
              <th className="py-1 text-right">{L('拒收/少损', 'Rej / Loss')}</th>
            </tr>
          </thead>
          <tbody>
            {pod.consignments.flatMap((c) =>
              c.lines.map((l) => (
                <tr key={l.id} className="border-b border-gray-300">
                  <td className="py-1 pr-2">
                    <div>{l.orderNo}</div>
                    <div className="text-[10px] text-gray-600">{l.sku}</div>
                  </td>
                  <td className="py-1 pr-2">
                    <div>{l.itemName}</div>
                    {l.exceptionReason ? (
                      <div className="text-[10px] text-gray-600">
                        {L('备注：', 'Note: ')}
                        {l.exceptionReason}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-1 text-right tabular-nums">
                    {l.dispatchedQty}
                    {l.unit}
                  </td>
                  <td className="py-1 text-right font-semibold tabular-nums">
                    {l.signedQty}
                    {l.unit}
                  </td>
                  <td className="py-1 text-right tabular-nums">
                    {L('拒', 'R')}
                    {l.rejectedQty}/{L('少', 'L')}
                    {l.shortageQty + l.damagedQty}
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>

        <div className="space-y-1 border-t border-black pt-2 text-xs">
          <div>
            {L('签收人：', 'Signer: ')}
            {pod.signerName || '—'} ({L('关系：', 'Relation: ')}
            {translateRelation(pod.signerRelation, locale)}
            {pod.isProxySign
              ? ` · ${L('代签原因：', 'Proxy Reason: ')}${pod.proxyReason}`
              : ''}
            )
          </div>
          {pod.signatureData ? (
            <div className="mt-1">
              <div className="text-[11px] text-gray-600">
                {L('手写签名：', 'Signature:')}
              </div>
              <img
                src={pod.signatureData}
                alt="Signature"
                className="mt-1 h-16 max-w-[220px] border border-gray-300 object-contain"
              />
            </div>
          ) : null}
          <div className="break-all font-mono text-[10px] text-gray-600">
            {L('原件 SHA-256：', 'Original SHA-256: ')}
            {pod.podHash || '—'}
          </div>
        </div>

        {pod.records.filter((r) => r.attemptType === 'dispute_amendment').length > 0 ? (
          <div className="border-t border-dashed border-gray-500 pt-2 text-xs">
            <div className="font-semibold">
              {L('争议更正记录（保留原回单）', 'Dispute Amendments (Original Preserved)')}
            </div>
            {pod.records
              .filter((r) => r.attemptType === 'dispute_amendment')
              .map((r) => (
                <div key={r.id} className="mt-1 text-[11px]">
                  [{r.createdAt.slice(0, 16).replace('T', ' ')}] {r.reason} ·{' '}
                  {L('摘要', 'Digest')} {r.podHash.slice(0, 16)}…
                </div>
              ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** Route loading manifest print sheet (dispatcher / warehouse use only) */
export function RouteManifestPrintSheet({
  route,
}: {
  route: DeliveryRoute | null
}) {
  const { L } = useLocale()
  if (!route) return null
  return (
    <div className="del-print-area hidden print:block">
      <div className="space-y-4">
        <div className="border-b border-black pb-2">
          <div className="text-lg font-bold">
            {L('装车配货清单', 'Route Loading Manifest')} · {route.routeNo}
          </div>
          <div className="mt-1 flex flex-wrap gap-4 text-xs">
            <span>
              {L('线路：', 'Route: ')}
              {route.title}
            </span>
            <span>
              {L('日期：', 'Date: ')}
              {route.routeDate}
            </span>
            <span>
              {L('发运仓：', 'Depot: ')}
              {route.depotName || '—'}
            </span>
            <span>
              {L('承运司机：', 'Driver: ')}
              {route.driverName || L('未分派', 'Unassigned')} ({route.vehicleNo || '—'})
            </span>
            <span>
              {L('分派版本：', 'Dispatch Version: ')}v{route.dispatchVersion}
            </span>
          </div>
        </div>

        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-y border-black">
              <th className="py-1 text-left">{L('站序', 'Seq')}</th>
              <th className="py-1 text-left">{L('停靠客户 / 地址', 'Customer / Address')}</th>
              <th className="py-1 text-left">{L('时间窗', 'Window')}</th>
              <th className="py-1 text-left">{L('订单与商品明细', 'Orders & Items')}</th>
              <th className="py-1 text-right">{L('应装量', 'Qty')}</th>
              <th className="py-1 text-center">{L('核货', 'Check')}</th>
            </tr>
          </thead>
          <tbody>
            {route.stops.map((s) => (
              <tr key={s.id} className="border-b border-gray-300 align-top">
                <td className="py-1.5 pr-2 font-semibold">#{s.seqNo}</td>
                <td className="py-1.5 pr-2">
                  <div className="font-semibold">{s.customerName}</div>
                  <div className="text-[11px] text-gray-600">{s.address}</div>
                  <div className="text-[11px] text-gray-600">
                    {s.contactName} {s.contactPhone}
                  </div>
                </td>
                <td className="py-1.5 pr-2 whitespace-nowrap">
                  {s.timeWindowStart}–{s.timeWindowEnd}
                </td>
                <td className="py-1.5 pr-2">
                  {s.consignments.flatMap((c) =>
                    c.lines.map((l) => (
                      <div key={l.id}>
                        {l.orderNo} · {l.sku} {l.itemName} × {l.dispatchedQty}
                        {l.unit}
                      </div>
                    )),
                  )}
                </td>
                <td className="py-1.5 text-right font-semibold tabular-nums">
                  {s.conservation.dispatchedQty}
                </td>
                <td className="py-1.5 text-center">☐</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-between pt-4 text-xs">
          <span>{L('仓库复核签字：', 'Warehouse Check: ')}________________</span>
          <span>{L('承运司机签字：', 'Driver Sign: ')}________________</span>
          <span>
            {L('总发运件数：', 'Total Dispatched: ')}
            {route.conservation.dispatchedQty}
          </span>
        </div>
      </div>
    </div>
  )
}
