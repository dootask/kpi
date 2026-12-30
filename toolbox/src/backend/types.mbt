///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const MAX_RECENT_TOOLS : Int = 12

///|
pub const MAX_SNIPPET_BYTES : Int = 262_144

///|
pub const MAX_PRESET_PAYLOAD_BYTES : Int = 131_072

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  version : String
  admin_user_ids : Array[Int32]
  skip_seed : Bool
  dev_bypass_auth : Bool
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
pub(all) struct UserPreferences {
  user_id : Int32
  favorites : Array[String]
  pinned : Array[String]
  recent : Array[String]
  updated_at : Int64
}

///|
pub fn UserPreferences::to_json(self : UserPreferences) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["favorites"] = Json::array(self.favorites.map(s => Json::string(s)))
  obj["pinned"] = Json::array(self.pinned.map(s => Json::string(s)))
  obj["recent"] = Json::array(self.recent.map(s => Json::string(s)))
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PresetRecord {
  id : String
  tool_id : String
  name : String
  description : String
  payload : Json
  visibility : String // "private" | "team"
  tags : Array[String]
  is_builtin : Bool
  created_by : Int32
  created_by_name : String
  created_by_avatar : String
  created_at : Int64
  updated_at : Int64
}

///|
pub fn PresetRecord::to_json(self : PresetRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["toolId"] = Json::string(self.tool_id)
  obj["name"] = Json::string(self.name)
  obj["description"] = Json::string(self.description)
  obj["payload"] = self.payload
  obj["visibility"] = Json::string(self.visibility)
  obj["tags"] = Json::array(self.tags.map(t => Json::string(t)))
  obj["isBuiltin"] = Json::boolean(self.is_builtin)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdByAvatar"] = Json::string(self.created_by_avatar)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct SnippetRecord {
  id : String
  share_token : String
  title : String
  content : String
  language : String
  tool_id : String
  visibility : String // "team" | "public"
  burn_after_read : Bool
  expires_at : Int64
  view_count : Int32
  created_by : Int32
  created_by_name : String
  created_by_avatar : String
  created_at : Int64
}

///|
pub fn SnippetRecord::to_summary_json(self : SnippetRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["shareToken"] = Json::string(self.share_token)
  obj["title"] = Json::string(self.title)
  obj["language"] = Json::string(self.language)
  obj["toolId"] = Json::string(self.tool_id)
  obj["visibility"] = Json::string(self.visibility)
  obj["burnAfterRead"] = Json::boolean(self.burn_after_read)
  obj["expiresAt"] = Json::number(self.expires_at.to_double())
  obj["viewCount"] = Json::number(self.view_count.to_double())
  obj["contentLength"] = Json::number(self.content.length().to_double())
  // Only include preview snippet for non-burn-after-read items
  if self.burn_after_read {
    obj["preview"] = Json::string("")
  } else {
    let preview = if self.content.length() > 180 {
      self.content[:180].to_owned() + "…"
    } else {
      self.content
    }
    obj["preview"] = Json::string(preview)
  }
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdByAvatar"] = Json::string(self.created_by_avatar)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(obj)
}

///|
pub fn SnippetRecord::to_detail_json(
  self : SnippetRecord,
  include_content~ : Bool = true,
  is_public~ : Bool = false,
) -> Json {
  let obj : Map[String, Json] = Map([])
  if !is_public {
    obj["id"] = Json::string(self.id)
  }
  obj["shareToken"] = Json::string(self.share_token)
  obj["title"] = Json::string(self.title)
  obj["language"] = Json::string(self.language)
  obj["toolId"] = Json::string(self.tool_id)
  obj["visibility"] = Json::string(self.visibility)
  obj["burnAfterRead"] = Json::boolean(self.burn_after_read)
  obj["requiresReveal"] = Json::boolean(self.burn_after_read && !include_content)
  obj["content"] = if include_content {
    Json::string(self.content)
  } else {
    Json::string("")
  }
  obj["contentLength"] = Json::number(self.content.length().to_double())
  obj["expiresAt"] = Json::number(self.expires_at.to_double())
  obj["viewCount"] = Json::number(self.view_count.to_double())
  if !is_public {
    obj["createdBy"] = Json::number(self.created_by.to_double())
    obj["createdByName"] = Json::string(self.created_by_name)
    obj["createdByAvatar"] = Json::string(self.created_by_avatar)
  }
  obj["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ToolUsageStat {
  tool_id : String
  use_count : Int64
  last_used_at : Int64
}

///|
pub fn ToolUsageStat::to_json(self : ToolUsageStat) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["toolId"] = Json::string(self.tool_id)
  obj["useCount"] = Json::number(self.use_count.to_double())
  obj["lastUsedAt"] = Json::number(self.last_used_at.to_double())
  Json::object(obj)
}

///|
pub fn is_valid_tool_id(id : String) -> Bool {
  if id.length() == 0 || id.length() > 64 {
    return false
  }
  for c in id {
    let ok = (c >= 'a' && c <= 'z') ||
      (c >= '0' && c <= '9') ||
      c == '-' ||
      c == '_'
    if !ok {
      return false
    }
  }
  true
}

///|
pub fn json_str(obj : Map[String, Json], key : String, def : String) -> String {
  match obj.get(key) {
    Some(String(s)) => s
    _ => def
  }
}

///|
pub fn json_bool(obj : Map[String, Json], key : String, def : Bool) -> Bool {
  match obj.get(key) {
    Some(True) => true
    Some(False) => false
    _ => def
  }
}

///|
pub fn json_str_array(
  obj : Map[String, Json],
  key : String,
  max_len~ : Int = 64,
) -> Array[String] {
  let out : Array[String] = []
  match obj.get(key) {
    Some(Array(items)) => {
      let seen : Map[String, Bool] = Map([])
      for item in items {
        if out.length() >= max_len {
          break
        }
        match item {
          String(s) => {
            let trimmed = s.trim().to_owned()
            if trimmed != "" && !seen.contains(trimmed) {
              seen[trimmed] = true
              out.push(trimmed)
            }
          }
          _ => ()
        }
      }
    }
    _ => ()
  }
  out
}

///|
pub fn parse_str_array_json(raw : String) -> Array[String] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let out : Array[String] = []
      for item in items {
        match item {
          String(s) => if s != "" { out.push(s) }
          _ => ()
        }
      }
      out
    }
    _ => []
  }
}

///|
pub fn encode_str_array_json(items : Array[String]) -> String {
  Json::array(items.map(s => Json::string(s))).stringify()
}

///|
pub fn expires_in_to_ms(code : String) -> Int64? {
  match code.trim().to_owned().to_lower() {
    "1h" => Some(3_600_000L)
    "24h" | "1d" => Some(86_400_000L)
    "7d" => Some(604_800_000L)
    "30d" => Some(2_592_000_000L)
    _ => None
  }
}
