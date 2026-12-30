import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Hand,
  Layers,
  MapPin,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { formatTimecode, normalizeRotation, viewportToCanonical } from '@/lib/coords'
import { useI18n } from '@/lib/i18n'
import type { Annotation, Point, Version } from '@/lib/types'

export type DrawTool = 'select' | 'point' | 'rect' | 'arrow' | 'freehand'
export type CompareMode = 'single' | 'side' | 'overlay'

export interface DraftShape {
  shape_type: 'point' | 'rect' | 'arrow' | 'freehand'
  page_num: number
  x: number
  y: number
  w: number
  h: number
  points: Point[]
  pdf_rotation: number
  pdf_crop_box: number[]
  time_start_ms: number | null
  time_end_ms: number | null
}

export interface ProofCanvasProps {
  version: Version
  compareVersion?: Version | null
  compareMode: CompareMode
  onCompareModeChange?: (mode: CompareMode) => void
  annotations: Annotation[]
  selectedAnnotationId: string | null
  onSelectAnnotation: (ann: Annotation) => void
  activeTool: DrawTool
  onToolChange: (tool: DrawTool) => void
  canAnnotate: boolean
  onDraftShape: (shape: DraftShape) => void
  watermarkEnabled?: boolean
  watermarkText?: string
  pageNum: number
  onPageChange: (page: number) => void
  videoTimeMS: number
  onVideoTimeChange: (ms: number) => void
  rangeStartMS: number | null
  rangeEndMS: number | null
  onRangeChange: (start: number | null, end: number | null) => void
}

interface PdfRenderInfo {
  pageCount: number
  rotation: number
  cropBox: number[]
  width: number
  height: number
}

/** Lazy-loaded PDF page renderer using pdfjs-dist with scripting disabled. */
function PdfPageCanvas({
  url,
  pageNum,
  zoom,
  onPageInfo,
  renderingLabel,
  unavailableLabel,
}: {
  url: string
  pageNum: number
  zoom: number
  onPageInfo?: (info: PdfRenderInfo) => void
  renderingLabel: string
  unavailableLabel: string
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    let renderTask: { cancel?: () => void } | null = null

    async function render() {
      setLoading(true)
      setError(null)
      try {
        const [pdfjs, workerMod] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        ])
        if (cancelled) return
        pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default

        const loadingTask = pdfjs.getDocument({
          url,
          isOffscreenCanvasSupported: false,
          withCredentials: false,
        })
        const pdfDoc = await loadingTask.promise
        if (cancelled) {
          await pdfDoc.destroy()
          return
        }
        const safePage = Math.max(1, Math.min(pageNum, pdfDoc.numPages))
        const page = await pdfDoc.getPage(safePage)
        if (cancelled) {
          await pdfDoc.destroy()
          return
        }

        const rot = normalizeRotation(page.rotate ?? 0)
        const baseVp = page.getViewport({ scale: 1, rotation: rot })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const displayScale = Math.max(0.5, zoom)
        const vp = page.getViewport({ scale: displayScale * dpr, rotation: rot })

        const canvas = canvasRef.current
        if (canvas) {
          canvas.width = Math.round(vp.width)
          canvas.height = Math.round(vp.height)
          canvas.style.width = `${Math.round(baseVp.width * displayScale)}px`
          canvas.style.height = `${Math.round(baseVp.height * displayScale)}px`
          const ctx = canvas.getContext('2d')
          if (ctx) {
            renderTask = page.render({ canvasContext: ctx, viewport: vp, canvas })
            await (renderTask as unknown as { promise: Promise<void> }).promise
          }
        }

        const rawView = Array.isArray(page.view) && page.view.length === 4 ? page.view : [0, 0, baseVp.width, baseVp.height]
        onPageInfo?.({
          pageCount: pdfDoc.numPages,
          rotation: rot,
          cropBox: rawView.map(Number),
          width: baseVp.width,
          height: baseVp.height,
        })
        setLoading(false)
        await pdfDoc.destroy()
      } catch (err) {
        if (!cancelled) {
          setLoading(false)
          setError(err instanceof Error ? err.message : 'PDF render failed')
        }
      }
    }

    void render()
    return () => {
      cancelled = true
      renderTask?.cancel?.()
    }
  }, [url, pageNum, zoom])

  if (error) {
    return (
      <div className="flex h-64 w-96 flex-col items-center justify-center rounded-xl bg-[var(--block-2)] p-6 text-center text-xs text-[var(--danger-text)]">
        <p className="font-medium">{unavailableLabel}</p>
        <p className="mt-1 text-[var(--text-3)]">{error}</p>
      </div>
    )
  }

  return (
    <div className="relative inline-block">
      <canvas
        ref={canvasRef}
        className="block rounded-lg bg-white shadow-sm"
      />
      {loading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-[var(--block)]/60 text-xs text-[var(--text-2)]">
          {renderingLabel}
        </div>
      )}
    </div>
  )
}

export function ProofCanvas({
  version,
  compareVersion,
  compareMode,
  onCompareModeChange,
  annotations,
  selectedAnnotationId,
  onSelectAnnotation,
  activeTool,
  onToolChange,
  canAnnotate,
  onDraftShape,
  watermarkEnabled,
  watermarkText,
  pageNum,
  onPageChange,
  videoTimeMS,
  onVideoTimeChange,
  rangeStartMS,
  rangeEndMS,
  onRangeChange,
}: ProofCanvasProps) {
  const { t } = useI18n()
  const [zoom, setZoom] = useState(1)
  const [overlayOpacity, setOverlayOpacity] = useState(0.5)
  const [pdfInfo, setPdfInfo] = useState<PdfRenderInfo>({
    pageCount: Math.max(1, version.page_count || 1),
    rotation: version.pdf_meta?.[pageNum - 1]?.rotation ?? 0,
    cropBox: version.pdf_meta?.[pageNum - 1]?.crop_box ?? [0, 0, version.width || 595, version.height || 842],
    width: version.width || 595,
    height: version.height || 842,
  })
  const [playing, setPlaying] = useState(false)
  const [videoDurationMS, setVideoDurationMS] = useState(version.duration_ms || 0)
  const [videoCodecError, setVideoCodecError] = useState(false)

  const primaryVideoRef = useRef<HTMLVideoElement | null>(null)
  const compareVideoRef = useRef<HTMLVideoElement | null>(null)
  const overlayRef = useRef<SVGSVGElement | null>(null)

  const [drawing, setDrawing] = useState<{
    start: Point
    current: Point
    points: Point[]
  } | null>(null)

  // Reset zoom & codec state when switching version
  useEffect(() => {
    setVideoCodecError(false)
    setPlaying(false)
    setVideoDurationMS(version.duration_ms || 0)
  }, [version.id, version.duration_ms])

  // Sync video currentTime when user clicks a video annotation
  useEffect(() => {
    const vid = primaryVideoRef.current
    if (!vid || version.media_kind !== 'video') return
    if (Math.abs(vid.currentTime * 1000 - videoTimeMS) > 180) {
      vid.currentTime = Math.max(0, videoTimeMS / 1000)
    }
    const cvid = compareVideoRef.current
    if (cvid && compareMode === 'side' && Math.abs(cvid.currentTime * 1000 - videoTimeMS) > 180) {
      cvid.currentTime = Math.max(0, videoTimeMS / 1000)
    }
  }, [videoTimeMS, version.media_kind, compareMode])

  // Use requestVideoFrameCallback when available for smooth frame-accurate UI timecode
  useEffect(() => {
    const vid = primaryVideoRef.current as
      | (HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: () => void) => number
          cancelVideoFrameCallback?: (id: number) => void
        })
      | null
    if (!vid || version.media_kind !== 'video') return
    let handle = 0
    const onFrame = () => {
      onVideoTimeChange(Math.round(vid.currentTime * 1000))
      if (vid.requestVideoFrameCallback && !vid.paused) {
        handle = vid.requestVideoFrameCallback(onFrame)
      }
    }
    const onPlay = () => {
      setPlaying(true)
      compareVideoRef.current?.play().catch(() => {})
      if (vid.requestVideoFrameCallback) {
        handle = vid.requestVideoFrameCallback(onFrame)
      }
    }
    const onPause = () => {
      setPlaying(false)
      compareVideoRef.current?.pause()
      if (handle && vid.cancelVideoFrameCallback) {
        vid.cancelVideoFrameCallback(handle)
      }
    }
    const onTimeUpdate = () => {
      onVideoTimeChange(Math.round(vid.currentTime * 1000))
    }
    vid.addEventListener('play', onPlay)
    vid.addEventListener('pause', onPause)
    vid.addEventListener('timeupdate', onTimeUpdate)
    return () => {
      vid.removeEventListener('play', onPlay)
      vid.removeEventListener('pause', onPause)
      vid.removeEventListener('timeupdate', onTimeUpdate)
      if (handle && vid.cancelVideoFrameCallback) {
        vid.cancelVideoFrameCallback(handle)
      }
    }
  }, [version.id, version.media_kind, onVideoTimeChange])

  const visibleAnnotations = useMemo(() => {
    return annotations.filter((a) => {
      if (version.media_kind === 'pdf' && a.page_num !== pageNum) return false
      return true
    })
  }, [annotations, version.media_kind, pageNum])

  const getRelativePoint = (e: React.PointerEvent<SVGSVGElement>): Point => {
    const svg = overlayRef.current
    if (!svg) return { x: 0, y: 0 }
    const rect = svg.getBoundingClientRect()
    return viewportToCanonical(
      e.clientX - rect.left,
      e.clientY - rect.top,
      rect.width,
      rect.height,
    )
  }

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!canAnnotate || activeTool === 'select') return
    // Pause video automatically when dropping an annotation
    if (primaryVideoRef.current && !primaryVideoRef.current.paused) {
      primaryVideoRef.current.pause()
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    const pt = getRelativePoint(e)
    if (activeTool === 'point') {
      onDraftShape({
        shape_type: 'point',
        page_num: pageNum,
        x: pt.x,
        y: pt.y,
        w: 0,
        h: 0,
        points: [pt],
        pdf_rotation: version.media_kind === 'pdf' ? pdfInfo.rotation : 0,
        pdf_crop_box: version.media_kind === 'pdf' ? pdfInfo.cropBox : [],
        time_start_ms:
          version.media_kind === 'video' ? (rangeStartMS ?? videoTimeMS) : null,
        time_end_ms: version.media_kind === 'video' ? rangeEndMS : null,
      })
      return
    }
    setDrawing({ start: pt, current: pt, points: [pt] })
  }

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawing) return
    const pt = getRelativePoint(e)
    setDrawing((prev) =>
      prev
        ? {
            ...prev,
            current: pt,
            points:
              activeTool === 'freehand'
                ? [...prev.points, pt]
                : [prev.start, pt],
          }
        : null,
    )
  }

  const handlePointerUp = () => {
    if (!drawing || activeTool === 'select' || activeTool === 'point') return
    const { start, current, points } = drawing
    setDrawing(null)
    const minX = Math.min(start.x, current.x)
    const minY = Math.min(start.y, current.y)
    const w = Math.abs(current.x - start.x)
    const h = Math.abs(current.y - start.y)
    onDraftShape({
      shape_type: activeTool,
      page_num: pageNum,
      x: activeTool === 'rect' ? minX : start.x,
      y: activeTool === 'rect' ? minY : start.y,
      w: activeTool === 'rect' ? Math.max(w, 0.02) : current.x - start.x,
      h: activeTool === 'rect' ? Math.max(h, 0.02) : current.y - start.y,
      points,
      pdf_rotation: version.media_kind === 'pdf' ? pdfInfo.rotation : 0,
      pdf_crop_box: version.media_kind === 'pdf' ? pdfInfo.cropBox : [],
      time_start_ms:
        version.media_kind === 'video' ? (rangeStartMS ?? videoTimeMS) : null,
      time_end_ms: version.media_kind === 'video' ? rangeEndMS : null,
    })
  }

  const togglePlay = () => {
    const vid = primaryVideoRef.current
    if (!vid) return
    if (vid.paused) {
      void vid.play().catch(() => {})
    } else {
      vid.pause()
    }
  }

  const renderSvgOverlay = () => (
    <svg
      ref={overlayRef}
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className={`absolute inset-0 h-full w-full select-none ${
        canAnnotate && activeTool !== 'select'
          ? 'cursor-crosshair touch-none'
          : 'pointer-events-none'
      }`}
    >
      <defs>
        <marker
          id="pf-arrow-head"
          markerWidth="8"
          markerHeight="8"
          refX="6"
          refY="3"
          orient="auto"
        >
          <path d="M0,0 L0,6 L7,3 z" fill="currentColor" />
        </marker>
      </defs>

      {visibleAnnotations.map((ann) => {
        const isSelected = ann.id === selectedAnnotationId
        const isResolved = ann.status === 'resolved'
        const stroke = isSelected
          ? '#84C56A'
          : ann.is_blocking && !isResolved
            ? '#F04A4A'
            : ann.visibility === 'internal'
              ? '#F5A524'
              : '#2F7AE5'
        const opacity = isResolved ? 0.55 : 1

        return (
          <g
            key={ann.id}
            style={{ opacity, color: stroke }}
            className="pointer-events-auto cursor-pointer"
            onClick={(e) => {
              e.stopPropagation()
              onSelectAnnotation(ann)
            }}
          >
            {ann.shape_type === 'rect' && (
              <rect
                x={ann.x * 1000}
                y={ann.y * 1000}
                width={Math.max(ann.w * 1000, 12)}
                height={Math.max(ann.h * 1000, 12)}
                fill={stroke}
                fillOpacity={isSelected ? 0.18 : 0.08}
                stroke={stroke}
                strokeWidth={isSelected ? 4 : 2.5}
                vectorEffect="non-scaling-stroke"
              />
            )}
            {ann.shape_type === 'arrow' &&
              ann.points &&
              ann.points.length >= 2 && (
                <line
                  x1={ann.points[0].x * 1000}
                  y1={ann.points[0].y * 1000}
                  x2={ann.points[ann.points.length - 1].x * 1000}
                  y2={ann.points[ann.points.length - 1].y * 1000}
                  stroke={stroke}
                  strokeWidth={isSelected ? 4 : 3}
                  markerEnd="url(#pf-arrow-head)"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            {ann.shape_type === 'freehand' &&
              ann.points &&
              ann.points.length >= 2 && (
                <polyline
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isSelected ? 4 : 3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  points={ann.points
                    .map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
                    .join(' ')}
                />
              )}
          </g>
        )
      })}

      {/* Live drawing preview */}
      {drawing && activeTool === 'rect' && (
        <rect
          x={Math.min(drawing.start.x, drawing.current.x) * 1000}
          y={Math.min(drawing.start.y, drawing.current.y) * 1000}
          width={Math.abs(drawing.current.x - drawing.start.x) * 1000}
          height={Math.abs(drawing.current.y - drawing.start.y) * 1000}
          fill="#84C56A"
          fillOpacity={0.18}
          stroke="#84C56A"
          strokeWidth={2.5}
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {drawing && activeTool === 'arrow' && (
        <line
          x1={drawing.start.x * 1000}
          y1={drawing.start.y * 1000}
          x2={drawing.current.x * 1000}
          y2={drawing.current.y * 1000}
          stroke="#84C56A"
          strokeWidth={3}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {drawing && activeTool === 'freehand' && drawing.points.length >= 2 && (
        <polyline
          fill="none"
          stroke="#84C56A"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          points={drawing.points
            .map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
            .join(' ')}
        />
      )}
    </svg>
  )

  const renderPinBadges = () => (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {visibleAnnotations.map((ann) => {
        const isSelected = ann.id === selectedAnnotationId
        const isResolved = ann.status === 'resolved'
        const bg = isSelected
          ? 'bg-[var(--brand)] text-white scale-110 ring-2 ring-white'
          : ann.is_blocking && !isResolved
            ? 'bg-[var(--danger)] text-white'
            : ann.visibility === 'internal'
              ? 'bg-[var(--warning)] text-white'
              : 'bg-[var(--info)] text-white'
        return (
          <button
            key={ann.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onSelectAnnotation(ann)
            }}
            style={{
              left: `${ann.x * 100}%`,
              top: `${ann.y * 100}%`,
            }}
            className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums shadow-md transition-transform ${bg} ${
              isResolved ? 'opacity-60' : ''
            }`}
            title={`#${ann.number} ${ann.body}`}
          >
            <span>{ann.number}</span>
          </button>
        )
      })}
    </div>
  )

  const renderWatermark = () => {
    if (!watermarkEnabled || !watermarkText) return null
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden select-none"
      >
        <div className="grid -rotate-24 grid-cols-2 gap-16 opacity-20">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className="whitespace-nowrap text-lg font-bold tracking-widest text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]"
            >
              {watermarkText}
            </span>
          ))}
        </div>
      </div>
    )
  }

  const mediaUrl = version.media_url || ''
  const compareUrl = compareVersion?.media_url || ''

  const toolButtons: Array<{ id: DrawTool; icon: typeof Hand; label: string }> = [
    { id: 'select', icon: Hand, label: t('toolSelect') },
    { id: 'point', icon: MapPin, label: t('toolPoint') },
    { id: 'rect', icon: Square, label: t('toolRect') },
    { id: 'arrow', icon: ArrowUpRight, label: t('toolArrow') },
    { id: 'freehand', icon: Pencil, label: t('toolFreehand') },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-[var(--block)]">
      {/* Canvas Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] px-3 py-2">
        <div className="flex items-center gap-1">
          {canAnnotate && (
            <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
              {toolButtons.map((tb) => {
                const Icon = tb.icon
                const active = activeTool === tb.id
                return (
                  <button
                    key={tb.id}
                    type="button"
                    onClick={() => onToolChange(tb.id)}
                    title={tb.label}
                    className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden xl:inline">{tb.label}</span>
                  </button>
                )
              })}
            </div>
          )}

          {/* PDF Pagination */}
          {version.media_kind === 'pdf' && (
            <div className="ml-1 inline-flex items-center gap-1 rounded-lg bg-[var(--fill)] px-1.5 py-0.5 text-xs tabular-nums">
              <button
                type="button"
                disabled={pageNum <= 1}
                onClick={() => onPageChange(Math.max(1, pageNum - 1))}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-2)] disabled:opacity-40 pf-hover-fill"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1 font-medium">
                {t('page')} {pageNum} / {pdfInfo.pageCount}
              </span>
              <button
                type="button"
                disabled={pageNum >= pdfInfo.pageCount}
                onClick={() =>
                  onPageChange(Math.min(pdfInfo.pageCount, pageNum + 1))
                }
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-2)] disabled:opacity-40 pf-hover-fill"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              {pdfInfo.rotation !== 0 && (
                <span className="rounded bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                  {t('rotation')} {pdfInfo.rotation}°
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Compare mode toggle when compareVersion is available */}
          {compareVersion && onCompareModeChange && (
            <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
              <button
                type="button"
                onClick={() => onCompareModeChange('single')}
                className={`inline-flex h-[28px] items-center rounded-[10px] px-2 text-xs font-medium ${
                  compareMode === 'single'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                {t('compareOff')}
              </button>
              <button
                type="button"
                onClick={() => onCompareModeChange('side')}
                className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2 text-xs font-medium ${
                  compareMode === 'side'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t('compareSide')}</span>
              </button>
              {version.media_kind === 'image' && (
                <button
                  type="button"
                  onClick={() => onCompareModeChange('overlay')}
                  className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2 text-xs font-medium ${
                    compareMode === 'overlay'
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('compareOverlay')}</span>
                </button>
              )}
            </div>
          )}

          {compareVersion && compareMode === 'overlay' && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)]">
              <span>{Math.round(overlayOpacity * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={overlayOpacity}
                onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                className="w-20 accent-[var(--brand)]"
              />
            </label>
          )}

          {/* Linked Zoom Controls */}
          <div className="inline-flex items-center gap-0.5 rounded-lg bg-[var(--fill)] px-1 py-0.5 text-xs tabular-nums">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-2)] pf-hover-fill"
              title={t('zoomOut')}
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="px-1.5 font-medium text-[var(--text)]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-2)] pf-hover-fill"
              title={t('zoomIn')}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Media Stage */}
      <div className="relative min-h-0 flex-1 overflow-auto bg-[var(--block-2)] p-4">
        <div
          className={`mx-auto flex min-h-full items-center justify-center gap-4 ${
            compareMode === 'side' && compareVersion
              ? 'flex-col lg:flex-row'
              : 'flex-col'
          }`}
        >
          {/* Left / Compare pane in side-by-side mode */}
          {compareMode === 'side' && compareVersion && (
            <div className="flex flex-col items-center gap-1.5">
              <span className="rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                v{compareVersion.version_num} · {compareVersion.original_filename}
              </span>
              <div className="relative inline-block overflow-hidden rounded-xl bg-black/5">
                {compareVersion.media_kind === 'image' && (
                  <img
                    src={compareUrl}
                    alt={`v${compareVersion.version_num}`}
                    style={{
                      width: compareVersion.width
                        ? `${Math.round(Math.min(compareVersion.width, 640) * zoom)}px`
                        : `${Math.round(480 * zoom)}px`,
                    }}
                    className="block max-w-none select-none rounded-xl"
                    draggable={false}
                  />
                )}
                {compareVersion.media_kind === 'pdf' && (
                  <PdfPageCanvas
                    url={compareUrl}
                    pageNum={pageNum}
                    zoom={zoom}
                    renderingLabel={t('renderingPdf')}
                    unavailableLabel={t('pdfPreviewUnavailable')}
                  />
                )}
                {compareVersion.media_kind === 'video' && (
                  <video
                    ref={compareVideoRef}
                    src={compareUrl}
                    muted
                    playsInline
                    style={{ width: `${Math.round(480 * zoom)}px` }}
                    className="block max-w-none rounded-xl bg-black"
                  />
                )}
                {renderWatermark()}
              </div>
            </div>
          )}

          {/* Primary Active Version Pane */}
          <div className="flex flex-col items-center gap-1.5">
            {compareMode === 'side' && compareVersion && (
              <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                v{version.version_num} · {version.original_filename}
              </span>
            )}
            <div className="relative inline-block overflow-hidden rounded-xl bg-black/5">
              {version.media_kind === 'image' && (
                <>
                  <img
                    src={mediaUrl}
                    alt={version.original_filename}
                    style={{
                      width: version.width
                        ? `${Math.round(Math.min(version.width, compareMode === 'side' ? 640 : 900) * zoom)}px`
                        : `${Math.round(640 * zoom)}px`,
                    }}
                    className="block max-w-none select-none rounded-xl"
                    draggable={false}
                  />
                  {compareMode === 'overlay' && compareVersion && (
                    <img
                      src={compareUrl}
                      alt={`Overlay v${compareVersion.version_num}`}
                      style={{ opacity: overlayOpacity }}
                      className="pointer-events-none absolute inset-0 h-full w-full select-none rounded-xl object-contain"
                      draggable={false}
                    />
                  )}
                </>
              )}

              {version.media_kind === 'pdf' && (
                <PdfPageCanvas
                  url={mediaUrl}
                  pageNum={pageNum}
                  zoom={zoom}
                  onPageInfo={setPdfInfo}
                  renderingLabel={t('renderingPdf')}
                  unavailableLabel={t('pdfPreviewUnavailable')}
                />
              )}

              {version.media_kind === 'video' && (
                <>
                  {videoCodecError ? (
                    <div className="flex h-64 w-96 flex-col items-center justify-center rounded-xl bg-[var(--block)] p-6 text-center">
                      <p className="text-sm font-medium text-[var(--danger-text)]">
                        {t('videoCodecErrorTitle')}
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-3)]">
                        {t('videoCodecErrorDesc')}
                      </p>
                    </div>
                  ) : (
                    <video
                      ref={primaryVideoRef}
                      src={mediaUrl}
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        const dur = Math.round(e.currentTarget.duration * 1000)
                        if (Number.isFinite(dur) && dur > 0) setVideoDurationMS(dur)
                      }}
                      onError={() => setVideoCodecError(true)}
                      style={{
                        width: `${Math.round((compareMode === 'side' ? 480 : 760) * zoom)}px`,
                      }}
                      className="block max-w-none rounded-xl bg-black"
                    />
                  )}
                </>
              )}

              {renderWatermark()}
              {renderSvgOverlay()}
              {renderPinBadges()}
            </div>
          </div>
        </div>
      </div>

      {/* Video Timeline Scrubber & Range Bar (Pinned on Mobile & Desktop) */}
      {version.media_kind === 'video' && (
        <div className="shrink-0 border-t border-[var(--separator)] bg-[var(--block)] px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand)] text-white pf-hover-primary"
              aria-label={playing ? 'Pause' : 'Play'}
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <span className="min-w-[108px] font-mono text-xs tabular-nums text-[var(--text-2)]">
              {formatTimecode(videoTimeMS)} / {formatTimecode(videoDurationMS)}
            </span>

            <div className="relative flex min-w-[160px] flex-1 items-center">
              <input
                type="range"
                min={0}
                max={Math.max(videoDurationMS, 1000)}
                step={100}
                value={Math.min(videoTimeMS, Math.max(videoDurationMS, 1000))}
                onChange={(e) => {
                  const next = Number(e.target.value)
                  onVideoTimeChange(next)
                  if (primaryVideoRef.current) {
                    primaryVideoRef.current.currentTime = next / 1000
                  }
                }}
                className="w-full accent-[var(--brand)]"
              />
              {/* Timeline markers for existing timecoded annotations */}
              {videoDurationMS > 0 &&
                annotations
                  .filter((a) => a.time_start_ms !== null && a.time_start_ms !== undefined)
                  .map((a) => {
                    const pct = Math.min(
                      100,
                      Math.max(0, ((a.time_start_ms ?? 0) / videoDurationMS) * 100),
                    )
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          onSelectAnnotation(a)
                          if (a.time_start_ms !== null && a.time_start_ms !== undefined) {
                            onVideoTimeChange(a.time_start_ms)
                          }
                        }}
                        style={{ left: `${pct}%` }}
                        title={`#${a.number} ${formatTimecode(a.time_start_ms)}`}
                        className={`absolute -top-2 h-2.5 w-2.5 -translate-x-1/2 rounded-full ${
                          a.needs_reposition
                            ? 'bg-[var(--warning)]'
                            : a.id === selectedAnnotationId
                              ? 'bg-[var(--brand)]'
                              : 'bg-[var(--info)]'
                        }`}
                      />
                    )
                  })}
            </div>

            {canAnnotate && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onRangeChange(videoTimeMS, rangeEndMS)}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] pf-hover-fill"
                >
                  <Plus className="h-3 w-3" />
                  {t('setRangeStart')}
                  {rangeStartMS !== null && ` (${formatTimecode(rangeStartMS)})`}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onRangeChange(rangeStartMS ?? videoTimeMS, videoTimeMS)
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] pf-hover-fill"
                >
                  <Minus className="h-3 w-3" />
                  {t('setRangeEnd')}
                  {rangeEndMS !== null && ` (${formatTimecode(rangeEndMS)})`}
                </button>
                {(rangeStartMS !== null || rangeEndMS !== null) && (
                  <button
                    type="button"
                    onClick={() => onRangeChange(null, null)}
                    className="inline-flex h-7 items-center rounded-lg px-2 text-xs text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                  >
                    {t('clearRange')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
