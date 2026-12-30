import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  QrCode,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/ui/AppSelect'
import { useBackLayer } from '@/lib/back-intercept'
import { copyToClipboard, showToast } from '@/lib/dootask'
import {
  type EmbedLang,
  type EmbedTheme,
  buildEmbedIframeCode,
  buildEmbedUrl,
  buildPublicCareersUrl,
  buildPublicJobUrl,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export interface ShareEmbedTarget {
  title: string
  slug: string | null // null 表示公开职位汇总门户 /apps/recruiting/careers
}

interface ShareEmbedModalProps {
  target: ShareEmbedTarget | null
  onClose: () => void
}

export function ShareEmbedModal({ target, onClose }: ShareEmbedModalProps) {
  const { locale, t } = useLocale()
  const open = Boolean(target)
  const { rendered, state } = useAnimatedPresence(open, 180)
  const retainedTargetRef = useRef<ShareEmbedTarget | null>(target)
  if (open && target) retainedTargetRef.current = target
  const activeTarget = open ? target : retainedTargetRef.current

  // 退场动画期间严格冻结 Tab、内容与二维码，待完全卸载后再复位，杜绝退场 45ms 抖动
  useEffect(() => {
    if (!rendered) {
      setTab('link')
      setCopiedLink(false)
      setCopiedCode(false)
    }
  }, [rendered])

  useBackLayer(Boolean(target), onClose)

  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<EmbedLang>('')
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const publicUrl = useMemo(() => {
    if (!activeTarget || !origin) return ''
    return activeTarget.slug
      ? buildPublicJobUrl(origin, activeTarget.slug)
      : buildPublicCareersUrl(origin)
  }, [activeTarget, origin])

  const embedUrl = useMemo(() => {
    if (!activeTarget || !origin) return ''
    return buildEmbedUrl(origin, activeTarget.slug, {
      hideHeader,
      theme: embedTheme,
      lang: embedLang,
    })
  }, [activeTarget, origin, hideHeader, embedTheme, embedLang])

  const iframeCode = useMemo(() => {
    if (!activeTarget || !origin) return ''
    return buildEmbedIframeCode(origin, activeTarget.slug, {
      hideHeader,
      theme: embedTheme,
      lang: embedLang,
    })
  }, [activeTarget, origin, hideHeader, embedTheme, embedLang])

  useEffect(() => {
    if (!publicUrl || !rendered) return
    let cancelled = false
    import('qrcode')
      .then((mod) => {
        const QRCode = mod.default ?? mod
        return QRCode.toDataURL(publicUrl, {
          width: 220,
          margin: 2,
          color: { dark: '#1f2329', light: '#ffffff' },
        })
      })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('')
      })
    return () => {
      cancelled = true
    }
  }, [publicUrl, rendered])

  if (!rendered || !activeTarget) return null

  const handleCopyLink = async () => {
    const ok = await copyToClipboard(publicUrl)
    if (ok) {
      setCopiedLink(true)
      await showToast('success', t('copied'))
      setTimeout(() => setCopiedLink(false), 1800)
    }
  }

  const handleCopyCode = async () => {
    const ok = await copyToClipboard(iframeCode)
    if (ok) {
      setCopiedCode(true)
      await showToast('success', t('copied'))
      setTimeout(() => setCopiedCode(false), 1800)
    }
  }

  return createPortal(
    <div
      data-state={state}
      className="rc-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="rc-modal-panel flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--separator)] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] rc-hover-fill"
              aria-label="关闭"
            >
              <X className="h-4 w-4" />
            </button>
            <Globe className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {activeTarget.slug
                ? `${activeTarget.title} · ${t('shareAndEmbed')}`
                : locale === 'en'
                  ? 'Public Career Portal · Share & Embed'
                  : '公开招聘门户 · 分享与官网嵌入'}
            </h2>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {/* Segmented tabs：严格统一双 Tab（链接与二维码 / 嵌入网站 (iframe)） */}
          <div className="flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
            <button
              type="button"
              onClick={() => setTab('link')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-xs font-medium transition ${
                tab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)]'
              }`}
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{locale === 'en' ? 'Link & QR Code' : '链接与二维码'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('embed')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-xs font-medium transition ${
                tab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">
                {locale === 'en' ? 'Embed (iframe)' : '嵌入网站 (iframe)'}
              </span>
            </button>
          </div>

          {tab === 'link' ? (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-[var(--text-2)]">
                {locale === 'en'
                  ? 'No login required. Candidates can browse job descriptions and submit resumes directly.'
                  : '免登录访问。候选人可直接浏览职位描述、上传简历并获得投递编号，投递后自动推送机器人卡片给招聘负责人。'}
              </p>

              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={publicUrl}
                  className="rc-input flex-1 font-mono md:text-xs"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3.5 text-sm md:text-xs font-medium text-white transition rc-hover-primary"
                >
                  {copiedLink ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{t('copyLink')}</span>
                </button>
              </div>

              <div className="flex flex-col items-center gap-2 rounded-2xl bg-[var(--block-2)] p-3.5">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="QR Code"
                    className="h-40 w-40 rounded-xl bg-white p-2 shadow-xs"
                  />
                ) : (
                  <div className="h-40 w-40 animate-pulse rounded-xl bg-[var(--fill)]" />
                )}
                <span className="text-[11px] text-[var(--text-3)]">
                  {locale === 'en'
                    ? 'Scan QR code to view and apply on mobile'
                    : '微信或手机扫码直接浏览职位并投递'}
                </span>
              </div>

              <div className="flex justify-end">
                <a
                  href={publicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] transition rc-hover-fill"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span>{locale === 'en' ? 'Open Preview' : '新标签页预览'}</span>
                </a>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-[var(--text-2)]">
                {locale === 'en'
                  ? 'Embed into your website "Join Us" page with transparent compact layout, ResizeObserver auto-height, and applied postMessage events.'
                  : '支持嵌入企业官网「加入我们」栏目：透明紧凑画布、子页跳转自动透传参数、自动同步高度与投递成功事件。'}
              </p>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {locale === 'en' ? 'Theme' : '嵌入主题'}
                  </label>
                  <AppSelect
                    value={embedTheme}
                    onValueChange={(v) => setEmbedTheme(v as EmbedTheme)}
                    options={[
                      {
                        value: 'auto',
                        label: locale === 'en' ? 'Follow System' : '跟随访客系统',
                      },
                      {
                        value: 'light',
                        label: locale === 'en' ? 'Light' : '固定浅色 (light)',
                      },
                      {
                        value: 'dark',
                        label: locale === 'en' ? 'Dark' : '固定深色 (dark)',
                      },
                    ]}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    {locale === 'en' ? 'Language' : '界面语言'}
                  </label>
                  <AppSelect
                    value={embedLang}
                    onValueChange={(v) => setEmbedLang(v as EmbedLang)}
                    options={[
                      {
                        value: '',
                        label: locale === 'en' ? 'Auto' : '自动识别',
                      },
                      { value: 'zh', label: '中文 (zh)' },
                      { value: 'en', label: 'English (en)' },
                    ]}
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs">
                <span className="font-medium text-[var(--text)]">
                  {locale === 'en'
                    ? 'Hide top page banner (hideHeader=1)'
                    : '隐藏顶部横幅标题栏（hideHeader=1）'}
                </span>
                <input
                  type="checkbox"
                  checked={hideHeader}
                  onChange={(e) => setHideHeader(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-[var(--brand)]"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    HTML &lt;iframe&gt; 代码
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex h-8 md:h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
                  >
                    {copiedCode ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{locale === 'en' ? 'Copy Code' : '复制代码'}</span>
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={4}
                  value={iframeCode}
                  className="rc-textarea font-mono md:text-[12px] leading-relaxed"
                  onFocus={(e) => e.currentTarget.select()}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                <span className="truncate font-mono">{embedUrl}</span>
                <a
                  href={embedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[var(--link)] hover:underline"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span>{locale === 'en' ? 'Preview' : '预览嵌入态'}</span>
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
