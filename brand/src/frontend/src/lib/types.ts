export interface User {
  id: number
  nickname: string
  email: string
  avatar: string
  profession: string
  department_ids: number[]
  department_name: string
  workspace_id: string
  domain_id: string
  is_system_admin: boolean
  is_admin: boolean
  roles: string[]
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface Brand {
  id: string
  code: string
  title: string
  description: string
  owner_id: number
  owner_name: string
  status: string
  row_version: number
  created_at: string
  updated_at: string
}

export interface FileRecord {
  id: string
  original_name: string
  mime_type: string
  detected_kind: string
  byte_size: number
  sha256: string
  width: number
  height: number
  category: string
  created_at: string
}

export interface AssetRelation {
  id: string
  asset_id: string
  source: string
  external_key: string
  relation: string
  created_at: string
}

export interface AssetLicenseLink {
  license_id: string
  license_code: string
  license_title: string
  holder: string
  valid_from: string
  valid_to: string
  territory: string[]
  media: string[]
  commercial_allowed: boolean
  redistribution_allowed: boolean
  embedding_allowed: boolean
  seat_limit: number
  status: string
  scope_note: string
}

export interface FontSeatAssignment {
  id: string
  asset_version_id: string
  license_id: string
  user_id: number
  user_name: string
  assigned_at: string
  revoked_at?: string
}

export interface FontPackage {
  id: string
  asset_version_id: string
  family: string
  style: string
  license_id: string
  internal_use_allowed: boolean
  embedding_allowed: boolean
  external_file_allowed: boolean
  seat_limit: number
  seats_used: number
  seats?: FontSeatAssignment[]
  row_version: number
}

export interface Rendition {
  id: string
  asset_version_id: string
  asset_code?: string
  asset_title?: string
  version_no?: number
  preset_id: string
  preset_code?: string
  preset_title?: string
  params_digest: string
  file_id?: string
  width: number
  height: number
  format?: string
  byte_size: number
  error_message?: string
  status: string
  row_version: number
  created_at: string
  updated_at: string
}

export interface AssetVersion {
  id: string
  asset_id: string
  version_no: number
  file_id: string
  file_name?: string
  mime_type?: string
  detected_kind?: string
  byte_size?: number
  preview_file_id?: string
  author_id: number
  author_name: string
  reviewer_id?: number
  reviewer_name?: string
  digest: string
  width: number
  height: number
  color_mode: string
  notes: string
  status: string
  withdrawn_reason?: string
  replacement_version_id?: string
  row_version: number
  created_at: string
  updated_at: string
  licenses?: AssetLicenseLink[]
  font_policy?: FontPackage | null
  renditions?: Rendition[]
  allowed_actions?: string[]
}

export interface BrandAsset {
  id: string
  brand_id: string
  brand_code?: string
  brand_title?: string
  code: string
  type: string
  title: string
  series: string
  campaign_tag: string
  tags: string[]
  locale: string
  color_mode: string
  author_name: string
  source_origin: string
  owner_id: number
  owner_name: string
  status: string
  current_version_id?: string
  current_version_no?: number
  current_file_id?: string
  preview_file_id?: string
  mime_type?: string
  detected_kind?: string
  width?: number
  height?: number
  byte_size?: number
  license_status: string
  license_summary: string
  external_allowed: boolean
  duplicate_digest?: boolean
  duplicate_asset_code?: string
  row_version: number
  created_at: string
  updated_at: string
  allowed_actions?: string[]
  versions?: AssetVersion[]
  relations?: AssetRelation[]
}

export interface ColorSwatch {
  name: string
  role: string
  hex: string
  rgb: string
  cmyk: string
  usage: string
}

export interface GuidelineRules {
  colors: ColorSwatch[]
  clear_space: string
  min_size: string
  logo_variants: string[]
  do_rules: string[]
  dont_rules: string[]
  typography_note: string
}

export interface GuidelineVersion {
  id: string
  brand_id: string
  brand_title?: string
  version_no: number
  title: string
  rules: GuidelineRules
  file_id?: string
  author_id: number
  author_name: string
  publisher_id?: number
  publisher_name?: string
  status: string
  row_version: number
  created_at: string
  updated_at: string
  allowed_actions?: string[]
}

export interface License {
  id: string
  code: string
  title: string
  holder: string
  valid_from: string
  valid_to: string
  territory: string[]
  media: string[]
  project_scope: string
  commercial_allowed: boolean
  redistribution_allowed: boolean
  embedding_allowed: boolean
  seat_limit: number
  seats_used?: number
  renewal_owner_id: number
  renewal_owner_name: string
  created_by: number
  created_by_name: string
  verified_by?: number
  verified_by_name?: string
  revoke_reason?: string
  status: string
  file_ids?: string[]
  linked_asset_count: number
  row_version: number
  created_at: string
  updated_at: string
  allowed_actions?: string[]
}

export interface RenditionPreset {
  id: string
  code: string
  version_no: number
  title: string
  width: number
  height: number
  fit: string
  focal_x: number
  focal_y: number
  format: string
  background: string
  quality: number
  watermark_policy: string
  status: string
  row_version: number
  created_at: string
  updated_at: string
}

export interface RenditionPreviewResult {
  eligible: boolean
  source_kind: string
  source_width: number
  source_height: number
  source_pixels: number
  pixel_budget: number
  target_width: number
  target_height: number
  params_digest: string
  existing_ready_id?: string
  block_reasons: string[]
  warnings: string[]
}

export interface CollectionItem {
  id: string
  collection_id: string
  asset_id?: string
  asset_code?: string
  asset_title?: string
  asset_type?: string
  asset_version_id: string
  version_no?: number
  version_status?: string
  preset_id?: string
  preset_title?: string
  include_original: boolean
  position: number
  preview_file_id?: string
  license_status?: string
}

export interface Collection {
  id: string
  code: string
  title: string
  description: string
  campaign_name: string
  owner_id: number
  owner_name: string
  status: string
  items: CollectionItem[]
  active_shares: number
  row_version: number
  created_at: string
  updated_at: string
}

export interface ShareItemEligibility {
  asset_version_id: string
  asset_code: string
  asset_title: string
  asset_type: string
  version_no: number
  preset_id?: string
  preset_title?: string
  eligible: boolean
  matched_license?: string
  block_reasons: string[]
}

export interface SharePreviewResult {
  collection_id: string
  collection_title: string
  can_share: boolean
  eligible_count: number
  blocked_count: number
  items: ShareItemEligibility[]
  notice: string
}

export interface ShareGrant {
  id: string
  collection_id: string
  collection_code?: string
  collection_title?: string
  title: string
  purpose: string
  territory: string
  media_channel: string
  allow_original: boolean
  has_password: boolean
  expires_at: string
  max_downloads: number
  completed_downloads: number
  reserved_downloads: number
  revoked_at?: string
  status: string
  created_by: number
  created_by_name: string
  created_at: string
  share_token?: string
  public_path?: string
  offline_notice: string
}

export interface PublicPortalItem {
  asset_version_id: string
  asset_code: string
  asset_title: string
  asset_type: string
  version_no: number
  preset_id?: string
  preset_title?: string
  include_original: boolean
  width?: number
  height?: number
  file_format?: string
  downloadable: boolean
  block_reasons?: string[]
  replacement_hint?: string
}

export interface PublicBrandPortal {
  grant_id: string
  title: string
  collection_code: string
  collection_title: string
  brand_title: string
  purpose: string
  territory: string
  media_channel: string
  allow_original: boolean
  requires_password: boolean
  unlocked: boolean
  session_token?: string
  expires_at: string
  max_downloads: number
  remaining_downloads: number
  offline_notice: string
  items: PublicPortalItem[]
}

export interface LicenseAlert {
  id: string
  severity: 'high' | 'medium' | 'low'
  kind: string
  title: string
  detail: string
  entity_kind: string
  entity_id: string
  entity_code?: string
  expires_at?: string
  renewal_owner?: string
  recommended_hint?: string
}

export interface DownloadGrant {
  id: string
  asset_id: string
  asset_code?: string
  asset_title?: string
  asset_version_id: string
  version_no?: number
  preset_id?: string
  user_id: number
  user_name: string
  purpose: string
  territory: string
  media_channel: string
  license_id?: string
  granted: boolean
  block_reason?: string
  download_url?: string
  file_id?: string
  created_at: string
}

export interface Job {
  id: string
  kind: string
  ref_id: string
  status: string
  attempts: number
  error_message?: string
  payload_json?: string
  result_json?: string
  created_at: string
  updated_at: string
}

export interface AuditEvent {
  id: string
  actor_id: number
  actor_name: string
  action: string
  entity_kind: string
  entity_id: string
  before_version: number
  after_version: number
  reason: string
  source: string
  request_id: string
  detail_json?: string
  created_at: string
}

export interface ImportRowResult {
  row_no: number
  source_key: string
  status: string
  error?: string
  data: Record<string, string>
}

export interface ImportRun {
  id: string
  kind: string
  file_name: string
  status: string
  total_rows: number
  valid_rows: number
  error_rows: number
  created_rows: number
  skipped_rows: number
  rows?: ImportRowResult[]
  created_at: string
}

export interface ExportRun {
  id: string
  kind: string
  status: string
  file_id?: string
  file_name?: string
  byte_size?: number
  download_url?: string
  created_at: string
}

export interface DashboardSummary {
  total_assets: number
  active_assets: number
  reviewing_versions: number
  verified_licenses: number
  expiring_alerts: number
  active_shares: number
  ready_renditions: number
  failed_renditions: number
  original_bytes: number
  rendition_bytes: number
  total_bytes: number
  quota_bytes: number
  quota_percent: number
  quota_warning: boolean
  top_alerts: LicenseAlert[]
  as_of: string
}
