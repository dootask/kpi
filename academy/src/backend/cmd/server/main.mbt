///|
fn env_or(key : String, default_val : String) -> String {
  match @env.get_env_var(key) {
    Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
    _ => default_val
  }
}

///|
fn env_bool_any(keys : Array[String]) -> Bool {
  for key in keys {
    match @env.get_env_var(key) {
      Some(v) => {
        let lower = v.trim().to_owned().to_lower()
        if lower == "true" || lower == "1" || lower == "yes" {
          return true
        }
      }
      None => ()
    }
  }
  false
}

///|
fn env_first(keys : Array[String], default_val : String) -> String {
  for key in keys {
    match @env.get_env_var(key) {
      Some(v) if v.trim().to_owned() != "" => return v.trim().to_owned()
      _ => ()
    }
  }
  default_val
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
  let app_id = env_or("DOOTASK_APP_ID", "academy")
  let app_secret = env_or("APP_SECRET", "")
  let version = env_first(["ACADEMY_VERSION"], @academy_server.APP_VERSION)
  let admin_raw = env_first(["ACADEMY_ADMIN_USER_IDS", "ACADEMY_ADMINS"], "")
  let skip_seed = env_bool_any(["ACADEMY_SKIP_SEED"])
  let dev_bypass_auth = env_bool_any(["DEV_BYPASS_AUTH"])

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }
  let uploads_dir = "\{data_dir}/uploads"
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create uploads dir '\{uploads_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("ACADEMY_DB_PATH", "\{data_dir}/academy.db")
  let config : @academy_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    version,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    skip_seed,
    dev_bypass_auth,
  }

  let app = @academy_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize academy server: \{@plugin_kit.api_fail_message(e)}",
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
    "DooTask Academy MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, static=\{static_dir})",
  )

  app.serve(srv)
}
