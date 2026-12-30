///|
priv struct Parser {
  tokens : Array[Token]
  mut idx : Int32
  mut depth : Int32
}

///|
const MAX_PARSE_DEPTH : Int32 = 256

///|
fn Parser::peek(self : Parser) -> Token {
  if self.idx < self.tokens.length() {
    self.tokens[self.idx]
  } else {
    self.tokens[self.tokens.length() - 1]
  }
}

///|
fn Parser::advance(self : Parser) -> Token {
  let tok = self.peek()
  if self.idx < self.tokens.length() - 1 {
    self.idx = self.idx + 1
  }
  tok
}

///|
fn Parser::enter(self : Parser, pos : Int32) -> Result[Unit, FormulaError] {
  self.depth = self.depth + 1
  if self.depth > MAX_PARSE_DEPTH {
    Err(SyntaxError(pos, "Maximum expression nesting depth exceeded"))
  } else {
    Ok(())
  }
}

///|
fn Parser::leave(self : Parser) -> Unit {
  self.depth = self.depth - 1
}

///|
/// Parse a formula string into an AST `Expr`.
pub fn parse_formula(input : String) -> Result[Expr, FormulaError] {
  let tokens = match tokenize(input) {
    Ok(t) => t
    Err(e) => return Err(e)
  }
  if tokens.length() <= 1 {
    return Err(SyntaxError(0, "Empty formula"))
  }
  let parser : Parser = { tokens, idx: 0, depth: 0, }
  let expr = match parser.parse_or() {
    Ok(e) => e
    Err(e) => return Err(e)
  }
  let next = parser.peek()
  if next.kind != Eof {
    return Err(SyntaxError(next.pos, "Unexpected trailing token"))
  }
  Ok(expr)
}

///|
fn Parser::parse_or(self : Parser) -> Result[Expr, FormulaError] {
  let mut left = match self.parse_and() {
    Ok(e) => e
    Err(e) => return Err(e)
  }
  while self.peek().kind == OrOr {
    let op = self.advance()
    let right = match self.parse_and() {
      Ok(e) => e
      Err(e) => return Err(e)
    }
    left = BinaryOp(Or, left, right, op.pos)
  }
  Ok(left)
}

///|
fn Parser::parse_and(self : Parser) -> Result[Expr, FormulaError] {
  let mut left = match self.parse_comparison() {
    Ok(e) => e
    Err(e) => return Err(e)
  }
  while self.peek().kind == AndAnd {
    let op = self.advance()
    let right = match self.parse_comparison() {
      Ok(e) => e
      Err(e) => return Err(e)
    }
    left = BinaryOp(And, left, right, op.pos)
  }
  Ok(left)
}

///|
fn Parser::parse_comparison(self : Parser) -> Result[Expr, FormulaError] {
  let mut left = match self.parse_concat() {
    Ok(e) => e
    Err(e) => return Err(e)
  }
  while true {
    let kind_opt : BinaryOpKind? = match self.peek().kind {
      Eq => Some(Eq)
      Neq => Some(Neq)
      Lt => Some(Lt)
      Lte => Some(Lte)
      Gt => Some(Gt)
      Gte => Some(Gte)
      _ => None
    }
    match kind_opt {
      Some(bin_op) => {
        let op = self.advance()
        let right = match self.parse_concat() {
          Ok(e) => e
          Err(e) => return Err(e)
        }
        left = BinaryOp(bin_op, left, right, op.pos)
      }
      None => break
    }
  }
  Ok(left)
}

///|
fn Parser::parse_concat(self : Parser) -> Result[Expr, FormulaError] {
  let mut left = match self.parse_additive() {
    Ok(e) => e
    Err(e) => return Err(e)
  }
  while self.peek().kind == Amp {
    let op = self.advance()
    let right = match self.parse_additive() {
      Ok(e) => e
      Err(e) => return Err(e)
    }
    left = BinaryOp(Concat, left, right, op.pos)
  }
  Ok(left)
}

///|
fn Parser::parse_additive(self : Parser) -> Result[Expr, FormulaError] {
  let mut left = match self.parse_multiplicative() {
    Ok(e) => e
    Err(e) => return Err(e)
  }
  while true {
    let kind_opt : BinaryOpKind? = match self.peek().kind {
      Plus => Some(Add)
      Minus => Some(Sub)
      _ => None
    }
    match kind_opt {
      Some(bin_op) => {
        let op = self.advance()
        let right = match self.parse_multiplicative() {
          Ok(e) => e
          Err(e) => return Err(e)
        }
        left = BinaryOp(bin_op, left, right, op.pos)
      }
      None => break
    }
  }
  Ok(left)
}

///|
fn Parser::parse_multiplicative(self : Parser) -> Result[Expr, FormulaError] {
  let mut left = match self.parse_unary() {
    Ok(e) => e
    Err(e) => return Err(e)
  }
  while true {
    let kind_opt : BinaryOpKind? = match self.peek().kind {
      Star => Some(Mul)
      Slash => Some(Div)
      Percent => Some(Mod)
      _ => None
    }
    match kind_opt {
      Some(bin_op) => {
        let op = self.advance()
        let right = match self.parse_unary() {
          Ok(e) => e
          Err(e) => return Err(e)
        }
        left = BinaryOp(bin_op, left, right, op.pos)
      }
      None => break
    }
  }
  Ok(left)
}

///|
fn Parser::parse_unary(self : Parser) -> Result[Expr, FormulaError] {
  let tok = self.peek()
  match tok.kind {
    Minus => {
      let _ = self.advance()
      match self.enter(tok.pos) {
        Err(e) => return Err(e)
        Ok(_) => ()
      }
      let inner = self.parse_unary()
      self.leave()
      match inner {
        Ok(e) => Ok(UnaryOp(Neg, e, tok.pos))
        Err(e) => Err(e)
      }
    }
    Plus => {
      let _ = self.advance()
      match self.enter(tok.pos) {
        Err(e) => return Err(e)
        Ok(_) => ()
      }
      let inner = self.parse_unary()
      self.leave()
      match inner {
        Ok(e) => Ok(UnaryOp(Pos, e, tok.pos))
        Err(e) => Err(e)
      }
    }
    Bang => {
      let _ = self.advance()
      match self.enter(tok.pos) {
        Err(e) => return Err(e)
        Ok(_) => ()
      }
      let inner = self.parse_unary()
      self.leave()
      match inner {
        Ok(e) => Ok(UnaryOp(Not, e, tok.pos))
        Err(e) => Err(e)
      }
    }
    _ => self.parse_primary()
  }
}

///|
fn Parser::parse_primary(self : Parser) -> Result[Expr, FormulaError] {
  let tok = self.peek()
  match tok.kind {
    Number(n) => {
      let _ = self.advance()
      Ok(NumLit(n))
    }
    Str(s) => {
      let _ = self.advance()
      Ok(StrLit(s))
    }
    Bool(b) => {
      let _ = self.advance()
      // Support spreadsheet-style TRUE() / FALSE() as well as bare TRUE / FALSE
      if self.peek().kind == LParen {
        let _ = self.advance()
        if self.peek().kind != RParen {
          return Err(
            SyntaxError(
              self.peek().pos,
              "Boolean literal function takes no arguments",
            ),
          )
        }
        let _ = self.advance()
      }
      Ok(BoolLit(b))
    }
    FieldRef(name) => {
      let _ = self.advance()
      Ok(FieldRef(name, tok.pos))
    }
    Ident(name) => {
      let _ = self.advance()
      if self.peek().kind != LParen {
        return Err(
          SyntaxError(
            tok.pos,
            "Unexpected identifier '\{name}' (use {\{name}} for a field reference or \{name}(...) for a function call)",
          ),
        )
      }
      let _ = self.advance() // consume '('
      match self.enter(tok.pos) {
        Err(e) => return Err(e)
        Ok(_) => ()
      }
      let args : Array[Expr] = []
      if self.peek().kind != RParen {
        while true {
          let arg = match self.parse_or() {
            Ok(a) => a
            Err(e) => {
              self.leave()
              return Err(e)
            }
          }
          args.push(arg)
          if self.peek().kind == Comma {
            let _ = self.advance()
          } else {
            break
          }
        }
      }
      if self.peek().kind != RParen {
        let err_pos = self.peek().pos
        self.leave()
        return Err(
          SyntaxError(err_pos, "Expected ')' to close function '\{name}'"),
        )
      }
      let _ = self.advance() // consume ')'
      self.leave()
      Ok(FuncCall(name, args, tok.pos))
    }
    LParen => {
      let _ = self.advance()
      match self.enter(tok.pos) {
        Err(e) => return Err(e)
        Ok(_) => ()
      }
      let inner = match self.parse_or() {
        Ok(e) => e
        Err(e) => {
          self.leave()
          return Err(e)
        }
      }
      if self.peek().kind != RParen {
        let err_pos = self.peek().pos
        self.leave()
        return Err(SyntaxError(err_pos, "Expected closing ')'"))
      }
      let _ = self.advance()
      self.leave()
      Ok(inner)
    }
    Eof => Err(SyntaxError(tok.pos, "Unexpected end of formula"))
    _ => Err(SyntaxError(tok.pos, "Unexpected token in expression"))
  }
}
