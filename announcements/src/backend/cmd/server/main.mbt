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
fn env_int(key : String, default_val : Int32) -> Int32 {
  match @env.get_env_var(key) {
    Some(v) => {
      let trimmed = v.trim().to_owned()
      if trimmed == "" {
        default_val
      } else {
        @string.parse_int(trimmed) catch { _ => default_val }
      }
    }
    None => default_val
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
fn parent_dir(path : String) -> String {
  let mut last = -1
  for i in 0..<path.length() {
    if path[i] == '/' {
      last = i
    }
  }
  if last <= 0 {
    "."
  } else {
    path[:last].to_owned()
  }
}

///|
async fn main {
  let port_str = env_or("PORT", "3000")
  let data_dir = strip_trailing_slash(env_or("DATA_DIR", "/app/data"))
  let db_path = env_or("ANNOUNCEMENTS_DB_PATH", "\{data_dir}/announcements.db")
  let uploads_dir = strip_trailing_slash(
    env_or("ANNOUNCEMENTS_UPLOADS_DIR", "\{data_dir}/uploads"),
  )
  let static_dir = env_or("STATIC_DIR", "/app/public")
  let dootask_server = env_or("DOOTASK_SERVER", "http://nginx")
  let app_id = env_or("DOOTASK_APP_ID", "announcements")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("ANNOUNCEMENTS_ADMIN_USER_IDS", "")
  let version = env_or("ANNOUNCEMENTS_VERSION", @announcements_server.APP_VERSION)
  let raw_cooldown = env_int("ANNOUNCEMENTS_NUDGE_COOLDOWN_MINUTES", 30)
  let default_nudge_cooldown_minutes = if raw_cooldown < 1 {
    30
  } else if raw_cooldown > 1440 {
    1440
  } else {
    raw_cooldown
  }
  let skip_seed = env_bool("ANNOUNCEMENTS_SKIP_SEED")
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }
  let db_parent = parent_dir(db_path)
  if db_parent != "." && db_parent != data_dir {
    @fs.mkdir(db_parent, permission=0o755, recursive=true, allow_exist=true) catch {
      _ => ()
    }
  }
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create UPLOADS_DIR '\{uploads_dir}': \{e}")
      return
    }
  }

  let config : @announcements_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    version,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    default_nudge_cooldown_minutes,
    skip_seed,
    dev_bypass_auth,
  }

  let app = @announcements_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize announcements server: \{@plugin_kit.api_fail_message(e)}",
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
    "DooTask Announcements MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, uploads=\{uploads_dir}, static=\{static_dir})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        60_000,
        () => {
          let _ = app.run_schedule_check()
        },
        label="announcements-schedule-check",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
