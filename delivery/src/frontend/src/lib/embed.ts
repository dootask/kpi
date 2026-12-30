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

/** Build public single-stop POD link (normal or iframe embed mode) */
export function buildPublicPodUrl(
  origin: string,
  shareToken: string,
  options?: EmbedOptions & { embed?: boolean },
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/delivery/p/${encodeURIComponent(shareToken)}`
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

/** Generate standard iframe embed snippet with synchronized color-scheme */
export function buildEmbedIframeCode(
  origin: string,
  shareToken: string,
  options?: EmbedOptions,
): string {
  const src = buildPublicPodUrl(origin, shareToken, { ...options, embed: true })
  const scheme =
    options?.theme === 'dark' || options?.theme === 'light'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe src="${src}" width="100%" height="640" frameborder="0" style="border:0;border-radius:12px;${scheme}"></iframe>`
}

/** Parse embed params from URL search string */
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

/** Observe content root height and post dootask:delivery:resize to parent window */
export function connectEmbedResizeReporter(el: HTMLElement | null): () => void {
  if (!el || typeof window === 'undefined' || window.parent === window) {
    return () => {}
  }
  let lastHeight = 0
  let timer: ReturnType<typeof setTimeout> | null = null

  const report = () => {
    const height = Math.ceil(el.getBoundingClientRect().height)
    if (height > 0 && height !== lastHeight) {
      lastHeight = height
      window.parent.postMessage(
        { type: 'dootask:delivery:resize', height },
        '*',
      )
    }
  }

  report()
  const ro =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (timer) clearTimeout(timer)
          timer = setTimeout(report, 50)
        })
      : null
  ro?.observe(el)

  return () => {
    if (timer) clearTimeout(timer)
    ro?.disconnect()
  }
}
