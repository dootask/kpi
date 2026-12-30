import { useEffect, useRef, useState } from 'react'
import { Paperclip, Trash2, Upload, X } from 'lucide-react'
import { createPlanApi, updatePlanApi, uploadContractFile } from '@/lib/api'
import { AppSelect } from '@/components/AppSelect'
import { useBackLayer } from '@/lib/back-intercept'
import { todayIsoDate } from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  Contract,
  InvoiceStatus,
  PaymentPlan,
  UploadedFileRef,
} from '@/lib/types'

interface PlanFormModalProps {
  open: boolean
  mode: 'create' | 'edit' | 'record_payment'
  contractId: string
  plan?: PaymentPlan | null
  onClose: () => void
  onSaved: (contract: Contract) => void
}

export function PlanFormModal({
  open,
  mode,
  contractId,
  plan,
  onClose,
  onSaved,
}: PlanFormModalProps) {
  const { t } = useLocale()
  const { rendered, state: animState } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  // 退场期间冻结 mode / plan / contractId，防止关闭动画时标题或表单字段闪烁抖动
  const frozenModeRef = useRef(mode)
  const frozenPlanRef = useRef(plan)
  const frozenContractIdRef = useRef(contractId)
  if (open) {
    frozenModeRef.current = mode
    frozenPlanRef.current = plan
    frozenContractIdRef.current = contractId
  }
  const activeMode = open ? mode : frozenModeRef.current
  const activePlan = open ? plan : frozenPlanRef.current
  const activeContractId = open ? contractId : frozenContractIdRef.current

  const [stageName, setStageName] = useState('')
  const [plannedAmount, setPlannedAmount] = useState('')
  const [plannedDate, setPlannedDate] = useState('')
  const [status, setStatus] = useState<'pending' | 'paid'>('pending')
  const [actualDate, setActualDate] = useState('')
  const [actualAmount, setActualAmount] = useState('')
  const [invoiceStatus, setInvoiceStatus] = useState<InvoiceStatus>('unbilled')
  const [invoiceNo, setInvoiceNo] = useState('')
  const [notes, setNotes] = useState('')
  const [vouchers, setVouchers] = useState<Array<UploadedFileRef>>([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    const today = todayIsoDate()
    if (mode === 'create' || !plan) {
      setStageName('')
      setPlannedAmount('')
      setPlannedDate(today)
      setStatus('pending')
      setActualDate('')
      setActualAmount('')
      setInvoiceStatus('unbilled')
      setInvoiceNo('')
      setNotes('')
      setVouchers([])
    } else {
      setStageName(plan.stageName)
      setPlannedAmount(String(plan.plannedAmount))
      setPlannedDate(plan.plannedDate)
      const nextStatus = mode === 'record_payment' ? 'paid' : plan.status
      setStatus(nextStatus)
      setActualDate(plan.actualDate || (nextStatus === 'paid' ? today : ''))
      setActualAmount(
        plan.actualAmount !== null
          ? String(plan.actualAmount)
          : nextStatus === 'paid'
            ? String(plan.plannedAmount)
            : '',
      )
      setInvoiceStatus(plan.invoiceStatus)
      setInvoiceNo(plan.invoiceNo)
      setNotes(plan.notes)
      setVouchers(plan.voucherAttachments ?? [])
    }
  }, [open, mode, plan])

  if (!rendered) return null

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const uploaded = await uploadContractFile(file, activeContractId)
      setVouchers((prev) => [...prev, uploaded])
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!stageName.trim()) {
      await showToast('warning', t('stageName'))
      return
    }
    if (!plannedDate) {
      await showToast('warning', t('plannedDate'))
      return
    }
    setSaving(true)
    try {
      if (activeMode === 'create') {
        const res = await createPlanApi(activeContractId, {
          stageName: stageName.trim(),
          plannedAmount: Number(plannedAmount) || 0,
          plannedDate,
          invoiceStatus,
          invoiceNo: invoiceNo.trim(),
          notes: notes.trim(),
        })
        await showToast('success', t('savedSuccess'))
        onSaved(res.contract)
        onClose()
      } else if (activePlan) {
        const res = await updatePlanApi(activePlan.id, {
          stageName: stageName.trim(),
          plannedAmount: Number(plannedAmount) || 0,
          plannedDate,
          status,
          actualDate: status === 'paid' ? actualDate || todayIsoDate() : null,
          actualAmount:
            status === 'paid'
              ? Number(actualAmount || plannedAmount) || 0
              : null,
          invoiceStatus,
          invoiceNo: invoiceNo.trim(),
          voucherAttachments: vouchers,
          notes: notes.trim(),
        })
        await showToast('success', t('savedSuccess'))
        onSaved(res.contract)
        onClose()
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const title =
    activeMode === 'create'
      ? t('addPlan')
      : activeMode === 'record_payment'
        ? t('recordPayment')
        : t('editPlan')

  return (
    <div
      data-state={animState}
      className="ct-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      onClick={onClose}
    >
      <div
        role="dialog"
        data-state={animState}
        aria-modal="true"
        className="ct-modal-panel flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)] shadow-[var(--overlay-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5">
          <h3 className="text-base font-semibold text-[var(--text)]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] ct-hover-fill"
            aria-label={t('close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-5 py-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('stageName')} *
              </label>
              <input
                className="ct-input"
                value={stageName}
                onChange={(e) => setStageName(e.target.value)}
                placeholder={t('stageNamePlaceholder')}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('plannedAmount')} *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="ct-input"
                  value={plannedAmount}
                  onChange={(e) => setPlannedAmount(e.target.value)}
                  required
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('plannedDate')} *
                </label>
                <input
                  type="date"
                  className="ct-input"
                  value={plannedDate}
                  onChange={(e) => setPlannedDate(e.target.value)}
                  required
                />
              </div>
            </div>

            {activeMode !== 'create' && (
              <div className="rounded-xl bg-[var(--block-2)] p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text)]">
                    {t('markPaid')}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={status === 'paid'}
                    onClick={() => {
                      const next = status === 'paid' ? 'pending' : 'paid'
                      setStatus(next)
                      if (next === 'paid') {
                        if (!actualDate) setActualDate(todayIsoDate())
                        if (!actualAmount) setActualAmount(plannedAmount)
                      }
                    }}
                    className="ct-switch"
                  />
                </div>

                {status === 'paid' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                        {t('actualAmount')}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="ct-input"
                        value={actualAmount}
                        onChange={(e) => setActualAmount(e.target.value)}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                        {t('actualDate')}
                      </label>
                      <input
                        type="date"
                        className="ct-input"
                        value={actualDate}
                        onChange={(e) => setActualDate(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('invoiceStatus')}
                </label>
                <AppSelect
                  variant="field"
                  value={invoiceStatus}
                  onValueChange={(v) => setInvoiceStatus(v as InvoiceStatus)}
                  options={[
                    { value: 'unbilled', label: t('invoice_unbilled') },
                    { value: 'billed', label: t('invoice_billed') },
                    {
                      value: 'not_required',
                      label: t('invoice_not_required'),
                    },
                  ]}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('invoiceNo')}
                </label>
                <input
                  className="ct-input"
                  value={invoiceNo}
                  onChange={(e) => setInvoiceNo(e.target.value)}
                  placeholder="FP-2026-..."
                />
              </div>
            </div>

            {activeMode !== 'create' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('voucherAttachments')}
                </label>
                <div className="space-y-2">
                  {vouchers.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between rounded-lg bg-[var(--fill)] px-3 py-1.5 text-xs"
                    >
                      <span className="flex items-center gap-1.5 truncate text-[var(--text)]">
                        <Paperclip className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                        <span className="truncate">{f.name}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setVouchers((prev) =>
                            prev.filter((item) => item.id !== f.id),
                          )
                        }
                        className="ml-2 text-[var(--text-3)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <label className="inline-flex h-9 md:h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ct-hover-fill">
                    <Upload className="h-3.5 w-3.5 shrink-0" />
                    <span>{uploading ? t('uploading') : t('uploadFile')}</span>
                    <input
                      type="file"
                      className="hidden"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx"
                      disabled={uploading}
                      onChange={handleFileUpload}
                    />
                  </label>
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldNotes')}
              </label>
              <textarea
                className="ct-textarea"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] ct-hover-fill"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving || uploading}
              className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white ct-hover-primary disabled:opacity-60"
            >
              {saving ? t('saving') : t('save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
