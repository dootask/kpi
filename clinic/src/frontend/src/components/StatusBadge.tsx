type Tone = 'primary' | 'info' | 'warning' | 'danger' | 'neutral'

const toneClass: Record<Tone, string> = {
  primary: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  info: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  warning: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  neutral: 'bg-[var(--fill)] text-[var(--text-2)]',
}

export function StatusBadge({
  label,
  tone = 'neutral',
  className = '',
}: {
  label: string
  tone?: Tone
  className?: string
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight ${toneClass[tone]} ${className}`}
    >
      {label}
    </span>
  )
}

export function toneForAppointmentStatus(status: string): Tone {
  switch (status) {
    case 'confirmed':
      return 'info'
    case 'checked_in':
      return 'warning'
    case 'in_progress':
      return 'primary'
    case 'completed':
      return 'primary'
    case 'no_show':
      return 'danger'
    case 'cancelled':
    case 'rescheduled':
      return 'neutral'
    default:
      return 'neutral'
  }
}

export function toneForQueueStatus(status: string): Tone {
  switch (status) {
    case 'called':
      return 'info'
    case 'in_consultation':
      return 'primary'
    case 'waiting':
      return 'warning'
    case 'passed':
      return 'danger'
    case 'completed':
      return 'primary'
    default:
      return 'neutral'
  }
}

export function toneForEncounterStatus(status: string): Tone {
  switch (status) {
    case 'signed':
      return 'primary'
    case 'amended':
      return 'info'
    case 'draft':
      return 'warning'
    default:
      return 'neutral'
  }
}
