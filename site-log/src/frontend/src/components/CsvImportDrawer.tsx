import { useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, FileSpreadsheet, Upload, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { importCsvLogsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { CsvImportResult, Project } from '@/lib/types'

const SAMPLE_CSV = `source_key,log_date,weather,temp_min,temp_max,wind_level,summary
CSV-260501,2026-05-01,sunny,21,29,2级,A3 楼 13 层剪力墙钢筋绑扎与水电预埋
CSV-260502,2026-05-02,cloudy,20,27,3级,A3 楼 13 层模板支设及垂直度复测`

export default function CsvImportDrawer({
  open,
  projects,
  defaultProjectId,
  onClose,
  onImported,
}: {
  open: boolean
  projects: Array<Project>
  defaultProjectId: string
  onClose: () => void
  onImported: () => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)

  const [projectId, setProjectId] = useState('')
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [result, setResult] = useState<CsvImportResult | null>(null)
  const [busy, setBusy] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    setProjectId(
      defaultProjectId && defaultProjectId !== 'all'
        ? defaultProjectId
        : projects[0]?.id || '',
    )
    setResult(null)
  }, [open, defaultProjectId, projects])

  async function runImport(preview: boolean) {
    if (!projectId) {
      void showToast('warning', locale === 'zh' ? '请选择项目' : 'Select project')
      return
    }
    setBusy(true)
    try {
      const res = await importCsvLogsApi({
        projectId,
        csv: csvText,
        preview,
      })
      setResult(res)
      if (!preview) {
        void showToast(
          'success',
          locale === 'zh'
            ? `已导入 ${res.importedCount} 条日报（跳过重复 ${res.duplicateCount} 条）`
            : `Imported ${res.importedCount} logs (${res.duplicateCount} duplicates skipped)`,
        )
        onImported()
      }
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  function handleFileUpload(file: File | null) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result)
        setResult(null)
      }
    }
    reader.readAsText(file, 'utf-8')
  }

  if (!rendered) return null

  return (
    <div
      className="fixed inset-0 flex justify-end"
      style={{ zIndex: drawerZ }}
      data-drawer-z={drawerZ}
      data-drawer-open={open ? 'true' : 'false'}
      data-back-managed="true"
    >
      <div
        className="sl-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        data-back-managed="true"
        className="sl-drawer-panel relative z-10 flex h-full w-full max-w-[580px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="sl-drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] sl-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="size-4 md:hidden" />
            <X className="hidden size-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {t('csvImport')}
            </h2>
            <p className="truncate text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '支持 UTF-8 BOM、行级预览校验与 source_key 幂等去重'
                : 'UTF-8 BOM import with row validation preview and source_key deduplication'}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '导入目标项目' : 'Target Project'}
              </label>
              <AppSelect
                value={projectId}
                onValueChange={setProjectId}
                options={projects.map((p) => ({ value: p.id, label: p.name }))}
              />
            </div>
            <div className="flex items-end">
              <label className="inline-flex h-10 md:h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sl-hover-fill">
                <Upload className="size-3.5" />
                <span>{locale === 'zh' ? '读取本地 CSV 文件' : 'Load Local CSV'}</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh'
                ? 'CSV 文本（列：source_key,log_date,weather,temp_min,temp_max,wind_level,summary）'
                : 'CSV Content (source_key,log_date,weather,temp_min,temp_max,wind_level,summary)'}
            </label>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value)
                setResult(null)
              }}
              className="sl-textarea font-mono text-xs"
            />
          </div>

          {result && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold text-[var(--text)]">
                  {result.preview
                    ? locale === 'zh'
                      ? '预检结果'
                      : 'Preview Summary'
                    : locale === 'zh'
                      ? '导入完成'
                      : 'Import Completed'}
                </span>
                <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary-text)] tabular-nums">
                  {locale === 'zh'
                    ? `有效 ${result.validCount} 行`
                    : `Valid ${result.validCount}`}
                </span>
                <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[var(--warning-text)] tabular-nums">
                  {locale === 'zh'
                    ? `去重跳过 ${result.duplicateCount}`
                    : `Duplicates ${result.duplicateCount}`}
                </span>
                {result.errorCount > 0 && (
                  <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[var(--danger-text)] tabular-nums">
                    {locale === 'zh'
                      ? `错误 ${result.errorCount}`
                      : `Errors ${result.errorCount}`}
                  </span>
                )}
              </div>

              {result.errors.length > 0 && (
                <div className="space-y-1">
                  {result.errors.map((er, i) => (
                    <div
                      key={i}
                      className="rounded-lg bg-[var(--danger-soft)] px-2.5 py-1.5 text-xs text-[var(--danger-text)]"
                    >
                      #{er.line}: {er.reason}
                    </div>
                  ))}
                </div>
              )}

              {result.rows.length > 0 && (
                <div className="space-y-1">
                  {result.rows.map((r, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block)] px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate text-[var(--text)]">
                        #{r.line} · {r.logDate} · {r.sourceKey}
                      </span>
                      <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                        {r.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runImport(true)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] sl-hover-fill"
          >
            <FileSpreadsheet className="size-3.5" />
            <span>{locale === 'zh' ? '预检预览' : 'Preview'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runImport(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sl-hover-primary disabled:opacity-50"
          >
            <CheckCircle2 className="size-3.5" />
            <span>{locale === 'zh' ? '确认导入' : 'Commit Import'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
