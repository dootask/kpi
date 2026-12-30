import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { Eraser } from 'lucide-react'
import { useT } from '#/lib/i18n'
import { Button } from '#/components/ui/button'

export interface SignaturePadHandle {
  /** 导出为 PNG data URL；空白则返回 null。 */
  toDataURL: () => string | null
  clear: () => void
  isEmpty: () => boolean
}

/**
 * 手写签名板：canvas 上用鼠标/触摸书写，支持高分屏与清除。
 * 通过 ref 暴露 toDataURL/clear/isEmpty 给承载它的弹层取签名。
 */
export const SignaturePad = forwardRef<
  SignaturePadHandle,
  { height?: number; className?: string }
>(function SignaturePad({ height = 180 }, ref) {
  const { t } = useT()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawing = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)
  const [empty, setEmpty] = useState(true)

  // 按容器宽度与设备像素比初始化画布（高分屏不糊）。
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    const rect = canvas.getBoundingClientRect()
    canvas.width = Math.max(1, Math.floor(rect.width * dpr))
    canvas.height = Math.max(1, Math.floor(height * dpr))
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#111111'
  }, [height])

  function pos(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  function onDown(e: React.PointerEvent<HTMLCanvasElement>) {
    // 阻止冒泡：否则在移动端承载本组件的 Vaul drawer 会把下滑笔画当成关闭手势。
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = true
    last.current = pos(e)
  }

  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return
    e.stopPropagation()
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx || !last.current) return
    const p = pos(e)
    ctx.beginPath()
    ctx.moveTo(last.current.x, last.current.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    last.current = p
    if (empty) setEmpty(false)
  }

  function onUp() {
    drawing.current = false
    last.current = null
  }

  function clear() {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
    setEmpty(true)
  }

  useImperativeHandle(
    ref,
    () => ({
      toDataURL: () =>
        empty || !canvasRef.current
          ? null
          : canvasRef.current.toDataURL('image/png'),
      clear,
      isEmpty: () => empty,
    }),
    [empty],
  )

  return (
    <div className="space-y-2">
      <div
        className="relative overflow-hidden rounded-xl bg-[var(--fill)]"
        data-vaul-no-drag
      >
        <canvas
          ref={canvasRef}
          data-vaul-no-drag
          style={{ width: '100%', height, touchAction: 'none' }}
          className="block dark:invert"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={onUp}
        />
        {empty && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-text-3">
            {t('ack.pad.placeholder')}
          </span>
        )}
      </div>
      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={clear}>
          <Eraser className="size-4" /> {t('ack.pad.clear')}
        </Button>
      </div>
    </div>
  )
})
