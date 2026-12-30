import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  History,
  Search,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { OrderTypeBadge, UserChip } from '@/components/InventoryBadges'
import { fetchLedger, fetchOrderDetail, fetchOrders } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { formatMoney, formatQty, formatTimestamp, useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { StockLedgerEntry, StockOrder, Warehouse } from '@/lib/types'

interface OrdersViewProps {
  warehouses: Array<Warehouse>
  refreshKey: number
  initialOrderId?: string | null
  onInitialOrderConsumed?: () => void
}

export function OrdersView({
  warehouses,
  refreshKey,
  initialOrderId,
  onInitialOrderConsumed,
}: OrdersViewProps) {
  const { t } = useLocale()
  const [subMode, setSubMode] = useState<'orders' | 'ledger'>('orders')
  const [orderTypeFilter, setOrderTypeFilter] = useState('all')
  const [warehouseFilter, setWarehouseFilter] = useState('all')
  const [keyword, setKeyword] = useState('')

  const [orders, setOrders] = useState<Array<StockOrder>>([])
  const [ledger, setLedger] = useState<Array<StockLedgerEntry>>([])
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null)
  const [detailOrder, setDetailOrder] = useState<StockOrder | null>(null)

  useEffect(() => {
    if (!initialOrderId) return
    setSubMode('orders')
    setSelectedOrderId(initialOrderId)
    onInitialOrderConsumed?.()
  }, [initialOrderId, onInitialOrderConsumed])

  const reqSeqRef = useRef(0)

  const loadData = useCallback(async () => {
    const seq = ++reqSeqRef.current
    try {
      if (subMode === 'orders') {
        const res = await fetchOrders({
          orderType: orderTypeFilter,
          warehouseId: warehouseFilter,
          keyword,
        })
        if (seq !== reqSeqRef.current) return
        setOrders(res.items ?? [])
      } else {
        const res = await fetchLedger({
          orderType: orderTypeFilter,
          warehouseId: warehouseFilter,
          keyword,
        })
        if (seq !== reqSeqRef.current) return
        setLedger(res.items ?? [])
      }
    } catch (err) {
      if (seq !== reqSeqRef.current) return
      await showToast('error', (err as Error).message)
    }
  }, [subMode, orderTypeFilter, warehouseFilter, keyword])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshKey])

  // Load Order Detail Drawer
  const drawerOpen = selectedOrderId !== null
  const { rendered: drawerRendered, state: drawerState } = useAnimatedPresence(
    drawerOpen,
    200,
  )
  const closeDrawer = useCallback(() => setSelectedOrderId(null), [])
  useBackLayer(drawerOpen, closeDrawer)

  useEffect(() => {
    if (!drawerOpen) return
    return holdDrawerCapsule()
  }, [drawerOpen])

  const detailSnapRef = useRef<StockOrder | null>(null)
  useEffect(() => {
    if (!selectedOrderId) return
    let cancelled = false
    fetchOrderDetail(selectedOrderId)
      .then((res) => {
        if (cancelled) return
        setDetailOrder(res.item)
        detailSnapRef.current = res.item
      })
      .catch((err: Error) => {
        if (!cancelled) void showToast('error', err.message)
      })
    return () => {
      cancelled = true
    }
  }, [selectedOrderId])

  const displayOrder = drawerOpen
    ? (detailOrder ?? detailSnapRef.current)
    : detailSnapRef.current

  const hasFilters =
    orderTypeFilter !== 'all' ||
    warehouseFilter !== 'all' ||
    keyword.trim() !== ''

  return (
    <div className="space-y-3">
      {/* Sub-mode Toggle + Filters */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex w-fit items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setSubMode('orders')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs transition ${
              subMode === 'orders'
                ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>{t('ordersListMode')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('ledger')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs transition ${
              subMode === 'ledger'
                ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>{t('ledgerListMode')}</span>
          </button>
        </div>

        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={
                subMode === 'orders'
                  ? t('orderSearchPlaceholder')
                  : t('ledgerSearchPlaceholder')
              }
              className="inv-input with-icon pr-8"
            />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <AppSelect
            variant="pill"
            value={orderTypeFilter}
            onValueChange={setOrderTypeFilter}
            options={[
              { value: 'all', label: t('allOrderTypes') },
              { value: 'purchase_in', label: t('orderPurchaseIn') },
              { value: 'sale_out', label: t('orderSaleOut') },
              { value: 'transfer', label: t('orderTransfer') },
              { value: 'stocktake', label: t('orderStocktake') },
            ]}
          />

          <AppSelect
            variant="pill"
            value={warehouseFilter}
            onValueChange={setWarehouseFilter}
            options={[
              { value: 'all', label: t('allWarehouses') },
              ...warehouses.map((w) => ({ value: w.id, label: w.name })),
            ]}
          />

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setOrderTypeFilter('all')
                setWarehouseFilter('all')
                setKeyword('')
              }}
              className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition inv-hover-fill"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t('resetFilters')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Mode 1: Stock Orders */}
      {subMode === 'orders' ? (
        orders.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center text-sm text-[var(--text-3)]">
            {t('noData')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {orders.map((ord) => (
              <div
                key={ord.id}
                onClick={() => setSelectedOrderId(ord.id)}
                className="cursor-pointer rounded-2xl bg-[var(--block)] p-3.5 inv-card-hover"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <OrderTypeBadge type={ord.orderType} />
                    <span className="font-mono text-xs font-semibold text-[var(--text)]">
                      {ord.orderNo}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--text-2)]">
                      <span>{ord.warehouseName}</span>
                      {ord.orderType === 'transfer' && ord.targetWarehouseName && (
                        <>
                          <ArrowRight className="h-3 w-3 text-[var(--text-3)]" />
                          <span>{ord.targetWarehouseName}</span>
                        </>
                      )}
                    </span>
                    {(ord.partnerName || ord.recipientName) && (
                      <span className="rounded-md bg-[var(--fill-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                        {ord.partnerName || ord.recipientName}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-left sm:text-right">
                    <div>
                      <div className="text-sm font-bold tabular-nums text-[var(--text)]">
                        {ord.orderType === 'stocktake'
                          ? `${ord.totalAmount >= 0 ? '+' : ''}${formatMoney(ord.totalAmount)}`
                          : formatMoney(ord.totalAmount)}
                      </div>
                      {ord.orderType === 'sale_out' ? (
                        <div className="text-[11px] font-medium tabular-nums text-[var(--primary-text)]">
                          毛利 {formatMoney(ord.totalProfit)} ({ord.profitMargin.toFixed(1)}%)
                        </div>
                      ) : (
                        <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                          {ord.itemCount} 项 ·{' '}
                          {ord.orderType === 'stocktake'
                            ? `净差 ${ord.totalQty >= 0 ? '+' : ''}${formatQty(ord.totalQty)}`
                            : `共 ${formatQty(ord.totalQty)}`}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-3)]">
                  <span className="truncate">{ord.remark || '无备注'}</span>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <UserChip
                      userid={ord.operatorId}
                      name={ord.operatorName}
                      size="xs"
                    />
                    <span className="tabular-nums">{ord.bizDate}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        /* Mode 2: Immutable Stock Movement Ledger */
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          {ledger.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-[var(--text-3)]">
              {t('noData')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] bg-[var(--fill-subtle)] text-[11px] text-[var(--text-3)]">
                    <th className="whitespace-nowrap px-3.5 py-2.5 font-medium">{t('bizDate')}</th>
                    <th className="whitespace-nowrap px-3.5 py-2.5 font-medium">{t('orderNo')}</th>
                    <th className="whitespace-nowrap px-3.5 py-2.5 font-medium">类型</th>
                    <th className="whitespace-nowrap px-3.5 py-2.5 font-medium">商品 SKU</th>
                    <th className="whitespace-nowrap px-3.5 py-2.5 font-medium">{t('warehouse')}</th>
                    <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">{t('beforeQty')}</th>
                    <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">{t('deltaQty')}</th>
                    <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">{t('afterQty')}</th>
                    <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">{t('lineAmount')}</th>
                    <th className="whitespace-nowrap px-3.5 py-2.5 font-medium">{t('operator')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {ledger.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => setSelectedOrderId(row.orderId)}
                      className="cursor-pointer transition inv-hover-block"
                    >
                      <td className="whitespace-nowrap px-3.5 py-2.5 tabular-nums text-[var(--text-2)]">
                        {row.bizDate}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-[var(--text)]">
                        {row.orderNo}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5">
                        <OrderTypeBadge type={row.orderType} />
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-medium text-[var(--text)]">
                          {row.skuName}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--text-3)]">
                          {row.skuCode}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-[var(--text-2)]">
                        {row.warehouseName}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right tabular-nums text-[var(--text-3)]">
                        {formatQty(row.beforeQty)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3.5 py-2.5 text-right font-bold tabular-nums ${
                          row.deltaQty > 0
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--danger-text)]'
                        }`}
                      >
                        {row.deltaQty > 0 ? '+' : ''}
                        {formatQty(row.deltaQty)} {row.unit}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold tabular-nums text-[var(--text)]">
                        {formatQty(row.afterQty)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right tabular-nums text-[var(--text)]">
                        {formatMoney(row.amount)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5">
                        <UserChip
                          userid={row.operatorId}
                          name={row.operatorName}
                          size="xs"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Order Detail Drawer (with exit content freeze) */}
      {drawerRendered && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            data-state={drawerState}
            onClick={closeDrawer}
            className="inv-backdrop fixed inset-0 bg-[var(--mask)]"
          />
          <aside
            role="dialog"
            aria-modal="true"
            data-state={drawerState}
            className="inv-drawer-panel relative z-10 flex h-full w-full max-w-xl flex-col bg-[var(--block)]"
            style={{ boxShadow: 'var(--drawer-shadow)' }}
          >
            <div className="inv-drawer-header border-b border-[var(--separator)]">
              <button
                type="button"
                onClick={closeDrawer}
                aria-label={t('close')}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition inv-hover-fill"
              >
                <ArrowLeft className="h-4 w-4 md:hidden" />
                <X className="hidden h-4 w-4 md:block" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-[var(--text)]">
                    {displayOrder?.orderNo ?? '单据详情'}
                  </span>
                  {displayOrder && <OrderTypeBadge type={displayOrder.orderType} />}
                </div>
                {displayOrder && (
                  <div className="text-[11px] text-[var(--text-3)]">
                    {displayOrder.bizDate} · 过账于{' '}
                    {formatTimestamp(displayOrder.createdAt)}
                  </div>
                )}
              </div>
            </div>

            {displayOrder && (
              <div className="inv-safe-bottom flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-5">
                <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[var(--block-2)] p-4 text-xs">
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {displayOrder.orderType === 'transfer'
                        ? t('sourceWarehouse')
                        : t('warehouse')}
                    </div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {displayOrder.warehouseName}
                    </div>
                  </div>
                  {displayOrder.orderType === 'transfer' ? (
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {t('targetWarehouse')}
                      </div>
                      <div className="mt-0.5 font-medium text-[var(--text)]">
                        {displayOrder.targetWarehouseName}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {t('partner')} / {t('recipient')}
                      </div>
                      <div className="mt-0.5 font-medium text-[var(--text)]">
                        {displayOrder.partnerName ||
                          displayOrder.recipientName ||
                          '-'}
                      </div>
                    </div>
                  )}
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('operator')}
                    </div>
                    <div className="mt-0.5">
                      <UserChip
                        userid={displayOrder.operatorId}
                        name={displayOrder.operatorName}
                        size="xs"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      单据总额 / 毛利
                    </div>
                    <div className="mt-0.5 font-bold tabular-nums text-[var(--text)]">
                      {formatMoney(displayOrder.totalAmount)}
                      {displayOrder.orderType === 'sale_out' && (
                        <span className="ml-1.5 text-[11px] font-semibold text-[var(--primary-text)]">
                          (+{formatMoney(displayOrder.totalProfit)} ·{' '}
                          {displayOrder.profitMargin.toFixed(1)}%)
                        </span>
                      )}
                    </div>
                  </div>
                  {displayOrder.remark && (
                    <div className="col-span-2 border-t border-[var(--separator)] pt-2">
                      <div className="text-[11px] text-[var(--text-3)]">
                        {t('remark')}
                      </div>
                      <div className="mt-0.5 text-[var(--text-2)]">
                        {displayOrder.remark}
                      </div>
                    </div>
                  )}
                </div>

                {/* Order Line Items */}
                <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <h4 className="text-xs font-semibold text-[var(--text)]">
                    商品明细（{displayOrder.items.length} 行）
                  </h4>
                  <div className="space-y-2">
                    {displayOrder.items.map((it) => (
                      <div
                        key={it.id}
                        className="rounded-xl bg-[var(--block-2)] p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono text-[11px] text-[var(--text-3)]">
                              {it.skuCode}
                            </span>
                            <div className="font-semibold text-[var(--text)]">
                              {it.skuName}
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            {displayOrder.orderType === 'stocktake' ? (
                              <>
                                <div
                                  className={`font-bold ${
                                    it.diffQty > 0
                                      ? 'text-[var(--primary-text)]'
                                      : it.diffQty < 0
                                        ? 'text-[var(--danger-text)]'
                                        : 'text-[var(--text-2)]'
                                  }`}
                                >
                                  {it.diffQty > 0 ? '+' : ''}
                                  {formatQty(it.diffQty)} {it.unit}
                                </div>
                                <div className="text-[11px] text-[var(--text-3)]">
                                  账面 {formatQty(it.systemQty)} → 实盘{' '}
                                  {formatQty(it.actualQty)}
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="font-bold text-[var(--text)]">
                                  {formatQty(it.quantity)} {it.unit}
                                </div>
                                <div className="text-[11px] text-[var(--text-3)]">
                                  {formatMoney(it.lineAmount)}
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                          <span>
                            {displayOrder.orderType === 'sale_out'
                              ? `售价 ${formatMoney(it.unitPrice)} · 均价成本 ${formatMoney(it.costPrice)}`
                              : displayOrder.orderType === 'purchase_in'
                                ? `进价 ${formatMoney(it.unitPrice)} · 入库后均价 ${formatMoney(it.costPrice)}`
                                : `移动均价 ${formatMoney(it.costPrice)}`}
                          </span>
                          {displayOrder.orderType === 'sale_out' && (
                            <span className="font-semibold tabular-nums text-[var(--primary-text)]">
                              毛利 {formatMoney(it.lineProfit)}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}
