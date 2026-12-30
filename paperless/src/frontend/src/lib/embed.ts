import { useEffect } from 'react'

export function useEmbedResize(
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
    const targetOrigin =
      document.referrer && document.referrer.startsWith('http')
        ? new URL(document.referrer).origin
        : window.location.origin

    const report = () => {
      const height = Math.ceil(el.getBoundingClientRect().height)
      if (height > 0 && height !== lastHeight) {
        lastHeight = height
        window.parent.postMessage(
          { type: 'dootask:paperless:resize', height },
          targetOrigin,
        )
      }
    }

    report()
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(report, 50)
    })
    ro.observe(el)

    return () => {
      window.clearTimeout(timer)
      ro.disconnect()
    }
  }, [ref, enabled])
}
