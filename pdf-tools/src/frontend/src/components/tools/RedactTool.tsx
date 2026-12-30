import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  ScanSearch,
  ShieldAlert,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import type { LocalOpPayload } from './OrganizeTool'
import { notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import {
  applyTrueRedactionLocal,
  locateKeywordBoxesInPdf,
  type RedactionBox,
} from '@/lib/pdf-advanced'
import { getPdfPageCount, renderPdfPageToCanvas } from '@/lib/pdf-local'
import { downloadBlob, formatBytes, stripPdfExt } from '@/lib/utils'

const QUICK_PATTERNS: Array<{
  key: 'redPatPhone' | 'redPatIdCard' | 'redPatEmail' | 'redPatAmount'
  regex: RegExp
}> = [
  { key: 'redPatPhone', regex: /(?<!\d)1[3-9]\d{9}(?!\d)/g },
  {
    key: 'redPatIdCard',
    regex: /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
  },
  {
    key: 'redPatEmail',
    regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  },
  {
    key: 'redPatAmount',
    regex: /(?:[¥￥$€]\s?\d[\d,]*(?:\.\d{1,2})?|\d{16,19})/g,
  },
]

export function RedactTool({
  onRecordLocal,
}: {
  onRecordLocal: (op: LocalOpPayload) => void
}) {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null)
  const [pageCount, setPageCount] = useState(0)
  const [previewPage, setPreviewPage] = useState(1)
  const [previewUrl, setPreviewUrl] = useState('')
  const [boxes, setBoxes] = useState<RedactionBox[]>([])
  const [keyword, setKeyword] = useState('')
  const [locating, setLocating] = useState(false)
  const [exporting, setExporting] = useState(false)

  // Manual rectangle drawing state
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [draftRect, setDraftRect] = useState<{
    x: number
    y: number
    w: number
    h: number
  } | null>(null)
  const drawStartRef = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (!pdfBytes) {
      setPreviewUrl('')
      return
    }
    let cancelled = false
    renderPdfPageToCanvas(pdfBytes, previewPage, 660)
      .then(({ canvas }) => {
        if (!cancelled) setPreviewUrl(canvas.toDataURL('image/jpeg', 0.9))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [pdfBytes, previewPage])

  const loadPdf = async (files: File[]) => {
    const f = files[0]
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
      notify.error(t('errInvalidPdf'))
      return
    }
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      const count = await getPdfPageCount(bytes)
      setFile(f)
      setPdfBytes(bytes)
      setPageCount(count)
      setPreviewPage(1)
      setBoxes([])
    } catch {
      notify.error(t('errInvalidPdf'))
    }
  }

  const getRelPoint = (e: React.PointerEvent) => {
    const el = stageRef.current!
    const rect = el.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    }
  }

  const handleStageDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const pt = getRelPoint(e)
    drawStartRef.current = pt
    setDraftRect({ x: pt.x, y: pt.y, w: 0, h: 0 })
  }

  const handleStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawStartRef.current) return
    const cur = getRelPoint(e)
    const s = drawStartRef.current
    setDraftRect({
      x: Math.min(s.x, cur.x),
      y: Math.min(s.y, cur.y),
      w: Math.abs(cur.x - s.x),
      h: Math.abs(cur.y - s.y),
    })
  }

  const handleStageUp = () => {
    if (!drawStartRef.current) return
    drawStartRef.current = null
    if (draftRect && draftRect.w > 0.012 && draftRect.h > 0.008) {
      setBoxes((prev) => [
        ...prev,
        {
          id: `rd-m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          pageNumber: previewPage,
          x: draftRect.x,
          y: draftRect.y,
          w: draftRect.w,
          h: draftRect.h,
          source: 'manual',
        },
      ])
    }
    setDraftRect(null)
  }

  const runLocate = async (pattern: string | RegExp, allPages: boolean) => {
    if (!pdfBytes) return
    if (typeof pattern === 'string' && !pattern.trim()) return
    setLocating(true)
    try {
      const found = await locateKeywordBoxesInPdf(
        pdfBytes,
        typeof pattern === 'string' ? pattern.trim() : pattern,
        allPages ? undefined : previewPage,
      )
      if (found.length === 0) {
        notify.info(t('redLocateNone'))
        return
      }
      setBoxes((prev) => [...prev, ...found])
      notify.success(t('redLocatedCount', { n: found.length }))
    } catch {
      notify.error(t('errGeneric'))
    } finally {
      setLocating(false)
    }
  }

  const handleExport = async () => {
    if (!pdfBytes || !file) return
    if (boxes.length === 0) {
      notify.error(t('redNeedBoxes'))
      return
    }
    setExporting(true)
    const start = performance.now()
    try {
      const { bytes, pageCount: outPages, redactedPages } =
        await applyTrueRedactionLocal(pdfBytes, boxes)
      const durationMs = Math.round(performance.now() - start)
      downloadBlob(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        `${stripPdfExt(file.name)}_redacted.pdf`,
      )
      notify.success(t('redSuccess', { n: redactedPages }))
      onRecordLocal({
        operation: 'redact',
        fileName: file.name,
        fileSize: file.size,
        outputSize: bytes.byteLength,
        pageCount: outPages,
        durationMs,
        status: 'success',
        summary: `${boxes.length} boxes · ${redactedPages} pages`,
      })
    } catch {
      notify.error(t('errGeneric'))
    } finally {
      setExporting(false)
    }
  }

  const currentPageBoxes = boxes.filter((b) => b.pageNumber === previewPage)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-[var(--text)]">
              {t('redTitle')}
            </h2>
            <PrivacyBadge mode="local" />
            <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              {t('redIrreversibleBadge')}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            {t('redSubtitle')}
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
                  if (e.target.files) loadPdf(Array.from(e.target.files))
                  e.target.value = ''
                }}
              />
            </label>
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting || boxes.length === 0}
              className="pt-btn-primary"
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {exporting ? t('processing') : t('redExport')}
            </button>
          </div>
        )}
      </div>

      {!file ? (
        <DropZone
          accept="application/pdf,.pdf"
          title={t('dropSinglePdf')}
          hint={t('redIrreversibleHint')}
          buttonLabel={t('chooseFile')}
          onFiles={loadPdf}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Interactive redaction canvas */}
          <div className="flex flex-col rounded-2xl bg-[var(--block)] p-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] pb-3">
              <div className="min-w-0 text-xs text-[var(--text-2)]">
                <span className="block truncate font-medium text-[var(--text)]">
                  {file.name}
                </span>
                <span className="tabular-nums text-[var(--text-3)]">
                  {formatBytes(file.size)} · {t('pagesCount', { n: pageCount })}
                </span>
              </div>
              {pageCount > 1 && (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={previewPage <= 1}
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] disabled:opacity-35"
                    aria-label="Prev"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="px-2 text-xs text-[var(--text-2)] tabular-nums">
                    {t('wmPreviewPage', { cur: previewPage, total: pageCount })}
                  </span>
                  <button
                    type="button"
                    disabled={previewPage >= pageCount}
                    onClick={() =>
                      setPreviewPage((p) => Math.min(pageCount, p + 1))
                    }
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] disabled:opacity-35"
                    aria-label="Next"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            <p className="mt-2.5 text-xs text-[var(--text-3)]">
              {t('redDrawHint')}
            </p>

            <div className="mt-3 flex flex-1 items-center justify-center rounded-xl bg-[var(--block-2)] p-3 md:p-4">
              {previewUrl && (
                <div
                  ref={stageRef}
                  onPointerDown={handleStageDown}
                  onPointerMove={handleStageMove}
                  onPointerUp={handleStageUp}
                  onPointerCancel={handleStageUp}
                  className="relative inline-block max-w-full cursor-crosshair touch-none overflow-hidden rounded-lg bg-white shadow-sm select-none"
                >
                  <img
                    src={previewUrl}
                    alt="Redaction Preview"
                    className="pointer-events-none block max-h-[560px] w-auto max-w-full select-none"
                    draggable={false}
                  />
                  {currentPageBoxes.map((b) => (
                    <div
                      key={b.id}
                      className="group absolute bg-black/90 ring-1 ring-red-400/70"
                      style={{
                        left: `${b.x * 100}%`,
                        top: `${b.y * 100}%`,
                        width: `${b.w * 100}%`,
                        height: `${b.h * 100}%`,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setBoxes((prev) => prev.filter((x) => x.id !== b.id))
                        }
                        className="absolute -top-2.5 -right-2.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--danger)] text-white shadow transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                        aria-label={t('delete')}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  {draftRect && (
                    <div
                      className="pointer-events-none absolute border border-dashed border-[var(--danger)] bg-black/60"
                      style={{
                        left: `${draftRect.x * 100}%`,
                        top: `${draftRect.y * 100}%`,
                        width: `${draftRect.w * 100}%`,
                        height: `${draftRect.h * 100}%`,
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right: Keyword auto-locator, quick patterns & box summary */}
          <div className="space-y-4 rounded-2xl bg-[var(--block)] p-4 md:p-5 lg:col-span-5">
            <div className="rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--warning-text)]">
              {t('redIrreversibleHint')}
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                <span className="inline-flex items-center gap-1.5">
                  <ScanSearch className="h-3.5 w-3.5" />
                  {t('redLocateAll')}
                </span>
              </label>
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && keyword.trim()) {
                    void runLocate(keyword, true)
                  }
                }}
                placeholder={t('redKeywordPlaceholder')}
                className="pt-input"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={locating || !keyword.trim()}
                  onClick={() => runLocate(keyword, false)}
                  className="pt-btn-secondary flex-1"
                >
                  {t('redLocateCurrent')}
                </button>
                <button
                  type="button"
                  disabled={locating || !keyword.trim()}
                  onClick={() => runLocate(keyword, true)}
                  className="pt-btn-primary flex-1"
                >
                  {locating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  {t('redLocateAll')}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--text-2)]">
                {t('redQuickPatterns')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PATTERNS.map((pat) => (
                  <button
                    key={pat.key}
                    type="button"
                    disabled={locating}
                    onClick={() => runLocate(pat.regex, true)}
                    className="rounded-lg bg-[var(--fill)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)]"
                  >
                    + {t(pat.key)}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t border-[var(--separator)] pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--text)] tabular-nums">
                  {t('redBoxCountTotal', { n: boxes.length })}
                </span>
                <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[var(--text-2)] tabular-nums">
                  {t('redBoxCountPage', { n: currentPageBoxes.length })}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={boxes.length === 0}
                  onClick={() => setBoxes((prev) => prev.slice(0, -1))}
                  className="pt-btn-secondary h-8 px-2.5 text-xs"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  {t('redUndo')}
                </button>
                <button
                  type="button"
                  disabled={currentPageBoxes.length === 0}
                  onClick={() =>
                    setBoxes((prev) =>
                      prev.filter((b) => b.pageNumber !== previewPage),
                    )
                  }
                  className="pt-btn-secondary h-8 px-2.5 text-xs"
                >
                  {t('redClearPage')}
                </button>
                <button
                  type="button"
                  disabled={boxes.length === 0}
                  onClick={() => setBoxes([])}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)] disabled:opacity-45"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t('redClearAll')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
