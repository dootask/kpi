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

/** 构造对外公开报名页 URL */
export function buildPublicEventUrl(origin: string, slug: string): string {
  return `${origin.replace(/\/+$/, '')}/apps/events/p/${encodeURIComponent(slug)}`
}

/** 构造电子门票页 URL（支持透传嵌入参数） */
export function buildTicketUrl(
  origin: string,
  ticketCode: string,
  embedParams?: ParsedEmbedParams,
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/events/ticket/${encodeURIComponent(ticketCode)}`
  if (!embedParams) return base
  const params = new URLSearchParams()
  if (embedParams.embed) params.set('embed', '1')
  if (embedParams.hideHeader) params.set('hideHeader', '1')
  if (embedParams.theme) params.set('theme', embedParams.theme)
  if (embedParams.lang) params.set('lang', embedParams.lang)
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

/** 构造电子参会证书页 URL（支持透传嵌入参数） */
export function buildCertificateUrl(
  origin: string,
  ticketCode: string,
  embedParams?: ParsedEmbedParams,
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/events/certificate/${encodeURIComponent(ticketCode)}`
  if (!embedParams) return base
  const params = new URLSearchParams()
  if (embedParams.embed) params.set('embed', '1')
  if (embedParams.theme) params.set('theme', embedParams.theme)
  if (embedParams.lang) params.set('lang', embedParams.lang)
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

/** 构造现场签到欢迎大屏 URL */
export function buildWallUrl(
  origin: string,
  slug: string,
  wallKey?: string,
): string {
  const base = `${origin.replace(/\/+$/, '')}/apps/events/wall/${encodeURIComponent(slug)}`
  if (wallKey?.trim()) {
    return `${base}?key=${encodeURIComponent(wallKey.trim())}`
  }
  return base
}

/** 构造标准 iframe 嵌入公开报名页 URL（固定带 embed=1，按需附加 hideHeader / theme / lang） */
export function buildEmbedUrl(
  origin: string,
  slug: string,
  options?: EmbedOptions,
): string {
  const base = buildPublicEventUrl(origin, slug)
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

/** 生成标准 iframe 嵌入 HTML 代码（含 color-scheme 同步） */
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
  return `<iframe id="events-embed-${slug}" src="${src}" width="100%" height="720" frameborder="0" style="border:0;border-radius:12px;background:transparent;${scheme}"></iframe>`
}

/** 生成父页面自动高度同步脚本（监听 dootask:events:resize） */
export function buildEmbedResizeScript(origin: string, slug: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '')
  return `<script>
window.addEventListener('message', function (e) {
  if (e.origin !== '${cleanOrigin}') return;
  if (e.data && e.data.type === 'dootask:events:resize' && typeof e.data.height === 'number') {
    var iframe = document.getElementById('events-embed-${slug}');
    if (iframe && e.source === iframe.contentWindow) {
      iframe.style.height = e.data.height + 'px';
    }
  }
});
</script>`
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

/** 挂载 iframe 高度自动上报（监听内容根节点，50ms 防抖去重） */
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
      window.parent.postMessage({ type: 'dootask:events:resize', height }, '*')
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
