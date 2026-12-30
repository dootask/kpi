import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Combine,
  FileText,
  Loader2,
  Plus,
  Scissors,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import type { LocalOpPayload } from './OrganizeTool'
import { api } from '@/lib/api'
import { notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import {
  getPdfPageCount,
  mergePdfsLocal,
  splitEveryPageLocal,
  splitExtractLocal,
} from '@/lib/pdf-local'
import {
  cn,
  downloadBlob,
  formatBytes,
  parsePageRanges,
  stripPdfExt,
} from '@/lib/utils'

interface MergeFileItem {
  id: string
  file: File
  bytes: Uint8Array
  pageCount: number
}

const LARGE_FILE_THRESHOLD = 25 * 1024 * 1024 // 25 MB

export function MergeSplitTool({
  hostConnected,
  maxUploadMB,
  onRecordLocal,
  onServerCompleted,
}: {
  hostConnected: boolean
  maxUploadMB: number
  onRecordLocal: (op: LocalOpPayload) => void
  onServerCompleted: () => void
}) {
  const { t } = useI18n()
  const [subMode, setSubMode] = useState<'merge' | 'split'>('merge')
  const [channel, setChannel] = useState<'local' | 'server'>('local')

  // Merge state
  const [mergeItems, setMergeItems] = useState<MergeFileItem[]>([])
  const [merging, setMerging] = useState(false)

  // Split state
  const [splitFile, setSplitFile] = useState<File | null>(null)
  const [splitBytes, setSplitBytes] = useState<Uint8Array | null>(null)
  const [splitPageCount, setSplitPageCount] = useState(0)
  const [splitKind, setSplitKind] = useState<'range' | 'every'>('range')
  const [rangeText, setRangeText] = useState('1-2')
  const [splitting, setSplitting] = useState(false)

  const totalMergeBytes = mergeItems.reduce((acc, it) => acc + it.file.size, 0)
  const totalMergePages = mergeItems.reduce((acc, it) => acc + it.pageCount, 0)
  const recommendServer =
    hostConnected &&
    ((subMode === 'merge' && totalMergeBytes > LARGE_FILE_THRESHOLD) ||
      (subMode === 'split' && (splitFile?.size ?? 0) > LARGE_FILE_THRESHOLD))

  const addMergeFiles = async (files: File[]) => {
    const added: MergeFileItem[] = []
    for (const f of files) {
      if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
        notify.error(`${f.name}: ${t('errInvalidPdf')}`)
        continue
      }
      try {
        const bytes = new Uint8Array(await f.arrayBuffer())
        const pageCount = await getPdfPageCount(bytes)
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          file: f,
          bytes,
          pageCount,
        })
      } catch {
        notify.error(`${f.name}: ${t('errInvalidPdf')}`)
      }
    }
    if (added.length > 0) {
      setMergeItems((prev) => [...prev, ...added])
    }
  }

  const moveMergeItem = (idx: number, dir: -1 | 1) => {
    const next = idx + dir
    if (next < 0 || next >= mergeItems.length) return
    setMergeItems((prev) => {
      const copy = [...prev]
      const [m] = copy.splice(idx, 1)
      copy.splice(next, 0, m)
      return copy
    })
  }

  const handleMerge = async () => {
    if (mergeItems.length < 2) {
      notify.error(t('msNeedTwoFiles'))
      return
    }
    setMerging(true)
    const start = performance.now()
    try {
      if (channel === 'server' && hostConnected) {
        const res = await api.mergePdfServer(mergeItems.map((m) => m.file))
        downloadBlob(res.blob, res.fileName)
        notify.success(t('msMergeSuccess', { n: res.pageCount || totalMergePages }))
        onServerCompleted()
      } else {
        const { bytes, pageCount } = await mergePdfsLocal(
          mergeItems.map((m) => m.bytes),
        )
        const durationMs = Math.round(performance.now() - start)
        downloadBlob(
          new Blob([bytes as BlobPart], { type: 'application/pdf' }),
          `${stripPdfExt(mergeItems[0].file.name)}_merged.pdf`,
        )
        notify.success(t('msMergeSuccess', { n: pageCount }))
        onRecordLocal({
          operation: 'merge',
          fileName: `${mergeItems[0].file.name} (+${mergeItems.length - 1})`,
          fileSize: totalMergeBytes,
          outputSize: bytes.byteLength,
          pageCount,
          durationMs,
          status: 'success',
          summary: `${mergeItems.length} files`,
        })
      }
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    } finally {
      setMerging(false)
    }
  }

  const loadSplitFile = async (files: File[]) => {
    const f = files[0]
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
      notify.error(t('errInvalidPdf'))
      return
    }
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      const count = await getPdfPageCount(bytes)
      setSplitFile(f)
      setSplitBytes(bytes)
      setSplitPageCount(count)
      setRangeText(count > 1 ? `1-${Math.min(count, 3)}` : '1')
    } catch {
      notify.error(t('errInvalidPdf'))
    }
  }

  const parsedRange =
    splitPageCount > 0 ? parsePageRanges(rangeText, splitPageCount) : null

  const handleSplit = async () => {
    if (!splitFile || !splitBytes) return
    setSplitting(true)
    const start = performance.now()
    try {
      if (splitKind === 'every') {
        const docs = await splitEveryPageLocal(splitBytes)
        const base = stripPdfExt(splitFile.name)
        let totalOut = 0
        for (const item of docs) {
          totalOut += item.bytes.byteLength
          downloadBlob(
            new Blob([item.bytes as BlobPart], { type: 'application/pdf' }),
            `${base}_p${item.pageNumber}.pdf`,
          )
          await new Promise((r) => window.setTimeout(r, 120))
        }
        const durationMs = Math.round(performance.now() - start)
        notify.success(t('msSplitSuccess', { n: docs.length }))
        onRecordLocal({
          operation: 'split',
          fileName: splitFile.name,
          fileSize: splitFile.size,
          outputSize: totalOut,
          pageCount: docs.length,
          durationMs,
          status: 'success',
          summary: `1-${docs.length} (${docs.length} files)`,
        })
        return
      }

      if (!parsedRange || parsedRange.error || parsedRange.pages.length === 0) {
        notify.error(
          parsedRange?.error === 'out_of_range'
            ? t('msPageRangeErrBounds', { n: splitPageCount })
            : parsedRange?.error === 'syntax'
              ? t('msPageRangeErrSyntax')
              : t('msPageRangeErrEmpty'),
        )
        return
      }

      if (channel === 'server' && hostConnected) {
        const res = await api.splitPdfServer(splitFile, rangeText.trim())
        downloadBlob(res.blob, res.fileName)
        notify.success(t('msSplitSuccess', { n: res.pageCount || parsedRange.pages.length }))
        onServerCompleted()
      } else {
        const { bytes, pageCount } = await splitExtractLocal(
          splitBytes,
          parsedRange.pages,
        )
        const durationMs = Math.round(performance.now() - start)
        downloadBlob(
          new Blob([bytes as BlobPart], { type: 'application/pdf' }),
          `${stripPdfExt(splitFile.name)}_extracted.pdf`,
        )
        notify.success(t('msSplitSuccess', { n: pageCount }))
        onRecordLocal({
          operation: 'split',
          fileName: splitFile.name,
          fileSize: splitFile.size,
          outputSize: bytes.byteLength,
          pageCount,
          durationMs,
          status: 'success',
          summary: rangeText.trim(),
        })
      }
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    } finally {
      setSplitting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                { key: 'merge', label: t('msMergeTab') },
                { key: 'split', label: t('msSplitTab') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSubMode(tab.key)}
                className={cn(
                  'h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors',
                  subMode === tab.key
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]',
                )}
                style={
                  subMode === tab.key
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
          <PrivacyBadge mode={channel} />
        </div>

        <div className="w-full sm:w-64">
          <AppSelect
            value={channel}
            onValueChange={(v) => setChannel(v as 'local' | 'server')}
            options={[
              { value: 'local', label: t('msChannelLocal') },
              ...(hostConnected
                ? [{ value: 'server', label: t('msChannelServer') }]
                : []),
            ]}
          />
        </div>
      </div>

      {recommendServer && channel === 'local' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--info-soft)] px-4 py-2.5 text-xs text-[var(--info-text)]">
          <span>{t('msServerRecommended')}</span>
          <button
            type="button"
            onClick={() => setChannel('server')}
            className="rounded-lg bg-[var(--block)] px-2.5 py-1 font-medium text-[var(--info-text)]"
          >
            {t('msChannelServer')}
          </button>
        </div>
      )}

      {subMode === 'merge' ? (
        mergeItems.length === 0 ? (
          <DropZone
            accept="application/pdf,.pdf"
            multiple
            title={t('dropMultiPdf')}
            hint={
              channel === 'server'
                ? t('dropHintServerPdf', { mb: maxUploadMB })
                : t('msMergeSubtitle')
            }
            buttonLabel={t('chooseFile')}
            onFiles={addMergeFiles}
          />
        ) : (
          <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--separator)] pb-3.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)] tabular-nums">
                <span className="font-medium text-[var(--text)]">
                  {t('filesCount', { n: mergeItems.length })}
                </span>
                <span>{t('pagesCount', { n: totalMergePages })}</span>
                <span>{formatBytes(totalMergeBytes)}</span>
              </div>
              <div className="flex items-center gap-2">
                <label className="pt-btn-secondary cursor-pointer">
                  <Plus className="h-3.5 w-3.5" />
                  {t('addMoreFiles')}
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) addMergeFiles(Array.from(e.target.files))
                      e.target.value = ''
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setMergeItems([])}
                  className="pt-btn-secondary"
                >
                  {t('clear')}
                </button>
                <button
                  type="button"
                  onClick={handleMerge}
                  disabled={merging || mergeItems.length < 2}
                  className="pt-btn-primary"
                >
                  {merging ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Combine className="h-4 w-4" />
                  )}
                  {merging ? t('processing') : t('msMergeAction')}
                </button>
              </div>
            </div>

            <div className="mt-2 divide-y divide-[var(--separator)]">
              {mergeItems.map((it, idx) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-xs font-semibold text-[var(--text-2)] tabular-nums">
                      {idx + 1}
                    </span>
                    <FileText className="h-4 w-4 shrink-0 text-[var(--danger)]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--text)]">
                        {it.file.name}
                      </p>
                      <p className="text-xs text-[var(--text-3)] tabular-nums">
                        {t('pagesCount', { n: it.pageCount })} ·{' '}
                        {formatBytes(it.file.size)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveMergeItem(idx, -1)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] disabled:opacity-30"
                      aria-label={t('msMoveUp')}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === mergeItems.length - 1}
                      onClick={() => moveMergeItem(idx, 1)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] disabled:opacity-30"
                      aria-label={t('msMoveDown')}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMergeItems((prev) =>
                          prev.filter((m) => m.id !== it.id),
                        )
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      aria-label={t('delete')}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      ) : !splitFile ? (
        <DropZone
          accept="application/pdf,.pdf"
          title={t('dropSinglePdf')}
          hint={
            channel === 'server'
              ? t('dropHintServerPdf', { mb: maxUploadMB })
              : t('msSplitSubtitle')
          }
          buttonLabel={t('chooseFile')}
          onFiles={loadSplitFile}
        />
      ) : (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--separator)] pb-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <FileText className="h-5 w-5 shrink-0 text-[var(--danger)]" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[var(--text)]">
                  {splitFile.name}
                </p>
                <p className="text-xs text-[var(--text-3)] tabular-nums">
                  {t('pagesCount', { n: splitPageCount })} ·{' '}
                  {formatBytes(splitFile.size)}
                </p>
              </div>
            </div>
            <label className="pt-btn-secondary cursor-pointer">
              {t('replaceFile')}
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) loadSplitFile(Array.from(e.target.files))
                  e.target.value = ''
                }}
              />
            </label>
          </div>

          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                { key: 'range', label: t('msSplitModeRange') },
                { key: 'every', label: t('msSplitModeEvery') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSplitKind(opt.key)}
                className={cn(
                  'h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors',
                  splitKind === opt.key
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]',
                )}
                style={
                  splitKind === opt.key
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                {opt.label}
              </button>
            ))}
          </div>

          {splitKind === 'range' && (
            <div className="max-w-md space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('msPageRangeLabel')}
              </label>
              <input
                type="text"
                value={rangeText}
                onChange={(e) => setRangeText(e.target.value)}
                placeholder={t('msPageRangePlaceholder')}
                className="pt-input"
              />
              {parsedRange?.error ? (
                <p className="text-xs text-[var(--danger-text)]">
                  {parsedRange.error === 'out_of_range'
                    ? t('msPageRangeErrBounds', { n: splitPageCount })
                    : parsedRange.error === 'syntax'
                      ? t('msPageRangeErrSyntax')
                      : t('msPageRangeErrEmpty')}
                </p>
              ) : (
                <p className="text-xs text-[var(--text-3)]">
                  {t('msPageRangeHelp', { n: splitPageCount })}
                  {parsedRange && parsedRange.pages.length > 0 && (
                    <span className="ml-1.5 font-medium text-[var(--primary-text)] tabular-nums">
                      ({t('selectedCount', { n: parsedRange.pages.length })})
                    </span>
                  )}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleSplit}
              disabled={
                splitting ||
                (splitKind === 'range' &&
                  (!parsedRange || Boolean(parsedRange.error)))
              }
              className="pt-btn-primary"
            >
              {splitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Scissors className="h-4 w-4" />
              )}
              {splitting
                ? t('processing')
                : splitKind === 'every'
                  ? t('msSplitActionEvery', { n: splitPageCount })
                  : t('msSplitActionRange')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
