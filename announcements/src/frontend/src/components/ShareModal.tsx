import { useEffect, useState } from 'react'
import { Check, Code2, Copy, ExternalLink, Globe, Link2, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { announcementsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { copyToClipboard, showToast } from '@/lib/dootask'
import {
  buildEmbedIframeCode,
  buildPublicUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Announcement } from '@/lib/types'

interface ShareModalProps {
  open: boolean
  announcement: Announcement | null
  onClose: () => void
  onUpdated: (ann: Announcement) => void
}

type ShareTab = 'link' | 'embed'

export function ShareModal({
  open,
  announcement,
  onClose,
  onUpdated,
}: ShareModalProps) {
  const { t } = useI18n()
  const [saving, setSaving] = useState(false)
  const [activeTab, setActiveTab] = useState<ShareTab>('link')
  const [hideHeader, setHideHeader] = useState(true)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [copiedKey, setCopiedKey] = useState<'link' | 'code' | null>(null)
  const [renderedAnn, setRenderedAnn] = useState<Announcement | null>(announcement)

  const { mounted, state: animState } = useAnimatedPresence(
    open && Boolean(announcement),
    180,
  )

  useEffect(() => {
    if (announcement) setRenderedAnn(announcement)
  }, [announcement])

  useEffect(() => {
    if (open) {
      setActiveTab('link')
    }
  }, [open])

  useBackLayer(open, onClose)

  const activeAnn = open ? (announcement ?? renderedAnn) : renderedAnn
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://workspace.example.com'
  const publicUrl =
    activeAnn?.publicEnabled && activeAnn.publicToken
      ? buildPublicUrl(origin, activeAnn.publicToken)
      : ''
  const iframeCode =
    activeAnn?.publicEnabled && activeAnn.publicToken
      ? buildEmbedIframeCode(origin, activeAnn.publicToken, {
          hideHeader,
          theme: embedTheme,
          lang: embedLang,
        })
      : ''

  // 关闭退场期间冻结二维码内容，防止退场抖动
  useEffect(() => {
    if (!open) return
    if (!publicUrl) {
      setQrDataUrl('')
      return
    }
    let cancelled = false
    void import('qrcode')
      .then((mod) => {
        const QRCode = mod.default ?? mod
        return QRCode.toDataURL(publicUrl, { width: 176, margin: 1 })
      })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, publicUrl])

  if (!mounted || !activeAnn) return null

  const togglePublic = async () => {
    setSaving(true)
    try {
      const res = await announcementsApi.updateAnnouncement(activeAnn.id, {
        publicEnabled: !activeAnn.publicEnabled,
      })
      onUpdated(res.announcement)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleCopy = async (text: string, key: 'link' | 'code') => {
    const ok = await copyToClipboard(text)
    if (ok) {
      setCopiedKey(key)
      await showToast('success', t.copied)
      setTimeout(() => setCopiedKey(null), 1800)
    }
  }

  return (
    <div
      data-state={animState}
      className="ann-backdrop fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="ann-modal-panel max-h-full w-full max-w-lg rounded-2xl bg-[var(--overlay)] shadow-[var(--overlay-shadow)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--separator)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-4 h-4 text-[var(--primary-text)] shrink-0" />
            <h3 className="text-[15px] font-semibold truncate">{t.shareTitle}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-2)] ann-hover-fill shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-3.5">
          {/* Toggle public */}
          <div className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[var(--block-2)]">
            <div className="min-w-0">
              <div className="text-sm font-medium">{t.shareEnableLabel}</div>
              <p className="text-xs text-[var(--text-2)] mt-0.5 leading-relaxed">
                {t.shareEnableDesc}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              disabled={saving}
              aria-checked={activeAnn.publicEnabled}
              onClick={togglePublic}
              className="ann-switch mt-0.5"
            />
          </div>

          {activeAnn.publicEnabled && activeAnn.publicToken && (
            <>
              {/* Segmented Dual Tabs */}
              <div
                role="tablist"
                className="grid grid-cols-2 gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'link'}
                  onClick={() => setActiveTab('link')}
                  className={`h-[28px] px-3 rounded-[10px] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                    activeTab === 'link'
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.shareTabLink}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'embed'}
                  onClick={() => setActiveTab('embed')}
                  className={`h-[28px] px-3 rounded-[10px] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                    activeTab === 'embed'
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.shareTabEmbed}</span>
                </button>
              </div>

              {activeTab === 'link' ? (
                <div className="space-y-3.5">
                  {/* Public URL */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[var(--text-2)]">
                      {t.shareLinkLabel}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        readOnly
                        value={publicUrl}
                        className="ann-input flex-1 min-w-0 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => handleCopy(publicUrl, 'link')}
                        className="h-10 md:h-8 px-3.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 ann-hover-primary whitespace-nowrap"
                      >
                        {copiedKey === 'link' ? (
                          <Check className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {t.copyLink}
                      </button>
                      <a
                        href={publicUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-10 w-10 md:h-8 md:w-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] text-[var(--text)] flex items-center justify-center shrink-0 ann-hover-fill"
                        title="Open"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>

                  {/* QR Code Card */}
                  <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-[var(--block-2)]">
                    <div className="w-28 h-28 rounded-lg bg-white p-1.5 border border-[var(--separator)] shrink-0 flex items-center justify-center">
                      {qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt="QR Code"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <div className="w-full h-full rounded bg-[var(--fill)] animate-pulse" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="text-sm font-medium text-[var(--text)] line-clamp-2 leading-snug">
                        {activeAnn.title}
                      </div>
                      <p className="text-xs text-[var(--text-2)] leading-relaxed">
                        {t.shareQrHint}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
                    <span>{t.embedHideHeader}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hideHeader}
                      onClick={() => setHideHeader((v) => !v)}
                      className="ann-switch"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <div className="text-xs text-[var(--text-2)] mb-1">
                        {t.embedThemeLabel}
                      </div>
                      <AppSelect
                        variant="field"
                        value={embedTheme}
                        onValueChange={(val) => setEmbedTheme(val as EmbedTheme)}
                        options={[
                          { value: 'auto', label: t.embedThemeAuto },
                          { value: 'light', label: t.embedThemeLight },
                          { value: 'dark', label: t.embedThemeDark },
                        ]}
                        aria-label={t.embedThemeLabel}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs text-[var(--text-2)] mb-1">
                        {t.embedLangLabel}
                      </div>
                      <AppSelect
                        variant="field"
                        value={embedLang}
                        onValueChange={(val) =>
                          setEmbedLang(val as 'zh' | 'en' | '')
                        }
                        options={[
                          { value: '', label: t.embedLangAuto },
                          { value: 'zh', label: '中文 (zh)' },
                          { value: 'en', label: 'English (en)' },
                        ]}
                        aria-label={t.embedLangLabel}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-[var(--text-2)]">
                        {t.embedCodeLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(iframeCode, 'code')}
                        className="h-7 px-2.5 rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        {copiedKey === 'code' ? (
                          <Check className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {t.copyCode}
                      </button>
                    </div>
                    <pre className="p-3 rounded-xl bg-[var(--block-2)] text-[11px] font-mono overflow-x-auto max-h-28 overflow-y-auto whitespace-pre-wrap break-all text-[var(--text-2)]">
                      {iframeCode}
                    </pre>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
