import { useEffect, useState } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { createCatalogItemApi, updateCatalogItemApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  ALL_SUPPLIER_CATEGORIES,
  addDaysIsoClient,
  todayIsoDate,
} from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'
import type { CatalogItem, Supplier, SupplierCategory } from '@/lib/types'

export function CatalogFormDrawer({
  open,
  editing,
  suppliers,
  onClose,
  onSaved,
}: {
  open: boolean
  editing: CatalogItem | null
  suppliers: Array<Supplier>
  onClose: () => void
  onSaved: () => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)
  const displayEditing = useFrozenSnapshot(editing, open)

  const [sku, setSku] = useState('')
  const [itemName, setItemName] = useState('')
  const [spec, setSpec] = useState('')
  const [unit, setUnit] = useState('台')
  const [category, setCategory] = useState<SupplierCategory>('it_hardware')
  const [agreementPrice, setAgreementPrice] = useState('')
  const [preferredSupplierId, setPreferredSupplierId] = useState('')
  const [validFrom, setValidFrom] = useState('')
  const [validTo, setValidTo] = useState('')
  const [status, setStatus] = useState<'active' | 'inactive'>('active')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (editing) {
      setSku(editing.sku)
      setItemName(editing.itemName)
      setSpec(editing.spec)
      setUnit(editing.unit)
      setCategory(editing.category)
      setAgreementPrice(String(editing.agreementPrice))
      setPreferredSupplierId(editing.preferredSupplierId)
      setValidFrom(editing.validFrom || todayIsoDate())
      setValidTo(editing.validTo || addDaysIsoClient(todayIsoDate(), 365))
      setStatus(editing.status)
      setNotes(editing.notes)
    } else {
      setSku('')
      setItemName('')
      setSpec('')
      setUnit('台')
      setCategory('it_hardware')
      setAgreementPrice('')
      setPreferredSupplierId('')
      setValidFrom(todayIsoDate())
      setValidTo(addDaysIsoClient(todayIsoDate(), 365))
      setStatus('active')
      setNotes('')
    }
  }, [open, editing])

  if (!rendered) return null

  const activeSuppliers = suppliers.filter((s) => s.status === 'active')

  async function handleSave() {
    if (!itemName.trim()) {
      await showToast(
        'warning',
        locale === 'zh' ? '请填写物料品名' : 'Please enter item name',
      )
      return
    }
    const price = Number(agreementPrice) || 0
    if (price < 0) {
      await showToast(
        'warning',
        locale === 'zh' ? '协议参考价不能为负数' : 'Agreement price cannot be negative',
      )
      return
    }
    setSaving(true)
    try {
      const selectedSup = suppliers.find((s) => s.id === preferredSupplierId)
      const payload = {
        sku: sku.trim(),
        itemName: itemName.trim(),
        spec: spec.trim(),
        unit: unit.trim() || '台',
        category,
        agreementPrice: price,
        preferredSupplierId,
        preferredSupplierName: selectedSup?.name ?? '',
        validFrom,
        validTo,
        status,
        notes: notes.trim(),
      }
      if (editing) {
        await updateCatalogItemApi(editing.id, payload)
      } else {
        await createCatalogItemApi(payload)
      }
      await showToast('success', t('toast.saved'))
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-drawer-root="catalog-form"
      data-drawer-open={open ? 'true' : 'false'}
      data-drawer-z={drawerZ}
      style={{ zIndex: drawerZ }}
      className="fixed inset-0 flex justify-end"
    >
      <div
        data-state={state}
        onClick={onClose}
        className="proc-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-back-managed="true"
        data-state={state}
        className="proc-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:w-[540px]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* Header: close button strictly on the left */}
        <div className="proc-drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('action.cancel')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors proc-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-snug text-[var(--text)]">
              {displayEditing
                ? locale === 'zh'
                  ? `编辑目录物料 · ${displayEditing.sku}`
                  : `Edit Catalog Item · ${displayEditing.sku}`
                : locale === 'zh'
                  ? '新增采购物料与协议价'
                  : 'Add Catalog Item'}
            </h2>
          </div>
        </div>

        {/* Single-surface form */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? 'SKU 编码（留空自动生成）' : 'SKU (Auto if empty)'}
                </label>
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="MAT-IT-009"
                  className="proc-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '物料分类' : 'Category'}
                </label>
                <AppSelect
                  value={category}
                  onValueChange={(v) => setCategory(v as SupplierCategory)}
                  options={ALL_SUPPLIER_CATEGORIES.map((c) => ({
                    value: c,
                    label: t(`sup.category.${c}`),
                  }))}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '物料品名 *' : 'Item Name *'}
              </label>
              <input
                type="text"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder={
                  locale === 'zh'
                    ? '例如：ThinkPad X1 Carbon Gen12 笔记本'
                    : 'e.g., Enterprise 27-inch 4K IPS Monitor'
                }
                className="proc-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0 sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '规格型号' : 'Specification'}
                </label>
                <input
                  type="text"
                  value={spec}
                  onChange={(e) => setSpec(e.target.value)}
                  placeholder={
                    locale === 'zh' ? '型号、配置或封装规格' : 'Model / spec'
                  }
                  className="proc-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '计价单位' : 'Unit'}
                </label>
                <input
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder={locale === 'zh' ? '台 / 箱 / 套' : 'pcs / set'}
                  className="proc-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '协议参考价 (¥)' : 'Agreement Price (¥)'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={agreementPrice}
                  onChange={(e) => setAgreementPrice(e.target.value)}
                  placeholder="0.00"
                  className="proc-input tabular-nums"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '首选协议供应商' : 'Preferred Supplier'}
                </label>
                <AppSelect
                  value={preferredSupplierId}
                  onValueChange={setPreferredSupplierId}
                  options={[
                    {
                      value: '',
                      label: locale === 'zh' ? '暂不指定' : 'None',
                    },
                    ...activeSuppliers.map((s) => ({
                      value: s.id,
                      label: `${s.name} (${s.computedTier})`,
                    })),
                  ]}
                  placeholder={
                    locale === 'zh' ? '选择首选供应商' : 'Select supplier'
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '协议生效日' : 'Valid From'}
                </label>
                <input
                  type="date"
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                  className="proc-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '协议截止日' : 'Valid Until'}
                </label>
                <input
                  type="date"
                  value={validTo}
                  onChange={(e) => setValidTo(e.target.value)}
                  className="proc-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '目录状态' : 'Status'}
                </label>
                <AppSelect
                  value={status}
                  onValueChange={(v) => setStatus(v as 'active' | 'inactive')}
                  options={[
                    {
                      value: 'active',
                      label: locale === 'zh' ? '启用' : 'Active',
                    },
                    {
                      value: 'inactive',
                      label: locale === 'zh' ? '停用' : 'Inactive',
                    },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '框架协议说明 / 备注' : 'Agreement Notes'}
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  locale === 'zh'
                    ? '质保政策、起订量或交付约定'
                    : 'Warranty, MOQ, or delivery SLA'
                }
                className="proc-textarea"
              />
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t('action.cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors proc-hover-primary disabled:opacity-50"
          >
            {t('action.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
