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
  let app_id = env_or("DOOTASK_APP_ID", "rental")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("RENTAL_ADMIN_USER_IDS", "")
  let custodian_raw = env_or("RENTAL_CUSTODIAN_USER_IDS", "")
  let dispatcher_raw = env_or("RENTAL_DISPATCHER_USER_IDS", "")
  let finance_raw = env_or("RENTAL_FINANCE_USER_IDS", "")
  let auditor_raw = env_or("RENTAL_AUDITOR_USER_IDS", "")
  let skip_seed = env_bool("RENTAL_SKIP_SEED")
  let version = env_or("RENTAL_VERSION", @rental_server.APP_VERSION)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("RENTAL_DB_PATH", "\{data_dir}/rental.db")
  let uploads_dir = strip_trailing_slash(
    env_or("RENTAL_UPLOADS_DIR", "\{data_dir}/uploads"),
  )
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create UPLOADS_DIR '\{uploads_dir}': \{e}")
      return
    }
  }

  let config : @rental_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    custodian_user_ids: @plugin_kit.parse_admin_ids(custodian_raw),
    dispatcher_user_ids: @plugin_kit.parse_admin_ids(dispatcher_raw),
    finance_user_ids: @plugin_kit.parse_admin_ids(finance_raw),
    auditor_user_ids: @plugin_kit.parse_admin_ids(auditor_raw),
    skip_seed,
    version,
    dev_bypass_auth,
  }

  let app = @rental_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize rental server: \{@plugin_kit.api_fail_message(e)}",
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
    "Item Rental MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, uploads=\{uploads_dir}, static=\{static_dir})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.refresh_all_user_badges())
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        60_000,
        () => app.run_background_tick(),
        label="rental-periodic",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
