import { useEffect, useState } from 'react'
import { ArrowLeft, CloudUpload, RefreshCw, Upload, X } from 'lucide-react'
import {
  importPermitsCsv,
  readOfflineQueue,
  saveOfflineQueue,
  syncOfflineQueue,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { OfflineQueueItem } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

const SAMPLE_CSV = `projectName,areaName,permitTypeCode,title,plannedStartAt,plannedEndAt,sourceKey,workTeam
天河智谷二期,A2 楼地下车库,temp_electrical,A2 车库施工配电箱临时接电,2026-05-06T01:00:00Z,2026-05-06T09:00:00Z,csv-ptw-20260506-01,临电运维班
珠江新城配套中学,体育馆屋面,working_at_height,体育馆采光顶钢结构螺栓复紧,2026-05-06T02:00:00Z,2026-05-06T06:00:00Z,csv-ptw-20260506-02,钢结构二班`

export default function CsvImportDrawer({
  open,
  onClose,
  onImported,
}: {
  open: boolean
  onClose: () => void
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

  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [preview, setPreview] = useState<{
    validCount: number
    skippedDuplicateCount: number
    errorCount: number
    errors: Array<{ row: number; error: string }>
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [queue, setQueue] = useState<Array<OfflineQueueItem>>([])

  useEffect(() => {
    if (open) {
      setQueue(readOfflineQueue())
    }
  }, [open])

  if (!rendered) return null

  async function handlePreview(dryRun: boolean) {
    setBusy(true)
    try {
      const res = await importPermitsCsv(csvText, dryRun)
      setPreview(res)
      if (!dryRun) {
        await showToast(
          'success',
          t(
            `导入完成：新增 ${res.importedCount} 条，去重跳过 ${res.skippedDuplicateCount} 条`,
            `Imported ${res.importedCount}, skipped ${res.skippedDuplicateCount} duplicates`,
          ),
        )
        onImported()
      }
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('导入失败', 'Import failed'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleSyncOffline() {
    if (queue.length === 0) return
    setBusy(true)
    try {
      const res = await syncOfflineQueue(queue)
      const remaining = queue.filter((q) => {
        const matched = res.results.find((r) => r.deviceSeq === q.deviceSeq)
        return matched && matched.status === 'failed'
      })
      saveOfflineQueue(remaining)
      setQueue(remaining)
      await showToast(
        'success',
        t(
          `离线队列同步完成（已处理 ${queue.length - remaining.length} 项）`,
          `Synced ${queue.length - remaining.length} offline items`,
        ),
      )
      onImported()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('同步失败', 'Sync failed'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 flex justify-end"
      style={{ zIndex }}
      data-drawer-z={zIndex}
      data-drawer-open={open ? 'true' : 'false'}
      data-back-managed="true"
      role="dialog"
      aria-modal="true"
    >
      <div
        className="ptw-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        className="ptw-drawer-panel relative z-10 flex h-full w-full max-w-[560px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
        data-state={state}
      >
        <div className="ptw-drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭', 'Close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] ptw-hover-fill"
          >
            <ArrowLeft className="size-4 md:hidden" />
            <X className="hidden size-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {t('CSV 批量导入与弱网离线队列', 'CSV Import & Offline Queue')}
            </h2>
            <p className="truncate text-xs text-[var(--text-3)]">
              {t(
                '支持 UTF-8 BOM 预览校验与 sourceKey 去重；高风险签发动作仅在线执行',
                'UTF-8 BOM preview & deduplication; high-risk sign-off stays online-only',
              )}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text)]">
                {t('CSV 内容（含表头）', 'CSV Payload (with header)')}
              </span>
              <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] ptw-hover-fill">
                <Upload className="size-3.5" />
                <span>{t('选择文件', 'Load File')}</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    const reader = new FileReader()
                    reader.onload = () => setCsvText(String(reader.result ?? ''))
                    reader.readAsText(f, 'utf-8')
                  }}
                />
              </label>
            </div>
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={7}
              className="ptw-textarea font-mono text-xs"
            />
            {preview && (
              <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap gap-3 font-medium">
                  <span className="text-[var(--primary-text)]">
                    {t(`可导入 ${preview.validCount} 条`, `Valid: ${preview.validCount}`)}
                  </span>
                  <span className="text-[var(--text-2)]">
                    {t(
                      `重复跳过 ${preview.skippedDuplicateCount} 条`,
                      `Duplicates: ${preview.skippedDuplicateCount}`,
                    )}
                  </span>
                  <span className="text-[var(--danger-text)]">
                    {t(`错误 ${preview.errorCount} 行`, `Errors: ${preview.errorCount}`)}
                  </span>
                </div>
                {preview.errors.map((e) => (
                  <p key={e.row} className="text-[var(--danger-text)]">
                    Row {e.row}: {e.error}
                  </p>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-[var(--separator)] pt-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text)]">
                {t('弱网待同步草稿队列', 'Offline Pending Queue')} ({queue.length})
              </span>
              <button
                type="button"
                disabled={busy || queue.length === 0}
                onClick={() => void handleSyncOffline()}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] disabled:opacity-50"
              >
                <RefreshCw className="size-3.5" />
                <span>{t('立即同步', 'Sync Now')}</span>
              </button>
            </div>
            {queue.length === 0 ? (
              <p className="text-xs text-[var(--text-3)]">
                {t(
                  '当前无待同步的离线记录。现场断网时可安全暂存班组交接与隔离草稿，恢复联网后一键同步。',
                  'No pending offline items. Safe drafts queue automatically when offline.',
                )}
              </p>
            ) : (
              <div className="space-y-1.5">
                {queue.map((item) => (
                  <div
                    key={item.deviceSeq}
                    className="flex items-center justify-between rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <span className="truncate text-[var(--text)]">{item.label}</span>
                    <span className="shrink-0 text-[var(--text-3)]">{item.action}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePreview(true)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] ptw-hover-fill"
          >
            {t('预检校验', 'Preview')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePreview(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ptw-hover-primary disabled:opacity-50"
          >
            <CloudUpload className="size-4" />
            <span>{t('确认导入草稿', 'Import Drafts')}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
