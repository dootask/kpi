export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser {
  userid: number
  nickname: string
  email?: string
  avatar?: string
  isAdmin: boolean
}

export interface MeResponse {
  user: AuthUser
  badges: {
    pendingCourses: number
    pendingExams: number
    pendingReview: number
    total: number
    myCerts: number
    wrongCount: number
  }
  version: string
}

export interface DepartmentInfo {
  id: number
  name: string
  parent_id: number
  member_count: number
  total_count: number
}

export interface CourseAttachment {
  id: string
  courseId: string
  chapterId: string
  filename: string
  ext: string
  mime: string
  size: number
  uploadedBy: number
  createdAt: number
}

export interface CourseChapter {
  id: string
  courseId: string
  title: string
  contentMd: string
  sortOrder: number
  durationMinutes: number
  required: boolean
  createdAt: number
  updatedAt: number
  completed: boolean
  studySeconds: number
  completedAt: number | null
  attachments: Array<CourseAttachment>
}

export interface TargetRef {
  id: number
  name: string
}

export interface CourseAssignment {
  id: string
  courseId: string
  targetType: 'all' | 'department' | 'users'
  targetIds: Array<number>
  targetNames: Array<TargetRef>
  dueAt: number | null
  assignedBy: number
  assignedByName: string
  createdAt: number
}

export interface LearnerCourseStatus {
  userId: number
  userName: string
  completedChapters: number
  requiredCompleted: number
  totalChapters: number
  requiredChapters: number
  percent: number
  studySeconds: number
  completed: boolean
  lastStudyAt: number | null
}

export interface CourseSummary {
  id: string
  title: string
  description: string
  category: string
  coverColor: string
  coverIcon: string
  required: boolean
  estimatedMinutes: number
  linkedExamId: string
  linkedExamTitle: string
  status: 'published' | 'draft' | 'archived'
  createdBy: number
  createdByName: string
  createdAt: number
  updatedAt: number
  totalChapters: number
  requiredChapters: number
  myCompletedChapters: number
  myCompletedRequired: number
  myPercent: number
  myStudySeconds: number
  examUnlocked: boolean
  learnerCount: number
  completedLearnerCount: number
  overallCompletionRate: number
  assignments: Array<CourseAssignment>
}

export type QuestionType = 'single' | 'multiple' | 'judge' | 'blank' | 'essay'
export type DifficultyLevel = 'easy' | 'medium' | 'hard'
export type PartialCreditRule = 'half' | 'all'

export interface QuestionOption {
  key: string
  text: string
}

export interface QuestionItem {
  id: string
  qType: QuestionType
  category: string
  difficulty: DifficultyLevel
  stem: string
  options: Array<QuestionOption>
  answer: string | Array<string>
  explanation: string
  defaultScore: number
  partialCreditRule: PartialCreditRule
  createdBy: number
  createdAt: number
  updatedAt: number
}

export interface FixedQuestionRef {
  questionId: string
  score: number
}

export interface RandomRule {
  category: string
  qType: string
  difficulty: string
  count: number
  scorePerQuestion: number
}

export interface ExamAttemptLite {
  id: string
  status: 'in_progress' | 'pending_review' | 'graded'
  totalScore: number | null
  maxScore: number
  passed: boolean | null
  tabSwitches: number
  startedAt: number
  submittedAt: number | null
  certCode: string
}

export interface ExamItem {
  id: string
  title: string
  description: string
  category: string
  mode: 'fixed' | 'random'
  questionRefs: Array<FixedQuestionRef>
  randomRules: Array<RandomRule>
  shuffleOptions: boolean
  durationMinutes: number
  passScore: number
  totalScore: number
  maxAttempts: number
  maxTabSwitches: number
  forceSubmitOnSwitch: boolean
  answerPolicy: 'immediate' | 'after_deadline'
  startAt: number | null
  endAt: number | null
  linkedCourseId: string
  linkedCourseTitle?: string
  partialCreditRule: PartialCreditRule
  certEnabled: boolean
  certTitle: string
  status: 'published' | 'draft' | 'closed'
  createdBy: number
  createdByName: string
  createdAt: number
  updatedAt: number
  unlocked?: boolean
  courseReqCompleted?: number
  courseReqTotal?: number
  myAttemptCount?: number
  activeAttemptId?: string
  myPassed?: boolean
  myPendingReview?: boolean
  myBestScore?: number | null
  myAttempts?: Array<ExamAttemptLite>
}

export interface PaperQuestion {
  questionId: string
  qType: QuestionType
  category: string
  difficulty: DifficultyLevel
  stem: string
  options: Array<QuestionOption>
  correctAnswer?: string | Array<string>
  explanation?: string
  score: number
  partialCreditRule: PartialCreditRule
}

export interface QuestionGradeResult {
  awarded: number
  maxScore: number
  correct: boolean
  partial: boolean
  needsManual: boolean
  comment: string
}

export interface AttemptDetail {
  id: string
  examId: string
  examTitle: string
  userId: number
  userName: string
  status: 'in_progress' | 'pending_review' | 'graded'
  paper: Array<PaperQuestion>
  answers: Record<string, string | Array<string>>
  flags: Array<string>
  grading: Record<string, QuestionGradeResult>
  answersRevealed: boolean
  objectiveScore: number | null
  subjectiveScore: number | null
  totalScore: number | null
  maxScore: number
  passed: boolean | null
  tabSwitches: number
  forceSubmitted: boolean
  startedAt: number
  deadlineAt: number
  submittedAt: number | null
  gradedAt: number | null
  gradedBy: number
  gradedByName: string
  updatedAt: number
  certCode: string
}

export interface WrongQuestionItem {
  userId: number
  questionId: string
  category: string
  qType: QuestionType
  difficulty: DifficultyLevel
  stem: string
  options: Array<QuestionOption>
  correctAnswer: string | Array<string>
  lastUserAnswer: string | Array<string>
  explanation: string
  wrongCount: number
  mastered: boolean
  lastWrongAt: number
}

export interface CertificateItem {
  id: string
  certCode: string
  examId: string
  examTitle: string
  courseId: string
  courseTitle: string
  attemptId: string
  userId: number
  holderName: string
  certTitle: string
  score: number
  maxScore: number
  status: 'valid' | 'revoked'
  issuedAt: number
  issuedDate: string
}

export interface PublicCertInfo {
  certCode: string
  maskedHolderName: string
  certTitle: string
  examTitle: string
  courseTitle: string
  issuedDate: string
  status: 'valid' | 'revoked'
  valid: boolean
}

export interface AnalyticsData {
  summary: {
    totalAttempts: number
    gradedAttempts: number
    pendingReviews: number
    passRate: number
    avgScore: number
    totalCerts: number
    avgCourseCompletionRate: number
    totalCourses: number
    totalExams: number
  }
  scoreDistribution: Array<{ bucket: string; count: number }>
  topWrongQuestions: Array<{
    questionId: string
    stem: string
    category: string
    qType: QuestionType
    wrongCount: number
  }>
  examBreakdown: Array<{
    examId: string
    title: string
    gradedCount: number
    passedCount: number
    passRate: number
    avgScore: number
    totalScore: number
  }>
  attempts: Array<{
    id: string
    examId: string
    examTitle: string
    userId: number
    userName: string
    status: string
    objectiveScore: number
    subjectiveScore: number
    totalScore: number
    maxScore: number
    passed: boolean
    tabSwitches: number
    forceSubmitted: boolean
    certCode: string
    submittedAt: string
  }>
  certificates: Array<CertificateItem>
}
