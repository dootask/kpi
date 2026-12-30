///|
priv struct MockHost {
  sent : Array[@protocol.Envelope]
  mut deliver : ((@protocol.Envelope) -> Unit)?
  transport : @client.Transport
}

///|
fn MockHost::new(
  channel~ : @protocol.Channel = @protocol.Frame,
  on_send? : (MockHost, @protocol.Envelope) -> Unit,
) -> MockHost {
  let host_ref : Ref[MockHost?] = { val: None, }
  let sent : Array[@protocol.Envelope] = []
  let transport : @client.Transport = {
    channel,
    hello_timeout_ms: 500,
    send: env => {
      sent.push(env)
      match (host_ref.val, on_send) {
        (Some(h), Some(cb)) => cb(h, env)
        _ => ()
      }
    },
    listen: cb => if host_ref.val is Some(h) { h.deliver = Some(cb) },
  }
  let host : MockHost = { sent, deliver: None, transport, }
  host_ref.val = Some(host)
  host
}

///|
fn MockHost::emit(self : MockHost, env : @protocol.Envelope) -> Unit {
  if self.deliver is Some(cb) {
    cb(env)
  }
}

///|
fn make_welcome(
  channel~ : @protocol.Channel = @protocol.Frame,
  protocol~ : Int32 = 2,
  token~ : String = "dta_initial",
  token_expired_at~ : Int64 = 9_999_999_999_999L,
) -> @protocol.Envelope {
  let env : @protocol.Env = {
    channel,
    platform: @protocol.Web,
    presentation: Some(@protocol.Window),
    mobile: false,
    protocol,
  }
  let state : Map[String, Json] = Map([])
  state["theme"] = Json::string("dark")
  state["language"] = Json::string("zh")
  state["safe_area"] = { "top": 44, "bottom": 34 }
  state["capsule"] = { "top": 9, "right": 9, "width": 88, "height": 32 }
  state["system"] = {
    "version": "1.11.0",
    "title": "DooTask",
    "baseUrl": "https://dt.local",
  }
  @protocol.Envelope::welcome(
    env,
    protocol~,
    appid="okr",
    key="main",
    token~,
    token_expired_at~,
    state~,
    capabilities=["getUserInfo", "selectUsers", "close"],
  )
}

///|
async test "not hosted returns false and ready raises Unsupported" {
  let c = @client.Client::with_transport(None)
  assert_eq(c.is_hosted(), false)
  let mut got_unsupported = false
  try {
    let _ = c.ready()
  } catch {
    @protocol.Unsupported(_) => got_unsupported = true
    _ => ()
  }
  assert_true(got_unsupported)
}

///|
async test "handshake, env, state getters and event listeners" {
  let host = MockHost::new(on_send=(h, env) => {
    if env.kind == @protocol.Hello {
      h.emit(make_welcome())
    }
  })
  let c = @client.Client::with_transport(Some(host.transport))
  assert_eq(c.is_hosted(), true)
  let env = c.get_env()
  assert_eq(env.channel, @protocol.Frame)
  assert_eq(env.presentation, Some(@protocol.Window))
  assert_eq(c.get_theme(), @protocol.Dark)
  assert_eq(c.get_language(), "zh")
  assert_eq(c.get_safe_area(), { top: 44.0, bottom: 34.0, })
  assert_eq(c.get_capsule_rect(), {
    top: 9.0,
    right: 9.0,
    width: 88.0,
    height: 32.0,
  })
  assert_eq(c.is_supported("selectUsers"), true)
  assert_eq(c.is_supported("unknownMethod"), false)

  let themes : Array[@protocol.Theme] = []
  let off_theme = c.on_theme_change(t => themes.push(t))
  let langs : Array[String] = []
  let off_lang = c.on_language_change(l => langs.push(l))
  let areas : Array[@protocol.SafeArea] = []
  let off_area = c.on_safe_area_change(a => areas.push(a))
  let capsules : Array[@protocol.CapsuleRect] = []
  let off_cap = c.on_capsule_change(r => capsules.push(r))

  host.emit(@protocol.Envelope::event(name="theme", data=Json::string("light")))
  host.emit(@protocol.Envelope::event(name="language", data=Json::string("en")))
  host.emit(
    @protocol.Envelope::event(name="safe_area", data={ "top": 0, "bottom": 20 }),
  )
  host.emit(
    @protocol.Envelope::event(name="capsule", data={
      "top": 12,
      "right": 16,
      "width": 90,
      "height": 34,
    }),
  )

  assert_eq(themes, [@protocol.Light])
  assert_eq(langs, ["en"])
  assert_eq(areas, [{ top: 0.0, bottom: 20.0, }])
  assert_eq(capsules, [{ top: 12.0, right: 16.0, width: 90.0, height: 34.0, }])
  // Local state cache is also updated by events
  assert_eq(c.get_theme(), @protocol.Light)
  assert_eq(c.get_language(), "en")

  off_theme()
  off_lang()
  off_area()
  off_cap()
  host.emit(@protocol.Envelope::event(name="theme", data=Json::string("dark")))
  assert_eq(themes.length(), 1)
}

///|
async test "version mismatch raises VersionMismatch" {
  let host = MockHost::new(on_send=(h, env) => {
    if env.kind == @protocol.Hello {
      h.emit(make_welcome(protocol=1))
    }
  })
  let c = @client.Client::with_transport(Some(host.transport))
  let mut matched = false
  try {
    let _ = c.ready()
  } catch {
    @protocol.VersionMismatch(_) => matched = true
    _ => ()
  }
  assert_true(matched)
}

///|
async test "RPC calls, token auto-renewal, callbacks, and error mapping" {
  let mut renew_count = 0
  let mut callback_result_seen = false
  let host = MockHost::new(on_send=(h, env) => {
    match env.kind {
      @protocol.Hello =>
        // Expired token triggers automatic renewal on get_app_token()
        h.emit(make_welcome(token="dta_old", token_expired_at=1000L))
      @protocol.Call => {
        let id = env.get_string("id").unwrap_or("")
        let meth = env.get_string("method").unwrap_or("")
        match meth {
          "getAppToken" => {
            renew_count += 1
            h.emit(
              @protocol.Envelope::result_ok(id~, value={
                "token": "dta_renewed",
                "expired_at": 9_999_999_999_999.0,
              }),
            )
          }
          "getUserInfo" =>
            h.emit(
              @protocol.Envelope::result_ok(id~, value={
                "userid": 42,
                "nickname": "Moon",
                "email": "moon@dootask.com",
                "userimg": "/avatar.png",
                "identity": ["admin"],
                "department": [1],
                "profession": "Dev",
                "tel": "",
                "bot": false,
                "created_at": "2026-01-01",
              }),
            )
          "fetchUsers" =>
            h.emit(
              @protocol.Envelope::result_ok(id~, value=[
                {
                  "userid": 7,
                  "nickname": "Bob",
                  "email": "bob@dootask.com",
                  "userimg": "/bob.png",
                  "department": [2],
                  "profession": "PM",
                  "bot": false,
                  "online": true,
                  "line_at": "2026-12-25",
                },
              ]),
            )
          "request" =>
            h.emit(
              @protocol.Envelope::result_err(
                id~,
                error=@protocol.PermissionDenied(
                  "no permission",
                  data=Some({ "path": "project/lists" }),
                ),
              ),
            )
          "dialog.confirm" =>
            h.emit(
              @protocol.Envelope::result_ok(id~, value=Json::boolean(true)),
            )
          "selectUsers" => {
            // Invoke beforeSubmit callback before resolving selectUsers
            let args = match env.get_field("args") {
              Some(Array(a)) => a
              _ => []
            }
            match args.get(0) {
              Some(Object(opts)) =>
                if opts.get("beforeSubmit") is Some(Object(fn_obj)) {
                  if fn_obj.get("__fn") is Some(String(fn_id)) {
                    h.emit(
                      @protocol.Envelope::callback(fn_id~, id="cb_1", args=[
                        { "users": [1, 2], "groups": [] },
                      ]),
                    )
                  }
                }
              _ => ()
            }
            h.emit(
              @protocol.Envelope::result_ok(id~, value={
                "users": [1, 2],
                "groups": [10],
              }),
            )
          }
          _ => h.emit(@protocol.Envelope::result_ok(id~, value=Json::null()))
        }
      }
      @protocol.CallbackResult =>
        if env.get_string("id") == Some("cb_1") &&
          env.get_field("value") == Some(Json::boolean(true)) {
          callback_result_seen = true
        }
      _ => ()
    }
  })
  let c = @client.Client::with_transport(Some(host.transport))

  assert_eq(c.get_app_token(), "dta_renewed")
  assert_eq(c.get_app_token(), "dta_renewed")
  assert_eq(renew_count, 1)

  let user = c.get_user_info()
  assert_eq(user.userid, 42)
  assert_eq(user.nickname, "Moon")

  let basics = c.fetch_users([7])
  assert_eq(basics.length(), 1)
  assert_eq(basics[0].online, true)

  let mut perm_denied = false
  try {
    let _ = c.request("project/lists")
  } catch {
    @protocol.PermissionDenied(_, ..) => perm_denied = true
    _ => ()
  }
  assert_true(perm_denied)

  c.toast_success("saved")
  c.toast_error("oops")
  c.toast_warning("careful")
  c.toast_info("fyi")
  assert_eq(c.dialog_confirm(@protocol.DialogOptions::new("Sure?")), true)

  let mut cb_called = false
  let picked = c.select_users(
    options=@protocol.SelectUsersOptions::new(max=3),
    before_submit=ids => {
      cb_called = ids.users == [1, 2]
      true
    },
  )
  assert_true(cb_called)
  assert_true(callback_result_seen)
  assert_eq(picked, { users: [1, 2], groups: [10], })

  c.open_task(10)
  c.add_task(params=@protocol.AddTaskParams::new(project_id=3, name="Demo"))
  c.open_dialog(20)
  c.open_user_card(30)
  c.close()
}

///|
async test "on_native_back LIFO and on_before_close event reply" {
  let host = MockHost::new(on_send=(h, env) => {
    if env.kind == @protocol.Hello {
      h.emit(make_welcome())
    }
  })
  let c = @client.Client::with_transport(Some(host.transport))
  let _ = c.ready()

  let log : Array[String] = []
  let off1 = c.on_native_back(
    src => log.push("h1:\{src == @protocol.Escape}"),
    indicator=true,
  )
  let off2 = c.on_native_back(
    src => log.push("h2:\{src == @protocol.Escape}"),
    indicator=false,
  )

  host.emit(
    @protocol.Envelope::event(name="native_back", data={ "source": "escape" }),
  )
  assert_eq(log, ["h2:true"])

  off2()
  host.emit(
    @protocol.Envelope::event(name="native_back", data={ "source": "back" }),
  )
  assert_eq(log, ["h2:true", "h1:false"])
  off1()

  let off_close = c.on_before_close(() => @protocol.Confirm("Unsaved draft"))
  host.emit(
    @protocol.Envelope::event(
      name="before_close",
      data=Json::null(),
      id="ev_99",
    ),
  )
  // Find the reply envelope sent back to host
  let mut found_reply = false
  for msg in host.sent {
    if msg.kind == @protocol.Reply &&
      msg.get_string("id") == Some("ev_99") &&
      msg.get_field("value") == Some(Json::string("Unsaved draft")) {
      found_reply = true
    }
  }
  assert_true(found_reply)
  off_close()
}

///|
extern "js" fn js_install_mock_inject_host() -> Unit =
  #|() => {
  #|  globalThis.window = {
  #|    __dootaskHost: {
  #|      channel: "electron",
  #|      postMessage(raw) {
  #|        const msg = JSON.parse(raw);
  #|        if (msg.kind === "hello" && typeof globalThis.window.__dootaskReceive === "function") {
  #|          globalThis.window.__dootaskReceive(JSON.stringify({
  #|            dootask: 2,
  #|            kind: "welcome",
  #|            protocol: 2,
  #|            appid: "demo",
  #|            key: "home",
  #|            token: "dta_electron_tok",
  #|            token_expired_at: 9999999999999,
  #|            env: { channel: "electron", platform: "electron", presentation: "window", mobile: false, protocol: 2 },
  #|            state: { theme: "light", language: "en" },
  #|            capabilities: ["close"],
  #|          }));
  #|        }
  #|      },
  #|    },
  #|  };
  #|}

///|
extern "js" fn js_clear_mock_window() -> Unit =
  #|() => {
  #|  delete globalThis.window;
  #|}

///|
extern "js" fn js_install_mock_frame_host() -> Unit =
  #|() => {
  #|  const listeners = [];
  #|  const parentWin = {
  #|    postMessage(msg, targetOrigin) {
  #|      if (msg && msg.kind === "hello") {
  #|        // First send a spoofed message from wrong source (must be ignored)
  #|        for (const fn of listeners) {
  #|          fn({ source: {}, origin: "https://evil.test", data: { dootask: 2, kind: "welcome", protocol: 2 } });
  #|        }
  #|        // Then send valid welcome from parent window
  #|        for (const fn of listeners) {
  #|          fn({
  #|            source: parentWin,
  #|            origin: "https://dootask.example.com",
  #|            data: {
  #|              dootask: 2,
  #|              kind: "welcome",
  #|              protocol: 2,
  #|              appid: "okr",
  #|              key: "list",
  #|              token: "dta_frame_tok",
  #|              token_expired_at: 9999999999999,
  #|              env: { channel: "frame", platform: "web", presentation: "page", mobile: false, protocol: 2 },
  #|              state: { theme: "dark", language: "zh" },
  #|              capabilities: ["getUserInfo"],
  #|            },
  #|          });
  #|        }
  #|      } else if (msg && msg.kind === "call" && msg.method === "close") {
  #|        // Verify locked target origin is used after welcome
  #|        if (targetOrigin === "https://dootask.example.com") {
  #|          for (const fn of listeners) {
  #|            fn({
  #|              source: parentWin,
  #|              origin: "https://dootask.example.com",
  #|              data: { dootask: 2, kind: "result", id: msg.id, value: null },
  #|            });
  #|          }
  #|        }
  #|      }
  #|    },
  #|  };
  #|  globalThis.window = {
  #|    parent: parentWin,
  #|    addEventListener(type, fn) {
  #|      if (type === "message") listeners.push(fn);
  #|    },
  #|  };
  #|}

///|
async test "browser transports: electron inject and frame postMessage" {
  // 1. Electron / App injected transport via window.__dootaskHost
  js_install_mock_inject_host()
  @client.reset_default_client()
  let env_electron = @client.ready()
  assert_eq(env_electron.channel, @protocol.Electron)
  assert_eq(env_electron.platform, @protocol.Electron)
  assert_eq(@client.get_app_token(), "dta_electron_tok")
  assert_eq(@client.get_theme(), @protocol.Light)
  @client.reset_default_client()
  js_clear_mock_window()

  // 2. Frame transport via window.parent.postMessage + origin locking
  js_install_mock_frame_host()
  @client.reset_default_client()
  let env_frame = @client.ready()
  assert_eq(env_frame.channel, @protocol.Frame)
  assert_eq(env_frame.presentation, Some(@protocol.Page))
  assert_eq(@client.get_app_token(), "dta_frame_tok")
  assert_eq(@client.get_theme(), @protocol.Dark)
  assert_eq(@client.default_client().appid(), "okr")
  assert_eq(@client.default_client().menu_key(), "list")
  @client.close()
  @client.reset_default_client()
  js_clear_mock_window()
}
