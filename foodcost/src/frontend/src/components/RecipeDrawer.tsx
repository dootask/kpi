import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { StatusPill } from '@/components/FcBadges'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatMoney, formatQty, useT } from '@/lib/i18n'
import type { IngredientItem, RecipeItem, SiteItem } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface DraftLine {
  kind: 'ingredient' | 'subrecipe'
  ingredient_id: string
  subrecipe_version_id: string
  net_quantity: string
  input_unit: string
  cost_category: string
}

export interface RecipeDrawerProps {
  open: boolean
  mode: 'detail' | 'create'
  recipe: RecipeItem | null
  sites: SiteItem[]
  ingredients: IngredientItem[]
  subrecipes: RecipeItem[]
  activePeriodId: string
  onClose: () => void
  onSaved: () => void
}

export default function RecipeDrawer({
  open,
  mode,
  recipe,
  sites,
  ingredients,
  subrecipes,
  activePeriodId,
  onClose,
  onSaved,
}: RecipeDrawerProps) {
  const t = useT()
  const displayRecipe = useFrozenSnapshot(recipe, open && mode === 'detail')
  const displayMode = useFrozenSnapshot(mode, open) ?? 'create'

  const [dishCode, setDishCode] = useState('')
  const [dishName, setDishName] = useState('')
  const [siteId, setSiteId] = useState(sites[0]?.id ?? 'site_hz_shanhai')
  const [channel, setChannel] = useState('dine_in')
  const [outputQty, setOutputQty] = useState('1')
  const [outputUnit, setOutputUnit] = useState('portion')
  const [effectiveFrom, setEffectiveFrom] = useState('2027-04-01')
  const [menuPriceYuan, setMenuPriceYuan] = useState('24.00')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<DraftLine[]>([
    {
      kind: 'ingredient',
      ingredient_id: ingredients[0]?.id ?? 'ing_chicken',
      subrecipe_version_id: '',
      net_quantity: '160',
      input_unit: 'g',
      cost_category: 'food',
    },
  ])
  const [reviewComment, setReviewComment] = useState('')
  const [activateDate, setActivateDate] = useState('2027-04-01')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (mode === 'create') {
      setDishCode('')
      setDishName('')
      setSiteId(sites[0]?.id ?? 'site_hz_shanhai')
      setChannel('dine_in')
      setOutputQty('1')
      setOutputUnit('portion')
      setEffectiveFrom('2027-04-01')
      setMenuPriceYuan('24.00')
      setNotes('')
      setLines([
        {
          kind: 'ingredient',
          ingredient_id: ingredients[0]?.id ?? 'ing_chicken',
          subrecipe_version_id: '',
          net_quantity: '160',
          input_unit: 'g',
          cost_category: 'food',
        },
      ])
    } else {
      setReviewComment('')
      setActivateDate(recipe?.effective_from || '2027-04-01')
    }
  }, [open, mode, recipe, sites, ingredients])

  async function handleCreate() {
    if (!dishCode.trim() || !dishName.trim()) {
      await showToast('warning', t('请填写菜品编码和名称', 'Dish code and name are required'))
      return
    }
    setBusy(true)
    try {
      const payloadLines = lines.map((l) => ({
        ingredient_id: l.kind === 'ingredient' ? l.ingredient_id : '',
        subrecipe_version_id: l.kind === 'subrecipe' ? l.subrecipe_version_id : '',
        net_quantity: Number(l.net_quantity) || 0,
        input_unit: l.input_unit,
        cost_category: l.cost_category,
      }))
      await api.createRecipeDraft({
        dish_code: dishCode.trim(),
        dish_name: dishName.trim(),
        site_id: siteId,
        channel,
        is_subrecipe: channel === 'subrecipe',
        output_quantity: Number(outputQty) || 1,
        output_unit: outputUnit,
        effective_from: effectiveFrom,
        menu_price_minor:
          channel === 'subrecipe' ? undefined : Math.round((Number(menuPriceYuan) || 0) * 100),
        notes,
        lines: payloadLines,
      })
      await showToast('success', t('菜谱草稿已创建', 'Recipe draft created'))
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleValidate(rv: RecipeItem) {
    setBusy(true)
    try {
      const res = await api.validateRecipe(rv.id, activePeriodId)
      const card = res.cost_card as Record<string, unknown> | undefined
      const known = Boolean(card?.cost_known)
      await showToast(
        known ? 'success' : 'warning',
        known
          ? t('校验通过：无循环依赖、单位可换算、成本已展开', 'Validation passed: no cycles, units valid, cost expanded')
          : t('结构合法但存在缺价原料，成本标记为未知', 'Structure valid, but missing prices mark cost as unknown'),
      )
      onSaved()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmit(rv: RecipeItem) {
    const ok = await confirmAction({
      title: t('送审菜谱版本', 'Submit Recipe for Review'),
      content: t(
        `确认将「${rv.dish_code} ${rv.dish_name}」v${rv.version_no} 提交独立成本复核？`,
        `Submit ${rv.dish_code} ${rv.dish_name} v${rv.version_no} for independent cost review?`,
      ),
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.submitRecipe(rv.id, rv.version)
      await showToast('success', t('已送审，等待独立复核', 'Submitted for review'))
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReview(rv: RecipeItem, decision: 'approve' | 'return') {
    const ok = await confirmAction({
      title:
        decision === 'approve'
          ? t('批准菜谱版本', 'Approve Recipe Version')
          : t('退回菜谱草稿', 'Return Recipe to Draft'),
      content: t(
        `确认对「${rv.dish_code} ${rv.dish_name}」v${rv.version_no} 执行${decision === 'approve' ? '批准' : '退回修改'}？`,
        `Confirm ${decision} for ${rv.dish_code} v${rv.version_no}?`,
      ),
      okType: decision === 'approve' ? 'primary' : 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reviewRecipe(rv.id, decision, reviewComment.trim(), rv.version)
      await showToast(
        'success',
        decision === 'approve'
          ? t('复核通过，可安排生效', 'Approved and ready to activate')
          : t('已退回草稿并递增修订号', 'Returned to draft with incremented revision'),
      )
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleActivate(rv: RecipeItem) {
    const ok = await confirmAction({
      title: t('生效菜谱版本', 'Activate Recipe Version'),
      content: t(
        `确认于 ${activateDate} 生效「${rv.dish_code}」v${rv.version_no}？历史日期销量仍引用原生效版，不改历史成本。`,
        `Activate ${rv.dish_code} v${rv.version_no} effective ${activateDate}? Historical sales retain prior version.`,
      ),
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.activateRecipe(rv.id, activateDate, rv.version)
      await showToast('success', t('菜谱版本已生效', 'Recipe version activated'))
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteDraft(rv: RecipeItem) {
    const ok = await confirmAction({
      title: t('删除草稿', 'Delete Draft'),
      content: t(
        `确认删除未引用的草稿「${rv.dish_code} ${rv.dish_name}」v${rv.version_no}？此操作不可撤销。`,
        `Delete unreferenced draft ${rv.dish_code} v${rv.version_no}?`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.deleteRecipeDraft(rv.id)
      await showToast('success', t('草稿已删除', 'Draft deleted'))
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const title =
    displayMode === 'create'
      ? t('新建菜谱 / 半成品草稿', 'New Recipe / Subrecipe Draft')
      : `${displayRecipe?.dish_code ?? ''} ${displayRecipe?.dish_name ?? ''}`
  const subtitle =
    displayMode === 'detail' && displayRecipe
      ? `${displayRecipe.site_name} · v${displayRecipe.version_no} (rev ${displayRecipe.revision_no})`
      : t('设定净料量、净料率与半成品展开关系', 'Configure net quantities, yields, and subrecipes')

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      widthClass="md:w-[640px]"
      footer={
        displayMode === 'create' ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] fc-hover-fill"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleCreate}
              className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fc-hover-primary disabled:opacity-50"
            >
              {busy ? t('提交中...', 'Saving...') : t('保存草稿', 'Save Draft')}
            </button>
          </div>
        ) : displayRecipe ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleValidate(displayRecipe)}
                className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fc-hover-fill"
              >
                {t('防环与展开校验', 'Validate')}
              </button>
              {displayRecipe.status === 'draft' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDeleteDraft(displayRecipe)}
                  className="h-10 md:h-8 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                >
                  {t('删除草稿', 'Delete Draft')}
                </button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {displayRecipe.status === 'draft' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSubmit(displayRecipe)}
                  className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fc-hover-primary"
                >
                  {t('送审复核', 'Submit Review')}
                </button>
              ) : null}
              {displayRecipe.status === 'reviewing' ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReview(displayRecipe, 'return')}
                    className="h-10 md:h-8 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                  >
                    {t('退回修改', 'Return')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReview(displayRecipe, 'approve')}
                    className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fc-hover-primary"
                  >
                    {t('复核批准', 'Approve')}
                  </button>
                </>
              ) : null}
              {displayRecipe.status === 'approved' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleActivate(displayRecipe)}
                  className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fc-hover-primary"
                >
                  {t('立即生效', 'Activate')}
                </button>
              ) : null}
            </div>
          </div>
        ) : null
      }
    >
      {displayMode === 'create' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('菜品 / 半成品编码', 'Dish / Subrecipe Code')} *
              </label>
              <input
                className="fc-input"
                placeholder="DC-004 / SR-002"
                value={dishCode}
                onChange={(e) => setDishCode(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('名称', 'Name')} *
              </label>
              <input
                className="fc-input"
                placeholder={t('例如：黑松露菌菇鸡肉饭', 'e.g. Truffle Chicken Bowl')}
                value={dishName}
                onChange={(e) => setDishName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('适用门店', 'Store / Site')}
              </label>
              <AppSelect
                value={siteId}
                onValueChange={setSiteId}
                options={sites.map((s) => ({ value: s.id, label: s.name }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('规格渠道', 'Channel / Type')}
              </label>
              <AppSelect
                value={channel}
                onValueChange={(v) => {
                  setChannel(v)
                  if (v === 'subrecipe') {
                    setOutputQty('1000')
                    setOutputUnit('g')
                  } else {
                    setOutputQty('1')
                    setOutputUnit('portion')
                  }
                }}
                options={[
                  { value: 'dine_in', label: t('堂食标准菜谱', 'Dine-in Dish') },
                  { value: 'delivery', label: t('外卖菜谱（含餐盒）', 'Delivery Dish') },
                  { value: 'both', label: t('堂食/外卖通用', 'Dine-in & Delivery') },
                  { value: 'subrecipe', label: t('半成品（按批次产出分摊）', 'Subrecipe (Batch)') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('标准产出量', 'Output Quantity')}
              </label>
              <div className="flex gap-2">
                <input
                  className="fc-input"
                  type="number"
                  step="any"
                  value={outputQty}
                  onChange={(e) => setOutputQty(e.target.value)}
                />
                <div className="w-28 shrink-0">
                  <AppSelect
                    value={outputUnit}
                    onValueChange={setOutputUnit}
                    options={[
                      { value: 'portion', label: t('份', 'portion') },
                      { value: 'g', label: 'g' },
                      { value: 'ml', label: 'ml' },
                      { value: 'pcs', label: 'pcs' },
                    ]}
                  />
                </div>
              </div>
            </div>
            {channel !== 'subrecipe' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('参考售价（元，含税测算口径）', 'Reference Price (CNY)')}
                </label>
                <input
                  className="fc-input"
                  type="number"
                  step="0.01"
                  value={menuPriceYuan}
                  onChange={(e) => setMenuPriceYuan(e.target.value)}
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('预计生效日期', 'Target Effective Date')}
                </label>
                <input
                  className="fc-input"
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="border-t border-[var(--separator)] pt-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text)]">
                {t('配方明细行（净料需求量 / 子配方）', 'Recipe Lines (Net Qty / Subrecipe)')}
              </span>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      kind: 'ingredient',
                      ingredient_id: ingredients[0]?.id ?? '',
                      subrecipe_version_id: '',
                      net_quantity: '100',
                      input_unit: 'g',
                      cost_category: 'food',
                    },
                  ])
                }
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('添加行', 'Add Line')}
              </button>
            </div>

            <div className="space-y-2.5">
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:grid-cols-12 sm:items-center"
                >
                  <div className="sm:col-span-3">
                    <AppSelect
                      value={line.kind}
                      onValueChange={(v) =>
                        setLines((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? {
                                  ...x,
                                  kind: v as 'ingredient' | 'subrecipe',
                                  ingredient_id:
                                    v === 'ingredient' ? ingredients[0]?.id ?? '' : '',
                                  subrecipe_version_id:
                                    v === 'subrecipe' ? subrecipes[0]?.id ?? '' : '',
                                }
                              : x,
                          ),
                        )
                      }
                      options={[
                        { value: 'ingredient', label: t('原料', 'Ingredient') },
                        { value: 'subrecipe', label: t('半成品', 'Subrecipe') },
                      ]}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    {line.kind === 'ingredient' ? (
                      <AppSelect
                        value={line.ingredient_id}
                        onValueChange={(v) => {
                          const found = ingredients.find((x) => x.id === v)
                          setLines((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    ingredient_id: v,
                                    input_unit: found?.base_unit ?? 'g',
                                    cost_category: found?.cost_category ?? 'food',
                                  }
                                : x,
                            ),
                          )
                        }}
                        options={ingredients.map((ing) => ({
                          value: ing.id,
                          label: `${ing.code} ${ing.name}`,
                        }))}
                      />
                    ) : (
                      <AppSelect
                        value={line.subrecipe_version_id}
                        onValueChange={(v) =>
                          setLines((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, subrecipe_version_id: v } : x,
                            ),
                          )
                        }
                        options={
                          subrecipes.length > 0
                            ? subrecipes.map((sr) => ({
                                value: sr.id,
                                label: `${sr.dish_code} ${sr.dish_name}`,
                              }))
                            : [{ value: '', label: t('暂无半成品', 'No subrecipes') }]
                        }
                      />
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      className="fc-input"
                      type="number"
                      step="any"
                      placeholder="净量"
                      value={line.net_quantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, net_quantity: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <AppSelect
                      value={line.input_unit}
                      onValueChange={(v) =>
                        setLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, input_unit: v } : x)),
                        )
                      }
                      options={[
                        { value: 'g', label: 'g' },
                        { value: 'kg', label: 'kg' },
                        { value: 'ml', label: 'ml' },
                        { value: 'l', label: 'L' },
                        { value: 'pcs', label: 'pcs' },
                      ]}
                    />
                  </div>
                  <div className="flex justify-end sm:col-span-1">
                    <button
                      type="button"
                      disabled={lines.length <= 1}
                      onClick={() =>
                        setLines((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:text-[var(--danger-text)] disabled:opacity-30"
                      aria-label="Remove line"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('配方说明', 'Notes')}
            </label>
            <textarea
              className="fc-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('记录出餐工艺或替代原料说明', 'Preparation notes or substitution rules')}
            />
          </div>
        </div>
      ) : displayRecipe ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <StatusPill status={displayRecipe.status} />
              <span className="text-xs text-[var(--text-3)]">
                {t('生效窗口', 'Window')}: {displayRecipe.effective_from || '—'} ~{' '}
                {displayRecipe.effective_to || t('长期有效', 'Open')}
              </span>
            </div>
            <span className="text-xs text-[var(--text-3)] tabular-nums">
              {t('产出', 'Output')}: {displayRecipe.output_quantity} {displayRecipe.output_unit}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 sm:grid-cols-4">
            <div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('食材标准成本', 'Food Cost')}
              </div>
              <div className="mt-0.5 text-base font-semibold tabular-nums">
                {displayRecipe.cost_card.cost_known
                  ? formatMoney(displayRecipe.cost_card.food_cost_minor)
                  : t('未知(缺价)', 'Unknown')}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('包装/其他变量', 'Packaging / Var')}
              </div>
              <div className="mt-0.5 text-base font-semibold tabular-nums">
                {displayRecipe.cost_card.cost_known
                  ? formatMoney(
                      (displayRecipe.cost_card.packaging_cost_minor ?? 0) +
                        (displayRecipe.cost_card.other_var_cost_minor ?? 0),
                    )
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('参考售价', 'Menu Price')}
              </div>
              <div className="mt-0.5 text-base font-semibold tabular-nums">
                {displayRecipe.menu_price_minor > 0
                  ? formatMoney(displayRecipe.menu_price_minor)
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('标准食材成本率', 'Food Cost Rate')}
              </div>
              <div className="mt-0.5 text-base font-semibold text-[var(--primary-text)] tabular-nums">
                {displayRecipe.cost_card.food_cost_rate_display}
              </div>
            </div>
          </div>

          <p className="text-xs text-[var(--text-3)]">
            {t(
              '口径说明：标准食材成本率 = 单份食材标准成本 / 同口径参考售价（不含房租、人工及固定费用，不代表会计净利润率）；舍入残差单列：',
              'Basis: Food Cost Rate = Standard food cost / reference price (excludes rent/labor, not net profit). Rounding residual: ',
            )}
            <span className="font-medium tabular-nums">
              {formatMoney(displayRecipe.cost_card.rounding_residual_minor ?? 0)}
            </span>
          </p>

          {displayRecipe.cost_card.error ? (
            <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              {displayRecipe.cost_card.error}
            </div>
          ) : null}

          <div>
            <h3 className="mb-2 text-xs font-semibold text-[var(--text)]">
              {t('递归展开明细（穿透至净料率、毛料与均价）', 'Expanded Cost Breakdown')}
            </h3>
            <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block-2)]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <th className="py-2.5 pl-3 pr-2 font-medium whitespace-nowrap">
                      {t('原料 / 展开路径', 'Ingredient / Path')}
                    </th>
                    <th className="px-2 py-2.5 text-right font-medium whitespace-nowrap">
                      {t('净量', 'Net')}
                    </th>
                    <th className="px-2 py-2.5 text-right font-medium whitespace-nowrap">
                      {t('净料率', 'Yield')}
                    </th>
                    <th className="px-2 py-2.5 text-right font-medium whitespace-nowrap">
                      {t('理论毛料', 'Gross')}
                    </th>
                    <th className="py-2.5 pl-2 pr-3 text-right font-medium whitespace-nowrap">
                      {t('行成本', 'Line Cost')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {(displayRecipe.cost_card.leaves ?? []).map((leaf, idx) => (
                    <tr key={`${leaf.ingredient_id}-${idx}`}>
                      <td className="py-2.5 pl-3 pr-2">
                        <div className="font-medium text-[var(--text)]">
                          {leaf.ingredient_name}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">{leaf.path}</div>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {formatQty(leaf.net_quantity, leaf.base_unit)}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {leaf.yield_pct}%
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {formatQty(leaf.gross_quantity, leaf.base_unit)}
                      </td>
                      <td className="py-2.5 pl-2 pr-3 text-right font-medium tabular-nums whitespace-nowrap">
                        {leaf.cost_known
                          ? formatMoney(leaf.line_cost_minor)
                          : t('未知', 'Unknown')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {displayRecipe.status === 'reviewing' ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('复核意见', 'Review Comment')}
              </label>
              <input
                className="fc-input"
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder={t('填写成本复核结论或退回原因', 'Enter review comment or return reason')}
              />
            </div>
          ) : null}

          {displayRecipe.status === 'approved' ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('生效日期（历史销量不回改）', 'Effective From')}
              </label>
              <input
                className="fc-input"
                type="date"
                value={activateDate}
                onChange={(e) => setActivateDate(e.target.value)}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </DrawerShell>
  )
}
