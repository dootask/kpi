///|
test "DooTaskError all 8 codes roundtrip" {
  let detail : Json = { "path": "project/lists", "ret": -4030 }
  let cases : Array[(@protocol.DooTaskError, String)] = [
    (@protocol.Unsupported("not in host"), "unsupported"),
    (@protocol.Cancelled("user cancelled"), "cancelled"),
    (
      @protocol.PermissionDenied("missing scope", data=Some(detail)),
      "permission_denied",
    ),
    (@protocol.ApiError("server fail", data=Some(detail)), "api_error"),
    (@protocol.InvalidArgs("bad url"), "invalid_args"),
    (@protocol.Timeout("timed out"), "timeout"),
    (@protocol.VersionMismatch("host speaks 1"), "version_mismatch"),
    (@protocol.AuthFailed("expired token"), "auth_failed"),
  ]
  for pair in cases {
    let (err, expected_code) = pair
    assert_eq(err.code(), expected_code)
    let encoded = @json.to_json(err)
    let decoded : @protocol.DooTaskError = @json.from_json(encoded)
    assert_eq(decoded, err)
  }
}

///|
test "DooTaskError from_json_payload fallback behavior" {
  let unknown : Json = { "code": "future_code", "message": "boom" }
  assert_eq(
    @protocol.DooTaskError::from_json_payload(unknown),
    @protocol.ApiError("boom", data=None),
  )
  let non_obj : Json = Json::string("oops")
  assert_eq(
    @protocol.DooTaskError::from_json_payload(non_obj),
    @protocol.ApiError("", data=None),
  )
}

///|
test "Theme, Presentation, Channel, Platform codecs" {
  let themes : Array[(@protocol.Theme, String)] = [
    (@protocol.Light, "\"light\""),
    (@protocol.Dark, "\"dark\""),
  ]
  for pair in themes {
    let (v, expected) = pair
    assert_eq(@json.to_json(v).stringify(), expected)
    let parsed : @protocol.Theme = @json.from_json(@json.parse(expected))
    assert_eq(parsed, v)
  }
  let presentations : Array[(@protocol.Presentation, String)] = [
    (@protocol.Page, "\"page\""),
    (@protocol.Window, "\"window\""),
  ]
  for pair in presentations {
    let (v, expected) = pair
    assert_eq(@json.to_json(v).stringify(), expected)
    let parsed : @protocol.Presentation = @json.from_json(@json.parse(expected))
    assert_eq(parsed, v)
  }
  let channels : Array[(@protocol.Channel, String)] = [
    (@protocol.Frame, "\"frame\""),
    (@protocol.Inline, "\"inline\""),
    (@protocol.Electron, "\"electron\""),
    (@protocol.App, "\"app\""),
    (@protocol.Bridge, "\"bridge\""),
  ]
  for pair in channels {
    let (v, expected) = pair
    assert_eq(@json.to_json(v).stringify(), expected)
    let parsed : @protocol.Channel = @json.from_json(@json.parse(expected))
    assert_eq(parsed, v)
  }
  let platforms : Array[(@protocol.Platform, String)] = [
    (@protocol.Web, "\"web\""),
    (@protocol.Electron, "\"electron\""),
    (@protocol.App, "\"app\""),
  ]
  for pair in platforms {
    let (v, expected) = pair
    assert_eq(@json.to_json(v).stringify(), expected)
    let parsed : @protocol.Platform = @json.from_json(@json.parse(expected))
    assert_eq(parsed, v)
  }
}

///|
test "Env, SafeArea, CapsuleRect, SystemInfo codecs" {
  let env : @protocol.Env = {
    channel: @protocol.Frame,
    platform: @protocol.Web,
    presentation: Some(@protocol.Window),
    mobile: false,
    protocol: 2,
  }
  let env_decoded : @protocol.Env = @json.from_json(@json.to_json(env))
  assert_eq(env_decoded, env)

  let env_null_pres : @protocol.Env = @json.from_json(
    @json.parse(
      "{\"channel\":\"bridge\",\"platform\":\"web\",\"presentation\":null,\"mobile\":true,\"protocol\":2}",
    ),
  )
  assert_eq(env_null_pres.presentation, None)
  assert_eq(env_null_pres.mobile, true)

  let area : @protocol.SafeArea = { top: 44.0, bottom: 34.0, }
  let area_decoded : @protocol.SafeArea = @json.from_json(@json.to_json(area))
  assert_eq(area_decoded, area)

  let rect : @protocol.CapsuleRect = {
    top: 9.0,
    right: 9.0,
    width: 88.0,
    height: 32.0,
  }
  let rect_decoded : @protocol.CapsuleRect = @json.from_json(
    @json.to_json(rect),
  )
  assert_eq(rect_decoded, rect)

  let sys : @protocol.SystemInfo = {
    version: "1.11.0",
    title: "DooTask",
    base_url: "https://chat.example.com",
  }
  let sys_json = @json.to_json(sys)
  assert_eq(
    sys_json.stringify(),
    "{\"version\":\"1.11.0\",\"title\":\"DooTask\",\"baseUrl\":\"https://chat.example.com\"}",
  )
  let sys_decoded : @protocol.SystemInfo = @json.from_json(sys_json)
  assert_eq(sys_decoded, sys)
}

///|
test "UserInfo and UserBasic handle both bool and numeric bot fields" {
  let user : @protocol.UserInfo = {
    userid: 101,
    nickname: "Alice",
    email: "alice@example.com",
    userimg: "/uploads/avatar.png",
    identity: ["admin"],
    department: [1, 2],
    profession: "Engineer",
    tel: "13800138000",
    bot: false,
    created_at: "2026-01-01 00:00:00",
    department_name: "R&D",
  }
  let user_decoded : @protocol.UserInfo = @json.from_json(@json.to_json(user))
  assert_eq(user_decoded, user)

  let php_user : @protocol.UserInfo = @json.from_json(
    @json.parse(
      "{\"userid\":7,\"nickname\":\"Bot\",\"email\":\"bot@example.com\",\"userimg\":\"http://nginx/u.png\",\"identity\":[],\"department\":[3],\"profession\":\"\",\"bot\":1,\"department_name\":\"Ops\"}",
    ),
  )
  assert_eq(php_user.userid, 7)
  assert_eq(php_user.bot, true)
  assert_eq(php_user.department, [3])

  let basic : @protocol.UserBasic = @json.from_json(
    @json.parse(
      "{\"userid\":9,\"nickname\":\"Bob\",\"email\":\"bob@example.com\",\"userimg\":\"/b.png\",\"department\":[1],\"profession\":\"PM\",\"bot\":0,\"online\":true,\"line_at\":\"2026-12-25 10:00:00\"}",
    ),
  )
  assert_eq(basic.userid, 9)
  assert_eq(basic.bot, false)
  assert_eq(basic.online, true)
  let basic_roundtrip : @protocol.UserBasic = @json.from_json(
    @json.to_json(basic),
  )
  assert_eq(basic_roundtrip, basic)
}

///|
test "Envelope all 8 kinds encode and decode" {
  let env : @protocol.Env = {
    channel: @protocol.Frame,
    platform: @protocol.Web,
    presentation: Some(@protocol.Page),
    mobile: false,
    protocol: 2,
  }
  let envelopes : Array[@protocol.Envelope] = [
    @protocol.Envelope::hello(sdk="0.1.0"),
    @protocol.Envelope::welcome(
      env,
      appid="okr",
      key="main",
      token="dta_abc",
      token_expired_at=1700000000000L,
      state={ "theme": Json::string("dark") },
      capabilities=["getUserInfo", "close"],
    ),
    @protocol.Envelope::call(id="c_1", method_name="selectUsers", args=[
      { "max": 3 },
    ]),
    @protocol.Envelope::result_ok(id="c_1", value={
      "users": [1, 2],
      "groups": [],
    }),
    @protocol.Envelope::result_err(
      id="c_2",
      error=@protocol.Cancelled("closed"),
    ),
    @protocol.Envelope::event(name="theme", data=Json::string("dark")),
    @protocol.Envelope::event(name="before_close", data=Json::null(), id="e_1"),
    @protocol.Envelope::reply(id="e_1", value=Json::string("Unsaved changes")),
    @protocol.Envelope::callback(fn_id="fn_1", id="cb_1", args=[
      { "users": [1] },
    ]),
    @protocol.Envelope::callback_ok(id="cb_1", value=Json::boolean(true)),
    @protocol.Envelope::callback_err(
      id="cb_2",
      error=@protocol.Unsupported("callback is gone"),
    ),
  ]
  for item in envelopes {
    let encoded = item.to_json_string()
    let decoded = @protocol.Envelope::from_json_string(encoded)
    assert_eq(decoded, item)
  }
}

///|
test "Envelope rejects wrong protocol version and invalid enum decode" {
  let bad = "{\"dootask\":1,\"kind\":\"hello\",\"sdk\":\"1.0.0\"}"
  let mut failed = false
  try {
    let _ = @protocol.Envelope::from_json_string(bad)
  } catch {
    _ => failed = true
  }
  assert_true(failed)

  let mut theme_failed = false
  try {
    let _ : @protocol.Theme = @json.from_json(Json::string("sepia"))
  } catch {
    _ => theme_failed = true
  }
  assert_true(theme_failed)
}

///|
test "DialogOptions, SelectUsersOptions, AddTaskParams and MessageCard encode" {
  let dlg = @protocol.DialogOptions::new(
    "Confirm Delete",
    content="Are you sure?",
    ok_text="Delete",
    ok_type=@protocol.Danger,
    cancel_text="Cancel",
    width=420,
  )
  let dlg_str = @json.to_json(dlg).stringify()
  assert_true(dlg_str.contains("\"okType\":\"danger\""))
  assert_true(dlg_str.contains("\"okText\":\"Delete\""))

  let sel = @protocol.SelectUsersOptions::new(
    selected=[1, 2],
    max=5,
    project_id=10,
    include_groups=true,
  )
  let sel_str = @json.to_json(sel).stringify()
  assert_true(sel_str.contains("\"projectId\":10"))
  assert_true(sel_str.contains("\"includeGroups\":true"))

  let task = @protocol.AddTaskParams::new(
    project_id=9,
    name="Ship SDK",
    times=("2026-12-25 09:00", "2026-12-26 18:00"),
    owner=[1],
  )
  let task_str = @json.to_json(task).stringify()
  assert_true(task_str.contains("\"projectId\":9"))
  assert_true(task_str.contains("\"Ship SDK\""))

  let card = @protocol.MessageCard::new(
    {
      title: "Leave Request",
      icon: Some("apps/approve/icon.svg"),
      status: Some({ text: "Pending", tone: @protocol.Warning, }),
    },
    fields=[{ label: "Applicant", value: "Alice", }],
    text="Annual leave",
    actions=[
      {
        label: "Approve",
        style: Some("primary"),
        action: @protocol.Call("approve"),
      },
      { label: "Detail", style: None, action: @protocol.Open("detail"), },
    ],
  )
  let j = @json.to_json(card)
  assert_true(j.stringify().contains("\"version\":1"))
  assert_true(j.stringify().contains("\"tone\":\"warning\""))
  assert_true(j.stringify().contains("\"call\":\"approve\""))
  assert_true(j.stringify().contains("\"open\":\"detail\""))
}
