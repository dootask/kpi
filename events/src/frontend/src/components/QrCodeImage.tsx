import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export interface QrCodeImageProps {
  value: string
  size?: number
  alt?: string
  onDataUrl?: (url: string) => void
  className?: string
}

export function QrCodeImage({
  value,
  size = 196,
  alt = 'QR Code',
  onDataUrl,
  className = '',
}: QrCodeImageProps) {
  const [dataUrl, setDataUrl] = useState('')

  useEffect(() => {
    let active = true
    if (!value) {
      setDataUrl('')
      return
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: { dark: '#1F2329', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!active) return
        setDataUrl(url)
        onDataUrl?.(url)
      })
      .catch(() => {
        if (active) setDataUrl('')
      })
    return () => {
      active = false
    }
  }, [value, size, onDataUrl])

  if (!dataUrl) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl bg-[var(--fill)] ${className}`}
        style={{ width: size, height: size }}
      />
    )
  }

  return (
    <div
      className={`inline-flex items-center justify-center rounded-2xl bg-white p-2.5 ${className}`}
      style={{ boxShadow: '0 0 0 1px rgba(8,20,56,0.06)' }}
    >
      <img
        src={dataUrl}
        alt={alt}
        width={size}
        height={size}
        className="block rounded-lg"
      />
    </div>
  )
}
