import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { UserPickerField } from '@/components/UserAvatar'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CustomFieldDef, DepartmentLite, Employee } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface EmployeeFormState {
  employeeNo: string
  name: string
  englishName: string
  gender: string
  phone: string
  email: string
  departmentName: string
  position: string
  jobLevel: string
  managerId: string
  managerUserid: number
  managerName: string
  employmentType: string
  status: string
  hireDate: string
  probationEndDate: string
  regularDate: string
  resignDate: string
  contractType: string
  contractStartDate: string
  contractEndDate: string
  birthday: string
  education: string
  school: string
  major: string
  idCardNo: string
  workLocation: string
  monthlySalary: string
  emergencyContactName: string
  emergencyContactRelation: string
  emergencyContactPhone: string
  customFields: Record<string, string>
  notes: string
}

function emptyForm(customFields: Array<CustomFieldDef> = []): EmployeeFormState {
  const today = new Date().toISOString().slice(0, 10)
  const end = new Date()
  end.setFullYear(end.getFullYear() + 3)
  const cf: Record<string, string> = {}
  for (const f of customFields) cf[f.fieldKey] = ''
  return {
    employeeNo: '',
    name: '',
    englishName: '',
    gender: 'unknown',
    phone: '',
    email: '',
    departmentName: '',
    position: '',
    jobLevel: '',
    managerId: '',
    managerUserid: 0,
    managerName: '',
    employmentType: 'full_time',
    status: 'active',
    hireDate: today,
    probationEndDate: '',
    regularDate: '',
    resignDate: '',
    contractType: 'fixed_term',
    contractStartDate: today,
    contractEndDate: end.toISOString().slice(0, 10),
    birthday: '',
    education: 'bachelor',
    school: '',
    major: '',
    idCardNo: '',
    workLocation: '',
    monthlySalary: '',
    emergencyContactName: '',
    emergencyContactRelation: '',
    emergencyContactPhone: '',
    customFields: cf,
    notes: '',
  }
}

function formFromEmployee(
  emp: Employee,
  customFields: Array<CustomFieldDef> = [],
): EmployeeFormState {
  const cf: Record<string, string> = {}
  for (const f of customFields) {
    cf[f.fieldKey] = emp.customFields?.[f.fieldKey] ?? ''
  }
  return {
    employeeNo: emp.employeeNo,
    name: emp.name,
    englishName: emp.englishName,
    gender: emp.gender || 'unknown',
    phone: emp.phone,
    email: emp.email,
    departmentName: emp.departmentName,
    position: emp.position,
    jobLevel: emp.jobLevel,
    managerId: emp.managerId || '',
    managerUserid: emp.managerUserid,
    managerName: emp.managerName,
    employmentType: emp.employmentType,
    status: emp.status,
    hireDate: emp.hireDate,
    probationEndDate: emp.probationEndDate || '',
    regularDate: emp.regularDate,
    resignDate: emp.resignDate,
    contractType: emp.contractType || 'fixed_term',
    contractStartDate: emp.contractStartDate,
    contractEndDate: emp.contractEndDate,
    birthday: emp.birthday,
    education: emp.education || 'bachelor',
    school: emp.school,
    major: emp.major,
    idCardNo: emp.idCardNo,
    workLocation: emp.workLocation,
    monthlySalary:
      emp.monthlySalary != null && emp.monthlySalary > 0
        ? String(emp.monthlySalary)
        : '',
    emergencyContactName: emp.emergencyContactName,
    emergencyContactRelation: emp.emergencyContactRelation,
    emergencyContactPhone: emp.emergencyContactPhone,
    customFields: cf,
    notes: emp.notes,
  }
}

export function EmployeeFormDrawer({
  open,
  employee,
  employees = [],
  departments,
  customFields = [],
  onOpenChange,
  onSaved,
}: {
  open: boolean
  employee: Employee | null
  employees?: Array<Employee>
  departments: Array<DepartmentLite>
  customFields?: Array<CustomFieldDef>
  onOpenChange: (open: boolean) => void
  onSaved: (saved: Employee) => void
}) {
  const { t } = useLocale()
  const displayEmp = useFrozenSnapshot(employee, open)
  const isEdit = Boolean(displayEmp)

  const [form, setForm] = useState<EmployeeFormState>(() =>
    emptyForm(customFields),
  )
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (employee) {
      setForm(formFromEmployee(employee, customFields))
    } else {
      setForm(emptyForm(customFields))
    }
  }, [open, employee, customFields])

  const setField = <K extends keyof EmployeeFormState>(
    key: K,
    val: EmployeeFormState[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: val }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) {
      await showToast('warning', t('fieldName'))
      return
    }
    setSaving(true)
    try {
      const payload = {
        employeeNo: form.employeeNo.trim(),
        name: form.name.trim(),
        englishName: form.englishName.trim(),
        gender: form.gender,
        phone: form.phone.trim(),
        email: form.email.trim(),
        departmentName: form.departmentName.trim(),
        position: form.position.trim(),
        jobLevel: form.jobLevel.trim(),
        managerId: form.managerId,
        managerUserid: form.managerUserid,
        managerName: form.managerName.trim(),
        employmentType: form.employmentType,
        status: form.status,
        hireDate: form.hireDate,
        probationEndDate: form.probationEndDate,
        regularDate: form.regularDate,
        resignDate: form.resignDate,
        contractType: form.contractType,
        contractStartDate: form.contractStartDate,
        contractEndDate:
          form.contractType === 'open_ended' ? '' : form.contractEndDate,
        birthday: form.birthday,
        education: form.education,
        school: form.school.trim(),
        major: form.major.trim(),
        idCardNo: form.idCardNo.trim(),
        workLocation: form.workLocation.trim(),
        monthlySalary: Number(form.monthlySalary) || 0,
        emergencyContactName: form.emergencyContactName.trim(),
        emergencyContactRelation: form.emergencyContactRelation.trim(),
        emergencyContactPhone: form.emergencyContactPhone.trim(),
        customFields: form.customFields,
        notes: form.notes.trim(),
      }
      const res =
        isEdit && displayEmp
          ? await api.updateEmployee(displayEmp.id, payload)
          : await api.createEmployee(payload)
      await showToast('success', t('saveSuccess'))
      onSaved(res.employee)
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
    new Set(
      [...departments.map((d) => d.name), form.departmentName].filter(Boolean),
    ),
  )

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('editEmployeeTitle') : t('createEmployeeTitle')}
      description={
        isEdit && displayEmp
          ? `${displayEmp.name} · ${displayEmp.employeeNo}`
          : undefined
      }
      sizeClassName="md:max-w-[600px]"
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
            form="roster-employee-form"
            disabled={saving}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white rs-hover-primary disabled:opacity-60"
          >
            {saving ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form
        id="roster-employee-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-6"
      >
        {/* Section 1: Identity & Organization */}
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            {t('secIdentity')}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldName')} *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setField('name', e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldEmployeeNo')}
              </label>
              <input
                type="text"
                value={form.employeeNo}
                onChange={(e) => setField('employeeNo', e.target.value)}
                placeholder="EMP-2026-001"
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldEnglishName')}
              </label>
              <input
                type="text"
                value={form.englishName}
                onChange={(e) => setField('englishName', e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldGender')}
              </label>
              <AppSelect
                value={form.gender}
                onValueChange={(v) => setField('gender', v)}
                options={[
                  { value: 'male', label: t('genderMale') },
                  { value: 'female', label: t('genderFemale') },
                  { value: 'other', label: t('genderOther') },
                  { value: 'unknown', label: t('genderUnknown') },
                ]}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldDepartment')}
              </label>
              <input
                type="text"
                list="roster-dept-datalist"
                value={form.departmentName}
                onChange={(e) => setField('departmentName', e.target.value)}
                className="rs-input"
              />
              <datalist id="roster-dept-datalist">
                {deptNames.map((dn) => (
                  <option key={dn} value={dn} />
                ))}
              </datalist>
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldPosition')}
              </label>
              <input
                type="text"
                value={form.position}
                onChange={(e) => setField('position', e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldJobLevel')}
              </label>
              <input
                type="text"
                value={form.jobLevel}
                onChange={(e) => setField('jobLevel', e.target.value)}
                placeholder="P6 / P7 / M2"
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldManagerSelect')}
              </label>
              <AppSelect
                value={form.managerId}
                onValueChange={(v) => {
                  const chosen = employees.find((item) => item.id === v)
                  setField('managerId', v)
                  if (chosen) {
                    setField('managerName', chosen.name)
                    setField('managerUserid', chosen.userid)
                  } else {
                    setField('managerName', '')
                    setField('managerUserid', 0)
                  }
                }}
                options={[
                  { value: '', label: t('noManagerRoot') },
                  ...employees
                    .filter(
                      (item) =>
                        item.status !== 'resigned' &&
                        item.id !== displayEmp?.id,
                    )
                    .map((item) => ({
                      value: item.id,
                      label: `${item.name}${item.position ? ` · ${item.position}` : ''}`,
                    })),
                ]}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldManager')}
              </label>
              <UserPickerField
                userid={form.managerUserid}
                name={form.managerName}
                onChange={(next) => {
                  setField('managerUserid', next.userid)
                  setField('managerName', next.name)
                }}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldPhone')}
              </label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setField('phone', e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldEmail')}
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setField('email', e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1 sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldWorkLocation')}
              </label>
              <input
                type="text"
                value={form.workLocation}
                onChange={(e) => setField('workLocation', e.target.value)}
                className="rs-input"
              />
            </div>
          </div>
        </section>

        <div className="border-t border-[var(--separator)]" />

        {/* Section 2: Employment & Contract */}
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            {t('secEmployment')}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldStatus')}
              </label>
              <AppSelect
                value={form.status}
                onValueChange={(v) => setField('status', v)}
                options={[
                  { value: 'active', label: t('statusActive') },
                  { value: 'probation', label: t('statusProbation') },
                  { value: 'resigning', label: t('statusResigning') },
                  { value: 'resigned', label: t('statusResigned') },
                ]}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldEmploymentType')}
              </label>
              <AppSelect
                value={form.employmentType}
                onValueChange={(v) => setField('employmentType', v)}
                options={[
                  { value: 'full_time', label: t('empFullTime') },
                  { value: 'probation', label: t('empProbation') },
                  { value: 'intern', label: t('empIntern') },
                  { value: 'part_time', label: t('empPartTime') },
                  { value: 'outsource', label: t('empOutsource') },
                ]}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldHireDate')}
              </label>
              <input
                type="date"
                value={form.hireDate}
                onChange={(e) => setField('hireDate', e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldProbationEnd')}
              </label>
              <input
                type="date"
                value={form.probationEndDate}
                onChange={(e) => setField('probationEndDate', e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldRegularDate')}
              </label>
              <input
                type="date"
                value={form.regularDate}
                onChange={(e) => setField('regularDate', e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldContractType')}
              </label>
              <AppSelect
                value={form.contractType}
                onValueChange={(v) => setField('contractType', v)}
                options={[
                  { value: 'fixed_term', label: t('contractFixedTerm') },
                  { value: 'open_ended', label: t('contractOpenEnded') },
                  { value: 'internship', label: t('contractInternship') },
                  { value: 'labor_service', label: t('contractLaborService') },
                ]}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldMonthlySalary')}
              </label>
              <input
                type="number"
                min="0"
                step="100"
                value={form.monthlySalary}
                onChange={(e) => setField('monthlySalary', e.target.value)}
                className="rs-input tabular-nums"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldContractStart')}
              </label>
              <input
                type="date"
                value={form.contractStartDate}
                onChange={(e) => setField('contractStartDate', e.target.value)}
                className="rs-input"
              />
            </div>
            {form.contractType !== 'open_ended' && (
              <div className="min-w-0 space-y-1">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldContractEnd')}
                </label>
                <input
                  type="date"
                  value={form.contractEndDate}
                  onChange={(e) => setField('contractEndDate', e.target.value)}
                  className="rs-input"
                />
              </div>
            )}
            {(form.status === 'resigning' || form.status === 'resigned') && (
              <div className="min-w-0 space-y-1">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldResignDate')}
                </label>
                <input
                  type="date"
                  value={form.resignDate}
                  onChange={(e) => setField('resignDate', e.target.value)}
                  className="rs-input"
                />
              </div>
            )}
          </div>
        </section>

        <div className="border-t border-[var(--separator)]" />

        {/* Section 3: Personal & Credentials */}
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            {t('secPersonal')}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldBirthday')}
              </label>
              <input
                type="date"
                value={form.birthday}
                onChange={(e) => setField('birthday', e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldIdCardNo')}
              </label>
              <input
                type="text"
                value={form.idCardNo}
                onChange={(e) => setField('idCardNo', e.target.value)}
                className="rs-input font-mono"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldEducation')}
              </label>
              <AppSelect
                value={form.education}
                onValueChange={(v) => setField('education', v)}
                options={[
                  { value: 'doctor', label: t('eduDoctor') },
                  { value: 'master', label: t('eduMaster') },
                  { value: 'bachelor', label: t('eduBachelor') },
                  { value: 'college', label: t('eduCollege') },
                  { value: 'high_school', label: t('eduHighSchool') },
                  { value: 'other', label: t('eduOther') },
                ]}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldSchool')}
              </label>
              <input
                type="text"
                value={form.school}
                onChange={(e) => setField('school', e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1 sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldMajor')}
              </label>
              <input
                type="text"
                value={form.major}
                onChange={(e) => setField('major', e.target.value)}
                className="rs-input"
              />
            </div>
          </div>
        </section>

        <div className="border-t border-[var(--separator)]" />

        {/* Section 4: Emergency Contact & Notes */}
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            {t('secEmergency')}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldEmergencyName')}
              </label>
              <input
                type="text"
                value={form.emergencyContactName}
                onChange={(e) =>
                  setField('emergencyContactName', e.target.value)
                }
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldEmergencyRelation')}
              </label>
              <input
                type="text"
                value={form.emergencyContactRelation}
                onChange={(e) =>
                  setField('emergencyContactRelation', e.target.value)
                }
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldEmergencyPhone')}
              </label>
              <input
                type="tel"
                value={form.emergencyContactPhone}
                onChange={(e) =>
                  setField('emergencyContactPhone', e.target.value)
                }
                className="rs-input"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldNotes')}
            </label>
            <textarea
              value={form.notes}
              onChange={(e) => setField('notes', e.target.value)}
              className="rs-textarea"
            />
          </div>
        </section>

        {customFields.length > 0 && (
          <>
            <div className="border-t border-[var(--separator)]" />
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                {t('secCustomFields')}
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {customFields.map((cf) => (
                  <div key={cf.id} className="min-w-0 space-y-1">
                    <label className="block text-xs font-medium text-[var(--text-2)]">
                      {cf.label}
                      {cf.required ? ' *' : ''}
                    </label>
                    {cf.fieldType === 'select' && cf.options.length > 0 ? (
                      <AppSelect
                        value={form.customFields[cf.fieldKey] ?? ''}
                        onValueChange={(v) =>
                          setForm((p) => ({
                            ...p,
                            customFields: {
                              ...p.customFields,
                              [cf.fieldKey]: v,
                            },
                          }))
                        }
                        options={cf.options.map((opt) => ({
                          value: opt,
                          label: opt,
                        }))}
                      />
                    ) : (
                      <input
                        type={
                          cf.fieldType === 'number'
                            ? 'number'
                            : cf.fieldType === 'date'
                              ? 'date'
                              : 'text'
                        }
                        required={cf.required}
                        value={form.customFields[cf.fieldKey] ?? ''}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            customFields: {
                              ...p.customFields,
                              [cf.fieldKey]: e.target.value,
                            },
                          }))
                        }
                        className="rs-input"
                      />
                    )}
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </form>
    </Drawer>
  )
}
