import { Printer, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useBackLayer } from '@/lib/back-intercept'
import {
  formatDateTime,
  formatMoney,
  numberToChineseRmb,
} from '@/lib/domain'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { ExpenseClaim } from '@/lib/types'

interface PrintCoverModalProps {
  claim: ExpenseClaim | null
  open: boolean
  onClose: () => void
}

const ACTION_LABEL: Record<string, string> = {
  submit: '提交申请',
  resubmit: '重新提交',
  approve: '审批通过',
  reject: '驳回',
  transfer: '转交审批',
  pay: '财务打款核销',
}

export function PrintCoverModal({
  claim,
  open,
  onClose,
}: PrintCoverModalProps) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)
  const frozenRef = useRef<ExpenseClaim | null>(claim)
  if (claim) frozenRef.current = claim
  const display = claim ?? frozenRef.current

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    const prev = document.title
    if (display) document.title = `${display.claimNo} - 费用报销封面`
    return () => {
      document.title = prev
    }
  }, [open, display])

  if (!rendered || !display) return null

  const netLabel =
    display.netPayoutAmount > 0
      ? t('companyPays')
      : display.netPayoutAmount < 0
        ? t('employeeRefunds')
        : t('exactOffset')

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center px-3 sm:px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={state}
        onClick={onClose}
        className="ex-backdrop ex-no-print fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="ex-modal-panel relative z-10 flex max-h-full w-full max-w-[820px] flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        {/* Toolbar */}
        <div className="ex-no-print flex items-center justify-between border-b border-[var(--separator)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Printer className="h-4 w-4 text-[var(--primary-text)]" />
            <span className="text-sm font-semibold text-[var(--text)]">
              {t('actionPrintCover')} · {display.claimNo}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition ex-hover-primary"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>打印 / 另存 PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] transition ex-hover-fill"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <div className="flex-1 overflow-y-auto bg-neutral-100 p-4 dark:bg-neutral-900">
          <div className="ex-print-sheet mx-auto max-w-[760px] rounded-xl bg-white p-7 text-neutral-900 shadow-sm">
            <div className="border-b-2 border-neutral-900 pb-3 text-center">
              <h2 className="text-xl font-bold tracking-[0.25em] text-neutral-900">
                费用报销单粘贴封面
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center justify-between text-xs text-neutral-600">
                <span>单据编号：{display.claimNo}</span>
                <span>填报日期：{formatDateTime(display.createdAt)}</span>
                <span>附件张数：{display.attachments.length} 份</span>
              </div>
            </div>

            {/* Meta Grid */}
            <table className="mt-4 w-full border-collapse text-xs">
              <tbody>
                <tr>
                  <td className="w-[16%] border border-neutral-400 bg-neutral-50 px-2.5 py-2 font-semibold">
                    报销人
                  </td>
                  <td className="w-[34%] border border-neutral-400 px-2.5 py-2">
                    {display.applicantName}
                  </td>
                  <td className="w-[16%] border border-neutral-400 bg-neutral-50 px-2.5 py-2 font-semibold">
                    归属部门
                  </td>
                  <td className="w-[34%] border border-neutral-400 px-2.5 py-2">
                    {display.department || '-'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-400 bg-neutral-50 px-2.5 py-2 font-semibold">
                    报销事由
                  </td>
                  <td className="border border-neutral-400 px-2.5 py-2" colSpan={3}>
                    {display.title}
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-400 bg-neutral-50 px-2.5 py-2 font-semibold">
                    预算归属
                  </td>
                  <td className="border border-neutral-400 px-2.5 py-2">
                    {display.budgetName || '未指定预算池'}
                    {display.projectName ? ` / ${display.projectName}` : ''}
                  </td>
                  <td className="border border-neutral-400 bg-neutral-50 px-2.5 py-2 font-semibold">
                    打款凭证
                  </td>
                  <td className="border border-neutral-400 px-2.5 py-2">
                    {display.bankReceiptNo
                      ? `${display.payoutBatchNo} / ${display.bankReceiptNo}`
                      : '待财务打款核销'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-400 bg-neutral-50 px-2.5 py-2 font-semibold">
                    收款账户
                  </td>
                  <td className="border border-neutral-400 px-2.5 py-2" colSpan={3}>
                    {display.bankAccountName || display.applicantName} ·{' '}
                    {display.bankName || '-'} ·{' '}
                    <span className="font-mono">
                      {display.bankAccountNo || display.bankAccountNoMasked || '-'}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Items & Tax Breakdown */}
            <div className="mt-4 text-xs font-semibold text-neutral-800">
              一、费用明细与价税分离台账
            </div>
            <table className="mt-1.5 w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-neutral-50 text-left">
                  <th className="border border-neutral-400 px-2 py-1.5">科目</th>
                  <th className="border border-neutral-400 px-2 py-1.5">发生日期</th>
                  <th className="border border-neutral-400 px-2 py-1.5">摘要与发票号</th>
                  <th className="border border-neutral-400 px-2 py-1.5 text-right">含税金额</th>
                  <th className="border border-neutral-400 px-2 py-1.5 text-right">不含税金额</th>
                  <th className="border border-neutral-400 px-2 py-1.5 text-right">可抵扣税额</th>
                </tr>
              </thead>
              <tbody>
                {display.items.map((it) => (
                  <tr key={it.id}>
                    <td className="border border-neutral-400 px-2 py-1.5">
                      {t(`cat_${it.category}`)}
                      {it.isOverLimit && (
                        <span className="ml-1 font-semibold text-red-600">
                          [超标¥{it.overLimitDelta.toFixed(0)}]
                        </span>
                      )}
                    </td>
                    <td className="border border-neutral-400 px-2 py-1.5 whitespace-nowrap">
                      {it.expenseDate}
                    </td>
                    <td className="border border-neutral-400 px-2 py-1.5">
                      <div>{it.description || '-'}</div>
                      {it.invoiceNo && (
                        <div className="font-mono text-[10px] text-neutral-500">
                          发票号: {it.invoiceNo} ({t(`inv_${it.invoiceType}`)} {it.taxRate}%)
                        </div>
                      )}
                    </td>
                    <td className="border border-neutral-400 px-2 py-1.5 text-right tabular-nums">
                      {formatMoney(it.amount, display.currency)}
                    </td>
                    <td className="border border-neutral-400 px-2 py-1.5 text-right tabular-nums">
                      {formatMoney(it.amountExclTax, display.currency)}
                    </td>
                    <td className="border border-neutral-400 px-2 py-1.5 text-right tabular-nums">
                      {formatMoney(it.deductibleTax, display.currency)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-neutral-50 font-semibold">
                  <td className="border border-neutral-400 px-2 py-1.5" colSpan={3}>
                    合计（大写）：{numberToChineseRmb(display.totalAmount)}
                  </td>
                  <td className="border border-neutral-400 px-2 py-1.5 text-right tabular-nums">
                    {formatMoney(display.totalAmount, display.currency)}
                  </td>
                  <td className="border border-neutral-400 px-2 py-1.5 text-right tabular-nums">
                    {formatMoney(display.netExclTax, display.currency)}
                  </td>
                  <td className="border border-neutral-400 px-2 py-1.5 text-right tabular-nums">
                    {formatMoney(display.deductibleTax, display.currency)}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Settlement Summary */}
            <table className="mt-3 w-full border-collapse text-xs">
              <tbody>
                <tr>
                  <td className="w-[22%] border border-neutral-400 bg-neutral-50 px-2.5 py-2 font-semibold">
                    冲抵预支借款
                  </td>
                  <td className="w-[28%] border border-neutral-400 px-2.5 py-2 tabular-nums">
                    {display.loanOffsetAmount > 0
                      ? `${formatMoney(display.loanOffsetAmount)} (${display.loanNo})`
                      : '无冲抵借款'}
                  </td>
                  <td className="w-[22%] border border-neutral-400 bg-neutral-50 px-2.5 py-2 font-semibold">
                    {netLabel}
                  </td>
                  <td className="w-[28%] border border-neutral-400 px-2.5 py-2 font-bold tabular-nums">
                    {formatMoney(Math.abs(display.netPayoutAmount), display.currency)}（
                    {numberToChineseRmb(Math.abs(display.netPayoutAmount))}）
                  </td>
                </tr>
                {display.hasOverLimit && (
                  <tr>
                    <td className="border border-neutral-400 bg-red-50 px-2.5 py-2 font-semibold text-red-700">
                      超标说明
                    </td>
                    <td className="border border-neutral-400 px-2.5 py-2 text-red-700" colSpan={3}>
                      累计超标 ¥{display.overLimitAmount.toFixed(2)} — {display.overLimitReason}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {/* Approval Records */}
            <div className="mt-4 text-xs font-semibold text-neutral-800">
              二、审批与核销记录
            </div>
            <table className="mt-1.5 w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-neutral-50 text-left">
                  <th className="border border-neutral-400 px-2 py-1.5">时间</th>
                  <th className="border border-neutral-400 px-2 py-1.5">操作人</th>
                  <th className="border border-neutral-400 px-2 py-1.5">节点动作</th>
                  <th className="border border-neutral-400 px-2 py-1.5">审批意见</th>
                </tr>
              </thead>
              <tbody>
                {display.approvals.length === 0 ? (
                  <tr>
                    <td
                      className="border border-neutral-400 px-2 py-2 text-center text-neutral-500"
                      colSpan={4}
                    >
                      暂无审批记录
                    </td>
                  </tr>
                ) : (
                  display.approvals.map((ap) => (
                    <tr key={ap.id}>
                      <td className="border border-neutral-400 px-2 py-1.5 whitespace-nowrap">
                        {formatDateTime(ap.createdAt)}
                      </td>
                      <td className="border border-neutral-400 px-2 py-1.5">
                        {ap.actorName}
                      </td>
                      <td className="border border-neutral-400 px-2 py-1.5">
                        {ACTION_LABEL[ap.action] ?? ap.action}
                      </td>
                      <td className="border border-neutral-400 px-2 py-1.5">
                        {ap.comment || '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            <div className="mt-6 grid grid-cols-3 gap-4 border-t border-dashed border-neutral-300 pt-4 text-xs text-neutral-600">
              <div>报销人签字：______________</div>
              <div>部门审核：______________</div>
              <div>财务核销：______________</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
