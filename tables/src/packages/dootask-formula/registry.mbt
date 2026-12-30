///|
/// Metadata for a built-in formula function (for editor autocomplete & docs).
#derive(Eq, Debug)
pub(all) struct FuncMeta {
  name : String
  category : String
  signature : String
  description : String
}

///|
pub fn FuncMeta::to_json(self : FuncMeta) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(self.name)
  obj["category"] = Json::string(self.category)
  obj["signature"] = Json::string(self.signature)
  obj["description"] = Json::string(self.description)
  Json::object(obj)
}

///|
pub impl ToJson for FuncMeta with fn to_json(self) {
  FuncMeta::to_json(self)
}

///|
priv enum AritySpec {
  Exact(Int32)
  Range(Int32, Int32)
  Min(Int32)
  EvenMin(Int32)
}

///|
fn AritySpec::matches(self : AritySpec, count : Int32) -> Bool {
  match self {
    Exact(n) => count == n
    Range(lo, hi) => count >= lo && count <= hi
    Min(lo) => count >= lo
    EvenMin(lo) => count >= lo && count % 2 == 0
  }
}

///|
fn AritySpec::describe(self : AritySpec) -> String {
  match self {
    Exact(n) => n.to_string()
    Range(lo, hi) => "\{lo}..\{hi}"
    Min(lo) => ">=\{lo}"
    EvenMin(lo) => "even (>=\{lo})"
  }
}

///|
fn lookup_func_arity(upper_name : String) -> AritySpec? {
  match upper_name {
    // Math
    "SUM" | "AVG" | "AVERAGE" | "MIN" | "MAX" | "COUNT" | "COUNTA" =>
      Some(Min(1))
    "ROUND" | "FLOOR" | "CEIL" | "CEILING" => Some(Range(1, 2))
    "ABS" | "INT" | "SQRT" => Some(Exact(1))
    "MOD" | "POWER" => Some(Exact(2))
    // Logic
    "IF" => Some(Range(2, 3))
    "IFS" => Some(EvenMin(2))
    "AND" | "OR" | "COALESCE" | "IFBLANK" => Some(Min(1))
    "NOT" | "EMPTY" | "ISBLANK" => Some(Exact(1))
    "IFERROR" => Some(Exact(2))
    "SWITCH" => Some(Min(3))
    // Text
    "CONCAT" | "CONCATENATE" => Some(Min(1))
    "LEN" | "UPPER" | "LOWER" | "TRIM" | "VALUE" => Some(Exact(1))
    "LEFT" | "RIGHT" | "TEXT" => Some(Range(1, 2))
    "CONTAINS" => Some(Exact(2))
    "MID" => Some(Exact(3))
    "REPLACE" => Some(Exact(4))
    "SUBSTITUTE" => Some(Range(3, 4))
    "SPLIT" => Some(Range(2, 3))
    // Date
    "TODAY" | "NOW" => Some(Exact(0))
    "YEAR" | "MONTH" | "DAY" => Some(Exact(1))
    "FORMAT_DATE" => Some(Exact(2))
    "DATEDIF" | "DATEADD" => Some(Exact(3))
    _ => None
  }
}

///|
/// Return metadata for all built-in functions (for autocomplete and documentation).
pub fn list_functions() -> Array[FuncMeta] {
  [
    // Math
    {
      name: "SUM",
      category: "Math",
      signature: "SUM(n1, [n2, ...])",
      description: "Sum all numeric arguments (ignoring empty values).",
    },
    {
      name: "AVG",
      category: "Math",
      signature: "AVG(n1, [n2, ...])",
      description: "Arithmetic mean of numeric arguments (alias: AVERAGE).",
    },
    {
      name: "AVERAGE",
      category: "Math",
      signature: "AVERAGE(n1, [n2, ...])",
      description: "Arithmetic mean of numeric arguments (alias of AVG).",
    },
    {
      name: "MIN",
      category: "Math",
      signature: "MIN(n1, [n2, ...])",
      description: "Minimum numeric value among arguments.",
    },
    {
      name: "MAX",
      category: "Math",
      signature: "MAX(n1, [n2, ...])",
      description: "Maximum numeric value among arguments.",
    },
    {
      name: "ROUND",
      category: "Math",
      signature: "ROUND(num, [digits])",
      description: "Round a number to the specified decimal places (default 0).",
    },
    {
      name: "FLOOR",
      category: "Math",
      signature: "FLOOR(num, [significance])",
      description: "Round down to nearest integer or multiple of significance.",
    },
    {
      name: "CEIL",
      category: "Math",
      signature: "CEIL(num, [significance])",
      description: "Round up to nearest integer or multiple of significance (alias: CEILING).",
    },
    {
      name: "CEILING",
      category: "Math",
      signature: "CEILING(num, [significance])",
      description: "Round up to nearest integer or multiple of significance (alias of CEIL).",
    },
    {
      name: "ABS",
      category: "Math",
      signature: "ABS(num)",
      description: "Return the absolute value of a number.",
    },
    {
      name: "INT",
      category: "Math",
      signature: "INT(num)",
      description: "Round a number down to the nearest integer.",
    },
    {
      name: "MOD",
      category: "Math",
      signature: "MOD(dividend, divisor)",
      description: "Return the Euclidean remainder after division.",
    },
    {
      name: "POWER",
      category: "Math",
      signature: "POWER(base, exponent)",
      description: "Raise base to the power of exponent.",
    },
    {
      name: "SQRT",
      category: "Math",
      signature: "SQRT(num)",
      description: "Return the non-negative square root of a number.",
    },
    {
      name: "COUNT",
      category: "Math",
      signature: "COUNT(v1, [v2, ...])",
      description: "Count the number of numeric arguments.",
    },
    {
      name: "COUNTA",
      category: "Math",
      signature: "COUNTA(v1, [v2, ...])",
      description: "Count the number of non-empty arguments.",
    },
    // Logic
    {
      name: "IF",
      category: "Logic",
      signature: "IF(condition, then_value, [else_value])",
      description: "Return then_value when condition is truthy, else else_value (lazy).",
    },
    {
      name: "IFS",
      category: "Logic",
      signature: "IFS(cond1, val1, [cond2, val2, ...])",
      description: "Evaluate condition/value pairs in order and return the first match (lazy).",
    },
    {
      name: "AND",
      category: "Logic",
      signature: "AND(cond1, [cond2, ...])",
      description: "Return TRUE if all conditions are truthy (short-circuiting).",
    },
    {
      name: "OR",
      category: "Logic",
      signature: "OR(cond1, [cond2, ...])",
      description: "Return TRUE if any condition is truthy (short-circuiting).",
    },
    {
      name: "NOT",
      category: "Logic",
      signature: "NOT(cond)",
      description: "Return the logical negation of a condition.",
    },
    {
      name: "EMPTY",
      category: "Logic",
      signature: "EMPTY(value)",
      description: "Return TRUE if value is empty or empty string (alias: ISBLANK).",
    },
    {
      name: "ISBLANK",
      category: "Logic",
      signature: "ISBLANK(value)",
      description: "Return TRUE if value is empty or empty string (alias of EMPTY).",
    },
    {
      name: "COALESCE",
      category: "Logic",
      signature: "COALESCE(v1, [v2, ...])",
      description: "Return the first non-blank value (alias: IFBLANK).",
    },
    {
      name: "IFBLANK",
      category: "Logic",
      signature: "IFBLANK(v1, [v2, ...])",
      description: "Return the first non-blank value (alias of COALESCE).",
    },
    {
      name: "IFERROR",
      category: "Logic",
      signature: "IFERROR(expr, fallback)",
      description: "Return expr unless it produces an error, in which case return fallback.",
    },
    {
      name: "SWITCH",
      category: "Logic",
      signature: "SWITCH(expr, case1, val1, ..., [default])",
      description: "Match expr against cases and return the corresponding value.",
    },
    // Text
    {
      name: "CONCAT",
      category: "Text",
      signature: "CONCAT(v1, [v2, ...])",
      description: "Concatenate values into a single string (alias: CONCATENATE).",
    },
    {
      name: "CONCATENATE",
      category: "Text",
      signature: "CONCATENATE(v1, [v2, ...])",
      description: "Concatenate values into a single string (alias of CONCAT).",
    },
    {
      name: "LEN",
      category: "Text",
      signature: "LEN(text)",
      description: "Return the Unicode character length of text.",
    },
    {
      name: "LEFT",
      category: "Text",
      signature: "LEFT(text, [count])",
      description: "Return the first count Unicode characters of text (default 1).",
    },
    {
      name: "RIGHT",
      category: "Text",
      signature: "RIGHT(text, [count])",
      description: "Return the last count Unicode characters of text (default 1).",
    },
    {
      name: "MID",
      category: "Text",
      signature: "MID(text, start, count)",
      description: "Extract count Unicode characters from text starting at 1-based start.",
    },
    {
      name: "UPPER",
      category: "Text",
      signature: "UPPER(text)",
      description: "Convert text to uppercase.",
    },
    {
      name: "LOWER",
      category: "Text",
      signature: "LOWER(text)",
      description: "Convert text to lowercase.",
    },
    {
      name: "TRIM",
      category: "Text",
      signature: "TRIM(text)",
      description: "Strip leading and trailing whitespace from text.",
    },
    {
      name: "CONTAINS",
      category: "Text",
      signature: "CONTAINS(text, search)",
      description: "Return TRUE if text contains search substring.",
    },
    {
      name: "REPLACE",
      category: "Text",
      signature: "REPLACE(text, start, count, replacement)",
      description: "Replace count Unicode characters at 1-based start with replacement.",
    },
    {
      name: "SUBSTITUTE",
      category: "Text",
      signature: "SUBSTITUTE(text, old, new, [instance])",
      description: "Replace occurrences of old with new (all or Nth instance).",
    },
    {
      name: "SPLIT",
      category: "Text",
      signature: "SPLIT(text, separator, [index])",
      description: "Split text by separator; returns 1-based index item or JSON array string.",
    },
    {
      name: "TEXT",
      category: "Text",
      signature: "TEXT(value, [format])",
      description: "Format a number, date, or value as text.",
    },
    {
      name: "VALUE",
      category: "Text",
      signature: "VALUE(text)",
      description: "Parse a numeric or percentage string into a number.",
    },
    // Date
    {
      name: "TODAY",
      category: "Date",
      signature: "TODAY()",
      description: "Return current UTC date as ISO YYYY-MM-DD.",
    },
    {
      name: "NOW",
      category: "Date",
      signature: "NOW()",
      description: "Return current UTC datetime as ISO YYYY-MM-DDTHH:MM:SSZ.",
    },
    {
      name: "YEAR",
      category: "Date",
      signature: "YEAR(date)",
      description: "Extract the 4-digit year from a date or epoch ms.",
    },
    {
      name: "MONTH",
      category: "Date",
      signature: "MONTH(date)",
      description: "Extract the month (1-12) from a date or epoch ms.",
    },
    {
      name: "DAY",
      category: "Date",
      signature: "DAY(date)",
      description: "Extract the day of month (1-31) from a date or epoch ms.",
    },
    {
      name: "DATEDIF",
      category: "Date",
      signature: "DATEDIF(start_date, end_date, unit)",
      description: "Difference between two dates in 'D' (days), 'M' (months), or 'Y' (years).",
    },
    {
      name: "DATEADD",
      category: "Date",
      signature: "DATEADD(date, amount, unit)",
      description: "Add amount of 'D', 'W', 'M', or 'Y' to a date.",
    },
    {
      name: "FORMAT_DATE",
      category: "Date",
      signature: "FORMAT_DATE(date, pattern)",
      description: "Format a date using tokens YYYY, YY, MM, M, DD, D, HH, H, mm, m, ss, s.",
    },
  ]
}
