import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { Printer, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { formatDateTimeShort, formatMoney } from '@/lib/domain'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { SealRequestRecord } from '@/lib/types'

export function PrintReceiptModal({
  open,
  request,
  onClose,
}: {
  open: boolean
  request: SealRequestRecord | null
  onClose: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  // 退场内容冻结防闪烁
  const frozenRef = useRef<SealRequestRecord | null>(null)
  if (open && request) frozenRef.current = request
  const r = open ? request : frozenRef.current

  if (!rendered || !r) return null

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]">
      <div
        data-state={state}
        onClick={onClose}
        className="sl-backdrop sl-no-print fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="sl-modal-panel relative z-10 flex max-h-full w-full max-w-[780px] flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="sl-no-print flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] sl-hover-fill"
              aria-label="关闭"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="truncate text-[15px] font-semibold text-[var(--text)]">
              A4 用印审批与留证单预览
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground sl-hover-primary"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>打印 / 存为 PDF</span>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 sm:p-7">
          <div className="sl-print-sheet mx-auto rounded-xl border border-neutral-300 bg-white p-6 text-neutral-900">
            {/* Header */}
            <div className="flex items-start justify-between border-b-2 border-neutral-900 pb-4">
              <div>
                <h2 className="text-xl font-bold tracking-wide text-neutral-900">
                  企业用印审批与留证单
                </h2>
                <div className="mt-1 text-xs text-neutral-500">
                  ENTERPRISE SEAL USAGE APPROVAL & COMPLIANCE RECEIPT
                </div>
              </div>
              <div className="text-right text-xs">
                <div className="font-mono text-sm font-bold text-neutral-900">
                  {r.usageNo || '待确认盖章编号'}
                </div>
                <div className="mt-0.5 text-neutral-500">
                  申请单号：{r.requestNo}
                </div>
                <div className="mt-0.5 text-neutral-500">
                  打印时间：{formatDateTimeShort(new Date().toISOString())}
                </div>
              </div>
            </div>

            {/* Core Info Table */}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-xs">
              <tbody>
                <tr>
                  <td className="w-[18%] border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                    用印文件名称
                  </td>
                  <td
                    colSpan={3}
                    className="border border-neutral-300 px-2.5 py-2 font-medium"
                  >
                    {r.docTitle}
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                    申请印章
                  </td>
                  <td
                    colSpan={3}
                    className="border border-neutral-300 px-2.5 py-2"
                  >
                    {r.seals
                      .map((s) => `${s.name}（${s.sealCode}）`)
                      .join('、')}
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                    用印模式
                  </td>
                  <td className="w-[32%] border border-neutral-300 px-2.5 py-2">
                    {t(`mode_${r.mode}`)}
                  </td>
                  <td className="w-[18%] border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                    文件类型
                  </td>
                  <td className="w-[32%] border border-neutral-300 px-2.5 py-2">
                    {t(`doc_${r.docType}`)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                    对方单位
                  </td>
                  <td className="border border-neutral-300 px-2.5 py-2">
                    {r.counterparty || '-'}
                  </td>
                  <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                    涉及金额
                  </td>
                  <td className="border border-neutral-300 px-2.5 py-2 font-mono">
                    {formatMoney(r.amount)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                    用印份数 / 方式
                  </td>
                  <td className="border border-neutral-300 px-2.5 py-2">
                    {r.copies} 份 · {t(`method_${r.stampMethod}`)}
                  </td>
                  <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                    申请人 / 部门
                  </td>
                  <td className="border border-neutral-300 px-2.5 py-2">
                    {r.applicantName}
                    {r.department ? `（${r.department}）` : ''}
                  </td>
                </tr>
                {r.mode === 'outing' && (
                  <>
                    <tr>
                      <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                        外带使用地点
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-2">
                        {r.outingLocation || '-'}
                      </td>
                      <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                        同行监督人
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-2">
                        {r.companionName || '-'}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                        预计归还时间
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-2">
                        {formatDateTimeShort(r.expectedReturnAt)}
                      </td>
                      <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                        实际归还与验章
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-2">
                        {r.returnedAt
                          ? `${formatDateTimeShort(r.returnedAt)}（${t(`cond_${r.returnCondition || 'intact'}`)}）`
                          : '尚未归还'}
                      </td>
                    </tr>
                  </>
                )}
                <tr>
                  <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                    用印事由说明
                  </td>
                  <td
                    colSpan={3}
                    className="border border-neutral-300 px-2.5 py-2 whitespace-pre-wrap"
                  >
                    {r.reason || '-'}
                  </td>
                </tr>
              </tbody>
            </table>
            </div>

            {/* Approval Chain */}
            <div className="mt-4">
              <div className="mb-1.5 text-xs font-bold text-neutral-900">
                一、审批链签批记录
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-xs">
                  <thead>
                    <tr className="bg-neutral-50">
                      <th className="w-[16%] whitespace-nowrap border border-neutral-300 px-2 py-1.5 text-left">
                        审批节点
                      </th>
                      <th className="w-[20%] whitespace-nowrap border border-neutral-300 px-2 py-1.5 text-left">
                        审批人
                      </th>
                      <th className="w-[14%] whitespace-nowrap border border-neutral-300 px-2 py-1.5 text-left">
                        结论
                      </th>
                      <th className="whitespace-nowrap border border-neutral-300 px-2 py-1.5 text-left">
                        审批意见
                      </th>
                      <th className="w-[22%] whitespace-nowrap border border-neutral-300 px-2 py-1.5 text-left">
                        审批时间
                      </th>
                    </tr>
                  </thead>
                <tbody>
                  {r.approvalSteps.map((st) => (
                    <tr key={st.step}>
                      <td className="border border-neutral-300 px-2 py-1.5">
                        {st.roleLabel}
                      </td>
                      <td className="border border-neutral-300 px-2 py-1.5">
                        {st.approverName}
                      </td>
                      <td className="border border-neutral-300 px-2 py-1.5 font-medium">
                        {st.status === 'approved'
                          ? '同意'
                          : st.status === 'rejected'
                            ? '驳回'
                            : '待审'}
                      </td>
                      <td className="border border-neutral-300 px-2 py-1.5">
                        {st.comment || '-'}
                      </td>
                      <td className="border border-neutral-300 px-2 py-1.5">
                        {st.actedAt ? formatDateTimeShort(st.actedAt) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>

            {/* Stamping & Archiving Verification */}
            <div className="mt-4">
              <div className="mb-1.5 text-xs font-bold text-neutral-900">
                二、盖章执行与留底归档核验
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-xs">
                <tbody>
                  <tr>
                    <td className="w-[20%] border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                      防伪用印编号
                    </td>
                    <td className="w-[30%] border border-neutral-300 px-2.5 py-2 font-mono font-bold">
                      {r.usageNo || '-'}
                    </td>
                    <td className="w-[20%] border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                      执行保管人 / 时间
                    </td>
                    <td className="w-[30%] border border-neutral-300 px-2.5 py-2">
                      {r.stampedByName
                        ? `${r.stampedByName} / ${formatDateTimeShort(r.stampedAt)}`
                        : '待执行'}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                      强制留底要求
                    </td>
                    <td className="border border-neutral-300 px-2.5 py-2">
                      {r.requireProof ? '强制上传盖章扫描件' : '非强制留底'}
                    </td>
                    <td className="border border-neutral-300 bg-neutral-50 px-2.5 py-2 font-semibold">
                      留底归档状态
                    </td>
                    <td className="border border-neutral-300 px-2.5 py-2">
                      {r.status === 'archived'
                        ? `已归档（留底 ${r.proofFileIds.length} 份，${formatDateTimeShort(r.archivedAt)}）`
                        : `当前状态：${t(`status_${r.status}`)}`}
                    </td>
                  </tr>
                </tbody>
              </table>
              </div>
            </div>

            {/* Sign-off boxes */}
            <div className="mt-6 grid grid-cols-1 gap-4 pt-2 text-xs sm:grid-cols-3">
              <div className="rounded border border-neutral-300 p-3">
                <div className="font-semibold text-neutral-700">
                  用印人 / 借用人签收
                </div>
                <div className="mt-8 border-b border-neutral-300" />
                <div className="mt-1.5 text-[11px] text-neutral-500">
                  日期：____ 年 __ 月 __ 日
                </div>
              </div>
              <div className="rounded border border-neutral-300 p-3">
                <div className="font-semibold text-neutral-700">
                  印章保管人监印 / 验还
                </div>
                <div className="mt-8 border-b border-neutral-300" />
                <div className="mt-1.5 text-[11px] text-neutral-500">
                  日期：____ 年 __ 月 __ 日
                </div>
              </div>
              <div className="rounded border border-neutral-300 p-3">
                <div className="font-semibold text-neutral-700">
                  法务 / 行政归档复核
                </div>
                <div className="mt-8 border-b border-neutral-300" />
                <div className="mt-1.5 text-[11px] text-neutral-500">
                  日期：____ 年 __ 月 __ 日
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
