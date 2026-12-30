import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import { Check, Code2, Copy, Link2, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { useHost, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'

interface ShareEmbedModalProps {
  open: boolean
  title: string
  url: string
  embedUrl: string
  subtitle?: string
  onClose: () => void
}

export function ShareEmbedModal({
  open,
  title,
  url,
  embedUrl,
  subtitle,
  onClose,
}: ShareEmbedModalProps) {
  const { t } = useI18n()
  const { theme } = useHost()
  const { rendered, state } = useAnimatedPresence(open, 160)
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>(theme)
  const [copied, setCopied] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    setEmbedTheme(theme)
  }, [theme])

  useEffect(() => {
    if (!open || !url) return
    QRCode.toDataURL(url, { width: 220, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''))
  }, [open, url])

  if (!rendered) return null

  const fullEmbedUrl = `${embedUrl}${embedUrl.includes('?') ? '&' : '?'}embed=1&theme=${embedTheme}`
  const iframeCode = `<iframe src="${fullEmbedUrl}" style="width:100%;min-height:560px;border:0;color-scheme:${embedTheme};" allow="clipboard-write"></iframe>`

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      void showToast('success', t('copied'))
      setTimeout(() => setCopied(false), 1800)
    } catch {
      void showToast('error', '复制失败')
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      data-state={state}
      role="dialog"
      aria-modal="true"
    >
      <div className="es-backdrop fixed inset-0" data-state={state} onClick={onClose} />
      <div
        className="es-modal-panel relative z-10 flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        data-state={state}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 py-4">
          <div className="min-w-0">
            <h3 className="truncate text-[15px] font-semibold">{title}</h3>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pb-3">
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('link')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                tab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Link2 className="h-3.5 w-3.5" />
              链接与二维码
            </button>
            <button
              type="button"
              onClick={() => setTab('embed')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                tab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Code2 className="h-3.5 w-3.5" />
              嵌入网站
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5">
          {tab === 'link' ? (
            <>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={url}
                  className="es-input font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => copyText(url)}
                  className="es-btn-primary shrink-0"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {t('copy')}
                </button>
              </div>
              {qrDataUrl && (
                <div className="flex flex-col items-center justify-center rounded-xl bg-[var(--block-2)] p-4">
                  <img
                    src={qrDataUrl}
                    alt="QR Code"
                    className="h-44 w-44 rounded-lg bg-white p-2"
                  />
                  <p className="mt-2 text-xs text-[var(--text-3)]">
                    扫码打开独立签署/验真页面（撤回后链接即时失效）
                  </p>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--text-2)]">嵌入主题色</span>
                <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                  {(['light', 'dark'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setEmbedTheme(m)}
                      className={`h-[28px] rounded-[10px] px-3 text-xs font-medium ${
                        embedTheme === m
                          ? 'bg-[var(--segment)] text-[var(--text)]'
                          : 'text-[var(--text-2)]'
                      }`}
                    >
                      {m === 'light' ? '浅色' : '深色'}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                readOnly
                rows={4}
                value={iframeCode}
                className="w-full rounded-xl bg-[var(--fill)] p-3 font-mono text-xs text-[var(--text)] outline-none"
              />
              <p className="text-xs text-[var(--text-3)]">
                嵌入页自动上报 <code>dootask:esign:resize</code> 高度，且仅允许预览与查看进度，实际签字将在可信顶层窗口完成。
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => copyText(iframeCode)}
                  className="es-btn-primary"
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制嵌入代码
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
