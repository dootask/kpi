import { useState } from 'react'
import { UserCheck, Zap } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { RightDrawer } from '@/components/RightDrawer'
import { api } from '@/lib/api'
import { pickSingleUser, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Severity, SourceType } from '@/lib/types'

interface Props {
  open: boolean
  onClose: () => void
  onCreated: (caseId: string) => void
}

export default function CaseCreateDrawer({ open, onClose, onCreated }: Props) {
  const { t, locale } = useI18n()
  const [title, setTitle] = useState('')
  const [severity, setSeverity] = useState<Severity>('S2')
  const [sourceType, setSourceType] = useState<SourceType>('inspect')
  const [productCode, setProductCode] = useState('')
  const [productName, setProductName] = useState('')
  const [lotNo, setLotNo] = useState('')
  const [factoryName, setFactoryName] = useState('深圳一厂')
  const [locationFound, setLocationFound] = useState('')
  const [supplierName, setSupplierName] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [defectQty, setDefectQty] = useState('1')
  const [unit, setUnit] = useState('件')
  const [containmentScope, setContainmentScope] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [ownerId, setOwnerId] = useState<number>(0)
  const [ownerName, setOwnerName] = useState('')
  const [urgentFastTrack, setUrgentFastTrack] = useState(false)
  const [description, setDescription] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handlePickOwner = async () => {
    const picked = await pickSingleUser(ownerId)
    if (picked) {
      setOwnerId(picked.id)
      setOwnerName(picked.nickname)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写问题标题' : 'Title is required')
      return
    }
    setSubmitting(true)
    try {
      const res = await api.createCase({
        title: title.trim(),
        severity,
        source_type: sourceType,
        product_code: productCode.trim(),
        product_name: productName.trim(),
        lot_no: lotNo.trim(),
        factory_name: factoryName.trim(),
        location_found: locationFound.trim(),
        supplier_name: supplierName.trim(),
        customer_name: customerName.trim(),
        defect_qty: Math.max(0, Number(defectQty) || 0),
        unit: unit.trim() || '件',
        containment_scope: containmentScope.trim(),
        due_date: dueDate,
        owner_id: ownerId,
        owner_name: ownerName.trim(),
        urgent_fast_track: urgentFastTrack,
        description: description.trim(),
      })
      const dupCount = res.duplicate_suggestions?.length ?? 0
      const msg =
        dupCount > 0
          ? locale === 'zh'
            ? `已创建 ${res.case.case_no}，检测到 ${dupCount} 条疑似重复建议（未自动合并）`
            : `Created ${res.case.case_no} with ${dupCount} duplicate suggestion(s)`
          : locale === 'zh'
            ? `已创建质量问题单 ${res.case.case_no}`
            : `Created quality case ${res.case.case_no}`
      await showToast('success', msg)
      setTitle('')
      setDescription('')
      setContainmentScope('')
      onClose()
      onCreated(res.case.id)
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
      title={locale === 'zh' ? '登记质量问题单' : 'Register Quality Case'}
      subtitle={
        locale === 'zh'
          ? 'S1/S2 严重度将自动生成遏制隔离任务并检测疑似重复批次'
          : 'S1/S2 auto-creates containment tasks and checks duplicate lots'
      }
      widthClass="md:w-[580px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            form="qms-create-case-form"
            disabled={submitting}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-50"
          >
            {submitting ? t.app.loading : t.detail.submit}
          </button>
        </div>
      }
    >
      <form id="qms-create-case-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '问题标题 *' : 'Issue Title *'}
          </label>
          <input
            className="qms-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              locale === 'zh'
                ? '例：来料 M3 螺钉扭矩不足导致机臂松动'
                : 'e.g. Incoming M3 screw torque out of specification'
            }
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t.table.severity}
            </label>
            <AppSelect
              value={severity}
              onValueChange={(v) => setSeverity(v as Severity)}
              options={[
                { value: 'S1', label: t.severity.S1 },
                { value: 'S2', label: t.severity.S2 },
                { value: 'S3', label: t.severity.S3 },
                { value: 'S4', label: t.severity.S4 },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t.table.source}
            </label>
            <AppSelect
              value={sourceType}
              onValueChange={(v) => setSourceType(v as SourceType)}
              options={[
                { value: 'inspect', label: t.source.inspect },
                { value: 'complaint', label: t.source.complaint },
                { value: 'supplier', label: t.source.supplier },
                { value: 'audit', label: t.source.audit },
                { value: 'manual', label: t.source.manual },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '产品编码' : 'Product Code'}
            </label>
            <input
              className="qms-input"
              value={productCode}
              onChange={(e) => setProductCode(e.target.value)}
              placeholder="P-DRONE-01"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '批次号' : 'Lot Number'}
            </label>
            <input
              className="qms-input"
              value={lotNo}
              onChange={(e) => setLotNo(e.target.value)}
              placeholder="LOT-SZ-260412"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '产品名称' : 'Product Name'}
            </label>
            <input
              className="qms-input"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder={locale === 'zh' ? '工业巡检无人机机架' : 'Drone Frame'}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '工厂 / 发现地点' : 'Factory / Location'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input
                className="qms-input"
                value={factoryName}
                onChange={(e) => setFactoryName(e.target.value)}
                placeholder="深圳一厂"
              />
              <input
                className="qms-input"
                value={locationFound}
                onChange={(e) => setLocationFound(e.target.value)}
                placeholder={locale === 'zh' ? '总装二线' : 'Line 2'}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '供应商' : 'Supplier'}
            </label>
            <input
              className="qms-input"
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder={locale === 'zh' ? '关联供应商名称（可选）' : 'Supplier name'}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '涉及客户（外发脱敏）' : 'Customer (masked externally)'}
            </label>
            <input
              className="qms-input"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={locale === 'zh' ? '客诉时填写（可选）' : 'Customer name'}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '不良/隔离数量' : 'Defect Qty'}
            </label>
            <input
              type="number"
              min={0}
              className="qms-input tabular-nums"
              value={defectQty}
              onChange={(e) => setDefectQty(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '单位' : 'Unit'}
            </label>
            <input
              className="qms-input"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          </div>
          <div className="col-span-2 min-w-0 sm:col-span-1">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t.table.dueDate}
            </label>
            <input
              type="date"
              className="qms-input"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t.table.owner}
            </label>
            <div className="flex items-center gap-2">
              <input
                className="qms-input flex-1"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder={locale === 'zh' ? '默认当前成员或点击选择' : 'Default: current user'}
              />
              <button
                type="button"
                onClick={handlePickOwner}
                className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] whitespace-nowrap"
              >
                <UserCheck className="h-3.5 w-3.5" />
                {t.common.pickUser}
              </button>
            </div>
          </div>
          <div className="flex items-end">
            <label className="flex h-8 pointer-coarse:h-10 w-full cursor-pointer items-center gap-2 rounded-lg bg-[var(--fill-subtle)] px-3 text-xs text-[var(--text)] select-none">
              <input
                type="checkbox"
                checked={urgentFastTrack}
                onChange={(e) => setUrgentFastTrack(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              <Zap className="h-3.5 w-3.5 text-[var(--warning-text)] shrink-0" />
              <span className="truncate">
                {locale === 'zh' ? '紧急先遏制后补证据通道' : 'Urgent contain-first fast track'}
              </span>
            </label>
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '遏制范围对象' : 'Containment Scope Object'}
          </label>
          <input
            className="qms-input"
            value={containmentScope}
            onChange={(e) => setContainmentScope(e.target.value)}
            placeholder={
              locale === 'zh'
                ? '例：批次 LOT-SZ-260412 深圳一厂总装线与线边仓'
                : 'e.g. Lot LOT-SZ-260412 Assembly Line 2 & WIP'
            }
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '详细现象与检验引用' : 'Description & Evidence Context'}
          </label>
          <textarea
            rows={3}
            className="qms-textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={
              locale === 'zh'
                ? '描述缺陷现象、抽检实测读数或客户反馈场景…'
                : 'Describe defect observations, measurements, or customer report…'
            }
          />
        </div>
      </form>
    </RightDrawer>
  )
}
