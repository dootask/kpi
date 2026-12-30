import { useState } from 'react'
import {
  BellRing,
  Clock,
  Monitor,
  Play,
  RotateCcw,
  SkipForward,
  Stethoscope,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge, toneForQueueStatus } from '@/components/StatusBadge'
import { clinicApi, ApiError } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { formatClinicDateTime, useT } from '@/lib/i18n'
import type { Checkin, CurrentUser } from '@/lib/types'

export function QueueTab({
  user,
  departments,
  queue,
  departmentFilter,
  onDepartmentFilterChange,
  onRefresh,
  onOpenWaitingScreen,
  onOpenEncounter,
}: {
  user: CurrentUser | null
  departments: string[]
  queue: Checkin[]
  departmentFilter: string
  onDepartmentFilterChange: (dept: string) => void
  onRefresh: () => void
  onOpenWaitingScreen: () => void
  onOpenEncounter: (encounterId: string) => void
}) {
  const { t, locale } = useT()
  const [busyId, setBusyId] = useState('')

  const qStatusLabel = (s: string) => {
    switch (s) {
      case 'waiting':
        return t('qWaiting')
      case 'called':
        return t('qCalled')
      case 'passed':
        return t('qPassed')
      case 'in_consultation':
        return t('qInConsult')
      case 'completed':
        return t('qCompleted')
      default:
        return t('qLeft')
    }
  }

  const triageLabel = (lv: string) => {
    if (lv === 'urgent') return t('triageUrgent')
    if (lv === 'priority') return t('triagePriority')
    return t('triageNormal')
  }

  const act = async (c: Checkin, action: string, reason: string) => {
    setBusyId(c.id)
    try {
      await clinicApi.queueAction(c.id, { action, room_label: c.room_label, reason })
      void showToast(
        'success',
        action === 'recall'
          ? locale === 'zh'
            ? `${c.queue_ticket} 已过号重新叫号（原候诊时长 ${c.wait_minutes} 分钟已保留）`
            : `${c.queue_ticket} recalled (original wait ${c.wait_minutes}m preserved)`
          : locale === 'zh'
            ? `${c.queue_ticket} 状态已更新`
            : `${c.queue_ticket} updated`,
      )
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const handleOpenOrStartEncounter = async (c: Checkin) => {
    if (c.encounter_id) {
      onOpenEncounter(c.encounter_id)
      return
    }
    setBusyId(c.id)
    try {
      const enc = await clinicApi.createEncounter({ appointment_id: c.appointment_id })
      onRefresh()
      onOpenEncounter(enc.id)
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const activeItems = queue.filter((q) => q.queue_status !== 'completed' && q.queue_status !== 'left')
  const doneItems = queue.filter((q) => q.queue_status === 'completed' || q.queue_status === 'left')

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            variant="pill"
            value={departmentFilter}
            onValueChange={onDepartmentFilterChange}
            options={[
              { value: 'all', label: t('allDepartments') },
              ...departments.map((d) => ({ value: d, label: d })),
            ]}
          />
          <span className="text-xs text-[var(--text-3)]">
            {locale === 'zh'
              ? '候诊计时严格以到院签到时间为准，过号重叫绝不重置等待时长'
              : 'Wait timer anchored at check-in; recall never resets elapsed wait'}
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenWaitingScreen}
          className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] cl-hover-block"
        >
          <Monitor className="h-3.5 w-3.5 text-[var(--primary-text)]" />
          {t('waitingScreen')}
        </button>
      </div>

      {/* Active Queue Cards */}
      {activeItems.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
          {t('noData')}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {activeItems.map((c) => (
            <div
              key={c.id}
              className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 cl-card-hover"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-10 min-w-[54px] items-center justify-center rounded-xl bg-[var(--primary-soft)] px-2.5 text-base font-bold tabular-nums text-[var(--primary-text)]">
                      {c.queue_ticket}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--text)]">
                        {c.department} · {c.provider_name}
                      </div>
                      <div className="text-xs text-[var(--text-3)]">
                        {c.room_label} · {c.patient_code} ({c.patient_masked_name})
                      </div>
                    </div>
                  </div>
                  <StatusBadge
                    label={qStatusLabel(c.queue_status)}
                    tone={toneForQueueStatus(c.queue_status)}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                  <span className="inline-flex items-center gap-1 tabular-nums font-medium text-[var(--text)]">
                    <Clock className="h-3.5 w-3.5 text-[var(--warning-text)]" />
                    {locale === 'zh' ? '已候诊' : 'Wait'} {c.wait_minutes} {t('minutes')}
                  </span>
                  <StatusBadge
                    label={triageLabel(c.triage_level)}
                    tone={c.triage_level === 'urgent' ? 'danger' : c.triage_level === 'priority' ? 'warning' : 'neutral'}
                  />
                  {c.pass_count > 0 && (
                    <span className="text-[11px] text-[var(--danger-text)]">
                      {locale === 'zh' ? `过号 ${c.pass_count} 次` : `Passed ×${c.pass_count}`}
                    </span>
                  )}
                </div>

                <div className="text-[11px] text-[var(--text-3)]">
                  {locale === 'zh' ? '签到时间：' : 'Checked in: '}
                  {formatClinicDateTime(c.checked_in_at, locale)}
                  {c.requeue_reason ? ` · ${c.requeue_reason}` : c.triage_note ? ` · ${c.triage_note}` : ''}
                </div>
              </div>

              <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[var(--separator)] pt-3">
                {user?.permissions.operational_write && c.queue_status === 'waiting' && (
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() => act(c, 'call', locale === 'zh' ? '诊室正常叫号' : 'Normal room call')}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white cl-hover-primary"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    {t('actionCall')}
                  </button>
                )}
                {user?.permissions.operational_write && c.queue_status === 'passed' && (
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() =>
                      act(c, 'recall', locale === 'zh' ? '过号患者返院重新叫号' : 'Recalled after passing')
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-2.5 text-xs font-medium text-[var(--info-text)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('actionRecall')}
                  </button>
                )}
                {user?.permissions.operational_write &&
                  (c.queue_status === 'waiting' || c.queue_status === 'called') && (
                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() =>
                        act(c, 'pass', locale === 'zh' ? '叫号未应答暂过号' : 'No response on call')
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      {t('actionPass')}
                    </button>
                  )}
                {user?.permissions.operational_write &&
                  (c.queue_status === 'called' || c.queue_status === 'waiting') && (
                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() =>
                        act(c, 'start_consult', locale === 'zh' ? '患者进入诊室' : 'Entered room')
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {t('actionStartConsult')}
                    </button>
                  )}
                {(c.queue_status === 'in_consultation' || c.encounter_id) && (
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() => handleOpenOrStartEncounter(c)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)]"
                  >
                    <Stethoscope className="h-3.5 w-3.5" />
                    {c.encounter_id ? t('actionOpenEncounter') : t('actionStartEncounter')}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Completed Queue Summary */}
      {doneItems.length > 0 && (
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="mb-2.5 text-xs font-semibold text-[var(--text-2)]">
            {locale === 'zh' ? '今日已完成 / 离室记录' : 'Completed Queue Entries'}
          </div>
          <div className="flex flex-wrap gap-2">
            {doneItems.map((c) => (
              <div
                key={c.id}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--block-2)] px-3 py-1.5 text-xs text-[var(--text-2)] tabular-nums"
              >
                <span className="font-semibold text-[var(--text)]">{c.queue_ticket}</span>
                <span>
                  {c.department} · {c.provider_name}
                </span>
                <span className="text-[var(--text-3)]">
                  {locale === 'zh' ? '候诊' : 'Wait'} {c.wait_minutes}{t('minutes')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
