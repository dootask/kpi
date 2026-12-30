import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpLeft,
  Layers,
  Package,
  Plus,
  Truck,
} from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import type { Serial, Shipment, Transformation } from '@/lib/types'

interface OperationsTabProps {
  initialSub?: 'transforms' | 'shipments' | 'serials'
  transformations: Transformation[]
  shipments: Shipment[]
  serials: Serial[]
  onOpenOperation: (mode: 'transform' | 'merge' | 'rework' | 'shipment') => void
  onTraceSerial: (serialNo: string) => void
}

export function OperationsTab({
  initialSub = 'transforms',
  transformations,
  shipments,
  serials,
  onOpenOperation,
  onTraceSerial,
}: OperationsTabProps) {
  const { locale, t } = useI18n()
  const [sub, setSub] = useState<'transforms' | 'shipments' | 'serials'>(initialSub)
  const [missingOnly, setMissingOnly] = useState(false)

  useEffect(() => {
    setSub(initialSub)
  }, [initialSub])

  const filteredSerials = missingOnly ? serials.filter((s) => s.missing) : serials
  const missingCount = serials.filter((s) => s.missing).length

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 self-start">
          {[
            { key: 'transforms' as const, label: locale === 'zh' ? '加工与合流转换' : 'Transformations' },
            { key: 'shipments' as const, label: locale === 'zh' ? '客户出货关联' : 'Shipments' },
            { key: 'serials' as const, label: locale === 'zh' ? `包装序列 (${serials.length})` : `Serials (${serials.length})` },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setSub(item.key)}
              className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                sub === item.key
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={sub === item.key ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenOperation('merge')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] trace-pill-hover"
          >
            <Layers className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{locale === 'zh' ? '合批试算' : 'Merge Preview'}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenOperation('transform')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] trace-pill-hover"
          >
            <Plus className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{locale === 'zh' ? '登记转换 / 返工' : 'Transform / Rework'}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenOperation('shipment')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
          >
            <Truck className="h-3.5 w-3.5" />
            <span>{locale === 'zh' ? '关联出货单' : 'Link Shipment'}</span>
          </button>
        </div>
      </div>

      {sub === 'transforms' ? (
        <div className="space-y-2.5">
          {transformations.length === 0 ? (
            <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-sm text-[var(--text-3)]">
              {t.common.empty}
            </div>
          ) : (
            transformations.map((tr) => (
              <div key={tr.id} className="rounded-2xl bg-[var(--block)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums text-[var(--text)]">{tr.transform_no}</span>
                    <span className="rounded-md bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                      {tr.transform_type}
                    </span>
                    {tr.is_rework ? (
                      <span className="rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                        {locale === 'zh' ? '显式返工' : 'Rework'}
                      </span>
                    ) : null}
                    {tr.vendor_name ? (
                      <span className="text-xs text-[var(--text-2)]">{tr.vendor_name}</span>
                    ) : null}
                  </div>
                  <div className="text-xs text-[var(--text-3)] tabular-nums">
                    {tr.work_order_no ? `${tr.work_order_no} · ` : ''}
                    {tr.occurred_at.slice(0, 10)} · {tr.actor_name}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[11px] font-medium text-[var(--text-3)]">
                      {locale === 'zh' ? '投入批次（合流输入）' : 'Input Lots'}
                    </div>
                    <div className="mt-1.5 space-y-1">
                      {tr.inputs.map((inp, idx) => (
                        <div key={idx} className="flex items-center justify-between text-xs tabular-nums">
                          <span className="font-medium text-[var(--text)]">{inp.lot_no}</span>
                          <span className="text-[var(--text-2)]">
                            {inp.qty} {inp.uom}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[11px] font-medium text-[var(--text-3)]">
                      {locale === 'zh' ? '产出批次' : 'Output Lots'}
                    </div>
                    <div className="mt-1.5 space-y-1">
                      {tr.outputs.map((out, idx) => (
                        <div key={idx} className="flex items-center justify-between text-xs tabular-nums">
                          <span className="font-semibold text-[var(--primary-text)]">{out.lot_no}</span>
                          <span className="text-[var(--text)]">
                            {out.qty} {out.uom}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                {tr.notes ? <div className="mt-2.5 text-xs text-[var(--text-2)]">{tr.notes}</div> : null}
              </div>
            ))
          )}
        </div>
      ) : null}

      {sub === 'shipments' ? (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          {shipments.length === 0 ? (
            <div className="py-12 text-center text-sm text-[var(--text-3)]">{t.common.empty}</div>
          ) : (
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                    <th className="py-3 pl-4 pr-3 whitespace-nowrap">{locale === 'zh' ? '出货单 / 订单' : 'Shipment / Order'}</th>
                    <th className="px-3 py-3 whitespace-nowrap">{locale === 'zh' ? '客户与目的地' : 'Customer'}</th>
                    <th className="px-3 py-3 whitespace-nowrap">{locale === 'zh' ? '出货批次' : 'Lot'}</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">{locale === 'zh' ? '数量 / 序列' : 'Qty / Serials'}</th>
                    <th className="py-3 pl-3 pr-4 whitespace-nowrap">{locale === 'zh' ? '出货时间' : 'Shipped At'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {shipments.map((sh) => (
                    <tr key={sh.id} className="trace-row-hover">
                      <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                        <div className="font-medium tabular-nums text-[var(--text)]">{sh.shipment_no}</div>
                        <div className="text-xs text-[var(--text-3)] tabular-nums">{sh.sales_order_no}</div>
                      </td>
                      <td className="min-w-0 max-w-[200px] px-3 py-3">
                        <div className="truncate font-medium text-[var(--text)]" title={sh.customer_name}>{sh.customer_name}</div>
                        <div className="truncate text-xs text-[var(--text-3)]" title={sh.destination || sh.carrier_ref}>{sh.destination || sh.carrier_ref}</div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-xs font-medium tabular-nums text-[var(--text)]">
                        {sh.lot_no}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                        <span className="font-semibold text-[var(--primary-text)]">{sh.qty}</span>{' '}
                        <span className="text-xs text-[var(--text-3)]">{sh.uom}</span>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {sh.serial_count} {locale === 'zh' ? '序列' : 'SN'}
                        </div>
                      </td>
                      <td className="py-3 pl-3 pr-4 whitespace-nowrap text-xs text-[var(--text-2)] tabular-nums">
                        {sh.shipped_at.slice(0, 10)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {sub === 'serials' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[var(--text-2)]">
              {locale === 'zh'
                ? `共 ${serials.length} 个序列号，其中 ${missingCount} 个缺失绑定待核查`
                : `${serials.length} serials (${missingCount} missing binding)`}
            </div>
            <button
              type="button"
              onClick={() => setMissingOnly(!missingOnly)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                missingOnly
                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)]'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>{locale === 'zh' ? `仅看缺失待核 (${missingCount})` : `Missing Only (${missingCount})`}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {filteredSerials.slice(0, 80).map((sr) => (
              <div
                key={sr.id}
                className={`rounded-xl p-3 ${
                  sr.missing ? 'bg-[var(--warning-soft)]/70' : 'bg-[var(--block)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[var(--text)]">{sr.serial_no}</span>
                  <button
                    type="button"
                    onClick={() => onTraceSerial(sr.serial_no)}
                    className="inline-flex items-center gap-0.5 rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    <ArrowUpLeft className="h-3 w-3" />
                    <span>{locale === 'zh' ? '溯源' : 'Trace'}</span>
                  </button>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-3)]">
                  <span>{sr.lot_no}</span>
                  {sr.pack_no ? (
                    <span className="inline-flex items-center gap-0.5">
                      <Package className="h-3 w-3" />
                      {sr.pack_no}
                    </span>
                  ) : null}
                  {sr.shipment_no ? <span className="text-[var(--primary-text)]">{sr.shipment_no}</span> : null}
                </div>
                {sr.missing ? (
                  <div className="mt-1 text-[11px] font-medium text-[var(--warning-text)]">
                    {sr.notes || (locale === 'zh' ? '缺失绑定记录待复核' : 'Missing binding review')}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
