import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { StatusPill } from '@/components/FcBadges'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { CostPeriodItem, RecipeItem, SiteItem } from '@/lib/types'

const SAMPLE_POS_CSV = `source_key,occurred_at,source_dish_code,source_dish_name,quantity,prepared_quantity,order_kind,channel,unit_price_yuan
POS-202703-101,2027-03-18T12:15:00Z,POS-CHICKEN-01,招牌香煎鸡腿饭,10,10,refund_after_prep,dine_in,20.00
POS-202703-102,2027-03-18T12:30:00Z,DC-001,香煎鸡腿饭,5,0,cancel_before_prep,dine_in,20.00
POS-202703-103,2027-03-19T18:20:00Z,POS-BEEF-DLV,黑椒牛腩饭(外卖),8,8,normal,delivery,36.00`

export interface SalesImportDrawerProps {
  open: boolean
  mode: 'import' | 'mapping'
  initialSourceCode?: string
  sites: SiteItem[]
  periods: CostPeriodItem[]
  recipes: RecipeItem[]
  activeSiteId: string
  activePeriodId: string
  onClose: () => void
  onSaved: () => void
}

export default function SalesImportDrawer({
  open,
  mode,
  initialSourceCode = '',
  sites,
  periods,
  recipes,
  activeSiteId,
  activePeriodId,
  onClose,
  onSaved,
}: SalesImportDrawerProps) {
  const t = useT()
  const [siteId, setSiteId] = useState(activeSiteId || 'site_hz_shanhai')
  const [periodId, setPeriodId] = useState(activePeriodId || '')
  const [csvText, setCsvText] = useState(SAMPLE_POS_CSV)
  const [preview, setPreview] = useState<{
    total_rows: number
    included_rows: number
    blocked_rows: number
    duplicate_rows: number
    rows: Array<Record<string, unknown>>
  } | null>(null)

  const [sourceCode, setSourceCode] = useState(initialSourceCode)
  const [sourceName, setSourceName] = useState('')
  const [dishCode, setDishCode] = useState('DC-001')
  const [multiplier, setMultiplier] = useState('1')
  const [validFrom, setValidFrom] = useState('2027-01-01')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setSiteId(activeSiteId && activeSiteId !== 'all' ? activeSiteId : sites[0]?.id ?? 'site_hz_shanhai')
    setPeriodId(activePeriodId || periods[0]?.id || '')
    setPreview(null)
    if (mode === 'mapping') {
      setSourceCode(initialSourceCode)
      setSourceName('')
      setDishCode(recipes.find((r) => !r.is_subrecipe)?.dish_code ?? 'DC-001')
      setMultiplier('1')
    }
  }, [open, mode, initialSourceCode, activeSiteId, activePeriodId, sites, periods, recipes])

  async function handlePreview() {
    setBusy(true)
    try {
      const res = await api.previewSales({
        site_id: siteId,
        csv_text: csvText,
      })
      setPreview(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCommitSales() {
    const ok = await confirmAction({
      title: t('确认导入 POS 销售数据', 'Confirm POS Sales Import'),
      content: t(
        `将导入至所选门店：预计计入 ${preview?.included_rows ?? 0} 条、待映射阻断 ${preview?.blocked_rows ?? 0} 条、跳过重复 ${preview?.duplicate_rows ?? 0} 条。`,
        `Import to store: ${preview?.included_rows ?? 0} included, ${preview?.blocked_rows ?? 0} blocked, ${preview?.duplicate_rows ?? 0} duplicates skipped.`,
      ),
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.importSales({
        site_id: siteId,
        period_id: periodId,
        csv_text: csvText,
      })
      await showToast('success', t('POS 销售数据已导入并冻结菜谱版本', 'POS sales imported and recipe versions frozen'))
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveMapping() {
    if (!sourceCode.trim() || !dishCode.trim()) {
      await showToast('warning', t('请填写 POS 菜码和标准菜品编码', 'Source code and dish code required'))
      return
    }
    setBusy(true)
    try {
      const res = await api.configureDishMapping({
        site_id: siteId,
        source_code: sourceCode.trim(),
        source_name: sourceName.trim(),
        dish_code: dishCode.trim(),
        multiplier: Number(multiplier) || 1,
        valid_from: validFrom,
      })
      const unblocked = Number(res.unblocked_sales_rows ?? 0)
      await showToast(
        'success',
        unblocked > 0
          ? t(`映射已保存，并自动解阻 ${unblocked} 条销售记录`, `Mapping saved and unblocked ${unblocked} sales rows`)
          : t('菜品映射已保存', 'Dish mapping saved'),
      )
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const uniqueDishCodes = Array.from(
    new Set(recipes.filter((r) => !r.is_subrecipe).map((r) => r.dish_code)),
  )

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={
        mode === 'import'
          ? t('导入 POS 销售数据（CSV 预检与提交）', 'Import POS Sales (CSV Preview & Commit)')
          : t('配置 POS 菜码映射', 'Configure POS Dish Mapping')
      }
      subtitle={
        mode === 'import'
          ? t('已出餐退款保留耗用，未制作取消不耗用，来源键自动去重', 'Post-prep refunds still consume; pre-prep cancels consume 0; source keys deduplicated')
          : t('将 POS 外部编码映射为标准菜品编码，自动解阻待处理销售行', 'Map POS external code to standard dish code and unblock pending rows')
      }
      widthClass="md:w-[640px]"
      footer={
        mode === 'import' ? (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handlePreview}
              className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] fc-hover-fill"
            >
              {t('预检 CSV', 'Preview CSV')}
            </button>
            <button
              type="button"
              disabled={busy || !preview}
              onClick={handleCommitSales}
              className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fc-hover-primary disabled:opacity-50"
            >
              {t('确认导入', 'Commit Import')}
            </button>
          </div>
        ) : (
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
              onClick={handleSaveMapping}
              className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fc-hover-primary disabled:opacity-50"
            >
              {t('保存映射', 'Save Mapping')}
            </button>
          </div>
        )
      }
    >
      {mode === 'import' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                {t('归属核算期间', 'Cost Period')}
              </label>
              <AppSelect
                value={periodId}
                onValueChange={setPeriodId}
                options={periods
                  .filter((p) => p.site_id === siteId && p.status !== 'closed')
                  .map((p) => ({ value: p.id, label: p.name }))}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('POS 销售 CSV 内容（含表头）', 'POS Sales CSV (with header)')}
            </label>
            <textarea
              className="fc-textarea min-h-[150px] font-mono text-xs"
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value)
                setPreview(null)
              }}
            />
          </div>

          {preview ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-4 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-center text-xs">
                <div>
                  <div className="text-[var(--text-3)]">{t('总行数', 'Total')}</div>
                  <div className="font-semibold tabular-nums">{preview.total_rows}</div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('计入耗用', 'Included')}</div>
                  <div className="font-semibold text-[var(--primary-text)] tabular-nums">
                    {preview.included_rows}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('待映射阻断', 'Blocked')}</div>
                  <div className="font-semibold text-[var(--danger-text)] tabular-nums">
                    {preview.blocked_rows}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('重复跳过', 'Duplicate')}</div>
                  <div className="font-semibold text-[var(--warning-text)] tabular-nums">
                    {preview.duplicate_rows}
                  </div>
                </div>
              </div>
              <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block-2)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-2 pl-3 pr-2 whitespace-nowrap">Key</th>
                      <th className="px-2 py-2 whitespace-nowrap">{t('菜码', 'Dish')}</th>
                      <th className="px-2 py-2 text-right whitespace-nowrap">{t('出餐量', 'Prep')}</th>
                      <th className="py-2 pl-2 pr-3 whitespace-nowrap">{t('状态', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {preview.rows.map((r, i) => (
                      <tr key={i}>
                        <td className="py-2 pl-3 pr-2 font-mono text-[11px] whitespace-nowrap">
                          {String(r.source_key ?? '')}
                        </td>
                        <td className="px-2 py-2 whitespace-nowrap">
                          {String(r.source_dish_code ?? '')} →{' '}
                          <span className="font-medium">{String(r.mapped_dish_code || '—')}</span>
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                          {String(r.prepared_quantity ?? 0)}
                        </td>
                        <td className="py-2 pl-2 pr-3 whitespace-nowrap">
                          <StatusPill status={String(r.status ?? '')} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('适用门店', 'Store')}
              </label>
              <AppSelect
                value={siteId}
                onValueChange={setSiteId}
                options={sites.map((s) => ({ value: s.id, label: s.name }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('POS 来源菜码', 'POS Source Code')} *
              </label>
              <input
                className="fc-input"
                value={sourceCode}
                onChange={(e) => setSourceCode(e.target.value)}
                placeholder="POS-CHICKEN-01"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('映射标准菜品编码', 'Target Dish Code')} *
              </label>
              <AppSelect
                value={dishCode}
                onValueChange={setDishCode}
                options={uniqueDishCodes.map((c) => ({ value: c, label: c }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('份数乘数（套餐可填多份）', 'Multiplier')}
              </label>
              <input
                className="fc-input"
                type="number"
                step="0.5"
                value={multiplier}
                onChange={(e) => setMultiplier(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('生效开始日期', 'Valid From')}
              </label>
              <input
                className="fc-input"
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('POS 菜名备注', 'POS Name Note')}
              </label>
              <input
                className="fc-input"
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
              />
            </div>
          </div>
        </div>
      )}
    </DrawerShell>
  )
}
