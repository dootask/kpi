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

export function buildPublicShareUrl(
  origin: string,
  token: string,
  extra?: EmbedOptions,
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/content-cal/p/${encodeURIComponent(token)}`
  const params = new URLSearchParams()
  if (extra?.hideHeader) params.set('hideHeader', '1')
  if (extra?.theme === 'light' || extra?.theme === 'dark') {
    params.set('theme', extra.theme)
  }
  if (extra?.lang === 'zh' || extra?.lang === 'en') {
    params.set('lang', extra.lang)
  }
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

export function buildEmbedUrl(
  origin: string,
  token: string,
  options?: EmbedOptions,
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/content-cal/p/${encodeURIComponent(token)}`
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
  token: string,
  options?: EmbedOptions,
): string {
  const src = buildEmbedUrl(origin, token, options)
  const scheme =
    options?.theme === 'dark' || options?.theme === 'light'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe id="content-cal-frame" src="${src}" width="100%" height="680" frameborder="0" allowtransparency="true" style="border:0;border-radius:12px;background:transparent;${scheme}"></iframe>`
}

export function buildEmbedResizeScript(origin: string): string {
  const safeOrigin = origin.replace(/\/+$/, '')
  return `<script>
window.addEventListener('message', function (e) {
  if (e.origin !== '${safeOrigin}') return;
  if (!e.data || e.data.type !== 'dootask:content-cal:resize') return;
  var el = document.getElementById('content-cal-frame');
  if (el && e.data.height > 0) el.style.height = e.data.height + 'px';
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
