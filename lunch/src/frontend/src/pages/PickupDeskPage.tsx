import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  ScanLine,
  Search,
  UserCheck,
} from 'lucide-react'
import jsQR from 'jsqr'
import { useI18n, mealTypeText, orderStatusText } from '@/lib/i18n'
import type { MealSlotRecord, OrderRecord } from '@/lib/types'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'

export interface PickupDeskPageProps {
  siteId: string
  today: string
}

export function PickupDeskPage({ siteId, today }: PickupDeskPageProps) {
  const { isZh } = useI18n()
  const [codeInput, setCodeInput] = useState('')
  const [order, setOrder] = useState<OrderRecord | null>(null)
  const [selectedPortions, setSelectedPortions] = useState<string[]>([])
  const [verifying, setVerifying] = useState(false)
  const [recentLogs, setRecentLogs] = useState<
    Array<{ code: string; owner: string; count: number; time: string }>
  >([])
  const [todaySlots, setTodaySlots] = useState<MealSlotRecord[]>([])

  // Camera scanning with brief post-scan lock (PRD §5)
  const [cameraOn, setCameraOn] = useState(false)
  const [scanLocked, setScanLocked] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef(0)

  useEffect(() => {
    api
      .listMenus({ siteId, fromDate: today, toDate: today })
      .then((res) => setTodaySlots(res.slots))
      .catch(() => {})
  }, [siteId, today])

  const stopCamera = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setCameraOn(false)
  }

  useEffect(() => () => stopCamera(), [])

  const lookupCode = async (raw: string) => {
    const clean = raw.trim()
    if (!clean) return
    try {
      const res = await api.lookupPickupCode(clean)
      setOrder(res.order)
      const unpicked = res.order.portions
        .filter((p) => p.status === 'ordered' || p.status === 'locked' || p.status === 'ready')
        .map((p) => p.id)
      setSelectedPortions(unpicked)
    } catch (err) {
      setOrder(null)
      await showToast('error', err instanceof Error ? err.message : '未找到该取餐码')
    }
  }

  const handleVerify = async (portionIds?: string[]) => {
    if (!order) return
    const targetIds = portionIds ?? selectedPortions
    if (targetIds.length === 0) {
      await showToast('warning', isZh ? '请至少勾选一份待核销餐品' : 'Select at least one portion')
      return
    }
    setVerifying(true)
    try {
      const res = await api.verifyPickup({
        pickupCode: order.pickupCode,
        portionIds: targetIds,
      })
      setOrder(res.order)
      const remaining = res.order.portions
        .filter((p) => p.status === 'ordered' || p.status === 'locked' || p.status === 'ready')
        .map((p) => p.id)
      setSelectedPortions(remaining)
      setRecentLogs((prev) => [
        {
          code: res.order.pickupCode,
          owner: res.order.ownerName || res.order.guestName,
          count: res.verifiedCount,
          time: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 14),
      ])
      await showToast(
        'success',
        isZh ? `核销成功：${res.verifiedCount} 份` : `Verified ${res.verifiedCount} portion(s)`,
      )
      setCodeInput('')
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '核销失败')
    } finally {
      setVerifying(false)
    }
  }

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      await showToast('warning', isZh ? '当前环境不支持摄像头，请使用扫码枪或手动输入短码' : 'Camera unavailable')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      })
      streamRef.current = stream
      setCameraOn(true)
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          void videoRef.current.play()
        }
        const scanLoop = () => {
          const video = videoRef.current
          const canvas = canvasRef.current
          if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA && !scanLocked) {
            canvas.width = video.videoWidth
            canvas.height = video.videoHeight
            const ctx = canvas.getContext('2d')
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
              const qr = jsQR(imgData.data, imgData.width, imgData.height)
              if (qr?.data) {
                setScanLocked(true)
                setCodeInput(qr.data)
                void lookupCode(qr.data)
                window.setTimeout(() => setScanLocked(false), 1500)
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanLoop)
        }
        rafRef.current = requestAnimationFrame(scanLoop)
      }, 80)
    } catch {
      await showToast('error', isZh ? '无法启动摄像头，请检查权限' : 'Camera permission denied')
    }
  }

  const handleMarkUnclaimed = async (slot: MealSlotRecord) => {
    const ok = await confirmAction({
      title: isZh ? '确认标记未取并结单？' : 'Mark remaining as unclaimed?',
      content: isZh
        ? `将「${slot.serviceDate} ${mealTypeText(slot.mealType, true)}」中所有尚未领取的餐品标记为「未取餐」（按默认规则锁单计费、未领不退），并将餐次置为已结束。`
        : `Mark all unpicked portions in ${slot.serviceDate} as unclaimed and complete the slot.`,
      okType: 'warning',
    })
    if (!ok) return
    try {
      const res = await api.markSlotUnclaimed(slot.id)
      await showToast(
        'success',
        isZh
          ? `已标记 ${res.unclaimedPortions} 份未取餐并结束餐次`
          : `Marked ${res.unclaimedPortions} unclaimed`,
      )
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '操作失败')
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Scanner + Lookup + Portion verification */}
      <div className="space-y-4 lg:col-span-7">
        <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ScanLine className="h-5 w-5 text-[var(--primary-text)]" />
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                {isZh ? '扫码 / 短码核销取餐台' : 'Pickup Verification Desk'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => (cameraOn ? stopCamera() : void startCamera())}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ln-hover-button"
            >
              {cameraOn ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
              <span>{cameraOn ? (isZh ? '关闭镜头' : 'Stop Camera') : isZh ? '摄像头扫码' : 'Camera Scan'}</span>
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              void lookupCode(codeInput)
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder={isZh ? '输入取餐码（如 LC-8K4P2M）或扫码枪直接回车' : 'Enter pickup code (e.g. LC-8K4P2M)'}
              className="ln-input flex-1 font-mono uppercase"
              autoFocus
            />
            <button
              type="submit"
              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary"
            >
              <Search className="h-3.5 w-3.5" />
              <span>{isZh ? '查询' : 'Lookup'}</span>
            </button>
          </form>

          {cameraOn && (
            <div className="relative overflow-hidden rounded-xl bg-black">
              <video ref={videoRef} className="h-56 w-full object-cover" playsInline muted />
              <canvas ref={canvasRef} className="hidden" />
              {scanLocked && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-sm font-medium text-white">
                  {isZh ? '已识别，短暂锁镜防重...' : 'Scanned, brief lock...'}
                </div>
              )}
            </div>
          )}

          {order && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-lg font-bold text-[var(--text)]">
                      {order.pickupCode}
                    </span>
                    <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                      {orderStatusText(order.status, isZh)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--text-2)]">
                    {order.ownerName || order.guestName} · {order.pickupPointName} ·{' '}
                    {mealTypeText(order.mealType, isZh)}
                  </p>
                </div>
                {order.delegateUserid > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-2.5 py-1 text-xs font-medium text-[var(--info-text)]">
                    <UserCheck className="h-3.5 w-3.5" />
                    {isZh ? `代领人：${order.delegateName}` : `Delegate: ${order.delegateName}`}
                  </span>
                )}
              </div>

              <div className="space-y-2">
                {order.portions.map((p) => {
                  const pickable =
                    p.status === 'ordered' || p.status === 'locked' || p.status === 'ready'
                  const checked = selectedPortions.includes(p.id)
                  return (
                    <label
                      key={p.id}
                      className={`flex items-center justify-between gap-3 rounded-lg bg-[var(--block)] px-3 py-2.5 text-xs ${
                        pickable ? 'cursor-pointer' : 'opacity-65'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={!pickable}
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedPortions((prev) => [...prev, p.id])
                            } else {
                              setSelectedPortions((prev) => prev.filter((id) => id !== p.id))
                            }
                          }}
                          className="h-4 w-4 shrink-0 accent-[var(--brand)]"
                        />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--text)]">
                            {p.itemName}
                            {p.optionSelected ? ` · ${p.optionSelected}` : ''}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">{p.vendorName}</div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          p.status === 'picked'
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                        }`}
                      >
                        {p.status === 'picked'
                          ? isZh
                            ? '已核销'
                            : 'Picked'
                          : isZh
                            ? '待领'
                            : 'Pending'}
                      </span>
                    </label>
                  )
                })}
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={verifying || selectedPortions.length === 0}
                  onClick={() => void handleVerify()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary disabled:opacity-45"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {verifying
                      ? isZh
                        ? '核销中...'
                        : 'Verifying...'
                      : isZh
                        ? `确认核销所选（${selectedPortions.length} 份）`
                        : `Verify Selected (${selectedPortions.length})`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: Recent verification log & Mark Unclaimed */}
      <div className="space-y-4 lg:col-span-5">
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
            {isZh ? '本次核销流水' : 'Recent Verifications'}
          </h3>
          {recentLogs.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-3)]">
              {isZh ? '扫码或输入取餐码核销后在此实时记录' : 'Verified pickups appear here'}
            </p>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {recentLogs.map((l, i) => (
                <div key={`${l.code}-${i}`} className="flex items-center justify-between py-2 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-[var(--text)]">{l.code}</span>
                    <span className="ml-2 text-[var(--text-2)]">{l.owner}</span>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="font-medium text-[var(--primary-text)]">+{l.count} 份</span>
                    <span className="ml-2 text-[11px] text-[var(--text-3)]">{l.time}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="mb-3 flex items-center gap-1.5">
            <Clock className="h-4 w-4 text-[var(--warning-text)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {isZh ? '取餐结束 / 滞留未取收口' : 'Close Slot & Mark Unclaimed'}
            </h3>
          </div>
          {todaySlots.length === 0 ? (
            <p className="text-xs text-[var(--text-3)]">{isZh ? '今日暂无餐次' : 'No slots today'}</p>
          ) : (
            <div className="space-y-2">
              {todaySlots.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-medium text-[var(--text)]">
                      {s.serviceDate} · {mealTypeText(s.mealType, isZh)}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {s.pickupStart}–{s.pickupEnd}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={s.status === 'completed' || s.status === 'halted'}
                    onClick={() => void handleMarkUnclaimed(s)}
                    className="inline-flex h-7 items-center rounded-lg bg-[var(--warning-soft)] px-2.5 text-xs font-medium text-[var(--warning-text)] disabled:opacity-45"
                  >
                    {isZh ? '标记未取并结单' : 'Mark Unclaimed'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
