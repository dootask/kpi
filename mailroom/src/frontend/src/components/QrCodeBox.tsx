import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export function QrCodeBox({
  value,
  size = 152,
  className = '',
}: {
  value: string
  size?: number
  className?: string
}) {
  const [dataUrl, setDataUrl] = useState('')

  useEffect(() => {
    let cancelled = false
    if (!value) {
      setDataUrl('')
      return
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      color: { dark: '#111827', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setDataUrl('')
      })
    return () => {
      cancelled = true
    }
  }, [value, size])

  if (!value) return null

  return (
    <div
      className={`inline-flex items-center justify-center rounded-xl bg-white p-2 ${className}`}
      style={{ width: size + 16, height: size + 16 }}
    >
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={value}
          width={size}
          height={size}
          className="block rounded-md"
        />
      ) : (
        <div
          className="animate-pulse rounded-md bg-black/10"
          style={{ width: size, height: size }}
        />
      )}
    </div>
  )
}
