import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  Settings,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { useBackLayer } from '@/lib/back-intercept'
import { copyToClipboard, showToast } from '@/lib/dootask'
import {
  type EmbedTheme,
  type PortalTab,
  buildEmbedIframeCode,
  buildPortalUrl,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { BoardDTO } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface SharePortalModalProps {
  open: boolean
  boards: Array<BoardDTO>
  board: BoardDTO | null
  onClose: () => void
  onOpenSettings?: (boardId: string) => void
}

export function SharePortalModal({
  open,
  boards,
  board,
  onClose,
  onOpenSettings,
}: SharePortalModalProps) {
  const { t } = useLocale()
  const activeBoards = useMemo(
    () => boards.filter((b) => !b.archived),
    [boards],
  )
  const [selectedBoardId, setSelectedBoardId] = useState('')
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [embedCopied, setEmbedCopied] = useState(false)
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedTab, setEmbedTab] = useState<PortalTab>('feedback')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('')

  const { rendered, state } = useAnimatedPresence(open, 180)

  useEffect(() => {
    if (open) {
      setTab('link')
      const initial = board?.id || activeBoards[0]?.id || ''
      setSelectedBoardId(initial)
    }
  }, [open, board, activeBoards])

  const resolvedBoard =
    activeBoards.find((b) => b.id === selectedBoardId) ??
    board ??
    activeBoards[0] ??
    null

  const frozenBoardRef = useRef<BoardDTO | null>(resolvedBoard)
  const frozenQrRef = useRef('')
  if (resolvedBoard) {
    frozenBoardRef.current = resolvedBoard
  }
  const activeBoard = resolvedBoard ?? frozenBoardRef.current

  useBackLayer(open, onClose)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const slug = activeBoard?.slug || 'public'

  const shareUrl = useMemo(() => {
    if (!origin) return ''
    return buildPortalUrl(origin, slug)
  }, [origin, slug])

  const embedCode = useMemo(() => {
    if (!origin) return ''
    return buildEmbedIframeCode(origin, slug, {
      hideHeader,
      theme: embedTheme,
      lang: embedLang,
      tab: embedTab,
    })
  }, [origin, slug, hideHeader, embedTheme, embedLang, embedTab])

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

  if (!rendered || !activeBoard || typeof document === 'undefined') return null

  const displayQrUrl = qrDataUrl || frozenQrRef.current
  const isVisible = state === 'open'

  const handleCopyLink = async () => {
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

  return createPortal(
    <div
      data-state={state}
      className={`rm-backdrop fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] ${
        isVisible ? '' : 'pointer-events-none'
      }`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="rm-modal-panel flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] rm-hover-fill hover:text-[var(--text)]"
              aria-label={t('close')}
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="truncate text-[15px] font-semibold">
              {t('shareModalTitle')}
            </h2>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text-2)] whitespace-nowrap">
            {activeBoard.isPublic ? (
              <>
                <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                <span>{t('publishedBadge')}</span>
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--warning-text)]" />
                <span>{t('draftBadge')}</span>
              </>
            )}
          </span>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
          {activeBoards.length > 1 ? (
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('spaceSelectToShare')}
              </label>
              <AppSelect
                value={activeBoard.id}
                onValueChange={setSelectedBoardId}
                options={activeBoards.map((b) => ({
                  value: b.id,
                  label: `${b.name} (/p/${b.slug})`,
                }))}
              />
            </div>
          ) : null}

          {!activeBoard.isPublic ? (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
              {t('portalPrivateWarning')}
            </div>
          ) : null}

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
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('shareLinkLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="rm-input flex-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white whitespace-nowrap rm-hover-primary"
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

              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block-2)] p-4">
                {displayQrUrl ? (
                  <img
                    src={displayQrUrl}
                    alt="Portal QR Code"
                    className="h-40 w-40 rounded-xl bg-white p-2"
                  />
                ) : (
                  <div className="flex h-40 w-40 items-center justify-center rounded-xl bg-[var(--fill)] text-xs text-[var(--text-3)]">
                    QR
                  </div>
                )}
                <p className="mt-2.5 text-center text-xs text-[var(--text-2)]">
                  {t('qrHint')}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2">
                {onOpenSettings ? (
                  <button
                    type="button"
                    onClick={() => onOpenSettings(activeBoard.id)}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] whitespace-nowrap rm-hover-fill hover:text-[var(--text)]"
                  >
                    <Settings className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('portalSettings')}</span>
                  </button>
                ) : (
                  <span />
                )}
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] whitespace-nowrap rm-hover-button"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('openInNewTab')}</span>
                </a>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2.5">
                <span className="text-xs font-medium text-[var(--text)]">
                  {t('embedHideHeader')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hideHeader}
                  onClick={() => setHideHeader((v) => !v)}
                  className="rm-switch"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2">
                <span className="shrink-0 text-xs font-medium text-[var(--text)]">
                  {t('embedThemeLabel')}
                </span>
                <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 text-xs">
                  {(['auto', 'light', 'dark'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setEmbedTheme(m)}
                      className={`h-[28px] rounded-[10px] px-2.5 font-medium whitespace-nowrap transition-colors ${
                        embedTheme === m
                          ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                          : 'text-[var(--text-2)]'
                      }`}
                    >
                      {m === 'auto'
                        ? t('embedThemeAuto')
                        : m === 'light'
                          ? t('embedThemeLight')
                          : t('embedThemeDark')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('embedTabLabel')}
                  </label>
                  <AppSelect
                    value={embedTab}
                    onValueChange={(v) => setEmbedTab(v as PortalTab)}
                    options={[
                      { value: 'feedback', label: t('tabFeedback') },
                      { value: 'roadmap', label: t('tabRoadmap') },
                      { value: 'changelog', label: t('tabChangelog') },
                    ]}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('embedLangLabel')}
                  </label>
                  <AppSelect
                    value={embedLang}
                    onValueChange={(v) => setEmbedLang(v as 'zh' | 'en' | '')}
                    options={[
                      { value: '', label: t('embedLangAuto') },
                      { value: 'zh', label: '中文' },
                      { value: 'en', label: 'English' },
                    ]}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('embedCodeLabel')}
                </label>
                <textarea
                  readOnly
                  rows={4}
                  value={embedCode}
                  className="rm-textarea font-mono text-[11px] leading-relaxed"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleCopyEmbed()}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white whitespace-nowrap rm-hover-primary"
                  >
                    {embedCopied ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {embedCopied ? t('copied') : t('copyEmbedCode')}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
