import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { SubOrderRecord, VendorRecord } from '@/lib/types'

interface Props {
  open: boolean
  onClose: () => void
  vendors: Array<VendorRecord>
  onCreated: (order: SubOrderRecord) => void
}

interface DraftLine {
  partCode: string
  partName: string
  spec: string
  uomCode: string
  orderedQty: string
}

export default function CreateOrderDrawer({
  open,
  onClose,
  vendors,
  onCreated,
}: Props) {
  const { locale, t } = useI18n()
  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? '')
  const [orderNo, setOrderNo] = useState('')
  const [title, setTitle] = useState('')
  const [processType, setProcessType] = useState('CNC五轴精铣')
  const [drawingCode, setDrawingCode] = useState('')
  const [drawingVersion, setDrawingVersion] = useState('V1.0')
  const [watermarkEnabled, setWatermarkEnabled] = useState(true)
  const [qualityThreshold, setQualityThreshold] = useState('AQL 0.65 / 关键尺寸全检')
  const [packagingSpec, setPackagingSpec] = useState('防静电吸塑盘 + 双层瓦楞箱')
  const [promisedDate, setPromisedDate] = useState('2026-05-15')
  const [dueDate, setDueDate] = useState('2026-05-15')
  const [lines, setLines] = useState<Array<DraftLine>>([
    { partCode: '', partName: '', spec: '', uomCode: 'PCS', orderedQty: '500' },
  ])
  const [submitting, setSubmitting] = useState(false)

  const effectiveVendorId = vendorId || vendors[0]?.id || ''

  const handleSubmit = async () => {
    if (!effectiveVendorId) {
      await showToast('warning', locale === 'zh' ? '请选择合格外协厂' : 'Please select a qualified vendor')
      return
    }
    if (!title.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写外协任务标题' : 'Please enter order title')
      return
    }
    const cleanLines = lines
      .filter((l) => l.partCode.trim() && l.partName.trim())
      .map((l) => ({
        partCode: l.partCode.trim(),
        partName: l.partName.trim(),
        spec: l.spec.trim(),
        uomCode: l.uomCode.trim() || 'PCS',
        qtyPrecision: 0,
        orderedQty: Math.max(1, Number(l.orderedQty) || 0),
        notes: '',
      }))
    if (cleanLines.length === 0) {
      await showToast('warning', locale === 'zh' ? '请至少填写一条有效物料明细行' : 'Add at least one valid part line')
      return
    }

    setSubmitting(true)
    try {
      const res = await api.createSubOrder({
        orderNo: orderNo.trim(),
        vendorId: effectiveVendorId,
        factoryId: 'FAC-SZ-01',
        factoryName: locale === 'zh' ? '深圳一厂总装线' : 'Shenzhen Plant 1',
        title: title.trim(),
        processType: processType.trim(),
        drawingCode: drawingCode.trim(),
        drawingVersion: drawingVersion.trim() || 'V1.0',
        watermarkEnabled,
        qualityThreshold: qualityThreshold.trim(),
        packagingSpec: packagingSpec.trim(),
        promisedDate,
        dueDate: dueDate || promisedDate,
        lines: cleanLines,
      })
      await showToast('success', locale === 'zh' ? `已创建外协任务 ${res.order.orderNo}` : `Created ${res.order.orderNo}`)
      onCreated(res.order)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('newOrder')}
      subtitle={locale === 'zh' ? '配置工艺、交期、质量门槛、受控图纸版本与委外数量' : 'Configure process, due date, controlled drawing, and quantities'}
      widthClass="md:max-w-[640px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors sc-hover-primary disabled:opacity-50"
          >
            {submitting ? t('loading') : t('submit')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '合格外协厂 *' : 'Qualified Vendor *'}
            </label>
            <AppSelect
              value={effectiveVendorId}
              onValueChange={setVendorId}
              options={vendors.map((v) => ({
                value: v.id,
                label: `${v.name} (${v.vendorCode})`,
              }))}
              placeholder={locale === 'zh' ? '选择外协厂' : 'Select vendor'}
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '外协单号（留空自动生成）' : 'Order No. (Optional)'}
            </label>
            <input
              className="sc-input"
              value={orderNo}
              onChange={(e) => setOrderNo(e.target.value)}
              placeholder="SC-260501-01"
            />
          </div>
        </div>

        <div className="min-w-0">
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '任务标题 *' : 'Order Title *'}
          </label>
          <input
            className="sc-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={locale === 'zh' ? '例如：铝合金支架 CNC 精密加工' : 'e.g. CNC Milling for Aluminum Bracket'}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '外协工艺' : 'Process'}
            </label>
            <input
              className="sc-input"
              value={processType}
              onChange={(e) => setProcessType(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '图纸编号' : 'Drawing Code'}
            </label>
            <input
              className="sc-input"
              value={drawingCode}
              onChange={(e) => setDrawingCode(e.target.value)}
              placeholder="DWG-BRKT-2.4"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '初始图纸版本' : 'Drawing Rev'}
            </label>
            <input
              className="sc-input"
              value={drawingVersion}
              onChange={(e) => setDrawingVersion(e.target.value)}
              placeholder="V1.0"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '承诺交期' : 'Promised Date'}
            </label>
            <input
              type="date"
              className="sc-input"
              value={promisedDate}
              onChange={(e) => setPromisedDate(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '最晚截止日' : 'Due Date'}
            </label>
            <input
              type="date"
              className="sc-input"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '质量门槛' : 'Quality Threshold'}
            </label>
            <input
              className="sc-input"
              value={qualityThreshold}
              onChange={(e) => setQualityThreshold(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '包装规范' : 'Packaging Spec'}
            </label>
            <input
              className="sc-input"
              value={packagingSpec}
              onChange={(e) => setPackagingSpec(e.target.value)}
            />
          </div>
        </div>

        <label className="flex items-start gap-2.5 text-xs text-[var(--text-2)] select-none">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={watermarkEnabled}
              onChange={(e) => setWatermarkEnabled(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--brand)]"
            />
          </span>
          <span className="leading-5">
            {locale === 'zh'
              ? '启用客户图纸强制水印与受控版本保护（确认后任何图纸变更必须走变更单并由外协重新确认）'
              : 'Enable mandatory drawing watermark and revision lock (post-confirm changes require formal change request & vendor re-confirmation)'}
          </span>
        </label>

        <div className="border-t border-[var(--separator)] pt-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text)]">
              {locale === 'zh' ? '委外物料明细行' : 'Subcontract Part Lines'}
            </span>
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  { partCode: '', partName: '', spec: '', uomCode: 'PCS', orderedQty: '100' },
                ])
              }
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] sc-hover-fill"
            >
              <Plus className="h-3.5 w-3.5" />
              {locale === 'zh' ? '添加行' : 'Add Line'}
            </button>
          </div>
          <div className="space-y-2.5">
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-3 md:grid-cols-12"
              >
                <input
                  className="sc-input md:col-span-3"
                  placeholder={locale === 'zh' ? '料号 *' : 'Part Code *'}
                  value={line.partCode}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, partCode: e.target.value } : x)),
                    )
                  }
                />
                <input
                  className="sc-input md:col-span-4"
                  placeholder={locale === 'zh' ? '物料品名 *' : 'Part Name *'}
                  value={line.partName}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, partName: e.target.value } : x)),
                    )
                  }
                />
                <input
                  type="number"
                  min={1}
                  className="sc-input tabular-nums md:col-span-2"
                  placeholder={locale === 'zh' ? '数量' : 'Qty'}
                  value={line.orderedQty}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, orderedQty: e.target.value } : x)),
                    )
                  }
                />
                <input
                  className="sc-input md:col-span-2"
                  placeholder="PCS"
                  value={line.uomCode}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, uomCode: e.target.value } : x)),
                    )
                  }
                />
                <div className="flex items-center justify-end md:col-span-1">
                  {lines.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </DrawerShell>
  )
}
