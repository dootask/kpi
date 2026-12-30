import { useEffect, useRef, useState } from 'react'

/**
 * 进出场过渡 Hook + 退场内容冻结：
 * - open=true 时先挂载，下一帧切入 'open' 触发进场过渡
 * - open=false 时切入 'closed' 触发离场过渡，durationMs 后卸载
 * - 尊重 prefers-reduced-motion: reduce
 */
export function useAnimatedPresence(
  open: boolean,
  exitDurationMs = 200,
): { rendered: boolean; state: 'open' | 'closed' } {
  const [rendered, setRendered] = useState(open)
  const [state, setState] = useState<'open' | 'closed'>('closed')

  // Effect 1: Manage mount / delayed unmount lifecycle without render-phase setState
  // and without scheduling redundant timers once already unmounted.
  useEffect(() => {
    if (open) {
      if (!rendered) setRendered(true)
      return
    }
    if (!rendered) return

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (reducedMotion) {
      setRendered(false)
      return
    }
    const timer = window.setTimeout(() => {
      setRendered(false)
    }, exitDurationMs)
    return () => {
      window.clearTimeout(timer)
    }
  }, [open, rendered, exitDurationMs])

  // Effect 2: Drive 'closed' <-> 'open' only after DOM is committed (`rendered === true`),
  // forcing a synchronous style/layout flush before rAF so the browser never skips
  // the initial `closed` frame when transitioning to `open`.
  useEffect(() => {
    if (!open) {
      setState((prev) => (prev === 'closed' ? prev : 'closed'))
      return
    }
    if (!rendered) return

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
  }, [open, rendered])

  return { rendered, state }
}

/**
 * 冻结抽屉/弹窗退场期间的数据，防止关闭动画时内容突然变空或抖动。
 */
export function useFrozenValue<T>(value: T | null): T | null {
  const ref = useRef<T | null>(value)
  if (value !== null) {
    ref.current = value
  }
  return value ?? ref.current
}
