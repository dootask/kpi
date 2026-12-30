///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "组织文化助手"

///|
pub const MAX_IMAGE_BYTES : Int = 10 * 1024 * 1024

///|
pub const REACTION_BONUS_POINTS : Int32 = 5

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  default_monthly_allowance : Int32
  default_wall_dialog_id : Int32
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String
  avatar : String
}

///|
pub fn UserLite::to_json(self : UserLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CultureSettings {
  monthly_allowance : Int32
  wall_dialog_id : Int32
  wall_dialog_name : String
  wall_sync_enabled : Bool
}

///|
pub fn CultureSettings::to_json(self : CultureSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["monthlyAllowance"] = Json::number(self.monthly_allowance.to_double())
  obj["wallDialogId"] = Json::number(self.wall_dialog_id.to_double())
  obj["wallDialogName"] = Json::string(self.wall_dialog_name)
  obj["wallSyncEnabled"] = Json::boolean(self.wall_sync_enabled)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ValueBadge {
  id : String
  name : String
  name_en : String
  description : String
  icon : String
  color : String
  sort_order : Int32
  is_active : Bool
  created_at : String
  updated_at : String
}

///|
pub fn ValueBadge::to_json(self : ValueBadge) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["nameEn"] = Json::string(self.name_en)
  obj["description"] = Json::string(self.description)
  obj["icon"] = Json::string(self.icon)
  obj["color"] = Json::string(self.color)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["isActive"] = Json::boolean(self.is_active)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct KudosRecipient {
  recipient_id : Int32
  recipient_name : String
  recipient_avatar : String
  points : Int32
}

///|
pub fn KudosRecipient::to_json(self : KudosRecipient) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.recipient_id.to_double())
  obj["nickname"] = Json::string(self.recipient_name)
  obj["avatar"] = Json::string(self.recipient_avatar)
  obj["points"] = Json::number(self.points.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct KudosReactionItem {
  id : String
  post_id : String
  user_id : Int32
  user_name : String
  user_avatar : String
  reaction_type : String
  bonus_points : Int32
  created_at : String
}

///|
pub fn KudosReactionItem::to_json(self : KudosReactionItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["postId"] = Json::string(self.post_id)
  obj["userid"] = Json::number(self.user_id.to_double())
  obj["nickname"] = Json::string(self.user_name)
  obj["avatar"] = Json::string(self.user_avatar)
  obj["reactionType"] = Json::string(self.reaction_type)
  obj["bonusPoints"] = Json::number(self.bonus_points.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct KudosComment {
  id : String
  post_id : String
  user_id : Int32
  user_name : String
  user_avatar : String
  content : String
  created_at : String
}

///|
pub fn KudosComment::to_json(self : KudosComment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["postId"] = Json::string(self.post_id)
  obj["userid"] = Json::number(self.user_id.to_double())
  obj["nickname"] = Json::string(self.user_name)
  obj["avatar"] = Json::string(self.user_avatar)
  obj["content"] = Json::string(self.content)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct KudosPost {
  id : String
  sender_id : Int32
  sender_name : String
  sender_avatar : String
  badge_id : String
  badge_name : String
  badge_name_en : String
  badge_icon : String
  badge_color : String
  points_each : Int32
  total_points : Int32
  bonus_points_total : Int32
  recipient_count : Int32
  message : String
  sync_to_wall : Bool
  year_month : String
  created_at : String
  created_at_ms : Int64
  recipients : Array[KudosRecipient]
  reactions : Array[KudosReactionItem]
  comments : Array[KudosComment]
}

///|
pub fn KudosPost::to_json(self : KudosPost) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["senderId"] = Json::number(self.sender_id.to_double())
  obj["senderName"] = Json::string(self.sender_name)
  obj["senderAvatar"] = Json::string(self.sender_avatar)
  obj["badgeId"] = Json::string(self.badge_id)
  obj["badgeName"] = Json::string(self.badge_name)
  obj["badgeNameEn"] = Json::string(self.badge_name_en)
  obj["badgeIcon"] = Json::string(self.badge_icon)
  obj["badgeColor"] = Json::string(self.badge_color)
  obj["pointsEach"] = Json::number(self.points_each.to_double())
  obj["totalPoints"] = Json::number(self.total_points.to_double())
  obj["bonusPointsTotal"] = Json::number(self.bonus_points_total.to_double())
  obj["recipientCount"] = Json::number(self.recipient_count.to_double())
  obj["message"] = Json::string(self.message)
  obj["syncToWall"] = Json::boolean(self.sync_to_wall)
  obj["yearMonth"] = Json::string(self.year_month)
  obj["createdAt"] = Json::string(self.created_at)
  obj["createdAtMs"] = Json::number(self.created_at_ms.to_double())
  obj["recipients"] = Json::array(self.recipients.map(fn(r) { r.to_json() }))
  obj["reactions"] = Json::array(self.reactions.map(fn(r) { r.to_json() }))
  obj["comments"] = Json::array(self.comments.map(fn(c) { c.to_json() }))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UserWalletSummary {
  year_month : String
  monthly_limit : Int32
  monthly_used : Int32
  monthly_remaining : Int32
  earned_balance : Int32
  total_earned : Int32
  total_spent : Int32
  unseen_kudos : Int32
  pending_redemptions : Int32
  badge_count : Int32
  team_month_kudos : Int32
  team_month_points : Int32
}

///|
pub fn UserWalletSummary::to_json(self : UserWalletSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["yearMonth"] = Json::string(self.year_month)
  obj["monthlyLimit"] = Json::number(self.monthly_limit.to_double())
  obj["monthlyUsed"] = Json::number(self.monthly_used.to_double())
  obj["monthlyRemaining"] = Json::number(self.monthly_remaining.to_double())
  obj["earnedBalance"] = Json::number(self.earned_balance.to_double())
  obj["totalEarned"] = Json::number(self.total_earned.to_double())
  obj["totalSpent"] = Json::number(self.total_spent.to_double())
  obj["unseenKudos"] = Json::number(self.unseen_kudos.to_double())
  obj["pendingRedemptions"] = Json::number(self.pending_redemptions.to_double())
  obj["badgeCount"] = Json::number(self.badge_count.to_double())
  obj["teamMonthKudos"] = Json::number(self.team_month_kudos.to_double())
  obj["teamMonthPoints"] = Json::number(self.team_month_points.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct LeaderboardEntry {
  userid : Int32
  nickname : String
  avatar : String
  points : Int32
  kudos_count : Int32
  top_badge_name : String
  top_badge_icon : String
  top_badge_color : String
}

///|
pub fn LeaderboardEntry::to_json(self : LeaderboardEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["avatar"] = Json::string(self.avatar)
  obj["points"] = Json::number(self.points.to_double())
  obj["kudosCount"] = Json::number(self.kudos_count.to_double())
  obj["topBadgeName"] = Json::string(self.top_badge_name)
  obj["topBadgeIcon"] = Json::string(self.top_badge_icon)
  obj["topBadgeColor"] = Json::string(self.top_badge_color)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ValueDistributionItem {
  badge_id : String
  badge_name : String
  badge_name_en : String
  badge_icon : String
  badge_color : String
  post_count : Int32
  total_points : Int32
  share_pct : Int32
}

///|
pub fn ValueDistributionItem::to_json(self : ValueDistributionItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["badgeId"] = Json::string(self.badge_id)
  obj["badgeName"] = Json::string(self.badge_name)
  obj["badgeNameEn"] = Json::string(self.badge_name_en)
  obj["badgeIcon"] = Json::string(self.badge_icon)
  obj["badgeColor"] = Json::string(self.badge_color)
  obj["postCount"] = Json::number(self.post_count.to_double())
  obj["totalPoints"] = Json::number(self.total_points.to_double())
  obj["sharePct"] = Json::number(self.share_pct.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct LeaderboardResponse {
  period : String
  badge_id : String
  total_posts : Int32
  total_points : Int32
  top_recipients : Array[LeaderboardEntry]
  top_givers : Array[LeaderboardEntry]
  value_distribution : Array[ValueDistributionItem]
}

///|
pub fn LeaderboardResponse::to_json(self : LeaderboardResponse) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["period"] = Json::string(self.period)
  obj["badgeId"] = Json::string(self.badge_id)
  obj["totalPosts"] = Json::number(self.total_posts.to_double())
  obj["totalPoints"] = Json::number(self.total_points.to_double())
  obj["topRecipients"] = Json::array(
    self.top_recipients.map(fn(e) { e.to_json() }),
  )
  obj["topGivers"] = Json::array(self.top_givers.map(fn(e) { e.to_json() }))
  obj["valueDistribution"] = Json::array(
    self.value_distribution.map(fn(v) { v.to_json() }),
  )
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct RewardItem {
  id : String
  title : String
  description : String
  category : String
  icon : String
  has_image : Bool
  image_mime : String
  points_cost : Int32
  stock : Int32
  redeemed_count : Int32
  is_active : Bool
  sort_order : Int32
  created_at : String
  updated_at : String
}

///|
pub fn RewardItem::to_json(self : RewardItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["category"] = Json::string(self.category)
  obj["icon"] = Json::string(self.icon)
  obj["hasImage"] = Json::boolean(self.has_image)
  obj["imageMime"] = Json::string(self.image_mime)
  obj["pointsCost"] = Json::number(self.points_cost.to_double())
  obj["stock"] = Json::number(self.stock.to_double())
  obj["redeemedCount"] = Json::number(self.redeemed_count.to_double())
  obj["isActive"] = Json::boolean(self.is_active)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct RedemptionRecord {
  id : String
  reward_id : String
  reward_title : String
  reward_icon : String
  user_id : Int32
  user_name : String
  user_avatar : String
  points_spent : Int32
  quantity : Int32
  status : String
  user_note : String
  voucher_code : String
  admin_note : String
  handled_by : Int32
  handled_by_name : String
  handled_at : String
  created_at : String
  updated_at : String
}

///|
pub fn RedemptionRecord::to_json(self : RedemptionRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["rewardId"] = Json::string(self.reward_id)
  obj["rewardTitle"] = Json::string(self.reward_title)
  obj["rewardIcon"] = Json::string(self.reward_icon)
  obj["userid"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["userAvatar"] = Json::string(self.user_avatar)
  obj["pointsSpent"] = Json::number(self.points_spent.to_double())
  obj["quantity"] = Json::number(self.quantity.to_double())
  obj["status"] = Json::string(self.status)
  obj["userNote"] = Json::string(self.user_note)
  obj["voucherCode"] = Json::string(self.voucher_code)
  obj["adminNote"] = Json::string(self.admin_note)
  obj["handledBy"] = Json::number(self.handled_by.to_double())
  obj["handledByName"] = Json::string(self.handled_by_name)
  obj["handledAt"] = Json::string(self.handled_at)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct LedgerEntry {
  id : String
  user_id : Int32
  user_name : String
  delta : Int32
  balance_after : Int32
  kind : String
  ref_id : String
  note : String
  created_at : String
  created_at_ms : Int64
}

///|
pub fn LedgerEntry::to_json(self : LedgerEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["userid"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["delta"] = Json::number(self.delta.to_double())
  obj["balanceAfter"] = Json::number(self.balance_after.to_double())
  obj["kind"] = Json::string(self.kind)
  obj["refId"] = Json::string(self.ref_id)
  obj["note"] = Json::string(self.note)
  obj["createdAt"] = Json::string(self.created_at)
  obj["createdAtMs"] = Json::number(self.created_at_ms.to_double())
  Json::object(obj)
}

///|
pub fn json_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_int().to_string()
    _ => fallback
  }
}

///|
pub fn json_raw_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => fallback
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => {
      let trimmed = s.trim().to_owned()
      if trimmed == "" {
        fallback
      } else {
        @string.parse_int(trimmed) catch {
          _ => fallback
        }
      }
    }
    _ => fallback
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let lower = s.trim().to_owned().to_lower()
      lower == "true" || lower == "1" || lower == "yes"
    }
    _ => fallback
  }
}

///|
pub fn pad2(n : Int32) -> String {
  if n < 10 {
    "0\{n}"
  } else {
    n.to_string()
  }
}

///|
/// Format UTC YYYY-MM from a millisecond timestamp (Int64).
pub fn year_month_from_ms(ms : Int64) -> String {
  let dt = @plugin_kit.unix_ms_to_datetime(ms)
  "\{dt.year}-\{pad2(dt.month)}"
}

///|
/// Format UTC YYYY-MM-DD using `@plugin_kit.format_date_utc` (strictly ms Int64).
pub fn date_str_from_ms(ms : Int64) -> String {
  @plugin_kit.format_date_utc(ms)
}

///|
/// Current period start in milliseconds (UTC) for `month`, `quarter`, or `year`.
pub fn period_start_ms(period : String, now_ms : Int64) -> Int64 {
  let dt = @plugin_kit.unix_ms_to_datetime(now_ms)
  match period {
    "year" => @plugin_kit.datetime_to_unix_ms(dt.year, 1, 1)
    "quarter" => {
      let q_start_month : Int32 = ((dt.month - 1) / 3) * 3 + 1
      @plugin_kit.datetime_to_unix_ms(dt.year, q_start_month, 1)
    }
    _ => @plugin_kit.datetime_to_unix_ms(dt.year, dt.month, 1)
  }
}

///|
pub fn sanitize_badge_icon(raw : String) -> String {
  let icon = raw.trim().to_owned().to_lower()
  match icon {
    "heart-handshake"
    | "users"
    | "cpu"
    | "shield-check"
    | "sparkles"
    | "trophy"
    | "flame"
    | "compass"
    | "rocket"
    | "award"
    | "star"
    | "zap"
    | "target"
    | "crown"
    | "gem"
    | "thumbs-up"
    | "heart"
    | "lightbulb" => icon
    _ => "award"
  }
}

///|
pub fn sanitize_reward_icon(raw : String) -> String {
  let icon = raw.trim().to_owned().to_lower()
  match icon {
    "palmtree"
    | "coffee"
    | "keyboard"
    | "utensils"
    | "gift"
    | "book-open"
    | "headphones"
    | "ticket"
    | "shopping-bag"
    | "sparkles"
    | "award"
    | "briefcase"
    | "heart"
    | "clock"
    | "cup-soda"
    | "laptop" => icon
    _ => "gift"
  }
}

///|
pub fn sanitize_badge_color(raw : String) -> String {
  let color = raw.trim().to_owned().to_lower()
  match color {
    "emerald" | "blue" | "violet" | "amber" | "rose" | "teal" | "indigo" | "orange" =>
      color
    _ => "emerald"
  }
}

///|
pub fn sanitize_reaction_type(raw : String) -> String {
  let r = raw.trim().to_owned().to_lower()
  match r {
    "applause" | "salute" | "cheer" => r
    _ => "applause"
  }
}
