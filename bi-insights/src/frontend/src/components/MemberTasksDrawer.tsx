import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, Clock, ExternalLink, X } from 'lucide-react'
import { UserAvatarChip } from '#/components/UserAvatarChip'
import { fetchWorkload } from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import { openDooTaskTask, showToast } from '#/lib/dootask'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useLocale } from '#/lib/i18n'
import type { MemberTaskDetail, MemberWorkloadItem } from '#/lib/types'
import { useAnimatedPresence } from '#/lib/use-animated-presence'

export interface MemberTasksDrawerProps {
  member: MemberWorkloadItem | null
  projectIds: Array<number>
  onClose: () => void
}

export function MemberTasksDrawer({
  member,
  projectIds,
  onClose,
}: MemberTasksDrawerProps) {
  const { t } = useLocale()
  const open = member !== null
  const { rendered, state } = useAnimatedPresence(open, 200)

  // Freeze content while closing so exit animation has zero jitter
  const frozenMemberRef = useRef<MemberWorkloadItem | null>(null)
  if (member) {
    frozenMemberRef.current = member
  }
  const displayMember = member ?? frozenMemberRef.current

  const [tasks, setTasks] = useState<Array<MemberTaskDetail>>([])
  const [loading, setLoading] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!member) return
    let alive = true
    setLoading(true)
    void fetchWorkload({ projectIds, userid: member.userid })
      .then((res) => {
        if (alive) setTasks(res.memberTasks ?? [])
      })
      .catch(() => {
        if (alive) setTasks([])
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [member, projectIds])

  if (!rendered || !displayMember) return null

  async function handleOpenTask(taskId: number) {
    const ok = await openDooTaskTask(taskId)
    if (!ok) {
      await showToast('info', `Task #${taskId}`)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      data-state={state}
    >
      <div
        className="bi-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <aside
        className="bi-drawer-panel relative z-10 flex h-full w-full max-w-lg flex-col bg-[var(--block)]"
        data-state={state}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="bi-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)]"
            aria-label={t('close')}
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <UserAvatarChip
              userid={displayMember.userid}
              size="md"
              clickable={false}
            />
            {displayMember.isOverloaded && (
              <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger-text)] whitespace-nowrap shrink-0">
                {t('statusOverloaded')}
              </span>
            )}
          </div>
        </div>

        <div className="shrink-0 border-b border-[var(--separator)] px-4 py-3 md:px-5">
          <div className="grid grid-cols-4 gap-2 text-center text-xs tabular-nums">
            <div className="rounded-xl bg-[var(--block-2)] py-2">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('colInProgress')}
              </div>
              <div className="mt-0.5 text-sm font-bold text-[var(--text)]">
                {displayMember.inProgressCount}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] py-2">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('colOverdue')}
              </div>
              <div className="mt-0.5 text-sm font-bold text-[var(--danger-text)]">
                {displayMember.overdueCount}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] py-2">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('colHighPrio')}
              </div>
              <div className="mt-0.5 text-sm font-bold text-[var(--warning-text)]">
                {displayMember.highPriorityCount}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] py-2">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('colDone7d')}
              </div>
              <div className="mt-0.5 text-sm font-bold text-[var(--primary-text)]">
                {displayMember.completedLast7dCount}
              </div>
            </div>
          </div>
        </div>

        <div className="bi-safe-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          <h3 className="mb-2.5 text-xs font-semibold text-[var(--text-2)]">
            {t('drawerMemberTasksTitle')} ({tasks.length})
          </h3>
          {loading && tasks.length === 0 ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-16 animate-pulse rounded-xl bg-[var(--fill)]"
                />
              ))}
            </div>
          ) : tasks.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-3)]">
              {t('noData')}
            </div>
          ) : (
            <div className="space-y-2">
              {tasks.map((task) => (
                <button
                  key={task.taskId}
                  type="button"
                  onClick={() => void handleOpenTask(task.taskId)}
                  className="group flex w-full items-start justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3 text-left transition-colors hover:bg-[var(--fill-hover)]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: task.pColor }}
                      />
                      <span className="truncate text-[13px] font-medium text-[var(--text)] group-hover:text-[var(--primary-text)]">
                        {task.name}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[var(--text-2)]">
                        {task.projectName}
                      </span>
                      {task.columnName && <span>{task.columnName}</span>}
                      {task.endAt && (
                        <span className="tabular-nums">
                          {t('dueDateLabel')} {task.endAt}
                        </span>
                      )}
                      {task.isOverdue && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--danger-soft)] px-1.5 py-0.5 font-medium text-[var(--danger-text)]">
                          <AlertTriangle className="h-3 w-3" />
                          {t('riskOverdue')}
                        </span>
                      )}
                      {task.isStale && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--warning-soft)] px-1.5 py-0.5 font-medium text-[var(--warning-text)]">
                          <Clock className="h-3 w-3" />
                          {t('riskStale')}
                        </span>
                      )}
                    </div>
                  </div>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-3)] transition-colors group-hover:text-[var(--primary-text)]" />
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}
