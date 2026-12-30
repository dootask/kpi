import { useEffect, useState } from 'react'
import { ShieldCheck, ShieldOff, UserPlus } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import { clinicApi, ApiError } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatClinicDateTime, useT } from '@/lib/i18n'
import type { Consent, CurrentUser, Patient } from '@/lib/types'

export interface PatientDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  patients: Patient[]
  user: CurrentUser | null
  onChanged: () => void
  initialMode?: 'create' | 'consents'
  initialPatientId?: string | null
}

export default function PatientDrawer({
  open,
  onOpenChange,
  patients,
  user,
  onChanged,
  initialMode = 'create',
  initialPatientId = null,
}: PatientDrawerProps) {
  const { t, locale } = useT()
  const [mode, setMode] = useState<'create' | 'consents'>(initialMode)

  // Create patient form
  const [fullName, setFullName] = useState('')
  const [gender, setGender] = useState('female')
  const [birthDate, setBirthDate] = useState('')
  const [phone, setPhone] = useState('')
  const [allergy, setAllergy] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Consent inspection
  const [selectedPatientId, setSelectedPatientId] = useState('')
  const [consents, setConsents] = useState<Consent[]>([])
  const [loadingConsents, setLoadingConsents] = useState(false)

  useEffect(() => {
    if (!open) return
    setMode(initialMode)
    if (initialPatientId) {
      setSelectedPatientId(initialPatientId)
    }
  }, [open, initialMode, initialPatientId])

  useEffect(() => {
    if (!open) return
    if (!selectedPatientId && patients.length > 0) {
      setSelectedPatientId(patients[0].id)
    }
  }, [open, patients, selectedPatientId])

  useEffect(() => {
    if (!open || mode !== 'consents' || !selectedPatientId) return
    let cancelled = false
    setLoadingConsents(true)
    clinicApi
      .listConsents(selectedPatientId)
      .then((res) => {
        if (!cancelled) setConsents(res.items || [])
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingConsents(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, mode, selectedPatientId])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!fullName.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写患者姓名' : 'Full name is required')
      return
    }
    setSubmitting(true)
    try {
      const created = await clinicApi.createPatient({
        full_name: fullName.trim(),
        gender,
        birth_date: birthDate,
        phone: phone.trim(),
        allergy_summary: allergy.trim(),
      })
      void showToast(
        'success',
        locale === 'zh'
          ? `患者建档成功：${created.patient_code}`
          : `Patient registered: ${created.patient_code}`,
      )
      setFullName('')
      setPhone('')
      setAllergy('')
      setSelectedPatientId(created.id)
      onChanged()
      setMode('consents')
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleRevoke = async (c: Consent) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认撤回患者知情同意？' : 'Revoke Patient Consent?',
      content:
        locale === 'zh'
          ? '撤回后，关联的附件下载、复诊提醒或脱敏导出将立即受阻并写入审计日志。'
          : 'Revoking consent immediately blocks related attachment downloads, reminders, or exports.',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await clinicApi.revokeConsent(
        c.id,
        locale === 'zh' ? '患者本人申请撤回授权' : 'Revoked upon patient request',
      )
      void showToast('success', locale === 'zh' ? '已撤回该项知情同意' : 'Consent revoked')
      const res = await clinicApi.listConsents(selectedPatientId)
      setConsents(res.items || [])
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const handleGrant = async (c: Consent) => {
    try {
      await clinicApi.grantConsent(selectedPatientId, c.consent_type, c.scope_desc)
      void showToast('success', locale === 'zh' ? '已重新授予知情同意' : 'Consent granted')
      const res = await clinicApi.listConsents(selectedPatientId)
      setConsents(res.items || [])
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('newPatient')}
      description={
        locale === 'zh'
          ? '建立患者主档并管理诊疗、附件调阅与随访知情同意'
          : 'Register patients and manage treatment, attachment, and follow-up consents'
      }
      footer={
        mode === 'create' ? (
          <>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="clinic-patient-form"
              disabled={submitting}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cl-hover-primary disabled:opacity-50"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {submitting ? t('loading') : locale === 'zh' ? '完成建档' : 'Register'}
            </button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {/* Segmented mode switch (concentric rounded-[12px] p-0.5 + rounded-[10px]) */}
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setMode('create')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              mode === 'create'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)]'
            }`}
          >
            {locale === 'zh' ? '新建患者档案' : 'New Patient'}
          </button>
          <button
            type="button"
            onClick={() => setMode('consents')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              mode === 'consents'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)]'
            }`}
          >
            {locale === 'zh' ? '知情同意管理' : 'Consent Manager'}
          </button>
        </div>

        {mode === 'create' ? (
          <form id="clinic-patient-form" onSubmit={handleCreate} className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '患者姓名 *' : 'Full Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={locale === 'zh' ? '例如：林清禾' : 'Patient full name'}
                  className="cl-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '性别' : 'Gender'}
                </label>
                <AppSelect
                  value={gender}
                  onValueChange={setGender}
                  options={[
                    { value: 'female', label: locale === 'zh' ? '女' : 'Female' },
                    { value: 'male', label: locale === 'zh' ? '男' : 'Male' },
                    { value: 'other', label: locale === 'zh' ? '其他' : 'Other' },
                  ]}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '联系电话（系统自动脱敏存储后四位）' : 'Phone (Auto-Masked)'}
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="13800138000"
                  className="cl-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '出生日期' : 'Birth Date'}
                </label>
                <input
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="cl-input"
                />
              </div>
            </div>
            {user?.permissions.clinical_write && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '过敏史摘要（仅医护可见）' : 'Allergy Summary (Clinical Only)'}
                </label>
                <input
                  type="text"
                  value={allergy}
                  onChange={(e) => setAllergy(e.target.value)}
                  placeholder={locale === 'zh' ? '例如：无已知药物过敏' : 'Known allergies'}
                  className="cl-input"
                />
              </div>
            )}
          </form>
        ) : (
          <div className="space-y-3.5">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '选择患者查看知情同意状态' : 'Select Patient'}
              </label>
              <AppSelect
                value={selectedPatientId}
                onValueChange={setSelectedPatientId}
                options={patients.map((p) => ({
                  value: p.id,
                  label: `${p.patient_code} · ${p.masked_name} (${p.consent_status === 'revoked' ? t('consentRevoked') : t('consentGranted')})`,
                }))}
              />
            </div>

            {(() => {
              const selected = patients.find((p) => p.id === selectedPatientId)
              if (!selected) return null
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-[var(--text)] tabular-nums">
                      {selected.patient_code} · {selected.masked_name}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                      {selected.phone_masked || `****${selected.phone_last4}`}
                    </div>
                  </div>
                  <StatusBadge
                    label={selected.consent_status === 'revoked' ? t('consentRevoked') : t('consentGranted')}
                    tone={selected.consent_status === 'revoked' ? 'danger' : 'primary'}
                  />
                </div>
              )
            })()}

            {loadingConsents ? (
              <div className="py-6 text-center text-xs text-[var(--text-3)]">{t('loading')}</div>
            ) : (
              <div className="space-y-2">
                {consents.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[var(--text)]">{c.consent_type}</span>
                        <StatusBadge
                          label={c.status === 'revoked' ? t('consentRevoked') : t('consentGranted')}
                          tone={c.status === 'revoked' ? 'danger' : 'primary'}
                        />
                      </div>
                      <div className="text-[var(--text-2)]">{c.scope_desc}</div>
                      {c.revoke_reason && (
                        <div className="text-[11px] text-[var(--danger-text)]">
                          {c.revoke_reason} · {formatClinicDateTime(c.revoked_at || '', locale)}
                        </div>
                      )}
                    </div>
                    {user?.permissions.manage_consents &&
                      (c.status === 'granted' ? (
                        <button
                          type="button"
                          onClick={() => handleRevoke(c)}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                        >
                          <ShieldOff className="h-3.5 w-3.5" />
                          {locale === 'zh' ? '撤回同意' : 'Revoke'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleGrant(c)}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {locale === 'zh' ? '重新授权' : 'Re-grant'}
                        </button>
                      ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
