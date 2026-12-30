import { useEffect, useState } from 'react'
import { CheckCircle2, Search } from 'lucide-react'
import {
  DirectionBadge,
  InvoiceStatusBadge,
  PlanStatusBadge,
} from '@/components/ContractBadges'
import { PlanFormModal } from '@/components/PlanFormModal'
import { AppSelect } from '@/components/AppSelect'
import { fetchPlans } from '@/lib/api'
import { formatMoney } from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AuthUser,
  ContractDirection,
  PaymentPlanEffectiveStatus,
  PaymentPlanWithContract,
} from '@/lib/types'

// 模块级 SWR 缓存：切换 Tab 返回「收付款计划」时瞬间展示上次数据，后台静默刷新，零骨架屏闪烁
let cachedPlans: Array<PaymentPlanWithContract> | null = null

interface PlansViewProps {
  currentUser: AuthUser | null
  refreshKey: number
  onOpenContract: (contractId: string) => void
  onChanged: () => void
}

export function PlansView({
  currentUser,
  refreshKey,
  onOpenContract,
  onChanged,
}: PlansViewProps) {
  const { t } = useLocale()
  const [items, setItems] = useState<Array<PaymentPlanWithContract>>(
    () => cachedPlans ?? [],
  )
  const [hasLoaded, setHasLoaded] = useState(() => cachedPlans !== null)
  const [status, setStatus] = useState<PaymentPlanEffectiveStatus | 'all'>(
    'all',
  )
  const [direction, setDirection] = useState<ContractDirection | 'all'>('all')
  const [keyword, setKeyword] = useState('')
  const [recording, setRecording] = useState<PaymentPlanWithContract | null>(
    null,
  )
  const [activePlan, setActivePlan] = useState<PaymentPlanWithContract | null>(
    null,
  )

  useEffect(() => {
    let cancelled = false
    void fetchPlans({ status, direction, keyword })
      .then((res) => {
        if (!cancelled) {
          const next = res.items ?? []
          setItems(next)
          if (status === 'all' && direction === 'all' && !keyword.trim()) {
            cachedPlans = next
          }
          setHasLoaded(true)
        }
      })
      .catch(async (err) => {
        if (!cancelled) {
          setHasLoaded(true)
          await showToast('error', (err as Error).message)
        }
      })
    return () => {
      cancelled = true
    }
  }, [status, direction, keyword, refreshKey])

  const statusTabs: Array<PaymentPlanEffectiveStatus | 'all'> = [
    'all',
    'overdue',
    'pending',
    'paid',
  ]

  return (
    <div className="space-y-4">
      {/* 筛选栏：移动端搜索框独占整行 w-full，筛选胶囊折行等高 h-9；桌面端同排等高 h-8 */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {statusTabs.map((st) => {
            const active = status === st
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatus(st)}
                className={`inline-flex h-9 md:h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-xs font-medium transition ${
                  active
                    ? 'bg-[var(--brand)] text-white'
                    : 'bg-[var(--block)] text-[var(--text-2)] ct-hover-block'
                }`}
              >
                {t(`plan_${st}`)}
              </button>
            )
          })}
          <AppSelect
            variant="pill"
            value={direction}
            onValueChange={(v) =>
              setDirection(v as ContractDirection | 'all')
            }
            options={[
              { value: 'all', label: t('dir_all') },
              { value: 'receivable', label: t('dir_receivable') },
              { value: 'payable', label: t('dir_payable') },
            ]}
          />
        </div>

        <div className="relative order-first w-full md:order-last md:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            className="ct-input with-icon !h-9 md:!h-8 md:!rounded-full"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('planSearchPlaceholder')}
          />
        </div>
      </div>

      {!hasLoaded ? (
        <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-1">
          <div className="text-sm font-medium text-[var(--text)]">
            {t('emptyPlans')}
          </div>
          <div className="text-xs text-[var(--text-3)]">
            {t('emptyPlansHint')}
          </div>
        </div>
      ) : (
        <>
          {/* 宽屏表格 */}
          <div className="hidden overflow-x-auto rounded-2xl bg-[var(--block)] md:block">
            <table className="w-full min-w-[920px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="px-4 py-3 font-medium whitespace-nowrap">{t('colPlanStage')}</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">
                    {t('colCounterparty')}
                  </th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">{t('colPlanDate')}</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">
                    {t('colPlanAmount')}
                  </th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">{t('colInvoice')}</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">{t('colStatus')}</th>
                  <th className="px-4 py-3 text-right font-medium whitespace-nowrap">
                    {t('colAction')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {items.map((p) => {
                  const canEdit = Boolean(
                    currentUser &&
                      (currentUser.isAdmin || currentUser.userid === p.ownerId),
                  )
                  return (
                    <tr
                      key={p.id}
                      onClick={() => onOpenContract(p.contractId)}
                      className="cursor-pointer transition ct-hover-block"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <DirectionBadge direction={p.direction} />
                          <span className="font-medium text-[var(--text)]">
                            {p.stageName}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {p.contractNo} · {p.contractTitle}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[var(--text-2)]">
                        {p.counterpartyName}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums text-[var(--text)]">
                        <div>{p.plannedDate}</div>
                        {p.actualDate && (
                          <div className="text-[11px] text-[var(--primary-text)]">
                            实: {p.actualDate}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-[var(--text)]">
                          {formatMoney(p.plannedAmount, p.currency)}
                        </div>
                        {p.actualAmount !== null && (
                          <div className="text-[11px] text-[var(--primary-text)]">
                            实: {formatMoney(p.actualAmount, p.currency)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <InvoiceStatusBadge status={p.invoiceStatus} />
                        {p.invoiceNo && (
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {p.invoiceNo}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <PlanStatusBadge
                          status={p.effectiveStatus}
                          daysOverdue={p.daysOverdue}
                        />
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canEdit && p.status !== 'paid' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setActivePlan(p)
                              setRecording(p)
                            }}
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--brand)] px-2.5 py-1 text-[11px] font-medium text-white ct-hover-primary"
                          >
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            {t('recordPayment')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenContract(p.contractId)}
                            className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-2.5 py-1 text-[11px] text-[var(--text-2)] ct-hover-fill"
                          >
                            详情
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* 窄屏卡片（< 768px，零横向溢出） */}
          <div className="space-y-2.5 md:hidden">
            {items.map((p) => {
              const canEdit = Boolean(
                currentUser &&
                  (currentUser.isAdmin || currentUser.userid === p.ownerId),
              )
              return (
                <div
                  key={p.id}
                  onClick={() => onOpenContract(p.contractId)}
                  className="rounded-2xl bg-[var(--block)] p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <DirectionBadge direction={p.direction} />
                        <span className="truncate text-sm font-semibold text-[var(--text)]">
                          {p.stageName}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                        {p.contractNo} · {p.counterpartyName}
                      </div>
                    </div>
                    <PlanStatusBadge
                      status={p.effectiveStatus}
                      daysOverdue={p.daysOverdue}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-2)]">
                      {t('plannedDate')}: {p.plannedDate}
                    </span>
                    <span className="text-sm font-bold text-[var(--text)]">
                      {formatMoney(p.plannedAmount, p.currency)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-[var(--separator)]">
                    <div className="flex items-center gap-1.5">
                      <InvoiceStatusBadge status={p.invoiceStatus} />
                      {p.invoiceNo && (
                        <span className="text-[11px] text-[var(--text-3)]">
                          {p.invoiceNo}
                        </span>
                      )}
                    </div>
                    {canEdit && p.status !== 'paid' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setActivePlan(p)
                          setRecording(p)
                        }}
                        className="rounded-lg bg-[var(--brand)] px-3 py-1 text-xs font-medium text-white"
                      >
                        {t('recordPayment')}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {activePlan && (
        <PlanFormModal
          open={Boolean(recording)}
          mode="record_payment"
          contractId={activePlan.contractId}
          plan={activePlan}
          onClose={() => setRecording(null)}
          onSaved={() => {
            setRecording(null)
            onChanged()
          }}
        />
      )}
    </div>
  )
}
