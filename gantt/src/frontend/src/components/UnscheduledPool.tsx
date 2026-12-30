import { useState } from 'react'
import {
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Inbox,
} from 'lucide-react'
import { Popover as RadixPopover } from 'radix-ui'
import { UserAvatar } from '#/components/UserAvatar'
import { openDooTaskTask } from '#/lib/dootask'
import {
  DAY_MS,
  formatYmdUtc,
  parseYmdToUtcMs,
  projectAccentColor,
  todayUtcMs,
} from '#/lib/gantt-utils'
import { overlayCollisionPadding } from '#/lib/host-layout'
import { useI18n } from '#/lib/i18n'
import type { ProjectItem, TaskItem } from '#/lib/types'

export interface UnscheduledPoolProps {
  tasks: Array<TaskItem>
  projects: Array<ProjectItem>
  readonly?: boolean
  onQuickSchedule: (task: TaskItem, startMs: number, endMs: number) => void
}

function QuickSchedulePopover({
  task,
  onConfirm,
}: {
  task: TaskItem
  onConfirm: (startMs: number, endMs: number) => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const today = todayUtcMs()
  const [startYmd, setStartYmd] = useState(() => formatYmdUtc(today))
  const [endYmd, setEndYmd] = useState(() => formatYmdUtc(today + 3 * DAY_MS))

  const handleApply = () => {
    const s = parseYmdToUtcMs(startYmd)
    const e = parseYmdToUtcMs(endYmd)
    if (!s || !e) return
    onConfirm(s, Math.max(s, e))
    setOpen(false)
  }

  return (
    <RadixPopover.Root open={open} onOpenChange={setOpen}>
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)] whitespace-nowrap"
        >
          <CalendarPlus className="h-3.5 w-3.5" />
          <span>{t('quickSchedule')}</span>
        </button>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          align="end"
          side="top"
          sideOffset={6}
          collisionPadding={overlayCollisionPadding()}
          className="z-[80] w-68 rounded-2xl bg-[var(--overlay)] p-3 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <div className="mb-2.5 truncate text-xs font-semibold text-[var(--text)]">
            {task.name}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block min-w-0 space-y-1">
              <span className="text-[11px] text-[var(--text-3)]">
                {t('startDate')}
              </span>
              <input
                type="date"
                value={startYmd}
                onChange={(e) => setStartYmd(e.target.value)}
                className="gt-input h-8 text-xs"
              />
            </label>
            <label className="block min-w-0 space-y-1">
              <span className="text-[11px] text-[var(--text-3)]">
                {t('endDate')}
              </span>
              <input
                type="date"
                value={endYmd}
                min={startYmd}
                onChange={(e) => setEndYmd(e.target.value)}
                className="gt-input h-8 text-xs"
              />
            </label>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-7 rounded-lg px-2.5 text-xs text-[var(--text-2)] gt-hover-fill"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="h-7 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white gt-hover-primary"
            >
              {t('confirm')}
            </button>
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}

export function UnscheduledPool({
  tasks,
  projects,
  readonly = false,
  onQuickSchedule,
}: UnscheduledPoolProps) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const projectMap = new Map(projects.map((p) => [p.projectId, p.name]))

  return (
    <div className="shrink-0 overflow-hidden rounded-2xl bg-[var(--block)]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors gt-hover-block"
      >
        <div className="flex items-center gap-2">
          <Inbox className="h-4 w-4 text-[var(--text-3)]" />
          <span className="text-xs font-semibold text-[var(--text)]">
            {t('unscheduledTitle')}
          </span>
          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
            <span>{tasks.length}</span>
          </span>
        </div>
        <span className="text-[var(--text-3)]">
          {expanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronUp className="h-4 w-4" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="max-h-56 overflow-y-auto border-t border-[var(--separator)] px-3 py-2">
          {tasks.length === 0 ? (
            <div className="py-5 text-center text-xs text-[var(--text-3)]">
              {t('unscheduledEmpty')}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
              {tasks.map((task) => (
                <div
                  key={task.taskId}
                  className="gt-card-hover flex items-center justify-between gap-2 rounded-xl border border-[var(--separator)] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: projectAccentColor(task.projectId),
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!readonly) void openDooTaskTask(task.taskId)
                        }}
                        className="truncate text-xs font-medium text-[var(--text)] hover:text-[var(--primary-text)] hover:underline"
                      >
                        {task.name}
                      </button>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-3)]">
                      <span className="truncate">
                        {projectMap.get(task.projectId) || `#${task.projectId}`}
                      </span>
                      {task.columnName && (
                        <span className="truncate">· {task.columnName}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {task.assigneeIds[0] > 0 && (
                      <UserAvatar
                        userid={task.assigneeIds[0]}
                        size="xs"
                        clickable={!readonly}
                      />
                    )}
                    {!readonly && (
                      <>
                        <QuickSchedulePopover
                          task={task}
                          onConfirm={(s, e) => onQuickSchedule(task, s, e)}
                        />
                        <button
                          type="button"
                          title={t('openInDooTask')}
                          onClick={() => void openDooTaskTask(task.taskId)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] gt-hover-fill hover:text-[var(--text)]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
