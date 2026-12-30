import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { CostPeriodItem, IngredientItem, SiteItem, VarianceItem } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export type PeriodOpAction =
  | 'stock'
  | 'receipt'
  | 'known_use'
  | 'review_variance'
  | 'open_period'
  | 'adjust_closed'

export interface PeriodOpsDrawerProps {
  open: boolean
  action: PeriodOpAction
  period: CostPeriodItem | null
  variance: VarianceItem | null
  sites: SiteItem[]
  periods: CostPeriodItem[]
  ingredients: IngredientItem[]
  onClose: () => void
  onSaved: () => void
}

export default function PeriodOpsDrawer({
  open,
  action,
  period,
  variance,
  sites,
  periods,
  ingredients,
  onClose,
  onSaved,
}: PeriodOpsDrawerProps) {
  const t = useT()
  const displayAction = useFrozenSnapshot(action, open) ?? 'stock'
  const displayPeriod = useFrozenSnapshot(period, open)
  const displayVariance = useFrozenSnapshot(variance, open)

  const [ingId, setIngId] = useState(ingredients[0]?.id ?? 'ing_chicken')
  const [kind, setKind] = useState('closing')
  const [qty, setQty] = useState('8')
  const [unit, setUnit] = useState('kg')
  const [costYuan, setCostYuan] = useState('160.00')
  const [sourceKey, setSourceKey] = useState('')
  const [reason, setReason] = useState('')
  const [evidenceId, setEvidenceId] = useState('')

  // Open new period fields
  const [siteId, setSiteId] = useState(sites[0]?.id ?? 'site_hz_shanhai')
  const [periodName, setPeriodName] = useState('')
  const [startOn, setStartOn] = useState('2027-05-01')
  const [endOn, setEndOn] = useState('2027-05-31')
  const [costBasis, setCostBasis] = useState('tax_included')

  // Adjustment fields
  const [targetOpenPeriodId, setTargetOpenPeriodId] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setIngId(variance?.ingredient_id ?? ingredients[0]?.id ?? 'ing_chicken')
    setReason('')
    setEvidenceId('')
    setSourceKey(`SRC-${Date.now().toString().slice(-6)}`)
    if (action === 'stock') {
      setKind('closing')
      setQty('8')
      setUnit('kg')
      setCostYuan('')
    } else if (action === 'receipt') {
      setQty('10')
      setUnit('kg')
      setCostYuan('200.00')
    } else if (action === 'known_use') {
      setKind('waste')
      setQty('0.5')
      setUnit('kg')
    } else if (action === 'open_period') {
      setSiteId(sites[0]?.id ?? 'site_hz_shanhai')
      setPeriodName('2027年5月 · 山海小馆·杭州店')
      setStartOn('2027-05-01')
      setEndOn('2027-05-31')
    } else if (action === 'adjust_closed') {
      const openPeriods = periods.filter(
        (p) => p.site_id === period?.site_id && p.status !== 'closed',
      )
      setTargetOpenPeriodId(openPeriods[0]?.id ?? '')
      setQty('-0.5')
      setCostYuan('-10.00')
    }
  }, [open, action, period, variance, sites, periods, ingredients])

  async function handleSubmit() {
    setBusy(true)
    try {
      if (displayAction === 'stock' && displayPeriod) {
        await api.recordStockCount(displayPeriod.id, {
          ingredient_id: ingId,
          kind,
          quantity: Number(qty),
          unit,
          ...(costYuan.trim() !== '' ? { cost_minor: Math.round(Number(costYuan) * 100) } : {}),
          note: reason.trim(),
        })
        await showToast('success', t('盘点快照已更新', 'Stock count recorded'))
      } else if (displayAction === 'receipt' && displayPeriod) {
        await api.importReceipts(displayPeriod.id, {
          ingredient_id: ingId,
          quantity: Number(qty),
          unit,
          cost_minor: Math.round((Number(costYuan) || 0) * 100),
          source_key: sourceKey.trim(),
          note: reason.trim(),
        })
        await showToast('success', t('收货成本副本已录入', 'Receipt cost imported'))
      } else if (displayAction === 'known_use' && displayPeriod) {
        await api.recordKnownUse(displayPeriod.id, {
          ingredient_id: ingId,
          kind,
          quantity: Number(qty),
          unit,
          reason: reason.trim(),
          evidence_id: evidenceId.trim(),
        })
        await showToast('success', t('已知用途已登记（作为实耗归因，不二次扣减）', 'Known use recorded'))
      } else if (displayAction === 'review_variance' && displayVariance) {
        await api.reviewVariance(displayVariance.id, reason.trim(), evidenceId.trim())
        await showToast('success', t('差异调查复核已记录（未自动转报损）', 'Variance investigation reviewed'))
      } else if (displayAction === 'open_period') {
        await api.openPeriod({
          site_id: siteId,
          name: periodName.trim(),
          start_on: startOn,
          end_on: endOn,
          currency: 'CNY',
          cost_basis: costBasis,
        })
        await showToast('success', t('新成本核算期间已开启', 'Cost period opened'))
      } else if (displayAction === 'adjust_closed' && displayPeriod) {
        await api.adjustClosedPeriod(displayPeriod.id, {
          current_period_id: targetOpenPeriodId,
          ingredient_id: ingId,
          delta_quantity: Number(qty),
          delta_cost_minor: Math.round((Number(costYuan) || 0) * 100),
          reason: reason.trim(),
        })
        await showToast('success', t('跨期调整单已生成，原已关期快照保持不变', 'Post-close adjustment recorded; original snapshots unchanged'))
      }
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const titles: Record<PeriodOpAction, string> = {
    stock: t('录入期初 / 期末盘点', 'Record Stock Count'),
    receipt: t('录入采购收货成本副本', 'Import Receipt Cost Copy'),
    known_use: t('登记已知用途（报损 / 员工餐）', 'Record Known Use'),
    review_variance: t('差异调查复核（不自动转报损）', 'Review Usage Variance'),
    open_period: t('开启新成本核算期间', 'Open Cost Period'),
    adjust_closed: t('已关期跨期补正调整单', 'Post-Close Period Adjustment'),
  }

  const openSameSitePeriods = periods.filter(
    (p) => p.site_id === displayPeriod?.site_id && p.status !== 'closed',
  )

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={titles[displayAction]}
      subtitle={displayPeriod?.name}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSubmit}
            className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fc-hover-primary disabled:opacity-50"
          >
            {busy ? t('提交中...', 'Saving...') : t('确认提交', 'Confirm')}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        {displayAction === 'open_period' ? (
          <>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('门店', 'Store')}
              </label>
              <AppSelect
                value={siteId}
                onValueChange={setSiteId}
                options={sites.map((s) => ({ value: s.id, label: s.name }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('期间名称', 'Period Name')}
              </label>
              <input
                className="fc-input"
                value={periodName}
                onChange={(e) => setPeriodName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('开始日期', 'Start Date')}
                </label>
                <input
                  className="fc-input"
                  type="date"
                  value={startOn}
                  onChange={(e) => setStartOn(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('结束日期', 'End Date')}
                </label>
                <input
                  className="fc-input"
                  type="date"
                  value={endOn}
                  onChange={(e) => setEndOn(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('税费口径', 'Cost Tax Basis')}
              </label>
              <AppSelect
                value={costBasis}
                onValueChange={setCostBasis}
                options={[
                  { value: 'tax_included', label: t('含税口径', 'Tax Included') },
                  { value: 'tax_excluded', label: t('不含税口径', 'Tax Excluded') },
                ]}
              />
            </div>
          </>
        ) : displayAction === 'review_variance' && displayVariance ? (
          <>
            <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
              <div className="font-semibold text-[var(--text)]">
                {displayVariance.ingredient_code} {displayVariance.ingredient_name}
              </div>
              <div className="mt-1 text-[var(--text-2)]">
                {t('未解释差异', 'Unexplained Variance')}:{' '}
                <span className="font-semibold text-[var(--danger-text)] tabular-nums">
                  {displayVariance.unexplained_quantity} {displayVariance.base_unit}
                </span>
                {displayVariance.is_negative_variance ? (
                  <span className="ml-2 text-[var(--danger-text)]">
                    ({t('负差异须排查盘点/漏录/超配', 'Negative variance requires investigation')})
                  </span>
                ) : null}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('调查结论与原因说明', 'Investigation Findings')} *
              </label>
              <textarea
                className="fc-textarea"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('例如：复盘核实月末冷库称重偏差，已提醒厨师长复核出成', 'Document root cause; does not auto-post as waste')}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('凭证编号（选填）', 'Evidence Ref (Optional)')}
              </label>
              <input
                className="fc-input"
                value={evidenceId}
                onChange={(e) => setEvidenceId(e.target.value)}
                placeholder="EV-202703-01"
              />
            </div>
          </>
        ) : (
          <>
            {displayAction === 'adjust_closed' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('记入当前开放期间', 'Record in Open Current Period')} *
                </label>
                <AppSelect
                  value={targetOpenPeriodId}
                  onValueChange={setTargetOpenPeriodId}
                  options={openSameSitePeriods.map((p) => ({ value: p.id, label: p.name }))}
                  placeholder={t('请选择开放期间', 'Select open period')}
                />
              </div>
            ) : null}

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('原料', 'Ingredient')}
              </label>
              <AppSelect
                value={ingId}
                onValueChange={setIngId}
                options={ingredients.map((i) => ({
                  value: i.id,
                  label: `${i.code} ${i.name} (${i.base_unit})`,
                }))}
              />
            </div>

            {displayAction === 'stock' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('盘点节点', 'Snapshot Kind')}
                </label>
                <AppSelect
                  value={kind}
                  onValueChange={setKind}
                  options={[
                    { value: 'opening', label: t('期初盘点 (Opening)', 'Opening Count') },
                    { value: 'closing', label: t('期末盘点 (Closing)', 'Closing Count') },
                  ]}
                />
              </div>
            ) : null}

            {displayAction === 'known_use' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('已知用途类型', 'Known Use Category')}
                </label>
                <AppSelect
                  value={kind}
                  onValueChange={setKind}
                  options={[
                    { value: 'waste', label: t('报损 (Waste)', 'Waste') },
                    { value: 'staff_meal', label: t('员工餐 (Staff Meal)', 'Staff Meal') },
                    { value: 'tasting', label: t('试菜研发 (Tasting)', 'R&D Tasting') },
                    { value: 'promo_sample', label: t('品鉴赠样 (Promo Sample)', 'Promo Sample') },
                  ]}
                />
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {displayAction === 'adjust_closed'
                    ? t('调整数量（可正负）', 'Delta Quantity')
                    : t('数量', 'Quantity')}
                </label>
                <input
                  className="fc-input"
                  type="number"
                  step="any"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('单位', 'Unit')}
                </label>
                <AppSelect
                  value={unit}
                  onValueChange={setUnit}
                  options={[
                    { value: 'kg', label: 'kg' },
                    { value: 'g', label: 'g' },
                    { value: 'l', label: 'L' },
                    { value: 'ml', label: 'ml' },
                    { value: 'pcs', label: 'pcs' },
                    { value: 'bag', label: 'bag' },
                    { value: 'box', label: 'box' },
                  ]}
                />
              </div>
            </div>

            {displayAction === 'receipt' ||
            displayAction === 'stock' ||
            displayAction === 'adjust_closed' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {displayAction === 'stock'
                    ? t('结存成本（元，期初必填，期末选填）', 'Cost (CNY, required for opening)')
                    : t('成本金额（元）', 'Cost Amount (CNY)')}
                </label>
                <input
                  className="fc-input"
                  type="number"
                  step="0.01"
                  value={costYuan}
                  onChange={(e) => setCostYuan(e.target.value)}
                />
              </div>
            ) : null}

            {displayAction === 'receipt' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('来源单号（防重键）', 'Source Key (Dedup)')}
                </label>
                <input
                  className="fc-input"
                  value={sourceKey}
                  onChange={(e) => setSourceKey(e.target.value)}
                />
              </div>
            ) : null}

            {displayAction === 'known_use' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('凭证编号', 'Evidence ID')}
                </label>
                <input
                  className="fc-input"
                  value={evidenceId}
                  onChange={(e) => setEvidenceId(e.target.value)}
                  placeholder="EV-WASTE-01"
                />
              </div>
            ) : null}

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('原因 / 备注', 'Reason / Note')}
                {displayAction === 'known_use' || displayAction === 'adjust_closed' ? ' *' : ''}
              </label>
              <textarea
                className="fc-textarea"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </>
        )}
      </div>
    </DrawerShell>
  )
}
