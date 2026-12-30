import { useEffect, useState } from 'react'
import { GitMerge, Loader2, Search, X } from 'lucide-react'
import { StatusBadge } from '@/components/TicketBadges'
import { fetchTickets, mergeTicketApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Ticket } from '@/lib/types'

export function MergeTicketModal({
  open,
  sourceTicket,
  onClose,
  onMerged,
}: {
  open: boolean
  sourceTicket: Ticket
  onClose: () => void
  onMerged: (updatedSource: Ticket) => void
}) {
  const { t } = useLocale()
  const { mounted, state: animState } = useAnimatedPresence(open, 180)
  const [keyword, setKeyword] = useState('')
  const [candidates, setCandidates] = useState<Array<Ticket>>([])
  const [loading, setLoading] = useState(false)
  const [selectedTarget, setSelectedTarget] = useState<Ticket | null>(null)
  const [publicNote, setPublicNote] = useState('')
  const [merging, setMerging] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    setSelectedTarget(null)
    setPublicNote('')
  }, [open, sourceTicket.id])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    const timer = window.setTimeout(() => {
      fetchTickets({ view: 'all', keyword: keyword.trim() || undefined })
        .then((res) => {
          if (cancelled) return
          setCandidates(
            res.items.filter(
              (item) => item.id !== sourceTicket.id && !item.mergedIntoId,
            ),
          )
        })
        .catch(() => {
          if (!cancelled) setCandidates([])
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 150)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, keyword, sourceTicket.id])

  if (!mounted) return null

  const handleConfirmMerge = async () => {
    if (!selectedTarget) return
    const ok = await confirmAction({
      title: t('mergeConfirmTitle'),
      content: t('mergeConfirmContent', {
        sourceNo: sourceTicket.ticketNo,
        targetNo: selectedTarget.ticketNo,
      }),
      okType: 'warning',
    })
    if (!ok) return

    setMerging(true)
    try {
      const res = await mergeTicketApi(sourceTicket.id, {
        targetTicketId: selectedTarget.id,
        publicNote: publicNote.trim() || undefined,
      })
      await showToast(
        'success',
        t('mergeSuccess', { targetNo: res.targetTicket.ticketNo }),
      )
      onMerged(res.ticket)
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setMerging(false)
    }
  }

  return (
    <div
      data-state={animState}
      className="fixed inset-0 z-50 flex items-center justify-center hd-backdrop px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)] shadow-[var(--overlay-shadow)] hd-modal-panel"
      >
        <div className="flex items-center gap-2 px-5 py-4 border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hd-hover-fill"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[var(--text)]">
              {t('mergeModalTitle')}
            </h2>
            <p className="text-xs text-[var(--text-3)] truncate">
              {sourceTicket.ticketNo} · {sourceTicket.title}
            </p>
          </div>
        </div>

        <div className="p-4 border-b border-[var(--separator)]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t('mergeSearchPlaceholder')}
              className="hd-input with-icon"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {loading ? (
            <div className="flex py-8 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--brand)]" />
            </div>
          ) : candidates.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-3)]">
              {t('emptyTickets')}
            </p>
          ) : (
            candidates.slice(0, 20).map((tk) => {
              const active = selectedTarget?.id === tk.id
              return (
                <button
                  key={tk.id}
                  type="button"
                  onClick={() => setSelectedTarget(tk)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl p-3 text-left transition-colors ${
                    active
                      ? 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--brand)]'
                      : 'bg-[var(--block-2)] hd-hover-fill'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-[var(--text-2)] shrink-0">
                        {tk.ticketNo}
                      </span>
                      <span className="truncate text-sm font-medium text-[var(--text)]">
                        {tk.title}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {tk.requesterName} · {tk.queueName}
                    </div>
                  </div>
                  <StatusBadge status={tk.status} />
                </button>
              )
            })
          )}
        </div>

        <div className="p-4 border-t border-[var(--separator)] space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('mergePublicNoteLabel')}
            </label>
            <textarea
              value={publicNote}
              onChange={(e) => setPublicNote(e.target.value)}
              rows={2}
              placeholder={t('mergePublicNotePlaceholder')}
              className="hd-textarea"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={!selectedTarget || merging}
              onClick={() => void handleConfirmMerge()}
              className="inline-flex h-10 md:h-8 min-w-[96px] items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {merging ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <GitMerge className="h-3.5 w-3.5" />
              )}
              <span>{t('mergeTicket')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
