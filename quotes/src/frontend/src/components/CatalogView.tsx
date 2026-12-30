import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Download,
  Edit3,
  Package,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { MarginBadge } from '@/components/QuoteBadges'
import {
  createCatalogItemApi,
  createExportApi,
  deleteCatalogItemApi,
  fetchCatalog,
  importCatalogApi,
  updateCatalogItemApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  ALL_CATALOG_CATEGORIES,
  ALL_CURRENCIES,
  ALL_TAX_RATES,
  formatMoney,
  todayIsoDate,
} from '@/lib/domain'
import {
  confirmAction,
  downloadDooTaskFile,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  CatalogCategory,
  CatalogItem,
  CatalogItemInput,
  CurrencyCode,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export function CatalogView({
  initialKeyword = '',
}: {
  initialKeyword?: string
}) {
  const { t } = useLocale()
  const [items, setItems] = useState<Array<CatalogItem>>([])
  const [category, setCategory] = useState('all')
  const [keyword, setKeyword] = useState(initialKeyword)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<CatalogItem | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Modal fields
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [spec, setSpec] = useState('')
  const [itemCat, setItemCat] = useState<CatalogCategory>('software')
  const [unit, setUnit] = useState('套/年')
  const [unitPrice, setUnitPrice] = useState('0')
  const [costPrice, setCostPrice] = useState('0')
  const [taxRate, setTaxRate] = useState('6')
  const [currency, setCurrency] = useState<CurrencyCode>('CNY')
  const [active, setActive] = useState(true)

  const { rendered, state } = useAnimatedPresence(modalOpen, 200)
  const retainedEditingRef = useRef<CatalogItem | null>(editing)
  if (modalOpen) retainedEditingRef.current = editing
  const activeEditing = modalOpen ? editing : retainedEditingRef.current

  useBackLayer(modalOpen, () => setModalOpen(false))

  useEffect(() => {
    if (!modalOpen) return
    return holdDrawerCapsule()
  }, [modalOpen])

  const loadCatalog = useCallback(async () => {
    try {
      const res = await fetchCatalog({ category, keyword })
      setItems(res.items ?? [])
      setHasLoaded(true)
    } catch (err) {
      setHasLoaded(true)
      await showToast('error', (err as Error).message)
    }
  }, [category, keyword])

  useEffect(() => {
    void loadCatalog()
  }, [loadCatalog])

  function openForm(item: CatalogItem | null) {
    setEditing(item)
    if (item) {
      setCode(item.code)
      setName(item.name)
      setSpec(item.spec)
      setItemCat(item.category)
      setUnit(item.unit)
      setUnitPrice(String(item.unitPrice))
      setCostPrice(String(item.costPrice))
      setTaxRate(String(item.taxRate))
      setCurrency(item.currency)
      setActive(item.active)
    } else {
      setCode('')
      setName('')
      setSpec('')
      setItemCat('software')
      setUnit('项')
      setUnitPrice('0')
      setCostPrice('0')
      setTaxRate('6')
      setCurrency('CNY')
      setActive(true)
    }
    setModalOpen(true)
  }

  async function handleSave() {
    if (!code.trim() || !name.trim()) {
      await showToast('warning', '请填写产品编码和名称')
      return
    }
    const payload: CatalogItemInput = {
      code: code.trim(),
      name: name.trim(),
      spec: spec.trim(),
      category: itemCat,
      unit: unit.trim() || '项',
      unitPrice: Number(unitPrice) || 0,
      costPrice: Number(costPrice) || 0,
      taxRate: Number(taxRate) || 0,
      currency,
      active,
    }
    setBusy(true)
    try {
      if (editing) {
        await updateCatalogItemApi(editing.id, payload)
        await showToast('success', '产品目录已更新')
      } else {
        await createCatalogItemApi(payload)
        await showToast('success', '已添加至产品价格库')
      }
      setModalOpen(false)
      await loadCatalog()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(item: CatalogItem) {
    const ok = await confirmAction({
      title: '删除产品条目',
      content: `确定从价格目录库删除「${item.code} ${item.name}」吗？（已生成的历史报价单不受影响）`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteCatalogItemApi(item.id)
      await showToast('success', '已删除产品条目')
      await loadCatalog()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleExportCatalog() {
    setBusy(true)
    try {
      const { buildCatalogXlsxBase64 } = await import('@/lib/export')
      const contentBase64 = await buildCatalogXlsxBase64(items)
      const signed = await createExportApi({
        filename: `quotes-catalog-${todayIsoDate()}.xlsx`,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(signed.url, signed.filename)
      await showToast('success', `已导出 ${items.length} 条产品价格目录`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const { parseCatalogXlsxFile } = await import('@/lib/export')
      const parsed = await parseCatalogXlsxFile(file)
      if (parsed.length === 0) {
        await showToast('warning', '未在 Excel 中识别到有效的「产品编码」与「产品名称」行')
        return
      }
      const res = await importCatalogApi(parsed)
      await showToast('success', `成功导入/更新 ${res.imported} 条产品价格目录`)
      await loadCatalog()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={(e) => void handleImportFile(e)}
      />

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-text-3" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t('catalogSearchHint')}
              className="qt-input with-icon"
            />
          </div>
          <AppSelect
            variant="pill"
            value={category}
            onValueChange={setCategory}
            options={[
              { value: 'all', label: t('cat_all') },
              ...ALL_CATALOG_CATEGORIES.map((c) => ({
                value: c,
                label: t(`cat_${c}`),
              })),
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 whitespace-nowrap rounded-xl md:rounded-lg bg-block px-3 text-xs font-medium text-text-2 qt-hover-block hover:text-foreground"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" />
            <span>{t('importCatalog')}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportCatalog()}
            className="hidden md:inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-block px-3 text-xs font-medium text-text-2 qt-hover-block hover:text-foreground"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>{t('exportCatalog')}</span>
          </button>
          <button
            type="button"
            onClick={() => openForm(null)}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 whitespace-nowrap rounded-xl md:rounded-lg bg-brand px-3.5 text-xs font-semibold text-white qt-hover-primary"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>{t('newCatalogItem')}</span>
          </button>
        </div>
      </div>

      {/* Catalog Grid */}
      {!hasLoaded ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-36 animate-pulse rounded-2xl bg-block" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-block py-14 text-center">
          <Package className="h-9 w-9 text-text-4" />
          <p className="mt-2.5 text-sm font-medium text-foreground">
            暂无产品价格目录
          </p>
          <p className="mt-1 text-xs text-text-3">
            维护标准产品与服务单价、税率与成本价，新建报价单时即可一键检索插入。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="qt-card-hover flex flex-col justify-between rounded-2xl bg-block p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-fill px-1.5 py-0.5 font-mono text-[11px] font-semibold text-text-2">
                      {item.code}
                    </span>
                    <span className="rounded-md bg-fill px-1.5 py-0.5 text-[11px] text-text-2">
                      {t(`cat_${item.category}`)}
                    </span>
                    {!item.active && (
                      <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-medium text-danger-text">
                        {t('inactiveStatus')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openForm(item)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-text-3 qt-hover-fill hover:text-foreground"
                      title={t('editBtn')}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-text-3 transition hover:bg-danger-soft hover:text-danger-text"
                      title={t('deleteBtn')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <h3 className="mt-2 text-sm font-semibold text-foreground">
                  {item.name}
                </h3>
                {item.spec && (
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-text-2">
                    {item.spec}
                  </p>
                )}
              </div>

              <div className="mt-3.5 flex items-end justify-between border-t border-separator pt-3">
                <div>
                  <div className="text-base font-bold tabular-nums text-foreground">
                    {formatMoney(item.unitPrice, item.currency)}
                    <span className="ml-1 text-xs font-normal text-text-3">
                      / {item.unit}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-text-3">
                    内部成本 {formatMoney(item.costPrice, item.currency)} · 税率{' '}
                    {item.taxRate}%
                  </div>
                </div>
                <MarginBadge margin={item.grossMargin} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Catalog Edit/Create Drawer */}
      {rendered &&
        createPortal(
          <div
            data-state={state}
            className="qt-backdrop fixed inset-0 z-50 flex justify-end bg-mask"
            onClick={() => setModalOpen(false)}
          >
            <aside
              role="dialog"
              aria-modal="true"
              data-state={state}
              className="qt-drawer-panel flex h-full w-full max-w-lg flex-col bg-block shadow-[var(--drawer-shadow)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="qt-drawer-header border-b border-separator">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fill text-text-2 qt-hover-fill"
                  aria-label="Close"
                >
                  <ArrowLeft className="h-4 w-4 md:hidden" />
                  <X className="hidden h-4 w-4 md:block" />
                </button>
                <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <h3 className="truncate text-[15px] font-semibold">
                    {activeEditing ? '编辑产品价格条目' : t('newCatalogItem')}
                  </h3>
                  <div className="flex shrink-0 items-center gap-2 text-xs text-text-2">
                    <span>{active ? t('activeStatus') : t('inactiveStatus')}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={active}
                      onClick={() => setActive((v) => !v)}
                      className="qt-switch"
                    />
                  </div>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-text-2">
                  产品编码 (SKU) *
                </label>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="SKU-ENT-001"
                  className="qt-input font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-text-2">分类</label>
                <AppSelect
                  value={itemCat}
                  onValueChange={(v) => setItemCat(v as CatalogCategory)}
                  options={ALL_CATALOG_CATEGORIES.map((c) => ({
                    value: c,
                    label: t(`cat_${c}`),
                  }))}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-medium text-text-2">
                  产品/服务名称 *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：企业协同平台私有化部署许可"
                  className="qt-input"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-medium text-text-2">
                  规格与交付说明
                </label>
                <textarea
                  rows={2}
                  value={spec}
                  onChange={(e) => setSpec(e.target.value)}
                  className="qt-textarea min-h-[64px]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-text-2">
                  标准单价（不含税）
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  className="qt-input tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-text-2">
                  内部成本价（测算毛利用）
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  className="qt-input tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-text-2">
                  计量单位
                </label>
                <input
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="套/年、人天、台"
                  className="qt-input"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-2">
                    默认税率
                  </label>
                  <AppSelect
                    value={taxRate}
                    onValueChange={setTaxRate}
                    options={ALL_TAX_RATES.map((r) => ({
                      value: String(r),
                      label: `${r}%`,
                    }))}
                  />
                </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-text-2">币种</label>
                    <AppSelect
                      value={currency}
                      onValueChange={(v) => setCurrency(v as CurrencyCode)}
                      options={ALL_CURRENCIES.map((c) => ({
                        value: c,
                        label: c,
                      }))}
                    />
                  </div>
                </div>
              </div>
              </div>

              <div
                className="flex shrink-0 items-center justify-end gap-2 border-t border-separator px-4 pt-3 md:px-5"
                style={{
                  paddingBottom: 'calc(20px + var(--safe-area-bottom, 0px))',
                }}
              >
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-fill-button px-4 text-xs font-medium text-foreground qt-hover-fill"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSave()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-brand px-4 text-xs font-semibold text-white qt-hover-primary disabled:opacity-50"
                >
                  {t('saveChanges')}
                </button>
              </div>
            </aside>
          </div>,
          document.body,
        )}
    </div>
  )
}
