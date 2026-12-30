///|
/// Domain types, configuration, permissions, and JSON serializers for BOM server.

pub const APP_VERSION : String = "0.1.0"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  engineer_user_ids : Array[Int32]
  quality_user_ids : Array[Int32]
  mfg_user_ids : Array[Int32]
  cost_user_ids : Array[Int32]
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  is_engineer : Bool
  is_quality : Bool
  is_manufacturing : Bool
  is_cost : Bool
  token : String
}

///|
pub fn AuthUser::can_view_cost(self : AuthUser) -> Bool {
  self.is_admin || self.is_cost
}

///|
pub fn AuthUser::can_edit_bom(self : AuthUser) -> Bool {
  self.is_admin || self.is_engineer || self.is_manufacturing
}

///|
pub fn AuthUser::can_approve_role(self : AuthUser, role : String) -> Bool {
  if self.is_admin {
    return true
  }
  match role {
    "quality" => self.is_quality
    "manufacturing" => self.is_manufacturing
    "cost" => self.is_cost
    _ => false
  }
}

///|
pub fn AuthUser::roles_list(self : AuthUser) -> Array[String] {
  let out : Array[String] = []
  if self.is_admin {
    out.push("admin")
  }
  if self.is_engineer {
    out.push("engineer")
  }
  if self.is_quality {
    out.push("quality")
  }
  if self.is_manufacturing {
    out.push("manufacturing")
  }
  if self.is_cost {
    out.push("cost")
  }
  if out.length() == 0 {
    out.push("viewer")
  }
  out
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["isAdmin"] = Json::boolean(self.is_admin)
  obj["isEngineer"] = Json::boolean(self.is_engineer)
  obj["isQuality"] = Json::boolean(self.is_quality)
  obj["isManufacturing"] = Json::boolean(self.is_manufacturing)
  obj["isCost"] = Json::boolean(self.is_cost)
  obj["canViewCost"] = Json::boolean(self.can_view_cost())
  obj["canEditBom"] = Json::boolean(self.can_edit_bom())
  let roles : Array[Json] = []
  for r in self.roles_list() {
    roles.push(Json::string(r))
  }
  obj["roles"] = Json::array(roles)
  Json::object(obj)
}

///|
pub struct UomRecord {
  id : String
  code : String
  name_zh : String
  name_en : String
  category : String
  precision : Int32
  is_base : Bool
  created_at : String
}

///|
pub fn UomRecord::to_json(self : UomRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["code"] = Json::string(self.code)
  obj["nameZh"] = Json::string(self.name_zh)
  obj["nameEn"] = Json::string(self.name_en)
  obj["category"] = Json::string(self.category)
  obj["precision"] = Json::number(self.precision.to_double())
  obj["isBase"] = Json::boolean(self.is_base)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub struct UomConversion {
  id : String
  from_uom_code : String
  to_uom_code : String
  factor_num : Int64
  factor_den : Int64
  factory_id : String
  created_at : String
}

///|
pub fn UomConversion::to_json(self : UomConversion) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["fromUomCode"] = Json::string(self.from_uom_code)
  obj["toUomCode"] = Json::string(self.to_uom_code)
  obj["factorNum"] = Json::number(self.factor_num.to_double())
  obj["factorDen"] = Json::number(self.factor_den.to_double())
  obj["factorFraction"] = Json::string(
    Rational::make(self.factor_num, self.factor_den).format_fraction(),
  )
  obj["factoryId"] = Json::string(self.factory_id)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub struct ItemRecord {
  id : String
  item_code : String
  name : String
  spec : String
  item_type : String
  base_uom_code : String
  unit_cost_cents : Int64
  currency : String
  default_factory_id : String
  source_key : String
  status : String
  notes : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ItemRecord::to_json(self : ItemRecord, can_view_cost : Bool) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["itemCode"] = Json::string(self.item_code)
  obj["name"] = Json::string(self.name)
  obj["spec"] = Json::string(self.spec)
  obj["itemType"] = Json::string(self.item_type)
  obj["baseUomCode"] = Json::string(self.base_uom_code)
  if can_view_cost {
    obj["unitCostCents"] = Json::number(self.unit_cost_cents.to_double())
    obj["currency"] = Json::string(self.currency)
  } else {
    obj["unitCostCents"] = Json::null()
    obj["currency"] = Json::string(self.currency)
    obj["costHidden"] = Json::boolean(true)
  }
  obj["defaultFactoryId"] = Json::string(self.default_factory_id)
  obj["sourceKey"] = Json::string(self.source_key)
  obj["status"] = Json::string(self.status)
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub struct TierScrapRule {
  min_qty : Int64
  rate_bps : Int64
}

///|
pub fn parse_tier_scrap_json(raw : String) -> Array[TierScrapRule] {
  let out : Array[TierScrapRule] = []
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return out
  }
  let parsed = @json.parse(trimmed) catch { _ => return out }
  if parsed is Array(arr) {
    for item in arr {
      if item is Object(m) {
        let mq = json_i64(m, "minQty", 0L)
        let rb = json_i64(m, "rateBps", 0L)
        if mq > 0L && rb >= 0L {
          out.push({ min_qty: mq, rate_bps: rb })
        }
      }
    }
  }
  out
}

///|
pub struct BomLine {
  id : String
  bom_revision_id : String
  parent_line_id : String
  line_no : Int32
  sort_order : Int32
  component_item_id : String
  component_code : String
  component_name : String
  component_spec : String
  component_type : String
  component_base_uom : String
  component_unit_cost_cents : Int64
  uom_code : String
  qty_num : Int64
  qty_den : Int64
  fixed_scrap_num : Int64
  fixed_scrap_den : Int64
  scrap_rate_bps : Int64
  tier_scrap_json : String
  rounding_mode : String
  reference_designator : String
  line_kind : String
  alt_group_code : String
  is_primary_alt : Bool
  alt_priority : Int32
  feature_group : String
  feature_option : String
  is_default_option : Bool
  notes : String
  created_at : String
  updated_at : String
}

///|
pub fn BomLine::to_json(self : BomLine, can_view_cost : Bool) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["bomRevisionId"] = Json::string(self.bom_revision_id)
  obj["parentLineId"] = Json::string(self.parent_line_id)
  obj["lineNo"] = Json::number(self.line_no.to_double())
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["componentItemId"] = Json::string(self.component_item_id)
  obj["componentCode"] = Json::string(self.component_code)
  obj["componentName"] = Json::string(self.component_name)
  obj["componentSpec"] = Json::string(self.component_spec)
  obj["componentType"] = Json::string(self.component_type)
  obj["componentBaseUom"] = Json::string(self.component_base_uom)
  if can_view_cost {
    obj["componentUnitCostCents"] = Json::number(
      self.component_unit_cost_cents.to_double(),
    )
  } else {
    obj["componentUnitCostCents"] = Json::null()
  }
  obj["uomCode"] = Json::string(self.uom_code)
  obj["qtyNum"] = Json::number(self.qty_num.to_double())
  obj["qtyDen"] = Json::number(self.qty_den.to_double())
  obj["qtyFraction"] = Json::string(
    Rational::make(self.qty_num, self.qty_den).format_fraction(),
  )
  obj["fixedScrapNum"] = Json::number(self.fixed_scrap_num.to_double())
  obj["fixedScrapDen"] = Json::number(self.fixed_scrap_den.to_double())
  obj["scrapRateBps"] = Json::number(self.scrap_rate_bps.to_double())
  obj["tierScrapJson"] = Json::string(self.tier_scrap_json)
  obj["roundingMode"] = Json::string(self.rounding_mode)
  obj["referenceDesignator"] = Json::string(self.reference_designator)
  obj["lineKind"] = Json::string(self.line_kind)
  obj["altGroupCode"] = Json::string(self.alt_group_code)
  obj["isPrimaryAlt"] = Json::boolean(self.is_primary_alt)
  obj["altPriority"] = Json::number(self.alt_priority.to_double())
  obj["featureGroup"] = Json::string(self.feature_group)
  obj["featureOption"] = Json::string(self.feature_option)
  obj["isDefaultOption"] = Json::boolean(self.is_default_option)
  obj["notes"] = Json::string(self.notes)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub struct AltGroup {
  id : String
  bom_revision_id : String
  group_code : String
  group_name : String
  strategy : String
  notes : String
}

///|
pub fn AltGroup::to_json(self : AltGroup) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["bomRevisionId"] = Json::string(self.bom_revision_id)
  obj["groupCode"] = Json::string(self.group_code)
  obj["groupName"] = Json::string(self.group_name)
  obj["strategy"] = Json::string(self.strategy)
  obj["notes"] = Json::string(self.notes)
  Json::object(obj)
}

///|
pub struct ApprovalRecord {
  id : String
  bom_revision_id : String
  role : String
  approver_user_id : Int32
  approver_name : String
  status : String
  comment : String
  decided_at : String
  created_at : String
}

///|
pub fn ApprovalRecord::to_json(self : ApprovalRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["bomRevisionId"] = Json::string(self.bom_revision_id)
  obj["role"] = Json::string(self.role)
  obj["approverUserId"] = Json::number(self.approver_user_id.to_double())
  obj["approverName"] = Json::string(self.approver_name)
  obj["status"] = Json::string(self.status)
  obj["comment"] = Json::string(self.comment)
  obj["decidedAt"] = Json::string(self.decided_at)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub struct EffectivityRecord {
  id : String
  bom_header_id : String
  bom_revision_id : String
  factory_id : String
  effective_from : String
  effective_to : String
  activated_by : Int32
  activated_at : String
  superseded_at : String
  superseded_by_revision_id : String
}

///|
pub fn EffectivityRecord::to_json(self : EffectivityRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["bomHeaderId"] = Json::string(self.bom_header_id)
  obj["bomRevisionId"] = Json::string(self.bom_revision_id)
  obj["factoryId"] = Json::string(self.factory_id)
  obj["effectiveFrom"] = Json::string(self.effective_from)
  obj["effectiveTo"] = Json::string(self.effective_to)
  obj["activatedBy"] = Json::number(self.activated_by.to_double())
  obj["activatedAt"] = Json::string(self.activated_at)
  obj["supersededAt"] = Json::string(self.superseded_at)
  obj["supersededByRevisionId"] = Json::string(self.superseded_by_revision_id)
  Json::object(obj)
}

///|
pub struct BomSummary {
  id : String
  bom_header_id : String
  scope : String
  product_id : String
  product_code : String
  product_name : String
  product_spec : String
  factory_id : String
  factory_name : String
  revision_code : String
  revision_seq : Int32
  bom_type : String
  status : String
  version : Int32
  base_qty_num : Int64
  base_qty_den : Int64
  base_uom_code : String
  effective_from : String
  effective_to : String
  change_summary : String
  source_revision_id : String
  line_count : Int32
  approvals_done : Int32
  approvals_total : Int32
  estimated_cost_cents : Int64
  submitted_by : Int32
  submitted_at : String
  effective_by : Int32
  effective_at : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn BomSummary::to_json(self : BomSummary, can_view_cost : Bool) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["bomHeaderId"] = Json::string(self.bom_header_id)
  obj["scope"] = Json::string(self.scope)
  obj["productId"] = Json::string(self.product_id)
  obj["productCode"] = Json::string(self.product_code)
  obj["productName"] = Json::string(self.product_name)
  obj["productSpec"] = Json::string(self.product_spec)
  obj["factoryId"] = Json::string(self.factory_id)
  obj["factoryName"] = Json::string(self.factory_name)
  obj["revisionCode"] = Json::string(self.revision_code)
  obj["revisionSeq"] = Json::number(self.revision_seq.to_double())
  obj["bomType"] = Json::string(self.bom_type)
  obj["status"] = Json::string(self.status)
  obj["version"] = Json::number(self.version.to_double())
  obj["baseQtyNum"] = Json::number(self.base_qty_num.to_double())
  obj["baseQtyDen"] = Json::number(self.base_qty_den.to_double())
  obj["baseUomCode"] = Json::string(self.base_uom_code)
  obj["effectiveFrom"] = Json::string(self.effective_from)
  obj["effectiveTo"] = Json::string(self.effective_to)
  obj["changeSummary"] = Json::string(self.change_summary)
  obj["sourceRevisionId"] = Json::string(self.source_revision_id)
  obj["lineCount"] = Json::number(self.line_count.to_double())
  obj["approvalsDone"] = Json::number(self.approvals_done.to_double())
  obj["approvalsTotal"] = Json::number(self.approvals_total.to_double())
  obj["isReadOnly"] = Json::boolean(
    self.status == "effective" || self.status == "superseded",
  )
  if can_view_cost {
    obj["estimatedCostCents"] = Json::number(self.estimated_cost_cents.to_double())
  } else {
    obj["estimatedCostCents"] = Json::null()
    obj["costHidden"] = Json::boolean(true)
  }
  obj["submittedBy"] = Json::number(self.submitted_by.to_double())
  obj["submittedAt"] = Json::string(self.submitted_at)
  obj["effectiveBy"] = Json::number(self.effective_by.to_double())
  obj["effectiveAt"] = Json::string(self.effective_at)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub struct AttachmentRecord {
  id : String
  bom_revision_id : String
  filename : String
  ext : String
  mime_type : String
  size_bytes : Int32
  sha256 : String
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn AttachmentRecord::to_json(self : AttachmentRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["bomRevisionId"] = Json::string(self.bom_revision_id)
  obj["filename"] = Json::string(self.filename)
  obj["ext"] = Json::string(self.ext)
  obj["mimeType"] = Json::string(self.mime_type)
  obj["sizeBytes"] = Json::number(self.size_bytes.to_double())
  obj["sha256"] = Json::string(self.sha256)
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["uploadedByName"] = Json::string(self.uploaded_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub struct BomDetail {
  summary : BomSummary
  lines : Array[BomLine]
  alt_groups : Array[AltGroup]
  approvals : Array[ApprovalRecord]
  effectivity : EffectivityRecord?
  attachments : Array[AttachmentRecord]
  sibling_revisions : Array[BomSummary]
  frozen_snapshot_json : String
}

///|
pub fn BomDetail::to_json(self : BomDetail, can_view_cost : Bool) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["revision"] = self.summary.to_json(can_view_cost)
  obj["lines"] = Json::array(self.lines.map(l => l.to_json(can_view_cost)))
  obj["altGroups"] = Json::array(self.alt_groups.map(g => g.to_json()))
  obj["approvals"] = Json::array(self.approvals.map(a => a.to_json()))
  obj["effectivity"] = match self.effectivity {
    Some(e) => e.to_json()
    None => Json::null()
  }
  obj["attachments"] = Json::array(self.attachments.map(a => a.to_json()))
  obj["siblingRevisions"] = Json::array(
    self.sibling_revisions.map(s => s.to_json(can_view_cost)),
  )
  obj["hasFrozenSnapshot"] = Json::boolean(self.frozen_snapshot_json != "")
  Json::object(obj)
}

///|
pub struct ValidationIssue {
  code : String
  severity : String
  line_id : String
  line_no : Int32
  item_code : String
  field : String
  message_zh : String
  message_en : String
  path : String
}

///|
pub fn ValidationIssue::to_json(self : ValidationIssue) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["code"] = Json::string(self.code)
  obj["severity"] = Json::string(self.severity)
  obj["lineId"] = Json::string(self.line_id)
  obj["lineNo"] = Json::number(self.line_no.to_double())
  obj["itemCode"] = Json::string(self.item_code)
  obj["field"] = Json::string(self.field)
  obj["messageZh"] = Json::string(self.message_zh)
  obj["messageEn"] = Json::string(self.message_en)
  obj["path"] = Json::string(self.path)
  Json::object(obj)
}

///|
pub struct ValidationReport {
  bom_revision_id : String
  valid : Bool
  error_count : Int32
  warning_count : Int32
  issues : Array[ValidationIssue]
  checked_at : String
}

///|
pub fn ValidationReport::to_json(
  self : ValidationReport,
  error_csv_url~ : String = "",
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["bomRevisionId"] = Json::string(self.bom_revision_id)
  obj["valid"] = Json::boolean(self.valid)
  obj["errorCount"] = Json::number(self.error_count.to_double())
  obj["warningCount"] = Json::number(self.warning_count.to_double())
  obj["issues"] = Json::array(self.issues.map(i => i.to_json()))
  obj["checkedAt"] = Json::string(self.checked_at)
  if error_csv_url != "" {
    obj["errorCsvUrl"] = Json::string(error_csv_url)
  }
  Json::object(obj)
}

///|
pub struct ExplosionNode {
  level : Int32
  line_id : String
  parent_item_code : String
  parent_path : String
  item_id : String
  item_code : String
  item_name : String
  spec : String
  line_kind : String
  alt_group_code : String
  selected_via_alt : Bool
  source_uom : String
  base_uom : String
  conversion_factor : String
  per_parent_fraction : String
  net_qty : Rational
  scrap_qty : Rational
  gross_qty : Rational
  rounded_qty : Rational
  scrap_rate_bps : Int64
  fixed_scrap : Rational
  rounding_mode : String
  reference_designator : String
  unit_cost_cents : Int64
  extended_cost_cents : Int64
}

///|
pub fn ExplosionNode::to_json(self : ExplosionNode, can_view_cost : Bool) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["level"] = Json::number(self.level.to_double())
  obj["lineId"] = Json::string(self.line_id)
  obj["parentItemCode"] = Json::string(self.parent_item_code)
  obj["parentPath"] = Json::string(self.parent_path)
  obj["itemId"] = Json::string(self.item_id)
  obj["itemCode"] = Json::string(self.item_code)
  obj["itemName"] = Json::string(self.item_name)
  obj["spec"] = Json::string(self.spec)
  obj["lineKind"] = Json::string(self.line_kind)
  obj["altGroupCode"] = Json::string(self.alt_group_code)
  obj["selectedViaAlt"] = Json::boolean(self.selected_via_alt)
  obj["sourceUom"] = Json::string(self.source_uom)
  obj["baseUom"] = Json::string(self.base_uom)
  obj["conversionFactor"] = Json::string(self.conversion_factor)
  obj["perParentFraction"] = Json::string(self.per_parent_fraction)
  obj["netQtyNum"] = Json::number(self.net_qty.num.to_double())
  obj["netQtyDen"] = Json::number(self.net_qty.den.to_double())
  obj["netQtyFraction"] = Json::string(self.net_qty.format_fraction())
  obj["netQtyDecimal"] = Json::string(self.net_qty.format_decimal(scale=4))
  obj["scrapQtyFraction"] = Json::string(self.scrap_qty.format_fraction())
  obj["scrapQtyDecimal"] = Json::string(self.scrap_qty.format_decimal(scale=4))
  obj["grossQtyNum"] = Json::number(self.gross_qty.num.to_double())
  obj["grossQtyDen"] = Json::number(self.gross_qty.den.to_double())
  obj["grossQtyFraction"] = Json::string(self.gross_qty.format_fraction())
  obj["grossQtyDecimal"] = Json::string(self.gross_qty.format_decimal(scale=4))
  obj["roundedQtyFraction"] = Json::string(self.rounded_qty.format_fraction())
  obj["roundedQtyDecimal"] = Json::string(
    self.rounded_qty.format_decimal(scale=4),
  )
  obj["scrapRateBps"] = Json::number(self.scrap_rate_bps.to_double())
  obj["fixedScrapFraction"] = Json::string(self.fixed_scrap.format_fraction())
  obj["roundingMode"] = Json::string(self.rounding_mode)
  obj["referenceDesignator"] = Json::string(self.reference_designator)
  if can_view_cost {
    obj["unitCostCents"] = Json::number(self.unit_cost_cents.to_double())
    obj["extendedCostCents"] = Json::number(self.extended_cost_cents.to_double())
  } else {
    obj["unitCostCents"] = Json::null()
    obj["extendedCostCents"] = Json::null()
  }
  Json::object(obj)
}

///|
pub struct ExplosionRollup {
  item_id : String
  item_code : String
  item_name : String
  spec : String
  base_uom : String
  total_net : Rational
  total_scrap : Rational
  total_gross : Rational
  total_rounded : Rational
  parent_sources : Array[String]
  unit_cost_cents : Int64
  total_cost_cents : Int64
}

///|
pub fn ExplosionRollup::to_json(
  self : ExplosionRollup,
  can_view_cost : Bool,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["itemId"] = Json::string(self.item_id)
  obj["itemCode"] = Json::string(self.item_code)
  obj["itemName"] = Json::string(self.item_name)
  obj["spec"] = Json::string(self.spec)
  obj["baseUom"] = Json::string(self.base_uom)
  obj["totalNetFraction"] = Json::string(self.total_net.format_fraction())
  obj["totalNetDecimal"] = Json::string(self.total_net.format_decimal(scale=4))
  obj["totalScrapFraction"] = Json::string(self.total_scrap.format_fraction())
  obj["totalScrapDecimal"] = Json::string(
    self.total_scrap.format_decimal(scale=4),
  )
  obj["totalGrossNum"] = Json::number(self.total_gross.num.to_double())
  obj["totalGrossDen"] = Json::number(self.total_gross.den.to_double())
  obj["totalGrossFraction"] = Json::string(self.total_gross.format_fraction())
  obj["totalGrossDecimal"] = Json::string(
    self.total_gross.format_decimal(scale=4),
  )
  obj["totalRoundedFraction"] = Json::string(self.total_rounded.format_fraction())
  obj["totalRoundedDecimal"] = Json::string(
    self.total_rounded.format_decimal(scale=4),
  )
  obj["parentSources"] = Json::array(
    self.parent_sources.map(s => Json::string(s)),
  )
  if can_view_cost {
    obj["unitCostCents"] = Json::number(self.unit_cost_cents.to_double())
    obj["totalCostCents"] = Json::number(self.total_cost_cents.to_double())
  } else {
    obj["unitCostCents"] = Json::null()
    obj["totalCostCents"] = Json::null()
  }
  Json::object(obj)
}

///|
pub struct ExplosionResult {
  bom_revision_id : String
  product_code : String
  product_name : String
  revision_code : String
  factory_id : String
  factory_name : String
  as_of_date : String
  requested_qty : Rational
  alt_strategy : String
  nodes : Array[ExplosionNode]
  rollup : Array[ExplosionRollup]
  total_cost_cents : Int64
  computed_at : String
}

///|
pub fn ExplosionResult::to_json(
  self : ExplosionResult,
  can_view_cost : Bool,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["bomRevisionId"] = Json::string(self.bom_revision_id)
  obj["productCode"] = Json::string(self.product_code)
  obj["productName"] = Json::string(self.product_name)
  obj["revisionCode"] = Json::string(self.revision_code)
  obj["factoryId"] = Json::string(self.factory_id)
  obj["factoryName"] = Json::string(self.factory_name)
  obj["asOfDate"] = Json::string(self.as_of_date)
  obj["requestedQtyFraction"] = Json::string(self.requested_qty.format_fraction())
  obj["requestedQtyDecimal"] = Json::string(
    self.requested_qty.format_decimal(scale=4),
  )
  obj["altStrategy"] = Json::string(self.alt_strategy)
  obj["nodes"] = Json::array(self.nodes.map(n => n.to_json(can_view_cost)))
  obj["rollup"] = Json::array(self.rollup.map(r => r.to_json(can_view_cost)))
  if can_view_cost {
    obj["totalCostCents"] = Json::number(self.total_cost_cents.to_double())
  } else {
    obj["totalCostCents"] = Json::null()
    obj["costHidden"] = Json::boolean(true)
  }
  obj["computedAt"] = Json::string(self.computed_at)
  Json::object(obj)
}

///|
pub struct WorkOrderRef {
  id : String
  order_no : String
  product_id : String
  product_code : String
  product_name : String
  factory_id : String
  planned_qty : Int64
  planned_date : String
  status : String
  source_system : String
  external_id : String
  external_version : String
  notes : String
}

///|
pub fn WorkOrderRef::to_json(self : WorkOrderRef) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["productId"] = Json::string(self.product_id)
  obj["productCode"] = Json::string(self.product_code)
  obj["productName"] = Json::string(self.product_name)
  obj["factoryId"] = Json::string(self.factory_id)
  obj["plannedQty"] = Json::number(self.planned_qty.to_double())
  obj["plannedDate"] = Json::string(self.planned_date)
  obj["status"] = Json::string(self.status)
  obj["sourceSystem"] = Json::string(self.source_system)
  obj["externalId"] = Json::string(self.external_id)
  obj["externalVersion"] = Json::string(self.external_version)
  obj["notes"] = Json::string(self.notes)
  Json::object(obj)
}

///|
pub struct WhereUsedParent {
  bom_revision_id : String
  bom_header_id : String
  product_id : String
  product_code : String
  product_name : String
  factory_id : String
  factory_name : String
  revision_code : String
  status : String
  bom_type : String
  level : Int32
  usage_fraction : String
  uom_code : String
  scrap_rate_bps : Int64
  line_no : Int32
  path : String
  cost_impact_per_unit_cents : Int64
}

///|
pub fn WhereUsedParent::to_json(
  self : WhereUsedParent,
  can_view_cost : Bool,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["bomRevisionId"] = Json::string(self.bom_revision_id)
  obj["bomHeaderId"] = Json::string(self.bom_header_id)
  obj["productId"] = Json::string(self.product_id)
  obj["productCode"] = Json::string(self.product_code)
  obj["productName"] = Json::string(self.product_name)
  obj["factoryId"] = Json::string(self.factory_id)
  obj["factoryName"] = Json::string(self.factory_name)
  obj["revisionCode"] = Json::string(self.revision_code)
  obj["status"] = Json::string(self.status)
  obj["bomType"] = Json::string(self.bom_type)
  obj["level"] = Json::number(self.level.to_double())
  obj["usageFraction"] = Json::string(self.usage_fraction)
  obj["uomCode"] = Json::string(self.uom_code)
  obj["scrapRateBps"] = Json::number(self.scrap_rate_bps.to_double())
  obj["lineNo"] = Json::number(self.line_no.to_double())
  obj["path"] = Json::string(self.path)
  if can_view_cost {
    obj["costImpactPerUnitCents"] = Json::number(
      self.cost_impact_per_unit_cents.to_double(),
    )
  } else {
    obj["costImpactPerUnitCents"] = Json::null()
  }
  Json::object(obj)
}

///|
pub struct WhereUsedResult {
  item : ItemRecord
  parents : Array[WhereUsedParent]
  affected_work_orders : Array[WorkOrderRef]
  total_affected_units : Int64
  cost_delta_pct : Int64
}

///|
pub fn WhereUsedResult::to_json(
  self : WhereUsedResult,
  can_view_cost : Bool,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["item"] = self.item.to_json(can_view_cost)
  obj["parents"] = Json::array(self.parents.map(p => p.to_json(can_view_cost)))
  obj["parentCount"] = Json::number(self.parents.length().to_double())
  obj["affectedWorkOrders"] = Json::array(
    self.affected_work_orders.map(w => w.to_json()),
  )
  obj["affectedWorkOrderCount"] = Json::number(
    self.affected_work_orders.length().to_double(),
  )
  obj["totalAffectedUnits"] = Json::number(self.total_affected_units.to_double())
  obj["costDeltaPct"] = Json::number(self.cost_delta_pct.to_double())
  Json::object(obj)
}

///|
pub struct BomEvent {
  id : String
  bom_revision_id : String
  bom_header_id : String
  entity_type : String
  entity_id : String
  event_type : String
  actor_user_id : Int32
  actor_name : String
  payload_json : String
  created_at : String
}

///|
pub fn BomEvent::to_json(self : BomEvent) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["bomRevisionId"] = Json::string(self.bom_revision_id)
  obj["bomHeaderId"] = Json::string(self.bom_header_id)
  obj["entityType"] = Json::string(self.entity_type)
  obj["entityId"] = Json::string(self.entity_id)
  obj["eventType"] = Json::string(self.event_type)
  obj["actorUserId"] = Json::number(self.actor_user_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["payloadJson"] = Json::string(self.payload_json)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub struct OutboxEvent {
  id : String
  topic : String
  aggregate_id : String
  payload_json : String
  status : String
  attempts : Int32
  last_error : String
  created_at : String
  updated_at : String
}

///|
pub fn OutboxEvent::to_json(self : OutboxEvent) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["topic"] = Json::string(self.topic)
  obj["aggregateId"] = Json::string(self.aggregate_id)
  obj["payloadJson"] = Json::string(self.payload_json)
  obj["status"] = Json::string(self.status)
  obj["attempts"] = Json::number(self.attempts.to_double())
  obj["lastError"] = Json::string(self.last_error)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub struct CsvImportRow {
  row_no : Int32
  source_key : String
  item_code : String
  name : String
  spec : String
  item_type : String
  base_uom_code : String
  unit_cost_cents : Int64
  factory_id : String
  status : String
  error : String
}

///|
pub fn CsvImportRow::to_json(self : CsvImportRow, can_view_cost : Bool) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["rowNo"] = Json::number(self.row_no.to_double())
  obj["sourceKey"] = Json::string(self.source_key)
  obj["itemCode"] = Json::string(self.item_code)
  obj["name"] = Json::string(self.name)
  obj["spec"] = Json::string(self.spec)
  obj["itemType"] = Json::string(self.item_type)
  obj["baseUomCode"] = Json::string(self.base_uom_code)
  if can_view_cost {
    obj["unitCostCents"] = Json::number(self.unit_cost_cents.to_double())
  } else {
    obj["unitCostCents"] = Json::null()
  }
  obj["factoryId"] = Json::string(self.factory_id)
  obj["status"] = Json::string(self.status)
  obj["error"] = Json::string(self.error)
  Json::object(obj)
}

///|
pub(all) struct BomLineInput {
  parent_line_id : String
  line_no : Int32
  sort_order : Int32
  component_item_id : String
  uom_code : String
  qty_num : Int64
  qty_den : Int64
  fixed_scrap_num : Int64
  fixed_scrap_den : Int64
  scrap_rate_bps : Int64
  tier_scrap_json : String
  rounding_mode : String
  reference_designator : String
  line_kind : String
  alt_group_code : String
  is_primary_alt : Bool
  alt_priority : Int32
  feature_group : String
  feature_option : String
  is_default_option : Bool
  notes : String
}

///|
/// JSON extraction helpers
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_int64().to_string()
    _ => def
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, def : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_i64(m : Map[String, Json], key : String, def : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let lower = s.trim().to_owned().to_lower()
      lower == "true" || lower == "1"
    }
    Some(Number(n, ..)) => n != 0.0
    _ => def
  }
}

///|
pub fn json_str_map(m : Map[String, Json], key : String) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  match m.get(key) {
    Some(Object(sub)) =>
      for k, v in sub {
        if v is String(s) {
          out[k] = s
        }
      }
    _ => ()
  }
  out
}
