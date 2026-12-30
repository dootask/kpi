import { CheckCircle2, ShieldCheck, XCircle } from 'lucide-react'
import { PriorityBadge, StatusBadge } from '@/components/Badges'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ExceptionRecord, UserProfile, VulnInstance } from '@/lib/types'

interface RetestsExceptionsTabProps {
  user: UserProfile | null
  instances: Array<VulnInstance>
  exceptions: Array<ExceptionRecord>
  onSelectInstance: (id: string) => void
  onRefresh: () => void
}

export function RetestsExceptionsTab({
  user,
  instances,
  exceptions,
  onSelectInstance,
  onRefresh,
}: RetestsExceptionsTabProps) {
  const { locale, t } = useI18n()
  const pendingRetest = instances.filter((i) => i.status === 'pending_retest')

  async function handleReview(ex: ExceptionRecord, decision: 'approve' | 'reject') {
    const ok = await confirmAction({
      title:
        decision === 'approve'
          ? locale === 'zh'
            ? '确认批准豁免/误报'
            : 'Approve Exception'
          : locale === 'zh'
            ? '确认驳回申请'
            : 'Reject Exception',
      content:
        decision === 'approve'
          ? locale === 'zh'
            ? `批准后 ${ex.instance_code} 将转入“${ex.type === 'accepted_risk' ? '风险接受' : '误报'}”（不计入已修复，接受到期自动回流待分流）。`
            : `Approve ${ex.type} for ${ex.instance_code}? (Never counted as resolved)`
          : locale === 'zh'
            ? `驳回后 ${ex.instance_code} 将恢复至原处置状态。`
            : `Reject and return ${ex.instance_code} to previous status?`,
      okType: decision === 'approve' ? 'warning' : 'primary',
    })
    if (!ok) return
    try {
      await api.reviewException(ex.id, {
        decision,
        review_note:
          decision === 'approve'
            ? locale === 'zh'
              ? '经独立安全复核批准'
              : 'Approved after independent review'
            : locale === 'zh'
              ? '依据不足，退回处置'
              : 'Insufficient justification',
        expected_version: ex.version,
      })
      void showToast('success', locale === 'zh' ? '审批已生效' : 'Review recorded')
      onRefresh()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  async function handleRevoke(ex: ExceptionRecord) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认撤销风险接受/豁免' : 'Revoke Exception',
      content:
        locale === 'zh'
          ? `撤销后 ${ex.instance_code} 将立即回流为“已分流”状态等待修复。`
          : `Revoking returns ${ex.instance_code} to triaged immediately.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.revokeException(ex.id, {
        reason: locale === 'zh' ? '安全复评撤销豁免，转回修复' : 'Revoked during security review',
        expected_version: ex.version,
      })
      void showToast('success', locale === 'zh' ? '豁免已撤销' : 'Exception revoked')
      onRefresh()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  return (
    <div className="space-y-4">
      {/* Pending Independent Retest */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex items-center gap-2 border-b border-[var(--separator)] px-4 py-3 text-sm font-semibold text-[var(--text)]">
          <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
          {locale === 'zh' ? '待双人独立复测队列' : 'Pending Independent Retests'} ({pendingRetest.length})
        </div>
        {pendingRetest.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {pendingRetest.map((inst) => (
              <button
                key={inst.id}
                type="button"
                onClick={() => onSelectInstance(inst.id)}
                className="flex w-full flex-col justify-between gap-2 px-4 py-3.5 text-left transition-colors vn-hover-block sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-semibold text-[var(--text)]">{inst.instance_code}</span>
                    <PriorityBadge priority={inst.priority} />
                    <StatusBadge status={inst.status} />
                  </div>
                  <div className="mt-1 truncate text-sm font-medium text-[var(--text)]">{inst.title}</div>
                  {inst.last_retest_suggestion && (
                    <div className="mt-1 text-xs text-[var(--primary-text)]">{inst.last_retest_suggestion}</div>
                  )}
                  <div className="mt-1 text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '修复提交人：' : 'Fix submitter: '}
                    {inst.fix_submitter_name || '—'} · {inst.fix_change_ref || '—'}
                  </div>
                </div>
                <span className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]">
                  {t('verifyRetestAction')}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Exceptions & False Positives */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="border-b border-[var(--separator)] px-4 py-3 text-sm font-semibold text-[var(--text)]">
          {locale === 'zh' ? '误报与限期风险接受台账（不计已修复）' : 'False Positives & Risk Exceptions'} ({exceptions.length})
        </div>
        {exceptions.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {exceptions.map((ex) => {
              const canReview =
                ex.status === 'pending' &&
                Boolean(user?.permissions.can_approve_exception) &&
                user?.id !== ex.requester_id
              const canRevoke =
                ex.status === 'approved' && Boolean(user?.permissions.can_approve_exception)
              return (
                <div key={ex.id} className="flex flex-col justify-between gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => onSelectInstance(ex.instance_id)}
                        className="font-mono font-semibold text-[var(--primary-text)] hover:underline"
                      >
                        {ex.instance_code}
                      </button>
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                        {ex.type === 'accepted_risk'
                          ? locale === 'zh'
                            ? '风险接受'
                            : 'Accepted Risk'
                          : locale === 'zh'
                            ? '误报'
                            : 'False Positive'}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                          ex.status === 'pending'
                            ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            : ex.status === 'approved'
                              ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-3)]'
                        }`}
                      >
                        {ex.status}
                      </span>
                      {ex.expires_at && (
                        <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                          {locale === 'zh' ? '到期 ' : 'Expires '}
                          {ex.expires_at}
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-medium text-[var(--text)]">{ex.instance_title}</div>
                    <p className="text-xs text-[var(--text-2)]">{ex.reason}</p>
                    {ex.compensating_control && (
                      <p className="text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '补偿控制：' : 'Control: '}
                        {ex.compensating_control}
                      </p>
                    )}
                    <div className="text-[11px] text-[var(--text-3)]">
                      {locale === 'zh' ? '申请人：' : 'Requester: '}
                      {ex.requester_name}
                      {ex.approver_name ? ` · ${locale === 'zh' ? '审批人：' : 'Approver: '}${ex.approver_name}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {canReview && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleReview(ex, 'approve')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white vn-hover-primary"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t('approve')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReview(ex, 'reject')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          {t('reject')}
                        </button>
                      </>
                    )}
                    {canRevoke && (
                      <button
                        type="button"
                        onClick={() => handleRevoke(ex)}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                      >
                        {t('revoke')}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
