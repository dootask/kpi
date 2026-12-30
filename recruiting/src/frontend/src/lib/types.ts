export type EmploymentType = 'full_time' | 'intern' | 'part_time' | 'contractor'
export type JobStatus = 'open' | 'paused' | 'closed'

export type CandidateStage =
  | 'new'
  | 'screening'
  | 'interview_1'
  | 'interview_2'
  | 'offer'
  | 'hired'
  | 'rejected'

export type CandidateSource =
  | 'portal'
  | 'referral'
  | 'direct'
  | 'agency'
  | 'campus'

export type InterviewStatus = 'scheduled' | 'completed' | 'cancelled'
export type EvaluationRecommendation =
  | 'strong_yes'
  | 'recommend'
  | 'undecided'
  | 'no'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser extends UserLite {
  isAdmin: boolean
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  level: number
}

export interface Job {
  id: string
  slug: string
  title: string
  departmentId: number | null
  departmentName: string
  location: string
  salaryRange: string
  employmentType: EmploymentType
  headcount: number
  descriptionMd: string
  ownerId: number
  ownerName: string
  ownerAvatar: string
  interviewerIds: Array<number>
  interviewers: Array<UserLite>
  status: JobStatus
  publicEnabled: boolean
  createdBy: number
  createdAt: string
  updatedAt: string
  stats: {
    totalCandidates: number
    newCount: number
    activeCount: number
    offerCount: number
    hiredCount: number
    rejectedCount: number
  }
}

/** 对外公开免登录接口返回的最小脱敏职位对象（绝不含内部员工 ID、面试官或内部备注） */
export interface PublicJobSummary {
  slug: string
  title: string
  departmentName: string
  location: string
  salaryRange: string
  employmentType: EmploymentType
  headcount: number
  summary: string
  updatedAt: string
}

export interface PublicJobDetail extends PublicJobSummary {
  descriptionMd: string
}

export interface InterviewRecord {
  id: string
  candidateId: string
  jobId: string
  roundName: string
  scheduledAt: string
  locationOrLink: string
  interviewerIds: Array<number>
  interviewers: Array<UserLite>
  status: InterviewStatus
  notes: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface EvaluationRecord {
  id: string
  interviewId: string | null
  candidateId: string
  reviewerId: number
  reviewerName: string
  reviewerAvatar: string
  scoreSkill: number
  scoreCommunication: number
  scoreCulture: number
  avgScore: number
  recommendation: EvaluationRecommendation
  comment: string
  createdAt: string
  updatedAt: string
}

export interface Candidate {
  id: string
  applicationCode: string
  jobId: string
  jobTitle: string
  jobDepartmentName: string
  name: string
  phone: string
  email: string
  expectedSalary: string
  source: CandidateSource
  intro: string
  stage: CandidateStage
  rejectReason: string
  hasResume: boolean
  resumeFileId: string | null
  resumeFileName: string
  resumeFileSize: number
  resumeMimeType: string
  ownerId: number
  ownerName: string
  ownerAvatar: string
  notes: string
  createdBy: number
  createdAt: string
  updatedAt: string
  interviewCount: number
  nextInterviewAt: string | null
  evaluationCount: number
  avgScore: number | null
  latestRecommendation: EvaluationRecommendation | null
  interviews?: Array<InterviewRecord>
  evaluations?: Array<EvaluationRecord>
}

export interface StageCountMap {
  new: number
  screening: number
  interview_1: number
  interview_2: number
  offer: number
  hired: number
  rejected: number
}

export interface AnalyticsKpi {
  openJobs: number
  totalHeadcount: number
  activeCandidates: number
  newCandidates: number
  interviewsThisWeek: number
  offerCount: number
  hiredCount: number
  totalCandidates: number
  offerConversionRate: number
}

export interface FunnelStep {
  stage: Exclude<CandidateStage, 'rejected'>
  count: number
  reachedCount: number
  conversionRate: number
}

export interface JobProgressRow {
  jobId: string
  slug: string
  title: string
  departmentName: string
  location: string
  salaryRange: string
  status: JobStatus
  headcount: number
  totalCandidates: number
  newCount: number
  screeningCount: number
  interview1Count: number
  interview2Count: number
  offerCount: number
  hiredCount: number
  rejectedCount: number
  hcCompletionRate: number
  offerConversionRate: number
}

export interface SourceDistributionItem {
  source: CandidateSource
  count: number
  percentage: number
}

export interface AnalyticsResponse {
  kpi: AnalyticsKpi
  funnel: Array<FunnelStep>
  rejectedCount: number
  jobProgress: Array<JobProgressRow>
  sourceDistribution: Array<SourceDistributionItem>
}

export interface MeResponse {
  user: AuthUser
  pendingNewCount: number
  version: string
}
