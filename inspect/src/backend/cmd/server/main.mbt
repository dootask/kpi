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
    Some(v) => @string.parse_int(v.trim().to_owned()) catch { _ => default_val }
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
  let dootask_server = env_or("DOOTASK_SERVER", "http://nginx")
  let app_id = env_or("DOOTASK_APP_ID", "inspect")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("INSPECT_ADMIN_USER_IDS", "")
  let default_alert_dialog_id = env_int("INSPECT_ALERT_DIALOG_ID", 0)
  let skip_seed = env_bool("INSPECT_SKIP_SEED")
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")
  let version = env_or("INSPECT_VERSION", @inspect_server.APP_VERSION)

  let uploads_dir = "\{data_dir}/uploads"
  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create UPLOADS_DIR '\{uploads_dir}': \{e}")
      return
    }
  }

  let db_path = "\{data_dir}/inspect.db"
  let config : @inspect_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    default_alert_dialog_id,
    skip_seed,
    dev_bypass_auth,
    version,
  }

  let app = @inspect_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize inspect server: \{@plugin_kit.api_fail_message(e)}",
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
    "DooTask Inspect MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, static=\{static_dir})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        300_000,
        () => {
          let _ = app.run_overdue_scan()
        },
        label="inspect-overdue-scan",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
