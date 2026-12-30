export interface EmbedParams {
  embed: boolean
  hideHeader: boolean
  theme: 'light' | 'dark' | null
  lang: 'zh' | 'en' | null
  queue: string | null
  tab: 'submit' | 'track' | null
}

export function parseEmbedParams(search: string): EmbedParams {
  const qs = new URLSearchParams(search)
  const embed = qs.get('embed') === '1'
  const hideHeader = qs.get('hideHeader') === '1'
  const rawTheme = qs.get('theme')
  const theme = rawTheme === 'light' || rawTheme === 'dark' ? rawTheme : null
  const rawLang = qs.get('lang')?.toLowerCase() ?? ''
  const lang = rawLang.startsWith('zh')
    ? 'zh'
    : rawLang.startsWith('en')
      ? 'en'
      : null
  const rawQueue = qs.get('queue')?.trim() ?? ''
  const queue = rawQueue || null
  const rawTab = qs.get('tab')
  const tab = rawTab === 'submit' || rawTab === 'track' ? rawTab : null

  return { embed, hideHeader, theme, lang, queue, tab }
}

/** 构造在 /portal 与 /track/:token 之间透传的查询字符串（含前导 '?' 或空串） */
export function buildEmbedSearch(
  params: Partial<EmbedParams>,
  options?: { includeTab?: boolean },
): string {
  const qs = new URLSearchParams()
  if (params.embed) qs.set('embed', '1')
  if (params.hideHeader) qs.set('hideHeader', '1')
  if (params.theme) qs.set('theme', params.theme)
  if (params.lang) qs.set('lang', params.lang)
  if (params.queue) qs.set('queue', params.queue)
  if (options?.includeTab && params.tab) qs.set('tab', params.tab)
  const str = qs.toString()
  return str ? `?${str}` : ''
}

export function buildPortalIframeUrl(
  origin: string,
  opts: {
    hideHeader?: boolean
    theme?: 'auto' | 'light' | 'dark'
    queue?: string
  },
): string {
  const cleanOrigin = origin.replace(/\/+$/, '')
  const search = buildEmbedSearch({
    embed: true,
    hideHeader: Boolean(opts.hideHeader),
    theme:
      opts.theme === 'light' || opts.theme === 'dark' ? opts.theme : null,
    queue: opts.queue && opts.queue !== 'default' ? opts.queue : null,
  })
  return `${cleanOrigin}/apps/helpdesk/portal${search}`
}

export function buildPortalIframeCode(
  origin: string,
  opts: {
    hideHeader?: boolean
    theme?: 'auto' | 'light' | 'dark'
    queue?: string
  },
): string {
  const src = buildPortalIframeUrl(origin, opts)
  const scheme =
    opts.theme === 'dark' || opts.theme === 'light'
      ? `color-scheme:${opts.theme};`
      : ''
  return `<iframe src="${src}" width="100%" height="680" frameborder="0" style="border:0;border-radius:12px;${scheme}"></iframe>`
}

export function postParentMessage(payload: Record<string, unknown>): void {
  if (typeof window === 'undefined') return
  if (window.parent === window) return
  try {
    window.parent.postMessage(payload, '*')
  } catch {
    // ignore cross-origin restrictions
  }
}

export function applyCustomFavicon(logoUrl?: string | null): void {
  if (typeof document === 'undefined' || !logoUrl) return
  let link = document.querySelector<HTMLLinkElement>("link[rel='icon']")
  if (!link) {
    link = document.createElement('link')
    link.rel = 'icon'
    document.head.appendChild(link)
  }
  link.href = logoUrl
}
