import { useEffect, useState } from 'react'
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Printer,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react'
import {
  buildPrintLabelsUrl,
  buildPublicScanUrl,
  regeneratePointCodeApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, copyToClipboard, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenValue,
} from '@/lib/use-animated-presence'
import type { InspectionPoint } from '@/lib/types'

export function QrStickerModal({
  point,
  onClose,
  onUpdated,
  isAdmin,
}: {
  point: InspectionPoint | null
  onClose: () => void
  onUpdated: (pt: InspectionPoint) => void
  isAdmin: boolean
}) {
  const { t } = useLocale()
  const open = point !== null
  const { rendered, state } = useAnimatedPresence(open, 180)
  const frozen = useFrozenValue(point)
  const [qrDataUrl, setQrDataUrl] = useState<string>('')
  const [copied, setCopied] = useState(false)
  const [regenerating, setRegenerating] = useState(false)

  useBackLayer(open, onClose)

  const scanUrl = frozen ? buildPublicScanUrl(frozen.scanToken) : ''

  useEffect(() => {
    if (!scanUrl || !rendered) return
    let cancelled = false
    void import('qrcode')
      .then((QR) =>
        QR.toDataURL(scanUrl, {
          width: 480,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: { dark: '#111827', light: '#ffffff' },
        }),
      )
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [scanUrl, rendered])

  if (!rendered || !frozen) return null

  async function handleCopy() {
    const ok = await copyToClipboard(scanUrl)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
      await showToast('success', '扫码打卡链接已复制')
    }
  }

  function handleDownloadPng() {
    if (!qrDataUrl || !frozen) return
    const a = document.createElement('a')
    a.href = qrDataUrl
    a.download = `QR-${frozen.code}-${frozen.name}.png`
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  async function handleRegenerate() {
    if (!frozen) return
    const ok = await confirmAction({
      title: '重置点位专属二维码？',
      content:
        '重置后将生成全新的密码学随机扫码 Token，旧贴纸二维码将立即失效，需要重新打印粘贴。',
      okType: 'warning',
    })
    if (!ok) return
    setRegenerating(true)
    try {
      const res = await regeneratePointCodeApi(frozen.id, {
        regenerateToken: true,
        regenerateVerifyCode: frozen.hasVerifyCode,
      })
      onUpdated(res.point)
      await showToast('success', '已重新生成专属二维码')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setRegenerating(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      role="dialog"
      aria-modal="true"
      data-state={state}
    >
      <div
        className="ins-backdrop fixed inset-0"
        data-state={state}
        onClick={onClose}
      />
      <div
        className="ins-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--overlay)]"
        data-state={state}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {frozen.name}
            </h3>
            <p className="truncate text-xs text-[var(--text-2)]">
              {frozen.code} · {frozen.area || '未分组'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-2)] ins-hover-fill"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* 贴纸样式预览卡片 */}
          <div className="mx-auto flex max-w-[280px] flex-col items-center rounded-2xl border border-[var(--separator)] bg-white p-4 text-center text-[#1f2329] shadow-xs">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#347d1a]">
              <ShieldCheck className="h-3.5 w-3.5" />
              一物一码 · 扫码巡检
            </div>
            <div className="text-sm font-bold leading-snug text-[#1f2329]">
              {frozen.name}
            </div>
            <div className="mt-0.5 text-[11px] text-[#646a73]">
              编号：{frozen.code}
              {frozen.location ? ` · ${frozen.location}` : ''}
            </div>
            <div className="my-3 flex h-48 w-48 items-center justify-center rounded-xl bg-white p-1">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={frozen.code}
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="h-40 w-40 animate-pulse rounded-lg bg-slate-100" />
              )}
            </div>
            <div className="text-[11px] text-[#646a73]">
              {frozen.publicScanEnabled
                ? '微信 / 手机浏览器 / 工作台扫码打卡'
                : '仅限工作台客户端扫码打卡'}
            </div>
            {frozen.verifyCode && (
              <div className="mt-1.5 rounded-md bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                防伪校验码：{frozen.verifyCode}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!qrDataUrl}
              className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition ins-hover-primary disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {t('downloadQrPng')}
            </button>
            <button
              type="button"
              onClick={() =>
                window.open(buildPrintLabelsUrl([frozen.id]), '_blank')
              }
              className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition ins-hover-fill"
            >
              <Printer className="h-3.5 w-3.5" />
              {t('printThisSticker')}
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition ins-hover-fill"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {t('copyScanLink')}
            </button>
            <button
              type="button"
              onClick={() => window.open(scanUrl, '_blank')}
              className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition ins-hover-fill"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              打开扫码页
            </button>
          </div>

          {isAdmin && (
            <div className="flex justify-end border-t border-[var(--separator)] pt-3">
              <button
                type="button"
                disabled={regenerating}
                onClick={() => void handleRegenerate()}
                className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)] hover:text-[var(--danger-text)] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${regenerating ? 'animate-spin' : ''}`}
                />
                {t('regenerateToken')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
