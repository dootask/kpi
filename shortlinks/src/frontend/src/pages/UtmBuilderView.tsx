import { useMemo, useState } from 'react'
import { Check, Copy, Link2, Sparkles } from 'lucide-react'
import type { LinkFormPrefill } from '@/components/LinkFormDrawer'
import { copyToClipboard, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'

const PRESETS = [
  {
    id: 'wechat-poster',
    zh: '微信海报二维码',
    en: 'WeChat Poster QR',
    source: 'wechat',
    medium: 'poster',
    campaign: 'spring_launch',
  },
  {
    id: 'wechat-article',
    zh: '公众号推文',
    en: 'Official Article',
    source: 'wechat',
    medium: 'article',
    campaign: 'content_growth',
  },
  {
    id: 'edm-newsletter',
    zh: '邮件 EDM',
    en: 'Email EDM',
    source: 'newsletter',
    medium: 'email',
    campaign: 'monthly_digest',
  },
  {
    id: 'social-kol',
    zh: '社媒达人种草',
    en: 'Social KOL',
    source: 'xiaohongshu',
    medium: 'kol',
    campaign: 'brand_trial',
  },
  {
    id: 'search-sem',
    zh: '搜索广告 SEM',
    en: 'Search SEM',
    source: 'bing',
    medium: 'cpc',
    campaign: 'lead_gen',
  },
] as const

export function UtmBuilderView({
  onCreateShortLink,
}: {
  onCreateShortLink: (prefill: LinkFormPrefill) => void
}) {
  const { t, locale } = useLocale()
  const [baseUrl, setBaseUrl] = useState('https://example.com/landing')
  const [source, setSource] = useState('wechat')
  const [medium, setMedium] = useState('poster')
  const [campaign, setCampaign] = useState('spring_launch_2026')
  const [term, setTerm] = useState('')
  const [content, setContent] = useState('')
  const [copied, setCopied] = useState(false)

  const assembled = useMemo(() => {
    const trimmed = baseUrl.trim()
    if (!trimmed) return { url: '', valid: false }
    try {
      const u = new URL(trimmed)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        return { url: '', valid: false }
      }
      if (source.trim()) u.searchParams.set('utm_source', source.trim())
      if (medium.trim()) u.searchParams.set('utm_medium', medium.trim())
      if (campaign.trim()) u.searchParams.set('utm_campaign', campaign.trim())
      if (term.trim()) u.searchParams.set('utm_term', term.trim())
      if (content.trim()) u.searchParams.set('utm_content', content.trim())
      return { url: u.toString(), valid: true }
    } catch {
      return { url: '', valid: false }
    }
  }, [baseUrl, source, medium, campaign, term, content])

  const handleCopy = async () => {
    if (!assembled.valid) {
      showToast(t.utm.invalidUrl, 'error')
      return
    }
    const ok = await copyToClipboard(assembled.url)
    if (ok) {
      setCopied(true)
      showToast(t.actions.copied, 'success')
      setTimeout(() => setCopied(false), 1600)
    }
  }

  const handleCreate = () => {
    if (!assembled.valid) {
      showToast(t.utm.invalidUrl, 'error')
      return
    }
    const suggestedTitle = [source, campaign].filter(Boolean).join(' · ')
    const tags = ['UTM', source, medium].map((s) => s.trim()).filter(Boolean)
    onCreateShortLink({
      title: suggestedTitle || 'UTM 推广短链',
      targetUrl: assembled.url,
      groupName: locale === 'zh' ? '市场推广' : 'Marketing',
      tags,
      mode: 'redirect',
    })
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5 lg:col-span-7">
        <div>
          <h2 className="text-[16px] font-semibold text-[var(--text)]">
            {t.utm.title}
          </h2>
          <p className="mt-1 text-xs text-[var(--text-2)]">{t.utm.desc}</p>
        </div>

        {/* Presets */}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[var(--text-2)]">
            {t.utm.presetsLabel}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSource(p.source)
                  setMedium(p.medium)
                  setCampaign(p.campaign)
                }}
                className="inline-flex h-7 items-center rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)]"
              >
                {locale === 'zh' ? p.zh : p.en}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t.utm.baseUrlLabel} *
            </label>
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={t.utm.baseUrlPlaceholder}
              className="sl-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.utm.sourceLabel}
              </label>
              <input
                type="text"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder={t.utm.sourcePlaceholder}
                className="sl-input"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.utm.mediumLabel}
              </label>
              <input
                type="text"
                value={medium}
                onChange={(e) => setMedium(e.target.value)}
                placeholder={t.utm.mediumPlaceholder}
                className="sl-input"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t.utm.campaignLabel}
            </label>
            <input
              type="text"
              value={campaign}
              onChange={(e) => setCampaign(e.target.value)}
              placeholder={t.utm.campaignPlaceholder}
              className="sl-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.utm.termLabel}
              </label>
              <input
                type="text"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder={t.utm.termPlaceholder}
                className="sl-input"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.utm.contentLabel}
              </label>
              <input
                type="text"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={t.utm.contentPlaceholder}
                className="sl-input"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Right Preview & One-click Convert Card */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-[var(--block)] p-5 lg:col-span-5">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
            <Sparkles className="h-4 w-4 text-[var(--primary-text)]" />
            <span>{t.utm.previewLabel}</span>
          </div>

          <div className="min-h-[112px] break-all rounded-xl bg-[var(--block-2)] p-3.5 font-mono text-xs leading-relaxed text-[var(--text)]">
            {assembled.valid ? (
              assembled.url
            ) : (
              <span className="text-[var(--text-3)]">{t.utm.invalidUrl}</span>
            )}
          </div>

          {assembled.valid && (
            <div className="flex flex-wrap gap-1.5">
              {[
                ['source', source],
                ['medium', medium],
                ['campaign', campaign],
                ['term', term],
                ['content', content],
              ]
                .filter(([, v]) => v.trim() !== '')
                .map(([k, v]) => (
                  <span
                    key={k}
                    className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]"
                  >
                    {k}: {v.trim()}
                  </span>
                ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--separator)] pt-4">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{t.utm.copyFullUrl}</span>
          </button>
          <button
            type="button"
            onClick={handleCreate}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)]"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{t.utm.createShortLink}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
