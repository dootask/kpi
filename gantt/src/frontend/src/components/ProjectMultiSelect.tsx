import { useMemo, useState } from 'react'
import { Check, ChevronDown, FolderKanban, Search } from 'lucide-react'
import { Popover as RadixPopover } from 'radix-ui'
import { projectAccentColor } from '#/lib/gantt-utils'
import { overlayCollisionPadding } from '#/lib/host-layout'
import { useI18n } from '#/lib/i18n'
import type { ProjectItem } from '#/lib/types'

export interface ProjectMultiSelectProps {
  projects: Array<ProjectItem>
  selectedIds: Array<number>
  onChange: (nextIds: Array<number>) => void
  disabled?: boolean
}

export function ProjectMultiSelect({
  projects,
  selectedIds,
  onChange,
  disabled = false,
}: ProjectMultiSelectProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [kw, setKw] = useState('')

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const filtered = useMemo(() => {
    const q = kw.trim().toLowerCase()
    if (!q) return projects
    return projects.filter((p) => p.name.toLowerCase().includes(q))
  }, [projects, kw])

  const triggerLabel = useMemo(() => {
    if (selectedIds.length === 0) return t('selectProjects')
    if (selectedIds.length === 1) {
      const p = projects.find((item) => item.projectId === selectedIds[0])
      return p?.name || t('selectedProjectsCount', { n: 1 })
    }
    return t('selectedProjectsCount', { n: selectedIds.length })
  }, [projects, selectedIds, t])

  const toggleProject = (pid: number) => {
    if (selectedSet.has(pid)) {
      onChange(selectedIds.filter((id) => id !== pid))
    } else {
      onChange([...selectedIds, pid])
    }
  }

  return (
    <RadixPopover.Root open={open} onOpenChange={setOpen}>
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={`inline-flex h-10 md:h-8 max-w-[220px] shrink-0 items-center gap-2 rounded-full px-3 text-xs font-medium transition-colors whitespace-nowrap select-none disabled:opacity-50 ${
            selectedIds.length > 0
              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
              : 'bg-[var(--block)] text-[var(--text-2)] gt-hover-block hover:text-[var(--text)]'
          }`}
        >
          <FolderKanban className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{triggerLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-75" />
        </button>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          align="start"
          sideOffset={6}
          collisionPadding={overlayCollisionPadding()}
          className="z-[80] w-72 overflow-hidden rounded-2xl bg-[var(--overlay)] p-2 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={kw}
              onChange={(e) => setKw(e.target.value)}
              placeholder={t('selectProjects')}
              className="gt-input with-icon h-8 text-xs"
            />
          </div>

          <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-[var(--text-3)]">
            <span>{t('selectedProjectsCount', { n: selectedIds.length })}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChange(projects.map((p) => p.projectId))}
                className="font-medium text-[var(--primary-text)] hover:underline"
              >
                {t('allProjects')}
              </button>
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-[var(--text-3)] hover:text-[var(--text)] hover:underline"
              >
                {t('clearProjects')}
              </button>
            </div>
          </div>

          <div className="max-h-64 space-y-0.5 overflow-y-auto pr-0.5">
            {filtered.length === 0 ? (
              <div className="px-2 py-5 text-center text-xs text-[var(--text-3)]">
                {t('noProjectsFound')}
              </div>
            ) : (
              filtered.map((p) => {
                const checked = selectedSet.has(p.projectId)
                return (
                  <button
                    key={p.projectId}
                    type="button"
                    onClick={() => toggleProject(p.projectId)}
                    className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                      checked
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'text-[var(--text)] gt-hover-fill'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        checked
                          ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                          : 'border-[var(--fill-strong)] bg-transparent'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                    </span>
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: projectAccentColor(p.projectId) }}
                    />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {p.name}
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-3)]">
                      {p.taskComplete}/{p.taskNum}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
