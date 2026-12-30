import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Fuel,
  Plus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CostTypeBadge, UserChip } from '@/components/FleetBadges'
import {
  createCostApi,
  deleteCostApi,
  fetchCostsApi,
  updateCostApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  currentIsoMonth,
  formatKm,
  formatMoney,
  shiftIsoMonth,
  todayIsoDate,
} from '@/lib/domain'
import {
  confirmAction,
  pickDooTaskUsers,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  CostRecord,
  CostRecordType,
  Vehicle,
  VehicleMonthlyCost,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export interface CostsViewProps {
  vehicles: Array<Vehicle>
  currentUserId: number
  isAdmin: boolean
  onChanged: () => void
}

export function CostsView({
  vehicles,
  currentUserId,
  isAdmin,
  onChanged,
}: CostsViewProps) {
  const { t } = useLocale()
  const [month, setMonth] = useState(currentIsoMonth())
  const [vehicleFilter, setVehicleFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [records, setRecords] = useState<Array<CostRecord>>([])
  const [summary, setSummary] = useState<Array<VehicleMonthlyCost>>([])
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<CostRecord | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetchCostsApi({
        month,
        vehicleId: vehicleFilter,
        recordType: typeFilter,
      })
      setRecords(res.items ?? [])
      setSummary(res.summary ?? [])
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [month, vehicleFilter, typeFilter])

  useEffect(() => {
    void load()
  }, [load])

  const totalMonthCost = summary.reduce((s, r) => s + r.totalCost, 0)
  const totalMonthKm = summary.reduce((s, r) => s + r.totalDistanceKm, 0)

  async function handleDelete(rec: CostRecord) {
    const ok = await confirmAction({
      title: '删除费用记录',
      content: `确定删除 ${rec.plateNo}（${rec.recordDate}，${formatMoney(rec.amount)}）的台账记录吗？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteCostApi(rec.id)
      void load()
      onChanged()
      await showToast('success', '记录已删除')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--block)] px-1.5">
            <button
              type="button"
              onClick={() => setMonth((m) => shiftIsoMonth(m, -1))}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-2)] transition fl-hover-fill"
              aria-label="Prev Month"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 text-xs font-semibold tabular-nums text-[var(--text)]">
              {month}
            </span>
            <button
              type="button"
              onClick={() => setMonth((m) => shiftIsoMonth(m, 1))}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-2)] transition fl-hover-fill"
              aria-label="Next Month"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <AppSelect
            variant="pill"
            value={vehicleFilter}
            onValueChange={setVehicleFilter}
            options={[
              { value: 'all', label: t('vehicleAll') },
              ...vehicles.map((v) => ({
                value: v.id,
                label: `${v.plateNo} · ${v.brand}`,
              })),
            ]}
          />

          <AppSelect
            variant="pill"
            value={typeFilter}
            onValueChange={setTypeFilter}
            options={[
              { value: 'all', label: '全部费用类型' },
              { value: 'fuel', label: t('cost_fuel') },
              { value: 'charge', label: t('cost_charge') },
              { value: 'maintenance', label: t('cost_maintenance') },
              { value: 'violation', label: t('cost_violation') },
              { value: 'insurance', label: t('cost_insurance') },
              { value: 'other', label: t('cost_other') },
            ]}
          />
        </div>

        <button
          type="button"
          onClick={() => {
            setEditing(null)
            setModalOpen(true)
          }}
          className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground transition fl-hover-primary"
        >
          <Plus className="h-3.5 w-3.5" />
          {t('addCost')}
        </button>
      </div>

      {/* Monthly Per-Vehicle Cost & Cost/100km Summary */}
      <section className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Fuel className="h-4 w-4 text-[var(--primary-text)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              单车月度运营成本与百公里成本（{month}）
            </h2>
          </div>
          <div className="flex items-center gap-3 text-xs tabular-nums text-[var(--text-2)]">
            <span>
              月总成本：
              <strong className="text-[var(--text)]">
                {formatMoney(totalMonthCost)}
              </strong>
            </span>
            <span>
              月总里程：
              <strong className="text-[var(--primary-text)]">
                {formatKm(totalMonthKm)}
              </strong>
            </span>
          </div>
        </div>

        <div className="min-w-0 overflow-x-auto">
          <table className="w-full min-w-[660px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--separator)] text-[11px] font-medium text-[var(--text-3)]">
                <th className="py-2 pr-3 pl-3 whitespace-nowrap">车辆</th>
                <th className="py-2 px-2 text-right whitespace-nowrap">月行驶里程</th>
                <th className="py-2 px-2 text-right whitespace-nowrap">油电费</th>
                <th className="py-2 px-2 text-right whitespace-nowrap">维保费</th>
                <th className="py-2 px-2 text-right whitespace-nowrap">违章/扣分</th>
                <th className="py-2 px-2 text-right whitespace-nowrap">停车过路</th>
                <th className="py-2 px-2 text-right whitespace-nowrap">月总成本</th>
                <th className="py-2 pr-3 pl-2 text-right whitespace-nowrap">百公里成本</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)] tabular-nums">
              {summary.map((s) => (
                <tr key={s.vehicleId} className="transition fl-hover-block">
                  <td className="py-2.5 pr-3 pl-3">
                    <div className="font-semibold text-[var(--text)]">
                      {s.plateNo}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {s.vehicleLabel.replace(`${s.plateNo} · `, '')} · {s.tripCount} 次还车
                    </div>
                  </td>
                  <td className="py-2.5 px-2 text-right text-[var(--text)]">
                    {formatKm(s.totalDistanceKm)}
                  </td>
                  <td className="py-2.5 px-2 text-right text-[var(--text-2)]">
                    {formatMoney(s.fuelCost)}
                  </td>
                  <td className="py-2.5 px-2 text-right text-[var(--text-2)]">
                    {formatMoney(s.maintenanceCost)}
                  </td>
                  <td className="py-2.5 px-2 text-right">
                    <span
                      className={
                        s.violationCost > 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--text-3)]'
                      }
                    >
                      {formatMoney(s.violationCost)}
                      {s.violationPoints > 0 ? ` (${s.violationPoints}分)` : ''}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 text-right text-[var(--text-2)]">
                    {formatMoney(s.tripFeesCost)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-semibold text-[var(--text)]">
                    {formatMoney(s.totalCost)}
                  </td>
                  <td className="py-2.5 pr-3 pl-2 text-right font-semibold text-[var(--primary-text)]">
                    {s.totalDistanceKm > 0
                      ? `${formatMoney(s.costPer100Km)}`
                      : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Detailed Ledger List */}
      <section className="space-y-2.5">
        <h3 className="px-1 text-xs font-semibold text-[var(--text-2)]">
          油电、维保与违章明细 ({records.length})
        </h3>
        {records.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
            {t('noCosts')}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {records.map((r) => (
              <div
                key={r.id}
                className="flex flex-col justify-between gap-2 rounded-2xl bg-[var(--block)] p-3.5 fl-card-hover"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-[var(--text)]">
                        {r.plateNo}
                      </span>
                      <CostTypeBadge type={r.recordType} />
                      <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                        {r.recordDate}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-2)]">
                      {r.vendor || `${r.vehicleBrand} ${r.vehicleModel}`}
                      {r.energyQty > 0
                        ? ` · ${r.energyQty} ${r.recordType === 'charge' ? 'kWh' : 'L'}`
                        : ''}
                      {r.odometer > 0 ? ` · ${formatKm(r.odometer)}` : ''}
                      {r.violationPoints > 0 ? ` · 扣 ${r.violationPoints} 分` : ''}
                    </div>
                    {r.notes && (
                      <div className="text-[11px] text-[var(--text-3)]">
                        {r.notes}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-base font-bold tabular-nums text-[var(--text)]">
                      {formatMoney(r.amount)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--separator)] pt-2">
                  <UserChip
                    userid={r.driverId || r.createdBy}
                    name={r.driverName || r.createdByName}
                    size="xs"
                  />
                  {(isAdmin || r.createdBy === currentUserId) && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(r)
                          setModalOpen(true)
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition fl-hover-fill"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(r)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-3)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <CostFormModal
        open={modalOpen}
        vehicles={vehicles}
        editing={editing}
        onClose={() => setModalOpen(false)}
        onSaved={() => {
          void load()
          onChanged()
        }}
      />
    </div>
  )
}

function CostFormModal({
  open,
  vehicles,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean
  vehicles: Array<Vehicle>
  editing: CostRecord | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { hosted } = useDooTask()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const frozenEditingRef = useRef<CostRecord | null>(editing)
  if (open) frozenEditingRef.current = editing
  const activeEditing = open ? editing : frozenEditingRef.current

  const [vehicleId, setVehicleId] = useState('')
  const [recordType, setRecordType] = useState<CostRecordType>('fuel')
  const [recordDate, setRecordDate] = useState(todayIsoDate())
  const [amount, setAmount] = useState('')
  const [odometer, setOdometer] = useState('')
  const [energyQty, setEnergyQty] = useState('')
  const [vendor, setVendor] = useState('')
  const [driverId, setDriverId] = useState(0)
  const [driverName, setDriverName] = useState('')
  const [violationPoints, setViolationPoints] = useState('0')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  const [lastKey, setLastKey] = useState('')
  const formKey = open ? (editing?.id ?? '__new__') : ''
  if (open && formKey !== lastKey) {
    setLastKey(formKey)
    setVehicleId(editing?.vehicleId ?? vehicles[0]?.id ?? '')
    setRecordType(editing?.recordType ?? 'fuel')
    setRecordDate(editing?.recordDate ?? todayIsoDate())
    setAmount(editing ? String(editing.amount) : '')
    setOdometer(editing && editing.odometer > 0 ? String(editing.odometer) : '')
    setEnergyQty(
      editing && editing.energyQty > 0 ? String(editing.energyQty) : '',
    )
    setVendor(editing?.vendor ?? '')
    setDriverId(editing?.driverId ?? 0)
    setDriverName(editing?.driverName ?? '')
    setViolationPoints(String(editing?.violationPoints ?? 0))
    setNotes(editing?.notes ?? '')
  } else if (!open && lastKey !== '') {
    setLastKey('')
  }

  if (!rendered) return null

  async function handlePickDriver() {
    if (!hosted) {
      await showToast('info', '独立模式下请直接输入经办人/驾驶人姓名')
      return
    }
    const picked = await pickDooTaskUsers({
      selected: driverId > 0 ? [driverId] : [],
      max: 1,
    })
    if (picked && picked.length > 0) {
      setDriverId(picked[0].userid)
      setDriverName(picked[0].nickname)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!vehicleId) {
      await showToast('warning', '请选择车辆')
      return
    }
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt < 0) {
      await showToast('warning', '请输入有效金额')
      return
    }
    setSaving(true)
    const payload = {
      vehicleId,
      recordType,
      recordDate,
      amount: amt,
      odometer: Math.max(0, Number(odometer) || 0),
      energyQty: Math.max(0, Number(energyQty) || 0),
      vendor: vendor.trim(),
      driverId,
      driverName: driverName.trim(),
      violationPoints: Math.max(0, Number(violationPoints) || 0),
      notes: notes.trim(),
    }
    try {
      if (editing) {
        await updateCostApi(editing.id, payload)
        await showToast('success', '记录已更新')
      } else {
        await createCostApi(payload)
        await showToast('success', '台账记录已保存')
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
            {activeEditing ? '编辑油电/维保记录' : '新增油电/维保/违章记录'}
          </h3>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 md:px-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                车辆 *
              </label>
              <AppSelect
                value={vehicleId}
                onValueChange={setVehicleId}
                options={vehicles.map((v) => ({
                  value: v.id,
                  label: `${v.plateNo} · ${v.brand} ${v.model}`,
                }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                费用类型 *
              </label>
              <AppSelect
                value={recordType}
                onValueChange={(v) => setRecordType(v as CostRecordType)}
                options={[
                  { value: 'fuel', label: t('cost_fuel') },
                  { value: 'charge', label: t('cost_charge') },
                  { value: 'maintenance', label: t('cost_maintenance') },
                  { value: 'violation', label: t('cost_violation') },
                  { value: 'insurance', label: t('cost_insurance') },
                  { value: 'other', label: t('cost_other') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                发生日期 *
              </label>
              <input
                type="date"
                value={recordDate}
                onChange={(e) => setRecordDate(e.target.value)}
                required
                className="fl-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                金额 (元) *
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                required
                className="fl-input tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                当时里程表 (km)
              </label>
              <input
                type="number"
                min={0}
                value={odometer}
                onChange={(e) => setOdometer(e.target.value)}
                placeholder="选填，自动同步最新里程"
                className="fl-input tabular-nums"
              />
            </div>
            {recordType === 'violation' ? (
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  违章扣分
                </label>
                <input
                  type="number"
                  min={0}
                  max={12}
                  value={violationPoints}
                  onChange={(e) => setViolationPoints(e.target.value)}
                  className="fl-input tabular-nums"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {recordType === 'charge' ? '充电量 (kWh)' : '加油量 (L)'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  value={energyQty}
                  onChange={(e) => setEnergyQty(e.target.value)}
                  placeholder="选填"
                  className="fl-input tabular-nums"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                油站 / 维修厂 / 处罚机关
              </label>
              <input
                type="text"
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="如：中石化 / 4S 店"
                className="fl-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                经办人 / 责任驾驶人
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="填写姓名或选人"
                  className="fl-input flex-1"
                />
                <button
                  type="button"
                  onClick={handlePickDriver}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)]"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {t('pickUser')}
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              备注说明
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="保养项目、违章原因、票据号等"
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
