import type * as DooTools from '@dootask/tools'

type Tools = typeof DooTools
type Rect = Awaited<ReturnType<Tools['getCapsuleRect']>>
type SafeArea = Awaited<ReturnType<Tools['getSafeArea']>>

const CAPSULE_GAP = 12
const DRAWER_TOP = 16
const DRAWER_RIGHT = 20
const DRAWER_HEADER_SELECTOR =
  '[class*="-drawer-header"], [data-slot="drawer-header"], [data-slot="sheet-header"]'

const CAPSULE_VARS = [
  '--capsule-top',
  '--capsule-right',
  '--capsule-width',
  '--capsule-height',
  '--capsule-inset',
  '--drawer-capsule-top',
  '--drawer-capsule-inset',
] as const

let tools: Tools | null = null
let wideQuery: MediaQueryList | null = null
let canMoveCapsule = false
let safeTop = 0
let safeBottom = 0
let capsuleBottom = 0
let capsuleWidth = 0
let capsuleHeight = 30
let openDrawers = 0
let movedPosition: { top: number; right: number } | null = null
let lastDrawerSent: { top: number; right: number } | null = null
let restoreGuardUntil = 0
let drawerActive = false
let restoringCapsule = false
let moveSeq = 0
let observedHeader: HTMLElement | null = null
let headerResizeObserver: ResizeObserver | null = null
let headerMutationObserver: MutationObserver | null = null
let syncRaf = 0

function rootStyle(): CSSStyleDeclaration {
  return document.documentElement.style
}

function overlayTop(): number {
  return Math.max(safeTop, capsuleBottom)
}

function syncOverlayTop(): void {
  rootStyle().setProperty('--overlay-top', `${overlayTop()}px`)
}

export function overlayCollisionPadding(): {
  top: number
  bottom: number
  left: number
  right: number
} {
  return {
    top: overlayTop() + 8,
    bottom: safeBottom + 8,
    left: 8,
    right: 8,
  }
}

function findActiveDrawerHeader(): HTMLElement | null {
  const nodes = document.querySelectorAll<HTMLElement>(DRAWER_HEADER_SELECTOR)
  let fallbackEl: HTMLElement | null = null
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const el = nodes[i]
    const rect = el.getBoundingClientRect()
    if (rect.height <= 0 || rect.width <= 0) continue
    if (!el.closest('[data-state="closed"]')) return el
    fallbackEl ??= el
  }
  return fallbackEl
}

function measureDrawerCapsuleTop(allowFallback: boolean): number | null {
  const fallback = safeTop + DRAWER_TOP
  const header = findActiveDrawerHeader()
  if (!header) return allowFallback ? fallback : null
  const rect = header.getBoundingClientRect()
  if (rect.height <= 0) return allowFallback ? fallback : null
  const cs = window.getComputedStyle(header)
  const padTop = parseFloat(cs.paddingTop) || 0
  const padBottom = parseFloat(cs.paddingBottom) || 0
  const borderTop = parseFloat(cs.borderTopWidth) || 0
  const borderBottom = parseFloat(cs.borderBottomWidth) || 0
  const contentHeight = Math.max(
    0,
    rect.height - padTop - padBottom - borderTop - borderBottom,
  )
  const capH = capsuleHeight > 0 ? capsuleHeight : 30
  const top = Math.round(
    rect.top + borderTop + padTop + (contentHeight - capH) / 2,
  )
  return Math.max(safeTop + 8, top)
}

function scheduleDrawerCapsuleSync(): void {
  if (syncRaf) return
  syncRaf = window.requestAnimationFrame(() => {
    syncRaf = 0
    syncDrawerCapsule(true)
  })
}

function stopObservingDrawerHeader(): void {
  if (syncRaf) {
    window.cancelAnimationFrame(syncRaf)
    syncRaf = 0
  }
  headerResizeObserver?.disconnect()
  headerResizeObserver = null
  headerMutationObserver?.disconnect()
  headerMutationObserver = null
  observedHeader = null
}

function ensureObservingDrawerHeader(): void {
  if (openDrawers <= 0 || !wideQuery?.matches) {
    stopObservingDrawerHeader()
    return
  }
  const activeHeader = findActiveDrawerHeader()
  if (activeHeader !== observedHeader) {
    headerResizeObserver?.disconnect()
    observedHeader = activeHeader
    if (activeHeader && typeof ResizeObserver !== 'undefined') {
      headerResizeObserver = new ResizeObserver(scheduleDrawerCapsuleSync)
      headerResizeObserver.observe(activeHeader)
    }
  }
  if (!headerMutationObserver && typeof MutationObserver !== 'undefined') {
    headerMutationObserver = new MutationObserver(scheduleDrawerCapsuleSync)
    headerMutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-state', 'class'],
    })
  }
}

function applyActiveOverlayRect(rect: Rect): void {
  const width = Math.max(0, Number(rect.width) || 0)
  const height = Math.max(0, Number(rect.height) || 0)
  const top = Math.max(0, Number(rect.top) || 0)
  if (height > 0) capsuleHeight = height
  if (width > 0) {
    capsuleWidth = width
    capsuleBottom = top + height
  } else {
    capsuleBottom = 0
  }
  syncOverlayTop()
}

function syncDrawerCapsule(allowFallback = true): void {
  const wantActive = openDrawers > 0 && Boolean(wideQuery?.matches)
  if (!wantActive) {
    stopObservingDrawerHeader()
  } else {
    ensureObservingDrawerHeader()
  }
  if (!tools || !canMoveCapsule || !capsuleWidth) {
    drawerActive = false
    return
  }
  const style = rootStyle()
  const drawerTop = safeTop + DRAWER_TOP
  style.setProperty('--drawer-capsule-top', `${drawerTop}px`)
  style.setProperty(
    '--drawer-capsule-inset',
    `${DRAWER_RIGHT + capsuleWidth + CAPSULE_GAP}px`,
  )

  if (wantActive) {
    const wasRestoring = restoringCapsule
    drawerActive = true
    restoringCapsule = false
    if (wasRestoring) moveSeq += 1
    const measuredTop = measureDrawerCapsuleTop(allowFallback)
    if (measuredTop === null) return
    const want = { top: measuredTop, right: DRAWER_RIGHT }
    if (
      movedPosition &&
      want.top === movedPosition.top &&
      want.right === movedPosition.right
    ) {
      return
    }
    movedPosition = want
    lastDrawerSent = want
    const seq = ++moveSeq
    tools
      .setCapsulePosition(want)
      .then((rect) => {
        if (seq !== moveSeq) return
        if (rect && typeof rect === 'object') {
          lastDrawerSent = {
            top: Math.max(0, Number(rect.top) || 0),
            right: Math.max(0, Number(rect.right) || 0),
          }
          applyActiveOverlayRect(rect)
        }
      })
      .catch(() => {})
    return
  }

  if (drawerActive || movedPosition) {
    drawerActive = false
    movedPosition = null
    restoringCapsule = true
    const seq = ++moveSeq
    tools
      .setCapsulePosition(null)
      .then((rect) => {
        if (seq !== moveSeq) return
        restoringCapsule = false
        restoreGuardUntil = performance.now() + 500
        if (rect && typeof rect === 'object') {
          applyCapsule(rect)
        }
      })
      .catch(() => {
        if (seq === moveSeq) {
          restoringCapsule = false
          restoreGuardUntil = performance.now() + 500
        }
      })
  }
}

function handleCapsuleChangeEvent(rect: Rect): void {
  if (drawerActive || restoringCapsule) {
    applyActiveOverlayRect(rect)
    return
  }
  const top = Math.max(0, Number(rect.top) || 0)
  const right = Math.max(0, Number(rect.right) || 0)
  // Ignore stale out-of-order capsule_change events from a just-closed drawer's setCapsulePosition(want)
  if (
    lastDrawerSent &&
    top === lastDrawerSent.top &&
    right === lastDrawerSent.right &&
    performance.now() < restoreGuardUntil
  ) {
    const seq = moveSeq
    tools
      ?.getCapsuleRect()
      .then((fresh) => {
        if (seq !== moveSeq || drawerActive || restoringCapsule) return
        applyCapsule(fresh)
      })
      .catch(() => {})
    return
  }
  applyCapsule(rect)
}

function applyCapsule(rect: Rect): void {
  const width = Math.max(0, Number(rect.width) || 0)
  const height = Math.max(0, Number(rect.height) || 0)
  if (height > 0) capsuleHeight = height
  if (drawerActive || restoringCapsule) {
    applyActiveOverlayRect(rect)
    return
  }
  const top = Math.max(0, Number(rect.top) || 0)
  const right = Math.max(0, Number(rect.right) || 0)

  capsuleWidth = width
  capsuleBottom = width > 0 ? top + height : 0
  const style = rootStyle()

  if (width > 0) {
    style.setProperty('--capsule-top', `${top}px`)
    style.setProperty('--capsule-right', `${right}px`)
    style.setProperty('--capsule-width', `${width}px`)
    style.setProperty('--capsule-height', `${height}px`)
    style.setProperty('--capsule-inset', `${right + width + CAPSULE_GAP}px`)
    syncDrawerCapsule()
  } else {
    for (const key of CAPSULE_VARS) {
      style.removeProperty(key)
    }
  }
  syncOverlayTop()
}

function applySafeArea(area: SafeArea): void {
  safeTop = Math.max(0, Number(area.top) || 0)
  safeBottom = Math.max(0, Number(area.bottom) || 0)
  const style = rootStyle()
  style.setProperty('--safe-top', `${safeTop}px`)
  style.setProperty('--safe-bottom', `${safeBottom}px`)
  style.setProperty('--safe-area-top', `${safeTop}px`)
  style.setProperty('--safe-area-bottom', `${safeBottom}px`)
  syncOverlayTop()
  syncDrawerCapsule()
}

export async function connectHostLayout(sdk: Tools): Promise<() => void> {
  tools = sdk
  wideQuery = window.matchMedia('(min-width: 768px)')
  const handleWideChange = () => syncDrawerCapsule(true)
  const offs = [
    sdk.onSafeAreaChange(applySafeArea),
    sdk.onCapsuleChange(handleCapsuleChangeEvent),
  ]
  wideQuery.addEventListener('change', handleWideChange)

  const [area, rect, moveSupported] = await Promise.all([
    sdk.getSafeArea().catch(() => ({ top: 0, bottom: 0 })),
    sdk.getCapsuleRect().catch(() => ({ top: 0, right: 0, width: 0, height: 0 })),
    sdk.isSupported('setCapsulePosition').catch(() => false),
  ])
  canMoveCapsule = moveSupported
  applySafeArea(area)
  applyCapsule(rect)

  return () => {
    stopObservingDrawerHeader()
    for (const off of offs) off()
    wideQuery?.removeEventListener('change', handleWideChange)
    if (drawerActive || movedPosition) {
      drawerActive = false
      movedPosition = null
      restoringCapsule = false
      moveSeq += 1
      sdk.setCapsulePosition(null).catch(() => {})
    }
    tools = null
    wideQuery = null
  }
}

export function holdDrawerCapsule(): () => void {
  openDrawers += 1
  if (openDrawers === 1) {
    syncDrawerCapsule(false)
    scheduleDrawerCapsuleSync()
  } else {
    scheduleDrawerCapsuleSync()
  }
  let released = false
  return () => {
    if (released) return
    released = true
    openDrawers = Math.max(0, openDrawers - 1)
    syncDrawerCapsule(true)
  }
}
