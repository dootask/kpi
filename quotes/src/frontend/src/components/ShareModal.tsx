import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Link2,
  Lock,
  RefreshCw,
  Send,
  Users,
  X,
} from 'lucide-react'
import { sendQuoteApi, updateShareSettingsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  copyToClipboard,
  pickDooTaskUsersAndDialogs,
  showToast,
} from '@/lib/dootask'
import {
  type EmbedTheme,
  buildEmbedIframeCode,
  buildPublicQuoteUrl,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { Quote } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface ShareModalProps {
  quote: Quote | null
  onClose: () => void
  onUpdated: (quote: Quote) => void
}

function msToDateInput(ms: number): string {
  if (!ms || ms <= 0) return ''
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function dateInputToEndOfDayMs(val: string): number {
  if (!val.trim()) return 0
  const d = new Date(`${val.trim()}T23:59:59`)
  return Number.isNaN(d.getTime()) ? 0 : d.getTime()
}

export function ShareModal({ quote, onClose, onUpdated }: ShareModalProps) {
  const { t } = useLocale()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [embedCopied, setEmbedCopied] = useState(false)
  const [passcode, setPasscode] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [pushing, setPushing] = useState(false)
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')

  const open = Boolean(quote)
  const { rendered, state } = useAnimatedPresence(open, 180)
  const frozenQuoteRef = useRef<Quote | null>(quote)
  const frozenQrRef = useRef('')
  if (quote) {
    frozenQuoteRef.current = quote
  }
  const activeQuote = open ? quote : frozenQuoteRef.current

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!quote) return
    setTab('link')
    setPasscode(quote.sharePasscode || '')
    setExpiryDate(msToDateInput(quote.shareExpiresAt))
  }, [quote?.id, quote?.sharePasscode, quote?.shareExpiresAt])

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const shareToken = activeQuote?.shareToken || ''
  const shareUrl =
    shareToken && origin ? buildPublicQuoteUrl(origin, shareToken) : ''

  const embedCode = useMemo(() => {
    if (!shareToken || !origin) return ''
    return buildEmbedIframeCode(origin, shareToken, {
      hideHeader,
      theme: embedTheme,
    })
  }, [shareToken, origin, hideHeader, embedTheme])

  useEffect(() => {
    if (!open || !shareUrl) return
    setQrDataUrl('')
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
  }, [open, shareUrl])

  const displayQrUrl = open ? qrDataUrl : frozenQrRef.current

  if (!rendered || !activeQuote) return null

  async function handleEnsureSent() {
    if (!activeQuote) return
    setSaving(true)
    try {
      const res = await sendQuoteApi(activeQuote.id, {
        sharePasscode: passcode.trim(),
        shareExpiresAt: dateInputToEndOfDayMs(expiryDate),
      })
      onUpdated(res.quote)
      await showToast('success', '已发送并生成客户免登录确认链接')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveShareSettings(regenerate = false) {
    if (!activeQuote) return
    if (regenerate) {
      const ok = await confirmAction({
        title: '重置免登录分享链接',
        content: '重置后旧的客户分享链接将立即失效，确认生成新链接吗？',
        okType: 'warning',
      })
      if (!ok) return
    }
    setSaving(true)
    try {
      const res = await updateShareSettingsApi(activeQuote.id, {
        sharePasscode: passcode.trim(),
        shareExpiresAt: dateInputToEndOfDayMs(expiryDate),
        regenerateToken: regenerate,
      })
      onUpdated(res.quote)
      await showToast('success', regenerate ? '已重置分享链接' : '分享设置已更新')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handlePushInternal() {
    if (!activeQuote) return
    const picked = await pickDooTaskUsersAndDialogs()
    if (picked.status === 'unsupported') {
      await showToast('info', '请在工作台内使用原生选人/选群推送')
      return
    }
    if (picked.status !== 'picked') return
    const userIds = picked.users.map((u) => u.userid)
    const dialogIds = picked.dialogIds
    if (userIds.length === 0 && dialogIds.length === 0) return
    setPushing(true)
    try {
      const res = await sendQuoteApi(activeQuote.id, {
        sharePasscode: passcode.trim(),
        shareExpiresAt: dateInputToEndOfDayMs(expiryDate),
        notifyUserIds: userIds,
        notifyDialogIds: dialogIds,
      })
      onUpdated(res.quote)
      await showToast(
        'success',
        `已推送给 ${userIds.length} 位成员 / ${dialogIds.length} 个群聊`,
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setPushing(false)
    }
  }

  async function handleCopyLink() {
    if (!shareUrl) return
    const ok = await copyToClipboard(shareUrl)
    if (ok) {
      setCopied(true)
      await showToast('success', t('copied'))
      setTimeout(() => setCopied(false), 1800)
    }
  }

  async function handleCopyEmbed() {
    if (!embedCode) return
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
      className="qt-backdrop fixed inset-0 z-50 flex items-center justify-center bg-mask px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="qt-modal-panel flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-block shadow-[var(--overlay-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-separator px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fill text-text-2 qt-hover-fill"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold">
                {t('shareTitle')}
              </h2>
              <p className="truncate text-[11px] text-text-3">
                {activeQuote.quoteNo} v{activeQuote.version} · {activeQuote.customerName}
              </p>
            </div>
          </div>
          {activeQuote.hasPasscode && (
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-warning-soft px-2.5 py-1 text-[11px] font-medium text-warning-text">
              <Lock className="h-3 w-3 shrink-0" />
              访问码保护
            </span>
          )}
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
          {!shareToken ? (
            <div className="space-y-3 rounded-xl bg-block-2 p-3.5">
              <p className="text-xs leading-relaxed text-text-2">
                该单据当前为草稿状态，尚未生成免登录客户确认链接。配置可选访问码与有效期后点击下方按钮即可正式发送并生成分享链接。
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="min-w-0 space-y-1">
                  <label className="text-[11px] font-medium text-text-2">
                    {t('passcodeLabel')}
                  </label>
                  <input
                    type="text"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder={t('passcodePlaceholder')}
                    className="qt-input"
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <label className="text-[11px] font-medium text-text-2">
                    {t('shareExpiryLabel')}
                  </label>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="qt-input"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleEnsureSent()}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-brand px-4 text-xs font-semibold text-white qt-hover-primary disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>生成免登录链接并标记为已发送</span>
              </button>
            </div>
          ) : (
            <>
              <div
                role="tablist"
                className="grid grid-cols-2 rounded-[12px] bg-fill p-0.5 text-xs select-none"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'link'}
                  onClick={() => setTab('link')}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 font-medium transition-colors ${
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
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 font-medium transition-colors ${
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
                        className="qt-input flex-1 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyLink()}
                        className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] md:rounded-lg bg-brand px-3.5 text-xs font-medium text-white qt-hover-primary"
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
                        alt="Quote QR Code"
                        className="h-36 w-36 rounded-xl bg-white p-2"
                      />
                    ) : (
                      <div className="flex h-36 w-36 items-center justify-center rounded-xl bg-fill text-xs text-text-3">
                        QR
                      </div>
                    )}
                    <p className="mt-2 text-center text-xs text-text-2">
                      {t('qrHint')}
                    </p>
                  </div>

                  {/* Passcode & Expiry Config */}
                  <div className="space-y-2 rounded-xl bg-block-2 p-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="min-w-0 space-y-1">
                        <label className="text-[11px] font-medium text-text-2">
                          {t('passcodeLabel')}
                        </label>
                        <input
                          type="text"
                          value={passcode}
                          onChange={(e) => setPasscode(e.target.value)}
                          placeholder={t('passcodePlaceholder')}
                          className="qt-input"
                        />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <label className="text-[11px] font-medium text-text-2">
                          {t('shareExpiryLabel')}
                        </label>
                        <input
                          type="date"
                          value={expiryDate}
                          onChange={(e) => setExpiryDate(e.target.value)}
                          className="qt-input"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveShareSettings(true)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-fill px-2.5 text-xs font-medium text-text-2 qt-hover-fill"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {t('regenerateLink')}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveShareSettings(false)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-fill-button px-3 text-xs font-medium text-foreground qt-hover-fill"
                      >
                        {t('saveShareSettings')}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      disabled={pushing}
                      onClick={() => void handlePushInternal()}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 whitespace-nowrap rounded-xl md:rounded-lg bg-fill-button px-3 text-xs font-medium text-foreground qt-hover-fill"
                    >
                      <Users className="h-3.5 w-3.5 shrink-0" />
                      {t('pushInternalBtn')}
                    </button>
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 whitespace-nowrap rounded-xl md:rounded-lg bg-fill-button px-3.5 text-xs font-medium text-foreground qt-hover-fill"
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
                      className="qt-switch"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl bg-block-2 px-3 py-2">
                    <span className="shrink-0 text-xs font-medium text-foreground">
                      {t('embedThemeLabel')}
                    </span>
                    <div className="inline-flex rounded-[12px] bg-fill p-0.5 text-xs select-none">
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
                          className={`inline-flex h-[28px] items-center whitespace-nowrap rounded-[10px] px-2.5 font-medium transition-colors ${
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
                      rows={4}
                      value={embedCode}
                      onFocus={(e) => e.currentTarget.select()}
                      className="qt-textarea min-h-[84px] font-mono text-xs leading-relaxed"
                    />
                  </div>

                  <p className="rounded-xl bg-block-2 px-3 py-2 text-[11px] leading-relaxed text-text-2">
                    {t('embedResizeHint')}
                  </p>

                  <button
                    type="button"
                    onClick={() => void handleCopyEmbed()}
                    className="inline-flex h-10 md:h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl md:rounded-lg bg-brand px-4 text-xs font-semibold text-white qt-hover-primary"
                  >
                    {embedCopied ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                    )}
                    {embedCopied ? t('embedCodeCopied') : t('copyEmbedCode')}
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
