import { useCallback, useEffect, useState } from 'react'
import {
  Banknote,
  CheckSquare,
  CreditCard,
  Square,
  X,
} from 'lucide-react'
import {
  OverLimitBadge,
  UserChip,
} from '@/components/ExpenseBadges'
import {
  createPayoutBatchApi,
  fetchClaims,
  fetchPayoutBatches,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatDateTime, formatMoney, todayIsoDate } from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { ExpenseClaim, PayoutBatch } from '@/lib/types'

interface PayoutsViewProps {
  canPayout: boolean
  onSelectClaim: (id: string) => void
  onPaid: () => void
}

export function PayoutsView({
  canPayout,
  onSelectClaim,
  onPaid,
}: PayoutsViewProps) {
  const { t } = useLocale()
  const [approvedClaims, setApprovedClaims] = useState<Array<ExpenseClaim>>([])
  const [batches, setBatches] = useState<Array<PayoutBatch>>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [loaded, setLoaded] = useState(false)

  // Payout Modal
  const [modalOpen, setModalOpen] = useState(false)
  const [batchTitle, setBatchTitle] = useState('')
  const [bankReceiptNo, setBankReceiptNo] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const anim = useAnimatedPresence(modalOpen, 180)
  useBackLayer(modalOpen, () => setModalOpen(false))

  const loadData = useCallback(async () => {
    try {
      const [cRes, bRes] = await Promise.all([
        fetchClaims({ status: 'approved' }),
        canPayout
          ? fetchPayoutBatches().catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] }),
      ])
      setApprovedClaims(cRes.items ?? [])
      setBatches(bRes.items ?? [])
      setSelectedIds(new Set())
      setLoaded(true)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [canPayout])

  useEffect(() => {
    void loadData()
  }, [loadData])

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAll() {
    if (selectedIds.size === approvedClaims.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(approvedClaims.map((c) => c.id)))
    }
  }

  const selectedClaims = approvedClaims.filter((c) => selectedIds.has(c.id))
  const selectedTotalNet = selectedClaims.reduce(
    (s, c) => s + c.netPayoutAmount,
    0,
  )

  function openBatchModal() {
    if (selectedClaims.length === 0) return
    setBatchTitle(`${todayIsoDate()} 报销集中代发（${selectedClaims.length} 笔）`)
    setBankReceiptNo('')
    setNote('')
    setModalOpen(true)
  }

  async function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault()
    if (!bankReceiptNo.trim()) {
      await showToast('warning', '请录入银行打款回单号')
      return
    }
    setSubmitting(true)
    try {
      const res = await createPayoutBatchApi({
        title: batchTitle.trim(),
        bankReceiptNo: bankReceiptNo.trim(),
        note: note.trim(),
        claimIds: Array.from(selectedIds),
      })
      setModalOpen(false)
      await showToast(
        'success',
        `打款批次 ${res.batch.batchNo} 已完成核销，已推送通知给报销人`,
      )
      await loadData()
      onPaid()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] p-4">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {t('payoutsTitle')}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-2)]">
            {canPayout
              ? t('payoutSelectTip')
              : '仅财务打款员或管理员可执行批量打款核销，当前为只读视图'}
          </p>
        </div>

        {canPayout && (
          <div className="flex flex-wrap items-center gap-2.5">
            {selectedClaims.length > 0 && (
              <div className="text-xs text-[var(--text-2)]">
                已选 <strong>{selectedClaims.length}</strong> 笔 · 合计净付{' '}
                <strong className="tabular-nums text-[var(--primary-text)]">
                  {formatMoney(selectedTotalNet)}
                </strong>
              </div>
            )}
            <button
              type="button"
              disabled={selectedClaims.length === 0}
              onClick={openBatchModal}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white transition ex-hover-primary disabled:opacity-45"
            >
              <Banknote className="h-3.5 w-3.5" />
              <span>{t('createPayoutBatch')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Approved Claims Queue */}
      <div className="rounded-2xl bg-[var(--block)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--separator)] px-4 py-3">
          <div className="flex items-center gap-2">
            {canPayout && approvedClaims.length > 0 && (
              <button
                type="button"
                onClick={toggleAll}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
              >
                {selectedIds.size === approvedClaims.length ? (
                  <CheckSquare className="h-4 w-4 text-[var(--brand)]" />
                ) : (
                  <Square className="h-4 w-4 text-[var(--text-3)]" />
                )}
                <span>全选待打款 ({approvedClaims.length})</span>
              </button>
            )}
            {(!canPayout || approvedClaims.length === 0) && (
              <span className="text-xs font-semibold text-[var(--text)]">
                已批准待打款队列 ({approvedClaims.length})
              </span>
            )}
          </div>
        </div>

        {!loaded ? (
          <div className="p-6 text-center text-xs text-[var(--text-3)]">
            加载待打款报销单...
          </div>
        ) : approvedClaims.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-3)]">
            当前没有待打款的已批准报销单
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {approvedClaims.map((c) => {
              const checked = selectedIds.has(c.id)
              return (
                <div
                  key={c.id}
                  onClick={() => (canPayout ? toggleOne(c.id) : onSelectClaim(c.id))}
                  className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition ${
                    checked ? 'bg-[var(--primary-soft)]/50' : 'ex-hover-block'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    {canPayout && (
                      <span className="mt-0.5 shrink-0">
                        {checked ? (
                          <CheckSquare className="h-4 w-4 text-[var(--brand)]" />
                        ) : (
                          <Square className="h-4 w-4 text-[var(--text-3)]" />
                        )}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-[var(--text-3)]">
                          {c.claimNo}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onSelectClaim(c.id)
                          }}
                          className="truncate text-sm font-semibold text-[var(--text)] hover:underline"
                        >
                          {c.title}
                        </button>
                        {c.hasOverLimit && (
                          <OverLimitBadge amount={c.overLimitAmount} />
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
                        <UserChip
                          userid={c.applicantId}
                          name={c.applicantName}
                          size="xs"
                        />
                        <span className="inline-flex items-center gap-1">
                          <CreditCard className="h-3 w-3 text-[var(--text-3)]" />
                          <span>
                            {c.bankAccountName || c.applicantName} · {c.bankName || '未填开户行'}{' '}
                            <span className="font-mono">
                              {c.bankAccountNo || c.bankAccountNoMasked || '-'}
                            </span>
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div
                      className={`text-sm font-bold tabular-nums ${
                        c.netPayoutAmount < 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--primary-text)]'
                      }`}
                    >
                      {c.netPayoutAmount < 0
                        ? `员工退回 ${formatMoney(-c.netPayoutAmount)}`
                        : formatMoney(c.netPayoutAmount)}
                    </div>
                    <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                      总额 {formatMoney(c.totalAmount)}
                      {c.loanOffsetAmount > 0
                        ? ` · 冲借款 ${formatMoney(c.loanOffsetAmount)}`
                        : ''}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Payout Batches History */}
      {canPayout && (
        <div className="rounded-2xl bg-[var(--block)] overflow-hidden">
          <div className="border-b border-[var(--separator)] px-4 py-3 text-xs font-semibold text-[var(--text)]">
            {t('payoutHistory')} ({batches.length})
          </div>
          {batches.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-3)]">
              暂无历史打款批次
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {batches.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[var(--primary-text)]">
                        {b.batchNo}
                      </span>
                      <span className="font-medium text-[var(--text)]">
                        {b.title}
                      </span>
                      <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                        回单：{b.bankReceiptNo}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-3)]">
                      <span>出纳：{b.payerName}</span>
                      <span>时间：{formatDateTime(b.paidAt)}</span>
                      {b.claimNos.length > 0 && (
                        <span>单据：{b.claimNos.join('、')}</span>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-bold tabular-nums text-[var(--text)]">
                      {formatMoney(b.totalAmount)}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      共 {b.claimCount} 笔报销单
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Batch Payout Modal */}
      {anim.rendered && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
          <div
            data-state={anim.state}
            onClick={() => setModalOpen(false)}
            className="ex-backdrop fixed inset-0 bg-[var(--mask)]"
          />
          <form
            onSubmit={handleCreateBatch}
            role="dialog"
            aria-modal="true"
            data-state={anim.state}
            className="ex-modal-panel relative z-10 max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-[var(--block)] p-5"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text)]">
                创建财务打款批次
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] ex-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
              已合并勾选 <strong>{selectedClaims.length}</strong> 张已批准报销单，合计净付金额{' '}
              <strong className="tabular-nums">
                {formatMoney(selectedTotalNet)}
              </strong>
              。提交后将自动标记已打款并向报销人推送消息通知。
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  批次名称
                </label>
                <input
                  type="text"
                  value={batchTitle}
                  onChange={(e) => setBatchTitle(e.target.value)}
                  className="ex-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {t('bankReceiptNo')} *
                </label>
                <input
                  type="text"
                  required
                  value={bankReceiptNo}
                  onChange={(e) => setBankReceiptNo(e.target.value)}
                  placeholder="录入银行回单流水号，如 CMB2026122600891"
                  className="ex-input font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  打款备注
                </label>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="可选，记录付款银行账户或说明"
                  className="ex-textarea min-h-[60px]"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] ex-hover-fill"
              >
                {t('actionCancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ex-hover-primary disabled:opacity-50"
              >
                {submitting ? '核销中...' : '确认打款并通知'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
