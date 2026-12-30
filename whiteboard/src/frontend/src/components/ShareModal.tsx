import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Link2,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, copyToClipboard, showToast } from '@/lib/dootask'
import {
  type EmbedTheme,
  buildEmbedIframeCode,
  buildPublicShareUrl,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'
import type { BoardSummaryDTO, ShareMode } from '@/lib/types'

interface ShareModalProps {
  board: BoardSummaryDTO | null
  onClose: () => void
  onUpdateShare: (
    boardId: string,
    payload: {
      enabled?: boolean
      mode?: ShareMode
      password?: string
      resetToken?: boolean
    },
  ) => Promise<void>
}

export function ShareModal({
  board,
  onClose,
  onUpdateShare,
}: ShareModalProps) {
  const { locale, t } = useLocale()
  const open = Boolean(board)
  const { rendered, state } = useAnimatedPresence(open, 180)
  const activeBoard = useFrozenSnapshot(board, open)

  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const frozenQrRef = useRef('')
  const [copied, setCopied] = useState(false)
  const [embedCopied, setEmbedCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [passInput, setPassInput] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')

  useEffect(() => {
    if (board?.id) {
      setTab('link')
      setPassInput('')
      setShowPass(false)
    }
  }, [board?.id])

  useBackLayer(open, onClose)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const shareUrl =
    activeBoard && origin
      ? buildPublicShareUrl(origin, activeBoard.shareToken)
      : ''

  const embedCode = useMemo(() => {
    if (!activeBoard || !origin) return ''
    return buildEmbedIframeCode(origin, activeBoard.shareToken, {
      hideHeader,
      theme: embedTheme,
      lang: locale,
    })
  }, [activeBoard, origin, hideHeader, embedTheme, locale])

  useEffect(() => {
    if (!open || !shareUrl) return
    let cancelled = false
    import('qrcode')
      .then((mod) => {
        const QRCode = mod.default ?? mod
        return QRCode.toDataURL(shareUrl, {
          width: 196,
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
  }, [open, shareUrl])

  const displayQrUrl = qrDataUrl || frozenQrRef.current

  if (!rendered || !activeBoard || typeof document === 'undefined') return null

  const canModify = activeBoard.canEdit

  const runShareUpdate = async (
    payload: {
      enabled?: boolean
      mode?: ShareMode
      password?: string
      resetToken?: boolean
    },
    successMsg?: string,
  ) => {
    if (busy || !canModify) return
    setBusy(true)
    try {
      await onUpdateShare(activeBoard.id, payload)
      if (successMsg) await showToast('success', successMsg)
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const handleResetToken = async () => {
    const ok = await confirmAction({
      title: t('resetLinkConfirmTitle'),
      content: t('resetLinkConfirmBody'),
      okType: 'warning',
    })
    if (!ok) return
    await runShareUpdate({ resetToken: true }, t('linkResetSuccess'))
  }

  const handleApplyPasscode = async () => {
    const trimmed = passInput.trim()
    if (!trimmed) return
    await runShareUpdate({ password: trimmed }, t('sharePasscodeUpdated'))
    setPassInput('')
  }

  const handleClearPasscode = async () => {
    await runShareUpdate({ password: '' }, t('sharePasscodeUpdated'))
    setPassInput('')
  }

  const handleCopy = async () => {
    if (await copyToClipboard(shareUrl)) {
      setCopied(true)
      await showToast('success', t('copied'))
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

  const isVisible = state === 'open'

  return createPortal(
    <div
      className={`fixed inset-0 z-[70] flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] transition-opacity duration-180 motion-reduce:transition-none ${
        isVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)] transition-all duration-180 motion-reduce:transition-none ${
          isVisible
            ? 'opacity-100 scale-100 translate-y-0'
            : 'opacity-0 scale-95 translate-y-2'
        }`}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] wb-hover-fill"
              aria-label={t('close')}
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="truncate text-[15px] font-semibold">
              {t('shareTitle')}
            </h2>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs whitespace-nowrap ${
              activeBoard.shareEnabled
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--fill)] text-[var(--text-2)]'
            }`}
          >
            {activeBoard.shareEnabled ? (
              <>
                <Globe className="h-3.5 w-3.5 shrink-0" />
                <span>{t('shareEnabledTag')}</span>
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>{t('shareDisabledTag')}</span>
              </>
            )}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5">
          {/* Enable/Disable toggle */}
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-[var(--text)]">
                {t('shareToggleLabel')}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                {t('shareToggleDesc')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              disabled={busy || !canModify}
              aria-checked={activeBoard.shareEnabled}
              onClick={() =>
                void runShareUpdate({ enabled: !activeBoard.shareEnabled })
              }
              className="wb-switch"
            />
          </div>

          {!activeBoard.shareEnabled && (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
              {t('shareOffHint')}
            </div>
          )}

          {/* Dual tabs: Link & QR / Embed */}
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
              {/* Guest permission 3-tier selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('shareModeLabel')}
                </label>
                <div className="grid grid-cols-3 rounded-[12px] bg-[var(--fill)] p-0.5 text-xs">
                  {(
                    [
                      ['view', t('shareModeView')],
                      ['comment', t('shareModeComment')],
                      ['edit', t('shareModeEdit')],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      disabled={busy || !canModify}
                      onClick={() => void runShareUpdate({ mode: val })}
                      className={`inline-flex h-[28px] items-center justify-center rounded-[10px] px-2 font-medium whitespace-nowrap transition-colors ${
                        activeBoard.shareMode === val
                          ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                          : 'text-[var(--text-2)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional passcode protection */}
              <div className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text)]">
                    <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" />
                    <span>{t('sharePasscodeLabel')}</span>
                  </span>
                  {activeBoard.shareHasPassword && (
                    <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                      {t('sharePasscodeSet')}
                    </span>
                  )}
                </div>

                {canModify && (
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <input
                        type={showPass ? 'text' : 'password'}
                        value={passInput}
                        onChange={(e) => setPassInput(e.target.value)}
                        placeholder={t('sharePasscodePlaceholder')}
                        maxLength={32}
                        className="wb-input pr-8 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
                        aria-label="Toggle visibility"
                      >
                        {showPass ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={busy || passInput.trim().length < 4}
                      onClick={() => void handleApplyPasscode()}
                      className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white whitespace-nowrap wb-hover-primary disabled:opacity-45"
                    >
                      {t('sharePasscodeSave')}
                    </button>
                    {activeBoard.shareHasPassword && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleClearPasscode()}
                        className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text-2)] whitespace-nowrap wb-hover-button"
                      >
                        {t('sharePasscodeClear')}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Share URL */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('shareLinkLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="wb-input min-w-0 flex-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap wb-hover-primary"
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

              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block-2)] p-3">
                {displayQrUrl ? (
                  <img
                    src={displayQrUrl}
                    alt="QR Code"
                    className="h-32 w-32 rounded-xl bg-white p-2"
                  />
                ) : (
                  <div className="flex h-32 w-32 items-center justify-center rounded-xl bg-[var(--fill)] text-xs text-[var(--text-3)]">
                    QR
                  </div>
                )}
                <p className="mt-1.5 text-xs text-[var(--text-2)]">
                  {t('qrHint')}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2">
                {canModify ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResetToken()}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] whitespace-nowrap wb-hover-button disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 shrink-0 ${busy ? 'animate-spin' : ''}`}
                    />
                    <span>{t('resetLink')}</span>
                  </button>
                ) : (
                  <span />
                )}
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] whitespace-nowrap wb-hover-button"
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
                  className="wb-switch"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2">
                <span className="shrink-0 text-xs font-medium text-[var(--text)]">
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

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('embedCodeLabel')}
                </label>
                <textarea
                  readOnly
                  rows={3}
                  value={embedCode}
                  onFocus={(e) => e.currentTarget.select()}
                  className="wb-textarea min-h-[72px] font-mono text-xs leading-relaxed"
                />
              </div>

              <p className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-2)]">
                {t('embedResizeHint')}
              </p>

              <button
                type="button"
                onClick={() => void handleCopyEmbed()}
                className="inline-flex h-8 pointer-coarse:h-10 w-full items-center justify-center gap-1.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] px-4 text-[13px] font-medium text-white whitespace-nowrap wb-hover-primary"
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
        </div>
      </div>
    </div>,
    document.body,
  )
}
