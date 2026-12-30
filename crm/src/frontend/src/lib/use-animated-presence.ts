import { useEffect, useState } from 'react'

/**
 * 轻量进出场过渡挂载 Hook：
 * - open=true 时先挂载 data-state="closed"，双 rAF 切到 data-state="open" 触发平滑进场；
 * - open=false 时立刻切到 data-state="closed"，等待 exitDurationMs 离场动画结束后再卸载，
 *   避免关闭退场期间内容提前卸载或抖动。
 */
export function useAnimatedPresence(
  open: boolean,
  exitDurationMs = 220,
): { mounted: boolean; state: 'open' | 'closed' } {
  const [mounted, setMounted] = useState(open)
  const [state, setState] = useState<'open' | 'closed'>('closed')

  // Effect 1: Manage mount / delayed unmount lifecycle without render-phase setState
  // and without scheduling redundant timers once already unmounted.
  useEffect(() => {
    if (open) {
      if (!mounted) setMounted(true)
      return
    }
    if (!mounted) return

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (reducedMotion) {
      setMounted(false)
      return
    }
    const timer = window.setTimeout(() => {
      setMounted(false)
    }, exitDurationMs)
    return () => {
      window.clearTimeout(timer)
    }
  }, [open, mounted, exitDurationMs])

  // Effect 2: Drive 'closed' <-> 'open' only after DOM is committed (`mounted === true`),
  // forcing a synchronous style/layout flush before rAF so the browser never skips
  // the initial `closed` frame when transitioning to `open`.
  useEffect(() => {
    if (!open) {
      setState((prev) => (prev === 'closed' ? prev : 'closed'))
      return
    }
    if (!mounted) return

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (reducedMotion) {
      setState('open')
      return
    }

    void document.documentElement.offsetHeight

    let raf2 = 0
    const raf1 = window.requestAnimationFrame(() => {
      void document.documentElement.offsetHeight
      raf2 = window.requestAnimationFrame(() => {
        setState('open')
      })
    })
    return () => {
      window.cancelAnimationFrame(raf1)
      if (raf2) window.cancelAnimationFrame(raf2)
    }
  }, [open, mounted])

  return { mounted, state }
}
