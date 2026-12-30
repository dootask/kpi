import { useEffect, useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Ticket, TicketPriority } from '@/lib/types'

export function PriorityDrawer({
  open,
  onOpenChange,
  ticket,
  onUpdated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  ticket: Ticket | null
  onUpdated: () => void
}) {
  const { t } = useI18n()
  const snap = useFrozenSnapshot(ticket, open)
  const [priority, setPriority] = useState<TicketPriority>('priority')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open && ticket) {
      setPriority(ticket.priority === 'normal' ? 'priority' : ticket.priority)
      setReason(ticket.priority_reason || '')
    }
  }, [open, ticket?.id])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!snap || !reason.trim() || submitting) return
    setSubmitting(true)
    try {
      await api.adjustPriority(snap.id, priority, reason.trim())
      void showToast('success', t('priorityUpdated', { no: snap.ticket_no }))
      onUpdated()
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
      title={snap ? `${t('priorityTitle')} · ${snap.ticket_no}` : t('priorityTitle')}
      description={t('priorityDesc')}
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
            form="priority-adjust-form"
            disabled={!reason.trim() || submitting}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
          >
            {submitting ? t('saving') : t('prioritySubmit')}
          </button>
        </>
      }
    >
      <form id="priority-adjust-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('priorityLabel')}
          </label>
          <AppSelect
            value={priority}
            onValueChange={(v) => setPriority(v as TicketPriority)}
            options={[
              { value: 'normal', label: t('prioNormal') },
              { value: 'priority', label: t('prioPriority') },
              { value: 'vip', label: t('prioVip') },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('priorityReasonLabel')} *
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('priorityReasonPlaceholder')}
            className="qd-textarea"
            rows={3}
            required
          />
        </div>
      </form>
    </Drawer>
  )
}
