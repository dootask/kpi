import { cn } from '@/lib/utils'
import { t, type Lang } from '@/lib/i18n'

interface StatusBadgeProps {
  status: string
  lang: Lang
  className?: string
}

export function StatusBadge({ status, lang, className }: StatusBadgeProps) {
  let label = status
  let style = 'bg-[var(--fill)] text-[var(--text-2)]'

  switch (status) {
    case 'approved':
      label = t(lang, 'statusApproved')
      style = 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      break
    case 'pending_review':
      label = t(lang, 'statusPendingReview')
      style = 'bg-[var(--info-soft)] text-[var(--info-text)]'
      break
    case 'needs_update':
      label = t(lang, 'statusNeedsUpdate')
      style = 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
      break
    case 'rejected':
      label = t(lang, 'statusRejected')
      style = 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      break
    case 'draft':
      label = t(lang, 'statusDraft')
      style = 'bg-[var(--violet-soft)] text-[var(--violet-text)]'
      break
    case 'deprecated':
      label = t(lang, 'statusDeprecated')
      style = 'bg-[var(--fill)] text-[var(--text-3)]'
      break
    case 'untranslated':
    default:
      label = t(lang, 'statusUntranslated')
      style = 'bg-[var(--fill)] text-[var(--text-3)]'
      break
  }

  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none',
        style,
        className,
      )}
    >
      {label}
    </span>
  )
}
