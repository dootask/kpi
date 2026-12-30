// 前端 Canvas 图片预处理：替代原服务端 sharp 压缩与透明像素检测。
// - 仅对 PNG / JPEG / WebP 位图做处理（不动 GIF 动图与非位图附件）
// - 超大图片等比缩放到 2560px 以内；优先采用体积更小的编码，若压缩后反而更大则保留原图
// - 扫描 alpha 通道判定是否含透明像素（transparent），用于渲染棋盘格背景

const MAX_DIMENSION = 2560
const RASTER_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp'])

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new window.Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('decode failed'))
    }
    img.src = url
  })
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), mime, quality)
  })
}

function hasTransparentPixel(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  try {
    const { data } = ctx.getImageData(0, 0, w, h)
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) return true
    }
  } catch {
    // 忽略读取异常
  }
  return false
}

export interface PreparedUpload {
  file: File
  transparent: boolean
}

export async function prepareFileForUpload(file: File): Promise<PreparedUpload> {
  if (!RASTER_MIMES.has(file.type)) {
    return { file, transparent: false }
  }
  try {
    const img = await loadImage(file)
    const srcW = img.naturalWidth || img.width
    const srcH = img.naturalHeight || img.height
    if (!srcW || !srcH) return { file, transparent: false }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH))
    const dstW = Math.max(1, Math.round(srcW * scale))
    const dstH = Math.max(1, Math.round(srcH * scale))

    const canvas = document.createElement('canvas')
    canvas.width = dstW
    canvas.height = dstH
    const ctx = canvas.getContext('2d')
    if (!ctx) return { file, transparent: false }

    ctx.drawImage(img, 0, 0, dstW, dstH)

    const mayHaveAlpha = file.type === 'image/png' || file.type === 'image/webp'
    const transparent = mayHaveAlpha ? hasTransparentPixel(ctx, dstW, dstH) : false

    // 仅在需要缩放或较大文件（> 256KB）时尝试重新编码
    const needsResize = scale < 1
    if (!needsResize && file.size <= 256 * 1024) {
      return { file, transparent }
    }

    const targetMime =
      file.type === 'image/jpeg'
        ? 'image/jpeg'
        : file.type === 'image/webp'
          ? 'image/webp'
          : transparent
            ? 'image/png'
            : 'image/webp'
    const quality = targetMime === 'image/png' ? undefined : 0.88
    const blob = await canvasToBlob(canvas, targetMime, quality)
    if (!blob || (!needsResize && blob.size >= file.size)) {
      return { file, transparent }
    }

    const ext =
      targetMime === 'image/jpeg'
        ? '.jpg'
        : targetMime === 'image/webp'
          ? '.webp'
          : '.png'
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image'
    const nextFile = new File([blob], `${baseName}${ext}`, {
      type: targetMime,
      lastModified: file.lastModified,
    })
    return { file: nextFile, transparent }
  } catch {
    return { file, transparent: false }
  }
}
