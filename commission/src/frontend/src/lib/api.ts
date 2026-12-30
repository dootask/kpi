import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AnalyticsData,
  AppealRecord,
  AuditLog,
  AuthUser,
  CommissionPlan,
  DashboardData,
  DepartmentLite,
  EarningEntry,
  ReceiptRecord,
  SalesLine,
  SettlementStatement,
  SimulationResult,
} from '@/lib/types'

const BASE_API = '/apps/commission/api'

async function apiFetch<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    isFormData?: boolean
  },
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }
  let bodyPayload: BodyInit | undefined
  if (options?.body !== undefined) {
    if (options.isFormData && options.body instanceof FormData) {
      bodyPayload = options.body
    } else {
      headers['Content-Type'] = 'application/json'
      bodyPayload = JSON.stringify(options.body)
    }
  }
  const res = await fetch(`${BASE_API}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: bodyPayload,
  })
  if (res.status === 401) {
    invalidateAppTokenCache()
  }
  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = { message: text }
  }
  if (!res.ok) {
    const msg =
      (parsed.message as string) ||
      (parsed.error as string) ||
      `HTTP ${res.status}`
    throw new Error(msg)
  }
  return parsed as T
}

export const api = {
  getMe: () =>
    apiFetch<{
      user: AuthUser
      version: string
      pendingBadgeCount: number
      defaultPeriod: string
    }>('/me'),

  getDashboard: (period: string) =>
    apiFetch<DashboardData>(`/dashboard?period=${encodeURIComponent(period)}`),

  getDepartments: () =>
    apiFetch<{ departments: Array<DepartmentLite> }>('/departments'),

  getMyEarnings: (period: string, stage = '', entryKind = '') => {
    const qs = new URLSearchParams({ period })
    if (stage && stage !== 'all') qs.set('stage', stage)
    if (entryKind && entryKind !== 'all') qs.set('entryKind', entryKind)
    return apiFetch<{
      period: string
      userId: number
      statement: SettlementStatement | null
      entries: Array<EarningEntry>
      appeals: Array<AppealRecord>
    }>(`/my/earnings?${qs.toString()}`)
  },

  explainEarning: (id: string) =>
    apiFetch<{
      entry: EarningEntry
      planSnapshot: Record<string, unknown> | null
      salesLine: SalesLine | null
    }>(`/earnings/${encodeURIComponent(id)}/explain`),

  listPlans: () => apiFetch<{ plans: Array<CommissionPlan> }>('/plans'),

  createPlan: (payload: Record<string, unknown>) =>
    apiFetch<{ plan: CommissionPlan }>('/plans', {
      method: 'POST',
      body: payload,
    }),

  updatePlan: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ plan: CommissionPlan }>(`/plans/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),

  clonePlan: (id: string) =>
    apiFetch<{ plan: CommissionPlan }>(
      `/plans/${encodeURIComponent(id)}/clone`,
      { method: 'POST' },
    ),

  simulatePlan: (period: string, planAId: string, planBId: string) =>
    apiFetch<SimulationResult>('/plans/simulate', {
      method: 'POST',
      body: { period, planAId, planBId },
    }),

  listSales: (params?: {
    period?: string
    status?: string
    category?: string
    keyword?: string
  }) => {
    const qs = new URLSearchParams()
    if (params?.period) qs.set('period', params.period)
    if (params?.status) qs.set('status', params.status)
    if (params?.category) qs.set('category', params.category)
    if (params?.keyword) qs.set('keyword', params.keyword)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return apiFetch<{ lines: Array<SalesLine>; exceptionCount: number }>(
      `/sales${suffix}`,
    )
  },

  createSalesLine: (payload: Record<string, unknown>) =>
    apiFetch<{ line: SalesLine }>('/sales', {
      method: 'POST',
      body: payload,
    }),

  updateSplits: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ line: SalesLine }>(`/sales/${encodeURIComponent(id)}/splits`, {
      method: 'PUT',
      body: payload,
    }),

  addReceiptOrRefund: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ receipt: ReceiptRecord }>(
      `/sales/${encodeURIComponent(id)}/receipts`,
      {
        method: 'POST',
        body: payload,
      },
    ),

  importCsv: (payload: {
    importType: 'orders' | 'receipts'
    csvText: string
    dryRun: boolean
    period: string
  }) =>
    apiFetch<{
      dryRun: boolean
      importType: string
      totalRows: number
      inserted: number
      skippedDuplicate: number
      exceptions: number
      errorCount: number
      errors: Array<{ row: number; sourceNo?: string; error: string }>
      preview: Array<Record<string, unknown>>
    }>('/sales/import-csv', {
      method: 'POST',
      body: payload,
    }),

  runCalculation: (period: string) =>
    apiFetch<{ period: string; statements: Array<SettlementStatement> }>(
      '/calculations/run',
      { method: 'POST', body: { period } },
    ),

  listStatements: (period = '', status = '') => {
    const qs = new URLSearchParams()
    if (period) qs.set('period', period)
    if (status && status !== 'all') qs.set('status', status)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return apiFetch<{ statements: Array<SettlementStatement> }>(
      `/statements${suffix}`,
    )
  },

  confirmStatement: (id: string) =>
    apiFetch<{ statement: SettlementStatement }>(
      `/statements/${encodeURIComponent(id)}/confirm`,
      { method: 'POST' },
    ),

  approveStatement: (id: string) =>
    apiFetch<{ statement: SettlementStatement }>(
      `/statements/${encodeURIComponent(id)}/approve`,
      { method: 'POST' },
    ),

  lockStatement: (id: string) =>
    apiFetch<{ statement: SettlementStatement }>(
      `/statements/${encodeURIComponent(id)}/lock`,
      { method: 'POST' },
    ),

  recordPayout: (id: string, payoutRef: string) =>
    apiFetch<{ statement: SettlementStatement }>(
      `/statements/${encodeURIComponent(id)}/payout`,
      { method: 'POST', body: { payoutRef } },
    ),

  exportPayrollCsv: (
    period: string,
    columns: Array<string>,
    markExported: boolean,
  ) =>
    apiFetch<{ filename: string; downloadUrl: string; csv: string }>(
      '/statements/export-csv',
      {
        method: 'POST',
        body: { period, columns, markExported },
      },
    ),

  listAppeals: (period = '', status = '') => {
    const qs = new URLSearchParams()
    if (period) qs.set('period', period)
    if (status && status !== 'all') qs.set('status', status)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return apiFetch<{ appeals: Array<AppealRecord> }>(`/appeals${suffix}`)
  },

  createAppeal: (payload: Record<string, unknown>) =>
    apiFetch<{ appeal: AppealRecord }>('/appeals', {
      method: 'POST',
      body: payload,
    }),

  resolveAppeal: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ appeal: AppealRecord }>(
      `/appeals/${encodeURIComponent(id)}/resolve`,
      { method: 'POST', body: payload },
    ),

  markAppealTaskLinked: (id: string, taskId: number, taskTitle: string) =>
    apiFetch<{ appeal: AppealRecord }>(
      `/appeals/${encodeURIComponent(id)}/task-linked`,
      { method: 'POST', body: { taskId, taskTitle } },
    ),

  getAnalytics: (period: string) =>
    apiFetch<AnalyticsData>(`/analytics?period=${encodeURIComponent(period)}`),

  listAuditLogs: () => apiFetch<{ logs: Array<AuditLog> }>('/audit-logs'),

  uploadEvidence: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return apiFetch<{
      file: { id: string; filename: string; url: string }
    }>('/uploads', { method: 'POST', body: fd, isFormData: true })
  },
}
