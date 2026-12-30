import { useI18n } from '@/lib/i18n'

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'

const TONE_CLASS: Record<Tone, string> = {
  success: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  warning: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  info: 'bg-[var(--info-soft)] text-[var(--info-text)]',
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

export function CountBadge({ count }: { count: number }) {
  return (
    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill-strong)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text)]">
      <span>{count}</span>
    </span>
  )
}

export function PolicyStatusBadge({ status }: { status: string }) {
  const { locale } = useI18n()
  const map: Record<string, { zh: string; en: string; tone: Tone }> = {
    draft: { zh: '草稿待核', en: 'Draft', tone: 'neutral' },
    verified: { zh: '已核对', en: 'Verified', tone: 'info' },
    active: { zh: '保障中', en: 'Active', tone: 'success' },
    expired: { zh: '已届满', en: 'Expired', tone: 'warning' },
    cancelled: { zh: '已取消', en: 'Cancelled', tone: 'danger' },
  }
  const hit = map[status] ?? { zh: status, en: status, tone: 'neutral' as Tone }
  return <StatusPill label={locale === 'zh' ? hit.zh : hit.en} tone={hit.tone} />
}

export function ClaimStatusBadge({
  status,
  closureType,
}: {
  status: string
  closureType?: string
}) {
  const { locale } = useI18n()
  if (status === 'closed') {
    if (closureType === 'denied') {
      return (
        <StatusPill
          label={locale === 'zh' ? '拒赔结案' : 'Closed (Denied)'}
          tone="danger"
        />
      )
    }
    if (closureType === 'withdrawn') {
      return (
        <StatusPill
          label={locale === 'zh' ? '撤案结案' : 'Closed (Withdrawn)'}
          tone="neutral"
        />
      )
    }
    return (
      <StatusPill
        label={locale === 'zh' ? '赔付结案' : 'Closed (Settled)'}
        tone="success"
      />
    )
  }
  const map: Record<string, { zh: string; en: string; tone: Tone }> = {
    draft: { zh: '草稿', en: 'Draft', tone: 'neutral' },
    reported: { zh: '已报案', en: 'Reported', tone: 'info' },
    collecting: { zh: '收集中', en: 'Collecting', tone: 'info' },
    submitted: { zh: '已提交', en: 'Submitted', tone: 'info' },
    supplementing: { zh: '补件中', en: 'Supplementing', tone: 'warning' },
    assessing: { zh: '核赔中', en: 'Assessing', tone: 'info' },
    offered: { zh: '已出核赔', en: 'Offered', tone: 'warning' },
    accepted: { zh: '已确认核赔', en: 'Accepted', tone: 'success' },
    paying: { zh: '待到账', en: 'Paying', tone: 'warning' },
    settled: { zh: '已结清待归档', en: 'Settled', tone: 'success' },
    disputed: { zh: '争议复议', en: 'Disputed', tone: 'danger' },
    denied: { zh: '拟拒赔', en: 'Denied', tone: 'danger' },
    withdrawn: { zh: '已撤案', en: 'Withdrawn', tone: 'neutral' },
    reopened: { zh: '复开处理', en: 'Reopened', tone: 'warning' },
  }
  const hit = map[status] ?? { zh: status, en: status, tone: 'neutral' as Tone }
  return <StatusPill label={locale === 'zh' ? hit.zh : hit.en} tone={hit.tone} />
}

export function DeadlineStatusBadge({ status }: { status: string }) {
  const { locale } = useI18n()
  const map: Record<string, { zh: string; en: string; tone: Tone }> = {
    due: { zh: '待履约', en: 'Due', tone: 'info' },
    extended: { zh: '已延期留痕', en: 'Extended', tone: 'warning' },
    overdue: { zh: '已逾期', en: 'Overdue', tone: 'danger' },
    fulfilled: { zh: '已完成', en: 'Fulfilled', tone: 'success' },
  }
  const hit = map[status] ?? { zh: status, en: status, tone: 'neutral' as Tone }
  return <StatusPill label={locale === 'zh' ? hit.zh : hit.en} tone={hit.tone} />
}
