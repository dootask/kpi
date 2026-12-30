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
fn normalize_scale(raw : String) -> String {
  let s = raw.trim().to_owned().to_lower()
  if s == "day" || s == "week" || s == "month" || s == "quarter" {
    s
  } else {
    "week"
  }
}

///|
async fn main {
  let port_str = env_or("PORT", "3000")
  let data_dir = strip_trailing_slash(env_or("DATA_DIR", "/app/data"))
  let static_dir = env_or("STATIC_DIR", "/app/public")
  let dootask_server = strip_trailing_slash(
    env_or("DOOTASK_SERVER", "http://nginx"),
  )
  let app_id = env_or("DOOTASK_APP_ID", "gantt")
  let app_secret = env_or("APP_SECRET", "")
  let version = env_or("GANTT_VERSION", @gantt_server.APP_VERSION)
  let admin_raw = env_or("GANTT_ADMIN_USER_IDS", "")
  let default_scale = normalize_scale(env_or("GANTT_DEFAULT_SCALE", "week"))
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH")

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("GANTT_DB_PATH", "\{data_dir}/gantt.db")
  let config : @gantt_server.AppConfig = {
    db_path,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    version,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    default_scale,
    dev_bypass_auth,
  }

  let app = @gantt_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize gantt server: \{@plugin_kit.api_fail_message(e)}",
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
    "DooTask Project Gantt MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, static=\{static_dir}, scale=\{default_scale})",
  )

  app.serve(srv)
}
