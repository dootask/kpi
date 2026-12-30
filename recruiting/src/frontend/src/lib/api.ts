import { clearAppTokenCache, getAppTokenSafe } from '@/lib/dootask'
import type {
  AnalyticsResponse,
  Candidate,
  CandidateSource,
  CandidateStage,
  DepartmentLite,
  EmploymentType,
  EvaluationRecommendation,
  EvaluationRecord,
  InterviewRecord,
  InterviewStatus,
  Job,
  JobStatus,
  MeResponse,
  PublicJobDetail,
  PublicJobSummary,
  StageCountMap,
  UserLite,
} from '@/lib/types'

const BASE = '/apps/recruiting'

async function apiFetch<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    formData?: FormData
    publicApi?: boolean
  } = {},
): Promise<T> {
  const send = async (): Promise<Response> => {
    const headers: Record<string, string> = {}
    if (!options.publicApi) {
      const token = await getAppTokenSafe()
      if (token) {
        headers.Authorization = `Bearer ${token}`
      }
    }

    let body: BodyInit | undefined
    if (options.formData) {
      body = options.formData
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.body)
    }

    return fetch(`${BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body,
    })
  }

  let res = await send()
  if (res.status === 401 && !options.publicApi) {
    clearAppTokenCache()
    res = await send()
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: string
  } & T

  if (!res.ok) {
    throw new Error(data.error || `请求失败（HTTP ${res.status}）`)
  }
  return data
}

export function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/api/me')
}

export function fetchDepartments(): Promise<{ items: Array<DepartmentLite> }> {
  return apiFetch<{ items: Array<DepartmentLite> }>('/api/dootask/departments')
}

export function fetchJobs(params?: {
  status?: JobStatus | 'all'
  department?: string
  keyword?: string
}): Promise<{ items: Array<Job>; total: number }> {
  const qs = new URLSearchParams()
  if (params?.status && params.status !== 'all') qs.set('status', params.status)
  if (params?.department && params.department !== 'all') {
    qs.set('department', params.department)
  }
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch(`/api/jobs${suffix}`)
}

export function createJobApi(payload: {
  title: string
  slug?: string
  departmentId?: number | null
  departmentName?: string
  location?: string
  salaryRange?: string
  employmentType?: EmploymentType
  headcount?: number
  descriptionMd?: string
  ownerId?: number
  ownerName?: string
  ownerAvatar?: string
  interviewers?: Array<UserLite>
  status?: JobStatus
  publicEnabled?: boolean
}): Promise<{ job: Job }> {
  return apiFetch('/api/jobs', { method: 'POST', body: payload })
}

export function updateJobApi(
  id: string,
  payload: Partial<{
    title: string
    slug: string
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
    interviewers: Array<UserLite>
    status: JobStatus
    publicEnabled: boolean
  }>,
): Promise<{ job: Job }> {
  return apiFetch(`/api/jobs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteJobApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/jobs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchCandidates(params?: {
  jobId?: string
  stage?: CandidateStage | 'all'
  source?: CandidateSource | 'all'
  keyword?: string
}): Promise<{
  items: Array<Candidate>
  stageCounts: StageCountMap
  total: number
}> {
  const qs = new URLSearchParams()
  if (params?.jobId && params.jobId !== 'all') qs.set('jobId', params.jobId)
  if (params?.stage && params.stage !== 'all') qs.set('stage', params.stage)
  if (params?.source && params.source !== 'all') qs.set('source', params.source)
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch(`/api/candidates${suffix}`)
}

export function fetchCandidateDetail(id: string): Promise<{
  candidate: Candidate
}> {
  return apiFetch(`/api/candidates/${encodeURIComponent(id)}`)
}

export function createCandidateApi(
  formData: FormData,
): Promise<{ candidate: Candidate }> {
  return apiFetch('/api/candidates', { method: 'POST', formData })
}

export function updateCandidateApi(
  id: string,
  payload: Partial<{
    name: string
    phone: string
    email: string
    expectedSalary: string
    source: CandidateSource
    intro: string
    stage: CandidateStage
    rejectReason: string
    notes: string
  }>,
): Promise<{ candidate: Candidate }> {
  return apiFetch(`/api/candidates/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function uploadCandidateResumeApi(
  id: string,
  file: File,
): Promise<{ candidate: Candidate }> {
  const fd = new FormData()
  fd.append('resume', file)
  return apiFetch(`/api/candidates/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
    formData: fd,
  })
}

export function scheduleInterviewApi(
  candidateId: string,
  payload: {
    roundName: string
    scheduledAt: string
    locationOrLink?: string
    interviewers?: Array<UserLite>
    notes?: string
  },
): Promise<{ interview: InterviewRecord; candidate: Candidate }> {
  return apiFetch(
    `/api/candidates/${encodeURIComponent(candidateId)}/interviews`,
    { method: 'POST', body: payload },
  )
}

export function updateInterviewApi(
  interviewId: string,
  payload: { status?: InterviewStatus; notes?: string },
): Promise<{ interview: InterviewRecord }> {
  return apiFetch(`/api/interviews/${encodeURIComponent(interviewId)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function submitEvaluationApi(
  candidateId: string,
  payload: {
    interviewId?: string | null
    scoreSkill: number
    scoreCommunication: number
    scoreCulture: number
    recommendation: EvaluationRecommendation
    comment?: string
  },
): Promise<{ evaluation: EvaluationRecord; candidate: Candidate }> {
  return apiFetch(
    `/api/candidates/${encodeURIComponent(candidateId)}/evaluations`,
    { method: 'POST', body: payload },
  )
}

export function signResumeDownloadApi(
  fileId: string,
  inline = false,
): Promise<{
  url: string
  filename: string
  mimeType: string
  expiresInSeconds: number
}> {
  return apiFetch('/api/downloads/sign', {
    method: 'POST',
    body: { fileId, inline },
  })
}

export function fetchAnalytics(): Promise<AnalyticsResponse> {
  return apiFetch<AnalyticsResponse>('/api/analytics')
}

export function createExportShortLinkApi(payload: {
  filename: string
  contentBase64: string
  count: number
  mime?: string
}): Promise<{
  url: string
  token: string
  filename: string
  count: number
  format: 'xlsx' | 'csv'
}> {
  return apiFetch('/api/exports', {
    method: 'POST',
    body: payload,
  })
}

export function exportAnalyticsCsvApi(): Promise<{
  url: string
  filename: string
  count: number
  format: 'csv'
}> {
  return apiFetch('/api/analytics/export?format=csv', {
    method: 'POST',
    body: { format: 'csv' },
  })
}

// ---- Public Career Portal APIs (No Login) ----

export function fetchPublicJobs(params?: {
  department?: string
  employmentType?: EmploymentType | 'all'
  keyword?: string
}): Promise<{
  items: Array<PublicJobSummary>
  departments: Array<string>
  total: number
}> {
  const qs = new URLSearchParams()
  if (params?.department && params.department !== 'all') {
    qs.set('department', params.department)
  }
  if (params?.employmentType && params.employmentType !== 'all') {
    qs.set('employmentType', params.employmentType)
  }
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch(`/api/public/jobs${suffix}`, { publicApi: true })
}

export function fetchPublicJobDetail(
  slug: string,
): Promise<{ job: PublicJobDetail }> {
  return apiFetch(`/api/public/jobs/${encodeURIComponent(slug)}`, {
    publicApi: true,
  })
}

export function submitPublicApplicationApi(
  slug: string,
  formData: FormData,
): Promise<{
  applicationCode: string
  jobSlug: string
  jobTitle: string
}> {
  return apiFetch(`/api/public/jobs/${encodeURIComponent(slug)}/apply`, {
    method: 'POST',
    formData,
    publicApi: true,
  })
}
