import { useEffect, useRef, useState } from 'react'
import { Eraser, PenTool, Type } from 'lucide-react'
import { useI18n } from '@/lib/i18n'

export interface SignatureValue {
  type: 'drawn' | 'typed'
  data: string
}

export function SignaturePad({
  value,
  defaultSignerName,
  onChange,
}: {
  value: SignatureValue
  defaultSignerName: string
  onChange: (next: SignatureValue) => void
}) {
  const { t } = useI18n()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawingRef = useRef(false)
  const [hasStrokes, setHasStrokes] = useState(
    value.type === 'drawn' && value.data.startsWith('data:image/png'),
  )

  useEffect(() => {
    if (value.type !== 'drawn') return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 2.4
    ctx.strokeStyle = '#1F2329'
  }, [value.type])

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    }
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    canvas.setPointerCapture(e.pointerId)
    drawingRef.current = true
    const pt = getPoint(e)
    ctx.beginPath()
    ctx.moveTo(pt.x, pt.y)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 2.4
    ctx.strokeStyle = '#1F2329'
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
    setHasStrokes(true)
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
    onChange({ type: 'drawn', data: canvas.toDataURL('image/png') })
  }

  function clearCanvas() {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    setHasStrokes(false)
    onChange({ type: 'drawn', data: '' })
  }

  return (
    <div className="space-y-2.5">
      <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
        <button
          type="button"
          onClick={() => onChange({ type: 'drawn', data: hasStrokes ? value.data : '' })}
          className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
            value.type === 'drawn'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)] hover:text-[var(--text)]'
          }`}
          style={
            value.type === 'drawn'
              ? { boxShadow: 'var(--segment-shadow)' }
              : undefined
          }
        >
          <PenTool className="h-3.5 w-3.5 shrink-0" />
          <span>{t('signatureModeDraw')}</span>
        </button>
        <button
          type="button"
          onClick={() =>
            onChange({
              type: 'typed',
              data:
                value.type === 'typed' && value.data
                  ? value.data
                  : defaultSignerName,
            })
          }
          className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
            value.type === 'typed'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)] hover:text-[var(--text)]'
          }`}
          style={
            value.type === 'typed'
              ? { boxShadow: 'var(--segment-shadow)' }
              : undefined
          }
        >
          <Type className="h-3.5 w-3.5 shrink-0" />
          <span>{t('signatureModeType')}</span>
        </button>
      </div>

      {value.type === 'drawn' ? (
        <div className="relative overflow-hidden rounded-xl bg-white ring-1 ring-inset ring-[var(--separator)]">
          <canvas
            ref={canvasRef}
            width={520}
            height={160}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="block h-36 w-full touch-none select-none cursor-crosshair"
          />
          {!hasStrokes && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[#8F959E]">
              {t('drawHint')}
            </div>
          )}
          <button
            type="button"
            onClick={clearCanvas}
            className="absolute right-2.5 bottom-2.5 inline-flex h-7 items-center gap-1 rounded-lg bg-black/5 px-2.5 text-xs font-medium text-[#646A73] transition-colors hover:bg-black/10 hover:text-[#1F2329]"
          >
            <Eraser className="h-3.5 w-3.5" />
            <span>{t('clearSignature')}</span>
          </button>
        </div>
      ) : (
        <input
          type="text"
          value={value.data}
          onChange={(e) => onChange({ type: 'typed', data: e.target.value })}
          placeholder={t('typedSignPh')}
          className="ch-input font-medium italic"
        />
      )}
    </div>
  )
}
