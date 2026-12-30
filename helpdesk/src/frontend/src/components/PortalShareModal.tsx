import { useEffect, useRef, useState } from 'react'
import { Check, Code2, Copy, ExternalLink, QrCode, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { savePortalSettingsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { copyToClipboard, showToast } from '@/lib/dootask'
import { buildPortalIframeCode } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { PortalSettings, QueueItem } from '@/lib/types'

type ShareTab = 'link' | 'embed'

export function PortalShareModal({
  open,
  portalSettings,
  queues,
  isAgent,
  onClose,
  onUpdated,
}: {
  open: boolean
  portalSettings: PortalSettings
  queues: Array<QueueItem>
  isAgent: boolean
  onClose: () => void
  onUpdated: (next: PortalSettings) => void
}) {
  const { t } = useLocale()
  const { mounted, state: animState } = useAnimatedPresence(open, 180)
  const [activeTab, setActiveTab] = useState<ShareTab>('link')
  const [qrUrl, setQrUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [copiedIframe, setCopiedIframe] = useState(false)
  const [toggling, setToggling] = useState(false)

  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<'auto' | 'light' | 'dark'>(
    'auto',
  )
  const [embedQueue, setEmbedQueue] = useState<string>('default')

  // 退场动画期间冻结展示快照，防止内容与二维码闪烁抖动
  const frozenRef = useRef({
    portalSettings,
    queues,
    isAgent,
  })
  if (open) {
    frozenRef.current = { portalSettings, queues, isAgent }
  }
  const viewPortalSettings = frozenRef.current.portalSettings
  const viewQueues = frozenRef.current.queues
  const viewIsAgent = frozenRef.current.isAgent

  useBackLayer(open, onClose)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const portalUrl = origin
    ? `${origin}/apps/helpdesk/portal`
    : '/apps/helpdesk/portal'

  const iframeCode = buildPortalIframeCode(origin, {
    hideHeader,
    theme: embedTheme,
    queue: embedQueue,
  })

  useEffect(() => {
    if (!open) return
    let cancelled = false
    import('qrcode')
      .then((mod) => {
        const qr = mod.default ?? mod
        return qr.toDataURL(portalUrl, { width: 200, margin: 1 })
      })
      .then((url) => {
        if (!cancelled) setQrUrl(url)
      })
      .catch(() => {
        // 保留已生成的二维码，避免失败闪烁
      })
    return () => {
      cancelled = true
    }
  }, [open, portalUrl])

  if (!mounted) return null

  const handleCopy = async () => {
    const ok = await copyToClipboard(portalUrl)
    if (ok) {
      setCopied(true)
      await showToast('success', t('copied'))
      setTimeout(() => setCopied(false), 1800)
    }
  }

  const handleCopyIframe = async () => {
    const ok = await copyToClipboard(iframeCode)
    if (ok) {
      setCopiedIframe(true)
      await showToast('success', t('copiedEmbedCode'))
      setTimeout(() => setCopiedIframe(false), 1800)
    }
  }

  const handleToggle = async () => {
    setToggling(true)
    try {
      const res = await savePortalSettingsApi({
        enabled: !viewPortalSettings.enabled,
      })
      onUpdated(res.portalSettings)
      await showToast('success', t('saved'))
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setToggling(false)
    }
  }

  return (
    <div
      data-state={animState}
      className="fixed inset-0 z-50 flex items-center justify-center hd-backdrop px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)] shadow-[var(--overlay-shadow)] hd-modal-panel"
      >
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[var(--separator)] shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hd-hover-fill shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
          <h2 className="text-base font-semibold text-[var(--text)]">
            {t('portalShare')}
          </h2>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {viewIsAgent && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
              <span className="text-sm font-medium text-[var(--text)]">
                {t('settingsPortalEnabled')}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={viewPortalSettings.enabled}
                disabled={toggling}
                onClick={() => void handleToggle()}
                className="hd-switch"
              />
            </div>
          )}

          {/* 分段双 Tab：链接与二维码 / 嵌入网站 (iframe) */}
          <div
            role="tablist"
            className="grid grid-cols-2 gap-0.5 rounded-[12px] bg-black/[0.05] dark:bg-white/[0.08] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'link'}
              onClick={() => setActiveTab('link')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-xs md:text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                activeTab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('shareTabLinkQr')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'embed'}
              onClick={() => setActiveTab('embed')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-xs md:text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                activeTab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('shareTabEmbed')}</span>
            </button>
          </div>

          {activeTab === 'link' ? (
            <div className="space-y-3.5">
              <div className="flex flex-col items-center gap-2 rounded-xl bg-[var(--block-2)] px-4 py-4">
                <div className="flex h-36 w-36 items-center justify-center rounded-xl bg-white p-2 shadow-xs">
                  {qrUrl ? (
                    <img
                      src={qrUrl}
                      alt="Portal QR"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="h-full w-full animate-pulse rounded-lg bg-[var(--fill)]" />
                  )}
                </div>
                <p className="text-center text-xs text-[var(--text-2)]">
                  {t('qrHint')}
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('portalLinkLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={portalUrl}
                    className="hd-input flex-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary whitespace-nowrap shrink-0"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{t('copyLink')}</span>
                  </button>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <a
                  href="/apps/helpdesk/portal"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('openInNewTab')}</span>
                </a>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3">
                <label className="flex items-start gap-2 cursor-pointer text-xs text-[var(--text)]">
                  <span className="inline-flex h-5 items-center shrink-0">
                    <input
                      type="checkbox"
                      checked={hideHeader}
                      onChange={(e) => setHideHeader(e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand)] rounded"
                    />
                  </span>
                  <span className="leading-5">
                    {t('embedHideHeader')}（
                    <code className="font-mono text-[11px]">hideHeader=1</code>）
                  </span>
                </label>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1 min-w-0">
                    <span className="block text-[11px] text-[var(--text-3)]">
                      {t('embedThemeLabel')}
                    </span>
                    <AppSelect
                      value={embedTheme}
                      onValueChange={(v) =>
                        setEmbedTheme(v as 'auto' | 'light' | 'dark')
                      }
                      className="w-full"
                      options={[
                        { value: 'auto', label: t('embedThemeAuto') },
                        { value: 'light', label: t('embedThemeLight') },
                        { value: 'dark', label: t('embedThemeDark') },
                      ]}
                    />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <span className="block text-[11px] text-[var(--text-3)]">
                      {t('embedQueueLabel')}
                    </span>
                    <AppSelect
                      value={embedQueue}
                      onValueChange={setEmbedQueue}
                      className="w-full"
                      options={[
                        { value: 'default', label: t('embedQueueDefault') },
                        ...viewQueues.map((q) => ({
                          value: q.id,
                          label: q.name,
                          dotColor: q.color,
                        })),
                      ]}
                    />
                  </div>
                </div>
              </div>

              <pre className="max-h-28 overflow-auto rounded-xl bg-[var(--block-2)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-2)] select-all whitespace-pre-wrap break-all">
                {iframeCode}
              </pre>

              <p className="text-[11px] leading-relaxed text-[var(--text-3)]">
                {t('embedResizeHintPrefix')}{' '}
                <code className="font-mono">
                  window.addEventListener(&apos;message&apos;, e =&gt; ...)
                </code>
                {t('embedResizeHintMid')}{' '}
                <code className="font-mono">
                  e.data.type === &apos;helpdesk:resize&apos;
                </code>{' '}
                {t('embedResizeHintMid2')}{' '}
                <code className="font-mono">
                  iframe.style.height = e.data.height + &apos;px&apos;
                </code>
                {t('embedResizeHintSuffix')}
              </p>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => void handleCopyIframe()}
                  className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary whitespace-nowrap shrink-0"
                >
                  {copiedIframe ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{t('copyEmbedCode')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
