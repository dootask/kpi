import { fetchAppToken } from './host-bridge'

const API_BASE = '/apps/pdf-tools/api'

export interface UserProfile {
  userId: number
  nickname: string
  email: string
  avatar: string
  isSystemAdmin: boolean
  isAdmin: boolean
}

export interface MeResponse {
  user: UserProfile
  maxUploadMB: number
  counts: {
    presets: number
    history: number
    signatures?: number
  }
}

export interface SignaturePreset {
  id: string
  userId: number
  name: string
  kind: 'draw' | 'image'
  imageDataUrl: string
  createdAt: string
  updatedAt: string
}

export interface SignaturePresetInput {
  name: string
  kind: 'draw' | 'image'
  imageDataUrl: string
}

export type WatermarkLayout =
  | 'tile'
  | 'center'
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'

export interface WatermarkPreset {
  id: string
  scope: 'team' | 'personal'
  ownerUserId: number
  ownerName: string
  name: string
  kind: 'text' | 'image'
  textContent: string
  imageDataUrl: string
  fontSize: number
  color: string
  opacity: number
  rotation: number
  layout: WatermarkLayout
  scale: number
  tileGap: number
  createdAt: string
  updatedAt: string
}

export interface WatermarkPresetInput {
  scope: 'team' | 'personal'
  name: string
  kind: 'text' | 'image'
  textContent: string
  imageDataUrl: string
  fontSize: number
  color: string
  opacity: number
  rotation: number
  layout: WatermarkLayout
  scale: number
  tileGap: number
}

export interface OperationRecord {
  id: string
  userId: number
  operation: string
  executionMode: 'local' | 'server'
  fileName: string
  fileSize: number
  outputSize: number
  pageCount: number
  durationMs: number
  status: 'success' | 'failed'
  summary: string
  createdAt: string
}

export interface PageDimensionInfo {
  widthPt: number
  heightPt: number
  widthMm: number
  heightMm: number
  label: string
}

export interface InspectResult {
  fileName: string
  fileSize: number
  version: string
  pageCount: number
  encrypted: boolean
  linearized: boolean
  tagged: boolean
  watermarked: boolean
  hasForm: boolean
  hasSignatures: boolean
  hasBookmarks: boolean
  usingXRefStreams: boolean
  usingObjectStreams: boolean
  validStrict: boolean
  validRelaxed: boolean
  strictError?: string
  relaxedError?: string
  title: string
  author: string
  subject: string
  creator: string
  producer: string
  creationDate: string
  modificationDate: string
  keywords: string[]
  pageSizes: PageDimensionInfo[]
  durationMs: number
}

export interface ServerPdfBlobResult {
  blob: Blob
  fileName: string
  originalSize: number
  outputSize: number
  savedBytes: number
  savedPercent: number
  pageCount: number
  durationMs: number
}

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function authHeaders(): Promise<Headers> {
  const headers = new Headers()
  const token = await fetchAppToken()
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  return headers
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const data = (await res.json()) as { error?: string; message?: string }
    return new ApiError(
      res.status,
      data.error ?? 'error',
      data.message ?? `HTTP ${res.status}`,
    )
  } catch {
    return new ApiError(res.status, 'error', `HTTP ${res.status}`)
  }
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = await authHeaders()
  if (init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  })
  if (!res.ok) {
    throw await parseError(res)
  }
  return (await res.json()) as T
}

function parseFilenameFromDisposition(
  header: string | null,
  fallback: string,
): string {
  if (!header) return fallback
  const utf8 = header.match(/filename\*=UTF-8''([^;]+)/i)
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1])
    } catch {}
  }
  const plain = header.match(/filename="([^"]+)"/i)
  if (plain?.[1]) return plain[1]
  return fallback
}

async function requestPdfBinary(
  path: string,
  formData: FormData,
  fallbackName: string,
): Promise<ServerPdfBlobResult> {
  const headers = await authHeaders()
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers,
    body: formData,
  })
  if (!res.ok) {
    throw await parseError(res)
  }
  const blob = await res.blob()
  const originalSize = Number(res.headers.get('X-Original-Size') ?? 0)
  const outputSize =
    Number(res.headers.get('X-Output-Size') ?? res.headers.get('X-Optimized-Size') ?? blob.size)
  const savedBytes = Number(res.headers.get('X-Saved-Bytes') ?? 0)
  const savedPercent = Number(res.headers.get('X-Saved-Percent') ?? 0)
  const pageCount = Number(res.headers.get('X-Page-Count') ?? 0)
  const durationMs = Number(res.headers.get('X-Duration-Ms') ?? 0)
  const fileName = parseFilenameFromDisposition(
    res.headers.get('Content-Disposition'),
    fallbackName,
  )
  return {
    blob,
    fileName,
    originalSize,
    outputSize,
    savedBytes,
    savedPercent,
    pageCount,
    durationMs,
  }
}

export const api = {
  getMe(): Promise<MeResponse> {
    return requestJson<MeResponse>('/me')
  },
  listPresets(scope: 'all' | 'team' | 'personal' = 'all'): Promise<{
    items: WatermarkPreset[]
  }> {
    const q = scope === 'all' ? '' : `?scope=${encodeURIComponent(scope)}`
    return requestJson(`/presets${q}`)
  },
  createPreset(input: WatermarkPresetInput): Promise<WatermarkPreset> {
    return requestJson('/presets', {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },
  updatePreset(
    id: string,
    input: WatermarkPresetInput,
  ): Promise<WatermarkPreset> {
    return requestJson(`/presets/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    })
  },
  deletePreset(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/presets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },
  listSignatures(): Promise<{ items: SignaturePreset[] }> {
    return requestJson('/signatures')
  },
  createSignature(input: SignaturePresetInput): Promise<SignaturePreset> {
    return requestJson('/signatures', {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },
  deleteSignature(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/signatures/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },
  listHistory(limit = 50): Promise<{ items: OperationRecord[] }> {
    return requestJson(`/history?limit=${limit}`)
  },
  recordLocalOperation(input: {
    operation: string
    fileName: string
    fileSize: number
    outputSize: number
    pageCount: number
    durationMs: number
    status: 'success' | 'failed'
    summary?: string
  }): Promise<OperationRecord> {
    return requestJson('/history', {
      method: 'POST',
      body: JSON.stringify({ ...input, executionMode: 'local' }),
    })
  },
  deleteHistoryItem(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/history/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },
  clearHistory(): Promise<{ ok: boolean; deleted: number }> {
    return requestJson('/history', { method: 'DELETE' })
  },
  encryptPdf(
    file: File,
    opts: {
      userPassword: string
      ownerPassword?: string
      allowPrint: boolean
      allowCopy: boolean
      allowModify: boolean
      allowAnnotate: boolean
    },
  ): Promise<ServerPdfBlobResult> {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('userPassword', opts.userPassword)
    if (opts.ownerPassword) fd.append('ownerPassword', opts.ownerPassword)
    fd.append('allowPrint', String(opts.allowPrint))
    fd.append('allowCopy', String(opts.allowCopy))
    fd.append('allowModify', String(opts.allowModify))
    fd.append('allowAnnotate', String(opts.allowAnnotate))
    return requestPdfBinary('/pdf/encrypt', fd, 'encrypted.pdf')
  },
  decryptPdf(file: File, password: string): Promise<ServerPdfBlobResult> {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('password', password)
    return requestPdfBinary('/pdf/decrypt', fd, 'decrypted.pdf')
  },
  optimizePdf(file: File): Promise<ServerPdfBlobResult> {
    const fd = new FormData()
    fd.append('file', file)
    return requestPdfBinary('/pdf/optimize', fd, 'optimized.pdf')
  },
  inspectPdf(file: File, password?: string): Promise<InspectResult> {
    const fd = new FormData()
    fd.append('file', file)
    if (password) fd.append('password', password)
    return requestJson('/pdf/inspect', { method: 'POST', body: fd })
  },
  mergePdfServer(files: File[]): Promise<ServerPdfBlobResult> {
    const fd = new FormData()
    for (const f of files) {
      fd.append('files', f)
    }
    return requestPdfBinary('/pdf/merge', fd, 'merged.pdf')
  },
  splitPdfServer(file: File, pages: string): Promise<ServerPdfBlobResult> {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('pages', pages)
    return requestPdfBinary('/pdf/split', fd, 'extracted.pdf')
  },
}
