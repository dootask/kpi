/**
 * 现场照片真实 Canvas 水印绘制：
 * - 自动按最大边 1600px 缩放压缩（移动端极速上传）
 * - 在照片右下角真实烧录半透明深色水印块：点位名称 + 资产编号 + 精确时间戳 + 巡检人 + 留证标签
 * - 输出标准 JPEG File，供后端严格白名单校验落盘
 */

export interface WatermarkMeta {
  pointName: string
  pointCode: string
  inspectorName: string
  tag?: string
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function formatNowStamp(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('无法读取所选图片，请选择有效的 JPG / PNG / WebP 照片'))
    }
    img.src = url
  })
}

export async function burnPhotoWatermark(
  file: File,
  meta: WatermarkMeta,
): Promise<File> {
  const allowed = ['image/jpeg', 'image/png', 'image/webp']
  if (file.type && !allowed.includes(file.type.toLowerCase())) {
    throw new Error('仅支持上传 JPG、PNG、WebP 现场照片')
  }

  const img = await loadImageFromFile(file)
  const maxEdge = 1600
  let width = img.naturalWidth || img.width || 1200
  let height = img.naturalHeight || img.height || 900
  if (width > maxEdge || height > maxEdge) {
    const ratio = Math.min(maxEdge / width, maxEdge / height)
    width = Math.max(1, Math.round(width * ratio))
    height = Math.max(1, Math.round(height * ratio))
  }

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('当前浏览器不支持 Canvas 照片水印绘制')
  }

  ctx.drawImage(img, 0, 0, width, height)

  const stamp = formatNowStamp()
  const lines = [
    `${meta.tag || '现场巡检留证'} · ${meta.pointName}`,
    `编号：${meta.pointCode}  |  巡检人：${meta.inspectorName || '扫码巡检员'}`,
    `时间：${stamp}`,
  ]

  const baseSize = Math.max(13, Math.min(24, Math.round(width / 42)))
  const lineHeight = Math.round(baseSize * 1.42)
  const padX = Math.round(baseSize * 0.9)
  const padY = Math.round(baseSize * 0.65)
  const margin = Math.round(baseSize * 0.85)

  ctx.font = `600 ${baseSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`
  let maxTextW = 0
  for (let i = 0; i < lines.length; i += 1) {
    ctx.font =
      i === 0
        ? `700 ${baseSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`
        : `500 ${Math.round(baseSize * 0.88)}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`
    const w = ctx.measureText(lines[i]).width
    if (w > maxTextW) maxTextW = w
  }

  const boxW = Math.min(width - margin * 2, Math.ceil(maxTextW + padX * 2 + 8))
  const boxH = lineHeight * lines.length + padY * 2
  const boxX = Math.max(margin, width - boxW - margin)
  const boxY = Math.max(margin, height - boxH - margin)
  const radius = Math.round(baseSize * 0.55)

  // Draw rounded dark translucent badge
  ctx.save()
  ctx.fillStyle = 'rgba(15, 23, 42, 0.68)'
  ctx.beginPath()
  ctx.moveTo(boxX + radius, boxY)
  ctx.lineTo(boxX + boxW - radius, boxY)
  ctx.quadraticCurveTo(boxX + boxW, boxY, boxX + boxW, boxY + radius)
  ctx.lineTo(boxX + boxW, boxY + boxH - radius)
  ctx.quadraticCurveTo(
    boxX + boxW,
    boxY + boxH,
    boxX + boxW - radius,
    boxY + boxH,
  )
  ctx.lineTo(boxX + radius, boxY + boxH)
  ctx.quadraticCurveTo(boxX, boxY + boxH, boxX, boxY + boxH - radius)
  ctx.lineTo(boxX, boxY + radius)
  ctx.quadraticCurveTo(boxX, boxY, boxX + radius, boxY)
  ctx.closePath()
  ctx.fill()

  // Left brand green accent bar inside watermark badge
  ctx.fillStyle = '#84c56a'
  ctx.fillRect(boxX + 6, boxY + padY, 4, boxH - padY * 2)

  ctx.textBaseline = 'top'
  for (let i = 0; i < lines.length; i += 1) {
    ctx.font =
      i === 0
        ? `700 ${baseSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`
        : `500 ${Math.round(baseSize * 0.88)}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`
    ctx.fillStyle = i === 0 ? '#ffffff' : 'rgba(241, 245, 249, 0.92)'
    ctx.fillText(
      lines[i],
      boxX + padX + 8,
      boxY + padY + i * lineHeight,
      boxW - padX * 2 - 8,
    )
  }
  ctx.restore()

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b)
        else reject(new Error('生成水印图片失败'))
      },
      'image/jpeg',
      0.86,
    )
  })

  const baseName = (file.name || 'inspect-photo').replace(/\.[^.]+$/, '')
  return new File([blob], `${baseName}-wm.jpg`, { type: 'image/jpeg' })
}
