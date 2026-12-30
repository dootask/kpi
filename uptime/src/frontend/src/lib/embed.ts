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

/** 构造对外免登录公开状态页直链 */
export function buildPublicStatusUrl(origin: string, slug: string): string {
  return `${origin.replace(/\/+$/, '')}/apps/uptime/s/${encodeURIComponent(slug)}`
}

/** 构造带 ?embed=1 的 iframe 嵌入公开状态页 URL */
export function buildEmbedStatusUrl(
  origin: string,
  slug: string,
  options?: EmbedOptions,
): string {
  const base = buildPublicStatusUrl(origin, slug)
  const params = new URLSearchParams()
  params.set('embed', '1')
  if (options?.hideHeader) {
    params.set('hideHeader', '1')
  }
  if (options?.theme === 'light' || options?.theme === 'dark') {
    params.set('theme', options.theme)
  }
  if (options?.lang === 'zh' || options?.lang === 'en') {
    params.set('lang', options.lang)
  }
  return `${base}?${params.toString()}`
}

/** 生成标准 iframe 嵌入 HTML 代码（指定主题时同步附带 color-scheme 防止底色不透明） */
export function buildEmbedIframeCode(
  origin: string,
  slug: string,
  options?: EmbedOptions,
): string {
  const src = buildEmbedStatusUrl(origin, slug, options)
  const scheme =
    options?.theme === 'dark' || options?.theme === 'light'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe src="${src}" width="100%" height="640" frameborder="0" style="border:0;border-radius:12px;background:transparent;${scheme}"></iframe>`
}

/** 解析公开状态页 URL 查询参数中的嵌入配置 */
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
