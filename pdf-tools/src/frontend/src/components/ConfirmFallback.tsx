import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBackLayer } from '@/lib/back-intercept'
import { registerFallbackConfirm } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import { useAnimatedPresence, useFrozenSnapshot } from '@/lib/use-animated-presence'

interface ConfirmState {
  title: string
  message: string
  danger?: boolean
  confirmText?: string
  cancelText?: string
  resolve: (value: boolean) => void
}

export function ConfirmFallbackHost() {
  const { t } = useI18n()
  const [current, setCurrent] = useState<ConfirmState | null>(null)
  const open = current !== null
  const { rendered, state } = useAnimatedPresence(open, 170)
  const snap = useFrozenSnapshot(current, open)

  useEffect(() => {
    registerFallbackConfirm((opts) => {
      return new Promise<boolean>((resolve) => {
        setCurrent({ ...opts, resolve })
      })
    })
    return () => registerFallbackConfirm(null)
  }, [])

  const finish = (val: boolean) => {
    if (!current) return
    const res = current.resolve
    setCurrent(null)
    res(val)
  }

  useBackLayer(open, () => finish(false))

  if (!rendered || !snap || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={state}
        onClick={() => finish(false)}
        className="pt-backdrop fixed inset-0"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        data-state={state}
        className="pt-modal-panel relative z-10 flex max-h-full w-full max-w-sm flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="px-5 pt-5 pb-3">
          <h3 className="text-[15px] font-semibold text-[var(--text)]">
            {snap.title}
          </h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-2)]">
            {snap.message}
          </p>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 px-5 pt-2 pb-5">
          <button
            type="button"
            onClick={() => finish(false)}
            className="pt-btn-secondary"
          >
            {snap.cancelText ?? t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => finish(true)}
            className={
              snap.danger
                ? 'inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg pointer-coarse:rounded-[10px] bg-[var(--danger)] px-3.5 text-[13px] pointer-coarse:text-[14px] font-medium text-white transition-colors hover:bg-[var(--danger-hover)]'
                : 'pt-btn-primary'
            }
          >
            {snap.confirmText ?? t('confirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
