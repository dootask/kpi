import { useRef, useState } from 'react'
import {
  CheckSquare,
  Download,
  PackagePlus,
  Printer,
  QrCode,
  Search,
  Square,
  Upload,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StockStatusBadge } from '@/components/InventoryBadges'
import { createExportApi, importSkusApi } from '@/lib/api'
import { downloadDooTaskFile, showToast } from '@/lib/dootask'
import { formatMoney, formatQty, useLocale } from '@/lib/i18n'
import type { Sku, Warehouse } from '@/lib/types'

interface SkusViewProps {
  skus: Array<Sku>
  categories: Array<string>
  warehouses: Array<Warehouse>
  categoryFilter: string
  warehouseFilter: string
  stockStatusFilter: string
  keyword: string
  onCategoryChange: (v: string) => void
  onWarehouseChange: (v: string) => void
  onStockStatusChange: (v: string) => void
  onKeywordChange: (v: string) => void
  onResetFilters: () => void
  onOpenNewSku: () => void
  onOpenSkuDetail: (skuId: string) => void
  onOpenPrintModal: (skus: Array<Sku>) => void
  onImported: () => void
}

export function SkusView({
  skus,
  categories,
  warehouses,
  categoryFilter,
  warehouseFilter,
  stockStatusFilter,
  keyword,
  onCategoryChange,
  onWarehouseChange,
  onStockStatusChange,
  onKeywordChange,
  onResetFilters,
  onOpenNewSku,
  onOpenSkuDetail,
  onOpenPrintModal,
  onImported,
}: SkusViewProps) {
  const { t } = useLocale()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [selectedIds, setSelectedIds] = useState<Array<string>>([])
  const [importing, setImporting] = useState(false)
  const [downloadingTpl, setDownloadingTpl] = useState(false)

  const hasFilters =
    categoryFilter !== 'all' ||
    warehouseFilter !== 'all' ||
    stockStatusFilter !== 'all' ||
    keyword.trim() !== ''

  const selectedSkus = skus.filter((s) => selectedIds.includes(s.id))
  const allSelected = skus.length > 0 && selectedSkus.length === skus.length

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(skus.map((s) => s.id))
    }
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  async function handleDownloadTemplate() {
    setDownloadingTpl(true)
    try {
      const { buildSkuImportTemplateBase64 } = await import('@/lib/export')
      const contentBase64 = await buildSkuImportTemplateBase64()
      const signed = await createExportApi({
        filename: 'inventory-sku-import-template.xlsx',
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(signed.url, signed.filename)
      await showToast('success', '已下载 SKU 批量导入模板 (.xlsx)')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setDownloadingTpl(false)
    }
  }

  async function handleFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setImporting(true)
    try {
      const { parseSkuImportXlsx } = await import('@/lib/export')
      const rows = await parseSkuImportXlsx(file)
      if (rows.length === 0) {
        await showToast('warning', '未在 Excel 中识别到有效的 SKU 数据行')
        return
      }
      const res = await importSkusApi(rows)
      if (res.imported > 0) {
        onImported()
      }
      if (res.skipped > 0) {
        const firstErr = res.errors[0]?.message ?? ''
        await showToast(
          'warning',
          `成功导入 ${res.imported} 个 SKU，跳过 ${res.skipped} 行（${firstErr}）`,
        )
      } else {
        await showToast('success', `成功批量导入 ${res.imported} 个 SKU`)
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="space-y-3">
      {/* Filter & Action Toolbar */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => onKeywordChange(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="inv-input with-icon pr-8"
            />
            {keyword && (
              <button
                type="button"
                onClick={() => onKeywordChange('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <AppSelect
            variant="pill"
            value={categoryFilter}
            onValueChange={onCategoryChange}
            options={[
              { value: 'all', label: t('allCategories') },
              ...categories.map((c) => ({ value: c, label: c })),
            ]}
          />

          <AppSelect
            variant="pill"
            value={warehouseFilter}
            onValueChange={onWarehouseChange}
            options={[
              { value: 'all', label: t('allWarehouses') },
              ...warehouses.map((w) => ({ value: w.id, label: w.name })),
            ]}
          />

          <AppSelect
            variant="pill"
            value={stockStatusFilter}
            onValueChange={onStockStatusChange}
            options={[
              { value: 'all', label: t('allStatus') },
              { value: 'low', label: t('statusLow') },
              { value: 'normal', label: t('statusNormal') },
              { value: 'over', label: t('statusOver') },
            ]}
          />

          {hasFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition inv-hover-fill hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t('resetFilters')}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleFileImport}
            className="hidden"
          />

          <button
            type="button"
            disabled={skus.length === 0}
            onClick={() =>
              onOpenPrintModal(selectedSkus.length > 0 ? selectedSkus : skus)
            }
            className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] transition inv-hover-block disabled:opacity-50"
          >
            <Printer className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>
              {selectedSkus.length > 0
                ? t('printSelected', { n: selectedSkus.length })
                : t('printBarcodes')}
            </span>
          </button>

          <button
            type="button"
            disabled={downloadingTpl}
            onClick={handleDownloadTemplate}
            className="hidden h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition inv-hover-block hover:text-[var(--text)] disabled:opacity-50 sm:inline-flex"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('downloadTemplate')}</span>
          </button>

          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] transition inv-hover-block disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{importing ? '导入中...' : t('importExcel')}</span>
          </button>

          <button
            type="button"
            onClick={onOpenNewSku}
            className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-3 text-xs font-semibold text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
          >
            <PackagePlus className="h-3.5 w-3.5" />
            <span>{t('newSku')}</span>
          </button>
        </div>
      </div>

      {/* SKU List Cards (Responsive Grid/Rows with Per-Warehouse Breakdown) */}
      {skus.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center text-sm text-[var(--text-3)]">
          {t('noData')}
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Select-all header row */}
          <div className="flex items-center justify-between px-1 text-xs text-[var(--text-3)]">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="inline-flex items-center gap-1.5 hover:text-[var(--text)]"
            >
              {allSelected ? (
                <CheckSquare className="h-4 w-4 text-[var(--brand)]" />
              ) : (
                <Square className="h-4 w-4" />
              )}
              <span>
                共 {skus.length} 个商品 SKU
                {selectedSkus.length > 0
                  ? `（已选 ${selectedSkus.length} 个用于条码打印）`
                  : ''}
              </span>
            </button>
            <span className="hidden tabular-nums sm:inline">
              总货值{' '}
              {formatMoney(
                skus.reduce((acc, s) => acc + s.stockValue, 0),
                true,
              )}
            </span>
          </div>

          {skus.map((sku) => {
            const checked = selectedIds.includes(sku.id)
            return (
              <div
                key={sku.id}
                onClick={() => onOpenSkuDetail(sku.id)}
                className={`cursor-pointer rounded-2xl bg-[var(--block)] p-3.5 inv-card-hover ${
                  sku.isLowStock
                    ? 'ring-1 ring-inset ring-[var(--danger)]/35'
                    : ''
                } ${checked ? 'inv-card-selected ring-2 ring-inset ring-[var(--brand)]' : ''}`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    aria-label="选择打印"
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleSelectOne(sku.id)
                    }}
                    className="mt-0.5 shrink-0 text-[var(--text-3)] hover:text-[var(--brand)]"
                  >
                    {checked ? (
                      <CheckSquare className="h-4 w-4 text-[var(--brand)]" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text)]">
                          {sku.skuCode}
                        </span>
                        <span className="truncate text-sm font-semibold text-[var(--text)]">
                          {sku.name}
                        </span>
                        <span className="rounded-full bg-[var(--fill-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                          {sku.category}
                        </span>
                        <StockStatusBadge
                          isLowStock={sku.isLowStock}
                          isOverStock={sku.isOverStock}
                        />
                      </div>

                      <div className="flex w-full shrink-0 items-center justify-between gap-3 sm:w-auto sm:justify-end">
                        <div className="text-left sm:text-right">
                          <div
                            className={`text-base font-bold tabular-nums ${
                              sku.isLowStock
                                ? 'text-[var(--danger-text)]'
                                : 'text-[var(--text)]'
                            }`}
                          >
                            {formatQty(sku.totalStock)}{' '}
                            <span className="text-xs font-normal text-[var(--text-3)]">
                              {sku.unit}
                            </span>
                          </div>
                          <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                            货值 {formatMoney(sku.stockValue)}
                          </div>
                        </div>

                        <button
                          type="button"
                          title="打印该商品条码贴纸"
                          onClick={(e) => {
                            e.stopPropagation()
                            onOpenPrintModal([sku])
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition inv-hover-fill hover:text-[var(--text)]"
                        >
                          <QrCode className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs text-[var(--text-2)]">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {sku.spec && <span>规格：{sku.spec}</span>}
                        <span className="tabular-nums">
                          移动均价{' '}
                          <strong className="font-semibold text-[var(--text)]">
                            {formatMoney(sku.avgCost)}
                          </strong>
                        </span>
                        <span className="tabular-nums">
                          参考售价 {formatMoney(sku.refSalePrice)}
                        </span>
                        <span className="tabular-nums text-[var(--text-3)]">
                          安全库存 {formatQty(sku.minStock)} ~{' '}
                          {sku.maxStock > 0 ? formatQty(sku.maxStock) : '不限'}
                        </span>
                      </div>
                    </div>

                    {/* Multi-Warehouse Real-time Stock Pills */}
                    {sku.warehouseStocks.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {sku.warehouseStocks
                          .filter((ws) => ws.quantity > 0)
                          .map((ws) => (
                            <span
                              key={ws.warehouseId}
                              className="inline-flex items-center gap-1 rounded-lg bg-[var(--fill-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                            >
                              <span>{ws.warehouseName}</span>
                              <strong className="tabular-nums text-[var(--text)]">
                                {formatQty(ws.quantity)} {sku.unit}
                              </strong>
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
