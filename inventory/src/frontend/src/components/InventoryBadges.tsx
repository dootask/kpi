import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CheckCircle2,
  ClipboardCheck,
  TrendingUp,
} from 'lucide-react'
import {
  getCachedUserProfile,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { LedgerType, OrderType, PartnerType } from '@/lib/types'

export function OrderTypeBadge({ type }: { type: OrderType | LedgerType }) {
  const { t } = useLocale()
  if (type === 'purchase_in') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
        <ArrowDownToLine className="h-3 w-3" />
        {t('orderPurchaseIn')}
      </span>
    )
  }
  if (type === 'sale_out') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
        <ArrowUpFromLine className="h-3 w-3" />
        {t('orderSaleOut')}
      </span>
    )
  }
  if (type === 'transfer' || type === 'transfer_in' || type === 'transfer_out') {
    const label =
      type === 'transfer_out'
        ? t('ledgerTransferOut')
        : type === 'transfer_in'
          ? t('ledgerTransferIn')
          : t('orderTransfer')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--purple-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--purple-text)]">
        <ArrowLeftRight className="h-3 w-3" />
        {label}
      </span>
    )
  }
  if (type === 'stocktake_gain') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
        <TrendingUp className="h-3 w-3" />
        {t('ledgerStocktakeGain')}
      </span>
    )
  }
  if (type === 'stocktake_loss') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
        <AlertTriangle className="h-3 w-3" />
        {t('ledgerStocktakeLoss')}
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
      <ClipboardCheck className="h-3 w-3" />
      {t('orderStocktake')}
    </span>
  )
}

export function StockStatusBadge({
  isLowStock,
  isOverStock,
}: {
  isLowStock: boolean
  isOverStock: boolean
}) {
  const { t } = useLocale()
  if (isLowStock) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
        <AlertTriangle className="h-3 w-3" />
        {t('statusLow')}
      </span>
    )
  }
  if (isOverStock) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
        <AlertTriangle className="h-3 w-3" />
        {t('statusOver')}
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
      <CheckCircle2 className="h-3 w-3" />
      {t('statusNormal')}
    </span>
  )
}

export function PartnerTypeBadge({ type }: { type: PartnerType }) {
  const { t } = useLocale()
  if (type === 'supplier') {
    return (
      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
        {t('supplier')}
      </span>
    )
  }
  if (type === 'customer') {
    return (
      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
        {t('customer')}
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--purple-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--purple-text)]">
      {t('bothPartner')}
    </span>
  )
}

export function UserChip({
  userid,
  name,
  avatar,
  size = 'sm',
}: {
  userid?: number
  name: string
  avatar?: string
  size?: 'xs' | 'sm'
}) {
  const [, setTick] = useState(0)
  const [imgErr, setImgErr] = useState(false)

  useEffect(() => {
    if (!userid || userid <= 0) return
    requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((v) => v + 1))
  }, [userid])

  const cached = userid && userid > 0 ? getCachedUserProfile(userid) : undefined
  const resolvedName = name || cached?.nickname || (userid ? `用户#${userid}` : '-')
  const resolvedAvatar = avatar || cached?.avatar || ''
  const initial = (resolvedName.trim().slice(0, 1) || '?').toUpperCase()
  const dim = size === 'xs' ? 'h-4 w-4 text-[9px]' : 'h-5 w-5 text-[10px]'

  const inner = (
    <>
      {resolvedAvatar && !imgErr ? (
        <img
          src={resolvedAvatar}
          alt={resolvedName}
          onError={() => setImgErr(true)}
          className={`${dim} shrink-0 rounded-full object-cover`}
        />
      ) : (
        <span
          className={`${dim} inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]`}
        >
          {initial}
        </span>
      )}
      <span className="truncate whitespace-nowrap text-xs text-[var(--text-2)]">
        {resolvedName}
      </span>
    </>
  )

  if (userid && userid > 0) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void openUserCardSafe(userid)
        }}
        className="inline-flex max-w-[160px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full py-0.5 pr-1.5 pl-0.5 transition hover:bg-[var(--fill-hover)]"
      >
        {inner}
      </button>
    )
  }

  return (
    <span className="inline-flex max-w-[160px] shrink-0 items-center gap-1.5 whitespace-nowrap">
      {inner}
    </span>
  )
}
