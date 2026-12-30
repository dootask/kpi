import { Award, BarChart3, Crown, HeartHandshake, Trophy } from 'lucide-react'
import {
  BADGE_COLOR_STYLES,
  UserAvatar,
  ValueBadgeIcon,
  ValueBadgePill,
} from '@/components/KudosBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import { type MessageKey, useLocale } from '@/lib/i18n'
import type {
  LeaderboardEntry,
  LeaderboardPeriod,
  LeaderboardResponse,
  ValueBadge,
} from '@/lib/types'

interface LeaderboardViewProps {
  data: LeaderboardResponse | null
  badges: Array<ValueBadge>
  period: LeaderboardPeriod
  badgeFilter: string
  onPeriodChange: (p: LeaderboardPeriod) => void
  onBadgeFilterChange: (b: string) => void
}

const PERIODS: Array<LeaderboardPeriod> = ['month', 'quarter', 'year']

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] text-[var(--warning-text)]">
        <Crown className="h-3.5 w-3.5" />
      </span>
    )
  }
  if (rank === 2) {
    return (
      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--info-soft)] text-xs font-bold leading-none tabular-nums text-[var(--info-text)]">
        <span>2</span>
      </span>
    )
  }
  if (rank === 3) {
    return (
      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-xs font-bold leading-none tabular-nums text-[var(--primary-text)]">
        <span>3</span>
      </span>
    )
  }
  return (
    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-xs font-semibold leading-none tabular-nums text-[var(--text-3)]">
      {rank}
    </span>
  )
}

function RankedList({
  entries,
  countKey,
  emptyText,
  ptsUnit,
}: {
  entries: Array<LeaderboardEntry>
  countKey: 'lbKudosCount' | 'lbGiveCount'
  emptyText: string
  ptsUnit: string
}) {
  const { t } = useLocale()
  if (entries.length === 0) {
    return (
      <p className="py-8 text-center text-xs text-[var(--text-3)]">
        {emptyText}
      </p>
    )
  }
  return (
    <div className="space-y-2">
      {entries.map((entry, idx) => (
        <div
          key={entry.userid}
          className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2.5 transition kd-hover-fill"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <RankBadge rank={idx + 1} />
            <UserAvatar
              userid={entry.userid}
              name={entry.nickname}
              avatar={entry.avatar}
              size="md"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold text-[var(--text)]">
                  {entry.nickname}
                </span>
                {entry.topBadgeName && (
                  <span className="hidden sm:inline-flex">
                    <ValueBadgePill
                      name={entry.topBadgeName}
                      icon={entry.topBadgeIcon}
                      color={entry.topBadgeColor}
                      size="xs"
                    />
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-3)]">
                {t(countKey, { n: entry.kudosCount })}
              </p>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <span className="text-base font-bold tabular-nums text-[var(--primary-text)]">
              +{entry.points}
            </span>
            <span className="ml-1 text-[11px] text-[var(--text-3)]">
              {ptsUnit}
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}

export function LeaderboardView({
  data,
  badges,
  period,
  badgeFilter,
  onPeriodChange,
  onBadgeFilterChange,
}: LeaderboardViewProps) {
  const { locale, t } = useLocale()

  return (
    <div className="kd-safe-bottom -mx-4 flex-1 space-y-4 overflow-y-auto px-4 md:-mx-6 md:px-6">
      {/* 周期与价值观筛选栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onPeriodChange(p)}
                className={`inline-flex h-8 items-center rounded-[10px] px-3 text-xs whitespace-nowrap transition md:h-7 ${
                  period === p
                    ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                    : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                {t(`period_${p}` as MessageKey)}
              </button>
            ))}
          </div>

          <AppSelect
            variant="pill"
            value={badgeFilter}
            onValueChange={onBadgeFilterChange}
            options={[
              { value: 'all', label: t('allBadges') },
              ...badges.map((b) => ({
                value: b.id,
                label: locale === 'en' && b.nameEn ? b.nameEn : b.name,
              })),
            ]}
          />
        </div>

        <span className="text-xs text-[var(--text-3)] tabular-nums">
          {t('lbTotalSummary', {
            posts: data?.totalPosts ?? 0,
            points: data?.totalPoints ?? 0,
          })}
        </span>
      </div>

      {/* 三栏荣耀榜单布局 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 获赞之星 Top 榜 */}
        <section className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-5">
          <div className="mb-3 flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--warning-soft)] text-[var(--warning-text)]">
              <Trophy className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[var(--text)]">
                {t('lbTopRecipients')}
              </h2>
            </div>
          </div>
          <RankedList
            entries={data?.topRecipients ?? []}
            countKey="lbKudosCount"
            emptyText={t('lbEmpty')}
            ptsUnit={t('lbPtsUnit')}
          />
        </section>

        {/* 最暖心伯乐榜 */}
        <section className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
              <HeartHandshake className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[var(--text)]">
                {t('lbTopGivers')}
              </h2>
              <p className="text-[11px] text-[var(--text-3)]">
                {t('lbTopGiversDesc')}
              </p>
            </div>
          </div>
          <RankedList
            entries={data?.topGivers ?? []}
            countKey="lbGiveCount"
            emptyText={t('lbEmpty')}
            ptsUnit={t('lbPtsUnit')}
          />
        </section>

        {/* 企业价值观分布 */}
        <section className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-3">
          <div className="mb-3 flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--info-soft)] text-[var(--info-text)]">
              <BarChart3 className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-bold text-[var(--text)]">
              {t('lbValueDist')}
            </h2>
          </div>

          {(data?.valueDistribution ?? []).length === 0 ? (
            <div className="flex flex-col items-center py-8 text-center text-xs text-[var(--text-3)]">
              <Award className="mb-2 h-6 w-6 opacity-40" />
              <span>{t('lbEmpty')}</span>
            </div>
          ) : (
            <div className="space-y-3">
              {(data?.valueDistribution ?? []).map((item) => {
                const style =
                  BADGE_COLOR_STYLES[item.badgeColor] ??
                  BADGE_COLOR_STYLES.emerald
                const active = badgeFilter === item.badgeId
                return (
                  <button
                    key={item.badgeId}
                    type="button"
                    onClick={() =>
                      onBadgeFilterChange(active ? 'all' : item.badgeId)
                    }
                    className={`w-full rounded-xl p-2.5 text-left transition ${
                      active
                        ? 'bg-[var(--primary-soft)] ring-1 ring-[var(--brand)]'
                        : 'bg-[var(--block-2)] kd-hover-fill'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${style.bg} ${style.text}`}
                        >
                          <ValueBadgeIcon
                            icon={item.badgeIcon}
                            className="h-3.5 w-3.5"
                          />
                        </span>
                        <span className="truncate text-xs font-semibold text-[var(--text)]">
                          {locale === 'en' && item.badgeNameEn
                            ? item.badgeNameEn
                            : item.badgeName}
                        </span>
                      </div>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--text-2)]">
                        {item.sharePct}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${style.bar}`}
                        style={{ width: `${Math.max(4, item.sharePct)}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-[var(--text-3)]">
                      <span>{t('lbKudosCount', { n: item.postCount })}</span>
                      <span>
                        {item.totalPoints} {t('lbPtsUnit')}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
