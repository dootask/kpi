import { useI18n } from '#/lib/i18n'
import type { DeliveryStatus, ProviderType } from '#/lib/types'

const PROVIDER_SHORT_NAMES: Record<ProviderType, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  gitea: 'Gitea',
  sentry: 'Sentry',
  prometheus: 'Prometheus',
  jenkins: 'Jenkins',
  yunxiao: '云效/Coding',
  aliyun_cms: '阿里云监控',
  tencent_monitor: '腾讯云监控',
  generic: 'JSON',
}

export function ProviderBadge({ provider }: { provider: ProviderType }) {
  const toneMap: Record<ProviderType, string> = {
    github: 'bg-fill text-foreground',
    gitlab: 'bg-warning-soft text-warning-text',
    gitea: 'bg-primary-soft text-primary-text',
    jenkins: 'bg-danger-soft text-danger-text',
    yunxiao: 'bg-info-soft text-info-text',
    sentry: 'bg-danger-soft text-danger-text',
    prometheus: 'bg-warning-soft text-warning-text',
    aliyun_cms: 'bg-warning-soft text-warning-text',
    tencent_monitor: 'bg-info-soft text-info-text',
    generic: 'bg-fill text-text-2',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium ${toneMap[provider]}`}
    >
      {PROVIDER_SHORT_NAMES[provider] ?? provider}
    </span>
  )
}

export function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  const { t } = useI18n()
  const map: Record<DeliveryStatus, { label: string; cls: string }> = {
    success: {
      label: t('statusSuccess'),
      cls: 'bg-primary-soft text-primary-text',
    },
    partial: {
      label: t('statusPartial'),
      cls: 'bg-warning-soft text-warning-text',
    },
    failed: {
      label: t('statusFailed'),
      cls: 'bg-danger-soft text-danger-text',
    },
    skipped: {
      label: t('statusSkipped'),
      cls: 'bg-fill text-text-2',
    },
    rejected: {
      label: t('statusRejected'),
      cls: 'bg-danger-soft text-danger-text',
    },
    aggregated: {
      label: t('statusAggregated'),
      cls: 'bg-warning-soft text-warning-text',
    },
    suppressed: {
      label: t('statusSuppressed'),
      cls: 'bg-fill text-text-2',
    },
  }
  const item = map[status] ?? map.skipped
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
