export type CasePriority = 'P0' | 'P1' | 'P2' | 'P3'

export type CaseType =
  | 'functional'
  | 'api'
  | 'performance'
  | 'security'
  | 'compatibility'

export type ExecutionStatus =
  | 'untested'
  | 'passed'
  | 'failed'
  | 'blocked'
  | 'skipped'

export type PlanStatus = 'active' | 'completed' | 'archived'

export type QualityVerdict = 'pass' | 'risk' | 'block'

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

export interface DooTaskProjectLite {
  id: number
  name: string
  desc?: string
  isDemo?: boolean
}

export interface DooTaskTaskLite {
  id: number
  projectId: number
  name: string
  completeAt?: string | null
  completed: boolean
}

export interface DooTaskDialogLite {
  id: number
  name: string
  type: 'group'
  avatar?: string
  people?: number
}

export interface TestStep {
  id: string
  action: string
  expected: string
}

export interface StepResult {
  stepId: string
  status: ExecutionStatus
  actual: string
}

export interface LinkedBug {
  taskId: number
  title: string
  completed: boolean
  projectId?: number | null
  linkedAt: string
  syncedAt?: string | null
}

export interface TestModule {
  id: string
  projectId: number
  parentId: string | null
  name: string
  sortOrder: number
  caseCount: number
  createdAt: string
  updatedAt: string
}

export interface TestCase {
  id: string
  projectId: number
  caseCode: string
  title: string
  moduleId: string | null
  moduleName: string
  modulePath: string
  priority: CasePriority
  caseType: CaseType
  preconditions: string
  steps: Array<TestStep>
  ownerId: number
  ownerName: string
  ownerAvatar: string
  tags: Array<string>
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface PlanStats {
  total: number
  untested: number
  passed: number
  failed: number
  blocked: number
  skipped: number
  executed: number
  passRate: number
  executionRate: number
  linkedBugCount: number
  unresolvedBugCount: number
  p0FailedCount: number
  p0BlockedCount: number
  verdict: QualityVerdict
  verdictReason: string
}

export interface TestPlanItem {
  id: string
  planId: string
  sourceCaseId: string | null
  caseCode: string
  title: string
  moduleName: string
  modulePath: string
  priority: CasePriority
  caseType: CaseType
  preconditions: string
  steps: Array<TestStep>
  tags: Array<string>
  status: ExecutionStatus
  actualResult: string
  stepResults: Array<StepResult>
  linkedBugs: Array<LinkedBug>
  executedBy: number | null
  executedByName: string
  executedAt: string | null
  sortOrder: number
  updatedAt: string
}

export interface TestPlan {
  id: string
  projectId: number
  projectName: string
  title: string
  version: string
  description: string
  status: PlanStatus
  ownerId: number
  ownerName: string
  ownerAvatar: string
  dueDate: string | null
  publicToken: string | null
  createdBy: number
  createdAt: string
  updatedAt: string
  stats: PlanStats
  items?: Array<TestPlanItem>
}

export interface ModuleHealthItem {
  modulePath: string
  total: number
  passed: number
  failed: number
  blocked: number
  skipped: number
  untested: number
  passRate: number
  bugCount: number
}

export interface BlockerIssueItem {
  planId: string
  planTitle: string
  version: string
  itemId: string
  caseCode: string
  title: string
  modulePath: string
  priority: CasePriority
  status: ExecutionStatus
  actualResult: string
  linkedBugs: Array<LinkedBug>
}

export interface QualityReportSummary {
  overview: {
    totalPlans: number
    activePlans: number
    totalExecutions: number
    overallPassRate: number
    totalLinkedBugs: number
    unresolvedBugs: number
    blockedPlansCount: number
  }
  plans: Array<TestPlan>
  selectedPlan: TestPlan | null
  moduleHealth: Array<ModuleHealthItem>
  blockers: Array<BlockerIssueItem>
}

export interface ParsedImportRow {
  rowNumber: number
  modulePath: string
  title: string
  priority: CasePriority
  caseType: CaseType
  preconditions: string
  steps: Array<TestStep>
  tags: Array<string>
  valid: boolean
  errors: Array<string>
}

export interface ImportPreviewResult {
  filename: string
  totalRows: number
  validRows: number
  invalidRows: number
  rows: Array<ParsedImportRow>
}

export interface MeResponse {
  user: AuthUser
  version: string
  counts: {
    totalCases: number
    activePlans: number
    failedOrBlockedCount: number
    blockedReleasePlans: number
  }
  demoProjectId: number
}

export interface PublicQualityReport {
  title: string
  version: string
  projectName: string
  status: PlanStatus
  dueDate: string | null
  updatedAt: string
  stats: PlanStats
  moduleHealth: Array<ModuleHealthItem>
}
