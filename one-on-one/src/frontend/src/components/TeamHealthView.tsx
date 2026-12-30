import { useState } from 'react'
import {
  AlertTriangle,
  Bell,
  Clock,
  Flame,
  HeartPulse,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { MoodBadge, UserAvatar, WorkloadBadge } from '@/components/Badges'
import { sendCareReminderApi } from '@/lib/api'
import { openUserCardSafe, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { TeamHealthResponse, TeamMemberHealth } from '@/lib/types'

function riskLevelClasses(level: TeamMemberHealth['riskLevel']): string {
  if (level === 'high') {
    return 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
  }
  if (level === 'warning') {
    return 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
  }
  return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
}

function reasonTagClasses(reason: string): string {
  if (reason === 'consecutive_overload' || reason === 'low_mood') {
    return 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
  }
  return 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
}

function pulseBarColor(mood: number, workload: string): string {
  if (mood <= 2 || workload === 'overloaded') return 'var(--danger)'
  if (mood === 3 || workload === 'heavy') return 'var(--warning)'
  return 'var(--brand)'
}

export function TeamHealthView({
  health,
  loading,
  onOpenPair,
  onStartSession,
}: {
  health: TeamHealthResponse | null
  loading: boolean
  onOpenPair: (pairId: string, sessionId?: string) => void
  onStartSession: (pairId: string) => void
}) {
  const { locale, t } = useLocale()
  const [remindingId, setRemindingId] = useState<string | null>(null)

  async function handleSendCare(member: TeamMemberHealth) {
    setRemindingId(member.pairId)
    try {
      const res = await sendCareReminderApi(member.pairId)
      await showToast(
        'success',
        res.delivered
          ? locale === 'zh'
            ? `已向 ${res.recipientName} 发送关怀提醒消息`
            : `Care reminder sent to ${res.recipientName}`
          : locale === 'zh'
            ? `已向 ${res.recipientName} 记录关怀提醒`
            : `Care reminder logged for ${res.recipientName}`,
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setRemindingId(null)
    }
  }

  if (loading && !health) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[88px] animate-pulse rounded-2xl bg-[var(--block)]"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-48 animate-pulse rounded-2xl bg-[var(--block)]"
            />
          ))}
        </div>
      </div>
    )
  }

  if (!health || health.members.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
          <Users className="size-5" />
        </div>
        <h3 className="mt-3 text-sm font-semibold text-[var(--text)]">
          {t('health.empty')}
        </h3>
        <p className="mt-1 max-w-sm text-xs text-[var(--text-3)]">
          {t('health.emptyDesc')}
        </p>
      </div>
    )
  }

  const { summary, members } = health

  return (
    <div className="space-y-4">
      {/* Privacy Banner */}
      <div className="flex items-start gap-2.5 rounded-2xl bg-[var(--private-soft)] px-4 py-3 text-xs text-[var(--private-text)]">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <span>{t('health.privacyNotice')}</span>
      </div>

      {/* 4 Team Risk KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="ooo-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('health.kpi.directReports')}</span>
            <Users className="size-4 text-[var(--primary-text)]" />
          </div>
          <div className="mt-2 text-2xl font-semibold leading-none tabular-nums text-[var(--text)]">
            {summary.directReportCount}
          </div>
          <div className="mt-2 text-[11px] tabular-nums text-[var(--text-3)]">
            {locale === 'zh' ? '团队均分' : 'Avg Mood'}{' '}
            {summary.avgTeamMood !== null ? `${summary.avgTeamMood} / 5` : '—'}
          </div>
        </div>

        <div className="ooo-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('health.kpi.atRisk')}</span>
            <AlertTriangle className="size-4 text-[var(--danger-text)]" />
          </div>
          <div
            className={`mt-2 text-2xl font-semibold leading-none tabular-nums ${
              summary.atRiskCount > 0
                ? 'text-[var(--danger-text)]'
                : 'text-[var(--primary-text)]'
            }`}
          >
            {summary.atRiskCount}
          </div>
          <div className="mt-2 text-[11px] tabular-nums text-[var(--text-3)]">
            {locale === 'zh' ? '情绪偏低关怀' : 'Low mood'}{' '}
            {summary.lowMoodCount}
          </div>
        </div>

        <div className="ooo-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('health.kpi.overdue')}</span>
            <Clock className="size-4 text-[var(--warning-text)]" />
          </div>
          <div
            className={`mt-2 text-2xl font-semibold leading-none tabular-nums ${
              summary.overdueCount > 0
                ? 'text-[var(--warning-text)]'
                : 'text-[var(--text)]'
            }`}
          >
            {summary.overdueCount}
          </div>
          <div className="mt-2 text-[11px] text-[var(--text-3)]">
            {locale === 'zh' ? '超过 21 天未谈话' : '>21 days since last 1-on-1'}
          </div>
        </div>

        <div className="ooo-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('health.kpi.overload')}</span>
            <Flame className="size-4 text-[var(--danger-text)]" />
          </div>
          <div
            className={`mt-2 text-2xl font-semibold leading-none tabular-nums ${
              summary.overloadCount > 0
                ? 'text-[var(--danger-text)]'
                : 'text-[var(--text)]'
            }`}
          >
            {summary.overloadCount}
          </div>
          <div className="mt-2 text-[11px] tabular-nums text-[var(--text-3)]">
            {t('health.rolledBacklog')} {summary.totalRolledActions}
          </div>
        </div>
      </div>

      {/* Direct Report Health Cards */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        {members.map((m) => (
          <article
            key={m.pairId}
            className="ooo-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 md:p-5"
          >
            <div>
              {/* Header row */}
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onOpenPair(m.pairId, m.latestSessionId)}
                  className="flex min-w-0 items-center gap-2.5 text-left"
                >
                  <span
                    onClick={(e) => {
                      e.stopPropagation()
                      void openUserCardSafe(m.memberId)
                    }}
                  >
                    <UserAvatar
                      userid={m.memberId}
                      name={m.memberName}
                      size={36}
                    />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--text)]">
                        {m.memberName}
                      </span>
                      <span
                        className={`inline-flex h-[20px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none ${riskLevelClasses(m.riskLevel)}`}
                      >
                        {t(`health.risk.${m.riskLevel}`)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-3)]">
                      {t(`cadence.${m.cadence}`)} ·{' '}
                      {t(`weekday.${m.preferredWeekday}`)} {m.preferredTime}
                    </div>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1.5">
                  <MoodBadge score={m.latestMoodScore} showLabel={false} />
                  <WorkloadBadge level={m.latestWorkloadLevel} />
                </div>
              </div>

              {/* Risk Tags */}
              {m.riskReasons.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {m.riskReasons.map((reason) => (
                    <span
                      key={reason}
                      className={`inline-flex h-[22px] items-center gap-1 rounded-full px-2.5 text-[11px] font-medium leading-none ${reasonTagClasses(reason)}`}
                    >
                      <AlertTriangle className="size-3 shrink-0" />
                      <span>{t(`health.tag.${reason}`)}</span>
                    </span>
                  ))}
                </div>
              )}

              {/* Metrics strip */}
              <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('health.lastSession')}
                  </div>
                  <div
                    className={`mt-1 font-semibold tabular-nums ${
                      m.overdue21d
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {m.daysSinceLastSession === null
                      ? t('health.noSessionYet')
                      : m.daysSinceLastSession === 0
                        ? t('health.today')
                        : `${m.daysSinceLastSession} ${t('health.daysAgo')}`}
                  </div>
                  {m.lastSessionDate && (
                    <div className="mt-0.5 text-[10px] tabular-nums text-[var(--text-3)]">
                      {m.lastSessionDate}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('health.rolledBacklog')}
                  </div>
                  <div
                    className={`mt-1 flex items-center gap-1 font-semibold tabular-nums ${
                      m.rolledActionCount > 0
                        ? 'text-[var(--warning-text)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    <RefreshCw className="size-3" />
                    <span>{m.rolledActionCount}</span>
                    <span className="text-[11px] font-normal text-[var(--text-3)]">
                      / {m.openActionCount}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('health.recentTrend')}
                  </div>
                  {m.recentPulses.length === 0 ? (
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">—</div>
                  ) : (
                    <div className="mt-1.5 flex h-6 items-end gap-1">
                      {m.recentPulses.map((pt) => (
                        <div
                          key={pt.sessionId}
                          title={`${pt.sessionDate} · ${pt.moodScore}/5 · ${t(`workload.${pt.workloadLevel}`)}`}
                          className="w-3.5 rounded-t-[4px] transition-all"
                          style={{
                            height: `${Math.max(24, (pt.moodScore / 5) * 100)}%`,
                            backgroundColor: pulseBarColor(
                              pt.moodScore,
                              pt.workloadLevel,
                            ),
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Footer actions */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenPair(m.pairId, m.latestSessionId)}
                className="inline-flex h-8 items-center gap-1 text-xs font-medium text-[var(--text-2)] transition-colors hover:text-[var(--primary-text)]"
              >
                <HeartPulse className="size-3.5" />
                <span>
                  {locale === 'zh' ? '查看谈话空间' : 'Open Workspace'}
                </span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={remindingId === m.pairId}
                  onClick={() => void handleSendCare(m)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)] disabled:opacity-50 whitespace-nowrap"
                >
                  <Bell className="size-3.5 shrink-0" />
                  <span>{t('health.sendCare')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartSession(m.pairId)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ooo-hover-primary whitespace-nowrap"
                >
                  <Plus className="size-3.5 shrink-0" />
                  <span>{t('health.startSession')}</span>
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}
