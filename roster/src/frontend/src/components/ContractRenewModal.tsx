import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { api } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { Employee } from '@/lib/types'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

function addYearsIso(base: string, years: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(base)
  if (!m) {
    const d = new Date()
    d.setFullYear(d.getFullYear() + years)
    return d.toISOString().slice(0, 10)
  }
  return `${Number(m[1]) + years}-${m[2]}-${m[3]}`
}

export function ContractRenewModal({
  employee,
  onClose,
  onRenewed,
}: {
  employee: Employee | null
  onClose: () => void
  onRenewed: () => void
}) {
  const { t } = useLocale()
  const open = Boolean(employee)
  const { rendered, state } = useAnimatedPresence(open, 180)
  const emp = useFrozenSnapshot(employee, open)

  const [contractType, setContractType] = useState('fixed_term')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open || !employee) return
    const today = new Date().toISOString().slice(0, 10)
    const nextStart =
      employee.contractEndDate && employee.contractEndDate >= today
        ? employee.contractEndDate
        : today
    setContractType(
      employee.contractCount >= 2 ? 'open_ended' : 'fixed_term',
    )
    setStartDate(nextStart)
    setEndDate(addYearsIso(nextStart, 3))
    setReason('')
  }, [open, employee])

  if (!rendered || !emp || typeof document === 'undefined') return null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!emp) return
    if (contractType !== 'open_ended' && !endDate) {
      await showToast('warning', t('fieldContractEnd'))
      return
    }
    setSubmitting(true)
    try {
      await api.renewContract(emp.id, {
        contractStartDate: startDate,
        contractEndDate: contractType === 'open_ended' ? '' : endDate,
        contractType,
        reason,
      })
      await showToast('success', t('renewSuccess'))
      onRenewed()
      onClose()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <div
      data-state={state}
      onClick={onClose}
      className="rs-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]"
    >
      <form
        role="dialog"
        aria-modal="true"
        data-state={state}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void handleSubmit(e)}
        className="rs-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--separator)] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] rs-hover-fill"
            aria-label={t('close')}
          >
            <X className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-semibold">
              {t('renewTitle')}
            </h3>
            <p className="truncate text-xs text-[var(--text-3)]">
              {emp.name} · {emp.employeeNo}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
          <p className="text-xs leading-relaxed text-[var(--text-2)]">
            {t('renewDesc')}
          </p>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldContractType')}
            </label>
            <AppSelect
              value={contractType}
              onValueChange={setContractType}
              options={[
                { value: 'fixed_term', label: t('contractFixedTerm') },
                { value: 'open_ended', label: t('contractOpenEnded') },
                { value: 'internship', label: t('contractInternship') },
                { value: 'labor_service', label: t('contractLaborService') },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldContractStart')}
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rs-input"
                required
              />
            </div>
            {contractType !== 'open_ended' && (
              <div className="min-w-0 space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldContractEnd')}
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="rs-input"
                  required
                />
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('renewReason')}
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('renewReasonPlaceholder')}
              className="rs-textarea"
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] rs-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white rs-hover-primary disabled:opacity-60"
          >
            {submitting ? t('saving') : t('confirm')}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
