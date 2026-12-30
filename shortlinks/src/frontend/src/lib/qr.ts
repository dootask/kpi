import QRCode from 'qrcode'
import type { QrStyle } from './types'

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function isFinderCell(row: number, col: number, size: number): boolean {
  const inTL = row < 7 && col < 7
  const inTR = row < 7 && col >= size - 7
  const inBL = row >= size - 7 && col < 7
  return inTL || inTR || inBL
}

export function buildStyledQrSvg(text: string, style: QrStyle): string {
  const qr = QRCode.create(text || 'https://example.com', {
    errorCorrectionLevel: style.ecLevel || 'M',
  })
  const count = qr.modules.size
  const data = qr.modules.data
  const quiet = 3
  const cell = 10
  const qrDim = (count + quiet * 2) * cell
  const caption = (style.labelText || '').trim()
  const captionH = caption ? 42 : 0
  const width = qrDim
  const height = qrDim + captionH
  const fg = style.foreground || '#1F2329'
  const bg = style.background || '#FFFFFF'

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="100%" shape-rendering="geometricPrecision" style="display:block;width:100%;height:auto">`,
    `<rect width="${width}" height="${height}" rx="16" fill="${escapeXml(bg)}"/>`,
  ]

  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (!data[r * count + c]) continue
      const x = (c + quiet) * cell
      const y = (r + quiet) * cell
      const finder = isFinderCell(r, c, count)
      if (style.dotStyle === 'dots' && !finder) {
        const cx = x + cell / 2
        const cy = y + cell / 2
        const rad = cell * 0.42
        parts.push(
          `<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${escapeXml(fg)}"/>`,
        )
      } else if (style.dotStyle === 'rounded' || (style.dotStyle === 'dots' && finder)) {
        parts.push(
          `<rect x="${x + 0.5}" y="${y + 0.5}" width="${cell - 1}" height="${cell - 1}" rx="${finder ? 2 : 3}" fill="${escapeXml(fg)}"/>`,
        )
      } else {
        parts.push(
          `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${escapeXml(fg)}"/>`,
        )
      }
    }
  }

  if (caption) {
    parts.push(
      `<text x="${width / 2}" y="${qrDim + 24}" text-anchor="middle" font-family="'Helvetica Neue', Helvetica, 'PingFang SC', 'Microsoft YaHei', Arial, sans-serif" font-size="16" font-weight="600" fill="${escapeXml(fg)}">${escapeXml(caption)}</text>`,
    )
  }

  parts.push('</svg>')
  return parts.join('')
}

export function downloadSvgFile(svgMarkup: string, filename: string): void {
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename.endsWith('.svg') ? filename : `${filename}.svg`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function renderSvgToPngBytes(
  svgMarkup: string,
  scale = 3,
): Promise<Uint8Array> {
  const vbMatch = svgMarkup.match(/viewBox="0 0 (\d+) (\d+)"/)
  const baseW = vbMatch ? Number(vbMatch[1]) : 360
  const baseH = vbMatch ? Number(vbMatch[2]) : 360
  const sizedSvg = svgMarkup
    .replace('width="100%"', `width="${baseW}"`)
    .replace('height="100%"', `height="${baseH}"`)
  const svgBlob = new Blob([sizedSvg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = reject
      image.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = baseW * scale
    canvas.height = baseH * scale
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D unavailable')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('PNG export failed'))),
        'image/png',
      )
    })
    const buf = await pngBlob.arrayBuffer()
    return new Uint8Array(buf)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function downloadPngFromSvg(
  svgMarkup: string,
  filename: string,
  scale = 3,
): Promise<void> {
  const bytes = await renderSvgToPngBytes(svgMarkup, scale)
  const blob = new Blob([new Uint8Array(bytes)], { type: 'image/png' })
  const pngUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = pngUrl
  a.download = filename.endsWith('.png') ? filename : `${filename}.png`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(pngUrl), 1500)
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const chars = Array.from(text.trim())
  const lines: string[] = []
  let current = ''
  for (let i = 0; i < chars.length; i++) {
    const next = current + chars[i]
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current)
      current = chars[i]
      if (lines.length === maxLines - 1) {
        let rest = current + chars.slice(i + 1).join('')
        while (
          rest.length > 1 &&
          ctx.measureText(`${rest}…`).width > maxWidth
        ) {
          rest = rest.slice(0, -1)
        }
        lines.push(rest.length < chars.length - i ? `${rest}…` : rest)
        return lines
      }
    } else {
      current = next
    }
  }
  if (current) lines.push(current)
  return lines
}

/**
 * Compose a polished vertical promotional poster PNG card (750 x 1060) with
 * brand header, title, guide copy, high-res QR code, and short code badge.
 */
export async function downloadPosterPng(options: {
  title: string
  subtitle?: string
  guideText: string
  badgeText: string
  code: string
  shortUrl: string
  qrSvg: string
  accentColor?: string
  filename: string
}): Promise<void> {
  const W = 750
  const H = 1060
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const accent =
    options.accentColor && options.accentColor.toUpperCase() !== '#FFFFFF'
      ? options.accentColor
      : '#1FA97C'
  const headerColor =
    accent.toUpperCase() === '#1F2329' ? '#1FA97C' : accent

  // Outer canvas background
  ctx.fillStyle = '#F2F3F5'
  ctx.fillRect(0, 0, W, H)

  // Main rounded card
  const cardX = 48
  const cardY = 48
  const cardW = W - 96
  const cardH = H - 96

  ctx.save()
  ctx.shadowColor = 'rgba(15, 23, 42, 0.08)'
  ctx.shadowBlur = 32
  ctx.shadowOffsetY = 12
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 36)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()
  ctx.restore()

  // Clip inside card
  ctx.save()
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 36)
  ctx.clip()

  // Brand header band
  const headerH = 264
  ctx.fillStyle = headerColor
  ctx.fillRect(cardX, cardY, cardW, headerH)

  // Subtle decorative circles inside header
  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)'
  ctx.beginPath()
  ctx.arc(cardX + cardW - 44, cardY + 38, 118, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cardX + 36, cardY + headerH - 12, 82, 0, Math.PI * 2)
  ctx.fill()

  const fontSans =
    "'Helvetica Neue', Helvetica, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', Arial, sans-serif"

  // Mode badge pill
  ctx.font = `600 20px ${fontSans}`
  const badgePadX = 18
  const badgeW = ctx.measureText(options.badgeText).width + badgePadX * 2
  const badgeX = cardX + (cardW - badgeW) / 2
  const badgeY = cardY + 42
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, 38, 19)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
  ctx.fill()
  ctx.fillStyle = '#FFFFFF'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(options.badgeText, W / 2, badgeY + 19)

  // Title (up to 2 lines)
  ctx.font = `700 36px ${fontSans}`
  ctx.fillStyle = '#FFFFFF'
  const titleLines = wrapLines(ctx, options.title, cardW - 88, 2)
  const titleStartY = titleLines.length === 1 ? cardY + 138 : cardY + 118
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, W / 2, titleStartY + idx * 48)
  })

  // Optional subtitle
  if (options.subtitle && options.subtitle.trim()) {
    ctx.font = `400 21px ${fontSans}`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)'
    const subLines = wrapLines(ctx, options.subtitle, cardW - 104, 1)
    ctx.fillText(subLines[0] ?? '', W / 2, cardY + 224)
  }

  // Render QR SVG onto poster
  const vbMatch = options.qrSvg.match(/viewBox="0 0 (\d+) (\d+)"/)
  const baseW = vbMatch ? Number(vbMatch[1]) : 360
  const baseH = vbMatch ? Number(vbMatch[2]) : 360
  const sizedSvg = options.qrSvg
    .replace('width="100%"', `width="${baseW}"`)
    .replace('height="100%"', `height="${baseH}"`)
  const svgBlob = new Blob([sizedSvg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = reject
      image.src = url
    })
    const qrBoxSize = 440
    const aspect = baseH / baseW
    const drawW = qrBoxSize
    const drawH = Math.min(480, Math.round(drawW * aspect))
    const qrX = (W - drawW) / 2
    const qrY = cardY + headerH + 48

    // Soft QR frame
    drawRoundedRect(ctx, qrX - 20, qrY - 20, drawW + 40, drawH + 40, 28)
    ctx.fillStyle = '#F7F8FA'
    ctx.fill()

    ctx.drawImage(img, qrX, qrY, drawW, drawH)

    // Guide copy
    const guideY = qrY + drawH + 62
    ctx.font = `600 24px ${fontSans}`
    ctx.fillStyle = '#1F2329'
    ctx.textAlign = 'center'
    ctx.fillText(options.guideText, W / 2, guideY)

    // Short code pill
    const codeLabel = `/r/${options.code}`
    ctx.font = `600 20px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
    const pillW = Math.min(cardW - 96, ctx.measureText(codeLabel).width + 44)
    const pillX = (W - pillW) / 2
    const pillY = guideY + 34
    drawRoundedRect(ctx, pillX, pillY, pillW, 40, 20)
    ctx.fillStyle = 'rgba(132, 197, 106, 0.16)'
    ctx.fill()
    ctx.fillStyle = '#347D1A'
    ctx.fillText(codeLabel, W / 2, pillY + 20)

    // Truncated full URL footer
    ctx.font = `400 17px ${fontSans}`
    ctx.fillStyle = '#8F959E'
    const urlLine = wrapLines(ctx, options.shortUrl, cardW - 96, 1)[0] ?? ''
    ctx.fillText(urlLine, W / 2, cardY + cardH - 36)
  } finally {
    URL.revokeObjectURL(url)
  }

  ctx.restore()

  const pngUrl = canvas.toDataURL('image/png')
  const a = document.createElement('a')
  a.href = pngUrl
  a.download = options.filename.endsWith('.png')
    ? options.filename
    : `${options.filename}.png`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}
