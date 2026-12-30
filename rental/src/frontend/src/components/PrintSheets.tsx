import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Printer } from 'lucide-react'
import { formatMoney, useI18n } from '@/lib/i18n'
import type { Booking, DepositEntry, Handoff, UnitItem } from '@/lib/types'
import { CenterModal, PrimaryButton } from './CommonUI'

export function PrintBookingSlipModal({
  open,
  onClose,
  booking,
  handoffs,
  deposits,
}: {
  open: boolean
  onClose: () => void
  booking: Booking | null
  handoffs: Handoff[]
  deposits: DepositEntry[]
}) {
  const { lang } = useI18n()
  const [qrUrl, setQrUrl] = useState('')

  useEffect(() => {
    if (!booking) return
    QRCode.toDataURL(booking.bookingNo, { width: 96, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(''))
  }, [booking])

  if (!booking) return null

  const renderCopy = (copyLabel: string) => (
    <div className="space-y-3 rounded-xl border border-[var(--separator)] p-4 text-xs">
      <div className="flex items-start justify-between gap-3 border-b border-[var(--separator)] pb-2.5">
        <div>
          <div className="text-sm font-bold text-[var(--text)]">
            {lang === 'zh' ? '物品借还交接与结算清单' : 'Item Rental Handoff & Settlement Slip'}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-2)]">
            {copyLabel} · {booking.bookingNo} · {booking.depotName}
          </div>
        </div>
        {qrUrl ? (
          <img src={qrUrl} alt={booking.bookingNo} className="h-14 w-14 rounded bg-white p-0.5" />
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <div>
          <span className="text-[var(--text-3)]">{lang === 'zh' ? '借用方：' : 'Borrower: '}</span>
          <span className="font-medium">
            {booking.bookingType === 'external'
              ? `${booking.externalGuestName} (${booking.externalGuestOrg})`
              : booking.borrowerName}
          </span>
        </div>
        <div>
          <span className="text-[var(--text-3)]">{lang === 'zh' ? '类型：' : 'Type: '}</span>
          <span className="font-medium">
            {booking.bookingType === 'external'
              ? lang === 'zh'
                ? '对外租赁（记账）'
                : 'External Rental'
              : lang === 'zh'
                ? '内部借用（免费）'
                : 'Internal Loan'}
          </span>
        </div>
        <div>
          <span className="text-[var(--text-3)]">{lang === 'zh' ? '借出时间：' : 'Start: '}</span>
          <span className="tabular-nums">{booking.startIso.slice(0, 16).replace('T', ' ')}</span>
        </div>
        <div>
          <span className="text-[var(--text-3)]">{lang === 'zh' ? '约定归还：' : 'End: '}</span>
          <span className="tabular-nums">{booking.endIso.slice(0, 16).replace('T', ' ')}</span>
        </div>
      </div>

      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="border-b border-[var(--separator)] text-left text-[var(--text-3)]">
            <th className="py-1.5 pr-2">{lang === 'zh' ? '器材/资源' : 'Item'}</th>
            <th className="py-1.5 pr-2">{lang === 'zh' ? '序列号' : 'Serial'}</th>
            <th className="py-1.5 pr-2">{lang === 'zh' ? '数量' : 'Qty'}</th>
            <th className="py-1.5">{lang === 'zh' ? '随行配件' : 'Accessories'}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--separator)]">
          {booking.reservations.map((r) => (
            <tr key={r.id}>
              <td className="py-1.5 pr-2 font-medium">{r.poolName}</td>
              <td className="py-1.5 pr-2 font-mono">{r.unitSerial || '—'}</td>
              <td className="py-1.5 pr-2 tabular-nums">{r.qty}</td>
              <td className="py-1.5 text-[var(--text-2)]">
                {r.accessoriesTotal.length > 0 ? r.accessoriesTotal.join('、') : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--fill)] p-2 text-[11px]">
        <div>
          <div className="text-[var(--text-3)]">{lang === 'zh' ? '预计/结算租金' : 'Rental Fee'}</div>
          <div className="font-semibold tabular-nums">
            {formatMoney(booking.finalFeeCents || booking.estimatedFeeCents, booking.currency)}
          </div>
        </div>
        <div>
          <div className="text-[var(--text-3)]">{lang === 'zh' ? '实收 / 退还 / 抵扣' : 'Collected / Refund / Deduct'}</div>
          <div className="font-semibold tabular-nums">
            {formatMoney(booking.depositCollectedCents)} / {formatMoney(booking.depositRefundedCents)} / {formatMoney(booking.depositDeductedCents)}
          </div>
        </div>
        <div>
          <div className="text-[var(--text-3)]">{lang === 'zh' ? '当前押金余额' : 'Deposit Balance'}</div>
          <div className="font-semibold tabular-nums">
            {formatMoney(booking.depositBalanceCents, booking.currency)}
          </div>
        </div>
      </div>

      {deposits.length > 0 ? (
        <div className="text-[11px] text-[var(--text-2)]">
          {lang === 'zh' ? '押金流水：' : 'Deposits: '}
          {deposits.map((d) => `${d.entryNo}(${d.entryType} ${formatMoney(d.amountCents)})`).join(' · ')}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-4 pt-3 text-[11px] text-[var(--text-2)]">
        <div className="border-t border-[var(--separator)] pt-1.5">
          {lang === 'zh' ? '借用方签收：' : 'Borrower Signature: '}
          {handoffs[0]?.isSealed ? '✓ 已电子封存' : '________________'}
        </div>
        <div className="border-t border-[var(--separator)] pt-1.5">
          {lang === 'zh' ? '保管员核验：' : 'Custodian Signature: '}
          {handoffs[0]?.performedByName || '________________'}
        </div>
      </div>
    </div>
  )

  return (
    <CenterModal
      open={open}
      onClose={onClose}
      title={lang === 'zh' ? '双联交接与结算清单（A4 打印）' : 'Dual-Copy Handoff & Settlement Slip'}
      maxWidthClass="max-w-2xl"
      footer={
        <PrimaryButton onClick={() => window.print()}>
          <Printer className="h-3.5 w-3.5" />
          {lang === 'zh' ? '打印 / 另存 PDF' : 'Print / Save PDF'}
        </PrimaryButton>
      }
    >
      <div className="space-y-4 py-1">
        {renderCopy(lang === 'zh' ? '第一联：保管库房留存' : 'Copy 1: Depot Copy')}
        <div className="border-t border-dashed border-[var(--separator)]" />
        {renderCopy(lang === 'zh' ? '第二联：借用方留存' : 'Copy 2: Borrower Copy')}
      </div>
    </CenterModal>
  )
}

export function PrintQrLabelsModal({
  open,
  onClose,
  units,
}: {
  open: boolean
  onClose: () => void
  units: UnitItem[]
}) {
  const { lang } = useI18n()
  const [qrMap, setQrMap] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!open || units.length === 0) return
    let active = true
    Promise.all(
      units.map(async (u) => [
        u.id,
        await QRCode.toDataURL(u.qrCode || u.serialNo, { width: 120, margin: 1 }),
      ]),
    ).then((pairs) => {
      if (!active) return
      const next: Record<string, string> = {}
      for (const [k, v] of pairs) next[k] = v
      setQrMap(next)
    })
    return () => {
      active = false
    }
  }, [open, units])

  return (
    <CenterModal
      open={open}
      onClose={onClose}
      title={lang === 'zh' ? '实物二维码标签批量打印' : 'Physical Unit QR Labels'}
      maxWidthClass="max-w-2xl"
      footer={
        <PrimaryButton onClick={() => window.print()}>
          <Printer className="h-3.5 w-3.5" />
          {lang === 'zh' ? '打印标签' : 'Print Labels'}
        </PrimaryButton>
      }
    >
      <div className="grid grid-cols-2 gap-3 py-1 sm:grid-cols-3">
        {units.map((u) => (
          <div
            key={u.id}
            className="flex flex-col items-center rounded-xl border border-[var(--separator)] bg-[var(--block-2)] p-3 text-center"
          >
            {qrMap[u.id] ? (
              <img
                src={qrMap[u.id]}
                alt={u.serialNo}
                className="h-24 w-24 rounded bg-white p-1"
              />
            ) : (
              <div className="h-24 w-24 rounded bg-[var(--fill)]" />
            )}
            <div className="mt-2 font-mono text-xs font-semibold text-[var(--text)]">
              {u.serialNo}
            </div>
            <div className="truncate text-[11px] text-[var(--text-2)]">{u.poolName}</div>
            {u.assetHubRef ? (
              <div className="text-[10px] text-[var(--text-3)]">{u.assetHubRef}</div>
            ) : null}
          </div>
        ))}
      </div>
    </CenterModal>
  )
}
