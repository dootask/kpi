import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Camera, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { useT } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface BarcodeScannerModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDetected: (code: string) => void
  title?: string
}

/**
 * Lazy-loaded @zxing/browser camera barcode/QR scanner modal.
 * Respects --overlay-top & --safe-area-bottom safe areas and provides manual input fallback.
 */
export function BarcodeScannerModal({
  open,
  onOpenChange,
  onDetected,
  title,
}: BarcodeScannerModalProps) {
  const t = useT()
  const { rendered, state } = useAnimatedPresence(open, 180)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const onDetectedRef = useRef(onDetected)
  const onOpenChangeRef = useRef(onOpenChange)
  const tRef = useRef(t)
  onDetectedRef.current = onDetected
  onOpenChangeRef.current = onOpenChange
  tRef.current = t
  const [error, setError] = useState('')
  const [manual, setManual] = useState('')
  const close = () => onOpenChange(false)

  useBackLayer(open, close)

  useEffect(() => {
    if (!open) return
    let stopped = false
    let stopControls: { stop: () => void } | null = null
    setError('')

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(
          tRef.current(
            '当前环境不支持摄像头调用（需要 HTTPS 安全上下文），请使用条码枪或下方手动输入。',
            'Camera unavailable (requires HTTPS secure context). Use a barcode gun or manual input below.',
          ),
        )
        return
      }
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser')
        if (stopped || !videoRef.current) return
        const reader = new BrowserMultiFormatReader()
        const controls = await reader.decodeFromVideoDevice(
          undefined,
          videoRef.current,
          (result) => {
            if (stopped || !result) return
            const text = result.getText().trim()
            if (text) {
              stopped = true
              controls.stop()
              onDetectedRef.current(text)
              onOpenChangeRef.current(false)
            }
          },
        )
        stopControls = controls
        if (stopped) controls.stop()
      } catch {
        if (!stopped) {
          setError(
            tRef.current(
              '无法打开摄像头，请检查权限或直接使用条码枪/手动录入。',
              'Failed to access camera. Check permissions or enter code manually.',
            ),
          )
        }
      }
    }

    void start()
    return () => {
      stopped = true
      stopControls?.stop()
    }
  }, [open])

  if (!rendered || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={state}
        onClick={close}
        className="mr-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="mr-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-4 py-3">
          <div className="flex items-center gap-2 font-semibold text-[15px]">
            <Camera className="size-4 text-[var(--primary-text)]" />
            <span>{title ?? t('摄像头扫码', 'Camera Scanner')}</span>
          </div>
          <button
            type="button"
            onClick={close}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] mr-hover-fill"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-black">
            <video
              ref={videoRef}
              className="h-full w-full object-cover"
              playsInline
              muted
            />
            <div className="pointer-events-none absolute inset-6 rounded-lg border-2 border-[var(--brand)]/80" />
          </div>

          {error && (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
              {error}
            </div>
          )}

          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const v = manual.trim()
              if (!v) return
              onDetected(v)
              setManual('')
              onOpenChange(false)
            }}
          >
            <input
              type="text"
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder={t('手动输入条码/运单号兜底...', 'Manual barcode fallback...')}
              className="mr-input flex-1"
            />
            <button
              type="submit"
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white mr-hover-primary"
            >
              {t('确认', 'Apply')}
            </button>
          </form>
        </div>
      </div>
    </div>,
    document.body,
  )
}
