import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ApiError, createTripApi, fetchProjects } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { parseDatetimeLocalValue, toDatetimeLocalValue } from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { DooTaskProjectLite, Vehicle } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export interface TripFormInitial {
  vehicleId?: string
  startAt?: number
  endAt?: number
}

export interface TripFormModalProps {
  open: boolean
  vehicles: Array<Vehicle>
  initial: TripFormInitial | null
  onClose: () => void
  onCreated: () => void
}

export function TripFormModal({
  open,
  vehicles,
  initial,
  onClose,
  onCreated,
}: TripFormModalProps) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const bookableVehicles = vehicles.filter(
    (v) => v.status !== 'maintenance' && v.status !== 'retired',
  )

  const [vehicleId, setVehicleId] = useState('')
  const [startStr, setStartStr] = useState('')
  const [endStr, setEndStr] = useState('')
  const [origin, setOrigin] = useState('公司总部')
  const [destination, setDestination] = useState('')
  const [purpose, setPurpose] = useState('')
  const [department, setDepartment] = useState('')
  const [passengers, setPassengers] = useState('2')
  const [needDriver, setNeedDriver] = useState(false)
  const [driverName, setDriverName] = useState('')
  const [projectId, setProjectId] = useState('')
  const [projects, setProjects] = useState<Array<DooTaskProjectLite>>([])
  const [submitting, setSubmitting] = useState(false)
  const [conflictError, setConflictError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setConflictError(null)
    const now = new Date()
    now.setMinutes(0, 0, 0)
    const defStart = initial?.startAt ?? now.getTime() + 3_600_000
    const defEnd = initial?.endAt ?? defStart + 3 * 3_600_000
    const firstAvail =
      initial?.vehicleId ||
      bookableVehicles[0]?.id ||
      vehicles[0]?.id ||
      ''
    setVehicleId(firstAvail)
    setStartStr(toDatetimeLocalValue(defStart))
    setEndStr(toDatetimeLocalValue(defEnd))
    setOrigin('公司总部')
    setDestination('')
    setPurpose('')
    setDepartment('')
    setPassengers('2')
    setNeedDriver(false)
    setDriverName('')
    setProjectId('')

    void fetchProjects()
      .then((list) => setProjects(list))
      .catch(() => {})
  }, [open, initial])

  if (!rendered) return null

  const vehicleOptions = vehicles.map((v) => ({
    value: v.id,
    label:
      v.status === 'maintenance' || v.status === 'retired'
        ? `${v.plateNo} · ${v.brand} ${v.model} (${t(`veh_${v.status}`)})`
        : `${v.plateNo} · ${v.brand} ${v.model} (${v.seats}${t('seatsUnit')})`,
  }))

  const projectOptions = [
    { value: '', label: '不关联项目' },
    ...projects.map((p) => ({ value: String(p.id), label: p.name })),
  ]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setConflictError(null)
    const startAt = parseDatetimeLocalValue(startStr)
    const endAt = parseDatetimeLocalValue(endStr)
    if (!vehicleId) {
      await showToast('warning', '请选择车辆')
      return
    }
    if (!startAt || !endAt || endAt <= startAt) {
      await showToast('warning', '还车时间必须晚于出车时间')
      return
    }
    if (!origin.trim() || !destination.trim() || !purpose.trim()) {
      await showToast('warning', '请填写出发地、目的地和用车事由')
      return
    }

    const pickedProject = projects.find((p) => String(p.id) === projectId)
    setSubmitting(true)
    try {
      await createTripApi({
        vehicleId,
        startAt,
        endAt,
        origin: origin.trim(),
        destination: destination.trim(),
        purpose: purpose.trim(),
        department: department.trim(),
        passengers: Math.max(1, Number(passengers) || 1),
        needDriver,
        driverName: driverName.trim(),
        projectId: pickedProject ? pickedProject.id : 0,
        projectName: pickedProject ? pickedProject.name : '',
      })
      await showToast('success', '用车申请已提交，等待车队管理员审批')
      onCreated()
      onClose()
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'VEHICLE_CONFLICT' || err.code === 'VEHICLE_UNAVAILABLE')
      ) {
        setConflictError(err.message)
      }
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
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
        className="fl-drawer-panel relative z-10 flex h-full w-full max-w-lg flex-col bg-[var(--block)]"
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
            {t('newTrip')}
          </h3>
        </div>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-4 md:px-5">
          {conflictError && (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">车辆冲突或不可用拦截</div>
                <div className="mt-0.5 leading-relaxed">{conflictError}</div>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              预约车辆 *
            </label>
            <AppSelect
              value={vehicleId}
              onValueChange={setVehicleId}
              options={vehicleOptions}
              placeholder="选择车辆"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                计划出车时间 *
              </label>
              <input
                type="datetime-local"
                value={startStr}
                onChange={(e) => setStartStr(e.target.value)}
                required
                className="fl-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                计划还车时间 *
              </label>
              <input
                type="datetime-local"
                value={endStr}
                onChange={(e) => setEndStr(e.target.value)}
                required
                className="fl-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                出发地 *
              </label>
              <input
                type="text"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="如：公司总部南门"
                required
                className="fl-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                目的地 *
              </label>
              <input
                type="text"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="如：机场 T3 / 客户园区"
                required
                className="fl-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              用车事由 *
            </label>
            <textarea
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="请简述本次公务出行的事由或接待安排"
              required
              rows={2}
              className="fl-textarea min-h-[68px]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                随行人数
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={passengers}
                onChange={(e) => setPassengers(e.target.value)}
                className="fl-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                申请部门
              </label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="如：大客户销售部"
                className="fl-input"
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-[var(--text)]">
                是否需要专职司机
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                开启后由车队管理员审批时统一指派专职司机
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={needDriver}
              onClick={() => setNeedDriver((v) => !v)}
              className="fl-switch"
            />
          </div>

          {!needDriver && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                自驾驾驶人（留空默认为申请人本人）
              </label>
              <input
                type="text"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="填写实际驾驶人姓名"
                className="fl-input"
              />
            </div>
          )}

          {projects.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                关联工作区项目（可选）
              </label>
              <AppSelect
                value={projectId}
                onValueChange={setProjectId}
                options={projectOptions}
                placeholder="选择关联项目"
              />
            </div>
          )}

        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(16px+var(--safe-area-bottom))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-primary px-5 text-xs font-medium text-primary-foreground transition fl-hover-primary disabled:opacity-50"
          >
            {submitting ? '提交中...' : t('submit')}
          </button>
        </div>
      </form>
    </div>
  )
}
