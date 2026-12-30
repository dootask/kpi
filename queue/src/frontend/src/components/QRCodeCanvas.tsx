import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export function QRCodeImage({
  value,
  size = 180,
  className = '',
}: {
  value: string
  size?: number
  className?: string
}) {
  const [dataUrl, setDataUrl] = useState('')

  useEffect(() => {
    let active = true
    if (!value) {
      setDataUrl('')
      return
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      color: { dark: '#111111', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDataUrl(url)
      })
      .catch(() => {
        if (active) setDataUrl('')
      })
    return () => {
      active = false
    }
  }, [value, size])

  if (!dataUrl) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl bg-[var(--fill)] text-xs text-[var(--text-3)] ${className}`}
        style={{ width: size, height: size }}
      >
        QR
      </div>
    )
  }

  return (
    <img
      src={dataUrl}
      alt="QR Code"
      width={size}
      height={size}
      className={`rounded-xl bg-white p-2 ${className}`}
    />
  )
}
