import { createPortal } from 'react-dom'
import { Printer, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

export interface PrintableCertificate {
  certNo?: string
  renderedTitle: string
  renderedSubtitle: string
  renderedBody: string
  renderedFooter: string
  companyName: string
  issueDate: string
}

function formatCnDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd)
  if (!m) return ymd
  return `${m[1]}年${Number(m[2])}月${Number(m[3])}日`
}

export function PrintCertificateModal({
  certificate,
  onClose,
}: {
  certificate: PrintableCertificate | null
  onClose: () => void
}) {
  const { t } = useLocale()
  const open = Boolean(certificate)
  const { rendered, state } = useAnimatedPresence(open, 180)
  const cert = useFrozenSnapshot(certificate, open)

  useBackLayer(open, onClose)

  if (!rendered || !cert || typeof document === 'undefined') return null

  return createPortal(
    <div
      data-state={state}
      onClick={onClose}
      className="rs-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]"
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        onClick={(e) => e.stopPropagation()}
        className="rs-modal-panel relative z-10 flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="rs-no-print flex shrink-0 items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] rs-hover-fill"
              aria-label={t('close')}
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="truncate text-sm font-semibold">
              {t('printModalTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3.5 text-xs font-semibold text-white rs-hover-primary"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{t('printNow')}</span>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[var(--canvas)] p-3 md:p-6">
          {/* Pure White Official A4 Certificate Sheet */}
          <div className="rs-print-sheet mx-auto flex min-h-[680px] max-w-[794px] flex-col justify-between rounded-xl bg-white p-8 text-[#1f2329] shadow-sm md:min-h-[960px] md:p-16">
            <div>
              {/* Top Company Letterhead */}
              <div className="flex items-center justify-between border-b-2 border-[#1f2329] pb-4 text-xs text-[#646a73]">
                <span className="text-sm font-bold tracking-wide text-[#1f2329]">
                  {cert.companyName}
                </span>
                {cert.certNo && (
                  <span className="font-mono">
                    {t('certNoLabel')}：{cert.certNo}
                  </span>
                )}
              </div>

              {/* Document Title */}
              <div className="mt-10 text-center">
                <h1 className="text-2xl font-bold tracking-[0.22em] text-[#1f2329] md:text-3xl">
                  {cert.renderedTitle}
                </h1>
                {cert.renderedSubtitle && (
                  <p className="mt-2 text-xs font-semibold tracking-[0.18em] text-[#646a73]">
                    {cert.renderedSubtitle}
                  </p>
                )}
              </div>

              {/* Body Paragraphs */}
              <div className="mt-10 space-y-5 text-[15px] leading-[2.1] text-[#1f2329]">
                {cert.renderedBody
                  .split(/\n{2,}/)
                  .filter((p) => p.trim() !== '')
                  .map((para, idx) => (
                    <p
                      key={idx}
                      className="whitespace-pre-line indent-8 text-justify"
                    >
                      {para.trim()}
                    </p>
                  ))}
              </div>
            </div>

            {/* Official Signature & Seal Area */}
            <div className="mt-14">
              <div className="flex justify-end">
                <div className="relative min-w-[220px] pr-2 text-right">
                  <div className="pointer-events-none absolute -top-5 right-28 flex h-24 w-24 items-center justify-center rounded-full border-2 border-dashed border-[#d12c32]/45 text-center text-[10px] leading-tight text-[#d12c32]/65">
                    <span className="whitespace-pre-line px-2">
                      {t('officialSealBox')}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-[#1f2329]">
                    {cert.companyName}
                  </div>
                  <div className="mt-1 text-xs text-[#4b5563]">人力资源部</div>
                  <div className="mt-2 text-xs tabular-nums text-[#4b5563]">
                    {formatCnDate(cert.issueDate)}
                  </div>
                </div>
              </div>

              {cert.renderedFooter && (
                <div className="mt-10 border-t border-neutral-200 pt-3 text-[11px] leading-relaxed text-[#646a73]">
                  {cert.renderedFooter}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
