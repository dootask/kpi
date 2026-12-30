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

/** 构造对外免登录公开预约页 URL */
export function buildPublicBookingUrl(origin: string, slug: string): string {
  return `${origin.replace(/\/+$/, '')}/apps/bookings/b/${encodeURIComponent(slug)}`
}

/** 构造对外访客凭证管理页 URL（支持透传 embed/hideHeader/theme/lang 参数） */
export function buildPublicManageUrl(
  origin: string,
  manageToken: string,
  forwardSearch?: string,
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/bookings/manage/${encodeURIComponent(manageToken)}`
  if (!forwardSearch) return base
  const qs = buildForwardEmbedQuery(forwardSearch)
  return qs ? `${base}?${qs}` : base
}

/** 从当前 URL search 提取可透传的嵌入查询参数 */
export function buildForwardEmbedQuery(search: string): string {
  const parsed = parseEmbedSearchParams(search)
  const out = new URLSearchParams()
  if (parsed.embed) out.set('embed', '1')
  if (parsed.hideHeader) out.set('hideHeader', '1')
  if (parsed.theme) out.set('theme', parsed.theme)
  if (parsed.lang) out.set('lang', parsed.lang)
  return out.toString()
}

/** 构造标准 iframe 嵌入公开预约页 URL（固定带 embed=1，按需附加 hideHeader / theme / lang） */
export function buildEmbedUrl(
  origin: string,
  slug: string,
  options?: EmbedOptions,
): string {
  const base = buildPublicBookingUrl(origin, slug)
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

/** 生成标准 iframe 嵌入 HTML 代码（若指定 theme 则 style 同步带对应 color-scheme） */
export function buildEmbedIframeCode(
  origin: string,
  slug: string,
  options?: EmbedOptions,
): string {
  const src = buildEmbedUrl(origin, slug, options)
  const scheme =
    options?.theme === 'dark' || options?.theme === 'light'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe src="${src}" width="100%" height="640" frameborder="0" style="border:0;border-radius:12px;${scheme}"></iframe>`
}

/** 解析公开页 URL 查询参数中的嵌入配置 */
export function parseEmbedSearchParams(search: string): ParsedEmbedParams {
  const qs = new URLSearchParams(search)
  const embed = qs.get('embed') === '1' || qs.get('embed') === 'true'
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
