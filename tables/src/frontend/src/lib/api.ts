import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  ApiEnvelope,
  CellValue,
  DooTaskDialog,
  Field,
  FieldConfig,
  FieldType,
  FormatRule,
  PingData,
  PublicTablePayload,
  ShareConfig,
  TableDetail,
  TableRecord,
  TableSummary,
  TemplateInfo,
  ViewConfig,
  Workbook,
} from '@/lib/types'

const BASE_PATH = '/apps/tables/api'

export class ApiError extends Error {
  code: string
  status: number
  conflictRecord?: TableRecord
  tableName?: string

  constructor(
    message: string,
    code = 'API_ERROR',
    status = 500,
    conflictRecord?: TableRecord,
    tableName?: string,
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.conflictRecord = conflictRecord
    this.tableName = tableName
  }
}

async function request<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
  } = {},
  isRetry = false,
): Promise<T> {
  const token = await getAppTokenSafe(isRetry)
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(`${BASE_PATH}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && !isRetry && token) {
    invalidateAppTokenCache()
    return request<T>(path, options, true)
  }

  let payload: ApiEnvelope<T> | null = null
  try {
    payload = (await res.json()) as ApiEnvelope<T>
  } catch {
    if (!res.ok) {
      throw new ApiError(`HTTP ${res.status}`, 'HTTP_ERROR', res.status)
    }
    throw new ApiError('Invalid server response', 'PARSE_ERROR', res.status)
  }

  if (!res.ok || !payload.ok) {
    const err = payload.error
    throw new ApiError(
      err?.message || `Request failed (${res.status})`,
      err?.code || 'API_ERROR',
      res.status,
      err?.record,
      err?.table_name,
    )
  }

  return payload.data as T
}

// System & Auth
export function fetchPing(): Promise<PingData> {
  return request<PingData>('/ping')
}

export function fetchSseToken(): Promise<{ token: string }> {
  return request<{ token: string }>('/sse-token', { method: 'POST' })
}

// Templates & Workbooks
export function fetchTemplates(): Promise<TemplateInfo[]> {
  return request<TemplateInfo[]>('/templates')
}

export function fetchWorkbooks(): Promise<Workbook[]> {
  return request<Workbook[]>('/workbooks')
}

export function createWorkbookApi(body: {
  name: string
  description?: string
  icon?: string
  template_id?: string
}): Promise<Workbook> {
  return request<Workbook>('/workbooks', { method: 'POST', body })
}

export function updateWorkbookApi(
  id: string,
  body: { name?: string; description?: string; icon?: string },
): Promise<Workbook> {
  return request<Workbook>(`/workbooks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteWorkbookApi(id: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(
    `/workbooks/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
}

// Tables
export function createTableApi(
  workbookId: string,
  body: {
    name: string
    template_id?: string
    fields?: Array<{
      name: string
      type: FieldType
      config?: FieldConfig
      width?: number
    }>
    records?: Array<{ cells: Record<string, CellValue> }>
  },
): Promise<TableSummary | TableDetail> {
  return request<TableSummary | TableDetail>(
    `/workbooks/${encodeURIComponent(workbookId)}/tables`,
    { method: 'POST', body },
  )
}

export function fetchTableDetail(tableId: string): Promise<TableDetail> {
  return request<TableDetail>(`/tables/${encodeURIComponent(tableId)}`)
}

export function updateTableApi(
  tableId: string,
  body: { name?: string; views?: ViewConfig[]; format_rules?: FormatRule[] },
): Promise<{ id: string; name: string }> {
  return request<{ id: string; name: string }>(
    `/tables/${encodeURIComponent(tableId)}`,
    { method: 'PATCH', body },
  )
}

export function deleteTableApi(tableId: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(
    `/tables/${encodeURIComponent(tableId)}`,
    { method: 'DELETE' },
  )
}

// Fields
export function createFieldApi(
  tableId: string,
  body: {
    name: string
    type: FieldType
    config?: FieldConfig
    width?: number
  },
): Promise<Field> {
  return request<Field>(`/tables/${encodeURIComponent(tableId)}/fields`, {
    method: 'POST',
    body,
  })
}

export function updateFieldApi(
  fieldId: string,
  body: {
    name?: string
    type?: FieldType
    config?: FieldConfig
    width?: number
    sort_order?: number
  },
): Promise<Field> {
  return request<Field>(`/fields/${encodeURIComponent(fieldId)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteFieldApi(fieldId: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(
    `/fields/${encodeURIComponent(fieldId)}`,
    { method: 'DELETE' },
  )
}

export function reorderFieldsApi(
  tableId: string,
  fieldIds: string[],
): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(
    `/tables/${encodeURIComponent(tableId)}/fields/reorder`,
    { method: 'POST', body: { field_ids: fieldIds } },
  )
}

// Records
export function createRecordApi(
  tableId: string,
  cells: Record<string, CellValue> = {},
): Promise<TableRecord> {
  return request<TableRecord>(
    `/tables/${encodeURIComponent(tableId)}/records`,
    { method: 'POST', body: { cells } },
  )
}

export function batchCreateRecordsApi(
  tableId: string,
  rows: Array<{ cells: Record<string, CellValue> }>,
): Promise<{ created: number }> {
  return request<{ created: number }>(
    `/tables/${encodeURIComponent(tableId)}/records/batch`,
    { method: 'POST', body: { rows } },
  )
}

export function updateRecordApi(
  recordId: string,
  cells: Record<string, CellValue>,
  version?: number,
): Promise<TableRecord> {
  return request<TableRecord>(`/records/${encodeURIComponent(recordId)}`, {
    method: 'PATCH',
    body: version !== undefined ? { cells, version } : { cells },
  })
}

export function deleteRecordApi(
  recordId: string,
): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(
    `/records/${encodeURIComponent(recordId)}`,
    { method: 'DELETE' },
  )
}

export function batchDeleteRecordsApi(
  tableId: string,
  ids: string[],
): Promise<{ deleted: number }> {
  return request<{ deleted: number }>(
    `/tables/${encodeURIComponent(tableId)}/records/batch-delete`,
    { method: 'POST', body: { ids } },
  )
}

// Export short-link relay
export function uploadExportApi(body: {
  filename: string
  content_base64: string
  mime: string
}): Promise<{ token: string; download_path: string }> {
  return request<{ token: string; download_path: string }>('/exports', {
    method: 'POST',
    body,
  })
}

// DooTask Dialogs & Share
export async function fetchDooTaskDialogs(): Promise<DooTaskDialog[]> {
  const raw = await request<unknown>('/dootask/dialogs?pagesize=100')
  if (Array.isArray(raw)) return raw as DooTaskDialog[]
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    if (Array.isArray(obj.data)) return obj.data as DooTaskDialog[]
    if (Array.isArray(obj.items)) return obj.items as DooTaskDialog[]
  }
  return []
}

export function shareTableToDialogApi(
  tableId: string,
  body: { dialog_id: number; title?: string; summary: string },
): Promise<{ sent: boolean }> {
  return request<{ sent: boolean }>(
    `/tables/${encodeURIComponent(tableId)}/share-dialog`,
    { method: 'POST', body },
  )
}

// Public Read-Only Share Management (Auth required)
export function fetchTableShareApi(tableId: string): Promise<ShareConfig> {
  return request<ShareConfig>(`/tables/${encodeURIComponent(tableId)}/share`)
}

export function updateTableShareApi(
  tableId: string,
  body: {
    enabled: boolean
    password?: string
    clear_password?: boolean
    expires_at?: string
    view_id?: string | null
    allow_export?: boolean
  },
): Promise<ShareConfig> {
  return request<ShareConfig>(`/tables/${encodeURIComponent(tableId)}/share`, {
    method: 'PUT',
    body,
  })
}

export function rotateTableShareApi(tableId: string): Promise<ShareConfig> {
  return request<ShareConfig>(
    `/tables/${encodeURIComponent(tableId)}/share/rotate`,
    { method: 'POST' },
  )
}

// Unauthenticated Public Table Fetch (never triggers host handshake)
export async function fetchPublicTableApi(
  token: string,
  password?: string,
): Promise<PublicTablePayload> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (password) {
    headers['X-Share-Password'] = password
  }
  const res = await fetch(
    `${BASE_PATH}/public/tables/${encodeURIComponent(token)}`,
    {
      method: 'GET',
      headers,
    },
  )
  let payload: ApiEnvelope<PublicTablePayload> | null = null
  try {
    payload = (await res.json()) as ApiEnvelope<PublicTablePayload>
  } catch {
    if (!res.ok) {
      throw new ApiError(`HTTP ${res.status}`, 'HTTP_ERROR', res.status)
    }
    throw new ApiError('Invalid server response', 'PARSE_ERROR', res.status)
  }

  if (!res.ok || !payload.ok) {
    const err = payload.error
    throw new ApiError(
      err?.message || `Request failed (${res.status})`,
      err?.code || 'API_ERROR',
      res.status,
      err?.record,
      err?.table_name,
    )
  }

  return payload.data as PublicTablePayload
}

// Real-time SSE connection with automatic reconnect
export interface TableSseCallbacks {
  onStatus?: (connected: boolean) => void
  onRecordCreated?: (record: TableRecord) => void
  onRecordUpdated?: (record: TableRecord) => void
  onRecordDeleted?: (payload: { id: string } | { ids: string[] }) => void
  onSchemaUpdated?: () => void
}

export function connectTableEvents(
  tableId: string,
  callbacks: TableSseCallbacks,
): () => void {
  let closed = false
  let es: EventSource | null = null
  let retryTimer: number | null = null
  let retryDelay = 1500

  async function open() {
    if (closed) return
    try {
      const { token } = await fetchSseToken()
      if (closed) return
      const url = `${BASE_PATH}/tables/${encodeURIComponent(tableId)}/events?token=${encodeURIComponent(token)}`
      es = new EventSource(url)

      es.addEventListener('connected', () => {
        retryDelay = 1500
        callbacks.onStatus?.(true)
      })

      es.onopen = () => {
        retryDelay = 1500
        callbacks.onStatus?.(true)
      }

      es.addEventListener('record.created', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as TableRecord
          if (data?.id) callbacks.onRecordCreated?.(data)
        } catch {
          // ignore malformed payload
        }
      })

      es.addEventListener('record.updated', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as TableRecord
          if (data?.id) callbacks.onRecordUpdated?.(data)
        } catch {
          // ignore
        }
      })

      es.addEventListener('record.deleted', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as
            | { id: string }
            | { ids: string[] }
          callbacks.onRecordDeleted?.(data)
        } catch {
          // ignore
        }
      })

      es.addEventListener('schema.updated', () => {
        callbacks.onSchemaUpdated?.()
      })

      es.onerror = () => {
        callbacks.onStatus?.(false)
        es?.close()
        es = null
        if (!closed) {
          retryTimer = window.setTimeout(() => {
            retryDelay = Math.min(retryDelay * 1.6, 15000)
            void open()
          }, retryDelay)
        }
      }
    } catch {
      callbacks.onStatus?.(false)
      if (!closed) {
        retryTimer = window.setTimeout(() => {
          retryDelay = Math.min(retryDelay * 1.6, 15000)
          void open()
        }, retryDelay)
      }
    }
  }

  void open()

  return () => {
    closed = true
    callbacks.onStatus?.(false)
    if (retryTimer !== null) window.clearTimeout(retryTimer)
    es?.close()
    es = null
  }
}
