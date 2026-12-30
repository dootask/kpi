import { useEffect, useMemo, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CustomFieldDef, Employee } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface SelfFormState {
  phone: string
  email: string
  workLocation: string
  birthday: string
  education: string
  school: string
  major: string
  idCardNo: string
  emergencyContactName: string
  emergencyContactRelation: string
  emergencyContactPhone: string
  customFields: Record<string, string>
  reason: string
}

function buildInitial(
  emp: Employee | null,
  customFields: Array<CustomFieldDef>,
): SelfFormState {
  const cf: Record<string, string> = {}
  for (const f of customFields) {
    cf[f.fieldKey] = emp?.customFields?.[f.fieldKey] ?? ''
  }
  return {
    phone: emp?.phone ?? '',
    email: emp?.email ?? '',
    workLocation: emp?.workLocation ?? '',
    birthday: emp?.birthday ?? '',
    education: emp?.education ?? '',
    school: emp?.school ?? '',
    major: emp?.major ?? '',
    idCardNo: emp?.idCardNo ?? '',
    emergencyContactName: emp?.emergencyContactName ?? '',
    emergencyContactRelation: emp?.emergencyContactRelation ?? '',
    emergencyContactPhone: emp?.emergencyContactPhone ?? '',
    customFields: cf,
    reason: '',
  }
}

export function SelfServiceChangeDrawer({
  open,
  employee,
  customFields,
  onOpenChange,
  onSubmitted,
}: {
  open: boolean
  employee: Employee | null
  customFields: Array<CustomFieldDef>
  onOpenChange: (open: boolean) => void
  onSubmitted: () => void
}) {
  const { t } = useLocale()
  const displayEmp = useFrozenSnapshot(employee, open)
  const [form, setForm] = useState<SelfFormState>(() =>
    buildInitial(employee, customFields),
  )
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setForm(buildInitial(employee, customFields))
  }, [open, employee, customFields])

  const diffChanges = useMemo(() => {
    if (!displayEmp) return {}
    const out: Record<string, string> = {}
    const pairs: Array<[keyof SelfFormState, string]> = [
      ['phone', displayEmp.phone ?? ''],
      ['email', displayEmp.email ?? ''],
      ['workLocation', displayEmp.workLocation ?? ''],
      ['birthday', displayEmp.birthday ?? ''],
      ['education', displayEmp.education ?? ''],
      ['school', displayEmp.school ?? ''],
      ['major', displayEmp.major ?? ''],
      ['idCardNo', displayEmp.idCardNo ?? ''],
      ['emergencyContactName', displayEmp.emergencyContactName ?? ''],
      ['emergencyContactRelation', displayEmp.emergencyContactRelation ?? ''],
      ['emergencyContactPhone', displayEmp.emergencyContactPhone ?? ''],
    ]
    for (const [k, orig] of pairs) {
      const next = String(form[k] ?? '').trim()
      if (next !== orig.trim()) {
        out[k] = next
      }
    }
    for (const cf of customFields) {
      const orig = (displayEmp.customFields?.[cf.fieldKey] ?? '').trim()
      const next = (form.customFields[cf.fieldKey] ?? '').trim()
      if (next !== orig) {
        out[`cf:${cf.fieldKey}`] = next
      }
    }
    return out
  }, [displayEmp, form, customFields])

  const changeCount = Object.keys(diffChanges).length

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!displayEmp) return
    if (changeCount === 0) {
      await showToast('warning', t('selfServiceNoChanges'))
      return
    }
    setSubmitting(true)
    try {
      await api.createProfileChangeRequest({
        employeeId: displayEmp.id,
        changes: diffChanges,
        reason: form.reason.trim(),
      })
      await showToast('success', t('selfServiceSubmitted'))
      onSubmitted()
      onOpenChange(false)
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('selfServiceTitle')}
      description={
        displayEmp
          ? `${displayEmp.name} · ${displayEmp.employeeNo} · ${t('selfServiceDesc')}`
          : t('selfServiceDesc')
      }
      sizeClassName="md:max-w-[560px]"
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
            form="roster-self-change-form"
            disabled={submitting || changeCount === 0}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white rs-hover-primary disabled:opacity-50"
          >
            {submitting
              ? t('saving')
              : t('selfServiceSubmit', { count: changeCount })}
          </button>
        </>
      }
    >
      <form
        id="roster-self-change-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-5"
      >
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            {t('secPersonal')}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldPhone')}
              </label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) =>
                  setForm((p) => ({ ...p, phone: e.target.value }))
                }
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
                onChange={(e) =>
                  setForm((p) => ({ ...p, email: e.target.value }))
                }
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
                onChange={(e) =>
                  setForm((p) => ({ ...p, workLocation: e.target.value }))
                }
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldEducation')}
              </label>
              <AppSelect
                value={form.education}
                onValueChange={(v) => setForm((p) => ({ ...p, education: v }))}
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
                {t('fieldIdCardNo')}
              </label>
              <input
                type="text"
                value={form.idCardNo}
                onChange={(e) =>
                  setForm((p) => ({ ...p, idCardNo: e.target.value }))
                }
                className="rs-input font-mono"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldSchool')}
              </label>
              <input
                type="text"
                value={form.school}
                onChange={(e) =>
                  setForm((p) => ({ ...p, school: e.target.value }))
                }
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldMajor')}
              </label>
              <input
                type="text"
                value={form.major}
                onChange={(e) =>
                  setForm((p) => ({ ...p, major: e.target.value }))
                }
                className="rs-input"
              />
            </div>
          </div>
        </section>

        <div className="border-t border-[var(--separator)]" />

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
                  setForm((p) => ({
                    ...p,
                    emergencyContactName: e.target.value,
                  }))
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
                  setForm((p) => ({
                    ...p,
                    emergencyContactRelation: e.target.value,
                  }))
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
                  setForm((p) => ({
                    ...p,
                    emergencyContactPhone: e.target.value,
                  }))
                }
                className="rs-input"
              />
            </div>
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

        <div className="border-t border-[var(--separator)]" />

        <div className="space-y-1">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('selfServiceReason')}
          </label>
          <textarea
            rows={2}
            value={form.reason}
            onChange={(e) =>
              setForm((p) => ({ ...p, reason: e.target.value }))
            }
            placeholder={t('selfServiceReasonPlaceholder')}
            className="rs-textarea"
          />
        </div>
      </form>
    </Drawer>
  )
}
