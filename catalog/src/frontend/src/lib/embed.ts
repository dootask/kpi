import { useEffect } from 'react'

export function isEmbedMode(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('embed') === '1'
}

export function isHideHeaderMode(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('hideHeader') === '1'
}

export function useEmbedResize(rootRef: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!isEmbedMode() || typeof window === 'undefined') return
    if (window.parent === window) return
    const el = rootRef.current
    if (!el) return

    let lastHeight = 0
    let timer = 0

    const post = () => {
      const height = Math.ceil(el.getBoundingClientRect().height)
      if (height > 0 && height !== lastHeight) {
        lastHeight = height
        window.parent.postMessage(
          { type: 'dootask:catalog:resize', height },
          '*',
        )
      }
    }

    post()
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(post, 50)
    })
    observer.observe(el)

    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
    }
  }, [rootRef])
}
