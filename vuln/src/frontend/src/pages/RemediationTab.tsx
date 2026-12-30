import { Play, Plus, Trash2, Wrench } from 'lucide-react'
import { PriorityBadge, StatusBadge } from '@/components/Badges'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { RemediationPlan, UserProfile, VulnInstance } from '@/lib/types'

interface RemediationTabProps {
  user: UserProfile | null
  plans: Array<RemediationPlan>
  instances: Array<VulnInstance>
  onOpenPlan: () => void
  onSelectInstance: (id: string) => void
  onRefresh: () => void
}

export function RemediationTab({
  user,
  plans,
  instances,
  onOpenPlan,
  onSelectInstance,
  onRefresh,
}: RemediationTabProps) {
  const { locale, t } = useI18n()
  const queue = instances.filter((i) =>
    ['assigned', 'remediating', 'reopened'].includes(i.status),
  )

  async function handleActivate(plan: RemediationPlan) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认激活修复计划' : 'Activate Remediation Plan',
      content:
        locale === 'zh'
          ? `激活计划 ${plan.plan_code}（关联 ${plan.instance_count} 个漏洞实例）将推进待修复项进入修复中状态，各实例仍须单独独立复测关闭。`
          : `Activate plan ${plan.plan_code} (${plan.instance_count} instances)?`,
      okType: 'primary',
    })
    if (!ok) return
    try {
      await api.activatePlan(plan.id, plan.version)
      void showToast('success', locale === 'zh' ? '修复计划已激活' : 'Plan activated')
      onRefresh()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  async function handleDeleteDraft(plan: RemediationPlan) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认删除未激活草稿' : 'Delete Plan Draft',
      content:
        locale === 'zh'
          ? `确认删除草稿计划 ${plan.plan_code}？该操作将写入审计日志。`
          : `Delete draft plan ${plan.plan_code}?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteDraft('remediation_plan', plan.id)
      void showToast('success', locale === 'zh' ? '草稿已删除' : 'Draft deleted')
      onRefresh()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  return (
    <div className="space-y-4">
      {/* Plans Section */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text)]">
          {locale === 'zh' ? '聚合修复计划' : 'Remediation Plans'} ({plans.length})
        </h2>
        {(user?.permissions.can_assign || user?.permissions.can_remediate) && (
          <button
            type="button"
            onClick={onOpenPlan}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white vn-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('newPlan')}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {plans.map((p) => (
          <div key={p.id} className="vn-card-hover flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-[var(--text-2)]">{p.plan_code}</span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                    p.status === 'active'
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  {p.status}
                </span>
              </div>
              <div className="mt-1.5 text-sm font-semibold text-[var(--text)]">{p.title}</div>
              {p.notes && <p className="mt-1 text-xs text-[var(--text-2)]">{p.notes}</p>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-[var(--text-3)]">
              <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                <span>{p.owner_name}</span>
                {p.target_date && <span>目标 {p.target_date}</span>}
                <span>
                  {locale === 'zh' ? '进度 ' : 'Progress '}
                  {p.resolved_count}/{p.instance_count}
                </span>
                {p.change_ref && <span className="font-mono">{p.change_ref}</span>}
              </div>
              {p.status === 'draft' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleActivate(p)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                  >
                    <Play className="h-3 w-3" />
                    {t('activatePlan')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteDraft(p)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2 text-xs text-[var(--danger-text)]"
                    aria-label={t('deleteDraft')}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Active Remediation Queue */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex items-center gap-2 border-b border-[var(--separator)] px-4 py-3 text-sm font-semibold text-[var(--text)]">
          <Wrench className="h-4 w-4 text-[var(--text-3)]" />
          {locale === 'zh' ? '待修复与复发队列' : 'Active Remediation Queue'} ({queue.length})
        </div>
        {queue.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {queue.map((inst) => (
              <button
                key={inst.id}
                type="button"
                onClick={() => onSelectInstance(inst.id)}
                className="flex w-full flex-col justify-between gap-2 px-4 py-3 text-left transition-colors vn-hover-block sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-semibold text-[var(--text)]">{inst.instance_code}</span>
                    <PriorityBadge priority={inst.priority} />
                    <StatusBadge status={inst.status} />
                    {inst.cycle_no > 1 && (
                      <span className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                        {t('cycleLabel')} #{inst.cycle_no}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 truncate text-sm font-medium text-[var(--text)]">{inst.title}</div>
                  {inst.blocked_reason && (
                    <div className="mt-0.5 text-xs text-[var(--warning-text)]">
                      {locale === 'zh' ? '受阻：' : 'Blocked: '}
                      {inst.blocked_reason}
                    </div>
                  )}
                </div>
                <div className="shrink-0 text-left text-xs tabular-nums sm:text-right">
                  <div className={inst.is_overdue ? 'font-semibold text-[var(--danger-text)]' : 'text-[var(--text-2)]'}>
                    SLA {inst.sla_due || '—'}
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {inst.system_code} · {inst.owner_name || '—'}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
