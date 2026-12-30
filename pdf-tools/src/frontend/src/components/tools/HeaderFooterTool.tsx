import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react'
import { Checkbox } from '@/components/Checkbox'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import type { LocalOpPayload } from './OrganizeTool'
import { notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import {
  applyHeaderFooterLocal,
  drawHeaderFooterPreviewOnCanvas,
  type HeaderFooterConfig,
} from '@/lib/pdf-advanced'
import { getPdfPageCount, renderPdfPageToCanvas } from '@/lib/pdf-local'
import { cn, downloadBlob, formatBytes, stripPdfExt } from '@/lib/utils'

const TEXT_COLORS = ['#646A73', '#1F2329', '#2F7AE5', '#347D1A', '#D12C32']

export function HeaderFooterTool({
  onRecordLocal,
}: {
  onRecordLocal: (op: LocalOpPayload) => void
}) {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null)
  const [pageCount, setPageCount] = useState(0)
  const [previewPage, setPreviewPage] = useState(1)
  const [exporting, setExporting] = useState(false)

  const [cfg, setCfg] = useState<HeaderFooterConfig>({
    headerLeft: '',
    headerCenter: '',
    headerRight: '',
    footerLeft: '',
    footerCenter: '第 {page} 页 / 共 {total} 页',
    footerRight: '',
    startPageNumber: 1,
    skipFirstPage: false,
    fontSize: 11,
    color: '#646A73',
    marginY: 22,
    marginX: 36,
  })

  const basePageRef = useRef<{
    canvas: HTMLCanvasElement
    widthPt: number
    heightPt: number
  } | null>(null)
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const loadFile = async (files: File[]) => {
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
    } catch {
      notify.error(t('errInvalidPdf'))
    }
  }

  useEffect(() => {
    if (!pdfBytes) {
      basePageRef.current = null
      return
    }
    let cancelled = false
    renderPdfPageToCanvas(pdfBytes, previewPage, 560)
      .then((rendered) => {
        if (cancelled) return
        basePageRef.current = rendered
        if (previewCanvasRef.current) {
          drawHeaderFooterPreviewOnCanvas(
            rendered.canvas,
            previewCanvasRef.current,
            rendered.widthPt,
            rendered.heightPt,
            previewPage,
            pageCount,
            cfg,
          )
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [pdfBytes, previewPage, pageCount])

  useEffect(() => {
    if (!basePageRef.current || !previewCanvasRef.current) return
    drawHeaderFooterPreviewOnCanvas(
      basePageRef.current.canvas,
      previewCanvasRef.current,
      basePageRef.current.widthPt,
      basePageRef.current.heightPt,
      previewPage,
      pageCount,
      cfg,
    )
  }, [cfg, previewPage, pageCount])

  const hasAnySlot = [
    cfg.headerLeft,
    cfg.headerCenter,
    cfg.headerRight,
    cfg.footerLeft,
    cfg.footerCenter,
    cfg.footerRight,
  ].some((s) => s.trim().length > 0)

  const handleExport = async () => {
    if (!pdfBytes || !file) return
    if (!hasAnySlot) {
      notify.error(t('hfNeedContent'))
      return
    }
    setExporting(true)
    const start = performance.now()
    try {
      const { bytes, pageCount: outPages } = await applyHeaderFooterLocal(
        pdfBytes,
        cfg,
      )
      const durationMs = Math.round(performance.now() - start)
      downloadBlob(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        `${stripPdfExt(file.name)}_numbered.pdf`,
      )
      notify.success(t('hfSuccess', { n: outPages }))
      onRecordLocal({
        operation: 'header_footer',
        fileName: file.name,
        fileSize: file.size,
        outputSize: bytes.byteLength,
        pageCount: outPages,
        durationMs,
        status: 'success',
        summary: cfg.skipFirstPage ? 'skip cover' : `${outPages} pages`,
      })
    } catch {
      notify.error(t('errGeneric'))
    } finally {
      setExporting(false)
    }
  }

  const quickTemplates = [
    t('hfTplZh'),
    t('hfTplSlash'),
    t('hfTplEn'),
    t('hfTplDash'),
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-[var(--text)]">
              {t('hfTitle')}
            </h2>
            <PrivacyBadge mode="local" />
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            {t('hfSubtitle')}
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
              disabled={exporting || !hasAnySlot}
              className="pt-btn-primary"
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {exporting ? t('processing') : t('hfExport')}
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
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Live preview */}
          <div className="flex flex-col rounded-2xl bg-[var(--block)] p-4 lg:col-span-6">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--separator)] pb-3">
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

            <div className="mt-4 flex flex-1 items-center justify-center rounded-xl bg-[var(--block-2)] p-4">
              <canvas
                ref={previewCanvasRef}
                className="max-h-[540px] max-w-full rounded-lg bg-white shadow-sm"
              />
            </div>
          </div>

          {/* Right: 6-slot Header/Footer controls */}
          <div className="space-y-4 rounded-2xl bg-[var(--block)] p-4 md:p-5 lg:col-span-6">
            <div>
              <p className="mb-1.5 text-xs font-medium text-[var(--text-2)]">
                {t('hfQuickTemplate')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {quickTemplates.map((tpl) => (
                  <button
                    key={tpl}
                    type="button"
                    onClick={() =>
                      setCfg((prev) => ({ ...prev, footerCenter: tpl }))
                    }
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                      cfg.footerCenter === tpl
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]',
                    )}
                  >
                    {tpl}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-[var(--text-3)]">
                {t('hfVarHint')}
              </p>
            </div>

            {/* Header row */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--text-2)]">
                {t('hfHeaderRow')}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={cfg.headerLeft}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, headerLeft: e.target.value }))
                  }
                  placeholder={t('hfLeft')}
                  className="pt-input"
                />
                <input
                  type="text"
                  value={cfg.headerCenter}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, headerCenter: e.target.value }))
                  }
                  placeholder={t('hfCenter')}
                  className="pt-input"
                />
                <input
                  type="text"
                  value={cfg.headerRight}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, headerRight: e.target.value }))
                  }
                  placeholder={t('hfRight')}
                  className="pt-input"
                />
              </div>
            </div>

            {/* Footer row */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--text-2)]">
                {t('hfFooterRow')}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={cfg.footerLeft}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, footerLeft: e.target.value }))
                  }
                  placeholder={t('hfLeft')}
                  className="pt-input"
                />
                <input
                  type="text"
                  value={cfg.footerCenter}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, footerCenter: e.target.value }))
                  }
                  placeholder={t('hfCenter')}
                  className="pt-input"
                />
                <input
                  type="text"
                  value={cfg.footerRight}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, footerRight: e.target.value }))
                  }
                  placeholder={t('hfRight')}
                  className="pt-input"
                />
              </div>
            </div>

            {/* Numbering options */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('hfStartPage')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={cfg.startPageNumber}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      startPageNumber: Math.max(1, Number(e.target.value) || 1),
                    }))
                  }
                  className="pt-input"
                />
              </div>
              <div className="flex items-end pb-1">
                <Checkbox
                  checked={cfg.skipFirstPage}
                  onChange={(checked) =>
                    setCfg((p) => ({ ...p, skipFirstPage: checked }))
                  }
                  label={t('hfSkipFirst')}
                />
              </div>
            </div>

            {/* Style controls */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                  <span>{t('hfFontSize')}</span>
                  <span className="tabular-nums">{cfg.fontSize} pt</span>
                </label>
                <input
                  type="range"
                  min={8}
                  max={22}
                  value={cfg.fontSize}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, fontSize: Number(e.target.value) }))
                  }
                  className="pt-range w-full"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('hfColor')}
                </label>
                <div className="flex items-center gap-2 pt-1">
                  {TEXT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCfg((p) => ({ ...p, color: c }))}
                      className={cn(
                        'h-6 w-6 rounded-full transition-transform',
                        cfg.color.toLowerCase() === c.toLowerCase() &&
                          'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)]',
                      )}
                      style={{ backgroundColor: c }}
                      aria-label={c}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                  <span>{t('hfMarginY')}</span>
                  <span className="tabular-nums">{cfg.marginY} pt</span>
                </label>
                <input
                  type="range"
                  min={12}
                  max={72}
                  value={cfg.marginY}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, marginY: Number(e.target.value) }))
                  }
                  className="pt-range w-full"
                />
              </div>
              <div>
                <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                  <span>{t('hfMarginX')}</span>
                  <span className="tabular-nums">{cfg.marginX} pt</span>
                </label>
                <input
                  type="range"
                  min={16}
                  max={84}
                  value={cfg.marginX}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, marginX: Number(e.target.value) }))
                  }
                  className="pt-range w-full"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
