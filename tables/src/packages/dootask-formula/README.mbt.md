# dootask/formula

Zero-dependency, pure MoonBit 1.0 isomorphic spreadsheet & Bitable formula engine targeting **Native**, **Wasm-GC**, and **JavaScript (ESM)** from a single codebase.

零依赖、纯 MoonBit 1.0 同构电子表格 / 多维表格公式引擎，一套代码同时编译至 **Native**、**Wasm-GC** 与 **JavaScript (ESM)**。

## Features / 核心特性

- **Zero third-party dependencies / 零第三方依赖**: Uses only `moonbitlang/core` (`json`, `math`, `string`).
- **UTF-8 & Chinese field references / 原生中文与 UTF-8 字段引用**: `{单价}`, `{数量}`, `{完成日期}` with exact Unicode character error offsets.
- **Full expression grammar / 完整表达式语法**: Numbers, `'...'`/`"..."` strings with escapes, `TRUE`/`FALSE`, unary `-`/`+`/`!`, binary `*`/`/`/`%`, `+`/`-`, `&`, comparisons (`=`/`==`/`!=`/`<>`/`<`/`<=`/`>`/`>=`), short-circuit `&&`/`||`, parentheses, and case-insensitive function calls.
- **45 built-in functions (50 names with aliases) / 45 个内置函数（含别名共 50 个）**:
  - **Math / 数学**: `SUM`, `AVG`/`AVERAGE`, `MIN`, `MAX`, `ROUND`, `FLOOR`, `CEIL`/`CEILING`, `ABS`, `INT`, `MOD`, `POWER`, `SQRT`, `COUNT`, `COUNTA`
  - **Logic / 逻辑**: `IF`, `IFS`, `AND`, `OR`, `NOT`, `EMPTY`/`ISBLANK`, `COALESCE`/`IFBLANK`, `IFERROR`, `SWITCH`
  - **Text / 文本 (Unicode-aware)**: `CONCAT`/`CONCATENATE`, `LEN`, `LEFT`, `RIGHT`, `MID`, `UPPER`, `LOWER`, `TRIM`, `CONTAINS`, `REPLACE`, `SUBSTITUTE`, `SPLIT`, `TEXT`, `VALUE`
  - **Date / 日期 (Pure civil calendar math)**: `TODAY`, `NOW`, `YEAR`, `MONTH`, `DAY`, `DATEDIF` (`D`/`M`/`Y`), `DATEADD` (`D`/`W`/`M`/`Y`), `FORMAT_DATE`
- **DAG dependency engine / DAG 依赖引擎**: `extract_dependencies`, `topological_order` (with exact cycle path detection), cascading `evaluate_row`, static `validate_formula`, and `list_functions` autocomplete metadata.

## MoonBit Library Usage / MoonBit 库用法

```mbt check
///|
test "readme quickstart" {
  let row : Map[String, @formula.Value] = Map([
    ("单价", Num(120.0)),
    ("数量", Num(5.0)),
    ("折扣", Num(0.15)),
  ])
  let formulas : Map[String, String] = Map([
    ("折后小计", "{单价} * {数量} * (1 - {折扣})"),
    ("税额", "ROUND({折后小计} * 0.13, 2)"),
    ("含税总价", "ROUND({折后小计} + {税额}, 2)"),
  ])
  let res = @formula.evaluate_row(formulas, row, 1781512245000L)
  assert_eq(res["折后小计"], Num(510.0))
  assert_eq(res["税额"], Num(66.3))
  assert_eq(res["含税总价"], Num(576.3))
}
```

## Wasm-GC & JS ESM Usage / 前端与 Node.js 用法

Build release artifacts / 构建发布产物：

```bash
moon build --target wasm-gc --release ffi
moon build --target js --release ffi
```

### Wasm-GC (`js-string` builtins)

```js
import fs from 'node:fs';

const bytes = fs.readFileSync('_build/wasm-gc/release/build/ffi/ffi.wasm');
const { instance } = await WebAssembly.instantiate(
  bytes,
  {},
  { builtins: ['js-string'], importedStringConstants: '_' },
);
const { eval_formula_json, eval_row_json, validate_formula_json, check_cycles_json, list_functions_json } =
  instance.exports;

const res = JSON.parse(
  eval_formula_json(
    '{单价} * {数量} * (1 - {折扣})',
    JSON.stringify({ 单价: 120, 数量: 5, 折扣: 0.15 }),
    Date.now(),
  ),
);
// => { ok: true, value: 510 }
```

### JS ESM

```js
import {
  eval_formula_json,
  eval_row_json,
  validate_formula_json,
  check_cycles_json,
  list_functions_json,
} from './_build/js/release/build/ffi/ffi.js';
```

## FFI Exports / FFI 导出函数

| Export | Signature | Output JSON |
| --- | --- | --- |
| `eval_formula_json` | `(expr, row_json, now_ms) -> String` | `{"ok": true, "value": ...}` / `{"ok": false, "error": {...}}` |
| `eval_row_json` | `(formulas_json, row_json, now_ms) -> String` | `{"ok": bool, "values": {...}, "errors": {...}}` |
| `validate_formula_json` | `(expr, fields_json) -> String` | `{"valid": bool, "errors": [...], "dependencies": [...]}` |
| `check_cycles_json` | `(formulas_json) -> String` | `{"ok": true, "order": [...]}` / `{"ok": false, "error": {...}}` |
| `list_functions_json` | `() -> String` | `[{"name", "category", "signature", "description"}, ...]` |

## Testing / 运行测试

```bash
moon info && moon fmt
moon test --target native
moon test --target js
moon test --target wasm-gc
```

## License

MIT
