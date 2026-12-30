import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBackLayer } from '@/lib/back-intercept'
import { registerFallbackConfirm, type ConfirmOptions } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface PendingConfirm {
  opts: ConfirmOptions
  resolve: (value: boolean) => void
}

export function FallbackConfirmModal() {
  const { t } = useI18n()
  const [pending, setPending] = useState<PendingConfirm | null>(null)
  const open = pending !== null
  const { rendered, state } = useAnimatedPresence(open, 170)
  const [retained, setRetained] = useState<ConfirmOptions | null>(null)

  useEffect(() => {
    registerFallbackConfirm((opts) => {
      return new Promise<boolean>((resolve) => {
        setRetained(opts)
        setPending({ opts, resolve })
      })
    })
    return () => registerFallbackConfirm(null)
  }, [])

  const finish = (val: boolean) => {
    if (!pending) return
    pending.resolve(val)
    setPending(null)
  }

  useBackLayer(open, () => finish(false))

  const display = open ? pending?.opts : retained
  if (!rendered || !display) return null

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] no-print">
      <div
        className="rc-backdrop fixed inset-0"
        data-state={state}
        onClick={() => finish(false)}
      />
      <div
        role="alertdialog"
        aria-modal="true"
        data-state={state}
        className="rc-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="shrink-0 px-5 pt-5 pb-2 text-[15px] font-semibold">
          {display.title}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2 text-sm whitespace-pre-line text-[var(--text-2)]">
          {display.message}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 px-5 pt-3 pb-5">
          <button
            type="button"
            onClick={() => finish(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {display.cancelText || t.common.cancel}
          </button>
          <button
            type="button"
            onClick={() => finish(true)}
            className={`inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg px-3.5 text-sm font-medium text-white transition-colors ${
              display.danger
                ? 'bg-[var(--danger)] hover:bg-[var(--danger-hover)]'
                : 'bg-[var(--brand)] hover:bg-[var(--brand-hover)]'
            }`}
          >
            {display.confirmText || t.common.confirm}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
