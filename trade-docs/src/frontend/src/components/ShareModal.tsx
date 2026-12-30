import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import { Check, Code2, Copy, ExternalLink, Link2, ShieldCheck, X } from 'lucide-react'
import {
  buildEmbedIframeCode,
  buildEmbedUrl,
  buildShareUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useAnimatedPresence, useFrozenSnapshot } from '@/lib/use-animated-presence'
import { useBackLayer } from '@/lib/back-intercept'
import { useI18n } from '@/lib/i18n'
import { showToast } from '@/lib/dootask'
import { AppSelect } from '@/components/AppSelect'
import type { ShareGrant } from '@/lib/types'

interface ShareModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  grant: ShareGrant | null
}

export function ShareModal({ open, onOpenChange, grant }: ShareModalProps) {
  const { t, locale } = useI18n()
  const { rendered, state } = useAnimatedPresence(open, 180)
  const display = useFrozenSnapshot(grant, open)

  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [hideHeader, setHideHeader] = useState(true)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en'>(locale)
  const [copiedType, setCopiedType] = useState<string>('')

  useBackLayer(open, () => onOpenChange(false))

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const rawToken = display?.raw_token ?? ''
  const shareUrl = rawToken
    ? buildShareUrl(origin, rawToken, { lang: embedLang })
    : ''
  const embedUrl = rawToken
    ? buildEmbedUrl(origin, rawToken, {
        hideHeader,
        theme: embedTheme,
        lang: embedLang,
      })
    : ''
  const embedCode = rawToken
    ? buildEmbedIframeCode(origin, rawToken, {
        hideHeader,
        theme: embedTheme,
        lang: embedLang,
      })
    : ''

  useEffect(() => {
    if (!shareUrl) {
      setQrDataUrl('')
      return
    }
    let alive = true
    QRCode.toDataURL(shareUrl, {
      width: 196,
      margin: 2,
      color: { dark: '#111827', light: '#FFFFFF' },
    })
      .then((url) => {
        if (alive) setQrDataUrl(url)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [shareUrl])

  const copyText = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedType(tag)
      void showToast('success', t('copied'))
      window.setTimeout(() => setCopiedType(''), 1800)
    } catch {
      void showToast('error', 'Clipboard unavailable')
    }
  }

  if (!rendered || !display || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] no-print">
      <div
        data-state={state}
        onClick={() => onOpenChange(false)}
        className="td-backdrop fixed inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="td-modal-panel relative z-10 flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--separator)] px-5 py-4">
          <div className="min-w-0">
            <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {t('shareModalTitle')}
            </h3>
            <p className="truncate text-xs text-[var(--text-3)]">
              {display.label} · Rev #{display.revision_no} · {display.doc_types.join(' / ')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label={t('close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Dual-Tab Switcher (UI_GUIDELINES §1.4 & §7) */}
        <div className="shrink-0 px-5 pt-4">
          <div className="grid grid-cols-2 rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('link')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                tab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{t('shareTabLink')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('embed')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                tab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>{t('shareTabEmbed')}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="flex items-start gap-2 rounded-xl bg-[var(--primary-soft)] px-3 py-2.5 text-xs text-[var(--primary-text)]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t('shareInternalExcluded')}</span>
          </div>

          {!rawToken ? (
            <div className="rounded-xl bg-[var(--fill)] p-4 text-xs text-[var(--text-2)]">
              {locale === 'zh'
                ? '安全机制仅在创建分享时返回一次明文令牌（服务端只存 SHA-256 摘要）。如需重新获取链接，请创建新的限时分享令牌。'
                : 'For security, raw share tokens are only shown once upon creation (the server stores only the SHA-256 digest). Create a new share grant to obtain a fresh link.'}
            </div>
          ) : tab === 'link' ? (
            <div className="space-y-4">
              {qrDataUrl && (
                <div className="flex flex-col items-center justify-center rounded-xl bg-[var(--block-2)] p-4">
                  <img
                    src={qrDataUrl}
                    alt="QR Code"
                    className="h-44 w-44 rounded-lg bg-white p-1.5"
                  />
                  <div className="mt-2 text-[11px] text-[var(--text-3)] tabular-nums">
                    {locale === 'zh' ? '有效期至：' : 'Expires: '}
                    {new Date(display.expires_at).toLocaleString()}
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '货代只读单证包链接' : 'Read-Only Forwarder URL'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="td-input flex-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => copyText(shareUrl, 'link')}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                  >
                    {copiedType === 'link' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{t('shareCopyLink')}</span>
                  </button>
                </div>
              </div>

              <div className="flex justify-end">
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '新窗口预览公开页' : 'Open Public Preview'}</span>
                </a>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('shareTheme')}
                  </label>
                  <AppSelect
                    value={embedTheme}
                    onValueChange={(v) => setEmbedTheme(v as EmbedTheme)}
                    options={[
                      { value: 'auto', label: 'Auto' },
                      { value: 'light', label: 'Light' },
                      { value: 'dark', label: 'Dark' },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('shareLang')}
                  </label>
                  <AppSelect
                    value={embedLang}
                    onValueChange={(v) => setEmbedLang(v as 'zh' | 'en')}
                    options={[
                      { value: 'en', label: 'English (en)' },
                      { value: 'zh', label: '简体中文 (zh)' },
                    ]}
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={hideHeader}
                  onChange={(e) => setHideHeader(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand)] rounded"
                />
                <span>{t('shareHideHeader')}</span>
              </label>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  Iframe HTML
                </label>
                <textarea
                  readOnly
                  rows={4}
                  value={embedCode}
                  className="td-textarea font-mono text-[11px]"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <a
                  href={embedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '测试嵌入链接' : 'Test Embed URL'}</span>
                </a>
                <button
                  type="button"
                  onClick={() => copyText(embedCode, 'embed')}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                >
                  {copiedType === 'embed' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{t('shareCopyEmbed')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
