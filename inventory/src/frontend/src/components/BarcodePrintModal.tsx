import { useEffect, useRef, useState } from 'react'
import { Printer, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { useBackLayer } from '@/lib/back-intercept'
import { encodeCode128B, generateQrDataUrl } from '@/lib/barcode'
import { formatMoney, useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Sku } from '@/lib/types'

interface BarcodePrintModalProps {
  skus: Array<Sku> | null
  onClose: () => void
}

export function BarcodePrintModal({ skus, onClose }: BarcodePrintModalProps) {
  const { t } = useLocale()
  const open = skus !== null && skus.length > 0
  const { rendered, state } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  const [copies, setCopies] = useState('1')
  const [qrMap, setQrMap] = useState<Record<string, string>>({})
  const snapshotRef = useRef<Array<Sku>>([])

  useEffect(() => {
    if (!skus || skus.length === 0) return
    snapshotRef.current = skus
    let cancelled = false
    Promise.all(
      skus.map(async (s) => {
        const url = await generateQrDataUrl(
          JSON.stringify({
            sku: s.skuCode,
            barcode: s.barcode || s.skuCode,
            name: s.name,
          }),
        ).catch(() => '')
        return [s.id, url] as const
      }),
    ).then((entries) => {
      if (cancelled) return
      const next: Record<string, string> = {}
      for (const [id, url] of entries) {
        if (url) next[id] = url
      }
      setQrMap(next)
    })
    return () => {
      cancelled = true
    }
  }, [skus])

  if (!rendered) return null

  const list = open && skus ? skus : snapshotRef.current
  const repeatCount = Math.max(1, Math.min(6, Number(copies) || 1))
  const stickers: Array<{ key: string; sku: Sku }> = []
  for (const sku of list) {
    for (let i = 0; i < repeatCount; i++) {
      stickers.push({ key: `${sku.id}_${i}`, sku })
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={state}
        onClick={onClose}
        className="inv-backdrop inv-no-print fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="inv-modal-panel relative z-10 flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        {/* Header (hidden in print) */}
        <div className="inv-no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('printA4Title')}
            </h3>
            <p className="text-[11px] text-[var(--text-3)]">
              共 {list.length} 个商品 × {repeatCount} 份 = {stickers.length} 张货架贴纸（A4 三列排版）
            </p>
          </div>
          <div className="flex items-center gap-2">
            <AppSelect
              variant="pill"
              value={copies}
              onValueChange={setCopies}
              options={[
                { value: '1', label: '每品 1 张' },
                { value: '2', label: '每品 2 张' },
                { value: '3', label: '每品 3 张' },
                { value: '6', label: '每品 6 张' },
              ]}
            />
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition inv-hover-primary"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{t('printNow')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] inv-hover-fill"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <div className="inv-print-sheet flex-1 overflow-y-auto bg-neutral-100 p-5 dark:bg-neutral-900">
          <div className="inv-print-grid mx-auto grid max-w-[210mm] grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
            {stickers.map(({ key, sku }) => {
              const bc = encodeCode128B(sku.barcode || sku.skuCode)
              const qr = qrMap[sku.id]
              return (
                <div
                  key={key}
                  className="inv-sticker-card flex flex-col justify-between rounded-xl border border-neutral-200 bg-white p-3 text-neutral-900 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[11px] font-bold tracking-tight text-neutral-900">
                        {sku.skuCode}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-xs font-semibold leading-snug text-neutral-900">
                        {sku.name}
                      </div>
                      {sku.spec && (
                        <div className="mt-0.5 truncate text-[10px] text-neutral-500">
                          {sku.spec}
                        </div>
                      )}
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-neutral-600">
                        <span>{sku.category}</span>
                        <span>·</span>
                        <span>单位：{sku.unit}</span>
                      </div>
                    </div>
                    {qr && (
                      <img
                        src={qr}
                        alt={sku.skuCode}
                        className="h-16 w-16 shrink-0 rounded border border-neutral-100"
                      />
                    )}
                  </div>

                  <div className="mt-2.5 border-t border-dashed border-neutral-200 pt-2">
                    <svg
                      viewBox={`0 0 ${bc.viewBoxWidth} 32`}
                      className="mx-auto h-7 w-full"
                      preserveAspectRatio="none"
                    >
                      {bc.bars.map((b, i) => (
                        <rect
                          key={i}
                          x={b.x}
                          y={0}
                          width={b.w}
                          height={32}
                          fill="#111827"
                        />
                      ))}
                    </svg>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-neutral-700">
                      <span className="font-mono tracking-wider">{bc.text}</span>
                      {sku.refSalePrice > 0 && (
                        <span className="font-semibold tabular-nums">
                          {formatMoney(sku.refSalePrice)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
