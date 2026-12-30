import { useMemo, useState } from 'react'
import { zipSync } from 'fflate'
import {
  Archive,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Play,
  Plus,
  Trash2,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import type { LocalOpPayload } from './OrganizeTool'
import { api, type WatermarkPreset } from '@/lib/api'
import { notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import { applyWatermarkLocal, type WatermarkConfig } from '@/lib/pdf-local'
import { cn, downloadBlob, formatBytes, stripPdfExt } from '@/lib/utils'

interface BatchItem {
  id: string
  file: File
  status: 'pending' | 'running' | 'done' | 'failed'
  outputBytes?: Uint8Array
  outputName?: string
  outputSize?: number
  pageCount?: number
  savedPercent?: number
  error?: string
}

export function BatchTool({
  presets,
  hostConnected,
  maxUploadMB,
  onRecordLocal,
  onServerCompleted,
}: {
  presets: WatermarkPreset[]
  hostConnected: boolean
  maxUploadMB: number
  onRecordLocal: (op: LocalOpPayload) => void
  onServerCompleted: () => void
}) {
  const { t } = useI18n()
  const [mode, setMode] = useState<'watermark' | 'optimize'>('watermark')
  const [presetId, setPresetId] = useState(presets[0]?.id ?? '')
  const [fallbackText, setFallbackText] = useState('内部资料 · 严禁外传')
  const [items, setItems] = useState<BatchItem[]>([])
  const [running, setRunning] = useState(false)

  const addFiles = (files: File[]) => {
    const valid = files.filter(
      (f) => f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf',
    )
    if (valid.length === 0) {
      notify.error(t('errInvalidPdf'))
      return
    }
    const next: BatchItem[] = valid.map((f) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      file: f,
      status: 'pending',
    }))
    setItems((prev) => [...prev, ...next])
  }

  const updateItem = (id: string, patch: Partial<BatchItem>) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    )
  }

  const activePreset = useMemo(
    () => presets.find((p) => p.id === presetId) ?? null,
    [presets, presetId],
  )

  const buildWatermarkConfig = (): WatermarkConfig => {
    if (activePreset) {
      return {
        kind: activePreset.kind,
        textContent: activePreset.textContent,
        imageDataUrl: activePreset.imageDataUrl,
        fontSize: activePreset.fontSize,
        color: activePreset.color,
        opacity: activePreset.opacity,
        rotation: activePreset.rotation,
        layout: activePreset.layout,
        scale: activePreset.scale,
        tileGap: activePreset.tileGap,
      }
    }
    return {
      kind: 'text',
      textContent: fallbackText.trim() || 'CONFIDENTIAL',
      imageDataUrl: '',
      fontSize: 30,
      color: '#646A73',
      opacity: 0.2,
      rotation: -30,
      layout: 'tile',
      scale: 0.25,
      tileGap: 160,
    }
  }

  const runBatch = async () => {
    if (items.length === 0) return
    if (mode === 'optimize' && !hostConnected) {
      notify.error(t('errUnauthorized'))
      return
    }

    setRunning(true)
    const startAll = performance.now()
    // Reset statuses
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        status: 'pending',
        outputBytes: undefined,
        error: undefined,
      })),
    )

    let okCount = 0
    let failCount = 0
    let totalIn = 0
    let totalOut = 0
    let totalPages = 0

    const snapshot = [...items]

    if (mode === 'watermark') {
      const wmCfg = buildWatermarkConfig()
      for (const item of snapshot) {
        updateItem(item.id, { status: 'running' })
        try {
          const buf = new Uint8Array(await item.file.arrayBuffer())
          const { bytes, pageCount } = await applyWatermarkLocal(buf, wmCfg)
          const outName = `${stripPdfExt(item.file.name)}_watermarked.pdf`
          okCount += 1
          totalIn += item.file.size
          totalOut += bytes.byteLength
          totalPages += pageCount
          updateItem(item.id, {
            status: 'done',
            outputBytes: bytes,
            outputName: outName,
            outputSize: bytes.byteLength,
            pageCount,
          })
        } catch (err) {
          failCount += 1
          updateItem(item.id, {
            status: 'failed',
            error: err instanceof Error ? err.message : t('errGeneric'),
          })
        }
      }
      if (okCount > 0) {
        onRecordLocal({
          operation: 'batch_watermark',
          fileName: `${snapshot[0].file.name} (${snapshot.length} files)`,
          fileSize: totalIn,
          outputSize: totalOut,
          pageCount: totalPages,
          durationMs: Math.round(performance.now() - startAll),
          status: failCount === 0 ? 'success' : 'failed',
          summary: `${okCount}/${snapshot.length} files`,
        })
      }
    } else {
      // Server optimize with concurrency = 2
      const maxBytes = maxUploadMB * 1024 * 1024
      let cursor = 0
      const worker = async () => {
        while (cursor < snapshot.length) {
          const idx = cursor
          cursor += 1
          const item = snapshot[idx]
          if (item.file.size > maxBytes) {
            failCount += 1
            updateItem(item.id, {
              status: 'failed',
              error: t('errFileTooLarge', { mb: maxUploadMB }),
            })
            continue
          }
          updateItem(item.id, { status: 'running' })
          try {
            const res = await api.optimizePdf(item.file)
            const outBytes = new Uint8Array(await res.blob.arrayBuffer())
            okCount += 1
            totalIn += item.file.size
            totalOut += outBytes.byteLength
            updateItem(item.id, {
              status: 'done',
              outputBytes: outBytes,
              outputName:
                res.fileName || `${stripPdfExt(item.file.name)}_optimized.pdf`,
              outputSize: outBytes.byteLength,
              pageCount: res.pageCount,
              savedPercent: res.savedPercent,
            })
          } catch (err) {
            failCount += 1
            updateItem(item.id, {
              status: 'failed',
              error: err instanceof Error ? err.message : t('errGeneric'),
            })
          }
        }
      }
      await Promise.all([worker(), worker()])
      onServerCompleted()
    }

    setRunning(false)
    notify.success(t('batchDoneToast', { ok: okCount, fail: failCount }))
  }

  const doneItems = items.filter((it) => it.status === 'done' && it.outputBytes)
  const finishedCount = items.filter(
    (it) => it.status === 'done' || it.status === 'failed',
  ).length

  const aggregateStats = useMemo(() => {
    if (doneItems.length === 0) return null
    const orig = doneItems.reduce((a, b) => a + b.file.size, 0)
    const out = doneItems.reduce((a, b) => a + (b.outputSize ?? 0), 0)
    const pct = orig > 0 ? Math.max(0, ((orig - out) / orig) * 100) : 0
    return { orig, out, pct }
  }, [doneItems])

  const handleDownloadZip = () => {
    if (doneItems.length === 0) return
    const zipInput: Record<string, Uint8Array> = {}
    const usedNames = new Map<string, number>()

    for (const item of doneItems) {
      if (!item.outputBytes) continue
      const baseName = item.outputName || `${stripPdfExt(item.file.name)}_out.pdf`
      const count = usedNames.get(baseName) ?? 0
      usedNames.set(baseName, count + 1)
      const uniqueName =
        count === 0
          ? baseName
          : `${stripPdfExt(baseName)}_${count + 1}.pdf`
      zipInput[uniqueName] = item.outputBytes
    }

    const zipped = zipSync(zipInput, { level: 0 }) // PDFs are already compressed; level 0 is instant
    const zipName =
      mode === 'watermark'
        ? 'pdf-tools-batch-watermarked.zip'
        : 'pdf-tools-batch-optimized.zip'
    downloadBlob(
      new Blob([zipped as BlobPart], { type: 'application/zip' }),
      zipName,
    )
    notify.success(t('batchZipSuccess', { n: doneItems.length }))
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-[var(--text)]">
              {t('batchTitle')}
            </h2>
            <PrivacyBadge mode={mode === 'watermark' ? 'local' : 'server'} />
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            {t('batchSubtitle')}
          </p>
        </div>

        <div className="w-full sm:w-72">
          <AppSelect
            value={mode}
            disabled={running}
            onValueChange={(v) => setMode(v as 'watermark' | 'optimize')}
            options={[
              { value: 'watermark', label: t('batchModeWatermark') },
              { value: 'optimize', label: t('batchModeOptimize') },
            ]}
          />
        </div>
      </div>

      {mode === 'optimize' && !hostConnected && (
        <div className="rounded-xl bg-[var(--warning-soft)] px-4 py-2.5 text-xs text-[var(--warning-text)]">
          {t('standaloneNotice')}
        </div>
      )}

      {mode === 'watermark' && (
        <div className="grid grid-cols-1 gap-3 rounded-2xl bg-[var(--block)] p-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('batchPresetLabel')}
            </label>
            <AppSelect
              value={presetId}
              disabled={running}
              onValueChange={setPresetId}
              placeholder={t('wmSelectPreset')}
              options={[
                { value: '', label: t('batchFallbackText') },
                ...presets.map((p) => ({
                  value: p.id,
                  label: `${p.name} (${p.scope === 'team' ? t('presetsTabTeam') : t('presetsTabPersonal')})`,
                })),
              ]}
            />
          </div>
          {!activePreset && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('wmTextLabel')}
              </label>
              <input
                type="text"
                value={fallbackText}
                disabled={running}
                onChange={(e) => setFallbackText(e.target.value)}
                placeholder={t('wmTextPlaceholder')}
                className="pt-input"
              />
            </div>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <DropZone
          accept="application/pdf,.pdf"
          multiple
          title={t('dropMultiPdf')}
          hint={
            mode === 'optimize'
              ? t('dropHintServerPdf', { mb: maxUploadMB })
              : t('dropHintPdf')
          }
          buttonLabel={t('chooseFile')}
          onFiles={addFiles}
        />
      ) : (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
          {/* Action toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--separator)] pb-3.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)] tabular-nums">
              <span className="font-medium text-[var(--text)]">
                {t('filesCount', { n: items.length })}
              </span>
              {running || finishedCount > 0 ? (
                <span className="rounded-full bg-[var(--fill)] px-2.5 py-0.5">
                  {t('batchProgress', {
                    done: finishedCount,
                    total: items.length,
                  })}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label
                className={cn(
                  'pt-btn-secondary cursor-pointer',
                  running && 'pointer-events-none opacity-50',
                )}
              >
                <Plus className="h-3.5 w-3.5" />
                {t('addMoreFiles')}
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  disabled={running}
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) addFiles(Array.from(e.target.files))
                    e.target.value = ''
                  }}
                />
              </label>
              <button
                type="button"
                disabled={running}
                onClick={() => setItems([])}
                className="pt-btn-secondary"
              >
                {t('clear')}
              </button>
              {doneItems.length > 0 && (
                <button
                  type="button"
                  disabled={running}
                  onClick={handleDownloadZip}
                  className="pt-btn-secondary"
                >
                  <Archive className="h-3.5 w-3.5" />
                  {t('batchDownloadZip', { n: doneItems.length })}
                </button>
              )}
              <button
                type="button"
                disabled={
                  running ||
                  items.length === 0 ||
                  (mode === 'optimize' && !hostConnected)
                }
                onClick={runBatch}
                className="pt-btn-primary"
              >
                {running ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {running
                  ? t('processing')
                  : t('batchStart', { n: items.length })}
              </button>
            </div>
          </div>

          {/* Progress bar */}
          {(running || finishedCount > 0) && (
            <div className="space-y-2">
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                <div
                  className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
                  style={{
                    width: `${Math.round((finishedCount / Math.max(1, items.length)) * 100)}%`,
                  }}
                />
              </div>
              {mode === 'optimize' && aggregateStats && (
                <p className="text-xs font-medium text-[var(--primary-text)] tabular-nums">
                  {t('batchTotalSaved', {
                    orig: formatBytes(aggregateStats.orig),
                    out: formatBytes(aggregateStats.out),
                    pct: aggregateStats.pct.toFixed(1),
                  })}
                </p>
              )}
            </div>
          )}

          {/* Queue list */}
          <div className="divide-y divide-[var(--separator)]">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <FileText className="h-4 w-4 shrink-0 text-[var(--danger)]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--text)]">
                      {item.file.name}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)] tabular-nums">
                      <span>
                        {formatBytes(item.file.size)}
                        {item.outputSize
                          ? ` → ${formatBytes(item.outputSize)}`
                          : ''}
                      </span>
                      {item.pageCount ? (
                        <span>{t('pagesCount', { n: item.pageCount })}</span>
                      ) : null}
                      {mode === 'optimize' &&
                      typeof item.savedPercent === 'number' &&
                      item.status === 'done' ? (
                        <span className="font-medium text-[var(--primary-text)]">
                          {item.savedPercent > 0
                            ? `-${item.savedPercent.toFixed(1)}%`
                            : t('secNoSmaller')}
                        </span>
                      ) : null}
                      {item.error && (
                        <span className="text-[var(--danger-text)]">
                          {item.error}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap',
                      item.status === 'done'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : item.status === 'failed'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : item.status === 'running'
                            ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)]',
                    )}
                  >
                    {item.status === 'running' && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                    {item.status === 'done' && (
                      <CheckCircle2 className="h-3 w-3" />
                    )}
                    {item.status === 'failed' && (
                      <XCircle className="h-3 w-3" />
                    )}
                    {item.status === 'done'
                      ? t('batchStatusDone')
                      : item.status === 'failed'
                        ? t('batchStatusFailed')
                        : item.status === 'running'
                          ? t('batchStatusRunning')
                          : t('batchStatusPending')}
                  </span>

                  {item.status === 'done' && item.outputBytes && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadBlob(
                          new Blob([item.outputBytes as BlobPart], {
                            type: 'application/pdf',
                          }),
                          item.outputName || `${stripPdfExt(item.file.name)}_out.pdf`,
                        )
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                      aria-label={t('download')}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {!running && (
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) => prev.filter((x) => x.id !== item.id))
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      aria-label={t('delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
