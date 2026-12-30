// 水印共享工具：员工查看工资条详情时叠加，亦供阶段6 PDF 导出复用同款水印。
// 思路：把「机密 · 姓名 · 日期」渲染成一张可平铺的 SVG 瓦片（data URL），
// 既能作为 CSS background-image 平铺，也能直接嵌进 PDF/canvas，二者同源、视觉一致。
import { pick } from '#/lib/i18n'

/** 今天日期 YYYY-MM-DD（本地）。仅浏览器/导出场景用，避免在 SSR/DB 种子里碰 Date。 */
export function today(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** 组装水印文字：机密 · 姓名 · 日期。 */
export function watermarkText(name: string, date?: string): string {
  const who = (name || '').trim() || pick('员工', 'Employee')
  return `${pick('机密', 'Confidential')} · ${who} · ${date || today()}`
}

export interface WatermarkOptions {
  /** 文字颜色（含透明度）。默认浅灰半透明。 */
  color?: string
  /** 字号 px。默认 16。 */
  fontSize?: number
  /** 单块瓦片尺寸 px（决定水印密度）。默认 260×170。 */
  tileWidth?: number
  tileHeight?: number
  /** 旋转角度（度）。默认 -28。 */
  angle?: number
}

/**
 * 生成一张平铺水印瓦片的 SVG data URL（可作 CSS background-image，也可嵌 PDF）。
 * 文字居中、整体旋转，保证四向平铺时连续不留白。
 */
export function watermarkSvgDataUrl(
  text: string,
  opts: WatermarkOptions = {},
): string {
  const {
    color = 'rgba(120,120,130,0.16)',
    fontSize = 16,
    tileWidth = 260,
    tileHeight = 170,
    angle = -28,
  } = opts
  const safe = escapeXml(text)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${tileWidth}" height="${tileHeight}">` +
    `<text x="50%" y="50%" fill="${color}" font-size="${fontSize}" ` +
    `font-family="-apple-system,BstSystemFont,'Segoe UI',sans-serif" ` +
    `text-anchor="middle" dominant-baseline="middle" ` +
    `transform="rotate(${angle} ${tileWidth / 2} ${tileHeight / 2})">${safe}</text>` +
    `</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}
