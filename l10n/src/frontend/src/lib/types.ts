export type Role = 'admin' | 'developer' | 'translator' | 'reviewer'
export type FormatType = 'json' | 'yaml' | 'po' | 'xliff'
export type TranslationStatus =
  | 'untranslated'
  | 'draft'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'needs_update'

export interface User {
  id: number
  nickname: string
  email?: string
  avatar?: string
  profession?: string
  departmentIds: number[]
  departmentName?: string
  isSystemAdmin: boolean
  isAdmin: boolean
}

export interface QARuleConfig {
  printf: boolean
  bracesIcu: boolean
  htmlTags: boolean
  quotes: boolean
  whitespaceNewline: boolean
  requiredPlurals: boolean
  glossary: boolean
  maxLength: boolean
}

export interface QAIssue {
  code: string
  severity: 'error' | 'warning'
  message: string
  detail?: string
}

export interface QAResult {
  issues: QAIssue[]
  hardErrors: number
  softWarnings: number
  passed: boolean
}

export interface Project {
  id: string
  slug: string
  name: string
  description: string
  branch: string
  sourceLocale: string
  targetLocales: string[]
  fallbackPolicy: 'block' | 'source'
  departmentId?: number
  notifyDialogId?: number
  dueDate?: string
  qaRules: QARuleConfig
  createdBy: number
  createdAt: string
  updatedAt: string
  componentCount?: number
  unitCount?: number
  coveragePercent?: number
  blockingCount?: number
  myRole?: string
  myLocales?: string[]
}

export interface ProjectMember {
  id: string
  projectId: string
  userId: number
  userName: string
  role: Role
  allowedLocales: string[]
  createdAt: string
}

export interface ComponentItem {
  id: string
  projectId: string
  name: string
  slug: string
  format: FormatType
  fileTemplate: string
  currentRev: number
  unitCount?: number
  createdAt: string
  updatedAt: string
}

export interface Translation {
  id: string
  unitId: string
  projectId: string
  locale: string
  text: string
  pluralForms?: Record<string, string>
  status: TranslationStatus
  sourceRevAtEdit: number
  baseSourceText?: string
  version: number
  qaIssues: QAIssue[]
  hardErrorCount: number
  softWarningCount: number
  waiverReason?: string
  assigneeId?: number
  assigneeName?: string
  updatedBy?: number
  updatedByName?: string
  reviewedBy?: number
  reviewedByName?: string
  reviewComment?: string
  updatedAt: string
}

export interface Unit {
  id: string
  projectId: string
  componentId: string
  componentName?: string
  format?: string
  keyPath: string
  context: string
  sourceText: string
  pluralSource?: string
  sourceRev: number
  maxLength: number
  screenshotUrl?: string
  status: 'active' | 'deprecated'
  version: number
  createdAt: string
  updatedAt: string
  translation?: Translation
  commentCount?: number
}

export interface TranslationHistory {
  id: string
  translationId: string
  unitId: string
  locale: string
  prevStatus: string
  nextStatus: string
  prevText: string
  nextText: string
  note?: string
  actorId: number
  actorName: string
  createdAt: string
}

export interface UnitComment {
  id: string
  unitId: string
  locale?: string
  authorId: number
  authorName: string
  body: string
  createdAt: string
}

export interface GlossaryTerm {
  id: string
  projectId: string
  term: string
  targetLocale: string
  translation: string
  description: string
  doNotTranslate: boolean
  forbidden: boolean
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface TMEntry {
  id: string
  projectId: string
  sourceLocale: string
  targetLocale: string
  sourceText: string
  targetText: string
  originKeyPath: string
  originComponent: string
  usageCount: number
  updatedAt: string
}

export interface TMSuggestion {
  id: string
  projectId: string
  sourceText: string
  targetText: string
  originKeyPath: string
  originComponent: string
  score: number
  matchType: 'exact' | 'fuzzy'
  autoApproveAllowed: boolean
  updatedAt: string
}

export interface ImportDiff {
  format: FormatType
  totalParsed: number
  hasBom: boolean
  lineEnding: string
  added: Array<{ keyPath: string; source: string; pluralSource?: string; context?: string }>
  updated: Array<{
    keyPath: string
    oldSource: string
    newSource: string
  }>
  removed: Array<{ keyPath: string; oldSource: string }>
  unchangedCount: number
  duplicateKeys: string[]
  sameLeafCollisions: string[]
  suspectedRenames: Array<{
    fromKeyPath: string
    toKeyPath: string
    source: string
    confidence: number
  }>
  unknownNodes: string[]
}

export interface LocaleCoverage {
  locale: string
  totalActive: number
  approved: number
  pendingReview: number
  draft: number
  needsUpdate: number
  rejected: number
  untranslated: number
  hardErrors: number
  softWarnings: number
  coveragePercent: number
  readyForRelease: boolean
}

export interface ReleaseBlocker {
  unitId: string
  componentName: string
  keyPath: string
  locale: string
  status: string
  reason: string
  hardErrors: number
}

export interface ReleaseCoverageReport {
  projectId: string
  projectName: string
  sourceLocale: string
  fallbackPolicy: string
  totalActiveUnits: number
  overallCoverage: number
  locales: LocaleCoverage[]
  blockers: ReleaseBlocker[]
  canFreezeStrict: boolean
  canFreezeWithFallback: boolean
}

export interface Release {
  id: string
  projectId: string
  versionTag: string
  notes: string
  fallbackPolicy: string
  frozen: boolean
  overallCoverage: number
  localeStats: LocaleCoverage[]
  createdBy: number
  createdByName: string
  createdAt: string
}

export interface ConflictDiff {
  code: string
  message: string
  baseSource: string
  currentSource: string
  currentTranslation: string
  yourTranslation: string
  serverVersion: number
  currentSourceRev: number
  serverStatus: string
}

export interface DashboardStats {
  projectCount: number
  totalActiveUnits: number
  approvedCount: number
  pendingReview: number
  needsUpdate: number
  hardErrorCount: number
  overallCoverage: number
  frozenReleases: number
}
