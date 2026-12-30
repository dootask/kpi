import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  CSVBatch,
  CSVBatchRow,
  Envelope,
  MeResponse,
  Recipient,
  Seal,
  SealGrant,
  SigningKeyInfo,
  Template,
  TemplateField,
  TemplateRole,
  TemplateValidationResult,
  TemplateVariable,
  VerificationResult,
} from '@/lib/types'

export const API_BASE = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api`

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = { ...(extra ?? {}) }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  options: { auth?: boolean } = { auth: true },
): Promise<T> {
  const useAuth = options.auth !== false
  const run = async (retryOn401: boolean): Promise<T> => {
    const headers: Record<string, string> = {}
    if (init.headers) {
      Object.assign(headers, init.headers as Record<string, string>)
    }
    if (useAuth) {
      Object.assign(headers, await authHeaders())
    }
    const res = await fetch(`${API_BASE}${path}`, { ...init, headers })
    if (res.status === 401 && useAuth && retryOn401) {
      invalidateAppTokenCache()
      return run(false)
    }
    if (!res.ok) {
      let code = 'HTTP_ERROR'
      let msg = res.statusText || `HTTP ${res.status}`
      try {
        const body = await res.json()
        if (body?.error?.code) code = body.error.code
        if (body?.error?.message) msg = body.error.message
      } catch {
        // ignore
      }
      throw new ApiError(res.status, code, msg)
    }
    return (await res.json()) as T
  }
  return run(true)
}

export async function fetchBinaryBlob(
  path: string,
  options: { auth?: boolean } = { auth: true },
): Promise<Blob> {
  const headers = options.auth !== false ? await authHeaders() : {}
  const res = await fetch(`${API_BASE}${path}`, { headers })
  if (!res.ok) {
    throw new ApiError(res.status, 'DOWNLOAD_ERROR', `HTTP ${res.status}`)
  }
  return await res.blob()
}

export async function downloadFile(
  path: string,
  filename: string,
  options: { auth?: boolean } = { auth: true },
): Promise<void> {
  const blob = await fetchBinaryBlob(path, options)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

// --- Workspace API ---

export const getMe = () => request<MeResponse>('/me')

export const listTemplates = (includeDisabled = false) =>
  request<{ items: Template[] }>(`/templates?includeDisabled=${includeDisabled ? 'true' : 'false'}`).then((r) => r.items)

export const getTemplate = (id: string) => request<Template>(`/templates/${id}`)

export async function uploadTemplate(
  file: File,
  name: string,
  description: string,
  roles?: TemplateRole[],
): Promise<Template> {
  const fd = new FormData()
  fd.append('file', file)
  fd.append('name', name)
  fd.append('description', description)
  if (roles) fd.append('roles', JSON.stringify(roles))
  return request<Template>('/templates', { method: 'POST', body: fd })
}

export const updateTemplateDesigner = (
  id: string,
  payload: {
    name: string
    description: string
    roles: TemplateRole[]
    variables: TemplateVariable[]
    fields: TemplateField[]
  },
) =>
  request<Template>(`/templates/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

export const cloneTemplateVersion = (id: string, name?: string) =>
  request<Template>(`/templates/${id}/version`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name ?? '' }),
  })

export const setTemplateStatus = (id: string, status: 'active' | 'disabled') =>
  request<{ ok: boolean }>(`/templates/${id}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  })

export const validateTemplate = (id: string) =>
  request<TemplateValidationResult>(`/templates/${id}/validate`, { method: 'POST' })

export const listEnvelopes = (scope: string, status = 'all', q = '') => {
  const sp = new URLSearchParams()
  if (scope) sp.set('scope', scope)
  if (status && status !== 'all') sp.set('status', status)
  if (q.trim()) sp.set('q', q.trim())
  return request<{ items: Envelope[] }>(`/envelopes?${sp.toString()}`).then((r) => r.items)
}

export const getEnvelope = (id: string) => request<Envelope>(`/envelopes/${id}`)

export const createEnvelope = (payload: {
  title: string
  message?: string
  templateId: string
  expiresAt?: string
  sendNow: boolean
  variables?: Record<string, string>
  recipients: Array<{
    roleKey: string
    roleLabel: string
    roleType: 'signer' | 'cc'
    stepOrder: number
    authLevel: 'internal_host' | 'external_passcode' | 'external_otp'
    userId?: number
    name: string
    email?: string
    phone?: string
    passcode?: string
  }>
}) =>
  request<Envelope>('/envelopes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

export const sendDraftEnvelope = (id: string) =>
  request<Envelope>(`/envelopes/${id}/send`, { method: 'POST' })

export const saveInternalDraft = (
  id: string,
  values: Array<{
    fieldId: string
    valueText?: string
    valueBool?: boolean
    imageDataUrl?: string
    sealId?: string
    sealGrantId?: string
  }>,
) =>
  request<Envelope>(`/envelopes/${id}/draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ values }),
  })

export const submitInternalSign = (
  id: string,
  payload: {
    consentAccepted: boolean
    consentText?: string
    values: Array<{
      fieldId: string
      valueText?: string
      valueBool?: boolean
      imageDataUrl?: string
      sealId?: string
      sealGrantId?: string
    }>
  },
) =>
  request<Envelope>(`/envelopes/${id}/sign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

export const declineInternal = (id: string, reason: string) =>
  request<Envelope>(`/envelopes/${id}/decline`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  })

export const voidEnvelope = (id: string, reason: string) =>
  request<Envelope>(`/envelopes/${id}/void`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  })

export const remindEnvelope = (id: string) =>
  request<Envelope>(`/envelopes/${id}/remind`, { method: 'POST' })

export const reinviteEnvelope = (id: string, expiresAt?: string) =>
  request<Envelope>(`/envelopes/${id}/reinvite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresAt: expiresAt ?? '' }),
  })

// --- Seals & Grants ---

export const listSeals = () =>
  request<{ items: Seal[] }>('/seals').then((r) => r.items)

export const createSeal = (payload: {
  name: string
  departmentId?: string
  custodianUserId: number
  custodianName: string
  imageDataUrl: string
}) =>
  request<Seal>('/seals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

export const listSealGrants = (envelopeId?: string) =>
  request<{ items: SealGrant[] }>(
    envelopeId ? `/seal-grants?envelopeId=${encodeURIComponent(envelopeId)}` : '/seal-grants',
  ).then((r) => r.items)

export const requestSealGrant = (payload: {
  envelopeId: string
  sealId: string
  recipientId: string
  note?: string
}) =>
  request<SealGrant>('/seal-grants', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

export const decideSealGrant = (
  id: string,
  decision: 'approved' | 'rejected' | 'revoked',
  note?: string,
) =>
  request<SealGrant>(`/seal-grants/${id}/decide`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, note: note ?? '' }),
  })

// --- Keys ---

export const listPublicKeys = () =>
  request<{ orgName: string; keys: SigningKeyInfo[] }>('/public/keys', {}, { auth: false })

export const rotateSigningKey = () =>
  request<SigningKeyInfo>('/keys/rotate', { method: 'POST' })

export const toggleSigningKey = (keyId: string, enabled: boolean) =>
  request<{ ok: boolean }>(`/keys/${encodeURIComponent(keyId)}/toggle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  })

// --- CSV Batches ---

export const listCSVBatches = () =>
  request<{ items: CSVBatch[] }>('/batches').then((r) => r.items)

export const previewCSVBatch = (templateId: string, csvText: string) =>
  request<{
    totalRows: number
    validRows: number
    failedRows: number
    rows: CSVBatchRow[]
  }>('/batches/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ templateId, csvText }),
  })

export const executeCSVBatch = (
  templateId: string,
  rows: CSVBatchRow[],
  expiresAt?: string,
) =>
  request<CSVBatch>('/batches/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ templateId, rows, expiresAt: expiresAt ?? '' }),
  })

export const retryCSVBatch = (batchId: string, rows: CSVBatchRow[]) =>
  request<CSVBatch>(`/batches/${batchId}/retry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rows }),
  })

// --- Public Verification ---

export async function verifyPublicPDF(
  file: File | null,
  verifyCode?: string,
): Promise<VerificationResult> {
  if (file) {
    const fd = new FormData()
    fd.append('file', file)
    if (verifyCode?.trim()) fd.append('verifyCode', verifyCode.trim())
    return request<VerificationResult>(
      '/public/verify',
      { method: 'POST', body: fd },
      { auth: false },
    )
  }
  return request<VerificationResult>(
    '/public/verify',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verifyCode: verifyCode?.trim() ?? '' }),
    },
    { auth: false },
  )
}

// --- External Token Signing ---

export const getExternalSession = (token: string) =>
  request<{
    envelope: Envelope
    recipient: Recipient
    requiresChallenge: boolean
    orgName: string
  }>(`/ext/sign/${encodeURIComponent(token)}`, {}, { auth: false })

export const requestExternalOTP = (token: string) =>
  request<{ sent: boolean; expiresAt: string; demoCode?: string }>(
    `/ext/sign/${encodeURIComponent(token)}/otp`,
    { method: 'POST' },
    { auth: false },
  )

export const saveExternalDraft = (
  token: string,
  values: Array<{
    fieldId: string
    valueText?: string
    valueBool?: boolean
    imageDataUrl?: string
  }>,
) =>
  request<{ ok: boolean }>(
    `/ext/sign/${encodeURIComponent(token)}/draft`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values }),
    },
    { auth: false },
  )

export const submitExternalSign = (
  token: string,
  payload: {
    consentAccepted: boolean
    consentText?: string
    passcode?: string
    otpCode?: string
    values: Array<{
      fieldId: string
      valueText?: string
      valueBool?: boolean
      imageDataUrl?: string
    }>
  },
) =>
  request<Envelope>(
    `/ext/sign/${encodeURIComponent(token)}/submit`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    { auth: false },
  )

export const declineExternal = (token: string, reason: string) =>
  request<{ ok: boolean }>(
    `/ext/sign/${encodeURIComponent(token)}/decline`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    },
    { auth: false },
  )
