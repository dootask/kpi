import { useEffect, useRef, useState } from 'react'
import {
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  Loader2,
  Move,
  PenTool,
  Trash2,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Checkbox } from '@/components/Checkbox'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import type { LocalOpPayload } from './OrganizeTool'
import { api, type SignaturePreset } from '@/lib/api'
import { confirmAction, notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import {
  applySignatureLocal,
  removeWhiteBackground,
} from '@/lib/pdf-advanced'
import { getPdfPageCount, renderPdfPageToCanvas } from '@/lib/pdf-local'
import {
  cn,
  downloadBlob,
  formatBytes,
  parsePageRanges,
  stripPdfExt,
} from '@/lib/utils'

const INK_COLORS = [
  { label: 'Black', value: '#111827' },
  { label: 'Blue', value: '#1D4ED8' },
  { label: 'Red', value: '#DC2626' },
]

const LOCAL_SIG_STORAGE_KEY = 'pdf_tools_local_signatures_v1'

type ApplyScope = 'current' | 'last' | 'all' | 'custom'

function trimTransparentCanvas(src: HTMLCanvasElement): string | null {
  const ctx = src.getContext('2d')
  if (!ctx) return null
  const { width, height } = src
  const data = ctx.getImageData(0, 0, width, height).data
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3]
      if (alpha > 8) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < minX || maxY < minY) return null

  const pad = 12
  const sx = Math.max(0, minX - pad)
  const sy = Math.max(0, minY - pad)
  const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2)
  const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2)

  const out = document.createElement('canvas')
  out.width = sw
  out.height = sh
  const octx = out.getContext('2d')!
  octx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh)
  return out.toDataURL('image/png')
}

export function SignStampTool({
  hostConnected,
  onRecordLocal,
}: {
  hostConnected: boolean
  onRecordLocal: (op: LocalOpPayload) => void
}) {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null)
  const [pageCount, setPageCount] = useState(0)
  const [previewPage, setPreviewPage] = useState(1)
  const [previewUrl, setPreviewUrl] = useState('')
  const [exporting, setExporting] = useState(false)

  // Signature creation state
  const [sigMode, setSigMode] = useState<'draw' | 'image'>('draw')
  const [inkColor, setInkColor] = useState('#111827')
  const [strokeWidth, setStrokeWidth] = useState(4)
  const [removeBg, setRemoveBg] = useState(false)
  const [rawUploadedUrl, setRawUploadedUrl] = useState('')
  const [activeSigUrl, setActiveSigUrl] = useState('')
  const [sigName, setSigName] = useState('')
  const [savingSig, setSavingSig] = useState(false)
  const [savedSigs, setSavedSigs] = useState<SignaturePreset[]>([])

  // Placement state (normalized 0..1 relative to page)
  const [xRatio, setXRatio] = useState(0.58)
  const [yRatio, setYRatio] = useState(0.76)
  const [widthRatio, setWidthRatio] = useState(0.26)
  const [scope, setScope] = useState<ApplyScope>('current')
  const [customRange, setCustomRange] = useState('1')

  // Drawing canvas refs
  const padRef = useRef<HTMLCanvasElement | null>(null)
  const drawingRef = useRef(false)
  const lastPtRef = useRef<{ x: number; y: number } | null>(null)

  // Preview overlay drag/resize refs
  const stageRef = useRef<HTMLDivElement | null>(null)
  const dragOpRef = useRef<{
    type: 'move' | 'resize'
    startClientX: number
    startClientY: number
    startXRatio: number
    startYRatio: number
    startWidthRatio: number
  } | null>(null)

  // Load saved signatures (backend when in host, localStorage fallback when standalone)
  useEffect(() => {
    if (hostConnected) {
      api
        .listSignatures()
        .then((res) => setSavedSigs(res.items))
        .catch(() => {})
      return
    }
    try {
      const raw = localStorage.getItem(LOCAL_SIG_STORAGE_KEY)
      if (raw) setSavedSigs(JSON.parse(raw) as SignaturePreset[])
    } catch {}
  }, [hostConnected])

  const persistLocalSigs = (list: SignaturePreset[]) => {
    try {
      localStorage.setItem(LOCAL_SIG_STORAGE_KEY, JSON.stringify(list))
    } catch {}
  }

  // Render preview page image whenever file or previewPage changes
  useEffect(() => {
    if (!pdfBytes) {
      setPreviewUrl('')
      return
    }
    let cancelled = false
    renderPdfPageToCanvas(pdfBytes, previewPage, 620)
      .then(({ canvas }) => {
        if (cancelled) return
        setPreviewUrl(canvas.toDataURL('image/jpeg', 0.9))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [pdfBytes, previewPage])

  // Re-process uploaded stamp when removeWhiteBackground toggles
  useEffect(() => {
    if (!rawUploadedUrl) return
    let cancelled = false
    if (!removeBg) {
      setActiveSigUrl(rawUploadedUrl)
      return
    }
    removeWhiteBackground(rawUploadedUrl)
      .then((cleaned) => {
        if (!cancelled) setActiveSigUrl(cleaned)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [rawUploadedUrl, removeBg])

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
      setCustomRange(count > 1 ? `1-${count}` : '1')
    } catch {
      notify.error(t('errInvalidPdf'))
    }
  }

  // Pad pointer handlers
  const getPadPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = padRef.current!
    const rect = c.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * c.width,
      y: ((e.clientY - rect.top) / rect.height) * c.height,
    }
  }

  const handlePadDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = padRef.current
    if (!c) return
    c.setPointerCapture(e.pointerId)
    drawingRef.current = true
    const pt = getPadPos(e)
    lastPtRef.current = pt
    const ctx = c.getContext('2d')!
    ctx.fillStyle = inkColor
    ctx.beginPath()
    ctx.arc(pt.x, pt.y, strokeWidth, 0, Math.PI * 2)
    ctx.fill()
  }

  const handlePadMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !padRef.current || !lastPtRef.current) return
    const ctx = padRef.current.getContext('2d')!
    const pt = getPadPos(e)
    ctx.strokeStyle = inkColor
    ctx.lineWidth = strokeWidth * 2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
    lastPtRef.current = pt
  }

  const handlePadUp = () => {
    if (!drawingRef.current) return
    drawingRef.current = false
    lastPtRef.current = null
    if (padRef.current) {
      const trimmed = trimTransparentCanvas(padRef.current)
      if (trimmed) setActiveSigUrl(trimmed)
    }
  }

  const clearPad = () => {
    const c = padRef.current
    if (!c) return
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    if (sigMode === 'draw') setActiveSigUrl('')
  }

  const handleStampFile = (imgFile: File | undefined) => {
    if (!imgFile) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawUploadedUrl(reader.result)
        setActiveSigUrl(reader.result)
      }
    }
    reader.readAsDataURL(imgFile)
  }

  const handleSaveSignature = async () => {
    let imgUrl = activeSigUrl
    if (sigMode === 'draw' && padRef.current) {
      const trimmed = trimTransparentCanvas(padRef.current)
      if (trimmed) {
        imgUrl = trimmed
        setActiveSigUrl(trimmed)
      }
    }
    if (!imgUrl) {
      notify.error(t('signNeedImage'))
      return
    }
    const name =
      sigName.trim() ||
      (sigMode === 'draw'
        ? `${t('signDrawTab')} ${savedSigs.length + 1}`
        : `${t('signImageTab')} ${savedSigs.length + 1}`)

    setSavingSig(true)
    try {
      if (hostConnected) {
        const created = await api.createSignature({
          name,
          kind: sigMode,
          imageDataUrl: imgUrl,
        })
        setSavedSigs((prev) => [created, ...prev])
      } else {
        const localItem: SignaturePreset = {
          id: `local-${Date.now()}`,
          userId: 0,
          name,
          kind: sigMode,
          imageDataUrl: imgUrl,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
        const next = [localItem, ...savedSigs].slice(0, 20)
        setSavedSigs(next)
        persistLocalSigs(next)
      }
      setSigName('')
      notify.success(t('signSavedOk'))
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    } finally {
      setSavingSig(false)
    }
  }

  const handleDeleteSavedSig = async (sig: SignaturePreset) => {
    const ok = await confirmAction({
      title: t('signDeleteConfirmTitle'),
      message: t('signDeleteConfirmMsg', { name: sig.name }),
      danger: true,
      confirmText: t('delete'),
      cancelText: t('cancel'),
    })
    if (!ok) return
    try {
      if (hostConnected && !sig.id.startsWith('local-')) {
        await api.deleteSignature(sig.id)
      }
      const next = savedSigs.filter((s) => s.id !== sig.id)
      setSavedSigs(next)
      if (!hostConnected) persistLocalSigs(next)
      notify.success(t('signDeletedOk'))
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    }
  }

  // Stage drag & resize pointer handlers
  const startStageDrag = (
    e: React.PointerEvent,
    type: 'move' | 'resize',
  ) => {
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    dragOpRef.current = {
      type,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startXRatio: xRatio,
      startYRatio: yRatio,
      startWidthRatio: widthRatio,
    }
  }

  const handleStageMove = (e: React.PointerEvent) => {
    const op = dragOpRef.current
    const stage = stageRef.current
    if (!op || !stage) return
    const rect = stage.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    const dxRatio = (e.clientX - op.startClientX) / rect.width
    const dyRatio = (e.clientY - op.startClientY) / rect.height

    if (op.type === 'move') {
      setXRatio(Math.max(0, Math.min(1 - widthRatio, op.startXRatio + dxRatio)))
      setYRatio(Math.max(0, Math.min(0.92, op.startYRatio + dyRatio)))
    } else {
      const nextW = Math.max(0.08, Math.min(0.85, op.startWidthRatio + dxRatio))
      setWidthRatio(nextW)
      setXRatio((prev) => Math.min(prev, 1 - nextW))
    }
  }

  const endStageDrag = () => {
    dragOpRef.current = null
  }

  const handleExport = async () => {
    if (!pdfBytes || !file) return
    if (!activeSigUrl) {
      notify.error(t('signNeedImage'))
      return
    }
    let targetPages: number[] = []
    if (scope === 'current') {
      targetPages = [previewPage]
    } else if (scope === 'last') {
      targetPages = [pageCount]
    } else if (scope === 'all') {
      targetPages = Array.from({ length: pageCount }, (_, i) => i + 1)
    } else {
      const parsed = parsePageRanges(customRange, pageCount)
      if (parsed.error || parsed.pages.length === 0) {
        notify.error(
          parsed.error === 'out_of_range'
            ? t('msPageRangeErrBounds', { n: pageCount })
            : t('msPageRangeErrSyntax'),
        )
        return
      }
      targetPages = Array.from(new Set(parsed.pages))
    }

    setExporting(true)
    const start = performance.now()
    try {
      const { bytes, pageCount: outPages, signedCount } =
        await applySignatureLocal(pdfBytes, {
          imageDataUrl: activeSigUrl,
          xRatio,
          yRatio,
          widthRatio,
          targetPages,
        })
      const durationMs = Math.round(performance.now() - start)
      downloadBlob(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        `${stripPdfExt(file.name)}_signed.pdf`,
      )
      notify.success(t('signSuccess', { n: signedCount }))
      onRecordLocal({
        operation: 'sign',
        fileName: file.name,
        fileSize: file.size,
        outputSize: bytes.byteLength,
        pageCount: outPages,
        durationMs,
        status: 'success',
        summary: `${signedCount}/${outPages} pages`,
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
              {t('signTitle')}
            </h2>
            <PrivacyBadge mode="local" />
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            {t('signSubtitle')}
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
              disabled={exporting || !activeSigUrl}
              className="pt-btn-primary"
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {exporting ? t('processing') : t('signExport')}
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
          onFiles={loadPdf}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Interactive PDF placement preview */}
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

            <p className="mt-2.5 flex items-center gap-1.5 text-xs text-[var(--text-3)]">
              <Move className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
              {t('signDragHint')}
            </p>

            <div className="mt-3 flex flex-1 items-center justify-center rounded-xl bg-[var(--block-2)] p-3 md:p-4">
              {previewUrl && (
                <div
                  ref={stageRef}
                  onPointerMove={handleStageMove}
                  onPointerUp={endStageDrag}
                  onPointerCancel={endStageDrag}
                  className="relative inline-block max-w-full overflow-hidden rounded-lg bg-white shadow-sm select-none"
                >
                  <img
                    src={previewUrl}
                    alt="PDF Preview"
                    className="block max-h-[540px] w-auto max-w-full select-none"
                    draggable={false}
                  />
                  {activeSigUrl && (
                    <div
                      onPointerDown={(e) => startStageDrag(e, 'move')}
                      className="absolute cursor-move touch-none rounded-md border-2 border-dashed border-[var(--brand)] bg-[var(--primary-soft)]/35 p-0.5"
                      style={{
                        left: `${xRatio * 100}%`,
                        top: `${yRatio * 100}%`,
                        width: `${widthRatio * 100}%`,
                      }}
                    >
                      <img
                        src={activeSigUrl}
                        alt="Active Signature"
                        className="pointer-events-none block h-auto w-full select-none"
                        draggable={false}
                      />
                      <div
                        onPointerDown={(e) => startStageDrag(e, 'resize')}
                        className="absolute -right-2 -bottom-2 h-4 w-4 cursor-nwse-resize touch-none rounded-full border-2 border-white bg-[var(--brand)] shadow"
                        title="Resize"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right: Signature pad, stamp uploader, saved signatures & placement controls */}
          <div className="space-y-4 rounded-2xl bg-[var(--block)] p-4 md:p-5 lg:col-span-5">
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              {(
                [
                  { key: 'draw', label: t('signDrawTab') },
                  { key: 'image', label: t('signImageTab') },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSigMode(item.key)}
                  className={cn(
                    'h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors',
                    sigMode === item.key
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]',
                  )}
                  style={
                    sigMode === item.key
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {item.label}
                </button>
              ))}
            </div>

            {sigMode === 'draw' ? (
              <div className="space-y-3">
                <div className="overflow-hidden rounded-xl bg-white ring-1 ring-[var(--separator)]">
                  <canvas
                    ref={padRef}
                    width={640}
                    height={220}
                    onPointerDown={handlePadDown}
                    onPointerMove={handlePadMove}
                    onPointerUp={handlePadUp}
                    onPointerCancel={handlePadUp}
                    className="block h-36 w-full cursor-crosshair touch-none"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[var(--text-3)]">
                      {t('signInkColor')}
                    </span>
                    {INK_COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => setInkColor(c.value)}
                        className={cn(
                          'h-5 w-5 rounded-full transition-transform',
                          inkColor === c.value &&
                            'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)]',
                        )}
                        style={{ backgroundColor: c.value }}
                        aria-label={c.label}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[var(--text-3)]">
                      {t('signStrokeWidth')}
                    </span>
                    <input
                      type="range"
                      min={2}
                      max={8}
                      value={strokeWidth}
                      onChange={(e) => setStrokeWidth(Number(e.target.value))}
                      className="pt-range w-20"
                    />
                    <button
                      type="button"
                      onClick={clearPad}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] hover:text-[var(--text)]"
                    >
                      <Eraser className="h-3.5 w-3.5" />
                      {t('signClearPad')}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="pt-btn-secondary w-full cursor-pointer justify-center">
                  <Upload className="h-4 w-4" />
                  {t('signUploadStamp')}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleStampFile(e.target.files?.[0])}
                  />
                </label>
                <Checkbox
                  checked={removeBg}
                  onChange={setRemoveBg}
                  label={t('signRemoveWhiteBg')}
                />
                {activeSigUrl && (
                  <div className="flex items-center justify-center rounded-xl bg-[var(--block-2)] p-3">
                    <img
                      src={activeSigUrl}
                      alt="Stamp preview"
                      className="max-h-20 max-w-full object-contain"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Save as personal signature preset */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={sigName}
                onChange={(e) => setSigName(e.target.value)}
                placeholder={t('signPresetNamePlaceholder')}
                className="pt-input flex-1"
                maxLength={60}
              />
              <button
                type="button"
                onClick={handleSaveSignature}
                disabled={savingSig || !activeSigUrl}
                className="pt-btn-secondary shrink-0"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                {t('signSavePreset')}
              </button>
            </div>

            {/* Saved signatures shelf */}
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--text-2)]">
                {t('signSavedList')}
              </p>
              {savedSigs.length === 0 ? (
                <p className="text-xs text-[var(--text-3)]">
                  {t('signNoSaved')}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {savedSigs.map((sig) => (
                    <div
                      key={sig.id}
                      className={cn(
                        'group flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-2 transition-all',
                        activeSigUrl === sig.imageDataUrl &&
                          'ring-1 ring-inset ring-[var(--brand)] bg-[var(--primary-soft)]',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveSigUrl(sig.imageDataUrl)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <div className="flex h-8 w-12 shrink-0 items-center justify-center rounded-md bg-white p-0.5">
                          <img
                            src={sig.imageDataUrl}
                            alt={sig.name}
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                        <span className="truncate text-xs font-medium text-[var(--text)]">
                          {sig.name}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedSig(sig)}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        aria-label={t('delete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Placement & scope controls */}
            <div className="space-y-3 border-t border-[var(--separator)] pt-3">
              <div>
                <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                  <span className="inline-flex items-center gap-1">
                    <PenTool className="h-3.5 w-3.5" />
                    {t('signSizeLabel')}
                  </span>
                  <span className="tabular-nums">
                    {Math.round(widthRatio * 100)}%
                  </span>
                </label>
                <input
                  type="range"
                  min={8}
                  max={70}
                  value={Math.round(widthRatio * 100)}
                  onChange={(e) => {
                    const nextW = Number(e.target.value) / 100
                    setWidthRatio(nextW)
                    setXRatio((prev) => Math.min(prev, 1 - nextW))
                  }}
                  className="pt-range w-full"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('signApplyScope')}
                </label>
                <AppSelect
                  value={scope}
                  onValueChange={(v) => setScope(v as ApplyScope)}
                  options={[
                    { value: 'current', label: t('signScopeCurrent') },
                    { value: 'last', label: t('signScopeLast') },
                    { value: 'all', label: t('signScopeAll') },
                    { value: 'custom', label: t('signScopeCustom') },
                  ]}
                />
              </div>

              {scope === 'custom' && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('msPageRangeLabel')}
                  </label>
                  <input
                    type="text"
                    value={customRange}
                    onChange={(e) => setCustomRange(e.target.value)}
                    placeholder={t('msPageRangePlaceholder')}
                    className="pt-input"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
