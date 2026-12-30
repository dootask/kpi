import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  BellRing,
  CheckCircle2,
  ClipboardPlus,
  PauseCircle,
  Play,
  PlayCircle,
  Printer,
  TicketPlus,
  UserCheck,
  UserX,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  PriorityBadge,
  TicketStatusBadge,
  WindowStatusBadge,
} from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, createBacklogTaskSafe, showToast } from '@/lib/dootask'
import { formatDuration, useI18n } from '@/lib/i18n'
import type { QueueItem, Site, Ticket, WindowItem } from '@/lib/types'

export function WindowDeskTab({
  site,
  queues,
  windows,
  selectedWindowId,
  onSelectWindow,
  onRefresh,
  onOpenProxyTake,
  onOpenTransfer,
  onPrintTicket,
}: {
  site: Site
  queues: QueueItem[]
  windows: WindowItem[]
  selectedWindowId: string
  onSelectWindow: (id: string) => void
  onRefresh: () => void
  onOpenProxyTake: () => void
  onOpenTransfer: (ticket: Ticket) => void
  onPrintTicket: (ticket: Ticket) => void
}) {
  const { t, locale } = useI18n()
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [queueFilter, setQueueFilter] = useState<string>('')
  const deskRef = useRef<HTMLDivElement>(null)

  const activeWindow =
    windows.find((w) => w.id === selectedWindowId) ?? windows[0] ?? null
  const currentTicket = activeWindow?.current_ticket ?? null
  const boundQueues = activeWindow
    ? queues.filter((q) => activeWindow.skill_queue_ids.includes(q.id))
    : queues
  const allPaused =
    windows.length > 0 && windows.every((w) => w.status !== 'open')
  const totalWaiting = queues.reduce((acc, q) => acc + (q.waiting_count ?? 0), 0)
  const openWinCount = windows.filter((w) => w.status === 'open').length

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyAction) return
    setBusyAction(key)
    try {
      await fn()
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleCallNext = () => {
    if (!activeWindow) return
    void runAction('call', async () => {
      const res = await api.callNext(activeWindow.id, queueFilter)
      void showToast(
        'success',
        t('calledSuccess', { no: res.ticket.ticket_no, win: activeWindow.name }),
      )
    })
  }

  const handleRecall = () => {
    if (!activeWindow || !currentTicket) return
    void runAction('recall', async () => {
      await api.recallTicket(activeWindow.id, currentTicket.id)
      void showToast('info', t('recalledSuccess', { no: currentTicket.ticket_no }))
    })
  }

  const handleServe = () => {
    if (!activeWindow || !currentTicket) return
    void runAction('serve', async () => {
      await api.startServing(activeWindow.id, currentTicket.id)
      void showToast('success', t('servingStarted', { no: currentTicket.ticket_no }))
    })
  }

  const handleComplete = () => {
    if (!activeWindow || !currentTicket) return
    void runAction('complete', async () => {
      await api.completeTicket(activeWindow.id, currentTicket.id)
      void showToast('success', t('completedSuccess', { no: currentTicket.ticket_no }))
    })
  }

  const handleMissed = async () => {
    if (!activeWindow || !currentTicket) return
    const ok = await confirmAction({
      title: t('missedConfirmTitle'),
      content: t('missedConfirmBody', { no: currentTicket.ticket_no }),
      okType: 'warning',
    })
    if (!ok) return
    void runAction('missed', async () => {
      await api.markMissed(activeWindow.id, currentTicket.id, 'No show at counter')
      void showToast('warning', t('missedSuccess', { no: currentTicket.ticket_no }))
    })
  }

  const handleToggleWindowStatus = async () => {
    if (!activeWindow) return
    if (activeWindow.status === 'open') {
      const ok = await confirmAction({
        title: t('pauseWindow'),
        content: t('windowStatusPauseConfirm'),
        okType: 'warning',
      })
      if (!ok) return
      void runAction('pause', async () => {
        await api.setWindowStatus(activeWindow.id, 'paused', 'Temporary pause')
      })
    } else {
      void runAction('resume', async () => {
        await api.setWindowStatus(activeWindow.id, 'open')
      })
    }
  }

  const handleEscalateBacklog = async () => {
    const res = await createBacklogTaskSafe({
      siteName: site.name,
      windowName: activeWindow?.name || site.name,
      waitingCount: totalWaiting,
      openWindows: openWinCount,
      timestamp: new Date().toLocaleString(),
      deepLink: window.location.href,
    })
    if (res) {
      void showToast('success', t('backlogTaskCreated', { id: res.taskId }))
    } else {
      void showToast('info', t('backlogTaskUnavailable'))
    }
  }

  // Focused-only keyboard shortcuts (NEVER intercepts Cmd/Ctrl+K or input fields)
  useEffect(() => {
    const el = deskRef.current
    if (!el) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      const key = e.key.toLowerCase()
      if (key === 'n' && !currentTicket && activeWindow?.status === 'open') {
        e.preventDefault()
        handleCallNext()
      } else if (key === 'r' && currentTicket?.status === 'called') {
        e.preventDefault()
        handleRecall()
      } else if (key === 's' && currentTicket?.status === 'called') {
        e.preventDefault()
        handleServe()
      } else if (key === 'c' && currentTicket?.status === 'serving') {
        e.preventDefault()
        handleComplete()
      } else if (key === 'm' && currentTicket?.status === 'called') {
        e.preventDefault()
        void handleMissed()
      }
    }
    el.addEventListener('keydown', onKeyDown)
    return () => el.removeEventListener('keydown', onKeyDown)
  })

  return (
    <div
      ref={deskRef}
      tabIndex={-1}
      className="space-y-4 outline-none"
    >
      {allPaused && (
        <div className="flex items-center gap-2.5 rounded-2xl bg-[var(--warning-soft)] px-4 py-3 text-xs font-medium text-[var(--warning-text)]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{t('allWindowsPausedBanner')}</span>
        </div>
      )}

      {/* Counter Control Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl bg-[var(--block)] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="min-w-0 flex-1 sm:w-56 sm:flex-none">
            <AppSelect
              value={activeWindow?.id ?? ''}
              onValueChange={onSelectWindow}
              options={windows.map((w) => ({
                value: w.id,
                label: `${w.name} · ${w.zone}`,
              }))}
              placeholder={t('selectWindow')}
            />
          </div>
          {activeWindow && <WindowStatusBadge status={activeWindow.status} />}
          {boundQueues.length > 1 && (
            <div className="w-full sm:w-auto">
              <AppSelect
                variant="pill"
                value={queueFilter}
                onValueChange={setQueueFilter}
                options={[
                  { value: '', label: t('all') + ' · ' + t('queueLabel') },
                  ...boundQueues.map((q) => ({
                    value: q.id,
                    label: `[${q.prefix}] ${q.name}`,
                  })),
                ]}
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenProxyTake}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] qd-hover-fill whitespace-nowrap"
          >
            <TicketPlus className="h-3.5 w-3.5 shrink-0" />
            <span>{t('proxyTake')}</span>
          </button>
          <button
            type="button"
            onClick={handleEscalateBacklog}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] qd-hover-fill whitespace-nowrap"
          >
            <ClipboardPlus className="h-3.5 w-3.5 shrink-0" />
            <span>{t('escalateBacklog')}</span>
          </button>
          {activeWindow && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleToggleWindowStatus}
              className={`inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg px-3 text-xs font-medium whitespace-nowrap ${
                activeWindow.status === 'open'
                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                  : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
              }`}
            >
              {activeWindow.status === 'open' ? (
                <>
                  <PauseCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('pauseWindow')}</span>
                </>
              ) : (
                <>
                  <PlayCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('resumeWindow')}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Active Counter Ticket Hero + Live Queue Load */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Active Ticket Console */}
        <div className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-5 lg:col-span-7">
          {currentTicket ? (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-[var(--text-3)]">
                    {t('currentServing')} · {activeWindow?.name}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2.5">
                    <span className="text-5xl font-bold tracking-tight text-[var(--text)] tabular-nums sm:text-6xl">
                      {currentTicket.ticket_no}
                    </span>
                    <TicketStatusBadge status={currentTicket.status} />
                    <PriorityBadge priority={currentTicket.priority} />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onPrintTicket(currentTicket)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] qd-hover-fill hover:text-[var(--text)]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('printReceipt')}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 text-xs sm:grid-cols-4">
                <div>
                  <div className="text-[var(--text-3)]">{t('colQueue')}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {currentTicket.queue_name}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('colWait')}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)] tabular-nums">
                    {formatDuration(currentTicket.wait_seconds, locale)}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('colSource')}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {t('callCount', { n: currentTicket.call_count })}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('customerTagLabel').split('（')[0]}</div>
                  <div className="mt-0.5 truncate font-medium text-[var(--text)]">
                    {currentTicket.customer_tag || '—'}
                  </div>
                </div>
              </div>

              {currentTicket.notes && (
                <div className="rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-2)]">
                  {currentTicket.notes}
                </div>
              )}

              {/* Primary Counter Action Buttons */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {currentTicket.status === 'called' && (
                  <>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleServe}
                      className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--brand)] px-5 text-sm font-semibold text-white qd-hover-primary disabled:opacity-50"
                    >
                      <UserCheck className="h-4 w-4" />
                      <span>{t('startServing')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleRecall}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] qd-hover-fill disabled:opacity-50"
                    >
                      <BellRing className="h-4 w-4" />
                      <span>{t('recall')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleMissed}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--danger-soft)] px-4 text-xs font-medium text-[var(--danger-text)] disabled:opacity-50"
                    >
                      <UserX className="h-4 w-4" />
                      <span>{t('markMissed')}</span>
                    </button>
                  </>
                )}

                {currentTicket.status === 'serving' && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleComplete}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--brand)] px-6 text-sm font-semibold text-white qd-hover-primary disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{t('completeService')}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onOpenTransfer(currentTicket)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] qd-hover-fill disabled:opacity-50"
                >
                  <ArrowRightLeft className="h-4 w-4" />
                  <span>{t('transfer')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                <Play className="h-7 w-7" />
              </div>
              <div className="mt-4 text-base font-semibold text-[var(--text)]">
                {activeWindow
                  ? `${activeWindow.name} · ${t('windowIdle')}`
                  : t('noData')}
              </div>
              <p className="mt-1.5 max-w-md text-xs text-[var(--text-3)]">
                {t('windowIdleHint')}
              </p>
              <button
                type="button"
                disabled={
                  !activeWindow ||
                  activeWindow.status !== 'open' ||
                  busyAction !== null
                }
                onClick={handleCallNext}
                className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--brand)] px-7 text-sm font-semibold text-white qd-hover-primary disabled:opacity-50"
              >
                <BellRing className="h-4 w-4" />
                <span>{t('callNext')}</span>
              </button>
            </div>
          )}

          <div className="mt-5 flex items-center justify-between border-t border-[var(--separator)] pt-3 text-[11px] text-[var(--text-3)]">
            <span>{t('shortcutHint')}</span>
            <span className="tabular-nums">
              {site.service_date} · {site.timezone}
            </span>
          </div>
        </div>

        {/* Right: Queue Load Overview */}
        <div className="rounded-2xl bg-[var(--block)] p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('queueLoadTitle')}
            </h3>
            <span className="inline-flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-semibold leading-none text-[var(--primary-text)] tabular-nums">
              <span>{totalWaiting}</span>
            </span>
          </div>

          <div className="space-y-2.5">
            {queues.map((q) => {
              const isBound = activeWindow?.skill_queue_ids.includes(q.id)
              return (
                <div
                  key={q.id}
                  className="rounded-xl bg-[var(--block-2)] p-3.5 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-xs font-bold text-[var(--primary-text)]">
                        {q.prefix}
                      </span>
                      <span className="truncate text-sm font-medium text-[var(--text)]">
                        {q.name}
                      </span>
                      {isBound && (
                        <span className="size-2 shrink-0 rounded-full bg-[var(--brand)]" />
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
                      <span className="text-lg font-bold text-[var(--text)]">
                        {q.waiting_count ?? 0}
                      </span>
                      <span className="text-xs text-[var(--text-3)]">
                        {t('waitingUnit')}
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                    <span className="tabular-nums">
                      {q.open_windows ?? 0} {t('openWinUnit')}
                      {(q.priority_waiting_count ?? 0) > 0 &&
                        ` · ${t('prioPriority')} ${q.priority_waiting_count}`}
                    </span>
                    <span
                      className={
                        q.estimate_status === 'paused'
                          ? 'font-medium text-[var(--warning-text)]'
                          : q.estimate_status === 'ok'
                            ? 'font-medium text-[var(--primary-text)] tabular-nums'
                            : 'text-[var(--text-3)]'
                      }
                    >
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
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* All Counters Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {windows.map((w) => {
          const selected = w.id === activeWindow?.id
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => onSelectWindow(w.id)}
              className={`qd-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 text-left transition-shadow ${
                selected ? 'ring-2 ring-[var(--brand)] ring-inset' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold text-[var(--text)]">
                  {w.name}
                </span>
                <WindowStatusBadge status={w.status} />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold text-[var(--text)] tabular-nums">
                  {w.current_ticket_no || '—'}
                </span>
                <span className="truncate text-xs text-[var(--text-3)]">
                  {w.clerk_name || w.zone}
                </span>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
