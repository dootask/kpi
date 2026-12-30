import { useI18n } from '@/lib/i18n'

type Tone = 'primary' | 'info' | 'warning' | 'danger' | 'neutral'

const TONE_CLASS: Record<Tone, string> = {
  primary: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  info: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  warning: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  neutral: 'bg-[var(--fill)] text-[var(--text-2)]',
}

export function StatusPill({
  label,
  tone = 'neutral',
}: {
  label: string
  tone?: Tone
}) {
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${TONE_CLASS[tone]}`}
    >
      {label}
    </span>
  )
}

export function SessionStatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  switch (status) {
    case 'planned':
      return <StatusPill label={t('计划中', 'Planned')} tone="neutral" />
    case 'published':
      return <StatusPill label={t('已发布', 'Published')} tone="info" />
    case 'in_progress':
      return <StatusPill label={t('上课中', 'In Progress')} tone="warning" />
    case 'attendance_pending':
      return (
        <StatusPill label={t('待确认消课', 'Pending Settle')} tone="warning" />
      )
    case 'settled':
      return <StatusPill label={t('已结算', 'Settled')} tone="primary" />
    case 'cancelled':
      return <StatusPill label={t('已取消', 'Cancelled')} tone="danger" />
    case 'rescheduled':
      return <StatusPill label={t('已调课', 'Rescheduled')} tone="neutral" />
    default:
      return <StatusPill label={status} tone="neutral" />
  }
}

export function AttendanceStatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  switch (status) {
    case 'settled':
      return <StatusPill label={t('已结算', 'Settled')} tone="primary" />
    case 'settlement_pending':
      return (
        <StatusPill label={t('待结算(欠额)', 'Pending Settle')} tone="danger" />
      )
    case 'submitted':
      return <StatusPill label={t('已提交', 'Submitted')} tone="info" />
    case 'confirmed':
      return <StatusPill label={t('已确认', 'Confirmed')} tone="info" />
    default:
      return <StatusPill label={t('未点名', 'Unmarked')} tone="neutral" />
  }
}

export function AttendanceResultLabel({ result }: { result: string }) {
  const { t } = useI18n()
  switch (result) {
    case 'present':
      return <span>{t('正常出勤', 'Present')}</span>
    case 'late':
      return <span>{t('迟到', 'Late')}</span>
    case 'early_leave':
      return <span>{t('早退', 'Early Leave')}</span>
    case 'excused_leave':
      return <span>{t('批准请假', 'Excused Leave')}</span>
    case 'unexcused_absent':
      return <span>{t('未请假缺席', 'Unexcused Absent')}</span>
    case 'makeup_present':
      return <span>{t('补课出勤', 'Makeup Present')}</span>
    default:
      return <span>{result || '—'}</span>
  }
}

export function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none text-[var(--danger-text)] tabular-nums">
      <span>{count}</span>
    </span>
  )
}

export function formatSessionRange(
  startIso: string,
  endIso: string,
  tz = 'Asia/Shanghai',
): string {
  try {
    const s = new Date(startIso)
    const e = new Date(endIso)
    const dStr = new Intl.DateTimeFormat('zh-CN', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
    }).format(s)
    const t1 = new Intl.DateTimeFormat('zh-CN', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(s)
    const t2 = new Intl.DateTimeFormat('zh-CN', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(e)
    return `${dStr} ${t1}–${t2}`
  } catch {
    return `${startIso} – ${endIso}`
  }
}

export function formatMinutesAsLessons(minutes: number, std = 45): string {
  const s = std > 0 ? std : 45
  const val = Math.round((minutes / s) * 10) / 10
  return Number.isInteger(val) ? `${val}` : val.toFixed(1)
}
