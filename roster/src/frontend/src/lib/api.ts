import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AlertScanResult,
  Attachment,
  BatchImportResult,
  CelebrationConfig,
  CelebrationsResponse,
  CertificatePreviewResult,
  CertificateRecord,
  CertificateTemplate,
  CustomFieldDef,
  DashboardData,
  DepartmentLite,
  Employee,
  EmployeeCredential,
  EmployeeDetailResponse,
  MeResponse,
  Movement,
  OrgSyncResult,
  OrgTreeResponse,
  ProfileChangeRequest,
  ReminderLog,
} from '@/lib/types'

const API_BASE = '/apps/roster/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  retry401 = true,
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers = new Headers(options.headers ?? {})
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const resp = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  })

  if (resp.status === 401 && retry401) {
    invalidateAppTokenCache()
    return request<T>(path, options, false)
  }

  const text = await resp.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      parsed = { message: text }
    }
  }

  if (!resp.ok) {
    const code = String(parsed.code ?? `HTTP_${resp.status}`)
    const message = String(
      parsed.message ?? parsed.error ?? `请求失败 (${resp.status})`,
    )
    throw new ApiError(resp.status, code, message)
  }

  return parsed as T
}

export const api = {
  getMe: () => request<MeResponse>('/me'),
  getDashboard: () => request<DashboardData>('/dashboard'),

  getDepartments: () =>
    request<{ departments: Array<DepartmentLite> }>('/org/departments'),
  getOrgTree: (includeResigned = false) =>
    request<OrgTreeResponse>(
      `/org/tree${includeResigned ? '?includeResigned=1' : ''}`,
    ),
  syncOrg: () =>
    request<OrgSyncResult>('/org/sync', { method: 'POST', body: '{}' }),

  listEmployees: (params?: {
    q?: string
    department?: string
    status?: string
    employmentType?: string
    contractAlert?: string
  }) => {
    const sp = new URLSearchParams()
    if (params?.q) sp.set('q', params.q)
    if (params?.department && params.department !== 'all')
      sp.set('department', params.department)
    if (params?.status && params.status !== 'all')
      sp.set('status', params.status)
    if (params?.employmentType && params.employmentType !== 'all')
      sp.set('employmentType', params.employmentType)
    if (params?.contractAlert && params.contractAlert !== 'all')
      sp.set('contractAlert', params.contractAlert)
    const qs = sp.toString()
    return request<{
      employees: Array<Employee>
      total: number
      isAdmin: boolean
    }>(`/employees${qs ? `?${qs}` : ''}`)
  },

  getEmployeeDetail: (id: string) =>
    request<EmployeeDetailResponse>(`/employees/${encodeURIComponent(id)}`),

  createEmployee: (payload: Record<string, unknown>) =>
    request<{ employee: Employee }>('/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateEmployee: (id: string, payload: Record<string, unknown>) =>
    request<{ employee: Employee }>(`/employees/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteEmployee: (id: string) =>
    request<{ ok: boolean }>(`/employees/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  batchImportEmployees: (payload: {
    conflictStrategy: 'skip' | 'overwrite'
    rows: Array<Record<string, unknown>>
  }) =>
    request<BatchImportResult>('/employees/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  regularizeEmployee: (
    id: string,
    payload?: {
      regularDate?: string
      afterPosition?: string
      afterLevel?: string
      afterSalary?: number
      reason?: string
    },
  ) =>
    request<{ employee: Employee; movement: Movement }>(
      `/employees/${encodeURIComponent(id)}/regularize`,
      { method: 'POST', body: JSON.stringify(payload ?? {}) },
    ),

  listCredentials: (employeeId: string) =>
    request<{ credentials: Array<EmployeeCredential> }>(
      `/employees/${encodeURIComponent(employeeId)}/credentials`,
    ),

  createCredential: (
    employeeId: string,
    payload: {
      credentialType: string
      credentialName: string
      credentialNo?: string
      issuingAuthority?: string
      issueDate?: string
      expiryDate?: string
      notes?: string
    },
  ) =>
    request<{ credential: EmployeeCredential }>(
      `/employees/${encodeURIComponent(employeeId)}/credentials`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  updateCredential: (id: string, payload: Record<string, unknown>) =>
    request<{ credential: EmployeeCredential }>(
      `/credentials/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),

  deleteCredential: (id: string) =>
    request<{ ok: boolean }>(`/credentials/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listProfileChangeRequests: (params?: {
    status?: string
    employeeId?: string
  }) => {
    const sp = new URLSearchParams()
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.employeeId) sp.set('employeeId', params.employeeId)
    const qs = sp.toString()
    return request<{
      requests: Array<ProfileChangeRequest>
      pendingCount: number
    }>(`/profile-change-requests${qs ? `?${qs}` : ''}`)
  },

  createProfileChangeRequest: (payload: {
    employeeId?: string
    changes: Record<string, string>
    reason?: string
  }) =>
    request<{ request: ProfileChangeRequest }>('/profile-change-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reviewProfileChangeRequest: (
    id: string,
    payload: { action: 'approve' | 'reject'; reviewNote?: string },
  ) =>
    request<{ request: ProfileChangeRequest; employee?: Employee }>(
      `/profile-change-requests/${encodeURIComponent(id)}/review`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  listCustomFields: () =>
    request<{ fields: Array<CustomFieldDef> }>('/custom-fields'),

  createCustomField: (payload: {
    label: string
    fieldKey?: string
    fieldType: string
    options?: Array<string>
    required?: boolean
    sortOrder?: number
  }) =>
    request<{ field: CustomFieldDef }>('/custom-fields', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCustomField: (id: string, payload: Record<string, unknown>) =>
    request<{ field: CustomFieldDef }>(
      `/custom-fields/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),

  deleteCustomField: (id: string) =>
    request<{ ok: boolean }>(`/custom-fields/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  renewContract: (
    id: string,
    payload: {
      contractStartDate: string
      contractEndDate: string
      contractType: string
      reason?: string
    },
  ) =>
    request<{ employee: Employee; movement: Movement }>(
      `/employees/${encodeURIComponent(id)}/renew-contract`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  uploadAttachment: (employeeId: string, file: File, category: string) => {
    const form = new FormData()
    form.append('category', category)
    form.append('file', file)
    return request<{ attachment: Attachment }>(
      `/employees/${encodeURIComponent(employeeId)}/attachments`,
      { method: 'POST', body: form },
    )
  },

  signAttachment: (attachmentId: string, inline = false) =>
    request<{
      url: string
      token: string
      filename: string
      mime: string
      expiresInSeconds: number
    }>(`/attachments/${encodeURIComponent(attachmentId)}/sign`, {
      method: 'POST',
      body: JSON.stringify({ inline }),
    }),

  deleteAttachment: (attachmentId: string) =>
    request<{ ok: boolean }>(
      `/attachments/${encodeURIComponent(attachmentId)}`,
      { method: 'DELETE' },
    ),

  listMovements: (params?: {
    type?: string
    employeeId?: string
    q?: string
    dateFrom?: string
    dateTo?: string
  }) => {
    const sp = new URLSearchParams()
    if (params?.type && params.type !== 'all') sp.set('type', params.type)
    if (params?.employeeId) sp.set('employeeId', params.employeeId)
    if (params?.q) sp.set('q', params.q)
    if (params?.dateFrom) sp.set('dateFrom', params.dateFrom)
    if (params?.dateTo) sp.set('dateTo', params.dateTo)
    const qs = sp.toString()
    return request<{ movements: Array<Movement>; total: number }>(
      `/movements${qs ? `?${qs}` : ''}`,
    )
  },

  createMovement: (payload: Record<string, unknown>) =>
    request<{ movement: Movement; employee: Employee }>('/movements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteMovement: (id: string) =>
    request<{ ok: boolean }>(`/movements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listCertTemplates: () =>
    request<{ templates: Array<CertificateTemplate> }>(
      '/certificates/templates',
    ),

  createCertTemplate: (payload: Record<string, unknown>) =>
    request<{ template: CertificateTemplate }>('/certificates/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCertTemplate: (id: string, payload: Record<string, unknown>) =>
    request<{ template: CertificateTemplate }>(
      `/certificates/templates/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),

  deleteCertTemplate: (id: string) =>
    request<{ ok: boolean }>(
      `/certificates/templates/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  previewCertificate: (payload: {
    templateId: string
    employeeId: string
    purpose: string
    companyName: string
    issueDate: string
    maskIdCard: boolean
  }) =>
    request<CertificatePreviewResult>('/certificates/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  issueCertificate: (payload: {
    templateId: string
    employeeId: string
    purpose: string
    companyName: string
    issueDate: string
    maskIdCard: boolean
  }) =>
    request<{ record: CertificateRecord }>('/certificates/issue', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listCertRecords: (employeeId?: string) => {
    const qs = employeeId ? `?employeeId=${encodeURIComponent(employeeId)}` : ''
    return request<{ records: Array<CertificateRecord> }>(
      `/certificates/records${qs}`,
    )
  },

  deleteCertRecord: (id: string) =>
    request<{ ok: boolean }>(
      `/certificates/records/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  getCelebrations: () => request<CelebrationsResponse>('/celebrations/config'),

  updateCelebrations: (payload: Partial<CelebrationConfig>) =>
    request<{ config: CelebrationConfig }>('/celebrations/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testCelebration: (payload: {
    kind: 'birthday' | 'anniversary'
    employeeId?: string
    template?: string
    groupDialogId?: number
    groupName?: string
  }) =>
    request<{ sent: boolean; message: string; log: ReminderLog }>(
      '/celebrations/test',
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  runAlertScan: () =>
    request<AlertScanResult>('/alerts/scan', { method: 'POST', body: '{}' }),

  exportFile: (payload: {
    scope: 'employees' | 'movements'
    filename?: string
    contentBase64?: string
    mime?: string
  }) =>
    request<{ url: string; filename: string; format: string }>('/exports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
}
