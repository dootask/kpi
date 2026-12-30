import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Printer, Ticket as TicketIcon } from 'lucide-react'
import { QRCodeImage } from '@/components/QRCodeCanvas'
import { api, ApiError } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { isEmbedMode, isHideHeaderMode, useEmbedResize } from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import type { PublicKioskInfo, PublicTicketStatus } from '@/lib/types'

function getOrCreateDeviceKey(): string {
  try {
    const existing = localStorage.getItem('queue_kiosk_device_key')
    if (existing) return existing
    const next = `dev_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`
    localStorage.setItem('queue_kiosk_device_key', next)
    return next
  } catch {
    return `dev_${Date.now()}`
  }
}

export function PublicKioskPage({ token }: { token: string }) {
  const { t, locale } = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  useEmbedResize(rootRef)

  const embed = isEmbedMode()
  const hideHeader = isHideHeaderMode()

  const [info, setInfo] = useState<PublicKioskInfo | null>(null)
  const [error, setError] = useState('')
  const [customerTag, setCustomerTag] = useState('')
  const [dynPasscode, setDynPasscode] = useState('')
  const [takingId, setTakingId] = useState<string | null>(null)
  const [issued, setIssued] = useState<{
    ticket_token: string
    deduplicated: boolean
    ticket: PublicTicketStatus
  } | null>(null)

  const loadInfo = async () => {
    try {
      const data = await api.getPublicKiosk(token)
      setInfo(data)
      setError('')
    } catch {
      setError(t('invalidPublicLink'))
    }
  }

  useEffect(() => {
    void loadInfo()
    const timer = window.setInterval(() => void loadInfo(), 10000)
    return () => window.clearInterval(timer)
  }, [token])

  const handleTake = async (queueId: string) => {
    if (takingId) return
    setTakingId(queueId)
    try {
      const res = await api.takePublicTicket(token, {
        queue_id: queueId,
        source: 'kiosk',
        device_key: getOrCreateDeviceKey(),
        customer_tag: customerTag.trim(),
        passcode: dynPasscode.trim(),
      })
      setIssued(res)
      void showToast(
        'success',
        res.deduplicated
          ? t('ticketDeduplicated', { no: res.ticket.ticket_no })
          : t('ticketIssued', { no: res.ticket.ticket_no }),
      )
      void loadInfo()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'remote_disabled') {
        void showToast('warning', t('kioskRemoteDisabled'))
      } else {
        void showToast('error', err instanceof Error ? err.message : String(err))
      }
    } finally {
      setTakingId(null)
    }
  }

  if (error) {
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-sm text-[var(--text-2)]">
        {error}
      </div>
    )
  }

  if (!info) {
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-sm text-[var(--text-3)]">
        {t('loading')}
      </div>
    )
  }

  const mobilePassUrl =
    issued?.ticket_token && typeof window !== 'undefined'
      ? `${window.location.origin}/apps/queue/ticket/${issued.ticket_token}?lang=${locale}`
      : ''

  return (
    <div
      ref={rootRef}
      className={`mx-auto min-h-full w-full max-w-3xl ${embed ? 'bg-transparent p-2' : 'p-4 sm:p-6'}`}
    >
      {!hideHeader && (
        <header className="mb-5 flex items-center gap-3 qd-no-print">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F766E] text-white">
            <TicketIcon className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[var(--text)]">
              {info.site_name} · {t('kioskTitle')}
            </h1>
            <p className="text-xs text-[var(--text-3)]">
              {info.service_date} · {info.open_time}–{info.close_time}
            </p>
          </div>
        </header>
      )}

      {issued ? (
        <div className="qd-print-area qd-print-receipt-80 mx-auto max-w-sm rounded-2xl bg-[var(--block)] p-6 text-center">
          <div className="text-xs font-medium text-[var(--primary-text)]">
            {t('kioskYourTicket')}
          </div>
          <div className="mt-1 text-sm font-semibold text-[var(--text)]">
            {issued.ticket.queue_name}
          </div>
          <div className="my-3 text-6xl font-extrabold text-[var(--text)] tabular-nums">
            {issued.ticket.ticket_no}
          </div>
          <div className="text-xs text-[var(--text-2)]">
            {t('waitingAhead', { n: issued.ticket.ahead_count })} ·{' '}
            {issued.ticket.estimate_status === 'paused'
              ? t('estPaused')
              : issued.ticket.estimate_status === 'ok' &&
                  issued.ticket.estimated_min_minutes !== null &&
                  issued.ticket.estimated_max_minutes !== null
                ? t('estRange', {
                    min: issued.ticket.estimated_min_minutes,
                    max: issued.ticket.estimated_max_minutes,
                  })
                : t('estUnknown')}
          </div>
          {mobilePassUrl && (
            <div className="mt-5 flex flex-col items-center gap-2">
              <QRCodeImage value={mobilePassUrl} size={160} />
              <span className="text-xs text-[var(--text-3)]">
                {t('receiptScanHint')}
              </span>
            </div>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 qd-no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{t('printReceipt')}</span>
            </button>
            {mobilePassUrl && (
              <a
                href={mobilePassUrl}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{t('ticketPageTitle')}</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setIssued(null)}
              className="h-9 rounded-lg px-3 text-xs font-medium text-[var(--text-2)] qd-hover-fill"
            >
              {t('kioskTakeAnother')}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-2xl bg-[var(--block)] p-4 sm:grid-cols-2">
            <input
              type="text"
              value={customerTag}
              onChange={(e) => setCustomerTag(e.target.value)}
              placeholder={t('kioskTagPlaceholder')}
              className="qd-input"
            />
            {info.dynamic_passcode_enabled && (
              <input
                type="text"
                value={dynPasscode}
                onChange={(e) => setDynPasscode(e.target.value)}
                placeholder={t('kioskPasscodeLabel')}
                className="qd-input"
              />
            )}
          </div>

          <div className="text-xs font-medium text-[var(--text-2)]">
            {t('kioskSelectQueue')}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {info.queues.map((q) => (
              <button
                key={q.queue_id}
                type="button"
                disabled={takingId !== null}
                onClick={() => handleTake(q.queue_id)}
                className="qd-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-5 text-left disabled:opacity-60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-sm font-bold text-[var(--primary-text)]">
                    {q.prefix}
                  </span>
                  <span className="rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text)] tabular-nums">
                    {q.waiting_count} {t('waitingUnit')}
                  </span>
                </div>
                <div className="mt-3 text-base font-semibold text-[var(--text)]">
                  {q.name}
                </div>
                <div className="mt-1.5 text-xs text-[var(--text-2)]">
                  {q.estimate_status === 'paused'
                    ? t('estPaused')
                    : q.estimate_status === 'ok' &&
                        q.estimated_min_minutes !== null &&
                        q.estimated_max_minutes !== null
                      ? t('estRange', {
                          min: q.estimated_min_minutes,
                          max: q.estimated_max_minutes,
                        })
                      : t('estUnknown')}
                </div>
                <div className="mt-4 inline-flex h-9 w-full items-center justify-center rounded-xl bg-[var(--brand)] text-xs font-semibold text-white">
                  {takingId === q.queue_id ? t('saving') : t('kioskTakeNow')}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
