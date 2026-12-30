import { useEffect, useState } from 'react'
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  QrCode,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { useBackLayer } from '@/lib/back-intercept'
import { copyToClipboard, showToast } from '@/lib/dootask'
import {
  buildEmbedIframeCode,
  buildPublicBookingUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { EventType } from '@/lib/types'

type ShareTab = 'link' | 'embed'

interface ShareEmbedModalProps {
  open: boolean
  eventType: EventType | null
  onClose: () => void
}

export function ShareEmbedModal({
  open,
  eventType,
  onClose,
}: ShareEmbedModalProps) {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<ShareTab>('link')
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [copiedKey, setCopiedKey] = useState<'link' | 'code' | null>(null)
  const [renderedEvent, setRenderedEvent] = useState<EventType | null>(
    eventType,
  )

  const { mounted, state: animState } = useAnimatedPresence(
    open && Boolean(eventType),
    180,
  )

  // 仅在打开新目标时更新冻结内容与默认 Tab；退场期间严禁清空 renderedEvent / qrDataUrl / activeTab
  useEffect(() => {
    if (open && eventType) {
      setRenderedEvent(eventType)
      setActiveTab('link')
      setCopiedKey(null)
    }
  }, [open, eventType])

  useBackLayer(open, onClose)

  const active = eventType ?? renderedEvent
  const origin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://workspace.example.com'
  const publicUrl = active ? buildPublicBookingUrl(origin, active.slug) : ''
  const iframeCode = active
    ? buildEmbedIframeCode(origin, active.slug, {
        hideHeader,
        theme: embedTheme,
        lang: embedLang,
      })
    : ''

  useEffect(() => {
    if (!open || !publicUrl) {
      return
    }
    let cancelled = false
    import('qrcode')
      .then((mod) => {
        const QRCode = mod.default ?? mod
        return QRCode.toDataURL(publicUrl, { width: 192, margin: 1 })
      })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, publicUrl])

  if (!mounted || !active) return null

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
      className="bk-backdrop fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="bk-modal-panel max-h-full w-full max-w-lg rounded-2xl bg-[var(--overlay)] shadow-[var(--overlay-shadow)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-[var(--separator)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-4 h-4 text-[var(--primary-text)] shrink-0" />
            <h3 className="text-[15px] font-semibold truncate">
              {t.shareTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-2)] bk-hover-fill shrink-0"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Dual Tabs */}
        <div className="px-5 pt-3.5 pb-1 shrink-0">
          <div
            role="tablist"
            className="w-full grid grid-cols-2 gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'link'}
              onClick={() => setActiveTab('link')}
              className={`h-[28px] rounded-[10px] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                activeTab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.shareTabLink}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'embed'}
              onClick={() => setActiveTab('embed')}
              className={`h-[28px] rounded-[10px] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                activeTab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Code2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.shareTabEmbed}</span>
            </button>
          </div>
        </div>

        {/* Tab Body */}
        <div className="min-h-0 flex-1 p-5 pt-3.5 overflow-y-auto overscroll-contain">
          {activeTab === 'link' ? (
            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t.shareLinkLabel}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={publicUrl}
                    className="bk-input flex-1 min-w-0 !text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy(publicUrl, 'link')}
                    className="h-10 md:h-8 px-3 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 bk-hover-primary"
                  >
                    {copiedKey === 'link' ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{t.copyLink}</span>
                  </button>
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-10 w-10 md:h-8 md:w-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] text-[var(--text)] flex items-center justify-center shrink-0 bk-hover-fill"
                    title="在新窗口打开公开预约页"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-[var(--block-2)]">
                <div className="w-28 h-28 rounded-xl bg-white p-1.5 border border-[var(--separator)] shrink-0 flex items-center justify-center">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Booking QR Code"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-full h-full rounded-lg bg-[var(--fill)] animate-pulse" />
                  )}
                </div>
                <div className="min-w-0 space-y-1.5">
                  <div className="text-sm font-semibold truncate">
                    {active.title}
                  </div>
                  <div className="text-xs text-[var(--text-2)] leading-relaxed">
                    微信或手机浏览器扫码即可免登录预约（{active.durationMinutes}{' '}
                    {t.minutesUnit}）
                  </div>
                  <div className="text-[11px] text-[var(--text-3)] font-mono truncate">
                    /apps/bookings/b/{active.slug}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <label className="flex items-center justify-between gap-2 text-sm cursor-pointer">
                <span className="text-[13px]">{t.embedHideHeader}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hideHeader}
                  onClick={() => setHideHeader((v) => !v)}
                  className="bk-switch"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    className="h-7 px-2.5 rounded-lg bg-[var(--primary-soft)] text-xs text-[var(--primary-text)] font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 hover:bg-[var(--primary-soft-hover)] transition-colors"
                  >
                    {copiedKey === 'code' ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{t.copyCode}</span>
                  </button>
                </div>
                <pre className="p-3 rounded-xl bg-[var(--block-2)] text-[11px] font-mono overflow-x-auto max-h-36 overflow-y-auto whitespace-pre-wrap break-all text-[var(--text-2)]">
                  {iframeCode}
                </pre>
                <p className="text-[11px] text-[var(--text-3)] leading-relaxed">
                  嵌入页自动通过 postMessage 向父页面同步内容高度与预约成功事件。
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
