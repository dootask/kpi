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
  let app_id = env_or("DOOTASK_APP_ID", "access-review")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("AR_ADMIN_USER_IDS", "")
  let reviewer_raw = env_or("AR_REVIEWER_USER_IDS", "")
  let executor_raw = env_or("AR_EXECUTOR_USER_IDS", "")
  let verifier_raw = env_or("AR_VERIFIER_USER_IDS", "")
  let auditor_raw = env_or("AR_AUDITOR_USER_IDS", "")
  let skip_seed = env_bool("AR_SKIP_SEED")
  let version = env_or("AR_VERSION", @access_review_server.APP_VERSION)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("AR_DB_PATH", "\{data_dir}/access-review.db")
  let uploads_dir = strip_trailing_slash(
    env_or("AR_UPLOADS_DIR", "\{data_dir}/uploads"),
  )
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create UPLOADS_DIR '\{uploads_dir}': \{e}")
      return
    }
  }

  let config : @access_review_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    reviewer_user_ids: @plugin_kit.parse_admin_ids(reviewer_raw),
    executor_user_ids: @plugin_kit.parse_admin_ids(executor_raw),
    verifier_user_ids: @plugin_kit.parse_admin_ids(verifier_raw),
    auditor_user_ids: @plugin_kit.parse_admin_ids(auditor_raw),
    skip_seed,
    version,
    dev_bypass_auth,
  }

  let app = @access_review_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize access-review server: \{@plugin_kit.api_fail_message(e)}",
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
    "Access Review MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, uploads=\{uploads_dir}, static=\{static_dir})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.run_startup_sweep())
    group.spawn_bg(no_wait=true, () => app.refresh_all_user_badges())
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        60_000,
        () => app.run_background_tick(),
        label="access-review-periodic",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
