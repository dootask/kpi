import { useEffect, useState } from 'react'
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Lock,
  QrCode,
  RefreshCw,
} from 'lucide-react'
import { clientHubApi } from '@/lib/api'
import {
  confirmAction,
  copyToClipboard,
  openExternalUrl,
  showToast,
} from '@/lib/dootask'
import {
  buildEmbedIframeCode,
  buildPortalUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import { downloadDataUrl, generateQrDataUrl } from '@/lib/qr'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { ProjectRecord } from '@/lib/types'
import { AppSelect } from './AppSelect'
import { Modal } from './Modal'

/**
 * Dual-Tab Share Modal (Link & QR Code / Embed Website) strictly following UI_GUIDELINES.md §7.
 */
export function ShareModal({
  open,
  project,
  onOpenChange,
  onProjectUpdated,
}: {
  open: boolean
  project: ProjectRecord | null
  onOpenChange: (open: boolean) => void
  onProjectUpdated?: (p: ProjectRecord) => void
}) {
  const { t } = useI18n()
  const displayProject = useFrozenSnapshot(project, open)
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrUrl, setQrUrl] = useState('')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [resetting, setResetting] = useState(false)

  // Embed configuration
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('')

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'
  const portalUrl = displayProject
    ? buildPortalUrl(origin, displayProject.shareToken)
    : ''
  const embedCode = displayProject
    ? buildEmbedIframeCode(origin, displayProject.shareToken, {
        hideHeader,
        theme: embedTheme,
        lang: embedLang,
      })
    : ''

  useEffect(() => {
    if (!open || !portalUrl) return
    let active = true
    generateQrDataUrl(portalUrl, displayProject?.accentColor || '#1F2329')
      .then((dataUrl) => {
        if (active) setQrUrl(dataUrl)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [open, portalUrl, displayProject?.accentColor])

  async function handleCopy(key: string, text: string) {
    const ok = await copyToClipboard(text)
    if (ok) {
      setCopiedKey(key)
      showToast(t('copied'), 'success')
      setTimeout(() => setCopiedKey(null), 1800)
    } else {
      showToast(t('copyFailed'), 'error')
    }
  }

  async function handleResetToken() {
    if (!project) return
    const ok = await confirmAction({
      title: t('confirmResetTokenTitle'),
      message: t('confirmResetTokenMsg'),
      confirmText: t('resetToken'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    setResetting(true)
    try {
      const res = await clientHubApi.resetProjectToken(project.id)
      showToast(t('resetTokenSuccess'), 'success')
      onProjectUpdated?.(res.project)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reset failed', 'error')
    } finally {
      setResetting(false)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('shareModalTitle')}
      description={displayProject ? `${displayProject.name} · ${displayProject.clientName}` : undefined}
      maxWidthClassName="max-w-lg"
    >
      {displayProject && (
        <div className="space-y-4">
          {/* Concentric Dual Tabs */}
          <div className="inline-flex w-full items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
            <button
              type="button"
              onClick={() => setTab('link')}
              className={`flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                tab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={
                tab === 'link'
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span>{t('shareTabLink')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('embed')}
              className={`flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                tab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={
                tab === 'embed'
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t('shareTabEmbed')}</span>
            </button>
          </div>

          {tab === 'link' ? (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-3 rounded-xl bg-[var(--block-2)] p-4 text-center">
                {qrUrl ? (
                  <img
                    src={qrUrl}
                    alt="Portal QR"
                    className="h-44 w-44 rounded-xl bg-white p-2"
                  />
                ) : (
                  <div className="h-44 w-44 rounded-xl bg-[var(--fill)]" />
                )}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {displayProject.hasPasscode && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                      <Lock className="h-3 w-3" />
                      <span>{t('passcodeProtected')}</span>
                    </span>
                  )}
                  <span className="text-xs text-[var(--text-3)]">
                    {t('qrReadyHint')}
                  </span>
                </div>
                {qrUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadDataUrl(
                        qrUrl,
                        `client-portal-${displayProject.shareToken}.png`,
                      )
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t('downloadQr')}</span>
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('portalUrlLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={portalUrl}
                    className="ch-input flex-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy('url', portalUrl)}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
                  >
                    {copiedKey === 'url' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{t('copyLink')}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openExternalUrl(portalUrl)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{t('openPortal')}</span>
                </button>
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => void handleResetToken()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-soft)] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
                  <span>{t('resetToken')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  {t('embedHideHeader')}
                </span>
                <input
                  type="checkbox"
                  checked={hideHeader}
                  onChange={(e) => setHideHeader(e.target.checked)}
                  className="h-4 w-4 rounded accent-[var(--brand)]"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    {t('embedThemeLabel')}
                  </label>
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
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    {t('embedLangLabel')}
                  </label>
                  <AppSelect
                    value={embedLang}
                    onValueChange={(v) => setEmbedLang(v as 'zh' | 'en' | '')}
                    options={[
                      { value: '', label: t('embedLangAuto') },
                      { value: 'zh', label: t('embedLangZh') },
                      { value: 'en', label: t('embedLangEn') },
                    ]}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {t('embedCodeLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleCopy('embed', embedCode)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                  >
                    {copiedKey === 'embed' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{t('copyEmbedCode')}</span>
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={4}
                  value={embedCode}
                  className="ch-textarea font-mono text-xs"
                />
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('embedHint')}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
