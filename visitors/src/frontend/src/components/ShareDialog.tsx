import { useEffect, useState } from 'react'
import { Check, Code2, Copy, ExternalLink, QrCode, Tablet } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Modal } from '@/components/Modal'
import { QrCodeCanvas } from '@/components/QrCodeCanvas'
import { copyToClipboard, showToast } from '@/lib/dootask'
import {
  buildEmbedIframeCode,
  buildPublicUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'

export interface ShareDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'public-register' | 'visit-pass'
  passToken?: string
  passCode?: string
  visitorName?: string
}

export function ShareDialog({
  open,
  onOpenChange,
  mode,
  passToken,
  passCode,
  visitorName,
}: ShareDialogProps) {
  const { t } = useLocale()
  const [tab, setTab] = useState<'link' | 'embed' | 'kiosk'>('link')
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('')
  const [copiedKey, setCopiedKey] = useState<string>('')

  useEffect(() => {
    if (open && mode === 'visit-pass' && tab === 'kiosk') {
      setTab('link')
    }
  }, [open, mode, tab])

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'
  const targetPath =
    mode === 'visit-pass' && passToken
      ? `/public/pass/${encodeURIComponent(passToken)}`
      : '/public/register'

  const shareUrl = buildPublicUrl(origin, targetPath)
  const kioskUrl = buildPublicUrl(origin, '/public/kiosk')
  const iframeCode = buildEmbedIframeCode(origin, targetPath, {
    hideHeader,
    theme: embedTheme,
    lang: embedLang,
  })

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyToClipboard(text)
    if (ok) {
      setCopiedKey(key)
      void showToast('success', t('copied'))
      setTimeout(() => setCopiedKey(''), 1800)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('shareModalTitle')}
      description={
        mode === 'visit-pass'
          ? `${visitorName ? `${visitorName} · ` : ''}${t('sharePassDesc')}`
          : t('sharePublicDesc')
      }
      maxWidthClassName="max-w-lg"
    >
      <div className="space-y-4">
        {/* 分段器：同心圆角 rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
        <div className="inline-flex w-full items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'link'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined
            }
          >
            <QrCode className="h-3.5 w-3.5 shrink-0" />
            <span>{t('shareTabLink')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('embed')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'embed'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined
            }
          >
            <Code2 className="h-3.5 w-3.5 shrink-0" />
            <span>{t('shareTabEmbed')}</span>
          </button>
          {mode === 'public-register' ? (
            <button
              type="button"
              onClick={() => setTab('kiosk')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'kiosk'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={
                tab === 'kiosk'
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              <Tablet className="h-3.5 w-3.5 shrink-0" />
              <span>{t('shareTabKiosk')}</span>
            </button>
          ) : null}
        </div>

        {tab === 'link' ? (
          <div className="space-y-4">
            <div className="flex flex-col items-center rounded-2xl bg-[var(--block-2)] px-4 py-5 text-center">
              <div className="mb-3 text-xs font-medium text-[var(--text-2)]">
                {mode === 'visit-pass'
                  ? t('sharePassTitle')
                  : t('sharePublicTitle')}
              </div>
              <QrCodeCanvas
                value={shareUrl}
                size={172}
                showDownload
                downloadName={
                  passCode
                    ? `visitor-pass-${passCode}.png`
                    : 'visitor-public-register-qr.png'
                }
              />
              {mode === 'visit-pass' && passCode ? (
                <div className="mt-3 flex items-center gap-2">
                  <span className="text-xs text-[var(--text-3)]">
                    {t('passCodeLabel')}
                  </span>
                  <span className="rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 font-mono text-sm font-bold tracking-wider text-[var(--primary-text)] select-all">
                    {passCode}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  className="vs-input flex-1 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleCopy('url', shareUrl)}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white vs-hover-primary whitespace-nowrap"
                >
                  {copiedKey === 'url' ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>
                    {copiedKey === 'url' ? t('copied') : t('copyPassLink')}
                  </span>
                </button>
              </div>
              <div className="flex justify-end">
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--link)] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('openInNewTab')}</span>
                </a>
              </div>
            </div>
          </div>
        ) : tab === 'kiosk' ? (
          <div className="space-y-4">
            <div className="flex flex-col items-center rounded-2xl bg-[var(--block-2)] px-4 py-5 text-center">
              <div className="mb-1 text-xs font-semibold text-[var(--text)]">
                {t('shareKioskTitle')}
              </div>
              <div className="mb-3 max-w-sm text-[11px] text-[var(--text-3)]">
                {t('shareKioskDesc')}
              </div>
              <QrCodeCanvas
                value={kioskUrl}
                size={172}
                showDownload
                downloadName="visitor-kiosk-qr.png"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={kioskUrl}
                  className="vs-input flex-1 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleCopy('kiosk', kioskUrl)}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white vs-hover-primary whitespace-nowrap"
                >
                  {copiedKey === 'kiosk' ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>
                    {copiedKey === 'kiosk' ? t('copied') : t('copyPassLink')}
                  </span>
                </button>
              </div>
              <div className="flex justify-end">
                <a
                  href={kioskUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--link)] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('openInNewTab')}</span>
                </a>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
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

            <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
              <span className="text-xs font-medium text-[var(--text)]">
                {t('embedHideHeader')}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={hideHeader}
                onClick={() => setHideHeader((v) => !v)}
                className="vs-switch"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('embedCodeLabel')}
                </label>
                <button
                  type="button"
                  onClick={() => handleCopy('embed', iframeCode)}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] whitespace-nowrap"
                >
                  {copiedKey === 'embed' ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>
                    {copiedKey === 'embed' ? t('copied') : t('copyEmbedCode')}
                  </span>
                </button>
              </div>
              <textarea
                readOnly
                value={iframeCode}
                rows={4}
                className="vs-textarea font-mono text-xs leading-relaxed"
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
