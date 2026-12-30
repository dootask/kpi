import { useEffect, type RefObject } from 'react'

export type EmbedTheme = 'auto' | 'light' | 'dark'
export type EmbedLang = '' | 'zh' | 'en'

export interface EmbedOptions {
  hideHeader?: boolean
  theme?: EmbedTheme
  lang?: EmbedLang
}

export interface ParsedEmbedParams {
  embed: boolean
  hideHeader: boolean
  theme: 'light' | 'dark' | null
  lang: 'zh' | 'en' | null
}

export function buildCollectionShareUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/apps/bookmarks/c/${encodeURIComponent(token)}`
}

export function buildCollectionEmbedUrl(
  origin: string,
  token: string,
  options?: EmbedOptions,
): string {
  const base = buildCollectionShareUrl(origin, token)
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

export function buildCollectionIframeCode(
  origin: string,
  token: string,
  options?: EmbedOptions,
): string {
  const src = buildCollectionEmbedUrl(origin, token, options)
  const scheme =
    options?.theme === 'dark' || options?.theme === 'light'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe src="${src}" width="100%" height="560" frameborder="0" style="border:0;border-radius:12px;${scheme}"></iframe>`
}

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

export function extractPublicCollectionToken(pathname: string): string | null {
  const m = pathname.match(/(?:^|\/apps\/bookmarks)\/c\/([^/?#]+)/)
  if (!m || !m[1]) return null
  try {
    return decodeURIComponent(m[1])
  } catch {
    return m[1]
  }
}

/**
 * UI_GUIDELINES §7: iframe 嵌入模式下监听内容根节点高度，首次立即上报 + 50ms 防抖去重。
 */
export function useEmbedAutoResize(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return
    if (window.parent === window) return
    const el = ref.current
    if (!el) return

    let lastHeight = 0
    let timer = 0

    const report = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage(
          { type: 'dootask:bookmarks:resize', height: h },
          '*',
        )
      }
    }

    report()
    const schedule = () => {
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(report, 50)
    }

    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    ro?.observe(el)
    window.addEventListener('resize', schedule)
    return () => {
      if (timer) window.clearTimeout(timer)
      ro?.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [ref, enabled])
}
