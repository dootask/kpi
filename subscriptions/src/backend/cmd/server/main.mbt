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
  let app_id = env_or("DOOTASK_APP_ID", "subscriptions")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("SUBSCRIPTIONS_ADMIN_USER_IDS", "")
  let default_alert_dialog_id = env_int(
    "SUBSCRIPTIONS_DEFAULT_ALERT_DIALOG_ID",
    0,
  )
  let skip_seed = env_bool("SUBSCRIPTIONS_SKIP_SEED")
  let version = env_or(
    "SUBSCRIPTIONS_VERSION",
    @subscriptions_server.APP_VERSION,
  )
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("SUBSCRIPTIONS_DB_PATH", "\{data_dir}/subscriptions.db")
  let uploads_dir = strip_trailing_slash(
    env_or("SUBSCRIPTIONS_UPLOADS_DIR", "\{data_dir}/uploads"),
  )
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create UPLOADS_DIR '\{uploads_dir}': \{e}")
      return
    }
  }

  let config : @subscriptions_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    default_alert_dialog_id,
    skip_seed,
    version,
    dev_bypass_auth,
  }

  let app = @subscriptions_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize subscriptions server: \{@plugin_kit.api_fail_message(e)}",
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
    "Subscriptions MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, uploads=\{uploads_dir}, static=\{static_dir})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.refresh_all_user_badges())
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        3_600_000,
        () => {
          let r = app.run_alert_scan()
          if r.alerts_triggered > 0 {
            println(
              "[subscriptions] alert-scan: scanned=\{r.scanned_count}, triggered=\{r.alerts_triggered}, delivered=\{r.delivered_count}",
            )
          }
        },
        label="subscriptions-alert-scan",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
