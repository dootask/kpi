import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { formatMoney, useT } from '@/lib/i18n'
import type { IngredientItem } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface IngredientDrawerProps {
  open: boolean
  ingredient: IngredientItem | null
  onClose: () => void
  onSaved: () => void
}

export default function IngredientDrawer({
  open,
  ingredient,
  onClose,
  onSaved,
}: IngredientDrawerProps) {
  const t = useT()
  const displayIng = useFrozenSnapshot(ingredient, open)
  const isEdit = Boolean(displayIng)

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [category, setCategory] = useState('protein')
  const [costCategory, setCostCategory] = useState('food')
  const [baseUnit, setBaseUnit] = useState('g')
  const [purchaseUnit, setPurchaseUnit] = useState('kg')
  const [yieldPct, setYieldPct] = useState('100')
  const [brandSpec, setBrandSpec] = useState('')

  // Unit conversion subform
  const [fromUnit, setFromUnit] = useState('l')
  const [toUnit, setToUnit] = useState('g')
  const [numerator, setNumerator] = useState('1000')
  const [denominator, setDenominator] = useState('1')
  const [validFrom, setValidFrom] = useState('2027-01-01')
  const [convNote, setConvNote] = useState('')

  // Yield subform
  const [newYieldPct, setNewYieldPct] = useState('80')
  const [yieldEffectiveOn, setYieldEffectiveOn] = useState('2027-04-01')
  const [yieldSource, setYieldSource] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (!ingredient) {
      setCode('')
      setName('')
      setCategory('protein')
      setCostCategory('food')
      setBaseUnit('g')
      setPurchaseUnit('kg')
      setYieldPct('100')
      setBrandSpec('')
    } else {
      setNewYieldPct(String(ingredient.effective_yield_pct))
      setToUnit(ingredient.base_unit)
      setFromUnit(ingredient.base_unit === 'ml' ? 'kg' : 'bag')
      setNumerator('1000')
      setDenominator('1')
      setConvNote('')
      setYieldSource('')
    }
  }, [open, ingredient])

  async function handleCreate() {
    setBusy(true)
    try {
      await api.createIngredient({
        code: code.trim(),
        name: name.trim(),
        category,
        cost_category: costCategory,
        base_unit: baseUnit,
        purchase_unit: purchaseUnit,
        yield_pct: Number(yieldPct),
        brand_spec: brandSpec.trim(),
      })
      await showToast('success', t('原料已建档', 'Ingredient created'))
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleAddConversion() {
    if (!displayIng) return
    setBusy(true)
    try {
      await api.configureUnitConversion(displayIng.id, {
        from_unit: fromUnit.trim(),
        to_unit: toUnit.trim(),
        numerator: Number(numerator),
        denominator: Number(denominator),
        valid_from: validFrom,
        note: convNote.trim(),
      })
      await showToast('success', t('专属单位/密度换算已保存', 'Unit conversion saved'))
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRecordYield() {
    if (!displayIng) return
    setBusy(true)
    try {
      await api.recordYield(displayIng.id, {
        yield_pct: Number(newYieldPct),
        effective_on: yieldEffectiveOn,
        test_source: yieldSource.trim() || t('门店实测净料率', 'Measured yield test'),
      })
      await showToast('success', t('新净料率版本已记录', 'Yield version recorded'))
      onSaved()
      onClose()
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
      title={
        isEdit && displayIng
          ? `${displayIng.code} ${displayIng.name}`
          : t('新建原料与基础单位', 'New Ingredient')
      }
      subtitle={
        isEdit && displayIng
          ? `${t('基础单位', 'Base')}: ${displayIng.base_unit} · ${t('当前净料率', 'Yield')}: ${displayIng.effective_yield_pct}%`
          : t('采购包装、基础量纲与初始净料率（0 < y <= 100%）', 'Base dimension & initial net yield (0 < y <= 100%)')
      }
      footer={
        !isEdit ? (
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
              onClick={handleCreate}
              className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fc-hover-primary disabled:opacity-50"
            >
              {t('保存原料', 'Save Ingredient')}
            </button>
          </div>
        ) : null
      }
    >
      {!isEdit ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('原料编码', 'Code')} *
              </label>
              <input
                className="fc-input"
                placeholder="ING-009"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('原料名称', 'Name')} *
              </label>
              <input
                className="fc-input"
                placeholder={t('例如：鲜切时令西蓝花', 'e.g. Fresh Broccoli')}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('基础量纲单位', 'Base Unit')}
              </label>
              <AppSelect
                value={baseUnit}
                onValueChange={setBaseUnit}
                options={[
                  { value: 'g', label: t('克 g（质量）', 'g (Mass)') },
                  { value: 'ml', label: t('毫升 ml（体积）', 'ml (Volume)') },
                  { value: 'pcs', label: t('件/套 pcs（计数）', 'pcs (Count)') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('采购包装单位', 'Purchase Unit')}
              </label>
              <input
                className="fc-input"
                value={purchaseUnit}
                onChange={(e) => setPurchaseUnit(e.target.value)}
                placeholder="kg / l / box / bag"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('成本归属', 'Cost Category')}
              </label>
              <AppSelect
                value={costCategory}
                onValueChange={setCostCategory}
                options={[
                  { value: 'food', label: t('食材成本', 'Food Ingredient') },
                  { value: 'packaging', label: t('外卖包装', 'Packaging') },
                  { value: 'other_variable', label: t('其他变量耗材', 'Other Variable') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('默认净料率 (%)', 'Default Net Yield (%)')}
              </label>
              <input
                className="fc-input"
                type="number"
                step="0.1"
                value={yieldPct}
                onChange={(e) => setYieldPct(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('品牌与规格', 'Brand & Spec')}
            </label>
            <input
              className="fc-input"
              value={brandSpec}
              onChange={(e) => setBrandSpec(e.target.value)}
              placeholder={t('例如：冰鲜去骨琵琶腿 2kg/袋', 'e.g. Boneless chicken thigh 2kg/bag')}
            />
          </div>
        </div>
      ) : displayIng ? (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <div>
              <div className="text-[var(--text-3)]">{t('当前均价', 'Weighted Avg')}</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {displayIng.price_known
                  ? `${formatMoney(displayIng.unit_price_display_minor)}/${displayIng.unit_price_display_unit}`
                  : t('未知(缺价)', 'Unknown')}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{t('基础单位', 'Base Unit')}</div>
              <div className="mt-0.5 font-semibold">{displayIng.base_unit}</div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{t('现行净料率', 'Active Yield')}</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {displayIng.effective_yield_pct}%
              </div>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
            <h3 className="text-xs font-semibold text-[var(--text)]">
              {t('配置原料专属换算 / 密度（跨量纲必填）', 'Ingredient Unit / Density Conversion')}
            </h3>
            {displayIng.conversions.length > 0 ? (
              <div className="space-y-1">
                {displayIng.conversions.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <span className="font-medium tabular-nums">
                      {c.denominator} {c.from_unit} = {c.numerator} {c.to_unit}
                    </span>
                    <span className="text-[var(--text-3)]">{c.note || c.valid_from}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-3)]">
                {t('暂无专属换算，跨量纲（如升↔千克）将被系统阻断。', 'No custom conversion configured; cross-dimension conversions are blocked.')}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <input
                className="fc-input"
                placeholder="from (l/bag)"
                value={fromUnit}
                onChange={(e) => setFromUnit(e.target.value)}
              />
              <input
                className="fc-input"
                placeholder="to (g/ml/pcs)"
                value={toUnit}
                onChange={(e) => setToUnit(e.target.value)}
              />
              <input
                className="fc-input"
                type="number"
                placeholder={t('分子', 'Num')}
                value={numerator}
                onChange={(e) => setNumerator(e.target.value)}
              />
              <input
                className="fc-input"
                type="number"
                placeholder={t('分母', 'Den')}
                value={denominator}
                onChange={(e) => setDenominator(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                className="fc-input"
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
              />
              <input
                className="fc-input sm:col-span-2"
                placeholder={t('换算说明（例如 1L=920g）', 'Note e.g. 1L = 920g')}
                value={convNote}
                onChange={(e) => setConvNote(e.target.value)}
              />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleAddConversion}
              className="h-9 md:h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fc-hover-fill"
            >
              {t('新增换算规则', 'Add Conversion')}
            </button>
          </div>

          <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
            <h3 className="text-xs font-semibold text-[var(--text)]">
              {t('实测净料率版本（0 < y <= 100%）', 'Measured Net Yield Versions')}
            </h3>
            <div className="space-y-1">
              {displayIng.yield_versions.map((yv) => (
                <div
                  key={yv.id}
                  className="flex items-center justify-between rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold tabular-nums">
                      v{yv.version_no} · {yv.yield_pct}%
                    </span>
                    <span className="ml-2 text-[var(--text-3)]">{yv.test_source}</span>
                  </div>
                  <span className="text-[var(--text-3)] tabular-nums">{yv.effective_on}</span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                className="fc-input"
                type="number"
                step="0.1"
                placeholder="净料率 %"
                value={newYieldPct}
                onChange={(e) => setNewYieldPct(e.target.value)}
              />
              <input
                className="fc-input"
                type="date"
                value={yieldEffectiveOn}
                onChange={(e) => setYieldEffectiveOn(e.target.value)}
              />
              <input
                className="fc-input"
                placeholder={t('实测记录来源', 'Test source')}
                value={yieldSource}
                onChange={(e) => setYieldSource(e.target.value)}
              />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleRecordYield}
              className="h-9 md:h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white fc-hover-primary"
            >
              {t('记录新净料率版本', 'Record Yield Version')}
            </button>
          </div>
        </div>
      ) : null}
    </DrawerShell>
  )
}
