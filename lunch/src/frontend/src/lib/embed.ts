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

export function buildVendorProjectionUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/apps/lunch/vendor/${encodeURIComponent(token)}`
}

export function buildVendorEmbedUrl(
  origin: string,
  token: string,
  options?: EmbedOptions,
): string {
  const base = buildVendorProjectionUrl(origin, token)
  const params = new URLSearchParams()
  params.set('embed', '1')
  if (options?.hideHeader) params.set('hideHeader', '1')
  if (options?.theme === 'light' || options?.theme === 'dark') {
    params.set('theme', options.theme)
  }
  if (options?.lang === 'zh' || options?.lang === 'en') {
    params.set('lang', options.lang)
  }
  return `${base}?${params.toString()}`
}

export function buildVendorEmbedIframeCode(
  origin: string,
  token: string,
  options?: EmbedOptions,
): string {
  const src = buildVendorEmbedUrl(origin, token, options)
  const scheme =
    options?.theme === 'dark' || options?.theme === 'light'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe id="lunch-vendor-embed" src="${src}" width="100%" height="560" frameborder="0" style="border:0;border-radius:12px;background:transparent;${scheme}"></iframe>`
}

export function buildVendorEmbedResizeScript(origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '')
  return `<script>
window.addEventListener('message', function (e) {
  if (e.origin !== '${cleanOrigin}') return;
  if (e.data && e.data.type === 'dootask:lunch:resize' && typeof e.data.height === 'number') {
    var iframe = document.getElementById('lunch-vendor-embed');
    if (iframe && e.source === iframe.contentWindow) {
      iframe.style.height = e.data.height + 'px';
    }
  }
});
</script>`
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

export function attachEmbedResizeReporter(
  el: HTMLElement | null,
  enabled: boolean,
): () => void {
  if (!enabled || !el || typeof window === 'undefined' || window.parent === window) {
    return () => {}
  }
  let lastHeight = 0
  let timer: number | null = null

  const postHeight = () => {
    const height = Math.ceil(el.getBoundingClientRect().height)
    if (height > 0 && height !== lastHeight) {
      lastHeight = height
      const targetOrigin = document.referrer
        ? (() => {
            try {
              return new URL(document.referrer).origin
            } catch {
              return '*'
            }
          })()
        : '*'
      window.parent.postMessage({ type: 'dootask:lunch:resize', height }, targetOrigin)
    }
  }

  const schedule = () => {
    if (timer !== null) window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      timer = null
      postHeight()
    }, 50)
  }

  postHeight()
  const ro =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
  ro?.observe(el)
  window.addEventListener('resize', schedule)

  return () => {
    if (timer !== null) window.clearTimeout(timer)
    ro?.disconnect()
    window.removeEventListener('resize', schedule)
  }
}
