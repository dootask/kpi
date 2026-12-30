import { PDFDocument } from 'pdf-lib'
import * as pdfjsLib from 'pdfjs-dist'
import type { TextItem } from 'pdfjs-dist/types/src/display/api'

const CJK_FONT_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Helvetica Neue", Arial, sans-serif'

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load image'))
    img.src = src
  })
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

async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  quality = 0.92,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode JPEG'))
          return
        }
        blob
          .arrayBuffer()
          .then((ab) => resolve(new Uint8Array(ab)))
          .catch(reject)
      },
      'image/jpeg',
      quality,
    )
  })
}

/**
 * Optionally knocks out bright white background pixels on scanned signatures/stamps
 * so they overlay cleanly on PDF documents.
 */
export async function removeWhiteBackground(
  dataUrl: string,
  threshold = 238,
): Promise<string> {
  const img = await loadImageElement(dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, img.naturalWidth || img.width)
  canvas.height = Math.max(1, img.naturalHeight || img.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = imgData.data
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]
    const g = d[i + 1]
    const b = d[i + 2]
    if (r >= threshold && g >= threshold && b >= threshold) {
      d[i + 3] = 0
    }
  }
  ctx.putImageData(imgData, 0, 0)
  return canvas.toDataURL('image/png')
}

export interface SignaturePlacement {
  imageDataUrl: string
  /** Normalized 0..1 from top-left of page */
  xRatio: number
  yRatio: number
  /** Normalized width relative to page width (0.05..0.85) */
  widthRatio: number
  /** 1-based page numbers to apply to */
  targetPages: number[]
}

export async function applySignatureLocal(
  bytes: Uint8Array,
  placement: SignaturePlacement,
): Promise<{ bytes: Uint8Array; pageCount: number; signedCount: number }> {
  const doc = await PDFDocument.load(bytes)
  const img = await loadImageElement(placement.imageDataUrl)
  const normCanvas = document.createElement('canvas')
  normCanvas.width = Math.max(1, img.naturalWidth || img.width)
  normCanvas.height = Math.max(1, img.naturalHeight || img.height)
  const nctx = normCanvas.getContext('2d')!
  nctx.drawImage(img, 0, 0)
  const pngBytes = await canvasToPngBytes(normCanvas)
  const embedded = await doc.embedPng(pngBytes)

  const aspect = normCanvas.height / Math.max(1, normCanvas.width)
  const pages = doc.getPages()
  const targetSet = new Set(placement.targetPages)
  let signedCount = 0

  pages.forEach((page, idx) => {
    const pageNum = idx + 1
    if (!targetSet.has(pageNum)) return
    const { width: pageW, height: pageH } = page.getSize()
    const drawW = Math.max(18, pageW * placement.widthRatio)
    const drawH = drawW * aspect
    const x = pageW * placement.xRatio
    // Top-down yRatio -> PDF bottom-up Y
    const y = pageH - pageH * placement.yRatio - drawH
    page.drawImage(embedded, {
      x,
      y,
      width: drawW,
      height: drawH,
    })
    signedCount += 1
  })

  return {
    bytes: await doc.save(),
    pageCount: pages.length,
    signedCount,
  }
}

/* -------------------------------------------------------------------------- */
/*  Header, Footer & Auto Page Numbering (CJK-safe high-DPI canvas stamping)  */
/* -------------------------------------------------------------------------- */

export interface HeaderFooterConfig {
  headerLeft: string
  headerCenter: string
  headerRight: string
  footerLeft: string
  footerCenter: string
  footerRight: string
  startPageNumber: number
  skipFirstPage: boolean
  fontSize: number
  color: string
  marginY: number // pt from top/bottom edge
  marginX: number // pt from left/right edge
}

export function resolveHeaderFooterText(
  tpl: string,
  displayPageNum: number,
  displayTotal: number,
): string {
  return tpl
    .replace(/\{page\}/gi, String(displayPageNum))
    .replace(/\{total\}/gi, String(displayTotal))
    .trim()
}

function rasterizeSingleLine(
  text: string,
  fontSizePt: number,
  color: string,
): { canvas: HTMLCanvasElement; widthPt: number; heightPt: number } {
  const dpr = 3
  const mCanvas = document.createElement('canvas')
  const mCtx = mCanvas.getContext('2d')!
  mCtx.font = `500 ${fontSizePt * dpr}px ${CJK_FONT_STACK}`
  const textW = Math.max(4, mCtx.measureText(text).width)
  const padX = fontSizePt * dpr * 0.25
  const padY = fontSizePt * dpr * 0.25
  const lineH = fontSizePt * dpr * 1.3

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(8, Math.ceil(textW + padX * 2))
  canvas.height = Math.max(8, Math.ceil(lineH + padY * 2))
  const ctx = canvas.getContext('2d')!
  ctx.font = `500 ${fontSizePt * dpr}px ${CJK_FONT_STACK}`
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, canvas.width / 2, canvas.height / 2)

  return {
    canvas,
    widthPt: canvas.width / dpr,
    heightPt: canvas.height / dpr,
  }
}

export function drawHeaderFooterPreviewOnCanvas(
  baseCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  pageWidthPt: number,
  pageHeightPt: number,
  pageNumber: number,
  totalPages: number,
  cfg: HeaderFooterConfig,
): void {
  targetCanvas.width = baseCanvas.width
  targetCanvas.height = baseCanvas.height
  const ctx = targetCanvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height)
  ctx.drawImage(baseCanvas, 0, 0)

  if (cfg.skipFirstPage && pageNumber === 1) return

  const effectiveTotal = Math.max(
    1,
    totalPages - (cfg.skipFirstPage ? 1 : 0),
  )
  const effectiveIndex = pageNumber - (cfg.skipFirstPage ? 1 : 0)
  const displayPage = cfg.startPageNumber + effectiveIndex - 1
  const displayTotal = cfg.startPageNumber + effectiveTotal - 1

  const scaleX = targetCanvas.width / Math.max(1, pageWidthPt)
  const scaleY = targetCanvas.height / Math.max(1, pageHeightPt)

  const slots: Array<{
    text: string
    v: 'top' | 'bottom'
    h: 'left' | 'center' | 'right'
  }> = [
    { text: cfg.headerLeft, v: 'top', h: 'left' },
    { text: cfg.headerCenter, v: 'top', h: 'center' },
    { text: cfg.headerRight, v: 'top', h: 'right' },
    { text: cfg.footerLeft, v: 'bottom', h: 'left' },
    { text: cfg.footerCenter, v: 'bottom', h: 'center' },
    { text: cfg.footerRight, v: 'bottom', h: 'right' },
  ]

  for (const slot of slots) {
    const resolved = resolveHeaderFooterText(
      slot.text,
      displayPage,
      displayTotal,
    )
    if (!resolved) continue
    const stamp = rasterizeSingleLine(resolved, cfg.fontSize, cfg.color)
    const drawW = stamp.widthPt * scaleX
    const drawH = stamp.heightPt * scaleY

    let xPt = cfg.marginX
    if (slot.h === 'center') {
      xPt = (pageWidthPt - stamp.widthPt) / 2
    } else if (slot.h === 'right') {
      xPt = pageWidthPt - cfg.marginX - stamp.widthPt
    }

    const yPt =
      slot.v === 'top'
        ? cfg.marginY
        : pageHeightPt - cfg.marginY - stamp.heightPt

    ctx.drawImage(stamp.canvas, xPt * scaleX, yPt * scaleY, drawW, drawH)
  }
}

export async function applyHeaderFooterLocal(
  bytes: Uint8Array,
  cfg: HeaderFooterConfig,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const doc = await PDFDocument.load(bytes)
  const pages = doc.getPages()
  const totalPages = pages.length
  const effectiveTotal = Math.max(
    1,
    totalPages - (cfg.skipFirstPage ? 1 : 0),
  )

  for (let i = 0; i < totalPages; i += 1) {
    const pageNumber = i + 1
    if (cfg.skipFirstPage && pageNumber === 1) continue

    const effectiveIndex = pageNumber - (cfg.skipFirstPage ? 1 : 0)
    const displayPage = cfg.startPageNumber + effectiveIndex - 1
    const displayTotal = cfg.startPageNumber + effectiveTotal - 1

    const page = pages[i]
    const { width: pageW, height: pageH } = page.getSize()

    const slots: Array<{
      text: string
      v: 'top' | 'bottom'
      h: 'left' | 'center' | 'right'
    }> = [
      { text: cfg.headerLeft, v: 'top', h: 'left' },
      { text: cfg.headerCenter, v: 'top', h: 'center' },
      { text: cfg.headerRight, v: 'top', h: 'right' },
      { text: cfg.footerLeft, v: 'bottom', h: 'left' },
      { text: cfg.footerCenter, v: 'bottom', h: 'center' },
      { text: cfg.footerRight, v: 'bottom', h: 'right' },
    ]

    for (const slot of slots) {
      const resolved = resolveHeaderFooterText(
        slot.text,
        displayPage,
        displayTotal,
      )
      if (!resolved) continue
      const stamp = rasterizeSingleLine(resolved, cfg.fontSize, cfg.color)
      const pngBytes = await canvasToPngBytes(stamp.canvas)
      const embedded = await doc.embedPng(pngBytes)

      let x = cfg.marginX
      if (slot.h === 'center') {
        x = (pageW - stamp.widthPt) / 2
      } else if (slot.h === 'right') {
        x = pageW - cfg.marginX - stamp.widthPt
      }
      // PDF Y is bottom-up
      const y =
        slot.v === 'top'
          ? pageH - cfg.marginY - stamp.heightPt
          : cfg.marginY

      page.drawImage(embedded, {
        x,
        y,
        width: stamp.widthPt,
        height: stamp.heightPt,
      })
    }
  }

  return { bytes: await doc.save(), pageCount: totalPages }
}

/* -------------------------------------------------------------------------- */
/*  PDF Text Extraction (Structured Paragraphs for TXT / Markdown)            */
/* -------------------------------------------------------------------------- */

export interface ExtractedPageText {
  pageNumber: number
  text: string
  charCount: number
}

export async function extractPdfTextLocal(
  bytes: Uint8Array,
): Promise<ExtractedPageText[]> {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() })
  const pdf = await loadingTask.promise
  const pages: ExtractedPageText[] = []

  try {
    for (let p = 1; p <= pdf.numPages; p += 1) {
      const page = await pdf.getPage(p)
      const content = await page.getTextContent()

      const textItems = content.items.filter(
        (it): it is TextItem => 'str' in it && typeof it.str === 'string',
      )

      // Group items into visual lines by baseline Y
      interface LineBucket {
        y: number
        height: number
        parts: Array<{ x: number; w: number; str: string }>
      }
      const lines: LineBucket[] = []

      for (const item of textItems) {
        if (!item.str) continue
        const x = item.transform[4]
        const y = item.transform[5]
        const h = Math.max(8, Math.abs(item.height) || Math.abs(item.transform[3]) || 12)
        const tol = Math.max(3, h * 0.45)

        let bucket = lines.find((l) => Math.abs(l.y - y) <= tol)
        if (!bucket) {
          bucket = { y, height: h, parts: [] }
          lines.push(bucket)
        }
        bucket.height = Math.max(bucket.height, h)
        bucket.parts.push({ x, w: item.width || 0, str: item.str })
      }

      // Sort top-to-bottom (higher PDF Y first)
      lines.sort((a, b) => b.y - a.y)

      const outLines: string[] = []
      let prevY: number | null = null
      let prevH = 12

      for (const line of lines) {
        line.parts.sort((a, b) => a.x - b.x)
        let joined = ''
        for (let i = 0; i < line.parts.length; i += 1) {
          const cur = line.parts[i]
          if (i > 0) {
            const prev = line.parts[i - 1]
            const gap = cur.x - (prev.x + prev.w)
            if (gap > Math.max(2, line.height * 0.25) && !joined.endsWith(' ') && !cur.str.startsWith(' ')) {
              joined += ' '
            }
          }
          joined += cur.str
        }
        const cleaned = joined.replace(/\s+/g, ' ').trim()
        if (!cleaned) continue

        if (prevY !== null) {
          const dy = prevY - line.y
          if (dy > prevH * 1.75) {
            outLines.push('')
          }
        }
        outLines.push(cleaned)
        prevY = line.y
        prevH = line.height
      }

      const finalText = outLines.join('\n').trim()
      pages.push({
        pageNumber: p,
        text: finalText,
        charCount: finalText.length,
      })
      page.cleanup()
    }
  } finally {
    await pdf.destroy()
  }

  return pages
}

/* -------------------------------------------------------------------------- */
/*  True PDF Redaction (Manual & Auto-Keyword Locate + High-DPI Rasterize)    */
/* -------------------------------------------------------------------------- */

export interface RedactionBox {
  id: string
  pageNumber: number // 1-based
  /** Normalized 0..1 coordinates from top-left of rendered page */
  x: number
  y: number
  w: number
  h: number
  source: 'manual' | 'keyword'
  label?: string
}

/**
 * Finds normalized 0..1 bounding boxes matching a keyword or regex across
 * specified PDF pages using pdfjs-dist text item transforms.
 */
export async function locateKeywordBoxesInPdf(
  bytes: Uint8Array,
  pattern: string | RegExp,
  targetPageNumber?: number, // omit to scan all pages
): Promise<RedactionBox[]> {
  const regex =
    pattern instanceof RegExp
      ? new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`)
      : new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')

  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() })
  const pdf = await loadingTask.promise
  const boxes: RedactionBox[] = []

  try {
    const startPage = targetPageNumber ?? 1
    const endPage = targetPageNumber ?? pdf.numPages

    for (let p = startPage; p <= endPage; p += 1) {
      if (p < 1 || p > pdf.numPages) continue
      const page = await pdf.getPage(p)
      const vp = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      const textItems = content.items.filter(
        (it): it is TextItem => 'str' in it && typeof it.str === 'string' && it.str.length > 0,
      )

      // Group items into lines so multi-span matches (e.g. phone numbers split across text runs) also match!
      interface Span {
        str: string
        x: number
        y: number
        w: number
        h: number
      }
      interface Line {
        y: number
        spans: Span[]
      }
      const lines: Line[] = []

      for (const item of textItems) {
        const tx = pdfjsLib.Util.transform(vp.transform, item.transform)
        const fontHeight = Math.max(8, Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 12)
        const x = tx[4]
        const baselineY = tx[5]
        const w = Math.max(2, item.width * vp.scale)
        const topY = baselineY - fontHeight * 0.88

        let line = lines.find((l) => Math.abs(l.y - baselineY) <= Math.max(3, fontHeight * 0.45))
        if (!line) {
          line = { y: baselineY, spans: [] }
          lines.push(line)
        }
        line.spans.push({ str: item.str, x, y: topY, w, h: fontHeight * 1.15 })
      }

      for (const line of lines) {
        line.spans.sort((a, b) => a.x - b.x)
        // Build combined line string with char -> span geometry mapping
        let fullStr = ''
        const charRects: Array<{ x1: number; x2: number; y1: number; y2: number }> = []

        for (const sp of line.spans) {
          const len = Math.max(1, sp.str.length)
          const charW = sp.w / len
          for (let ci = 0; ci < sp.str.length; ci += 1) {
            fullStr += sp.str[ci]
            charRects.push({
              x1: sp.x + ci * charW,
              x2: sp.x + (ci + 1) * charW,
              y1: sp.y,
              y2: sp.y + sp.h,
            })
          }
        }

        regex.lastIndex = 0
        let m: RegExpExecArray | null
        while ((m = regex.exec(fullStr)) !== null) {
          const matchText = m[0]
          if (!matchText) {
            regex.lastIndex += 1
            continue
          }
          const startIdx = m.index
          const endIdx = Math.min(charRects.length - 1, startIdx + matchText.length - 1)
          let minX = Infinity
          let minY = Infinity
          let maxX = -Infinity
          let maxY = -Infinity
          for (let i = startIdx; i <= endIdx; i += 1) {
            const r = charRects[i]
            if (!r) continue
            minX = Math.min(minX, r.x1)
            minY = Math.min(minY, r.y1)
            maxX = Math.max(maxX, r.x2)
            maxY = Math.max(maxY, r.y2)
          }
          if (!Number.isFinite(minX)) continue

          const padX = 2.5
          const padY = 1.5
          const nx = Math.max(0, (minX - padX) / vp.width)
          const ny = Math.max(0, (minY - padY) / vp.height)
          const nw = Math.min(1 - nx, (maxX - minX + padX * 2) / vp.width)
          const nh = Math.min(1 - ny, (maxY - minY + padY * 2) / vp.height)

          boxes.push({
            id: `rd-${p}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            pageNumber: p,
            x: nx,
            y: ny,
            w: Math.max(0.01, nw),
            h: Math.max(0.01, nh),
            source: 'keyword',
            label: matchText.slice(0, 24),
          })
        }
      }

      page.cleanup()
    }
  } finally {
    await pdf.destroy()
  }

  return boxes
}

/**
 * True irreversible redaction:
 * - Pages without redaction boxes are copied losslessly from the original PDF.
 * - Pages WITH redaction boxes are rendered at high DPI onto a Canvas, stamped with
 *   solid opaque black rectangles, and embedded as fresh image-only pages in pdf-lib
 *   so zero underlying sensitive text can ever be selected, copied, or recovered.
 */
export async function applyTrueRedactionLocal(
  bytes: Uint8Array,
  boxes: RedactionBox[],
  renderScale = 2.2,
): Promise<{ bytes: Uint8Array; pageCount: number; redactedPages: number }> {
  const byPage = new Map<number, RedactionBox[]>()
  for (const b of boxes) {
    const list = byPage.get(b.pageNumber) ?? []
    list.push(b)
    byPage.set(b.pageNumber, list)
  }

  const srcDoc = await PDFDocument.load(bytes)
  const outDoc = await PDFDocument.create()
  const totalPages = srcDoc.getPageCount()

  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() })
  const pdfJsDoc = await loadingTask.promise
  let redactedPages = 0

  try {
    for (let i = 0; i < totalPages; i += 1) {
      const pageNum = i + 1
      const pageBoxes = byPage.get(pageNum)

      if (!pageBoxes || pageBoxes.length === 0) {
        const [copied] = await outDoc.copyPages(srcDoc, [i])
        outDoc.addPage(copied)
        continue
      }

      // Render page to high-DPI canvas & burn solid black redaction boxes into pixels
      const jsPage = await pdfJsDoc.getPage(pageNum)
      const baseVp = jsPage.getViewport({ scale: 1 })
      const vp = jsPage.getViewport({ scale: renderScale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(vp.width))
      canvas.height = Math.max(1, Math.round(vp.height))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await jsPage.render({ canvasContext: ctx, viewport: vp, canvas }).promise

      ctx.fillStyle = '#000000'
      for (const box of pageBoxes) {
        const rx = Math.floor(box.x * canvas.width)
        const ry = Math.floor(box.y * canvas.height)
        const rw = Math.ceil(box.w * canvas.width)
        const rh = Math.ceil(box.h * canvas.height)
        ctx.fillRect(rx, ry, rw, rh)
      }

      const jpgBytes = await canvasToJpegBytes(canvas, 0.92)
      const embedded = await outDoc.embedJpg(jpgBytes)
      const newPage = outDoc.addPage([baseVp.width, baseVp.height])
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: baseVp.width,
        height: baseVp.height,
      })
      jsPage.cleanup()
      redactedPages += 1
    }
  } finally {
    await pdfJsDoc.destroy()
  }

  return {
    bytes: await outDoc.save(),
    pageCount: totalPages,
    redactedPages,
  }
}

/* -------------------------------------------------------------------------- */
/*  PDF Metadata Read / Edit / Privacy Scrub (Local Zero-Upload via pdf-lib)  */
/* -------------------------------------------------------------------------- */

export interface PdfMetadataFields {
  title: string
  author: string
  subject: string
  keywords: string
  creator: string
  producer: string
  creationDate: string
  modificationDate: string
  pageCount: number
}

export async function readPdfMetadataLocal(
  bytes: Uint8Array,
): Promise<PdfMetadataFields> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const created = doc.getCreationDate()
  const modified = doc.getModificationDate()
  return {
    title: doc.getTitle() ?? '',
    author: doc.getAuthor() ?? '',
    subject: doc.getSubject() ?? '',
    keywords: doc.getKeywords() ?? '',
    creator: doc.getCreator() ?? '',
    producer: doc.getProducer() ?? '',
    creationDate: created ? created.toISOString() : '',
    modificationDate: modified ? modified.toISOString() : '',
    pageCount: doc.getPageCount(),
  }
}

export async function writePdfMetadataLocal(
  bytes: Uint8Array,
  fields: {
    title: string
    author: string
    subject: string
    keywords: string
    creator: string
    producer: string
    scrubDates?: boolean
  },
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  doc.setTitle(fields.title.trim())
  doc.setAuthor(fields.author.trim())
  doc.setSubject(fields.subject.trim())
  const kwList = fields.keywords
    .split(/[,，;；]+/)
    .map((k) => k.trim())
    .filter(Boolean)
  doc.setKeywords(kwList)
  doc.setCreator(fields.creator.trim())
  doc.setProducer(fields.producer.trim())
  if (fields.scrubDates) {
    const epoch = new Date(0)
    doc.setCreationDate(epoch)
    doc.setModificationDate(epoch)
  } else {
    doc.setModificationDate(new Date())
  }
  return {
    bytes: await doc.save({ useObjectStreams: true }),
    pageCount: doc.getPageCount(),
  }
}
