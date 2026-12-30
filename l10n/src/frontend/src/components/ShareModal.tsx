import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Code2, Copy, Link2, ShieldCheck } from 'lucide-react'
import { Modal } from './Modal'
import { t, type Lang } from '@/lib/i18n'
import { showToast } from '@/lib/host'

interface ShareModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectSlug: string
  projectName: string
  theme: 'light' | 'dark'
  lang: Lang
}

export function ShareModal({
  open,
  onOpenChange,
  projectSlug,
  projectName,
  theme,
  lang,
}: ShareModalProps) {
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrUrl, setQrUrl] = useState('')
  const [copied, setCopied] = useState<'link' | 'embed' | null>(null)
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>(theme)

  const deepLink = `${window.location.origin}/apps/l10n/?project=${encodeURIComponent(projectSlug)}&lang=${lang}`
  const embedSrc = `${window.location.origin}/apps/l10n/?project=${encodeURIComponent(projectSlug)}&embed=1&hideHeader=1&theme=${embedTheme}&lang=${lang}`
  const iframeCode = `<iframe src="${embedSrc}" width="100%" height="640" frameborder="0" style="border:0;background:transparent;color-scheme:${embedTheme};" allow="clipboard-write"></iframe>`

  useEffect(() => {
    setEmbedTheme(theme)
  }, [theme])

  useEffect(() => {
    if (!open) return
    let active = true
    QRCode.toDataURL(deepLink, { width: 184, margin: 1 })
      .then((url) => {
        if (active) setQrUrl(url)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [open, deepLink])

  const copyText = async (text: string, kind: 'link' | 'embed') => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(kind)
      showToast('success', t(lang, 'copied'))
      setTimeout(() => setCopied(null), 1600)
    } catch {
      showToast('error', 'Copy failed')
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t(lang, 'shareDeepLink')}
      description={projectName}
      maxWidthClassName="max-w-md"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-xl bg-[var(--info-soft)] px-3 py-2.5 text-xs text-[var(--info-text)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(lang, 'deepLinkNotice')}</span>
        </div>

        {/* Concentric segmented tabs: outer rounded-[12px] p-0.5, inner rounded-[10px] h-[28px] */}
        <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
              tab === 'link'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Link2 className="h-3.5 w-3.5" />
            {t(lang, 'tabLinkQr')}
          </button>
          <button
            type="button"
            onClick={() => setTab('embed')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
              tab === 'embed'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Code2 className="h-3.5 w-3.5" />
            {t(lang, 'tabEmbedCode')}
          </button>
        </div>

        {tab === 'link' ? (
          <div className="space-y-3">
            {qrUrl && (
              <div className="flex justify-center rounded-xl bg-[var(--block-2)] p-4">
                <img
                  src={qrUrl}
                  alt="QR"
                  className="h-44 w-44 rounded-lg bg-white p-2"
                />
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={deepLink}
                className="l10n-input flex-1 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => copyText(deepLink, 'link')}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors l10n-hover-primary"
              >
                {copied === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {t(lang, 'copyLink')}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[var(--text-2)]">Theme:</span>
              <button
                type="button"
                onClick={() => setEmbedTheme('light')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                  embedTheme === 'light'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)]'
                }`}
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => setEmbedTheme('dark')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                  embedTheme === 'dark'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)]'
                }`}
              >
                Dark
              </button>
            </div>
            <textarea
              readOnly
              rows={4}
              value={iframeCode}
              className="l10n-textarea font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => copyText(iframeCode, 'embed')}
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors l10n-hover-primary"
            >
              {copied === 'embed' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {t(lang, 'copyIframe')}
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
