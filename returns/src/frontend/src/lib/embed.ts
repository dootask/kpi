import { useEffect, type RefObject } from 'react'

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

/** Build public self-service portal URL (invite link or general lookup portal) */
export function buildPortalUrl(
  origin: string,
  inviteToken?: string,
  options?: EmbedOptions & { embed?: boolean },
): string {
  const cleanOrigin = origin.replace(/\/+$/, '')
  const path = inviteToken
    ? `/apps/returns/portal/invite/${encodeURIComponent(inviteToken)}`
    : '/apps/returns/portal'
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
  return qs ? `${cleanOrigin}${path}?${qs}` : `${cleanOrigin}${path}`
}

/** Build standard embeddable iframe snippet with matching color-scheme */
export function buildPortalIframeCode(
  origin: string,
  inviteToken?: string,
  options?: EmbedOptions,
): string {
  const src = buildPortalUrl(origin, inviteToken, { ...options, embed: true })
  const scheme =
    options?.theme === 'dark' || options?.theme === 'light'
      ? `color-scheme:${options.theme};`
      : ''
  return `<iframe src="${src}" width="100%" height="680" frameborder="0" style="border:0;border-radius:12px;${scheme}"></iframe>`
}

/** Parse ?embed=1&hideHeader=1&theme=light|dark&lang=zh|en from URL search string */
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

/** Preserve embed parameters when navigating between public portal sub-routes */
export function buildPreservedSearch(currentSearch: string): string {
  const parsed = parseEmbedSearchParams(currentSearch)
  const params = new URLSearchParams()
  if (parsed.embed) params.set('embed', '1')
  if (parsed.hideHeader) params.set('hideHeader', '1')
  if (parsed.theme) params.set('theme', parsed.theme)
  if (parsed.lang) params.set('lang', parsed.lang)
  const s = params.toString()
  return s ? `?${s}` : ''
}

/**
 * ResizeObserver height reporter for embedded iframe portal:
 * Emits initial height + 50ms deduped updates via postMessage `{ type: 'dootask:returns:resize', height }`.
 */
export function useEmbedAutoResize(
  containerRef: RefObject<HTMLElement | null>,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || window.parent === window) {
      return
    }
    const el = containerRef.current
    if (!el) return

    let lastHeight = 0
    let timer: ReturnType<typeof setTimeout> | null = null

    const targetOrigin = (() => {
      try {
        if (document.referrer) return new URL(document.referrer).origin
      } catch {
        // fallback
      }
      return '*'
    })()

    const report = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage(
          { type: 'dootask:returns:resize', height: h },
          targetOrigin,
        )
      }
    }

    report()
    const ro = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(report, 50)
    })
    ro.observe(el)

    return () => {
      if (timer) clearTimeout(timer)
      ro.disconnect()
    }
  }, [containerRef, enabled])
}
