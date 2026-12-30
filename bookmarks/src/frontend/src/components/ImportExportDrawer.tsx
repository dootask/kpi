import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FolderTree,
  Loader2,
  Upload,
} from 'lucide-react'
import { AppSelect, type SelectOption } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  Department,
  ExportFormat,
  Folder,
  ImportPreviewResult,
  VisibilityScope,
} from '@/lib/types'
import { cn, extractHostname } from '@/lib/utils'

interface ImportExportDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialTab?: 'import' | 'export'
  folders: Folder[]
  departments: Department[]
  currentFilteredCount: number
  totalVisibleCount: number
  currentFilters: Record<string, string | undefined>
  onImported: () => void
}

export function ImportExportDrawer({
  open,
  onOpenChange,
  initialTab = 'import',
  folders,
  departments,
  currentFilteredCount,
  totalVisibleCount,
  currentFilters,
  onImported,
}: ImportExportDrawerProps) {
  const { t } = useI18n()
  const [tab, setTab] = useState<'import' | 'export'>(initialTab)
  const [content, setContent] = useState('')
  const [fileName, setFileName] = useState('')
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null)
  const [parsing, setParsing] = useState(false)
  const [importing, setImporting] = useState(false)

  const [visibility, setVisibility] = useState<VisibilityScope>('all')
  const [departmentIds, setDepartmentIds] = useState<number[]>([])
  const [targetFolderId, setTargetFolderId] = useState('')
  const [preserveFolders, setPreserveFolders] = useState(true)
  const [skipDuplicates, setSkipDuplicates] = useState(true)

  const [exportScope, setExportScope] = useState<'current' | 'all'>('all')
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(
    null,
  )

  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setTab(initialTab)
  }, [open, initialTab])

  const folderOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: t('noParentFolder') },
      ...folders.map((f) => ({
        value: f.id,
        label: f.parent_id ? `— ${f.name}` : f.name,
      })),
    ],
    [folders, t],
  )

  const visibilityOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: t('scopeAll') },
      { value: 'department', label: t('scopeDepartment') },
      { value: 'personal', label: t('scopePersonal') },
    ],
    [t],
  )

  const runPreview = async (rawText: string) => {
    if (!rawText.trim()) {
      setPreview(null)
      return
    }
    setParsing(true)
    try {
      const res = await api.previewImport('auto', rawText)
      setPreview(res)
    } catch (err) {
      setPreview(null)
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Parse failed',
      )
    } finally {
      setParsing(false)
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    const text = await file.text()
    setContent(text)
    await runPreview(text)
    e.target.value = ''
  }

  const handleCommitImport = async () => {
    if (!content.trim() || !preview || preview.total_count === 0) return
    if (visibility === 'department' && departmentIds.length === 0) {
      void showToast('warning', t('deptRequired'))
      return
    }
    setImporting(true)
    try {
      const res = await api.commitImport({
        format: preview.detected_format,
        content,
        visibility,
        department_ids: visibility === 'department' ? departmentIds : [],
        target_folder_id: targetFolderId,
        preserve_folders: preserveFolders,
        skip_duplicates: skipDuplicates,
      })
      void showToast(
        'success',
        t('importDone', {
          imported: res.imported,
          folders: res.folders_created,
          skipped: res.skipped_duplicates,
        }),
      )
      setContent('')
      setFileName('')
      setPreview(null)
      onImported()
      onOpenChange(false)
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Import failed',
      )
    } finally {
      setImporting(false)
    }
  }

  const handleExport = async (format: ExportFormat) => {
    setExportingFormat(format)
    try {
      await api.downloadExport(
        format,
        exportScope === 'current' ? currentFilters : undefined,
      )
      void showToast('success', t('exportDone'))
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Export failed',
      )
    } finally {
      setExportingFormat(null)
    }
  }

  const willImportCount = preview
    ? skipDuplicates
      ? Math.max(0, preview.total_count - preview.duplicate_count)
      : preview.total_count
    : 0

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('importExportTitle')}
      description={t('importExportDesc')}
      sizeClassName="md:max-w-[580px]"
      footer={
        tab === 'import' ? (
          <>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={() => void handleCommitImport()}
              disabled={importing || willImportCount === 0}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] disabled:opacity-50"
            >
              {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {importing
                  ? t('importing')
                  : t('commitImport', { count: willImportCount })}
              </span>
            </button>
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        {/* Segmented Tabs: exact rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
        <div className="inline-flex w-full items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
          {(['import', 'export'] as const).map((k) => {
            const active = tab === k
            return (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={cn(
                  'inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-[13px] transition-colors',
                  active
                    ? 'bg-[var(--segment)] font-semibold text-[var(--text)]'
                    : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]',
                )}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                {k === 'import' ? (
                  <Upload className="h-3.5 w-3.5" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span className="leading-none">
                  {k === 'import' ? t('tabImport') : t('tabExport')}
                </span>
              </button>
            )
          })}
        </div>

        {tab === 'import' ? (
          <div className="flex flex-col gap-4">
            {/* File upload trigger */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".html,.htm,.json,.csv,text/html,application/json,text/csv"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-[var(--block-2)] px-4 py-6 text-center transition-colors hover:bg-[var(--fill)]"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                <Upload className="h-5 w-5" />
              </span>
              <span className="text-[14px] font-medium text-[var(--text)]">
                {fileName || t('uploadBookmarkFile')}
              </span>
              <span className="text-xs text-[var(--text-3)]">
                {t('uploadFileHint')}
              </span>
            </button>

            {/* Paste area + preview button */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="bm-import-text"
                  className="text-[13px] font-medium text-[var(--text)]"
                >
                  {t('pasteBookmarkContent')}
                </label>
                <button
                  type="button"
                  onClick={() => void runPreview(content)}
                  disabled={parsing || !content.trim()}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)] disabled:opacity-50"
                >
                  {parsing && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>{parsing ? t('parsing') : t('parsePreview')}</span>
                </button>
              </div>
              <textarea
                id="bm-import-text"
                rows={4}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={t('pastePlaceholder')}
                className="bm-textarea font-mono text-xs"
              />
            </div>

            {/* Parse Preview Summary */}
            {preview && (
              <div className="flex flex-col gap-3 rounded-xl bg-[var(--block-2)] p-3.5">
                <p className="text-xs font-medium text-[var(--text)]">
                  {t('previewSummary', {
                    format: preview.detected_format.toUpperCase(),
                    total: preview.total_count,
                    folders: preview.folder_paths.length,
                    dups: preview.duplicate_count,
                    invalid: preview.invalid_count,
                  })}
                </p>

                {preview.folder_paths.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {preview.folder_paths.slice(0, 8).map((fp) => (
                      <span
                        key={fp.join('/')}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                      >
                        <FolderTree className="h-3 w-3 text-[var(--text-3)]" />
                        <span>{fp.join(' / ')}</span>
                      </span>
                    ))}
                  </div>
                )}

                {preview.items.length > 0 && (
                  <div className="max-h-44 overflow-y-auto rounded-lg bg-[var(--block)]">
                    {preview.items.slice(0, 20).map((it, idx) => (
                      <div
                        key={`${it.url}-${idx}`}
                        className={cn(
                          'flex items-center justify-between gap-2 px-3 py-2 text-xs',
                          idx < Math.min(preview.items.length, 20) - 1 &&
                            'border-b border-[var(--separator)]',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-[var(--text)]">
                            {it.title}
                          </p>
                          <p className="truncate text-[11px] text-[var(--text-3)]">
                            {it.folder_path.length > 0
                              ? `${it.folder_path.join(' / ')} · `
                              : ''}
                            {extractHostname(it.url)}
                          </p>
                        </div>
                        {it.is_duplicate && (
                          <span className="shrink-0 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                            {skipDuplicates ? 'Skip' : 'Dup'}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Import options */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  {t('fieldVisibility')}
                </span>
                <AppSelect
                  value={visibility}
                  onValueChange={(v) => setVisibility(v as VisibilityScope)}
                  options={visibilityOptions}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  {t('targetBaseFolder')}
                </span>
                <AppSelect
                  value={targetFolderId}
                  onValueChange={setTargetFolderId}
                  options={folderOptions}
                />
              </div>
            </div>

            {visibility === 'department' && departments.length > 0 && (
              <div className="flex max-h-32 flex-col gap-1 overflow-y-auto rounded-xl bg-[var(--block-2)] p-2">
                {departments.map((d) => {
                  const checked = departmentIds.includes(d.id)
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        setDepartmentIds((prev) =>
                          prev.includes(d.id)
                            ? prev.filter((x) => x !== d.id)
                            : [...prev, d.id],
                        )
                      }
                      className="flex items-start gap-2 rounded-lg px-2 py-1 text-left text-xs hover:bg-[var(--fill)]"
                    >
                      <span className="flex h-5 items-center">
                        <span
                          className={cn(
                            'inline-flex h-4 w-4 items-center justify-center rounded-[4px] border',
                            checked
                              ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                              : 'border-[var(--text-4)]',
                          )}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                      </span>
                      <span className="leading-5 text-[var(--text)]">
                        {d.name}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  {t('preserveFolderTree')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={preserveFolders}
                  onClick={() => setPreserveFolders((v) => !v)}
                  className={cn(
                    'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
                    preserveFolders
                      ? 'bg-[var(--brand)]'
                      : 'bg-[var(--fill-button)]',
                  )}
                >
                  <span
                    className={cn(
                      'inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform',
                      preserveFolders ? 'translate-x-[22px]' : 'translate-x-[2px]',
                    )}
                  />
                </button>
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  {t('skipDuplicateUrls')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={skipDuplicates}
                  onClick={() => setSkipDuplicates((v) => !v)}
                  className={cn(
                    'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
                    skipDuplicates
                      ? 'bg-[var(--brand)]'
                      : 'bg-[var(--fill-button)]',
                  )}
                >
                  <span
                    className={cn(
                      'inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform',
                      skipDuplicates ? 'translate-x-[22px]' : 'translate-x-[2px]',
                    )}
                  />
                </button>
              </label>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {/* Export scope */}
            <div className="flex flex-col gap-2">
              <span className="text-[13px] font-medium text-[var(--text)]">
                {t('exportScopeLabel')}
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    ['all', t('exportScopeAll', { count: totalVisibleCount })],
                    [
                      'current',
                      t('exportScopeCurrent', { count: currentFilteredCount }),
                    ],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setExportScope(val)}
                    className={cn(
                      'flex h-10 items-center justify-center rounded-xl px-3 text-[13px] font-medium transition-colors',
                      exportScope === val
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                        : 'bg-[var(--block-2)] text-[var(--text-2)] hover:bg-[var(--fill)]',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3 export format rows */}
            {(
              [
                {
                  fmt: 'netscape' as ExportFormat,
                  Icon: FileCode2,
                  title: t('exportNetscapeTitle'),
                  desc: t('exportNetscapeDesc'),
                },
                {
                  fmt: 'json' as ExportFormat,
                  Icon: FileJson,
                  title: t('exportJsonTitle'),
                  desc: t('exportJsonDesc'),
                },
                {
                  fmt: 'csv' as ExportFormat,
                  Icon: FileSpreadsheet,
                  title: t('exportCsvTitle'),
                  desc: t('exportCsvDesc'),
                },
              ] as const
            ).map(({ fmt, Icon, title, desc }) => (
              <div
                key={fmt}
                className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3.5"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-[var(--text)]">
                      {title}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-3)]">{desc}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleExport(fmt)}
                  disabled={exportingFormat !== null}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60 whitespace-nowrap"
                >
                  {exportingFormat === fmt ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>{t('exportNow')}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Drawer>
  )
}
