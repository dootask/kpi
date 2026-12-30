import { useEffect } from 'react'

export interface EmbedFlags {
  embed: boolean
  hideHeader: boolean
  shareToken: string
}

export function readEmbedFlags(): EmbedFlags {
  if (typeof window === 'undefined') {
    return { embed: false, hideHeader: false, shareToken: '' }
  }
  const sp = new URLSearchParams(window.location.search)
  return {
    embed: sp.get('embed') === '1',
    hideHeader: sp.get('hideHeader') === '1',
    shareToken: (sp.get('share') || '').trim(),
  }
}

export function useEmbedAutoResize(
  ref: React.RefObject<HTMLElement | null>,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || window.parent === window) {
      return
    }
    const el = ref.current
    if (!el) return

    let lastHeight = 0
    let timer = 0
    let targetOrigin = '*'
    try {
      if (document.referrer) {
        targetOrigin = new URL(document.referrer).origin
      }
    } catch {
      targetOrigin = '*'
    }

    const report = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage(
          { type: 'dootask:fieldservice:resize', height: h },
          targetOrigin,
        )
      }
    }

    report()
    const ro = new ResizeObserver(() => {
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(report, 50)
    })
    ro.observe(el)

    return () => {
      if (timer) window.clearTimeout(timer)
      ro.disconnect()
    }
  }, [ref, enabled])
}
