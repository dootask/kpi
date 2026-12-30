import { useEffect, useRef } from 'react'

const BASE_Z = 50
const STEP_Z = 10

interface StackEntry {
  key: symbol
  zIndex: number
}

const activeStack: Array<StackEntry> = []

function ensureInStack(key: symbol): number {
  const existing = activeStack.find((entry) => entry.key === key)
  if (existing) return existing.zIndex
  const maxZ = activeStack.reduce(
    (max, entry) => Math.max(max, entry.zIndex),
    BASE_Z - STEP_Z,
  )
  const zIndex = maxZ + STEP_Z
  activeStack.push({ key, zIndex })
  return zIndex
}

function removeFromStack(key: symbol): void {
  const idx = activeStack.findIndex((entry) => entry.key === key)
  if (idx >= 0) activeStack.splice(idx, 1)
}

/**
 * Allocates a monotonically increasing z-index (50, 60, 70, ...) for stacked
 * drawers. The assigned z-index is frozen while closing so the exiting drawer
 * animates out strictly above any underlying drawer.
 */
export function useDrawerZIndex(open: boolean): number {
  const keyRef = useRef<symbol | null>(null)
  if (!keyRef.current) {
    keyRef.current = Symbol('drawer-layer')
  }
  const lastZRef = useRef<number>(BASE_Z)

  if (open) {
    lastZRef.current = ensureInStack(keyRef.current)
  }

  useEffect(() => {
    const key = keyRef.current!
    if (!open) {
      removeFromStack(key)
      return
    }
    lastZRef.current = ensureInStack(key)
    return () => {
      removeFromStack(key)
    }
  }, [open])

  return lastZRef.current
}
