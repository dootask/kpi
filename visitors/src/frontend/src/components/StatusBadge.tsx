import { useLocale } from '@/lib/i18n'
import type { VisitStatus } from '@/lib/types'

export function VisitStatusBadge({ status }: { status: VisitStatus }) {
  const { t } = useLocale()
  const config: Record<
    VisitStatus,
    { label: string; bg: string; text: string; dot: string }
  > = {
    pending: {
      label: t('statusPending'),
      bg: 'bg-[var(--warning-soft)]',
      text: 'text-[var(--warning-text)]',
      dot: 'bg-[var(--warning)]',
    },
    approved: {
      label: t('statusApproved'),
      bg: 'bg-[var(--info-soft)]',
      text: 'text-[var(--info-text)]',
      dot: 'bg-[var(--info)]',
    },
    checked_in: {
      label: t('statusCheckedIn'),
      bg: 'bg-[var(--primary-soft)]',
      text: 'text-[var(--primary-text)]',
      dot: 'bg-[var(--brand)]',
    },
    checked_out: {
      label: t('statusCheckedOut'),
      bg: 'bg-[var(--fill)]',
      text: 'text-[var(--text-2)]',
      dot: 'bg-[var(--text-3)]',
    },
    rejected: {
      label: t('statusRejected'),
      bg: 'bg-[var(--danger-soft)]',
      text: 'text-[var(--danger-text)]',
      dot: 'bg-[var(--danger)]',
    },
    cancelled: {
      label: t('statusCancelled'),
      bg: 'bg-[var(--fill)]',
      text: 'text-[var(--text-3)]',
      dot: 'bg-[var(--text-4)]',
    },
  }
  const c = config[status] ?? config.approved
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-5 whitespace-nowrap shrink-0 ${c.bg} ${c.text}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${c.dot}`} />
      <span>{c.label}</span>
    </span>
  )
}

export function NdaStatusBadge({
  requireNda,
  ndaSigned,
}: {
  requireNda: boolean
  ndaSigned: boolean
}) {
  const { t } = useLocale()
  if (!requireNda) {
    return (
      <span className="inline-flex items-center rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-3)] whitespace-nowrap shrink-0">
        {t('ndaNotRequired')}
      </span>
    )
  }
  if (ndaSigned) {
    return (
      <span className="inline-flex items-center rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)] whitespace-nowrap shrink-0">
        {t('ndaSigned')}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)] whitespace-nowrap shrink-0">
      {t('ndaPending')}
    </span>
  )
}
