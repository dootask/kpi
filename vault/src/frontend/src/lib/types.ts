export type VaultRole = 'viewer' | 'editor' | 'admin'
export type MemberTargetType = 'user' | 'department'

export type CredentialType =
  | 'login'
  | 'api_key'
  | 'server'
  | 'ssl_cert'
  | 'secure_note'

export type PasswordStrength = 'none' | 'weak' | 'fair' | 'good' | 'strong'
export type ExpiryStatus = 'none' | 'ok' | 'expiring' | 'expired'

export type AuditAction =
  | 'view'
  | 'copy'
  | 'totp'
  | 'create'
  | 'update'
  | 'delete'
  | 'member_change'
  | 'vault_create'
  | 'vault_update'
  | 'vault_delete'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  level: number
  memberCount: number
  totalCount: number
}

export interface AuthUser {
  userid: number
  nickname: string
  email?: string
  avatar?: string
  departments: Array<number>
  isGlobalAdmin: boolean
}

export interface VaultItem {
  id: string
  name: string
  description: string
  color: string
  myRole: VaultRole
  itemCount: number
  expiringCount: number
  memberCount: number
  createdBy: number | null
  createdAt: string
  updatedAt: string
}

export interface VaultMember {
  id: string
  vaultId: string
  targetType: MemberTargetType
  targetId: number
  targetName: string
  targetAvatar: string
  role: VaultRole
  addedBy: number | null
  createdAt: string
}

/**
 * 凭据加密载荷（绝不直接出现在列表接口或数据库明文列中）
 */
export interface SecretPayload {
  password?: string
  apiKey?: string
  totpSecret?: string
  privateKey?: string
  certificate?: string
  passphrase?: string
  notes?: string
}

/**
 * 凭据列表与详情元数据（零明文敏感字段）
 */
export interface CredentialMeta {
  id: string
  vaultId: string
  vaultName: string
  vaultColor: string
  myRole: VaultRole
  type: CredentialType
  title: string
  username: string
  url: string
  host: string
  port: string
  tags: Array<string>
  hasTotp: boolean
  hasPassword: boolean
  hasApiKey: boolean
  hasPrivateKey: boolean
  hasCertificate: boolean
  hasNotes: boolean
  passwordStrength: PasswordStrength
  expiresAt: string | null
  remindDays: number
  expiryStatus: ExpiryStatus
  daysLeft: number | null
  createdBy: number | null
  updatedBy: number | null
  createdAt: string
  updatedAt: string
}

export interface TotpResult {
  code: string
  period: number
  remainingSeconds: number
  digits: number
  algorithm: string
  issuer?: string
  account?: string
}

export interface AuditLogEntry {
  id: string
  vaultId: string | null
  vaultName: string
  itemId: string | null
  itemTitle: string
  action: AuditAction
  detail: string
  actorId: number | null
  actorName: string
  actorAvatar: string
  createdAt: string
}
