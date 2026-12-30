import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Category } from '@/lib/types'

export default function ProductFormDrawer({
  open,
  onOpenChange,
  categories,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  categories: Category[]
  onCreated: () => void
}) {
  const { t, locale } = useI18n()
  const [code, setCode] = useState('')
  const [styleCode, setStyleCode] = useState('')
  const [title, setTitle] = useState('')
  const [brand, setBrand] = useState('栖物家居')
  const [categoryId, setCategoryId] = useState('')
  const [costYuan, setCostYuan] = useState('')
  const [procNote, setProcNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open && !categoryId && categories.length > 0) {
      setCategoryId(categories[0].id)
    }
  }, [open, categoryId, categories])

  const reset = () => {
    setCode('')
    setStyleCode('')
    setTitle('')
    setBrand('栖物家居')
    setCostYuan('')
    setProcNote('')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim() || !title.trim() || !categoryId) {
      void showToast('warning', locale === 'zh' ? '请填写编码、名称与类目' : 'Code, title, and category are required')
      return
    }
    setSubmitting(true)
    try {
      const costCents = costYuan.trim() ? Math.round(parseFloat(costYuan) * 100) || 0 : 0
      await api.createProductDraft({
        code: code.trim(),
        style_code: styleCode.trim(),
        title: title.trim(),
        brand: brand.trim(),
        category_id: categoryId,
        internal_cost_cents: costCents,
        procurement_note: procNote.trim(),
      })
      void showToast('success', locale === 'zh' ? '已创建商品草稿' : 'Product draft created')
      reset()
      onOpenChange(false)
      onCreated()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('newProduct')}
      description={locale === 'zh' ? '支持前导零款号与结构化属性草稿' : 'Preserves leading-zero style codes'}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] cat-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="cat-product-create-form"
            disabled={submitting}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cat-hover-primary disabled:opacity-60"
          >
            {submitting ? t('saving') : t('saveDraft')}
          </button>
        </>
      }
    >
      <form id="cat-product-create-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('productCode')} *
            </label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="SPU-CUP-004"
              className="cat-input font-mono"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('styleCode')}
            </label>
            <input
              type="text"
              value={styleCode}
              onChange={(e) => setStyleCode(e.target.value)}
              placeholder="000045"
              className="cat-input font-mono"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '商品名称（基线语言）*' : 'Product Title (Baseline) *'}
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={locale === 'zh' ? '例如：轻旅钛合金保温杯' : 'e.g. Ultralight Titanium Tumbler'}
            className="cat-input"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('brand')}
            </label>
            <input
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              className="cat-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('category')} *
            </label>
            <AppSelect
              value={categoryId}
              onValueChange={setCategoryId}
              options={categories.map((c) => ({
                value: c.id,
                label: locale === 'zh' ? `${c.name} (${c.code})` : `${c.name_en || c.name} (${c.code})`,
              }))}
              placeholder={t('category')}
            />
          </div>
        </div>

        <div className="border-t border-[var(--separator)] pt-4">
          <p className="mb-3 text-xs font-medium text-[var(--text-3)]">
            {locale === 'zh' ? '内部治理字段（自动从渠道导出与公开商品页隐藏）' : 'Internal Fields (Automatically stripped from exports & public shares)'}
          </p>
          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('internalCost')} (CNY)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={costYuan}
                onChange={(e) => setCostYuan(e.target.value)}
                placeholder="38.50"
                className="cat-input font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('procurementNote')}
              </label>
              <textarea
                rows={3}
                value={procNote}
                onChange={(e) => setProcNote(e.target.value)}
                placeholder={locale === 'zh' ? '仅内部采购与审核可见...' : 'Visible only to internal catalog roles...'}
                className="cat-textarea"
              />
            </div>
          </div>
        </div>
      </form>
    </Drawer>
  )
}
