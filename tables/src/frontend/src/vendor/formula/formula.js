var $reinterpret_view = new DataView(new ArrayBuffer(8));
function $i64_reinterpret_f64(a) {
  $reinterpret_view.setBigUint64(0, BigInt.asUintN(64, a), false);
  return $reinterpret_view.getFloat64(0, false);
}
function _M0TPC28internal7strconv9FloatInfo(param0, param1, param2) {
  this.mantissa_bits = param0;
  this.exponent_bits = param1;
  this.bias = param2;
}
function _M0DTPC14json4Json4Null() {}
_M0DTPC14json4Json4Null.prototype.$tag = 0;
var _M0DTPC14json4Json4Null__ = new _M0DTPC14json4Json4Null();
function _M0DTPC14json4Json4True() {}
_M0DTPC14json4Json4True.prototype.$tag = 1;
var _M0DTPC14json4Json4True__ = new _M0DTPC14json4Json4True();
function _M0DTPC14json4Json5False() {}
_M0DTPC14json4Json5False.prototype.$tag = 2;
var _M0DTPC14json4Json5False__ = new _M0DTPC14json4Json5False();
function _M0DTPC14json4Json6Number(param0, param1) {
  this._0 = param0;
  this._1 = param1;
}
_M0DTPC14json4Json6Number.prototype.$tag = 3;
function _M0DTPC14json4Json6String(param0) {
  this._0 = param0;
}
_M0DTPC14json4Json6String.prototype.$tag = 4;
function _M0DTPC14json4Json5Array(param0) {
  this._0 = param0;
}
_M0DTPC14json4Json5Array.prototype.$tag = 5;
function _M0DTPC14json4Json6Object(param0) {
  this._0 = param0;
}
_M0DTPC14json4Json6Object.prototype.$tag = 6;
function _M0DTP27dootask7formula9AritySpec5Exact(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula9AritySpec5Exact.prototype.$tag = 0;
function _M0DTP27dootask7formula9AritySpec5Range(param0, param1) {
  this._0 = param0;
  this._1 = param1;
}
_M0DTP27dootask7formula9AritySpec5Range.prototype.$tag = 1;
function _M0DTP27dootask7formula9AritySpec3Min(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula9AritySpec3Min.prototype.$tag = 2;
function _M0DTP27dootask7formula9AritySpec7EvenMin(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula9AritySpec7EvenMin.prototype.$tag = 3;
function _M0TP27dootask7formula8FuncMeta(param0, param1, param2, param3) {
  this.name = param0;
  this.category = param1;
  this.signature = param2;
  this.description = param3;
}
function _M0DTP27dootask7formula12FormulaError11SyntaxError(param0, param1) {
  this._0 = param0;
  this._1 = param1;
}
_M0DTP27dootask7formula12FormulaError11SyntaxError.prototype.$tag = 0;
function _M0DTP27dootask7formula12FormulaError12UnknownField(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula12FormulaError12UnknownField.prototype.$tag = 1;
function _M0DTP27dootask7formula12FormulaError11UnknownFunc(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula12FormulaError11UnknownFunc.prototype.$tag = 2;
function _M0DTP27dootask7formula12FormulaError9TypeError(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula12FormulaError9TypeError.prototype.$tag = 3;
function _M0DTP27dootask7formula12FormulaError9DivByZero() {}
_M0DTP27dootask7formula12FormulaError9DivByZero.prototype.$tag = 4;
var _M0DTP27dootask7formula12FormulaError9DivByZero__ = new _M0DTP27dootask7formula12FormulaError9DivByZero();
function _M0DTP27dootask7formula12FormulaError11CircularRef(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula12FormulaError11CircularRef.prototype.$tag = 5;
function _M0DTP27dootask7formula12FormulaError10ArityError(param0, param1, param2) {
  this._0 = param0;
  this._1 = param1;
  this._2 = param2;
}
_M0DTP27dootask7formula12FormulaError10ArityError.prototype.$tag = 6;
function _M0DTP27dootask7formula5Value5Empty() {}
_M0DTP27dootask7formula5Value5Empty.prototype.$tag = 0;
var _M0DTP27dootask7formula5Value5Empty__ = new _M0DTP27dootask7formula5Value5Empty();
function _M0DTP27dootask7formula5Value3Num(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula5Value3Num.prototype.$tag = 1;
function _M0DTP27dootask7formula5Value3Str(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula5Value3Str.prototype.$tag = 2;
function _M0DTP27dootask7formula5Value4Bool(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula5Value4Bool.prototype.$tag = 3;
function _M0DTP27dootask7formula5Value3Err(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula5Value3Err.prototype.$tag = 4;
function _M0TPC16string10StringView(param0, param1, param2) {
  this.str = param0;
  this.start = param1;
  this.end = param2;
}
function _M0DTP27dootask7formula9TokenKind6Number(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula9TokenKind6Number.prototype.$tag = 0;
function _M0DTP27dootask7formula9TokenKind3Str(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula9TokenKind3Str.prototype.$tag = 1;
function _M0DTP27dootask7formula9TokenKind4Bool(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula9TokenKind4Bool.prototype.$tag = 2;
function _M0DTP27dootask7formula9TokenKind8FieldRef(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula9TokenKind8FieldRef.prototype.$tag = 3;
function _M0DTP27dootask7formula9TokenKind5Ident(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula9TokenKind5Ident.prototype.$tag = 4;
function _M0DTP27dootask7formula9TokenKind4Plus() {}
_M0DTP27dootask7formula9TokenKind4Plus.prototype.$tag = 5;
var _M0DTP27dootask7formula9TokenKind4Plus__ = new _M0DTP27dootask7formula9TokenKind4Plus();
function _M0DTP27dootask7formula9TokenKind5Minus() {}
_M0DTP27dootask7formula9TokenKind5Minus.prototype.$tag = 6;
var _M0DTP27dootask7formula9TokenKind5Minus__ = new _M0DTP27dootask7formula9TokenKind5Minus();
function _M0DTP27dootask7formula9TokenKind4Star() {}
_M0DTP27dootask7formula9TokenKind4Star.prototype.$tag = 7;
var _M0DTP27dootask7formula9TokenKind4Star__ = new _M0DTP27dootask7formula9TokenKind4Star();
function _M0DTP27dootask7formula9TokenKind5Slash() {}
_M0DTP27dootask7formula9TokenKind5Slash.prototype.$tag = 8;
var _M0DTP27dootask7formula9TokenKind5Slash__ = new _M0DTP27dootask7formula9TokenKind5Slash();
function _M0DTP27dootask7formula9TokenKind7Percent() {}
_M0DTP27dootask7formula9TokenKind7Percent.prototype.$tag = 9;
var _M0DTP27dootask7formula9TokenKind7Percent__ = new _M0DTP27dootask7formula9TokenKind7Percent();
function _M0DTP27dootask7formula9TokenKind3Amp() {}
_M0DTP27dootask7formula9TokenKind3Amp.prototype.$tag = 10;
var _M0DTP27dootask7formula9TokenKind3Amp__ = new _M0DTP27dootask7formula9TokenKind3Amp();
function _M0DTP27dootask7formula9TokenKind2Eq() {}
_M0DTP27dootask7formula9TokenKind2Eq.prototype.$tag = 11;
var _M0DTP27dootask7formula9TokenKind2Eq__ = new _M0DTP27dootask7formula9TokenKind2Eq();
function _M0DTP27dootask7formula9TokenKind3Neq() {}
_M0DTP27dootask7formula9TokenKind3Neq.prototype.$tag = 12;
var _M0DTP27dootask7formula9TokenKind3Neq__ = new _M0DTP27dootask7formula9TokenKind3Neq();
function _M0DTP27dootask7formula9TokenKind2Lt() {}
_M0DTP27dootask7formula9TokenKind2Lt.prototype.$tag = 13;
var _M0DTP27dootask7formula9TokenKind2Lt__ = new _M0DTP27dootask7formula9TokenKind2Lt();
function _M0DTP27dootask7formula9TokenKind3Lte() {}
_M0DTP27dootask7formula9TokenKind3Lte.prototype.$tag = 14;
var _M0DTP27dootask7formula9TokenKind3Lte__ = new _M0DTP27dootask7formula9TokenKind3Lte();
function _M0DTP27dootask7formula9TokenKind2Gt() {}
_M0DTP27dootask7formula9TokenKind2Gt.prototype.$tag = 15;
var _M0DTP27dootask7formula9TokenKind2Gt__ = new _M0DTP27dootask7formula9TokenKind2Gt();
function _M0DTP27dootask7formula9TokenKind3Gte() {}
_M0DTP27dootask7formula9TokenKind3Gte.prototype.$tag = 16;
var _M0DTP27dootask7formula9TokenKind3Gte__ = new _M0DTP27dootask7formula9TokenKind3Gte();
function _M0DTP27dootask7formula9TokenKind6AndAnd() {}
_M0DTP27dootask7formula9TokenKind6AndAnd.prototype.$tag = 17;
var _M0DTP27dootask7formula9TokenKind6AndAnd__ = new _M0DTP27dootask7formula9TokenKind6AndAnd();
function _M0DTP27dootask7formula9TokenKind4OrOr() {}
_M0DTP27dootask7formula9TokenKind4OrOr.prototype.$tag = 18;
var _M0DTP27dootask7formula9TokenKind4OrOr__ = new _M0DTP27dootask7formula9TokenKind4OrOr();
function _M0DTP27dootask7formula9TokenKind4Bang() {}
_M0DTP27dootask7formula9TokenKind4Bang.prototype.$tag = 19;
var _M0DTP27dootask7formula9TokenKind4Bang__ = new _M0DTP27dootask7formula9TokenKind4Bang();
function _M0DTP27dootask7formula9TokenKind6LParen() {}
_M0DTP27dootask7formula9TokenKind6LParen.prototype.$tag = 20;
var _M0DTP27dootask7formula9TokenKind6LParen__ = new _M0DTP27dootask7formula9TokenKind6LParen();
function _M0DTP27dootask7formula9TokenKind6RParen() {}
_M0DTP27dootask7formula9TokenKind6RParen.prototype.$tag = 21;
var _M0DTP27dootask7formula9TokenKind6RParen__ = new _M0DTP27dootask7formula9TokenKind6RParen();
function _M0DTP27dootask7formula9TokenKind5Comma() {}
_M0DTP27dootask7formula9TokenKind5Comma.prototype.$tag = 22;
var _M0DTP27dootask7formula9TokenKind5Comma__ = new _M0DTP27dootask7formula9TokenKind5Comma();
function _M0DTP27dootask7formula9TokenKind3Eof() {}
_M0DTP27dootask7formula9TokenKind3Eof.prototype.$tag = 23;
var _M0DTP27dootask7formula9TokenKind3Eof__ = new _M0DTP27dootask7formula9TokenKind3Eof();
function _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err.prototype.$tag = 0;
function _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok.prototype.$tag = 1;
function _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE3Err.prototype.$tag = 0;
function _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE2Ok.prototype.$tag = 1;
function _M0DTPB6ResultGbRP27dootask7formula12FormulaErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGbRP27dootask7formula12FormulaErrorE3Err.prototype.$tag = 0;
function _M0DTPB6ResultGbRP27dootask7formula12FormulaErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGbRP27dootask7formula12FormulaErrorE2Ok.prototype.$tag = 1;
function _M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE3Err.prototype.$tag = 0;
function _M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE2Ok.prototype.$tag = 1;
function _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err.prototype.$tag = 0;
function _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE2Ok.prototype.$tag = 1;
function _M0DTPB6ResultGRPB3MapGsRP27dootask7formula5ValueERP27dootask7formula12FormulaErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRPB3MapGsRP27dootask7formula5ValueERP27dootask7formula12FormulaErrorE3Err.prototype.$tag = 0;
function _M0DTPB6ResultGRPB3MapGsRP27dootask7formula5ValueERP27dootask7formula12FormulaErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRPB3MapGsRP27dootask7formula5ValueERP27dootask7formula12FormulaErrorE2Ok.prototype.$tag = 1;
function $oob() {
  throw new Error("Index out of bounds");
}
class $PanicError extends Error {}
function $panic(message) {
  throw new $PanicError(message);
}
function _M0TPB13StringBuilder(param0) {
  this.val = param0;
}
var _M0FPB12random__seed = () => {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj != null && typeof cryptoObj.getRandomValues === "function") {
    try {
      const array = new Uint32Array(1);
      cryptoObj.getRandomValues(array);
      return array[0] | 0; // Convert to signed 32
    } catch (_) {
      // The host refuses Web Crypto here, e.g. Workers at module load
    }
  }
  return Math.floor(Math.random() * 0x100000000) | 0; // Fallback to Math.random
};
var _M0FPB19int__to__string__js = (x, radix) => {
  return x.toString(radix);
};
var _M0FPB21int64__to__string__js = (num, radix) => BigInt.asIntN(64, num).toString(radix);
function _M0TPB4IterGUssEE(param0, param1) {
  this.f = param0;
  this.size_hint = param1;
}
function _M0TPB4IterGcE(param0, param1) {
  this.f = param0;
  this.size_hint = param1;
}
function $make_array_len_and_init(a, b) {
  const arr = new Array(a);
  arr.fill(b);
  return arr;
}
function _M0TPB9ArrayViewGkE(param0, param1, param2) {
  this.buf = param0;
  this.start = param1;
  this.end = param2;
}
function $makebytes(a, b) {
  const arr = new Uint8Array(a);
  if (b !== 0) {
    arr.fill(b);
  }
  return arr;
}
function _M0TPB8MutLocalGiE(param0) {
  this.val = param0;
}
var _M0FPB13js__index__of = (s, start, end, p) => {
  if (end - start < p.length) return -1;
  if (end === s.length) return s.indexOf(p, start);
  const i = s.substring(start, end).indexOf(p);
  return i < 0 ? i : start + i;
};
var _M0FPB13js__substring = (s, start, end) => start === 0 && end === s.length ? s : s.substring(start, end);
var _M0FPB22js__code__unit__string = (c) => String.fromCharCode(c);
function _M0TPB5ArrayGcE(param0, param1) {
  this.buf = param0;
  this.len = param1;
}
function _M0TPB4IterGRPC16string10StringViewE(param0, param1) {
  this.f = param0;
  this.size_hint = param1;
}
function _M0TPB8MutLocalGORPC16string10StringViewE(param0) {
  this.val = param0;
}
function $compare_int(a, b) {
  return (a >= b) - (a <= b);
}
function _M0TPB3MapGsiE(param0, param1, param2, param3, param4, param5, param6) {
  this.entries = param0;
  this.size = param1;
  this.capacity = param2;
  this.capacity_mask = param3;
  this.grow_at = param4;
  this.head = param5;
  this.tail = param6;
}
function _M0TPB3MapGsRP27dootask7formula4ExprE(param0, param1, param2, param3, param4, param5, param6) {
  this.entries = param0;
  this.size = param1;
  this.capacity = param2;
  this.capacity_mask = param3;
  this.grow_at = param4;
  this.head = param5;
  this.tail = param6;
}
function _M0TPB3MapGsbE(param0, param1, param2, param3, param4, param5, param6) {
  this.entries = param0;
  this.size = param1;
  this.capacity = param2;
  this.capacity_mask = param3;
  this.grow_at = param4;
  this.head = param5;
  this.tail = param6;
}
function _M0TPB5EntryGsiE(param0, param1, param2, param3, param4, param5) {
  this.prev = param0;
  this.next = param1;
  this.psl = param2;
  this.hash = param3;
  this.key = param4;
  this.value = param5;
}
function _M0TPB5EntryGsRP27dootask7formula4ExprE(param0, param1, param2, param3, param4, param5) {
  this.prev = param0;
  this.next = param1;
  this.psl = param2;
  this.hash = param3;
  this.key = param4;
  this.value = param5;
}
function _M0TPB5EntryGssE(param0, param1, param2, param3, param4, param5) {
  this.prev = param0;
  this.next = param1;
  this.psl = param2;
  this.hash = param3;
  this.key = param4;
  this.value = param5;
}
function _M0TPB5EntryGsRPC14json4JsonE(param0, param1, param2, param3, param4, param5) {
  this.prev = param0;
  this.next = param1;
  this.psl = param2;
  this.hash = param3;
  this.key = param4;
  this.value = param5;
}
function _M0TPB5EntryGsbE(param0, param1, param2, param3, param4, param5) {
  this.prev = param0;
  this.next = param1;
  this.psl = param2;
  this.hash = param3;
  this.key = param4;
  this.value = param5;
}
function _M0TPB5EntryGsRPB5ArrayGsEE(param0, param1, param2, param3, param4, param5) {
  this.prev = param0;
  this.next = param1;
  this.psl = param2;
  this.hash = param3;
  this.key = param4;
  this.value = param5;
}
function _M0TPB5EntryGsRP27dootask7formula5ValueE(param0, param1, param2, param3, param4, param5) {
  this.prev = param0;
  this.next = param1;
  this.psl = param2;
  this.hash = param3;
  this.key = param4;
  this.value = param5;
}
function _M0TPB8MutLocalGORPB5EntryGssEE(param0) {
  this.val = param0;
}
var _M0MPC16double6Double8mod__ffi = (a, b) => (a % b);
function _M0TPB12MutArrayViewGsE(param0, param1, param2) {
  this.buf = param0;
  this.start = param1;
  this.end = param2;
}
function _M0TPB9ArrayViewGsE(param0, param1, param2) {
  this.buf = param0;
  this.start = param1;
  this.end = param2;
}
function _M0DTPC16result6ResultGuRPB7FailureE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGuRPB7FailureE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGuRPB7FailureE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGuRPB7FailureE2Ok.prototype.$tag = 1;
function _M0DTPC15error5Error48moonbitlang_2fcore_2fbuiltin_2eFailure_2eFailure(param0) {
  this._0 = param0;
}
_M0DTPC15error5Error48moonbitlang_2fcore_2fbuiltin_2eFailure_2eFailure.prototype.$tag = 6;
function _M0DTPC15error5Error52moonbitlang_2fcore_2fjson_2eParseError_2eInvalidChar(param0, param1) {
  this._0 = param0;
  this._1 = param1;
}
_M0DTPC15error5Error52moonbitlang_2fcore_2fjson_2eParseError_2eInvalidChar.prototype.$tag = 5;
function _M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof() {}
_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof.prototype.$tag = 4;
var _M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__ = new _M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof();
function _M0DTPC15error5Error54moonbitlang_2fcore_2fjson_2eParseError_2eInvalidNumber(param0, param1) {
  this._0 = param0;
  this._1 = param1;
}
_M0DTPC15error5Error54moonbitlang_2fcore_2fjson_2eParseError_2eInvalidNumber.prototype.$tag = 3;
function _M0DTPC15error5Error59moonbitlang_2fcore_2fjson_2eParseError_2eInvalidIdentEscape(param0) {
  this._0 = param0;
}
_M0DTPC15error5Error59moonbitlang_2fcore_2fjson_2eParseError_2eInvalidIdentEscape.prototype.$tag = 2;
function _M0DTPC15error5Error53moonbitlang_2fcore_2fjson_2eParseError_2eDuplicateKey(param0, param1) {
  this._0 = param0;
  this._1 = param1;
}
_M0DTPC15error5Error53moonbitlang_2fcore_2fjson_2eParseError_2eDuplicateKey.prototype.$tag = 1;
function _M0DTPC15error5Error59moonbitlang_2fcore_2fjson_2eParseError_2eDepthLimitExceeded() {}
_M0DTPC15error5Error59moonbitlang_2fcore_2fjson_2eParseError_2eDepthLimitExceeded.prototype.$tag = 0;
function _M0DTPC16result6ResultGRPC16string10StringViewRPB7FailureE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGRPC16string10StringViewRPB7FailureE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGRPC16string10StringViewRPB7FailureE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGRPC16string10StringViewRPB7FailureE2Ok.prototype.$tag = 1;
function _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPB7FailureE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGORPC28internal7strconv6NumberRPB7FailureE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPB7FailureE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGORPC28internal7strconv6NumberRPB7FailureE2Ok.prototype.$tag = 1;
function _M0DTPC16result6ResultGdRPB7FailureE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGdRPB7FailureE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGdRPB7FailureE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGdRPB7FailureE2Ok.prototype.$tag = 1;
function _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPC15error5ErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGORPC28internal7strconv6NumberRPC15error5ErrorE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPC15error5ErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGORPC28internal7strconv6NumberRPC15error5ErrorE2Ok.prototype.$tag = 1;
function _M0TPC28internal7strconv6Number(param0, param1, param2, param3) {
  this.exponent = param0;
  this.mantissa = param1;
  this.negative = param2;
  this.many_digits = param3;
}
function _M0DTPC16result6ResultGdRPC15error5ErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGdRPC15error5ErrorE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGdRPC15error5ErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGdRPC15error5ErrorE2Ok.prototype.$tag = 1;
function $i64_clz(a) {
  a = BigInt.asUintN(64, a);
  if (a === 0n) return 64;
  const hi = Number(a >> 32n);
  if (hi !== 0) {
    return Math.clz32(hi);
  }
  return 32 + Math.clz32(Number(a & 0xffffffffn));
}
function _M0TPC28internal7strconv12EiselProduct(param0, param1) {
  this.lo = param0;
  this.hi = param1;
}
function _M0TPC28internal7strconv7Decimal(param0, param1, param2, param3, param4, param5) {
  this.digits = param0;
  this.digits_num = param1;
  this.decimal_point = param2;
  this.negative = param3;
  this.truncated = param4;
  this.overflowed = param5;
}
function _M0DTPC16result6ResultGRPC28internal7strconv7DecimalRPC15error5ErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGRPC28internal7strconv7DecimalRPC15error5ErrorE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGRPC28internal7strconv7DecimalRPC15error5ErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGRPC28internal7strconv7DecimalRPC15error5ErrorE2Ok.prototype.$tag = 1;
function $f64_convert_i64_u(a) {
  return Number(a);
}
function _M0DTPC16option6OptionGdE4None() {}
_M0DTPC16option6OptionGdE4None.prototype.$tag = 0;
var _M0DTPC16option6OptionGdE4None__ = new _M0DTPC16option6OptionGdE4None();
function _M0DTPC16option6OptionGdE4Some(param0) {
  this._0 = param0;
}
_M0DTPC16option6OptionGdE4Some.prototype.$tag = 1;
function _M0TPC14json8Position(param0, param1) {
  this.line = param0;
  this.column = param1;
}
function _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE2Ok.prototype.$tag = 1;
function _M0DTPC16result6ResultGcRPC14json10ParseErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGcRPC14json10ParseErrorE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGcRPC14json10ParseErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGcRPC14json10ParseErrorE2Ok.prototype.$tag = 1;
function _M0DTPC16result6ResultGiRPC14json10ParseErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGiRPC14json10ParseErrorE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGiRPC14json10ParseErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGiRPC14json10ParseErrorE2Ok.prototype.$tag = 1;
function _M0DTPC16result6ResultGsRPC14json10ParseErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGsRPC14json10ParseErrorE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGsRPC14json10ParseErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGsRPC14json10ParseErrorE2Ok.prototype.$tag = 1;
function _M0DTPC16result6ResultGuRPC14json10ParseErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGuRPC14json10ParseErrorE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGuRPC14json10ParseErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGuRPC14json10ParseErrorE2Ok.prototype.$tag = 1;
function $f64_convert_i64(a) {
  return Number(BigInt.asIntN(64, a));
}
function _M0TPC14json11LexedNumber(param0, param1) {
  this.repr = param0;
  this.value = param1;
}
function _M0TPC14json14JsonNumberScan(param0, param1, param2, param3, param4) {
  this.negative = param0;
  this.is_integer = param1;
  this.mantissa = param2;
  this.exponent = param3;
  this.many_digits = param4;
}
function _M0TPC14json12ParseContext(param0, param1, param2, param3, param4) {
  this.offset = param0;
  this.input = param1;
  this.end_offset = param2;
  this.reject_duplicate_keys = param3;
  this.preserve_number_repr = param4;
}
function _M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE3Err.prototype.$tag = 0;
function _M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE2Ok.prototype.$tag = 1;
function _M0TPB9ArrayViewGUsRPC14json4JsonEE(param0, param1, param2) {
  this.buf = param0;
  this.start = param1;
  this.end = param2;
}
function _M0TPB5ArrayGRPC14json4JsonE(param0, param1) {
  this.buf = param0;
  this.len = param1;
}
function _M0DTPC14json11ParserStack9Outermost() {}
_M0DTPC14json11ParserStack9Outermost.prototype.$tag = 0;
var _M0DTPC14json11ParserStack9Outermost__ = new _M0DTPC14json11ParserStack9Outermost();
function _M0DTPC14json11ParserStack11InsideArray(param0, param1) {
  this._0 = param0;
  this._1 = param1;
}
_M0DTPC14json11ParserStack11InsideArray.prototype.$tag = 1;
function _M0DTPC14json11ParserStack12InsideObject(param0, param1, param2) {
  this._0 = param0;
  this._1 = param1;
  this._2 = param2;
}
_M0DTPC14json11ParserStack12InsideObject.prototype.$tag = 2;
function _M0TPB5ArrayGsE(param0, param1) {
  this.buf = param0;
  this.len = param1;
}
function _M0TPB5ArrayGRPC14json10WriteFrameE(param0, param1) {
  this.buf = param0;
  this.len = param1;
}
function _M0DTPC14json10WriteFrame5Array(param0, param1) {
  this._0 = param0;
  this._1 = param1;
}
_M0DTPC14json10WriteFrame5Array.prototype.$tag = 0;
function _M0DTPC14json10WriteFrame6Object(param0, param1) {
  this._0 = param0;
  this._1 = param1;
}
_M0DTPC14json10WriteFrame6Object.prototype.$tag = 1;
function _M0TPB9ArrayViewGUsRP27dootask7formula5ValueEE(param0, param1, param2) {
  this.buf = param0;
  this.start = param1;
  this.end = param2;
}
function $i64_trunc_f64(a) {
  if (Number.isNaN(a)) return 0n;
  if (a >= 9223372036854775807) return 9223372036854775807n;
  if (a <= -9223372036854775808) return 9223372036854775808n;
  return BigInt.asUintN(64, BigInt(Math.trunc(a)));
}
function _M0TPB5ArrayGRP27dootask7formula5TokenE(param0, param1) {
  this.buf = param0;
  this.len = param1;
}
function _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err.prototype.$tag = 0;
function _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE2Ok.prototype.$tag = 1;
function _M0TP27dootask7formula5Token(param0, param1) {
  this.kind = param0;
  this.pos = param1;
}
function _M0DTPB6ResultGuRP27dootask7formula12FormulaErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGuRP27dootask7formula12FormulaErrorE3Err.prototype.$tag = 0;
function _M0DTPB6ResultGuRP27dootask7formula12FormulaErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGuRP27dootask7formula12FormulaErrorE2Ok.prototype.$tag = 1;
function _M0DTP27dootask7formula4Expr6NumLit(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula4Expr6NumLit.prototype.$tag = 0;
function _M0DTP27dootask7formula4Expr6StrLit(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula4Expr6StrLit.prototype.$tag = 1;
function _M0DTP27dootask7formula4Expr7BoolLit(param0) {
  this._0 = param0;
}
_M0DTP27dootask7formula4Expr7BoolLit.prototype.$tag = 2;
function _M0DTP27dootask7formula4Expr8FieldRef(param0, param1) {
  this._0 = param0;
  this._1 = param1;
}
_M0DTP27dootask7formula4Expr8FieldRef.prototype.$tag = 3;
function _M0DTP27dootask7formula4Expr7UnaryOp(param0, param1, param2) {
  this._0 = param0;
  this._1 = param1;
  this._2 = param2;
}
_M0DTP27dootask7formula4Expr7UnaryOp.prototype.$tag = 4;
function _M0DTP27dootask7formula4Expr8BinaryOp(param0, param1, param2, param3) {
  this._0 = param0;
  this._1 = param1;
  this._2 = param2;
  this._3 = param3;
}
_M0DTP27dootask7formula4Expr8BinaryOp.prototype.$tag = 5;
function _M0DTP27dootask7formula4Expr8FuncCall(param0, param1, param2) {
  this._0 = param0;
  this._1 = param1;
  this._2 = param2;
}
_M0DTP27dootask7formula4Expr8FuncCall.prototype.$tag = 6;
function _M0TPB5ArrayGRP27dootask7formula4ExprE(param0, param1) {
  this.buf = param0;
  this.len = param1;
}
function _M0TP27dootask7formula6Parser(param0, param1, param2) {
  this.tokens = param0;
  this.idx = param1;
  this.depth = param2;
}
function _M0TP27dootask7formula16ValidationResult(param0, param1, param2) {
  this.valid = param0;
  this.errors = param1;
  this.dependencies = param2;
}
function _M0TPB5ArrayGRP27dootask7formula12FormulaErrorE(param0, param1) {
  this.buf = param0;
  this.len = param1;
}
function _M0TPB9ArrayViewGUsbEE(param0, param1, param2) {
  this.buf = param0;
  this.start = param1;
  this.end = param2;
}
function _M0TPB5ArrayGRP27dootask7formula8FuncMetaE(param0, param1) {
  this.buf = param0;
  this.len = param1;
}
function _M0TP27dootask7formula10ParsedDate(param0, param1, param2, param3, param4, param5, param6) {
  this.year = param0;
  this.month = param1;
  this.day = param2;
  this.hour = param3;
  this.minute = param4;
  this.second = param5;
  this.has_time = param6;
}
function _M0TPB5ArrayGRP27dootask7formula5ValueE(param0, param1) {
  this.buf = param0;
  this.len = param1;
}
function _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE3Err.prototype.$tag = 0;
function _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE2Ok.prototype.$tag = 1;
function _M0TPB9ArrayViewGUsRPB5ArrayGsEEE(param0, param1, param2) {
  this.buf = param0;
  this.start = param1;
  this.end = param2;
}
function _M0TPB9ArrayViewGUsiEE(param0, param1, param2) {
  this.buf = param0;
  this.start = param1;
  this.end = param2;
}
function _M0TPB9ArrayViewGUsRP27dootask7formula4ExprEE(param0, param1, param2) {
  this.buf = param0;
  this.start = param1;
  this.end = param2;
}
function _M0DTPB6ResultGRPB3MapGssERP27dootask7formula12FormulaErrorE3Err(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRPB3MapGssERP27dootask7formula12FormulaErrorE3Err.prototype.$tag = 0;
function _M0DTPB6ResultGRPB3MapGssERP27dootask7formula12FormulaErrorE2Ok(param0) {
  this._0 = param0;
}
_M0DTPB6ResultGRPB3MapGssERP27dootask7formula12FormulaErrorE2Ok.prototype.$tag = 1;
function _M0TPB9ArrayViewGUssEE(param0, param1, param2) {
  this.buf = param0;
  this.start = param1;
  this.end = param2;
}
var _M0FP052String_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow = { method_0: _M0IP016_24default__implPB4Show6outputGsE, method_1: _M0IPC16string6StringPB4Show10to__string };
var _M0FP092moonbitlang_2fcore_2fbuiltin_2fStringBuilder_24as_24_40moonbitlang_2fcore_2fbuiltin_2eLogger = { method_0: _M0IPB13StringBuilderPB6Logger13write__string, method_1: _M0IP016_24default__implPB6Logger16write__substringGRPB13StringBuilderE, method_2: _M0IPB13StringBuilderPB6Logger11write__view, method_3: _M0IPB13StringBuilderPB6Logger11write__char, method_4: _M0IP016_24default__implPB6Logger28write__string__interpolationGRPB13StringBuilderE, method_5: _M0IP016_24default__implPB6Logger5writeGRPB13StringBuilderE };
var _M0FP049Int_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow = { method_0: _M0IP016_24default__implPB4Show6outputGiE, method_1: _M0IPC13int3IntPB4Show10to__string };
var _M0FPB18double__max__value = $i64_reinterpret_f64(9218868437227405311n);
var _M0FPB18double__min__value = $i64_reinterpret_f64(18442240474082181119n);
var _M0MPC16uint646UInt647mul__hiN4maskS322 = 4294967295n;
var _M0MPB4Iter4nextN6constrS367GUssEE = 0;
var _M0MPB4Iter4nextN6constrS368GUssEE = 0;
var _M0MPB4Iter4nextN6constrS391GcE = 0;
var _M0MPB4Iter4nextN6constrS392GcE = 0;
var _M0MPB4Iter4IterN6constrS411GUssEE = 0;
var _M0MPB4Iter4IterN6constrS429GcE = 0;
var _M0FPC16double14not__a__number = $i64_reinterpret_f64(9221120237041090561n);
var _M0FPC16double8infinity = $i64_reinterpret_f64(9218868437227405312n);
var _M0FPC16double13neg__infinity = $i64_reinterpret_f64(18442240474082181120n);
var _M0FPC28internal7strconv15range__err__str = "value out of range";
var _M0FPC28internal7strconv16syntax__err__str = "invalid syntax";
var _M0FPC28internal7strconv17min__19digit__int = 1000000000000000000n;
var _M0FPC28internal7strconv27eisel__lemire__pow10__table = [18054884314459144840n, 1671618768450675795n, 11284302696536965525n, 1044761730281672372n, 14105378370671206906n, 5917638181279478369n, 17631722963339008632n, 16620419763454123769n, 11019826852086880395n, 10387762352158827356n, 13774783565108600494n, 8373016921771146291n, 17218479456385750618n, 1242899115359157055n, 10761549660241094136n, 5388497965526861063n, 13451937075301367670n, 6735622456908576329n, 16814921344126709587n, 17642900107990496220n, 10509325840079193492n, 8720969558280366185n, 13136657300098991865n, 10901211947850457732n, 16420821625123739831n, 18238200953240460069n, 10263013515702337394n, 18316404623416369399n, 12828766894627921743n, 13672133742415685941n, 16035958618284902179n, 12478481159592219522n, 10022474136428063862n, 5493207715531443249n, 12528092670535079827n, 16089881681269079869n, 15660115838168849784n, 15500666083158961933n, 9787572398855531115n, 9687916301974351208n, 12234465498569413894n, 7498209359040551106n, 15293081873211767368n, 149389661945913074n, 9558176170757354605n, 93368538716195671n, 11947720213446693256n, 4728396691822632493n, 14934650266808366570n, 5910495864778290617n, 9334156416755229106n, 8305745933913819539n, 11667695520944036383n, 1158810380537498616n, 14584619401180045478n, 15283571030954036982n, 18230774251475056848n, 9881091751837770420n, 11394233907171910530n, 6175682344898606512n, 14242792383964888162n, 16942974967978033949n, 17803490479956110203n, 11955346673117766628n, 11127181549972568877n, 5166248661484910190n, 13908976937465711096n, 11069496845283525642n, 17386221171832138870n, 13836871056604407053n, 10866388232395086794n, 4036358391950366504n, 13582985290493858492n, 14268820026792733938n, 16978731613117323115n, 17836025033490917422n, 10611707258198326947n, 8841672636718129437n, 13264634072747908684n, 6440404777470273892n, 16580792590934885855n, 8050505971837842365n, 10362995369334303659n, 11949095260039733334n, 12953744211667879574n, 10324683056622278764n, 16192180264584849468n, 3682481783923072647n, 10120112665365530917n, 11524923151806696212n, 12650140831706913647n, 571095884476206553n, 15812676039633642058n, 14548927910877421904n, 9882922524771026286n, 13704765962725776594n, 12353653155963782858n, 7907585416552444934n, 15442066444954728573n, 661109733835780360n, 9651291528096705358n, 2719036592861056677n, 12064114410120881697n, 12622167777931096654n, 15080143012651102122n, 1942651667131707105n, 9425089382906938826n, 5825843310384704845n, 11781361728633673532n, 16505676174835656864n, 14726702160792091916n, 2185351144835019464n, 18408377700990114895n, 2731688931043774330n, 11505236063118821809n, 8624834609543440812n, 14381545078898527261n, 15392729280356688919n, 17976931348623159077n, 5405853545163697437n, 11235582092889474423n, 5684501474941004850n, 14044477616111843029n, 2493940825248868159n, 17555597020139803786n, 7729112049988473103n, 10972248137587377366n, 9442381049670183593n, 13715310171984221708n, 2579604275232953683n, 17144137714980277135n, 3224505344041192104n, 10715086071862673209n, 8932844867666826921n, 13393857589828341511n, 15777742103010921555n, 16742321987285426889n, 15110491610336264040n, 10463951242053391806n, 2526528228819083169n, 13079939052566739757n, 12381532322878629770n, 16349923815708424697n, 1641857348316123500n, 10218702384817765435n, 12555375888766046947n, 12773377981022206794n, 11082533842530170780n, 15966722476277758493n, 4629795266307937667n, 9979201547673599058n, 5199465050656154994n, 12474001934591998822n, 15722703350174969551n, 15592502418239998528n, 10430007150863936130n, 9745314011399999080n, 6518754469289960081n, 12181642514249998850n, 8148443086612450102n, 15227053142812498563n, 962181821410786819n, 9516908214257811601n, 16742264702877599426n, 11896135267822264502n, 7092772823314835570n, 14870169084777830627n, 18089338065998320271n, 9293855677986144142n, 8999993282035256217n, 11617319597482680178n, 2026619565689294464n, 14521649496853350222n, 11756646493966393888n, 18152061871066687778n, 5472436080603216552n, 11345038669416679861n, 8031958568804398249n, 14181298336770849826n, 14651634229432885715n, 17726622920963562283n, 9091170749936331336n, 11079139325602226427n, 3376138709496513133n, 13848924157002783033n, 18055231442152805128n, 17311155196253478792n, 8733981247408842698n, 10819471997658424245n, 5458738279630526686n, 13524339997073030306n, 11435108867965546262n, 16905424996341287883n, 5070514048102157020n, 10565890622713304927n, 863228270850154185n, 13207363278391631158n, 14914093393844856443n, 16509204097989538948n, 9419244705451294746n, 10318252561243461842n, 15110399977761835024n, 12897815701554327303n, 9664627935347517973n, 16122269626942909129n, 7469098900757009562n, 10076418516839318205n, 16197401859041600736n, 12595523146049147757n, 6411694268519837208n, 15744403932561434696n, 12626303854077184414n, 9840252457850896685n, 7891439908798240259n, 12300315572313620856n, 14475985904425188227n, 15375394465392026070n, 18094982380531485284n, 9609621540870016294n, 6697677969404790399n, 12012026926087520367n, 17595469498610763806n, 15015033657609400459n, 17382650854836066854n, 9384396036005875287n, 8558313775058847832n, 11730495045007344109n, 6086206200396171886n, 14663118806259180136n, 12219443768922602761n, 18328898507823975170n, 15274304711153253452n, 11455561567389984481n, 14158126462898171311n, 14319451959237480602n, 3862600023340550427n, 17899314949046850752n, 14051622066030463842n, 11187071843154281720n, 8782263791269039901n, 13983839803942852150n, 10977829739086299876n, 17479799754928565188n, 4498915137003099037n, 10924874846830353242n, 12035193997481712706n, 13656093558537941553n, 5820620459997365075n, 17070116948172426941n, 11887461593424094248n, 10668823092607766838n, 9735506505103752857n, 13336028865759708548n, 2946011094524915263n, 16670036082199635685n, 3682513868156144079n, 10418772551374772303n, 4607414176811284001n, 13023465689218465379n, 1147581702586717097n, 16279332111523081723n, 15269535183515560084n, 10174582569701926077n, 7237616480483531100n, 12718228212127407596n, 13658706619031801779n, 15897785265159259495n, 17073383273789752224n, 9936115790724537184n, 17588393573759676996n, 12420144738405671481n, 3538747893490044629n, 15525180923007089351n, 9035120885289943691n, 9703238076879430844n, 12564479580947296663n, 12129047596099288555n, 15705599476184120828n, 15161309495124110694n, 15020313326802763131n, 9475818434452569184n, 4776009810824339053n, 11844773043065711480n, 5970012263530423816n, 14805966303832139350n, 7462515329413029771n, 9253728939895087094n, 52386062455755702n, 11567161174868858867n, 9288854614924470436n, 14458951468586073584n, 6999382250228200141n, 18073689335732591980n, 8749227812785250177n, 11296055834832869987n, 14691639419845557168n, 14120069793541087484n, 13752863256379558556n, 17650087241926359355n, 17191079070474448196n, 11031304526203974597n, 8438581409832836170n, 13789130657754968246n, 15159912780718433117n, 17236413322193710308n, 9726518939043265588n, 10772758326371068942n, 15302446373756816800n, 13465947907963836178n, 9904685930341245193n, 16832434884954795223n, 3157485376071780683n, 10520271803096747014n, 8890957387685944783n, 13150339753870933768n, 1890324697752655170n, 16437924692338667210n, 2362905872190818963n, 10273702932711667006n, 6088502188546649756n, 12842128665889583757n, 16833999772538088003n, 16052660832361979697n, 7207441660390446292n, 10032913020226237310n, 16033866083812498692n, 12541141275282796638n, 10818960567910847557n, 15676426594103495798n, 4300328673033783639n, 9797766621314684873n, 16522763475928278486n, 12247208276643356092n, 6818396289628184396n, 15309010345804195115n, 8522995362035230495n, 9568131466127621947n, 3021029092058325107n, 11960164332659527433n, 17611344420355070096n, 14950205415824409292n, 8179122470161673908n, 9343878384890255807n, 14335323580705822000n, 11679847981112819759n, 13307468457454889596n, 14599809976391024699n, 12022649553391224092n, 18249762470488780874n, 10416625923311642211n, 11406101544055488046n, 11122077220497164286n, 14257626930069360058n, 4679224488766679549n, 17822033662586700072n, 15072402647813125244n, 11138771039116687545n, 9420251654883203278n, 13923463798895859431n, 16387000587031392001n, 17404329748619824289n, 15872064715361852097n, 10877706092887390181n, 3002511419460075705n, 13597132616109237726n, 8364825292752482535n, 16996415770136547158n, 1232659579085827361n, 10622759856335341973n, 14605470292210805812n, 13278449820419177467n, 4421779809981343554n, 16598062275523971834n, 915538744049291538n, 10373788922202482396n, 5183897733458195115n, 12967236152753102995n, 6479872166822743894n, 16209045190941378744n, 3488154190101041964n, 10130653244338361715n, 2180096368813151227n, 12663316555422952143n, 16560178516298602746n, 15829145694278690179n, 16088537126945865529n, 9893216058924181362n, 7749492695127472003n, 12366520073655226703n, 463493832054564196n, 15458150092069033378n, 14414425345350368957n, 9661343807543145861n, 13620701859271368502n, 12076679759428932327n, 3190819268807046916n, 15095849699286165408n, 17823582141290972357n, 9434906062053853380n, 11139738838306857723n, 11793632577567316725n, 13924673547883572154n, 14742040721959145907n, 3570783879572301480n, 18427550902448932383n, 18298537904747540562n, 11517219314030582739n, 18354115218108294707n, 14396524142538228424n, 18330958004207980480n, 17995655178172785531n, 4466953431550423984n, 11247284486357990957n, 486002885505321038n, 14059105607947488696n, 5219189625309039202n, 17573882009934360870n, 6523987031636299002n, 10983676256208975543n, 17912549950054850588n, 13729595320261219429n, 17779001419141175331n, 17161994150326524287n, 8388693718644305452n, 10726246343954077679n, 12160462601793772764n, 13407807929942597099n, 10588892233814828051n, 16759759912428246374n, 8624429273841147159n, 10474849945267653984n, 778582277723329070n, 13093562431584567480n, 973227847154161338n, 16366953039480709350n, 1216534808942701673n, 10229345649675443343n, 14595392310871352257n, 12786682062094304179n, 13632554370161802418n, 15983352577617880224n, 12429006944274865118n, 9989595361011175140n, 7768129340171790699n, 12486994201263968925n, 9710161675214738374n, 15608742751579961156n, 16749388112445810871n, 9755464219737475723n, 1244995533423855986n, 12194330274671844653n, 15391302472061983695n, 15242912843339805817n, 5404070034795315907n, 9526820527087378635n, 14906758817815542202n, 11908525658859223294n, 14021762503842039848n, 14885657073574029118n, 8303831092947774002n, 9303535670983768199n, 578208414664970847n, 11629419588729710248n, 14557818573613377271n, 14536774485912137810n, 18197273217016721589n, 18170968107390172263n, 13523219484416126178n, 11356855067118857664n, 15369541205401160717n, 14196068833898572081n, 765182433041899281n, 17745086042373215101n, 5568164059729762005n, 11090678776483259438n, 5785945546544795205n, 13863348470604074297n, 16455803970035769814n, 17329185588255092872n, 6734696907262548556n, 10830740992659433045n, 4209185567039092847n, 13538426240824291306n, 9873167977226253963n, 16923032801030364133n, 3118087934678041646n, 10576895500643977583n, 4254647968387469981n, 13221119375804971979n, 706623942056949572n, 16526399219756214973n, 14718337982853350677n, 10328999512347634358n, 11504804248497038125n, 12911249390434542948n, 5157633273766521849n, 16139061738043178685n, 6447041592208152311n, 10086913586276986678n, 6335244004343789146n, 12608641982846233347n, 17142427042284512241n, 15760802478557791684n, 16816347784428252397n, 9850501549098619803n, 1286845328412881940n, 12313126936373274753n, 15443614715798266137n, 15391408670466593442n, 5469460339465668959n, 9619630419041620901n, 8030098730593431003n, 12024538023802026126n, 14649309431669176658n, 15030672529752532658n, 9088264752731695015n, 9394170331095332911n, 10291851488884697288n, 11742712913869166139n, 8253128342678483706n, 14678391142336457674n, 5704724409920716729n, 18347988927920572092n, 16354277549255671720n, 11467493079950357558n, 998051431430019017n, 14334366349937946947n, 10470936326142299579n, 17917957937422433684n, 8476984389250486570n, 11198723710889021052n, 14521487280136329914n, 13998404638611276315n, 18151859100170412392n, 17498005798264095394n, 18078137856785627587n, 10936253623915059621n, 15910522178918405146n, 13670317029893824527n, 6053094668365842720n, 17087896287367280659n, 2954682317029915496n, 10679935179604550411n, 17987577512639554849n, 13349918974505688014n, 17872785872372055657n, 16687398718132110018n, 13117610303610293764n, 10429624198832568761n, 12810192458183821506n, 13037030248540710952n, 2177682517447613171n, 16296287810675888690n, 2722103146809516464n, 10185179881672430431n, 6313000485183335694n, 12731474852090538039n, 3279564588051781713n, 15914343565113172548n, 17934513790346890853n, 9946464728195732843n, 1985699082112030975n, 12433080910244666053n, 16317181907922202431n, 15541351137805832567n, 6561419329620589327n, 9713344461128645354n, 11018416108653950185n, 12141680576410806693n, 4549648098962661924n, 15177100720513508366n, 10298746142130715309n, 9485687950320942729n, 1825030320404309164n, 11857109937901178411n, 6892973918932774359n, 14821387422376473014n, 4004531380238580045n, 9263367138985295633n, 16337890167931276240n, 11579208923731619542n, 6587304654631931588n, 14474011154664524427n, 17457502855144690293n, 18092513943330655534n, 17210192550503474962n, 11307821214581659709n, 6144684325637283947n, 14134776518227074636n, 12292541425473992838n, 17668470647783843295n, 15365676781842491048n, 11042794154864902059n, 16521077016292638761n, 13803492693581127574n, 16039660251938410547n, 17254365866976409468n, 10826203278068237376n, 10783978666860255917n, 15989749085647424168n, 13479973333575319897n, 6152128301777116498n, 16849966666969149871n, 12301846395648783526n, 10531229166855718669n, 14606183024921571560n, 13164036458569648337n, 4422670725869800738n, 16455045573212060421n, 10140024425764638826n, 10284403483257537763n, 8643358275316593218n, 12855504354071922204n, 6192511825718353619n, 16069380442589902755n, 7740639782147942024n, 10043362776618689222n, 2532056854628769813n, 12554203470773361527n, 12388443105140738074n, 15692754338466701909n, 10873867862998534689n, 9807971461541688693n, 9102010423587778132n, 12259964326927110866n, 15989199047912110569n, 15324955408658888583n, 10763126773035362404n, 9578097130411805364n, 13644483260788183358n, 11972621413014756705n, 17055604075985229198n, 14965776766268445882n, 7484447039699372786n, 9353610478917778676n, 9289465418239495895n, 11692013098647223345n, 11611831772799369869n, 14615016373309029182n, 679731660717048624n, 18268770466636286477n, 10073036612751086588n, 11417981541647679048n, 8601490892183123069n, 14272476927059598810n, 10751863615228903837n, 17840596158824498513n, 4216457482181353988n, 11150372599265311570n, 14164500972431816002n, 13937965749081639463n, 8482254178684994195n, 17422457186352049329n, 5991131704928854840n, 10889035741470030830n, 15273672361649004035n, 13611294676837538538n, 9868718415206479236n, 17014118346046923173n, 3112525982153323237n, 10633823966279326983n, 4251171748059520975n, 13292279957849158729n, 702278666647013314n, 16615349947311448411n, 5489534351736154547n, 10384593717069655257n, 1125115960621402640n, 12980742146337069071n, 6018080969204141204n, 16225927682921336339n, 2910915193077788601n, 10141204801825835211n, 17960223060169475539n, 12676506002282294014n, 17838592806784456520n, 15845632502852867518n, 13074868971625794843n, 9903520314283042199n, 3560107088838733872n, 12379400392853802748n, 18285191916330581053n, 15474250491067253436n, 4409745821703674700n, 9671406556917033397n, 11979463175419572495n, 12089258196146291747n, 1139270913992301907n, 15111572745182864683n, 15259146697772541096n, 9444732965739290427n, 7231123676894144233n, 11805916207174113034n, 4427218577690292387n, 14757395258967641292n, 14757395258967641292n, 9223372036854775808n, 0n, 11529215046068469760n, 0n, 14411518807585587200n, 0n, 18014398509481984000n, 0n, 11258999068426240000n, 0n, 14073748835532800000n, 0n, 17592186044416000000n, 0n, 10995116277760000000n, 0n, 13743895347200000000n, 0n, 17179869184000000000n, 0n, 10737418240000000000n, 0n, 13421772800000000000n, 0n, 16777216000000000000n, 0n, 10485760000000000000n, 0n, 13107200000000000000n, 0n, 16384000000000000000n, 0n, 10240000000000000000n, 0n, 12800000000000000000n, 0n, 16000000000000000000n, 0n, 10000000000000000000n, 0n, 12500000000000000000n, 0n, 15625000000000000000n, 0n, 9765625000000000000n, 0n, 12207031250000000000n, 0n, 15258789062500000000n, 0n, 9536743164062500000n, 0n, 11920928955078125000n, 0n, 14901161193847656250n, 0n, 9313225746154785156n, 4611686018427387904n, 11641532182693481445n, 5764607523034234880n, 14551915228366851806n, 11817445422220181504n, 18189894035458564758n, 5548434740920451072n, 11368683772161602973n, 17302829768357445632n, 14210854715202003717n, 7793479155164643328n, 17763568394002504646n, 14353534962383192064n, 11102230246251565404n, 4359273333062107136n, 13877787807814456755n, 5449091666327633920n, 17347234759768070944n, 2199678564482154496n, 10842021724855044340n, 1374799102801346560n, 13552527156068805425n, 1718498878501683200n, 16940658945086006781n, 6759809616554491904n, 10587911840678754238n, 6530724019560251392n, 13234889800848442797n, 17386777061305090048n, 16543612251060553497n, 7898413271349198848n, 10339757656912845935n, 16465723340661719040n, 12924697071141057419n, 15970468157399760896n, 16155871338926321774n, 15351399178322313216n, 10097419586828951109n, 4982938468024057856n, 12621774483536188886n, 10840359103457460224n, 15777218104420236108n, 4327076842467049472n, 9860761315262647567n, 11927795063396681728n, 12325951644078309459n, 10298057810818464256n, 15407439555097886824n, 8260886245095692416n, 9629649721936179265n, 5163053903184807760n, 12037062152420224081n, 11065503397408397604n, 15046327690525280101n, 18443565265187884909n, 9403954806578300063n, 13833071299956122020n, 11754943508222875079n, 12679653106517764621n, 14693679385278593849n, 11237880364719817872n, 18367099231598242312n, 212292400617608628n, 11479437019748901445n, 132682750386005392n, 14349296274686126806n, 4777539456409894645n, 17936620343357658507n, 15195296357367144114n, 11210387714598536567n, 7191217214140771119n, 14012984643248170709n, 4377335499248575995n, 17516230804060213386n, 10083355392488107898n, 10947644252537633366n, 10913783138732455340n, 13684555315672041708n, 4418856886560793367n, 17105694144590052135n, 5523571108200991709n, 10691058840368782584n, 10369760970266701674n, 13363823550460978230n, 12962201212833377092n, 16704779438076222788n, 6979379479186945558n, 10440487148797639242n, 13585484211346616781n, 13050608935997049053n, 7758483227328495169n, 16313261169996311316n, 14309790052588006865n, 10195788231247694572n, 18166990819722280098n, 12744735289059618216n, 4261994450943298507n, 15930919111324522770n, 5327493063679123134n, 9956824444577826731n, 7941369183226839863n, 12446030555722283414n, 5315025460606161924n, 15557538194652854267n, 15867153862612478214n, 9723461371658033917n, 7611128154919104931n, 12154326714572542396n, 14125596212076269068n, 15192908393215677995n, 17656995265095336336n, 9495567745759798747n, 8729779031470891258n, 11869459682199748434n, 6300537770911226168n, 14836824602749685542n, 17099044250493808518n, 9273015376718553464n, 6075216638131242420n, 11591269220898191830n, 7594020797664053025n, 14489086526122739788n, 269153960225290473n, 18111358157653424735n, 336442450281613091n, 11319598848533390459n, 7127805559067090038n, 14149498560666738074n, 4298070930406474644n, 17686873200833422592n, 14595960699862869113n, 11054295750520889120n, 9122475437414293195n, 13817869688151111400n, 11403094296767866494n, 17272337110188889250n, 14253867870959833118n, 10795210693868055781n, 13520353437777283602n, 13494013367335069727n, 3065383741939440791n, 16867516709168837158n, 17666787732706464701n, 10542197943230523224n, 6430056314514152534n, 13177747429038154030n, 8037570393142690668n, 16472184286297692538n, 823590954573587527n, 10295115178936057836n, 5126430365035880108n, 12868893973670072295n, 6408037956294850135n, 16086117467087590369n, 3398361426941174765n, 10053823416929743980n, 13653190937906703988n, 12567279271162179975n, 17066488672383379985n, 15709099088952724969n, 16721424822051837077n, 9818186930595453106n, 3533361486141316317n, 12272733663244316382n, 13640073894531421205n, 15340917079055395478n, 7826720331309500698n, 9588073174409622174n, 280014188641050032n, 11985091468012027717n, 9573389772656088348n, 14981364335015034646n, 16578423234247498339n, 9363352709384396654n, 5749828502977298558n, 11704190886730495817n, 16410657665576399005n, 14630238608413119772n, 6678264026688335045n, 18287798260516399715n, 8347830033360418806n, 11429873912822749822n, 2911550761636567802n, 14287342391028437277n, 12862810488900485560n, 17859177988785546597n, 2243455055843443238n, 11161986242990966623n, 3708002419115845976n, 13952482803738708279n, 23317005467419566n, 17440603504673385348n, 13864204312116438170n, 10900377190420865842n, 17888499731927549664n, 13625471488026082303n, 13137252628054661272n, 17031839360032602879n, 11809879766640938686n, 10644899600020376799n, 14298703881791668535n, 13306124500025470999n, 13261693833812197764n, 16632655625031838749n, 11965431273837859301n, 10395409765644899218n, 9784237555362356015n, 12994262207056124023n, 3006924907348169211n, 16242827758820155028n, 17593714189467375226n, 10151767349262596893n, 1772699331562333708n, 12689709186578246116n, 6827560182880305039n, 15862136483222807645n, 8534450228600381299n, 9913835302014254778n, 7639874402088932264n, 12392294127517818473n, 326470965756389522n, 15490367659397273091n, 5019774725622874806n, 9681479787123295682n, 831516194300602802n, 12101849733904119602n, 10262767279730529310n, 15127312167380149503n, 3605087062808385830n, 9454570104612593439n, 9170708441896323000n, 11818212630765741799n, 6851699533943015846n, 14772765788457177249n, 3952938399001381903n, 9232978617785735780n, 13999801545444333449n, 11541223272232169725n, 17499751931805416812n, 14426529090290212157n, 8039631859474607303n, 18033161362862765196n, 14661225842770647033n, 11270725851789228247n, 18386638188586430203n, 14088407314736535309n, 18371611717305649850n, 17610509143420669137n, 9129456591349898601n, 11006568214637918210n, 17235125415662156385n, 13758210268297397763n, 12320534732722919674n, 17197762835371747204n, 10788982397476261688n, 10748601772107342002n, 15966486035277439363n, 13435752215134177503n, 10734735507242023396n, 16794690268917721879n, 8806733365625141341n, 10496681418073576174n, 12421737381156795194n, 13120851772591970218n, 6303799689591218185n, 16401064715739962772n, 17103121648843798539n, 10250665447337476733n, 1466078993672598279n, 12813331809171845916n, 6444284760518135752n, 16016664761464807395n, 8055355950647669691n, 10010415475915504622n, 2728754459941099604n, 12513019344894380777n, 12634315111781150314n, 15641274181117975972n, 1957835834444274180n, 9775796363198734982n, 10447019433382447170n, 12219745453998418728n, 3835402254873283155n, 15274681817498023410n, 4794252818591603944n, 9546676135936264631n, 7608094030047140369n, 11933345169920330789n, 4898431519131537557n, 14916681462400413486n, 10734725417341809851n, 9322925914000258429n, 2097517367411243253n, 11653657392500323036n, 7233582727691441970n, 14567071740625403795n, 9041978409614302462n, 18208839675781754744n, 6690786993590490174n, 11380524797363596715n, 4181741870994056359n, 14225655996704495894n, 615491320315182544n, 17782069995880619867n, 9992736187248753989n, 11113793747425387417n, 3939617107816777291n, 13892242184281734271n, 9536207403198359517n, 17365302730352167839n, 7308573235570561493n, 10853314206470104899n, 11485387299872682789n, 13566642758087631124n, 9745048106413465582n, 16958303447609538905n, 12181310133016831978n, 10598939654755961816n, 695789805494438130n, 13248674568444952270n, 869737256868047663n, 16560843210556190337n, 10310543607939835386n, 10350527006597618960n, 17973304801030866876n, 12938158758247023701n, 4019886927579031980n, 16172698447808779626n, 9636544677901177879n, 10107936529880487266n, 10634526442115624078n, 12634920662350609083n, 4069786015789754290n, 15793650827938261354n, 475546501309804958n, 9871031767461413346n, 4908902581746016003n, 12338789709326766682n, 15359500264037295811n, 15423487136658458353n, 9976003293191843956n, 9639679460411536470n, 17764217104313372233n, 12049599325514420588n, 12981899343536939483n, 15061999156893025735n, 16227374179421174354n, 9413749473058141084n, 17059637889779315827n, 11767186841322676356n, 2877803288514593168n, 14708983551653345445n, 3597254110643241460n, 18386229439566681806n, 9108253656731439729n, 11491393399729176129n, 1080972517029761926n, 14364241749661470161n, 5962901664714590312n, 17955302187076837701n, 12065313099320625794n, 11222063866923023563n, 9846663696289085073n, 14027579833653779454n, 7696643601933968437n, 17534474792067224318n, 397432465562684739n, 10959046745042015198n, 14083453346258841674n, 13698808431302518998n, 8380944645968776284n, 17123510539128148748n, 1252808770606194547n, 10702194086955092967n, 10006377518483647400n, 13377742608693866209n, 7896285879677171346n, 16722178260867332761n, 14482043368023852087n, 10451361413042082976n, 2133748077373825698n, 13064201766302603720n, 2667185096717282123n, 16330252207878254650n, 3333981370896602653n, 10206407629923909156n, 6695424375237764562n, 12758009537404886445n, 8369280469047205703n, 15947511921756108056n, 15073286604736395033n, 9967194951097567535n, 9420804127960246895n, 12458993688871959419n, 7164319141522920715n, 15573742111089949274n, 4343712908476262990n, 9733588819431218296n, 7326506586225052273n, 12166986024289022870n, 9158133232781315341n, 15208732530361278588n, 2224294504121868368n, 9505457831475799117n, 10613556101930943538n, 11881822289344748896n, 17878631145841067327n, 14852277861680936121n, 3901544858591782542n, 9282673663550585075n, 13967680582688333849n, 11603342079438231344n, 12847914709933029407n, 14504177599297789180n, 16059893387416286759n, 18130221999122236476n, 1628122660560806833n, 11331388749451397797n, 10240948699705280078n, 14164235936814247246n, 17412871893058988002n, 17705294921017809058n, 12542717829468959195n, 11065809325636130661n, 12450884661845487401n, 13832261657045163327n, 1728547772024695539n, 17290327071306454158n, 15995742770313033136n, 10806454419566533849n, 5385653213018257806n, 13508068024458167311n, 11343752534700210161n, 16885085030572709139n, 9568004649947874797n, 10553178144107943212n, 3674159897003727796n, 13191472680134929015n, 4592699871254659745n, 16489340850168661269n, 1129188820640936778n, 10305838031355413293n, 3011586022114279438n, 12882297539194266616n, 8376168546070237202n, 16102871923992833270n, 10470210682587796502n, 10064294952495520794n, 1932195658189984910n, 12580368690619400992n, 11638616609592256945n, 15725460863274251240n, 14548270761990321182n, 9828413039546407025n, 9092669226243950738n, 12285516299433008781n, 15977522551232326327n, 15356895374291260977n, 6136845133758244197n, 9598059608932038110n, 15364743254667372383n, 11997574511165047638n, 9982557031479439671n, 14996968138956309548n, 3254824252494523781n, 9373105086847693467n, 11257637194663853171n, 11716381358559616834n, 9460360474902428559n, 14645476698199521043n, 2602078556773259891n, 18306845872749401303n, 17087656251248738576n, 11441778670468375814n, 17597314184671543466n, 14302223338085469768n, 12773270693984653525n, 17877779172606837210n, 15966588367480816906n, 11173611982879273256n, 14590803748102898470n, 13967014978599091570n, 18238504685128623088n, 17458768723248864463n, 13574758819556003052n, 10911730452030540289n, 15401753289863583763n, 13639663065038175362n, 5417133557047315992n, 17049578831297719202n, 15994788983163920798n, 10655986769561074501n, 14608429132904838403n, 13319983461951343127n, 4425478360848884291n, 16649979327439178909n, 920161932633717460n, 10406237079649486818n, 2880944217109767365n, 13007796349561858522n, 12824552308241985014n, 16259745436952323153n, 6807318348447705459n, 10162340898095201970n, 15783789013848285672n, 12702926122619002463n, 10506364230455581282n, 15878657653273753079n, 8521269269642088699n, 9924161033296095674n, 12243322321167387293n, 12405201291620119593n, 6080780864604458308n, 15506501614525149491n, 12212662099182960789n, 9691563509078218432n, 5327070802775656541n, 12114454386347773040n, 6658838503469570676n, 15143067982934716300n, 8323548129336963345n, 9464417489334197687n, 14425589617690377899n, 11830521861667747109n, 13420301003685584469n, 14788152327084683887n, 2940318199324816875n, 9242595204427927429n, 8755227902219092403n, 11553244005534909286n, 15555720896201253407n, 14441555006918636608n, 10221279083396790951n, 18051943758648295760n, 12776598854245988689n, 11282464849155184850n, 7985374283903742931n, 14103081061443981063n, 758345818024902856n, 17628851326804976328n, 14782990327813292282n, 11018032079253110205n, 9239368954883307676n, 13772540099066387756n, 16160897212031522499n, 17215675123832984696n, 1754377441329851508n, 10759796952395615435n, 1096485900831157192n, 13449746190494519293n, 15205665431321110202n, 16812182738118149117n, 5172023733869224041n, 10507614211323843198n, 5538357842881958977n, 13134517764154803997n, 16146319340457224530n, 16418147205193504997n, 6347841120289366950n, 10261342003245940623n, 6273243709394548296n, 12826677504057425779n, 3229868618315797466n, 16033346880071782223n, 17872393828176910545n, 10020841800044863889n, 18087775170251650946n, 12526052250056079862n, 8774660907532399971n, 15657565312570099828n, 1744954097560724156n, 9785978320356312392n, 10313968347830228405n, 12232472900445390490n, 12892460434787785506n, 15290591125556738113n, 6892203506629956075n, 9556619453472961320n, 15836842237712192307n, 11945774316841201651n, 1349308723430688768n, 14932217896051502063n, 15521693959570524672n, 9332636185032188789n, 16618587752372659776n, 11665795231290235987n, 6938176635183661008n, 14582244039112794984n, 4061034775552188356n, 18227805048890993730n, 5076293469440235445n, 11392378155556871081n, 7784369436827535057n, 14240472694446088851n, 14342147814461806725n, 17800590868057611064n, 13315998749649870503n, 11125369292536006915n, 8322499218531169064n, 13906711615670008644n, 5791438004736573426n, 17383389519587510805n, 7239297505920716783n, 10864618449742194253n, 6830403950414141941n, 13580773062177742816n, 13149690956445065330n, 16975966327722178520n, 16437113695556331663n, 10609978954826361575n, 10273196059722707289n, 13262473693532951969n, 8229809056225996208n, 16578092116916189961n, 14898947338709883164n, 10361307573072618726n, 2394313059052595121n, 12951634466340773407n, 12216263360670519709n, 16189543082925966759n, 10658643182410761733n, 10118464426828729224n, 13579181016647807939n, 12648080533535911530n, 16973976270809759924n, 15810100666919889413n, 11994098301657424097n, 9881312916824930883n, 9802154447749584012n, 12351641146031163604n, 7641007041259592112n, 15439551432538954505n, 9551258801574490140n, 9649719645336846565n, 17498751797052526097n, 12062149556671058207n, 8038381691033493909n, 15077686945838822759n, 5436291095364479483n];
var _M0FPC28internal7strconv12double__info = new _M0TPC28internal7strconv9FloatInfo(52, 11, -1023);
var _M0FPC28internal7strconv25min__exponent__fast__path = 18446744073709551594n;
var _M0FPC28internal7strconv25max__exponent__fast__path = 22n;
var _M0FPC28internal7strconv36max__exponent__disguised__fast__path = 37n;
var _M0FPC28internal7strconv25max__mantissa__fast__path = 9007199254740992n;
var _M0FPC28internal7strconv6powtab = [1, 3, 6, 9, 13, 16, 19, 23, 26, 29, 33, 36, 39, 43, 46, 49, 53, 56, 59];
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1868 = { _0: 0, _1: "" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1869 = { _0: 1, _1: "5" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1870 = { _0: 1, _1: "25" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1871 = { _0: 1, _1: "125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1872 = { _0: 2, _1: "625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1873 = { _0: 2, _1: "3125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1874 = { _0: 2, _1: "15625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1875 = { _0: 3, _1: "78125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1876 = { _0: 3, _1: "390625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1877 = { _0: 3, _1: "1953125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1878 = { _0: 4, _1: "9765625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1879 = { _0: 4, _1: "48828125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1880 = { _0: 4, _1: "244140625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1881 = { _0: 4, _1: "1220703125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1882 = { _0: 5, _1: "6103515625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1883 = { _0: 5, _1: "30517578125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1884 = { _0: 5, _1: "152587890625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1885 = { _0: 6, _1: "762939453125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1886 = { _0: 6, _1: "3814697265625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1887 = { _0: 6, _1: "19073486328125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1888 = { _0: 7, _1: "95367431640625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1889 = { _0: 7, _1: "476837158203125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1890 = { _0: 7, _1: "2384185791015625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1891 = { _0: 7, _1: "11920928955078125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1892 = { _0: 8, _1: "59604644775390625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1893 = { _0: 8, _1: "298023223876953125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1894 = { _0: 8, _1: "1490116119384765625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1895 = { _0: 9, _1: "7450580596923828125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1896 = { _0: 9, _1: "37252902984619140625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1897 = { _0: 9, _1: "186264514923095703125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1898 = { _0: 10, _1: "931322574615478515625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1899 = { _0: 10, _1: "4656612873077392578125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1900 = { _0: 10, _1: "23283064365386962890625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1901 = { _0: 10, _1: "116415321826934814453125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1902 = { _0: 11, _1: "582076609134674072265625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1903 = { _0: 11, _1: "2910383045673370361328125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1904 = { _0: 11, _1: "14551915228366851806640625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1905 = { _0: 12, _1: "72759576141834259033203125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1906 = { _0: 12, _1: "363797880709171295166015625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1907 = { _0: 12, _1: "1818989403545856475830078125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1908 = { _0: 13, _1: "9094947017729282379150390625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1909 = { _0: 13, _1: "45474735088646411895751953125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1910 = { _0: 13, _1: "227373675443232059478759765625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1911 = { _0: 13, _1: "1136868377216160297393798828125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1912 = { _0: 14, _1: "5684341886080801486968994140625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1913 = { _0: 14, _1: "28421709430404007434844970703125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1914 = { _0: 14, _1: "142108547152020037174224853515625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1915 = { _0: 15, _1: "710542735760100185871124267578125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1916 = { _0: 15, _1: "3552713678800500929355621337890625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1917 = { _0: 15, _1: "17763568394002504646778106689453125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1918 = { _0: 16, _1: "88817841970012523233890533447265625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1919 = { _0: 16, _1: "444089209850062616169452667236328125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1920 = { _0: 16, _1: "2220446049250313080847263336181640625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1921 = { _0: 16, _1: "11102230246251565404236316680908203125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1922 = { _0: 17, _1: "55511151231257827021181583404541015625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1923 = { _0: 17, _1: "277555756156289135105907917022705078125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1924 = { _0: 17, _1: "1387778780781445675529539585113525390625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1925 = { _0: 18, _1: "6938893903907228377647697925567626953125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1926 = { _0: 18, _1: "34694469519536141888238489627838134765625" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1927 = { _0: 18, _1: "173472347597680709441192448139190673828125" };
var _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1928 = { _0: 19, _1: "867361737988403547205962240695953369140625" };
var _M0FPC28internal7strconv19left__shift__cheats = [_M0FPC28internal7strconv19left__shift__cheatsN5tupleS1868, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1869, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1870, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1871, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1872, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1873, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1874, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1875, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1876, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1877, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1878, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1879, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1880, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1881, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1882, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1883, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1884, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1885, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1886, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1887, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1888, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1889, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1890, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1891, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1892, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1893, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1894, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1895, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1896, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1897, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1898, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1899, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1900, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1901, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1902, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1903, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1904, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1905, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1906, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1907, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1908, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1909, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1910, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1911, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1912, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1913, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1914, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1915, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1916, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1917, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1918, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1919, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1920, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1921, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1922, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1923, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1924, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1925, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1926, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1927, _M0FPC28internal7strconv19left__shift__cheatsN5tupleS1928];
var _M0FPC28internal7strconv10int__pow10 = [1n, 10n, 100n, 1000n, 10000n, 100000n, 1000000n, 10000000n, 100000000n, 1000000000n, 10000000000n, 100000000000n, 1000000000000n, 10000000000000n, 100000000000000n, 1000000000000000n];
var _M0FPC28internal7strconv5table = [1, 10, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000, 1000000000, 10000000000, 100000000000, 1e+12, 1e+13, 1e+14, 1e+15, 1e+16, 1e+17, 1e+18, 1e+19, 1e+20, 1e+21, 1e+22, 0, 0, 0, 0, 0, 0, 0, 0, 0];
var _M0FPC28internal7strconv12checked__mulN6constrS2094 = 0n;
var _M0FPC14json4null = _M0DTPC14json4Json4Null__;
var _M0FPC14json17int__pow10__table = [1n, 10n, 100n, 1000n, 10000n, 100000n, 1000000n, 10000000n, 100000000n, 1000000000n, 10000000000n, 100000000000n, 1000000000000n, 10000000000000n, 100000000000000n, 1000000000000000n];
var _M0FPC14json12pow10__table = [1, 10, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000, 1000000000, 10000000000, 100000000000, 1e+12, 1e+13, 1e+14, 1e+15, 1e+16, 1e+17, 1e+18, 1e+19, 1e+20, 1e+21, 1e+22, 0, 0, 0, 0, 0, 0, 0, 0, 0];
var _M0FPC14json12checked__mulN6constrS2388 = 0n;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3071 = new _M0DTP27dootask7formula9AritySpec5Exact(3);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3072 = _M0FP27dootask7formula19lookup__func__arityN6constrS3071;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3073 = new _M0DTP27dootask7formula9AritySpec5Exact(1);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3074 = _M0FP27dootask7formula19lookup__func__arityN6constrS3073;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3075 = new _M0DTP27dootask7formula9AritySpec5Exact(0);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3076 = _M0FP27dootask7formula19lookup__func__arityN6constrS3075;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3077 = new _M0DTP27dootask7formula9AritySpec5Range(1, 2);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3078 = _M0FP27dootask7formula19lookup__func__arityN6constrS3077;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3079 = new _M0DTP27dootask7formula9AritySpec5Exact(1);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3080 = _M0FP27dootask7formula19lookup__func__arityN6constrS3079;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3081 = new _M0DTP27dootask7formula9AritySpec3Min(1);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3082 = _M0FP27dootask7formula19lookup__func__arityN6constrS3081;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3083 = new _M0DTP27dootask7formula9AritySpec5Exact(1);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3084 = _M0FP27dootask7formula19lookup__func__arityN6constrS3083;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3085 = new _M0DTP27dootask7formula9AritySpec3Min(1);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3086 = _M0FP27dootask7formula19lookup__func__arityN6constrS3085;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3087 = new _M0DTP27dootask7formula9AritySpec5Exact(2);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3088 = _M0FP27dootask7formula19lookup__func__arityN6constrS3087;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3089 = new _M0DTP27dootask7formula9AritySpec5Exact(1);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3090 = _M0FP27dootask7formula19lookup__func__arityN6constrS3089;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3091 = new _M0DTP27dootask7formula9AritySpec5Range(1, 2);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3092 = _M0FP27dootask7formula19lookup__func__arityN6constrS3091;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3093 = new _M0DTP27dootask7formula9AritySpec3Min(1);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3094 = _M0FP27dootask7formula19lookup__func__arityN6constrS3093;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3095 = new _M0DTP27dootask7formula9AritySpec5Range(2, 3);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3096 = _M0FP27dootask7formula19lookup__func__arityN6constrS3095;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3097 = new _M0DTP27dootask7formula9AritySpec7EvenMin(2);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3098 = _M0FP27dootask7formula19lookup__func__arityN6constrS3097;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3099 = new _M0DTP27dootask7formula9AritySpec5Exact(2);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3100 = _M0FP27dootask7formula19lookup__func__arityN6constrS3099;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3101 = new _M0DTP27dootask7formula9AritySpec3Min(3);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3102 = _M0FP27dootask7formula19lookup__func__arityN6constrS3101;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3103 = new _M0DTP27dootask7formula9AritySpec5Exact(2);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3104 = _M0FP27dootask7formula19lookup__func__arityN6constrS3103;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3105 = new _M0DTP27dootask7formula9AritySpec5Exact(3);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3106 = _M0FP27dootask7formula19lookup__func__arityN6constrS3105;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3107 = new _M0DTP27dootask7formula9AritySpec5Exact(4);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3108 = _M0FP27dootask7formula19lookup__func__arityN6constrS3107;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3109 = new _M0DTP27dootask7formula9AritySpec5Range(3, 4);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3110 = _M0FP27dootask7formula19lookup__func__arityN6constrS3109;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3111 = new _M0DTP27dootask7formula9AritySpec5Range(2, 3);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3112 = _M0FP27dootask7formula19lookup__func__arityN6constrS3111;
var _M0FP27dootask7formula19lookup__func__arityN6constrS3113 = new _M0DTP27dootask7formula9AritySpec5Exact(2);
var _M0FP27dootask7formula19lookup__func__arityN6constrS3114 = _M0FP27dootask7formula19lookup__func__arityN6constrS3113;
var _M0FP27dootask7formula15list__functionsN6recordS3468 = new _M0TP27dootask7formula8FuncMeta("SUM", "Math", "SUM(n1, [n2, ...])", "Sum all numeric arguments (ignoring empty values).");
var _M0FP27dootask7formula15list__functionsN6recordS3469 = new _M0TP27dootask7formula8FuncMeta("AVG", "Math", "AVG(n1, [n2, ...])", "Arithmetic mean of numeric arguments (alias: AVERAGE).");
var _M0FP27dootask7formula15list__functionsN6recordS3470 = new _M0TP27dootask7formula8FuncMeta("AVERAGE", "Math", "AVERAGE(n1, [n2, ...])", "Arithmetic mean of numeric arguments (alias of AVG).");
var _M0FP27dootask7formula15list__functionsN6recordS3471 = new _M0TP27dootask7formula8FuncMeta("MIN", "Math", "MIN(n1, [n2, ...])", "Minimum numeric value among arguments.");
var _M0FP27dootask7formula15list__functionsN6recordS3472 = new _M0TP27dootask7formula8FuncMeta("MAX", "Math", "MAX(n1, [n2, ...])", "Maximum numeric value among arguments.");
var _M0FP27dootask7formula15list__functionsN6recordS3473 = new _M0TP27dootask7formula8FuncMeta("ROUND", "Math", "ROUND(num, [digits])", "Round a number to the specified decimal places (default 0).");
var _M0FP27dootask7formula15list__functionsN6recordS3474 = new _M0TP27dootask7formula8FuncMeta("FLOOR", "Math", "FLOOR(num, [significance])", "Round down to nearest integer or multiple of significance.");
var _M0FP27dootask7formula15list__functionsN6recordS3475 = new _M0TP27dootask7formula8FuncMeta("CEIL", "Math", "CEIL(num, [significance])", "Round up to nearest integer or multiple of significance (alias: CEILING).");
var _M0FP27dootask7formula15list__functionsN6recordS3476 = new _M0TP27dootask7formula8FuncMeta("CEILING", "Math", "CEILING(num, [significance])", "Round up to nearest integer or multiple of significance (alias of CEIL).");
var _M0FP27dootask7formula15list__functionsN6recordS3477 = new _M0TP27dootask7formula8FuncMeta("ABS", "Math", "ABS(num)", "Return the absolute value of a number.");
var _M0FP27dootask7formula15list__functionsN6recordS3478 = new _M0TP27dootask7formula8FuncMeta("INT", "Math", "INT(num)", "Round a number down to the nearest integer.");
var _M0FP27dootask7formula15list__functionsN6recordS3479 = new _M0TP27dootask7formula8FuncMeta("MOD", "Math", "MOD(dividend, divisor)", "Return the Euclidean remainder after division.");
var _M0FP27dootask7formula15list__functionsN6recordS3480 = new _M0TP27dootask7formula8FuncMeta("POWER", "Math", "POWER(base, exponent)", "Raise base to the power of exponent.");
var _M0FP27dootask7formula15list__functionsN6recordS3481 = new _M0TP27dootask7formula8FuncMeta("SQRT", "Math", "SQRT(num)", "Return the non-negative square root of a number.");
var _M0FP27dootask7formula15list__functionsN6recordS3482 = new _M0TP27dootask7formula8FuncMeta("COUNT", "Math", "COUNT(v1, [v2, ...])", "Count the number of numeric arguments.");
var _M0FP27dootask7formula15list__functionsN6recordS3483 = new _M0TP27dootask7formula8FuncMeta("COUNTA", "Math", "COUNTA(v1, [v2, ...])", "Count the number of non-empty arguments.");
var _M0FP27dootask7formula15list__functionsN6recordS3484 = new _M0TP27dootask7formula8FuncMeta("IF", "Logic", "IF(condition, then_value, [else_value])", "Return then_value when condition is truthy, else else_value (lazy).");
var _M0FP27dootask7formula15list__functionsN6recordS3485 = new _M0TP27dootask7formula8FuncMeta("IFS", "Logic", "IFS(cond1, val1, [cond2, val2, ...])", "Evaluate condition/value pairs in order and return the first match (lazy).");
var _M0FP27dootask7formula15list__functionsN6recordS3486 = new _M0TP27dootask7formula8FuncMeta("AND", "Logic", "AND(cond1, [cond2, ...])", "Return TRUE if all conditions are truthy (short-circuiting).");
var _M0FP27dootask7formula15list__functionsN6recordS3487 = new _M0TP27dootask7formula8FuncMeta("OR", "Logic", "OR(cond1, [cond2, ...])", "Return TRUE if any condition is truthy (short-circuiting).");
var _M0FP27dootask7formula15list__functionsN6recordS3488 = new _M0TP27dootask7formula8FuncMeta("NOT", "Logic", "NOT(cond)", "Return the logical negation of a condition.");
var _M0FP27dootask7formula15list__functionsN6recordS3489 = new _M0TP27dootask7formula8FuncMeta("EMPTY", "Logic", "EMPTY(value)", "Return TRUE if value is empty or empty string (alias: ISBLANK).");
var _M0FP27dootask7formula15list__functionsN6recordS3490 = new _M0TP27dootask7formula8FuncMeta("ISBLANK", "Logic", "ISBLANK(value)", "Return TRUE if value is empty or empty string (alias of EMPTY).");
var _M0FP27dootask7formula15list__functionsN6recordS3491 = new _M0TP27dootask7formula8FuncMeta("COALESCE", "Logic", "COALESCE(v1, [v2, ...])", "Return the first non-blank value (alias: IFBLANK).");
var _M0FP27dootask7formula15list__functionsN6recordS3492 = new _M0TP27dootask7formula8FuncMeta("IFBLANK", "Logic", "IFBLANK(v1, [v2, ...])", "Return the first non-blank value (alias of COALESCE).");
var _M0FP27dootask7formula15list__functionsN6recordS3493 = new _M0TP27dootask7formula8FuncMeta("IFERROR", "Logic", "IFERROR(expr, fallback)", "Return expr unless it produces an error, in which case return fallback.");
var _M0FP27dootask7formula15list__functionsN6recordS3494 = new _M0TP27dootask7formula8FuncMeta("SWITCH", "Logic", "SWITCH(expr, case1, val1, ..., [default])", "Match expr against cases and return the corresponding value.");
var _M0FP27dootask7formula15list__functionsN6recordS3495 = new _M0TP27dootask7formula8FuncMeta("CONCAT", "Text", "CONCAT(v1, [v2, ...])", "Concatenate values into a single string (alias: CONCATENATE).");
var _M0FP27dootask7formula15list__functionsN6recordS3496 = new _M0TP27dootask7formula8FuncMeta("CONCATENATE", "Text", "CONCATENATE(v1, [v2, ...])", "Concatenate values into a single string (alias of CONCAT).");
var _M0FP27dootask7formula15list__functionsN6recordS3497 = new _M0TP27dootask7formula8FuncMeta("LEN", "Text", "LEN(text)", "Return the Unicode character length of text.");
var _M0FP27dootask7formula15list__functionsN6recordS3498 = new _M0TP27dootask7formula8FuncMeta("LEFT", "Text", "LEFT(text, [count])", "Return the first count Unicode characters of text (default 1).");
var _M0FP27dootask7formula15list__functionsN6recordS3499 = new _M0TP27dootask7formula8FuncMeta("RIGHT", "Text", "RIGHT(text, [count])", "Return the last count Unicode characters of text (default 1).");
var _M0FP27dootask7formula15list__functionsN6recordS3500 = new _M0TP27dootask7formula8FuncMeta("MID", "Text", "MID(text, start, count)", "Extract count Unicode characters from text starting at 1-based start.");
var _M0FP27dootask7formula15list__functionsN6recordS3501 = new _M0TP27dootask7formula8FuncMeta("UPPER", "Text", "UPPER(text)", "Convert text to uppercase.");
var _M0FP27dootask7formula15list__functionsN6recordS3502 = new _M0TP27dootask7formula8FuncMeta("LOWER", "Text", "LOWER(text)", "Convert text to lowercase.");
var _M0FP27dootask7formula15list__functionsN6recordS3503 = new _M0TP27dootask7formula8FuncMeta("TRIM", "Text", "TRIM(text)", "Strip leading and trailing whitespace from text.");
var _M0FP27dootask7formula15list__functionsN6recordS3504 = new _M0TP27dootask7formula8FuncMeta("CONTAINS", "Text", "CONTAINS(text, search)", "Return TRUE if text contains search substring.");
var _M0FP27dootask7formula15list__functionsN6recordS3505 = new _M0TP27dootask7formula8FuncMeta("REPLACE", "Text", "REPLACE(text, start, count, replacement)", "Replace count Unicode characters at 1-based start with replacement.");
var _M0FP27dootask7formula15list__functionsN6recordS3506 = new _M0TP27dootask7formula8FuncMeta("SUBSTITUTE", "Text", "SUBSTITUTE(text, old, new, [instance])", "Replace occurrences of old with new (all or Nth instance).");
var _M0FP27dootask7formula15list__functionsN6recordS3507 = new _M0TP27dootask7formula8FuncMeta("SPLIT", "Text", "SPLIT(text, separator, [index])", "Split text by separator; returns 1-based index item or JSON array string.");
var _M0FP27dootask7formula15list__functionsN6recordS3508 = new _M0TP27dootask7formula8FuncMeta("TEXT", "Text", "TEXT(value, [format])", "Format a number, date, or value as text.");
var _M0FP27dootask7formula15list__functionsN6recordS3509 = new _M0TP27dootask7formula8FuncMeta("VALUE", "Text", "VALUE(text)", "Parse a numeric or percentage string into a number.");
var _M0FP27dootask7formula15list__functionsN6recordS3510 = new _M0TP27dootask7formula8FuncMeta("TODAY", "Date", "TODAY()", "Return current UTC date as ISO YYYY-MM-DD.");
var _M0FP27dootask7formula15list__functionsN6recordS3511 = new _M0TP27dootask7formula8FuncMeta("NOW", "Date", "NOW()", "Return current UTC datetime as ISO YYYY-MM-DDTHH:MM:SSZ.");
var _M0FP27dootask7formula15list__functionsN6recordS3512 = new _M0TP27dootask7formula8FuncMeta("YEAR", "Date", "YEAR(date)", "Extract the 4-digit year from a date or epoch ms.");
var _M0FP27dootask7formula15list__functionsN6recordS3513 = new _M0TP27dootask7formula8FuncMeta("MONTH", "Date", "MONTH(date)", "Extract the month (1-12) from a date or epoch ms.");
var _M0FP27dootask7formula15list__functionsN6recordS3514 = new _M0TP27dootask7formula8FuncMeta("DAY", "Date", "DAY(date)", "Extract the day of month (1-31) from a date or epoch ms.");
var _M0FP27dootask7formula15list__functionsN6recordS3515 = new _M0TP27dootask7formula8FuncMeta("DATEDIF", "Date", "DATEDIF(start_date, end_date, unit)", "Difference between two dates in 'D' (days), 'M' (months), or 'Y' (years).");
var _M0FP27dootask7formula15list__functionsN6recordS3516 = new _M0TP27dootask7formula8FuncMeta("DATEADD", "Date", "DATEADD(date, amount, unit)", "Add amount of 'D', 'W', 'M', or 'Y' to a date.");
var _M0FP27dootask7formula15list__functionsN6recordS3517 = new _M0TP27dootask7formula8FuncMeta("FORMAT_DATE", "Date", "FORMAT_DATE(date, pattern)", "Format a date using tokens YYYY, YY, MM, M, DD, D, HH, H, mm, m, ss, s.");
var _M0FP27dootask7formula9fn__countN6constrS4126 = new _M0DTP27dootask7formula12FormulaError10ArityError("COUNT", ">=1", 0);
var _M0FP27dootask7formula9fn__countN6constrS4127 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula9fn__countN6constrS4126);
var _M0FP27dootask7formula10fn__countaN6constrS4137 = new _M0DTP27dootask7formula12FormulaError10ArityError("COUNTA", ">=1", 0);
var _M0FP27dootask7formula10fn__countaN6constrS4138 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula10fn__countaN6constrS4137);
var _M0FPB4seed = _M0FPB12random__seed();
var _M0MP27dootask7formula12FormulaError7messageN6recordS2912 = new _M0TPC16string10StringView(" -> ", 0, 4);
var _M0MP27dootask7formula5Value8to__jsonN6constrS2959 = new _M0DTP27dootask7formula12FormulaError9TypeError("Non-finite number");
var _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3295 = 6;
var _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3296 = 7;
var _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3297 = 8;
var _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3298 = 9;
var _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3299 = 10;
var _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3300 = 11;
var _M0MP27dootask7formula6Parser15parse__additiveN6constrS3331 = 0;
var _M0MP27dootask7formula6Parser15parse__additiveN6constrS3332 = 1;
var _M0MP27dootask7formula6Parser21parse__multiplicativeN6constrS3350 = 2;
var _M0MP27dootask7formula6Parser21parse__multiplicativeN6constrS3351 = 3;
var _M0MP27dootask7formula6Parser21parse__multiplicativeN6constrS3352 = 4;
var _M0FPC28internal7strconv17parse__scientificN8exp__numS1966 = 0n;
var _M0FP27dootask7formula8tokenizeN6constrS3191 = new _M0DTP27dootask7formula9TokenKind4Bool(true);
var _M0FP27dootask7formula8tokenizeN6constrS3192 = new _M0DTP27dootask7formula9TokenKind4Bool(false);
var _M0FP27dootask7formula14parse__formulaN6constrS3432 = new _M0DTP27dootask7formula12FormulaError11SyntaxError(0, "Empty formula");
var _M0FP27dootask7formula14parse__formulaN6constrS3433 = new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_M0FP27dootask7formula14parse__formulaN6constrS3432);
var _M0FP27dootask7formula15compare__valuesN6constrS4153 = new _M0DTP27dootask7formula12FormulaError9TypeError("Cannot compare values of incompatible types");
var _M0FP27dootask7formula15compare__valuesN6constrS4154 = new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE3Err(_M0FP27dootask7formula15compare__valuesN6constrS4153);
var _M0FP27dootask7formula15compare__valuesN6constrS4155 = new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE2Ok(0);
var _M0MP27dootask7formula5Value8to__boolN6constrS3044 = new _M0DTPB6ResultGbRP27dootask7formula12FormulaErrorE2Ok(false);
var _M0MPC16string6String4trimN6recordS897 = new _M0TPC16string10StringView("\t\n\r ", 0, 4);
var _M0MP27dootask7formula5Value10to__numberN6constrS3026 = new _M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE2Ok(0);
var _M0MP27dootask7formula5Value10to__numberN6constrS3027 = new _M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE2Ok(1);
var _M0MP27dootask7formula5Value10to__numberN6constrS3028 = new _M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE2Ok(0);
var _M0MP27dootask7formula5Value10to__numberN6constrS3029 = new _M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE2Ok(0);
var _M0FP27dootask7formula18parse__date__valueN6constrS3893 = new _M0DTP27dootask7formula12FormulaError9TypeError("Invalid numeric timestamp");
var _M0FP27dootask7formula18parse__date__valueN6constrS3894 = new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(_M0FP27dootask7formula18parse__date__valueN6constrS3893);
var _M0FP27dootask7formula18parse__date__valueN6constrS3895 = new _M0DTP27dootask7formula12FormulaError9TypeError("Empty value is not a valid date");
var _M0FP27dootask7formula18parse__date__valueN6constrS3896 = new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(_M0FP27dootask7formula18parse__date__valueN6constrS3895);
var _M0FP27dootask7formula18parse__date__valueN6constrS3897 = new _M0DTP27dootask7formula12FormulaError9TypeError("Boolean value is not a valid date");
var _M0FP27dootask7formula18parse__date__valueN6constrS3898 = new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(_M0FP27dootask7formula18parse__date__valueN6constrS3897);
var _M0FP27dootask7formula9fn__rightN6constrS3555 = new _M0DTP27dootask7formula12FormulaError9TypeError("RIGHT count must be non-negative");
var _M0FP27dootask7formula9fn__rightN6constrS3556 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula9fn__rightN6constrS3555);
var _M0FP27dootask7formula9fn__valueN6constrS3951 = new _M0DTP27dootask7formula5Value3Num(0);
var _M0FP27dootask7formula9fn__valueN6constrS3952 = new _M0DTP27dootask7formula5Value3Num(1);
var _M0FP27dootask7formula9fn__valueN6constrS3953 = new _M0DTP27dootask7formula5Value3Num(0);
var _M0FP27dootask7formula8fn__sqrtN6constrS4118 = new _M0DTP27dootask7formula12FormulaError9TypeError("SQRT of negative number");
var _M0FP27dootask7formula8fn__sqrtN6constrS4119 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula8fn__sqrtN6constrS4118);
var _M0FP27dootask7formula7fn__minN6constrS4002 = new _M0DTP27dootask7formula12FormulaError10ArityError("MIN", ">=1", 0);
var _M0FP27dootask7formula7fn__minN6constrS4003 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula7fn__minN6constrS4002);
var _M0MPC16string10StringView4findN6constrS624 = 0;
var _M0FP27dootask7formula8fn__leftN6constrS3541 = new _M0DTP27dootask7formula12FormulaError9TypeError("LEFT count must be non-negative");
var _M0FP27dootask7formula8fn__leftN6constrS3542 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula8fn__leftN6constrS3541);
var _M0FP27dootask7formula8fn__textN6recordS3914 = new _M0TPC16string10StringView("YYYY", 0, 4);
var _M0FP27dootask7formula8fn__textN6recordS3915 = new _M0TPC16string10StringView("YY", 0, 2);
var _M0FP27dootask7formula8fn__textN6recordS3916 = new _M0TPC16string10StringView("MM", 0, 2);
var _M0FP27dootask7formula8fn__textN6recordS3917 = new _M0TPC16string10StringView("DD", 0, 2);
var _M0FP27dootask7formula8fn__textN6recordS3918 = new _M0TPC16string10StringView("HH", 0, 2);
var _M0FP27dootask7formula8fn__textN6recordS3919 = new _M0TPC16string10StringView("%", 0, 1);
var _M0FP27dootask7formula8fn__textN6recordS3920 = new _M0TPC16string10StringView(",", 0, 1);
var _M0FP27dootask7formula8fn__textN6recordS3921 = new _M0TPC16string10StringView(".", 0, 1);
var _M0FP27dootask7formula14fn__substituteN6constrS3652 = new _M0DTP27dootask7formula12FormulaError9TypeError("SUBSTITUTE instance must be >= 1");
var _M0FP27dootask7formula14fn__substituteN6constrS3653 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula14fn__substituteN6constrS3652);
var _M0FP27dootask7formula7fn__maxN6constrS4020 = new _M0DTP27dootask7formula12FormulaError10ArityError("MAX", ">=1", 0);
var _M0FP27dootask7formula7fn__maxN6constrS4021 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula7fn__maxN6constrS4020);
var _M0FP27dootask7formula7fn__sumN6constrS3968 = new _M0DTP27dootask7formula12FormulaError10ArityError("SUM", ">=1", 0);
var _M0FP27dootask7formula7fn__sumN6constrS3969 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula7fn__sumN6constrS3968);
var _M0FP27dootask7formula11fn__replaceN6constrS3622 = new _M0DTP27dootask7formula12FormulaError9TypeError("REPLACE start position must be >= 1");
var _M0FP27dootask7formula11fn__replaceN6constrS3623 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula11fn__replaceN6constrS3622);
var _M0FP27dootask7formula11fn__replaceN6constrS3624 = new _M0DTP27dootask7formula12FormulaError9TypeError("REPLACE count must be non-negative");
var _M0FP27dootask7formula11fn__replaceN6constrS3625 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula11fn__replaceN6constrS3624);
var _M0FP27dootask7formula7fn__midN6constrS3571 = new _M0DTP27dootask7formula12FormulaError9TypeError("MID start position must be >= 1");
var _M0FP27dootask7formula7fn__midN6constrS3572 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula7fn__midN6constrS3571);
var _M0FP27dootask7formula7fn__midN6constrS3573 = new _M0DTP27dootask7formula12FormulaError9TypeError("MID length must be non-negative");
var _M0FP27dootask7formula7fn__midN6constrS3574 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula7fn__midN6constrS3573);
var _M0FP27dootask7formula9fn__powerN6constrS4104 = new _M0DTP27dootask7formula12FormulaError9TypeError("POWER result is not a finite number");
var _M0FP27dootask7formula9fn__powerN6constrS4105 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula9fn__powerN6constrS4104);
var _M0FP27dootask7formula10eval__exprN6constrS4391 = new _M0DTP27dootask7formula5Value4Bool(false);
var _M0FP27dootask7formula10eval__exprN6constrS4392 = new _M0DTP27dootask7formula5Value4Bool(true);
var _M0FP27dootask7formula10eval__exprN6constrS4393 = new _M0DTP27dootask7formula12FormulaError9TypeError("Unsupported binary operator");
var _M0FP27dootask7formula10eval__exprN6constrS4394 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula10eval__exprN6constrS4393);
var _M0FP27dootask7formula10eval__exprN6constrS4395 = new _M0DTP27dootask7formula12FormulaError9TypeError("Unsupported binary operator");
var _M0FP27dootask7formula10eval__exprN6constrS4396 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula10eval__exprN6constrS4395);
var _M0FP27dootask7formula17eval__logic__funcN6constrS4294 = new _M0DTP27dootask7formula12FormulaError10ArityError("AND", ">=1", 0);
var _M0FP27dootask7formula17eval__logic__funcN6constrS4295 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula17eval__logic__funcN6constrS4294);
var _M0FP27dootask7formula17eval__logic__funcN6constrS4296 = _M0FP27dootask7formula17eval__logic__funcN6constrS4295;
var _M0FP27dootask7formula17eval__logic__funcN6constrS4297 = new _M0DTP27dootask7formula5Value4Bool(false);
var _M0FP27dootask7formula17eval__logic__funcN6constrS4298 = _M0FP27dootask7formula17eval__logic__funcN6constrS4297;
var _M0FP27dootask7formula17eval__logic__funcN6constrS4299 = new _M0DTP27dootask7formula5Value4Bool(true);
var _M0FP27dootask7formula17eval__logic__funcN6constrS4300 = _M0FP27dootask7formula17eval__logic__funcN6constrS4299;
var _M0FP27dootask7formula17eval__logic__funcN6constrS4301 = new _M0DTP27dootask7formula12FormulaError10ArityError("OR", ">=1", 0);
var _M0FP27dootask7formula17eval__logic__funcN6constrS4302 = new _M0DTP27dootask7formula5Value3Err(_M0FP27dootask7formula17eval__logic__funcN6constrS4301);
var _M0FP27dootask7formula17eval__logic__funcN6constrS4303 = _M0FP27dootask7formula17eval__logic__funcN6constrS4302;
var _M0FP27dootask7formula17eval__logic__funcN6constrS4304 = new _M0DTP27dootask7formula5Value4Bool(true);
var _M0FP27dootask7formula17eval__logic__funcN6constrS4305 = _M0FP27dootask7formula17eval__logic__funcN6constrS4304;
var _M0FP27dootask7formula17eval__logic__funcN6constrS4306 = new _M0DTP27dootask7formula5Value4Bool(false);
var _M0FP27dootask7formula17eval__logic__funcN6constrS4307 = _M0FP27dootask7formula17eval__logic__funcN6constrS4306;
var _M0MP27dootask7formula5Value10from__jsonN6constrS2974 = new _M0DTP27dootask7formula5Value4Bool(true);
var _M0MP27dootask7formula5Value10from__jsonN6constrS2975 = new _M0DTP27dootask7formula5Value4Bool(false);
var _M0FP27dootask7formula15row__from__jsonN6constrS2981 = new _M0DTP27dootask7formula12FormulaError9TypeError("Row JSON must be a JSON object");
var _M0FP27dootask7formula15row__from__jsonN6constrS2982 = new _M0DTPB6ResultGRPB3MapGsRP27dootask7formula5ValueERP27dootask7formula12FormulaErrorE3Err(_M0FP27dootask7formula15row__from__jsonN6constrS2981);
function _M0MPC16string10StringView12unsafe__view(self, start, end) {
  return new _M0TPC16string10StringView(self.str, self.start + start | 0, self.start + end | 0);
}
function _M0FPB13consume4__acc(acc, input) {
  const _p = (acc >>> 0) + ((Math.imul(input, -1028477379) | 0) >>> 0) | 0;
  return Math.imul(_p << 17 | (_p >>> 15 | 0), 668265263) | 0;
}
function _M0MPC15array10FixedArray12unsafe__blitGRPB17UnsafeMaybeUninitGcEE(dst, dst_offset, src, src_offset, len) {
  if (dst === src && dst_offset < src_offset) {
    let _tmp = 0;
    while (true) {
      const i = _tmp;
      if (i < len) {
        const _tmp$2 = dst_offset + i | 0;
        const _tmp$3 = src_offset + i | 0;
        if (_tmp$2 >>> 0 < dst.length) {
          dst[_tmp$2] = _tmp$3 >>> 0 < src.length ? src[_tmp$3] : $oob();
        } else {
          $oob();
        }
        _tmp = i + 1 | 0;
        continue;
      } else {
        return;
      }
    }
  } else {
    let _tmp = len - 1 | 0;
    let _tmp$2 = len > 0;
    while (true) {
      const i = _tmp;
      const _more = _tmp$2;
      if (_more) {
        const _tmp$3 = dst_offset + i | 0;
        const _tmp$4 = src_offset + i | 0;
        if (_tmp$3 >>> 0 < dst.length) {
          dst[_tmp$3] = _tmp$4 >>> 0 < src.length ? src[_tmp$4] : $oob();
        } else {
          $oob();
        }
        _tmp = i - 1 | 0;
        _tmp$2 = i > 0;
        continue;
      } else {
        return;
      }
    }
  }
}
function _M0MPC15array10FixedArray12unsafe__blitGRPB17UnsafeMaybeUninitGRP27dootask7formula4ExprEE(dst, dst_offset, src, src_offset, len) {
  if (dst === src && dst_offset < src_offset) {
    let _tmp = 0;
    while (true) {
      const i = _tmp;
      if (i < len) {
        const _tmp$2 = dst_offset + i | 0;
        const _tmp$3 = src_offset + i | 0;
        if (_tmp$2 >>> 0 < dst.length) {
          dst[_tmp$2] = _tmp$3 >>> 0 < src.length ? src[_tmp$3] : $oob();
        } else {
          $oob();
        }
        _tmp = i + 1 | 0;
        continue;
      } else {
        return;
      }
    }
  } else {
    let _tmp = len - 1 | 0;
    let _tmp$2 = len > 0;
    while (true) {
      const i = _tmp;
      const _more = _tmp$2;
      if (_more) {
        const _tmp$3 = dst_offset + i | 0;
        const _tmp$4 = src_offset + i | 0;
        if (_tmp$3 >>> 0 < dst.length) {
          dst[_tmp$3] = _tmp$4 >>> 0 < src.length ? src[_tmp$4] : $oob();
        } else {
          $oob();
        }
        _tmp = i - 1 | 0;
        _tmp$2 = i > 0;
        continue;
      } else {
        return;
      }
    }
  }
}
function _M0MPB18UninitializedArray12unsafe__blitGcE(dst, dst_offset, src, src_offset, len) {
  _M0MPC15array10FixedArray12unsafe__blitGRPB17UnsafeMaybeUninitGcEE(dst, dst_offset, src, src_offset, len);
}
function _M0MPB18UninitializedArray12unsafe__blitGRP27dootask7formula4ExprE(dst, dst_offset, src, src_offset, len) {
  _M0MPC15array10FixedArray12unsafe__blitGRPB17UnsafeMaybeUninitGRP27dootask7formula4ExprEE(dst, dst_offset, src, src_offset, len);
}
function _M0MPB18UninitializedArray23unsafe__make__and__blitGcE(src, allocate_len, src_offset, dst_offset, blit_len) {
  const dst = new Array(allocate_len);
  _M0MPB18UninitializedArray12unsafe__blitGcE(dst, dst_offset, src, src_offset, blit_len);
  return dst;
}
function _M0MPB18UninitializedArray23unsafe__make__and__blitGRP27dootask7formula4ExprE(src, allocate_len, src_offset, dst_offset, blit_len) {
  const dst = new Array(allocate_len);
  _M0MPB18UninitializedArray12unsafe__blitGRP27dootask7formula4ExprE(dst, dst_offset, src, src_offset, blit_len);
  return dst;
}
function _M0MPB13StringBuilder13write__objectGcE(self, obj) {
  _M0IP016_24default__implPB4Show6outputGcE(obj, { self: self, method_table: _M0FP092moonbitlang_2fcore_2fbuiltin_2fStringBuilder_24as_24_40moonbitlang_2fcore_2fbuiltin_2eLogger });
}
function _M0MPB13StringBuilder13write__objectGRPC14json10ParseErrorE(self, obj) {
  _M0IPC14json10ParseErrorPB4Show6output(obj, { self: self, method_table: _M0FP092moonbitlang_2fcore_2fbuiltin_2fStringBuilder_24as_24_40moonbitlang_2fcore_2fbuiltin_2eLogger });
}
function _M0MPB13StringBuilder13write__objectGiE(self, obj) {
  _M0IP016_24default__implPB4Show6outputGiE(obj, { self: self, method_table: _M0FP092moonbitlang_2fcore_2fbuiltin_2fStringBuilder_24as_24_40moonbitlang_2fcore_2fbuiltin_2eLogger });
}
function _M0MPB13StringBuilder13write__objectGsE(self, obj) {
  _M0IP016_24default__implPB4Show6outputGsE(obj, { self: self, method_table: _M0FP092moonbitlang_2fcore_2fbuiltin_2fStringBuilder_24as_24_40moonbitlang_2fcore_2fbuiltin_2eLogger });
}
function _M0MPB13StringBuilder13write__objectGdE(self, obj) {
  _M0IP016_24default__implPB4Show6outputGdE(obj, { self: self, method_table: _M0FP092moonbitlang_2fcore_2fbuiltin_2fStringBuilder_24as_24_40moonbitlang_2fcore_2fbuiltin_2eLogger });
}
function _M0MPB18UninitializedArray23make__and__blit_2einnerGcE(src, allocate_len, len, src_offset, dst_offset) {
  let _tmp;
  if (allocate_len >= 0) {
    let _tmp$2;
    if (len >= 0) {
      let _tmp$3;
      const _p = src.length;
      if (src_offset >= 0 && src_offset <= (_p - len | 0)) {
        _tmp$3 = dst_offset >= 0 && dst_offset <= (allocate_len - len | 0);
      } else {
        _tmp$3 = false;
      }
      _tmp$2 = _tmp$3;
    } else {
      _tmp$2 = false;
    }
    _tmp = _tmp$2;
  } else {
    _tmp = false;
  }
  if (_tmp) {
    return _M0MPB18UninitializedArray23unsafe__make__and__blitGcE(src, allocate_len, src_offset, dst_offset, len);
  } else {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "bounds check failed: allocate_len = ";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGiE(_string_builder, allocate_len);
    const _p$2 = ", src_offset = ";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    _M0MPB13StringBuilder13write__objectGiE(_string_builder, src_offset);
    const _p$3 = ", dst_offset = ";
    _string_builder.val = `${_string_builder.val}${_p$3}`;
    _M0MPB13StringBuilder13write__objectGiE(_string_builder, dst_offset);
    const _p$4 = ", len = ";
    _string_builder.val = `${_string_builder.val}${_p$4}`;
    _M0MPB13StringBuilder13write__objectGiE(_string_builder, len);
    const _p$5 = ", src.length = ";
    _string_builder.val = `${_string_builder.val}${_p$5}`;
    _M0MPB13StringBuilder13write__objectGiE(_string_builder, src.length);
    return $panic(_string_builder.val);
  }
}
function _M0MPB18UninitializedArray23make__and__blit_2einnerGRP27dootask7formula4ExprE(src, allocate_len, len, src_offset, dst_offset) {
  let _tmp;
  if (allocate_len >= 0) {
    let _tmp$2;
    if (len >= 0) {
      let _tmp$3;
      const _p = src.length;
      if (src_offset >= 0 && src_offset <= (_p - len | 0)) {
        _tmp$3 = dst_offset >= 0 && dst_offset <= (allocate_len - len | 0);
      } else {
        _tmp$3 = false;
      }
      _tmp$2 = _tmp$3;
    } else {
      _tmp$2 = false;
    }
    _tmp = _tmp$2;
  } else {
    _tmp = false;
  }
  if (_tmp) {
    return _M0MPB18UninitializedArray23unsafe__make__and__blitGRP27dootask7formula4ExprE(src, allocate_len, src_offset, dst_offset, len);
  } else {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "bounds check failed: allocate_len = ";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGiE(_string_builder, allocate_len);
    const _p$2 = ", src_offset = ";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    _M0MPB13StringBuilder13write__objectGiE(_string_builder, src_offset);
    const _p$3 = ", dst_offset = ";
    _string_builder.val = `${_string_builder.val}${_p$3}`;
    _M0MPB13StringBuilder13write__objectGiE(_string_builder, dst_offset);
    const _p$4 = ", len = ";
    _string_builder.val = `${_string_builder.val}${_p$4}`;
    _M0MPB13StringBuilder13write__objectGiE(_string_builder, len);
    const _p$5 = ", src.length = ";
    _string_builder.val = `${_string_builder.val}${_p$5}`;
    _M0MPB13StringBuilder13write__objectGiE(_string_builder, src.length);
    return $panic(_string_builder.val);
  }
}
function _M0MPB13StringBuilder21StringBuilder_2einner(capacity) {
  return capacity >= 0 ? new _M0TPB13StringBuilder("") : $panic("capacity must be non-negative");
}
function _M0IPB13StringBuilderPB6Logger11write__char(self, ch) {
  self.val = `${self.val}${String.fromCodePoint(ch)}`;
}
function _M0IPB13StringBuilderPB6Logger13write__string(self, str) {
  self.val = `${self.val}${str}`;
}
function _M0FPB32code__point__of__surrogate__pair(leading, trailing) {
  return (((Math.imul(leading - 55296 | 0, 1024) | 0) + trailing | 0) - 56320 | 0) + 65536 | 0;
}
function _M0MPC16string6String16unsafe__char__at(self, index) {
  const c1 = self.charCodeAt(index);
  if (c1 >= 55296 && c1 <= 56319) {
    const c2 = self.charCodeAt(index + 1 | 0);
    return _M0FPB32code__point__of__surrogate__pair(c1, c2);
  } else {
    return c1;
  }
}
function _M0MPC14byte4Byte7to__hexN14to__hex__digitS280(i) {
  if (i < 10) {
    const _p = (i + 48 | 0) & 255;
    return _p;
  } else {
    const _p = (i + 97 | 0) & 255;
    const _p$2 = (_p - 10 | 0) & 255;
    return _p$2;
  }
}
function _M0MPC14byte4Byte7to__hex(b) {
  const _self = _M0MPB13StringBuilder21StringBuilder_2einner(8);
  _M0IPB13StringBuilderPB6Logger11write__char(_self, _M0MPC14byte4Byte7to__hexN14to__hex__digitS280((b / 16 | 0) & 255));
  _M0IPB13StringBuilderPB6Logger11write__char(_self, _M0MPC14byte4Byte7to__hexN14to__hex__digitS280((b % 16 | 0) & 255));
  const _p = _self;
  return _p.val;
}
function _M0MPC16string6String26unsafe__clamp__end__offset(self, base, lo, end_bound, end) {
  const rel_lo = lo - base | 0;
  const len = end_bound - base | 0;
  if (end <= rel_lo) {
    return lo;
  } else {
    if (end >= len) {
      return end_bound;
    } else {
      const pos = base + end | 0;
      let _tmp;
      const _p = self.charCodeAt(pos);
      if (_p >= 56320 && _p <= 57343) {
        const _p$2 = self.charCodeAt(pos - 1 | 0);
        _tmp = _p$2 >= 55296 && _p$2 <= 56319;
      } else {
        _tmp = false;
      }
      if (_tmp) {
        return pos - 1 | 0;
      } else {
        return pos;
      }
    }
  }
}
function _M0MPC16string6String28unsafe__clamp__start__offset(self, base, end_bound, start) {
  const len = end_bound - base | 0;
  if (start <= 0) {
    return base;
  } else {
    if (start >= len) {
      return end_bound;
    } else {
      const pos = base + start | 0;
      let _tmp;
      const _p = self.charCodeAt(pos);
      if (_p >= 56320 && _p <= 57343) {
        const _p$2 = self.charCodeAt(pos - 1 | 0);
        _tmp = _p$2 >= 55296 && _p$2 <= 56319;
      } else {
        _tmp = false;
      }
      if (_tmp) {
        return pos + 1 | 0;
      } else {
        return pos;
      }
    }
  }
}
function _M0MPC16string10StringView18escape__to_2einnerN14flush__segmentS298(self, logger, seg, i) {
  if (i > seg) {
    const _bind = self.str;
    const _bind$2 = self.start;
    const _bind$3 = self.end;
    const _bind$4 = _M0MPC16string6String28unsafe__clamp__start__offset(_bind, _bind$2, _bind$3, seg);
    const _bind$5 = _M0MPC16string6String26unsafe__clamp__end__offset(_bind, _bind$2, _bind$4, _bind$3, i);
    logger.method_table.method_2(logger.self, new _M0TPC16string10StringView(_bind, _bind$4, _bind$5));
    return;
  } else {
    return;
  }
}
function _M0MPC16string10StringView18escape__to_2einner(self, logger, quote) {
  if (quote) {
    logger.method_table.method_3(logger.self, 34);
  }
  const len = self.end - self.start | 0;
  let _tmp = 0;
  let _tmp$2 = 0;
  _L: while (true) {
    const i = _tmp;
    const seg = _tmp$2;
    if (i >= len) {
      _M0MPC16string10StringView18escape__to_2einnerN14flush__segmentS298(self, logger, seg, i);
      break;
    }
    const code = self.str.charCodeAt(self.start + i | 0);
    let c;
    _L$2: {
      switch (code) {
        case 34: {
          c = code;
          break _L$2;
        }
        case 92: {
          c = code;
          break _L$2;
        }
        case 10: {
          _M0MPC16string10StringView18escape__to_2einnerN14flush__segmentS298(self, logger, seg, i);
          logger.method_table.method_0(logger.self, "\\n");
          _tmp = i + 1 | 0;
          _tmp$2 = i + 1 | 0;
          continue _L;
        }
        case 13: {
          _M0MPC16string10StringView18escape__to_2einnerN14flush__segmentS298(self, logger, seg, i);
          logger.method_table.method_0(logger.self, "\\r");
          _tmp = i + 1 | 0;
          _tmp$2 = i + 1 | 0;
          continue _L;
        }
        case 8: {
          _M0MPC16string10StringView18escape__to_2einnerN14flush__segmentS298(self, logger, seg, i);
          logger.method_table.method_0(logger.self, "\\b");
          _tmp = i + 1 | 0;
          _tmp$2 = i + 1 | 0;
          continue _L;
        }
        case 9: {
          _M0MPC16string10StringView18escape__to_2einnerN14flush__segmentS298(self, logger, seg, i);
          logger.method_table.method_0(logger.self, "\\t");
          _tmp = i + 1 | 0;
          _tmp$2 = i + 1 | 0;
          continue _L;
        }
        default: {
          if (code < 32) {
            _M0MPC16string10StringView18escape__to_2einnerN14flush__segmentS298(self, logger, seg, i);
            logger.method_table.method_0(logger.self, "\\u{");
            logger.method_table.method_4(logger.self, { self: _M0MPC14byte4Byte7to__hex(code & 255), method_table: _M0FP052String_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
            logger.method_table.method_0(logger.self, "}");
            _tmp = i + 1 | 0;
            _tmp$2 = i + 1 | 0;
            continue _L;
          } else {
            _tmp = i + 1 | 0;
            continue _L;
          }
        }
      }
    }
    _M0MPC16string10StringView18escape__to_2einnerN14flush__segmentS298(self, logger, seg, i);
    logger.method_table.method_3(logger.self, 92);
    logger.method_table.method_3(logger.self, c);
    _tmp = i + 1 | 0;
    _tmp$2 = i + 1 | 0;
    continue;
  }
  if (quote) {
    logger.method_table.method_3(logger.self, 34);
    return;
  } else {
    return;
  }
}
function _M0MPC16string6String14escape_2einner(self, quote) {
  const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
  _M0MPC16string10StringView18escape__to_2einner(new _M0TPC16string10StringView(self, 0, self.length), { self: buf, method_table: _M0FP092moonbitlang_2fcore_2fbuiltin_2fStringBuilder_24as_24_40moonbitlang_2fcore_2fbuiltin_2eLogger }, quote);
  return buf.val;
}
function _M0MPC16uint646UInt647mul__hi(self, other) {
  const a_lo = BigInt.asUintN(64, self & _M0MPC16uint646UInt647mul__hiN4maskS322);
  const a_hi = BigInt.asUintN(64, BigInt.asUintN(64, self) >> BigInt(32 & 63));
  const b_lo = BigInt.asUintN(64, other & _M0MPC16uint646UInt647mul__hiN4maskS322);
  const b_hi = BigInt.asUintN(64, BigInt.asUintN(64, other) >> BigInt(32 & 63));
  const x = BigInt.asUintN(64, a_lo * b_lo);
  const y = BigInt.asUintN(64, BigInt.asUintN(64, a_hi * b_lo) + BigInt.asUintN(64, BigInt.asUintN(64, x) >> BigInt(32 & 63)));
  const z = BigInt.asUintN(64, BigInt.asUintN(64, a_lo * b_hi) + BigInt.asUintN(64, y & _M0MPC16uint646UInt647mul__hiN4maskS322));
  return BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, a_hi * b_hi) + BigInt.asUintN(64, BigInt.asUintN(64, y) >> BigInt(32 & 63))) + BigInt.asUintN(64, BigInt.asUintN(64, z) >> BigInt(32 & 63)));
}
function _M0IP016_24default__implPB2Eq10not__equalGRP27dootask7formula9TokenKindE(x, y) {
  return !_M0IP27dootask7formula9TokenKindPB2Eq5equal(x, y);
}
function _M0IP016_24default__implPB7Compare2ltGsE(x, y) {
  return _M0IPC16string6StringPB7Compare7compare(x, y) < 0;
}
function _M0IP016_24default__implPB7Compare2gtGsE(x, y) {
  return _M0IPC16string6StringPB7Compare7compare(x, y) > 0;
}
function _M0IP016_24default__implPB7Compare2geGsE(x, y) {
  return _M0IPC16string6StringPB7Compare7compare(x, y) >= 0;
}
function _M0FPB14avalanche__acc(acc) {
  let acc$2 = acc;
  acc$2 = acc$2 ^ (acc$2 >>> 15 | 0);
  acc$2 = Math.imul(acc$2, -2048144777) | 0;
  acc$2 = acc$2 ^ (acc$2 >>> 13 | 0);
  acc$2 = Math.imul(acc$2, -1028477379) | 0;
  acc$2 = acc$2 ^ (acc$2 >>> 16 | 0);
  return acc$2;
}
function _M0FPB13finalize__acc(acc) {
  return _M0FPB14avalanche__acc(acc);
}
function _M0IP016_24default__implPB6Logger28write__string__interpolationGRPB13StringBuilderE(self, show) {
  show.method_table.method_0(show.self, { self: self, method_table: _M0FP092moonbitlang_2fcore_2fbuiltin_2fStringBuilder_24as_24_40moonbitlang_2fcore_2fbuiltin_2eLogger });
}
function _M0IP016_24default__implPB6Logger5writeGRPB13StringBuilderE(self, show) {
  show.method_table.method_0(show.self, { self: self, method_table: _M0FP092moonbitlang_2fcore_2fbuiltin_2fStringBuilder_24as_24_40moonbitlang_2fcore_2fbuiltin_2eLogger });
}
function _M0IP016_24default__implPB6Logger16write__substringGRPB13StringBuilderE(self, value, start, len) {
  const _bind = start + len | 0;
  const _bind$2 = value.length;
  const _bind$3 = _M0MPC16string6String28unsafe__clamp__start__offset(value, 0, _bind$2, start);
  const _bind$4 = _M0MPC16string6String26unsafe__clamp__end__offset(value, 0, _bind$3, _bind$2, _bind);
  _M0IPB13StringBuilderPB6Logger11write__view(self, new _M0TPC16string10StringView(value, _bind$3, _bind$4));
}
function _M0IP016_24default__implPB4Show6outputGcE(self, logger) {
  logger.method_table.method_0(logger.self, _M0IPC14char4CharPB4Show10to__string(self));
}
function _M0IP016_24default__implPB4Show6outputGiE(self, logger) {
  logger.method_table.method_0(logger.self, _M0IPC13int3IntPB4Show10to__string(self));
}
function _M0IP016_24default__implPB4Show6outputGsE(self, logger) {
  logger.method_table.method_0(logger.self, self);
}
function _M0IP016_24default__implPB4Show6outputGdE(self, logger) {
  logger.method_table.method_0(logger.self, _M0IPC16double6DoublePB4Show10to__string(self));
}
function _M0MPB4Iter4nextGUssEE(self) {
  const _func = self.f;
  const result = _func();
  const _bind = self.size_hint;
  if (result === undefined) {
    self.size_hint = _M0MPB4Iter4nextN6constrS368GUssEE;
  } else {
    if (_bind === undefined) {
    } else {
      const _Some = _bind;
      const _n = _Some;
      self.size_hint = _n > 0 ? _n - 1 | 0 : _M0MPB4Iter4nextN6constrS367GUssEE;
    }
  }
  return result;
}
function _M0MPB4Iter4nextGcE(self) {
  const _func = self.f;
  const result = _func();
  const _bind = self.size_hint;
  if (result === -1) {
    self.size_hint = _M0MPB4Iter4nextN6constrS392GcE;
  } else {
    if (_bind === undefined) {
    } else {
      const _Some = _bind;
      const _n = _Some;
      self.size_hint = _n > 0 ? _n - 1 | 0 : _M0MPB4Iter4nextN6constrS391GcE;
    }
  }
  return result;
}
function _M0MPC13int3Int18to__string_2einner(self, radix) {
  return _M0FPB19int__to__string__js(self, radix);
}
function _M0MPC15int645Int6418to__string_2einner(self, radix) {
  return _M0FPB21int64__to__string__js(self, radix);
}
function _M0MPB4Iter4IterGUssEE(f, size_hint) {
  let size_hint$2;
  if (size_hint === undefined) {
    size_hint$2 = undefined;
  } else {
    const _Some = size_hint;
    const _n = _Some;
    size_hint$2 = _n > 0 ? _n : _M0MPB4Iter4IterN6constrS411GUssEE;
  }
  return new _M0TPB4IterGUssEE(f, size_hint$2);
}
function _M0MPB4Iter4IterGcE(f, size_hint) {
  let size_hint$2;
  if (size_hint === undefined) {
    size_hint$2 = undefined;
  } else {
    const _Some = size_hint;
    const _n = _Some;
    size_hint$2 = _n > 0 ? _n : _M0MPB4Iter4IterN6constrS429GcE;
  }
  return new _M0TPB4IterGcE(f, size_hint$2);
}
function _M0MPC16string10StringView11code__units(self) {
  const _p = self.str.length;
  let _bind;
  if (_p <= 0) {
    _bind = [];
  } else {
    const _p$2 = $make_array_len_and_init(_p, self.str.charCodeAt(0));
    let _tmp = 1;
    while (true) {
      const _p$3 = _tmp;
      if (_p$3 < _p) {
        if (_p$3 >>> 0 < _p$2.length) {
          _p$2[_p$3] = self.str.charCodeAt(_p$3);
        } else {
          $oob();
        }
        _tmp = _p$3 + 1 | 0;
        continue;
      } else {
        break;
      }
    }
    _bind = _p$2;
  }
  const _bind$2 = self.start;
  const _bind$3 = self.end;
  const _bind$4 = _bind.length;
  const _bind$5 = _bind$2 < 0 ? 0 : _bind$2 > _bind$4 ? _bind$4 : _bind$2;
  const _bind$6 = _bind$3 < 0 ? 0 : _bind$3 > _bind$4 ? _bind$4 : _bind$3;
  return new _M0TPB9ArrayViewGkE(_bind, _bind$5, _bind$6 > _bind$5 ? _bind$6 : _bind$5);
}
function _M0MPC16string10StringView9to__owned(self) {
  return self.str.substring(self.start, self.end);
}
function _M0MPC16string10StringView4iter(self) {
  const start = self.start;
  const end = self.end;
  const index = new _M0TPB8MutLocalGiE(start);
  return _M0MPB4Iter4IterGcE(() => {
    if (index.val < end) {
      const c1 = self.str.charCodeAt(index.val);
      if (c1 >= 55296 && c1 <= 56319 && (index.val + 1 | 0) < self.end) {
        const c2 = self.str.charCodeAt(index.val + 1 | 0);
        if (c2 >= 56320 && c2 <= 57343) {
          index.val = index.val + 2 | 0;
          return _M0FPB32code__point__of__surrogate__pair(c1, c2);
        }
      }
      index.val = index.val + 1 | 0;
      return c1;
    } else {
      return -1;
    }
  }, undefined);
}
function _M0MPC16string6String20unsafe__range__equal(self, start, other, other_start, len) {
  let _tmp = 0;
  while (true) {
    const i = _tmp;
    if (i < len) {
      if (self.charCodeAt(start + i | 0) === other.charCodeAt(other_start + i | 0)) {
      } else {
        return false;
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return true;
}
function _M0MPC16string6String28unsafe__exact__start__offset(self, base, end_bound, start) {
  const len = end_bound - base | 0;
  if (start >= 0 && start <= len) {
    const pos = base + start | 0;
    if (start > 0 && start < len) {
      const _p = self.charCodeAt(pos);
      if (!(_p >= 56320 && _p <= 57343)) {
      } else {
        $panic();
      }
    }
    return pos;
  } else {
    return $panic();
  }
}
function _M0MPC16string6String26unsafe__exact__end__offset(self, base, lo, end_bound, end) {
  const rel_lo = lo - base | 0;
  const len = end_bound - base | 0;
  if (end >= rel_lo && end <= len) {
    const pos = base + end | 0;
    if (end > rel_lo && end < len) {
      const _p = self.charCodeAt(pos);
      if (!(_p >= 56320 && _p <= 57343)) {
      } else {
        $panic();
      }
    }
    return pos;
  } else {
    return $panic();
  }
}
function _M0MPC16string6String24char__length__ge_2einner(self, len, start, end) {
  let end$2;
  if (end === undefined) {
    end$2 = self.length;
  } else {
    const _Some = end;
    end$2 = _Some;
  }
  let _tmp = start;
  let _tmp$2 = 0;
  while (true) {
    const index = _tmp;
    const count = _tmp$2;
    if (index < end$2 && count < len) {
      const c1 = self.charCodeAt(index);
      if (c1 >= 55296 && c1 <= 56319 && (index + 1 | 0) < end$2) {
        const c2 = self.charCodeAt(index + 1 | 0);
        if (c2 >= 56320 && c2 <= 57343) {
          _tmp = index + 2 | 0;
          _tmp$2 = count + 1 | 0;
          continue;
        } else {
          $panic("invalid surrogate pair");
        }
      }
      _tmp = index + 1 | 0;
      _tmp$2 = count + 1 | 0;
      continue;
    } else {
      return count >= len;
    }
  }
}
function _M0MPC16string6String31offset__of__nth__char__backward(self, n, start_offset, end_offset) {
  let _tmp = end_offset;
  let _tmp$2 = 0;
  while (true) {
    const utf16_offset = _tmp;
    const char_count = _tmp$2;
    if ((utf16_offset - 1 | 0) >= start_offset && char_count < n) {
      const c = self.charCodeAt(utf16_offset - 1 | 0);
      if (c >= 56320 && c <= 57343) {
        _tmp = utf16_offset - 2 | 0;
        _tmp$2 = char_count + 1 | 0;
        continue;
      } else {
        _tmp = utf16_offset - 1 | 0;
        _tmp$2 = char_count + 1 | 0;
        continue;
      }
    } else {
      return char_count < n || utf16_offset < start_offset ? undefined : utf16_offset;
    }
  }
}
function _M0MPC16string6String30offset__of__nth__char__forward(self, n, start_offset, end_offset) {
  if (start_offset >= 0 && start_offset <= end_offset) {
    let _tmp = start_offset;
    let _tmp$2 = 0;
    while (true) {
      const utf16_offset = _tmp;
      const char_count = _tmp$2;
      if (utf16_offset < end_offset && char_count < n) {
        const c = self.charCodeAt(utf16_offset);
        if (c >= 55296 && c <= 56319) {
          _tmp = utf16_offset + 2 | 0;
          _tmp$2 = char_count + 1 | 0;
          continue;
        } else {
          _tmp = utf16_offset + 1 | 0;
          _tmp$2 = char_count + 1 | 0;
          continue;
        }
      } else {
        return char_count < n || utf16_offset >= end_offset ? undefined : utf16_offset;
      }
    }
  } else {
    return $panic("Invalid start index");
  }
}
function _M0MPC16string6String29offset__of__nth__char_2einner(self, i, start, end) {
  let end$2;
  if (end === undefined) {
    end$2 = self.length;
  } else {
    const _Some = end;
    end$2 = _Some;
  }
  return i >= 0 ? _M0MPC16string6String30offset__of__nth__char__forward(self, i, start, end$2) : i < (start - end$2 | 0) ? undefined : _M0MPC16string6String31offset__of__nth__char__backward(self, -i | 0, start, end$2);
}
function _M0IPB13StringBuilderPB6Logger11write__view(self, str) {
  self.val = `${self.val}${_M0MPC16string10StringView9to__owned(str)}`;
}
function _M0FPB19kmp__failure__table(pattern) {
  const m = pattern.end - pattern.start | 0;
  const table = $make_array_len_and_init(m, 0);
  let k = 0;
  let _tmp = 1;
  while (true) {
    const i = _tmp;
    if (i < m) {
      const c = pattern.str.charCodeAt(pattern.start + i | 0);
      while (true) {
        if (k > 0 && c !== pattern.str.charCodeAt(pattern.start + k | 0)) {
          const _tmp$2 = k - 1 | 0;
          k = _tmp$2 >>> 0 < table.length ? table[_tmp$2] : $oob();
          continue;
        } else {
          break;
        }
      }
      if (c === pattern.str.charCodeAt(pattern.start + k | 0)) {
        k = k + 1 | 0;
      }
      if (i >>> 0 < table.length) {
        table[i] = k;
      } else {
        $oob();
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return table;
}
function _M0FPB24find__pattern__kmp__from(target, pattern, start) {
  const n = target.end - target.start | 0;
  const m = pattern.end - pattern.start | 0;
  const table = _M0FPB19kmp__failure__table(pattern);
  let k = 0;
  let _tmp = start;
  while (true) {
    const i = _tmp;
    if (i < n) {
      const c = target.str.charCodeAt(target.start + i | 0);
      while (true) {
        if (k > 0 && c !== pattern.str.charCodeAt(pattern.start + k | 0)) {
          const _tmp$2 = k - 1 | 0;
          k = _tmp$2 >>> 0 < table.length ? table[_tmp$2] : $oob();
          continue;
        } else {
          break;
        }
      }
      if (c === pattern.str.charCodeAt(pattern.start + k | 0)) {
        k = k + 1 | 0;
      }
      if (k === m) {
        return (i - m | 0) + 1 | 0;
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return undefined;
}
function _M0FPB36find__two__anchor__candidate__scalar(data, start, candidate_end, first, last_offset, last) {
  let _tmp = start;
  while (true) {
    const pos = _tmp;
    if (pos < candidate_end) {
      if (data.charCodeAt(pos) === first && data.charCodeAt(pos + last_offset | 0) === last) {
        return pos;
      }
      _tmp = pos + 1 | 0;
      continue;
    } else {
      return -1;
    }
  }
}
function _M0FPB42find__two__anchor__candidate__from__string(data, start, candidate_end, first, last_offset, last) {
  return _M0FPB36find__two__anchor__candidate__scalar(data, start, candidate_end, first, last_offset, last);
}
function _M0FPB21string__ranges__equal(left, left_start, right, right_start, length) {
  let _tmp = 0;
  while (true) {
    const i = _tmp;
    if (i < length) {
      if (left.charCodeAt(left_start + i | 0) !== right.charCodeAt(right_start + i | 0)) {
        return false;
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return true;
}
function _M0FPB22find__by__two__anchors(target, pattern) {
  const target_len = target.end - target.start | 0;
  const pattern_len = pattern.end - pattern.start | 0;
  const target_start = target.start;
  const pattern_start = pattern.start;
  const last_offset = pattern_len - 1 | 0;
  const candidate_end = ((target_start + target_len | 0) - pattern_len | 0) + 1 | 0;
  const first = pattern.str.charCodeAt(pattern.start);
  const last = pattern.str.charCodeAt(pattern.start + last_offset | 0);
  const middle_len = last_offset - 1 | 0;
  let _tmp = target_start;
  let _tmp$2 = 0;
  while (true) {
    const pos = _tmp;
    const failures = _tmp$2;
    if (pos < candidate_end) {
      const found = _M0FPB42find__two__anchor__candidate__from__string(target.str, pos, candidate_end, first, last_offset, last);
      if (found < 0) {
        return undefined;
      }
      if (_M0FPB21string__ranges__equal(target.str, found + 1 | 0, pattern.str, pattern_start + 1 | 0, middle_len)) {
        return found - target_start | 0;
      }
      const failures$2 = failures + 1 | 0;
      const scanned = found - target_start | 0;
      if (failures$2 > 64 || failures$2 > (4 + (scanned / 8 | 0) | 0)) {
        return _M0FPB24find__pattern__kmp__from(target, pattern, scanned + 1 | 0);
      }
      _tmp = found + 1 | 0;
      _tmp$2 = failures$2;
      continue;
    } else {
      return undefined;
    }
  }
}
function _M0FPB13find__pattern(target, pattern) {
  if ((pattern.end - pattern.start | 0) <= 250) {
    const target_start = target.start;
    const pattern_start = pattern.start;
    const found = _M0FPB13js__index__of(target.str, target_start, target_start + (target.end - target.start | 0) | 0, _M0FPB13js__substring(pattern.str, pattern_start, pattern_start + (pattern.end - pattern.start | 0) | 0));
    return found < 0 ? undefined : found - target_start | 0;
  } else {
    return _M0FPB22find__by__two__anchors(target, pattern);
  }
}
function _M0FPB24find__code__unit__scalar(data, start, end, code) {
  let _tmp = start;
  while (true) {
    const pos = _tmp;
    if (pos < end) {
      if (data.charCodeAt(pos) === code) {
        return pos;
      }
      _tmp = pos + 1 | 0;
      continue;
    } else {
      return -1;
    }
  }
}
function _M0FPB30find__code__unit__from__string(data, start, end, code) {
  return (end - start | 0) <= 8 ? _M0FPB24find__code__unit__scalar(data, start, end, code) : _M0FPB13js__index__of(data, start, end, _M0FPB22js__code__unit__string(code));
}
function _M0FPB28find__code__unit__from__view(target, start, end, code) {
  const target_start = target.start;
  const found = _M0FPB30find__code__unit__from__string(target.str, target_start + start | 0, target_start + end | 0, code);
  return found < 0 ? -1 : found - target_start | 0;
}
function _M0MPC16string10StringView16find__code__unit(self, code) {
  const found = _M0FPB28find__code__unit__from__view(self, 0, self.end - self.start | 0, code);
  return found < 0 ? undefined : found;
}
function _M0MPC16string10StringView4find(self, str) {
  const pattern_len = str.end - str.start | 0;
  switch (pattern_len) {
    case 0: {
      return _M0MPC16string10StringView4findN6constrS624;
    }
    case 1: {
      return _M0MPC16string10StringView16find__code__unit(self, str.str.charCodeAt(str.start));
    }
    default: {
      return pattern_len > (self.end - self.start | 0) ? undefined : _M0FPB13find__pattern(self, str);
    }
  }
}
function _M0MPC16string6String4find(self, str) {
  return _M0MPC16string10StringView4find(new _M0TPC16string10StringView(self, 0, self.length), str);
}
function _M0IPC16string6StringPB4Show10to__string(self) {
  return self;
}
function _M0MPC16string6String6repeat(self, n) {
  if (n < 0) {
    return $panic("negative repeat count");
  } else {
    if (n === 0) {
      return "";
    } else {
      if (n === 1) {
        return self;
      } else {
        const len = self.length;
        const total = Math.imul(len, n) | 0;
        if (len === 0 || (total / n | 0) === len) {
          const buf = _M0MPB13StringBuilder21StringBuilder_2einner(total);
          const str = self;
          let _tmp = 0;
          while (true) {
            const _ = _tmp;
            if (_ < n) {
              buf.val = `${buf.val}${str}`;
              _tmp = _ + 1 | 0;
              continue;
            } else {
              break;
            }
          }
          return buf.val;
        } else {
          return $panic("repeat result too large");
        }
      }
    }
  }
}
function _M0MPC16string6String8find__by(self, pred) {
  const _p = new _M0TPC16string10StringView(self, 0, self.length);
  const _p$2 = _p.str;
  const _p$3 = _p.start;
  const _p$4 = _p.end;
  let _tmp = _p$3;
  let _tmp$2 = 0;
  while (true) {
    const _p$5 = _tmp;
    const _p$6 = _tmp$2;
    if (_p$5 < _p$4) {
      let _p$7;
      let _p$8;
      _L: {
        const _p$9 = _p$2.charCodeAt(_p$5);
        if (_p$9 >= 55296 && _p$9 <= 56319 && (_p$5 + 1 | 0) < _p$4) {
          const _p$10 = _p$2.charCodeAt(_p$5 + 1 | 0);
          if (_p$10 >= 56320 && _p$10 <= 57343) {
            const _tmp$3 = _p$5 + 2 | 0;
            const _p$11 = (((Math.imul(_p$9 - 55296 | 0, 1024) | 0) + _p$10 | 0) - 56320 | 0) + 65536 | 0;
            _p$7 = _tmp$3;
            _p$8 = _p$11;
            break _L;
          } else {
            const _tmp$3 = _p$5 + 1 | 0;
            const _p$11 = _p$9;
            _p$7 = _tmp$3;
            _p$8 = _p$11;
            break _L;
          }
        } else {
          const _tmp$3 = _p$5 + 1 | 0;
          const _p$10 = _p$9;
          _p$7 = _tmp$3;
          _p$8 = _p$10;
          break _L;
        }
      }
      if (pred(_p$8)) {
        return _p$6;
      }
      _tmp = _p$7;
      const _p$9 = _p$8;
      _tmp$2 = _p$6 + (_p$9 <= 65535 ? 1 : 2) | 0;
      continue;
    } else {
      return undefined;
    }
  }
}
function _M0MPC16string10StringView11has__suffix(self, str) {
  const self_len = self.end - self.start | 0;
  const str_len = str.end - str.start | 0;
  if (str_len <= self_len) {
    const start = self_len - str_len | 0;
    return str_len === 0 || self.str.charCodeAt(self.start + start | 0) === str.str.charCodeAt(str.start) ? _M0MPC16string6String20unsafe__range__equal(self.str, self.start + start | 0, str.str, str.start, str_len) : false;
  } else {
    return false;
  }
}
function _M0MPC16string6String11has__suffix(self, str) {
  return _M0MPC16string10StringView11has__suffix(new _M0TPC16string10StringView(self, 0, self.length), str);
}
function _M0MPC15array5Array13Array_2einnerGcE(capacity) {
  return capacity >= 0 ? (capacity === 0 ? new _M0TPB5ArrayGcE([], 0) : new _M0TPB5ArrayGcE(new Array(capacity), 0)) : $panic("capacity must be non-negative");
}
function _M0FPB23array__growth__capacity(current, len, required) {
  if (required < len) {
    $panic("Array capacity overflow");
  }
  const start = current === 0 ? 8 : current;
  let _tmp = start;
  while (true) {
    const space = _tmp;
    if (space < required) {
      const next = Math.imul(space, 2) | 0;
      if (next <= space) {
        return required;
      }
      _tmp = next;
      continue;
    } else {
      return space;
    }
  }
}
function _M0MPC15array5Array8capacityGcE(self) {
  return self.buf.length;
}
function _M0MPC15array5Array8capacityGRP27dootask7formula4ExprE(self) {
  return self.buf.length;
}
function _M0MPC15array5Array14resize__bufferGcE(self, new_capacity) {
  const old_buf = self.buf;
  self.buf = [];
  const len = self.len;
  const copy_len = len < new_capacity ? len : new_capacity;
  const new_buf = _M0MPB18UninitializedArray23make__and__blit_2einnerGcE(old_buf, new_capacity, copy_len, 0, 0);
  self.buf = new_buf;
}
function _M0MPC15array5Array14resize__bufferGRP27dootask7formula4ExprE(self, new_capacity) {
  const old_buf = self.buf;
  self.buf = [];
  const len = self.len;
  const copy_len = len < new_capacity ? len : new_capacity;
  const new_buf = _M0MPB18UninitializedArray23make__and__blit_2einnerGRP27dootask7formula4ExprE(old_buf, new_capacity, copy_len, 0, 0);
  self.buf = new_buf;
}
function _M0MPC15array5Array7reallocGcE(self, required) {
  const old_cap = _M0MPC15array5Array8capacityGcE(self);
  const new_cap = _M0FPB23array__growth__capacity(old_cap, self.len, required);
  _M0MPC15array5Array14resize__bufferGcE(self, new_cap);
}
function _M0MPC15array5Array7reallocGRP27dootask7formula4ExprE(self, required) {
  const old_cap = _M0MPC15array5Array8capacityGRP27dootask7formula4ExprE(self);
  const new_cap = _M0FPB23array__growth__capacity(old_cap, self.len, required);
  _M0MPC15array5Array14resize__bufferGRP27dootask7formula4ExprE(self, new_cap);
}
function _M0MPC15array5Array4pushGcE(self, value) {
  if (self.len === self.buf.length) {
    _M0MPC15array5Array7reallocGcE(self, self.len + 1 | 0);
  }
  const length = self.len;
  self.buf[length] = value;
  self.len = length + 1 | 0;
}
function _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(self, value) {
  if (self.len === self.buf.length) {
    _M0MPC15array5Array7reallocGRP27dootask7formula4ExprE(self, self.len + 1 | 0);
  }
  const length = self.len;
  self.buf[length] = value;
  self.len = length + 1 | 0;
}
function _M0FPB36string__contains__code__unit__scalar(str, start, end, code) {
  let _tmp = start;
  while (true) {
    const i = _tmp;
    if (i < end) {
      if (str.charCodeAt(i) === code) {
        return true;
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return false;
}
function _M0FPB28string__contains__code__unit(str, start, end, code) {
  return _M0FPB36string__contains__code__unit__scalar(str, start, end, code);
}
function _M0MPC16string10StringView20contains__code__unit(self, code) {
  return _M0FPB28string__contains__code__unit(self.str, self.start, self.end, code);
}
function _M0MPC16string10StringView8contains(self, str) {
  const _bind = str.end - str.start | 0;
  switch (_bind) {
    case 0: {
      return true;
    }
    case 1: {
      return _M0MPC16string10StringView20contains__code__unit(self, str.str.charCodeAt(str.start));
    }
    default: {
      const _bind$2 = _M0MPC16string10StringView4find(self, str);
      return !(_bind$2 === undefined);
    }
  }
}
function _M0MPC16string6String8contains(self, str) {
  return _M0MPC16string10StringView8contains(new _M0TPC16string10StringView(self, 0, self.length), str);
}
function _M0FPB23build__ascii__char__set(chars) {
  let bits0 = 0;
  let bits1 = 0;
  let bits2 = 0;
  let bits3 = 0;
  const _bind = chars.str;
  const _bind$2 = chars.start;
  const _bind$3 = chars.end;
  let _tmp = _bind$2;
  while (true) {
    const _string_index = _tmp;
    if (_string_index < _bind$3) {
      let _decoded_next_string_index;
      let _decoded_char;
      _L: {
        const _bind$4 = _bind.charCodeAt(_string_index);
        if (_bind$4 >= 55296 && _bind$4 <= 56319 && (_string_index + 1 | 0) < _bind$3) {
          const _bind$5 = _bind.charCodeAt(_string_index + 1 | 0);
          if (_bind$5 >= 56320 && _bind$5 <= 57343) {
            const _tmp$2 = _string_index + 2 | 0;
            const _p = (((Math.imul(_bind$4 - 55296 | 0, 1024) | 0) + _bind$5 | 0) - 56320 | 0) + 65536 | 0;
            _decoded_next_string_index = _tmp$2;
            _decoded_char = _p;
            break _L;
          } else {
            const _tmp$2 = _string_index + 1 | 0;
            const _p = _bind$4;
            _decoded_next_string_index = _tmp$2;
            _decoded_char = _p;
            break _L;
          }
        } else {
          const _tmp$2 = _string_index + 1 | 0;
          const _p = _bind$4;
          _decoded_next_string_index = _tmp$2;
          _decoded_char = _p;
          break _L;
        }
      }
      const code = _decoded_char;
      if (code >>> 0 < 128 >>> 0) {
        const bit = 1 << (code & 31);
        const _bind$4 = code >>> 5 | 0;
        switch (_bind$4) {
          case 0: {
            bits0 = bits0 | bit;
            break;
          }
          case 1: {
            bits1 = bits1 | bit;
            break;
          }
          case 2: {
            bits2 = bits2 | bit;
            break;
          }
          default: {
            bits3 = bits3 | bit;
          }
        }
      } else {
        return undefined;
      }
      _tmp = _decoded_next_string_index;
      continue;
    } else {
      break;
    }
  }
  return { _0: bits0, _1: bits1, _2: bits2, _3: bits3 };
}
function _M0FPB26ascii__char__set__contains(bits0, bits1, bits2, bits3, code) {
  if (code >>> 0 < 128 >>> 0) {
    const bit = 1 << (code & 31);
    const _bind = code >>> 5 | 0;
    switch (_bind) {
      case 0: {
        return (bits0 & bit) !== 0;
      }
      case 1: {
        return (bits1 & bit) !== 0;
      }
      case 2: {
        return (bits2 & bit) !== 0;
      }
      default: {
        return (bits3 & bit) !== 0;
      }
    }
  } else {
    return false;
  }
}
function _M0FPB34string__trim__start__ascii__scalar(str, start, end, bits0, bits1, bits2, bits3) {
  let _tmp = start;
  while (true) {
    const pos = _tmp;
    let _tmp$2;
    if (pos < end) {
      const _p = str.charCodeAt(pos);
      _tmp$2 = _M0FPB26ascii__char__set__contains(bits0, bits1, bits2, bits3, _p);
    } else {
      _tmp$2 = false;
    }
    if (_tmp$2) {
      _tmp = pos + 1 | 0;
      continue;
    } else {
      return pos;
    }
  }
}
function _M0FPB32string__trim__end__ascii__scalar(str, start, end, bits0, bits1, bits2, bits3) {
  let _tmp = end;
  while (true) {
    const pos = _tmp;
    let _tmp$2;
    if (pos > start) {
      const _p = str.charCodeAt(pos - 1 | 0);
      _tmp$2 = _M0FPB26ascii__char__set__contains(bits0, bits1, bits2, bits3, _p);
    } else {
      _tmp$2 = false;
    }
    if (_tmp$2) {
      _tmp = pos - 1 | 0;
      continue;
    } else {
      return pos;
    }
  }
}
function _M0FPB26string__trim__start__ascii(str, start, end, _chars, bits0, bits1, bits2, bits3) {
  return _M0FPB34string__trim__start__ascii__scalar(str, start, end, bits0, bits1, bits2, bits3);
}
function _M0FPB24string__trim__end__ascii(str, start, end, _chars, bits0, bits1, bits2, bits3) {
  return _M0FPB32string__trim__end__ascii__scalar(str, start, end, bits0, bits1, bits2, bits3);
}
function _M0MPC16string10StringView14contains__char(self, c) {
  const len = self.end - self.start | 0;
  if (len > 0) {
    const c$2 = c;
    if (c$2 >= 0 && c$2 <= 65535) {
      return _M0MPC16string10StringView20contains__code__unit(self, c$2 & 65535);
    } else {
      if (c$2 < 0) {
        return false;
      } else {
        if (len >= 2) {
          const adj = c$2 - 65536 | 0;
          const high = 55296 + (adj >> 10) | 0;
          if (high <= 65535) {
            const high$2 = high & 65535;
            const low = (56320 + (adj & 1023) | 0) & 65535;
            let _tmp = 0;
            while (true) {
              const i = _tmp;
              if (i < (len - 1 | 0)) {
                if (self.str.charCodeAt(self.start + i | 0) === high$2) {
                  if (self.str.charCodeAt(self.start + (i + 1 | 0) | 0) === low) {
                    return true;
                  }
                  _tmp = i + 2 | 0;
                  continue;
                }
                _tmp = i + 1 | 0;
                continue;
              } else {
                break;
              }
            }
          } else {
            return false;
          }
        } else {
          return false;
        }
      }
    }
    return false;
  } else {
    return false;
  }
}
function _M0MPC16string10StringView24trim__start__with__chars(self, chars) {
  let _tmp = self;
  while (true) {
    const x = _tmp;
    if ((x.end - x.start | 0) === 0) {
      return x;
    } else {
      const _c = _M0MPC16string6String16unsafe__char__at(x.str, _M0MPC16string6String29offset__of__nth__char_2einner(x.str, 0, x.start, x.end));
      const _tmp$2 = x.str;
      const _bind = _M0MPC16string6String29offset__of__nth__char_2einner(x.str, 1, x.start, x.end);
      let _tmp$3;
      if (_bind === undefined) {
        _tmp$3 = x.end;
      } else {
        const _Some = _bind;
        _tmp$3 = _Some;
      }
      const _x = new _M0TPC16string10StringView(_tmp$2, _tmp$3, x.end);
      if (_M0MPC16string10StringView14contains__char(chars, _c)) {
        _tmp = _x;
        continue;
      } else {
        return x;
      }
    }
  }
}
function _M0MPC16string10StringView22trim__end__with__chars(self, chars) {
  let _tmp = self;
  while (true) {
    const x = _tmp;
    if ((x.end - x.start | 0) === 0) {
      return x;
    } else {
      const _c = _M0MPC16string6String16unsafe__char__at(x.str, _M0MPC16string6String29offset__of__nth__char_2einner(x.str, -1, x.start, x.end));
      const _x = new _M0TPC16string10StringView(x.str, x.start, _M0MPC16string6String29offset__of__nth__char_2einner(x.str, -1, x.start, x.end));
      if (_M0MPC16string10StringView14contains__char(chars, _c)) {
        _tmp = _x;
        continue;
      } else {
        return x;
      }
    }
  }
}
function _M0MPC16string10StringView12trim_2einner(self, chars) {
  const _bind = _M0FPB23build__ascii__char__set(chars);
  if (_bind === undefined) {
    return _M0MPC16string10StringView22trim__end__with__chars(_M0MPC16string10StringView24trim__start__with__chars(self, chars), chars);
  } else {
    const _Some = _bind;
    const _x = _Some;
    const _bits0 = _x._0;
    const _bits1 = _x._1;
    const _bits2 = _x._2;
    const _bits3 = _x._3;
    const start = _M0FPB26string__trim__start__ascii(self.str, self.start, self.end, chars, _bits0, _bits1, _bits2, _bits3);
    const end = _M0FPB24string__trim__end__ascii(self.str, start, self.end, chars, _bits0, _bits1, _bits2, _bits3);
    return new _M0TPC16string10StringView(self.str, start, end);
  }
}
function _M0MPC16string6String12trim_2einner(self, chars) {
  return _M0MPC16string10StringView12trim_2einner(new _M0TPC16string10StringView(self, 0, self.length), chars);
}
function _M0MPC16string6String4trim(self, chars$46$opt) {
  let chars;
  if (chars$46$opt === undefined) {
    chars = _M0MPC16string6String4trimN6recordS897;
  } else {
    const _Some = chars$46$opt;
    chars = _Some;
  }
  return _M0MPC16string6String12trim_2einner(self, chars);
}
function _M0MPB4Iter3mapGcRPC16string10StringViewE(self, f) {
  return new _M0TPB4IterGRPC16string10StringViewE(() => {
    const _bind = _M0MPB4Iter4nextGcE(self);
    if (_bind === -1) {
      return undefined;
    } else {
      const _Some = _bind;
      const _x = _Some;
      return f(_x);
    }
  }, self.size_hint);
}
function _M0IPC14char4CharPB4Show10to__string(self) {
  return String.fromCodePoint(self);
}
function _M0MPC16string10StringView5split(self, sep) {
  const sep_len = sep.end - sep.start | 0;
  if (sep_len === 0) {
    return _M0MPB4Iter3mapGcRPC16string10StringViewE(_M0MPC16string10StringView4iter(self), (c) => {
      const _bind = _M0IPC14char4CharPB4Show10to__string(c);
      return new _M0TPC16string10StringView(_bind, 0, _bind.length);
    });
  }
  const remaining = new _M0TPB8MutLocalGORPC16string10StringViewE(self);
  return _M0MPB4Iter4IterGUssEE(() => {
    const _bind = remaining.val;
    if (_bind === undefined) {
      return undefined;
    } else {
      const _Some = _bind;
      const _view = _Some;
      const _bind$2 = _M0MPC16string10StringView4find(_view, sep);
      if (_bind$2 === undefined) {
        remaining.val = undefined;
        return _view;
      } else {
        const _Some$2 = _bind$2;
        const _end = _Some$2;
        remaining.val = _M0MPC16string10StringView12unsafe__view(_view, _end + sep_len | 0, _view.end - _view.start | 0);
        return _M0MPC16string10StringView12unsafe__view(_view, 0, _end);
      }
    }
  }, undefined);
}
function _M0MPC16string6String5split(self, sep) {
  return _M0MPC16string10StringView5split(new _M0TPC16string10StringView(self, 0, self.length), sep);
}
function _M0MPC16string6String12replace__all(self, old, new$$) {
  const len = self.length;
  const buf = _M0MPB13StringBuilder21StringBuilder_2einner(len);
  const old_len = old.end - old.start | 0;
  const new$2 = _M0MPC16string10StringView9to__owned(new$$);
  if (old_len === 0) {
    buf.val = `${buf.val}${new$2}`;
    const _bind = self.length;
    let _tmp = 0;
    while (true) {
      const _string_index = _tmp;
      if (_string_index < _bind) {
        let _decoded_next_string_index;
        let _decoded_char;
        _L: {
          const _bind$2 = self.charCodeAt(_string_index);
          if (_bind$2 >= 55296 && _bind$2 <= 56319 && (_string_index + 1 | 0) < _bind) {
            const _bind$3 = self.charCodeAt(_string_index + 1 | 0);
            if (_bind$3 >= 56320 && _bind$3 <= 57343) {
              const _tmp$2 = _string_index + 2 | 0;
              const _p = (((Math.imul(_bind$2 - 55296 | 0, 1024) | 0) + _bind$3 | 0) - 56320 | 0) + 65536 | 0;
              _decoded_next_string_index = _tmp$2;
              _decoded_char = _p;
              break _L;
            } else {
              const _tmp$2 = _string_index + 1 | 0;
              const _p = _bind$2;
              _decoded_next_string_index = _tmp$2;
              _decoded_char = _p;
              break _L;
            }
          } else {
            const _tmp$2 = _string_index + 1 | 0;
            const _p = _bind$2;
            _decoded_next_string_index = _tmp$2;
            _decoded_char = _p;
            break _L;
          }
        }
        _M0IPB13StringBuilderPB6Logger11write__char(buf, _decoded_char);
        buf.val = `${buf.val}${new$2}`;
        _tmp = _decoded_next_string_index;
        continue;
      } else {
        break;
      }
    }
    return buf.val;
  } else {
    const first_end = _M0MPC16string6String4find(self, old);
    if (first_end === undefined) {
      return self;
    } else {
      const _Some = first_end;
      const _end = _Some;
      let _tmp = new _M0TPC16string10StringView(self, 0, self.length);
      let _tmp$2 = _end;
      while (true) {
        const view = _tmp;
        const end = _tmp$2;
        const seg = _M0MPC16string10StringView12unsafe__view(view, 0, end);
        _M0IP016_24default__implPB6Logger16write__substringGRPB13StringBuilderE(buf, seg.str, seg.start, seg.end - seg.start | 0);
        buf.val = `${buf.val}${new$2}`;
        if ((end + old_len | 0) <= len) {
          const next_view = _M0MPC16string10StringView12unsafe__view(view, end + old_len | 0, view.end - view.start | 0);
          const _bind = _M0MPC16string10StringView4find(next_view, old);
          if (_bind === undefined) {
            _M0IP016_24default__implPB6Logger16write__substringGRPB13StringBuilderE(buf, next_view.str, next_view.start, next_view.end - next_view.start | 0);
            break;
          } else {
            const _Some$2 = _bind;
            const _next_end = _Some$2;
            _tmp = next_view;
            _tmp$2 = _next_end;
            continue;
          }
        } else {
          break;
        }
      }
      return buf.val;
    }
  }
}
function _M0MPC14char4Char20is__ascii__uppercase(self) {
  return self >= 65 && self <= 90;
}
function _M0MPC16string6String9to__lower(self) {
  const _bind = _M0MPC16string6String8find__by(self, (c) => _M0MPC14char4Char20is__ascii__uppercase(c));
  if (_bind === undefined) {
    return self;
  } else {
    const _Some = _bind;
    const _idx = _Some;
    const buf = _M0MPB13StringBuilder21StringBuilder_2einner(self.length);
    const head = new _M0TPC16string10StringView(self, 0, _idx);
    _M0IP016_24default__implPB6Logger16write__substringGRPB13StringBuilderE(buf, head.str, head.start, _idx);
    const _bind_end = self.length;
    let _tmp = _idx;
    while (true) {
      const _string_index = _tmp;
      if (_string_index < _bind_end) {
        let _decoded_next_string_index;
        let _decoded_char;
        _L: {
          const _bind$2 = self.charCodeAt(_string_index);
          if (_bind$2 >= 55296 && _bind$2 <= 56319 && (_string_index + 1 | 0) < _bind_end) {
            const _bind$3 = self.charCodeAt(_string_index + 1 | 0);
            if (_bind$3 >= 56320 && _bind$3 <= 57343) {
              const _tmp$2 = _string_index + 2 | 0;
              const _p = (((Math.imul(_bind$2 - 55296 | 0, 1024) | 0) + _bind$3 | 0) - 56320 | 0) + 65536 | 0;
              _decoded_next_string_index = _tmp$2;
              _decoded_char = _p;
              break _L;
            } else {
              const _tmp$2 = _string_index + 1 | 0;
              const _p = _bind$2;
              _decoded_next_string_index = _tmp$2;
              _decoded_char = _p;
              break _L;
            }
          } else {
            const _tmp$2 = _string_index + 1 | 0;
            const _p = _bind$2;
            _decoded_next_string_index = _tmp$2;
            _decoded_char = _p;
            break _L;
          }
        }
        if (_M0MPC14char4Char20is__ascii__uppercase(_decoded_char)) {
          _M0IPB13StringBuilderPB6Logger11write__char(buf, _decoded_char + 32 | 0);
        } else {
          _M0IPB13StringBuilderPB6Logger11write__char(buf, _decoded_char);
        }
        _tmp = _decoded_next_string_index;
        continue;
      } else {
        break;
      }
    }
    return buf.val;
  }
}
function _M0MPC14char4Char20is__ascii__lowercase(self) {
  return self >= 97 && self <= 122;
}
function _M0MPC16string6String9to__upper(self) {
  const _bind = _M0MPC16string6String8find__by(self, (c) => _M0MPC14char4Char20is__ascii__lowercase(c));
  if (_bind === undefined) {
    return self;
  } else {
    const _Some = _bind;
    const _idx = _Some;
    const buf = _M0MPB13StringBuilder21StringBuilder_2einner(self.length);
    const head = new _M0TPC16string10StringView(self, 0, _idx);
    _M0IP016_24default__implPB6Logger16write__substringGRPB13StringBuilderE(buf, head.str, head.start, _idx);
    const _bind_end = self.length;
    let _tmp = _idx;
    while (true) {
      const _string_index = _tmp;
      if (_string_index < _bind_end) {
        let _decoded_next_string_index;
        let _decoded_char;
        _L: {
          const _bind$2 = self.charCodeAt(_string_index);
          if (_bind$2 >= 55296 && _bind$2 <= 56319 && (_string_index + 1 | 0) < _bind_end) {
            const _bind$3 = self.charCodeAt(_string_index + 1 | 0);
            if (_bind$3 >= 56320 && _bind$3 <= 57343) {
              const _tmp$2 = _string_index + 2 | 0;
              const _p = (((Math.imul(_bind$2 - 55296 | 0, 1024) | 0) + _bind$3 | 0) - 56320 | 0) + 65536 | 0;
              _decoded_next_string_index = _tmp$2;
              _decoded_char = _p;
              break _L;
            } else {
              const _tmp$2 = _string_index + 1 | 0;
              const _p = _bind$2;
              _decoded_next_string_index = _tmp$2;
              _decoded_char = _p;
              break _L;
            }
          } else {
            const _tmp$2 = _string_index + 1 | 0;
            const _p = _bind$2;
            _decoded_next_string_index = _tmp$2;
            _decoded_char = _p;
            break _L;
          }
        }
        if (_M0MPC14char4Char20is__ascii__lowercase(_decoded_char)) {
          _M0IPB13StringBuilderPB6Logger11write__char(buf, _decoded_char - 32 | 0);
        } else {
          _M0IPB13StringBuilderPB6Logger11write__char(buf, _decoded_char);
        }
        _tmp = _decoded_next_string_index;
        continue;
      } else {
        break;
      }
    }
    return buf.val;
  }
}
function _M0MPC16string10StringView3get(self, idx) {
  return idx >= 0 && idx < (self.end - self.start | 0) ? self.str.charCodeAt(self.start + idx | 0) : -1;
}
function _M0MPC16string10StringView9get__char(self, idx) {
  if (idx >= 0 && idx < (self.end - self.start | 0)) {
    const c = self.str.charCodeAt(self.start + idx | 0);
    if (c >= 55296 && c <= 56319) {
      if ((idx + 1 | 0) < (self.end - self.start | 0)) {
        const next = self.str.charCodeAt(self.start + (idx + 1 | 0) | 0);
        return next >= 56320 && next <= 57343 ? _M0FPB32code__point__of__surrogate__pair(c, next) : -1;
      } else {
        return -1;
      }
    } else {
      return c >= 56320 && c <= 57343 ? -1 : c;
    }
  } else {
    return -1;
  }
}
function _M0IPC16string6StringPB12ToStringView16to__string__view(self) {
  return new _M0TPC16string10StringView(self, 0, self.length);
}
function _M0FPB19join__string__viewsGsE(parts, separator) {
  if ((parts.end - parts.start | 0) === 0) {
    return "";
  } else {
    if ((parts.end - parts.start | 0) === 1) {
      const _one = parts.buf[parts.start];
      return _M0MPC16string10StringView9to__owned(_M0IPC16string6StringPB12ToStringView16to__string__view(_one));
    } else {
      const _first = parts.buf[parts.start];
      const _x_buf = parts.buf;
      const _x_start = 1 + parts.start | 0;
      const _x_end = parts.end;
      const separator$2 = _M0MPC16string10StringView9to__owned(separator);
      let result = _M0MPC16string10StringView9to__owned(_M0IPC16string6StringPB12ToStringView16to__string__view(_first));
      const _bind = _x_end - _x_start | 0;
      let _tmp = 0;
      while (true) {
        const _ = _tmp;
        if (_ < _bind) {
          const part = _x_buf[_x_start + _ | 0];
          result = `${result}${separator$2}`;
          result = `${result}${_M0MPC16string10StringView9to__owned(_M0IPC16string6StringPB12ToStringView16to__string__view(part))}`;
          _tmp = _ + 1 | 0;
          continue;
        } else {
          break;
        }
      }
      return result;
    }
  }
}
function _M0IPC16string6StringPB7Compare7compare(self, other) {
  const len = self.length;
  const _bind = $compare_int(len, other.length);
  if (_bind === 0) {
    let _tmp = 0;
    while (true) {
      const i = _tmp;
      if (i < len) {
        const x = self.charCodeAt(i);
        const y = other.charCodeAt(i);
        if (x !== y) {
          return x < y ? -1 : 1;
        }
        _tmp = i + 1 | 0;
        continue;
      } else {
        break;
      }
    }
    return 0;
  } else {
    return _bind;
  }
}
function _M0MPC16string6String9to__array(self) {
  const chars = _M0MPC15array5Array13Array_2einnerGcE(self.length);
  const _bind = self.length;
  let _tmp = 0;
  while (true) {
    const _string_index = _tmp;
    if (_string_index < _bind) {
      let _decoded_next_string_index;
      let _decoded_char;
      _L: {
        const _bind$2 = self.charCodeAt(_string_index);
        if (_bind$2 >= 55296 && _bind$2 <= 56319 && (_string_index + 1 | 0) < _bind) {
          const _bind$3 = self.charCodeAt(_string_index + 1 | 0);
          if (_bind$3 >= 56320 && _bind$3 <= 57343) {
            const _tmp$2 = _string_index + 2 | 0;
            const _p = (((Math.imul(_bind$2 - 55296 | 0, 1024) | 0) + _bind$3 | 0) - 56320 | 0) + 65536 | 0;
            _decoded_next_string_index = _tmp$2;
            _decoded_char = _p;
            break _L;
          } else {
            const _tmp$2 = _string_index + 1 | 0;
            const _p = _bind$2;
            _decoded_next_string_index = _tmp$2;
            _decoded_char = _p;
            break _L;
          }
        } else {
          const _tmp$2 = _string_index + 1 | 0;
          const _p = _bind$2;
          _decoded_next_string_index = _tmp$2;
          _decoded_char = _p;
          break _L;
        }
      }
      _M0MPC15array5Array4pushGcE(chars, _decoded_char);
      _tmp = _decoded_next_string_index;
      continue;
    } else {
      break;
    }
  }
  return chars;
}
function _M0IPC13int3IntPB4Show10to__string(self) {
  return _M0MPC13int3Int18to__string_2einner(self, 10);
}
function _M0MPC15array9ArrayView4joinGsE(self, separator) {
  return _M0FPB19join__string__viewsGsE(self, separator);
}
function _M0MPC16option6Option10unwrap__orGcE(self, default$$) {
  if (self === -1) {
    return default$$;
  } else {
    const _Some = self;
    const _t = _Some;
    return _t;
  }
}
function _M0MPC16option6Option3mapGRPC16string10StringViewsE(self, f) {
  if (self === undefined) {
    return undefined;
  } else {
    const _Some = self;
    const _t = _Some;
    return f(_t);
  }
}
function _M0FPB21calc__grow__threshold(capacity) {
  return (Math.imul(capacity / 16 | 0, 13) | 0) + ((Math.imul(capacity % 16 | 0, 13) | 0) / 16 | 0) | 0;
}
function _M0MPC13int3Int20next__power__of__two(self) {
  if (self >= 0) {
    if (self <= 1) {
      return 1;
    }
    if (self > 1073741824) {
      return 1073741824;
    }
    return (2147483647 >> (Math.clz32(self - 1 | 0) - 1 | 0)) + 1 | 0;
  } else {
    return $panic();
  }
}
function _M0FPB8new__mapGsiE(capacity) {
  const capacity$2 = _M0MPC13int3Int20next__power__of__two(capacity);
  const _bind = capacity$2 - 1 | 0;
  const _bind$2 = _M0FPB21calc__grow__threshold(capacity$2);
  const _bind$3 = $make_array_len_and_init(capacity$2, undefined);
  const _bind$4 = undefined;
  return new _M0TPB3MapGsiE(_bind$3, 0, capacity$2, _bind, _bind$2, _bind$4, -1);
}
function _M0FPB8new__mapGsRP27dootask7formula4ExprE(capacity) {
  const capacity$2 = _M0MPC13int3Int20next__power__of__two(capacity);
  const _bind = capacity$2 - 1 | 0;
  const _bind$2 = _M0FPB21calc__grow__threshold(capacity$2);
  const _bind$3 = $make_array_len_and_init(capacity$2, undefined);
  const _bind$4 = undefined;
  return new _M0TPB3MapGsRP27dootask7formula4ExprE(_bind$3, 0, capacity$2, _bind, _bind$2, _bind$4, -1);
}
function _M0FPB8new__mapGsbE(capacity) {
  const capacity$2 = _M0MPC13int3Int20next__power__of__two(capacity);
  const _bind = capacity$2 - 1 | 0;
  const _bind$2 = _M0FPB21calc__grow__threshold(capacity$2);
  const _bind$3 = $make_array_len_and_init(capacity$2, undefined);
  const _bind$4 = undefined;
  return new _M0TPB3MapGsbE(_bind$3, 0, capacity$2, _bind, _bind$2, _bind$4, -1);
}
function _M0FPB21capacity__for__length(length) {
  if (length <= _M0FPB21calc__grow__threshold(1073741824)) {
    let capacity = _M0MPC13int3Int20next__power__of__two(length);
    if (length > _M0FPB21calc__grow__threshold(capacity)) {
      capacity = Math.imul(capacity, 2) | 0;
    }
    return capacity;
  } else {
    return $panic("Map capacity overflow");
  }
}
function _M0MPB3Map20add__entry__to__tailGsiE(self, idx, entry) {
  const _bind = self.tail;
  if (_bind === -1) {
    self.head = entry;
  } else {
    const _tmp = self.entries;
    const _p = _bind >>> 0 < _tmp.length ? _tmp[_bind] : $oob();
    let _tmp$2;
    if (_p === undefined) {
      _tmp$2 = $panic();
    } else {
      const _p$2 = _p;
      _tmp$2 = _p$2;
    }
    _tmp$2.next = entry;
  }
  self.tail = idx;
  self.entries[idx] = entry;
  self.size = self.size + 1 | 0;
}
function _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry) {
  const _bind = self.tail;
  if (_bind === -1) {
    self.head = entry;
  } else {
    const _tmp = self.entries;
    const _p = _bind >>> 0 < _tmp.length ? _tmp[_bind] : $oob();
    let _tmp$2;
    if (_p === undefined) {
      _tmp$2 = $panic();
    } else {
      const _p$2 = _p;
      _tmp$2 = _p$2;
    }
    _tmp$2.next = entry;
  }
  self.tail = idx;
  self.entries[idx] = entry;
  self.size = self.size + 1 | 0;
}
function _M0MPB3Map20add__entry__to__tailGsbE(self, idx, entry) {
  const _bind = self.tail;
  if (_bind === -1) {
    self.head = entry;
  } else {
    const _tmp = self.entries;
    const _p = _bind >>> 0 < _tmp.length ? _tmp[_bind] : $oob();
    let _tmp$2;
    if (_p === undefined) {
      _tmp$2 = $panic();
    } else {
      const _p$2 = _p;
      _tmp$2 = _p$2;
    }
    _tmp$2.next = entry;
  }
  self.tail = idx;
  self.entries[idx] = entry;
  self.size = self.size + 1 | 0;
}
function _M0MPB3Map10set__entryGsiE(self, entry, new_idx) {
  const _bind = entry.next;
  if (_bind === undefined) {
    self.tail = new_idx;
  } else {
    const _Some = _bind;
    const _next = _Some;
    _next.prev = new_idx;
  }
  self.entries[new_idx] = entry;
}
function _M0MPB3Map10set__entryGsRP27dootask7formula4ExprE(self, entry, new_idx) {
  const _bind = entry.next;
  if (_bind === undefined) {
    self.tail = new_idx;
  } else {
    const _Some = _bind;
    const _next = _Some;
    _next.prev = new_idx;
  }
  self.entries[new_idx] = entry;
}
function _M0MPB3Map10set__entryGsbE(self, entry, new_idx) {
  const _bind = entry.next;
  if (_bind === undefined) {
    self.tail = new_idx;
  } else {
    const _Some = _bind;
    const _next = _Some;
    _next.prev = new_idx;
  }
  self.entries[new_idx] = entry;
}
function _M0MPB3Map10push__awayGsiE(self, idx, entry) {
  let _tmp = entry.psl + 1 | 0;
  let _tmp$2 = idx + 1 & self.capacity_mask;
  let _tmp$3 = entry;
  while (true) {
    const psl = _tmp;
    const idx$2 = _tmp$2;
    const entry$2 = _tmp$3;
    const _bind = self.entries[idx$2];
    if (_bind === undefined) {
      entry$2.psl = psl;
      _M0MPB3Map10set__entryGsiE(self, entry$2, idx$2);
      return;
    } else {
      const _Some = _bind;
      const _curr_entry = _Some;
      if (psl > _curr_entry.psl) {
        entry$2.psl = psl;
        _M0MPB3Map10set__entryGsiE(self, entry$2, idx$2);
        _tmp = _curr_entry.psl + 1 | 0;
        _tmp$2 = idx$2 + 1 & self.capacity_mask;
        _tmp$3 = _curr_entry;
        continue;
      } else {
        _tmp = psl + 1 | 0;
        _tmp$2 = idx$2 + 1 & self.capacity_mask;
        continue;
      }
    }
  }
}
function _M0MPB3Map10push__awayGsRP27dootask7formula4ExprE(self, idx, entry) {
  let _tmp = entry.psl + 1 | 0;
  let _tmp$2 = idx + 1 & self.capacity_mask;
  let _tmp$3 = entry;
  while (true) {
    const psl = _tmp;
    const idx$2 = _tmp$2;
    const entry$2 = _tmp$3;
    const _bind = self.entries[idx$2];
    if (_bind === undefined) {
      entry$2.psl = psl;
      _M0MPB3Map10set__entryGsRP27dootask7formula4ExprE(self, entry$2, idx$2);
      return;
    } else {
      const _Some = _bind;
      const _curr_entry = _Some;
      if (psl > _curr_entry.psl) {
        entry$2.psl = psl;
        _M0MPB3Map10set__entryGsRP27dootask7formula4ExprE(self, entry$2, idx$2);
        _tmp = _curr_entry.psl + 1 | 0;
        _tmp$2 = idx$2 + 1 & self.capacity_mask;
        _tmp$3 = _curr_entry;
        continue;
      } else {
        _tmp = psl + 1 | 0;
        _tmp$2 = idx$2 + 1 & self.capacity_mask;
        continue;
      }
    }
  }
}
function _M0MPB3Map10push__awayGsbE(self, idx, entry) {
  let _tmp = entry.psl + 1 | 0;
  let _tmp$2 = idx + 1 & self.capacity_mask;
  let _tmp$3 = entry;
  while (true) {
    const psl = _tmp;
    const idx$2 = _tmp$2;
    const entry$2 = _tmp$3;
    const _bind = self.entries[idx$2];
    if (_bind === undefined) {
      entry$2.psl = psl;
      _M0MPB3Map10set__entryGsbE(self, entry$2, idx$2);
      return;
    } else {
      const _Some = _bind;
      const _curr_entry = _Some;
      if (psl > _curr_entry.psl) {
        entry$2.psl = psl;
        _M0MPB3Map10set__entryGsbE(self, entry$2, idx$2);
        _tmp = _curr_entry.psl + 1 | 0;
        _tmp$2 = idx$2 + 1 & self.capacity_mask;
        _tmp$3 = _curr_entry;
        continue;
      } else {
        _tmp = psl + 1 | 0;
        _tmp$2 = idx$2 + 1 & self.capacity_mask;
        continue;
      }
    }
  }
}
function _M0MPB3Map20rehash__place__entryGsiE(self, outer) {
  const hash = outer.hash;
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const psl = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      outer.psl = psl;
      outer.prev = self.tail;
      _M0MPB3Map20add__entry__to__tailGsiE(self, idx, outer);
      return undefined;
    } else {
      const _Some = _bind;
      const _curr = _Some;
      if (psl > _curr.psl) {
        _M0MPB3Map10push__awayGsiE(self, idx, _curr);
        outer.psl = psl;
        outer.prev = self.tail;
        _M0MPB3Map20add__entry__to__tailGsiE(self, idx, outer);
        return undefined;
      } else {
        _tmp = psl + 1 | 0;
        _tmp$2 = idx + 1 & self.capacity_mask;
        continue;
      }
    }
  }
}
function _M0MPB3Map20rehash__place__entryGsRP27dootask7formula4ExprE(self, outer) {
  const hash = outer.hash;
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const psl = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      outer.psl = psl;
      outer.prev = self.tail;
      _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, outer);
      return undefined;
    } else {
      const _Some = _bind;
      const _curr = _Some;
      if (psl > _curr.psl) {
        _M0MPB3Map10push__awayGsRP27dootask7formula4ExprE(self, idx, _curr);
        outer.psl = psl;
        outer.prev = self.tail;
        _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, outer);
        return undefined;
      } else {
        _tmp = psl + 1 | 0;
        _tmp$2 = idx + 1 & self.capacity_mask;
        continue;
      }
    }
  }
}
function _M0MPB3Map20rehash__place__entryGsbE(self, outer) {
  const hash = outer.hash;
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const psl = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      outer.psl = psl;
      outer.prev = self.tail;
      _M0MPB3Map20add__entry__to__tailGsbE(self, idx, outer);
      return undefined;
    } else {
      const _Some = _bind;
      const _curr = _Some;
      if (psl > _curr.psl) {
        _M0MPB3Map10push__awayGsbE(self, idx, _curr);
        outer.psl = psl;
        outer.prev = self.tail;
        _M0MPB3Map20add__entry__to__tailGsbE(self, idx, outer);
        return undefined;
      } else {
        _tmp = psl + 1 | 0;
        _tmp$2 = idx + 1 & self.capacity_mask;
        continue;
      }
    }
  }
}
function _M0MPB3Map4growGsiE(self) {
  const old_head = self.head;
  const new_capacity = self.capacity << 1;
  self.entries = $make_array_len_and_init(new_capacity, undefined);
  self.capacity = new_capacity;
  self.capacity_mask = new_capacity - 1 | 0;
  self.grow_at = _M0FPB21calc__grow__threshold(self.capacity);
  self.size = 0;
  self.head = undefined;
  self.tail = -1;
  let _tmp = old_head;
  while (true) {
    const x = _tmp;
    if (x === undefined) {
      return;
    } else {
      const _Some = x;
      const _e = _Some;
      const next_in_chain = _e.next;
      _e.next = undefined;
      _M0MPB3Map20rehash__place__entryGsiE(self, _e);
      _tmp = next_in_chain;
      continue;
    }
  }
}
function _M0MPB3Map4growGsRP27dootask7formula4ExprE(self) {
  const old_head = self.head;
  const new_capacity = self.capacity << 1;
  self.entries = $make_array_len_and_init(new_capacity, undefined);
  self.capacity = new_capacity;
  self.capacity_mask = new_capacity - 1 | 0;
  self.grow_at = _M0FPB21calc__grow__threshold(self.capacity);
  self.size = 0;
  self.head = undefined;
  self.tail = -1;
  let _tmp = old_head;
  while (true) {
    const x = _tmp;
    if (x === undefined) {
      return;
    } else {
      const _Some = x;
      const _e = _Some;
      const next_in_chain = _e.next;
      _e.next = undefined;
      _M0MPB3Map20rehash__place__entryGsRP27dootask7formula4ExprE(self, _e);
      _tmp = next_in_chain;
      continue;
    }
  }
}
function _M0MPB3Map4growGsbE(self) {
  const old_head = self.head;
  const new_capacity = self.capacity << 1;
  self.entries = $make_array_len_and_init(new_capacity, undefined);
  self.capacity = new_capacity;
  self.capacity_mask = new_capacity - 1 | 0;
  self.grow_at = _M0FPB21calc__grow__threshold(self.capacity);
  self.size = 0;
  self.head = undefined;
  self.tail = -1;
  let _tmp = old_head;
  while (true) {
    const x = _tmp;
    if (x === undefined) {
      return;
    } else {
      const _Some = x;
      const _e = _Some;
      const next_in_chain = _e.next;
      _e.next = undefined;
      _M0MPB3Map20rehash__place__entryGsbE(self, _e);
      _tmp = next_in_chain;
      continue;
    }
  }
}
function _M0MPB3Map15set__with__hashGsiE(self, key, value, hash) {
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const psl = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      if (self.size >= self.grow_at) {
        _M0MPB3Map4growGsiE(self);
        _tmp = 0;
        _tmp$2 = hash & self.capacity_mask;
        continue;
      }
      const _bind$2 = self.tail;
      const _bind$3 = undefined;
      const entry = new _M0TPB5EntryGsiE(_bind$2, _bind$3, psl, hash, key, value);
      _M0MPB3Map20add__entry__to__tailGsiE(self, idx, entry);
      return undefined;
    } else {
      const _Some = _bind;
      const _curr_entry = _Some;
      if (_curr_entry.hash === hash && _curr_entry.key === key) {
        _curr_entry.value = value;
        return undefined;
      }
      if (psl > _curr_entry.psl) {
        if (self.size >= self.grow_at) {
          _M0MPB3Map4growGsiE(self);
          _tmp = 0;
          _tmp$2 = hash & self.capacity_mask;
          continue;
        }
        _M0MPB3Map10push__awayGsiE(self, idx, _curr_entry);
        const _bind$2 = self.tail;
        const _bind$3 = undefined;
        const entry = new _M0TPB5EntryGsiE(_bind$2, _bind$3, psl, hash, key, value);
        _M0MPB3Map20add__entry__to__tailGsiE(self, idx, entry);
        return undefined;
      }
      _tmp = psl + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map15set__with__hashGsRP27dootask7formula4ExprE(self, key, value, hash) {
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const psl = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      if (self.size >= self.grow_at) {
        _M0MPB3Map4growGsRP27dootask7formula4ExprE(self);
        _tmp = 0;
        _tmp$2 = hash & self.capacity_mask;
        continue;
      }
      const _bind$2 = self.tail;
      const _bind$3 = undefined;
      const entry = new _M0TPB5EntryGsRP27dootask7formula4ExprE(_bind$2, _bind$3, psl, hash, key, value);
      _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry);
      return undefined;
    } else {
      const _Some = _bind;
      const _curr_entry = _Some;
      if (_curr_entry.hash === hash && _curr_entry.key === key) {
        _curr_entry.value = value;
        return undefined;
      }
      if (psl > _curr_entry.psl) {
        if (self.size >= self.grow_at) {
          _M0MPB3Map4growGsRP27dootask7formula4ExprE(self);
          _tmp = 0;
          _tmp$2 = hash & self.capacity_mask;
          continue;
        }
        _M0MPB3Map10push__awayGsRP27dootask7formula4ExprE(self, idx, _curr_entry);
        const _bind$2 = self.tail;
        const _bind$3 = undefined;
        const entry = new _M0TPB5EntryGsRP27dootask7formula4ExprE(_bind$2, _bind$3, psl, hash, key, value);
        _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry);
        return undefined;
      }
      _tmp = psl + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map15set__with__hashGssE(self, key, value, hash) {
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const psl = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      if (self.size >= self.grow_at) {
        _M0MPB3Map4growGsRP27dootask7formula4ExprE(self);
        _tmp = 0;
        _tmp$2 = hash & self.capacity_mask;
        continue;
      }
      const _bind$2 = self.tail;
      const _bind$3 = undefined;
      const entry = new _M0TPB5EntryGssE(_bind$2, _bind$3, psl, hash, key, value);
      _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry);
      return undefined;
    } else {
      const _Some = _bind;
      const _curr_entry = _Some;
      if (_curr_entry.hash === hash && _curr_entry.key === key) {
        _curr_entry.value = value;
        return undefined;
      }
      if (psl > _curr_entry.psl) {
        if (self.size >= self.grow_at) {
          _M0MPB3Map4growGsRP27dootask7formula4ExprE(self);
          _tmp = 0;
          _tmp$2 = hash & self.capacity_mask;
          continue;
        }
        _M0MPB3Map10push__awayGsRP27dootask7formula4ExprE(self, idx, _curr_entry);
        const _bind$2 = self.tail;
        const _bind$3 = undefined;
        const entry = new _M0TPB5EntryGssE(_bind$2, _bind$3, psl, hash, key, value);
        _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry);
        return undefined;
      }
      _tmp = psl + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map15set__with__hashGsRPC14json4JsonE(self, key, value, hash) {
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const psl = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      if (self.size >= self.grow_at) {
        _M0MPB3Map4growGsRP27dootask7formula4ExprE(self);
        _tmp = 0;
        _tmp$2 = hash & self.capacity_mask;
        continue;
      }
      const _bind$2 = self.tail;
      const _bind$3 = undefined;
      const entry = new _M0TPB5EntryGsRPC14json4JsonE(_bind$2, _bind$3, psl, hash, key, value);
      _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry);
      return undefined;
    } else {
      const _Some = _bind;
      const _curr_entry = _Some;
      if (_curr_entry.hash === hash && _curr_entry.key === key) {
        _curr_entry.value = value;
        return undefined;
      }
      if (psl > _curr_entry.psl) {
        if (self.size >= self.grow_at) {
          _M0MPB3Map4growGsRP27dootask7formula4ExprE(self);
          _tmp = 0;
          _tmp$2 = hash & self.capacity_mask;
          continue;
        }
        _M0MPB3Map10push__awayGsRP27dootask7formula4ExprE(self, idx, _curr_entry);
        const _bind$2 = self.tail;
        const _bind$3 = undefined;
        const entry = new _M0TPB5EntryGsRPC14json4JsonE(_bind$2, _bind$3, psl, hash, key, value);
        _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry);
        return undefined;
      }
      _tmp = psl + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map15set__with__hashGsbE(self, key, value, hash) {
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const psl = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      if (self.size >= self.grow_at) {
        _M0MPB3Map4growGsbE(self);
        _tmp = 0;
        _tmp$2 = hash & self.capacity_mask;
        continue;
      }
      const _bind$2 = self.tail;
      const _bind$3 = undefined;
      const entry = new _M0TPB5EntryGsbE(_bind$2, _bind$3, psl, hash, key, value);
      _M0MPB3Map20add__entry__to__tailGsbE(self, idx, entry);
      return undefined;
    } else {
      const _Some = _bind;
      const _curr_entry = _Some;
      if (_curr_entry.hash === hash && _curr_entry.key === key) {
        _curr_entry.value = value;
        return undefined;
      }
      if (psl > _curr_entry.psl) {
        if (self.size >= self.grow_at) {
          _M0MPB3Map4growGsbE(self);
          _tmp = 0;
          _tmp$2 = hash & self.capacity_mask;
          continue;
        }
        _M0MPB3Map10push__awayGsbE(self, idx, _curr_entry);
        const _bind$2 = self.tail;
        const _bind$3 = undefined;
        const entry = new _M0TPB5EntryGsbE(_bind$2, _bind$3, psl, hash, key, value);
        _M0MPB3Map20add__entry__to__tailGsbE(self, idx, entry);
        return undefined;
      }
      _tmp = psl + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map15set__with__hashGsRPB5ArrayGsEE(self, key, value, hash) {
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const psl = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      if (self.size >= self.grow_at) {
        _M0MPB3Map4growGsRP27dootask7formula4ExprE(self);
        _tmp = 0;
        _tmp$2 = hash & self.capacity_mask;
        continue;
      }
      const _bind$2 = self.tail;
      const _bind$3 = undefined;
      const entry = new _M0TPB5EntryGsRPB5ArrayGsEE(_bind$2, _bind$3, psl, hash, key, value);
      _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry);
      return undefined;
    } else {
      const _Some = _bind;
      const _curr_entry = _Some;
      if (_curr_entry.hash === hash && _curr_entry.key === key) {
        _curr_entry.value = value;
        return undefined;
      }
      if (psl > _curr_entry.psl) {
        if (self.size >= self.grow_at) {
          _M0MPB3Map4growGsRP27dootask7formula4ExprE(self);
          _tmp = 0;
          _tmp$2 = hash & self.capacity_mask;
          continue;
        }
        _M0MPB3Map10push__awayGsRP27dootask7formula4ExprE(self, idx, _curr_entry);
        const _bind$2 = self.tail;
        const _bind$3 = undefined;
        const entry = new _M0TPB5EntryGsRPB5ArrayGsEE(_bind$2, _bind$3, psl, hash, key, value);
        _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry);
        return undefined;
      }
      _tmp = psl + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map15set__with__hashGsRP27dootask7formula5ValueE(self, key, value, hash) {
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const psl = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      if (self.size >= self.grow_at) {
        _M0MPB3Map4growGsRP27dootask7formula4ExprE(self);
        _tmp = 0;
        _tmp$2 = hash & self.capacity_mask;
        continue;
      }
      const _bind$2 = self.tail;
      const _bind$3 = undefined;
      const entry = new _M0TPB5EntryGsRP27dootask7formula5ValueE(_bind$2, _bind$3, psl, hash, key, value);
      _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry);
      return undefined;
    } else {
      const _Some = _bind;
      const _curr_entry = _Some;
      if (_curr_entry.hash === hash && _curr_entry.key === key) {
        _curr_entry.value = value;
        return undefined;
      }
      if (psl > _curr_entry.psl) {
        if (self.size >= self.grow_at) {
          _M0MPB3Map4growGsRP27dootask7formula4ExprE(self);
          _tmp = 0;
          _tmp$2 = hash & self.capacity_mask;
          continue;
        }
        _M0MPB3Map10push__awayGsRP27dootask7formula4ExprE(self, idx, _curr_entry);
        const _bind$2 = self.tail;
        const _bind$3 = undefined;
        const entry = new _M0TPB5EntryGsRP27dootask7formula5ValueE(_bind$2, _bind$3, psl, hash, key, value);
        _M0MPB3Map20add__entry__to__tailGsRP27dootask7formula4ExprE(self, idx, entry);
        return undefined;
      }
      _tmp = psl + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map3setGsiE(self, key, value) {
  _M0MPB3Map15set__with__hashGsiE(self, key, value, _M0IPC16string6StringPB4Hash4hash(key));
}
function _M0MPB3Map3setGsRP27dootask7formula4ExprE(self, key, value) {
  _M0MPB3Map15set__with__hashGsRP27dootask7formula4ExprE(self, key, value, _M0IPC16string6StringPB4Hash4hash(key));
}
function _M0MPB3Map3setGssE(self, key, value) {
  _M0MPB3Map15set__with__hashGssE(self, key, value, _M0IPC16string6StringPB4Hash4hash(key));
}
function _M0MPB3Map3setGsRPC14json4JsonE(self, key, value) {
  _M0MPB3Map15set__with__hashGsRPC14json4JsonE(self, key, value, _M0IPC16string6StringPB4Hash4hash(key));
}
function _M0MPB3Map3setGsbE(self, key, value) {
  _M0MPB3Map15set__with__hashGsbE(self, key, value, _M0IPC16string6StringPB4Hash4hash(key));
}
function _M0MPB3Map3setGsRPB5ArrayGsEE(self, key, value) {
  _M0MPB3Map15set__with__hashGsRPB5ArrayGsEE(self, key, value, _M0IPC16string6StringPB4Hash4hash(key));
}
function _M0MPB3Map3setGsRP27dootask7formula5ValueE(self, key, value) {
  _M0MPB3Map15set__with__hashGsRP27dootask7formula5ValueE(self, key, value, _M0IPC16string6StringPB4Hash4hash(key));
}
function _M0MPB3Map3MapGsiE(arr, capacity) {
  const length = arr.end - arr.start | 0;
  let capacity$2;
  if (capacity === undefined) {
    capacity$2 = length === 0 ? 8 : _M0FPB21capacity__for__length(length);
  } else {
    const _Some = capacity;
    const _capacity = _Some;
    capacity$2 = _capacity >= 0 ? _M0FPB21capacity__for__length(_capacity > length ? _capacity : length) : $panic("capacity must be non-negative");
  }
  const m = _M0FPB8new__mapGsiE(capacity$2);
  const _bind = arr.end - arr.start | 0;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const e = arr.buf[arr.start + _ | 0];
      _M0MPB3Map3setGsiE(m, e._0, e._1);
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return m;
}
function _M0MPB3Map3MapGsRP27dootask7formula4ExprE(arr, capacity) {
  const length = arr.end - arr.start | 0;
  let capacity$2;
  if (capacity === undefined) {
    capacity$2 = length === 0 ? 8 : _M0FPB21capacity__for__length(length);
  } else {
    const _Some = capacity;
    const _capacity = _Some;
    capacity$2 = _capacity >= 0 ? _M0FPB21capacity__for__length(_capacity > length ? _capacity : length) : $panic("capacity must be non-negative");
  }
  const m = _M0FPB8new__mapGsRP27dootask7formula4ExprE(capacity$2);
  const _bind = arr.end - arr.start | 0;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const e = arr.buf[arr.start + _ | 0];
      _M0MPB3Map3setGsRP27dootask7formula4ExprE(m, e._0, e._1);
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return m;
}
function _M0MPB3Map3MapGssE(arr, capacity) {
  const length = arr.end - arr.start | 0;
  let capacity$2;
  if (capacity === undefined) {
    capacity$2 = length === 0 ? 8 : _M0FPB21capacity__for__length(length);
  } else {
    const _Some = capacity;
    const _capacity = _Some;
    capacity$2 = _capacity >= 0 ? _M0FPB21capacity__for__length(_capacity > length ? _capacity : length) : $panic("capacity must be non-negative");
  }
  const m = _M0FPB8new__mapGsRP27dootask7formula4ExprE(capacity$2);
  const _bind = arr.end - arr.start | 0;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const e = arr.buf[arr.start + _ | 0];
      _M0MPB3Map3setGssE(m, e._0, e._1);
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return m;
}
function _M0MPB3Map3MapGsRPC14json4JsonE(arr, capacity) {
  const length = arr.end - arr.start | 0;
  let capacity$2;
  if (capacity === undefined) {
    capacity$2 = length === 0 ? 8 : _M0FPB21capacity__for__length(length);
  } else {
    const _Some = capacity;
    const _capacity = _Some;
    capacity$2 = _capacity >= 0 ? _M0FPB21capacity__for__length(_capacity > length ? _capacity : length) : $panic("capacity must be non-negative");
  }
  const m = _M0FPB8new__mapGsRP27dootask7formula4ExprE(capacity$2);
  const _bind = arr.end - arr.start | 0;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const e = arr.buf[arr.start + _ | 0];
      _M0MPB3Map3setGsRPC14json4JsonE(m, e._0, e._1);
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return m;
}
function _M0MPB3Map3MapGsbE(arr, capacity) {
  const length = arr.end - arr.start | 0;
  let capacity$2;
  if (capacity === undefined) {
    capacity$2 = length === 0 ? 8 : _M0FPB21capacity__for__length(length);
  } else {
    const _Some = capacity;
    const _capacity = _Some;
    capacity$2 = _capacity >= 0 ? _M0FPB21capacity__for__length(_capacity > length ? _capacity : length) : $panic("capacity must be non-negative");
  }
  const m = _M0FPB8new__mapGsbE(capacity$2);
  const _bind = arr.end - arr.start | 0;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const e = arr.buf[arr.start + _ | 0];
      _M0MPB3Map3setGsbE(m, e._0, e._1);
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return m;
}
function _M0MPB3Map3MapGsRPB5ArrayGsEE(arr, capacity) {
  const length = arr.end - arr.start | 0;
  let capacity$2;
  if (capacity === undefined) {
    capacity$2 = length === 0 ? 8 : _M0FPB21capacity__for__length(length);
  } else {
    const _Some = capacity;
    const _capacity = _Some;
    capacity$2 = _capacity >= 0 ? _M0FPB21capacity__for__length(_capacity > length ? _capacity : length) : $panic("capacity must be non-negative");
  }
  const m = _M0FPB8new__mapGsRP27dootask7formula4ExprE(capacity$2);
  const _bind = arr.end - arr.start | 0;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const e = arr.buf[arr.start + _ | 0];
      _M0MPB3Map3setGsRPB5ArrayGsEE(m, e._0, e._1);
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return m;
}
function _M0MPB3Map3MapGsRP27dootask7formula5ValueE(arr, capacity) {
  const length = arr.end - arr.start | 0;
  let capacity$2;
  if (capacity === undefined) {
    capacity$2 = length === 0 ? 8 : _M0FPB21capacity__for__length(length);
  } else {
    const _Some = capacity;
    const _capacity = _Some;
    capacity$2 = _capacity >= 0 ? _M0FPB21capacity__for__length(_capacity > length ? _capacity : length) : $panic("capacity must be non-negative");
  }
  const m = _M0FPB8new__mapGsRP27dootask7formula4ExprE(capacity$2);
  const _bind = arr.end - arr.start | 0;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const e = arr.buf[arr.start + _ | 0];
      _M0MPB3Map3setGsRP27dootask7formula5ValueE(m, e._0, e._1);
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return m;
}
function _M0MPB3Map3getGsiE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      return undefined;
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return _entry.value;
      }
      if (i > _entry.psl) {
        return undefined;
      }
      _tmp = i + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map3getGsRPB5ArrayGsEE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      return undefined;
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return _entry.value;
      }
      if (i > _entry.psl) {
        return undefined;
      }
      _tmp = i + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map3getGsRP27dootask7formula5ValueE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      return undefined;
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return _entry.value;
      }
      if (i > _entry.psl) {
        return undefined;
      }
      _tmp = i + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map2atGsRP27dootask7formula4ExprE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      $panic();
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return _entry.value;
      }
      if (i <= _entry.psl) {
        _tmp = i + 1 | 0;
        _tmp$2 = idx + 1 & self.capacity_mask;
        continue;
      } else {
        $panic();
      }
    }
    continue;
  }
}
function _M0MPB3Map2atGsiE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      $panic();
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return _entry.value;
      }
      if (i <= _entry.psl) {
        _tmp = i + 1 | 0;
        _tmp$2 = idx + 1 & self.capacity_mask;
        continue;
      } else {
        $panic();
      }
    }
    continue;
  }
}
function _M0MPB3Map2atGssE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      $panic();
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return _entry.value;
      }
      if (i <= _entry.psl) {
        _tmp = i + 1 | 0;
        _tmp$2 = idx + 1 & self.capacity_mask;
        continue;
      } else {
        $panic();
      }
    }
    continue;
  }
}
function _M0MPB3Map2atGsRPB5ArrayGsEE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      $panic();
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return _entry.value;
      }
      if (i <= _entry.psl) {
        _tmp = i + 1 | 0;
        _tmp$2 = idx + 1 & self.capacity_mask;
        continue;
      } else {
        $panic();
      }
    }
    continue;
  }
}
function _M0MPB3Map8containsGsRPC14json4JsonE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      return false;
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return true;
      }
      if (i > _entry.psl) {
        return false;
      }
      _tmp = i + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map8containsGsRP27dootask7formula4ExprE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      return false;
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return true;
      }
      if (i > _entry.psl) {
        return false;
      }
      _tmp = i + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map8containsGssE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      return false;
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return true;
      }
      if (i > _entry.psl) {
        return false;
      }
      _tmp = i + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map8containsGsbE(self, key) {
  const hash = _M0IPC16string6StringPB4Hash4hash(key);
  let _tmp = 0;
  let _tmp$2 = hash & self.capacity_mask;
  while (true) {
    const i = _tmp;
    const idx = _tmp$2;
    const _bind = self.entries[idx];
    if (_bind === undefined) {
      return false;
    } else {
      const _Some = _bind;
      const _entry = _Some;
      if (_entry.hash === hash && _entry.key === key) {
        return true;
      }
      if (i > _entry.psl) {
        return false;
      }
      _tmp = i + 1 | 0;
      _tmp$2 = idx + 1 & self.capacity_mask;
      continue;
    }
  }
}
function _M0MPB3Map4iterGssE(self) {
  const curr_entry = new _M0TPB8MutLocalGORPB5EntryGssEE(self.head);
  const len = self.size;
  const remaining = new _M0TPB8MutLocalGiE(len);
  return _M0MPB4Iter4IterGUssEE(() => {
    _L: {
      if (remaining.val > 0) {
        const _bind = curr_entry.val;
        if (_bind === undefined) {
          break _L;
        } else {
          const _Some = _bind;
          const _x = _Some;
          const _key = _x.key;
          const _value = _x.value;
          const _next = _x.next;
          curr_entry.val = _next;
          remaining.val = remaining.val - 1 | 0;
          return { _0: _key, _1: _value };
        }
      } else {
        break _L;
      }
    }
    return undefined;
  }, len);
}
function _M0MPB3Map5iter2GssE(self) {
  return _M0MPB3Map4iterGssE(self);
}
function _M0MPB5Iter24nextGssE(self) {
  return _M0MPB4Iter4nextGUssEE(self);
}
function _M0IPC16string6StringPB4Hash4hash(self) {
  let acc = (_M0FPB4seed >>> 0) + (374761393 >>> 0) | 0;
  const _bind = self.length;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const cu = self.charCodeAt(_);
      acc = (acc >>> 0) + (4 >>> 0) | 0;
      acc = _M0FPB13consume4__acc(acc, cu);
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return _M0FPB13finalize__acc(acc);
}
function _M0MPC16double6Double7to__int(self) {
  return self !== self ? 0 : self >= 2147483647 ? 2147483647 : self <= -2147483648 ? -2147483648 : self | 0;
}
function _M0MPC16double6Double5trunc(_tmp) {
  return Math.trunc(_tmp);
}
function _M0MPC16double6Double4ceil(_tmp) {
  return Math.ceil(_tmp);
}
function _M0MPC16double6Double5floor(_tmp) {
  return Math.floor(_tmp);
}
function _M0IPC16double6DoublePB3Mod3mod(self, other) {
  return _M0MPC16double6Double8mod__ffi(self, other);
}
function _M0IPC16double6DoublePB4Show10to__string(self) {
  return String(self);
}
function _M0MPC14char4Char7to__hex(char) {
  const code = char;
  return code >= 0 && code <= 255 ? _M0MPC14byte4Byte7to__hex(code & 255) : code <= 65535 ? `${_M0MPC14byte4Byte7to__hex(code >> 8 & 255)}${_M0MPC14byte4Byte7to__hex(code & 255)}` : `${_M0MPC14byte4Byte7to__hex(code >> 16 & 255)}${_M0MPC14byte4Byte7to__hex(code >> 8 & 255)}${_M0MPC14byte4Byte7to__hex(code & 255)}`;
}
function _M0MPC14char4Char11is__control(self) {
  return self >= 0 && self <= 31 ? true : self >= 127 && self <= 159;
}
function _M0MPC14char4Char13is__printable(self) {
  if (_M0MPC14char4Char11is__control(self)) {
    return false;
  }
  const self$2 = self;
  _L: {
    _L$2: {
      if (self$2 >= 57344 && self$2 <= 63743) {
        break _L$2;
      } else {
        if (self$2 >= 983040 && self$2 <= 1048573) {
          break _L$2;
        } else {
          if (self$2 >= 1048576 && self$2 <= 1114109) {
            break _L$2;
          }
        }
      }
      break _L;
    }
    return false;
  }
  _L$2: {
    _L$3: {
      if (self$2 === 173) {
        break _L$3;
      } else {
        if (self$2 >= 1536 && self$2 <= 1541) {
          break _L$3;
        } else {
          if (self$2 === 1564) {
            break _L$3;
          } else {
            if (self$2 === 1757) {
              break _L$3;
            } else {
              if (self$2 === 1807) {
                break _L$3;
              } else {
                if (self$2 >= 2192 && self$2 <= 2193) {
                  break _L$3;
                } else {
                  if (self$2 === 2274) {
                    break _L$3;
                  } else {
                    if (self$2 === 6158) {
                      break _L$3;
                    } else {
                      if (self$2 >= 8203 && self$2 <= 8207) {
                        break _L$3;
                      } else {
                        if (self$2 >= 8234 && self$2 <= 8238) {
                          break _L$3;
                        } else {
                          if (self$2 >= 8288 && self$2 <= 8292) {
                            break _L$3;
                          } else {
                            if (self$2 >= 8294 && self$2 <= 8303) {
                              break _L$3;
                            } else {
                              if (self$2 === 65279) {
                                break _L$3;
                              } else {
                                if (self$2 >= 65529 && self$2 <= 65531) {
                                  break _L$3;
                                } else {
                                  if (self$2 === 69821) {
                                    break _L$3;
                                  } else {
                                    if (self$2 === 69837) {
                                      break _L$3;
                                    } else {
                                      if (self$2 >= 78896 && self$2 <= 78911) {
                                        break _L$3;
                                      } else {
                                        if (self$2 >= 113824 && self$2 <= 113827) {
                                          break _L$3;
                                        } else {
                                          if (self$2 >= 119155 && self$2 <= 119162) {
                                            break _L$3;
                                          } else {
                                            if (self$2 === 917505) {
                                              break _L$3;
                                            } else {
                                              if (self$2 >= 917536 && self$2 <= 917631) {
                                                break _L$3;
                                              }
                                            }
                                          }
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
      break _L$2;
    }
    return false;
  }
  if (55296 <= self$2 && self$2 <= 57343) {
    return false;
  }
  if (self$2 === 8232 || self$2 === 8233) {
    return false;
  }
  _L$3: {
    _L$4: {
      if (self$2 >= 64976 && self$2 <= 65007) {
        break _L$4;
      } else {
        if (self$2 >= 65534 && self$2 <= 65535) {
          break _L$4;
        } else {
          if (self$2 >= 131070 && self$2 <= 131071) {
            break _L$4;
          } else {
            if (self$2 >= 196606 && self$2 <= 196607) {
              break _L$4;
            } else {
              if (self$2 >= 262142 && self$2 <= 262143) {
                break _L$4;
              } else {
                if (self$2 >= 327678 && self$2 <= 327679) {
                  break _L$4;
                } else {
                  if (self$2 >= 393214 && self$2 <= 393215) {
                    break _L$4;
                  } else {
                    if (self$2 >= 458750 && self$2 <= 458751) {
                      break _L$4;
                    } else {
                      if (self$2 >= 524286 && self$2 <= 524287) {
                        break _L$4;
                      } else {
                        if (self$2 >= 589822 && self$2 <= 589823) {
                          break _L$4;
                        } else {
                          if (self$2 >= 655358 && self$2 <= 655359) {
                            break _L$4;
                          } else {
                            if (self$2 >= 720894 && self$2 <= 720895) {
                              break _L$4;
                            } else {
                              if (self$2 >= 786430 && self$2 <= 786431) {
                                break _L$4;
                              } else {
                                if (self$2 >= 851966 && self$2 <= 851967) {
                                  break _L$4;
                                } else {
                                  if (self$2 >= 917502 && self$2 <= 917503) {
                                    break _L$4;
                                  } else {
                                    if (self$2 >= 983038 && self$2 <= 983039) {
                                      break _L$4;
                                    } else {
                                      if (self$2 >= 1048574 && self$2 <= 1048575) {
                                        break _L$4;
                                      } else {
                                        if (self$2 >= 1114110 && self$2 <= 1114111) {
                                          break _L$4;
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
      break _L$3;
    }
    return false;
  }
  return true;
}
function _M0MPC14char4Char18escape__to_2einner(self, logger, quote) {
  if (quote) {
    logger.method_table.method_3(logger.self, 39);
  }
  _L: {
    _L$2: {
      if (self === 39) {
        break _L$2;
      } else {
        if (self === 92) {
          break _L$2;
        } else {
          if (self === 10) {
            logger.method_table.method_0(logger.self, "\\n");
          } else {
            if (self === 13) {
              logger.method_table.method_0(logger.self, "\\r");
            } else {
              if (self === 8) {
                logger.method_table.method_0(logger.self, "\\b");
              } else {
                if (self === 9) {
                  logger.method_table.method_0(logger.self, "\\t");
                } else {
                  if (self >= 32 && self <= 126) {
                    logger.method_table.method_3(logger.self, self);
                  } else {
                    if (!_M0MPC14char4Char13is__printable(self)) {
                      logger.method_table.method_0(logger.self, "\\u{");
                      logger.method_table.method_4(logger.self, { self: _M0MPC14char4Char7to__hex(self), method_table: _M0FP052String_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
                      logger.method_table.method_0(logger.self, "}");
                    } else {
                      logger.method_table.method_3(logger.self, self);
                    }
                  }
                }
              }
            }
          }
        }
      }
      break _L;
    }
    logger.method_table.method_3(logger.self, 92);
    logger.method_table.method_3(logger.self, self);
  }
  if (quote) {
    logger.method_table.method_3(logger.self, 39);
    return;
  } else {
    return;
  }
}
function _M0MPC14char4Char14escape_2einner(self, quote) {
  const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
  _M0MPC14char4Char18escape__to_2einner(self, { self: buf, method_table: _M0FP092moonbitlang_2fcore_2fbuiltin_2fStringBuilder_24as_24_40moonbitlang_2fcore_2fbuiltin_2eLogger }, quote);
  return buf.val;
}
function _M0MPC15array12MutArrayView4swapGsE(arr, i, j) {
  const temp = arr.buf[arr.start + i | 0];
  arr.buf[arr.start + i | 0] = arr.buf[arr.start + j | 0];
  arr.buf[arr.start + j | 0] = temp;
}
function _M0MPC15array12MutArrayView5sliceGsE(arr, start, end) {
  const _bind = arr.end - arr.start | 0;
  if (start < 0 || (start > end || end > _bind)) {
    $panic();
  }
  return new _M0TPB12MutArrayViewGsE(arr.buf, start + arr.start | 0, end + arr.start | 0);
}
function _M0MPC15array12MutArrayView14rev__in__placeGsE(arr) {
  const len = arr.end - arr.start | 0;
  const mid_len = len / 2 | 0;
  let _tmp = 0;
  while (true) {
    const i = _tmp;
    if (i < mid_len) {
      const j = (len - i | 0) - 1 | 0;
      const temp = arr.buf[arr.start + i | 0];
      arr.buf[arr.start + i | 0] = arr.buf[arr.start + j | 0];
      arr.buf[arr.start + j | 0] = temp;
      _tmp = i + 1 | 0;
      continue;
    } else {
      return;
    }
  }
}
function _M0FPB17fixed__get__limit(len) {
  let _tmp = len;
  let _tmp$2 = 0;
  while (true) {
    const len$2 = _tmp;
    const limit = _tmp$2;
    if (len$2 > 0) {
      _tmp = len$2 / 2 | 0;
      _tmp$2 = limit + 1 | 0;
      continue;
    } else {
      return limit;
    }
  }
}
function _M0FPB19fixed__bubble__sortGsE(arr) {
  const _bind = arr.end - arr.start | 0;
  let _tmp = 1;
  while (true) {
    const i = _tmp;
    if (i < _bind) {
      let _tmp$2 = i;
      while (true) {
        const j = _tmp$2;
        if (j > 0 && _M0IP016_24default__implPB7Compare2gtGsE(arr.buf[arr.start + (j - 1 | 0) | 0], arr.buf[arr.start + j | 0])) {
          _M0MPC15array12MutArrayView4swapGsE(arr, j, j - 1 | 0);
          _tmp$2 = j - 1 | 0;
          continue;
        } else {
          break;
        }
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      return;
    }
  }
}
function _M0FPB20fixed__choose__pivotN7sort__2S1775GsE(arr, swaps, a, b) {
  if (_M0IP016_24default__implPB7Compare2gtGsE(arr.buf[arr.start + a | 0], arr.buf[arr.start + b | 0])) {
    _M0MPC15array12MutArrayView4swapGsE(arr, a, b);
    swaps.val = swaps.val + 1 | 0;
    return;
  } else {
    return;
  }
}
function _M0FPB20fixed__choose__pivotN7sort__3S1776GsE(arr, swaps, a, b, c) {
  _M0FPB20fixed__choose__pivotN7sort__2S1775GsE(arr, swaps, a, b);
  _M0FPB20fixed__choose__pivotN7sort__2S1775GsE(arr, swaps, b, c);
  _M0FPB20fixed__choose__pivotN7sort__2S1775GsE(arr, swaps, a, b);
}
function _M0FPB20fixed__choose__pivotGsE(arr) {
  const len = arr.end - arr.start | 0;
  const swaps = new _M0TPB8MutLocalGiE(0);
  const b = Math.imul(len / 4 | 0, 2) | 0;
  if (len >= 8) {
    const a = Math.imul(len / 4 | 0, 1) | 0;
    const c = Math.imul(len / 4 | 0, 3) | 0;
    if (len > 50) {
      _M0FPB20fixed__choose__pivotN7sort__3S1776GsE(arr, swaps, a - 1 | 0, a, a + 1 | 0);
      _M0FPB20fixed__choose__pivotN7sort__3S1776GsE(arr, swaps, b - 1 | 0, b, b + 1 | 0);
      _M0FPB20fixed__choose__pivotN7sort__3S1776GsE(arr, swaps, c - 1 | 0, c, c + 1 | 0);
    }
    _M0FPB20fixed__choose__pivotN7sort__3S1776GsE(arr, swaps, a, b, c);
  }
  if (swaps.val === 12) {
    _M0MPC15array12MutArrayView14rev__in__placeGsE(arr);
    return { _0: (len - b | 0) - 1 | 0, _1: true };
  } else {
    return { _0: b, _1: swaps.val === 0 };
  }
}
function _M0FPB17fixed__sift__downGsE(arr, index) {
  const len = arr.end - arr.start | 0;
  const half = len / 2 | 0;
  let _tmp = index;
  while (true) {
    const index$2 = _tmp;
    if (index$2 < half) {
      const left = (Math.imul(index$2, 2) | 0) + 1 | 0;
      const right = left + 1 | 0;
      const child = right < len && _M0IP016_24default__implPB7Compare2ltGsE(arr.buf[arr.start + left | 0], arr.buf[arr.start + right | 0]) ? right : left;
      if (_M0IP016_24default__implPB7Compare2geGsE(arr.buf[arr.start + index$2 | 0], arr.buf[arr.start + child | 0])) {
        return undefined;
      }
      _M0MPC15array12MutArrayView4swapGsE(arr, index$2, child);
      _tmp = child;
      continue;
    } else {
      return;
    }
  }
}
function _M0FPB17fixed__heap__sortGsE(arr) {
  const len = arr.end - arr.start | 0;
  const _bind = len / 2 | 0;
  let _tmp = _bind - 1 | 0;
  let _tmp$2 = _bind > 0;
  while (true) {
    const i = _tmp;
    const _more = _tmp$2;
    if (_more) {
      _M0FPB17fixed__sift__downGsE(arr, i);
      _tmp = i - 1 | 0;
      _tmp$2 = i > 0;
      continue;
    } else {
      break;
    }
  }
  let _tmp$3 = len - 1 | 0;
  let _tmp$4 = len > 1;
  while (true) {
    const i = _tmp$3;
    const _more = _tmp$4;
    if (_more) {
      _M0MPC15array12MutArrayView4swapGsE(arr, 0, i);
      _M0FPB17fixed__sift__downGsE(_M0MPC15array12MutArrayView5sliceGsE(arr, 0, i), 0);
      _tmp$3 = i - 1 | 0;
      _tmp$4 = i > 1;
      continue;
    } else {
      return;
    }
  }
}
function _M0FPB16fixed__partitionGsE(arr, pivot_index) {
  _M0MPC15array12MutArrayView4swapGsE(arr, pivot_index, (arr.end - arr.start | 0) - 1 | 0);
  const pivot = arr.buf[arr.start + ((arr.end - arr.start | 0) - 1 | 0) | 0];
  const _bind = (arr.end - arr.start | 0) - 1 | 0;
  let _tmp = 0;
  let _tmp$2 = 0;
  let _tmp$3 = true;
  while (true) {
    const j = _tmp;
    const i = _tmp$2;
    const partitioned = _tmp$3;
    if (j < _bind) {
      if (_M0IP016_24default__implPB7Compare2ltGsE(arr.buf[arr.start + j | 0], pivot)) {
        if (i !== j) {
          _M0MPC15array12MutArrayView4swapGsE(arr, i, j);
          _tmp = j + 1 | 0;
          _tmp$2 = i + 1 | 0;
          _tmp$3 = false;
          continue;
        } else {
          _tmp = j + 1 | 0;
          _tmp$2 = i + 1 | 0;
          continue;
        }
      } else {
        _tmp = j + 1 | 0;
        continue;
      }
    } else {
      _M0MPC15array12MutArrayView4swapGsE(arr, i, (arr.end - arr.start | 0) - 1 | 0);
      return { _0: i, _1: partitioned };
    }
  }
}
function _M0FPB24fixed__try__bubble__sortGsE(arr) {
  const _bind = arr.end - arr.start | 0;
  let _tmp = 1;
  let _tmp$2 = 0;
  while (true) {
    const i = _tmp;
    const tries = _tmp$2;
    if (i < _bind) {
      let sorted;
      let _tmp$3 = i;
      let _tmp$4 = true;
      while (true) {
        const j = _tmp$3;
        const sorted$2 = _tmp$4;
        if (j > 0 && _M0IP016_24default__implPB7Compare2gtGsE(arr.buf[arr.start + (j - 1 | 0) | 0], arr.buf[arr.start + j | 0])) {
          _M0MPC15array12MutArrayView4swapGsE(arr, j, j - 1 | 0);
          _tmp$3 = j - 1 | 0;
          _tmp$4 = false;
          continue;
        } else {
          sorted = sorted$2;
          break;
        }
      }
      if (!sorted) {
        const tries$2 = tries + 1 | 0;
        if (tries$2 > 8) {
          return false;
        }
        _tmp = i + 1 | 0;
        _tmp$2 = tries$2;
        continue;
      } else {
        _tmp = i + 1 | 0;
        continue;
      }
    } else {
      return true;
    }
  }
}
function _M0FPB18fixed__quick__sortGsE(arr, pred, limit) {
  let _tmp = limit;
  let _tmp$2 = arr;
  let _tmp$3 = pred;
  let _tmp$4 = true;
  let _tmp$5 = true;
  while (true) {
    const limit$2 = _tmp;
    const arr$2 = _tmp$2;
    const pred$2 = _tmp$3;
    const was_partitioned = _tmp$4;
    const balanced = _tmp$5;
    const len = arr$2.end - arr$2.start | 0;
    if (len <= 16) {
      if (len >= 2) {
        _M0FPB19fixed__bubble__sortGsE(arr$2);
      }
      return undefined;
    }
    if (limit$2 === 0) {
      _M0FPB17fixed__heap__sortGsE(arr$2);
      return undefined;
    }
    const _bind = _M0FPB20fixed__choose__pivotGsE(arr$2);
    const _pivot_index = _bind._0;
    const _likely_sorted = _bind._1;
    if (was_partitioned && (balanced && _likely_sorted)) {
      if (_M0FPB24fixed__try__bubble__sortGsE(arr$2)) {
        return undefined;
      }
    }
    const _bind$2 = _M0FPB16fixed__partitionGsE(arr$2, _pivot_index);
    const _pivot = _bind$2._0;
    const _partitioned = _bind$2._1;
    const _p = len - _pivot | 0;
    const balanced$2 = (_pivot > _p ? _p : _pivot) >= (len / 8 | 0);
    const limit$3 = !balanced$2 ? limit$2 - 1 | 0 : limit$2;
    if (pred$2 === undefined) {
    } else {
      const _Some = pred$2;
      const _p$2 = _Some;
      if (_p$2 === arr$2.buf[arr$2.start + _pivot | 0]) {
        let i;
        let _tmp$6 = _pivot;
        while (true) {
          const i$2 = _tmp$6;
          if (i$2 < len && _p$2 === arr$2.buf[arr$2.start + i$2 | 0]) {
            _tmp$6 = i$2 + 1 | 0;
            continue;
          } else {
            i = i$2;
            break;
          }
        }
        _tmp = limit$3;
        _tmp$2 = _M0MPC15array12MutArrayView5sliceGsE(arr$2, i, len);
        _tmp$4 = _partitioned;
        _tmp$5 = balanced$2;
        continue;
      }
    }
    const left = _M0MPC15array12MutArrayView5sliceGsE(arr$2, 0, _pivot);
    const right = _M0MPC15array12MutArrayView5sliceGsE(arr$2, _pivot + 1 | 0, len);
    if ((left.end - left.start | 0) < (right.end - right.start | 0)) {
      _M0FPB18fixed__quick__sortGsE(left, pred$2, limit$3);
      _tmp = limit$3;
      _tmp$2 = right;
      _tmp$3 = arr$2.buf[arr$2.start + _pivot | 0];
      _tmp$4 = _partitioned;
      _tmp$5 = balanced$2;
      continue;
    } else {
      _M0FPB18fixed__quick__sortGsE(right, arr$2.buf[arr$2.start + _pivot | 0], limit$3);
      _tmp = limit$3;
      _tmp$2 = left;
      _tmp$4 = _partitioned;
      _tmp$5 = balanced$2;
      continue;
    }
  }
}
function _M0MPC15array12MutArrayView4sortGsE(self) {
  _M0FPB18fixed__quick__sortGsE(self, undefined, _M0FPB17fixed__get__limit(self.end - self.start | 0));
}
function _M0MPC15array5Array4sortGsE(self) {
  const _bind = self.len;
  _M0MPC15array12MutArrayView4sortGsE(new _M0TPB12MutArrayViewGsE(self.buf, 0, _bind));
}
function _M0MPC15array5Array3popGsE(self) {
  const len = self.len;
  if (len === 0) {
    return undefined;
  } else {
    const index = len - 1 | 0;
    const v = self.buf[index];
    self.len = index;
    return v;
  }
}
function _M0MPC15array5Array4joinGsE(self, separator) {
  return _M0MPC15array9ArrayView4joinGsE(new _M0TPB9ArrayViewGsE(self.buf, 0, self.len), separator);
}
function _M0FPC16double4ceil(d) {
  return _M0MPC16double6Double4ceil(d);
}
function _M0FPC16double5floor(d) {
  return _M0MPC16double6Double5floor(d);
}
function _M0FPC28internal7strconv10range__errGuE() {
  return new _M0DTPC16result6ResultGuRPB7FailureE3Err(new _M0DTPC15error5Error48moonbitlang_2fcore_2fbuiltin_2eFailure_2eFailure(_M0FPC28internal7strconv15range__err__str));
}
function _M0FPC28internal7strconv11syntax__errGRPC16string10StringViewE() {
  return new _M0DTPC16result6ResultGRPC16string10StringViewRPB7FailureE3Err(new _M0DTPC15error5Error48moonbitlang_2fcore_2fbuiltin_2eFailure_2eFailure(_M0FPC28internal7strconv16syntax__err__str));
}
function _M0FPC28internal7strconv11syntax__errGORPC28internal7strconv6NumberE() {
  return new _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPB7FailureE3Err(new _M0DTPC15error5Error48moonbitlang_2fcore_2fbuiltin_2eFailure_2eFailure(_M0FPC28internal7strconv16syntax__err__str));
}
function _M0FPC28internal7strconv11syntax__errGuE() {
  return new _M0DTPC16result6ResultGuRPB7FailureE3Err(new _M0DTPC15error5Error48moonbitlang_2fcore_2fbuiltin_2eFailure_2eFailure(_M0FPC28internal7strconv16syntax__err__str));
}
function _M0FPC28internal7strconv11syntax__errGdE() {
  return new _M0DTPC16result6ResultGdRPB7FailureE3Err(new _M0DTPC15error5Error48moonbitlang_2fcore_2fbuiltin_2eFailure_2eFailure(_M0FPC28internal7strconv16syntax__err__str));
}
function _M0EPC16string10StringViewPC28internal7strconv12fold__digitsGlE(self, init, f) {
  let _tmp = self;
  let _tmp$2 = init;
  let _tmp$3 = 0;
  while (true) {
    const str = _tmp;
    const ret = _tmp$2;
    const len = _tmp$3;
    _L: {
      if ((str.end - str.start | 0) >= 1) {
        const _x = str.str.charCodeAt(str.start);
        if (_x >= 48 && _x <= 57) {
          const _x$2 = new _M0TPC16string10StringView(str.str, str.start + 1 | 0, str.end);
          _tmp = _x$2;
          _tmp$2 = f(_x - 48 | 0, ret);
          _tmp$3 = len + 1 | 0;
          continue;
        } else {
          if (_x === 95) {
            const _x$2 = new _M0TPC16string10StringView(str.str, str.start + 1 | 0, str.end);
            _tmp = _x$2;
            continue;
          } else {
            break _L;
          }
        }
      } else {
        break _L;
      }
    }
    return { _0: str, _1: ret, _2: len };
  }
}
function _M0FPC28internal7strconv13parse__digits(s, x) {
  return _M0EPC16string10StringViewPC28internal7strconv12fold__digitsGlE(s, x, (digit, acc) => BigInt.asUintN(64, BigInt.asUintN(64, acc * 10n) + BigInt.asUintN(64, BigInt(digit >>> 0))));
}
function _M0FPC28internal7strconv20try__parse__19digits(s, x) {
  let _tmp = s;
  let _tmp$2 = x;
  let _tmp$3 = 0;
  while (true) {
    const s$2 = _tmp;
    const x$2 = _tmp$2;
    const len = _tmp$3;
    let s$3;
    _L: {
      if ((s$2.end - s$2.start | 0) >= 1) {
        const _x = s$2.str.charCodeAt(s$2.start);
        if (_x >= 48 && _x <= 57) {
          const _x$2 = new _M0TPC16string10StringView(s$2.str, s$2.start + 1 | 0, s$2.end);
          if (BigInt.asUintN(64, x$2) < BigInt.asUintN(64, _M0FPC28internal7strconv17min__19digit__int)) {
            _tmp = _x$2;
            _tmp$2 = BigInt.asUintN(64, BigInt.asUintN(64, x$2 * 10n) + BigInt.asUintN(64, BigInt((_x - 48 | 0) >>> 0)));
            _tmp$3 = len + 1 | 0;
            continue;
          } else {
            s$3 = s$2;
            break _L;
          }
        } else {
          if (_x === 95) {
            const _x$2 = new _M0TPC16string10StringView(s$2.str, s$2.start + 1 | 0, s$2.end);
            _tmp = _x$2;
            continue;
          } else {
            s$3 = s$2;
            break _L;
          }
        }
      } else {
        s$3 = s$2;
        break _L;
      }
    }
    return { _0: s$3, _1: x$2, _2: len };
  }
}
function _M0FPC28internal7strconv17parse__scientific(s) {
  let s$2 = s;
  let neg_exp = false;
  let rest;
  let ch;
  _L: {
    _L$2: {
      const _bind = s$2;
      if ((_bind.end - _bind.start | 0) >= 1) {
        const _x = _bind.str.charCodeAt(_bind.start);
        switch (_x) {
          case 43: {
            const _x$2 = new _M0TPC16string10StringView(_bind.str, _bind.start + 1 | 0, _bind.end);
            rest = _x$2;
            ch = _x;
            break _L$2;
          }
          case 45: {
            const _x$3 = new _M0TPC16string10StringView(_bind.str, _bind.start + 1 | 0, _bind.end);
            rest = _x$3;
            ch = _x;
            break _L$2;
          }
        }
      }
      break _L;
    }
    neg_exp = ch === 45;
    s$2 = rest;
  }
  _L$2: {
    const _bind = s$2;
    if ((_bind.end - _bind.start | 0) >= 1) {
      const _x = _bind.str.charCodeAt(_bind.start);
      if (_x >= 48 && _x <= 57) {
        const _bind$2 = _M0EPC16string10StringViewPC28internal7strconv12fold__digitsGlE(s$2, _M0FPC28internal7strconv17parse__scientificN8exp__numS1966, (digit, exp_num) => BigInt.asIntN(64, exp_num) < BigInt.asIntN(64, 65536n) ? BigInt.asUintN(64, BigInt.asUintN(64, 10n * exp_num) + BigInt.asUintN(64, BigInt(digit))) : exp_num);
        const _s = _bind$2._0;
        const _exp_num = _bind$2._1;
        return neg_exp ? { _0: _s, _1: BigInt.asUintN(64, -_exp_num) } : { _0: _s, _1: _exp_num };
      } else {
        break _L$2;
      }
    } else {
      break _L$2;
    }
  }
  return undefined;
}
function _M0FPC28internal7strconv13parse__number(s) {
  let s$2;
  let negative;
  _L: {
    let rest;
    _L$2: {
      if ((s.end - s.start | 0) >= 1) {
        const _x = s.str.charCodeAt(s.start);
        switch (_x) {
          case 45: {
            const _x$2 = new _M0TPC16string10StringView(s.str, s.start + 1 | 0, s.end);
            s$2 = _x$2;
            negative = true;
            break _L;
          }
          case 43: {
            const _x$3 = new _M0TPC16string10StringView(s.str, s.start + 1 | 0, s.end);
            rest = _x$3;
            break _L$2;
          }
          default: {
            rest = s;
            break _L$2;
          }
        }
      } else {
        rest = s;
        break _L$2;
      }
    }
    s$2 = rest;
    negative = false;
    break _L;
  }
  if ((s$2.end - s$2.start | 0) === 0) {
    return new _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPC15error5ErrorE2Ok(undefined);
  }
  const _bind = _M0FPC28internal7strconv13parse__digits(s$2, 0n);
  const _s = _bind._0;
  const _mantissa = _bind._1;
  const _consumed = _bind._2;
  let mantissa = _mantissa;
  let s$3 = _s;
  let n_digits = _consumed;
  let n_after_dot = 0;
  let exponent = 0n;
  const _bind$2 = s$3;
  if ((_bind$2.end - _bind$2.start | 0) >= 1) {
    const _x = _bind$2.str.charCodeAt(_bind$2.start);
    if (_x === 46) {
      const _x$2 = new _M0TPC16string10StringView(_bind$2.str, _bind$2.start + 1 | 0, _bind$2.end);
      s$3 = _x$2;
      const _bind$3 = _M0FPC28internal7strconv13parse__digits(s$3, mantissa);
      const _new_s = _bind$3._0;
      const _new_mantissa = _bind$3._1;
      const _consumed_digit = _bind$3._2;
      s$3 = _new_s;
      mantissa = _new_mantissa;
      n_after_dot = _consumed_digit;
      exponent = BigInt.asUintN(64, -BigInt.asUintN(64, BigInt(n_after_dot)));
    }
  }
  n_digits = n_digits + n_after_dot | 0;
  if (n_digits === 0) {
    return new _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPC15error5ErrorE2Ok(undefined);
  }
  let exp_number = 0n;
  let rest;
  _L$2: {
    _L$3: {
      const _bind$3 = s$3;
      if ((_bind$3.end - _bind$3.start | 0) >= 1) {
        const _x = _bind$3.str.charCodeAt(_bind$3.start);
        switch (_x) {
          case 101: {
            const _x$2 = new _M0TPC16string10StringView(_bind$3.str, _bind$3.start + 1 | 0, _bind$3.end);
            rest = _x$2;
            break _L$3;
          }
          case 69: {
            const _x$3 = new _M0TPC16string10StringView(_bind$3.str, _bind$3.start + 1 | 0, _bind$3.end);
            rest = _x$3;
            break _L$3;
          }
        }
      }
      break _L$2;
    }
    const _bind$3 = _M0FPC28internal7strconv17parse__scientific(rest);
    let _bind$4;
    if (_bind$3 === undefined) {
      return new _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPC15error5ErrorE2Ok(undefined);
    } else {
      const _Some = _bind$3;
      _bind$4 = _Some;
    }
    const _new_s = _bind$4._0;
    const _exp_number_val = _bind$4._1;
    s$3 = _new_s;
    exp_number = _exp_number_val;
    exponent = BigInt.asUintN(64, exponent + exp_number);
  }
  const _bind$3 = s$3;
  if ((_bind$3.end - _bind$3.start | 0) === 0) {
    if (n_digits <= 19) {
      return new _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPC15error5ErrorE2Ok(new _M0TPC28internal7strconv6Number(exponent, mantissa, negative, false));
    }
    n_digits = n_digits - 19 | 0;
    let many_digits = false;
    let _tmp = s.str;
    let _tmp$2 = s.start;
    let _tmp$3 = s.end;
    _L$3: while (true) {
      const s_str = _tmp;
      const s_start = _tmp$2;
      const s_end = _tmp$3;
      _L$4: {
        let rest$2;
        let ch;
        _L$5: {
          if ((s_end - s_start | 0) >= 1) {
            const _x = s_str.charCodeAt(s_start);
            switch (_x) {
              case 48: {
                const _x$2 = new _M0TPC16string10StringView(s_str, s_start + 1 | 0, s_end);
                rest$2 = _x$2;
                ch = _x;
                break _L$5;
              }
              case 46: {
                const _x$3 = new _M0TPC16string10StringView(s_str, s_start + 1 | 0, s_end);
                rest$2 = _x$3;
                ch = _x;
                break _L$5;
              }
              default: {
                break _L$4;
              }
            }
          } else {
            break _L$4;
          }
        }
        n_digits = n_digits - ((ch - 46 | 0) / 2 | 0) | 0;
        _tmp = rest$2.str;
        _tmp$2 = rest$2.start;
        _tmp$3 = rest$2.end;
        continue;
      }
      break;
    }
    if (n_digits > 0) {
      many_digits = true;
      mantissa = 0n;
      const _bind$4 = _M0FPC28internal7strconv20try__parse__19digits(s, mantissa);
      const _s$2 = _bind$4._0;
      const _new_mantissa = _bind$4._1;
      const _consumed_digit = _bind$4._2;
      mantissa = _new_mantissa;
      let _tmp$4;
      if (BigInt.asUintN(64, mantissa) >= BigInt.asUintN(64, _M0FPC28internal7strconv17min__19digit__int)) {
        _tmp$4 = _consumed_digit;
      } else {
        if (_M0MPC16string6String24char__length__ge_2einner(_s$2.str, 1, _s$2.start, _s$2.end)) {
          const _tmp$5 = _s$2.str;
          const _bind$5 = _M0MPC16string6String29offset__of__nth__char_2einner(_s$2.str, 1, _s$2.start, _s$2.end);
          let _tmp$6;
          if (_bind$5 === undefined) {
            _tmp$6 = _s$2.end;
          } else {
            const _Some = _bind$5;
            _tmp$6 = _Some;
          }
          const _x = new _M0TPC16string10StringView(_tmp$5, _tmp$6, _s$2.end);
          const _bind$6 = _M0FPC28internal7strconv20try__parse__19digits(_x, mantissa);
          const _new_mantissa$2 = _bind$6._1;
          const _consumed_digit$2 = _bind$6._2;
          mantissa = _new_mantissa$2;
          _tmp$4 = _consumed_digit$2;
        } else {
          return new _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPC15error5ErrorE2Ok(undefined);
        }
      }
      exponent = BigInt.asUintN(64, BigInt(_tmp$4));
      exponent = BigInt.asUintN(64, exponent + exp_number);
    }
    return new _M0DTPC16result6ResultGORPC28internal7strconv6NumberRPC15error5ErrorE2Ok(new _M0TPC28internal7strconv6Number(exponent, mantissa, negative, many_digits));
  } else {
    return _M0FPC28internal7strconv11syntax__errGORPC28internal7strconv6NumberE();
  }
}
function _M0FPC28internal7strconv15parse__inf__nan(rest) {
  let pos;
  let rest$2;
  _L: {
    let rest$3;
    _L$2: {
      if ((rest.end - rest.start | 0) >= 1) {
        const _x = rest.str.charCodeAt(rest.start);
        switch (_x) {
          case 45: {
            const _x$2 = new _M0TPC16string10StringView(rest.str, rest.start + 1 | 0, rest.end);
            pos = false;
            rest$2 = _x$2;
            break _L;
          }
          case 43: {
            const _x$3 = new _M0TPC16string10StringView(rest.str, rest.start + 1 | 0, rest.end);
            rest$3 = _x$3;
            break _L$2;
          }
          default: {
            rest$3 = rest;
            break _L$2;
          }
        }
      } else {
        rest$3 = rest;
        break _L$2;
      }
    }
    pos = true;
    rest$2 = rest$3;
    break _L;
  }
  let _cursor_297 = 0;
  const _input_end_299 = rest$2.end - rest$2.start | 0;
  let _accept_state_300 = -1;
  let _match_end_301 = -1;
  let _labelled_block_result;
  _L$2: {
    let _labelled_block_result$2;
    _L$3: {
      if ((_cursor_297 + 2 | 0) < _input_end_299) {
        let _labelled_block_result$3;
        _L$4: {
          let _labelled_block_result$4;
          _L$5: {
            const _next_char_322 = rest$2.str.charCodeAt(rest$2.start + _cursor_297 | 0);
            _cursor_297 = _cursor_297 + 1 | 0;
            if (_next_char_322 < 79) {
              if (_next_char_322 < 74) {
                if (_next_char_322 < 73) {
                  _labelled_block_result = undefined;
                  break _L$2;
                } else {
                  _labelled_block_result$3 = undefined;
                  break _L$4;
                }
              } else {
                if (_next_char_322 > 77) {
                  _labelled_block_result$4 = undefined;
                  break _L$5;
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              }
            } else {
              if (_next_char_322 > 104) {
                if (_next_char_322 < 110) {
                  if (_next_char_322 < 106) {
                    _labelled_block_result$3 = undefined;
                    break _L$4;
                  } else {
                    _labelled_block_result = undefined;
                    break _L$2;
                  }
                } else {
                  if (_next_char_322 > 110) {
                    _labelled_block_result = undefined;
                    break _L$2;
                  } else {
                    _labelled_block_result$4 = undefined;
                    break _L$5;
                  }
                }
              } else {
                _labelled_block_result = undefined;
                break _L$2;
              }
            }
          }
          let _labelled_block_result$5;
          _L$6: {
            const _next_char_320 = rest$2.str.charCodeAt(rest$2.start + _cursor_297 | 0);
            _cursor_297 = _cursor_297 + 1 | 0;
            if (_next_char_320 < 66) {
              if (_next_char_320 < 65) {
                _labelled_block_result = undefined;
                break _L$2;
              } else {
                _labelled_block_result$5 = undefined;
                break _L$6;
              }
            } else {
              if (_next_char_320 > 96) {
                if (_next_char_320 < 98) {
                  _labelled_block_result$5 = undefined;
                  break _L$6;
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              } else {
                _labelled_block_result = undefined;
                break _L$2;
              }
            }
          }
          let _labelled_block_result$6;
          _L$7: {
            const _next_char_318 = rest$2.str.charCodeAt(rest$2.start + _cursor_297 | 0);
            _cursor_297 = _cursor_297 + 1 | 0;
            if (_next_char_318 < 79) {
              if (_next_char_318 < 78) {
                _labelled_block_result = undefined;
                break _L$2;
              } else {
                _labelled_block_result$6 = undefined;
                break _L$7;
              }
            } else {
              if (_next_char_318 > 109) {
                if (_next_char_318 < 111) {
                  _labelled_block_result$6 = undefined;
                  break _L$7;
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              } else {
                _labelled_block_result = undefined;
                break _L$2;
              }
            }
          }
          if (_cursor_297 < _input_end_299) {
            _labelled_block_result = undefined;
            break _L$2;
          } else {
            _accept_state_300 = 0;
            _match_end_301 = _cursor_297;
            _labelled_block_result = undefined;
            break _L$2;
          }
        }
        let _labelled_block_result$4;
        _L$5: {
          const _next_char_316 = rest$2.str.charCodeAt(rest$2.start + _cursor_297 | 0);
          _cursor_297 = _cursor_297 + 1 | 0;
          if (_next_char_316 < 79) {
            if (_next_char_316 < 78) {
              _labelled_block_result = undefined;
              break _L$2;
            } else {
              _labelled_block_result$4 = undefined;
              break _L$5;
            }
          } else {
            if (_next_char_316 > 109) {
              if (_next_char_316 < 111) {
                _labelled_block_result$4 = undefined;
                break _L$5;
              } else {
                _labelled_block_result = undefined;
                break _L$2;
              }
            } else {
              _labelled_block_result = undefined;
              break _L$2;
            }
          }
        }
        let _labelled_block_result$5;
        _L$6: {
          const _next_char_314 = rest$2.str.charCodeAt(rest$2.start + _cursor_297 | 0);
          _cursor_297 = _cursor_297 + 1 | 0;
          if (_next_char_314 < 71) {
            if (_next_char_314 < 70) {
              _labelled_block_result = undefined;
              break _L$2;
            } else {
              _labelled_block_result$5 = undefined;
              break _L$6;
            }
          } else {
            if (_next_char_314 > 101) {
              if (_next_char_314 < 103) {
                _labelled_block_result$5 = undefined;
                break _L$6;
              } else {
                _labelled_block_result = undefined;
                break _L$2;
              }
            } else {
              _labelled_block_result = undefined;
              break _L$2;
            }
          }
        }
        if (_cursor_297 < _input_end_299) {
          let _labelled_block_result$6;
          _L$7: {
            const _next_char_312 = rest$2.str.charCodeAt(rest$2.start + _cursor_297 | 0);
            _cursor_297 = _cursor_297 + 1 | 0;
            if (_next_char_312 < 74) {
              if (_next_char_312 < 73) {
                _labelled_block_result = undefined;
                break _L$2;
              } else {
                _labelled_block_result$6 = undefined;
                break _L$7;
              }
            } else {
              if (_next_char_312 > 104) {
                if (_next_char_312 < 106) {
                  _labelled_block_result$6 = undefined;
                  break _L$7;
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              } else {
                _labelled_block_result = undefined;
                break _L$2;
              }
            }
          }
          if ((_cursor_297 + 3 | 0) < _input_end_299) {
            let _labelled_block_result$7;
            _L$8: {
              const _next_char_310 = rest$2.str.charCodeAt(rest$2.start + _cursor_297 | 0);
              _cursor_297 = _cursor_297 + 1 | 0;
              if (_next_char_310 < 79) {
                if (_next_char_310 < 78) {
                  _labelled_block_result = undefined;
                  break _L$2;
                } else {
                  _labelled_block_result$7 = undefined;
                  break _L$8;
                }
              } else {
                if (_next_char_310 > 109) {
                  if (_next_char_310 < 111) {
                    _labelled_block_result$7 = undefined;
                    break _L$8;
                  } else {
                    _labelled_block_result = undefined;
                    break _L$2;
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              }
            }
            let _labelled_block_result$8;
            _L$9: {
              const _next_char_308 = rest$2.str.charCodeAt(rest$2.start + _cursor_297 | 0);
              _cursor_297 = _cursor_297 + 1 | 0;
              if (_next_char_308 < 74) {
                if (_next_char_308 < 73) {
                  _labelled_block_result = undefined;
                  break _L$2;
                } else {
                  _labelled_block_result$8 = undefined;
                  break _L$9;
                }
              } else {
                if (_next_char_308 > 104) {
                  if (_next_char_308 < 106) {
                    _labelled_block_result$8 = undefined;
                    break _L$9;
                  } else {
                    _labelled_block_result = undefined;
                    break _L$2;
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              }
            }
            let _labelled_block_result$9;
            _L$10: {
              const _next_char_306 = rest$2.str.charCodeAt(rest$2.start + _cursor_297 | 0);
              _cursor_297 = _cursor_297 + 1 | 0;
              if (_next_char_306 < 85) {
                if (_next_char_306 < 84) {
                  _labelled_block_result = undefined;
                  break _L$2;
                } else {
                  _labelled_block_result$9 = undefined;
                  break _L$10;
                }
              } else {
                if (_next_char_306 > 115) {
                  if (_next_char_306 < 117) {
                    _labelled_block_result$9 = undefined;
                    break _L$10;
                  } else {
                    _labelled_block_result = undefined;
                    break _L$2;
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              }
            }
            let _labelled_block_result$10;
            _L$11: {
              const _next_char_304 = rest$2.str.charCodeAt(rest$2.start + _cursor_297 | 0);
              _cursor_297 = _cursor_297 + 1 | 0;
              if (_next_char_304 < 90) {
                if (_next_char_304 < 89) {
                  _labelled_block_result = undefined;
                  break _L$2;
                } else {
                  _labelled_block_result$10 = undefined;
                  break _L$11;
                }
              } else {
                if (_next_char_304 > 120) {
                  if (_next_char_304 < 122) {
                    _labelled_block_result$10 = undefined;
                    break _L$11;
                  } else {
                    _labelled_block_result = undefined;
                    break _L$2;
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              }
            }
            if (_cursor_297 < _input_end_299) {
              _labelled_block_result = undefined;
              break _L$2;
            } else {
              _labelled_block_result$2 = undefined;
              break _L$3;
            }
          } else {
            _labelled_block_result = undefined;
            break _L$2;
          }
        } else {
          _labelled_block_result$2 = undefined;
          break _L$3;
        }
      } else {
        _labelled_block_result = undefined;
        break _L$2;
      }
    }
    _accept_state_300 = 1;
    _match_end_301 = _cursor_297;
    _labelled_block_result = undefined;
    break _L$2;
  }
  const _bind = _accept_state_300;
  switch (_bind) {
    case 0: {
      return new _M0DTPC16result6ResultGdRPC15error5ErrorE2Ok(_M0FPC16double14not__a__number);
    }
    case 1: {
      return pos ? new _M0DTPC16result6ResultGdRPC15error5ErrorE2Ok(_M0FPC16double8infinity) : new _M0DTPC16result6ResultGdRPC15error5ErrorE2Ok(_M0FPC16double13neg__infinity);
    }
    default: {
      return _M0FPC28internal7strconv11syntax__errGdE();
    }
  }
}
function _M0FPC28internal7strconv12checked__mul(a, b) {
  if (BigInt.asUintN(64, a) === BigInt.asUintN(64, 0n) || BigInt.asUintN(64, b) === BigInt.asUintN(64, 0n)) {
    return _M0FPC28internal7strconv12checked__mulN6constrS2094;
  }
  if (BigInt.asUintN(64, a) === BigInt.asUintN(64, 1n)) {
    return b;
  }
  if (BigInt.asUintN(64, b) === BigInt.asUintN(64, 1n)) {
    return a;
  }
  if ($i64_clz(b) === 0 || $i64_clz(a) === 0) {
    return undefined;
  }
  if (b === 0n) {
    $panic();
  }
  const quotient = BigInt.asUintN(64, BigInt.asUintN(64, 18446744073709551615n) / BigInt.asUintN(64, b));
  if (BigInt.asUintN(64, a) > BigInt.asUintN(64, quotient)) {
    return undefined;
  }
  return BigInt.asUintN(64, a * b);
}
function _M0FPC28internal7strconv17check__underscore(str) {
  if (_M0MPC16string10StringView20contains__code__unit(str, 95)) {
    let rest;
    if ((str.end - str.start | 0) >= 1) {
      const _x = str.str.charCodeAt(str.start);
      switch (_x) {
        case 43: {
          const _x$2 = new _M0TPC16string10StringView(str.str, str.start + 1 | 0, str.end);
          rest = _x$2;
          break;
        }
        case 45: {
          const _x$3 = new _M0TPC16string10StringView(str.str, str.start + 1 | 0, str.end);
          rest = _x$3;
          break;
        }
        default: {
          rest = str;
        }
      }
    } else {
      rest = str;
    }
    let rest$2;
    let allow_underscore;
    let hex;
    _L: {
      let _cursor_216 = 0;
      const _input_end_218 = rest.end - rest.start | 0;
      let _accept_state_219 = -1;
      let _match_end_220 = -1;
      let _labelled_block_result;
      _L$2: {
        if ((_cursor_216 + 1 | 0) < _input_end_218) {
          if (rest.str.charCodeAt(rest.start + _cursor_216 | 0) === 48) {
            _cursor_216 = _cursor_216 + 1 | 0;
            let _labelled_block_result$2;
            _L$3: {
              let _labelled_block_result$3;
              _L$4: {
                let _labelled_block_result$4;
                _L$5: {
                  const _next_char_222 = rest.str.charCodeAt(rest.start + _cursor_216 | 0);
                  _cursor_216 = _cursor_216 + 1 | 0;
                  if (_next_char_222 < 89) {
                    if (_next_char_222 < 79) {
                      if (_next_char_222 === 66) {
                        _labelled_block_result$2 = undefined;
                        break _L$3;
                      } else {
                        _labelled_block_result = undefined;
                        break _L$2;
                      }
                    } else {
                      if (_next_char_222 > 79) {
                        if (_next_char_222 < 88) {
                          _labelled_block_result = undefined;
                          break _L$2;
                        } else {
                          _labelled_block_result$4 = undefined;
                          break _L$5;
                        }
                      } else {
                        _labelled_block_result$3 = undefined;
                        break _L$4;
                      }
                    }
                  } else {
                    if (_next_char_222 > 97) {
                      if (_next_char_222 < 112) {
                        if (_next_char_222 < 99) {
                          _labelled_block_result$2 = undefined;
                          break _L$3;
                        } else {
                          if (_next_char_222 > 110) {
                            _labelled_block_result$3 = undefined;
                            break _L$4;
                          } else {
                            _labelled_block_result = undefined;
                            break _L$2;
                          }
                        }
                      } else {
                        if (_next_char_222 > 119) {
                          if (_next_char_222 < 121) {
                            _labelled_block_result$4 = undefined;
                            break _L$5;
                          } else {
                            _labelled_block_result = undefined;
                            break _L$2;
                          }
                        } else {
                          _labelled_block_result = undefined;
                          break _L$2;
                        }
                      }
                    } else {
                      _labelled_block_result = undefined;
                      break _L$2;
                    }
                  }
                }
                _accept_state_219 = 2;
                _match_end_220 = _cursor_216;
                _labelled_block_result = undefined;
                break _L$2;
              }
              _accept_state_219 = 1;
              _match_end_220 = _cursor_216;
              _labelled_block_result = undefined;
              break _L$2;
            }
            _accept_state_219 = 0;
            _match_end_220 = _cursor_216;
            _labelled_block_result = undefined;
            break _L$2;
          } else {
            _labelled_block_result = undefined;
            break _L$2;
          }
        } else {
          _labelled_block_result = undefined;
          break _L$2;
        }
      }
      const _bind = _accept_state_219;
      switch (_bind) {
        case 2: {
          const rest$3 = _M0MPC16string10StringView12unsafe__view(rest, _match_end_220, _input_end_218);
          rest$2 = rest$3;
          allow_underscore = true;
          hex = true;
          break _L;
        }
        case 1: {
          const rest$4 = _M0MPC16string10StringView12unsafe__view(rest, _match_end_220, _input_end_218);
          rest$2 = rest$4;
          allow_underscore = true;
          hex = false;
          break _L;
        }
        case 0: {
          const rest$5 = _M0MPC16string10StringView12unsafe__view(rest, _match_end_220, _input_end_218);
          rest$2 = rest$5;
          allow_underscore = true;
          hex = false;
          break _L;
        }
        default: {
          rest$2 = rest;
          allow_underscore = false;
          hex = false;
          break _L;
        }
      }
    }
    let _tmp = rest$2.str;
    let _tmp$2 = rest$2.start;
    let _tmp$3 = rest$2.end;
    let _tmp$4 = allow_underscore;
    let _tmp$5 = false;
    while (true) {
      const rest_str = _tmp;
      const rest_start = _tmp$2;
      const rest_end = _tmp$3;
      const allow_underscore$2 = _tmp$4;
      const follow_underscore = _tmp$5;
      let rest$3;
      _L$2: {
        _L$3: {
          let rest$4;
          _L$4: {
            _L$5: {
              let rest$5;
              _L$6: {
                let rest$6;
                _L$7: {
                  if ((rest_end - rest_start | 0) === 0) {
                    return true;
                  } else {
                    if ((rest_end - rest_start | 0) === 1) {
                      const _x = rest_str.charCodeAt(rest_start);
                      if (_x === 95) {
                        return false;
                      } else {
                        if (_x >= 48 && _x <= 57) {
                          const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                          rest$6 = _x$2;
                          break _L$7;
                        } else {
                          if (_x >= 97 && _x <= 102) {
                            const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                            if (hex) {
                              rest$5 = _x$2;
                              break _L$6;
                            } else {
                              if (_x === 101) {
                                if (follow_underscore === true) {
                                  break _L$5;
                                } else {
                                  rest$4 = _x$2;
                                  break _L$4;
                                }
                              } else {
                                if (follow_underscore === true) {
                                  break _L$3;
                                } else {
                                  rest$3 = _x$2;
                                  break _L$2;
                                }
                              }
                            }
                          } else {
                            if (_x >= 65 && _x <= 70) {
                              const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                              if (hex) {
                                rest$5 = _x$2;
                                break _L$6;
                              } else {
                                if (_x === 69) {
                                  if (follow_underscore === true) {
                                    break _L$5;
                                  } else {
                                    rest$4 = _x$2;
                                    break _L$4;
                                  }
                                } else {
                                  if (follow_underscore === true) {
                                    break _L$3;
                                  } else {
                                    rest$3 = _x$2;
                                    break _L$2;
                                  }
                                }
                              }
                            } else {
                              if (_x === 46) {
                                if (follow_underscore === true) {
                                  break _L$5;
                                } else {
                                  const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                                  rest$4 = _x$2;
                                  break _L$4;
                                }
                              } else {
                                if (_x === 43) {
                                  if (follow_underscore === true) {
                                    break _L$5;
                                  } else {
                                    const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                                    rest$4 = _x$2;
                                    break _L$4;
                                  }
                                } else {
                                  if (_x === 45) {
                                    if (follow_underscore === true) {
                                      break _L$5;
                                    } else {
                                      const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                                      rest$4 = _x$2;
                                      break _L$4;
                                    }
                                  } else {
                                    if (follow_underscore === true) {
                                      break _L$3;
                                    } else {
                                      const _bind = _M0MPC16string6String29offset__of__nth__char_2einner(rest_str, 1, rest_start, rest_end);
                                      let _tmp$6;
                                      if (_bind === undefined) {
                                        _tmp$6 = rest_end;
                                      } else {
                                        const _Some = _bind;
                                        _tmp$6 = _Some;
                                      }
                                      const _x$2 = new _M0TPC16string10StringView(rest_str, _tmp$6, rest_end);
                                      rest$3 = _x$2;
                                      break _L$2;
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    } else {
                      const _x = rest_str.charCodeAt(rest_start);
                      if (_x === 95) {
                        if (allow_underscore$2 === false) {
                          return false;
                        } else {
                          const _bind = rest_start + 1 | 0;
                          _tmp$2 = _bind;
                          _tmp$4 = false;
                          _tmp$5 = true;
                          continue;
                        }
                      } else {
                        if (_x >= 48 && _x <= 57) {
                          const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                          rest$6 = _x$2;
                          break _L$7;
                        } else {
                          if (_x >= 97 && _x <= 102) {
                            const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                            if (hex) {
                              rest$5 = _x$2;
                              break _L$6;
                            } else {
                              if (_x === 101) {
                                if (follow_underscore === true) {
                                  break _L$5;
                                } else {
                                  rest$4 = _x$2;
                                  break _L$4;
                                }
                              } else {
                                if (follow_underscore === true) {
                                  break _L$3;
                                } else {
                                  rest$3 = _x$2;
                                  break _L$2;
                                }
                              }
                            }
                          } else {
                            if (_x >= 65 && _x <= 70) {
                              const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                              if (hex) {
                                rest$5 = _x$2;
                                break _L$6;
                              } else {
                                if (_x === 69) {
                                  if (follow_underscore === true) {
                                    break _L$5;
                                  } else {
                                    rest$4 = _x$2;
                                    break _L$4;
                                  }
                                } else {
                                  if (follow_underscore === true) {
                                    break _L$3;
                                  } else {
                                    rest$3 = _x$2;
                                    break _L$2;
                                  }
                                }
                              }
                            } else {
                              if (_x === 46) {
                                if (follow_underscore === true) {
                                  break _L$5;
                                } else {
                                  const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                                  rest$4 = _x$2;
                                  break _L$4;
                                }
                              } else {
                                if (_x === 43) {
                                  if (follow_underscore === true) {
                                    break _L$5;
                                  } else {
                                    const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                                    rest$4 = _x$2;
                                    break _L$4;
                                  }
                                } else {
                                  if (_x === 45) {
                                    if (follow_underscore === true) {
                                      break _L$5;
                                    } else {
                                      const _x$2 = new _M0TPC16string10StringView(rest_str, rest_start + 1 | 0, rest_end);
                                      rest$4 = _x$2;
                                      break _L$4;
                                    }
                                  } else {
                                    if (follow_underscore === true) {
                                      break _L$3;
                                    } else {
                                      const _bind = _M0MPC16string6String29offset__of__nth__char_2einner(rest_str, 1, rest_start, rest_end);
                                      let _tmp$6;
                                      if (_bind === undefined) {
                                        _tmp$6 = rest_end;
                                      } else {
                                        const _Some = _bind;
                                        _tmp$6 = _Some;
                                      }
                                      const _x$2 = new _M0TPC16string10StringView(rest_str, _tmp$6, rest_end);
                                      rest$3 = _x$2;
                                      break _L$2;
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
                _tmp = rest$6.str;
                _tmp$2 = rest$6.start;
                _tmp$3 = rest$6.end;
                _tmp$4 = true;
                _tmp$5 = false;
                continue;
              }
              _tmp = rest$5.str;
              _tmp$2 = rest$5.start;
              _tmp$3 = rest$5.end;
              _tmp$4 = true;
              _tmp$5 = false;
              continue;
            }
            return false;
          }
          _tmp = rest$4.str;
          _tmp$2 = rest$4.start;
          _tmp$3 = rest$4.end;
          _tmp$4 = false;
          _tmp$5 = false;
          continue;
        }
        return false;
      }
      _tmp = rest$3.str;
      _tmp$2 = rest$3.start;
      _tmp$3 = rest$3.end;
      _tmp$4 = false;
      _tmp$5 = false;
      continue;
    }
  } else {
    return true;
  }
}
function _M0FPC28internal7strconv14eisel__umul128(a, b) {
  return new _M0TPC28internal7strconv12EiselProduct(BigInt.asUintN(64, a * b), _M0MPC16uint646UInt647mul__hi(a, b));
}
function _M0FPC28internal7strconv20try__eisel__lemire64(mantissa, exponent, negative) {
  if (BigInt.asUintN(64, mantissa) === BigInt.asUintN(64, 0n)) {
    return negative ? $i64_reinterpret_f64(9223372036854775808n) : 0;
  }
  if (BigInt.asIntN(64, exponent) < BigInt.asIntN(64, 18446744073709551268n) || BigInt.asIntN(64, exponent) > BigInt.asIntN(64, 347n)) {
    return _M0FPC16double14not__a__number;
  }
  const exponent$2 = Number(BigInt.asIntN(32, exponent)) | 0;
  const table_index = Math.imul(exponent$2 - -348 | 0, 2) | 0;
  const pow_hi = table_index >>> 0 < _M0FPC28internal7strconv27eisel__lemire__pow10__table.length ? _M0FPC28internal7strconv27eisel__lemire__pow10__table[table_index] : $oob();
  const _p = table_index + 1 | 0;
  const pow_lo = _p >>> 0 < _M0FPC28internal7strconv27eisel__lemire__pow10__table.length ? _M0FPC28internal7strconv27eisel__lemire__pow10__table[_p] : $oob();
  const pow_exp2 = 1 + (Math.imul(exponent$2, 108853) >> 15) | 0;
  const leading_zeros = $i64_clz(mantissa);
  const normalized = BigInt.asUintN(64, mantissa << BigInt(leading_zeros & 63));
  let result_exp2 = ((pow_exp2 + 63 | 0) + 1023 | 0) - leading_zeros | 0;
  const product = _M0FPC28internal7strconv14eisel__umul128(normalized, pow_hi);
  let product_hi = product.hi;
  let product_lo = product.lo;
  if (BigInt.asUintN(64, BigInt.asUintN(64, product_hi & 511n)) === BigInt.asUintN(64, 511n) && BigInt.asUintN(64, BigInt.asUintN(64, product_lo + normalized)) < BigInt.asUintN(64, normalized)) {
    const wider = _M0FPC28internal7strconv14eisel__umul128(normalized, pow_lo);
    let merged_hi = product_hi;
    const merged_lo = BigInt.asUintN(64, product_lo + wider.hi);
    if (BigInt.asUintN(64, merged_lo) < BigInt.asUintN(64, product_lo)) {
      merged_hi = BigInt.asUintN(64, merged_hi + 1n);
    }
    if (BigInt.asUintN(64, BigInt.asUintN(64, merged_hi & 511n)) === BigInt.asUintN(64, 511n) && (BigInt.asUintN(64, BigInt.asUintN(64, merged_lo + 1n)) === BigInt.asUintN(64, 0n) && BigInt.asUintN(64, BigInt.asUintN(64, wider.lo + normalized)) < BigInt.asUintN(64, normalized))) {
      return _M0FPC16double14not__a__number;
    }
    product_hi = merged_hi;
    product_lo = merged_lo;
  }
  const top_bit = Number(BigInt.asIntN(32, BigInt.asUintN(64, BigInt.asUintN(64, product_hi) >> BigInt(63 & 63)))) | 0;
  let result_mantissa = BigInt.asUintN(64, BigInt.asUintN(64, product_hi) >> BigInt(top_bit + 9 & 63));
  result_exp2 = result_exp2 - (1 - top_bit | 0) | 0;
  if (BigInt.asUintN(64, product_lo) === BigInt.asUintN(64, 0n) && (BigInt.asUintN(64, BigInt.asUintN(64, product_hi & 511n)) === BigInt.asUintN(64, 0n) && BigInt.asUintN(64, BigInt.asUintN(64, result_mantissa & 3n)) === BigInt.asUintN(64, 1n))) {
    return _M0FPC16double14not__a__number;
  }
  result_mantissa = BigInt.asUintN(64, result_mantissa + BigInt.asUintN(64, result_mantissa & 1n));
  result_mantissa = BigInt.asUintN(64, BigInt.asUintN(64, result_mantissa) >> BigInt(1 & 63));
  if (BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, result_mantissa) >> BigInt(53 & 63))) > BigInt.asUintN(64, 0n)) {
    result_mantissa = BigInt.asUintN(64, BigInt.asUintN(64, result_mantissa) >> BigInt(1 & 63));
    result_exp2 = result_exp2 + 1 | 0;
  }
  if (result_exp2 <= 0 || result_exp2 >= 2047) {
    return _M0FPC16double14not__a__number;
  }
  const exponent_bits = BigInt.asUintN(64, BigInt.asUintN(64, BigInt(result_exp2 >>> 0)) << BigInt(52 & 63));
  let result_bits = BigInt.asUintN(64, exponent_bits | BigInt.asUintN(64, result_mantissa & 4503599627370495n));
  if (negative) {
    result_bits = BigInt.asUintN(64, result_bits | 9223372036854775808n);
  }
  return $i64_reinterpret_f64(result_bits);
}
function _M0MPC28internal7strconv7Decimal9new__priv() {
  return new _M0TPC28internal7strconv7Decimal($makebytes(800, 0), 0, 0, false, false, 0);
}
function _M0MPC28internal7strconv7Decimal4trim(self) {
  while (true) {
    let _tmp;
    if (self.digits_num > 0) {
      const _tmp$2 = self.digits;
      const _tmp$3 = self.digits_num - 1 | 0;
      _tmp = (_tmp$3 >>> 0 < _tmp$2.length ? _tmp$2[_tmp$3] : $oob()) === 0;
    } else {
      _tmp = false;
    }
    if (_tmp) {
      self.digits_num = self.digits_num - 1 | 0;
      continue;
    } else {
      break;
    }
  }
  if (self.digits_num === 0) {
    self.decimal_point = 0;
    return;
  } else {
    return;
  }
}
function _M0FPC28internal7strconv26parse__decimal__from__view(str) {
  const d = _M0MPC28internal7strconv7Decimal9new__priv();
  let has_dp = false;
  let has_digits = false;
  let rest;
  _L: {
    _L$2: {
      if ((str.end - str.start | 0) >= 1) {
        const _x = str.str.charCodeAt(str.start);
        switch (_x) {
          case 45: {
            const _x$2 = new _M0TPC16string10StringView(str.str, str.start + 1 | 0, str.end);
            d.negative = true;
            rest = _x$2;
            break;
          }
          case 43: {
            rest = new _M0TPC16string10StringView(str.str, str.start + 1 | 0, str.end);
            break;
          }
          default: {
            break _L$2;
          }
        }
      } else {
        break _L$2;
      }
      break _L;
    }
    rest = str;
  }
  let rest$2;
  let _tmp = rest;
  while (true) {
    const rest$3 = _tmp;
    let rest$4;
    _L$2: {
      _L$3: {
        if ((rest$3.end - rest$3.start | 0) >= 1) {
          const _x = rest$3.str.charCodeAt(rest$3.start);
          if (_x === 95) {
            const _x$2 = new _M0TPC16string10StringView(rest$3.str, rest$3.start + 1 | 0, rest$3.end);
            _tmp = _x$2;
            continue;
          } else {
            if (_x === 46) {
              const _x$2 = new _M0TPC16string10StringView(rest$3.str, rest$3.start + 1 | 0, rest$3.end);
              if (!has_dp) {
                has_dp = true;
                d.decimal_point = d.digits_num;
                _tmp = _x$2;
                continue;
              } else {
                const _bind = _M0FPC28internal7strconv11syntax__errGuE();
                if (_bind.$tag === 1) {
                  const _ok = _bind;
                  _ok._0;
                } else {
                  return _bind;
                }
              }
            } else {
              if (_x >= 48 && _x <= 57) {
                const _x$2 = new _M0TPC16string10StringView(rest$3.str, rest$3.start + 1 | 0, rest$3.end);
                has_digits = true;
                if (_x === 48 && d.digits_num === 0) {
                  d.decimal_point = d.decimal_point - 1 | 0;
                  _tmp = _x$2;
                  continue;
                }
                if (d.digits_num < d.digits.length) {
                  const _tmp$2 = d.digits;
                  const _tmp$3 = d.digits_num;
                  if (_tmp$3 >>> 0 < _tmp$2.length) {
                    _tmp$2[_tmp$3] = (_x - 48 | 0) & 255;
                  } else {
                    $oob();
                  }
                  d.digits_num = d.digits_num + 1 | 0;
                } else {
                  if (!has_dp) {
                    d.overflowed = d.overflowed + 1 | 0;
                  }
                  if (_x !== 48) {
                    d.truncated = true;
                  }
                }
                _tmp = _x$2;
                continue;
              } else {
                rest$4 = rest$3;
                break _L$3;
              }
            }
          }
        } else {
          rest$4 = rest$3;
          break _L$3;
        }
        break _L$2;
      }
      rest$2 = rest$4;
      break;
    }
    continue;
  }
  if (has_digits) {
    if (!has_dp) {
      d.decimal_point = d.digits_num;
    }
    let rest$3;
    let rest$4;
    _L$2: {
      _L$3: {
        if ((rest$2.end - rest$2.start | 0) >= 1) {
          const _x = rest$2.str.charCodeAt(rest$2.start);
          switch (_x) {
            case 101: {
              const _x$2 = new _M0TPC16string10StringView(rest$2.str, rest$2.start + 1 | 0, rest$2.end);
              rest$4 = _x$2;
              break _L$3;
            }
            case 69: {
              const _x$3 = new _M0TPC16string10StringView(rest$2.str, rest$2.start + 1 | 0, rest$2.end);
              rest$4 = _x$3;
              break _L$3;
            }
            default: {
              rest$3 = rest$2;
            }
          }
        } else {
          rest$3 = rest$2;
        }
        break _L$2;
      }
      let exp_sign = 1;
      let rest$5;
      if ((rest$4.end - rest$4.start | 0) >= 1) {
        const _x = rest$4.str.charCodeAt(rest$4.start);
        switch (_x) {
          case 43: {
            rest$5 = new _M0TPC16string10StringView(rest$4.str, rest$4.start + 1 | 0, rest$4.end);
            break;
          }
          case 45: {
            const _x$2 = new _M0TPC16string10StringView(rest$4.str, rest$4.start + 1 | 0, rest$4.end);
            exp_sign = -1;
            rest$5 = _x$2;
            break;
          }
          default: {
            rest$5 = rest$4;
          }
        }
      } else {
        rest$5 = rest$4;
      }
      _L$4: {
        _L$5: {
          if ((rest$5.end - rest$5.start | 0) >= 1) {
            const _x = rest$5.str.charCodeAt(rest$5.start);
            if (_x >= 48 && _x <= 57) {
              const effective_dp = d.decimal_point + d.overflowed | 0;
              const exp_limit = exp_sign > 0 ? (effective_dp < 311 ? 311 - effective_dp | 0 : 0) : effective_dp > -331 ? effective_dp + 331 | 0 : 0;
              let exp = 0;
              let rest$6;
              let _tmp$2 = rest$5;
              while (true) {
                const rest$7 = _tmp$2;
                let rest$8;
                _L$6: {
                  if ((rest$7.end - rest$7.start | 0) >= 1) {
                    const _x$2 = rest$7.str.charCodeAt(rest$7.start);
                    if (_x$2 === 95) {
                      const _x$3 = new _M0TPC16string10StringView(rest$7.str, rest$7.start + 1 | 0, rest$7.end);
                      _tmp$2 = _x$3;
                      continue;
                    } else {
                      if (_x$2 >= 48 && _x$2 <= 57) {
                        const _x$3 = new _M0TPC16string10StringView(rest$7.str, rest$7.start + 1 | 0, rest$7.end);
                        if (exp < exp_limit) {
                          exp = (Math.imul(exp, 10) | 0) + (_x$2 - 48 | 0) | 0;
                          if (exp > exp_limit) {
                            exp = exp_limit;
                          }
                        }
                        _tmp$2 = _x$3;
                        continue;
                      } else {
                        rest$8 = rest$7;
                        break _L$6;
                      }
                    }
                  } else {
                    rest$8 = rest$7;
                    break _L$6;
                  }
                }
                rest$6 = rest$8;
                break;
              }
              d.decimal_point = d.decimal_point + (Math.imul(exp_sign, exp) | 0) | 0;
              rest$3 = rest$6;
            } else {
              break _L$5;
            }
          } else {
            break _L$5;
          }
          break _L$4;
        }
        const _bind = _M0FPC28internal7strconv11syntax__errGRPC16string10StringViewE();
        if (_bind.$tag === 1) {
          const _ok = _bind;
          rest$3 = _ok._0;
        } else {
          return _bind;
        }
      }
    }
    if ((rest$3.end - rest$3.start | 0) === 0) {
      _M0MPC28internal7strconv7Decimal4trim(d);
      return new _M0DTPC16result6ResultGRPC28internal7strconv7DecimalRPC15error5ErrorE2Ok(d);
    } else {
      return _M0FPC28internal7strconv11syntax__errGRPC16string10StringViewE();
    }
  } else {
    return _M0FPC28internal7strconv11syntax__errGRPC16string10StringViewE();
  }
}
function _M0FPC28internal7strconv20parse__decimal__priv(str) {
  return _M0FPC28internal7strconv26parse__decimal__from__view(str);
}
function _M0FPC28internal7strconv14assemble__bits(mantissa, exponent, negative) {
  const biased_exp = exponent - _M0FPC28internal7strconv12double__info.bias | 0;
  let bits = BigInt.asUintN(64, mantissa & BigInt.asUintN(64, BigInt.asUintN(64, 1n << BigInt(_M0FPC28internal7strconv12double__info.mantissa_bits & 63)) - 1n));
  const exp_bits = BigInt.asUintN(64, BigInt(biased_exp & ((1 << _M0FPC28internal7strconv12double__info.exponent_bits) - 1 | 0)));
  bits = BigInt.asUintN(64, bits | BigInt.asUintN(64, exp_bits << BigInt(_M0FPC28internal7strconv12double__info.mantissa_bits & 63)));
  if (negative) {
    bits = BigInt.asUintN(64, bits | BigInt.asUintN(64, BigInt.asUintN(64, 1n << BigInt(_M0FPC28internal7strconv12double__info.mantissa_bits & 63)) << BigInt(_M0FPC28internal7strconv12double__info.exponent_bits & 63)));
  }
  return bits;
}
function _M0MPC28internal7strconv7Decimal17should__round__up(self, d) {
  if (d < 0 || d >= self.digits_num) {
    return false;
  }
  let _tmp;
  const _tmp$2 = self.digits;
  if ((d >>> 0 < _tmp$2.length ? _tmp$2[d] : $oob()) === 5) {
    _tmp = (d + 1 | 0) === self.digits_num;
  } else {
    _tmp = false;
  }
  if (_tmp) {
    if (self.truncated) {
      return true;
    }
    let _tmp$3;
    if (d > 0) {
      const _tmp$4 = self.digits;
      const _tmp$5 = d - 1 | 0;
      _tmp$3 = ((_tmp$5 >>> 0 < _tmp$4.length ? _tmp$4[_tmp$5] : $oob()) % 2 | 0) !== 0;
    } else {
      _tmp$3 = false;
    }
    return _tmp$3;
  }
  const _tmp$3 = self.digits;
  return (d >>> 0 < _tmp$3.length ? _tmp$3[d] : $oob()) >= 5;
}
function _M0MPC28internal7strconv7Decimal16rounded__integer(self) {
  if (self.decimal_point > 20) {
    return 18446744073709551615n;
  }
  let _tmp = 0n;
  let _tmp$2 = 0;
  while (true) {
    const n = _tmp;
    const i = _tmp$2;
    if (i < self.decimal_point && i < self.digits_num) {
      const _tmp$3 = BigInt.asUintN(64, n * 10n);
      const _tmp$4 = self.digits;
      const _p = i >>> 0 < _tmp$4.length ? _tmp$4[i] : $oob();
      _tmp = BigInt.asUintN(64, _tmp$3 + BigInt.asUintN(64, BigInt(_p)));
      _tmp$2 = i + 1 | 0;
      continue;
    } else {
      let n$2;
      let _tmp$3 = n;
      let _tmp$4 = i;
      while (true) {
        const n$3 = _tmp$3;
        const i$2 = _tmp$4;
        if (i$2 < self.decimal_point) {
          _tmp$3 = BigInt.asUintN(64, n$3 * 10n);
          _tmp$4 = i$2 + 1 | 0;
          continue;
        } else {
          n$2 = n$3;
          break;
        }
      }
      return _M0MPC28internal7strconv7Decimal17should__round__up(self, self.decimal_point) ? BigInt.asUintN(64, n$2 + 1n) : n$2;
    }
  }
}
function _M0MPC28internal7strconv7Decimal11new__digits(self, s) {
  const new_digits = (s >>> 0 < _M0FPC28internal7strconv19left__shift__cheats.length ? _M0FPC28internal7strconv19left__shift__cheats[s] : $oob())._0;
  const cheat_num = (s >>> 0 < _M0FPC28internal7strconv19left__shift__cheats.length ? _M0FPC28internal7strconv19left__shift__cheats[s] : $oob())._1;
  const _bind = cheat_num.length;
  let less;
  let _tmp = 0;
  while (true) {
    const i = _tmp;
    if (i < _bind) {
      const code_unit = cheat_num.charCodeAt(i);
      if (i >= self.digits_num) {
        less = true;
        break;
      }
      const d = code_unit - 48 | 0;
      const _tmp$2 = self.digits;
      if ((i >>> 0 < _tmp$2.length ? _tmp$2[i] : $oob()) !== d) {
        const _tmp$3 = self.digits;
        less = (i >>> 0 < _tmp$3.length ? _tmp$3[i] : $oob()) < d;
        break;
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      less = false;
      break;
    }
  }
  return less ? new_digits - 1 | 0 : new_digits;
}
function _M0MPC28internal7strconv7Decimal11left__shift(self, s) {
  const new_digits = _M0MPC28internal7strconv7Decimal11new__digits(self, s);
  let read_index = self.digits_num - 1 | 0;
  let write_index = self.digits_num + new_digits | 0;
  let acc = 0n;
  while (true) {
    if (read_index >= 0) {
      const _tmp = self.digits;
      const _tmp$2 = read_index;
      const _p = _tmp$2 >>> 0 < _tmp.length ? _tmp[_tmp$2] : $oob();
      const d = BigInt.asUintN(64, BigInt(_p));
      acc = BigInt.asUintN(64, acc + BigInt.asUintN(64, d << BigInt(s & 63)));
      const _tmp$3 = acc;
      if (10n === 0n) {
        $panic();
      }
      const quo = BigInt.asUintN(64, BigInt.asIntN(64, _tmp$3) / BigInt.asIntN(64, 10n));
      const rem = Number(BigInt.asIntN(32, BigInt.asUintN(64, acc - BigInt.asUintN(64, quo * 10n)))) | 0;
      write_index = write_index - 1 | 0;
      if (write_index < self.digits.length) {
        const _tmp$4 = self.digits;
        const _tmp$5 = write_index;
        if (_tmp$5 >>> 0 < _tmp$4.length) {
          _tmp$4[_tmp$5] = rem & 255;
        } else {
          $oob();
        }
      } else {
        if (rem !== 0) {
          self.truncated = true;
        }
      }
      acc = quo;
      read_index = read_index - 1 | 0;
      continue;
    } else {
      break;
    }
  }
  while (true) {
    if (BigInt.asIntN(64, acc) > BigInt.asIntN(64, 0n)) {
      const _tmp = acc;
      if (10n === 0n) {
        $panic();
      }
      const quo = BigInt.asUintN(64, BigInt.asIntN(64, _tmp) / BigInt.asIntN(64, 10n));
      const rem = Number(BigInt.asIntN(32, BigInt.asUintN(64, acc - BigInt.asUintN(64, 10n * quo)))) | 0;
      write_index = write_index - 1 | 0;
      if (write_index < self.digits.length) {
        const _tmp$2 = self.digits;
        const _tmp$3 = write_index;
        if (_tmp$3 >>> 0 < _tmp$2.length) {
          _tmp$2[_tmp$3] = rem & 255;
        } else {
          $oob();
        }
      } else {
        if (rem !== 0) {
          self.truncated = true;
        }
      }
      acc = quo;
      continue;
    } else {
      break;
    }
  }
  self.digits_num = self.digits_num + new_digits | 0;
  if (self.digits_num > self.digits.length) {
    self.digits_num = self.digits.length;
  }
  self.decimal_point = self.decimal_point + new_digits | 0;
  _M0MPC28internal7strconv7Decimal4trim(self);
}
function _M0MPC28internal7strconv7Decimal12right__shift(self, s) {
  let read_index = 0;
  let write_index = 0;
  let acc = 0n;
  while (true) {
    if (BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, acc) >> BigInt(s & 63))) === BigInt.asUintN(64, 0n)) {
      if (read_index >= self.digits_num) {
        while (true) {
          if (BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, acc) >> BigInt(s & 63))) === BigInt.asUintN(64, 0n)) {
            acc = BigInt.asUintN(64, acc * 10n);
            read_index = read_index + 1 | 0;
            continue;
          } else {
            break;
          }
        }
        break;
      }
      const _tmp = self.digits;
      const _tmp$2 = read_index;
      const d = _tmp$2 >>> 0 < _tmp.length ? _tmp[_tmp$2] : $oob();
      acc = BigInt.asUintN(64, BigInt.asUintN(64, acc * 10n) + BigInt.asUintN(64, BigInt(d)));
      read_index = read_index + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  self.decimal_point = self.decimal_point - (read_index - 1 | 0) | 0;
  const mask = BigInt.asUintN(64, BigInt.asUintN(64, 1n << BigInt(s & 63)) - 1n);
  while (true) {
    if (read_index < self.digits_num) {
      const out = BigInt.asUintN(64, BigInt.asUintN(64, acc) >> BigInt(s & 63));
      const _tmp = self.digits;
      const _tmp$2 = write_index;
      if (_tmp$2 >>> 0 < _tmp.length) {
        _tmp[_tmp$2] = (Number(BigInt.asIntN(32, out)) | 0) & 255;
      } else {
        $oob();
      }
      write_index = write_index + 1 | 0;
      acc = BigInt.asUintN(64, acc & mask);
      const _tmp$3 = self.digits;
      const _tmp$4 = read_index;
      const d = _tmp$4 >>> 0 < _tmp$3.length ? _tmp$3[_tmp$4] : $oob();
      acc = BigInt.asUintN(64, BigInt.asUintN(64, acc * 10n) + BigInt.asUintN(64, BigInt(d)));
      read_index = read_index + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  while (true) {
    if (BigInt.asUintN(64, acc) > BigInt.asUintN(64, 0n)) {
      const out = BigInt.asUintN(64, BigInt.asUintN(64, acc) >> BigInt(s & 63));
      if (write_index < self.digits.length) {
        const _tmp = self.digits;
        const _tmp$2 = write_index;
        if (_tmp$2 >>> 0 < _tmp.length) {
          _tmp[_tmp$2] = (Number(BigInt.asIntN(32, out)) | 0) & 255;
        } else {
          $oob();
        }
        write_index = write_index + 1 | 0;
      } else {
        if (BigInt.asUintN(64, out) > BigInt.asUintN(64, 0n)) {
          self.truncated = true;
        }
      }
      acc = BigInt.asUintN(64, acc & mask);
      acc = BigInt.asUintN(64, acc * 10n);
      continue;
    } else {
      break;
    }
  }
  self.digits_num = write_index;
  _M0MPC28internal7strconv7Decimal4trim(self);
}
function _M0MPC28internal7strconv7Decimal11shift__priv(self, s) {
  if (self.digits_num === 0) {
    return undefined;
  }
  let s$2 = s;
  if (s$2 > 0) {
    while (true) {
      if (s$2 > 59) {
        _M0MPC28internal7strconv7Decimal11left__shift(self, 59);
        s$2 = s$2 - 59 | 0;
        continue;
      } else {
        break;
      }
    }
    _M0MPC28internal7strconv7Decimal11left__shift(self, s$2);
  }
  if (s$2 < 0) {
    while (true) {
      if (s$2 < -59) {
        _M0MPC28internal7strconv7Decimal12right__shift(self, 59);
        s$2 = s$2 + 59 | 0;
        continue;
      } else {
        break;
      }
    }
    _M0MPC28internal7strconv7Decimal12right__shift(self, -s$2 | 0);
    return;
  } else {
    return;
  }
}
function _M0MPC28internal7strconv7Decimal16to__double__priv(self) {
  let exponent = 0;
  let mantissa = 0n;
  const effective_dp = self.decimal_point + self.overflowed | 0;
  if (self.digits_num === 0 || effective_dp < -330) {
    mantissa = 0n;
    exponent = _M0FPC28internal7strconv12double__info.bias;
    const bits = _M0FPC28internal7strconv14assemble__bits(mantissa, exponent, self.negative);
    return new _M0DTPC16result6ResultGdRPC15error5ErrorE2Ok($i64_reinterpret_f64(bits));
  }
  if (self.decimal_point > 310) {
    const _bind = _M0FPC28internal7strconv10range__errGuE();
    if (_bind.$tag === 1) {
      const _ok = _bind;
      _ok._0;
    } else {
      return _bind;
    }
  }
  self.decimal_point = self.decimal_point + self.overflowed | 0;
  while (true) {
    if (self.decimal_point > 0) {
      let n;
      if (self.decimal_point >= _M0FPC28internal7strconv6powtab.length) {
        n = 60;
      } else {
        const _p = self.decimal_point;
        n = _p >>> 0 < _M0FPC28internal7strconv6powtab.length ? _M0FPC28internal7strconv6powtab[_p] : $oob();
      }
      _M0MPC28internal7strconv7Decimal11shift__priv(self, -n | 0);
      exponent = exponent + n | 0;
      continue;
    } else {
      break;
    }
  }
  while (true) {
    let _tmp;
    if (self.decimal_point < 0) {
      _tmp = true;
    } else {
      let _tmp$2;
      if (self.decimal_point === 0) {
        const _tmp$3 = self.digits;
        _tmp$2 = (0 >>> 0 < _tmp$3.length ? _tmp$3[0] : $oob()) < 5;
      } else {
        _tmp$2 = false;
      }
      _tmp = _tmp$2;
    }
    if (_tmp) {
      let n;
      if ((-self.decimal_point | 0) >= _M0FPC28internal7strconv6powtab.length) {
        n = 60;
      } else {
        const _p = -self.decimal_point | 0;
        n = _p >>> 0 < _M0FPC28internal7strconv6powtab.length ? _M0FPC28internal7strconv6powtab[_p] : $oob();
      }
      _M0MPC28internal7strconv7Decimal11shift__priv(self, n);
      exponent = exponent - n | 0;
      continue;
    } else {
      break;
    }
  }
  exponent = exponent - 1 | 0;
  if (exponent < (_M0FPC28internal7strconv12double__info.bias + 1 | 0)) {
    const n = (_M0FPC28internal7strconv12double__info.bias + 1 | 0) - exponent | 0;
    _M0MPC28internal7strconv7Decimal11shift__priv(self, -n | 0);
    exponent = exponent + n | 0;
  }
  if ((exponent - _M0FPC28internal7strconv12double__info.bias | 0) >= ((1 << _M0FPC28internal7strconv12double__info.exponent_bits) - 1 | 0)) {
    const _bind = _M0FPC28internal7strconv10range__errGuE();
    if (_bind.$tag === 1) {
      const _ok = _bind;
      _ok._0;
    } else {
      return _bind;
    }
  }
  _M0MPC28internal7strconv7Decimal11shift__priv(self, _M0FPC28internal7strconv12double__info.mantissa_bits + 1 | 0);
  mantissa = _M0MPC28internal7strconv7Decimal16rounded__integer(self);
  if (BigInt.asUintN(64, mantissa) === BigInt.asUintN(64, BigInt.asUintN(64, 2n << BigInt(_M0FPC28internal7strconv12double__info.mantissa_bits & 63)))) {
    mantissa = BigInt.asUintN(64, BigInt.asIntN(64, mantissa) >> BigInt(1 & 63));
    exponent = exponent + 1 | 0;
    if ((exponent - _M0FPC28internal7strconv12double__info.bias | 0) >= ((1 << _M0FPC28internal7strconv12double__info.exponent_bits) - 1 | 0)) {
      const _bind = _M0FPC28internal7strconv10range__errGuE();
      if (_bind.$tag === 1) {
        const _ok = _bind;
        _ok._0;
      } else {
        return _bind;
      }
    }
  }
  if (BigInt.asUintN(64, BigInt.asUintN(64, mantissa & BigInt.asUintN(64, 1n << BigInt(_M0FPC28internal7strconv12double__info.mantissa_bits & 63)))) === BigInt.asUintN(64, 0n)) {
    exponent = _M0FPC28internal7strconv12double__info.bias;
  }
  const bits = _M0FPC28internal7strconv14assemble__bits(mantissa, exponent, self.negative);
  return new _M0DTPC16result6ResultGdRPC15error5ErrorE2Ok($i64_reinterpret_f64(bits));
}
function _M0FPC28internal7strconv17pow10__fast__path(exponent) {
  const _p = exponent & 31;
  return _p >>> 0 < _M0FPC28internal7strconv5table.length ? _M0FPC28internal7strconv5table[_p] : $oob();
}
function _M0MPC28internal7strconv6Number14is__fast__path(self) {
  return BigInt.asIntN(64, _M0FPC28internal7strconv25min__exponent__fast__path) <= BigInt.asIntN(64, self.exponent) && (BigInt.asIntN(64, self.exponent) <= BigInt.asIntN(64, _M0FPC28internal7strconv36max__exponent__disguised__fast__path) && (BigInt.asUintN(64, self.mantissa) <= BigInt.asUintN(64, _M0FPC28internal7strconv25max__mantissa__fast__path) && !self.many_digits));
}
function _M0MPC28internal7strconv6Number15try__fast__path(self) {
  if (_M0MPC28internal7strconv6Number14is__fast__path(self)) {
    let value;
    if (BigInt.asIntN(64, self.exponent) <= BigInt.asIntN(64, _M0FPC28internal7strconv25max__exponent__fast__path)) {
      const value$2 = $f64_convert_i64_u(BigInt.asUintN(64, self.mantissa));
      value = BigInt.asIntN(64, self.exponent) < BigInt.asIntN(64, 0n) ? value$2 / _M0FPC28internal7strconv17pow10__fast__path(-(Number(BigInt.asIntN(32, self.exponent)) | 0) | 0) : value$2 * _M0FPC28internal7strconv17pow10__fast__path(Number(BigInt.asIntN(32, self.exponent)) | 0);
    } else {
      const shift = BigInt.asUintN(64, self.exponent - _M0FPC28internal7strconv25max__exponent__fast__path);
      const _tmp = self.mantissa;
      const _p = Number(BigInt.asIntN(32, shift)) | 0;
      const _bind = _M0FPC28internal7strconv12checked__mul(_tmp, _p >>> 0 < _M0FPC28internal7strconv10int__pow10.length ? _M0FPC28internal7strconv10int__pow10[_p] : $oob());
      if (_bind === undefined) {
        return _M0DTPC16option6OptionGdE4None__;
      } else {
        const _Some = _bind;
        const _mantissa = _Some;
        if (BigInt.asUintN(64, _mantissa) > BigInt.asUintN(64, _M0FPC28internal7strconv25max__mantissa__fast__path)) {
          return _M0DTPC16option6OptionGdE4None__;
        }
        value = $f64_convert_i64_u(BigInt.asUintN(64, _mantissa)) * _M0FPC28internal7strconv17pow10__fast__path(Number(BigInt.asIntN(32, _M0FPC28internal7strconv25max__exponent__fast__path)) | 0);
      }
    }
    return new _M0DTPC16option6OptionGdE4Some(self.negative ? -value : value);
  } else {
    return _M0DTPC16option6OptionGdE4None__;
  }
}
function _M0FPC28internal7strconv13parse__double(str) {
  if (!((str.end - str.start | 0) === 0)) {
    if (_M0FPC28internal7strconv17check__underscore(str)) {
      const _bind = _M0FPC28internal7strconv13parse__number(str);
      let _bind$2;
      if (_bind.$tag === 1) {
        const _ok = _bind;
        _bind$2 = _ok._0;
      } else {
        return _bind;
      }
      if (_bind$2 === undefined) {
        return _M0FPC28internal7strconv15parse__inf__nan(str);
      } else {
        const _Some = _bind$2;
        const _num = _Some;
        const _bind$3 = _M0MPC28internal7strconv6Number15try__fast__path(_num);
        if (_bind$3.$tag === 1) {
          const _Some$2 = _bind$3;
          const _value = _Some$2._0;
          return new _M0DTPC16result6ResultGdRPC15error5ErrorE2Ok(_value);
        } else {
          const fast = _num.many_digits ? _M0FPC16double14not__a__number : _M0FPC28internal7strconv20try__eisel__lemire64(_num.mantissa, _num.exponent, _num.negative);
          if (fast !== fast) {
            const _bind$4 = _M0FPC28internal7strconv20parse__decimal__priv(str);
            let _tmp;
            if (_bind$4.$tag === 1) {
              const _ok = _bind$4;
              _tmp = _ok._0;
            } else {
              return _bind$4;
            }
            return _M0MPC28internal7strconv7Decimal16to__double__priv(_tmp);
          } else {
            return new _M0DTPC16result6ResultGdRPC15error5ErrorE2Ok(fast);
          }
        }
      }
    } else {
      return _M0FPC28internal7strconv11syntax__errGdE();
    }
  } else {
    return _M0FPC28internal7strconv11syntax__errGdE();
  }
}
function _M0MPC14json4Json4JsonGdE(value) {
  return _M0IPC16double6DoublePC14json6ToJson8to__json(value);
}
function _M0FPC14json20offset__to__position(input, offset) {
  const _bind = _M0MPC16string10StringView11code__units(input);
  const _bind$2 = _bind.end - _bind.start | 0;
  const _bind$3 = offset < 0 ? 0 : offset > _bind$2 ? _bind$2 : offset;
  const _bind_buf = _bind.buf;
  const _bind_start = _bind.start;
  const _bind_end = _bind$3 + _bind.start | 0;
  const _bind$4 = _bind_end - _bind_start | 0;
  let _tmp = 0;
  let _tmp$2 = 1;
  let _tmp$3 = 0;
  while (true) {
    const _ = _tmp;
    const line = _tmp$2;
    const column = _tmp$3;
    if (_ < _bind$4) {
      const code_unit = _bind_buf[_bind_start + _ | 0];
      if (code_unit === 10) {
        _tmp = _ + 1 | 0;
        _tmp$2 = line + 1 | 0;
        _tmp$3 = 0;
        continue;
      } else {
        _tmp = _ + 1 | 0;
        _tmp$3 = column + 1 | 0;
        continue;
      }
    } else {
      return new _M0TPC14json8Position(line, column);
    }
  }
}
function _M0MPC14json12ParseContext21invalid__char_2einnerGORPC14json4JsonE(ctx, shift) {
  const offset = ctx.offset + shift | 0;
  return new _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE3Err(new _M0DTPC15error5Error52moonbitlang_2fcore_2fjson_2eParseError_2eInvalidChar(_M0FPC14json20offset__to__position(ctx.input, offset), _M0MPC16option6Option10unwrap__orGcE(_M0MPC16string10StringView9get__char(ctx.input, offset), 65533)));
}
function _M0MPC14json12ParseContext21invalid__char_2einnerGcE(ctx, shift) {
  const offset = ctx.offset + shift | 0;
  return new _M0DTPC16result6ResultGcRPC14json10ParseErrorE3Err(new _M0DTPC15error5Error52moonbitlang_2fcore_2fjson_2eParseError_2eInvalidChar(_M0FPC14json20offset__to__position(ctx.input, offset), _M0MPC16option6Option10unwrap__orGcE(_M0MPC16string10StringView9get__char(ctx.input, offset), 65533)));
}
function _M0MPC14json12ParseContext21invalid__char_2einnerGiE(ctx, shift) {
  const offset = ctx.offset + shift | 0;
  return new _M0DTPC16result6ResultGiRPC14json10ParseErrorE3Err(new _M0DTPC15error5Error52moonbitlang_2fcore_2fjson_2eParseError_2eInvalidChar(_M0FPC14json20offset__to__position(ctx.input, offset), _M0MPC16option6Option10unwrap__orGcE(_M0MPC16string10StringView9get__char(ctx.input, offset), 65533)));
}
function _M0MPC14json12ParseContext21invalid__char_2einnerGsE(ctx, shift) {
  const offset = ctx.offset + shift | 0;
  return new _M0DTPC16result6ResultGsRPC14json10ParseErrorE3Err(new _M0DTPC15error5Error52moonbitlang_2fcore_2fjson_2eParseError_2eInvalidChar(_M0FPC14json20offset__to__position(ctx.input, offset), _M0MPC16option6Option10unwrap__orGcE(_M0MPC16string10StringView9get__char(ctx.input, offset), 65533)));
}
function _M0MPC14json12ParseContext21invalid__char_2einnerGuE(ctx, shift) {
  const offset = ctx.offset + shift | 0;
  return new _M0DTPC16result6ResultGuRPC14json10ParseErrorE3Err(new _M0DTPC15error5Error52moonbitlang_2fcore_2fjson_2eParseError_2eInvalidChar(_M0FPC14json20offset__to__position(ctx.input, offset), _M0MPC16option6Option10unwrap__orGcE(_M0MPC16string10StringView9get__char(ctx.input, offset), 65533)));
}
function _M0IPC14json10ParseErrorPB4Show6output(self, logger) {
  switch (self.$tag) {
    case 5: {
      const _InvalidChar = self;
      const _x = _InvalidChar._0;
      const _line = _x.line;
      const _column = _x.column;
      const _c = _InvalidChar._1;
      logger.method_table.method_0(logger.self, "Invalid character ");
      logger.method_table.method_4(logger.self, { self: _M0MPC14char4Char14escape_2einner(_c, true), method_table: _M0FP052String_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      logger.method_table.method_0(logger.self, " at line ");
      logger.method_table.method_4(logger.self, { self: _line, method_table: _M0FP049Int_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      logger.method_table.method_0(logger.self, ", column ");
      logger.method_table.method_4(logger.self, { self: _column, method_table: _M0FP049Int_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      return;
    }
    case 4: {
      logger.method_table.method_0(logger.self, "Unexpected end of file");
      return;
    }
    case 1: {
      const _DuplicateKey = self;
      const _x$2 = _DuplicateKey._0;
      const _line$2 = _x$2.line;
      const _column$2 = _x$2.column;
      const _key = _DuplicateKey._1;
      logger.method_table.method_0(logger.self, "Duplicate key ");
      logger.method_table.method_4(logger.self, { self: _M0MPC16string6String14escape_2einner(_key, true), method_table: _M0FP052String_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      logger.method_table.method_0(logger.self, " at line ");
      logger.method_table.method_4(logger.self, { self: _line$2, method_table: _M0FP049Int_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      logger.method_table.method_0(logger.self, ", column ");
      logger.method_table.method_4(logger.self, { self: _column$2, method_table: _M0FP049Int_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      return;
    }
    case 3: {
      const _InvalidNumber = self;
      const _x$3 = _InvalidNumber._0;
      const _line$3 = _x$3.line;
      const _column$3 = _x$3.column;
      const _s = _InvalidNumber._1;
      logger.method_table.method_0(logger.self, "Invalid number ");
      logger.method_table.method_4(logger.self, { self: _s, method_table: _M0FP052String_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      logger.method_table.method_0(logger.self, " at line ");
      logger.method_table.method_4(logger.self, { self: _line$3, method_table: _M0FP049Int_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      logger.method_table.method_0(logger.self, ", column ");
      logger.method_table.method_4(logger.self, { self: _column$3, method_table: _M0FP049Int_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      return;
    }
    case 2: {
      const _InvalidIdentEscape = self;
      const _x$4 = _InvalidIdentEscape._0;
      const _line$4 = _x$4.line;
      const _column$4 = _x$4.column;
      logger.method_table.method_0(logger.self, "Invalid escape sequence in identifier at line ");
      logger.method_table.method_4(logger.self, { self: _line$4, method_table: _M0FP049Int_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      logger.method_table.method_0(logger.self, ", column ");
      logger.method_table.method_4(logger.self, { self: _column$4, method_table: _M0FP049Int_24as_24_40moonbitlang_2fcore_2fbuiltin_2eShow });
      return;
    }
    default: {
      logger.method_table.method_0(logger.self, "Depth limit exceeded, please increase the max_nesting_depth parameter");
      return;
    }
  }
}
function _M0IPC16double6DoublePC14json6ToJson8to__json(self) {
  if (self !== self) {
    const _p = "NaN";
    return new _M0DTPC14json4Json6String(_p);
  } else {
    if (self > $i64_reinterpret_f64(9218868437227405311n)) {
      const _p = "Infinity";
      return new _M0DTPC14json4Json6String(_p);
    } else {
      if (self < $i64_reinterpret_f64(18442240474082181119n)) {
        const _p = "-Infinity";
        return new _M0DTPC14json4Json6String(_p);
      } else {
        const _p = undefined;
        return new _M0DTPC14json4Json6Number(self, _p);
      }
    }
  }
}
function _M0MPC14json12ParseContext21lex__skip__whitespace(ctx) {
  const end = ctx.end_offset;
  let _tmp;
  let _tmp$2 = ctx.offset;
  _L: while (true) {
    const offset = _tmp$2;
    if (offset >= end) {
      _tmp = offset;
      break;
    }
    _L$2: {
      const _bind = ctx.input;
      const _bind$2 = _bind.str.charCodeAt(_bind.start + offset | 0);
      switch (_bind$2) {
        case 32: {
          break _L$2;
        }
        case 9: {
          break _L$2;
        }
        case 13: {
          break _L$2;
        }
        case 10: {
          break _L$2;
        }
        default: {
          _tmp = offset;
          break _L;
        }
      }
    }
    _tmp$2 = offset + 1 | 0;
    continue;
  }
  ctx.offset = _tmp;
}
function _M0FPC14json12checked__mul(a, b) {
  if (BigInt.asUintN(64, a) === BigInt.asUintN(64, 0n) || BigInt.asUintN(64, b) === BigInt.asUintN(64, 0n)) {
    return _M0FPC14json12checked__mulN6constrS2388;
  }
  if (BigInt.asUintN(64, a) === BigInt.asUintN(64, 1n)) {
    return b;
  }
  if (BigInt.asUintN(64, b) === BigInt.asUintN(64, 1n)) {
    return a;
  }
  if ($i64_clz(b) === 0 || $i64_clz(a) === 0) {
    return undefined;
  }
  if (b === 0n) {
    $panic();
  }
  const quotient = BigInt.asUintN(64, BigInt.asUintN(64, 18446744073709551615n) / BigInt.asUintN(64, b));
  return BigInt.asUintN(64, a) > BigInt.asUintN(64, quotient) ? undefined : BigInt.asUintN(64, a * b);
}
function _M0FPC14json23json__pow10__fast__path(exponent) {
  const _p = exponent & 31;
  return _p >>> 0 < _M0FPC14json12pow10__table.length ? _M0FPC14json12pow10__table[_p] : $oob();
}
function _M0MPC14json14JsonNumberScan17try__fast__double(self) {
  if (BigInt.asUintN(64, self.mantissa) === BigInt.asUintN(64, 0n)) {
    return self.negative ? -0 : 0;
  }
  if (self.many_digits || (BigInt.asIntN(64, self.exponent) < BigInt.asIntN(64, 18446744073709551594n) || (BigInt.asIntN(64, self.exponent) > BigInt.asIntN(64, 37n) || BigInt.asUintN(64, self.mantissa) > BigInt.asUintN(64, 9007199254740992n)))) {
    return _M0FPC16double14not__a__number;
  }
  let value;
  if (BigInt.asIntN(64, self.exponent) <= BigInt.asIntN(64, 22n)) {
    const value$2 = $f64_convert_i64_u(BigInt.asUintN(64, self.mantissa));
    value = BigInt.asIntN(64, self.exponent) < BigInt.asIntN(64, 0n) ? value$2 / _M0FPC14json23json__pow10__fast__path(-(Number(BigInt.asIntN(32, self.exponent)) | 0) | 0) : value$2 * _M0FPC14json23json__pow10__fast__path(Number(BigInt.asIntN(32, self.exponent)) | 0);
  } else {
    const shift = BigInt.asUintN(64, self.exponent - 22n);
    const _tmp = self.mantissa;
    const _p = Number(BigInt.asIntN(32, shift)) | 0;
    const _bind = _M0FPC14json12checked__mul(_tmp, _p >>> 0 < _M0FPC14json17int__pow10__table.length ? _M0FPC14json17int__pow10__table[_p] : $oob());
    if (_bind === undefined) {
      return _M0FPC16double14not__a__number;
    } else {
      const _Some = _bind;
      const _mantissa = _Some;
      if (BigInt.asUintN(64, _mantissa) > BigInt.asUintN(64, 9007199254740992n)) {
        return _M0FPC16double14not__a__number;
      }
      value = $f64_convert_i64_u(BigInt.asUintN(64, _mantissa)) * _M0FPC14json23json__pow10__fast__path(22);
    }
  }
  return self.negative ? -value : value;
}
function _M0MPC14json12ParseContext17lex__integer__end(ctx, start, end) {
  const _bind = ctx.input;
  const negative = _bind.str.charCodeAt(_bind.start + start | 0) === 45;
  const number_start = negative ? start + 1 | 0 : start;
  let _tmp = number_start;
  let _tmp$2 = 0n;
  while (true) {
    const i = _tmp;
    const acc = _tmp$2;
    if (i >= end) {
      const value = negative ? BigInt.asUintN(64, -acc) : acc;
      const _bind$2 = $f64_convert_i64(BigInt.asIntN(64, value));
      const _bind$3 = undefined;
      return new _M0TPC14json11LexedNumber(_bind$3, _bind$2);
    }
    const _bind$2 = ctx.input;
    const digit = BigInt.asUintN(64, BigInt(_bind$2.str.charCodeAt(_bind$2.start + i | 0) - 48 | 0));
    const _tmp$3 = BigInt.asUintN(64, 9007199254740991n - digit);
    if (10n === 0n) {
      $panic();
    }
    if (BigInt.asIntN(64, acc) > BigInt.asIntN(64, BigInt.asUintN(64, BigInt.asIntN(64, _tmp$3) / BigInt.asIntN(64, 10n)))) {
      const s = _M0MPC16string10StringView12unsafe__view(ctx.input, start, end);
      let _try_err;
      _L: {
        const _bind$3 = _M0FPC28internal7strconv13parse__double(s);
        let value;
        if (_bind$3.$tag === 1) {
          const _ok = _bind$3;
          value = _ok._0;
        } else {
          const _err = _bind$3;
          _try_err = _err._0;
          break _L;
        }
        const _bind$4 = s;
        return new _M0TPC14json11LexedNumber(_bind$4, value);
      }
      let _tmp$4;
      if (negative) {
        const _bind$3 = s;
        _tmp$4 = new _M0TPC14json11LexedNumber(_bind$3, _M0FPC16double13neg__infinity);
      } else {
        const _bind$3 = s;
        _tmp$4 = new _M0TPC14json11LexedNumber(_bind$3, _M0FPC16double8infinity);
      }
      return _tmp$4;
    }
    _tmp = i + 1 | 0;
    _tmp$2 = BigInt.asUintN(64, BigInt.asUintN(64, acc * 10n) + digit);
    continue;
  }
}
function _M0MPC14json12ParseContext18scan__json__number(ctx, start, end) {
  const _bind = ctx.input;
  const negative = _bind.str.charCodeAt(_bind.start + start | 0) === 45;
  let has_decimal = false;
  let has_exponent = false;
  let exponent_negative = false;
  let exponent_part = 0n;
  let fractional_digits = 0;
  let mantissa = 0n;
  let significant_digits = 0;
  let seen_nonzero = false;
  const _bind$2 = negative ? start + 1 | 0 : start;
  let _tmp = _bind$2;
  while (true) {
    const i = _tmp;
    if (i < end) {
      _L: {
        _L$2: {
          const _bind$3 = ctx.input;
          const _bind$4 = _bind$3.str.charCodeAt(_bind$3.start + i | 0);
          if (_bind$4 >= 48 && _bind$4 <= 57) {
            const digit = _bind$4 - 48 | 0;
            if (has_exponent) {
              if (BigInt.asIntN(64, exponent_part) < BigInt.asIntN(64, 100000n)) {
                const next_exponent = BigInt.asUintN(64, BigInt.asUintN(64, exponent_part * 10n) + BigInt.asUintN(64, BigInt(digit)));
                exponent_part = BigInt.asIntN(64, next_exponent) > BigInt.asIntN(64, 100000n) ? 100000n : next_exponent;
              }
            } else {
              if (has_decimal) {
                fractional_digits = fractional_digits + 1 | 0;
              }
              if (digit !== 0 || seen_nonzero) {
                seen_nonzero = true;
                significant_digits = significant_digits + 1 | 0;
                if (significant_digits <= 19) {
                  mantissa = BigInt.asUintN(64, BigInt.asUintN(64, mantissa * 10n) + BigInt.asUintN(64, BigInt(digit >>> 0)));
                }
              }
            }
          } else {
            if (_bind$4 === 46) {
              has_decimal = true;
            } else {
              if (_bind$4 === 101) {
                break _L$2;
              } else {
                if (_bind$4 === 69) {
                  break _L$2;
                }
              }
            }
          }
          break _L;
        }
        has_exponent = true;
        if ((i + 1 | 0) < end) {
          const _bind$3 = ctx.input;
          const next = _bind$3.str.charCodeAt(_bind$3.start + (i + 1 | 0) | 0);
          if (next === 45) {
            exponent_negative = true;
          }
        }
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  const exponent_part$2 = exponent_negative ? BigInt.asUintN(64, -exponent_part) : exponent_part;
  return new _M0TPC14json14JsonNumberScan(negative, !has_decimal && !has_exponent, mantissa, BigInt.asUintN(64, exponent_part$2 - BigInt.asUintN(64, BigInt(fractional_digits))), significant_digits > 19);
}
function _M0MPC14json12ParseContext18lex__number__value(ctx, start, end) {
  const scan = _M0MPC14json12ParseContext18scan__json__number(ctx, start, end);
  if (scan.is_integer) {
    if (!scan.many_digits && (BigInt.asUintN(64, scan.exponent) === BigInt.asUintN(64, 0n) && BigInt.asUintN(64, scan.mantissa) <= BigInt.asUintN(64, 9007199254740991n))) {
      const v = $f64_convert_i64(BigInt.asIntN(64, scan.mantissa));
      const value = scan.negative ? -v : v;
      const _bind = undefined;
      return new _M0TPC14json11LexedNumber(_bind, value);
    }
    return _M0MPC14json12ParseContext17lex__integer__end(ctx, start, end);
  }
  const fast = _M0MPC14json14JsonNumberScan17try__fast__double(scan);
  if (!(fast !== fast)) {
    const _bind = undefined;
    return new _M0TPC14json11LexedNumber(_bind, fast);
  }
  if (!scan.many_digits) {
    const fast$2 = _M0FPC28internal7strconv20try__eisel__lemire64(scan.mantissa, scan.exponent, scan.negative);
    if (!(fast$2 !== fast$2)) {
      const _bind = undefined;
      return new _M0TPC14json11LexedNumber(_bind, fast$2);
    }
  }
  const s = _M0MPC16string10StringView12unsafe__view(ctx.input, start, end);
  let _try_err;
  _L: {
    const _bind = _M0FPC28internal7strconv13parse__double(s);
    let d;
    if (_bind.$tag === 1) {
      const _ok = _bind;
      d = _ok._0;
    } else {
      const _err = _bind;
      _try_err = _err._0;
      break _L;
    }
    const _bind$2 = undefined;
    return new _M0TPC14json11LexedNumber(_bind$2, d);
  }
  if (scan.negative) {
    const _bind = s;
    return new _M0TPC14json11LexedNumber(_bind, _M0FPC16double13neg__infinity);
  } else {
    const _bind = s;
    return new _M0TPC14json11LexedNumber(_bind, _M0FPC16double8infinity);
  }
}
function _M0MPC14json12ParseContext16lex__number__end(ctx, start, end) {
  const number = _M0MPC14json12ParseContext18lex__number__value(ctx, start, end);
  if (ctx.preserve_number_repr) {
    const _bind = number.value;
    const _bind$2 = _M0MPC16string10StringView12unsafe__view(ctx.input, start, end);
    return new _M0TPC14json11LexedNumber(_bind$2, _bind);
  } else {
    return number;
  }
}
function _M0MPC14json12ParseContext20reject__char_2einnerGcE(ctx, blame) {
  if (ctx.offset < ctx.end_offset) {
    const _tmp = ctx.offset;
    const _bind = _M0MPC16string10StringView9get__char(ctx.input, ctx.offset);
    let _tmp$2;
    if (_bind === -1) {
      _tmp$2 = 1;
    } else {
      const _Some = _bind;
      const _c = _Some;
      const _p = _c;
      _tmp$2 = _p <= 65535 ? 1 : 2;
    }
    ctx.offset = _tmp + _tmp$2 | 0;
    return _M0MPC14json12ParseContext21invalid__char_2einnerGcE(ctx, blame - ctx.offset | 0);
  } else {
    return new _M0DTPC16result6ResultGcRPC14json10ParseErrorE3Err(_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__);
  }
}
function _M0MPC14json12ParseContext20reject__char_2einnerGiE(ctx, blame) {
  if (ctx.offset < ctx.end_offset) {
    const _tmp = ctx.offset;
    const _bind = _M0MPC16string10StringView9get__char(ctx.input, ctx.offset);
    let _tmp$2;
    if (_bind === -1) {
      _tmp$2 = 1;
    } else {
      const _Some = _bind;
      const _c = _Some;
      const _p = _c;
      _tmp$2 = _p <= 65535 ? 1 : 2;
    }
    ctx.offset = _tmp + _tmp$2 | 0;
    return _M0MPC14json12ParseContext21invalid__char_2einnerGiE(ctx, blame - ctx.offset | 0);
  } else {
    return new _M0DTPC16result6ResultGiRPC14json10ParseErrorE3Err(_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__);
  }
}
function _M0MPC14json12ParseContext20reject__char_2einnerGuE(ctx, blame) {
  if (ctx.offset < ctx.end_offset) {
    const _tmp = ctx.offset;
    const _bind = _M0MPC16string10StringView9get__char(ctx.input, ctx.offset);
    let _tmp$2;
    if (_bind === -1) {
      _tmp$2 = 1;
    } else {
      const _Some = _bind;
      const _c = _Some;
      const _p = _c;
      _tmp$2 = _p <= 65535 ? 1 : 2;
    }
    ctx.offset = _tmp + _tmp$2 | 0;
    return _M0MPC14json12ParseContext21invalid__char_2einnerGuE(ctx, blame - ctx.offset | 0);
  } else {
    return new _M0DTPC16result6ResultGuRPC14json10ParseErrorE3Err(_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__);
  }
}
function _M0MPC14json12ParseContext12reject__charGcE(ctx, blame$46$opt) {
  let blame;
  if (blame$46$opt === undefined) {
    blame = ctx.offset;
  } else {
    const _Some = blame$46$opt;
    blame = _Some;
  }
  return _M0MPC14json12ParseContext20reject__char_2einnerGcE(ctx, blame);
}
function _M0MPC14json12ParseContext12reject__charGiE(ctx, blame$46$opt) {
  let blame;
  if (blame$46$opt === undefined) {
    blame = ctx.offset;
  } else {
    const _Some = blame$46$opt;
    blame = _Some;
  }
  return _M0MPC14json12ParseContext20reject__char_2einnerGiE(ctx, blame);
}
function _M0MPC14json12ParseContext16lex__hex__digits(ctx, n) {
  let _tmp;
  let _tmp$2 = 0;
  let _tmp$3 = 0;
  while (true) {
    const _ = _tmp$2;
    const r = _tmp$3;
    if (_ < n) {
      if (ctx.offset < ctx.end_offset) {
        const _bind = ctx.input;
        const unit = _bind.str.charCodeAt(_bind.start + ctx.offset | 0);
        let d;
        if (unit >= 48 && unit <= 57) {
          d = unit - 48 | 0;
        } else {
          if (unit >= 65 && unit <= 70) {
            d = (unit - 65 | 0) + 10 | 0;
          } else {
            if (unit >= 97 && unit <= 102) {
              d = (unit - 97 | 0) + 10 | 0;
            } else {
              const _bind$2 = _M0MPC14json12ParseContext12reject__charGiE(ctx, undefined);
              if (_bind$2.$tag === 1) {
                const _ok = _bind$2;
                d = _ok._0;
              } else {
                return _bind$2;
              }
            }
          }
        }
        ctx.offset = ctx.offset + 1 | 0;
        _tmp$2 = _ + 1 | 0;
        _tmp$3 = r << 4 | d;
        continue;
      } else {
        return new _M0DTPC16result6ResultGiRPC14json10ParseErrorE3Err(_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__);
      }
    } else {
      _tmp = r;
      break;
    }
  }
  return new _M0DTPC16result6ResultGiRPC14json10ParseErrorE2Ok(_tmp);
}
function _M0MPC14json12ParseContext19unpaired__surrogateGcE(ctx, escape_start) {
  return _M0MPC14json12ParseContext21invalid__char_2einnerGcE(ctx, escape_start - ctx.offset | 0);
}
function _M0MPC14json12ParseContext20lex__unicode__escape(ctx) {
  const escape_start = ctx.offset - 2 | 0;
  const _bind = _M0MPC14json12ParseContext16lex__hex__digits(ctx, 4);
  let first;
  if (_bind.$tag === 1) {
    const _ok = _bind;
    first = _ok._0;
  } else {
    return _bind;
  }
  if (first >= 55296 && first <= 56319) {
    _L: {
      const _bind$2 = _M0MPC16string10StringView3get(ctx.input, ctx.offset);
      if (_bind$2 === -1) {
        break _L;
      } else {
        const _Some = _bind$2;
        const _x = _Some;
        if (_x === 92) {
          const _scanner_data_447 = ctx.input;
          const _scanner_data_start_448 = _scanner_data_447.start;
          const _scan_cursor_453 = ctx.offset;
          if (_scan_cursor_453 >>> 0 > (_scanner_data_447.end - _scanner_data_447.start | 0) >>> 0) {
            $panic("lexscan: cursor is out of range");
          }
          let _cursor_444 = _scanner_data_start_448 + _scan_cursor_453 | 0;
          const _input_end_446 = _scanner_data_start_448 + (_scanner_data_447.end - _scanner_data_447.start | 0) | 0;
          const _start_445 = _cursor_444;
          let _accept_state_449 = -1;
          let _match_end_450 = -1;
          let _labelled_block_result;
          _L$2: {
            if (_cursor_444 < _input_end_446) {
              const _next_char_452 = _scanner_data_447.str.charCodeAt(_cursor_444);
              _cursor_444 = _cursor_444 + 1 | 0;
              if (_next_char_452 < 93) {
                if (_next_char_452 < 92) {
                  _labelled_block_result = undefined;
                  break _L$2;
                } else {
                  if (_cursor_444 < _input_end_446) {
                    if (_scanner_data_447.str.charCodeAt(_cursor_444) === 117) {
                      _cursor_444 = _cursor_444 + 1 | 0;
                      _accept_state_449 = 1;
                      _match_end_450 = _cursor_444;
                      _labelled_block_result = undefined;
                      break _L$2;
                    } else {
                      _labelled_block_result = undefined;
                      break _L$2;
                    }
                  } else {
                    _labelled_block_result = undefined;
                    break _L$2;
                  }
                }
              } else {
                if (_next_char_452 > 56319) {
                  if (_next_char_452 < 57344) {
                    _accept_state_449 = 0;
                    _match_end_450 = _cursor_444;
                    _labelled_block_result = undefined;
                    break _L$2;
                  } else {
                    _labelled_block_result = undefined;
                    break _L$2;
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              }
            } else {
              _labelled_block_result = undefined;
              break _L$2;
            }
          }
          const _bind$3 = _accept_state_449;
          switch (_bind$3) {
            case 1: {
              const _p = _match_end_450 - _scanner_data_start_448 | 0;
              ctx.offset = _p;
              break;
            }
            case 0: {
              $panic("lexscan: cursor is inside a surrogate pair");
              break;
            }
            default: {
              const _p$2 = _start_445 - _scanner_data_start_448 | 0;
              ctx.offset = _p$2;
              ctx.offset = ctx.offset + 1 | 0;
              const _bind$4 = _M0MPC14json12ParseContext20reject__char_2einnerGuE(ctx, escape_start);
              if (_bind$4.$tag === 1) {
                const _ok = _bind$4;
                _ok._0;
              } else {
                return _bind$4;
              }
            }
          }
          const _bind$5 = _M0MPC14json12ParseContext16lex__hex__digits(ctx, 4);
          let second;
          if (_bind$5.$tag === 1) {
            const _ok = _bind$5;
            second = _ok._0;
          } else {
            return _bind$5;
          }
          return second >= 56320 && second <= 57343 ? new _M0DTPC16result6ResultGcRPC14json10ParseErrorE2Ok(((first << 10) + second | 0) - 56613888 | 0) : _M0MPC14json12ParseContext19unpaired__surrogateGcE(ctx, escape_start);
        } else {
          break _L;
        }
      }
    }
    return _M0MPC14json12ParseContext20reject__char_2einnerGcE(ctx, escape_start);
  } else {
    return first >= 56320 && first <= 57343 ? _M0MPC14json12ParseContext19unpaired__surrogateGcE(ctx, escape_start) : new _M0DTPC16result6ResultGcRPC14json10ParseErrorE2Ok(first);
  }
}
function _M0MPC14json12ParseContext11lex__escape(ctx) {
  const i = ctx.offset;
  if (i < ctx.end_offset) {
    const _bind = ctx.input;
    const escape = _bind.str.charCodeAt(_bind.start + i | 0);
    ctx.offset = i + 1 | 0;
    _L: {
      switch (escape) {
        case 98: {
          return new _M0DTPC16result6ResultGcRPC14json10ParseErrorE2Ok(8);
        }
        case 102: {
          return new _M0DTPC16result6ResultGcRPC14json10ParseErrorE2Ok(12);
        }
        case 110: {
          return new _M0DTPC16result6ResultGcRPC14json10ParseErrorE2Ok(10);
        }
        case 114: {
          return new _M0DTPC16result6ResultGcRPC14json10ParseErrorE2Ok(13);
        }
        case 116: {
          return new _M0DTPC16result6ResultGcRPC14json10ParseErrorE2Ok(9);
        }
        case 34: {
          break _L;
        }
        case 92: {
          break _L;
        }
        case 47: {
          break _L;
        }
        case 117: {
          return _M0MPC14json12ParseContext20lex__unicode__escape(ctx);
        }
        default: {
          ctx.offset = i;
          return _M0MPC14json12ParseContext12reject__charGcE(ctx, undefined);
        }
      }
    }
    return new _M0DTPC16result6ResultGcRPC14json10ParseErrorE2Ok(escape);
  } else {
    return new _M0DTPC16result6ResultGcRPC14json10ParseErrorE3Err(_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__);
  }
}
function _M0MPC14json12ParseContext17lex__string__slow(ctx, run_start) {
  const end = ctx.end_offset;
  const _p = end - run_start | 0;
  const buf = _M0MPB13StringBuilder21StringBuilder_2einner(_p < 32 ? _p : 32);
  const _p$2 = ctx.input;
  const base = _p$2.start;
  const _p$3 = ctx.input;
  const input = _p$3.str;
  let _tmp = ctx.offset;
  let _tmp$2 = run_start;
  let _tmp$3 = 0;
  while (true) {
    const i = _tmp;
    const start = _tmp$2;
    if (i < end) {
      const unit = input.charCodeAt(base + i | 0);
      if (unit <= 92) {
        if (unit < 32) {
          ctx.offset = i + 1 | 0;
          const _bind = _M0MPC14json12ParseContext21invalid__char_2einnerGuE(ctx, -1);
          if (_bind.$tag === 1) {
            const _ok = _bind;
            _ok._0;
          } else {
            return _bind;
          }
        }
        if (unit === 34 || unit === 92) {
          if (start < i) {
            _M0IPB13StringBuilderPB6Logger11write__view(buf, new _M0TPC16string10StringView(input, base + start | 0, base + i | 0));
          }
          if (unit === 34) {
            ctx.offset = i + 1 | 0;
            break;
          }
          ctx.offset = i + 1 | 0;
          const _bind = _M0MPC14json12ParseContext11lex__escape(ctx);
          let _tmp$4;
          if (_bind.$tag === 1) {
            const _ok = _bind;
            _tmp$4 = _ok._0;
          } else {
            return _bind;
          }
          _M0IPB13StringBuilderPB6Logger11write__char(buf, _tmp$4);
          _tmp = ctx.offset;
          _tmp$2 = ctx.offset;
          _tmp$3 = ctx.offset + 32 | 0;
          continue;
        }
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      return new _M0DTPC16result6ResultGsRPC14json10ParseErrorE3Err(_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__);
    }
  }
  return new _M0DTPC16result6ResultGsRPC14json10ParseErrorE2Ok(buf.val);
}
function _M0MPC14json12ParseContext11lex__string(ctx) {
  const string_start = ctx.offset;
  const end = ctx.end_offset;
  let _tmp = string_start;
  while (true) {
    const i = _tmp;
    if (i < end) {
      const _bind = ctx.input;
      const c = _bind.str.charCodeAt(_bind.start + i | 0);
      if (c === 34) {
        ctx.offset = i + 1 | 0;
        const _p = ctx.input;
        const base = _p.start;
        const _p$2 = ctx.input;
        return new _M0DTPC16result6ResultGsRPC14json10ParseErrorE2Ok(_p$2.str.substring(base + string_start | 0, base + i | 0));
      } else {
        if (c === 92) {
          ctx.offset = i;
          const _bind$2 = _M0MPC14json12ParseContext17lex__string__slow(ctx, string_start);
          let _tmp$2;
          if (_bind$2.$tag === 1) {
            const _ok = _bind$2;
            _tmp$2 = _ok._0;
          } else {
            return _bind$2;
          }
          return new _M0DTPC16result6ResultGsRPC14json10ParseErrorE2Ok(_tmp$2);
        } else {
          if (c < 32) {
            ctx.offset = i + 1 | 0;
            const _bind$2 = _M0MPC14json12ParseContext21invalid__char_2einnerGuE(ctx, -1);
            if (_bind$2.$tag === 1) {
              const _ok = _bind$2;
              _ok._0;
            } else {
              return _bind$2;
            }
          }
        }
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return new _M0DTPC16result6ResultGsRPC14json10ParseErrorE3Err(_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__);
}
function _M0MPC14json12ParseContext16unexpected__charGORPC14json4JsonE(ctx) {
  if (ctx.offset < ctx.end_offset) {
    return _M0MPC14json12ParseContext21invalid__char_2einnerGORPC14json4JsonE(ctx, 0);
  } else {
    return new _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE3Err(_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__);
  }
}
function _M0MPC14json12ParseContext16unexpected__charGsE(ctx) {
  if (ctx.offset < ctx.end_offset) {
    return _M0MPC14json12ParseContext21invalid__char_2einnerGsE(ctx, 0);
  } else {
    return new _M0DTPC16result6ResultGsRPC14json10ParseErrorE3Err(_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__);
  }
}
function _M0MPC14json12ParseContext16unexpected__charGuE(ctx) {
  if (ctx.offset < ctx.end_offset) {
    return _M0MPC14json12ParseContext21invalid__char_2einnerGuE(ctx, 0);
  } else {
    return new _M0DTPC16result6ResultGuRPC14json10ParseErrorE3Err(_M0DTPC15error5Error51moonbitlang_2fcore_2fjson_2eParseError_2eInvalidEof__);
  }
}
function _M0MPC14json12ParseContext17unexpected__tokenGORPC14json4JsonE(ctx) {
  _M0MPC14json12ParseContext21lex__skip__whitespace(ctx);
  return _M0MPC14json12ParseContext16unexpected__charGORPC14json4JsonE(ctx);
}
function _M0MPC14json12ParseContext17unexpected__tokenGsE(ctx) {
  _M0MPC14json12ParseContext21lex__skip__whitespace(ctx);
  return _M0MPC14json12ParseContext16unexpected__charGsE(ctx);
}
function _M0MPC14json12ParseContext17unexpected__tokenGuE(ctx) {
  _M0MPC14json12ParseContext21lex__skip__whitespace(ctx);
  return _M0MPC14json12ParseContext16unexpected__charGuE(ctx);
}
function _M0MPC14json12ParseContext10lex__value(ctx) {
  const _scanner_data_266 = ctx.input;
  const _scanner_data_start_267 = _scanner_data_266.start;
  const _scan_cursor_301 = ctx.offset;
  if (_scan_cursor_301 >>> 0 > (_scanner_data_266.end - _scanner_data_266.start | 0) >>> 0) {
    $panic("lexscan: cursor is out of range");
  }
  let _cursor_263 = _scanner_data_start_267 + _scan_cursor_301 | 0;
  const _input_end_265 = _scanner_data_start_267 + (_scanner_data_266.end - _scanner_data_266.start | 0) | 0;
  const _start_264 = _cursor_263;
  let _accept_state_268 = -1;
  let _match_end_269 = -1;
  let _match_tag_saver_0_270 = -1;
  let _tag_0_283 = -1;
  let _labelled_block_result;
  _L: {
    let _labelled_block_result$2;
    _L$2: {
      let _labelled_block_result$3;
      _L$3: {
        let _labelled_block_result$4;
        _L$4: {
          let _labelled_block_result$5;
          _L$5: {
            let _labelled_block_result$6;
            _L$6: {
              let _labelled_block_result$7;
              _L$7: {
                let _labelled_block_result$8;
                _L$8: {
                  let _labelled_block_result$9;
                  _L$9: {
                    let _labelled_block_result$10;
                    _L$10: {
                      let _labelled_block_result$11;
                      _L$11: {
                        let _labelled_block_result$12;
                        _L$12: {
                          _tag_0_283 = _cursor_263;
                          if (_cursor_263 < _input_end_265) {
                            let _labelled_block_result$13;
                            _L$13: {
                              const _next_char_287 = _scanner_data_266.str.charCodeAt(_cursor_263);
                              _cursor_263 = _cursor_263 + 1 | 0;
                              if (_next_char_287 < 58) {
                                if (_next_char_287 < 33) {
                                  if (_next_char_287 < 13) {
                                    if (_next_char_287 >= 9 && _next_char_287 <= 10) {
                                      _labelled_block_result$13 = undefined;
                                      break _L$13;
                                    } else {
                                      _labelled_block_result = undefined;
                                      break _L;
                                    }
                                  } else {
                                    if (_next_char_287 > 13) {
                                      if (_next_char_287 < 32) {
                                        _labelled_block_result = undefined;
                                        break _L;
                                      } else {
                                        _labelled_block_result$13 = undefined;
                                        break _L$13;
                                      }
                                    } else {
                                      _labelled_block_result$13 = undefined;
                                      break _L$13;
                                    }
                                  }
                                } else {
                                  if (_next_char_287 > 33) {
                                    if (_next_char_287 < 46) {
                                      if (_next_char_287 < 35) {
                                        _labelled_block_result$10 = undefined;
                                        break _L$10;
                                      } else {
                                        if (_next_char_287 > 44) {
                                          _labelled_block_result$12 = undefined;
                                          break _L$12;
                                        } else {
                                          _labelled_block_result = undefined;
                                          break _L;
                                        }
                                      }
                                    } else {
                                      if (_next_char_287 > 47) {
                                        if (_next_char_287 < 49) {
                                          _labelled_block_result$9 = undefined;
                                          break _L$9;
                                        } else {
                                          _labelled_block_result$11 = undefined;
                                          break _L$11;
                                        }
                                      } else {
                                        _labelled_block_result = undefined;
                                        break _L;
                                      }
                                    }
                                  } else {
                                    _labelled_block_result = undefined;
                                    break _L;
                                  }
                                }
                              } else {
                                if (_next_char_287 > 90) {
                                  if (_next_char_287 < 116) {
                                    if (_next_char_287 < 103) {
                                      if (_next_char_287 < 92) {
                                        _labelled_block_result$3 = undefined;
                                        break _L$3;
                                      } else {
                                        if (_next_char_287 > 101) {
                                          _labelled_block_result$2 = undefined;
                                          break _L$2;
                                        } else {
                                          _labelled_block_result = undefined;
                                          break _L;
                                        }
                                      }
                                    } else {
                                      if (_next_char_287 > 109) {
                                        if (_next_char_287 < 111) {
                                          _labelled_block_result$4 = undefined;
                                          break _L$4;
                                        } else {
                                          _labelled_block_result = undefined;
                                          break _L;
                                        }
                                      } else {
                                        _labelled_block_result = undefined;
                                        break _L;
                                      }
                                    }
                                  } else {
                                    if (_next_char_287 > 116) {
                                      if (_next_char_287 < 124) {
                                        if (_next_char_287 < 123) {
                                          _labelled_block_result = undefined;
                                          break _L;
                                        } else {
                                          _labelled_block_result$3 = undefined;
                                          break _L$3;
                                        }
                                      } else {
                                        if (_next_char_287 > 56319) {
                                          if (_next_char_287 < 57344) {
                                            _accept_state_268 = 0;
                                            _match_end_269 = _cursor_263;
                                            _labelled_block_result = undefined;
                                            break _L;
                                          } else {
                                            _labelled_block_result = undefined;
                                            break _L;
                                          }
                                        } else {
                                          _labelled_block_result = undefined;
                                          break _L;
                                        }
                                      }
                                    } else {
                                      _labelled_block_result$7 = undefined;
                                      break _L$7;
                                    }
                                  }
                                } else {
                                  _labelled_block_result = undefined;
                                  break _L;
                                }
                              }
                            }
                            while (true) {
                              _tag_0_283 = _cursor_263;
                              if (_cursor_263 < _input_end_265) {
                                let _labelled_block_result$14;
                                _L$14: {
                                  const _next_char_285 = _scanner_data_266.str.charCodeAt(_cursor_263);
                                  _cursor_263 = _cursor_263 + 1 | 0;
                                  if (_next_char_285 < 49) {
                                    if (_next_char_285 < 33) {
                                      if (_next_char_285 < 13) {
                                        if (_next_char_285 >= 9 && _next_char_285 <= 10) {
                                          _labelled_block_result$14 = undefined;
                                          break _L$14;
                                        } else {
                                          _labelled_block_result = undefined;
                                          break _L;
                                        }
                                      } else {
                                        if (_next_char_285 > 13) {
                                          if (_next_char_285 < 32) {
                                            _labelled_block_result = undefined;
                                            break _L;
                                          } else {
                                            _labelled_block_result$14 = undefined;
                                            break _L$14;
                                          }
                                        } else {
                                          _labelled_block_result$14 = undefined;
                                          break _L$14;
                                        }
                                      }
                                    } else {
                                      if (_next_char_285 > 33) {
                                        if (_next_char_285 < 45) {
                                          if (_next_char_285 < 35) {
                                            _labelled_block_result$10 = undefined;
                                            break _L$10;
                                          } else {
                                            _labelled_block_result = undefined;
                                            break _L;
                                          }
                                        } else {
                                          if (_next_char_285 > 45) {
                                            if (_next_char_285 < 48) {
                                              _labelled_block_result = undefined;
                                              break _L;
                                            } else {
                                              _labelled_block_result$9 = undefined;
                                              break _L$9;
                                            }
                                          } else {
                                            _labelled_block_result$12 = undefined;
                                            break _L$12;
                                          }
                                        }
                                      } else {
                                        _labelled_block_result = undefined;
                                        break _L;
                                      }
                                    }
                                  } else {
                                    if (_next_char_285 > 57) {
                                      if (_next_char_285 < 110) {
                                        if (_next_char_285 < 92) {
                                          if (_next_char_285 < 91) {
                                            _labelled_block_result = undefined;
                                            break _L;
                                          } else {
                                            _labelled_block_result$3 = undefined;
                                            break _L$3;
                                          }
                                        } else {
                                          if (_next_char_285 > 101) {
                                            if (_next_char_285 < 103) {
                                              _labelled_block_result$2 = undefined;
                                              break _L$2;
                                            } else {
                                              _labelled_block_result = undefined;
                                              break _L;
                                            }
                                          } else {
                                            _labelled_block_result = undefined;
                                            break _L;
                                          }
                                        }
                                      } else {
                                        if (_next_char_285 > 110) {
                                          if (_next_char_285 < 117) {
                                            if (_next_char_285 < 116) {
                                              _labelled_block_result = undefined;
                                              break _L;
                                            } else {
                                              _labelled_block_result$7 = undefined;
                                              break _L$7;
                                            }
                                          } else {
                                            if (_next_char_285 > 122) {
                                              if (_next_char_285 < 124) {
                                                _labelled_block_result$3 = undefined;
                                                break _L$3;
                                              } else {
                                                _labelled_block_result = undefined;
                                                break _L;
                                              }
                                            } else {
                                              _labelled_block_result = undefined;
                                              break _L;
                                            }
                                          }
                                        } else {
                                          _labelled_block_result$4 = undefined;
                                          break _L$4;
                                        }
                                      }
                                    } else {
                                      _labelled_block_result$11 = undefined;
                                      break _L$11;
                                    }
                                  }
                                }
                                continue;
                              } else {
                                _labelled_block_result = undefined;
                                break _L;
                              }
                            }
                          } else {
                            _labelled_block_result = undefined;
                            break _L;
                          }
                        }
                        _accept_state_268 = 1;
                        _match_end_269 = _cursor_263;
                        if (_cursor_263 < _input_end_265) {
                          const _next_char_289 = _scanner_data_266.str.charCodeAt(_cursor_263);
                          _cursor_263 = _cursor_263 + 1 | 0;
                          if (_next_char_289 < 49) {
                            if (_next_char_289 < 48) {
                              _labelled_block_result = undefined;
                              break _L;
                            } else {
                              _labelled_block_result$9 = undefined;
                              break _L$9;
                            }
                          } else {
                            if (_next_char_289 > 57) {
                              _labelled_block_result = undefined;
                              break _L;
                            } else {
                              _labelled_block_result$11 = undefined;
                              break _L$11;
                            }
                          }
                        } else {
                          _labelled_block_result = undefined;
                          break _L;
                        }
                      }
                      while (true) {
                        _match_tag_saver_0_270 = _tag_0_283;
                        _accept_state_268 = 2;
                        _match_end_269 = _cursor_263;
                        if (_cursor_263 < _input_end_265) {
                          const _next_char_291 = _scanner_data_266.str.charCodeAt(_cursor_263);
                          _cursor_263 = _cursor_263 + 1 | 0;
                          if (_next_char_291 < 58) {
                            if (_next_char_291 < 47) {
                              if (_next_char_291 < 46) {
                                _labelled_block_result = undefined;
                                break _L;
                              } else {
                                _labelled_block_result$8 = undefined;
                                break _L$8;
                              }
                            } else {
                              if (_next_char_291 > 47) {
                                continue;
                              } else {
                                _labelled_block_result = undefined;
                                break _L;
                              }
                            }
                          } else {
                            if (_next_char_291 > 68) {
                              if (_next_char_291 < 101) {
                                if (_next_char_291 < 70) {
                                  _labelled_block_result$6 = undefined;
                                  break _L$6;
                                } else {
                                  _labelled_block_result = undefined;
                                  break _L;
                                }
                              } else {
                                if (_next_char_291 > 101) {
                                  _labelled_block_result = undefined;
                                  break _L;
                                } else {
                                  _labelled_block_result$6 = undefined;
                                  break _L$6;
                                }
                              }
                            } else {
                              _labelled_block_result = undefined;
                              break _L;
                            }
                          }
                        } else {
                          _labelled_block_result = undefined;
                          break _L;
                        }
                      }
                    }
                    _accept_state_268 = 3;
                    _match_end_269 = _cursor_263;
                    _labelled_block_result = undefined;
                    break _L;
                  }
                  _match_tag_saver_0_270 = _tag_0_283;
                  _accept_state_268 = 2;
                  _match_end_269 = _cursor_263;
                  if (_cursor_263 < _input_end_265) {
                    const _next_char_292 = _scanner_data_266.str.charCodeAt(_cursor_263);
                    _cursor_263 = _cursor_263 + 1 | 0;
                    if (_next_char_292 < 69) {
                      if (_next_char_292 === 46) {
                        _labelled_block_result$8 = undefined;
                        break _L$8;
                      } else {
                        _labelled_block_result = undefined;
                        break _L;
                      }
                    } else {
                      if (_next_char_292 > 69) {
                        if (_next_char_292 === 101) {
                          _labelled_block_result$6 = undefined;
                          break _L$6;
                        } else {
                          _labelled_block_result = undefined;
                          break _L;
                        }
                      } else {
                        _labelled_block_result$6 = undefined;
                        break _L$6;
                      }
                    }
                  } else {
                    _labelled_block_result = undefined;
                    break _L;
                  }
                }
                _accept_state_268 = 4;
                _match_end_269 = _cursor_263;
                if (_cursor_263 < _input_end_265) {
                  const _next_char_295 = _scanner_data_266.str.charCodeAt(_cursor_263);
                  _cursor_263 = _cursor_263 + 1 | 0;
                  if (_next_char_295 >= 48 && _next_char_295 <= 57) {
                    while (true) {
                      _match_tag_saver_0_270 = _tag_0_283;
                      _accept_state_268 = 2;
                      _match_end_269 = _cursor_263;
                      if (_cursor_263 < _input_end_265) {
                        const _next_char_294 = _scanner_data_266.str.charCodeAt(_cursor_263);
                        _cursor_263 = _cursor_263 + 1 | 0;
                        if (_next_char_294 < 69) {
                          if (_next_char_294 >= 48 && _next_char_294 <= 57) {
                            continue;
                          } else {
                            _labelled_block_result = undefined;
                            break _L;
                          }
                        } else {
                          if (_next_char_294 > 69) {
                            if (_next_char_294 === 101) {
                              _labelled_block_result$6 = undefined;
                              break _L$6;
                            } else {
                              _labelled_block_result = undefined;
                              break _L;
                            }
                          } else {
                            _labelled_block_result$6 = undefined;
                            break _L$6;
                          }
                        }
                      } else {
                        _labelled_block_result = undefined;
                        break _L;
                      }
                    }
                  } else {
                    _labelled_block_result = undefined;
                    break _L;
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L;
                }
              }
              _accept_state_268 = 5;
              _match_end_269 = _cursor_263;
              if (_cursor_263 < _input_end_265) {
                if (_scanner_data_266.str.charCodeAt(_cursor_263) === 114) {
                  _cursor_263 = _cursor_263 + 1 | 0;
                  _accept_state_268 = 5;
                  _match_end_269 = _cursor_263;
                  if (_cursor_263 < _input_end_265) {
                    if (_scanner_data_266.str.charCodeAt(_cursor_263) === 117) {
                      _cursor_263 = _cursor_263 + 1 | 0;
                      _accept_state_268 = 5;
                      _match_end_269 = _cursor_263;
                      if (_cursor_263 < _input_end_265) {
                        if (_scanner_data_266.str.charCodeAt(_cursor_263) === 101) {
                          _cursor_263 = _cursor_263 + 1 | 0;
                          _accept_state_268 = 6;
                          _match_end_269 = _cursor_263;
                          _labelled_block_result = undefined;
                          break _L;
                        } else {
                          _labelled_block_result = undefined;
                          break _L;
                        }
                      } else {
                        _labelled_block_result = undefined;
                        break _L;
                      }
                    } else {
                      _labelled_block_result = undefined;
                      break _L;
                    }
                  } else {
                    _labelled_block_result = undefined;
                    break _L;
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L;
                }
              } else {
                _labelled_block_result = undefined;
                break _L;
              }
            }
            _accept_state_268 = 7;
            _match_end_269 = _cursor_263;
            if (_cursor_263 < _input_end_265) {
              let _labelled_block_result$7;
              _L$7: {
                const _next_char_297 = _scanner_data_266.str.charCodeAt(_cursor_263);
                _cursor_263 = _cursor_263 + 1 | 0;
                if (_next_char_297 < 45) {
                  if (_next_char_297 === 43) {
                    _labelled_block_result$7 = undefined;
                    break _L$7;
                  } else {
                    _labelled_block_result = undefined;
                    break _L;
                  }
                } else {
                  if (_next_char_297 > 45) {
                    if (_next_char_297 >= 48 && _next_char_297 <= 57) {
                      _labelled_block_result$5 = undefined;
                      break _L$5;
                    } else {
                      _labelled_block_result = undefined;
                      break _L;
                    }
                  } else {
                    _labelled_block_result$7 = undefined;
                    break _L$7;
                  }
                }
              }
              _accept_state_268 = 7;
              _match_end_269 = _cursor_263;
              if (_cursor_263 < _input_end_265) {
                const _next_char_296 = _scanner_data_266.str.charCodeAt(_cursor_263);
                _cursor_263 = _cursor_263 + 1 | 0;
                if (_next_char_296 >= 48 && _next_char_296 <= 57) {
                  _labelled_block_result$5 = undefined;
                  break _L$5;
                } else {
                  _labelled_block_result = undefined;
                  break _L;
                }
              } else {
                _labelled_block_result = undefined;
                break _L;
              }
            } else {
              _labelled_block_result = undefined;
              break _L;
            }
          }
          while (true) {
            _match_tag_saver_0_270 = _tag_0_283;
            _accept_state_268 = 2;
            _match_end_269 = _cursor_263;
            if (_cursor_263 < _input_end_265) {
              const _next_char_300 = _scanner_data_266.str.charCodeAt(_cursor_263);
              _cursor_263 = _cursor_263 + 1 | 0;
              if (_next_char_300 >= 48 && _next_char_300 <= 57) {
                continue;
              } else {
                _labelled_block_result = undefined;
                break _L;
              }
            } else {
              _labelled_block_result = undefined;
              break _L;
            }
          }
        }
        _accept_state_268 = 5;
        _match_end_269 = _cursor_263;
        if (_cursor_263 < _input_end_265) {
          if (_scanner_data_266.str.charCodeAt(_cursor_263) === 117) {
            _cursor_263 = _cursor_263 + 1 | 0;
            _accept_state_268 = 5;
            _match_end_269 = _cursor_263;
            if (_cursor_263 < _input_end_265) {
              if (_scanner_data_266.str.charCodeAt(_cursor_263) === 108) {
                _cursor_263 = _cursor_263 + 1 | 0;
                _accept_state_268 = 5;
                _match_end_269 = _cursor_263;
                if (_cursor_263 < _input_end_265) {
                  if (_scanner_data_266.str.charCodeAt(_cursor_263) === 108) {
                    _cursor_263 = _cursor_263 + 1 | 0;
                    _accept_state_268 = 8;
                    _match_end_269 = _cursor_263;
                    _labelled_block_result = undefined;
                    break _L;
                  } else {
                    _labelled_block_result = undefined;
                    break _L;
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L;
                }
              } else {
                _labelled_block_result = undefined;
                break _L;
              }
            } else {
              _labelled_block_result = undefined;
              break _L;
            }
          } else {
            _labelled_block_result = undefined;
            break _L;
          }
        } else {
          _labelled_block_result = undefined;
          break _L;
        }
      }
      _accept_state_268 = 9;
      _match_end_269 = _cursor_263;
      _labelled_block_result = undefined;
      break _L;
    }
    _accept_state_268 = 5;
    _match_end_269 = _cursor_263;
    if (_cursor_263 < _input_end_265) {
      if (_scanner_data_266.str.charCodeAt(_cursor_263) === 97) {
        _cursor_263 = _cursor_263 + 1 | 0;
        _accept_state_268 = 5;
        _match_end_269 = _cursor_263;
        if (_cursor_263 < _input_end_265) {
          if (_scanner_data_266.str.charCodeAt(_cursor_263) === 108) {
            _cursor_263 = _cursor_263 + 1 | 0;
            _accept_state_268 = 5;
            _match_end_269 = _cursor_263;
            if (_cursor_263 < _input_end_265) {
              if (_scanner_data_266.str.charCodeAt(_cursor_263) === 115) {
                _cursor_263 = _cursor_263 + 1 | 0;
                _accept_state_268 = 5;
                _match_end_269 = _cursor_263;
                if (_cursor_263 < _input_end_265) {
                  if (_scanner_data_266.str.charCodeAt(_cursor_263) === 101) {
                    _cursor_263 = _cursor_263 + 1 | 0;
                    _accept_state_268 = 10;
                    _match_end_269 = _cursor_263;
                    _labelled_block_result = undefined;
                    break _L;
                  } else {
                    _labelled_block_result = undefined;
                    break _L;
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L;
                }
              } else {
                _labelled_block_result = undefined;
                break _L;
              }
            } else {
              _labelled_block_result = undefined;
              break _L;
            }
          } else {
            _labelled_block_result = undefined;
            break _L;
          }
        } else {
          _labelled_block_result = undefined;
          break _L;
        }
      } else {
        _labelled_block_result = undefined;
        break _L;
      }
    } else {
      _labelled_block_result = undefined;
      break _L;
    }
  }
  const _bind = _accept_state_268;
  switch (_bind) {
    case 9: {
      const _p = _match_end_269 - _scanner_data_start_267 | 0;
      ctx.offset = _p;
      return new _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE2Ok(undefined);
    }
    case 3: {
      const _p$2 = _match_end_269 - _scanner_data_start_267 | 0;
      ctx.offset = _p$2;
      const _bind$2 = _M0MPC14json12ParseContext11lex__string(ctx);
      let _p$3;
      if (_bind$2.$tag === 1) {
        const _ok = _bind$2;
        _p$3 = _ok._0;
      } else {
        return _bind$2;
      }
      return new _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE2Ok(new _M0DTPC14json4Json6String(_p$3));
    }
    case 2: {
      const num_start = _match_tag_saver_0_270;
      const num_end = _match_end_269;
      const _p$4 = _match_end_269 - _scanner_data_start_267 | 0;
      ctx.offset = _p$4;
      const num_end$2 = ctx.offset;
      const _bind$3 = _M0MPC14json12ParseContext16lex__number__end(ctx, num_end$2 - (num_end - num_start | 0) | 0, num_end$2);
      const _n = _bind$3.value;
      const _repr = _bind$3.repr;
      const repr = _M0MPC16option6Option3mapGRPC16string10StringViewsE(_repr, (repr$2) => _M0MPC16string10StringView9to__owned(repr$2));
      return new _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE2Ok(new _M0DTPC14json4Json6Number(_n, repr));
    }
    case 8: {
      const _p$5 = _match_end_269 - _scanner_data_start_267 | 0;
      ctx.offset = _p$5;
      return new _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE2Ok(_M0FPC14json4null);
    }
    case 6: {
      const _p$6 = _match_end_269 - _scanner_data_start_267 | 0;
      ctx.offset = _p$6;
      return new _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE2Ok(_M0DTPC14json4Json4True__);
    }
    case 10: {
      const _p$7 = _match_end_269 - _scanner_data_start_267 | 0;
      ctx.offset = _p$7;
      return new _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE2Ok(_M0DTPC14json4Json5False__);
    }
    case 1: {
      const _p$8 = _match_end_269 - _scanner_data_start_267 | 0;
      ctx.offset = _p$8;
      return _M0MPC14json12ParseContext16unexpected__charGORPC14json4JsonE(ctx);
    }
    case 4: {
      const _p$9 = _match_end_269 - _scanner_data_start_267 | 0;
      ctx.offset = _p$9;
      return _M0MPC14json12ParseContext16unexpected__charGORPC14json4JsonE(ctx);
    }
    case 7: {
      const _p$10 = _match_end_269 - _scanner_data_start_267 | 0;
      ctx.offset = _p$10;
      return _M0MPC14json12ParseContext16unexpected__charGORPC14json4JsonE(ctx);
    }
    case 5: {
      const _p$11 = _match_end_269 - _scanner_data_start_267 | 0;
      ctx.offset = _p$11;
      return _M0MPC14json12ParseContext16unexpected__charGORPC14json4JsonE(ctx);
    }
    case 0: {
      return new _M0DTPC16result6ResultGORPC14json4JsonRPC14json10ParseErrorE2Ok($panic("lexscan: cursor is inside a surrogate pair"));
    }
    default: {
      const _p$12 = _start_264 - _scanner_data_start_267 | 0;
      ctx.offset = _p$12;
      return _M0MPC14json12ParseContext17unexpected__tokenGORPC14json4JsonE(ctx);
    }
  }
}
function _M0MPC14json12ParseContext12make_2einner(input, reject_duplicate_keys, preserve_number_repr) {
  return new _M0TPC14json12ParseContext(0, input, input.end - input.start | 0, reject_duplicate_keys, preserve_number_repr);
}
function _M0MPC14json12ParseContext26lex__empty__container__end(ctx, close) {
  _M0MPC14json12ParseContext21lex__skip__whitespace(ctx);
  let _tmp;
  if (ctx.offset < ctx.end_offset) {
    const _bind = ctx.input;
    _tmp = _bind.str.charCodeAt(_bind.start + ctx.offset | 0) === close;
  } else {
    _tmp = false;
  }
  if (_tmp) {
    ctx.offset = ctx.offset + 1 | 0;
    return true;
  } else {
    return false;
  }
}
function _M0MPC14json12ParseContext19lex__property__name(ctx, map) {
  const _scanner_data_626 = ctx.input;
  const _scanner_data_start_627 = _scanner_data_626.start;
  const _scan_cursor_637 = ctx.offset;
  if (_scan_cursor_637 >>> 0 > (_scanner_data_626.end - _scanner_data_626.start | 0) >>> 0) {
    $panic("lexscan: cursor is out of range");
  }
  let _cursor_623 = _scanner_data_start_627 + _scan_cursor_637 | 0;
  const _input_end_625 = _scanner_data_start_627 + (_scanner_data_626.end - _scanner_data_626.start | 0) | 0;
  const _start_624 = _cursor_623;
  let _accept_state_628 = -1;
  let _match_end_629 = -1;
  let _labelled_block_result;
  _L: {
    let _labelled_block_result$2;
    _L$2: {
      if (_cursor_623 < _input_end_625) {
        let _labelled_block_result$3;
        _L$3: {
          const _next_char_635 = _scanner_data_626.str.charCodeAt(_cursor_623);
          _cursor_623 = _cursor_623 + 1 | 0;
          if (_next_char_635 < 32) {
            if (_next_char_635 < 11) {
              if (_next_char_635 < 9) {
                _labelled_block_result = undefined;
                break _L;
              } else {
                _labelled_block_result$3 = undefined;
                break _L$3;
              }
            } else {
              if (_next_char_635 > 12) {
                if (_next_char_635 < 14) {
                  _labelled_block_result$3 = undefined;
                  break _L$3;
                } else {
                  _labelled_block_result = undefined;
                  break _L;
                }
              } else {
                _labelled_block_result = undefined;
                break _L;
              }
            }
          } else {
            if (_next_char_635 > 32) {
              if (_next_char_635 < 35) {
                if (_next_char_635 < 34) {
                  _labelled_block_result = undefined;
                  break _L;
                } else {
                  _labelled_block_result$2 = undefined;
                  break _L$2;
                }
              } else {
                if (_next_char_635 > 56319) {
                  if (_next_char_635 < 57344) {
                    _accept_state_628 = 0;
                    _match_end_629 = _cursor_623;
                    _labelled_block_result = undefined;
                    break _L;
                  } else {
                    _labelled_block_result = undefined;
                    break _L;
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L;
                }
              }
            } else {
              _labelled_block_result$3 = undefined;
              break _L$3;
            }
          }
        }
        while (true) {
          if (_cursor_623 < _input_end_625) {
            let _labelled_block_result$4;
            _L$4: {
              const _next_char_633 = _scanner_data_626.str.charCodeAt(_cursor_623);
              _cursor_623 = _cursor_623 + 1 | 0;
              if (_next_char_633 < 14) {
                if (_next_char_633 < 11) {
                  if (_next_char_633 < 9) {
                    _labelled_block_result = undefined;
                    break _L;
                  } else {
                    _labelled_block_result$4 = undefined;
                    break _L$4;
                  }
                } else {
                  if (_next_char_633 > 12) {
                    _labelled_block_result$4 = undefined;
                    break _L$4;
                  } else {
                    _labelled_block_result = undefined;
                    break _L;
                  }
                }
              } else {
                if (_next_char_633 > 31) {
                  if (_next_char_633 < 34) {
                    if (_next_char_633 < 33) {
                      _labelled_block_result$4 = undefined;
                      break _L$4;
                    } else {
                      _labelled_block_result = undefined;
                      break _L;
                    }
                  } else {
                    if (_next_char_633 > 34) {
                      _labelled_block_result = undefined;
                      break _L;
                    } else {
                      _labelled_block_result$2 = undefined;
                      break _L$2;
                    }
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L;
                }
              }
            }
            continue;
          } else {
            _labelled_block_result = undefined;
            break _L;
          }
        }
      } else {
        _labelled_block_result = undefined;
        break _L;
      }
    }
    _accept_state_628 = 1;
    _match_end_629 = _cursor_623;
    _labelled_block_result = undefined;
    break _L;
  }
  const _bind = _accept_state_628;
  switch (_bind) {
    case 1: {
      const _p = _match_end_629 - _scanner_data_start_627 | 0;
      ctx.offset = _p;
      break;
    }
    case 0: {
      $panic("lexscan: cursor is inside a surrogate pair");
      break;
    }
    default: {
      const _p$2 = _start_624 - _scanner_data_start_627 | 0;
      ctx.offset = _p$2;
      const _bind$2 = _M0MPC14json12ParseContext17unexpected__tokenGuE(ctx);
      if (_bind$2.$tag === 1) {
        const _ok = _bind$2;
        _ok._0;
      } else {
        return _bind$2;
      }
    }
  }
  const offset = ctx.offset - 1 | 0;
  const _bind$3 = _M0MPC14json12ParseContext11lex__string(ctx);
  let name;
  if (_bind$3.$tag === 1) {
    const _ok = _bind$3;
    name = _ok._0;
  } else {
    return _bind$3;
  }
  if (ctx.reject_duplicate_keys && _M0MPB3Map8containsGsRPC14json4JsonE(map, name)) {
    return new _M0DTPC16result6ResultGsRPC14json10ParseErrorE3Err(new _M0DTPC15error5Error53moonbitlang_2fcore_2fjson_2eParseError_2eDuplicateKey(_M0FPC14json20offset__to__position(ctx.input, offset), name));
  }
  const _scanner_data_660 = ctx.input;
  const _scanner_data_start_661 = _scanner_data_660.start;
  const _scan_cursor_671 = ctx.offset;
  if (_scan_cursor_671 >>> 0 > (_scanner_data_660.end - _scanner_data_660.start | 0) >>> 0) {
    $panic("lexscan: cursor is out of range");
  }
  let _cursor_657 = _scanner_data_start_661 + _scan_cursor_671 | 0;
  const _input_end_659 = _scanner_data_start_661 + (_scanner_data_660.end - _scanner_data_660.start | 0) | 0;
  const _start_658 = _cursor_657;
  let _accept_state_662 = -1;
  let _match_end_663 = -1;
  let _labelled_block_result$2;
  _L$2: {
    let _labelled_block_result$3;
    _L$3: {
      if (_cursor_657 < _input_end_659) {
        let _labelled_block_result$4;
        _L$4: {
          const _next_char_669 = _scanner_data_660.str.charCodeAt(_cursor_657);
          _cursor_657 = _cursor_657 + 1 | 0;
          if (_next_char_669 < 32) {
            if (_next_char_669 < 11) {
              if (_next_char_669 < 9) {
                _labelled_block_result$2 = undefined;
                break _L$2;
              } else {
                _labelled_block_result$4 = undefined;
                break _L$4;
              }
            } else {
              if (_next_char_669 > 12) {
                if (_next_char_669 < 14) {
                  _labelled_block_result$4 = undefined;
                  break _L$4;
                } else {
                  _labelled_block_result$2 = undefined;
                  break _L$2;
                }
              } else {
                _labelled_block_result$2 = undefined;
                break _L$2;
              }
            }
          } else {
            if (_next_char_669 > 32) {
              if (_next_char_669 < 59) {
                if (_next_char_669 < 58) {
                  _labelled_block_result$2 = undefined;
                  break _L$2;
                } else {
                  _labelled_block_result$3 = undefined;
                  break _L$3;
                }
              } else {
                if (_next_char_669 > 56319) {
                  if (_next_char_669 < 57344) {
                    _accept_state_662 = 0;
                    _match_end_663 = _cursor_657;
                    _labelled_block_result$2 = undefined;
                    break _L$2;
                  } else {
                    _labelled_block_result$2 = undefined;
                    break _L$2;
                  }
                } else {
                  _labelled_block_result$2 = undefined;
                  break _L$2;
                }
              }
            } else {
              _labelled_block_result$4 = undefined;
              break _L$4;
            }
          }
        }
        while (true) {
          if (_cursor_657 < _input_end_659) {
            let _labelled_block_result$5;
            _L$5: {
              const _next_char_667 = _scanner_data_660.str.charCodeAt(_cursor_657);
              _cursor_657 = _cursor_657 + 1 | 0;
              if (_next_char_667 < 14) {
                if (_next_char_667 < 11) {
                  if (_next_char_667 < 9) {
                    _labelled_block_result$2 = undefined;
                    break _L$2;
                  } else {
                    _labelled_block_result$5 = undefined;
                    break _L$5;
                  }
                } else {
                  if (_next_char_667 > 12) {
                    _labelled_block_result$5 = undefined;
                    break _L$5;
                  } else {
                    _labelled_block_result$2 = undefined;
                    break _L$2;
                  }
                }
              } else {
                if (_next_char_667 > 31) {
                  if (_next_char_667 < 58) {
                    if (_next_char_667 < 33) {
                      _labelled_block_result$5 = undefined;
                      break _L$5;
                    } else {
                      _labelled_block_result$2 = undefined;
                      break _L$2;
                    }
                  } else {
                    if (_next_char_667 > 58) {
                      _labelled_block_result$2 = undefined;
                      break _L$2;
                    } else {
                      _labelled_block_result$3 = undefined;
                      break _L$3;
                    }
                  }
                } else {
                  _labelled_block_result$2 = undefined;
                  break _L$2;
                }
              }
            }
            continue;
          } else {
            _labelled_block_result$2 = undefined;
            break _L$2;
          }
        }
      } else {
        _labelled_block_result$2 = undefined;
        break _L$2;
      }
    }
    _accept_state_662 = 1;
    _match_end_663 = _cursor_657;
    _labelled_block_result$2 = undefined;
    break _L$2;
  }
  const _bind$4 = _accept_state_662;
  switch (_bind$4) {
    case 1: {
      const _p$3 = _match_end_663 - _scanner_data_start_661 | 0;
      ctx.offset = _p$3;
      return new _M0DTPC16result6ResultGsRPC14json10ParseErrorE2Ok(name);
    }
    case 0: {
      return new _M0DTPC16result6ResultGsRPC14json10ParseErrorE2Ok($panic("lexscan: cursor is inside a surrogate pair"));
    }
    default: {
      const _p$4 = _start_658 - _scanner_data_start_661 | 0;
      ctx.offset = _p$4;
      return _M0MPC14json12ParseContext17unexpected__tokenGsE(ctx);
    }
  }
}
function _M0MPC14json12ParseContext18stack__safe__parse(ctx, stack) {
  let _tmp;
  let _tmp$2 = stack;
  _L: while (true) {
    const stack$2 = _tmp$2;
    const _bind = _M0MPC14json12ParseContext10lex__value(ctx);
    let _bind$2;
    if (_bind.$tag === 1) {
      const _ok = _bind;
      _bind$2 = _ok._0;
    } else {
      return _bind;
    }
    let value;
    if (_bind$2 === undefined) {
      const _bind$3 = ctx.input;
      if (_bind$3.str.charCodeAt(_bind$3.start + (ctx.offset - 1 | 0) | 0) === 123) {
        const _bind$4 = [];
        const map = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind$4, 0, 0), undefined);
        if (_M0MPC14json12ParseContext26lex__empty__container__end(ctx, 125)) {
          value = new _M0DTPC14json4Json6Object(map);
        } else {
          const _bind$5 = _M0MPC14json12ParseContext19lex__property__name(ctx, map);
          let last_key;
          if (_bind$5.$tag === 1) {
            const _ok = _bind$5;
            last_key = _ok._0;
          } else {
            return _bind$5;
          }
          _tmp$2 = new _M0DTPC14json11ParserStack12InsideObject(map, last_key, stack$2);
          continue;
        }
      } else {
        const vec = new _M0TPB5ArrayGRPC14json4JsonE([], 0);
        if (_M0MPC14json12ParseContext26lex__empty__container__end(ctx, 93)) {
          value = new _M0DTPC14json4Json5Array(vec);
        } else {
          _tmp$2 = new _M0DTPC14json11ParserStack11InsideArray(vec, stack$2);
          continue;
        }
      }
    } else {
      const _Some = _bind$2;
      value = _Some;
    }
    let _tmp$3 = value;
    let _tmp$4 = stack$2;
    _L$2: while (true) {
      const value$2 = _tmp$3;
      const stack$3 = _tmp$4;
      switch (stack$3.$tag) {
        case 0: {
          _tmp = value$2;
          break _L;
        }
        case 1: {
          const _InsideArray = stack$3;
          const _vec = _InsideArray._0;
          const _next = _InsideArray._1;
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(_vec, value$2);
          const _scanner_data_510 = ctx.input;
          const _scanner_data_start_511 = _scanner_data_510.start;
          const _scan_cursor_522 = ctx.offset;
          if (_scan_cursor_522 >>> 0 > (_scanner_data_510.end - _scanner_data_510.start | 0) >>> 0) {
            $panic("lexscan: cursor is out of range");
          }
          let _cursor_507 = _scanner_data_start_511 + _scan_cursor_522 | 0;
          const _input_end_509 = _scanner_data_start_511 + (_scanner_data_510.end - _scanner_data_510.start | 0) | 0;
          const _start_508 = _cursor_507;
          let _accept_state_512 = -1;
          let _match_end_513 = -1;
          let _labelled_block_result;
          _L$3: {
            let _labelled_block_result$2;
            _L$4: {
              let _labelled_block_result$3;
              _L$5: {
                if (_cursor_507 < _input_end_509) {
                  let _labelled_block_result$4;
                  _L$6: {
                    const _next_char_520 = _scanner_data_510.str.charCodeAt(_cursor_507);
                    _cursor_507 = _cursor_507 + 1 | 0;
                    if (_next_char_520 < 33) {
                      if (_next_char_520 < 13) {
                        if (_next_char_520 >= 9 && _next_char_520 <= 10) {
                          _labelled_block_result$4 = undefined;
                          break _L$6;
                        } else {
                          _labelled_block_result = undefined;
                          break _L$3;
                        }
                      } else {
                        if (_next_char_520 > 13) {
                          if (_next_char_520 < 32) {
                            _labelled_block_result = undefined;
                            break _L$3;
                          } else {
                            _labelled_block_result$4 = undefined;
                            break _L$6;
                          }
                        } else {
                          _labelled_block_result$4 = undefined;
                          break _L$6;
                        }
                      }
                    } else {
                      if (_next_char_520 > 43) {
                        if (_next_char_520 < 94) {
                          if (_next_char_520 < 45) {
                            _labelled_block_result$2 = undefined;
                            break _L$4;
                          } else {
                            if (_next_char_520 > 92) {
                              _labelled_block_result$3 = undefined;
                              break _L$5;
                            } else {
                              _labelled_block_result = undefined;
                              break _L$3;
                            }
                          }
                        } else {
                          if (_next_char_520 > 56319) {
                            if (_next_char_520 < 57344) {
                              _accept_state_512 = 0;
                              _match_end_513 = _cursor_507;
                              _labelled_block_result = undefined;
                              break _L$3;
                            } else {
                              _labelled_block_result = undefined;
                              break _L$3;
                            }
                          } else {
                            _labelled_block_result = undefined;
                            break _L$3;
                          }
                        }
                      } else {
                        _labelled_block_result = undefined;
                        break _L$3;
                      }
                    }
                  }
                  while (true) {
                    if (_cursor_507 < _input_end_509) {
                      let _labelled_block_result$5;
                      _L$7: {
                        const _next_char_518 = _scanner_data_510.str.charCodeAt(_cursor_507);
                        _cursor_507 = _cursor_507 + 1 | 0;
                        if (_next_char_518 < 32) {
                          if (_next_char_518 < 11) {
                            if (_next_char_518 < 9) {
                              _labelled_block_result = undefined;
                              break _L$3;
                            } else {
                              _labelled_block_result$5 = undefined;
                              break _L$7;
                            }
                          } else {
                            if (_next_char_518 > 12) {
                              if (_next_char_518 < 14) {
                                _labelled_block_result$5 = undefined;
                                break _L$7;
                              } else {
                                _labelled_block_result = undefined;
                                break _L$3;
                              }
                            } else {
                              _labelled_block_result = undefined;
                              break _L$3;
                            }
                          }
                        } else {
                          if (_next_char_518 > 32) {
                            if (_next_char_518 < 45) {
                              if (_next_char_518 < 44) {
                                _labelled_block_result = undefined;
                                break _L$3;
                              } else {
                                _labelled_block_result$2 = undefined;
                                break _L$4;
                              }
                            } else {
                              if (_next_char_518 > 92) {
                                if (_next_char_518 < 94) {
                                  _labelled_block_result$3 = undefined;
                                  break _L$5;
                                } else {
                                  _labelled_block_result = undefined;
                                  break _L$3;
                                }
                              } else {
                                _labelled_block_result = undefined;
                                break _L$3;
                              }
                            }
                          } else {
                            _labelled_block_result$5 = undefined;
                            break _L$7;
                          }
                        }
                      }
                      continue;
                    } else {
                      _labelled_block_result = undefined;
                      break _L$3;
                    }
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L$3;
                }
              }
              _accept_state_512 = 1;
              _match_end_513 = _cursor_507;
              _labelled_block_result = undefined;
              break _L$3;
            }
            _accept_state_512 = 2;
            _match_end_513 = _cursor_507;
            _labelled_block_result = undefined;
            break _L$3;
          }
          const _bind$3 = _accept_state_512;
          switch (_bind$3) {
            case 2: {
              const _p = _match_end_513 - _scanner_data_start_511 | 0;
              ctx.offset = _p;
              _tmp$2 = stack$3;
              continue _L;
            }
            case 1: {
              const _p$2 = _match_end_513 - _scanner_data_start_511 | 0;
              ctx.offset = _p$2;
              _tmp$3 = new _M0DTPC14json4Json5Array(_vec);
              _tmp$4 = _next;
              continue _L$2;
            }
            case 0: {
              $panic("lexscan: cursor is inside a surrogate pair");
              break;
            }
            default: {
              const _p$3 = _start_508 - _scanner_data_start_511 | 0;
              ctx.offset = _p$3;
              const _bind$4 = _M0MPC14json12ParseContext17unexpected__tokenGuE(ctx);
              if (_bind$4.$tag === 1) {
                const _ok = _bind$4;
                _ok._0;
              } else {
                return _bind$4;
              }
            }
          }
          break;
        }
        default: {
          const _InsideObject = stack$3;
          const _map = _InsideObject._0;
          const _last_key = _InsideObject._1;
          const _next$2 = _InsideObject._2;
          _M0MPB3Map3setGsRPC14json4JsonE(_map, _last_key, value$2);
          const _scanner_data_548 = ctx.input;
          const _scanner_data_start_549 = _scanner_data_548.start;
          const _scan_cursor_560 = ctx.offset;
          if (_scan_cursor_560 >>> 0 > (_scanner_data_548.end - _scanner_data_548.start | 0) >>> 0) {
            $panic("lexscan: cursor is out of range");
          }
          let _cursor_545 = _scanner_data_start_549 + _scan_cursor_560 | 0;
          const _input_end_547 = _scanner_data_start_549 + (_scanner_data_548.end - _scanner_data_548.start | 0) | 0;
          const _start_546 = _cursor_545;
          let _accept_state_550 = -1;
          let _match_end_551 = -1;
          let _labelled_block_result$2;
          _L$4: {
            let _labelled_block_result$3;
            _L$5: {
              let _labelled_block_result$4;
              _L$6: {
                if (_cursor_545 < _input_end_547) {
                  let _labelled_block_result$5;
                  _L$7: {
                    const _next_char_558 = _scanner_data_548.str.charCodeAt(_cursor_545);
                    _cursor_545 = _cursor_545 + 1 | 0;
                    if (_next_char_558 < 33) {
                      if (_next_char_558 < 13) {
                        if (_next_char_558 >= 9 && _next_char_558 <= 10) {
                          _labelled_block_result$5 = undefined;
                          break _L$7;
                        } else {
                          _labelled_block_result$2 = undefined;
                          break _L$4;
                        }
                      } else {
                        if (_next_char_558 > 13) {
                          if (_next_char_558 < 32) {
                            _labelled_block_result$2 = undefined;
                            break _L$4;
                          } else {
                            _labelled_block_result$5 = undefined;
                            break _L$7;
                          }
                        } else {
                          _labelled_block_result$5 = undefined;
                          break _L$7;
                        }
                      }
                    } else {
                      if (_next_char_558 > 43) {
                        if (_next_char_558 < 126) {
                          if (_next_char_558 < 45) {
                            _labelled_block_result$3 = undefined;
                            break _L$5;
                          } else {
                            if (_next_char_558 > 124) {
                              _labelled_block_result$4 = undefined;
                              break _L$6;
                            } else {
                              _labelled_block_result$2 = undefined;
                              break _L$4;
                            }
                          }
                        } else {
                          if (_next_char_558 > 56319) {
                            if (_next_char_558 < 57344) {
                              _accept_state_550 = 0;
                              _match_end_551 = _cursor_545;
                              _labelled_block_result$2 = undefined;
                              break _L$4;
                            } else {
                              _labelled_block_result$2 = undefined;
                              break _L$4;
                            }
                          } else {
                            _labelled_block_result$2 = undefined;
                            break _L$4;
                          }
                        }
                      } else {
                        _labelled_block_result$2 = undefined;
                        break _L$4;
                      }
                    }
                  }
                  while (true) {
                    if (_cursor_545 < _input_end_547) {
                      let _labelled_block_result$6;
                      _L$8: {
                        const _next_char_556 = _scanner_data_548.str.charCodeAt(_cursor_545);
                        _cursor_545 = _cursor_545 + 1 | 0;
                        if (_next_char_556 < 32) {
                          if (_next_char_556 < 11) {
                            if (_next_char_556 < 9) {
                              _labelled_block_result$2 = undefined;
                              break _L$4;
                            } else {
                              _labelled_block_result$6 = undefined;
                              break _L$8;
                            }
                          } else {
                            if (_next_char_556 > 12) {
                              if (_next_char_556 < 14) {
                                _labelled_block_result$6 = undefined;
                                break _L$8;
                              } else {
                                _labelled_block_result$2 = undefined;
                                break _L$4;
                              }
                            } else {
                              _labelled_block_result$2 = undefined;
                              break _L$4;
                            }
                          }
                        } else {
                          if (_next_char_556 > 32) {
                            if (_next_char_556 < 45) {
                              if (_next_char_556 < 44) {
                                _labelled_block_result$2 = undefined;
                                break _L$4;
                              } else {
                                _labelled_block_result$3 = undefined;
                                break _L$5;
                              }
                            } else {
                              if (_next_char_556 > 124) {
                                if (_next_char_556 < 126) {
                                  _labelled_block_result$4 = undefined;
                                  break _L$6;
                                } else {
                                  _labelled_block_result$2 = undefined;
                                  break _L$4;
                                }
                              } else {
                                _labelled_block_result$2 = undefined;
                                break _L$4;
                              }
                            }
                          } else {
                            _labelled_block_result$6 = undefined;
                            break _L$8;
                          }
                        }
                      }
                      continue;
                    } else {
                      _labelled_block_result$2 = undefined;
                      break _L$4;
                    }
                  }
                } else {
                  _labelled_block_result$2 = undefined;
                  break _L$4;
                }
              }
              _accept_state_550 = 1;
              _match_end_551 = _cursor_545;
              _labelled_block_result$2 = undefined;
              break _L$4;
            }
            _accept_state_550 = 2;
            _match_end_551 = _cursor_545;
            _labelled_block_result$2 = undefined;
            break _L$4;
          }
          const _bind$5 = _accept_state_550;
          switch (_bind$5) {
            case 2: {
              const _p$4 = _match_end_551 - _scanner_data_start_549 | 0;
              ctx.offset = _p$4;
              const _bind$6 = _M0MPC14json12ParseContext19lex__property__name(ctx, _map);
              let _tmp$5;
              if (_bind$6.$tag === 1) {
                const _ok = _bind$6;
                _tmp$5 = _ok._0;
              } else {
                return _bind$6;
              }
              _InsideObject._1 = _tmp$5;
              _tmp$2 = stack$3;
              continue _L;
            }
            case 1: {
              const _p$5 = _match_end_551 - _scanner_data_start_549 | 0;
              ctx.offset = _p$5;
              _tmp$3 = new _M0DTPC14json4Json6Object(_map);
              _tmp$4 = _next$2;
              continue _L$2;
            }
            case 0: {
              $panic("lexscan: cursor is inside a surrogate pair");
              break;
            }
            default: {
              const _p$6 = _start_546 - _scanner_data_start_549 | 0;
              ctx.offset = _p$6;
              const _bind$7 = _M0MPC14json12ParseContext17unexpected__tokenGuE(ctx);
              if (_bind$7.$tag === 1) {
                const _ok = _bind$7;
                _ok._0;
              } else {
                return _bind$7;
              }
            }
          }
        }
      }
      continue;
    }
    continue;
  }
  return new _M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE2Ok(_tmp);
}
function _M0MPC14json12ParseContext16parse__container(ctx, remaining_available_depth) {
  const _bind = ctx.input;
  if (_bind.str.charCodeAt(_bind.start + (ctx.offset - 1 | 0) | 0) === 123) {
    return _M0MPC14json12ParseContext13parse__object(ctx, remaining_available_depth);
  } else {
    return _M0MPC14json12ParseContext12parse__array(ctx, remaining_available_depth);
  }
}
function _M0MPC14json12ParseContext12parse__array(ctx, remaining_available_depth) {
  const vec = new _M0TPB5ArrayGRPC14json4JsonE([], 0);
  if (_M0MPC14json12ParseContext26lex__empty__container__end(ctx, 93)) {
    return new _M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE2Ok(new _M0DTPC14json4Json5Array(vec));
  }
  if (remaining_available_depth <= 0) {
    const _bind = _M0MPC14json12ParseContext18stack__safe__parse(ctx, new _M0DTPC14json11ParserStack11InsideArray(vec, _M0DTPC14json11ParserStack9Outermost__));
    let _tmp;
    if (_bind.$tag === 1) {
      const _ok = _bind;
      _tmp = _ok._0;
    } else {
      return _bind;
    }
    return new _M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE2Ok(_tmp);
  }
  const child_remaining_available_depth = remaining_available_depth - 1 | 0;
  let _tmp;
  _L: while (true) {
    const _bind = _M0MPC14json12ParseContext10lex__value(ctx);
    let _bind$2;
    if (_bind.$tag === 1) {
      const _ok = _bind;
      _bind$2 = _ok._0;
    } else {
      return _bind;
    }
    let value;
    if (_bind$2 === undefined) {
      const _bind$3 = _M0MPC14json12ParseContext16parse__container(ctx, child_remaining_available_depth);
      if (_bind$3.$tag === 1) {
        const _ok = _bind$3;
        value = _ok._0;
      } else {
        return _bind$3;
      }
    } else {
      const _Some = _bind$2;
      value = _Some;
    }
    _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(vec, value);
    const _scanner_data_590 = ctx.input;
    const _scanner_data_start_591 = _scanner_data_590.start;
    const _scan_cursor_602 = ctx.offset;
    if (_scan_cursor_602 >>> 0 > (_scanner_data_590.end - _scanner_data_590.start | 0) >>> 0) {
      $panic("lexscan: cursor is out of range");
    }
    let _cursor_587 = _scanner_data_start_591 + _scan_cursor_602 | 0;
    const _input_end_589 = _scanner_data_start_591 + (_scanner_data_590.end - _scanner_data_590.start | 0) | 0;
    const _start_588 = _cursor_587;
    let _accept_state_592 = -1;
    let _match_end_593 = -1;
    let _labelled_block_result;
    _L$2: {
      let _labelled_block_result$2;
      _L$3: {
        let _labelled_block_result$3;
        _L$4: {
          if (_cursor_587 < _input_end_589) {
            let _labelled_block_result$4;
            _L$5: {
              const _next_char_600 = _scanner_data_590.str.charCodeAt(_cursor_587);
              _cursor_587 = _cursor_587 + 1 | 0;
              if (_next_char_600 < 33) {
                if (_next_char_600 < 13) {
                  if (_next_char_600 >= 9 && _next_char_600 <= 10) {
                    _labelled_block_result$4 = undefined;
                    break _L$5;
                  } else {
                    _labelled_block_result = undefined;
                    break _L$2;
                  }
                } else {
                  if (_next_char_600 > 13) {
                    if (_next_char_600 < 32) {
                      _labelled_block_result = undefined;
                      break _L$2;
                    } else {
                      _labelled_block_result$4 = undefined;
                      break _L$5;
                    }
                  } else {
                    _labelled_block_result$4 = undefined;
                    break _L$5;
                  }
                }
              } else {
                if (_next_char_600 > 43) {
                  if (_next_char_600 < 94) {
                    if (_next_char_600 < 45) {
                      _labelled_block_result$2 = undefined;
                      break _L$3;
                    } else {
                      if (_next_char_600 > 92) {
                        _labelled_block_result$3 = undefined;
                        break _L$4;
                      } else {
                        _labelled_block_result = undefined;
                        break _L$2;
                      }
                    }
                  } else {
                    if (_next_char_600 > 56319) {
                      if (_next_char_600 < 57344) {
                        _accept_state_592 = 0;
                        _match_end_593 = _cursor_587;
                        _labelled_block_result = undefined;
                        break _L$2;
                      } else {
                        _labelled_block_result = undefined;
                        break _L$2;
                      }
                    } else {
                      _labelled_block_result = undefined;
                      break _L$2;
                    }
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              }
            }
            while (true) {
              if (_cursor_587 < _input_end_589) {
                let _labelled_block_result$5;
                _L$6: {
                  const _next_char_598 = _scanner_data_590.str.charCodeAt(_cursor_587);
                  _cursor_587 = _cursor_587 + 1 | 0;
                  if (_next_char_598 < 32) {
                    if (_next_char_598 < 11) {
                      if (_next_char_598 < 9) {
                        _labelled_block_result = undefined;
                        break _L$2;
                      } else {
                        _labelled_block_result$5 = undefined;
                        break _L$6;
                      }
                    } else {
                      if (_next_char_598 > 12) {
                        if (_next_char_598 < 14) {
                          _labelled_block_result$5 = undefined;
                          break _L$6;
                        } else {
                          _labelled_block_result = undefined;
                          break _L$2;
                        }
                      } else {
                        _labelled_block_result = undefined;
                        break _L$2;
                      }
                    }
                  } else {
                    if (_next_char_598 > 32) {
                      if (_next_char_598 < 45) {
                        if (_next_char_598 < 44) {
                          _labelled_block_result = undefined;
                          break _L$2;
                        } else {
                          _labelled_block_result$2 = undefined;
                          break _L$3;
                        }
                      } else {
                        if (_next_char_598 > 92) {
                          if (_next_char_598 < 94) {
                            _labelled_block_result$3 = undefined;
                            break _L$4;
                          } else {
                            _labelled_block_result = undefined;
                            break _L$2;
                          }
                        } else {
                          _labelled_block_result = undefined;
                          break _L$2;
                        }
                      }
                    } else {
                      _labelled_block_result$5 = undefined;
                      break _L$6;
                    }
                  }
                }
                continue;
              } else {
                _labelled_block_result = undefined;
                break _L$2;
              }
            }
          } else {
            _labelled_block_result = undefined;
            break _L$2;
          }
        }
        _accept_state_592 = 1;
        _match_end_593 = _cursor_587;
        _labelled_block_result = undefined;
        break _L$2;
      }
      _accept_state_592 = 2;
      _match_end_593 = _cursor_587;
      _labelled_block_result = undefined;
      break _L$2;
    }
    const _bind$3 = _accept_state_592;
    switch (_bind$3) {
      case 2: {
        const _p = _match_end_593 - _scanner_data_start_591 | 0;
        ctx.offset = _p;
        continue _L;
      }
      case 1: {
        const _p$2 = _match_end_593 - _scanner_data_start_591 | 0;
        ctx.offset = _p$2;
        _tmp = new _M0DTPC14json4Json5Array(vec);
        break _L;
      }
      case 0: {
        $panic("lexscan: cursor is inside a surrogate pair");
        break;
      }
      default: {
        const _p$3 = _start_588 - _scanner_data_start_591 | 0;
        ctx.offset = _p$3;
        const _bind$4 = _M0MPC14json12ParseContext17unexpected__tokenGuE(ctx);
        if (_bind$4.$tag === 1) {
          const _ok = _bind$4;
          _ok._0;
        } else {
          return _bind$4;
        }
      }
    }
    continue;
  }
  return new _M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE2Ok(_tmp);
}
function _M0MPC14json12ParseContext13parse__object(ctx, remaining_available_depth) {
  const _bind = [];
  const map = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind, 0, 0), undefined);
  if (_M0MPC14json12ParseContext26lex__empty__container__end(ctx, 125)) {
    return new _M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE2Ok(new _M0DTPC14json4Json6Object(map));
  }
  if (remaining_available_depth <= 0) {
    const _bind$2 = _M0MPC14json12ParseContext19lex__property__name(ctx, map);
    let name;
    if (_bind$2.$tag === 1) {
      const _ok = _bind$2;
      name = _ok._0;
    } else {
      return _bind$2;
    }
    const _bind$3 = _M0MPC14json12ParseContext18stack__safe__parse(ctx, new _M0DTPC14json11ParserStack12InsideObject(map, name, _M0DTPC14json11ParserStack9Outermost__));
    let _tmp;
    if (_bind$3.$tag === 1) {
      const _ok = _bind$3;
      _tmp = _ok._0;
    } else {
      return _bind$3;
    }
    return new _M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE2Ok(_tmp);
  }
  const child_remaining_available_depth = remaining_available_depth - 1 | 0;
  let _tmp;
  _L: while (true) {
    const _bind$2 = _M0MPC14json12ParseContext19lex__property__name(ctx, map);
    let name;
    if (_bind$2.$tag === 1) {
      const _ok = _bind$2;
      name = _ok._0;
    } else {
      return _bind$2;
    }
    const _bind$3 = _M0MPC14json12ParseContext10lex__value(ctx);
    let _bind$4;
    if (_bind$3.$tag === 1) {
      const _ok = _bind$3;
      _bind$4 = _ok._0;
    } else {
      return _bind$3;
    }
    let _tmp$2;
    if (_bind$4 === undefined) {
      const _bind$5 = _M0MPC14json12ParseContext16parse__container(ctx, child_remaining_available_depth);
      if (_bind$5.$tag === 1) {
        const _ok = _bind$5;
        _tmp$2 = _ok._0;
      } else {
        return _bind$5;
      }
    } else {
      const _Some = _bind$4;
      _tmp$2 = _Some;
    }
    _M0MPB3Map3setGsRPC14json4JsonE(map, name, _tmp$2);
    const _scanner_data_699 = ctx.input;
    const _scanner_data_start_700 = _scanner_data_699.start;
    const _scan_cursor_711 = ctx.offset;
    if (_scan_cursor_711 >>> 0 > (_scanner_data_699.end - _scanner_data_699.start | 0) >>> 0) {
      $panic("lexscan: cursor is out of range");
    }
    let _cursor_696 = _scanner_data_start_700 + _scan_cursor_711 | 0;
    const _input_end_698 = _scanner_data_start_700 + (_scanner_data_699.end - _scanner_data_699.start | 0) | 0;
    const _start_697 = _cursor_696;
    let _accept_state_701 = -1;
    let _match_end_702 = -1;
    let _labelled_block_result;
    _L$2: {
      let _labelled_block_result$2;
      _L$3: {
        let _labelled_block_result$3;
        _L$4: {
          if (_cursor_696 < _input_end_698) {
            let _labelled_block_result$4;
            _L$5: {
              const _next_char_709 = _scanner_data_699.str.charCodeAt(_cursor_696);
              _cursor_696 = _cursor_696 + 1 | 0;
              if (_next_char_709 < 33) {
                if (_next_char_709 < 13) {
                  if (_next_char_709 >= 9 && _next_char_709 <= 10) {
                    _labelled_block_result$4 = undefined;
                    break _L$5;
                  } else {
                    _labelled_block_result = undefined;
                    break _L$2;
                  }
                } else {
                  if (_next_char_709 > 13) {
                    if (_next_char_709 < 32) {
                      _labelled_block_result = undefined;
                      break _L$2;
                    } else {
                      _labelled_block_result$4 = undefined;
                      break _L$5;
                    }
                  } else {
                    _labelled_block_result$4 = undefined;
                    break _L$5;
                  }
                }
              } else {
                if (_next_char_709 > 43) {
                  if (_next_char_709 < 126) {
                    if (_next_char_709 < 45) {
                      _labelled_block_result$2 = undefined;
                      break _L$3;
                    } else {
                      if (_next_char_709 > 124) {
                        _labelled_block_result$3 = undefined;
                        break _L$4;
                      } else {
                        _labelled_block_result = undefined;
                        break _L$2;
                      }
                    }
                  } else {
                    if (_next_char_709 > 56319) {
                      if (_next_char_709 < 57344) {
                        _accept_state_701 = 0;
                        _match_end_702 = _cursor_696;
                        _labelled_block_result = undefined;
                        break _L$2;
                      } else {
                        _labelled_block_result = undefined;
                        break _L$2;
                      }
                    } else {
                      _labelled_block_result = undefined;
                      break _L$2;
                    }
                  }
                } else {
                  _labelled_block_result = undefined;
                  break _L$2;
                }
              }
            }
            while (true) {
              if (_cursor_696 < _input_end_698) {
                let _labelled_block_result$5;
                _L$6: {
                  const _next_char_707 = _scanner_data_699.str.charCodeAt(_cursor_696);
                  _cursor_696 = _cursor_696 + 1 | 0;
                  if (_next_char_707 < 32) {
                    if (_next_char_707 < 11) {
                      if (_next_char_707 < 9) {
                        _labelled_block_result = undefined;
                        break _L$2;
                      } else {
                        _labelled_block_result$5 = undefined;
                        break _L$6;
                      }
                    } else {
                      if (_next_char_707 > 12) {
                        if (_next_char_707 < 14) {
                          _labelled_block_result$5 = undefined;
                          break _L$6;
                        } else {
                          _labelled_block_result = undefined;
                          break _L$2;
                        }
                      } else {
                        _labelled_block_result = undefined;
                        break _L$2;
                      }
                    }
                  } else {
                    if (_next_char_707 > 32) {
                      if (_next_char_707 < 45) {
                        if (_next_char_707 < 44) {
                          _labelled_block_result = undefined;
                          break _L$2;
                        } else {
                          _labelled_block_result$2 = undefined;
                          break _L$3;
                        }
                      } else {
                        if (_next_char_707 > 124) {
                          if (_next_char_707 < 126) {
                            _labelled_block_result$3 = undefined;
                            break _L$4;
                          } else {
                            _labelled_block_result = undefined;
                            break _L$2;
                          }
                        } else {
                          _labelled_block_result = undefined;
                          break _L$2;
                        }
                      }
                    } else {
                      _labelled_block_result$5 = undefined;
                      break _L$6;
                    }
                  }
                }
                continue;
              } else {
                _labelled_block_result = undefined;
                break _L$2;
              }
            }
          } else {
            _labelled_block_result = undefined;
            break _L$2;
          }
        }
        _accept_state_701 = 1;
        _match_end_702 = _cursor_696;
        _labelled_block_result = undefined;
        break _L$2;
      }
      _accept_state_701 = 2;
      _match_end_702 = _cursor_696;
      _labelled_block_result = undefined;
      break _L$2;
    }
    const _bind$5 = _accept_state_701;
    switch (_bind$5) {
      case 2: {
        const _p = _match_end_702 - _scanner_data_start_700 | 0;
        ctx.offset = _p;
        continue _L;
      }
      case 1: {
        const _p$2 = _match_end_702 - _scanner_data_start_700 | 0;
        ctx.offset = _p$2;
        _tmp = new _M0DTPC14json4Json6Object(map);
        break _L;
      }
      case 0: {
        $panic("lexscan: cursor is inside a surrogate pair");
        break;
      }
      default: {
        const _p$3 = _start_697 - _scanner_data_start_700 | 0;
        ctx.offset = _p$3;
        const _bind$6 = _M0MPC14json12ParseContext17unexpected__tokenGuE(ctx);
        if (_bind$6.$tag === 1) {
          const _ok = _bind$6;
          _ok._0;
        } else {
          return _bind$6;
        }
      }
    }
    continue;
  }
  return new _M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE2Ok(_tmp);
}
function _M0FPC14json13parse_2einner(input, max_nesting_depth, reject_duplicate_keys, preserve_number_repr) {
  const ctx = _M0MPC14json12ParseContext12make_2einner(input, reject_duplicate_keys, preserve_number_repr);
  const _bind = _M0MPC14json12ParseContext10lex__value(ctx);
  let _bind$2;
  if (_bind.$tag === 1) {
    const _ok = _bind;
    _bind$2 = _ok._0;
  } else {
    return _bind;
  }
  let val;
  if (_bind$2 === undefined) {
    const _bind$3 = _M0MPC14json12ParseContext16parse__container(ctx, max_nesting_depth);
    if (_bind$3.$tag === 1) {
      const _ok = _bind$3;
      val = _ok._0;
    } else {
      return _bind$3;
    }
  } else {
    const _Some = _bind$2;
    val = _Some;
  }
  _M0MPC14json12ParseContext21lex__skip__whitespace(ctx);
  return ctx.offset >= ctx.end_offset ? new _M0DTPC16result6ResultGRPC14json4JsonRPC14json10ParseErrorE2Ok(val) : _M0MPC14json12ParseContext21invalid__char_2einnerGsE(ctx, 0);
}
function _M0FPC14json21first__escape__scalar(str, escape_slash, start, end) {
  let _tmp = start;
  while (true) {
    const i = _tmp;
    if (i < end) {
      const _p = str.charCodeAt(i);
      if (_p === 34 || (_p === 92 || (_p < 32 || escape_slash && _p === 47))) {
        return i;
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return end;
}
function _M0FPC14json13first__escape(str, escape_slash) {
  return _M0FPC14json21first__escape__scalar(str, escape_slash, 0, str.length);
}
function _M0FPC14json13write__escape(buf, code) {
  switch (code) {
    case 34: {
      const _p = "\\\"";
      buf.val = `${buf.val}${_p}`;
      return;
    }
    case 92: {
      const _p$2 = "\\\\";
      buf.val = `${buf.val}${_p$2}`;
      return;
    }
    case 47: {
      const _p$3 = "\\/";
      buf.val = `${buf.val}${_p$3}`;
      return;
    }
    case 10: {
      const _p$4 = "\\n";
      buf.val = `${buf.val}${_p$4}`;
      return;
    }
    case 13: {
      const _p$5 = "\\r";
      buf.val = `${buf.val}${_p$5}`;
      return;
    }
    case 8: {
      const _p$6 = "\\b";
      buf.val = `${buf.val}${_p$6}`;
      return;
    }
    case 9: {
      const _p$7 = "\\t";
      buf.val = `${buf.val}${_p$7}`;
      return;
    }
    case 12: {
      const _p$8 = "\\f";
      buf.val = `${buf.val}${_p$8}`;
      return;
    }
    default: {
      const _p$9 = "\\u00";
      buf.val = `${buf.val}${_p$9}`;
      _M0MPB13StringBuilder13write__objectGsE(buf, _M0MPC14byte4Byte7to__hex(code & 255));
      return;
    }
  }
}
function _M0FPC14json14write__escaped(buf, str, escape_slash) {
  const first = _M0FPC14json13first__escape(str, escape_slash);
  if (first === str.length) {
    buf.val = `${buf.val}${str}`;
    return undefined;
  }
  let run_start = 0;
  const _bind = str.length;
  let _tmp = first;
  while (true) {
    const i = _tmp;
    if (i < _bind) {
      const code = str.charCodeAt(i);
      if (code === 34 || (code === 92 || (code < 32 || escape_slash && code === 47))) {
        const _bind$2 = run_start;
        const _bind$3 = str.length;
        const _bind$4 = _M0MPC16string6String28unsafe__exact__start__offset(str, 0, _bind$3, _bind$2);
        const _bind$5 = _M0MPC16string6String26unsafe__exact__end__offset(str, 0, _bind$4, _bind$3, i);
        _M0IPB13StringBuilderPB6Logger11write__view(buf, new _M0TPC16string10StringView(str, _bind$4, _bind$5));
        _M0FPC14json13write__escape(buf, code);
        run_start = i + 1 | 0;
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  const _bind$2 = run_start;
  const _bind$3 = str.length;
  const _bind$4 = _M0MPC16string6String28unsafe__exact__start__offset(str, 0, _bind$3, _bind$2);
  _M0IPB13StringBuilderPB6Logger11write__view(buf, new _M0TPC16string10StringView(str, _bind$4, _bind$3));
}
function _M0FPC14json13write__indent(buf, cache, level, indent) {
  while (true) {
    if (cache.len <= level) {
      if (cache.len >= 1) {
        const _bind = cache.len - 1 | 0;
        const _last = cache.buf[_bind];
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(cache, `${_last}${_M0MPC16string6String6repeat(" ", indent)}`);
      } else {
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(cache, "\n");
      }
      continue;
    } else {
      break;
    }
  }
  if (level < 0 || level >= cache.len) {
    $panic();
  }
  const _p = cache.buf[level];
  buf.val = `${buf.val}${_p}`;
}
function _M0MPC14json4Json17stringify_2einner(self, escape_slash, indent, replacer) {
  const buf = _M0MPB13StringBuilder21StringBuilder_2einner(0);
  const indent_cache = new _M0TPB5ArrayGsE([], 0);
  const stack = new _M0TPB5ArrayGRPC14json10WriteFrameE([], 0);
  let depth = 0;
  let _tmp = self;
  _L: while (true) {
    const x = _tmp;
    if (x === undefined) {
      if (stack.len === 0) {
        break;
      } else {
        const _bind = stack.len - 1 | 0;
        const _x = stack.buf[_bind];
        if (_x.$tag === 0) {
          const _Array = _x;
          const _arr = _Array._0;
          const _i = _Array._1;
          if (_i < _arr.len) {
            if (_i < 0 || _i >= _arr.len) {
              $panic();
            }
            const element = _arr.buf[_i];
            _Array._1 = _i + 1 | 0;
            if (_i > 0) {
              _M0IPB13StringBuilderPB6Logger11write__char(buf, 44);
              if (indent > 0) {
                _M0FPC14json13write__indent(buf, indent_cache, depth, indent);
              }
            }
            _tmp = element;
            continue;
          } else {
            depth = depth - 1 | 0;
            _M0MPC15array5Array3popGsE(stack);
            if (indent > 0) {
              _M0FPC14json13write__indent(buf, indent_cache, depth, indent);
            }
            _M0IPB13StringBuilderPB6Logger11write__char(buf, 93);
            _tmp = undefined;
            continue;
          }
        } else {
          const _Object = _x;
          const _iterator = _Object._0;
          const _first = _Object._1;
          const _bind$2 = _M0MPB4Iter4nextGUssEE(_iterator);
          if (_bind$2 === undefined) {
            depth = depth - 1 | 0;
            _M0MPC15array5Array3popGsE(stack);
            if (indent > 0 && !_first) {
              _M0FPC14json13write__indent(buf, indent_cache, depth, indent);
            }
            _M0IPB13StringBuilderPB6Logger11write__char(buf, 125);
            _tmp = undefined;
            continue;
          } else {
            const _Some = _bind$2;
            const _x$2 = _Some;
            const _k = _x$2._0;
            const _v = _x$2._1;
            let v2 = _v;
            if (replacer === undefined) {
            } else {
              const _Some$2 = replacer;
              const _replacer = _Some$2;
              const _func = _replacer.f;
              const _bind$3 = _func(_k, _v);
              if (_bind$3 === undefined) {
                _tmp = undefined;
                continue;
              } else {
                const _Some$3 = _bind$3;
                const _v$2 = _Some$3;
                v2 = _v$2;
              }
            }
            if (!_first) {
              _M0IPB13StringBuilderPB6Logger11write__char(buf, 44);
            }
            if (indent > 0) {
              _M0FPC14json13write__indent(buf, indent_cache, depth, indent);
            }
            _M0IPB13StringBuilderPB6Logger11write__char(buf, 34);
            _M0FPC14json14write__escaped(buf, _k, escape_slash);
            const _p = "\":";
            buf.val = `${buf.val}${_p}`;
            if (indent > 0) {
              _M0IPB13StringBuilderPB6Logger11write__char(buf, 32);
            }
            _Object._1 = false;
            _tmp = v2;
            continue;
          }
        }
      }
    } else {
      const _Some = x;
      const _value = _Some;
      switch (_value.$tag) {
        case 6: {
          const _Object = _value;
          const _members = _Object._0;
          if (_members.size === 0) {
            const _p = "{}";
            buf.val = `${buf.val}${_p}`;
          } else {
            depth = depth + 1 | 0;
            _M0IPB13StringBuilderPB6Logger11write__char(buf, 123);
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(stack, new _M0DTPC14json10WriteFrame6Object(_M0MPB3Map4iterGssE(_members), true));
          }
          break;
        }
        case 5: {
          const _Array = _value;
          const _arr = _Array._0;
          if (_arr.len === 0) {
            const _p = "[]";
            buf.val = `${buf.val}${_p}`;
          } else {
            depth = depth + 1 | 0;
            _M0IPB13StringBuilderPB6Logger11write__char(buf, 91);
            if (indent > 0) {
              _M0FPC14json13write__indent(buf, indent_cache, depth, indent);
            }
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(stack, new _M0DTPC14json10WriteFrame5Array(_arr, 0));
          }
          break;
        }
        case 4: {
          const _String = _value;
          const _s = _String._0;
          _M0IPB13StringBuilderPB6Logger11write__char(buf, 34);
          _M0FPC14json14write__escaped(buf, _s, escape_slash);
          _M0IPB13StringBuilderPB6Logger11write__char(buf, 34);
          break;
        }
        case 3: {
          const _Number = _value;
          const _n = _Number._0;
          const _repr = _Number._1;
          if (_repr === undefined) {
            if (!(_n >= _M0FPB18double__min__value && _n <= _M0FPB18double__max__value)) {
              _tmp = _M0MPC14json4Json4JsonGdE(_n);
              continue _L;
            } else {
              _M0MPB13StringBuilder13write__objectGdE(buf, _n);
            }
          } else {
            const _Some$2 = _repr;
            const _r = _Some$2;
            buf.val = `${buf.val}${_r}`;
          }
          break;
        }
        case 1: {
          const _p = "true";
          buf.val = `${buf.val}${_p}`;
          break;
        }
        case 2: {
          const _p$2 = "false";
          buf.val = `${buf.val}${_p$2}`;
          break;
        }
        default: {
          const _p$3 = "null";
          buf.val = `${buf.val}${_p$3}`;
        }
      }
      _tmp = undefined;
      continue;
    }
  }
  return buf.val;
}
function _M0FPC14math13math__pow__js(_tmp, _tmp$2) {
  return Math.pow(_tmp, _tmp$2);
}
function _M0FPC14math3pow(base, exponent) {
  if (base === 1) {
    return 1;
  }
  if (base === -1 && (exponent === _M0FPC16double8infinity || exponent === _M0FPC16double13neg__infinity)) {
    return 1;
  }
  return _M0FPC14math13math__pow__js(base, exponent);
}
function _M0IP27dootask7formula9TokenKindPB2Eq5equal(_x_984, _x_985) {
  switch (_x_984.$tag) {
    case 0: {
      const _Number = _x_984;
      const _$42$x0_986 = _Number._0;
      if (_x_985.$tag === 0) {
        const _Number$2 = _x_985;
        const _$42$y0_987 = _Number$2._0;
        return _$42$x0_986 === _$42$y0_987;
      } else {
        return false;
      }
    }
    case 1: {
      const _Str = _x_984;
      const _$42$x0_988 = _Str._0;
      if (_x_985.$tag === 1) {
        const _Str$2 = _x_985;
        const _$42$y0_989 = _Str$2._0;
        return _$42$x0_988 === _$42$y0_989;
      } else {
        return false;
      }
    }
    case 2: {
      const _Bool = _x_984;
      const _$42$x0_990 = _Bool._0;
      if (_x_985.$tag === 2) {
        const _Bool$2 = _x_985;
        const _$42$y0_991 = _Bool$2._0;
        return _$42$x0_990 === _$42$y0_991;
      } else {
        return false;
      }
    }
    case 3: {
      const _FieldRef = _x_984;
      const _$42$x0_992 = _FieldRef._0;
      if (_x_985.$tag === 3) {
        const _FieldRef$2 = _x_985;
        const _$42$y0_993 = _FieldRef$2._0;
        return _$42$x0_992 === _$42$y0_993;
      } else {
        return false;
      }
    }
    case 4: {
      const _Ident = _x_984;
      const _$42$x0_994 = _Ident._0;
      if (_x_985.$tag === 4) {
        const _Ident$2 = _x_985;
        const _$42$y0_995 = _Ident$2._0;
        return _$42$x0_994 === _$42$y0_995;
      } else {
        return false;
      }
    }
    case 5: {
      if (_x_985.$tag === 5) {
        return true;
      } else {
        return false;
      }
    }
    case 6: {
      if (_x_985.$tag === 6) {
        return true;
      } else {
        return false;
      }
    }
    case 7: {
      if (_x_985.$tag === 7) {
        return true;
      } else {
        return false;
      }
    }
    case 8: {
      if (_x_985.$tag === 8) {
        return true;
      } else {
        return false;
      }
    }
    case 9: {
      if (_x_985.$tag === 9) {
        return true;
      } else {
        return false;
      }
    }
    case 10: {
      if (_x_985.$tag === 10) {
        return true;
      } else {
        return false;
      }
    }
    case 11: {
      if (_x_985.$tag === 11) {
        return true;
      } else {
        return false;
      }
    }
    case 12: {
      if (_x_985.$tag === 12) {
        return true;
      } else {
        return false;
      }
    }
    case 13: {
      if (_x_985.$tag === 13) {
        return true;
      } else {
        return false;
      }
    }
    case 14: {
      if (_x_985.$tag === 14) {
        return true;
      } else {
        return false;
      }
    }
    case 15: {
      if (_x_985.$tag === 15) {
        return true;
      } else {
        return false;
      }
    }
    case 16: {
      if (_x_985.$tag === 16) {
        return true;
      } else {
        return false;
      }
    }
    case 17: {
      if (_x_985.$tag === 17) {
        return true;
      } else {
        return false;
      }
    }
    case 18: {
      if (_x_985.$tag === 18) {
        return true;
      } else {
        return false;
      }
    }
    case 19: {
      if (_x_985.$tag === 19) {
        return true;
      } else {
        return false;
      }
    }
    case 20: {
      if (_x_985.$tag === 20) {
        return true;
      } else {
        return false;
      }
    }
    case 21: {
      if (_x_985.$tag === 21) {
        return true;
      } else {
        return false;
      }
    }
    case 22: {
      if (_x_985.$tag === 22) {
        return true;
      } else {
        return false;
      }
    }
    default: {
      if (_x_985.$tag === 23) {
        return true;
      } else {
        return false;
      }
    }
  }
}
function _M0MP27dootask7formula12FormulaError7message(self) {
  switch (self.$tag) {
    case 0: {
      const _SyntaxError = self;
      const _pos = _SyntaxError._0;
      const _msg = _SyntaxError._1;
      const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p = "Syntax error at position ";
      _string_builder.val = `${_string_builder.val}${_p}`;
      _M0MPB13StringBuilder13write__objectGiE(_string_builder, _pos);
      const _p$2 = ": ";
      _string_builder.val = `${_string_builder.val}${_p$2}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder, _msg);
      return _string_builder.val;
    }
    case 1: {
      const _UnknownField = self;
      const _name = _UnknownField._0;
      const _string_builder$2 = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p$3 = "Unknown field: {";
      _string_builder$2.val = `${_string_builder$2.val}${_p$3}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder$2, _name);
      const _p$4 = "}";
      _string_builder$2.val = `${_string_builder$2.val}${_p$4}`;
      return _string_builder$2.val;
    }
    case 2: {
      const _UnknownFunc = self;
      const _name$2 = _UnknownFunc._0;
      const _string_builder$3 = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p$5 = "Unknown function: ";
      _string_builder$3.val = `${_string_builder$3.val}${_p$5}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder$3, _name$2);
      return _string_builder$3.val;
    }
    case 3: {
      const _TypeError = self;
      const _msg$2 = _TypeError._0;
      const _string_builder$4 = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p$6 = "Type error: ";
      _string_builder$4.val = `${_string_builder$4.val}${_p$6}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder$4, _msg$2);
      return _string_builder$4.val;
    }
    case 4: {
      return "Division by zero";
    }
    case 5: {
      const _CircularRef = self;
      const _cycle = _CircularRef._0;
      const joined = _M0MPC15array5Array4joinGsE(_cycle, _M0MP27dootask7formula12FormulaError7messageN6recordS2912);
      const _string_builder$5 = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p$7 = "Circular reference detected: ";
      _string_builder$5.val = `${_string_builder$5.val}${_p$7}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder$5, joined);
      return _string_builder$5.val;
    }
    default: {
      const _ArityError = self;
      const _func = _ArityError._0;
      const _expected = _ArityError._1;
      const _got = _ArityError._2;
      const _string_builder$6 = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p$8 = "Function ";
      _string_builder$6.val = `${_string_builder$6.val}${_p$8}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder$6, _func);
      const _p$9 = " expects ";
      _string_builder$6.val = `${_string_builder$6.val}${_p$9}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder$6, _expected);
      const _p$10 = " argument(s), got ";
      _string_builder$6.val = `${_string_builder$6.val}${_p$10}`;
      _M0MPB13StringBuilder13write__objectGiE(_string_builder$6, _got);
      return _string_builder$6.val;
    }
  }
}
function _M0MP27dootask7formula12FormulaError4code(self) {
  switch (self.$tag) {
    case 0: {
      return "SYNTAX_ERROR";
    }
    case 1: {
      return "UNKNOWN_FIELD";
    }
    case 2: {
      return "UNKNOWN_FUNC";
    }
    case 3: {
      return "TYPE_ERROR";
    }
    case 4: {
      return "DIV_BY_ZERO";
    }
    case 5: {
      return "CIRCULAR_REF";
    }
    default: {
      return "ARITY_ERROR";
    }
  }
}
function _M0MP27dootask7formula12FormulaError8to__json(self) {
  const _bind = [];
  const obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind, 0, 0), undefined);
  const _p = _M0MP27dootask7formula12FormulaError4code(self);
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "code", new _M0DTPC14json4Json6String(_p));
  const _p$2 = _M0MP27dootask7formula12FormulaError7message(self);
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "message", new _M0DTPC14json4Json6String(_p$2));
  switch (self.$tag) {
    case 0: {
      const _SyntaxError = self;
      const _pos = _SyntaxError._0;
      const _msg = _SyntaxError._1;
      const _p$3 = _pos + 0;
      const _p$4 = undefined;
      _M0MPB3Map3setGsRPC14json4JsonE(obj, "pos", new _M0DTPC14json4Json6Number(_p$3, _p$4));
      _M0MPB3Map3setGsRPC14json4JsonE(obj, "detail", new _M0DTPC14json4Json6String(_msg));
      break;
    }
    case 1: {
      const _UnknownField = self;
      const _name = _UnknownField._0;
      _M0MPB3Map3setGsRPC14json4JsonE(obj, "field", new _M0DTPC14json4Json6String(_name));
      break;
    }
    case 2: {
      const _UnknownFunc = self;
      const _name$2 = _UnknownFunc._0;
      _M0MPB3Map3setGsRPC14json4JsonE(obj, "func", new _M0DTPC14json4Json6String(_name$2));
      break;
    }
    case 3: {
      break;
    }
    case 4: {
      break;
    }
    case 5: {
      const _CircularRef = self;
      const _cycle = _CircularRef._0;
      const arr = new _M0TPB5ArrayGRPC14json4JsonE([], 0);
      const _bind$2 = _cycle.len;
      const _bind$3 = _cycle.buf;
      let _tmp = 0;
      while (true) {
        const _ = _tmp;
        if (_ < _bind$2) {
          const item = _bind$3[_];
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(arr, new _M0DTPC14json4Json6String(item));
          _tmp = _ + 1 | 0;
          continue;
        } else {
          break;
        }
      }
      _M0MPB3Map3setGsRPC14json4JsonE(obj, "cycle", new _M0DTPC14json4Json5Array(arr));
      break;
    }
    default: {
      const _ArityError = self;
      const _func = _ArityError._0;
      const _expected = _ArityError._1;
      const _got = _ArityError._2;
      _M0MPB3Map3setGsRPC14json4JsonE(obj, "func", new _M0DTPC14json4Json6String(_func));
      _M0MPB3Map3setGsRPC14json4JsonE(obj, "expected", new _M0DTPC14json4Json6String(_expected));
      const _p$5 = _got + 0;
      const _p$6 = undefined;
      _M0MPB3Map3setGsRPC14json4JsonE(obj, "got", new _M0DTPC14json4Json6Number(_p$5, _p$6));
    }
  }
  return new _M0DTPC14json4Json6Object(obj);
}
function _M0MP27dootask7formula5Value8to__json(self) {
  switch (self.$tag) {
    case 0: {
      return _M0DTPC14json4Json4Null__;
    }
    case 1: {
      const _Num = self;
      const _n = _Num._0;
      if (_n !== _n || (_n > _M0FPB18double__max__value || _n < _M0FPB18double__min__value)) {
        const _bind = [];
        const obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind, 0, 0), undefined);
        _M0MPB3Map3setGsRPC14json4JsonE(obj, "error", _M0MP27dootask7formula12FormulaError8to__json(_M0MP27dootask7formula5Value8to__jsonN6constrS2959));
        return new _M0DTPC14json4Json6Object(obj);
      } else {
        const normalized = _n === 0 ? 0 : _n;
        const _p = undefined;
        return new _M0DTPC14json4Json6Number(normalized, _p);
      }
    }
    case 2: {
      const _Str = self;
      const _s = _Str._0;
      return new _M0DTPC14json4Json6String(_s);
    }
    case 3: {
      const _Bool = self;
      const _b = _Bool._0;
      return _b ? _M0DTPC14json4Json4True__ : _M0DTPC14json4Json5False__;
    }
    default: {
      const _Err = self;
      const _e = _Err._0;
      const _bind = [];
      const obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind, 0, 0), undefined);
      _M0MPB3Map3setGsRPC14json4JsonE(obj, "error", _M0MP27dootask7formula12FormulaError8to__json(_e));
      return new _M0DTPC14json4Json6Object(obj);
    }
  }
}
function _M0MP27dootask7formula5Value10from__json(json) {
  switch (json.$tag) {
    case 0: {
      return _M0DTP27dootask7formula5Value5Empty__;
    }
    case 1: {
      return _M0MP27dootask7formula5Value10from__jsonN6constrS2974;
    }
    case 2: {
      return _M0MP27dootask7formula5Value10from__jsonN6constrS2975;
    }
    case 3: {
      const _Number = json;
      const _n = _Number._0;
      return new _M0DTP27dootask7formula5Value3Num(_n);
    }
    case 4: {
      const _String = json;
      const _s = _String._0;
      return new _M0DTP27dootask7formula5Value3Str(_s);
    }
    default: {
      return new _M0DTP27dootask7formula5Value3Str(_M0MPC14json4Json17stringify_2einner(json, false, 0, undefined));
    }
  }
}
function _M0FP27dootask7formula15row__from__json(json_str) {
  let parsed;
  let _try_err;
  _L: {
    _L$2: {
      const _bind = _M0FPC14json13parse_2einner(new _M0TPC16string10StringView(json_str, 0, json_str.length), 128, false, false);
      if (_bind.$tag === 1) {
        const _ok = _bind;
        parsed = _ok._0;
      } else {
        const _err = _bind;
        _try_err = _err._0;
        break _L$2;
      }
      break _L;
    }
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid row JSON: ";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGRPC14json10ParseErrorE(_string_builder, _try_err);
    return new _M0DTPB6ResultGRPB3MapGsRP27dootask7formula5ValueERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  if (parsed.$tag === 6) {
    const _Object = parsed;
    const _map = _Object._0;
    const _bind = [];
    const row = _M0MPB3Map3MapGsRP27dootask7formula5ValueE(new _M0TPB9ArrayViewGUsRP27dootask7formula5ValueEE(_bind, 0, 0), undefined);
    const _it = _M0MPB3Map5iter2GssE(_map);
    while (true) {
      const _bind$2 = _M0MPB5Iter24nextGssE(_it);
      if (_bind$2 === undefined) {
        break;
      } else {
        const _Some = _bind$2;
        const _x = _Some;
        const _k = _x._0;
        const _v = _x._1;
        _M0MPB3Map3setGsRP27dootask7formula5ValueE(row, _k, _M0MP27dootask7formula5Value10from__json(_v));
        continue;
      }
    }
    return new _M0DTPB6ResultGRPB3MapGsRP27dootask7formula5ValueERP27dootask7formula12FormulaErrorE2Ok(row);
  } else {
    return _M0FP27dootask7formula15row__from__jsonN6constrS2982;
  }
}
function _M0FP27dootask7formula14format__number(n) {
  if (n !== n) {
    return "NaN";
  }
  if (n > _M0FPB18double__max__value) {
    return "Infinity";
  }
  if (n < _M0FPB18double__min__value) {
    return "-Infinity";
  }
  const v = n === 0 ? 0 : n;
  return v === _M0MPC16double6Double5trunc(v) && Math.abs(v) < 1e+15 ? _M0MPC15int645Int6418to__string_2einner($i64_trunc_f64(v), 10) : String(v);
}
function _M0MP27dootask7formula5Value19to__display__string(self) {
  switch (self.$tag) {
    case 0: {
      return "";
    }
    case 1: {
      const _Num = self;
      const _n = _Num._0;
      return _M0FP27dootask7formula14format__number(_n);
    }
    case 2: {
      const _Str = self;
      return _Str._0;
    }
    case 3: {
      const _Bool = self;
      const _x = _Bool._0;
      if (_x === true) {
        return "TRUE";
      } else {
        return "FALSE";
      }
    }
    default: {
      const _Err = self;
      const _e = _Err._0;
      const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p = "#ERROR: ";
      _string_builder.val = `${_string_builder.val}${_p}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder, _M0MP27dootask7formula12FormulaError7message(_e));
      return _string_builder.val;
    }
  }
}
function _M0FP27dootask7formula21parse__number__string(raw) {
  const trimmed = _M0MPC16string10StringView9to__owned(_M0MPC16string6String4trim(raw, undefined));
  if (trimmed.length === 0) {
    return _M0DTPC16option6OptionGdE4None__;
  }
  let is_percent = false;
  const clean_buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
  const chars = _M0MPC16string6String9to__array(trimmed);
  const len = chars.len;
  let end = len;
  let _tmp;
  if (end > 0) {
    const _bind = end - 1 | 0;
    if (_bind < 0 || _bind >= chars.len) {
      $panic();
    }
    _tmp = chars.buf[_bind] === 37;
  } else {
    _tmp = false;
  }
  if (_tmp) {
    is_percent = true;
    end = end - 1 | 0;
  }
  let _tmp$2 = 0;
  while (true) {
    const i = _tmp$2;
    if (i < end) {
      _L: {
        if (i < 0 || i >= chars.len) {
          $panic();
        }
        const c = chars.buf[i];
        if (c === 44) {
          break _L;
        }
        _M0IPB13StringBuilderPB6Logger11write__char(clean_buf, c);
        break _L;
      }
      _tmp$2 = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  const clean = _M0MPC16string10StringView9to__owned(_M0MPC16string6String4trim(clean_buf.val, undefined));
  if (clean.length === 0) {
    return _M0DTPC16option6OptionGdE4None__;
  }
  let parsed;
  let _try_err;
  _L: {
    _L$2: {
      const _bind = _M0FPC28internal7strconv13parse__double(new _M0TPC16string10StringView(clean, 0, clean.length));
      if (_bind.$tag === 1) {
        const _ok = _bind;
        parsed = _ok._0;
      } else {
        const _err = _bind;
        _try_err = _err._0;
        break _L$2;
      }
      break _L;
    }
    return _M0DTPC16option6OptionGdE4None__;
  }
  if (parsed !== parsed || (parsed > _M0FPB18double__max__value || parsed < _M0FPB18double__min__value)) {
    return _M0DTPC16option6OptionGdE4None__;
  }
  return new _M0DTPC16option6OptionGdE4Some(is_percent ? parsed / 100 : parsed);
}
function _M0MP27dootask7formula5Value10to__number(self) {
  switch (self.$tag) {
    case 0: {
      return _M0MP27dootask7formula5Value10to__numberN6constrS3026;
    }
    case 1: {
      const _Num = self;
      const _n = _Num._0;
      return new _M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE2Ok(_n);
    }
    case 3: {
      const _Bool = self;
      const _x = _Bool._0;
      if (_x === true) {
        return _M0MP27dootask7formula5Value10to__numberN6constrS3027;
      } else {
        return _M0MP27dootask7formula5Value10to__numberN6constrS3028;
      }
    }
    case 2: {
      const _Str = self;
      const _s = _Str._0;
      const _bind = _M0MPC16string6String4trim(_s, undefined);
      if ((_bind.end - _bind.start | 0) === 0) {
        return _M0MP27dootask7formula5Value10to__numberN6constrS3029;
      } else {
        const _bind$2 = _M0FP27dootask7formula21parse__number__string(_s);
        if (_bind$2.$tag === 1) {
          const _Some = _bind$2;
          const _n$2 = _Some._0;
          return new _M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE2Ok(_n$2);
        } else {
          const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
          const _p = "Cannot convert string '";
          _string_builder.val = `${_string_builder.val}${_p}`;
          _M0MPB13StringBuilder13write__objectGsE(_string_builder, _s);
          const _p$2 = "' to number";
          _string_builder.val = `${_string_builder.val}${_p$2}`;
          return new _M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
        }
      }
    }
    default: {
      const _Err = self;
      const _e = _Err._0;
      return new _M0DTPB6ResultGdRP27dootask7formula12FormulaErrorE3Err(_e);
    }
  }
}
function _M0MP27dootask7formula5Value8to__bool(self) {
  switch (self.$tag) {
    case 0: {
      return _M0MP27dootask7formula5Value8to__boolN6constrS3044;
    }
    case 3: {
      const _Bool = self;
      const _b = _Bool._0;
      return new _M0DTPB6ResultGbRP27dootask7formula12FormulaErrorE2Ok(_b);
    }
    case 1: {
      const _Num = self;
      const _n = _Num._0;
      return new _M0DTPB6ResultGbRP27dootask7formula12FormulaErrorE2Ok(_n !== 0 && !(_n !== _n));
    }
    case 2: {
      const _Str = self;
      const _s = _Str._0;
      return new _M0DTPB6ResultGbRP27dootask7formula12FormulaErrorE2Ok(_s.length > 0);
    }
    default: {
      const _Err = self;
      const _e = _Err._0;
      return new _M0DTPB6ResultGbRP27dootask7formula12FormulaErrorE3Err(_e);
    }
  }
}
function _M0MP27dootask7formula16ValidationResult8to__json(self) {
  const _bind = [];
  const obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind, 0, 0), undefined);
  const _p = self.valid;
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "valid", _p ? _M0DTPC14json4Json4True__ : _M0DTPC14json4Json5False__);
  const err_arr = new _M0TPB5ArrayGRPC14json4JsonE([], 0);
  const _bind$2 = self.errors;
  const _bind$3 = _bind$2.len;
  const _bind$4 = _bind$2.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind$3) {
      const e = _bind$4[_];
      _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(err_arr, _M0MP27dootask7formula12FormulaError8to__json(e));
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "errors", new _M0DTPC14json4Json5Array(err_arr));
  const dep_arr = new _M0TPB5ArrayGRPC14json4JsonE([], 0);
  const _bind$5 = self.dependencies;
  const _bind$6 = _bind$5.len;
  const _bind$7 = _bind$5.buf;
  let _tmp$2 = 0;
  while (true) {
    const _ = _tmp$2;
    if (_ < _bind$6) {
      const d = _bind$7[_];
      _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(dep_arr, new _M0DTPC14json4Json6String(d));
      _tmp$2 = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "dependencies", new _M0DTPC14json4Json5Array(dep_arr));
  return new _M0DTPC14json4Json6Object(obj);
}
function _M0FP27dootask7formula19lookup__func__arity(upper_name) {
  _L: {
    _L$2: {
      _L$3: {
        _L$4: {
          _L$5: {
            _L$6: {
              _L$7: {
                _L$8: {
                  _L$9: {
                    _L$10: {
                      _L$11: {
                        _L$12: {
                          switch (upper_name) {
                            case "SUM": {
                              break _L$12;
                            }
                            case "AVG": {
                              break _L$12;
                            }
                            case "AVERAGE": {
                              break _L$12;
                            }
                            case "MIN": {
                              break _L$12;
                            }
                            case "MAX": {
                              break _L$12;
                            }
                            case "COUNT": {
                              break _L$12;
                            }
                            case "COUNTA": {
                              break _L$12;
                            }
                            case "ROUND": {
                              break _L$11;
                            }
                            case "FLOOR": {
                              break _L$11;
                            }
                            case "CEIL": {
                              break _L$11;
                            }
                            case "CEILING": {
                              break _L$11;
                            }
                            case "ABS": {
                              break _L$10;
                            }
                            case "INT": {
                              break _L$10;
                            }
                            case "SQRT": {
                              break _L$10;
                            }
                            case "MOD": {
                              break _L$9;
                            }
                            case "POWER": {
                              break _L$9;
                            }
                            case "IF": {
                              return _M0FP27dootask7formula19lookup__func__arityN6constrS3096;
                            }
                            case "IFS": {
                              return _M0FP27dootask7formula19lookup__func__arityN6constrS3098;
                            }
                            case "AND": {
                              break _L$8;
                            }
                            case "OR": {
                              break _L$8;
                            }
                            case "COALESCE": {
                              break _L$8;
                            }
                            case "IFBLANK": {
                              break _L$8;
                            }
                            case "NOT": {
                              break _L$7;
                            }
                            case "EMPTY": {
                              break _L$7;
                            }
                            case "ISBLANK": {
                              break _L$7;
                            }
                            case "IFERROR": {
                              return _M0FP27dootask7formula19lookup__func__arityN6constrS3100;
                            }
                            case "SWITCH": {
                              return _M0FP27dootask7formula19lookup__func__arityN6constrS3102;
                            }
                            case "CONCAT": {
                              break _L$6;
                            }
                            case "CONCATENATE": {
                              break _L$6;
                            }
                            case "LEN": {
                              break _L$5;
                            }
                            case "UPPER": {
                              break _L$5;
                            }
                            case "LOWER": {
                              break _L$5;
                            }
                            case "TRIM": {
                              break _L$5;
                            }
                            case "VALUE": {
                              break _L$5;
                            }
                            case "LEFT": {
                              break _L$4;
                            }
                            case "RIGHT": {
                              break _L$4;
                            }
                            case "TEXT": {
                              break _L$4;
                            }
                            case "CONTAINS": {
                              return _M0FP27dootask7formula19lookup__func__arityN6constrS3104;
                            }
                            case "MID": {
                              return _M0FP27dootask7formula19lookup__func__arityN6constrS3106;
                            }
                            case "REPLACE": {
                              return _M0FP27dootask7formula19lookup__func__arityN6constrS3108;
                            }
                            case "SUBSTITUTE": {
                              return _M0FP27dootask7formula19lookup__func__arityN6constrS3110;
                            }
                            case "SPLIT": {
                              return _M0FP27dootask7formula19lookup__func__arityN6constrS3112;
                            }
                            case "TODAY": {
                              break _L$3;
                            }
                            case "NOW": {
                              break _L$3;
                            }
                            case "YEAR": {
                              break _L$2;
                            }
                            case "MONTH": {
                              break _L$2;
                            }
                            case "DAY": {
                              break _L$2;
                            }
                            case "FORMAT_DATE": {
                              return _M0FP27dootask7formula19lookup__func__arityN6constrS3114;
                            }
                            case "DATEDIF": {
                              break _L;
                            }
                            case "DATEADD": {
                              break _L;
                            }
                            default: {
                              return undefined;
                            }
                          }
                        }
                        return _M0FP27dootask7formula19lookup__func__arityN6constrS3094;
                      }
                      return _M0FP27dootask7formula19lookup__func__arityN6constrS3092;
                    }
                    return _M0FP27dootask7formula19lookup__func__arityN6constrS3090;
                  }
                  return _M0FP27dootask7formula19lookup__func__arityN6constrS3088;
                }
                return _M0FP27dootask7formula19lookup__func__arityN6constrS3086;
              }
              return _M0FP27dootask7formula19lookup__func__arityN6constrS3084;
            }
            return _M0FP27dootask7formula19lookup__func__arityN6constrS3082;
          }
          return _M0FP27dootask7formula19lookup__func__arityN6constrS3080;
        }
        return _M0FP27dootask7formula19lookup__func__arityN6constrS3078;
      }
      return _M0FP27dootask7formula19lookup__func__arityN6constrS3076;
    }
    return _M0FP27dootask7formula19lookup__func__arityN6constrS3074;
  }
  return _M0FP27dootask7formula19lookup__func__arityN6constrS3072;
}
function _M0MP27dootask7formula9AritySpec8describe(self) {
  switch (self.$tag) {
    case 0: {
      const _Exact = self;
      const _n = _Exact._0;
      return _M0MPC13int3Int18to__string_2einner(_n, 10);
    }
    case 1: {
      const _Range = self;
      const _lo = _Range._0;
      const _hi = _Range._1;
      const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      _M0MPB13StringBuilder13write__objectGiE(_string_builder, _lo);
      const _p = "..";
      _string_builder.val = `${_string_builder.val}${_p}`;
      _M0MPB13StringBuilder13write__objectGiE(_string_builder, _hi);
      return _string_builder.val;
    }
    case 2: {
      const _Min = self;
      const _lo$2 = _Min._0;
      const _string_builder$2 = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p$2 = ">=";
      _string_builder$2.val = `${_string_builder$2.val}${_p$2}`;
      _M0MPB13StringBuilder13write__objectGiE(_string_builder$2, _lo$2);
      return _string_builder$2.val;
    }
    default: {
      const _EvenMin = self;
      const _lo$3 = _EvenMin._0;
      const _string_builder$3 = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p$3 = "even (>=";
      _string_builder$3.val = `${_string_builder$3.val}${_p$3}`;
      _M0MPB13StringBuilder13write__objectGiE(_string_builder$3, _lo$3);
      const _p$4 = ")";
      _string_builder$3.val = `${_string_builder$3.val}${_p$4}`;
      return _string_builder$3.val;
    }
  }
}
function _M0MP27dootask7formula9AritySpec7matches(self, count) {
  switch (self.$tag) {
    case 0: {
      const _Exact = self;
      const _n = _Exact._0;
      return count === _n;
    }
    case 1: {
      const _Range = self;
      const _lo = _Range._0;
      const _hi = _Range._1;
      return count >= _lo && count <= _hi;
    }
    case 2: {
      const _Min = self;
      const _lo$2 = _Min._0;
      return count >= _lo$2;
    }
    default: {
      const _EvenMin = self;
      const _lo$3 = _EvenMin._0;
      return count >= _lo$3 && (count % 2 | 0) === 0;
    }
  }
}
function _M0FP27dootask7formula20validate__expr__node(expr, field_set, errors, seen_deps, deps) {
  let _tmp = expr;
  _L: while (true) {
    const expr$2 = _tmp;
    switch (expr$2.$tag) {
      case 0: {
        return;
      }
      case 1: {
        return;
      }
      case 2: {
        return;
      }
      case 3: {
        const _FieldRef = expr$2;
        const _name = _FieldRef._0;
        if (!_M0MPB3Map8containsGsbE(seen_deps, _name)) {
          _M0MPB3Map3setGsbE(seen_deps, _name, true);
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(deps, _name);
        }
        if (!_M0MPB3Map8containsGsbE(field_set, _name)) {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(errors, new _M0DTP27dootask7formula12FormulaError12UnknownField(_name));
          return;
        } else {
          return;
        }
      }
      case 4: {
        const _UnaryOp = expr$2;
        const _inner = _UnaryOp._1;
        _tmp = _inner;
        continue _L;
      }
      case 5: {
        const _BinaryOp = expr$2;
        const _left = _BinaryOp._1;
        const _right = _BinaryOp._2;
        _M0FP27dootask7formula20validate__expr__node(_left, field_set, errors, seen_deps, deps);
        _tmp = _right;
        continue _L;
      }
      default: {
        const _FuncCall = expr$2;
        const _name$2 = _FuncCall._0;
        const _args = _FuncCall._1;
        const _bind = _M0FP27dootask7formula19lookup__func__arity(_name$2);
        if (_bind === undefined) {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(errors, new _M0DTP27dootask7formula12FormulaError11UnknownFunc(_name$2));
        } else {
          const _Some = _bind;
          const _spec = _Some;
          if (!_M0MP27dootask7formula9AritySpec7matches(_spec, _args.len)) {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(errors, new _M0DTP27dootask7formula12FormulaError10ArityError(_name$2, _M0MP27dootask7formula9AritySpec8describe(_spec), _args.len));
          }
        }
        const _bind$2 = _args.len;
        const _bind$3 = _args.buf;
        let _tmp$2 = 0;
        while (true) {
          const _ = _tmp$2;
          if (_ < _bind$2) {
            const arg = _bind$3[_];
            _M0FP27dootask7formula20validate__expr__node(arg, field_set, errors, seen_deps, deps);
            _tmp$2 = _ + 1 | 0;
            continue;
          } else {
            return;
          }
        }
      }
    }
  }
}
function _M0FP27dootask7formula16ascii__to__upper(s) {
  const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
  const _bind = s.length;
  let _tmp = 0;
  while (true) {
    const _string_index = _tmp;
    if (_string_index < _bind) {
      let _decoded_next_string_index;
      let _decoded_char;
      _L: {
        const _bind$2 = s.charCodeAt(_string_index);
        if (_bind$2 >= 55296 && _bind$2 <= 56319 && (_string_index + 1 | 0) < _bind) {
          const _bind$3 = s.charCodeAt(_string_index + 1 | 0);
          if (_bind$3 >= 56320 && _bind$3 <= 57343) {
            const _tmp$2 = _string_index + 2 | 0;
            const _p = (((Math.imul(_bind$2 - 55296 | 0, 1024) | 0) + _bind$3 | 0) - 56320 | 0) + 65536 | 0;
            _decoded_next_string_index = _tmp$2;
            _decoded_char = _p;
            break _L;
          } else {
            const _tmp$2 = _string_index + 1 | 0;
            const _p = _bind$2;
            _decoded_next_string_index = _tmp$2;
            _decoded_char = _p;
            break _L;
          }
        } else {
          const _tmp$2 = _string_index + 1 | 0;
          const _p = _bind$2;
          _decoded_next_string_index = _tmp$2;
          _decoded_char = _p;
          break _L;
        }
      }
      if (_decoded_char >= 97 && _decoded_char <= 122) {
        _M0IPB13StringBuilderPB6Logger11write__char(buf, _decoded_char - 32 | 0);
      } else {
        _M0IPB13StringBuilderPB6Logger11write__char(buf, _decoded_char);
      }
      _tmp = _decoded_next_string_index;
      continue;
    } else {
      break;
    }
  }
  return buf.val;
}
function _M0FP27dootask7formula16is__ascii__digit(c) {
  return c >= 48 && c <= 57;
}
function _M0FP27dootask7formula15is__ident__cont(c) {
  return c >= 97 && c <= 122 ? true : c >= 65 && c <= 90 ? true : c >= 48 && c <= 57 ? true : c === 95;
}
function _M0FP27dootask7formula16is__ident__start(c) {
  return c >= 97 && c <= 122 ? true : c >= 65 && c <= 90 ? true : c === 95;
}
function _M0FP27dootask7formula6is__ws(c) {
  return c === 32 || (c === 9 || (c === 13 || (c === 10 || c === 12288)));
}
function _M0FP27dootask7formula8tokenize(input) {
  const chars = _M0MPC16string6String9to__array(input);
  const len = chars.len;
  const tokens = new _M0TPB5ArrayGRP27dootask7formula5TokenE([], 0);
  let i = 0;
  while (true) {
    if (i < len) {
      const _bind = i;
      if (_bind < 0 || _bind >= chars.len) {
        $panic();
      }
      const c = chars.buf[_bind];
      if (_M0FP27dootask7formula6is__ws(c)) {
        i = i + 1 | 0;
        continue;
      }
      const start = i;
      let _tmp;
      if (_M0FP27dootask7formula16is__ascii__digit(c)) {
        _tmp = true;
      } else {
        let _tmp$2;
        if (c === 46) {
          let _tmp$3;
          if ((i + 1 | 0) < len) {
            const _bind$2 = i + 1 | 0;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _tmp$3 = _M0FP27dootask7formula16is__ascii__digit(chars.buf[_bind$2]);
          } else {
            _tmp$3 = false;
          }
          _tmp$2 = _tmp$3;
        } else {
          _tmp$2 = false;
        }
        _tmp = _tmp$2;
      }
      if (_tmp) {
        const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
        let has_dot = false;
        while (true) {
          let _tmp$2;
          if (i < len) {
            const _bind$2 = i;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _tmp$2 = _M0FP27dootask7formula16is__ascii__digit(chars.buf[_bind$2]);
          } else {
            _tmp$2 = false;
          }
          if (_tmp$2) {
            const _bind$2 = i;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _M0IPB13StringBuilderPB6Logger11write__char(buf, chars.buf[_bind$2]);
            i = i + 1 | 0;
            continue;
          } else {
            break;
          }
        }
        let _tmp$2;
        if (i < len) {
          const _bind$2 = i;
          if (_bind$2 < 0 || _bind$2 >= chars.len) {
            $panic();
          }
          _tmp$2 = chars.buf[_bind$2] === 46;
        } else {
          _tmp$2 = false;
        }
        if (_tmp$2) {
          has_dot = true;
          _M0IPB13StringBuilderPB6Logger11write__char(buf, 46);
          i = i + 1 | 0;
          while (true) {
            let _tmp$3;
            if (i < len) {
              const _bind$2 = i;
              if (_bind$2 < 0 || _bind$2 >= chars.len) {
                $panic();
              }
              _tmp$3 = _M0FP27dootask7formula16is__ascii__digit(chars.buf[_bind$2]);
            } else {
              _tmp$3 = false;
            }
            if (_tmp$3) {
              const _bind$2 = i;
              if (_bind$2 < 0 || _bind$2 >= chars.len) {
                $panic();
              }
              _M0IPB13StringBuilderPB6Logger11write__char(buf, chars.buf[_bind$2]);
              i = i + 1 | 0;
              continue;
            } else {
              break;
            }
          }
        }
        let _tmp$3;
        if (i < len) {
          let _tmp$4;
          const _bind$2 = i;
          if (_bind$2 < 0 || _bind$2 >= chars.len) {
            $panic();
          }
          if (chars.buf[_bind$2] === 46) {
            _tmp$4 = has_dot;
          } else {
            _tmp$4 = false;
          }
          _tmp$3 = _tmp$4;
        } else {
          _tmp$3 = false;
        }
        if (_tmp$3) {
          return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(i, "Unexpected '.' in number literal"));
        }
        let _tmp$4;
        if (i < len) {
          let _tmp$5;
          const _bind$2 = i;
          if (_bind$2 < 0 || _bind$2 >= chars.len) {
            $panic();
          }
          if (chars.buf[_bind$2] === 101) {
            _tmp$5 = true;
          } else {
            const _bind$3 = i;
            if (_bind$3 < 0 || _bind$3 >= chars.len) {
              $panic();
            }
            _tmp$5 = chars.buf[_bind$3] === 69;
          }
          _tmp$4 = _tmp$5;
        } else {
          _tmp$4 = false;
        }
        if (_tmp$4) {
          const _bind$2 = i;
          if (_bind$2 < 0 || _bind$2 >= chars.len) {
            $panic();
          }
          _M0IPB13StringBuilderPB6Logger11write__char(buf, chars.buf[_bind$2]);
          i = i + 1 | 0;
          let _tmp$5;
          if (i < len) {
            let _tmp$6;
            const _bind$3 = i;
            if (_bind$3 < 0 || _bind$3 >= chars.len) {
              $panic();
            }
            if (chars.buf[_bind$3] === 43) {
              _tmp$6 = true;
            } else {
              const _bind$4 = i;
              if (_bind$4 < 0 || _bind$4 >= chars.len) {
                $panic();
              }
              _tmp$6 = chars.buf[_bind$4] === 45;
            }
            _tmp$5 = _tmp$6;
          } else {
            _tmp$5 = false;
          }
          if (_tmp$5) {
            const _bind$3 = i;
            if (_bind$3 < 0 || _bind$3 >= chars.len) {
              $panic();
            }
            _M0IPB13StringBuilderPB6Logger11write__char(buf, chars.buf[_bind$3]);
            i = i + 1 | 0;
          }
          const exp_start = i;
          while (true) {
            let _tmp$6;
            if (i < len) {
              const _bind$3 = i;
              if (_bind$3 < 0 || _bind$3 >= chars.len) {
                $panic();
              }
              _tmp$6 = _M0FP27dootask7formula16is__ascii__digit(chars.buf[_bind$3]);
            } else {
              _tmp$6 = false;
            }
            if (_tmp$6) {
              const _bind$3 = i;
              if (_bind$3 < 0 || _bind$3 >= chars.len) {
                $panic();
              }
              _M0IPB13StringBuilderPB6Logger11write__char(buf, chars.buf[_bind$3]);
              i = i + 1 | 0;
              continue;
            } else {
              break;
            }
          }
          if (i === exp_start) {
            return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(start, "Invalid exponent in number literal"));
          }
        }
        const num_str = buf.val;
        let parsed;
        let _try_err;
        _L: {
          _L$2: {
            const _bind$2 = _M0FPC28internal7strconv13parse__double(new _M0TPC16string10StringView(num_str, 0, num_str.length));
            if (_bind$2.$tag === 1) {
              const _ok = _bind$2;
              parsed = _ok._0;
            } else {
              const _err = _bind$2;
              _try_err = _err._0;
              break _L$2;
            }
            break _L;
          }
          const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
          const _p = "Invalid number '";
          _string_builder.val = `${_string_builder.val}${_p}`;
          _M0MPB13StringBuilder13write__objectGsE(_string_builder, num_str);
          const _p$2 = "'";
          _string_builder.val = `${_string_builder.val}${_p$2}`;
          return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(start, _string_builder.val));
        }
        if (parsed !== parsed || (parsed > _M0FPB18double__max__value || parsed < _M0FPB18double__min__value)) {
          const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
          const _p = "Number out of range '";
          _string_builder.val = `${_string_builder.val}${_p}`;
          _M0MPB13StringBuilder13write__objectGsE(_string_builder, num_str);
          const _p$2 = "'";
          _string_builder.val = `${_string_builder.val}${_p$2}`;
          return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(start, _string_builder.val));
        }
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(new _M0DTP27dootask7formula9TokenKind6Number(parsed), start));
        continue;
      }
      if (c === 34 || c === 39) {
        i = i + 1 | 0;
        const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
        let closed = false;
        while (true) {
          if (i < len) {
            const _bind$2 = i;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            const ch = chars.buf[_bind$2];
            if (ch === 92) {
              if ((i + 1 | 0) >= len) {
                return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(start, "Unterminated escape sequence in string"));
              }
              const _bind$3 = i + 1 | 0;
              if (_bind$3 < 0 || _bind$3 >= chars.len) {
                $panic();
              }
              const next_ch = chars.buf[_bind$3];
              switch (next_ch) {
                case 110: {
                  _M0IPB13StringBuilderPB6Logger11write__char(buf, 10);
                  break;
                }
                case 114: {
                  _M0IPB13StringBuilderPB6Logger11write__char(buf, 13);
                  break;
                }
                case 116: {
                  _M0IPB13StringBuilderPB6Logger11write__char(buf, 9);
                  break;
                }
                case 92: {
                  _M0IPB13StringBuilderPB6Logger11write__char(buf, 92);
                  break;
                }
                case 34: {
                  _M0IPB13StringBuilderPB6Logger11write__char(buf, 34);
                  break;
                }
                case 39: {
                  _M0IPB13StringBuilderPB6Logger11write__char(buf, 39);
                  break;
                }
                case 48: {
                  _M0IPB13StringBuilderPB6Logger11write__char(buf, 0);
                  break;
                }
                default: {
                  _M0IPB13StringBuilderPB6Logger11write__char(buf, next_ch);
                }
              }
              i = i + 2 | 0;
            } else {
              if (ch === c) {
                i = i + 1 | 0;
                closed = true;
                break;
              } else {
                _M0IPB13StringBuilderPB6Logger11write__char(buf, ch);
                i = i + 1 | 0;
              }
            }
            continue;
          } else {
            break;
          }
        }
        if (!closed) {
          return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(start, "Unterminated string literal"));
        }
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(new _M0DTP27dootask7formula9TokenKind3Str(buf.val), start));
        continue;
      }
      if (c === 123) {
        i = i + 1 | 0;
        const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
        let closed = false;
        while (true) {
          if (i < len) {
            const _bind$2 = i;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            const ch = chars.buf[_bind$2];
            let _tmp$2;
            if (ch === 92) {
              let _tmp$3;
              if ((i + 1 | 0) < len) {
                let _tmp$4;
                const _bind$3 = i + 1 | 0;
                if (_bind$3 < 0 || _bind$3 >= chars.len) {
                  $panic();
                }
                if (chars.buf[_bind$3] === 125) {
                  _tmp$4 = true;
                } else {
                  const _bind$4 = i + 1 | 0;
                  if (_bind$4 < 0 || _bind$4 >= chars.len) {
                    $panic();
                  }
                  _tmp$4 = chars.buf[_bind$4] === 92;
                }
                _tmp$3 = _tmp$4;
              } else {
                _tmp$3 = false;
              }
              _tmp$2 = _tmp$3;
            } else {
              _tmp$2 = false;
            }
            if (_tmp$2) {
              const _bind$3 = i + 1 | 0;
              if (_bind$3 < 0 || _bind$3 >= chars.len) {
                $panic();
              }
              _M0IPB13StringBuilderPB6Logger11write__char(buf, chars.buf[_bind$3]);
              i = i + 2 | 0;
            } else {
              if (ch === 125) {
                i = i + 1 | 0;
                closed = true;
                break;
              } else {
                _M0IPB13StringBuilderPB6Logger11write__char(buf, ch);
                i = i + 1 | 0;
              }
            }
            continue;
          } else {
            break;
          }
        }
        if (!closed) {
          return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(start, "Unterminated field reference '{'"));
        }
        const name = buf.val;
        if (name.length === 0) {
          return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(start, "Empty field reference '{}'"));
        }
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(new _M0DTP27dootask7formula9TokenKind8FieldRef(name), start));
        continue;
      }
      if (_M0FP27dootask7formula16is__ident__start(c)) {
        const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
        while (true) {
          let _tmp$2;
          if (i < len) {
            const _bind$2 = i;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _tmp$2 = _M0FP27dootask7formula15is__ident__cont(chars.buf[_bind$2]);
          } else {
            _tmp$2 = false;
          }
          if (_tmp$2) {
            const _bind$2 = i;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _M0IPB13StringBuilderPB6Logger11write__char(buf, chars.buf[_bind$2]);
            i = i + 1 | 0;
            continue;
          } else {
            break;
          }
        }
        const raw = buf.val;
        const upper = _M0FP27dootask7formula16ascii__to__upper(raw);
        if (upper === "TRUE") {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0FP27dootask7formula8tokenizeN6constrS3191, start));
        } else {
          if (upper === "FALSE") {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0FP27dootask7formula8tokenizeN6constrS3192, start));
          } else {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(new _M0DTP27dootask7formula9TokenKind5Ident(upper), start));
          }
        }
        continue;
      }
      switch (c) {
        case 43: {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind4Plus__, start));
          i = i + 1 | 0;
          break;
        }
        case 45: {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind5Minus__, start));
          i = i + 1 | 0;
          break;
        }
        case 42: {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind4Star__, start));
          i = i + 1 | 0;
          break;
        }
        case 47: {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind5Slash__, start));
          i = i + 1 | 0;
          break;
        }
        case 37: {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind7Percent__, start));
          i = i + 1 | 0;
          break;
        }
        case 40: {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind6LParen__, start));
          i = i + 1 | 0;
          break;
        }
        case 41: {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind6RParen__, start));
          i = i + 1 | 0;
          break;
        }
        case 44: {
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind5Comma__, start));
          i = i + 1 | 0;
          break;
        }
        case 38: {
          let _tmp$2;
          if ((i + 1 | 0) < len) {
            const _bind$2 = i + 1 | 0;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _tmp$2 = chars.buf[_bind$2] === 38;
          } else {
            _tmp$2 = false;
          }
          if (_tmp$2) {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind6AndAnd__, start));
            i = i + 2 | 0;
          } else {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind3Amp__, start));
            i = i + 1 | 0;
          }
          break;
        }
        case 124: {
          let _tmp$3;
          if ((i + 1 | 0) < len) {
            const _bind$2 = i + 1 | 0;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _tmp$3 = chars.buf[_bind$2] === 124;
          } else {
            _tmp$3 = false;
          }
          if (_tmp$3) {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind4OrOr__, start));
            i = i + 2 | 0;
          } else {
            return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(start, "Unexpected '|', did you mean '||' ?"));
          }
          break;
        }
        case 61: {
          let _tmp$4;
          if ((i + 1 | 0) < len) {
            const _bind$2 = i + 1 | 0;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _tmp$4 = chars.buf[_bind$2] === 61;
          } else {
            _tmp$4 = false;
          }
          if (_tmp$4) {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind2Eq__, start));
            i = i + 2 | 0;
          } else {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind2Eq__, start));
            i = i + 1 | 0;
          }
          break;
        }
        case 33: {
          let _tmp$5;
          if ((i + 1 | 0) < len) {
            const _bind$2 = i + 1 | 0;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _tmp$5 = chars.buf[_bind$2] === 61;
          } else {
            _tmp$5 = false;
          }
          if (_tmp$5) {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind3Neq__, start));
            i = i + 2 | 0;
          } else {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind4Bang__, start));
            i = i + 1 | 0;
          }
          break;
        }
        case 60: {
          let _tmp$6;
          if ((i + 1 | 0) < len) {
            const _bind$2 = i + 1 | 0;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _tmp$6 = chars.buf[_bind$2] === 61;
          } else {
            _tmp$6 = false;
          }
          if (_tmp$6) {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind3Lte__, start));
            i = i + 2 | 0;
          } else {
            let _tmp$7;
            if ((i + 1 | 0) < len) {
              const _bind$2 = i + 1 | 0;
              if (_bind$2 < 0 || _bind$2 >= chars.len) {
                $panic();
              }
              _tmp$7 = chars.buf[_bind$2] === 62;
            } else {
              _tmp$7 = false;
            }
            if (_tmp$7) {
              _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind3Neq__, start));
              i = i + 2 | 0;
            } else {
              _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind2Lt__, start));
              i = i + 1 | 0;
            }
          }
          break;
        }
        case 62: {
          let _tmp$7;
          if ((i + 1 | 0) < len) {
            const _bind$2 = i + 1 | 0;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _tmp$7 = chars.buf[_bind$2] === 61;
          } else {
            _tmp$7 = false;
          }
          if (_tmp$7) {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind3Gte__, start));
            i = i + 2 | 0;
          } else {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind2Gt__, start));
            i = i + 1 | 0;
          }
          break;
        }
        default: {
          const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
          const _p = "Unexpected character '";
          _string_builder.val = `${_string_builder.val}${_p}`;
          _M0MPB13StringBuilder13write__objectGcE(_string_builder, c);
          const _p$2 = "'";
          _string_builder.val = `${_string_builder.val}${_p$2}`;
          return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(start, _string_builder.val));
        }
      }
      continue;
    } else {
      break;
    }
  }
  _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(tokens, new _M0TP27dootask7formula5Token(_M0DTP27dootask7formula9TokenKind3Eof__, len));
  return new _M0DTPB6ResultGRPB5ArrayGRP27dootask7formula5TokenERP27dootask7formula12FormulaErrorE2Ok(tokens);
}
function _M0MP27dootask7formula6Parser4peek(self) {
  if (self.idx < self.tokens.len) {
    const _bind = self.tokens;
    const _bind$2 = self.idx;
    if (_bind$2 < 0 || _bind$2 >= _bind.len) {
      $panic();
    }
    return _bind.buf[_bind$2];
  } else {
    const _bind = self.tokens;
    const _bind$2 = self.tokens.len - 1 | 0;
    if (_bind$2 < 0 || _bind$2 >= _bind.len) {
      $panic();
    }
    return _bind.buf[_bind$2];
  }
}
function _M0MP27dootask7formula6Parser7advance(self) {
  const tok = _M0MP27dootask7formula6Parser4peek(self);
  if (self.idx < (self.tokens.len - 1 | 0)) {
    self.idx = self.idx + 1 | 0;
  }
  return tok;
}
function _M0MP27dootask7formula6Parser5enter(self, pos) {
  self.depth = self.depth + 1 | 0;
  return self.depth > 256 ? new _M0DTPB6ResultGuRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(pos, "Maximum expression nesting depth exceeded")) : new _M0DTPB6ResultGuRP27dootask7formula12FormulaErrorE2Ok(undefined);
}
function _M0MP27dootask7formula6Parser9parse__or(self) {
  const _bind = _M0MP27dootask7formula6Parser10parse__and(self);
  let left;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    left = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
  }
  while (true) {
    if (_M0IP27dootask7formula9TokenKindPB2Eq5equal(_M0MP27dootask7formula6Parser4peek(self).kind, _M0DTP27dootask7formula9TokenKind4OrOr__)) {
      const op = _M0MP27dootask7formula6Parser7advance(self);
      const _bind$2 = _M0MP27dootask7formula6Parser10parse__and(self);
      let right;
      if (_bind$2.$tag === 1) {
        const _Ok = _bind$2;
        right = _Ok._0;
      } else {
        const _Err = _bind$2;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      left = new _M0DTP27dootask7formula4Expr8BinaryOp(13, left, right, op.pos);
      continue;
    } else {
      break;
    }
  }
  return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(left);
}
function _M0MP27dootask7formula6Parser10parse__and(self) {
  const _bind = _M0MP27dootask7formula6Parser17parse__comparison(self);
  let left;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    left = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
  }
  while (true) {
    if (_M0IP27dootask7formula9TokenKindPB2Eq5equal(_M0MP27dootask7formula6Parser4peek(self).kind, _M0DTP27dootask7formula9TokenKind6AndAnd__)) {
      const op = _M0MP27dootask7formula6Parser7advance(self);
      const _bind$2 = _M0MP27dootask7formula6Parser17parse__comparison(self);
      let right;
      if (_bind$2.$tag === 1) {
        const _Ok = _bind$2;
        right = _Ok._0;
      } else {
        const _Err = _bind$2;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      left = new _M0DTP27dootask7formula4Expr8BinaryOp(12, left, right, op.pos);
      continue;
    } else {
      break;
    }
  }
  return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(left);
}
function _M0MP27dootask7formula6Parser17parse__comparison(self) {
  const _bind = _M0MP27dootask7formula6Parser13parse__concat(self);
  let left;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    left = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
  }
  while (true) {
    const _bind$2 = _M0MP27dootask7formula6Parser4peek(self).kind;
    let kind_opt;
    switch (_bind$2.$tag) {
      case 11: {
        kind_opt = _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3295;
        break;
      }
      case 12: {
        kind_opt = _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3296;
        break;
      }
      case 13: {
        kind_opt = _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3297;
        break;
      }
      case 14: {
        kind_opt = _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3298;
        break;
      }
      case 15: {
        kind_opt = _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3299;
        break;
      }
      case 16: {
        kind_opt = _M0MP27dootask7formula6Parser17parse__comparisonN6constrS3300;
        break;
      }
      default: {
        kind_opt = undefined;
      }
    }
    if (kind_opt === undefined) {
      break;
    } else {
      const _Some = kind_opt;
      const _bin_op = _Some;
      const op = _M0MP27dootask7formula6Parser7advance(self);
      const _bind$3 = _M0MP27dootask7formula6Parser13parse__concat(self);
      let right;
      if (_bind$3.$tag === 1) {
        const _Ok = _bind$3;
        right = _Ok._0;
      } else {
        const _Err = _bind$3;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      left = new _M0DTP27dootask7formula4Expr8BinaryOp(_bin_op, left, right, op.pos);
    }
    continue;
  }
  return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(left);
}
function _M0MP27dootask7formula6Parser13parse__concat(self) {
  const _bind = _M0MP27dootask7formula6Parser15parse__additive(self);
  let left;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    left = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
  }
  while (true) {
    if (_M0IP27dootask7formula9TokenKindPB2Eq5equal(_M0MP27dootask7formula6Parser4peek(self).kind, _M0DTP27dootask7formula9TokenKind3Amp__)) {
      const op = _M0MP27dootask7formula6Parser7advance(self);
      const _bind$2 = _M0MP27dootask7formula6Parser15parse__additive(self);
      let right;
      if (_bind$2.$tag === 1) {
        const _Ok = _bind$2;
        right = _Ok._0;
      } else {
        const _Err = _bind$2;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      left = new _M0DTP27dootask7formula4Expr8BinaryOp(5, left, right, op.pos);
      continue;
    } else {
      break;
    }
  }
  return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(left);
}
function _M0MP27dootask7formula6Parser15parse__additive(self) {
  const _bind = _M0MP27dootask7formula6Parser21parse__multiplicative(self);
  let left;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    left = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
  }
  while (true) {
    const _bind$2 = _M0MP27dootask7formula6Parser4peek(self).kind;
    let kind_opt;
    switch (_bind$2.$tag) {
      case 5: {
        kind_opt = _M0MP27dootask7formula6Parser15parse__additiveN6constrS3331;
        break;
      }
      case 6: {
        kind_opt = _M0MP27dootask7formula6Parser15parse__additiveN6constrS3332;
        break;
      }
      default: {
        kind_opt = undefined;
      }
    }
    if (kind_opt === undefined) {
      break;
    } else {
      const _Some = kind_opt;
      const _bin_op = _Some;
      const op = _M0MP27dootask7formula6Parser7advance(self);
      const _bind$3 = _M0MP27dootask7formula6Parser21parse__multiplicative(self);
      let right;
      if (_bind$3.$tag === 1) {
        const _Ok = _bind$3;
        right = _Ok._0;
      } else {
        const _Err = _bind$3;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      left = new _M0DTP27dootask7formula4Expr8BinaryOp(_bin_op, left, right, op.pos);
    }
    continue;
  }
  return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(left);
}
function _M0MP27dootask7formula6Parser21parse__multiplicative(self) {
  const _bind = _M0MP27dootask7formula6Parser12parse__unary(self);
  let left;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    left = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
  }
  while (true) {
    const _bind$2 = _M0MP27dootask7formula6Parser4peek(self).kind;
    let kind_opt;
    switch (_bind$2.$tag) {
      case 7: {
        kind_opt = _M0MP27dootask7formula6Parser21parse__multiplicativeN6constrS3350;
        break;
      }
      case 8: {
        kind_opt = _M0MP27dootask7formula6Parser21parse__multiplicativeN6constrS3351;
        break;
      }
      case 9: {
        kind_opt = _M0MP27dootask7formula6Parser21parse__multiplicativeN6constrS3352;
        break;
      }
      default: {
        kind_opt = undefined;
      }
    }
    if (kind_opt === undefined) {
      break;
    } else {
      const _Some = kind_opt;
      const _bin_op = _Some;
      const op = _M0MP27dootask7formula6Parser7advance(self);
      const _bind$3 = _M0MP27dootask7formula6Parser12parse__unary(self);
      let right;
      if (_bind$3.$tag === 1) {
        const _Ok = _bind$3;
        right = _Ok._0;
      } else {
        const _Err = _bind$3;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      left = new _M0DTP27dootask7formula4Expr8BinaryOp(_bin_op, left, right, op.pos);
    }
    continue;
  }
  return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(left);
}
function _M0MP27dootask7formula6Parser12parse__unary(self) {
  const tok = _M0MP27dootask7formula6Parser4peek(self);
  const _bind = tok.kind;
  switch (_bind.$tag) {
    case 6: {
      _M0MP27dootask7formula6Parser7advance(self);
      const _bind$2 = _M0MP27dootask7formula6Parser5enter(self, tok.pos);
      if (_bind$2.$tag === 0) {
        const _Err = _bind$2;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      const inner = _M0MP27dootask7formula6Parser12parse__unary(self);
      self.depth = self.depth - 1 | 0;
      if (inner.$tag === 1) {
        const _Ok = inner;
        const _e = _Ok._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(new _M0DTP27dootask7formula4Expr7UnaryOp(0, _e, tok.pos));
      } else {
        const _Err = inner;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
    }
    case 5: {
      _M0MP27dootask7formula6Parser7advance(self);
      const _bind$3 = _M0MP27dootask7formula6Parser5enter(self, tok.pos);
      if (_bind$3.$tag === 0) {
        const _Err = _bind$3;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      const inner$2 = _M0MP27dootask7formula6Parser12parse__unary(self);
      self.depth = self.depth - 1 | 0;
      if (inner$2.$tag === 1) {
        const _Ok = inner$2;
        const _e = _Ok._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(new _M0DTP27dootask7formula4Expr7UnaryOp(1, _e, tok.pos));
      } else {
        const _Err = inner$2;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
    }
    case 19: {
      _M0MP27dootask7formula6Parser7advance(self);
      const _bind$4 = _M0MP27dootask7formula6Parser5enter(self, tok.pos);
      if (_bind$4.$tag === 0) {
        const _Err = _bind$4;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      const inner$3 = _M0MP27dootask7formula6Parser12parse__unary(self);
      self.depth = self.depth - 1 | 0;
      if (inner$3.$tag === 1) {
        const _Ok = inner$3;
        const _e = _Ok._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(new _M0DTP27dootask7formula4Expr7UnaryOp(2, _e, tok.pos));
      } else {
        const _Err = inner$3;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
    }
    default: {
      return _M0MP27dootask7formula6Parser14parse__primary(self);
    }
  }
}
function _M0MP27dootask7formula6Parser14parse__primary(self) {
  const tok = _M0MP27dootask7formula6Parser4peek(self);
  const _bind = tok.kind;
  switch (_bind.$tag) {
    case 0: {
      const _Number = _bind;
      const _n = _Number._0;
      _M0MP27dootask7formula6Parser7advance(self);
      return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(new _M0DTP27dootask7formula4Expr6NumLit(_n));
    }
    case 1: {
      const _Str = _bind;
      const _s = _Str._0;
      _M0MP27dootask7formula6Parser7advance(self);
      return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(new _M0DTP27dootask7formula4Expr6StrLit(_s));
    }
    case 2: {
      const _Bool = _bind;
      const _b = _Bool._0;
      _M0MP27dootask7formula6Parser7advance(self);
      if (_M0IP27dootask7formula9TokenKindPB2Eq5equal(_M0MP27dootask7formula6Parser4peek(self).kind, _M0DTP27dootask7formula9TokenKind6LParen__)) {
        _M0MP27dootask7formula6Parser7advance(self);
        if (_M0IP016_24default__implPB2Eq10not__equalGRP27dootask7formula9TokenKindE(_M0MP27dootask7formula6Parser4peek(self).kind, _M0DTP27dootask7formula9TokenKind6RParen__)) {
          return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(_M0MP27dootask7formula6Parser4peek(self).pos, "Boolean literal function takes no arguments"));
        }
        _M0MP27dootask7formula6Parser7advance(self);
      }
      return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(new _M0DTP27dootask7formula4Expr7BoolLit(_b));
    }
    case 3: {
      const _FieldRef = _bind;
      const _name = _FieldRef._0;
      _M0MP27dootask7formula6Parser7advance(self);
      return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(new _M0DTP27dootask7formula4Expr8FieldRef(_name, tok.pos));
    }
    case 4: {
      const _Ident = _bind;
      const _name$2 = _Ident._0;
      _M0MP27dootask7formula6Parser7advance(self);
      if (_M0IP016_24default__implPB2Eq10not__equalGRP27dootask7formula9TokenKindE(_M0MP27dootask7formula6Parser4peek(self).kind, _M0DTP27dootask7formula9TokenKind6LParen__)) {
        const _tmp = tok.pos;
        const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
        const _p = "Unexpected identifier '";
        _string_builder.val = `${_string_builder.val}${_p}`;
        _M0MPB13StringBuilder13write__objectGsE(_string_builder, _name$2);
        const _p$2 = "' (use {";
        _string_builder.val = `${_string_builder.val}${_p$2}`;
        _M0MPB13StringBuilder13write__objectGsE(_string_builder, _name$2);
        const _p$3 = "} for a field reference or ";
        _string_builder.val = `${_string_builder.val}${_p$3}`;
        _M0MPB13StringBuilder13write__objectGsE(_string_builder, _name$2);
        const _p$4 = "(...) for a function call)";
        _string_builder.val = `${_string_builder.val}${_p$4}`;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(_tmp, _string_builder.val));
      }
      _M0MP27dootask7formula6Parser7advance(self);
      const _bind$2 = _M0MP27dootask7formula6Parser5enter(self, tok.pos);
      if (_bind$2.$tag === 0) {
        const _Err = _bind$2;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      const args = new _M0TPB5ArrayGRP27dootask7formula4ExprE([], 0);
      if (_M0IP016_24default__implPB2Eq10not__equalGRP27dootask7formula9TokenKindE(_M0MP27dootask7formula6Parser4peek(self).kind, _M0DTP27dootask7formula9TokenKind6RParen__)) {
        while (true) {
          const _bind$3 = _M0MP27dootask7formula6Parser9parse__or(self);
          let arg;
          if (_bind$3.$tag === 1) {
            const _Ok = _bind$3;
            arg = _Ok._0;
          } else {
            const _Err = _bind$3;
            const _e = _Err._0;
            self.depth = self.depth - 1 | 0;
            return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
          }
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(args, arg);
          if (_M0IP27dootask7formula9TokenKindPB2Eq5equal(_M0MP27dootask7formula6Parser4peek(self).kind, _M0DTP27dootask7formula9TokenKind5Comma__)) {
            _M0MP27dootask7formula6Parser7advance(self);
          } else {
            break;
          }
          continue;
        }
      }
      if (_M0IP016_24default__implPB2Eq10not__equalGRP27dootask7formula9TokenKindE(_M0MP27dootask7formula6Parser4peek(self).kind, _M0DTP27dootask7formula9TokenKind6RParen__)) {
        const err_pos = _M0MP27dootask7formula6Parser4peek(self).pos;
        self.depth = self.depth - 1 | 0;
        const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
        const _p = "Expected ')' to close function '";
        _string_builder.val = `${_string_builder.val}${_p}`;
        _M0MPB13StringBuilder13write__objectGsE(_string_builder, _name$2);
        const _p$2 = "'";
        _string_builder.val = `${_string_builder.val}${_p$2}`;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(err_pos, _string_builder.val));
      }
      _M0MP27dootask7formula6Parser7advance(self);
      self.depth = self.depth - 1 | 0;
      return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(new _M0DTP27dootask7formula4Expr8FuncCall(_name$2, args, tok.pos));
    }
    case 20: {
      _M0MP27dootask7formula6Parser7advance(self);
      const _bind$3 = _M0MP27dootask7formula6Parser5enter(self, tok.pos);
      if (_bind$3.$tag === 0) {
        const _Err = _bind$3;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      const _bind$4 = _M0MP27dootask7formula6Parser9parse__or(self);
      let inner;
      if (_bind$4.$tag === 1) {
        const _Ok = _bind$4;
        inner = _Ok._0;
      } else {
        const _Err = _bind$4;
        const _e = _Err._0;
        self.depth = self.depth - 1 | 0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
      }
      if (_M0IP016_24default__implPB2Eq10not__equalGRP27dootask7formula9TokenKindE(_M0MP27dootask7formula6Parser4peek(self).kind, _M0DTP27dootask7formula9TokenKind6RParen__)) {
        const err_pos = _M0MP27dootask7formula6Parser4peek(self).pos;
        self.depth = self.depth - 1 | 0;
        return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(err_pos, "Expected closing ')'"));
      }
      _M0MP27dootask7formula6Parser7advance(self);
      self.depth = self.depth - 1 | 0;
      return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(inner);
    }
    case 23: {
      return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(tok.pos, "Unexpected end of formula"));
    }
    default: {
      return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(tok.pos, "Unexpected token in expression"));
    }
  }
}
function _M0FP27dootask7formula14parse__formula(input) {
  const _bind = _M0FP27dootask7formula8tokenize(input);
  let tokens;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    tokens = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
  }
  if (tokens.len <= 1) {
    return _M0FP27dootask7formula14parse__formulaN6constrS3433;
  }
  const parser = new _M0TP27dootask7formula6Parser(tokens, 0, 0);
  const _bind$2 = _M0MP27dootask7formula6Parser9parse__or(parser);
  let expr;
  if (_bind$2.$tag === 1) {
    const _Ok = _bind$2;
    expr = _Ok._0;
  } else {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(_e);
  }
  const next = _M0MP27dootask7formula6Parser4peek(parser);
  if (_M0IP016_24default__implPB2Eq10not__equalGRP27dootask7formula9TokenKindE(next.kind, _M0DTP27dootask7formula9TokenKind3Eof__)) {
    return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11SyntaxError(next.pos, "Unexpected trailing token"));
  }
  return new _M0DTPB6ResultGRP27dootask7formula4ExprRP27dootask7formula12FormulaErrorE2Ok(expr);
}
function _M0FP27dootask7formula17validate__formula(expr, available_fields) {
  const _bind = _M0FP27dootask7formula14parse__formula(expr);
  let ast;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    ast = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0TP27dootask7formula16ValidationResult(false, new _M0TPB5ArrayGRP27dootask7formula12FormulaErrorE([_e], 1), new _M0TPB5ArrayGsE([], 0));
  }
  const _bind$2 = [];
  const field_set = _M0MPB3Map3MapGsbE(new _M0TPB9ArrayViewGUsbEE(_bind$2, 0, 0), undefined);
  const _bind$3 = available_fields.len;
  const _bind$4 = available_fields.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind$3) {
      const f = _bind$4[_];
      _M0MPB3Map3setGsbE(field_set, f, true);
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  const errors = new _M0TPB5ArrayGRP27dootask7formula12FormulaErrorE([], 0);
  const _bind$5 = [];
  const seen_deps = _M0MPB3Map3MapGsbE(new _M0TPB9ArrayViewGUsbEE(_bind$5, 0, 0), undefined);
  const deps = new _M0TPB5ArrayGsE([], 0);
  _M0FP27dootask7formula20validate__expr__node(ast, field_set, errors, seen_deps, deps);
  return new _M0TP27dootask7formula16ValidationResult(errors.len === 0, errors, deps);
}
function _M0MP27dootask7formula8FuncMeta8to__json(self) {
  const _bind = [];
  const obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind, 0, 0), undefined);
  const _p = self.name;
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "name", new _M0DTPC14json4Json6String(_p));
  const _p$2 = self.category;
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "category", new _M0DTPC14json4Json6String(_p$2));
  const _p$3 = self.signature;
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "signature", new _M0DTPC14json4Json6String(_p$3));
  const _p$4 = self.description;
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "description", new _M0DTPC14json4Json6String(_p$4));
  return new _M0DTPC14json4Json6Object(obj);
}
function _M0FP27dootask7formula15list__functions() {
  return new _M0TPB5ArrayGRP27dootask7formula8FuncMetaE([_M0FP27dootask7formula15list__functionsN6recordS3468, _M0FP27dootask7formula15list__functionsN6recordS3469, _M0FP27dootask7formula15list__functionsN6recordS3470, _M0FP27dootask7formula15list__functionsN6recordS3471, _M0FP27dootask7formula15list__functionsN6recordS3472, _M0FP27dootask7formula15list__functionsN6recordS3473, _M0FP27dootask7formula15list__functionsN6recordS3474, _M0FP27dootask7formula15list__functionsN6recordS3475, _M0FP27dootask7formula15list__functionsN6recordS3476, _M0FP27dootask7formula15list__functionsN6recordS3477, _M0FP27dootask7formula15list__functionsN6recordS3478, _M0FP27dootask7formula15list__functionsN6recordS3479, _M0FP27dootask7formula15list__functionsN6recordS3480, _M0FP27dootask7formula15list__functionsN6recordS3481, _M0FP27dootask7formula15list__functionsN6recordS3482, _M0FP27dootask7formula15list__functionsN6recordS3483, _M0FP27dootask7formula15list__functionsN6recordS3484, _M0FP27dootask7formula15list__functionsN6recordS3485, _M0FP27dootask7formula15list__functionsN6recordS3486, _M0FP27dootask7formula15list__functionsN6recordS3487, _M0FP27dootask7formula15list__functionsN6recordS3488, _M0FP27dootask7formula15list__functionsN6recordS3489, _M0FP27dootask7formula15list__functionsN6recordS3490, _M0FP27dootask7formula15list__functionsN6recordS3491, _M0FP27dootask7formula15list__functionsN6recordS3492, _M0FP27dootask7formula15list__functionsN6recordS3493, _M0FP27dootask7formula15list__functionsN6recordS3494, _M0FP27dootask7formula15list__functionsN6recordS3495, _M0FP27dootask7formula15list__functionsN6recordS3496, _M0FP27dootask7formula15list__functionsN6recordS3497, _M0FP27dootask7formula15list__functionsN6recordS3498, _M0FP27dootask7formula15list__functionsN6recordS3499, _M0FP27dootask7formula15list__functionsN6recordS3500, _M0FP27dootask7formula15list__functionsN6recordS3501, _M0FP27dootask7formula15list__functionsN6recordS3502, _M0FP27dootask7formula15list__functionsN6recordS3503, _M0FP27dootask7formula15list__functionsN6recordS3504, _M0FP27dootask7formula15list__functionsN6recordS3505, _M0FP27dootask7formula15list__functionsN6recordS3506, _M0FP27dootask7formula15list__functionsN6recordS3507, _M0FP27dootask7formula15list__functionsN6recordS3508, _M0FP27dootask7formula15list__functionsN6recordS3509, _M0FP27dootask7formula15list__functionsN6recordS3510, _M0FP27dootask7formula15list__functionsN6recordS3511, _M0FP27dootask7formula15list__functionsN6recordS3512, _M0FP27dootask7formula15list__functionsN6recordS3513, _M0FP27dootask7formula15list__functionsN6recordS3514, _M0FP27dootask7formula15list__functionsN6recordS3515, _M0FP27dootask7formula15list__functionsN6recordS3516, _M0FP27dootask7formula15list__functionsN6recordS3517], 50);
}
function _M0FP27dootask7formula12slice__chars(chars, start, end) {
  const len = chars.len;
  const s = start < 0 ? 0 : start > len ? len : start;
  const e = end < s ? s : end > len ? len : end;
  const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
  let _tmp = s;
  while (true) {
    const i = _tmp;
    if (i < e) {
      if (i < 0 || i >= chars.len) {
        $panic();
      }
      _M0IPB13StringBuilderPB6Logger11write__char(buf, chars.buf[i]);
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return buf.val;
}
function _M0FP27dootask7formula10fn__concat(name, args) {
  if (args.len < 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError(name, ">=1", 0));
  }
  const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
  const _bind = args.len;
  const _bind$2 = args.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const arg = _bind$2[_];
      if (arg.$tag === 4) {
        const _Err = arg;
        const _e = _Err._0;
        return new _M0DTP27dootask7formula5Value3Err(_e);
      } else {
        const _p = _M0MP27dootask7formula5Value19to__display__string(arg);
        buf.val = `${buf.val}${_p}`;
      }
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return new _M0DTP27dootask7formula5Value3Str(buf.val);
}
function _M0FP27dootask7formula7fn__len(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("LEN", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    return new _M0DTP27dootask7formula5Value3Num(_M0MPC16string6String9to__array(_M0MP27dootask7formula5Value19to__display__string(_bind)).len + 0);
  }
}
function _M0FP27dootask7formula8fn__left(args) {
  if (args.len < 1 || args.len > 2) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("LEFT", "1..2", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  let s;
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    s = _M0MP27dootask7formula5Value19to__display__string(_bind);
  }
  let n;
  if (args.len === 2) {
    if (1 >= args.len) {
      $panic();
    }
    const _bind$2 = _M0MP27dootask7formula5Value10to__number(args.buf[1]);
    if (_bind$2.$tag === 1) {
      const _Ok = _bind$2;
      const _v = _Ok._0;
      n = _M0MPC16double6Double7to__int(_M0MPC16double6Double5trunc(_v));
    } else {
      const _Err = _bind$2;
      const _e = _Err._0;
      return new _M0DTP27dootask7formula5Value3Err(_e);
    }
  } else {
    n = 1;
  }
  if (n < 0) {
    return _M0FP27dootask7formula8fn__leftN6constrS3542;
  }
  const chars = _M0MPC16string6String9to__array(s);
  return new _M0DTP27dootask7formula5Value3Str(_M0FP27dootask7formula12slice__chars(chars, 0, n));
}
function _M0FP27dootask7formula9fn__right(args) {
  if (args.len < 1 || args.len > 2) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("RIGHT", "1..2", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  let s;
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    s = _M0MP27dootask7formula5Value19to__display__string(_bind);
  }
  let n;
  if (args.len === 2) {
    if (1 >= args.len) {
      $panic();
    }
    const _bind$2 = _M0MP27dootask7formula5Value10to__number(args.buf[1]);
    if (_bind$2.$tag === 1) {
      const _Ok = _bind$2;
      const _v = _Ok._0;
      n = _M0MPC16double6Double7to__int(_M0MPC16double6Double5trunc(_v));
    } else {
      const _Err = _bind$2;
      const _e = _Err._0;
      return new _M0DTP27dootask7formula5Value3Err(_e);
    }
  } else {
    n = 1;
  }
  if (n < 0) {
    return _M0FP27dootask7formula9fn__rightN6constrS3556;
  }
  const chars = _M0MPC16string6String9to__array(s);
  const len = chars.len;
  const start = n >= len ? 0 : len - n | 0;
  return new _M0DTP27dootask7formula5Value3Str(_M0FP27dootask7formula12slice__chars(chars, start, len));
}
function _M0FP27dootask7formula7fn__mid(args) {
  if (args.len !== 3) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("MID", "3", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  let s;
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    s = _M0MP27dootask7formula5Value19to__display__string(_bind);
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = _M0MP27dootask7formula5Value10to__number(args.buf[1]);
  let start_1;
  if (_bind$2.$tag === 1) {
    const _Ok = _bind$2;
    const _v = _Ok._0;
    start_1 = _M0MPC16double6Double7to__int(_M0MPC16double6Double5trunc(_v));
  } else {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (2 >= args.len) {
    $panic();
  }
  const _bind$3 = _M0MP27dootask7formula5Value10to__number(args.buf[2]);
  let count;
  if (_bind$3.$tag === 1) {
    const _Ok = _bind$3;
    const _v = _Ok._0;
    count = _M0MPC16double6Double7to__int(_M0MPC16double6Double5trunc(_v));
  } else {
    const _Err = _bind$3;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (start_1 < 1) {
    return _M0FP27dootask7formula7fn__midN6constrS3572;
  }
  if (count < 0) {
    return _M0FP27dootask7formula7fn__midN6constrS3574;
  }
  const chars = _M0MPC16string6String9to__array(s);
  const start_0 = start_1 - 1 | 0;
  return new _M0DTP27dootask7formula5Value3Str(_M0FP27dootask7formula12slice__chars(chars, start_0, start_0 + count | 0));
}
function _M0FP27dootask7formula9fn__upper(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("UPPER", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    return new _M0DTP27dootask7formula5Value3Str(_M0MPC16string6String9to__upper(_M0MP27dootask7formula5Value19to__display__string(_bind)));
  }
}
function _M0FP27dootask7formula9fn__lower(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("LOWER", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    return new _M0DTP27dootask7formula5Value3Str(_M0MPC16string6String9to__lower(_M0MP27dootask7formula5Value19to__display__string(_bind)));
  }
}
function _M0FP27dootask7formula8fn__trim(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("TRIM", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    const chars = _M0MPC16string6String9to__array(_M0MP27dootask7formula5Value19to__display__string(_bind));
    let start = 0;
    let end = chars.len;
    while (true) {
      let _tmp;
      if (start < end) {
        const _bind$2 = start;
        if (_bind$2 < 0 || _bind$2 >= chars.len) {
          $panic();
        }
        _tmp = _M0FP27dootask7formula6is__ws(chars.buf[_bind$2]);
      } else {
        _tmp = false;
      }
      if (_tmp) {
        start = start + 1 | 0;
        continue;
      } else {
        break;
      }
    }
    while (true) {
      let _tmp;
      if (end > start) {
        const _bind$2 = end - 1 | 0;
        if (_bind$2 < 0 || _bind$2 >= chars.len) {
          $panic();
        }
        _tmp = _M0FP27dootask7formula6is__ws(chars.buf[_bind$2]);
      } else {
        _tmp = false;
      }
      if (_tmp) {
        end = end - 1 | 0;
        continue;
      } else {
        break;
      }
    }
    return new _M0DTP27dootask7formula5Value3Str(_M0FP27dootask7formula12slice__chars(chars, start, end));
  }
}
function _M0FP27dootask7formula12fn__contains(args) {
  if (args.len !== 2) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("CONTAINS", "2", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  let haystack;
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    haystack = _M0MP27dootask7formula5Value19to__display__string(_bind);
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = args.buf[1];
  let needle;
  if (_bind$2.$tag === 4) {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    needle = _M0MP27dootask7formula5Value19to__display__string(_bind$2);
  }
  return new _M0DTP27dootask7formula5Value4Bool(_M0MPC16string6String8contains(haystack, new _M0TPC16string10StringView(needle, 0, needle.length)));
}
function _M0FP27dootask7formula11fn__replace(args) {
  if (args.len !== 4) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("REPLACE", "4", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  let s;
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    s = _M0MP27dootask7formula5Value19to__display__string(_bind);
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = _M0MP27dootask7formula5Value10to__number(args.buf[1]);
  let start_1;
  if (_bind$2.$tag === 1) {
    const _Ok = _bind$2;
    const _v = _Ok._0;
    start_1 = _M0MPC16double6Double7to__int(_M0MPC16double6Double5trunc(_v));
  } else {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (2 >= args.len) {
    $panic();
  }
  const _bind$3 = _M0MP27dootask7formula5Value10to__number(args.buf[2]);
  let count;
  if (_bind$3.$tag === 1) {
    const _Ok = _bind$3;
    const _v = _Ok._0;
    count = _M0MPC16double6Double7to__int(_M0MPC16double6Double5trunc(_v));
  } else {
    const _Err = _bind$3;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (3 >= args.len) {
    $panic();
  }
  const _bind$4 = args.buf[3];
  let replacement;
  if (_bind$4.$tag === 4) {
    const _Err = _bind$4;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    replacement = _M0MP27dootask7formula5Value19to__display__string(_bind$4);
  }
  if (start_1 < 1) {
    return _M0FP27dootask7formula11fn__replaceN6constrS3623;
  }
  if (count < 0) {
    return _M0FP27dootask7formula11fn__replaceN6constrS3625;
  }
  const chars = _M0MPC16string6String9to__array(s);
  const len = chars.len;
  const start_0 = start_1 - 1 | 0;
  const prefix = _M0FP27dootask7formula12slice__chars(chars, 0, start_0);
  const suffix = _M0FP27dootask7formula12slice__chars(chars, start_0 + count | 0, len);
  return new _M0DTP27dootask7formula5Value3Str(`${prefix}${replacement}${suffix}`);
}
function _M0FP27dootask7formula14fn__substitute(args) {
  if (args.len < 3 || args.len > 4) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("SUBSTITUTE", "3..4", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  let s;
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    s = _M0MP27dootask7formula5Value19to__display__string(_bind);
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = args.buf[1];
  let old;
  if (_bind$2.$tag === 4) {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    old = _M0MP27dootask7formula5Value19to__display__string(_bind$2);
  }
  if (2 >= args.len) {
    $panic();
  }
  const _bind$3 = args.buf[2];
  let new_str;
  if (_bind$3.$tag === 4) {
    const _Err = _bind$3;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    new_str = _M0MP27dootask7formula5Value19to__display__string(_bind$3);
  }
  if (old.length === 0) {
    return new _M0DTP27dootask7formula5Value3Str(s);
  }
  if (args.len === 3) {
    return new _M0DTP27dootask7formula5Value3Str(_M0MPC16string6String12replace__all(s, new _M0TPC16string10StringView(old, 0, old.length), new _M0TPC16string10StringView(new_str, 0, new_str.length)));
  }
  if (3 >= args.len) {
    $panic();
  }
  const _bind$4 = _M0MP27dootask7formula5Value10to__number(args.buf[3]);
  let instance;
  if (_bind$4.$tag === 1) {
    const _Ok = _bind$4;
    const _v = _Ok._0;
    instance = _M0MPC16double6Double7to__int(_M0MPC16double6Double5trunc(_v));
  } else {
    const _Err = _bind$4;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (instance < 1) {
    return _M0FP27dootask7formula14fn__substituteN6constrS3653;
  }
  const s_chars = _M0MPC16string6String9to__array(s);
  const old_chars = _M0MPC16string6String9to__array(old);
  const s_len = s_chars.len;
  const old_len = old_chars.len;
  const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
  let i = 0;
  let seen = 0;
  while (true) {
    if (i < s_len) {
      if ((i + old_len | 0) <= s_len) {
        let matched = true;
        let _tmp = 0;
        while (true) {
          const j = _tmp;
          if (j < old_len) {
            const _bind$5 = i + j | 0;
            if (_bind$5 < 0 || _bind$5 >= s_chars.len) {
              $panic();
            }
            const _tmp$2 = s_chars.buf[_bind$5];
            if (j < 0 || j >= old_chars.len) {
              $panic();
            }
            if (_tmp$2 !== old_chars.buf[j]) {
              matched = false;
              break;
            }
            _tmp = j + 1 | 0;
            continue;
          } else {
            break;
          }
        }
        if (matched) {
          seen = seen + 1 | 0;
          if (seen === instance) {
            buf.val = `${buf.val}${new_str}`;
            i = i + old_len | 0;
            continue;
          }
        }
      }
      const _bind$5 = i;
      if (_bind$5 < 0 || _bind$5 >= s_chars.len) {
        $panic();
      }
      _M0IPB13StringBuilderPB6Logger11write__char(buf, s_chars.buf[_bind$5]);
      i = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return new _M0DTP27dootask7formula5Value3Str(buf.val);
}
function _M0FP27dootask7formula9fn__split(args) {
  if (args.len < 2 || args.len > 3) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("SPLIT", "2..3", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  let s;
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    s = _M0MP27dootask7formula5Value19to__display__string(_bind);
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = args.buf[1];
  let sep;
  if (_bind$2.$tag === 4) {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    sep = _M0MP27dootask7formula5Value19to__display__string(_bind$2);
  }
  const parts = new _M0TPB5ArrayGsE([], 0);
  if (sep.length === 0) {
    const _bind$3 = s.length;
    let _tmp = 0;
    while (true) {
      const _string_index = _tmp;
      if (_string_index < _bind$3) {
        let _decoded_next_string_index;
        let _decoded_char;
        _L: {
          const _bind$4 = s.charCodeAt(_string_index);
          if (_bind$4 >= 55296 && _bind$4 <= 56319 && (_string_index + 1 | 0) < _bind$3) {
            const _bind$5 = s.charCodeAt(_string_index + 1 | 0);
            if (_bind$5 >= 56320 && _bind$5 <= 57343) {
              const _tmp$2 = _string_index + 2 | 0;
              const _p = (((Math.imul(_bind$4 - 55296 | 0, 1024) | 0) + _bind$5 | 0) - 56320 | 0) + 65536 | 0;
              _decoded_next_string_index = _tmp$2;
              _decoded_char = _p;
              break _L;
            } else {
              const _tmp$2 = _string_index + 1 | 0;
              const _p = _bind$4;
              _decoded_next_string_index = _tmp$2;
              _decoded_char = _p;
              break _L;
            }
          } else {
            const _tmp$2 = _string_index + 1 | 0;
            const _p = _bind$4;
            _decoded_next_string_index = _tmp$2;
            _decoded_char = _p;
            break _L;
          }
        }
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(parts, _M0IPC14char4CharPB4Show10to__string(_decoded_char));
        _tmp = _decoded_next_string_index;
        continue;
      } else {
        break;
      }
    }
  } else {
    const _it = _M0MPC16string6String5split(s, new _M0TPC16string10StringView(sep, 0, sep.length));
    while (true) {
      const _bind$3 = _M0MPB4Iter4nextGUssEE(_it);
      if (_bind$3 === undefined) {
        break;
      } else {
        const _Some = _bind$3;
        const _part = _Some;
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(parts, _M0MPC16string10StringView9to__owned(_part));
        continue;
      }
    }
  }
  if (args.len === 3) {
    if (2 >= args.len) {
      $panic();
    }
    const _bind$3 = _M0MP27dootask7formula5Value10to__number(args.buf[2]);
    let idx;
    if (_bind$3.$tag === 1) {
      const _Ok = _bind$3;
      const _v = _Ok._0;
      idx = _M0MPC16double6Double7to__int(_M0MPC16double6Double5trunc(_v));
    } else {
      const _Err = _bind$3;
      const _e = _Err._0;
      return new _M0DTP27dootask7formula5Value3Err(_e);
    }
    if (idx < 1 || idx > parts.len) {
      return _M0DTP27dootask7formula5Value5Empty__;
    }
    const _bind$4 = idx - 1 | 0;
    if (_bind$4 < 0 || _bind$4 >= parts.len) {
      $panic();
    }
    return new _M0DTP27dootask7formula5Value3Str(parts.buf[_bind$4]);
  } else {
    const json_arr = new _M0TPB5ArrayGRPC14json4JsonE([], 0);
    const _bind$3 = parts.len;
    const _bind$4 = parts.buf;
    let _tmp = 0;
    while (true) {
      const _ = _tmp;
      if (_ < _bind$3) {
        const p = _bind$4[_];
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(json_arr, new _M0DTPC14json4Json6String(p));
        _tmp = _ + 1 | 0;
        continue;
      } else {
        break;
      }
    }
    return new _M0DTP27dootask7formula5Value3Str(_M0MPC14json4Json17stringify_2einner(new _M0DTPC14json4Json5Array(json_arr), false, 0, undefined));
  }
}
function _M0FP27dootask7formula29round__half__away__from__zero(n) {
  return n >= 0 ? _M0FPC16double5floor(n + 0.5) : _M0FPC16double4ceil(n - 0.5);
}
function _M0FP27dootask7formula22format__fixed__decimal(n, decimals, use_commas) {
  const neg = n < 0;
  const abs_val = Math.abs(n);
  const factor = _M0FPC14math3pow(10, decimals + 0);
  const scaled = $i64_trunc_f64(_M0FP27dootask7formula29round__half__away__from__zero(abs_val * factor));
  const scale_int = $i64_trunc_f64(factor);
  let int_part;
  if (decimals === 0) {
    int_part = scaled;
  } else {
    if (scale_int === 0n) {
      $panic();
    }
    int_part = BigInt.asUintN(64, BigInt.asIntN(64, scaled) / BigInt.asIntN(64, scale_int));
  }
  let frac_part;
  if (decimals === 0) {
    frac_part = 0n;
  } else {
    if (scale_int === 0n) {
      $panic();
    }
    frac_part = BigInt.asUintN(64, BigInt.asIntN(64, scaled) % BigInt.asIntN(64, scale_int));
  }
  const int_str = _M0MPC15int645Int6418to__string_2einner(int_part, 10);
  let grouped;
  if (use_commas) {
    const chars = _M0MPC16string6String9to__array(int_str);
    const len = chars.len;
    const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    let _tmp = 0;
    while (true) {
      const i = _tmp;
      if (i < len) {
        if (i > 0 && ((len - i | 0) % 3 | 0) === 0) {
          _M0IPB13StringBuilderPB6Logger11write__char(buf, 44);
        }
        if (i < 0 || i >= chars.len) {
          $panic();
        }
        _M0IPB13StringBuilderPB6Logger11write__char(buf, chars.buf[i]);
        _tmp = i + 1 | 0;
        continue;
      } else {
        break;
      }
    }
    grouped = buf.val;
  } else {
    grouped = int_str;
  }
  const prefix = neg && BigInt.asUintN(64, scaled) !== BigInt.asUintN(64, 0n) ? "-" : "";
  if (decimals === 0) {
    return `${prefix}${grouped}`;
  } else {
    const frac_raw = _M0MPC15int645Int6418to__string_2einner(frac_part, 10);
    const pad_count = decimals - frac_raw.length | 0;
    const pad_buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    let _tmp = 0;
    while (true) {
      const i = _tmp;
      if (i < pad_count) {
        _M0IPB13StringBuilderPB6Logger11write__char(pad_buf, 48);
        _tmp = i + 1 | 0;
        continue;
      } else {
        break;
      }
    }
    return `${prefix}${grouped}.${pad_buf.val}${frac_raw}`;
  }
}
function _M0FP27dootask7formula4pad2(n) {
  const abs_n = n < 0 ? -n | 0 : n;
  return abs_n < 10 ? `0${_M0MPC13int3Int18to__string_2einner(abs_n, 10)}` : _M0MPC13int3Int18to__string_2einner(abs_n, 10);
}
function _M0FP27dootask7formula4pad4(n) {
  return n < 0 ? `-${_M0FP27dootask7formula4pad4(-n | 0)}` : n < 10 ? `000${_M0MPC13int3Int18to__string_2einner(n, 10)}` : n < 100 ? `00${_M0MPC13int3Int18to__string_2einner(n, 10)}` : n < 1000 ? `0${_M0MPC13int3Int18to__string_2einner(n, 10)}` : _M0MPC13int3Int18to__string_2einner(n, 10);
}
function _M0FP27dootask7formula20format__parsed__date(d, pattern) {
  const chars = _M0MPC16string6String9to__array(pattern);
  const len = chars.len;
  const buf = _M0MPB13StringBuilder21StringBuilder_2einner(8);
  let i = 0;
  while (true) {
    if (i < len) {
      let _tmp;
      if ((i + 3 | 0) < len) {
        let _tmp$2;
        const _bind = i;
        if (_bind < 0 || _bind >= chars.len) {
          $panic();
        }
        if (chars.buf[_bind] === 89) {
          let _tmp$3;
          const _bind$2 = i + 1 | 0;
          if (_bind$2 < 0 || _bind$2 >= chars.len) {
            $panic();
          }
          if (chars.buf[_bind$2] === 89) {
            let _tmp$4;
            const _bind$3 = i + 2 | 0;
            if (_bind$3 < 0 || _bind$3 >= chars.len) {
              $panic();
            }
            if (chars.buf[_bind$3] === 89) {
              const _bind$4 = i + 3 | 0;
              if (_bind$4 < 0 || _bind$4 >= chars.len) {
                $panic();
              }
              _tmp$4 = chars.buf[_bind$4] === 89;
            } else {
              _tmp$4 = false;
            }
            _tmp$3 = _tmp$4;
          } else {
            _tmp$3 = false;
          }
          _tmp$2 = _tmp$3;
        } else {
          _tmp$2 = false;
        }
        _tmp = _tmp$2;
      } else {
        _tmp = false;
      }
      if (_tmp) {
        const _p = _M0FP27dootask7formula4pad4(d.year);
        buf.val = `${buf.val}${_p}`;
        i = i + 4 | 0;
      } else {
        let _tmp$2;
        if ((i + 1 | 0) < len) {
          let _tmp$3;
          const _bind = i;
          if (_bind < 0 || _bind >= chars.len) {
            $panic();
          }
          if (chars.buf[_bind] === 89) {
            const _bind$2 = i + 1 | 0;
            if (_bind$2 < 0 || _bind$2 >= chars.len) {
              $panic();
            }
            _tmp$3 = chars.buf[_bind$2] === 89;
          } else {
            _tmp$3 = false;
          }
          _tmp$2 = _tmp$3;
        } else {
          _tmp$2 = false;
        }
        if (_tmp$2) {
          const yy = ((d.year % 100 | 0) + 100 | 0) % 100 | 0;
          const _p = _M0FP27dootask7formula4pad2(yy);
          buf.val = `${buf.val}${_p}`;
          i = i + 2 | 0;
        } else {
          let _tmp$3;
          if ((i + 1 | 0) < len) {
            let _tmp$4;
            const _bind = i;
            if (_bind < 0 || _bind >= chars.len) {
              $panic();
            }
            if (chars.buf[_bind] === 77) {
              const _bind$2 = i + 1 | 0;
              if (_bind$2 < 0 || _bind$2 >= chars.len) {
                $panic();
              }
              _tmp$4 = chars.buf[_bind$2] === 77;
            } else {
              _tmp$4 = false;
            }
            _tmp$3 = _tmp$4;
          } else {
            _tmp$3 = false;
          }
          if (_tmp$3) {
            const _p = _M0FP27dootask7formula4pad2(d.month);
            buf.val = `${buf.val}${_p}`;
            i = i + 2 | 0;
          } else {
            const _bind = i;
            if (_bind < 0 || _bind >= chars.len) {
              $panic();
            }
            if (chars.buf[_bind] === 77) {
              const _p = _M0MPC13int3Int18to__string_2einner(d.month, 10);
              buf.val = `${buf.val}${_p}`;
              i = i + 1 | 0;
            } else {
              let _tmp$4;
              if ((i + 1 | 0) < len) {
                let _tmp$5;
                const _bind$2 = i;
                if (_bind$2 < 0 || _bind$2 >= chars.len) {
                  $panic();
                }
                if (chars.buf[_bind$2] === 68) {
                  const _bind$3 = i + 1 | 0;
                  if (_bind$3 < 0 || _bind$3 >= chars.len) {
                    $panic();
                  }
                  _tmp$5 = chars.buf[_bind$3] === 68;
                } else {
                  _tmp$5 = false;
                }
                _tmp$4 = _tmp$5;
              } else {
                _tmp$4 = false;
              }
              if (_tmp$4) {
                const _p = _M0FP27dootask7formula4pad2(d.day);
                buf.val = `${buf.val}${_p}`;
                i = i + 2 | 0;
              } else {
                const _bind$2 = i;
                if (_bind$2 < 0 || _bind$2 >= chars.len) {
                  $panic();
                }
                if (chars.buf[_bind$2] === 68) {
                  const _p = _M0MPC13int3Int18to__string_2einner(d.day, 10);
                  buf.val = `${buf.val}${_p}`;
                  i = i + 1 | 0;
                } else {
                  let _tmp$5;
                  if ((i + 1 | 0) < len) {
                    let _tmp$6;
                    const _bind$3 = i;
                    if (_bind$3 < 0 || _bind$3 >= chars.len) {
                      $panic();
                    }
                    if (chars.buf[_bind$3] === 72) {
                      const _bind$4 = i + 1 | 0;
                      if (_bind$4 < 0 || _bind$4 >= chars.len) {
                        $panic();
                      }
                      _tmp$6 = chars.buf[_bind$4] === 72;
                    } else {
                      _tmp$6 = false;
                    }
                    _tmp$5 = _tmp$6;
                  } else {
                    _tmp$5 = false;
                  }
                  if (_tmp$5) {
                    const _p = _M0FP27dootask7formula4pad2(d.hour);
                    buf.val = `${buf.val}${_p}`;
                    i = i + 2 | 0;
                  } else {
                    const _bind$3 = i;
                    if (_bind$3 < 0 || _bind$3 >= chars.len) {
                      $panic();
                    }
                    if (chars.buf[_bind$3] === 72) {
                      const _p = _M0MPC13int3Int18to__string_2einner(d.hour, 10);
                      buf.val = `${buf.val}${_p}`;
                      i = i + 1 | 0;
                    } else {
                      let _tmp$6;
                      if ((i + 1 | 0) < len) {
                        let _tmp$7;
                        const _bind$4 = i;
                        if (_bind$4 < 0 || _bind$4 >= chars.len) {
                          $panic();
                        }
                        if (chars.buf[_bind$4] === 109) {
                          const _bind$5 = i + 1 | 0;
                          if (_bind$5 < 0 || _bind$5 >= chars.len) {
                            $panic();
                          }
                          _tmp$7 = chars.buf[_bind$5] === 109;
                        } else {
                          _tmp$7 = false;
                        }
                        _tmp$6 = _tmp$7;
                      } else {
                        _tmp$6 = false;
                      }
                      if (_tmp$6) {
                        const _p = _M0FP27dootask7formula4pad2(d.minute);
                        buf.val = `${buf.val}${_p}`;
                        i = i + 2 | 0;
                      } else {
                        const _bind$4 = i;
                        if (_bind$4 < 0 || _bind$4 >= chars.len) {
                          $panic();
                        }
                        if (chars.buf[_bind$4] === 109) {
                          const _p = _M0MPC13int3Int18to__string_2einner(d.minute, 10);
                          buf.val = `${buf.val}${_p}`;
                          i = i + 1 | 0;
                        } else {
                          let _tmp$7;
                          if ((i + 1 | 0) < len) {
                            let _tmp$8;
                            const _bind$5 = i;
                            if (_bind$5 < 0 || _bind$5 >= chars.len) {
                              $panic();
                            }
                            if (chars.buf[_bind$5] === 115) {
                              const _bind$6 = i + 1 | 0;
                              if (_bind$6 < 0 || _bind$6 >= chars.len) {
                                $panic();
                              }
                              _tmp$8 = chars.buf[_bind$6] === 115;
                            } else {
                              _tmp$8 = false;
                            }
                            _tmp$7 = _tmp$8;
                          } else {
                            _tmp$7 = false;
                          }
                          if (_tmp$7) {
                            const _p = _M0FP27dootask7formula4pad2(d.second);
                            buf.val = `${buf.val}${_p}`;
                            i = i + 2 | 0;
                          } else {
                            const _bind$5 = i;
                            if (_bind$5 < 0 || _bind$5 >= chars.len) {
                              $panic();
                            }
                            if (chars.buf[_bind$5] === 115) {
                              const _p = _M0MPC13int3Int18to__string_2einner(d.second, 10);
                              buf.val = `${buf.val}${_p}`;
                              i = i + 1 | 0;
                            } else {
                              const _bind$6 = i;
                              if (_bind$6 < 0 || _bind$6 >= chars.len) {
                                $panic();
                              }
                              _M0IPB13StringBuilderPB6Logger11write__char(buf, chars.buf[_bind$6]);
                              i = i + 1 | 0;
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
      continue;
    } else {
      break;
    }
  }
  return buf.val;
}
function _M0FP27dootask7formula17civil__from__days(z) {
  const z1 = BigInt.asUintN(64, z + 719468n);
  const _tmp = BigInt.asIntN(64, z1) >= BigInt.asIntN(64, 0n) ? z1 : BigInt.asUintN(64, z1 - 146096n);
  if (146097n === 0n) {
    $panic();
  }
  const era = BigInt.asUintN(64, BigInt.asIntN(64, _tmp) / BigInt.asIntN(64, 146097n));
  const doe = BigInt.asUintN(64, z1 - BigInt.asUintN(64, era * 146097n));
  if (1460n === 0n) {
    $panic();
  }
  const _tmp$2 = BigInt.asUintN(64, doe - BigInt.asUintN(64, BigInt.asIntN(64, doe) / BigInt.asIntN(64, 1460n)));
  if (36524n === 0n) {
    $panic();
  }
  const _tmp$3 = BigInt.asUintN(64, _tmp$2 + BigInt.asUintN(64, BigInt.asIntN(64, doe) / BigInt.asIntN(64, 36524n)));
  if (146096n === 0n) {
    $panic();
  }
  const _tmp$4 = BigInt.asUintN(64, _tmp$3 - BigInt.asUintN(64, BigInt.asIntN(64, doe) / BigInt.asIntN(64, 146096n)));
  if (365n === 0n) {
    $panic();
  }
  const yoe = BigInt.asUintN(64, BigInt.asIntN(64, _tmp$4) / BigInt.asIntN(64, 365n));
  const y0 = BigInt.asUintN(64, yoe + BigInt.asUintN(64, era * 400n));
  const _tmp$5 = BigInt.asUintN(64, 365n * yoe);
  if (4n === 0n) {
    $panic();
  }
  const _tmp$6 = BigInt.asUintN(64, _tmp$5 + BigInt.asUintN(64, BigInt.asIntN(64, yoe) / BigInt.asIntN(64, 4n)));
  if (100n === 0n) {
    $panic();
  }
  const doy = BigInt.asUintN(64, doe - BigInt.asUintN(64, _tmp$6 - BigInt.asUintN(64, BigInt.asIntN(64, yoe) / BigInt.asIntN(64, 100n))));
  const _tmp$7 = BigInt.asUintN(64, BigInt.asUintN(64, 5n * doy) + 2n);
  if (153n === 0n) {
    $panic();
  }
  const mp = BigInt.asUintN(64, BigInt.asIntN(64, _tmp$7) / BigInt.asIntN(64, 153n));
  const _tmp$8 = BigInt.asUintN(64, BigInt.asUintN(64, 153n * mp) + 2n);
  if (5n === 0n) {
    $panic();
  }
  const d = BigInt.asUintN(64, BigInt.asUintN(64, doy - BigInt.asUintN(64, BigInt.asIntN(64, _tmp$8) / BigInt.asIntN(64, 5n))) + 1n);
  const m = BigInt.asIntN(64, mp) < BigInt.asIntN(64, 10n) ? BigInt.asUintN(64, mp + 3n) : BigInt.asUintN(64, mp - 9n);
  const y = BigInt.asIntN(64, m) <= BigInt.asIntN(64, 2n) ? BigInt.asUintN(64, y0 + 1n) : y0;
  return { _0: Number(BigInt.asIntN(32, y)) | 0, _1: Number(BigInt.asIntN(32, m)) | 0, _2: Number(BigInt.asIntN(32, d)) | 0 };
}
function _M0FP27dootask7formula21date__from__epoch__ms(ms, has_time) {
  if (86400000n === 0n) {
    $panic();
  }
  let days = BigInt.asUintN(64, BigInt.asIntN(64, ms) / BigInt.asIntN(64, 86400000n));
  if (86400000n === 0n) {
    $panic();
  }
  let rem = BigInt.asUintN(64, BigInt.asIntN(64, ms) % BigInt.asIntN(64, 86400000n));
  if (BigInt.asIntN(64, rem) < BigInt.asIntN(64, 0n)) {
    rem = BigInt.asUintN(64, rem + 86400000n);
    days = BigInt.asUintN(64, days - 1n);
  }
  const _bind = _M0FP27dootask7formula17civil__from__days(days);
  const _year = _bind._0;
  const _month = _bind._1;
  const _day = _bind._2;
  const _tmp = rem;
  if (1000n === 0n) {
    $panic();
  }
  const total_secs = Number(BigInt.asIntN(32, BigInt.asUintN(64, BigInt.asIntN(64, _tmp) / BigInt.asIntN(64, 1000n)))) | 0;
  const hour = total_secs / 3600 | 0;
  const minute = (total_secs % 3600 | 0) / 60 | 0;
  const second = total_secs % 60 | 0;
  return new _M0TP27dootask7formula10ParsedDate(_year, _month, _day, hour, minute, second, has_time);
}
function _M0FP27dootask7formula17days__from__civil(y, m, d) {
  const y64 = BigInt.asUintN(64, BigInt(y));
  const m64 = BigInt.asUintN(64, BigInt(m));
  const d64 = BigInt.asUintN(64, BigInt(d));
  const y_adj = BigInt.asIntN(64, m64) <= BigInt.asIntN(64, 2n) ? BigInt.asUintN(64, y64 - 1n) : y64;
  const _tmp = BigInt.asIntN(64, y_adj) >= BigInt.asIntN(64, 0n) ? y_adj : BigInt.asUintN(64, y_adj - 399n);
  if (400n === 0n) {
    $panic();
  }
  const era = BigInt.asUintN(64, BigInt.asIntN(64, _tmp) / BigInt.asIntN(64, 400n));
  const yoe = BigInt.asUintN(64, y_adj - BigInt.asUintN(64, era * 400n));
  const m_adj = BigInt.asIntN(64, m64) > BigInt.asIntN(64, 2n) ? BigInt.asUintN(64, m64 - 3n) : BigInt.asUintN(64, m64 + 9n);
  const _tmp$2 = BigInt.asUintN(64, BigInt.asUintN(64, 153n * m_adj) + 2n);
  if (5n === 0n) {
    $panic();
  }
  const doy = BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asIntN(64, _tmp$2) / BigInt.asIntN(64, 5n)) + d64) - 1n);
  const _tmp$3 = BigInt.asUintN(64, yoe * 365n);
  if (4n === 0n) {
    $panic();
  }
  const _tmp$4 = BigInt.asUintN(64, _tmp$3 + BigInt.asUintN(64, BigInt.asIntN(64, yoe) / BigInt.asIntN(64, 4n)));
  if (100n === 0n) {
    $panic();
  }
  const doe = BigInt.asUintN(64, BigInt.asUintN(64, _tmp$4 - BigInt.asUintN(64, BigInt.asIntN(64, yoe) / BigInt.asIntN(64, 100n))) + doy);
  return BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, era * 146097n) + doe) - 719468n);
}
function _M0FP27dootask7formula14is__leap__year(y) {
  return (y % 4 | 0) === 0 && (y % 100 | 0) !== 0 || (y % 400 | 0) === 0;
}
function _M0FP27dootask7formula15days__in__month(y, m) {
  switch (m) {
    case 1: {
      return 31;
    }
    case 3: {
      return 31;
    }
    case 5: {
      return 31;
    }
    case 7: {
      return 31;
    }
    case 8: {
      return 31;
    }
    case 10: {
      return 31;
    }
    case 12: {
      return 31;
    }
    case 4: {
      return 30;
    }
    case 6: {
      return 30;
    }
    case 9: {
      return 30;
    }
    case 11: {
      return 30;
    }
    case 2: {
      return _M0FP27dootask7formula14is__leap__year(y) ? 29 : 28;
    }
    default: {
      return 30;
    }
  }
}
function _M0FP27dootask7formula20parse__digits__slice(chars, start, count) {
  if ((start + count | 0) > chars.len || count <= 0) {
    return undefined;
  }
  let acc = 0;
  let _tmp = 0;
  while (true) {
    const i = _tmp;
    if (i < count) {
      const _bind = start + i | 0;
      if (_bind < 0 || _bind >= chars.len) {
        $panic();
      }
      const c = chars.buf[_bind];
      if (c >= 48 && c <= 57) {
        acc = (Math.imul(acc, 10) | 0) + (c - 48 | 0) | 0;
      } else {
        return undefined;
      }
      _tmp = i + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return acc;
}
function _M0FP27dootask7formula19parse__date__string(raw) {
  const s = _M0MPC16string10StringView9to__owned(_M0MPC16string6String4trim(raw, undefined));
  const chars = _M0MPC16string6String9to__array(s);
  const len = chars.len;
  if (len < 8) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid date string '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  const _bind = _M0FP27dootask7formula20parse__digits__slice(chars, 0, 4);
  let year;
  if (_bind === undefined) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid date string '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  } else {
    const _Some = _bind;
    year = _Some;
  }
  let _tmp;
  if (len <= 4) {
    _tmp = true;
  } else {
    let _tmp$2;
    if (4 >= chars.len) {
      $panic();
    }
    if (chars.buf[4] !== 45) {
      if (4 >= chars.len) {
        $panic();
      }
      _tmp$2 = chars.buf[4] !== 47;
    } else {
      _tmp$2 = false;
    }
    _tmp = _tmp$2;
  }
  if (_tmp) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid date string '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  let pos = 5;
  let month = 0;
  let m_digits = 0;
  while (true) {
    let _tmp$2;
    if (pos < len) {
      let _tmp$3;
      const _bind$2 = pos;
      if (_bind$2 < 0 || _bind$2 >= chars.len) {
        $panic();
      }
      if (_M0FP27dootask7formula16is__ascii__digit(chars.buf[_bind$2])) {
        _tmp$3 = m_digits < 2;
      } else {
        _tmp$3 = false;
      }
      _tmp$2 = _tmp$3;
    } else {
      _tmp$2 = false;
    }
    if (_tmp$2) {
      const _tmp$3 = Math.imul(month, 10) | 0;
      const _bind$2 = pos;
      if (_bind$2 < 0 || _bind$2 >= chars.len) {
        $panic();
      }
      month = _tmp$3 + (chars.buf[_bind$2] - 48 | 0) | 0;
      pos = pos + 1 | 0;
      m_digits = m_digits + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  let _tmp$2;
  if (m_digits === 0) {
    _tmp$2 = true;
  } else {
    let _tmp$3;
    if (pos >= len) {
      _tmp$3 = true;
    } else {
      let _tmp$4;
      const _bind$2 = pos;
      if (_bind$2 < 0 || _bind$2 >= chars.len) {
        $panic();
      }
      if (chars.buf[_bind$2] !== 45) {
        const _bind$3 = pos;
        if (_bind$3 < 0 || _bind$3 >= chars.len) {
          $panic();
        }
        _tmp$4 = chars.buf[_bind$3] !== 47;
      } else {
        _tmp$4 = false;
      }
      _tmp$3 = _tmp$4;
    }
    _tmp$2 = _tmp$3;
  }
  if (_tmp$2) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid date string '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  pos = pos + 1 | 0;
  let day = 0;
  let d_digits = 0;
  while (true) {
    let _tmp$3;
    if (pos < len) {
      let _tmp$4;
      const _bind$2 = pos;
      if (_bind$2 < 0 || _bind$2 >= chars.len) {
        $panic();
      }
      if (_M0FP27dootask7formula16is__ascii__digit(chars.buf[_bind$2])) {
        _tmp$4 = d_digits < 2;
      } else {
        _tmp$4 = false;
      }
      _tmp$3 = _tmp$4;
    } else {
      _tmp$3 = false;
    }
    if (_tmp$3) {
      const _tmp$4 = Math.imul(day, 10) | 0;
      const _bind$2 = pos;
      if (_bind$2 < 0 || _bind$2 >= chars.len) {
        $panic();
      }
      day = _tmp$4 + (chars.buf[_bind$2] - 48 | 0) | 0;
      pos = pos + 1 | 0;
      d_digits = d_digits + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  if (d_digits === 0) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid date string '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  if (month < 1 || (month > 12 || (day < 1 || day > _M0FP27dootask7formula15days__in__month(year, month)))) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Date out of range: '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  if (pos === len) {
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE2Ok(new _M0TP27dootask7formula10ParsedDate(year, month, day, 0, 0, 0, false));
  }
  let _tmp$3;
  const _bind$2 = pos;
  if (_bind$2 < 0 || _bind$2 >= chars.len) {
    $panic();
  }
  if (chars.buf[_bind$2] !== 84) {
    let _tmp$4;
    const _bind$3 = pos;
    if (_bind$3 < 0 || _bind$3 >= chars.len) {
      $panic();
    }
    if (chars.buf[_bind$3] !== 116) {
      const _bind$4 = pos;
      if (_bind$4 < 0 || _bind$4 >= chars.len) {
        $panic();
      }
      _tmp$4 = chars.buf[_bind$4] !== 32;
    } else {
      _tmp$4 = false;
    }
    _tmp$3 = _tmp$4;
  } else {
    _tmp$3 = false;
  }
  if (_tmp$3) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid datetime separator in '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  pos = pos + 1 | 0;
  const _bind$3 = _M0FP27dootask7formula20parse__digits__slice(chars, pos, 2);
  let hour;
  if (_bind$3 === undefined) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid hour in '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  } else {
    const _Some = _bind$3;
    hour = _Some;
  }
  pos = pos + 2 | 0;
  let _tmp$4;
  if (pos >= len) {
    _tmp$4 = true;
  } else {
    const _bind$4 = pos;
    if (_bind$4 < 0 || _bind$4 >= chars.len) {
      $panic();
    }
    _tmp$4 = chars.buf[_bind$4] !== 58;
  }
  if (_tmp$4) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid time format in '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  pos = pos + 1 | 0;
  const _bind$4 = _M0FP27dootask7formula20parse__digits__slice(chars, pos, 2);
  let minute;
  if (_bind$4 === undefined) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid minute in '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  } else {
    const _Some = _bind$4;
    minute = _Some;
  }
  pos = pos + 2 | 0;
  let second = 0;
  let _tmp$5;
  if (pos < len) {
    const _bind$5 = pos;
    if (_bind$5 < 0 || _bind$5 >= chars.len) {
      $panic();
    }
    _tmp$5 = chars.buf[_bind$5] === 58;
  } else {
    _tmp$5 = false;
  }
  if (_tmp$5) {
    pos = pos + 1 | 0;
    const _bind$5 = _M0FP27dootask7formula20parse__digits__slice(chars, pos, 2);
    let _tmp$6;
    if (_bind$5 === undefined) {
      const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p = "Invalid second in '";
      _string_builder.val = `${_string_builder.val}${_p}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
      const _p$2 = "'";
      _string_builder.val = `${_string_builder.val}${_p$2}`;
      return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
    } else {
      const _Some = _bind$5;
      _tmp$6 = _Some;
    }
    second = _tmp$6;
    pos = pos + 2 | 0;
  }
  if (hour < 0 || (hour > 23 || (minute < 0 || (minute > 59 || (second < 0 || second > 59))))) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Time out of range in '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  let _tmp$6;
  if (pos < len) {
    const _bind$5 = pos;
    if (_bind$5 < 0 || _bind$5 >= chars.len) {
      $panic();
    }
    _tmp$6 = chars.buf[_bind$5] === 46;
  } else {
    _tmp$6 = false;
  }
  if (_tmp$6) {
    pos = pos + 1 | 0;
    while (true) {
      let _tmp$7;
      if (pos < len) {
        const _bind$5 = pos;
        if (_bind$5 < 0 || _bind$5 >= chars.len) {
          $panic();
        }
        _tmp$7 = _M0FP27dootask7formula16is__ascii__digit(chars.buf[_bind$5]);
      } else {
        _tmp$7 = false;
      }
      if (_tmp$7) {
        pos = pos + 1 | 0;
        continue;
      } else {
        break;
      }
    }
  }
  let tz_offset_secs = 0n;
  if (pos < len) {
    let _tmp$7;
    const _bind$5 = pos;
    if (_bind$5 < 0 || _bind$5 >= chars.len) {
      $panic();
    }
    if (chars.buf[_bind$5] === 90) {
      _tmp$7 = true;
    } else {
      const _bind$6 = pos;
      if (_bind$6 < 0 || _bind$6 >= chars.len) {
        $panic();
      }
      _tmp$7 = chars.buf[_bind$6] === 122;
    }
    if (_tmp$7) {
      pos = pos + 1 | 0;
    } else {
      let _tmp$8;
      const _bind$6 = pos;
      if (_bind$6 < 0 || _bind$6 >= chars.len) {
        $panic();
      }
      if (chars.buf[_bind$6] === 43) {
        _tmp$8 = true;
      } else {
        const _bind$7 = pos;
        if (_bind$7 < 0 || _bind$7 >= chars.len) {
          $panic();
        }
        _tmp$8 = chars.buf[_bind$7] === 45;
      }
      if (_tmp$8) {
        let sign;
        const _bind$7 = pos;
        if (_bind$7 < 0 || _bind$7 >= chars.len) {
          $panic();
        }
        if (chars.buf[_bind$7] === 43) {
          sign = 1n;
        } else {
          sign = 18446744073709551615n;
        }
        pos = pos + 1 | 0;
        const _bind$8 = _M0FP27dootask7formula20parse__digits__slice(chars, pos, 2);
        let tz_h;
        if (_bind$8 === undefined) {
          const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
          const _p = "Invalid timezone offset in '";
          _string_builder.val = `${_string_builder.val}${_p}`;
          _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
          const _p$2 = "'";
          _string_builder.val = `${_string_builder.val}${_p$2}`;
          return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
        } else {
          const _Some = _bind$8;
          tz_h = _Some;
        }
        pos = pos + 2 | 0;
        let _tmp$9;
        if (pos < len) {
          const _bind$9 = pos;
          if (_bind$9 < 0 || _bind$9 >= chars.len) {
            $panic();
          }
          _tmp$9 = chars.buf[_bind$9] === 58;
        } else {
          _tmp$9 = false;
        }
        if (_tmp$9) {
          pos = pos + 1 | 0;
        }
        const _bind$9 = _M0FP27dootask7formula20parse__digits__slice(chars, pos, 2);
        let tz_m;
        if (_bind$9 === undefined) {
          const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
          const _p = "Invalid timezone offset in '";
          _string_builder.val = `${_string_builder.val}${_p}`;
          _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
          const _p$2 = "'";
          _string_builder.val = `${_string_builder.val}${_p$2}`;
          return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
        } else {
          const _Some = _bind$9;
          tz_m = _Some;
        }
        pos = pos + 2 | 0;
        tz_offset_secs = BigInt.asUintN(64, sign * BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt(tz_h)) * 3600n) + BigInt.asUintN(64, BigInt.asUintN(64, BigInt(tz_m)) * 60n)));
      }
    }
  }
  if (pos !== len) {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Unexpected trailing characters in date '";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, raw);
    const _p$2 = "'";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  if (BigInt.asUintN(64, tz_offset_secs) !== BigInt.asUintN(64, 0n)) {
    const base_days = _M0FP27dootask7formula17days__from__civil(year, month, day);
    const total_ms = BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, base_days * 86400n) + BigInt.asUintN(64, BigInt.asUintN(64, BigInt(hour)) * 3600n)) + BigInt.asUintN(64, BigInt.asUintN(64, BigInt(minute)) * 60n)) + BigInt.asUintN(64, BigInt(second))) - tz_offset_secs) * 1000n);
    return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE2Ok(_M0FP27dootask7formula21date__from__epoch__ms(total_ms, true));
  }
  return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE2Ok(new _M0TP27dootask7formula10ParsedDate(year, month, day, hour, minute, second, true));
}
function _M0FP27dootask7formula18parse__date__value(v) {
  switch (v.$tag) {
    case 4: {
      const _Err = v;
      const _e = _Err._0;
      return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(_e);
    }
    case 1: {
      const _Num = v;
      const _ms = _Num._0;
      return _ms !== _ms || (_ms > _M0FPB18double__max__value || _ms < _M0FPB18double__min__value) ? _M0FP27dootask7formula18parse__date__valueN6constrS3894 : new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE2Ok(_M0FP27dootask7formula21date__from__epoch__ms($i64_trunc_f64(_ms), true));
    }
    case 2: {
      const _Str = v;
      const _s = _Str._0;
      const _bind = _M0FP27dootask7formula19parse__date__string(_s);
      if (_bind.$tag === 1) {
        const _Ok = _bind;
        const _d = _Ok._0;
        return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE2Ok(_d);
      } else {
        const _Err$2 = _bind;
        const _e$2 = _Err$2._0;
        const _bind$2 = _M0FP27dootask7formula21parse__number__string(_s);
        if (_bind$2.$tag === 1) {
          const _Some = _bind$2;
          const _ms$2 = _Some._0;
          return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE2Ok(_M0FP27dootask7formula21date__from__epoch__ms($i64_trunc_f64(_ms$2), true));
        } else {
          return new _M0DTPB6ResultGRP27dootask7formula10ParsedDateRP27dootask7formula12FormulaErrorE3Err(_e$2);
        }
      }
    }
    case 0: {
      return _M0FP27dootask7formula18parse__date__valueN6constrS3896;
    }
    default: {
      return _M0FP27dootask7formula18parse__date__valueN6constrS3898;
    }
  }
}
function _M0FP27dootask7formula8fn__text(args) {
  if (args.len < 1 || args.len > 2) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("TEXT", "1..2", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  let val;
  if (_bind.$tag === 4) {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    val = _bind;
  }
  if (args.len === 1) {
    return new _M0DTP27dootask7formula5Value3Str(_M0MP27dootask7formula5Value19to__display__string(val));
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = args.buf[1];
  let fmt;
  if (_bind$2.$tag === 4) {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    fmt = _M0MP27dootask7formula5Value19to__display__string(_bind$2);
  }
  if (_M0MPC16string6String8contains(fmt, _M0FP27dootask7formula8fn__textN6recordS3914) || (_M0MPC16string6String8contains(fmt, _M0FP27dootask7formula8fn__textN6recordS3915) || (_M0MPC16string6String8contains(fmt, _M0FP27dootask7formula8fn__textN6recordS3916) || (_M0MPC16string6String8contains(fmt, _M0FP27dootask7formula8fn__textN6recordS3917) || _M0MPC16string6String8contains(fmt, _M0FP27dootask7formula8fn__textN6recordS3918))))) {
    const _bind$3 = _M0FP27dootask7formula18parse__date__value(val);
    if (_bind$3.$tag === 1) {
      const _Ok = _bind$3;
      const _d = _Ok._0;
      return new _M0DTP27dootask7formula5Value3Str(_M0FP27dootask7formula20format__parsed__date(_d, fmt));
    }
  }
  const is_percent = _M0MPC16string6String11has__suffix(fmt, _M0FP27dootask7formula8fn__textN6recordS3919);
  let core_fmt;
  if (is_percent) {
    const chars = _M0MPC16string6String9to__array(fmt);
    core_fmt = _M0FP27dootask7formula12slice__chars(chars, 0, chars.len - 1 | 0);
  } else {
    core_fmt = fmt;
  }
  const use_commas = _M0MPC16string6String8contains(core_fmt, _M0FP27dootask7formula8fn__textN6recordS3920);
  const _bind$3 = _M0MPC16string6String4find(core_fmt, _M0FP27dootask7formula8fn__textN6recordS3921);
  let decimals;
  if (_bind$3 === undefined) {
    decimals = 0;
  } else {
    const _Some = _bind$3;
    const _dot_idx = _Some;
    const chars = _M0MPC16string6String9to__array(core_fmt);
    let cnt = 0;
    let _tmp = _dot_idx + 1 | 0;
    while (true) {
      const i = _tmp;
      if (i < chars.len) {
        let _tmp$2;
        if (i < 0 || i >= chars.len) {
          $panic();
        }
        if (chars.buf[i] === 48) {
          _tmp$2 = true;
        } else {
          if (i < 0 || i >= chars.len) {
            $panic();
          }
          _tmp$2 = chars.buf[i] === 35;
        }
        if (_tmp$2) {
          cnt = cnt + 1 | 0;
        }
        _tmp = i + 1 | 0;
        continue;
      } else {
        break;
      }
    }
    decimals = cnt;
  }
  const _bind$4 = _M0MP27dootask7formula5Value10to__number(val);
  if (_bind$4.$tag === 1) {
    const _Ok = _bind$4;
    const _n = _Ok._0;
    const scaled = is_percent ? _n * 100 : _n;
    const formatted = _M0FP27dootask7formula22format__fixed__decimal(scaled, decimals, use_commas);
    return new _M0DTP27dootask7formula5Value3Str(is_percent ? `${formatted}%` : formatted);
  } else {
    return new _M0DTP27dootask7formula5Value3Str(_M0MP27dootask7formula5Value19to__display__string(val));
  }
}
function _M0FP27dootask7formula9fn__value(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("VALUE", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = args.buf[0];
  switch (_bind.$tag) {
    case 4: {
      const _Err = _bind;
      const _e = _Err._0;
      return new _M0DTP27dootask7formula5Value3Err(_e);
    }
    case 0: {
      return _M0FP27dootask7formula9fn__valueN6constrS3951;
    }
    case 1: {
      const _Num = _bind;
      const _n = _Num._0;
      return new _M0DTP27dootask7formula5Value3Num(_n);
    }
    case 3: {
      const _Bool = _bind;
      const _x = _Bool._0;
      if (_x === true) {
        return _M0FP27dootask7formula9fn__valueN6constrS3952;
      } else {
        return _M0FP27dootask7formula9fn__valueN6constrS3953;
      }
    }
    default: {
      const _Str = _bind;
      const _s = _Str._0;
      const _bind$2 = _M0FP27dootask7formula21parse__number__string(_s);
      if (_bind$2.$tag === 1) {
        const _Some = _bind$2;
        const _n$2 = _Some._0;
        return new _M0DTP27dootask7formula5Value3Num(_n$2);
      } else {
        const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
        const _p = "VALUE cannot parse '";
        _string_builder.val = `${_string_builder.val}${_p}`;
        _M0MPB13StringBuilder13write__objectGsE(_string_builder, _s);
        const _p$2 = "' as number";
        _string_builder.val = `${_string_builder.val}${_p$2}`;
        return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
      }
    }
  }
}
function _M0FP27dootask7formula7fn__sum(args) {
  if (args.len < 1) {
    return _M0FP27dootask7formula7fn__sumN6constrS3969;
  }
  let acc = 0;
  const _bind = args.len;
  const _bind$2 = args.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const arg = _bind$2[_];
      _L: {
        switch (arg.$tag) {
          case 0: {
            break _L;
          }
          case 4: {
            const _Err = arg;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
          default: {
            const _bind$3 = _M0MP27dootask7formula5Value10to__number(arg);
            if (_bind$3.$tag === 1) {
              const _Ok = _bind$3;
              const _n = _Ok._0;
              acc = acc + _n;
            } else {
              const _Err$2 = _bind$3;
              const _e$2 = _Err$2._0;
              return new _M0DTP27dootask7formula5Value3Err(_e$2);
            }
          }
        }
        break _L;
      }
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return new _M0DTP27dootask7formula5Value3Num(acc);
}
function _M0FP27dootask7formula7fn__avg(name, args) {
  if (args.len < 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError(name, ">=1", 0));
  }
  let acc = 0;
  let count = 0;
  const _bind = args.len;
  const _bind$2 = args.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const arg = _bind$2[_];
      _L: {
        switch (arg.$tag) {
          case 0: {
            break _L;
          }
          case 4: {
            const _Err = arg;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
          default: {
            const _bind$3 = _M0MP27dootask7formula5Value10to__number(arg);
            if (_bind$3.$tag === 1) {
              const _Ok = _bind$3;
              const _n = _Ok._0;
              acc = acc + _n;
              count = count + 1 | 0;
            } else {
              const _Err$2 = _bind$3;
              const _e$2 = _Err$2._0;
              return new _M0DTP27dootask7formula5Value3Err(_e$2);
            }
          }
        }
        break _L;
      }
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return count === 0 ? new _M0DTP27dootask7formula5Value3Err(_M0DTP27dootask7formula12FormulaError9DivByZero__) : new _M0DTP27dootask7formula5Value3Num(acc / (count + 0));
}
function _M0FP27dootask7formula7fn__min(args) {
  if (args.len < 1) {
    return _M0FP27dootask7formula7fn__minN6constrS4003;
  }
  let has_val = false;
  let best = 0;
  const _bind = args.len;
  const _bind$2 = args.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const arg = _bind$2[_];
      _L: {
        switch (arg.$tag) {
          case 0: {
            break _L;
          }
          case 4: {
            const _Err = arg;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
          default: {
            const _bind$3 = _M0MP27dootask7formula5Value10to__number(arg);
            if (_bind$3.$tag === 1) {
              const _Ok = _bind$3;
              const _n = _Ok._0;
              if (!has_val || _n < best) {
                best = _n;
                has_val = true;
              }
            } else {
              const _Err$2 = _bind$3;
              const _e$2 = _Err$2._0;
              return new _M0DTP27dootask7formula5Value3Err(_e$2);
            }
          }
        }
        break _L;
      }
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return new _M0DTP27dootask7formula5Value3Num(has_val ? best : 0);
}
function _M0FP27dootask7formula7fn__max(args) {
  if (args.len < 1) {
    return _M0FP27dootask7formula7fn__maxN6constrS4021;
  }
  let has_val = false;
  let best = 0;
  const _bind = args.len;
  const _bind$2 = args.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const arg = _bind$2[_];
      _L: {
        switch (arg.$tag) {
          case 0: {
            break _L;
          }
          case 4: {
            const _Err = arg;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
          default: {
            const _bind$3 = _M0MP27dootask7formula5Value10to__number(arg);
            if (_bind$3.$tag === 1) {
              const _Ok = _bind$3;
              const _n = _Ok._0;
              if (!has_val || _n > best) {
                best = _n;
                has_val = true;
              }
            } else {
              const _Err$2 = _bind$3;
              const _e$2 = _Err$2._0;
              return new _M0DTP27dootask7formula5Value3Err(_e$2);
            }
          }
        }
        break _L;
      }
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return new _M0DTP27dootask7formula5Value3Num(has_val ? best : 0);
}
function _M0FP27dootask7formula9fn__round(args) {
  if (args.len < 1 || args.len > 2) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("ROUND", "1..2", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0MP27dootask7formula5Value10to__number(args.buf[0]);
  let n;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    n = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  let digits;
  if (args.len === 2) {
    if (1 >= args.len) {
      $panic();
    }
    const _bind$2 = _M0MP27dootask7formula5Value10to__number(args.buf[1]);
    if (_bind$2.$tag === 1) {
      const _Ok = _bind$2;
      const _d = _Ok._0;
      digits = _M0MPC16double6Double7to__int(_M0MPC16double6Double5trunc(_d));
    } else {
      const _Err = _bind$2;
      const _e = _Err._0;
      return new _M0DTP27dootask7formula5Value3Err(_e);
    }
  } else {
    digits = 0;
  }
  if (digits === 0) {
    const r = _M0FP27dootask7formula29round__half__away__from__zero(n);
    return new _M0DTP27dootask7formula5Value3Num(r === 0 ? 0 : r);
  } else {
    if (digits > 0) {
      const factor = _M0FPC14math3pow(10, digits + 0);
      const r = _M0FP27dootask7formula29round__half__away__from__zero(n * factor) / factor;
      return new _M0DTP27dootask7formula5Value3Num(r === 0 ? 0 : r);
    } else {
      const factor = _M0FPC14math3pow(10, (-digits | 0) + 0);
      const r = _M0FP27dootask7formula29round__half__away__from__zero(n / factor) * factor;
      return new _M0DTP27dootask7formula5Value3Num(r === 0 ? 0 : r);
    }
  }
}
function _M0FP27dootask7formula9fn__floor(args) {
  if (args.len < 1 || args.len > 2) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("FLOOR", "1..2", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0MP27dootask7formula5Value10to__number(args.buf[0]);
  let n;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    n = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (args.len === 1) {
    return new _M0DTP27dootask7formula5Value3Num(_M0FPC16double5floor(n));
  } else {
    if (1 >= args.len) {
      $panic();
    }
    const _bind$2 = _M0MP27dootask7formula5Value10to__number(args.buf[1]);
    let sig;
    if (_bind$2.$tag === 1) {
      const _Ok = _bind$2;
      sig = _Ok._0;
    } else {
      const _Err = _bind$2;
      const _e = _Err._0;
      return new _M0DTP27dootask7formula5Value3Err(_e);
    }
    if (sig === 0) {
      return new _M0DTP27dootask7formula5Value3Err(_M0DTP27dootask7formula12FormulaError9DivByZero__);
    }
    return new _M0DTP27dootask7formula5Value3Num(_M0FPC16double5floor(n / sig) * sig);
  }
}
function _M0FP27dootask7formula8fn__ceil(name, args) {
  if (args.len < 1 || args.len > 2) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError(name, "1..2", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0MP27dootask7formula5Value10to__number(args.buf[0]);
  let n;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    n = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (args.len === 1) {
    const r = _M0FPC16double4ceil(n);
    return new _M0DTP27dootask7formula5Value3Num(r === 0 ? 0 : r);
  } else {
    if (1 >= args.len) {
      $panic();
    }
    const _bind$2 = _M0MP27dootask7formula5Value10to__number(args.buf[1]);
    let sig;
    if (_bind$2.$tag === 1) {
      const _Ok = _bind$2;
      sig = _Ok._0;
    } else {
      const _Err = _bind$2;
      const _e = _Err._0;
      return new _M0DTP27dootask7formula5Value3Err(_e);
    }
    if (sig === 0) {
      return new _M0DTP27dootask7formula5Value3Err(_M0DTP27dootask7formula12FormulaError9DivByZero__);
    }
    const r = _M0FPC16double4ceil(n / sig) * sig;
    return new _M0DTP27dootask7formula5Value3Num(r === 0 ? 0 : r);
  }
}
function _M0FP27dootask7formula7fn__abs(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("ABS", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0MP27dootask7formula5Value10to__number(args.buf[0]);
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    const _n = _Ok._0;
    return new _M0DTP27dootask7formula5Value3Num(Math.abs(_n));
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
}
function _M0FP27dootask7formula7fn__int(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("INT", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0MP27dootask7formula5Value10to__number(args.buf[0]);
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    const _n = _Ok._0;
    return new _M0DTP27dootask7formula5Value3Num(_M0FPC16double5floor(_n));
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
}
function _M0FP27dootask7formula7fn__mod(args) {
  if (args.len !== 2) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("MOD", "2", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0MP27dootask7formula5Value10to__number(args.buf[0]);
  let n;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    n = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = _M0MP27dootask7formula5Value10to__number(args.buf[1]);
  let d;
  if (_bind$2.$tag === 1) {
    const _Ok = _bind$2;
    d = _Ok._0;
  } else {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (d === 0) {
    return new _M0DTP27dootask7formula5Value3Err(_M0DTP27dootask7formula12FormulaError9DivByZero__);
  }
  const res = n - d * _M0FPC16double5floor(n / d);
  return new _M0DTP27dootask7formula5Value3Num(res === 0 ? 0 : res);
}
function _M0FP27dootask7formula9fn__power(args) {
  if (args.len !== 2) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("POWER", "2", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0MP27dootask7formula5Value10to__number(args.buf[0]);
  let base;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    base = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = _M0MP27dootask7formula5Value10to__number(args.buf[1]);
  let exp;
  if (_bind$2.$tag === 1) {
    const _Ok = _bind$2;
    exp = _Ok._0;
  } else {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  const res = _M0FPC14math3pow(base, exp);
  return res !== res || (res > _M0FPB18double__max__value || res < _M0FPB18double__min__value) ? _M0FP27dootask7formula9fn__powerN6constrS4105 : new _M0DTP27dootask7formula5Value3Num(res);
}
function _M0FP27dootask7formula8fn__sqrt(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("SQRT", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0MP27dootask7formula5Value10to__number(args.buf[0]);
  let n;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    n = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  return n < 0 ? _M0FP27dootask7formula8fn__sqrtN6constrS4119 : new _M0DTP27dootask7formula5Value3Num(Math.sqrt(n));
}
function _M0FP27dootask7formula9fn__count(args) {
  if (args.len < 1) {
    return _M0FP27dootask7formula9fn__countN6constrS4127;
  }
  let count = 0;
  const _bind = args.len;
  const _bind$2 = args.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const arg = _bind$2[_];
      switch (arg.$tag) {
        case 4: {
          const _Err = arg;
          const _e = _Err._0;
          return new _M0DTP27dootask7formula5Value3Err(_e);
        }
        case 1: {
          count = count + 1 | 0;
          break;
        }
      }
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return new _M0DTP27dootask7formula5Value3Num(count + 0);
}
function _M0FP27dootask7formula10fn__counta(args) {
  if (args.len < 1) {
    return _M0FP27dootask7formula10fn__countaN6constrS4138;
  }
  let count = 0;
  const _bind = args.len;
  const _bind$2 = args.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const arg = _bind$2[_];
      switch (arg.$tag) {
        case 4: {
          const _Err = arg;
          const _e = _Err._0;
          return new _M0DTP27dootask7formula5Value3Err(_e);
        }
        case 0: {
          break;
        }
        case 2: {
          const _Str = arg;
          const _s = _Str._0;
          if (_s.length > 0) {
            count = count + 1 | 0;
          }
          break;
        }
        default: {
          count = count + 1 | 0;
        }
      }
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return new _M0DTP27dootask7formula5Value3Num(count + 0);
}
function _M0FP27dootask7formula16is__blank__value(v) {
  switch (v.$tag) {
    case 0: {
      return true;
    }
    case 2: {
      const _Str = v;
      const _s = _Str._0;
      return _s.length === 0;
    }
    default: {
      return false;
    }
  }
}
function _M0FP27dootask7formula15compare__values(a, b) {
  _L: {
    if (a.$tag === 4) {
      const _Err = a;
      const _e = _Err._0;
      return new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE3Err(_e);
    } else {
      if (b.$tag === 4) {
        const _Err = b;
        const _e = _Err._0;
        return new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE3Err(_e);
      } else {
        switch (a.$tag) {
          case 1: {
            const _Num = a;
            const _x = _Num._0;
            switch (b.$tag) {
              case 1: {
                const _Num$2 = b;
                const _y = _Num$2._0;
                return new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE2Ok(_x < _y ? -1 : _x > _y ? 1 : 0);
              }
              case 0: {
                return new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE2Ok(_x < 0 ? -1 : _x > 0 ? 1 : 0);
              }
              default: {
                break _L;
              }
            }
          }
          case 2: {
            const _Str = a;
            const _x$2 = _Str._0;
            switch (b.$tag) {
              case 2: {
                const _Str$2 = b;
                const _y$2 = _Str$2._0;
                return new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE2Ok(_M0IPC16string6StringPB7Compare7compare(_x$2, _y$2));
              }
              case 0: {
                return new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE2Ok(_M0IPC16string6StringPB7Compare7compare(_x$2, ""));
              }
              default: {
                break _L;
              }
            }
          }
          case 3: {
            const _Bool = a;
            const _x$3 = _Bool._0;
            if (b.$tag === 3) {
              const _Bool$2 = b;
              const _y$3 = _Bool$2._0;
              return new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE2Ok(_x$3 === _y$3 ? 0 : !_x$3 && _y$3 ? -1 : 1);
            } else {
              break _L;
            }
          }
          default: {
            switch (b.$tag) {
              case 0: {
                return _M0FP27dootask7formula15compare__valuesN6constrS4155;
              }
              case 1: {
                const _Num$3 = b;
                const _y$3 = _Num$3._0;
                return new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE2Ok(0 < _y$3 ? -1 : 0 > _y$3 ? 1 : 0);
              }
              case 2: {
                const _Str$3 = b;
                const _y$4 = _Str$3._0;
                return new _M0DTPB6ResultGiRP27dootask7formula12FormulaErrorE2Ok(_M0IPC16string6StringPB7Compare7compare("", _y$4));
              }
              default: {
                break _L;
              }
            }
          }
        }
      }
    }
  }
  return _M0FP27dootask7formula15compare__valuesN6constrS4154;
}
function _M0FP27dootask7formula13date__to__iso(d) {
  const date_part = `${_M0FP27dootask7formula4pad4(d.year)}-${_M0FP27dootask7formula4pad2(d.month)}-${_M0FP27dootask7formula4pad2(d.day)}`;
  return d.has_time ? `${date_part}T${_M0FP27dootask7formula4pad2(d.hour)}:${_M0FP27dootask7formula4pad2(d.minute)}:${_M0FP27dootask7formula4pad2(d.second)}Z` : date_part;
}
function _M0FP27dootask7formula11fn__dateadd(args) {
  if (args.len !== 3) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("DATEADD", "3", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0FP27dootask7formula18parse__date__value(args.buf[0]);
  let d;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    d = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = _M0MP27dootask7formula5Value10to__number(args.buf[1]);
  let amount;
  if (_bind$2.$tag === 1) {
    const _Ok = _bind$2;
    const _n = _Ok._0;
    amount = _M0MPC16double6Double7to__int(_M0MPC16double6Double5trunc(_n));
  } else {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (2 >= args.len) {
    $panic();
  }
  const _bind$3 = args.buf[2];
  let unit;
  if (_bind$3.$tag === 4) {
    const _Err = _bind$3;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    unit = _M0FP27dootask7formula16ascii__to__upper(_M0MPC16string10StringView9to__owned(_M0MPC16string6String4trim(_M0MP27dootask7formula5Value19to__display__string(_bind$3), undefined)));
  }
  let res;
  switch (unit) {
    case "D": {
      const days = BigInt.asUintN(64, _M0FP27dootask7formula17days__from__civil(d.year, d.month, d.day) + BigInt.asUintN(64, BigInt(amount)));
      const _bind$4 = _M0FP27dootask7formula17civil__from__days(days);
      const _y = _bind$4._0;
      const _m = _bind$4._1;
      const _day = _bind$4._2;
      res = new _M0TP27dootask7formula10ParsedDate(_y, _m, _day, d.hour, d.minute, d.second, d.has_time);
      break;
    }
    case "W": {
      const days$2 = BigInt.asUintN(64, _M0FP27dootask7formula17days__from__civil(d.year, d.month, d.day) + BigInt.asUintN(64, BigInt.asUintN(64, BigInt(amount)) * 7n));
      const _bind$5 = _M0FP27dootask7formula17civil__from__days(days$2);
      const _y$2 = _bind$5._0;
      const _m$2 = _bind$5._1;
      const _day$2 = _bind$5._2;
      res = new _M0TP27dootask7formula10ParsedDate(_y$2, _m$2, _day$2, d.hour, d.minute, d.second, d.has_time);
      break;
    }
    case "M": {
      const total_months = ((Math.imul(d.year, 12) | 0) + (d.month - 1 | 0) | 0) + amount | 0;
      let y = total_months / 12 | 0;
      let m0 = total_months % 12 | 0;
      if (m0 < 0) {
        m0 = m0 + 12 | 0;
        y = y - 1 | 0;
      }
      const m = m0 + 1 | 0;
      const max_d = _M0FP27dootask7formula15days__in__month(y, m);
      const clamped_day = d.day > max_d ? max_d : d.day;
      res = new _M0TP27dootask7formula10ParsedDate(y, m, clamped_day, d.hour, d.minute, d.second, d.has_time);
      break;
    }
    case "Y": {
      const y$2 = d.year + amount | 0;
      const max_d$2 = _M0FP27dootask7formula15days__in__month(y$2, d.month);
      const clamped_day$2 = d.day > max_d$2 ? max_d$2 : d.day;
      res = new _M0TP27dootask7formula10ParsedDate(y$2, d.month, clamped_day$2, d.hour, d.minute, d.second, d.has_time);
      break;
    }
    default: {
      const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p = "DATEADD unit must be 'D', 'W', 'M', or 'Y', got '";
      _string_builder.val = `${_string_builder.val}${_p}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder, unit);
      const _p$2 = "'";
      _string_builder.val = `${_string_builder.val}${_p$2}`;
      return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
    }
  }
  return new _M0DTP27dootask7formula5Value3Str(_M0FP27dootask7formula13date__to__iso(res));
}
function _M0FP27dootask7formula11fn__datedif(args) {
  if (args.len !== 3) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("DATEDIF", "3", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0FP27dootask7formula18parse__date__value(args.buf[0]);
  let start;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    start = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = _M0FP27dootask7formula18parse__date__value(args.buf[1]);
  let end;
  if (_bind$2.$tag === 1) {
    const _Ok = _bind$2;
    end = _Ok._0;
  } else {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (2 >= args.len) {
    $panic();
  }
  const _bind$3 = args.buf[2];
  let unit;
  if (_bind$3.$tag === 4) {
    const _Err = _bind$3;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    unit = _M0FP27dootask7formula16ascii__to__upper(_M0MPC16string10StringView9to__owned(_M0MPC16string6String4trim(_M0MP27dootask7formula5Value19to__display__string(_bind$3), undefined)));
  }
  const start_days = _M0FP27dootask7formula17days__from__civil(start.year, start.month, start.day);
  const end_days = _M0FP27dootask7formula17days__from__civil(end.year, end.month, end.day);
  switch (unit) {
    case "D": {
      return new _M0DTP27dootask7formula5Value3Num($f64_convert_i64(BigInt.asIntN(64, BigInt.asUintN(64, end_days - start_days))));
    }
    case "M": {
      const raw_months = (Math.imul(end.year - start.year | 0, 12) | 0) + (end.month - start.month | 0) | 0;
      const adjusted = BigInt.asIntN(64, end_days) >= BigInt.asIntN(64, start_days) ? (end.day < start.day ? raw_months - 1 | 0 : raw_months) : end.day > start.day ? raw_months + 1 | 0 : raw_months;
      return new _M0DTP27dootask7formula5Value3Num(adjusted + 0);
    }
    case "Y": {
      const raw_years = end.year - start.year | 0;
      const adjusted$2 = BigInt.asIntN(64, end_days) >= BigInt.asIntN(64, start_days) ? (end.month < start.month || end.month === start.month && end.day < start.day ? raw_years - 1 | 0 : raw_years) : end.month > start.month || end.month === start.month && end.day > start.day ? raw_years + 1 | 0 : raw_years;
      return new _M0DTP27dootask7formula5Value3Num(adjusted$2 + 0);
    }
    default: {
      const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
      const _p = "DATEDIF unit must be 'D', 'M', or 'Y', got '";
      _string_builder.val = `${_string_builder.val}${_p}`;
      _M0MPB13StringBuilder13write__objectGsE(_string_builder, unit);
      const _p$2 = "'";
      _string_builder.val = `${_string_builder.val}${_p$2}`;
      return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
    }
  }
}
function _M0FP27dootask7formula7fn__day(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("DAY", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0FP27dootask7formula18parse__date__value(args.buf[0]);
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    const _d = _Ok._0;
    return new _M0DTP27dootask7formula5Value3Num(_d.day + 0);
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
}
function _M0FP27dootask7formula16fn__format__date(args) {
  if (args.len !== 2) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("FORMAT_DATE", "2", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0FP27dootask7formula18parse__date__value(args.buf[0]);
  let d;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    d = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
  if (1 >= args.len) {
    $panic();
  }
  const _bind$2 = args.buf[1];
  let pattern;
  if (_bind$2.$tag === 4) {
    const _Err = _bind$2;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  } else {
    pattern = _M0MP27dootask7formula5Value19to__display__string(_bind$2);
  }
  return new _M0DTP27dootask7formula5Value3Str(_M0FP27dootask7formula20format__parsed__date(d, pattern));
}
function _M0FP27dootask7formula9fn__month(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("MONTH", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0FP27dootask7formula18parse__date__value(args.buf[0]);
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    const _d = _Ok._0;
    return new _M0DTP27dootask7formula5Value3Num(_d.month + 0);
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
}
function _M0FP27dootask7formula7fn__now(args, now_ms) {
  if (args.len !== 0) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("NOW", "0", args.len));
  }
  const d = _M0FP27dootask7formula21date__from__epoch__ms(now_ms, true);
  return new _M0DTP27dootask7formula5Value3Str(_M0FP27dootask7formula13date__to__iso(d));
}
function _M0FP27dootask7formula9fn__today(args, now_ms) {
  if (args.len !== 0) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("TODAY", "0", args.len));
  }
  const d = _M0FP27dootask7formula21date__from__epoch__ms(now_ms, false);
  return new _M0DTP27dootask7formula5Value3Str(_M0FP27dootask7formula13date__to__iso(d));
}
function _M0FP27dootask7formula8fn__year(args) {
  if (args.len !== 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("YEAR", "1", args.len));
  }
  if (0 >= args.len) {
    $panic();
  }
  const _bind = _M0FP27dootask7formula18parse__date__value(args.buf[0]);
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    const _d = _Ok._0;
    return new _M0DTP27dootask7formula5Value3Num(_d.year + 0);
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
}
function _M0FP27dootask7formula21dispatch__eager__func(name, args, now_ms) {
  _L: {
    _L$2: {
      _L$3: {
        switch (name) {
          case "SUM": {
            return _M0FP27dootask7formula7fn__sum(args);
          }
          case "AVG": {
            break _L$3;
          }
          case "AVERAGE": {
            break _L$3;
          }
          case "MIN": {
            return _M0FP27dootask7formula7fn__min(args);
          }
          case "MAX": {
            return _M0FP27dootask7formula7fn__max(args);
          }
          case "ROUND": {
            return _M0FP27dootask7formula9fn__round(args);
          }
          case "FLOOR": {
            return _M0FP27dootask7formula9fn__floor(args);
          }
          case "CEIL": {
            break _L$2;
          }
          case "CEILING": {
            break _L$2;
          }
          case "ABS": {
            return _M0FP27dootask7formula7fn__abs(args);
          }
          case "INT": {
            return _M0FP27dootask7formula7fn__int(args);
          }
          case "MOD": {
            return _M0FP27dootask7formula7fn__mod(args);
          }
          case "POWER": {
            return _M0FP27dootask7formula9fn__power(args);
          }
          case "SQRT": {
            return _M0FP27dootask7formula8fn__sqrt(args);
          }
          case "COUNT": {
            return _M0FP27dootask7formula9fn__count(args);
          }
          case "COUNTA": {
            return _M0FP27dootask7formula10fn__counta(args);
          }
          case "CONCAT": {
            break _L;
          }
          case "CONCATENATE": {
            break _L;
          }
          case "LEN": {
            return _M0FP27dootask7formula7fn__len(args);
          }
          case "LEFT": {
            return _M0FP27dootask7formula8fn__left(args);
          }
          case "RIGHT": {
            return _M0FP27dootask7formula9fn__right(args);
          }
          case "MID": {
            return _M0FP27dootask7formula7fn__mid(args);
          }
          case "UPPER": {
            return _M0FP27dootask7formula9fn__upper(args);
          }
          case "LOWER": {
            return _M0FP27dootask7formula9fn__lower(args);
          }
          case "TRIM": {
            return _M0FP27dootask7formula8fn__trim(args);
          }
          case "CONTAINS": {
            return _M0FP27dootask7formula12fn__contains(args);
          }
          case "REPLACE": {
            return _M0FP27dootask7formula11fn__replace(args);
          }
          case "SUBSTITUTE": {
            return _M0FP27dootask7formula14fn__substitute(args);
          }
          case "SPLIT": {
            return _M0FP27dootask7formula9fn__split(args);
          }
          case "TEXT": {
            return _M0FP27dootask7formula8fn__text(args);
          }
          case "VALUE": {
            return _M0FP27dootask7formula9fn__value(args);
          }
          case "TODAY": {
            return _M0FP27dootask7formula9fn__today(args, now_ms);
          }
          case "NOW": {
            return _M0FP27dootask7formula7fn__now(args, now_ms);
          }
          case "YEAR": {
            return _M0FP27dootask7formula8fn__year(args);
          }
          case "MONTH": {
            return _M0FP27dootask7formula9fn__month(args);
          }
          case "DAY": {
            return _M0FP27dootask7formula7fn__day(args);
          }
          case "DATEDIF": {
            return _M0FP27dootask7formula11fn__datedif(args);
          }
          case "DATEADD": {
            return _M0FP27dootask7formula11fn__dateadd(args);
          }
          case "FORMAT_DATE": {
            return _M0FP27dootask7formula16fn__format__date(args);
          }
          default: {
            return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError11UnknownFunc(name));
          }
        }
      }
      return _M0FP27dootask7formula7fn__avg(name, args);
    }
    return _M0FP27dootask7formula8fn__ceil(name, args);
  }
  return _M0FP27dootask7formula10fn__concat(name, args);
}
function _M0FP27dootask7formula13values__equal(a, b) {
  switch (a.$tag) {
    case 0: {
      if (b.$tag === 0) {
        return true;
      } else {
        return false;
      }
    }
    case 1: {
      const _Num = a;
      const _x = _Num._0;
      if (b.$tag === 1) {
        const _Num$2 = b;
        const _y = _Num$2._0;
        return _x === _y;
      } else {
        return false;
      }
    }
    case 2: {
      const _Str = a;
      const _x$2 = _Str._0;
      if (b.$tag === 2) {
        const _Str$2 = b;
        const _y = _Str$2._0;
        return _x$2 === _y;
      } else {
        return false;
      }
    }
    case 3: {
      const _Bool = a;
      const _x$3 = _Bool._0;
      if (b.$tag === 3) {
        const _Bool$2 = b;
        const _y = _Bool$2._0;
        return _x$3 === _y;
      } else {
        return false;
      }
    }
    default: {
      return false;
    }
  }
}
function _M0FP27dootask7formula17eval__logic__func(name, arg_exprs, env, now_ms) {
  _L: {
    _L$2: {
      switch (name) {
        case "IF": {
          const n = arg_exprs.len;
          if (n < 2 || n > 3) {
            return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("IF", "2..3", n));
          }
          if (0 >= arg_exprs.len) {
            $panic();
          }
          const cond_val = _M0FP27dootask7formula10eval__expr(arg_exprs.buf[0], env, now_ms);
          const _bind = _M0MP27dootask7formula5Value8to__bool(cond_val);
          let cond;
          if (_bind.$tag === 1) {
            const _Ok = _bind;
            cond = _Ok._0;
          } else {
            const _Err = _bind;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
          if (cond) {
            if (1 >= arg_exprs.len) {
              $panic();
            }
            return _M0FP27dootask7formula10eval__expr(arg_exprs.buf[1], env, now_ms);
          } else {
            if (n === 3) {
              if (2 >= arg_exprs.len) {
                $panic();
              }
              return _M0FP27dootask7formula10eval__expr(arg_exprs.buf[2], env, now_ms);
            } else {
              return _M0DTP27dootask7formula5Value5Empty__;
            }
          }
        }
        case "IFS": {
          const n$2 = arg_exprs.len;
          if (n$2 < 2 || (n$2 % 2 | 0) !== 0) {
            return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("IFS", "even (>=2)", n$2));
          }
          let i = 0;
          while (true) {
            if (i < n$2) {
              const _bind$2 = i;
              if (_bind$2 < 0 || _bind$2 >= arg_exprs.len) {
                $panic();
              }
              const cond_val$2 = _M0FP27dootask7formula10eval__expr(arg_exprs.buf[_bind$2], env, now_ms);
              const _bind$3 = _M0MP27dootask7formula5Value8to__bool(cond_val$2);
              let cond$2;
              if (_bind$3.$tag === 1) {
                const _Ok = _bind$3;
                cond$2 = _Ok._0;
              } else {
                const _Err = _bind$3;
                const _e = _Err._0;
                return new _M0DTP27dootask7formula5Value3Err(_e);
              }
              if (cond$2) {
                const _bind$4 = i + 1 | 0;
                if (_bind$4 < 0 || _bind$4 >= arg_exprs.len) {
                  $panic();
                }
                return _M0FP27dootask7formula10eval__expr(arg_exprs.buf[_bind$4], env, now_ms);
              }
              i = i + 2 | 0;
              continue;
            } else {
              break;
            }
          }
          return _M0DTP27dootask7formula5Value5Empty__;
        }
        case "AND": {
          const n$3 = arg_exprs.len;
          if (n$3 < 1) {
            return _M0FP27dootask7formula17eval__logic__funcN6constrS4296;
          }
          const _bind$2 = arg_exprs.len;
          const _bind$3 = arg_exprs.buf;
          let _tmp = 0;
          while (true) {
            const _ = _tmp;
            if (_ < _bind$2) {
              const expr = _bind$3[_];
              _L$3: {
                const v = _M0FP27dootask7formula10eval__expr(expr, env, now_ms);
                const _bind$4 = _M0MP27dootask7formula5Value8to__bool(v);
                if (_bind$4.$tag === 1) {
                  const _Ok = _bind$4;
                  const _x = _Ok._0;
                  if (_x === true) {
                    break _L$3;
                  } else {
                    return _M0FP27dootask7formula17eval__logic__funcN6constrS4298;
                  }
                } else {
                  const _Err = _bind$4;
                  const _e = _Err._0;
                  return new _M0DTP27dootask7formula5Value3Err(_e);
                }
              }
              _tmp = _ + 1 | 0;
              continue;
            } else {
              break;
            }
          }
          return _M0FP27dootask7formula17eval__logic__funcN6constrS4300;
        }
        case "OR": {
          const n$4 = arg_exprs.len;
          if (n$4 < 1) {
            return _M0FP27dootask7formula17eval__logic__funcN6constrS4303;
          }
          const _bind$4 = arg_exprs.len;
          const _bind$5 = arg_exprs.buf;
          let _tmp$2 = 0;
          while (true) {
            const _ = _tmp$2;
            if (_ < _bind$4) {
              const expr = _bind$5[_];
              _L$3: {
                const v = _M0FP27dootask7formula10eval__expr(expr, env, now_ms);
                const _bind$6 = _M0MP27dootask7formula5Value8to__bool(v);
                if (_bind$6.$tag === 1) {
                  const _Ok = _bind$6;
                  const _x = _Ok._0;
                  if (_x === true) {
                    return _M0FP27dootask7formula17eval__logic__funcN6constrS4305;
                  } else {
                    break _L$3;
                  }
                } else {
                  const _Err = _bind$6;
                  const _e = _Err._0;
                  return new _M0DTP27dootask7formula5Value3Err(_e);
                }
              }
              _tmp$2 = _ + 1 | 0;
              continue;
            } else {
              break;
            }
          }
          return _M0FP27dootask7formula17eval__logic__funcN6constrS4307;
        }
        case "NOT": {
          if (arg_exprs.len !== 1) {
            return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("NOT", "1", arg_exprs.len));
          }
          if (0 >= arg_exprs.len) {
            $panic();
          }
          const v = _M0FP27dootask7formula10eval__expr(arg_exprs.buf[0], env, now_ms);
          const _bind$6 = _M0MP27dootask7formula5Value8to__bool(v);
          if (_bind$6.$tag === 1) {
            const _Ok = _bind$6;
            const _b = _Ok._0;
            return new _M0DTP27dootask7formula5Value4Bool(!_b);
          } else {
            const _Err = _bind$6;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
        }
        case "EMPTY": {
          break _L$2;
        }
        case "ISBLANK": {
          break _L$2;
        }
        case "COALESCE": {
          break _L;
        }
        case "IFBLANK": {
          break _L;
        }
        case "IFERROR": {
          if (arg_exprs.len !== 2) {
            return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("IFERROR", "2", arg_exprs.len));
          }
          if (0 >= arg_exprs.len) {
            $panic();
          }
          const primary = _M0FP27dootask7formula10eval__expr(arg_exprs.buf[0], env, now_ms);
          if (primary.$tag === 4) {
            if (1 >= arg_exprs.len) {
              $panic();
            }
            return _M0FP27dootask7formula10eval__expr(arg_exprs.buf[1], env, now_ms);
          } else {
            return primary;
          }
        }
        case "SWITCH": {
          const n$5 = arg_exprs.len;
          if (n$5 < 3) {
            return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError("SWITCH", ">=3", n$5));
          }
          if (0 >= arg_exprs.len) {
            $panic();
          }
          const target = _M0FP27dootask7formula10eval__expr(arg_exprs.buf[0], env, now_ms);
          if (target.$tag === 4) {
            const _Err = target;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
          const has_default = ((n$5 - 1 | 0) % 2 | 0) === 1;
          const pair_end = has_default ? n$5 - 1 | 0 : n$5;
          let i$2 = 1;
          while (true) {
            if (i$2 < pair_end) {
              const _bind$7 = i$2;
              if (_bind$7 < 0 || _bind$7 >= arg_exprs.len) {
                $panic();
              }
              const case_val = _M0FP27dootask7formula10eval__expr(arg_exprs.buf[_bind$7], env, now_ms);
              if (case_val.$tag === 4) {
                const _Err = case_val;
                const _e = _Err._0;
                return new _M0DTP27dootask7formula5Value3Err(_e);
              } else {
                if (_M0FP27dootask7formula13values__equal(target, case_val)) {
                  const _bind$8 = i$2 + 1 | 0;
                  if (_bind$8 < 0 || _bind$8 >= arg_exprs.len) {
                    $panic();
                  }
                  return _M0FP27dootask7formula10eval__expr(arg_exprs.buf[_bind$8], env, now_ms);
                }
              }
              i$2 = i$2 + 2 | 0;
              continue;
            } else {
              break;
            }
          }
          if (has_default) {
            const _bind$7 = n$5 - 1 | 0;
            if (_bind$7 < 0 || _bind$7 >= arg_exprs.len) {
              $panic();
            }
            return _M0FP27dootask7formula10eval__expr(arg_exprs.buf[_bind$7], env, now_ms);
          } else {
            return _M0DTP27dootask7formula5Value5Empty__;
          }
        }
        default: {
          return undefined;
        }
      }
    }
    if (arg_exprs.len !== 1) {
      return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError(name, "1", arg_exprs.len));
    }
    if (0 >= arg_exprs.len) {
      $panic();
    }
    const v = _M0FP27dootask7formula10eval__expr(arg_exprs.buf[0], env, now_ms);
    if (v.$tag === 4) {
      const _Err = v;
      const _e = _Err._0;
      return new _M0DTP27dootask7formula5Value3Err(_e);
    } else {
      return new _M0DTP27dootask7formula5Value4Bool(_M0FP27dootask7formula16is__blank__value(v));
    }
  }
  const n = arg_exprs.len;
  if (n < 1) {
    return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError10ArityError(name, ">=1", 0));
  }
  const _bind = arg_exprs.len;
  const _bind$2 = arg_exprs.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const expr = _bind$2[_];
      const v = _M0FP27dootask7formula10eval__expr(expr, env, now_ms);
      if (v.$tag === 4) {
        const _Err = v;
        const _e = _Err._0;
        return new _M0DTP27dootask7formula5Value3Err(_e);
      } else {
        if (!_M0FP27dootask7formula16is__blank__value(v)) {
          return v;
        }
      }
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return _M0DTP27dootask7formula5Value5Empty__;
}
function _M0FP27dootask7formula10eval__expr(expr, env, now_ms) {
  switch (expr.$tag) {
    case 0: {
      const _NumLit = expr;
      const _n = _NumLit._0;
      return new _M0DTP27dootask7formula5Value3Num(_n);
    }
    case 1: {
      const _StrLit = expr;
      const _s = _StrLit._0;
      return new _M0DTP27dootask7formula5Value3Str(_s);
    }
    case 2: {
      const _BoolLit = expr;
      const _b = _BoolLit._0;
      return new _M0DTP27dootask7formula5Value4Bool(_b);
    }
    case 3: {
      const _FieldRef = expr;
      const _name = _FieldRef._0;
      const _bind = _M0MPB3Map3getGsRP27dootask7formula5ValueE(env, _name);
      if (_bind === undefined) {
        return new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError12UnknownField(_name));
      } else {
        const _Some = _bind;
        return _Some;
      }
    }
    case 4: {
      const _UnaryOp = expr;
      const _op = _UnaryOp._0;
      const _inner = _UnaryOp._1;
      const v = _M0FP27dootask7formula10eval__expr(_inner, env, now_ms);
      switch (_op) {
        case 0: {
          const _bind$2 = _M0MP27dootask7formula5Value10to__number(v);
          if (_bind$2.$tag === 1) {
            const _Ok = _bind$2;
            const _n$2 = _Ok._0;
            return new _M0DTP27dootask7formula5Value3Num(_n$2 === 0 ? 0 : -_n$2);
          } else {
            const _Err = _bind$2;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
        }
        case 1: {
          const _bind$3 = _M0MP27dootask7formula5Value10to__number(v);
          if (_bind$3.$tag === 1) {
            const _Ok = _bind$3;
            const _n$2 = _Ok._0;
            return new _M0DTP27dootask7formula5Value3Num(_n$2);
          } else {
            const _Err = _bind$3;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
        }
        default: {
          const _bind$4 = _M0MP27dootask7formula5Value8to__bool(v);
          if (_bind$4.$tag === 1) {
            const _Ok = _bind$4;
            const _b$2 = _Ok._0;
            return new _M0DTP27dootask7formula5Value4Bool(!_b$2);
          } else {
            const _Err = _bind$4;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
        }
      }
    }
    case 5: {
      const _BinaryOp = expr;
      const _op$2 = _BinaryOp._0;
      const _left_expr = _BinaryOp._1;
      const _right_expr = _BinaryOp._2;
      switch (_op$2) {
        case 12: {
          const lv = _M0FP27dootask7formula10eval__expr(_left_expr, env, now_ms);
          const _bind$5 = _M0MP27dootask7formula5Value8to__bool(lv);
          if (_bind$5.$tag === 1) {
            const _Ok = _bind$5;
            const _x = _Ok._0;
            if (_x === false) {
              return _M0FP27dootask7formula10eval__exprN6constrS4391;
            } else {
              const rv = _M0FP27dootask7formula10eval__expr(_right_expr, env, now_ms);
              const _bind$6 = _M0MP27dootask7formula5Value8to__bool(rv);
              if (_bind$6.$tag === 1) {
                const _Ok$2 = _bind$6;
                const _rb = _Ok$2._0;
                return new _M0DTP27dootask7formula5Value4Bool(_rb);
              } else {
                const _Err = _bind$6;
                const _e = _Err._0;
                return new _M0DTP27dootask7formula5Value3Err(_e);
              }
            }
          } else {
            const _Err = _bind$5;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
        }
        case 13: {
          const lv$2 = _M0FP27dootask7formula10eval__expr(_left_expr, env, now_ms);
          const _bind$6 = _M0MP27dootask7formula5Value8to__bool(lv$2);
          if (_bind$6.$tag === 1) {
            const _Ok = _bind$6;
            const _x = _Ok._0;
            if (_x === true) {
              return _M0FP27dootask7formula10eval__exprN6constrS4392;
            } else {
              const rv = _M0FP27dootask7formula10eval__expr(_right_expr, env, now_ms);
              const _bind$7 = _M0MP27dootask7formula5Value8to__bool(rv);
              if (_bind$7.$tag === 1) {
                const _Ok$2 = _bind$7;
                const _rb = _Ok$2._0;
                return new _M0DTP27dootask7formula5Value4Bool(_rb);
              } else {
                const _Err = _bind$7;
                const _e = _Err._0;
                return new _M0DTP27dootask7formula5Value3Err(_e);
              }
            }
          } else {
            const _Err = _bind$6;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
        }
        default: {
          const lv$3 = _M0FP27dootask7formula10eval__expr(_left_expr, env, now_ms);
          if (lv$3.$tag === 4) {
            const _Err = lv$3;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
          const rv = _M0FP27dootask7formula10eval__expr(_right_expr, env, now_ms);
          if (rv.$tag === 4) {
            const _Err = rv;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
          _L: {
            switch (_op$2) {
              case 5: {
                return new _M0DTP27dootask7formula5Value3Str(`${_M0MP27dootask7formula5Value19to__display__string(lv$3)}${_M0MP27dootask7formula5Value19to__display__string(rv)}`);
              }
              case 6: {
                return new _M0DTP27dootask7formula5Value4Bool(_M0FP27dootask7formula13values__equal(lv$3, rv));
              }
              case 7: {
                return new _M0DTP27dootask7formula5Value4Bool(!_M0FP27dootask7formula13values__equal(lv$3, rv));
              }
              case 8: {
                const _bind$7 = _M0FP27dootask7formula15compare__values(lv$3, rv);
                if (_bind$7.$tag === 1) {
                  const _Ok = _bind$7;
                  const _c = _Ok._0;
                  return new _M0DTP27dootask7formula5Value4Bool(_c < 0);
                } else {
                  const _Err = _bind$7;
                  const _e = _Err._0;
                  return new _M0DTP27dootask7formula5Value3Err(_e);
                }
              }
              case 9: {
                const _bind$8 = _M0FP27dootask7formula15compare__values(lv$3, rv);
                if (_bind$8.$tag === 1) {
                  const _Ok = _bind$8;
                  const _c = _Ok._0;
                  return new _M0DTP27dootask7formula5Value4Bool(_c <= 0);
                } else {
                  const _Err = _bind$8;
                  const _e = _Err._0;
                  return new _M0DTP27dootask7formula5Value3Err(_e);
                }
              }
              case 10: {
                const _bind$9 = _M0FP27dootask7formula15compare__values(lv$3, rv);
                if (_bind$9.$tag === 1) {
                  const _Ok = _bind$9;
                  const _c = _Ok._0;
                  return new _M0DTP27dootask7formula5Value4Bool(_c > 0);
                } else {
                  const _Err = _bind$9;
                  const _e = _Err._0;
                  return new _M0DTP27dootask7formula5Value3Err(_e);
                }
              }
              case 11: {
                const _bind$10 = _M0FP27dootask7formula15compare__values(lv$3, rv);
                if (_bind$10.$tag === 1) {
                  const _Ok = _bind$10;
                  const _c = _Ok._0;
                  return new _M0DTP27dootask7formula5Value4Bool(_c >= 0);
                } else {
                  const _Err = _bind$10;
                  const _e = _Err._0;
                  return new _M0DTP27dootask7formula5Value3Err(_e);
                }
              }
              case 0: {
                break _L;
              }
              case 1: {
                break _L;
              }
              case 2: {
                break _L;
              }
              case 3: {
                break _L;
              }
              case 4: {
                break _L;
              }
              default: {
                return _M0FP27dootask7formula10eval__exprN6constrS4396;
              }
            }
          }
          const _bind$7 = _M0MP27dootask7formula5Value10to__number(lv$3);
          let ln;
          if (_bind$7.$tag === 1) {
            const _Ok = _bind$7;
            ln = _Ok._0;
          } else {
            const _Err = _bind$7;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
          const _bind$8 = _M0MP27dootask7formula5Value10to__number(rv);
          let rn;
          if (_bind$8.$tag === 1) {
            const _Ok = _bind$8;
            rn = _Ok._0;
          } else {
            const _Err = _bind$8;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          }
          switch (_op$2) {
            case 0: {
              return new _M0DTP27dootask7formula5Value3Num(ln + rn);
            }
            case 1: {
              return new _M0DTP27dootask7formula5Value3Num(ln - rn);
            }
            case 2: {
              return new _M0DTP27dootask7formula5Value3Num(ln * rn);
            }
            case 3: {
              return rn === 0 ? new _M0DTP27dootask7formula5Value3Err(_M0DTP27dootask7formula12FormulaError9DivByZero__) : new _M0DTP27dootask7formula5Value3Num(ln / rn);
            }
            case 4: {
              return rn === 0 ? new _M0DTP27dootask7formula5Value3Err(_M0DTP27dootask7formula12FormulaError9DivByZero__) : new _M0DTP27dootask7formula5Value3Num(_M0IPC16double6DoublePB3Mod3mod(ln, rn));
            }
            default: {
              return _M0FP27dootask7formula10eval__exprN6constrS4394;
            }
          }
        }
      }
    }
    default: {
      const _FuncCall = expr;
      const _name$2 = _FuncCall._0;
      const _arg_exprs = _FuncCall._1;
      const _bind$9 = _M0FP27dootask7formula17eval__logic__func(_name$2, _arg_exprs, env, now_ms);
      if (_bind$9 === undefined) {
      } else {
        const _Some = _bind$9;
        const _v = _Some;
        return _v;
      }
      const args = new _M0TPB5ArrayGRP27dootask7formula5ValueE([], 0);
      const _bind$10 = _arg_exprs.len;
      const _bind$11 = _arg_exprs.buf;
      let _tmp = 0;
      while (true) {
        const _ = _tmp;
        if (_ < _bind$10) {
          const arg_expr = _bind$11[_];
          const v$2 = _M0FP27dootask7formula10eval__expr(arg_expr, env, now_ms);
          if (v$2.$tag === 4) {
            const _Err = v$2;
            const _e = _Err._0;
            return new _M0DTP27dootask7formula5Value3Err(_e);
          } else {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(args, v$2);
          }
          _tmp = _ + 1 | 0;
          continue;
        } else {
          break;
        }
      }
      return _M0FP27dootask7formula21dispatch__eager__func(_name$2, args, now_ms);
    }
  }
}
function _M0FP27dootask7formula13eval__formula(expr, row_values, now_ms) {
  const _bind = _M0FP27dootask7formula14parse__formula(expr);
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    const _ast = _Ok._0;
    return _M0FP27dootask7formula10eval__expr(_ast, row_values, now_ms);
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTP27dootask7formula5Value3Err(_e);
  }
}
function _M0FP27dootask7formula25collect__deps__from__expr(expr, seen, out) {
  let _tmp = expr;
  _L: while (true) {
    const expr$2 = _tmp;
    switch (expr$2.$tag) {
      case 0: {
        return;
      }
      case 1: {
        return;
      }
      case 2: {
        return;
      }
      case 3: {
        const _FieldRef = expr$2;
        const _name = _FieldRef._0;
        if (!_M0MPB3Map8containsGsbE(seen, _name)) {
          _M0MPB3Map3setGsbE(seen, _name, true);
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(out, _name);
          return;
        } else {
          return;
        }
      }
      case 4: {
        const _UnaryOp = expr$2;
        const _inner = _UnaryOp._1;
        _tmp = _inner;
        continue _L;
      }
      case 5: {
        const _BinaryOp = expr$2;
        const _left = _BinaryOp._1;
        const _right = _BinaryOp._2;
        _M0FP27dootask7formula25collect__deps__from__expr(_left, seen, out);
        _tmp = _right;
        continue _L;
      }
      default: {
        const _FuncCall = expr$2;
        const _args = _FuncCall._1;
        const _bind = _args.len;
        const _bind$2 = _args.buf;
        let _tmp$2 = 0;
        while (true) {
          const _ = _tmp$2;
          if (_ < _bind) {
            const arg = _bind$2[_];
            _M0FP27dootask7formula25collect__deps__from__expr(arg, seen, out);
            _tmp$2 = _ + 1 | 0;
            continue;
          } else {
            return;
          }
        }
      }
    }
  }
}
function _M0FP27dootask7formula21extract__dependencies(expr) {
  const _bind = _M0FP27dootask7formula14parse__formula(expr);
  let ast;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    ast = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return new _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE3Err(_e);
  }
  const _bind$2 = [];
  const seen = _M0MPB3Map3MapGsbE(new _M0TPB9ArrayViewGUsbEE(_bind$2, 0, 0), undefined);
  const out = new _M0TPB5ArrayGsE([], 0);
  _M0FP27dootask7formula25collect__deps__from__expr(ast, seen, out);
  return new _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE2Ok(out);
}
function _M0FP27dootask7formula12sorted__keys(map) {
  const keys = new _M0TPB5ArrayGsE([], 0);
  const _it = _M0MPB3Map5iter2GssE(map);
  while (true) {
    const _bind = _M0MPB5Iter24nextGssE(_it);
    if (_bind === undefined) {
      break;
    } else {
      const _Some = _bind;
      const _x = _Some;
      const _k = _x._0;
      _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(keys, _k);
      continue;
    }
  }
  _M0MPC15array5Array4sortGsE(keys);
  return keys;
}
function _M0FP27dootask7formula16find__cycle__dfs(node, adj, color, stack, order) {
  _M0MPB3Map3setGsiE(color, node, 1);
  _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(stack, node);
  const _bind = _M0MPB3Map3getGsRPB5ArrayGsEE(adj, node);
  if (_bind === undefined) {
  } else {
    const _Some = _bind;
    const _deps = _Some;
    const _bind$2 = _deps.len;
    const _bind$3 = _deps.buf;
    let _tmp = 0;
    while (true) {
      const _ = _tmp;
      if (_ < _bind$2) {
        const dep = _bind$3[_];
        const _bind$4 = _M0MPB3Map3getGsiE(color, dep);
        let dep_color;
        if (_bind$4 === undefined) {
          dep_color = 0;
        } else {
          const _Some$2 = _bind$4;
          dep_color = _Some$2;
        }
        if (dep_color === 1) {
          const cycle = new _M0TPB5ArrayGsE([], 0);
          let recording = false;
          const _bind$5 = stack.len;
          const _bind$6 = stack.buf;
          let _tmp$2 = 0;
          while (true) {
            const _$2 = _tmp$2;
            if (_$2 < _bind$5) {
              const item = _bind$6[_$2];
              if (item === dep) {
                recording = true;
              }
              if (recording) {
                _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(cycle, item);
              }
              _tmp$2 = _$2 + 1 | 0;
              continue;
            } else {
              break;
            }
          }
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(cycle, dep);
          return cycle;
        } else {
          if (dep_color === 0) {
            const _bind$5 = _M0FP27dootask7formula16find__cycle__dfs(dep, adj, color, stack, order);
            if (_bind$5 === undefined) {
            } else {
              const _Some$2 = _bind$5;
              const _cycle = _Some$2;
              return _cycle;
            }
          }
        }
        _tmp = _ + 1 | 0;
        continue;
      } else {
        break;
      }
    }
  }
  _M0MPC15array5Array3popGsE(stack);
  _M0MPB3Map3setGsiE(color, node, 2);
  _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(order, node);
  return undefined;
}
function _M0FP27dootask7formula18topological__order(formulas) {
  const keys = _M0FP27dootask7formula12sorted__keys(formulas);
  const _bind = [];
  const adj = _M0MPB3Map3MapGsRPB5ArrayGsEE(new _M0TPB9ArrayViewGUsRPB5ArrayGsEEE(_bind, 0, 0), undefined);
  const _bind$2 = keys.len;
  const _bind$3 = keys.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind$2) {
      const field = _bind$3[_];
      const expr = _M0MPB3Map2atGssE(formulas, field);
      const _bind$4 = _M0FP27dootask7formula21extract__dependencies(expr);
      let deps;
      if (_bind$4.$tag === 1) {
        const _Ok = _bind$4;
        deps = _Ok._0;
      } else {
        const _Err = _bind$4;
        const _e = _Err._0;
        return new _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE3Err(_e);
      }
      const formula_deps = new _M0TPB5ArrayGsE([], 0);
      const _bind$5 = deps.len;
      const _bind$6 = deps.buf;
      let _tmp$2 = 0;
      while (true) {
        const _$2 = _tmp$2;
        if (_$2 < _bind$5) {
          const dep = _bind$6[_$2];
          if (_M0MPB3Map8containsGssE(formulas, dep)) {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(formula_deps, dep);
          }
          _tmp$2 = _$2 + 1 | 0;
          continue;
        } else {
          break;
        }
      }
      _M0MPB3Map3setGsRPB5ArrayGsEE(adj, field, formula_deps);
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  const _bind$4 = [];
  const color = _M0MPB3Map3MapGsiE(new _M0TPB9ArrayViewGUsiEE(_bind$4, 0, 0), undefined);
  const order = new _M0TPB5ArrayGsE([], 0);
  const _bind$5 = keys.len;
  const _bind$6 = keys.buf;
  let _tmp$2 = 0;
  while (true) {
    const _ = _tmp$2;
    if (_ < _bind$5) {
      const field = _bind$6[_];
      const _bind$7 = _M0MPB3Map3getGsiE(color, field);
      let c;
      if (_bind$7 === undefined) {
        c = 0;
      } else {
        const _Some = _bind$7;
        c = _Some;
      }
      if (c === 0) {
        const stack = new _M0TPB5ArrayGsE([], 0);
        const _bind$8 = _M0FP27dootask7formula16find__cycle__dfs(field, adj, color, stack, order);
        if (_bind$8 === undefined) {
        } else {
          const _Some = _bind$8;
          const _cycle = _Some;
          return new _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError11CircularRef(_cycle));
        }
      }
      _tmp$2 = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return new _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE2Ok(order);
}
function _M0FP27dootask7formula13evaluate__row(formulas, row_values, now_ms) {
  const _bind = [];
  const env = _M0MPB3Map3MapGsRP27dootask7formula5ValueE(new _M0TPB9ArrayViewGUsRP27dootask7formula5ValueEE(_bind, 0, 0), undefined);
  const _it = _M0MPB3Map5iter2GssE(row_values);
  while (true) {
    const _bind$2 = _M0MPB5Iter24nextGssE(_it);
    if (_bind$2 === undefined) {
      break;
    } else {
      const _Some = _bind$2;
      const _x = _Some;
      const _k = _x._0;
      const _v = _x._1;
      _M0MPB3Map3setGsRP27dootask7formula5ValueE(env, _k, _v);
      continue;
    }
  }
  const keys = _M0FP27dootask7formula12sorted__keys(formulas);
  const _bind$2 = [];
  const parsed_asts = _M0MPB3Map3MapGsRP27dootask7formula4ExprE(new _M0TPB9ArrayViewGUsRP27dootask7formula4ExprEE(_bind$2, 0, 0), undefined);
  const _bind$3 = [];
  const formula_deps = _M0MPB3Map3MapGsRPB5ArrayGsEE(new _M0TPB9ArrayViewGUsRPB5ArrayGsEEE(_bind$3, 0, 0), undefined);
  const valid_keys = new _M0TPB5ArrayGsE([], 0);
  const _bind$4 = keys.len;
  const _bind$5 = keys.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind$4) {
      const field = _bind$5[_];
      const expr = _M0MPB3Map2atGssE(formulas, field);
      const _bind$6 = _M0FP27dootask7formula14parse__formula(expr);
      if (_bind$6.$tag === 1) {
        const _Ok = _bind$6;
        const _ast = _Ok._0;
        _M0MPB3Map3setGsRP27dootask7formula4ExprE(parsed_asts, field, _ast);
        const _bind$7 = [];
        const seen = _M0MPB3Map3MapGsbE(new _M0TPB9ArrayViewGUsbEE(_bind$7, 0, 0), undefined);
        const all_deps = new _M0TPB5ArrayGsE([], 0);
        _M0FP27dootask7formula25collect__deps__from__expr(_ast, seen, all_deps);
        const f_deps = new _M0TPB5ArrayGsE([], 0);
        const _bind$8 = all_deps.len;
        const _bind$9 = all_deps.buf;
        let _tmp$2 = 0;
        while (true) {
          const _$2 = _tmp$2;
          if (_$2 < _bind$8) {
            const d = _bind$9[_$2];
            if (_M0MPB3Map8containsGssE(formulas, d)) {
              _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(f_deps, d);
            }
            _tmp$2 = _$2 + 1 | 0;
            continue;
          } else {
            break;
          }
        }
        _M0MPB3Map3setGsRPB5ArrayGsEE(formula_deps, field, f_deps);
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(valid_keys, field);
      } else {
        const _Err = _bind$6;
        const _e = _Err._0;
        _M0MPB3Map3setGsRP27dootask7formula5ValueE(env, field, new _M0DTP27dootask7formula5Value3Err(_e));
      }
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  const _bind$6 = [];
  const in_degree = _M0MPB3Map3MapGsiE(new _M0TPB9ArrayViewGUsiEE(_bind$6, 0, 0), undefined);
  const _bind$7 = [];
  const dependents = _M0MPB3Map3MapGsRPB5ArrayGsEE(new _M0TPB9ArrayViewGUsRPB5ArrayGsEEE(_bind$7, 0, 0), undefined);
  const _bind$8 = valid_keys.len;
  const _bind$9 = valid_keys.buf;
  let _tmp$2 = 0;
  while (true) {
    const _ = _tmp$2;
    if (_ < _bind$8) {
      const field = _bind$9[_];
      _M0MPB3Map3setGsiE(in_degree, field, 0);
      _M0MPB3Map3setGsRPB5ArrayGsEE(dependents, field, new _M0TPB5ArrayGsE([], 0));
      _tmp$2 = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  const _bind$10 = valid_keys.len;
  const _bind$11 = valid_keys.buf;
  let _tmp$3 = 0;
  while (true) {
    const _ = _tmp$3;
    if (_ < _bind$10) {
      const field = _bind$11[_];
      const deps = _M0MPB3Map2atGsRPB5ArrayGsEE(formula_deps, field);
      let deg = 0;
      const _bind$12 = deps.len;
      const _bind$13 = deps.buf;
      let _tmp$4 = 0;
      while (true) {
        const _$2 = _tmp$4;
        if (_$2 < _bind$12) {
          const dep = _bind$13[_$2];
          if (_M0MPB3Map8containsGsRP27dootask7formula4ExprE(parsed_asts, dep)) {
            deg = deg + 1 | 0;
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(_M0MPB3Map2atGsRPB5ArrayGsEE(dependents, dep), field);
          }
          _tmp$4 = _$2 + 1 | 0;
          continue;
        } else {
          break;
        }
      }
      _M0MPB3Map3setGsiE(in_degree, field, deg);
      _tmp$3 = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  const ready = new _M0TPB5ArrayGsE([], 0);
  const _bind$12 = valid_keys.len;
  const _bind$13 = valid_keys.buf;
  let _tmp$4 = 0;
  while (true) {
    const _ = _tmp$4;
    if (_ < _bind$12) {
      const field = _bind$13[_];
      if (_M0MPB3Map2atGsiE(in_degree, field) === 0) {
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(ready, field);
      }
      _tmp$4 = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  const _bind$14 = [];
  const evaluated = _M0MPB3Map3MapGsbE(new _M0TPB9ArrayViewGUsbEE(_bind$14, 0, 0), undefined);
  let head = 0;
  while (true) {
    if (head < ready.len) {
      const _bind$15 = head;
      if (_bind$15 < 0 || _bind$15 >= ready.len) {
        $panic();
      }
      const field = ready.buf[_bind$15];
      head = head + 1 | 0;
      const ast = _M0MPB3Map2atGsRP27dootask7formula4ExprE(parsed_asts, field);
      _M0MPB3Map3setGsRP27dootask7formula5ValueE(env, field, _M0FP27dootask7formula10eval__expr(ast, env, now_ms));
      _M0MPB3Map3setGsbE(evaluated, field, true);
      const _bind$16 = _M0MPB3Map2atGsRPB5ArrayGsEE(dependents, field);
      const _bind$17 = _bind$16.len;
      const _bind$18 = _bind$16.buf;
      let _tmp$5 = 0;
      while (true) {
        const _ = _tmp$5;
        if (_ < _bind$17) {
          const dependent = _bind$18[_];
          const next_deg = _M0MPB3Map2atGsiE(in_degree, dependent) - 1 | 0;
          _M0MPB3Map3setGsiE(in_degree, dependent, next_deg);
          if (next_deg === 0) {
            _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(ready, dependent);
          }
          _tmp$5 = _ + 1 | 0;
          continue;
        } else {
          break;
        }
      }
      continue;
    } else {
      break;
    }
  }
  const _bind$15 = valid_keys.len;
  const _bind$16 = valid_keys.buf;
  let _tmp$5 = 0;
  while (true) {
    const _ = _tmp$5;
    if (_ < _bind$15) {
      const field = _bind$16[_];
      if (!_M0MPB3Map8containsGsbE(evaluated, field)) {
        const _bind$17 = [];
        const color = _M0MPB3Map3MapGsiE(new _M0TPB9ArrayViewGUsiEE(_bind$17, 0, 0), undefined);
        const stack = new _M0TPB5ArrayGsE([], 0);
        const dummy_order = new _M0TPB5ArrayGsE([], 0);
        const _bind$18 = _M0FP27dootask7formula16find__cycle__dfs(field, formula_deps, color, stack, dummy_order);
        if (_bind$18 === undefined) {
          _M0MPB3Map3setGsRP27dootask7formula5ValueE(env, field, new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError11CircularRef(new _M0TPB5ArrayGsE([field], 1))));
        } else {
          const _Some = _bind$18;
          const _cycle = _Some;
          _M0MPB3Map3setGsRP27dootask7formula5ValueE(env, field, new _M0DTP27dootask7formula5Value3Err(new _M0DTP27dootask7formula12FormulaError11CircularRef(_cycle)));
        }
      }
      _tmp$5 = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return env;
}
function _M0FP37dootask7formula3ffi24parse__string__map__json(json_str, label) {
  let parsed;
  let _try_err;
  _L: {
    _L$2: {
      const _bind = _M0FPC14json13parse_2einner(new _M0TPC16string10StringView(json_str, 0, json_str.length), 128, false, false);
      if (_bind.$tag === 1) {
        const _ok = _bind;
        parsed = _ok._0;
      } else {
        const _err = _bind;
        _try_err = _err._0;
        break _L$2;
      }
      break _L;
    }
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid ";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, label);
    const _p$2 = " JSON: ";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    _M0MPB13StringBuilder13write__objectGRPC14json10ParseErrorE(_string_builder, _try_err);
    return new _M0DTPB6ResultGRPB3MapGssERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  if (parsed.$tag === 6) {
    const _Object = parsed;
    const _map = _Object._0;
    const _bind = [];
    const out = _M0MPB3Map3MapGssE(new _M0TPB9ArrayViewGUssEE(_bind, 0, 0), undefined);
    const _it = _M0MPB3Map5iter2GssE(_map);
    while (true) {
      const _bind$2 = _M0MPB5Iter24nextGssE(_it);
      if (_bind$2 === undefined) {
        break;
      } else {
        const _Some = _bind$2;
        const _x = _Some;
        const _k = _x._0;
        const _v = _x._1;
        if (_v.$tag === 4) {
          const _String = _v;
          const _s = _String._0;
          _M0MPB3Map3setGssE(out, _k, _s);
        } else {
          const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
          _M0MPB13StringBuilder13write__objectGsE(_string_builder, label);
          const _p = " entry '";
          _string_builder.val = `${_string_builder.val}${_p}`;
          _M0MPB13StringBuilder13write__objectGsE(_string_builder, _k);
          const _p$2 = "' must be a formula string";
          _string_builder.val = `${_string_builder.val}${_p$2}`;
          return new _M0DTPB6ResultGRPB3MapGssERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
        }
        continue;
      }
    }
    return new _M0DTPB6ResultGRPB3MapGssERP27dootask7formula12FormulaErrorE2Ok(out);
  } else {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, label);
    const _p = " JSON must be an object";
    _string_builder.val = `${_string_builder.val}${_p}`;
    return new _M0DTPB6ResultGRPB3MapGssERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
}
function _M0FP37dootask7formula3ffi26parse__string__array__json(json_str, label) {
  let parsed;
  let _try_err;
  _L: {
    _L$2: {
      const _bind = _M0FPC14json13parse_2einner(new _M0TPC16string10StringView(json_str, 0, json_str.length), 128, false, false);
      if (_bind.$tag === 1) {
        const _ok = _bind;
        parsed = _ok._0;
      } else {
        const _err = _bind;
        _try_err = _err._0;
        break _L$2;
      }
      break _L;
    }
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    const _p = "Invalid ";
    _string_builder.val = `${_string_builder.val}${_p}`;
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, label);
    const _p$2 = " JSON: ";
    _string_builder.val = `${_string_builder.val}${_p$2}`;
    _M0MPB13StringBuilder13write__objectGRPC14json10ParseErrorE(_string_builder, _try_err);
    return new _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
  if (parsed.$tag === 5) {
    const _Array = parsed;
    const _items = _Array._0;
    const out = new _M0TPB5ArrayGsE([], 0);
    const _bind = _items.len;
    const _bind$2 = _items.buf;
    let _tmp = 0;
    while (true) {
      const _ = _tmp;
      if (_ < _bind) {
        const item = _bind$2[_];
        if (item.$tag === 4) {
          const _String = item;
          const _s = _String._0;
          _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(out, _s);
        } else {
          const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
          _M0MPB13StringBuilder13write__objectGsE(_string_builder, label);
          const _p = " array items must be strings";
          _string_builder.val = `${_string_builder.val}${_p}`;
          return new _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
        }
        _tmp = _ + 1 | 0;
        continue;
      } else {
        break;
      }
    }
    return new _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE2Ok(out);
  } else {
    const _string_builder = _M0MPB13StringBuilder21StringBuilder_2einner(8);
    _M0MPB13StringBuilder13write__objectGsE(_string_builder, label);
    const _p = " JSON must be an array of strings";
    _string_builder.val = `${_string_builder.val}${_p}`;
    return new _M0DTPB6ResultGRPB5ArrayGsERP27dootask7formula12FormulaErrorE3Err(new _M0DTP27dootask7formula12FormulaError9TypeError(_string_builder.val));
  }
}
function _M0FP37dootask7formula3ffi21error__envelope__json(err) {
  const _bind = [];
  const obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind, 0, 0), undefined);
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "ok", _M0DTPC14json4Json5False__);
  _M0MPB3Map3setGsRPC14json4JsonE(obj, "error", _M0MP27dootask7formula12FormulaError8to__json(err));
  return _M0MPC14json4Json17stringify_2einner(new _M0DTPC14json4Json6Object(obj), false, 0, undefined);
}
function _M0FP37dootask7formula3ffi19eval__formula__json(expr, row_json, now_ms) {
  const _bind = _M0FP27dootask7formula15row__from__json(row_json);
  let row;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    row = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return _M0FP37dootask7formula3ffi21error__envelope__json(_e);
  }
  const val = _M0FP27dootask7formula13eval__formula(expr, row, $i64_trunc_f64(now_ms));
  if (val.$tag === 4) {
    const _Err = val;
    const _e = _Err._0;
    return _M0FP37dootask7formula3ffi21error__envelope__json(_e);
  } else {
    const _bind$2 = [];
    const obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind$2, 0, 0), undefined);
    _M0MPB3Map3setGsRPC14json4JsonE(obj, "ok", _M0DTPC14json4Json4True__);
    _M0MPB3Map3setGsRPC14json4JsonE(obj, "value", _M0MP27dootask7formula5Value8to__json(val));
    return _M0MPC14json4Json17stringify_2einner(new _M0DTPC14json4Json6Object(obj), false, 0, undefined);
  }
}
function _M0FP37dootask7formula3ffi15eval__row__json(formulas_json, row_json, now_ms) {
  const _bind = _M0FP37dootask7formula3ffi24parse__string__map__json(formulas_json, "formulas");
  let formulas;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    formulas = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return _M0FP37dootask7formula3ffi21error__envelope__json(_e);
  }
  const _bind$2 = _M0FP27dootask7formula15row__from__json(row_json);
  let row;
  if (_bind$2.$tag === 1) {
    const _Ok = _bind$2;
    row = _Ok._0;
  } else {
    const _Err = _bind$2;
    const _e = _Err._0;
    return _M0FP37dootask7formula3ffi21error__envelope__json(_e);
  }
  const evaluated = _M0FP27dootask7formula13evaluate__row(formulas, row, $i64_trunc_f64(now_ms));
  const _bind$3 = [];
  const values_obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind$3, 0, 0), undefined);
  const _bind$4 = [];
  const errors_obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind$4, 0, 0), undefined);
  const _it = _M0MPB3Map5iter2GssE(evaluated);
  while (true) {
    const _bind$5 = _M0MPB5Iter24nextGssE(_it);
    if (_bind$5 === undefined) {
      break;
    } else {
      const _Some = _bind$5;
      const _x = _Some;
      const _k = _x._0;
      const _v = _x._1;
      if (_v.$tag === 4) {
        const _Err = _v;
        const _e = _Err._0;
        _M0MPB3Map3setGsRPC14json4JsonE(values_obj, _k, _M0DTPC14json4Json4Null__);
        _M0MPB3Map3setGsRPC14json4JsonE(errors_obj, _k, _M0MP27dootask7formula12FormulaError8to__json(_e));
      } else {
        _M0MPB3Map3setGsRPC14json4JsonE(values_obj, _k, _M0MP27dootask7formula5Value8to__json(_v));
      }
      continue;
    }
  }
  const _bind$5 = [];
  const res = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind$5, 0, 0), undefined);
  const _p = errors_obj.size === 0;
  _M0MPB3Map3setGsRPC14json4JsonE(res, "ok", _p ? _M0DTPC14json4Json4True__ : _M0DTPC14json4Json5False__);
  _M0MPB3Map3setGsRPC14json4JsonE(res, "values", new _M0DTPC14json4Json6Object(values_obj));
  _M0MPB3Map3setGsRPC14json4JsonE(res, "errors", new _M0DTPC14json4Json6Object(errors_obj));
  return _M0MPC14json4Json17stringify_2einner(new _M0DTPC14json4Json6Object(res), false, 0, undefined);
}
function _M0FP37dootask7formula3ffi23validate__formula__json(expr, fields_json) {
  const _bind = _M0FP37dootask7formula3ffi26parse__string__array__json(fields_json, "fields");
  let fields;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    fields = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    const _bind$2 = [];
    const obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind$2, 0, 0), undefined);
    _M0MPB3Map3setGsRPC14json4JsonE(obj, "valid", _M0DTPC14json4Json5False__);
    const _p = new _M0TPB5ArrayGRPC14json4JsonE([_M0MP27dootask7formula12FormulaError8to__json(_e)], 1);
    _M0MPB3Map3setGsRPC14json4JsonE(obj, "errors", new _M0DTPC14json4Json5Array(_p));
    const _p$2 = new _M0TPB5ArrayGRPC14json4JsonE([], 0);
    _M0MPB3Map3setGsRPC14json4JsonE(obj, "dependencies", new _M0DTPC14json4Json5Array(_p$2));
    return _M0MPC14json4Json17stringify_2einner(new _M0DTPC14json4Json6Object(obj), false, 0, undefined);
  }
  return _M0MPC14json4Json17stringify_2einner(_M0MP27dootask7formula16ValidationResult8to__json(_M0FP27dootask7formula17validate__formula(expr, fields)), false, 0, undefined);
}
function _M0FP37dootask7formula3ffi19check__cycles__json(formulas_json) {
  const _bind = _M0FP37dootask7formula3ffi24parse__string__map__json(formulas_json, "formulas");
  let formulas;
  if (_bind.$tag === 1) {
    const _Ok = _bind;
    formulas = _Ok._0;
  } else {
    const _Err = _bind;
    const _e = _Err._0;
    return _M0FP37dootask7formula3ffi21error__envelope__json(_e);
  }
  const _bind$2 = _M0FP27dootask7formula18topological__order(formulas);
  if (_bind$2.$tag === 1) {
    const _Ok = _bind$2;
    const _order = _Ok._0;
    const arr = new _M0TPB5ArrayGRPC14json4JsonE([], 0);
    const _bind$3 = _order.len;
    const _bind$4 = _order.buf;
    let _tmp = 0;
    while (true) {
      const _ = _tmp;
      if (_ < _bind$3) {
        const field = _bind$4[_];
        _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(arr, new _M0DTPC14json4Json6String(field));
        _tmp = _ + 1 | 0;
        continue;
      } else {
        break;
      }
    }
    const _bind$5 = [];
    const obj = _M0MPB3Map3MapGsRPC14json4JsonE(new _M0TPB9ArrayViewGUsRPC14json4JsonEE(_bind$5, 0, 0), undefined);
    _M0MPB3Map3setGsRPC14json4JsonE(obj, "ok", _M0DTPC14json4Json4True__);
    _M0MPB3Map3setGsRPC14json4JsonE(obj, "order", new _M0DTPC14json4Json5Array(arr));
    return _M0MPC14json4Json17stringify_2einner(new _M0DTPC14json4Json6Object(obj), false, 0, undefined);
  } else {
    const _Err = _bind$2;
    const _e = _Err._0;
    return _M0FP37dootask7formula3ffi21error__envelope__json(_e);
  }
}
function _M0FP37dootask7formula3ffi21list__functions__json() {
  const metas = _M0FP27dootask7formula15list__functions();
  const arr = new _M0TPB5ArrayGRPC14json4JsonE([], 0);
  const _bind = metas.len;
  const _bind$2 = metas.buf;
  let _tmp = 0;
  while (true) {
    const _ = _tmp;
    if (_ < _bind) {
      const m = _bind$2[_];
      _M0MPC15array5Array4pushGRP27dootask7formula4ExprE(arr, _M0MP27dootask7formula8FuncMeta8to__json(m));
      _tmp = _ + 1 | 0;
      continue;
    } else {
      break;
    }
  }
  return _M0MPC14json4Json17stringify_2einner(new _M0DTPC14json4Json5Array(arr), false, 0, undefined);
}
export { _M0FP37dootask7formula3ffi19eval__formula__json as eval_formula_json, _M0FP37dootask7formula3ffi15eval__row__json as eval_row_json, _M0FP37dootask7formula3ffi23validate__formula__json as validate_formula_json, _M0FP37dootask7formula3ffi19check__cycles__json as check_cycles_json, _M0FP37dootask7formula3ffi21list__functions__json as list_functions_json }
