import { useEffect, useRef, useState } from 'react'
import {
  Bookmark,
  CalendarClock,
  Check,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Search,
  Stethoscope,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge, toneForAppointmentStatus } from '@/components/StatusBadge'
import { clinicApi, ApiError } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatClinicDate, useT } from '@/lib/i18n'
import type {
  Appointment,
  CurrentUser,
  Provider,
  SavedView,
  Slot,
} from '@/lib/types'

export interface ScheduleTabProps {
  user: CurrentUser | null
  today: string
  departments: string[]
  providers: Provider[]
  slots: Slot[]
  appointments: Appointment[]
  savedViews: SavedView[]
  filters: { date: string; department: string; status: string; q: string }
  onFiltersChange: (next: { date: string; department: string; status: string; q: string }) => void
  onRefresh: () => void
  onOpenBook: () => void
  onOpenReschedule: (appt: Appointment) => void
  onOpenPatient: () => void
  onOpenSlot: () => void
  onOpenCsv: () => void
  onOpenEncounter: (encounterId: string) => void
}

export function ScheduleTab({
  user,
  today,
  departments,
  slots,
  appointments,
  savedViews,
  filters,
  onFiltersChange,
  onRefresh,
  onOpenBook,
  onOpenReschedule,
  onOpenPatient,
  onOpenSlot,
  onOpenCsv,
  onOpenEncounter,
}: ScheduleTabProps) {
  const { t, locale } = useT()
  const searchRef = useRef<HTMLInputElement | null>(null)
  const [busyId, setBusyId] = useState('')

  // Bind bare '/' key ONLY when not typing in an input (never Cmd/Ctrl+K)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const statusLabel = (st: string) => {
    switch (st) {
      case 'requested':
        return t('statusRequested')
      case 'confirmed':
        return t('statusConfirmed')
      case 'checked_in':
        return t('statusCheckedIn')
      case 'in_progress':
        return t('statusInProgress')
      case 'completed':
        return t('statusCompleted')
      case 'cancelled':
        return t('statusCancelled')
      case 'no_show':
        return t('statusNoShow')
      case 'rescheduled':
        return t('statusRescheduled')
      default:
        return st
    }
  }

  const billingLabel = (b: string) => {
    switch (b) {
      case 'paid_external':
        return t('billPaid')
      case 'pending_external':
        return t('billPending')
      case 'refunded_external':
        return t('billRefunded')
      default:
        return t('billUnbilled')
    }
  }

  const hasFilters =
    filters.department !== 'all' ||
    filters.status !== 'all' ||
    filters.date !== '' ||
    filters.q.trim() !== ''

  const runAction = async (id: string, fn: () => Promise<void>, successMsg: string) => {
    setBusyId(id)
    try {
      await fn()
      void showToast('success', successMsg)
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const handleConfirm = (appt: Appointment) =>
    runAction(
      appt.id,
      async () => {
        await clinicApi.confirmAppointment(appt.id)
      },
      locale === 'zh' ? '预约已确认' : 'Appointment confirmed',
    )

  const handleCheckin = (appt: Appointment) =>
    runAction(
      appt.id,
      async () => {
        const chk = await clinicApi.createCheckin({ appointment_id: appt.id })
        void showToast(
          'info',
          locale === 'zh'
            ? `已分配匿名候诊号 ${chk.queue_ticket}`
            : `Assigned anonymous ticket ${chk.queue_ticket}`,
        )
      },
      locale === 'zh' ? '患者已到院签到并进入候诊队列' : 'Checked in to waiting queue',
    )

  const handleCancel = async (appt: Appointment) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认取消该预约并释放号源？' : 'Cancel Appointment & Release Slot?',
      content:
        locale === 'zh'
          ? `取消 ${appt.appointment_no} 后，对应号源将立即释放回可用池，原预约记录将按审计要求保留。`
          : `Cancelling ${appt.appointment_no} releases the slot back to available capacity while preserving the record.`,
      okType: 'danger',
    })
    if (!ok) return
    await runAction(
      appt.id,
      async () => {
        await clinicApi.cancelAppointment(
          appt.id,
          locale === 'zh' ? '前台确认取消并释放号源' : 'Cancelled and slot released',
        )
      },
      locale === 'zh' ? '预约已取消，号源已释放' : 'Cancelled and slot released',
    )
  }

  const handleNoShow = async (appt: Appointment) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认标记为爽约？' : 'Mark as No-Show?',
      content:
        locale === 'zh'
          ? `标记 ${appt.appointment_no} 为爽约将计入爽约率指标与取消政策统计。`
          : `Marking ${appt.appointment_no} as no-show records a policy penalty and updates operational metrics.`,
      okType: 'warning',
    })
    if (!ok) return
    await runAction(
      appt.id,
      async () => {
        await clinicApi.noShowAppointment(
          appt.id,
          locale === 'zh' ? '超过迟到宽限未签到' : 'Missed late grace period',
        )
      },
      locale === 'zh' ? '已标记为爽约' : 'Marked as no-show',
    )
  }

  const handleStartOrOpenEncounter = async (appt: Appointment) => {
    if (appt.encounter_id) {
      onOpenEncounter(appt.encounter_id)
      return
    }
    setBusyId(appt.id)
    try {
      const enc = await clinicApi.createEncounter({ appointment_id: appt.id })
      onRefresh()
      onOpenEncounter(enc.id)
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const handleSaveCurrentView = async () => {
    const name =
      filters.department !== 'all'
        ? `${filters.department}${filters.status !== 'all' ? ` · ${statusLabel(filters.status)}` : ''}`
        : filters.status !== 'all'
          ? statusLabel(filters.status)
          : locale === 'zh'
            ? '自定义筛选'
            : 'Custom View'
    try {
      await clinicApi.createSavedView('schedule', name, JSON.stringify(filters))
      void showToast('success', locale === 'zh' ? '已保存筛选视图' : 'Filter view saved')
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center min-w-0 flex-1">
          <div className="relative min-w-0 w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              ref={searchRef}
              type="text"
              value={filters.q}
              onChange={(e) => onFiltersChange({ ...filters, q: e.target.value })}
              placeholder={t('searchPlaceholder')}
              className="cl-input with-icon"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              variant="pill"
              value={filters.department}
              onValueChange={(v) => onFiltersChange({ ...filters, department: v })}
              options={[
                { value: 'all', label: t('allDepartments') },
                ...departments.map((d) => ({ value: d, label: d })),
              ]}
            />
            <AppSelect
              variant="pill"
              value={filters.status}
              onValueChange={(v) => onFiltersChange({ ...filters, status: v })}
              options={[
                { value: 'all', label: t('allStatuses') },
                { value: 'requested', label: t('statusRequested') },
                { value: 'confirmed', label: t('statusConfirmed') },
                { value: 'checked_in', label: t('statusCheckedIn') },
                { value: 'in_progress', label: t('statusInProgress') },
                { value: 'completed', label: t('statusCompleted') },
                { value: 'cancelled', label: t('statusCancelled') },
                { value: 'no_show', label: t('statusNoShow') },
              ]}
            />
            <button
              type="button"
              onClick={() =>
                onFiltersChange({
                  ...filters,
                  date: filters.date === today ? '' : today,
                })
              }
              className={`inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center rounded-full px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                filters.date === today
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)] cl-hover-block'
              }`}
            >
              {t('today')}
            </button>
            {hasFilters && (
              <>
                <button
                  type="button"
                  onClick={handleSaveCurrentView}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] cl-hover-block"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  {locale === 'zh' ? '存视图' : 'Save View'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onFiltersChange({ date: '', department: 'all', status: 'all', q: '' })
                  }
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t('reset')}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Secondary operational actions */}
        {user?.permissions.operational_write && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenPatient}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] cl-hover-block"
            >
              <UserPlus className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              {t('newPatient')}
            </button>
            <button
              type="button"
              onClick={onOpenSlot}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] cl-hover-block"
            >
              <CalendarClock className="h-3.5 w-3.5 text-[var(--info-text)]" />
              {t('newSlot')}
            </button>
            <button
              type="button"
              onClick={onOpenCsv}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] cl-hover-block"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--text-2)]" />
              {t('csvImport')}
            </button>
          </div>
        )}
      </div>

      {/* Saved Views Strip */}
      {savedViews.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[var(--text-3)]">
            {locale === 'zh' ? '已存视图：' : 'Saved views:'}
          </span>
          {savedViews.map((sv) => (
            <span
              key={sv.id}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--block)] pl-2.5 pr-1.5 py-1 text-xs text-[var(--text-2)]"
            >
              <button
                type="button"
                onClick={() => {
                  try {
                    const parsed = JSON.parse(sv.filter_json)
                    onFiltersChange({
                      date: parsed.date || '',
                      department: parsed.department || 'all',
                      status: parsed.status || 'all',
                      q: parsed.q || '',
                    })
                  } catch {
                    // ignore
                  }
                }}
                className="hover:text-[var(--text)]"
              >
                {sv.name}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await clinicApi.deleteSavedView(sv.id)
                  onRefresh()
                }}
                className="rounded-full p-0.5 text-[var(--text-3)] hover:text-[var(--danger-text)]"
                aria-label="Delete saved view"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Compact Slot Availability Strip */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {locale === 'zh' ? '开放门诊号源' : 'Outpatient Slot Pool'}
            </h3>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
              <span>{slots.length}</span>
            </span>
          </div>
          <span className="text-xs text-[var(--text-3)]">
            {locale === 'zh'
              ? '容量守恒：总量 = 已约 + 预留 + 可约'
              : 'Invariant: capacity = booked + held + available'}
          </span>
        </div>

        {slots.length === 0 ? (
          <div className="py-4 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
            {slots.slice(0, 10).map((sl) => (
              <div
                key={sl.id}
                className="flex flex-col justify-between rounded-xl bg-[var(--block-2)] p-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[var(--text)]">
                      {sl.department} · {sl.provider_name}
                    </div>
                    <div className="mt-0.5 tabular-nums text-[var(--text-2)]">
                      {formatClinicDate(sl.slot_date, locale)} {sl.start_time}–{sl.end_time}
                    </div>
                  </div>
                  <StatusBadge
                    label={
                      sl.available > 0
                        ? `${locale === 'zh' ? '余' : 'Av'} ${sl.available}/${sl.capacity}`
                        : locale === 'zh'
                          ? '已满'
                          : 'Full'
                    }
                    tone={sl.available > 0 ? 'primary' : 'neutral'}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-3)] tabular-nums">
                  <span>
                    {locale === 'zh' ? '已约' : 'B'} {sl.booked} · {locale === 'zh' ? '预留' : 'H'} {sl.held}
                  </span>
                  <span>{sl.room_label}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Appointments List: Desktop Table + Mobile Cards */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex items-center justify-between gap-2 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {locale === 'zh' ? '门诊预约清单' : 'Appointments'}
            </h3>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
              <span>{appointments.length}</span>
            </span>
          </div>
          {user?.permissions.operational_write && (
            <button
              type="button"
              onClick={onOpenBook}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] md:hidden"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('newAppointment')}
            </button>
          )}
        </div>

        {appointments.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-y border-[var(--separator)] bg-[var(--block-2)] text-[var(--text-3)]">
                    <th className="py-2.5 pl-4 pr-3 font-medium whitespace-nowrap">
                      {locale === 'zh' ? '预约号 / 时段' : 'Appt / Slot'}
                    </th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                      {locale === 'zh' ? '患者' : 'Patient'}
                    </th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                      {locale === 'zh' ? '科室与医生' : 'Dept & Provider'}
                    </th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                      {locale === 'zh' ? '状态' : 'Status'}
                    </th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                      {locale === 'zh' ? '外部收费引用' : 'Billing Ref'}
                    </th>
                    <th className="py-2.5 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                      {locale === 'zh' ? '操作' : 'Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {appointments.map((a) => (
                    <tr key={a.id} className="transition-colors cl-hover-block">
                      <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                        <div className="font-semibold tabular-nums text-[var(--text)]">
                          {a.appointment_no}
                        </div>
                        <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-3)]">
                          {formatClinicDate(a.scheduled_date, locale)} {a.scheduled_start}–{a.scheduled_end}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-medium text-[var(--text)]">
                          {a.patient_name || a.patient_masked_name}
                          <span className="ml-1.5 text-[11px] text-[var(--text-3)] tabular-nums">
                            {a.patient_code}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                          {locale === 'zh' ? '尾号' : 'Phone'} ****{a.patient_phone_last4}
                          {a.queue_ticket ? ` · ${locale === 'zh' ? '候诊号' : 'Ticket'} ${a.queue_ticket}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-medium text-[var(--text)]">
                          {a.department} · {a.provider_name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {a.visit_type === 'followup' ? t('visitFollowup') : t('visitInitial')}
                          {a.room_label ? ` · ${a.room_label}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <StatusBadge
                          label={statusLabel(a.status)}
                          tone={toneForAppointmentStatus(a.status)}
                        />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="text-[var(--text-2)]">{billingLabel(a.billing_status_ref)}</div>
                        {a.billing_external_ref && (
                          <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                            {a.billing_external_ref}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {a.status === 'requested' && user?.permissions.operational_write && (
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => handleConfirm(a)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-2 text-[11px] font-medium text-[var(--info-text)]"
                            >
                              <Check className="h-3 w-3" />
                              {t('actionConfirm')}
                            </button>
                          )}
                          {(a.status === 'requested' || a.status === 'confirmed') &&
                            user?.permissions.operational_write && (
                              <button
                                type="button"
                                disabled={busyId === a.id}
                                onClick={() => handleCheckin(a)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]"
                              >
                                <UserCheck className="h-3 w-3" />
                                {t('actionCheckin')}
                              </button>
                            )}
                          {(a.status === 'checked_in' ||
                            a.status === 'in_progress' ||
                            a.status === 'completed') && (
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => handleStartOrOpenEncounter(a)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2 text-[11px] font-medium text-[var(--text)]"
                            >
                              <Stethoscope className="h-3 w-3" />
                              {a.encounter_id ? t('actionOpenEncounter') : t('actionStartEncounter')}
                            </button>
                          )}
                          {(a.status === 'requested' || a.status === 'confirmed') &&
                            user?.permissions.operational_write && (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === a.id}
                                  onClick={() => onOpenReschedule(a)}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] cl-hover-fill"
                                >
                                  {t('actionReschedule')}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === a.id}
                                  onClick={() => handleCancel(a)}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--danger-soft)] px-2 text-[11px] font-medium text-[var(--danger-text)]"
                                >
                                  {locale === 'zh' ? '取消' : 'Cancel'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === a.id}
                                  onClick={() => handleNoShow(a)}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)]"
                                >
                                  {locale === 'zh' ? '爽约' : 'No-Show'}
                                </button>
                              </>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="divide-y divide-[var(--separator)] md:hidden">
              {appointments.map((a) => (
                <div key={a.id} className="space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--text)]">
                        {a.patient_name || a.patient_masked_name}{' '}
                        <span className="text-xs font-normal text-[var(--text-3)] tabular-nums">
                          {a.patient_code}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--text-2)] tabular-nums">
                        <span>{a.appointment_no}</span>
                        <span>
                          {formatClinicDate(a.scheduled_date, locale)} {a.scheduled_start}–{a.scheduled_end}
                        </span>
                      </div>
                    </div>
                    <StatusBadge
                      label={statusLabel(a.status)}
                      tone={toneForAppointmentStatus(a.status)}
                    />
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                    <span>
                      {a.department} {a.provider_name}
                    </span>
                    <span>{billingLabel(a.billing_status_ref)}</span>
                    {a.queue_ticket && (
                      <span className="font-medium text-[var(--primary-text)]">
                        {locale === 'zh' ? '候诊号' : 'Ticket'} {a.queue_ticket}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {a.status === 'requested' && user?.permissions.operational_write && (
                      <button
                        type="button"
                        onClick={() => handleConfirm(a)}
                        className="inline-flex h-9 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)]"
                      >
                        {t('actionConfirm')}
                      </button>
                    )}
                    {(a.status === 'requested' || a.status === 'confirmed') &&
                      user?.permissions.operational_write && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCheckin(a)}
                            className="inline-flex h-9 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                          >
                            {t('actionCheckin')}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenReschedule(a)}
                            className="inline-flex h-9 items-center rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)]"
                          >
                            {t('actionReschedule')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancel(a)}
                            className="inline-flex h-9 items-center rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                          >
                            {locale === 'zh' ? '取消' : 'Cancel'}
                          </button>
                        </>
                      )}
                    {(a.status === 'checked_in' ||
                      a.status === 'in_progress' ||
                      a.status === 'completed') && (
                      <button
                        type="button"
                        onClick={() => handleStartOrOpenEncounter(a)}
                        className="inline-flex h-9 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                      >
                        <Stethoscope className="h-3.5 w-3.5" />
                        {a.encounter_id ? t('actionOpenEncounter') : t('actionStartEncounter')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
