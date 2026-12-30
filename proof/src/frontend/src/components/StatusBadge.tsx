import { useI18n } from '@/lib/i18n'

export function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  const map: Record<string, { label: string; cls: string }> = {
    ready: {
      label: t('statusReady'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    draft: {
      label: t('statusDraft'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    in_review: {
      label: t('statusInReview'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    changes_requested: {
      label: t('statusChanges'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    approved: {
      label: t('statusApproved'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    locked: {
      label: t('statusLocked'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)] font-semibold',
    },
    archived: {
      label: t('statusArchived'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    },
  }
  const item = map[status] ?? {
    label: status,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${item.cls}`}
    >
      {item.label}
    </span>
  )
}
