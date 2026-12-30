import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { registerFallbackConfirm, type ConfirmOptions } from '@/lib/dootask'
import { useAnimatedPresence, useFrozenSnapshot } from '@/lib/use-animated-presence'
import { useBackLayer } from '@/lib/back-intercept'
import { useI18n } from '@/lib/i18n'

interface PendingConfirm {
  opts: ConfirmOptions
  resolve: (ok: boolean) => void
}

export function FallbackConfirmModal() {
  const { t } = useI18n()
  const [pending, setPending] = useState<PendingConfirm | null>(null)
  const open = pending !== null
  const { rendered, state } = useAnimatedPresence(open, 180)
  const display = useFrozenSnapshot(pending, open)

  useEffect(() => {
    registerFallbackConfirm(
      (opts) =>
        new Promise<boolean>((resolve) => {
          setPending({ opts, resolve })
        }),
    )
    return () => registerFallbackConfirm(null)
  }, [])

  const finish = (ok: boolean) => {
    const current = pending
    setPending(null)
    current?.resolve(ok)
  }

  useBackLayer(open, () => finish(false))

  if (!rendered || !display || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] no-print">
      <div
        data-state={state}
        onClick={() => finish(false)}
        className="td-backdrop fixed inset-0"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        data-state={state}
        className="td-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="shrink-0 px-5 pt-5 pb-2">
          <h3 className="text-[15px] font-semibold text-[var(--text)]">
            {display.opts.title}
          </h3>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2 text-sm text-[var(--text-2)] whitespace-pre-line">
          {display.opts.message}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 px-5 pt-3 pb-5">
          <button
            type="button"
            onClick={() => finish(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {display.opts.cancelText ?? t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => finish(true)}
            className={`inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg px-3.5 text-xs font-medium text-white ${
              display.opts.danger
                ? 'bg-[var(--danger)] hover:bg-[var(--danger-hover)]'
                : 'bg-[var(--brand)] hover:bg-[var(--brand-hover)]'
            }`}
          >
            {display.opts.confirmText ?? t('save')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
