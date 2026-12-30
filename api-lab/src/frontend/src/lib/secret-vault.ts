import type {
  APIRequest,
  EnvSchema,
  ExecutionResponse,
  KeyValue,
} from './types.ts'

export type VarSource = 'public' | 'personal' | 'override' | 'missing'

export interface ResolvedVariable {
  key: string
  value: string
  source: VarSource
  isSecret: boolean
}

export const MAX_PREVIEW_BYTES = 2 * 1024 * 1024 // 2 MB

const SENSITIVE_KEY_RE =
  /(authorization|proxy[-_]?authorization|cookie|set[-_]?cookie|api[-_]?key|x[-_]?api[-_]?key|auth[-_]?token|access[-_]?token|refresh[-_]?token|session[-_]?token|client[-_]?secret|secret[-_]?key|private[-_]?key|password|passwd|pwd|secret|token|credential|bearer|x[-_]?mock[-_]?key)/i

/**
 * Pure in-memory personal secret vault isolated strictly by envId.
 * NEVER writes to localStorage, sessionStorage, cookies, IndexedDB, or server DB.
 */
export class InMemorySecretVault {
  private store = new Map<string, Map<string, string>>()
  private listeners = new Set<() => void>()

  private emit(): void {
    for (const fn of this.listeners) fn()
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  set(envId: string, key: string, value: string): void {
    if (!envId || !key) return
    let bucket = this.store.get(envId)
    if (!bucket) {
      bucket = new Map<string, string>()
      this.store.set(envId, bucket)
    }
    if (value === '') {
      bucket.delete(key)
    } else {
      bucket.set(key, value)
    }
    this.emit()
  }

  get(envId: string, key: string): string {
    if (!envId || !key) return ''
    return this.store.get(envId)?.get(key) ?? ''
  }

  getAllForEnv(envId: string): Record<string, string> {
    const out: Record<string, string> = {}
    const bucket = this.store.get(envId)
    if (!bucket) return out
    for (const [k, v] of bucket.entries()) {
      out[k] = v
    }
    return out
  }

  clearEnv(envId: string): void {
    if (this.store.delete(envId)) {
      this.emit()
    }
  }

  clearAll(): void {
    this.store.clear()
    this.emit()
  }

  countForEnv(envId: string): number {
    return this.store.get(envId)?.size ?? 0
  }
}

export const personalSecretVault = new InMemorySecretVault()

/**
 * Resolves variables for a single environment using strict inheritance:
 * 1. Environment Public Defaults (lowest)
 * 2. Personal Local In-Memory Values for THIS envId ONLY (middle; never leaks from another env!)
 * 3. Ad-hoc per-run Overrides (highest)
 */
export function resolveEnvironmentVariables(
  env: EnvSchema | null | undefined,
  vault: InMemorySecretVault,
  adhocOverrides: Record<string, string> = {},
): Map<string, ResolvedVariable> {
  const result = new Map<string, ResolvedVariable>()
  if (!env) return result

  // Layer 1: Environment Public Schema
  for (const v of env.variables ?? []) {
    const key = v.key.trim()
    if (!key) continue
    const isSecret = Boolean(v.isSecret || SENSITIVE_KEY_RE.test(key))
    const pubVal = isSecret ? '' : v.publicValue ?? ''
    result.set(key, {
      key,
      value: pubVal,
      source: pubVal !== '' ? 'public' : 'missing',
      isSecret,
    })
  }

  // Layer 2: Personal in-memory values strictly scoped to env.id
  const personal = vault.getAllForEnv(env.id)
  for (const [key, val] of Object.entries(personal)) {
    if (!val) continue
    const prev = result.get(key)
    result.set(key, {
      key,
      value: val,
      source: 'personal',
      isSecret: prev?.isSecret ?? SENSITIVE_KEY_RE.test(key),
    })
  }

  // Layer 3: Ad-hoc single-run overrides
  for (const [key, val] of Object.entries(adhocOverrides)) {
    if (!key || val === undefined || val === '') continue
    const prev = result.get(key)
    result.set(key, {
      key,
      value: val,
      source: 'override',
      isSecret: prev?.isSecret ?? SENSITIVE_KEY_RE.test(key),
    })
  }

  return result
}

export function extractReferencedVars(input: string): string[] {
  const found = new Set<string>()
  const re = /\{\{([A-Za-z0-9_.-]+)\}\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(input)) !== null) {
    found.add(m[1])
  }
  return Array.from(found)
}

export function interpolateString(
  template: string,
  resolved: Map<string, ResolvedVariable>,
): string {
  return template.replace(/\{\{([A-Za-z0-9_.-]+)\}\}/g, (full, key: string) => {
    const entry = resolved.get(key)
    if (entry && entry.source !== 'missing') {
      return entry.value
    }
    return full
  })
}

export function buildOutboundHeaders(
  req: Pick<APIRequest, 'headers' | 'authType' | 'authConfig' | 'bodyType'>,
  resolved: Map<string, ResolvedVariable>,
  personalAuthSecret: string,
): KeyValue[] {
  const list: KeyValue[] = []
  let hasContentType = false

  for (const h of req.headers ?? []) {
    if (!h.enabled || !h.key.trim()) continue
    const key = h.key.trim()
    if (key.toLowerCase() === 'content-type') hasContentType = true
    list.push({
      key,
      value: interpolateString(h.value, resolved),
      enabled: true,
    })
  }

  if (!hasContentType && req.bodyType === 'json') {
    list.push({ key: 'Content-Type', value: 'application/json', enabled: true })
  } else if (!hasContentType && req.bodyType === 'form') {
    list.push({
      key: 'Content-Type',
      value: 'application/x-www-form-urlencoded',
      enabled: true,
    })
  }

  // Inject ephemeral in-memory auth secret according to authType declaration
  const secret = personalAuthSecret.trim()
  if (secret && req.authType && req.authType !== 'none') {
    const headerName = req.authConfig?.headerName || (req.authType === 'api_key' ? 'X-API-Key' : 'Authorization')
    const alreadyPresent = list.some(
      (item) => item.key.toLowerCase() === headerName.toLowerCase(),
    )
    if (!alreadyPresent) {
      let headerVal = secret
      if (req.authType === 'bearer') {
        const prefix = req.authConfig?.prefix || 'Bearer'
        headerVal = secret.toLowerCase().startsWith(`${prefix.toLowerCase()} `)
          ? secret
          : `${prefix} ${secret}`
      } else if (req.authType === 'basic') {
        headerVal = secret.toLowerCase().startsWith('basic ')
          ? secret
          : `Basic ${secret}`
      }
      list.push({ key: headerName, value: headerVal, enabled: true })
    }
  }

  return list
}

export function isSensitiveHeaderOrField(key: string): boolean {
  return SENSITIVE_KEY_RE.test(key.trim())
}

/**
 * Executes a browser-direct HTTP request using native fetch + AbortController.
 * - Never sends platform session cookies (credentials: 'omit')
 * - Never follows redirects silently (redirect: 'manual')
 * - Never retries automatically on cancel or failure
 * - Explains CORS failures explicitly without ever falling back to a proxy
 */
export async function executeBrowserDirect(
  params: {
    url: string
    method: string
    headers: KeyValue[]
    body?: string
    timeoutMs?: number
  },
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ExecutionResponse> {
  const method = params.method.toUpperCase()
  const timeoutMs = Math.min(Math.max(params.timeoutMs ?? 15000, 1000), 30000)

  const internalCtrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    internalCtrl.abort()
  }, timeoutMs)

  const onExternalAbort = () => internalCtrl.abort()
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer)
      return {
        statusCode: 0,
        statusText: 'Cancelled',
        durationMs: 0,
        sizeBytes: 0,
        truncated: false,
        isBinary: false,
        contentType: '',
        headers: [],
        body: '',
        mode: 'browser_direct',
        outcome: 'cancelled',
      }
    }
    signal.addEventListener('abort', onExternalAbort, { once: true })
  }

  const hdrs = new Headers()
  for (const h of params.headers) {
    if (h.enabled && h.key.trim()) {
      hdrs.append(h.key.trim(), h.value)
    }
  }

  const startedAt = Date.now()
  try {
    const resp = await fetchImpl(params.url, {
      method,
      headers: hdrs,
      body:
        method === 'GET' || method === 'HEAD' || !params.body
          ? undefined
          : params.body,
      credentials: 'omit',
      redirect: 'manual',
      mode: 'cors',
      signal: internalCtrl.signal,
    })
    const durationMs = Date.now() - startedAt

    if (resp.type === 'opaqueredirect' || (resp.status >= 300 && resp.status < 400)) {
      return {
        statusCode: resp.status || 302,
        statusText: 'Redirect Blocked',
        durationMs,
        sizeBytes: 0,
        truncated: false,
        isBinary: false,
        contentType: '',
        headers: [],
        body: '',
        mode: 'browser_direct',
        outcome: 'failed',
        errorMessage: 'Upstream returned a 3xx redirect; redirects are blocked for security.',
      }
    }

    const respHeaders: KeyValue[] = []
    resp.headers.forEach((value, key) => {
      respHeaders.push({ key, value, enabled: true })
    })

    const contentType = resp.headers.get('content-type') ?? ''
    const isBinary = isBinaryType(contentType)
    const buf = new Uint8Array(await resp.arrayBuffer())
    const truncated = buf.byteLength > MAX_PREVIEW_BYTES
    const slice = truncated ? buf.slice(0, MAX_PREVIEW_BYTES) : buf
    const bodyText = isBinary ? '' : new TextDecoder('utf-8', { fatal: false }).decode(slice)

    return {
      statusCode: resp.status,
      statusText: resp.statusText || `HTTP ${resp.status}`,
      durationMs,
      sizeBytes: buf.byteLength,
      truncated,
      isBinary,
      contentType,
      headers: respHeaders,
      body: bodyText,
      mode: 'browser_direct',
      outcome: 'success',
    }
  } catch (err) {
    const durationMs = Date.now() - startedAt
    const isAbort =
      (err instanceof DOMException && err.name === 'AbortError') ||
      (err instanceof Error && err.name === 'AbortError') ||
      internalCtrl.signal.aborted

    if (isAbort && !timedOut) {
      return {
        statusCode: 0,
        statusText: 'Cancelled',
        durationMs,
        sizeBytes: 0,
        truncated: false,
        isBinary: false,
        contentType: '',
        headers: [],
        body: '',
        mode: 'browser_direct',
        outcome: 'cancelled',
      }
    }

    if (timedOut) {
      return {
        statusCode: 0,
        statusText: 'Timeout',
        durationMs,
        sizeBytes: 0,
        truncated: false,
        isBinary: false,
        contentType: '',
        headers: [],
        body: '',
        mode: 'browser_direct',
        outcome: 'unknown',
        errorMessage: `Request timed out after ${timeoutMs} ms. Write operations are not retried automatically.`,
      }
    }

    // Browser fetch TypeError typically indicates CORS block or unreachable origin.
    const msg = err instanceof Error ? err.message : String(err)
    return {
      statusCode: 0,
      statusText: 'CORS / Network Error',
      durationMs,
      sizeBytes: 0,
      truncated: false,
      isBinary: false,
      contentType: '',
      headers: [],
      body: '',
      mode: 'browser_direct',
      outcome: 'failed',
      isCorsBlocked: true,
      errorMessage: `Browser direct request blocked (likely CORS or unreachable target): ${msg}`,
    }
  } finally {
    clearTimeout(timer)
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort)
    }
  }
}

function isBinaryType(ct: string): boolean {
  const lc = ct.toLowerCase()
  if (
    lc.includes('json') ||
    lc.includes('text/') ||
    lc.includes('xml') ||
    lc.includes('form-urlencoded')
  ) {
    return false
  }
  return (
    lc.includes('image/') ||
    lc.includes('audio/') ||
    lc.includes('video/') ||
    lc.includes('octet-stream') ||
    lc.includes('application/pdf') ||
    lc.includes('application/zip')
  )
}

export interface StructureDiffItem {
  path: string
  kind: 'missing' | 'added' | 'type_mismatch'
  expectedType?: string
  actualType?: string
}

function jsType(v: unknown): string {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  return typeof v
}

export function diffJsonStructure(
  expectedRaw: string,
  actualRaw: string,
): { valid: boolean; items: StructureDiffItem[]; error?: string } {
  try {
    const exp = JSON.parse(expectedRaw)
    const act = JSON.parse(actualRaw)
    const items: StructureDiffItem[] = []
    walkDiff('$', exp, act, items)
    return { valid: true, items }
  } catch (err) {
    return {
      valid: false,
      items: [],
      error: err instanceof Error ? err.message : 'Invalid JSON',
    }
  }
}

function walkDiff(
  path: string,
  exp: unknown,
  act: unknown,
  out: StructureDiffItem[],
): void {
  const et = jsType(exp)
  const at = jsType(act)
  if (et !== at) {
    out.push({ path, kind: 'type_mismatch', expectedType: et, actualType: at })
    return
  }
  if (et === 'object' && exp && act) {
    const em = exp as Record<string, unknown>
    const am = act as Record<string, unknown>
    for (const k of Object.keys(em)) {
      if (!(k in am)) {
        out.push({ path: `${path}.${k}`, kind: 'missing', expectedType: jsType(em[k]) })
      } else {
        walkDiff(`${path}.${k}`, em[k], am[k], out)
      }
    }
    for (const k of Object.keys(am)) {
      if (!(k in em)) {
        out.push({ path: `${path}.${k}`, kind: 'added', actualType: jsType(am[k]) })
      }
    }
  } else if (et === 'array' && Array.isArray(exp) && Array.isArray(act)) {
    if (exp.length > 0 && act.length > 0) {
      walkDiff(`${path}[0]`, exp[0], act[0], out)
    }
  }
}
