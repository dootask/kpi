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

export function buildShareUrl(
  origin: string,
  shareToken: string,
  options?: { lang?: 'zh' | 'en' | '' },
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/trade-docs/s/${encodeURIComponent(shareToken)}`
  if (options?.lang === 'zh' || options?.lang === 'en') {
    return `${base}?lang=${options.lang}`
  }
  return base
}

export function buildEmbedUrl(
  origin: string,
  shareToken: string,
  options?: EmbedOptions,
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/trade-docs/s/${encodeURIComponent(shareToken)}`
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
  return `<iframe src="${src}" width="100%" height="720" frameborder="0" style="border:0;border-radius:12px;${scheme}"></iframe>`
}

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

/**
 * ResizeObserver height reporter for embed mode (?embed=1).
 * Fires immediately on mount and debounces (50ms) with deduplication.
 */
export function connectEmbedResizeObserver(
  el: HTMLElement | null,
  embed: boolean,
): () => void {
  if (!embed || !el || typeof window === 'undefined' || window.parent === window) {
    return () => {}
  }

  let targetOrigin = '*'
  try {
    if (document.referrer) {
      targetOrigin = new URL(document.referrer).origin
    }
  } catch {
    targetOrigin = '*'
  }

  let lastHeight = 0
  let timer = 0

  const report = () => {
    const height = Math.ceil(el.getBoundingClientRect().height)
    if (height > 0 && height !== lastHeight) {
      lastHeight = height
      window.parent.postMessage(
        { type: 'dootask:trade-docs:resize', height },
        targetOrigin,
      )
    }
  }

  const schedule = () => {
    if (timer) window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      timer = 0
      report()
    }, 50)
  }

  // Immediate mount report
  report()

  const ro =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
  ro?.observe(el)

  return () => {
    if (timer) window.clearTimeout(timer)
    ro?.disconnect()
  }
}
