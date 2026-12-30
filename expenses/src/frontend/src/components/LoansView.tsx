import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Banknote,
  Check,
  HandCoins,
  Plus,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { LoanStatusBadge, UserChip } from '@/components/ExpenseBadges'
import {
  approveLoanApi,
  createLoanApi,
  disburseLoanApi,
  fetchBudgets,
  fetchLoans,
  rejectLoanApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatDateShort, formatMoney, todayIsoDate } from '@/lib/domain'
import {
  confirmAction,
  pickDooTaskUsers,
  promptDialog,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  AdvanceLoan,
  BankAccount,
  BudgetPool,
  MeResponse,
} from '@/lib/types'

interface LoansViewProps {
  me: MeResponse | null
  onChanged: () => void
}

export function LoansView({ me, onChanged }: LoansViewProps) {
  const { t } = useLocale()
  const [loans, setLoans] = useState<Array<AdvanceLoan>>([])
  const [budgets, setBudgets] = useState<Array<BudgetPool>>([])
  const [statusFilter, setStatusFilter] = useState('all')
  const [loaded, setLoaded] = useState(false)

  // New loan modal
  const [createOpen, setCreateOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [department, setDepartment] = useState('')
  const [budgetId, setBudgetId] = useState('')
  const [amount, setAmount] = useState('')
  const [purpose, setPurpose] = useState('')
  const [expectedRepayDate, setExpectedRepayDate] = useState(todayIsoDate())
  const [approverId, setApproverId] = useState<number>(me?.user?.userid ?? 1)
  const [approverName, setApproverName] = useState<string>(
    me?.user?.nickname ?? '财务审批',
  )
  const [bankAccountName, setBankAccountName] = useState('')
  const [bankName, setBankName] = useState('')
  const [bankAccountNo, setBankAccountNo] = useState('')
  const [saving, setSaving] = useState(false)

  // Disburse modal (freeze target during exit animation to avoid premature unmount flicker)
  const [disburseTarget, setDisburseTarget] = useState<AdvanceLoan | null>(null)
  const frozenDisburseRef = useRef<AdvanceLoan | null>(null)
  if (disburseTarget) frozenDisburseRef.current = disburseTarget
  const activeDisburseTarget = disburseTarget ?? frozenDisburseRef.current
  const [receiptNo, setReceiptNo] = useState('')
  const [disbursing, setDisbursing] = useState(false)

  const createAnim = useAnimatedPresence(createOpen, 180)
  const disburseAnim = useAnimatedPresence(Boolean(disburseTarget), 180)
  useBackLayer(createOpen, () => setCreateOpen(false))
  useBackLayer(Boolean(disburseTarget), () => setDisburseTarget(null))

  const loadData = useCallback(async () => {
    try {
      const [lRes, bRes] = await Promise.all([
        fetchLoans({ status: statusFilter }),
        fetchBudgets(true).catch(() => ({ items: [] })),
      ])
      setLoans(lRes.items ?? [])
      setBudgets(bRes.items ?? [])
      setLoaded(true)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [statusFilter])

  useEffect(() => {
    void loadData()
  }, [loadData])

  function openNewLoan() {
    const bank: BankAccount | null = me?.bankAccount ?? null
    setTitle('')
    setDepartment('')
    setBudgetId('')
    setAmount('')
    setPurpose('')
    setExpectedRepayDate(todayIsoDate())
    setApproverId(me?.user?.userid ?? 1)
    setApproverName(me?.user?.nickname ?? '财务审批')
    setBankAccountName(bank?.accountName || me?.user?.nickname || '')
    setBankName(bank?.bankName || '')
    setBankAccountNo(bank?.accountNo || '')
    setCreateOpen(true)
  }

  async function handlePickApprover() {
    const picked = await pickDooTaskUsers({
      selected: approverId > 0 ? [approverId] : [],
      max: 1,
    })
    if (picked && picked.length > 0) {
      setApproverId(picked[0].userid)
      setApproverName(picked[0].nickname)
    }
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault()
    const amt = Number(amount)
    if (!title.trim()) {
      await showToast('warning', '请填写借款事由')
      return
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      await showToast('warning', '借款金额必须大于 0')
      return
    }
    setSaving(true)
    try {
      await createLoanApi({
        title: title.trim(),
        department: department.trim(),
        budgetId: budgetId || null,
        amount: amt,
        purpose: purpose.trim(),
        expectedRepayDate,
        approverId,
        approverName,
        bankAccountName: bankAccountName.trim(),
        bankName: bankName.trim(),
        bankAccountNo: bankAccountNo.trim(),
      })
      setCreateOpen(false)
      await showToast('success', '预支借款申请已提交')
      await loadData()
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleApprove(loan: AdvanceLoan) {
    const ok = await confirmAction({
      title: '批准预支借款',
      content: `确认批准 ${loan.applicantName} 的借款单 ${loan.loanNo}（${formatMoney(loan.amount)}）吗？批准后将进入财务待放款队列。`,
    })
    if (!ok) return
    try {
      await approveLoanApi(loan.id)
      await showToast('success', '已批准借款申请')
      await loadData()
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleReject(loan: AdvanceLoan) {
    const reason = await promptDialog({
      title: '请输入驳回原因',
      value: '借款用途不明确，请补充明细',
      placeholder: '请输入驳回原因',
      okType: 'danger',
      multiline: true,
    })
    if (!reason || !reason.trim()) return
    try {
      await rejectLoanApi(loan.id, reason.trim())
      await showToast('success', '已驳回借款单')
      await loadData()
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDisburseConfirm(e: React.FormEvent) {
    e.preventDefault()
    if (!disburseTarget) return
    if (!receiptNo.trim()) {
      await showToast('warning', '请输入银行打款回单号')
      return
    }
    setDisbursing(true)
    try {
      await disburseLoanApi(disburseTarget.id, receiptNo.trim())
      setDisburseTarget(null)
      setReceiptNo('')
      await showToast('success', '借款放款成功，员工可在报销时直接冲抵')
      await loadData()
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setDisbursing(false)
    }
  }

  const totalDisbursed = loans
    .filter((l) => l.status === 'disbursed')
    .reduce((s, l) => s + l.remainingAmount, 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {t('loansTitle')}
          </h2>
          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--warning-text)]">
            未核销余额 {formatMoney(totalDisbursed)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={[
              { value: 'all', label: t('status_all') },
              { value: 'pending', label: t('loan_pending') },
              { value: 'approved', label: t('loan_approved') },
              { value: 'disbursed', label: t('loan_disbursed') },
              { value: 'settled', label: t('loan_settled') },
              { value: 'rejected', label: t('loan_rejected') },
            ]}
          />
          <button
            type="button"
            onClick={openNewLoan}
            className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition ex-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('newLoan')}</span>
          </button>
        </div>
      </div>

      {!loaded ? (
        <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-xs text-[var(--text-3)]">
          加载预支借款台账中...
        </div>
      ) : loans.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] p-10 text-center">
          <HandCoins className="mx-auto h-8 w-8 text-[var(--text-4)]" />
          <div className="mt-2 text-sm font-medium text-[var(--text-2)]">
            暂无预支借款记录
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)]">
            员工出差或采购前可申请预支借款，财务放款后提报报销时可一键冲账
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {loans.map((l) => {
            const canApprove =
              l.status === 'pending' &&
              (me?.isAdmin || l.approverId === me?.user?.userid)
            const canDisburse = l.status === 'approved' && me?.canPayout
            const canReject =
              (l.status === 'pending' || l.status === 'approved') &&
              (me?.isAdmin ||
                me?.isFinance ||
                l.approverId === me?.user?.userid)

            return (
              <div
                key={l.id}
                className="rounded-2xl bg-[var(--block)] p-4 transition ex-card-hover"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[var(--text-3)]">
                        {l.loanNo}
                      </span>
                      <span className="text-sm font-semibold text-[var(--text)]">
                        {l.title}
                      </span>
                      <LoanStatusBadge status={l.status} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
                      <UserChip
                        userid={l.applicantId}
                        name={l.applicantName}
                        size="xs"
                      />
                      {l.department && <span>{l.department}</span>}
                      {l.budgetName && <span>预算：{l.budgetName}</span>}
                      {l.expectedRepayDate && (
                        <span>预计冲账日：{l.expectedRepayDate}</span>
                      )}
                      {l.receiptNo && (
                        <span className="font-mono text-[var(--primary-text)]">
                          回单：{l.receiptNo}
                        </span>
                      )}
                    </div>
                    {l.purpose && (
                      <div className="mt-1.5 text-xs text-[var(--text-3)]">
                        {l.purpose}
                      </div>
                    )}
                    {l.rejectReason && (
                      <div className="mt-1.5 text-xs text-[var(--danger-text)]">
                        驳回原因：{l.rejectReason}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <div className="text-base font-bold tabular-nums text-[var(--text)]">
                      {formatMoney(l.amount)}
                    </div>
                    <div className="text-[11px] tabular-nums text-[var(--text-2)]">
                      {t('loanOffsetDone')} {formatMoney(l.offsetAmount)} ·{' '}
                      <strong className="text-[var(--warning-text)]">
                        {t('loanRemaining')} {formatMoney(l.remainingAmount)}
                      </strong>
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {l.bankName} {l.bankAccountNoMasked} ·{' '}
                      {formatDateShort(l.createdAt)}
                    </div>
                  </div>
                </div>

                {(canApprove || canDisburse || canReject) && (
                  <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] pt-3">
                    {canApprove && (
                      <button
                        type="button"
                        onClick={() => void handleApprove(l)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white ex-hover-primary"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{t('actionApprove')}</span>
                      </button>
                    )}
                    {canDisburse && (
                      <button
                        type="button"
                        onClick={() => {
                          setDisburseTarget(l)
                          setReceiptNo('')
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--info)] px-3 text-xs font-medium text-white hover:opacity-90"
                      >
                        <Banknote className="h-3.5 w-3.5" />
                        <span>{t('loanDisburse')}</span>
                      </button>
                    )}
                    {canReject && (
                      <button
                        type="button"
                        onClick={() => void handleReject(l)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] hover:opacity-90"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>{t('actionReject')}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Create Loan Modal */}
      {createAnim.rendered && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
          <div
            data-state={createAnim.state}
            onClick={() => setCreateOpen(false)}
            className="ex-backdrop fixed inset-0 bg-[var(--mask)]"
          />
          <form
            onSubmit={handleCreateSubmit}
            role="dialog"
            aria-modal="true"
            data-state={createAnim.state}
            className="ex-modal-panel relative z-10 max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-[var(--block)] p-5"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text)]">
                {t('newLoan')}
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] ex-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  借款事由 *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="如：北京客户现场部署差旅备用金"
                  className="ex-input"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    借款金额 (CNY) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="3000"
                    className="ex-input tabular-nums"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    预计冲账日期
                  </label>
                  <input
                    type="date"
                    value={expectedRepayDate}
                    onChange={(e) => setExpectedRepayDate(e.target.value)}
                    className="ex-input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    归属部门
                  </label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="研发中心"
                    className="ex-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    关联预算池
                  </label>
                  <AppSelect
                    value={budgetId}
                    onValueChange={setBudgetId}
                    options={[
                      { value: '', label: t('fieldBudgetNone') },
                      ...budgets.map((b) => ({
                        value: b.id,
                        label: `${b.name} (余 ${formatMoney(b.availableAmount)})`,
                      })),
                    ]}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  借款审批人 *
                </label>
                <div className="flex items-center justify-between rounded-xl bg-[var(--fill)] px-3 py-2">
                  <UserChip userid={approverId} name={approverName} />
                  <button
                    type="button"
                    onClick={() => void handlePickApprover()}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] ex-hover-block"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>选择审批人</span>
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  用途说明
                </label>
                <textarea
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="说明预支款项用途及预计核销时间"
                  className="ex-textarea min-h-[64px]"
                />
              </div>

              <div className="rounded-xl bg-[var(--block-2)] p-3 space-y-2.5">
                <div className="text-xs font-medium text-[var(--text-2)]">
                  {t('fieldBankTitle')}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={bankAccountName}
                    onChange={(e) => setBankAccountName(e.target.value)}
                    placeholder={t('fieldBankAccountName')}
                    className="ex-input"
                  />
                  <input
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder={t('fieldBankName')}
                    className="ex-input"
                  />
                </div>
                <input
                  type="text"
                  value={bankAccountNo}
                  onChange={(e) => setBankAccountNo(e.target.value)}
                  placeholder={t('fieldBankAccountNo')}
                  className="ex-input font-mono"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] ex-hover-fill"
              >
                {t('actionCancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ex-hover-primary disabled:opacity-50"
              >
                {saving ? '提交中...' : '提交借款申请'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Disburse Modal */}
      {disburseAnim.rendered && activeDisburseTarget && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
          <div
            data-state={disburseAnim.state}
            onClick={() => setDisburseTarget(null)}
            className="ex-backdrop fixed inset-0 bg-[var(--mask)]"
          />
          <form
            onSubmit={handleDisburseConfirm}
            role="dialog"
            aria-modal="true"
            data-state={disburseAnim.state}
            className="ex-modal-panel relative z-10 max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-[var(--block)] p-5"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <h3 className="text-base font-semibold text-[var(--text)]">
              财务借款放款确认
            </h3>
            <p className="mt-1 text-xs text-[var(--text-2)]">
              借款单 {activeDisburseTarget.loanNo} · {activeDisburseTarget.applicantName} ·{' '}
              <strong>{formatMoney(activeDisburseTarget.amount)}</strong>
            </p>
            <div className="mt-3 rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
              收款账户：{activeDisburseTarget.bankAccountName} · {activeDisburseTarget.bankName}{' '}
              · <span className="font-mono">{activeDisburseTarget.bankAccountNo}</span>
            </div>
            <div className="mt-3">
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                银行放款回单号 *
              </label>
              <input
                type="text"
                required
                value={receiptNo}
                onChange={(e) => setReceiptNo(e.target.value)}
                placeholder="如：CMB20261226001288"
                className="ex-input font-mono"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisburseTarget(null)}
                className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] ex-hover-fill"
              >
                {t('actionCancel')}
              </button>
              <button
                type="submit"
                disabled={disbursing}
                className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ex-hover-primary disabled:opacity-50"
              >
                {disbursing ? '处理中...' : '确认放款并通知员工'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
