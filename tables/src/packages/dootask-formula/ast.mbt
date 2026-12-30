///|
/// Unary operators supported in formula expressions.
#derive(Eq, Debug)
pub(all) enum UnaryOpKind {
  Neg
  Pos
  Not
}

///|
/// Binary operators supported in formula expressions.
#derive(Eq, Debug)
pub(all) enum BinaryOpKind {
  Add
  Sub
  Mul
  Div
  Mod
  Concat
  Eq
  Neq
  Lt
  Lte
  Gt
  Gte
  And
  Or
}

///|
/// Abstract syntax tree for a parsed formula expression.
#derive(Eq, Debug)
pub(all) enum Expr {
  NumLit(Double)
  StrLit(String)
  BoolLit(Bool)
  FieldRef(String, Int32)
  UnaryOp(UnaryOpKind, Expr, Int32)
  BinaryOp(BinaryOpKind, Expr, Expr, Int32)
  FuncCall(String, Array[Expr], Int32)
}
