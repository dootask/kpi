export type ToolCategoryId =
  | 'office'
  | 'image'
  | 'dev'
  | 'regex'
  | 'security'
  | 'design'

export type ToolId =
  // Office & Productivity (5)
  | 'csv-table-tool'
  | 'rmb-uppercase'
  | 'id-mask-validator'
  | 'text-cleaner'
  | 'pomodoro-timer'
  // Image & Media (5)
  | 'image-compressor'
  | 'image-cropper'
  | 'image-converter'
  | 'image-watermark-stitch'
  | 'qr-codec'
  // Dev & Formatting (5)
  | 'json-formatter'
  | 'yaml-json'
  | 'sql-formatter'
  | 'text-diff'
  | 'html-markdown'
  // Regex & Time (4)
  | 'regex-tester'
  | 'cron-parser'
  | 'timestamp-converter'
  | 'text-stats-case'
  // Encoding & Security (5)
  | 'jwt-inspector'
  | 'base64-codec'
  | 'url-codec'
  | 'id-password-gen'
  | 'hash-hmac'
  // Design & Network (4)
  | 'color-converter'
  | 'unit-base-converter'
  | 'cidr-calculator'
  | 'http-reference'

export interface ToolUsageStat {
  toolId: string
  useCount: number
  lastUsedAt: number
}

export interface AuthUser {
  userid: number
  nickname: string
  email?: string
  avatar?: string
  isAdmin: boolean
}

export interface UserPreferences {
  favorites: Array<string>
  pinned: Array<string>
  recent: Array<string>
  updatedAt: number
}

export interface PresetRecord {
  id: string
  toolId: string
  name: string
  description: string
  payload: Record<string, unknown>
  visibility: 'private' | 'team'
  tags: Array<string>
  isBuiltin: boolean
  createdBy: number
  createdByName: string
  createdByAvatar: string
  createdAt: number
  updatedAt: number
}

export interface SnippetSummary {
  id: string
  shareToken: string
  title: string
  language: string
  toolId: string
  visibility: 'team' | 'public'
  burnAfterRead: boolean
  expiresAt: number
  viewCount: number
  contentLength: number
  preview: string
  createdBy: number
  createdByName: string
  createdByAvatar: string
  createdAt: number
}

export interface SnippetDetail {
  id?: string
  shareToken: string
  title: string
  language: string
  toolId: string
  visibility: 'team' | 'public'
  burnAfterRead: boolean
  requiresReveal: boolean
  content: string
  contentLength: number
  expiresAt: number
  viewCount: number
  createdBy?: number
  createdByName?: string
  createdByAvatar?: string
  createdAt: number
}

export interface ToolRuntimeContext {
  /** Incoming preset payload applied to the currently active tool */
  appliedPreset: { seq: number; payload: Record<string, unknown> } | null
  /** Register current tool state extractor for "Save as Preset" */
  registerPresetExtractor: (fn: (() => Record<string, unknown>) | null) => void
  /** Register current tool output extractor for "Share as Snippet" */
  registerSnippetExtractor: (
    fn: (() => { title: string; content: string; language: string }) | null,
  ) => void
  /** Open Save Preset dialog with explicit payload */
  openSavePreset: (payload: Record<string, unknown>) => void
  /** Open Create Snippet drawer with explicit content */
  openCreateSnippet: (draft: {
    title: string
    content: string
    language: string
  }) => void
}
