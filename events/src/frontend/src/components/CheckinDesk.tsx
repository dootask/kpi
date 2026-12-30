import { useCallback, useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import {
  AlertTriangle,
  Award,
  Camera,
  CameraOff,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Gift,
  Monitor,
  QrCode,
  ScanLine,
  Search,
  Star,
  UserCheck,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { RegStatusBadge } from '@/components/EventBadges'
import { LotteryModal } from '@/components/LotteryModal'
import { UserAvatar } from '@/components/UserAvatar'
import {
  ApiError,
  approveRegistration,
  checkinTicket,
  downloadEventCsv,
  downloadEventXls,
  fetchEventRegistrations,
  undoCheckin,
} from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { buildCertificateUrl, buildWallUrl } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type {
  EventRecord,
  EventStats,
  FeedbackSummary,
  LotteryDrawRecord,
  RegistrationRecord,
} from '@/lib/types'
import { formatTimestamp } from '@/lib/utils'

interface CheckinDeskProps {
  events: Array<EventRecord>
  selectedEventId: string
  onSelectEventId: (id: string) => void
  onOpenTicket: (reg: RegistrationRecord, ev: EventRecord) => void
  onMutated: () => void
}

interface ScanFeedback {
  kind: 'success' | 'duplicate' | 'error'
  title: string
  detail: string
  reg?: RegistrationRecord
}

export function CheckinDesk({
  events,
  selectedEventId,
  onSelectEventId,
  onOpenTicket,
  onMutated,
}: CheckinDeskProps) {
  const { t, locale } = useLocale()
  const [regs, setRegs] = useState<Array<RegistrationRecord>>([])
  const [stats, setStats] = useState<EventStats | null>(null)
  const [fbSummary, setFbSummary] = useState<FeedbackSummary | null>(null)
  const [draws, setDraws] = useState<Array<LotteryDrawRecord>>([])
  const [lotteryOpen, setLotteryOpen] = useState(false)
  const [filter, setFilter] = useState<
    'all' | 'unchecked' | 'checked' | 'waitlisted' | 'pending'
  >('all')
  const [ticketTypeFilter, setTicketTypeFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [ticketInput, setTicketInput] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null)

  // Camera scanning state
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number>(0)
  const lastScannedRef = useRef<{ code: string; at: number }>({
    code: '',
    at: 0,
  })

  const currentEvent =
    events.find((e) => e.id === selectedEventId) ?? events[0] ?? null

  useEffect(() => {
    if (!selectedEventId && events.length > 0) {
      onSelectEventId(events[0].id)
    }
  }, [selectedEventId, events, onSelectEventId])

  useEffect(() => {
    setTicketTypeFilter('all')
  }, [currentEvent?.id])

  const loadList = useCallback(async () => {
    if (!currentEvent) return
    try {
      const res = await fetchEventRegistrations(currentEvent.id)
      setRegs(res.registrations)
      setStats(res.stats)
      setFbSummary(res.feedbackSummary)
      setDraws(res.lotteryDraws ?? [])
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '加载失败')
    }
  }, [currentEvent])

  useEffect(() => {
    void loadList()
  }, [loadList])

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop()
      streamRef.current = null
    }
    setCameraActive(false)
  }, [])

  useEffect(() => () => stopCamera(), [stopCamera])

  const verifyCode = useCallback(
    async (rawCode: string, registrationId?: string) => {
      if (!currentEvent) return
      const trimmed = rawCode.trim()
      if (!trimmed && !registrationId) return
      setVerifying(true)
      try {
        const res = await checkinTicket({
          eventId: currentEvent.id,
          ticketCode: trimmed,
          registrationId,
        })
        setFeedback({
          kind: 'success',
          title: `${t('checkinSuccessTitle')} · ${res.registration.name}`,
          detail: `${res.registration.ticketCode} · ${t('checkinDoneAt')} ${formatTimestamp(res.registration.checkedInAt, locale)}`,
          reg: res.registration,
        })
        setStats(res.stats)
        setTicketInput('')
        await loadList()
        onMutated()
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ALREADY_CHECKED_IN') {
          const dupReg = err.data?.registration as
            | RegistrationRecord
            | undefined
          setFeedback({
            kind: 'duplicate',
            title: `${t('checkinDuplicateTitle')}${dupReg ? ` · ${dupReg.name}` : ''}`,
            detail: dupReg
              ? `${dupReg.ticketCode} · ${t('checkinDoneAt')} ${formatTimestamp(dupReg.checkedInAt, locale)}${dupReg.checkedInByName ? ` (${t('checkinOperator')}: ${dupReg.checkedInByName})` : ''}`
              : err.message,
            reg: dupReg,
          })
        } else {
          setFeedback({
            kind: 'error',
            title: t('checkinErrorTitle'),
            detail: err instanceof Error ? err.message : '核销失败',
          })
        }
      } finally {
        setVerifying(false)
      }
    },
    [currentEvent, loadList, locale, onMutated, t],
  )

  async function startCamera() {
    setCameraError('')
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCameraError(t('scannerCameraUnsupported'))
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      })
      streamRef.current = stream
      setCameraActive(true)
      window.requestAnimationFrame(() => {
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        void video.play().catch(() => {})

        const scanFrame = () => {
          if (!streamRef.current || !videoRef.current) return
          const v = videoRef.current
          if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            const canvas = canvasRef.current
            if (canvas) {
              canvas.width = v.videoWidth
              canvas.height = v.videoHeight
              const ctx = canvas.getContext('2d', { willReadFrequently: true })
              if (ctx) {
                ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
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
                  const now = Date.now()
                  if (
                    decoded.data !== lastScannedRef.current.code ||
                    now - lastScannedRef.current.at > 2500
                  ) {
                    lastScannedRef.current = { code: decoded.data, at: now }
                    void verifyCode(decoded.data)
                  }
                }
              }
            }
          }
          rafRef.current = window.requestAnimationFrame(scanFrame)
        }
        rafRef.current = window.requestAnimationFrame(scanFrame)
      })
    } catch {
      setCameraError(t('scannerCameraUnsupported'))
      stopCamera()
    }
  }

  async function handleUndo(reg: RegistrationRecord) {
    if (!currentEvent) return
    const ok = await confirmAction({
      title: t('confirmUndoCheckinTitle'),
      content: t('confirmUndoCheckinDesc', { name: reg.name }),
      okType: 'warning',
    })
    if (!ok) return
    try {
      await undoCheckin(currentEvent.id, reg.id)
      void showToast('success', locale === 'zh' ? '已撤销签到' : 'Undone')
      await loadList()
      onMutated()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '操作失败')
    }
  }

  async function handleApprove(reg: RegistrationRecord) {
    if (!currentEvent) return
    try {
      await approveRegistration(currentEvent.id, reg.id)
      void showToast(
        'success',
        locale === 'zh' ? '已审核通过并生成门票' : 'Approved',
      )
      await loadList()
      onMutated()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '操作失败')
    }
  }

  const filteredRegs = regs.filter((r) => {
    if (filter === 'unchecked' && (r.status !== 'approved' || r.checkedIn)) {
      return false
    }
    if (filter === 'checked' && !r.checkedIn) return false
    if (filter === 'waitlisted' && r.status !== 'waitlisted') return false
    if (filter === 'pending' && r.status !== 'pending') return false
    if (ticketTypeFilter !== 'all' && r.ticketTypeId !== ticketTypeFilter) {
      return false
    }
    const kw = search.trim().toLowerCase()
    if (kw) {
      const hay =
        `${r.name} ${r.phone} ${r.email} ${r.company} ${r.department} ${r.ticketCode} ${r.ticketTypeName} ${r.groupCode}`.toLowerCase()
      if (!hay.includes(kw)) return false
    }
    return true
  })

  if (!currentEvent) {
    return (
      <div className="rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
        <p className="text-sm font-medium text-[var(--text)]">
          {t('noEventsTitle')}
        </p>
      </div>
    )
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const wallUrl = buildWallUrl(origin, currentEvent.slug, currentEvent.wallKey)
  const rate = stats?.checkinRate ?? 0
  const ticketTypes = currentEvent.ticketTypes ?? []

  return (
    <div className="space-y-4">
      {/* 活动选择 + 投屏大屏 / 现场抽奖 / 双格式导出 */}
      <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <span className="shrink-0 text-xs font-medium text-[var(--text-3)]">
              {t('checkinSelectEvent')}
            </span>
            <div className="w-full max-w-md min-w-0">
              <AppSelect
                value={currentEvent.id}
                onValueChange={onSelectEventId}
                options={events.map((ev) => ({
                  value: ev.id,
                  label: `${ev.title} (${ev.stats?.checkedIn ?? 0}/${ev.stats?.approved ?? 0})`,
                }))}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {currentEvent.status !== 'draft' && (
              <a
                href={wallUrl}
                target="_blank"
                rel="noreferrer"
                data-slot="open-wall-btn"
                className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
              >
                <Monitor className="h-3.5 w-3.5" />
                <span>{t('welcomeWallBtn')}</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setLotteryOpen(true)}
              data-slot="open-lottery-btn"
              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] transition-colors"
            >
              <Gift className="h-3.5 w-3.5" />
              <span>{t('lotteryBtn')}</span>
              {draws.length > 0 && (
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-black/[0.08] px-1 text-[11px] font-semibold leading-none tabular-nums dark:bg-white/[0.12]">
                  <span>{draws.length}</span>
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                void downloadEventCsv(
                  currentEvent.id,
                  `${currentEvent.slug}-checkin.csv`,
                )
              }
              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('exportMenuCsv')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void downloadEventXls(
                  currentEvent.id,
                  `${currentEvent.slug}-checkin.xls`,
                )
              }
              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>{t('exportMenuXls')}</span>
            </button>
          </div>
        </div>

        {/* 统计数字 + 满意度分 + 签到率进度条 */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl bg-[var(--block-2)] p-3">
            <div className="text-[11px] text-[var(--text-3)]">
              {t('checkinTotalApproved')}
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text)]">
              {stats?.approved ?? 0}
            </div>
          </div>
          <div className="rounded-xl bg-[var(--block-2)] p-3">
            <div className="text-[11px] text-[var(--text-3)]">
              {t('checkinCheckedIn')}
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--primary-text)]">
              {stats?.checkedIn ?? 0}
            </div>
          </div>
          <div className="rounded-xl bg-[var(--block-2)] p-3">
            <div className="text-[11px] text-[var(--text-3)]">
              {t('checkinUnchecked')}
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--info-text)]">
              {stats?.uncheckedIn ?? 0}
            </div>
          </div>
          <div className="rounded-xl bg-[var(--block-2)] p-3">
            <div className="text-[11px] text-[var(--text-3)]">
              {t('checkinWaitlisted')}
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--warning-text)]">
              {stats?.waitlisted ?? 0}
            </div>
          </div>
          <div className="rounded-xl bg-[var(--block-2)] p-3">
            <div className="text-[11px] text-[var(--text-3)]">
              {t('checkinRateLabel')}
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text)]">
              {rate}%
            </div>
          </div>
          <div className="rounded-xl bg-[var(--block-2)] p-3">
            <div className="text-[11px] text-[var(--text-3)]">
              {t('feedbackAvgLabel')}
            </div>
            <div className="mt-1 flex items-center gap-1 text-xl font-semibold tabular-nums text-[var(--text)]">
              <Star className="h-4 w-4 fill-[#F5A524] text-[#F5A524]" />
              <span>
                {fbSummary && fbSummary.count > 0
                  ? fbSummary.averageRating.toFixed(1)
                  : '—'}
              </span>
              {fbSummary && fbSummary.count > 0 && (
                <span className="text-xs font-normal text-[var(--text-3)]">
                  ({fbSummary.count})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-3">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
            <div
              className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-300"
              style={{ width: `${Math.min(100, Math.max(0, rate))}%` }}
            />
          </div>
        </div>
      </div>

      {/* 扫码与快捷票号核销卡 */}
      <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ScanLine className="h-4 w-4 text-[var(--primary-text)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('scannerTitle')}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => (cameraActive ? stopCamera() : void startCamera())}
            className={`inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors ${
              cameraActive
                ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                : 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
            }`}
          >
            {cameraActive ? (
              <>
                <CameraOff className="h-3.5 w-3.5" />
                <span>{t('scannerStopCamera')}</span>
              </>
            ) : (
              <>
                <Camera className="h-3.5 w-3.5" />
                <span>{t('scannerStartCamera')}</span>
              </>
            )}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void verifyCode(ticketInput)
          }}
          className="mt-3 flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="text"
            value={ticketInput}
            onChange={(e) => setTicketInput(e.target.value)}
            placeholder={t('scannerInputPlaceholder')}
            className="ev-input flex-1 font-mono"
          />
          <button
            type="submit"
            disabled={verifying || !ticketInput.trim()}
            className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ev-hover-primary disabled:opacity-50"
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span>{t('scannerVerifyBtn')}</span>
          </button>
        </form>

        {cameraActive && (
          <div className="mt-3 overflow-hidden rounded-xl bg-black/90 p-3 text-center">
            <div className="relative mx-auto max-w-sm overflow-hidden rounded-lg">
              <video
                ref={videoRef}
                playsInline
                muted
                className="aspect-video w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-36 w-36 rounded-2xl border-2 border-[var(--brand)] shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" />
              </div>
            </div>
            <canvas ref={canvasRef} className="hidden" />
            <p className="mt-2 text-xs text-white/80">
              {t('scannerCameraActive')}
            </p>
          </div>
        )}

        {cameraError && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{cameraError}</span>
          </div>
        )}

        {feedback && (
          <div
            data-slot="checkin-feedback"
            className={`mt-3 flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-xs ${
              feedback.kind === 'success'
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : feedback.kind === 'duplicate'
                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                  : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
            }`}
          >
            {feedback.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : feedback.kind === 'duplicate' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{feedback.title}</div>
              <div className="mt-0.5 opacity-90">{feedback.detail}</div>
            </div>
          </div>
        )}
      </div>

      {/* 名单检索与一键核销表 */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex flex-col gap-3 border-b border-[var(--separator)] p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', t('checkinFilterAll'), regs.length],
                ['unchecked', t('checkinFilterUnchecked'), stats?.uncheckedIn ?? 0],
                ['checked', t('checkinFilterChecked'), stats?.checkedIn ?? 0],
                ['waitlisted', t('checkinFilterWaitlisted'), stats?.waitlisted ?? 0],
                ['pending', t('checkinFilterPending'), stats?.pending ?? 0],
              ] as const
            ).map(([key, label, cnt]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors select-none ${
                  filter === key
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)] ev-hover-fill'
                }`}
              >
                <span>{label}</span>
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-black/[0.06] px-1 text-[11px] font-semibold leading-none tabular-nums dark:bg-white/[0.1]">
                  <span>{cnt}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ticketTypes.length > 0 && (
              <AppSelect
                variant="pill"
                value={ticketTypeFilter}
                onValueChange={setTicketTypeFilter}
                options={[
                  { value: 'all', label: t('allTicketTypes') },
                  ...ticketTypes.map((tt) => ({
                    value: tt.id,
                    label: tt.name,
                  })),
                ]}
              />
            )}
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('searchRegsPlaceholder')}
                className="ev-input pl-9"
              />
            </div>
          </div>
        </div>

        {filteredRegs.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-[var(--text-3)]">
            {t('noRegsTitle')}
          </div>
        ) : (
          <>
            {/* 桌面表格 */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                    <th className="py-2.5 pr-3 pl-4 whitespace-nowrap">
                      {t('colAttendee')}
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      {t('colContact')}
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      {t('colStatus')}
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      {t('colTicket')}
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      {t('colCheckin')}
                    </th>
                    <th className="py-2.5 pr-4 pl-3 text-right whitespace-nowrap">
                      {t('colActions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {filteredRegs.map((reg) => (
                    <tr
                      key={reg.id}
                      className="transition-colors ev-row-hover"
                    >
                      <td className="py-3 pr-3 pl-4 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <UserAvatar
                            name={reg.name}
                            userid={reg.userid}
                            size="sm"
                          />
                          <div>
                            <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                              <span>{reg.name}</span>
                              {reg.groupCode && (
                                <span className="inline-flex h-4 items-center rounded bg-[var(--info-soft)] px-1.5 font-mono text-[10px] font-medium text-[var(--info-text)]">
                                  {reg.isCompanion
                                    ? t('companionTag')
                                    : reg.groupCode}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {t(`source_${reg.source}`)}
                              {reg.ticketTypeName
                                ? ` · ${reg.ticketTypeName}`
                                : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs text-[var(--text-2)]">
                        <div>{reg.phone || reg.email || '—'}</div>
                        {(reg.company || reg.department) && (
                          <div className="text-[11px] text-[var(--text-3)]">
                            {[reg.company, reg.department]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <RegStatusBadge
                          status={reg.status}
                          waitlistPosition={reg.waitlistPosition}
                        />
                      </td>
                      <td className="px-3 py-3 font-mono text-xs whitespace-nowrap text-[var(--text-2)]">
                        {reg.ticketCode || '—'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {reg.checkedIn ? (
                          <div>
                            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]">
                              <CheckCircle2 className="h-3 w-3" />
                              {t('checkedInBadge')}
                            </span>
                            <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-3)]">
                              {formatTimestamp(reg.checkedInAt, locale)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--text-3)]">
                            {reg.status === 'approved'
                              ? t('uncheckedBadge')
                              : '—'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 pl-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {reg.checkedIn &&
                            currentEvent.enableCertificate &&
                            reg.ticketCode && (
                              <a
                                href={buildCertificateUrl(
                                  origin,
                                  reg.ticketCode,
                                )}
                                target="_blank"
                                rel="noreferrer"
                                title={t('viewCertificate')}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft)]"
                              >
                                <Award className="h-3.5 w-3.5" />
                              </a>
                            )}
                          {reg.status === 'approved' && reg.ticketCode && (
                            <button
                              type="button"
                              onClick={() => onOpenTicket(reg, currentEvent)}
                              title={t('viewTicket')}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors ev-hover-fill"
                            >
                              <QrCode className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {reg.status === 'approved' && !reg.checkedIn && (
                            <button
                              type="button"
                              onClick={() =>
                                void verifyCode(reg.ticketCode, reg.id)
                              }
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white transition-colors ev-hover-primary"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              <span>{t('actionCheckin')}</span>
                            </button>
                          )}
                          {reg.status === 'approved' && reg.checkedIn && (
                            <button
                              type="button"
                              onClick={() => void handleUndo(reg)}
                              className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] transition-colors ev-hover-fill"
                            >
                              {t('actionUndoCheckin')}
                            </button>
                          )}
                          {reg.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => void handleApprove(reg)}
                              className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                            >
                              {t('actionApprove')}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 移动端色块卡片（<768px） */}
            <div className="divide-y divide-[var(--separator)] md:hidden">
              {filteredRegs.map((reg) => (
                <div key={reg.id} className="space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserAvatar
                        name={reg.name}
                        userid={reg.userid}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--text)]">
                          {reg.name}
                        </div>
                        <div className="text-xs text-[var(--text-3)]">
                          {reg.phone || reg.email || t(`source_${reg.source}`)}
                          {reg.ticketTypeName ? ` · ${reg.ticketTypeName}` : ''}
                        </div>
                      </div>
                    </div>
                    <RegStatusBadge
                      status={reg.status}
                      waitlistPosition={reg.waitlistPosition}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-mono text-xs text-[var(--text-2)]">
                      {reg.ticketCode || '—'}
                    </div>
                    <div className="flex items-center gap-2">
                      {reg.status === 'approved' && !reg.checkedIn && (
                        <button
                          type="button"
                          onClick={() =>
                            void verifyCode(reg.ticketCode, reg.id)
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>{t('actionCheckin')}</span>
                        </button>
                      )}
                      {reg.status === 'approved' && reg.checkedIn && (
                        <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t('checkedInBadge')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* 现场抽奖弹窗 */}
      <LotteryModal
        open={lotteryOpen}
        onOpenChange={setLotteryOpen}
        event={currentEvent}
        initialDraws={draws}
        onDrawsChanged={setDraws}
      />
    </div>
  )
}
