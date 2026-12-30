import { useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Edit3,
  FolderKanban,
  MoreHorizontal,
  Plus,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { AnimatedDrawer } from '@/components/ui/ModalShell'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { TableSummary, Workbook } from '@/lib/types'

interface SidebarProps {
  workbooks: Workbook[]
  activeWorkbookId: string | null
  activeTableId: string | null
  desktopOpen: boolean
  mobileOpen: boolean
  onCloseMobile: () => void
  onSelectTable: (workbookId: string, tableId: string) => void
  onCreateWorkbook: () => void
  onEditWorkbook: (wb: Workbook) => void
  onDeleteWorkbook: (wb: Workbook) => void
  onCreateTable: (workbookId: string) => void
  onEditTable: (table: TableSummary) => void
  onDeleteTable: (table: TableSummary) => void
  onAICreateTable: () => void
}

const SIDEBAR_WIDTH_KEY = 'dootask:tables:sidebar-width'
const DEFAULT_SIDEBAR_WIDTH = 224
const MIN_SIDEBAR_WIDTH = 180
const MAX_SIDEBAR_WIDTH = 380

function readSavedSidebarWidth(): number {
  try {
    const raw = Number(window.localStorage.getItem(SIDEBAR_WIDTH_KEY))
    if (Number.isFinite(raw) && raw >= MIN_SIDEBAR_WIDTH && raw <= MAX_SIDEBAR_WIDTH) {
      return Math.round(raw)
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SIDEBAR_WIDTH
}

export function Sidebar({
  workbooks,
  activeWorkbookId,
  activeTableId,
  desktopOpen,
  mobileOpen,
  onCloseMobile,
  onSelectTable,
  onCreateWorkbook,
  onEditWorkbook,
  onDeleteWorkbook,
  onCreateTable,
  onEditTable,
  onDeleteTable,
  onAICreateTable,
}: SidebarProps) {
  const { locale, t } = useLocale()
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [width, setWidth] = useState<number>(readSavedSidebarWidth)
  const [resizing, setResizing] = useState(false)
  const widthRef = useRef(width)
  widthRef.current = width

  function startResize(e: React.MouseEvent) {
    e.preventDefault()
    const startX = e.clientX
    const startW = widthRef.current
    setResizing(true)
    const prevSelect = document.body.style.userSelect
    const prevCursor = document.body.style.cursor
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'

    const onMove = (ev: MouseEvent) => {
      const next = Math.max(
        MIN_SIDEBAR_WIDTH,
        Math.min(MAX_SIDEBAR_WIDTH, Math.round(startW + (ev.clientX - startX))),
      )
      widthRef.current = next
      setWidth(next)
    }

    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.style.userSelect = prevSelect
      document.body.style.cursor = prevCursor
      setResizing(false)
      try {
        window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(widthRef.current))
      } catch {
        // ignore storage errors
      }
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  function resetWidth() {
    widthRef.current = DEFAULT_SIDEBAR_WIDTH
    setWidth(DEFAULT_SIDEBAR_WIDTH)
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(DEFAULT_SIDEBAR_WIDTH))
    } catch {
      // ignore storage errors
    }
  }

  function toggleWb(id: string) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const renderContent = (inDrawer: boolean) => (
    <div className="flex h-full min-h-0 flex-col">
      {!inDrawer && (
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--separator)] px-3.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            {t('workbooks')}
          </span>
          <button
            type="button"
            onClick={onCreateWorkbook}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('newRecordShort')}</span>
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-2.5 py-2.5">
        {workbooks.length === 0 ? (
          <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-6 text-center text-xs text-[var(--text-3)]">
            {t('emptyWorkbooks')}
          </div>
        ) : (
          workbooks.map((wb) => {
            const isOpen = !collapsed[wb.id]
            const isWbActive = wb.id === activeWorkbookId
            return (
              <div key={wb.id} className="space-y-0.5">
                <div
                  className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 transition ${
                    isWbActive
                      ? 'bg-[var(--fill)] text-[var(--text)]'
                      : 'text-[var(--text-2)] tb-hover-fill'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleWb(wb.id)}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-3)] hover:text-[var(--text)]"
                  >
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (wb.tables[0]) {
                        onSelectTable(wb.id, wb.tables[0].id)
                        onCloseMobile()
                      } else {
                        toggleWb(wb.id)
                      }
                    }}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[var(--brand)]" />
                    <span className="truncate text-[13px] font-medium">
                      {wb.name}
                    </span>
                  </button>

                  <DropdownMenu.Root>
                    <DropdownMenu.Trigger asChild>
                      <button
                        type="button"
                        onClick={(e) => e.stopPropagation()}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-3)] opacity-70 hover:bg-[var(--fill-hover)] hover:text-[var(--text)] hover:opacity-100"
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content
                        align="end"
                        sideOffset={4}
                        collisionPadding={overlayCollisionPadding()}
                        className="z-[90] w-40 rounded-xl bg-[var(--overlay)] p-1 text-xs text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                        style={{ boxShadow: 'var(--overlay-shadow)' }}
                      >
                        <DropdownMenu.Item
                          onSelect={() => onCreateTable(wb.id)}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                        >
                          <Plus className="h-3.5 w-3.5 text-[var(--text-3)]" />
                          <span>{t('newTable')}</span>
                        </DropdownMenu.Item>
                        <DropdownMenu.Item
                          onSelect={() => onEditWorkbook(wb)}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-[var(--text-3)]" />
                          <span>{t('editWorkbook')}</span>
                        </DropdownMenu.Item>
                        <DropdownMenu.Separator className="my-1 h-px bg-[var(--separator)]" />
                        <DropdownMenu.Item
                          onSelect={() => onDeleteWorkbook(wb)}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[var(--danger-text)] outline-none data-[highlighted]:bg-[var(--danger-soft)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{t('delete')}</span>
                        </DropdownMenu.Item>
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
                </div>

                {isOpen && (
                  <div className="ml-4 space-y-0.5 border-l border-[var(--separator)] pl-2">
                    {wb.tables.map((tbl) => {
                      const active = tbl.id === activeTableId
                      return (
                        <div
                          key={tbl.id}
                          className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 transition ${
                            active
                              ? 'bg-[var(--primary-soft)] font-medium text-[var(--primary-text)]'
                              : 'text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectTable(wb.id, tbl.id)
                              onCloseMobile()
                            }}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[13px]"
                          >
                            <Table2 className="h-3.5 w-3.5 shrink-0 opacity-75" />
                            <span className="truncate">{tbl.name}</span>
                            <span className="ml-auto shrink-0 text-[11px] tabular-nums opacity-60">
                              {tbl.record_count}
                            </span>
                          </button>
                          <DropdownMenu.Root>
                            <DropdownMenu.Trigger asChild>
                              <button
                                type="button"
                                onClick={(e) => e.stopPropagation()}
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-3)] opacity-0 invisible transition group-hover:opacity-100 group-hover:visible pointer-coarse:opacity-100 pointer-coarse:visible hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                              >
                                <MoreHorizontal className="h-3 w-3" />
                              </button>
                            </DropdownMenu.Trigger>
                            <DropdownMenu.Portal>
                              <DropdownMenu.Content
                                align="end"
                                sideOffset={4}
                                collisionPadding={overlayCollisionPadding()}
                                className="z-[90] w-36 rounded-xl bg-[var(--overlay)] p-1 text-xs text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                                style={{ boxShadow: 'var(--overlay-shadow)' }}
                              >
                                <DropdownMenu.Item
                                  onSelect={() => onEditTable(tbl)}
                                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                                >
                                  <Edit3 className="h-3.5 w-3.5 text-[var(--text-3)]" />
                                  <span>{t('rename')}</span>
                                </DropdownMenu.Item>
                                <DropdownMenu.Item
                                  onSelect={() => onDeleteTable(tbl)}
                                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[var(--danger-text)] outline-none data-[highlighted]:bg-[var(--danger-soft)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>{t('delete')}</span>
                                </DropdownMenu.Item>
                              </DropdownMenu.Content>
                            </DropdownMenu.Portal>
                          </DropdownMenu.Root>
                        </div>
                      )
                    })}

                    <button
                      type="button"
                      onClick={() => onCreateTable(wb.id)}
                      className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-[var(--text-3)] transition hover:bg-[var(--fill-subtle)] hover:text-[var(--text)]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>{t('newTable')}</span>
                    </button>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Subtle AI Create Table footer button */}
      <div className="shrink-0 border-t border-[var(--separator)] p-2.5">
        <button
          type="button"
          onClick={() => {
            onAICreateTable()
            onCloseMobile()
          }}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--primary-soft)]/80 px-3 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>{t('aiCreateTable')}</span>
        </button>
      </div>
    </div>
  )

  return (
    <>
      {/* Desktop collapsible & resizable sidebar (flush inside unified workspace card) */}
      {desktopOpen && (
        <aside
          className="relative hidden shrink-0 flex-col border-r border-[var(--separator)] bg-[var(--block-2)]/75 md:flex"
          style={{ width }}
        >
          {renderContent(false)}
          {/* Draggable vertical splitter handle (double-click to reset) */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-valuenow={width}
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuemax={MAX_SIDEBAR_WIDTH}
            onMouseDown={startResize}
            onDoubleClick={resetWidth}
            title={
              locale === 'zh'
                ? '拖动调整宽度（双击恢复默认）'
                : 'Drag to resize (double-click to reset)'
            }
            className="group/splitter absolute inset-y-0 -right-1 z-30 w-2 cursor-col-resize select-none"
          >
            <div
              className={`mx-auto h-full w-[2px] transition-colors ${
                resizing
                  ? 'bg-[var(--brand)]'
                  : 'bg-transparent group-hover/splitter:bg-[var(--brand)]/60'
              }`}
            />
          </div>
        </aside>
      )}

      {/* Mobile slide-over drawer */}
      <AnimatedDrawer
        open={mobileOpen}
        onClose={onCloseMobile}
        side="left"
        widthClass="max-w-[290px]"
        title={t('workbooks')}
        headerRight={
          <button
            type="button"
            onClick={onCreateWorkbook}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('newRecordShort')}</span>
          </button>
        }
      >
        <div className="-mx-4 -my-4 h-full">{renderContent(true)}</div>
      </AnimatedDrawer>
    </>
  )
}
