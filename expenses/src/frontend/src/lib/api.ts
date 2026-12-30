import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AdvanceLoan,
  ApproverStep,
  BankAccount,
  BudgetPeriodType,
  BudgetPool,
  BudgetScopeType,
  DashboardKpi,
  DooTaskProjectLite,
  ExpenseCategory,
  ExpenseClaim,
  ExpensePolicy,
  InvoiceType,
  MeResponse,
  PayoutBatch,
  PolicyLimitType,
  UploadedFileRecord,
} from '@/lib/types'

const API_BASE = '/apps/expenses/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message)
    this.status = status
    this.code = code
  }
}

async function requestJson<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    token?: string | null
    isFormData?: boolean
  },
): Promise<T> {
  const token =
    options?.token !== undefined ? options.token : await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  let fetchBody: BodyInit | undefined
  if (options?.body !== undefined) {
    if (options.isFormData && options.body instanceof FormData) {
      fetchBody = options.body
    } else {
      headers['Content-Type'] = 'application/json'
      fetchBody = JSON.stringify(options.body)
    }
  }

  const resp = await fetch(`${API_BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: fetchBody,
  })
  if (resp.status === 401) {
    invalidateAppTokenCache()
  }
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) {
    throw new ApiError(
      data.message || data.error || `HTTP ${resp.status}`,
      resp.status,
      data.code || 'API_ERROR',
    )
  }
  return data as T
}

export async function fetchMe(opts?: { token?: string | null }): Promise<MeResponse> {
  return requestJson<MeResponse>('/me', { token: opts?.token })
}

export async function fetchClaims(
  params?: {
    status?: string
    scope?: string
    budgetId?: string
    category?: string
    overLimit?: boolean
    keyword?: string
  },
  opts?: { token?: string | null },
): Promise<{ items: Array<ExpenseClaim>; kpi: DashboardKpi }> {
  const q = new URLSearchParams()
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.scope && params.scope !== 'all') q.set('scope', params.scope)
  if (params?.budgetId) q.set('budgetId', params.budgetId)
  if (params?.category && params.category !== 'all') q.set('category', params.category)
  if (params?.overLimit) q.set('overLimit', '1')
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return requestJson(`/claims${qs ? `?${qs}` : ''}`, { token: opts?.token })
}

export async function fetchClaimDetail(id: string): Promise<{ claim: ExpenseClaim }> {
  return requestJson(`/claims/${encodeURIComponent(id)}`)
}

export interface SaveClaimPayload {
  title: string
  department: string
  budgetId: string | null
  projectId?: number | null
  projectName?: string
  currency?: string
  loanId: string | null
  loanOffsetAmount: number
  overLimitReason: string
  bankAccountName: string
  bankName: string
  bankAccountNo: string
  approvers: Array<ApproverStep>
  remark: string
  attachmentIds: Array<string>
  submitNow: boolean
  items: Array<{
    category: ExpenseCategory
    expenseDate: string
    description: string
    amount: number
    invoiceType: InvoiceType
    taxRate: number
    invoiceNo: string
  }>
}

export async function createClaimApi(
  payload: SaveClaimPayload,
): Promise<{ claim: ExpenseClaim }> {
  return requestJson('/claims', { method: 'POST', body: payload })
}

export async function updateClaimApi(
  id: string,
  payload: SaveClaimPayload,
): Promise<{ claim: ExpenseClaim }> {
  return requestJson(`/claims/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
}

export async function deleteClaimApi(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/claims/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function submitClaimApi(id: string): Promise<{ claim: ExpenseClaim }> {
  return requestJson(`/claims/${encodeURIComponent(id)}/submit`, {
    method: 'POST',
    body: {},
  })
}

export async function approveClaimApi(
  id: string,
  comment = '',
): Promise<{ claim: ExpenseClaim }> {
  return requestJson(`/claims/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: { comment },
  })
}

export async function rejectClaimApi(
  id: string,
  reason: string,
): Promise<{ claim: ExpenseClaim }> {
  return requestJson(`/claims/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    body: { reason },
  })
}

export async function transferClaimApi(
  id: string,
  target: { targetUserid: number; targetName: string; targetAvatar?: string; comment?: string },
): Promise<{ claim: ExpenseClaim }> {
  return requestJson(`/claims/${encodeURIComponent(id)}/transfer`, {
    method: 'POST',
    body: target,
  })
}

// Loans
export async function fetchLoans(params?: {
  status?: string
  offsettable?: boolean
}): Promise<{ items: Array<AdvanceLoan> }> {
  const q = new URLSearchParams()
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.offsettable) q.set('offsettable', '1')
  const qs = q.toString()
  return requestJson(`/loans${qs ? `?${qs}` : ''}`)
}

export async function createLoanApi(payload: {
  title: string
  department: string
  budgetId: string | null
  amount: number
  purpose: string
  expectedRepayDate: string
  approverId: number
  approverName: string
  bankAccountName: string
  bankName: string
  bankAccountNo: string
}): Promise<{ loan: AdvanceLoan }> {
  return requestJson('/loans', { method: 'POST', body: payload })
}

export async function approveLoanApi(id: string): Promise<{ loan: AdvanceLoan }> {
  return requestJson(`/loans/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: {},
  })
}

export async function disburseLoanApi(
  id: string,
  receiptNo: string,
): Promise<{ loan: AdvanceLoan }> {
  return requestJson(`/loans/${encodeURIComponent(id)}/disburse`, {
    method: 'POST',
    body: { receiptNo },
  })
}

export async function rejectLoanApi(
  id: string,
  reason: string,
): Promise<{ loan: AdvanceLoan }> {
  return requestJson(`/loans/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    body: { reason },
  })
}

// Budgets
export async function fetchBudgets(onlyActive = false): Promise<{
  items: Array<BudgetPool>
}> {
  return requestJson(`/budgets${onlyActive ? '?activeOnly=1' : ''}`)
}

export async function createBudgetApi(payload: {
  name: string
  scopeType: BudgetScopeType
  projectId: number | null
  projectName: string
  departmentName: string
  periodType: BudgetPeriodType
  periodLabel: string
  totalAmount: number
  warnPercent: number
}): Promise<{ budget: BudgetPool }> {
  return requestJson('/budgets', { method: 'POST', body: payload })
}

export async function updateBudgetApi(
  id: string,
  payload: {
    name: string
    scopeType: BudgetScopeType
    projectId: number | null
    projectName: string
    departmentName: string
    periodType: BudgetPeriodType
    periodLabel: string
    totalAmount: number
    warnPercent: number
    active: boolean
  },
): Promise<{ budget: BudgetPool }> {
  return requestJson(`/budgets/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
}

export async function deleteBudgetApi(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/budgets/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// Payout batches
export async function fetchPayoutBatches(): Promise<{
  items: Array<PayoutBatch>
}> {
  return requestJson('/payout-batches')
}

export async function createPayoutBatchApi(payload: {
  title: string
  bankReceiptNo: string
  note: string
  claimIds: Array<string>
}): Promise<{ batch: PayoutBatch; paidClaims: Array<ExpenseClaim> }> {
  return requestJson('/payout-batches', { method: 'POST', body: payload })
}

// Policies
export async function fetchPolicies(): Promise<{ items: Array<ExpensePolicy> }> {
  return requestJson('/policies')
}

export async function upsertPolicyApi(payload: {
  category: ExpenseCategory
  limitType: PolicyLimitType
  maxAmount: number
  enabled: boolean
  note: string
}): Promise<{ policy: ExpensePolicy }> {
  return requestJson('/policies', { method: 'PUT', body: payload })
}

// Bank Account & Projects
export async function saveBankAccountApi(payload: {
  accountName: string
  bankName: string
  accountNo: string
}): Promise<{ bankAccount: BankAccount }> {
  return requestJson('/bank-account', { method: 'PUT', body: payload })
}

export async function fetchDooTaskProjects(): Promise<{
  items: Array<DooTaskProjectLite>
}> {
  return requestJson('/projects')
}

// Uploads & Short links & Exports
export async function uploadInvoiceApi(
  file: File,
  claimId?: string,
): Promise<{ file: UploadedFileRecord }> {
  const fd = new FormData()
  fd.append('file', file)
  if (claimId) fd.append('claimId', claimId)
  return requestJson('/uploads', { method: 'POST', body: fd, isFormData: true })
}

export async function createUploadShortLinkApi(
  fileId: string,
  inline = true,
): Promise<{
  token: string
  url: string
  filename: string
  mime: string
  inline: boolean
  expiresInSec: number
}> {
  return requestJson(`/uploads/${encodeURIComponent(fileId)}/link`, {
    method: 'POST',
    body: { inline },
  })
}

export async function createExportApi(payload: {
  filename: string
  contentBase64: string
  mime: string
}): Promise<{ token: string; url: string; filename: string; expiresInSec: number }> {
  return requestJson('/exports', { method: 'POST', body: payload })
}
