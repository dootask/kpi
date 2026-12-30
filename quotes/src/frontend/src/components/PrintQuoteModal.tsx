import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { Printer, ShieldCheck, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { formatDateTime, formatMoney, toRmbUppercase } from '@/lib/domain'
import { useLocale } from '@/lib/i18n'
import type { PublicQuote, Quote } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface PrintQuoteModalProps {
  quote: Quote | PublicQuote | null
  onClose: () => void
}

export function PrintQuoteModal({ quote, onClose }: PrintQuoteModalProps) {
  const { t } = useLocale()
  const open = Boolean(quote)
  const { rendered, state } = useAnimatedPresence(open, 180)
  const frozenRef = useRef<Quote | PublicQuote | null>(quote)
  if (open && quote) frozenRef.current = quote
  const q = open ? quote : frozenRef.current

  useBackLayer(open, onClose)

  if (!rendered || !q) return null

  const isStatement = q.docType === 'statement'
  const docHeadingZh = isStatement
    ? '周期对账单 / COMMERCIAL INVOICE'
    : '商务报价单 / COMMERCIAL QUOTATION'

  return createPortal(
    <div
      data-state={state}
      className="qt-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-mask px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="qt-modal-panel flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-block shadow-[var(--overlay-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="qt-no-print flex shrink-0 items-center justify-between gap-2 border-b border-separator px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fill text-text-2 qt-hover-fill"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="truncate text-sm font-semibold">
              {t('printModalTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-3.5 text-xs font-semibold text-white qt-hover-primary"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{t('printNow')}</span>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[var(--canvas)] p-3 md:p-6">
          {/* A4 纸张级打印画布（严格纯白黑字，不含任何内部成本/毛利字段） */}
          <div className="qt-print-sheet mx-auto max-w-[794px] rounded-xl bg-white p-6 text-[#1f2329] shadow-sm md:p-10">
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#1f2329] pb-4">
              <div>
                <div className="text-lg font-bold tracking-tight text-[#1f2329]">
                  {q.companyName || '商务报价主体'}
                </div>
                <div className="mt-1 text-xs font-semibold tracking-wider text-[#347d1a]">
                  {docHeadingZh}
                </div>
                <div className="mt-2 text-sm font-semibold text-[#1f2329]">
                  {q.title}
                </div>
              </div>
              <div className="space-y-1 text-right text-xs text-[#4b5563]">
                <div>
                  单据编号：
                  <span className="font-mono font-semibold text-[#1f2329]">
                    {q.quoteNo} (v{q.version})
                  </span>
                </div>
                <div>签发日期：{q.issueDate}</div>
                {q.validUntil && <div>有效期至：{q.validUntil}</div>}
                {q.billingPeriod && <div>对账周期：{q.billingPeriod}</div>}
                <div>结算币种：{q.currency}</div>
              </div>
            </div>

            {/* Customer & Seller Info */}
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-neutral-200 p-3 text-xs leading-relaxed">
                <div className="mb-1.5 font-semibold text-neutral-500">
                  买方 / 客户信息 (Bill To)
                </div>
                <div className="text-sm font-semibold text-[#1f2329]">
                  {q.customerName}
                </div>
                {q.customerContact && <div>联系人：{q.customerContact}</div>}
                {q.customerPhone && <div>电话：{q.customerPhone}</div>}
                {q.customerEmail && <div>邮箱：{q.customerEmail}</div>}
                {q.customerAddress && <div>地址：{q.customerAddress}</div>}
              </div>
              <div className="rounded-lg border border-neutral-200 p-3 text-xs leading-relaxed">
                <div className="mb-1.5 font-semibold text-neutral-500">
                  卖方收款账户 (Remit To)
                </div>
                <div className="whitespace-pre-line text-[#1f2329]">
                  {q.bankInfo || q.companyName}
                </div>
                {q.ownerName && (
                  <div className="mt-1 text-neutral-500">
                    商务对接：{q.ownerName}
                  </div>
                )}
              </div>
            </div>

            {/* Items Table */}
            <div className="mt-5 overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-y border-neutral-300 bg-neutral-50 text-left text-neutral-600">
                    <th className="whitespace-nowrap px-2 py-2 font-semibold">#</th>
                    <th className="whitespace-nowrap px-2 py-2 font-semibold">
                      产品/服务与规格
                    </th>
                    <th className="whitespace-nowrap px-2 py-2 text-right font-semibold">
                      数量
                    </th>
                    <th className="whitespace-nowrap px-2 py-2 text-right font-semibold">
                      单价(不含税)
                    </th>
                    <th className="whitespace-nowrap px-2 py-2 text-right font-semibold">
                      折扣
                    </th>
                    <th className="whitespace-nowrap px-2 py-2 text-right font-semibold">
                      税率
                    </th>
                    <th className="whitespace-nowrap px-2 py-2 text-right font-semibold">
                      含税金额
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {q.items.map((it, idx) => (
                    <tr
                      key={it.id || idx}
                      className="border-b border-neutral-200 align-top"
                    >
                      <td className="px-2 py-2.5 tabular-nums text-neutral-500">
                        {idx + 1}
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="font-medium text-[#1f2329]">
                          {it.code ? `[${it.code}] ` : ''}
                          {it.name}
                        </div>
                        {it.spec && (
                          <div className="mt-0.5 text-[11px] text-neutral-500">
                            {it.spec}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums">
                        {it.quantity} {it.unit}
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums">
                        {formatMoney(it.unitPrice, q.currency)}
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums">
                        {it.discountPercent > 0
                          ? `-${it.discountPercent}%`
                          : '-'}
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums">
                        {it.taxRate}%
                      </td>
                      <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                        {formatMoney(it.lineTotal, q.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Summary */}
            <div className="mt-4 flex flex-col items-end gap-1 text-xs">
              <div className="flex w-64 justify-between py-0.5">
                <span className="text-neutral-500">不含税小计：</span>
                <span className="tabular-nums">
                  {formatMoney(q.subtotalExclTax, q.currency)}
                </span>
              </div>
              {q.discountTotal > 0 && (
                <div className="flex w-64 justify-between py-0.5 text-[#347d1a]">
                  <span>累计优惠折扣：</span>
                  <span className="tabular-nums">
                    -{formatMoney(q.discountTotal, q.currency)}
                  </span>
                </div>
              )}
              <div className="flex w-64 justify-between py-0.5">
                <span className="text-neutral-500">增值税额合计：</span>
                <span className="tabular-nums">
                  {formatMoney(q.taxTotal, q.currency)}
                </span>
              </div>
              <div className="mt-1 flex w-64 justify-between border-t border-neutral-300 pt-2 text-sm font-bold text-[#1f2329]">
                <span>含税总计：</span>
                <span className="tabular-nums">
                  {formatMoney(q.grandTotal, q.currency)}
                </span>
              </div>
              {q.currency === 'CNY' && (
                <div className="mt-0.5 text-[11px] text-neutral-600">
                  {t('rmbUppercaseLabel')}：
                  <span className="font-semibold text-[#1f2329]">
                    {toRmbUppercase(q.grandTotal)}
                  </span>
                </div>
              )}
            </div>

            {/* Terms & Notes */}
            {(q.terms || q.notes) && (
              <div className="mt-6 space-y-2 rounded-lg bg-neutral-50 p-3.5 text-xs leading-relaxed text-neutral-700">
                {q.terms && (
                  <div>
                    <div className="mb-1 font-semibold text-[#1f2329]">
                      商务与付款条款
                    </div>
                    <div className="whitespace-pre-line">{q.terms}</div>
                  </div>
                )}
                {q.notes && (
                  <div className="pt-1">
                    <div className="mb-0.5 font-semibold text-[#1f2329]">
                      补充说明
                    </div>
                    <div className="whitespace-pre-line">{q.notes}</div>
                  </div>
                )}
              </div>
            )}

            {/* Signature & Tamper-proof Certificate */}
            <div className="mt-6 grid grid-cols-1 gap-4 border-t border-neutral-200 pt-5 sm:grid-cols-2">
              <div className="space-y-1 text-xs text-neutral-600">
                <div className="font-semibold text-[#1f2329]">
                  卖方签章 ({q.companyName})
                </div>
                <div className="pt-4 text-[11px] text-neutral-400">
                  商务对接人：{q.ownerName || '商务顾问'} · 签发日期：{q.issueDate}
                </div>
              </div>

              <div className="rounded-lg border border-neutral-200 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#1f2329]">
                    客户在线签字确认
                  </span>
                  {q.status === 'confirmed' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#e8f5e2] px-2 py-0.5 text-[10px] font-semibold text-[#347d1a]">
                      <ShieldCheck className="h-3 w-3" />
                      {t('verifiedStampText')}
                    </span>
                  )}
                </div>
                {q.status === 'confirmed' ? (
                  <div className="mt-2 space-y-1.5">
                    {q.signatureData ? (
                      <img
                        src={q.signatureData}
                        alt="Customer Signature"
                        className="h-16 max-w-full rounded border border-neutral-200 bg-white object-contain p-1"
                      />
                    ) : (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#347d1a] px-3 py-1 text-xs font-bold text-[#347d1a]">
                        <span>电子签章已确认 · {q.confirmedByName}</span>
                      </div>
                    )}
                    <div className="text-[11px] text-neutral-600">
                      确认人：{q.confirmedByName}
                      {q.confirmedByContact ? ` (${q.confirmedByContact})` : ''}
                    </div>
                    <div className="text-[11px] text-neutral-500">
                      确认时间：{formatDateTime(q.confirmedAt)}
                    </div>
                    {q.contentSha256 && (
                      <div className="break-all font-mono text-[10px] text-neutral-400">
                        SHA-256: {q.contentSha256}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-4 text-[11px] text-neutral-400">
                    （待客户在线签字确认或盖章回传）
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
