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

/** 构造公开投票页 URL */
export function buildPublicPollUrl(
  origin: string,
  shareToken: string,
): string {
  return `${origin.replace(/\/+$/, '')}/apps/polls/p/${encodeURIComponent(shareToken)}`
}

/** 构造标准 iframe 嵌入公开投票 URL */
export function buildEmbedUrl(
  origin: string,
  shareToken: string,
  options?: EmbedOptions,
): string {
  const base = buildPublicPollUrl(origin, shareToken)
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

/** 生成标准 iframe 嵌入 HTML 代码（指定主题时同步携带 color-scheme） */
export function buildEmbedIframeCode(
  origin: string,
  shareToken: string,
  options?: EmbedOptions,
): string {
  const src = buildEmbedUrl(origin, shareToken, options)
  const scheme =
    options?.theme === 'dark' || options?.theme === 'light'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe src="${src}" width="100%" height="560" frameborder="0" style="border:0;border-radius:12px;${scheme}"></iframe>`
}

/** 解析公开投票页 URL 查询参数中的嵌入配置 */
export function parseEmbedSearchParams(search: string): ParsedEmbedParams {
  const qs = new URLSearchParams(search)
  const embed = qs.get('embed') === '1' || qs.get('embed') === 'true'
  const hideHeader =
    qs.get('hideHeader') === '1' || qs.get('hideHeader') === 'true'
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
