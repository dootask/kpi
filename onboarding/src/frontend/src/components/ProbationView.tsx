import { useMemo, useState } from 'react'
import { Award, Calendar, ChevronRight, Clock } from 'lucide-react'
import {
  DecisionBadge,
  ProcessStatusBadge,
  UserAvatar,
  UserChip,
} from '@/components/OnboardingBadges'
import { useLocale } from '@/lib/i18n'
import type { EmployeeProcess } from '@/lib/types'

interface ProbationViewProps {
  processes: Array<EmployeeProcess>
  onOpenProbation: (processId: string) => void
}

type ProbationFilter = 'all' | 'soon' | 'pending' | 'done'

export function ProbationView({
  processes,
  onOpenProbation,
}: ProbationViewProps) {
  const { t } = useLocale()
  const [filter, setFilter] = useState<ProbationFilter>('all')

  const onboardingList = useMemo(
    () => processes.filter((p) => p.processType === 'onboarding'),
    [processes],
  )

  const filtered = useMemo(() => {
    return onboardingList.filter((p) => {
      if (filter === 'soon') return p.metrics.probationDueSoon
      if (filter === 'pending') return p.probationDecision === 'pending'
      if (filter === 'done') return p.probationDecision !== 'pending'
      return true
    })
  }, [onboardingList, filter])

  const pills: Array<{ id: ProbationFilter; label: string }> = [
    { id: 'all', label: t('probationAll') },
    { id: 'soon', label: t('probationSoonFilter') },
    { id: 'pending', label: t('probationPendingFilter') },
    { id: 'done', label: t('probationDoneFilter') },
  ]

  return (
    <div className="ob-safe-bottom -mx-4 flex-1 space-y-4 overflow-y-auto px-4 md:-mx-6 md:px-6">
      <div className="flex flex-wrap items-center gap-2">
        {pills.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setFilter(p.id)}
            className={`inline-flex h-10 shrink-0 items-center rounded-full px-3.5 text-xs font-medium whitespace-nowrap transition md:h-8 ${
              filter === p.id
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--block)] text-[var(--text-2)] ob-hover-block hover:text-[var(--text)]'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
          <Award className="h-10 w-10 text-[var(--text-4)]" />
          <p className="mt-3 text-sm font-medium text-[var(--text)]">
            {t('noProbationItems')}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((proc) => {
            const days = proc.metrics.daysUntilProbation
            const dueSoon = proc.metrics.probationDueSoon
            return (
              <div
                key={proc.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpenProbation(proc.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onOpenProbation(proc.id)
                  }
                }}
                className={`flex cursor-pointer flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4 transition ob-card-hover md:flex-row md:items-center ${
                  dueSoon ? 'ring-1 ring-[var(--warning)]' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <UserAvatar
                    userid={proc.employeeUserId}
                    name={proc.employeeName}
                    avatar={proc.employeeAvatar}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text)]">
                        {proc.employeeName}
                      </span>
                      <span className="text-xs text-[var(--text-2)]">
                        {proc.departmentName} · {proc.jobTitle}
                      </span>
                      <ProcessStatusBadge status={proc.status} />
                      <DecisionBadge decision={proc.probationDecision} />
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[var(--text-3)]">
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <Calendar className="h-3.5 w-3.5" />
                        {t('probationEndLabel')}:{' '}
                        <strong className="text-[var(--text-2)]">
                          {proc.probationEndDate || '-'}
                        </strong>
                      </span>

                      {dueSoon && days !== null && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warning-text)]">
                          <Clock className="h-3 w-3" />
                          {days < 0
                            ? t('probationOverdue')
                            : days === 0
                              ? t('probationToday')
                              : `${days} ${t('probationDueIn')}`}
                        </span>
                      )}

                      {proc.managerName && (
                        <UserChip
                          userid={proc.managerId}
                          name={proc.managerName}
                          avatar={proc.managerAvatar}
                          prefix={t('role_manager')}
                          size="xs"
                        />
                      )}
                      {proc.mentorName && (
                        <UserChip
                          userid={proc.mentorId}
                          name={proc.mentorName}
                          avatar={proc.mentorAvatar}
                          prefix={t('role_mentor')}
                          size="xs"
                        />
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 self-end md:self-center">
                  <span className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--primary-text)] md:h-8">
                    <span>{t('openProbationReview')}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
