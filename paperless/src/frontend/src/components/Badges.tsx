import { Lock, Shield, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useI18n, type I18nKey } from '@/lib/i18n'
import type { CustodyStatus, DocStatus, OCRStatus, SecurityLevel } from '@/lib/types'

export function SecurityBadge({ level }: { level: SecurityLevel }) {
  const { t } = useI18n()
  const styles: Record<SecurityLevel, string> = {
    public: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    internal: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    confidential: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    secret: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  const Icon =
    level === 'secret'
      ? Lock
      : level === 'confidential'
        ? ShieldAlert
        : level === 'public'
          ? ShieldCheck
          : Shield
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ${styles[level] ?? styles.internal}`}
    >
      <Icon className="h-3 w-3 shrink-0" />
      <span>{t(`sec_${level}` as I18nKey)}</span>
    </span>
  )
}

export function DocStatusBadge({ status }: { status: DocStatus }) {
  const { t } = useI18n()
  const styles: Record<DocStatus, string> = {
    inbox: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    pending_review: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    active: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    superseded: 'bg-[var(--fill)] text-[var(--text-2)]',
    expired: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    archived: 'bg-[var(--fill)] text-[var(--text-3)]',
  }
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ${styles[status] ?? styles.active}`}
    >
      {t(`status_${status}` as I18nKey)}
    </span>
  )
}

export function CustodyBadge({ status }: { status: CustodyStatus }) {
  const { t } = useI18n()
  const styles: Record<CustodyStatus, string> = {
    in_cabinet: 'bg-[var(--fill)] text-[var(--text-2)]',
    checked_out: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    pending_inspect: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    lost: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    destroyed: 'bg-[var(--fill)] text-[var(--text-3)] line-through',
  }
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ${styles[status] ?? styles.in_cabinet}`}
    >
      {t(`cust_${status}` as I18nKey)}
    </span>
  )
}

export function OCRBadge({
  indexed,
  total,
  status,
}: {
  indexed: number
  total: number
  status: OCRStatus
}) {
  const cls =
    status === 'complete'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : status === 'partial'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : 'bg-[var(--fill)] text-[var(--text-3)]'
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-none tabular-nums ${cls}`}
    >
      <span>
        OCR {indexed}/{Math.max(1, total)}
      </span>
    </span>
  )
}

export function ExpiryBadge({
  expiryDate,
  isPermanent,
  daysUntilExpiry,
}: {
  expiryDate: string
  isPermanent: boolean
  daysUntilExpiry: number | null
}) {
  const { t } = useI18n()
  if (isPermanent) {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--text-2)]">
        {t('permanent')}
      </span>
    )
  }
  if (!expiryDate) {
    return <span className="text-xs text-[var(--text-3)]">—</span>
  }
  if (daysUntilExpiry !== null && daysUntilExpiry < 0) {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--danger-text)] tabular-nums">
        {t('daysOverdue')} {Math.abs(daysUntilExpiry)}
        {t('daysUnit')}
      </span>
    )
  }
  if (daysUntilExpiry !== null && daysUntilExpiry <= 7) {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--danger-text)] tabular-nums">
        {daysUntilExpiry}
        {t('daysLeft')}
      </span>
    )
  }
  if (daysUntilExpiry !== null && daysUntilExpiry <= 30) {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--warning-text)] tabular-nums">
        {daysUntilExpiry}
        {t('daysLeft')}
      </span>
    )
  }
  return (
    <span className="whitespace-nowrap text-xs text-[var(--text-2)] tabular-nums">
      {expiryDate}
    </span>
  )
}
