import { useEffect, useRef } from 'react'
import QRCode from 'qrcode'

export function QRCodeCanvas({
  value,
  size = 160,
  className = '',
}: {
  value: string
  size?: number
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (!ref.current || !value) return
    QRCode.toCanvas(ref.current, value, {
      width: size,
      margin: 1,
      color: { dark: '#1f2329', light: '#ffffff' },
    }).catch(() => {})
  }, [value, size])

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className={`rounded-xl bg-white p-1.5 ${className}`}
    />
  )
}
