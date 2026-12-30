import { useState } from 'react'
import {
  AlertCircle,
  Calculator,
  Clock,
  Download,
  FileText,
  MessageSquarePlus,
  RotateCcw,
} from 'lucide-react'
import { apiPost, downloadCsvAuth } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { fmtMinutes, useLocale, useT } from '@/lib/i18n'
import { AppSelect } from '@/components/AppSelect'
import { BucketsDrawer } from '@/components/BucketsDrawer'
import { Drawer } from '@/components/Drawer'
import { StatementModal } from '@/components/StatementModal'
import type {
  BalanceSummary,
  DisputeRecord,
  EmployeeProfile,
  GrantBucket,
  HoldRecord,
  LeaveType,
  LedgerEntry,
} from '@/lib/types'

interface MyLeaveTabProps {
  asOf: string
  employee: EmployeeProfile | null
  balances: BalanceSummary[]
  buckets: GrantBucket[]
  holds: HoldRecord[]
  ledger: LedgerEntry[]
  disputes: DisputeRecord[]
  leaveTypes: LeaveType[]
  isHr: boolean
  onOpenSimulate: () => void
  onRefresh: () => void
}

const ENTRY_TYPE_LABELS: Record<string, [string, string]> = {
  opening: ['期初导入', 'Opening'],
  accrual: ['政策发放', 'Accrual'],
  grant: ['人工补发', 'Grant'],
  comp_off: ['加班换休', 'Comp-Off'],
  hold: ['请假冻结', 'Hold'],
  consume: ['审批核销', 'Consumed'],
  release: ['冻结释放', 'Released'],
  refund: ['销假退回', 'Refunded'],
  refund_expired: ['过期桶退回失效', 'Refund Lapsed'],
  adjustment: ['复核调账', 'Adjustment'],
  carryover: ['年度结转', 'Carryover'],
  expire: ['到期失效', 'Expired'],
  year_close: ['年结清零', 'Year Close'],
}

export function MyLeaveTab({
  asOf,
  employee,
  balances,
  buckets,
  holds,
  ledger,
  disputes,
  leaveTypes,
  isHr,
  onOpenSimulate,
  onRefresh,
}: MyLeaveTabProps) {
  const t = useT()
  const locale = useLocale()
  const [selectedBalance, setSelectedBalance] = useState<BalanceSummary | null>(null)
  const [bucketsOpen, setBucketsOpen] = useState(false)
  const [statementOpen, setStatementOpen] = useState(false)
  const [disputeOpen, setDisputeOpen] = useState(false)
  const [ledgerFilter, setLedgerFilter] = useState('')
  const [disputeType, setDisputeType] = useState('annual')
  const [disputeTitle, setDisputeTitle] = useState('')
  const [disputeDesc, setDisputeDesc] = useState('')
  const [disputeExpected, setDisputeExpected] = useState('')
  const [submittingDispute, setSubmittingDispute] = useState(false)

  const filteredLedger = ledgerFilter
    ? ledger.filter((l) => l.leave_type_code === ledgerFilter)
    : ledger

  async function handleReleaseHold(h: HoldRecord) {
    const ok = await confirmAction({
      title: t('确认释放冻结额度', 'Confirm Release Hold'),
      content: t(
        `将释放 ${h.total_minutes} 分钟冻结占用；若原分桶已过有效期，对应部分将直接转入失效（不延寿）。`,
        `Release ${h.total_minutes} minutes hold. Minutes from already-expired buckets will lapse immediately.`,
      ),
      okType: 'warning',
    })
    if (!ok) return
    try {
      const res = await apiPost<{ restored_minutes: number; expired_minutes: number }>(
        `/holds/${h.id}/release`,
        { reason: t('本人撤回释放', 'Released by employee') },
      )
      await showToast(
        'success',
        res.expired_minutes > 0
          ? t(
              `已释放：恢复 ${res.restored_minutes}m，过期转失效 ${res.expired_minutes}m`,
              `Released: restored ${res.restored_minutes}m, lapsed ${res.expired_minutes}m`,
            )
          : t(`已释放冻结 ${res.restored_minutes} 分钟`, `Released ${res.restored_minutes} minutes`),
      )
      onRefresh()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleConsumeHold(h: HoldRecord) {
    const ok = await confirmAction({
      title: t('确认核销冻结记录', 'Confirm Consume Hold'),
      content: t(
        `将冻结的 ${h.total_minutes} 分钟转为正式核销扣减，是否继续？`,
        `Convert held ${h.total_minutes} minutes into finalized deduction?`,
      ),
      okType: 'primary',
    })
    if (!ok) return
    try {
      await apiPost(`/holds/${h.id}/consume`, {})
      await showToast('success', t('已转为正式核销', 'Consumed successfully'))
      onRefresh()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleRefundHold(h: HoldRecord, partial: boolean) {
    const remaining = h.total_minutes - h.refunded_minutes
    const refundMins = partial ? Math.floor(remaining / 2) : remaining
    const ok = await confirmAction({
      title: partial ? t('确认部分销假冲回', 'Confirm Partial Refund') : t('确认全部销假冲回', 'Confirm Full Refund'),
      content: t(
        `将按原分桶冲回 ${refundMins} 分钟；已过期分桶的退回部分将立即归入失效，不延寿。`,
        `Refund ${refundMins} minutes back to original buckets. Expired buckets will lapse immediately without extending expiry.`,
      ),
      okType: 'warning',
    })
    if (!ok) return
    try {
      const res = await apiPost<{ restored_minutes: number; expired_minutes: number }>(
        `/holds/${h.id}/refund`,
        {
          refund_minutes: refundMins,
          reason: partial ? t('部分销假冲回', 'Partial cancellation refund') : t('全部销假冲回', 'Full cancellation refund'),
        },
      )
      await showToast(
        'success',
        res.expired_minutes > 0
          ? t(
              `已冲回：有效桶恢复 ${res.restored_minutes}m，过期桶转失效 ${res.expired_minutes}m`,
              `Refunded: restored ${res.restored_minutes}m, expired lapsed ${res.expired_minutes}m`,
            )
          : t(`已原路退回 ${res.restored_minutes} 分钟`, `Refunded ${res.restored_minutes} minutes`),
      )
      onRefresh()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleSubmitDispute() {
    if (!disputeTitle.trim()) {
      await showToast('warning', t('请填写异议标题', 'Please enter a title'))
      return
    }
    setSubmittingDispute(true)
    try {
      await apiPost('/disputes', {
        leave_type_code: disputeType,
        title: disputeTitle.trim(),
        description: disputeDesc.trim(),
        expected_minutes: Number(disputeExpected) || 0,
      })
      await showToast('success', t('已提交余额异议，HR 将尽快核查', 'Dispute submitted'))
      setDisputeTitle('')
      setDisputeDesc('')
      setDisputeExpected('')
      setDisputeOpen(false)
      onRefresh()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmittingDispute(false)
    }
  }

  async function handleExportLedger() {
    try {
      const qs = ledgerFilter ? `?format=csv&leave_type_code=${ledgerFilter}` : '?format=csv'
      await downloadCsvAuth(`/ledger${qs}`, 'my-leave-ledger.csv')
      await showToast('success', t('已导出个人流水 CSV', 'Exported ledger CSV'))
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      {/* Balance Cards Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {balances.map((b) => (
          <button
            key={b.leave_type_code}
            type="button"
            onClick={() => {
              setSelectedBalance(b)
              setBucketsOpen(true)
            }}
            className="lv-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 text-left"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: b.color || 'var(--brand)' }}
                />
                <span className="truncate text-xs font-semibold text-[var(--text-2)]">
                  {locale === 'zh' ? b.leave_type_name_zh : b.leave_type_name_en}
                </span>
              </div>
              {b.expiring_30d_minutes > 0 && (
                <span className="shrink-0 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)] whitespace-nowrap">
                  {t('30天内到期', 'Expiring')}
                </span>
              )}
            </div>

            <div className="mt-3">
              <div className="text-2xl font-bold tracking-tight tabular-nums text-[var(--text)]">
                {b.available_days}
                <span className="ml-1 text-xs font-normal text-[var(--text-3)]">
                  {t('天', 'd')} ({b.available_hours}h)
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)] tabular-nums">
                <span>{t('冻结', 'Held')} {b.held_minutes}m</span>
                <span>{t('已用', 'Used')} {b.used_minutes}m</span>
                {b.next_expiry_date && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3 shrink-0" />
                    {b.next_expiry_date}
                  </span>
                )}
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* Quick Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenSimulate}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white lv-hover-primary whitespace-nowrap"
          >
            <Calculator className="size-3.5 shrink-0" />
            <span>{t('请假试算与冻结', 'Simulate & Hold')}</span>
          </button>
          <button
            type="button"
            onClick={() => setStatementOpen(true)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] lv-hover-block whitespace-nowrap"
          >
            <FileText className="size-3.5 shrink-0 text-[var(--text-2)]" />
            <span>{t('个人对账单打印', 'Print Statement')}</span>
          </button>
          <button
            type="button"
            onClick={() => setDisputeOpen(true)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] lv-hover-block whitespace-nowrap"
          >
            <MessageSquarePlus className="size-3.5 shrink-0 text-[var(--text-2)]" />
            <span>{t('提交余额异议', 'Raise Dispute')}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <AppSelect
            variant="pill"
            value={ledgerFilter}
            onValueChange={setLedgerFilter}
            options={[
              { value: '', label: t('全部假种', 'All Types') },
              ...leaveTypes.map((lt) => ({
                value: lt.code,
                label: locale === 'zh' ? lt.name_zh : lt.name_en,
              })),
            ]}
          />
          <button
            type="button"
            onClick={handleExportLedger}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] lv-hover-block whitespace-nowrap"
          >
            <Download className="size-3.5 shrink-0" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Active Holds & Deductions */}
      {holds.length > 0 && (
        <section className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--separator)]">
            <h3 className="text-xs font-semibold text-[var(--text)]">
              {t('冻结占用与核销记录', 'Holds & Deductions')}
            </h3>
            <span className="text-[11px] text-[var(--text-3)]">
              {t('支持释放、核销及部分/全部销假冲回', 'Release, consume, or partial/full refund')}
            </span>
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-2.5 pl-4 pr-2 font-medium whitespace-nowrap">{t('假种', 'Type')}</th>
                  <th className="py-2.5 px-2 font-medium whitespace-nowrap">{t('请假时段', 'Range')}</th>
                  <th className="py-2.5 px-2 font-medium text-right whitespace-nowrap">{t('净扣(分)', 'Net')}</th>
                  <th className="py-2.5 px-2 font-medium whitespace-nowrap">{t('状态', 'Status')}</th>
                  <th className="py-2.5 px-2 font-medium">{t('来源 / 说明', 'Source / Note')}</th>
                  <th className="py-2.5 pl-2 pr-4 font-medium text-right whitespace-nowrap">{t('操作', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {holds.map((h) => (
                  <tr key={h.id} className="lv-hover-block">
                    <td className="py-2.5 pl-4 pr-2 font-medium whitespace-nowrap">{h.leave_type_code}</td>
                    <td className="py-2.5 px-2 tabular-nums whitespace-nowrap text-[var(--text-2)]">
                      {h.start_at.replace('T', ' ')} → {h.end_at.replace('T', ' ')}
                    </td>
                    <td className="py-2.5 px-2 text-right font-semibold tabular-nums whitespace-nowrap">
                      {h.net_minutes}m
                      {h.refunded_minutes > 0 && (
                        <span className="ml-1 font-normal text-[var(--text-3)]">
                          (-{h.refunded_minutes}m)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          h.status === 'held'
                            ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            : h.status === 'consumed'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : h.status === 'partially_refunded'
                                ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                                : 'bg-[var(--fill)] text-[var(--text-3)]'
                        }`}
                      >
                        {h.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-[var(--text-2)] max-w-[220px] truncate">
                      {h.external_id ? `${h.source_system}#${h.external_id}` : h.reason || '—'}
                    </td>
                    <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {h.status === 'held' && (
                          <>
                            {isHr && (
                              <button
                                type="button"
                                onClick={() => handleConsumeHold(h)}
                                className="rounded-md bg-[var(--primary-soft)] px-2 py-1 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                              >
                                {t('核销', 'Consume')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleReleaseHold(h)}
                              className="rounded-md bg-[var(--fill)] px-2 py-1 text-[11px] font-medium text-[var(--text-2)] lv-hover-fill"
                            >
                              {t('释放', 'Release')}
                            </button>
                          </>
                        )}
                        {isHr && (h.status === 'consumed' || h.status === 'partially_refunded') && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRefundHold(h, true)}
                              className="inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-2 py-1 text-[11px] font-medium text-[var(--text-2)] lv-hover-fill"
                            >
                              <RotateCcw className="size-3" />
                              {t('部分销假', 'Partial')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRefundHold(h, false)}
                              className="rounded-md bg-[var(--warning-soft)] px-2 py-1 text-[11px] font-medium text-[var(--warning-text)]"
                            >
                              {t('全部销假', 'Full Refund')}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-[var(--separator)]">
            {holds.map((h) => (
              <div key={h.id} className="p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{h.leave_type_code} · {h.net_minutes}m</span>
                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px]">{h.status}</span>
                </div>
                <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                  {h.start_at.replace('T', ' ')} → {h.end_at.replace('T', ' ')}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {h.status === 'held' && (
                    <button
                      type="button"
                      onClick={() => handleReleaseHold(h)}
                      className="rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text-2)]"
                    >
                      {t('释放冻结', 'Release')}
                    </button>
                  )}
                  {isHr && h.status === 'held' && (
                    <button
                      type="button"
                      onClick={() => handleConsumeHold(h)}
                      className="rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-medium text-[var(--primary-text)]"
                    >
                      {t('核销', 'Consume')}
                    </button>
                  )}
                  {isHr && (h.status === 'consumed' || h.status === 'partially_refunded') && (
                    <button
                      type="button"
                      onClick={() => handleRefundHold(h, false)}
                      className="rounded-lg bg-[var(--warning-soft)] px-2.5 py-1 text-xs font-medium text-[var(--warning-text)]"
                    >
                      {t('销假冲回', 'Refund')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Personal Ledger Table (Wide) / Cards (Mobile) */}
      <section className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--separator)]">
          <h3 className="text-xs font-semibold text-[var(--text)]">
            {t('个人权益变动流水', 'Personal Ledger')}
          </h3>
          <span className="text-[11px] text-[var(--text-3)] tabular-nums">
            {filteredLedger.length} {t('条记录', 'entries')}
          </span>
        </div>

        {filteredLedger.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-3)]">
            {t('暂无流水记录', 'No ledger entries yet')}
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <th className="py-2.5 pl-4 pr-2 font-medium whitespace-nowrap">{t('时间', 'Date')}</th>
                    <th className="py-2.5 px-2 font-medium whitespace-nowrap">{t('假种', 'Type')}</th>
                    <th className="py-2.5 px-2 font-medium whitespace-nowrap">{t('动作', 'Action')}</th>
                    <th className="py-2.5 px-2 font-medium text-right whitespace-nowrap">{t('变动(分)', 'Delta')}</th>
                    <th className="py-2.5 px-2 font-medium text-right whitespace-nowrap">{t('变动后可用', 'After')}</th>
                    <th className="py-2.5 pl-2 pr-4 font-medium">{t('原因 / 来源', 'Reason / Source')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {filteredLedger.map((l) => {
                    const lbl = ENTRY_TYPE_LABELS[l.entry_type] ?? [l.entry_type, l.entry_type]
                    return (
                      <tr key={l.id} className="lv-hover-block">
                        <td className="py-2.5 pl-4 pr-2 tabular-nums whitespace-nowrap text-[var(--text-3)]">
                          {l.created_at.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap font-medium">{l.leave_type_code}</td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                            {locale === 'zh' ? lbl[0] : lbl[1]}
                          </span>
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right font-semibold tabular-nums whitespace-nowrap ${
                            l.delta_minutes > 0
                              ? 'text-[var(--primary-text)]'
                              : l.delta_minutes < 0
                                ? 'text-[var(--danger-text)]'
                                : 'text-[var(--text-3)]'
                          }`}
                        >
                          {l.delta_minutes > 0 ? `+${l.delta_minutes}m` : `${l.delta_minutes}m`}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-[var(--text-2)]">
                          {fmtMinutes(l.balance_after_minutes, locale)}
                        </td>
                        <td className="py-2.5 pl-2 pr-4 text-[var(--text-2)]">
                          {l.reason || l.source_ref || '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-[var(--separator)]">
              {filteredLedger.map((l) => {
                const lbl = ENTRY_TYPE_LABELS[l.entry_type] ?? [l.entry_type, l.entry_type]
                return (
                  <div key={l.id} className="p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">
                        {l.leave_type_code} · {locale === 'zh' ? lbl[0] : lbl[1]}
                      </span>
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          l.delta_minutes > 0
                            ? 'text-[var(--primary-text)]'
                            : l.delta_minutes < 0
                              ? 'text-[var(--danger-text)]'
                              : 'text-[var(--text-3)]'
                        }`}
                      >
                        {l.delta_minutes > 0 ? `+${l.delta_minutes}m` : `${l.delta_minutes}m`}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-2)]">{l.reason || l.source_ref || '—'}</div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)] tabular-nums">
                      <span>{l.created_at.slice(0, 16).replace('T', ' ')}</span>
                      <span>{t('余额', 'After')} {fmtMinutes(l.balance_after_minutes, locale)}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </section>

      {/* Personal Disputes Summary */}
      {disputes.length > 0 && (
        <section className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="px-4 py-3 border-b border-[var(--separator)] flex items-center gap-2">
            <AlertCircle className="size-4 text-[var(--warning-text)] shrink-0" />
            <h3 className="text-xs font-semibold">{t('我提交的余额异议', 'My Balance Disputes')}</h3>
          </div>
          <div className="divide-y divide-[var(--separator)]">
            {disputes.map((d) => (
              <div key={d.id} className="p-4 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-semibold text-[var(--text)]">{d.title}</div>
                  <div className="text-[11px] text-[var(--text-2)]">{d.description || '—'}</div>
                  {d.resolution_note && (
                    <div className="text-[11px] text-[var(--primary-text)]">
                      {t('处理说明', 'Resolution')}: {d.resolution_note}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {d.task_id > 0 && (
                    <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                      {t('已转任务', 'Task')} #{d.task_id}
                    </span>
                  )}
                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                    {d.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <BucketsDrawer
        open={bucketsOpen}
        onOpenChange={setBucketsOpen}
        balance={selectedBalance}
        buckets={buckets}
      />

      <StatementModal
        open={statementOpen}
        onOpenChange={setStatementOpen}
        employee={employee}
        balances={balances}
        buckets={buckets}
        ledger={ledger}
        asOf={asOf}
      />

      <Drawer
        open={disputeOpen}
        onOpenChange={setDisputeOpen}
        title={t('提交假期余额异议', 'Submit Balance Dispute')}
        description={t(
          '对核算时长、过期分桶或外部扣减有疑问时提交，HR 可转为工作台任务跟进',
          'Report discrepancies in balances or deductions for HR review',
        )}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDisputeOpen(false)}
              className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)]"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={submittingDispute}
              onClick={handleSubmitDispute}
              className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white lv-hover-primary disabled:opacity-50"
            >
              {submittingDispute ? t('提交中...', 'Submitting...') : t('提交异议', 'Submit')}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('涉及假种', 'Leave Type')}
            </label>
            <AppSelect
              value={disputeType}
              onValueChange={setDisputeType}
              options={leaveTypes.map((lt) => ({
                value: lt.code,
                label: locale === 'zh' ? lt.name_zh : lt.name_en,
              }))}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('异议标题', 'Title')}
            </label>
            <input
              type="text"
              value={disputeTitle}
              onChange={(e) => setDisputeTitle(e.target.value)}
              placeholder={t('例如：6月年假重复扣减 4 小时', 'e.g. Duplicate 4h annual leave deduction')}
              className="lv-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('期望更正分钟数（可选）', 'Expected Correction (minutes, optional)')}
            </label>
            <input
              type="number"
              value={disputeExpected}
              onChange={(e) => setDisputeExpected(e.target.value)}
              placeholder="240"
              className="lv-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('详细说明', 'Details')}
            </label>
            <textarea
              value={disputeDesc}
              onChange={(e) => setDisputeDesc(e.target.value)}
              placeholder={t('请附相关日期、外部审批单号或核对依据', 'Include relevant dates or approval reference IDs')}
              className="lv-textarea"
            />
          </div>
        </div>
      </Drawer>
    </div>
  )
}
