import { useEffect, useRef, useState } from 'react'
import {
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import type { LocalOpPayload } from './OrganizeTool'
import type {
  WatermarkLayout,
  WatermarkPreset,
  WatermarkPresetInput,
} from '@/lib/api'
import { notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import {
  applyWatermarkLocal,
  drawWatermarkOverlayOnCanvas,
  getPdfPageCount,
  renderPdfPageToCanvas,
  type WatermarkConfig,
} from '@/lib/pdf-local'
import { cn, downloadBlob, formatBytes, stripPdfExt } from '@/lib/utils'

const COLOR_SWATCHES = [
  '#646A73',
  '#1F2329',
  '#2F7AE5',
  '#D12C32',
  '#347D1A',
  '#A05E00',
]

export function WatermarkTool({
  presets,
  externalPreset,
  onSaveAsPreset,
  onRecordLocal,
}: {
  presets: WatermarkPreset[]
  externalPreset: WatermarkPreset | null
  onSaveAsPreset: (draft: WatermarkPresetInput) => void
  onRecordLocal: (op: LocalOpPayload) => void
}) {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null)
  const [pageCount, setPageCount] = useState(0)
  const [previewPage, setPreviewPage] = useState(1)
  const [selectedPresetId, setSelectedPresetId] = useState('')
  const [exporting, setExporting] = useState(false)

  const [cfg, setCfg] = useState<WatermarkConfig>({
    kind: 'text',
    textContent: '内部资料 · 严禁外传',
    imageDataUrl: '',
    fontSize: 30,
    color: '#646A73',
    opacity: 0.2,
    rotation: -30,
    layout: 'tile',
    scale: 0.25,
    tileGap: 160,
  })

  const basePageRef = useRef<{
    canvas: HTMLCanvasElement
    widthPt: number
    heightPt: number
  } | null>(null)
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const applyPreset = (p: WatermarkPreset) => {
    setSelectedPresetId(p.id)
    setCfg({
      kind: p.kind,
      textContent: p.textContent,
      imageDataUrl: p.imageDataUrl,
      fontSize: p.fontSize,
      color: p.color,
      opacity: p.opacity,
      rotation: p.rotation,
      layout: p.layout,
      scale: p.scale,
      tileGap: p.tileGap,
    })
  }

  useEffect(() => {
    if (externalPreset) {
      applyPreset(externalPreset)
    }
  }, [externalPreset])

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

  // Render PDF base page when file or previewPage changes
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
          void drawWatermarkOverlayOnCanvas(
            rendered.canvas,
            previewCanvasRef.current,
            rendered.widthPt,
            rendered.heightPt,
            cfg,
          )
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [pdfBytes, previewPage])

  // Redraw watermark overlay immediately on any config change
  useEffect(() => {
    if (!basePageRef.current || !previewCanvasRef.current) return
    void drawWatermarkOverlayOnCanvas(
      basePageRef.current.canvas,
      previewCanvasRef.current,
      basePageRef.current.widthPt,
      basePageRef.current.heightPt,
      cfg,
    )
  }, [cfg])

  const handleImagePick = (imgFile: File | undefined) => {
    if (!imgFile) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCfg((prev) => ({
          ...prev,
          kind: 'image',
          imageDataUrl: reader.result as string,
        }))
      }
    }
    reader.readAsDataURL(imgFile)
  }

  const handleExport = async () => {
    if (!pdfBytes || !file) return
    if (cfg.kind === 'text' && !cfg.textContent.trim()) {
      notify.error(t('wmNeedTextOrImage'))
      return
    }
    if (cfg.kind === 'image' && !cfg.imageDataUrl) {
      notify.error(t('wmNeedTextOrImage'))
      return
    }
    setExporting(true)
    const start = performance.now()
    try {
      const { bytes, pageCount: outPages } = await applyWatermarkLocal(
        pdfBytes,
        cfg,
      )
      const durationMs = Math.round(performance.now() - start)
      downloadBlob(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        `${stripPdfExt(file.name)}_watermarked.pdf`,
      )
      notify.success(t('wmSuccess', { n: outPages }))
      onRecordLocal({
        operation: 'watermark',
        fileName: file.name,
        fileSize: file.size,
        outputSize: bytes.byteLength,
        pageCount: outPages,
        durationMs,
        status: 'success',
        summary: cfg.kind === 'text' ? cfg.textContent.slice(0, 24) : 'image',
      })
    } catch {
      notify.error(t('errGeneric'))
    } finally {
      setExporting(false)
    }
  }

  const layoutOptions: Array<{ value: WatermarkLayout; label: string }> = [
    { value: 'tile', label: t('wmLayoutTile') },
    { value: 'center', label: t('wmLayoutCenter') },
    { value: 'top-left', label: t('wmLayoutTopLeft') },
    { value: 'top-center', label: t('wmLayoutTopCenter') },
    { value: 'top-right', label: t('wmLayoutTopRight') },
    { value: 'middle-left', label: t('wmLayoutMiddleLeft') },
    { value: 'middle-right', label: t('wmLayoutMiddleRight') },
    { value: 'bottom-left', label: t('wmLayoutBottomLeft') },
    { value: 'bottom-center', label: t('wmLayoutBottomCenter') },
    { value: 'bottom-right', label: t('wmLayoutBottomRight') },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-[var(--text)]">
              {t('wmTitle')}
            </h2>
            <PrivacyBadge mode="local" />
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            {t('wmSubtitle')}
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
              disabled={exporting}
              className="pt-btn-primary"
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {exporting ? t('processing') : t('wmExport')}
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
          <div className="flex flex-col rounded-2xl bg-[var(--block)] p-4 lg:col-span-7">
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

          {/* Right: Watermark controls */}
          <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 lg:col-span-5 space-y-4">
            {/* Preset quick-apply bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('wmPresetBar')}
                </label>
                <button
                  type="button"
                  onClick={() =>
                    onSaveAsPreset({
                      scope: 'personal',
                      name:
                        cfg.kind === 'text'
                          ? cfg.textContent.slice(0, 20)
                          : 'Image Stamp',
                      ...cfg,
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  {t('wmSaveAsPreset')}
                </button>
              </div>
              <AppSelect
                value={selectedPresetId}
                onValueChange={(id) => {
                  const found = presets.find((p) => p.id === id)
                  if (found) {
                    applyPreset(found)
                    notify.info(t('presetsApplied', { name: found.name }))
                  }
                }}
                placeholder={t('wmSelectPreset')}
                options={presets.map((p) => ({
                  value: p.id,
                  label: `${p.name} (${p.scope === 'team' ? t('presetsTabTeam') : t('presetsTabPersonal')})`,
                }))}
              />
            </div>

            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              {(['text', 'image'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setCfg((prev) => ({ ...prev, kind: k }))}
                  className={cn(
                    'h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors',
                    cfg.kind === k
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]',
                  )}
                  style={
                    cfg.kind === k
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {k === 'text' ? t('wmKindText') : t('wmKindImage')}
                </button>
              ))}
            </div>

            {cfg.kind === 'text' ? (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('wmTextLabel')}
                  </label>
                  <input
                    type="text"
                    value={cfg.textContent}
                    onChange={(e) =>
                      setCfg((prev) => ({
                        ...prev,
                        textContent: e.target.value,
                      }))
                    }
                    placeholder={t('wmTextPlaceholder')}
                    className="pt-input"
                    maxLength={120}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                      <span>{t('wmFontSize')}</span>
                      <span className="tabular-nums">{cfg.fontSize} px</span>
                    </label>
                    <input
                      type="range"
                      min={12}
                      max={96}
                      value={cfg.fontSize}
                      onChange={(e) =>
                        setCfg((prev) => ({
                          ...prev,
                          fontSize: Number(e.target.value),
                        }))
                      }
                      className="pt-range w-full"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                      {t('wmColor')}
                    </label>
                    <div className="flex items-center gap-2 pt-1">
                      {COLOR_SWATCHES.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() =>
                            setCfg((prev) => ({ ...prev, color: c }))
                          }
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
              </>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('wmImageLabel')}
                  </label>
                  <label className="pt-btn-secondary w-full cursor-pointer justify-center">
                    <Upload className="h-4 w-4" />
                    {cfg.imageDataUrl ? t('wmImageLoaded') : t('wmUploadImage')}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleImagePick(e.target.files?.[0])}
                    />
                  </label>
                </div>
                <div>
                  <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                    <span>{t('wmImageScale')}</span>
                    <span className="tabular-nums">
                      {Math.round(cfg.scale * 100)}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min={8}
                    max={70}
                    value={Math.round(cfg.scale * 100)}
                    onChange={(e) =>
                      setCfg((prev) => ({
                        ...prev,
                        scale: Number(e.target.value) / 100,
                      }))
                    }
                    className="pt-range w-full"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('wmLayout')}
              </label>
              <AppSelect
                value={cfg.layout}
                onValueChange={(v) =>
                  setCfg((prev) => ({ ...prev, layout: v as WatermarkLayout }))
                }
                options={layoutOptions}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                  <span>{t('wmOpacity')}</span>
                  <span className="tabular-nums">
                    {Math.round(cfg.opacity * 100)}%
                  </span>
                </label>
                <input
                  type="range"
                  min={5}
                  max={100}
                  value={Math.round(cfg.opacity * 100)}
                  onChange={(e) =>
                    setCfg((prev) => ({
                      ...prev,
                      opacity: Number(e.target.value) / 100,
                    }))
                  }
                  className="pt-range w-full"
                />
              </div>
              <div>
                <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                  <span>{t('wmRotation')}</span>
                  <span className="tabular-nums">{cfg.rotation}°</span>
                </label>
                <input
                  type="range"
                  min={-90}
                  max={90}
                  value={cfg.rotation}
                  onChange={(e) =>
                    setCfg((prev) => ({
                      ...prev,
                      rotation: Number(e.target.value),
                    }))
                  }
                  className="pt-range w-full"
                />
              </div>
            </div>

            {cfg.layout === 'tile' && (
              <div>
                <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                  <span>{t('wmTileGap')}</span>
                  <span className="tabular-nums">{cfg.tileGap} pt</span>
                </label>
                <input
                  type="range"
                  min={80}
                  max={340}
                  step={10}
                  value={cfg.tileGap}
                  onChange={(e) =>
                    setCfg((prev) => ({
                      ...prev,
                      tileGap: Number(e.target.value),
                    }))
                  }
                  className="pt-range w-full"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
