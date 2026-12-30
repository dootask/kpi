# dootask/tools

Official MoonBit 1.0 SDK for **DooTask MicroApps** (Protocol v2 browser client + native async server client).

**DooTask 微应用**官方 MoonBit 1.0 SDK（包含协议 v2 类型编解码、零依赖浏览器客户端与原生异步服务端客户端）。

## Packages / 包结构

| Package | Targets | Description / 说明 |
| --- | --- | --- |
| `dootask/tools/protocol` | All targets (`native`, `js`, `wasm`, `wasm-gc`) | Pure MoonBit Protocol v2 types, `DooTaskError` (8 codes), `Envelope` & JSON codecs / 纯 MoonBit 协议 v2 类型、8 类错误码与消息信封编解码 |
| `dootask/tools/client` | `js` | Zero-npm-dependency browser client implementing `hello`/`welcome`, `call`/`result`, `event`/`reply`, `callback`/`callback_result` over `frame` (`postMessage`) and `electron`/`app` (`window.__dootaskHost`) / 零 npm 依赖浏览器端 SDK |
| `dootask/tools/server` | `native` | Native async `DooTaskClient` built on `moonbitlang/async/http` with Bearer/legacy auth, TTL user cache, `normalize_avatar`, badges, service tokens, and message cards / 原生异步服务端客户端 |

## Installation / 安装

Add `dootask/tools` in `moon.mod`:

```moonbit
import {
  "dootask/tools@0.1.0",
}
```

## Quick Start / 快速上手

### 1. Protocol v2 Types (`dootask/tools/protocol`)

```moonbit
let env : @protocol.Env = {
  channel: @protocol.Frame,
  platform: @protocol.Web,
  presentation: Some(@protocol.Window),
  mobile: false,
  protocol: @protocol.PROTOCOL_VERSION,
}
let hello = @protocol.Envelope::hello()
let wire = hello.to_json_string()
let parsed = @protocol.Envelope::from_json_string(wire)
```

### 2. Browser MicroApp Client (`dootask/tools/client`, JS target)

```moonbit
let env = @client.ready()
let theme = @client.get_theme()
let token = @client.get_app_token() // Auto-renews when < 10 min left
let user = @client.get_user_info()

let off_theme = @client.on_theme_change(next_theme => { ... })
let off_back = @client.on_native_back(source => { ... }, indicator=true)
let off_close = @client.on_before_close(() => @protocol.Confirm("Unsaved changes"))

let picked = @client.select_users(
  options=@protocol.SelectUsersOptions::new(max=5),
  before_submit=ids => !ids.users.is_empty(),
)
@client.toast_success("Saved")
```

### 3. Native Server Client (`dootask/tools/server`, Native target)

```moonbit
let client = @server.DooTaskClient::new(
  token, // `dta_` / `dtp_` / `dts_` -> Authorization: Bearer; legacy -> Token
  server="http://nginx",
  appid="my-app",
  secret="my-secret",
  version="1.11.0",
)

let me = client.get_user_info() // Cached (10m TTL) with normalized `userimg`
let users = client.get_users_basic([1, 2, 3])
let _ = client.send_text_message(dialog_id, "Hello **DooTask**!")
let _ = client.set_app_badge(me.userid, count=3, dot=true, menu_key="inbox")
let svc = client.get_service_token() // POST /api/apps/service_token -> dts_...
```

## Authentication & Error Mapping (`server/`) / 鉴权与错误映射

- **Auth Header**: Tokens prefixed with `dta_` (app token), `dtp_` (personal access token), or `dts_` (background service token) automatically use `Authorization: Bearer <token>`. Legacy user/bot tokens fall back to `Token: <token>`.
- **`normalize_avatar`**: Strips `{{RemoteURL}}`, the configured `server` origin, and internal `http(s)://(nginx|localhost|127.0.0.1)(:<port>)` prefixes while leaving public external URLs untouched.
- **`ClientError`**:
  - Non-2xx HTTP status -> `HttpError(status, reason, raw_body)`
  - `ret == -4030` -> `PermissionDenied(msg, data~)`
  - `ret == -1` -> `Unauthorized(msg)`
  - Other `ret != 1` -> `ApiError(ret, msg, data~)`
  - Malformed JSON -> `DecodeError(msg)`
  - Timeout / transport failure -> `NetworkError(msg)`
  - Missing `appid` / `secret` -> `InvalidConfig(msg)`

## Development & Verification / 开发与验证

```bash
moon info && moon fmt
moon test --target native
moon test --target js
moon build --target native --release
moon build --target js --release
```

## License

MIT
