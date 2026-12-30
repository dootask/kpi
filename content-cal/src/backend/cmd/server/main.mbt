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
      let s = v.trim().to_owned()
      if s == "" {
        default_val
      } else {
        @string.parse_int(s) catch {
          _ => default_val
        }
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
async fn main {
  let port_str = env_or("PORT", "3000")
  let data_dir = strip_trailing_slash(env_or("DATA_DIR", "/app/data"))
  let static_dir = env_or("STATIC_DIR", "/app/public")
  let dootask_server = strip_trailing_slash(
    env_or("DOOTASK_SERVER", "http://nginx"),
  )
  let app_id = env_or("DOOTASK_APP_ID", "content-cal")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("CONTENT_CAL_ADMIN_USER_IDS", "")
  let remind_interval_min = env_int("CONTENT_CAL_REMIND_INTERVAL_MIN", 30)
  let skip_seed = env_bool("CONTENT_CAL_SKIP_SEED")
  let version = env_or("CONTENT_CAL_VERSION", @content_cal_server.APP_VERSION)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("CONTENT_CAL_DB_PATH", "\{data_dir}/content-cal.db")
  let uploads_dir = strip_trailing_slash(
    env_or("CONTENT_CAL_UPLOADS_DIR", "\{data_dir}/uploads"),
  )
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create UPLOADS_DIR '\{uploads_dir}': \{e}")
      return
    }
  }

  let interval_ms = if remind_interval_min < 1 {
    60_000
  } else if remind_interval_min > 1440 {
    86_400_000
  } else {
    remind_interval_min * 60_000
  }

  let config : @content_cal_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    remind_interval_ms: interval_ms,
    skip_seed,
    version,
    dev_bypass_auth,
  }

  let app = @content_cal_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize content-cal server: \{@plugin_kit.api_fail_message(e)}",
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
    "Content Cal MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, uploads=\{uploads_dir}, static=\{static_dir})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        config.remind_interval_ms,
        () => {
          let r = app.run_overdue_scan()
          if r.reminded_count > 0 {
            println(
              "[content-cal] overdue-scan: overdue=\{r.overdue_count}, reminded=\{r.reminded_count}, delivered=\{r.delivered_count}",
            )
          }
        },
        label="content-cal-overdue-scan",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
