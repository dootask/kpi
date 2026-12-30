import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export function QrCodeImage({
  value,
  size = 180,
  alt = 'QR Code',
  onDataUrl,
}: {
  value: string
  size?: number
  alt?: string
  onDataUrl?: (url: string) => void
}) {
  const [src, setSrc] = useState('')

  useEffect(() => {
    let active = true
    if (!value) {
      setSrc('')
      return
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: { dark: '#1F2329', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!active) return
        setSrc(url)
        onDataUrl?.(url)
      })
      .catch(() => {
        if (active) setSrc('')
      })
    return () => {
      active = false
    }
  }, [value, size, onDataUrl])

  if (!src) {
    return (
      <div
        className="flex items-center justify-center rounded-xl bg-white"
        style={{ width: size, height: size }}
      />
    )
  }

  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      className="rounded-xl bg-white p-1.5 shadow-sm"
    />
  )
}
