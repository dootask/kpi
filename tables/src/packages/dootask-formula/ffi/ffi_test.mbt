///|
test "ffi JSON exports end-to-end" {
  let now = 1781512245000.0
  // eval_formula_json
  let r1 = @ffi.eval_formula_json(
    "{单价} * {数量} * (1 - {折扣})", "{\"单价\": 100, \"数量\": 5, \"折扣\": 0.1}",
    now,
  )
  assert_eq(r1, "{\"ok\":true,\"value\":450}")

  // eval_formula_json error handling
  let r_err = @ffi.eval_formula_json("1 / 0", "{}", now)
  assert_true(r_err.contains("\"ok\":false"))
  assert_true(r_err.contains("\"DIV_BY_ZERO\""))

  // eval_row_json cascading
  let formulas_json =
    #|{"小计":"{单价} * {数量} * (1 - {折扣})","税额":"ROUND({小计} * 0.13, 2)","含税总价":"ROUND({小计} + {税额}, 2)"}
  let row_json = "{\"单价\": 100, \"数量\": 5, \"折扣\": 0.1}"
  let r2 = @ffi.eval_row_json(formulas_json, row_json, now)
  let parsed2 = @json.parse(r2) catch { err => fail("Bad JSON: \{err}") }
  match parsed2 {
    Object(map) => {
      assert_eq(map["ok"], Json::boolean(true))
      match map["values"] {
        Object(vals) => {
          assert_eq(vals["小计"], Json::number(450.0))
          assert_eq(vals["税额"], Json::number(58.5))
          assert_eq(vals["含税总价"], Json::number(508.5))
        }
        _ => fail("Expected values object")
      }
    }
    _ => fail("Expected top-level object")
  }

  // validate_formula_json
  let v1 = @ffi.validate_formula_json(
    "{单价} * {数量}", "[\"单价\", \"数量\"]",
  )
  assert_eq(
    v1, "{\"valid\":true,\"errors\":[],\"dependencies\":[\"单价\",\"数量\"]}",
  )

  // check_cycles_json (acyclic + cyclic)
  let c_ok = @ffi.check_cycles_json(formulas_json)
  assert_true(c_ok.contains("\"ok\":true"))
  let c_err = @ffi.check_cycles_json("{\"A\":\"{B}+1\",\"B\":\"{A}+1\"}")
  assert_true(c_err.contains("\"CIRCULAR_REF\""))

  // list_functions_json
  let fns = @ffi.list_functions_json()
  assert_true(fns.contains("\"DATEDIF\""))
  assert_true(fns.contains("\"FORMAT_DATE\""))
  assert_true(fns.contains("\"IFERROR\""))
}

///|
test "ffi malformed JSON inputs return structured error envelopes" {
  let bad_row = @ffi.eval_formula_json("1 + 1", "not-json", 0.0)
  assert_true(bad_row.contains("\"ok\":false"))
  assert_true(bad_row.contains("\"TYPE_ERROR\""))

  let bad_formulas = @ffi.check_cycles_json("[1, 2, 3]")
  assert_true(bad_formulas.contains("\"ok\":false"))
  assert_true(bad_formulas.contains("\"TYPE_ERROR\""))

  let bad_fields = @ffi.validate_formula_json("1 + 1", "{\"a\":1}")
  assert_true(bad_fields.contains("\"valid\":false"))
}
