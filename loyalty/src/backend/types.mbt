///|
/// Domain models, JSON serializers, CSV formula-injection neutralization,
/// privacy masking, and date helpers for Customer Loyalty.
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "客户忠诚助手"

///|
pub const DEFAULT_TIMEZONE : String = "Asia/Shanghai"

///|
pub const DEFAULT_CURRENCY : String = "PTS"

///|
pub const MAX_UPLOAD_BYTES : Int = 20 * 1024 * 1024

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  ops_user_ids : Array[Int32]
  approver_user_ids : Array[Int32]
  auditor_user_ids : Array[Int32]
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
  is_ops : Bool
  is_approver : Bool
  is_auditor : Bool
  can_export_unmasked : Bool
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["isAdmin"] = Json::boolean(self.is_admin)
  m["isOps"] = Json::boolean(self.is_ops)
  m["isApprover"] = Json::boolean(self.is_approver)
  m["isAuditor"] = Json::boolean(self.is_auditor)
  m["canExportUnmasked"] = Json::boolean(self.can_export_unmasked)
  let roles : Array[Json] = []
  if self.is_admin {
    roles.push(Json::string("admin"))
  }
  if self.is_ops {
    roles.push(Json::string("ops"))
  }
  if self.is_approver {
    roles.push(Json::string("approver"))
  }
  if self.is_auditor {
    roles.push(Json::string("auditor"))
  }
  if roles.is_empty() {
    roles.push(Json::string("viewer"))
  }
  m["roles"] = Json::array(roles)
  Json::object(m)
}

///|
pub struct BotConfig {
  id : Int32
  name : String
  token : String
}

///|
pub struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  member_count : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::number(self.id.to_double())
  m["name"] = Json::string(self.name)
  m["parentId"] = Json::number(self.parent_id.to_double())
  m["memberCount"] = Json::number(self.member_count.to_double())
  Json::object(m)
}

///|
pub struct RoleBinding {
  id : String
  userid : Int32
  nickname : String
  role : String
  store_scope : String
  can_export_unmasked : Bool
  created_at : String
}

///|
pub fn RoleBinding::to_json(self : RoleBinding) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["role"] = Json::string(self.role)
  m["storeScope"] = Json::string(self.store_scope)
  m["canExportUnmasked"] = Json::boolean(self.can_export_unmasked)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct BalanceRecord {
  member_id : String
  currency : String
  opening_points : Int64
  earned_points : Int64
  reversed_in_points : Int64
  spent_points : Int64
  expired_points : Int64
  reversed_out_points : Int64
  closing_points : Int64
  expiring_30d_points : Int64
  version : Int32
  updated_at : String
}

///|
pub fn BalanceRecord::is_conserved(self : BalanceRecord) -> Bool {
  self.opening_points +
  self.earned_points +
  self.reversed_in_points -
  self.spent_points -
  self.expired_points -
  self.reversed_out_points ==
  self.closing_points
}

///|
pub fn BalanceRecord::to_json(self : BalanceRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["memberId"] = Json::string(self.member_id)
  m["currency"] = Json::string(self.currency)
  m["openingPoints"] = Json::number(self.opening_points.to_double())
  m["earnedPoints"] = Json::number(self.earned_points.to_double())
  m["reversedInPoints"] = Json::number(self.reversed_in_points.to_double())
  m["spentPoints"] = Json::number(self.spent_points.to_double())
  m["expiredPoints"] = Json::number(self.expired_points.to_double())
  m["reversedOutPoints"] = Json::number(self.reversed_out_points.to_double())
  m["closingPoints"] = Json::number(self.closing_points.to_double())
  m["expiring30dPoints"] = Json::number(self.expiring_30d_points.to_double())
  m["conserved"] = Json::boolean(self.is_conserved())
  m["version"] = Json::number(self.version.to_double())
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct MemberRecord {
  id : String
  member_no : String
  display_name : String
  phone_raw : String
  phone_masked : String
  phone_last4 : String
  email_raw : String
  email_masked : String
  tier_code : String
  tier_name : String
  tier_cycle_start : String
  tier_cycle_end : String
  tier_snapshot_points : Int64
  tier_rule_version : Int32
  store_scope : String
  channel_scope : String
  status : String
  freeze_reason : String
  consent_loyalty : Bool
  consent_marketing : Bool
  consent_analytics : Bool
  external_source_system : String
  external_source_id : String
  external_source_version : String
  closing_points : Int64
  expiring_30d_points : Int64
  open_fraud_count : Int32
  created_at : String
  updated_at : String
}

///|
pub fn MemberRecord::to_json(
  self : MemberRecord,
  unmasked~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["memberNo"] = Json::string(self.member_no)
  let name_out = if !self.consent_loyalty && !unmasked {
    mask_name(self.display_name)
  } else {
    self.display_name
  }
  m["displayName"] = Json::string(name_out)
  m["phone"] = Json::string(
    if unmasked && self.consent_loyalty && self.phone_raw != "" {
      self.phone_raw
    } else {
      self.phone_masked
    },
  )
  m["phoneMasked"] = Json::string(self.phone_masked)
  m["phoneLast4"] = Json::string(self.phone_last4)
  m["email"] = Json::string(
    if unmasked && self.consent_loyalty && self.email_raw != "" {
      self.email_raw
    } else {
      self.email_masked
    },
  )
  m["tierCode"] = Json::string(self.tier_code)
  m["tierName"] = Json::string(self.tier_name)
  m["tierCycleStart"] = Json::string(self.tier_cycle_start)
  m["tierCycleEnd"] = Json::string(self.tier_cycle_end)
  m["tierSnapshotPoints"] = Json::number(self.tier_snapshot_points.to_double())
  m["tierRuleVersion"] = Json::number(self.tier_rule_version.to_double())
  m["storeScope"] = Json::string(self.store_scope)
  m["channelScope"] = Json::string(self.channel_scope)
  m["status"] = Json::string(self.status)
  m["freezeReason"] = Json::string(self.freeze_reason)
  m["consentLoyalty"] = Json::boolean(self.consent_loyalty)
  m["consentMarketing"] = Json::boolean(self.consent_marketing)
  m["consentAnalytics"] = Json::boolean(self.consent_analytics)
  m["externalSourceSystem"] = Json::string(self.external_source_system)
  m["externalSourceId"] = Json::string(self.external_source_id)
  m["externalSourceVersion"] = Json::string(self.external_source_version)
  m["closingPoints"] = Json::number(self.closing_points.to_double())
  m["expiring30dPoints"] = Json::number(self.expiring_30d_points.to_double())
  m["openFraudCount"] = Json::number(self.open_fraud_count.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct TierRuleRecord {
  id : String
  tier_code : String
  tier_name : String
  min_cycle_points : Int64
  earn_multiplier_bps : Int32
  cycle_months : Int32
  grace_days : Int32
  version : Int32
  status : String
  effective_from : String
  frozen_at : String
  benefits_summary : String
  created_by : String
  created_at : String
}

///|
pub fn TierRuleRecord::to_json(self : TierRuleRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["tierCode"] = Json::string(self.tier_code)
  m["tierName"] = Json::string(self.tier_name)
  m["minCyclePoints"] = Json::number(self.min_cycle_points.to_double())
  m["earnMultiplierBps"] = Json::number(self.earn_multiplier_bps.to_double())
  m["cycleMonths"] = Json::number(self.cycle_months.to_double())
  m["graceDays"] = Json::number(self.grace_days.to_double())
  m["version"] = Json::number(self.version.to_double())
  m["status"] = Json::string(self.status)
  m["effectiveFrom"] = Json::string(self.effective_from)
  m["frozenAt"] = Json::string(self.frozen_at)
  m["benefitsSummary"] = Json::string(self.benefits_summary)
  m["createdBy"] = Json::string(self.created_by)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct PointRuleRecord {
  id : String
  rule_code : String
  name : String
  rule_type : String
  channel_scope : String
  store_scope : String
  earn_rate_bps : Int32
  rounding_mode : String
  daily_cap_points : Int64
  order_cap_points : Int64
  expiry_days : Int32
  stack_priority : Int32
  allow_stack : Bool
  version : Int32
  status : String
  effective_from : String
  effective_to : String
  frozen_at : String
  created_by : String
  created_at : String
}

///|
pub fn PointRuleRecord::to_json(self : PointRuleRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["ruleCode"] = Json::string(self.rule_code)
  m["name"] = Json::string(self.name)
  m["ruleType"] = Json::string(self.rule_type)
  m["channelScope"] = Json::string(self.channel_scope)
  m["storeScope"] = Json::string(self.store_scope)
  m["earnRateBps"] = Json::number(self.earn_rate_bps.to_double())
  m["roundingMode"] = Json::string(self.rounding_mode)
  m["dailyCapPoints"] = Json::number(self.daily_cap_points.to_double())
  m["orderCapPoints"] = Json::number(self.order_cap_points.to_double())
  m["expiryDays"] = Json::number(self.expiry_days.to_double())
  m["stackPriority"] = Json::number(self.stack_priority.to_double())
  m["allowStack"] = Json::boolean(self.allow_stack)
  m["version"] = Json::number(self.version.to_double())
  m["status"] = Json::string(self.status)
  m["effectiveFrom"] = Json::string(self.effective_from)
  m["effectiveTo"] = Json::string(self.effective_to)
  m["frozenAt"] = Json::string(self.frozen_at)
  m["createdBy"] = Json::string(self.created_by)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct LedgerRecord {
  id : String
  member_id : String
  member_no : String
  currency : String
  entry_type : String
  points_delta : Int64
  balance_after : Int64
  rule_id : String
  rule_version : Int32
  source_system : String
  source_id : String
  source_version : String
  related_ledger_id : String
  order_amount_cents : Int64
  expires_at : String
  expired_amount : Int64
  store_scope : String
  channel_scope : String
  reason : String
  status : String
  approver_userid : Int32
  approver_name : String
  created_by : Int32
  created_by_name : String
  created_at : String
}

///|
pub fn LedgerRecord::to_json(self : LedgerRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["memberId"] = Json::string(self.member_id)
  m["memberNo"] = Json::string(self.member_no)
  m["currency"] = Json::string(self.currency)
  m["entryType"] = Json::string(self.entry_type)
  m["pointsDelta"] = Json::number(self.points_delta.to_double())
  m["balanceAfter"] = Json::number(self.balance_after.to_double())
  m["ruleId"] = Json::string(self.rule_id)
  m["ruleVersion"] = Json::number(self.rule_version.to_double())
  m["sourceSystem"] = Json::string(self.source_system)
  m["sourceId"] = Json::string(self.source_id)
  m["sourceVersion"] = Json::string(self.source_version)
  m["relatedLedgerId"] = Json::string(self.related_ledger_id)
  m["orderAmountCents"] = Json::number(self.order_amount_cents.to_double())
  m["expiresAt"] = Json::string(self.expires_at)
  m["expiredAmount"] = Json::number(self.expired_amount.to_double())
  m["storeScope"] = Json::string(self.store_scope)
  m["channelScope"] = Json::string(self.channel_scope)
  m["reason"] = Json::string(self.reason)
  m["status"] = Json::string(self.status)
  m["approverUserid"] = Json::number(self.approver_userid.to_double())
  m["approverName"] = Json::string(self.approver_name)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct BenefitRecord {
  id : String
  code : String
  name : String
  tier_code : String
  benefit_type : String
  description : String
  quota_per_cycle : Int32
  status : String
  created_at : String
}

///|
pub fn BenefitRecord::to_json(self : BenefitRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["tierCode"] = Json::string(self.tier_code)
  m["benefitType"] = Json::string(self.benefit_type)
  m["description"] = Json::string(self.description)
  m["quotaPerCycle"] = Json::number(self.quota_per_cycle.to_double())
  m["status"] = Json::string(self.status)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct CouponRecord {
  id : String
  coupon_code : String
  title : String
  description : String
  points_cost : Int64
  discount_value_cents : Int64
  min_spend_cents : Int64
  total_stock : Int32
  reserved_stock : Int32
  redeemed_stock : Int32
  remaining_stock : Int32
  per_member_limit : Int32
  valid_from : String
  expires_at : String
  channel_scope : String
  store_scope : String
  status : String
  revoke_reason : String
  revoked_by : String
  revoked_at : String
  created_at : String
}

///|
pub fn CouponRecord::to_json(self : CouponRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["couponCode"] = Json::string(self.coupon_code)
  m["title"] = Json::string(self.title)
  m["description"] = Json::string(self.description)
  m["pointsCost"] = Json::number(self.points_cost.to_double())
  m["discountValueCents"] = Json::number(self.discount_value_cents.to_double())
  m["minSpendCents"] = Json::number(self.min_spend_cents.to_double())
  m["totalStock"] = Json::number(self.total_stock.to_double())
  m["reservedStock"] = Json::number(self.reserved_stock.to_double())
  m["redeemedStock"] = Json::number(self.redeemed_stock.to_double())
  m["remainingStock"] = Json::number(self.remaining_stock.to_double())
  m["perMemberLimit"] = Json::number(self.per_member_limit.to_double())
  m["validFrom"] = Json::string(self.valid_from)
  m["expiresAt"] = Json::string(self.expires_at)
  m["channelScope"] = Json::string(self.channel_scope)
  m["storeScope"] = Json::string(self.store_scope)
  m["status"] = Json::string(self.status)
  m["revokeReason"] = Json::string(self.revoke_reason)
  m["revokedBy"] = Json::string(self.revoked_by)
  m["revokedAt"] = Json::string(self.revoked_at)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct RedemptionRecord {
  id : String
  redemption_no : String
  member_id : String
  member_no : String
  member_name : String
  coupon_id : String
  coupon_code : String
  coupon_title : String
  quantity : Int32
  points_spent : Int64
  voucher_code : String
  status : String
  coupon_instance_status : String
  expires_at : String
  ledger_id : String
  revoke_reason : String
  created_by : String
  created_at : String
}

///|
pub fn RedemptionRecord::to_json(self : RedemptionRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["redemptionNo"] = Json::string(self.redemption_no)
  m["memberId"] = Json::string(self.member_id)
  m["memberNo"] = Json::string(self.member_no)
  m["memberName"] = Json::string(self.member_name)
  m["couponId"] = Json::string(self.coupon_id)
  m["couponCode"] = Json::string(self.coupon_code)
  m["couponTitle"] = Json::string(self.coupon_title)
  m["quantity"] = Json::number(self.quantity.to_double())
  m["pointsSpent"] = Json::number(self.points_spent.to_double())
  m["voucherCode"] = Json::string(self.voucher_code)
  m["status"] = Json::string(self.status)
  m["couponInstanceStatus"] = Json::string(self.coupon_instance_status)
  m["expiresAt"] = Json::string(self.expires_at)
  m["ledgerId"] = Json::string(self.ledger_id)
  m["revokeReason"] = Json::string(self.revoke_reason)
  m["createdBy"] = Json::string(self.created_by)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct ConsentRecord {
  id : String
  member_id : String
  consent_type : String
  status : String
  channel : String
  source_note : String
  updated_by : String
  created_at : String
}

///|
pub fn ConsentRecord::to_json(self : ConsentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["memberId"] = Json::string(self.member_id)
  m["consentType"] = Json::string(self.consent_type)
  m["status"] = Json::string(self.status)
  m["channel"] = Json::string(self.channel)
  m["sourceNote"] = Json::string(self.source_note)
  m["updatedBy"] = Json::string(self.updated_by)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct AdjustmentRecord {
  id : String
  adjustment_no : String
  member_id : String
  member_no : String
  member_name : String
  points_delta : Int64
  reason : String
  source_ref : String
  approver_userid : Int32
  approver_name : String
  status : String
  ledger_id : String
  created_by : Int32
  created_by_name : String
  reviewed_by : Int32
  reviewed_by_name : String
  review_note : String
  created_at : String
  updated_at : String
}

///|
pub fn AdjustmentRecord::to_json(self : AdjustmentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["adjustmentNo"] = Json::string(self.adjustment_no)
  m["memberId"] = Json::string(self.member_id)
  m["memberNo"] = Json::string(self.member_no)
  m["memberName"] = Json::string(self.member_name)
  m["pointsDelta"] = Json::number(self.points_delta.to_double())
  m["reason"] = Json::string(self.reason)
  m["sourceRef"] = Json::string(self.source_ref)
  m["approverUserid"] = Json::number(self.approver_userid.to_double())
  m["approverName"] = Json::string(self.approver_name)
  m["status"] = Json::string(self.status)
  m["ledgerId"] = Json::string(self.ledger_id)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["reviewedBy"] = Json::number(self.reviewed_by.to_double())
  m["reviewedByName"] = Json::string(self.reviewed_by_name)
  m["reviewNote"] = Json::string(self.review_note)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct FraudFlagRecord {
  id : String
  member_id : String
  member_no : String
  member_name : String
  flag_code : String
  severity : String
  rule_triggered : String
  description : String
  status : String
  auto_froze_account : Bool
  reviewed_by : Int32
  reviewed_by_name : String
  review_note : String
  created_at : String
  updated_at : String
}

///|
pub fn FraudFlagRecord::to_json(self : FraudFlagRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["memberId"] = Json::string(self.member_id)
  m["memberNo"] = Json::string(self.member_no)
  m["memberName"] = Json::string(self.member_name)
  m["flagCode"] = Json::string(self.flag_code)
  m["severity"] = Json::string(self.severity)
  m["ruleTriggered"] = Json::string(self.rule_triggered)
  m["description"] = Json::string(self.description)
  m["status"] = Json::string(self.status)
  m["autoFrozeAccount"] = Json::boolean(self.auto_froze_account)
  m["reviewedBy"] = Json::number(self.reviewed_by.to_double())
  m["reviewedByName"] = Json::string(self.reviewed_by_name)
  m["reviewNote"] = Json::string(self.review_note)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct LoyaltyEventRecord {
  id : String
  entity_type : String
  entity_id : String
  member_id : String
  event_type : String
  summary : String
  payload_json : String
  actor_userid : Int32
  actor_name : String
  created_at : String
}

///|
pub fn LoyaltyEventRecord::to_json(self : LoyaltyEventRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["memberId"] = Json::string(self.member_id)
  m["eventType"] = Json::string(self.event_type)
  m["summary"] = Json::string(self.summary)
  m["payloadJson"] = Json::string(self.payload_json)
  m["actorUserid"] = Json::number(self.actor_userid.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct OutboxRecord {
  id : String
  dedup_key : String
  member_id : String
  target_userid : Int32
  channel : String
  title : String
  body : String
  status : String
  attempts : Int32
  last_error : String
  created_at : String
  updated_at : String
}

///|
pub fn OutboxRecord::to_json(self : OutboxRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["dedupKey"] = Json::string(self.dedup_key)
  m["memberId"] = Json::string(self.member_id)
  m["targetUserid"] = Json::number(self.target_userid.to_double())
  m["channel"] = Json::string(self.channel)
  m["title"] = Json::string(self.title)
  m["body"] = Json::string(self.body)
  m["status"] = Json::string(self.status)
  m["attempts"] = Json::number(self.attempts.to_double())
  m["lastError"] = Json::string(self.last_error)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct AttachmentRecord {
  id : String
  file_key : String
  member_id : String
  entity_type : String
  entity_id : String
  filename : String
  mime_type : String
  size_bytes : Int64
  sha256_hex : String
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn AttachmentRecord::to_json(self : AttachmentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["fileKey"] = Json::string(self.file_key)
  m["memberId"] = Json::string(self.member_id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["filename"] = Json::string(self.filename)
  m["mimeType"] = Json::string(self.mime_type)
  m["sizeBytes"] = Json::number(self.size_bytes.to_double())
  m["sha256Hex"] = Json::string(self.sha256_hex)
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["uploadedByName"] = Json::string(self.uploaded_by_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct SavedViewRecord {
  id : String
  owner_userid : Int32
  name : String
  filters_json : String
  created_at : String
}

///|
pub fn SavedViewRecord::to_json(self : SavedViewRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["ownerUserid"] = Json::number(self.owner_userid.to_double())
  m["name"] = Json::string(self.name)
  m["filtersJson"] = Json::string(self.filters_json)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct ExpiryRunRecord {
  id : String
  run_key : String
  cutoff_date : String
  affected_members : Int32
  affected_lots : Int32
  total_expired_points : Int64
  replayed : Bool
  created_at : String
}

///|
pub fn ExpiryRunRecord::to_json(self : ExpiryRunRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["runKey"] = Json::string(self.run_key)
  m["cutoffDate"] = Json::string(self.cutoff_date)
  m["affectedMembers"] = Json::number(self.affected_members.to_double())
  m["affectedLots"] = Json::number(self.affected_lots.to_double())
  m["totalExpiredPoints"] = Json::number(self.total_expired_points.to_double())
  m["replayed"] = Json::boolean(self.replayed)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub fn json_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_int64().to_string()
    _ => fallback
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_i64(m : Map[String, Json], key : String, fallback : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let low = s.trim().to_owned().to_lower()
      if low == "true" || low == "1" {
        true
      } else if low == "false" || low == "0" {
        false
      } else {
        fallback
      }
    }
    _ => fallback
  }
}

///|
pub fn pad2(n : Int32) -> String {
  if n < 10 {
    "0" + n.to_string()
  } else {
    n.to_string()
  }
}

///|
pub fn today_utc_ymd() -> String {
  let dt = @plugin_kit.unix_sec_to_datetime(@plugin_kit.now_sec() + 8L * 3600L)
  "\{dt.year}-\{pad2(dt.month)}-\{pad2(dt.day)}"
}

///|
pub fn add_days_to_ymd(ymd : String, days : Int32) -> String {
  let parts : Array[String] = []
  for p in ymd.split("-") {
    parts.push(p.to_owned())
  }
  if parts.length() != 3 {
    return ymd
  }
  let y = @string.parse_int(parts[0]) catch { _ => return ymd }
  let mo = @string.parse_int(parts[1]) catch { _ => return ymd }
  let d = @string.parse_int(parts[2]) catch { _ => return ymd }
  let base_sec = @plugin_kit.datetime_to_unix_sec(y, mo, d)
  let next_sec = base_sec + days.to_int64() * 86400L
  let dt = @plugin_kit.unix_sec_to_datetime(next_sec)
  "\{dt.year}-\{pad2(dt.month)}-\{pad2(dt.day)}"
}

///|
pub fn extract_digits(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw {
    if ch >= '0' && ch <= '9' {
      buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
pub fn phone_last4_of(raw : String) -> String {
  let digits = extract_digits(raw)
  if digits.length() >= 4 {
    digits[digits.length() - 4:].to_owned()
  } else {
    digits
  }
}

///|
pub fn mask_phone(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  if trimmed.contains("****") {
    return trimmed
  }
  let digits = extract_digits(trimmed)
  if digits.length() >= 7 {
    let prefix = digits[:3].to_owned()
    let suffix = digits[digits.length() - 4:].to_owned()
    "\{prefix}****\{suffix}"
  } else if digits.length() >= 4 {
    "****" + digits[digits.length() - 4:].to_owned()
  } else {
    "****"
  }
}

///|
pub fn mask_email(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  let parts : Array[String] = []
  for p in trimmed.split("@") {
    parts.push(p.to_owned())
  }
  if parts.length() != 2 {
    return "***"
  }
  let local_part = parts[0]
  let domain = parts[1]
  let head = if local_part.length() >= 2 {
    local_part[:2].to_owned()
  } else {
    local_part
  }
  "\{head}***@\{domain}"
}

///|
pub fn mask_name(raw : String) -> String {
  let chars : Array[Char] = []
  for ch in raw.trim().to_owned() {
    chars.push(ch)
  }
  if chars.is_empty() {
    return "***"
  }
  if chars.length() == 1 {
    return "*"
  }
  let buf = StringBuilder()
  buf.write_char(chars[0])
  for _ in 1..<chars.length() {
    buf.write_char('*')
  }
  buf.to_string()
}

///|
/// Neutralizes CSV formula injection (Excel/Sheets =, +, -, @, tab, CR)
/// before quoting with @plugin_kit.csv_escape.
pub fn csv_safe_cell(raw : String) -> String {
  let s = raw
  let needs_prefix = if s.length() > 0 {
    let c = s[0]
    c == '=' || c == '+' || c == '-' || c == '@' || c == '\t' || c == '\r'
  } else {
    false
  }
  let neutralized = if needs_prefix { "'" + s } else { s }
  @plugin_kit.csv_escape(neutralized)
}

///|
pub fn tier_display_name(code : String) -> String {
  match code {
    "platinum" => "铂金会员"
    "gold" => "黄金会员"
    "silver" => "白银会员"
    _ => "青铜会员"
  }
}

///|
pub fn gen_id(prefix : String, seq : Int64) -> String {
  let ms = @plugin_kit.now_ms()
  "\{prefix}-\{ms}-\{seq}"
}
