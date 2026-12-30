import { CheckCircle2, GitBranch, Shield } from 'lucide-react'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { CAPAAction, Containment } from '@/lib/types'

interface Props {
  containments: Containment[]
  actions: CAPAAction[]
  onOpenCase: (caseId: string) => void
  onChanged: () => void
}

export function CapaBoardTab({ containments, actions, onOpenCase, onChanged }: Props) {
  const { t, locale } = useI18n()

  const handleQuickComplete = async (act: CAPAAction) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? `确认完成 ${act.action_no}` : `Complete ${act.action_no}`,
      message:
        locale === 'zh'
          ? `确认将 ${act.case_no} 的行动「${act.title}」标记为已完成？`
          : `Mark ${act.action_no} (${act.title}) as completed?`,
    })
    if (!ok) return
    try {
      await api.completeAction(act.id, {
        completion_note: locale === 'zh' ? '执行看板确认完成' : 'Completed from CAPA board',
        version: act.version,
      })
      await showToast('success', locale === 'zh' ? `已完成 ${act.action_no}` : `Completed ${act.action_no}`)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Active Containments */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
            <Shield className="h-4 w-4 text-[var(--warning-text)]" />
            <span>{locale === 'zh' ? '批次遏制与隔离台账' : 'Containment & Quarantine Ledger'}</span>
          </div>
          <span className="text-xs tabular-nums text-[var(--text-3)]">{containments.length}</span>
        </div>

        {containments.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-3)]">{t.common.noData}</div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {containments.map((ct) => (
              <div key={ct.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenCase(ct.case_id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="font-mono font-semibold text-[var(--primary-text)]">
                        {ct.case_no}
                      </span>
                      <span className="truncate text-[var(--text-3)]">{ct.case_title}</span>
                    </div>
                    <div className="mt-1 text-sm font-medium text-[var(--text)]">{ct.scope_object}</div>
                  </button>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      ct.remaining_qty > 0
                        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                        : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    }`}
                  >
                    {t.containmentStatus[ct.status]}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-[var(--text-2)]">
                  <span>{locale === 'zh' ? '隔离' : 'Total'}: {ct.quarantined_qty} {ct.unit}</span>
                  <span className="text-[var(--primary-text)]">
                    {locale === 'zh' ? '已放行' : 'Released'}: {ct.released_qty}
                  </span>
                  {ct.scrapped_qty > 0 ? (
                    <span className="text-[var(--danger-text)]">
                      {locale === 'zh' ? '报废' : 'Scrap'}: {ct.scrapped_qty}
                    </span>
                  ) : null}
                  <span className="font-semibold text-[var(--warning-text)]">
                    {locale === 'zh' ? '剩余隔离' : 'Remaining'}: {ct.remaining_qty}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* CAPA Actions Execution */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
            <GitBranch className="h-4 w-4 text-[var(--info-text)]" />
            <span>{locale === 'zh' ? 'CAPA 纠正预防行动清单' : 'CAPA Action Execution'}</span>
          </div>
          <span className="text-xs tabular-nums text-[var(--text-3)]">{actions.length}</span>
        </div>

        {actions.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-3)]">{t.common.noData}</div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {actions.map((act) => (
              <div key={act.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenCase(act.case_id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-mono font-semibold text-[var(--text)]">{act.action_no}</span>
                      <span className="rounded-md bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                        {t.capaType[act.action_type]}
                      </span>
                      <span className="font-mono text-[var(--text-3)]">{act.case_no}</span>
                    </div>
                    <div className="mt-1 text-sm font-medium text-[var(--text)]">{act.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                      <span>{act.owner_name || '—'}</span>
                      <span className="tabular-nums">{act.due_date || '—'}</span>
                      {act.depends_on_ids.length > 0 ? (
                        <span className="text-[var(--info-text)]">
                          {locale === 'zh'
                            ? `${act.depends_on_ids.length} 项前置依赖`
                            : `${act.depends_on_ids.length} prereq`}
                        </span>
                      ) : null}
                    </div>
                  </button>
                  {act.status === 'completed' ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                      <CheckCircle2 className="h-3 w-3" />
                      {t.capaStatus.completed}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleQuickComplete(act)}
                      className="inline-flex h-7 shrink-0 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                    >
                      {t.detail.completeCapa}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
