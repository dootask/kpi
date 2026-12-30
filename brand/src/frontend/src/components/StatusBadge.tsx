import { useI18n } from '@/lib/i18n'

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'

const TONE_CLASS: Record<Tone, string> = {
  success: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  warning: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  info: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  neutral: 'bg-[var(--fill)] text-[var(--text-2)]',
}

const STATUS_MAP: Record<string, { zh: string; en: string; tone: Tone }> = {
  active: { zh: '生效中', en: 'Active', tone: 'success' },
  published: { zh: '已发布', en: 'Published', tone: 'success' },
  verified: { zh: '已核验', en: 'Verified', tone: 'success' },
  ready: { zh: '已就绪', en: 'Ready', tone: 'success' },
  approved: { zh: '已批准', en: 'Approved', tone: 'info' },
  reviewing: { zh: '审核中', en: 'Reviewing', tone: 'info' },
  processing: { zh: '处理中', en: 'Processing', tone: 'info' },
  queued: { zh: '排队中', en: 'Queued', tone: 'neutral' },
  draft: { zh: '草稿', en: 'Draft', tone: 'neutral' },
  superseded: { zh: '已替代', en: 'Superseded', tone: 'neutral' },
  archived: { zh: '已归档', en: 'Archived', tone: 'neutral' },
  returned: { zh: '已退回', en: 'Returned', tone: 'warning' },
  expiring_soon: { zh: '即将到期', en: 'Expiring', tone: 'warning' },
  unverified: { zh: '待复核', en: 'Unverified', tone: 'warning' },
  font_internal_only: { zh: '仅内部席位', en: 'Internal Only', tone: 'info' },
  expired: { zh: '已过期', en: 'Expired', tone: 'danger' },
  revoked: { zh: '已撤销', en: 'Revoked', tone: 'danger' },
  withdrawn: { zh: '已撤回', en: 'Withdrawn', tone: 'danger' },
  exhausted: { zh: '次数已尽', en: 'Exhausted', tone: 'danger' },
  failed: { zh: '失败', en: 'Failed', tone: 'danger' },
  high: { zh: '高风险', en: 'High', tone: 'danger' },
  medium: { zh: '中风险', en: 'Medium', tone: 'warning' },
  low: { zh: '提示', en: 'Low', tone: 'info' },
}

export function StatusBadge({
  status,
  label,
  tone,
}: {
  status: string
  label?: string
  tone?: Tone
}) {
  const { locale } = useI18n()
  const meta = STATUS_MAP[status] ?? { zh: status, en: status, tone: 'neutral' }
  const resolvedTone = tone ?? meta.tone
  const text = label ?? (locale === 'zh' ? meta.zh : meta.en)
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 ${TONE_CLASS[resolvedTone]}`}
    >
      {text}
    </span>
  )
}
