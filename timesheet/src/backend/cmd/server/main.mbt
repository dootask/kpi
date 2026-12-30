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
fn env_weekly_capacity() -> Double {
  match env_opt("TIMESHEET_WEEKLY_CAPACITY") {
    Some(raw) => {
      let parsed = @string.parse_double(raw) catch { _ => 40.0 }
      if parsed <= 0.0 || parsed > 168.0 {
        40.0
      } else {
        (parsed * 10.0 + 0.5).to_int().to_double() / 10.0
      }
    }
    None => 40.0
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
fn parent_dir(path : String) -> String? {
  let mut last_slash = -1
  for i in 0..<path.length() {
    if path[i] == '/' {
      last_slash = i
    }
  }
  if last_slash > 0 {
    Some(path[:last_slash].to_owned())
  } else {
    None
  }
}

///|
async fn main {
  let port_str = env_or("PORT", "3000")
  let data_dir = strip_trailing_slash(env_or("DATA_DIR", "/app/data"))
  let db_path = match env_opt("TIMESHEET_DB_PATH") {
    Some(p) => p
    None => "\{data_dir}/timesheet.db"
  }
  let static_dir = env_or("STATIC_DIR", "/app/public")
  let dootask_server = env_or("DOOTASK_SERVER", "http://nginx")
  let app_id = env_or("DOOTASK_APP_ID", "timesheet")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("TIMESHEET_ADMIN_USER_IDS", "")
  let weekly_capacity = env_weekly_capacity()
  let skip_seed = env_bool("TIMESHEET_SKIP_SEED")
  let version = env_or("TIMESHEET_VERSION", @timesheet_server.APP_VERSION)
  let timezone = env_or(
    "TZ",
    env_or("TIMEZONE", @timesheet_server.DEFAULT_TIMEZONE),
  )
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  if db_path != ":memory:" {
    let dir_to_make = parent_dir(db_path).unwrap_or(data_dir)
    @fs.mkdir(dir_to_make, permission=0o755, recursive=true, allow_exist=true) catch {
      e => {
        println("Failed to create data directory '\{dir_to_make}': \{e}")
        return
      }
    }
  }

  let config : @timesheet_server.AppConfig = {
    db_path,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    weekly_capacity,
    skip_seed,
    version,
    timezone,
    dev_bypass_auth,
  }

  let app = @timesheet_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize timesheet server: \{@plugin_kit.api_fail_message(e)}",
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
    "DooTask Timesheet MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, static=\{static_dir}, cap=\{weekly_capacity}h, tz=\{timezone})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        60_000,
        () => {
          let _ = app.run_reminder_check()
        },
        label="timesheet-reminder-check",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
