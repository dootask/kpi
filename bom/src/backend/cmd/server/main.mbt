///|
fn env_or(key : String, default_val : String) -> String {
  match @env.get_env_var(key) {
    Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
    _ => default_val
  }
}

///|
fn env_bool(key : String) -> Bool {
  match @env.get_env_var(key) {
    Some(v) => {
      let lower = v.trim().to_owned().to_lower()
      lower == "true" || lower == "1" || lower == "yes"
    }
    None => false
  }
}

///|
fn strip_trailing_slash(path : String) -> String {
  let mut p = path
  while p.length() > 1 && p[p.length() - 1] == '/' {
    p = p[:p.length() - 1].to_owned()
  }
  p
}

///|
async fn main {
  let port_str = env_or("PORT", "3000")
  let data_dir = strip_trailing_slash(env_or("DATA_DIR", "/app/data"))
  let static_dir = env_or("STATIC_DIR", "/app/public")
  let dootask_server = strip_trailing_slash(
    env_or("DOOTASK_SERVER", "http://nginx"),
  )
  let app_id = env_or("DOOTASK_APP_ID", "bom")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("BOM_ADMIN_USER_IDS", "")
  let engineer_raw = env_or("BOM_ENGINEER_USER_IDS", "")
  let quality_raw = env_or("BOM_QUALITY_USER_IDS", "")
  let mfg_raw = env_or("BOM_MFG_USER_IDS", "")
  let cost_raw = env_or("BOM_COST_USER_IDS", "")
  let skip_seed = env_bool("BOM_SKIP_SEED")
  let version = env_or("BOM_VERSION", @bom_server.APP_VERSION)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("BOM_DB_PATH", "\{data_dir}/bom.db")
  let uploads_dir = strip_trailing_slash(
    env_or("BOM_UPLOADS_DIR", "\{data_dir}/uploads"),
  )
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create UPLOADS_DIR '\{uploads_dir}': \{e}")
      return
    }
  }

  let config : @bom_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    engineer_user_ids: @plugin_kit.parse_admin_ids(engineer_raw),
    quality_user_ids: @plugin_kit.parse_admin_ids(quality_raw),
    mfg_user_ids: @plugin_kit.parse_admin_ids(mfg_raw),
    cost_user_ids: @plugin_kit.parse_admin_ids(cost_raw),
    skip_seed,
    version,
    dev_bypass_auth,
  }

  let app = @bom_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize BOM server: \{@plugin_kit.api_fail_message(e)}",
      )
      return
    }
  }
  defer app.close()

  let bind_addr = "0.0.0.0:\{port_str}"
  let addr = @socket.Addr::parse(bind_addr) catch {
    e => {
      println("Invalid bind address '\{bind_addr}': \{e}")
      return
    }
  }
  let srv = @http.Server(addr, reuse_addr=true) catch {
    e => {
      println("Failed to listen on '\{bind_addr}': \{e}")
      return
    }
  }
  defer srv.close()

  println(
    "BOM MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, uploads=\{uploads_dir}, static=\{static_dir})",
  )

  app.serve(srv)
}
