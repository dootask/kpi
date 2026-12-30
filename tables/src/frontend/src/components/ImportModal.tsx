import { useEffect, useRef, useState } from 'react'
import { FileSpreadsheet, Upload } from 'lucide-react'
import { AppSelect } from '@/components/ui/AppSelect'
import { AnimatedModal } from '@/components/ui/ModalShell'
import { showToast } from '@/lib/dootask'
import {
  parseSpreadsheetFile,
  type ParsedImportColumn,
  type ParsedImportData,
} from '@/lib/excel'
import { coerceImportedCell } from '@/lib/format'
import { useLocale } from '@/lib/i18n'
import type { CellValue, Field, FieldConfig, FieldType } from '@/lib/types'

interface ImportModalProps {
  open: boolean
  hasCurrentTable: boolean
  currentFields: Field[]
  onClose: () => void
  onImportNewTable: (payload: {
    name: string
    fields: Array<{
      name: string
      type: FieldType
      config: FieldConfig
      width: number
    }>
    records: Array<{ cells: Record<string, CellValue> }>
  }) => Promise<void>
  onImportAppend: (
    rows: Array<{ cells: Record<string, CellValue> }>,
  ) => Promise<void>
}

const IMPORTABLE_TYPES: FieldType[] = [
  'text',
  'number',
  'select',
  'multi_select',
  'date',
  'checkbox',
  'url',
]

export function ImportModal({
  open,
  hasCurrentTable,
  currentFields,
  onClose,
  onImportNewTable,
  onImportAppend,
}: ImportModalProps) {
  const { t } = useLocale()
  const fileRef = useRef<HTMLInputElement>(null)
  const [parsed, setParsed] = useState<ParsedImportData | null>(null)
  const [columns, setColumns] = useState<ParsedImportColumn[]>([])
  const [mode, setMode] = useState<'new_table' | 'append'>('new_table')
  const [tableName, setTableName] = useState('')
  const [dragging, setDragging] = useState(false)
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    if (open) {
      setParsed(null)
      setColumns([])
      setTableName('')
    }
  }, [open])

  async function handleFile(file: File | null | undefined) {
    if (!file) return
    try {
      const data = await parseSpreadsheetFile(file)
      setParsed(data)
      setColumns(data.columns)
      setTableName(data.suggestedTableName)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  function updateColType(idx: number, nextType: FieldType) {
    setColumns((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, detectedType: nextType } : c)),
    )
  }

  async function handleRunImport() {
    if (!parsed) return
    setImporting(true)
    try {
      if (mode === 'new_table') {
        const fieldDefs = columns.map((c) => ({
          name: c.name,
          type: c.detectedType,
          config: c.config,
          width: c.detectedType === 'text' ? 180 : 140,
        }))
        const records = parsed.rawRows.map((raw) => {
          const cells: Record<string, CellValue> = {}
          for (const col of columns) {
            cells[col.name] = coerceImportedCell(
              raw[col.name],
              col.detectedType,
              col.config,
            )
          }
          return { cells }
        })
        await onImportNewTable({
          name: tableName.trim() || parsed.suggestedTableName,
          fields: fieldDefs,
          records,
        })
      } else {
        // Match columns by name (or position fallback) against currentFields
        const editableFields = currentFields.filter((f) => f.type !== 'formula')
        const fieldByName = new Map(
          editableFields.map((f) => [f.name.trim().toLowerCase(), f]),
        )
        const rows = parsed.rawRows.map((raw) => {
          const cells: Record<string, CellValue> = {}
          columns.forEach((col, idx) => {
            const matched =
              fieldByName.get(col.name.trim().toLowerCase()) ??
              editableFields[idx]
            if (!matched) return
            cells[matched.id] = coerceImportedCell(
              raw[col.name],
              matched.type,
              matched.config,
            )
          })
          return { cells }
        })
        await onImportAppend(rows)
      }
      setParsed(null)
      onClose()
    } finally {
      setImporting(false)
    }
  }

  const typeOptions = IMPORTABLE_TYPES.map((ft) => ({
    value: ft,
    label: t(`field_${ft}`),
  }))

  const modeOptions = [
    { value: 'new_table', label: t('importNewTable') },
    ...(hasCurrentTable
      ? [{ value: 'append', label: t('importAppend') }]
      : []),
  ]

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      title={t('importTitle')}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-full bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={!parsed || importing}
            onClick={() => void handleRunImport()}
            className="h-10 rounded-full bg-[var(--brand)] px-4 text-sm font-medium text-white tb-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
          >
            {importing ? t('saving') : t('importRun')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            void handleFile(e.dataTransfer.files[0])
          }}
          onClick={() => fileRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition ${
            dragging
              ? 'border-[var(--brand)] bg-[var(--primary-soft)]/50'
              : 'border-[var(--fill-strong)] bg-[var(--fill-subtle)] hover:border-[var(--brand)]'
          }`}
        >
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          {parsed ? (
            <FileSpreadsheet className="h-8 w-8 text-[var(--primary-text)]" />
          ) : (
            <Upload className="h-8 w-8 text-[var(--text-3)]" />
          )}
          <div className="text-xs font-medium text-[var(--text)]">
            {parsed
              ? `${parsed.suggestedTableName} (${parsed.rawRows.length} 行 / ${columns.length} 列)`
              : t('importDropHint')}
          </div>
        </div>

        {parsed && (
          <>
            {/* Mode + Table Name */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('importMode')}
                </label>
                <AppSelect
                  value={mode}
                  onValueChange={(v) => setMode(v as 'new_table' | 'append')}
                  options={modeOptions}
                />
              </div>

              {mode === 'new_table' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('importNewTableName')}
                  </label>
                  <input
                    type="text"
                    className="tb-input"
                    value={tableName}
                    onChange={(e) => setTableName(e.target.value)}
                  />
                </div>
              )}
            </div>

            {/* Detected column types */}
            {mode === 'new_table' && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--text-2)]">
                  {t('importColMapping')}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {columns.map((col, idx) => (
                    <div
                      key={col.name}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-1.5"
                    >
                      <span className="truncate text-xs font-medium text-[var(--text)]">
                        {col.name}
                      </span>
                      <AppSelect
                        variant="compact"
                        className="w-28 shrink-0"
                        value={col.detectedType}
                        onValueChange={(v) =>
                          updateColType(idx, v as FieldType)
                        }
                        options={typeOptions}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* First 5 rows preview */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-2)]">
                {t('importPreview', { rows: parsed.rawRows.length })}
              </div>
              <div className="overflow-x-auto rounded-xl border border-[var(--separator)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] bg-[var(--block-2)] text-[var(--text-2)]">
                      {columns.map((c) => (
                        <th
                          key={c.name}
                          className="whitespace-nowrap px-3 py-2 font-medium"
                        >
                          {c.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {parsed.rawRows.slice(0, 5).map((r, i) => (
                      <tr key={i}>
                        {columns.map((c) => (
                          <td
                            key={c.name}
                            className="max-w-[160px] truncate px-3 py-1.5 text-[var(--text)]"
                          >
                            {r[c.name] instanceof Date
                              ? (r[c.name] as Date).toISOString().slice(0, 10)
                              : String(r[c.name] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </AnimatedModal>
  )
}
