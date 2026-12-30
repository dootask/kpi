import { useEffect, useState } from 'react'
import { Award, Copy, ExternalLink, Printer, ShieldCheck, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { copyToClipboard, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CertificateItem } from '@/lib/types'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

export function buildPublicVerifyUrl(certCode: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  return `${origin}/apps/academy/cert/${encodeURIComponent(certCode)}`
}

export function CertPreviewModal({
  open,
  cert,
  onClose,
}: {
  open: boolean
  cert: CertificateItem | null
  onClose: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)
  const frozen = useFrozenSnapshot(cert)
  const displayCert = cert ?? frozen

  const [qrDataUrl, setQrDataUrl] = useState('')

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open || !displayCert) return
    let cancelled = false
    const url = buildPublicVerifyUrl(displayCert.certCode)
    void import('qrcode')
      .then((QR) =>
        QR.toDataURL(url, {
          width: 160,
          margin: 1,
          color: { dark: '#1f2329', light: '#ffffff' },
        }),
      )
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, displayCert])

  if (!rendered || !displayCert) return null

  const verifyUrl = buildPublicVerifyUrl(displayCert.certCode)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={state}
        onClick={onClose}
        className="ac-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        data-state={state}
        className="ac-modal-panel relative z-10 flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3 md:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <Award className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
            <span className="truncate text-sm font-semibold text-[var(--text)]">
              电子结业证书预览（A4 横版）
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const ok = await copyToClipboard(verifyUrl)
                await showToast(
                  ok ? 'success' : 'error',
                  ok ? '已复制免登录验真链接' : '复制失败',
                )
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" />
              {t('copyVerifyLink')}
            </button>
            <a
              href={verifyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              {t('verifyOnline')}
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white ac-hover-primary"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              {t('printCert')}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Landscape Certificate Frame */}
        <div className="overflow-auto p-3 sm:p-5">
          <div
            id="ac-cert-print-area"
            className="relative mx-auto w-full max-w-[820px] overflow-hidden rounded-2xl border-4 border-[#84c56a]/30 bg-gradient-to-br from-[#ffffff] via-[#f9fcf7] to-[#eef7ea] p-4 text-[#1f2329] shadow-sm sm:border-8 sm:p-8 md:aspect-[297/210] md:p-12"
          >
            {/* Inner Gold-Green Frame */}
            <div className="flex h-full flex-col justify-between gap-4 rounded-xl border-2 border-[#84c56a]/50 p-4 sm:p-6 md:gap-0 md:p-8">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#84c56a] text-white">
                    <ShieldCheck className="h-5 w-5" />
                  </span>
                  <div>
                    <div className="text-xs font-semibold tracking-widest text-[#347d1a] uppercase">
                      ENTERPRISE ACADEMY
                    </div>
                    <div className="text-[11px] text-[#646a73]">
                      企业学习与在线认证中心
                    </div>
                  </div>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold leading-none ${
                    displayCert.status === 'valid'
                      ? 'bg-[#84c56a]/20 text-[#347d1a]'
                      : 'bg-[#f04a4a]/15 text-[#d12c32]'
                  }`}
                >
                  {displayCert.status === 'valid' ? '官方认证有效' : '证书已吊销'}
                </span>
              </div>

              <div className="my-auto py-4 text-center">
                <div className="text-xs font-medium tracking-[0.3em] text-[#646a73] uppercase">
                  CERTIFICATE OF COMPLETION
                </div>
                <h1 className="mt-2 text-2xl font-bold tracking-wide text-[#1f2329] md:text-3xl">
                  结 业 认 证 证 书
                </h1>
                <p className="mt-4 text-sm text-[#646a73]">兹证明</p>
                <div className="mt-1.5 inline-block border-b-2 border-[#84c56a] px-8 pb-1 text-2xl font-bold text-[#1f2329] md:text-3xl">
                  {displayCert.holderName}
                </div>
                <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[#4e5969]">
                  已完成企业培训学习并通过考核，荣获
                  <strong className="mx-1 text-[#347d1a]">
                    《{displayCert.certTitle}》
                  </strong>
                  认证资格，特发此证，以资鼓励。
                </p>
                <div className="mt-2 text-xs text-[#646a73]">
                  考核项目：{displayCert.examTitle}
                  {displayCert.courseTitle
                    ? ` · 关联课程：${displayCert.courseTitle}`
                    : ''}
                  {` · 考核成绩：${displayCert.score} / ${displayCert.maxScore} 分`}
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-4 border-t border-[#84c56a]/25 pt-4">
                <div className="space-y-1 text-xs text-[#646a73]">
                  <div>
                    证书防伪编码：
                    <span className="font-mono font-semibold text-[#1f2329]">
                      {displayCert.certCode}
                    </span>
                  </div>
                  <div>颁发日期：{displayCert.issuedDate}</div>
                  <div>签发机构：企业培训与考试中心</div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right text-[10px] leading-relaxed text-[#646a73]">
                    <div>微信 / 浏览器扫码</div>
                    <div>免登录官方验真</div>
                  </div>
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Verify QR"
                      className="h-18 w-18 rounded-lg border border-[#84c56a]/40 bg-white p-1"
                    />
                  ) : (
                    <div className="h-18 w-18 rounded-lg bg-[#f2f3f5]" />
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
