import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, BellRing, CheckCircle2, RefreshCw, XCircle } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { TicketStatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { isEmbedMode, useEmbedResize } from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import type { PublicTicketStatus } from '@/lib/types'

export function PublicTicketPage({ token }: { token: string }) {
  const { t } = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  useEmbedResize(rootRef)
  const embed = isEmbedMode()

  const [status, setStatus] = useState<PublicTicketStatus | null>(null)
  const [error, setError] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await api.getPublicTicket(token)
      setStatus(data)
      setError('')
    } catch {
      setError(t('invalidPublicLink'))
    }
  }, [token, t])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 5000)
    return () => window.clearInterval(timer)
  }, [load])

  const handleLeave = async () => {
    if (cancelling || !status?.can_cancel) return
    setCancelling(true)
    try {
      const updated = await api.cancelPublicTicket(token)
      setStatus(updated)
      setLeaveConfirmOpen(false)
      void showToast('info', t('ticketCancelled', { no: updated.ticket_no }))
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setCancelling(false)
    }
  }

  if (error) {
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-center text-sm text-[var(--text-2)]">
        {error}
      </div>
    )
  }

  if (!status) {
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-sm text-[var(--text-3)]">
        {t('loading')}
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      className={`mx-auto flex min-h-full w-full max-w-md flex-col justify-center ${embed ? 'bg-transparent p-2' : 'p-4'}`}
    >
      <div className="rounded-2xl bg-[var(--block)] p-6 text-center">
        <div className="text-xs font-medium text-[var(--text-3)]">
          {status.site_name} · {status.service_date}
        </div>
        <div className="mt-1 text-base font-semibold text-[var(--text)]">
          {status.queue_name}
        </div>

        <div className="my-4 flex flex-col items-center gap-2">
          <div className="text-6xl font-extrabold tracking-tight text-[var(--text)] tabular-nums">
            {status.ticket_no}
          </div>
          <TicketStatusBadge status={status.status} />
        </div>

        {status.status === 'called' && (
          <div className="my-4 flex items-center justify-center gap-2 rounded-xl bg-[var(--warning-soft)] px-4 py-3 text-sm font-semibold text-[var(--warning-text)]">
            <BellRing className="h-4 w-4 shrink-0" />
            <span>
              {t('ticketYourTurn', { win: status.called_window_name || '' })}
            </span>
          </div>
        )}

        {status.status === 'serving' && (
          <div className="my-4 flex items-center justify-center gap-2 rounded-xl bg-[var(--primary-soft)] px-4 py-3 text-sm font-semibold text-[var(--primary-text)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              {t('ticketServingNow', { win: status.called_window_name || '' })}
            </span>
          </div>
        )}

        {status.status === 'waiting' && (
          <div className="my-4 grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-4">
            <div>
              <div className="text-xs text-[var(--text-3)]">
                {t('waitingAhead', { n: status.ahead_count })}
              </div>
              <div className="mt-1 text-2xl font-bold text-[var(--text)] tabular-nums">
                {status.ahead_count}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-3)]">
                {status.open_windows} {t('openWinUnit')}
              </div>
              <div className="mt-1 text-sm font-semibold text-[var(--primary-text)]">
                {status.estimate_status === 'paused'
                  ? t('estPaused')
                  : status.estimate_status === 'ok' &&
                      status.estimated_min_minutes !== null &&
                      status.estimated_max_minutes !== null
                    ? t('estRange', {
                        min: status.estimated_min_minutes,
                        max: status.estimated_max_minutes,
                      })
                    : t('estUnknown')}
              </div>
            </div>
          </div>
        )}

        {status.status === 'completed' && (
          <p className="my-4 text-xs text-[var(--text-2)]">
            {t('ticketCompletedMsg')}
          </p>
        )}

        {status.status === 'cancelled' && (
          <div className="my-4 flex items-center justify-center gap-2 rounded-xl bg-[var(--fill)] px-4 py-3 text-xs text-[var(--text-2)]">
            <XCircle className="h-4 w-4 shrink-0" />
            <span>{t('ticketCancelledMsg')}</span>
          </div>
        )}

        {(status.status === 'missed' || status.status === 'expired') && (
          <div className="my-4 flex items-center justify-center gap-2 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{t('ticketMissedMsg')}</span>
          </div>
        )}

        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{t('refresh')}</span>
          </button>
          {status.can_cancel && (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => setLeaveConfirmOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--danger-soft)] px-4 text-xs font-medium text-[var(--danger-text)] disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>{t('ticketLeaveQueue')}</span>
            </button>
          )}
        </div>

        <div className="mt-4 text-[11px] text-[var(--text-3)] tabular-nums">
          {t('ticketLastSync')}:{' '}
          {new Date(status.synced_at).toLocaleTimeString()}
        </div>
      </div>

      <Modal
        open={leaveConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !cancelling) setLeaveConfirmOpen(false)
        }}
        title={t('ticketLeaveQueue')}
        maxWidthClass="max-w-sm"
        footer={
          <>
            <button
              type="button"
              disabled={cancelling}
              onClick={() => setLeaveConfirmOpen(false)}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] qd-hover-fill disabled:opacity-50"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={cancelling}
              onClick={() => void handleLeave()}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--danger-text)] px-3.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {t('confirm')}
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-[var(--text-2)]">
          {t('ticketLeaveConfirm')}
        </p>
      </Modal>
    </div>
  )
}
