import { useState } from 'react'
import {
  Briefcase,
  Building2,
  Copy,
  Edit3,
  Globe,
  MapPin,
  PauseCircle,
  PlayCircle,
  QrCode,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import {
  EmploymentTypeBadge,
  JobStatusBadge,
  UserChip,
} from '@/components/RecruitingBadges'
import type { ShareEmbedTarget } from '@/components/ShareEmbedModal'
import { AppSelect } from '@/components/ui/AppSelect'
import { deleteJobApi, updateJobApi } from '@/lib/api'
import { summarizeMarkdown } from '@/lib/domain'
import { confirmAction, copyToClipboard, showToast } from '@/lib/dootask'
import { buildPublicJobUrl } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { Job, JobStatus } from '@/lib/types'

interface JobsViewProps {
  jobs: Array<Job>
  loading: boolean
  onEditJob: (job: Job) => void
  onShareTarget: (target: ShareEmbedTarget) => void
  onViewJobCandidates: (jobId: string) => void
  onRefresh: () => void
}

export function JobsView({
  jobs,
  loading,
  onEditJob,
  onShareTarget,
  onViewJobCandidates,
  onRefresh,
}: JobsViewProps) {
  const { t } = useLocale()
  const [statusFilter, setStatusFilter] = useState<JobStatus | 'all'>('all')
  const [deptFilter, setDeptFilter] = useState('all')
  const [keyword, setKeyword] = useState('')

  const departments = Array.from(
    new Set(jobs.map((j) => j.departmentName).filter(Boolean)),
  )

  const filteredJobs = jobs.filter((j) => {
    if (statusFilter !== 'all' && j.status !== statusFilter) return false
    if (deptFilter !== 'all' && j.departmentName !== deptFilter) return false
    if (keyword.trim()) {
      const kw = keyword.trim().toLowerCase()
      const hay = `${j.title} ${j.departmentName} ${j.location} ${j.salaryRange} ${j.slug}`.toLowerCase()
      if (!hay.includes(kw)) return false
    }
    return true
  })

  const handleCopyJobLink = async (job: Job) => {
    const url = buildPublicJobUrl(window.location.origin, job.slug)
    const ok = await copyToClipboard(url)
    if (ok) await showToast('success', `已复制「${job.title}」免登投递链接`)
  }

  const handleToggleStatus = async (job: Job) => {
    const nextStatus: JobStatus = job.status === 'open' ? 'paused' : 'open'
    if (nextStatus === 'paused') {
      const ok = await confirmAction({
        title: '确认暂停该职位招聘？',
        content: `暂停「${job.title}」后，外部候选人将暂时无法通过公开链接投递。`,
        okType: 'warning',
      })
      if (!ok) return
    }
    try {
      await updateJobApi(job.id, { status: nextStatus })
      await showToast(
        'success',
        nextStatus === 'open' ? '职位已重新开启招聘' : '职位已暂停对外投递',
      )
      onRefresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleDeleteJob = async (job: Job) => {
    const ok = await confirmAction({
      title: '确认删除该职位？',
      content: `删除「${job.title}」将同时移除该职位下的候选人与面试记录，此操作不可撤销。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteJobApi(job.id)
      await showToast('success', '职位已删除')
      onRefresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 顶部工具栏：移动端搜索独立占满第一行，第二行筛选胶囊与门户入口自动折行；桌面端保持单行等高 */}
      <div className="shrink-0 pb-3">
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <div className="relative w-full min-w-0 md:max-w-xs md:flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t('searchJobs')}
              className={`rc-input with-icon h-9 md:h-8 ${keyword ? 'pr-8' : ''}`}
            />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 md:flex-1">
            <AppSelect
              variant="pill"
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as JobStatus | 'all')}
              options={[
                { value: 'all', label: t('allStatus') },
                { value: 'open', label: t('jobStatus_open') },
                { value: 'paused', label: t('jobStatus_paused') },
                { value: 'closed', label: t('jobStatus_closed') },
              ]}
            />
            {departments.length > 0 && (
              <AppSelect
                variant="pill"
                value={deptFilter}
                onValueChange={setDeptFilter}
                options={[
                  { value: 'all', label: t('allDepartments') },
                  ...departments.map((d) => ({ value: d, label: d })),
                ]}
              />
            )}

            <button
              type="button"
              onClick={() =>
                onShareTarget({
                  title: t('publicPortalBtn'),
                  slug: null,
                })
              }
              className="inline-flex h-9 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-3.5 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] md:ml-auto"
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span>{t('publicPortalBtn')} / iframe</span>
            </button>
          </div>
        </div>
      </div>

      {/* 职位卡片列表 */}
      <div className="rc-safe-bottom -mx-4 flex-1 overflow-y-auto px-4 md:-mx-6 md:px-6">
        {loading && jobs.length === 0 ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-56 animate-pulse rounded-2xl bg-[var(--block)]"
              />
            ))}
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-16 text-center space-y-2">
            <Briefcase className="mx-auto h-8 w-8 text-[var(--text-4)]" />
            <p className="text-xs text-[var(--text-3)]">{t('emptyJobs')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 xl:grid-cols-3">
            {filteredJobs.map((job) => {
              const hcPercent = Math.min(
                100,
                Math.round(
                  (job.stats.hiredCount / Math.max(1, job.headcount)) * 100,
                ),
              )
              return (
                <article
                  key={job.id}
                  className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 space-y-3.5"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
                          {job.title}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                          {job.departmentName && (
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="h-3.5 w-3.5 text-[var(--text-3)]" />
                              {job.departmentName}
                            </span>
                          )}
                          {job.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 text-[var(--text-3)]" />
                              {job.location}
                            </span>
                          )}
                        </div>
                      </div>
                      <JobStatusBadge status={job.status} />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {job.salaryRange && (
                        <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--primary-text)]">
                          {job.salaryRange}
                        </span>
                      )}
                      <EmploymentTypeBadge type={job.employmentType} />
                      <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-xs font-medium text-[var(--text-2)] tabular-nums">
                        HC {job.stats.hiredCount} / {job.headcount}
                      </span>
                    </div>

                    {job.descriptionMd && (
                      <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                        {summarizeMarkdown(job.descriptionMd, 110)}
                      </p>
                    )}

                    {/* HC 进度与候选人统计 */}
                    <div className="rounded-xl bg-[var(--block-2)] p-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--text-2)]">
                          招聘达成进度
                        </span>
                        <span className="font-semibold tabular-nums text-[var(--text)]">
                          {hcPercent}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                        <div
                          className="h-full rounded-full bg-[var(--brand)] transition-all"
                          style={{ width: `${hcPercent}%` }}
                        />
                      </div>
                      <div className="flex min-h-5 items-center justify-between gap-2 pt-0.5 text-[11px] text-[var(--text-2)]">
                        <button
                          type="button"
                          onClick={() => onViewJobCandidates(job.id)}
                          className="inline-flex items-center gap-1 font-medium text-[var(--primary-text)] hover:underline"
                        >
                          <Users className="h-3 w-3 shrink-0" />
                          <span>
                            总候选人 {job.stats.totalCandidates} · 活跃{' '}
                            {job.stats.activeCount}
                          </span>
                        </button>
                        {job.stats.newCount > 0 && (
                          <span className="inline-flex h-[18px] shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full bg-[var(--info-soft)] px-2 text-[11px] font-semibold text-[var(--info-text)]">
                            <span className="leading-none tabular-nums">{job.stats.newCount}</span>
                            <span className="leading-none">新投递</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 负责人与面试官 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <UserChip
                        userid={job.ownerId}
                        name={job.ownerName}
                        avatar={job.ownerAvatar}
                        size="xs"
                      />
                      <span className="text-[11px] text-[var(--text-3)]">
                        面试官 {job.interviewers.length} 人
                      </span>
                    </div>
                  </div>

                  {/* 卡片底部快捷操作：复制链接 / 二维码与嵌入 / 编辑 / 暂停 / 删除 */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--separator)] pt-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyJobLink(job)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)] rc-hover-fill"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{t('copyLink')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onShareTarget({ title: job.title, slug: job.slug })
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                      >
                        <QrCode className="h-3 w-3" />
                        <span>二维码 / 嵌入</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title={job.status === 'open' ? '暂停招聘' : '恢复招聘'}
                        onClick={() => handleToggleStatus(job)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] rc-hover-fill"
                      >
                        {job.status === 'open' ? (
                          <PauseCircle className="h-3.5 w-3.5" />
                        ) : (
                          <PlayCircle className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                        )}
                      </button>
                      <button
                        type="button"
                        title={t('edit')}
                        onClick={() => onEditJob(job)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] rc-hover-fill"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t('delete')}
                        onClick={() => handleDeleteJob(job)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] rc-hover-fill"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
