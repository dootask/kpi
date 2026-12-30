// 浏览器侧：把 export-doc 生成的 HTML 转成可下载 PDF，或唤起打印视图。
// 仅在事件回调里调用，html2canvas/jsPDF 动态 import（代码分割 + 不进 SSR/主包）。
//
// 为何用「隐藏 iframe(srcdoc)」承载待渲染 HTML，而非主文档 offscreen div：
//   Tailwind v4 的 preflight 会给主文档元素注入 oklch 颜色变量，html2canvas 解析 oklch 会抛错；
//   iframe 是干净文档（无 Tailwind），export-doc 的 CSS 全用 hex，故隔离渲染最稳。
import { triggerDownload } from '#/lib/download'
import { pick } from '#/lib/i18n'

// 在隐藏 iframe 中渲染 HTML，回调拿到其 .ps-doc 元素；用完即清理。
async function withRenderedDoc<T>(
  html: string,
  fn: (el: HTMLElement, win: Window) => Promise<T>,
): Promise<T> {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.cssText =
    'position:fixed;left:-10000px;top:0;width:820px;height:1200px;border:0;visibility:hidden;'
  document.body.appendChild(iframe)
  try {
    await new Promise<void>((resolve) => {
      iframe.addEventListener('load', () => resolve(), { once: true })
      iframe.srcdoc = html
    })
    const doc = iframe.contentDocument
    const win = iframe.contentWindow
    if (!doc || !win) throw new Error(pick('无法创建渲染文档', 'Failed to create render document'))
    // 给字体/布局一帧时间稳定。
    await new Promise((r) => setTimeout(r, 60))
    const el = doc.querySelector<HTMLElement>('.ps-doc')
    if (!el) throw new Error(pick('渲染文档结构异常', 'Render document structure error'))
    return await fn(el, win)
  } finally {
    iframe.remove()
  }
}

/** 把 HTML 文档转为 PDF 并触发下载（A4，多页自动分页）。 */
export async function htmlToPdf(html: string, filename: string): Promise<void> {
  const [{ default: html2canvas }, jspdf] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
  ])
  const { jsPDF } = jspdf
  await withRenderedDoc(html, async (el) => {
    // html2canvas 通过 el.ownerDocument（此处即 iframe 的干净文档）读取计算样式，
    // 故无需传 window；iframe 内全为 hex 颜色，规避主文档 Tailwind oklch 解析报错。
    const canvas = await html2canvas(el, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      width: el.scrollWidth,
      height: el.scrollHeight,
    })
    const imgData = canvas.toDataURL('image/jpeg', 0.92)
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' })
    const pageW = pdf.internal.pageSize.getWidth()
    const pageH = pdf.internal.pageSize.getHeight()
    const imgW = pageW
    const imgH = (canvas.height * imgW) / canvas.width
    let heightLeft = imgH
    let position = 0
    pdf.addImage(imgData, 'JPEG', 0, position, imgW, imgH)
    heightLeft -= pageH
    while (heightLeft > 0) {
      position -= pageH
      pdf.addPage()
      pdf.addImage(imgData, 'JPEG', 0, position, imgW, imgH)
      heightLeft -= pageH
    }
    triggerDownload(pdf.output('blob'), filename)
  })
}

/** 打印视图：隐藏 iframe 承载 HTML 后调用其 print()，仅打印该文档内容。 */
export async function printHtml(html: string): Promise<void> {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
  document.body.appendChild(iframe)
  await new Promise<void>((resolve) => {
    iframe.addEventListener('load', () => resolve(), { once: true })
    iframe.srcdoc = html
  })
  const win = iframe.contentWindow
  if (!win) {
    iframe.remove()
    throw new Error(pick('无法创建打印文档', 'Failed to create print document'))
  }
  // 等一帧确保水印背景/布局就绪，再打印。
  await new Promise((r) => setTimeout(r, 80))
  const cleanup = () => setTimeout(() => iframe.remove(), 500)
  win.addEventListener('afterprint', cleanup, { once: true })
  try {
    win.focus()
    win.print()
  } catch {
    iframe.remove()
    throw new Error(pick('当前环境不支持打印', 'Printing is not supported in the current environment'))
  }
  // 兜底清理（部分环境不触发 afterprint）。
  setTimeout(() => {
    if (document.body.contains(iframe)) iframe.remove()
  }, 60000)
}
