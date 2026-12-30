import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Instrument } from '@/lib/types'

interface Props {
  open: boolean
  onClose: () => void
  onCreated: (inst: Instrument) => void
}

const INITIAL_FORM = {
  code: '',
  name: '',
  instrumentType: 'caliper',
  model: '',
  serialNo: '',
  manufacturer: '',
  department: '精密机加部',
  location: '深圳一厂 · 精密机加二车间',
  ownerName: '',
  criticality: 'major',
  calibrationMode: 'external',
  cycleDays: '365',
  cycleUsageLimit: '0',
  nextDueDate: '',
  rangeDisplay: '0–150 mm',
  unit: 'mm',
  resolution: '0.01',
  accuracyClass: '1级',
  tolerancePlus: '0.03',
  roundingMode: 'half_up',
  conversionUnit: 'um',
  conversionFactor: '1000',
}

export default function CreateInstrumentDrawer({
  open,
  onClose,
  onCreated,
}: Props) {
  const { locale } = useI18n()
  const zh = locale === 'zh'
  const [form, setForm] = useState(INITIAL_FORM)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) {
      const t = window.setTimeout(() => setForm(INITIAL_FORM), 220)
      return () => window.clearTimeout(t)
    }
  }, [open])

  const setField = (k: keyof typeof INITIAL_FORM, v: string) =>
    setForm((prev) => ({ ...prev, [k]: v }))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.code.trim() || !form.name.trim()) {
      void showToast(
        'warning',
        zh ? '请填写设备编号和设备名称' : 'Code and name are required',
      )
      return
    }
    setSaving(true)
    try {
      const res = await api.createInstrument({
        code: form.code.trim(),
        name: form.name.trim(),
        instrumentType: form.instrumentType,
        model: form.model.trim(),
        serialNo: form.serialNo.trim(),
        manufacturer: form.manufacturer.trim(),
        department: form.department.trim(),
        location: form.location.trim(),
        ownerName: form.ownerName.trim(),
        criticality: form.criticality,
        calibrationMode: form.calibrationMode,
        cycleDays: Number(form.cycleDays) || 365,
        cycleUsageLimit: Number(form.cycleUsageLimit) || 0,
        nextDueDate: form.nextDueDate.trim(),
        rangeDisplay: form.rangeDisplay.trim(),
        unit: form.unit.trim() || 'mm',
        resolution: form.resolution.trim() || '0.01',
        accuracyClass: form.accuracyClass.trim(),
        tolerancePlus: form.tolerancePlus.trim() || '0.03',
        roundingMode: form.roundingMode,
        conversionUnit: form.conversionUnit.trim(),
        conversionFactor: form.conversionFactor.trim() || '1',
      })
      void showToast(
        'success',
        zh
          ? `已建档设备 ${res.instrument.code}`
          : `Created ${res.instrument.code}`,
      )
      onCreated(res.instrument)
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={zh ? '新增量检具设备' : 'Register Measuring Instrument'}
      subtitle={
        zh
          ? '建立设备台账、计量规格与初始校准计划'
          : 'Create asset record, metrology specs, and calibration schedule'
      }
      widthClass="md:max-w-[600px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {zh ? '取消' : 'Cancel'}
          </button>
          <button
            type="submit"
            form="create-instrument-form"
            disabled={saving}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors cal-hover-primary disabled:opacity-60"
          >
            {saving
              ? zh
                ? '提交中…'
                : 'Saving...'
              : zh
                ? '确认建档'
                : 'Register'}
          </button>
        </div>
      }
    >
      <form
        id="create-instrument-form"
        onSubmit={handleSubmit}
        className="space-y-5"
      >
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            {zh ? '基础台账' : 'Asset Identity'}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '设备编号 *' : 'Instrument Code *'}
              </span>
              <input
                className="cal-input"
                placeholder="CAL-SZ-0301"
                value={form.code}
                onChange={(e) => setField('code', e.target.value)}
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '设备名称 *' : 'Instrument Name *'}
              </span>
              <input
                className="cal-input"
                placeholder={zh ? '如：数显游标卡尺' : 'Digital Vernier Caliper'}
                value={form.name}
                onChange={(e) => setField('name', e.target.value)}
                required
              />
            </label>
            <div className="space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '设备类型' : 'Type'}
              </span>
              <AppSelect
                value={form.instrumentType}
                onValueChange={(v) => setField('instrumentType', v)}
                options={[
                  { value: 'caliper', label: zh ? '游标卡尺' : 'Vernier Caliper' },
                  { value: 'micrometer', label: zh ? '千分尺' : 'Micrometer' },
                  { value: 'torque_wrench', label: zh ? '扭矩扳手' : 'Torque Wrench' },
                  { value: 'gauge_block', label: zh ? '标准量块' : 'Gauge Block' },
                  { value: 'multimeter', label: zh ? '数字万用表' : 'Multimeter' },
                  { value: 'scale', label: zh ? '电子天平' : 'Precision Scale' },
                  { value: 'thermometer', label: zh ? '红外测温仪' : 'IR Thermometer' },
                  { value: 'cmm', label: zh ? '三坐标' : 'CMM' },
                  { value: 'other', label: zh ? '其他量检具' : 'Other' },
                ]}
              />
            </div>
            <div className="space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '关键度' : 'Criticality'}
              </span>
              <AppSelect
                value={form.criticality}
                onValueChange={(v) => setField('criticality', v)}
                options={[
                  { value: 'critical', label: zh ? '关键 (A级)' : 'Critical' },
                  { value: 'major', label: zh ? '重要 (B级)' : 'Major' },
                  { value: 'general', label: zh ? '一般 (C级)' : 'General' },
                ]}
              />
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '型号规格' : 'Model'}
              </span>
              <input
                className="cal-input"
                placeholder="CD-15APX"
                value={form.model}
                onChange={(e) => setField('model', e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '出厂序列号' : 'Serial No.'}
              </span>
              <input
                className="cal-input"
                placeholder="SN-2026-001"
                value={form.serialNo}
                onChange={(e) => setField('serialNo', e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '所属部门' : 'Department'}
              </span>
              <input
                className="cal-input"
                value={form.department}
                onChange={(e) => setField('department', e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '责任人' : 'Owner'}
              </span>
              <input
                className="cal-input"
                placeholder={zh ? '如：周工' : 'Owner name'}
                value={form.ownerName}
                onChange={(e) => setField('ownerName', e.target.value)}
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {zh ? '使用/存放位置' : 'Location'}
            </span>
            <input
              className="cal-input"
              value={form.location}
              onChange={(e) => setField('location', e.target.value)}
            />
          </label>
        </section>

        <div className="border-t border-[var(--separator)]" />

        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            {zh ? '计量规格与单位换算' : 'Metrology Specs & Unit Conversion'}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '量程' : 'Range'}
              </span>
              <input
                className="cal-input"
                value={form.rangeDisplay}
                onChange={(e) => setField('rangeDisplay', e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '单位' : 'Unit'}
              </span>
              <input
                className="cal-input"
                value={form.unit}
                onChange={(e) => setField('unit', e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '分辨率' : 'Resolution'}
              </span>
              <input
                className="cal-input"
                value={form.resolution}
                onChange={(e) => setField('resolution', e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '精度等级' : 'Accuracy Class'}
              </span>
              <input
                className="cal-input"
                value={form.accuracyClass}
                onChange={(e) => setField('accuracyClass', e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '最大允差 (±)' : 'Max Tolerance (±)'}
              </span>
              <input
                className="cal-input"
                value={form.tolerancePlus}
                onChange={(e) => setField('tolerancePlus', e.target.value)}
              />
            </label>
            <div className="space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '舍入规则' : 'Rounding'}
              </span>
              <AppSelect
                value={form.roundingMode}
                onValueChange={(v) => setField('roundingMode', v)}
                options={[
                  { value: 'half_up', label: zh ? '四舍五入 (half_up)' : 'Half Up' },
                  { value: 'half_even', label: zh ? '银行家舍入 (half_even)' : 'Half Even' },
                ]}
              />
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '换算目标单位' : 'Conversion Unit'}
              </span>
              <input
                className="cal-input"
                placeholder="um"
                value={form.conversionUnit}
                onChange={(e) => setField('conversionUnit', e.target.value)}
              />
            </label>
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '换算系数' : 'Conversion Factor'}
              </span>
              <input
                className="cal-input"
                placeholder="1000"
                value={form.conversionFactor}
                onChange={(e) => setField('conversionFactor', e.target.value)}
              />
            </label>
          </div>
        </section>

        <div className="border-t border-[var(--separator)]" />

        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            {zh ? '校准计划' : 'Calibration Schedule'}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '校准方式' : 'Mode'}
              </span>
              <AppSelect
                value={form.calibrationMode}
                onValueChange={(v) => setField('calibrationMode', v)}
                options={[
                  { value: 'external', label: zh ? '外送校准' : 'External Lab' },
                  { value: 'internal', label: zh ? '内部校准' : 'Internal' },
                ]}
              />
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '校准周期（天）' : 'Cycle (days)'}
              </span>
              <input
                type="number"
                min={1}
                className="cal-input"
                value={form.cycleDays}
                onChange={(e) => setField('cycleDays', e.target.value)}
              />
            </label>
            <label className="block min-w-0 space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '下次到期日' : 'Next Due Date'}
              </span>
              <input
                type="date"
                className="cal-input"
                value={form.nextDueDate}
                onChange={(e) => setField('nextDueDate', e.target.value)}
              />
            </label>
          </div>
        </section>
      </form>
    </DrawerShell>
  )
}
