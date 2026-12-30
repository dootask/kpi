import { createPortal } from 'react-dom'
import { Printer, X } from 'lucide-react'
import { QrCodeBox } from '@/components/QrCodeBox'
import { useBackLayer } from '@/lib/back-intercept'
import { useT } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Parcel } from '@/lib/types'

/**
 * Batch parcel label & shift handover printable sheet (A4 / 2-up thermal label layout).
 */
export function PrintLabelsModal({
  open,
  parcels,
  title,
  onOpenChange,
}: {
  open: boolean
  parcels: Parcel[]
  title?: string
  onOpenChange: (open: boolean) => void
}) {
  const t = useT()
  const { rendered, state } = useAnimatedPresence(open, 180)
  const close = () => onOpenChange(false)

  useBackLayer(open, close)

  if (!rendered || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={state}
        onClick={close}
        className="mr-backdrop mr-no-print fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="mr-modal-panel mr-print-sheet relative z-10 flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="mr-no-print flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3">
          <h3 className="text-[15px] font-semibold">
            {title ?? t('批量打印包裹标签与交接清单', 'Batch Print Labels & Handover Sheet')}
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white mr-hover-primary"
            >
              <Printer className="size-3.5" />
              <span>{t('打印 / 另存 PDF', 'Print / PDF')}</span>
            </button>
            <button
              type="button"
              onClick={close}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] mr-hover-fill"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="mb-3 flex items-center justify-between text-xs text-[var(--text-3)]">
            <span>
              {t(`共 ${parcels.length} 张包裹标签`, `${parcels.length} parcel labels`)}
            </span>
            <span>{new Date().toLocaleString()}</span>
          </div>
          <div className="mr-label-grid grid grid-cols-1 gap-3 sm:grid-cols-2">
            {parcels.map((p) => (
              <div
                key={p.id}
                className="mr-label-card flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-sm font-bold text-[var(--text)]">
                      {p.shelf_code || '未分配'}
                    </span>
                    <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium">
                      {p.depot_name}
                    </span>
                  </div>
                  <div className="truncate font-mono text-xs font-medium">
                    {p.parcel_no}
                  </div>
                  <div className="truncate text-xs text-[var(--text-2)]">
                    {p.carrier} · {p.tracking_no_masked}
                  </div>
                  <div className="text-xs text-[var(--text-2)]">
                    {p.recipient_dept || t('待认领', 'Unclaimed')} ·{' '}
                    {p.recipient_tail ? `尾号 ${p.recipient_tail}` : '—'} · {p.unit_count}件
                  </div>
                  <div className="flex flex-wrap gap-1 pt-0.5 text-[10px] font-semibold">
                    {p.is_cold && <span className="text-[var(--info-text)]">[冷藏]</span>}
                    {p.is_valuable && <span className="text-[var(--warning-text)]">[贵重·本人领]</span>}
                    {p.is_damaged && <span className="text-[var(--danger-text)]">[破损隔离]</span>}
                  </div>
                </div>
                <QrCodeBox value={p.parcel_no} size={74} className="shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
