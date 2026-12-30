///|
/// Opaque handle returned by `setTimeout` (number in browsers, Timeout in Node.js).
#external
priv type JsTimer

///|
extern "js" fn js_set_timeout(cb : () -> Unit, ms : Int32) -> JsTimer =
  #|(cb, ms) => setTimeout(cb, ms)

///|
extern "js" fn js_clear_timeout(timer : JsTimer) -> Unit =
  #|(timer) => clearTimeout(timer)

///|
extern "js" fn js_now_ms() -> Double =
  #|() => Date.now()

///|
extern "js" fn js_create_json_promise(
  setup : ((Result[Json, @protocol.DooTaskError]) -> Unit) -> Unit,
) -> @js_async.Promise[Result[Json, @protocol.DooTaskError]] =
  #|(setup) => new Promise((resolve) => setup(resolve))

///|
extern "js" fn js_create_env_promise(
  setup : ((Result[@protocol.Env, @protocol.DooTaskError]) -> Unit) -> Unit,
) -> @js_async.Promise[Result[@protocol.Env, @protocol.DooTaskError]] =
  #|(setup) => new Promise((resolve) => setup(resolve))

///|
/// Detects the host transport channel available in `window`.
/// Returns `"electron"`, `"app"`, `"frame"`, or `""` when not hosted.
extern "js" fn js_detect_channel() -> String =
  #|() => {
  #|  if (typeof window === "undefined") return "";
  #|  if (window.__dootaskHost) {
  #|    return window.__dootaskHost.channel === "app" ? "app" : "electron";
  #|  }
  #|  if (window.parent && window.parent !== window) {
  #|    return "frame";
  #|  }
  #|  return "";
  #|}

///|
/// Sends a JSON envelope string over `window.__dootaskHost.postMessage`.
extern "js" fn js_inject_send(raw_json : String) -> Unit =
  #|(raw) => {
  #|  if (typeof window !== "undefined" && window.__dootaskHost) {
  #|    window.__dootaskHost.postMessage(raw);
  #|  }
  #|}

///|
/// Registers `window.__dootaskReceive` to forward incoming JSON strings.
extern "js" fn js_inject_listen(on_raw : (String) -> Unit) -> Unit =
  #|(onRaw) => {
  #|  if (typeof window !== "undefined") {
  #|    window.__dootaskReceive = (raw) => {
  #|      if (typeof raw === "string") onRaw(raw);
  #|    };
  #|  }
  #|}

///|
/// Opaque state holder for the `frame` transport (stores locked parent origin).
#external
priv type FrameState

///|
extern "js" fn js_frame_init(on_raw : (String) -> Unit) -> FrameState =
  #|(onRaw) => {
  #|  const state = { origin: "" };
  #|  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  #|    window.addEventListener("message", (event) => {
  #|      if (!event || event.source !== window.parent) return;
  #|      const data = event.data;
  #|      if (!data || typeof data !== "object" || data.dootask !== 2 || typeof data.kind !== "string") {
  #|        return;
  #|      }
  #|      if (!state.origin && data.kind === "welcome") {
  #|        state.origin = typeof event.origin === "string" ? event.origin : "";
  #|      }
  #|      if (event.origin === state.origin) {
  #|        try {
  #|          onRaw(JSON.stringify(data));
  #|        } catch (_) {}
  #|      }
  #|    });
  #|  }
  #|  return state;
  #|}

///|
extern "js" fn js_frame_send(state : FrameState, raw_json : String) -> Unit =
  #|(state, raw) => {
  #|  if (typeof window !== "undefined" && window.parent) {
  #|    try {
  #|      window.parent.postMessage(JSON.parse(raw), state.origin || "*");
  #|    } catch (_) {}
  #|  }
  #|}

///|
/// Installs global Escape-key forwarding to DooTask (`sdk.escape`), matching
/// Protocol v2 Section 4.5.3.
extern "js" fn js_install_escape_forwarder(on_escape : () -> Unit) -> Unit =
  #|(onEscape) => {
  #|  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
  #|    return;
  #|  }
  #|  window.addEventListener("keydown", (event) => {
  #|    if (!event || event.key !== "Escape" || event.repeat || event.isComposing ||
  #|        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
  #|      return;
  #|    }
  #|    const target = event.target;
  #|    if (target && typeof target === "object") {
  #|      if (target.isContentEditable) return;
  #|      if (typeof target.matches === "function" && target.matches("input, textarea, select")) {
  #|        return;
  #|      }
  #|    }
  #|    setTimeout(() => {
  #|      if (!event.defaultPrevented) {
  #|        onEscape();
  #|      }
  #|    }, 0);
  #|  });
  #|}

///|
/// Transport abstraction connecting a `Client` to the DooTask host.
pub(all) struct Transport {
  channel : @protocol.Channel
  hello_timeout_ms : Int32
  send : (@protocol.Envelope) -> Unit
  listen : ((@protocol.Envelope) -> Unit) -> Unit
}

///|
/// Detects and constructs the browser transport (`electron`/`app` inject or `frame`),
/// returning `None` when not running inside a DooTask host.
pub fn detect_transport() -> Transport? {
  match js_detect_channel() {
    "electron" => Some(inject_transport(@protocol.Electron))
    "app" => Some(inject_transport(@protocol.App))
    "frame" => Some(frame_transport())
    _ => None
  }
}

///|
fn inject_transport(channel : @protocol.Channel) -> Transport {
  {
    channel,
    hello_timeout_ms: 10000,
    send: env => js_inject_send(env.to_json_string()),
    listen: on_env => {
      js_inject_listen(raw => {
        try {
          let env = @protocol.Envelope::from_json_string(raw)
          on_env(env)
        } catch {
          _ => ()
        }
      })
    },
  }
}

///|
fn frame_transport() -> Transport {
  let state_ref : Ref[FrameState?] = { val: None, }
  {
    channel: @protocol.Frame,
    hello_timeout_ms: 10000,
    send: env => {
      match state_ref.val {
        Some(st) => js_frame_send(st, env.to_json_string())
        None => ()
      }
    },
    listen: on_env => {
      let st = js_frame_init(raw => {
        try {
          let env = @protocol.Envelope::from_json_string(raw)
          on_env(env)
        } catch {
          _ => ()
        }
      })
      state_ref.val = Some(st)
    },
  }
}
