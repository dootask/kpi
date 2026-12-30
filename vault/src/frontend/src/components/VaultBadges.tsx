import {
  FileText,
  Globe,
  KeyRound,
  Server,
  ShieldCheck,
} from 'lucide-react'
import { useLocale } from '#/lib/i18n'
import type {
  AuditAction,
  CredentialType,
  ExpiryStatus,
  PasswordStrength,
  VaultRole,
} from '#/lib/types'

export function CredentialTypeIcon({
  type,
  className = 'w-4 h-4',
}: {
  type: CredentialType
  className?: string
}) {
  switch (type) {
    case 'login':
      return <Globe className={className} />
    case 'api_key':
      return <KeyRound className={className} />
    case 'server':
      return <Server className={className} />
    case 'ssl_cert':
      return <ShieldCheck className={className} />
    case 'secure_note':
      return <FileText className={className} />
  }
}

export function CredentialTypeBadge({ type }: { type: CredentialType }) {
  const { t } = useLocale()
  const styles: Record<CredentialType, string> = {
    login: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    api_key: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    server: 'bg-[var(--fill)] text-[var(--text-2)]',
    ssl_cert: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    secure_note: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styles[type]}`}
    >
      <CredentialTypeIcon type={type} className="w-3 h-3 shrink-0" />
      {t(`type_${type}`)}
    </span>
  )
}

export function RoleBadge({ role }: { role: VaultRole }) {
  const { t } = useLocale()
  const cls: Record<VaultRole, string> = {
    admin: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    editor: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    viewer: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${cls[role]}`}
    >
      {t(`role_${role}`)}
    </span>
  )
}

export function StrengthBadge({ strength }: { strength: PasswordStrength }) {
  const { t } = useLocale()
  if (strength === 'none') return null
  const cls: Record<Exclude<PasswordStrength, 'none'>, string> = {
    weak: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    fair: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    good: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    strong: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  }
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls[strength]}`}
    >
      {t(`strength_${strength}`)}
    </span>
  )
}

export function ExpiryBadge({
  status,
  daysLeft,
  expiresAt,
}: {
  status: ExpiryStatus
  daysLeft: number | null
  expiresAt: string | null
}) {
  const { t } = useLocale()
  if (status === 'none' || !expiresAt) {
    return (
      <span className="text-xs text-[var(--text-3)] whitespace-nowrap">
        {t('expiryNone')}
      </span>
    )
  }
  if (status === 'expired') {
    return (
      <span className="inline-flex items-center rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-xs font-medium text-[var(--danger-text)] whitespace-nowrap">
        {t('expiryExpired', { days: Math.abs(daysLeft ?? 0) })}
      </span>
    )
  }
  if (status === 'expiring') {
    return (
      <span className="inline-flex items-center rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-xs font-medium text-[var(--warning-text)] whitespace-nowrap">
        {t('expirySoon', { days: Math.max(0, daysLeft ?? 0) })}
      </span>
    )
  }
  return (
    <span className="text-xs text-[var(--text-2)] whitespace-nowrap">
      {t('expiryOk', { date: expiresAt })}
    </span>
  )
}

export function AuditActionBadge({ action }: { action: AuditAction }) {
  const { t } = useLocale()
  let cls = 'bg-[var(--fill)] text-[var(--text-2)]'
  if (action === 'view' || action === 'copy' || action === 'totp') {
    cls = 'bg-[var(--info-soft)] text-[var(--info-text)]'
  } else if (action === 'create' || action === 'vault_create') {
    cls = 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
  } else if (action === 'delete' || action === 'vault_delete') {
    cls = 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
  } else if (action === 'member_change') {
    cls = 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
  }
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}
    >
      {t(`action_${action}`)}
    </span>
  )
}
