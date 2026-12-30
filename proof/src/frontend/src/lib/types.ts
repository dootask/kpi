export interface User {
  id: number
  nickname: string
  email: string
  avatar: string
  profession?: string
  department_ids: number[]
  department_name?: string
  is_system_admin: boolean
  is_admin: boolean
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface Department {
  id: number
  name: string
  parent_id: number
  level: number
  member_count: number
}

export interface ProjectMember {
  project_id?: string
  user_id: number
  role: 'admin' | 'project_lead' | 'internal_reviewer' | 'designer'
  nickname: string
  avatar: string
  created_at?: string
}

export interface Project {
  id: string
  code: string
  name: string
  description: string
  owner_id: number
  owner_name: string
  department_ids: number[]
  watermark_enabled: boolean
  watermark_text: string
  download_policy: 'internal_only' | 'all_reviewers' | 'disabled'
  storage_quota_mb: number
  status: 'active' | 'archived'
  asset_count: number
  open_round_count: number
  used_bytes: number
  members?: ProjectMember[]
  created_at: string
  updated_at: string
}

export interface Folder {
  id: string
  project_id: string
  parent_id: string
  name: string
  sort_order: number
  created_at: string
}

export interface PDFPageMeta {
  page: number
  width: number
  height: number
  rotation: number
  crop_box: [number, number, number, number]
}

export interface Version {
  id: string
  asset_id: string
  version_num: number
  upload_session_id?: string
  original_filename: string
  mime_type: string
  media_kind: 'image' | 'pdf' | 'video'
  size_bytes: number
  sha256: string
  width: number
  height: number
  duration_ms: number
  page_count: number
  pdf_meta?: PDFPageMeta[]
  status: string
  uploaded_by: number
  uploaded_by_name: string
  notes: string
  media_url?: string
  open_annotations: number
  blocking_count: number
  created_at: string
}

export interface Asset {
  id: string
  code: string
  project_id: string
  project_name?: string
  folder_id: string
  name: string
  media_kind: 'image' | 'pdf' | 'video'
  latest_version_num: number
  latest_version_id?: string
  status: string
  open_annotations: number
  created_by: number
  created_by_name?: string
  created_at: string
  updated_at: string
  versions?: Version[]
}

export interface UploadSession {
  id: string
  project_id: string
  folder_id: string
  asset_id: string
  suggested_asset_id?: string
  suggested_asset_name?: string
  suggested_next_version?: number
  filename: string
  mime_type: string
  media_kind: 'image' | 'pdf' | 'video'
  total_size: number
  chunk_size: number
  total_chunks: number
  received_chunks: number[]
  expected_sha256?: string
  status: 'open' | 'completed' | 'aborted'
  completed_version_id?: string
  created_at: string
  expires_at: string
}

export interface RoundStageTemplate {
  name: string
  stage: 'internal' | 'external'
  due_hours: number
  require_all: boolean
}

export interface RoundTemplate {
  id: string
  name: string
  description: string
  stages: RoundStageTemplate[]
  is_active: boolean
  version: number
}

export interface Reviewer {
  id: string
  round_id: string
  user_id: number
  nickname: string
  avatar: string
  guest_name?: string
  guest_email?: string
  role: string
  is_required: boolean
  decision: 'pending' | 'approved' | 'changes_requested'
  decision_note: string
  decided_at?: string
  version_id_decided?: string
}

export interface ReviewRound {
  id: string
  code: string
  project_id: string
  project_name?: string
  asset_id: string
  asset_name?: string
  asset_code?: string
  media_kind?: 'image' | 'pdf' | 'video'
  version_id: string
  version_num: number
  name: string
  stage: 'internal' | 'external'
  stage_order: number
  due_at: string
  status: string
  external_summary: string
  open_count: number
  blocking_count: number
  required_total: number
  required_approved: number
  can_lock: boolean
  reviewers?: Reviewer[]
  created_by: number
  created_at: string
  updated_at: string
}

export interface Point {
  x: number
  y: number
}

export interface AnnotationReply {
  id: string
  annotation_id: string
  author_id: number
  author_name: string
  author_avatar: string
  is_guest_author: boolean
  body: string
  mentions?: number[]
  created_at: string
}

export interface Annotation {
  id: string
  asset_id: string
  version_id: string
  round_id?: string
  number: number
  author_id: number
  author_name: string
  author_avatar: string
  is_guest_author: boolean
  visibility: 'internal' | 'external'
  shape_type: 'point' | 'rect' | 'arrow' | 'freehand'
  page_num: number
  x: number
  y: number
  w: number
  h: number
  points?: Point[]
  pdf_rotation: number
  pdf_crop_box?: number[]
  time_start_ms?: number | null
  time_end_ms?: number | null
  body: string
  status: 'open' | 'resolved'
  is_blocking: boolean
  assignee_id?: number
  assignee_name?: string
  linked_task_id?: number
  carried_from_annotation_id?: string
  needs_reposition: boolean
  reposition_reason?: string
  attachment_name?: string
  replies: AnnotationReply[]
  created_at: string
  updated_at: string
}

export interface DecisionLog {
  id: string
  round_id: string
  version_id: string
  reviewer_id: string
  actor_id: number
  actor_name: string
  action: 'approved' | 'changes_requested' | 'revoked' | 'locked'
  note: string
  created_at: string
}

export interface ShareLink {
  id: string
  project_id: string
  round_id: string
  version_id: string
  token_prefix: string
  token?: string
  share_path?: string
  label: string
  allow_comment: boolean
  allow_download: boolean
  single_use: boolean
  use_count: number
  has_passcode: boolean
  expires_at?: string
  revoked_at?: string
  allowed_origins?: string
  created_at: string
}

export interface StorageStatus {
  used_bytes: number
  quota_bytes: number
  usage_percent: number
  warning_80: boolean
  quota_exceeded: boolean
  max_file_bytes: number
  max_video_bytes: number
  last_cleanup_at?: string
  last_cleanup_msg?: string
}

export interface VersionStat {
  project_name: string
  asset_id: string
  asset_code: string
  asset_name: string
  version_num: number
  status: string
  open_count: number
  resolved_count: number
  turnaround_hours: number
  created_at: string
}

export interface DashboardStats {
  pending_my_reviews: number
  active_projects: number
  active_rounds: number
  open_annotations: number
  locked_versions: number
  avg_turnaround_hours: number
  storage: StorageStatus
  version_metrics: VersionStat[]
}

export interface PublicSharePayload {
  share: {
    label: string
    allow_comment: boolean
    allow_download: boolean
    expires_at?: string
  }
  project: {
    name: string
    watermark_enabled: boolean
    watermark_text: string
  }
  round: {
    code: string
    name: string
    stage: string
    status: string
    due_at: string
    external_summary: string
    asset_name: string
    version_num: number
  }
  version: {
    id: string
    version_num: number
    original_filename: string
    mime_type: string
    media_kind: 'image' | 'pdf' | 'video'
    width: number
    height: number
    duration_ms: number
    page_count: number
    pdf_meta?: PDFPageMeta[]
    status: string
    media_url: string
  }
  annotations: Annotation[]
  summary: {
    total_annotations: number
    open_annotations: number
  }
}
