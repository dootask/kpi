import { useEffect, useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { QueueItem, Ticket } from '@/lib/types'

export function ProxyTakeDrawer({
  open,
  onOpenChange,
  siteId,
  queues,
  onIssued,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  queues: QueueItem[]
  onIssued: (ticket: Ticket) => void
}) {
  const { t } = useI18n()
  const activeQueues = queues.filter((q) => q.is_active)
  const [queueId, setQueueId] = useState('')
  const [priority, setPriority] = useState<'normal' | 'priority' | 'vip'>('normal')
  const [reason, setReason] = useState('')
  const [customerTag, setCustomerTag] = useState('')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open) {
      setQueueId((prev) =>
        activeQueues.some((q) => q.id === prev) ? prev : (activeQueues[0]?.id ?? ''),
      )
      setPriority('normal')
      setReason('')
      setCustomerTag('')
      setNotes('')
    }
  }, [open, siteId])

  const selectedQueue = activeQueues.find((q) => q.id === queueId)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!queueId || submitting) return
    setSubmitting(true)
    try {
      const res = await api.issueTicket(siteId, {
        queue_id: queueId,
        source: 'desk',
        priority,
        priority_reason: reason.trim(),
        customer_tag: customerTag.trim(),
        notes: notes.trim(),
      })
      void showToast(
        'success',
        res.deduplicated
          ? t('ticketDeduplicated', { no: res.ticket.ticket_no })
          : t('ticketIssued', { no: res.ticket.ticket_no }),
      )
      onIssued(res.ticket)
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
      title={t('proxyTakeTitle')}
      description={t('proxyTakeDesc')}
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
            form="proxy-take-form"
            disabled={!queueId || submitting}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
          >
            {submitting ? t('saving') : t('issueTicketBtn')}
          </button>
        </>
      }
    >
      <form id="proxy-take-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('queueLabel')}
          </label>
          <AppSelect
            value={queueId}
            onValueChange={setQueueId}
            options={activeQueues.map((q) => ({
              value: q.id,
              label: `[${q.prefix}] ${q.name} (${q.waiting_count ?? 0} ${t('waitingUnit')})`,
            }))}
            placeholder={t('queueLabel')}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('priorityLabel')}
          </label>
          <AppSelect
            value={priority}
            onValueChange={(v) => setPriority(v as 'normal' | 'priority' | 'vip')}
            disabled={selectedQueue ? !selectedQueue.priority_enabled : false}
            options={[
              { value: 'normal', label: t('prioNormal') },
              { value: 'priority', label: t('prioPriority') },
              { value: 'vip', label: t('prioVip') },
            ]}
          />
        </div>

        {priority !== 'normal' && (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('priorityReasonLabel')}
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('priorityReasonPlaceholder')}
              className="qd-input"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('customerTagLabel')}
          </label>
          <input
            type="text"
            value={customerTag}
            onChange={(e) => setCustomerTag(e.target.value)}
            placeholder={t('customerTagPlaceholder')}
            className="qd-input"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('internalNotesLabel')}
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="qd-textarea"
            rows={3}
          />
        </div>
      </form>
    </Drawer>
  )
}
