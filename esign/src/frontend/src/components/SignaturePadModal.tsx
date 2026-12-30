import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Eraser, PenTool, RotateCcw, Upload, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { useI18n } from '@/lib/i18n'

interface SignaturePadModalProps {
  open: boolean
  title: string
  initialDataUrl?: string
  onClose: () => void
  onConfirm: (dataUrl: string) => void
}

interface Stroke {
  color: string
  width: number
  points: Array<{ x: number; y: number }>
}

const PEN_COLORS = [
  { label: '墨黑', value: '#141B29' },
  { label: '深蓝', value: '#1D4ED8' },
  { label: '印红', value: '#C81E1E' },
]

export function SignaturePadModal({
  open,
  title,
  onClose,
  onConfirm,
}: SignaturePadModalProps) {
  const { t } = useI18n()
  const { rendered, state } = useAnimatedPresence(open, 160)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const activeStrokeRef = useRef<Stroke | null>(null)
  const [penColor, setPenColor] = useState('#141B29')
  const [penWidth, setPenWidth] = useState(3.2)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    setStrokes([])
    activeStrokeRef.current = null
  }, [open])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    for (const s of strokes) {
      if (s.points.length === 0) continue
      ctx.strokeStyle = s.color
      ctx.lineWidth = s.width
      ctx.beginPath()
      ctx.moveTo(s.points[0].x, s.points[0].y)
      for (let i = 1; i < s.points.length; i += 1) {
        ctx.lineTo(s.points[i].x, s.points[i].y)
      }
      if (s.points.length === 1) {
        ctx.lineTo(s.points[0].x + 0.5, s.points[0].y + 0.5)
      }
      ctx.stroke()
    }
  }, [strokes, rendered])

  if (!rendered) return null

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const pt = getPoint(e)
    const stroke: Stroke = { color: penColor, width: penWidth, points: [pt] }
    activeStrokeRef.current = stroke
    setStrokes((prev) => [...prev, stroke])
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const active = activeStrokeRef.current
    if (!active) return
    const pt = getPoint(e)
    active.points.push(pt)
    setStrokes((prev) => [...prev.slice(0, -1), { ...active, points: [...active.points] }])
  }

  const handlePointerUp = () => {
    activeStrokeRef.current = null
  }

  const handleUploadPng = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        // Normalize to PNG via offscreen canvas
        const img = new Image()
        img.onload = () => {
          const c = document.createElement('canvas')
          c.width = Math.min(600, img.width || 400)
          c.height = Math.round((c.width / (img.width || 400)) * (img.height || 200))
          const ctx = c.getContext('2d')
          if (ctx) {
            ctx.drawImage(img, 0, 0, c.width, c.height)
            onConfirm(c.toDataURL('image/png'))
          }
        }
        img.src = reader.result
      }
    }
    reader.readAsDataURL(file)
  }

  const handleConfirm = () => {
    const canvas = canvasRef.current
    if (!canvas || strokes.length === 0) return
    onConfirm(canvas.toDataURL('image/png'))
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      data-state={state}
      role="dialog"
      aria-modal="true"
    >
      <div className="es-backdrop fixed inset-0" data-state={state} onClick={onClose} />
      <div
        className="es-modal-panel relative z-10 flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        data-state={state}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 py-4">
          <div className="flex items-center gap-2">
            <PenTool className="h-4 w-4 text-[var(--primary-text)]" />
            <h3 className="text-[15px] font-semibold">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {PEN_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setPenColor(c.value)}
                  className={`h-6 w-6 rounded-full transition-transform ${
                    penColor === c.value
                      ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)] scale-110'
                      : ''
                  }`}
                  style={{ backgroundColor: c.value }}
                  title={c.label}
                />
              ))}
              <select
                value={penWidth}
                onChange={(e) => setPenWidth(Number(e.target.value))}
                className="ml-2 h-7 rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text)] outline-none"
              >
                <option value={2.2}>细</option>
                <option value={3.2}>中</option>
                <option value={4.8}>粗</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setStrokes((p) => p.slice(0, -1))}
                disabled={strokes.length === 0}
                className="es-btn-secondary !h-7 !px-2.5 !text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                撤销
              </button>
              <button
                type="button"
                onClick={() => setStrokes([])}
                disabled={strokes.length === 0}
                className="es-btn-secondary !h-7 !px-2.5 !text-xs"
              >
                <Eraser className="h-3.5 w-3.5" />
                重写
              </button>
              <label className="es-btn-secondary !h-7 cursor-pointer !px-2.5 !text-xs">
                <Upload className="h-3.5 w-3.5" />
                上传透明 PNG
                <input
                  type="file"
                  accept="image/png"
                  className="hidden"
                  onChange={handleUploadPng}
                />
              </label>
            </div>
          </div>

          <div className="relative overflow-hidden rounded-xl border border-dashed border-[var(--separator)] bg-white">
            <canvas
              ref={canvasRef}
              width={640}
              height={240}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="block h-[200px] w-full touch-none select-none cursor-crosshair sm:h-[220px]"
            />
            {strokes.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-[#8F959E]">
                请在此区域手写签名（支持鼠标与触控横向签字）
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3">
          <button type="button" onClick={onClose} className="es-btn-secondary">
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={strokes.length === 0}
            className="es-btn-primary"
          >
            {t('confirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
