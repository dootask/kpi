import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Link2,
  ShieldCheck,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Modal } from '@/components/Modal'
import { QrCodeImage } from '@/components/QrCodeImage'
import { createShare, updateShare } from '@/lib/api'
import { copyToClipboard, showToast } from '@/lib/dootask'
import {
  buildEmbedIframeCode,
  buildEmbedResizeScript,
  buildPublicShareUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { ChannelRecord, ShareLinkRecord } from '@/lib/types'
import { hexToSoftBg } from '@/lib/utils'

interface ShareScheduleModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  shares: Array<ShareLinkRecord>
  channels: Array<ChannelRecord>
  onUpdated: (shares: Array<ShareLinkRecord>) => void
}

export function ShareScheduleModal({
  open,
  onOpenChange,
  shares,
  channels,
  onUpdated,
}: ShareScheduleModalProps) {
  const { t } = useLocale()
  const activeShare = shares[0] ?? null

  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [enabled, setEnabled] = useState(true)
  const [title, setTitle] = useState('')
  const [passcode, setPasscode] = useState('')
  const [selectedChannels, setSelectedChannels] = useState<Array<string>>([])
  const [saving, setSaving] = useState(false)

  const [qrUrl, setQrUrl] = useState('')
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('')

  useEffect(() => {
    if (!open) return
    if (activeShare) {
      setEnabled(activeShare.enabled)
      setTitle(activeShare.title)
      setPasscode(activeShare.passcode || '')
      setSelectedChannels(activeShare.channelIds)
    } else {
      setEnabled(true)
      setTitle('内容排期共享视图')
      setPasscode('')
      setSelectedChannels([])
    }
  }, [open, activeShare])

  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''
  const shareToken = activeShare?.token || 'demo-schedule'

  const publicUrl = useMemo(
    () => buildPublicShareUrl(origin, shareToken),
    [origin, shareToken],
  )

  const iframeCode = useMemo(
    () =>
      buildEmbedIframeCode(origin, shareToken, {
        hideHeader,
        theme: embedTheme,
        lang: embedLang,
      }),
    [origin, shareToken, hideHeader, embedTheme, embedLang],
  )

  const resizeScript = useMemo(
    () => buildEmbedResizeScript(origin),
    [origin],
  )

  function toggleChannel(cid: string) {
    setSelectedChannels((prev) =>
      prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid],
    )
  }

  async function handleSaveShare() {
    setSaving(true)
    try {
      if (activeShare) {
        const res = await updateShare(activeShare.id, {
          title: title.trim() || activeShare.title,
          description: activeShare.description,
          enabled,
          passcode: passcode.trim(),
          channelIds: selectedChannels,
        })
        onUpdated([res.share, ...shares.slice(1)])
      } else {
        const res = await createShare({
          title: title.trim() || '内容排期共享视图',
          description: '',
          enabled,
          passcode: passcode.trim(),
          channelIds: selectedChannels,
        })
        onUpdated([res.share, ...shares])
      }
      void showToast('success', t('savedSuccess'))
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Save failed',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleCopy(text: string) {
    const ok = await copyToClipboard(text)
    void showToast(ok ? 'success' : 'error', ok ? t('copied') : 'Copy failed')
  }

  function handleDownloadQr() {
    if (!qrUrl) return
    const a = document.createElement('a')
    a.href = qrUrl
    a.download = `content-cal-schedule-qr.png`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('shareModalTitle')}
      maxWidthClassName="max-w-xl"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-xs text-[var(--primary-text)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t('sharePrivacyHint')}</span>
        </div>

        {/* Share settings controls */}
        <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
          <button
            type="button"
            onClick={() => setEnabled((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-[var(--text)]"
          >
            <span>{t('shareEnabledLabel')}</span>
            <span
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                enabled ? 'bg-[var(--brand)]' : 'bg-[var(--fill-button)]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  enabled ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-[11px] text-[var(--text-3)]">
                {t('shareTitleLabel')}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="cc-input cc-input-surface text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-[var(--text-3)]">
                {t('sharePasscodeLabel')}
              </label>
              <input
                type="text"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={t('sharePasscodePlaceholder')}
                className="cc-input cc-input-surface text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] text-[var(--text-3)]">
              {t('shareChannelScope')}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {channels.map((ch) => {
                const active = selectedChannels.includes(ch.id)
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleChannel(ch.id)}
                    className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-all ${
                      active
                        ? ''
                        : 'bg-[var(--block)] text-[var(--text-2)]'
                    }`}
                    style={
                      active
                        ? {
                            backgroundColor: hexToSoftBg(ch.color, 0.16),
                            color: 'var(--text)',
                            boxShadow: `inset 0 0 0 1px ${ch.color}`,
                          }
                        : undefined
                    }
                  >
                    <span
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: ch.color }}
                    />
                    <span>{ch.name}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveShare()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors cc-hover-primary disabled:opacity-50"
            >
              {saving ? t('saving') : t('shareSaveSettings')}
            </button>
          </div>
        </div>

        {/* Dual-Tab Segmented Switcher: Link & QR Code / Embed Website */}
        <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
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
            <Link2 className="h-3.5 w-3.5" />
            <span>{t('shareTabLink')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('embed')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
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
            <Code2 className="h-3.5 w-3.5" />
            <span>{t('shareTabEmbed')}</span>
          </button>
        </div>

        {tab === 'link' ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('shareLinkLabel')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={publicUrl}
                  className="cc-input font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy(publicUrl)}
                  className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors cc-hover-primary"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{t('copy')}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col items-center gap-3 rounded-2xl bg-[var(--block-2)] py-5">
              <QrCodeImage
                value={publicUrl}
                size={168}
                alt={title || t('appTitle')}
                onDataUrl={setQrUrl}
              />
              <p className="text-xs text-[var(--text-3)]">{t('shareQrHint')}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadQr}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors cc-hover-fill"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('downloadPng')}</span>
                </button>
                <a
                  href={publicUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors cc-hover-fill"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{t('openLink')}</span>
                </a>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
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
                    { value: 'zh', label: '中文' },
                    { value: 'en', label: 'English' },
                  ]}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setHideHeader((h) => !h)}
              className="flex items-start gap-2.5 text-left text-xs leading-5 text-[var(--text)]"
            >
              <span className="flex h-5 shrink-0 items-center">
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                    hideHeader
                      ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                      : 'border-[var(--text-4)] bg-transparent'
                  }`}
                >
                  {hideHeader && <Check className="h-3 w-3 stroke-[2.5]" />}
                </span>
              </span>
              <span>{t('embedHideHeader')}</span>
            </button>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('embedCodeLabel')}
                </label>
                <button
                  type="button"
                  onClick={() => void handleCopy(iframeCode)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
                >
                  <Copy className="h-3 w-3" />
                  <span>{t('copy')}</span>
                </button>
              </div>
              <pre className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text)]">
                <code>{iframeCode}</code>
              </pre>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('embedResizeLabel')}
                </label>
                <button
                  type="button"
                  onClick={() => void handleCopy(resizeScript)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
                >
                  <Copy className="h-3 w-3" />
                  <span>{t('copy')}</span>
                </button>
              </div>
              <pre className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                <code>{resizeScript}</code>
              </pre>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
