import { useMemo, useState } from 'react'
import { ClipboardList, Clock, UserPlus } from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { api, formatMoney } from '@/lib/api'
import { createFollowupTask, openUserCardSafe, pickSingleUser, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Adjustment, BankLine } from '@/lib/types'

interface ClaimsTabProps {
  lines: BankLine[]
  adjustments: Adjustment[]
  canReconcile: boolean
  onSelectLine: (line: BankLine) => void
  onRefresh: () => Promise<void>
}

export function ClaimsTab({
  lines,
  adjustments,
  canReconcile,
  onSelectLine,
  onRefresh,
}: ClaimsTabProps) {
  const { t } = useI18n()
  const [busyId, setBusyId] = useState('')

  const claimingLines = useMemo(
    () =>
      lines.filter(
        (l) =>
          l.remaining_cents > 0 &&
          (l.status === 'claiming' || l.assignee_id > 0 || l.suspected_duplicate),
      ),
    [lines],
  )

  const buckets = useMemo(() => {
    let b07 = 0
    let b07Amt = 0
    let b830 = 0
    let b830Amt = 0
    let b31 = 0
    let b31Amt = 0
    for (const l of claimingLines) {
      if (l.aging_days <= 7) {
        b07++
        b07Amt += l.remaining_cents
      } else if (l.aging_days <= 30) {
        b830++
        b830Amt += l.remaining_cents
      } else {
        b31++
        b31Amt += l.remaining_cents
      }
    }
    return { b07, b07Amt, b830, b830Amt, b31, b31Amt }
  }, [claimingLines])

  const handleAssign = async (line: BankLine) => {
    const picked = await pickSingleUser(line.assignee_id)
    if (!picked) return
    setBusyId(line.id)
    try {
      await api.assignBankLine(line.id, {
        assignee_id: picked.id,
        assignee_name: picked.nickname,
        assignee_avatar: picked.avatar,
      })
      void showToast('success', `Assigned to ${picked.nickname}`)
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Assign failed')
    } finally {
      setBusyId('')
    }
  }

  const handleTask = async (line: BankLine) => {
    setBusyId(line.id)
    try {
      const taskId = await createFollowupTask({
        name: `[待认领催办] ${line.counterparty || line.id} ${formatMoney(line.remaining_cents, line.currency)}`,
        lines: [
          `银行流水：${line.bank_tx_no || line.id}`,
          `账户：${line.account_name} (${line.account_no_masked})`,
          `交易日：${line.tx_date}（账龄 ${line.aging_days} 天）`,
          `待认领金额：${formatMoney(line.remaining_cents, line.currency)}`,
          `摘要：${line.memo || '—'}`,
        ],
        ownerId: line.assignee_id || undefined,
      })
      if (taskId) {
        await api.linkBankLineTask(line.id, taskId).catch(() => {})
        void showToast('success', `Task #${taskId} created`)
        await onRefresh()
      }
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="space-y-5">
      {/* Aging Buckets */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-3)]">
            <Clock className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{t.claims.aging07}</span>
          </div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--text)]">
            {buckets.b07} <span className="text-sm font-normal text-[var(--text-3)]">({formatMoney(buckets.b07Amt, 'CNY')})</span>
          </div>
        </div>
        <div className="rc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-3)]">
            <Clock className="h-3.5 w-3.5 text-[var(--warning-text)]" />
            <span>{t.claims.aging830}</span>
          </div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--warning-text)]">
            {buckets.b830} <span className="text-sm font-normal text-[var(--text-3)]">({formatMoney(buckets.b830Amt, 'CNY')})</span>
          </div>
        </div>
        <div className="rc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-3)]">
            <Clock className="h-3.5 w-3.5 text-[var(--danger-text)]" />
            <span>{t.claims.aging31}</span>
          </div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--danger-text)]">
            {buckets.b31} <span className="text-sm font-normal text-[var(--text-3)]">({formatMoney(buckets.b31Amt, 'CNY')})</span>
          </div>
        </div>
      </div>

      {/* Claiming Queue */}
      <div className="space-y-2.5">
        <div className="px-1 text-xs font-semibold text-[var(--text-2)]">
          {t.claims.queueTitle} ({claimingLines.length})
        </div>
        {claimingLines.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-sm text-[var(--text-3)]">
            {t.common.empty}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--block)]">
            {claimingLines.map((line) => (
              <div
                key={line.id}
                className="rc-row-hover flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div
                  className="min-w-0 flex-1 cursor-pointer"
                  onClick={() => onSelectLine(line)}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-[var(--text)]">
                      {line.counterparty || '—'}
                    </span>
                    <StatusBadge status={line.status} />
                    <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)] tabular-nums">
                      {line.aging_days}d
                    </span>
                    {line.carry_over_from_period ? (
                      <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] text-[var(--info-text)]">
                        Carry-over {line.carry_over_from_period}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 truncate text-xs text-[var(--text-3)]">
                    {line.tx_date} · {line.account_name} · {line.memo}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
                  <div className="text-right font-semibold tabular-nums text-[var(--warning-text)]">
                    {formatMoney(line.remaining_cents, line.currency)}
                  </div>

                  {/* Assigned User Avatar (20px size-5 per UI_GUIDELINES §5.3) */}
                  {line.assignee_id > 0 ? (
                    <button
                      type="button"
                      onClick={() => void openUserCardSafe(line.assignee_id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] pl-[10px] pr-3 text-xs font-medium text-[var(--text)]"
                    >
                      {line.assignee_avatar ? (
                        <img
                          src={line.assignee_avatar}
                          alt=""
                          className="h-5 w-5 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[11px] font-semibold text-[var(--primary-text)]">
                          {(line.assignee_name || 'U').slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <span className="max-w-[90px] truncate">{line.assignee_name}</span>
                    </button>
                  ) : null}

                  {canReconcile ? (
                    <button
                      type="button"
                      disabled={busyId === line.id}
                      onClick={() => handleAssign(line)}
                      className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>{t.claims.assignBtn}</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    disabled={busyId === line.id}
                    onClick={() => handleTask(line)}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    <span>{t.claims.taskBtn}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Confirmed Adjustments Ledger */}
      <div className="space-y-2.5">
        <div className="px-1 text-xs font-semibold text-[var(--text-2)]">
          {t.claims.adjHistory} ({adjustments.length})
        </div>
        {adjustments.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-8 text-center text-sm text-[var(--text-3)]">
            {t.common.empty}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--block)]">
            {adjustments.map((adj) => (
              <div
                key={adj.id}
                className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--text)]">
                      {(t.adjCat as Record<string, string>)[adj.category] || adj.category}
                    </span>
                    <StatusBadge status={adj.status === 'confirmed' ? 'reconciled' : 'void'} />
                    <span className="text-[var(--text-3)] tabular-nums">{adj.period_key}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[var(--text-3)]">
                    {adj.reason} · {adj.created_by_name}
                  </div>
                </div>
                <div className="shrink-0 font-semibold tabular-nums text-[var(--info-text)]">
                  {formatMoney(adj.signed_amount_cents, adj.currency, true)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
