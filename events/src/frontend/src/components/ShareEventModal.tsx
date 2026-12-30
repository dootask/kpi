import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Link2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Modal } from '@/components/Modal'
import { QrCodeImage } from '@/components/QrCodeImage'
import { copyToClipboard, showToast } from '@/lib/dootask'
import {
  buildEmbedIframeCode,
  buildEmbedResizeScript,
  buildPublicEventUrl,
  buildWallUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { EventRecord } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface ShareEventModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  event: EventRecord | null
}

export function ShareEventModal({
  open,
  onOpenChange,
  event,
}: ShareEventModalProps) {
  const { t } = useLocale()
  const displayEvent = useFrozenSnapshot(event, open)
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrUrl, setQrUrl] = useState('')
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('')

  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''

  const publicUrl = useMemo(
    () => (displayEvent ? buildPublicEventUrl(origin, displayEvent.slug) : ''),
    [origin, displayEvent],
  )

  const wallUrl = useMemo(
    () =>
      displayEvent
        ? buildWallUrl(origin, displayEvent.slug, displayEvent.wallKey)
        : '',
    [origin, displayEvent],
  )

  const iframeCode = useMemo(
    () =>
      displayEvent
        ? buildEmbedIframeCode(origin, displayEvent.slug, {
            hideHeader,
            theme: embedTheme,
            lang: embedLang,
          })
        : '',
    [origin, displayEvent, hideHeader, embedTheme, embedLang],
  )

  const resizeScript = useMemo(
    () =>
      displayEvent ? buildEmbedResizeScript(origin, displayEvent.slug) : '',
    [origin, displayEvent],
  )

  async function handleCopy(text: string) {
    const ok = await copyToClipboard(text)
    void showToast(ok ? 'success' : 'error', ok ? t('copied') : 'Copy failed')
  }

  function handleDownloadQr() {
    if (!qrUrl || !displayEvent) return
    const a = document.createElement('a')
    a.href = qrUrl
    a.download = `${displayEvent.slug}-qrcode.png`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('shareEvent')}
      description={displayEvent?.title}
      maxWidthClassName="max-w-xl"
    >
      {displayEvent && (
        <div className="space-y-4">
          {displayEvent.visibility === 'internal' && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('shareInternalWarning')}</span>
            </div>
          )}

          {/* 双 Tab 分段器：外轨 rounded-[12px] p-0.5 + 内部 rounded-[10px] h-[28px] */}
          <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('link')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors select-none ${
                tab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={
                tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined
              }
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{t('shareTabLink')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('embed')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors select-none ${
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
                    className="ev-input font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy(publicUrl)}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ev-hover-primary"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{t('copy')}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('welcomeWallLinkLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={wallUrl}
                    className="ev-input font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy(wallUrl)}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{t('copy')}</span>
                  </button>
                  <a
                    href={wallUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              <div className="flex flex-col items-center gap-3 rounded-2xl bg-[var(--block-2)] py-5">
                <QrCodeImage
                  value={publicUrl}
                  size={180}
                  alt={displayEvent.title}
                  onDataUrl={setQrUrl}
                />
                <p className="text-xs text-[var(--text-3)]">
                  {t('shareQrHint')}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadQr}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t('downloadPng')}</span>
                  </button>
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors ev-hover-fill"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>{t('openLink')}</span>
                  </a>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* 嵌入选项 */}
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
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    <Copy className="h-3 w-3" />
                    <span>{t('copy')}</span>
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                  {iframeCode}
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
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] ev-hover-fill"
                  >
                    <Copy className="h-3 w-3" />
                    <span>{t('copy')}</span>
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                  {resizeScript}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
