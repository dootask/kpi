import { useEffect, useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { QueueItem, Ticket, WindowItem } from '@/lib/types'

export function TransferDrawer({
  open,
  onOpenChange,
  ticket,
  queues,
  windows,
  onTransferred,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  ticket: Ticket | null
  queues: QueueItem[]
  windows: WindowItem[]
  onTransferred: () => void
}) {
  const { t } = useI18n()
  const snap = useFrozenSnapshot(ticket, open)
  const [mode, setMode] = useState<'queue' | 'window'>('queue')
  const [targetQueueId, setTargetQueueId] = useState('')
  const [targetWindowId, setTargetWindowId] = useState('')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const otherQueues = queues.filter((q) => q.is_active && q.id !== snap?.queue_id)
  const idleWindows = windows.filter(
    (w) =>
      w.status === 'open' &&
      !w.current_ticket_id &&
      w.id !== snap?.called_window_id,
  )

  useEffect(() => {
    if (open && ticket) {
      const oq = queues.filter((q) => q.is_active && q.id !== ticket.queue_id)
      const iw = windows.filter(
        (w) =>
          w.status === 'open' &&
          !w.current_ticket_id &&
          w.id !== ticket.called_window_id,
      )
      setMode(oq.length > 0 ? 'queue' : 'window')
      setTargetQueueId(oq[0]?.id ?? '')
      setTargetWindowId(iw[0]?.id ?? '')
      setReason('')
    }
  }, [open, ticket?.id])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!snap || submitting) return
    setSubmitting(true)
    try {
      const body =
        mode === 'queue'
          ? { target_queue_id: targetQueueId, reason: reason.trim() }
          : { target_window_id: targetWindowId, reason: reason.trim() }
      const res = await api.transferTicket(snap.id, body)
      void showToast('success', t('transferSuccess', { no: res.ticket.ticket_no }))
      onTransferred()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={snap ? `${t('transferTitle')} · ${snap.ticket_no}` : t('transferTitle')}
      description={t('transferDesc')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] qd-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="transfer-ticket-form"
            disabled={
              submitting ||
              (mode === 'queue' ? !targetQueueId : !targetWindowId)
            }
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
          >
            {submitting ? t('saving') : t('transferSubmit')}
          </button>
        </>
      }
    >
      <form id="transfer-ticket-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setMode('queue')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              mode === 'queue'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={
              mode === 'queue'
                ? { boxShadow: 'var(--segment-shadow)' }
                : undefined
            }
          >
            {t('transferModeQueue')}
          </button>
          <button
            type="button"
            onClick={() => setMode('window')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              mode === 'window'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={
              mode === 'window'
                ? { boxShadow: 'var(--segment-shadow)' }
                : undefined
            }
          >
            {t('transferModeWindow')}
          </button>
        </div>

        {mode === 'queue' ? (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('targetQueue')}
            </label>
            <AppSelect
              value={targetQueueId}
              onValueChange={setTargetQueueId}
              options={otherQueues.map((q) => ({
                value: q.id,
                label: `[${q.prefix}] ${q.name}`,
              }))}
              placeholder={t('noData')}
              disabled={otherQueues.length === 0}
            />
          </div>
        ) : (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('targetWindow')}
            </label>
            <AppSelect
              value={targetWindowId}
              onValueChange={setTargetWindowId}
              options={idleWindows.map((w) => ({
                value: w.id,
                label: `${w.name} (${w.zone})`,
              }))}
              placeholder={t('noData')}
              disabled={idleWindows.length === 0}
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('transferReason')}
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="qd-textarea"
            rows={3}
          />
        </div>
      </form>
    </Drawer>
  )
}
