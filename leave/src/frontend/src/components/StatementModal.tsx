import { createPortal } from 'react-dom'
import { Printer, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { fmtMinutes, useLocale, useT } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  BalanceSummary,
  EmployeeProfile,
  GrantBucket,
  LedgerEntry,
} from '@/lib/types'

interface StatementModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  employee: EmployeeProfile | null
  balances: BalanceSummary[]
  buckets: GrantBucket[]
  ledger: LedgerEntry[]
  asOf: string
}

export function StatementModal({
  open,
  onOpenChange,
  employee,
  balances,
  buckets,
  ledger,
  asOf,
}: StatementModalProps) {
  const t = useT()
  const locale = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)
  const close = () => onOpenChange(false)

  useBackLayer(open, close)

  if (!rendered || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={state}
        onClick={close}
        className="lv-backdrop fixed inset-0 bg-[var(--mask)] lv-no-print"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="lv-modal-panel relative z-10 flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5 lv-no-print">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={close}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] lv-hover-fill"
              aria-label="Close"
            >
              <X className="size-4" />
            </button>
            <h2 className="text-[15px] font-semibold">
              {t('个人假期账户对账单（A4 打印）', 'Personal Leave Statement (A4 Print)')}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white lv-hover-primary"
          >
            <Printer className="size-3.5" />
            <span>{t('打印 / 存为 PDF', 'Print / Save PDF')}</span>
          </button>
        </div>

        <div className="lv-print-sheet min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--separator)] pb-4">
            <div>
              <h1 className="text-lg font-bold">
                {t('个人假期权益对账单', 'Personal Leave Balance Statement')}
              </h1>
              <p className="mt-1 text-xs text-[var(--text-3)]">
                {t('统计截止日', 'As of')}: {asOf} · {t('核算口径：分钟级 FEFO 分桶', 'Basis: Minute-level FEFO Buckets')}
              </p>
            </div>
            {employee && (
              <div className="text-right text-xs space-y-0.5 text-[var(--text-2)]">
                <div className="font-semibold text-[var(--text)]">
                  {employee.name} ({employee.employee_no})
                </div>
                <div>
                  {employee.department_name} · {t('入职', 'Hired')}: {employee.hire_date || '—'}
                </div>
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {t('一、各假种当前余额汇总', '1. Current Balance Summary')}
            </h3>
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-2 pl-2 pr-2 font-medium">{t('假种', 'Leave Type')}</th>
                  <th className="py-2 px-2 font-medium text-right">{t('累计发放', 'Granted')}</th>
                  <th className="py-2 px-2 font-medium text-right">{t('已核销', 'Used')}</th>
                  <th className="py-2 px-2 font-medium text-right">{t('冻结中', 'Held')}</th>
                  <th className="py-2 px-2 font-medium text-right">{t('已失效', 'Expired')}</th>
                  <th className="py-2 pl-2 pr-2 font-medium text-right">{t('当前可用', 'Available')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)] tabular-nums">
                {balances.map((b) => (
                  <tr key={b.leave_type_code}>
                    <td className="py-2 pl-2 pr-2 font-medium">
                      {locale === 'zh' ? b.leave_type_name_zh : b.leave_type_name_en}
                    </td>
                    <td className="py-2 px-2 text-right">{b.original_minutes}m</td>
                    <td className="py-2 px-2 text-right">{b.used_minutes}m</td>
                    <td className="py-2 px-2 text-right">{b.held_minutes}m</td>
                    <td className="py-2 px-2 text-right">{b.expired_minutes}m</td>
                    <td className="py-2 pl-2 pr-2 text-right font-semibold">
                      {fmtMinutes(b.available_minutes, locale, b.unit_minutes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {t('二、有效分桶与到期清单', '2. Active Expiry Buckets')}
            </h3>
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-1.5 pl-2 pr-2 font-medium">{t('假种', 'Type')}</th>
                  <th className="py-1.5 px-2 font-medium">{t('来源', 'Source')}</th>
                  <th className="py-1.5 px-2 font-medium">{t('有效期', 'Validity')}</th>
                  <th className="py-1.5 px-2 font-medium text-right">{t('可用(分)', 'Avail')}</th>
                  <th className="py-1.5 pl-2 pr-2 font-medium">{t('状态', 'Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)] tabular-nums">
                {buckets.map((g) => (
                  <tr key={g.id}>
                    <td className="py-1.5 pl-2 pr-2">{g.leave_type_code}</td>
                    <td className="py-1.5 px-2">{g.source_type} ({g.source_ref || g.id})</td>
                    <td className="py-1.5 px-2 whitespace-nowrap">
                      {g.effective_date} ~ {g.expiry_date || t('长期', 'None')}
                    </td>
                    <td className="py-1.5 px-2 text-right font-medium">{g.available_minutes}m</td>
                    <td className="py-1.5 pl-2 pr-2">{g.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {t('三、近期流水明细', '3. Recent Ledger Entries')}
            </h3>
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-1.5 pl-2 pr-2 font-medium">{t('时间', 'Time')}</th>
                  <th className="py-1.5 px-2 font-medium">{t('假种', 'Type')}</th>
                  <th className="py-1.5 px-2 font-medium">{t('变动类型', 'Action')}</th>
                  <th className="py-1.5 px-2 font-medium text-right">{t('变动(分)', 'Delta')}</th>
                  <th className="py-1.5 pl-2 pr-2 font-medium">{t('说明', 'Reason')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)] tabular-nums">
                {ledger.slice(0, 40).map((l) => (
                  <tr key={l.id}>
                    <td className="py-1.5 pl-2 pr-2 whitespace-nowrap">{l.created_at.slice(0, 10)}</td>
                    <td className="py-1.5 px-2">{l.leave_type_code}</td>
                    <td className="py-1.5 px-2">{l.entry_type}</td>
                    <td className="py-1.5 px-2 text-right font-medium">
                      {l.delta_minutes > 0 ? `+${l.delta_minutes}m` : `${l.delta_minutes}m`}
                    </td>
                    <td className="py-1.5 pl-2 pr-2">{l.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
