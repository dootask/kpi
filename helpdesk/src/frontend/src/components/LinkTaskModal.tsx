import { useEffect, useState } from 'react'
import { CheckCircle2, Clock, Link2, Loader2, Search, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  fetchDooTaskProjects,
  fetchDooTaskTasks,
  linkTicketTaskApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  DooTaskProjectLite,
  DooTaskTaskLite,
  EnrichedTicketTaskLink,
} from '@/lib/types'

export function LinkTaskModal({
  open,
  ticketId,
  linkedTaskIds,
  onClose,
  onLinked,
}: {
  open: boolean
  ticketId: string
  linkedTaskIds: Array<number>
  onClose: () => void
  onLinked: (task: EnrichedTicketTaskLink) => void
}) {
  const { t } = useLocale()
  const { mounted, state: animState } = useAnimatedPresence(open, 180)
  const [projects, setProjects] = useState<Array<DooTaskProjectLite>>([])
  const [projectId, setProjectId] = useState<string>('all')
  const [keyword, setKeyword] = useState('')
  const [tasks, setTasks] = useState<Array<DooTaskTaskLite>>([])
  const [loading, setLoading] = useState(false)
  const [directId, setDirectId] = useState('')
  const [bindingId, setBindingId] = useState<number | null>(null)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    fetchDooTaskProjects()
      .then((res) => setProjects(res.projects))
      .catch(() => setProjects([]))
  }, [open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    const timer = window.setTimeout(() => {
      fetchDooTaskTasks({
        projectId: projectId !== 'all' ? Number(projectId) : undefined,
        keyword: keyword.trim() || undefined,
      })
        .then((res) => {
          if (!cancelled) setTasks(res.tasks)
        })
        .catch(() => {
          if (!cancelled) setTasks([])
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 180)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, projectId, keyword])

  if (!mounted) return null

  const bindTask = async (taskId: number) => {
    if (!Number.isInteger(taskId) || taskId <= 0) return
    setBindingId(taskId)
    try {
      const res = await linkTicketTaskApi(ticketId, taskId)
      if (res.alreadyLinked) {
        await showToast('info', t('taskAlreadyLinked'))
      } else {
        await showToast('success', t('taskLinkedSuccess', { id: taskId }))
      }
      onLinked(res.task)
      setDirectId('')
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBindingId(null)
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
          <h2 className="text-base font-semibold text-[var(--text)]">
            {t('linkTaskModalTitle')}
          </h2>
        </div>

        <div className="p-4 space-y-3 border-b border-[var(--separator)]">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <AppSelect
              value={projectId}
              onValueChange={setProjectId}
              className="w-full"
              options={[
                { value: 'all', label: t('allProjects') },
                ...projects.map((p) => ({ value: String(p.id), label: p.name })),
              ]}
            />
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t('searchTasksPlaceholder')}
                className="hd-input with-icon"
              />
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              const id = Number.parseInt(directId.trim(), 10)
              if (Number.isInteger(id) && id > 0) void bindTask(id)
            }}
            className="flex items-center gap-2"
          >
            <input
              type="number"
              min={1}
              value={directId}
              onChange={(e) => setDirectId(e.target.value)}
              placeholder={t('quickBindById')}
              className="hd-input flex-1"
            />
            <button
              type="submit"
              disabled={bindingId !== null || !directId.trim()}
              className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{t('bindBtn')}</span>
            </button>
          </form>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {loading ? (
            <div className="flex py-10 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--brand)]" />
            </div>
          ) : tasks.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--text-3)]">
              {t('noTasksFound')}
            </p>
          ) : (
            tasks.map((tk) => {
              const already = linkedTaskIds.includes(tk.id)
              return (
                <div
                  key={tk.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-[var(--text-2)] shrink-0">
                        #{tk.id}
                      </span>
                      <span className="truncate text-sm font-medium text-[var(--text)]">
                        {tk.name}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                      {tk.projectName && <span>{tk.projectName}</span>}
                      {tk.completed ? (
                        <span className="inline-flex items-center gap-0.5 text-[var(--primary-text)]">
                          <CheckCircle2 className="h-3 w-3" />
                          {t('taskCompleted')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-[var(--info-text)]">
                          <Clock className="h-3 w-3" />
                          {tk.flowItemName || t('taskInProgress')}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={already || bindingId !== null}
                    onClick={() => void bindTask(tk.id)}
                    className={`inline-flex h-9 md:h-8 min-w-[64px] items-center justify-center gap-1 rounded-lg px-3 text-xs font-medium whitespace-nowrap shrink-0 ${
                      already
                        ? 'bg-[var(--fill)] text-[var(--text-3)]'
                        : 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
                    }`}
                  >
                    {bindingId === tk.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : already ? (
                      '已关联'
                    ) : (
                      t('bindBtn')
                    )}
                  </button>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
