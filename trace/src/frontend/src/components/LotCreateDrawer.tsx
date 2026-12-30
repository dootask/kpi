import { useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { RightDrawer } from '@/components/RightDrawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'

interface LotCreateDrawerProps {
  open: boolean
  onClose: () => void
  onCreated: () => void
}

export default function LotCreateDrawer({
  open,
  onClose,
  onCreated,
}: LotCreateDrawerProps) {
  const { locale, t } = useI18n()
  const [lotNo, setLotNo] = useState('')
  const [lotType, setLotType] = useState('incoming')
  const [itemCode, setItemCode] = useState('')
  const [itemName, setItemName] = useState('')
  const [spec, setSpec] = useState('')
  const [supplierName, setSupplierName] = useState('')
  const [factoryName, setFactoryName] = useState('深圳一厂')
  const [mfgDate, setMfgDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [qty, setQty] = useState('100')
  const [uom, setUom] = useState('kg')
  const [precision, setPrecision] = useState('2')
  const [sourceSystem, setSourceSystem] = useState('inventory')
  const [externalId, setExternalId] = useState('')
  const [sourceVersion, setSourceVersion] = useState('1')
  const [incompleteReason, setIncompleteReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async () => {
    if (!lotNo.trim() || !itemCode.trim() || !itemName.trim() || !uom.trim() || Number(qty) <= 0) {
      await showToast('warning', locale === 'zh' ? '请完整填写批号、物料、数量与单位' : 'Please fill required lot fields')
      return
    }
    setSubmitting(true)
    try {
      const idemKey = `create-lot-${lotNo.trim()}-${Date.now()}`
      const res = await api.createLot(
        {
          lot_no: lotNo.trim(),
          lot_type: lotType,
          item_code: itemCode.trim(),
          item_name: itemName.trim(),
          spec: spec.trim(),
          supplier_name: supplierName.trim(),
          factory_name: factoryName.trim() || '深圳一厂',
          mfg_date: mfgDate,
          qty: Number(qty),
          uom: uom.trim(),
          precision: Number(precision),
          source_system: sourceSystem,
          external_id: externalId.trim(),
          source_version: sourceVersion.trim() || '1',
          data_quality: incompleteReason.trim() ? 'incomplete' : 'complete',
          incomplete_reason: incompleteReason.trim(),
        },
        idemKey,
      )
      await showToast(
        'success',
        res.deduplicated
          ? locale === 'zh'
            ? '命中同源版本去重，已返回原批次（未重复增账）'
            : 'Deduplicated source version returned'
          : locale === 'zh'
            ? `批次 ${res.lot.lot_no} 创建成功`
            : `Lot ${res.lot.lot_no} created`,
      )
      setLotNo('')
      setItemCode('')
      setItemName('')
      setExternalId('')
      setIncompleteReason('')
      onCreated()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={locale === 'zh' ? '新建批次' : 'Create Lot'}
      subtitle={locale === 'zh' ? '按来源系统、外部单号与版本自动幂等去重' : 'Idempotent source-version deduplication enabled'}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {t.common.cancel}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
          >
            {submitting ? t.common.submitting : t.common.save}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '批次号 *' : 'Lot No *'}
            </label>
            <input
              type="text"
              value={lotNo}
              onChange={(e) => setLotNo(e.target.value)}
              placeholder="LOT-AL-260501-01"
              className="trace-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '批次类型' : 'Lot Type'}
            </label>
            <AppSelect
              value={lotType}
              onValueChange={setLotType}
              options={[
                { value: 'incoming', label: t.lotType.incoming },
                { value: 'subcontract', label: t.lotType.subcontract },
                { value: 'wip', label: t.lotType.wip },
                { value: 'finished', label: t.lotType.finished },
                { value: 'rework', label: t.lotType.rework },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '物料编码 *' : 'Item Code *'}
            </label>
            <input
              type="text"
              value={itemCode}
              onChange={(e) => setItemCode(e.target.value)}
              placeholder="MAT-AL6061"
              className="trace-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '物料名称 *' : 'Item Name *'}
            </label>
            <input
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder={locale === 'zh' ? '6061-T6 铝合金型材' : '6061-T6 Aluminum Profile'}
              className="trace-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '数量 *' : 'Quantity *'}
            </label>
            <input
              type="number"
              step="any"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="trace-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '单位 *' : 'UOM *'}
            </label>
            <input
              type="text"
              value={uom}
              onChange={(e) => setUom(e.target.value)}
              placeholder="kg / pcs / 台"
              className="trace-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '精度 (小数位)' : 'Precision'}
            </label>
            <AppSelect
              value={precision}
              onValueChange={setPrecision}
              options={[
                { value: '0', label: '0 (整数)' },
                { value: '2', label: '2 (0.01)' },
                { value: '3', label: '3 (0.001)' },
                { value: '4', label: '4 (0.0001)' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '供应商 / 外协厂' : 'Supplier / Vendor'}
            </label>
            <input
              type="text"
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder={locale === 'zh' ? '华东铝业集团 / 苏州精铣' : 'Supplier name'}
              className="trace-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '工厂' : 'Factory'}
            </label>
            <input
              type="text"
              value={factoryName}
              onChange={(e) => setFactoryName(e.target.value)}
              className="trace-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '制造日期' : 'Mfg Date'}
            </label>
            <input
              type="date"
              value={mfgDate}
              onChange={(e) => setMfgDate(e.target.value)}
              className="trace-input"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '规格型号' : 'Specification'}
          </label>
          <input
            type="text"
            value={spec}
            onChange={(e) => setSpec(e.target.value)}
            className="trace-input"
          />
        </div>

        <div className="border-t border-[var(--separator)] pt-3">
          <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
            {locale === 'zh' ? '跨系统来源凭证（用于去重与冲突检测）' : 'Source Contract Reference'}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-3)]">
                {locale === 'zh' ? '来源系统' : 'Source System'}
              </label>
              <AppSelect
                value={sourceSystem}
                onValueChange={setSourceSystem}
                options={[
                  { value: 'inventory', label: 'inventory' },
                  { value: 'shopfloor', label: 'shopfloor' },
                  { value: 'subcontract', label: 'subcontract' },
                  { value: 'returns', label: 'returns' },
                  { value: 'manual', label: 'manual' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-3)]">
                {locale === 'zh' ? '外部凭证号' : 'External ID'}
              </label>
              <input
                type="text"
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                placeholder="GRN-260501-01"
                className="trace-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-3)]">
                {locale === 'zh' ? '来源版本' : 'Version'}
              </label>
              <input
                type="text"
                value={sourceVersion}
                onChange={(e) => setSourceVersion(e.target.value)}
                className="trace-input"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '数据不完整备注（留空表示凭证完整）' : 'Incomplete Reason (optional)'}
          </label>
          <input
            type="text"
            value={incompleteReason}
            onChange={(e) => setIncompleteReason(e.target.value)}
            placeholder={locale === 'zh' ? '如缺少质检单或上游批次号将自动标黄' : 'Leave blank if complete'}
            className="trace-input"
          />
        </div>
      </div>
    </RightDrawer>
  )
}
