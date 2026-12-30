import { useEffect, useRef, useState } from 'react'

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
 * Freeze data snapshot during exit animation so closing never flickers or clears content.
 * Passing `open` ensures newly opened sessions always read the fresh record (prevents edit leaking into create).
 */
export function useFrozenSnapshot<T>(
  value: T | null | undefined,
  open?: boolean,
): T | null {
  const ref = useRef<T | null>(value ?? null)
  if (open !== undefined) {
    if (open) {
      ref.current = value ?? null
    }
    return open ? (value ?? null) : ref.current
  }
  if (value !== null && value !== undefined) {
    ref.current = value
  }
  return ref.current
}
