import { useEffect, useState } from 'react'
import {
  getCachedUserProfile,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'

const AVATAR_TONES = [
  'bg-[#3B8E5C] text-white',
  'bg-[#2F7AE5] text-white',
  'bg-[#C98419] text-white',
  'bg-[#7B61FF] text-white',
  'bg-[#D9473F] text-white',
]

export function UserAvatar({
  userid,
  name,
  size = 20,
  clickable = false,
}: {
  userid: number
  name: string
  size?: 20 | 24 | 28
  clickable?: boolean
}) {
  const [, setTick] = useState(0)

  useEffect(() => {
    if (userid > 0) requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((n) => n + 1))
  }, [userid])

  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const avatar = cached?.avatar || ''
  const displayName = name || cached?.nickname || (userid > 0 ? `#${userid}` : '?')
  const initial = displayName.trim().slice(0, 1).toUpperCase() || '?'
  const tone = AVATAR_TONES[Math.abs(userid || displayName.length) % AVATAR_TONES.length]
  const sizeClass =
    size === 28 ? 'size-7 text-xs' : size === 24 ? 'size-6 text-[11px]' : 'size-5 text-[10px]'

  const node = avatar ? (
    <img
      src={avatar}
      alt={displayName}
      className={`${sizeClass} shrink-0 rounded-full object-cover`}
    />
  ) : (
    <span
      className={`${sizeClass} ${tone} inline-flex shrink-0 items-center justify-center rounded-full font-semibold leading-none select-none`}
    >
      {initial}
    </span>
  )

  if (clickable && userid > 0) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void openUserCardSafe(userid)
        }}
        className="inline-flex items-center gap-1.5 text-left hover:underline"
      >
        {node}
        <span className="truncate">{displayName}</span>
      </button>
    )
  }

  return node
}

export function ShiftStatusBadge({ status }: { status: string }) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    open: {
      label: t('当班中', 'Open'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    counting: {
      label: t('盲盘中', 'Blind Counting'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    awaiting_review: {
      label: t('待差异复核', 'Awaiting Review'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    closed: {
      label: t('已关班', 'Closed'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    planned: {
      label: t('未开班', 'Planned'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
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
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function EntryKindBadge({ kind }: { kind: string }) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    receipt: {
      label: t('收现', 'Receipt'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    float_in: {
      label: t('备用金补入', 'Float In'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    transfer_in: {
      label: t('移交收款', 'Transfer In'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    refund: {
      label: t('现金退款', 'Refund'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    cash_payout: {
      label: t('现金支付', 'Cash Payout'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    safe_drop: {
      label: t('保险箱缴存', 'Safe Drop'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    transfer_out: {
      label: t('移交发出', 'Transfer Out'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    reversal: {
      label: t('错账冲正', 'Reversal'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    adjustment: {
      label: t('盘盈盘亏调整', 'Adjustment'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    amendment: {
      label: t('已关班补正', 'Amendment'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
  }
  const item = map[kind] ?? {
    label: kind,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function TransferStatusBadge({ status }: { status: string }) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    draft: {
      label: t('草稿', 'Draft'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    sent: {
      label: t('在途待签收', 'In Transit'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    partially_received: {
      label: t('部分接收·余款在途', 'Partial · In Transit'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    received: {
      label: t('已全额接收', 'Received'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    returning: {
      label: t('退回中', 'Returning'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    returned: {
      label: t('已退回源箱', 'Returned'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    disposition_pending: {
      label: t('待定损复核', 'Loss Pending'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    closed: {
      label: t('已结清守恒', 'Settled'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
  }
  const item = map[status] ?? {
    label: status,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function ReviewStatusBadge({ status }: { status: string }) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    pending: {
      label: t('待独立复核', 'Pending Review'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    open: {
      label: t('未解释待查', 'Open'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    investigating: {
      label: t('核查审批中', 'Investigating'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    approved: {
      label: t('已复核入账', 'Approved'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    approved_adjustment: {
      label: t('已批准调整', 'Adjusted'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    resolved: {
      label: t('已处理', 'Resolved'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    rejected: {
      label: t('已驳回', 'Rejected'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
  }
  const item = map[status] ?? {
    label: status,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ${item.cls}`}
    >
      {item.label}
    </span>
  )
}
