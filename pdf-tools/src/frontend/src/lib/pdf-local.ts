import { PDFDocument, degrees } from 'pdf-lib'
import * as pdfjsLib from 'pdfjs-dist'
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { WatermarkLayout } from './api'

// Configure locally bundled pdf.js worker (zero external CDN dependencies)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl

export interface PageThumbnail {
  pageIndex: number // 0-based original page index
  pageNumber: number // 1-based original page number
  width: number
  height: number
  dataUrl: string
}

export async function getPdfPageCount(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  return doc.getPageCount()
}

export async function renderPdfThumbnails(
  bytes: Uint8Array,
  targetWidth = 220,
  signal?: AbortSignal,
): Promise<PageThumbnail[]> {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() })
  const pdf = await loadingTask.promise
  const results: PageThumbnail[] = []

  try {
    for (let i = 1; i <= pdf.numPages; i += 1) {
      if (signal?.aborted) break
      const page = await pdf.getPage(i)
      const baseVp = page.getViewport({ scale: 1 })
      const scale = Math.min(1.5, Math.max(0.25, targetWidth / baseVp.width))
      const vp = page.getViewport({ scale })

      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(vp.width))
      canvas.height = Math.max(1, Math.round(vp.height))
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise
      }
      results.push({
        pageIndex: i - 1,
        pageNumber: i,
        width: baseVp.width,
        height: baseVp.height,
        dataUrl: canvas.toDataURL('image/jpeg', 0.82),
      })
      page.cleanup()
    }
  } finally {
    await pdf.destroy()
  }
  return results
}

export async function renderPdfPageToCanvas(
  bytes: Uint8Array,
  pageNumber: number,
  targetWidth: number,
): Promise<{ canvas: HTMLCanvasElement; widthPt: number; heightPt: number }> {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() })
  const pdf = await loadingTask.promise
  try {
    const safePage = Math.max(1, Math.min(pdf.numPages, pageNumber))
    const page = await pdf.getPage(safePage)
    const baseVp = page.getViewport({ scale: 1 })
    const scale = Math.max(0.3, targetWidth / baseVp.width)
    const vp = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(vp.width))
    canvas.height = Math.max(1, Math.round(vp.height))
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise
    }
    page.cleanup()
    return { canvas, widthPt: baseVp.width, heightPt: baseVp.height }
  } finally {
    await pdf.destroy()
  }
}

export async function organizePdfLocal(
  bytes: Uint8Array,
  items: Array<{ pageIndex: number; rotationDelta: number }>,
): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes)
  const out = await PDFDocument.create()
  const indices = items.map((it) => it.pageIndex)
  const copied = await out.copyPages(src, indices)

  copied.forEach((page, idx) => {
    const delta = items[idx].rotationDelta
    if (delta !== 0) {
      const current = page.getRotation().angle
      page.setRotation(degrees((current + delta + 360) % 360))
    }
    out.addPage(page)
  })
  return out.save()
}

export async function mergePdfsLocal(
  buffers: Uint8Array[],
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const out = await PDFDocument.create()
  for (const buf of buffers) {
    const src = await PDFDocument.load(buf)
    const copied = await out.copyPages(src, src.getPageIndices())
    for (const p of copied) out.addPage(p)
  }
  const bytes = await out.save()
  return { bytes, pageCount: out.getPageCount() }
}

export async function splitExtractLocal(
  bytes: Uint8Array,
  pageNumbers: number[], // 1-based
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const src = await PDFDocument.load(bytes)
  const out = await PDFDocument.create()
  const zeroBased = pageNumbers.map((n) => n - 1)
  const copied = await out.copyPages(src, zeroBased)
  for (const p of copied) out.addPage(p)
  const result = await out.save()
  return { bytes: result, pageCount: out.getPageCount() }
}

export async function splitEveryPageLocal(
  bytes: Uint8Array,
): Promise<Array<{ pageNumber: number; bytes: Uint8Array }>> {
  const src = await PDFDocument.load(bytes)
  const total = src.getPageCount()
  const outputs: Array<{ pageNumber: number; bytes: Uint8Array }> = []
  for (let i = 0; i < total; i += 1) {
    const single = await PDFDocument.create()
    const [copied] = await single.copyPages(src, [i])
    single.addPage(copied)
    outputs.push({ pageNumber: i + 1, bytes: await single.save() })
  }
  return outputs
}

export interface WatermarkConfig {
  kind: 'text' | 'image'
  textContent: string
  imageDataUrl: string
  fontSize: number
  color: string
  opacity: number
  rotation: number // degrees, e.g. -30
  layout: WatermarkLayout
  scale: number // 0.05..0.9 for image width relative to page width
  tileGap: number // spacing in pt
}

const CJK_FONT_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Helvetica Neue", Arial, sans-serif'

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load watermark image'))
    img.src = src
  })
}

/**
 * Rasterize text watermark onto a high-DPI offscreen canvas so Chinese/CJK/Unicode
 * characters render crisply in pdf-lib without requiring embedded multi-MB TTF fonts.
 */
function rasterizeTextStamp(
  text: string,
  fontSizePt: number,
  color: string,
): { canvas: HTMLCanvasElement; widthPt: number; heightPt: number } {
  const dpr = 3
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const safeLines = lines.length > 0 ? lines : [' ']

  const measureCanvas = document.createElement('canvas')
  const mctx = measureCanvas.getContext('2d')!
  mctx.font = `600 ${fontSizePt * dpr}px ${CJK_FONT_STACK}`

  let maxLineW = 1
  for (const line of safeLines) {
    maxLineW = Math.max(maxLineW, mctx.measureText(line).width)
  }
  const lineH = fontSizePt * dpr * 1.32
  const padX = fontSizePt * dpr * 0.35
  const padY = fontSizePt * dpr * 0.3

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(8, Math.ceil(maxLineW + padX * 2))
  canvas.height = Math.max(8, Math.ceil(lineH * safeLines.length + padY * 2))

  const ctx = canvas.getContext('2d')!
  ctx.font = `600 ${fontSizePt * dpr}px ${CJK_FONT_STACK}`
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  safeLines.forEach((line, idx) => {
    const y = padY + lineH * (idx + 0.5)
    ctx.fillText(line, canvas.width / 2, y)
  })

  return {
    canvas,
    widthPt: canvas.width / dpr,
    heightPt: canvas.height / dpr,
  }
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode PNG'))
        return
      }
      blob
        .arrayBuffer()
        .then((ab) => resolve(new Uint8Array(ab)))
        .catch(reject)
    }, 'image/png')
  })
}

async function normalizeImageToPngBytes(
  dataUrl: string,
): Promise<{ bytes: Uint8Array; width: number; height: number; img: HTMLImageElement }> {
  const img = await loadImageElement(dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, img.naturalWidth || img.width)
  canvas.height = Math.max(1, img.naturalHeight || img.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const bytes = await canvasToPngBytes(canvas)
  return { bytes, width: canvas.width, height: canvas.height, img }
}

function computeStampPositions(
  layout: WatermarkLayout,
  pageW: number,
  pageH: number,
  stampW: number,
  stampH: number,
  tileGap: number,
): Array<{ cx: number; cy: number }> {
  if (layout === 'tile') {
    const stepX = Math.max(60, stampW + tileGap)
    const stepY = Math.max(60, stampH + tileGap)
    const pts: Array<{ cx: number; cy: number }> = []
    let rowIdx = 0
    for (let y = -stepY * 0.5; y <= pageH + stepY; y += stepY) {
      const offsetX = rowIdx % 2 === 1 ? stepX * 0.5 : 0
      for (let x = -stepX * 0.5 + offsetX; x <= pageW + stepX; x += stepX) {
        pts.push({ cx: x, cy: y })
      }
      rowIdx += 1
    }
    return pts
  }

  const marginX = Math.max(36, stampW * 0.55)
  const marginY = Math.max(36, stampH * 0.55)
  const left = Math.min(pageW / 2, marginX)
  const right = Math.max(pageW / 2, pageW - marginX)
  const top = Math.min(pageH / 2, marginY)
  const bottom = Math.max(pageH / 2, pageH - marginY)

  // Coordinates here are in top-down (canvas) space; caller maps to PDF bottom-up.
  const map: Record<Exclude<WatermarkLayout, 'tile'>, { cx: number; cy: number }> = {
    'top-left': { cx: left, cy: top },
    'top-center': { cx: pageW / 2, cy: top },
    'top-right': { cx: right, cy: top },
    'middle-left': { cx: left, cy: pageH / 2 },
    center: { cx: pageW / 2, cy: pageH / 2 },
    'middle-right': { cx: right, cy: pageH / 2 },
    'bottom-left': { cx: left, cy: bottom },
    'bottom-center': { cx: pageW / 2, cy: bottom },
    'bottom-right': { cx: right, cy: bottom },
  }
  return [map[layout]]
}

export async function applyWatermarkLocal(
  bytes: Uint8Array,
  cfg: WatermarkConfig,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const doc = await PDFDocument.load(bytes)
  const pages = doc.getPages()

  let stampPng: Uint8Array
  let baseStampW = 120
  let baseStampH = 40
  let isImage = false

  if (cfg.kind === 'image' && cfg.imageDataUrl) {
    const imgInfo = await normalizeImageToPngBytes(cfg.imageDataUrl)
    stampPng = imgInfo.bytes
    baseStampW = imgInfo.width
    baseStampH = imgInfo.height
    isImage = true
  } else {
    const text = cfg.textContent.trim()
    if (!text) throw new Error('Watermark text is empty')
    const r = rasterizeTextStamp(text, cfg.fontSize, cfg.color)
    stampPng = await canvasToPngBytes(r.canvas)
    baseStampW = r.widthPt
    baseStampH = r.heightPt
  }

  const embedded = await doc.embedPng(stampPng)
  // Canvas rotation +deg is clockwise; pdf-lib degrees(+deg) is counter-clockwise.
  const pdfAngleDeg = -cfg.rotation
  const rad = (pdfAngleDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)

  for (const page of pages) {
    const { width: pageW, height: pageH } = page.getSize()
    let drawW = baseStampW
    let drawH = baseStampH
    if (isImage) {
      drawW = Math.max(24, pageW * cfg.scale)
      drawH = drawW * (baseStampH / Math.max(1, baseStampW))
    }

    const positions = computeStampPositions(
      cfg.layout,
      pageW,
      pageH,
      drawW,
      drawH,
      cfg.tileGap,
    )

    for (const pos of positions) {
      const pdfCenterX = pos.cx
      const pdfCenterY = pageH - pos.cy
      // Compute bottom-left corner so image rotates cleanly around (pdfCenterX, pdfCenterY)
      const dx = -drawW / 2
      const dy = -drawH / 2
      const drawX = pdfCenterX + (dx * cos - dy * sin)
      const drawY = pdfCenterY + (dx * sin + dy * cos)

      page.drawImage(embedded, {
        x: drawX,
        y: drawY,
        width: drawW,
        height: drawH,
        rotate: degrees(pdfAngleDeg),
        opacity: cfg.opacity,
      })
    }
  }

  const outBytes = await doc.save()
  return { bytes: outBytes, pageCount: pages.length }
}

export async function drawWatermarkOverlayOnCanvas(
  baseCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  pageWidthPt: number,
  pageHeightPt: number,
  cfg: WatermarkConfig,
): Promise<void> {
  targetCanvas.width = baseCanvas.width
  targetCanvas.height = baseCanvas.height
  const ctx = targetCanvas.getContext('2d')
  if (!ctx) return

  ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height)
  ctx.drawImage(baseCanvas, 0, 0)

  const scaleX = targetCanvas.width / Math.max(1, pageWidthPt)
  const scaleY = targetCanvas.height / Math.max(1, pageHeightPt)

  let stampSource: HTMLCanvasElement | HTMLImageElement | null = null
  let stampWPt = 0
  let stampHPt = 0

  if (cfg.kind === 'image') {
    if (!cfg.imageDataUrl) return
    try {
      const img = await loadImageElement(cfg.imageDataUrl)
      stampSource = img
      stampWPt = Math.max(24, pageWidthPt * cfg.scale)
      stampHPt = stampWPt * ((img.naturalHeight || 1) / Math.max(1, img.naturalWidth || 1))
    } catch {
      return
    }
  } else {
    const text = cfg.textContent.trim()
    if (!text) return
    const r = rasterizeTextStamp(text, cfg.fontSize, cfg.color)
    stampSource = r.canvas
    stampWPt = r.widthPt
    stampHPt = r.heightPt
  }

  const positions = computeStampPositions(
    cfg.layout,
    pageWidthPt,
    pageHeightPt,
    stampWPt,
    stampHPt,
    cfg.tileGap,
  )

  const rad = (cfg.rotation * Math.PI) / 180
  const drawW = stampWPt * scaleX
  const drawH = stampHPt * scaleY

  ctx.save()
  ctx.globalAlpha = cfg.opacity
  for (const pos of positions) {
    ctx.save()
    ctx.translate(pos.cx * scaleX, pos.cy * scaleY)
    ctx.rotate(rad)
    ctx.drawImage(stampSource, -drawW / 2, -drawH / 2, drawW, drawH)
    ctx.restore()
  }
  ctx.restore()
}

export interface ConvertedPageImage {
  pageNumber: number
  blob: Blob
  dataUrl: string
  width: number
  height: number
}

export async function convertPdfToImagesLocal(
  bytes: Uint8Array,
  opts: {
    format: 'png' | 'jpeg'
    scale: number
    quality: number
    pageNumbers?: number[]
  },
): Promise<ConvertedPageImage[]> {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() })
  const pdf = await loadingTask.promise
  const pagesToRender =
    opts.pageNumbers && opts.pageNumbers.length > 0
      ? opts.pageNumbers
      : Array.from({ length: pdf.numPages }, (_, i) => i + 1)

  const mime = opts.format === 'jpeg' ? 'image/jpeg' : 'image/png'
  const out: ConvertedPageImage[] = []

  try {
    for (const pNum of pagesToRender) {
      if (pNum < 1 || pNum > pdf.numPages) continue
      const page = await pdf.getPage(pNum)
      const vp = page.getViewport({ scale: opts.scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(vp.width))
      canvas.height = Math.max(1, Math.round(vp.height))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Image export failed'))),
          mime,
          opts.format === 'jpeg' ? opts.quality : undefined,
        )
      })
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72)
      out.push({
        pageNumber: pNum,
        blob,
        dataUrl,
        width: canvas.width,
        height: canvas.height,
      })
      page.cleanup()
    }
  } finally {
    await pdf.destroy()
  }
  return out
}

async function fileToEmbeddableImage(
  file: File,
): Promise<{ kind: 'png' | 'jpg'; bytes: Uint8Array; width: number; height: number }> {
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImageElement(url)
    const width = img.naturalWidth || img.width
    const height = img.naturalHeight || img.height
    if (file.type === 'image/jpeg' || file.type === 'image/jpg') {
      return {
        kind: 'jpg',
        bytes: new Uint8Array(await file.arrayBuffer()),
        width,
        height,
      }
    }
    if (file.type === 'image/png') {
      return {
        kind: 'png',
        bytes: new Uint8Array(await file.arrayBuffer()),
        width,
        height,
      }
    }
    // Convert WebP or other browser-supported formats to PNG via canvas
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, width)
    canvas.height = Math.max(1, height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const pngBytes = await canvasToPngBytes(canvas)
    return { kind: 'png', bytes: pngBytes, width: canvas.width, height: canvas.height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function convertImagesToPdfLocal(
  files: File[],
  opts: {
    pageSize: 'fit' | 'a4-portrait' | 'a4-landscape'
    margin: 'none' | 'normal' | 'wide'
  },
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const doc = await PDFDocument.create()
  const marginPt =
    opts.margin === 'wide' ? 48 : opts.margin === 'normal' ? 24 : 0

  for (const file of files) {
    const info = await fileToEmbeddableImage(file)
    const img =
      info.kind === 'jpg'
        ? await doc.embedJpg(info.bytes)
        : await doc.embedPng(info.bytes)

    let pageW = info.width + marginPt * 2
    let pageH = info.height + marginPt * 2
    if (opts.pageSize === 'a4-portrait') {
      pageW = 595.28
      pageH = 841.89
    } else if (opts.pageSize === 'a4-landscape') {
      pageW = 841.89
      pageH = 595.28
    }

    const page = doc.addPage([pageW, pageH])
    const availW = Math.max(10, pageW - marginPt * 2)
    const availH = Math.max(10, pageH - marginPt * 2)
    const ratio = Math.min(availW / info.width, availH / info.height)
    const drawW = info.width * ratio
    const drawH = info.height * ratio
    const x = (pageW - drawW) / 2
    const y = (pageH - drawH) / 2

    page.drawImage(img, { x, y, width: drawW, height: drawH })
  }

  return { bytes: await doc.save(), pageCount: doc.getPageCount() }
}
