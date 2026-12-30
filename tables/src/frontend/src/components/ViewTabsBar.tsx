import { useEffect, useRef, useState } from 'react'
import {
  Copy,
  Edit3,
  LayoutGrid,
  MoreHorizontal,
  Plus,
  Table2,
  Trash2,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { ViewConfig } from '@/lib/types'

interface ViewTabsBarProps {
  views: ViewConfig[]
  activeViewId: string | null
  onSelectView: (viewId: string) => void
  onCreateView: (type: 'grid' | 'kanban') => void
  onRenameView: (viewId: string, name: string) => void
  onDuplicateView: (viewId: string) => void
  onDeleteView: (viewId: string) => void
}

export function ViewTabsBar({
  views,
  activeViewId,
  onSelectView,
  onCreateView,
  onRenameView,
  onDuplicateView,
  onDeleteView,
}: ViewTabsBarProps) {
  const { t } = useLocale()
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (renamingId) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [renamingId])

  function startRename(view: ViewConfig) {
    setRenamingId(view.id)
    setRenameDraft(view.name)
  }

  function commitRename() {
    if (!renamingId) return
    const next = renameDraft.trim()
    if (next) {
      onRenameView(renamingId, next)
    }
    setRenamingId(null)
  }

  return (
    <div className="tb-no-scrollbar flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--separator)] bg-[var(--block)] px-3.5">
      {views.map((view) => {
        const active = view.id === activeViewId
        const isRenaming = renamingId === view.id
        const Icon = view.type === 'kanban' ? LayoutGrid : Table2

        if (isRenaming) {
          return (
            <div
              key={view.id}
              className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-2"
            >
              <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
              <input
                ref={inputRef}
                type="text"
                className="h-5 w-28 rounded bg-[var(--block)] px-1.5 text-xs font-medium text-[var(--text)] outline-none ring-1 ring-[var(--brand)]"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitRename()
                  } else if (e.key === 'Escape') {
                    setRenamingId(null)
                  }
                }}
              />
            </div>
          )
        }

        return (
          <div
            key={view.id}
            className={`group flex h-7 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs transition ${
              active
                ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                : 'font-medium text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
            }`}
          >
            <button
              type="button"
              onClick={() => onSelectView(view.id)}
              onDoubleClick={() => startRename(view)}
              className="flex items-center gap-1.5 whitespace-nowrap"
            >
              <Icon className="h-3.5 w-3.5 shrink-0 opacity-85" />
              <span>{view.name}</span>
            </button>

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  onClick={(e) => e.stopPropagation()}
                  className={`flex h-4 w-4 items-center justify-center rounded transition hover:bg-[var(--fill-hover)] ${
                    active
                      ? 'text-[var(--primary-text)] opacity-80 hover:opacity-100'
                      : 'text-[var(--text-3)] opacity-0 invisible group-hover:opacity-100 group-hover:visible pointer-coarse:opacity-100 pointer-coarse:visible'
                  }`}
                >
                  <MoreHorizontal className="h-3 w-3" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="start"
                  sideOffset={4}
                  collisionPadding={overlayCollisionPadding()}
                  className="z-[90] w-36 rounded-xl bg-[var(--overlay)] p-1 text-xs text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                  style={{ boxShadow: 'var(--overlay-shadow)' }}
                >
                  <DropdownMenu.Item
                    onSelect={() => startRename(view)}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[var(--text-3)]" />
                    <span>{t('rename')}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => onDuplicateView(view.id)}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                  >
                    <Copy className="h-3.5 w-3.5 text-[var(--text-3)]" />
                    <span>{t('viewDuplicate')}</span>
                  </DropdownMenu.Item>
                  {views.length > 1 && (
                    <>
                      <DropdownMenu.Separator className="my-1 h-px bg-[var(--separator)]" />
                      <DropdownMenu.Item
                        onSelect={() => onDeleteView(view.id)}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[var(--danger-text)] outline-none data-[highlighted]:bg-[var(--danger-soft)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t('delete')}</span>
                      </DropdownMenu.Item>
                    </>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        )
      })}

      {/* + View Dropdown */}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className="ml-0.5 inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[var(--text-3)] transition hover:bg-[var(--fill)] hover:text-[var(--text)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('viewsAdd')}</span>
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={4}
            collisionPadding={overlayCollisionPadding()}
            className="z-[90] w-44 rounded-xl bg-[var(--overlay)] p-1 text-xs text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <DropdownMenu.Item
              onSelect={() => onCreateView('grid')}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
            >
              <Table2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              <span>{t('viewNewGrid')}</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() => onCreateView('kanban')}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-[var(--info-text)]" />
              <span>{t('viewNewKanban')}</span>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  )
}
