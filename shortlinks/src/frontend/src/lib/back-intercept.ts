import { useEffect, useRef } from 'react'

type CloseFn = () => void
type BackEvent = { source?: 'escape' | 'back' } | undefined

interface BackLayer {
  close: CloseFn
  escape: boolean
}

const stack: Array<BackLayer> = []
let windowed = false
let syncRegistration: (() => void) | null = null

const POPPER_LAYER_SELECTOR = [
  '[role="listbox"][data-state="open"]',
  '[role="menu"][data-state="open"]',
  '[data-radix-popper-content-wrapper]',
].join(',')

const OPEN_LAYER_SELECTOR = [
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  POPPER_LAYER_SELECTOR,
].join(',')

function activeLayers(): Array<BackLayer> {
  return windowed ? stack.filter((layer) => layer.escape) : stack
}

function hasAnyLayer(): boolean {
  if (typeof document === 'undefined') return false
  return (
    activeLayers().length > 0 ||
    document.querySelector(OPEN_LAYER_SELECTOR) !== null
  )
}

export function pushBackLayer(close: CloseFn, escape = true): () => void {
  const layer: BackLayer = { close, escape }
  stack.push(layer)
  syncRegistration?.()
  return () => {
    const idx = stack.lastIndexOf(layer)
    if (idx >= 0) stack.splice(idx, 1)
    syncRegistration?.()
  }
}

function closeTopLayer(event?: BackEvent): void {
  if (typeof document === 'undefined') return
  if (document.querySelector(POPPER_LAYER_SELECTOR)) {
    const target = document.activeElement ?? document.body
    const esc = new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    })
    target.dispatchEvent(esc)
    const handled = esc.defaultPrevented
    esc.preventDefault()
    if (handled) return
  }
  const top = activeLayers().at(-1)
  if (top && (top.escape || event?.source !== 'escape')) {
    top.close()
  }
}

interface BackSdk {
  onNativeBack: (cb: (event?: BackEvent) => void) => () => void
  getPresentation: () => Promise<'page' | 'window'>
  onPresentationChange: (cb: (p: 'page' | 'window') => void) => () => void
}

export function connectBackLayers(sdk: BackSdk): () => void {
  let offBack: (() => void) | null = null
  const sync = () => {
    const open = hasAnyLayer()
    if (open && !offBack) {
      offBack = sdk.onNativeBack(closeTopLayer)
    } else if (!open && offBack) {
      offBack()
      offBack = null
    }
  }

  const observer = new MutationObserver(sync)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-state'],
  })
  syncRegistration = sync

  const onPresentation = (presentation: 'page' | 'window') => {
    windowed = presentation === 'window'
    sync()
  }
  const offPresentation = sdk.onPresentationChange(onPresentation)
  sdk
    .getPresentation()
    .then(onPresentation)
    .catch(() => {})
  sync()

  return () => {
    offPresentation()
    observer.disconnect()
    if (syncRegistration === sync) syncRegistration = null
    offBack?.()
  }
}

export function connectStandaloneEscape(): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    const top = stack.at(-1)
    if (!top || !top.escape) return
    if (document.querySelector(POPPER_LAYER_SELECTOR)) return
    e.preventDefault()
    top.close()
  }
  window.addEventListener('keydown', onKeyDown)
  return () => {
    window.removeEventListener('keydown', onKeyDown)
  }
}

export function useBackLayer(
  active: boolean,
  close: CloseFn,
  options?: { escape?: boolean },
): void {
  const escape = options?.escape ?? true
  const ref = useRef(close)
  ref.current = close

  useEffect(() => {
    if (!active) return
    return pushBackLayer(() => ref.current(), escape)
  }, [active, escape])
}
