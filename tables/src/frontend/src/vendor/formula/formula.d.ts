import type * as MoonBit from "./moonbit.d.ts";

export function list_functions_json(): MoonBit.String;

export function check_cycles_json(formulas_json: MoonBit.String): MoonBit.String;

export function validate_formula_json(expr: MoonBit.String,
                                      fields_json: MoonBit.String): MoonBit.String;

export function eval_row_json(formulas_json: MoonBit.String,
                              row_json: MoonBit.String,
                              now_ms: MoonBit.Double): MoonBit.String;

export function eval_formula_json(expr: MoonBit.String,
                                  row_json: MoonBit.String,
                                  now_ms: MoonBit.Double): MoonBit.String;
