import { useState } from 'react'
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  Layers,
  Pencil,
  PieChart,
  Settings2,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react'
import {
  AutoRenewBadge,
  CategoryIcon,
  DueCountdownText,
  PriceChangeBadge,
  StatusBadge,
} from '@/components/SubscriptionBadges'
import { deleteBudgetApi, upsertBudgetApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatMoney } from '@/lib/domain'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { DashboardSummary, DepartmentBudgetStatus } from '@/lib/types'

interface CostDashboardViewProps {
  summary: DashboardSummary | null
  isAdmin: boolean
  existingDepartments: Array<string>
  onSelectSubscription: (id: string) => void
  onMutated: () => void
}

const BAR_COLORS = [
  'var(--brand)',
  'var(--info)',
  'var(--warning)',
  '#7C5CFA',
  '#2B8A7E',
  '#E06D94',
]

export function CostDashboardView({
  summary,
  isAdmin,
  existingDepartments,
  onSelectSubscription,
  onMutated,
}: CostDashboardViewProps) {
  const { t } = useLocale()
  const kpi = summary?.kpi
  const depts = summary?.byDepartment ?? []
  const cats = summary?.byCategory ?? []
  const upcoming = summary?.upcomingItems ?? []
  const zombies = summary?.zombieRiskItems ?? []
  const budgets = summary?.departmentBudgets ?? []
  const priceTrends = summary?.priceTrends ?? []

  // Inline budget configuration modal (safe-area aware centered modal per UI_GUIDELINES §3.4)
  const [budgetModalOpen, setBudgetModalOpen] = useState(false)
  const { rendered: modalRendered, state: modalState } = useAnimatedPresence(
    budgetModalOpen,
    180,
  )
  const [budgetDept, setBudgetDept] = useState('')
  const [budgetLimitText, setBudgetLimitText] = useState('')
  const [budgetWarnPct, setBudgetWarnPct] = useState('85')
  const [budgetNote, setBudgetNote] = useState('')
  const [editingConfigured, setEditingConfigured] = useState(false)
  const [savingBudget, setSavingBudget] = useState(false)

  useBackLayer(budgetModalOpen, () => setBudgetModalOpen(false))

  function openBudgetModal(target?: DepartmentBudgetStatus) {
    if (target) {
      setBudgetDept(target.department)
      setBudgetLimitText(
        target.annualLimitCny > 0 ? String(target.annualLimitCny) : '',
      )
      setBudgetWarnPct(String(target.warningThresholdPct || 85))
      setBudgetNote(target.note || '')
      setEditingConfigured(target.annualLimitCny > 0)
    } else {
      setBudgetDept(existingDepartments[0] ?? '')
      setBudgetLimitText('')
      setBudgetWarnPct('85')
      setBudgetNote('')
      setEditingConfigured(false)
    }
    setBudgetModalOpen(true)
  }

  async function handleSaveBudget(e: React.FormEvent) {
    e.preventDefault()
    const dept = budgetDept.trim()
    const limit = Number(budgetLimitText)
    const warn = Math.min(100, Math.max(10, Math.round(Number(budgetWarnPct) || 85)))
    if (!dept || !Number.isFinite(limit) || limit <= 0) {
      await showToast('warning', t('toast.amountInvalid'))
      return
    }
    setSavingBudget(true)
    try {
      await upsertBudgetApi({
        department: dept,
        annualLimitCny: limit,
        warningThresholdPct: warn,
        note: budgetNote.trim(),
      })
      await showToast('success', t('budget.toastSaved'))
      setBudgetModalOpen(false)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingBudget(false)
    }
  }

  async function handleDeleteBudget() {
    const dept = budgetDept.trim()
    if (!dept) return
    const ok = await confirmAction({
      title: t('budget.confirmDeleteTitle'),
      content: t('budget.confirmDeleteContent', { dept }),
      okType: 'danger',
    })
    if (!ok) return
    setSavingBudget(true)
    try {
      await deleteBudgetApi(dept)
      await showToast('success', t('budget.toastDeleted'))
      setBudgetModalOpen(false)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingBudget(false)
    }
  }

  const allDeptSuggestions = Array.from(
    new Set([
      ...existingDepartments,
      ...depts.map((d) => d.key),
      ...budgets.map((b) => b.department),
    ]),
  ).filter(Boolean)

  return (
    <div className="space-y-4">
      {/* Top 4 summary KPI cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-2)]">
              {t('kpi.monthlyFixed')}
            </span>
            <TrendingUp className="size-4 shrink-0 text-[var(--primary-text)]" />
          </div>
          <div className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--text)] tabular-nums">
            {formatMoney(kpi?.monthlyFixedCostCny ?? 0, 'CNY')}
          </div>
          <div className="mt-1 text-[12px] text-[var(--text-3)]">
            {kpi?.activeCount ?? 0} {t('kpi.activeSuffix')}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-2)]">
              {t('kpi.annualFixed')}
            </span>
            <Layers className="size-4 shrink-0 text-[var(--info-text)]" />
          </div>
          <div className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--text)] tabular-nums">
            {formatMoney(kpi?.annualFixedCostCny ?? 0, 'CNY')}
          </div>
          <div className="mt-1 text-[12px] text-[var(--text-3)]">
            {t('kpi.annualSub')}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-2)]">
              {t('kpi.expiring')}
            </span>
            <CalendarClock className="size-4 shrink-0 text-[var(--warning-text)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tracking-tight text-[var(--text)] tabular-nums">
              {formatMoney(kpi?.upcoming30dAmountCny ?? 0, 'CNY')}
            </span>
            <span className="text-[12px] font-medium text-[var(--warning-text)] tabular-nums">
              {kpi?.expiringCount ?? 0} {t('kpi.itemsUnit')}
            </span>
          </div>
          <div className="mt-1 text-[12px] text-[var(--text-3)] tabular-nums">
            7d: {formatMoney(kpi?.upcoming7dAmountCny ?? 0, 'CNY')}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-2)]">
              {t('kpi.seatWasteTitle')}
            </span>
            <Users className="size-4 shrink-0 text-[var(--danger-text)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-[22px] font-semibold tracking-tight text-[var(--danger-text)]">
              {formatMoney(kpi?.wastedMonthlyCny ?? 0, 'CNY')}
            </span>
            <span className="text-[12px] text-[var(--text-3)]">
              /{t('dashboard.monthlyLabel')}
            </span>
          </div>
          <div className="mt-1 text-[12px] text-[var(--text-3)] tabular-nums">
            {t('kpi.seatWasteSub', {
              idle: kpi?.idleSeats ?? 0,
              over: kpi?.overBudgetDeptCount ?? 0,
            })}
          </div>
        </div>
      </div>

      {/* Department Annual Budget Execution & Renewal Price Hike Tracker (2-column grid) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Department Annual Budget Execution Card */}
        <div className="flex flex-col rounded-2xl bg-[var(--block)] p-5">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <PieChart className="size-4 shrink-0 text-[var(--primary-text)]" />
              <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
                {t('budget.title')}
              </h2>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => openBudgetModal()}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] whitespace-nowrap"
              >
                <Settings2 className="size-3.5" />
                <span>{t('budget.configure')}</span>
              </button>
            )}
          </div>
          <div className="mb-4 text-[12px] text-[var(--text-3)]">
            {t('alloc.postAllocNote')}
          </div>

          {budgets.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-8 text-center text-[13px] text-[var(--text-3)]">
              {t('budget.noBudgets')}
            </div>
          ) : (
            <div className="space-y-3.5">
              {budgets.map((b) => {
                const isOver = b.status === 'over_budget'
                const isWarn = b.status === 'warning'
                const isUnconf = b.status === 'unconfigured'
                const barColor = isOver
                  ? 'var(--danger)'
                  : isWarn
                    ? 'var(--warning)'
                    : isUnconf
                      ? 'var(--text-4)'
                      : 'var(--brand)'
                const barWidth = isUnconf
                  ? 0
                  : Math.max(4, Math.min(100, b.usagePercent))

                return (
                  <div key={b.department} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium text-[var(--text)]">
                          {b.department}
                        </span>
                        {isOver && (
                          <span className="shrink-0 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold leading-none text-[var(--danger-text)]">
                            {t('budget.overBudget')}
                          </span>
                        )}
                        {isWarn && (
                          <span className="shrink-0 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-semibold leading-none text-[var(--warning-text)]">
                            {t('budget.warning')}
                          </span>
                        )}
                        {b.status === 'healthy' && (
                          <span className="shrink-0 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--primary-text)]">
                            {t('budget.healthy')}
                          </span>
                        )}
                        {isUnconf && (
                          <span className="shrink-0 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] leading-none text-[var(--text-3)]">
                            {t('budget.unconfigured')}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2 tabular-nums">
                        {!isUnconf ? (
                          <span
                            className={`text-[12px] font-semibold ${
                              isOver
                                ? 'text-[var(--danger-text)]'
                                : isWarn
                                  ? 'text-[var(--warning-text)]'
                                  : 'text-[var(--text)]'
                            }`}
                          >
                            {b.usagePercent}%
                          </span>
                        ) : (
                          <span className="text-[12px] font-medium text-[var(--text)]">
                            {formatMoney(b.annualSpendCny, 'CNY')}/
                            {t('dashboard.annualLabel')}
                          </span>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => openBudgetModal(b)}
                            aria-label={`${t('budget.editDept')} ${b.department}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                          >
                            <Pencil className="size-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {!isUnconf && (
                      <>
                        <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${barWidth}%`,
                              backgroundColor: barColor,
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)] tabular-nums">
                          <span>
                            {t('budget.spentOfLimit', {
                              spent: formatMoney(b.annualSpendCny, 'CNY'),
                              limit: formatMoney(b.annualLimitCny, 'CNY'),
                            })}
                          </span>
                          {b.remainingCny < 0 ? (
                            <span className="font-medium text-[var(--danger-text)]">
                              {t('budget.overBy', {
                                amount: formatMoney(
                                  Math.abs(b.remainingCny),
                                  'CNY',
                                ),
                              })}
                            </span>
                          ) : (
                            <span>
                              {t('budget.remainBy', {
                                amount: formatMoney(b.remainingCny, 'CNY'),
                              })}
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Renewal Price Hike Tracker Card */}
        <div className="flex flex-col overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="flex items-center justify-between px-5 pt-4 pb-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="size-4 shrink-0 text-[var(--danger-text)]" />
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                {t('price.trendTitle')}
              </h2>
            </div>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1.5 text-[11px] font-semibold leading-none text-[var(--danger-text)] tabular-nums">
              <span>{priceTrends.length}</span>
            </span>
          </div>
          {priceTrends.length === 0 ? (
            <div className="flex flex-1 items-center justify-center px-5 py-8 text-center text-[13px] text-[var(--text-3)]">
              {t('price.noTrends')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {priceTrends.map((pt) => (
                <button
                  key={pt.subscriptionId}
                  type="button"
                  onClick={() => onSelectSubscription(pt.subscriptionId)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors sub-hover-block"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-[var(--text)]">
                        {pt.name}
                      </span>
                      <PriceChangeBadge percent={pt.changePercent} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--text-3)] tabular-nums">
                      <span>{pt.vendor || pt.department || '-'}</span>
                      <span>
                        {formatMoney(pt.previousAmountCny, 'CNY')} →{' '}
                        {formatMoney(pt.currentAmountCny, 'CNY')}
                      </span>
                      <span>{pt.lastChangedDate}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div
                      className={`text-[13px] font-semibold ${
                        pt.annualDeltaCny > 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--primary-text)]'
                      }`}
                    >
                      {pt.annualDeltaCny > 0 ? '+' : ''}
                      {formatMoney(pt.annualDeltaCny, 'CNY')}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      /{t('dashboard.annualLabel')}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Department & Category Cost Breakdown (equal height 2-column grid) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col rounded-2xl bg-[var(--block)] p-5">
          <div className="mb-1 flex items-center gap-2">
            <Building2 className="size-4 shrink-0 text-[var(--primary-text)]" />
            <h2 className="text-[15px] font-semibold text-[var(--text)]">
              {t('dashboard.byDepartment')}
            </h2>
          </div>
          <div className="mb-4 text-[12px] text-[var(--text-3)]">
            {t('alloc.postAllocNote')}
          </div>
          {depts.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-8 text-[13px] text-[var(--text-3)]">
              {t('dashboard.noData')}
            </div>
          ) : (
            <div className="space-y-3.5">
              {depts.map((item, idx) => (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium text-[var(--text)]">
                        {item.label}
                      </span>
                      <span className="shrink-0 rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] leading-none text-[var(--text-3)] tabular-nums">
                        {item.count} {t('kpi.itemsUnit')}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                      <span className="font-semibold text-[var(--text)]">
                        {formatMoney(item.monthlyCostCny, 'CNY')}
                        <span className="ml-0.5 text-[11px] font-normal text-[var(--text-3)]">
                          /{t('dashboard.monthlyLabel')}
                        </span>
                      </span>
                      <span className="hidden text-[12px] text-[var(--text-3)] sm:inline">
                        {formatMoney(item.annualCostCny, 'CNY')}/
                        {t('dashboard.annualLabel')}
                      </span>
                      <span className="w-11 text-right text-[12px] font-medium text-[var(--text-2)]">
                        {item.sharePercent}%
                      </span>
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(3, Math.min(100, item.sharePercent))}%`,
                        backgroundColor: BAR_COLORS[idx % BAR_COLORS.length],
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col rounded-2xl bg-[var(--block)] p-5">
          <div className="mb-4 flex items-center gap-2">
            <Layers className="size-4 shrink-0 text-[var(--info-text)]" />
            <h2 className="text-[15px] font-semibold text-[var(--text)]">
              {t('dashboard.byCategory')}
            </h2>
          </div>
          {cats.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-8 text-[13px] text-[var(--text-3)]">
              {t('dashboard.noData')}
            </div>
          ) : (
            <div className="space-y-3.5">
              {cats.map((item, idx) => (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <div className="flex min-w-0 items-center gap-2">
                      <CategoryIcon
                        category={item.key}
                        className="size-3.5 shrink-0 text-[var(--text-2)]"
                      />
                      <span className="truncate font-medium text-[var(--text)]">
                        {t(`cat.${item.key}`)}
                      </span>
                      <span className="shrink-0 rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] leading-none text-[var(--text-3)] tabular-nums">
                        {item.count} {t('kpi.itemsUnit')}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                      <span className="font-semibold text-[var(--text)]">
                        {formatMoney(item.monthlyCostCny, 'CNY')}
                        <span className="ml-0.5 text-[11px] font-normal text-[var(--text-3)]">
                          /{t('dashboard.monthlyLabel')}
                        </span>
                      </span>
                      <span className="hidden text-[12px] text-[var(--text-3)] sm:inline">
                        {formatMoney(item.annualCostCny, 'CNY')}/
                        {t('dashboard.annualLabel')}
                      </span>
                      <span className="w-11 text-right text-[12px] font-medium text-[var(--text-2)]">
                        {item.sharePercent}%
                      </span>
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(3, Math.min(100, item.sharePercent))}%`,
                        backgroundColor:
                          BAR_COLORS[(idx + 1) % BAR_COLORS.length],
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Upcoming Renewals & Zombie Watchlist */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="flex items-center justify-between px-5 pt-4 pb-3">
            <div className="flex items-center gap-2">
              <CalendarClock className="size-4 shrink-0 text-[var(--warning-text)]" />
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                {t('dashboard.upcoming30')}
              </h2>
            </div>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1.5 text-[11px] font-semibold leading-none text-[var(--warning-text)] tabular-nums">
              <span>{upcoming.length}</span>
            </span>
          </div>
          {upcoming.length === 0 ? (
            <div className="px-5 py-8 text-center text-[13px] text-[var(--text-3)]">
              {t('dashboard.noUpcoming')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {upcoming.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectSubscription(s.id)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors sub-hover-block"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-[var(--text)]">
                        {s.name}
                      </span>
                      <StatusBadge
                        status={s.effectiveStatus}
                        isOverdue={s.isOverdue}
                      />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--text-3)]">
                      <span>{s.department || '-'}</span>
                      <span>{s.nextBillingDate}</span>
                      <DueCountdownText
                        daysUntilDue={s.daysUntilDue}
                        status={s.status}
                      />
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-[13px] font-semibold text-[var(--text)]">
                      {formatMoney(s.amountCny, 'CNY')}
                    </div>
                    {s.currency !== 'CNY' && (
                      <div className="text-[11px] text-[var(--text-3)]">
                        {formatMoney(s.amount, s.currency)}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="flex items-center justify-between px-5 pt-4 pb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0 text-[var(--danger-text)]" />
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                {t('dashboard.zombieWatchlist')}
              </h2>
            </div>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1.5 text-[11px] font-semibold leading-none text-[var(--danger-text)] tabular-nums">
              <span>{zombies.length}</span>
            </span>
          </div>
          {zombies.length === 0 ? (
            <div className="px-5 py-8 text-center text-[13px] text-[var(--text-3)]">
              {t('dashboard.noZombie')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {zombies.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectSubscription(s.id)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors sub-hover-block"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-[var(--text)]">
                        {s.name}
                      </span>
                      <AutoRenewBadge autoRenew isZombieRisk />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--text-3)]">
                      <span>{s.vendor || '-'}</span>
                      <span>{s.ownerName || '-'}</span>
                      <DueCountdownText
                        daysUntilDue={s.daysUntilDue}
                        status={s.status}
                      />
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-[13px] font-semibold text-[var(--danger-text)]">
                      {formatMoney(s.amountCny, 'CNY')}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {s.nextBillingDate}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Safe-Area Aware Centered Budget Configuration Modal */}
      {modalRendered && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
          <div
            data-state={modalState}
            onClick={() => setBudgetModalOpen(false)}
            className="sub-backdrop fixed inset-0 bg-[var(--mask)]"
          />
          <form
            role="dialog"
            aria-modal="true"
            data-state={modalState}
            onSubmit={(e) => void handleSaveBudget(e)}
            className="sub-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--separator)] px-5 py-3.5">
              <h3 className="text-[15px] font-semibold text-[var(--text)]">
                {t('budget.modalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setBudgetModalOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
              <div className="space-y-1.5">
                <label className="block text-[12px] font-medium text-[var(--text-2)]">
                  {t('budget.deptLabel')}
                </label>
                <input
                  type="text"
                  value={budgetDept}
                  onChange={(e) => setBudgetDept(e.target.value)}
                  placeholder={t('budget.deptPlaceholder')}
                  className="sub-input"
                />
                {allDeptSuggestions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {allDeptSuggestions.slice(0, 8).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setBudgetDept(d)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          budgetDept === d
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-[12px] font-medium text-[var(--text-2)]">
                    {t('budget.annualLimit')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="100"
                    value={budgetLimitText}
                    onChange={(e) => setBudgetLimitText(e.target.value)}
                    placeholder="200000"
                    className="sub-input tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] font-medium text-[var(--text-2)]">
                    {t('budget.warningPct')}
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={budgetWarnPct}
                    onChange={(e) => setBudgetWarnPct(e.target.value)}
                    className="sub-input tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[12px] font-medium text-[var(--text-2)]">
                  {t('budget.note')}
                </label>
                <input
                  type="text"
                  value={budgetNote}
                  onChange={(e) => setBudgetNote(e.target.value)}
                  placeholder={t('budget.notePlaceholder')}
                  className="sub-input"
                />
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--separator)] px-5 py-3">
              <div>
                {editingConfigured && (
                  <button
                    type="button"
                    disabled={savingBudget}
                    onClick={() => void handleDeleteBudget()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-[12px] font-medium text-[var(--danger-text)] hover:opacity-85"
                  >
                    <Trash2 className="size-3.5" />
                    <span>{t('budget.delete')}</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBudgetModalOpen(false)}
                  className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                >
                  {t('form.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingBudget}
                  className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white sub-hover-primary disabled:opacity-60"
                >
                  {savingBudget ? t('form.saving') : t('budget.save')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
