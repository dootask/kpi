import { useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { useLocale } from '@/lib/i18n'

interface SignaturePadProps {
  value: string
  onChange: (dataUrl: string) => void
  label?: string
  height?: number
  forceEnglish?: boolean
}

export function SignaturePad({
  value,
  onChange,
  label,
  height = 170,
  forceEnglish,
}: SignaturePadProps) {
  const { isEn: ctxEn } = useLocale()
  const isEn = forceEnglish ?? ctxEn
  const resolvedLabel =
    label ??
    (isEn ? 'Handwritten Signature (sign below)' : '手写签名板（请在此区域签字）')

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawingRef = useRef(false)
  const [hasStroke, setHasStroke] = useState(Boolean(value))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0) return
    canvas.width = Math.round(rect.width * ratio)
    canvas.height = Math.round(height * ratio)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(ratio, ratio)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 2.4
    ctx.strokeStyle = '#1F2329'

    if (value) {
      const img = new Image()
      img.onload = () => {
        ctx.clearRect(0, 0, rect.width, height)
        ctx.drawImage(img, 0, 0, rect.width, height)
      }
      img.src = value
    }
  }, [height])

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    }
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.setPointerCapture(e.pointerId)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    drawingRef.current = true
    const pt = getPoint(e)
    ctx.beginPath()
    ctx.moveTo(pt.x, pt.y)
    setHasStroke(true)
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const pt = getPoint(e)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return
    drawingRef.current = false
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      canvas.releasePointerCapture(e.pointerId)
    } catch {
      // ignore
    }
    onChange(canvas.toDataURL('image/png'))
  }

  function handleClear() {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.restore()
    setHasStroke(false)
    onChange('')
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text-2)]">
          {resolvedLabel}
        </span>
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] del-hover-fill"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{isEn ? 'Clear' : '重写'}</span>
        </button>
      </div>
      <div className="relative overflow-hidden rounded-xl bg-white ring-1 ring-[var(--separator)]">
        <canvas
          ref={canvasRef}
          style={{ height: `${height}px` }}
          className="block w-full touch-none select-none cursor-crosshair"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
        {!hasStroke ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[#8F959E]">
            {isEn
              ? 'Recipient signs inside this area'
              : '请由签收人在此空白处手写签名'}
          </div>
        ) : null}
      </div>
    </div>
  )
}
