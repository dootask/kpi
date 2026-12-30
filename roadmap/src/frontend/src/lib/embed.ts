export type EmbedTheme = 'auto' | 'light' | 'dark'
export type PortalTab = 'feedback' | 'roadmap' | 'changelog'

export interface EmbedOptions {
  hideHeader?: boolean
  theme?: EmbedTheme
  lang?: 'zh' | 'en' | ''
  tab?: PortalTab
}

export interface ParsedEmbedParams {
  embed: boolean
  hideHeader: boolean
  theme: 'light' | 'dark' | null
  lang: 'zh' | 'en' | null
  tab: PortalTab | null
}

/** 构造对外公开门户链接 */
export function buildPortalUrl(
  origin: string,
  slug: string,
  options?: { tab?: PortalTab; theme?: EmbedTheme; lang?: 'zh' | 'en' | '' },
): string {
  const safeSlug = encodeURIComponent(slug || 'public')
  const base = `${origin.replace(/\/+$/, '')}/apps/roadmap/p/${safeSlug}`
  const params = new URLSearchParams()
  if (options?.tab && options.tab !== 'feedback') {
    params.set('tab', options.tab)
  }
  if (options?.theme === 'light' || options?.theme === 'dark') {
    params.set('theme', options.theme)
  }
  if (options?.lang === 'zh' || options?.lang === 'en') {
    params.set('lang', options.lang)
  }
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

/** 构造标准 iframe 嵌入公开门户 URL（固定带 embed=1，按需附加 hideHeader / theme / lang / tab） */
export function buildEmbedUrl(
  origin: string,
  slug: string,
  options?: EmbedOptions,
): string {
  const safeSlug = encodeURIComponent(slug || 'public')
  const base = `${origin.replace(/\/+$/, '')}/apps/roadmap/p/${safeSlug}`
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
  if (options?.tab && options.tab !== 'feedback') {
    params.set('tab', options.tab)
  }
  return `${base}?${params.toString()}`
}

/** 生成标准 iframe 嵌入 HTML 代码（显式同步 color-scheme） */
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
  return `<iframe src="${src}" width="100%" height="680" frameborder="0" allowtransparency="true" style="border:0;border-radius:12px;background:transparent;${scheme}"></iframe>`
}

/** 解析公开门户 URL 查询参数中的嵌入配置 */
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
  const rawTab = qs.get('tab')?.trim().toLowerCase()
  const tab: PortalTab | null =
    rawTab === 'feedback' || rawTab === 'roadmap' || rawTab === 'changelog'
      ? rawTab
      : null
  return { embed, hideHeader, theme, lang, tab }
}
