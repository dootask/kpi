import { useEffect, useRef } from 'react'
import QRCode from 'qrcode'

export function QRCodeCanvas({
  value,
  size = 160,
}: {
  value: string
  size?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (!canvasRef.current || !value) return
    void QRCode.toCanvas(canvasRef.current, value, {
      width: size,
      margin: 1,
      color: { dark: '#1F2329', light: '#FFFFFF' },
    })
  }, [value, size])

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className="rounded-xl bg-white p-1.5"
    />
  )
}
