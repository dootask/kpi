import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CarFront,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  KeyRound,
  MapPin,
  Plus,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { TripStatusBadge, UserChip } from '@/components/FleetBadges'
import {
  approveTripApi,
  cancelTripApi,
  checkoutTripApi,
  deleteAttachmentApi,
  fetchTripDetail,
  rejectTripApi,
  returnTripApi,
  signAttachmentApi,
  uploadTripAttachmentApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  fileToBase64,
  formatDateTimeFull,
  formatKm,
  formatMoney,
} from '@/lib/domain'
import {
  confirmAction,
  openDooTaskAddTask,
  previewDooTaskImages,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  TripAttachment,
  TripRequest,
  Vehicle,
  VehicleCondition,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export interface TripDetailDrawerProps {
  tripId: string | null
  vehicles: Array<Vehicle>
  currentUserId: number
  isAdmin: boolean
  onClose: () => void
  onChanged: () => void
}

export function TripDetailDrawer({
  tripId,
  vehicles,
  currentUserId,
  isAdmin,
  onClose,
  onChanged,
}: TripDetailDrawerProps) {
  const { t } = useLocale()
  const open = tripId !== null
  const { rendered, state } = useAnimatedPresence(open, 200)

  const [trip, setTrip] = useState<TripRequest | null>(null)
  const frozenRef = useRef<TripRequest | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  // Admin approval / reassignment state
  const [reassignVehicleId, setReassignVehicleId] = useState('')
  const [assignDriver, setAssignDriver] = useState('')
  const [approvalNote, setApprovalNote] = useState('')

  // Checkout state
  const [startOdo, setStartOdo] = useState('')
  const [checkoutNote, setCheckoutNote] = useState('')

  // Return state
  const [endOdo, setEndOdo] = useState('')
  const [parkingFee, setParkingFee] = useState('0')
  const [tollFee, setTollFee] = useState('0')
  const [fuelFee, setFuelFee] = useState('0')
  const [condition, setCondition] = useState<VehicleCondition>('normal')
  const [returnNote, setReturnNote] = useState('')

  // Photo preview lightbox
  const [previewImg, setPreviewImg] = useState<{
    url: string
    name: string
  } | null>(null)

  useBackLayer(open && !previewImg, onClose)
  useBackLayer(Boolean(previewImg), () => setPreviewImg(null))

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [uploadStage, setUploadStage] = useState<'checkout' | 'return'>('return')

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  async function loadDetail(id: string) {
    setLoading(true)
    try {
      const detail = await fetchTripDetail(id)
      setTrip(detail)
      frozenRef.current = detail
      setReassignVehicleId(detail.vehicleId)
      setAssignDriver(detail.driverName || '')
      setApprovalNote(detail.approvalNote || '')
      setStartOdo(String(detail.vehicleCurrentOdometer || 0))
      setEndOdo(String((detail.startOdometer || detail.vehicleCurrentOdometer || 0) + 20))
      setParkingFee('0')
      setTollFee('0')
      setFuelFee('0')
      setCondition('normal')
      setReturnNote('')
      setCheckoutNote('')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (tripId) {
      void loadDetail(tripId)
    }
  }, [tripId])

  if (!rendered) return null

  // Freeze content while closing so exit animation never flashes blank
  const view = trip ?? frozenRef.current
  const canOperateSelf =
    view !== null && (isAdmin || view.applicantId === currentUserId)

  const vehicleOptions = vehicles.map((v) => ({
    value: v.id,
    label: `${v.plateNo} · ${v.brand} ${v.model} (${t(`veh_${v.status}`)})`,
  }))

  async function handleApprove() {
    if (!view) return
    setBusy(true)
    try {
      const updated = await approveTripApi(view.id, {
        vehicleId: reassignVehicleId || view.vehicleId,
        driverName: assignDriver.trim(),
        approvalNote: approvalNote.trim(),
      })
      setTrip(updated)
      frozenRef.current = updated
      onChanged()
      await showToast('success', '已批准派车并通知申请人')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReject() {
    if (!view) return
    setBusy(true)
    try {
      const updated = await rejectTripApi(
        view.id,
        approvalNote.trim() || '车辆调度紧张，暂无法派车',
      )
      setTrip(updated)
      frozenRef.current = updated
      onChanged()
      await showToast('info', '已驳回该用车申请')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCancel() {
    if (!view) return
    const ok = await confirmAction({
      title: '取消用车申请',
      content: `确定取消派车单 ${view.requestNo} 吗？取消后将立即释放该时段车辆占用。`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const updated = await cancelTripApi(view.id)
      setTrip(updated)
      frozenRef.current = updated
      onChanged()
      await showToast('success', '已取消用车申请')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCheckout() {
    if (!view) return
    const parsed = Number(startOdo)
    if (!Number.isFinite(parsed) || parsed < 0) {
      await showToast('warning', '请填写有效的起始里程读数')
      return
    }
    setBusy(true)
    try {
      const updated = await checkoutTripApi(view.id, {
        startOdometer: Math.round(parsed),
        checkoutNote: checkoutNote.trim(),
      })
      setTrip(updated)
      frozenRef.current = updated
      setEndOdo(String(updated.startOdometer + 20))
      onChanged()
      await showToast('success', '已登记出车领钥匙，祝出行顺利')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReturn() {
    if (!view) return
    const parsedEnd = Number(endOdo)
    if (!Number.isFinite(parsedEnd) || parsedEnd < view.startOdometer) {
      await showToast(
        'warning',
        `结束里程不得小于起始里程（${view.startOdometer} km）`,
      )
      return
    }
    setBusy(true)
    try {
      const updated = await returnTripApi(view.id, {
        endOdometer: Math.round(parsedEnd),
        parkingFee: Math.max(0, Number(parkingFee) || 0),
        tollFee: Math.max(0, Number(tollFee) || 0),
        fuelFee: Math.max(0, Number(fuelFee) || 0),
        vehicleCondition: condition,
        returnNote: returnNote.trim(),
      })
      setTrip(updated)
      frozenRef.current = updated
      onChanged()
      await showToast(
        'success',
        `还车登记完成，本次行驶 ${updated.tripDistanceKm} km`,
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !view) return
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      await showToast('error', '仅支持上传 JPG / PNG / WebP 车况照片')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      await showToast('error', '单张照片不能超过 10 MB')
      return
    }
    setBusy(true)
    try {
      const contentBase64 = await fileToBase64(file)
      await uploadTripAttachmentApi(view.id, {
        filename: file.name,
        mime: file.type || 'image/jpeg',
        stage: uploadStage,
        contentBase64,
      })
      await loadDetail(view.id)
      await showToast('success', '车况照片已安全留证')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handlePreviewAttachment(att: TripAttachment) {
    try {
      const signed = await signAttachmentApi(att.id, true)
      const handled = await previewDooTaskImages([signed.url], 0)
      if (!handled) {
        setPreviewImg({ url: signed.url, name: att.filename })
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteAttachment(att: TripAttachment) {
    if (!view) return
    const ok = await confirmAction({
      title: '删除留证照片',
      content: `确定删除照片 ${att.filename} 吗？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteAttachmentApi(att.id)
      await loadDetail(view.id)
      await showToast('success', '照片已删除')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleCreateRepairTask() {
    if (!view) return
    const res = await openDooTaskAddTask({
      name: `[车队维修] ${view.plateNo} 还车异常检修`,
      content: [
        `派车单号：${view.requestNo}`,
        `车辆：${view.plateNo} ${view.vehicleBrand} ${view.vehicleModel}`,
        `用车人：${view.applicantName}`,
        `还车车况：${t(`cond_${view.vehicleCondition}`)}`,
        `车况说明：${view.returnNote || '无补充说明'}`,
        `当前总里程：${view.endOdometer} km`,
      ].join('\n'),
      projectId: view.projectId > 0 ? view.projectId : undefined,
    })
    if (res === 'unsupported') {
      await showToast('info', '请在工作台内使用一键创建任务')
    }
  }

  const steps = [
    { key: 'pending', label: '提交申请', done: true },
    {
      key: 'approved',
      label: '审批派车',
      done:
        view !== null &&
        ['approved', 'in_use', 'returned'].includes(view.status),
    },
    {
      key: 'in_use',
      label: '出车领钥匙',
      done: view !== null && ['in_use', 'returned'].includes(view.status),
    },
    {
      key: 'returned',
      label: '归还登记',
      done: view !== null && view.status === 'returned',
    },
  ]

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

      <aside
        data-state={state}
        className="fl-drawer-panel relative z-10 flex h-full w-full max-w-xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <header className="fl-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition fl-hover-fill hover:text-[var(--text)]"
            aria-label={t('close')}
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-[14px] font-semibold text-[var(--text)]">
                {view?.requestNo || '派车单详情'}
              </span>
              {view && <TripStatusBadge status={view.status} />}
            </div>
          </div>
        </header>

        <div className="fl-safe-bottom flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-5">
          {!view && loading ? (
            <div className="py-12 text-center text-xs text-[var(--text-3)]">
              加载中...
            </div>
          ) : view ? (
            <>
              {/* Lifecycle Stepper */}
              <div className="rounded-2xl bg-[var(--block-2)] p-3.5">
                <div className="grid grid-cols-4 gap-2">
                  {steps.map((s, idx) => (
                    <div key={s.key} className="flex flex-col items-center gap-1">
                      <span
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold leading-none tabular-nums ${
                          s.done
                            ? 'bg-[var(--brand)] text-white'
                            : 'bg-[var(--fill)] text-[var(--text-3)]'
                        }`}
                      >
                        <span>{idx + 1}</span>
                      </span>
                      <span
                        className={`text-center text-[11px] ${
                          s.done
                            ? 'font-medium text-[var(--text)]'
                            : 'text-[var(--text-3)]'
                        }`}
                      >
                        {s.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Trip Summary */}
              <div className="space-y-2.5 rounded-2xl bg-[var(--block-2)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                      <CarFront className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-[var(--text)]">
                        {view.plateNo} · {view.vehicleBrand} {view.vehicleModel}
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        当前仪表盘：{formatKm(view.vehicleCurrentOdometer)}
                      </div>
                    </div>
                  </div>
                  <UserChip
                    userid={view.applicantId}
                    name={view.applicantName}
                    avatar={view.applicantAvatar}
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 pt-1 text-xs text-[var(--text-2)] sm:grid-cols-2">
                  <div className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                    <span className="tabular-nums">
                      {formatDateTimeFull(view.startAt)} ~{' '}
                      {formatDateTimeFull(view.endAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                    <span>
                      {view.passengers} 人 ·{' '}
                      {view.needDriver ? t('needDriverBadge') : t('selfDriveBadge')}
                      {view.driverName ? `（${view.driverName}）` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 sm:col-span-2">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                    <span>
                      {view.origin} → {view.destination}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text)]">
                  <span className="text-[var(--text-3)]">用车事由：</span>
                  {view.purpose}
                </div>

                {(view.department || view.projectName) && (
                  <div className="flex flex-wrap gap-2 text-[11px] text-[var(--text-3)]">
                    {view.department && (
                      <span className="rounded-md bg-[var(--fill)] px-2 py-0.5">
                        部门：{view.department}
                      </span>
                    )}
                    {view.projectName && (
                      <span className="rounded-md bg-[var(--info-soft)] px-2 py-0.5 text-[var(--info-text)]">
                        关联项目：{view.projectName}
                      </span>
                    )}
                  </div>
                )}

                {view.approvalNote && (
                  <div className="rounded-xl bg-[var(--info-soft)] px-3 py-2 text-xs text-[var(--info-text)]">
                    调度审批意见（{view.approverName || '管理员'}）：
                    {view.approvalNote}
                  </div>
                )}
              </div>

              {/* Admin Approve / Reassign / Reject Section */}
              {isAdmin && view.status === 'pending' && (
                <div className="space-y-3 rounded-2xl bg-[var(--block-2)] p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                    <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
                    <span>车队管理员审批与调度派车</span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        指派/改派车辆
                      </label>
                      <AppSelect
                        value={reassignVehicleId}
                        onValueChange={setReassignVehicleId}
                        options={vehicleOptions}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        指派驾驶人/专职司机
                      </label>
                      <input
                        type="text"
                        value={assignDriver}
                        onChange={(e) => setAssignDriver(e.target.value)}
                        placeholder="如：王师傅（专职司机）"
                        className="fl-input"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                      审批 / 驳回备注
                    </label>
                    <input
                      type="text"
                      value={approvalNote}
                      onChange={(e) => setApprovalNote(e.target.value)}
                      placeholder="填写派车提示或驳回原因"
                      className="fl-input"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleApprove}
                      className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground transition fl-hover-primary disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t('approveDispatch')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleReject}
                      className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-4 text-xs font-medium text-[var(--danger-text)] transition hover:opacity-90 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {t('rejectTrip')}
                    </button>
                  </div>
                </div>
              )}

              {/* Checkout Section */}
              {canOperateSelf && view.status === 'approved' && (
                <div className="space-y-3 rounded-2xl bg-[var(--block-2)] p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                    <KeyRound className="h-4 w-4 text-[var(--info-text)]" />
                    <span>出车领钥匙登记</span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        起始里程表读数 (km)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={startOdo}
                        onChange={(e) => setStartOdo(e.target.value)}
                        className="fl-input tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        领车车况备注
                      </label>
                      <input
                        type="text"
                        value={checkoutNote}
                        onChange={(e) => setCheckoutNote(e.target.value)}
                        placeholder="如：已领钥匙油卡，满电/半箱油"
                        className="fl-input"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCheckout}
                    className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground transition fl-hover-primary disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {t('checkoutKey')}
                  </button>
                </div>
              )}

              {/* Return Vehicle Section */}
              {canOperateSelf && view.status === 'in_use' && (
                <div className="space-y-3 rounded-2xl bg-[var(--block-2)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                      <ClipboardCheck className="h-4 w-4 text-[var(--primary-text)]" />
                      <span>归还登记与里程/费用核算</span>
                    </div>
                    <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                      起始里程：{formatKm(view.startOdometer)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        结束里程 (km) *
                      </label>
                      <input
                        type="number"
                        min={view.startOdometer}
                        value={endOdo}
                        onChange={(e) => setEndOdo(e.target.value)}
                        className="fl-input tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        还车车况检查
                      </label>
                      <AppSelect
                        value={condition}
                        onValueChange={(v) => setCondition(v as VehicleCondition)}
                        options={[
                          { value: 'normal', label: t('cond_normal') },
                          { value: 'minor_issue', label: t('cond_minor_issue') },
                          { value: 'damaged', label: t('cond_damaged') },
                        ]}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        停车费 (元)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={parkingFee}
                        onChange={(e) => setParkingFee(e.target.value)}
                        className="fl-input tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        过路费 (元)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={tollFee}
                        onChange={(e) => setTollFee(e.target.value)}
                        className="fl-input tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        途中油电 (元)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={fuelFee}
                        onChange={(e) => setFuelFee(e.target.value)}
                        className="fl-input tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                      还车说明 / 停放车位
                    </label>
                    <input
                      type="text"
                      value={returnNote}
                      onChange={(e) => setReturnNote(e.target.value)}
                      placeholder="如：已停回 B2-18 车位并归还钥匙"
                      className="fl-input"
                    />
                  </div>

                  {condition === 'damaged' && (
                    <div className="flex items-center gap-2 rounded-xl bg-[var(--danger-soft)] p-2.5 text-[11px] text-[var(--danger-text)]">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        选择「受损需维修」后，提交还车将自动把车辆状态切换为维修中并通知车队管理员。
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReturn}
                    className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-full bg-primary px-5 text-xs font-medium text-primary-foreground transition fl-hover-primary disabled:opacity-50"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    {t('returnVehicle')}
                  </button>
                </div>
              )}

              {/* Mileage & Fee Summary (if checked out or returned) */}
              {(view.checkoutAt > 0 || view.returnAt > 0) && (
                <div className="space-y-2 rounded-2xl bg-[var(--block-2)] p-4 text-xs">
                  <div className="font-semibold text-[var(--text)]">
                    里程与费用记录
                  </div>
                  <div className="grid grid-cols-3 gap-2 tabular-nums">
                    <div className="rounded-xl bg-[var(--fill)] p-2.5">
                      <div className="text-[11px] text-[var(--text-3)]">
                        起始里程
                      </div>
                      <div className="mt-0.5 font-semibold text-[var(--text)]">
                        {formatKm(view.startOdometer)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[var(--fill)] p-2.5">
                      <div className="text-[11px] text-[var(--text-3)]">
                        结束里程
                      </div>
                      <div className="mt-0.5 font-semibold text-[var(--text)]">
                        {view.endOdometer > 0 ? formatKm(view.endOdometer) : '-'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[var(--fill)] p-2.5">
                      <div className="text-[11px] text-[var(--text-3)]">
                        本次行驶
                      </div>
                      <div className="mt-0.5 font-semibold text-[var(--primary-text)]">
                        {view.tripDistanceKm > 0
                          ? `+${formatKm(view.tripDistanceKm)}`
                          : '-'}
                      </div>
                    </div>
                  </div>
                  {view.returnAt > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--text-2)]">
                      <span>
                        停车 {formatMoney(view.parkingFee)} · 过路{' '}
                        {formatMoney(view.tollFee)} · 油电{' '}
                        {formatMoney(view.fuelFee)}
                      </span>
                      <span
                        className={
                          view.vehicleCondition === 'damaged'
                            ? 'font-semibold text-[var(--danger-text)]'
                            : 'text-[var(--text-2)]'
                        }
                      >
                        车况：{t(`cond_${view.vehicleCondition}`)}
                      </span>
                    </div>
                  )}
                  {view.returnNote && (
                    <div className="text-[11px] text-[var(--text-2)]">
                      还车备注：{view.returnNote}
                    </div>
                  )}
                  {view.status === 'returned' &&
                    view.vehicleCondition !== 'normal' && (
                      <button
                        type="button"
                        onClick={handleCreateRepairTask}
                        className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] transition hover:opacity-90"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        一键创建车辆检修任务
                      </button>
                    )}
                </div>
              )}

              {/* Photo Evidence (Dashboard / Exterior) */}
              <div className="space-y-2.5 rounded-2xl bg-[var(--block-2)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Camera className="h-4 w-4 text-[var(--text-2)]" />
                    <span>仪表盘与外观留证照片 ({view.attachments?.length ?? 0})</span>
                  </div>
                  {canOperateSelf &&
                    ['approved', 'in_use', 'returned'].includes(view.status) && (
                      <div className="flex items-center gap-1.5">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={handleFileSelected}
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setUploadStage(
                              view.status === 'approved' ? 'checkout' : 'return',
                            )
                            fileInputRef.current?.click()
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)]"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          {t('uploadPhoto')}
                        </button>
                      </div>
                    )}
                </div>

                {!view.attachments || view.attachments.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-3)]">
                    支持上传出车/还车仪表盘与外观照片（仅限 JPG/PNG/WebP，60 秒一次性安全短链预览）
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {view.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-[var(--text)]">
                            {att.filename}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {att.stage === 'checkout' ? '出车留证' : '还车留证'} ·{' '}
                            {(att.sizeBytes / 1024).toFixed(1)} KB
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handlePreviewAttachment(att)}
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text)] transition fl-hover-fill"
                          >
                            <Eye className="h-3 w-3" />
                            {t('previewPhoto')}
                          </button>
                          {(isAdmin || att.uploadedBy === currentUserId) && (
                            <button
                              type="button"
                              onClick={() => handleDeleteAttachment(att)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-3)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Cancel Trip Action */}
              {canOperateSelf &&
                (view.status === 'pending' || view.status === 'approved') && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCancel}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--danger-text)] transition hover:bg-[var(--danger-soft)]"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {t('cancelTrip')}
                    </button>
                  </div>
                )}
            </>
          ) : null}
        </div>
      </aside>

      {/* Signed 60s Image Preview Lightbox */}
      {previewImg && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
          onClick={() => setPreviewImg(null)}
        >
          <div
            className="relative flex max-h-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-[var(--block)] p-3"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex shrink-0 items-center justify-between gap-4 px-1">
              <span className="truncate text-xs font-medium text-[var(--text)]">
                {previewImg.name}
              </span>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <img
                src={previewImg.url}
                alt={previewImg.name}
                className="mx-auto max-h-full max-w-full rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
