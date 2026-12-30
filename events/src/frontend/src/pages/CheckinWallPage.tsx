import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Calendar,
  CheckCircle2,
  Gift,
  LayoutGrid,
  MapPin,
  Maximize2,
  Minimize2,
  Radio,
  Sparkles,
  Trophy,
} from 'lucide-react'
import { LotteryModal } from '@/components/LotteryModal'
import { QrCodeImage } from '@/components/QrCodeImage'
import { fetchWallData } from '@/lib/api'
import { buildPublicEventUrl } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type {
  EventRecord,
  EventStats,
  LotteryDrawRecord,
  WallCheckinItem,
} from '@/lib/types'
import { formatEventTimeRange, formatTimestamp } from '@/lib/utils'

type WallMode = 'grid' | 'spotlight'

export function CheckinWallPage({ slug }: { slug: string }) {
  const { t, locale } = useLocale()
  const wallKey = useMemo(() => {
    if (typeof window === 'undefined') return ''
    return new URLSearchParams(window.location.search).get('key') ?? ''
  }, [])

  const [event, setEvent] = useState<EventRecord | null>(null)
  const [stats, setStats] = useState<EventStats | null>(null)
  const [checkins, setCheckins] = useState<Array<WallCheckinItem>>([])
  const [draws, setDraws] = useState<Array<LotteryDrawRecord>>([])
  const [canDraw, setCanDraw] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<WallMode>('grid')
  const [spotlightIndex, setSpotlightIndex] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [lotteryOpen, setLotteryOpen] = useState(false)
  const [freshBanner, setFreshBanner] = useState<WallCheckinItem | null>(null)

  const latestTsRef = useRef<number>(0)
  const seenIdsRef = useRef<Set<string>>(new Set())

  const loadWall = useCallback(
    async (incremental: boolean) => {
      try {
        const res = await fetchWallData(slug, {
          since: incremental ? latestTsRef.current : 0,
          wallKey,
        })
        setEvent(res.event)
        setStats(res.stats)
        setDraws(res.draws)
        setCanDraw(res.canDraw)
        setLoading(false)
        setError('')

        if (!incremental) {
          setCheckins(res.recentCheckins)
          seenIdsRef.current = new Set(res.recentCheckins.map((c) => c.id))
          latestTsRef.current = res.latestCheckedInAt
        } else if (res.recentCheckins.length > 0) {
          const brandNew = res.recentCheckins.filter(
            (c) => !seenIdsRef.current.has(c.id),
          )
          if (brandNew.length > 0) {
            for (const item of brandNew) seenIdsRef.current.add(item.id)
            setCheckins((prev) => [...brandNew, ...prev].slice(0, 80))
            setFreshBanner(brandNew[0])
            setSpotlightIndex(0)
          }
          if (res.latestCheckedInAt > latestTsRef.current) {
            latestTsRef.current = res.latestCheckedInAt
          }
        }
      } catch (err) {
        if (!incremental) {
          setError(err instanceof Error ? err.message : '加载欢迎大屏失败')
          setLoading(false)
        }
      }
    },
    [slug, wallKey],
  )

  useEffect(() => {
    void loadWall(false)
    const id = window.setInterval(() => {
      void loadWall(true)
    }, 3000)
    return () => window.clearInterval(id)
  }, [loadWall])

  // Auto-rotate spotlight card every 5 seconds when in spotlight mode
  useEffect(() => {
    if (mode !== 'spotlight' || checkins.length <= 1) return
    const id = window.setInterval(() => {
      setSpotlightIndex((prev) => (prev + 1) % Math.min(checkins.length, 12))
    }, 5000)
    return () => window.clearInterval(id)
  }, [mode, checkins.length])

  // Auto-hide arrival highlight toast after 5 seconds
  useEffect(() => {
    if (!freshBanner) return
    const id = window.setTimeout(() => setFreshBanner(null), 5000)
    return () => window.clearTimeout(id)
  }, [freshBanner])

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {})
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {})
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const publicUrl = event ? buildPublicEventUrl(origin, event.slug) : ''
  const accent = event?.coverColor || '#5E9E48'
  const checkedIn = stats?.checkedIn ?? 0
  const approved = stats?.approved ?? 0
  const rate = stats?.checkinRate ?? 0
  const spotlightItem =
    checkins[spotlightIndex % Math.max(1, checkins.length)] ?? null

  return (
    <div
      data-slot="checkin-wall"
      className="relative flex min-h-[100dvh] flex-col overflow-hidden bg-[#090C12] text-[#F2F2F2]"
    >
      {/* 舞台深色背景光晕 */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(ellipse 60% 45% at 15% 0%, rgba(132,197,106,0.22), transparent 65%), radial-gradient(ellipse 50% 45% at 90% 10%, ${accent}33, transparent 65%), radial-gradient(ellipse 45% 40% at 50% 100%, rgba(47,122,229,0.14), transparent 70%)`,
        }}
      />

      {loading ? (
        <div className="relative z-10 flex flex-1 items-center justify-center">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#84C56A] border-t-transparent" />
        </div>
      ) : error || !event ? (
        <div className="relative z-10 flex flex-1 items-center justify-center p-6">
          <div className="rounded-2xl bg-white/[0.06] px-8 py-6 text-center backdrop-blur-md">
            <p className="text-base font-semibold text-white">{error}</p>
          </div>
        </div>
      ) : (
        <div className="relative z-10 flex min-h-[100dvh] flex-col px-6 py-5 lg:px-10 lg:py-7">
          {/* 顶部活动标题与投屏控制栏 */}
          <header className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-[#84C56A]/20 px-3 text-xs font-semibold text-[#9AD682]">
                  <Radio className="h-3.5 w-3.5 animate-pulse" />
                  <span>{t('wallLiveBadge')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs text-white/65">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>
                    {formatEventTimeRange(event.startTime, event.endTime, locale)}
                  </span>
                </span>
                {event.location && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-white/65">
                    <MapPin className="h-3.5 w-3.5" />
                    <span>{event.location}</span>
                  </span>
                )}
              </div>
              <h1 className="truncate text-2xl font-bold tracking-tight text-white lg:text-3xl">
                {event.title}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* 展示模式切换（同心圆角分段器） */}
              <div className="inline-flex rounded-[12px] bg-white/[0.08] p-0.5">
                <button
                  type="button"
                  onClick={() => setMode('grid')}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors select-none ${
                    mode === 'grid'
                      ? 'bg-white/20 text-white'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>{t('wallModeGrid')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('spotlight')}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors select-none ${
                    mode === 'spotlight'
                      ? 'bg-white/20 text-white'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{t('wallModeSpotlight')}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setLotteryOpen(true)}
                data-slot="wall-lottery-btn"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#5E9E48] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#6BAA54]"
              >
                <Gift className="h-3.5 w-3.5" />
                <span>{t('lotteryBtn')}</span>
                {draws.length > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-black/25 px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                    <span>{draws.length}</span>
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/[0.1] px-3.5 text-xs font-medium text-white/90 transition-colors hover:bg-white/[0.16]"
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="h-3.5 w-3.5" />
                    <span>{t('wallExitFullscreen')}</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span>{t('wallFullscreen')}</span>
                  </>
                )}
              </button>
            </div>
          </header>

          {/* 超大数字实时签到进度 + 现场扫码区 */}
          <section className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="flex flex-col justify-between rounded-2xl bg-white/[0.06] p-5 backdrop-blur-md ring-1 ring-white/[0.08] lg:col-span-9 lg:p-6">
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <div className="text-xs font-medium text-white/60">
                    {t('wallCheckedInLabel')}
                  </div>
                  <div
                    data-slot="wall-checked-in-count"
                    className="mt-1 text-4xl font-bold leading-none tabular-nums text-[#9AD682] lg:text-6xl"
                  >
                    {checkedIn}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-white/60">
                    {t('wallExpectedLabel')}
                  </div>
                  <div className="mt-1 text-4xl font-bold leading-none tabular-nums text-white lg:text-6xl">
                    {approved}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-white/60">
                    {t('wallRateLabel')}
                  </div>
                  <div className="mt-1 text-4xl font-bold leading-none tabular-nums text-white lg:text-6xl">
                    {rate}
                    <span className="ml-0.5 text-2xl text-white/60 lg:text-3xl">
                      %
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-5 space-y-2">
                <div className="h-3 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full rounded-full transition-[width] duration-500"
                    style={{
                      width: `${Math.min(100, Math.max(0, rate))}%`,
                      background:
                        'linear-gradient(90deg, #5E9E48 0%, #9AD682 100%)',
                    }}
                  />
                </div>
                {draws.length > 0 && (
                  <div className="flex items-center gap-2 pt-1 text-xs text-[#FFB340]">
                    <Trophy className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {draws[0].prizeName}：
                      {draws[0].winners.map((w) => w.name).join('、')}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* 右侧现场扫码报名 / 查票二维码 */}
            <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.06] p-4 backdrop-blur-md ring-1 ring-white/[0.08] lg:col-span-3 lg:flex-col lg:justify-center lg:text-center">
              <div className="overflow-hidden rounded-xl bg-white p-2">
                <QrCodeImage
                  value={publicUrl}
                  size={112}
                  alt={event.title}
                />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white">
                  {t('wallScanTitle')}
                </div>
                <p className="mt-1 text-xs text-white/60">
                  {locale === 'zh'
                    ? '支持现场报名、同行人代报与自助查票'
                    : 'Register, add companions, or retrieve e-tickets'}
                </p>
              </div>
            </div>
          </section>

          {/* 新签到嘉宾迎宾横幅 */}
          {freshBanner && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-[#5E9E48]/25 px-5 py-3 ring-1 ring-[#84C56A]/60 animate-in fade-in-0 slide-in-from-top-2 duration-300">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#9AD682]" />
                <span className="text-base font-semibold text-white">
                  {t('wallWelcomePrefix')} {freshBanner.name}
                </span>
                {(freshBanner.company || freshBanner.department) && (
                  <span className="text-xs text-white/75">
                    {[freshBanner.company, freshBanner.department]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </div>
              {freshBanner.ticketTypeName && (
                <span className="rounded-full bg-white/15 px-3 py-0.5 text-xs font-medium text-[#9AD682]">
                  {freshBanner.ticketTypeName}
                </span>
              )}
            </div>
          )}

          {/* 主屏迎宾卡片区 */}
          <main className="mt-6 flex-1">
            {checkins.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center rounded-2xl bg-white/[0.04] text-center ring-1 ring-white/[0.06]">
                <CheckCircle2 className="h-10 w-10 text-[#84C56A]/70" />
                <h2 className="mt-3 text-lg font-semibold text-white">
                  {t('wallWaitingTitle')}
                </h2>
                <p className="mt-1 max-w-md text-xs text-white/60">
                  {t('wallWaitingDesc')}
                </p>
              </div>
            ) : mode === 'spotlight' && spotlightItem ? (
              <div className="space-y-4">
                <div className="relative overflow-hidden rounded-3xl bg-white/[0.07] p-8 text-center backdrop-blur-md ring-1 ring-[#84C56A]/40 lg:p-12">
                  <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#5E9E48] text-3xl font-bold text-white shadow-[0_0_40px_rgba(132,197,106,0.45)]">
                    {spotlightItem.name.slice(0, 1)}
                  </div>
                  <div className="mt-4 text-sm font-medium tracking-widest text-[#9AD682] uppercase">
                    {t('wallWelcomePrefix')}
                  </div>
                  <h2 className="mt-2 text-4xl font-bold text-white lg:text-5xl">
                    {spotlightItem.name}
                  </h2>
                  {(spotlightItem.company || spotlightItem.department) && (
                    <p className="mt-2 text-base text-white/75">
                      {[spotlightItem.company, spotlightItem.department]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {spotlightItem.ticketTypeName && (
                      <span
                        className="inline-flex h-6 items-center rounded-full px-3 text-xs font-semibold text-white"
                        style={{
                          backgroundColor:
                            spotlightItem.ticketTypeColor || '#5E9E48',
                        }}
                      >
                        {spotlightItem.ticketTypeName}
                      </span>
                    )}
                    <span className="inline-flex h-6 items-center rounded-full bg-white/10 px-3 font-mono text-xs text-white/80">
                      {spotlightItem.ticketCode}
                    </span>
                    <span className="text-xs tabular-nums text-white/55">
                      {formatTimestamp(spotlightItem.checkedInAt, locale)}
                    </span>
                  </div>
                </div>

                {/* 底部近期签到缩略条 */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                  {checkins.slice(0, 6).map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSpotlightIndex(idx)}
                      className={`flex items-center gap-2.5 rounded-xl p-3 text-left transition-colors ${
                        spotlightItem.id === item.id
                          ? 'bg-white/[0.14] ring-1 ring-[#84C56A]'
                          : 'bg-white/[0.05] hover:bg-white/[0.09]'
                      }`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#5E9E48]/80 text-xs font-bold text-white">
                        {item.name.slice(0, 1)}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white">
                          {item.name}
                        </div>
                        <div className="truncate text-[10px] text-white/55">
                          {item.company || item.department || item.ticketCode}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div
                data-slot="wall-guest-grid"
                className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
              >
                {checkins.map((item, idx) => (
                  <div
                    key={item.id}
                    className={`flex items-center gap-3.5 rounded-2xl p-4 backdrop-blur-md transition-all ${
                      idx === 0
                        ? 'bg-white/[0.11] ring-1 ring-[#84C56A]/55'
                        : 'bg-white/[0.06] ring-1 ring-white/[0.07]'
                    }`}
                  >
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-lg font-bold text-white"
                      style={{
                        backgroundColor: item.ticketTypeColor || '#5E9E48',
                      }}
                    >
                      {item.name.slice(0, 1)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-base font-semibold text-white">
                          {item.name}
                        </span>
                        {item.ticketTypeName && (
                          <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-white/12 px-2 text-[10px] font-medium text-[#9AD682]">
                            {item.ticketTypeName}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-white/65">
                        {[item.company, item.department]
                          .filter(Boolean)
                          .join(' · ') || item.ticketCode}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] tabular-nums text-white/45">
                        <CheckCircle2 className="h-3 w-3 text-[#84C56A]" />
                        <span>{formatTimestamp(item.checkedInAt, locale)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </main>
        </div>
      )}

      {/* 大屏内置现场抽奖弹窗 */}
      <LotteryModal
        open={lotteryOpen}
        onOpenChange={setLotteryOpen}
        event={event}
        wallMode
        wallKey={wallKey}
        canDraw={canDraw}
        initialDraws={draws}
        onDrawsChanged={setDraws}
      />
    </div>
  )
}
