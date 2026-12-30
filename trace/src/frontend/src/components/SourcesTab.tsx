import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react'
import { api, downloadWithAuth } from '@/lib/api'
import { confirmAction, pickSingleUser, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { MeResponse, OutboxEvent, RoleBinding, SourceRecord } from '@/lib/types'

interface SourcesTabProps {
  me: MeResponse | null
  sources: SourceRecord[]
  outbox: OutboxEvent[]
  roles: RoleBinding[]
  onChanged: () => void
}

export function SourcesTab({
  me,
  sources,
  outbox,
  roles,
  onChanged,
}: SourcesTabProps) {
  const { locale, t } = useI18n()
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const [retryingId, setRetryingId] = useState<string | null>(null)

  const handleResolveConflict = async (sr: SourceRecord) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? '裁决来源冲突' : 'Resolve Source Conflict',
      message:
        locale === 'zh'
          ? `确认将冲突记录 ${sr.source_system}/${sr.external_id} (v${sr.source_version}) 标记为已裁决，并同步清除关联批次 ${sr.lot_no} 的冲突标黄？`
          : `Mark conflict ${sr.source_system}/${sr.external_id} (v${sr.source_version}) as resolved and clear the lot conflict alert?`,
      confirmText: locale === 'zh' ? '确认裁决' : 'Resolve',
    })
    if (!ok) return
    setResolvingId(sr.id)
    try {
      await api.resolveSource(
        sr.id,
        locale === 'zh'
          ? '质量/管理员复核确认以实称入库账为准，忽略冲突版本差异'
          : 'Reviewed and confirmed canonical warehouse weight record',
        true,
      )
      await showToast('success', locale === 'zh' ? '来源冲突已裁决' : 'Conflict resolved')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setResolvingId(null)
    }
  }

  const handleRetryOutbox = async (ev: OutboxEvent) => {
    setRetryingId(ev.id)
    try {
      await api.retryOutbox(ev.id)
      await showToast('success', locale === 'zh' ? 'Outbox 事件重试成功' : 'Outbox retried')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setRetryingId(null)
    }
  }

  const handleAddRoleBinding = async () => {
    const picked = await pickSingleUser()
    if (!picked) {
      await showToast('info', locale === 'zh' ? '未选择成员（请在宿主环境内操作）' : 'No member selected')
      return
    }
    try {
      await api.upsertRole(picked.id, {
        user_name: picked.nickname,
        roles: ['quality', 'engineer'],
        supplier_scope: '',
        factory_scope: '',
      })
      await showToast('success', locale === 'zh' ? `已授权 ${picked.nickname}` : `Granted roles to ${picked.nickname}`)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleExportAudit = async () => {
    try {
      await downloadWithAuth('/exports/audit', 'trace-audit-ledger.csv')
      await showToast('success', locale === 'zh' ? '已导出不可变审计账本 CSV' : 'Audit CSV exported')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      {/* Source Deduplication & Conflict Queue */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-[var(--text)]">
              {locale === 'zh' ? '来源去重与冲突队列' : 'Source Deduplication & Conflict Queue'}
            </div>
            <div className="text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '按 (source_system, external_id, version) 幂等去重；异载冲突挂起不覆盖原账'
                : 'Deduplicated by (source_system, external_id, version); conflicts are queued without overwriting ledger'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleExportAudit}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{locale === 'zh' ? '导出审计事件账' : 'Export Audit CSV'}</span>
          </button>
        </div>

        {sources.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-3)]">{t.common.empty}</div>
        ) : (
          <div className="space-y-2">
            {sources.map((sr) => (
              <div
                key={sr.id}
                className={`flex flex-col gap-2 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between ${
                  sr.status === 'conflict' ? 'bg-[var(--warning-soft)]/75' : 'bg-[var(--block-2)]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-[var(--text)]">
                      {sr.source_system} / {sr.external_id} (v{sr.source_version})
                    </span>
                    <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]">
                      P{sr.priority}
                    </span>
                    {sr.lot_no ? (
                      <span className="font-mono text-[var(--text-2)]">{sr.lot_no}</span>
                    ) : null}
                    {sr.status === 'conflict' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warning-text)]">
                        <AlertTriangle className="h-3 w-3" />
                        <span>{locale === 'zh' ? '待裁决冲突' : 'Conflict'}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>{sr.status}</span>
                      </span>
                    )}
                  </div>
                  {sr.conflict_reason ? (
                    <div className="mt-1 text-xs text-[var(--warning-text)]">{sr.conflict_reason}</div>
                  ) : null}
                  {sr.resolution_note ? (
                    <div className="mt-1 text-xs text-[var(--primary-text)]">
                      {locale === 'zh' ? '裁决说明：' : 'Resolution: '}{sr.resolution_note} ({sr.resolved_by_name})
                    </div>
                  ) : null}
                </div>
                {sr.status === 'conflict' && me?.permissions.can_approve_recall ? (
                  <button
                    type="button"
                    disabled={resolvingId === sr.id}
                    onClick={() => void handleResolveConflict(sr)}
                    className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
                  >
                    {locale === 'zh' ? '裁决并清除预警' : 'Resolve Conflict'}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Local Transactional Outbox */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 text-sm font-semibold text-[var(--text)]">
          {locale === 'zh' ? '本地事务 Outbox 队列' : 'Local Transactional Outbox'}
        </div>
        {outbox.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--text-3)]">{t.common.empty}</div>
        ) : (
          <div className="space-y-2">
            {outbox.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-col gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-[var(--text)]">{ev.topic}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        ev.status === 'failed'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      }`}
                    >
                      {ev.status} ({ev.attempts}x)
                    </span>
                    <span className="text-[var(--text-3)]">{ev.updated_at.slice(0, 19).replace('T', ' ')}</span>
                  </div>
                  {ev.last_error ? (
                    <div className="mt-1 text-xs text-[var(--danger-text)]">{ev.last_error}</div>
                  ) : null}
                </div>
                {ev.status === 'failed' ? (
                  <button
                    type="button"
                    disabled={retryingId === ev.id}
                    onClick={() => void handleRetryOutbox(ev)}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{locale === 'zh' ? '重试投递' : 'Retry'}</span>
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Role & Scope Governance */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
            <span>{locale === 'zh' ? '角色授权与供应商范围隔离' : 'Roles & Supplier Scope Isolation'}</span>
          </div>
          {me?.permissions.can_manage_config ? (
            <button
              type="button"
              onClick={() => void handleAddRoleBinding()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>{locale === 'zh' ? '选择成员授权' : 'Assign Role'}</span>
            </button>
          ) : null}
        </div>
        <div className="text-xs text-[var(--text-2)]">
          {locale === 'zh' ? '当前账号角色：' : 'Your Roles: '}
          <span className="font-medium text-[var(--text)]">{me?.user.roles.join(', ') || '—'}</span>
          {me?.user.supplier_scope ? (
            <span className="ml-3 rounded bg-[var(--warning-soft)] px-2 py-0.5 text-[var(--warning-text)]">
              {locale === 'zh' ? '限定供应商范围' : 'Supplier Scope'}: {me.user.supplier_scope}
            </span>
          ) : null}
        </div>
        {roles.length > 0 ? (
          <div className="mt-3 space-y-1.5">
            {roles.map((r) => (
              <div key={r.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs">
                <span className="font-medium text-[var(--text)]">{r.user_name || `User #${r.user_id}`}</span>
                <div className="flex flex-wrap items-center gap-2 text-[var(--text-2)]">
                  <span>{r.roles.join(', ')}</span>
                  {r.supplier_scope ? (
                    <span className="rounded bg-[var(--info-soft)] px-1.5 py-0.5 text-[var(--info-text)]">
                      {r.supplier_scope}
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}
