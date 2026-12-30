///|
fn env_or(key : String, default_val : String) -> String {
  match @env.get_env_var(key) {
    Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
    _ => default_val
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
        @string.parse_int(s) catch { _ => default_val }
      }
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
  let app_id = env_or("DOOTASK_APP_ID", "mailroom")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("MAILROOM_ADMIN_USER_IDS", "")
  let supervisor_raw = env_or("MAILROOM_SUPERVISOR_USER_IDS", "")
  let default_timezone = env_or("MAILROOM_DEFAULT_TIMEZONE", "Asia/Shanghai")
  let photo_retention_days = env_int("MAILROOM_PHOTO_RETENTION_DAYS", 7)
  let skip_seed = env_bool("MAILROOM_SKIP_SEED")
  let version = env_or("MAILROOM_VERSION", @mailroom_server.APP_VERSION)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }
  let upload_dir = "\{data_dir}/uploads"
  @fs.mkdir(upload_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create UPLOAD_DIR '\{upload_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("MAILROOM_DB_PATH", "\{data_dir}/mailroom.db")
  let config : @mailroom_server.AppConfig = {
    db_path,
    upload_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    supervisor_user_ids: @plugin_kit.parse_admin_ids(supervisor_raw),
    default_timezone,
    photo_retention_days: if photo_retention_days > 0 {
      photo_retention_days
    } else {
      7
    },
    skip_seed,
    version,
    dev_bypass_auth,
  }

  let app = @mailroom_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize mailroom server: \{@plugin_kit.api_fail_message(e)}",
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
    "Mailroom MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, uploads=\{upload_dir}, static=\{static_dir})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        1_800_000,
        () => {
          let r = app.run_maintenance_sweep()
          if r.reminders_sent > 0 || r.photos_cleaned > 0 {
            println(
              "[mailroom] sweep: reminders_sent=\{r.reminders_sent}, photos_cleaned=\{r.photos_cleaned}",
            )
          }
        },
        label="mailroom-maintenance-sweep",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
