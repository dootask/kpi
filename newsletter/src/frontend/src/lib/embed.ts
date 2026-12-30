import { useEffect } from 'react'

export function isEmbedMode(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('embed') === '1'
}

export function isHideHeaderMode(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('hideHeader') === '1'
}

export function useEmbedAutoResize(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!isEmbedMode()) return
    if (typeof window === 'undefined' || window.parent === window) return
    const el = ref.current
    if (!el) return

    let lastHeight = 0
    let timer = 0

    const report = () => {
      const height = Math.ceil(el.getBoundingClientRect().height)
      if (height > 0 && height !== lastHeight) {
        lastHeight = height
        window.parent.postMessage(
          { type: 'dootask:newsletter:resize', height },
          '*',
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
  }, [ref])
}
