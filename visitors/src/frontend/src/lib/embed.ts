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

/** 构造公开页 URL（公开预约或访客通行证），按需附带 embed/hideHeader/theme/lang */
export function buildPublicUrl(
  origin: string,
  path: string,
  options?: EmbedOptions & { embed?: boolean },
): string {
  const cleanOrigin = origin.replace(/\/+$/, '')
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const base = `${cleanOrigin}/apps/visitors${cleanPath}`
  const params = new URLSearchParams()
  if (options?.embed) {
    params.set('embed', '1')
  }
  if (options?.hideHeader) {
    params.set('hideHeader', '1')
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

/** 生成标准 iframe 嵌入 HTML 代码（指定 theme 时行内同步 color-scheme） */
export function buildEmbedIframeCode(
  origin: string,
  path: string,
  options?: EmbedOptions,
): string {
  const src = buildPublicUrl(origin, path, { ...options, embed: true })
  const scheme =
    options?.theme === 'dark' || options?.theme === 'light'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe src="${src}" width="100%" height="680" frameborder="0" style="border:0;border-radius:12px;${scheme}"></iframe>`
}

/** 解析公开页 URL 查询参数中的嵌入配置 */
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

/** 透传当前公开页查询参数到跳转目标链接 */
export function appendEmbedParams(
  basePath: string,
  params: ParsedEmbedParams,
): string {
  const qs = new URLSearchParams()
  if (params.embed) qs.set('embed', '1')
  if (params.hideHeader) qs.set('hideHeader', '1')
  if (params.theme) qs.set('theme', params.theme)
  if (params.lang) qs.set('lang', params.lang)
  const str = qs.toString()
  return str ? `${basePath}?${str}` : basePath
}
