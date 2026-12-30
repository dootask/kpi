///|
fn env_or(key : String, default_val : String) -> String {
  match @env.get_env_var(key) {
    Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
    _ => default_val
  }
}

///|
fn env_int_or(key : String, default_val : Int32, min_val : Int32) -> Int32 {
  match @env.get_env_var(key) {
    Some(v) => {
      let parsed = @string.parse_int(v.trim().to_owned()) catch {
        _ => return default_val
      }
      if parsed < min_val { default_val } else { parsed }
    }
    None => default_val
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
  let app_id = env_or("DOOTASK_APP_ID", "bi-insights")
  let app_secret = env_or("APP_SECRET", "")
  let version = env_or("BI_VERSION", @bi_insights_server.APP_VERSION)
  let admin_raw = env_or("BI_ADMIN_USER_IDS", "")
  let overload_threshold = env_int_or("BI_OVERLOAD_THRESHOLD", 10, 1)
  let stale_days = env_int_or("BI_STALE_DAYS", 7, 1)
  let sync_interval_minutes = env_int_or("BI_SYNC_INTERVAL_MINUTES", 15, 1)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("BI_DB_PATH", "\{data_dir}/bi-insights.db")
  let config : @bi_insights_server.AppConfig = {
    db_path,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    version,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    overload_threshold,
    stale_days,
    sync_interval_minutes,
    dev_bypass_auth,
  }

  let app = @bi_insights_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize bi-insights server: \{@plugin_kit.api_fail_message(e)}",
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
    "DooTask BI Insights MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, static=\{static_dir}, overload=\{overload_threshold}, stale=\{stale_days}d, sync=\{sync_interval_minutes}m)",
  )

  let sync_interval_ms = sync_interval_minutes * 60_000
  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.sync_risk_badges())
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        sync_interval_ms,
        () => app.run_background_sync(),
        label="bi-insights-sync",
        run_immediately=false,
      )
    })
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        60_000,
        () => {
          let sent = app.run_weekly_report_tick()
          if sent > 0 {
            println(
              "[bi-insights] weekly report scheduler dispatched \{sent} report(s)",
            )
          }
        },
        label="bi-insights-weekly-report",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
