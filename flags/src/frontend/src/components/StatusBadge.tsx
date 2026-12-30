import { useT } from '@/lib/i18n'
import type { EnvKey } from '@/lib/types'

export function StatusBadge({ status }: { status: string }) {
  const t = useT()
  const map: Record<string, { label: string; cls: string }> = {
    active: {
      label: t('statusActive'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    pending_review: {
      label: t('statusPendingReview'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    scheduled: {
      label: t('statusScheduled'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    killed: {
      label: t('statusKilled'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    paused: {
      label: t('statusPaused'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    draft: {
      label: t('statusDraft'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    },
    superseded: {
      label: t('statusSuperseded'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    },
    rejected: {
      label: t('statusRejected'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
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
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function EnvBadge({ env }: { env: EnvKey }) {
  const t = useT()
  if (env === 'prod') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold leading-none text-[var(--danger-text)]">
        <span className="size-1.5 rounded-full bg-[var(--danger)]" />
        {t('envProd')} · PROD
      </span>
    )
  }
  if (env === 'staging') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium leading-none text-[var(--warning-text)]">
        <span className="size-1.5 rounded-full bg-[var(--warning)]" />
        {t('envStaging')}
      </span>
    )
  }
  return (
    <span className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--info-soft)] px-2 text-[11px] font-medium leading-none text-[var(--info-text)]">
      <span className="size-1.5 rounded-full bg-[var(--info)]" />
      {t('envDev')}
    </span>
  )
}

export function CountPill({
  count,
  tone = 'warning',
}: {
  count: number
  tone?: 'warning' | 'danger' | 'primary' | 'neutral'
}) {
  if (count <= 0) return null
  const toneCls =
    tone === 'danger'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : tone === 'primary'
        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
        : tone === 'neutral'
          ? 'bg-[var(--fill)] text-[var(--text-2)]'
          : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${toneCls}`}
    >
      <span>{count}</span>
    </span>
  )
}
