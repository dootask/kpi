export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface MeResponse {
  userid: number
  nickname: string
  email: string
  avatar: string
  is_admin: boolean
  is_chef: boolean
  is_cost_accountant: boolean
  is_reviewer: boolean
  is_ai: boolean
  capabilities: {
    manage_ingredients: boolean
    manage_recipes: boolean
    review_recipes: boolean
    manage_periods: boolean
    close_periods: boolean
    manage_settings: boolean
  }
}

export interface SiteItem {
  id: string
  code: string
  name: string
  timezone: string
  currency: string
  manager_id: number
  manager_name: string
  status: string
  version: number
}

export interface UnitConversion {
  id: string
  from_unit: string
  to_unit: string
  numerator: number
  denominator: number
  valid_from: string
  valid_to: string
  note: string
}

export interface YieldVersion {
  id: string
  version_no: number
  net_yield_scaled: number
  yield_pct: number
  effective_on: string
  test_source: string
  season_tag: string
  recorded_by_name: string
}

export interface IngredientItem {
  id: string
  code: string
  name: string
  category: string
  cost_category: 'food' | 'packaging' | 'other_variable'
  brand_spec: string
  purchase_unit: string
  base_unit: 'g' | 'ml' | 'pcs'
  quantity_scale: number
  default_yield_scaled: number
  effective_yield_scaled: number
  effective_yield_pct: number
  status: string
  version: number
  price_known: boolean
  price_period_id: string
  unit_price_display_minor: number | null
  unit_price_display_unit: string
  conversions: UnitConversion[]
  yield_versions: YieldVersion[]
}

export interface ExpandedLeaf {
  ingredient_id: string
  ingredient_code: string
  ingredient_name: string
  base_unit: string
  cost_category: string
  net_quantity: number
  net_quantity_milli: number
  yield_scaled: number
  yield_pct: number
  gross_quantity: number
  gross_quantity_milli: number
  cost_known: boolean
  line_cost_minor: number | null
  path: string
}

export interface RecipeCostCard {
  recipe_version_id?: string
  cost_known: boolean
  food_cost_minor: number | null
  packaging_cost_minor: number | null
  other_var_cost_minor: number | null
  unit_cost_minor: number | null
  sum_lines_minor: number | null
  rounding_residual_minor?: number
  menu_price_minor?: number
  food_cost_rate_bps: number | null
  food_cost_rate_display: string
  basis_note?: string
  leaves: ExpandedLeaf[]
  missing_price_ingredients?: string[]
  error?: string
}

export interface RecipeItem {
  id: string
  dish_code: string
  dish_name: string
  channel: 'dine_in' | 'delivery' | 'both' | 'subrecipe'
  is_subrecipe: boolean
  version_no: number
  revision_no: number
  site_id: string
  site_name: string
  output_quantity: number
  output_unit: string
  effective_from: string
  effective_to: string
  status: 'draft' | 'reviewing' | 'approved' | 'active' | 'superseded'
  submitted_by: number
  submitted_by_name: string
  reviewed_by: number
  reviewed_by_name: string
  review_comment: string
  notes: string
  version: number
  updated_at: string
  menu_price_minor: number
  cost_card: RecipeCostCard
  allowed_actions: string[]
}

export interface CostPeriodItem {
  id: string
  site_id: string
  site_name: string
  name: string
  start_on: string
  end_on: string
  currency: string
  cost_basis: 'tax_included' | 'tax_excluded'
  freight_included: boolean
  status: 'open' | 'reconciling' | 'reviewing' | 'closed'
  submitted_by: number
  submitted_by_name: string
  closed_by: number
  closed_by_name: string
  closed_at: string
  exception_disclosed: boolean
  exception_note: string
  version: number
  updated_at: string
  allowed_actions: string[]
}

export interface VarianceItem {
  id: string
  period_id: string
  ingredient_id: string
  ingredient_code: string
  ingredient_name: string
  base_unit: string
  cost_category: string
  opening_quantity: number
  receipts_quantity: number
  transfer_in_quantity: number
  purchase_return_quantity: number
  transfer_out_quantity: number
  closing_quantity: number
  has_closing_count: boolean
  actual_quantity: number
  theory_quantity: number
  known_quantity: number
  unexplained_quantity: number
  unit_price_known: boolean
  unit_price_display_minor: number | null
  unit_price_display_unit: string
  actual_cost_minor: number | null
  theory_cost_minor: number | null
  known_cost_minor: number | null
  unexplained_cost_minor: number | null
  is_negative_variance: boolean
  status: 'pending' | 'needs_investigation' | 'reviewed'
  review_reason: string
  evidence_id: string
  reviewed_by_name: string
}

export interface VariancePreviewResponse {
  period_id: string
  site_id: string
  name: string
  start_on: string
  end_on: string
  currency: string
  cost_basis: string
  status: string
  version: number
  exception_disclosed: boolean
  exception_note: string
  included_sales_rows: number
  blocked_sales_rows: number
  missing_price_count: number
  missing_closing_count: number
  negative_variance_count: number
  unreviewed_variance_count: number
  total_actual_cost_minor: number
  total_theory_cost_minor: number
  total_known_cost_minor: number
  total_unexplained_cost_minor: number
  can_full_close: boolean
  items: VarianceItem[]
  as_of: string
}

export interface KnownUseItem {
  id: string
  ingredient_id: string
  ingredient_code: string
  ingredient_name: string
  kind: 'waste' | 'staff_meal' | 'tasting' | 'promo_sample'
  quantity: number
  unit: string
  reason: string
  evidence_id: string
  occurred_on: string
  recorded_by_name: string
  created_at: string
}

export interface SalesRowItem {
  id: string
  site_id: string
  period_id: string
  source_system: string
  source_key: string
  occurred_at: string
  business_date: string
  source_dish_code: string
  source_dish_name: string
  dish_code: string
  channel: string
  order_kind: 'normal' | 'refund_after_prep' | 'cancel_before_prep' | 'complimentary'
  quantity: number
  prepared_quantity: number
  unit_price_minor: number
  recipe_version_id: string
  status: 'imported' | 'mapped' | 'validated' | 'included' | 'blocked'
  block_reason: string
}

export interface DishMappingItem {
  id: string
  site_id: string
  source_code: string
  source_name: string
  dish_code: string
  multiplier: number
  valid_from: string
  valid_to: string
}

export interface SimulationResponse {
  simulation_only: boolean
  period_id: string
  baseline: RecipeCostCard
  simulated: RecipeCostCard
  delta_food_cost_minor: number | null
  delta_total_cost_minor: number | null
  delta_rate_bps: number | null
}

export interface SiteMetricCard {
  site_id: string
  site_code: string
  site_name: string
  currency: string
  period_id: string
  included_sales_rows: number
  blocked_sales_rows: number
  reference_sales_minor: number
  actual_cost_minor: number
  theory_cost_minor: number
  known_use_cost_minor: number
  unexplained_cost_minor: number
  theory_food_cost_rate_bps: number | null
  actual_consumption_rate_bps: number | null
  unreviewed_variances: number
}

export interface MetricsResponse {
  ingredient_count: number
  active_recipe_count: number
  blocked_sales_count: number
  unreviewed_variance_count: number
  site_metrics: SiteMetricCard[]
  methodology_note: string
  as_of: string
}

export interface AuditEventItem {
  id: string
  actor_id: number
  actor_name: string
  action: string
  entity_type: string
  entity_id: string
  before_version: number
  after_version: number
  reason: string
  source: string
  request_id: string
  created_at: string
}

export interface PeriodSnapshotsResponse {
  period_id: string
  cost_snapshots: Array<{
    id: string
    recipe_version_id: string
    dish_code: string
    dish_name: string
    food_cost_minor: number
    packaging_cost_minor: number
    other_var_cost_minor: number
    unit_cost_minor: number
    rounding_residual_minor: number
    menu_price_minor: number
    food_cost_rate_bps: number | null
    cost_known: boolean
    created_at: string
  }>
  adjustments: Array<{
    id: string
    original_period_id: string
    current_period_id: string
    ingredient_id: string
    delta_quantity: number
    delta_cost_minor: number
    reason: string
    reviewer_name: string
    created_at: string
  }>
}
