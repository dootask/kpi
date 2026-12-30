/**
 * Cross-language deterministic Feature Flag evaluation engine (TypeScript).
 * Guaranteed 100% parity with Go `internal/eval` on `src/shared/golden_cases.json`.
 * Zero external crypto dependencies — works synchronously in both browsers and Node.js.
 */

export interface Variant {
  key: string
  value: unknown
  description?: string
}

export interface Condition {
  attribute: string
  operator:
    | 'eq'
    | 'neq'
    | 'in'
    | 'not_in'
    | 'contains'
    | 'starts_with'
    | 'ends_with'
    | 'gt'
    | 'gte'
    | 'lt'
    | 'lte'
    | 'exists'
    | string
  values: string[]
}

export interface Segment {
  key: string
  name: string
  matchMode: 'all' | 'any' | string
  conditions: Condition[]
  includedSubjects?: string[]
  excludedSubjects?: string[]
}

export interface Prerequisite {
  flagKey: string
  requiredVariant: string
}

export interface VariantWeight {
  variantKey: string
  weight: number
}

export interface Rule {
  id: string
  name: string
  enabled: boolean
  whitelistSubjects?: string[]
  segmentKeys?: string[]
  conditions?: Condition[]
  startAt?: string
  endAt?: string
  percentage?: number | null
  serveVariant?: string
  variantWeights?: VariantWeight[]
}

export interface FlagConfig {
  key: string
  type: 'boolean' | 'multivariate' | string
  enabled: boolean
  killSwitch: boolean
  defaultVariant: string
  offVariant: string
  variants: Variant[]
  prerequisites?: Prerequisite[]
  excludedSubjects?: string[]
  rules?: Rule[]
  revision: number
  status: string
}

export interface EnvironmentSnapshot {
  envKey: string
  version: number
  generatedAt: string
  flags: Record<string, FlagConfig>
  segments: Record<string, Segment>
}

export interface SubjectContext {
  subjectKey: string
  attributes?: Record<string, unknown>
}

export interface RuleTrace {
  ruleId: string
  ruleName: string
  matched: boolean
  reason: string
  bucket?: number
  variantBucket?: number
}

export interface EvaluationResult {
  flagKey: string
  envKey: string
  variantKey: string
  value: unknown
  reason: string
  matchedRuleId?: string
  revision: number
  bucket?: number
  variantBucket?: number
  failedPrereq?: string
  trace: RuleTrace[]
}

// --- Pure synchronous SHA-256 (FIPS 180-4) ---
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n))
}

export function sha256FirstUint32(input: string): number {
  const utf8 = new TextEncoder().encode(input)
  const bitLen = utf8.length * 8
  const paddedLen = Math.ceil((utf8.length + 9) / 64) * 64
  const buf = new Uint8Array(paddedLen)
  buf.set(utf8)
  buf[utf8.length] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false)
  view.setUint32(paddedLen - 4, bitLen >>> 0, false)

  let h0 = 0x6a09e667
  let h1 = 0xbb67ae85
  let h2 = 0x3c6ef372
  let h3 = 0xa54ff53a
  let h4 = 0x510e527f
  let h5 = 0x9b05688c
  let h6 = 0x1f83d9ab
  let h7 = 0x5be0cd19

  const w = new Uint32Array(64)
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false)
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }

    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0

      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }

    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }

  return h0 >>> 0
}

/**
 * Computes deterministic bucket in [0, 9999] using SHA-256 first 4 bytes (big-endian uint32) % 10000.
 */
export function stableBucket(
  envKey: string,
  flagKey: string,
  subjectKey: string,
  suffix = '',
): number {
  const input = `${envKey.trim()}:${flagKey.trim()}:${subjectKey.trim()}${suffix}`
  return sha256FirstUint32(input) % 10000
}

function containsTrimmed(list: string[] | undefined, target: string): boolean {
  if (!list || list.length === 0) return false
  return list.some((s) => s.trim() === target)
}

function stringifyAttr(v: unknown): string {
  if (typeof v === 'string') return v
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'number') return String(v)
  return String(v)
}

function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isNaN(v) ? null : v
  if (typeof v === 'string') {
    const trimmed = v.trim()
    if (!trimmed) return null
    const n = Number(trimmed)
    return Number.isNaN(n) ? null : n
  }
  return null
}

function matchCondition(
  cond: Condition,
  attrs: Record<string, unknown> | undefined,
): boolean {
  const hasKey = attrs !== undefined && Object.prototype.hasOwnProperty.call(attrs, cond.attribute)
  const rawVal = hasKey ? attrs[cond.attribute] : undefined
  if (cond.operator === 'exists') {
    if (!hasKey || rawVal === null || rawVal === undefined) return false
    return stringifyAttr(rawVal) !== ''
  }
  if (!hasKey || rawVal === null || rawVal === undefined) {
    return false
  }
  const valStr = stringifyAttr(rawVal)
  const vals = cond.values ?? []
  switch (cond.operator) {
    case 'eq':
      return vals.length > 0 && valStr === vals[0]
    case 'neq':
      return vals.length > 0 && valStr !== vals[0]
    case 'in':
      return containsTrimmed(vals, valStr)
    case 'not_in':
      return !containsTrimmed(vals, valStr)
    case 'contains':
      return vals.length > 0 && valStr.includes(vals[0])
    case 'starts_with':
      return vals.length > 0 && valStr.startsWith(vals[0])
    case 'ends_with':
      return vals.length > 0 && valStr.endsWith(vals[0])
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (vals.length === 0) return false
      const a = toNumber(rawVal)
      const b = toNumber(vals[0])
      if (a === null || b === null) return false
      if (cond.operator === 'gt') return a > b
      if (cond.operator === 'gte') return a >= b
      if (cond.operator === 'lt') return a < b
      return a <= b
    }
    default:
      return false
  }
}

function matchSegment(seg: Segment, ctx: SubjectContext): boolean {
  const subj = (ctx.subjectKey ?? '').trim()
  if (subj && containsTrimmed(seg.excludedSubjects, subj)) return false
  if (subj && containsTrimmed(seg.includedSubjects, subj)) return true
  const conds = seg.conditions ?? []
  if (conds.length === 0) return false
  if (seg.matchMode === 'any') {
    return conds.some((c) => matchCondition(c, ctx.attributes))
  }
  return conds.every((c) => matchCondition(c, ctx.attributes))
}

function inTimeWindow(
  startAt: string | undefined,
  endAt: string | undefined,
  nowMs: number,
): boolean {
  if (startAt && startAt.trim()) {
    const t = Date.parse(startAt.trim())
    if (Number.isNaN(t) || nowMs < t) return false
  }
  if (endAt && endAt.trim()) {
    const t = Date.parse(endAt.trim())
    if (Number.isNaN(t) || nowMs > t) return false
  }
  return true
}

function effectiveOffVariant(flag: FlagConfig): string {
  if (flag.offVariant) return flag.offVariant
  if (flag.type === 'boolean') return 'false'
  return flag.defaultVariant
}

function effectiveDefaultVariant(flag: FlagConfig): string {
  if (flag.defaultVariant) return flag.defaultVariant
  if (flag.type === 'boolean') return 'false'
  return flag.variants?.[0]?.key ?? ''
}

function resolveVariantValue(flag: FlagConfig, key: string): unknown {
  const found = (flag.variants ?? []).find((v) => v.key === key)
  if (found) return found.value
  if (flag.type === 'boolean') return key === 'true'
  return key
}

function pickWeightedVariant(
  weights: VariantWeight[],
  variantBucket: number,
  fallback: string,
): string {
  let total = 0
  for (const w of weights) {
    if (w.weight > 0) total += w.weight
  }
  if (total <= 0) return fallback
  let cum = 0
  let lastValid = fallback
  for (const w of weights) {
    if (w.weight <= 0) continue
    lastValid = w.variantKey
    cum += w.weight
    const threshold =
      total === 100 ? cum * 100 : Math.floor((cum / total) * 10000)
    if (variantBucket < threshold) {
      return w.variantKey
    }
  }
  return lastValid
}

export function evaluateFlag(
  snap: EnvironmentSnapshot | null,
  flagKey: string,
  ctx: SubjectContext,
  nowIso?: string | Date,
): EvaluationResult {
  const nowMs =
    nowIso instanceof Date
      ? nowIso.getTime()
      : nowIso
        ? Date.parse(nowIso)
        : Date.now()
  return evaluateInternal(snap, flagKey, ctx, nowMs, new Set())
}

function evaluateInternal(
  snap: EnvironmentSnapshot | null,
  flagKey: string,
  ctx: SubjectContext,
  nowMs: number,
  visited: Set<string>,
): EvaluationResult {
  const base: EvaluationResult = {
    flagKey,
    envKey: snap?.envKey ?? '',
    variantKey: '',
    value: undefined,
    reason: 'snapshot_missing',
    revision: 0,
    trace: [],
  }
  if (!snap) return base

  const flag = snap.flags?.[flagKey]
  if (!flag) {
    base.reason = 'flag_not_found'
    return base
  }
  base.revision = flag.revision

  const offKey = effectiveOffVariant(flag)
  const defKey = effectiveDefaultVariant(flag)

  if (visited.has(flagKey)) {
    return {
      ...base,
      variantKey: offKey,
      value: resolveVariantValue(flag, offKey),
      reason: 'prerequisite_cycle',
      failedPrereq: flagKey,
    }
  }
  visited.add(flagKey)

  try {
    // 1. Kill switch
    if (flag.killSwitch) {
      return {
        ...base,
        variantKey: offKey,
        value: resolveVariantValue(flag, offKey),
        reason: 'kill_switch',
      }
    }

    // 2. Flag disabled
    if (!flag.enabled) {
      return {
        ...base,
        variantKey: offKey,
        value: resolveVariantValue(flag, offKey),
        reason: 'flag_disabled',
      }
    }

    // 3. Prerequisites
    for (const pre of flag.prerequisites ?? []) {
      const preRes = evaluateInternal(snap, pre.flagKey, ctx, nowMs, visited)
      if (
        preRes.reason === 'flag_not_found' ||
        preRes.reason === 'prerequisite_cycle' ||
        preRes.variantKey !== pre.requiredVariant
      ) {
        return {
          ...base,
          variantKey: offKey,
          value: resolveVariantValue(flag, offKey),
          reason: 'prerequisite_failed',
          failedPrereq: pre.flagKey,
        }
      }
    }

    // 4. Explicit exclude
    const trimmedSubj = (ctx.subjectKey ?? '').trim()
    if (trimmedSubj && containsTrimmed(flag.excludedSubjects, trimmedSubj)) {
      return {
        ...base,
        variantKey: offKey,
        value: resolveVariantValue(flag, offKey),
        reason: 'explicit_exclude',
      }
    }

    // 5. Ordered rules
    const trace: RuleTrace[] = []
    for (const rule of flag.rules ?? []) {
      if (!rule.enabled) {
        trace.push({
          ruleId: rule.id,
          ruleName: rule.name,
          matched: false,
          reason: 'rule_disabled',
        })
        continue
      }
      if (!inTimeWindow(rule.startAt, rule.endAt, nowMs)) {
        trace.push({
          ruleId: rule.id,
          ruleName: rule.name,
          matched: false,
          reason: 'outside_window',
        })
        continue
      }
      if (rule.whitelistSubjects && rule.whitelistSubjects.length > 0) {
        if (!trimmedSubj || !containsTrimmed(rule.whitelistSubjects, trimmedSubj)) {
          trace.push({
            ruleId: rule.id,
            ruleName: rule.name,
            matched: false,
            reason: 'whitelist_miss',
          })
          continue
        }
      }
      if (rule.segmentKeys && rule.segmentKeys.length > 0) {
        const segHit = rule.segmentKeys.some((sk) => {
          const seg = snap.segments?.[sk]
          return seg ? matchSegment(seg, ctx) : false
        })
        if (!segHit) {
          trace.push({
            ruleId: rule.id,
            ruleName: rule.name,
            matched: false,
            reason: 'segment_miss',
          })
          continue
        }
      }
      if (rule.conditions && rule.conditions.length > 0) {
        const allOk = rule.conditions.every((c) =>
          matchCondition(c, ctx.attributes),
        )
        if (!allOk) {
          trace.push({
            ruleId: rule.id,
            ruleName: rule.name,
            matched: false,
            reason: 'condition_miss',
          })
          continue
        }
      }

      let ruleBucket: number | undefined
      if (
        rule.percentage !== undefined &&
        rule.percentage !== null &&
        rule.percentage < 100
      ) {
        if (rule.percentage <= 0) {
          trace.push({
            ruleId: rule.id,
            ruleName: rule.name,
            matched: false,
            reason: 'percentage_zero',
          })
          continue
        }
        if (!trimmedSubj) {
          trace.push({
            ruleId: rule.id,
            ruleName: rule.name,
            matched: false,
            reason: 'missing_subject_key',
          })
          continue
        }
        const b = stableBucket(snap.envKey, flag.key, trimmedSubj, '')
        ruleBucket = b
        const threshold = Math.round(rule.percentage * 100)
        if (!(b < threshold)) {
          trace.push({
            ruleId: rule.id,
            ruleName: rule.name,
            matched: false,
            reason: 'bucket_miss',
            bucket: b,
          })
          continue
        }
      }

      let servedKey = ''
      let varBucket: number | undefined
      if (rule.variantWeights && rule.variantWeights.length > 0) {
        if (rule.variantWeights.length === 1) {
          servedKey = rule.variantWeights[0].variantKey
        } else {
          if (!trimmedSubj) {
            trace.push({
              ruleId: rule.id,
              ruleName: rule.name,
              matched: false,
              reason: 'missing_subject_key',
              bucket: ruleBucket,
            })
            continue
          }
          varBucket = stableBucket(snap.envKey, flag.key, trimmedSubj, ':variant')
          servedKey = pickWeightedVariant(rule.variantWeights, varBucket, defKey)
        }
      } else if (rule.serveVariant) {
        servedKey = rule.serveVariant
      } else if (flag.type === 'boolean') {
        servedKey = 'true'
      } else {
        servedKey = defKey
      }

      trace.push({
        ruleId: rule.id,
        ruleName: rule.name,
        matched: true,
        reason: 'rule_match',
        bucket: ruleBucket,
        variantBucket: varBucket,
      })

      return {
        ...base,
        variantKey: servedKey,
        value: resolveVariantValue(flag, servedKey),
        reason: 'rule_match',
        matchedRuleId: rule.id,
        bucket: ruleBucket,
        variantBucket: varBucket,
        trace,
      }
    }

    // 6. Default value
    return {
      ...base,
      variantKey: defKey,
      value: resolveVariantValue(flag, defKey),
      reason: 'default_value',
      trace,
    }
  } finally {
    visited.delete(flagKey)
  }
}

export function detectCycle(deps: Record<string, string[]>): string[] | null {
  const state = new Map<string, number>()
  const path: string[] = []

  const dfs = (node: string): string[] | null => {
    state.set(node, 1)
    path.push(node)
    for (const next of deps[node] ?? []) {
      const st = state.get(next) ?? 0
      if (st === 1) {
        const idx = path.indexOf(next)
        return [...path.slice(idx), next]
      }
      if (st === 0) {
        const c = dfs(next)
        if (c) return c
      }
    }
    path.pop()
    state.set(node, 2)
    return null
  }

  for (const node of Object.keys(deps)) {
    if ((state.get(node) ?? 0) === 0) {
      const c = dfs(node)
      if (c) return c
    }
  }
  return null
}

/**
 * Reference TypeScript SDK Snapshot Client with ETag/304 + 5-minute offline hard-expiry fallback.
 */
export class FlagsSnapshotClient {
  private snapshot: EnvironmentSnapshot | null = null
  private etag = ''
  private lastVerifiedMs = 0
  private readonly hardExpiryMs: number
  private readonly nowFn: () => number

  constructor(options?: { hardExpiryMs?: number; nowFn?: () => number }) {
    this.hardExpiryMs = options?.hardExpiryMs ?? 5 * 60 * 1000
    this.nowFn = options?.nowFn ?? (() => Date.now())
  }

  applySnapshot(snap: EnvironmentSnapshot, etag: string): void {
    this.snapshot = snap
    this.etag = etag
    this.lastVerifiedMs = this.nowFn()
  }

  markNotModified(): void {
    if (this.snapshot) {
      this.lastVerifiedMs = this.nowFn()
    }
  }

  getETag(): string {
    return this.etag
  }

  evaluate<T>(
    flagKey: string,
    subject: SubjectContext,
    fallbackValue: T,
  ): EvaluationResult & { value: T } {
    const now = this.nowFn()
    if (!this.snapshot) {
      return {
        flagKey,
        envKey: '',
        variantKey: '',
        value: fallbackValue,
        reason: 'offline_no_snapshot',
        revision: 0,
        trace: [],
      }
    }
    if (now - this.lastVerifiedMs > this.hardExpiryMs) {
      const flag = this.snapshot.flags[flagKey]
      if (flag) {
        const defKey = effectiveDefaultVariant(flag)
        return {
          flagKey,
          envKey: this.snapshot.envKey,
          variantKey: defKey,
          value: resolveVariantValue(flag, defKey) as T,
          reason: 'offline_hard_expired',
          revision: flag.revision,
          trace: [],
        }
      }
      return {
        flagKey,
        envKey: this.snapshot.envKey,
        variantKey: '',
        value: fallbackValue,
        reason: 'offline_hard_expired',
        revision: 0,
        trace: [],
      }
    }

    const res = evaluateFlag(this.snapshot, flagKey, subject, new Date(now))
    if (res.reason === 'flag_not_found') {
      return { ...res, value: fallbackValue }
    }
    return res as EvaluationResult & { value: T }
  }
}
