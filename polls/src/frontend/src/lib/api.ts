import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuthUser,
  DialogLite,
  PollCounts,
  PollDetail,
  PollOption,
  PollPayload,
  PollSummary,
  PollTemplate,
  PublicMode,
  ScheduleChoice,
} from '@/lib/types'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function apiUrl(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`
  return `/apps/polls${clean}`
}

async function request<T>(
  path: string,
  init: RequestInit & { auth?: boolean } = {},
  retried = false,
): Promise<T> {
  const useAuth = init.auth !== false
  const headers = new Headers(init.headers)
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json')
  }
  if (useAuth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }

  const res = await fetch(apiUrl(path), {
    ...init,
    headers,
  })

  if (res.status === 401 && useAuth && !retried) {
    invalidateAppTokenCache()
    return request<T>(path, init, true)
  }

  const text = await res.text()
  let data: Record<string, unknown> = {}
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>
    } catch {
      // ignore non-json
    }
  }

  if (!res.ok) {
    const msg =
      (typeof data.message === 'string' && data.message) ||
      (typeof data.error === 'string' && data.error) ||
      `请求失败 (${res.status})`
    const code = typeof data.code === 'string' ? data.code : 'REQUEST_ERROR'
    throw new ApiError(res.status, code, msg)
  }

  return data as T
}

export function getOrCreateGuestIdentity(): {
  guestId: string
  fingerprint: string
} {
  if (typeof window === 'undefined') {
    return { guestId: '', fingerprint: '' }
  }
  const gidKey = 'polls:guest_id'
  const fpKey = 'polls:device_fp'
  try {
    let gid = window.localStorage.getItem(gidKey)
    if (!gid) {
      gid = `g_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`
      window.localStorage.setItem(gidKey, gid)
    }
    let fp = window.localStorage.getItem(fpKey)
    if (!fp) {
      const sig = [
        navigator.language || '',
        screen.width,
        screen.height,
        Intl.DateTimeFormat().resolvedOptions().timeZone || '',
        Math.random().toString(36).slice(2, 10),
      ].join('|')
      fp = `fp_${btoa(unescape(encodeURIComponent(sig))).replace(/[^a-zA-Z0-9]/g, '').slice(0, 24)}`
      window.localStorage.setItem(fpKey, fp)
    }
    return { guestId: gid, fingerprint: fp }
  } catch {
    return { guestId: '', fingerprint: '' }
  }
}

export const pollsApi = {
  me() {
    return request<{ user: AuthUser; counts: PollCounts }>('/api/me')
  },

  listPolls(params?: {
    scope?: 'all' | 'mine' | 'participated'
    pollType?: string
    status?: string
    q?: string
  }) {
    const qs = new URLSearchParams()
    if (params?.scope) qs.set('scope', params.scope)
    if (params?.pollType && params.pollType !== 'all')
      qs.set('pollType', params.pollType)
    if (params?.status && params.status !== 'all')
      qs.set('status', params.status)
    if (params?.q?.trim()) qs.set('q', params.q.trim())
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request<{ items: Array<PollSummary>; counts: PollCounts }>(
      `/api/polls${suffix}`,
    )
  },

  getPoll(id: string) {
    return request<{ poll: PollDetail }>(
      `/api/polls/${encodeURIComponent(id)}`,
    )
  },

  createPoll(payload: PollPayload) {
    return request<{ poll: PollDetail }>('/api/polls', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  updatePoll(id: string, payload: Partial<PollPayload>) {
    return request<{ poll: PollDetail }>(
      `/api/polls/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    )
  },

  deletePoll(id: string) {
    return request<{ ok: boolean }>(`/api/polls/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },

  getReuseDraft(id: string) {
    return request<{ draft: PollPayload }>(
      `/api/polls/${encodeURIComponent(id)}/reuse-draft`,
    )
  },

  reusePoll(id: string, title?: string) {
    return request<{ poll: PollDetail }>(
      `/api/polls/${encodeURIComponent(id)}/reuse`,
      {
        method: 'POST',
        body: JSON.stringify(title ? { title } : {}),
      },
    )
  },

  addOption(id: string, label: string, description = '') {
    return request<{ option: PollOption; poll: PollDetail }>(
      `/api/polls/${encodeURIComponent(id)}/options`,
      {
        method: 'POST',
        body: JSON.stringify({ label, description }),
      },
    )
  },

  submitVote(
    id: string,
    payload: {
      selectedOptionIds?: Array<string>
      rankedOptionIds?: Array<string>
      scheduleChoices?: Record<string, ScheduleChoice>
      note?: string
    },
  ) {
    return request<{ poll: PollDetail }>(
      `/api/polls/${encodeURIComponent(id)}/vote`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  withdrawVote(id: string) {
    return request<{ poll: PollDetail }>(
      `/api/polls/${encodeURIComponent(id)}/vote`,
      {
        method: 'DELETE',
      },
    )
  },

  closePoll(id: string) {
    return request<{ poll: PollDetail }>(
      `/api/polls/${encodeURIComponent(id)}/close`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    )
  },

  reopenPoll(id: string, deadlineAt?: string) {
    return request<{ poll: PollDetail }>(
      `/api/polls/${encodeURIComponent(id)}/reopen`,
      {
        method: 'POST',
        body: JSON.stringify(deadlineAt !== undefined ? { deadlineAt } : {}),
      },
    )
  },

  confirmSlot(id: string, optionId: string) {
    return request<{ poll: PollDetail }>(
      `/api/polls/${encodeURIComponent(id)}/confirm-slot`,
      {
        method: 'POST',
        body: JSON.stringify({ optionId }),
      },
    )
  },

  updateShare(
    id: string,
    payload: {
      publicEnabled: boolean
      publicMode: PublicMode
      regenerate?: boolean
    },
  ) {
    return request<{ poll: PollDetail }>(
      `/api/polls/${encodeURIComponent(id)}/share`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  listDialogs() {
    return request<{ items: Array<DialogLite> }>('/api/dialogs')
  },

  pushToGroups(
    id: string,
    dialogIds: Array<number>,
    note?: string,
    kind: 'invite' | 'result' = 'invite',
  ) {
    return request<{ ok: boolean; sent: number; failed: number }>(
      `/api/polls/${encodeURIComponent(id)}/push-groups`,
      {
        method: 'POST',
        body: JSON.stringify({ dialogIds, note: note ?? '', kind }),
      },
    )
  },

  remindNonVoters(id: string, userIds?: Array<number>, note?: string) {
    return request<{
      ok: boolean
      sent: number
      failed: number
      targeted: number
      message: string
    }>(`/api/polls/${encodeURIComponent(id)}/remind`, {
      method: 'POST',
      body: JSON.stringify({
        ...(userIds && userIds.length > 0 ? { userIds } : {}),
        note: note ?? '',
      }),
    })
  },

  createCsvExportLink(id: string) {
    return request<{ url: string; filename: string }>(
      `/api/polls/${encodeURIComponent(id)}/export-link`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    )
  },

  createIcsCalendarLink(id: string) {
    return request<{ url: string; filename: string }>(
      `/api/polls/${encodeURIComponent(id)}/calendar-link`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    )
  },

  // Templates
  listTemplates() {
    return request<{ items: Array<PollTemplate> }>('/api/templates')
  },

  createTemplateFromPoll(sourcePollId: string, name?: string) {
    return request<{ template: PollTemplate }>('/api/templates', {
      method: 'POST',
      body: JSON.stringify({ sourcePollId, ...(name ? { name } : {}) }),
    })
  },

  deleteTemplate(id: string) {
    return request<{ ok: boolean }>(
      `/api/templates/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      },
    )
  },

  // Public unauthenticated endpoints
  getPublicPoll(token: string) {
    const { guestId, fingerprint } = getOrCreateGuestIdentity()
    return request<{ poll: PollDetail }>(
      `/api/public/polls/${encodeURIComponent(token)}`,
      {
        auth: false,
        headers: {
          ...(guestId ? { 'X-Poll-Guest-Id': guestId } : {}),
          ...(fingerprint ? { 'X-Poll-Fingerprint': fingerprint } : {}),
        },
      },
    )
  },

  getPublicIcsUrl(token: string): string {
    return apiUrl(`/api/public/polls/${encodeURIComponent(token)}/calendar.ics`)
  },

  submitPublicVote(
    token: string,
    payload: {
      guestName: string
      selectedOptionIds?: Array<string>
      rankedOptionIds?: Array<string>
      scheduleChoices?: Record<string, ScheduleChoice>
      note?: string
    },
  ) {
    const { guestId, fingerprint } = getOrCreateGuestIdentity()
    return request<{ poll: PollDetail }>(
      `/api/public/polls/${encodeURIComponent(token)}/vote`,
      {
        auth: false,
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          guestId,
          fingerprint,
        }),
      },
    )
  },
}
