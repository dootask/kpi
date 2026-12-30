import { useEffect, useRef, useState } from 'react'
import {
  ArrowRightLeft,
  ArrowUpCircle,
  Bookmark,
  Download,
  Printer,
  RotateCcw,
  Search,
  SlidersHorizontal,
  TicketPlus,
  X,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { PriorityBadge, TicketStatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, promptDialog, showToast } from '@/lib/dootask'
import { formatDuration, useI18n } from '@/lib/i18n'
import type { QueueItem, SavedView, Site, Ticket, WindowItem } from '@/lib/types'

export function QueueBoardTab({
  site,
  queues,
  windows,
  selectedWindowId,
  tickets,
  onFilterChange,
  onRefresh,
  onOpenProxyTake,
  onOpenTransfer,
  onOpenPriority,
  onPrintTicket,
}: {
  site: Site
  queues: QueueItem[]
  windows: WindowItem[]
  selectedWindowId: string
  tickets: Ticket[]
  onFilterChange: (filters: {
    queue_id: string
    status: string
    priority: string
    q: string
  }) => void
  onRefresh: () => void
  onOpenProxyTake: () => void
  onOpenTransfer: (ticket: Ticket) => void
  onOpenPriority: (ticket: Ticket) => void
  onPrintTicket: (ticket: Ticket) => void
}) {
  const { t, locale } = useI18n()
  const [query, setQuery] = useState('')
  const [queueFilter, setQueueFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('active')
  const [priorityFilter, setPriorityFilter] = useState('all')
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)
  const [views, setViews] = useState<SavedView[]>([])
  const searchRef = useRef<HTMLInputElement>(null)

  const canDispatch =
    site.my_role === 'admin' ||
    site.my_role === 'site_manager' ||
    site.my_role === 'lobby_manager'

  const activeFilterCount =
    (queueFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'active' ? 1 : 0) +
    (priorityFilter !== 'all' ? 1 : 0)

  useEffect(() => {
    onFilterChange({
      queue_id: queueFilter,
      status: statusFilter,
      priority: priorityFilter,
      q: query,
    })
  }, [queueFilter, statusFilter, priorityFilter, query])

  useEffect(() => {
    api
      .listViews(site.id, 'tickets')
      .then((res) => setViews(res.views || []))
      .catch(() => {})
  }, [site.id])

  // Bare `/` focuses search when not typing in an input (never hijacks Cmd/Ctrl+K!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const resetFilters = () => {
    setQuery('')
    setQueueFilter('all')
    setStatusFilter('active')
    setPriorityFilter('all')
  }

  const handleSaveView = async () => {
    const name = await promptDialog({
      title: t('viewNamePlaceholder'),
      placeholder: t('viewNamePlaceholder'),
    })
    if (!name?.trim()) return
    try {
      const res = await api.createView(site.id, {
        tab: 'tickets',
        name: name.trim(),
        filter_json: JSON.stringify({
          queueFilter,
          statusFilter,
          priorityFilter,
          query,
        }),
      })
      setViews((prev) => [res.view, ...prev])
      void showToast('success', t('viewSaved'))
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  const applySavedView = (v: SavedView) => {
    try {
      const parsed = JSON.parse(v.filter_json) as {
        queueFilter?: string
        statusFilter?: string
        priorityFilter?: string
        query?: string
      }
      setQueueFilter(parsed.queueFilter ?? 'all')
      setStatusFilter(parsed.statusFilter ?? 'active')
      setPriorityFilter(parsed.priorityFilter ?? 'all')
      setQuery(parsed.query ?? '')
    } catch {
      // ignore
    }
  }

  const handleCancelTicket = async (tk: Ticket) => {
    const ok = await confirmAction({
      title: t('cancelConfirmTitle'),
      content: t('cancelConfirmBody', { no: tk.ticket_no }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.cancelTicket(tk.id, 'Desk cancelled')
      void showToast('info', t('ticketCancelled', { no: tk.ticket_no }))
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleRecallMissed = async (tk: Ticket) => {
    const targetWin =
      windows.find((w) => w.id === selectedWindowId && w.status === 'open' && !w.current_ticket_id) ??
      windows.find((w) => w.status === 'open' && !w.current_ticket_id)
    if (!targetWin) {
      void showToast('warning', t('noData'))
      return
    }
    try {
      await api.recallMissed(targetWin.id, tk.id)
      void showToast('success', t('ticketRecalled', { no: tk.ticket_no }))
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleRequeueMissed = async (tk: Ticket) => {
    try {
      await api.requeueMissed(tk.id, 'Grace requeue')
      void showToast('success', t('ticketRequeued', { no: tk.ticket_no }))
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleExportCSV = async () => {
    try {
      await api.downloadCSV(
        `/sites/${site.id}/export/shift.csv`,
        `queue-tickets-${site.code}-${site.service_date || 'today'}.csv`,
      )
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  const sourceLabel = (src: Ticket['source']) => {
    switch (src) {
      case 'kiosk':
        return t('sourceKiosk')
      case 'qr':
        return t('sourceQr')
      case 'transfer':
        return t('sourceTransfer')
      default:
        return t('sourceDesk')
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar: Search priority, secondary filters collapsible on mobile */}
      <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex w-full items-center gap-2 md:w-auto md:min-w-[240px] md:flex-1">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchTicketPlaceholder')}
                className="qd-input with-icon"
              />
            </div>

            <button
              type="button"
              onClick={() => setMobileFilterOpen((v) => !v)}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] md:hidden"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{t('filterBtn')}</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none text-white tabular-nums">
                  <span>{activeFilterCount}</span>
                </span>
              )}
            </button>
          </div>

          <div className="hidden items-center gap-2 md:flex">
            <AppSelect
              variant="pill"
              value={queueFilter}
              onValueChange={setQueueFilter}
              options={[
                { value: 'all', label: t('all') + ' · ' + t('colQueue') },
                ...queues.map((q) => ({
                  value: q.id,
                  label: `[${q.prefix}] ${q.name}`,
                })),
              ]}
            />
            <AppSelect
              variant="pill"
              value={statusFilter}
              onValueChange={setStatusFilter}
              options={[
                { value: 'active', label: t('statusActive') },
                { value: 'all', label: t('statusAll') },
                { value: 'waiting', label: t('statusWaiting') },
                { value: 'called', label: t('statusCalled') },
                { value: 'serving', label: t('statusServing') },
                { value: 'missed', label: t('statusMissed') },
                { value: 'completed', label: t('statusCompleted') },
                { value: 'cancelled', label: t('statusCancelled') },
                { value: 'transferred', label: t('statusTransferred') },
              ]}
            />
            <AppSelect
              variant="pill"
              value={priorityFilter}
              onValueChange={setPriorityFilter}
              options={[
                { value: 'all', label: t('prioAll') },
                { value: 'normal', label: t('prioNormal') },
                { value: 'priority', label: t('prioPriority') },
                { value: 'vip', label: t('prioVip') },
              ]}
            />
            {(activeFilterCount > 0 || query.trim() !== '') && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-8 rounded-lg px-2.5 text-xs font-medium text-[var(--text-2)] qd-hover-fill hover:text-[var(--text)]"
              >
                {t('reset')}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSaveView}
              className="hidden h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] qd-hover-fill lg:inline-flex"
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>{t('saveCurrentView')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] qd-hover-fill whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('exportCsv')}</span>
            </button>
            <button
              type="button"
              onClick={onOpenProxyTake}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white qd-hover-primary whitespace-nowrap"
            >
              <TicketPlus className="h-3.5 w-3.5" />
              <span>{t('proxyTake')}</span>
            </button>
          </div>
        </div>

        {/* Collapsible mobile filter panel */}
        {mobileFilterOpen && (
          <div className="grid grid-cols-1 gap-2 border-t border-[var(--separator)] pt-2.5 sm:grid-cols-3 md:hidden">
            <AppSelect
              value={queueFilter}
              onValueChange={setQueueFilter}
              options={[
                { value: 'all', label: t('all') + ' · ' + t('colQueue') },
                ...queues.map((q) => ({ value: q.id, label: `[${q.prefix}] ${q.name}` })),
              ]}
            />
            <AppSelect
              value={statusFilter}
              onValueChange={setStatusFilter}
              options={[
                { value: 'active', label: t('statusActive') },
                { value: 'all', label: t('statusAll') },
                { value: 'waiting', label: t('statusWaiting') },
                { value: 'called', label: t('statusCalled') },
                { value: 'serving', label: t('statusServing') },
                { value: 'missed', label: t('statusMissed') },
                { value: 'completed', label: t('statusCompleted') },
                { value: 'cancelled', label: t('statusCancelled') },
              ]}
            />
            <AppSelect
              value={priorityFilter}
              onValueChange={setPriorityFilter}
              options={[
                { value: 'all', label: t('prioAll') },
                { value: 'normal', label: t('prioNormal') },
                { value: 'priority', label: t('prioPriority') },
                { value: 'vip', label: t('prioVip') },
              ]}
            />
            {(activeFilterCount > 0 || query.trim() !== '') && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-9 rounded-lg bg-[var(--fill)] text-xs font-medium text-[var(--text-2)]"
              >
                {t('reset')}
              </button>
            )}
          </div>
        )}

        {/* Saved Views Pills */}
        {views.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {views.map((v) => (
              <span
                key={v.id}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-2)]"
              >
                <button
                  type="button"
                  onClick={() => applySavedView(v)}
                  className="hover:text-[var(--text)]"
                >
                  {v.name}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await api.deleteView(v.id).catch(() => {})
                    setViews((prev) => prev.filter((item) => item.id !== v.id))
                  }}
                  className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                  aria-label="Delete view"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Desktop Table (>=768px) */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                  {t('colTicketNo')}
                </th>
                <th className="py-3 px-3 font-medium whitespace-nowrap">
                  {t('colQueue')}
                </th>
                <th className="py-3 px-3 font-medium whitespace-nowrap">
                  {t('colStatus')}
                </th>
                <th className="py-3 px-3 font-medium whitespace-nowrap">
                  {t('colWindow')}
                </th>
                <th className="py-3 px-3 font-medium whitespace-nowrap">
                  {t('colWait')}
                </th>
                <th className="py-3 px-3 font-medium whitespace-nowrap">
                  {t('colSource')}
                </th>
                <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                  {t('colActions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {tickets.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 text-center text-xs text-[var(--text-3)]"
                  >
                    {t('noData')}
                  </td>
                </tr>
              ) : (
                tickets.map((tk) => (
                  <tr
                    key={tk.id}
                    className="border-b border-[var(--separator)] last:border-0 transition-colors qd-hover-block"
                  >
                    <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[var(--text)] tabular-nums">
                          {tk.ticket_no}
                        </span>
                        <PriorityBadge priority={tk.priority} />
                      </div>
                      {tk.customer_tag && (
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {tk.customer_tag}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-[var(--text)]">
                      {tk.queue_name}
                      {tk.parent_ticket_no && (
                        <div className="text-[11px] text-[var(--text-3)]">
                          ← {tk.parent_ticket_no}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <TicketStatusBadge status={tk.status} />
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-[var(--text-2)]">
                      {tk.called_window_name || '—'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap tabular-nums text-[var(--text-2)]">
                      {formatDuration(tk.wait_seconds, locale)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-[var(--text-3)]">
                      {sourceLabel(tk.source)}
                    </td>
                    <td className="py-3 pl-3 pr-4 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {tk.status === 'waiting' && canDispatch && (
                          <button
                            type="button"
                            onClick={() => onOpenPriority(tk)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] qd-hover-fill hover:text-[var(--text)]"
                          >
                            <ArrowUpCircle className="h-3.5 w-3.5" />
                            <span>{t('adjustPriority')}</span>
                          </button>
                        )}
                        {(tk.status === 'waiting' ||
                          tk.status === 'called' ||
                          tk.status === 'serving') && (
                          <button
                            type="button"
                            onClick={() => onOpenTransfer(tk)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] qd-hover-fill hover:text-[var(--text)]"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            <span>{t('transfer')}</span>
                          </button>
                        )}
                        {tk.status === 'missed' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRecallMissed(tk)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>{t('recallMissed')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRequeueMissed(tk)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] qd-hover-fill"
                            >
                              <span>{t('requeueMissed')}</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => onPrintTicket(tk)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] qd-hover-fill hover:text-[var(--text)]"
                          title={t('printReceipt')}
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                        {(tk.status === 'waiting' || tk.status === 'missed') && (
                          <button
                            type="button"
                            onClick={() => handleCancelTicket(tk)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)]"
                            title={t('cancelTicket')}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards (<768px) */}
      <div className="space-y-2.5 md:hidden">
        {tickets.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
            {t('noData')}
          </div>
        ) : (
          tickets.map((tk) => (
            <div key={tk.id} className="rounded-2xl bg-[var(--block)] p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-lg font-bold text-[var(--text)] tabular-nums">
                    {tk.ticket_no}
                  </span>
                  <PriorityBadge priority={tk.priority} />
                </div>
                <TicketStatusBadge status={tk.status} />
              </div>

              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                <span>{tk.queue_name}</span>
                {tk.called_window_name && <span>{tk.called_window_name}</span>}
                <span className="tabular-nums">
                  {formatDuration(tk.wait_seconds, locale)}
                </span>
                <span>{sourceLabel(tk.source)}</span>
                {tk.customer_tag && <span>{tk.customer_tag}</span>}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--separator)] pt-2.5">
                {tk.status === 'waiting' && canDispatch && (
                  <button
                    type="button"
                    onClick={() => onOpenPriority(tk)}
                    className="h-8 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)]"
                  >
                    {t('adjustPriority')}
                  </button>
                )}
                {(tk.status === 'waiting' ||
                  tk.status === 'called' ||
                  tk.status === 'serving') && (
                  <button
                    type="button"
                    onClick={() => onOpenTransfer(tk)}
                    className="h-8 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)]"
                  >
                    {t('transfer')}
                  </button>
                )}
                {tk.status === 'missed' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleRecallMissed(tk)}
                      className="h-8 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                    >
                      {t('recallMissed')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequeueMissed(tk)}
                      className="h-8 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)]"
                    >
                      {t('requeueMissed')}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onPrintTicket(tk)}
                  className="h-8 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)]"
                >
                  {t('printReceipt')}
                </button>
                {(tk.status === 'waiting' || tk.status === 'missed') && (
                  <button
                    type="button"
                    onClick={() => handleCancelTicket(tk)}
                    className="h-8 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                  >
                    {t('cancelTicket')}
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
