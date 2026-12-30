import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  QrCode,
  Save,
} from 'lucide-react'
import { Modal } from './Modal'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { copyToClipboard, openExternalUrl, showToast } from '@/lib/dootask'
import {
  buildEmbedIframeCode,
  buildEmbedUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import {
  buildStyledQrSvg,
  downloadPngFromSvg,
  downloadPosterPng,
  downloadSvgFile,
} from '@/lib/qr'
import type { QrDotStyle, QrEcLevel, QrStyle, ShortLinkItem } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

const FG_SWATCHES = ['#1F2329', '#1FA97C', '#1C6BD5', '#6366F1', '#D12C32']
const BG_SWATCHES = ['#FFFFFF', '#F7F8FA', '#EFFBF5', '#EFF6FF']

export function ShareQrModal({
  open,
  onOpenChange,
  link,
  onStyleSaved,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  link: ShortLinkItem | null
  onStyleSaved: (updated: ShortLinkItem) => void
}) {
  const { t, locale } = useLocale()
  const displayLink = useFrozenSnapshot(link, open)

  const [activeTab, setActiveTab] = useState<'qr' | 'embed'>('qr')
  const [qrStyle, setQrStyle] = useState<QrStyle>({
    foreground: '#1F2329',
    background: '#FFFFFF',
    dotStyle: 'square',
    ecLevel: 'M',
    labelText: '',
  })
  const [savingStyle, setSavingStyle] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const [embedHideHeader, setEmbedHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('')

  useEffect(() => {
    if (open && link) {
      setQrStyle({
        foreground: link.qrStyle.foreground || '#1F2329',
        background: link.qrStyle.background || '#FFFFFF',
        dotStyle: link.qrStyle.dotStyle || 'square',
        ecLevel: link.qrStyle.ecLevel || 'M',
        labelText: link.qrStyle.labelText || '',
      })
      setActiveTab('qr')
      setCopiedKey(null)
    }
  }, [open, link])

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'
  const shortUrl = displayLink ? `${origin}${displayLink.shortPath}` : ''

  const qrSvg = useMemo(() => {
    if (!shortUrl) return ''
    return buildStyledQrSvg(shortUrl, qrStyle)
  }, [shortUrl, qrStyle])

  const embedUrl = useMemo(() => {
    if (!displayLink) return ''
    return buildEmbedUrl(origin, displayLink.code, {
      hideHeader: embedHideHeader,
      theme: embedTheme,
      lang: embedLang,
    })
  }, [origin, displayLink, embedHideHeader, embedTheme, embedLang])

  const embedCode = useMemo(() => {
    if (!displayLink) return ''
    return buildEmbedIframeCode(origin, displayLink.code, {
      hideHeader: embedHideHeader,
      theme: embedTheme,
      lang: embedLang,
    })
  }, [origin, displayLink, embedHideHeader, embedTheme, embedLang])

  const handleCopy = async (text: string, key: string) => {
    const ok = await copyToClipboard(text)
    if (ok) {
      setCopiedKey(key)
      showToast(t.actions.copied, 'success')
      setTimeout(() => setCopiedKey(null), 1600)
    }
  }

  const handleSaveStyle = async () => {
    if (!displayLink) return
    setSavingStyle(true)
    try {
      const res = await api.updateLink(displayLink.id, {
        title: displayLink.title,
        code: displayLink.code,
        mode: displayLink.mode,
        routingMode: displayLink.routingMode,
        targetUrl: displayLink.targetUrl,
        deviceRules: displayLink.deviceRules,
        abVariants: displayLink.abVariants,
        groupName: displayLink.groupName,
        tags: displayLink.tags,
        enabled: displayLink.enabled,
        startsAt: displayLink.startsAt,
        expiresAt: displayLink.expiresAt,
        maxClicks: displayLink.maxClicks,
        rotationMode: displayLink.rotationMode,
        announcement: displayLink.announcement,
        qrStyle,
        note: displayLink.note,
        liveItems: displayLink.liveItems.map((it) => ({
          id: it.id,
          label: it.label,
          subtitle: it.subtitle,
          qrImageUrl: it.qrImageUrl,
          targetUrl: it.targetUrl,
          ctaText: it.ctaText,
          enabled: it.enabled,
          isActive: it.isActive,
          maxScans: it.maxScans,
        })),
      })
      onStyleSaved(res.link)
      showToast(t.actions.saved, 'success')
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Save failed',
        'error',
      )
    } finally {
      setSavingStyle(false)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={displayLink ? `${t.share.title} · ${displayLink.title}` : t.share.title}
      maxWidthClass="max-w-2xl"
    >
      {displayLink && (
        <div className="space-y-4">
          {/* Dual Tab Switcher: concentric rounded-[12px] p-0.5 + rounded-[10px] */}
          <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('qr')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[13px] transition-colors ${
                activeTab === 'qr'
                  ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span>{t.share.tabQr}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('embed')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[13px] transition-colors ${
                activeTab === 'embed'
                  ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t.share.tabEmbed}</span>
            </button>
          </div>

          {activeTab === 'qr' ? (
            <div className="space-y-4">
              {/* Short Link Copy Bar */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t.share.shortLinkLabel}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shortUrl}
                    className="sl-input flex-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy(shortUrl, 'short')}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
                  >
                    {copiedKey === 'short' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{t.actions.copyLink}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openExternalUrl(shortUrl)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill-button)] text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)]"
                    title={t.actions.openTest}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* QR Preview + Styler Controls */}
              <div className="grid grid-cols-1 gap-5 md:grid-cols-[220px_1fr]">
                <div className="flex flex-col items-center gap-3 rounded-xl bg-[var(--block-2)] p-4">
                  <div
                    className="w-[184px] overflow-hidden rounded-xl"
                    dangerouslySetInnerHTML={{ __html: qrSvg }}
                  />
                  <div className="flex w-full items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadSvgFile(qrSvg, `qr-${displayLink.code}.svg`)
                      }
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--fill-button)] px-2 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>SVG</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadPngFromSvg(
                          qrSvg,
                          `qr-${displayLink.code}.png`,
                        )
                      }
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--brand)] px-2 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>PNG</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void downloadPosterPng({
                        title: displayLink.title,
                        subtitle:
                          displayLink.announcement ||
                          displayLink.groupName ||
                          '',
                        guideText:
                          qrStyle.labelText.trim() || t.share.posterGuide,
                        badgeText:
                          displayLink.mode === 'live_qr'
                            ? t.mode.live_qr
                            : t.mode.redirect,
                        code: displayLink.code,
                        shortUrl,
                        qrSvg,
                        accentColor: qrStyle.foreground,
                        filename: `poster-${displayLink.code}.png`,
                      })
                        .then(() => showToast(t.share.posterExported, 'success'))
                        .catch((err) =>
                          showToast(
                            err instanceof Error ? err.message : 'Export failed',
                            'error',
                          ),
                        )
                    }}
                    className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                  >
                    <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>{t.share.downloadPoster}</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {/* Foreground & Background */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[var(--text-2)]">
                        {t.share.qrForeground}
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {FG_SWATCHES.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() =>
                              setQrStyle((s) => ({ ...s, foreground: c }))
                            }
                            className={`h-6 w-6 rounded-full transition-transform ${
                              qrStyle.foreground.toUpperCase() === c
                                ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)]'
                                : ''
                            }`}
                            style={{ backgroundColor: c }}
                            aria-label={c}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[var(--text-2)]">
                        {t.share.qrBackground}
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {BG_SWATCHES.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() =>
                              setQrStyle((s) => ({ ...s, background: c }))
                            }
                            className={`h-6 w-6 rounded-full border border-[var(--separator)] transition-transform ${
                              qrStyle.background.toUpperCase() === c
                                ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)]'
                                : ''
                            }`}
                            style={{ backgroundColor: c }}
                            aria-label={c}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Style & EC Level */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[var(--text-2)]">
                        {t.share.qrStyleLabel}
                      </label>
                      <AppSelect
                        value={qrStyle.dotStyle}
                        onValueChange={(v) =>
                          setQrStyle((s) => ({
                            ...s,
                            dotStyle: v as QrDotStyle,
                          }))
                        }
                        options={[
                          { value: 'square', label: t.share.styleSquare },
                          { value: 'rounded', label: t.share.styleRounded },
                          { value: 'dots', label: t.share.styleDots },
                        ]}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[var(--text-2)]">
                        {t.share.qrEcLabel}
                      </label>
                      <AppSelect
                        value={qrStyle.ecLevel}
                        onValueChange={(v) =>
                          setQrStyle((s) => ({ ...s, ecLevel: v as QrEcLevel }))
                        }
                        options={[
                          { value: 'L', label: 'L (7%)' },
                          { value: 'M', label: 'M (15%)' },
                          { value: 'Q', label: 'Q (25%)' },
                          { value: 'H', label: 'H (30%)' },
                        ]}
                      />
                    </div>
                  </div>

                  {/* Caption */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[var(--text-2)]">
                      {t.share.qrCaptionLabel}
                    </label>
                    <input
                      type="text"
                      value={qrStyle.labelText}
                      onChange={(e) =>
                        setQrStyle((s) => ({ ...s, labelText: e.target.value }))
                      }
                      placeholder={t.share.qrCaptionPlaceholder}
                      className="sl-input"
                    />
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={savingStyle}
                      onClick={() => void handleSaveStyle()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{savingStyle ? t.actions.saving : t.share.saveStyle}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-[var(--text-2)]">{t.share.embedDesc}</p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t.share.embedTheme}
                  </label>
                  <AppSelect
                    value={embedTheme}
                    onValueChange={(v) => setEmbedTheme(v as EmbedTheme)}
                    options={[
                      { value: 'auto', label: t.share.embedThemeAuto },
                      { value: 'light', label: t.share.embedThemeLight },
                      { value: 'dark', label: t.share.embedThemeDark },
                    ]}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t.share.embedLang}
                  </label>
                  <AppSelect
                    value={embedLang}
                    onValueChange={(v) => setEmbedLang(v as 'zh' | 'en' | '')}
                    options={[
                      { value: '', label: t.share.embedLangAuto },
                      { value: 'zh', label: '中文' },
                      { value: 'en', label: 'English' },
                    ]}
                  />
                </div>
                <div className="flex items-end">
                  <label className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] select-none">
                    <input
                      type="checkbox"
                      checked={embedHideHeader}
                      onChange={(e) => setEmbedHideHeader(e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                    <span className="truncate">{t.share.embedHideHeader}</span>
                  </label>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t.share.embedCodeLabel}
                </label>
                <textarea
                  readOnly
                  rows={3}
                  value={embedCode}
                  className="sl-textarea font-mono text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--text-3)]">
                  {locale === 'zh'
                    ? '高度同步事件：dootask:shortlinks:resize'
                    : 'Height sync event: dootask:shortlinks:resize'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openExternalUrl(embedUrl)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>{t.share.openPreview}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(embedCode, 'embed')}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
                  >
                    {copiedKey === 'embed' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{t.share.copyCode}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
