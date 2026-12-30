import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  Loader2,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import { notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import {
  organizePdfLocal,
  type PageThumbnail,
  renderPdfThumbnails,
} from '@/lib/pdf-local'
import { cn, downloadBlob, formatBytes, stripPdfExt } from '@/lib/utils'

interface PageItem extends PageThumbnail {
  id: string
  rotationDelta: number
  selected: boolean
}

export interface LocalOpPayload {
  operation: string
  fileName: string
  fileSize: number
  outputSize: number
  pageCount: number
  durationMs: number
  status: 'success' | 'failed'
  summary?: string
}

export function OrganizeTool({
  onRecordLocal,
}: {
  onRecordLocal: (op: LocalOpPayload) => void
}) {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null)
  const [originalItems, setOriginalItems] = useState<PageItem[]>([])
  const [items, setItems] = useState<PageItem[]>([])
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [overIdx, setOverIdx] = useState<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => abortRef.current?.abort()
  }, [])

  const loadFile = async (files: File[]) => {
    const f = files[0]
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
      notify.error(t('errInvalidPdf'))
      return
    }
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    setLoading(true)
    setFile(f)
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      setPdfBytes(bytes)
      const thumbs = await renderPdfThumbnails(bytes, 220, ctrl.signal)
      if (ctrl.signal.aborted) return
      const mapped: PageItem[] = thumbs.map((th) => ({
        ...th,
        id: `p-${th.pageIndex}`,
        rotationDelta: 0,
        selected: false,
      }))
      setOriginalItems(mapped)
      setItems(mapped)
    } catch {
      notify.error(t('errInvalidPdf'))
      setFile(null)
      setPdfBytes(null)
      setItems([])
      setOriginalItems([])
    } finally {
      if (!ctrl.signal.aborted) setLoading(false)
    }
  }

  const selectedCount = items.filter((it) => it.selected).length
  const removedCount = Math.max(0, originalItems.length - items.length)

  const toggleSelect = (id: string) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, selected: !it.selected } : it)),
    )
  }

  const toggleSelectAll = () => {
    const allSelected = selectedCount === items.length && items.length > 0
    setItems((prev) => prev.map((it) => ({ ...it, selected: !allSelected })))
  }

  const rotatePages = (delta: number, targetId?: string) => {
    setItems((prev) =>
      prev.map((it) => {
        if (targetId ? it.id === targetId : selectedCount === 0 || it.selected) {
          return { ...it, rotationDelta: (it.rotationDelta + delta) % 360 }
        }
        return it
      }),
    )
  }

  const removePage = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id))
  }

  const removeSelected = () => {
    setItems((prev) => prev.filter((it) => !it.selected))
  }

  const moveItem = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return
    setItems((prev) => {
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  const restoreAll = () => {
    setItems(originalItems.map((it) => ({ ...it, selected: false })))
  }

  const handleExport = async () => {
    if (!pdfBytes || !file) return
    if (items.length === 0) {
      notify.error(t('orgNoPagesLeft'))
      return
    }
    setExporting(true)
    const start = performance.now()
    try {
      const outBytes = await organizePdfLocal(
        pdfBytes,
        items.map((it) => ({
          pageIndex: it.pageIndex,
          rotationDelta: it.rotationDelta,
        })),
      )
      const durationMs = Math.round(performance.now() - start)
      const blob = new Blob([outBytes as BlobPart], { type: 'application/pdf' })
      downloadBlob(blob, `${stripPdfExt(file.name)}_organized.pdf`)
      notify.success(t('orgSuccess', { n: items.length }))
      onRecordLocal({
        operation: 'organize',
        fileName: file.name,
        fileSize: file.size,
        outputSize: outBytes.byteLength,
        pageCount: items.length,
        durationMs,
        status: 'success',
        summary: `${items.length}/${originalItems.length} pages`,
      })
    } catch {
      notify.error(t('errGeneric'))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-[var(--text)]">
              {t('orgTitle')}
            </h2>
            <PrivacyBadge mode="local" />
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            {t('orgSubtitle')}
          </p>
        </div>
        {file && (
          <div className="flex items-center gap-2">
            <label className="pt-btn-secondary cursor-pointer">
              {t('replaceFile')}
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) loadFile(Array.from(e.target.files))
                  e.target.value = ''
                }}
              />
            </label>
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting || loading || items.length === 0}
              className="pt-btn-primary"
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {exporting ? t('processing') : t('orgExport')}
            </button>
          </div>
        )}
      </div>

      {!file ? (
        <DropZone
          accept="application/pdf,.pdf"
          title={t('dropSinglePdf')}
          hint={t('dropHintPdf')}
          buttonLabel={t('chooseFile')}
          onFiles={loadFile}
        />
      ) : (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--separator)] pb-3.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
              <span className="max-w-[220px] truncate font-medium text-[var(--text)]">
                {file.name}
              </span>
              <span className="tabular-nums text-[var(--text-3)]">
                {formatBytes(file.size)}
              </span>
              <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 tabular-nums">
                {t('pagesCount', { n: items.length })}
              </span>
              {removedCount > 0 && (
                <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[var(--warning-text)] tabular-nums">
                  {t('orgRemovedHint', { n: removedCount })}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="pt-btn-secondary h-8 px-2.5 text-xs"
              >
                {selectedCount === items.length && items.length > 0
                  ? t('orgDeselectAll')
                  : t('orgSelectAll')}
                {selectedCount > 0 && (
                  <span className="ml-0.5 tabular-nums text-[var(--primary-text)]">
                    ({selectedCount})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => rotatePages(90)}
                disabled={items.length === 0}
                className="pt-btn-secondary h-8 px-2.5 text-xs"
              >
                <RotateCw className="h-3.5 w-3.5" />
                {t('orgRotate90')}
              </button>
              <button
                type="button"
                onClick={() => rotatePages(180)}
                disabled={items.length === 0}
                className="pt-btn-secondary h-8 px-2.5 text-xs"
              >
                {t('orgRotate180')}
              </button>
              {selectedCount > 0 && (
                <button
                  type="button"
                  onClick={removeSelected}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t('orgDeleteSelected')}
                </button>
              )}
              {removedCount > 0 && (
                <button
                  type="button"
                  onClick={restoreAll}
                  className="pt-btn-secondary h-8 px-2.5 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t('orgRestoreAll')}
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-[var(--text-3)]">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
              <p className="mt-2.5 text-xs">{t('orgRendering')}</p>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {items.map((item, idx) => (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => {
                    setDragIdx(idx)
                    e.dataTransfer.effectAllowed = 'move'
                  }}
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (overIdx !== idx) setOverIdx(idx)
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (dragIdx !== null && dragIdx !== idx) {
                      moveItem(dragIdx, idx)
                    }
                    setDragIdx(null)
                    setOverIdx(null)
                  }}
                  onDragEnd={() => {
                    setDragIdx(null)
                    setOverIdx(null)
                  }}
                  className={cn(
                    'group relative flex flex-col rounded-xl bg-[var(--block-2)] p-2.5 transition-all select-none',
                    item.selected &&
                      'ring-2 ring-inset ring-[var(--brand)] bg-[var(--primary-soft)]',
                    overIdx === idx &&
                      dragIdx !== null &&
                      dragIdx !== idx &&
                      'ring-2 ring-inset ring-[var(--info)]',
                  )}
                >
                  {/* Top row: select checkbox + page number */}
                  <div className="mb-2 flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => toggleSelect(item.id)}
                      className={cn(
                        'inline-flex h-5 w-5 items-center justify-center rounded-[5px] border transition-colors',
                        item.selected
                          ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                          : 'border-[var(--text-4)] bg-[var(--block)] text-transparent hover:border-[var(--brand)]',
                      )}
                      aria-label={t('pageLabel', { n: idx + 1 })}
                    >
                      <Check className="h-3 w-3 stroke-[3]" />
                    </button>
                    <span className="text-[11px] font-medium text-[var(--text-2)] tabular-nums">
                      #{idx + 1}
                      {item.pageNumber !== idx + 1 && (
                        <span className="ml-1 text-[var(--text-3)]">
                          ({item.pageNumber})
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => removePage(item.id)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      aria-label={t('delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Thumbnail viewport */}
                  <button
                    type="button"
                    onClick={() => toggleSelect(item.id)}
                    className="flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg bg-white p-1.5"
                  >
                    <img
                      src={item.dataUrl}
                      alt={t('pageLabel', { n: idx + 1 })}
                      className="max-h-full max-w-full object-contain transition-transform duration-200"
                      style={{
                        transform: `rotate(${item.rotationDelta}deg)`,
                      }}
                      draggable={false}
                    />
                  </button>

                  {/* Bottom controls: reorder & rotate */}
                  <div className="mt-2 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, idx - 1)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--fill)] disabled:opacity-30"
                        aria-label={t('orgMoveLeft')}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => moveItem(idx, idx + 1)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--fill)] disabled:opacity-30"
                        aria-label={t('orgMoveRight')}
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => rotatePages(90, item.id)}
                      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                    >
                      <RotateCw className="h-3 w-3" />
                      <span className="tabular-nums">
                        {item.rotationDelta}°
                      </span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
