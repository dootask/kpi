import { Snowflake, ShieldAlert, AlertTriangle } from 'lucide-react'
import { useT } from '@/lib/i18n'
import type { Parcel } from '@/lib/types'

export function ParcelStatusPill({ status }: { status: string }) {
  const t = useT()
  const map: Record<string, { label: string; cls: string }> = {
    unclaimed: {
      label: t('待认领', 'Unclaimed'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    ready: {
      label: t('待领取', 'Ready'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    partial_picked: {
      label: t('部分领取', 'Partial'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    picked: {
      label: t('已领完', 'Picked'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    quarantined: {
      label: t('异常隔离', 'Quarantined'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    disputed: {
      label: t('错领纠纷', 'Disputed'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    returned: {
      label: t('已退回', 'Returned'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    },
    voided: {
      label: t('已作废', 'Voided'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    },
  }
  const item = map[status] ?? {
    label: status,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function OutboundStatusPill({ status }: { status: string }) {
  const t = useT()
  const map: Record<string, { label: string; cls: string }> = {
    requested: {
      label: t('已申请', 'Requested'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    received_at_desk: {
      label: t('前台已收件', 'At Desk'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    handed_to_carrier: {
      label: t('已交承运商', 'Dispatched'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    completed: {
      label: t('已完成', 'Completed'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    cancelled: {
      label: t('已取消', 'Cancelled'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    },
  }
  const item = map[status] ?? {
    label: status,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function ParcelFlags({ parcel }: { parcel: Parcel }) {
  const t = useT()
  if (!parcel.is_cold && !parcel.is_valuable && !parcel.is_damaged) return null
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {parcel.is_cold && (
        <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--info-soft)] px-1.5 text-[11px] font-medium text-[var(--info-text)] whitespace-nowrap">
          <Snowflake className="size-3 shrink-0" />
          <span>{t('冷藏', 'Cold')}</span>
        </span>
      )}
      {parcel.is_valuable && (
        <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-1.5 text-[11px] font-medium text-[var(--warning-text)] whitespace-nowrap">
          <ShieldAlert className="size-3 shrink-0" />
          <span>{t('贵重', 'Valuable')}</span>
        </span>
      )}
      {parcel.is_damaged && (
        <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-1.5 text-[11px] font-medium text-[var(--danger-text)] whitespace-nowrap">
          <AlertTriangle className="size-3 shrink-0" />
          <span>{t('破损', 'Damaged')}</span>
        </span>
      )}
    </span>
  )
}

export function CountBadge({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'primary' | 'danger' | 'warning'
}) {
  if (count <= 0) return null
  const cls =
    tone === 'primary'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : tone === 'danger'
        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
        : tone === 'warning'
          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${cls}`}
    >
      <span>{count > 99 ? '99+' : count}</span>
    </span>
  )
}
