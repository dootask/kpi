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
  let app_id = env_or("DOOTASK_APP_ID", "samples")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("SAMPLES_ADMIN_USER_IDS", "")
  let sales_raw = env_or("SAMPLES_SALES_USER_IDS", "")
  let engineer_raw = env_or("SAMPLES_ENGINEER_USER_IDS", "")
  let custodian_raw = env_or("SAMPLES_CUSTODIAN_USER_IDS", "")
  let approver_raw = env_or("SAMPLES_APPROVER_USER_IDS", "")
  let address_viewer_raw = env_or("SAMPLES_ADDRESS_VIEWER_IDS", "")
  let skip_seed = env_bool("SAMPLES_SKIP_SEED")
  let version = env_or("SAMPLES_VERSION", @samples_server.APP_VERSION)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")
  let frame_ancestors = env_or(
    "SAMPLES_FRAME_ANCESTORS",
    "'self' https://2222--main--apang--kuaifan.coder.dootask.com",
  )

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("SAMPLES_DB_PATH", "\{data_dir}/samples.db")
  let uploads_dir = strip_trailing_slash(
    env_or("SAMPLES_UPLOADS_DIR", "\{data_dir}/uploads"),
  )
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create UPLOADS_DIR '\{uploads_dir}': \{e}")
      return
    }
  }

  let config : @samples_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    sales_user_ids: @plugin_kit.parse_admin_ids(sales_raw),
    engineer_user_ids: @plugin_kit.parse_admin_ids(engineer_raw),
    custodian_user_ids: @plugin_kit.parse_admin_ids(custodian_raw),
    approver_user_ids: @plugin_kit.parse_admin_ids(approver_raw),
    address_viewer_ids: @plugin_kit.parse_admin_ids(address_viewer_raw),
    skip_seed,
    version,
    dev_bypass_auth,
    frame_ancestors,
  }

  let app = @samples_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize samples server: \{@plugin_kit.api_fail_message(e)}",
      )
      return
    }
  }
  defer app.close()

  // Run idempotent overdue loan reminder sweep on startup (SA-07)
  let _ = app.store.sweep_overdue_loans() catch { _ => 0 }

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
    "Samples MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, static=\{static_dir})",
  )

  app.serve(srv)
}
