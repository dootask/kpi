export type VisibilityScope = 'all' | 'department' | 'personal'
export type HealthStatus = 'unknown' | 'healthy' | 'warning' | 'broken'
export type SortOption = 'pinned_recent' | 'popular' | 'newest' | 'title'
export type NavView = 'all' | 'pinned' | 'collections' | 'broken' | 'archived'
export type LayoutMode = 'grid' | 'list'
export type ExportFormat = 'netscape' | 'json' | 'csv'
export type BatchActionType =
  | 'move_folder'
  | 'add_tags'
  | 'set_visibility'
  | 'pin'
  | 'unpin'
  | 'archive'
  | 'restore'
  | 'delete'

export interface UserProfile {
  id: number
  nickname: string
  email: string
  avatar: string
  profession: string
  department_ids: number[]
  department_name: string
  is_system_admin: boolean
  is_admin: boolean
}

export interface Department {
  id: number
  name: string
  parent_id: number
  level: number
  member_count: number
}

export interface Folder {
  id: string
  parent_id: string
  name: string
  icon: string
  color: string
  sort_order: number
  bookmark_count: number
  created_by: number
  created_at: string
  updated_at: string
}

export interface Tag {
  id: string
  name: string
  color: string
  bookmark_count: number
  created_at: string
}

export interface Bookmark {
  id: string
  title: string
  url: string
  normalized_url?: string
  shortcut: string
  description: string
  og_image: string
  favicon: string
  folder_id: string
  folder_name?: string
  visibility: VisibilityScope
  department_ids: number[]
  tags: Tag[]
  is_pinned: boolean
  pin_order: number
  click_count: number
  last_clicked_at: string
  health_status: HealthStatus
  http_status: number
  health_error: string
  consecutive_failures: number
  last_checked_at: string
  is_archived: boolean
  creator_id: number
  creator_name: string
  creator_avatar: string
  can_edit: boolean
  created_at: string
  updated_at: string
}

export interface BookmarkStats {
  total: number
  pinned: number
  broken: number
  warning: number
  healthy: number
  archived: number
  personal: number
  duplicate_groups: number
}

export interface Collection {
  id: string
  title: string
  description: string
  icon: string
  color: string
  is_pinned: boolean
  is_public: boolean
  share_token: string
  sort_order: number
  bookmark_ids: string[]
  bookmark_count: number
  bookmarks?: Bookmark[]
  creator_id: number
  creator_name: string
  can_edit: boolean
  created_at: string
  updated_at: string
}

export interface PublicBookmarkItem {
  id: string
  title: string
  url: string
  shortcut?: string
  description: string
  og_image: string
  favicon: string
  folder_name?: string
  tags: string[]
  click_count: number
}

export interface PublicCollectionView {
  id: string
  title: string
  description: string
  icon: string
  color: string
  updated_at: string
  bookmarks: PublicBookmarkItem[]
}

export interface DuplicateGroup {
  normalized_url: string
  bookmarks: Bookmark[]
  can_merge: boolean
}

export interface ImportItem {
  title: string
  url: string
  normalized_url: string
  description: string
  favicon?: string
  shortcut?: string
  folder_path: string[]
  tags: string[]
  is_pinned?: boolean
  is_duplicate: boolean
  duplicate_of?: string
}

export interface ImportPreviewResult {
  detected_format: string
  items: ImportItem[]
  folder_paths: string[][]
  total_count: number
  duplicate_count: number
  invalid_count: number
}

export interface ImportCommitResult {
  imported: number
  skipped_duplicates: number
  folders_created: number
  invalid_count: number
}

export interface BatchActionResult {
  action: string
  affected: number
  skipped: number
}

export interface FetchedMeta {
  url: string
  final_url: string
  title: string
  description: string
  og_image: string
  favicon: string
  site_name: string
  charset: string
  http_status: number
}

export interface HealthCheckRun {
  id: string
  trigger: string
  started_at: string
  finished_at: string
  total_checked: number
  healthy_count: number
  warning_count: number
  broken_count: number
  status: string
}

export interface HealthCheckStatus {
  running: boolean
  interval_minutes: number
  last_run: HealthCheckRun | null
  healthy_count: number
  warning_count: number
  broken_count: number
  unknown_count: number
}

export interface BookmarkPayload {
  title: string
  url: string
  shortcut: string
  description: string
  og_image: string
  favicon: string
  folder_id: string
  visibility: VisibilityScope
  department_ids: number[]
  tags: string[]
  is_pinned: boolean
}

export interface FolderPayload {
  name: string
  parent_id: string
  icon: string
  color: string
  sort_order: number
}

export interface CollectionPayload {
  title: string
  description: string
  icon: string
  color: string
  is_pinned: boolean
  is_public: boolean
  sort_order: number
  bookmark_ids: string[]
}
