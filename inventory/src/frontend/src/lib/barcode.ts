/**
 * Scannable QR Code SVG (lazy-loaded `qrcode`) & pure-TS Code 128B linear barcode SVG generator
 * for SKU shelf stickers and A4 batch printing.
 */

const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
  '211214', '211232', '2331112',
]

export interface BarcodeSvgData {
  viewBoxWidth: number
  bars: Array<{ x: number; w: number }>
  text: string
}

/** Encode ASCII string into Code 128B bars (Start Code B = 104, Stop = 106). */
export function encodeCode128B(raw: string): BarcodeSvgData {
  const clean = (raw || 'SKU')
    .replace(/[^\x20-\x7E]/g, '-')
    .slice(0, 32)
  const codes: Array<number> = [104]
  let checksum = 104
  for (let i = 0; i < clean.length; i++) {
    const val = clean.charCodeAt(i) - 32
    codes.push(val)
    checksum += val * (i + 1)
  }
  codes.push(checksum % 103)
  codes.push(106)

  const quietZone = 8
  let x = quietZone
  const bars: Array<{ x: number; w: number }> = []
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] ?? CODE128_PATTERNS[0]
    for (let j = 0; j < pattern.length; j++) {
      const w = Number(pattern[j])
      if (j % 2 === 0) {
        bars.push({ x, w })
      }
      x += w
    }
  }
  return { viewBoxWidth: x + quietZone, bars, text: clean }
}

/** Lazy-load `qrcode` to render a crisp ISO/IEC 18004 QR Code data URL (PNG/SVG). */
export async function generateQrDataUrl(payload: string): Promise<string> {
  const QRCode = await import('qrcode')
  return QRCode.toDataURL(payload, {
    width: 144,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111827',
      light: '#FFFFFF',
    },
  })
}
