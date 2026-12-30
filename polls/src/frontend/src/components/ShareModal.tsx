import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  RefreshCw,
  X,
} from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, copyToClipboard, showToast } from '@/lib/dootask'
import {
  buildEmbedIframeCode,
  buildPublicPollUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { PollDetail, PublicMode } from '@/lib/types'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

interface ShareModalProps {
  poll: PollDetail | null
  onClose: () => void
  onUpdateShare: (
    pollId: string,
    payload: {
      publicEnabled: boolean
      publicMode: PublicMode
      regenerate?: boolean
    },
  ) => Promise<void>
}

export function ShareModal({ poll, onClose, onUpdateShare }: ShareModalProps) {
  const { t, locale } = useLocale()
  const open = Boolean(poll)
  const { rendered, state } = useAnimatedPresence(open, 180)
  const activePoll = useFrozenSnapshot(poll, open)

  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [embedCopied, setEmbedCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const frozenQrRef = useRef('')

  useEffect(() => {
    if (poll?.id) {
      setTab('link')
    }
  }, [poll?.id])

  useBackLayer(open, onClose)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const shareUrl =
    activePoll && origin
      ? buildPublicPollUrl(origin, activePoll.shareToken)
      : ''

  const embedCode = useMemo(() => {
    if (!activePoll || !origin) return ''
    return buildEmbedIframeCode(origin, activePoll.shareToken, {
      hideHeader,
      theme: embedTheme,
      lang: locale,
    })
  }, [activePoll, origin, hideHeader, embedTheme, locale])

  useEffect(() => {
    if (!open || !shareUrl || !activePoll?.publicEnabled) return
    let cancelled = false
    import('qrcode')
      .then((mod) => {
        const QRCode = mod.default ?? mod
        return QRCode.toDataURL(shareUrl, {
          width: 220,
          margin: 2,
          color: { dark: '#1f2329', light: '#ffffff' },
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
  }, [open, shareUrl, activePoll?.publicEnabled])

  if (!rendered || !activePoll || typeof document === 'undefined') return null

  const displayQr = qrDataUrl || frozenQrRef.current

  const handleToggleEnabled = async () => {
    if (saving) return
    setSaving(true)
    try {
      await onUpdateShare(activePoll.id, {
        publicEnabled: !activePoll.publicEnabled,
        publicMode: activePoll.publicMode,
      })
    } finally {
      setSaving(false)
    }
  }

  const handleModeChange = async (nextMode: PublicMode) => {
    if (saving || nextMode === activePoll.publicMode) return
    setSaving(true)
    try {
      await onUpdateShare(activePoll.id, {
        publicEnabled: activePoll.publicEnabled,
        publicMode: nextMode,
      })
    } finally {
      setSaving(false)
    }
  }

  const handleRegenerate = async () => {
    if (saving) return
    const ok = await confirmAction({
      title: t('regenerateLink'),
      content: t('toastTokenRotated'),
      okType: 'warning',
    })
    if (!ok) return
    setSaving(true)
    try {
      await onUpdateShare(activePoll.id, {
        publicEnabled: true,
        publicMode: activePoll.publicMode,
        regenerate: true,
      })
    } finally {
      setSaving(false)
    }
  }

  const handleCopyLink = async () => {
    if (await copyToClipboard(shareUrl)) {
      setCopied(true)
      await showToast('success', t('toastCopied'))
      window.setTimeout(() => setCopied(false), 1800)
    }
  }

  const handleCopyEmbed = async () => {
    if (await copyToClipboard(embedCode)) {
      setEmbedCopied(true)
      await showToast('success', t('embedCodeCopied'))
      window.setTimeout(() => setEmbedCopied(false), 1800)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      onClick={onClose}
    >
      <div data-state={state} className="pl-backdrop fixed inset-0" />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        onClick={(e) => e.stopPropagation()}
        className="pl-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        {/* Header: close button strictly left of title */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] pl-hover-fill"
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="truncate text-[15px] font-semibold">
              {t('shareTitle')}
            </h2>
          </div>
          <span
            className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ${
              activePoll.publicEnabled
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--fill)] text-[var(--text-3)]'
            }`}
          >
            <Globe className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none">
              {activePoll.publicEnabled
                ? activePoll.publicMode === 'vote'
                  ? t('shareModeVote')
                  : t('shareModeView')
                : t('statusClosed')}
            </span>
          </span>
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
          {/* Enable switch + mode selector (for manager) */}
          {activePoll.canManage ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2.5">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('shareEnableLabel')}
                  </div>
                  <p className="text-[11px] text-[var(--text-3)]">
                    {t('shareEnableHint')}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={saving}
                  aria-checked={activePoll.publicEnabled}
                  onClick={handleToggleEnabled}
                  className="pl-switch"
                />
              </div>

              {activePoll.publicEnabled ? (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2">
                  <span className="text-xs font-medium text-[var(--text)] shrink-0">
                    {t('shareModeLabel')}
                  </span>
                  <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 text-xs">
                    {(
                      [
                        ['vote', t('shareModeVote')],
                        ['view', t('shareModeView')],
                      ] as const
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        disabled={saving}
                        onClick={() => handleModeChange(m)}
                        className={`inline-flex h-[28px] items-center rounded-[10px] px-2.5 font-medium whitespace-nowrap transition-colors ${
                          activePoll.publicMode === m
                            ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                            : 'text-[var(--text-2)]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {!activePoll.publicEnabled ? (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3 py-2.5 text-xs text-[var(--warning-text)]">
              {t('shareDisabledHint')}
            </div>
          ) : (
            <>
              {/* Dual Tab Switcher: concentric radius rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
              <div
                role="tablist"
                className="grid grid-cols-2 rounded-[12px] bg-[var(--fill)] p-0.5 text-xs"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'link'}
                  onClick={() => setTab('link')}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] px-2 font-medium whitespace-nowrap transition-colors ${
                    tab === 'link'
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)]'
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
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t('shareTabEmbed')}</span>
                </button>
              </div>

              {tab === 'link' ? (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-[var(--text-2)]">
                      {t('shareLinkLabel')}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={shareUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        className="pl-input flex-1 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white shrink-0 whitespace-nowrap pl-hover-primary"
                      >
                        {copied ? (
                          <Check className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{copied ? t('copied') : t('copyLink')}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block-2)] p-3.5">
                    {displayQr ? (
                      <img
                        src={displayQr}
                        alt="Poll QR Code"
                        className="h-40 w-40 rounded-xl bg-white p-2"
                      />
                    ) : (
                      <div className="flex h-40 w-40 items-center justify-center rounded-xl bg-[var(--fill)] text-xs text-[var(--text-3)]">
                        QR
                      </div>
                    )}
                    <p className="mt-2 text-xs text-[var(--text-2)]">
                      {t('qrHint')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {activePoll.canManage ? (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleRegenerate}
                        className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] whitespace-nowrap pl-hover-fill"
                      >
                        <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                        <span>{t('regenerateLink')}</span>
                      </button>
                    ) : (
                      <div />
                    )}
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] whitespace-nowrap pl-hover-fill"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('openInNewTab')}</span>
                    </a>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2">
                    <span className="text-xs font-medium text-[var(--text)]">
                      {t('embedHideHeader')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hideHeader}
                      onClick={() => setHideHeader((v) => !v)}
                      className="pl-switch"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2">
                    <span className="text-xs font-medium text-[var(--text)] shrink-0">
                      {t('embedThemeLabel')}
                    </span>
                    <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 text-xs">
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
                              ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                              : 'text-[var(--text-2)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-[var(--text-2)]">
                      {t('embedCodeLabel')}
                    </label>
                    <textarea
                      readOnly
                      rows={3}
                      value={embedCode}
                      onFocus={(e) => e.currentTarget.select()}
                      className="pl-textarea min-h-[72px] font-mono text-xs leading-relaxed"
                    />
                  </div>

                  <p className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-2)]">
                    {t('embedResizeHint')}
                  </p>

                  <button
                    type="button"
                    onClick={handleCopyEmbed}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-semibold text-white whitespace-nowrap pl-hover-primary"
                  >
                    {embedCopied ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {embedCopied ? t('embedCodeCopied') : t('copyEmbedCode')}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
