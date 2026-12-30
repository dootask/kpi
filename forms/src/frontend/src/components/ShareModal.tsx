import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  Shield,
  X,
} from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { copyToClipboard, showToast } from '@/lib/dootask'
import { type EmbedTheme, buildEmbedIframeCode } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { FormDTO } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface ShareModalProps {
  form: FormDTO | null
  onClose: () => void
  onPublish?: (form: FormDTO) => Promise<void>
}

export function ShareModal({ form, onClose, onPublish }: ShareModalProps) {
  const { t } = useLocale()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrDataUrl, setQrDataUrl] = useState<string>('')
  const [copied, setCopied] = useState(false)
  const [embedCopied, setEmbedCopied] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')

  const open = Boolean(form)
  const { mounted, state } = useAnimatedPresence(open, 180)
  const frozenFormRef = useRef<FormDTO | null>(form)
  const frozenQrRef = useRef<string>('')
  if (form) {
    frozenFormRef.current = form
  }
  const activeForm = form ?? frozenFormRef.current

  useEffect(() => {
    if (form?.id) {
      setTab('link')
    }
  }, [form?.id])

  useBackLayer(open, onClose)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const shareUrl =
    activeForm && origin ? `${origin}/apps/forms/f/${activeForm.shareToken}` : ''

  const embedCode = useMemo(() => {
    if (!activeForm || !origin) return ''
    return buildEmbedIframeCode(origin, activeForm.shareToken, {
      hideHeader,
      theme: embedTheme,
    })
  }, [activeForm, origin, hideHeader, embedTheme])

  useEffect(() => {
    if (!open || !shareUrl) return
    let cancelled = false
    import('qrcode')
      .then((mod) => {
        const QRCode = mod.default ?? mod
        return QRCode.toDataURL(shareUrl, {
          width: 220,
          margin: 2,
          color: {
            dark: '#1f2329',
            light: '#ffffff',
          },
        })
      })
      .then((url) => {
        if (!cancelled) {
          frozenQrRef.current = url
          setQrDataUrl(url)
        }
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('')
      })
    return () => {
      cancelled = true
    }
  }, [open, shareUrl])

  const displayQrUrl = qrDataUrl || frozenQrRef.current

  if (!mounted || !activeForm) return null

  const handleCopy = async () => {
    const ok = await copyToClipboard(shareUrl)
    if (ok) {
      setCopied(true)
      await showToast('success', t('copied'))
      setTimeout(() => setCopied(false), 1800)
    }
  }

  const handleCopyEmbed = async () => {
    const ok = await copyToClipboard(embedCode)
    if (ok) {
      setEmbedCopied(true)
      await showToast('success', t('embedCodeCopied'))
      setTimeout(() => setEmbedCopied(false), 1800)
    }
  }

  const handlePublishNow = async () => {
    if (!onPublish) return
    setPublishing(true)
    try {
      await onPublish(activeForm)
    } finally {
      setPublishing(false)
    }
  }

  const isVisible = state === 'open'

  return (
    <div
      data-state={state}
      className={`fm-backdrop fixed inset-0 z-50 flex items-center justify-center bg-mask px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] ${
        isVisible ? '' : 'pointer-events-none'
      }`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="fm-modal-panel w-full max-w-md max-h-full overflow-y-auto rounded-2xl bg-overlay p-4 shadow-[var(--overlay-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-separator">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-fill text-text-2 fm-hover-fill shrink-0"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="text-[15px] font-semibold truncate">{t('shareTitle')}</h2>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-fill px-2.5 py-1 text-xs text-text-2 shrink-0 whitespace-nowrap">
            {activeForm.settings.accessMode === 'public' ? (
              <>
                <Globe className="h-3.5 w-3.5 text-primary-text shrink-0" />
                {t('accessPublic')}
              </>
            ) : activeForm.settings.accessMode === 'password' ? (
              <>
                <Lock className="h-3.5 w-3.5 text-warning-text shrink-0" />
                {t('accessPassword')}
              </>
            ) : (
              <>
                <Shield className="h-3.5 w-3.5 text-info-text shrink-0" />
                {t('accessInternal')}
              </>
            )}
          </span>
        </div>

        <div className="mt-3 space-y-3">
          {activeForm.status !== 'published' ? (
            <div className="flex items-center justify-between gap-2.5 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning-text">
              <span className="min-w-0">{t('notPublishedHint')}</span>
              {onPublish ? (
                <button
                  type="button"
                  disabled={publishing}
                  onClick={handlePublishNow}
                  className="inline-flex h-8 items-center shrink-0 whitespace-nowrap rounded-lg bg-brand px-3 text-xs font-medium text-white fm-hover-primary disabled:opacity-50"
                >
                  {t('publishNow')}
                </button>
              ) : null}
            </div>
          ) : null}

          <div
            role="tablist"
            className="grid grid-cols-2 rounded-[12px] bg-fill p-0.5 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'link'}
              onClick={() => setTab('link')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] px-2 font-medium whitespace-nowrap transition-colors ${
                tab === 'link'
                  ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                  : 'text-text-2'
              }`}
            >
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('shareTabLink')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'embed'}
              onClick={() => setTab('embed')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] px-2 font-medium whitespace-nowrap transition-colors ${
                tab === 'embed'
                  ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                  : 'text-text-2'
              }`}
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('shareTabEmbed')}</span>
            </button>
          </div>

          {tab === 'link' ? (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-text-2">
                  {t('shareLinkLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="fm-input flex-1 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-brand px-3.5 text-xs font-medium text-white shrink-0 whitespace-nowrap fm-hover-primary"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                    )}
                    {copied ? t('copied') : t('copyLink')}
                  </button>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center rounded-2xl bg-block-2 p-3.5">
                {displayQrUrl ? (
                  <img
                    src={displayQrUrl}
                    alt="Form QR Code"
                    className="h-40 w-40 rounded-xl bg-white p-2"
                  />
                ) : (
                  <div className="h-40 w-40 rounded-xl bg-fill flex items-center justify-center text-xs text-text-3">
                    QR
                  </div>
                )}
                <p className="mt-2 text-xs text-text-2">{t('qrHint')}</p>
              </div>

              <div className="flex items-center justify-end gap-2">
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-xl md:rounded-lg bg-fill-button px-4 text-sm md:text-[13px] font-medium text-foreground whitespace-nowrap shrink-0 fm-hover-fill"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  {t('openInNewTab')}
                </a>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-block-2 px-3 py-2">
                <span className="text-xs font-medium text-foreground">
                  {t('embedHideHeader')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hideHeader}
                  onClick={() => setHideHeader((v) => !v)}
                  className="fm-switch"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl bg-block-2 px-3 py-2">
                <span className="text-xs font-medium text-foreground shrink-0">
                  {t('embedThemeLabel')}
                </span>
                <div className="inline-flex rounded-[12px] bg-fill p-0.5 text-xs">
                  {(
                    [
                      ['auto', t('embedThemeAuto')],
                      ['light', t('embedThemeLight')],
                      ['dark', t('embedThemeDark')],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setEmbedTheme(val)}
                      className={`inline-flex h-[28px] items-center rounded-[10px] px-2.5 font-medium whitespace-nowrap transition-colors ${
                        embedTheme === val
                          ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                          : 'text-text-2'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-text-2">
                  {t('embedCodeLabel')}
                </label>
                <textarea
                  readOnly
                  rows={3}
                  value={embedCode}
                  onFocus={(e) => e.currentTarget.select()}
                  className="fm-textarea min-h-[72px] font-mono text-xs leading-relaxed"
                />
              </div>

              <p className="rounded-xl bg-block-2 px-3 py-2 text-[11px] leading-relaxed text-text-2">
                {t('embedResizeHint')}
              </p>

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={handleCopyEmbed}
                  className="w-full inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-xl md:rounded-lg bg-brand px-4 text-sm md:text-[13px] font-semibold text-white whitespace-nowrap fm-hover-primary"
                >
                  {embedCopied ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {embedCopied ? t('embedCodeCopied') : t('copyEmbedCode')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
