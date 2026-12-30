import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpFromLine,
  ClipboardCheck,
  Plus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserChip } from '@/components/InventoryBadges'
import { createOrderApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { pickDooTaskUsers, showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { formatMoney, formatQty, todayIsoDate, useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { OrderType, Partner, Sku, Warehouse } from '@/lib/types'

interface OrderLineDraft {
  key: string
  skuId: string
  quantity: string
  actualQty: string
  unitPrice: string
  remark: string
}

interface OrderFormModalProps {
  open: boolean
  initialOrderType?: OrderType
  initialSkuId?: string
  warehouses: Array<Warehouse>
  skus: Array<Sku>
  partners: Array<Partner>
  onClose: () => void
  onCreated: () => void
}

let lineCounter = 1
function makeLine(sku?: Sku, orderType: OrderType = 'purchase_in'): OrderLineDraft {
  lineCounter += 1
  const price =
    orderType === 'sale_out'
      ? sku?.refSalePrice ?? 0
      : sku?.refPurchasePrice ?? 0
  return {
    key: `ln_${lineCounter}`,
    skuId: sku?.id ?? '',
    quantity: '1',
    actualQty: '0',
    unitPrice: String(price),
    remark: '',
  }
}

export function OrderFormModal({
  open,
  initialOrderType = 'purchase_in',
  initialSkuId = '',
  warehouses,
  skus,
  partners,
  onClose,
  onCreated,
}: OrderFormModalProps) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [orderType, setOrderType] = useState<OrderType>('purchase_in')
  const [warehouseId, setWarehouseId] = useState('')
  const [targetWarehouseId, setTargetWarehouseId] = useState('')
  const [partnerId, setPartnerId] = useState('')
  const [recipientId, setRecipientId] = useState(0)
  const [recipientName, setRecipientName] = useState('')
  const [bizDate, setBizDate] = useState(todayIsoDate())
  const [remark, setRemark] = useState('')
  const [lines, setLines] = useState<Array<OrderLineDraft>>([])
  const [submitting, setSubmitting] = useState(false)
  const [stockError, setStockError] = useState('')

  const skuMap = useMemo(() => new Map(skus.map((s) => [s.id, s])), [skus])

  const getWhStock = (sid: string, whId: string): number => {
    const s = skuMap.get(sid)
    if (!s || !whId) return 0
    return (
      s.warehouseStocks.find((ws) => ws.warehouseId === whId)?.quantity ?? 0
    )
  }

  useEffect(() => {
    if (!open) return
    setStockError('')
    setOrderType(initialOrderType)
    const defaultWh = warehouses[0]?.id ?? ''
    const secondWh = warehouses[1]?.id ?? ''
    setWarehouseId(defaultWh)
    setTargetWarehouseId(secondWh)
    setPartnerId('')
    setRecipientId(0)
    setRecipientName('')
    setBizDate(todayIsoDate())
    setRemark('')
    const firstSku =
      (initialSkuId ? skus.find((s) => s.id === initialSkuId) : skus[0]) ??
      skus[0]
    const initLine = makeLine(firstSku, initialOrderType)
    if (firstSku && defaultWh) {
      initLine.actualQty = String(getWhStock(firstSku.id, defaultWh))
    }
    setLines([initLine])
  }, [open, initialOrderType, initialSkuId, warehouses, skus])

  const filteredPartners = useMemo(() => {
    if (orderType === 'purchase_in') {
      return partners.filter(
        (p) => p.partnerType === 'supplier' || p.partnerType === 'both',
      )
    }
    if (orderType === 'sale_out') {
      return partners.filter(
        (p) => p.partnerType === 'customer' || p.partnerType === 'both',
      )
    }
    return []
  }, [partners, orderType])

  if (!rendered) return null

  function handleChangeOrderType(next: OrderType) {
    setOrderType(next)
    setPartnerId('')
    setStockError('')
    setLines((prev) =>
      prev.map((ln) => {
        const s = skuMap.get(ln.skuId)
        if (!s) return ln
        return {
          ...ln,
          unitPrice: String(
            next === 'sale_out' ? s.refSalePrice : s.refPurchasePrice,
          ),
          actualQty: String(getWhStock(s.id, warehouseId)),
        }
      }),
    )
  }

  function handleSelectLineSku(key: string, nextSkuId: string) {
    const s = skuMap.get(nextSkuId)
    setLines((prev) =>
      prev.map((ln) => {
        if (ln.key !== key) return ln
        return {
          ...ln,
          skuId: nextSkuId,
          unitPrice: s
            ? String(
                orderType === 'sale_out' ? s.refSalePrice : s.refPurchasePrice,
              )
            : ln.unitPrice,
          actualQty: s ? String(getWhStock(s.id, warehouseId)) : '0',
        }
      }),
    )
  }

  function updateLine(key: string, patch: Partial<OrderLineDraft>) {
    setStockError('')
    setLines((prev) =>
      prev.map((ln) => (ln.key === key ? { ...ln, ...patch } : ln)),
    )
  }

  async function handlePickRecipient() {
    const picked = await pickDooTaskUsers({
      selected: recipientId > 0 ? [recipientId] : undefined,
      max: 1,
    })
    if (picked === null) {
      await showToast('info', '独立模式可直接输入领用人姓名')
      return
    }
    const first = picked[0]
    if (first) {
      setRecipientId(first.userid)
      setRecipientName(first.nickname)
    } else {
      setRecipientId(0)
      setRecipientName('')
    }
  }

  // Live totals preview
  let previewAmount = 0
  let previewProfit = 0
  for (const ln of lines) {
    const s = skuMap.get(ln.skuId)
    if (!s) continue
    const qty = Math.max(0, Number(ln.quantity) || 0)
    const price = Math.max(0, Number(ln.unitPrice) || 0)
    if (orderType === 'purchase_in') {
      previewAmount += qty * price
    } else if (orderType === 'sale_out') {
      const cost = s.avgCost > 0 ? s.avgCost : s.refPurchasePrice
      previewAmount += qty * price
      previewProfit += qty * (price - cost)
    } else if (orderType === 'stocktake') {
      const sysQty = getWhStock(s.id, warehouseId)
      const actQty = Math.max(0, Number(ln.actualQty) || 0)
      const cost = s.avgCost > 0 ? s.avgCost : s.refPurchasePrice
      previewAmount += (actQty - sysQty) * cost
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setStockError('')
    if (!warehouseId) {
      await showToast('warning', '请选择仓库')
      return
    }
    if (orderType === 'transfer') {
      if (!targetWarehouseId || targetWarehouseId === warehouseId) {
        await showToast('warning', '请选择不同的调入目标仓库')
        return
      }
    }
    const validLines = lines.filter((l) => l.skuId)
    if (validLines.length === 0) {
      await showToast('warning', '请至少选择一行商品 SKU')
      return
    }

    setSubmitting(true)
    try {
      const res = await createOrderApi({
        orderType,
        warehouseId,
        targetWarehouseId: orderType === 'transfer' ? targetWarehouseId : '',
        partnerId,
        recipientId,
        recipientName: recipientName.trim(),
        bizDate,
        remark: remark.trim(),
        items: validLines.map((ln) => ({
          skuId: ln.skuId,
          quantity: Math.max(0, Number(ln.quantity) || 0),
          actualQty: Math.max(0, Number(ln.actualQty) || 0),
          unitPrice: Math.max(0, Number(ln.unitPrice) || 0),
          remark: ln.remark.trim(),
        })),
      })
      await showToast('success', `单据 ${res.item.orderNo} 过账成功`)
      onCreated()
      onClose()
    } catch (err) {
      const msg = (err as Error).message
      if (msg.includes('库存不足')) {
        setStockError(msg)
      }
      await showToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  const typeOptions: Array<{
    id: OrderType
    label: string
    icon: typeof ArrowDownToLine
  }> = [
    { id: 'purchase_in', label: t('orderPurchaseIn'), icon: ArrowDownToLine },
    { id: 'sale_out', label: t('orderSaleOut'), icon: ArrowUpFromLine },
    { id: 'transfer', label: t('orderTransfer'), icon: ArrowLeftRight },
    { id: 'stocktake', label: t('orderStocktake'), icon: ClipboardCheck },
  ]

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
        className="inv-drawer-panel relative z-10 flex h-full w-full max-w-2xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="inv-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] inv-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {t('newOrder')}
          </h3>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-5">
            {/* 4 Order Type Selector Pills */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {typeOptions.map((opt) => {
                const Icon = opt.icon
                const active = orderType === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleChangeOrderType(opt.id)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-2 ring-inset ring-[var(--brand)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>

            {stockError && (
              <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{stockError}</span>
              </div>
            )}

            {/* Header Metadata Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {orderType === 'transfer'
                    ? t('sourceWarehouse')
                    : t('warehouse')}{' '}
                  *
                </label>
                <AppSelect
                  value={warehouseId}
                  onValueChange={(nextWh) => {
                    setWarehouseId(nextWh)
                    setStockError('')
                    if (orderType === 'stocktake') {
                      setLines((prev) =>
                        prev.map((ln) => ({
                          ...ln,
                          actualQty: String(getWhStock(ln.skuId, nextWh)),
                        })),
                      )
                    }
                  }}
                  options={warehouses.map((w) => ({
                    value: w.id,
                    label: `${w.name} (${w.code})`,
                  }))}
                  placeholder="选择仓库"
                />
              </div>

              {orderType === 'transfer' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('targetWarehouse')} *
                  </label>
                  <AppSelect
                    value={targetWarehouseId}
                    onValueChange={setTargetWarehouseId}
                    options={warehouses
                      .filter((w) => w.id !== warehouseId)
                      .map((w) => ({
                        value: w.id,
                        label: `${w.name} (${w.code})`,
                      }))}
                    placeholder="选择目标仓库"
                  />
                </div>
              )}

              {(orderType === 'purchase_in' || orderType === 'sale_out') && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {orderType === 'purchase_in' ? t('supplier') : t('customer')}
                  </label>
                  <AppSelect
                    value={partnerId}
                    onValueChange={setPartnerId}
                    options={[
                      { value: '', label: '不关联往来单位' },
                      ...filteredPartners.map((p) => ({
                        value: p.id,
                        label: p.name,
                      })),
                    ]}
                  />
                </div>
              )}

              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('bizDate')}
                </label>
                <input
                  type="date"
                  value={bizDate}
                  onChange={(e) => setBizDate(e.target.value)}
                  className="inv-input"
                />
              </div>
            </div>

            {orderType === 'sale_out' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('recipient')}（内部领用可选工作区成员）
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={recipientName}
                      onChange={(e) => {
                        setRecipientName(e.target.value)
                        setRecipientId(0)
                      }}
                      placeholder="收货人 / 领用成员姓名"
                      className="inv-input flex-1"
                    />
                    <button
                      type="button"
                      onClick={handlePickRecipient}
                      className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] transition inv-hover-fill"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>选人</span>
                    </button>
                  </div>
                  {recipientId > 0 && (
                    <div className="mt-1">
                      <UserChip
                        userid={recipientId}
                        name={recipientName}
                        size="xs"
                      />
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('remark')}
                  </label>
                  <input
                    type="text"
                    value={remark}
                    onChange={(e) => setRemark(e.target.value)}
                    placeholder="订单号、发货备注或领用用途"
                    className="inv-input"
                  />
                </div>
              </div>
            )}

            {orderType !== 'sale_out' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('remark')}
                </label>
                <input
                  type="text"
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder="单据说明、合同号或盘点备注..."
                  className="inv-input"
                />
              </div>
            )}

            {/* Order Line Items */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text)]">
                  商品明细（{lines.length} 行）
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) => [...prev, makeLine(skus[0], orderType)])
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('addLine')}</span>
                </button>
              </div>

              <div className="space-y-2">
                {lines.map((ln) => {
                  const s = skuMap.get(ln.skuId)
                  const avail = s ? getWhStock(s.id, warehouseId) : 0
                  const qty = Math.max(0, Number(ln.quantity) || 0)
                  const actQty = Math.max(0, Number(ln.actualQty) || 0)
                  const diffQty = actQty - avail
                  const price = Math.max(0, Number(ln.unitPrice) || 0)
                  const isShort =
                    (orderType === 'sale_out' || orderType === 'transfer') &&
                    qty > avail

                  return (
                    <div
                      key={ln.key}
                      className={`rounded-xl bg-[var(--fill-subtle)] p-3 ${
                        isShort ? 'ring-1 ring-[var(--danger)]' : ''
                      }`}
                    >
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">
                        <div className="sm:col-span-5">
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            商品 SKU
                            {s && (
                              <span className="ml-1.5 tabular-nums text-[var(--text-2)]">
                                (当前仓可用 {formatQty(avail)} {s.unit})
                              </span>
                            )}
                          </label>
                          <AppSelect
                            value={ln.skuId}
                            onValueChange={(val) =>
                              handleSelectLineSku(ln.key, val)
                            }
                            options={skus.map((item) => ({
                              value: item.id,
                              label: `${item.skuCode} · ${item.name}`,
                            }))}
                            placeholder="选择商品 SKU"
                          />
                        </div>

                        {orderType === 'stocktake' ? (
                          <>
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                                {t('systemQty')}
                              </label>
                              <div className="flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill)] px-3 text-xs font-semibold tabular-nums text-[var(--text-2)]">
                                {formatQty(avail)}
                              </div>
                            </div>
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                                {t('actualQty')} *
                              </label>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={ln.actualQty}
                                onChange={(e) =>
                                  updateLine(ln.key, {
                                    actualQty: e.target.value,
                                  })
                                }
                                className="inv-input tabular-nums"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                                {t('diffQty')}
                              </label>
                              <div
                                className={`flex h-10 md:h-8 items-center rounded-lg px-2 text-xs font-bold tabular-nums ${
                                  diffQty > 0
                                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                    : diffQty < 0
                                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                      : 'bg-[var(--fill)] text-[var(--text-3)]'
                                }`}
                              >
                                {diffQty > 0 ? `+${formatQty(diffQty)} 盘盈` : diffQty < 0 ? `${formatQty(diffQty)} 盘亏` : '无差异'}
                              </div>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="sm:col-span-3">
                              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                                {t('quantity')} *
                              </label>
                              <input
                                type="number"
                                step="any"
                                min="0.01"
                                value={ln.quantity}
                                onChange={(e) =>
                                  updateLine(ln.key, {
                                    quantity: e.target.value,
                                  })
                                }
                                className="inv-input tabular-nums"
                              />
                            </div>
                            {orderType !== 'transfer' ? (
                              <div className="sm:col-span-3">
                                <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                                  {orderType === 'purchase_in'
                                    ? '采购单价 (元)'
                                    : '销售单价 (元)'}
                                </label>
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={ln.unitPrice}
                                  onChange={(e) =>
                                    updateLine(ln.key, {
                                      unitPrice: e.target.value,
                                    })
                                  }
                                  className="inv-input tabular-nums"
                                />
                              </div>
                            ) : (
                              <div className="sm:col-span-3">
                                <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                                  移动均价
                                </label>
                                <div className="flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill)] px-3 text-xs tabular-nums text-[var(--text-2)]">
                                  {formatMoney(s?.avgCost ?? 0)}
                                </div>
                              </div>
                            )}
                          </>
                        )}

                        <div className="flex justify-end sm:col-span-1">
                          <button
                            type="button"
                            disabled={lines.length <= 1}
                            onClick={() =>
                              setLines((prev) =>
                                prev.filter((x) => x.key !== ln.key),
                              )
                            }
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] transition inv-hover-fill hover:text-[var(--danger-text)] disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {isShort && (
                        <div className="mt-1.5 text-[11px] font-medium text-[var(--danger-text)]">
                          当前所选仓库可用仅 {formatQty(avail)}，超出库存将触发事务锁拦截 (HTTP 409)
                        </div>
                      )}
                      {orderType === 'sale_out' && s && qty > 0 && (
                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-3)]">
                          <span>
                            当前移动均价 {formatMoney(s.avgCost || s.refPurchasePrice)}
                          </span>
                          <span className="font-medium tabular-nums text-[var(--primary-text)]">
                            行毛利{' '}
                            {formatMoney(
                              qty * (price - (s.avgCost || s.refPurchasePrice)),
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Footer Summary & Submit */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--separator)] bg-[var(--block)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            <div className="text-xs text-[var(--text-2)]">
              {orderType === 'purchase_in' && (
                <span>
                  本次采购总额：
                  <strong className="ml-1 text-sm tabular-nums text-[var(--text)]">
                    {formatMoney(previewAmount)}
                  </strong>
                </span>
              )}
              {orderType === 'sale_out' && (
                <span>
                  出库金额{' '}
                  <strong className="tabular-nums text-[var(--text)]">
                    {formatMoney(previewAmount)}
                  </strong>{' '}
                  · 预估毛利{' '}
                  <strong className="tabular-nums text-[var(--primary-text)]">
                    {formatMoney(previewProfit)}
                  </strong>
                </span>
              )}
              {orderType === 'stocktake' && (
                <span>
                  盘点盈亏货值：
                  <strong
                    className={`ml-1 tabular-nums ${
                      previewAmount >= 0
                        ? 'text-[var(--primary-text)]'
                        : 'text-[var(--danger-text)]'
                    }`}
                  >
                    {previewAmount >= 0 ? '+' : ''}
                    {formatMoney(previewAmount)}
                  </strong>
                </span>
              )}
              {orderType === 'transfer' && (
                <span>跨仓调拨原子过账，源仓扣减与目标仓入账同步生效</span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-10 md:h-8 shrink-0 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition inv-hover-fill"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-10 md:h-8 shrink-0 whitespace-nowrap rounded-full bg-[var(--brand)] px-5 text-xs font-medium text-white transition inv-hover-primary disabled:opacity-50"
              >
                {submitting ? t('submitting') : t('submitOrder')}
              </button>
            </div>
          </div>
        </form>
      </aside>
    </div>
  )
}
