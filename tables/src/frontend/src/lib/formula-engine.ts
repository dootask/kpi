import formulaWasmUrl from '@/vendor/formula/formula.wasm?url'
import type {
  CellValue,
  ComputedCell,
  Field,
  ImageRef,
  MemberRef,
  TableRecord,
  TaskRef,
} from '@/lib/types'

export type FormulaEngineMode = 'wasm-gc' | 'js' | 'uninitialized'

interface RawFormulaModule {
  eval_formula_json: (expr: string, rowJson: string, nowMs: number) => string
  eval_row_json: (
    formulasJson: string,
    rowJson: string,
    nowMs: number,
  ) => string
  validate_formula_json: (expr: string, fieldsJson: string) => string
  check_cycles_json: (formulasJson: string) => string
  list_functions_json: () => string
}

export interface EvalFormulaResult {
  ok: boolean
  value?: string | number | boolean | null
  error?: {
    code: string
    message: string
  }
}

export interface EvalRowResult {
  ok: boolean
  values?: Record<string, string | number | boolean | null>
  errors?: Record<string, { code: string; message: string }>
  error?: {
    code: string
    message: string
  }
}

export interface FormulaValidationIssue {
  code: string
  message: string
  field?: string
}

export interface ValidateFormulaResult {
  valid: boolean
  errors: FormulaValidationIssue[]
  dependencies: string[]
}

export interface CheckCyclesResult {
  ok: boolean
  order?: string[]
  error?: {
    code: string
    message: string
    cycle?: string[]
  }
}

export interface FormulaFunctionMeta {
  name: string
  category: string
  signature: string
  description: string
}

let engineMode: FormulaEngineMode = 'uninitialized'
let rawModule: RawFormulaModule | null = null
let initPromise: Promise<FormulaEngineMode> | null = null
let cachedFunctions: FormulaFunctionMeta[] | null = null

async function tryLoadWasmGc(): Promise<RawFormulaModule | null> {
  if (typeof WebAssembly === 'undefined' || typeof fetch === 'undefined') {
    return null
  }
  try {
    const resp = await fetch(formulaWasmUrl)
    if (!resp.ok) return null
    const bytes = await resp.arrayBuffer()
    const instantiateFn = WebAssembly.instantiate as unknown as (
      bufferSource: BufferSource,
      importObject?: WebAssembly.Imports,
      compileOptions?: {
        builtins?: string[]
        importedStringConstants?: string
      },
    ) => Promise<WebAssembly.WebAssemblyInstantiatedSource>

    const { instance } = await instantiateFn(
      bytes,
      {},
      {
        builtins: ['js-string'],
        importedStringConstants: '_',
      },
    )
    const ex = instance.exports as unknown as Partial<RawFormulaModule>
    if (
      typeof ex.eval_formula_json === 'function' &&
      typeof ex.eval_row_json === 'function' &&
      typeof ex.validate_formula_json === 'function' &&
      typeof ex.check_cycles_json === 'function' &&
      typeof ex.list_functions_json === 'function'
    ) {
      // Smoke test Wasm-GC string bridge before committing
      const probe = JSON.parse(
        ex.eval_formula_json('1 + 1', '{}', Date.now()),
      ) as EvalFormulaResult
      if (probe.ok && probe.value === 2) {
        return ex as RawFormulaModule
      }
    }
    return null
  } catch {
    return null
  }
}

async function loadJsFallback(): Promise<RawFormulaModule> {
  const mod = await import('@/vendor/formula/formula.js')
  return {
    eval_formula_json: mod.eval_formula_json,
    eval_row_json: mod.eval_row_json,
    validate_formula_json: mod.validate_formula_json,
    check_cycles_json: mod.check_cycles_json,
    list_functions_json: mod.list_functions_json,
  }
}

export function initFormulaEngine(): Promise<FormulaEngineMode> {
  if (initPromise) return initPromise
  initPromise = (async () => {
    const wasmMod = await tryLoadWasmGc()
    if (wasmMod) {
      rawModule = wasmMod
      engineMode = 'wasm-gc'
      return engineMode
    }
    rawModule = await loadJsFallback()
    engineMode = 'js'
    return engineMode
  })()
  return initPromise
}

export function getEngineMode(): FormulaEngineMode {
  return engineMode
}

export function isFormulaEngineReady(): boolean {
  return rawModule !== null
}

function requireModule(): RawFormulaModule {
  if (!rawModule) {
    throw new Error('Formula engine not initialized yet')
  }
  return rawModule
}

export function evalFormula(
  expr: string,
  row: Record<string, unknown>,
  nowMs = Date.now(),
): EvalFormulaResult {
  if (!rawModule) {
    return {
      ok: false,
      error: { code: 'NOT_READY', message: 'Formula engine loading' },
    }
  }
  try {
    const raw = rawModule.eval_formula_json(expr, JSON.stringify(row), nowMs)
    return JSON.parse(raw) as EvalFormulaResult
  } catch (err) {
    return {
      ok: false,
      error: { code: 'RUNTIME', message: (err as Error).message },
    }
  }
}

export function evalRow(
  formulas: Record<string, string>,
  row: Record<string, unknown>,
  nowMs = Date.now(),
): EvalRowResult {
  if (!rawModule) {
    return {
      ok: false,
      error: { code: 'NOT_READY', message: 'Formula engine loading' },
    }
  }
  try {
    const raw = rawModule.eval_row_json(
      JSON.stringify(formulas),
      JSON.stringify(row),
      nowMs,
    )
    return JSON.parse(raw) as EvalRowResult
  } catch (err) {
    return {
      ok: false,
      error: { code: 'RUNTIME', message: (err as Error).message },
    }
  }
}

export function validateFormula(
  expr: string,
  fieldNames: string[],
): ValidateFormulaResult {
  if (!rawModule) {
    return { valid: true, errors: [], dependencies: [] }
  }
  try {
    const raw = rawModule.validate_formula_json(
      expr,
      JSON.stringify(fieldNames),
    )
    return JSON.parse(raw) as ValidateFormulaResult
  } catch (err) {
    return {
      valid: false,
      errors: [{ code: 'RUNTIME', message: (err as Error).message }],
      dependencies: [],
    }
  }
}

export function checkCycles(
  formulas: Record<string, string>,
): CheckCyclesResult {
  if (!rawModule) {
    return { ok: true, order: Object.keys(formulas) }
  }
  try {
    const raw = rawModule.check_cycles_json(JSON.stringify(formulas))
    return JSON.parse(raw) as CheckCyclesResult
  } catch (err) {
    return {
      ok: false,
      error: { code: 'RUNTIME', message: (err as Error).message },
    }
  }
}

export function listFunctions(): FormulaFunctionMeta[] {
  if (cachedFunctions) return cachedFunctions
  if (!rawModule) return []
  try {
    const raw = requireModule().list_functions_json()
    cachedFunctions = JSON.parse(raw) as FormulaFunctionMeta[]
    return cachedFunctions
  } catch {
    return []
  }
}

/**
 * Convert a TableRecord's cell map (keyed by field_id) into a field-name-keyed
 * map matching the backend `dootask/formula` evaluation conventions.
 */
export function buildRowContextByFieldName(
  fields: Field[],
  cells: Record<string, CellValue>,
): Record<string, unknown> {
  const ctx: Record<string, unknown> = {}
  for (const field of fields) {
    if (field.type === 'formula') continue
    const raw = cells[field.id]
    if (raw === undefined || raw === null) {
      ctx[field.name] = null
      continue
    }
    if (field.type === 'select') {
      const str = String(raw)
      const opt = field.config.options?.find(
        (o) => o.id === str || o.label === str,
      )
      ctx[field.name] = opt ? opt.label : str
    } else if (field.type === 'multi_select') {
      const arr = Array.isArray(raw) ? (raw as string[]) : []
      const labels = arr.map((v) => {
        const opt = field.config.options?.find(
          (o) => o.id === v || o.label === v,
        )
        return opt ? opt.label : v
      })
      ctx[field.name] = labels.join(', ')
    } else if (field.type === 'member') {
      const members = Array.isArray(raw) ? (raw as MemberRef[]) : []
      ctx[field.name] = members.map((m) => m.nickname).join(', ')
    } else if (field.type === 'task') {
      const task = raw as TaskRef | null
      ctx[field.name] = task ? task.name : ''
    } else if (field.type === 'image') {
      const imgs = Array.isArray(raw) ? (raw as ImageRef[]) : []
      ctx[field.name] = imgs
        .map((img) => (typeof img === 'string' ? img : img?.url || ''))
        .filter(Boolean)
        .join(', ')
    } else {
      ctx[field.name] = raw
    }
  }
  return ctx
}

/**
 * Synchronously recompute all formula columns of a record using the loaded
 * MoonBit Wasm-GC / JS engine for zero-latency optimistic UI updates.
 */
export function recomputeRecordLocally(
  fields: Field[],
  record: TableRecord,
): TableRecord {
  if (!rawModule) return record
  const formulaFields = fields.filter((f) => f.type === 'formula')
  if (formulaFields.length === 0) return record

  const formulasByName: Record<string, string> = {}
  for (const ff of formulaFields) {
    formulasByName[ff.name] = ff.config.expression ?? ''
  }

  const rowCtx = buildRowContextByFieldName(fields, record.cells)
  const result = evalRow(formulasByName, rowCtx)

  const computed: Record<string, ComputedCell> = { ...record.computed }
  if (!result.ok && result.error) {
    for (const ff of formulaFields) {
      computed[ff.id] = { ok: false, error: result.error }
    }
    return { ...record, computed }
  }

  for (const ff of formulaFields) {
    const err = result.errors?.[ff.name]
    if (err) {
      computed[ff.id] = { ok: false, error: err }
    } else {
      const val = result.values?.[ff.name] ?? null
      computed[ff.id] = { ok: true, value: val }
    }
  }

  return { ...record, computed }
}

export function recomputeAllRecordsLocally(
  fields: Field[],
  records: TableRecord[],
): TableRecord[] {
  if (!rawModule) return records
  const hasFormula = fields.some((f) => f.type === 'formula')
  if (!hasFormula) return records
  return records.map((r) => recomputeRecordLocally(fields, r))
}
