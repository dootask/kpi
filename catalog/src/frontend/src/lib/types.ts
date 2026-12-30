export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface MeUser {
  id: number
  nickname: string
  email: string
  avatar: string
  workspace_id: string
  domain_id: string
  roles: string[]
  is_admin: boolean
}

export interface DashboardSummary {
  total_products: number
  active_products: number
  published_products: number
  archived_products: number
  total_skus: number
  missing_data_products: number
  pending_reviews: number
  license_issue_count: number
  channel_rules_count: number
  exports_ready: number
  exports_accepted: number
  active_shares: number
  avg_completeness_pct: number
  storage_used_bytes: number
  storage_quota_bytes: number
}

export interface Category {
  id: string
  code: string
  name: string
  name_en: string
  parent_id: string
  status: string
  version: number
}

export interface AttributeDef {
  id: string
  code: string
  name: string
  name_en: string
  type: string
  unit: string
  enum_options: string[]
  scale: number
  is_localizable: boolean
  is_internal: boolean
  constraint_version: number
  status: string
  version: number
}

export interface SpecAxis {
  code: string
  name: string
  values: string[]
}

export interface Product {
  id: string
  code: string
  style_code: string
  title: string
  brand: string
  category_id: string
  category_name: string
  category_name_en: string
  owner_id: number
  owner_name: string
  status: 'active' | 'discontinued' | 'archived'
  current_revision_id: string
  current_revision_no: number
  latest_revision_status?: string
  internal_cost_cents?: number
  procurement_note?: string
  spec_axes: SpecAxis[]
  sku_count: number
  active_sku_count: number
  media_count: number
  missing_count: number
  completeness_scaled: number
  completeness_pct: number
  license_issues: number
  version: number
  allowed_actions: string[]
  updated_at: string
}

export interface AttributeValue {
  id?: string
  attribute_id: string
  attr_code: string
  attr_name?: string
  attr_type?: string
  locale: string
  value: unknown
  translation_status: string
  is_fallback?: boolean
  fallback_locale?: string
}

export interface ProductMedia {
  id: string
  product_id: string
  sku_id: string
  sku_code?: string
  file_id: string
  external_asset_ref: string
  asset_version: string
  usage: 'primary' | 'detail' | 'manual'
  locale: string
  position: number
  alt_text: string
  license_status: 'valid' | 'expired' | 'revoked' | 'unknown'
  license_expires_at: string
  license_holder: string
  width: number
  height: number
  sha256: string
  download_url?: string
}

export interface SKU {
  id: string
  product_id: string
  sku_code: string
  variant_key: string
  variant_attrs: Record<string, string>
  barcode: string
  status: string
  ref_price_cents: number
  currency: string
  values?: AttributeValue[]
  primary_media?: ProductMedia
  version: number
}

export interface ProductLocale {
  id: string
  product_id: string
  locale: string
  title: string
  subtitle: string
  description_html: string
  description_text: string
  translation_status: 'draft' | 'in_review' | 'approved'
  source_revision: number
  is_fallback?: boolean
  fallback_locale?: string
  updated_by_name: string
  updated_at: string
}

export interface ValidationIssue {
  severity: 'blocking' | 'warning'
  code: string
  target: string
  sku_code?: string
  locale?: string
  field?: string
  media_id?: string
  asset_ref?: string
  message: string
}

export interface ValidationResult {
  id: string
  product_id: string
  revision_id: string
  rule_version_id: string
  channel_code: string
  channel_name: string
  rule_version_no: number
  satisfied_count: number
  total_count: number
  completeness_scaled: number
  completeness_pct: number
  blocking_count: number
  pass: boolean
  issues: ValidationIssue[]
}

export interface ProductRevision {
  id: string
  product_id: string
  revision_no: number
  status: 'draft' | 'in_review' | 'approved' | 'published' | 'returned' | 'superseded'
  author_id: number
  author_name: string
  reviewer_id: number
  reviewer_name: string
  review_note: string
  submitted_at: string
  reviewed_at: string
  published_at: string
  media_manifest: Array<{
    media_id: string
    sku_code?: string
    usage: string
    sha256: string
    license_status: string
  }>
  version: number
  allowed_actions: string[]
}

export interface ProductShare {
  id: string
  product_id: string
  product_code?: string
  product_title?: string
  revision_id: string
  revision_no?: number
  title: string
  projection: Record<string, unknown>
  token_preview: string
  raw_token?: string
  expires_at: string
  revoked_at: string
  view_count: number
  active: boolean
  created_by_name: string
  created_at: string
}

export interface TaskLink {
  id: string
  entity_type: string
  entity_id: string
  task_id: number
  task_name: string
  created_at: string
}

export interface ProductDetail {
  product: Product
  skus: SKU[]
  values: AttributeValue[]
  locales: ProductLocale[]
  media: ProductMedia[]
  revisions: ProductRevision[]
  validations: ValidationResult[]
  shares: ProductShare[]
  task_links: TaskLink[]
}

export interface ChannelRuleVersion {
  id: string
  channel_code: string
  channel_name: string
  version_no: number
  schema: {
    required_locales: string[]
    required_sku_fields: string[]
    required_spu_fields: string[]
    require_primary_image: boolean
    min_image_width: number
    min_image_height: number
    max_title_length: number
    require_valid_barcode: boolean
    require_valid_license: boolean
    forbidden_fields: string[]
  }
  mappings: Array<{
    id: string
    source_field: string
    target_field: string
    transform_rule: string
  }>
  status: 'draft' | 'published' | 'superseded'
  published_at: string
  version: number
}

export interface ChannelReceipt {
  id: string
  export_id: string
  external_batch: string
  status: 'recorded' | 'accepted' | 'partial' | 'rejected'
  accepted_skus: string[]
  rejected_skus: string[]
  reason: string
  recorded_by_name: string
  created_at: string
}

export interface ChannelExport {
  id: string
  product_id: string
  product_code?: string
  product_title?: string
  revision_id: string
  revision_no?: number
  channel_code: string
  channel_name?: string
  rule_version_id: string
  rule_version_no?: number
  format: 'csv' | 'json' | 'zip'
  sku_filter: string[]
  manifest: Record<string, unknown>
  status: string
  platform_status: string
  risk_flag?: string
  file_id: string
  download_url?: string
  error_message?: string
  receipts: ChannelReceipt[]
  created_by_name: string
  created_at: string
}

export interface GapItem {
  product_id: string
  product_code: string
  style_code: string
  product_title: string
  owner_name: string
  channel_code: string
  channel_name: string
  satisfied_count: number
  total_count: number
  completeness_scaled: number
  completeness_pct: number
  blocking_count: number
  issues: ValidationIssue[]
}

export interface VariantPreviewResponse {
  product_id: string
  total_combos: number
  new_count: number
  existing_count: number
  excluded_count: number
  conflict_count: number
  items: Array<{
    sku_code: string
    variant_key: string
    variant_attrs: Record<string, string>
    barcode?: string
    status: 'new' | 'existing' | 'excluded' | 'conflict'
    conflict_reason?: string
  }>
}

export interface ImportRun {
  id: string
  filename: string
  status: string
  total_rows: number
  valid_rows: number
  error_rows: number
  created_count: number
  updated_count: number
  skipped_count: number
  rows?: Array<{
    row_num: number
    source_key: string
    raw: Record<string, string>
    status: 'valid' | 'error' | 'duplicate'
    error_message?: string
    action_taken?: string
  }>
}

export interface Template {
  id: string
  code: string
  name: string
  kind: string
  current_version: number
  versions?: Array<{
    id: string
    version_no: number
    schema: Record<string, unknown>
    created_at: string
  }>
}

export interface DuplicateCandidate {
  product_a_id: string
  product_a_code: string
  product_a_title: string
  product_b_id: string
  product_b_code: string
  product_b_title: string
  reason: string
}

export interface PublicProductView {
  share_title: string
  product_code: string
  style_code?: string
  brand: string
  revision_no: number
  published_at: string
  locale: string
  title: string
  subtitle?: string
  description_html?: string
  skus: Array<{
    sku_code: string
    variant_attrs: Record<string, string>
    barcode?: string
    ref_price?: string
    currency?: string
    attributes?: Record<string, unknown>
  }>
  media: Array<{
    id: string
    sku_code?: string
    usage: string
    position: number
    alt_text: string
    width: number
    height: number
    url: string
  }>
  available_locales: string[]
  notice: string
}
