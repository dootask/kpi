import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Lock,
  Pencil,
  Plus,
  Printer,
  Unlock,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { RightDrawer } from '@/components/RightDrawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api, downloadWithAuth, formatMoney, parseMoneyToCents } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Account, PeriodVariance } from '@/lib/types'

interface CloseReportsTabProps {
  periods: PeriodVariance[]
  accounts: Account[]
  canReconcile: boolean
  canClose: boolean
  onRefresh: () => Promise<void>
}

export function CloseReportsTab({
  periods,
  accounts,
  canReconcile,
  canClose,
  onRefresh,
}: CloseReportsTabProps) {
  const { t } = useI18n()
  const [selectedId, setSelectedId] = useState(periods[0]?.period.id || '')
  const [busy, setBusy] = useState(false)

  // Edit Balances Drawer
  const [editOpen, setEditOpen] = useState(false)
  const [editOpening, setEditOpening] = useState('')
  const [editStmtClosing, setEditStmtClosing] = useState('')
  const [editBookClosing, setEditBookClosing] = useState('')
  const [editBookInTransit, setEditBookInTransit] = useState('')
  const [editNote, setEditNote] = useState('')

  // Reopen Drawer
  const [reopenOpen, setReopenOpen] = useState(false)
  const [reopenMode, setReopenMode] = useState<'reopen' | 'next_period_reversal'>('reopen')
  const [reopenReason, setReopenReason] = useState('')

  // New Period Drawer
  const [createOpen, setCreateOpen] = useState(false)
  const [newAccId, setNewAccId] = useState(accounts[0]?.id || '')
  const [newPeriodKey, setNewPeriodKey] = useState('2027-01')
  const [newStmtClosing, setNewStmtClosing] = useState('')
  const [newBookClosing, setNewBookClosing] = useState('')

  useEffect(() => {
    if (!selectedId && periods.length > 0) {
      setSelectedId(periods[0].period.id)
    }
  }, [periods, selectedId])

  const active = periods.find((p) => p.period.id === selectedId) || periods[0] || null
  const currency = active?.account.currency || 'CNY'
  const minor = active?.account.minor_unit ?? 2
  const toDecimalStr = (cents: number) => (cents / Math.pow(10, minor)).toFixed(minor)

  const openEditDrawer = () => {
    if (!active) return
    setEditOpening(toDecimalStr(active.period.opening_balance_cents))
    setEditStmtClosing(toDecimalStr(active.period.statement_closing_cents))
    setEditBookClosing(toDecimalStr(active.period.book_closing_cents))
    setEditBookInTransit(toDecimalStr(active.period.book_in_transit_cents))
    setEditNote(active.period.variance_note || '')
    setEditOpen(true)
  }

  const handleSaveBalances = async () => {
    if (!active) return
    const op = parseMoneyToCents(editOpening, currency)
    const sc = parseMoneyToCents(editStmtClosing, currency)
    const bc = parseMoneyToCents(editBookClosing, currency)
    const bit = parseMoneyToCents(editBookInTransit, currency) ?? 0
    if (op === null || sc === null || bc === null) {
      void showToast('warning', 'Please enter valid numbers')
      return
    }
    setBusy(true)
    try {
      await api.updatePeriod(active.period.id, {
        opening_balance_cents: op,
        statement_closing_cents: sc,
        book_closing_cents: bc,
        book_in_transit_cents: bit,
        variance_note: editNote,
      })
      setEditOpen(false)
      void showToast('success', 'Period balances updated')
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Update failed')
    } finally {
      setBusy(false)
    }
  }

  const handleClosePeriod = async () => {
    if (!active) return
    const ok = await confirmAction({
      title: t.reports.closePeriod,
      message: `${active.account.name} (${active.period.period_key})\nLock all reconciled bank lines and freeze unmatched snapshot?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.closePeriod(active.period.id, active.period.variance_note || '')
      void showToast('success', `Period ${active.period.period_key} closed & locked`)
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Close blocked')
    } finally {
      setBusy(false)
    }
  }

  const handleReopen = async () => {
    if (!active) return
    if (!reopenReason.trim()) {
      void showToast('warning', 'Reopen reason is mandatory')
      return
    }
    setBusy(true)
    try {
      await api.reopenPeriod(active.period.id, {
        reason: reopenReason.trim(),
        mode: reopenMode,
      })
      setReopenOpen(false)
      setReopenReason('')
      void showToast('success', 'Reopen / reversal recorded')
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Reopen failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCreatePeriod = async () => {
    const accId = newAccId || accounts[0]?.id
    if (!accId || newPeriodKey.length !== 7) {
      void showToast('warning', 'Select account and YYYY-MM period')
      return
    }
    const acc = accounts.find((a) => a.id === accId)
    const cur = acc?.currency || 'CNY'
    setBusy(true)
    try {
      const created = await api.createPeriod({
        account_id: accId,
        period_key: newPeriodKey,
        statement_closing_cents: parseMoneyToCents(newStmtClosing, cur) ?? 0,
        book_closing_cents: parseMoneyToCents(newBookClosing, cur) ?? 0,
      })
      setCreateOpen(false)
      setSelectedId(created.period.id)
      void showToast('success', `Period ${newPeriodKey} created`)
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Create period failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-64">
            <AppSelect
              value={active?.period.id || ''}
              onValueChange={setSelectedId}
              placeholder={t.reports.periodSelect}
              options={periods.map((p) => ({
                value: p.period.id,
                label: `${p.period.period_key} · ${p.account.name} (${p.account.currency})`,
              }))}
            />
          </div>
          {canReconcile ? (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] rc-pill-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t.reports.createPeriod}</span>
            </button>
          ) : null}
        </div>

        {active ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void downloadWithAuth(
                  `/exports/period/${active.period.id}?format=csv`,
                  `reconcile_period_${active.period.period_key}.csv`,
                ).catch((e) => showToast('error', String(e)))
              }
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] rc-pill-hover hover:text-[var(--text)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void downloadWithAuth(
                  `/exports/period/${active.period.id}?format=xlsx`,
                  `reconcile_period_${active.period.period_key}.xlsx`,
                ).catch((e) => showToast('error', String(e)))
              }
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] rc-pill-hover hover:text-[var(--text)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>XLSX</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] rc-pill-hover hover:text-[var(--text)]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{t.common.printA4}</span>
            </button>
            {canReconcile && active.period.status !== 'closed' ? (
              <button
                type="button"
                onClick={openEditDrawer}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>{t.reports.editBalances}</span>
              </button>
            ) : null}
            {canClose && active.period.status !== 'closed' ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleClosePeriod}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-50"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>{t.reports.closePeriod}</span>
              </button>
            ) : null}
            {canClose && active.period.status === 'closed' ? (
              <button
                type="button"
                onClick={() => setReopenOpen(true)}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3.5 text-xs font-medium text-[var(--warning-text)]"
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>{t.reports.reopenPeriod}</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {active ? (
        <div className="space-y-4">
          {/* Balance Reconciliation Statement (also cleanly formatted for A4 Print!) */}
          <div className="rounded-2xl bg-[var(--block)] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--separator)] pb-4">
              <div>
                <div className="text-base font-semibold text-[var(--text)]">
                  {t.reports.balanceSheetTitle} · {active.period.period_key}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-3)]">
                  <span>{active.account.entity_name}</span>
                  <span>{active.account.name}</span>
                  <span className="font-mono tabular-nums">{active.account.account_no_masked}</span>
                  <span>{active.account.currency}</span>
                </div>
              </div>
              <StatusBadge status={active.period.status} />
            </div>

            {/* Close Readiness / Blockers Banner */}
            <div className="mt-4">
              {active.close_blockers.length > 0 ? (
                <div className="space-y-1.5 rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
                  {active.close_blockers.map((msg, i) => (
                    <div key={i} className="flex items-start gap-2 font-medium">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{msg}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] p-3.5 text-xs font-medium text-[var(--primary-text)]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{t.reports.readyToClose}</span>
                </div>
              )}
            </div>

            {/* Two-Column Reconciliation Figures */}
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-[var(--text-2)]">{t.reports.openingBal}</span>
                  <span className="font-semibold tabular-nums">
                    {formatMoney(active.period.opening_balance_cents, currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-2)]">{t.reports.expectedOpening}</span>
                  <span className="tabular-nums text-[var(--text-2)]">
                    {formatMoney(active.expected_opening_cents, currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-2)]">{t.reports.openingDiff}</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      active.opening_diff_cents !== 0
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--primary-text)]'
                    }`}
                  >
                    {formatMoney(active.opening_diff_cents, currency, true)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[var(--separator)] pt-2">
                  <span className="text-[var(--text-2)]">{t.reports.netInflow}</span>
                  <span className="tabular-nums">
                    {formatMoney(active.period_net_inflow_cents, currency, true)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-2)]">{t.reports.statementClosing}</span>
                  <span className="font-semibold tabular-nums">
                    {formatMoney(active.period.statement_closing_cents, currency)}
                  </span>
                </div>
              </div>

              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-[var(--text-2)]">{t.reports.bookClosing}</span>
                  <span className="font-semibold tabular-nums">
                    {formatMoney(active.period.book_closing_cents, currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-2)]">{t.reports.bankInTransit}</span>
                  <span className="tabular-nums">
                    {formatMoney(active.bank_in_transit_cents, currency, true)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-2)]">{t.reports.bookInTransit}</span>
                  <span className="tabular-nums">
                    {formatMoney(active.book_in_transit_cents, currency, true)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[var(--separator)] pt-2">
                  <span className="text-[var(--text-2)]">{t.reports.adjustedBank}</span>
                  <span className="font-semibold tabular-nums">
                    {formatMoney(active.adjusted_bank_cents, currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-2)]">{t.reports.adjustedBook}</span>
                  <span className="font-semibold tabular-nums">
                    {formatMoney(active.adjusted_book_cents, currency)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[var(--separator)] pt-2">
                  <span className="font-semibold text-[var(--text)]">{t.reports.variance}</span>
                  <span
                    className={`font-bold tabular-nums ${
                      active.variance_cents !== 0
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--primary-text)]'
                    }`}
                  >
                    {formatMoney(active.variance_cents, currency, true)}
                  </span>
                </div>
              </div>
            </div>

            {active.period.variance_note || active.period.reopen_reason ? (
              <div className="mt-3 space-y-1 text-xs text-[var(--text-2)]">
                {active.period.variance_note ? (
                  <div>Note: {active.period.variance_note}</div>
                ) : null}
                {active.period.reopen_reason ? (
                  <div className="text-[var(--warning-text)]">
                    Reopen/Reversal Record: {active.period.reopen_reason}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Print signature footer */}
            <div className="mt-6 hidden justify-between border-t border-black/20 pt-4 text-xs print-only">
              <span>Accountant: ___________________</span>
              <span>Reviewer: {active.period.reviewed_by_name || '___________________'}</span>
              <span>Account: {active.account.account_no_masked}</span>
            </div>
          </div>

          {/* Unmatched Snapshot Table */}
          <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
            <div className="border-b border-[var(--separator)] px-4 py-3 text-xs font-semibold text-[var(--text-2)]">
              {t.reports.unmatchedSnapshot} ({active.unmatched_lines.length})
            </div>
            {active.unmatched_lines.length === 0 ? (
              <div className="py-8 text-center text-sm text-[var(--text-3)]">
                {t.common.empty}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="whitespace-nowrap py-2.5 pl-4 pr-3">{t.common.date}</th>
                      <th className="whitespace-nowrap px-3 py-2.5">{t.common.counterparty}</th>
                      <th className="whitespace-nowrap px-3 py-2.5">{t.common.memo}</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right">{t.common.remaining}</th>
                      <th className="whitespace-nowrap py-2.5 pl-3 pr-4">{t.common.status}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {active.unmatched_lines.map((l) => (
                      <tr key={l.id}>
                        <td className="whitespace-nowrap py-2.5 pl-4 pr-3 tabular-nums">{l.tx_date}</td>
                        <td className="px-3 py-2.5 font-medium">{l.counterparty}</td>
                        <td className="max-w-[260px] truncate px-3 py-2.5 text-[var(--text-3)]">{l.memo}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">
                          {l.direction === 'in' ? '+' : '-'}
                          {formatMoney(l.remaining_cents, l.currency)}
                        </td>
                        <td className="whitespace-nowrap py-2.5 pl-3 pr-4">
                          <StatusBadge status={l.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-sm text-[var(--text-3)]">
          {t.common.empty}
        </div>
      )}

      {/* Edit Balances Drawer */}
      <RightDrawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={t.reports.editBalances}
        subtitle={active ? `${active.account.name} · ${active.period.period_key}` : ''}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveBalances}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              {t.common.save}
            </button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.reports.openingBal}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={editOpening}
              onChange={(e) => setEditOpening(e.target.value)}
              className="rc-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.reports.statementClosing}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={editStmtClosing}
              onChange={(e) => setEditStmtClosing(e.target.value)}
              className="rc-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.reports.bookClosing}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={editBookClosing}
              onChange={(e) => setEditBookClosing(e.target.value)}
              className="rc-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.reports.bookInTransit}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={editBookInTransit}
              onChange={(e) => setEditBookInTransit(e.target.value)}
              className="rc-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.common.reason}
            </label>
            <textarea
              rows={3}
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              className="rc-textarea"
            />
          </div>
        </div>
      </RightDrawer>

      {/* Reopen / Next-Month Reversal Drawer */}
      <RightDrawer
        open={reopenOpen}
        onClose={() => setReopenOpen(false)}
        title={t.reports.reopenPeriod}
        subtitle={active ? `${active.account.name} · ${active.period.period_key}` : ''}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReopenOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleReopen}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--danger)] px-4 text-sm font-medium text-white hover:bg-[var(--danger-hover)]"
            >
              {t.common.confirm}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Mode</label>
            <AppSelect
              value={reopenMode}
              onValueChange={(v) => setReopenMode(v as 'reopen' | 'next_period_reversal')}
              options={[
                { value: 'reopen', label: t.reports.reopenModeReopen },
                { value: 'next_period_reversal', label: t.reports.reopenModeNext },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.common.reason} *
            </label>
            <textarea
              rows={4}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="Explain why this closed period is being reopened or reversed..."
              className="rc-textarea"
            />
          </div>
        </div>
      </RightDrawer>

      {/* New Period Drawer */}
      <RightDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t.reports.createPeriod}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleCreatePeriod}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              {t.common.save}
            </button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.common.account}
            </label>
            <AppSelect
              value={newAccId || accounts[0]?.id || ''}
              onValueChange={setNewAccId}
              options={accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              Period (YYYY-MM)
            </label>
            <input
              type="text"
              value={newPeriodKey}
              onChange={(e) => setNewPeriodKey(e.target.value)}
              className="rc-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.reports.statementClosing}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={newStmtClosing}
              onChange={(e) => setNewStmtClosing(e.target.value)}
              className="rc-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.reports.bookClosing}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={newBookClosing}
              onChange={(e) => setNewBookClosing(e.target.value)}
              className="rc-input tabular-nums"
            />
          </div>
        </div>
      </RightDrawer>
    </div>
  )
}
