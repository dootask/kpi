import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { DepartmentLite, Employee } from '@/lib/types'

export function MovementFormDrawer({
  open,
  employees,
  departments,
  preselectedEmployeeId,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  employees: Array<Employee>
  departments: Array<DepartmentLite>
  preselectedEmployeeId?: string | null
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}) {
  const { t } = useLocale()
  const [employeeId, setEmployeeId] = useState('')
  const [movementType, setMovementType] = useState('promotion')
  const [effectiveDate, setEffectiveDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  )
  const [afterDepartment, setAfterDepartment] = useState('')
  const [afterPosition, setAfterPosition] = useState('')
  const [afterLevel, setAfterLevel] = useState('')
  const [afterStatus, setAfterStatus] = useState('active')
  const [afterSalary, setAfterSalary] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  const selectedEmp = employees.find((e) => e.id === employeeId) ?? null

  useEffect(() => {
    if (!open) return
    const targetId = preselectedEmployeeId || employees[0]?.id || ''
    setEmployeeId(targetId)
    setMovementType('promotion')
    setEffectiveDate(new Date().toISOString().slice(0, 10))
    setReason('')
    setAfterSalary('')
    const emp = employees.find((e) => e.id === targetId)
    if (emp) {
      setAfterDepartment(emp.departmentName)
      setAfterPosition(emp.position)
      setAfterLevel(emp.jobLevel)
      setAfterStatus(emp.status)
    }
  }, [open, preselectedEmployeeId, employees])

  function handleSelectEmployee(nextId: string) {
    setEmployeeId(nextId)
    const emp = employees.find((e) => e.id === nextId)
    if (emp) {
      setAfterDepartment(emp.departmentName)
      setAfterPosition(emp.position)
      setAfterLevel(emp.jobLevel)
      setAfterStatus(emp.status)
    }
  }

  function handleSelectType(nextType: string) {
    setMovementType(nextType)
    if (nextType === 'regularization' || nextType === 'rehire') {
      setAfterStatus('active')
    } else if (nextType === 'resignation') {
      setAfterStatus('resigned')
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!employeeId) {
      await showToast('warning', t('selectEmployee'))
      return
    }
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        employeeId,
        movementType,
        effectiveDate,
        afterDepartment: afterDepartment.trim(),
        afterPosition: afterPosition.trim(),
        afterLevel: afterLevel.trim(),
        afterStatus,
        reason: reason.trim(),
      }
      if (afterSalary.trim() !== '') {
        payload.afterSalary = Number(afterSalary)
      }
      await api.createMovement(payload)
      await showToast('success', t('saveSuccess'))
      onCreated()
      onOpenChange(false)
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setSaving(false)
    }
  }

  const deptNames = Array.from(
    new Set([...departments.map((d) => d.name), afterDepartment].filter(Boolean)),
  )

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('createMovementTitle')}
      description={
        selectedEmp
          ? `${selectedEmp.name} · ${selectedEmp.departmentName} · ${selectedEmp.position}`
          : undefined
      }
      sizeClassName="md:max-w-[540px]"
      zIndexClassName="z-[55]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] rs-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="roster-movement-form"
            disabled={saving}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white rs-hover-primary disabled:opacity-60"
          >
            {saving ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form
        id="roster-movement-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4"
      >
        <p className="rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--primary-text)]">
          {t('movementSyncTip')}
        </p>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('selectEmployee')} *
          </label>
          <AppSelect
            value={employeeId}
            onValueChange={handleSelectEmployee}
            placeholder={t('selectEmployee')}
            options={employees.map((e) => ({
              value: e.id,
              label: `${e.name} (${e.employeeNo} · ${e.departmentName || '-'})`,
            }))}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('colMovementType')} *
            </label>
            <AppSelect
              value={movementType}
              onValueChange={handleSelectType}
              options={[
                { value: 'regularization', label: t('movRegularization') },
                { value: 'transfer', label: t('movTransfer') },
                { value: 'promotion', label: t('movPromotion') },
                { value: 'salary_adjust', label: t('movSalaryAdjust') },
                { value: 'contract_renew', label: t('movContractRenew') },
                { value: 'resignation', label: t('movResignation') },
                { value: 'rehire', label: t('movRehire') },
              ]}
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('colEffectiveDate')} *
            </label>
            <input
              type="date"
              required
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="rs-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('afterDepartment')}
            </label>
            <input
              type="text"
              list="roster-mov-dept-list"
              value={afterDepartment}
              onChange={(e) => setAfterDepartment(e.target.value)}
              className="rs-input"
            />
            <datalist id="roster-mov-dept-list">
              {deptNames.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </div>
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('afterPosition')}
            </label>
            <input
              type="text"
              value={afterPosition}
              onChange={(e) => setAfterPosition(e.target.value)}
              className="rs-input"
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('afterLevel')}
            </label>
            <input
              type="text"
              value={afterLevel}
              onChange={(e) => setAfterLevel(e.target.value)}
              className="rs-input"
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('afterStatus')}
            </label>
            <AppSelect
              value={afterStatus}
              onValueChange={setAfterStatus}
              options={[
                { value: 'active', label: t('statusActive') },
                { value: 'probation', label: t('statusProbation') },
                { value: 'resigning', label: t('statusResigning') },
                { value: 'resigned', label: t('statusResigned') },
              ]}
            />
          </div>
          <div className="min-w-0 space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('afterSalary')}
            </label>
            <input
              type="number"
              min="0"
              step="100"
              value={afterSalary}
              onChange={(e) => setAfterSalary(e.target.value)}
              placeholder={
                selectedEmp?.monthlySalary
                  ? `${t('beforeLabel')}: ¥${selectedEmp.monthlySalary.toLocaleString()}`
                  : ''
              }
              className="rs-input tabular-nums"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('colReason')}
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('movementReasonPlaceholder')}
            className="rs-textarea"
          />
        </div>
      </form>
    </Drawer>
  )
}
