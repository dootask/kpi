import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import QRCode from 'qrcode'
import { useLocale } from '@/lib/i18n'

export function QrCodeCanvas({
  value,
  size = 180,
  downloadName,
  showDownload = false,
}: {
  value: string
  size?: number
  downloadName?: string
  showDownload?: boolean
}) {
  const { t } = useLocale()
  const [dataUrl, setDataUrl] = useState('')

  useEffect(() => {
    let cancelled = false
    if (!value) {
      setDataUrl('')
      return
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: {
        dark: '#1F2329',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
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

  const handleDownload = () => {
    if (!dataUrl) return
    const a = document.createElement('a')
    a.href = dataUrl
    a.download = downloadName || 'visitor-pass-qr.png'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  return (
    <div className="inline-flex flex-col items-center gap-2">
      <div
        className="inline-flex items-center justify-center overflow-hidden rounded-2xl bg-white p-2.5"
        style={{ width: size + 20, height: size + 20 }}
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt="Visitor QR Pass"
            width={size}
            height={size}
            className="block h-full w-full select-none object-contain"
          />
        ) : (
          <div className="h-full w-full animate-pulse rounded-xl bg-black/5" />
        )}
      </div>
      {showDownload && dataUrl ? (
        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors vs-hover-fill hover:text-[var(--text)] whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>{t('qrDownload')}</span>
        </button>
      ) : null}
    </div>
  )
}
