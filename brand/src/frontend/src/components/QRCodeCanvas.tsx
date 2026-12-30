import { useEffect, useRef } from 'react'
import QRCode from 'qrcode'

export function QRCodeCanvas({
  value,
  size = 172,
}: {
  value: string
  size?: number
}) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (!ref.current || !value) return
    QRCode.toCanvas(ref.current, value, {
      width: size,
      margin: 2,
      color: { dark: '#1F2329', light: '#FFFFFF' },
    }).catch(() => {})
  }, [value, size])

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="rounded-xl bg-white p-1"
    />
  )
}
