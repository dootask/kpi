import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Code2,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react'
import QRCode from 'qrcode'
import { AppSelect } from '@/components/AppSelect'
import { api } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, copyToClipboard, showToast } from '@/lib/dootask'
import {
  buildCollectionIframeCode,
  buildCollectionShareUrl,
  type EmbedLang,
  type EmbedTheme,
} from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import type { Collection } from '@/lib/types'
import { useAnimatedPresence, useFrozenSnapshot } from '@/lib/use-animated-presence'
import { cn } from '@/lib/utils'

interface CollectionShareModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  collection: Collection | null
  onUpdated: (col: Collection) => void
}

export function CollectionShareModal({
  open,
  onOpenChange,
  collection,
  onUpdated,
}: CollectionShareModalProps) {
  const { t } = useI18n()
  const { rendered, state: animState } = useAnimatedPresence(open, 160)
  const item = useFrozenSnapshot(collection, open)

  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [toggling, setToggling] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<EmbedLang>('')

  useBackLayer(open, () => onOpenChange(false))

  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''

  const shareUrl = useMemo(() => {
    if (!item?.is_public || !item.share_token) return ''
    return buildCollectionShareUrl(origin, item.share_token)
  }, [origin, item])

  const iframeCode = useMemo(() => {
    if (!item?.is_public || !item.share_token) return ''
    return buildCollectionIframeCode(origin, item.share_token, {
      hideHeader,
      theme: embedTheme,
      lang: embedLang,
    })
  }, [origin, item, hideHeader, embedTheme, embedLang])

  useEffect(() => {
    if (!shareUrl) {
      setQrDataUrl('')
      return
    }
    let cancelled = false
    QRCode.toDataURL(shareUrl, {
      width: 200,
      margin: 1,
      color: { dark: '#1F2329', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('')
      })
    return () => {
      cancelled = true
    }
  }, [shareUrl])

  const handleTogglePublic = async (nextPublic: boolean, regenerate = false) => {
    if (!item) return
    if (regenerate) {
      const ok = await confirmAction({
        title: t('regenerateLink'),
        message: t('regenerateLinkConfirm'),
        confirmText: t('confirm'),
        cancelText: t('cancel'),
        danger: true,
      })
      if (!ok) return
    }
    setToggling(true)
    try {
      const res = await api.shareCollection(item.id, nextPublic, regenerate)
      onUpdated(res.collection)
      if (regenerate) {
        void showToast('success', t('shareLinkRegenerated'))
      }
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Operation failed',
      )
    } finally {
      setToggling(false)
    }
  }

  if (!rendered || !item || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[75] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={animState}
        onClick={() => onOpenChange(false)}
        className="bm-backdrop fixed inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        onClick={(e) => e.stopPropagation()}
        className="bm-modal-panel relative z-10 flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5">
          <div className="min-w-0 flex-1 pr-3">
            <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {t('shareModalTitle')} · {item.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
          {/* Enable/Disable public switch */}
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-[var(--text)]">
                {item.is_public
                  ? t('publicShareEnabled')
                  : t('publicShareDisabled')}
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-3)]">
                {t('publicShareEnableHint')}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={item.is_public}
              disabled={toggling || !item.can_edit}
              onClick={() => void handleTogglePublic(!item.is_public, false)}
              className={cn(
                'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
                item.is_public
                  ? 'bg-[var(--brand)]'
                  : 'bg-[var(--fill-button)]',
              )}
            >
              <span
                className={cn(
                  'inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform',
                  item.is_public ? 'translate-x-[22px]' : 'translate-x-[2px]',
                )}
              />
            </button>
          </div>

          {item.is_public && shareUrl && (
            <>
              {/* Dual-Tab switcher (UI_GUIDELINES §7) */}
              <div className="inline-flex w-full items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
                {(['link', 'embed'] as const).map((k) => {
                  const active = tab === k
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setTab(k)}
                      className={cn(
                        'inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-[13px] transition-colors',
                        active
                          ? 'bg-[var(--segment)] font-semibold text-[var(--text)]'
                          : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]',
                      )}
                      style={
                        active
                          ? { boxShadow: 'var(--segment-shadow)' }
                          : undefined
                      }
                    >
                      {k === 'link' ? (
                        <Link2 className="h-3.5 w-3.5" />
                      ) : (
                        <Code2 className="h-3.5 w-3.5" />
                      )}
                      <span className="leading-none">
                        {k === 'link' ? t('shareTabLink') : t('shareTabEmbed')}
                      </span>
                    </button>
                  )
                })}
              </div>

              {tab === 'link' ? (
                <div className="flex flex-col gap-4">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={shareUrl}
                      className="bm-input flex-1 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (await copyToClipboard(shareUrl)) {
                          void showToast('success', t('copiedShareLink'))
                        }
                      }}
                      className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)] whitespace-nowrap"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{t('copyShareLink')}</span>
                    </button>
                  </div>

                  {qrDataUrl && (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-xl bg-[var(--block-2)] py-4">
                      <img
                        src={qrDataUrl}
                        alt="QR Code"
                        className="h-40 w-40 rounded-xl bg-white p-2"
                      />
                      <div className="flex items-center gap-2">
                        <a
                          href={shareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>{t('openPublicPage')}</span>
                        </a>
                        {item.can_edit && (
                          <button
                            type="button"
                            disabled={toggling}
                            onClick={() => void handleTogglePublic(true, true)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text)]"
                          >
                            {toggling ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3 w-3" />
                            )}
                            <span>{t('regenerateLink')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[var(--text-2)]">
                        {t('embedThemeLabel')}
                      </span>
                      <AppSelect
                        value={embedTheme}
                        onValueChange={(v) => setEmbedTheme(v as EmbedTheme)}
                        options={[
                          { value: 'auto', label: t('embedThemeAuto') },
                          { value: 'light', label: t('embedThemeLight') },
                          { value: 'dark', label: t('embedThemeDark') },
                        ]}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[var(--text-2)]">
                        {t('embedLangLabel')}
                      </span>
                      <AppSelect
                        value={embedLang}
                        onValueChange={(v) => setEmbedLang(v as EmbedLang)}
                        options={[
                          { value: '', label: t('embedLangAuto') },
                          { value: 'zh', label: '中文' },
                          { value: 'en', label: 'English' },
                        ]}
                      />
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
                    <span className="text-xs font-medium text-[var(--text)]">
                      {t('embedHideHeader')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hideHeader}
                      onClick={() => setHideHeader((v) => !v)}
                      className={cn(
                        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
                        hideHeader
                          ? 'bg-[var(--brand)]'
                          : 'bg-[var(--fill-button)]',
                      )}
                    >
                      <span
                        className={cn(
                          'inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform',
                          hideHeader ? 'translate-x-[18px]' : 'translate-x-[2px]',
                        )}
                      />
                    </button>
                  </label>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('embedCodeLabel')}
                    </span>
                    <textarea
                      readOnly
                      rows={4}
                      value={iframeCode}
                      className="bm-textarea font-mono text-xs"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={async () => {
                          if (await copyToClipboard(iframeCode)) {
                            void showToast('success', t('copiedEmbedCode'))
                          }
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>{t('copyEmbedCode')}</span>
                      </button>
                    </div>
                  </div>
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
