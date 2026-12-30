import { useEffect, useRef, useState } from 'react'
import {
  Award,
  Check,
  Download,
  Gift,
  Sparkles,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Modal } from '@/components/Modal'
import {
  deleteLotteryDraw,
  downloadLotteryCsv,
  executeLotteryDraw,
  executeWallLotteryDraw,
  fetchEventLottery,
} from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  EventRecord,
  LotteryDrawRecord,
  LotteryPoolMode,
  LotteryWinner,
} from '@/lib/types'
import { formatTimestamp } from '@/lib/utils'

interface LotteryModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  event: EventRecord | null
  /** When used inside CheckinWallPage, pass wallMode=true + wallKey */
  wallMode?: boolean
  wallKey?: string
  canDraw?: boolean
  initialDraws?: Array<LotteryDrawRecord>
  onDrawsChanged?: (draws: Array<LotteryDrawRecord>) => void
}

const PRIZE_PRESETS_ZH = ['一等奖', '二等奖', '三等奖', '幸运参与奖']
const PRIZE_PRESETS_EN = [
  'Grand Prize',
  'First Prize',
  'Second Prize',
  'Lucky Prize',
]

export function LotteryModal({
  open,
  onOpenChange,
  event,
  wallMode = false,
  wallKey = '',
  canDraw = true,
  initialDraws,
  onDrawsChanged,
}: LotteryModalProps) {
  const { t, locale } = useLocale()
  const [prizeName, setPrizeName] = useState(
    locale === 'zh' ? '一等奖' : 'Grand Prize',
  )
  const [drawCount, setDrawCount] = useState('1')
  const [poolMode, setPoolMode] = useState<LotteryPoolMode>('checked_in')
  const [ticketTypeId, setTicketTypeId] = useState('')
  const [excludePrevious, setExcludePrevious] = useState(true)
  const [draws, setDraws] = useState<Array<LotteryDrawRecord>>(
    initialDraws ?? [],
  )
  const [eligibleInfo, setEligibleInfo] = useState<{
    checkedIn: number
    approved: number
  } | null>(null)

  // Rolling animation states
  const [rolling, setRolling] = useState(false)
  const [rollingNames, setRollingNames] = useState<Array<string>>([])
  const [latestDraw, setLatestDraw] = useState<LotteryDrawRecord | null>(null)
  const timerRef = useRef<number | null>(null)

  const ticketTypes = event?.ticketTypes ?? []

  useEffect(() => {
    if (initialDraws) {
      setDraws(initialDraws)
    }
  }, [initialDraws])

  useEffect(() => {
    if (!open || !event) return
    setLatestDraw(null)
    if (!ticketTypeId && ticketTypes.length > 0) {
      setTicketTypeId(ticketTypes[0].id)
    }
    if (!wallMode) {
      fetchEventLottery(event.id)
        .then((res) => {
          setDraws(res.draws)
          setEligibleInfo(res.eligible)
          onDrawsChanged?.(res.draws)
        })
        .catch(() => {})
    }
  }, [open, event, wallMode])

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [])

  async function handleStartDraw() {
    if (!event || rolling) return
    if (!canDraw) {
      void showToast('warning', t('lotteryNoPermissionHint'))
      return
    }
    const cleanPrize = prizeName.trim()
    if (!cleanPrize) {
      void showToast(
        'warning',
        locale === 'zh' ? '请填写奖项名称' : 'Please enter prize name',
      )
      return
    }
    const cnt = Math.max(1, Math.min(50, Number.parseInt(drawCount, 10) || 1))
    setRolling(true)
    setLatestDraw(null)

    try {
      const res = wallMode
        ? await executeWallLotteryDraw(event.slug, {
            wallKey,
            prizeName: cleanPrize,
            drawCount: cnt,
            poolMode,
            ticketTypeId: poolMode === 'ticket_type' ? ticketTypeId : '',
            excludePrevious,
          })
        : await executeLotteryDraw(event.id, {
            prizeName: cleanPrize,
            drawCount: cnt,
            poolMode,
            ticketTypeId: poolMode === 'ticket_type' ? ticketTypeId : '',
            excludePrevious,
          })

      const candidateNames = res.candidates.map((c) => c.name)
      const winnerCount = res.draw.winners.length

      // Smooth decelerating name drum animation before revealing persisted winners
      let step = 0
      const totalSteps = 18
      const tick = () => {
        step += 1
        if (step < totalSteps && candidateNames.length > 0) {
          const picked: Array<string> = []
          for (let i = 0; i < Math.min(winnerCount, 6); i += 1) {
            const idx = (step * 7 + i * 3) % candidateNames.length
            picked.push(candidateNames[idx])
          }
          setRollingNames(picked)
          const delay = step < 10 ? 55 : step < 15 ? 95 : 150
          timerRef.current = window.setTimeout(tick, delay)
        } else {
          timerRef.current = null
          setRolling(false)
          setRollingNames([])
          setLatestDraw(res.draw)
          setDraws(res.draws)
          onDrawsChanged?.(res.draws)
          if (!wallMode) {
            void fetchEventLottery(event.id)
              .then((r) => setEligibleInfo(r.eligible))
              .catch(() => {})
          }
        }
      }
      tick()
    } catch (err) {
      setRolling(false)
      setRollingNames([])
      void showToast('error', err instanceof Error ? err.message : '抽奖失败')
    }
  }

  async function handleDeleteDraw(draw: LotteryDrawRecord) {
    if (!event || wallMode) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除抽奖记录？' : 'Delete draw record?',
      content:
        locale === 'zh'
          ? `删除「${draw.prizeName}」中奖记录后，该轮中奖者将重新进入后续奖池。`
          : `Removing "${draw.prizeName}" returns its winners to the eligible pool.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await deleteLotteryDraw(event.id, draw.id)
      setDraws(res.draws)
      onDrawsChanged?.(res.draws)
      if (latestDraw?.id === draw.id) setLatestDraw(null)
      const fresh = await fetchEventLottery(event.id)
      setEligibleInfo(fresh.eligible)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  const presets = locale === 'zh' ? PRIZE_PRESETS_ZH : PRIZE_PRESETS_EN

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('lotteryTitle')}
      description={event?.title}
      maxWidthClassName="max-w-2xl"
    >
      {event && (
        <div className="space-y-5">
          {!canDraw && (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              {t('lotteryNoPermissionHint')}
            </div>
          )}

          {/* 抽奖参数配置区 */}
          <div className="space-y-3 rounded-2xl bg-[var(--block-2)] p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {presets.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPrizeName(p)}
                  className={`inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-medium transition-colors ${
                    prizeName === p
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] ev-hover-fill'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1 sm:col-span-5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('lotteryPrizeLabel')}
                </label>
                <input
                  type="text"
                  value={prizeName}
                  onChange={(e) => setPrizeName(e.target.value)}
                  placeholder={t('lotteryPrizePlaceholder')}
                  className="ev-input"
                />
              </div>

              <div className="space-y-1 sm:col-span-3">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('lotteryCountLabel')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={drawCount}
                  onChange={(e) => setDrawCount(e.target.value)}
                  className="ev-input tabular-nums"
                />
              </div>

              <div className="space-y-1 sm:col-span-4">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('lotteryPoolLabel')}
                </label>
                <AppSelect
                  value={poolMode}
                  onValueChange={(v) => setPoolMode(v as LotteryPoolMode)}
                  options={[
                    { value: 'checked_in', label: t('lotteryPool_checked_in') },
                    { value: 'approved', label: t('lotteryPool_approved') },
                    ...(ticketTypes.length > 0
                      ? [
                          {
                            value: 'ticket_type',
                            label: t('lotteryPool_ticket_type'),
                          },
                        ]
                      : []),
                  ]}
                />
              </div>
            </div>

            {poolMode === 'ticket_type' && ticketTypes.length > 0 && (
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('selectTicketType')}
                </label>
                <AppSelect
                  value={ticketTypeId || ticketTypes[0].id}
                  onValueChange={setTicketTypeId}
                  options={ticketTypes.map((tt) => ({
                    value: tt.id,
                    label: `${tt.name} (${tt.approvedCount})`,
                  }))}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => setExcludePrevious((v) => !v)}
                className="inline-flex items-center gap-2 text-xs text-[var(--text-2)]"
              >
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                    excludePrevious
                      ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                      : 'border-[var(--text-4)] bg-transparent'
                  }`}
                >
                  {excludePrevious && <Check className="h-3 w-3 stroke-[2.5]" />}
                </span>
                <span>{t('lotteryExcludePrev')}</span>
              </button>

              {eligibleInfo && (
                <span className="inline-flex items-center gap-1 text-xs text-[var(--text-3)] tabular-nums">
                  <Users className="h-3.5 w-3.5" />
                  <span>
                    {t('lotteryEligibleCount', {
                      n:
                        poolMode === 'approved'
                          ? eligibleInfo.approved
                          : eligibleInfo.checkedIn,
                    })}
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* 现场滚动舞台 */}
          <div className="relative overflow-hidden rounded-2xl bg-[#10141C] px-5 py-7 text-center text-white">
            <div
              className="pointer-events-none absolute inset-0 opacity-40"
              style={{
                background:
                  'radial-gradient(circle at 20% 20%, rgba(132,197,106,0.35), transparent 55%), radial-gradient(circle at 80% 80%, rgba(201,132,25,0.28), transparent 55%)',
              }}
            />
            <div className="relative z-10 space-y-4">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-[#9AD682]">
                <Trophy className="h-3.5 w-3.5" />
                <span>{prizeName || t('lotteryTitle')}</span>
              </div>

              {rolling ? (
                <div className="py-4">
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {(rollingNames.length > 0 ? rollingNames : ['...']).map(
                      (nm, i) => (
                        <div
                          key={i}
                          className="min-w-[130px] rounded-xl bg-white/12 px-5 py-3 text-xl font-bold tracking-wide text-white backdrop-blur-sm"
                        >
                          {nm}
                        </div>
                      ),
                    )}
                  </div>
                  <p className="mt-3 text-xs text-white/65">
                    {t('lotteryRolling')}
                  </p>
                </div>
              ) : latestDraw ? (
                <div className="space-y-3 py-2" data-slot="lottery-winners">
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FFB340]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>
                      {t('lotteryWinnersTitle')} ({latestDraw.winners.length})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {latestDraw.winners.map((w: LotteryWinner) => (
                      <div
                        key={w.registrationId}
                        className="min-w-[150px] rounded-xl bg-white/12 px-4 py-3 text-center ring-1 ring-[#84C56A]/60"
                      >
                        <div className="text-lg font-bold text-white">
                          {w.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-white/70">
                          {[w.company, w.department]
                            .filter(Boolean)
                            .join(' · ') || w.ticketCode}
                        </div>
                        {w.ticketTypeName && (
                          <span className="mt-1.5 inline-block rounded-full bg-[#84C56A]/20 px-2 py-0.5 text-[10px] font-medium text-[#9AD682]">
                            {w.ticketTypeName}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="py-5 text-xs text-white/65">
                  <Gift className="mx-auto mb-2 h-8 w-8 text-[#84C56A]/80" />
                  <span>
                    {locale === 'zh'
                      ? '准备就绪，点击下方按钮立即开启本轮现场抽奖'
                      : 'Ready to roll! Click Start Draw below.'}
                  </span>
                </div>
              )}

              <div>
                <button
                  type="button"
                  disabled={rolling || !canDraw}
                  onClick={() => void handleStartDraw()}
                  data-slot="lottery-start-btn"
                  className="inline-flex h-10 min-w-[148px] items-center justify-center gap-2 rounded-full bg-[#5E9E48] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#6BAA54] disabled:opacity-50"
                >
                  <Award className="h-4 w-4" />
                  <span>
                    {rolling ? t('lotteryRolling') : t('lotteryStartBtn')}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* 历史中奖名单 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-[var(--text)]">
                {t('lotteryHistoryTitle')} ({draws.length})
              </h4>
              {!wallMode && draws.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    void downloadLotteryCsv(
                      event.id,
                      `${event.slug}-lottery-winners.csv`,
                    )
                  }
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors ev-hover-fill hover:text-[var(--text)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('lotteryExportCsv')}</span>
                </button>
              )}
            </div>

            {draws.length === 0 ? (
              <div className="rounded-xl bg-[var(--block-2)] px-4 py-6 text-center text-xs text-[var(--text-3)]">
                {t('lotteryHistoryEmpty')}
              </div>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto">
                {draws.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-xl bg-[var(--block-2)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-5 items-center rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-semibold text-[var(--warning-text)]">
                          {d.prizeName}
                        </span>
                        <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                          {formatTimestamp(d.createdAt, locale)}
                        </span>
                      </div>
                      {!wallMode && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDraw(d)}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {d.winners.map((w) => (
                        <span
                          key={w.registrationId}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 py-1 text-xs text-[var(--text)]"
                        >
                          <span className="font-medium">{w.name}</span>
                          {w.ticketCode && (
                            <span className="font-mono text-[10px] text-[var(--text-3)]">
                              {w.ticketCode}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
