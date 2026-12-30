import { useEffect, useState } from 'react'
import { Plus, Save, Server, Shield } from 'lucide-react'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuditEvent,
  Settings,
  UserProfile,
  VulnMetrics,
  VulnSystem,
} from '@/lib/types'

interface TrendsSettingsTabProps {
  user: UserProfile | null
  metrics: VulnMetrics | null
  systems: Array<VulnSystem>
  settings: Settings | null
  audits: Array<AuditEvent>
  onOpenNewSystem: () => void
  onRefresh: () => void
}

export function TrendsSettingsTab({
  user,
  metrics,
  systems,
  settings,
  audits,
  onOpenNewSystem,
  onRefresh,
}: TrendsSettingsTabProps) {
  const { locale, t } = useI18n()
  const [orgName, setOrgName] = useState(settings?.org_name ?? '云帆电商')
  const [critDays, setCritDays] = useState(String(settings?.sla_days_by_priority?.critical ?? 3))
  const [highDays, setHighDays] = useState(String(settings?.sla_days_by_priority?.high ?? 7))
  const [medDays, setMedDays] = useState(String(settings?.sla_days_by_priority?.medium ?? 30))
  const [lowDays, setLowDays] = useState(String(settings?.sla_days_by_priority?.low ?? 90))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!settings) return
    setOrgName(settings.org_name)
    setCritDays(String(settings.sla_days_by_priority?.critical ?? 3))
    setHighDays(String(settings.sla_days_by_priority?.high ?? 7))
    setMedDays(String(settings.sla_days_by_priority?.medium ?? 30))
    setLowDays(String(settings.sla_days_by_priority?.low ?? 90))
  }, [settings])

  async function handleSavePolicy() {
    setSaving(true)
    try {
      await api.updateSettings({
        org_name: orgName.trim(),
        sla_days_by_priority: {
          critical: Number(critDays) || 3,
          high: Number(highDays) || 7,
          medium: Number(medDays) || 30,
          low: Number(lowDays) || 90,
        },
      })
      void showToast('success', locale === 'zh' ? 'SLA 治理策略已更新' : 'SLA policy saved')
      onRefresh()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Caliber & Governance Metrics */}
      {metrics && (
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {locale === 'zh' ? '漏洞治理统计口径与态势' : 'Governance Metrics & Caliber'}
            </h2>
            <span className="text-xs tabular-nums text-[var(--text-3)]">
              as_of: {metrics.as_of.slice(0, 16).replace('T', ' ')} ({metrics.timezone})
            </span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '已验证修复周期' : 'Resolved Cycles'}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--primary-text)]">
                {metrics.resolved_cycles_count}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '风险接受 / 误报（单列）' : 'Accepted / FP'}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text)]">
                {metrics.accepted_risk_count} / {metrics.false_positive_count}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '14天内即将到期接受' : 'Expiring in 14d'}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--warning-text)]">
                {metrics.expiring_exceptions_14d}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '原期限按期数 / 分母' : 'On-Time / Due'}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text)]">
                {metrics.on_time_resolved_count} / {metrics.original_due_total_count} ({metrics.on_time_rate_pct}%)
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-1 text-[11px] text-[var(--text-3)]">
            <div>• MTTR：{metrics.mttr_caliber}</div>
            <div>• SLA：{metrics.on_time_caliber}</div>
          </div>
        </div>
      )}

      {/* Systems Breakdown */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
            <Server className="h-4 w-4 text-[var(--text-3)]" />
            {locale === 'zh' ? '授权系统范围与暴露分布' : 'Authorized Systems Breakdown'} ({systems.length})
          </div>
          {user?.permissions.can_manage_systems && (
            <button
              type="button"
              onClick={onOpenNewSystem}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white vn-hover-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('newSystem')}
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--separator)] text-[11px] font-medium text-[var(--text-3)]">
                <th className="whitespace-nowrap py-3 pl-4 pr-3">{locale === 'zh' ? '系统' : 'System'}</th>
                <th className="whitespace-nowrap px-3 py-3">{locale === 'zh' ? '重要度 / 暴露面' : 'Criticality / Exposure'}</th>
                <th className="whitespace-nowrap px-3 py-3">{locale === 'zh' ? '未修' : 'Active'}</th>
                <th className="whitespace-nowrap px-3 py-3">{locale === 'zh' ? '逾期' : 'Overdue'}</th>
                <th className="whitespace-nowrap px-3 py-3">{locale === 'zh' ? '已修' : 'Resolved'}</th>
                <th className="whitespace-nowrap px-3 py-3">{locale === 'zh' ? '接受/误报' : 'Exc/FP'}</th>
                <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right">{locale === 'zh' ? '复发' : 'Recurred'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {(metrics?.by_system ?? []).map((b) => {
                const sys = systems.find((s) => s.id === b.system_id)
                return (
                  <tr key={b.system_id} className="vn-hover-block">
                    <td className="whitespace-nowrap py-3 pl-4 pr-3">
                      <span className="font-mono font-semibold text-[var(--text)]">{b.system_code}</span>
                      <span className="ml-2 text-[var(--text-2)]">{b.system_name}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[var(--text-2)]">
                      {b.criticality} · {sys?.exposure ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-medium tabular-nums text-[var(--text)]">{b.active_count}</td>
                    <td className="whitespace-nowrap px-3 py-3 font-medium tabular-nums text-[var(--danger-text)]">{b.overdue_count}</td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums text-[var(--primary-text)]">{b.resolved_count}</td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums text-[var(--text-2)]">
                      {b.accepted_risk_count} / {b.false_positive_count}
                    </td>
                    <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right tabular-nums text-[var(--warning-text)]">
                      {b.recurrence_count}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* SLA Policy Editor (Admin only) */}
      {user?.permissions.can_manage_settings && (
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <Shield className="h-4 w-4 text-[var(--primary-text)]" />
              {locale === 'zh' ? '组织与默认 SLA 天数策略' : 'Organization & SLA Policy'}
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={handleSavePolicy}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white vn-hover-primary disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {t('save')}
            </button>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-5">
            <div className="sm:col-span-1">
              <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '组织名称' : 'Org Name'}</label>
              <input value={orgName} onChange={(e) => setOrgName(e.target.value)} className="vn-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">{t('prioCritical')} (d)</label>
              <input type="number" min={1} value={critDays} onChange={(e) => setCritDays(e.target.value)} className="vn-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">{t('prioHigh')} (d)</label>
              <input type="number" min={1} value={highDays} onChange={(e) => setHighDays(e.target.value)} className="vn-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">{t('prioMedium')} (d)</label>
              <input type="number" min={1} value={medDays} onChange={(e) => setMedDays(e.target.value)} className="vn-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">{t('prioLow')} (d)</label>
              <input type="number" min={1} value={lowDays} onChange={(e) => setLowDays(e.target.value)} className="vn-input" />
            </div>
          </div>
        </div>
      )}

      {/* Immutable Audit Trail */}
      {user?.permissions.can_view_audit && (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="border-b border-[var(--separator)] px-4 py-3 text-sm font-semibold text-[var(--text)]">
            {locale === 'zh' ? '不可变审计日志（脱敏）' : 'Immutable Audit Trail (Redacted)'}
          </div>
          <div className="divide-y divide-[var(--separator)]">
            {audits.slice(0, 15).map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="font-medium text-[var(--text)]">{ev.actor_name || 'System'}</span>
                  <span className="ml-1.5 rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                    {ev.entity_type}.{ev.action}
                  </span>
                  {ev.reason && <span className="ml-2 text-[var(--text-2)]">{ev.reason}</span>}
                </div>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-3)]">
                  {ev.created_at.slice(0, 16).replace('T', ' ')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
