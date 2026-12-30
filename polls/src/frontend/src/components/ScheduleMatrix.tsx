import {
  Check,
  CheckCircle2,
  HelpCircle,
  Lock,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react'
import { UserAvatar } from '@/components/UserAvatar'
import { useLocale } from '@/lib/i18n'
import type {
  OptionStat,
  PollDetail,
  ScheduleChoice,
  UserLite,
} from '@/lib/types'

interface ScheduleMatrixProps {
  poll: PollDetail
  draftChoices: Record<string, ScheduleChoice>
  onChoiceChange: (optionId: string, next: ScheduleChoice) => void
  canVote: boolean
  canManage: boolean
  confirmingSlot: boolean
  onConfirmSlot: (optionId: string) => void
  userMap: Map<number, UserLite>
}

function formatShortDate(dateStr: string, locale: 'zh' | 'en'): {
  primary: string
  weekday: string
} {
  if (!dateStr) return { primary: '', weekday: '' }
  const parts = dateStr.split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return { primary: dateStr, weekday: '' }
  }
  const dt = new Date(parts[0], parts[1] - 1, parts[2])
  const weekdaysZh = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const weekdaysEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const primary =
    locale === 'zh'
      ? `${parts[1]}月${parts[2]}日`
      : `${parts[1]}/${parts[2]}`
  const weekday =
    locale === 'zh' ? weekdaysZh[dt.getDay()] : weekdaysEn[dt.getDay()]
  return { primary, weekday }
}

function ChoiceBadge({ choice }: { choice?: ScheduleChoice }) {
  const { t } = useLocale()
  if (choice === 'available') {
    return (
      <span className="inline-flex h-6 items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)] whitespace-nowrap">
        <Check className="h-3 w-3 shrink-0" />
        <span className="leading-none">{t('availAvailable')}</span>
      </span>
    )
  }
  if (choice === 'maybe') {
    return (
      <span className="inline-flex h-6 items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)] whitespace-nowrap">
        <HelpCircle className="h-3 w-3 shrink-0" />
        <span className="leading-none">{t('availMaybe')}</span>
      </span>
    )
  }
  if (choice === 'unavailable') {
    return (
      <span className="inline-flex h-6 items-center gap-1 rounded-md bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-3)] whitespace-nowrap">
        <X className="h-3 w-3 shrink-0" />
        <span className="leading-none">{t('availUnavailable')}</span>
      </span>
    )
  }
  return <span className="text-xs text-[var(--text-4)]">—</span>
}

export function ScheduleMatrix({
  poll,
  draftChoices,
  onChoiceChange,
  canVote,
  canManage,
  confirmingSlot,
  onConfirmSlot,
  userMap,
}: ScheduleMatrixProps) {
  const { t, locale } = useLocale()
  const statMap = new Map<string, OptionStat>()
  for (const st of poll.stats.optionStats) {
    statMap.set(st.optionId, st)
  }

  return (
    <div className="space-y-4">
      {/* Slot Cards Grid for easy selection & heatmap summary */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {poll.options.map((opt) => {
          const st = statMap.get(opt.id)
          const myChoice = draftChoices[opt.id]
          const isConfirmed = poll.confirmedOptionId === opt.id
          const isRecommended = Boolean(st?.isRecommended)
          const dateFmt = formatShortDate(opt.slotDate, locale)
          const timeRange = opt.endTime
            ? `${opt.startTime} – ${opt.endTime}`
            : opt.startTime
          const scorePct = st ? Math.min(100, Math.max(0, st.percentage)) : 0

          return (
            <div
              key={opt.id}
              className={`relative flex flex-col justify-between rounded-2xl p-3.5 transition-shadow ${
                isConfirmed
                  ? 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--brand)]'
                  : isRecommended
                    ? 'bg-[var(--block-2)] ring-1 ring-inset ring-[var(--brand)]/45'
                    : 'bg-[var(--block-2)]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[14px] font-semibold text-[var(--text)]">
                        {dateFmt.primary || opt.label}
                      </span>
                      {dateFmt.weekday ? (
                        <span className="text-xs font-medium text-[var(--text-2)]">
                          {dateFmt.weekday}
                        </span>
                      ) : null}
                    </div>
                    {timeRange ? (
                      <div className="mt-0.5 text-[13px] font-medium text-[var(--text)] tabular-nums">
                        {timeRange}
                      </div>
                    ) : null}
                    {opt.description ? (
                      <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                        {opt.description}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {isConfirmed ? (
                      <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--brand)] px-2 text-[11px] font-semibold text-white whitespace-nowrap">
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        <span className="leading-none">{t('confirmedTag')}</span>
                      </span>
                    ) : isRecommended && poll.stats.resultsVisible ? (
                      <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-semibold text-[var(--primary-text)] whitespace-nowrap">
                        <Sparkles className="h-3 w-3 shrink-0" />
                        <span className="leading-none">{t('recommendedTag')}</span>
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Live heatmap stats bar */}
                {poll.stats.resultsVisible && st ? (
                  <div className="mt-3 space-y-1.5">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-300"
                        style={{ width: `${scorePct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-[var(--text-2)] tabular-nums">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[var(--primary-text)]">
                          {t('availAvailable')} {st.availableCount}
                        </span>
                        <span className="text-[var(--warning-text)]">
                          {t('availMaybe')} {st.maybeCount}
                        </span>
                        <span className="text-[var(--text-3)]">
                          {t('availUnavailable')} {st.unavailableCount}
                        </span>
                      </div>
                      <span className="font-medium text-[var(--text-3)]">
                        {t('slotScoreLabel', { n: st.scheduleScore })}
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Interactive availability selector + organizer lock */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--separator)]">
                {canVote ? (
                  <div className="grid flex-1 grid-cols-3 gap-1 rounded-[12px] bg-[var(--fill)] p-0.5">
                    {(
                      [
                        ['available', t('availAvailable'), Check],
                        ['maybe', t('availMaybe'), HelpCircle],
                        ['unavailable', t('availUnavailable'), X],
                      ] as const
                    ).map(([val, label, Icon]) => {
                      const active = myChoice === val
                      const activeClass =
                        val === 'available'
                          ? 'bg-[var(--brand)] text-white'
                          : val === 'maybe'
                            ? 'bg-[var(--warning)] text-white'
                            : 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => onChoiceChange(opt.id, val)}
                          className={`inline-flex h-[28px] items-center justify-center gap-1 rounded-[10px] px-1.5 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                            active
                              ? activeClass
                              : 'text-[var(--text-2)] hover:text-[var(--text)]'
                          }`}
                        >
                          <Icon className="h-3 w-3 shrink-0" />
                          <span className="leading-none">{label}</span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-xs text-[var(--text-3)]">
                    <ChoiceBadge choice={myChoice} />
                  </div>
                )}

                {canManage ? (
                  <button
                    type="button"
                    disabled={confirmingSlot}
                    onClick={() => onConfirmSlot(isConfirmed ? '' : opt.id)}
                    className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${
                      isConfirmed
                        ? 'bg-[var(--block)] text-[var(--text-2)] pl-hover-fill'
                        : 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
                    }`}
                  >
                    {isConfirmed ? (
                      <>
                        <Unlock className="h-3.5 w-3.5 shrink-0" />
                        <span>{t('unlockSlot')}</span>
                      </>
                    ) : (
                      <>
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        <span>{t('lockThisSlot')}</span>
                      </>
                    )}
                  </button>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>

      {/* Availability Heatmap Matrix Table (scrollable horizontally when many slots) */}
      {poll.stats.resultsVisible && poll.stats.participants.length > 0 ? (
        <div className="rounded-2xl bg-[var(--block-2)] p-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-2)]">
              {t('matrixView')}
            </h4>
            <span className="text-xs text-[var(--text-3)] tabular-nums">
              {t('totalLabel', { n: poll.stats.totalVoters })}
            </span>
          </div>
          <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-2.5 pl-3 pr-3 font-medium whitespace-nowrap">
                    {t('participantsSection')}
                  </th>
                  {poll.options.map((opt) => {
                    const df = formatShortDate(opt.slotDate, locale)
                    const isConf = poll.confirmedOptionId === opt.id
                    const isRec = poll.stats.recommendedOptionIds.includes(opt.id)
                    return (
                      <th
                        key={opt.id}
                        className={`py-2.5 px-2.5 text-center font-medium whitespace-nowrap ${
                          isConf || isRec ? 'text-[var(--primary-text)]' : ''
                        }`}
                      >
                        <div>{df.primary || opt.label}</div>
                        {opt.startTime ? (
                          <div className="text-[11px] font-normal opacity-80 tabular-nums">
                            {opt.startTime}
                          </div>
                        ) : null}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {poll.stats.participants.map((row) => {
                  const hydrated =
                    row.userId > 0 ? userMap.get(row.userId) : undefined
                  const displayName = hydrated?.nickname || row.name
                  const displayAvatar = hydrated?.avatar || row.avatar
                  return (
                    <tr
                      key={row.voterId}
                      className="transition-colors pl-hover-block"
                    >
                      <td className="py-2 pl-3 pr-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <UserAvatar
                            userid={row.userId}
                            name={displayName}
                            avatar={displayAvatar}
                            size={22}
                            anonymous={poll.anonymous}
                          />
                          <span className="max-w-[120px] truncate font-medium text-[var(--text)]">
                            {displayName}
                          </span>
                        </div>
                      </td>
                      {poll.options.map((opt) => (
                        <td
                          key={opt.id}
                          className="py-2 px-2.5 text-center whitespace-nowrap"
                        >
                          <ChoiceBadge choice={row.scheduleChoices[opt.id]} />
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  )
}
