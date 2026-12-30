import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  PackageCheck,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Repeat,
  Scale,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ConservationStrip,
  DriverPicker,
  DrawerShell,
  StatusPill,
  statusTone,
} from '@/components/CommonUI'
import { api } from '@/lib/api'
import { createDeliveryTaskViaHost, showToast } from '@/lib/dootask'
import { translateRelation, translateStatus, useLocale } from '@/lib/i18n'
import type {
  AddressTemplate,
  DeliveryRoute,
  DeliveryStop,
  DepartmentLite,
  SingleStopPod,
  UnclearedExceptionItem,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

const SAMPLE_CSV_ZH = `customer_name,contact_name,contact_phone,address,zone,time_window,order_no,sku,item_name,unit,unit_price,dispatched_qty
星辰商贸有限公司,林经理,13800138001,上海市浦东新区科苑路88号3号门,浦东东区,09:00-12:00,ORD-2026-2001,SKU-1001,智能温控仪 Pro,台,100.00,6
明远科技有限公司,周主管,13800138002,上海市徐汇区宜山路900号B座,徐汇南区,13:00-16:00,ORD-2026-2002,SKU-2003,工业无线扫码枪 S2,套,170.00,3`

const SAMPLE_CSV_EN = `customer_name,contact_name,contact_phone,address,zone,time_window,order_no,sku,item_name,unit,unit_price,dispatched_qty
Starlight Trading Co.,Manager Lin,13800138001,Gate 3 No.88 Keyuan Rd Pudong,East Pudong,09:00-12:00,ORD-2026-2001,SKU-1001,Smart Temp Sensor Pro,pcs,100.00,6
Mingyuan Tech Park,Supervisor Zhou,13800138002,Bldg B No.900 Yishan Rd Xuhui,South Xuhui,13:00-16:00,ORD-2026-2002,SKU-2003,Industrial Scanner S2,sets,170.00,3`

/** 1. Create Route Drawer */
export function CreateRouteDrawer({
  open,
  departments,
  onClose,
  onSaved,
}: {
  open: boolean
  departments: Array<DepartmentLite>
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { isEn, L } = useLocale()
  const today = new Date().toISOString().slice(0, 10)
  const [title, setTitle] = useState('')
  const [routeDate, setRouteDate] = useState(today)
  const [depotDeptId, setDepotDeptId] = useState('0')
  const [depotName, setDepotName] = useState('')
  const [zone, setZone] = useState('')
  const [driverId, setDriverId] = useState(0)
  const [driverName, setDriverName] = useState('')
  const [vehicleNo, setVehicleNo] = useState('')
  const [isTemplate, setIsTemplate] = useState(false)
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitle('')
    setRouteDate(today)
    setDepotName(isEn ? 'East Hub Depot #1' : '上海浦东一号仓')
    setZone(isEn ? 'East Zone' : '浦东东区')
    setVehicleNo(isEn ? 'TRK-8821' : '沪A·D8821')
    setNotes('')
  }, [open, today, isEn])

  async function handleSubmit() {
    if (!title.trim()) {
      await showToast('warning', L('请填写线路名称', 'Please enter a route name'))
      return
    }
    setSaving(true)
    try {
      const dept = departments.find((d) => String(d.id) === depotDeptId)
      await api.createRoute({
        title: title.trim(),
        routeDate,
        depotDepartmentId: Number(depotDeptId) || 0,
        depotName: dept?.name || depotName.trim(),
        zone: zone.trim(),
        driverUserId: driverId,
        driverName: driverName.trim(),
        vehicleNo: vehicleNo.trim(),
        notes: notes.trim(),
        status: driverId > 0 ? 'dispatched' : 'draft',
        isTemplate,
        templateName: isTemplate ? title.trim() : '',
      })
      await showToast('success', L('配送线路已创建', 'Delivery route created'))
      onClose()
      await onSaved()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={L('新建配送线路', 'Create Delivery Route')}
      subtitle={L(
        '按发运仓、片区与承运司机创建配送批次',
        'Schedule a delivery batch by depot, zone, and driver',
      )}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {L('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white del-hover-primary disabled:opacity-50"
          >
            {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{L('创建线路', 'Create Route')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {L('线路名称 *', 'Route Name *')}
          </label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={L(
              '例如：浦东午间城配 B 线',
              'e.g. East City Afternoon Route B',
            )}
            className="del-input"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('配送日期', 'Delivery Date')}
            </label>
            <input
              type="date"
              value={routeDate}
              onChange={(e) => setRouteDate(e.target.value)}
              className="del-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('配送片区', 'Delivery Zone')}
            </label>
            <input
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              placeholder={L('如：浦东-徐汇片区', 'e.g. East / Downtown Zone')}
              className="del-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('所属发运仓 / 组织部门', 'Origin Depot / Department')}
            </label>
            {departments.length > 0 ? (
              <AppSelect
                value={depotDeptId}
                onValueChange={setDepotDeptId}
                options={[
                  {
                    value: '0',
                    label: L('自定义仓库名称', 'Custom depot name'),
                  },
                  ...departments.map((d) => ({
                    value: String(d.id),
                    label: d.name,
                  })),
                ]}
              />
            ) : (
              <input
                value={depotName}
                onChange={(e) => setDepotName(e.target.value)}
                placeholder={L('输入发运仓名称', 'Enter depot name')}
                className="del-input"
              />
            )}
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('车牌号', 'Vehicle Plate')}
            </label>
            <input
              value={vehicleNo}
              onChange={(e) => setVehicleNo(e.target.value)}
              placeholder={L('例如：沪A·D8821', 'e.g. TRK-8821')}
              className="del-input"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {L(
              '分派承运司机（选填，留空为草稿）',
              'Assigned Driver (optional, blank stays Draft)',
            )}
          </label>
          <DriverPicker
            userid={driverId}
            name={driverName}
            onChange={(u) => {
              setDriverId(u.userid)
              setDriverName(u.nickname)
            }}
          />
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={isTemplate}
              onChange={(e) => setIsTemplate(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
          </span>
          <span className="text-xs leading-5 text-[var(--text-2)]">
            {L(
              '保存为可复用标准线路模板（后续调度可一键复用站序与客户）',
              'Save as reusable route template (clone stops & sequence later)',
            )}
          </span>
        </label>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {L('调度备注', 'Dispatch Notes')}
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={L(
              '填写装车注意事项、冷链温控要求等',
              'Loading instructions, cold-chain rules, dock access, etc.',
            )}
            className="del-textarea"
          />
        </div>
      </div>
    </DrawerShell>
  )
}

/** 2. Add Stop & Split Lines Drawer */
export function AddStopDrawer({
  open,
  route,
  templates,
  onClose,
  onSaved,
}: {
  open: boolean
  route: DeliveryRoute | null
  templates: Array<AddressTemplate>
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { isEn, L } = useLocale()
  const frozenRoute = useFrozenSnapshot(route, open)
  const [tplId, setTplId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [address, setAddress] = useState('')
  const [zone, setZone] = useState('')
  const [winStart, setWinStart] = useState('09:00')
  const [winEnd, setWinEnd] = useState('17:00')
  const [orderNo, setOrderNo] = useState('')
  const [splitSeq, setSplitSeq] = useState('1')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<
    Array<{
      sku: string
      itemName: string
      unit: string
      unitPriceYuan: string
      dispatchedQty: string
    }>
  >([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setTplId('')
    setCustomerName('')
    setContactName('')
    setContactPhone('')
    setAddress('')
    setZone(route?.zone ?? '')
    setOrderNo(`ORD-2026-${Math.floor(2000 + Math.random() * 7000)}`)
    setSplitSeq('1')
    setNotes('')
    setLines([
      {
        sku: 'SKU-1001',
        itemName: isEn ? 'Smart Temp Sensor Pro' : '智能温控仪 Pro',
        unit: isEn ? 'pcs' : '台',
        unitPriceYuan: '100',
        dispatchedQty: '5',
      },
    ])
  }, [open, route, isEn])

  function applyTemplate(id: string) {
    setTplId(id)
    const t = templates.find((x) => x.id === id)
    if (!t) return
    setCustomerName(t.customerName)
    setContactName(t.contactName)
    setContactPhone(t.contactPhone)
    setAddress(t.address)
    setZone(t.zone)
    setWinStart(t.defaultWindowStart || '09:00')
    setWinEnd(t.defaultWindowEnd || '18:00')
  }

  async function handleSubmit() {
    if (!frozenRoute) return
    if (!customerName.trim() || !orderNo.trim()) {
      await showToast(
        'warning',
        L('请填写收货客户名称与关联订单号', 'Enter customer name and order number'),
      )
      return
    }
    const parsedLines = lines
      .map((l) => ({
        sku: l.sku.trim(),
        itemName: l.itemName.trim() || l.sku.trim(),
        unit: l.unit.trim() || (isEn ? 'pcs' : '件'),
        unitPriceCents: Math.round((Number(l.unitPriceYuan) || 0) * 100),
        dispatchedQty: Math.max(0, Math.floor(Number(l.dispatchedQty) || 0)),
      }))
      .filter((l) => l.sku && l.dispatchedQty > 0)

    if (parsedLines.length === 0) {
      await showToast(
        'warning',
        L(
          '至少填写一条有效的配送商品与发运数量',
          'Add at least one item line with positive dispatched quantity',
        ),
      )
      return
    }
    const totalAmount = parsedLines.reduce(
      (sum, l) => sum + l.unitPriceCents * l.dispatchedQty,
      0,
    )
    setSaving(true)
    try {
      await api.addStop(frozenRoute.id, {
        customerName: customerName.trim(),
        contactName: contactName.trim(),
        contactPhone: contactPhone.trim(),
        address: address.trim(),
        zone: zone.trim(),
        timeWindowStart: winStart,
        timeWindowEnd: winEnd,
        orderNo: orderNo.trim(),
        amountCents: totalAmount,
        splitSeq: Math.max(1, Number(splitSeq) || 1),
        notes: notes.trim(),
        lines: parsedLines,
      })
      await showToast(
        'success',
        L('已追加停靠点与发运商品明细', 'Stop and item lines added to route'),
      )
      onClose()
      await onSaved()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={L('临时加单 / 追加停靠点', 'Add Stop / Split Order')}
      subtitle={frozenRoute ? `${frozenRoute.routeNo} · ${frozenRoute.title}` : ''}
      widthClass="md:w-[600px]"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {L('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white del-hover-primary disabled:opacity-50"
          >
            {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{L('确认加入线路', 'Add to Route')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {templates.length > 0 ? (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('快速套用地址模板', 'Apply Address Template')}
            </label>
            <AppSelect
              value={tplId}
              onValueChange={applyTemplate}
              placeholder={L('选择常用收货客户地址模板…', 'Select saved customer address…')}
              options={templates.map((t) => ({
                value: t.id,
                label: `${t.name} (${t.zone})`,
              }))}
            />
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('收货客户 *', 'Customer Name *')}
            </label>
            <input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="del-input"
              placeholder={L('收货单位名称', 'Recipient company or store')}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('关联订单号 *', 'Order Number *')}
            </label>
            <input
              value={orderNo}
              onChange={(e) => setOrderNo(e.target.value)}
              className="del-input"
              placeholder="ORD-2026-..."
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('联系人', 'Contact Name')}
            </label>
            <input
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              className="del-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('联系电话', 'Phone')}
            </label>
            <input
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              className="del-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('拆单批次序号', 'Split Batch #')}
            </label>
            <input
              type="number"
              min={1}
              value={splitSeq}
              onChange={(e) => setSplitSeq(e.target.value)}
              className="del-input"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {L('收货地址', 'Delivery Address')}
          </label>
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="del-input"
            placeholder={L('省市区街道门牌与卸货口', 'Street address & receiving dock')}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('时间窗起', 'Window Start')}
            </label>
            <input
              type="time"
              value={winStart}
              onChange={(e) => setWinStart(e.target.value)}
              className="del-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('时间窗止', 'Window End')}
            </label>
            <input
              type="time"
              value={winEnd}
              onChange={(e) => setWinEnd(e.target.value)}
              className="del-input"
            />
          </div>
        </div>

        {/* Lines */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {L('分件商品明细（发运守恒基数）', 'Item Lines (Dispatched Baseline)')}
            </span>
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  {
                    sku: '',
                    itemName: '',
                    unit: isEn ? 'pcs' : '件',
                    unitPriceYuan: '0',
                    dispatchedQty: '1',
                  },
                ])
              }
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{L('新增商品行', 'Add Line')}</span>
            </button>
          </div>
          {lines.map((ln, idx) => (
            <div
              key={idx}
              className="grid grid-cols-12 gap-2 rounded-xl bg-[var(--block-2)] p-2.5"
            >
              <div className="col-span-4">
                <input
                  value={ln.sku}
                  onChange={(e) =>
                    setLines((p) =>
                      p.map((x, i) => (i === idx ? { ...x, sku: e.target.value } : x)),
                    )
                  }
                  placeholder="SKU"
                  className="del-input"
                />
              </div>
              <div className="col-span-4">
                <input
                  value={ln.itemName}
                  onChange={(e) =>
                    setLines((p) =>
                      p.map((x, i) =>
                        i === idx ? { ...x, itemName: e.target.value } : x,
                      ),
                    )
                  }
                  placeholder={L('品名', 'Item Name')}
                  className="del-input"
                />
              </div>
              <div className="col-span-3">
                <input
                  type="number"
                  min={1}
                  value={ln.dispatchedQty}
                  onChange={(e) =>
                    setLines((p) =>
                      p.map((x, i) =>
                        i === idx ? { ...x, dispatchedQty: e.target.value } : x,
                      ),
                    )
                  }
                  placeholder={L('数量', 'Qty')}
                  className="del-input"
                />
              </div>
              <div className="col-span-1 flex items-center justify-center">
                {lines.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setLines((p) => p.filter((_, i) => i !== idx))
                    }
                    className="text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {L('备注', 'Notes')}
          </label>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="del-input"
            placeholder={L('例如：预约进场、需带纸质箱单', 'e.g. Gate appointment, paper packing slip')}
          />
        </div>
      </div>
    </DrawerShell>
  )
}

/** 3. Reassign Driver Drawer (increments dispatch_version + optional addTask) */
export function ReassignDrawer({
  open,
  target,
  onClose,
  onSaved,
}: {
  open: boolean
  target:
    | { kind: 'route'; route: DeliveryRoute }
    | { kind: 'stop'; stop: DeliveryStop }
    | null
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { L } = useLocale()
  const frozen = useFrozenSnapshot(target, open)
  const [driverId, setDriverId] = useState(0)
  const [driverName, setDriverName] = useState('')
  const [vehicleNo, setVehicleNo] = useState('')
  const [reason, setReason] = useState('')
  const [alsoCreateTask, setAlsoCreateTask] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !target) return
    setDriverId(0)
    setDriverName('')
    setVehicleNo(target.kind === 'route' ? target.route.vehicleNo : '')
    setReason('')
    setAlsoCreateTask(false)
  }, [open, target])

  async function handleSubmit() {
    if (!frozen) return
    if (driverId <= 0 || !driverName.trim()) {
      await showToast('warning', L('请选择新承运司机', 'Select a new driver'))
      return
    }
    if (!reason.trim()) {
      await showToast(
        'warning',
        L('改派必须填写原因以留痕追溯', 'A reason is required for reassignment audit trail'),
      )
      return
    }
    setSaving(true)
    try {
      let reassignmentId = ''
      let refNo = ''
      let orderNo = ''
      if (frozen.kind === 'route') {
        const res = await api.reassignRoute(frozen.route.id, {
          driverUserId: driverId,
          driverName: driverName.trim(),
          vehicleNo: vehicleNo.trim(),
          reason: reason.trim(),
        })
        reassignmentId = res.reassignment.id
        refNo = frozen.route.routeNo
        orderNo = frozen.route.stops[0]?.consignments[0]?.orderNo || ''
      } else {
        const res = await api.reassignStop(frozen.stop.id, {
          driverUserId: driverId,
          driverName: driverName.trim(),
          reason: reason.trim(),
        })
        reassignmentId = res.reassignment.id
        refNo = frozen.stop.stopNo
        orderNo = frozen.stop.consignments[0]?.orderNo || ''
      }
      await showToast(
        'success',
        L(
          '已完成改派并递增分派版本，旧司机补传将被自动拦截',
          'Reassigned & bumped dispatch_version; stale uploads will be rejected (409)',
        ),
      )

      if (alsoCreateTask && reassignmentId) {
        const created = await createDeliveryTaskViaHost({
          kind: 'reassignment',
          refNo,
          orderNo,
          summary: L(
            `已改派给新司机 ${driverName.trim()}`,
            `Reassigned to driver ${driverName.trim()}`,
          ),
          reason: reason.trim(),
          ownerIds: [driverId],
        })
        if (created) {
          await api.linkReassignmentTask(
            reassignmentId,
            created.taskId,
            created.taskTitle,
          )
        }
      }
      onClose()
      await onSaved()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const currentDriver =
    frozen?.kind === 'route'
      ? `${frozen.route.driverName || L('未分派', 'Unassigned')} (v${frozen.route.dispatchVersion})`
      : frozen
        ? `${frozen.stop.driverName || L('未分派', 'Unassigned')} (v${frozen.stop.dispatchVersion})`
        : ''

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={
        frozen?.kind === 'route'
          ? L('整线改派司机', 'Reassign Route Driver')
          : L('单站改派司机', 'Reassign Stop Driver')
      }
      subtitle={`${L('当前承运：', 'Current Driver: ')}${currentDriver}`}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {L('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white del-hover-primary disabled:opacity-50"
          >
            {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{L('确认改派', 'Confirm Reassign')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
          {L(
            '改派后系统将自动递增 dispatch_version 并记录新旧司机轨迹；旧司机设备离线补传旧版本签收时，服务端将严格返回 409 拒绝覆盖。',
            'Reassignment increments dispatch_version and records old/new drivers. Delayed uploads from the previous driver with an outdated version are strictly rejected (409).',
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {L('新承运司机 *', 'New Driver *')}
          </label>
          <DriverPicker
            userid={driverId}
            name={driverName}
            onChange={(u) => {
              setDriverId(u.userid)
              setDriverName(u.nickname)
            }}
          />
        </div>

        {frozen?.kind === 'route' ? (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {L('新车牌号（选填）', 'New Vehicle Plate (optional)')}
            </label>
            <input
              value={vehicleNo}
              onChange={(e) => setVehicleNo(e.target.value)}
              className="del-input"
              placeholder={L('例如：沪A·F9920', 'e.g. TRK-9920')}
            />
          </div>
        ) : null}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {L('改派原因 *', 'Reassignment Reason *')}
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="del-textarea"
            placeholder={L(
              '例如：原车辆临时故障 / 片区爆单支援调配',
              'e.g. Vehicle breakdown / zone overflow support',
            )}
          />
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={alsoCreateTask}
              onChange={(e) => setAlsoCreateTask(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
          </span>
          <span className="text-xs leading-5 text-[var(--text-2)]">
            {L(
              '改派完成后通过工作台新建协同交接任务（预填改派单号与交接原因）',
              'Also create a collaborative handoff task in the workspace after reassignment',
            )}
          </span>
        </label>
      </div>
    </DrawerShell>
  )
}

/** 4. CSV Batch Order Import Drawer */
export function CsvImportDrawer({
  open,
  routes,
  onClose,
  onImported,
}: {
  open: boolean
  routes: Array<DeliveryRoute>
  onClose: () => void
  onImported: () => Promise<void>
}) {
  const { isEn, L } = useLocale()
  const openRoutes = routes.filter((r) => r.status !== 'closed')
  const [routeId, setRouteId] = useState('')
  const [csvText, setCsvText] = useState(isEn ? SAMPLE_CSV_EN : SAMPLE_CSV_ZH)
  const [preview, setPreview] = useState<{
    validCount: number
    errorCount: number
    errors: Array<{ row: number; reason: string }>
    preview: Array<{
      customerName: string
      orderNo: string
      sku: string
      itemName: string
      qty: number
      address: string
    }>
  } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setPreview(null)
    setCsvText(isEn ? SAMPLE_CSV_EN : SAMPLE_CSV_ZH)
    if (openRoutes.length > 0 && !routeId) {
      setRouteId(openRoutes[0].id)
    }
  }, [open, isEn])

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    setCsvText(text)
    setPreview(null)
  }

  async function runPreview() {
    setBusy(true)
    try {
      const res = await api.importCsv({
        routeId,
        csvText,
        commit: false,
      })
      setPreview(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function runCommit() {
    if (!routeId) {
      await showToast('warning', L('请选择导入目标线路', 'Select a target route'))
      return
    }
    setBusy(true)
    try {
      const res = await api.importCsv({
        routeId,
        csvText,
        commit: true,
      })
      await showToast(
        'success',
        L(
          `成功导入 ${res.createdStops} 个配送停靠点`,
          `Imported ${res.createdStops} delivery stops`,
        ),
      )
      onClose()
      await onImported()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function downloadSample() {
    const sample = isEn ? SAMPLE_CSV_EN : SAMPLE_CSV_ZH
    const blob = new Blob(['\uFEFF' + sample], {
      type: 'text/csv;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'delivery-orders-template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={L('CSV 订单行批量导入', 'Batch Import Orders (CSV)')}
      subtitle={L(
        '支持 UTF-8 BOM 模板、试导校验与错误行定位',
        'UTF-8 BOM template, dry-run validation & row-level error checks',
      )}
      widthClass="md:w-[620px]"
      footer={
        <>
          <button
            type="button"
            onClick={downloadSample}
            className="mr-auto inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] del-hover-fill"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{L('下载示例模板', 'Download Template')}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runPreview()}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {L('校验预览', 'Validate Preview')}
          </button>
          <button
            type="button"
            disabled={busy || !routeId}
            onClick={() => void runCommit()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white del-hover-primary disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{L('确认导入', 'Import Now')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {L('导入目标线路 *', 'Target Route *')}
          </label>
          <AppSelect
            value={routeId}
            onValueChange={setRouteId}
            placeholder={L('请选择未关闭的目标配送线路', 'Select an open route')}
            options={openRoutes.map((r) => ({
              value: r.id,
              label: `${r.routeNo} · ${r.title}`,
            }))}
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {L('上传 CSV 文件或直接粘贴内容', 'Upload CSV File or Paste Rows')}
            </label>
            <label className="cursor-pointer text-xs font-medium text-[var(--link)] hover:underline">
              {L('选择本地 .csv', 'Choose local .csv')}
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
            </label>
          </div>
          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={7}
            className="del-textarea font-mono text-xs"
          />
        </div>

        {preview ? (
          <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="flex items-center gap-3 text-xs">
              <StatusPill tone="primary">
                {L(`可导入 ${preview.validCount} 行`, `Valid: ${preview.validCount}`)}
              </StatusPill>
              {preview.errorCount > 0 ? (
                <StatusPill tone="danger">
                  {L(`错误 ${preview.errorCount} 行`, `Errors: ${preview.errorCount}`)}
                </StatusPill>
              ) : null}
            </div>
            {preview.errors.length > 0 ? (
              <div className="space-y-1 text-xs text-[var(--danger-text)]">
                {preview.errors.map((e, i) => (
                  <div key={i}>
                    {L(`第 ${e.row} 行：`, `Row ${e.row}: `)}
                    {e.reason}
                  </div>
                ))}
              </div>
            ) : null}
            {preview.preview.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-left text-[var(--text-3)]">
                      <th className="py-1.5 pr-2 whitespace-nowrap">
                        {L('客户', 'Customer')}
                      </th>
                      <th className="py-1.5 pr-2 whitespace-nowrap">
                        {L('订单号', 'Order')}
                      </th>
                      <th className="py-1.5 pr-2 whitespace-nowrap">
                        {L('SKU / 品名', 'SKU / Item')}
                      </th>
                      <th className="py-1.5 text-right whitespace-nowrap">
                        {L('数量', 'Qty')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.preview.map((row, idx) => (
                      <tr key={idx} className="border-b border-[var(--separator)]">
                        <td className="py-1.5 pr-2">{row.customerName}</td>
                        <td className="py-1.5 pr-2 font-mono">{row.orderNo}</td>
                        <td className="py-1.5 pr-2">
                          {row.sku} {row.itemName}
                        </td>
                        <td className="py-1.5 text-right tabular-nums">{row.qty}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </DrawerShell>
  )
}

/** 5. Exception Clearance Drawer: Return Handoff Scan / Loss Resolution / Schedule Redelivery */
export function ExceptionActionDrawer({
  open,
  mode,
  item,
  routes,
  onClose,
  onDone,
}: {
  open: boolean
  mode: 'return' | 'loss' | 'redeliver'
  item: UnclearedExceptionItem | null
  routes: Array<DeliveryRoute>
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const { isEn, L } = useLocale()
  const frozen = useFrozenSnapshot(item, open)
  const [qty, setQty] = useState('1')
  const [condition, setCondition] = useState('intact')
  const [scanCode, setScanCode] = useState('')
  const [resolution, setResolution] = useState('warehouse_short')
  const [targetRouteId, setTargetRouteId] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  const openRoutes = routes.filter((r) => r.status !== 'closed')

  useEffect(() => {
    if (!open || !item) return
    if (mode === 'return') {
      setQty(String(item.pendingReturnQty || 1))
      setScanCode(`SCAN-${item.sku}-${Date.now().toString().slice(-4)}`)
      setCondition('damaged')
      setNote(
        item.exceptionReason ||
          (isEn ? 'Returned goods inspected into quarantine area' : '退回货物已核对入异常区'),
      )
    } else if (mode === 'loss') {
      setQty(String(item.pendingLossQty || 1))
      setResolution('warehouse_short')
      setNote('')
    } else {
      setTargetRouteId(openRoutes[0]?.id ?? '')
    }
  }, [open, item, mode, isEn])

  async function handleSubmit() {
    if (!frozen) return
    setSaving(true)
    try {
      if (mode === 'return') {
        await api.recordReturnHandoff({
          lineId: frozen.lineId,
          qty: Number(qty) || 0,
          condition,
          scanCode: scanCode.trim(),
          reason: note.trim(),
        })
        await showToast(
          'success',
          L('已完成返仓扫码销账，待返仓余额已核减', 'Return handoff cleared'),
        )
      } else if (mode === 'loss') {
        if (!note.trim()) {
          await showToast(
            'warning',
            L('请填写少货/破损裁决依据', 'Please enter adjudication notes'),
          )
          setSaving(false)
          return
        }
        await api.resolveLineLoss(frozen.lineId, {
          qty: Number(qty) || 0,
          resolution,
          note: note.trim(),
        })
        await showToast(
          'success',
          L('少货/破损差异裁决已核清', 'Shortage/damage loss adjudicated'),
        )
      } else {
        if (!targetRouteId) {
          await showToast(
            'warning',
            L('请选择承接重投的目标线路', 'Select target route for redelivery'),
          )
          setSaving(false)
          return
        }
        await api.scheduleRedelivery(frozen.stopId, targetRouteId)
        await showToast(
          'success',
          L(
            '已沿用剩余量生成关联重投站点（不重复出库）',
            'Redelivery stop scheduled using remaining quantity (no double dispatch)',
          ),
        )
      }
      onClose()
      await onDone()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const title =
    mode === 'return'
      ? L('拒收货品返仓扫码销账', 'Return Handoff Scan Clearance')
      : mode === 'loss'
        ? L('少货 / 破损差异裁决核清', 'Shortage / Damage Loss Adjudication')
        : L('安排关联重投（沿用剩余量）', 'Schedule Linked Redelivery')

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={title}
      subtitle={frozen ? `${frozen.orderNo} · ${frozen.sku} ${frozen.itemName}` : ''}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {L('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white del-hover-primary disabled:opacity-50"
          >
            {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{L('确认核清', 'Confirm Clearance')}</span>
          </button>
        </>
      }
    >
      {frozen ? (
        <div className="space-y-4">
          <div className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs space-y-1">
            <div className="font-semibold text-[var(--text)]">
              {frozen.customerName} ({frozen.stopNo})
            </div>
            <div className="text-[var(--text-2)] tabular-nums">
              {L('发运', 'Dispatched')} {frozen.dispatchedQty} · {L('签收', 'Signed')}{' '}
              {frozen.signedQty} · {L('待返仓', 'Pending Return')}{' '}
              <span className="font-semibold text-[var(--warning-text)]">
                {frozen.pendingReturnQty}
              </span>{' '}
              · {L('待裁损失', 'Pending Loss')}{' '}
              <span className="font-semibold text-[var(--danger-text)]">
                {frozen.pendingLossQty}
              </span>
            </div>
            {frozen.exceptionReason ? (
              <div className="text-[var(--text-3)]">
                {L('现场原因：', 'Field Reason: ')}
                {frozen.exceptionReason}
              </div>
            ) : null}
          </div>

          {mode === 'return' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {L(
                      `本次返仓销账数量（上限 ${frozen.pendingReturnQty}）`,
                      `Return Qty (max ${frozen.pendingReturnQty})`,
                    )}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={frozen.pendingReturnQty}
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="del-input"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {L('退回品相', 'Item Condition')}
                  </label>
                  <AppSelect
                    value={condition}
                    onValueChange={setCondition}
                    options={[
                      { value: 'intact', label: L('外箱完好可再售', 'Intact (Resaleable)') },
                      { value: 'opened', label: L('已拆封待检', 'Opened (Inspect)') },
                      { value: 'damaged', label: L('受潮/破损隔离', 'Damaged / Quarantine') },
                    ]}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {L('返仓扫描条码 / 批次码', 'Warehouse Scan Barcode / Lot')}
                </label>
                <input
                  value={scanCode}
                  onChange={(e) => setScanCode(e.target.value)}
                  className="del-input font-mono"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {L('交接验收说明', 'Inspection Notes')}
                </label>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="del-textarea"
                />
              </div>
            </>
          ) : mode === 'loss' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {L(
                      `本次裁决数量（上限 ${frozen.pendingLossQty}）`,
                      `Adjudicate Qty (max ${frozen.pendingLossQty})`,
                    )}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={frozen.pendingLossQty}
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="del-input"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {L('责任裁决结论', 'Liability Ruling')}
                  </label>
                  <AppSelect
                    value={resolution}
                    onValueChange={setResolution}
                    options={[
                      {
                        value: 'warehouse_short',
                        label: L('出库少装（仓配责任）', 'Warehouse Short-Ship'),
                      },
                      {
                        value: 'carrier_claim',
                        label: L('在途破损/丢失（承运理赔）', 'Carrier Claim'),
                      },
                      { value: 'waived', label: L('内部核销豁免', 'Internal Write-off') },
                    ]}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {L('核查说明与裁决依据 *', 'Verification & Ruling Notes *')}
                </label>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={L(
                    '例如：调阅装车监控确认少装 1 台，已登记补发流程',
                    'e.g. Verified loading CCTV confirming 1 unit short-packed',
                  )}
                  className="del-textarea"
                />
              </div>
            </>
          ) : (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {L('选择承接重投的配送线路 *', 'Select Target Redelivery Route *')}
              </label>
              <AppSelect
                value={targetRouteId}
                onValueChange={setTargetRouteId}
                placeholder={L('选择未关闭线路…', 'Select an open route…')}
                options={openRoutes.map((r) => ({
                  value: r.id,
                  label: `${r.routeNo} · ${r.title} (${r.routeDate})`,
                }))}
              />
            </div>
          )}
        </div>
      ) : null}
    </DrawerShell>
  )
}

/** 6. Single-Stop POD Detail & Dispute Amendment Drawer */
export function PodDetailDrawer({
  open,
  pod,
  canReview,
  onClose,
  onPrint,
  onShare,
  onAmended,
}: {
  open: boolean
  pod: SingleStopPod | null
  canReview: boolean
  onClose: () => void
  onPrint: (pod: SingleStopPod, mode: 'a4' | 'thermal') => void
  onShare: (pod: SingleStopPod) => void
  onAmended: () => Promise<void>
}) {
  const { locale, L } = useLocale()
  const frozen = useFrozenSnapshot(pod, open)
  const [amending, setAmending] = useState(false)
  const [amendReason, setAmendReason] = useState('')
  const [amendLines, setAmendLines] = useState<
    Array<{
      lineId: string
      sku: string
      itemName: string
      dispatchedQty: number
      signedQty: number
      rejectedQty: number
      shortageQty: number
      damagedQty: number
      redeliveryQty: number
      exceptionReason: string
    }>
  >([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !pod) return
    setAmending(false)
    setAmendReason('')
    setAmendLines(
      pod.consignments.flatMap((c) =>
        c.lines.map((l) => ({
          lineId: l.id,
          sku: l.sku,
          itemName: l.itemName,
          dispatchedQty: l.dispatchedQty,
          signedQty: l.signedQty,
          rejectedQty: l.rejectedQty,
          shortageQty: l.shortageQty,
          damagedQty: l.damagedQty,
          redeliveryQty: l.redeliveryQty,
          exceptionReason: l.exceptionReason,
        })),
      ),
    )
  }, [open, pod])

  async function submitAmendment() {
    if (!frozen) return
    if (!amendReason.trim()) {
      await showToast(
        'warning',
        L('请填写争议更正说明', 'Enter dispute amendment justification'),
      )
      return
    }
    setSaving(true)
    try {
      await api.appendAmendment(frozen.stopId, {
        reason: amendReason.trim(),
        lines: amendLines.map((l) => ({
          lineId: l.lineId,
          signedQty: l.signedQty,
          rejectedQty: l.rejectedQty,
          shortageQty: l.shortageQty,
          damagedQty: l.damagedQty,
          redeliveryQty: l.redeliveryQty,
          exceptionReason: l.exceptionReason,
        })),
      })
      await showToast(
        'success',
        L(
          '已保留原回单并追加争议更正记录',
          'Amendment appended while preserving original POD & digest',
        ),
      )
      setAmending(false)
      await onAmended()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={
        frozen?.podNo
          ? `${L('回单', 'POD')} ${frozen.podNo}`
          : L('单站回单详情', 'Single-Stop POD Detail')
      }
      subtitle={frozen ? `${frozen.stopNo} · ${frozen.customerName}` : ''}
      widthClass="md:w-[620px]"
      footer={
        frozen ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onPrint(frozen, 'a4')}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{L('A4 打印', 'Print A4')}</span>
              </button>
              <button
                type="button"
                onClick={() => onPrint(frozen, 'thermal')}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>{L('80mm 热敏', '80mm Thermal')}</span>
              </button>
              <button
                type="button"
                onClick={() => onShare(frozen)}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>{L('客户分享码', 'Customer QR')}</span>
              </button>
            </div>
            {canReview && !amending ? (
              <button
                type="button"
                onClick={() => setAmending(true)}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
              >
                <Scale className="h-3.5 w-3.5" />
                <span>{L('争议追加更正', 'Add Amendment')}</span>
              </button>
            ) : null}
          </div>
        ) : null
      }
    >
      {frozen ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={statusTone(frozen.status)}>
              {translateStatus(frozen.status, locale)}
            </StatusPill>
            {frozen.isProxySign ? (
              <StatusPill tone="warning">
                {L('代收签收：', 'Proxy: ')}
                {translateRelation(frozen.signerRelation, locale)}
              </StatusPill>
            ) : (
              <StatusPill tone="primary">{L('本人直签', 'Recipient Self')}</StatusPill>
            )}
            <span className="text-xs text-[var(--text-3)]">
              {L('签收时间：', 'Signed At: ')}
              {frozen.completedAt ? frozen.completedAt.slice(0, 19).replace('T', ' ') : '—'}
            </span>
          </div>

          <ConservationStrip summary={frozen.conservation} />

          <div className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs sm:grid-cols-2">
            <div>
              <span className="text-[var(--text-3)]">{L('收货单位：', 'Customer: ')}</span>
              <span className="font-medium text-[var(--text)]">
                {frozen.customerName}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-3)]">{L('联系人：', 'Contact: ')}</span>
              <span>
                {frozen.contactName} {frozen.contactPhone}
              </span>
            </div>
            <div className="sm:col-span-2">
              <span className="text-[var(--text-3)]">{L('地址：', 'Address: ')}</span>
              <span>{frozen.address}</span>
            </div>
            <div>
              <span className="text-[var(--text-3)]">{L('签收人：', 'Signer: ')}</span>
              <span className="font-medium">{frozen.signerName || '—'}</span>
            </div>
            {frozen.isProxySign ? (
              <div>
                <span className="text-[var(--text-3)]">
                  {L('代签原因：', 'Proxy Reason: ')}
                </span>
                <span className="text-[var(--warning-text)]">
                  {frozen.proxyReason}
                </span>
              </div>
            ) : null}
            <div className="sm:col-span-2 break-all font-mono text-[11px] text-[var(--text-3)]">
              {L('原件 SHA-256：', 'Original SHA-256: ')}
              {frozen.podHash || '—'}
            </div>
          </div>

          {frozen.signatureData ? (
            <div className="space-y-1">
              <div className="text-xs font-medium text-[var(--text-2)]">
                {L('手写签收原件', 'Handwritten Signature')}
              </div>
              <div className="rounded-xl bg-white p-2 ring-1 ring-[var(--separator)]">
                <img
                  src={frozen.signatureData}
                  alt="Signature"
                  className="h-28 max-w-full object-contain"
                />
              </div>
            </div>
          ) : null}

          {/* Single-stop item details */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-2)]">
              {L(
                '单站商品实收明细（严格隔离，不含同线路其他站点）',
                'Single-Stop Item Breakdown (Strictly Isolated)',
              )}
            </div>
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {frozen.consignments.flatMap((c) =>
                c.lines.map((l) => (
                  <div key={l.id} className="p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text)]">
                        {l.sku} · {l.itemName}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-3)]">
                        {l.orderNo}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums text-[var(--text-2)]">
                      <span>
                        {L('发运', 'Disp.')} {l.dispatchedQty}
                        {l.unit}
                      </span>
                      <span className="text-[var(--primary-text)] font-medium">
                        {L('实收', 'Signed')} {l.signedQty}
                      </span>
                      <span>
                        {L('拒收', 'Rejected')} {l.rejectedQty} ({L('已返仓', 'Returned')}{' '}
                        {l.returnedQty})
                      </span>
                      <span>
                        {L('少货/破损', 'Loss')} {l.shortageQty + l.damagedQty}
                      </span>
                    </div>
                    {l.exceptionReason ? (
                      <div className="text-[11px] text-[var(--warning-text)]">
                        {L('异常说明：', 'Reason: ')}
                        {l.exceptionReason}
                      </div>
                    ) : null}
                  </div>
                )),
              )}
            </div>
          </div>

          {/* Dispute Amendment Inline Section */}
          {amending ? (
            <div className="space-y-3 rounded-xl bg-[var(--warning-soft)] p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--warning-text)]">
                <ShieldAlert className="h-4 w-4" />
                <span>
                  {L(
                    '客户争议追加更正（保留原回单编号与原 SHA-256 摘要）',
                    'Dispute Amendment (Original POD & SHA-256 Preserved)',
                  )}
                </span>
              </div>
              {amendLines.map((l, idx) => (
                <div
                  key={l.lineId}
                  className="rounded-lg bg-[var(--block)] p-2.5 text-xs space-y-2"
                >
                  <div className="font-medium">
                    {l.sku} {l.itemName} ({L('发运', 'Disp.')} {l.dispatchedQty})
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] text-[var(--text-3)]">
                        {L('更正实收', 'Amended Signed')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={l.dispatchedQty}
                        value={l.signedQty}
                        onChange={(e) =>
                          setAmendLines((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? { ...x, signedQty: Number(e.target.value) || 0 }
                                : x,
                            ),
                          )
                        }
                        className="del-input"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-3)]">
                        {L('更正拒收', 'Amended Rejected')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={l.dispatchedQty}
                        value={l.rejectedQty}
                        onChange={(e) =>
                          setAmendLines((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? { ...x, rejectedQty: Number(e.target.value) || 0 }
                                : x,
                            ),
                          )
                        }
                        className="del-input"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-3)]">
                        {L('更正少货', 'Amended Shortage')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={l.dispatchedQty}
                        value={l.shortageQty}
                        onChange={(e) =>
                          setAmendLines((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? { ...x, shortageQty: Number(e.target.value) || 0 }
                                : x,
                            ),
                          )
                        }
                        className="del-input"
                      />
                    </div>
                  </div>
                </div>
              ))}
              <textarea
                value={amendReason}
                onChange={(e) => setAmendReason(e.target.value)}
                placeholder={L(
                  '填写客户争议复核依据（如复点视频核实实收数量变更）',
                  'Provide review evidence for this dispute amendment',
                )}
                className="del-textarea"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAmending(false)}
                  className="inline-flex h-8 items-center rounded-lg bg-[var(--block)] px-3 text-xs text-[var(--text)]"
                >
                  {L('取消', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void submitAmendment()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{L('保存更正记录', 'Save Amendment')}</span>
                </button>
              </div>
            </div>
          ) : null}

          {/* Records / Amendment History */}
          {frozen.records.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--text-2)]">
                {L('签收与更正审计轨迹', 'POD & Amendment Audit Trail')}
              </div>
              <div className="space-y-1.5">
                {frozen.records.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl bg-[var(--block-2)] p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text)]">
                        {r.attemptType === 'dispute_amendment'
                          ? L('争议更正记录', 'Dispute Amendment')
                          : r.attemptType === 'customer_pod'
                            ? L('客户自助签收', 'Customer Portal Sign-off')
                            : L('现场签收提交', 'Driver POD Submission')}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)]">
                        {r.createdAt.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                    <div className="mt-1 text-[var(--text-2)]">{r.reason}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-[var(--text-3)] truncate">
                      {L('摘要：', 'Digest: ')}
                      {r.podHash}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </DrawerShell>
  )
}

export { AlertTriangle, PackageCheck, Repeat }
