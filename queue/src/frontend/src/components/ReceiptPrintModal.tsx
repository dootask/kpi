import { useState } from 'react'
import { Printer } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { QRCodeImage } from '@/components/QRCodeCanvas'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Site, Ticket } from '@/lib/types'

export function ReceiptPrintModal({
  open,
  onOpenChange,
  ticket,
  site,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  ticket: Ticket | null
  site: Site | null
}) {
  const { t } = useI18n()
  const [paperWidth, setPaperWidth] = useState<'58' | '80'>('80')
  const snapTicket = useFrozenSnapshot(ticket, open)
  const snapSite = useFrozenSnapshot(site, open)

  const mobileUrl =
    snapTicket?.public_token && typeof window !== 'undefined'
      ? `${window.location.origin}/apps/queue/ticket/${snapTicket.public_token}`
      : ''

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('receiptTitle')}
      maxWidthClass="max-w-md"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] qd-hover-fill"
          >
            {t('close')}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white qd-hover-primary"
          >
            <Printer className="h-3.5 w-3.5" />
            {t('print')}
          </button>
        </>
      }
    >
      <div className="mb-4 flex items-center justify-center qd-no-print">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {(['58', '80'] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setPaperWidth(w)}
              className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                paperWidth === w
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)]'
              }`}
              style={
                paperWidth === w
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              {w === '58' ? t('receipt58') : t('receipt80')}
            </button>
          ))}
        </div>
      </div>

      {snapTicket && (
        <div
          className={`qd-print-area mx-auto rounded-xl border border-dashed border-[var(--separator)] bg-white p-5 text-center text-[#111111] ${
            paperWidth === '58'
              ? 'qd-print-receipt-58 max-w-[240px]'
              : 'qd-print-receipt-80 max-w-[320px]'
          }`}
        >
          <div className="text-xs font-medium text-[#555555]">
            {snapSite?.name || t('appName')}
          </div>
          <div className="mt-1 text-sm font-semibold">
            {snapTicket.queue_name}
          </div>
          <div className="my-3 text-5xl font-bold tracking-tight tabular-nums">
            {snapTicket.ticket_no}
          </div>
          {snapTicket.priority !== 'normal' && (
            <div className="mb-2 inline-block rounded-full border border-[#111111] px-2.5 py-0.5 text-[11px] font-semibold uppercase">
              {snapTicket.priority === 'vip' ? t('prioVip') : t('prioPriority')}
            </div>
          )}
          <div className="space-y-1 border-y border-dashed border-[#cccccc] py-2 text-xs text-[#444444]">
            <div>
              {t('waitingAhead', { n: snapTicket.ahead_count ?? 0 })}
            </div>
            <div>
              {snapTicket.service_date} ·{' '}
              {new Date(snapTicket.created_at).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </div>
          </div>
          {mobileUrl && (
            <div className="mt-3 flex flex-col items-center">
              <QRCodeImage value={mobileUrl} size={132} />
              <div className="mt-1.5 text-[11px] text-[#555555]">
                {t('receiptScanHint')}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
