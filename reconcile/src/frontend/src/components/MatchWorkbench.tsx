import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCheck,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import { api, ApiError, formatMoney, parseMoneyToCents } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { BankLine, LineSuggestion, MatchCandidate, OpenItem } from '@/lib/types'

interface MatchWorkbenchProps {
  bankLines: BankLine[]
  openItems: OpenItem[]
  suggestions: LineSuggestion[]
  autoConfirmableCount: number
  canReconcile: boolean
  accountFilter: string
  periodFilter: string
  onRefresh: () => Promise<void>
  onOpenDetail: (line: BankLine) => void
}

export function MatchWorkbench({
  bankLines,
  openItems,
  suggestions,
  autoConfirmableCount,
  canReconcile,
  accountFilter,
  periodFilter,
  onRefresh,
  onOpenDetail,
}: MatchWorkbenchProps) {
  const { t } = useI18n()
  const unmatchedLines = useMemo(
    () =>
      bankLines.filter(
        (l) => l.remaining_cents > 0 && l.status !== 'reconciled' && l.status !== 'locked',
      ),
    [bankLines],
  )
  const unsettledItems = useMemo(
    () =>
      openItems.filter(
        (oi) => (oi.status === 'open' || oi.status === 'partial') && oi.remaining_cents > 0,
      ),
    [openItems],
  )

  const suggestionByLine = useMemo(() => {
    const m = new Map<string, LineSuggestion>()
    for (const s of suggestions) m.set(s.bank_line_id, s)
    return m
  }, [suggestions])

  // Preserved selection state across mobile pane switches!
  const [mobilePane, setMobilePane] = useState<'bank' | 'items'>('bank')
  const [selectedLineId, setSelectedLineId] = useState<string>(unmatchedLines[0]?.id || '')
  const [selectedItemAmounts, setSelectedItemAmounts] = useState<Record<string, number>>({})
  const [adjEnabled, setAdjEnabled] = useState(false)
  const [adjCategory, setAdjCategory] = useState('bank_fee')
  const [adjAmountText, setAdjAmountText] = useState('')
  const [adjReason, setAdjReason] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const selectedLine =
    unmatchedLines.find((l) => l.id === selectedLineId) || unmatchedLines[0] || null
  const activeSuggestion = selectedLine ? suggestionByLine.get(selectedLine.id) : undefined

  const filteredItems = useMemo(() => {
    if (!selectedLine) return unsettledItems
    return unsettledItems.filter(
      (oi) =>
        oi.currency.toUpperCase() === selectedLine.currency.toUpperCase() &&
        oi.direction === selectedLine.direction,
    )
  }, [selectedLine, unsettledItems])

  const selectedItemIds = Object.keys(selectedItemAmounts).filter(
    (id) => selectedItemAmounts[id] > 0 && unsettledItems.some((oi) => oi.id === id),
  )

  const selectedItemsTotal = selectedItemIds.reduce(
    (sum, id) => sum + (selectedItemAmounts[id] || 0),
    0,
  )

  const currency = selectedLine?.currency || 'CNY'
  const adjCents = adjEnabled ? (parseMoneyToCents(adjAmountText, currency) ?? 0) : 0
  const bankRemaining = selectedLine?.remaining_cents ?? 0
  const resultingRemaining = bankRemaining - selectedItemsTotal - adjCents

  const handleSelectLine = (line: BankLine) => {
    setSelectedLineId(line.id)
    setSelectedItemAmounts({})
    setAdjEnabled(false)
    setAdjAmountText('')
    setAdjReason('')
  }

  const toggleItem = (oi: OpenItem) => {
    setSelectedItemAmounts((prev) => {
      const next = { ...prev }
      if (next[oi.id]) {
        delete next[oi.id]
      } else {
        next[oi.id] = oi.remaining_cents
      }
      return next
    })
  }

  const applyCandidate = (cand: MatchCandidate) => {
    const next: Record<string, number> = {}
    for (const oi of cand.open_items) {
      next[oi.id] = oi.remaining_cents
    }
    setSelectedItemAmounts(next)
    if (cand.suggested_adjustment_category && cand.suggested_adjustment_cents) {
      setAdjEnabled(true)
      setAdjCategory(cand.suggested_adjustment_category)
      const val = (cand.suggested_adjustment_cents / (currency === 'JPY' ? 1 : 100)).toFixed(
        currency === 'JPY' ? 0 : 2,
      )
      setAdjAmountText(val)
      setAdjReason(
        cand.suggested_adjustment_category === 'bank_fee'
          ? '支付渠道/银行手续费'
          : cand.suggested_adjustment_category,
      )
    } else {
      setAdjEnabled(false)
      setAdjAmountText('')
      setAdjReason('')
    }
  }

  const handleConfirmMatch = async () => {
    if (!selectedLine) return
    if (selectedItemIds.length === 0 && (!adjEnabled || adjCents === 0)) {
      void showToast('warning', 'Select at least one open item or adjustment')
      return
    }
    if (resultingRemaining < 0) {
      void showToast(
        'error',
        `Over-allocated by ${formatMoney(-resultingRemaining, currency)}. Adjust split amounts or add fee adjustment.`,
      )
      return
    }
    setBusy(true)
    try {
      await api.createAllocation({
        bank_line_id: selectedLine.id,
        expected_version: selectedLine.version,
        items: selectedItemIds.map((id) => ({
          open_item_id: id,
          amount_cents: selectedItemAmounts[id],
        })),
        adjustments:
          adjEnabled && adjCents !== 0
            ? [
                {
                  category: adjCategory,
                  signed_amount_cents: adjCents,
                  reason: adjReason || adjCategory,
                },
              ]
            : [],
        note: note || undefined,
      })
      void showToast('success', 'Reconciliation posted')
      setSelectedItemAmounts({})
      setAdjEnabled(false)
      setAdjAmountText('')
      setAdjReason('')
      setNote('')
      await onRefresh()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        void showToast('warning', `Conflict (409): ${err.message} — refreshing latest state`)
        await onRefresh()
      } else {
        void showToast('error', err instanceof Error ? err.message : 'Match failed')
      }
    } finally {
      setBusy(false)
    }
  }

  const handleBatchConfirm = async () => {
    const ok = await confirmAction({
      title: t.workbench.batchConfirmTitle,
      message: `${t.workbench.batchConfirmDesc}\n\n${t.workbench.autoReady}: ${autoConfirmableCount}`,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.batchConfirm({
        account_id: accountFilter !== 'all' ? accountFilter : undefined,
        period_key: periodFilter !== 'all' ? periodFilter : undefined,
      })
      void showToast(
        'success',
        `Confirmed ${res.confirmed_count}, skipped ${res.skipped_count} (ties/variances protected)`,
      )
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Batch confirm failed')
    } finally {
      setBusy(false)
    }
  }

  const handlePairTransfer = async (sourceId: string, targetId: string) => {
    const ok = await confirmAction({
      title: t.workbench.internalTransferPair,
      message: 'Pair these two opposite-direction lines across accounts as an internal transfer (excluded from revenue)?',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.pairInternalTransfer({ source_line_id: sourceId, target_line_id: targetId })
      void showToast('success', 'Internal transfer paired')
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Pair failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 pb-36 md:pb-28">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Mobile Pane Switcher (preserves selections on both sides) */}
        <div className="inline-flex h-8 items-center rounded-[12px] bg-[var(--fill)] p-0.5 lg:hidden">
          <button
            type="button"
            onClick={() => setMobilePane('bank')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              mobilePane === 'bank'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={mobilePane === 'bank' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <span>{t.workbench.bankSide}</span>
            <span className="tabular-nums text-[var(--text-3)]">({unmatchedLines.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('items')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              mobilePane === 'items'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={mobilePane === 'items' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <span>{t.workbench.itemSide}</span>
            <span className="tabular-nums text-[var(--primary-text)]">
              ({selectedItemIds.length}/{filteredItems.length})
            </span>
          </button>
        </div>

        <div className="hidden items-center gap-2 text-xs text-[var(--text-2)] lg:flex">
          <Sparkles className="h-4 w-4 text-[var(--primary-text)]" />
          <span>
            {t.workbench.autoReady}:{' '}
            <strong className="tabular-nums text-[var(--text)]">{autoConfirmableCount}</strong>
          </span>
        </div>

        {canReconcile ? (
          <button
            type="button"
            disabled={busy || autoConfirmableCount === 0}
            onClick={handleBatchConfirm}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-50"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>
              {t.workbench.batchConfirm} ({autoConfirmableCount})
            </span>
          </button>
        ) : null}
      </div>

      {/* Dual Pane Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* LEFT PANE: Unmatched Bank Lines */}
        <div
          className={`space-y-2.5 ${mobilePane === 'items' ? 'hidden lg:block' : 'block'}`}
        >
          <div className="flex items-center justify-between px-1 text-xs font-semibold text-[var(--text-2)]">
            <span>{t.workbench.bankSide}</span>
            <span className="tabular-nums text-[var(--text-3)]">{unmatchedLines.length}</span>
          </div>

          {unmatchedLines.length === 0 ? (
            <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-sm text-[var(--text-3)]">
              {t.common.empty}
            </div>
          ) : (
            <div className="space-y-2.5">
              {unmatchedLines.map((line) => {
                const isSelected = selectedLine?.id === line.id
                const sug = suggestionByLine.get(line.id)
                const top = sug?.candidates?.[0]
                return (
                  <div
                    key={line.id}
                    onClick={() => handleSelectLine(line)}
                    className={`cursor-pointer rounded-2xl bg-[var(--block)] p-3.5 transition-shadow ${
                      isSelected
                        ? 'ring-2 ring-inset ring-[var(--brand)]'
                        : 'rc-card-hover'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[var(--text)]">
                            {line.counterparty || '—'}
                          </span>
                          <StatusBadge status={line.status} />
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                          {line.tx_date} · {line.account_name} · {line.memo || line.bank_tx_no}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div
                          className={`text-sm font-semibold tabular-nums ${
                            line.direction === 'in'
                              ? 'text-[var(--primary-text)]'
                              : 'text-[var(--text)]'
                          }`}
                        >
                          {line.direction === 'in' ? '+' : '-'}
                          {formatMoney(line.remaining_cents, line.currency)}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onOpenDetail(line)
                          }}
                          className="mt-0.5 text-[11px] text-[var(--info-text)] hover:underline"
                        >
                          Details
                        </button>
                      </div>
                    </div>

                    {/* Match Suggestion Pill & Score Breakdown */}
                    {sug && (top || (sug.transfer_candidates && sug.transfer_candidates.length > 0)) ? (
                      <div className="mt-2.5 space-y-2 border-t border-[var(--separator)] pt-2.5">
                        {sug.ambiguous ? (
                          <div className="flex items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-2.5 py-1.5 text-xs text-[var(--warning-text)]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>{t.workbench.ambiguousWarn}</span>
                          </div>
                        ) : null}

                        {sug.combo_limit_reached ? (
                          <div className="text-[11px] text-[var(--warning-text)]">
                            {t.workbench.comboLimited}
                          </div>
                        ) : null}

                        {top ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-2.5 py-2 text-xs">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-[var(--primary-text)] tabular-nums">
                                  Score {top.score}
                                </span>
                                <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                                  {top.match_type}
                                </span>
                                {top.open_items.map((oi) => (
                                  <span key={oi.id} className="font-medium text-[var(--text)]">
                                    {oi.doc_no}
                                  </span>
                                ))}
                              </div>
                              <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[var(--text-3)]">
                                {top.reasons.map((r, idx) => (
                                  <span key={idx}>
                                    {r.detail}
                                    {r.points > 0 ? ` (+${r.points})` : ''}
                                  </span>
                                ))}
                              </div>
                            </div>
                            {canReconcile ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleSelectLine(line)
                                  applyCandidate(top)
                                }}
                                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                              >
                                <Wand2 className="h-3 w-3" />
                                <span>{t.workbench.applySuggestion}</span>
                              </button>
                            ) : null}
                          </div>
                        ) : null}

                        {sug.transfer_candidates?.map((tc) => (
                          <div
                            key={tc.pair_line_id}
                            className="flex items-center justify-between gap-2 rounded-xl bg-[var(--info-soft)] px-2.5 py-2 text-xs text-[var(--info-text)]"
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">
                                {tc.pair_account_name} · {tc.pair_tx_date} ·{' '}
                                {formatMoney(tc.amount_cents, tc.currency)}
                              </span>
                            </div>
                            {canReconcile ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handlePairTransfer(line.id, tc.pair_line_id)
                                }}
                                className="shrink-0 rounded-md bg-[var(--info)] px-2 py-1 text-[11px] font-medium text-white"
                              >
                                {t.workbench.internalTransferPair}
                              </button>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* RIGHT PANE: Business Open Items */}
        <div
          className={`space-y-2.5 ${mobilePane === 'bank' ? 'hidden lg:block' : 'block'}`}
        >
          <div className="flex items-center justify-between px-1 text-xs font-semibold text-[var(--text-2)]">
            <span>
              {t.workbench.itemSide}
              {selectedLine
                ? ` (${selectedLine.currency} · ${selectedLine.direction === 'in' ? t.common.inflow : t.common.outflow})`
                : ''}
            </span>
            <span className="tabular-nums text-[var(--text-3)]">{filteredItems.length}</span>
          </div>

          {!selectedLine ? (
            <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-sm text-[var(--text-3)]">
              {t.workbench.noLineSelected}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-sm text-[var(--text-3)]">
              {t.common.empty}
            </div>
          ) : (
            <div className="space-y-2">
              {/* Show alternative candidates hint if ambiguous */}
              {activeSuggestion && activeSuggestion.candidates.length > 1 ? (
                <div className="rounded-xl bg-[var(--block)] p-3 text-xs">
                  <div className="mb-1.5 font-medium text-[var(--text-2)]">
                    Alternative Candidates ({activeSuggestion.candidates.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeSuggestion.candidates.slice(0, 4).map((cand, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => applyCandidate(cand)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
                      >
                        <span>{cand.open_items.map((o) => o.doc_no).join(' + ')}</span>
                        <span className="text-[var(--text-3)] tabular-nums">
                          ({cand.score}pts)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {filteredItems.map((oi) => {
                const checked = selectedItemAmounts[oi.id] > 0
                const allocCents = selectedItemAmounts[oi.id] ?? oi.remaining_cents
                return (
                  <div
                    key={oi.id}
                    className={`rounded-2xl bg-[var(--block)] p-3.5 transition-shadow ${
                      checked ? 'ring-2 ring-inset ring-[var(--brand)]' : 'rc-card-hover'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => toggleItem(oi)}
                        aria-checked={checked}
                        role="checkbox"
                        className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                          checked
                            ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                            : 'border-[var(--text-4)] bg-transparent'
                        }`}
                      >
                        {checked ? <Check className="h-3.5 w-3.5" /> : null}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="truncate text-sm font-semibold text-[var(--text)]">
                            {oi.doc_no}
                            {oi.order_no ? (
                              <span className="ml-1.5 text-xs font-normal text-[var(--text-3)]">
                                {oi.order_no}
                              </span>
                            ) : null}
                          </div>
                          <div className="shrink-0 font-semibold tabular-nums text-[var(--text)]">
                            {formatMoney(oi.remaining_cents, oi.currency)}
                          </div>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                          <span>{oi.counterparty}</span>
                          <span className="tabular-nums">{oi.tx_date}</span>
                          <span className="truncate">{oi.memo}</span>
                        </div>

                        {checked ? (
                          <div className="mt-2.5 flex items-center gap-2">
                            <span className="text-xs text-[var(--text-2)]">Alloc:</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={(
                                allocCents / (oi.currency === 'JPY' ? 1 : 100)
                              ).toFixed(oi.currency === 'JPY' ? 0 : 2)}
                              onChange={(e) => {
                                const v = parseMoneyToCents(e.target.value, oi.currency)
                                if (v !== null && v >= 0 && v <= oi.remaining_cents) {
                                  setSelectedItemAmounts((prev) => ({
                                    ...prev,
                                    [oi.id]: v,
                                  }))
                                }
                              }}
                              className="rc-input max-w-[130px] tabular-nums"
                            />
                            <span className="text-xs text-[var(--text-3)] tabular-nums">
                              / {formatMoney(oi.remaining_cents, oi.currency)}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Real-Time Sticky Bottom Balance Bar */}
      {selectedLine ? (
        <div
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--separator)] bg-[var(--block)] px-4 pt-3 pb-[calc(12px+var(--safe-area-bottom,0px))] md:px-6 no-print"
          style={{ boxShadow: '0 -4px 20px rgba(0,0,0,0.06)' }}
        >
          <div className="flex flex-col gap-3">
            {adjEnabled ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <AppSelect
                  value={adjCategory}
                  onValueChange={setAdjCategory}
                  options={[
                    { value: 'bank_fee', label: t.adjCat.bank_fee },
                    { value: 'refund', label: t.adjCat.refund },
                    { value: 'rounding', label: t.adjCat.rounding },
                    { value: 'fx_diff', label: t.adjCat.fx_diff },
                    { value: 'other', label: t.adjCat.other },
                  ]}
                />
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="-3.00"
                  value={adjAmountText}
                  onChange={(e) => setAdjAmountText(e.target.value)}
                  className="rc-input tabular-nums"
                />
                <input
                  type="text"
                  placeholder={t.common.reason}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  className="rc-input sm:col-span-2"
                />
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                <div>
                  <span className="text-[var(--text-3)]">{t.workbench.selectedBankRem}: </span>
                  <strong className="tabular-nums text-[var(--text)]">
                    {formatMoney(bankRemaining, currency)}
                  </strong>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{t.workbench.selectedItemsTotal}: </span>
                  <strong className="tabular-nums text-[var(--primary-text)]">
                    {formatMoney(selectedItemsTotal, currency)}
                  </strong>
                </div>
                {adjEnabled && adjCents !== 0 ? (
                  <div>
                    <span className="text-[var(--text-3)]">{t.workbench.adjustmentTotal}: </span>
                    <strong className="tabular-nums text-[var(--info-text)]">
                      {formatMoney(adjCents, currency, true)}
                    </strong>
                  </div>
                ) : null}
                <div>
                  <span className="text-[var(--text-3)]">{t.workbench.resultingRem}: </span>
                  <strong
                    className={`tabular-nums ${
                      resultingRemaining === 0
                        ? 'text-[var(--primary-text)]'
                        : resultingRemaining < 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--warning-text)]'
                    }`}
                  >
                    {formatMoney(resultingRemaining, currency)}
                  </strong>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAdjEnabled((v) => !v)}
                  className={`inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg px-3 text-xs font-medium transition-colors ${
                    adjEnabled
                      ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                      : 'bg-[var(--fill-button)] text-[var(--text)] hover:bg-[var(--fill-button-hover)]'
                  }`}
                >
                  {t.workbench.addAdjustment}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedItemAmounts({})
                    setAdjEnabled(false)
                    setAdjAmountText('')
                  }}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                >
                  {t.workbench.clearSelection}
                </button>
                {canReconcile ? (
                  <button
                    type="button"
                    disabled={busy || resultingRemaining < 0 || (selectedItemIds.length === 0 && adjCents === 0)}
                    onClick={handleConfirmMatch}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{t.workbench.confirmAllocation}</span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
