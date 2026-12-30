import { useState } from 'react'
import { Check, Code2, Copy, ExternalLink, Link2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Modal } from '@/components/Modal'
import { QRCodeCanvas } from '@/components/QRCodeCanvas'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ShareGrant } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export function ShareModal({
  open,
  onOpenChange,
  grant,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  grant: ShareGrant | null
}) {
  const { t, locale } = useI18n()
  const displayGrant = useFrozenSnapshot(grant, open)
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>('light')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en'>(locale)
  const [hideHeader, setHideHeader] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://workspace.local'
  const token = displayGrant?.raw_token || ''
  const publicUrl = `${origin}/apps/feeds/public/${encodeURIComponent(token)}?lang=${embedLang}`
  const embedParams = new URLSearchParams({
    embed: '1',
    theme: embedTheme,
    lang: embedLang,
  })
  if (hideHeader) embedParams.set('hideHeader', '1')
  const embedUrl = `${origin}/apps/feeds/public/${encodeURIComponent(token)}?${embedParams.toString()}`
  const iframeSnippet = `<iframe src="${embedUrl}" style="width:100%;min-height:420px;border:0;background:transparent;color-scheme:${embedTheme};" allowtransparency="true" loading="lazy"></iframe>`

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      void showToast('success', t('copied'))
      window.setTimeout(() => setCopiedKey(null), 1600)
    } catch {
      void showToast('error', 'Clipboard unavailable')
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={displayGrant?.name || t('publicShareTitle')}
      maxWidthClass="max-w-lg"
    >
      {displayGrant && (
        <div className="space-y-4">
          <div className="rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-xs text-[var(--primary-text)]">
            {t('publicOnlyNote')}
          </div>

          {/* Concentric Segmented Tabs (R_outer=12, padding=2, R_inner=10, height=28 => total 32px) */}
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('link')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                tab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t('shareTabLink')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('embed')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                tab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t('shareTabEmbed')}</span>
            </button>
          </div>

          {tab === 'link' ? (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-3 rounded-xl bg-[var(--block-2)] p-4">
                <QRCodeCanvas value={publicUrl} size={172} />
                <p className="text-center text-xs text-[var(--text-2)]">
                  {displayGrant.channel_name} · {displayGrant.approved_count}{' '}
                  {locale === 'zh' ? '条人工批准链接' : 'approved links'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={publicUrl}
                  className="fd-input flex-1 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => void copyText(publicUrl, 'link')}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white fd-hover-primary"
                >
                  {copiedKey === 'link' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{t('copyLink')}</span>
                </button>
                <a
                  href={publicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 md:h-8 w-10 md:w-8 shrink-0 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill)] text-[var(--text-2)] fd-hover-fill hover:text-[var(--text)]"
                  title={t('openOriginal')}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '主题' : 'Theme'}
                  </label>
                  <AppSelect
                    value={embedTheme}
                    onValueChange={(v) => setEmbedTheme(v as 'light' | 'dark')}
                    options={[
                      { value: 'light', label: locale === 'zh' ? '浅色 (Light)' : 'Light' },
                      { value: 'dark', label: locale === 'zh' ? '深色 (Dark)' : 'Dark' },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '语言' : 'Language'}
                  </label>
                  <AppSelect
                    value={embedLang}
                    onValueChange={(v) => setEmbedLang(v as 'zh' | 'en')}
                    options={[
                      { value: 'zh', label: '简体中文' },
                      { value: 'en', label: 'English' },
                    ]}
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)]">
                <input
                  type="checkbox"
                  checked={hideHeader}
                  onChange={(e) => setHideHeader(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
                <span>
                  {locale === 'zh'
                    ? '隐藏嵌入页顶部标题（hideHeader=1）'
                    : 'Hide embed header (hideHeader=1)'}
                </span>
              </label>

              <div>
                <textarea
                  readOnly
                  value={iframeSnippet}
                  rows={4}
                  className="fd-textarea font-mono text-xs"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--text-3)]">
                  postMessage: <code>dootask:feeds:resize</code>
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(iframeSnippet, 'embed')}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white fd-hover-primary"
                >
                  {copiedKey === 'embed' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{t('copyEmbed')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
