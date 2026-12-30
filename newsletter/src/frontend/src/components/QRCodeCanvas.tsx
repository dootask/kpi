import { useEffect, useRef } from 'react'
import QRCode from 'qrcode'

export function QRCodeCanvas({ url, size = 160 }: { url: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (!ref.current || !url) return
    void QRCode.toCanvas(ref.current, url, {
      width: size,
      margin: 1,
      color: { dark: '#1F2329', light: '#FFFFFF' },
    })
  }, [url, size])
  return <canvas ref={ref} className="rounded-xl bg-white p-2" />
}
