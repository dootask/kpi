import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  FileText,
  Image as ImageIcon,
  Plus,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { OverLimitBadge, UserChip } from '@/components/ExpenseBadges'
import {
  ApiError,
  createClaimApi,
  fetchBudgets,
  fetchLoans,
  fetchPolicies,
  updateClaimApi,
  uploadInvoiceApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  ALL_CATEGORIES,
  TAX_RATE_PRESETS,
  evaluateFormItemsAgainstPolicies,
  formatFileSize,
  formatMoney,
  roundMoney,
  todayIsoDate,
} from '@/lib/domain'
import { pickDooTaskUsers, showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  AdvanceLoan,
  ApproverStep,
  BudgetPool,
  ExpenseCategory,
  ExpenseClaim,
  ExpenseItemFormRow,
  ExpensePolicy,
  InvoiceType,
  MeResponse,
  UploadedFileRecord,
} from '@/lib/types'

interface ClaimFormModalProps {
  open: boolean
  editingClaim: ExpenseClaim | null
  me: MeResponse | null
  onClose: () => void
  onSaved: (claim: ExpenseClaim) => void
}

let rowSeq = 1
function createEmptyRow(): ExpenseItemFormRow {
  return {
    localId: `row-${rowSeq++}`,
    category: 'travel',
    expenseDate: todayIsoDate(),
    description: '',
    amount: '',
    invoiceType: 'vat_special',
    taxRate: '6',
    invoiceNo: '',
  }
}

export function ClaimFormModal({
  open,
  editingClaim,
  me,
  onClose,
  onSaved,
}: ClaimFormModalProps) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [budgets, setBudgets] = useState<Array<BudgetPool>>([])
  const [policies, setPolicies] = useState<Array<ExpensePolicy>>([])
  const [loans, setLoans] = useState<Array<AdvanceLoan>>([])

  const [title, setTitle] = useState('')
  const [department, setDepartment] = useState('')
  const [budgetId, setBudgetId] = useState('')
  const [loanId, setLoanId] = useState('')
  const [loanOffsetAmount, setLoanOffsetAmount] = useState('')
  const [overLimitReason, setOverLimitReason] = useState('')
  const [bankAccountName, setBankAccountName] = useState('')
  const [bankName, setBankName] = useState('')
  const [bankAccountNo, setBankAccountNo] = useState('')
  const [remark, setRemark] = useState('')
  const [approvers, setApprovers] = useState<Array<ApproverStep>>([])
  const [rows, setRows] = useState<Array<ExpenseItemFormRow>>([createEmptyRow()])
  const [attachments, setAttachments] = useState<Array<UploadedFileRecord>>([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [duplicateAlert, setDuplicateAlert] = useState('')

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Freeze title during exit animation
  const frozenEditingRef = useRef<ExpenseClaim | null>(editingClaim)
  if (open) frozenEditingRef.current = editingClaim
  const activeEditing = open ? editingClaim : frozenEditingRef.current

  useEffect(() => {
    if (!open) return
    setDuplicateAlert('')
    void Promise.all([
      fetchBudgets(true).catch(() => ({ items: [] })),
      fetchPolicies().catch(() => ({ items: [] })),
      fetchLoans({ offsettable: true }).catch(() => ({ items: [] })),
    ]).then(([bRes, pRes, lRes]) => {
      setBudgets(bRes.items ?? [])
      setPolicies(pRes.items ?? [])
      setLoans(lRes.items ?? [])
    })

    if (editingClaim) {
      setTitle(editingClaim.title)
      setDepartment(editingClaim.department)
      setBudgetId(editingClaim.budgetId ?? '')
      setLoanId(editingClaim.loanId ?? '')
      setLoanOffsetAmount(
        editingClaim.loanOffsetAmount > 0
          ? String(editingClaim.loanOffsetAmount)
          : '',
      )
      setOverLimitReason(editingClaim.overLimitReason)
      setBankAccountName(editingClaim.bankAccountName)
      setBankName(editingClaim.bankName)
      setBankAccountNo(editingClaim.bankAccountNo)
      setRemark(editingClaim.remark)
      setApprovers(editingClaim.approvers ?? [])
      setAttachments(editingClaim.attachments ?? [])
      setRows(
        editingClaim.items.length > 0
          ? editingClaim.items.map((it) => ({
              localId: `row-${rowSeq++}`,
              category: it.category,
              expenseDate: it.expenseDate,
              description: it.description,
              amount: String(it.amount),
              invoiceType: it.invoiceType,
              taxRate: String(it.taxRate),
              invoiceNo: it.invoiceNo,
            }))
          : [createEmptyRow()],
      )
    } else {
      const savedBank = me?.bankAccount
      setTitle('')
      setDepartment('')
      setBudgetId('')
      setLoanId('')
      setLoanOffsetAmount('')
      setOverLimitReason('')
      setBankAccountName(savedBank?.accountName || me?.user?.nickname || '')
      setBankName(savedBank?.bankName || '')
      setBankAccountNo(savedBank?.accountNo || '')
      setRemark('')
      setApprovers(
        me?.user?.userid
          ? [
              {
                userid: me.user.userid,
                nickname: me.user.nickname || `用户#${me.user.userid}`,
                avatar: me.user.avatar || '',
              },
            ]
          : [],
      )
      setAttachments([])
      setRows([createEmptyRow()])
    }
  }, [open, editingClaim, me])

  const evaluation = useMemo(() => {
    return evaluateFormItemsAgainstPolicies(
      rows.map((r) => ({
        category: r.category,
        expenseDate: r.expenseDate,
        amount: Number(r.amount) || 0,
        invoiceType: r.invoiceType,
        taxRate: Number(r.taxRate) || 0,
      })),
      policies,
    )
  }, [rows, policies])

  const selectedBudget = budgets.find((b) => b.id === budgetId) ?? null
  const selectedLoan = loans.find((l) => l.id === loanId) ?? null
  const parsedLoanOffset = loanId
    ? Math.max(0, roundMoney(Number(loanOffsetAmount) || 0))
    : 0
  const netPayout = roundMoney(evaluation.totalAmount - parsedLoanOffset)
  const budgetAfter = selectedBudget
    ? roundMoney(selectedBudget.availableAmount - evaluation.totalAmount)
    : null

  function updateRow(localId: string, patch: Partial<ExpenseItemFormRow>) {
    setDuplicateAlert('')
    setRows((prev) =>
      prev.map((r) => (r.localId === localId ? { ...r, ...patch } : r)),
    )
  }

  function removeRow(localId: string) {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.localId !== localId)))
  }

  async function handleAddApprovers() {
    const picked = await pickDooTaskUsers({
      selected: approvers.map((a) => a.userid),
      max: 5,
    })
    if (picked) {
      setApprovers(
        picked.map((u) => ({
          userid: u.userid,
          nickname: u.nickname,
          avatar: u.avatar || '',
        })),
      )
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length === 0) return
    setUploading(true)
    try {
      for (const file of files) {
        const res = await uploadInvoiceApi(file, activeEditing?.id)
        setAttachments((prev) => [...prev, res.file])
      }
      await showToast('success', `已上传 ${files.length} 份发票附件`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  async function handleSave(submitNow: boolean) {
    setDuplicateAlert('')
    if (!title.trim()) {
      await showToast('warning', '请填写报销事由')
      return
    }
    const validItems = rows.map((r) => ({
      category: r.category,
      expenseDate: r.expenseDate || todayIsoDate(),
      description: r.description.trim(),
      amount: Number(r.amount) || 0,
      invoiceType: r.invoiceType,
      taxRate: Number(r.taxRate) || 0,
      invoiceNo: r.invoiceNo.trim(),
    }))
    if (validItems.some((i) => i.amount <= 0)) {
      await showToast('warning', '请确保每条费用明细金额均大于 0')
      return
    }
    if (submitNow && approvers.length === 0) {
      await showToast('warning', '提交审批前请至少指定一位审批人')
      return
    }
    if (submitNow && evaluation.hasOverLimit && !overLimitReason.trim()) {
      await showToast(
        'warning',
        `存在超标费用（超标 ¥${evaluation.overLimitAmount.toFixed(2)}），请填写超标原因后再提交`,
      )
      return
    }

    setSaving(true)
    try {
      const payload = {
        title: title.trim(),
        department: department.trim(),
        budgetId: budgetId || null,
        projectId: selectedBudget?.projectId ?? null,
        projectName: selectedBudget?.projectName ?? '',
        currency: 'CNY',
        loanId: loanId || null,
        loanOffsetAmount: parsedLoanOffset,
        overLimitReason: overLimitReason.trim(),
        bankAccountName: bankAccountName.trim(),
        bankName: bankName.trim(),
        bankAccountNo: bankAccountNo.trim(),
        approvers,
        remark: remark.trim(),
        attachmentIds: attachments.map((a) => a.id),
        submitNow,
        items: validItems,
      }
      const res = activeEditing
        ? await updateClaimApi(activeEditing.id, payload)
        : await createClaimApi(payload)
      await showToast(
        'success',
        submitNow ? '报销单已提交审批' : '已保存为草稿',
      )
      onSaved(res.claim)
      onClose()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVOICE_DUPLICATE') {
        setDuplicateAlert(err.message)
      }
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (!rendered) return null

  return (
    <div className="fixed inset-0 z-[65] flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="ex-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="ex-drawer-panel relative z-10 flex h-full w-full max-w-3xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* Header */}
        <div className="ex-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] ex-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {activeEditing ? t('claimFormEditTitle') : t('claimFormNewTitle')}
          </h3>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 md:px-5">
          {duplicateAlert && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">发票号码查重拦截 (HTTP 409)</div>
                <div className="mt-0.5">{duplicateAlert}</div>
              </div>
            </div>
          )}

          {/* Basic Info */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldTitle')} *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="如：上海客户现场交付差旅费报销"
                className="ex-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldDepartment')}
              </label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="研发中心"
                className="ex-input"
              />
            </div>
          </div>

          {/* Budget Pool + Live Balance */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldBudget')}
              </label>
              <AppSelect
                value={budgetId}
                onValueChange={setBudgetId}
                options={[
                  { value: '', label: t('fieldBudgetNone') },
                  ...budgets.map((b) => ({
                    value: b.id,
                    label: `${b.name} (${b.periodLabel} · 余 ${formatMoney(b.availableAmount)})`,
                  })),
                ]}
              />
              {selectedBudget && (
                <div
                  className={`mt-1.5 flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] ${
                    budgetAfter !== null && budgetAfter < 0
                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      : selectedBudget.isWarning
                        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  <span>
                    当前可用 {formatMoney(selectedBudget.availableAmount)} / 总额{' '}
                    {formatMoney(selectedBudget.totalAmount)}
                  </span>
                  <strong className="tabular-nums">
                    {budgetAfter !== null && budgetAfter < 0
                      ? `超预算 ${formatMoney(-budgetAfter)}`
                      : `提交后余 ${formatMoney(budgetAfter ?? 0)}`}
                  </strong>
                </div>
              )}
            </div>

            {/* Advance Loan Offset */}
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldLoan')}
              </label>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <AppSelect
                    value={loanId}
                    onValueChange={(v) => {
                      setLoanId(v)
                      const l = loans.find((x) => x.id === v)
                      if (l) {
                        const suggested = Math.min(
                          l.remainingAmount,
                          evaluation.totalAmount > 0
                            ? evaluation.totalAmount
                            : l.remainingAmount,
                        )
                        setLoanOffsetAmount(String(roundMoney(suggested)))
                      } else {
                        setLoanOffsetAmount('')
                      }
                    }}
                    options={[
                      { value: '', label: t('fieldLoanNone') },
                      ...loans.map((l) => ({
                        value: l.id,
                        label: `${l.loanNo} ${l.title} (余 ${formatMoney(l.remainingAmount)})`,
                      })),
                    ]}
                  />
                </div>
                {loanId && (
                  <input
                    type="number"
                    min={0}
                    max={selectedLoan?.remainingAmount ?? undefined}
                    step="0.01"
                    value={loanOffsetAmount}
                    onChange={(e) => setLoanOffsetAmount(e.target.value)}
                    placeholder="冲抵金额"
                    className="ex-input w-28 shrink-0 tabular-nums"
                  />
                )}
              </div>
              {selectedLoan && (
                <div className="mt-1.5 flex items-center justify-between rounded-lg bg-[var(--info-soft)] px-2.5 py-1.5 text-[11px] text-[var(--info-text)]">
                  <span>借款未核销：{formatMoney(selectedLoan.remainingAmount)}</span>
                  <strong className="tabular-nums">
                    {netPayout > 0
                      ? `${t('companyPays')} ${formatMoney(netPayout)}`
                      : netPayout < 0
                        ? `${t('employeeRefunds')} ${formatMoney(-netPayout)}`
                        : t('exactOffset')}
                  </strong>
                </div>
              )}
            </div>
          </div>

          {/* Multi-line Expense Items */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text)]">
                  {t('fieldItems')}
                </span>
                {evaluation.hasOverLimit && (
                  <OverLimitBadge amount={evaluation.overLimitAmount} />
                )}
              </div>
              <button
                type="button"
                onClick={() => setRows((prev) => [...prev, createEmptyRow()])}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('addItemRow')}</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {rows.map((row, idx) => {
                const ev = evaluation.evaluated[idx]
                return (
                  <div
                    key={row.localId}
                    className={`rounded-xl border p-3 transition ${
                      ev?.isOverLimit
                        ? 'border-[var(--danger)]/40 bg-[var(--danger-soft)]/30'
                        : 'border-[var(--separator)] bg-[var(--block-2)]'
                    }`}
                  >
                    <div className="grid grid-cols-2 gap-2 md:grid-cols-12">
                      <div className="md:col-span-3">
                        <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                          费用科目
                        </label>
                        <AppSelect
                          value={row.category}
                          onValueChange={(v) =>
                            updateRow(row.localId, {
                              category: v as ExpenseCategory,
                            })
                          }
                          options={ALL_CATEGORIES.map((c) => ({
                            value: c,
                            label: t(`cat_${c}`),
                          }))}
                        />
                      </div>
                      <div className="min-w-0 md:col-span-3">
                        <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                          发生日期
                        </label>
                        <input
                          type="date"
                          value={row.expenseDate}
                          onChange={(e) =>
                            updateRow(row.localId, {
                              expenseDate: e.target.value,
                            })
                          }
                          className="ex-input"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                          含税金额 *
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={row.amount}
                          onChange={(e) =>
                            updateRow(row.localId, { amount: e.target.value })
                          }
                          placeholder="0.00"
                          className="ex-input tabular-nums"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                          发票类型
                        </label>
                        <AppSelect
                          value={row.invoiceType}
                          onValueChange={(v) =>
                            updateRow(row.localId, {
                              invoiceType: v as InvoiceType,
                              taxRate: v === 'none' ? '0' : row.taxRate,
                            })
                          }
                          options={[
                            { value: 'vat_special', label: t('inv_vat_special') },
                            { value: 'vat_normal', label: t('inv_vat_normal') },
                            { value: 'none', label: t('inv_none') },
                          ]}
                        />
                      </div>
                      <div className="col-span-2 flex items-end gap-1.5 md:col-span-2">
                        <div className="min-w-0 flex-1">
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            税率 (%)
                          </label>
                          <AppSelect
                            value={row.taxRate}
                            disabled={row.invoiceType === 'none'}
                            onValueChange={(v) =>
                              updateRow(row.localId, { taxRate: v })
                            }
                            options={TAX_RATE_PRESETS.map((r) => ({
                              value: r,
                              label: `${r}%`,
                            }))}
                          />
                        </div>
                        {rows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeRow(row.localId)}
                            className="inline-flex h-10 md:h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            title="删除明细行"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-12">
                      <div className="md:col-span-7">
                        <input
                          type="text"
                          value={row.description}
                          onChange={(e) =>
                            updateRow(row.localId, {
                              description: e.target.value,
                            })
                          }
                          placeholder="费用摘要说明（如：上海全季酒店住宿 1 晚）"
                          className="ex-input"
                        />
                      </div>
                      <div className="md:col-span-5">
                        <input
                          type="text"
                          value={row.invoiceNo}
                          onChange={(e) =>
                            updateRow(row.localId, {
                              invoiceNo: e.target.value,
                            })
                          }
                          placeholder="发票号码（全局唯一防重查重）"
                          className="ex-input font-mono"
                        />
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-2)]">
                      <div className="flex flex-wrap items-center gap-3 tabular-nums">
                        <span>不含税：{formatMoney(ev?.amountExclTax ?? 0)}</span>
                        <span>税额：{formatMoney(ev?.taxAmount ?? 0)}</span>
                        <span className="text-[var(--primary-text)]">
                          可抵扣进项税：{formatMoney(ev?.deductibleTax ?? 0)}
                        </span>
                      </div>
                      {ev?.isOverLimit && (
                        <span className="font-semibold text-[var(--danger-text)]">
                          触发红线（标准 ≤ ¥{ev.policyLimit}，超标 ¥
                          {ev.overLimitDelta.toFixed(2)}）
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Live Totals Bar */}
            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-[var(--fill)] p-3 text-xs sm:grid-cols-4">
              <div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('totalAmountLabel')}
                </div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                  {formatMoney(evaluation.totalAmount)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('exclTaxLabel')}
                </div>
                <div className="mt-0.5 font-semibold tabular-nums text-[var(--text)]">
                  {formatMoney(evaluation.netExclTax)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('deductibleTaxLabel')}
                </div>
                <div className="mt-0.5 font-semibold tabular-nums text-[var(--primary-text)]">
                  {formatMoney(evaluation.deductibleTax)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {netPayout < 0 ? t('employeeRefunds') : t('companyPays')}
                </div>
                <div
                  className={`mt-0.5 text-sm font-bold tabular-nums ${
                    netPayout < 0
                      ? 'text-[var(--danger-text)]'
                      : 'text-[var(--primary-text)]'
                  }`}
                >
                  {formatMoney(Math.abs(netPayout))}
                </div>
              </div>
            </div>
          </div>

          {/* Over-limit Soft Interception Reason */}
          {evaluation.hasOverLimit && (
            <div className="rounded-xl border border-[var(--danger)]/35 bg-[var(--danger-soft)]/40 p-3">
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--danger-text)]">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>
                  {t('fieldOverLimitReason')}（累计超标 ¥
                  {evaluation.overLimitAmount.toFixed(2)}）
                </span>
              </label>
              <textarea
                value={overLimitReason}
                onChange={(e) => setOverLimitReason(e.target.value)}
                placeholder="请说明本次费用超出公司标准的原因（如旺季酒店满房、紧急加班招待等），审批人将重点查看"
                className="ex-textarea min-h-[64px] bg-[var(--block)]"
              />
            </div>
          )}

          {/* Approvers + Bank Account */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text)]">
                  {t('fieldApprovers')} *
                </span>
                <button
                  type="button"
                  onClick={() => void handleAddApprovers()}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] ex-hover-block"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>{t('pickApprovers')}</span>
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {approvers.length === 0 ? (
                  <span className="text-xs text-[var(--text-3)]">
                    尚未选择审批人（支持按顺序多级串行审批）
                  </span>
                ) : (
                  approvers.map((ap, i) => (
                    <div
                      key={`${ap.userid}-${i}`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--block)] py-1 pr-2 pl-2.5 shadow-2xs"
                    >
                      <span className="text-[10px] font-semibold text-[var(--text-3)]">
                        #{i + 1}
                      </span>
                      <UserChip
                        userid={ap.userid}
                        name={ap.nickname}
                        avatar={ap.avatar}
                        size="xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setApprovers((prev) =>
                            prev.filter((_, idx) => idx !== i),
                          )
                        }
                        className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl bg-[var(--block-2)] p-3 space-y-2">
              <div className="text-xs font-semibold text-[var(--text)]">
                {t('fieldBankTitle')}
              </div>
              <div className="grid grid-cols-2 gap-2">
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

          {/* Attachments Upload */}
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text)]">
                {t('fieldAttachments')}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                multiple
                onChange={(e) => void handleFileSelect(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ex-hover-fill disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{uploading ? '上传中...' : t('uploadInvoice')}</span>
              </button>
            </div>
            {attachments.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {attachments.map((f) => (
                  <div
                    key={f.id}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--fill)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                  >
                    {f.isImage ? (
                      <ImageIcon className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 text-[var(--info-text)]" />
                    )}
                    <span className="max-w-[180px] truncate">{f.filename}</span>
                    <span className="text-[11px] text-[var(--text-3)]">
                      {formatFileSize(f.size)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) =>
                          prev.filter((x) => x.id !== f.id),
                        )
                      }
                      className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Remark */}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('fieldRemark')}
            </label>
            <textarea
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="可选补充说明"
              className="ex-textarea min-h-[58px]"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(16px+var(--safe-area-bottom))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] ex-hover-fill"
          >
            {t('actionCancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] ex-hover-fill disabled:opacity-50"
          >
            {t('actionSaveDraft')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(true)}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ex-hover-primary disabled:opacity-50"
          >
            {saving ? '提交中...' : t('actionSubmitNow')}
          </button>
        </div>
      </div>
    </div>
  )
}
