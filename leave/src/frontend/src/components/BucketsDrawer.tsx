import { Clock } from 'lucide-react'
import { fmtMinutes, useLocale, useT } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { Drawer } from '@/components/Drawer'
import type { BalanceSummary, GrantBucket } from '@/lib/types'

interface BucketsDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  balance: BalanceSummary | null
  buckets: GrantBucket[]
}

const SOURCE_LABELS: Record<string, [string, string]> = {
  opening: ['期初导入', 'Opening'],
  accrual: ['政策累计', 'Accrual'],
  grant: ['人工补发', 'Manual Grant'],
  comp_off: ['加班换休', 'Comp-Off'],
  carryover: ['上期结转', 'Carryover'],
  adjustment: ['复核调账', 'Adjustment'],
}

export function BucketsDrawer({
  open,
  onOpenChange,
  balance,
  buckets,
}: BucketsDrawerProps) {
  const t = useT()
  const locale = useLocale()
  const display = useFrozenSnapshot(balance, open)
  const matching = display
    ? buckets.filter((b) => b.leave_type_code === display.leave_type_code)
    : []

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        display
          ? `${locale === 'zh' ? display.leave_type_name_zh : display.leave_type_name_en} · ${t('分桶明细', 'FEFO Buckets')}`
          : t('分桶明细', 'FEFO Buckets')
      }
      description={
        display
          ? `${t('当前生效政策', 'Active Policy')}: ${display.active_policy_name || t('默认', 'Default')} (${display.active_policy_scope || 'global'})`
          : undefined
      }
    >
      {display && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{t('可用余额', 'Available')}</div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--primary-text)]">
                {fmtMinutes(display.available_minutes, locale, display.unit_minutes)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{t('冻结占用', 'Held')}</div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--warning-text)]">
                {fmtMinutes(display.held_minutes, locale, display.unit_minutes)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{t('已核销', 'Used')}</div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text)]">
                {fmtMinutes(display.used_minutes, locale, display.unit_minutes)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{t('已过期', 'Expired')}</div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-3)]">
                {fmtMinutes(display.expired_minutes, locale, display.unit_minutes)}
              </div>
            </div>
          </div>

          <div className="text-xs text-[var(--text-3)]">
            {t(
              '扣减严格遵循先到期先用（FEFO）顺序；已过期分桶销假退回后直接归入失效，不延寿。',
              'Deductions strictly follow First-Expiring-First-Out (FEFO). Refunds against expired buckets lapse immediately without extending expiry.',
            )}
          </div>

          <div className="space-y-2">
            {matching.length === 0 ? (
              <div className="rounded-xl bg-[var(--block-2)] py-10 text-center text-xs text-[var(--text-3)]">
                {t('暂无权益分桶记录', 'No entitlement buckets yet')}
              </div>
            ) : (
              matching.map((b) => {
                const src = SOURCE_LABELS[b.source_type] ?? [b.source_type, b.source_type]
                const statusBadge =
                  b.status === 'active'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : b.status === 'expired'
                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-3)]'
                return (
                  <div key={b.id} className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-[var(--text)]">
                          {locale === 'zh' ? src[0] : src[1]}
                        </span>
                        <span className="truncate font-mono text-[11px] text-[var(--text-3)]">
                          {b.source_ref || b.id}
                        </span>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${statusBadge}`}>
                        {b.status === 'active'
                          ? t('可用', 'Active')
                          : b.status === 'expired'
                            ? t('已过期', 'Expired')
                            : b.status === 'exhausted'
                              ? t('已耗尽', 'Exhausted')
                              : t('未生效', 'Pending')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
                      <span className="text-[var(--text-2)]">
                        {t('原额', 'Orig')}: <strong>{b.original_minutes}m</strong>
                      </span>
                      <span className="text-[var(--primary-text)]">
                        {t('可用', 'Avail')}: <strong>{b.available_minutes}m</strong>
                      </span>
                      {b.held_minutes > 0 && (
                        <span className="text-[var(--warning-text)]">
                          {t('冻结', 'Held')}: <strong>{b.held_minutes}m</strong>
                        </span>
                      )}
                      {b.used_minutes > 0 && (
                        <span className="text-[var(--text-2)]">
                          {t('已用', 'Used')}: <strong>{b.used_minutes}m</strong>
                        </span>
                      )}
                      {b.expired_minutes > 0 && (
                        <span className="text-[var(--danger-text)]">
                          {t('失效', 'Lapsed')}: <strong>{b.expired_minutes}m</strong>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="size-3 shrink-0" />
                        {b.effective_date || '—'} ~ {b.expiry_date || t('长期有效', 'No expiry')}
                      </span>
                      <span>{b.notes}</span>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </Drawer>
  )
}
