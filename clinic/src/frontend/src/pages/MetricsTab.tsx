import { useState } from 'react'
import {
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { clinicApi, ApiError } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { formatClinicDate, formatClinicDateTime, useT } from '@/lib/i18n'
import type {
  AuditEvent,
  CurrentUser,
  Followup,
  OperationsMetrics,
  OutboxEvent,
} from '@/lib/types'

export function MetricsTab({
  user,
  metrics,
  followups,
  outbox,
  audit,
  onRefresh,
}: {
  user: CurrentUser | null
  metrics: OperationsMetrics | null
  followups: Followup[]
  outbox: OutboxEvent[]
  audit: AuditEvent[]
  onRefresh: () => void
}) {
  const { t, locale } = useT()
  const [busyId, setBusyId] = useState('')

  const handleExport = async (kind: 'operations' | 'clinical') => {
    try {
      await clinicApi.downloadExportCSV(kind)
      void showToast(
        'success',
        kind === 'clinical'
          ? locale === 'zh'
            ? '已导出脱敏病历汇总 CSV'
            : 'Desensitized clinical CSV exported'
          : locale === 'zh'
            ? '已导出脱敏运营 CSV'
            : 'Operations CSV exported',
      )
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const handleCompleteFollowup = async (id: string) => {
    setBusyId(id)
    try {
      await clinicApi.completeFollowup(id)
      void showToast('success', locale === 'zh' ? '复诊提醒已标记完成' : 'Follow-up completed')
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const handleCancelFollowup = async (id: string) => {
    setBusyId(id)
    try {
      await clinicApi.cancelFollowup(id)
      void showToast('info', locale === 'zh' ? '复诊提醒已取消' : 'Follow-up cancelled')
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const handleRetryOutbox = async (id: string) => {
    setBusyId(id)
    try {
      await clinicApi.retryOutbox(id)
      void showToast('success', locale === 'zh' ? '外发通知已幂等重试发送成功' : 'Outbox notification retried')
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
          <div className="text-xs text-[var(--text-3)]">{t('kpiUtilization')}</div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
            {metrics ? `${metrics.slot_utilization_pct}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
            {metrics
              ? `${metrics.total_booked}/${metrics.total_capacity} (${locale === 'zh' ? '余' : 'av'} ${metrics.total_available})`
              : ''}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
          <div className="text-xs text-[var(--text-3)]">{t('kpiAvgWait')}</div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
            {metrics ? `${metrics.avg_wait_minutes}` : '—'}
            <span className="ml-1 text-xs font-normal text-[var(--text-3)]">{t('minutes')}</span>
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
            {metrics
              ? `${locale === 'zh' ? '候诊' : 'Waiting'} ${metrics.waiting_now_count} · ${locale === 'zh' ? '接诊中' : 'In Consult'} ${metrics.in_consultation_count}`
              : ''}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
          <div className="text-xs text-[var(--text-3)]">{t('kpiNoShow')}</div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
            {metrics ? `${metrics.no_show_rate_pct}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
            {metrics
              ? `${locale === 'zh' ? '完成' : 'Done'} ${metrics.completed_appointments} · ${locale === 'zh' ? '爽约' : 'No-show'} ${metrics.no_show_appointments}`
              : ''}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
          <div className="text-xs text-[var(--text-3)]">{t('kpiFollowupConv')}</div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
            {metrics ? `${metrics.followup_conversion_pct}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
            {metrics
              ? `${metrics.completed_followups}/${metrics.total_followups} · ${locale === 'zh' ? '已签病历' : 'Signed'} ${metrics.signed_encounters_count + metrics.amended_encounters_count}`
              : ''}
          </div>
        </div>
      </div>

      {/* Export bar + denominator note */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] px-4 py-3 text-xs">
        <span className="text-[var(--text-3)]">
          {metrics?.denominator_note || ''}
        </span>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleExport('operations')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            {t('exportOps')}
          </button>
          <button
            type="button"
            disabled={!user?.permissions.clinical_export}
            onClick={() => handleExport('clinical')}
            title={
              !user?.permissions.clinical_export
                ? locale === 'zh'
                  ? '需单独授予病历脱敏导出权限'
                  : 'Requires explicit clinical_export grant'
                : undefined
            }
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] disabled:opacity-45"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {t('exportClinical')}
          </button>
        </div>
      </div>

      {/* Provider Workload + Follow-ups (2-column balanced grid) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
            {locale === 'zh' ? '医生工作量与号源利用率' : 'Provider Workload'}
          </h3>
          {metrics && metrics.provider_workloads.length > 0 ? (
            <div className="space-y-2.5">
              {metrics.provider_workloads.map((w) => (
                <div key={w.provider_id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text)]">
                      {w.department} · {w.provider_name}
                    </span>
                    <span className="tabular-nums text-[var(--text-2)]">
                      {w.booked_slots}/{w.total_slots} ({w.utilization_pct}%) · {locale === 'zh' ? '已完成' : 'Done'} {w.completed_count}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                    <div
                      className="h-full rounded-full bg-[var(--brand)] transition-all"
                      style={{ width: `${Math.min(100, w.utilization_pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
          )}
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {locale === 'zh' ? '复诊提醒计划' : 'Follow-up Reminders'}
            </h3>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
              <span>{followups.length}</span>
            </span>
          </div>
          {followups.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
          ) : (
            <div className="space-y-2">
              {followups.map((f) => (
                <div
                  key={f.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--text)]">
                        {f.patient_code} · {f.patient_masked_name}
                      </span>
                      <StatusBadge label={f.channel} tone="info" />
                      <StatusBadge
                        label={f.status}
                        tone={f.status === 'completed' ? 'primary' : f.status === 'cancelled' ? 'neutral' : 'warning'}
                      />
                    </div>
                    <div className="text-[var(--text-2)]">
                      {formatClinicDate(f.due_date, locale)} · {f.provider_name} · {f.reminder_note}
                    </div>
                  </div>
                  {f.status === 'scheduled' && user?.permissions.operational_write && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === f.id}
                        onClick={() => handleCompleteFollowup(f.id)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {locale === 'zh' ? '已复诊' : 'Done'}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === f.id}
                        onClick={() => handleCancelFollowup(f.id)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)]"
                      >
                        <XCircle className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Outbox & Audit (2-column) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {locale === 'zh' ? '通知外发队列 (Outbox 防重与重试)' : 'Notification Outbox'}
            </h3>
            {metrics && metrics.failed_outbox_count > 0 && (
              <StatusBadge
                label={`${locale === 'zh' ? '失败待重试' : 'Failed'} ${metrics.failed_outbox_count}`}
                tone="danger"
              />
            )}
          </div>
          {outbox.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
          ) : (
            <div className="space-y-2">
              {outbox.slice(0, 8).map((o) => (
                <div
                  key={o.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--text)]">{o.recipient_key}</span>
                      <StatusBadge
                        label={o.status}
                        tone={o.status === 'sent' ? 'primary' : o.status === 'failed' ? 'danger' : 'warning'}
                      />
                      <span className="text-[11px] text-[var(--text-3)]">
                        {o.channel} · #{o.attempts}
                      </span>
                    </div>
                    {o.last_error && (
                      <div className="text-[11px] text-[var(--danger-text)]">{o.last_error}</div>
                    )}
                  </div>
                  {o.status === 'failed' && user?.permissions.operational_write && (
                    <button
                      type="button"
                      disabled={busyId === o.id}
                      onClick={() => handleRetryOutbox(o.id)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-[11px] font-medium text-white cl-hover-primary"
                    >
                      <RefreshCw className="h-3 w-3" />
                      {locale === 'zh' ? '重试发送' : 'Retry'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
            {locale === 'zh' ? '不可变操作审计流水' : 'Append-Only Audit Log'}
          </h3>
          {audit.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto overscroll-contain">
              {audit.slice(0, 15).map((a) => (
                <div
                  key={a.id}
                  className="flex items-start justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[var(--text)]">
                      {a.entity_type} · {a.action}
                      <span className="ml-1.5 font-normal text-[var(--text-3)]">
                        ({a.actor_name} / {a.actor_role})
                      </span>
                    </div>
                    {a.reason && (
                      <div className="truncate text-[11px] text-[var(--text-2)]">{a.reason}</div>
                    )}
                  </div>
                  <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-3)]">
                    {formatClinicDateTime(a.created_at, locale)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
