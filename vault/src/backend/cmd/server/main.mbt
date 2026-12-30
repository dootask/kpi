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
  let static_dir = env_or("STATIC_DIR", "/app/public")
  let dootask_server = env_or("DOOTASK_SERVER", "http://nginx")
  let app_id = env_or("DOOTASK_APP_ID", "vault")
  let app_secret = env_or("APP_SECRET", "")
  let master_key_env = env_or("VAULT_MASTER_KEY", "")
  let master_key_file = env_or("VAULT_MASTER_KEY_FILE", "\{data_dir}/.master.key")
  let admin_raw = env_or("VAULT_ADMINS", "")
  let skip_seed = env_bool("VAULT_SKIP_SEED", false)
  let dev_bypass_auth = env_bool("DEV_BYPASS_AUTH", false)
  let version = env_or("VAULT_VERSION", @vault_server.APP_VERSION)

  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => {
      println("Failed to create DATA_DIR '\{data_dir}': \{e}")
      return
    }
  }

  let db_path = env_or("VAULT_DB_PATH", "\{data_dir}/vault.db")
  let config : @vault_server.AppConfig = {
    db_path,
    master_key_env,
    master_key_file,
    static_dir,
    dootask_server,
    app_id,
    app_secret,
    admin_user_ids: @plugin_kit.parse_admin_ids(admin_raw),
    skip_seed,
    dev_bypass_auth,
    version,
  }

  let app = @vault_server.AppState::init(config) catch {
    e => {
      println(
        "Failed to initialize vault server: \{@plugin_kit.api_fail_message(e)}",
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
    "DooTask Vault MoonBit Native server v\{version} listening on \{bind_addr} (db=\{db_path}, static=\{static_dir}, keySource=\{app.crypto.key_source})",
  )

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.refresh_manager_badges())
    // Every 30 minutes, scan expiring & expired credentials (matching 0.1.0 `*/30 * * * *`)
    group.spawn_bg(no_wait=true, () => {
      @plugin_kit.run_periodic(
        1_800_000,
        () => {
          let res = app.run_expiry_scan()
          if res.expiring_alerts > 0 || res.expired_alerts > 0 {
            println(
              "[vault] expiry-scan: scanned=\{res.scanned} expiring=\{res.expiring_alerts} expired=\{res.expired_alerts}",
            )
          }
        },
        label="vault-expiry-scan",
        run_immediately=false,
      )
    })
    app.serve(srv)
  })
}
