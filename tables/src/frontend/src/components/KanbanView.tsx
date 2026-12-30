import { useMemo, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, ListPlus, Plus, Sigma } from 'lucide-react'
import { AppSelect } from '@/components/ui/AppSelect'
import { MemberChip, OptionPill } from '@/components/ui/Badge'
import {
  getDisplayText,
  getOptionColorStyle,
  getPrimaryField,
  resolveSelectOption,
} from '@/lib/format'
import { useLocale } from '@/lib/i18n'
import type {
  CellValue,
  Field,
  MemberRef,
  OptionColor,
  TableRecord,
} from '@/lib/types'

interface KanbanViewProps {
  fields: Field[]
  records: TableRecord[]
  kanbanFieldId: string | null
  onKanbanFieldChange: (fieldId: string) => void
  onMoveRecord: (recordId: string, fieldId: string, newOptionId: string) => void
  onOpenRecord: (record: TableRecord) => void
  onCreateRecord: (initialCells?: Record<string, CellValue>) => void
  onCreateTaskFromRecord: (record: TableRecord) => void
  onAddSelectField: () => void
}

interface KanbanColumnData {
  id: string
  label: string
  color?: OptionColor
  records: TableRecord[]
}

export function KanbanView({
  fields,
  records,
  kanbanFieldId,
  onKanbanFieldChange,
  onMoveRecord,
  onOpenRecord,
  onCreateRecord,
  onCreateTaskFromRecord,
  onAddSelectField,
}: KanbanViewProps) {
  const { t } = useLocale()
  const [draggingId, setDraggingId] = useState<string | null>(null)

  const selectFields = useMemo(
    () => fields.filter((f) => f.type === 'select'),
    [fields],
  )

  const activeField = useMemo(() => {
    return (
      selectFields.find((f) => f.id === kanbanFieldId) ??
      selectFields[0] ??
      null
    )
  }, [selectFields, kanbanFieldId])

  const primaryField = useMemo(() => getPrimaryField(fields), [fields])
  const memberField = useMemo(
    () => fields.find((f) => f.type === 'member') ?? null,
    [fields],
  )
  const previewFields = useMemo(() => {
    return fields
      .filter(
        (f) =>
          f.id !== primaryField?.id &&
          f.id !== activeField?.id &&
          f.id !== memberField?.id,
      )
      .slice(0, 3)
  }, [fields, primaryField, activeField, memberField])

  const columns: KanbanColumnData[] = useMemo(() => {
    if (!activeField) return []
    const cols: KanbanColumnData[] = (activeField.config.options ?? []).map(
      (opt) => ({
        id: opt.id,
        label: opt.label,
        color: opt.color,
        records: [],
      }),
    )
    const colMap = new Map(cols.map((c) => [c.id, c]))
    const ungrouped: KanbanColumnData = {
      id: '__ungrouped__',
      label: t('ungrouped'),
      color: 'gray',
      records: [],
    }

    for (const rec of records) {
      const opt = resolveSelectOption(activeField, rec.cells[activeField.id])
      if (opt && colMap.has(opt.id)) {
        colMap.get(opt.id)!.records.push(rec)
      } else {
        ungrouped.records.push(rec)
      }
    }

    if (ungrouped.records.length > 0 || cols.length === 0) {
      cols.push(ungrouped)
    }
    return cols
  }, [activeField, records, t])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  )

  const draggingRecord = useMemo(
    () => records.find((r) => r.id === draggingId) ?? null,
    [records, draggingId],
  )

  function handleDragStart(event: DragStartEvent) {
    setDraggingId(String(event.active.id))
  }

  function handleDragEnd(event: DragEndEvent) {
    setDraggingId(null)
    if (!activeField || !event.over) return
    const recId = String(event.active.id)
    const overId = String(event.over.id)

    let targetColId: string | null = null
    if (overId.startsWith('col:')) {
      targetColId = overId.slice(4)
    } else {
      // Dropped onto another card: locate its column
      const col = columns.find((c) => c.records.some((r) => r.id === overId))
      if (col) targetColId = col.id
    }

    if (!targetColId) return
    const currentRec = records.find((r) => r.id === recId)
    if (!currentRec) return
    const currentOpt = resolveSelectOption(
      activeField,
      currentRec.cells[activeField.id],
    )
    const currentColId = currentOpt?.id ?? '__ungrouped__'
    if (currentColId === targetColId) return

    onMoveRecord(
      recId,
      activeField.id,
      targetColId === '__ungrouped__' ? '' : targetColId,
    )
  }

  if (!activeField) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center rounded-2xl bg-[var(--block)] p-10 text-center">
        <div className="text-sm font-medium text-[var(--text)]">
          {t('kanbanNoSelectField')}
        </div>
        <button
          type="button"
          onClick={onAddSelectField}
          className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white tb-hover-primary"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('kanbanAddSelectField')}</span>
        </button>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 md:bg-[var(--canvas)]/40 md:p-4">
      {/* Kanban group selector */}
      <div className="flex items-center gap-2">
        <span className="text-xs text-[var(--text-3)]">
          {t('kanbanGroupField')}:
        </span>
        <AppSelect
          variant="pill"
          value={activeField.id}
          onValueChange={onKanbanFieldChange}
          options={selectFields.map((f) => ({ value: f.id, label: f.name }))}
          active
        />
      </div>

      {/* Draggable Columns */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="tb-safe-bottom flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2">
          {columns.map((col) => (
            <KanbanColumn
              key={col.id}
              column={col}
              primaryField={primaryField}
              memberField={memberField}
              previewFields={previewFields}
              onOpenRecord={onOpenRecord}
              onCreateTaskFromRecord={onCreateTaskFromRecord}
              onAddCard={() =>
                onCreateRecord(
                  col.id === '__ungrouped__'
                    ? {}
                    : { [activeField.id]: col.id },
                )
              }
            />
          ))}
        </div>

        <DragOverlay>
          {draggingRecord && (
            <div className="w-[272px] rotate-1 opacity-95">
              <KanbanCardBody
                record={draggingRecord}
                primaryField={primaryField}
                memberField={memberField}
                previewFields={previewFields}
              />
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </div>
  )
}

function KanbanColumn({
  column,
  primaryField,
  memberField,
  previewFields,
  onOpenRecord,
  onCreateTaskFromRecord,
  onAddCard,
}: {
  column: KanbanColumnData
  primaryField?: Field
  memberField: Field | null
  previewFields: Field[]
  onOpenRecord: (rec: TableRecord) => void
  onCreateTaskFromRecord: (rec: TableRecord) => void
  onAddCard: () => void
}) {
  const { t } = useLocale()
  const { setNodeRef, isOver } = useDroppable({
    id: `col:${column.id}`,
  })
  const palette = getOptionColorStyle(column.color)

  return (
    <div
      ref={setNodeRef}
      className={`flex w-[280px] shrink-0 flex-col rounded-2xl bg-[var(--block-2)] p-2.5 transition-colors ${
        isOver ? 'ring-2 ring-[var(--brand)]' : ''
      }`}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
        <div className="flex min-w-0 items-center gap-2">
          <OptionPill label={column.label} color={column.color} size="xs" />
          <span
            className="text-xs font-medium tabular-nums"
            style={{ color: palette.text }}
          >
            {column.records.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onAddCard}
          className="flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
          title={t('kanbanAddCard')}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      <SortableContext
        items={column.records.map((r) => r.id)}
        strategy={verticalListSortingStrategy}
      >
        <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
          {column.records.map((rec) => (
            <SortableKanbanCard
              key={rec.id}
              record={rec}
              primaryField={primaryField}
              memberField={memberField}
              previewFields={previewFields}
              onOpen={() => onOpenRecord(rec)}
              onCreateTask={() => onCreateTaskFromRecord(rec)}
            />
          ))}
        </div>
      </SortableContext>

      <button
        type="button"
        onClick={onAddCard}
        className="mt-2 flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl text-xs font-medium text-[var(--text-3)] transition hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
      >
        <Plus className="h-3.5 w-3.5" />
        <span>{t('kanbanAddCard')}</span>
      </button>
    </div>
  )
}

function SortableKanbanCard({
  record,
  primaryField,
  memberField,
  previewFields,
  onOpen,
  onCreateTask,
}: {
  record: TableRecord
  primaryField?: Field
  memberField: Field | null
  previewFields: Field[]
  onOpen: () => void
  onCreateTask: () => void
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: record.id })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
  }

  return (
    <div ref={setNodeRef} style={style}>
      <KanbanCardBody
        record={record}
        primaryField={primaryField}
        memberField={memberField}
        previewFields={previewFields}
        onOpen={onOpen}
        onCreateTask={onCreateTask}
        dragHandleProps={{ ...attributes, ...listeners }}
      />
    </div>
  )
}

function KanbanCardBody({
  record,
  primaryField,
  memberField,
  previewFields,
  onOpen,
  onCreateTask,
  dragHandleProps,
}: {
  record: TableRecord
  primaryField?: Field
  memberField: Field | null
  previewFields: Field[]
  onOpen?: () => void
  onCreateTask?: () => void
  dragHandleProps?: Record<string, unknown>
}) {
  const { t } = useLocale()
  const title = primaryField
    ? getDisplayText(primaryField, record) || '未命名记录'
    : record.id
  const members =
    memberField && Array.isArray(record.cells[memberField.id])
      ? (record.cells[memberField.id] as MemberRef[])
      : []

  return (
    <div
      onClick={onOpen}
      className="group cursor-pointer space-y-2 rounded-xl bg-[var(--block)] p-3 shadow-xs transition tb-card-hover"
    >
      <div className="flex items-start gap-1.5">
        <button
          type="button"
          {...dragHandleProps}
          onClick={(e) => e.stopPropagation()}
          className="mt-0.5 flex h-5 w-4 shrink-0 cursor-grab items-center justify-center text-[var(--text-4)] hover:text-[var(--text-2)] active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <div className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-[var(--text)]">
          {title}
        </div>
      </div>

      {previewFields.length > 0 && (
        <div className="space-y-1 pl-5">
          {previewFields.map((pf) => {
            const val = getDisplayText(pf, record)
            if (!val) return null
            const isFormula = pf.type === 'formula'
            return (
              <div
                key={pf.id}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span className="flex items-center gap-1 truncate text-[var(--text-3)]">
                  {isFormula && (
                    <Sigma className="h-3 w-3 shrink-0 text-[var(--primary-text)]" />
                  )}
                  <span className="truncate">{pf.name}</span>
                </span>
                <span
                  className={`shrink-0 font-medium tabular-nums ${
                    isFormula
                      ? 'text-[var(--primary-text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  {val}
                </span>
              </div>
            )
          })}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pl-5 pt-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {members.slice(0, 2).map((m) => (
            <MemberChip key={m.userid} member={m} compact />
          ))}
        </div>
        {onCreateTask && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onCreateTask()
            }}
            title={t('toDooTaskTask')}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-3)] opacity-0 invisible transition group-hover:opacity-100 group-hover:visible pointer-coarse:opacity-100 pointer-coarse:visible hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)]"
          >
            <ListPlus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}
