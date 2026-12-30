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

export function buildPublicSnippetUrl(
  origin: string,
  shareToken: string,
  options?: { theme?: EmbedTheme; lang?: 'zh' | 'en' | '' },
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/toolbox/s/${encodeURIComponent(shareToken)}`
  const params = new URLSearchParams()
  if (options?.theme === 'light' || options?.theme === 'dark') {
    params.set('theme', options.theme)
  }
  if (options?.lang === 'zh' || options?.lang === 'en') {
    params.set('lang', options.lang)
  }
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

export function buildEmbedUrl(
  origin: string,
  shareToken: string,
  options?: EmbedOptions,
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/toolbox/s/${encodeURIComponent(shareToken)}`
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
  return `<iframe src="${src}" width="100%" height="420" frameborder="0" style="border:0;border-radius:12px;${scheme}"></iframe>`
}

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

export function observeEmbedAutoHeight(el: HTMLElement | null): () => void {
  if (!el || typeof window === 'undefined' || window.parent === window) {
    return () => {}
  }
  let lastHeight = 0
  let timer = 0

  const postHeight = () => {
    const h = Math.ceil(el.getBoundingClientRect().height)
    if (h > 0 && h !== lastHeight) {
      lastHeight = h
      window.parent.postMessage({ type: 'dootask:toolbox:resize', height: h }, '*')
    }
  }

  postHeight()

  const schedule = () => {
    if (timer) window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      timer = 0
      postHeight()
    }, 50)
  }

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
  ro?.observe(el)

  return () => {
    if (timer) window.clearTimeout(timer)
    ro?.disconnect()
  }
}
