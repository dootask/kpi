import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CarFront,
  ClipboardPlus,
  Edit3,
  Gauge,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  AlertBadge,
  FuelTypeTag,
  VehicleStatusBadge,
} from '@/components/FleetBadges'
import {
  createVehicleApi,
  deleteVehicleApi,
  updateVehicleApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatKm } from '@/lib/domain'
import {
  confirmAction,
  openDooTaskAddTask,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  FuelType,
  Vehicle,
  VehicleStatus,
  VehicleType,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export interface VehiclesViewProps {
  vehicles: Array<Vehicle>
  isAdmin: boolean
  focusVehicleId?: string | null
  onFocusConsumed?: () => void
  onChanged: () => void
  onBookVehicle: (vehicleId: string) => void
}

export function VehiclesView({
  vehicles,
  isAdmin,
  focusVehicleId = null,
  onFocusConsumed,
  onChanged,
  onBookVehicle,
}: VehiclesViewProps) {
  const { t } = useLocale()
  const [statusFilter, setStatusFilter] = useState('all')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Vehicle | null>(null)
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map())

  useEffect(() => {
    if (!focusVehicleId || vehicles.length === 0) return
    if (!vehicles.some((v) => v.id === focusVehicleId)) return
    setStatusFilter('all')
    setHighlightedId(focusVehicleId)
    const raf = window.requestAnimationFrame(() => {
      cardRefs.current.get(focusVehicleId)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    })
    const timer = window.setTimeout(() => {
      setHighlightedId((cur) => (cur === focusVehicleId ? null : cur))
      onFocusConsumed?.()
    }, 4000)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(timer)
    }
  }, [focusVehicleId, vehicles, onFocusConsumed])

  const filtered = vehicles.filter((v) => {
    if (statusFilter === 'alert') return v.hasAlert
    if (statusFilter !== 'all') return v.status === statusFilter
    return true
  })

  async function handleCreateComplianceTask(v: Vehicle) {
    const lines = [
      `车辆：${v.plateNo}（${v.brand} ${v.model}）`,
      `当前总里程：${v.currentOdometer} km`,
      v.compulsoryInsuranceDue ? `交强险到期日：${v.compulsoryInsuranceDue}` : '',
      v.commercialInsuranceDue ? `商业险到期日：${v.commercialInsuranceDue}` : '',
      v.inspectionDueDate ? `年检到期日：${v.inspectionDueDate}` : '',
      v.nextMaintenanceDate ? `下次保养日期：${v.nextMaintenanceDate}` : '',
      v.nextMaintenanceKm > 0 ? `下次保养里程阈值：${v.nextMaintenanceKm} km` : '',
      '',
      '当前预警事项：',
      ...(v.alerts.length > 0
        ? v.alerts.map((a) => `- ${a.message}`)
        : ['- 常规车辆年检/保养计划跟进']),
    ].filter(Boolean)

    const res = await openDooTaskAddTask({
      name: `[车务待办] ${v.plateNo} 证照续保/年检/保养处理`,
      content: lines.join('\n'),
    })
    if (res === 'unsupported') {
      await showToast('info', '请在工作台内使用一键创建年检/保养任务')
    }
  }

  async function handleDelete(v: Vehicle) {
    const ok = await confirmAction({
      title: '删除车辆档案',
      content: `确定删除车辆 ${v.plateNo}（${v.brand} ${v.model}）及其历史台账吗？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteVehicleApi(v.id)
      onChanged()
      await showToast('success', '车辆档案已删除')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={[
              { value: 'all', label: `${t('statusAll')} (${vehicles.length})` },
              { value: 'available', label: t('veh_available') },
              { value: 'in_use', label: t('veh_in_use') },
              { value: 'maintenance', label: t('veh_maintenance') },
              { value: 'retired', label: t('veh_retired') },
              { value: 'alert', label: '仅看预警车辆' },
            ]}
          />
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              setEditing(null)
              setModalOpen(true)
            }}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground transition fl-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('addVehicle')}
          </button>
        )}
      </div>

      {/* Vehicle Cards Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-xs text-[var(--text-3)]">
          {t('noVehicles')}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((v) => {
            const kmProgress =
              v.nextMaintenanceKm > 0
                ? Math.min(100, Math.round((v.currentOdometer / v.nextMaintenanceKm) * 100))
                : 0
            const kmNear =
              v.nextMaintenanceKm > 0 && v.nextMaintenanceKm - v.currentOdometer <= 1000

            return (
              <div
                key={v.id}
                ref={(el) => {
                  if (el) cardRefs.current.set(v.id, el)
                  else cardRefs.current.delete(v.id)
                }}
                className={`flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 fl-card-hover ${
                  highlightedId === v.id
                    ? 'ring-2 ring-inset ring-[var(--brand)]'
                    : v.hasAlert
                      ? 'ring-1 ring-inset ring-[var(--danger)]/45'
                      : ''
                }`}
              >
                <div className="space-y-3">
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                        <CarFront className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[15px] font-bold tracking-tight text-[var(--text)]">
                            {v.plateNo}
                          </span>
                          <VehicleStatusBadge status={v.status} />
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                          {v.brand} {v.model} · {t(`vtype_${v.vehicleType}`)} ·{' '}
                          {v.seats}
                          {t('seatsUnit')}
                        </div>
                      </div>
                    </div>
                    <FuelTypeTag fuel={v.fuelType} />
                  </div>

                  {/* Odometer & Maintenance Threshold Bar */}
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1 text-[var(--text-2)]">
                        <Gauge className="h-3.5 w-3.5 text-[var(--text-3)]" />
                        当前总里程
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--text)]">
                        {formatKm(v.currentOdometer)}
                      </span>
                    </div>
                    {v.nextMaintenanceKm > 0 && (
                      <div className="mt-2">
                        <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-3)] tabular-nums">
                          <span>下次保养阈值</span>
                          <span className={kmNear ? 'font-semibold text-[var(--danger-text)]' : ''}>
                            {formatKm(v.nextMaintenanceKm)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className={`h-full rounded-full ${
                              v.currentOdometer >= v.nextMaintenanceKm
                                ? 'bg-[var(--danger)]'
                                : kmNear
                                  ? 'bg-[var(--warning)]'
                                  : 'bg-[var(--brand)]'
                            }`}
                            style={{ width: `${kmProgress}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Compliance Dates */}
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1.5">
                      <div className="text-[var(--text-3)]">年检到期</div>
                      <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                        {v.inspectionDueDate || '未设置'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1.5">
                      <div className="text-[var(--text-3)]">交强险到期</div>
                      <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                        {v.compulsoryInsuranceDue || '未设置'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1.5">
                      <div className="text-[var(--text-3)]">商业险到期</div>
                      <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                        {v.commercialInsuranceDue || '未设置'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1.5">
                      <div className="text-[var(--text-3)]">下次保养日期</div>
                      <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                        {v.nextMaintenanceDate || '未设置'}
                      </div>
                    </div>
                  </div>

                  {/* Alerts Box */}
                  {v.alerts.length > 0 ? (
                    <div className="space-y-1 rounded-xl bg-[var(--danger-soft)] p-2.5">
                      {v.alerts.map((a, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-1.5 text-[11px] text-[var(--danger-text)]"
                        >
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{a.message}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--primary-text)]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>保险、年检与保养均正常</span>
                    </div>
                  )}

                  {v.notes && (
                    <p className="line-clamp-2 text-[11px] text-[var(--text-3)]">
                      {v.notes}
                    </p>
                  )}
                </div>

                {/* Footer Actions */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {v.status !== 'maintenance' && v.status !== 'retired' && (
                      <button
                        type="button"
                        onClick={() => onBookVehicle(v.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        预约用车
                      </button>
                    )}
                    {v.hasAlert && (
                      <button
                        type="button"
                        onClick={() => handleCreateComplianceTask(v)}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] transition hover:opacity-90"
                      >
                        <ClipboardPlus className="h-3.5 w-3.5" />
                        {t('createTask')}
                      </button>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(v)
                          setModalOpen(true)
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-2)] transition fl-hover-fill hover:text-[var(--text)]"
                        title={t('editVehicle')}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(v)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-3)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        title={t('deleteVehicle')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <VehicleFormModal
        open={modalOpen}
        editing={editing}
        onClose={() => setModalOpen(false)}
        onSaved={onChanged}
      />
    </div>
  )
}

function VehicleFormModal({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean
  editing: Vehicle | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const frozenEditingRef = useRef<Vehicle | null>(editing)
  if (open) frozenEditingRef.current = editing
  const activeEditing = open ? editing : frozenEditingRef.current

  const [plateNo, setPlateNo] = useState('')
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')
  const [vehicleType, setVehicleType] = useState<VehicleType>('sedan')
  const [fuelType, setFuelType] = useState<FuelType>('petrol')
  const [seats, setSeats] = useState('5')
  const [color, setColor] = useState('')
  const [vin, setVin] = useState('')
  const [odometer, setOdometer] = useState('0')
  const [inspectionDue, setInspectionDue] = useState('')
  const [compulsoryDue, setCompulsoryDue] = useState('')
  const [commercialDue, setCommercialDue] = useState('')
  const [maintDate, setMaintDate] = useState('')
  const [maintKm, setMaintKm] = useState('0')
  const [status, setStatus] = useState<VehicleStatus>('available')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  // Sync form when modal opens
  const [lastKey, setLastKey] = useState('')
  const formKey = open ? (editing?.id ?? '__new__') : ''
  if (open && formKey !== lastKey) {
    setLastKey(formKey)
    setPlateNo(editing?.plateNo ?? '')
    setBrand(editing?.brand ?? '')
    setModel(editing?.model ?? '')
    setVehicleType(editing?.vehicleType ?? 'sedan')
    setFuelType(editing?.fuelType ?? 'petrol')
    setSeats(String(editing?.seats ?? 5))
    setColor(editing?.color ?? '')
    setVin(editing?.vin ?? '')
    setOdometer(String(editing?.currentOdometer ?? 0))
    setInspectionDue(editing?.inspectionDueDate ?? '')
    setCompulsoryDue(editing?.compulsoryInsuranceDue ?? '')
    setCommercialDue(editing?.commercialInsuranceDue ?? '')
    setMaintDate(editing?.nextMaintenanceDate ?? '')
    setMaintKm(String(editing?.nextMaintenanceKm ?? 0))
    setStatus(editing?.status ?? 'available')
    setNotes(editing?.notes ?? '')
  } else if (!open && lastKey !== '') {
    setLastKey('')
  }

  if (!rendered) return null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!plateNo.trim() || !brand.trim()) {
      await showToast('warning', '请填写车牌号与车辆品牌')
      return
    }
    setSaving(true)
    const payload = {
      plateNo: plateNo.trim(),
      brand: brand.trim(),
      model: model.trim(),
      vehicleType,
      fuelType,
      seats: Math.max(1, Number(seats) || 5),
      color: color.trim(),
      vin: vin.trim(),
      currentOdometer: Math.max(0, Number(odometer) || 0),
      inspectionDueDate: inspectionDue,
      compulsoryInsuranceDue: compulsoryDue,
      commercialInsuranceDue: commercialDue,
      nextMaintenanceDate: maintDate,
      nextMaintenanceKm: Math.max(0, Number(maintKm) || 0),
      status,
      notes: notes.trim(),
    }
    try {
      if (editing) {
        await updateVehicleApi(editing.id, payload)
        await showToast('success', '车辆档案已更新')
      } else {
        await createVehicleApi(payload)
        await showToast('success', '车辆档案已创建')
      }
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
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      data-state={state}
    >
      <div
        className="fl-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <form
        onSubmit={handleSubmit}
        data-state={state}
        className="fl-drawer-panel relative z-10 flex h-full w-full max-w-xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="fl-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition fl-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {activeEditing ? t('editVehicle') : t('addVehicle')}
          </h3>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 md:px-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                车牌号 *
              </label>
              <input
                type="text"
                value={plateNo}
                onChange={(e) => setPlateNo(e.target.value)}
                placeholder="京A·88901"
                required
                className="fl-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                品牌 *
              </label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="如：别克"
                required
                className="fl-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                车型
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="如：GL8 陆尊"
                className="fl-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                类型
              </label>
              <AppSelect
                value={vehicleType}
                onValueChange={(v) => setVehicleType(v as VehicleType)}
                options={[
                  { value: 'mpv', label: t('vtype_mpv') },
                  { value: 'sedan', label: t('vtype_sedan') },
                  { value: 'suv', label: t('vtype_suv') },
                  { value: 'van', label: t('vtype_van') },
                  { value: 'other', label: t('vtype_other') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                能源类型
              </label>
              <AppSelect
                value={fuelType}
                onValueChange={(v) => setFuelType(v as FuelType)}
                options={[
                  { value: 'petrol', label: t('fuel_petrol') },
                  { value: 'ev', label: t('fuel_ev') },
                  { value: 'hybrid', label: t('fuel_hybrid') },
                  { value: 'diesel', label: t('fuel_diesel') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                座位数
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={seats}
                onChange={(e) => setSeats(e.target.value)}
                className="fl-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                车辆状态
              </label>
              <AppSelect
                value={status}
                onValueChange={(v) => setStatus(v as VehicleStatus)}
                options={[
                  { value: 'available', label: t('veh_available') },
                  { value: 'in_use', label: t('veh_in_use') },
                  { value: 'maintenance', label: t('veh_maintenance') },
                  { value: 'retired', label: t('veh_retired') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                当前里程 (km)
              </label>
              <input
                type="number"
                min={0}
                value={odometer}
                onChange={(e) => setOdometer(e.target.value)}
                className="fl-input tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                下次保养阈值 (km)
              </label>
              <input
                type="number"
                min={0}
                value={maintKm}
                onChange={(e) => setMaintKm(e.target.value)}
                className="fl-input tabular-nums"
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                车身颜色
              </label>
              <input
                type="text"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="珍珠白"
                className="fl-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                年检到期日
              </label>
              <input
                type="date"
                value={inspectionDue}
                onChange={(e) => setInspectionDue(e.target.value)}
                className="fl-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                下次保养日期
              </label>
              <input
                type="date"
                value={maintDate}
                onChange={(e) => setMaintDate(e.target.value)}
                className="fl-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                交强险到期日
              </label>
              <input
                type="date"
                value={compulsoryDue}
                onChange={(e) => setCompulsoryDue(e.target.value)}
                className="fl-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                商业险到期日
              </label>
              <input
                type="date"
                value={commercialDue}
                onChange={(e) => setCommercialDue(e.target.value)}
                className="fl-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              车架号 (VIN)
            </label>
            <input
              type="text"
              value={vin}
              onChange={(e) => setVin(e.target.value)}
              placeholder="可选，17 位车架号"
              className="fl-input font-mono"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              备注
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="停放车位、油卡编号、使用说明等"
              className="fl-textarea min-h-[60px]"
            />
          </div>

        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(16px+var(--safe-area-bottom))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-primary px-5 text-xs font-medium text-primary-foreground transition fl-hover-primary disabled:opacity-50"
          >
            {saving ? '保存中...' : t('save')}
          </button>
        </div>
      </form>
    </div>
  )
}

export { AlertBadge }
