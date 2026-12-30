import { useEffect, useState } from 'react'
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Circle,
  ExternalLink,
  Sparkles,
} from 'lucide-react'
import {
  RoleBadge,
  StageBadge,
  UserAvatar,
  UserChip,
} from '@/components/OnboardingBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import {
  fetchMyOnboarding,
  fetchProcessDetail,
  updateProcessItemApi,
} from '@/lib/api'
import { openUserCardSafe, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { EmployeeProcess, ProcessDetail } from '@/lib/types'

interface MyOnboardingViewProps {
  allOnboardingProcesses: Array<EmployeeProcess>
  isAdmin: boolean
  onOpenProbation: (processId: string) => void
  onChanged: () => void
}

export function MyOnboardingView({
  allOnboardingProcesses,
  isAdmin,
  onOpenProbation,
  onChanged,
}: MyOnboardingViewProps) {
  const { t } = useLocale()
  const [detail, setDetail] = useState<ProcessDetail | null>(null)
  const [previewId, setPreviewId] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [busyItemId, setBusyItemId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        if (previewId) {
          const d = await fetchProcessDetail(previewId)
          if (!cancelled) setDetail(d)
        } else {
          const res = await fetchMyOnboarding()
          if (!cancelled) {
            if (res.found && res.detail) {
              setDetail(res.detail)
            } else if (isAdmin && allOnboardingProcesses.length > 0) {
              const firstId = allOnboardingProcesses[0].id
              setPreviewId(firstId)
              const d = await fetchProcessDetail(firstId)
              if (!cancelled) setDetail(d)
            } else {
              setDetail(null)
            }
          }
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [previewId, isAdmin, allOnboardingProcesses.length])

  async function toggleItem(itemId: string, currentStatus: 'pending' | 'completed') {
    setBusyItemId(itemId)
    try {
      await updateProcessItemApi(itemId, {
        status: currentStatus === 'completed' ? 'pending' : 'completed',
      })
      if (detail) {
        const refreshed = await fetchProcessDetail(detail.process.id)
        setDetail(refreshed)
      }
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusyItemId(null)
    }
  }

  if (loading && !detail) {
    return (
      <div className="ob-safe-bottom -mx-4 flex-1 space-y-3 overflow-y-auto px-4 md:-mx-6 md:px-6">
        <div className="h-36 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="h-28 animate-pulse rounded-2xl bg-[var(--block)]" />
          <div className="h-28 animate-pulse rounded-2xl bg-[var(--block)]" />
        </div>
      </div>
    )
  }

  if (!detail) {
    return (
      <div className="ob-safe-bottom -mx-4 flex-1 overflow-y-auto px-4 md:-mx-6 md:px-6">
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
          <Sparkles className="h-10 w-10 text-[var(--primary-text)]" />
          <p className="mt-3 text-base font-semibold text-[var(--text)]">
            {t('myEmptyTitle')}
          </p>
          <p className="mt-1 max-w-md text-xs text-[var(--text-3)]">
            {t('myEmptyHint')}
          </p>
        </div>
      </div>
    )
  }

  const proc = detail.process
  const pendingItems = detail.items.filter((i) => i.status !== 'completed')
  const completedItems = detail.items.filter((i) => i.status === 'completed')
  const resources = detail.items.filter((i) => i.resourceUrl.trim() !== '')

  return (
    <div className="ob-safe-bottom -mx-4 flex-1 space-y-4 overflow-y-auto px-4 md:-mx-6 md:px-6">
      {/* 管理员视角切换条 */}
      {isAdmin && allOnboardingProcesses.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block)] px-3.5 py-2">
          <span className="text-xs font-medium text-[var(--text-2)]">
            {t('previewEmployee')}
          </span>
          <AppSelect
            variant="pill"
            value={detail.process.id}
            onValueChange={(val) => setPreviewId(val)}
            options={allOnboardingProcesses.map((p) => ({
              value: p.id,
              label: `${p.employeeName} · ${p.jobTitle || p.departmentName}`,
            }))}
          />
        </div>
      )}

      {/* 新人通关进度 Hero 卡 */}
      <div className="rounded-2xl bg-[var(--block)] p-5">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="flex items-center gap-3.5">
            <UserAvatar
              userid={proc.employeeUserId}
              name={proc.employeeName}
              avatar={proc.employeeAvatar}
              size="lg"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-[var(--text)]">
                  {t('myWelcomeTitle')}，{proc.employeeName}
                </h2>
                <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--primary-text)]">
                  {proc.departmentName} · {proc.jobTitle}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--text-2)]">
                {t('myWelcomeSub')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenProbation(proc.id)}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-4 text-xs font-semibold whitespace-nowrap text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] md:h-8"
          >
            <Award className="h-3.5 w-3.5" />
            <span>{t('myGoSelfReview')}</span>
          </button>
        </div>

        {/* 通关进度条 */}
        <div className="mt-5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--text-2)]">
              {t('myProgressTitle')} ({proc.metrics.completedItems}/
              {proc.metrics.totalItems})
            </span>
            <span className="text-sm font-bold tabular-nums text-[var(--primary-text)]">
              {proc.metrics.progressPct}%
            </span>
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
            <div
              className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
              style={{ width: `${proc.metrics.progressPct}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-3)]">
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              {t('startDateLabel')}: {proc.startDate}
            </span>
            {proc.probationEndDate && (
              <span>
                {t('probationEndLabel')}: {proc.probationEndDate}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 我的导师与主管名片 */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <button
          type="button"
          disabled={!proc.mentorId}
          onClick={() => {
            if (proc.mentorId > 0) void openUserCardSafe(proc.mentorId)
          }}
          className="flex items-center gap-3.5 rounded-2xl bg-[var(--block)] p-4 text-left transition ob-card-hover disabled:cursor-default"
        >
          <UserAvatar
            userid={proc.mentorId}
            name={proc.mentorName || '-'}
            avatar={proc.mentorAvatar}
            size="lg"
          />
          <div className="min-w-0 flex-1">
            <span className="inline-flex rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
              {t('myMentorCard')}
            </span>
            <p className="mt-1 truncate text-sm font-semibold text-[var(--text)]">
              {proc.mentorName || '-'}
            </p>
          </div>
        </button>

        <button
          type="button"
          disabled={!proc.managerId}
          onClick={() => {
            if (proc.managerId > 0) void openUserCardSafe(proc.managerId)
          }}
          className="flex items-center gap-3.5 rounded-2xl bg-[var(--block)] p-4 text-left transition ob-card-hover disabled:cursor-default"
        >
          <UserAvatar
            userid={proc.managerId}
            name={proc.managerName || '-'}
            avatar={proc.managerAvatar}
            size="lg"
          />
          <div className="min-w-0 flex-1">
            <span className="inline-flex rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
              {t('myManagerCard')}
            </span>
            <p className="mt-1 truncate text-sm font-semibold text-[var(--text)]">
              {proc.managerName || '-'}
            </p>
          </div>
        </button>
      </div>

      {/* HR 与 IT 对接人 + 直达资料库 */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-2">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('myTodayAndPending')} ({pendingItems.length})
          </h3>
          <div className="mt-3 space-y-2">
            {pendingItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--text-3)]">
                所有入职通关任务已全部完成
              </p>
            ) : (
              pendingItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-3 rounded-xl bg-[var(--block-2)] p-3"
                >
                  <button
                    type="button"
                    disabled={busyItemId === item.id}
                    onClick={() => void toggleItem(item.id, item.status)}
                    className="mt-0.5 shrink-0 text-[var(--text-3)] transition hover:text-[var(--primary-text)]"
                  >
                    <Circle className="h-4.5 w-4.5" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-[var(--text)]">
                        {item.title}
                      </span>
                      <StageBadge stage={item.stage} />
                      <RoleBadge role={item.ownerRole} />
                      {item.mandatory && (
                        <span className="rounded bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--danger-text)]">
                          {t('mandatoryTag')}
                        </span>
                      )}
                    </div>
                    {item.description && (
                      <p className="mt-1 text-xs text-[var(--text-2)]">
                        {item.description}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-3)]">
                      <span
                        className={
                          item.isOverdue
                            ? 'font-medium text-[var(--danger-text)]'
                            : ''
                        }
                      >
                        {item.dueDate}
                        {item.isOverdue ? ` (${t('overdueTag')})` : ''}
                      </span>
                      {item.assigneeName && (
                        <UserChip
                          userid={item.assigneeId}
                          name={item.assigneeName}
                          avatar={item.assigneeAvatar}
                          size="xs"
                        />
                      )}
                      {item.resourceUrl && (
                        <a
                          href={item.resourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[var(--link)] hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>
                            {item.resourceLabel || t('myOpenResource')}
                          </span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {completedItems.length > 0 && (
            <div className="mt-5">
              <h4 className="text-xs font-semibold text-[var(--text-3)]">
                {t('myCompletedItems')} ({completedItems.length})
              </h4>
              <div className="mt-2 space-y-1.5">
                {completedItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-xs text-[var(--text-3)]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      <span className="truncate line-through">
                        {item.title}
                      </span>
                    </div>
                    <StageBadge stage={item.stage} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 右侧：新人直达资料库 + HR/IT 联系人 */}
        <div className="space-y-3">
          <div className="rounded-2xl bg-[var(--block)] p-4">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <BookOpen className="h-4 w-4 text-[var(--primary-text)]" />
              <span>{t('myResourcesTitle')}</span>
            </div>
            <div className="mt-3 space-y-2">
              {resources.length === 0 ? (
                <p className="text-xs text-[var(--text-3)]">-</p>
              ) : (
                resources.map((r) => (
                  <a
                    key={r.id}
                    href={r.resourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs font-medium text-[var(--text)] transition ob-hover-fill"
                  >
                    <span className="truncate">
                      {r.resourceLabel || r.title}
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--link)]" />
                  </a>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-[var(--block)] p-4">
            <div className="flex flex-wrap gap-2">
              {proc.hrName && (
                <UserChip
                  userid={proc.hrId}
                  name={proc.hrName}
                  avatar={proc.hrAvatar}
                  prefix={t('myHrCard')}
                />
              )}
              {proc.itName && (
                <UserChip
                  userid={proc.itId}
                  name={proc.itName}
                  avatar={proc.itAvatar}
                  prefix={t('myItCard')}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
