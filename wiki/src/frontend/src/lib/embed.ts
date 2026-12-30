export type EmbedTheme = 'auto' | 'light' | 'dark'

export interface EmbedOptions {
  hideHeader?: boolean
  theme?: EmbedTheme
  lang?: 'zh' | 'en' | ''
}

export interface ParsedEmbedParams {
  embed: boolean
  hideHeader: boolean
  theme: 'light' | 'dark' | null
  lang: 'zh' | 'en' | null
}

/** 构造对外公开帮助中心 URL（空间首页或指定文档页） */
export function buildPublicWikiUrl(
  origin: string,
  spaceSlug: string,
  docSlug?: string,
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/wiki/p/${encodeURIComponent(spaceSlug)}`
  return docSlug ? `${base}/${encodeURIComponent(docSlug)}` : base
}

/** 构造 iframe 嵌入公开帮助中心 URL */
export function buildEmbedUrl(
  origin: string,
  spaceSlug: string,
  docSlug?: string,
  options?: EmbedOptions,
): string {
  const base = buildPublicWikiUrl(origin, spaceSlug, docSlug)
  const params = new URLSearchParams()
  params.set('embed', '1')
  if (options?.hideHeader) params.set('hideHeader', '1')
  if (options?.theme === 'light' || options?.theme === 'dark') {
    params.set('theme', options.theme)
  }
  if (options?.lang === 'zh' || options?.lang === 'en') {
    params.set('lang', options.lang)
  }
  return `${base}?${params.toString()}`
}

/** 生成标准 iframe 嵌入 HTML 代码（透明融入任意浅色/深色宿主页面） */
export function buildEmbedIframeCode(
  origin: string,
  spaceSlug: string,
  docSlug?: string,
  options?: EmbedOptions,
): string {
  const src = buildEmbedUrl(origin, spaceSlug, docSlug, options)
  const colorScheme =
    options?.theme === 'light' || options?.theme === 'dark'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe src="${src}" width="100%" height="720" frameborder="0" allowtransparency="true" style="border:0;border-radius:12px;background:transparent;${colorScheme}"></iframe>`
}

/** 解析公开页 URL 查询参数 */
export function parseEmbedSearchParams(search: string): ParsedEmbedParams {
  const qs = new URLSearchParams(search)
  const embed = qs.get('embed') === '1'
  const hideHeader = qs.get('hideHeader') === '1'
  const rawTheme = qs.get('theme')?.trim().toLowerCase()
  const theme = rawTheme === 'light' || rawTheme === 'dark' ? rawTheme : null
  const rawLang = qs.get('lang')?.trim().toLowerCase()
  const lang =
    rawLang === 'zh' || rawLang?.startsWith('zh-')
      ? 'zh'
      : rawLang === 'en' || rawLang?.startsWith('en-')
        ? 'en'
        : null
  return { embed, hideHeader, theme, lang }
}

/** 从当前 URL search 透传嵌入查询参数 */
export function buildForwardEmbedQuery(search: string): string {
  const parsed = parseEmbedSearchParams(search)
  const out = new URLSearchParams()
  if (parsed.embed) out.set('embed', '1')
  if (parsed.hideHeader) out.set('hideHeader', '1')
  if (parsed.theme) out.set('theme', parsed.theme)
  if (parsed.lang) out.set('lang', parsed.lang)
  return out.toString()
}

/** 解析当前路径是否为对外公开帮助中心路由：/p/:spaceSlug 或 /p/:spaceSlug/:docSlug */
export function parsePublicRoute(
  pathname: string,
): { spaceSlug: string; docSlug?: string } | null {
  const clean = pathname.replace(/^\/apps\/wiki/, '')
  const m = /^\/p\/([^/]+)(?:\/([^/]+))?\/?$/.exec(clean)
  if (!m) return null
  try {
    return {
      spaceSlug: decodeURIComponent(m[1]),
      docSlug: m[2] ? decodeURIComponent(m[2]) : undefined,
    }
  } catch {
    return {
      spaceSlug: m[1],
      docSlug: m[2] || undefined,
    }
  }
}

/** 向宿主父窗口发送高度同步事件 */
export function postWikiResize(height: number): void {
  if (typeof window === 'undefined' || window.parent === window) return
  try {
    const h = Math.max(240, Math.ceil(height))
    window.parent.postMessage({ type: 'wiki:resize', height: h }, '*')
    window.parent.postMessage({ type: 'dootask:wiki:resize', height: h }, '*')
  } catch {
    // ignore cross-origin restrictions
  }
}
