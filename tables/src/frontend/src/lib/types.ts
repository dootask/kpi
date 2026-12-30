export type FieldType =
  | 'text'
  | 'number'
  | 'select'
  | 'multi_select'
  | 'date'
  | 'checkbox'
  | 'member'
  | 'url'
  | 'task'
  | 'formula'
  | 'image'

export type OptionColor =
  | 'amber'
  | 'green'
  | 'blue'
  | 'red'
  | 'purple'
  | 'gray'
  | 'cyan'

export interface SelectOptionItem {
  id: string
  label: string
  color: OptionColor
}

export interface FieldConfig {
  format?: 'number' | 'currency' | 'percent' | 'text'
  precision?: number
  currency?: '¥' | '$' | string
  options?: SelectOptionItem[]
  expression?: string
  include_time?: boolean
  multiple?: boolean
  width?: number
}

export interface Field {
  id: string
  table_id: string
  name: string
  type: FieldType
  config: FieldConfig
  width: number
  sort_order: number
  is_primary: boolean
}

export interface MemberRef {
  userid: number
  nickname: string
  userimg?: string
}

export interface TaskRef {
  id: number
  name: string
  project_id?: number
}

export interface ImageRef {
  url: string
  path?: string
  name?: string
}

export type CellValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | MemberRef[]
  | TaskRef
  | ImageRef[]

export interface ComputedCellSuccess {
  ok: true
  value: string | number | boolean | null
}

export interface ComputedCellError {
  ok: false
  error: {
    code: string
    message: string
  }
}

export type ComputedCell = ComputedCellSuccess | ComputedCellError

export interface TableRecord {
  id: string
  table_id: string
  cells: Record<string, CellValue>
  computed: Record<string, ComputedCell>
  linked_task_id?: number
  version: number
  sort_order: number
  created_by: number
  updated_by: number
  created_at: string
  updated_at: string
}

export interface TableSummary {
  id: string
  workbook_id: string
  name: string
  record_count: number
  sort_order: number
}

export interface Workbook {
  id: string
  name: string
  icon: string
  description: string
  created_by: number
  created_at: string
  updated_at: string
  tables: TableSummary[]
}

export type FilterOperator =
  | 'contains'
  | 'not_contains'
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'is_empty'
  | 'is_not_empty'

export interface FilterCondition {
  id: string
  field_id: string
  operator: FilterOperator
  value: string
}

export interface SortRule {
  field_id: string
  direction: 'asc' | 'desc'
}

export type SummaryAggType = 'none' | 'sum' | 'avg' | 'count' | 'empty'

export type FormatRuleStyle = 'amber' | 'red' | 'green' | 'blue' | 'purple'

export interface FormatRule {
  id: string
  name: string
  expression: string
  target_field_id: string | null
  style: FormatRuleStyle
  enabled: boolean
}

export interface ViewConfig {
  id: string
  type: 'grid' | 'kanban'
  name: string
  group_by_field_id?: string | null
  kanban_field_id?: string | null
  filters?: FilterCondition[]
  sorts?: SortRule[]
  summary?: Record<string, SummaryAggType>
  hidden_field_ids?: string[]
}

export interface TableDetail {
  table: {
    id: string
    workbook_id: string
    name: string
    sort_order: number
    created_at?: string
    updated_at?: string
  }
  fields: Field[]
  records: TableRecord[]
  views: ViewConfig[]
  format_rules?: FormatRule[]
}

export interface ShareConfig {
  enabled: boolean
  token: string
  has_password: boolean
  expires_at: string
  view_id: string | null
  allow_export: boolean
  share_path: string
}

export interface PublicTablePayload {
  table: {
    id: string
    name: string
  }
  fields: Field[]
  records: TableRecord[]
  views: ViewConfig[]
  format_rules: FormatRule[]
  share: {
    view_id: string | null
    allow_export: boolean
    expires_at: string
  }
}

export interface TemplateInfo {
  id: string
  name: string
  name_en: string
  description: string
  description_en: string
  icon: string
  field_count: number
  formula_count: number
  sample_rows: number
}

export interface AuthUser {
  userid: number
  nickname: string
  userimg?: string
  is_admin?: boolean
}

export interface PingData {
  user: AuthUser
  engine: string
  formula_functions: number
}

export interface DooTaskDialog {
  id: number
  name: string
  type: string
  avatar?: string
  people?: number
}

export interface ApiEnvelope<T> {
  ok: boolean
  data?: T
  error?: {
    code: string
    message: string
    record?: TableRecord
    table_name?: string
  }
}

export type TopTab = 'grid' | 'kanban' | 'templates'
