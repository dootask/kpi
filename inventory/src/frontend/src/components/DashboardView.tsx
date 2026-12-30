import {
  AlertTriangle,
  ArrowDownToLine,
  BellRing,
  Building2,
  ClipboardPlus,
  Package,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { formatMoney, formatQty, useLocale } from '@/lib/i18n'
import type { DashboardData, Sku } from '@/lib/types'

interface DashboardViewProps {
  dashboard: DashboardData | null
  days: number
  onChangeDays: (days: number) => void
  onOpenLowStockTab: () => void
  onOpenSkuDetail: (skuId: string) => void
  onQuickPurchaseSku: (sku: Sku) => void
  onCreateReplenishTask: (sku: Sku) => void
  onTriggerGroupAlert: () => void
  alertSending: boolean
  alertDialogId: number
}

export function DashboardView({
  dashboard,
  days,
  onChangeDays,
  onOpenLowStockTab,
  onOpenSkuDetail,
  onQuickPurchaseSku,
  onCreateReplenishTask,
  onTriggerGroupAlert,
  alertSending,
  alertDialogId,
}: DashboardViewProps) {
  const { t } = useLocale()

  const totalStockValue = dashboard?.totalStockValue ?? 0
  const totalSkuCount = dashboard?.totalSkuCount ?? 0
  const totalStockQty = dashboard?.totalStockQty ?? 0
  const lowStockCount = dashboard?.lowStockCount ?? 0
  const periodInboundAmount = dashboard?.periodInboundAmount ?? 0
  const periodOutboundAmount = dashboard?.periodOutboundAmount ?? 0
  const periodGrossProfit = dashboard?.periodGrossProfit ?? 0
  const periodProfitMargin = dashboard?.periodProfitMargin ?? 0

  const trend = dashboard?.trend ?? []
  const maxTrendVal = Math.max(
    1,
    ...trend.map((pt) => Math.max(pt.inboundAmount, pt.outboundAmount)),
  )
  const lowStockSkus = dashboard?.lowStockSkus ?? []
  const slowMovingSkus = dashboard?.slowMovingSkus ?? []
  const skuProfits = dashboard?.skuProfits ?? []
  const warehouses = dashboard?.warehouseSummary ?? []
  const maxWhVal = Math.max(1, ...warehouses.map((w) => w.totalValue))

  return (
    <div className="space-y-4">
      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
        <div className="rounded-2xl bg-[var(--block)] p-3.5 inv-card-hover">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span className="truncate">{t('kpiStockValue')}</span>
            <Wallet className="h-3.5 w-3.5 shrink-0 text-[var(--brand)]" />
          </div>
          <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--text)] sm:text-xl">
            {formatMoney(totalStockValue, true)}
          </div>
          <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
            {t('kpiStockValueSub', {
              sku: totalSkuCount,
              qty: formatQty(totalStockQty),
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenLowStockTab}
          className={`rounded-2xl bg-[var(--block)] p-3.5 text-left inv-card-hover ${
            lowStockCount > 0
              ? 'ring-1 ring-inset ring-[var(--danger)]/40'
              : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span className="truncate">{t('kpiLowStock')}</span>
            <AlertTriangle
              className={`h-3.5 w-3.5 shrink-0 ${
                lowStockCount > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-3)]'
              }`}
            />
          </div>
          <div
            className={`mt-1.5 truncate text-lg font-bold tabular-nums sm:text-xl ${
              lowStockCount > 0 ? 'text-[var(--danger-text)]' : 'text-[var(--text)]'
            }`}
          >
            {lowStockCount} SKU
          </div>
          <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
            {t('kpiLowStockSub')}
          </div>
        </button>

        <div className="rounded-2xl bg-[var(--block)] p-3.5 inv-card-hover">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span className="truncate">{t('kpiPeriodSales', { d: days })}</span>
            <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[var(--info)]" />
          </div>
          <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--info-text)] sm:text-xl">
            {formatMoney(periodOutboundAmount, true)}
          </div>
          <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
            {t('kpiPeriodInSub', { amt: formatMoney(periodInboundAmount, true) })}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-3.5 inv-card-hover">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span className="truncate">{t('kpiGrossProfit', { d: days })}</span>
            <Package className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
          </div>
          <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--primary-text)] sm:text-xl">
            {formatMoney(periodGrossProfit, true)}
          </div>
          <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
            {t('kpiMarginSub', { pct: periodProfitMargin.toFixed(1) })}
          </div>
        </div>
      </div>

      {/* Low Stock Alert Banner + Trend Chart Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Low Stock Alert Panel */}
        <section className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)]">
                <AlertTriangle className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {t('lowStockPanelTitle')}
              </h2>
              {lowStockCount > 0 && (
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                  <span>{lowStockCount}</span>
                </span>
              )}
            </div>
            {lowStockCount > 0 && (
              <button
                type="button"
                disabled={alertSending}
                onClick={onTriggerGroupAlert}
                title={
                  alertDialogId > 0
                    ? `Dialog #${alertDialogId}`
                    : '发送到当前管理员私聊或配置群聊'
                }
                className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)] transition hover:opacity-90 disabled:opacity-50"
              >
                <BellRing className="h-3.5 w-3.5" />
                <span>{alertSending ? t('pushingAlert') : t('pushGroupAlert')}</span>
              </button>
            )}
          </div>

          {lowStockSkus.length === 0 ? (
            <div className="mt-4 rounded-xl bg-[var(--fill-subtle)] px-4 py-8 text-center text-xs text-[var(--text-3)]">
              {t('lowStockEmpty')}
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {lowStockSkus.map((sku) => {
                const gap = Math.max(0, sku.minStock - sku.totalStock)
                const pct =
                  sku.minStock > 0
                    ? Math.min(100, Math.round((sku.totalStock / sku.minStock) * 100))
                    : 0
                return (
                  <div
                    key={sku.id}
                    onClick={() => onOpenSkuDetail(sku.id)}
                    className="cursor-pointer rounded-xl bg-[var(--danger-soft)]/60 p-3 transition hover:bg-[var(--danger-soft)]"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="shrink-0 whitespace-nowrap font-mono text-[11px] font-semibold text-[var(--danger-text)]">
                            {sku.skuCode}
                          </span>
                          <span className="truncate text-xs font-semibold text-[var(--text)]">
                            {sku.name}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-[var(--text-2)]">
                          当前{' '}
                          <strong className="tabular-nums text-[var(--danger-text)]">
                            {formatQty(sku.totalStock)}
                          </strong>{' '}
                          / 下限 {formatQty(sku.minStock)} {sku.unit} · 缺口{' '}
                          <strong className="tabular-nums text-[var(--danger-text)]">
                            {formatQty(gap)}
                          </strong>{' '}
                          {sku.unit}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onCreateReplenishTask(sku)
                          }}
                          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--block)] px-2 text-[11px] font-medium text-[var(--text)] transition inv-hover-fill"
                        >
                          <ClipboardPlus className="h-3 w-3 text-[var(--info)]" />
                          <span>{t('createReplenishTask')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onQuickPurchaseSku(sku)
                          }}
                          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--brand)] px-2 text-[11px] font-medium text-white transition inv-hover-primary"
                        >
                          <ArrowDownToLine className="h-3 w-3" />
                          <span>{t('replenishNow')}</span>
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--block)]/80">
                      <div
                        className="h-full rounded-full bg-[var(--danger)] transition-all"
                        style={{ width: `${Math.max(6, pct)}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Inbound / Outbound Trend Bar Chart */}
        <section className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {t('trendTitle')}
              </h2>
              <div className="mt-1 flex items-center gap-3 text-[11px] text-[var(--text-3)]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[var(--brand)]" />
                  {t('inboundLabel')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[var(--info)]" />
                  {t('outboundLabel')}
                </span>
              </div>
            </div>

            <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
              {[7, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onChangeDays(d)}
                  className={`h-7 whitespace-nowrap rounded-[10px] px-2.5 text-xs transition ${
                    days === d
                      ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {d === 7 ? t('days7') : t('days30')}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 h-44 w-full">
            {trend.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-[var(--text-3)]">
                {t('noData')}
              </div>
            ) : (
              <div className="flex h-full items-end gap-1.5 overflow-x-auto pb-5 pt-2 inv-no-scrollbar">
                {trend.map((pt, idx) => {
                  const inPct = Math.round((pt.inboundAmount / maxTrendVal) * 100)
                  const outPct = Math.round((pt.outboundAmount / maxTrendVal) * 100)
                  const showLabel =
                    days <= 7 || idx % 5 === 0 || idx === trend.length - 1
                  const shortDate = pt.date.slice(5)
                  return (
                    <div
                      key={pt.date}
                      title={`${pt.date} | 入库 ${formatMoney(pt.inboundAmount)} | 出库 ${formatMoney(pt.outboundAmount)} | 毛利 ${formatMoney(pt.grossProfit)}`}
                      className="group relative flex h-full min-w-[14px] flex-1 flex-col items-center justify-end"
                    >
                      <div className="flex h-full w-full items-end justify-center gap-0.5 px-0.5">
                        <div
                          className="w-2.5 max-w-[14px] rounded-t-sm bg-[var(--brand)]/85 transition-all group-hover:bg-[var(--brand)]"
                          style={{
                            height: `${pt.inboundAmount > 0 ? Math.max(4, inPct) : 2}%`,
                            opacity: pt.inboundAmount > 0 ? 1 : 0.2,
                          }}
                        />
                        <div
                          className="w-2.5 max-w-[14px] rounded-t-sm bg-[var(--info)]/85 transition-all group-hover:bg-[var(--info)]"
                          style={{
                            height: `${pt.outboundAmount > 0 ? Math.max(4, outPct) : 2}%`,
                            opacity: pt.outboundAmount > 0 ? 1 : 0.2,
                          }}
                        />
                      </div>
                      {showLabel && (
                        <span className="absolute -bottom-5 whitespace-nowrap text-[10px] tabular-nums text-[var(--text-3)]">
                          {shortDate}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Bottom 3-column Analytics: Warehouse Valuation + Gross Profit Rank + Slow-Moving Rank */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Warehouse Distribution */}
        <section className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-[var(--brand)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('warehouseDistTitle')}
            </h3>
          </div>
          <div className="mt-3 space-y-3">
            {warehouses.length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--text-3)]">
                {t('noData')}
              </div>
            ) : (
              warehouses.map((w) => {
                const pct = Math.round((w.totalValue / maxWhVal) * 100)
                return (
                  <div key={w.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-[var(--text)]">
                        {w.name}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-[var(--text)]">
                        {formatMoney(w.totalValue, true)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className="h-full rounded-full bg-[var(--brand)]"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-3)]">
                      <span>{w.code}</span>
                      <span className="tabular-nums">
                        {w.skuCount} SKU · {formatQty(w.totalQty)} 件
                      </span>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </section>

        {/* Top Gross Profit SKUs */}
        <section className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[var(--primary-text)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('profitRankTitle')}
            </h3>
          </div>
          <div className="mt-3 space-y-2">
            {skuProfits.length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--text-3)]">
                {t('noData')}
              </div>
            ) : (
              skuProfits.slice(0, 5).map((p, idx) => (
                <button
                  key={p.skuId}
                  type="button"
                  onClick={() => onOpenSkuDetail(p.skuId)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-left transition inv-hover-fill"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--primary-soft)] text-[11px] font-bold tabular-nums text-[var(--primary-text)]">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-[var(--text)]">
                        {p.skuName}
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        售出 {formatQty(p.soldQty)} {p.unit} · 营收{' '}
                        {formatMoney(p.salesRevenue, true)}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-xs font-semibold tabular-nums text-[var(--primary-text)]">
                      +{formatMoney(p.grossProfit, true)}
                    </div>
                    <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                      {p.profitMargin.toFixed(1)}%
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>

        {/* Slow Moving Stock Ranking */}
        <section className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center gap-2">
            <TrendingDown className="h-4 w-4 text-[var(--warning)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('slowMovingTitle')}
            </h3>
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
            {t('slowMovingSub')}
          </p>
          <div className="mt-2.5 space-y-2">
            {slowMovingSkus.length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--text-3)]">
                {t('noData')}
              </div>
            ) : (
              slowMovingSkus.slice(0, 5).map((item) => (
                <button
                  key={item.skuId}
                  type="button"
                  onClick={() => onOpenSkuDetail(item.skuId)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-left transition inv-hover-fill"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[var(--text)]">
                      {item.skuName}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {item.skuCode} · 在库 {formatQty(item.totalStock)} {item.unit}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-xs font-semibold tabular-nums text-[var(--text)]">
                      {formatMoney(item.stockValue, true)}
                    </div>
                    <div className="text-[11px] tabular-nums text-[var(--warning-text)]">
                      {t('outbound30d')} {formatQty(item.outbound30d)}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
