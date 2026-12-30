import QRCode from 'qrcode'

export async function generateQrDataUrl(
  text: string,
  accentColor = '#1F2329',
): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: accentColor || '#1F2329',
      light: '#FFFFFF',
    },
  })
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}
