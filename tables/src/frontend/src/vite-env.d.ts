/// <reference types="vite/client" />

declare module '*.wasm?url' {
  const url: string
  export default url
}

declare module '@/vendor/formula/formula.js' {
  export function list_functions_json(): string
  export function check_cycles_json(formulas_json: string): string
  export function validate_formula_json(expr: string, fields_json: string): string
  export function eval_row_json(
    formulas_json: string,
    row_json: string,
    now_ms: number,
  ): string
  export function eval_formula_json(
    expr: string,
    row_json: string,
    now_ms: number,
  ): string
}
