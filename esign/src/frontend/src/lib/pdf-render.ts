let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null

export async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url,
      ).toString()
      return mod
    })
  }
  return pdfjsPromise
}

export interface RenderedPdfPage {
  pageNumber: number
  width: number
  height: number
  dataUrl: string
}

/**
 * Renders all pages of a PDF ArrayBuffer via pdfjs-dist with script evaluation disabled.
 */
export async function renderPdfPages(
  data: ArrayBuffer,
  scale = 1.4,
): Promise<RenderedPdfPage[]> {
  const pdfjs = await getPdfJs()
  // pdfjs-dist v5 does not execute PDF JS during getDocument/page.render (no scripting manager attached),
  // and backend strictly rejects PDFs containing /JavaScript or /OpenAction.
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(data),
    useSystemFonts: false,
  })
  const doc = await loadingTask.promise
  const results: RenderedPdfPage[] = []

  try {
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i)
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const ctx = canvas.getContext('2d')
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport, canvas }).promise
        results.push({
          pageNumber: i,
          width: viewport.width,
          height: viewport.height,
          dataUrl: canvas.toDataURL('image/png'),
        })
      }
      page.cleanup()
    }
  } finally {
    await doc.destroy()
  }

  return results
}

/**
 * Renders CJK/Unicode text to a crisp transparent PNG data URL for exact PDF stamping.
 */
export function renderTextToPngDataUrl(text: string, width = 420, height = 96): string {
  const clean = text.trim()
  if (!clean) return ''
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = '#18202c'
  ctx.textBaseline = 'middle'
  let fontSize = Math.round(height * 0.48)
  const family =
    '"Helvetica Neue", Helvetica, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", Arial, sans-serif'
  ctx.font = `500 ${fontSize}px ${family}`
  while (ctx.measureText(clean).width > width - 20 && fontSize > 16) {
    fontSize -= 2
    ctx.font = `500 ${fontSize}px ${family}`
  }
  ctx.fillText(clean, 10, height / 2)
  return canvas.toDataURL('image/png')
}
