import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  Building2,
  ClipboardPlus,
  Edit3,
  History,
  Printer,
  Trash2,
  X,
} from 'lucide-react'
import {
  OrderTypeBadge,
  StockStatusBadge,
  UserChip,
} from '@/components/InventoryBadges'
import { deleteSkuApi, fetchSkuDetail } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { encodeCode128B, generateQrDataUrl } from '@/lib/barcode'
import { confirmAction, showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { formatMoney, formatQty, useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Sku, StockLedgerEntry } from '@/lib/types'

interface SkuDetailDrawerProps {
  skuId: string | null
  isAdmin: boolean
  onClose: () => void
  onEditSku: (sku: Sku) => void
  onPrintSku: (sku: Sku) => void
  onQuickOrder: (sku: Sku, orderType: 'purchase_in' | 'sale_out') => void
  onCreateReplenishTask: (sku: Sku) => void
  onDeleted: () => void
}

export function SkuDetailDrawer({
  skuId,
  isAdmin,
  onClose,
  onEditSku,
  onPrintSku,
  onQuickOrder,
  onCreateReplenishTask,
  onDeleted,
}: SkuDetailDrawerProps) {
  const { t } = useLocale()
  const open = skuId !== null
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [sku, setSku] = useState<Sku | null>(null)
  const [ledger, setLedger] = useState<Array<StockLedgerEntry>>([])
  const [qrUrl, setQrUrl] = useState('')
  const [loading, setLoading] = useState(false)

  // Snapshot ref freezes displayed content during exit animation so it never flickers
  const snapshotRef = useRef<{
    sku: Sku | null
    ledger: Array<StockLedgerEntry>
    qrUrl: string
  }>({ sku: null, ledger: [], qrUrl: '' })

  useEffect(() => {
    if (!skuId) return
    let cancelled = false
    setLoading(true)
    fetchSkuDetail(skuId)
      .then(async (res) => {
        if (cancelled) return
        setSku(res.item)
        setLedger(res.ledger ?? [])
        const qrPayload = JSON.stringify({
          sku: res.item.skuCode,
          barcode: res.item.barcode || res.item.skuCode,
          name: res.item.name,
        })
        const dataUrl = await generateQrDataUrl(qrPayload).catch(() => '')
        if (!cancelled) {
          setQrUrl(dataUrl)
          snapshotRef.current = {
            sku: res.item,
            ledger: res.ledger ?? [],
            qrUrl: dataUrl,
          }
        }
      })
      .catch((err: Error) => {
        if (!cancelled) void showToast('error', err.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [skuId])

  if (!rendered) return null

  const displaySku = open ? (sku ?? snapshotRef.current.sku) : snapshotRef.current.sku
  const displayLedger = open ? ledger : snapshotRef.current.ledger
  const displayQr = open ? qrUrl : snapshotRef.current.qrUrl
  const barcodeData = displaySku
    ? encodeCode128B(displaySku.barcode || displaySku.skuCode)
    : null

  async function handleDelete() {
    if (!displaySku) return
    const ok = await confirmAction({
      title: '删除商品 SKU',
      content: `确定要停用/删除「${displaySku.skuCode} · ${displaySku.name}」吗？仅允许删除总库存为 0 的商品。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteSkuApi(displaySku.id)
      await showToast('success', '商品已删除')
      onDeleted()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="inv-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="inv-drawer-panel relative z-10 flex h-full w-full max-w-xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="inv-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition inv-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-[var(--text)]">
                {displaySku?.name ?? '商品详情'}
              </span>
              {displaySku && (
                <StockStatusBadge
                  isLowStock={displaySku.isLowStock}
                  isOverStock={displaySku.isOverStock}
                />
              )}
            </div>
            {displaySku && (
              <div className="font-mono text-[11px] text-[var(--text-3)]">
                {displaySku.skuCode} · {displaySku.category}
              </div>
            )}
          </div>
        </div>

        <div className="inv-safe-bottom flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-5">
          {loading && !displaySku ? (
            <div className="rounded-2xl bg-[var(--block-2)] p-8 text-center text-xs text-[var(--text-3)]">
              加载中...
            </div>
          ) : displaySku ? (
            <>
              {/* Quick Actions Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onQuickOrder(displaySku, 'purchase_in')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white transition inv-hover-primary"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                  <span>{t('orderPurchaseIn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onQuickOrder(displaySku, 'sale_out')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)] transition hover:opacity-90"
                >
                  <ArrowUpFromLine className="h-3.5 w-3.5" />
                  <span>{t('orderSaleOut')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPrintSku(displaySku)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition inv-hover-fill"
                >
                  <Printer className="h-3.5 w-3.5 text-[var(--text-2)]" />
                  <span>{t('printBarcodes')}</span>
                </button>
                {displaySku.isLowStock && (
                  <button
                    type="button"
                    onClick={() => onCreateReplenishTask(displaySku)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition hover:opacity-90"
                  >
                    <ClipboardPlus className="h-3.5 w-3.5" />
                    <span>{t('createReplenishTask')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onEditSku(displaySku)}
                  className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition inv-hover-fill hover:text-[var(--text)]"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>{t('edit')}</span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition hover:opacity-90"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t('delete')}</span>
                  </button>
                )}
              </div>

              {/* Valuation & Moving Avg Cost Card */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('totalStock')}
                  </div>
                  <div
                    className={`mt-1 text-base font-bold tabular-nums ${
                      displaySku.isLowStock
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {formatQty(displaySku.totalStock)} {displaySku.unit}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('avgCost')}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--text)]">
                    {formatMoney(displaySku.avgCost)}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('stockValue')}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--primary-text)]">
                    {formatMoney(displaySku.stockValue)}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('refSalePrice')}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--info-text)]">
                    {formatMoney(displaySku.refSalePrice)}
                  </div>
                </div>
              </div>

              {/* Scannable QR Code + Code 128 Barcode */}
              <div className="rounded-2xl bg-[var(--block-2)] p-4">
                <div className="flex flex-col items-center gap-4 sm:flex-row">
                  {displayQr && (
                    <img
                      src={displayQr}
                      alt={displaySku.skuCode}
                      className="h-24 w-24 shrink-0 rounded-lg border border-[var(--separator)] bg-white p-1"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                    <div className="text-xs font-semibold text-[var(--text)]">
                      {displaySku.skuCode} · {displaySku.name}
                    </div>
                    {displaySku.spec && (
                      <div className="text-[11px] text-[var(--text-2)]">
                        {displaySku.spec}
                      </div>
                    )}
                    {barcodeData && (
                      <div className="inline-block rounded-lg border border-[var(--separator)] bg-white px-3 py-1.5">
                        <svg
                          viewBox={`0 0 ${barcodeData.viewBoxWidth} 36`}
                          className="h-8 w-44"
                          preserveAspectRatio="none"
                        >
                          {barcodeData.bars.map((b, i) => (
                            <rect
                              key={i}
                              x={b.x}
                              y={0}
                              width={b.w}
                              height={36}
                              fill="#111827"
                            />
                          ))}
                        </svg>
                        <div className="mt-0.5 text-center font-mono text-[10px] tracking-widest text-neutral-800">
                          {barcodeData.text}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Multi-warehouse Stock Breakdown */}
              <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <Building2 className="h-3.5 w-3.5 text-[var(--brand)]" />
                  <span>{t('warehouseBreakdown')}</span>
                </div>
                {displaySku.warehouseStocks.length === 0 ? (
                  <div className="text-xs text-[var(--text-3)]">
                    暂无分仓库存记录
                  </div>
                ) : (
                  <div className="space-y-2">
                    {displaySku.warehouseStocks.map((ws) => (
                      <div
                        key={ws.warehouseId}
                        className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-medium text-[var(--text)]">
                            {ws.warehouseName}
                          </span>
                          <span className="ml-1.5 font-mono text-[11px] text-[var(--text-3)]">
                            {ws.warehouseCode}
                          </span>
                        </div>
                        <div className="text-right tabular-nums">
                          <span className="font-semibold text-[var(--text)]">
                            {formatQty(ws.quantity)} {displaySku.unit}
                          </span>
                          <span className="ml-2 text-[11px] text-[var(--text-3)]">
                            {formatMoney(ws.stockValue)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Immutable Stock Movement Ledger */}
              <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <History className="h-3.5 w-3.5 text-[var(--info)]" />
                  <span>{t('recentLedger')}</span>
                </div>
                {displayLedger.length === 0 ? (
                  <div className="text-xs text-[var(--text-3)]">
                    {t('noData')}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {displayLedger.map((row) => (
                      <div
                        key={row.id}
                        className="rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <OrderTypeBadge type={row.orderType} />
                            <span className="font-mono text-[11px] text-[var(--text-2)]">
                              {row.orderNo}
                            </span>
                          </div>
                          <span
                            className={`font-bold tabular-nums ${
                              row.deltaQty > 0
                                ? 'text-[var(--primary-text)]'
                                : 'text-[var(--danger-text)]'
                            }`}
                          >
                            {row.deltaQty > 0 ? '+' : ''}
                            {formatQty(row.deltaQty)} {row.unit}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                          <span>
                            {row.warehouseName} · 变动前 {formatQty(row.beforeQty)}{' '}
                            → 变动后 {formatQty(row.afterQty)}
                          </span>
                          <div className="flex items-center gap-2">
                            <UserChip
                              userid={row.operatorId}
                              name={row.operatorName}
                              size="xs"
                            />
                            <span className="tabular-nums">{row.bizDate}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  )
}
