import { useMemo, useState } from 'react'
import { ChevronUp, Flame, Gauge, Layers, ShieldAlert, Sparkles } from 'lucide-react'
import {
  CountBadge,
  CustomerTierBadge,
  RiceScoreBadge,
  SpaceDotBadge,
  StatusBadge,
} from '@/components/Badges'
import { useLocale } from '@/lib/i18n'
import type { FeedbackItemDTO } from '@/lib/types'

interface PriorityMatrixViewProps {
  items: Array<FeedbackItemDTO>
  showSpaceBadge: boolean
  onSelectItem: (item: FeedbackItemDTO) => void
  onToggleVote: (e: React.MouseEvent, item: FeedbackItemDTO) => void
}

export function PriorityMatrixView({
  items,
  showSpaceBadge,
  onSelectItem,
  onToggleVote,
}: PriorityMatrixViewProps) {
  const { t } = useLocale()
  const [includeClosed, setIncludeClosed] = useState(false)

  const filtered = useMemo(() => {
    const base = includeClosed
      ? items
      : items.filter((it) => it.status !== 'shipped' && it.status !== 'declined')
    return [...base].sort((a, b) => (b.riceScore ?? 0) - (a.riceScore ?? 0))
  }, [items, includeClosed])

  const avgRice = useMemo(() => {
    if (filtered.length === 0) return 0
    const sum = filtered.reduce((acc, it) => acc + (it.riceScore ?? 0), 0)
    return Math.round((sum / filtered.length) * 10) / 10
  }, [filtered])

  const quadrants = useMemo(() => {
    const doNow: Array<FeedbackItemDTO> = []
    const planNext: Array<FeedbackItemDTO> = []
    const quickWin: Array<FeedbackItemDTO> = []
    const monitor: Array<FeedbackItemDTO> = []

    for (const it of filtered) {
      const highImpact = (it.impact ?? 3) >= 4
      const highUrgency = (it.urgency ?? 3) >= 4
      if (highImpact && highUrgency) {
        doNow.push(it)
      } else if (highImpact && !highUrgency) {
        planNext.push(it)
      } else if (!highImpact && highUrgency) {
        quickWin.push(it)
      } else {
        monitor.push(it)
      }
    }

    return [
      {
        key: 'do_now',
        title: t('matrixDoNowTitle'),
        sub: t('matrixDoNowSub'),
        tone: 'warning' as const,
        badgeCls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
        icon: Flame,
        list: doNow,
      },
      {
        key: 'plan_next',
        title: t('matrixPlanNextTitle'),
        sub: t('matrixPlanNextSub'),
        tone: 'brand' as const,
        badgeCls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
        icon: Sparkles,
        list: planNext,
      },
      {
        key: 'quick_win',
        title: t('matrixQuickWinTitle'),
        sub: t('matrixQuickWinSub'),
        tone: 'info' as const,
        badgeCls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
        icon: ShieldAlert,
        list: quickWin,
      },
      {
        key: 'monitor',
        title: t('matrixMonitorTitle'),
        sub: t('matrixMonitorSub'),
        tone: 'muted' as const,
        badgeCls: 'bg-[var(--fill)] text-[var(--text-2)]',
        icon: Layers,
        list: monitor,
      },
    ]
  }, [filtered, t])

  return (
    <div className="space-y-3.5">
      {/* 顶部指标与开关条 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[var(--block)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text)]">
            <Gauge className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
            <span>{t('matrixAvgRice')}:</span>
            <span className="font-semibold text-[var(--primary-text)] tabular-nums">
              {avgRice}
            </span>
          </span>
          <span className="text-[var(--text-3)]">{t('matrixAxisHint')}</span>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-2)] select-none">
          <span>{t('matrixIncludeClosed')}</span>
          <button
            type="button"
            role="switch"
            aria-checked={includeClosed}
            onClick={() => setIncludeClosed((v) => !v)}
            className="rm-switch"
          />
        </label>
      </div>

      {/* 影响 × 紧急 2×2 四象限矩阵 */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        {quadrants.map((q) => {
          const Icon = q.icon
          return (
            <section
              key={q.key}
              className="flex flex-col rounded-2xl bg-[var(--block)] p-4"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${q.badgeCls}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-[var(--text)]">
                      {q.title}
                    </h2>
                    <p className="truncate text-[11px] text-[var(--text-3)]">
                      {q.sub}
                    </p>
                  </div>
                </div>
                <CountBadge count={q.list.length} tone={q.tone} />
              </div>

              {q.list.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-xl bg-[var(--block-2)] px-4 py-10 text-center text-xs text-[var(--text-3)]">
                  {t('matrixEmptyQuadrant')}
                </div>
              ) : (
                <div className="space-y-2">
                  {q.list.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => onSelectItem(item)}
                      className="rm-card-hover flex cursor-pointer items-start justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] text-[var(--text-3)]">
                            {item.code}
                          </span>
                          <RiceScoreBadge score={item.riceScore} />
                          <span className="inline-flex h-5 items-center rounded-full bg-[var(--fill)] px-2 text-[11px] text-[var(--text-2)] tabular-nums whitespace-nowrap">
                            {t('impactShort')} {item.impact ?? 3} ·{' '}
                            {t('urgencyShort')} {item.urgency ?? 3}
                          </span>
                          {showSpaceBadge ? (
                            <SpaceDotBadge
                              name={item.boardName}
                              color={item.boardColor}
                            />
                          ) : null}
                        </div>
                        <h3 className="line-clamp-2 text-[13px] font-medium leading-snug text-[var(--text)]">
                          {item.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={item.status} />
                          <CustomerTierBadge
                            tier={item.customerTier}
                            customerName={item.customerName}
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => onToggleVote(e, item)}
                        className={`flex min-w-[40px] shrink-0 flex-col items-center justify-center rounded-lg px-1.5 py-1 text-xs font-semibold tabular-nums transition-colors select-none ${
                          item.votedByMe
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--block)] text-[var(--text-2)]'
                        }`}
                      >
                        <ChevronUp className="h-3.5 w-3.5" />
                        <span className="leading-none">{item.voteCount}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
