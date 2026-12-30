import { useState } from 'react'
import {
  BarChart3,
  ChevronRight,
  PiggyBank,
  Receipt,
  RotateCcw,
} from 'lucide-react'
import { SupplierTierBadge } from '@/components/ProcurementBadges'
import { formatCompactMoney, formatMoney } from '@/lib/domain'
import { useLocale } from '@/lib/i18n'
import type { ProcurementAnalytics, SupplierTier } from '@/lib/types'

export function SpendSavingsPanel({
  analytics,
  defaultOpen = true,
}: {
  analytics: ProcurementAnalytics | null
  defaultOpen?: boolean
}) {
  const { locale } = useLocale()
  const [open, setOpen] = useState(defaultOpen)

  if (!analytics) return null

  return (
    <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
      {/* Borderless Disclosure Header per UI_GUIDELINES §6.4 */}
      <button
        type="button"
        aria-expanded={open}
        aria-controls="proc-savings-analytics-body"
        onClick={() => setOpen((v) => !v)}
        className={`flex h-11 w-full items-center justify-between gap-3 px-4 text-left transition-colors ${
          open
            ? 'bg-black/[0.025] dark:bg-white/[0.03] hover:bg-[var(--block-hover)]'
            : 'proc-hover-block'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <ChevronRight
            className={`h-4 w-4 shrink-0 text-[var(--text-3)] transition-transform duration-200 ${
              open ? 'rotate-90' : ''
            }`}
          />
          <BarChart3 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
          <span className="truncate text-xs font-semibold text-[var(--text)]">
            {locale === 'zh'
              ? '采购支出与降本分析洞察'
              : 'Spend & Cost-Savings Insights'}
          </span>
        </div>

        <div className="hidden items-center gap-4 text-[11px] sm:flex tabular-nums">
          <span className="text-[var(--primary-text)] font-semibold">
            {locale === 'zh' ? '比价降本 ' : 'Saved '}
            {formatMoney(analytics.totalSavingsAmount)} (
            {analytics.savingsRatePercent.toFixed(1)}%)
          </span>
          <span className="text-[var(--text-3)]">
            {locale === 'zh' ? '待收票 ' : 'Uninvoiced '}
            <strong className="text-[var(--text-2)]">
              {formatCompactMoney(analytics.totalPendingInvoiceAmount)}
            </strong>
          </span>
          <span className="text-[var(--text-3)]">
            {locale === 'zh' ? 'RMA冲减 ' : 'RMA Offset '}
            <strong className="text-[var(--danger-text)]">
              {formatMoney(analytics.totalRmaDeductionAmount)}
            </strong>
          </span>
        </div>
      </button>

      <div
        id="proc-savings-analytics-body"
        className="grid transition-[grid-template-rows] duration-200"
        style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="space-y-4 px-4 py-4">
            {/* Top 3 Financial Insight Strips */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="rounded-xl bg-[var(--primary-soft)] p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--primary-text)]">
                  <span>
                    {locale === 'zh'
                      ? '比价累计降本节约额'
                      : 'Cumulative Bid Savings'}
                  </span>
                  <PiggyBank className="h-4 w-4 shrink-0" />
                </div>
                <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                  <span className="text-lg font-bold text-[var(--primary-text)]">
                    {formatMoney(analytics.totalSavingsAmount)}
                  </span>
                  <span className="rounded-full bg-[var(--block)] px-2 py-0.5 text-[11px] font-semibold text-[var(--primary-text)]">
                    {locale === 'zh' ? '节约率 ' : ''}
                    {analytics.savingsRatePercent.toFixed(1)}%
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-2)] tabular-nums">
                  {locale === 'zh'
                    ? `覆盖 ${analytics.comparedPrCount} 笔比价/核价 · 基准 ${formatCompactMoney(analytics.totalBidBaseline)}`
                    : `${analytics.comparedPrCount} bids compared · Base ${formatCompactMoney(analytics.totalBidBaseline)}`}
                </div>
              </div>

              <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-3)]">
                  <span>
                    {locale === 'zh' ? '待收票总额' : 'Pending Invoice Total'}
                  </span>
                  <Receipt className="h-4 w-4 shrink-0 text-[var(--warning-text)]" />
                </div>
                <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                  <span className="text-lg font-bold text-[var(--text)]">
                    {formatMoney(analytics.totalPendingInvoiceAmount)}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {locale === 'zh' ? '已收票核销 ' : 'Invoiced '}
                  {formatMoney(analytics.totalInvoicedAmount)}
                </div>
              </div>

              <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-3)]">
                  <span>
                    {locale === 'zh'
                      ? 'RMA 累计冲减应付额'
                      : 'Cumulative RMA AP Offset'}
                  </span>
                  <RotateCcw className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                </div>
                <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                  <span className="text-lg font-bold text-[var(--danger-text)]">
                    -{formatMoney(analytics.totalRmaDeductionAmount)}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {locale === 'zh'
                    ? `共 ${analytics.totalRmaCount} 笔生效退换/质量扣款`
                    : `${analytics.totalRmaCount} confirmed RMA(s)`}
                </div>
              </div>
            </div>

            {/* Spend Distribution Bar Charts (Department vs Supplier) */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--text)]">
                  <span>
                    {locale === 'zh'
                      ? '按部门采购额分布'
                      : 'Spend by Department'}
                  </span>
                  <span className="text-[11px] font-normal text-[var(--text-3)] tabular-nums">
                    {formatMoney(analytics.totalPoAmount)}
                  </span>
                </div>
                {analytics.byDepartment.length === 0 ? (
                  <div className="py-4 text-center text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '暂无订单数据' : 'No spend data'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {analytics.byDepartment.slice(0, 5).map((b) => (
                      <div key={b.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium text-[var(--text)]">
                            {b.label}
                            <span className="ml-1.5 text-[11px] font-normal text-[var(--text-3)]">
                              ({b.orderCount}
                              {locale === 'zh' ? '单' : ' POs'})
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold text-[var(--text)] tabular-nums">
                            {formatMoney(b.totalAmount)}{' '}
                            <span className="text-[11px] font-normal text-[var(--text-3)]">
                              {b.sharePercent.toFixed(1)}%
                            </span>
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className="h-full rounded-full bg-[var(--brand)] transition-all"
                            style={{ width: `${Math.max(4, b.sharePercent)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--text)]">
                  <span>
                    {locale === 'zh'
                      ? '按供应商采购额分布'
                      : 'Spend by Supplier'}
                  </span>
                  <span className="text-[11px] font-normal text-[var(--text-3)] tabular-nums">
                    Top {Math.min(5, analytics.bySupplier.length)}
                  </span>
                </div>
                {analytics.bySupplier.length === 0 ? (
                  <div className="py-4 text-center text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '暂无订单数据' : 'No spend data'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {analytics.bySupplier.slice(0, 5).map((b) => (
                      <div key={b.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-medium text-[var(--text)]">
                              {b.label}
                            </span>
                            {b.extra && (
                              <SupplierTierBadge tier={b.extra as SupplierTier} />
                            )}
                          </div>
                          <span className="shrink-0 font-semibold text-[var(--text)] tabular-nums">
                            {formatMoney(b.totalAmount)}{' '}
                            <span className="text-[11px] font-normal text-[var(--text-3)]">
                              {b.sharePercent.toFixed(1)}%
                            </span>
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className="h-full rounded-full bg-[var(--info)] transition-all"
                            style={{ width: `${Math.max(4, b.sharePercent)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
