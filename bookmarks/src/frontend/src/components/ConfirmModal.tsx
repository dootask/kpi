import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  registerFallbackConfirm,
  type ConfirmOptions,
} from '@/lib/dootask'
import { useAnimatedPresence, useFrozenSnapshot } from '@/lib/use-animated-presence'
import { useBackLayer } from '@/lib/back-intercept'
import { useI18n } from '@/lib/i18n'

interface PendingConfirm {
  opts: ConfirmOptions
  resolve: (value: boolean) => void
}

export function StandaloneConfirmHost() {
  const { t } = useI18n()
  const [pending, setPending] = useState<PendingConfirm | null>(null)
  const open = pending !== null
  const { rendered, state: animState } = useAnimatedPresence(open, 160)
  const frozen = useFrozenSnapshot(pending, open)

  useEffect(() => {
    registerFallbackConfirm(
      (opts) =>
        new Promise<boolean>((resolve) => {
          setPending({ opts, resolve })
        }),
    )
    return () => registerFallbackConfirm(null)
  }, [])

  const finish = (val: boolean) => {
    if (!pending) return
    const resolver = pending.resolve
    setPending(null)
    resolver(val)
  }

  useBackLayer(open, () => finish(false))

  if (!rendered || !frozen || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={animState}
        onClick={() => finish(false)}
        className="bm-backdrop fixed inset-0"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        data-state={animState}
        className="bm-modal-panel relative z-10 flex max-h-full w-full max-w-sm flex-col overflow-hidden rounded-2xl bg-[var(--block)] p-5 text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <h3 className="text-[15px] font-semibold text-[var(--text)]">
          {frozen.opts.title}
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-2)]">
          {frozen.opts.message}
        </p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => finish(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {frozen.opts.cancelText || t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => finish(true)}
            className={`inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg px-3.5 text-[13px] font-medium text-white transition-colors ${
              frozen.opts.danger
                ? 'bg-[var(--danger)] hover:bg-[var(--danger-hover)]'
                : 'bg-[var(--brand)] hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)]'
            }`}
          >
            {frozen.opts.confirmText || t('confirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
