import { useEffect, useRef } from 'react'
import QRCode from 'qrcode'

export function QRCodeCanvas({
  value,
  size = 176,
}: {
  value: string
  size?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const el = canvasRef.current
    if (!el || !value) return
    void QRCode.toCanvas(el, value, {
      width: size,
      margin: 2,
      color: { dark: '#111827', light: '#FFFFFF' },
    })
  }, [value, size])

  return (
    <div className="inline-flex rounded-xl bg-white p-2 shadow-sm">
      <canvas ref={canvasRef} width={size} height={size} />
    </div>
  )
}
