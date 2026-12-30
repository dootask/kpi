import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { type ConfirmOptions, registerFallbackConfirm } from '@/lib/dootask'
import { useAnimatedPresence, useFrozenSnapshot } from '@/lib/use-animated-presence'
import { useBackLayer } from '@/lib/back-intercept'
import { useLocale } from '@/lib/i18n'

/**
 * Local theme-aware confirm dialog used ONLY when host dialog.confirm is unavailable
 * (e.g. standalone browser mode). Always respects --overlay-top and back stack.
 */
export function FallbackConfirmHost() {
  const { t } = useLocale()
  const [pending, setPending] = useState<ConfirmOptions | null>(null)
  const resolverRef = useRef<((ok: boolean) => void) | null>(null)

  useEffect(() => {
    registerFallbackConfirm((opts) => {
      return new Promise<boolean>((resolve) => {
        resolverRef.current = resolve
        setPending(opts)
      })
    })
    return () => {
      registerFallbackConfirm(null)
    }
  }, [])

  const finish = (ok: boolean) => {
    const fn = resolverRef.current
    resolverRef.current = null
    setPending(null)
    fn?.(ok)
  }

  const open = Boolean(pending)
  const { rendered, state } = useAnimatedPresence(open, 160)
  const display = useFrozenSnapshot(pending, open)

  useBackLayer(open, () => finish(false))

  if (!rendered || !display || typeof document === 'undefined') return null

  const isVisible = state === 'open'
  const okBtnClass =
    display.okType === 'danger'
      ? 'bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]'
      : display.okType === 'warning'
        ? 'bg-[var(--warning)] text-white'
        : 'bg-[var(--brand)] text-white wb-hover-primary'

  return createPortal(
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] transition-opacity duration-160 motion-reduce:transition-none ${
        isVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      onClick={() => finish(false)}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        data-state={state}
        className={`w-full max-w-sm rounded-2xl bg-[var(--overlay)] p-5 text-[var(--text)] transition-all duration-160 motion-reduce:transition-none ${
          isVisible ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-95 translate-y-2'
        }`}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-[15px] font-semibold text-[var(--text)]">
          {display.title}
        </h3>
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-2)]">
          {display.content}
        </p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => finish(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text)] wb-hover-button"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => finish(true)}
            className={`inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg pointer-coarse:rounded-[10px] px-3.5 text-[13px] font-medium transition-colors ${okBtnClass}`}
          >
            {t('confirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
