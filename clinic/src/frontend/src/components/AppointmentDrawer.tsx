import { useEffect, useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { clinicApi, ApiError } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Appointment, Patient, Slot } from '@/lib/types'

export interface AppointmentDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rescheduleTarget: Appointment | null
  patients: Patient[]
  slots: Slot[]
  onSuccess: () => void
}

export default function AppointmentDrawer({
  open,
  onOpenChange,
  rescheduleTarget,
  patients,
  slots,
  onSuccess,
}: AppointmentDrawerProps) {
  const { t, locale } = useT()
  const target = useFrozenSnapshot(rescheduleTarget, open)
  const isReschedule = Boolean(target)

  const [patientId, setPatientId] = useState('')
  const [slotId, setSlotId] = useState('')
  const [visitType, setVisitType] = useState('initial')
  const [notes, setNotes] = useState('')
  const [autoConfirm, setAutoConfirm] = useState(true)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [idempKey, setIdempKey] = useState('')

  const openSlots = slots.filter(
    (s) => s.status !== 'closed' && s.available > 0 && s.id !== target?.slot_id,
  )

  useEffect(() => {
    if (!open) return
    setIdempKey(`apt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
    if (rescheduleTarget) {
      setPatientId(rescheduleTarget.patient_id)
      setSlotId(openSlots[0]?.id ?? '')
      setVisitType(rescheduleTarget.visit_type)
      setReason('')
    } else {
      setPatientId(patients[0]?.id ?? '')
      setSlotId(openSlots[0]?.id ?? '')
      setVisitType('initial')
      setNotes('')
      setAutoConfirm(true)
      setReason('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rescheduleTarget?.id])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!slotId) {
      void showToast('warning', locale === 'zh' ? '请选择可用号源时段' : 'Please select an available slot')
      return
    }
    if (!isReschedule && !patientId) {
      void showToast('warning', locale === 'zh' ? '请选择患者' : 'Please select a patient')
      return
    }
    setSubmitting(true)
    try {
      if (isReschedule && target) {
        await clinicApi.rescheduleAppointment(
          target.id,
          slotId,
          reason.trim() || (locale === 'zh' ? '协商改约至新时段' : 'Rescheduled to new slot'),
        )
        void showToast('success', locale === 'zh' ? '改约成功，原号源已释放并保留历史记录' : 'Appointment rescheduled and previous slot released')
      } else {
        await clinicApi.createAppointment(
          {
            patient_id: patientId,
            slot_id: slotId,
            visit_type: visitType,
            notes_operational: notes.trim(),
            auto_confirm: autoConfirm,
          },
          idempKey,
        )
        void showToast('success', locale === 'zh' ? '门诊预约已创建' : 'Appointment booked')
      }
      onOpenChange(false)
      onSuccess()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      void showToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        isReschedule
          ? locale === 'zh'
            ? `改约 · ${target?.appointment_no ?? ''}`
            : `Reschedule · ${target?.appointment_no ?? ''}`
          : t('newAppointment')
      }
      description={
        isReschedule
          ? locale === 'zh'
            ? '释放原号源并保留历史预约轨迹，不重置既往候诊记录'
            : 'Releases old slot while keeping original appointment history'
          : locale === 'zh'
            ? '事务级并发校验医生号源容量与资质有效期'
            : 'Concurrent-safe slot reservation with provider license check'
      }
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="clinic-appointment-form"
            disabled={submitting || openSlots.length === 0}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors cl-hover-primary disabled:opacity-50"
          >
            {submitting ? t('loading') : t('confirm')}
          </button>
        </>
      }
    >
      <form id="clinic-appointment-form" onSubmit={handleSubmit} className="space-y-4">
        {isReschedule && target ? (
          <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)] space-y-1">
            <div className="font-medium text-[var(--text)]">
              {target.patient_code} · {target.patient_masked_name}
            </div>
            <div>
              {locale === 'zh' ? '原时段：' : 'Previous: '}
              {target.scheduled_date} {target.scheduled_start}–{target.scheduled_end} · {target.department} {target.provider_name}
            </div>
          </div>
        ) : (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '选择患者' : 'Patient'}
            </label>
            <AppSelect
              value={patientId}
              onValueChange={setPatientId}
              placeholder={locale === 'zh' ? '请选择已建档患者' : 'Select patient'}
              options={patients.map((p) => ({
                value: p.id,
                label: `${p.patient_code} · ${p.full_name || p.masked_name} (${p.phone_masked})`,
              }))}
            />
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {isReschedule
              ? locale === 'zh'
                ? '目标新号源时段'
                : 'Target New Slot'
              : locale === 'zh'
                ? '选择可用号源'
                : 'Available Slot'}
          </label>
          {openSlots.length === 0 ? (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3 py-2.5 text-xs text-[var(--warning-text)]">
              {locale === 'zh'
                ? '当前没有剩余余号的开放时段，请先在「排班号源」中新增号源。'
                : 'No open slots with remaining capacity. Please create a new slot first.'}
            </div>
          ) : (
            <AppSelect
              value={slotId}
              onValueChange={setSlotId}
              placeholder={locale === 'zh' ? '选择号源' : 'Choose slot'}
              options={openSlots.map((s) => ({
                value: s.id,
                label: `${s.slot_date} ${s.start_time}-${s.end_time} · ${s.department} ${s.provider_name ?? ''} (${locale === 'zh' ? '余' : 'avail'} ${s.available}/${s.capacity})`,
              }))}
            />
          )}
        </div>

        {!isReschedule && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-end">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '就诊类型' : 'Visit Type'}
              </label>
              <AppSelect
                value={visitType}
                onValueChange={setVisitType}
                options={[
                  { value: 'initial', label: t('visitInitial') },
                  { value: 'followup', label: t('visitFollowup') },
                ]}
              />
            </div>
            <label className="flex h-10 md:h-8 pointer-coarse:h-10 cursor-pointer items-center gap-2 rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text)] select-none">
              <input
                type="checkbox"
                checked={autoConfirm}
                onChange={(e) => setAutoConfirm(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              <span>{locale === 'zh' ? '创建后直接确认预约' : 'Auto-confirm immediately'}</span>
            </label>
          </div>
        )}

        {isReschedule ? (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '改约原因' : 'Reschedule Reason'}
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={locale === 'zh' ? '例如：患者临时调整上午出行时间' : 'e.g., Patient requested afternoon slot'}
              className="cl-input"
            />
          </div>
        ) : (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '运营备注（非病历字段，前台可见）' : 'Operational Note (Non-Clinical)'}
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={locale === 'zh' ? '例如：患者已携带既往化验单，需提前引导至诊前分诊台' : 'Operational check-in note only; do not enter sensitive diagnosis'}
              className="cl-textarea"
            />
          </div>
        )}
      </form>
    </Drawer>
  )
}
