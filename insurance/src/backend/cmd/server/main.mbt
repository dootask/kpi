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
  let app_id = env_or("DOOTASK_APP_ID", "insurance")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("INSURANCE_ADMIN_USER_IDS", "")
  let handler_raw = env_or("INSURANCE_HANDLER_USER_IDS", "")
  let reviewer_raw = env_or("INSURANCE_REVIEWER_USER_IDS", "")
  let finance_raw = env_or("INSURANCE_FINANCE_USER_IDS", "")
  let privacy_raw = env_or("INSURANCE_PRIVACY_USER_IDS", "")
  let skip_seed = env_bool("INSURANCE_SKIP_SEED")
  let version = env_or("INSURANCE_VERSION", @insurance_server.APP_VERSION)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("INSURANCE_DB_PATH", "\{data_dir}/insurance.db")
  let uploads_dir = strip_trailing_slash(
    env_or("INSURANCE_UPLOADS_DIR", "\{data_dir}/uploads"),
  )
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create UPLOADS_DIR '\{uploads_dir}': \{e}")
      return
    }
  }

  let config : @insurance_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    handler_user_ids: @plugin_kit.parse_admin_ids(handler_raw),
    reviewer_user_ids: @plugin_kit.parse_admin_ids(reviewer_raw),
    finance_user_ids: @plugin_kit.parse_admin_ids(finance_raw),
    privacy_user_ids: @plugin_kit.parse_admin_ids(privacy_raw),
    skip_seed,
    version,
    dev_bypass_auth,
  }

  let app = @insurance_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize insurance server: \{@plugin_kit.api_fail_message(e)}",
      )
      return
    }
  }
  defer app.close()

  // Restart-safe overdue deadline scan on boot
  let _ = app.store.scan_overdue_deadlines() catch { _ => 0 }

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
    "Insurance Claims MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, static=\{static_dir})",
  )

  app.serve(srv)
}
