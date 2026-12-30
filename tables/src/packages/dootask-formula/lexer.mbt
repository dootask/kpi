///|
#derive(Eq)
priv enum TokenKind {
  Number(Double)
  Str(String)
  Bool(Bool)
  FieldRef(String)
  Ident(String)
  Plus
  Minus
  Star
  Slash
  Percent
  Amp
  Eq
  Neq
  Lt
  Lte
  Gt
  Gte
  AndAnd
  OrOr
  Bang
  LParen
  RParen
  Comma
  Eof
}

///|
priv struct Token {
  kind : TokenKind
  pos : Int32
}

///|
fn is_ascii_digit(c : Char) -> Bool {
  match c {
    '0'..<='9' => true
    _ => false
  }
}

///|
fn is_ident_start(c : Char) -> Bool {
  match c {
    'a'..<='z' | 'A'..<='Z' | '_' => true
    _ => false
  }
}

///|
fn is_ident_cont(c : Char) -> Bool {
  match c {
    'a'..<='z' | 'A'..<='Z' | '0'..<='9' | '_' => true
    _ => false
  }
}

///|
fn is_ws(c : Char) -> Bool {
  c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == '\u{3000}'
}

///|
fn ascii_to_upper(s : String) -> String {
  let buf = StringBuilder()
  for c in s {
    match c {
      'a'..<='z' => buf.write_char((c.to_int() - 32).unsafe_to_char())
      _ => buf.write_char(c)
    }
  }
  buf.to_string()
}

///|
fn tokenize(input : String) -> Result[Array[Token], FormulaError] {
  let chars = input.to_array()
  let len = chars.length()
  let tokens : Array[Token] = []
  let mut i = 0

  while i < len {
    let c = chars[i]
    if is_ws(c) {
      i = i + 1
      continue
    }

    let start = i

    // Number literal: digits or leading '.' followed by digit
    if is_ascii_digit(c) ||
      (c == '.' && i + 1 < len && is_ascii_digit(chars[i + 1])) {
      let buf = StringBuilder()
      let mut has_dot = false
      while i < len && is_ascii_digit(chars[i]) {
        buf.write_char(chars[i])
        i = i + 1
      }
      if i < len && chars[i] == '.' {
        has_dot = true
        buf.write_char('.')
        i = i + 1
        while i < len && is_ascii_digit(chars[i]) {
          buf.write_char(chars[i])
          i = i + 1
        }
      }
      if i < len && chars[i] == '.' && has_dot {
        return Err(SyntaxError(i, "Unexpected '.' in number literal"))
      }
      if i < len && (chars[i] == 'e' || chars[i] == 'E') {
        buf.write_char(chars[i])
        i = i + 1
        if i < len && (chars[i] == '+' || chars[i] == '-') {
          buf.write_char(chars[i])
          i = i + 1
        }
        let exp_start = i
        while i < len && is_ascii_digit(chars[i]) {
          buf.write_char(chars[i])
          i = i + 1
        }
        if i == exp_start {
          return Err(SyntaxError(start, "Invalid exponent in number literal"))
        }
      }
      let num_str = buf.to_string()
      let parsed = @string.parse_double(num_str) catch {
        _ => return Err(SyntaxError(start, "Invalid number '\{num_str}'"))
      }
      if parsed.is_nan() || parsed.is_inf() {
        return Err(SyntaxError(start, "Number out of range '\{num_str}'"))
      }
      tokens.push({ kind: Number(parsed), pos: start, })
      continue
    }

    // String literal: '...' or "..."
    if c == '"' || c == '\'' {
      let quote = c
      i = i + 1
      let buf = StringBuilder()
      let mut closed = false
      while i < len {
        let ch = chars[i]
        if ch == '\\' {
          if i + 1 >= len {
            return Err(
              SyntaxError(start, "Unterminated escape sequence in string"),
            )
          }
          let next_ch = chars[i + 1]
          match next_ch {
            'n' => buf.write_char('\n')
            'r' => buf.write_char('\r')
            't' => buf.write_char('\t')
            '\\' => buf.write_char('\\')
            '"' => buf.write_char('"')
            '\'' => buf.write_char('\'')
            '0' => buf.write_char('\u{0000}')
            _ => buf.write_char(next_ch)
          }
          i = i + 2
        } else if ch == quote {
          i = i + 1
          closed = true
          break
        } else {
          buf.write_char(ch)
          i = i + 1
        }
      }
      if !closed {
        return Err(SyntaxError(start, "Unterminated string literal"))
      }
      tokens.push({ kind: Str(buf.to_string()), pos: start, })
      continue
    }

    // Field reference: {Field Name} (supports UTF-8 / Chinese)
    if c == '{' {
      i = i + 1
      let buf = StringBuilder()
      let mut closed = false
      while i < len {
        let ch = chars[i]
        if ch == '\\' &&
          i + 1 < len &&
          (chars[i + 1] == '}' || chars[i + 1] == '\\') {
          buf.write_char(chars[i + 1])
          i = i + 2
        } else if ch == '}' {
          i = i + 1
          closed = true
          break
        } else {
          buf.write_char(ch)
          i = i + 1
        }
      }
      if !closed {
        return Err(SyntaxError(start, "Unterminated field reference '{'"))
      }
      let name = buf.to_string()
      if name.length() == 0 {
        return Err(SyntaxError(start, "Empty field reference '{}'"))
      }
      tokens.push({ kind: FieldRef(name), pos: start, })
      continue
    }

    // Identifiers and boolean keywords
    if is_ident_start(c) {
      let buf = StringBuilder()
      while i < len && is_ident_cont(chars[i]) {
        buf.write_char(chars[i])
        i = i + 1
      }
      let raw = buf.to_string()
      let upper = ascii_to_upper(raw)
      if upper == "TRUE" {
        tokens.push({ kind: Bool(true), pos: start, })
      } else if upper == "FALSE" {
        tokens.push({ kind: Bool(false), pos: start, })
      } else {
        tokens.push({ kind: Ident(upper), pos: start, })
      }
      continue
    }

    // Operators and punctuation
    match c {
      '+' => {
        tokens.push({ kind: Plus, pos: start, })
        i = i + 1
      }
      '-' => {
        tokens.push({ kind: Minus, pos: start, })
        i = i + 1
      }
      '*' => {
        tokens.push({ kind: Star, pos: start, })
        i = i + 1
      }
      '/' => {
        tokens.push({ kind: Slash, pos: start, })
        i = i + 1
      }
      '%' => {
        tokens.push({ kind: Percent, pos: start, })
        i = i + 1
      }
      '(' => {
        tokens.push({ kind: LParen, pos: start, })
        i = i + 1
      }
      ')' => {
        tokens.push({ kind: RParen, pos: start, })
        i = i + 1
      }
      ',' => {
        tokens.push({ kind: Comma, pos: start, })
        i = i + 1
      }
      '&' =>
        if i + 1 < len && chars[i + 1] == '&' {
          tokens.push({ kind: AndAnd, pos: start, })
          i = i + 2
        } else {
          tokens.push({ kind: Amp, pos: start, })
          i = i + 1
        }
      '|' =>
        if i + 1 < len && chars[i + 1] == '|' {
          tokens.push({ kind: OrOr, pos: start, })
          i = i + 2
        } else {
          return Err(SyntaxError(start, "Unexpected '|', did you mean '||' ?"))
        }
      '=' =>
        if i + 1 < len && chars[i + 1] == '=' {
          tokens.push({ kind: Eq, pos: start, })
          i = i + 2
        } else {
          tokens.push({ kind: Eq, pos: start, })
          i = i + 1
        }
      '!' =>
        if i + 1 < len && chars[i + 1] == '=' {
          tokens.push({ kind: Neq, pos: start, })
          i = i + 2
        } else {
          tokens.push({ kind: Bang, pos: start, })
          i = i + 1
        }
      '<' =>
        if i + 1 < len && chars[i + 1] == '=' {
          tokens.push({ kind: Lte, pos: start, })
          i = i + 2
        } else if i + 1 < len && chars[i + 1] == '>' {
          tokens.push({ kind: Neq, pos: start, })
          i = i + 2
        } else {
          tokens.push({ kind: Lt, pos: start, })
          i = i + 1
        }
      '>' =>
        if i + 1 < len && chars[i + 1] == '=' {
          tokens.push({ kind: Gte, pos: start, })
          i = i + 2
        } else {
          tokens.push({ kind: Gt, pos: start, })
          i = i + 1
        }
      _ => return Err(SyntaxError(start, "Unexpected character '\{c}'"))
    }
  }

  tokens.push({ kind: Eof, pos: len, })
  Ok(tokens)
}
