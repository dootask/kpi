import { useEffect } from 'react'

export function isEmbedMode(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('embed') === '1'
}

export function isHideHeaderMode(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('hideHeader') === '1'
}

export function useEmbedResizeReporter(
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

    const report = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        let targetOrigin = '*'
        try {
          if (document.referrer) {
            targetOrigin = new URL(document.referrer).origin
          }
        } catch {
          targetOrigin = '*'
        }
        window.parent.postMessage(
          { type: 'dootask:shopfloor:resize', height: h },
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
