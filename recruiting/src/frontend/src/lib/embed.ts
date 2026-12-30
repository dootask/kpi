export type EmbedTheme = 'auto' | 'light' | 'dark'
export type EmbedLang = '' | 'zh' | 'en'

export interface EmbedOptions {
  hideHeader?: boolean
  theme?: EmbedTheme
  lang?: EmbedLang
}

export interface ParsedEmbedParams {
  embed: boolean
  hideHeader: boolean
  theme: 'light' | 'dark' | null
  lang: 'zh' | 'en' | null
}

/** 公开职位汇总门户 URL */
export function buildPublicCareersUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}/apps/recruiting/careers`
}

/** 单职位免登投递页 URL */
export function buildPublicJobUrl(origin: string, slug: string): string {
  return `${origin.replace(/\/+$/, '')}/apps/recruiting/j/${encodeURIComponent(slug)}`
}

/** 构造带 embed=1 及可选参数的 iframe 嵌入 URL（slug 为空时指向职位汇总页） */
export function buildEmbedUrl(
  origin: string,
  slug: string | null,
  options?: EmbedOptions,
): string {
  const base = slug
    ? buildPublicJobUrl(origin, slug)
    : buildPublicCareersUrl(origin)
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

/** 生成标准 iframe 嵌入 HTML 代码（指定主题时同步附带 color-scheme） */
export function buildEmbedIframeCode(
  origin: string,
  slug: string | null,
  options?: EmbedOptions,
): string {
  const src = buildEmbedUrl(origin, slug, options)
  const scheme =
    options?.theme === 'dark' || options?.theme === 'light'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe src="${src}" width="100%" height="680" frameborder="0" style="border:0;border-radius:12px;${scheme}"></iframe>`
}

/** 解析公开招聘页 URL 查询参数中的嵌入配置 */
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

/** 子页跳转时透传 embed / hideHeader / theme / lang 查询参数 */
export function buildForwardedEmbedQuery(
  parsed: ParsedEmbedParams,
): string {
  const params = new URLSearchParams()
  if (parsed.embed) params.set('embed', '1')
  if (parsed.hideHeader) params.set('hideHeader', '1')
  if (parsed.theme) params.set('theme', parsed.theme)
  if (parsed.lang) params.set('lang', parsed.lang)
  const s = params.toString()
  return s ? `?${s}` : ''
}
