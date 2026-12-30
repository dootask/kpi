import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileImage,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import { BatchTool } from './BatchTool'
import type { LocalOpPayload } from './OrganizeTool'
import type { WatermarkPreset } from '@/lib/api'
import { notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import {
  type ConvertedPageImage,
  convertImagesToPdfLocal,
  convertPdfToImagesLocal,
  getPdfPageCount,
} from '@/lib/pdf-local'
import {
  cn,
  downloadBlob,
  formatBytes,
  parsePageRanges,
  stripPdfExt,
} from '@/lib/utils'

interface ImageItem {
  id: string
  file: File
  previewUrl: string
}

export function ConvertTool({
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
  const [subMode, setSubMode] = useState<'pdf2img' | 'img2pdf' | 'batch'>('pdf2img')

  // PDF -> Images state
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null)
  const [pdfPages, setPdfPages] = useState(0)
  const [imgFormat, setImgFormat] = useState<'png' | 'jpeg'>('png')
  const [scale, setScale] = useState<'1' | '2' | '3'>('2')
  const [quality, setQuality] = useState(90)
  const [pageRange, setPageRange] = useState('')
  const [converting, setConverting] = useState(false)
  const [renderedImages, setRenderedImages] = useState<ConvertedPageImage[]>([])

  // Images -> PDF state
  const [imgItems, setImgItems] = useState<ImageItem[]>([])
  const [pageSize, setPageSize] = useState<'fit' | 'a4-portrait' | 'a4-landscape'>(
    'a4-portrait',
  )
  const [margin, setMargin] = useState<'none' | 'normal' | 'wide'>('normal')
  const [buildingPdf, setBuildingPdf] = useState(false)

  const loadPdf = async (files: File[]) => {
    const f = files[0]
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
      notify.error(t('errInvalidPdf'))
      return
    }
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      const cnt = await getPdfPageCount(bytes)
      setPdfFile(f)
      setPdfBytes(bytes)
      setPdfPages(cnt)
      setRenderedImages([])
      setPageRange('')
    } catch {
      notify.error(t('errInvalidPdf'))
    }
  }

  const handleConvertToImages = async () => {
    if (!pdfBytes || !pdfFile) return
    let pages: number[] | undefined
    if (pageRange.trim()) {
      const parsed = parsePageRanges(pageRange, pdfPages)
      if (parsed.error) {
        notify.error(
          parsed.error === 'out_of_range'
            ? t('msPageRangeErrBounds', { n: pdfPages })
            : t('msPageRangeErrSyntax'),
        )
        return
      }
      pages = parsed.pages
    }
    setConverting(true)
    const start = performance.now()
    try {
      const out = await convertPdfToImagesLocal(pdfBytes, {
        format: imgFormat,
        scale: Number(scale),
        quality: quality / 100,
        pageNumbers: pages,
      })
      const durationMs = Math.round(performance.now() - start)
      setRenderedImages(out)
      notify.success(t('cvSuccessImg', { n: out.length }))
      const totalOut = out.reduce((acc, it) => acc + it.blob.size, 0)
      onRecordLocal({
        operation: 'pdf_to_img',
        fileName: pdfFile.name,
        fileSize: pdfFile.size,
        outputSize: totalOut,
        pageCount: out.length,
        durationMs,
        status: 'success',
        summary: `${imgFormat.toUpperCase()} ${scale}x`,
      })
    } catch {
      notify.error(t('errGeneric'))
    } finally {
      setConverting(false)
    }
  }

  const downloadAllImages = async () => {
    if (!pdfFile) return
    const base = stripPdfExt(pdfFile.name)
    const ext = imgFormat === 'jpeg' ? 'jpg' : 'png'
    for (const img of renderedImages) {
      downloadBlob(img.blob, `${base}_p${img.pageNumber}.${ext}`)
      await new Promise((r) => window.setTimeout(r, 120))
    }
  }

  const addImages = (files: File[]) => {
    const valid = files.filter((f) =>
      ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(
        f.type.toLowerCase(),
      ),
    )
    if (valid.length === 0) return
    const next = valid.map((f) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file: f,
      previewUrl: URL.createObjectURL(f),
    }))
    setImgItems((prev) => [...prev, ...next])
  }

  const moveImage = (idx: number, dir: -1 | 1) => {
    const target = idx + dir
    if (target < 0 || target >= imgItems.length) return
    setImgItems((prev) => {
      const copy = [...prev]
      const [m] = copy.splice(idx, 1)
      copy.splice(target, 0, m)
      return copy
    })
  }

  const handleBuildPdf = async () => {
    if (imgItems.length === 0) return
    setBuildingPdf(true)
    const start = performance.now()
    try {
      const { bytes, pageCount } = await convertImagesToPdfLocal(
        imgItems.map((it) => it.file),
        { pageSize, margin },
      )
      const durationMs = Math.round(performance.now() - start)
      downloadBlob(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        `images_${pageCount}p.pdf`,
      )
      notify.success(t('cvSuccessPdf', { n: pageCount }))
      onRecordLocal({
        operation: 'img_to_pdf',
        fileName: `${imgItems[0].file.name}${imgItems.length > 1 ? ` (+${imgItems.length - 1})` : ''}`,
        fileSize: imgItems.reduce((a, b) => a + b.file.size, 0),
        outputSize: bytes.byteLength,
        pageCount,
        durationMs,
        status: 'success',
        summary: pageSize,
      })
    } catch {
      notify.error(t('errGeneric'))
    } finally {
      setBuildingPdf(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="pt-no-scrollbar inline-flex max-w-full overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
            {(
              [
                { key: 'pdf2img', label: t('cvPdfToImgTab') },
                { key: 'img2pdf', label: t('cvImgToPdfTab') },
                { key: 'batch', label: t('cvBatchTab') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSubMode(tab.key)}
                className={cn(
                  'h-[28px] shrink-0 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-colors',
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
          {subMode !== 'batch' && <PrivacyBadge mode="local" />}
        </div>
      </div>

      {subMode === 'batch' ? (
        <BatchTool
          presets={presets}
          hostConnected={hostConnected}
          maxUploadMB={maxUploadMB}
          onRecordLocal={onRecordLocal}
          onServerCompleted={onServerCompleted}
        />
      ) : subMode === 'pdf2img' ? (
        !pdfFile ? (
          <DropZone
            accept="application/pdf,.pdf"
            title={t('dropSinglePdf')}
            hint={t('cvPdfToImgSubtitle')}
            buttonLabel={t('chooseFile')}
            onFiles={loadPdf}
          />
        ) : (
          <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--separator)] pb-3.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[var(--text)]">
                  {pdfFile.name}
                </p>
                <p className="text-xs text-[var(--text-3)] tabular-nums">
                  {t('pagesCount', { n: pdfPages })} ·{' '}
                  {formatBytes(pdfFile.size)}
                </p>
              </div>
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
                  onClick={handleConvertToImages}
                  disabled={converting}
                  className="pt-btn-primary"
                >
                  {converting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileImage className="h-4 w-4" />
                  )}
                  {converting ? t('processing') : t('cvStartConvert')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('cvFormat')}
                </label>
                <AppSelect
                  value={imgFormat}
                  onValueChange={(v) => setImgFormat(v as 'png' | 'jpeg')}
                  options={[
                    { value: 'png', label: 'PNG (Lossless)' },
                    { value: 'jpeg', label: 'JPEG (Compact)' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('cvScale')}
                </label>
                <AppSelect
                  value={scale}
                  onValueChange={(v) => setScale(v as '1' | '2' | '3')}
                  options={[
                    { value: '1', label: t('cvScale1') },
                    { value: '2', label: t('cvScale2') },
                    { value: '3', label: t('cvScale3') },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('cvPagesOptional')}
                </label>
                <input
                  type="text"
                  value={pageRange}
                  onChange={(e) => setPageRange(e.target.value)}
                  placeholder="1-3, 5"
                  className="pt-input"
                />
              </div>
              {imgFormat === 'jpeg' && (
                <div>
                  <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                    <span>{t('cvQuality')}</span>
                    <span className="tabular-nums">{quality}%</span>
                  </label>
                  <input
                    type="range"
                    min={50}
                    max={100}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="pt-range mt-2 w-full"
                  />
                </div>
              )}
            </div>

            {renderedImages.length > 0 && (
              <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-2)] tabular-nums">
                    {t('cvSuccessImg', { n: renderedImages.length })}
                  </span>
                  <button
                    type="button"
                    onClick={downloadAllImages}
                    className="pt-btn-secondary h-8 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t('cvDownloadAll', { n: renderedImages.length })}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {renderedImages.map((img) => (
                    <div
                      key={img.pageNumber}
                      className="flex flex-col rounded-xl bg-[var(--block-2)] p-2.5"
                    >
                      <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg bg-white p-1">
                        <img
                          src={img.dataUrl}
                          alt={`Page ${img.pageNumber}`}
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-1 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--text)] tabular-nums">
                            {t('pageLabel', { n: img.pageNumber })}
                          </p>
                          <p className="text-[11px] text-[var(--text-3)] tabular-nums">
                            {img.width}×{img.height}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            downloadBlob(
                              img.blob,
                              `${stripPdfExt(pdfFile.name)}_p${img.pageNumber}.${imgFormat === 'jpeg' ? 'jpg' : 'png'}`,
                            )
                          }
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                          aria-label={t('download')}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      ) : imgItems.length === 0 ? (
        <DropZone
          accept="image/png,image/jpeg,image/webp"
          multiple
          title={t('dropImages')}
          hint={t('cvImgToPdfSubtitle')}
          buttonLabel={t('chooseFile')}
          onFiles={addImages}
        />
      ) : (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--separator)] pb-3.5">
            <span className="text-xs font-medium text-[var(--text)] tabular-nums">
              {t('filesCount', { n: imgItems.length })}
            </span>
            <div className="flex items-center gap-2">
              <label className="pt-btn-secondary cursor-pointer">
                <Plus className="h-3.5 w-3.5" />
                {t('addMoreFiles')}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) addImages(Array.from(e.target.files))
                    e.target.value = ''
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  imgItems.forEach((it) => URL.revokeObjectURL(it.previewUrl))
                  setImgItems([])
                }}
                className="pt-btn-secondary"
              >
                {t('clear')}
              </button>
              <button
                type="button"
                onClick={handleBuildPdf}
                disabled={buildingPdf}
                className="pt-btn-primary"
              >
                {buildingPdf ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                {buildingPdf ? t('processing') : t('cvBuildPdf')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 max-w-xl">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('cvPageSize')}
              </label>
              <AppSelect
                value={pageSize}
                onValueChange={(v) =>
                  setPageSize(v as 'fit' | 'a4-portrait' | 'a4-landscape')
                }
                options={[
                  { value: 'a4-portrait', label: t('cvSizeA4P') },
                  { value: 'a4-landscape', label: t('cvSizeA4L') },
                  { value: 'fit', label: t('cvSizeFit') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('cvMargin')}
              </label>
              <AppSelect
                value={margin}
                onValueChange={(v) =>
                  setMargin(v as 'none' | 'normal' | 'wide')
                }
                options={[
                  { value: 'none', label: t('cvMarginNone') },
                  { value: 'normal', label: t('cvMarginNormal') },
                  { value: 'wide', label: t('cvMarginWide') },
                ]}
              />
            </div>
          </div>

          <div className="divide-y divide-[var(--separator)]">
            {imgItems.map((it, idx) => (
              <div
                key={it.id}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-xs font-semibold text-[var(--text-2)] tabular-nums">
                    {idx + 1}
                  </span>
                  <img
                    src={it.previewUrl}
                    alt={it.file.name}
                    className="h-10 w-10 shrink-0 rounded-lg bg-[var(--block-2)] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--text)]">
                      {it.file.name}
                    </p>
                    <p className="text-xs text-[var(--text-3)] tabular-nums">
                      {formatBytes(it.file.size)}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveImage(idx, -1)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] disabled:opacity-30"
                    aria-label={t('msMoveUp')}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === imgItems.length - 1}
                    onClick={() => moveImage(idx, 1)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] disabled:opacity-30"
                    aria-label={t('msMoveDown')}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(it.previewUrl)
                      setImgItems((prev) => prev.filter((x) => x.id !== it.id))
                    }}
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
      )}
    </div>
  )
}
