import { useT } from '@/lib/i18n'

export function CountBadge({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'primary' | 'warning' | 'danger'
}) {
  const cls =
    tone === 'danger'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : tone === 'warning'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : tone === 'primary'
          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${cls}`}
    >
      <span>{count}</span>
    </span>
  )
}

export function StatusPill({ status }: { status: string }) {
  const t = useT()
  const map: Record<string, { label: string; cls: string }> = {
    draft: {
      label: t('草稿', 'Draft'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    reviewing: {
      label: t('待复核', 'Reviewing'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    approved: {
      label: t('已批准', 'Approved'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    active: {
      label: t('生效中', 'Active'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    superseded: {
      label: t('历史版', 'Superseded'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    },
    open: {
      label: t('开放录入', 'Open'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    reconciling: {
      label: t('对账差异中', 'Reconciling'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    closed: {
      label: t('已结账冻结', 'Closed'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    included: {
      label: t('已计入耗用', 'Included'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    blocked: {
      label: t('待映射阻断', 'Blocked'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    needs_investigation: {
      label: t('需调查', 'Investigate'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    reviewed: {
      label: t('已复核', 'Reviewed'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    pending: {
      label: t('无异常', 'Balanced'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
  }
  const info = map[status] ?? {
    label: status,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight ${info.cls}`}
    >
      {info.label}
    </span>
  )
}

export function OrderKindPill({ kind }: { kind: string }) {
  const t = useT()
  const map: Record<string, { label: string; cls: string }> = {
    normal: {
      label: t('正常出餐', 'Normal'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    refund_after_prep: {
      label: t('已出餐退款(计耗)', 'Post-prep Refund'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    cancel_before_prep: {
      label: t('未制作取消(0耗)', 'Pre-prep Cancel'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    complimentary: {
      label: t('赠餐(计耗)', 'Complimentary'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
  }
  const info = map[kind] ?? {
    label: kind,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight ${info.cls}`}
    >
      {info.label}
    </span>
  )
}
