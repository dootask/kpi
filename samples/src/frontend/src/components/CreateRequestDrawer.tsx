import { useEffect, useState } from 'react'
import { DrawerShell } from '@/components/DrawerShell'
import { samplesApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'

export interface CreateRequestDrawerProps {
  open: boolean
  onClose: () => void
  onCreated: () => void
}

export default function CreateRequestDrawer({
  open,
  onClose,
  onCreated,
}: CreateRequestDrawerProps) {
  const t = useT()
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [customerRef, setCustomerRef] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [productRef, setProductRef] = useState('')
  const [purpose, setPurpose] = useState('产前封样')
  const [targetOn, setTargetOn] = useState('2027-04-15')
  const [targetQty, setTargetQty] = useState('3')
  const [dimensions, setDimensions] = useState('')
  const [material, setMaterial] = useState('')
  const [color, setColor] = useState('')
  const [tolerance, setTolerance] = useState('±2mm')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setCode('')
    setTitle('')
    setCustomerRef('')
    setCustomerName('')
    setProductRef('')
    setPurpose('产前封样')
    setTargetQty('3')
    setDimensions('')
    setMaterial('')
    setColor('')
    setTolerance('±2mm')
    setNotes('')
  }, [open])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim() || !customerName.trim()) {
      void showToast('warning', t('请填写打样标题与客户名称', 'Title and customer name are required'))
      return
    }
    setSubmitting(true)
    try {
      await samplesApi.createRequest({
        code: code.trim(),
        title: title.trim(),
        customer_ref: customerRef.trim() || 'CUST-MANUAL',
        customer_name: customerName.trim(),
        product_ref: productRef.trim() || 'SKU-MANUAL',
        product_name: title.trim(),
        purpose: purpose.trim(),
        target_on: targetOn,
        target_qty: Math.max(1, Number(targetQty) || 1),
        dimensions: dimensions.trim(),
        material: material.trim(),
        color: color.trim(),
        tolerance: tolerance.trim() || '±2mm',
        notes: notes.trim(),
      })
      void showToast('success', t('已创建打样需求及 A 版技术草稿', 'Request and Rev A draft created'))
      onCreated()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('新建打样需求', 'New Sample Request')}
      subtitle={t('自动生成 A 版技术规格草稿，冻结后可下达制样', 'Creates Rev A spec draft; freeze before building')}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] sp-hover-fill transition-colors"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="submit"
            form="sp-create-req-form"
            disabled={submitting}
            className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sp-hover-primary transition-colors disabled:opacity-50"
          >
            {submitting ? t('创建中...', 'Creating...') : t('创建需求草稿', 'Create Draft')}
          </button>
        </div>
      }
    >
      <form id="sp-create-req-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('需求编号（留空自动生成）', 'Request Code (optional)')}
            </label>
            <input
              className="sp-input"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="SP-2027-028"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('打样标题 *', 'Sample Title *')}
            </label>
            <input
              className="sp-input"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('例如：亚麻折叠储物篮', 'e.g. Linen Folding Basket')}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('客户名称 *', 'Customer Name *')}
            </label>
            <input
              className="sp-input"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={t('例如：北岸商贸演示公司', 'e.g. Northshore Demo Trading')}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('客户编码', 'Customer Ref')}
            </label>
            <input
              className="sp-input"
              value={customerRef}
              onChange={(e) => setCustomerRef(e.target.value)}
              placeholder="CUST-NA-01"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('产品 SKU 编码', 'Product SKU')}
            </label>
            <input
              className="sp-input"
              value={productRef}
              onChange={(e) => setProductRef(e.target.value)}
              placeholder="SKU-BOX-02"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('目标交期', 'Target Date')}
            </label>
            <div className="min-w-0">
              <input
                type="date"
                className="sp-input"
                value={targetOn}
                onChange={(e) => setTargetOn(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('计划件数', 'Target Qty')}
            </label>
            <input
              type="number"
              min={1}
              className="sp-input tabular-nums"
              value={targetQty}
              onChange={(e) => setTargetQty(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('打样用途', 'Purpose')}
          </label>
          <input
            className="sp-input"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
          />
        </div>

        <div className="border-t border-[var(--separator)] pt-4">
          <div className="mb-3 text-xs font-semibold text-[var(--text)]">
            {t('A 版初始技术规格', 'Initial Rev A Technical Spec')}
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('尺寸规格', 'Dimensions')}
              </label>
              <input
                className="sp-input"
                value={dimensions}
                onChange={(e) => setDimensions(e.target.value)}
                placeholder="30×20×15cm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('颜色/工艺', 'Color / Finish')}
              </label>
              <input
                className="sp-input"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder={t('松绿色', 'Pine Green')}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('主要材质', 'Material')}
              </label>
              <input
                className="sp-input"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                placeholder={t('600D牛津布 + 2.5mm灰板', '600D Oxford + 2.5mm board')}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('允许公差', 'Tolerance')}
              </label>
              <input
                className="sp-input"
                value={tolerance}
                onChange={(e) => setTolerance(e.target.value)}
                placeholder="±2mm"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('备注说明', 'Notes')}
          </label>
          <textarea
            className="sp-textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('补充包装、对色或特殊测试要求', 'Packaging, color swatch, or testing notes')}
          />
        </div>
      </form>
    </DrawerShell>
  )
}
