import { useMemo, useState } from 'react'
import {
  Award,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  MapPin,
  Printer,
} from 'lucide-react'
import { Modal } from '@/components/Modal'
import { QrCodeImage } from '@/components/QrCodeImage'
import { buildCertificateUrl, buildTicketUrl } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { EventRecord, RegistrationRecord } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { formatEventTimeRange, formatTimestamp } from '@/lib/utils'

interface TicketModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  data: { registration: RegistrationRecord; event: EventRecord } | null
}

export function TicketModal({ open, onOpenChange, data }: TicketModalProps) {
  const { t, locale } = useLocale()
  const frozen = useFrozenSnapshot(data, open)
  const [qrUrl, setQrUrl] = useState('')

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const ticketUrl = useMemo(
    () =>
      frozen?.registration.ticketCode
        ? buildTicketUrl(origin, frozen.registration.ticketCode)
        : '',
    [origin, frozen],
  )
  const certUrl = useMemo(
    () =>
      frozen?.registration.ticketCode &&
      frozen.registration.checkedIn &&
      frozen.event.enableCertificate
        ? buildCertificateUrl(origin, frozen.registration.ticketCode)
        : '',
    [origin, frozen],
  )

  function handleDownload() {
    if (!qrUrl || !frozen) return
    const a = document.createElement('a')
    a.href = qrUrl
    a.download = `${frozen.registration.ticketCode}.png`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('ticketTitle')}
      description={frozen?.event.title}
      maxWidthClassName="max-w-md"
    >
      {frozen && (
        <div className="space-y-4">
          <div
            className="rounded-2xl p-4 text-white"
            style={{ backgroundColor: frozen.event.coverColor || '#347D1A' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium opacity-90">
                {t('ticketTitle')}
              </span>
              {frozen.registration.checkedIn ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-medium">
                  <CheckCircle2 className="h-3 w-3" />
                  {t('checkedInBadge')}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-medium">
                  {t('uncheckedBadge')}
                </span>
              )}
            </div>
            <h4 className="mt-2 text-base font-semibold leading-snug">
              {frozen.event.title}
            </h4>
            <div className="mt-2.5 space-y-1 text-xs opacity-90">
              <div className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {formatEventTimeRange(
                    frozen.event.startTime,
                    frozen.event.endTime,
                    locale,
                  )}
                </span>
              </div>
              {frozen.event.location && (
                <div className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span>{frozen.event.location}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col items-center gap-3 rounded-2xl bg-[var(--block-2)] py-5">
            <QrCodeImage
              value={ticketUrl || frozen.registration.ticketCode}
              size={190}
              alt={frozen.registration.ticketCode}
              onDataUrl={setQrUrl}
            />
            <div className="text-center">
              <div className="font-mono text-base font-bold tracking-wider text-[var(--text)]">
                {frozen.registration.ticketCode}
              </div>
              <div className="mt-1 text-xs text-[var(--text-2)]">
                {frozen.registration.name}
                {frozen.registration.ticketTypeName
                  ? ` · ${frozen.registration.ticketTypeName}`
                  : ''}
                {frozen.registration.department
                  ? ` · ${frozen.registration.department}`
                  : frozen.registration.company
                    ? ` · ${frozen.registration.company}`
                    : ''}
              </div>
              {frozen.registration.groupCode && (
                <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                  {t('groupCodeLabel')}: {frozen.registration.groupCode}
                </div>
              )}
              {frozen.registration.checkedIn &&
                frozen.registration.checkedInAt > 0 && (
                  <div className="mt-1 text-[11px] text-[var(--primary-text)]">
                    {t('checkinDoneAt')}{' '}
                    {formatTimestamp(frozen.registration.checkedInAt, locale)}
                  </div>
                )}
            </div>
            <p className="text-[11px] text-[var(--text-3)]">
              {t('ticketScanHint')}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('downloadPng')}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{t('printTicket')}</span>
            </button>
            {certUrl && (
              <a
                href={certUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
              >
                <Award className="h-3.5 w-3.5" />
                <span>{t('viewCertificate')}</span>
              </a>
            )}
            {ticketUrl && (
              <a
                href={ticketUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors ev-hover-primary"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{t('openLink')}</span>
              </a>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
