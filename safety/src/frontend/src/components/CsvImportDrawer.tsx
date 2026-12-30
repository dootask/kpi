import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, CheckCircle2, FileSpreadsheet, Loader2, Upload, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { commitCsvImportApi, previewCsvImportApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Project } from '@/lib/types'

const SAMPLE_CSV = `source_key,title,incident_type,severity,location,crew_name,occurred_at,description
IMP-2605-01,地下室通道照明故障险兆,near_miss,minor,负一层西通道,机电安装一班,2026-05-04T09:00:00Z,临时照明灯具接触不良闪烁，已报修更换
IMP-2605-02,塔吊吊运模板刮擦防护网,property_damage,moderate,A3 楼南侧外架,土建三班,2026-05-04T10:20:00Z,风速骤增导致模板轻触安全网，无人员伤害`

export default function CsvImportDrawer({
  open,
  onClose,
  projects,
  defaultProjectId,
  onImported,
}: {
  open: boolean
  onClose: () => void
  projects: Array<Project>
  defaultProjectId?: string
  onImported: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const zIndex = useDrawerZIndex(open)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [projectId, setProjectId] = useState('')
  const [csvText, setCsvText] = useState('')
  const [loading, setLoading] = useState(false)
  const [preview, setPreview] = useState<Awaited<
    ReturnType<typeof previewCsvImportApi>
  > | null>(null)

  useEffect(() => {
    if (!open) return
    setProjectId(
      (defaultProjectId && defaultProjectId !== 'all' ? defaultProjectId : '') ||
        projects[0]?.id ||
        '',
    )
    setCsvText('')
    setPreview(null)
  }, [open, defaultProjectId, projects])

  if (!rendered) return null

  async function handlePreview() {
    if (!csvText.trim()) {
      void showToast('warning', t('请先粘贴或选择 CSV 内容', 'Provide CSV content first'))
      return
    }
    setLoading(true)
    try {
      const res = await previewCsvImportApi({ csv: csvText, projectId })
      setPreview(res)
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('预检失败', 'Preview failed'))
    } finally {
      setLoading(false)
    }
  }

  async function handleCommit() {
    if (!csvText.trim()) return
    setLoading(true)
    try {
      const res = await commitCsvImportApi({ csv: csvText, projectId })
      void showToast(
        'success',
        t(
          `成功导入 ${res.createdCount} 条事件（去重跳过 ${res.duplicateCount} 条）`,
          `Imported ${res.createdCount} incident(s) (${res.duplicateCount} duplicates skipped)`,
        ),
      )
      onImported()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('导入失败', 'Import failed'))
    } finally {
      setLoading(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 flex justify-end"
      style={{ zIndex }}
      data-drawer-open={open ? 'true' : 'false'}
      data-drawer-z={zIndex}
      data-back-managed="true"
    >
      <div
        className="sf-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="sf-drawer-panel relative z-10 flex h-[100dvh] w-full max-w-[580px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="sf-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭', 'Close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] sf-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {t('批量导入安全事件（CSV）', 'Bulk Import Incidents (CSV)')}
            </h2>
            <p className="truncate text-[12px] text-[var(--text-3)]">
              {t(
                '支持 UTF-8 BOM 预览、错误行检测与来源键去重',
                'UTF-8 BOM preview, row validation, and source-key deduplication',
              )}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('默认归属项目', 'Default Project')}
            </label>
            <AppSelect
              value={projectId}
              onValueChange={setProjectId}
              options={projects.map((p) => ({ value: p.id, label: p.name }))}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sf-hover-fill">
              <Upload className="h-3.5 w-3.5" />
              <span>{t('上传 CSV 文件', 'Choose CSV File')}</span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  const reader = new FileReader()
                  reader.onload = () => {
                    setCsvText(String(reader.result || ''))
                    setPreview(null)
                  }
                  reader.readAsText(file, 'utf-8')
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setCsvText(SAMPLE_CSV)
                setPreview(null)
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] sf-hover-fill"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>{t('填入示例 CSV', 'Load Sample CSV')}</span>
            </button>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t(
                'CSV 内容（列：source_key,title,incident_type,severity,location,crew_name,occurred_at,description）',
                'CSV Content (source_key,title,incident_type,severity,location,crew_name,occurred_at,description)',
              )}
            </label>
            <textarea
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value)
                setPreview(null)
              }}
              rows={6}
              className="sf-textarea font-mono text-xs"
              placeholder={SAMPLE_CSV}
            />
          </div>

          {preview && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold text-[var(--primary-text)]">
                  {t(`可导入 ${preview.validCount} 条`, `Valid: ${preview.validCount}`)}
                </span>
                <span className="text-[var(--text-2)]">
                  {t(`来源键重复 ${preview.duplicateCount} 条`, `Duplicates: ${preview.duplicateCount}`)}
                </span>
                <span className="text-[var(--danger-text)]">
                  {t(`错误行 ${preview.errorCount} 条`, `Errors: ${preview.errorCount}`)}
                </span>
              </div>

              {preview.errors.length > 0 && (
                <div className="space-y-1 text-xs text-[var(--danger-text)]">
                  {preview.errors.map((e) => (
                    <div key={e.row}>
                      {t(`第 ${e.row} 行`, `Row ${e.row}`)}: {e.error}
                    </div>
                  ))}
                </div>
              )}

              {preview.rows.length > 0 && (
                <div className="space-y-1.5">
                  {preview.rows.map((r) => (
                    <div
                      key={r.row}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--fill)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1 truncate">
                        <span className="font-medium text-[var(--text)]">
                          {r.title}
                        </span>
                        <span className="ml-2 text-[var(--text-3)]">
                          {r.location}
                        </span>
                      </div>
                      <span
                        className={
                          r.duplicate
                            ? 'text-[var(--warning-text)]'
                            : 'text-[var(--primary-text)]'
                        }
                      >
                        {r.duplicate
                          ? t('重复跳过', 'Duplicate')
                          : t('就绪', 'Ready')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] sf-hover-fill"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handlePreview()}
            className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] sf-hover-fill disabled:opacity-50"
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{t('预检预览', 'Preview')}</span>
          </button>
          <button
            type="button"
            disabled={loading || !preview || preview.validCount === 0}
            onClick={() => void handleCommit()}
            className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white sf-hover-primary disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{t('确认导入', 'Commit Import')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
