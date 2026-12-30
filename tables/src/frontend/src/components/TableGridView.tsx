import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  Expand,
  Layers,
  ListPlus,
  Minus,
  MoreHorizontal,
  Plus,
  Sigma,
  Trash2,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import {
  CellRenderer,
  type CellEditCommitDirection,
} from '@/components/CellRenderer'
import { AppSelect } from '@/components/ui/AppSelect'
import {
  FieldTypeIcon,
  MemberChip,
  OptionPill,
} from '@/components/ui/Badge'
import { previewDooTaskImages } from '@/lib/dootask'
import {
  coerceImportedCell,
  computeSummaryValue,
  evaluateFormatRulesForRecord,
  getDisplayText,
  getFormatRulePalette,
  getPrimaryField,
  normalizeImageRefs,
  parseTsvClipboard,
  resolveSelectOption,
  type EvaluatedRowFormatting,
} from '@/lib/format'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  CellValue,
  Field,
  FormatRule,
  MemberRef,
  SortRule,
  SummaryAggType,
  TableRecord,
} from '@/lib/types'

export interface GridPastePayload {
  updates: Array<{ recordId: string; cells: Record<string, CellValue> }>
  creates: Array<{ cells: Record<string, CellValue> }>
  rowCount: number
  colCount: number
}

interface TableGridViewProps {
  /** Visible fields (already filtered by per-view hidden_field_ids) */
  fields: Field[]
  /** Full field schema (used for MoonBit conditional formatting evaluation) */
  allFields?: Field[]
  records: TableRecord[]
  formatRules?: FormatRule[]
  formulaEngineReady?: boolean
  selectedIds: Set<string>
  onToggleSelect: (id: string) => void
  onToggleSelectAll: () => void
  onCellCommit: (recordId: string, fieldId: string, value: CellValue) => void
  onPasteGrid?: (payload: GridPastePayload) => Promise<void>
  onOpenRecord: (record: TableRecord) => void
  onCreateRecord: (initialCells?: Record<string, CellValue>) => void
  onDeleteRecord: (record: TableRecord) => void
  onCreateTaskFromRecord: (record: TableRecord) => void
  onAddField: () => void
  onEditField: (field: Field) => void
  onDeleteField: (field: Field) => void
  onResizeField: (field: Field, width: number) => void
  sorts: SortRule[]
  onSortField: (fieldId: string, dir: 'asc' | 'desc') => void
  groupByFieldId: string | null
  onGroupByField: (fieldId: string | null) => void
  summaryConfig: Record<string, SummaryAggType>
  onSummaryChange: (fieldId: string, agg: SummaryAggType) => void
  autoFocusRecordId?: string | null
  onAutoFocusConsumed?: () => void
}

type FlatRowItem =
  | {
      kind: 'group'
      groupKey: string
      label: string
      count: number
      rawGroupVal: CellValue
    }
  | {
      kind: 'record'
      record: TableRecord
      rowIndex: number
    }

const SELECT_COL_WIDTH = 42
const ACTION_COL_WIDTH = 72
const ROW_HEIGHT = 40

function isInlineEditableType(type: Field['type']): boolean {
  return (
    type === 'text' || type === 'number' || type === 'url' || type === 'date'
  )
}

export function TableGridView({
  fields,
  allFields,
  records,
  formatRules = [],
  formulaEngineReady = false,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onCellCommit,
  onPasteGrid,
  onOpenRecord,
  onCreateRecord,
  onDeleteRecord,
  onCreateTaskFromRecord,
  onAddField,
  onEditField,
  onDeleteField,
  onResizeField,
  sorts,
  onSortField,
  groupByFieldId,
  onGroupByField,
  summaryConfig,
  onSummaryChange,
  autoFocusRecordId,
  onAutoFocusConsumed,
}: TableGridViewProps) {
  const { t } = useLocale()
  const scrollRef = useRef<HTMLDivElement>(null)
  const gridContainerRef = useRef<HTMLDivElement>(null)
  const [collapsedGroups, setCollapsedGroups] = useState<
    Record<string, boolean>
  >({})
  const [resizingWidth, setResizingWidth] = useState<Record<string, number>>({})

  // Keyboard navigation & inline edit state
  const [focusedCell, setFocusedCell] = useState<{
    rowIdx: number
    colIdx: number
  } | null>(null)
  const [isCellEditing, setIsCellEditing] = useState(false)
  const [editSignal, setEditSignal] = useState<{
    rowIdx: number
    colIdx: number
    seq: number
    initialChar: string | null
  } | null>(null)

  const schemaFields = allFields ?? fields

  const orderedFields = useMemo(() => {
    const primary = getPrimaryField(fields)
    const rest = fields.filter((f) => f.id !== primary?.id)
    return primary ? [primary, ...rest] : fields
  }, [fields])

  const groupField = useMemo(
    () => schemaFields.find((f) => f.id === groupByFieldId) ?? null,
    [schemaFields, groupByFieldId],
  )

  const flatRows: FlatRowItem[] = useMemo(() => {
    if (!groupField) {
      return records.map((record, idx) => ({
        kind: 'record',
        record,
        rowIndex: idx,
      }))
    }

    const groups = new Map<
      string,
      { label: string; rawVal: CellValue; items: TableRecord[] }
    >()

    if (groupField.type === 'select' && groupField.config.options) {
      for (const opt of groupField.config.options) {
        groups.set(opt.id, { label: opt.label, rawVal: opt.id, items: [] })
      }
    }

    for (const rec of records) {
      const raw = rec.cells[groupField.id]
      let key = '__empty__'
      let label = t('ungrouped')
      if (groupField.type === 'select' && raw) {
        const opt = resolveSelectOption(groupField, raw)
        key = opt ? opt.id : String(raw)
        label = opt ? opt.label : String(raw)
      } else {
        const txt = getDisplayText(groupField, rec)
        if (txt) {
          key = txt
          label = txt
        }
      }
      if (!groups.has(key)) {
        groups.set(key, {
          label,
          rawVal: raw ?? '',
          items: [],
        })
      }
      groups.get(key)!.items.push(rec)
    }

    const result: FlatRowItem[] = []
    let counter = 0
    for (const [key, g] of groups.entries()) {
      if (g.items.length === 0 && key === '__empty__') continue
      result.push({
        kind: 'group',
        groupKey: key,
        label: g.label,
        count: g.items.length,
        rawGroupVal: g.rawVal,
      })
      if (!collapsedGroups[key]) {
        for (const rec of g.items) {
          result.push({
            kind: 'record',
            record: rec,
            rowIndex: counter++,
          })
        }
      }
    }
    return result
  }, [groupField, records, collapsedGroups, t])

  // Visible ordered record list matching flatRows' visual rowIndex
  const visibleRecords = useMemo(() => {
    const out: TableRecord[] = []
    for (const item of flatRows) {
      if (item.kind === 'record') out.push(item.record)
    }
    return out
  }, [flatRows])

  // Map record.id -> visual rowIndex for focus & edit signal matching
  const visualRowIdxById = useMemo(() => {
    const map = new Map<string, number>()
    visibleRecords.forEach((r, idx) => map.set(r.id, idx))
    return map
  }, [visibleRecords])

  // Clamp focusedCell if rows/columns shrink
  useEffect(() => {
    if (!focusedCell) return
    if (visibleRecords.length === 0 || orderedFields.length === 0) {
      setFocusedCell(null)
      return
    }
    if (
      focusedCell.rowIdx >= visibleRecords.length ||
      focusedCell.colIdx >= orderedFields.length
    ) {
      setFocusedCell({
        rowIdx: Math.min(focusedCell.rowIdx, visibleRecords.length - 1),
        colIdx: Math.min(focusedCell.colIdx, orderedFields.length - 1),
      })
    }
  }, [focusedCell, visibleRecords.length, orderedFields.length])

  // Evaluate MoonBit formula-driven conditional formatting per record (cached)
  const formattingByRecordId = useMemo(() => {
    const map = new Map<string, EvaluatedRowFormatting>()
    const enabledRules = formatRules.filter(
      (r) => r.enabled && r.expression.trim() !== '',
    )
    if (enabledRules.length === 0 || !formulaEngineReady) return map
    for (const rec of records) {
      const evaluated = evaluateFormatRulesForRecord(
        rec,
        schemaFields,
        enabledRules,
      )
      if (
        evaluated.rowStyle ||
        Object.keys(evaluated.cellStyles).length > 0
      ) {
        map.set(rec.id, evaluated)
      }
    }
    return map
  }, [records, schemaFields, formatRules, formulaEngineReady])

  const rowVirtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) =>
      flatRows[index]?.kind === 'group' ? 36 : ROW_HEIGHT,
    overscan: 12,
  })

  const scrollToVisualRow = useCallback(
    (targetRowIdx: number) => {
      const flatIdx = flatRows.findIndex(
        (item) => item.kind === 'record' && item.rowIndex === targetRowIdx,
      )
      if (flatIdx >= 0) {
        rowVirtualizer.scrollToIndex(flatIdx, { align: 'auto' })
      }
    },
    [flatRows, rowVirtualizer],
  )

  const moveFocus = useCallback(
    (nextRow: number, nextCol: number) => {
      if (visibleRecords.length === 0 || orderedFields.length === 0) return
      const r = Math.max(0, Math.min(visibleRecords.length - 1, nextRow))
      const c = Math.max(0, Math.min(orderedFields.length - 1, nextCol))
      setFocusedCell({ rowIdx: r, colIdx: c })
      scrollToVisualRow(r)
    },
    [visibleRecords.length, orderedFields.length, scrollToVisualRow],
  )

  const handleEditNavigate = useCallback(
    (rowIdx: number, colIdx: number, dir: CellEditCommitDirection) => {
      setIsCellEditing(false)
      if (dir === 'down') {
        moveFocus(rowIdx + 1, colIdx)
      } else if (dir === 'next') {
        if (colIdx + 1 < orderedFields.length) {
          moveFocus(rowIdx, colIdx + 1)
        } else if (rowIdx + 1 < visibleRecords.length) {
          moveFocus(rowIdx + 1, 0)
        }
      } else if (dir === 'prev') {
        if (colIdx - 1 >= 0) {
          moveFocus(rowIdx, colIdx - 1)
        } else if (rowIdx - 1 >= 0) {
          moveFocus(rowIdx - 1, orderedFields.length - 1)
        }
      }
      window.requestAnimationFrame(() => {
        gridContainerRef.current?.focus({ preventScroll: true })
      })
    },
    [moveFocus, orderedFields.length, visibleRecords.length],
  )

  const triggerCellEdit = useCallback(
    (rowIdx: number, colIdx: number, initialChar: string | null = null) => {
      const field = orderedFields[colIdx]
      if (!field || !isInlineEditableType(field.type)) return
      setEditSignal((prev) => ({
        rowIdx,
        colIdx,
        seq: (prev?.seq ?? 0) + 1,
        initialChar,
      }))
    },
    [orderedFields],
  )

  // Grid-level keyboard navigation (Arrows, Tab, Shift+Tab, Enter, Escape, type-to-edit)
  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (!focusedCell || isCellEditing) return
      const active = document.activeElement
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          (active as HTMLElement).isContentEditable)
      ) {
        return
      }

      const { rowIdx, colIdx } = focusedCell
      switch (e.key) {
        case 'ArrowUp':
          e.preventDefault()
          moveFocus(rowIdx - 1, colIdx)
          return
        case 'ArrowDown':
          e.preventDefault()
          moveFocus(rowIdx + 1, colIdx)
          return
        case 'ArrowLeft':
          e.preventDefault()
          moveFocus(rowIdx, colIdx - 1)
          return
        case 'ArrowRight':
          e.preventDefault()
          moveFocus(rowIdx, colIdx + 1)
          return
        case 'Tab': {
          e.preventDefault()
          if (e.shiftKey) {
            if (colIdx > 0) moveFocus(rowIdx, colIdx - 1)
            else if (rowIdx > 0) moveFocus(rowIdx - 1, orderedFields.length - 1)
          } else {
            if (colIdx + 1 < orderedFields.length) moveFocus(rowIdx, colIdx + 1)
            else if (rowIdx + 1 < visibleRecords.length) moveFocus(rowIdx + 1, 0)
          }
          return
        }
        case 'Enter': {
          e.preventDefault()
          const field = orderedFields[colIdx]
          if (field && isInlineEditableType(field.type)) {
            triggerCellEdit(rowIdx, colIdx, null)
          } else if (field?.type === 'checkbox') {
            const rec = visibleRecords[rowIdx]
            if (rec) onCellCommit(rec.id, field.id, !Boolean(rec.cells[field.id]))
          } else {
            moveFocus(rowIdx + 1, colIdx)
          }
          return
        }
        case 'Escape':
          e.preventDefault()
          setFocusedCell(null)
          return
        default: {
          // Printable character starts editing text/number/url cell
          if (
            e.key.length === 1 &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey
          ) {
            const field = orderedFields[colIdx]
            if (
              field &&
              (field.type === 'text' ||
                field.type === 'number' ||
                field.type === 'url')
            ) {
              e.preventDefault()
              triggerCellEdit(rowIdx, colIdx, e.key)
            }
          }
        }
      }
    },
    [
      focusedCell,
      isCellEditing,
      moveFocus,
      orderedFields,
      visibleRecords,
      triggerCellEdit,
      onCellCommit,
    ],
  )

  // Global Excel / Feishu / Google Sheets TSV multi-row paste handler
  const handleGridPaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      if (!focusedCell || !onPasteGrid) return
      const active = document.activeElement
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          (active as HTMLElement).isContentEditable)
      ) {
        return
      }
      const rawText = e.clipboardData?.getData('text/plain')
      if (!rawText) return
      const matrix = parseTsvClipboard(rawText)
      if (matrix.length === 0) return

      e.preventDefault()

      // Editable visible columns starting from focusedCell.colIdx (skipping formula columns)
      const targetCols: Field[] = []
      for (let c = focusedCell.colIdx; c < orderedFields.length; c++) {
        const f = orderedFields[c]
        if (f.type === 'formula') continue
        targetCols.push(f)
      }
      if (targetCols.length === 0) return

      const updates: GridPastePayload['updates'] = []
      const creates: GridPastePayload['creates'] = []
      let maxColsApplied = 0

      for (let r = 0; r < matrix.length; r++) {
        const pastedRow = matrix[r]
        const cells: Record<string, CellValue> = {}
        let colsInRow = 0

        for (
          let c = 0;
          c < pastedRow.length && c < targetCols.length;
          c++
        ) {
          const field = targetCols[c]
          if (field.type === 'member' || field.type === 'task') continue
          cells[field.id] = coerceImportedCell(
            pastedRow[c],
            field.type,
            field.config,
          )
          colsInRow += 1
        }

        if (colsInRow === 0) continue
        if (colsInRow > maxColsApplied) maxColsApplied = colsInRow

        const targetRowIdx = focusedCell.rowIdx + r
        if (targetRowIdx < visibleRecords.length) {
          updates.push({
            recordId: visibleRecords[targetRowIdx].id,
            cells,
          })
        } else {
          creates.push({ cells })
        }
      }

      const appliedRows = updates.length + creates.length
      if (appliedRows > 0 && maxColsApplied > 0) {
        void onPasteGrid({
          updates,
          creates,
          rowCount: appliedRows,
          colCount: maxColsApplied,
        })
      }
    },
    [focusedCell, onPasteGrid, orderedFields, visibleRecords],
  )

  const columns = useMemo<ColumnDef<TableRecord>[]>(() => {
    return orderedFields.map((field, colIdx) => ({
      id: field.id,
      header: () => field.name,
      size: resizingWidth[field.id] ?? field.width ?? 150,
      cell: ({ row }) => {
        const rowIdx = visualRowIdxById.get(row.original.id) ?? -1
        const signalMatches =
          editSignal &&
          editSignal.rowIdx === rowIdx &&
          editSignal.colIdx === colIdx
        return (
          <CellRenderer
            field={field}
            record={row.original}
            onCommit={(fid, val) => onCellCommit(row.original.id, fid, val)}
            mode="grid"
            autoFocus={colIdx === 0 && row.original.id === autoFocusRecordId}
            onAutoFocusConsumed={onAutoFocusConsumed}
            externalEditTrigger={signalMatches ? editSignal.seq : undefined}
            externalInitialChar={
              signalMatches ? editSignal.initialChar : null
            }
            onEditingChange={setIsCellEditing}
            onEditNavigate={(dir) => handleEditNavigate(rowIdx, colIdx, dir)}
          />
        )
      },
    }))
  }, [
    orderedFields,
    resizingWidth,
    onCellCommit,
    autoFocusRecordId,
    onAutoFocusConsumed,
    visualRowIdxById,
    editSignal,
    handleEditNavigate,
  ])

  const table = useReactTable({
    data: records,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  })

  // Must NOT memoize on `[table]` alone because TanStack Table's instance ref is stable across data updates!
  const rowById = new Map(
    table.getRowModel().rows.map((r) => [r.original.id, r]),
  )

  function startResize(e: React.MouseEvent, field: Field) {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = resizingWidth[field.id] ?? field.width ?? 150
    let latestW = startW

    const onMove = (ev: MouseEvent) => {
      latestW = Math.max(96, Math.min(480, startW + (ev.clientX - startX)))
      setResizingWidth((prev) => ({ ...prev, [field.id]: latestW }))
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      if (latestW !== field.width) {
        onResizeField(field, latestW)
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const allSelected =
    records.length > 0 && records.every((r) => selectedIds.has(r.id))

  const primaryField = orderedFields[0]
  const totalTableWidth =
    SELECT_COL_WIDTH +
    orderedFields.reduce(
      (sum, f) => sum + (resizingWidth[f.id] ?? f.width ?? 150),
      0,
    ) +
    ACTION_COL_WIDTH +
    44

  const aggOptions = [
    { value: 'none', label: t('agg_none') },
    { value: 'sum', label: t('agg_sum') },
    { value: 'avg', label: t('agg_avg') },
    { value: 'count', label: t('agg_count') },
    { value: 'empty', label: t('agg_empty') },
  ]

  // Empty state
  if (records.length === 0 && fields.length > 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center rounded-2xl bg-[var(--block)] p-10 text-center md:rounded-none">
        <div className="text-sm font-semibold text-[var(--text)]">
          {t('emptyRecords')}
        </div>
        <div className="mt-1 text-xs text-[var(--text-3)]">
          {t('emptyRecordsHint')}
        </div>
        <button
          type="button"
          onClick={() => onCreateRecord()}
          className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white tb-hover-primary"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('newRecord')}</span>
        </button>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Desktop Virtualized Spreadsheet Grid (>= 768px) */}
      <div
        ref={gridContainerRef}
        tabIndex={-1}
        onKeyDown={handleGridKeyDown}
        onPaste={handleGridPaste}
        className="hidden min-h-0 flex-1 flex-col overflow-hidden bg-[var(--block)] outline-none md:flex"
      >
        <div ref={scrollRef} className="relative flex-1 overflow-auto">
          <div style={{ minWidth: totalTableWidth }}>
            {/* Sticky Header */}
            <div className="sticky top-0 z-20 flex h-9 items-stretch border-b border-[var(--separator)] bg-[var(--block-2)] text-xs font-medium text-[var(--text-2)]">
              {/* Checkbox header (frozen left 0) */}
              <div
                className="sticky left-0 z-30 flex shrink-0 items-center justify-center border-r border-[var(--separator)] bg-[var(--block-2)]"
                style={{ width: SELECT_COL_WIDTH }}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={
                    allSelected
                      ? true
                      : selectedIds.size > 0
                        ? 'mixed'
                        : false
                  }
                  onClick={onToggleSelectAll}
                  className={`flex h-4 w-4 items-center justify-center rounded border transition ${
                    allSelected || selectedIds.size > 0
                      ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                      : 'border-[var(--fill-strong)] bg-[var(--block)]'
                  }`}
                >
                  {allSelected ? (
                    <Check className="h-3 w-3 stroke-[2.5]" />
                  ) : selectedIds.size > 0 ? (
                    <Minus className="h-3 w-3 stroke-[2.5]" />
                  ) : null}
                </button>
              </div>

              {orderedFields.map((field, idx) => {
                const width = resizingWidth[field.id] ?? field.width ?? 150
                const isFrozen = idx === 0
                const sortRule = sorts.find((s) => s.field_id === field.id)
                return (
                  <div
                    key={field.id}
                    className={`group relative flex shrink-0 items-center justify-between gap-1 border-r border-[var(--separator)] px-2.5 select-none ${
                      isFrozen
                        ? 'sticky z-30 bg-[var(--block-2)] shadow-[2px_0_6px_-2px_rgba(0,0,0,0.08)]'
                        : ''
                    }`}
                    style={{
                      width,
                      left: isFrozen ? SELECT_COL_WIDTH : undefined,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onEditField(field)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-[var(--text)]"
                      title={
                        field.type === 'formula'
                          ? `= ${field.config.expression ?? ''}`
                          : field.name
                      }
                    >
                      <FieldTypeIcon
                        type={field.type}
                        className={`h-3.5 w-3.5 shrink-0 ${
                          field.type === 'formula'
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--text-3)]'
                        }`}
                      />
                      <span className="truncate">{field.name}</span>
                      {sortRule &&
                        (sortRule.direction === 'asc' ? (
                          <ArrowUpNarrowWide className="h-3 w-3 shrink-0 text-[var(--primary-text)]" />
                        ) : (
                          <ArrowDownWideNarrow className="h-3 w-3 shrink-0 text-[var(--primary-text)]" />
                        ))}
                    </button>

                    <DropdownMenu.Root>
                      <DropdownMenu.Trigger asChild>
                        <button
                          type="button"
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-3)] opacity-0 invisible transition group-hover:opacity-100 group-hover:visible pointer-coarse:opacity-100 pointer-coarse:visible hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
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
                            onSelect={() => onEditField(field)}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                          >
                            <Edit3 className="h-3.5 w-3.5 text-[var(--text-3)]" />
                            <span>{t('editField')}</span>
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            onSelect={() => onSortField(field.id, 'asc')}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                          >
                            <ArrowUpNarrowWide className="h-3.5 w-3.5 text-[var(--text-3)]" />
                            <span>{t('sortAsc')}</span>
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            onSelect={() => onSortField(field.id, 'desc')}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                          >
                            <ArrowDownWideNarrow className="h-3.5 w-3.5 text-[var(--text-3)]" />
                            <span>{t('sortDesc')}</span>
                          </DropdownMenu.Item>
                          {['select', 'checkbox', 'member', 'date', 'text'].includes(
                            field.type,
                          ) && (
                            <DropdownMenu.Item
                              onSelect={() =>
                                onGroupByField(
                                  groupByFieldId === field.id ? null : field.id,
                                )
                              }
                              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                            >
                              <Layers className="h-3.5 w-3.5 text-[var(--text-3)]" />
                              <span>{t('groupBy')}</span>
                            </DropdownMenu.Item>
                          )}
                          {!field.is_primary && (
                            <>
                              <DropdownMenu.Separator className="my-1 h-px bg-[var(--separator)]" />
                              <DropdownMenu.Item
                                onSelect={() => onDeleteField(field)}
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

                    {/* Column resize handle */}
                    <div
                      onMouseDown={(e) => startResize(e, field)}
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[var(--brand)]/60"
                    />
                  </div>
                )
              })}

              {/* Row actions column header */}
              <div
                className="flex shrink-0 items-center justify-center border-r border-[var(--separator)]"
                style={{ width: ACTION_COL_WIDTH }}
              />

              {/* Add field button */}
              <button
                type="button"
                onClick={onAddField}
                title={t('addField')}
                className="flex w-11 shrink-0 items-center justify-center text-[var(--text-3)] transition hover:bg-[var(--fill-hover)] hover:text-[var(--primary-text)]"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {/* Virtualized Rows */}
            <div
              style={{
                height: rowVirtualizer.getTotalSize(),
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const item = flatRows[vRow.index]
                if (!item) return null

                if (item.kind === 'group') {
                  const isCollapsed = Boolean(collapsedGroups[item.groupKey])
                  return (
                    <div
                      key={`grp-${item.groupKey}`}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: vRow.size,
                        transform: `translateY(${vRow.start}px)`,
                      }}
                      className="flex items-center gap-2 border-b border-[var(--separator)] bg-[var(--fill-subtle)] px-3 text-xs font-semibold text-[var(--text)]"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedGroups((prev) => ({
                            ...prev,
                            [item.groupKey]: !prev[item.groupKey],
                          }))
                        }
                        className="flex items-center gap-1.5"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 text-[var(--text-3)]" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-[var(--text-3)]" />
                        )}
                        <span>{item.label}</span>
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-normal leading-none tabular-nums text-[var(--text-3)]">
                          <span>{item.count}</span>
                        </span>
                      </button>
                      {groupField && (
                        <button
                          type="button"
                          onClick={() =>
                            onCreateRecord(
                              item.groupKey === '__empty__'
                                ? {}
                                : { [groupField.id]: item.rawGroupVal },
                            )
                          }
                          className="ml-2 inline-flex h-5 items-center gap-1 rounded px-1.5 text-[11px] font-normal text-[var(--text-3)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                        >
                          <Plus className="h-3 w-3" />
                          <span>{t('newRecordShort')}</span>
                        </button>
                      )}
                    </div>
                  )
                }

                const rec = item.record
                const rowIdx = item.rowIndex
                const rowModel = rowById.get(rec.id)
                const isSelected = selectedIds.has(rec.id)
                const rowFormatting = formattingByRecordId.get(rec.id)
                const rowTintBg =
                  !isSelected && rowFormatting?.rowStyle
                    ? getFormatRulePalette(rowFormatting.rowStyle).bg
                    : undefined

                return (
                  <div
                    key={rec.id}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: vRow.size,
                      transform: `translateY(${vRow.start}px)`,
                      backgroundColor: rowTintBg,
                    }}
                    className={`group flex items-stretch border-b border-[var(--separator)] transition-colors ${
                      isSelected
                        ? 'bg-[var(--primary-soft)]/50'
                        : rowTintBg
                          ? ''
                          : 'bg-[var(--block)] tb-hover-block'
                    }`}
                  >
                    {/* Checkbox + row expand (frozen left 0) */}
                    <div
                      className="sticky left-0 z-10 flex shrink-0 items-center justify-center border-r border-[var(--separator)] bg-inherit"
                      style={{
                        width: SELECT_COL_WIDTH,
                        backgroundColor: rowTintBg,
                      }}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected}
                        onClick={() => onToggleSelect(rec.id)}
                        className={`flex h-4 w-4 items-center justify-center rounded border transition ${
                          isSelected
                            ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                            : 'border-[var(--fill-strong)] bg-[var(--block)] opacity-60 group-hover:opacity-100'
                        }`}
                      >
                        {isSelected && (
                          <Check className="h-3 w-3 stroke-[2.5]" />
                        )}
                      </button>
                    </div>

                    {rowModel
                      ? rowModel.getVisibleCells().map((cell, colIdx) => {
                          const field = orderedFields[colIdx]
                          const width =
                            resizingWidth[field.id] ?? field.width ?? 150
                          const isFrozen = colIdx === 0
                          const isFocused =
                            focusedCell?.rowIdx === rowIdx &&
                            focusedCell?.colIdx === colIdx
                          const cellStyle = rowFormatting?.cellStyles[field.id]
                          const cellBg = cellStyle
                            ? getFormatRulePalette(cellStyle).bg
                            : rowTintBg
                          return (
                            <div
                              key={cell.id}
                              onClick={() => {
                                const alreadyFocused =
                                  focusedCell?.rowIdx === rowIdx &&
                                  focusedCell?.colIdx === colIdx
                                setFocusedCell({ rowIdx, colIdx })
                                if (
                                  alreadyFocused &&
                                  !isCellEditing &&
                                  isInlineEditableType(field.type)
                                ) {
                                  triggerCellEdit(rowIdx, colIdx, null)
                                } else {
                                  gridContainerRef.current?.focus({
                                    preventScroll: true,
                                  })
                                }
                              }}
                              className={`flex shrink-0 items-center overflow-hidden border-r border-[var(--separator)] px-2.5 ${
                                isFrozen
                                  ? 'sticky z-10 bg-inherit shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)]'
                                  : ''
                              } ${
                                isFocused
                                  ? 'z-10 ring-2 ring-inset ring-[var(--brand)]'
                                  : ''
                              }`}
                              style={{
                                width,
                                left: isFrozen ? SELECT_COL_WIDTH : undefined,
                                backgroundColor: cellBg,
                              }}
                            >
                              <div className="min-w-0 flex-1">
                                {flexRender(
                                  cell.column.columnDef.cell,
                                  cell.getContext(),
                                )}
                              </div>
                              {isFrozen && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    onOpenRecord(rec)
                                  }}
                                  title={t('recordDetail')}
                                  className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-3)] opacity-0 invisible transition group-hover:opacity-100 group-hover:visible pointer-coarse:opacity-100 pointer-coarse:visible hover:bg-[var(--fill-hover)] hover:text-[var(--primary-text)]"
                                >
                                  <Expand className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )
                        })
                      : null}

                    {/* Quick row actions: Convert to DooTask Task + Delete */}
                    <div
                      className="flex shrink-0 items-center justify-center gap-1 border-r border-[var(--separator)] px-1"
                      style={{ width: ACTION_COL_WIDTH }}
                    >
                      <button
                        type="button"
                        onClick={() => onCreateTaskFromRecord(rec)}
                        title={t('toDooTaskTask')}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] opacity-70 transition hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)] hover:opacity-100"
                      >
                        <ListPlus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRecord(rec)}
                        title={t('delete')}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] opacity-70 transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)] hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="w-11 shrink-0" />
                  </div>
                )
              })}
            </div>

            {/* Quick inline add row */}
            <div className="flex h-9 items-center border-b border-[var(--separator)] px-3">
              <button
                type="button"
                onClick={() => onCreateRecord()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-3)] transition hover:text-[var(--primary-text)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('newRecord')}</span>
              </button>
            </div>

            {/* Sticky Summary Footer (SUM / AVG / COUNT / EMPTY) */}
            <div className="sticky bottom-0 z-20 flex h-9 items-stretch border-t border-[var(--separator)] bg-[var(--block-2)] text-xs">
              <div
                className="sticky left-0 z-30 flex shrink-0 items-center justify-center border-r border-[var(--separator)] bg-[var(--block-2)] text-[11px] tabular-nums text-[var(--text-3)]"
                style={{ width: SELECT_COL_WIDTH }}
              >
                {records.length}
              </div>

              {orderedFields.map((field, idx) => {
                const width = resizingWidth[field.id] ?? field.width ?? 150
                const isFrozen = idx === 0
                const defaultAgg: SummaryAggType =
                  field.type === 'number' ||
                  (field.type === 'formula' && field.config.format !== 'text')
                    ? 'sum'
                    : idx === 0
                      ? 'count'
                      : 'none'
                const currentAgg = summaryConfig[field.id] ?? defaultAgg
                const val = computeSummaryValue(field, records, currentAgg)
                return (
                  <div
                    key={field.id}
                    className={`flex shrink-0 items-center justify-between gap-1 border-r border-[var(--separator)] px-1.5 ${
                      isFrozen
                        ? 'sticky z-30 bg-[var(--block-2)] shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)]'
                        : ''
                    }`}
                    style={{
                      width,
                      left: isFrozen ? SELECT_COL_WIDTH : undefined,
                    }}
                  >
                    <AppSelect
                      variant="compact"
                      className="!h-6 shrink-0 !gap-0.5 bg-transparent !px-1 text-[11px] text-[var(--text-3)] hover:bg-[var(--fill)]"
                      value={currentAgg}
                      onValueChange={(v) =>
                        onSummaryChange(field.id, v as SummaryAggType)
                      }
                      options={aggOptions}
                    />
                    {val && (
                      <span
                        title={val}
                        className="min-w-0 truncate text-right font-semibold tabular-nums text-[var(--text)]"
                      >
                        {val}
                      </span>
                    )}
                  </div>
                )
              })}

              <div
                style={{ width: ACTION_COL_WIDTH + 44 }}
                className="shrink-0"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Filled-Surface Card List (< 768px, zero horizontal scroll) */}
      <div className="tb-safe-bottom flex-1 space-y-2.5 overflow-y-auto md:hidden">
        {records.map((rec) => {
          const title = primaryField
            ? getDisplayText(primaryField, rec) || '未命名记录'
            : rec.id
          const statusField = orderedFields.find((f) => f.type === 'select')
          const statusOpt = statusField
            ? resolveSelectOption(statusField, rec.cells[statusField.id])
            : null
          const memberField = orderedFields.find((f) => f.type === 'member')
          const members =
            memberField && Array.isArray(rec.cells[memberField.id])
              ? (rec.cells[memberField.id] as MemberRef[])
              : []
          const imageField = orderedFields.find((f) => f.type === 'image')
          const images = imageField
            ? normalizeImageRefs(rec.cells[imageField.id])
            : []
          const metricFields = orderedFields
            .filter(
              (f) =>
                f.id !== primaryField?.id &&
                f.id !== statusField?.id &&
                f.id !== memberField?.id &&
                f.id !== imageField?.id,
            )
            .slice(0, 4)
          const rowFmt = formattingByRecordId.get(rec.id)
          const cardBg = rowFmt?.rowStyle
            ? getFormatRulePalette(rowFmt.rowStyle).bg
            : undefined

          return (
            <div
              key={rec.id}
              onClick={() => onOpenRecord(rec)}
              style={{ backgroundColor: cardBg }}
              className="space-y-2.5 rounded-2xl bg-[var(--block)] p-3.5 active:bg-[var(--block-hover)]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 text-sm font-semibold leading-snug text-[var(--text)]">
                  {title}
                </div>
                {statusOpt && (
                  <OptionPill
                    label={statusOpt.label}
                    color={statusOpt.color}
                    size="xs"
                  />
                )}
              </div>

              {images.length > 0 && (
                <div
                  className="flex items-center gap-1.5 overflow-x-auto tb-no-scrollbar"
                  onClick={(e) => e.stopPropagation()}
                >
                  {images.slice(0, 4).map((img, idx) => (
                    <button
                      key={`${img.url}-${idx}`}
                      type="button"
                      onClick={() =>
                        void previewDooTaskImages(
                          images.map((i) => i.url),
                          idx,
                        )
                      }
                      className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-[var(--separator)] bg-[var(--fill-subtle)]"
                    >
                      <img
                        src={img.url}
                        alt={img.name || ''}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                  {images.length > 4 && (
                    <span className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] px-2 text-xs font-medium text-[var(--text-2)]">
                      +{images.length - 4}
                    </span>
                  )}
                </div>
              )}

              {metricFields.length > 0 && (
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--fill-subtle)] p-2.5">
                  {metricFields.map((mf) => {
                    const display = getDisplayText(mf, rec)
                    const isFormula = mf.type === 'formula'
                    return (
                      <div key={mf.id} className="min-w-0">
                        <div className="flex items-center gap-1 text-[11px] text-[var(--text-3)]">
                          {isFormula && (
                            <Sigma className="h-3 w-3 shrink-0 text-[var(--primary-text)]" />
                          )}
                          <span className="truncate">{mf.name}</span>
                        </div>
                        <div
                          className={`mt-0.5 truncate text-xs font-medium tabular-nums ${
                            isFormula
                              ? 'text-[var(--primary-text)]'
                              : 'text-[var(--text)]'
                          }`}
                        >
                          {display || '—'}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 border-t border-[var(--separator)] pt-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1">
                  {members.slice(0, 2).map((m) => (
                    <MemberChip key={m.userid} member={m} compact />
                  ))}
                </div>
                <div
                  className="flex shrink-0 items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onCreateTaskFromRecord(rec)}
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                  >
                    <ListPlus className="h-3 w-3" />
                    <span>{t('toDooTaskTask')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRecord(rec)}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-3)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
