import { useState } from 'react'
import { BellRing, FileSpreadsheet, RefreshCw } from 'lucide-react'
import { SeverityBadge } from '@/components/Badges'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { OutboxEvent, SLAPolicy } from '@/lib/types'

interface Props {
  policies: SLAPolicy[]
  outbox: OutboxEvent[]
  canManage: boolean
  onOpenImport: () => void
  onChanged: () => void
}

export function PoliciesTab({ policies, outbox, canManage, onOpenImport, onChanged }: Props) {
  const { t, locale } = useI18n()
  const [checking, setChecking] = useState(false)

  const handleRunSLACheck = async () => {
    const ok = await confirmAction({
      title: t.policies.runSlaCheck,
      message:
        locale === 'zh'
          ? '扫描所有进行中的质量问题单，对超期未遏制或超期未完成 CAPA 的单据执行自动升级并写入发件箱通知。'
          : 'Scan all open cases for containment/CAPA SLA breaches and escalate overdue cases?',
    })
    if (!ok) return
    setChecking(true)
    try {
      const res = await api.checkSLA()
      await showToast(
        'success',
        locale === 'zh'
          ? `SLA 扫描完成：升级 ${res.escalated_count} 条问题单`
          : `SLA check complete: ${res.escalated_count} case(s) escalated`,
      )
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setChecking(false)
    }
  }

  const handleRetryOutbox = async (id: string) => {
    try {
      await api.retryOutbox(id)
      await showToast('success', locale === 'zh' ? '已重试投递事件' : 'Outbox event retried')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      {/* CSV Batch Import Card */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4 sm:flex-row sm:items-center">
        <div>
          <div className="text-sm font-semibold text-[var(--text)]">{t.policies.importTitle}</div>
          <div className="mt-0.5 text-xs text-[var(--text-3)]">{t.policies.importDesc}</div>
        </div>
        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] whitespace-nowrap"
        >
          <FileSpreadsheet className="h-4 w-4" />
          {t.policies.openImport}
        </button>
      </div>

      {/* SLA Policies */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-[var(--text)]">{t.policies.slaTitle}</div>
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleRunSLACheck()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] hover:opacity-90 disabled:opacity-50"
          >
            <BellRing className="h-3.5 w-3.5" />
            {checking ? t.app.loading : t.policies.runSlaCheck}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {policies.map((p) => (
            <div key={p.id} className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SeverityBadge severity={p.severity} />
                  {p.auto_containment_task ? (
                    <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--primary-text)]">
                      {locale === 'zh' ? '自动生成遏制任务' : 'Auto Containment'}
                    </span>
                  ) : null}
                </div>
                <span className="text-[var(--text-3)]">
                  {locale === 'zh' ? `升级至 ${p.escalation_role}` : `Escalate: ${p.escalation_role}`}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-2 text-center tabular-nums">
                <div className="rounded-lg bg-[var(--block)] py-1.5">
                  <div className="text-[10px] text-[var(--text-3)]">{locale === 'zh' ? '遏制' : 'Contain'}</div>
                  <div className="font-semibold text-[var(--text)]">{p.containment_hours}h</div>
                </div>
                <div className="rounded-lg bg-[var(--block)] py-1.5">
                  <div className="text-[10px] text-[var(--text-3)]">{locale === 'zh' ? '根因' : 'RCA'}</div>
                  <div className="font-semibold text-[var(--text)]">{p.root_cause_hours}h</div>
                </div>
                <div className="rounded-lg bg-[var(--block)] py-1.5">
                  <div className="text-[10px] text-[var(--text-3)]">CAPA</div>
                  <div className="font-semibold text-[var(--text)]">{p.capa_days}d</div>
                </div>
                <div className="rounded-lg bg-[var(--block)] py-1.5">
                  <div className="text-[10px] text-[var(--text-3)]">{locale === 'zh' ? '验证' : 'Verify'}</div>
                  <div className="font-semibold text-[var(--text)]">{p.verification_days}d</div>
                </div>
              </div>
              <div className="mt-2 text-[var(--text-2)]">{p.description}</div>
              {canManage ? null : null}
            </div>
          ))}
        </div>
      </div>

      {/* Outbox Monitor */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 text-sm font-semibold text-[var(--text)]">{t.policies.outboxTitle}</div>
        {outbox.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--text-3)]">{t.common.noData}</div>
        ) : (
          <div className="divide-y divide-[var(--separator)] text-xs">
            {outbox.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-[var(--text)]">{ev.topic}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        ev.status === 'delivered'
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      }`}
                    >
                      {ev.status}
                    </span>
                    <span className="tabular-nums text-[var(--text-3)]">×{ev.attempts}</span>
                  </div>
                  {ev.last_error ? (
                    <div className="mt-0.5 text-[var(--danger-text)]">{ev.last_error}</div>
                  ) : null}
                </div>
                {ev.status !== 'delivered' ? (
                  <button
                    type="button"
                    onClick={() => void handleRetryOutbox(ev.id)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    {t.policies.retry}
                  </button>
                ) : (
                  <span className="tabular-nums text-[var(--text-3)]">
                    {ev.created_at.slice(0, 16).replace('T', ' ')}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
