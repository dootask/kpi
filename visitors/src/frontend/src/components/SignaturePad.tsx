import { useEffect, useRef, useState } from 'react'
import { Eraser, PenTool } from 'lucide-react'
import { useLocale } from '@/lib/i18n'

export function SignaturePad({
  onChange,
  height = 160,
  disabled = false,
}: {
  onChange: (dataUrl: string) => void
  height?: number
  disabled?: boolean
}) {
  const { t } = useLocale()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const drawingRef = useRef(false)
  const lastPtRef = useRef<{ x: number; y: number } | null>(null)
  const [hasStroke, setHasStroke] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const initSize = () => {
      const rect = container.getBoundingClientRect()
      const w = Math.max(240, Math.floor(rect.width))
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const prevData = hasStroke ? canvas.toDataURL('image/png') : ''
      canvas.width = w * dpr
      canvas.height = height * dpr
      canvas.style.width = `${w}px`
      canvas.style.height = `${height}px`
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.scale(dpr, dpr)
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.lineWidth = 2.6
        ctx.strokeStyle = '#1F2329'
        if (prevData) {
          const img = new Image()
          img.onload = () => ctx.drawImage(img, 0, 0, w, height)
          img.src = prevData
        }
      }
    }

    initSize()
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => initSize())
        : null
    ro?.observe(container)
    return () => ro?.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height])

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.setPointerCapture(e.pointerId)
    const pt = getPoint(e)
    drawingRef.current = true
    lastPtRef.current = pt
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, 1.3, 0, Math.PI * 2)
      ctx.fillStyle = '#1F2329'
      ctx.fill()
    }
    if (!hasStroke) setHasStroke(true)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || disabled) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !lastPtRef.current) return
    const pt = getPoint(e)
    ctx.beginPath()
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y)
    ctx.lineTo(pt.x, pt.y)
    ctx.strokeStyle = '#1F2329'
    ctx.lineWidth = 2.6
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
    lastPtRef.current = pt
  }

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    drawingRef.current = false
    lastPtRef.current = null
    const canvas = canvasRef.current
    if (canvas) {
      try {
        canvas.releasePointerCapture(e.pointerId)
      } catch {
        // ignore
      }
      onChange(canvas.toDataURL('image/png'))
    }
  }

  const handleClear = () => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas && ctx) {
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.restore()
    }
    setHasStroke(false)
    onChange('')
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)]">
          <PenTool className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
          <span>{t('ndaSignHint')}</span>
        </span>
        <button
          type="button"
          disabled={!hasStroke || disabled}
          onClick={handleClear}
          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors vs-hover-fill hover:text-[var(--text)] disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <Eraser className="h-3.5 w-3.5 shrink-0" />
          <span>{t('ndaClearSign')}</span>
        </button>
      </div>
      {/* 始终保留洁净白底画布以保证手写墨迹在深浅主题下清晰可读与留档一致 */}
      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-xl border border-dashed border-[var(--fill-strong)] bg-white select-none"
        style={{ height }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="block touch-none cursor-crosshair"
        />
        {!hasStroke ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[#8F959E]">
            {t('ndaSignNow')}
          </div>
        ) : null}
      </div>
    </div>
  )
}
