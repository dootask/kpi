import { getAuthToken } from '@/lib/dootask'
import type {
  Account,
  Adjustment,
  Allocation,
  AuditLog,
  BankLine,
  DashboardStats,
  ImportPreviewResult,
  LineSuggestion,
  MappingTemplate,
  MeResponse,
  OpenItem,
  PeriodVariance,
  Rule,
  StatementRun,
} from '@/lib/types'

const API_BASE = '/apps/reconcile/api'

export class ApiError extends Error {
  status: number
  code: string
  details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export function currencyMinorUnit(currency: string): number {
  const c = (currency || 'CNY').toUpperCase()
  return c === 'JPY' || c === 'KRW' ? 0 : 2
}

export function formatMoney(cents: number, currency = 'CNY', showSign = false): string {
  const minor = currencyMinorUnit(currency)
  const neg = cents < 0
  const abs = Math.abs(Math.round(cents))
  const scale = Math.pow(10, minor)
  const whole = Math.floor(abs / scale)
  const frac = abs % scale
  const wholeFormatted = whole.toLocaleString('en-US')
  const numStr =
    minor === 0
      ? wholeFormatted
      : `${wholeFormatted}.${String(frac).padStart(minor, '0')}`
  const sign = neg ? '-' : showSign && cents > 0 ? '+' : ''
  const sym =
    currency === 'CNY'
      ? '¥'
      : currency === 'USD'
        ? '$'
        : currency === 'EUR'
          ? '€'
          : currency === 'HKD'
            ? 'HK$'
            : `${currency} `
  return `${sign}${sym}${numStr}`
}

export function parseMoneyToCents(raw: string, currency = 'CNY'): number | null {
  const cleaned = raw.trim().replace(/[,¥$€\s]/g, '')
  if (!cleaned) return null
  const num = Number(cleaned)
  if (!Number.isFinite(num)) return null
  const minor = currencyMinorUnit(currency)
  return Math.round(num * Math.pow(10, minor))
}

async function request<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {},
): Promise<T> {
  const token = await getAuthToken()
  const headers = new Headers(options.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey)
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  })
  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      parsed = {}
    }
  }
  if (!res.ok) {
    const errObj = parsed.error as Record<string, unknown> | undefined
    throw new ApiError(
      res.status,
      String(errObj?.code || 'HTTP_ERROR'),
      String(errObj?.message || res.statusText || 'Request failed'),
      errObj?.details,
    )
  }
  return parsed as T
}

export async function downloadWithAuth(path: string, fallbackName: string): Promise<void> {
  const token = await getAuthToken()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${API_BASE}${path}`, { headers })
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fallbackName
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const api = {
  getMe: () => request<MeResponse>('/me'),
  getDashboard: (params?: { account_id?: string; period_key?: string }) => {
    const sp = new URLSearchParams()
    if (params?.account_id) sp.set('account_id', params.account_id)
    if (params?.period_key) sp.set('period_key', params.period_key)
    const qs = sp.toString()
    return request<DashboardStats>(`/dashboard${qs ? `?${qs}` : ''}`)
  },
  listAccounts: () => request<{ accounts: Account[] }>('/accounts'),
  createAccount: (body: {
    entity_name: string
    name: string
    bank_name: string
    account_no: string
    account_type: string
    currency: string
    opening_balance_cents: number
  }) =>
    request<{ account: Account }>('/accounts', {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey: crypto.randomUUID(),
    }),
  updateAccount: (id: string, body: Record<string, unknown>) =>
    request<{ account: Account }>(`/accounts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  listTemplates: () => request<{ templates: MappingTemplate[] }>('/templates'),
  createTemplate: (body: Partial<MappingTemplate>) =>
    request<{ template: MappingTemplate }>('/templates', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listRules: () => request<{ rules: Rule[] }>('/rules'),
  createRule: (body: Partial<Rule>) =>
    request<{ rule: Rule }>('/rules', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateRule: (id: string, body: Partial<Rule>) =>
    request<{ rule: Rule }>(`/rules/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteRule: (id: string) =>
    request<{ deleted: boolean }>(`/rules/${id}`, { method: 'DELETE' }),
  testRules: (body: { counterparty: string; memo: string; bank_tx_no: string }) =>
    request<{
      normalized_counterparty: string
      normalized_memo: string
      extracted_ref: string
      matched_rules: Array<{ rule_id: string; rule_name: string; rule_type: string; target_value: string }>
    }>('/rules/test', { method: 'POST', body: JSON.stringify(body) }),

  listImportRuns: (accountId?: string) =>
    request<{ runs: StatementRun[] }>(`/imports/runs${accountId ? `?account_id=${encodeURIComponent(accountId)}` : ''}`),
  previewImport: (formData: FormData) =>
    request<ImportPreviewResult>('/imports/preview', { method: 'POST', body: formData }),
  commitImport: (formData: FormData) =>
    request<{
      run?: StatementRun
      duplicate_file: boolean
      inserted_rows: number
      skipped_rows: number
      error_rows: number
      suspected_dup_rows: number
      balance_check_ok: boolean
      balance_diff_cents: number
    }>('/imports/commit', {
      method: 'POST',
      body: formData,
      idempotencyKey: crypto.randomUUID(),
    }),

  listBankLines: (params?: {
    account_id?: string
    period_key?: string
    status?: string
    direction?: string
    search?: string
  }) => {
    const sp = new URLSearchParams()
    if (params?.account_id) sp.set('account_id', params.account_id)
    if (params?.period_key) sp.set('period_key', params.period_key)
    if (params?.status) sp.set('status', params.status)
    if (params?.direction) sp.set('direction', params.direction)
    if (params?.search) sp.set('search', params.search)
    const qs = sp.toString()
    return request<{ lines: BankLine[]; total: number }>(`/bank-lines${qs ? `?${qs}` : ''}`)
  },
  getBankLine: (id: string) =>
    request<{ line: BankLine; allocations: Allocation[]; adjustments: Adjustment[] }>(`/bank-lines/${id}`),
  assignBankLine: (
    id: string,
    body: { assignee_id: number; assignee_name: string; assignee_avatar: string; claim_due_date?: string; note?: string },
  ) => request<{ line: BankLine }>(`/bank-lines/${id}/assign`, { method: 'POST', body: JSON.stringify(body) }),
  claimBankLine: (id: string, body: { business_ref: string; claim_note: string }) =>
    request<{ line: BankLine }>(`/bank-lines/${id}/claim`, { method: 'POST', body: JSON.stringify(body) }),
  carryOverBankLine: (id: string, body: { target_period_key: string; reason: string }) =>
    request<{ line: BankLine }>(`/bank-lines/${id}/carry-over`, { method: 'POST', body: JSON.stringify(body) }),
  linkBankLineTask: (id: string, taskId: number) =>
    request<{ task_id: number }>(`/bank-lines/${id}/task-link`, {
      method: 'POST',
      body: JSON.stringify({ task_id: taskId }),
    }),

  listOpenItems: (params?: { status?: string; currency?: string; direction?: string; search?: string }) => {
    const sp = new URLSearchParams()
    if (params?.status) sp.set('status', params.status)
    if (params?.currency) sp.set('currency', params.currency)
    if (params?.direction) sp.set('direction', params.direction)
    if (params?.search) sp.set('search', params.search)
    const qs = sp.toString()
    return request<{ items: OpenItem[]; total: number }>(`/open-items${qs ? `?${qs}` : ''}`)
  },
  createOpenItem: (body: {
    entity_name: string
    item_type: string
    doc_no: string
    order_no: string
    counterparty: string
    tx_date: string
    due_date: string
    direction: string
    amount_cents: number
    currency: string
    memo: string
  }) =>
    request<{ item: OpenItem }>('/open-items', {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey: crypto.randomUUID(),
    }),

  suggestMatches: (params?: { bank_line_id?: string; account_id?: string; period_key?: string }) => {
    const sp = new URLSearchParams()
    if (params?.bank_line_id) sp.set('bank_line_id', params.bank_line_id)
    if (params?.account_id) sp.set('account_id', params.account_id)
    if (params?.period_key) sp.set('period_key', params.period_key)
    const qs = sp.toString()
    return request<{ suggestions: LineSuggestion[]; auto_confirmable_cnt: number }>(
      `/matches/suggest${qs ? `?${qs}` : ''}`,
    )
  },

  listAllocations: (params?: { bank_line_id?: string; period_key?: string }) => {
    const sp = new URLSearchParams()
    if (params?.bank_line_id) sp.set('bank_line_id', params.bank_line_id)
    if (params?.period_key) sp.set('period_key', params.period_key)
    const qs = sp.toString()
    return request<{ allocations: Allocation[]; adjustments: Adjustment[] }>(
      `/allocations${qs ? `?${qs}` : ''}`,
    )
  },
  createAllocation: (body: {
    bank_line_id: string
    expected_version?: number
    items: Array<{ open_item_id: string; amount_cents: number }>
    adjustments?: Array<{ category: string; signed_amount_cents: number; reason: string }>
    note?: string
  }) =>
    request<{ bank_line: BankLine; allocations: Allocation[]; adjustments: Adjustment[] }>('/allocations', {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey: crypto.randomUUID(),
    }),
  batchConfirm: (body: { account_id?: string; period_key?: string; bank_line_ids?: string[] }) =>
    request<{
      confirmed_count: number
      skipped_count: number
      failed_count: number
      skipped: Array<{ bank_line_id: string; reason: string }>
    }>('/allocations/batch-confirm', {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey: crypto.randomUUID(),
    }),
  pairInternalTransfer: (body: { source_line_id: string; target_line_id: string; note?: string }) =>
    request<{ paired: boolean }>('/allocations/internal-transfer', {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey: crypto.randomUUID(),
    }),
  reverseAllocation: (id: string, reason: string) =>
    request<{ reversed: boolean; reversal_id: string }>(`/allocations/${id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
      idempotencyKey: crypto.randomUUID(),
    }),
  createAdjustment: (body: {
    bank_line_id: string
    category: string
    signed_amount_cents: number
    reason: string
  }) =>
    request<{ bank_line: BankLine }>('/adjustments', {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey: crypto.randomUUID(),
    }),
  reverseAdjustment: (id: string, reason: string) =>
    request<{ reversed: boolean }>(`/adjustments/${id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
      idempotencyKey: crypto.randomUUID(),
    }),

  listPeriods: (accountId?: string) =>
    request<{ periods: PeriodVariance[] }>(
      `/periods${accountId && accountId !== 'all' ? `?account_id=${encodeURIComponent(accountId)}` : ''}`,
    ),
  createPeriod: (body: {
    account_id: string
    period_key: string
    opening_balance_cents?: number
    statement_closing_cents: number
    book_closing_cents: number
    book_in_transit_cents?: number
    variance_note?: string
  }) => request<PeriodVariance>('/periods', { method: 'POST', body: JSON.stringify(body) }),
  updatePeriod: (id: string, body: Record<string, unknown>) =>
    request<PeriodVariance>(`/periods/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  closePeriod: (id: string, varianceNote: string) =>
    request<PeriodVariance>(`/periods/${id}/close`, {
      method: 'POST',
      body: JSON.stringify({ variance_note: varianceNote }),
      idempotencyKey: crypto.randomUUID(),
    }),
  reopenPeriod: (id: string, body: { reason: string; mode: 'reopen' | 'next_period_reversal' }) =>
    request<PeriodVariance>(`/periods/${id}/reopen`, {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey: crypto.randomUUID(),
    }),

  listAuditLogs: (limit = 40) => request<{ logs: AuditLog[] }>(`/audit-logs?limit=${limit}`),
}
