import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  Appointment,
  Attachment,
  AuditEvent,
  CSVPreviewResult,
  Checkin,
  Consent,
  Encounter,
  Followup,
  KioskToken,
  MeResponse,
  OperationsMetrics,
  OutboxEvent,
  Patient,
  Provider,
  SavedView,
  Slot,
  WaitingScreenPayload,
} from '@/lib/types'

const API_BASE = '/apps/clinic/api'

let previewRoleHeader = ''

export function setPreviewRoleHeader(role: string): void {
  previewRoleHeader = role
}

export function getPreviewRoleHeader(): string {
  return previewRoleHeader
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

async function request<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string; skipAuth?: boolean } = {},
  retried = false,
): Promise<T> {
  const headers = new Headers(options.headers)
  if (!options.skipAuth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (previewRoleHeader) {
    headers.set('X-Clinic-Role-Preview', previewRoleHeader)
  }
  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey)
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

  if (resp.status === 401 && !retried && !options.skipAuth) {
    invalidateAppTokenCache()
    return request<T>(path, options, true)
  }

  if (!resp.ok) {
    let code = 'request_failed'
    let msg = `HTTP ${resp.status}`
    try {
      const data = (await resp.json()) as { error?: string; message?: string }
      if (data.error) code = data.error
      if (data.message) msg = data.message
    } catch {
      // keep default
    }
    throw new ApiError(resp.status, code, msg)
  }

  const ct = resp.headers.get('Content-Type') || ''
  if (ct.includes('application/json')) {
    return (await resp.json()) as T
  }
  return (await resp.text()) as unknown as T
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '' && v !== 'all') {
      sp.set(k, String(v))
    }
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const clinicApi = {
  getMe: () => request<MeResponse>('/me'),
  getDashboard: (department?: string) =>
    request<{
      metrics: OperationsMetrics
      active_queue: Checkin[]
      upcoming_followups: Followup[]
      clinical_access: boolean
    }>(`/dashboard${buildQuery({ department })}`),
  getMetrics: (params?: { date_from?: string; date_to?: string; department?: string }) =>
    request<OperationsMetrics>(`/operations-metrics${buildQuery(params || {})}`),

  // Providers & Slots
  listProviders: (params?: { department?: string; status?: string }) =>
    request<{ items: Provider[] }>(`/providers${buildQuery(params || {})}`),
  createProvider: (body: Partial<Provider>) =>
    request<Provider>('/providers', { method: 'POST', body: JSON.stringify(body) }),
  listSlots: (params?: { date?: string; department?: string; provider_id?: string; status?: string }) =>
    request<{ items: Slot[] }>(`/slots${buildQuery(params || {})}`),
  createSlot: (body: {
    provider_id: string
    slot_date: string
    start_time: string
    end_time: string
    visit_type: string
    capacity: number
    held?: number
  }) => request<Slot>('/slots', { method: 'POST', body: JSON.stringify(body) }),

  // Patients & Consents
  listPatients: (params?: {
    patient_code?: string
    appointment_no?: string
    phone_last4?: string
    consent_status?: string
  }) => request<{ items: Patient[] }>(`/patients${buildQuery(params || {})}`),
  createPatient: (body: {
    patient_code?: string
    full_name: string
    gender: string
    birth_date?: string
    phone: string
    id_doc_masked?: string
    allergy_summary?: string
  }) => request<Patient>('/patients', { method: 'POST', body: JSON.stringify(body) }),
  listConsents: (patientId: string) =>
    request<{ items: Consent[] }>(`/patients/${patientId}/consents`),
  grantConsent: (patientId: string, consent_type: string, scope_desc: string) =>
    request<Consent>(`/patients/${patientId}/consents`, {
      method: 'POST',
      body: JSON.stringify({ consent_type, scope_desc }),
    }),
  revokeConsent: (consentId: string, reason: string) =>
    request<Consent>(`/consents/${consentId}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  // Appointments
  listAppointments: (params?: {
    date?: string
    department?: string
    provider_id?: string
    status?: string
    q?: string
  }) => request<{ items: Appointment[] }>(`/appointments${buildQuery(params || {})}`),
  createAppointment: (
    body: {
      patient_id: string
      slot_id: string
      visit_type: string
      notes_operational?: string
      auto_confirm?: boolean
    },
    idempotencyKey?: string,
  ) =>
    request<Appointment>('/appointments', {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey,
    }),
  confirmAppointment: (id: string) =>
    request<Appointment>(`/appointments/${id}/confirm`, { method: 'POST' }),
  cancelAppointment: (id: string, reason: string) =>
    request<Appointment>(`/appointments/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  noShowAppointment: (id: string, reason: string) =>
    request<Appointment>(`/appointments/${id}/no-show`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  rescheduleAppointment: (id: string, new_slot_id: string, reason: string) =>
    request<Appointment>(`/appointments/${id}/reschedule`, {
      method: 'POST',
      body: JSON.stringify({ new_slot_id, reason }),
    }),
  updateBillingRef: (id: string, billing_status_ref: string, billing_external_ref: string) =>
    request<Appointment>(`/appointments/${id}/billing-ref`, {
      method: 'POST',
      body: JSON.stringify({ billing_status_ref, billing_external_ref }),
    }),

  // Queue & Waiting Screen
  createCheckin: (body: { appointment_id: string; triage_level?: string; triage_note?: string }) =>
    request<Checkin>('/checkins', { method: 'POST', body: JSON.stringify(body) }),
  listQueue: (params?: { department?: string; status?: string }) =>
    request<{ items: Checkin[] }>(`/queue${buildQuery(params || {})}`),
  queueAction: (
    checkinId: string,
    body: { action: string; room_label?: string; reason?: string; triage_level?: string },
  ) => request<Checkin>(`/queue/${checkinId}/call`, { method: 'POST', body: JSON.stringify(body) }),
  getWaitingScreen: (department?: string) =>
    request<WaitingScreenPayload>(`/queue/screen${buildQuery({ department })}`),
  listKioskTokens: () => request<{ items: KioskToken[] }>('/kiosk-tokens'),
  createKioskToken: (body: { name: string; department: string; ttl_hours: number }) =>
    request<KioskToken>('/kiosk-tokens', { method: 'POST', body: JSON.stringify(body) }),
  revokeKioskToken: (id: string) =>
    request<{ ok: boolean }>(`/kiosk-tokens/${id}/revoke`, { method: 'POST' }),
  getPublicScreen: (token: string) =>
    request<WaitingScreenPayload>(`/public/screen/${encodeURIComponent(token)}`, { skipAuth: true }),

  // Encounters & Clinical Notes
  listEncounters: (params?: { department?: string; provider_id?: string; status?: string; q?: string }) =>
    request<{ items: Encounter[]; clinical_access: boolean }>(`/encounters${buildQuery(params || {})}`),
  createEncounter: (body: { appointment_id: string; chief_complaint?: string }) =>
    request<Encounter>('/encounters', { method: 'POST', body: JSON.stringify(body) }),
  getEncounter: (id: string) => request<Encounter>(`/encounters/${id}`),
  saveEncounterNote: (
    id: string,
    body: {
      chief_complaint: string
      history_present_illness: string
      physical_exam: string
      diagnosis: string
      procedure_disposition: string
      followup_advice: string
      followup_days: number
      vitals?: Record<string, number | null>
    },
  ) => request<Encounter>(`/encounters/${id}/notes`, { method: 'POST', body: JSON.stringify(body) }),
  recordVitals: (id: string, body: Record<string, number | null>) =>
    request<Encounter>(`/encounters/${id}/vitals`, { method: 'POST', body: JSON.stringify(body) }),
  signEncounter: (id: string) =>
    request<Encounter>(`/encounters/${id}/sign`, { method: 'POST' }),
  amendEncounter: (
    id: string,
    body: {
      amendment_reason: string
      chief_complaint?: string
      history_present_illness?: string
      physical_exam?: string
      diagnosis?: string
      procedure_disposition?: string
      followup_advice?: string
      followup_days?: number
    },
  ) => request<Encounter>(`/encounters/${id}/amend`, { method: 'POST', body: JSON.stringify(body) }),

  // Follow-ups & Outbox
  listFollowups: (params?: { status?: string; channel?: string }) =>
    request<{ items: Followup[] }>(`/followups${buildQuery(params || {})}`),
  createFollowup: (body: {
    encounter_id?: string
    patient_id: string
    provider_id: string
    due_date: string
    channel: string
    reminder_note: string
  }) => request<Followup>('/followups', { method: 'POST', body: JSON.stringify(body) }),
  completeFollowup: (id: string) =>
    request<{ ok: boolean }>(`/followups/${id}/complete`, { method: 'POST' }),
  cancelFollowup: (id: string) =>
    request<{ ok: boolean }>(`/followups/${id}/cancel`, { method: 'POST' }),
  listOutbox: (status?: string) =>
    request<{ items: OutboxEvent[] }>(`/outbox${buildQuery({ status })}`),
  retryOutbox: (id: string) =>
    request<OutboxEvent>(`/outbox/${id}/retry`, { method: 'POST' }),

  // Attachments
  uploadAttachment: (form: FormData) =>
    request<Attachment>('/attachments', { method: 'POST', body: form }),
  downloadAttachmentBlob: async (id: string): Promise<{ blob: Blob; filename: string }> => {
    const token = await getAppTokenSafe()
    const headers = new Headers()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    if (previewRoleHeader) headers.set('X-Clinic-Role-Preview', previewRoleHeader)
    const resp = await fetch(`${API_BASE}/attachments/${id}/download`, { headers })
    if (!resp.ok) {
      let msg = `HTTP ${resp.status}`
      try {
        const d = (await resp.json()) as { message?: string }
        if (d.message) msg = d.message
      } catch {
        // ignore
      }
      throw new ApiError(resp.status, 'download_failed', msg)
    }
    const cd = resp.headers.get('Content-Disposition') || ''
    const m = cd.match(/filename\*=UTF-8''([^;]+)/i)
    const filename = m ? decodeURIComponent(m[1]) : 'attachment.bin'
    return { blob: await resp.blob(), filename }
  },

  // CSV Import & Exports
  previewCSV: (kind: string, csv_text: string) =>
    request<CSVPreviewResult>('/import/csv-preview', {
      method: 'POST',
      body: JSON.stringify({ kind, csv_text }),
    }),
  commitCSV: (kind: string, csv_text: string) =>
    request<{ kind: string; imported: number; skipped: number; failures?: string[] }>(
      '/import/csv-commit',
      { method: 'POST', body: JSON.stringify({ kind, csv_text }) },
    ),
  downloadExportCSV: async (kind: 'operations' | 'clinical', params?: Record<string, string>) => {
    const token = await getAppTokenSafe()
    const headers = new Headers()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    if (previewRoleHeader) headers.set('X-Clinic-Role-Preview', previewRoleHeader)
    const resp = await fetch(
      `${API_BASE}/export/${kind}.csv${buildQuery(params || {})}`,
      { headers },
    )
    if (!resp.ok) {
      let msg = `HTTP ${resp.status}`
      try {
        const d = (await resp.json()) as { message?: string }
        if (d.message) msg = d.message
      } catch {
        // ignore
      }
      throw new ApiError(resp.status, 'export_failed', msg)
    }
    const blob = await resp.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download =
      kind === 'clinical'
        ? 'clinic-clinical-desensitized.csv'
        : 'clinic-operations-masked.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },

  // Audit & Saved Views
  listAudit: (entity_type?: string) =>
    request<{ items: AuditEvent[] }>(`/audit${buildQuery({ entity_type, limit: 60 })}`),
  listSavedViews: (tab: string) =>
    request<{ items: SavedView[] }>(`/saved-views${buildQuery({ tab })}`),
  createSavedView: (tab: string, name: string, filter_json: string) =>
    request<SavedView>('/saved-views', {
      method: 'POST',
      body: JSON.stringify({ tab, name, filter_json }),
    }),
  deleteSavedView: (id: string) =>
    request<{ ok: boolean }>(`/saved-views/${id}`, { method: 'DELETE' }),
}
