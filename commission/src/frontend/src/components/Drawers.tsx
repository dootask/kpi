import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  DrawerShell,
  StatusPill,
  TierCurveChart,
  UserPicker,
} from '@/components/CommonUI'
import { api } from '@/lib/api'
import { createAppealTaskViaHost, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import {
  centsToYuanInput,
  formatBps,
  formatCents,
  yuanInputToCents,
  type AppealRecord,
  type CommissionPlan,
  type DepartmentLite,
  type EarningEntry,
  type PlanTier,
  type SalesLine,
  type SalesSplit,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

/* ---------------- 1. Explain Earning Drawer ---------------- */
export function ExplainEarningDrawer({
  open,
  entry,
  onClose,
  onRaiseAppeal,
}: {
  open: boolean
  entry: EarningEntry | null
  onClose: () => void
  onRaiseAppeal: (entry: EarningEntry) => void
}) {
  const { locale, t } = useLocale()
  const display = useFrozenSnapshot(entry, open)
  const [detail, setDetail] = useState<{
    entry: EarningEntry
    planSnapshot: Record<string, unknown> | null
    salesLine: SalesLine | null
  } | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open || !entry) return
    setLoading(true)
    api
      .explainEarning(entry.id)
      .then((res) => setDetail(res))
      .catch(() => setDetail(null))
      .finally(() => setLoading(false))
  }, [open, entry?.id])

  const active = detail?.entry ?? display
  const fDetail = (active?.formulaDetail ?? {}) as Record<string, unknown>
  const slices = Array.isArray(fDetail.afterSlices)
    ? (fDetail.afterSlices as Array<Record<string, unknown>>)
    : []

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={locale === 'zh' ? '提成公式与档位解释' : 'Commission Formula & Audit'}
      subtitle={active ? `${active.orderNo || active.period} · ${active.planName}` : undefined}
      footer={
        active ? (
          <>
            {!active.isLocked && active.entryKind === 'commission' ? (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onRaiseAppeal(active)
                }}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--warning-soft)] px-3.5 text-xs font-medium text-[var(--warning-text)] hover:opacity-90"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {t('submitAppeal')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {t('close')}
            </button>
          </>
        ) : null
      }
    >
      {active ? (
        <div className="space-y-5">
          <div className="rounded-xl bg-[var(--block-2)] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[var(--text-3)]">
                {locale === 'zh' ? '本笔核算提成' : 'Computed Commission'}
              </span>
              <StatusPill
                tone={
                  active.entryKind === 'clawback'
                    ? 'danger'
                    : active.stage === 'estimated'
                      ? 'warning'
                      : active.isLocked
                        ? 'info'
                        : 'primary'
                }
              >
                {active.isLocked
                  ? locale === 'zh'
                    ? '已锁单冻结'
                    : 'Locked'
                  : active.stage === 'estimated'
                    ? t('stageEstimated')
                    : active.stage === 'frozen'
                      ? t('stageFrozen')
                      : t('stagePayable')}
              </StatusPill>
            </div>
            <div
              className={`mt-1 text-2xl font-bold tabular-nums ${
                active.commissionCents < 0
                  ? 'text-[var(--danger-text)]'
                  : 'text-[var(--primary-text)]'
              }`}
            >
              {formatCents(active.commissionCents, active.commissionCents < 0)}
            </div>
            <p className="mt-2 rounded-lg bg-[var(--block)] p-2.5 font-mono text-xs leading-relaxed text-[var(--text)]">
              {active.formulaText}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '订单 / 客户' : 'Order / Customer'}</div>
              <div className="mt-0.5 font-medium text-[var(--text)]">
                {active.orderNo || '—'} {active.customerName ? `· ${active.customerName}` : ''}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '命中方案版本' : 'Plan Snapshot'}</div>
              <div className="mt-0.5 font-medium text-[var(--text)]">
                {active.planName} v{active.planVersion}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '本笔计提基数' : 'Line Base'}</div>
              <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                {formatCents(active.baseCents)} ({formatBps(active.splitBps)})
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '触发档位' : 'Triggered Tier'}</div>
              <div className="mt-0.5 font-medium text-[var(--text)]">
                {active.triggeredTierLabel || '—'}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '累计前基数' : 'Cumulative Before'}</div>
              <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                {formatCents(active.cumBeforeCents)}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '累计后基数' : 'Cumulative After'}</div>
              <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                {formatCents(active.cumAfterCents)}
              </div>
            </div>
          </div>

          {slices.length > 0 ? (
            <div>
              <h3 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                {locale === 'zh' ? '阶梯分段拆解（累计函数明细）' : 'Cumulative Tier Breakdown'}
              </h3>
              <div className="overflow-hidden rounded-xl bg-[var(--block-2)]">
                {slices.map((s, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    style={idx > 0 ? { borderTop: '1px solid var(--separator)' } : undefined}
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text)]">{String(s.tier ?? '')}</div>
                      <div className="text-[var(--text-3)] tabular-nums">
                        {locale === 'zh' ? '段内基数' : 'Slice'}: {formatCents(Number(s.sliceBaseCents ?? 0))} × {formatBps(Number(s.rateBps ?? 0))}
                      </div>
                    </div>
                    <div className="shrink-0 font-semibold tabular-nums text-[var(--text)]">
                      {formatCents(Number(s.commissionCents ?? 0))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {loading ? (
            <div className="text-xs text-[var(--text-3)]">{t('loading')}</div>
          ) : null}
        </div>
      ) : null}
    </DrawerShell>
  )
}

/* ---------------- 2. Plan Editor Drawer ---------------- */
export function PlanEditorDrawer({
  open,
  plan,
  departments,
  onClose,
  onSaved,
}: {
  open: boolean
  plan: CommissionPlan | null
  departments: Array<DepartmentLite>
  onClose: () => void
  onSaved: () => void
}) {
  const { locale, t } = useLocale()
  const displayPlan = useFrozenSnapshot(plan, open)
  const isEdit = Boolean(open ? plan : displayPlan)

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [status, setStatus] = useState<'draft' | 'active' | 'archived'>('draft')
  const [scopeType, setScopeType] = useState<'all' | 'department' | 'category' | 'user'>('all')
  const [scopeValue, setScopeValue] = useState('')
  const [effectiveFrom, setEffectiveFrom] = useState('2026-01-01')
  const [effectiveTo, setEffectiveTo] = useState('')
  const [basis, setBasis] = useState<'deal' | 'invoice' | 'receipt'>('receipt')
  const [calcMode, setCalcMode] = useState<'progressive' | 'cliff'>('progressive')
  const [splitMode, setSplitMode] = useState<'personal_cumulative' | 'deal_pool'>('personal_cumulative')
  const [deductTax, setDeductTax] = useState(false)
  const [deductCost, setDeductCost] = useState(false)
  const [minMarginPct, setMinMarginPct] = useState('0')
  const [probationPct, setProbationPct] = useState('100')
  const [fixedBonusYuan, setFixedBonusYuan] = useState('0')
  const [capYuan, setCapYuan] = useState('0')
  const [floorYuan, setFloorYuan] = useState('0')
  const [carryNegative, setCarryNegative] = useState(true)
  const [description, setDescription] = useState('')
  const [tiers, setTiers] = useState<Array<{ minYuan: string; maxYuan: string; ratePct: string }>>([
    { minYuan: '0', maxYuan: '10000', ratePct: '5' },
    { minYuan: '10000', maxYuan: '', ratePct: '10' },
  ])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (plan) {
      setCode(plan.code)
      setName(plan.name)
      setStatus(plan.status)
      setScopeType(plan.scopeType)
      setScopeValue(plan.scopeValue)
      setEffectiveFrom(plan.effectiveFrom || '2026-01-01')
      setEffectiveTo(plan.effectiveTo || '')
      setBasis(plan.basis)
      setCalcMode(plan.calcMode)
      setSplitMode(plan.splitMode)
      setDeductTax(plan.deductTax)
      setDeductCost(plan.deductCost)
      setMinMarginPct(String(plan.minMarginBps / 100))
      setProbationPct(String(plan.probationBps / 100))
      setFixedBonusYuan(String(plan.fixedBonusCents / 100))
      setCapYuan(String(plan.capCents / 100))
      setFloorYuan(String(plan.floorCents / 100))
      setCarryNegative(plan.carryNegative)
      setDescription(plan.description)
      setTiers(
        plan.tiers.length > 0
          ? plan.tiers.map((ti) => ({
              minYuan: String(ti.minCents / 100),
              maxYuan: ti.maxCents < 0 ? '' : String(ti.maxCents / 100),
              ratePct: String(ti.rateBps / 100),
            }))
          : [{ minYuan: '0', maxYuan: '', ratePct: '5' }],
      )
    } else {
      setCode(`PLAN-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`)
      setName('')
      setStatus('draft')
      setScopeType('all')
      setScopeValue('')
      setEffectiveFrom('2026-01-01')
      setEffectiveTo('')
      setBasis('receipt')
      setCalcMode('progressive')
      setSplitMode('personal_cumulative')
      setDeductTax(false)
      setDeductCost(false)
      setMinMarginPct('0')
      setProbationPct('80')
      setFixedBonusYuan('0')
      setCapYuan('0')
      setFloorYuan('0')
      setCarryNegative(true)
      setDescription('')
      setTiers([
        { minYuan: '0', maxYuan: '10000', ratePct: '5' },
        { minYuan: '10000', maxYuan: '', ratePct: '10' },
      ])
    }
  }, [open, plan])

  const parsedTiers: Array<PlanTier> = tiers.map((r, i) => ({
    sortOrder: i,
    minCents: yuanInputToCents(r.minYuan),
    maxCents: r.maxYuan.trim() === '' ? -1 : yuanInputToCents(r.maxYuan),
    rateBps: Math.round((Number(r.ratePct) || 0) * 100),
    fixedCents: 0,
  }))

  async function handleSave() {
    if (!name.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写方案名称' : 'Plan name is required')
      return
    }
    setSaving(true)
    try {
      const payload = {
        code: code.trim(),
        name: name.trim(),
        status,
        scopeType,
        scopeValue: scopeValue.trim(),
        effectiveFrom,
        effectiveTo,
        basis,
        calcMode,
        splitMode,
        deductTax,
        deductCost,
        minMarginBps: Math.round((Number(minMarginPct) || 0) * 100),
        probationBps: Math.round((Number(probationPct) || 100) * 100),
        fixedBonusCents: yuanInputToCents(fixedBonusYuan),
        capCents: yuanInputToCents(capYuan),
        floorCents: yuanInputToCents(floorYuan),
        carryNegative,
        description: description.trim(),
        tiers: parsedTiers,
      }
      if (plan) {
        await api.updatePlan(plan.id, payload)
      } else {
        await api.createPlan(payload)
      }
      await showToast('success', locale === 'zh' ? '方案已保存（仅影响未锁结算）' : 'Plan saved')
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      widthClass="md:w-[640px]"
      title={
        isEdit
          ? locale === 'zh'
            ? '编辑提成方案'
            : 'Edit Commission Plan'
          : t('newPlan')
      }
      subtitle={
        locale === 'zh'
          ? '锁单后修改方案绝不改变历史已锁结算结果'
          : 'Plan edits never alter locked historical statements'
      }
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white comm-hover-primary disabled:opacity-50"
          >
            {saving ? t('loading') : t('save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '方案名称 *' : 'Plan Name *'}
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={locale === 'zh' ? '例如：2026 标准阶梯累进方案' : 'e.g. 2026 Standard Progressive'}
              className="comm-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '方案编码' : 'Plan Code'}
            </label>
            <input
              value={code}
              disabled={isEdit}
              onChange={(e) => setCode(e.target.value)}
              className="comm-input disabled:opacity-60"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '计提口径' : 'Recognition Basis'}
            </label>
            <AppSelect
              value={basis}
              onValueChange={(v) => setBasis(v as 'deal' | 'invoice' | 'receipt')}
              options={[
                { value: 'receipt', label: t('basisReceipt') },
                { value: 'deal', label: t('basisDeal') },
                { value: 'invoice', label: t('basisInvoice') },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '阶梯算法' : 'Tier Algorithm'}
            </label>
            <AppSelect
              value={calcMode}
              onValueChange={(v) => setCalcMode(v as 'progressive' | 'cliff')}
              options={[
                { value: 'progressive', label: t('modeProgressive') },
                { value: 'cliff', label: t('modeCliff') },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '多人分摊模式（互斥）' : 'Split Mode (Exclusive)'}
            </label>
            <AppSelect
              value={splitMode}
              onValueChange={(v) => setSplitMode(v as 'personal_cumulative' | 'deal_pool')}
              options={[
                { value: 'personal_cumulative', label: t('splitPersonal') },
                { value: 'deal_pool', label: t('splitDealPool') },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '适用范围' : 'Scope'}
            </label>
            <AppSelect
              value={scopeType}
              onValueChange={(v) => setScopeType(v as 'all' | 'department' | 'category' | 'user')}
              options={[
                { value: 'all', label: locale === 'zh' ? '全员默认' : 'All Staff' },
                { value: 'department', label: locale === 'zh' ? '按部门' : 'Department' },
                { value: 'category', label: locale === 'zh' ? '按产品品类' : 'Product Category' },
                { value: 'user', label: locale === 'zh' ? '指定成员' : 'Specific Member' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '范围值' : 'Scope Value'}
            </label>
            {scopeType === 'department' && departments.length > 0 ? (
              <AppSelect
                value={scopeValue}
                onValueChange={setScopeValue}
                placeholder={locale === 'zh' ? '选择部门' : 'Select dept'}
                options={departments.map((d) => ({ value: d.name, label: d.name }))}
              />
            ) : (
              <input
                value={scopeValue}
                disabled={scopeType === 'all'}
                onChange={(e) => setScopeValue(e.target.value)}
                placeholder={scopeType === 'category' ? 'saas / enterprise' : '—'}
                className="comm-input disabled:opacity-50"
              />
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '状态' : 'Status'}
            </label>
            <AppSelect
              value={status}
              onValueChange={(v) => setStatus(v as 'draft' | 'active' | 'archived')}
              options={[
                { value: 'active', label: t('statusActive') },
                { value: 'draft', label: t('statusDraft') },
                { value: 'archived', label: t('statusArchived') },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '生效开始日期' : 'Effective From'}
            </label>
            <input
              type="date"
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
              className="comm-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '失效日期（空为长期）' : 'Effective To'}
            </label>
            <input
              type="date"
              value={effectiveTo}
              onChange={(e) => setEffectiveTo(e.target.value)}
              className="comm-input"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-2 py-1 text-xs">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={deductTax}
              onChange={(e) => setDeductTax(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{locale === 'zh' ? '剔税后计提' : 'Deduct Tax'}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={deductCost}
              onChange={(e) => setDeductCost(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{locale === 'zh' ? '扣成本按毛利计提' : 'Deduct Cost'}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={carryNegative}
              onChange={(e) => setCarryNegative(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{locale === 'zh' ? '负数自动结转下期' : 'Carry Forward Negative'}</span>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '毛利门槛 %' : 'Min Margin %'}
            </label>
            <input
              type="number"
              value={minMarginPct}
              onChange={(e) => setMinMarginPct(e.target.value)}
              className="comm-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '试用期系数 %' : 'Probation %'}
            </label>
            <input
              type="number"
              value={probationPct}
              onChange={(e) => setProbationPct(e.target.value)}
              className="comm-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '每单固定奖(元)' : 'Fixed Bonus'}
            </label>
            <input
              type="number"
              value={fixedBonusYuan}
              onChange={(e) => setFixedBonusYuan(e.target.value)}
              className="comm-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '单期保底(元)' : 'Floor'}
            </label>
            <input
              type="number"
              value={floorYuan}
              onChange={(e) => setFloorYuan(e.target.value)}
              className="comm-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '单期封顶(元)' : 'Cap (0=none)'}
            </label>
            <input
              type="number"
              value={capYuan}
              onChange={(e) => setCapYuan(e.target.value)}
              className="comm-input tabular-nums"
            />
          </div>
        </div>

        {/* Tier Rows */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text)]">
              {locale === 'zh' ? '阶梯档位配置（金额单位：元）' : 'Commission Tiers (RMB)'}
            </span>
            <button
              type="button"
              onClick={() => {
                const last = tiers[tiers.length - 1]
                setTiers([
                  ...tiers,
                  { minYuan: last?.maxYuan || '50000', maxYuan: '', ratePct: '15' },
                ])
              }}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
            >
              <Plus className="h-3.5 w-3.5" />
              {locale === 'zh' ? '添加档位' : 'Add Tier'}
            </button>
          </div>
          <div className="space-y-2">
            {tiers.map((row, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_1fr_90px_32px] items-center gap-2">
                <input
                  type="number"
                  value={row.minYuan}
                  onChange={(e) => {
                    const next = [...tiers]
                    next[idx] = { ...next[idx], minYuan: e.target.value }
                    setTiers(next)
                  }}
                  placeholder="下限(元)"
                  className="comm-input tabular-nums"
                />
                <input
                  type="number"
                  value={row.maxYuan}
                  onChange={(e) => {
                    const next = [...tiers]
                    next[idx] = { ...next[idx], maxYuan: e.target.value }
                    setTiers(next)
                  }}
                  placeholder={locale === 'zh' ? '上限(留空=∞)' : 'Max (∞)'}
                  className="comm-input tabular-nums"
                />
                <input
                  type="number"
                  step="0.5"
                  value={row.ratePct}
                  onChange={(e) => {
                    const next = [...tiers]
                    next[idx] = { ...next[idx], ratePct: e.target.value }
                    setTiers(next)
                  }}
                  placeholder="比例%"
                  className="comm-input tabular-nums"
                />
                <button
                  type="button"
                  disabled={tiers.length <= 1}
                  onClick={() => setTiers(tiers.filter((_, i) => i !== idx))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)] disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Live SVG Curve Preview */}
        <div className="rounded-xl bg-[var(--block-2)] p-3">
          <div className="mb-1 text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '实时阶梯曲线预览' : 'Live Curve Preview'} (
            {calcMode === 'progressive' ? t('modeProgressive') : t('modeCliff')})
          </div>
          <TierCurveChart tiers={parsedTiers} calcMode={calcMode} />
        </div>

        <div>
          <label className="mb-1 block text-xs text-[var(--text-2)]">
            {locale === 'zh' ? '方案说明' : 'Description'}
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="comm-textarea"
          />
        </div>
      </div>
    </DrawerShell>
  )
}

/* ---------------- 3. New Order / Splits Drawer ---------------- */
export function SalesOrderDrawer({
  open,
  editLine,
  defaultPeriod,
  departments,
  onClose,
  onSaved,
}: {
  open: boolean
  editLine: SalesLine | null
  defaultPeriod: string
  departments: Array<DepartmentLite>
  onClose: () => void
  onSaved: () => void
}) {
  const { locale, t } = useLocale()
  const display = useFrozenSnapshot(editLine, open)
  const isSplitEdit = Boolean(open ? editLine : display)

  const [orderNo, setOrderNo] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [category, setCategory] = useState('saas')
  const [department, setDepartment] = useState('华东销售部')
  const [dealDate, setDealDate] = useState('2026-12-20')
  const [grossYuan, setGrossYuan] = useState('12000')
  const [costYuan, setCostYuan] = useState('2400')
  const [taxPct, setTaxPct] = useState('0')
  const [initialReceiptYuan, setInitialReceiptYuan] = useState('12000')
  const [splits, setSplits] = useState<Array<SalesSplit>>([
    { userId: 1, userName: '林晓明', bps: 10000 },
  ])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editLine) {
      setOrderNo(editLine.orderNo)
      setCustomerName(editLine.customerName)
      setCategory(editLine.productCategory)
      setDepartment(editLine.department || '华东销售部')
      setDealDate(editLine.dealDate)
      setGrossYuan(centsToYuanInput(editLine.grossAmountCents))
      setCostYuan(centsToYuanInput(editLine.costCents))
      setTaxPct(String(editLine.taxRateBps / 100))
      setSplits(
        editLine.splits.length > 0
          ? editLine.splits.map((s) => ({ ...s }))
          : [{ userId: 1, userName: '林晓明', bps: 10000 }],
      )
    } else {
      setOrderNo(`ORD-${defaultPeriod.replace('-', '')}-${Math.floor(100 + Math.random() * 899)}`)
      setCustomerName('')
      setCategory('saas')
      setDepartment(departments[0]?.name || '华东销售部')
      setDealDate(`${defaultPeriod}-20`)
      setGrossYuan('12000')
      setCostYuan('2400')
      setTaxPct('0')
      setInitialReceiptYuan('12000')
      setSplits([{ userId: 1, userName: '林晓明', bps: 10000 }])
    }
  }, [open, editLine, defaultPeriod])

  const bpsSum = splits.reduce((acc, s) => acc + (Number(s.bps) || 0), 0)

  async function handleSave() {
    if (bpsSum !== 10000) {
      await showToast(
        'warning',
        locale === 'zh'
          ? `分摊基点总和必须严格等于 10000（当前 ${bpsSum}）`
          : `Split basis points must equal 10000 (currently ${bpsSum})`,
      )
      return
    }
    setSaving(true)
    try {
      if (editLine) {
        await api.updateSplits(editLine.id, {
          department,
          costCents: yuanInputToCents(costYuan),
          hasCost: true,
          splits,
        })
        await showToast('success', locale === 'zh' ? '已更新并冻结分摊归属' : 'Splits updated & frozen')
      } else {
        if (!orderNo.trim()) {
          await showToast('warning', locale === 'zh' ? '请填写订单号' : 'Order number required')
          setSaving(false)
          return
        }
        await api.createSalesLine({
          orderNo: orderNo.trim(),
          sourceNo: `SRC-${orderNo.trim()}`,
          customerName: customerName.trim(),
          productCategory: category,
          department,
          dealDate,
          period: dealDate.slice(0, 7),
          grossAmountCents: yuanInputToCents(grossYuan),
          costCents: yuanInputToCents(costYuan),
          hasCost: true,
          taxRateBps: Math.round((Number(taxPct) || 0) * 100),
          initialReceiptCents: yuanInputToCents(initialReceiptYuan),
          splits,
        })
        await showToast('success', locale === 'zh' ? '业绩已录入并完成重算' : 'Order saved & recalculated')
      }
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={isSplitEdit ? `${t('editSplits')} · ${orderNo}` : t('newOrder')}
      subtitle={t('splitsSumHint')}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving || bpsSum !== 10000}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white comm-hover-primary disabled:opacity-50"
          >
            {saving ? t('loading') : t('save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {!isSplitEdit ? (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '订单号 *' : 'Order No *'}
                </label>
                <input value={orderNo} onChange={(e) => setOrderNo(e.target.value)} className="comm-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '客户名称' : 'Customer'}
                </label>
                <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="comm-input" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '产品品类' : 'Category'}
                </label>
                <AppSelect
                  value={category}
                  onValueChange={setCategory}
                  options={[
                    { value: 'saas', label: 'SaaS 订阅' },
                    { value: 'enterprise', label: '政企大单' },
                    { value: 'hardware', label: '智能硬件' },
                    { value: 'service', label: '实施服务' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '归属部门' : 'Department'}
                </label>
                {departments.length > 0 ? (
                  <AppSelect
                    value={department}
                    onValueChange={setDepartment}
                    options={departments.map((d) => ({ value: d.name, label: d.name }))}
                  />
                ) : (
                  <input value={department} onChange={(e) => setDepartment(e.target.value)} className="comm-input" />
                )}
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '成交日期' : 'Deal Date'}
                </label>
                <input type="date" value={dealDate} onChange={(e) => setDealDate(e.target.value)} className="comm-input" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '订单总额(元)' : 'Gross (RMB)'}
                </label>
                <input type="number" value={grossYuan} onChange={(e) => setGrossYuan(e.target.value)} className="comm-input tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '首期回款(元)' : 'Initial Receipt'}
                </label>
                <input type="number" value={initialReceiptYuan} onChange={(e) => setInitialReceiptYuan(e.target.value)} className="comm-input tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '成本(元)' : 'Cost (RMB)'}
                </label>
                <input type="number" value={costYuan} onChange={(e) => setCostYuan(e.target.value)} className="comm-input tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '税率 %' : 'Tax %'}
                </label>
                <input type="number" value={taxPct} onChange={(e) => setTaxPct(e.target.value)} className="comm-input tabular-nums" />
              </div>
            </div>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '成本补齐(元)' : 'Cost (RMB)'}
              </label>
              <input type="number" value={costYuan} onChange={(e) => setCostYuan(e.target.value)} className="comm-input tabular-nums" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '归属部门' : 'Department'}
              </label>
              <input value={department} onChange={(e) => setDepartment(e.target.value)} className="comm-input" />
            </div>
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text)]">
              {locale === 'zh' ? '多人业绩分摊（基点合计 10000 = 100%）' : 'Multi-Owner Splits (Sum = 10000 bps)'}
            </span>
            <div className="flex items-center gap-2">
              <StatusPill tone={bpsSum === 10000 ? 'primary' : 'danger'}>
                {bpsSum} / 10000 bps
              </StatusPill>
              <button
                type="button"
                onClick={() => {
                  const remain = Math.max(0, 10000 - bpsSum)
                  setSplits([...splits, { userId: 0, userName: '', bps: remain }])
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
              >
                <Plus className="h-3.5 w-3.5" />
                {locale === 'zh' ? '添加分摊人' : 'Add Owner'}
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {splits.map((sp, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_110px_32px] items-center gap-2">
                <UserPicker
                  userid={sp.userId}
                  name={sp.userName}
                  onChange={(u) => {
                    const next = [...splits]
                    next[idx] = { ...next[idx], userId: u.userid, userName: u.name }
                    setSplits(next)
                  }}
                />
                <input
                  type="number"
                  value={sp.bps}
                  onChange={(e) => {
                    const next = [...splits]
                    next[idx] = { ...next[idx], bps: Math.max(0, Number(e.target.value) || 0) }
                    setSplits(next)
                  }}
                  placeholder="bps"
                  className="comm-input tabular-nums"
                />
                <button
                  type="button"
                  disabled={splits.length <= 1}
                  onClick={() => setSplits(splits.filter((_, i) => i !== idx))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)] disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </DrawerShell>
  )
}

/* ---------------- 4. Receipt / Refund Drawer ---------------- */
export function ReceiptRefundDrawer({
  open,
  line,
  defaultPeriod,
  onClose,
  onSaved,
}: {
  open: boolean
  line: SalesLine | null
  defaultPeriod: string
  onClose: () => void
  onSaved: () => void
}) {
  const { locale, t } = useLocale()
  const display = useFrozenSnapshot(line, open)
  const [entryType, setEntryType] = useState<'receipt' | 'refund'>('receipt')
  const [sourceNo, setSourceNo] = useState('')
  const [amountYuan, setAmountYuan] = useState('')
  const [feeYuan, setFeeYuan] = useState('0')
  const [occurredDate, setOccurredDate] = useState(`${defaultPeriod}-22`)
  const [remark, setRemark] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !line) return
    setEntryType('receipt')
    setSourceNo(`RC-${line.orderNo}-${Math.floor(10 + Math.random() * 89)}`)
    const remaining = Math.max(0, line.grossAmountCents - line.collectedAmountCents)
    setAmountYuan(centsToYuanInput(remaining > 0 ? remaining : 10000))
    setFeeYuan('0')
    setOccurredDate(`${defaultPeriod}-22`)
    setRemark('')
  }, [open, line, defaultPeriod])

  async function handleSubmit() {
    if (!line) return
    const cents = yuanInputToCents(amountYuan)
    if (cents <= 0) {
      await showToast('warning', locale === 'zh' ? '金额必须大于 0' : 'Amount must be > 0')
      return
    }
    setSaving(true)
    try {
      await api.addReceiptOrRefund(line.id, {
        sourceNo: sourceNo.trim(),
        entryType,
        amountCents: cents,
        feeCents: yuanInputToCents(feeYuan),
        occurredDate,
        period: occurredDate.slice(0, 7),
        remark: remark.trim(),
      })
      await showToast(
        'success',
        entryType === 'refund'
          ? locale === 'zh'
            ? '退款已登记并按原单规则完成冲回重算'
            : 'Refund recorded and clawback calculated'
          : locale === 'zh'
            ? '回款已登记并分段确认提成'
            : 'Receipt recorded and commission updated',
      )
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('addReceiptRefund')}
      subtitle={display ? `${display.orderNo} · ${display.customerName}` : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white comm-hover-primary disabled:opacity-50"
          >
            {saving ? t('loading') : t('submit')}
          </button>
        </>
      }
    >
      {display ? (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '订单总额' : 'Order Total'}</div>
              <div className="mt-0.5 font-semibold tabular-nums">{formatCents(display.grossAmountCents)}</div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '累计回款' : 'Collected'}</div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--primary-text)]">
                {formatCents(display.collectedAmountCents)}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{locale === 'zh' ? '累计退款' : 'Refunded'}</div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--danger-text)]">
                {formatCents(display.refundedAmountCents)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '流水类型' : 'Type'}
              </label>
              <AppSelect
                value={entryType}
                onValueChange={(v) => {
                  const next = v as 'receipt' | 'refund'
                  setEntryType(next)
                  setSourceNo(
                    `${next === 'refund' ? 'REF' : 'RC'}-${display.orderNo}-${Math.floor(10 + Math.random() * 89)}`,
                  )
                }}
                options={[
                  { value: 'receipt', label: locale === 'zh' ? '分期回款（正向）' : 'Installment Receipt' },
                  { value: 'refund', label: locale === 'zh' ? '销售退款（按原规则追回）' : 'Sales Refund (Clawback)' },
                ]}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '发生日期' : 'Occurred Date'}
              </label>
              <input
                type="date"
                value={occurredDate}
                onChange={(e) => setOccurredDate(e.target.value)}
                className="comm-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '来源单号（唯一去重键，防重复追回）' : 'Source No (Unique Dedup Key)'}
            </label>
            <input value={sourceNo} onChange={(e) => setSourceNo(e.target.value)} className="comm-input" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '金额 (元)' : 'Amount (RMB)'}
              </label>
              <input type="number" value={amountYuan} onChange={(e) => setAmountYuan(e.target.value)} className="comm-input tabular-nums" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '通道手续费 (元，不计销售退款)' : 'Channel Fee (Excluded)'}
              </label>
              <input type="number" value={feeYuan} onChange={(e) => setFeeYuan(e.target.value)} className="comm-input tabular-nums" />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '备注' : 'Remark'}
            </label>
            <textarea value={remark} onChange={(e) => setRemark(e.target.value)} className="comm-textarea" />
          </div>
        </div>
      ) : null}
    </DrawerShell>
  )
}

/* ---------------- 5. CSV Import Drawer ---------------- */
export function CsvImportDrawer({
  open,
  defaultPeriod,
  onClose,
  onImported,
}: {
  open: boolean
  defaultPeriod: string
  onClose: () => void
  onImported: () => void
}) {
  const { locale, t } = useLocale()
  const [importType, setImportType] = useState<'orders' | 'receipts'>('orders')
  const [csvText, setCsvText] = useState('')
  const [preview, setPreview] = useState<{
    totalRows: number
    inserted: number
    skippedDuplicate: number
    exceptions: number
    errorCount: number
    errors: Array<{ row: number; sourceNo?: string; error: string }>
  } | null>(null)
  const [busy, setBusy] = useState(false)

  const sampleCsv =
    importType === 'orders'
      ? `source_no,order_no,customer_name,product_category,department,deal_date,gross_amount,cost_amount,tax_rate_pct,owner_id,owner_name,receipt_amount\nSRC-CSV-101,ORD-202612-101,远景数据科技,saas,华东销售部,${defaultPeriod}-21,15000.00,3000.00,6,1,林晓明,15000.00\nSRC-CSV-102,ORD-202612-102,缺人异常测试单,saas,华南销售部,${defaultPeriod}-22,5000.00,,0,,,0`
      : `source_no,order_no,entry_type,amount,fee,occurred_date,remark\nRC-CSV-201,ORD-202612-002,receipt,8000.00,0,${defaultPeriod}-25,二期尾款\nREF-202612-100,ORD-202611-1000,refund,100.00,0,${defaultPeriod}-25,重复退款自动跳过验证`

  function downloadSample() {
    const blob = new Blob([`\uFEFF${sampleCsv}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `commission-${importType}-sample.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function runImport(dryRun: boolean) {
    if (!csvText.trim()) {
      await showToast('warning', locale === 'zh' ? '请粘贴或上传 CSV 内容' : 'Please paste or upload CSV')
      return
    }
    setBusy(true)
    try {
      const res = await api.importCsv({
        importType,
        csvText,
        dryRun,
        period: defaultPeriod,
      })
      setPreview(res)
      if (!dryRun) {
        await showToast(
          'success',
          locale === 'zh'
            ? `导入完成：新增 ${res.inserted}，重复跳过 ${res.skippedDuplicate}，异常 ${res.exceptions}`
            : `Imported: ${res.inserted} added, ${res.skippedDuplicate} duplicates skipped`,
        )
        onImported()
        onClose()
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      widthClass="md:w-[600px]"
      title={t('importCsv')}
      subtitle={
        locale === 'zh'
          ? '支持 UTF-8 BOM，按来源单号严格去重，缺人/缺成本自动进入异常队列'
          : 'UTF-8 BOM supported, deduplicated by source_no, missing owner/cost routed to exception queue'
      }
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runImport(true)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
          >
            {locale === 'zh' ? '试导预览' : 'Dry-Run Preview'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runImport(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white comm-hover-primary disabled:opacity-50"
          >
            {busy ? t('loading') : locale === 'zh' ? '确认导入并重算' : 'Import & Recalculate'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="w-52">
            <AppSelect
              value={importType}
              onValueChange={(v) => {
                setImportType(v as 'orders' | 'receipts')
                setPreview(null)
              }}
              options={[
                { value: 'orders', label: locale === 'zh' ? '订单业绩行 CSV' : 'Sales Orders CSV' },
                { value: 'receipts', label: locale === 'zh' ? '分期回款 / 退款 CSV' : 'Receipts & Refunds CSV' },
              ]}
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCsvText(sampleCsv)}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
            >
              {locale === 'zh' ? '填入示例数据' : 'Fill Sample'}
            </button>
            <button
              type="button"
              onClick={downloadSample}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)]"
            >
              <Download className="h-3.5 w-3.5" />
              {locale === 'zh' ? '下载模板' : 'Template'}
            </button>
          </div>
        </div>

        <div>
          <label className="mb-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 py-1.5 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)]">
            <Upload className="h-3.5 w-3.5" />
            <span>{locale === 'zh' ? '选择本地 CSV 文件' : 'Choose CSV File'}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (!file) return
                const reader = new FileReader()
                reader.onload = () => setCsvText(String(reader.result || ''))
                reader.readAsText(file, 'utf-8')
              }}
            />
          </label>
          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={8}
            placeholder={sampleCsv}
            className="comm-textarea mt-2 font-mono text-xs"
          />
        </div>

        {preview ? (
          <div className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs space-y-2">
            <div className="flex flex-wrap gap-3 font-medium">
              <span>{locale === 'zh' ? '总行数' : 'Total'}: {preview.totalRows}</span>
              <span className="text-[var(--primary-text)]">{locale === 'zh' ? '可入库' : 'Ready'}: {preview.inserted}</span>
              <span className="text-[var(--info-text)]">{locale === 'zh' ? '来源号重复跳过' : 'Dup Skipped'}: {preview.skippedDuplicate}</span>
              <span className="text-[var(--warning-text)]">{locale === 'zh' ? '异常队列' : 'Exceptions'}: {preview.exceptions}</span>
              <span className="text-[var(--danger-text)]">{locale === 'zh' ? '错误行' : 'Errors'}: {preview.errorCount}</span>
            </div>
            {preview.errors.length > 0 ? (
              <div className="space-y-1 text-[var(--danger-text)]">
                {preview.errors.map((err, i) => (
                  <div key={i}>
                    Row {err.row}: {err.error}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </DrawerShell>
  )
}

/* ---------------- 6. Appeal Submit / Resolve Drawer ---------------- */
export function AppealDrawer({
  open,
  mode,
  targetEntry,
  targetAppeal,
  onClose,
  onSaved,
}: {
  open: boolean
  mode: 'create' | 'resolve'
  targetEntry: EarningEntry | null
  targetAppeal: AppealRecord | null
  onClose: () => void
  onSaved: () => void
}) {
  const { locale, t } = useLocale()
  const displayEntry = useFrozenSnapshot(targetEntry, open)
  const displayAppeal = useFrozenSnapshot(targetAppeal, open)

  const [category, setCategory] = useState('split')
  const [reason, setReason] = useState('')
  const [expectedYuan, setExpectedYuan] = useState('0')
  const [evidenceNote, setEvidenceNote] = useState('')
  const [files, setFiles] = useState<Array<{ id: string; filename: string; url: string }>>([])

  const [decision, setDecision] = useState<'approve' | 'reject'>('approve')
  const [resolvedYuan, setResolvedYuan] = useState('0')
  const [resolutionNote, setResolutionNote] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (mode === 'create') {
      setCategory('split')
      setReason('')
      setExpectedYuan('0')
      setEvidenceNote('')
      setFiles([])
    } else if (targetAppeal) {
      setDecision('approve')
      setResolvedYuan(centsToYuanInput(targetAppeal.expectedDeltaCents))
      setResolutionNote('')
    }
  }, [open, mode, targetAppeal])

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    try {
      const res = await api.uploadEvidence(f)
      setFiles((prev) => [...prev, res.file])
      await showToast('success', locale === 'zh' ? '证据附件已上传' : 'Evidence uploaded')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleSubmit() {
    setSaving(true)
    try {
      if (mode === 'create') {
        if (!reason.trim()) {
          await showToast('warning', locale === 'zh' ? '请填写异议说明' : 'Reason is required')
          setSaving(false)
          return
        }
        await api.createAppeal({
          earningEntryId: targetEntry?.id ?? '',
          category,
          reason: reason.trim(),
          expectedDeltaCents: yuanInputToCents(expectedYuan),
          evidenceNote: evidenceNote.trim(),
          evidenceFiles: files,
        })
        await showToast('success', locale === 'zh' ? '异议已提交，该笔明细已单独冻结待核' : 'Dispute submitted')
      } else if (targetAppeal) {
        await api.resolveAppeal(targetAppeal.id, {
          decision,
          resolvedDeltaCents: decision === 'approve' ? yuanInputToCents(resolvedYuan) : 0,
          resolutionNote: resolutionNote.trim() || (decision === 'approve' ? '复核通过并补差重算' : '复核不通过'),
        })
        await showToast('success', locale === 'zh' ? '异议已裁决并完成重算' : 'Dispute resolved')
      }
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleConvertTask() {
    if (!targetAppeal) return
    const created = await createAppealTaskViaHost({
      appealNo: targetAppeal.appealNo,
      orderNo: targetAppeal.orderNo,
      period: targetAppeal.period,
      category: targetAppeal.category,
      reason: targetAppeal.reason,
      ownerIds: [targetAppeal.userId],
    })
    if (created) {
      await api.markAppealTaskLinked(targetAppeal.id, created.taskId, created.taskTitle)
      await showToast('success', locale === 'zh' ? `已关联协同任务 #${created.taskId}` : `Task #${created.taskId} linked`)
      onSaved()
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={mode === 'create' ? t('submitAppeal') : t('resolveAppeal')}
      subtitle={
        mode === 'create'
          ? displayEntry
            ? `${displayEntry.orderNo} · ${formatCents(displayEntry.commissionCents)}`
            : undefined
          : displayAppeal
            ? `${displayAppeal.appealNo} · ${displayAppeal.userName}`
            : undefined
      }
      footer={
        <>
          {mode === 'resolve' && displayAppeal && !displayAppeal.taskConverted ? (
            <button
              type="button"
              onClick={() => void handleConvertTask()}
              className="inline-flex h-10 md:h-8 items-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t('convertToTask')}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white comm-hover-primary disabled:opacity-50"
          >
            {saving ? t('loading') : t('submit')}
          </button>
        </>
      }
    >
      {mode === 'create' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '异议类型' : 'Category'}
              </label>
              <AppSelect
                value={category}
                onValueChange={setCategory}
                options={[
                  { value: 'split', label: locale === 'zh' ? '分摊比例归属' : 'Split Attribution' },
                  { value: 'tier', label: locale === 'zh' ? '阶梯档位适用' : 'Tier Rate' },
                  { value: 'refund', label: locale === 'zh' ? '跨期退款追回' : 'Clawback Refund' },
                  { value: 'missing_receipt', label: locale === 'zh' ? '漏记回款' : 'Missing Receipt' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '预期补差金额(元)' : 'Expected Delta (RMB)'}
              </label>
              <input type="number" value={expectedYuan} onChange={(e) => setExpectedYuan(e.target.value)} className="comm-input tabular-nums" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '异议原因说明 *' : 'Reason *'}
            </label>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} className="comm-textarea" />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '佐证说明与凭证附件' : 'Evidence Note & Attachments'}
            </label>
            <input value={evidenceNote} onChange={(e) => setEvidenceNote(e.target.value)} className="comm-input" />
            <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 py-1.5 text-xs font-medium text-[var(--text-2)]">
              <Upload className="h-3.5 w-3.5" />
              <span>{locale === 'zh' ? '上传图片/PDF 证据' : 'Upload Evidence'}</span>
              <input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.csv" className="hidden" onChange={(e) => void handleUpload(e)} />
            </label>
            {files.length > 0 ? (
              <div className="mt-2 space-y-1 text-xs text-[var(--primary-text)]">
                {files.map((f) => (
                  <div key={f.id}>• {f.filename}</div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : displayAppeal ? (
        <div className="space-y-4">
          <div className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs space-y-1.5">
            <div className="font-semibold text-[var(--text)]">
              {displayAppeal.userName} · {displayAppeal.orderNo || displayAppeal.period}
            </div>
            <div className="text-[var(--text-2)]">{displayAppeal.reason}</div>
            {displayAppeal.evidenceNote ? (
              <div className="text-[var(--text-3)]">
                {locale === 'zh' ? '证据说明：' : 'Evidence: '}
                {displayAppeal.evidenceNote}
              </div>
            ) : null}
            <div className="tabular-nums font-medium text-[var(--warning-text)]">
              {locale === 'zh' ? '诉求补差：' : 'Expected Delta: '}
              {formatCents(displayAppeal.expectedDeltaCents, true)}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '裁决结论' : 'Decision'}
              </label>
              <AppSelect
                value={decision}
                onValueChange={(v) => setDecision(v as 'approve' | 'reject')}
                options={[
                  { value: 'approve', label: locale === 'zh' ? '支持异议并补差重算' : 'Approve & Adjust' },
                  { value: 'reject', label: locale === 'zh' ? '驳回异议维持原算' : 'Reject Dispute' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '裁决补差额(元)' : 'Approved Delta (RMB)'}
              </label>
              <input
                type="number"
                disabled={decision === 'reject'}
                value={resolvedYuan}
                onChange={(e) => setResolvedYuan(e.target.value)}
                className="comm-input tabular-nums disabled:opacity-50"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '裁决意见' : 'Resolution Note'}
            </label>
            <textarea value={resolutionNote} onChange={(e) => setResolutionNote(e.target.value)} className="comm-textarea" />
          </div>
        </div>
      ) : null}
    </DrawerShell>
  )
}

/* ---------------- 7. Payroll CSV Export Mapping Drawer ---------------- */
const ALL_EXPORT_COLS = [
  { key: 'statementNo', zh: '结算单号', en: 'Statement No' },
  { key: 'period', zh: '结算期', en: 'Period' },
  { key: 'userId', zh: '成员 ID', en: 'User ID' },
  { key: 'userName', zh: '成员姓名', en: 'Member Name' },
  { key: 'department', zh: '部门', en: 'Department' },
  { key: 'grossPayable', zh: '应发提成(元)', en: 'Gross Payable' },
  { key: 'clawback', zh: '跨期冲回(元)', en: 'Clawback' },
  { key: 'carryIn', zh: '上期结转(元)', en: 'Carry In' },
  { key: 'adjustment', zh: '异议调整(元)', en: 'Adjustment' },
  { key: 'disputedHeld', zh: '争议暂扣(元)', en: 'Disputed Held' },
  { key: 'netPayable', zh: '实发净额(元)', en: 'Net Payable' },
  { key: 'carryOut', zh: '下期结转(元)', en: 'Carry Out' },
  { key: 'status', zh: '状态', en: 'Status' },
  { key: 'payoutRef', zh: '发放回执号', en: 'Payout Ref' },
]

export function PayrollExportDrawer({
  open,
  period,
  onClose,
  onExported,
}: {
  open: boolean
  period: string
  onClose: () => void
  onExported: () => void
}) {
  const { locale, t } = useLocale()
  const [selected, setSelected] = useState<Array<string>>([
    'statementNo',
    'period',
    'userId',
    'userName',
    'department',
    'grossPayable',
    'clawback',
    'adjustment',
    'netPayable',
    'status',
  ])
  const [markExported, setMarkExported] = useState(true)
  const [exporting, setExporting] = useState(false)

  function toggleCol(key: string) {
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    )
  }

  async function handleExport() {
    if (selected.length === 0) {
      await showToast('warning', locale === 'zh' ? '至少选择 1 列' : 'Select at least 1 column')
      return
    }
    setExporting(true)
    try {
      const res = await api.exportPayrollCsv(period, selected, markExported)
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = res.filename
      a.click()
      URL.revokeObjectURL(url)
      await showToast('success', locale === 'zh' ? '工资条 CSV 已导出（防公式注入 + UTF-8 BOM）' : 'Payroll CSV exported')
      onExported()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('exportPayroll')}
      subtitle={`${t('period')}: ${period} · UTF-8 BOM & Formula-Safe`}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white comm-hover-primary disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? t('loading') : t('exportPayroll')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-[var(--text-2)]">
          {locale === 'zh'
            ? '勾选需要映射导出给薪酬/发薪系统的字段列。所有文本列自动执行防公式注入转义。'
            : 'Select columns to map for payroll export. All text cells are automatically protected against spreadsheet formula injection.'}
        </p>
        <div className="grid grid-cols-2 gap-2">
          {ALL_EXPORT_COLS.map((c) => {
            const checked = selected.includes(c.key)
            return (
              <label
                key={c.key}
                className="flex cursor-pointer items-center gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs hover:bg-[var(--block-hover)]"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleCol(c.key)}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
                <span>{locale === 'zh' ? c.zh : c.en}</span>
              </label>
            )
          })}
        </div>
        <label className="flex cursor-pointer items-center gap-2 pt-2 text-xs text-[var(--text-2)]">
          <input
            type="checkbox"
            checked={markExported}
            onChange={(e) => setMarkExported(e.target.checked)}
            className="h-4 w-4 accent-[var(--brand)]"
          />
          <span>
            {locale === 'zh'
              ? '导出后自动将「财务已锁」结算单状态更新为「已导工资条」'
              : 'Mark locked statements as Exported after download'}
          </span>
        </label>
      </div>
    </DrawerShell>
  )
}
