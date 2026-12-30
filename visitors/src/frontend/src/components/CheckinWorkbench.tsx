import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  BellRing,
  Camera,
  CameraOff,
  Car,
  CheckCircle2,
  LogIn,
  LogOut,
  ParkingCircle,
  Printer,
  QrCode,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react'
import jsQR from 'jsqr'
import { AppSelect } from '@/components/AppSelect'
import { SignaturePad } from '@/components/SignaturePad'
import { NdaStatusBadge, VisitStatusBadge } from '@/components/StatusBadge'
import { ApiError, visitorsApi } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  CheckinMatchItem,
  ParkingSpot,
  VisitRecord,
} from '@/lib/types'

export function CheckinWorkbench({
  todayQueue,
  overstayVisits,
  parkingSpots,
  onSelectVisit,
  onPrintBadge,
  onCheckOverstays,
  onChanged,
}: {
  todayQueue: Array<VisitRecord>
  overstayVisits: Array<VisitRecord>
  parkingSpots: Array<ParkingSpot>
  onSelectVisit: (visit: VisitRecord) => void
  onPrintBadge: (visit: VisitRecord) => void
  onCheckOverstays: () => Promise<void>
  onChanged: () => void
}) {
  const { t } = useLocale()
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [matches, setMatches] = useState<Array<CheckinMatchItem>>([])
  const [activeSig, setActiveSig] = useState<Record<string, string>>({})
  const [spotSelection, setSpotSelection] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string>('')
  const [checkingOverstay, setCheckingOverstay] = useState(false)

  // Camera scanner state
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraErr, setCameraErr] = useState('')
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number>(0)

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop()
      streamRef.current = null
    }
    setCameraOn(false)
  }

  useEffect(() => {
    return () => stopCamera()
  }, [])

  const doLookup = async (raw: string) => {
    const q = raw.trim()
    if (!q) return
    setSearching(true)
    setSearched(true)
    try {
      const res = await visitorsApi.lookupCheckin(q)
      setMatches(res.matches)
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : '核验查询失败',
      )
    } finally {
      setSearching(false)
    }
  }

  const startCamera = async () => {
    setCameraErr('')
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraErr(t('checkinCameraUnsupported'))
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      streamRef.current = stream
      setCameraOn(true)
      requestAnimationFrame(() => {
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        void video.play()
        const tick = () => {
          if (!streamRef.current || !videoRef.current) return
          const vid = videoRef.current
          if (vid.readyState >= 2 && vid.videoWidth > 0) {
            const canvas = scanCanvasRef.current
            if (canvas) {
              canvas.width = vid.videoWidth
              canvas.height = vid.videoHeight
              const ctx = canvas.getContext('2d', { willReadFrequently: true })
              if (ctx) {
                ctx.drawImage(vid, 0, 0, canvas.width, canvas.height)
                const imgData = ctx.getImageData(
                  0,
                  0,
                  canvas.width,
                  canvas.height,
                )
                const decoded = jsQR(
                  imgData.data,
                  imgData.width,
                  imgData.height,
                )
                if (decoded?.data) {
                  setQuery(decoded.data)
                  stopCamera()
                  void doLookup(decoded.data)
                  return
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick)
        }
        rafRef.current = requestAnimationFrame(tick)
      })
    } catch {
      setCameraErr(t('checkinCameraUnsupported'))
      stopCamera()
    }
  }

  const handleCheckin = async (visit: VisitRecord, checkInAll = true) => {
    const sig = activeSig[visit.id] || ''
    if (visit.requireNda && !visit.ndaSigned && !sig) {
      void showToast('warning', t('checkinNdaRequiredWarn'))
      return
    }
    setBusyId(visit.id)
    try {
      const chosenSpot = spotSelection[visit.id] || visit.parkingSpotId || ''
      const res = await visitorsApi.checkinVisit(visit.id, {
        signatureData: sig || undefined,
        signerName: visit.visitorName,
        parkingSpotId: chosenSpot || undefined,
        checkInAllCompanions: checkInAll,
      })
      setMatches((prev) =>
        prev.map((m) =>
          m.visit.id === visit.id ? { ...m, visit: res.visit } : m,
        ),
      )
      void showToast(
        'success',
        res.notified ? t('toastCheckedInNotified') : t('toastCheckedIn'),
      )
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : '签入失败',
      )
    } finally {
      setBusyId('')
    }
  }

  const handleCheckout = async (visit: VisitRecord) => {
    const ok = await confirmAction({
      title: t('confirmCheckoutTitle'),
      content: `${visit.visitorName}${visit.parkingSpotCode ? `（将释放车位 ${visit.parkingSpotCode}）` : ''}\n${t('confirmCheckoutDesc')}`,
      okType: 'primary',
    })
    if (!ok) return
    setBusyId(visit.id)
    try {
      const res = await visitorsApi.checkoutVisit(visit.id)
      setMatches((prev) =>
        prev.map((m) =>
          m.visit.id === visit.id ? { ...m, visit: res.visit } : m,
        ),
      )
      void showToast('success', t('toastCheckedOut'))
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : '签离失败',
      )
    } finally {
      setBusyId('')
    }
  }

  const availableSpots = parkingSpots.filter((s) => s.status === 'available')
  const occupiedSpots = parkingSpots.filter((s) => s.status === 'occupied')

  return (
    <div className="space-y-4">
      {/* 置顶超时未签出告警条 */}
      {overstayVisits.length > 0 ? (
        <div className="rounded-2xl bg-[var(--danger-soft)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--danger-text)]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {t('overstayBannerTitle')}（{overstayVisits.length}）
              </span>
            </div>
            <button
              type="button"
              disabled={checkingOverstay}
              onClick={async () => {
                setCheckingOverstay(true)
                try {
                  await onCheckOverstays()
                } finally {
                  setCheckingOverstay(false)
                }
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--danger-text)] hover:opacity-90 disabled:opacity-50"
            >
              <BellRing className="h-3.5 w-3.5 shrink-0" />
              <span>{t('overstayCheckNowBtn')}</span>
            </button>
          </div>
          <div className="space-y-2">
            {overstayVisits.map((ov) => (
              <div
                key={ov.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block)] px-3.5 py-2.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => onSelectVisit(ov)}
                  className="min-w-0 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[var(--text)]">
                      {ov.visitorName}
                    </span>
                    <span className="font-mono text-[var(--primary-text)]">
                      {ov.passCode}
                    </span>
                    <span className="text-[var(--danger-text)]">
                      {ov.overstayReason}
                    </span>
                    {ov.parkingSpotCode ? (
                      <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                        {ov.parkingSpotCode}
                      </span>
                    ) : null}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={busyId === ov.id}
                  onClick={() => void handleCheckout(ov)}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--danger)] px-3 text-xs font-medium text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{t('actionForceCheckout')}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 前台实时车位速览条 */}
      {parkingSpots.length > 0 ? (
        <div className="rounded-2xl bg-[var(--block)] px-4 py-3.5 md:px-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <ParkingCircle className="h-4 w-4 text-[var(--primary-text)]" />
            <span className="font-semibold text-[var(--text)]">
              {t('parkingBannerTitle')}
            </span>
            <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 font-semibold text-[var(--primary-text)] tabular-nums">
              {t('parkingAvailableLabel')} {availableSpots.length}
            </span>
            <span className="rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 font-semibold text-[var(--warning-text)] tabular-nums">
              {t('parkingOccupiedLabel')} {occupiedSpots.length}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {occupiedSpots.slice(0, 4).map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--block-2)] px-2.5 py-1 text-[var(--text-2)]"
              >
                <Car className="h-3 w-3 text-[var(--warning-text)]" />
                <strong className="font-mono text-[var(--text)]">{s.code}</strong>
                <span>{s.currentPlate || s.currentVisitorName}</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* 核验查询与扫码区 */}
      <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('checkinTitle')}
            </h2>
            <p className="text-xs text-[var(--text-3)]">
              {t('checkinSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => (cameraOn ? stopCamera() : void startCamera())}
            className={`inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
              cameraOn
                ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                : 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
            }`}
          >
            {cameraOn ? (
              <CameraOff className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Camera className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {cameraOn ? t('checkinStopCamera') : t('checkinStartCamera')}
            </span>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void doLookup(query)
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('checkinInputPlaceholder')}
              className="vs-input with-icon"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !query.trim()}
            className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vs-hover-primary disabled:opacity-50 whitespace-nowrap"
          >
            <QrCode className="h-3.5 w-3.5 shrink-0" />
            <span>{t('checkinLookupBtn')}</span>
          </button>
        </form>

        {cameraErr ? (
          <div className="rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
            {cameraErr}
          </div>
        ) : null}

        {cameraOn ? (
          <div className="relative mx-auto max-w-sm overflow-hidden rounded-2xl bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              className="block aspect-video w-full object-cover"
            />
            <canvas ref={scanCanvasRef} className="hidden" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-36 w-36 rounded-2xl border-2 border-[var(--brand)]" />
            </div>
          </div>
        ) : null}

        {/* 核验结果展示 */}
        {searched ? (
          matches.length === 0 ? (
            <div className="rounded-xl bg-[var(--block-2)] py-8 text-center text-xs text-[var(--text-3)]">
              {t('checkinNoMatch')}
            </div>
          ) : (
            <div className="space-y-3">
              {matches.map(({ visit, blacklisted, blacklistReason }) => {
                const needNdaHere =
                  visit.status === 'approved' &&
                  visit.requireNda &&
                  !visit.ndaSigned
                const hasGroup = (visit.companions?.length ?? 0) > 0
                const spotOpts = [
                  { value: '', label: t('fieldParkingSpotNone') },
                  ...parkingSpots
                    .filter(
                      (s) =>
                        s.status === 'available' ||
                        s.currentVisitId === visit.id,
                    )
                    .map((s) => ({
                      value: s.id,
                      label: `${s.code}${s.label ? ` · ${s.label}` : ''}`,
                    })),
                ]
                return (
                  <div
                    key={visit.id}
                    className="space-y-3 rounded-2xl bg-[var(--block-2)] p-4"
                  >
                    {blacklisted ? (
                      <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--danger-text)]">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                          {t('checkinBlacklistAlert')}
                          {blacklistReason ? `（${blacklistReason}）` : ''}
                        </span>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold text-[var(--text)]">
                            {visit.visitorName}
                          </span>
                          {visit.companionCount > 1 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                              <Users className="h-3 w-3" />
                              {visit.companionCount}
                              {t('peopleUnit')}
                            </span>
                          ) : null}
                          <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                            {visit.passCode}
                          </span>
                          <VisitStatusBadge status={visit.status} />
                          <NdaStatusBadge
                            requireNda={visit.requireNda}
                            ndaSigned={visit.ndaSigned}
                          />
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
                          <span>{visit.visitorPhone}</span>
                          {visit.visitorCompany ? (
                            <span>{visit.visitorCompany}</span>
                          ) : null}
                          <span>
                            {t('fieldHost')}：{visit.hostName}
                          </span>
                          {visit.plateNumber ? (
                            <span>{visit.plateNumber}</span>
                          ) : null}
                          {visit.parkingSpotCode ? (
                            <span className="font-semibold text-[var(--primary-text)]">
                              {visit.parkingSpotCode}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {(visit.status === 'approved' ||
                          visit.status === 'checked_in') ? (
                          <button
                            type="button"
                            onClick={() => onPrintBadge(visit)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                          >
                            <Printer className="h-3.5 w-3.5 shrink-0" />
                            <span>{t('actionPrintBadge')}</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onSelectVisit(visit)}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                        >
                          {t('actionView')}
                        </button>
                        {visit.status === 'approved' && !blacklisted ? (
                          <button
                            type="button"
                            disabled={busyId === visit.id}
                            onClick={() => void handleCheckin(visit, true)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white vs-hover-primary disabled:opacity-50"
                          >
                            <LogIn className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              {needNdaHere
                                ? t('checkinAndSignBtn')
                                : hasGroup
                                  ? t('actionCheckinGroup')
                                  : t('actionCheckin')}
                            </span>
                          </button>
                        ) : null}
                        {visit.status === 'checked_in' ? (
                          <button
                            type="button"
                            disabled={busyId === visit.id}
                            onClick={() => void handleCheckout(visit)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white vs-hover-primary disabled:opacity-50"
                          >
                            <LogOut className="h-3.5 w-3.5 shrink-0" />
                            <span>{t('actionCheckout')}</span>
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {/* 签入时快捷分配临时停车位 */}
                    {visit.status === 'approved' &&
                    !blacklisted &&
                    spotOpts.length > 1 ? (
                      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--separator)] pt-2.5 text-xs">
                        <ParkingCircle className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                        <span className="text-[var(--text-2)]">
                          {t('fieldParkingSpot')}：
                        </span>
                        <div className="w-56">
                          <AppSelect
                            value={
                              spotSelection[visit.id] ?? visit.parkingSpotId ?? ''
                            }
                            onValueChange={(val) =>
                              setSpotSelection((prev) => ({
                                ...prev,
                                [visit.id]: val,
                              }))
                            }
                            options={spotOpts}
                          />
                        </div>
                      </div>
                    ) : null}

                    {needNdaHere && !blacklisted ? (
                      <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                        <div className="text-xs font-medium text-[var(--warning-text)]">
                          {t('checkinNdaRequiredWarn')}
                        </div>
                        <SignaturePad
                          height={136}
                          onChange={(url) =>
                            setActiveSig((prev) => ({ ...prev, [visit.id]: url }))
                          }
                        />
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )
        ) : null}
      </div>

      {/* 今日待核验与在访队列 */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex items-center justify-between border-b border-[var(--separator)] px-4 py-3.5 md:px-5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('checkinQueueTitle')}
            </h3>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none text-[var(--primary-text)] tabular-nums">
              <span>{todayQueue.length}</span>
            </span>
          </div>
        </div>

        {todayQueue.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-[var(--text-3)]">
            {t('checkinQueueEmpty')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {todayQueue.map((v) => (
              <div
                key={v.id}
                onClick={() => onSelectVisit(v)}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors vs-hover-block md:px-5"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text)]">
                      {v.visitorName}
                    </span>
                    {v.companionCount > 1 ? (
                      <span className="rounded-full bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)] tabular-nums">
                        {v.companionCount}
                        {t('peopleUnit')}
                      </span>
                    ) : null}
                    <span className="font-mono text-xs text-[var(--primary-text)]">
                      {v.passCode}
                    </span>
                    <VisitStatusBadge status={v.status} />
                    <NdaStatusBadge
                      requireNda={v.requireNda}
                      ndaSigned={v.ndaSigned}
                    />
                    {v.parkingSpotCode ? (
                      <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--primary-text)]">
                        {v.parkingSpotCode}
                      </span>
                    ) : null}
                    {v.isOverstay ? (
                      <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                        {t('overstayTag')}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                    <span>{v.visitorCompany || v.visitorPhone}</span>
                    <span>
                      {t('fieldHost')}：{v.hostName}
                    </span>
                    <span className="tabular-nums">
                      {v.expectedAt.replace('T', ' ')}
                    </span>
                  </div>
                </div>

                <div
                  className="flex items-center gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onPrintBadge(v)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] vs-hover-fill hover:text-[var(--text)] whitespace-nowrap"
                  >
                    <Printer className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('actionPrintBadge')}</span>
                  </button>
                  {v.status === 'approved' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery(v.passCode)
                        void doLookup(v.passCode)
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] whitespace-nowrap"
                    >
                      <LogIn className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('actionCheckin')}</span>
                    </button>
                  ) : null}
                  {v.status === 'checked_in' ? (
                    <button
                      type="button"
                      disabled={busyId === v.id}
                      onClick={() => void handleCheckout(v)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] whitespace-nowrap"
                    >
                      <LogOut className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('actionCheckout')}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
