import { useEffect, useState } from 'react'
import { ArrowRightLeft, ClipboardList, RotateCcw, UserPlus } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { RightDrawer } from '@/components/RightDrawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api, formatMoney, parseMoneyToCents } from '@/lib/api'
import { confirmAction, createFollowupTask, pickSingleUser, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Adjustment, Allocation, BankLine } from '@/lib/types'

interface LineDetailDrawerProps {
  line: BankLine | null
  open: boolean
  canReconcile: boolean
  onClose: () => void
  onUpdated: () => void
}

export function LineDetailDrawer({
  line,
  open,
  canReconcile,
  onClose,
  onUpdated,
}: LineDetailDrawerProps) {
  const { t } = useI18n()
  const displayLine = useFrozenSnapshot(line, open)

  const [detailLine, setDetailLine] = useState<BankLine | null>(null)
  const [allocations, setAllocations] = useState<Allocation[]>([])
  const [adjustments, setAdjustments] = useState<Adjustment[]>([])
  const [busy, setBusy] = useState(false)

  // Add Adjustment form
  const [adjCategory, setAdjCategory] = useState('bank_fee')
  const [adjAmount, setAdjAmount] = useState('')
  const [adjReason, setAdjReason] = useState('')

  // Claim form
  const [claimRef, setClaimRef] = useState('')
  const [claimNote, setClaimNote] = useState('')

  // Carry-over form
  const [carryPeriod, setCarryPeriod] = useState('')

  const activeLine = open ? (detailLine || displayLine) : displayLine

  useEffect(() => {
    if (!open || !line?.id) return
    let cancelled = false
    setClaimRef(line.business_ref || '')
    setClaimNote(line.claim_note || '')
    // Default next month for carry-over
    if (line.period_key && line.period_key.length === 7) {
      const [y, m] = line.period_key.split('-').map(Number)
      const ny = m === 12 ? y + 1 : y
      const nm = m === 12 ? 1 : m + 1
      setCarryPeriod(`${ny}-${String(nm).padStart(2, '0')}`)
    }
    api
      .getBankLine(line.id)
      .then((res) => {
        if (cancelled) return
        setDetailLine(res.line)
        setAllocations(res.allocations)
        setAdjustments(res.adjustments)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, line?.id, line?.version])

  const reload = async () => {
    if (!activeLine?.id) return
    const res = await api.getBankLine(activeLine.id)
    setDetailLine(res.line)
    setAllocations(res.allocations)
    setAdjustments(res.adjustments)
    onUpdated()
  }

  const handleReverseAlloc = async (alloc: Allocation) => {
    const ok = await confirmAction({
      title: t.detail.reverseConfirmTitle,
      message: `${t.detail.reverseConfirmMsg}\n(${formatMoney(alloc.signed_amount_cents, alloc.currency)})`,
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reverseAllocation(alloc.id, 'UI reversal')
      void showToast('success', 'Reversed via counter-entry')
      await reload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  const handleReverseAdj = async (adj: Adjustment) => {
    const ok = await confirmAction({
      title: t.detail.reverseConfirmTitle,
      message: t.detail.reverseConfirmMsg,
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reverseAdjustment(adj.id, 'UI adjustment reversal')
      void showToast('success', 'Adjustment reversed')
      await reload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  const handleAddAdj = async () => {
    if (!activeLine) return
    const cents = parseMoneyToCents(adjAmount, activeLine.currency)
    if (cents === null || cents === 0) {
      void showToast('warning', 'Enter a non-zero signed amount (e.g. -3.00 or 3.00)')
      return
    }
    setBusy(true)
    try {
      await api.createAdjustment({
        bank_line_id: activeLine.id,
        category: adjCategory,
        signed_amount_cents: cents,
        reason: adjReason || adjCategory,
      })
      setAdjAmount('')
      setAdjReason('')
      void showToast('success', 'Adjustment confirmed')
      await reload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  const handleAssignUser = async () => {
    if (!activeLine) return
    const picked = await pickSingleUser(activeLine.assignee_id)
    if (!picked) return
    setBusy(true)
    try {
      await api.assignBankLine(activeLine.id, {
        assignee_id: picked.id,
        assignee_name: picked.nickname,
        assignee_avatar: picked.avatar,
      })
      void showToast('success', `Assigned to ${picked.nickname}`)
      await reload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitClaim = async () => {
    if (!activeLine) return
    setBusy(true)
    try {
      await api.claimBankLine(activeLine.id, {
        business_ref: claimRef,
        claim_note: claimNote,
      })
      void showToast('success', 'Claim updated')
      await reload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCarryOver = async () => {
    if (!activeLine || !carryPeriod) return
    const ok = await confirmAction({
      title: t.detail.carryOver,
      message: `${activeLine.period_key} → ${carryPeriod}`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.carryOverBankLine(activeLine.id, {
        target_period_key: carryPeriod,
        reason: 'Cross-period in-transit carry-over',
      })
      void showToast('success', `Carried over to ${carryPeriod}`)
      await reload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateTask = async () => {
    if (!activeLine) return
    const taskId = await createFollowupTask({
      name: `[对账认领] ${activeLine.counterparty || activeLine.id} ${formatMoney(activeLine.remaining_cents, activeLine.currency)}`,
      lines: [
        `流水号：${activeLine.bank_tx_no || activeLine.id}`,
        `账户：${activeLine.account_name} (${activeLine.account_no_masked})`,
        `交易日期：${activeLine.tx_date} | 账期：${activeLine.period_key}`,
        `未分配余额：${formatMoney(activeLine.remaining_cents, activeLine.currency)}`,
        `摘要：${activeLine.memo || '—'}`,
      ],
      ownerId: activeLine.assignee_id || undefined,
    })
    if (taskId) {
      await api.linkBankLineTask(activeLine.id, taskId).catch(() => {})
      void showToast('success', `${t.detail.taskLinked} #${taskId}`)
      await reload()
    }
  }

  const locked = activeLine?.status === 'locked'

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t.detail.title}
      subtitle={
        activeLine
          ? `${activeLine.account_name} · ${activeLine.account_no_masked} · ${activeLine.tx_date}`
          : ''
      }
      widthClass="md:w-[600px]"
    >
      {activeLine ? (
        <div className="space-y-5">
          {/* Header summary */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-base font-semibold text-[var(--text)]">
                {activeLine.counterparty || '—'}
              </div>
              <div className="text-xs text-[var(--text-3)]">
                {activeLine.bank_tx_no || activeLine.id} · {activeLine.memo}
              </div>
            </div>
            <StatusBadge status={activeLine.status} />
          </div>

          {/* Exact Balance Formula Bar */}
          <div className="rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="mb-2 text-[11px] font-medium text-[var(--text-3)]">
              {t.detail.balanceFormula}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <div className="text-xs text-[var(--text-3)]">{t.common.amount}</div>
                <div className="mt-0.5 text-sm font-semibold tabular-nums">
                  {formatMoney(activeLine.amount_cents, activeLine.currency)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-3)]">{t.common.allocated}</div>
                <div className="mt-0.5 text-sm font-semibold text-[var(--primary-text)] tabular-nums">
                  {formatMoney(activeLine.allocated_cents, activeLine.currency)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-3)]">{t.common.adjusted}</div>
                <div className="mt-0.5 text-sm font-semibold text-[var(--info-text)] tabular-nums">
                  {formatMoney(activeLine.adjusted_cents, activeLine.currency, true)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-3)]">{t.common.remaining}</div>
                <div className="mt-0.5 text-sm font-semibold text-[var(--warning-text)] tabular-nums">
                  {formatMoney(activeLine.remaining_cents, activeLine.currency)}
                </div>
              </div>
            </div>
          </div>

          {/* Quick Actions: Assign + Task */}
          <div className="flex flex-wrap items-center gap-2">
            {canReconcile && !locked ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleAssignUser}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>
                  {activeLine.assignee_name
                    ? `${t.detail.assignOwner}: ${activeLine.assignee_name}`
                    : t.detail.assignOwner}
                </span>
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={handleCreateTask}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span>
                {activeLine.task_id > 0
                  ? `${t.detail.taskLinked} #${activeLine.task_id}`
                  : t.detail.createTask}
              </span>
            </button>
          </div>

          {/* Allocations Ledger */}
          <div>
            <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {t.detail.ledger} ({allocations.length})
            </div>
            {allocations.length === 0 ? (
              <div className="rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs text-[var(--text-3)]">
                {t.common.empty}
              </div>
            ) : (
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {allocations.map((al) => (
                  <div key={al.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text)]">
                        {al.allocation_type === 'reversal'
                          ? 'Reversal / 冲正'
                          : al.allocation_type === 'internal_transfer'
                            ? 'Internal Transfer / 内部划转'
                            : al.open_item_doc_no || al.open_item_id}
                      </div>
                      <div className="truncate text-[var(--text-3)]">
                        {al.created_by_name} · {al.note || al.created_at.slice(0, 10)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`font-semibold tabular-nums ${
                          al.signed_amount_cents < 0
                            ? 'text-[var(--danger-text)]'
                            : 'text-[var(--primary-text)]'
                        }`}
                      >
                        {formatMoney(al.signed_amount_cents, al.currency, true)}
                      </span>
                      {canReconcile && !locked && !al.is_reversed && al.allocation_type !== 'reversal' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleReverseAlloc(al)}
                          className="inline-flex items-center gap-1 rounded-md bg-[var(--danger-soft)] px-2 py-1 text-[11px] font-medium text-[var(--danger-text)] hover:opacity-85"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>{t.detail.reverse}</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Adjustments Ledger */}
          <div>
            <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {t.detail.adjustments} ({adjustments.length})
            </div>
            {adjustments.length > 0 ? (
              <div className="mb-3 divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {adjustments.map((adj) => (
                  <div key={adj.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text)]">
                        {(t.adjCat as Record<string, string>)[adj.category] || adj.category}
                      </div>
                      <div className="truncate text-[var(--text-3)]">{adj.reason}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-semibold tabular-nums">
                        {formatMoney(adj.signed_amount_cents, adj.currency, true)}
                      </span>
                      {canReconcile && !locked && adj.status === 'confirmed' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleReverseAdj(adj)}
                          className="rounded-md bg-[var(--danger-soft)] px-2 py-1 text-[11px] font-medium text-[var(--danger-text)]"
                        >
                          {t.detail.reverse}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {canReconcile && !locked ? (
              <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                <div className="text-xs font-medium text-[var(--text-2)]">
                  {t.detail.addAdjTitle}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <AppSelect
                    value={adjCategory}
                    onValueChange={setAdjCategory}
                    options={[
                      { value: 'bank_fee', label: t.adjCat.bank_fee },
                      { value: 'refund', label: t.adjCat.refund },
                      { value: 'rounding', label: t.adjCat.rounding },
                      { value: 'fx_diff', label: t.adjCat.fx_diff },
                      { value: 'interest', label: t.adjCat.interest },
                      { value: 'other', label: t.adjCat.other },
                    ]}
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="-3.00 / +5.00"
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    className="rc-input tabular-nums"
                  />
                  <input
                    type="text"
                    placeholder={t.common.reason}
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    className="rc-input"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleAddAdj}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-50"
                >
                  {t.common.confirm}
                </button>
              </div>
            ) : null}
          </div>

          {/* Claim submission */}
          {!locked && activeLine.remaining_cents > 0 ? (
            <div className="space-y-2 border-t border-[var(--separator)] pt-3">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                {t.detail.submitClaim}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Order / Invoice Ref"
                  value={claimRef}
                  onChange={(e) => setClaimRef(e.target.value)}
                  className="rc-input"
                />
                <input
                  type="text"
                  placeholder={t.common.reason}
                  value={claimNote}
                  onChange={(e) => setClaimNote(e.target.value)}
                  className="rc-input"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleSubmitClaim}
                className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                {t.common.submit}
              </button>
            </div>
          ) : null}

          {/* Carry-over */}
          {canReconcile && !locked && activeLine.remaining_cents > 0 ? (
            <div className="space-y-2 border-t border-[var(--separator)] pt-3">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                {t.detail.carryOver}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="YYYY-MM"
                  value={carryPeriod}
                  onChange={(e) => setCarryPeriod(e.target.value)}
                  className="rc-input max-w-[140px] tabular-nums"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCarryOver}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>{t.detail.carryOver}</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </RightDrawer>
  )
}
