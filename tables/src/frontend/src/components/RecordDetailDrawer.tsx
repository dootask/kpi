import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ExternalLink,
  ListPlus,
  Plus,
  Sigma,
  Trash2,
} from 'lucide-react'
import { CellRenderer } from '@/components/CellRenderer'
import { FieldTypeIcon } from '@/components/ui/Badge'
import { AnimatedDrawer } from '@/components/ui/ModalShell'
import { openDooTaskTask, registerBeforeClose } from '@/lib/dootask'
import { getDisplayText, getPrimaryField } from '@/lib/format'
import {
  recomputeRecordLocally,
  validateFormula,
} from '@/lib/formula-engine'
import { useLocale } from '@/lib/i18n'
import type { CellValue, Field, TableRecord } from '@/lib/types'

interface RecordDetailDrawerProps {
  record: TableRecord | null
  createOpen?: boolean
  createInitialCells?: Record<string, CellValue>
  fields: Field[]
  onClose: () => void
  onCommitCell: (recordId: string, fieldId: string, value: CellValue) => void
  onCreateSubmit?: (cells: Record<string, CellValue>) => Promise<void>
  onCreateTask: (record: TableRecord) => void
  onDelete: (record: TableRecord) => void
}

export function RecordDetailDrawer({
  record,
  createOpen = false,
  createInitialCells,
  fields,
  onClose,
  onCommitCell,
  onCreateSubmit,
  onCreateTask,
  onDelete,
}: RecordDetailDrawerProps) {
  const { t } = useLocale()
  const isCreate = createOpen && !record
  const open = Boolean(record) || createOpen

  const [draftCells, setDraftCells] = useState<Record<string, CellValue>>({})
  const [submitting, setSubmitting] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (createOpen) {
      setDraftCells(createInitialCells ? { ...createInitialCells } : {})
      setSubmitting(false)
      setDirty(false)
    }
  }, [createOpen, createInitialCells])

  useEffect(() => {
    if (!isCreate || !dirty) return
    let disposed = false
    let unregister: (() => void) | null = null
    void registerBeforeClose('当前新建记录尚未保存，确定离开吗？').then(
      (off) => {
        if (disposed) off()
        else unregister = off
      },
    )
    return () => {
      disposed = true
      unregister?.()
    }
  }, [isCreate, dirty])

  const draftRecord = useMemo<TableRecord | null>(() => {
    if (!isCreate) return null
    const base: TableRecord = {
      id: '__draft__',
      table_id: '',
      cells: draftCells,
      computed: {},
      version: 1,
      sort_order: 0,
      created_by: 0,
      updated_by: 0,
      created_at: '',
      updated_at: '',
    }
    return recomputeRecordLocally(fields, base)
  }, [isCreate, draftCells, fields])

  const activeRecordLive = isCreate ? draftRecord : record

  // Freeze last rendered snapshot while closing so the 220ms slide-out animation never blanks or flips mode
  const lastSnapshotRef = useRef<{
    isCreate: boolean
    record: TableRecord | null
    activeRecord: TableRecord | null
  }>({ isCreate: false, record: null, activeRecord: null })

  if (open && activeRecordLive) {
    lastSnapshotRef.current = {
      isCreate,
      record,
      activeRecord: activeRecordLive,
    }
  }

  const displayIsCreate = open ? isCreate : lastSnapshotRef.current.isCreate
  const displayRecord = open ? record : lastSnapshotRef.current.record
  const activeRecord = open
    ? activeRecordLive
    : lastSnapshotRef.current.activeRecord

  const primary = getPrimaryField(fields)
  const title = displayIsCreate
    ? t('newRecord')
    : displayRecord && primary
      ? getDisplayText(primary, displayRecord) || t('recordDetail')
      : t('recordDetail')

  const editableFields = fields.filter((f) => f.type !== 'formula')
  const formulaFields = fields.filter((f) => f.type === 'formula')
  const allFieldNames = fields.map((f) => f.name)

  async function handleSubmitCreate() {
    if (!onCreateSubmit || submitting) return
    setSubmitting(true)
    try {
      await onCreateSubmit(draftCells)
      setDirty(false)
      onClose()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AnimatedDrawer
      open={open}
      onClose={onClose}
      title={title}
      headerRight={
        !displayIsCreate && displayRecord ? (
          <button
            type="button"
            onClick={() => onDelete(displayRecord)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
            title={t('delete')}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        ) : null
      }
      footer={
        displayIsCreate ? (
          <>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-full bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmitCreate()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-sm font-medium text-white transition tb-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{submitting ? t('saving') : t('create')}</span>
            </button>
          </>
        ) : displayRecord ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onCreateTask(displayRecord)}
                className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--brand)] px-4 text-sm font-medium text-white transition tb-hover-primary md:h-8 md:text-[13px]"
              >
                <ListPlus className="h-3.5 w-3.5 shrink-0" />
                <span>{t('toDooTaskTask')}</span>
              </button>
              {displayRecord.linked_task_id && displayRecord.linked_task_id > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    void openDooTaskTask(displayRecord.linked_task_id!)
                  }
                  className="inline-flex h-10 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--info-soft)] px-3.5 text-sm font-medium text-[var(--info-text)] md:h-8 md:text-[13px]"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span>
                    {t('openTask')} #{displayRecord.linked_task_id}
                  </span>
                </button>
              ) : null}
            </div>
            <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-3)]">
              v{displayRecord.version}
            </span>
          </>
        ) : null
      }
    >
      {activeRecord && (
        <div className="space-y-5">
          {/* Editable Fields (单一 --block 表面平铺，禁卡片套卡片) */}
          <div className="space-y-3">
            {editableFields.map((field) => (
              <div
                key={field.id}
                className="flex flex-col gap-1.5 md:grid md:grid-cols-[130px_1fr] md:items-center md:gap-3"
              >
                <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
                  <FieldTypeIcon
                    type={field.type}
                    className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]"
                  />
                  <span className="truncate">{field.name}</span>
                </label>
                <div className="min-w-0">
                  <CellRenderer
                    field={field}
                    record={activeRecord}
                    onCommit={(fid, val) => {
                      if (isCreate) {
                        setDraftCells((prev) => ({ ...prev, [fid]: val }))
                        setDirty(true)
                      } else if (record) {
                        onCommitCell(record.id, fid, val)
                      }
                    }}
                    mode="drawer"
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Live MoonBit Formula Breakdown */}
          {formulaFields.length > 0 && (
            <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <Sigma className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                <span>{t('formulaBreakdown')}</span>
              </div>

              <div className="space-y-2">
                {formulaFields.map((ff) => {
                  const expr = ff.config.expression ?? ''
                  const comp = activeRecord.computed[ff.id]
                  const validation = expr
                    ? validateFormula(expr, allFieldNames)
                    : null
                  return (
                    <div
                      key={ff.id}
                      className="space-y-1.5 rounded-xl bg-[var(--fill-subtle)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[var(--text)]">
                          {ff.name}
                        </span>
                        <div className="shrink-0">
                          <CellRenderer
                            field={ff}
                            record={activeRecord}
                            onCommit={() => {}}
                            mode="drawer"
                          />
                        </div>
                      </div>
                      {expr && (
                        <div className="rounded-lg bg-[var(--block)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-2)]">
                          = {expr}
                        </div>
                      )}
                      {validation && validation.dependencies.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--text-3)]">
                          <span>{t('formulaDeps')}:</span>
                          {validation.dependencies.map((dep) => (
                            <span
                              key={dep}
                              className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[var(--text-2)]"
                            >
                              {dep}
                            </span>
                          ))}
                        </div>
                      )}
                      {comp && !comp.ok && (
                        <div className="flex items-center gap-1 text-[11px] text-[var(--danger-text)]">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {comp.error.code}: {comp.error.message}
                          </span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </AnimatedDrawer>
  )
}
