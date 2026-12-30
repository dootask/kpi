export type FormStatus = 'draft' | 'published' | 'paused' | 'archived'

export type AccessMode = 'internal' | 'public' | 'password'

export type FieldType =
  | 'text'
  | 'textarea'
  | 'radio'
  | 'checkbox'
  | 'select'
  | 'number'
  | 'rating'
  | 'date'
  | 'datetime'
  | 'email'
  | 'phone'
  | 'url'
  | 'image'
  | 'file'
  | 'signature'
  | 'section'
  | 'page_break'
  | 'consent'

export interface UploadedFileRef {
  id: string
  name: string
  size: number
  mimeType: string
  url: string
  kind: 'image' | 'file'
}

export interface FieldCondition {
  fieldId: string
  operator: 'equals' | 'not_equals' | 'includes'
  value: string
}

export interface PageJumpRule {
  fieldId: string
  operator: 'equals' | 'not_equals' | 'includes'
  value: string
  /** 目标页：对应后续 page_break 的 id，或 '__submit__' 表示直接提交 */
  targetPageId: string
}

export interface FormField {
  id: string
  type: FieldType
  title: string
  description?: string
  placeholder?: string
  required: boolean
  options?: Array<string>
  optionQuotas?: Record<string, number>
  allowOther?: boolean
  ratingMax?: 5 | 10
  maxFiles?: number
  maxFileSizeMb?: number
  allowedExtensions?: Array<string>
  consentText?: string
  condition?: FieldCondition | null
  pageJump?: PageJumpRule | null
}

export interface FormSettings {
  accessMode: AccessMode
  anonymous: boolean
  accessPassword?: string
  maxResponses?: number | null
  deadlineAt?: string | null
  limitOnePerUser: boolean
  successMessage?: string
  notifyUserIds?: Array<number>
  autoPushGroupEnabled?: boolean
  targetDialogId?: number | null
  targetDialogName?: string
  autoCreateTaskEnabled?: boolean
  targetProjectId?: number | null
  targetProjectName?: string
  taskTitleTemplate?: string
  taskOwnerIds?: Array<number>
}

export interface FormDTO {
  id: string
  shareToken: string
  title: string
  description: string
  status: FormStatus
  fields: Array<FormField>
  settings: FormSettings
  creatorId: number
  creatorName: string
  responseCount: number
  optionUsage?: Record<string, Record<string, number>>
  createdAt: string
  updatedAt: string
}

export interface PublicFormDTO {
  id: string
  shareToken: string
  title: string
  description: string
  status: FormStatus
  fields: Array<FormField>
  accessMode: AccessMode
  requiresPassword: boolean
  passwordUnlocked: boolean
  anonymous: boolean
  maxResponses: number | null
  deadlineAt: string | null
  limitOnePerUser: boolean
  successMessage: string
  responseCount: number
  optionUsage?: Record<string, Record<string, number>>
  acceptingResponses: boolean
  closedReason?: 'not_published' | 'paused' | 'archived' | 'quota_reached' | 'deadline_passed' | null
}

export interface FormResponseDTO {
  id: string
  formId: string
  answers: Record<string, unknown>
  submitterId: number | null
  submitterName: string
  submitterAvatar?: string
  isAnonymous: boolean
  receiptCode?: string | null
  linkedTaskId: number | null
  linkedProjectId: number | null
  linkedTaskTitle?: string | null
  submittedAt: string
}

export interface OptionStat {
  option: string
  count: number
  percentage: number
}

export interface FieldStatDTO {
  fieldId: string
  title: string
  type: FieldType
  answeredCount: number
  options?: Array<OptionStat>
  otherTexts?: Array<string>
  average?: number
  min?: number
  max?: number
  ratingMax?: number
  ratingDistribution?: Array<{ score: number; count: number }>
  recentValues?: Array<string>
  agreedCount?: number
  disagreedCount?: number
}

export interface FormStatsDTO {
  formId: string
  title: string
  status: FormStatus
  totalResponses: number
  todayResponses: number
  trendDays: number
  trend: Array<{ date: string; count: number }>
  fields: Array<FieldStatDTO>
}

export interface AuthUser {
  userid: number
  nickname: string
  email?: string
  avatar?: string
  isAdmin: boolean
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DooTaskProjectLite {
  id: number
  name: string
  desc?: string
  personal?: number
}

export interface DooTaskDialogLite {
  id: number
  name: string
  type?: string
  people?: number
}

export interface FormTemplate {
  key: string
  category: string
  title: { zh: string; en: string }
  description: { zh: string; en: string }
  defaultAccessMode: AccessMode
  defaultAnonymous?: boolean
  fields: Array<FormField>
  successMessage: { zh: string; en: string }
}
