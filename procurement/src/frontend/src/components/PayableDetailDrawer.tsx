import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Banknote, Calendar, Receipt, RotateCcw, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ApStatusBadge, RmaTypeBadge } from '@/components/ProcurementBadges'
import { ThreeWayMatchBar } from '@/components/ThreeWayMatchBar'
import { fetchPayableDetailApi, recordPayablePaymentApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatMoney, todayIsoDate } from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  AccountPayable,
  ApAdjustment,
  ApPayment,
  PaymentMethod,
  PurchaseInvoice,
  ThreeWayMatchSummary,
} from '@/lib/types'

export function PayableDetailDrawer({
  payableId,
  refreshKey = 0,
  onClose,
  onMutated,
}: {
  payableId: string | null
  refreshKey?: number
  onClose: () => void
  onMutated: () => void
}) {
  const { locale, t } = useLocale()
  const open = Boolean(payableId)
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)

  const [ap, setAp] = useState<AccountPayable | null>(null)
  const [payments, setPayments] = useState<Array<ApPayment>>([])
  const [adjustments, setAdjustments] = useState<Array<ApAdjustment>>([])
  const [invoices, setInvoices] = useState<Array<PurchaseInvoice>>([])
  const [threeWayMatch, setThreeWayMatch] =
    useState<ThreeWayMatchSummary | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState(todayIsoDate())
  const [payMethod, setPayMethod] = useState<PaymentMethod>('bank_transfer')
  const [voucherNo, setVoucherNo] = useState('')
  const [invoiceNo, setInvoiceNo] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  const frozenRef = useRef<AccountPayable | null>(null)
  if (open && ap) frozenRef.current = ap
  const display = open ? (ap ?? frozenRef.current) : frozenRef.current

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const loadSeqRef = useRef(0)

  const loadDetail = useCallback(async (id: string) => {
    const seq = ++loadSeqRef.current
    try {
      const res = await fetchPayableDetailApi(id)
      if (seq !== loadSeqRef.current) return
      setAp(res.payable)
      setPayments(res.payments ?? [])
      setAdjustments(res.adjustments ?? [])
      setInvoices(res.invoices ?? [])
      setThreeWayMatch(res.threeWayMatch ?? null)
      setPayAmount(
        res.payable.unpaidAmount > 0 ? String(res.payable.unpaidAmount) : '',
      )
      setInvoiceNo(res.payable.invoiceNo || '')
    } catch (err) {
      if (seq === loadSeqRef.current) {
        await showToast('error', (err as Error).message)
      }
    }
  }, [])

  useEffect(() => {
    if (payableId) {
      setPayDate(todayIsoDate())
      setVoucherNo('')
      setNote('')
    }
  }, [payableId])

  useEffect(() => {
    if (payableId) {
      void loadDetail(payableId)
    }
  }, [payableId, refreshKey, loadDetail])

  if (!rendered) return null

  async function handleRecordPayment() {
    if (!ap) return
    const amt = Number(payAmount) || 0
    if (amt <= 0) {
      await showToast(
        'warning',
        locale === 'zh' ? '请输入有效的付款金额' : 'Enter a valid payment amount',
      )
      return
    }
    setSaving(true)
    try {
      const res = await recordPayablePaymentApi(ap.id, {
        amount: amt,
        paymentDate: payDate,
        method: payMethod,
        voucherNo: voucherNo.trim(),
        invoiceNo: invoiceNo.trim(),
        note: note.trim(),
      })
      setAp(res.payable)
      setPayments((prev) => [res.payment, ...prev])
      setPayAmount(
        res.payable.unpaidAmount > 0 ? String(res.payable.unpaidAmount) : '',
      )
      setVoucherNo('')
      setNote('')
      await showToast('success', t('toast.paymentRecorded'))
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-drawer-root="payable-detail"
      data-drawer-open={open ? 'true' : 'false'}
      data-drawer-z={drawerZ}
      style={{ zIndex: drawerZ }}
      className="fixed inset-0 flex justify-end"
    >
      <div
        data-state={state}
        onClick={onClose}
        className="proc-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-back-managed="true"
        data-state={state}
        className="proc-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:w-[640px]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="proc-drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('action.cancel')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors proc-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[15px] font-semibold leading-snug text-[var(--text)]">
                {display?.apNo || (locale === 'zh' ? '应付账款详情' : 'Payable Detail')}
              </h2>
              {display && (
                <ApStatusBadge
                  status={display.status}
                  overdueDays={display.overdueDays}
                />
              )}
            </div>
            {display && (
              <p className="truncate text-xs text-[var(--text-3)]">
                {display.supplierName} · {display.poNo}
              </p>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {display && (
            <div className="space-y-5">
              {/* Original - RMA Offset = Net Payable formula strip */}
              <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <div>
                    <div className="text-[10px] text-[var(--text-3)]">
                      {locale === 'zh' ? '原始订单额' : 'Original PO'}
                    </div>
                    <div className="mt-0.5 font-semibold text-[var(--text)]">
                      {formatMoney(display.originalAmount)}
                    </div>
                  </div>
                  <span className="text-[var(--text-3)] font-bold">−</span>
                  <div>
                    <div className="text-[10px] text-[var(--danger-text)]">
                      {locale === 'zh' ? 'RMA 冲减额' : 'RMA Offset'}
                    </div>
                    <div className="mt-0.5 font-semibold text-[var(--danger-text)]">
                      {formatMoney(display.rmaDeductionAmount)}
                    </div>
                  </div>
                  <span className="text-[var(--text-3)] font-bold">=</span>
                  <div>
                    <div className="text-[10px] text-[var(--primary-text)]">
                      {locale === 'zh' ? '应付净额' : 'Net Payable'}
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-[var(--text)]">
                      {formatMoney(display.totalAmount)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Paid / Unpaid breakdown */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-[var(--primary-soft)] p-3">
                  <div className="text-[11px] text-[var(--primary-text)]">
                    {locale === 'zh' ? '已付金额' : 'Paid'}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[var(--primary-text)] tabular-nums">
                    {formatMoney(display.paidAmount)}
                  </div>
                </div>
                <div
                  className={`rounded-xl p-3 ${
                    display.status === 'overdue'
                      ? 'bg-[var(--danger-soft)]'
                      : 'bg-[var(--block-2)]'
                  }`}
                >
                  <div
                    className={`text-[11px] ${
                      display.status === 'overdue'
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--text-3)]'
                    }`}
                  >
                    {locale === 'zh' ? '未付余额' : 'Unpaid'}
                  </div>
                  <div
                    className={`mt-1 text-sm font-semibold tabular-nums ${
                      display.status === 'overdue'
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {formatMoney(display.unpaidAmount)}
                  </div>
                </div>
              </div>

              {/* RMA Red-Letter Offset Breakdown */}
              {adjustments.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <RotateCcw className="h-3.5 w-3.5 text-[var(--danger-text)]" />
                    <span>
                      {locale === 'zh'
                        ? `RMA 红字冲减明细 (${adjustments.length})`
                        : `RMA Red-Letter Offsets (${adjustments.length})`}
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--danger-soft)]">
                    {adjustments.map((adj) => (
                      <div
                        key={adj.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 font-medium text-[var(--text)]">
                            <span className="tabular-nums">{adj.rmaNo}</span>
                            <RmaTypeBadge rmaType={adj.rmaType} />
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-2)]">
                            {adj.reason || '—'}
                            {adj.operatorName ? ` · ${adj.operatorName}` : ''}
                          </div>
                        </div>
                        <div className="shrink-0 font-bold text-[var(--danger-text)] tabular-nums">
                          -{formatMoney(adj.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Three-Way Match & Purchase Invoices */}
              {threeWayMatch && display.poId && (
                <ThreeWayMatchBar
                  poId={display.poId}
                  threeWayMatch={threeWayMatch}
                  invoices={invoices}
                  onMutated={() => {
                    if (payableId) void loadDetail(payableId)
                    onMutated()
                  }}
                />
              )}

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[var(--text-2)]">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[var(--text-3)]" />
                  <span>
                    {locale === 'zh' ? '到期日：' : 'Due: '}
                    {display.dueDate}
                  </span>
                </span>
                {display.invoiceNo && (
                  <span className="inline-flex items-center gap-1.5">
                    <Receipt className="h-3.5 w-3.5 text-[var(--text-3)]" />
                    <span>
                      {locale === 'zh' ? '发票号：' : 'Invoice: '}
                      {display.invoiceNo}
                    </span>
                  </span>
                )}
              </div>

              {/* Partial payment form */}
              {display.unpaidAmount > 0.005 && (
                <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                    <Banknote className="h-4 w-4 text-[var(--primary-text)]" />
                    <span>{t('action.recordPayment')}</span>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '本次付款金额 (¥)' : 'Amount'}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="proc-input tabular-nums"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '付款日期' : 'Payment Date'}
                      </label>
                      <input
                        type="date"
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                        className="proc-input"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '付款方式' : 'Method'}
                      </label>
                      <AppSelect
                        value={payMethod}
                        onValueChange={(v) => setPayMethod(v as PaymentMethod)}
                        options={[
                          {
                            value: 'bank_transfer',
                            label: t('pay.method.bank_transfer'),
                          },
                          { value: 'check', label: t('pay.method.check') },
                          {
                            value: 'corporate_card',
                            label: t('pay.method.corporate_card'),
                          },
                          { value: 'other', label: t('pay.method.other') },
                        ]}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '回单/凭证号' : 'Voucher No.'}
                      </label>
                      <input
                        type="text"
                        value={voucherNo}
                        onChange={(e) => setVoucherNo(e.target.value)}
                        placeholder="PAY-2026..."
                        className="proc-input"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '关联发票号' : 'Invoice No.'}
                      </label>
                      <input
                        type="text"
                        value={invoiceNo}
                        onChange={(e) => setInvoiceNo(e.target.value)}
                        className="proc-input"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '备注' : 'Note'}
                      </label>
                      <input
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="proc-input"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleRecordPayment()}
                      className="inline-flex h-9 md:h-8 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors proc-hover-primary disabled:opacity-50"
                    >
                      {t('action.recordPayment')}
                    </button>
                  </div>
                </div>
              )}

              {/* Payment History */}
              <div>
                <h3 className="mb-2.5 text-xs font-semibold text-[var(--text)]">
                  {locale === 'zh'
                    ? `分笔付款流水 (${payments.length})`
                    : `Payment History (${payments.length})`}
                </h3>
                {payments.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] py-6 text-center text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '暂无付款记录' : 'No payments logged yet'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {payments.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                            <span className="tabular-nums">{p.paymentDate}</span>
                            <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-2)]">
                              {t(`pay.method.${p.method}`)}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {[p.voucherNo, p.operatorName, p.note]
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </div>
                        </div>
                        <div className="shrink-0 font-semibold text-[var(--primary-text)] tabular-nums">
                          +{formatMoney(p.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
