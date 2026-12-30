///|
fn env_or(key : String, default_val : String) -> String {
  match @env.get_env_var(key) {
    Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
    _ => default_val
  }
}

///|
fn env_opt(key : String) -> String? {
  match @env.get_env_var(key) {
    Some(v) if v.trim().to_owned() != "" => Some(v.trim().to_owned())
    _ => None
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
  // Preserve 100% env compatibility: PAYSLIP_DATA_DIR > DATA_DIR > /app/data
  let data_dir = strip_trailing_slash(
    match env_opt("PAYSLIP_DATA_DIR") {
      Some(p) => p
      None => env_or("DATA_DIR", "/app/data")
    },
  )
  let static_dir = env_or("STATIC_DIR", "/app/public")
  let dootask_server = strip_trailing_slash(
    env_or("DOOTASK_SERVER", "http://nginx"),
  )
  let app_id = match env_opt("APP_ID") {
    Some(v) => v
    None => env_or("DOOTASK_APP_ID", "payslip")
  }
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("PAYSLIP_ADMIN_USER_IDS", "")
  let skip_seed = env_bool("PAYSLIP_SKIP_SEED")
  let version = env_or("PAYSLIP_VERSION", @payslip_server.APP_VERSION)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH") ||
    env_or("NODE_ENV", "production") == "development"

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = match env_opt("PAYSLIP_DB_PATH") {
    Some(p) => p
    None => "\{data_dir}/payslip.db"
  }

  let config : @payslip_server.AppConfig = {
    data_dir,
    db_path,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    skip_seed,
    version,
    dev_bypass_auth,
  }

  let app = @payslip_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize payslip server: \{@plugin_kit.api_fail_message(e)}",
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
    "DooTask Payslip MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, static=\{static_dir})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        60_000,
        () => {
          let (due, issued, notified, blocked) = app.run_scheduled_issue()
          if due > 0 {
            println(
              "[payslip] scheduled-issue: due=\{due} issued=\{issued} notified=\{notified} blocked=\{blocked}",
            )
          }
          app.maybe_run_daily_backup()
        },
        label="payslip-scheduler",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
