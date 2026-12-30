import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AnalyticsData,
  AttemptDetail,
  CertificateItem,
  CourseAssignment,
  CourseAttachment,
  CourseChapter,
  CourseSummary,
  DepartmentInfo,
  ExamItem,
  LearnerCourseStatus,
  MeResponse,
  PublicCertInfo,
  QuestionItem,
  WrongQuestionItem,
} from '@/lib/types'

const BASE = '/apps/academy/api'

export class ApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiFetch<T>(
  path: string,
  init?: RequestInit,
  options?: { publicApi?: boolean },
): Promise<T> {
  const headers = new Headers(init?.headers)
  if (!options?.publicApi) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (
    init?.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${BASE}${path}`, { ...init, headers })
  const data = (await res.json().catch(() => ({}))) as {
    error?: string
    code?: string
  } & T
  if (!res.ok) {
    if (res.status === 401 && !options?.publicApi) {
      invalidateAppTokenCache()
    }
    throw new ApiError(
      data.error || `请求失败 (${res.status})`,
      res.status,
      data.code,
    )
  }
  return data
}

// ---- Identity & Host ----
export function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me')
}

export function fetchDooTaskDepartments(): Promise<{
  items: Array<DepartmentInfo>
}> {
  return apiFetch('/dootask/departments')
}

export function createExportShortLink(payload: {
  filename: string
  contentBase64: string
  mime?: string
}): Promise<{ token: string; filename: string; url: string }> {
  return apiFetch('/exports', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

// ---- Public Cert Verify (no auth) ----
export function verifyPublicCertificate(
  code: string,
): Promise<{ found: boolean; certificate: PublicCertInfo }> {
  return apiFetch(
    `/public/certs/${encodeURIComponent(code.trim())}`,
    undefined,
    { publicApi: true },
  )
}

// ---- Courses ----
let coursesInflight: Promise<{ items: Array<CourseSummary> }> | null = null

export function fetchCoursesDedup(): Promise<{ items: Array<CourseSummary> }> {
  if (coursesInflight) return coursesInflight
  coursesInflight = apiFetch<{ items: Array<CourseSummary> }>(
    '/courses',
  ).finally(() => {
    coursesInflight = null
  })
  return coursesInflight
}

export function fetchCourseDetail(courseId: string): Promise<{
  course: CourseSummary
  chapters: Array<CourseChapter>
  attachments: Array<CourseAttachment>
  learners: Array<LearnerCourseStatus>
}> {
  return apiFetch(`/courses/${encodeURIComponent(courseId)}`)
}

export function createCourseApi(
  payload: Record<string, unknown>,
): Promise<{ course: CourseSummary }> {
  return apiFetch('/courses', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateCourseApi(
  courseId: string,
  payload: Record<string, unknown>,
): Promise<{ course: CourseSummary }> {
  return apiFetch(`/courses/${encodeURIComponent(courseId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteCourseApi(courseId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/courses/${encodeURIComponent(courseId)}`, {
    method: 'DELETE',
  })
}

export function createChapterApi(
  courseId: string,
  payload: {
    title: string
    contentMd: string
    durationMinutes: number
    required: boolean
    sortOrder?: number
  },
): Promise<{ chapterId: string; chapters: Array<CourseChapter> }> {
  return apiFetch(`/courses/${encodeURIComponent(courseId)}/chapters`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateChapterApi(
  courseId: string,
  chapterId: string,
  payload: Record<string, unknown>,
): Promise<{ chapters: Array<CourseChapter> }> {
  return apiFetch(
    `/courses/${encodeURIComponent(courseId)}/chapters/${encodeURIComponent(chapterId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export function deleteChapterApi(
  courseId: string,
  chapterId: string,
): Promise<{ ok: boolean }> {
  return apiFetch(
    `/courses/${encodeURIComponent(courseId)}/chapters/${encodeURIComponent(chapterId)}`,
    { method: 'DELETE' },
  )
}

export function updateChapterProgressApi(
  courseId: string,
  chapterId: string,
  payload: { completed: boolean; addSeconds?: number },
): Promise<{
  course: CourseSummary
  chapters: Array<CourseChapter>
  examUnlocked: boolean
}> {
  return apiFetch(
    `/courses/${encodeURIComponent(courseId)}/chapters/${encodeURIComponent(chapterId)}/progress`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function uploadCourseAttachmentApi(
  courseId: string,
  file: File,
  chapterId = '',
): Promise<{ attachment: CourseAttachment }> {
  const form = new FormData()
  if (chapterId) form.append('chapterId', chapterId)
  form.append('file', file)
  return apiFetch(`/courses/${encodeURIComponent(courseId)}/attachments`, {
    method: 'POST',
    body: form,
  })
}

export function getAttachmentShortLinkApi(
  courseId: string,
  attId: string,
): Promise<{ token: string; filename: string; url: string }> {
  return apiFetch(
    `/courses/${encodeURIComponent(courseId)}/attachments/${encodeURIComponent(attId)}/link`,
    { method: 'POST', body: '{}' },
  )
}

export function deleteAttachmentApi(
  courseId: string,
  attId: string,
): Promise<{ ok: boolean }> {
  return apiFetch(
    `/courses/${encodeURIComponent(courseId)}/attachments/${encodeURIComponent(attId)}`,
    { method: 'DELETE' },
  )
}

export function createAssignmentApi(
  courseId: string,
  payload: {
    targetType: 'all' | 'department' | 'users'
    targetIds: Array<number>
    targetNames: Array<{ id: number; name: string }>
    dueAt?: number | null
  },
): Promise<{ assignmentId: string; assignments: Array<CourseAssignment> }> {
  return apiFetch(`/courses/${encodeURIComponent(courseId)}/assignments`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function deleteAssignmentApi(
  courseId: string,
  assignId: string,
): Promise<{ ok: boolean }> {
  return apiFetch(
    `/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignId)}`,
    { method: 'DELETE' },
  )
}

export function remindCourseLearnersApi(
  courseId: string,
  payload: { userIds?: Array<number>; note?: string },
): Promise<{
  ok: boolean
  targetCount: number
  sentCount: number
  errors: Array<string>
}> {
  return apiFetch(`/courses/${encodeURIComponent(courseId)}/remind`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

// ---- Question Bank ----
export function fetchQuestions(params?: {
  category?: string
  qType?: string
  difficulty?: string
  keyword?: string
}): Promise<{
  items: Array<QuestionItem>
  total: number
  allCount: number
  categories: Array<string>
}> {
  const q = new URLSearchParams()
  if (params?.category) q.set('category', params.category)
  if (params?.qType) q.set('qType', params.qType)
  if (params?.difficulty) q.set('difficulty', params.difficulty)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return apiFetch(`/questions${qs ? `?${qs}` : ''}`)
}

export function createQuestionApi(
  payload: Record<string, unknown>,
): Promise<{ question: QuestionItem }> {
  return apiFetch('/questions', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateQuestionApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ question: QuestionItem }> {
  return apiFetch(`/questions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteQuestionApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/questions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function importQuestionsApi(
  rows: Array<Record<string, unknown>>,
): Promise<{ ok: boolean; createdCount: number }> {
  return apiFetch('/questions/import', {
    method: 'POST',
    body: JSON.stringify({ rows }),
  })
}

// ---- Exams & Attempts ----
export function fetchExams(): Promise<{ items: Array<ExamItem> }> {
  return apiFetch('/exams')
}

export function createExamApi(
  payload: Record<string, unknown>,
): Promise<{ exam: ExamItem }> {
  return apiFetch('/exams', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateExamApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ exam: ExamItem }> {
  return apiFetch(`/exams/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteExamApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/exams/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function startExamApi(examId: string): Promise<{
  resumed: boolean
  exam: ExamItem
  attempt: AttemptDetail
}> {
  return apiFetch(`/exams/${encodeURIComponent(examId)}/start`, {
    method: 'POST',
    body: '{}',
  })
}

export function fetchAttemptDetail(
  attemptId: string,
): Promise<{ exam: ExamItem; attempt: AttemptDetail }> {
  return apiFetch(`/attempts/${encodeURIComponent(attemptId)}`)
}

export function saveAttemptDraftApi(
  attemptId: string,
  payload: {
    answers: Record<string, string | Array<string>>
    flags: Array<string>
  },
): Promise<{ ok: boolean; savedAt: number }> {
  return apiFetch(`/attempts/${encodeURIComponent(attemptId)}/draft`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export function reportTabSwitchApi(
  attemptId: string,
  payload?: {
    answers?: Record<string, string | Array<string>>
    flags?: Array<string>
  },
): Promise<{
  tabSwitches: number
  maxTabSwitches: number
  exceeded: boolean
  forceSubmitted: boolean
  attempt?: AttemptDetail
}> {
  return apiFetch(`/attempts/${encodeURIComponent(attemptId)}/tab-switch`, {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  })
}

export function submitAttemptApi(
  attemptId: string,
  payload: {
    answers: Record<string, string | Array<string>>
    flags: Array<string>
    forceSubmitted?: boolean
  },
): Promise<{ attempt: AttemptDetail; certificate: CertificateItem | null }> {
  return apiFetch(`/attempts/${encodeURIComponent(attemptId)}/submit`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchPendingGrading(): Promise<{
  pending: Array<AttemptDetail>
  recentGraded: Array<AttemptDetail>
}> {
  return apiFetch('/grading/pending')
}

export function submitManualGradeApi(
  attemptId: string,
  grades: Array<{ questionId: string; score: number; comment: string }>,
): Promise<{
  attempt: AttemptDetail
  certificate: CertificateItem | null
  notified: boolean
}> {
  return apiFetch(`/attempts/${encodeURIComponent(attemptId)}/grade`, {
    method: 'POST',
    body: JSON.stringify({ grades }),
  })
}

// ---- Wrong Questions ----
export function fetchWrongQuestions(params?: {
  category?: string
  includeMastered?: boolean
}): Promise<{ items: Array<WrongQuestionItem> }> {
  const q = new URLSearchParams()
  if (params?.category) q.set('category', params.category)
  if (params?.includeMastered) q.set('includeMastered', 'true')
  const qs = q.toString()
  return apiFetch(`/wrong-questions${qs ? `?${qs}` : ''}`)
}

export function markWrongQuestionMasteredApi(
  questionId: string,
  mastered = true,
): Promise<{ ok: boolean }> {
  return apiFetch(
    `/wrong-questions/${encodeURIComponent(questionId)}/master`,
    {
      method: 'POST',
      body: JSON.stringify({ mastered }),
    },
  )
}

// ---- Certificates & Analytics ----
export function fetchCertificates(
  scope: 'mine' | 'all' = 'mine',
): Promise<{ items: Array<CertificateItem> }> {
  return apiFetch(`/certificates?scope=${scope}`)
}

export function revokeCertificateApi(
  id: string,
  status: 'valid' | 'revoked',
): Promise<{ certificate: CertificateItem }> {
  return apiFetch(`/certificates/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  })
}

export function fetchAnalytics(): Promise<AnalyticsData> {
  return apiFetch('/analytics')
}
