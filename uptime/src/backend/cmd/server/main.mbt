///|
fn env_or(key : String, default_val : String) -> String {
  match @env.get_env_var(key) {
    Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
    _ => default_val
  }
}

///|
fn env_bool(key : String, default_val : Bool) -> Bool {
  match @env.get_env_var(key) {
    Some(v) => {
      let lower = v.trim().to_owned().to_lower()
      if lower == "true" || lower == "1" || lower == "yes" {
        true
      } else if lower == "false" || lower == "0" || lower == "no" {
        false
      } else {
        default_val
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
  let logos_dir = strip_trailing_slash(
    env_or("UPTIME_LOGOS_DIR", "\{data_dir}/logos"),
  )
  let static_dir = env_or("STATIC_DIR", "/app/public")
  let dootask_server = env_or("DOOTASK_SERVER", "http://nginx")
  let app_id = env_or("DOOTASK_APP_ID", "uptime")
  let app_secret = env_or("APP_SECRET", "")
  let admin_raw = env_or("UPTIME_ADMINS", "")
  let allow_private_net = env_bool("UPTIME_ALLOW_PRIVATE_NET", true)
  let skip_seed = env_bool("UPTIME_SKIP_SEED", false)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH", false)
  let version = env_or("UPTIME_VERSION", @uptime_server.APP_VERSION)

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }
  @fs.mkdir(logos_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create LOGOS_DIR '\{logos_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("UPTIME_DB_PATH", "\{data_dir}/uptime.db")
  let config : @uptime_server.AppConfig = {
    db_path,
    logos_dir,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    allow_private_net,
    skip_seed,
    dev_bypass_auth,
    version,
  }

  let app = @uptime_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize uptime server: \{@plugin_kit.api_fail_message(e)}",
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
    "DooTask Uptime MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, static=\{static_dir}, allowPrivateNet=\{allow_private_net})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        60_000,
        () => {
          let _ = app.run_probe_tick()
        },
        label="uptime-probe-tick",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
