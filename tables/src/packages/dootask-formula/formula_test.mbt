///|
// 2026-06-15T08:30:45Z in epoch ms
const FIXED_NOW_MS : Int64 = 1781512245000L

///|
fn assert_num_close(actual : @formula.Value, expected : Double) -> Unit raise {
  match actual {
    Num(v) =>
      if (v - expected).abs() > 1.0e-9 {
        fail("Expected Num(\{expected}), got Num(\{v})")
      }
    other => fail("Expected Num(\{expected}), got \{other}")
  }
}

///|
test "UTF-8 Chinese field references and business calculation" {
  let row : Map[String, @formula.Value] = Map([
    ("单价", Num(120.0)),
    ("数量", Num(5.0)),
    ("折扣", Num(0.15)),
    ("完成日期", Str("2026-06-20")),
    ("客户名称", Str("星辰科技")),
  ])
  assert_num_close(
    @formula.eval_formula(
      "{单价} * {数量} * (1 - {折扣})",
      row,
      FIXED_NOW_MS,
    ),
    510.0,
  )
  assert_eq(
    @formula.eval_formula(
      "{客户名称} & '-' & FORMAT_DATE({完成日期}, 'YYYY/MM/DD')",
      row,
      FIXED_NOW_MS,
    ),
    Str("星辰科技-2026/06/20"),
  )
  // Escaped brace inside field name
  let escaped_row : Map[String, @formula.Value] = Map([("a}b", Num(7.0))])
  assert_eq(
    @formula.eval_formula("{a\\}b} + 3", escaped_row, FIXED_NOW_MS),
    Num(10.0),
  )
}

///|
test "literals, escapes, and case-insensitive booleans/functions" {
  let empty : Map[String, @formula.Value] = Map([])
  assert_eq(@formula.eval_formula("42", empty, FIXED_NOW_MS), Num(42.0))
  assert_eq(
    @formula.eval_formula(".5 + 1.5e2", empty, FIXED_NOW_MS),
    Num(150.5),
  )
  assert_eq(
    @formula.eval_formula("'hello\\nworld'", empty, FIXED_NOW_MS),
    Str("hello\nworld"),
  )
  assert_eq(
    @formula.eval_formula("\"a\\\"b\\\\c\"", empty, FIXED_NOW_MS),
    Str("a\"b\\c"),
  )
  assert_eq(
    @formula.eval_formula("true && TRUE()", empty, FIXED_NOW_MS),
    Bool(true),
  )
  assert_eq(
    @formula.eval_formula("false || FALSE()", empty, FIXED_NOW_MS),
    Bool(false),
  )
  // 1 + 2 + 3 = 6, Max(4, 5) = 5 => 11
  assert_eq(
    @formula.eval_formula("sum(1, 2, 3) + Max(4, 5)", empty, FIXED_NOW_MS),
    Num(11.0),
  )
}

///|
test "operator precedence, associativity, unary ops, and short-circuit" {
  let empty : Map[String, @formula.Value] = Map([])
  assert_eq(@formula.eval_formula("2 + 3 * 4", empty, FIXED_NOW_MS), Num(14.0))
  assert_eq(
    @formula.eval_formula("(2 + 3) * 4", empty, FIXED_NOW_MS),
    Num(20.0),
  )
  assert_eq(@formula.eval_formula("10 - 3 - 2", empty, FIXED_NOW_MS), Num(5.0))
  assert_eq(@formula.eval_formula("20 / 4 / 2", empty, FIXED_NOW_MS), Num(2.5))
  assert_eq(@formula.eval_formula("17 % 5", empty, FIXED_NOW_MS), Num(2.0))
  assert_eq(@formula.eval_formula("-2 * 3 + 4", empty, FIXED_NOW_MS), Num(-2.0))
  assert_eq(@formula.eval_formula("--5", empty, FIXED_NOW_MS), Num(5.0))
  assert_eq(@formula.eval_formula("+5", empty, FIXED_NOW_MS), Num(5.0))
  assert_eq(@formula.eval_formula("!FALSE", empty, FIXED_NOW_MS), Bool(true))
  assert_eq(@formula.eval_formula("!!1", empty, FIXED_NOW_MS), Bool(true))
  // Concat binds tighter than comparison, looser than +/-
  assert_eq(
    @formula.eval_formula("'v' & 1 + 2 = 'v3'", empty, FIXED_NOW_MS),
    Bool(true),
  )
  // Comparisons
  assert_eq(
    @formula.eval_formula("3 == 3 && 3 = 3", empty, FIXED_NOW_MS),
    Bool(true),
  )
  assert_eq(
    @formula.eval_formula("3 != 4 && 3 <> 4", empty, FIXED_NOW_MS),
    Bool(true),
  )
  assert_eq(
    @formula.eval_formula(
      "2 < 3 && 3 <= 3 && 4 > 3 && 4 >= 4",
      empty,
      FIXED_NOW_MS,
    ),
    Bool(true),
  )
  assert_eq(
    @formula.eval_formula("'2026-01-01' < '2026-12-31'", empty, FIXED_NOW_MS),
    Bool(true),
  )
  // Short-circuit avoids division by zero
  assert_eq(
    @formula.eval_formula("FALSE && (1 / 0 > 0)", empty, FIXED_NOW_MS),
    Bool(false),
  )
  assert_eq(
    @formula.eval_formula("TRUE || (1 / 0 > 0)", empty, FIXED_NOW_MS),
    Bool(true),
  )
  // Division & modulo by zero
  assert_eq(
    @formula.eval_formula("10 / 0", empty, FIXED_NOW_MS),
    Err(DivByZero),
  )
  assert_eq(
    @formula.eval_formula("10 % 0", empty, FIXED_NOW_MS),
    Err(DivByZero),
  )
}

///|
test "math functions: SUM, AVG, AVERAGE, MIN, MAX, COUNT, COUNTA" {
  let row : Map[String, @formula.Value] = Map([
    ("a", Num(10.0)),
    ("b", Num(20.0)),
    ("c", Empty),
    ("d", Str("hello")),
    ("e", Str("")),
    ("f", Bool(true)),
  ])
  assert_eq(
    @formula.eval_formula("SUM({a}, {b}, {c}, 5)", row, FIXED_NOW_MS),
    Num(35.0),
  )
  assert_eq(
    @formula.eval_formula("AVG({a}, {b}, {c})", row, FIXED_NOW_MS),
    Num(15.0),
  )
  assert_eq(
    @formula.eval_formula("AVERAGE({a}, {b}, 30)", row, FIXED_NOW_MS),
    Num(20.0),
  )
  assert_eq(
    @formula.eval_formula("AVG({c})", row, FIXED_NOW_MS),
    Err(DivByZero),
  )
  assert_eq(
    @formula.eval_formula("MIN({a}, {b}, {c}, -5)", row, FIXED_NOW_MS),
    Num(-5.0),
  )
  assert_eq(
    @formula.eval_formula("MAX({a}, {b}, {c}, 100)", row, FIXED_NOW_MS),
    Num(100.0),
  )
  assert_eq(
    @formula.eval_formula("COUNT({a}, {b}, {c}, {d}, {f})", row, FIXED_NOW_MS),
    Num(2.0),
  )
  assert_eq(
    @formula.eval_formula(
      "COUNTA({a}, {b}, {c}, {d}, {e}, {f})",
      row,
      FIXED_NOW_MS,
    ),
    Num(4.0),
  )
}

///|
test "math functions: ROUND, FLOOR, CEIL, ABS, INT, MOD, POWER, SQRT" {
  let empty : Map[String, @formula.Value] = Map([])
  assert_eq(@formula.eval_formula("ROUND(2.5)", empty, FIXED_NOW_MS), Num(3.0))
  assert_eq(
    @formula.eval_formula("ROUND(-2.5)", empty, FIXED_NOW_MS),
    Num(-3.0),
  )
  assert_num_close(
    @formula.eval_formula("ROUND(3.14159, 2)", empty, FIXED_NOW_MS),
    3.14,
  )
  assert_eq(
    @formula.eval_formula("ROUND(1234, -2)", empty, FIXED_NOW_MS),
    Num(1200.0),
  )
  assert_eq(@formula.eval_formula("FLOOR(3.9)", empty, FIXED_NOW_MS), Num(3.0))
  assert_eq(
    @formula.eval_formula("FLOOR(-3.1)", empty, FIXED_NOW_MS),
    Num(-4.0),
  )
  assert_eq(
    @formula.eval_formula("FLOOR(27, 5)", empty, FIXED_NOW_MS),
    Num(25.0),
  )
  assert_eq(@formula.eval_formula("CEIL(3.1)", empty, FIXED_NOW_MS), Num(4.0))
  assert_eq(
    @formula.eval_formula("CEILING(21, 5)", empty, FIXED_NOW_MS),
    Num(25.0),
  )
  assert_eq(@formula.eval_formula("ABS(-42.5)", empty, FIXED_NOW_MS), Num(42.5))
  assert_eq(@formula.eval_formula("INT(3.9)", empty, FIXED_NOW_MS), Num(3.0))
  assert_eq(@formula.eval_formula("INT(-3.1)", empty, FIXED_NOW_MS), Num(-4.0))
  assert_eq(@formula.eval_formula("MOD(10, 3)", empty, FIXED_NOW_MS), Num(1.0))
  assert_eq(@formula.eval_formula("MOD(-3, 2)", empty, FIXED_NOW_MS), Num(1.0))
  assert_eq(
    @formula.eval_formula("MOD(10, 0)", empty, FIXED_NOW_MS),
    Err(DivByZero),
  )
  assert_eq(
    @formula.eval_formula("POWER(2, 10)", empty, FIXED_NOW_MS),
    Num(1024.0),
  )
  assert_eq(@formula.eval_formula("SQRT(81)", empty, FIXED_NOW_MS), Num(9.0))
  match @formula.eval_formula("SQRT(-4)", empty, FIXED_NOW_MS) {
    Err(TypeError(_)) => ()
    other => fail("Expected TypeError for SQRT(-4), got \{other}")
  }
}

///|
test "logic functions: IF, IFS, AND, OR, NOT, EMPTY, ISBLANK, COALESCE, IFBLANK, IFERROR, SWITCH" {
  let row : Map[String, @formula.Value] = Map([
    ("分数", Num(85.0)),
    ("空值", Empty),
    ("空串", Str("")),
    ("零", Num(0.0)),
    ("状态", Str("进行中")),
  ])
  // Lazy IF prevents division by zero
  assert_eq(
    @formula.eval_formula(
      "IF({零} != 0, 100 / {零}, 'safe')",
      row,
      FIXED_NOW_MS,
    ),
    Str("safe"),
  )
  assert_eq(@formula.eval_formula("IF(FALSE, 'yes')", row, FIXED_NOW_MS), Empty)
  // IFS
  assert_eq(
    @formula.eval_formula(
      "IFS({分数} >= 90, 'A', {分数} >= 80, 'B', {分数} >= 60, 'C', TRUE, 'D')",
      row,
      FIXED_NOW_MS,
    ),
    Str("B"),
  )
  assert_eq(
    @formula.eval_formula("IFS(FALSE, 'A', FALSE, 'B')", row, FIXED_NOW_MS),
    Empty,
  )
  // AND / OR / NOT
  assert_eq(
    @formula.eval_formula("AND(TRUE, 1, 'x')", row, FIXED_NOW_MS),
    Bool(true),
  )
  assert_eq(
    @formula.eval_formula("AND(FALSE, 1/0)", row, FIXED_NOW_MS),
    Bool(false),
  )
  assert_eq(
    @formula.eval_formula("OR(FALSE, 0, TRUE, 1/0)", row, FIXED_NOW_MS),
    Bool(true),
  )
  assert_eq(@formula.eval_formula("NOT(FALSE)", row, FIXED_NOW_MS), Bool(true))
  // EMPTY / ISBLANK
  assert_eq(
    @formula.eval_formula("EMPTY({空值})", row, FIXED_NOW_MS),
    Bool(true),
  )
  assert_eq(
    @formula.eval_formula("ISBLANK({空串})", row, FIXED_NOW_MS),
    Bool(true),
  )
  assert_eq(
    @formula.eval_formula("EMPTY({零})", row, FIXED_NOW_MS),
    Bool(false),
  )
  // COALESCE / IFBLANK
  assert_eq(
    @formula.eval_formula(
      "COALESCE({空值}, {空串}, '默认', 1/0)",
      row,
      FIXED_NOW_MS,
    ),
    Str("默认"),
  )
  assert_eq(
    @formula.eval_formula("IFBLANK({空值}, {分数})", row, FIXED_NOW_MS),
    Num(85.0),
  )
  // IFERROR
  assert_eq(
    @formula.eval_formula("IFERROR(10 / {零}, -1)", row, FIXED_NOW_MS),
    Num(-1.0),
  )
  assert_eq(
    @formula.eval_formula("IFERROR(10 / 2, -1)", row, FIXED_NOW_MS),
    Num(5.0),
  )
  // SWITCH
  assert_eq(
    @formula.eval_formula(
      "SWITCH({状态}, '待办', 0, '进行中', 50, '已完成', 100, -1)",
      row,
      FIXED_NOW_MS,
    ),
    Num(50.0),
  )
  assert_eq(
    @formula.eval_formula(
      "SWITCH('未知', '待办', 0, '已完成', 100, 999)",
      row,
      FIXED_NOW_MS,
    ),
    Num(999.0),
  )
  assert_eq(
    @formula.eval_formula("SWITCH('未知', '待办', 0)", row, FIXED_NOW_MS),
    Empty,
  )
}

///|
test "text functions: Unicode/Chinese aware" {
  let empty : Map[String, @formula.Value] = Map([])
  assert_eq(
    @formula.eval_formula(
      "CONCAT('任务-', 101, '-', TRUE)",
      empty,
      FIXED_NOW_MS,
    ),
    Str("任务-101-TRUE"),
  )
  assert_eq(
    @formula.eval_formula(
      "CONCATENATE('你好', '世界')",
      empty,
      FIXED_NOW_MS,
    ),
    Str("你好世界"),
  )
  assert_eq(
    @formula.eval_formula("LEN('你好世界!')", empty, FIXED_NOW_MS),
    Num(5.0),
  )
  assert_eq(
    @formula.eval_formula("LEFT('你好世界', 2)", empty, FIXED_NOW_MS),
    Str("你好"),
  )
  assert_eq(
    @formula.eval_formula("RIGHT('你好世界', 2)", empty, FIXED_NOW_MS),
    Str("世界"),
  )
  assert_eq(
    @formula.eval_formula("MID('你好世界', 2, 2)", empty, FIXED_NOW_MS),
    Str("好世"),
  )
  assert_eq(
    @formula.eval_formula("UPPER('hello World')", empty, FIXED_NOW_MS),
    Str("HELLO WORLD"),
  )
  assert_eq(
    @formula.eval_formula("LOWER('Hello WORLD')", empty, FIXED_NOW_MS),
    Str("hello world"),
  )
  assert_eq(
    @formula.eval_formula("TRIM('  \t 你好 \u{3000} ')", empty, FIXED_NOW_MS),
    Str("你好"),
  )
  assert_eq(
    @formula.eval_formula(
      "CONTAINS('多维表格引擎', '表格')",
      empty,
      FIXED_NOW_MS,
    ),
    Bool(true),
  )
  assert_eq(
    @formula.eval_formula(
      "CONTAINS('多维表格引擎', '文档')",
      empty,
      FIXED_NOW_MS,
    ),
    Bool(false),
  )
  assert_eq(
    @formula.eval_formula(
      "REPLACE('你好世界', 2, 2, 'MoonBit')",
      empty,
      FIXED_NOW_MS,
    ),
    Str("你MoonBit界"),
  )
  assert_eq(
    @formula.eval_formula(
      "SUBSTITUTE('a-b-a-b', 'a', 'X')",
      empty,
      FIXED_NOW_MS,
    ),
    Str("X-b-X-b"),
  )
  assert_eq(
    @formula.eval_formula(
      "SUBSTITUTE('a-b-a-b', 'a', 'X', 2)",
      empty,
      FIXED_NOW_MS,
    ),
    Str("a-b-X-b"),
  )
  assert_eq(
    @formula.eval_formula(
      "SPLIT('苹果,香蕉,橙子', ',', 2)",
      empty,
      FIXED_NOW_MS,
    ),
    Str("香蕉"),
  )
  assert_eq(
    @formula.eval_formula(
      "SPLIT('苹果,香蕉,橙子', ',', 9)",
      empty,
      FIXED_NOW_MS,
    ),
    Empty,
  )
  assert_eq(
    @formula.eval_formula("SPLIT('a,b,c', ',')", empty, FIXED_NOW_MS),
    Str("[\"a\",\"b\",\"c\"]"),
  )
  assert_eq(
    @formula.eval_formula("TEXT(12345.678, '#,##0.00')", empty, FIXED_NOW_MS),
    Str("12,345.68"),
  )
  assert_eq(
    @formula.eval_formula("TEXT(0.256, '0.0%')", empty, FIXED_NOW_MS),
    Str("25.6%"),
  )
  assert_eq(
    @formula.eval_formula(
      "TEXT('2026-06-15', 'YYYY/MM/DD')",
      empty,
      FIXED_NOW_MS,
    ),
    Str("2026/06/15"),
  )
  assert_eq(
    @formula.eval_formula("VALUE('1,234.5')", empty, FIXED_NOW_MS),
    Num(1234.5),
  )
  assert_num_close(
    @formula.eval_formula("VALUE('15%')", empty, FIXED_NOW_MS),
    0.15,
  )
}

///|
test "date functions: TODAY, NOW, YEAR, MONTH, DAY, DATEDIF, DATEADD, FORMAT_DATE" {
  let row : Map[String, @formula.Value] = Map([
    ("开始日期", Str("2024-01-31")),
    ("完成日期", Str("2026-06-20")),
    ("时间戳", Num(1704067200000.0)), // 2024-01-01T00:00:00Z
    ("历史时间戳", Num(-86400000.0)), // 1969-12-31T00:00:00Z
  ])
  assert_eq(
    @formula.eval_formula("TODAY()", row, FIXED_NOW_MS),
    Str("2026-06-15"),
  )
  assert_eq(
    @formula.eval_formula("NOW()", row, FIXED_NOW_MS),
    Str("2026-06-15T08:30:45Z"),
  )
  assert_eq(
    @formula.eval_formula("YEAR({完成日期})", row, FIXED_NOW_MS),
    Num(2026.0),
  )
  assert_eq(
    @formula.eval_formula("MONTH({完成日期})", row, FIXED_NOW_MS),
    Num(6.0),
  )
  assert_eq(
    @formula.eval_formula("DAY({完成日期})", row, FIXED_NOW_MS),
    Num(20.0),
  )
  assert_eq(
    @formula.eval_formula("YEAR({时间戳})", row, FIXED_NOW_MS),
    Num(2024.0),
  )
  assert_eq(
    @formula.eval_formula("MONTH({时间戳})", row, FIXED_NOW_MS),
    Num(1.0),
  )
  assert_eq(
    @formula.eval_formula("DAY({时间戳})", row, FIXED_NOW_MS),
    Num(1.0),
  )
  // Pre-1970 negative epoch ms
  assert_eq(
    @formula.eval_formula(
      "FORMAT_DATE({历史时间戳}, 'YYYY-MM-DD')",
      row,
      FIXED_NOW_MS,
    ),
    Str("1969-12-31"),
  )
  // DATEDIF
  assert_eq(
    @formula.eval_formula(
      "DATEDIF(TODAY(), {完成日期}, 'D')",
      row,
      FIXED_NOW_MS,
    ),
    Num(5.0),
  )
  assert_eq(
    @formula.eval_formula(
      "DATEDIF({完成日期}, TODAY(), 'D')",
      row,
      FIXED_NOW_MS,
    ),
    Num(-5.0),
  )
  assert_eq(
    @formula.eval_formula(
      "DATEDIF('2024-02-01', '2024-03-01', 'D')",
      row,
      FIXED_NOW_MS,
    ),
    Num(29.0),
  )
  assert_eq(
    @formula.eval_formula(
      "DATEDIF('2024-01-15', '2026-06-10', 'M')",
      row,
      FIXED_NOW_MS,
    ),
    Num(28.0),
  )
  assert_eq(
    @formula.eval_formula(
      "DATEDIF('2024-06-20', '2026-06-19', 'Y')",
      row,
      FIXED_NOW_MS,
    ),
    Num(1.0),
  )
  assert_eq(
    @formula.eval_formula(
      "DATEDIF('2024-06-20', '2026-06-20', 'Y')",
      row,
      FIXED_NOW_MS,
    ),
    Num(2.0),
  )
  // DATEADD (including leap-year month clamping)
  assert_eq(
    @formula.eval_formula("DATEADD({开始日期}, 1, 'M')", row, FIXED_NOW_MS),
    Str("2024-02-29"),
  )
  assert_eq(
    @formula.eval_formula("DATEADD('2023-01-31', 1, 'M')", row, FIXED_NOW_MS),
    Str("2023-02-28"),
  )
  assert_eq(
    @formula.eval_formula("DATEADD('2024-02-29', 1, 'Y')", row, FIXED_NOW_MS),
    Str("2025-02-28"),
  )
  assert_eq(
    @formula.eval_formula(
      "DATEADD({完成日期}, -10, 'D')",
      row,
      FIXED_NOW_MS,
    ),
    Str("2026-06-10"),
  )
  assert_eq(
    @formula.eval_formula("DATEADD({完成日期}, 2, 'W')", row, FIXED_NOW_MS),
    Str("2026-07-04"),
  )
  // FORMAT_DATE
  assert_eq(
    @formula.eval_formula(
      "FORMAT_DATE(NOW(), 'YYYY年MM月DD日 HH:mm:ss')",
      row,
      FIXED_NOW_MS,
    ),
    Str("2026年06月15日 08:30:45"),
  )
  assert_eq(
    @formula.eval_formula(
      "FORMAT_DATE('2026-06-05T09:05:03+08:00', 'YYYY-MM-DD HH:mm')",
      row,
      FIXED_NOW_MS,
    ),
    Str("2026-06-05 01:05"),
  )
}

///|
test "DAG dependencies, topological sort, and cascading evaluate_row" {
  let deps = @formula.extract_dependencies(
    "{单价} * {数量} * (1 - {折扣}) + {单价}",
  )
  assert_eq(deps, Ok(["单价", "数量", "折扣"]))

  let formulas : Map[String, String] = Map([
    ("含税总价", "ROUND({折后小计} + {税额}, 2)"),
    ("折后小计", "{单价} * {数量} * (1 - {折扣})"),
    ("税额", "ROUND({折后小计} * 0.13, 2)"),
    ("状态", "IF({含税总价} >= 500, '大单', '普通')"),
  ])
  let order = match @formula.topological_order(formulas) {
    Ok(o) => o
    Err(e) => fail("Unexpected topological_order error: \{e}")
  }
  assert_eq(order.length(), 4)
  let idx_of = fn(name : String) -> Int32 {
    for i = 0; i < order.length(); i = i + 1 {
      if order[i] == name {
        return i
      }
    }
    -1
  }
  assert_true(idx_of("折后小计") < idx_of("税额"))
  assert_true(idx_of("折后小计") < idx_of("含税总价"))
  assert_true(idx_of("税额") < idx_of("含税总价"))
  assert_true(idx_of("含税总价") < idx_of("状态"))

  let row : Map[String, @formula.Value] = Map([
    ("单价", Num(100.0)),
    ("数量", Num(5.0)),
    ("折扣", Num(0.1)),
  ])
  let evaluated = @formula.evaluate_row(formulas, row, FIXED_NOW_MS)
  assert_num_close(evaluated["折后小计"], 450.0)
  assert_num_close(evaluated["税额"], 58.5)
  assert_num_close(evaluated["含税总价"], 508.5)
  assert_eq(evaluated["状态"], Str("大单"))
}

///|
test "cycle detection returns exact cycle and evaluate_row isolates cycles" {
  // Self loop
  let self_loop : Map[String, String] = Map([("A", "{A} + 1")])
  assert_eq(@formula.topological_order(self_loop), Err(CircularRef(["A", "A"])))

  // Prefix leading into 2-cycle: X -> B -> C -> B
  let two_cycle : Map[String, String] = Map([
    ("X", "{B} + 1"),
    ("B", "{C} * 2"),
    ("C", "{B} - 1"),
    ("OK", "{base} * 10"),
  ])
  match @formula.topological_order(two_cycle) {
    Err(CircularRef(cycle)) => {
      assert_eq(cycle.length(), 3)
      assert_eq(cycle[0], cycle[2])
      assert_true(cycle[0] == "B" || cycle[0] == "C")
      assert_true(!cycle.contains("X"))
    }
    Err(other) => fail("Expected CircularRef, got \{other}")
    Ok(_) => fail("Expected CircularRef, got Ok")
  }

  // 3-node cycle: A -> B -> C -> A
  let three_cycle : Map[String, String] = Map([
    ("A", "{B} + 1"),
    ("B", "{C} + 1"),
    ("C", "{A} + 1"),
  ])
  match @formula.topological_order(three_cycle) {
    Err(CircularRef(cycle)) => {
      assert_eq(cycle.length(), 4)
      assert_eq(cycle[0], cycle[3])
    }
    Err(other) => fail("Expected CircularRef, got \{other}")
    Ok(_) => fail("Expected CircularRef, got Ok")
  }

  // evaluate_row still evaluates acyclic column OK cleanly
  let res = @formula.evaluate_row(
    two_cycle,
    Map([("base", Num(3.0))]),
    FIXED_NOW_MS,
  )
  assert_eq(res["OK"], Num(30.0))
  match res["B"] {
    Err(CircularRef(_)) => ()
    other => fail("Expected CircularRef for B, got \{other}")
  }
}

///|
test "validate_formula and syntax error positions" {
  let fields = ["单价", "数量", "折扣"]
  let ok_res = @formula.validate_formula(
    "{单价} * {数量} * (1 - {折扣})", fields,
  )
  assert_true(ok_res.valid)
  assert_eq(ok_res.errors.length(), 0)
  assert_eq(ok_res.dependencies, ["单价", "数量", "折扣"])

  // Syntax error with exact character offset after Chinese characters:
  // "{单价} + )" -> 0:'{', 1:'单', 2:'价', 3:'}', 4:' ', 5:'+', 6:' ', 7:')'
  let syn_res = @formula.validate_formula("{单价} + )", fields)
  assert_true(!syn_res.valid)
  match syn_res.errors[0] {
    SyntaxError(pos, _) => assert_eq(pos, 7)
    other => fail("Expected SyntaxError at pos 7, got \{other}")
  }

  // Empty formula, unterminated string, unterminated field ref, lone '|'
  match @formula.validate_formula("   ", fields).errors[0] {
    SyntaxError(pos, _) => assert_eq(pos, 0)
    other => fail("Expected SyntaxError at 0, got \{other}")
  }
  match @formula.validate_formula("1 + 'unterminated", fields).errors[0] {
    SyntaxError(pos, _) => assert_eq(pos, 4)
    other => fail("Expected SyntaxError at 4, got \{other}")
  }
  match @formula.validate_formula("1 + {未闭合", fields).errors[0] {
    SyntaxError(pos, _) => assert_eq(pos, 4)
    other => fail("Expected SyntaxError at 4, got \{other}")
  }
  match @formula.validate_formula("TRUE | FALSE", fields).errors[0] {
    SyntaxError(pos, _) => assert_eq(pos, 5)
    other => fail("Expected SyntaxError at 5, got \{other}")
  }

  // Unknown field + unknown function + arity errors collected together
  let multi_res = @formula.validate_formula(
    "FOOBAR({不存在}) + ROUND({单价}, 1, 2) + IFS(TRUE) + TODAY(1)", fields,
  )
  assert_true(!multi_res.valid)
  assert_true(multi_res.errors.contains(UnknownFunc("FOOBAR")))
  assert_true(multi_res.errors.contains(UnknownField("不存在")))
  assert_true(multi_res.errors.contains(ArityError("ROUND", "1..2", 3)))
  assert_true(multi_res.errors.contains(ArityError("IFS", "even (>=2)", 1)))
  assert_true(multi_res.errors.contains(ArityError("TODAY", "0", 1)))
}

///|
test "Value JSON conversion and row_from_json" {
  assert_eq(@formula.Value::Empty.to_json(), Json::null())
  assert_eq(@formula.Value::Num(42.5).to_json(), Json::number(42.5))
  assert_eq(@formula.Value::Str("你好").to_json(), Json::string("你好"))
  assert_eq(@formula.Value::Bool(true).to_json(), Json::boolean(true))
  assert_eq(@formula.Value::from_json(Json::null()), @formula.Value::Empty)
  assert_eq(
    @formula.Value::from_json(Json::number(12.0)),
    @formula.Value::Num(12.0),
  )
  let row = match
    @formula.row_from_json("{\"a\":1,\"b\":\"ok\",\"c\":true,\"d\":null}") {
    Ok(r) => r
    Err(e) => fail("Unexpected error: \{e}")
  }
  assert_eq(row["a"], Num(1.0))
  assert_eq(row["b"], Str("ok"))
  assert_eq(row["c"], Bool(true))
  assert_eq(row["d"], Empty)
}

///|
test "list_functions exposes 45+ functions across all categories" {
  let funcs = @formula.list_functions()
  assert_true(funcs.length() >= 45)
  let cats : Map[String, Int32] = Map([])
  for f in funcs {
    assert_true(f.name.length() > 0)
    assert_true(f.signature.length() > 0)
    assert_true(f.description.length() > 0)
    let prev = match cats.get(f.category) {
      Some(n) => n
      None => 0
    }
    cats[f.category] = prev + 1
  }
  assert_true(cats.contains("Math"))
  assert_true(cats.contains("Logic"))
  assert_true(cats.contains("Text"))
  assert_true(cats.contains("Date"))
}
