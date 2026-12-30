import type {
  AnalyticsKpi,
  Candidate,
  CandidateSource,
  CandidateStage,
  EmploymentType,
  EvaluationRecommendation,
  FunnelStep,
  Job,
  JobProgressRow,
  JobStatus,
  SourceDistributionItem,
} from '@/lib/types'

export const ACTIVE_STAGES: ReadonlyArray<Exclude<CandidateStage, 'rejected'>> =
  ['new', 'screening', 'interview_1', 'interview_2', 'offer', 'hired']

export const ALL_STAGES: ReadonlyArray<CandidateStage> = [
  ...ACTIVE_STAGES,
  'rejected',
]

export const ALL_SOURCES: ReadonlyArray<CandidateSource> = [
  'portal',
  'referral',
  'direct',
  'agency',
  'campus',
]

export const STAGE_ORDER: Record<CandidateStage, number> = {
  new: 0,
  screening: 1,
  interview_1: 2,
  interview_2: 3,
  offer: 4,
  hired: 5,
  rejected: -1,
}

export const STAGE_LABELS_ZH: Record<CandidateStage, string> = {
  new: '新投递',
  screening: '初筛通过',
  interview_1: '一面',
  interview_2: '复试',
  offer: 'Offer',
  hired: '已入职',
  rejected: '淘汰归档',
}

export const SOURCE_LABELS_ZH: Record<CandidateSource, string> = {
  portal: '公开门户',
  referral: '内部推荐',
  direct: '主动寻访',
  agency: '猎头渠道',
  campus: '校园招聘',
}

export const EMPLOYMENT_TYPE_LABELS_ZH: Record<EmploymentType, string> = {
  full_time: '全职',
  intern: '实习',
  part_time: '兼职',
  contractor: '外包',
}

export const JOB_STATUS_LABELS_ZH: Record<JobStatus, string> = {
  open: '招聘中',
  paused: '已暂停',
  closed: '已关闭',
}

export const RECOMMENDATION_LABELS_ZH: Record<
  EvaluationRecommendation,
  string
> = {
  strong_yes: '强烈推荐',
  recommend: '推荐',
  undecided: '待定',
  no: '不推荐',
}

export function getNextStage(
  stage: CandidateStage,
): Exclude<CandidateStage, 'rejected'> | null {
  const idx = ACTIVE_STAGES.indexOf(stage as Exclude<CandidateStage, 'rejected'>)
  if (idx < 0 || idx >= ACTIVE_STAGES.length - 1) return null
  return ACTIVE_STAGES[idx + 1]
}

export function slugifyTitle(title: string, fallbackSuffix: string): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  if (ascii.length >= 3) {
    return ascii
  }
  return `job-${fallbackSuffix.toLowerCase()}`
}

export function sanitizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

export function summarizeMarkdown(md: string, maxLen = 120): string {
  const plain = md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_`~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain.length <= maxLen) return plain
  return `${plain.slice(0, maxLen).trim()}…`
}

export function computeAvgScore(
  skill: number,
  comm: number,
  culture: number,
): number {
  return Math.round(((skill + comm + culture) / 3) * 10) / 10
}

export function isDateInCurrentWeek(
  isoOrLocalDateTime: string,
  now: Date = new Date(),
): boolean {
  const parsed = new Date(isoOrLocalDateTime.replace(' ', 'T'))
  if (Number.isNaN(parsed.getTime())) return false

  const start = new Date(now)
  const day = start.getDay()
  const diffToMonday = day === 0 ? -6 : 1 - day
  start.setDate(start.getDate() + diffToMonday)
  start.setHours(0, 0, 0, 0)

  const end = new Date(start)
  end.setDate(start.getDate() + 7)

  return parsed.getTime() >= start.getTime() && parsed.getTime() < end.getTime()
}

export function computeAnalyticsData(params: {
  jobs: Array<Job>
  candidates: Array<Candidate>
  scheduledInterviewTimes: Array<string>
  now?: Date
}): {
  kpi: AnalyticsKpi
  funnel: Array<FunnelStep>
  rejectedCount: number
  jobProgress: Array<JobProgressRow>
  sourceDistribution: Array<SourceDistributionItem>
} {
  const { jobs, candidates, scheduledInterviewTimes, now = new Date() } = params

  const openJobs = jobs.filter((j) => j.status === 'open')
  const totalHeadcount = openJobs.reduce(
    (sum, j) => sum + Math.max(1, j.headcount),
    0,
  )

  const stageCounts: Record<CandidateStage, number> = {
    new: 0,
    screening: 0,
    interview_1: 0,
    interview_2: 0,
    offer: 0,
    hired: 0,
    rejected: 0,
  }
  const sourceCounts: Record<CandidateSource, number> = {
    portal: 0,
    referral: 0,
    direct: 0,
    agency: 0,
    campus: 0,
  }

  for (const c of candidates) {
    stageCounts[c.stage] = (stageCounts[c.stage] ?? 0) + 1
    sourceCounts[c.source] = (sourceCounts[c.source] ?? 0) + 1
  }

  const totalCandidates = candidates.length
  const offerAndHired = stageCounts.offer + stageCounts.hired
  const activeCandidates =
    totalCandidates - stageCounts.rejected - stageCounts.hired
  const interviewsThisWeek = scheduledInterviewTimes.filter((dt) =>
    isDateInCurrentWeek(dt, now),
  ).length

  const offerConversionRate =
    totalCandidates > 0
      ? Math.round((offerAndHired / totalCandidates) * 1000) / 10
      : 0

  const kpi: AnalyticsKpi = {
    openJobs: openJobs.length,
    totalHeadcount,
    activeCandidates,
    newCandidates: stageCounts.new,
    interviewsThisWeek,
    offerCount: stageCounts.offer,
    hiredCount: stageCounts.hired,
    totalCandidates,
    offerConversionRate,
  }

  // 漏斗：某阶段累计到达数（所有处于当前及之后阶段的候选人；新投递含全部候选人）
  const funnel: Array<FunnelStep> = ACTIVE_STAGES.map((stage, idx) => {
    let reachedCount = 0
    if (idx === 0) {
      reachedCount = totalCandidates
    } else {
      for (let j = idx; j < ACTIVE_STAGES.length; j += 1) {
        reachedCount += stageCounts[ACTIVE_STAGES[j]]
      }
    }
    const conversionRate =
      totalCandidates > 0
        ? Math.round((reachedCount / totalCandidates) * 1000) / 10
        : 0
    return {
      stage,
      count: stageCounts[stage],
      reachedCount,
      conversionRate,
    }
  })

  // 各职位进度汇总
  const byJob = new Map<string, Array<Candidate>>()
  for (const c of candidates) {
    const arr = byJob.get(c.jobId) ?? []
    arr.push(c)
    byJob.set(c.jobId, arr)
  }

  const jobProgress: Array<JobProgressRow> = jobs.map((job) => {
    const list = byJob.get(job.id) ?? []
    const cnt: Record<CandidateStage, number> = {
      new: 0,
      screening: 0,
      interview_1: 0,
      interview_2: 0,
      offer: 0,
      hired: 0,
      rejected: 0,
    }
    for (const c of list) cnt[c.stage] += 1
    const total = list.length
    const hc = Math.max(1, job.headcount)
    const hcCompletionRate = Math.min(
      100,
      Math.round((cnt.hired / hc) * 1000) / 10,
    )
    const jobOfferConv =
      total > 0
        ? Math.round(((cnt.offer + cnt.hired) / total) * 1000) / 10
        : 0

    return {
      jobId: job.id,
      slug: job.slug,
      title: job.title,
      departmentName: job.departmentName,
      location: job.location,
      salaryRange: job.salaryRange,
      status: job.status,
      headcount: hc,
      totalCandidates: total,
      newCount: cnt.new,
      screeningCount: cnt.screening,
      interview1Count: cnt.interview_1,
      interview2Count: cnt.interview_2,
      offerCount: cnt.offer,
      hiredCount: cnt.hired,
      rejectedCount: cnt.rejected,
      hcCompletionRate,
      offerConversionRate: jobOfferConv,
    }
  })

  const sourceDistribution: Array<SourceDistributionItem> = ALL_SOURCES.map(
    (source) => {
      const count = sourceCounts[source]
      const percentage =
        totalCandidates > 0
          ? Math.round((count / totalCandidates) * 1000) / 10
          : 0
      return { source, count, percentage }
    },
  ).sort((a, b) => b.count - a.count)

  return {
    kpi,
    funnel,
    rejectedCount: stageCounts.rejected,
    jobProgress,
    sourceDistribution,
  }
}

/** 自动计算 SheetJS !cols 列宽（兼容中英文字符宽度） */
export function autoCols(
  aoa: Array<Array<string | number>>,
): Array<{ wch: number }> {
  const widths: Array<number> = []
  for (const row of aoa) {
    row.forEach((cell, colIdx) => {
      const str = String(cell ?? '')
      let len = 0
      for (const ch of str) {
        len += ch.charCodeAt(0) > 255 ? 2 : 1
      }
      widths[colIdx] = Math.min(46, Math.max(widths[colIdx] ?? 10, len + 3))
    })
  }
  return widths.map((wch) => ({ wch }))
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
