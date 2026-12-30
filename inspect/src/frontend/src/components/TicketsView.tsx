import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, ImageIcon, Search } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  SeverityBadge,
  TicketStatusBadge,
  UserChip,
  formatDateTimeShort,
} from '@/components/InspectBadges'
import { fetchTickets } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { AbnormalTicket } from '@/lib/types'

export function TicketsView({
  refreshKey,
  onSelectTicket,
}: {
  refreshKey: number
  onSelectTicket: (tk: AbnormalTicket) => void
}) {
  const { t } = useLocale()
  const [tickets, setTickets] = useState<Array<AbnormalTicket>>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [statusFilter, setStatusFilter] = useState('all')
  const [keyword, setKeyword] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await fetchTickets({
        status: statusFilter,
        keyword,
      })
      setTickets(res.items ?? [])
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setHasLoaded(true)
    }
  }, [statusFilter, keyword])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            className="ins-input with-icon"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('searchTicketsPlaceholder')}
          />
        </div>
        <AppSelect
          variant="pill"
          value={statusFilter}
          onValueChange={setStatusFilter}
          className="max-w-[180px]"
          options={[
            { value: 'all', label: t('filterAllStatus') },
            { value: 'open', label: '全部未销项' },
            { value: 'pending', label: t('ticket_pending') },
            { value: 'in_progress', label: t('ticket_in_progress') },
            { value: 'pending_review', label: t('ticket_pending_review') },
            { value: 'closed', label: t('ticket_closed') },
          ]}
        />
      </div>

      {!hasLoaded ? (
        <div className="space-y-2.5">
          <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
          <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
        </div>
      ) : tickets.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-sm text-[var(--text-3)]">
          {t('noTickets')}
        </div>
      ) : (
        <div className="space-y-2.5">
          {tickets.map((tk) => (
            <button
              key={tk.id}
              type="button"
              onClick={() => onSelectTicket(tk)}
              className="flex w-full items-center justify-between gap-4 rounded-2xl bg-[var(--block)] px-4 py-3.5 text-left ins-card-hover"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--text)]">
                    {tk.ticketNo}
                  </span>
                  <TicketStatusBadge status={tk.status} />
                  <SeverityBadge severity={tk.severity} />
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {tk.pointName}（{tk.pointCode}）
                  </span>
                </div>
                <p className="line-clamp-2 text-xs text-[var(--text-2)]">
                  {tk.summary}
                </p>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-3)]">
                  <UserChip
                    userid={tk.assigneeId}
                    name={tk.assigneeName}
                    avatar={tk.assigneeAvatar}
                  />
                  <span>上报：{tk.reporterName}</span>
                  <span>{formatDateTimeShort(tk.createdAt)}</span>
                  {(tk.issuePhotos.length > 0 ||
                    tk.rectifyPhotos.length > 0) && (
                    <span className="inline-flex items-center gap-1">
                      <ImageIcon className="h-3 w-3" />
                      现场 {tk.issuePhotos.length} / 复检 {tk.rectifyPhotos.length}
                    </span>
                  )}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
