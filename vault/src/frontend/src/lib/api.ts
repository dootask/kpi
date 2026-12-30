import { getAppTokenSafe } from '#/lib/dootask'
import type {
  AuditLogEntry,
  AuthUser,
  CredentialMeta,
  CredentialType,
  DepartmentLite,
  MemberTargetType,
  SecretPayload,
  TotpResult,
  VaultItem,
  VaultMember,
  VaultRole,
} from '#/lib/types'

const BASE = '/apps/vault/api'

async function apiFetch<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    token?: string | null
  },
): Promise<T> {
  const headers: Record<string, string> = {}
  const token =
    options?.token !== undefined ? options.token : await getAppTokenSafe()
  if (token) headers.Authorization = `Bearer ${token}`
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(`${BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : `请求失败 (${res.status})`,
    )
  }
  return data as T
}

export interface MeResponse {
  user: AuthUser
  version: string
  vaults: Array<VaultItem>
  expiringBadgeCount: number
  canViewAudit: boolean
  botReady: boolean
  encryption: {
    algorithm: string
    source: 'env' | 'file'
    configured: boolean
  }
}

export function fetchMe(token?: string | null): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me', { token })
}

export function createVaultApi(body: {
  name: string
  description?: string
  color?: string
}): Promise<{ vault: VaultItem; vaults: Array<VaultItem> }> {
  return apiFetch('/vaults', { method: 'POST', body })
}

export function updateVaultApi(
  id: string,
  patch: { name?: string; description?: string; color?: string },
): Promise<{ vault: VaultItem; vaults: Array<VaultItem> }> {
  return apiFetch(`/vaults/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  })
}

export function deleteVaultApi(
  id: string,
): Promise<{ deleted: boolean; vaults: Array<VaultItem> }> {
  return apiFetch(`/vaults/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function fetchVaultMembersApi(
  vaultId: string,
): Promise<{ members: Array<VaultMember> }> {
  return apiFetch(`/vaults/${encodeURIComponent(vaultId)}/members`)
}

export function upsertVaultMemberApi(
  vaultId: string,
  body: {
    targetType: MemberTargetType
    targetId: number
    targetName: string
    targetAvatar?: string
    role: VaultRole
  },
): Promise<{ member: VaultMember; members: Array<VaultMember> }> {
  return apiFetch(`/vaults/${encodeURIComponent(vaultId)}/members`, {
    method: 'POST',
    body,
  })
}

export function removeVaultMemberApi(
  vaultId: string,
  memberId: string,
): Promise<{ deleted: boolean; members: Array<VaultMember> }> {
  return apiFetch(
    `/vaults/${encodeURIComponent(vaultId)}/members/${encodeURIComponent(memberId)}`,
    { method: 'DELETE' },
  )
}

export function fetchDepartmentsApi(): Promise<{
  departments: Array<DepartmentLite>
}> {
  return apiFetch('/dootask/departments')
}

export function fetchItemsApi(
  params?: {
    vaultId?: string
    type?: string
    filter?: string
    keyword?: string
  },
  token?: string | null,
): Promise<{
  items: Array<CredentialMeta>
  total: number
  counts: { all: number; totp: number; expiring: number }
}> {
  const qs = new URLSearchParams()
  if (params?.vaultId && params.vaultId !== 'all')
    qs.set('vaultId', params.vaultId)
  if (params?.type && params.type !== 'all') qs.set('type', params.type)
  if (params?.filter && params.filter !== 'all') qs.set('filter', params.filter)
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  const q = qs.toString()
  return apiFetch(`/items${q ? `?${q}` : ''}`, { token })
}

export function fetchItemMetaApi(
  id: string,
  token?: string | null,
): Promise<{ item: CredentialMeta }> {
  return apiFetch(`/items/${encodeURIComponent(id)}`, { token })
}

export function createItemApi(body: {
  vaultId: string
  type: CredentialType
  title: string
  username?: string
  url?: string
  host?: string
  port?: string
  tags?: Array<string>
  expiresAt?: string | null
  remindDays?: number
  secrets: SecretPayload
}): Promise<{ item: CredentialMeta }> {
  return apiFetch('/items', { method: 'POST', body })
}

export function updateItemApi(
  id: string,
  patch: {
    vaultId?: string
    type?: CredentialType
    title?: string
    username?: string
    url?: string
    host?: string
    port?: string
    tags?: Array<string>
    expiresAt?: string | null
    remindDays?: number
    secrets?: Partial<{ [K in keyof SecretPayload]: string | null }>
  },
): Promise<{ item: CredentialMeta }> {
  return apiFetch(`/items/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  })
}

export function deleteItemApi(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/items/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function revealItemApi(
  id: string,
  body?: { action?: 'view' | 'copy'; field?: string },
): Promise<{ itemId: string; secrets: SecretPayload; auditedAt: string }> {
  return apiFetch(`/items/${encodeURIComponent(id)}/reveal`, {
    method: 'POST',
    body: body ?? { action: 'view' },
  })
}

export function fetchItemTotpApi(
  id: string,
  body?: { action?: 'totp' | 'copy' },
): Promise<{ itemId: string; totp: TotpResult }> {
  return apiFetch(`/items/${encodeURIComponent(id)}/totp`, {
    method: 'POST',
    body: body ?? { action: 'totp' },
  })
}

export function fetchAuditLogsApi(params?: {
  vaultId?: string
  action?: string
  keyword?: string
  limit?: number
}): Promise<{ items: Array<AuditLogEntry>; total: number }> {
  const qs = new URLSearchParams()
  if (params?.vaultId && params.vaultId !== 'all')
    qs.set('vaultId', params.vaultId)
  if (params?.action && params.action !== 'all') qs.set('action', params.action)
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  if (params?.limit) qs.set('limit', String(params.limit))
  const q = qs.toString()
  return apiFetch(`/audit${q ? `?${q}` : ''}`)
}

export function sendTestNotifyApi(): Promise<{
  sent: boolean
  botReady: boolean
  badgeCount: number
}> {
  return apiFetch('/settings/test-notify', { method: 'POST' })
}
