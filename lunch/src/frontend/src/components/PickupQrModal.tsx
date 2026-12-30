import { Copy, UserCheck } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { QrCodeImage } from '@/components/QrCodeImage'
import { useI18n, mealTypeText, orderStatusText } from '@/lib/i18n'
import type { OrderRecord } from '@/lib/types'
import { copyToClipboard, showToast } from '@/lib/dootask'
import { formatYuan } from '@/lib/utils'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface PickupQrModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: OrderRecord | null
  onDelegateClick?: (order: OrderRecord) => void
}

export function PickupQrModal({
  open,
  onOpenChange,
  order,
  onDelegateClick,
}: PickupQrModalProps) {
  const { isZh } = useI18n()
  const displayOrder = useFrozenSnapshot(order, open)

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={isZh ? '取餐凭证码' : 'Pickup Code'}
      description={
        displayOrder
          ? `${displayOrder.serviceDate} · ${mealTypeText(displayOrder.mealType, isZh)} · ${displayOrder.pickupPointName}`
          : undefined
      }
      maxWidthClassName="max-w-md"
    >
      {displayOrder && (
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-[var(--block-2)] p-5">
            <QrCodeImage
              value={displayOrder.pickupCode}
              size={180}
              alt={displayOrder.pickupCode}
            />
            <div className="flex items-center gap-2">
              <span className="font-mono text-2xl font-bold tracking-wider text-[var(--text)] tabular-nums">
                {displayOrder.pickupCode}
              </span>
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyToClipboard(displayOrder.pickupCode)
                  await showToast(
                    ok ? 'success' : 'error',
                    ok ? (isZh ? '取餐码已复制' : 'Copied') : isZh ? '复制失败' : 'Failed',
                  )
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] ln-hover-fill"
                aria-label="Copy"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
            <span className="inline-flex items-center rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--primary-text)]">
              {orderStatusText(displayOrder.status, isZh)}
            </span>
          </div>

          <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
              <span>{isZh ? '餐品明细' : 'Portions'}</span>
              <span className="tabular-nums font-medium text-[var(--text)]">
                {formatYuan(displayOrder.totalPriceCents)}
              </span>
            </div>
            <div className="space-y-1.5">
              {displayOrder.portions.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <span className="min-w-0 truncate text-[var(--text)]">
                    {p.itemName}
                    {p.optionSelected ? ` · ${p.optionSelected}` : ''}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      p.status === 'picked'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)]'
                    }`}
                  >
                    {p.status === 'picked'
                      ? isZh
                        ? '已领'
                        : 'Picked'
                      : isZh
                        ? '待取'
                        : 'Pending'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {displayOrder.delegateUserid > 0 && (
            <div className="flex items-center gap-2 rounded-xl bg-[var(--info-soft)] px-3 py-2 text-xs text-[var(--info-text)]">
              <UserCheck className="h-4 w-4 shrink-0" />
              <span>
                {isZh ? '已授权代领人：' : 'Delegated to: '}
                <strong>{displayOrder.delegateName}</strong>
              </span>
            </div>
          )}

          {onDelegateClick &&
            displayOrder.status !== 'picked' &&
            displayOrder.status !== 'cancelled' &&
            displayOrder.status !== 'halted_refunded' && (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false)
                  onDelegateClick(displayOrder)
                }}
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] text-xs font-medium text-[var(--text)] ln-hover-button"
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>{isZh ? '设置 / 变更代领同事' : 'Delegate Pickup'}</span>
              </button>
            )}
        </div>
      )}
    </Modal>
  )
}
